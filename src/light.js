import vertex from './light.vert?raw'
import fragment from './light.frag?raw'
import { points, hasColor } from './frame.js'
import { sun } from './weather.js'
import { getYard } from './scene.js'
import { Matrix4, Vector3 } from './tw/engine/math/index.js'
import { concrete, driveAsphalt, patio, gravel, carportAsphalt } from './tw/decals.js'
import { paved } from './yard_geo.js'

const origin = [0, 0, 0]
const up = new Vector3(0, 0, 1)
const card = [-.5,0,0,.5,0,0,.5,0,1,-.5,0,0,.5,0,1,-.5,0,1]

// Sample the same curved paths as the detailed scene once, including the shed walk.
function groundMap(trees) {
  const size = 512, data = new Uint8Array(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / 4 - 64, y = Math.floor(i / size) / 4 - 64
    const dark = Math.min(gravel(x,y), patio(x,y), driveAsphalt(x,y), carportAsphalt(x,y)) < 0
    const slab = Math.min(concrete(x,y), paved(x,y)) < 0
    if (dark || slab) data[i*4] = 255
    if (dark && !slab) data[i*4+1] = 255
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
function meshes(gl, yard) {
  const groups = new Map()
  function instance(points, transform, color, kind) {
    if (!groups.has(points)) groups.set(points, [])
    const rgb = parseInt(color.slice(1), 16)
    groups.get(points).push(...transform, (rgb>>16)/255, (rgb>>8&255)/255, (rgb&255)/255, kind)
  }
  for (const o of yard(origin,origin,[0,0,1])) instance(o.p,o.matrix.elements,o.color,o.kind||0)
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
  return Array.from(groups, ([geometry,instances]) => {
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
  const program=link(gl,fragment)
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const names = ['vp','inverseVP','sky','eye','light','weather','wind','time','cloudDistance']
  const u = Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(program,k)]))
  const assets = {lawn:'field/ground/grass_color.jpg',brick:'brick_wall_001.jpg',roof:'grey_roof_01.jpg',stone:'brushed_concrete.jpg',
    trees:'field/trees/trees_albedo.jpg',mask:'field/trees/trees_hint.png',paths:null}
  const yard = getYard()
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
  const batches = meshes(gl,yard)
  function draw(){
    for (const {vao,vertices,count} of batches) {
      gl.bindVertexArray(vao)
      gl.drawArraysInstanced(gl.TRIANGLES,0,vertices,count)
    }
  }
  const units=Object.keys(assets)
  const shade=shadowMap(gl,program,draw,units.indexOf('mask'),units.length)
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
      shade(s,direction)
      gl.viewport(0,0,width,height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(u.vp,false,vp.elements)
      gl.uniformMatrix4fv(u.inverseVP,false,vp.clone().invert().elements)
      gl.uniform3fv(u.eye,eye)
      gl.uniform3fv(u.light,direction)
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
