#version 300 es
layout(location=0) in vec3 point;
layout(location=1) in mat4 model;
layout(location=5) in vec4 tint;
layout(location=6) in vec2 patchUV;
layout(location=7) in vec3 face;
uniform mat4 vp, inverseVP;
uniform vec3 eye;
uniform bool sky;
uniform float time,wind;
out vec3 P;
out vec2 atlas;
flat out vec4 paint;
out vec2 lightUV;
flat out vec3 flatN;
void main(){
  paint=tint;
  atlas=vec2(0.);
  lightUV=patchUV;
  flatN=face;
  if(sky){
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
    gl_Position=vec4(p,.99999,1.);
    vec4 q=inverseVP*vec4(p,.1,1.);
    P=q.xyz/q.w;
  }else{
    if(tint.w>=30.){
      vec3 center=model[3].xyz;
      vec2 delta=eye.xy-center.xy;
      vec2 right=normalize(vec2(-delta.y,delta.x)+.00001);
      float sway=sin(time*1.4+center.x)*wind*.009*point.z;
      P=center+vec3(right*point.x*model[0].x,point.z*model[2].z);
      P.x+=sway;
      float id=tint.w-30.;
      atlas=(vec2(mod(id,4.),floor(id/4.))+vec2(point.x+.5,1.-point.z)*.98+.01)/vec2(4.,3.);
    }else P=(model*vec4(point,1.)).xyz;
    gl_Position=vp*vec4(P,1.);
  }
}
