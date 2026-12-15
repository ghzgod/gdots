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

export async function createLight(canvas) {
  const gl = canvas.getContext('webgl2',{alpha:false,antialias:true})
  if (!gl) throw Error('Enable hardware acceleration or open this tour in another browser.')
  const program = gl.createProgram()
  for (const [kind,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(kind)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const names = ['vp','inverseVP','sky','eye','light','weather','wind','time']
  const u = Object.fromEntries(names.map(k=>[k,gl.getUniformLocation(program,k)]))
  const assets = {lawn:'grass.jpg',brick:'brick_wall_001.jpg',roof:'grey_roof_01.jpg',stone:'brushed_concrete.jpg',
    trees:'field/trees/trees_albedo.jpg',mask:'field/trees/trees_hint.png',paths:null}
  const yard = getYard()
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
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    gl.uniform1i(gl.getUniformLocation(program,key),i)
  }))
  const batches = meshes(gl,yard)
  return {
    render({eye,target,fov,s,wind,time}) {
      const scale = Math.min(devicePixelRatio, 1.65, Math.sqrt(1800000/(canvas.clientWidth*canvas.clientHeight)))
      const width = Math.max(1,Math.round(canvas.clientWidth*scale))
      const height = Math.max(1,Math.round(canvas.clientHeight*scale))
      if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height }
      const h=.04*Math.tan(fov/2), w=h*width/height
      const vp=new Matrix4().makePerspective(-w,w,h,-h,.04,550,2000,false)
      vp.multiply(new Matrix4().lookAt(new Vector3(...eye),new Vector3(...target),up).setPosition(...eye).invert())
      gl.viewport(0,0,width,height)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniformMatrix4fv(u.vp,false,vp.elements)
      gl.uniformMatrix4fv(u.inverseVP,false,vp.clone().invert().elements)
      gl.uniform3fv(u.eye,eye)
      gl.uniform3fv(u.light,sun(s))
      gl.uniform3f(u.weather,s.cloud/100,s.haze/100,s.rain/100)
      gl.uniform1f(u.wind,wind)
      gl.uniform1f(u.time,time)
      gl.bindVertexArray(null)
      gl.uniform1i(u.sky,1)
      gl.depthMask(false)
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.depthMask(true)
      gl.uniform1i(u.sky,0)
      for (const {vao,vertices,count} of batches) {
        gl.bindVertexArray(vao)
        gl.drawArraysInstanced(gl.TRIANGLES,0,vertices,count)
      }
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
