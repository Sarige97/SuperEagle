// The assistant proposes edges. Only an explicit selection mutates the library.
function eligibleLinks(id) {
 const blocked=new Set([id,...edges(id).map(e=>other(e,id)),...data.ignored.map(e=>other(e,id))]);
 return data.words.filter(w=>!blocked.has(w.id))
}
function openLinkAssistant(id=current){
 const lang=getLanguageSettings(),embedding={...config[config.provider]};
 const eligible=eligibleLinks(id);
 if(!eligible.length){toast('暂无未关联的词，先添加几个关键词吧');return}
 const pool=[word(id),...eligible];
 const indexId=identity(),cached=vecIndex?.identity===indexId?vecIndex.rows:{};
 const pending=pool.filter(w=>cached[w.id]?.name!==vectorText(w));
 let ready=!!(lang.url&&lang.model&&embedding.url&&embedding.model);
 try{new URL(lang.url);new URL(embedding.url)}catch{ready=false}
 const go=config.provider==='go',sameKey=go&&lang.provider==='go'&&
   [lang.url,embedding.url].every(u=>{try{return new URL(u).origin==='https://opencode.ai'}catch{return false}});
 const first=!!pending.length, keyInput=(name,label)=>`<label>${label}<input autocomplete="off" type="password" placeholder="仅用于本次分析" id="${name}"></label>`;
 dialog('帮我找关联',`<div id="analyzeBody">
  <div class="row linkFocus">${thumb(id)}<b class="cut grow">${itemName(id)}</b><span class="hint">${eligible.length} 个可选词</span></div>
  ${nativeMode?`<div class="list">
    <button class="modelSummary" onclick="settings('model')"><span>向量模型</span><strong class="grow cut">${esc(embedding.model||'去设置')}</strong>${icon('next')}</button>
    <button class="modelSummary" onclick="settings('language')"><span>语言模型</span><strong class="grow cut">${esc(lang.model||'去设置')}</strong>${icon('next')}</button>
  </div>
  <p class="info">${ready?(first?'向 '+esc(new URL(embedding.url).origin)+' 发送 '+pending.length+' 个新增或改动的词名及标签，补齐向量。':'已有向量可直接使用。')+'按相似度排序，将当前词和最多 '+Math.min(32,eligible.length)+' 个候选词的名称、标签及分数发给 '+esc(new URL(lang.url).origin)+'，请它筛选并拟定连线文字。服务商可能计费或保留输入。':'请先配置两个模型，也可以直接用本地推荐。'}</p>
  ${ready&&first&&!sameKey?keyInput('embeddingSecret','向量 API Key'):''}
  ${ready?keyInput('languageSecret',sameKey&&first?'OpenCode Go API Key':'语言模型 API Key'):''}`:
  '<p class="info">网页预览用本地线索演示批量关联。桌面版可让模型筛选候选词并起连线名。</p>'}
  <p class="hint" role="status" id="analyzeStatus">只有勾选并确认后才会添加连线。</p>
  <div class="actions"><button class="secondary" onclick="modal.close()">取消</button>
   <button id="localProposals" class="${nativeMode&&ready?'secondary':'primary'}">本地推荐</button>
   ${nativeMode&&ready?'<button class="primary" id="runProposals">同意并分析</button>':''}
  </div></div>`);
 $('localProposals').onclick=()=>{
  const suggested=new Map(suggest(id));
  const sorted=[...suggested.keys(),...eligible.map(w=>w.id).filter(n=>!suggested.has(n))];
  const candidates=sorted.slice(0,32).map(n=>({id:n,reason:autoReason(id,n),hint:suggested.get(n)||'其他词条'}));
  showProposals(id,candidates,false)
 };
 if(!$('runProposals'))return;
 const body=$('analyzeBody'),status=$('analyzeStatus'),run=$('runProposals');
 run.onclick=async()=>{
  if(building){status.textContent='另一个分析任务正在运行，请稍后再试。';return}
  const key=$('languageSecret').value.trim(),vecKey=sameKey?key:($('embeddingSecret')?.value.trim()||'');
  if(!key&&lang.provider==='go')return check($('languageSecret'),'请填写本次分析使用的密钥。');
  if(first&&go&&!vecKey)return check($('embeddingSecret'),'请填写向量模型密钥。');
  const active=()=>body.isConnected&&modal.open&&identity()===indexId;
  for(const input of body.querySelectorAll('input'))input.value='';
  for(const b of body.querySelectorAll('button'))b.disabled=true;
  building=true;
  try{
   const rows={};let dims=0;
   for(const w of pool)if(cached[w.id]?.name===vectorText(w)){
    rows[w.id]=cached[w.id];dims=rows[w.id].v.length
   }
   for(let i=0;i<pending.length;i+=32){
    if(!active())return;
    const chunk=pending.slice(i,i+32);
    status.textContent='正在补齐向量 · '+i+' / '+pending.length;
    const input=chunk.map(vectorText);
    const vectors=await window.__TAURI__.core.invoke('run_embeddings',{endpoint:embedding.url,model:embedding.model,apiKey:vecKey,input});
    if(!active())return;
    if(!Array.isArray(vectors)||vectors.length!==chunk.length)throw Error('向量数量不符。');
    vectors.forEach((v,j)=>{
     const norm=Math.sqrt(v.reduce((a,b)=>a+b*b,0));dims=dims||v.length;
     if(!Number.isFinite(norm)||!norm||v.length!==dims)throw Error('向量维度变化或数值异常，请在设置中重新向量化。');
     rows[chunk[j].id]={name:input[j],v:Float32Array.from(v,x=>x/norm)}
    })
   }
   if(!active())return;
   if(first){
    const fresh={identity:indexId,rows:{...cached,...rows}};
    await indexStore(fresh);if(!active())return;
    vecIndex=fresh;render()
   }
   const v=rows[id].v;
   const nearest=eligible.map(w=>{
    const other=rows[w.id];let score=0;
    for(let i=0;i<v.length;i++)score+=v[i]*other.v[i];
    return {id:w.id,name:other.name,score:Math.max(-1,Math.min(1,score))}
   }).sort((a,b)=>b.score-a.score).slice(0,32);
   status.textContent='正在筛选候选词并拟定连线文字…';
   const proposals=await window.__TAURI__.core.invoke('propose_links',{
    endpoint:lang.url,model:lang.model,apiKey:key,subject:rows[id].name,candidates:nearest
   });
   if(!active())return;
   const reasons=new Map(proposals.filter(r=>typeof r?.reason==='string'&&r.reason.trim()).map(r=>[r.id,r.reason.trim().slice(0,40)]));
   const picked=nearest.filter(n=>reasons.has(n.id)).map(n=>({...n,reason:reasons.get(n.id)}));
   if(picked.length)showProposals(id,picked,true);
   else status.textContent='模型没有选出合适的关联，可以改用本地推荐。'
  }catch(error){
   if(active())status.textContent='分析未完成，词条已保留。'+String(error).slice(0,140);
  }finally{
   building=false;
   for(const b of body.querySelectorAll('button'))b.disabled=false;
   if($('rebuild'))$('rebuild').disabled=false
  }
 }
}

function showProposals(id,items,ai){
 const ready=items.filter(r=>r.id!==id&&word(r.id)&&!edge(id,r.id));
 if(!ready.length){modal.close();toast('暂无适合的候选词');return}
 dialog('选择关联',`<div class="row linkFocus">${thumb(id)}<b class="grow cut">${itemName(id)}</b>
 <button class="minor" id="allProposals">全选</button></div>
 <p class="hint">${ai?'按向量相似度从高到低排序':'本地候选 · 优先展示笔记、标签和已有关系中的线索'}。勾选要连的词，可直接修改连线文字。</p>
 <div id="proposals">${ready.map(({id:n,reason,score,hint},i)=>`
 <div class="proposal row">
  <label class="row grow"><input type="checkbox" value="${i}">${thumb(n)}
   <span class="grow"><strong class="cut">${itemName(n)}</strong><small class="cut">${ai?'相似度 '+(score*100).toFixed(1)+'%':esc(hint)}</small></span>
  </label>
  <input class="labelInput" maxlength="40" placeholder="连线文字（选填）" value="${esc(reason)}" aria-label="${itemName(n)}的连线文字">
 </div>`).join('')}</div>
 <div class="actions"><button class="secondary" onclick="modal.close()">取消</button>
 <button class="primary" id="confirmLinks" disabled>添加关联</button></div>`);
 const boxes=Array.from($('proposals').querySelectorAll('[type=checkbox]'));
 const submit=$('confirmLinks');
 function sync(){
  const count=boxes.filter(b=>b.checked).length;
  submit.disabled=!count;submit.textContent=count?'添加 '+count+' 条关联':'添加关联';
  $('allProposals').textContent=count===boxes.length?'取消全选':'全选'
 }
 $('proposals').onchange=sync;
 $('allProposals').onclick=()=>{
  const mark=!boxes.every(b=>b.checked);
  boxes.forEach(b=>b.checked=mark);sync()
 };
 submit.onclick=async()=>{
  if(dirty){toast('词库未能保存，请先导出备份');return}
  const changes=[];
  for(const box of boxes)if(box.checked){
   const target=ready[+box.value].id;
   if(!word(id)||!word(target)||edge(id,target))continue;
   changes.push([id,target,box.closest('.proposal').querySelector('.labelInput').value.trim()])
  }
  if(!changes.length)return;
  submit.disabled=true;data.edges.push(...changes);
  modal.close();folded.delete(id);render();
  if(lib.hidden)fit();
  if(await save())toast('已添加 '+changes.length+' 条关联')
 }
}
