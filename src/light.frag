#version 300 es
precision highp float;
precision highp int;
in vec3 P;
in vec2 atlas;
flat in vec4 paint;
out vec4 color;
uniform bool sky;
in vec2 lightUV;
flat in vec3 flatN;
uniform vec3 eye,light,weather;
// key: the sun, or the moon at night; keyColor and skyColor are light over pi; dusk and night run 0 to 1
uniform vec3 key,keyColor,skyColor,mixes[PLANES];
uniform float lamp,exposure,dusk,night;
uniform highp sampler2DArray planes;
uniform highp sampler3D openSky,glow;
uniform vec3 low,size;
uniform float glowTop;
uniform float time,wind,cloudDistance;
uniform mat4 lightVP;
uniform highp sampler2DShadow shadows;
uniform sampler2D lawn,brick,roof,stone,trees,mask,paths;
float hash(vec2 p){return fract(sin(dot(p,vec2(13.7,41.3)))*1592.3);}
float sunlight(vec3 world){
  vec4 clip=lightVP*vec4(world,1.);
  if(key.z<=0. || clip.w==0.)return 1.;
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
vec3 lin(vec3 c){return pow(max(c,0.),vec3(2.2));}
// what the camera would record of the sky, before the tone curve
vec3 skyAt(vec3 d){
  float up=clamp(d.z,0.,1.);
  vec3 day=mix(lin(mix(vec3(.80,.87,.93),vec3(.66,.69,.72),weather.x)),lin(vec3(.18,.42,.74)),pow(up,.42)*(1.-weather.x*.85));
  float near=.5+.5*dot(normalize(d.xy+1e-5),normalize(light.xy+1e-5));
  vec3 low=mix(mix(vec3(.26,.19,.27),vec3(.95,.45,.20),near*near),vec3(.07,.10,.24),pow(up,.4));
  vec3 dark=mix(vec3(.016,.024,.042),vec3(.006,.010,.021),sqrt(up));
  return mix(mix(day,low*(1.-weather.x*.6),dusk),dark,night);
}
vec3 baked(vec2 uv){
  vec3 sum=vec3(0.);
  for(int i=0;i<PLANES/4;i++){
    vec4 c=texture(planes,vec3(uv,float(i)));
    c*=c;
    sum+=c.x*mixes[i*4]+c.y*mixes[i*4+1]+c.z*mixes[i*4+2]+c.w*mixes[i*4+3];
  }
  return max(sum,0.);
}
// skylight, light off the ground and lamps for everything without a light picture
vec3 around(vec3 at,vec3 n){
  vec3 q=(at+n*.12-low)/size;
  vec3 e=min(q,1.-q)*size;
  float inside=smoothstep(0.,3.,min(min(e.x,e.y),(1.-q.z)*size.z));
  float open=.56+.44*n.z;
  vec3 lit=vec3(0.);
  if(inside>0.){
    vec4 v=texture(openSky,q);
    open=mix(open,max(v.x+dot((v.yzw-.50196)*1.6,n),.02),inside);
    vec3 g=texture(glow,q).rgb;
    lit=g*g*glowTop*lamp*inside;
  }
  return skyColor*open+(keyColor*max(key.z,0.)*.55+skyColor*.7)*vec3(.13,.13,.08)*(.5-.5*n.z)+lit;
}
void main(){
  vec3 d=normalize(P-eye);
  float clouds=weather.x,haze=weather.y,rain=weather.z;
  vec3 col;
  float dist=length(P-eye);
  if(sky){
    if(d.z<-.001){
      vec2 g=eye.xy-eye.z*d.xy/d.z;
      dist=length(g-eye.xy);
      vec3 land=lin(texture(lawn,g*.38).rgb*vec3(.86,.84,.72));
      land*=.6+.8*texture(lawn,g*.061).g;
      vec3 paving=mix(vec3(.37,.335,.29),lin(texture(stone,g*.26).rgb*vec3(1.16,1.12,1.04)),.28);
      vec3 path=texture(paths,clamp((g+64.)/128.,0.,1.)).rgb;
      float soft=clamp(dist*.0012/max(.05,-d.z),.012,.3);
      path.rg=smoothstep(.5-soft,.5+soft,path.rg);
      vec3 ground=mix(land,paving*mix(1.,.2,path.g),path.r);
      if(abs(g.y+43.)<4.2)ground=paving*.4;
      vec3 at=vec3(g,0.);
      col=ground*(keyColor*max(key.z,0.)*sunlight(at)+around(at,vec3(0.,0.,1.))*(1.-path.b*.45))*exposure;
      col=mix(col,skyAt(vec3(d.xy,.02)),smoothstep(120.,260.,dist));
    }else{
      dist=0.;
      col=skyAt(d);
      // Project onto a cloud layer and advect all scales by the same distance.
      if(clouds>.02 && d.z>0.){
        vec2 p=(eye.xy+d.xy*(1250.-eye.z)/(d.z+.12)-vec2(cloudDistance,0.))/480.;
        float n=cloudShape(p);
        float threshold=mix(.79,.18,clouds);
        float density=smoothstep(threshold-.08,threshold+.09,n);
        float rim=clamp(.5+3.*(n-cloudShape(p+light.xy*.12)),0.,1.);
        vec3 vapor=mix(lin(vec3(.62,.68,.76)),vec3(1.,.96,.88),rim);
        vapor=mix(mix(vapor,vec3(.62,.30,.24)*(.35+rim),dusk),vec3(.02,.026,.045),night);
        vapor*=1.-.25*rain-.18*smoothstep(.75,1.,clouds);
        col=mix(col,vapor,density*smoothstep(0.,.12,d.z));
      }
      col+=vec3(6.,4.6,2.8)*pow(max(0.,dot(d,light)),2600.)*(1.-clouds);
      col+=vec3(.5,.4,.25)*pow(max(0.,dot(d,light)),60.)*(1.-clouds)*(1.-night);
      col+=vec3(1.3,1.35,1.5)*smoothstep(.99985,.9999,dot(d,key))*night*(1.-clouds);
      if(night>0.){
        vec2 c=vec2(atan(d.x,d.y)*95.,asin(d.z)*110.),f=fract(c)-.5;
        float r=hash(floor(c));
        col+=vec3(.8,.88,1.)*step(.93,r)*smoothstep(.10,.0,length(f))*(r-.92)*14.*night*(1.-clouds)*smoothstep(0.,.2,d.z);
      }
    }
  }else{
    bool mapped=lightUV.x>=0.;
    vec3 n=mapped?flatN:normalize(cross(dFdx(P),dFdy(P)));
    if(!mapped && dot(n,d)>0.)n=-n;
    float k=paint.a;
    vec2 uv=vec2(abs(n.x)>.7?P.y:P.x,-P.z);
    vec3 glowing=vec3(0.);
    col=lin(paint.rgb);
    if(k>=30.){
      if(texture(mask,atlas).b<.48)discard;
      col=lin(texture(trees,atlas).rgb*vec3(.92,.94,.84));
      vec3 out3=normalize(vec3(-d.xy*.6,.8));
      col*=keyColor*(.25+.75*max(0.,dot(out3,key)))*mix(.35,1.,sunlight(P))+around(P,out3);
    }else if(k==3.){
      col=col*(.12+keyColor.r);
    }else{
      if(k==6.||k==16.)col=lin(texture(brick,uv/vec2(1.73,1.15)).rgb*vec3(1.42,1.26,1.16));
      if(k==7.)col=lin(texture(roof,vec2((abs(n.x)>abs(n.y)?P.y:P.x)*.21,-P.z*1.35)).rgb*.62);
      if(k==23.)col=mix(vec3(.33,.30,.265),lin(texture(stone,(abs(n.z)>.7?P.xy:uv)*.26).rgb),.3);
      if(k==10.||k==17.)col*=vec3(1.3,1.16,.96);
      vec3 falling=mapped?baked(lightUV):around(P,n);
      col*=falling+keyColor*max(0.,dot(n,key))*sunlight(P);
      if(k==8.||k==12.||k==13.||k==15.||k==19.){
        vec3 r=reflect(d,n);
        float f=.05+.95*pow(1.-max(0.,-dot(d,n)),5.);
        col+=skyAt(vec3(r.xy,max(r.z,.03)))/exposure*f*(k==19.?.25:1.);
        float room=.8+.3*noise2d(P.xy*.35);
        if(k==12.||k==13.)glowing=vec3(1.,.60,.28)*(P.z<2.7?.30:.17)*(.35+dot(lin(paint.rgb),vec3(.4)))*room;
        if(k==19.)glowing=vec3(1.,.60,.28)*.008*(.5+room*noise2d(P.xz*1.3));
      }
      if(k==24.)glowing=vec3(1.,.62,.30)*2.4;
    }
    col=(col+glowing*lamp)*exposure;
  }
  col=mix(col,skyAt(vec3(d.xy,.02)),clamp(dist*(.0006+haze*.0025+rain*.005),0.,1.));
  col*=1.-rain*.19;
  // film curve, then the display's own
  col=clamp(col*(2.51*col+.03)/(col*(2.43*col+.59)+.14),0.,1.);
  col=pow(col,vec3(1./2.2));
  if(rain>.0){
    vec2 p=gl_FragCoord.xy;
    p.x+=p.y*wind*.035;
    p.y+=time*760.;
    float streak=step(1.-rain*.13,hash(floor(p/vec2(4.,35.))))*step(mod(p.x,4.),1.)*step(mod(p.y,35.),14.);
    col+=.24*streak*mix(1.,.3,night);
  }
  // a hair of noise keeps the night sky free of bands
  col+=(hash(gl_FragCoord.xy)-.5)/255.;
  color=vec4(col,1.);
}
