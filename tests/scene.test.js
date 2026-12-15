import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync, readFileSync} from 'node:fs'
import {getYard} from '../src/scene.js'
import {Camera,stops} from '../src/camera.js'

test('Both renderers share a stable, populated house with valid instance data',()=>{
  const yard=getYard()
  assert.equal(yard,getYard())
  const items=yard([0,0,0],[0,0,0],[0,0,1])
  assert.ok(items.length>10000)
  assert.ok(yard.trees.orchard.length>1000)
  const seen=new Set()
  for(const {p,matrix,color} of items){
    assert.match(color,/^#[\da-f]{6}$/i)
    assert.ok(matrix.elements.every(Number.isFinite))
    if(seen.has(p))continue
    seen.add(p)
    assert.ok(p.length && p.length%9===0 && p.every(Number.isFinite))
  }
})
test('Referenced ground layers and tree atlas exist under the static root',()=>{
  const root=new URL('../public/field/',import.meta.url)
  const layout=JSON.parse(readFileSync(new URL('aerial/tiles/layout.json',root)))
  for(const tile of [layout.near,layout.far])assert.ok(existsSync(new URL('aerial/tiles/'+tile.file,root)))
  for(const file of ['trees_hint.png','trees_albedo.jpg','trees.json'])assert.ok(existsSync(new URL('trees/'+file,root)))
})
test('Free look works from every stop with both vertical directions',()=>{
  const c=new Camera()
  for(const index of stops.keys()){
    c.visit(index)
    if(!c.free)c.toggle()
    const z=c.eye[2]
    c.update(.1,{rise:1})
    assert.ok(c.eye[2]>z)
    c.update(.1,{rise:-1})
    assert.ok(Math.abs(c.eye[2]-z)<1e-5)
    c.toggle()
    assert.equal(c.free,false)
  }
})
