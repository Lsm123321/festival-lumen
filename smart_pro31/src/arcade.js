import { loadPrizeIcon, stopPhase } from './prizes.js';
import { clearPrizeShow, createPrizeShow } from './prize-show.mjs';
import { createArcadeApi, makeDrawRequestId } from './arcade-api.mjs';

const TAU = Math.PI * 2, CELL = 128;
const cabinetURL = new URL('./media/arcade/cabinet.glb', import.meta.url);
let active = null;

function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function stamp(ctx, x, y, s) {
  ctx.fillStyle = '#332443'; ctx.fillRect(x, y+s*.16, s, s*.68);
  ctx.fillStyle = '#f6c64c'; ctx.fillRect(x+s*.08,y+s*.24,s*.84,s*.52);
  ctx.fillStyle = '#54366d'; ctx.fillRect(x+s*.24,y+s*.4,s*.52,s*.13);
}
function drawCell(atlas, i, image) {
  const g = atlas.getContext('2d'), y = i*CELL;
  g.imageSmoothingEnabled = false; g.fillStyle = i%2 ? '#fff4cf' : '#fff7dc'; g.fillRect(0,y,CELL,CELL);
  g.fillStyle = '#dac5a6'; g.fillRect(0,y,CELL,2); g.fillRect(0,y+CELL-2,CELL,2);
  if (image) g.drawImage(image, 16,y+16,96,96); else stamp(g,26,y+26,76);
}
async function fetchIcon(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('icon unavailable');
  const objectURL = URL.createObjectURL(await response.blob());
  try { const img = new Image(); img.src = objectURL; await img.decode(); return img; }
  finally { URL.revokeObjectURL(objectURL); }
}
function paintWindow(c, strip, phase, count) {
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const first = Math.floor(phase), dy = -(phase-first)*CELL;
  for (let j=0; j<2; j++) g.drawImage(strip,0,((first+j)%count)*CELL,CELL,CELL,0,dy+j*CELL,CELL,CELL);
}

function speaker(muted) {
  let ac;
  const context = () => {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw Error('no audio');
    ac ??= new Audio();
    if (ac.state === 'suspended') void ac.resume().catch(() => {});
    return ac;
  };
  // 单个机械音色：短促、带频降，模拟齿轮咬合与金属回弹。
  const blip = (freq, length, gain, type = 'square', drop = .45) => {
    if (muted) return;
    try {
      const ctx = context(), t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * drop), t + length);
      g.gain.setValueAtTime(.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + .004);
      g.gain.exponentialRampToValueAtTime(.0001, t + length);
      o.connect(g).connect(ctx.destination);
      o.onended = () => { o.disconnect(); g.disconnect(); };
      o.start(t); o.stop(t + length + .01);
    } catch { /* 音频被浏览器拒绝时仍可抽票。 */ }
  };
  let whirr = null; // { osc:[], gain, filter }
  return {
    tick(freq = 145, length = .055) { blip(freq, length, .05, 'triangle', .5); },
    // 拉杆：先“咔”后“咚”，两段音色叠出金属杠杆的手感。
    clunk() {
      blip(660, .05, .045, 'square', .4);
      blip(120, .16, .07, 'sine', .5);
      blip(64, .22, .06, 'sine', .7);
    },
    // 滚轮每滑过一个图格的棘轮声；频率随滚轮编号略升，听得出三根先后停。
    ratchet(reel) { blip(540 + reel * 70, .028, .032, 'square', .35); },
    // 转动期间的低鸣：起止平滑，速度由调用方按剩余行程更新。
    whirr(speed) {
      if (muted) return;
      try {
        const ctx = context();
        if (!whirr) {
          const gain = ctx.createGain(), filter = ctx.createBiquadFilter();
          filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = .8;
          gain.gain.value = .0001;
          filter.connect(gain).connect(ctx.destination);
          const oscs = [66, 99, 132.5].map(f => {
            const o = ctx.createOscillator();
            o.type = 'sawtooth'; o.frequency.value = f;
            o.connect(filter); o.start(); return o;
          });
          whirr = { oscs, gain, filter };
        }
        const t = ctx.currentTime, target = speed > 0 ? .022 : .0001;
        whirr.gain.gain.setTargetAtTime(target, t, .06);
        // 三只失谐锯齿波按速度整体升调：转得越快，鸣声越紧。
        whirr.oscs.forEach((o, i) => o.frequency.setTargetAtTime([66, 99, 132.5][i] * (1 + speed * .85), t, .08));
      } catch { /* 无音频环境忽略 */ }
    },
    close() {
      if (whirr) {
        try { whirr.oscs.forEach(o => o.stop()); } catch { /* 已停止 */ }
        whirr.oscs.forEach(o => o.disconnect()); whirr.gain.disconnect(); whirr = null;
      }
      if (ac && ac.state !== 'closed') void ac.close().catch(() => {});
      ac = null;
    },
  };
}

function disposeTree(root) {
  const assets = new Set(), bitmaps = new Set();
  root.traverse(n => {
    if (n.geometry) assets.add(n.geometry);
    if (n.skeleton) assets.add(n.skeleton);
    for (const m of [n.material].flat()) if (m) {
      assets.add(m);
      for (const t of Object.values(m)) if (t?.isTexture) { assets.add(t); if (t.image?.close) bitmaps.add(t.image); }
    }
  });
  for (const a of assets) a.dispose(); for (const b of bitmaps) b.close(); root.clear();
}

// 原材质的 UV 与 Blender 导出方式有关。另包一层开口圆柱，以 +Z 为零位，
// 纹理从左往右读、从上往下绕；图格 j 的中心在 -j*步长转动后朝向相机。
function wrapReel(T, reel, map, count) {
  const box = new T.Box3();
  if (!reel.geometry) throw Error(`Missing reel mesh: ${reel.name}`);
  box.setFromBufferAttribute(reel.geometry.getAttribute('position'));
  const size = box.getSize(new T.Vector3()), center = box.getCenter(new T.Vector3());
  const geom = new T.CylinderGeometry(1,1,size.x*.998,Math.max(96,count*16),1,true,-Math.PI/count,TAU);
  const uv = geom.attributes.uv;
  for (let i=0; i<uv.count; i++) uv.setXY(i,uv.getY(i),1-uv.getX(i));
  geom.rotateZ(-Math.PI/2); geom.scale(1,size.y*.503,size.z*.503);
  const skin = new T.Mesh(geom,new T.MeshStandardMaterial({ map, roughness:.68, metalness:0, emissive:0xfff1d0, emissiveMap:map, emissiveIntensity:.10 }));
  skin.position.copy(center); reel.traverse(n => { if (/^PrizeArt_/.test(n.name)) n.visible = false; }); reel.add(skin);
  const rest = reel.quaternion.clone(), axis = new T.Vector3(1,0,0), spin = new T.Quaternion();
  return phase => reel.quaternion.copy(rest).multiply(spin.setFromAxisAngle(axis,-phase*TAU/count));
}

async function loadCabinet(host, strip, count, signal, onLost) {
  const [T,{ GLTFLoader },{ RoomEnvironment },{ Reflector }, bytes] = await Promise.all([
    import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/environments/RoomEnvironment.js'), import('three/addons/objects/Reflector.js'),
    fetch(cabinetURL,{signal}).then(r => { if (!r.ok) throw Error(`Cabinet ${r.status}`); return r.arrayBuffer(); }),
  ]);
  signal.throwIfAborted();
  const { scene: model } = await new GLTFLoader().parseAsync(bytes, new URL('.', cabinetURL).href);
  // parseAsync 不可中断；晚到的模型也要回收，不能挂到下一次打开的弹窗。
  if (signal.aborted) { disposeTree(model); signal.throwIfAborted(); }
  const scene = new T.Scene(); scene.add(model);
  let renderer, env, mirror, observer, closed = false;
  function close() {
    if (closed) return; closed = true; observer?.disconnect();
    if (renderer) renderer.domElement.removeEventListener('webglcontextlost',onLost);
    mirror?.getRenderTarget().dispose(); disposeTree(scene); env?.dispose();
    if (renderer) { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); }
  }
  try {
    const bounds = new T.Box3().setFromObject(model), center = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3());
    const find = name => { const n = model.getObjectByName(name); if (!n) throw Error(`Missing ${name}`); return n; };
    const reels = ['Reel_L','Reel_C','Reel_R'].map(find), lever = find('LeverPivot'), button = find('Button'), exit = find('TicketExit');
    const leverX = lever.rotation.x, buttonY = button.position.y;
    const atlas = new T.CanvasTexture(strip); atlas.colorSpace = T.SRGBColorSpace; atlas.magFilter = T.NearestFilter;
    const rotors = reels.map(r => wrapReel(T,r,atlas,count));
    const bulbs = new Set(); model.traverse(n => { if (/^Bulb_/.test(n.name) && n.material?.emissive) bulbs.add(n.material); });
    renderer = new T.WebGLRenderer({ alpha:true, antialias:true, powerPreference:'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.65)); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
    renderer.domElement.setAttribute('aria-hidden','true'); renderer.domElement.addEventListener('webglcontextlost',onLost); host.append(renderer.domElement);
    const room = new RoomEnvironment(), pmrem = new T.PMREMGenerator(renderer);
    try { env = pmrem.fromScene(room,.04); scene.environment = env.texture; scene.environmentIntensity = .78; } finally { room.dispose(); pmrem.dispose(); }
    scene.add(new T.HemisphereLight(0xffeedc,0x74579f,1.15));
    function light(color, power, x,y,z) { const l = new T.DirectionalLight(color,power); l.position.set(x,y,z); scene.add(l); }
    light(0xffdf89,2.1,-3,5,4); light(0xc4acff,2.0,3,3,2); light(0xffbb49,2.8,1,4,-3);
    // 湿紫地板（参照涂鸦图纸）：真实反射作底，叠霓虹光斑与深紫覆罩合成湿滑质感。
    mirror = new Reflector(new T.PlaneGeometry(size.y*2.9,size.y*2.9),{ color:0x8f6fc0, textureWidth:512, textureHeight:512, multisample:0, clipBias:.003 });
    mirror.rotation.x = -Math.PI/2; mirror.position.set(center.x,bounds.min.y-.008,center.z); scene.add(mirror);
    const stain = (color,opacity,x,z,w) => {
      const s = new T.Mesh(new T.PlaneGeometry(w,w*.72),new T.MeshBasicMaterial({ color, transparent:true, opacity, blending:T.AdditiveBlending, depthWrite:false }));
      s.rotation.x = -Math.PI/2; s.rotation.z = x<0 ? .5 : -.4;
      s.position.set(x,bounds.min.y-.004,z); s.renderOrder = 1; scene.add(s); return s;
    };
    stain(0xa86ff0,.16,center.x-size.x*.9,center.z+size.z*.75,size.y*.85);
    stain(0xffcf7a,.11,center.x+size.x*.95,center.z-size.z*.55,size.y*.7);
    const veil = new T.Mesh(new T.PlaneGeometry(size.y*2.9,size.y*2.9),new T.MeshBasicMaterial({ color:0x2a1836, transparent:true, opacity:.42, depthWrite:false }));
    veil.rotation.x = -Math.PI/2; veil.position.set(center.x,bounds.min.y+.001,center.z); veil.renderOrder = 2; scene.add(veil);
    const paper = new T.Mesh(new T.PlaneGeometry(.56,.39),new T.MeshStandardMaterial({ color:0xffedac, side:T.DoubleSide, roughness:.9 })); exit.add(paper);
    // 自由视角：默认侧前 8.5° 俯角；拖动绕机台旋转、滚轮/双指缩放，正交相机保持轮廓稳定。
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, size.y * 14);
    const orbit = { az: Math.atan2(.15, 1), el: Math.atan2(.11, 1), zoom: 1 };
    const sphere = size.length() * .5;
    function applyCamera() {
      const distance = size.y * 2.3;
      const dir = new T.Vector3(Math.sin(orbit.az) * Math.cos(orbit.el), Math.sin(orbit.el), Math.cos(orbit.az) * Math.cos(orbit.el));
      camera.position.copy(center).addScaledVector(dir, distance);
      camera.lookAt(center); camera.up.set(0, 1, 0); camera.updateMatrixWorld();
    }
    applyCamera();
    const resize = () => {
      if (closed) return;
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), a = w / h;
      // 包围球拟合：任意旋转角都不裁机台；zoom 交给用户，默认留 12% 边距。
      const half = sphere / Math.min(1, a) * 1.12 / orbit.zoom;
      camera.top = half; camera.bottom = -half; camera.left = -half * a; camera.right = half * a;
      camera.updateProjectionMatrix(); renderer.setSize(w, h, false); renderer.render(scene, camera);
    };
    observer = new ResizeObserver(resize); observer.observe(host); resize();
    const view = {
      close, refresh() { atlas.needsUpdate = true; },
      orbitBy(dAz, dEl) {
        orbit.az = Math.min(1.32, Math.max(-1.32, orbit.az + dAz));
        orbit.el = Math.min(.58, Math.max(-.04, orbit.el + dEl));
        applyCamera(); resize();
      },
      zoomBy(factor) {
        orbit.zoom = Math.min(2.1, Math.max(.62, orbit.zoom * factor));
        resize();
      },
      render(phases, press, slip, pulse) {
        rotors.forEach((set, i) => set(phases[i])); lever.rotation.x = leverX + .90 * press; button.position.y = buttonY - .027 * press;
        for (const m of bulbs) m.emissiveIntensity = 1.1 + .65 * pulse;
        paper.visible = slip > 0; paper.scale.y = Math.max(.001, slip); paper.position.set(0, -.17 * slip, .045 + .11 * slip); paper.rotation.x = -.45;
        renderer.render(scene, camera);
      },
    };
    return view;
  } catch (error) { close(); throw error; }
}

const markup = `<header class="arc-head"><div><span class="arc-kicker">LUCKY WORKS</span><h2 id="arc-title">生日扭运机</h2></div>
<div class="arc-head-actions"><button type="button" class="arc-history-open" disabled>中奖背包</button><button type="button" class="arc-close"></button></div></header>
<div class="arc-account" hidden><p class="arc-quota"></p><p class="arc-jade"></p></div>
<div class="arc-body"><div class="arc-stage" tabindex="0" role="group" aria-label="机台视角。左右键旋转，加减键缩放，下方向键抽票。"><div class="arc-fallback" aria-hidden="true"><div class="arc-cab"><div class="arc-marquee"><small>LUCKY WORKS</small><b>好运印务</b></div><div class="arc-reels"></div><div class="arc-deck"><i></i></div><div class="arc-slot"><i></i></div><div class="arc-grille"></div><div class="arc-lever"></div></div></div><div class="arc-gl"></div><span class="arc-orbit" aria-hidden="true">下拉出票</span><span class="arc-edition" aria-hidden="true">LW • 031</span><span class="arc-mode" aria-hidden="true">轻量机台</span></div>
<aside class="arc-side"><div class="arc-index"><span class="arc-kicker">TICKET INDEX</span><h3>本机票种</h3><ol></ol></div><article class="arc-ticket" hidden><div class="arc-ticket-top"><span>LUCKY PRESS</span><span class="arc-serial"></span></div><div class="arc-stamp"></div><h3></h3><p></p><div class="arc-perf"></div><span class="arc-ticket-tail"></span></article></aside></div>
<footer class="arc-foot"><div><span class="arc-led" aria-hidden="true"></span><span class="arc-status" role="status"></span></div><button type="button" class="arc-action"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 7v2m0 2v2m0 2v2"/></svg><span></span></button></footer>
<section class="arc-history" aria-labelledby="arc-history-title" hidden><div class="arc-history-head"><h3 id="arc-history-title" tabindex="-1">中奖背包</h3><button type="button" class="arc-history-close">返回机台</button></div><p class="arc-history-status" role="status"></p><ol class="arc-history-list"></ol><button type="button" class="arc-history-more" hidden>加载更多</button></section>
<dialog class="arc-wish" aria-labelledby="arc-wish-title"><header class="arc-wish-head"><span class="arc-kicker" aria-hidden="true">WISH TICKET</span><h3 id="arc-wish-title">头奖许愿</h3><p class="arc-wish-serial"></p></header>
<div class="arc-wish-body"><p class="arc-wish-status" role="status" aria-atomic="true" tabindex="-1"></p><p class="arc-wish-reason" hidden></p><p class="arc-wish-copy" hidden></p>
<form class="arc-wish-form" hidden><label for="arc-wish-text">你的愿望</label><textarea id="arc-wish-text" rows="4" aria-describedby="arc-wish-count" placeholder="梦想越小越容易实现，真实一点孩子。"></textarea><p id="arc-wish-count"></p><button type="submit" class="arc-wish-submit">提交愿望</button></form>
<div class="arc-wish-actions"><button type="button" class="arc-wish-retry" hidden>重新读取</button><button type="button" class="arc-wish-close">稍后填写</button></div></div></dialog>`;

const wishLabels = { unsubmitted: '未提交', pending: '待审核', approved: '已通过', rejected: '已驳回' };
const wishMax = 500;
const formatSerial = number => `NO. ${String(number).padStart(3, '0')}`;
const busyStates = new Set(['drawing', 'spinning', 'claiming', 'reconciling']);

export function openArcade({ muted = false, embedded = false, isBlessed = () => false, onLock = () => {}, onClose = () => {} } = {}) {
  if (active?.open) return active;
  const dialog = document.createElement('dialog');
  const life = new AbortController(), { signal } = life;
  const api = createArcadeApi({
    protocol: location.protocol, pageURL: location.href, isBlessed, signal,
    managed: document.querySelector('meta[name="lumen-managed" i], meta[name="x-lumen-managed" i]')?.content.trim() === '1',
  });
  const sound = speaker(muted);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const opener = document.activeElement;
  const links = ['arcade.css', 'prize-show.css'].map(file => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(`./${file}`, import.meta.url).href;
    return link;
  });
  let data, pool, strip, gl, sceneLife, spin, ticket, drawRequestId, wishSession;
  let state = 'loading', disposed = false, locked = false, showOpen = false, historyOpen = false;
  let nextHistoryPage = 0, historyVersion = 0, frame = 0, press = 0, slip = 0, pulse = 0;
  const historyIds = new Set(), promptedWishes = new Set(), wishRequests = new Map(), wishWrites = new Map(), phases = [0, 1, 2];
  dialog.className = 'arcade-dialog';
  dialog.setAttribute('aria-labelledby', 'arc-title');
  dialog.innerHTML = markup;
  document.head.append(...links);
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const stage = $('.arc-stage'), button = $('.arc-action'), closeButton = $('.arc-close');
  const index = $('.arc-index'), ticketView = $('.arc-ticket'), history = $('.arc-history');
  const historyButton = $('.arc-history-open'), historyList = $('.arc-history-list');
  const historyStatus = $('.arc-history-status'), more = $('.arc-history-more');
  const wishDialog = $('.arc-wish'), wishForm = $('.arc-wish-form'), wishText = $('#arc-wish-text');
  const wishStatus = $('.arc-wish-status'), wishReason = $('.arc-wish-reason'), wishCopy = $('.arc-wish-copy');
  const wishCount = $('#arc-wish-count'), wishSubmit = $('.arc-wish-submit'), wishClose = $('.arc-wish-close'), wishRetry = $('.arc-wish-retry');
  const ticketIcon = canvas(CELL);
  ticketIcon.setAttribute('aria-hidden', 'true');
  $('.arc-stamp').append(ticketIcon);
  const reels = phases.map(() => $('.arc-reels').appendChild(canvas(CELL)));
  closeButton.textContent = embedded ? '返回抽卡' : '退出机台';
  const listen = (target, type, fn, options) => target.addEventListener(type, fn, { ...options, signal });
  const hasDraws = () => data && (api.preview || data.remaining > 0);

  function syncControls() {
    const next = showOpen || Boolean(ticket) || busyStates.has(state);
    if (next !== locked) { locked = next; onLock(locked); }
    const overlay = showOpen || historyOpen;
    for (const selector of ['.arc-head', '.arc-account', '.arc-body', '.arc-foot']) $(selector).inert = overlay;
    dialog.dataset.overlay = showOpen ? 'show' : historyOpen ? 'history' : '';
    closeButton.disabled = locked;
    historyButton.disabled = locked || !data;
    button.disabled = overlay || busyStates.has(state) || state === 'loading' || state === 'empty';
  }

  function setState(next, message, label) {
    state = dialog.dataset.state = next;
    $('.arc-status').textContent = message;
    $('.arc-action span').textContent = label;
    syncControls();
  }

  function paintTicketIcon() {
    if (!ticket || !pool) return;
    const position = pool.findIndex(prize => prize.id === ticket.prizeId);
    if (position >= 0) paintWindow(ticketIcon, strip, position, pool.length);
    else drawCell(ticketIcon, 0, null);
  }

  function paint() {
    if (!pool || disposed || !dialog.open) return;
    if (gl) gl.render(phases, press, slip, pulse);
    else {
      reels.forEach((reel, i) => paintWindow(reel, strip, phases[i], pool.length));
      stage.style.setProperty('--arc-press', String(press));
      stage.style.setProperty('--arc-slip', String(slip));
    }
  }

  function renderPool(entries) {
    if (pool && entries.every((entry, i) => ['id', 'title', 'content', 'icon', 'bps'].every(key => entry[key] === pool[i][key]))) return;
    sceneLife?.abort();
    gl?.close();
    gl = null;
    stage.classList.remove('has-model');
    $('.arc-mode').textContent = '轻量机台';
    $('.arc-orbit').textContent = '下拉出票';
    pool = entries;
    const atlas = strip = canvas(CELL, CELL * pool.length);
    sceneLife = new AbortController();
    const viewSignal = AbortSignal.any([sceneLife.signal, signal]);
    const list = index.querySelector('ol');
    list.replaceChildren();
    pool.forEach((prize, i) => {
      drawCell(atlas, i, null);
      const row = document.createElement('li'), thumbnail = canvas(CELL);
      const info = document.createElement('div'), title = document.createElement('strong');
      const odds = document.createElement('span'), copy = document.createElement('p');
      title.textContent = prize.title;
      odds.className = 'arc-odds';
      odds.textContent = `${(prize.bps / 100).toFixed(2)}%`;
      odds.setAttribute('aria-label', `基础概率 ${odds.textContent}`);
      copy.textContent = prize.content;
      thumbnail.setAttribute('aria-hidden', 'true');
      info.append(title, odds, copy);
      row.append(thumbnail, info);
      list.append(row);
      paintWindow(thumbnail, atlas, i, entries.length);
      void loadPrizeIcon(prize, url => fetchIcon(url, viewSignal)).then(image => {
        if (!image || viewSignal.aborted) return;
        drawCell(atlas, i, image);
        paintWindow(thumbnail, atlas, i, entries.length);
        paintTicketIcon();
        gl?.refresh();
        paint();
      });
    });
    paint();
    function fallback() {
      if (viewSignal.aborted) return;
      gl?.close();
      gl = null;
      stage.classList.remove('has-model');
      $('.arc-mode').textContent = '轻量机台';
      $('.arc-orbit').textContent = '下拉出票';
      paint();
    }
    void loadCabinet($('.arc-gl'), atlas, entries.length, viewSignal, fallback).then(view => {
      if (viewSignal.aborted || !dialog.open) { view.close(); return; }
      gl = view;
      gl.refresh();
      stage.classList.add('has-model');
      $('.arc-mode').textContent = '机台在线';
      $('.arc-orbit').textContent = '拖动旋转 · 滚轮缩放';
      paint();
    }).catch(fallback);
  }

  function applyState(next) {
    data = next;
    renderPool(next.pool);
    $('.arc-account').hidden = false;
    $('.arc-quota').textContent = api.preview ? '静态预览 · 演示抽奖' : `剩余 ${next.remaining} 次 · 已抽 ${next.used} / 总额度 ${next.total}`;
    const jade = $('.arc-jade');
    jade.hidden = api.preview;
    jade.textContent = {
      none: '御印保底 · 未激活',
      pending: '御印保底 · 若还未抽到神秘大奖，最后一次必出',
      fulfilled: '御印保底 · 已兑现',
    }[next.jade];
  }

  function showMachine(collected = false) {
    ticket = null;
    slip = 0;
    index.hidden = false;
    ticketView.hidden = true;
    paint();
    if (!hasDraws()) setState('empty', collected ? '票已收好，剩余 0 次' : '剩余 0 次，可查看中奖背包', '暂无抽奖次数');
    else setState('idle', collected ? '票已收好，已存入中奖背包' : '机台就绪', collected ? '再抽一张' : '抽一张票');
  }

  function focusMachine() {
    const control = [button, historyButton, closeButton].find(control => !control.disabled);
    control?.focus({ preventScroll: true });
  }

  const isWishLive = session => wishSession === session && !disposed && dialog.open && wishDialog.open;

  function updateWishInput() {
    // maxlength 按 UTF-16 计数；许愿上限按 Unicode 码点计算。
    const count = Array.from(wishText.value).length;
    wishCount.textContent = `${count} / ${wishMax} 字${count > wishMax ? '（超出上限）' : ''}`;
    wishText.setAttribute('aria-invalid', String(count > wishMax));
    wishSubmit.disabled = wishText.readOnly || count > wishMax || !wishText.value.trim();
  }

  function displayWish(session, wish, notice = '') {
    session.wish = wish;
    session.updateHistory?.(wish);
    const rejected = wish.status === 'rejected';
    const editable = wish.status === 'unsubmitted' || rejected;
    wishStatus.textContent = notice ? `${notice} ${wishLabels[wish.status]}` : wishLabels[wish.status];
    wishReason.hidden = !rejected || !wish.reason;
    wishReason.textContent = wishReason.hidden ? '' : `驳回原因：${wish.reason}`;
    wishCopy.hidden = editable || !wish.text;
    wishCopy.textContent = wishCopy.hidden ? '' : wish.text;
    wishForm.hidden = !editable;
    const retry = wishRequests.get(session.id);
    // 网络失联时保留同版本草稿；审核版本变化后只预填服务端的最新内容。
    wishText.value = editable && retry?.version === wish.version && retry.epoch === session.epoch
      ? retry.text : rejected ? wish.text ?? '' : '';
    wishText.readOnly = false;
    wishSubmit.textContent = rejected ? '重新提交' : '提交愿望';
    wishClose.textContent = editable ? '稍后填写' : '关闭';
    wishRetry.hidden = true;
    updateWishInput();
  }

  function showWish(row, { opener, updateHistory, wish } = {}) {
    if (disposed || !dialog.open || wishSession || api.preview || row.prizeId !== 'luck') return;
    const session = wishSession = { id: row.id, epoch: data.epoch, opener, updateHistory };
    $('.arc-wish-serial').textContent = formatSerial(row.number);
    wishForm.hidden = wishReason.hidden = wishCopy.hidden = wishRetry.hidden = true;
    wishDialog.showModal();
    if (wish) {
      displayWish(session, wish);
      wishText.focus({ preventScroll: true });
    } else void loadWish(session);
  }

  function closeWish() {
    const session = wishSession;
    if (!session) return;
    wishSession = undefined;
    wishDialog.close();
    if (session.opener?.isConnected && historyOpen) session.opener.focus({ preventScroll: true });
    else focusMachine();
  }

  async function loadWish(session, conflict = session.conflict) {
    if (!isWishLive(session) || session.busy) return;
    session.busy = true;
    session.conflict = conflict;
    session.wish = undefined;
    wishStatus.textContent = conflict ? '正在同步最新许愿状态…' : '正在读取许愿状态…';
    wishForm.hidden = wishReason.hidden = wishCopy.hidden = wishRetry.hidden = true;
    wishClose.textContent = session.opener ? '返回背包' : '稍后填写';
    wishStatus.focus({ preventScroll: true });
    try {
      // 提交期间可以离开；重开同一张票时先等上次写入结束，再读取最新状态。
      const write = wishWrites.get(session.id);
      if (write) {
        await write.catch(() => {});
        if (!isWishLive(session)) return;
      }
      const { wish } = await api.getWish(session.id);
      if (!isWishLive(session)) return;
      // 只同步许愿请求的版本，不改写机台上的待领票或抽奖状态。
      const editable = wish.status === 'unsubmitted' || wish.status === 'rejected';
      const epoch = conflict && editable ? (await api.state()).epoch : session.epoch;
      if (!isWishLive(session)) return;
      session.epoch = epoch;
      session.conflict = false;
      displayWish(session, wish, conflict ? '许愿状态已更新。' : '');
      if (!wishForm.hidden && !conflict && document.activeElement === wishStatus) wishText.focus({ preventScroll: true });
    } catch (error) {
      if (!isWishLive(session)) return;
      wishStatus.textContent = error.status === 404 ? '这张票根已不可用。' : '无法读取许愿状态，请重试。';
      wishRetry.hidden = error.status === 404;
    } finally { session.busy = false; }
  }

  async function promptWish(row) {
    if (api.preview || row.prizeId !== 'luck' || promptedWishes.has(row.id)) return;
    promptedWishes.add(row.id);
    const epoch = data.epoch;
    const canPrompt = () => !disposed && dialog.open && state === 'issued' && ticket?.id === row.id && data.epoch === epoch;
    try {
      const { wish } = await api.getWish(row.id);
      if (canPrompt() && wish.status === 'unsubmitted') showWish(row, { wish });
    } catch {
      // 查不到提交状态时不猜测；先让来宾收票，之后可从背包重试。
      if (canPrompt()) setState('issued', '暂时无法读取许愿状态，收票后可从中奖背包重试。', '收下这张票');
    }
  }

  async function submitWish(event) {
    event.preventDefault();
    const session = wishSession;
    if (!session?.wish || session.busy || !isWishLive(session) || wishForm.hidden || wishSubmit.disabled) return;
    const text = wishText.value.trim();
    if (!text || Array.from(text).length > wishMax) return;
    const { epoch, wish: { version } } = session;
    let body = wishRequests.get(session.id);
    if (body?.text !== text || body.version !== version || body.epoch !== epoch) {
      body = { epoch, version, requestId: makeDrawRequestId(), text };
      wishRequests.set(session.id, body);
    }
    session.busy = true;
    wishText.readOnly = true;
    updateWishInput();
    wishStatus.textContent = '正在提交愿望…';
    wishStatus.focus({ preventScroll: true });
    const clearRequest = () => { if (wishRequests.get(session.id) === body) wishRequests.delete(session.id); };
    const write = api.submitWish(session.id, body);
    wishWrites.set(session.id, write);
    try {
      const { wish } = await write;
      clearRequest();
      if (isWishLive(session)) displayWish(session, wish, '愿望已发送。');
    } catch (error) {
      const stale = error.status === 409 || error.status === 404;
      if (stale) clearRequest();
      if (!isWishLive(session)) return;
      if (stale) {
        session.busy = false;
        await loadWish(session, true);
      } else {
        wishText.readOnly = false;
        wishSubmit.textContent = '重试提交';
        wishStatus.textContent = '未能确认提交结果，请重试。';
        updateWishInput();
      }
    } finally {
      if (wishWrites.get(session.id) === write) wishWrites.delete(session.id);
      session.busy = false;
    }
  }

  const prizeShow = createPrizeShow(dialog, {
    signal,
    onLock(value) {
      showOpen = value;
      if (value) dialog.scrollTop = 0;
      syncControls();
    },
    onDone() {
      if (disposed || !dialog.open || !ticket) return;
      setState('issued', `已出票：${ticket.title}`, '收下这张票');
      focusMachine();
      void promptWish(ticket);
    },
  });

  function revealTicket(restored) {
    spin = null;
    press = 0;
    slip = pulse = 1;
    sound.whirr(0);
    const position = pool.findIndex(prize => prize.id === ticket.prizeId);
    if (position >= 0) phases.fill(position);
    paint();
    paintTicketIcon();
    $('.arc-serial').textContent = formatSerial(ticket.number);
    $('.arc-ticket h3').textContent = ticket.title;
    $('.arc-ticket p').textContent = ticket.content;
    $('.arc-ticket-tail').textContent = ticket.tail;
    ticketView.hidden = false;
    index.hidden = true;
    setState('issued', `${restored ? '已恢复待领票' : '已出票'}：${ticket.title}`, '收下这张票');
    if (!prizeShow.start(ticket, { content: data.content, restored })) focusMachine();
  }

  function animate(time) {
    frame = 0;
    if (!spin || disposed || !dialog.open) return;
    const elapsed = time - spin.time, compact = motion.matches;
    press = compact ? 0 : Math.max(0, Math.sin(Math.PI * Math.min(1, elapsed / 510)));
    pulse = compact ? 1 : (1 + Math.sin(elapsed / 180)) * .5;
    let ending = 0, fastest = 0;
    for (let i = 0; i < 3; i++) {
      const duration = compact ? 80 + i * 65 : 1150 + i * 345;
      ending = duration;
      const progress = Math.min(1, Math.max(0, elapsed / duration));
      const before = Math.floor(phases[i]);
      phases[i] = spin.from[i] + (spin.to[i] - spin.from[i]) * (1 - (1 - progress) ** 2);
      if (Math.floor(phases[i]) !== before) sound.ratchet(i);
      fastest = Math.max(fastest, 1 - progress);
      if (progress === 1 && !spin.stopped[i]) {
        spin.stopped[i] = true;
        sound.tick(ticket.prizeId === 'luck' ? 70 + i * 18 : 190 + i * 50);
      }
    }
    sound.whirr(compact ? 0 : fastest * .9);
    slip = Math.max(0, Math.min(1, (elapsed - ending) / (compact ? 60 : 430)));
    if (slip === 1) { sound.tick(350, .09); revealTicket(false); }
    else { paint(); frame = requestAnimationFrame(animate); }
  }

  async function refresh(reconciling = false) {
    setState(reconciling ? 'reconciling' : 'loading', '正在读取票务状态…', '正在连接');
    try {
      const next = await api.state();
      if (disposed || !dialog.open) return;
      applyState(next);
      if (ticket && ticket.id !== next.pending?.id) clearPrizeShow(ticket.id);
      ticket = next.pending;
      if (ticket) revealTicket(true);
      else { showMachine(); focusMachine(); }
    } catch (error) {
      if (disposed || !dialog.open) return;
      setState('refresh-error', error.status ? error.message : '暂时无法读取票务状态，请重试。', '重新连接');
      focusMachine();
    }
  }

  async function pull() {
    if (locked || historyOpen || !dialog.open || !['idle', 'draw-error'].includes(state) || !hasDraws()) return;
    drawRequestId ??= makeDrawRequestId();
    setState('drawing', '正在请求开奖…', '正在开奖');
    sound.clunk();
    try {
      const next = await api.draw(data.epoch, drawRequestId);
      if (disposed || !dialog.open) return;
      drawRequestId = undefined;
      applyState(next);
      ticket = next.pending;
      // 幂等重试可能拿到已被另一标签页收走的票。仅当前待领票需要演出和收票。
      if (!ticket) { showMachine(true); focusMachine(); return; }
      if (ticket.id !== next.ticket.id) { revealTicket(true); return; }
      const position = pool.findIndex(prize => prize.id === ticket.prizeId);
      if (position < 0) { revealTicket(false); return; }
      setState('spinning', '滚轮转动中', '正在出票');
      sound.whirr(1);
      spin = { time: performance.now(), from: phases.slice(), to: phases.map((phase, i) => stopPhase(phase, position, pool.length, 2 + i)), stopped: [false, false, false] };
      frame = requestAnimationFrame(animate);
    } catch (error) {
      if (disposed || !dialog.open) return;
      if (error.status === 409) { drawRequestId = undefined; await refresh(true); return; }
      // 网络中断时结果可能已经写入，重试本次抽奖沿用同一个幂等键。
      setState('draw-error', error.status ? error.message : '尚未确认开奖结果，请重试本次抽奖。', '重试本次抽奖');
      focusMachine();
    }
  }

  async function claim() {
    if (!ticket || showOpen || wishSession || !['issued', 'claim-error'].includes(state)) return;
    const id = ticket.id;
    setState('claiming', '正在收票…', '正在收票');
    try {
      const next = await api.claim(data.epoch, id);
      if (disposed || !dialog.open) return;
      applyState(next);
      clearPrizeShow(id);
      ticket = next.pending;
      if (ticket) revealTicket(true);
      else { showMachine(true); focusMachine(); }
    } catch (error) {
      if (disposed || !dialog.open) return;
      if (error.status === 409 || error.status === 404) { await refresh(); return; }
      const reason = error.status ? `（HTTP ${error.status}）` : '';
      const retry = [401, 403].includes(error.status) ? '请重新验证来宾身份后返回机台。' : '请重试。';
      setState('claim-error', `收票未确认${reason}，票根已保留。${retry}`, '重试收票');
      focusMachine();
    }
  }

  function action() {
    if (state === 'refresh-error') void refresh();
    else if (ticket) void claim();
    else void pull();
  }

  function historyRow(row) {
    const item = document.createElement('li'), details = document.createElement('details');
    const heading = document.createElement('summary'), title = document.createElement('strong'), number = document.createElement('span');
    const body = document.createElement('div'), text = document.createElement('p'), tail = document.createElement('p');
    number.textContent = formatSerial(row.number);
    title.textContent = row.title;
    text.textContent = row.content;
    tail.textContent = row.tail;
    heading.append(number, title);
    body.append(text, tail);
    const date = new Date(row.createdAt);
    if (!Number.isNaN(date.valueOf())) {
      const time = document.createElement('time');
      time.dateTime = date.toISOString();
      time.textContent = date.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
      body.append(time);
    }
    if (!api.preview && row.prizeId === 'luck') {
      const section = document.createElement('section'), status = document.createElement('strong');
      const reason = document.createElement('p'), open = document.createElement('button');
      section.className = 'arc-history-wish';
      open.type = 'button';
      function updateHistory(wish) {
        const state = wish?.status ?? 'unsubmitted';
        status.textContent = `许愿：${wishLabels[state]}`;
        reason.hidden = state !== 'rejected' || !wish.reason;
        reason.textContent = reason.hidden ? '' : `驳回原因：${wish.reason}`;
        open.textContent = { unsubmitted: '填写愿望', rejected: '修改愿望' }[state] ?? '查看愿望';
        open.setAttribute('aria-label', `${open.textContent} · ${formatSerial(row.number)}`);
      }
      updateHistory(row.wish);
      listen(open, 'click', () => {
        if (historyOpen) showWish(row, { opener: open, updateHistory });
      });
      section.append(status, reason, open);
      body.append(section);
    }
    details.append(heading, body);
    item.append(details);
    return item;
  }

  async function loadHistory() {
    if (!historyOpen || more.disabled) return;
    const version = historyVersion;
    const moveFocus = document.activeElement === more;
    more.disabled = true;
    historyStatus.textContent = '正在读取票根…';
    try {
      const { tickets, hasMore } = await api.history(nextHistoryPage);
      if (disposed || version !== historyVersion) return;
      let firstNew;
      for (const row of tickets) {
        if (historyIds.has(row.id)) continue;
        historyIds.add(row.id);
        const item = historyRow(row);
        historyList.append(item);
        firstNew ??= item.querySelector('summary');
      }
      nextHistoryPage++;
      historyStatus.textContent = historyIds.size ? `已显示 ${historyIds.size} 张票根` : '背包里还没有票根';
      more.hidden = !hasMore;
      more.textContent = '加载更多';
      if (moveFocus && [more, document.body].includes(document.activeElement)) (firstNew ?? $('#arc-history-title')).focus();
    } catch {
      if (disposed || version !== historyVersion) return;
      historyStatus.textContent = '暂时无法读取背包，请重试。';
      more.hidden = false;
      more.textContent = '重试读取';
    } finally {
      if (!disposed && version === historyVersion) {
        more.disabled = false;
        if (moveFocus && !more.hidden && document.activeElement === document.body) more.focus();
      }
    }
  }

  function openHistory() {
    if (locked || historyOpen || !data || state === 'loading') return;
    historyOpen = true;
    historyVersion++;
    nextHistoryPage = 0;
    historyIds.clear();
    historyList.replaceChildren();
    more.hidden = true;
    more.disabled = false;
    history.hidden = false;
    syncControls();
    $('#arc-history-title').focus({ preventScroll: true });
    void loadHistory();
  }

  function closeHistory() {
    historyOpen = false;
    historyVersion++;
    history.hidden = true;
    syncControls();
    historyButton.focus({ preventScroll: true });
  }

  function dismiss() {
    if (wishSession) { closeWish(); return; }
    if (historyOpen) { closeHistory(); return; }
    if (locked) return;
    dialog.close();
    cleanup();
  }

  function cleanup() {
    if (disposed) return;
    disposed = true;
    if (active === dialog) active = null;
    life.abort();
    cancelAnimationFrame(frame);
    sound.close();
    gl?.close();
    dialog.remove();
    links.forEach(link => link.remove());
    if (locked) onLock(false);
    if (opener?.isConnected && !document.querySelector('dialog[open]')) opener.focus?.({ preventScroll: true });
    onClose();
  }

  listen(dialog, 'close', cleanup);
  listen(dialog, 'cancel', event => { event.preventDefault(); dismiss(); });
  listen(closeButton, 'click', dismiss);
  listen(button, 'click', action);
  listen(historyButton, 'click', openHistory);
  listen($('.arc-history-close'), 'click', closeHistory);
  listen(wishDialog, 'cancel', event => { event.stopPropagation(); event.preventDefault(); closeWish(); });
  listen(wishClose, 'click', closeWish);
  listen(wishRetry, 'click', () => void loadWish(wishSession));
  listen(wishText, 'input', updateWishInput);
  listen(wishForm, 'submit', event => void submitWish(event));
  listen(more, 'click', () => void loadHistory());
  listen(dialog, 'keydown', event => {
    if (wishSession || historyOpen || showOpen || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target === stage && gl && !locked) {
      if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault();
        gl.orbitBy(event.key === 'ArrowLeft' ? -.18 : .18, 0);
        return;
      }
      if (['+', '=', '-'].includes(event.key)) {
        event.preventDefault();
        gl.zoomBy(event.key === '-' ? 1 / 1.16 : 1.16);
        return;
      }
    }
    if (event.target === button && event.repeat && [' ', 'Enter'].includes(event.key)) event.preventDefault();
    if (!locked && event.key === 'ArrowDown' && [button, stage].includes(event.target) && ['idle', 'draw-error'].includes(state)) {
      event.preventDefault();
      if (!event.repeat) void pull();
    }
  });

  // 两指会取消拉杆手势。失去指针捕获或浏览器取消手势时也不能误出票。
  const pointers = new Map();
  let gesture, pinchBase;
  listen(stage, 'pointerdown', event => {
    if (locked || event.button !== 0 || pointers.size >= 2) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    stage.setPointerCapture(event.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchBase = Math.hypot(a.x - b.x, a.y - b.y);
      gesture = null;
      return;
    }
    const { left, width } = stage.getBoundingClientRect();
    const lever = !gl || event.clientX - left > width * .62;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, used: false, lever };
  });
  listen(stage, 'pointermove', event => {
    if (locked || !pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchBase > 0 && distance > 0) gl?.zoomBy(Math.min(1.25, Math.max(.8, distance / pinchBase)));
      pinchBase = distance;
      return;
    }
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
    if (!gesture.lever && Math.abs(dx) + Math.abs(dy) > 2) {
      gl?.orbitBy(dx * .0062, -dy * .0045);
      stage.classList.add('orbiting');
    }
    if (gesture.lever && !gesture.used && event.clientY - gesture.y > 28 && Math.abs(event.clientX - gesture.x) < 55) {
      gesture.used = true;
      void pull();
    }
  });
  function endPointer(event) {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchBase = null;
    stage.classList.remove('orbiting');
    if (gesture?.id !== event.pointerId) return;
    if (event.type === 'pointerup' && !gesture.used && gesture.lever && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 14) void pull();
    gesture = null;
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) listen(stage, type, endPointer);
  listen(stage, 'wheel', event => {
    if (!gl || locked) return;
    event.preventDefault();
    gl.zoomBy(Math.exp(-event.deltaY * .0011));
  }, { passive: false });

  try { dialog.showModal(); } catch (error) { cleanup(); throw error; }
  active = dialog;
  void refresh();
  return dialog;
}
