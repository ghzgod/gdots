// Match the two corners of each short eave to the same end of the ridge.
export function hipShape(w,d,h){
 const u=w/2,v=d/2,s=Math.max(0,u-v),t=Math.max(0,v-u)
 const corners=[[-u,-v,0],[u,-v,0],[u,v,0],[-u,v,0]]
 const a=[-s,-t,h],b=w===d?a:[s,t,h]
 const peaks=w>=d?[a,b,b,a]:[a,a,b,b]
 const p=[],edges=[]
 for(let i=0;i<4;i++){
  const j=(i+1)%4
  p.push(...corners[i],...corners[j],...peaks[j])
  if(peaks[i]!==peaks[j])p.push(...corners[i],...peaks[j],...peaks[i])
  edges.push([corners[i],peaks[i]])
 }
 if(a!==b)edges.push([a,b])
 return {p,edges}
}

// The roof is a network of shared points. Each face runs around one patch,
// with the same valley endpoints on both adjoining slopes. Only perimeter
// edges receive fascia. Coordinates are in the yard frame, in meters.
export function houseRoof(){
 const triangles=[],eaves=[],caps=[],valleys=[]
 const face=(a,...ring)=>{
  for(let i=1;i<ring.length;i++){
   const b=ring[i-1],c=ring[i]
   const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
   if(Math.abs(area)>1e-8)triangles.push(area>0?[a,b,c]:[a,c,b])
  }
 }
 const path=(list,...points)=>{
  for(let i=1;i<points.length;i++)list.push([points[i-1],points[i]])
 }
 // South elevation. The west wing dies into the upper wall along a low
 // horizontal ridge. A valley runs from the step in the eave up to it.
 const sw=[-12.55,-.25,3.38],w0=[-7.27,-.25,3.38],w1=[-7.27,-1.05,3.38]
 const w2=[-8.8,3.82,4.21],w3=[-5.22,3.82,4.21]
 const nw=[-12.55,17.27,3.38],w4=[-8.8,13.52,4.21]
 const left=[-2.6,8.46,5.91],right=[5.65,8.46,5.91]
 const g0=[7.35,-1.05,3.38],g1=[7.35,-2.55,3.61],se=[17.75,-2.55,3.61]
 const g2=[17.75,9.6,3.61],g3=[14.86,9.6,3.42]
 const gs=[12.55,2.65,5.1],gn=[12.55,5.42,5.1]
 face(w2,sw,w0,w3)
 face(w3,w0,w1)
 face(w2,w4,nw,sw)
 face(left,w4,w2,w3)
 face(w3,w1,g0,gn,right,left)
 face(gs,gn,g0,g1)
 face(gs,g1,se)
 face(gs,se,g2,gn)
 face(gn,g2,g3)
 face(gn,g3,right)
 path(caps,sw,w2,w3)
 path(caps,w2,w4,nw)
 path(caps,left,right,gn,gs,se)
 path(caps,g1,gs)
 path(caps,g2,gn)
 path(valleys,w0,w3)
 path(valleys,g0,gn,g3)

 // East side and rear. Carry the plane over the offset window wall,
 // then turn it onto the veranda without a second gutter over the slider.
 const e0=[14.86,12.22,3.42],e1=[14.46,12.22,3.52]
 const ne=[14.46,19.69,3.46],n0=[3,19.69,3.46],n1=[3,17.98,3.25]
 // Turn the low roof into the side wall, clear of the balcony slider.
 const n2=[-1,17.98,3.25],n3=[-1,14.9,4.13]
 const recess=[-4,14.9,4.13],back=[-11.65,16.55,3.54],side=[-11.65,17.27,3.38]
 const pe=[10.49,15.72,4.55],pw=[6.97,15.72,4.55],v=[10.49,11.82,4.55]
 face(g3,e0,e1,v)
 face(v,e1,ne,pe)
 face(right,g3,v,pe,pw)
 face(pe,ne,n0,pw)
 face(pw,n0,n1)
 face(left,right,pw,n1,n3,w4)
 face(n1,n2,n3)
 face(w4,n3,recess,back,nw)
 face(back,side,nw)
 path(caps,ne,pe,pw,n0)
 path(caps,e1,v)
 path(valleys,n1,pw)
 path(eaves,sw,w0,w1,g0,g1,se,g2,g3,e0,e1,ne,n0,n1,n2,n3,recess,back,side,nw,sw)

 // The upper front and the balcony return both step in plan. The rear
 // roof runs over the open port to the same fascia as the bedroom.
 const a=[-12.55,3.03,6.2],b=[-5.16,3.03,6.2],c=[-5.16,3.96,6.2]
 const d=[-2.92,3.96,6.2],e=[-2.92,11.42,6.2],f=[-.5,11.42,6.2]
 const g=[-.5,18.15,6.2],h=[-12.55,18.15,6.2]
 const u=[-8.855,6.725,7.46],r=[-7.775,8.815,7.83],s=[-7.775,13.375,7.83]
 const t=[-3.865,14.785,7.35]
 face(a,b,u)
 face(u,b,c)
 face(u,c,d,r)
 face(r,d,e)
 face(r,e,t,s)
 face(t,e,f)
 face(t,f,g)
 face(s,t,g,h)
 face(a,u,r,s,h)
 path(eaves,a,b,c,d,e,f,g,h,a)
 path(caps,a,u,b)
 path(caps,u,r,s,h)
 path(caps,d,r)
 path(caps,s,t,f)
 path(caps,t,g)
 path(valleys,c,u)
 path(valleys,e,t)
 return {triangles,eaves,caps,valleys}
}
