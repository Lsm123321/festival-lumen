// 只接收摄像头连续帧；漏帧/丢手会重置蓄力，返回动作不穿透到底层蛋糕。
export class PhotoGrip {
  constructor(){this.reset();}
  reset(){this.start=null;this.last=null;this.needRelease=false;this.releaseAt=null;}
  sample(shape, now, viewing){
    if(this.last!==null && now-this.last>180){this.start=null;this.releaseAt=null;}
    this.last=now;
    if(this.needRelease){
      if(shape==='fist'||!shape){this.releaseAt=null;return false;}
      if(this.releaseAt===null)this.releaseAt=now;
      if(now-this.releaseAt>=220)this.needRelease=false;
      return false;
    }
    if(!viewing||shape!=='fist'){this.start=null;return false;}
    if(this.start===null)this.start=now;
    if(now-this.start<500)return false;
    this.start=null;this.needRelease=true;this.releaseAt=null;return true;
  }
}

export function returnTransform(scene,index,frame){
  const card=scene.photos.cards[index];if(!card||!frame.width||!frame.height)return null;
  scene.camera.updateWorldMatrix(true,false);card.updateWorldMatrix(true,false);
  const vp=scene.container.getBoundingClientRect();
  const project=(x,y)=>{const p=card.position.clone().set(x,y,0).applyMatrix4(card.matrixWorld).project(scene.camera);return [vp.left+(1+p.x)*vp.width/2,vp.top+(1-p.y)*vp.height/2,p.z];};
  const [x,y,z]=project(0,0);if(z< -1||z>1||x<Math.max(0,vp.left)||x>Math.min(innerWidth,vp.right)||y<Math.max(0,vp.top)||y>Math.min(innerHeight,vp.bottom))return null;
  const r=project(.825,0),b=project(0,-1);
  return `matrix(${[2*(r[0]-x)/frame.width,2*(r[1]-y)/frame.width,2*(b[0]-x)/frame.height,2*(b[1]-y)/frame.height,x-frame.left-frame.width/2,y-frame.top-frame.height/2].join(',')})`;
}

export const UNWRAP_THRESHOLD = .62;

// 撕条只认向右的有效位移；异常尺寸按一像素处理，保证返回值始终落在 0–1。
export function unwrapProgress(deltaX,trackWidth){
  const delta=Number.isFinite(deltaX)?deltaX:0;
  const width=Number.isFinite(trackWidth)&&trackWidth>0?trackWidth:1;
  return Math.min(1,Math.max(0,delta/width));
}

// 同一位置替换成新上传照片时必须重新封装，不能只用数组索引记忆拆开状态。
export function unwrapPhotoKey(index,source){
  const safeIndex=Number.isInteger(index)?index:-1;
  return `${safeIndex}\n${String(source??'')}`;
}

function ensureUnwrapStyles(){
  if(document.getElementById('photo-unwrap-styles'))return;
  const link=document.createElement('link');
  link.id='photo-unwrap-styles';link.rel='stylesheet';
  link.href=new URL('./photo-unwrap.css',import.meta.url).href;
  document.head.appendChild(link);
}

function createUnwrapLayer(frame,image,getIndex,reduced,isClosing){
  const opened=new Set();
  const wrap=document.createElement('div');
  wrap.className='photo-unwrap';wrap.hidden=true;wrap.setAttribute('aria-hidden','true');
  wrap.setAttribute('role','group');wrap.setAttribute('aria-label','照片礼物封套');
  wrap.innerHTML=`
    <div class="photo-unwrap__paper photo-unwrap__paper--top" aria-hidden="true"></div>
    <div class="photo-unwrap__paper photo-unwrap__paper--bottom" aria-hidden="true"></div>
    <div class="photo-unwrap__content">
      <span class="photo-unwrap__eyebrow">A MEMORY FOR YOU</span>
      <p class="photo-unwrap__title">一份回忆，待你亲启</p>
      <button type="button" class="photo-unwrap__open">拆开这份回忆</button>
    </div>
    <button type="button" class="photo-unwrap__tear" aria-label="向右拖动顶部撕条，或按回车拆开照片">
      <span class="photo-unwrap__tear-label">向右撕开</span>
      <span class="photo-unwrap__tear-rule" aria-hidden="true"></span>
      <span class="photo-unwrap__tear-handle" aria-hidden="true">››</span>
    </button>
    <div class="photo-unwrap__dust" aria-hidden="true"></div>`;
  const status=document.createElement('p');
  status.className='photo-unwrap__status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  frame.append(wrap,status);
  // 拆开后把焦点移到具有原始替代文本的图片，不让焦点留在已隐藏的按钮上。
  image.tabIndex=-1;

  const openButton=wrap.querySelector('.photo-unwrap__open');
  const strip=wrap.querySelector('.photo-unwrap__tear');
  const handle=wrap.querySelector('.photo-unwrap__tear-handle');
  const dust=wrap.querySelector('.photo-unwrap__dust');
  const dustVectors=[[-24,-30],[-9,24],[15,-38],[28,18],[-31,8],[8,35],[34,-19],[-18,-12]];
  dustVectors.forEach(([x,y],i)=>{
    const piece=document.createElement('i');
    piece.style.cssText=`left:${8+i*12}%;--dust-x:${x}px;--dust-y:${y}px;--dust-delay:${i%4*24}ms;--dust-turn:${i%2?145:-125}deg;`;
    dust.appendChild(piece);
  });

  let version=0,timer=null,clickTimer=null,drag=null,opening=false,suppressClick=false;

  function setProgress(progress,travel=drag?.travel||0){
    wrap.style.setProperty('--tear-percent',`${progress*100}%`);
    wrap.style.setProperty('--tear-x',`${progress*travel}px`);
    wrap.style.setProperty('--top-shift',`${-8*progress}px`);
    wrap.style.setProperty('--bottom-shift',`${8*progress}px`);
  }
  function cancelDrag(){
    const active=drag;drag=null;
    strip.classList.remove('is-dragging');
    if(active&&strip.hasPointerCapture?.(active.pointerId)){
      try{strip.releasePointerCapture(active.pointerId);}catch{}
    }
  }
  function invalidate(){
    ++version;opening=false;cancelDrag();
    if(timer!==null){clearTimeout(timer);timer=null;}
    if(clickTimer!==null){clearTimeout(clickTimer);clickTimer=null;}
    suppressClick=false;wrap.classList.remove('is-opening');
    openButton.disabled=false;strip.disabled=false;setProgress(0);
  }
  function finish(token){
    if(token!==version)return;
    const restoreFocus=wrap.contains(document.activeElement);
    invalidate();wrap.hidden=true;wrap.setAttribute('aria-hidden','true');frame.classList.remove('photo-is-wrapped');
    status.textContent='照片已拆开，完整照片已显示。';
    if(restoreFocus)image.focus({preventScroll:true});
  }
  function unwrap(){
    if(wrap.hidden||opening||isClosing())return;
    const key=unwrapPhotoKey(getIndex(),image.currentSrc||image.src);if(opened.has(key))return;
    // 立即记录，避免动画途中换图或关闭导致同一照片重复要求拆开。
    opened.add(key);opening=true;cancelDrag();
    const token=++version;
    openButton.disabled=true;strip.disabled=true;wrap.classList.add('is-opening');
    status.textContent='正在拆开照片封套。';
    if(reduced){finish(token);return;}
    timer=setTimeout(()=>finish(token),780);
  }

  openButton.addEventListener('click',unwrap);
  strip.addEventListener('click',()=>{
    // 拖拽结束后的兼容 click 不能把未过阈值的撕条当作普通点击。
    if(suppressClick){suppressClick=false;return;}
    unwrap();
  });
  strip.addEventListener('pointerdown',event=>{
    event.stopPropagation();
    if(event.button!==0||drag||opening||wrap.hidden||isClosing())return;
    const rect=strip.getBoundingClientRect(),handleWidth=handle.getBoundingClientRect().width||36;
    // 手柄只在轨道内部移动，阈值按实际可拖距离而不是整个照片宽度计算。
    const travel=Math.max(1,rect.width-handleWidth-12);
    drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,travel,dx:0,dy:0,moved:false};
    strip.classList.add('is-dragging');setProgress(0,travel);
    try{strip.setPointerCapture(event.pointerId);}catch{}
  });
  strip.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.pointerId)return;
    event.preventDefault();event.stopPropagation();
    drag.dx=event.clientX-drag.startX;drag.dy=event.clientY-drag.startY;
    if(Math.abs(drag.dx)>4||Math.abs(drag.dy)>4)drag.moved=true;
    setProgress(unwrapProgress(drag.dx,drag.travel));
  });
  strip.addEventListener('pointerup',event=>{
    if(!drag||event.pointerId!==drag.pointerId)return;
    event.stopPropagation();
    const current={...drag};cancelDrag();
    const progress=unwrapProgress(current.dx,current.travel);
    const horizontal=Math.abs(current.dx)>Math.abs(current.dy);
    if(current.moved){
      suppressClick=true;
      clickTimer=setTimeout(()=>{suppressClick=false;clickTimer=null;},0);
    }
    if(current.moved&&horizontal&&progress>=UNWRAP_THRESHOLD)unwrap();
    else setProgress(0);
  });
  strip.addEventListener('pointercancel',event=>{
    if(!drag||event.pointerId!==drag.pointerId)return;
    event.stopPropagation();cancelDrag();setProgress(0);
  });
  strip.addEventListener('lostpointercapture',event=>{
    if(drag&&event.pointerId===drag.pointerId){cancelDrag();setProgress(0);}
  });
  // 原照片框用 touchstart/touchend 横划换图；这些事件到撕条为止，不能冒泡过去。
  for(const type of ['touchstart','touchend','touchcancel'])strip.addEventListener(type,event=>event.stopPropagation(),{passive:true});
  strip.addEventListener('touchmove',event=>{event.stopPropagation();if(event.cancelable)event.preventDefault();},{passive:false});

  function sync(){
    const restoreFocus=wrap.contains(document.activeElement);
    invalidate();
    const key=unwrapPhotoKey(getIndex(),image.currentSrc||image.src);
    const isOpen=opened.has(key);wrap.hidden=isOpen;
    if(isOpen)wrap.setAttribute('aria-hidden','true');else wrap.removeAttribute('aria-hidden');
    frame.classList.toggle('photo-is-wrapped',!isOpen);
    status.textContent=isOpen?'':'照片封套已就绪，可点击拆开，或向右拖动顶部撕条。';
    if(isOpen){if(restoreFocus)image.focus({preventScroll:true});}
    else openButton.focus({preventScroll:true});
  }
  function cancel(){invalidate();status.textContent='';}
  return {sync,cancel};
}

export function photoMotion(dialog,getScene,getIndex,step,reduced){
  ensureUnwrapStyles();
  const frame=dialog.querySelector('.focused-photo'),image=dialog.querySelector('img');
  let epoch=0,closing=false,startX=0,startY=0;
  const particles=document.createElement('div');particles.className='photo-edge-dust';particles.setAttribute('aria-hidden','true');
  for(let i=0;i<32;i++){const spark=document.createElement('i'),p=(i%8+.5)*12.5;Object.assign(spark.style,{left:`${[p,100,100-p,0][i%4]}%`,top:`${[0,p,100,100-p][i%4]}%`});particles.appendChild(spark);}
  frame.appendChild(particles);
  const unwrapLayer=createUnwrapLayer(frame,image,getIndex,reduced,()=>closing);
  function cancelAnimations(){frame.getAnimations().forEach(a=>a.cancel());}
  async function enter(wasOpen,direction){
    const seq=++epoch;closing=false;cancelAnimations();unwrapLayer.sync();if(reduced)return;
    try{await image.decode();}catch{} if(seq!==epoch||!dialog.open)return;
    const transform=wasOpen?`translateX(${direction*32}px)`:returnTransform(getScene(),getIndex(),frame.getBoundingClientRect());
    frame.animate([{transform:transform||'scale(.9)',opacity:wasOpen?.5:.75},{transform:'none',opacity:1}],{duration:wasOpen?240:480,easing:'cubic-bezier(.2,.7,.2,1)'});
    [...particles.children].forEach((spark,i)=>{spark.getAnimations().forEach(a=>a.cancel());spark.animate([{opacity:0,transform:`translate(${8*Math.cos(i)}px,${13*Math.sin(i)}px)`},{opacity:.9,offset:.65},{opacity:0,transform:'none'}],{duration:450,delay:80+i%8*15});});
  }
  async function leave(){
    if(!dialog.open||closing)return;closing=true;++epoch;cancelAnimations();unwrapLayer.cancel();
    if(!reduced){const target=returnTransform(getScene(),getIndex(),frame.getBoundingClientRect());const a=frame.animate([{transform:'none',opacity:1},{transform:target||'scale(.95)',opacity:target?.75:0}],{duration:320,easing:'cubic-bezier(.38,0,.65,1)'});try{await a.finished;}catch{}}
    dialog.close();closing=false;
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();void leave();});
  dialog.querySelector('[data-close]').addEventListener('click',leave);
  dialog.addEventListener('click',e=>{const r=dialog.getBoundingClientRect();if(e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))void leave();});
  frame.addEventListener('touchstart',e=>{startX=e.touches[0].clientX;startY=e.touches[0].clientY;},{passive:true});
  frame.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-startX,dy=e.changedTouches[0].clientY-startY;if(Math.abs(dx)>42&&Math.abs(dx)>1.3*Math.abs(dy)&&!closing)step(dx<0?1:-1);},{passive:true});
  return {enter,leave,get closing(){return closing;}};
}
