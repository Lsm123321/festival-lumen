const STYLE_ID = 'letter-sequence-style';
const DUST_COUNT = 72;
const ACTIVE_PHASES = new Set(['arrive', 'write', 'hold', 'dissolve']);

export const LETTER_MESSAGE = '愿你新的一岁，\n有热汤暖胃，有晚风解乏。\n忙碌有收获，平凡有亮光。\n生日快乐，愿你尽情向前。';

const clamp01 = value => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
const smooth = value => {
  const f = clamp01(value);
  return f * f * (3 - 2 * f);
};

// Array.from 以 Unicode 码点切分，蛋糕等 emoji 不会被从代理对中间截断。
export function typedLetterText(text, fraction) {
  const characters = Array.from(String(text ?? ''));
  const count = Math.floor(clamp01(fraction) * characters.length);
  return characters.slice(0, count).join('');
}

// 所有视觉量都只由当前乐谱帧计算；跳帧、暂停或 skip 不会改变后续数学结果。
export function letterMotionAt(frame, reducedMotion = false) {
  const phase = ACTIVE_PHASES.has(frame?.phase) ? frame.phase : 'off';
  const fraction = phase === 'off' ? 0 : clamp01(frame?.fraction);
  const arrival = phase === 'arrive' ? 1 - smooth(fraction) : 0;
  const dissolution = phase === 'dissolve' ? smooth(fraction) : 0;
  const opacity = phase === 'off' ? 0
    : phase === 'arrive' ? fraction
      : phase === 'dissolve' ? 1 - dissolution : 1;
  return {
    opacity,
    lift: reducedMotion ? 0 : arrival * 30 - dissolution * 9,
    rotation: reducedMotion ? 0 : -.6 - arrival * 1.4 + dissolution * .8,
    scale: reducedMotion ? 1 : 1 - arrival * .035 - dissolution * .025,
    dissolve: reducedMotion ? 0 : dissolution,
    glow: phase === 'dissolve' ? Math.sin(Math.PI * fraction) : 0,
  };
}

function noise(index, salt) {
  const value = Math.sin((index + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

// 金尘使用固定种子与解析位移，不累计 dt，也不依赖音频能量或随机数。
export function dustParticleAt(index, fraction) {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const f = clamp01(fraction);
  const travel = 1 - (1 - f) ** 2;
  const angle = noise(i, 3) * Math.PI * 2;
  const spread = (.035 + noise(i, 4) * .13) * travel;
  const fromEdge = i % 5 === 0;
  return {
    x: fromEdge ? (noise(i, 5) < .5 ? 0 : 1) : noise(i, 1),
    y: fromEdge ? noise(i, 2) : .12 + noise(i, 2) * .76,
    dx: Math.cos(angle) * spread + .025 * travel,
    dy: Math.sin(angle) * spread - .075 * travel + .045 * f * f,
    alpha: f === 0 || f === 1 ? 0 : Math.sin(Math.PI * f) * (.45 + noise(i, 6) * .5),
    size: .75 + noise(i, 7) * 1.65,
    turn: (noise(i, 8) - .5) * 2.4 * travel,
  };
}

function node(document, tag, className = '', text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function injectStyles(document) {
  if (document.getElementById(STYLE_ID)) return;
  const link = node(document, 'link');
  link.id = STYLE_ID;
  link.rel = 'stylesheet';
  link.href = new URL('./letter.css', import.meta.url).href;
  (document.head || document.documentElement).append(link);
}

export function createLetterSequence(stage, { reducedMotion = false } = {}) {
  if (!stage?.ownerDocument || typeof stage.append !== 'function') {
    throw new TypeError('createLetterSequence 需要一个可挂载信件的舞台元素');
  }
  const document = stage.ownerDocument;
  reducedMotion = Boolean(reducedMotion);
  injectStyles(document);

  const root = node(document, 'section', 'letter-sequence');
  root.hidden = true;
  root.setAttribute('aria-label', '一封生日短信');
  const composition = node(document, 'div', 'letter-composition');
  const paper = node(document, 'article', 'letter-paper');
  paper.setAttribute('aria-hidden', 'true');
  const stamp = node(document, 'span', 'letter-stamp', '生日\n专递');
  const copy = node(document, 'p', 'letter-copy');
  paper.append(stamp, copy);
  composition.append(paper);

  const canvas = node(document, 'canvas', 'letter-dust');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = canvas.height = 0;

  // 视觉逐字对读屏隐藏；live region 每轮只放入一次完整信件。
  const announcer = node(document, 'p', 'letter-sr');
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');
  announcer.setAttribute('aria-atomic', 'true');
  const skipButton = node(document, 'button', 'letter-skip', '跳过信件');
  skipButton.type = 'button';
  root.append(composition, canvas, announcer, skipButton);
  stage.append(root);

  let disposed = false;
  let skipped = false;
  let runActive = false;
  let message = LETTER_MESSAGE;
  let context = null;
  let contextAttempted = false;
  skipButton.addEventListener('click', () => {
    if (disposed) return;
    skipped = true;
    hideRun();
  });

  function clearDust() {
    // 清空 backing store 也释放高分屏位图；下次消散会按当前舞台重新测量。
    if (canvas.width !== 0) canvas.width = 0;
    if (canvas.height !== 0) canvas.height = 0;
  }

  function hideRun() {
    runActive = false;
    root.hidden = true;
    announcer.textContent = '';
    copy.textContent = '';
    delete root.dataset.phase;
    clearDust();
  }

  function drawDust(fraction) {
    if (reducedMotion) return;
    if (!contextAttempted) {
      contextAttempted = true;
      try { context = canvas.getContext('2d'); } catch { context = null; }
    }
    if (!context) return;
    const field = canvas.getBoundingClientRect();
    const sheet = composition.getBoundingClientRect();
    const width = field.width, height = field.height;
    if (width < 1 || height < 1 || sheet.width < 1 || sheet.height < 1) {
      clearDust();
      return;
    }
    const ratio = Math.min(2, Math.max(1, document.defaultView?.devicePixelRatio || 1));
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.shadowColor = 'rgba(246, 197, 105, .42)';
    context.shadowBlur = 3;
    const originX = sheet.left - field.left;
    const originY = sheet.top - field.top;
    const colors = ['#f7d58c', '#eebc67', '#fff0bd'];

    for (let i = 0; i < DUST_COUNT; i++) {
      const particle = dustParticleAt(i, fraction);
      // 裁切到舞台本地坐标，尘粒不会飞入底部控制区。
      const x = Math.min(width, Math.max(0, originX + (particle.x + particle.dx) * sheet.width));
      const y = Math.min(height, Math.max(0, originY + (particle.y + particle.dy) * sheet.height));
      context.globalAlpha = particle.alpha;
      context.fillStyle = colors[i % colors.length];
      context.save();
      context.translate(x, y);
      context.rotate(particle.turn);
      context.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size * .68);
      context.restore();
    }
    context.globalAlpha = 1;
    context.shadowBlur = 0;
  }

  function update(frame) {
    if (disposed || skipped) return;
    const phase = ACTIVE_PHASES.has(frame?.phase) ? frame.phase : 'off';
    if (phase === 'off') {
      hideRun();
      return;
    }
    if (!runActive) {
      runActive = true;
      root.hidden = false;
      announcer.textContent = message;
    }
    if (root.dataset.phase !== phase) root.dataset.phase = phase;
    const fraction = clamp01(frame?.fraction);
    const motion = letterMotionAt({ phase, fraction }, reducedMotion);
    const visibleText = reducedMotion || phase === 'hold' || phase === 'dissolve'
      ? message
      : phase === 'write' ? typedLetterText(message, fraction) : '';
    if (copy.textContent !== visibleText) copy.textContent = visibleText;

    paper.style.opacity = motion.opacity.toFixed(3);
    paper.style.transform = reducedMotion ? 'none'
      : `translate3d(0, ${motion.lift.toFixed(2)}px, 0) rotate(${motion.rotation.toFixed(3)}deg) scale(${motion.scale.toFixed(4)})`;
    paper.style.setProperty('--letter-mask', `${120 - motion.dissolve * 140}%`);
    paper.style.setProperty('--letter-mask-clear', `${140 - motion.dissolve * 140}%`);
    root.style.setProperty('--letter-glow-size', `${(motion.glow * 28).toFixed(2)}px`);
    root.style.setProperty('--letter-glow-opacity', (motion.glow * .72).toFixed(3));

    if (phase === 'dissolve') drawDust(fraction);
    else clearDust();
  }

  return {
    update,
    setMessage(text) {
      message = (typeof text === 'string' ? text.replace(/\r\n?/g, '\n').trim() : '') || LETTER_MESSAGE;
      const custom = message !== LETTER_MESSAGE;
      root.toggleAttribute('data-custom', custom);
      if (custom) composition.tabIndex = 0;
      else composition.removeAttribute('tabindex');
    },
    skip() {
      if (disposed) return;
      skipped = true;
      hideRun();
    },
    clear() {
      if (disposed) return;
      hideRun();
      skipped = false;
    },
    dispose() {
      if (disposed) return;
      hideRun();
      disposed = true;
      skipped = true;
      root.remove();
      context = null;
    },
    get element() { return root; },
  };
}
