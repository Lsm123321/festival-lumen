import { photoMotion, PhotoGrip } from './photo-viewer.js';
import { createCeremony } from './ceremony.js';
import { createWishPicker, normalizeWishes } from './wishes.js';
import { GestureController } from './gestures.js';
import { ParticleButterfly } from './butterfly.js';

const $ = id => document.getElementById(id);
const entry = new URLSearchParams(location.search);
const fromPack = entry.has('pack') && window.parent !== window;
if (fromPack) {
  const back = document.querySelector('.card-mark');
  back.addEventListener('click', event => {
    event.preventDefault();
    window.parent.postMessage('lumen-return-to-pack', location.origin);
  });
  back.lastChild.textContent = '返回抽卡';
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const butterfly = new ParticleButterfly({ reducedMotion });
const title = $('hero-title');
const salutation = title.querySelector('.salutation');
const note = document.querySelector('.hand-note');
const dedication = $('dedication-message');
const wishDisplay = $('current-wish');
const editor = $('personalize-open');
const defaults = {
  title: salutation.textContent,
  note: note.textContent,
  message: dedication.textContent,
  wish: wishDisplay.textContent,
  documentTitle: document.title,
};
const nonempty = value => typeof value === 'string' ? value.trim() : '';
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
let source = fromPack ? 'managed' : 'pending', request, pendingSettings, content = {};
let wishes = [], pickWish = createWishPicker();
let scene, mode = 'cake', busy = false, uploading = false, photoIndex = 0, toastTimer;
function toast(message, duration = 4200) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, duration);
}
function localMessage() {
  try { return nonempty(JSON.parse(localStorage.getItem('birthday-universe'))?.message).slice(0, 120); }
  catch { return ''; }
}
function applySettings({ content: nextContent = {}, message = '' } = {}) {
  content = nextContent;
  const heading = nonempty(content.birthdayTitle) || defaults.title;
  title.setAttribute('aria-label', heading);
  salutation.textContent = salutation.dataset.text = heading;
  document.title = heading === defaults.title ? defaults.documentTitle : `${heading} · 一封星光来信`;
  note.textContent = nonempty(content.birthdayNote) || defaults.note;
  dedication.textContent = message || nonempty(content.birthdayDedication) || defaults.message;
  editor.hidden = source !== 'standalone';
  if (editor.hidden && $('personalize-dialog').open) $('personalize-dialog').close();

  const nextWishes = normalizeWishes(content.wishes);
  if (nextWishes.length !== wishes.length || nextWishes.some((wish, index) => wish !== wishes[index])) {
    wishes = nextWishes;
    pickWish = createWishPicker(Math.random, wishes);
    wishDisplay.textContent = wishes.length ? pickWish() : defaults.wish;
    $('floating-wishes').replaceChildren();
  }
}
function receiveSettings(nextSource, settings) {
  source = nextSource;
  // 演出中收到的新设置留到退场，避免同一轮许愿切换文案。
  if (busy) pendingSettings = settings;
  else applySettings(settings);
}
async function refreshSettings() {
  if (request) return;
  if (!/^https?:$/.test(location.protocol)) {
    receiveSettings('standalone', { message: localMessage() });
    return;
  }

  const controller = request = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch('/api/me', {
      method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
    });
    if (request !== controller) return;
    if ([401, 403].includes(response.status)) {
      receiveSettings('managed', {});
    } else if (source !== 'managed' && (response.status === 404 ||
        (response.ok && response.headers.get('content-type')?.includes('text/html')))) {
      receiveSettings('standalone', { message: localMessage() });
    } else if (response.ok) {
      const data = await response.json();
      if (request !== controller) return;
      receiveSettings('managed', {
        content: isObject(data?.settings?.content) ? data.settings.content : {},
        message: data?.role === 'admin' ? '' : nonempty(data?.profile?.message),
      });
    } else {
      receiveSettings(source, { message: source === 'standalone' ? localMessage() : '' });
    }
  } catch {
    if (request === controller) receiveSettings(source, { message: source === 'standalone' ? localMessage() : '' });
  } finally {
    clearTimeout(timeout);
    if (request === controller) request = null;
  }
}
function cancelSettingsRefresh() {
  request?.abort(); request = null;
}

editor.addEventListener('click', () => {
  if (source !== 'standalone') return;
  $('message-input').value = dedication.textContent;
  $('personalize-dialog').showModal(); butterfly.setActive(false);
});
$('personalize-form').addEventListener('submit', event => {
  event.preventDefault();
  if (source !== 'standalone') return;
  const message = nonempty($('message-input').value).slice(0, 120) || defaults.message;
  applySettings({ message });
  let stored = true; try { localStorage.setItem('birthday-universe', JSON.stringify({ message })); } catch { stored = false; }
  $('personalize-dialog').close(); toast(stored ? '留言已保存。' : '留言已更新，但当前浏览器不能保存。');
});
document.querySelectorAll('[data-close]:not([data-close="photo-dialog"])').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
document.querySelectorAll('dialog:not(#photo-dialog)').forEach(dialog => {
  dialog.addEventListener('click', event => {
    const rect = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
  });
  dialog.addEventListener('close', () => butterfly.setActive(!busy && !document.querySelector('dialog[open]')));
});

function ready() { if (scene) return true; toast('星空还在加载，请稍等片刻。'); return false; }
function setMode(next) {
  if (!ready() || busy) return;
  mode = next; scene.setMode(next); $('experience').dataset.mode = next;
  $('countdown-caption').hidden = true;
  ['cake', 'cloud'].forEach(name => { $(`mode-${name}`).classList.toggle('active', name === next); $(`mode-${name}`).setAttribute('aria-pressed', String(name === next)); });
  $('scene-label').textContent = next === 'cake' ? '生日蛋糕' : scene.photos.userCount ? '相册' : '还没放照片 · 风景示意图';
  $('scene-hint').textContent = next === 'cake' ? '拖动可以转一转蛋糕' : '拖动旋转，点照片放大';
  $('scene-container').setAttribute('aria-label', next === 'cake' ? '可以拖动旋转的草莓粒子生日蛋糕' : '可拖动旋转的照片星云，按 Enter 打开第一张照片');
}
$('mode-cake').addEventListener('click', () => setMode('cake'));
$('mode-cloud').addEventListener('click', () => setMode('cloud'));

function addFloatingWish(text = pickWish()) {
  const host = $('floating-wishes');
  if (host.children.length >= 6) host.firstElementChild.remove();
  const bubble = document.createElement('button'); bubble.type = 'button'; bubble.className = 'floating-wish';
  bubble.textContent = `✧  ${text}`; bubble.tabIndex = -1;
  bubble.style.left = `${5 + Math.random() * 40}%`; bubble.style.bottom = `${5 + Math.random() * 28}%`;
  bubble.addEventListener('click', () => { bubble.textContent = `✧  ${pickWish()}`; });
  host.appendChild(bubble); setTimeout(() => bubble.remove(), reducedMotion ? 4500 : 7100);
}
$('next-wish').addEventListener('click', () => { const wish = pickWish(); $('current-wish').textContent = wish; addFloatingWish(wish); });
// 只在主动抽取时显示祝福，开场和歌曲留给蛋糕与星云。

function setBusy(value) {
  busy = value;
  for (const id of ['mode-cake', 'mode-cloud', 'make-wish', 'upload-open', 'memory-open']) $(id).disabled = value;
  butterfly.setActive(!value && !document.querySelector('dialog[open]'));
  $('wish-button-label').textContent = value ? '让愿望慢慢发光…' : '闭上眼，许个愿';
  if (!value && pendingSettings) {
    applySettings(pendingSettings);
    pendingSettings = null;
  }
}
let lastPhoto=null;
const grip=new PhotoGrip();
const viewer=photoMotion($('photo-dialog'),()=>scene,()=>photoIndex,step=>showPhoto(photoIndex+step),reducedMotion);
const ceremony = createCeremony({ getScene: () => scene,
  getContent: () => content,
  getPhoto: () => lastPhoto || scene?.photos.entries.find(e=>!e.demo) || null,
  onBusy: setBusy, resetCake: () => setMode('cake'), toast, reducedMotion });
function makeWish() {
  if (request) { toast('生日祝福正在加载，请稍等片刻。'); return; }
  if (ready() && !busy && !uploading && !document.querySelector('dialog[open]')) ceremony.start();
}
$('make-wish').addEventListener('click', makeWish);

function showPhoto(index) {
  if (!scene || busy || uploading || viewer.closing || !scene.photos.entries.length) return;
  const wasOpen=$('photo-dialog').open, direction=index>=photoIndex?1:-1;
  photoIndex = (index + scene.photos.entries.length) % scene.photos.entries.length;
  const entry = scene.photos.entries[photoIndex];
  if(!entry.demo) lastPhoto=entry;
  scene.photoViewing=true;scene.photos.cards.forEach((card,i)=>{card.visible=i!==photoIndex;});
  butterfly.setActive(false);
  $('focused-image').src = entry.url; $('focused-image').alt = entry.demo ? `${entry.title} · 原创示意插画` : entry.title;
  $('photo-position').textContent = `${String(photoIndex + 1).padStart(2, '0')} / ${String(scene.photos.entries.length).padStart(2, '0')}`;
  $('photo-title').textContent = entry.demo ? `${entry.title} · 示意图` : entry.title || '照片';
  $('photo-wish').textContent = entry.demo ? '添加照片后，会替换这些示意图。' : '';
  if (!wasOpen) $('photo-dialog').showModal();
  void viewer.enter(wasOpen,direction);
}
$('photo-dialog').addEventListener('close', () => {if(scene){scene.photos.cards.forEach(card=>card.visible=true);scene.photoViewing=false;scene.idleUntil=scene.elapsed+2;}butterfly.setActive(!busy);});
$('photo-prev').addEventListener('click', () => showPhoto(photoIndex - 1));
$('photo-next').addEventListener('click', () => showPhoto(photoIndex + 1));
$('photo-dialog').addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') { event.preventDefault(); showPhoto(photoIndex - 1); }
  if (event.key === 'ArrowRight') { event.preventDefault(); showPhoto(photoIndex + 1); }
});
function requestPhotos() { if (ready() && !busy && !uploading) $('photo-input').click(); }
$('upload-open').addEventListener('click', requestPhotos);
$('memory-open').addEventListener('click', () => {
  if (scene?.photos.userCount) { setMode('cloud'); $('experience').scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' }); }
  else requestPhotos();
});
$('photo-input').addEventListener('change', async event => {
  const files = Array.from(event.target.files || []); event.target.value = '';
  if (!files.length || !scene || uploading) return;
  uploading = true; $('upload-open').disabled = true; $('memory-open').disabled = true;
  try {
    const result = await scene.addPhotos(files);
    if (result.added) {
      $('photo-count').textContent = `共 ${result.total} 张照片`;
      const preview = $('memory-preview'); preview.replaceChildren(); preview.classList.add('has-photos');
      scene.photos.entries.slice(-2).forEach(entry => { const img = document.createElement('img'); img.src = entry.url; img.alt = entry.title; preview.appendChild(img); });
      setMode('cloud'); $('experience').scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
    }
    toast([result.added ? `已添加 ${result.added} 张照片，刷新页面后不会保留。` : '', result.errors[0]].filter(Boolean).join(' '), result.errors.length ? 6500 : 4200);
  } catch (error) { toast(`照片处理失败：${error.message}`); }
  finally { uploading = false; $('upload-open').disabled = busy; $('memory-open').disabled = busy; }
});

const gestures = new GestureController({
  video: $('gesture-video'),
  onStatus({ state, message }) {
    const active = state === 'active', loading = state === 'loading';
    const justActivated = active && !$('gesture-toggle').classList.contains('is-active');
    $('gesture-toggle').classList.toggle('is-active', active);
    $('gesture-toggle').setAttribute('aria-pressed', String(active || loading));
    $('gesture-button-label').textContent = active ? '手势已开启' : loading ? '取消开启' : '开启手势';
    $('camera-preview').hidden = !(active || loading); $('gesture-status').textContent = message;
      if (!active) { $('gesture-pointer').hidden = true; butterfly.clearHand(); }
    if (state === 'error') toast(message, 7000);
    if (justActivated) toast('试着张开手掌，让回忆散成星空。');
  },
  onGesture({ type, rotation, pointer, shape, now }) {
    if(type==='sample'){if(!shape)butterfly.clearHand();if(grip.sample(shape,now,$('photo-dialog').open))void viewer.leave();return;}
    if(grip.needRelease || document.querySelector('dialog[open]'))return;
    if (type === 'pinch' && ceremony.armed) { ceremony.extinguish(); return; }
    if (type === 'rotate' && pointer) {
      const rect = $('scene-container').getBoundingClientRect();
      const x = rect.left + pointer.x * rect.width, y = rect.top + pointer.y * rect.height;
      butterfly.setHandTarget(x,y);
      window.dispatchEvent(new CustomEvent('birthday:pointer',{detail:{x,y}}));
    }
    if (!scene || busy) return;
    if (type === 'rotate') {
      scene.setGestureRotation(rotation);
      if (pointer) { $('gesture-pointer').hidden = false; $('gesture-pointer').style.left = `${pointer.x * 100}%`; $('gesture-pointer').style.top = `${pointer.y * 100}%`; }
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (type === 'fist') setMode('cake');
    if (type === 'open') setMode('cloud');
    if (type === 'pinch') { if (mode === 'cloud' && pointer) { if (scene.selectNormalized(pointer) < 0) toast('把光圈移到照片上，再捏合指尖。'); } else makeWish(); }
  }
});
$('gesture-toggle').addEventListener('click', async () => {
  if (!ready()) return;
  if (gestures.active || gestures.starting) gestures.stop();
  else { try { await gestures.start(); } catch { /* 具体错误由 onStatus 向用户说明。 */ } }
});
$('camera-close').addEventListener('click', () => gestures.stop());

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ceremony.finish(); if (gestures.active || gestures.starting) gestures.stop(); }
  else void refreshSettings();
});
window.addEventListener('pageshow', event => { if (event.persisted) void refreshSettings(); });
window.addEventListener('pagehide', event => {
  cancelSettingsRefresh();
  gestures.stop(); ceremony.finish();
  if (event.persisted) {
    // 返回缓存页时先显示默认文案，不把上一位来宾的题赠留在恢复画面里。
    if (source !== 'standalone') applySettings();
    return;
  }
  clearTimeout(toastTimer); ceremony.dispose(); scene?.dispose(); gestures.dispose(); butterfly.dispose();
});
void refreshSettings();

if ('IntersectionObserver' in window && !reducedMotion) {
  document.body.classList.add('js-reveal');
  const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('visible'); observer.unobserve(entry.target); } }), { threshold: .08 });
  document.querySelectorAll('.reveal').forEach(element => observer.observe(element));
}
function showSceneError(message) {
  ceremony.finish();
  $('scene-loader').hidden = false; $('scene-loader').classList.add('is-error');
  $('loading-message').textContent = message; $('reload-scene').hidden = false;
}
$('reload-scene').addEventListener('click', () => location.reload());
const loadingTimeout = setTimeout(() => { if (!scene) showSceneError('星空资源加载较慢，请检查网络后重新加载。文字祝福和定制仍可使用。'); }, 22000);
try {
  const { BirthdayScene } = await import('./scene.js');
  scene = new BirthdayScene($('scene-container'), { onPhoto: showPhoto, onError: showSceneError, reducedMotion });
  $('scene-loader').hidden = true;
  if (fromPack && entry.get('view') === 'cloud') setMode('cloud');
} catch (error) {
  console.error('Birthday scene initialization failed:', error);
  showSceneError('暂时无法点亮 3D 星空。请检查网络，并使用支持 WebGL 的现代浏览器重新打开。');
} finally { clearTimeout(loadingTimeout); }
