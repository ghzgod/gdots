import {createWeather,isDaytime} from './weather.js'

export const clock = hour => {
  const minutes=Math.round(hour*60)
  return (Math.floor(minutes/60)%12||12)+':'+String(minutes%60).padStart(2,'0')+(minutes<720?' AM':' PM')
}
const fields=[
  ['hour','Time of day',0,23.75,.25,clock],
  ['day','Day of year',1,366,1,v=>String(v)],
  ['cloud','Clouds',0,100,1],
  ['haze','Haze',0,100,1],
  ['rain','Rain',0,100,1],
  ['wind','Wind',0,15,.1,v=>v.toFixed(1)+' m/s'],
  ['gust','Gusts',0,80,1]
]
const statusText={
  live:'Live weather',loading:'Checking weather…',
  manual:'Custom conditions',offline:'Forecast unavailable. Using regional time.'
}

export function conditions(panel, daylight, reading) {
  const rows=fields.map(([key,label,min,max,step,format=v=>v+'%'])=>{
    const row=document.createElement('label')
    row.append(label)
    const range=document.createElement('input')
    const value=document.createElement('output')
    Object.assign(range,{type:'range',min,max,step,id:key})
    value.htmlFor.add(key)
    range.setAttribute('aria-label',label)
    row.append(range,value)
    panel.querySelector('fieldset').append(row)
    range.oninput=()=>weather.set(key,range.valueAsNumber)
    return {range,value,key,format}
  })
  const weather=createWeather(sync)
  const day=panel.querySelector('[data-day]')
  const live=panel.querySelector('[data-live]')
  function sync(){
    const {s,status}=weather
    const focused=document.activeElement
    daylight.hidden=isDaytime(s)
    day.hidden=daylight.hidden
    panel.querySelector('[data-status]').textContent=statusText[status]
    live.disabled=status==='loading'||status==='live'
    if((focused===day && day.hidden)||(focused===live && live.disabled))panel.querySelector('#hour').focus()
    if(focused===daylight && daylight.hidden)document.getElementById('surface').focus()
    reading.textContent=clock(s.hour)
    for(const {range,value,key,format} of rows){
      range.value=s[key]
      value.textContent=format(s[key])
      range.setAttribute('aria-valuetext',value.textContent)
    }
  }
  live.onclick=()=>weather.resume()
  day.onclick=()=>weather.makeDay()
  daylight.onclick=()=>weather.makeDay()
  sync()
  weather.start()
  window.addEventListener('pagehide',()=>weather.stop())
  window.addEventListener('pageshow',e=>{if(e.persisted)weather.start()})
  return weather.s
}
