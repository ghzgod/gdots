// Lays the still surfaces of the house out in one square light map. The page and the bake tools run this same
// code, so a wall finds its own patch without shipping any coordinates. Z-up meters, as in yard.js.
const {ceil,hypot,max,min,round}=Math

export const SIZE=2048
// texel edge in meters: broad surfaces, then the small trim that never fills the view, then the roof
const FINE=.033, COARSE=.045, ROOF=.055
// kinds that carry their own light patch: paint, brick, roof, glass, plaster, wood, trim, concrete, solar screen
const KINDS=new Set([0,6,7,8,10,11,12,13,15,16,17,19,20,23,24])
const REGION=[-19,-7,37,37]
const MIN_AREA=.012, MAX_TRIANGLES=220, MAX_CHARTS=40

function world(p,e){
  const out=new Float64Array(p.length)
  for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2]
    out[i]=e[0]*x+e[4]*y+e[8]*z+e[12]
    out[i+1]=e[1]*x+e[5]*y+e[9]*z+e[13]
    out[i+2]=e[2]*x+e[6]*y+e[10]*z+e[14]
  }
  return out
}

// A mirrored part arrives inside out; turn its triangles so every face looks outward.
function outward(w){
  let volume=0
  for(let t=0;t<w.length;t+=9){
    const q=k=>w[t+k]-w[k%3]
    volume+=q(0)*(q(4)*q(8)-q(5)*q(7))-q(1)*(q(3)*q(8)-q(5)*q(6))+q(2)*(q(3)*q(7)-q(4)*q(6))
  }
  return volume>-1e-7
}

// Flat faces of one item: triangles on the same plane share a chart.
function charts(w){
  const found=new Map()
  for(let t=0;t<w.length;t+=9){
    const ax=w[t+3]-w[t],ay=w[t+4]-w[t+1],az=w[t+5]-w[t+2],bx=w[t+6]-w[t],by=w[t+7]-w[t+1],bz=w[t+8]-w[t+2]
    let nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx
    const l=hypot(nx,ny,nz)
    if(l<1e-9)continue
    nx/=l;ny/=l;nz/=l
    const d=nx*w[t]+ny*w[t+1]+nz*w[t+2]
    const key=[round(nx*50),round(ny*50),round(nz*50),round(d*200)].join()
    let c=found.get(key)
    if(!c)found.set(key,c={n:[nx,ny,nz],tris:[],area:0})
    c.tris.push(t)
    c.area+=l/2
  }
  return [...found.values()]
}

// Two axes in the plane of a face: whichever edge gives the tightest box, the ground line if none is clearly better.
function axes(c,w){
  const [nx,ny,nz]=c.n, l=hypot(nx,ny), tried=new Set()
  let best=1e18,pick
  const attempt=u=>{
    const v=[ny*u[2]-nz*u[1],nz*u[0]-nx*u[2],nx*u[1]-ny*u[0]]
    let u0=1e9,v0=1e9,u1=-1e9,v1=-1e9
    for(const t of c.tris)for(let k=0;k<9;k+=3){
      const a=w[t+k]*u[0]+w[t+k+1]*u[1]+w[t+k+2]*u[2],b=w[t+k]*v[0]+w[t+k+1]*v[1]+w[t+k+2]*v[2]
      u0=min(u0,a);u1=max(u1,a);v0=min(v0,b);v1=max(v1,b)
    }
    const area=(u1-u0+.02)*(v1-v0+.02)
    if(area<best*.98){best=area;pick=[u,v]}
  }
  if(l>.08)attempt([-ny/l,nx/l,0])
  for(const t of c.tris)for(let k=0;k<3 && tried.size<24;k++){
    const a=t+k*3,b=t+(k+1)%3*3,d=[w[b]-w[a],w[b+1]-w[a+1],w[b+2]-w[a+2]],m=hypot(...d)
    if(m<.01)continue
    const u=d.map(q=>q/m),key=u.map(q=>round(q*200)).join()
    if(!tried.has(key)){tried.add(key);attempt(u)}
  }
  return pick||[[1,0,0],[0,1,0]]
}

// items: the still list from yard.js. hidden(n): true when face n is buried inside another part of the house (found
// by tools/bake/export.mjs). Returns the merged mesh (three corners per triangle) and which items it holds.
export function layout(items,hidden=()=>false){
  const held=new Set(),all=[]
  items.forEach((it,index)=>{
    const kind=it.kind||0,e=it.matrix.elements
    if(!it.stable || !KINDS.has(kind) || (it.alpha??1)<1 || it.p.length>MAX_TRIANGLES*9)return
    if(e[12]<REGION[0]||e[13]<REGION[1]||e[12]>REGION[2]||e[13]>REGION[3])return
    const w=world(it.p,e),inside=!outward(w)
    if(inside)for(let t=0;t<w.length;t+=9)for(let k=3;k<6;k++)[w[t+k],w[t+k+3]]=[w[t+k+3],w[t+k]]
    const list=charts(w)
    if(!list.length || list.length>MAX_CHARTS || max(...list.map(c=>c.area))<MIN_AREA)return
    held.add(index)
    for(const c of list){
      const [u,v]=axes(c,w)
      let u0=1e9,v0=1e9,u1=-1e9,v1=-1e9,low=1e9
      for(const t of c.tris)for(let k=0;k<9;k+=3){
        const x=w[t+k],y=w[t+k+1],z=w[t+k+2],a=x*u[0]+y*u[1]+z*u[2],b=x*v[0]+y*v[1]+z*v[2]
        u0=min(u0,a);u1=max(u1,a);v0=min(v0,b);v1=max(v1,b);low=min(low,z)
      }
      const cell=kind===7?ROOF:c.area>.35?FINE:COARSE
      // a face lying on the ground is never seen
      const buried=(c.n[2]<-.95 && low<.03) || hidden(all.length)
      // measured in whole tenths of a millimeter, so every browser rounds alike
      const size=s=>max(2,ceil(round(s*1e4)/1e4/cell-1e-3)+1)
      all.push({c,w,u,v,u0,v0,cell,index,it,inside,W:buried?0:size(u1-u0),H:buried?0:size(v1-v0),wide:max(1e-6,u1-u0),high:max(1e-6,v1-v0)})
    }
  })
  // Shelves, tallest first; ties keep the order of the list.
  const order=all.map((_,i)=>i).filter(i=>all[i].W)
  for(const i of order){const a=all[i];if(a.H>a.W){a.turn=true;[a.W,a.H]=[a.H,a.W]}}
  order.sort((a,b)=>all[b].H-all[a].H || all[b].W-all[a].W || a-b)
  let x=0,y=0,row=0
  for(const i of order){
    const a=all[i]
    if(x+a.W>SIZE){x=0;y+=row;row=0}
    if(!row)row=a.H
    a.x=x;a.y=y;x+=a.W
  }
  const used=y+row
  const corners=all.reduce((s,a)=>s+a.c.tris.length*3,0)
  const position=new Float32Array(corners*3),normal=new Float32Array(corners*3),uv=new Float32Array(corners*2),
    local=new Float32Array(corners*3),kind=new Float32Array(corners),item=new Uint32Array(corners)
  let o=0
  for(const a of all)for(const t of a.c.tris)for(let k=0;k<9;k+=3,o++){
    const px=a.w[t+k],py=a.w[t+k+1],pz=a.w[t+k+2]
    position.set([px,py,pz],o*3);normal.set(a.c.n,o*3)
    const from=t+(a.inside&&k?9-k:k)
    local.set([a.it.p[from],a.it.p[from+1],a.it.p[from+2]],o*3)
    kind[o]=a.it.kind||0;item[o]=a.index
    if(!a.W){uv.set([-1,-1],o*2);continue}
    // edges land on the centers of the outer texels, so neighbors never mix and need no gap
    const fit=(d,n)=>.48+d*(n-.96)
    const s=fit((px*a.u[0]+py*a.u[1]+pz*a.u[2]-a.u0)/a.wide,a.turn?a.H:a.W),r=fit((px*a.v[0]+py*a.v[1]+pz*a.v[2]-a.v0)/a.high,a.turn?a.W:a.H)
    uv.set([(a.x+(a.turn?r:s))/SIZE,(a.y+(a.turn?s:r))/SIZE],o*2)
  }
  let sum=2166136261
  for(const i of order)for(const n of [all[i].x,all[i].y,all[i].W,all[i].H])sum=Math.imul(sum^n,16777619)>>>0
  return {faces:all,position,normal,uv,local,kind,item,held,count:corners,used,charts:order.length,key:sum.toString(16)}
}
