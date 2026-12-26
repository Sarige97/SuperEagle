const main=$('main');
const narrowNav=matchMedia('(max-width:1100px)');
let navColors=['#ee918e','#7ab7ed','#68cba7','#eda761','#ab94f8','#74c6ce','#f190bd'];
function setTheme(value) {
 const light=value?value==='light':!document.documentElement.classList.contains('light');
 document.documentElement.classList.toggle('light',light);
 $('theme').innerHTML=icon(light?'moon':'sun');
 $('theme').title=light?'切换深色':'切换浅色';
 try{localStorage.setItem('abs-theme',light?'light':'dark')}catch{}
}
function toggleNav(){
 if(narrowNav.matches) {
  if(compact())showPanel(false);
  main.classList.toggle('show-nav')
 }else main.classList.toggle('hide-nav')
}
function toggleFilter(){
 const el=$('filterTags');el.hidden=!el.hidden;
 if(!el.hidden)el.focus();else{el.value='';filterNav()}
}
function filterNav(){
 const s=$('filterTags').value.toLowerCase().trim();
 for(const btn of $('tagList').children)btn.hidden=!btn.firstElementChild.nextElementSibling.textContent.toLowerCase().includes(s)
}
function syncNav(tag=''){
 const categories=libraryCategories();
 $('allCount').textContent=data.words.length;
 $('viewName').textContent=lib.hidden?'联想画布':(tag||'全部词条');
 const stars=data.words.filter(w=>w.favorite);
 $('starCount').textContent=stars.length;
 $('favorites').innerHTML=stars.map(w=>`<button onclick="go(${w.id},!compact(),true)">${thumb(w.id)}<span class="cut">${esc(w.name)}</span></button>`).join('')||'<span class="hint">点词条旁的星标收藏</span>';
 $('tagList').innerHTML=categories.map(([t,count],i)=>`<button style="--t:${navColors[i%navColors.length]}" class="${!lib.hidden&&libraryTag===t?'active':''}">${icon('tag')}<span class="grow cut">${esc(t===untagged?'无标签':t)}</span><small>${count}</small></button>`).join('');
 Array.from($('tagList').children).forEach((btn,i)=>btn.onclick=()=>openTag(categories[i][0]));
 filterNav()
}
function showPanel(open){
 panel.hidden=!open;main.classList.toggle('closed',!open);
 $('detailButton').classList.toggle('purple',open);
 if(open)main.classList.remove('show-nav')
}
function closeDrawers(){
 main.classList.remove('show-nav');if(compact())showPanel(false)
}
function go(id,open=!compact(),newGraph=false,fromHistory=false){
 if(!word(id))return;
 if(!fromHistory&&route[step]!==id){route.splice(++step);route.push(id)}
 current=id;batch=0;panel.scrollTop=0;
 q.value='';q.blur();closeDrawers();library(false);showPanel(open);
 render(newGraph?'fresh':'follow')
}
function walk(n){if(route[step+n]!=null)go(route[step+=n],!compact(),false,true)}
function backToGraph(){go(current,!compact(),!positions.some(p=>p.id===current))}
function selectInLibrary(id){
 current=id;batch=0;panel.scrollTop=0;showPanel(true);details()
}
function resetGraph(){
 current=data.words[0].id;step=0;route=[current];batch=0;level=prefs.depth;ideas=prefs.ideas;
 clearScene();go(current,!compact(),true)
}
function render(action='update'){
 $('back').disabled=step<=0;$('next').disabled=step===route.length-1;
 details();
 if(!lib.hidden)library(true);
 else{syncNav();layout(action)}
}
function favorite(){
 const w=word(current);w.favorite=!w.favorite;save();syncLibraryNav();details()
}
function details(){
 const w=word(current),e=edges(current),matches=suggest(current),s=suggestions(matches);
 panel.innerHTML=`<section>
 <div class="row title"><span class="grow">词条详情</span>
 <button class="icon ${w.favorite?'star':''}" title="${w.favorite?'取消收藏':'收藏词条'}" onclick="favorite()">${icon('star')}</button>
 <button class="icon" title="编辑关键词" onclick="edit(current)">${icon('edit')}</button>
 <button class="icon" title="收起详情" onclick="showPanel(false)">${icon('x')}</button></div>
 <div class="row word"><h1 class="grow">${itemName(current)}</h1>
 ${lib.hidden?'':'<button class="minor" onclick="go(current,!compact(),true)">'+icon('graph')+'在画布打开</button>'}</div>
 <div class="details-tags">${w.tags.map((t,i)=>'<button class="tag cut" onclick="openTag(word(current).tags['+i+'])">'+esc(t)+'</button>').join('')||'<button class="minor" onclick="edit(current)">添加标签</button>'}</div>
 ${w.note?'<p>'+esc(w.note)+'</p>':'<button class="minor" onclick="edit(current)">添加笔记</button>'}
 ${resourcesHTML(w)}
 </section><section>
 <div class="row"><h3 class="grow">直接关联 <span class="count">${e.length}</span></h3><button class="minor" onclick="connect()">${icon('plus')}添加关联</button></div>
 <div class="wrap">${e.map(a=>{const n=other(a,current);return '<button class="chip" title="'+esc(a[2])+'" onclick="go('+n+')">'+thumb(n)+'<span class="cut">'+itemName(n)+'</span></button>'}).join('')||'<small>连接第一个相关词，开始探索。</small>'}</div>
 </section><section><div class="row"><span class="row purple">${icon('spark')}</span><h3 class="grow" title="根据本地线索和可用的向量索引推荐">智能推荐</h3><button class="minor" id="findLinks" onclick="openLinkAssistant()">帮我找关联</button>${matches.length>3?'<button class="minor" onclick="batch++;details();if(lib.hidden)layout()">'+icon('sync')+'换一批</button>':''}</div>
 <div class="list">${s.map(([n,why])=>'<div class="row">'+row(n,why)+'<button class="icon plus" title="确认关联" onclick="accept('+n+')">'+icon('plus')+'</button><button class="icon" title="忽略" onclick="ignore('+n+')">'+icon('x')+'</button></div>').join('')||'<p>暂无推荐，试试补充笔记或关联。</p>'}</div></section>`;
}
function removeWord(id=current){
 if(!word(id)||data.words.length<=1||!confirm('删除「'+word(id).name+'」及其图片、资料和关联？其他词条会保留。'))return;
 data.words=data.words.filter(w=>w.id!==id);data.edges=data.edges.filter(e=>other(e,id)==null);data.ignored=data.ignored.filter(e=>other(e,id)==null);
 if(data.layout)delete data.layout[id];
 if(current===id)current=data.words[0].id;
 route=route.filter(n=>n!==id);if(route.at(-1)!==current)route.push(current);
 step=route.length-1;modal.close();save();render('fresh')
}
function showTrail(){
 dialog('浏览路径','<div class="list">'+route.map((id,i)=>row(id,(i===step?'当前位置 · ':'')+'第 '+(i+1)+' 步','modal.close();walk('+(i-step)+')')).join('')+'</div>')
}
function help(){
 dialog('探索画布','<p>点词条让它滑到中央，再点一次看资料。点左上角的词名回看浏览路径。拖动词条可以调整位置，拖动空白处移动画布，滚轮或双指缩放。<br><br>右上角的箭头调整显示层数。切换词条会保留已展开的分支，主动减少层数则按当前词重新收起。点连线上的文字修改关联，点虚线上的推荐确认关联。</p><div class="info">默认只在本机处理，建议定期导出备份。设置中可切换推荐模型。</div><div class="row"><button class="secondary" onclick="syncDemo()">迁移词库</button><span class="grow"></span><button class="secondary" onclick="resetPositions()">还原节点位置</button></div>')
}
function resetPositions(){
 if(!confirm('还原所有手动拖动过的位置？词条和连线将保留。'))return;
 data.layout={};save();modal.close();clearScene();layout('fresh')
}
narrowNav.addEventListener('change',()=>{main.classList.remove('show-nav','hide-nav')});
matchMedia('(max-width:760px)').addEventListener('change',()=>{closeDrawers();showPanel(!compact())});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modal.open)main.classList.remove('show-nav')});
(async()=>{
 let theme='dark';try{theme=localStorage.getItem('abs-theme')||theme}catch{}setTheme(theme);
 main.inert=true;document.querySelector('header').inert=true;
 try{await openDB()}catch{warn('无法读取本地词库，本次更改仅在内存中。请从设置导出备份。')}
 main.inert=false;document.querySelector('header').inert=false;
 resetGraph()
 restoreIndex()
})();
