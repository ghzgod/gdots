import test from 'node:test'
import assert from 'node:assert/strict'
import {Camera,stops} from '../src/camera.js'
import {controls} from '../src/input.js'
import {clear} from '../src/yard_geo.js'

function setupControls(t,tap){
  const c=new Camera()
  const events=Object.assign(new EventTarget(),{closest:()=>null})
  const surface=Object.assign(new EventTarget(),{
    clientWidth:390,clientHeight:844,focus(){},setPointerCapture(){}
  })
  const stick=Object.assign(new EventTarget(),{clientWidth:0,firstElementChild:{style:{}}})
  globalThis.window=events
  globalThis.document=Object.assign(new EventTarget(),{querySelector:()=>null})
  t.after(()=>{
    delete globalThis.window
    delete globalThis.document
  })
  const input=controls(c,surface,stick,{querySelectorAll:()=>[]},null,null,tap)
  return {c,input,surface,events}
}

test('Resetting the hidden desktop joystick keeps the camera stationary and usable',t=>{
  const {c,input,events}=setupControls(t)
  const start=[...c.eye]
  input.halt()
  c.update(.016,input.read())
  assert.deepEqual(c.eye,start)
  events.dispatchEvent(Object.assign(new Event('keydown'),{key:'w'}))
  c.update(.016,input.read())
  assert.ok(c.eye[1]>start[1])
  events.dispatchEvent(new Event('resize'))
  assert.equal(input.read().forward,0)
  assert.equal(input.read().right,0)
})

test('Free look follows the mouse in both axes at consistent sensitivity and stops on release',t=>{
  const {c,surface}=setupControls(t)
  const send=(type,x,y,pointerType='mouse')=>surface.dispatchEvent(Object.assign(
    new Event(type),{button:0,pointerId:1,pointerType,clientX:x,clientY:y}))
  c.toggle()
  const start=c.pitch
  send('pointerdown',200,200)
  send('pointermove',300,150)
  const yaw=c.az, pitch=c.pitch
  assert.ok(yaw>0 && pitch>start,'right and up should turn right and up')
  send('pointerup',300,150)
  send('pointermove',80,300)
  assert.deepEqual([c.az,c.pitch],[yaw,pitch])
  surface.clientWidth=1600
  send('pointerdown',300,150)
  send('pointermove',200,200)
  assert.ok(Math.abs(c.az)<1e-10 && Math.abs(c.pitch-start)<1e-10)
  send('pointercancel',200,200)
  c.magnify(2)
  send('pointerdown',200,200)
  send('pointermove',300,150)
  assert.ok(Math.abs(c.az-yaw/2)<1e-10)
  send('pointerup',300,150)
  const before=c.az
  send('pointerdown',200,200,'touch')
  send('pointermove',300,200,'touch')
  assert.ok(c.az<before,'touch still pulls the scene')
})

test('Only a single tap restores controls after hiding the interface',t=>{
  let taps=0
  const {c,input,surface}=setupControls(t,()=>taps++)
  const send=(type,pointerId,clientX)=>surface.dispatchEvent(Object.assign(
    new Event(type),{button:0,pointerId,clientX,clientY:100}))
  send('pointerdown',1,100)
  send('pointermove',1,150)
  assert.notEqual(c.az,0)
  send('pointerup',1,100)
  send('pointerdown',1,100)
  send('pointerdown',2,200)
  send('pointermove',2,250)
  assert.equal(c.zoom,1.5)
  send('pointerup',2,250)
  send('pointerup',1,100)
  send('pointerdown',1,100)
  send('pointercancel',1,100)
  send('pointerdown',1,100)
  input.halt()
  send('pointerup',1,100)
  assert.equal(taps,0)
  send('pointerdown',1,100)
  send('pointerup',1,103)
  send('lostpointercapture',1,103)
  assert.equal(taps,1)
})

test('Every tour stop has a walkable landing and bounded field of view',()=>{
  const c=new Camera()
  for (const index of stops.keys()) {
    c.visit(index)
    assert.ok(clear(...c.eye))
    for(const aspect of [.46,.75,1.33,2.1]) {
      const {target,fov}=c.view(aspect)
      assert.ok(fov>0 && fov<Math.PI && target.every(Number.isFinite))
    }
    if(c.free)c.toggle()
    assert.ok(c.eye[2]<2)
  }
})
test('Walking follows front steps and stops at the door',()=>{
  const c=new Camera()
  for(let i=0;i<100;i++) c.update(.1,{forward:1})
  assert.ok(c.eye[1]>-.4&&c.eye[1]<.7)
  assert.ok(c.eye[2]>1.9)
})
test('Free look can fly over the roof and land outside the walls',()=>{
  const c=new Camera()
  c.toggle()
  for(let i=0;i<20;i++) c.update(.1,{rise:1})
  assert.ok(c.eye[2]>10)
  for(let i=0;i<45;i++) c.update(.1,{forward:1})
  assert.equal(clear(...c.eye),false)
  c.toggle()
  assert.ok(clear(...c.eye))
  assert.equal(c.free,false)
  assert.ok(c.eye[2]<2.4)
})
test('Free camera accepts concurrent strafing, rotation and height input',()=>{
  const c=new Camera()
  c.toggle()
  c.update(.1,{right:.8,turn:1,rise:1,tilt:1})
  assert.ok(c.eye[0]>1 && c.eye[2]>1.57 && c.az>0 && c.pitch>.1)
  c.magnify(40)
  c.look(0,4)
  assert.equal(c.zoom,3)
  assert.ok(c.pitch<Math.PI/2)
  c.visit(0)
  assert.equal(c.zoom,1)
  assert.equal(c.free,false)
})
