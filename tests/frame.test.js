import test from 'node:test'
import assert from 'node:assert/strict'
import {checkOutput,hasColor,points} from '../src/frame.js'

test('An opaque black canvas is blank, even with small rounding errors',()=>{
  assert.equal(hasColor(Uint8Array.of(0,0,0,255,1,3,2,255)),false)
  assert.equal(hasColor(Uint8Array.of(0,0,0,255,7,14,26,255)),true)
})

test('Only sampled RGB values mark a submitted frame visible',async t=>{
  const globals=['GPUBufferUsage','GPUMapMode']
  const original=globals.map(name=>Object.getOwnPropertyDescriptor(globalThis,name))
  t.after(()=>globals.forEach((name,i)=>{
    if(original[i])Object.defineProperty(globalThis,name,original[i])
    else delete globalThis[name]
  }))
  Object.defineProperties(globalThis,{
    GPUBufferUsage:{configurable:true,value:{COPY_DST:8,MAP_READ:1}},
    GPUMapMode:{configurable:true,value:{READ:1}}
  })
  let released=0,lit=false
  const pixels=new Uint8Array(points.length*4)
  const texture={width:1909,height:724}
  const encoder={
    copyTextureToBuffer(source,dest,size){
      assert.equal(source.texture,texture)
      assert.ok(source.origin[0]<texture.width && source.origin[1]<texture.height)
      assert.deepEqual(size,[1,1,1])
      pixels.set([0,0,lit&&dest.offset===pixels.length-4?80:0,255],dest.offset)
    },
    finish(){return this}
  }
  const gpu={
    context:{getCurrentTexture:()=>texture},
    device:{
      createBuffer({size}){
        assert.equal(size,pixels.byteLength)
        return {mapAsync:async()=>{},getMappedRange:()=>pixels.buffer,destroy:()=>released++}
      },
      createCommandEncoder:()=>encoder
    },
    queue:{submit:([commands])=>assert.equal(commands,encoder)}
  }
  assert.equal(await checkOutput(gpu),false)
  lit=true
  assert.equal(await checkOutput(gpu),true)
  assert.equal(released,2)
})
