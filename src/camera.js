import {clear, DOOR_X, solids, ditchDepth} from './yard_geo.js'

// East, north, bearing from north, elevation angle and optional camera height.
export const stops = [
  ['Front walk',DOOR_X,-19,0,.065],
  ['Front doors',DOOR_X,-5,0,.018],
  ['Driveway',29,-9,-.85,.052],
  ['Garage side',22.52,8.34,-1.475,-.115,2.88],
  ['Solar arrays',21,0,1.51,-.059,2.47],
  ['Shed walk',20.2,19.8,.59,-.04],
  ['Back patio',5.85,26.35,Math.PI,.018],
  ['Garden arbor',5.85,26.35,0,-.038],
  ['Orchard',-36,19,1.92,-.04],
  ['West lawn',-24,-7,.89,.075],
  ['West roof',-19,-5,.69,-.39,10.12],
  ['Roof overview',21,-25,-.5,-.32,15],
  ['The road',-15,-37,.39,.044]
]
const clamp = (v,min,max) => Math.min(max,Math.max(min,v))
const steps = solids.filter(o=>o.walk)
function ground(x,y) {
  let floor = -ditchDepth(x,y)
  for (const slab of steps) {
    if (x>=slab.x0 && x<=slab.x1 && y>=slab.y0 && y<=slab.y1) floor=Math.max(floor,slab.top)
  }
  return 1.57+floor
}

export class Camera {
  constructor(){this.visit(0)}
  visit(index) {
    const [,x,y,az,pitch,z] = stops[index]
    this.index=index
    this.eye=[x,y,z??ground(x,y)]
    this.az=az
    this.pitch=pitch
    this.zoom=1
    this.free=!!z
    this.landing=[x,y]
  }
  toggle() {
    this.free=!this.free
    if (!this.free) {
      const [x,y] = this.eye
      if (!clear(x,y)) this.eye=[...this.landing,0]
      this.eye[2]=ground(this.eye[0],this.eye[1])
      this.pitch=clamp(this.pitch,-.45,.45)
    }
  }
  look(yaw,tilt) {
    this.az+=yaw
    this.pitch=clamp(this.pitch+tilt,-1.54,1.54)
  }
  magnify(factor){this.zoom=clamp(this.zoom*factor,.82,3)}
  update(dt,{forward=0,right=0,rise=0,turn=0,tilt=0,fast=false}) {
    dt=clamp(dt,0,.1)
    this.look(turn*dt*1.75,tilt*dt*1.2)
    const speed=(this.free?5:2.65)*(fast?2:1)
    const {eye,az,pitch,free}=this
    const stride=speed/Math.max(1,Math.hypot(forward,right,rise))
    const ahead=free?forward*Math.cos(pitch):forward
    const dx=(Math.sin(az)*ahead+Math.cos(az)*right)*stride
    const dy=(Math.cos(az)*ahead-Math.sin(az)*right)*stride
    // Short steps keep walking against a wall smooth even at low frame rates.
    for(let left=dt;left>0;){
      const t=Math.min(left,1/90)
      left-=t
      const x=clamp(eye[0]+dx*t,-125,125),y=clamp(eye[1]+dy*t,-125,125)
      if(free || clear(x,eye[1]))eye[0]=x
      if(free || clear(eye[0],y))eye[1]=y
      if(free)eye[2]=clamp(eye[2]+(rise+forward*Math.sin(pitch))*stride*t,.55,65)
      else eye[2]+=(ground(eye[0],eye[1])-eye[2])*(1-Math.exp(-t*18))
    }
    if(clear(eye[0],eye[1]))this.landing=[eye[0],eye[1]]
  }
  view(aspect) {
    const {az,pitch,eye}=this
    const dir=[Math.sin(az)*Math.cos(pitch),Math.cos(az)*Math.cos(pitch),Math.sin(pitch)]
    const fov=clamp(1.06/Math.sqrt(aspect*.9),.8,1.5)
    return {eye,target:eye.map((v,i)=>v+dir[i]),fov:2*Math.atan(Math.tan(fov/2)/this.zoom)}
  }
}
