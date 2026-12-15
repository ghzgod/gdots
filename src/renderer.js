import {box} from './shapes.js'
import {Matrix4,Quaternion,Vector3 as V} from './tw/engine/math/index.js'
const M=()=>new Matrix4(),Z=new V(0,0,1)
export const T=(x=0,y=0,z=0)=>M().makeTranslation(x,y,z),R=a=>M().makeRotationZ(a),S=(x,y=x,z=x)=>M().makeScale(x,y,z)
export const rx=a=>M().makeRotationX(a),ry=a=>M().makeRotationY(a)
export function align(p,q,r=1){
 const v=new V(...q).sub(new V(...p))
 return T(...p).multiply(M().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(Z,v.clone().normalize()))).multiply(S(r,r,v.length()))
}
export const block=box(1,1,1)
