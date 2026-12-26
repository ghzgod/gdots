// Writes the house, yard and nearby trees for the light bake: node tools/bake/export.mjs OUT_DIR [dark.json]
// dark.json (from the first pass) lists faces no light reaches; they and the buried faces are left out of the map.
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {site} from '../../src/yard.js'
import {layout,SIZE} from '../../src/atlas.js'
import {buried} from './hidden.mjs'
import {fitTree} from '../../src/tw/field/world/vegetation/TreePresets.js'
import {concrete,driveAsphalt,patio,gravel,carportAsphalt} from '../../src/tw/decals.js'
import {paved,grassKeep,lamp} from '../../src/yard_geo.js'

const out=process.argv[2]
mkdirSync(out,{recursive:true})
const list=site()([0,0,1.6],[0,0,0],[0,0,1]), {trees,orchard}=site().trees
const cache=out+'/buried.json', first=layout(list)
let hide=existsSync(cache)&&JSON.parse(readFileSync(cache))
if(hide?.key!==first.key)writeFileSync(cache,JSON.stringify(hide={key:first.key,faces:buried(list,first.faces)}))
const dark=process.argv[3]?new Set(JSON.parse(readFileSync(process.argv[3]))):new Set()
const hidden=hide.faces.map((h,i)=>h||dark.has(i)), map=layout(list,i=>hidden[i])

const lin=c=>c.slice(1).match(/../g).map(h=>(parseInt(h,16)/255)**2.2)
// what light bouncing off each material carries: the averages of the patterns painted by the shaders
const FIXED={6:[.19,.085,.055],16:[.4,.3,.21],7:[.03,.036,.04],8:[.02,.025,.03],13:[.1,.1,.09],12:[.3,.29,.24],15:[.06,.06,.055],19:[.015,.015,.016],23:[.26,.25,.23]}
const albedo=it=>(FIXED[it.kind]||lin(it.color)).map(v=>Math.min(.85,v))
const save=(name,a)=>writeFileSync(`${out}/${name}.bin`,Buffer.from(a.buffer,a.byteOffset,a.byteLength))

const rgb=new Float32Array(map.count*3)
for(let i=0;i<map.count;i++)rgb.set(albedo(list[map.item[i]]),i*3)
save('pos',map.position);save('uv',map.uv);save('rgb',rgb);save('kind',map.kind)
const face=new Uint32Array(map.count);let o=0
map.faces.forEach((f,i)=>{for(let k=0;k<f.c.tris.length*3;k++)face[o++]=i});save('face',face)
save('rects',new Float32Array(map.faces.flatMap(f=>f.W?[f.x,f.y,f.W,f.H,...f.c.n]:[])))

// everything else only blocks and colors the light
const pos=[],col=[]
list.forEach((it,i)=>{
  const e=it.matrix.elements,x=e[12],y=e[13]
  if(map.held.has(i) || (it.alpha??1)<1 || it.kind===5 || Math.hypot(x-8,y-14)>70)return
  const c=it.kind===18?lin(it.color).map(v=>v*.8):albedo(it)
  for(let k=0;k<it.p.length;k+=3){
    const [a,b,d]=[it.p[k],it.p[k+1],it.p[k+2]]
    pos.push(e[0]*a+e[4]*b+e[8]*d+e[12],e[1]*a+e[5]*b+e[9]*d+e[13],e[2]*a+e[6]*b+e[10]*d+e[14]);col.push(...c)
  }
})
save('rest_pos',new Float32Array(pos));save('rest_rgb',new Float32Array(col))

// Trees: real branches, and leaf cards shrunk to the share of light a leafy twig stops.
const tp=[],tc=[],DIMS={walnut:[9,2.8,.3],stone:[4.6,1.9,.15]}
const grow=(x,y,sp,h,crown,trunk,seed,lod,yaw)=>{
  const t=fitTree(sp,{h,crown,trunk,seed}).lods[lod],c=Math.cos(yaw),s=Math.sin(yaw)
  const put=(X,Y,Z)=>tp.push(x+X*c+Z*s,y-(-X*s+Z*c),Y)
  for(const i of t.bark.idx){put(t.bark.pos[i*3],t.bark.pos[i*3+1],t.bark.pos[i*3+2]);tc.push(.09,.075,.06)}
  for(let q=0;q<t.leaf.pos.length;q+=12){
    const P=k=>[t.leaf.pos[q+k*3],t.leaf.pos[q+k*3+1],t.leaf.pos[q+k*3+2]],v=[0,1,2,3].map(P),m=[0,1,2].map(k=>(v[0][k]+v[1][k]+v[2][k]+v[3][k])/4)
    for(const k of [0,1,2,0,2,3]){put(...m.map((a,j)=>a+(v[k][j]-a)*.72));tc.push(.05,.085,.025)}
  }
}
for(const t of trees)grow(t.x,t.y,t.sp||'oak',t.h,t.crown,t.trunk,100+Math.round(t.x*31-t.y*17),0,0)
for(const [x,y,r,kind] of orchard){
  if(Math.hypot(x-8,y-14)>62)continue
  const [h,c,k]=DIMS[kind]
  grow(x,y,kind==='stone'?'stone':'walnut',h*(.92+.16*r),c*(.92+.16*r),k,7+Math.floor(r*4)*13,2,r*6.28)
}
save('tree_pos',new Float32Array(tp));save('tree_rgb',new Float32Array(tc))

// Ground seen from above, 128 m across: concrete, asphalt, grass, bare soil.
const N=1024,g=new Float32Array(N*N*3)
for(let j=0;j<N;j++)for(let i=0;i<N;i++){
  const x=(i+.5)/8-64,y=(j+.5)/8-64
  const black=Math.min(patio(x,y),driveAsphalt(x,y),carportAsphalt(x,y))<0,slab=Math.min(concrete(x,y),paved(x,y))<0,k=grassKeep(x,y)
  g.set(slab?[.27,.25,.225]:black?[.045,.045,.047]:gravel(x,y)<0?[.24,.21,.165]:[.2*(1-k)+.05*k,.15*(1-k)+.085*k,.095*(1-k)+.024*k],(j*N+i)*3)
}
save('ground',g)
const lamps=[]
list.forEach(it=>{if(it.kind!==24)return;const e=it.matrix.elements,mid=[0,1,2].map(k=>{let lo=1e9,hi=-1e9;for(let i=0;i<it.p.length;i+=3){const v=e[k]*it.p[i]+e[4+k]*it.p[i+1]+e[8+k]*it.p[i+2]+e[12+k];lo=Math.min(lo,v);hi=Math.max(hi,v)}return [+((lo+hi)/2).toFixed(3),+((hi-lo)/2).toFixed(3)]});lamps.push({at:mid.map(m=>m[0]),half:mid.map(m=>m[1])})})
writeFileSync(out+'/meta.json',JSON.stringify({size:SIZE,used:map.used,key:map.key,count:map.count,lamps,post:lamp}))
let bits=Buffer.alloc(Math.ceil(hidden.length/8));hidden.forEach((h,i)=>{if(h)bits[i>>3]|=1<<(i&7)})
writeFileSync(out+'/house.json',JSON.stringify({key:map.key,hidden:bits.toString('base64')}))
console.log({used:map.used,of:SIZE,charts:map.charts,key:map.key,rest:pos.length/9,trees:tp.length/9,lamps:lamps.length})
if(process.argv[3] && map.used>SIZE){console.error('does not fit');process.exit(1)}
