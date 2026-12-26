// Network access is exclusively an explicit native command. Never persist a key or include it in backups.
const defaults={provider:'go',go:{url:'https://opencode.ai/inference/go/openai/v1/embeddings',model:'qwen3-embedding-8b'},custom:{url:'',model:''}};
let config=structuredClone(defaults),draft,vecIndex=null,vectorDb,building=false;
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
 if(tab==='language')languageSettings.open();
 else if($('llmKey'))$('llmKey').value=''
}
try{
 const old=JSON.parse(localStorage.getItem('abs-configuration-v1'));
 if(old&&['go','custom'].includes(old.provider)&&old.go&&old.custom)config=old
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
 draft=structuredClone(config);
 dialog('设置',`
 <div class="row settings-tabs">
 <button data-tab="view" onclick="configTab('view')">外观与画布</button>
 <button data-tab="model" onclick="configTab('model')">向量模型</button>
 <button data-tab="language" onclick="configTab('language')">语言模型</button>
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
 <div data-pane="model" hidden>
 <h3>自动关联 · 向量模型</h3>
 <div class="info">${nativeMode?'默认只在本机推荐。点「重新向量化」并确认后，会将词名和标签发给所选接口。不会发送笔记、图片、附件或手动连线。':'网页预览使用本地推荐。桌面版可连接真实模型，本页仅模拟配置。'}</div>
 <div class="row"><button class="grow secondary" id="goMode" onclick="selectMode('go')">OpenCode Go</button><button class="grow secondary" id="customMode" onclick="selectMode('custom')">通用 API</button></div>
 <label>向量接口地址<input id="endpoint" placeholder="https://example.com/v1/embeddings" autocomplete="off"></label>
 <label>模型名称<input id="model" placeholder="输入 Embedding 模型 ID" list="models"></label>
 <datalist id="models"><option value="qwen3-embedding-8b"><option value="text-embedding-3-small"><option value="gemini-embedding-2"></datalist>
 <label>API Key<input type="password" autocomplete="off" placeholder="${nativeMode?'仅本次请求使用，不会保存':'演示模式，请勿填写真实密钥'}" id="key"></label>
 <div class="actions"><button class="secondary" id="rebuild" onclick="saveConfig(true)" ${building?'disabled':''}>${nativeMode?'':'模拟'}重新向量化</button><button class="primary" onclick="saveConfig(false)">保存配置</button></div>
 <p id="status" role="status" class="purple">${building?'正在生成向量…':vecIndex?.identity===identity()?'已启用本地向量索引 · '+data.words.filter(w=>vecIndex.rows[w.id]?.name===vectorText(w)).length+' / '+data.words.length+' 个词':'当前使用本地联想'}</p>
 </div>
 <div data-pane="language" hidden></div>
 <div data-pane="data" hidden>
 <div class="row"><h3 class="grow">本地原始数据</h3><button class="minor" onclick="importBackup()">导入备份</button><button class="minor" onclick="backup()">导出备份</button></div>
 <p class="hint">${data.words.length} 个关键词 · ${data.edges.length} 条关联 · ${data.words.reduce((k,w)=>k+w.pics.length,0)} 张参考图<br>切换模型会停用旧索引，原始资料始终保留。更改词名或标签后可重新向量化。</p>
 <div class="info">${nativeMode?'词库和资料保存在本机应用数据目录。每次保存会保留上一版，点「导入备份」可以找回。':'本页的词库存储在浏览器内。清理数据前请导出备份。'}<br>导出文件不含密钥或向量。</div>
 ${data.ignored.length?'<button class="minor" onclick="data.ignored=[];save();render();settings(\'data\')">恢复已忽略的推荐</button>':''}
 </div>`);
 $('lineNames').value=prefs.labels;
 $('themeChoice').value=document.documentElement.classList.contains('light')?'light':'dark';
 configTab(tab);
 selectMode(config.provider,true)
}
function selectMode(k,init=false){
 if(!init)readDraft();
 draft.provider=k;
 for(const m of ['go','custom'])$(m+'Mode').className='grow '+(k===m?'primary':'secondary');
 $('endpoint').value=draft[k].url;$('model').value=draft[k].model;$('key').value='';
 if(!init)$('status').textContent=''
}
function readDraft(){draft[draft.provider]={url:$('endpoint').value.trim(),model:$('model').value.trim()}}
async function saveConfig(build){
 readDraft();const {url,model}=draft[draft.provider];
 let endpoint;
 try{
  endpoint=new URL(url);
  const local=['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
  if((endpoint.protocol!=='https:'&&!(local&&endpoint.protocol==='http:'))||/[?#]/.test(url)||endpoint.username||endpoint.password)throw Error()
 }catch{return check($('endpoint'),'请填 HTTPS 或本机 HTTP 地址，地址中不要放参数或凭证。')}
 if(!model)return check($('model'),'请填写模型名称');
 if(build&&building)return;
 const key=$('key').value.trim();
 if(build&&nativeMode){
  if(!key&&draft.provider==='go')return check($('key'),'请输入本次使用的密钥。');
  if(!confirm('向 '+endpoint.origin+' 发送 '+data.words.length+' 个词名和标签，用 '+model+' 生成向量？服务商可能计费并按其政策处理输入。'))return
 }
 const next=structuredClone(config);
 next.provider=draft.provider;next[next.provider]={url,model};
 config=next;$('key').value='';
 try{localStorage.setItem('abs-configuration-v1',JSON.stringify(config))}catch{$('status').textContent='浏览器禁止保存配置，本次设置仅在此页有效。';return}
 render();
 if(!build){modal.close();toast('已保存配置，未存储密钥');return}
 const words=data.words.map(w=>({id:w.id,name:vectorText(w)})),id=identity(),status=$('status');
 if(!nativeMode){status.textContent='模拟完成 · '+words.length+' 个词条，原始数据未改动。';return}
 building=true;$('rebuild').disabled=true;
 const rows={};let dims=0;
 try{
  for(let i=0;i<words.length;i+=32){
   if(identity()!==id)throw Error('配置已切换，已中止旧任务。');
   const chunk=words.slice(i,i+32);
   status.textContent='正在向量化 · '+i+' / '+words.length;
   const vectors=await window.__TAURI__.core.invoke('run_embeddings',{endpoint:url,model,apiKey:key,input:chunk.map(w=>w.name)});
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
