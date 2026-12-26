// Stable world coordinates. The camera moves between nodes, not the graph.
const seedXY={
 0:[0,0],1:[193,21],2:[-211,-87],3:[29,-231],4:[-191,98],5:[390,64],
 6:[-416,-78],7:[-232,-245],8:[-99,239],9:[385,-153],12:[161,222],13:[-382,153],17:[-435,-251],
 16:[0,0],10:[-211,-138],11:[217,-166],15:[-183,124],14:[398,48],18:[291,223],19:[553,184]
};
const geo=new Map(),folded=new Set();
const showNodes=Scene.mount(world,{select:choose,edit:connect,fold:foldBranch});
let sceneLinks=[], viewTile='';
function paint(nodes,links){
 sceneLinks=links;viewTile='';
 if(nodes.length<75)showNodes(nodes,links);
 else paintVisible();
}
function paintVisible(){
 const x=-tx/scale,y=-ty/scale,w=field.clientWidth/scale,h=field.clientHeight/scale;
 const tile=[x,y,w,h].map(v=>Math.floor(v/110)).join('/');
 if(tile===viewTile)return;
 viewTile=tile;
 const visible=positions.filter(p=>p.x>x-330&&p.x<x+w+330&&p.y>y-330&&p.y<y+h+330);
 const ids=new Set(visible.map(p=>p.id));
 showNodes(visible,sceneLinks.filter(l=>ids.has(l.a)||ids.has(l.b)))
}
let shown=new Set(), graph, maxDepth, cameraReady=false, moveFrame, lastAction='fresh';
function clearScene(){geo.clear();folded.clear();shown.clear();cameraReady=false;positions=[]}
function assignPoints(ids){
 const used=new Scene.Occupied();
 for(const id of ids){
  const pos=data.layout?.[id];
  if(pos)geo.set(id,{...pos});
  const seed=seedXY[id];
  if(!geo.has(id)&&seed&&sample[id]?.[0]===word(id).name){
   const [x,y]=seed;
   if(used.free(x,y))geo.set(id,{x,y})
  }
  if(geo.has(id))used.add(geo.get(id))
 }
 for(const id of ids)if(!geo.has(id)){
  const parent=(graph.get(id)||[]).find(v=>ids.has(v)&&geo.has(v));
  const anchor=geo.get(parent??current)||{x:0,y:0};
  const group=graph.get(parent??current)||[];
  const point=!used.length?anchor:Scene.locate(anchor,used,Math.max(0,group.indexOf(id)),group.length);
  geo.set(id,point);used.add(point)
 }
}
function depthBy(delta){
 const next=Math.max(1,Math.min(maxDepth,level+delta));if(next===level)return;
 level=next;folded.delete(current);layout('depth')
}
function foldBranch(id){
 if(!folded.delete(id))folded.add(id);
 layout('fold')
}
function layout(action='update'){
 graph=Scene.adjacency(data.edges);
 const full=Scene.distances(current,graph,Infinity,new Set());
 maxDepth=Math.max(4,prefs.depth);
 for(const d of full.values())if(d>maxDepth)maxDepth=d;
 level=Math.min(maxDepth,level);
 if(action==='fresh'){shown.clear();folded.clear()}
 if(action==='follow')folded.delete(current);
 const depths=Scene.distances(current,graph,level,folded);
 const next=new Set(depths.keys());
 if(action==='follow'||action==='update'){
  for(const id of shown)if(full.has(id))next.add(id)
 }
 shown=next;
 const ids=new Set(shown);
 let idea;
 if(ideas&&!folded.has(current)){
  const s=suggestions()[0];if(s){idea=s[0];ids.add(idea)}
 }
 assignPoints(ids);
 positions=Array.from(ids,id=>{
  const active=current===id,ghost=!shown.has(id),d=active?136:ghost?85:depths.get(id)===1?106:83;
  return {...geo.get(id),id,d,active,label:word(id).name,image:thumb(id),
    branch:!ghost&&(graph.get(id)||[]).some(n=>shown.has(n)&&full.get(n)>full.get(id)),
    collapsed:folded.has(id),kind:active?'center':ghost?'suggest':d===106?'near':'outer'}
 });
 const points=new Map(positions.map(p=>[p.id,p]));
 const links=data.edges.filter(([a,b])=>shown.has(a)&&shown.has(b)&&
   (!folded.has(a)||full.get(b)<full.get(a))&&(!folded.has(b)||full.get(a)<full.get(b)));
 if(idea!=null)links.push([current,idea,'推荐',true]);
 paint(positions,makeWires(links,points));
 $('depth').innerHTML=icon('layers')+level+' 层';
 $('less').disabled=level<=1;$('more').disabled=level>=maxDepth;
 $('idea').classList.toggle('on',ideas);$('idea').setAttribute('aria-pressed',ideas);
 $('pathToggle').innerHTML='<span class="cut">'+itemName(current)+'</span>'+icon('next');
 if(action==='fresh'||action==='depth'||!cameraReady)fit();
 else if(action==='follow')focusPoint();
 lastAction=action
}
function makeWires(links,points){
 const result=[],badges=[];
 for(const [a,b,why,guess] of links){
  const start=points.get(a),end=points.get(b);
  const {x,y}=start, dx=end.x-x,dy=end.y-y;
  const len=Math.hypot(dx,dy)||1,hot=a===current||b===current;
  const bend=guess?-52:Math.min(len*.09,31)*(a%2?1:-1);
  const cx=x+dx/2-bend*dy/len,cy=y+dy/2+bend*dx/len;
  const path=`M${x} ${y} Q${cx} ${cy} ${end.x} ${end.y}`;
  let pos,hidden=false;
  const dot=!guess&&(!why||prefs.labels==='none'||(prefs.labels==='direct'&&!hot));
  const width=dot?12:Math.min(104,Math.max(39,why.length*13+13));
  if(positions.length>90&&!hot){hidden=true;pos={x:cx,y:cy}}
  for(const t of (hidden?[]:[.5+(start.d-end.d)/4/len,.43,.57,.35,.65])){
   const u=1-t;
   const px=u*u*x+2*t*u*cx+t*t*end.x,py=u*u*y+2*t*u*cy+t*t*end.y;
   const overlap=positions.some(p=>{
    const mx=Math.abs(p.x-px),my=Math.abs(p.y-py);
    return Math.hypot(Math.max(mx-width/2,0),Math.max(my-10,0))<p.d/2+4||
     mx<width/2+Math.min(65,p.label.length*9)&&Math.abs(p.y+p.d/2+17-py)<23
   });
   if(!overlap&&!badges.some(p=>Math.abs(p.x-px)<(p.width+width)/2+4&&Math.abs(p.y-py)<25)){
    pos={x:px,y:py,width};badges.push(pos);break
   }
  }
  if(!pos){pos={x:cx+(Math.abs(dx)<80?44:0),y:cy-3};hidden=!hot}
  result.push({...pos,hidden,key:(guess?'s':'w')+a+'-'+b,a,b,path,caption:why,
    type:(guess?'guess':hot?'direct':'far')+(dot?' plain':'')})
 }
 return result
}
function drawCamera(){
 if(positions.length>=75)paintVisible();
 world.style.transform=`translate(${tx}px,${ty}px) scale(${scale})`;
 $('percent').textContent=Math.round(scale*100)+'%';
 field.style.backgroundPosition=tx+'px '+ty+'px';
 field.classList.toggle('tiny',scale<.59)
}
function camera(x,y,s,animate=true){
 cancelAnimationFrame(moveFrame);
 if(!animate||!prefs.motion||!cameraReady||matchMedia('(prefers-reduced-motion:reduce)').matches){
  tx=x;ty=y;scale=s;drawCamera();cameraReady=true;return
 }
 const x0=tx,y0=ty,s0=scale,begin=performance.now();
 function move(time){
  const t=Math.min(1,Math.max(0,(time-begin)/360));
  const f=t*t*(3-2*t);
  tx=x0+(x-x0)*f;ty=y0+(y-y0)*f;scale=s0+(s-s0)*f;
  drawCamera();if(t<1)moveFrame=requestAnimationFrame(move)
 }
 moveFrame=requestAnimationFrame(move)
}
function fit(animate=true){
 if(!positions.length||!lib.hidden||!field.clientWidth)return;
 const w=field.clientWidth,h=field.clientHeight;
 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
 for(const p of positions){
  const dx=Math.max(p.d/2,Math.min(77,9*p.label.length))+7;
  l=Math.min(l,p.x-dx);r=Math.max(r,p.x+dx);
  t=Math.min(t,p.y-p.d/2-7);b=Math.max(b,p.y+p.d/2+40)
 }
 const s=Math.max(.06,Math.min(1.25,(w-38)/(r-l),(h-112)/(b-t)));
 if(s<.45&&positions.length>40&&!cameraReady){scale=.8;focusPoint();return}
 camera(w/2-(r+l)*s/2,h/2-(b+t)*s/2,s,animate)
}
function focusPoint(){
 const p=geo.get(current);if(!p)return;
 const w=field.clientWidth,h=field.clientHeight;
 const s=compact()?Math.max(.78,scale):Math.max(.68,scale);
 camera(w/2-p.x*s,h/2-p.y*s,s)
}
function zoom(k,x=field.clientWidth/2,y=field.clientHeight/2){
 const s=Math.min(3,Math.max(.06,scale*k));camera(x+(tx-x)*s/scale,y+(ty-y)*s/scale,s,false)
}
let drag=null,suppress=false,pinch,contacts=new Map();
function choose(id){
 if(suppress)return;
 if(id!==current)go(id);
 else{showPanel(true);focusPoint()}
}
field.addEventListener('wheel',e=>{
 e.preventDefault();const rect=field.getBoundingClientRect();
 zoom(Math.exp(-e.deltaY*.00125),e.clientX-rect.left,e.clientY-rect.top)
},{passive:false});
function span(){
 const [a,b]=[...contacts.values()];
 const rect=field.getBoundingClientRect();
 return {x:(a.x+b.x)/2-rect.left,y:(a.y+b.y)/2-rect.top,len:Math.hypot(a.x-b.x,a.y-b.y)||1}
}
field.onpointerdown=e=>{
 if(e.button||e.target.closest('.tools,.leg,.edge,.fold'))return;
 cancelAnimationFrame(moveFrame);
 const el=e.target.closest('.node');suppress=false;
 contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(contacts.size>=2){pinch=span();drag=null;suppress=true;return}
 const pos=el?geo.get(+el.dataset.id):null;
 drag={el,id:el?+el.dataset.id:null,pid:e.pointerId,x:e.clientX,y:e.clientY,ox:pos?.x??tx,oy:pos?.y??ty}
};
field.onpointermove=e=>{
 if(!contacts.has(e.pointerId))return;
 contacts.set(e.pointerId,{x:e.clientX,y:e.clientY});
 if(contacts.size===2){
  const next=span();tx+=next.x-pinch.x;ty+=next.y-pinch.y;
  zoom(next.len/pinch.len,next.x,next.y);pinch=next;return
 }
 if(!drag||drag.pid!==e.pointerId)return;
 const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
 if(!suppress&&Math.hypot(dx,dy)<5)return;
 suppress=true;field.setPointerCapture(e.pointerId);field.classList.add('dragging');
 if(drag.el){
  const p={x:Math.round(drag.ox+dx/scale),y:Math.round(drag.oy+dy/scale)};
  geo.set(drag.id,p);(data.layout??={})[drag.id]=p;layout()
 }else{tx=drag.ox+dx;ty=drag.oy+dy;drawCamera()}
};
function up(e){
 if(!contacts.delete(e.pointerId))return;
 if(drag?.el&&suppress)save();
 drag=null;field.classList.remove('dragging');
 if(!contacts.size)setTimeout(()=>suppress=false,30)
}
window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
field.ondragstart=()=>false;
new ResizeObserver(()=>{if(lib.hidden&&positions.length)fit(false)}).observe(field);
