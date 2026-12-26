// End-to-end browser interaction with a mock of the native command surface.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  p.on('pageerror',e=>errors.push(String(e)));
  await p.route(/^https?:/,route=>{errors.push('Unexpected network');return route.abort()});
  await p.addInitScript(()=>{
   window.logCalls=[];
   window.list=['deepseek-v4.1-flash-fast','deepseek-v4.1-flash'];
   window.__TAURI__={window:{getCurrentWindow(){return {onCloseRequested(){}}}},core:{invoke:async(cmd,args)=>{
    const {apiKey,...safe}=args||{};
    logCalls.push({cmd,...safe});
    if(cmd==='load_library')return null;
    if(cmd==='save_library')return args.expected+1;
    if(cmd==='list_models')return list;
    if(cmd==='run_embeddings')return args.input.map(text=>text.startsWith('斑马')?[.8,.6]:text.startsWith('条纹')?[.6,.8]:[1,0]);
    if(cmd==='propose_links')return [{id:1,reason:'图案构成'},{id:321,reason:'无效'},{id:0,reason:'黑白动物'}];
    throw Error('Invalid command')
   }}};
  });
  await p.goto(pathToFileURL(path.resolve('dist/index.html')).href);
  await p.waitForSelector('.node.center');
  await p.locator('header [title=设置]').click();
  await p.locator('[data-tab="language"]').click();
  const model=()=>p.inputValue('#llmModel');
  assert.equal(await model(),'deepseek-v4.1-flash');
  await p.evaluate(()=>{window.list=['deepseek-v4.1-flash-fast']});
  await p.click('#llmRefresh');assert.equal(await model(),'');
  await p.evaluate(()=>window.list.push('deepseek-v4.1-flash'));
  await p.click('#llmRefresh');await p.check('#llmAuto');await p.click('#llmSave');
  await p.evaluate(()=>edit());
  await p.fill('#name','黑白条纹');await p.fill('#note','仅本机保留的备注');
  await p.locator('#modal .primary').click();
  await p.waitForSelector('#runProposals');
  assert.deepEqual(await p.evaluate(()=>logCalls.filter(c=>c.cmd==='run_embeddings'||c.cmd==='propose_links')),[]);
  const run=async()=>{
   await p.fill('#languageSecret','mock-key-for-test');
   await p.click('#runProposals');
   await p.waitForSelector('#proposals');
  };
  await run();
  const results=p.locator('.proposal');
  assert.deepEqual(await results.locator('strong').allTextContents(),['斑马','条纹']);
  assert(await p.locator('#confirmLinks').isDisabled());
  assert.equal(await p.evaluate(()=>edges(current).length),0);
  const req=await p.evaluate(()=>logCalls.find(c=>c.cmd==='propose_links'));
  assert(!JSON.stringify(req).includes('仅本机保留的备注'));
  assert.equal(req.candidates.length,20);
  assert(req.candidates.every((c,i,a)=>!i||a[i-1].score>=c.score));
  await p.click('#allProposals');
  await results.first().locator('.labelInput').fill('配色联想');
  await p.click('#confirmLinks');
  assert.deepEqual(await p.evaluate(()=>edges(20)),[[20,0,'配色联想'],[20,1,'图案构成']]);
  await p.evaluate(()=>{word(2).tags.push('新标签');openLinkAssistant()});
  await p.fill('#languageSecret','mock-key-for-test');await p.click('#runProposals');
  await p.waitForFunction(()=>document.getElementById('analyzeStatus')?.textContent.includes('没有选出'));
  assert.deepEqual(await p.evaluate(()=>logCalls.filter(c=>c.cmd==='run_embeddings').map(c=>c.input.length)),[21,1]);
  assert.equal(await p.evaluate(()=>JSON.stringify([data,localStorage,sessionStorage,vecIndex]).includes('mock-key-for-test')),false);
  assert.deepEqual(errors,[]);
  console.log('PASS assisted links: models, consent, incremental vectors, ordered editable proposals, batch save, excluded IDs and private data');
 }finally{await browser.close()}
})().catch(e=>{console.error(String(e).slice(0,500),e.stack.split('\n').slice(-2));process.exitCode=1})
