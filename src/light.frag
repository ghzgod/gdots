#version 300 es
precision highp float;
precision highp int;
in vec3 P;
in vec2 atlas;
flat in vec4 paint;
out vec4 color;
uniform bool sky;
uniform vec3 eye,light,weather;
uniform float time,wind;
uniform sampler2D lawn,brick,roof,stone,trees,mask,paths;
float hash(vec2 p){return fract(sin(dot(p,vec2(13.7,41.3)))*1592.3);}
void main(){
  vec3 d=normalize(P-eye);
  float day=smoothstep(-.1,.22,light.z);
  float clouds=weather.x,haze=weather.y,rain=weather.z;
  vec3 fog=mix(vec3(.77,.86,.95),vec3(.66,.69,.72),clouds);
  vec3 col;
  float dist=length(P-eye);
  if(sky){
    if(d.z<-.001){
      vec2 g=eye.xy-eye.z*d.xy/d.z;
      dist=length(g-eye.xy);
      vec3 land=texture(lawn,g*.25).rgb*vec3(.87,1.16,.97);
      vec3 paving=texture(stone,g*.26).rgb;
      vec3 path=texture(paths,clamp((g+64.)/128.,0.,1.)).rgb;
      col=mix(land,paving*mix(1.,.45,path.g),path.r);
      col*=1.-path.b*.42;
      if(abs(g.y+43.)<4.2)col=paving*.65;
      col=mix(col,fog,smoothstep(120.,240.,dist));
    }else{
      dist=0.;
      col=mix(fog,vec3(.2,.47,.76),sqrt(max(0.,d.z)));
      vec2 drift=d.xy/(max(0.,d.z)+.1)*.03+vec2(time*.0004*(wind+1.),0.);
      float density=texture(lawn,drift).g;
      col=mix(col,vec3(.9),smoothstep(.72,.98,density*.5+clouds)*.86);
      col+=vec3(1.,.87,.61)*pow(max(0.,dot(d,light)),450.)*(1.-clouds);
      col+=vec3(.45,.46,.5)*pow(max(0.,dot(d,-light)),1600.)*(1.-day);
    }
  }else{
    vec3 n=normalize(cross(dFdx(P),dFdy(P)));
    if(dot(n,d)>0.)n=-n;
    float k=paint.a;
    vec2 uv=vec2(abs(n.x)>.7?P.y:P.x,-P.z);
    col=paint.rgb;
    if(k>=30.){
      if(texture(mask,atlas).b<.48)discard;
      col=texture(trees,atlas).rgb*.94;
    }else{
      if(k==6.||k==16.)col=texture(brick,uv/vec2(1.73,1.15)).rgb*vec3(1.32,1.1,1.);
      if(k==7.)col=texture(roof,vec2((abs(n.x)>abs(n.y)?P.y:P.x)*.21,-P.z*1.35)).rgb*.65;
      if(k==23.)col=texture(stone,(abs(n.z)>.7?P.xy:uv)*.26).rgb;
      if(k==8.||k==12.||k==13.||k==15.)col=mix(col,fog,.12+.24*max(0.,reflect(d,n).z));
      col*=.6+.12*n.z+.46*max(0.,dot(n,light))*(1.-clouds*.65);
    }
  }
  col=mix(col,fog,clamp(dist*(.0009+haze*.004+rain*.005),0.,1.));
  col*=mix(vec3(.17,.23,.38),vec3(1.),day)*(1.-rain*.19);
  if(rain>.0){
    vec2 p=gl_FragCoord.xy;
    p.x+=p.y*wind*.035;
    p.y+=time*760.;
    float streak=step(1.-rain*.13,hash(floor(p/vec2(4.,35.))))*step(mod(p.x,4.),1.)*step(mod(p.y,35.),14.);
    col+=.24*streak;
  }
  color=vec4(col,1.);
}
