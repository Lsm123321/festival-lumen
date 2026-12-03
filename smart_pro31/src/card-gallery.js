const motion = matchMedia('(prefers-reduced-motion: reduce)');
const OPEN_DELAY = 260;
const TEAR_THRESHOLD = .62;

let opening = null;
let timer;
const resetters = [];

function reset() {
  clearTimeout(timer);
  opening?.classList.remove('is-opening');
  opening = null;
  resetters.forEach(resetDrag => resetDrag());
}

function open(gift, link) {
  if (opening) return;
  opening = gift;
  gift.classList.add('is-opening');
  timer = setTimeout(() => location.assign(link.href), OPEN_DELAY);
}

for (const gift of document.querySelectorAll('[data-gift]')) {
  const link = gift.querySelector('.gift-link');
  const strip = gift.querySelector('[data-tear]');
  let drag;
  let suppressClick = false;

  function setProgress(progress) {
    gift.style.setProperty('--tear-fill', `${progress * 100}%`);
    gift.style.setProperty('--tear-lift', `${progress * 22}px`);
    gift.style.setProperty('--tear-label', `${progress * 26}px`);
  }

  function resetDrag() {
    const pointer = drag?.pointer;
    drag = null;
    if (pointer !== undefined && strip.hasPointerCapture(pointer)) strip.releasePointerCapture(pointer);
    gift.classList.remove('is-dragging');
    setProgress(0);
  }

  function syncMotion() {
    resetDrag();
    strip.hidden = motion.matches;
  }

  syncMotion();
  motion.addEventListener('change', syncMotion);
  resetters.push(() => { suppressClick = false; resetDrag(); });

  link.addEventListener('click', event => {
    // 键盘激活和带修饰键的操作保留原生链接行为。
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.detail === 0 || motion.matches) return;
    event.preventDefault();
    open(gift, link);
  });

  strip.addEventListener('click', event => {
    if (event.detail && suppressClick) return;
    if (event.detail === 0 || motion.matches) link.click();
    else open(gift, link);
  });

  strip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || opening || motion.matches) return;
    suppressClick = false;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, travel: Math.max(44, strip.clientWidth * .72) };
    strip.setPointerCapture(event.pointerId);
    gift.classList.add('is-dragging');
  });

  function readDrag(event) {
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (Math.hypot(x, y) > 6) suppressClick = true;
    return x > Math.abs(y) ? Math.min(x / drag.travel, 1) : 0;
  }

  strip.addEventListener('pointermove', event => {
    if (event.pointerId === drag?.pointer) setProgress(readDrag(event));
  });
  strip.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.pointer) return;
    const complete = readDrag(event) >= TEAR_THRESHOLD;
    resetDrag();
    if (complete) open(gift, link);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    strip.addEventListener(type, event => {
      if (event.pointerId !== drag?.pointer) return;
      suppressClick = true;
      resetDrag();
    });
  }
}

// 返回收藏册时清除上一次转场，让浏览器缓存中的卡片也能再次打开。
window.addEventListener('pagehide', reset);
window.addEventListener('pageshow', reset);
