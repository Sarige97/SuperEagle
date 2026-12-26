import { createApp, h, shallowRef, type CSSProperties } from 'vue'

export type Point = { x: number, y: number }
export type Node = Point & {
  id: number, d: number, kind: string, image: string, label: string, active: boolean, collapsed: boolean, branch: boolean
}
export type Wire = {
  key: string, a: number, b: number, path: string, caption: string,
  x: number, y: number, type: string, hidden: boolean
}
interface Events {
  select: (id:number)=>void
  edit: (a:number,b:number)=>void
  fold: (id:number)=>void
}
export function mount(container: HTMLElement, events: Events) {
  const nodes=shallowRef<Node[]>([])
  const wires=shallowRef<Wire[]>([])
  // Keep one DOM identity per keyword, independent of the selected root and traversal order.
  const linkView=(w:Wire)=>h('path',{key:w.key, d:w.path, class:w.type})
  const labelView=(w:Wire)=>h('button',{
    key:w.key, class:'edge '+w.type, hidden:w.hidden,
    style:{left:w.x+'px',top:w.y+'px'},title:w.caption+' · 查看关联',
    onClick:()=>events.edit(w.a,w.b)
  },w.caption)
  const nodeView=(n:Node)=>{
    const style:CSSProperties={'--d':n.d+'px',left:n.x+'px',top:n.y+'px'}
    return h('div',{key:n.id,class:'pin '+n.kind,style,'data-key':n.id},[
      h('button',{class:'node '+n.kind,'data-id':n.id,title:n.label,'aria-pressed':n.active,
        onClick:()=>events.select(n.id)},[
        h('span',{class:'face',innerHTML:n.image}),
        h('span',{class:'caption'},n.label)
      ]),
      n.branch||n.collapsed?h('button',{class:'fold'+(n.active||n.collapsed?'':' on-hover'),title:n.collapsed?'展开分支':'收起分支',
        onClick:()=>events.fold(n.id)},n.collapsed?'+':'−'):null
    ])
  }
  createApp({setup:()=>()=>[
    h('svg',{id:'lines','aria-hidden':'true'},wires.value.map(linkView)),
    h('div',{id:'labels'},wires.value.map(labelView)),
    ...nodes.value.map(nodeView)
  ]}).mount(container)
  return (next:Node[],links:Wire[])=>{nodes.value=next;wires.value=links}
}

type Edge = [number,number,string]
export function adjacency(edges:Edge[]) {
  const out=new Map<number,number[]>()
  for(const [a,b] of edges){
    if(!out.has(a))out.set(a,[])
    if(!out.has(b))out.set(b,[])
    out.get(a)!.push(b)
    out.get(b)!.push(a)
  }
  return out
}
// A cycle can put a node on several branches. Its first visit is its shortest path.
export function distances(root:number, graph:Map<number,number[]>, depth:number, folded:Set<number>){
  const result=new Map<number,number>([[root,0]])
  for(const [id,d] of result){
    if(d>=depth || folded.has(id))continue
    for(const child of graph.get(id)||[]) if(!result.has(child))result.set(child,d+1)
  }
  return result
}
// A candidate can only overlap a point in the same cell or one of its eight neighbours.
export class Occupied {
  private columns=new Map<number,Map<number,Point[]>>()
  length=0
  add(p:Point) {
    const x=Math.floor(p.x/175), y=Math.floor(p.y/172)
    const col=this.columns.get(x)??new Map<number,Point[]>()
    const bucket=col.get(y)??[]
    bucket.push(p)
    col.set(y,bucket)
    this.columns.set(x,col)
    this.length++
  }
  free(x:number,y:number) {
    const cx=Math.floor(x/175),cy=Math.floor(y/172)
    for(let i=cx-1;i<=cx+1;i++){
      const col=this.columns.get(i)
      if(!col)continue
      for(let j=cy-1;j<=cy+1;j++){
        const bucket=col.get(j)
        if(!bucket)continue
        for(const p of bucket) if(((p.x-x)/175)**2+((p.y-y)/172)**2<=1)return false
      }
    }
    return true
  }
}
export function locate(anchor:Point, occupied:Occupied, index:number, total:number) {
  const offset=total===1?0:2*Math.PI*index/total
  const angle=(Math.atan2(anchor.y,anchor.x)||0)+offset
  for(let ring=1;ring<200;ring++){
    const count=12*ring
    for(let i=0;i<count;i++){
      const a=angle+Math.ceil(i/2)*(i%2?1:-1)*2*Math.PI/count
      const x=Math.round(anchor.x+Math.cos(a)*235*ring)
      const y=Math.round(anchor.y+Math.sin(a)*194*ring)
      if(occupied.free(x,y))return {x,y}
    }
  }
  return {x:anchor.x+235*occupied.length,y:anchor.y}
}
