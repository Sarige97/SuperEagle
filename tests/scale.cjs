// Run with node tests/scale.cjs. Results are timings on this machine, not thresholds.
const {chromium}=require('playwright-core');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(30000);
 const errors=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(pathToFileURL(path.resolve('SuperEagle.html')).href);
 await page.waitForSelector('.node.center');
 const result=await page.evaluate(async()=>{
   const words=Array.from({length:1000},(_,id)=>({id,tags:['种类 '+(id%35)],note:'笔记 '+id,name:'词条'+id,pics:[id%16],refs:[]}));
   const waitFrame=()=>new Promise(res=>requestAnimationFrame(()=>requestAnimationFrame(res)));
   const samples=[];
   for(const width of [3,6]){
    data={words,seq:1000,edges:words.slice(1).map(({id})=>[Math.floor((id-1)/width),id,'联系']),layout:{},ignored:[]};
    const start=performance.now();
    resetGraph();
    const js=performance.now()-start;
    await waitFrame();
    const initialMs=performance.now()-start;
    const total=positions.length,rendered=world.querySelectorAll('.node').length;
    const fs=performance.now();go(1);await waitFrame();
    const clickMs=performance.now()-fs;
    await new Promise(res=>setTimeout(res,450));
    const t=performance.now();library(true);await waitFrame();
    const gridMs=performance.now()-t;
    q.value='词条999';search();const found=lib.querySelectorAll('.card').length;
    const e=performance.now();
    q.value='';library(false);await waitFrame();
    samples.push({width,total,rendered,js,initialMs,clickMs,gridMs,found,switchBack:performance.now()-e})
   }
   return samples
 });
 console.log(result);assert.equal(result[0].total,121);assert.equal(result[1].total,1000);
 for(const r of result){assert.equal(r.found,1);assert(r.rendered<r.total)}
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
})()
