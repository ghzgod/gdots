// Pure yard geometry (no rendering imports): trees, orchard blocks, roofs, solids, collision.
// Local meters, +X east, +Y north, origin at the front doorway.
import {houseRoof} from './roof.js'
const {hypot,abs,max,min}=Math
// Yard trees read off leaf-on (June) and leaf-off (March) imagery. kind: 'conifer' (narrow dark cypress type),
// 'shade' (broad dark evergreen shade tree). crown and trunk are radii in meters, crownBase the height where
// the canopy starts. The orchards are separate: see orchardBlocks and orchardAt.
export const trees=[
 // the three dark spruces in the drive-loop island: dense, foliage nearly to the ground
 {x:-6,y:-24,kind:'conifer',sp:'spruce',h:13,crown:3.4,trunk:.4,crownBase:.5},
 {x:5,y:-21.5,kind:'conifer',sp:'spruce',h:12,crown:3.6,trunk:.42,crownBase:.5},
 {x:14.5,y:-25.5,kind:'conifer',sp:'spruce',h:13,crown:3,trunk:.36,crownBase:.5},
 // narrow columnar cypress north of the shed
 {x:26.5,y:37.5,kind:'conifer',sp:'cypress',h:12,crown:1.6,trunk:.24,crownBase:.6},
 // west edge of the yard, along the walnut rows
 {x:-30,y:38,kind:'shade',sp:'oak',h:11,crown:5,trunk:.5,crownBase:3},
 {x:-29,y:30,kind:'shade',sp:'oak',h:10,crown:4.6,trunk:.45,crownBase:2.8},
 {x:-28,y:22,kind:'shade',sp:'oak',h:10,crown:4.2,trunk:.42,crownBase:2.6},
 {x:-28,y:15,kind:'shade',sp:'oak',h:8,crown:3.6,trunk:.35,crownBase:2.2},
 {x:-27,y:8,kind:'shade',sp:'oak',h:6,crown:2.8,trunk:.28,crownBase:1.6},
 // the back lawn is open: one big shade tree off the balcony, two young trees out
 // toward the orchard and the small magnolia beside the shed walk
 {x:-10,y:31,kind:'shade',sp:'elm',h:11,crown:4.4,trunk:.42,crownBase:2.6},
 {x:-3,y:38.5,kind:'shade',sp:'elm',h:6,crown:2,trunk:.16,crownBase:1.8},
 {x:10,y:39,kind:'shade',sp:'elm',h:6.5,crown:2.2,trunk:.17,crownBase:1.9},
 {x:19.9,y:34.2,kind:'shade',sp:'smag',h:6.5,crown:1.1,trunk:.09,crownBase:1.1},
 // white birches off the west wing and the dense evergreen in the bed east of the front walk
 {x:-14.6,y:-6.8,kind:'shade',sp:'birch',h:8,crown:2.2,trunk:.13,crownBase:2.4},
 {x:-13.3,y:-5.6,kind:'shade',sp:'birch',h:7,crown:1.9,trunk:.11,crownBase:2.2},
 {x:8.6,y:-4.6,kind:'shade',sp:'magnolia',h:7,crown:3.4,trunk:.22,crownBase:1.2}]
export const firs=trees.filter(t=>t.kind==='conifer').map(t=>[t.x,t.y])
// Orchard blocks (rows run north to south in every block, lattice x = x0 + sx*i, y = y0 + sy*j).
// west: tall dense dark rows (walnut type); east and south: small crowns over grass alleys (stone fruit type).
// holes are the yard, the gravel yard and the road gap; the road gap is handled by the block bounds.
export const orchardBlocks=[
 {name:'west',kind:'walnut',x0:-.1,sx:7.25,y0:.7,sy:4.2,bounds:[-262,29.5,-38,150],holes:[[-28,29.5,-38,41]],h:9,crown:2.8,trunk:.3},
 {name:'east',kind:'stone',x0:46.2,sx:8.5,y0:0,sy:4.5,bounds:[33,227,-38,141],holes:[[33,56,-38,3]],h:4.6,crown:1.9,trunk:.15},
 {name:'south',kind:'stone',x0:0,sx:7.8,y0:0,sy:4.5,bounds:[-262,262,-262,-48],holes:[],h:4.6,crown:1.9,trunk:.15}]
export const inBox=(x,y,[x0,x1,y0,y1])=>x>x0&&x<x1&&y>y0&&y<y1
// the orchard tree nearest to (x,y): {x,y,d,block}, or null when the point is outside every block
export function orchardAt(x,y){
 for(const b of orchardBlocks){
  if(!inBox(x,y,b.bounds)||b.holes.some(h=>inBox(x,y,h)))continue
  const tx=b.x0+b.sx*Math.round((x-b.x0)/b.sx),ty=b.y0+b.sy*Math.round((y-b.y0)/b.sy)
  if(!inBox(tx,ty,b.bounds)||b.holes.some(h=>inBox(tx,ty,h)))continue
  return {x:tx,y:ty,d:hypot(x-tx,y-ty),block:b}
 }
 return null
}
// Heights come from the same triangles used to render the house. Cache
// the bounds and barycentric coefficients outside the camera/footstep loop.
export const house=houseRoof()
export const roofs=[[26,30,2.4,5.7,4.3,.8]]
const surfaces=house.triangles.map(([a,b,c])=>{
 const [x,y,z]=a,dx=b[0]-x,dy=b[1]-y,ex=c[0]-x,ey=c[1]-y,det=dx*ey-dy*ex
 return {x,y,z,x0:min(x,b[0],c[0]),x1:max(x,b[0],c[0]),y0:min(y,b[1],c[1]),y1:max(y,b[1],c[1]),
  ux:ey/det,uy:-ex/det,vx:-dy/det,vy:dx/det,dz:b[2]-z,ez:c[2]-z}
})
export function roofAt(x,y,height=Infinity){
 // Below the soffit the walls and posts determine clearance. An eave
 // over the front stairs or the open porch is not a solid wall.
 if(height<3&&x<20)return -1
 const [cx,cy,z,w,d,h]=roofs[0]
 if(x>20){
  if(height<2.2)return -1
  const edge=min(w/2-abs(x-cx),d/2-abs(y-cy))
  return edge<0?-1:z+h*edge/(min(w,d)/2)
 }
 let best=-1
 for(const t of surfaces){
  if(x<t.x0||x>t.x1||y<t.y0||y>t.y1)continue
  const dx=x-t.x,dy=y-t.y,u=dx*t.ux+dy*t.uy,v=dx*t.vx+dy*t.vy
  const z=t.z+u*t.dz+v*t.ez
  if(z>6&&height<5.8&&x>=-11.2&&x<=-.775&&y>=(x<-3.5?16.73:15))continue
  if(u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8)best=max(best,z)
 }
 return best
}
export const eaves=[...house.eaves]
for(const [cx,cy,z,w,d] of roofs){
 const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[cx+i*w/2,cy+j*d/2,z])
 corners.forEach((a,i)=>eaves.push([a,corners[(i+1)%4]]))
}
// The door pair, walk, treads and camera share one centerline. The landing
// narrows inside the brick returns. The two outside steps span the walk.
export const DOOR_X=.875, WALK_HALF=1.425, JAMB_HALF=1.35
export const frontSteps=[
 ['front landing',JAMB_HALF,-.12,.62,.63],
 ['front middle step',WALK_HALF,-.72,-.12,.42],
 ['front bottom step',WALK_HALF,-1.5,-.72,.21]
].map(([name,half,y0,y1,top])=>({kind:'box',name,walk:true,x0:DOOR_X-half,x1:DOOR_X+half,y0,y1,top}))
export const lamp=[23,21.88]
// Three equal rises connect the lower patio and the deck beside the short rail.
export const patioSteps=[0,1].map(i=>({
 kind:'box',name:'patio side step',walk:true,x0:1.655-(2-i)*.32,x1:1.655-(1-i)*.32,
 y0:17.25,y1:19.34,top:.18+(i+1)*(.675-.18)/3
}))
export const verandaSteps=[0,1,2,3].map(i=>({
 kind:'box',name:'veranda stair',walk:true,x0:2.48,x1:4.26,y0:19.595+i*.29,y1:19.595+(i+1)*.29,top:.675-.154*i
}))
// Walls, steps, garden fixtures and trunks.
export const solids=[
 ...[[-11.94,-6.95,.52,17.785],[-6.95,-3.49,0,17.785],[-3.49,DOOR_X-JAMB_HALF,0,14.04],[-1.05,DOOR_X-JAMB_HALF,14.04,17],[DOOR_X-JAMB_HALF,DOOR_X+JAMB_HALF,.7,17],[DOOR_X+JAMB_HALF,13.9,0,17],[8,17.28,-1.85,7.64],[13.9,14.28,7.64,11.64]]
  .map(([x0,x1,y0,y1])=>({kind:'box',name:'house',x0,x1,y0,y1,top:3.3})),
 {kind:'box',name:'shed',x0:23.65,x1:28.35,y0:28.35,y1:31.65,top:2.4},
 {kind:'box',name:'hot tub',x0:-3,x1:-1.05,y0:14.04,y1:15.43,top:.92},
 {kind:'box',name:'nook slab',walk:true,x0:-3.49,x1:-1.05,y0:14.04,y1:16.98,top:.18},
 {kind:'box',name:'balcony deck',x0:-11.2,x1:-.775,y0:16.73,y1:19.2,z0:3.18,top:3.57},
 {kind:'box',name:'balcony landing',x0:-3.5,x1:-1,y0:15,y1:16.73,z0:3.18,top:3.57},
 {kind:'box',name:'balcony rail',x0:-11.2,x1:-1,y0:19.08,y1:19.28,z0:3.57,top:4.475},
 {kind:'box',name:'balcony side',x0:-1.11,x1:-.89,y0:15,y1:17.85,z0:3.57,top:4.45},
 {kind:'box',name:'west condenser',x0:-12.52,x1:-11.78,y0:11.08,y1:11.8,top:.735},
 {kind:'box',name:'east condenser',x0:14.33,x1:15.07,y0:9.68,y1:10.42,top:.835},
 {kind:'box',name:'rv body',x0:28.98,x1:31.42,y0:-1.15,y1:6.7,top:3.05},
 {kind:'box',name:'rv air conditioner',x0:29.6,x1:30.8,y0:2.2,y1:3.0,top:3.35},
 {kind:'box',name:'rv tongue',x0:29.9,x1:30.5,y0:-1.95,y1:-1.0,top:.6},
 {kind:'box',name:'rv ladder',x0:29.9,x1:30.5,y0:6.7,y1:6.95,top:3.05,ladder:true},
 ...Array.from({length:6},(_,j)=>({kind:'box',name:'ground rack',x0:38.5,x1:49.7,y0:-14.5+j*.5,y1:-14.5+(j+1)*.5,top:.95+j*.24,z0:j?.95+j*.24-.4:0})),
 {kind:'box',name:'combiner box',x0:37.4,x1:37.9,y0:-14.4,y1:-14.1,top:1.0},
 {kind:'box',name:'bench',x0:5.76,x1:7.4,y0:19.62,y1:20.14,top:.95},
 {kind:'box',name:'bench',x0:8.3,x1:9.94,y0:19.62,y1:20.14,top:.95},
 {kind:'circle',name:'stool',x:7.85,y:19.93,r:.22,top:.5},
 {kind:'box',name:'veranda base slab',walk:true,x0:-12.47,x1:13.75,y0:16.98,y1:19.63,top:.18},
 {kind:'box',name:'veranda base slab',walk:true,x0:-12.47,x1:1.65,y0:19.6,y1:19.92,top:.18},
 {kind:'box',name:'veranda stem wall',walk:true,x0:1.655,x1:11.4,y0:16.925,y1:19.595,top:.675},
 // the wheelchair ramp east of the deck, in slices that step down its slope: full depth to x 13.7, then a strip past the
 // corner bed to the side walk at x 16.6
 ...Array.from({length:11},(_,i)=>{const a=i<5?11.4+i*.46:13.7+(i-5)*2.9/6,b=i<5?a+.46:a+2.9/6,m=(a+b)/2
  return {kind:'box',name:'veranda ramp',walk:true,x0:a,x1:b,y0:i<5?16.93:18.1,y1:19.6,top:Math.max(.02,.675*(1-(m-11.4)/5.2))}}),
 ...[-1.0,4.52,10.87,14.08].map(x=>({kind:'box',name:'pillar',x0:x-.225,x1:x+.225,y0:19.18,y1:19.63,top:3.2})),
 {kind:'box',name:'pillar',x0:-1.225,x1:-.775,y0:17.56,y1:18.01,top:3.18},
 {kind:'box',name:'balcony pillar',x0:-1.15,x1:-.85,y0:17.7,y1:18.0,top:3.4},
 ...[-11.1,-7.73,-4.37].map(x=>({kind:'box',name:'balcony post',x0:x-.07,x1:x+.07,y0:19.03,y1:19.17,top:3.04})),
 ...verandaSteps,...patioSteps,
 {kind:'box',name:'patio grill',x0:-.69,x1:.69,y0:17.99,y1:18.76,top:1.37},
 ...frontSteps,
 ...[-1,1].map(s=>({kind:'circle',name:'porch pot',x:DOOR_X+s*1.19,y:-.43,r:.21,top:.76})),
 {kind:'circle',name:'birdhouse post',x:2.04,y:.21,r:.05,top:1.95},
 ...[[16.77,11.66],[17.038,12.181],[16.82,13.239],[17.002,14.92],[16.62,15.44]].map(([x,y])=>({kind:'circle',name:'bed pot',x,y,r:.22,top:.5})),
 {kind:'box',name:'hedge',x0:3.3,x1:8.0,y0:-.9,y1:-.2,top:.9,soft:true},
 {kind:'box',name:'bush clump',x0:13.8,x1:16.4,y0:17.4,y1:18.1,top:1,soft:true},
 {kind:'box',name:'bbq grill',x0:6.35,x1:7.05,y0:18.25,y1:18.85,top:1.2},
 {kind:'circle',name:'propane tank',x:7.4,y:18.3,r:.16,top:1.15},
 {kind:'circle',name:'lamp',x:lamp[0],y:lamp[1],r:.12,top:3.04},
 ...[4.62,7.08].flatMap(x=>[34.42,35.25].map(y=>({kind:'box',name:'arbor post',x0:x-.062,x1:x+.062,y0:y-.062,y1:y+.062,top:2.53}))),
 {kind:'box',name:'arbor trellis',x0:4.415,x1:7.285,y0:34.16,y1:35.51,z0:2.301,top:2.503},
 ...trees.map(t=>({kind:'circle',name:t.kind+' trunk',x:t.x,y:t.y,r:t.trunk,top:t.h,tree:true}))]
const hit=(s,x,y,r=.22)=>s.kind==='box'?x>s.x0-r&&x<s.x1+r&&y>s.y0-r&&y<s.y1+r:hypot(x-s.x,y-s.y)<s.r+r
export function clear(x,y){
 if(abs(x)>125||abs(y)>125||solids.some(s=>!s.tree&&!s.soft&&!s.walk&&!s.z0&&hit(s,x,y)))return false
 if(y>19.9&&y<20.5&&x>5.47&&x<10.14||abs(x-5.85)<.68&&abs(y-34.83)<.36)return false
 if(trees.some(t=>hypot(x-t.x,y-t.y)<t.trunk+.25))return false
 const o=abs(y+43)>5&&orchardAt(x,y)
 if(o&&o.d<.29)return false
 return true
}

// Paved or bare ground added by the yard build (veranda walk and deck, front porch and steps, small array bed): signed distance, negative inside
const pbox=(X,Y,x0,x1,y0,y1)=>Math.max(x0-X,X-x1,y0-Y,Y-y1)
// Curved concrete walk from the back walk's east end, round the shed's west end (the lattice face) to its north door
export const WALK_W=.94
// Tangent arcs sweep from the apron past the lamp, around the lattice
// and into the north stoop. Share the samples with grass and footsteps.
export const walkStart=[19.9,20.72]
export const walkLine=[walkStart]
function bend(b,c,d){
 const a=walkLine.at(-1)
 for(let i=1;i<=32;i++){
  const t=i/32,u=1-t
  walkLine.push(a.map((v,j)=>u**3*v+3*t*u*u*b[j]+3*t*t*u*c[j]+t**3*d[j]))
 }
}
bend([21.72,walkStart[1]],[23.24,22.94],[23.24,24.85])
bend([23.24,26.58],[21.92,28.16],[21.92,29.86])
bend([21.92,31.46],[22.83,32.28],[24.55,32.28])
// Catmull-Rom through control points, 8 samples per span
const spline=ctl=>{
 const out=[],n=ctl.length,P=i=>ctl[Math.max(0,Math.min(n-1,i))]
 for(let i=0;i<n-1;i++)for(let k=0;k<8;k++){
  const t=k/8,t2=t*t,t3=t2*t,a=P(i-1),b=P(i),c=P(i+1),d=P(i+2)
  out.push([0,1].map(j=>.5*(2*b[j]+(-a[j]+c[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t2+(-a[j]+3*b[j]-3*c[j]+d[j])*t3)))
 }
 out.push(ctl[n-1])
 return out
}
// Flower bed north of the shed walk behind a curved concrete edging strip (p21 marks 1 to 4, back-projected through the photo
// camera); its back edge is where the soil meets the lawn in the same photo. bedEdge runs west to east along the edging.
export const bedEdge=spline([[18.6,37.4],[19.4,36.1],[21.06,35.34],[21.78,33.64],[23.16,33.31]])
export const bedPoly=[...bedEdge,[23.6,33.45],[23.0,34.0],[22.3,35.0],[22.2,36.1],[21.9,38.0],[21.3,39.4],[20.0,39.4]]
// signed distance to the bed, negative inside (even-odd polygon distance)
export const bedSd=(X,Y)=>{
 let d=1e9,s=1
 for(let i=0,j=bedPoly.length-1;i<bedPoly.length;j=i++){
  const [ax,ay]=bedPoly[j],[bx,by]=bedPoly[i],ex=bx-ax,ey=by-ay,wx=X-ax,wy=Y-ay
  const t=Math.max(0,Math.min(1,(wx*ex+wy*ey)/(ex*ex+ey*ey)))
  d=Math.min(d,hypot(wx-ex*t,wy-ey*t))
  if((ay>Y)!==(by>Y)&&X<ax+ex*(Y-ay)/ey)s=-s
 }
 return s*d
}
export const walkDist=(X,Y)=>{
 let best=1e9
 for(let i=0;i<walkLine.length-1;i++){
  const [ax,ay]=walkLine[i],[bx,by]=walkLine[i+1],dx=bx-ax,dy=by-ay
  const t=Math.max(0,Math.min(1,((X-ax)*dx+(Y-ay)*dy)/(dx*dx+dy*dy)))
  best=Math.min(best,hypot(X-ax-t*dx,Y-ay-t*dy))
 }
 return best-WALK_W/2
}
export const paved=(X,Y)=>Math.min(pbox(X,Y,-12.47,13.75,16.8,19.92),pbox(X,Y,13.7,16.6,18.1,19.6),pbox(X,Y,DOOR_X-WALK_HALF,DOOR_X+WALK_HALF,-1.5,.62),pbox(X,Y,4.0,7.7,33.7,36.0),X>18&&X<24&&Y>33&&Y<40?bedSd(X,Y):1e3,pbox(X,Y,37.2,51.2,-16.2,-9.8))

// The yard lawn and the bare orchard floor round it. The lawn is a rounded rectangle
// (g0.jpg, layout.json: x = (u - u0) / k, y = -(v - v0) / k): dark turf from the west oaks to the shed, the road verge to the
// back-lawn elms. Its edge is a shallow field ditch (1.2 m wide, 0.25 m deep, cosine section) on the west, north and east
// sides; the south edge is the road and the east edge below y 12 is the gravel drive, so the ditch fades out there.
// Everything outside the lawn and inside an orchard block is bare dirt (no grass blades, soil albedo, sparse dry weeds).
export const LAWN={x0:-25.4,x1:33.2,y0:-38.5,y1:41,r:3.5}
export const DITCH={half:.6,depth:.25}
const sstep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
// signed distance to the lawn edge, negative on the lawn
export function lawnSd(X,Y){
 const {x0,x1,y0,y1,r}=LAWN,qx=abs(X-(x0+x1)/2)-(x1-x0)/2+r,qy=abs(Y-(y0+y1)/2)-(y1-y0)/2+r
 return hypot(max(qx,0),max(qy,0))+min(max(qx,qy),0)-r
}
// how far the ground is dug at (X,Y), meters (0 away from the ditch); the shader copies this (terrain/Ditch.js)
export function ditchDepth(X,Y){
 const d=abs(lawnSd(X,Y)),{half,depth}=DITCH
 if(d>=half)return 0
 const on=X<(LAWN.x0+LAWN.x1)/2?sstep(-36,-30,Y):sstep(12,17,Y)
 return depth*.5*(1+Math.cos(Math.PI*d/half))*on
}
// the orchard blocks' extents plus the strip between the west and east blocks north of the lawn
export const orchardFloorBoxes=[...orchardBlocks.map(b=>b.bounds),[29.5,33,41,141]]
// signed distance to the bare orchard floor, negative on it (the lawn is cut out of the blocks)
export const orchardFloorSd=(X,Y)=>max(Math.min(...orchardFloorBoxes.map(([x0,x1,y0,y1])=>pbox(X,Y,x0,x1,y0,y1))),-lawnSd(X,Y))
// 1 on the lawn, 0.4 down in the ditch, 0 on the orchard floor: scales every grass channel of the sward mask
export function grassKeep(X,Y){
 const s=lawnSd(X,Y),inFloor=Math.min(...orchardFloorBoxes.map(([x0,x1,y0,y1])=>pbox(X,Y,x0,x1,y0,y1)))<0
 if(!inFloor)return 1
 return (1-.6*sstep(-1.2,-.4,s))*(1-sstep(.3,.9,s))
}
