import vertex from './light.vert?raw'
import fragment from './light.frag?raw'
import { points, hasColor } from './frame.js'
import { sun } from './weather.js'
import { getYard } from './scene.js'
import { Matrix4, Vector3 } from './tw/engine/math/index.js'
import { concrete, driveAsphalt, patio, gravel, carportAsphalt } from './tw/decals.js'
import { paved } from './yard_geo.js'
import { SIZE } from './atlas.js'
import { loadBaked, lightMix } from './baked.js'

const origin = [0, 0, 0]
const up = new Vector3(0, 0, 1)
const card = [-.5,0,0,.5,0,0,.5,0,1,-.5,0,0,.5,0,1,-.5,0,1]

// Sample the same curved paths as the detailed scene once, including the shed walk.
function groundMap(trees) {
  const size = 512, data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / 4 - 64, y = Math.floor(i / size) / 4 - 64
    const dark = Math.min(gravel(x,y), patio(x,y), driveAsphalt(x,y), carportAsphalt(x,y))
    const slab = Math.min(concrete(x,y), paved(x,y))
    // distance to the edge, a meter either way, so the shader draws it sharp between texels
    data[i*4] = 255*Math.min(1,Math.max(0,.5-Math.min(dark,slab)/2))
    data[i*4+1] = 255*Math.min(1,Math.max(0,.5-Math.max(dark,-slab)/2))
  }
  for (const {x,y,crown} of trees) {
    const r = Math.ceil(crown * 5)
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const i = Math.round(256+x*4+dx) + size*Math.round(256+y*4+dy)
      data[i*4+2] = Math.max(0, 255*(1-Math.hypot(dx,dy)/r))
    }
  }
  return {data, size}
}

// Batch identical geometry. Thousands of leaves, bricks and trees share a few draws.
function meshes(gl, yard, list, map) {
  const groups = new Map()
  function instance(points, transform, color, kind) {
    if (!groups.has(points)) groups.set(points, [])
    const rgb = parseInt(color.slice(1), 16)
    groups.get(points).push(...transform, (rgb>>16)/255, (rgb>>8&255)/255, (rgb&255)/255, kind)
  }
  list.forEach((o,i) => { if (!map?.held.has(i)) instance(o.p,o.matrix.elements,o.color,o.kind||0) })
  const tree = (x,y,w,h,id) => instance(card, [w,0,0,0,0,1,0,0,0,0,h,0,x,y,0,1], '#ffffff', 30+id)
  for (const t of yard.trees.trees) tree(t.x,t.y,t.crown*2,t.h,t.kind==='conifer'?7:3)
  for (const [x,y,r,type] of yard.trees.orchard) {
    if (Math.max(Math.abs(x),Math.abs(y)) > 180) continue
    const h = (type==='stone'?4.6:9)*(.92+.16*r)
    tree(x,y,h*.72,h,Math.floor(r*6))
  }
  function buffer(data) {
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW)
  }
  const batches = Array.from(groups, ([geometry,instances]) => {
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    buffer(geometry)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0)
    buffer(instances)
    for (let i=1;i<=5;i++) {
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,4,gl.FLOAT,false,80,(i-1)*16)
      gl.vertexAttribDivisor(i,1)
    }
    return {vao, vertices:geometry.length/3, count:instances.length/20}
  })
  // attributes a batch leaves out: no light picture; for the house, already in place
  gl.bindVertexArray(null)
  for (let i=0;i<4;i++) gl.vertexAttrib4f(1+i,...[0,1,2,3].map(k=>k===i?1:0))
  gl.vertexAttrib2f(6,-1,-1)
  if (!map) return batches
  const paint = new Float32Array(map.count*4)
  for (let i=0;i<map.count;i++) {
    const rgb = parseInt(list[map.item[i]].color.slice(1),16)
    paint.set([(rgb>>16)/255,(rgb>>8&255)/255,(rgb&255)/255,map.kind[i]],i*4)
  }
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  for (const [at,size,data] of [[0,3,map.position],[5,4,paint],[6,2,map.uv],[7,3,map.normal]]) {
    buffer(data)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at,size,gl.FLOAT,false,0,0)
  }
  batches.push({vao, vertices:map.count, count:1})
  return batches
}

function link(gl,frag) {
  const program = gl.createProgram()
  for (const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,frag]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  return program
}

// The baked pictures as textures. Without them every surface falls back to plain skylight.
function lightPictures(gl,program,baked,unit) {
  const at = name => gl.getUniformLocation(program,name)
  const make = (name,target,size,data) => {
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.bindTexture(target,gl.createTexture())
    gl.texImage3D(target,0,gl.RGBA8,...size,0,gl.RGBA,gl.UNSIGNED_BYTE,data)
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    for (const side of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R]) gl.texParameteri(target,side,gl.CLAMP_TO_EDGE)
    gl.uniform1i(at(name),unit++)
  }
  const none = new Uint8Array(4), all = baked && new Uint8Array(SIZE*SIZE*4*baked.layers.length)
  baked?.layers.forEach((l,i) => all.set(l,i*SIZE*SIZE*4))
  make('planes',gl.TEXTURE_2D_ARRAY,baked?[SIZE,SIZE,baked.layers.length]:[1,1,1],all||none)
  make('openSky',gl.TEXTURE_3D,baked?baked.info.grid.dim:[1,1,1],baked?.volume||none)
  make('glow',gl.TEXTURE_3D,baked?baked.info.glow.dim:[1,1,1],baked?.glow||none)
  const {low,cell,dim} = baked?.info.grid || {low:[0,0,-1e6],cell:1,dim:[1,1,1]}
  gl.uniform3fv(at('low'),low)
  gl.uniform3fv(at('size'),dim.map(n=>n*cell))
  gl.uniform1f(at('glowTop'),baked?.info.glow.top||0)
  if (baked) baked.layers = baked.volume = baked.glow = null
}

const ramp = (a,b,x) => { const t=Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t) }
const blend = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t)

// Sun, moon, sky and lamps for the moment, in light over pi.
function lighting(s,[x,y,z]) {
  const night=ramp(.02,.18,-z), dusk=1-ramp(-.02,.2,z), clouds=s.cloud/100, moon=z<-.07
  const flat=Math.hypot(x,y,Math.abs(z)*.8+.25), key=moon?[-x/flat,-y/flat,(Math.abs(z)*.8+.25)/flat]:[x,y,z]
  const power=moon?.02*night*(1-clouds*.8):ramp(-.03,.1,z)*(1-ramp(.2,1,clouds)*.96)
  const keyColor=(moon?[.6,.72,1]:blend([1,.42,.16],[1,.93,.82],ramp(0,.4,z))).map(v=>v*power)
  const level=.004+.2*ramp(-.16,.25,z)+.12*ramp(.3,1,clouds)*ramp(-.1,.3,z)
  const skyColor=blend(blend([.74,.90,1.14],[.86,.78,.95],dusk*(1-night)),[.95,1,1.05],clouds*(1-dusk)).map(v=>v*level)
  // the camera opens up as the light goes
  const exposure=1.55+3.2*dusk*(1-night)+7*night
  return {key,keyColor,skyColor,night,dusk,exposure,lamp:(1-ramp(-.05,.05,z))*(.45-.1*night)}
}

// The five baked parts of the sky (overhead, east, north, west, south) and the bounced sun, summed per plane.
function planeMix(baked,l,out) {
  lightMix(baked,l.key,l.keyColor.map(v=>v*Math.PI),l.lamp,out)
  const sides=[[1,0],[0,1],[-1,0],[0,-1]]
  const parts=[.8,...sides.map(([a,b])=>1.05+.45*Math.max(0,a*l.key[0]+b*l.key[1]))]
  const rows=new Float32Array(baked.M*3)
  for (let m=0;m<baked.M;m++) for (let k=0;k<3;k++) {
    let v=out[m*4+k]
    for (let j=0;j<5;j++) v+=baked.info.mix[m][j*3+k]*parts[j]*l.skyColor[k]
    rows[m*3+k]=v
  }
  return rows
}

// The buildings and trees stay put. Refresh their shadow map only when the sun moves.
function shadowMap(gl,program,draw,maskUnit,unit) {
  const depth=link(gl,`#version 300 es
    precision highp float;
    in vec2 atlas;
    flat in vec4 paint;
    uniform sampler2D mask;
    void main(){
      if(paint.a>=30. && texture(mask,atlas).b<.48)discard;
    }`)
  const size=2048
  gl.activeTexture(gl.TEXTURE0+unit)
  const texture=gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D,texture)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,size,size)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
  gl.uniform1i(gl.getUniformLocation(program,'shadows'),unit)
  const buffer=gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER,buffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0)
  gl.drawBuffers([gl.NONE])
  gl.readBuffer(gl.NONE)
  const supported=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
  gl.bindFramebuffer(gl.FRAMEBUFFER,null)
  const center=new Vector3(0,5,0)
  const transform=gl.getUniformLocation(program,'lightVP')
  let lastDay,lastHour
  return (s,direction)=>{
    if(!supported || direction[2]<=0 || (s.day===lastDay && s.hour===lastHour))return
    lastDay=s.day
    lastHour=s.hour
    const eye=new Vector3(...direction).multiplyScalar(110).add(center)
    const vp=new Matrix4().makeOrthographic(-54,54,54,-54,1,230,2000,false)
    vp.multiply(new Matrix4().lookAt(eye,center,up).setPosition(eye).invert())
    gl.uniformMatrix4fv(transform,false,vp.elements)
    gl.useProgram(depth)
    gl.uniformMatrix4fv(gl.getUniformLocation(depth,'vp'),false,vp.elements)
    gl.uniform3f(gl.getUniformLocation(depth,'eye'),eye.x,eye.y,eye.z)
    gl.uniform1i(gl.getUniformLocation(depth,'mask'),maskUnit)
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer)
    gl.viewport(0,0,size,size)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(1.5,3)
    draw()
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.useProgram(program)
  }
}

export async function createLight(canvas) {
  const gl = canvas.getContext('webgl2',{alpha:false,antialias:true})
  if (!gl) throw Error('Enable hardware acceleration or open this tour in another browser.')
  const yard = getYard(), list = yard(origin,origin,[0,0,1])
  const baked = await loadBaked(list,import.meta.env?.BASE_URL || './')
  const program=link(gl,fragment.replaceAll('PLANES',baked?.M||4))
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const names = ['vp','inverseVP','sky','eye','light','weather','wind','time','cloudDistance','key','keyColor','skyColor','mixes','lamp','exposure','dusk','night']
  const u = Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(program,k)]))
  const assets = {lawn:'field/ground/grass_color.jpg',brick:'brick_wall_001.jpg',roof:'grey_roof_01.jpg',stone:'brushed_concrete.jpg',
    trees:'field/trees/trees_albedo.jpg',mask:'field/trees/trees_hint.png',paths:null}
  const filter=gl.getExtension('EXT_texture_filter_anisotropic')
  const samples=filter && Math.min(4,gl.getParameter(filter.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
  await Promise.all(Object.entries(assets).map(async ([key,url],i)=>{
    let image
    if (url) {
      image = new Image()
      image.src = new URL(url,document.baseURI).href
      await image.decode()
    }
    gl.activeTexture(gl.TEXTURE0+i)
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
    if (image) gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
    else {
      const {size,data} = groundMap(yard.trees.trees)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,size,size,0,gl.RGBA,gl.UNSIGNED_BYTE,data)
    }
    gl.generateMipmap(gl.TEXTURE_2D)
    if(filter)gl.texParameterf(gl.TEXTURE_2D,filter.TEXTURE_MAX_ANISOTROPY_EXT,samples)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.uniform1i(gl.getUniformLocation(program,key),i)
  }))
  const batches = meshes(gl,yard,list,baked?.map)
  function draw(){
    for (const {vao,vertices,count} of batches) {
      gl.bindVertexArray(vao)
      gl.drawArraysInstanced(gl.TRIANGLES,0,vertices,count)
    }
  }
  const units=Object.keys(assets)
  const shade=shadowMap(gl,program,draw,units.indexOf('mask'),units.length)
  lightPictures(gl,program,baked,units.length+1)
  const live=baked && new Float32Array(baked.M*4)
  return {
    render({eye,target,fov,s,wind,time,cloudDistance}) {
      const scale = Math.min(devicePixelRatio, 2, Math.sqrt(1800000/(canvas.clientWidth*canvas.clientHeight)))
      const width = Math.max(1,Math.round(canvas.clientWidth*scale))
      const height = Math.max(1,Math.round(canvas.clientHeight*scale))
      if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height }
      const h=.04*Math.tan(fov/2), w=h*width/height
      const vp=new Matrix4().makePerspective(-w,w,h,-h,.04,550,2000,false)
      vp.multiply(new Matrix4().lookAt(new Vector3(...eye),new Vector3(...target),up).setPosition(...eye).invert())
      const direction=sun(s)
      const l=lighting(s,direction)
      shade(s,l.key)
      gl.viewport(0,0,width,height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(u.vp,false,vp.elements)
      gl.uniformMatrix4fv(u.inverseVP,false,vp.clone().invert().elements)
      gl.uniform3fv(u.eye,eye)
      gl.uniform3fv(u.light,direction)
      for(const k of ['key','keyColor','skyColor'])gl.uniform3fv(u[k],l[k])
      for(const k of ['lamp','exposure','dusk','night'])gl.uniform1f(u[k],l[k])
      if(baked)gl.uniform3fv(u.mixes,planeMix(baked,l,live))
      gl.uniform3f(u.weather,s.cloud/100,s.haze/100,s.rain/100)
      gl.uniform1f(u.wind,wind)
      gl.uniform1f(u.time,time)
      gl.uniform1f(u.cloudDistance,cloudDistance)
      gl.bindVertexArray(null)
      gl.uniform1i(u.sky,1)
      gl.depthMask(false)
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.depthMask(true)
      gl.uniform1i(u.sky,0)
      draw()
    },
    hasColor: () => {
      const rgba=new Uint8Array(4)
      for(const [x,y] of points) {
        gl.readPixels(Math.floor(gl.drawingBufferWidth*x),Math.floor(gl.drawingBufferHeight*y),1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
        if(hasColor(rgba))return true
      }
      return false
    },
    close(){gl.getExtension('WEBGL_lose_context')?.loseContext()}
  }
}
