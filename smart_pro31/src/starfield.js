import { particleSeeds, vertex, fragment } from './galaxy-particles.js';
import { pixelRatioFor, skyCue } from './galaxy-score.js';
import { PointerRipples } from './galaxy-interaction.js';

const canvas = document.getElementById('starfield');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let progress=0, active=false;
let width=1,height=1,ratio=1,raf=0,previous=0,clock=0,open=0,driftX=0,driftY=0,aimX=0,aimY=0;
let nextMeteor=5, meteorAt=-100;
let gl,program,buffer,loc,points=0,missing=false;
const ripples = new PointerRipples();

function compile(type, source) {
  const shader=gl.createShader(type); gl.shaderSource(shader,source); gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) {const msg=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(msg);}
  return shader;
}
function initialize() {
  gl=canvas.getContext('webgl',{alpha:false,depth:false,stencil:false,antialias:false,powerPreference:'high-performance'});
  if(!gl) throw Error('WebGL unavailable');
  const shaders=[compile(gl.VERTEX_SHADER,vertex),compile(gl.FRAGMENT_SHADER,fragment)];
  program=gl.createProgram(); shaders.forEach(s=>gl.attachShader(program,s)); gl.linkProgram(program);shaders.forEach(s=>gl.deleteShader(s));
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program); buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  const seeds=particleSeeds(matchMedia('(max-width: 700px)').matches);points=seeds.length/8;
  gl.bufferData(gl.ARRAY_BUFFER,seeds,gl.STATIC_DRAW);
  ['aData','aStyle'].forEach((name,i)=>{const attr=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,4,gl.FLOAT,false,32,i*16);});
  loc=Object.fromEntries(['View','Center','Pointer','Meteor','Scale','Dpr','Time','P','Active','Open','Fade'].map(k=>[k,gl.getUniformLocation(program,'u'+k)]));
  loc.Ripples=gl.getUniformLocation(program,'uRipples[0]');
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
  gl.clearColor(.019,.025,.052,1); canvas.dataset.renderer='particles'; missing=false;
}
// 无 WebGL 时仍逐点绘制同色系银河，不加载任何背景图片。
let liteCanvas, liteContext;
function drawLite() {
  if (!liteContext || !liteCanvas) return;
  const w=canvas.clientWidth,h=canvas.clientHeight,d=pixelRatioFor(w,h,devicePixelRatio,3500000);
  liteCanvas.width=Math.max(1,Math.round(w*d)); liteCanvas.height=Math.max(1,Math.round(h*d));
  const pen=liteContext; pen.setTransform(d,0,0,d,0,0);pen.fillStyle='#080b18';pen.fillRect(0,0,w,h);
  const glow=pen.createRadialGradient(w*.53,h*.47,0,w*.53,h*.47,Math.min(w,h)*.25);
  glow.addColorStop(0,'#ffe6ad80');glow.addColorStop(.35,'#d69a7040');glow.addColorStop(1,'#6c538000');
  pen.fillStyle=glow;pen.fillRect(0,0,w,h);
  let seed=1973;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const colors=['#e8bb82','#d989ac','#9995c7','#9ebbd5','#f7dfbd'];
  for(let i=0;i<6800;i++) {
    const r=Math.pow(rand(),.76),a=(i%2)*Math.PI+.46+4.4*Math.log(1+2.25*r)+(rand()+rand()-1)*.35;
    const x=r*Math.cos(a),y=r*Math.sin(a)*.42+(rand()+rand()-1)*.04;
    const scale=Math.max(w*.63,h*.48);
    let px=w*.53+(x*.94-y*.34)*scale,py=h*.47-(x*.34+y*.94)*scale;
    if(i%11===0){px=w*rand();py=h*rand();}
    pen.fillStyle=colors[Math.floor(rand()*colors.length)];pen.globalAlpha=.16+.62*rand();
    const size=.55+rand()*.85;pen.fillRect(px,py,size,size);
  }
  pen.globalAlpha=1;
}
function fallback(error) {
  missing=true;cancelAnimationFrame(raf);canvas.dataset.renderer='particles-2d';canvas.style.visibility='hidden';
  if(!liteCanvas){liteCanvas=document.createElement('canvas');liteCanvas.className='particle-fallback';liteCanvas.setAttribute('aria-hidden','true');canvas.after(liteCanvas);liteContext=liteCanvas.getContext('2d');}
  drawLite();console.warn('星空已切换为轻量粒子：',error.message);
}
function fit() {
  if(missing || !gl){drawLite();return;}
  width=Math.max(1,canvas.clientWidth); height=Math.max(1,canvas.clientHeight);
  const limit=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  ratio=Math.min(pixelRatioFor(width,height,devicePixelRatio),limit[0]/width,limit[1]/height);
  canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
  gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);draw(0);
}
function movePointer(x,y) {
  if(reduced.matches||!Number.isFinite(x)||!Number.isFinite(y))return;
  const aspect=width/height;
  aimX=x/width*2-1;aimY=1-y/height*2;
  ripples.add(aimX*aspect,aimY,clock);
}
function draw(dt) {
  if(missing||!gl||gl.isContextLost())return;
  const still=reduced.matches;
  if(!still) clock+=dt;
  const cue=skyCue(progress,active,still),k=1-Math.exp(-dt*4);
  open=still?0:open+(cue.open-open)*k;driftX+=(aimX-driftX)*k;driftY+=(aimY-driftY)*k;
  const aspect=width/height, vx=aspect,vy=1;
  const mobile=width<700,cx=(mobile?.12:.28)*vx*(1-open)+.045*vx*open,cy=mobile?.07:.10;
  const disk=Math.max(mobile?.94:1.16,aspect*(.97+.14*open));
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(loc.View,vx,vy);gl.uniform2f(loc.Center,cx,cy);gl.uniform2f(loc.Pointer,still?0:driftX,still?0:driftY);
  if (!active && clock >= nextMeteor) {meteorAt=clock; nextMeteor=clock+9+Math.random()*11;}
  let age=clock-meteorAt, path=-1;
  if(active){path=progress<.52?0:1;age=path===0?(progress-.39)/.041:(progress-.571)/.047;}
  gl.uniform2f(loc.Meteor,still?-2:age,path);
  gl.uniform4fv(loc.Ripples,still?new Float32Array(16):ripples.values(clock));
  gl.uniform1f(loc.Scale,disk);gl.uniform1f(loc.Dpr,ratio);
  gl.uniform1f(loc.Time,clock);gl.uniform1f(loc.P,active&&!still?progress:0);gl.uniform1f(loc.Active,active&&!still?1:0);
  gl.uniform1f(loc.Open,open);gl.uniform1f(loc.Fade,cue.fade);gl.drawArrays(gl.POINTS,0,points);
  canvas.dataset.phase=cue.phase;
}
function tick(now){
  if(document.hidden||missing||reduced.matches)return;
  if(!previous||now-previous>=1000/45-1){draw(previous?Math.min((now-previous)/1000,.16):0);previous=now;}
  raf=requestAnimationFrame(tick);
}
function resume(){cancelAnimationFrame(raf);previous=0;if(document.hidden||missing)return;draw(0);if(!reduced.matches)raf=requestAnimationFrame(tick);}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback(Error('绘图上下文已暂停'));});
canvas.addEventListener('webglcontextrestored',()=>{try{initialize();liteCanvas?.remove();liteCanvas=liteContext=null;canvas.style.visibility='';fit();resume();}catch(e){fallback(e);}});
window.addEventListener('birthday:sky',({detail})=>{
  const oldPhase=canvas.dataset.phase;active=Boolean(detail.active);progress=active?detail.progress:0;
  if(reduced.matches&&oldPhase!==skyCue(progress,active,true).phase)draw(0);
});
window.addEventListener('birthday:pointer',({detail})=>movePointer(detail?.x,detail?.y));
window.addEventListener('pointermove',e=>{if(e.isPrimary)movePointer(e.clientX,e.clientY);},{passive:true});
window.addEventListener('blur',()=>ripples.clear());
try{initialize();fit();resume();}catch(e){fallback(e);}
new ResizeObserver(fit).observe(canvas);
function watchDpr(){matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change',()=>{fit();watchDpr();},{once:true});}watchDpr();
reduced.addEventListener('change',()=>{if(reduced.matches)ripples.clear();resume();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)ripples.clear();resume();});
window.addEventListener('pagehide',()=>{cancelAnimationFrame(raf);ripples.clear();});window.addEventListener('pageshow',resume);
