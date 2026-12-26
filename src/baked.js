// The light pictures path-traced by tools/bake: how skylight, bounced sunlight and the lamps fall on every still
// surface of the house, stored as a few gray planes. A light map texel is a mix of the planes; the mix follows the sky.
import {layout,SIZE} from './atlas.js'
const {exp,hypot,max,min,PI,sin,cos}=Math

async function gray(url){
  const answer=await fetch(url)
  if(!answer.ok)throw new Error(url)
  const image=await createImageBitmap(await answer.blob(),{colorSpaceConversion:'none',premultiplyAlpha:'none'})
  const c=new OffscreenCanvas(image.width,image.height).getContext('2d',{willReadFrequently:true})
  c.drawImage(image,0,0)
  const out={width:image.width,height:image.height,data:c.getImageData(0,0,image.width,image.height).data}
  image.close()
  return out
}

// Returns null when the pictures are missing or belong to another version of the house; the live light then stands alone.
export async function loadBaked(items,root='./'){
  try{
    const info=await(await fetch(root+'bake/light.json')).json()
    const bits=Uint8Array.from(atob(info.hidden),c=>c.charCodeAt(0))
    const map=layout(items,n=>bits[n>>3]>>(n&7)&1)
    if(map.key!==info.key)throw new Error('The light pictures belong to another version of the house')
    const M=info.planes, layers=Array.from({length:M/4},()=>new Uint8Array(SIZE*SIZE*4))
    // three at a time: a phone cannot hold every unpacked picture at once
    let next=0
    const unpack=async()=>{
      while(next<M){
        const m=next++,{data}=await gray(`${root}bake/light_${m}.webp`),to=layers[m>>2]
        for(let i=0,k=m&3;i<data.length;i+=4,k+=4)to[k]=data[i]
      }
    }
    const [volume,glow]=await Promise.all([gray(root+'bake/volume.webp'),gray(root+'bake/glow.webp'),unpack(),unpack(),unpack()])
    return {map,info,M,layers,volume:unfold(volume,info.grid,4),glow:unfold(glow,info.glow,1)}
  }catch(error){
    console.warn('No light pictures:',error.message)
    return null
  }
}

// A sheet of flat slices back into a block, x then y then z. Four gray sheets stacked, or one color sheet.
function unfold(sheet,{dim:[nx,ny,nz],across},parts){
  const out=new Uint8Array(nx*ny*nz*4),down=Math.ceil(nz/across)*ny
  for(let z=0,o=0;z<nz;z++)for(let y=0;y<ny;y++)for(let x=0;x<nx;x++,o+=4){
    const at=((Math.floor(z/across)*ny+y)*sheet.width+(z%across)*nx+x)*4
    for(let k=0;k<4;k++)out[o+k]=parts===4?sheet.data[at+k*down*sheet.width*4]:sheet.data[at+k]
  }
  return out
}

// How much each baked sun position counts for the sun as it stands (z-up direction).
export function sunShares(suns,[x,y,z]){
  const l=hypot(x,y,z)||1
  let total=0
  const w=suns.map(([e,a])=>{
    const er=e*PI/180,ar=a*PI/180,d=(-sin(ar)*cos(er)*x-cos(ar)*cos(er)*y+sin(er)*z)/l
    const angle=Math.acos(min(1,max(-1,d)))
    const v=exp(-angle*angle/.1)+1e-9
    total+=v
    return v
  })
  return w.map(v=>v/total)
}

// The planes' share of bounced sunlight and lamp light, three numbers per plane (red, green, blue).
export function lightMix({info,M},sunDir,sunColor,lamp,out=new Float32Array(M*4)){
  const share=sunShares(info.suns,sunDir)
  for(let m=0;m<M;m++)for(let k=0;k<3;k++){
    let v=info.mix[m][(5+info.suns.length)*3+k]*lamp
    for(let i=0;i<share.length;i++)v+=share[i]*info.mix[m][(5+i)*3+k]*sunColor[k]
    out[m*4+k]=v
  }
  return out
}
