'use strict';
const $=id=>document.getElementById(id), field=$('field'),world=$('world'),modal=$('modal'),panel=$('panel'),lib=$('library'),q=$('q');
const paths={
circle:'M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0',
ice:'M7 7a5 5 0 1 1 10 0v9H7z M11 16v5a1 1 0 0 0 2 0v-5 M10 6v4',
leftpanel:'M3 4h18v16H3zM10 4v16',
sun:'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M19 5l-1.4 1.4M5 19l1.4-1.4M19 19l-1.4-1.4',
moon:'M20.5 15A9 9 0 0 1 9 3.5 9 9 0 1 0 20.5 15Z',
star:'M12 2l3.1 6.5 7 .9-5.1 5 .9 7.1-5.9-3.2-6 3.2 1-7.1-5.1-5 7-.9z',
tag:'M3 3h8l10 10-8 8L3 11Z M8 7a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
download:'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',

graph:'M12 8v4m-5 4 5-4 5 4 M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M22 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
sync:'M21 10a9 9 0 0 0-15-5L3 8m0-5v5h5M3 14a9 9 0 0 0 15 5l3-3m0 5v-5h-5',
gear:'M10 2h4l.7 2.6 2 .9 2.5-1.1 2 3.6-2 1.9v4.2l2 1.9-2 3.6-2.5-1.1-2 .9L14 22h-4l-.7-2.6-2-.9-2.5 1.1-2-3.6 2-1.9V9.9L2.8 8l2-3.6 2.5 1.1 2-.9z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
plus:'M5 12h14M12 5v14',minus:'M5 12h14',back:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',
home:'M3 10l9-8 9 8v10H15v-7H9v7H3z',
spark:'M10 3Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 3ZM19 2v6m-3-3h6',
fit:'M3 9V4h6m6 0h6v5m0 6v5h-6M9 20H3v-5',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01',
layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
edit:'M14 5l5 5M4 16L17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z',
x:'M5 5l14 14M5 19 19 5',
image:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
link:'M9 14l6-6M7 10l-3 3a5 5 0 0 0 7 7l3-3M10 7l3-3a5 5 0 0 1 7 7l-3 3',
panel:'M3 4h18v16H3zM14 4v16',check:'M4 12l5 5L20 6'
};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>';
$('logo').innerHTML=Array.from({length:8},(_,i)=>'<ellipse rx="4.5" ry="11" cy="-12" transform="rotate('+i*45+')"/>').join('')+'<circle r="4"/>';
document.querySelectorAll('[data-i]').forEach(e=>e.insertAdjacentHTML('afterbegin',icon(e.dataset.i)));
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
const sample=[
['斑马','动物','黑白相间的条纹，每一匹都有独特的纹路。可以从配色、花纹和奔跑的姿态延伸角色设计。'],
['条纹','图案','粗细交替的线条，沿着身体的弧度转折，像一道道闪电。'],
['黑白','色彩','最鲜明的明暗对比。让人想到棋盘、剪影和老电影。'],
['草原','场景','风吹过草浪，远处是一棵孤独的树。'],
['马','动物','奔跑时扬起的鬃毛，可以变成骑士头盔上的长缨。'],
['闪电','自然','把闪电的折线藏在条纹里，冲刺时才亮起来。'],
['国际象棋','物件','黑白棋盘上的马，英文叫 Knight，正好也是骑士。'],
['日落','自然','逆光下，动物的轮廓像橙色幕布上的剪影。'],
['骷髅','造型','藏在皮肤下面的另一套黑白花纹。'],
['速度','动作','想想猎豹加速时被拉长的身影，试试把条纹画成残影。'],
['月亮','自然','夜空中发光的圆形，像一颗悬浮的珍珠。'],
['西瓜','食物','圆滚滚的外形，深绿浅绿相间的条纹。'],
['触电','动作','漫画里触电的一瞬间，黑色剪影里露出白色的骨头。'],
['亡灵骑士','角色','以骨骼为铠甲的骑士，突进时露出闪电般的白色纹路。'],
['夏天','季节','海边的遮阳伞、炙热的沙子，还有冰过的西瓜。'],
['球','物件','观察球体在光照下的明暗分界。'],
['圆形','形状','从一个简单的圆开始发散。'],['夜晚','时间','月亮和星星升起的时间。'],['暑假','时间','夏日里漫长的自由时光。'],['冰棍','食物','一根快要融化的冰棍。']
];
const secondaryTags = {0:['黑白','条纹'],1:['纹理'],2:['搭配'],3:['自然'],4:['坐骑'],5:['光影'],6:['黑白'],7:['光影'],8:['黑白'],9:['动物'],10:['圆形'],11:['水果','夏天','条纹'],13:['造型'],14:['场景'],15:['圆形'],19:['夏天']};
const initial={words:sample.map(([name,cat,note],id)=>({id,name,tags:[cat,...(secondaryTags[id]||[])],note,refs:[],favorite:[0,5,10].includes(id),pics:id===0?[0,1]:id<16?[id]:[]})),edges:[
[0,2,'配色'],[0,1,'花纹'],[0,4,'同属马科'],[0,3,'栖息地'],[2,6,'黑白对比'],[1,5,'形状相似'],[4,13,'坐骑'],[3,7,'景象'],[5,9,'瞬间爆发'],[5,12,'电流'],[12,8,'漫画表现'],[8,13,'骨骼铠甲'],[6,13,'棋子造型'],[6,4,'棋子'],[16,10,'轮廓'],[16,11,'外形'],[16,15,'立体化'],[11,14,'时令'],[14,18,'假期'],[14,19,'消暑'],[7,17,'时间推移']
],ignored:[],seq:20};
const hints=[[0,9,'奔跑的动感'],[0,6,'黑白相间的棋盘'],[0,11,'相似的表皮条纹'],[0,13,'骑士的坐骑'],[0,7,'草原上的剪影'],[0,8,'黑白骨骼纹样'],[10,17,'夜空中的月光'],[1,11,'表皮上的纹路'],[1,9,'运动残影'],[2,8,'明暗反差'],[5,13,'突进攻击'],[5,17,'夜空中的强光'],[4,9,'疾驰'],[3,9,'草原上的猎豹'],[12,2,'黑白剪影'],[14,7,'夏日傍晚']];
let data=structuredClone(initial),db,rev=0,dirty=false,current=0,route=[0],step=0,level=4,ideas=true,batch=0,scale=1,tx=0,ty=0,positions=[],timer;
const compact=()=>matchMedia('(max-width:760px)').matches;
let wordList,byId;
function word(id){
 if(wordList!==data.words||byId.size!==data.words.length){
  wordList=data.words;byId=new Map(wordList.map(w=>[w.id,w]))
 }
 const w=byId.get(id);
 return w
}
const other=([a,b],id)=>a===id?b:b===id?a:null;
const edges=id=>data.edges.filter(e=>other(e,id)!=null);
const edge=(a,b)=>b==null?undefined:data.edges.find(e=>other(e,a)===b);
const itemName=id=>esc(word(id).name);
const pic=(p,alt='',big=false)=>typeof p==='number'?'<span class="art sprite '+(big?'big':'')+'" style="--x:'+(1+100*(p%4)) /3.04+'%;--y:'+(1+100*Math.floor(p/4))/3.04+'%"></span>':p?'<img class="'+(big?'preview':'art')+'" style="object-fit:cover" src="'+esc(p)+'" alt="">':'<span class="art">'+esc([...alt][0])+'</span>';
// Derived covers are discarded when the document changes. Originals remain in the library.
const covers=new WeakMap();
const imageQueue=[];
let resizing=0,coverSeq=0;
function resizeNext(){
 while(resizing<2&&imageQueue.length){
  const {w,record}=imageQueue.shift();
  if(covers.get(w)!==record)continue;
  resizing++;
  const img=new Image();
  img.src=record.original;
  img.decode().then(()=>{
   if(covers.get(w)!==record)return;
   const c=document.createElement('canvas'),s=Math.min(img.naturalWidth,img.naturalHeight);
   c.width=c.height=320;
   c.getContext('2d').drawImage(img,(img.naturalWidth-s)/2,(img.naturalHeight-s)/2,s,s,0,0,320,320);
   record.url=c.toDataURL('image/webp',.88);
  }).catch(()=>{record.url=record.original}).finally(()=>{
   if(covers.get(w)===record&&word(w.id)===w&&record.original===w.pics[0]){
    for(const el of document.querySelectorAll('[data-cover="'+record.token+'"]'))el.outerHTML=pic(record.url,w.name)
   }
   resizing--;resizeNext()
  })
 }
}
function thumb(id){
 const w=word(id),p=w.pics[0];
 if(typeof p==='string'){
  let rec=covers.get(w);
  if(rec?.original!==p){
   rec={original:p,token:++coverSeq};covers.set(w,rec);imageQueue.push({w,record:rec});resizeNext()
  }
  return rec.url?pic(rec.url,w.name):'<span class="art" data-cover="'+rec.token+'">'+esc([...w.name][0])+'</span>'
 }
 if(p==null&&w.name===sample[id]?.[0]&&id>=16&&id<=19)return '<span class="art motif motif-'+id+'">'+icon(['circle','moon','sun','ice'][id-16])+'</span>';
 return pic(p,w.name)
}
function toast(msg){clearTimeout(timer);let el=$('toast');el.textContent=msg;el.hidden=false;timer=setTimeout(()=>el.hidden=true,2800)}
function suggest(id){
 const found=new Map();
 const skip=new Set([id,null,...edges(id).map(e=>other(e,id)),...data.ignored.map(e=>other(e,id))]);
 const lookup=new Map(data.words.map(w=>[w.id,w]));
 function add(n,why){if(!skip.has(n)&&lookup.has(n)&&!found.has(n))found.set(n,why)}
 for(const [n,score] of vectorMatches(id))add(n,'语义相似度 '+Math.round(score*100)+'%');
 hints.forEach(e=>{if(isSamplePair(e[0],e[1]))add(other(e,id),e[2])});
 for(const w of data.words)if(w.note.includes(word(id).name)||word(id).note.includes(w.name))add(w.id,'笔记中出现了相关词');
 const nearby=new Set(edges(id).map(e=>other(e,id)));
 for(const [a,b] of data.edges){
  if(nearby.has(a))add(b,'都与「'+lookup.get(a).name+'」有关');
  if(nearby.has(b))add(a,'都与「'+lookup.get(b).name+'」有关')
 }
 for(const w of data.words){const common=w.tags.find(t=>word(id).tags.includes(t));if(common)add(w.id,'同属「'+common+'」')}
 return Array.from(found)
}
function isSamplePair(a,b){return word(a)?.name===sample[a]?.[0]&&word(b)?.name===sample[b]?.[0]}
function autoReason(a,b){
 const hint=isSamplePair(a,b)&&hints.find(e=>other(e,a)===b);
 if(hint)return hint[2];
 const tag=word(a).tags.find(t=>word(b).tags.includes(t));
 return tag?'同属「'+tag+'」':''
}
function suggestions(a=suggest(current)){const k=(batch*3)%a.length||0;return a.slice(k).concat(a.slice(0,k)).slice(0,3)}
function row(id,desc,action='go('+id+')'){
 return '<button class="item grow" onclick="'+action+'">'+thumb(id)+'<span class="grow"><strong>'+itemName(id)+'</strong><small>'+esc(desc)+'</small></span></button>'
}
function dialog(title,html){
 modal.innerHTML='<div class="row"><h2 class="grow">'+esc(title)+'</h2><button class="icon" aria-label="关闭" onclick="modal.close()">'+icon('x')+'</button></div>'+html;
 if(!modal.open)modal.showModal();modal.scrollTop=0
}
modal.onclose=()=>{if(!modal.open)modal.replaceChildren()};
const actions=(fn,label='保存',extra='')=>'<div class="actions">'+extra+'<span class="grow"></span><button class="secondary" onclick="modal.close()">取消</button><button class="primary" onclick="'+fn+'">'+label+'</button></div>';
function check(el,msg){el.setCustomValidity(msg);el.reportValidity();el.oninput=()=>el.setCustomValidity('')}
function connect(a=current,b=null){
 const e=edge(a,b),s=b!=null&&!e&&suggest(a).find(([n])=>n===b);
 dialog(e?'编辑关联':s?'确认智能推荐':'添加关联',`
 <p>从「${itemName(a)}」联想到</p>
 <label>关联词<input id="target" list="options" placeholder="选择已有词，或输入新词" maxlength="40" value="${b==null?'':itemName(b)}" ${b==null?'':'readonly'}></label>
 <datalist id="options">${data.words.filter(w=>w.id!==a&&!edge(a,w.id)).map(w=>'<option value="'+esc(w.name)+'">').join('')}</datalist>
 <label>联想原因（选填）<input maxlength="40" id="why" placeholder="${e?'留空只显示连线':'留空时优先使用共同标签'}" value="${esc(e?e[2]:s?autoReason(a,b):'')}"></label>
 ${actions('commitEdge('+a+','+b+')',e?'保存':'确认关联',e?'<button class="danger" onclick="unlink('+a+','+b+')">解除关联</button>':'')}`)
}
function commitEdge(a,b){
 let added;
 const name=$('target').value.trim(),reason=$('why').value.trim(),e=edge(a,b);
 if(e)e[2]=reason;
 else{
  let w=data.words.find(w=>w.name===name);
  if(!name||w?.id===a||w&&edge(a,w.id))return check($('target'),'请填写另一个尚未关联的词');
  if(!w){w={id:data.seq++,name,tags:[],refs:[],note:'',pics:[]};data.words.push(w);added=w.id}
  data.edges.push([a,w.id,reason||autoReason(a,w.id)])
 }
 modal.close();save();render();toast(e?'已更新联想原因':'已建立双向关联')
 if(added!=null&&getLanguageSettings().auto)openLinkAssistant(added)
}
function unlink(a,b){data.edges.splice(data.edges.indexOf(edge(a,b)),1);modal.close();save();render();toast('已解除关联，两个词条均已保留')}
function accept(n){if(edge(current,n))return;data.edges.push([current,n,autoReason(current,n)]);save();render();toast('已添加「'+word(n).name+'」')}
function ignore(n){data.ignored.push([current,n]);save();render()}

