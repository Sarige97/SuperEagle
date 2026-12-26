// npm run build && node tests/embeddings.cjs
// Local HTML only. Mock the Tauri boundary, never an external embedding provider.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const html = file => pathToFileURL(path.resolve(__dirname,'..',file)).href;
const secret = 'TEST-ONLY-DO-NOT-PERSIST-347'; // Synthetic marker, not a credential.
const endpoint = 'https://embedding.example.invalid/v1/embeddings';
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const original = {
  words:Array.from({length:35},(_,i)=>({
    id:i+40, name:'词条'+i, tags:['分类'+i,'共享'], note:'私人草稿 '+i,
    pics:i===0?[png,3]:[], favorite:i===1,
    refs:i===0?[
      {type:'file',title:'私人笔记.bin',value:'data:application/octet-stream;base64,AP8=',size:2},
      {type:'link',title:'参考网址',value:'https://example.invalid/private'},
      {type:'text',title:'记录',value:'这段文字不应发送'}
    ]:[]
  })),
  edges:[[40,43,'人工记录']], ignored:[[40,44]], seq:75, layout:{42:{x:127,y:14}}
};

async function launch() {
  if(process.env.CHROME_PATH)return chromium.launch({executablePath:process.env.CHROME_PATH});
  for (const channel of ['chrome','msedge',undefined]) {
    try {return await chromium.launch({channel});}
    catch(e) {if(!channel)throw e;}
  }
}

async function runIsolated(browser, test) {
  const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  try {
    const page = await context.newPage(), errors=[];
    page.setDefaultTimeout(20000);
    await context.route(/^https?:/i, route => {errors.push('Unexpected network access');return route.abort();});
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,160))});
    await test(page);
    assert.deepEqual(errors,[]);
    assert.equal(await page.locator('#warning').isVisible(),false);
  } finally {await context.close();}
}

async function modelSettings(page) {
  await page.locator('header [title="设置"]').click();
  await page.locator('[data-tab="model"]').click();
  assert.equal(await page.locator('[data-tab="language"]').count(),0);
  assert.equal(await page.locator('#modal input[type="password"]:visible').count(),1);
  assert.equal(await page.inputValue('#key'),'');
  assert(await page.locator('#llmModel').isVisible());
}

async function checkNoSecrets(page) {
  // Inspect durable web storage, including the vector cache and any Blob values.
  const leaked = await page.evaluate(async marker => {
    if (JSON.stringify([localStorage,sessionStorage]).includes(marker)) return true;
    for(const {name} of await indexedDB.databases()){
      const read=req=>new Promise((ok,no)=>{
        req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
      });
      const db=await read(indexedDB.open(name));
      try{
        for(const store of db.objectStoreNames) {
          const s=db.transaction(store).objectStore(store);
          const sets=await Promise.all([read(s.getAllKeys()),read(s.getAll())]);
          if(JSON.stringify(sets).includes(marker))return true;
          for(const row of sets[1])if(row instanceof Blob && (await row.text()).includes(marker))return true;
        }
      }finally{ db.close(); }
    }
    return false;
  },secret);
  assert.equal(leaked,false,'API key reached persistent storage');
}

async function nativeTests(page) {
  const calls=[], unexpected=[], writes=[], lists=[];
  // Simulate only the slot's existence and destination binding. Nothing can retrieve a raw key.
  const slots=new Map();
  let invalid=false, exported;
  await page.exposeFunction('mockNative',async (cmd,args)=>{
    if(cmd!=='save_model_key'&&('apiKey' in args||JSON.stringify(args).includes(secret))){
      unexpected.push('plaintext key in '+cmd);
      throw Error('plaintext credential');
    }
    if(cmd==='load_library')return JSON.stringify({rev:1,data:original});
    if(cmd==='save_download') {
      exported=Buffer.from(args.content,'base64').toString('utf8');
      return 'mock-download';
    }
    if(cmd==='model_key_status'||cmd==='save_model_key'){
      const {slot,endpoints,apiKey}=args;
      if(!['go','custom'].includes(slot)||!Array.isArray(endpoints)){
        unexpected.push('invalid slot or endpoints for '+cmd);
        throw Error('invalid key request');
      }
      const binding=JSON.stringify([...endpoints].sort());
      if(cmd==='model_key_status')return slots.get(slot)===binding;
      writes.push({slot,endpoints,removed:apiKey===''});
      if(apiKey==='')slots.delete(slot);
      else{
        if(apiKey!==secret+'-'+slot)unexpected.push('wrong credential for '+slot);
        slots.set(slot,binding);
      }
      return slots.has(slot);
    }
    if(cmd==='list_models'){
      lists.push(args);
      return ['deepseek-v4.1-flash'];
    }
    if(cmd!=='run_embeddings') {
      unexpected.push(cmd);
      throw Error('unexpected write or invoke '+cmd);
    }
    calls.push(args);
    if(invalid)return args.input.map(()=>[0,0]);
    // The highest-ranked neighbor deliberately differs for the two providers.
    const near=args.model==='mock-v2'?2:1;
    return args.input.map(name => {
      const i=Number(name.match(/^词条(\d+)/)[1]);
      return i===0?[3,0]:i===near?[2,0]:[0,1];
    });
  });
  await page.addInitScript(()=>{
    window.__TAURI__={
      window:{getCurrentWindow:()=>({onCloseRequested(){}})},
      core:{invoke:(cmd,args)=>window.mockNative(cmd,args||{})}
    };
  });
  const el=s=>page.locator(s);
  const scores=el('#panel .list .item').filter({hasText:'语义相似度'});
  const ranked=async name=>{
    await scores.first().waitFor();
    assert.equal(await scores.first().locator('strong').innerText(),name);
    assert.match(await scores.first().innerText(),/100%/);
  };
  const rebuild=async (accept=true)=>{
    assert.equal(await page.inputValue('#key'),'','stored credentials should never be read into the form');
    const request=page.waitForEvent('dialog');
    const click=el('#rebuild').click();
    const d=await request;
    assert.equal(d.type(),'confirm');
    assert(d.message().includes('35') && !d.message().includes(secret));
    await (accept?d.accept():d.dismiss());
    await click;
    if(accept)assert.equal(await page.inputValue('#key'),'');
  };
  const forget=async accept=>{
    const request=page.waitForEvent('dialog');
    const click=el('#forgetKey').click();
    const d=await request;
    assert.equal(d.type(),'confirm');
    assert(!d.message().includes(secret));
    await (accept?d.accept():d.dismiss());
    await click;
  };
  let thumbnail;
  const verifyCalls=(url,model,slot)=>{
    const batch=calls.splice(0);
    assert.deepEqual(batch.map(c=>c.input.length),[32,3]);
    for(const c of batch) {
      assert.deepEqual(Object.keys(c).sort(),['endpoint','input','keySlot','model']);
      assert.equal(c.endpoint,url);
      assert.equal(c.model,model);
      assert.equal(c.keySlot,slot);
      const payload=JSON.stringify(c);
      for(const value of [png,thumbnail,'私人草稿',...original.words[0].refs.flatMap(r=>[r.title,r.value])]){
        assert(!payload.includes(value),'private material reached embedding request');
      }
    }
    assert.deepEqual(batch.flatMap(c=>c.input),original.words.map(w=>[w.name,...w.tags].join(' / ')));
  };
  await page.goto(html('dist/index.html'));
  await el('.node.center').waitFor();
  await page.waitForFunction(()=>document.querySelector('.node.center img')?.naturalWidth===320);
  thumbnail=await el('.node.center img').getAttribute('src');
  assert(thumbnail.startsWith('data:image/')&&thumbnail!==png);
  await modelSettings(page);
  const goUrl=await page.inputValue('#endpoint');
  assert.equal(goUrl,'https://opencode.ai/inference/go/openai/v1/embeddings');
  assert.equal(await page.inputValue('#model'),'qwen3-embedding-8b');
  await page.waitForFunction(()=>document.getElementById('llmModel').value==='deepseek-v4.1-flash');
  assert.deepEqual(lists[0],{endpoint:'https://opencode.ai/inference/go/v1/models',keySlot:'none'});
  await el('#key').fill(secret+'-go');
  await el('#saveApi').click();
  await el('#modal').waitFor({state:'hidden'});
  assert.deepEqual(writes,[{slot:'go',endpoints:[],removed:false}]);
  assert.equal(calls.length,0);
  await modelSettings(page);
  await rebuild(false);
  assert.equal(calls.length,0,'cancelled confirmation still caused an invocation');
  await rebuild();
  await el('#status').filter({hasText:'已完成'}).waitFor();
  verifyCalls(goUrl,'qwen3-embedding-8b','go');
  await ranked('词条1');
  await checkNoSecrets(page);

  await el('#customMode').click();
  await el('#endpoint').fill(endpoint);
  await el('#model').fill('mock-v2');
  await el('#llmUrl').fill('');
  await el('#llmModelsUrl').fill('');
  await el('#llmModel').fill('');
  await el('#key').fill(secret+'-custom');
  await el('#saveApi').click();
  await el('#modal').waitFor({state:'hidden'});
  assert.deepEqual(writes,[
    {slot:'go',endpoints:[],removed:false},
    {slot:'custom',endpoints:[endpoint],removed:false}
  ]);
  assert.equal(calls.length,0,'saving configuration must not trigger vectorization');
  assert.equal(await scores.count(),0,'stale vectors remained active after switching providers');
  await checkNoSecrets(page);
  await modelSettings(page);
  assert.equal(await page.inputValue('#endpoint'),endpoint);
  await rebuild();
  await el('#status').filter({hasText:'已完成'}).waitFor();
  verifyCalls(endpoint,'mock-v2','custom');
  await ranked('词条2');

  invalid=true;
  await rebuild();
  await el('#status').filter({hasText:'未替换索引'}).waitFor();
  assert(calls.length>0);
  await ranked('词条2');
  await page.reload();
  await ranked('词条2');
  await modelSettings(page);
  assert.equal(await page.inputValue('#model'),'mock-v2');
  assert.equal(writes.length,2,'rebuilding or reloading unexpectedly rewrote credentials');
  await forget(false);
  assert.equal(writes.length,2,'cancelled deletion erased a key');
  await forget(true);
  await page.reload();
  await ranked('词条2');
  await modelSettings(page);
  assert.equal(slots.has('custom'),false);
  assert.equal(slots.has('go'),true);
  assert.deepEqual(writes.map(w=>[w.slot,w.removed]),[['go',false],['custom',false],['custom',true]]);
  invalid=false;calls.length=0;
  await rebuild();
  await el('#status').filter({hasText:'已完成'}).waitFor();
  verifyCalls(endpoint,'mock-v2','none');
  await el('#goMode').click();
  assert.equal(await page.inputValue('#endpoint'),goUrl);
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(()=>data),original);
  const saved=page.waitForEvent('dialog');
  const click=el('.nav-bottom').getByText('导出备份').click();
  const notice=await saved;
  await notice.accept();await click;
  assert(exported && !exported.includes(secret) && !exported.includes(endpoint));
  assert.deepEqual(JSON.parse(exported).data,original);
  assert.deepEqual(unexpected,[],'model changes must not overwrite the source library');
  await checkNoSecrets(page);
  console.log('PASS mock Tauri: consent, key slots, deletion, keyless custom API, provider switch, recovery and private data');
}

async function browserTests(page) {
  const el=s=>page.locator(s);
  const legacy={rev:5,data:{
    words:[
      {id:30,name:'山脊',cat:'风景',note:'逐日',pics:[png]},
      {id:31,name:'山谷',cat:'',note:'记录',pics:[0]}
    ],edges:[[30,31,'起伏']],ignored:[],seq:32
  }};
  await page.goto(html('SuperEagle.html'));
  await el('.node.center').waitFor();
  // Older builds kept the embedding and chat profiles in separate settings.
  const oldChat={url:'https://chat.example.invalid/v1/chat/completions',modelsUrl:'https://chat.example.invalid/v1/models',model:'legacy-chat'};
  await page.evaluate(({endpoint,oldChat})=>{
    localStorage.setItem('abs-configuration-v1',JSON.stringify({
      provider:'custom',go:{url:'https://opencode.ai/inference/go/openai/v1/embeddings',model:'qwen3-embedding-8b'},
      custom:{url:endpoint,model:'legacy-vector'}
    }));
    localStorage.setItem('supereagle-language-v1',JSON.stringify({provider:'custom',auto:true,custom:oldChat}));
  },{endpoint,oldChat});
  // Seed only v1's original record. V2 must read it without changing it.
  await page.evaluate(record=>new Promise((ok,no)=>{
    const tx=db.transaction('local','readwrite');
    tx.objectStore('local').put(record,'source');
    tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error);
  }),legacy);
  await page.reload();
  await el('.node.center[title="山脊"]').waitFor();
  assert.deepEqual(await el('.details-tags .tag').allTextContents(),['风景']);
  // The node may show a generated thumbnail, but the library must keep the exact source.
  await page.waitForFunction(()=>document.querySelector('.node.center img')?.naturalWidth>0);
  assert.equal(await page.evaluate(()=>word(current).pics[0]),png);
  await el('#panel [title="编辑关键词"]').click();
  await el('#tagInput').fill('地形');
  await el('#modal .primary').click();
  const records=()=>page.evaluate(()=>new Promise((ok,no)=>{
    const tx=db.transaction('local'), store=tx.objectStore('local');
    const v1=store.get('source'),v2=store.get('source:v2');
    tx.oncomplete=()=>ok([v1.result,!!v2.result]);tx.onabort=()=>no(tx.error);
  }));
  assert.deepEqual(await records(),[legacy,true]);
  await page.reload();
  await el('.node.center[title="山脊"]').waitFor();
  assert.deepEqual(await el('.details-tags .tag').allTextContents(),['风景','地形']);
  await modelSettings(page);
  assert(await el('#key').isDisabled(),'web demo should not accept credentials');
  assert.equal(await page.inputValue('#endpoint'),endpoint);
  assert.equal(await page.inputValue('#model'),'legacy-vector');
  assert.equal(await page.inputValue('#llmUrl'),oldChat.url);
  assert.equal(await page.inputValue('#llmModelsUrl'),oldChat.modelsUrl);
  assert.equal(await page.inputValue('#llmModel'),oldChat.model);
  assert(await el('#llmAuto').isChecked());
  await el('#rebuild').click();
  await el('#status').filter({hasText:'模拟完成'}).waitFor();
  const merged=await page.evaluate(()=>JSON.parse(localStorage.getItem('abs-configuration-v1')));
  assert.equal(merged.custom.chatModel,oldChat.model);
  assert.equal(merged.custom.chatUrl,oldChat.url);
  assert.equal(merged.custom.modelsUrl,oldChat.modelsUrl);
  assert.equal(merged.auto,true);
  await page.keyboard.press('Escape');
  await checkNoSecrets(page);

  const backup=structuredClone(legacy.data);
  backup.words[0].name='溪流';
  await el('.nav-bottom').getByText('导入').click();
  await el('#importFile').setInputFiles({
    name:'v1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,data:backup}))
  });
  await el('#applyImport').waitFor();
  assert.equal(await el('#panel h1').innerText(),'山脊','preview overwrote the library');
  await el('#applyImport').click();
  await el('.node.center[title="溪流"]').waitFor();
  await page.reload();
  await el('.node.center[title="溪流"]').waitFor();
  assert.deepEqual(await records(),[legacy,true]);
  const actual=await page.evaluate(()=>data);
  assert.deepEqual(actual.words.map(w=>w.tags),[['风景'],[]]);
  assert.deepEqual(actual.words.map(w=>w.pics),[[png],[0]]);
  assert.deepEqual(actual.words.map(w=>w.note),['逐日','记录']);
  assert.deepEqual(actual.edges,backup.edges);
  assert.deepEqual(actual.words.map(w=>w.refs),[[],[]]);
  console.log('PASS browser: v1 migration, simulated rebuild, v1 backup import and v1 source isolation');
}

(async()=>{
  const browser=await launch();
  try {
    await runIsolated(browser,nativeTests);
    await runIsolated(browser,browserTests);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
