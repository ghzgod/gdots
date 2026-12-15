import '@fontsource/barlow-condensed/latin-600.css'
import {House,DoorOpen,CarFront,Warehouse,PanelsTopLeft,Fence,TreeDeciduous,Trees,Sprout,Route,Sun,Moon,CloudSun,CircleHelp,ChevronLeft,ChevronRight,ArrowUp,ArrowDown,X,Eye,EyeOff,Footprints,RotateCcw,Mountain,View} from 'lucide'
import {Camera,stops} from './camera.js'
import {controls} from './input.js'
import {conditions} from './conditions.js'
import {viewer} from './viewer.js'

const byId=id=>document.getElementById(id)
const icons={House,DoorOpen,CarFront,Warehouse,PanelsTopLeft,Fence,TreeDeciduous,Trees,Sprout,Route,Sun,Moon,CloudSun,CircleHelp,ChevronLeft,ChevronRight,ArrowUp,ArrowDown,X,Eye,EyeOff,Footprints,RotateCcw,Mountain,View}
function icon(name) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('aria-hidden','true')
  for(const [tag,props] of icons[name]){
    const child=document.createElementNS(svg.namespaceURI,tag)
    for(const [key,value] of Object.entries(props))child.setAttribute(key,value)
    svg.append(child)
  }
  return svg
}
for(const el of document.querySelectorAll('[data-icon]'))el.replaceWith(icon(el.dataset.icon))
const root=document.documentElement
function theme(value) {
  root.dataset.theme=value
  const dark=value==='dark'
  byId('theme').replaceChildren(icon(dark?'Sun':'Moon'),dark?'Use light controls':'Use dark controls')
  document.querySelector('meta[name="theme-color"]').content=dark?'#1b2839':'#fafaf8'
}
let preference
try { preference=localStorage.getItem('gdots.theme') } catch {}
theme(preference==='light'||preference==='dark'?preference:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')
byId('theme').onclick=()=>{
  theme(root.dataset.theme==='dark'?'light':'dark')
  try { localStorage.setItem('gdots.theme',root.dataset.theme) } catch {}
}

const camera=new Camera()
const surface=byId('surface'),strip=byId('stops'),mode=byId('mode')
const tourLabel=surface.getAttribute('aria-label')
const input=controls(camera,surface,byId('stick'),byId('lift'),toggle,()=>visit(camera.index),showUI)
const weather=conditions(byId('conditions'),byId('daylight'),byId('clock'))
const touch=matchMedia('(any-pointer: coarse)')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const symbols=['House','DoorOpen','CarFront','Warehouse','PanelsTopLeft','Route','Fence','Sprout','Trees','TreeDeciduous','Mountain','View','Route']
let timer
const hideUI=byId('hide-ui')
function showUI(){
  if(!document.body.classList.contains('ui-hidden'))return
  document.body.classList.remove('ui-hidden')
  surface.setAttribute('role','region')
  syncCamera()
  strip.children[camera.index].scrollIntoView({block:'nearest',inline:'center',behavior:'instant'})
  hideUI.focus({preventScroll:true})
}
hideUI.onclick=()=>{
  input.halt()
  byId('hint').hidden=true
  document.body.classList.add('ui-hidden')
  surface.setAttribute('role','button')
  syncCamera()
  surface.focus({preventScroll:true})
}
surface.addEventListener('keydown',e=>{
  if(document.body.classList.contains('ui-hidden') && ['Escape','Enter',' '].includes(e.key)){
    e.preventDefault()
    e.stopPropagation()
    showUI()
  }
})
surface.addEventListener('click',e=>{if(e.detail===0)showUI()})
function hint(text) {
  if(document.body.classList.contains('ui-hidden'))return
  const el=byId('hint')
  el.textContent=text
  el.hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>el.hidden=true,4200)
}
function syncCamera() {
  const label=document.body.classList.contains('ui-hidden')?'Tap to show controls.':tourLabel
  surface.setAttribute('aria-label',stops[camera.index][0]+'. '+label)
  mode.replaceChildren(icon(camera.free?'Footprints':'Eye'),camera.free?'Walk':'Free look')
  mode.title=camera.free?'Return to ground level (F)':'Fly freely (F)'
  byId('lift').hidden=!camera.free
  surface.dataset.mode=camera.free?'free':'walk'
}
function toggle(){
  input.halt()
  camera.toggle()
  syncCamera()
  surface.focus({preventScroll:true})
  hint(camera.free?(touch.matches?'Hold the arrows to rise or descend':'Space to rise · C to descend'):'Walking')
}
function visit(index,event){
  input.halt()
  camera.visit((index+stops.length)%stops.length)
  syncCamera()
  for(const button of strip.children)button.removeAttribute('aria-current')
  const active=strip.children[camera.index]
  active.setAttribute('aria-current','location')
  active.scrollIntoView({block:'nearest',inline:'center',behavior:reduced.matches?'instant':'smooth'})
  byId('hint').hidden=true
  if(event?.detail!==0)surface.focus({preventScroll:true})
}
stops.forEach(([title],index)=>{
  const button=document.createElement('button')
  button.append(icon(symbols[index]),title)
  button.onclick=e=>visit(index,e)
  strip.append(button)
})
strip.firstElementChild.setAttribute('aria-current','location')
strip.onwheel=e=>{
  if(Math.abs(e.deltaX)>=Math.abs(e.deltaY))return
  e.preventDefault()
  strip.scrollLeft+=e.deltaY
}
byId('prev').onclick=e=>visit(camera.index-1,e)
byId('next').onclick=e=>visit(camera.index+1,e)
byId('mode').onclick=toggle
syncCamera()

for(const [trigger,id] of [['help','guide'],['weather','conditions']]){
  const modal=byId(id)
  byId(trigger).onclick=()=>{
    input.halt()
    modal.showModal()
  }
  modal.querySelector('[data-close]').onclick=()=>modal.close()
  modal.onclick=e=>{
    if(e.target!==modal)return
    const b=modal.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close()
  }
  modal.onclose=()=>byId(trigger).focus({preventScroll:true})
}

const message=byId('message'),retry=byId('retry')
retry.onclick=()=>location.reload()
viewer(surface,camera,input,weather,state=>{
  hideUI.disabled=state!=='ready'
  if(state!=='ready')showUI()
  const busy=state==='loading'
  surface.setAttribute('aria-busy',String(busy))
  message.hidden=state==='ready'
  message.toggleAttribute('data-loading',busy)
  retry.hidden=state!=='error'
  if(state==='ready'){
    if(!document.querySelector('dialog[open]'))hint(touch.matches?'Stick to move · Drag to look · Pinch to zoom':'W A S D to walk · Drag to look · Scroll to zoom')
  }else{
    byId('hint').hidden=true
    message.firstElementChild.textContent=busy?'Loading…':'The house couldn’t be displayed. Check your connection and browser graphics settings.'
  }
})
