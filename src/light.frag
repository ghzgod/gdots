#version 300 es
precision highp float;
precision highp int;
in vec3 P;
in vec2 atlas;
flat in vec4 paint;
out vec4 color;
uniform bool sky;
uniform vec3 eye,light,weather;
uniform float time,wind,cloudDistance;
uniform mat4 lightVP;
uniform highp sampler2DShadow shadows;
uniform sampler2D lawn,brick,roof,stone,trees,mask,paths;
float hash(vec2 p){return fract(sin(dot(p,vec2(13.7,41.3)))*1592.3);}
float sunlight(vec3 world){
  vec4 clip=lightVP*vec4(world,1.);
  if(light.z<=0. || clip.w==0.)return 1.;
  vec3 uv=clip.xyz*.5+.5;
  float edge=max(abs(clip.x),abs(clip.y));
  if(edge>=1.)return 1.;
  uv.z-=.00008;
  vec2 stepUV=.65/vec2(textureSize(shadows,0));
  float shade=texture(shadows,uv+vec3(stepUV,0.))+texture(shadows,uv-vec3(stepUV,0.))
             +texture(shadows,uv+vec3(stepUV.x,-stepUV.y,0.))+texture(shadows,uv-vec3(stepUV.x,-stepUV.y,0.));
  return mix(shade*.25,1.,smoothstep(.83,1.,edge));
}
float noise2d(vec2 p){
  vec2 cell=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),
             mix(hash(cell+vec2(0,1)),hash(cell+vec2(1)),f.x),f.y);
}
float cloudShape(vec2 p){
  mat2 turn=mat2(1.6,1.2,-1.2,1.6);
  float n=0.,weight=.51;
  for(int i=0;i<6;i++){
    n+=weight*noise2d(p);
    p=turn*p+vec2(7.1,13.3);
    weight*=.5;
  }
  return n;
}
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
      vec3 land=texture(lawn,g*.38).rgb*vec3(.87,1.18,.86);
      land*=.83+.34*texture(lawn,g*.061).g;
      vec3 paving=texture(stone,g*.26).rgb*1.24;
      vec3 path=texture(paths,clamp((g+64.)/128.,0.,1.)).rgb;
      col=mix(land,paving*mix(1.,.45,path.g),path.r);
      col*=1.-path.b*.42;
      if(abs(g.y+43.)<4.2)col=paving*.65;
      col*=mix(.61,1.08,sunlight(vec3(g,0.)))*(1.-.22*clouds);
      col=mix(col,fog,smoothstep(120.,240.,dist));
    }else{
      dist=0.;
      col=mix(fog,vec3(.16,.44,.76),sqrt(max(0.,d.z)));
      // Project onto a cloud layer and advect all scales by the same distance.
      if(clouds>.02 && d.z>0.){
        vec2 p=(eye.xy+d.xy*(1250.-eye.z)/(d.z+.12)-vec2(cloudDistance,0.))/480.;
        float n=cloudShape(p);
        float threshold=mix(.79,.18,clouds);
        float density=smoothstep(threshold-.08,threshold+.09,n);
        float rim=clamp(.5+3.*(n-cloudShape(p+light.xy*.12)),0.,1.);
        vec3 vapor=mix(vec3(.62,.68,.76),vec3(1.,.98,.94),rim);
        vapor*=1.-.25*rain-.18*smoothstep(.75,1.,clouds);
        col=mix(col,vapor,density*smoothstep(0.,.12,d.z));
      }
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
      col*=.57+.14*n.z+.59*max(0.,dot(n,light))*(1.-clouds*.7)*sunlight(P);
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
