import * as THREE from 'three';

const TAU = Math.PI * 2;
const GRAVITY = 2.8;
const DRAG = 1.25;
const ROCKET_GRAVITY = 3.2;
const TRAIL_INTERVAL = 0.045;
const MAX_BURST_LIFE = 2.3;

const vertexShader = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    float perspective = clamp(18.0 / max(4.0, -viewPosition.z), 0.55, 3.0);
    gl_PointSize = clamp(aSize * perspective * uPixelRatio, 1.0, 8.0 * uPixelRatio);
    gl_Position = projectionMatrix * viewPosition;
    vColor = aColor;
    vAlpha = aAlpha;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.004) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float alpha = (0.8 * exp(-r2 * 9.0) + 0.12 * exp(-r2 * 3.0)) * vAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export class Fireworks {
  constructor({ reducedMotion = false } = {}) {
    this.reducedMotion = Boolean(reducedMotion);
    this.group = new THREE.Group();
    this.group.name = 'Fireworks';
    this._disposed = false;
    this._time = 0;
    this._rocketLimit = this.reducedMotion ? 3 : 9;
    this._sparkLimit = this.reducedMotion ? 1100 : 4600;
    this._capacity = this._rocketLimit + this._sparkLimit;
    this._positions = new Float32Array(this._capacity * 3);
    this._colors = new Float32Array(this._capacity * 3);
    this._sizes = new Float32Array(this._capacity);
    this._alphas = new Float32Array(this._capacity);
    this._origins = new Float32Array(this._capacity * 3);
    this._velocities = new Float32Array(this._capacity * 3);
    this._births = new Float64Array(this._capacity);
    this._lifetimes = new Float32Array(this._capacity);
    this._strengths = new Float32Array(this._capacity);
    this._active = new Uint8Array(this._capacity);
    this._free = new Uint16Array(this._sparkLimit);
    this._freeCount = this._sparkLimit;
    this._appearanceDirty = false;
    for (let i = 0; i < this._sparkLimit; i++) this._free[i] = this._rocketLimit + i;
    // 火箭槽位与火花槽位分开；高频 launch 也不会挤掉正在上升的火箭。
    this._rockets = Array.from({ length: this._rocketLimit }, () => ({
      active: false, birth: 0, duration: 1, nextTrail: 0,
      startX: 0, startY: -3.2, startZ: 0,
      targetX: 0, targetY: 0, targetZ: 0,
      vx: 0, vy: 0, vz: 0, r: 1, g: 1, b: 1,
    }));
    this._palette = [0xf0cc91, 0xffeed1, 0xc65e7f, 0xe7a0aa]
      .map((value) => new THREE.Color(value));
    this._color = new THREE.Color();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position',
      new THREE.BufferAttribute(this._positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aColor',
      new THREE.BufferAttribute(this._colors, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize',
      new THREE.BufferAttribute(this._sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha',
      new THREE.BufferAttribute(this._alphas, 1).setUsage(THREE.DynamicDrawUsage));
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    const material = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: clamp(dpr, 1, 2) } },
      vertexShader, fragmentShader,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this._points = new THREE.Points(geometry, material);
    this._points.name = 'FireworkParticles';
    this._points.frustumCulled = false;
    this._points.renderOrder = 3;
    this.group.add(this._points);
  }

  launch({ x, y, color, grand } = {}) {
    if (this._disposed) return false;
    let index = -1;
    for (let i = 0; i < this._rockets.length; i++) {
      if (!this._rockets[i].active) { index = i; break; }
    }
    // 达到上限直接拒绝本次发射，不创建队列或隐式扩容。
    if (index < 0) return false;
    const rocket = this._rockets[index];
    rocket.grand = Boolean(grand);
    const fallback = this._palette[Math.floor(Math.random() * this._palette.length)];
    this._color.copy(fallback);
    if (color?.isColor) this._color.copy(color);
    else if (typeof color === 'string' || (typeof color === 'number' && Number.isFinite(color))) {
      this._color.set(color);
    }
    rocket.active = true;
    rocket.birth = this._time;
    rocket.duration = (this.reducedMotion ? 1.3 : 0.95) + Math.random() * 0.25;
    rocket.nextTrail = TRAIL_INTERVAL;
    // x/y 表示爆炸中心。为爆炸半径预留边界，火花通常覆盖 x ±6、最高 y 约 5.3。
    rocket.targetX = clamp(Number.isFinite(x) ? x : (Math.random() * 2 - 1) * 3.6, -3.6, 3.6);
    rocket.targetY = clamp(Number.isFinite(y) ? y : 1.2 + Math.random() * 3.2, 0.9, 4.4);
    rocket.targetZ = -0.7 - Math.random() * 1.5;
    rocket.startX = rocket.targetX + (Math.random() - 0.5) * 0.65;
    rocket.startY = -3.2;
    rocket.startZ = rocket.targetZ + (Math.random() - 0.5) * 0.25;
    rocket.vx = (rocket.targetX - rocket.startX) / rocket.duration;
    rocket.vy = (rocket.targetY - rocket.startY) / rocket.duration +
      0.5 * ROCKET_GRAVITY * rocket.duration;
    rocket.vz = (rocket.targetZ - rocket.startZ) / rocket.duration;
    rocket.r = this._color.r;
    rocket.g = this._color.g;
    rocket.b = this._color.b;
    const j = index * 3;
    this._positions[j] = rocket.startX;
    this._positions[j + 1] = rocket.startY;
    this._positions[j + 2] = rocket.startZ;
    this._colors[j] = rocket.r;
    this._colors[j + 1] = rocket.g;
    this._colors[j + 2] = rocket.b;
    this._sizes[index] = this.reducedMotion ? 2.5 : 3.2;
    this._alphas[index] = this.reducedMotion ? 0.55 : 0.82;
    this._appearanceDirty = true;
    this._upload();
    return true;
  }

  _spawnSpark(x, y, z, vx, vy, vz, r, g, b, lifetime, size, birth, strength) {
    if (!this._freeCount || birth + lifetime <= this._time) return;
    const index = this._free[--this._freeCount];
    const j = index * 3;
    this._active[index] = 1;
    this._origins[j] = x;
    this._origins[j + 1] = y;
    this._origins[j + 2] = z;
    this._positions[j] = x;
    this._positions[j + 1] = y;
    this._positions[j + 2] = z;
    this._velocities[j] = vx;
    this._velocities[j + 1] = vy;
    this._velocities[j + 2] = vz;
    this._colors[j] = r;
    this._colors[j + 1] = g;
    this._colors[j + 2] = b;
    this._sizes[index] = size;
    this._alphas[index] = 0;
    this._births[index] = birth;
    this._lifetimes[index] = lifetime;
    this._strengths[index] = strength;
    this._appearanceDirty = true;
  }

  _burst(rocket) {
    const birth = rocket.birth + rocket.duration;
    if (this._time - birth >= MAX_BURST_LIFE) return;
    // 曲终谢幕的 grand 弹体更大更密；常规弹也较旧版加量，肉眼量感明显。
    const base = this.reducedMotion ? 96 : 300;
    const count = Math.round(base * (rocket.grand ? 1.6 : 1));
    for (let i = 0; i < count && this._freeCount; i++) {
      // 均匀抽取 cos(theta)，保证球面方向均匀；直接均匀抽角度会在两极堆积。
      const up = Math.random() * 2 - 1;
      const azimuth = Math.random() * TAU;
      const horizontal = Math.sqrt(1 - up * up);
      const speed = (1.9 + Math.random() * 1.6) * (this.reducedMotion ? 0.68 : 1) *
        (rocket.grand ? 1.15 : 1);
      const brightness = 0.72 + Math.random() * 0.25;
      const dx = Math.cos(azimuth) * horizontal * speed, dy = up * speed, dz = Math.sin(azimuth) * horizontal * speed;
      // 出生位置预置在半径 0.055 的球壳上：加色混合下不会在爆心叠成一颗过曝亮点。
      this._spawnSpark(rocket.targetX + dx * .055, rocket.targetY + dy * .055, rocket.targetZ + dz * .055,
        dx, dy, dz,
        rocket.r * brightness, rocket.g * brightness, rocket.b * brightness,
        1.7 + Math.random() * 0.8, 2.0 + Math.random() * 1.6, birth,
        this.reducedMotion ? 0.6 : 0.95);
    }
  }

  _upload() {
    const attributes = this._points.geometry.attributes;
    attributes.position.needsUpdate = true;
    attributes.aAlpha.needsUpdate = true;
    if (this._appearanceDirty) {
      attributes.aColor.needsUpdate = true;
      attributes.aSize.needsUpdate = true;
      this._appearanceDirty = false;
    }
  }

  update(dt, elapsed) {
    if (this._disposed) return;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    // 独立累计 dt，避免外部 elapsed 重置导致旧火花返生；位置用解析解而非逐帧欧拉。
    this._time += step;
    for (let i = this._rocketLimit; i < this._capacity; i++) {
      if (this._active[i] && this._time - this._births[i] >= this._lifetimes[i]) {
        this._active[i] = 0;
        this._alphas[i] = 0;
        this._free[this._freeCount++] = i;
      }
    }
    for (let i = 0; i < this._rockets.length; i++) {
      const rocket = this._rockets[i];
      if (!rocket.active) continue;
      const age = this._time - rocket.birth;
      const end = Math.min(age, rocket.duration);
      const interval = TRAIL_INTERVAL * (this.reducedMotion ? 2 : 1);
      // 固定时间间隔发射尾迹，并保留真实出生时刻，低帧率时不会挤成一团。
      while (rocket.nextTrail <= end) {
        const t = rocket.nextTrail;
        this._spawnSpark(rocket.startX + rocket.vx * t,
          rocket.startY + rocket.vy * t - 0.5 * ROCKET_GRAVITY * t * t,
          rocket.startZ + rocket.vz * t,
          (Math.random() - 0.5) * 0.13, -0.12, (Math.random() - 0.5) * 0.13,
          rocket.r, rocket.g * 0.87, rocket.b * 0.72,
          0.25 + Math.random() * 0.16, 1.4 + Math.random() * 0.7,
          rocket.birth + t, this.reducedMotion ? 0.28 : 0.44);
        rocket.nextTrail += interval;
      }
      if (age >= rocket.duration) {
        rocket.active = false;
        this._alphas[i] = 0;
        this._burst(rocket);
      } else {
        const j = i * 3;
        this._positions[j] = rocket.startX + rocket.vx * age;
        this._positions[j + 1] = rocket.startY + rocket.vy * age -
          0.5 * ROCKET_GRAVITY * age * age;
        this._positions[j + 2] = rocket.startZ + rocket.vz * age;
      }
    }
    for (let i = this._rocketLimit; i < this._capacity; i++) {
      if (!this._active[i]) continue;
      const age = Math.max(0, this._time - this._births[i]);
      const life = clamp(age / this._lifetimes[i], 0, 1);
      const travel = -Math.expm1(-DRAG * age) / DRAG;
      const j = i * 3;
      this._positions[j] = this._origins[j] + this._velocities[j] * travel;
      this._positions[j + 1] = this._origins[j + 1] +
        (this._velocities[j + 1] + GRAVITY / DRAG) * travel - GRAVITY * age / DRAG;
      this._positions[j + 2] = this._origins[j + 2] + this._velocities[j + 2] * travel;
      // 衰减放缓到 1.25 次幂：爆炸后整整一秒仍保持明亮，量感翻倍而不加粒子。
      this._alphas[i] = this._strengths[i] * Math.min(1, age / 0.035) * (1 - life) ** 1.25;
    }
    this._upload();
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._points.geometry.dispose();
    this._points.material.dispose();
    this.group.remove(this._points);
    this.group.removeFromParent();
    for (const rocket of this._rockets) rocket.active = false;
    this._active.fill(0);
  }
}
