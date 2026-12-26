// v1 and v2 share the database and store, but never the writable record.
// v1 can still open version 1 of IndexedDB and read its own unchanged 'source'.
const libraryStore = (() => {
  const key = 'source:v2';
  let mediaKeys = new Map();
  let canRestore = false;
  let writes = 0, queue=Promise.resolve();
  const native = window.__TAURI__;
  const invoke = native?.core.invoke;
  if(native) {
    const win = native.window.getCurrentWindow();
    let closing=false;
    win.onCloseRequested(async e=>{
      e.preventDefault();
      if(closing)return;
      closing=true;
      main.inert=true;
      document.querySelector('header').inert=true;
      await queue;
      if(!dirty || confirm('有更改未能保存。仍要退出吗？'))return win.destroy();
      main.inert=false;
      document.querySelector('header').inert=false;
      closing=false;
    });
    document.addEventListener('keydown',e=>{
      if(e.key==='F5'||(e.ctrlKey&&e.key.toLowerCase()==='r'))e.preventDefault()
    })
  }
  function nativeCommit(source){
    const document=JSON.stringify(source);
    writes++;
    queue=queue.then(async()=>{
      if(dirty)return false;
      try{
        rev=await invoke('save_library',{expected:rev,document});
        canRestore=rev>1;
        return true;
      }catch(err){
        warn('无法保存修改，原库未被覆盖。请先导出备份。'+String(err).slice(0,90));
        return false;
      }
    }).finally(()=>writes--);
    return queue;
  }

  function warn(message) {
    dirty = true;
    const banner = $('warning');
    banner.hidden = false;
    banner.textContent = message;
  }

  function requireValid(ok, message = '备份的词库结构不完整。') {
    if (!ok) throw new Error(message);
  }

  function cleanPicture(value) {
    if (Number.isInteger(value) && value >= 0 && value < 16) return value;
    requireValid(typeof value === 'string' &&
      /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value) &&
      (value.length - value.indexOf(',') - 1) % 4 === 0, '参考图格式不受支持。');
    return value;
  }

  // Only fields in the document schema can enter the app or exported files.
  function normalize(source) {
    const validId = n => Number.isSafeInteger(n) && n >= 0 && n < Number.MAX_SAFE_INTEGER;
    const ids = new Set(), names = new Set();
    requireValid(Array.isArray(source?.words) && source.words.length > 0);
    const words = source.words.map(w => {
      requireValid(validId(w?.id) && !ids.has(w.id), '词条编号无效或重复。');
      requireValid(typeof w.name === 'string' && w.name.trim() && w.name.length <= 40 &&
        !names.has(w.name) && typeof w.note === 'string', '词名或笔记无效，或有重名词条。');
      ids.add(w.id);
      names.add(w.name);
      const tags = w.tags ?? (w.cat ? [w.cat] : []);
      requireValid(Array.isArray(tags) && tags.every(t => typeof t === 'string' &&
        t.trim() && t.length <= 24), '分类标签无效。');
      requireValid(Array.isArray(w.pics) && Array.isArray(w.refs ?? []));
      const refs = (w.refs ?? []).map(ref => {
        requireValid(validateRef(ref), '发现无效的链接或附件。');
        const {type, title, value, size} = ref;
        const result = {type, title, value};
        if (type === 'file' && size !== undefined) result.size = size;
        return result;
      });
      return {id:w.id, name:w.name, note:w.note, tags:[...new Set(tags)], pics:w.pics.map(cleanPicture),
        refs, favorite:w.favorite === true};
    });
    requireValid(validId(source.seq) && words.every(w => w.id < source.seq), '下一个词条编号无效。');
    function pairs(list, withReason) {
      const used = new Set();
      requireValid(Array.isArray(list));
      return list.map(pair => {
        requireValid(Array.isArray(pair) && pair.length === (withReason ? 3 : 2));
        const [a,b,reason] = pair;
        requireValid(ids.has(a) && ids.has(b) && a !== b, '关联中包含无效词条。');
        const pairKey = a < b ? a + '/' + b : b + '/' + a;
        requireValid(!used.has(pairKey), '发现重复关联。');
        used.add(pairKey);
        if (!withReason) return [a,b];
        requireValid(typeof reason === 'string', '联想原因格式无效。');
        return [a,b,reason];
      });
    }
    const layout = {};
    if (source.layout != null) {
      requireValid(typeof source.layout === 'object' && !Array.isArray(source.layout));
      for (const [id,pos] of Object.entries(source.layout)) {
        requireValid(String(Number(id)) === id && validId(Number(id)) &&
          [pos?.x, pos?.y].every(v => Number.isFinite(v) && Math.abs(v) <= 1e7), '词条坐标无效。');
        if (ids.has(Number(id))) layout[id] = {x:pos.x,y:pos.y};
      }
    }
    return {words, edges:pairs(source.edges,true), ignored:pairs(source.ignored ?? [],false),
      seq:source.seq, layout};
  }

  function read(request) {
    return new Promise((resolve,reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Keep media out of the small, frequently updated document. Each image or
  // attachment only needs one IndexedDB write, even if words are moved often.
  function mapMedia(source, convert) {
    const words = source.words.map(w => ({
      ...w,
      pics:w.pics.map(p => typeof p === 'number' ? p : convert(p)),
      refs:(w.refs || []).map(r => r.type === 'file' ? {...r,value:convert(r.value)} : r)
    }));
    return {...source, words};
  }

  async function unpack(packed, live) {
    const values = new Map();
    if (packed.keys.length) {
      const store = db.transaction('local').objectStore('local');
      const reads = packed.keys.map(k => read(store.get(k)));
      await Promise.all(reads.map(async (req,i) => {
        const value = await (await req).text();
        values.set(packed.keys[i], value);
        if (live) mediaKeys.set(value, packed.keys[i]);
      }));
    }
    return normalize(mapMedia(packed.doc, k => values.get(k)));
  }

  function getRecord(name) {
    return read(db.transaction('local').objectStore('local').get(name));
  }

  async function openDB() {
    if(native){
      const raw=await invoke('load_library');
      if(!raw){ data=normalize(initial);return }
      const src=JSON.parse(raw);rev=src.rev;
      data=normalize(src.data);canRestore=!!src.hasPrevious;
      if(src.recovered) toast('上次保存的文件损坏，已恢复上一份有效词库。');
      return;
    }
    const req = indexedDB.open('amazing-brainstorm-demo-v1',1);
    req.onupgradeneeded = () => req.result.createObjectStore('local');
    db = await read(req);
    db.onversionchange = () => {
      db.close();
      warn('存储版本已变化。请导出当前词库后重新打开。');
    };
    const state = await getRecord(key);
    if (state) {
      data = await unpack(state.active,true);
      rev = state.rev;
      canRestore = Boolean(state.previous);
    } else {
      const legacy = await getRecord('source');
      data = normalize(legacy ? legacy.data : initial);
    }
  }

  function commit(source, replace = false) {
    if(native && !dirty)return nativeCommit(source);
    if (dirty || !db) {
      if (!dirty) warn('浏览器未启用本地保存，请从设置导出备份。');
      return Promise.resolve(false);
    }
    const expected = rev++;
    const additions = new Map();
    const nextKeys = new Map();
    function pack(doc) {
      const keys = new Set();
      const compactDoc = mapMedia(doc, value => {
        let id = mediaKeys.get(value) || additions.get(value);
        if (!id) {
          id = 'asset:v2:' + rev + ':' + additions.size;
          additions.set(value,id);
        }
        keys.add(id);
        if (doc === source) nextKeys.set(value,id);
        return id;
      });
      return {doc:structuredClone(compactDoc),keys:[...keys]};
    }
    return new Promise(resolve => {
      let conflict = false;
      writes++;
      function failed() {
        writes--;
        if (!dirty) warn(conflict
          ? '另一窗口已更新词库。此页未覆盖它，请导出备份后刷新。'
          : '本地保存失败，原库未覆盖。请导出备份，并检查浏览器存储空间。');
        resolve(false);
      }
      try {
        const active = pack(source);
        const before = replace ? pack(data) : null;
        const tx = db.transaction('local','readwrite');
        const store = tx.objectStore('local');
        const req = store.get(key);
        mediaKeys = nextKeys;
        tx.onabort = failed;
        tx.oncomplete = () => {
          writes--;
          if (replace) canRestore = true;
          resolve(true);
        };
        req.onsuccess = () => {
          const old = req.result;
          if (dirty || (old?.rev ?? 0) !== expected) {
            conflict = true;
            tx.abort();
            return;
          }
          const previous = before || old?.previous;
          const keep = new Set([...active.keys, ...(previous?.keys || [])]);
          for (const side of [old?.active,old?.previous]) {
            for (const k of side?.keys || []) if (!keep.has(k)) store.delete(k);
          }
          for (const [value,k] of additions) store.put(new Blob([value]),k);
          store.put({rev:expected+1, active, previous},key);
          store.delete('index:v2');
        };
      } catch { failed(); }
    });
  }

  // Build one word at a time so large attachments in different words never
  // require a second JSON string as large as the entire collection.
  function backup() {
    try {
      const atlas = document.querySelector('style').textContent.match(/url\((data:image\/png;base64,[^)]+)\)/)?.[1];
      const {words, edges, ignored, layout, seq} = data;
      const pieces = ['{"version":2,"data":{"words":['];
      words.forEach((word,i) => {
        if (i) pieces.push(',');
        pieces.push(JSON.stringify(word));
      });
      pieces.push('],', JSON.stringify({edges,ignored,layout,seq}).slice(1));
      if (atlas) pieces.push(',"sampleAtlas4x4":',JSON.stringify(atlas));
      pieces.push('}');
      const file=new Blob(pieces,{type:'application/json'});
      const name='SuperEagle-'+new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')+'.json';
      if(native) {
        const r=new FileReader();
        r.onload=()=>nativeDownload(name,r.result.split(',')[1]);
        r.onerror=()=>alert('读取备份失败。'); r.readAsDataURL(file);
        return;
      }
      const url=URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url),60000);
    } catch {
      alert('备份生成失败。请保留当前页面，检查浏览器可用内存后重试。');
    }
  }

  function counts(doc) {
    const pics = doc.words.reduce((n,w) => n+w.pics.length,0);
    const refs = doc.words.reduce((n,w) => n+(w.refs?.length || 0),0);
    return doc.words.length+' 个词 · '+doc.edges.length+' 条关联 · '+pics+' 张图 · '+refs+' 份资料';
  }

  function importBackup() {
    if ((!db && !native) || dirty) {
      alert('此页无法安全写入本地词库。请先导出备份并重新打开。');
      return;
    }
    dialog('恢复词库',`
      <p>支持本应用导出的新旧版 JSON 备份。选择后先预览，不会立即改动词库。</p>
      <input type="file" hidden accept=".json,application/json" id="importFile">
      <div class="actions">
        ${canRestore ? '<button id="restorePrevious" class="secondary">找回上一份词库</button>' : ''}
        <button class="primary" id="chooseBackup">选择备份文件</button>
      </div>
      <p id="importStatus" role="status" class="hint"></p>`);
    const status = $('importStatus'), picker = $('importFile');
    $('chooseBackup').onclick = () => picker.click();
    picker.onchange = () => {
      if (picker.files[0]) previewImport(picker.files[0]);
      picker.value = '';
    };
    if (canRestore) $('restorePrevious').onclick = () => previewImport(null);
    async function previewImport(file) {
      const before = rev;
      const buttons = modal.querySelectorAll('.actions button');
      buttons.forEach(b => b.disabled = true);
      status.textContent = '正在校验备份…';
      try {
        let candidate;
        if (file) {
          const raw = JSON.parse(await file.text());
          requireValid(raw && [1,2].includes(raw.version), '备份版本不受支持。');
          candidate = normalize(raw.data);
          for (const w of candidate.words) for (const p of w.pics) {
            if (typeof p !== 'string') continue;
            const img = new Image();
            img.src = p;
            await img.decode();
          }
        } else if(native){
          const prev=await invoke('load_previous_library');
          requireValid(prev,'没有可恢复的快照。');
          candidate=normalize(JSON.parse(prev).data);
        } else {
          const state = await getRecord(key);
          requireValid(state?.rev === rev && state.previous, '词库已变化，请刷新后重试。');
          candidate = await unpack(state.previous,false);
        }
        if (!status.isConnected || !modal.open) return;
        dialog('确认恢复词库',`
          <p>${esc(file ? file.name : '上一份词库')}</p>
          <div class="info"><b>即将恢复</b><br>${counts(candidate)}<br>
            ${candidate.words.slice(0,4).map(w=>esc(w.name)).join('、')}${candidate.words.length>4?'…':''}</div>
          <p><b>将替换当前词库</b><br>${counts(data)}</p>
          <p class="hint">保留替换前的快照。请在再次修改词库前从「恢复词库」找回。API 设置不会改变。</p>
          <div class="actions"><button class="secondary" onclick="modal.close()">取消</button>
            <button id="applyImport" class="primary">确认替换</button></div>`);
        $('applyImport').onclick = async () => {
          if (before !== rev || dirty) {
            alert('本页词库已变化，请重新选择备份。');
            return;
          }
          modal.querySelectorAll('button').forEach(b => b.disabled = true);
          modal.oncancel = e => e.preventDefault();
          const ok = await commit(candidate,true);
          modal.oncancel = null;
          modal.close();
          if (!ok) return;
          data = candidate;
          resetGraph();
          toast('词库已恢复。可在设置中找回上一次的词库。');
        };
      } catch (error) {
        status.textContent = (error instanceof SyntaxError || error instanceof DOMException ?
          '文件无法读取，或参考图损坏。' : error.message) + ' 当前词库未改动。';
        buttons.forEach(b => b.disabled = false);
      }
    }
  }

  window.addEventListener('beforeunload',event => {
    if (writes || dirty) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  return {openDB,save:() => commit(data),backup,importBackup,warn};
})();
function openDB() { return libraryStore.openDB(); }
function save() { return libraryStore.save(); }
function backup() { return libraryStore.backup(); }
function importBackup() { return libraryStore.importBackup(); }
function warn(message) { libraryStore.warn(message); }
