// Finds faces of the house that sit inside another solid part, so they take no room in the light map.
import {Matrix4} from '../../src/tw/engine/math/index.js'
export function buried(items,faces){
  const solids=[]
  for(const it of items){
    if(it.p.length!==108 || (it.alpha??1)<1 || !it.stable)continue
    const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9]
    for(let i=0;i<108;i++){lo[i%3]=Math.min(lo[i%3],it.p[i]);hi[i%3]=Math.max(hi[i%3],it.p[i])}
    const m=it.matrix.elements,c=[0,1,2].map(k=>{const l=lo.map((a,j)=>(a+hi[j])/2);return m[k]*l[0]+m[4+k]*l[1]+m[8+k]*l[2]+m[12+k]})
    let r=0
    for(let q=0;q<8;q++){const l=[0,1,2].map(j=>(q>>j&1?hi:lo)[j]);r=Math.max(r,Math.hypot(...[0,1,2].map(k=>m[k]*l[0]+m[4+k]*l[1]+m[8+k]*l[2]+m[12+k]-c[k])))}
    solids.push({e:new Matrix4().copy(it.matrix).invert().elements,lo,hi,c,r})
  }
  const covered=(p,near)=>p[2]<0 || near.some(({e,lo,hi})=>[0,1,2].every(k=>{const v=e[k]*p[0]+e[4+k]*p[1]+e[8+k]*p[2]+e[12+k];return v>lo[k] && v<hi[k]}))
  return faces.map(f=>{
    const pts=[]
    for(const t of f.c.tris){
      const q=k=>[f.w[t+k*3],f.w[t+k*3+1],f.w[t+k*3+2]],[A,B,C]=[q(0),q(1),q(2)]
      const n=Math.min(24,Math.max(3,Math.ceil(Math.sqrt(f.c.area/f.c.tris.length)*6)))
      for(let i=0;i<=n;i++)for(let j=0;j<=n-i;j++){const a=(i+.25)/(n+.75),b=(j+.25)/(n+.75),c=1-a-b;pts.push(A.map((v,k)=>v*a+B[k]*b+C[k]*c+f.c.n[k]*.012))}
    }
    const mid=[0,1,2].map(k=>pts.reduce((s,p)=>s+p[k],0)/pts.length),R=Math.max(...pts.map(p=>Math.hypot(...p.map((v,k)=>v-mid[k]))))
    const near=solids.filter(s=>Math.hypot(...s.c.map((v,k)=>v-mid[k]))<s.r+R)
    return pts.every(p=>covered(p,near))
  })
}
