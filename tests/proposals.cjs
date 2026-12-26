// End-to-end browser interaction with a mock of the native command surface.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const go='https://opencode.ai/inference/go';
const custom='https://model.example.invalid/v1';
const marker='mock-key-for-test';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const file={type:'file',title:'本地附件.bin',value:'data:application/octet-stream;base64,cHJpdmF0ZS1maWxl'};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],requests=[],lists=[],writes=[],slots=new Map();
  const flash='deepseek-v4.1-flash',fast=flash+'-fast';
  let list=[fast,flash];
  p.on('pageerror',e=>errors.push(String(e)));
  await p.route(/^https?:/,route=>{errors.push('Unexpected network');return route.abort()});
  // The simulated vault exposes only whether a key exists for this exact set of addresses.
  await p.exposeFunction('invokeMock',(cmd,args)=>{
   if(cmd==='save_model_key'){
    const {slot,endpoints,apiKey}=args;
    if(apiKey!==marker+'-'+slot)errors.push('Wrong credential saved');
    writes.push({slot,endpoints:[...endpoints].sort()});
    slots.set(slot,JSON.stringify([...endpoints].sort()));
    return true;
   }
   if('apiKey' in args||JSON.stringify(args).includes(marker))errors.push('Raw credential in '+cmd);
   if(cmd==='model_key_status')return slots.get(args.slot)===JSON.stringify([...args.endpoints].sort());
   if(cmd==='load_library')return null;
   if(cmd==='save_library')return args.expected+1;
   if(cmd==='list_models'){lists.push(args);return list}
   if(cmd==='run_embeddings'||cmd==='propose_links')requests.push({cmd,...args});
   if(cmd==='run_embeddings')return args.input.map(text=>text.startsWith('斑马')?[.8,.6]:text.startsWith('条纹')?[.6,.8]:[1,0]);
   if(cmd==='propose_links')return [{id:1,reason:'图案构成'},{id:321,reason:'无效'},{id:0,reason:'黑白动物'}];
   errors.push('Unexpected command '+cmd);
   throw Error('Invalid command');
  });
  await p.addInitScript(()=>{
   window.__TAURI__={window:{getCurrentWindow(){return {onCloseRequested(){}}}},
    core:{invoke:(cmd,args)=>window.invokeMock(cmd,args||{})}};
  });
  await p.goto(pathToFileURL(path.resolve('dist/index.html')).href);
  await p.waitForSelector('.node.center');
  await p.evaluate(({png,file})=>{
   Object.assign(word(0),{pics:[png],note:'候选词的私密笔记',refs:[file]});
   render();
  },{png,file});
  await p.waitForFunction(()=>document.querySelector('.node.center img')?.naturalWidth===320);
  const thumbnail=await p.getAttribute('.node.center img','src');
  assert(thumbnail.startsWith('data:image/')&&thumbnail!==png);
  const settings=async()=>{
   await p.locator('header [title=设置]').click();
   await p.locator('[data-tab="model"]').click();
   assert.equal(await p.inputValue('#key'),'');
  };
  const waitModel=value=>p.waitForFunction(v=>document.getElementById('llmModel').value===v,value);
  await settings();
  assert.equal(await p.isChecked('#llmAuto'),false);
  await waitModel(flash);
  assert.deepEqual(lists[0],{endpoint:go+'/v1/models',keySlot:'none'});
  list=[fast];
  await p.click('#llmRefresh');await waitModel('');
  list=[fast,'deepseek-4.1-flash'];
  await p.click('#llmRefresh');await waitModel('deepseek-4.1-flash');
  list=[fast,flash];
  await p.click('#llmRefresh');await waitModel(flash);
  await p.check('#llmAuto');await p.fill('#key',marker+'-go');await p.click('#saveApi');
  await p.waitForSelector('#modal',{state:'hidden'});
  assert.deepEqual(writes,[{slot:'go',endpoints:[]}]);
  assert(lists.every(q=>q.keySlot==='none'&&q.endpoint===go+'/v1/models'));
  await p.evaluate(()=>edit());
  await p.fill('#name','黑白条纹');await p.fill('#note','仅本机保留的备注');
  await p.locator('#modal .primary').click();
  await p.waitForSelector('#runProposals');
  assert.deepEqual(requests,[],'automatic preview started analysis without consent');
  const expected=await p.evaluate(()=>Object.fromEntries(data.words.map(w=>[w.id,[w.name,...w.tags].join(' / ')])));
  const run=async()=>{
   assert.equal(await p.locator('#modal input[type=password]').count(),0);
   await p.click('#runProposals');
   await p.waitForSelector('#proposals');
  };
  await run();
  const results=p.locator('.proposal');
  assert.deepEqual(await results.locator('strong').allTextContents(),['斑马','条纹']);
  assert(await p.locator('#confirmLinks').isDisabled());
  assert.equal(await p.evaluate(()=>edges(current).length),0);
  assert.deepEqual(requests.map(c=>c.cmd),['run_embeddings','propose_links']);
  const [embedding,req]=requests;
  assert.equal(embedding.endpoint,go+'/openai/v1/embeddings');
  assert.equal(embedding.model,'qwen3-embedding-8b');
  assert.deepEqual(embedding.input,[expected[20],...Object.values(expected).slice(0,20)]);
  assert.equal(req.endpoint,go+'/openai/v1/chat/completions');
  assert.equal(req.model,flash);
  assert.match(req.sessionId,/^[0-9a-f-]{36}$/);
  assert.equal(req.subject,expected[20]);
  assert.equal(req.candidates.length,20);
  assert(req.candidates.every((c,i,a)=>!i||a[i-1].score>=c.score));
  for(const c of req.candidates){
   assert.deepEqual(Object.keys(c).sort(),['id','name','score']);
   assert.equal(c.name,expected[c.id]);
  }
  await p.click('#allProposals');
  await results.first().locator('.labelInput').fill('配色联想');
  await p.click('#confirmLinks');
  assert.deepEqual(await p.evaluate(()=>edges(20)),[[20,0,'配色联想'],[20,1,'图案构成']]);
  await p.evaluate(()=>{word(2).tags.push('新标签');openLinkAssistant()});
  await p.click('#runProposals');
  await p.waitForFunction(()=>document.getElementById('analyzeStatus')?.textContent.includes('没有选出'));
  assert.deepEqual(requests.filter(c=>c.cmd==='run_embeddings').map(c=>c.input.length),[21,1]);
  assert.deepEqual(requests[2].input,[expected[2]+' / 新标签']);
  assert(!requests[3].candidates.some(c=>[0,1,20].includes(c.id)));
  assert.notEqual(requests[3].sessionId,req.sessionId);
  await p.click('#runProposals');
  await p.waitForFunction(()=>!document.getElementById('runProposals').disabled);
  assert.equal(requests.length,5);
  assert.equal(requests.pop().sessionId,requests[3].sessionId,'reuse the session on a retry');
  assert(requests.every(c=>c.keySlot==='go'));
  assert.equal(writes.length,1,'Go should use the same saved key for both models and repeated requests');

  // A missing Windows credential must not fall back to unauthenticated Go analysis.
  slots.delete('go');
  await p.evaluate(()=>openLinkAssistant(19));
  await p.click('#runProposals');
  await p.waitForFunction(()=>document.getElementById('analyzeStatus')?.textContent.includes('密钥'));
  assert.equal(requests.length,4);

  // Save a separate custom credential, bound to every configured endpoint.
  await p.keyboard.press('Escape');
  await settings();
  await p.click('#customMode');
  const endpoints=[custom+'/embeddings','https://chat.example.invalid/v1/chat/completions',custom+'/models'];
  await p.fill('#endpoint',endpoints[0]);await p.fill('#model','custom-vector');
  await p.fill('#llmUrl',endpoints[1]);await p.fill('#llmModel','custom-chat');
  await p.fill('#llmModelsUrl',endpoints[2]);
  const share=async accept=>{
   await p.fill('#key',marker+'-custom');
   const request=p.waitForEvent('dialog');
   const click=p.click('#saveApi');
   const d=await request;
   assert.equal(d.type(),'confirm');
   assert(endpoints.every(url=>d.message().includes(new URL(url).origin)));
   assert(!d.message().includes(marker));
   await (accept?d.accept():d.dismiss());await click;
  };
  await share(false);
  assert.equal(writes.length,1,'declined cross-origin sharing should not save a key');
  await share(true);
  await p.waitForSelector('#modal',{state:'hidden'});
  assert.deepEqual(writes[1],{slot:'custom',endpoints:[...endpoints].sort()});
  await settings();
  list=['custom-chat'];
  await p.click('#llmRefresh');
  await p.waitForFunction(()=>Array.from(document.getElementById('llmChoices').options).some(o=>o.value==='custom-chat'));
  assert.deepEqual(lists.at(-1),{endpoint:endpoints[2],keySlot:'custom'});
  // A different destination must not inherit the custom credential.
  await p.fill('#llmModelsUrl','https://other.example.invalid/v1/models');
  list=['unbound'];
  await p.click('#llmRefresh');
  await p.waitForFunction(()=>Array.from(document.getElementById('llmChoices').options).some(o=>o.value==='unbound'));
  assert.deepEqual(lists.at(-1),{endpoint:'https://other.example.invalid/v1/models',keySlot:'none'});
  await p.keyboard.press('Escape');
  await p.evaluate(()=>openLinkAssistant(19));
  assert.equal(requests.length,4);
  await run();
  assert.deepEqual(requests.slice(4).map(c=>[c.keySlot,c.endpoint,c.model]),[
   ['custom',endpoints[0],'custom-vector'],['custom',endpoints[1],'custom-chat']
  ]);
  for(const c of requests){
   assert.deepEqual(Object.keys(c).sort(),c.cmd==='run_embeddings'?
    ['cmd','endpoint','input','keySlot','model']:['candidates','cmd','endpoint','keySlot','model',...(c.keySlot==='go'?['sessionId']:[]),'subject']);
   const payload=JSON.stringify(c);
   for(const value of [png,thumbnail,file.title,file.value,'候选词的私密笔记','仅本机保留的备注',marker]){
    assert(!payload.includes(value),'private material reached '+c.cmd);
   }
  }
  assert.equal(await p.evaluate(m=>JSON.stringify([data,localStorage,sessionStorage,vecIndex]).includes(m),marker),false);
  assert.deepEqual(errors,[]);
  console.log('PASS assisted links: shared key slots, model selection, consent, incremental vectors, editable proposals and private data');
 }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,500),e.stack.split('\n').slice(-2));process.exitCode=1})
