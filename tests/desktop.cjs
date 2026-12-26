// Exercise an isolated WebView2 profile and a real loopback embedding response.
// The library itself lives in the Windows account. This test never issues writes to it.
const {chromium}=require('playwright-core');
const {spawn}=require('node:child_process');
const path=require('node:path'), fs=require('node:fs'), http=require('node:http'), os=require('node:os');
const assert=require('node:assert/strict');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const bind=server=>new Promise((resolve,reject)=>{
 server.once('error',reject);
 server.listen(0,'127.0.0.1',()=>resolve(server.address().port))
});
(async()=>{
 const exe=path.resolve(process.argv[2]);
 assert(fs.statSync(exe).isFile());
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'SuperEagleQA-'));
 const probe=http.createServer();
 const port=await bind(probe);
 await new Promise(resolve=>probe.close(resolve));
 let input;
 const mock=http.createServer((req,res)=>{
    if(req.url==='/v1/models'){
     res.setHeader('Content-Type','application/json');
     return res.end(JSON.stringify({data:[{id:'local-test'}]}));
    }
    let raw='';req.on('data',c=>{raw+=c});
    req.on('end',()=>{
     if(req.url==='/v1/chat/completions'){
      res.setHeader('Content-Type','application/json');
      return res.end(JSON.stringify({choices:[{message:{content:JSON.stringify([{id:9,reason:'颜色相似'},{id:14,reason:'未知编号'}])}}]}));
     }
     input=JSON.parse(raw);
     res.writeHead(200,{'Content-Type':'application/json'});
     res.end(JSON.stringify({data:[{index:1,embedding:[0,1]},{index:0,embedding:[1,0]}]}));
    })
 });
 const endpoint='http://127.0.0.1:'+await bind(mock)+'/v1/embeddings';
 const child=spawn(exe,process.argv.slice(3),{
   windowsHide:true, cwd:path.dirname(exe),stdio:'ignore',
   env:{...process.env,WEBVIEW2_USER_DATA_FOLDER:profile,
     WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+port}
 });
 let browser;
 try{
   for(let n=0;n<160;n++){
     if(child.exitCode!==null)throw Error('Native process exited with '+child.exitCode);
     try{browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:6500});break}catch{}
     await delay(350);
   }
   assert(browser,'WebView2 did not start');
   let page;
   for(let n=0;n<190;n++){
    page=browser.contexts().flatMap(c=>c.pages()).find(p=>/^https?:\/\/tauri\.localhost(?:\/|$)/.test(p.url()));
    if(page)break;
    await delay(400);
   }
   assert(page,'app origin did not load');
   const errors=[];
   page.on('pageerror',e=>errors.push(String(e).slice(0,200)));
   await page.waitForSelector('.node.center',{timeout:60000});
   const result=await page.evaluate(async endpoint=>{
    const invoke=window.__TAURI__.core.invoke;
    const disk=await invoke('load_library');
    if(disk&&!JSON.parse(disk).data.words.length)throw Error('unreadable database');
    const vectors=await invoke('run_embeddings',{endpoint,model:'local-test',keySlot:'none',input:['test A','test B']});
    return {title:document.title,clean:!dirty,coverTokens:typeof coverSeq==='number',words:data.words.length, nodes:document.querySelectorAll('.node').length,vectors}
   },endpoint);
   assert(result.clean&&result.words>=1);
   assert(result.coverTokens,'expected updated thumbnail handling');
   assert.deepEqual(result.vectors,[[1,0],[0,1]]);
   assert.deepEqual(input.input,['test A','test B']);
   const extra=await page.evaluate(async endpoint=>{
    const invoke=window.__TAURI__.core.invoke,base=endpoint.replace(/embeddings$/,'');
    const models=await invoke('list_models',{endpoint:base+'models',keySlot:'none'});
    const links=await invoke('propose_links',{endpoint:base+'chat/completions',keySlot:'none',model:models[0],subject:'测试甲',
       candidates:[{id:9,name:'测试乙',score:.81}]});
    return {models,links}
   },endpoint);
   assert.deepEqual(extra,{models:['local-test'],links:[{id:9,reason:'颜色相似'}]});
   // An empty custom profile avoids any request to the public Go model list
   // and doesn't open an actual user credential.
   await page.evaluate(()=>{config.provider='custom';config.custom=structuredClone(defaults.custom)});
   await page.locator('button[title="设置"]').click();
   await page.locator('[data-tab="model"]').click();
   await page.waitForSelector('#rebuild');
   assert.equal(await page.locator('#key').inputValue(),'');
   assert.equal(await page.locator('#modal input[type="password"]').count(),1);
   assert.equal(await page.locator('#llmModel').count(),1);
   assert.deepEqual(errors,[]);
   console.log('Native WebView2 loaded, storage read, mock request, settings OK',result.title,'WebView2',browser.version());
   await page.evaluate(()=>{setTimeout(()=>window.__TAURI__.window.getCurrentWindow().destroy(),50)});
   for(let i=0;i<50&&child.exitCode===null;i++)await delay(100);
 }finally{
   if(browser)await browser.close().catch(()=>{});
   if(child.exitCode===null)child.kill();
   mock.close();
   // Do not remove the profile before WebView2 has released its file handles.
   await delay(1600);
   if(path.dirname(profile)===path.resolve(os.tmpdir())&&/^SuperEagleQA-[A-Za-z0-9]{6}$/.test(path.basename(profile))){
     try{fs.rmSync(profile,{recursive:true,maxRetries:3,retryDelay:500})}catch{console.warn('Temporary test profile still in use')}
   }
 }
})().catch(e=>{console.error(String(e).slice(0,600));process.exitCode=1})
