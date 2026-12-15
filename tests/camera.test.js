import test from 'node:test'
import assert from 'node:assert/strict'
import {Camera,stops} from '../src/camera.js'
import {controls} from '../src/input.js'
import {clear} from '../src/yard_geo.js'

test('Resetting the hidden desktop joystick keeps the camera stationary and usable',t=>{
  const c=new Camera()
  const start=[...c.eye]
  const events=new EventTarget()
  const stick=Object.assign(new EventTarget(),{clientWidth:0,firstElementChild:{style:{}}})
  globalThis.window=events
  globalThis.document=Object.assign(new EventTarget(),{querySelector:()=>null})
  t.after(()=>{
    delete globalThis.window
    delete globalThis.document
  })
  const input=controls(c,new EventTarget(),stick,{querySelectorAll:()=>[]})
  input.halt()
  c.update(.016,input.read())
  assert.deepEqual(c.eye,start)
  events.closest=()=>null
  events.dispatchEvent(Object.assign(new Event('keydown'),{key:'w'}))
  c.update(.016,input.read())
  assert.ok(c.eye[1]>start[1])
  events.dispatchEvent(new Event('resize'))
  assert.equal(input.read().forward,0)
  assert.equal(input.read().right,0)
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
