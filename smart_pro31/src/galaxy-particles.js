import { INFALL } from './galaxy-score.js';

// 固定底片种子：缩放只改变投影，不会把银河重新随机一遍。
export function particleSeeds(mobile) {
  let state = 0xc13fa9a9;
  const rand = () => { state = (Math.imul(1664525,state)+1013904223)>>>0; return state/4294967296; };
  const data = [];
  const add = (x,y,z,kind,seed,size,lum,lag=0) => data.push(x,y,z,kind,seed,size,lum,lag);
  const gaussian = () => (rand()+rand()+rand()+rand()-2)*1.7;
  // 0：远星。暗背景上保留足够多空隙，不把银河做成一团均匀亮雾。
  for (let i=0,n=mobile?2800:5600;i<n;i++) add((rand()*2-1)*1.09,(rand()*2-1)*1.09,(rand()-.5)*.85,0,rand(),.55+Math.pow(rand(),4)*1.9,.15+Math.pow(rand(),2)*.64);
  // 1：两条主旋臂与支流。细束之间留缝，后续由多频尘带切断局部亮度。
  for (let i=0,n=mobile?32000:66000;i<n;i++) {
    const s=rand(), r=.012+1.12*Math.pow(rand(),.74), arm=i%2*Math.PI;
    const lane=(Math.floor(rand()*9)-4)*.023;
    const angle=arm+lane+gaussian()*(.035+.078*r)+(s<.19 ? gaussian()*.55 : 0);
    const thick=gaussian()*(.012+.031*r)*(s<.15?2.8:1);
    const mag=.17+.70*Math.pow(rand(),1.45);
    const size=.95+1.9*Math.pow(rand(),1.8);
    add(r,angle,thick,1,s,size,mag);
    if (i%14===0) for(let k=1;k<=3;k++) add(r,angle,thick,1,s,size*(1-.13*k),mag*(1-k*.19),k*.0032);
  }
  // 2：偏暖的核球。中心密、边缘柔，仍有颗粒而不是一个白色实心圆。
  for(let i=0,n=mobile?5200:9000;i<n;i++) add(gaussian(),gaussian(),gaussian(),2,rand(),.75+rand()*1.25,.24+rand()*.62);
  // 3：沿旋臂分布的粉紫星团，每团位置、尺度和疏密不同。
  for(let k=0;k<34;k++) {
    const r=.26+.83*rand(), a=k%2*Math.PI+(rand()-.5)*.20, spread=.004+.019*rand();
    for(let j=0,n=mobile?62:118;j<n;j++) add(r+gaussian()*spread,a+gaussian()*spread*2,gaussian()*spread,3,rand(),.85+rand()*1.55,.25+rand()*.55);
  }
  // 4：盘外稀薄蓝紫星晕；5：少量带十字星芒的亮星。
  for(let j=0;j<(mobile?2500:4700);j++) add(gaussian()*.67,gaussian()*.43,gaussian()*.43,4,rand(),.65+rand()*1.0,.12+.34*rand());
  for(let j=0;j<(mobile?90:160);j++)add((rand()*2-1)*1.06,(rand()*2-1)*1.06,.1+rand()*.3,5,rand(),2.6+rand()*2.4,.34+.52*rand());
  // 6：流星丝束，沿用既有照片窗口。
  for(let j=0;j<460;j++)add(rand(),gaussian(),gaussian(),6,rand(),.85+rand()*1.1,.3+.65*rand());
  return new Float32Array(data);
}

export const vertex = `precision highp float;
attribute vec4 aData, aStyle;
uniform vec2 uView,uCenter,uPointer,uMeteor;
uniform vec4 uRipples[4];
uniform float uScale,uDpr,uTime,uP,uActive,uOpen,uFade;
varying vec3 vColor; varying float vAlpha; varying float vSpark;
const float PI=3.14159265;
vec2 turn(vec2 v,float a){return vec2(cos(a)*v.x-sin(a)*v.y,sin(a)*v.x+cos(a)*v.y);}
vec3 disk(float r,float a,float height){
  float ripple=.038*sin(7.*r+1.8*a)*r;
  float y=r*sin(a),x=r*cos(a),z=height+ripple;
  vec2 xy=turn(vec2(x,.43*y-.90*z),.345+uPointer.x*.018);
  return vec3(uCenter+xy*uScale,.90*y*uScale+.43*z*uScale);
}
float winding(float r){return .46+4.4*log(1.+2.25*r)+uTime*.014;}
void main(){
  float kind=aData.w,s=aStyle.x,size=aStyle.y,lum=aStyle.z,lag=aStyle.w;
  float p=uP,t=uTime,radius=aData.x;
  vec3 pos=vec3(0.),col=vec3(.61,.69,.86);float alpha=1.;vSpark=0.;
  if(kind<.5){
    pos=vec3(aData.xy*uView,aData.z);pos.xy+=uPointer*.009*pos.z;
    col=mix(vec3(.43,.53,.75),vec3(1.,.84,.56),s*s*s);
    alpha=lum*(.50+.20*sin(t*.61+193.*s));
  }else if(kind<1.5){
    float onset=mix(${INFALL[1]},${INFALL[0]},clamp(radius,0.,1.))+s*.018;
    float curl=smoothstep(onset,onset+${INFALL[2]},p-lag)*uActive;
    float loosen=sin(PI*curl),form=mix(1.,smoothstep(.025,.29,p),uActive);
    float r=radius*mix(1.52,1.,form)*(1.-.87*curl)+loosen*.072*sin(211.*s);
    float a=aData.y+winding(r)-curl*2.45+loosen*.11*cos(s*473.);
    pos=disk(r,a,aData.z+(s-.5)*loosen*.14);
    float inner=1.-smoothstep(.15,.83,r);
    vec3 outer=mix(vec3(.43,.43,.72),vec3(.63,.65,.85),s);
    col=mix(outer,vec3(1.,.69,.35),inner);
    col=mix(col,vec3(1.,.88,.68),s*s*.28);
    alpha=lum*(.60+.48*inner+.25*uOpen)*(.48+.52*form)*(1.-.60*curl)*uFade;
    float clouds=sin(4.3*a-11.*r)+.48*sin(9.*a+19.*r)+.23*sin(19.*a-12.*r);
    float dust=smoothstep(-.8,.1,sin(a))*exp(-18.*abs(clouds-.32))*smoothstep(.24,.55,r);
    alpha*=exp(-2.8*dust*(1.-smoothstep(.005,.065,aData.z)));
    if(lag>0.)alpha*=loosen*uActive;
  }else if(kind<2.5){
    float r=pow(s,1.55)*.15+.002;
    pos=vec3(uCenter,0.)+vec3(turn(aData.xy*vec2(1.,.66),.345),aData.z)*r*uScale;
    col=mix(vec3(1.,.53,.20),vec3(1.,.96,.79),1.-s);
    alpha=lum*(.32+.47*uOpen)*uFade;
  }else if(kind<3.5){
    pos=disk(radius,aData.y+winding(radius),aData.z);
    col=mix(vec3(.77,.25,.48),vec3(.94,.58,.73),s);
    if(s>.70)col=mix(col,vec3(.62,.57,.88),.55);
    alpha=lum*(.48+.12*sin(t*.43+s*27.))*(1.-.76*smoothstep(.52,.77,p))*uFade;
  }else if(kind<4.5){
    pos=vec3(uCenter,0.)+aData.xyz*uScale;
    col=mix(vec3(.34,.36,.66),vec3(.67,.61,.79),s);
    alpha=lum*(.43+.10*sin(uTime*.51+s*33.))*uFade;
  }else if(kind<5.5){
    pos=vec3(aData.xy*uView,aData.z);
    col=mix(vec3(.70,.79,1.),vec3(1.,.88,.62),s*s);
    alpha=lum*(.62+.22*sin(t*.37+s*41.));vSpark=1.;
  }else{
    float age=uMeteor.x-aData.x*.22,path=uMeteor.y;
    float v=clamp(age,0.,1.);
    vec2 start=mix(vec2(.92,.77),vec2(.20,.06),step(1.,path));
    vec2 end=mix(vec2(-.05,.04),vec2(-.82,-.55),step(1.,path));
    if(path<0.){start=vec2(.72+.15*sin(floor(t*.067)),.83);end=vec2(-.34,.16);}
    pos=vec3(mix(start,end,v)*uView+vec2(aData.y,aData.z)*(.001+.002*aData.x),.13);
    col=mix(vec3(.67,.69,1.),vec3(1.,.89,.65),1.-aData.x);
    alpha=lum*(1.-aData.x)*smoothstep(0.,.07,age)*(1.-smoothstep(.84,1.,age));
  }
  // 开场只留下淡淡银河轮廓；信件开始消散后，盘体才逐渐亮起。
  if(kind>.5&&kind<4.5){
    float reveal=max(uActive*smoothstep(.10,.33,p),uOpen*.7);
    alpha*=mix(.17,1.,reveal);
  }
  // 只扰动指针附近的一小片星粒；轨迹点强度由 CPU 衰减，停止移动即归位。
  for(int i=0;i<4;i++){
    vec2 delta=pos.xy-uRipples[i].xy;
    float d=length(delta),force=uRipples[i].z,age=uRipples[i].w;
    float near=exp(-d*d*24.)*force;
    float wave=sin(d*43.-age*5.2)*exp(-d*d*15.)*force;
    pos.xy+=delta/max(d,.001)*(near*.067+wave*.018);
    alpha+=max(wave,0.)*.045;
  }
  vec2 xy=pos.xy/(1.-clamp(pos.z*.085,-.18,.18));
  gl_Position=vec4(xy/uView,0.,1.);
  alpha*=uFade*uFade;
  if(alpha<.003)gl_Position.x=4.;
  gl_PointSize=clamp(size*uDpr,1.,10.*uDpr)*mix(.62,1.,uFade);
  vColor=col;vAlpha=clamp(alpha,0.,1.);
}`;
export const fragment=`precision mediump float;
varying vec3 vColor;varying float vAlpha;varying float vSpark;
void main(){
  vec2 q=gl_PointCoord*2.-1.;float d=dot(q,q);if(d>1.)discard;
  float core=exp(-d*1.8)*(1.-smoothstep(.69,1.,d));
  float rays=(exp(-abs(q.x)*18.)+exp(-abs(q.y)*18.))*exp(-d*2.2)*.32;
  float shape=mix(core,max(core,rays),vSpark);
  gl_FragColor=vec4(vColor,vAlpha*shape);
}`;
