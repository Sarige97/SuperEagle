// npm run build && npm test. A fresh, non-persistent Chromium profile is used.
// To run against the Tauri web bundle: node tests/smoke.cjs dist/index.html
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright-core');

const target = path.resolve(process.argv[2] || path.join(__dirname, '..', 'SuperEagle.html'));
const testWord = '雪原小马';
const file = {name:'调色板.bin', mimeType:'application/octet-stream', buffer:Buffer.from([0,33,255,167,0,9,38])};
const link = 'https://example.invalid/sketch?type=snow&v=1';

async function launch() {
  if (process.env.CHROME_PATH) return chromium.launch({executablePath:process.env.CHROME_PATH});
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch({channel}); }
    catch (e) { if (!channel) throw e; }
  }
}

async function ready(page) {
  await page.locator('.node.center').waitFor();
  assert.equal(await page.locator('#warning').isVisible(), false, 'storage error on startup');
}

async function choose(page, button, files) {
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
  await picker.setFiles(files);
}

async function download(page, button) {
  const [item] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const buffer = await fs.readFile(await item.path());
  return {name:item.suggestedFilename(), buffer};
}

async function quickSearch(page, name) {
  await page.keyboard.press('/');
  await page.locator('#q:focus').fill(name);
  await page.locator('#q').press('ArrowDown');
  assert.equal(await page.locator('#results .quick-active strong').innerText(), name);
  await page.locator('#q').press('Enter');
  await page.locator('.node.center[title="' + name + '"]').waitFor();
}

async function graphTests(page) {
  const el = s => page.locator(s);
  const labels = () => el('.node:not(.suggest) .caption').allTextContents();
  const depth = async n => assert.match(await el('#depth').textContent(), new RegExp('^\\s*'+n+'\\s*层'));
  await depth(4);
  assert.equal(await el('.node.center').getAttribute('title'), '斑马');
  const original = await labels();
  assert(original.includes('触电') && original.includes('国际象棋'));
  await el('#less').click();
  await depth(3);
  await el('#less').click();
  await depth(2);
  const two = await labels();
  assert(two.includes('闪电') && !two.includes('触电'));
  await el('#more').click();
  await depth(3);
  assert((await labels()).includes('触电'));
  await el('#less').click();
  await el('#less').click();
  await depth(1);
  assert(await el('#less').isDisabled());
  const one = await labels();
  assert(one.includes('条纹') && one.includes('黑白') && !one.includes('闪电'));

  // Sample actual screen coordinates during the click. An instantaneous jump
  // or a visually similar replacement DOM node must not satisfy this test.
  const stripes = el('.node[title="条纹"]');
  const old = await stripes.elementHandle();
  await old.evaluate(node => {
    const delta = () => {
      const a = node.getBoundingClientRect(), b = document.querySelector('#field').getBoundingClientRect();
      return Math.hypot(a.x + a.width/2 - b.x - b.width/2, a.y + a.height/2 - b.y - b.height/2);
    };
    node.addEventListener('click', () => {
      node.motion = [delta()];
      const tick = () => {
        node.motion.push(delta());
        if (node.motion.at(-1) > 1 && node.motion.length < 150) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, {once:true, capture:true});
  });
  await stripes.click();
  await page.waitForFunction(n => n.motion?.at(-1) <= 1, old);
  const samples = await old.evaluate(n => {
    if (n !== document.querySelector('.node.center')) throw Error('clicked node was replaced');
    return n.motion;
  });
  assert(samples[0] > 25 && samples.some(d => d > 3 && d < samples[0]-3), 'no intermediate animation frame');
  assert.equal(await el('#panel h1').innerText(),'条纹');
  assert((await labels()).includes('闪电'));
  for (const name of one) assert((await labels()).includes(name), 'lost branch ' + name);
  await el('#back').click();
  assert.equal(await el('.node.center').getAttribute('title'),'斑马');
  await el('#next').click();
  assert.equal(await el('.node.center').getAttribute('title'),'条纹');
  await quickSearch(page,'西瓜');
  assert.equal(await el('#panel h1').innerText(),'西瓜');
  console.log('PASS graph depth, persistent branches, animated focus, history, keyboard search');
}

async function libraryTests(page) {
  const el = s => page.locator(s);
  const tag = name => el('#tagList button').filter({hasText:name});
  const names = () => el('#libMatches .lib-open strong').allInnerTexts();
  await el('.details-tags').getByText('水果',{exact:true}).click();
  assert((await names()).includes('西瓜'));
  await el('#libTab').click();
  await el('.lib-strip').getByText('动物',{exact:true}).click();
  assert((await names()).includes('斑马') && !(await names()).includes('西瓜'));
  await el('#q').fill('斑马');
  assert.deepEqual(await names(), ['斑马']);
  await el('[data-reset]').click();
  await el('[data-list="1"]').click();
  assert.equal(await el('[data-list="1"]').getAttribute('aria-pressed'),'true');
  await el('.lib-open').filter({hasText:'西瓜'}).first().click();
  await el('#panel').getByText('在画布打开').click();
  const before = Number(await el('#starCount').innerText());
  await el('header .primary').click();
  await el('#name').fill(testWord);
  await el('#tagInput').fill('动物，试验标签,动物');
  await el('#tagInput').press('Enter');
  assert.equal(await el('#selectedTags button').count(),2);
  await el('#with').check();
  await el('#relation').fill('条纹对比');
  await el('#modal .primary').click();
  assert.equal(await el('#panel h1').innerText(),testWord);
  assert.equal(await el('#panel .chip[title="条纹对比"] .cut').innerText(),'西瓜');
  await el('#panel [title="收藏词条"]').click();
  assert.equal(Number(await el('#starCount').innerText()),before+1);
  await tag('试验标签').click();
  assert.deepEqual(await names(),[testWord]);
  await el('.card .lib-edit').click();
  await el('#note').fill('晨光里的脚印');
  await el('#tagInput').fill('山谷');
  await el('#modal .primary').click();
  await tag('山谷').click();
  assert.deepEqual(await names(),[testWord]);
  await el('#favorites').getByText(testWord).click();
  assert.equal(await el('#panel section:first-child p').innerText(),'晨光里的脚印');
  assert.equal(await el('.details-tags .tag').count(),3);
  console.log('PASS library filtering, tags, editing, favorites, manual association');
}

async function checkCover(page,pngs) {
  // Original PNGs are persisted in full, while the graph shows an async WebP cover.
  assert.deepEqual(await page.evaluate(()=>word(current).pics),[pngs[1],pngs[0]]);
  await page.waitForFunction(()=>document.querySelector('.node.center img')?.naturalWidth>0);
  const thumb = await page.locator('.node.center img').evaluate(img=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,1,1);
    return {
      webp:img.src.startsWith('data:image/webp;base64,'),
      width:img.naturalWidth,height:img.naturalHeight,
      pixel:Array.from(ctx.getImageData(0,0,1,1).data)
    };
  });
  assert(thumb.webp && thumb.width===thumb.height && thumb.width<=320,'expected a square WebP thumbnail');
  const [r,g,b,a]=thumb.pixel;
  assert(r<20 && g<20 && b>230 && a===255,'thumbnail did not update to the blue cover');
}

async function resourceTests(page) {
  const el = s => page.locator(s);
  await el('[title="添加链接"]').click();
  await el('#refValue').fill('javascript:alert(1)');
  await el('#modal .primary').click();
  assert(await el('#refValue:invalid').isVisible(), 'unsafe URL accepted');
  await el('#refValue').fill(link);
  await el('#refTitle').fill('素材网址');
  await el('#modal .primary').click();
  await el('.ref-row').filter({hasText:'素材网址'}).click();
  assert.equal(await el('.ref-menu a').getAttribute('href'),link);
  await page.keyboard.press('Escape');
  await el('[title="添加文字"]').click();
  await el('#refTitle').fill('色彩笔记');
  await el('#refValue').fill('白色\n<雪>');
  await el('#modal .primary').click();
  await choose(page,el('.ref-actions button[title^="添加文件"]'),file);
  await el('.ref-row').filter({hasText:file.name}).waitFor();
  // Generate two distinct fixtures in memory. No project screenshot files.
  const pngs = await page.evaluate(() => ['red','blue'].map(color=>{
    const c=document.createElement('canvas'), ctx=c.getContext('2d');
    c.width=8; c.height=8; ctx.fillStyle=color; ctx.fillRect(0,0,8,8);
    return c.toDataURL();
  }));
  await choose(page,el('.addpic'),pngs.map((url,i)=>({
    name:i+'.png', mimeType:'image/png', buffer:Buffer.from(url.split(',')[1],'base64')
  })));
  await el('.ref-photos button').nth(1).locator('img').click();
  await el('#modal').getByText('设为封面').click();
  await checkCover(page,pngs);
  console.log('PASS links, text, binary attachment, image upload and cover');
  return pngs;
}

async function storageTests(page, pngs) {
  const el = s => page.locator(s);
  const backup = await download(page,el('.nav-bottom').getByText('导出备份'));
  const {data:doc} = JSON.parse(backup.buffer);
  const entry = doc.words.find(w=>w.name===testWord);
  assert.deepEqual(entry.pics,[pngs[1],pngs[0]]);
  assert.equal(entry.favorite,true);
  assert.equal(entry.refs.find(r=>r.type==='link').value,link);
  assert.equal(entry.refs.find(r=>r.type==='text').value,'白色\n<雪>');
  assert.equal(entry.refs.find(r=>r.type==='file').value.split(',')[1],file.buffer.toString('base64'));
  await el('#theme').click();
  assert(await el('html.light').count());
  await page.reload();
  await ready(page);
  assert(await el('html.light').count(),'theme not persisted');
  await el('#favorites').getByText(testWord).click();
  await checkCover(page,pngs);
  await el('#panel [title="编辑关键词"]').click();
  await el('#note').fill('恢复前的临时修改');
  await el('#modal .primary').click();
  const open = () => el('.nav-bottom').getByText('导入').click();
  await open();
  await choose(page,el('#chooseBackup'),{name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await el('#importStatus').filter({hasText:'未改动'}).waitFor();
  assert.equal(await el('#panel section:first-child p').innerText(),'恢复前的临时修改');
  await choose(page,el('#chooseBackup'),{...backup,mimeType:'application/json'});
  await el('#applyImport').click();
  await el('#modal').waitFor({state:'hidden'});
  await page.reload();
  await ready(page);
  await el('#favorites').getByText(testWord).click();
  assert.equal(await el('#panel section:first-child p').innerText(),'晨光里的脚印');
  await checkCover(page,pngs);
  await el('.ref-row').filter({hasText:file.name}).click();
  const result = await download(page,el('#modal .primary'));
  assert.equal(result.name,file.name);
  assert.deepEqual(result.buffer,file.buffer);
  await page.keyboard.press('Escape');
  await open();
  await el('#restorePrevious').click();
  await el('#applyImport').click();
  await el('#modal').waitFor({state:'hidden'});
  await el('#favorites').getByText(testWord).click();
  assert.equal(await el('#panel section:first-child p').innerText(),'恢复前的临时修改');
  console.log('PASS theme persistence, backup, validation, import, download integrity and rollback');
}

async function mobileTests(page) {
  async function inside(...selectors) {
    const issues=await page.evaluate(list=>list.flatMap(sel=>{
      const el=document.querySelector(sel);
      if(!el || !el.getClientRects().length)return [sel+' missing'];
      const r=el.getBoundingClientRect();
      return r.left < -1 || r.right > innerWidth+1 || r.top < -1 || r.bottom>innerHeight+1 ||
        el.scrollWidth>el.clientWidth+1 ? [sel+' outside '+innerWidth+'px'] : [];
    }),selectors);
    assert.deepEqual(issues,[]);
  }
  for(const width of [390,320]){
    await page.setViewportSize({width,height:780});
    await page.reload();
    await ready(page);
    await inside('body','header','#q','.utilities','.tl','.tr','.bl','.br');
    await page.locator('#theme').click();
    await inside('body','header','.utilities');
    await page.locator('#detailButton').click();
    await inside('#panel','.ref-actions');
    await page.locator('#navButton').click();
    await inside('#nav');
    await page.locator('#libTab').click();
    await inside('#library','.lib-top','.lib-filters');
  }
  console.log('PASS mobile navigation, light and dark layout');
}

async function run() {
  await fs.access(target);
  const browser = await launch();
  try {
    const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const errors=[];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if(m.type()==='error')errors.push(m.text().slice(0,180)); });
    page.on('dialog', d => {errors.push(d.message());void d.dismiss();});
    await context.route(/^https?:/, r=>{errors.push('unexpected network request');return r.abort();});
    await page.goto(pathToFileURL(target).href);
    await ready(page);
    assert.equal(await page.locator('html.light').count(),0);
    await graphTests(page);
    await libraryTests(page);
    const images=await resourceTests(page);
    await storageTests(page,images);
    await mobileTests(page);
    assert.deepEqual(errors,[]);
    console.log('OK',path.basename(target));
  } catch(error) {
    console.error(error);
    process.exitCode=1;
  } finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
