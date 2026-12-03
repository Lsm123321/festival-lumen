const TAU = Math.PI * 2;
const MAX_STEP = .05;
const MOVE_THRESHOLD = 12;
const HOVER_DELAY = 2.35;
const DEPART_DURATION = .8;
const DISSOLVE_DURATION = 1.35;
const MAX_DPR = 2;
const PARTICLE_COUNT = 88;
const PALETTE = ['#fff3d9', '#f3c6c8', '#eac777', '#fff9e9'];

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// 只保存运动与生命周期，不触碰 DOM；指针坐标和测试时间都使用 CSS 像素与秒。
export class ButterflyMotion {
  constructor() {
    this.phase = 'idle';
    this.hasTarget = false;
    this.x = 0; this.y = 0;
    this.targetX = 0; this.targetY = 0;
    this.vx = 0; this.vy = 0;
    this.angle = 0;
    this.opacity = 0;
    this.dissolve = 0;
    this.dwell = 0;
    this.phaseTime = 0;
    this.time = 0;
    this._anchorX = 0; this._anchorY = 0;
  }

  get visible() { return this.phase !== 'idle' && this.phase !== 'gone'; }

  setTarget(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const fresh = !this.hasTarget;
    const meaningful = fresh || Math.hypot(x - this._anchorX, y - this._anchorY) >= MOVE_THRESHOLD;
    this.targetX = x; this.targetY = y;
    this.hasTarget = true;
    if (meaningful) {
      this._anchorX = x; this._anchorY = y;
      this.phase = 'follow';
      this.phaseTime = 0;
      this.dwell = 0;
      this.dissolve = 0;
      // 初次入场落在指针斜后方，保留一段可感知的缓慢追随，而非直接盖住指针。
      if (fresh) {
        this.x = x + 56; this.y = y + 48;
        this.vx = 0; this.vy = 0;
        this.opacity = 0;
        this.angle = 0;
      }
    }
    return true;
  }

  clearTarget() {
    this.phase = 'idle';
    this.hasTarget = false;
    this.targetX = 0; this.targetY = 0;
    this._anchorX = 0; this._anchorY = 0;
    this.vx = 0; this.vy = 0;
    this.opacity = 0;
    this.dissolve = 0;
    this.dwell = 0;
    this.phaseTime = 0;
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || !this.visible) return;
    // 后台恢复或断点调试的大时间差只推进一小步，不能让星尘瞬间全部跳过。
    const step = Math.min(dt, MAX_STEP);
    this.time += step;
    this.phaseTime += step;
    if (this.phase === 'follow') this._follow(step);
    else if (this.phase === 'hover') this._hover(step);
    else if (this.phase === 'depart') this._depart(step);
    else if (this.phase === 'dissolve') this._dissolve(step);
  }

  _seek(step, speed) {
    const oldX = this.x, oldY = this.y;
    const blend = 1 - Math.exp(-speed * step);
    this.x += (this.targetX + 26 - this.x) * blend;
    this.y += (this.targetY - 24 - this.y) * blend;
    const instantX = (this.x - oldX) / step, instantY = (this.y - oldY) / step;
    const velocityBlend = 1 - Math.exp(-8 * step);
    this.vx += (instantX - this.vx) * velocityBlend;
    this.vy += (instantY - this.vy) * velocityBlend;
    if (Math.hypot(this.vx, this.vy) > 3) this._turn(Math.atan2(this.vy, this.vx) + Math.PI / 2, step);
    this.opacity += (1 - this.opacity) * (1 - Math.exp(-3.5 * step));
  }

  _turn(target, step) {
    // 角度沿最短弧插值，经过 ±π 时身体不会突然转满一圈。
    const delta = ((target - this.angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
    this.angle += delta * (1 - Math.exp(-7 * step));
  }

  _follow(step) {
    this._seek(step, 3.6);
    this.dwell = 0;
    if (Math.hypot(this.targetX + 26 - this.x, this.targetY - 24 - this.y) < 18) {
      this.phase = 'hover';
      this.phaseTime = 0;
    }
  }

  _hover(step) {
    this._seek(step, 3.6);
    if (Math.hypot(this.targetX + 26 - this.x, this.targetY - 24 - this.y) > 42) {
      this.phase = 'follow';
      this.phaseTime = 0;
      this.dwell = 0;
      return;
    }
    this.dwell += step;
    if (this.dwell >= HOVER_DELAY) {
      this.phase = 'depart';
      this.phaseTime = 0;
      this.dwell = 0;
      this.vx = Math.sin(this.angle) * 45 + 28;
      this.vy = -88;
    }
  }

  _depart(step) {
    this.x += this.vx * step;
    this.y += this.vy * step;
    this.vx *= Math.exp(-.5 * step);
    this.vy -= 18 * step;
    this._turn(Math.atan2(this.vy, this.vx) + Math.PI / 2, step);
    this.opacity += (1 - this.opacity) * (1 - Math.exp(-3.5 * step));
    if (this.phaseTime >= DEPART_DURATION) {
      this.phase = 'dissolve';
      this.phaseTime = 0;
    }
  }

  _dissolve(step) {
    this.x += this.vx * step;
    this.y += this.vy * step;
    this.vx *= Math.exp(-1.4 * step);
    this.vy = this.vy * Math.exp(-1.4 * step) - 12 * step;
    this.dissolve = clamp(this.phaseTime / DISSOLVE_DURATION, 0, 1);
    this.opacity = 1 - this.dissolve;
    if (this.dissolve >= 1) {
      this.phase = 'gone';
      this.opacity = 0;
      this.vx = 0; this.vy = 0;
    }
  }
}

function createParticles() {
  let state = 0xb877ef19;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const particles = [];
  function wing(side, upper, count) {
    for (let i = 0; i < count; i++) {
      const angle = TAU * i / count + (random() - .5) * .12;
      // 大部分是轮廓，少量内点让身体仍有颗粒间的呼吸空隙。
      const radius = i % 4 ? .86 + random() * .14 : Math.sqrt(random()) * .8;
      const rx = upper ? 16 : 11, ry = upper ? 18 : 12;
      const localX = Math.cos(angle) * rx * radius;
      const localY = Math.sin(angle) * ry * radius;
      const tilt = side * (upper ? -.32 : .22);
      const cos = Math.cos(tilt), sin = Math.sin(tilt);
      particles.push({
        x: side * (upper ? 11 : 8) + localX * cos - localY * sin,
        y: (upper ? -7 : 9) + localX * sin + localY * cos,
        side, phase: random() * TAU, drift: 18 + random() * 42,
        size: .65 + random() * .85, alpha: .42 + random() * .46,
        color: PALETTE[Math.floor(random() * PALETTE.length)],
      });
    }
  }
  for (const side of [-1, 1]) { wing(side, true, 20); wing(side, false, 14); }
  for (let i = 0; i < 12; i++) particles.push({
    x: (random() - .5) * 2.2, y: -12 + i * 2.1,
    side: 0, phase: random() * TAU, drift: 12 + random() * 28,
    size: .8 + random() * .55, alpha: .65 + random() * .3,
    color: i % 3 ? PALETTE[0] : PALETTE[2],
  });
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const t = (i + 1) / 4;
    particles.push({
      x: side * (1 + 6 * t), y: -12 - 7 * t + 2 * t * t,
      side: 0, phase: random() * TAU, drift: 12 + random() * 20,
      size: .65, alpha: .7, color: PALETTE[2],
    });
  }
  return particles.slice(0, PARTICLE_COUNT);
}

// 轻量 Canvas2D 引导层：只读指针位置，不截获点击、拖动、滚动或摄像头。
export class ParticleButterfly {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = Boolean(reducedMotion);
    this.active = true;
    this.motion = new ButterflyMotion();
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.tabIndex = -1;
    this.canvas.style.position = 'fixed';
    this.canvas.style.inset = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.zIndex = '1';
    this._ctx = this.canvas.getContext('2d');
    this._particles = createParticles();
    this._disposed = false;
    this._raf = null;
    this._lastTime = null;
    this._listeners = [];
    this._observer = null;
    this._width = 1; this._height = 1; this._dpr = 1;
    this._frame = timestamp => this._tick(timestamp);
    this._handleResize = () => this._resizeCanvas();
    this._handlePointer = event => this._pointerTarget(event);
    this._handlePointerEnd = event => {
      // 鼠标松开仍允许悬停；触摸结束则必须撤销目标，避免下一次触摸沿用旧坐标。
      if (this._isPrimary(event) && event.pointerType === 'touch') this.clearHand();
    };
    this._handleVisibility = () => this._onVisibility();
    this._handleBlur = () => this.clearHand();
    document.body.appendChild(this.canvas);
    this._listen(window, 'pointermove', this._handlePointer);
    this._listen(window, 'pointerdown', this._handlePointer);
    this._listen(window, 'pointerup', this._handlePointerEnd);
    this._listen(window, 'pointercancel', this._handlePointerEnd);
    this._listen(window, 'resize', this._handleResize);
    this._listen(window, 'blur', this._handleBlur);
    this._listen(window.visualViewport, 'resize', this._handleResize);
    this._listen(document, 'visibilitychange', this._handleVisibility);
    if (typeof ResizeObserver === 'function' && document.documentElement) {
      this._observer = new ResizeObserver(this._handleResize);
      this._observer.observe(document.documentElement);
    }
    this._resizeCanvas();
    this._syncCanvas();
  }

  setHandTarget(clientX, clientY) {
    if (!this._canRun() || !this.motion.setTarget(clientX, clientY)) return false;
    this._ensureFrame();
    return true;
  }

  clearHand() {
    if (this._disposed) return;
    this.motion.clearTarget();
    this._stopAnimation();
    this._clear();
  }

  setActive(value) {
    if (this._disposed) return;
    this.active = Boolean(value);
    if (!this.active) {
      this.motion.clearTarget();
      this._stopAnimation();
      this._clear();
    } else {
      // 恢复后的首帧只建立时间基准，不把暂停时长当作跟随时间。
      this._lastTime = null;
    }
    this._syncCanvas();
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._stopAnimation();
    for (const [target, type, handler] of this._listeners) target.removeEventListener(type, handler);
    this._listeners.length = 0;
    this._observer?.disconnect();
    this._observer = null;
    this.motion.clearTarget();
    this.canvas.remove();
    this._ctx = null;
    this._particles.length = 0;
  }

  _listen(target, type, handler) {
    if (!target) return;
    target.addEventListener(type, handler, { passive: true });
    this._listeners.push([target, type, handler]);
  }

  _isPrimary(event) {
    return event.isPrimary && (event.pointerType === 'mouse' || event.pointerType === 'touch');
  }

  _pointerTarget(event) {
    if (this._isPrimary(event)) this.setHandTarget(event.clientX, event.clientY);
  }

  _canRun() {
    return !this._disposed && !this.reducedMotion && this.active && !document.hidden && Boolean(this._ctx);
  }

  _syncCanvas() {
    this.canvas.hidden = this.reducedMotion;
    this.canvas.style.visibility = this.reducedMotion || !this.active || document.hidden ? 'hidden' : 'visible';
  }

  _onVisibility() {
    if (document.hidden) {
      this.motion.clearTarget();
      this._stopAnimation();
      this._clear();
    } else {
      this._lastTime = null;
    }
    this._syncCanvas();
  }

  _resizeCanvas() {
    if (this._disposed) return;
    const width = Math.max(1, window.innerWidth || document.documentElement?.clientWidth || 1);
    const height = Math.max(1, window.innerHeight || document.documentElement?.clientHeight || 1);
    const dpr = clamp(Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1, 1, MAX_DPR);
    this._width = width; this._height = height; this._dpr = dpr;
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this._ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _ensureFrame() {
    if (this._raf !== null || !this._canRun()) return;
    this._raf = window.requestAnimationFrame(this._frame);
  }

  _stopAnimation() {
    if (this._raf !== null) window.cancelAnimationFrame(this._raf);
    this._raf = null;
    this._lastTime = null;
  }

  _tick(timestamp) {
    this._raf = null;
    if (!this._canRun()) return;
    const dt = this._lastTime === null ? 0 : Math.max(0, (timestamp - this._lastTime) / 1000);
    this._lastTime = timestamp;
    this.motion.update(dt);
    this._render();
    if (this.motion.visible) this._ensureFrame();
    else {
      this._lastTime = null;
      this._clear();
    }
  }

  _clear() {
    if (!this._ctx) return;
    this._ctx.save();
    this._ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this._ctx.restore();
  }

  _render() {
    this._clear();
    if (!this._canRun()) return;
    const ctx = this._ctx, motion = this.motion;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(motion.x, motion.y, 0, motion.x, motion.y, 30);
    glow.addColorStop(0, `rgba(250,220,170,${motion.opacity * .07})`);
    glow.addColorStop(1, 'rgba(250,220,170,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(motion.x - 30, motion.y - 30, 60, 60);

    const flapSpeed = motion.phase === 'hover' ? 6.2 : 9.4;
    const flap = .32 + .68 * (.5 + .5 * Math.sin(motion.time * flapSpeed));
    const bob = motion.phase === 'hover' ? Math.sin(motion.time * 2.1) * 2.2 : Math.sin(motion.time * 3) * .6;
    const cos = Math.cos(motion.angle), sin = Math.sin(motion.angle);
    for (const particle of this._particles) {
      const dust = motion.dissolve * motion.dissolve * particle.drift;
      const localX = particle.x * (particle.side ? flap : 1) + Math.cos(particle.phase) * dust;
      const localY = particle.y + Math.sin(particle.phase) * dust - motion.dissolve * 22;
      const x = motion.x + localX * cos - localY * sin;
      const y = motion.y + bob + localX * sin + localY * cos;
      const alpha = motion.opacity * particle.alpha;
      if (alpha < .005) continue;
      const size = Math.max(.2, particle.size * (1 - motion.dissolve * .45));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}
