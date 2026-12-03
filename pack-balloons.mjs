const container=document.getElementById('balloon-burst');
const balloons=document.querySelectorAll('.balloon');
let audio;
function popSound(){
  try{
    const C=window.AudioContext||window.webkitAudioContext;
    if(!C)return;
    audio??=new C();
    void audio.resume().catch(()=>{});
    const t=audio.currentTime,noise=audio.createBuffer(1,Math.ceil(audio.sampleRate*.12),audio.sampleRate);
    const data=noise.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/data.length,2.8);
    const src=audio.createBufferSource(),filter=audio.createBiquadFilter(),gain=audio.createGain();
    src.buffer=noise;filter.type='highpass';filter.frequency.value=500;gain.gain.setValueAtTime(.33,t);gain.gain.exponentialRampToValueAtTime(.0001,t+.12);
    src.connect(filter).connect(gain).connect(audio.destination);src.start(t);src.stop(t+.13);
    const osc=audio.createOscillator(),thump=audio.createGain();osc.type='triangle';osc.frequency.setValueAtTime(165,t);osc.frequency.exponentialRampToValueAtTime(48,t+.09);thump.gain.setValueAtTime(.24,t);thump.gain.exponentialRampToValueAtTime(.0001,t+.11);osc.connect(thump).connect(audio.destination);osc.start(t);osc.stop(t+.12);
  }catch{/* 气球交互不依赖音频权限 */}
}
function burst(balloon){
  if(balloon.dataset.popped==='1')return;
  balloon.dataset.popped='1';popSound();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reduced){
    const stage=document.getElementById('stage'),balloonRect=balloon.getBoundingClientRect(),stageRect=stage.getBoundingClientRect();
    const scale=stageRect.width/1920,cx=(balloonRect.left+balloonRect.width/2-stageRect.left)/scale,cy=(balloonRect.top+balloonRect.height/2-stageRect.top)/scale;
    const color=getComputedStyle(balloon).backgroundColor;
    for(let i=0;i<18;i++){
      const piece=document.createElement('span'),angle=Math.PI*2*i/18+Math.random()*.2,distance=42+Math.random()*92;
      piece.className='balloon-fragment';piece.style.left=`${cx}px`;piece.style.top=`${cy}px`;piece.style.setProperty('--fragment-color',color);
      piece.style.setProperty('--dx',`${Math.cos(angle)*distance}px`);piece.style.setProperty('--dy',`${Math.sin(angle)*distance}px`);piece.style.setProperty('--spin',`${Math.random()*660-330}deg`);container.append(piece);piece.addEventListener('animationend',()=>piece.remove(),{once:true});
    }
  }
  balloon.classList.add('popped');
  balloon.setAttribute('aria-label',`${balloon.getAttribute('aria-label')}（已戳破）`);
  balloon.addEventListener('animationend',()=>balloon.remove(),{once:true});
  document.getElementById('balloon-hint').textContent='砰！每只气球都藏着一个小惊喜。';
}
balloons.forEach((balloon,index)=>{
  balloon.type='button';balloon.setAttribute('aria-label',`戳破第 ${index+1} 个气球`);balloon.setAttribute('aria-pressed','false');
  balloon.addEventListener('click',()=>{balloon.setAttribute('aria-pressed','true');burst(balloon)});
});
