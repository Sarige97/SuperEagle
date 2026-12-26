// Secrets are only written by the native save_model_key command. No keys in settings or backups.
const goBase='https://opencode.ai/inference/go';
const goFlash='deepseek-v4.1-flash';
const defaults={
 provider:'go',auto:false,
 go:{url:goBase+'/openai/v1/embeddings',model:'qwen3-embedding-8b',chatUrl:goBase+'/openai/v1/chat/completions',chatModel:'',modelsUrl:goBase+'/v1/models'},
 custom:{url:'',model:'',chatUrl:'',chatModel:'',modelsUrl:'',requiresKey:false}
};
let config=structuredClone(defaults),vecIndex=null,vectorDb,building=false;
const nativeMode=!!window.__TAURI__;
const prefs={depth:4,labels:'all',ideas:true,motion:true};
try{
 const saved=JSON.parse(localStorage.getItem('supereagle-view-v1'));
 if(saved&&Number.isInteger(saved.depth)&&saved.depth>=1&&saved.depth<=99&&['all','direct','none'].includes(saved.labels)){
  Object.assign(prefs,{depth:saved.depth,labels:saved.labels,ideas:saved.ideas!==false,motion:saved.motion!==false})
 }
}catch{}
function configureView(){
 const next=$('defDepth').valueAsNumber;
 if(!Number.isInteger(next)||next<1||next>99)return check($('defDepth'),'请输入 1 至 99 的整数。');
 const changed=prefs.depth!==next;
 prefs.depth=next;prefs.labels=$('lineNames').value;prefs.ideas=$('defIdea').checked;
 prefs.motion=$('defMotion').checked;ideas=prefs.ideas;
 if(changed)level=next;
 setTheme($('themeChoice').value);
 try{localStorage.setItem('supereagle-view-v1',JSON.stringify(prefs))}
 catch{return alert('未能保存外观偏好。')}
 modal.close();render(changed?'depth':'update');toast('设置已保存')
}
function configTab(tab){
 for(const section of modal.querySelectorAll('[data-pane]'))section.hidden=section.dataset.pane!==tab;
 for(const btn of modal.querySelectorAll('[data-tab]'))btn.setAttribute('aria-pressed',btn.dataset.tab===tab);
 if(tab==='model')apiSettings.open();
 else if($('key'))$('key').value=''
}
// Read v0.2's separate profiles without touching the original word library or vector cache.
try{
 const old=JSON.parse(localStorage.getItem('abs-configuration-v1'))||{};
 const chat=JSON.parse(localStorage.getItem('supereagle-language-v1'))||{};
 if(old.provider==='custom')config.provider='custom';
 config.auto=Boolean(old.auto??chat.auto);
 for(const id of ['go','custom']){
  const p=config[id],v=old[id]||{},l=chat[id]||{};
  const text=t=>typeof t==='string'?t.trim():'';
  p.model=text(v.model)||p.model;
  p.chatModel=text(v.chatModel??l.model);
  if(id==='custom'){
   p.url=text(v.url);p.chatUrl=text(v.chatUrl??l.url);p.modelsUrl=text(v.modelsUrl??l.modelsUrl);
   p.requiresKey=v.requiresKey===true
  }
 }
}catch{}
const identity=()=>JSON.stringify([config.provider,config[config.provider].url,config[config.provider].model]);
const vectorText=w=>Array.from([w.name,...w.tags].join(' / ')).slice(0,1000).join('');
function vectorMatches(id){
 if(!vecIndex||vecIndex.identity!==identity())return [];
 const source=vecIndex.rows[id];if(!source||source.name!==vectorText(word(id)))return [];
 const found=[];
 for(const w of data.words){
  const target=vecIndex.rows[w.id];
  if(id===w.id||!target||target.name!==vectorText(w))continue;
  let similarity=0;
  for(let j=0;j<target.v.length;j++)similarity+=source.v[j]*target.v[j];
  if(similarity>0)found.push([w.id,Math.min(1,similarity)])
 }
 return found.sort((a,b)=>b[1]-a[1]).slice(0,24)
}
async function indexStore(action){
 if(!vectorDb){
  vectorDb=await new Promise((resolve,reject)=>{
   const req=indexedDB.open('supereagle-model-cache',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('vectors');
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject()
  })
 }
 return new Promise((resolve,reject)=>{
  const tx=vectorDb.transaction('vectors',action?'readwrite':'readonly'),store=tx.objectStore('vectors');
  const req=action?store.put(action,'active'):store.get('active');
  tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject()
 })
}
async function restoreIndex(){
 if(!nativeMode)return;
 try{
  const saved=await indexStore();
  if(saved?.identity===identity()&&saved?.rows){vecIndex=saved;render()}
 }catch{}
}
function settings(tab='view'){
 dialog('设置',`
 <div class="row settings-tabs">
 <button data-tab="view" onclick="configTab('view')">外观与画布</button>
 <button data-tab="model" onclick="configTab('model')">API 设置</button>
 <button data-tab="data" onclick="configTab('data')">数据管理</button>
 </div>
 <div data-pane="view">
 <label>界面主题<select id="themeChoice"><option value="dark">深色</option><option value="light">浅色</option></select></label>
 <label>启动时显示层数<input type="number" min="1" max="99" id="defDepth" value="${prefs.depth}"></label>
 <label>连线文字<select id="lineNames"><option value="all">显示全部</option><option value="direct">仅当前词的直接关联</option><option value="none">隐藏文字，保留编辑点</option></select></label>
 <label class="row option"><input type="checkbox" id="defIdea" ${prefs.ideas?'checked':''}>在画布上显示推荐虚线</label>
 <label class="row option"><input type="checkbox" id="defMotion" ${prefs.motion?'checked':''}>切换中心时平滑移动</label>
 <div class="actions"><button class="secondary" onclick="resetPositions()">还原节点位置</button><button class="primary" onclick="configureView()">保存设置</button></div>
 </div>
 <div data-pane="model" hidden></div>
 <div data-pane="data" hidden>
 <div class="row"><h3 class="grow">本地原始数据</h3><button class="minor" onclick="importBackup()">导入备份</button><button class="minor" onclick="backup()">导出备份</button></div>
 <p class="hint">${data.words.length} 个关键词 · ${data.edges.length} 条关联 · ${data.words.reduce((k,w)=>k+w.pics.length,0)} 张参考图<br>切换模型会停用旧索引，原始资料始终保留。更改词名或标签后可重新向量化。</p>
 <div class="info">${nativeMode?'词库和资料保存在本机应用数据目录。每次保存会保留上一版，点「导入备份」可以找回。':'本页的词库存储在浏览器内。清理数据前请导出备份。'}<br>导出文件不含密钥或向量。</div>
 ${data.ignored.length?'<button class="minor" onclick="data.ignored=[];save();render();settings(\'data\')">恢复已忽略的推荐</button>':''}
 </div>`);
 $('lineNames').value=prefs.labels;
 $('themeChoice').value=document.documentElement.classList.contains('light')?'light':'dark';
 configTab(tab);
}
async function rebuildVectors(keySlot){
 const {url,model}=config[config.provider];
 const words=data.words.map(w=>({id:w.id,name:vectorText(w)})),id=identity(),status=$('status');
 if(!nativeMode){status.textContent='模拟完成 · '+words.length+' 个词条，原始数据未改动。';return}
 building=true;$('rebuild').disabled=true;
 const rows={};let dims=0;
 try{
  for(let i=0;i<words.length;i+=32){
   if(identity()!==id)throw Error('配置已切换，已中止旧任务。');
   const chunk=words.slice(i,i+32);
   status.textContent='正在向量化 · '+i+' / '+words.length;
   const vectors=await window.__TAURI__.core.invoke('run_embeddings',{endpoint:url,model,keySlot,input:chunk.map(w=>w.name)});
   if(vectors.length!==chunk.length)throw Error('返回的向量数量不匹配。');
   vectors.forEach((v,j)=>{
    const norm=Math.sqrt(v.reduce((a,b)=>a+b*b,0));dims=dims||v.length;
    if(!Number.isFinite(norm)||!norm||v.length!==dims)throw Error('向量维度或数值异常。');
    rows[chunk[j].id]={name:chunk[j].name,v:Float32Array.from(v,n=>n/norm)}
   })
  }
  if(identity()!==id)throw Error('配置已变化，未替换索引。');
  const fresh={rows,identity:id};await indexStore(fresh);vecIndex=fresh;batch=0;render();
  status.textContent='已完成 · '+words.length+' 个词，'+dims+' 维';
 }catch(error){
  status.textContent='未替换索引。'+String(error).slice(0,140);
 }finally{
  building=false;
  if($('rebuild'))$('rebuild').disabled=false;
  if(!status.isConnected||!modal.open)toast(status.textContent)
 }
}
function syncDemo(){
 dialog('在另一台设备打开',`<p>导出词库后，把 JSON 备份复制到另一台设备，再用「导入备份」恢复。备份包含图片、文件、笔记和手动关联，不含 API 设置或密钥。</p><div class="info">当前为本机版，未连接云端。两端导入会替换目标词库，请先保留原来的备份。</div><div class="actions"><button class="secondary" onclick="importBackup()">导入备份</button><button class="primary" onclick="backup()">导出备份</button></div>`)
}
