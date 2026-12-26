// This profile is independent of the embedding model and the keyword library.
const languageSettings=(()=>{
 const storageKey='supereagle-language-v1',goRoot='https://opencode.ai/inference/go';
 const flash='deepseek-v4.1-flash',knownGo=[flash,'deepseek-v4-pro','deepseek-v4.1-flash-fast'];
 const saved={provider:'go',auto:false,
  go:{url:goRoot+'/openai/v1/chat/completions',modelsUrl:goRoot+'/v1/models',model:''},
  custom:{url:'',modelsUrl:'',model:''}};
 const validModel=id=>typeof id==='string'&&id.trim()&&new TextEncoder().encode(id).length<=512&&!/[\x00-\x1f\x7f]/.test(id);
 function validURL(value){
  if(typeof value!=='string'||!/^https?:\/\/[^/]+/i.test(value)||/[\s\\?#]/.test(value)||value.split('/')[2].includes('@'))return false;
  try{
   const url=new URL(value);
   const local=['localhost','[::1]'].includes(url.hostname)||/^127\.\d+\.\d+\.\d+$/.test(url.hostname);
   return !url.username&&!url.password&&url.port!=='0'&&(url.protocol==='https:'||local)
  }catch{return false}
 }
 try{
  const old=JSON.parse(localStorage.getItem(storageKey));
  if(validModel(old?.go?.model))saved.go.model=old.go.model;
  if(validURL(old?.custom?.url)&&validModel(old.custom.model)&&(!old.custom.modelsUrl||validURL(old.custom.modelsUrl))){
   const {url,model,modelsUrl}=old.custom;
   saved.custom={url,model,modelsUrl:modelsUrl||''};
   if(old.provider==='custom')saved.provider='custom'
  }
  saved.auto=old?.auto===true
 }catch{}
 function current(){
  const {provider,auto}=saved,{url,model}=saved[provider];
  return {provider,url,model,auto}
 }
 function preferred(ids){
  // Keep the standard model ahead of dated aliases. Fast is a separate choice.
  const name=id=>id.toLowerCase().split('/').pop().replace(/[-_.\s]/g,'');
  return ids.find(id=>id===flash)||ids.find(id=>/^deepseekv?41flash$/.test(name(id)))||
   ids.find(id=>/^deepseekv?41flash\d{4,8}$/.test(name(id)))
 }
 function open(){
  const pane=modal.querySelector('[data-pane="language"]');
  if(pane.childElementCount)return;
  pane.innerHTML=`
   <div class="row">
    <button class="grow" id="llmGo">OpenCode Go</button>
    <button class="grow" id="llmCustom">通用 API</button>
   </div>
   <p class="hint" id="llmGoHint">Go 可能限制非编程场景的聊天请求，遇到拒绝可改用已获授权的通用接口。</p>
   <details id="llmEndpoints">
    <summary>查看预设接口</summary>
    <label>对话接口地址<input id="llmUrl" type="url" maxlength="4096" placeholder="https://example.com/v1/chat/completions" autocomplete="off"></label>
    <label>模型列表地址（选填）<input id="llmModelsUrl" type="url" maxlength="4096" placeholder="https://example.com/v1/models" autocomplete="off"></label>
   </details>
   <label for="llmModel">模型名称</label>
   <div class="row llm-line">
    <input class="grow" id="llmModel" maxlength="512" placeholder="手动填写模型 ID" autocomplete="off" spellcheck="false">
    <select id="llmChoices" aria-label="从列表选择模型"></select>
   </div>
   <label for="llmKey">获取列表用的 API Key（选填）</label>
   <div class="row llm-line">
    <input class="grow" id="llmKey" type="password" maxlength="4096" autocomplete="off" ${nativeMode?'placeholder="仅本次刷新使用，不保存"':'placeholder="网页演示，免填密钥" disabled'}>
    <button class="secondary" id="llmRefresh">刷新列表</button>
   </div>
   <p class="hint" id="llmStatus" role="status"></p>
   <label class="row option"><input type="checkbox" id="llmAuto">保存新词后自动打开候选关联</label>
   <p class="hint">${nativeMode?'获取列表不会发送词库。分析前会显示待发送内容，经你确认后才会发送。':'网页仅模拟模型列表和关联分析，不会发送任何数据。'}</p>
   <div class="actions"><button class="primary" id="llmSave">保存配置</button></div>`;
  const draft=structuredClone(saved),url=$('llmUrl'),modelsUrl=$('llmModelsUrl'),model=$('llmModel');
  const key=$('llmKey'),choices=$('llmChoices'),refresh=$('llmRefresh'),status=$('llmStatus'),auto=$('llmAuto');
  const edited={go:!!draft.go.model&&draft.go.model!==flash,custom:false};
  const invalidURL='请填写完整的 HTTPS 或本机 HTTP 地址，不要包含参数或凭证。';
  let request=0;
  function showChoices(ids){
   choices.replaceChildren(new Option('选择模型',''),...ids.map(id=>new Option(id,id)));
   choices.disabled=!ids.length
  }
  function read(){
   draft[draft.provider]={url:url.value.trim(),modelsUrl:modelsUrl.value.trim(),model:model.value.trim()}
  }
  function select(provider){
   const go=provider==='go';
   draft.provider=provider;
   for(const button of [$('llmGo'),$('llmCustom')]){
    const active=(button.id==='llmGo')===go;
    button.className='grow '+(active?'primary':'secondary');
    button.setAttribute('aria-pressed',active)
   }
   request++;key.value='';refresh.disabled=false;
   $('llmGoHint').hidden=!go;
   $('llmEndpoints').open=!go;
   $('llmEndpoints').querySelector('summary').hidden=!go;
   url.readOnly=modelsUrl.readOnly=go;
   for(const field of [url,modelsUrl,model])field.setCustomValidity('');
   ({url:url.value,modelsUrl:modelsUrl.value,model:model.value}=draft[provider]);
   showChoices(go?knownGo:[]);
   if(go)load();
   else status.textContent='填写模型列表地址后可刷新，也可以直接输入模型 ID。'
  }
  async function load(){
   const endpoint=modelsUrl.value.trim(),apiKey=key.value.trim();
   if(!validURL(endpoint))return check(modelsUrl,invalidURL);
   const id=++request,go=draft.provider==='go';
   key.value='';refresh.disabled=true;status.textContent='正在获取模型列表…';
   const active=()=>id===request&&pane.isConnected&&modal.open;
   try{
    const result=nativeMode?await window.__TAURI__.core.invoke('list_models',{endpoint,apiKey}):
     go?knownGo:['demo-chat','demo-chat-mini'];
    if(!active())return;
    const ids=[...new Set(result.filter(id=>validModel(id)&&(!apiKey||!id.includes(apiKey))))];
    if(!ids.length)throw Error();
    showChoices(ids);
    const match=go&&preferred(ids);
    if(go&&!edited.go)model.value=match||'';
    const note=match&&!edited.go?'已选中 DeepSeek V4.1 Flash。':ids.includes(model.value)?'已保留当前模型。':'请选择模型或手动填写 ID。';
    status.textContent=(nativeMode?'':'模拟列表 · ')+ids.length+' 个模型，'+note
   }catch{
    if(active()){
     if(go&&!edited.go)model.value='';
     status.textContent='未能获取模型列表。请刷新重试，或自行选择、填写模型 ID。'
    }
   }finally{if(active())refresh.disabled=false}
  }
  function saveProfile(){
   read();
   const provider=draft.provider,profile=draft[provider];
   if(!validURL(profile.url))return check(url,invalidURL);
   if(profile.modelsUrl&&!validURL(profile.modelsUrl))return check(modelsUrl,invalidURL);
   if(!validModel(profile.model))return check(model,'请填写有效的模型 ID。');
   const next={...saved,provider,auto:auto.checked,[provider]:profile};
   key.value='';
   try{localStorage.setItem(storageKey,JSON.stringify(next))}
   catch{status.textContent='未能保存配置，请检查本地存储权限。';return}
   Object.assign(saved,next);modal.close();toast('语言模型配置已保存')
  }
  $('llmGo').onclick=()=>{read();select('go')};
  $('llmCustom').onclick=()=>{read();select('custom')};
  modelsUrl.addEventListener('input',()=>{
   request++;key.value='';refresh.disabled=false;showChoices([]);status.textContent='地址已更改，可重新获取模型列表。'
  });
  model.addEventListener('input',()=>{edited[draft.provider]=true});
  choices.onchange=()=>{
   if(!choices.value)return;
   model.value=choices.value;model.setCustomValidity('');edited[draft.provider]=true;choices.value=''
  };
  refresh.onclick=load;auto.checked=saved.auto;$('llmSave').onclick=saveProfile;
  select(saved.provider)
 }
 return {open,current}
})();
function getLanguageSettings(){return languageSettings.current()}
