import {createScene} from './scene.js'
import {createLight} from './light.js'
import {advanceClouds} from './weather.js'

export function viewer(surface,camera,input,s,status) {
  let canvas=surface.querySelector('canvas')
  let cloudDistance=0
  const simple=!navigator.gpu || new URLSearchParams(location.search).get('renderer')==='webgl2'
  start(simple)

  async function start(light) {
    let renderer,frame,previous,closed=false,ready=false
    let checking=false,nextCheck=0,blanks=0
    input.halt()
    status('loading')
    // Each renderer gets a fresh canvas and a bounded time to show the house.
    if(light){
      const fresh=canvas.cloneNode(false)
      fresh.removeAttribute('data-loaded')
      canvas.replaceWith(fresh)
      canvas=fresh
    }
    canvas.dataset.renderer=light?'webgl2':'webgpu'
    const timeout=setTimeout(recover,20000)
    function recover(){
      if(closed)return
      closed=true
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      input.halt()
      renderer?.close()
      if(light)status('error')
      else start(true)
    }
    function checked(visible) {
      if(closed)return
      checking=false
      if(!visible){
        if(++blanks>=3)return recover()
        nextCheck=0
        return
      }
      blanks=0
      if(!ready){
        ready=true
        clearTimeout(timeout)
        canvas.dataset.loaded='true'
        status('ready')
      }
    }
    function draw(now) {
      if(closed)return
      const dt=(now-(previous??now))/1000
      previous=now
      const time=now/1000
      camera.update(dt,input.read())
      const wind=s.wind*(1+s.gust*.005*(1+Math.sin(time*1.72)))
      cloudDistance=advanceClouds(cloudDistance,wind,dt)
      try {
        renderer.render({...camera.view(surface.clientWidth/Math.max(1,surface.clientHeight)),s,wind,time,cloudDistance})
        // Check in the draw task, before the browser discards the back buffer.
        if(!checking && now>=nextCheck){
          checking=true
          nextCheck=now+4000
          Promise.resolve(renderer.hasColor()).then(checked,recover)
        }
      }catch{
        recover()
        return
      }
      frame=requestAnimationFrame(draw)
    }
    try{
      renderer=await (light?createLight(canvas):createScene(canvas))
      if(closed){renderer.close();return}
      if(light)canvas.addEventListener('webglcontextlost',recover,{once:true})
      frame=requestAnimationFrame(draw)
    }catch{
      recover()
    }
  }
}
