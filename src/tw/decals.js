// The yard's flat ground features: road, gravel drive, concrete drive and paths, patio. They are
// painted into the terrain albedo (Terrain.js, `terDecal`) from the same shapes as these distance
// functions, so the grass is cleared exactly where they lie.
//
// App coordinates: X east, Y north, doorway origin, meters. World (y up) coordinates are x = X, z = -Y.
import {walkDist,walkStart,WALK_W,DOOR_X,WALK_HALF} from '../yard_geo.js'
const {hypot,abs,max,min}=Math
const box=(X,Y,x0,x1,y0,y1)=>max(x0-X,X-x1,y0-Y,Y-y1)
const ring=(X,Y,cx,cy,R,w)=>abs(hypot(X-cx,Y-cy)-R)-w

export const ROAD_Y=-43
// The aerial puts the drive at about twice the width of the walk. Both arcs
// are tangent to the same straight strip. Aerial.js uses these same bounds.
export const drive={west:5.75,east:13.55,y:-16.6,half:2.95,road:-37.7,turn:-7}
const {west,east,y,half,road,turn}=drive
export const slabs=[
 [west,east,y-half,y+half],
 [east+turn-y-half,east+turn-y+half,turn,7.64],
 [16.9,east+turn-y+half,-3.08,7.64],
 [DOOR_X-WALK_HALF,DOOR_X+WALK_HALF,-16.5,.62],
 [-12.47,17.6,19.59,21.35],
 [16.25,17.6,18.1,19.61],
 [16.4,17.55,16.78,18.1]
]
export function concrete(X,Y){
 let d=min(max(ring(X,Y,west,road,y-road,half),X-west,-39.5-Y),
           max(ring(X,Y,east,turn,turn-y,half),east-X,Y-turn))
 for(const b of slabs)d=min(d,box(X,Y,b[0],b[1],b[2],b[3]))
 if(X<17.5||X>26.5||Y<18||Y>34)return d
 const [x,y0]=walkStart
 if(X>=x)return min(d,walkDist(X,Y))
 // Ease both edges from the broad pad to the narrow walk with a
 // horizontal tangent at either end. No circular path cap inside the slab.
 const t=max(0,(X-17.6)/(x-17.6)),k=t*t*(3-2*t)
 return min(d,max(17.5-X,18.1+k*(y0-WALK_W/2-18.1)-Y,Y-21.35-k*(y0+WALK_W/2-21.35)))
}
// Black asphalt starts north of the garage apron: the pale concrete in front of both doors runs east to the dirt edge and the
// seam lines up with the north face of the wide brick return, y 7.64; the walk round the bed stays concrete.
// The front loop is pale jointed concrete. Same shape as Aerial.js decDriveAsphalt.
export const driveAsphalt=(X,Y)=>max(box(X,Y,16.9,26.5,7.64,9.3),17.55-.014*(Y-10.7)**2+1.49-X)
export const patio=(X,Y)=>box(X,Y,17.15,30.7,7.72,18.6)
// dark asphalt apron under the solar carport; the
// patio's dark half runs to x 30.7, this box carries it to the carport's far edge. Same shape as Aerial.js decAsphalt.
export const carportAsphalt=(X,Y)=>box(X,Y,30,34.4,8.4,18)
export const gravel=(X,Y)=>min(abs(Y-ROAD_Y)-4.2+(X>-332&&X<234.2?0:100),box(X,Y,26,37,-43,11))
// signed distance (negative inside) to the nearest flat feature, world coordinates
export function decalDistance(x,z){
 const X=x,Y=-z
 return min(gravel(X,Y),concrete(X,Y),patio(X,Y),carportAsphalt(X,Y))
}
