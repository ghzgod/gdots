// Pointer IDs are independent so one thumb can steer while the other looks.
export function controls(camera, surface, stick, lift, toggle, reset, tap) {
  const keys=new Set(), fingers=new Map(), vertical=new Map()
  const allowed=new Set('w a s d q e arrowleft arrowright arrowup arrowdown shift control c space'.split(' '))
  let owner=null, right=0, forward=0, tapStart=null
  const setStick=(x,y)=>{
    const radius=stick.clientWidth*.32
    const magnitude=Math.hypot(x,y)
    const scale=Math.max(radius,magnitude)
    // The touch stick is hidden on desktop, including during input resets.
    const dead=radius===0 || magnitude<radius*.09
    right=dead?0:x/scale
    forward=dead?0:-y/scale
    stick.firstElementChild.style.transform='translate('+right*radius+'px,'+-forward*radius+'px)'
  }
  function halt(){
    keys.clear()
    fingers.clear()
    tapStart=null
    vertical.clear()
    owner=null
    setStick(0,0)
  }
  const down=k=>Number(keys.has(k))
  function read(){
    return {
      forward:forward+down('w')-down('s'),right:right+down('d')-down('a'),
      rise:Math.sign(down('space')-Number(keys.has('control')||keys.has('c'))+[...vertical.values()].reduce((a,b)=>a+b,0)),
      turn:Number(keys.has('e')||keys.has('arrowright'))-Number(keys.has('q')||keys.has('arrowleft')),
      tilt:down('arrowup')-down('arrowdown'), fast:keys.has('shift')
    }
  }
  const key=e=>e.code==='Space'?'space':e.key.toLowerCase()
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey&&key(e)!=='control'||document.querySelector('dialog[open]'))return
    const k=key(e)
    if(k==='space'&&e.target.closest('button'))return
    if(e.target.closest('input,select,textarea'))return
    if(k==='f'||k==='r'){
      if(!e.repeat)(k==='f'?toggle:reset)()
      return
    }
    if(!allowed.has(k))return
    e.preventDefault()
    keys.add(k)
  })
  window.addEventListener('keyup',e=>keys.delete(key(e)))
  window.addEventListener('blur',halt)
  window.addEventListener('resize',halt)
  document.addEventListener('visibilitychange',halt)
  function bind(el,begin,move,end){
    el.addEventListener('contextmenu',e=>e.preventDefault())
    el.addEventListener('pointerdown',e=>{
      if(e.button!==0||begin(e)===false)return
      el.setPointerCapture(e.pointerId)
      surface.focus({preventScroll:true})
      e.preventDefault()
    })
    el.addEventListener('pointermove',move)
    for(const event of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(event,end)
  }
  const position=e=>[e.clientX,e.clientY]
  const nearStart=e=>Math.hypot(e.clientX-tapStart.clientX,e.clientY-tapStart.clientY)<=8
  const distance=()=>{
    const [a,b]=fingers.values()
    return Math.max(10,Math.hypot(a[0]-b[0],a[1]-b[1]))
  }
  bind(surface,e=>{
    tapStart=fingers.size===0?e:null
    if(fingers.size>=2)return false
    fingers.set(e.pointerId,position(e))
  },e=>{
    const old=fingers.get(e.pointerId)
    if(!old)return
    if(tapStart && !nearStart(e))tapStart=null
    const before=fingers.size===2?distance():0
    fingers.set(e.pointerId,position(e))
    if(before)camera.magnify(distance()/before)
    else {
      // In Free look the mouse steers the camera. Walking and touch drag the scene.
      const steer=camera.free && e.pointerType==='mouse'
      const speed=(steer ? .0025 : -2.3/Math.max(320,Math.min(surface.clientHeight,surface.clientWidth)))/camera.zoom
      camera.look((e.clientX-old[0])*speed,(old[1]-e.clientY)*speed)
    }
  },e=>{
    if(!fingers.delete(e.pointerId))return
    if(tapStart && e.type==='pointerup' && nearStart(e) && e.timeStamp-tapStart.timeStamp<500)tap?.()
    tapStart=null
  })
  surface.addEventListener('wheel',e=>{
    e.preventDefault()
    camera.magnify(Math.exp(-Math.sign(e.deltaY)*.1))
  },{passive:false})
  function drag(e){
    if(owner!==e.pointerId)return
    const b=stick.getBoundingClientRect()
    setStick(e.clientX-b.left-b.width/2,e.clientY-b.top-b.height/2)
  }
  bind(stick,e=>{
    if(owner!==null)return false
    owner=e.pointerId
    drag(e)
  },drag,e=>{
    if(owner===e.pointerId){owner=null;setStick(0,0)}
  })
  for(const button of lift.querySelectorAll('button')){
    const dir=Number(button.dataset.rise)
    bind(button,e=>vertical.set(e.pointerId,dir),()=>{},e=>vertical.delete(e.pointerId))
    button.addEventListener('click',e=>{
      if(e.detail===0)camera.update(.1,{rise:dir})
    })
  }
  return {read,halt}
}
