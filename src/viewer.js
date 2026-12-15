import {createScene} from './scene.js'
import {createLight} from './light.js'

// A canvas cannot switch APIs once a context has been acquired.
export async function viewer(surface,camera,input,s,ready,failed) {
  let canvas=surface.querySelector('canvas')
  let renderer,frame,previous=0,light=false
  async function start(simple) {
    light=simple
    try {
      if(simple){
        const fresh=canvas.cloneNode(false)
        canvas.replaceWith(fresh)
        canvas=fresh
        renderer=await createLight(canvas)
        canvas.addEventListener('webglcontextlost',()=>{
          cancelAnimationFrame(frame)
          input.halt()
          failed()
        },{once:true})
      } else renderer=await createScene(canvas)
      canvas.dataset.renderer=light?'webgl2':'webgpu'
      frame=requestAnimationFrame(draw)
    } catch {
      if(!simple) return start(true)
      failed()
    }
  }
  function draw(now) {
    const dt=previous ? Math.min(.1,(now-previous)/1000) : 0
    previous=now
    const time=now/1000
    camera.update(dt,input.read())
    const wind=s.wind*(1+s.gust*.005*(1+Math.sin(time*1.72)))
    try {
      renderer.render({...camera.view(surface.clientWidth/Math.max(1,surface.clientHeight)),s,wind,time})
    } catch {
      if(light) return failed()
      renderer.close()
      return start(true)
    }
    if(!canvas.dataset.loaded){
      canvas.dataset.loaded='true'
      ready()
    }
    frame=requestAnimationFrame(draw)
  }
  return start(!navigator.gpu || matchMedia('(pointer: coarse)').matches)
}
