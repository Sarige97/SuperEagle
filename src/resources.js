// Pictures keep their original representation. Other references live on the same word.
const refKinds = {link:'链接', file:'文件', text:'文字'};
const refBatchLimit = 25 * 1024 * 1024;

function refIcon(type) {
  if (type === 'link') return icon('link');
  const path = type === 'file'
    ? 'M20 11 11 20a6 6 0 0 1-8-9l9-9a4 4 0 0 1 6 6L9 17a2 2 0 0 1-3-3l8-8'
    : 'M4 6h16M4 12h16M4 18h10';
  return '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
}

function refURL(value) {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.hostname && !url.username && !url.password) return url;
  } catch {}
  return null;
}

function validateRef(ref) {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref)) return false;
  const {type, title, value, size} = ref;
  if (typeof title !== 'string' || !title.trim() || title.length > 255 ||
      /[\u0000-\u001f\u007f]/.test(title) || typeof value !== 'string') return false;
  if (type === 'text') return Boolean(value.trim());
  if (type === 'link') return Boolean(refURL(value));
  if (type !== 'file' || /[\\/\u202a-\u202e\u2066-\u2069]/.test(title)) return false;
  const comma = value.indexOf(',');
  if (comma < 0 || comma > 255 ||
      !/^data:[\w.+/-]*;base64$/i.test(value.slice(0,comma))) return false;
  const encoded = value.slice(comma+1);
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return false;
  return size === undefined || size === refBytes(value);
}

function refBytes(value) {
  return (value.length - value.indexOf(',') - 1) * 3 / 4 -
    (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);
}

function refSize(n) {
  return n < 1024 ? n+' B' : n < 1048576 ? (n/1024).toFixed(1)+' KB' : (n/1048576).toFixed(1)+' MB';
}

function resourcesHTML(w) {
  const pics = w.pics;
  const refs = w.refs || [];
  const photos = pics.slice(0,2).map((p,i) => {
    const count = i === 1 && pics.length > 2 ? '<span class="ref-more">+'+(pics.length-2)+'</span>' : '';
    return '<button title="查看参考图" aria-label="查看参考图 '+(i+1)+'" onclick="preview('+i+')">'+pic(p)+count+'</button>';
  }).join('');
  const rows = refs.map((ref,i) =>
    '<button class="ref-row" title="'+esc(ref.title)+'" onclick="viewRef('+i+')">'+
    refIcon(ref.type)+'<span class="grow cut">'+esc(ref.title)+'</span>'+
    '<small>'+(ref.type==='file'?refSize(refBytes(ref.value)):refKinds[ref.type])+'</small>'+icon('next')+'</button>'
  ).join('');
  return `<div class="photos ref-photos ${pics.length?'':'ref-empty'}">
    ${photos}<button class="addpic" title="选择图片，每批最多 25 MB" onclick="upload()">${icon('plus')}添加图片</button>
  </div>
  <div class="ref-actions" role="group" aria-label="添加参考资料">
    <button title="添加链接" onclick="editRef('link')">${refIcon('link')}链接</button>
    <button title="添加文件，每批最多 25 MB" onclick="upload(false)">${refIcon('file')}文件</button>
    <button title="添加文字" onclick="editRef('text')">${refIcon('text')}文字</button>
  </div>
  ${rows?'<div class="ref-list">'+rows+'</div>':''}`;
}

function readRefFile(file, image) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onerror = reader.onabort = reject;
    reader.onload = () => resolve(reader.result);
    // Keep ordinary files as opaque bytes. Never render their contents as HTML.
    reader.readAsDataURL(image ? file : file.slice(0,file.size,'application/octet-stream'));
  });
}

function upload(image = true) {
  const input = document.createElement('input'), w = word(current);
  input.type='file';
  if (image) input.accept='image/png,image/jpeg,image/gif,image/webp';
  input.multiple=true;
  input.onchange = async () => {
    const files = [...input.files];
    if (!files.length) return;
    if (files.reduce((n,f)=>n+f.size,0) > refBatchLimit) {
      toast('每批最多添加 25 MB，请分批选择。');
      return;
    }
    const added = [];
    try {
      for (const f of files) {
        if (image && !/^image\/(png|jpeg|gif|webp)$/.test(f.type)) throw Error();
        const value = await readRefFile(f,image);
        if (image) {
          const img = new Image();
          img.src = value;
          await img.decode();
          added.push(value);
        } else {
          const ref = {type:'file',title:f.name,value,size:f.size};
          if (!validateRef(ref)) throw Error();
          added.push(ref);
        }
      }
    } catch {
      toast(image?'请选择可读取的 PNG、JPEG、GIF 或 WebP 图片。':'文件未添加，请检查文件名和读取权限。');
      return;
    }
    if (word(w.id) !== w) return toast('原词条已变更，请重新添加。');
    if (image) w.pics.push(...added);
    else (w.refs ??= []).unshift(...added);
    save();
    render();
    toast('「'+w.name+'」已添加 '+added.length+(image?' 张图片':' 个文件'));
  };
  input.click();
}

function preview(i) {
  const pics = word(current).pics;
  const step = (d, name, sym) => '<button class="icon" aria-label="'+name+'" title="'+name+
    '" onclick="preview('+((i+d+pics.length)%pics.length)+')">'+icon(sym)+'</button>';
  dialog('参考图 '+(i+1)+' / '+pics.length,
    '<div class="ref-gallery" tabindex="-1">'+pic(pics[i],'',true)+
    (pics.length>1?step(-1,'上一张','back')+step(1,'下一张','next'):'')+'</div>'+
    '<div class="actions"><button class="danger" onclick="picture('+i+',true)">移除图片</button>'+
    '<span class="grow"></span>'+(i?'<button class="primary" onclick="picture('+i+',false)">设为封面</button>':'<small>当前封面</small>')+'</div>');
  const gallery = modal.querySelector('.ref-gallery');
  gallery.focus({preventScroll:true});
  gallery.onkeydown = e => {
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') {
      e.preventDefault();
      preview((i+(e.key==='ArrowLeft'?-1:1)+pics.length)%pics.length);
    }
  };
}

function picture(i, remove) {
  if (remove && !confirm('从此词条移除这张图片？')) return;
  const pics=word(current).pics, [p]=pics.splice(i,1);
  if (!remove) pics.unshift(p);
  modal.close();
  save();
  render();
}

function editRef(type, index=-1) {
  const entry = word(current).refs?.[index];
  const field = type==='link'
    ? '<input id="refValue" type="url" autocomplete="off" placeholder="https://…" value="'+esc(entry?.value)+'">'
    : '<textarea id="refValue" rows="6" placeholder="摘录、灵感或制作说明">'+esc(entry?.value)+'</textarea>';
  dialog((entry?'编辑':'添加')+refKinds[type],
    '<label>标题（选填）<input id="refTitle" maxlength="255" placeholder="方便下次查找" value="'+esc(entry?.title)+'"></label>'+
    '<label>'+(type==='link'?'网址':'正文')+field+'</label>'+actions("commitRef('"+type+"',"+index+")"));
  $('refValue').focus();
}

function commitRef(type,index) {
  const field=$('refValue'), value=type==='link'?field.value.trim():field.value;
  const url=type==='link'?refURL(value):null;
  if (type==='link' && !url) return check(field,'请填写完整的 HTTP 或 HTTPS 网址，不要包含账号和密码。');
  if (!value.trim()) return check(field,'请填写正文。');
  const title=$('refTitle').value.trim() || url?.hostname || value.trim().replace(/\s+/g,' ').slice(0,42);
  const entry={type,title,value};
  if (!validateRef(entry)) return check($('refTitle'),'请检查标题中的特殊字符。');
  const refs=word(current).refs??=[];
  if (index<0) refs.unshift(entry);
  else refs[index]=entry;
  modal.close();
  save();
  render();
}

function viewRef(i) {
  const ref=word(current).refs[i];
  if (!validateRef(ref)) return toast('这份资料的格式有误。');
  const {title,type,value}=ref;
  const info=type==='file'?refSize(refBytes(value))+' · 保存在本机':esc(value);
  let action='';
  if (type==='file') action='<button class="primary" onclick="downloadRef('+i+')">下载文件</button>';
  if (type==='link') action='<a class="primary" href="'+esc(refURL(value).href)+'" target="_blank" rel="noopener noreferrer">打开链接 ↗</a>';
  dialog(refKinds[type]+'资料',
    '<div class="ref-detail"><h3>'+esc(title)+'</h3><p>'+info+'</p></div>'+
    '<div class="actions ref-menu"><button class="danger" onclick="removeRef('+i+')">移除</button><span class="grow"></span>'+
    (type==='file'?'':'<button class="secondary" onclick="editRef(\''+type+'\','+i+')">编辑</button>')+action+'</div>');
}

function downloadRef(i) {
  const ref=word(current).refs[i];
  if (ref.type!=='file'||!validateRef(ref)) return toast('无法读取这个文件。');
  if(window.__TAURI__)return nativeDownload(ref.title,ref.value.split(',')[1]);
  const a=document.createElement('a');
  a.download=ref.title;
  a.href='data:application/octet-stream;base64,'+ref.value.slice(ref.value.indexOf(',')+1);
  a.click();
}

function removeRef(i) {
  const refs=word(current).refs;
  if (!confirm('从此词条移除「'+refs[i].title+'」？')) return;
  refs.splice(i,1);
  modal.close();
  save();
  render();
}

async function nativeDownload(filename,content) {
  try{const path=await window.__TAURI__.core.invoke('save_download',{filename,content});alert('已保存到 '+path)}
  catch(error){alert('下载失败。'+String(error))}
}
document.addEventListener('click',e=>{
 const a=e.target.closest('.ref-menu a');
 if(!a||!window.__TAURI__)return;
 e.preventDefault();
 if(refURL(a.href))window.__TAURI__.core.invoke('open_reference',{url:a.href}).catch(()=>alert('无法打开该网址。'))
});
