// One profile owns both model selectors. Credentials are never read back by JavaScript.
function getLanguageSettings(){
 const {provider,auto}=config,p=config[provider];
 return {provider,auto,url:p.chatUrl,model:p.chatModel}
}
function credentialScope(provider,p){
 const endpoints=provider==='go'?[]:[...new Set([p.url,p.chatUrl,p.modelsUrl].filter(Boolean))];
 return {slot:provider,endpoints}
}
async function hasModelKey(provider,p){
 if(!nativeMode)return false;
 return window.__TAURI__.core.invoke('model_key_status',credentialScope(provider,p))
}
async function activeKeySlot(provider,p){
 if(!nativeMode)return 'none';
 if(await hasModelKey(provider,p))return provider;
 if(provider==='go'||p.requiresKey)throw Error('请到「API 设置」保存密钥后重试。');
 return 'none'
}
const apiSettings=(()=>{
 const preferred=ids=>ids.find(id=>id===goFlash)||ids.find(id=>/^deepseekv?41flash(?:\d{4,8})?$/.test(
   id.toLowerCase().split('/').pop().replace(/[-_.\s]/g,'')));
 function validURL(value){
  if(!/^https?:\/\/[^/]+/i.test(value)||/[\s\\?#]/.test(value)||value.split('/')[2].includes('@'))return false;
  try{
   const u=new URL(value);
   return !u.username&&!u.password&&u.port!=='0'&&(u.protocol==='https:'||['localhost','[::1]','127.0.0.1'].includes(u.hostname))
  }catch{return false}
 }
 const validModel=id=>typeof id==='string'&&id.trim()&&new TextEncoder().encode(id).length<=512&&!/[\x00-\x1f\x7f]/.test(id);
 function open(){
  const pane=modal.querySelector('[data-pane="model"]');
  if(pane.childElementCount)return;
  const draft=structuredClone(config);
  pane.innerHTML=`
   <div class="row providerChoice">
     <button class="grow" id="goMode">OpenCode Go</button>
     <button class="grow" id="customMode">自定义</button>
   </div>
   <div class="row apiKeyTop"><label for="key" class="grow">API Key</label><span class="hint" id="keyState" role="status"></span>
   <button id="forgetKey" class="minor" hidden>清除密钥</button></div>
   <input type="password" autocomplete="new-password" spellcheck="false" maxlength="2000" id="key" ${nativeMode?'':'disabled'}>
   <p id="keyInfo" class="hint"></p>
   <div id="customUrls" hidden>
    <label>向量接口地址<input id="endpoint" maxlength="4096" type="url" placeholder="https://example.com/v1/embeddings"></label>
    <label>对话接口地址（选填）<input id="llmUrl" maxlength="4096" type="url" placeholder="https://example.com/v1/chat/completions"></label>
    <label>模型列表地址（选填）<input id="llmModelsUrl" maxlength="4096" type="url" placeholder="https://example.com/v1/models"></label>
   </div>
   <label for="model">向量模型</label>
   <input id="model" placeholder="Embedding 模型 ID" list="models" maxlength="512" autocomplete="off" spellcheck="false">
   <datalist id="models"><option value="qwen3-embedding-8b"><option value="text-embedding-3-small"><option value="gemini-embedding-2"></datalist>
   <div class="row apiModelTop"><label for="llmModel" class="grow">语言模型</label>
     <button id="llmRefresh" class="minor">${icon('sync')}刷新列表</button></div>
   <div class="row llm-line">
    <input class="grow" id="llmModel" maxlength="512" placeholder="选择或填写模型 ID" autocomplete="off" spellcheck="false">
    <select id="llmChoices" aria-label="选择语言模型"></select>
   </div>
   <p id="llmStatus" class="hint" role="status"></p>
   <label class="row option"><input type="checkbox" id="llmAuto">保存新词后自动打开候选关联</label>
   <p class="info apiNotice">${nativeMode?'分析前会请你确认。仅发送词名、标签、候选编号和相似度，图片、文件和笔记只留在本机。':'网页预览仅模拟设置和推荐，不连接模型。'}</p>
   <div class="actions"><button class="secondary" id="rebuild" ${building?'disabled':''}>${nativeMode?'':'模拟'}重新向量化</button>
    <button class="primary" id="saveApi">保存配置</button>
   </div>
   <p id="status" class="hint" role="status">${building?'正在计算…':vecIndex?.identity===identity()?'有效向量 · '+data.words.filter(w=>vecIndex.rows[w.id]?.name===vectorText(w)).length+' / '+data.words.length:'默认使用本地推荐'}</p>`;
  const key=$('key'),url=$('endpoint'),model=$('model'),chatUrl=$('llmUrl'),chat=$('llmModel'),models=$('llmModelsUrl');
  const auto=$('llmAuto'),status=$('status'),message=$('llmStatus'),choices=$('llmChoices'),refresh=$('llmRefresh');
  const state=$('keyState'),forget=$('forgetKey'),save=$('saveApi'),build=$('rebuild');
  let lookup=0,revision=0,saving=false;
  const edited={go:!!draft.go.chatModel&&draft.go.chatModel!==goFlash,custom:false};
  const active=()=>pane.isConnected&&modal.open;
  const mode=()=>draft.provider;
  const profile=()=>draft[mode()];
  const read=()=>{
   const p=profile();
   p.model=model.value.trim();p.chatModel=chat.value.trim();
   if(mode()==='custom'){p.url=url.value.trim();p.chatUrl=chatUrl.value.trim();p.modelsUrl=models.value.trim()}
  };
  function showState(saved){
   forget.hidden=!saved;
   state.textContent=nativeMode?(saved?'已保存在此电脑':'未保存'):'网页预览';
   key.placeholder=!nativeMode?'仅桌面版可保存密钥':saved?'已配置，留空沿用原密钥':mode()==='go'?'粘贴一次 OpenCode Go Key':'本机免密服务可留空'
  }
  async function syncState(){
   const n=++revision;showState(false);
   try{
    const exists=await hasModelKey(mode(),profile());
    if(active()&&n===revision)showState(exists)
   }catch{if(active()&&n===revision)state.textContent='无法读取凭据状态'}
  }
  function showChoices(ids){
   choices.replaceChildren(new Option('选择模型',''),...ids.map(id=>new Option(id,id)));
   choices.disabled=!ids.length
  }

  async function loadModels(){
   read();
   const go=mode()==='go',endpoint=profile().modelsUrl;
   if(!validURL(endpoint))return check(models,'请先填写完整的模型列表地址');
   const n=++lookup,stillHere=()=>active()&&n===lookup;
   refresh.disabled=true;message.textContent='正在获取模型列表…';
   try{
    const bound=!go&&await hasModelKey(mode(),profile());
    if(!stillHere())return;
    // Go publishes a public model list. Never send a user key just to load it.
    const result=nativeMode?await window.__TAURI__.core.invoke('list_models',{endpoint,keySlot:bound?'custom':'none'}):
     go?[goFlash,'deepseek-v4-pro','deepseek-v4.1-flash-fast']:['demo-chat','demo-chat-mini'];
    if(!stillHere())return;
    const ids=[...new Set(result.filter(validModel))];
    if(!ids.length)throw Error();
    showChoices(ids);
    const match=go&&preferred(ids);
    if(go&&!edited.go)chat.value=match||'';
    message.textContent=(nativeMode?'':'模拟 · ')+(match&&!edited.go?'已自动选择 DeepSeek V4.1 Flash':ids.includes(chat.value)?'已保留当前模型':'请选择模型或手动填写 ID')
   }catch{
    if(stillHere()){
     if(go&&!edited.go)chat.value='';
     message.textContent='未获取到模型列表，请手选或填写模型 ID。'
    }
   }finally{if(stillHere())refresh.disabled=false}
  }
  function select(provider){
   if(saving)return;
   ++lookup;draft.provider=provider;refresh.disabled=false;key.value='';
   const go=provider==='go',p=profile();
   for(const id of ['go','custom']){
    $(id+'Mode').className='grow '+(provider===id?'primary':'secondary');
    $(id+'Mode').setAttribute('aria-pressed',provider===id)
   }
   $('customUrls').hidden=go;
   for(const el of [url,chatUrl,models,model,chat,key])el.setCustomValidity('');
   for(const el of [url,chatUrl,models])el.readOnly=go;
   url.value=p.url;model.value=p.model;chat.value=p.chatModel;chatUrl.value=p.chatUrl;models.value=p.modelsUrl;
   $('keyInfo').textContent=nativeMode?
    (go?'两个模型共用一个 Go 密钥，仅保存在此 Windows 账户。':'两个模型共用一个密钥，仅限已保存的接口地址。'):'请在桌面版配置密钥。';
   syncState();
   showChoices(go?[goFlash,'deepseek-v4-pro','deepseek-v4.1-flash-fast']:[]);
   if(go)loadModels();
   else message.textContent='使用兼容 OpenAI 的接口，可只配置向量模型。'
  }
  function lock(on){
   saving=on;
   for(const el of [save,forget,build,refresh,key,url,chatUrl,models,model,chat,auto,$('goMode'),$('customMode')])el.disabled=on;
   key.disabled=on||!nativeMode;build.disabled=on||building;
   choices.disabled=on||choices.options.length<=1
  }
  async function persist(rebuild){
   if(saving||building){status.textContent='请等待当前任务完成。';return}
   read();
   const provider=mode(),p=profile(),go=provider==='go',secret=key.value.trim();
   const allowed=credentialScope(provider,p);
   if(!validURL(p.url))return check(url,'请填写完整的 HTTPS 或本机 HTTP 向量地址，勿含参数或凭据。');
   if(!validModel(p.model))return check(model,'请填写有效的向量模型 ID。');
   if(p.chatUrl&&!validURL(p.chatUrl))return check(chatUrl,'请填写完整对话地址，勿含参数或凭据。');
   if(p.modelsUrl&&!validURL(p.modelsUrl))return check(models,'请检查模型列表地址。');
   if(!go&&p.chatModel&&!p.chatUrl)return check(chatUrl,'请填写对话地址。');
   if(p.chatUrl&&!validModel(p.chatModel))return check(chat,'请先选择或手动填写语言模型。');
   if(secret&&(!/^[!-~]+$/.test(secret)||[p.model,p.chatModel,p.url,p.chatUrl,p.modelsUrl].some(v=>v.includes(secret))))
    return check(key,'请检查密钥格式，勿把密钥填到其他字段。');
   const origins=[...new Set(allowed.endpoints.map(u=>new URL(u).origin))];
   if(secret&&origins.length>1&&!confirm('将允许以下服务共用这个密钥，是否继续？\n'+origins.join('\n')))return;
   if(rebuild&&nativeMode&&!confirm('向 '+new URL(p.url).origin+' 发送 '+data.words.length+' 个词名和标签，用 '+p.model+' 生成向量？服务商可能计费并按其政策处理输入。'))return;
   lock(true);++lookup;++revision;
   try{
    if(nativeMode){
     const exists=secret?await window.__TAURI__.core.invoke('save_model_key',{...allowed,apiKey:secret}):await hasModelKey(provider,p);
     if(!active())return;
     if(go&&!exists){lock(false);return check(key,'请先在这里填写一次 OpenCode Go 密钥。')}
     if(!go)p.requiresKey=!!exists;
     key.value='';showState(exists)
    }
    draft.auto=auto.checked;
    const next={...config,provider,auto:auto.checked,[provider]:{...p}};
    localStorage.setItem('abs-configuration-v1',JSON.stringify(next));
    config=next;render();
    if(!rebuild){modal.close();toast('配置已保存');return}
    await rebuildVectors(nativeMode&&(go||p.requiresKey)?provider:'none')
   }catch{
    key.value='';status.textContent='未能保存设置，请检查密钥长度和 Windows 凭据管理器。'
   }finally{if(active())lock(false)}
  }
  forget.onclick=async()=>{
   if(!nativeMode||saving||!confirm('清除这套配置在本机保存的密钥？词库和现有向量不会改变。'))return;
   lock(true);++revision;
   try{
    await window.__TAURI__.core.invoke('save_model_key',{slot:mode(),endpoints:[],apiKey:''});
    key.value='';showState(false);status.textContent='本机密钥已清除。'
   }catch{status.textContent='清除失败，请检查 Windows 凭据管理器。'}
   finally{if(active())lock(false)}
  };
  for(const id of ['go','custom'])$(id+'Mode').onclick=()=>{
   if(mode()===id)return;read();select(id);status.textContent=''
  };
  for(const el of [url,chatUrl,models])el.addEventListener('input',()=>{
   read();++lookup;key.value='';syncState();refresh.disabled=false;
   if(el===models)showChoices([]);
   message.textContent='地址已更改，请核对配置后保存。'
  });
  chat.oninput=()=>{edited[mode()]=true};
  choices.onchange=()=>{
   if(!choices.value)return;
   chat.value=choices.value;chat.setCustomValidity('');edited[mode()]=true;choices.value=''
  };
  auto.checked=config.auto;refresh.onclick=loadModels;
  save.onclick=()=>persist(false);build.onclick=()=>persist(true);
  select(config.provider)
 }
 return {open}
})();
