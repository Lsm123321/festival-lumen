import * as THREE from 'three';
import { CAKE, CANDLES, CANDLE_BASE } from './cake-layout.js';

const TAU = Math.PI * 2;
const FLAME_POINTS_PER_CANDLE = 72;

const vertexShader = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uPixelRatio;
  uniform float uTime;
  uniform float uMotion;
  uniform float uSizeScale;
  uniform float uPresence;
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    vec3 pos = position;
    vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
    float perspective = clamp(18.0 / max(4.0, -viewPosition.z), 0.55, 3.0);
    // 糖霜闪光只随自然时间变化，保持蛋糕轮廓稳定。
    float shimmer = 1.0 + uMotion * 0.09 * sin(uTime * 1.6 + aPhase);
    gl_PointSize = clamp(aSize * perspective * uPixelRatio * uSizeScale,
                         1.0, 8.0 * uPixelRatio);
    gl_Position = projectionMatrix * viewPosition;
    vColor = aColor;
    vGlow = shimmer;
    // 谢幕时整体下沉并淡出；文字阶段沿用同一组粒子，形成“尘归字”的延续感。
    vGlow *= uPresence;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vGlow;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    // 窄亮芯和低强度光晕保留粒子间隙，避免叠加成过曝白块。
    float core = exp(-r2 * 9.0);
    float halo = exp(-r2 * 3.5) * 0.16;
    float alpha = (core * 0.74 + halo) * uOpacity * vGlow;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(vColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function pixelRatio() {
  return typeof window === 'undefined'
    ? 1
    : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

function makeMaterial(reducedMotion, opacity = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: pixelRatio() },
      uTime: { value: 0 },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uPresence: { value: 1 },
      uSizeScale: { value: 1 },
      uOpacity: { value: opacity },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
}

function makePoints(positions, colors, sizes, phases, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aColor',
    new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const points = new THREE.Points(geometry, material);
  // 形态会跨越原始包围球，关闭裁剪以免云团/长文字突然消失。
  points.frustumCulled = false;
  return points;
}

function putColor(buffer, offset, color, brightness = 1) {
  buffer[offset] = color.r * brightness;
  buffer[offset + 1] = color.g * brightness;
  buffer[offset + 2] = color.b * brightness;
}

export class ParticleCake {
  constructor({ count = 10000, reducedMotion = false } = {}) {
    const mobile = typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    // 自动档照顾手机；调用方明确指定 count 时仍尊重其预算。
    const defaultCount = mobile ? 6000 : 10000;
    const requested = arguments[0]?.count === undefined ? defaultCount : count;
    this.count = Number.isFinite(requested) && requested > 0
      ? Math.max(1, Math.min(50000, Math.floor(requested))) : defaultCount;
    this.reducedMotion = Boolean(reducedMotion);
    this.presence = 1;
    this.group = new THREE.Group();
    this.group.name = 'ParticleCake';
    this._disposed = false;
    this._mode = 'cake';
    this._time = 0;
    this._candlesLit = true;
    this._cakeWeight = 1;
    this._flameWeight = 1;
    this._lastText = null;
    this._canvas = null;
    this._context = null;

    const length = this.count * 3;
    this._positions = new Float32Array(length);
    this._colors = new Float32Array(length);
    this._cakeTargets = new Float32Array(length);
    this._cloudTargets = new Float32Array(length);
    this._textTargets = new Float32Array(length);
    this._cakeColors = new Float32Array(length);
    this._airColors = new Float32Array(length);
    this._sizes = new Float32Array(this.count);
    this._phases = new Float32Array(this.count);
    this._palette = {
      cream: new THREE.Color(0xffefd3),
      ivory: new THREE.Color(0xfff8e7),
      gold: new THREE.Color(0xe6be79),
      cocoa: new THREE.Color(0xb77960),
      chocolate: new THREE.Color(0x65424a),
      berry: new THREE.Color(0xee5579),
      blush: new THREE.Color(0xffb5c4),
      leaf: new THREE.Color(0x86aa63),
    };
    this._buildTargets();
    this._positions.set(this._cakeTargets);
    this._colors.set(this._cakeColors);
    this._targetPositions = this._cakeTargets;
    this._targetColors = this._cakeColors;
    this._material = makeMaterial(this.reducedMotion, 0.98);
    this._points = makePoints(this._positions, this._colors, this._sizes,
      this._phases, this._material);
    this._points.name = 'CakeParticles';
    this.group.add(this._points);
    this._buildCandles();
    this._buildPlate();
  }

  _buildTargets() {
    const palette = this._palette;
    const height = CAKE.top - CAKE.bottom;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      const angle = Math.random() * TAU;
      const ca = Math.cos(angle), sa = Math.sin(angle);
      const facing = Math.max(0, -.42 * ca + .9 * sa);
      const surface = Math.random();
      let x = 0, y = 0, z = 0;
      let color = palette.cream;
      let brightness = .7;
      let size = 1.2 + Math.random() * 1.15;
      if (surface < .40) {
        // 高蛋糕胚只采侧面；稀疏金点落在深色巧克力上，保留呼吸的孔隙。
        const h = Math.random();
        const radius = CAKE.radius + (Math.random() - .5) * .055;
        x = radius * ca; z = radius * sa;
        y = CAKE.bottom + h * height;
        const sparkle = Math.random();
        color = sparkle < .19 ? palette.gold : sparkle < .56 ? palette.cocoa : palette.chocolate;
        brightness = (.48 + .52 * facing) * (.78 + Math.random() * .38);
        if (sparkle < .19) { brightness += .30; size += .45; }
      } else if (surface < .62) {
        // 两条错相的螺旋奶油带，厚度有轻微变化，不是水平描边。
        const band = i % 2;
        const turn = (angle / TAU + band * .5) % 1;
        const width = (Math.random() - .5) * .16;
        y = CAKE.bottom + .12 + turn * (height - .24) + width;
        const radius = CAKE.radius + .045 + Math.sin(turn * Math.PI) * .025;
        x = radius * ca; z = radius * sa;
        color = Math.random() < .24 ? palette.gold : palette.ivory;
        brightness = .58 + .42 * facing;
        size += .62;
      } else if (surface < .70) {
        // 顶部奶油有完整圆面，草莓才有可靠的承托。
        const radius = Math.sqrt(Math.random()) * (CAKE.radius - .04);
        x = radius * ca; z = radius * sa;
        y = CAKE.top + .018 * Math.sin(angle * 5) + (Math.random() - .5) * .025;
        color = Math.random() < .18 ? palette.gold : palette.ivory;
        brightness = .67 + .25 * facing;
        size += .15;
      } else if (surface < .95) {
        // 九颗草莓沿顶面成圈；下部收尖、肩部饱满，顶端另撒绿色叶片。
        const berry = Math.floor(Math.random() * CAKE.berries);
        const berryAngle = berry * TAU / CAKE.berries + .13;
        const berrySize = .90 + .13 * Math.sin(berry * 4.17);
        const cx = Math.cos(berryAngle) * 1.43, cz = Math.sin(berryAngle) * 1.43;
        if (Math.random() < .13) {
          const leafAngle = Math.floor(Math.random() * 5) * TAU / 5 + berryAngle;
          const reach = Math.random() * .25;
          x = cx + Math.cos(leafAngle) * reach;
          z = cz + Math.sin(leafAngle) * reach;
          y = CAKE.top + .69 * berrySize + Math.sin(reach / .25 * Math.PI) * .045;
          color = palette.leaf; brightness = .55 + Math.random() * .35; size = 1.35 + Math.random();
        } else {
          const t = Math.random();
          const phi = Math.random() * TAU;
          const r = .34 * Math.pow(t, .55) * Math.sqrt(Math.max(0, 1 - t)) * 1.75 * berrySize;
          const lean = (1 - t) * .10;
          x = cx + Math.cos(phi) * r + Math.cos(berryAngle) * lean;
          z = cz + Math.sin(phi) * r + Math.sin(berryAngle) * lean;
          y = CAKE.top + .05 + t * .67 * berrySize;
          const sugar = Math.random() < .15;
          color = sugar ? palette.ivory : Math.random() < .38 ? palette.blush : palette.berry;
          brightness = sugar ? .94 : .55 + .37 * Math.max(0, Math.sin(phi));
          size = sugar ? 1.05 + Math.random() * .6 : 1.45 + Math.random() * 1.0;
        }
      } else {
        // 少量漂浮糖光围住蛋糕，不连成新的波环。
        const haloAngle = Math.random() * TAU, haloRadius = 2.55 + Math.random() * .75;
        x = Math.cos(haloAngle) * haloRadius;
        z = Math.sin(haloAngle) * haloRadius;
        y = CAKE.bottom + Math.random() * (height + 1.3);
        color = Math.random() < .3 ? palette.blush : palette.gold;
        brightness = .18 + Math.random() * .30;
        size = .8 + Math.random() * 1.3;
      }
      this._cakeTargets[j] = x;
      this._cakeTargets[j + 1] = y;
      this._cakeTargets[j + 2] = z;
      putColor(this._cakeColors, j, color, brightness * (.9 + Math.random() * .1));
      this._sizes[i] = size;
      this._phases[i] = Math.random() * TAU;

      // 相册与文字沿用同一组粒子，转场不创建新几何体。
      const polar = Math.random() * 2 - 1;
      const azimuth = Math.random() * TAU;
      const r = Math.cbrt(Math.random());
      const horizontal = Math.sqrt(1 - polar * polar);
      this._cloudTargets[j] = 5.8 * r * horizontal * Math.cos(azimuth);
      this._cloudTargets[j + 1] = 3.32 * r * polar;
      this._cloudTargets[j + 2] = 3.8 * r * horizontal * Math.sin(azimuth);
      const tint = Math.random();
      putColor(this._airColors, j, tint < .62 ? palette.cream
        : tint < .90 ? palette.gold : palette.blush, .68 + Math.random() * .24);
    }
  }

  _buildCandles() {
    const perCandle = 160;
    const total = CANDLES.length * perCandle;
    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const phases = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const candle = CANDLES[Math.floor(i / perCandle)];
      const h = Math.random();
      const angle = Math.random() * TAU;
      const j = i * 3;
      positions[j] = candle.x + Math.cos(angle) * .047;
      positions[j + 1] = CANDLE_BASE + h * candle.height;
      positions[j + 2] = candle.z + Math.sin(angle) * .047;
      const stripe = Math.sin(h * TAU * 13 + angle * .35) > .1;
      putColor(colors, j, stripe ? this._palette.gold : this._palette.ivory, .83 + Math.random() * .15);
      sizes[i] = 1.45 + Math.random() * .55;
      phases[i] = Math.random() * TAU;
    }
    this._candleMaterial = makeMaterial(this.reducedMotion, 0.85);
    this._candles = makePoints(positions, colors, sizes, phases, this._candleMaterial);
    this._candles.name = 'ParticleCandles';
    this.group.add(this._candles);

    const flameCount = CANDLES.length * FLAME_POINTS_PER_CANDLE;
    this._flamePositions = new Float32Array(flameCount * 3);
    this._flameSeeds = new Float32Array(flameCount);
    const flameColors = new Float32Array(flameCount * 3);
    const flameSizes = new Float32Array(flameCount);
    const flamePhases = new Float32Array(flameCount);
    for (let i = 0; i < flameCount; i++) {
      this._flameSeeds[i] = Math.random();
      flamePhases[i] = Math.random() * TAU;
      flameSizes[i] = 2.2 + Math.random() * 1.5;
      putColor(flameColors, i * 3, i % 3 ? this._palette.gold : this._palette.ivory, 1);
    }
    this._flameMaterial = makeMaterial(this.reducedMotion, 0.92);
    this._flames = makePoints(this._flamePositions, flameColors, flameSizes,
      flamePhases, this._flameMaterial);
    this._flames.name = 'CandleFlames';
    this._flames.renderOrder = 2;
    this.group.add(this._flames);
    this._updateFlames(0);
  }

  _buildPlate() {
    const segments = 160;
    const positions = new Float32Array(segments * 3);
    for (let i = 0; i < segments; i++) {
      const angle = i / segments * TAU;
      positions[i * 3] = Math.cos(angle) * CAKE.plateRadius;
      positions[i * 3 + 1] = CAKE.bottom - .08;
      positions[i * 3 + 2] = Math.sin(angle) * CAKE.plateRadius;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this._plateMaterial = new THREE.LineBasicMaterial({
      color: 0xc7a466, transparent: true, opacity: 0.28, depthWrite: false,
    });
    this._plate = new THREE.LineLoop(geometry, this._plateMaterial);
    this._plate.name = 'CakePlateRing';
    this.group.add(this._plate);
  }

  setShape(shape) {
    if (shape !== 'cake' && shape !== 'cloud') {
      throw new RangeError('ParticleCake.setShape 只接受 cake 或 cloud');
    }
    if (this._disposed) return this;
    this._mode = shape;
    this._targetPositions = shape === 'cake' ? this._cakeTargets : this._cloudTargets;
    this._targetColors = shape === 'cake' ? this._cakeColors : this._airColors;
    return this;
  }

  setText(text) {
    if (this._disposed) return this;
    const value = String(text ?? '').replace(/\r\n?/g, '\n').trim();
    if (!value) return this.setShape('cloud');
    if (value === this._lastText) {
      this._mode = 'text';
      this._targetPositions = this._textTargets;
      this._targetColors = this._airColors;
      return this;
    }
    if (!this._canvas) {
      if (typeof document !== 'undefined') {
        this._canvas = document.createElement('canvas');
      } else if (typeof OffscreenCanvas !== 'undefined') {
        this._canvas = new OffscreenCanvas(1024, 384);
      } else {
        throw new Error('ParticleCake.setText 需要 Canvas 2D 或 OffscreenCanvas');
      }
      this._canvas.width = 1024;
      this._canvas.height = 384;
      this._context = this._canvas.getContext('2d', { willReadFrequently: true });
    }
    const context = this._context;
    if (!context) throw new Error('无法创建文字粒子所需的 Canvas 2D 上下文');
    const width = this._canvas.width;
    const height = this._canvas.height;
    const lines = value.split('\n');
    // 使用本机中英文字体，不触发字体下载；按实际字形边界保持宽高比。
    const fontFamily = '"Ma Shan Zheng", "Noto Serif SC", "Songti SC", "Microsoft YaHei", Georgia, serif';
    context.font = `600 180px ${fontFamily}`;
    let widest = 1;
    for (const line of lines) widest = Math.max(widest, context.measureText(line).width);
    const fontSize = 180 * Math.min((width - 80) / widest,
      (height - 64) / (lines.length * 180 * 1.15));
    context.clearRect(0, 0, width, height);
    context.font = `600 ${fontSize}px ${fontFamily}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffffff';
    for (let i = 0; i < lines.length; i++) {
      context.fillText(lines[i], width * 0.5,
        height * 0.5 + (i - (lines.length - 1) * 0.5) * fontSize * 1.15);
    }
    const pixels = context.getImageData(0, 0, width, height).data;
    const samples = [];
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        if (pixels[(y * width + x) * 4 + 3] < 100) continue;
        samples.push(y * width + x);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    if (!samples.length) return this.setShape('cloud');
    const scale = Math.min(8 / (maxX - minX + 3), 3 / (maxY - minY + 3));
    const centerX = (minX + maxX) * 0.5;
    const centerY = (minY + maxY) * 0.5;
    for (let i = 0; i < this.count; i++) {
      const pixel = samples[Math.floor(Math.random() * samples.length)];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      const j = i * 3;
      this._textTargets[j] = (x - centerX + (Math.random() - 0.5) * 1.5) * scale;
      this._textTargets[j + 1] = (centerY - y + (Math.random() - 0.5) * 1.5) * scale;
      this._textTargets[j + 2] = 0;
    }
    this._lastText = value;
    this._mode = 'text';
    this._targetPositions = this._textTargets;
    this._targetColors = this._airColors;
    return this;
  }

  setPresence(value) {
    // 0 隐藏 → 1 完整。谢幕渐隐在着色器里做，避免每帧遍历颜色数组。
    const v = Math.min(1, Math.max(0, Number(value) || 0));
    this.presence = v;
    this._material.uniforms.uPresence.value = v;
    this._candleMaterial.uniforms.uPresence.value = v;
    this._flameMaterial.uniforms.uPresence.value = v;
    this._plateMaterial.opacity = this._cakeWeight * .28 * v;
  }

  setPixelRatio(ratio) {
    for (const material of [this._material, this._candleMaterial, this._flameMaterial]) material.uniforms.uPixelRatio.value = ratio;
  }

  setCandlesLit(lit) {
    if (!this._disposed) this._candlesLit = Boolean(lit);
    return this;
  }

  _updateFlames(time) {
    const movingTime = this.reducedMotion ? 0 : time;
    for (let i = 0; i < this._flameSeeds.length; i++) {
      const candle = CANDLES[Math.floor(i / FLAME_POINTS_PER_CANDLE)];
      const seed = this._flameSeeds[i];
      const h = (seed + movingTime * 0.72) % 1;
      const angle = i * 2.399963 + movingTime * 0.9;
      const radius = .073 * Math.sqrt(Math.sin(h * Math.PI)) * (1 - h * .62);
      const sway = Math.sin(movingTime * 3.4 + h * 5 + candle.x) * .019 * h;
      const j = i * 3;
      this._flamePositions[j] = candle.x + Math.cos(angle) * radius + sway;
      this._flamePositions[j + 1] = CANDLE_BASE + candle.height + h * .30;
      this._flamePositions[j + 2] = candle.z + Math.sin(angle) * radius * .75;
    }
    this._flames.geometry.attributes.position.needsUpdate = true;
  }

  update(dt, elapsed) {
    if (this._disposed) return;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this._time = Number.isFinite(elapsed) ? Math.max(0, elapsed) : this._time + step;
    // 指数阻尼与帧率无关；只改现有 TypedArray，不在动画帧中重建目标或对象。
    const damping = -Math.expm1(-step * (this.reducedMotion ? 12 : 4.2));
    const colorDamping = -Math.expm1(-step * 4);
    const isCake = this._mode === 'cake';
    const isCloud = this._mode === 'cloud';
    const drift = isCloud && !this.reducedMotion ? 1 : 0;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      const phase = this._phases[i];
      const tx = this._targetPositions[j] + drift * Math.sin(this._time * 0.24 + phase) * 0.16;
      const ty = this._targetPositions[j + 1] + drift * Math.cos(this._time * 0.29 + phase * 2) * 0.12;
      const tz = this._targetPositions[j + 2] + drift * Math.sin(this._time * 0.21 + phase * 3) * 0.15;
      this._positions[j] += (tx - this._positions[j]) * damping;
      this._positions[j + 1] += (ty - this._positions[j + 1]) * damping;
      this._positions[j + 2] += (tz - this._positions[j + 2]) * damping;
      this._colors[j] += (this._targetColors[j] - this._colors[j]) * colorDamping;
      this._colors[j + 1] += (this._targetColors[j + 1] - this._colors[j + 1]) * colorDamping;
      this._colors[j + 2] += (this._targetColors[j + 2] - this._colors[j + 2]) * colorDamping;
    }
    this._points.geometry.attributes.position.needsUpdate = true;
    this._points.geometry.attributes.aColor.needsUpdate = true;
    const fade = -Math.expm1(-step * 5.5);
    this._cakeWeight += ((isCake ? 1 : 0) - this._cakeWeight) * fade;
    this._flameWeight += ((isCake && this._candlesLit ? 1 : 0) - this._flameWeight) * fade;
    const uniforms = this._material.uniforms;
    uniforms.uTime.value = this._time;
    uniforms.uOpacity.value += ((isCloud ? 0.52 : 0.98) - uniforms.uOpacity.value) * fade;
    uniforms.uSizeScale.value += ((this._mode === 'text' ? 0.88 : 1) - uniforms.uSizeScale.value) * fade;
    this._candleMaterial.uniforms.uOpacity.value = this._cakeWeight * 0.85;
    this._candleMaterial.uniforms.uTime.value = this._time;
    this._flameMaterial.uniforms.uOpacity.value = this._flameWeight * 0.92;
    this._flameMaterial.uniforms.uTime.value = this._time;
    this._plateMaterial.opacity = this._cakeWeight * .28 * this.presence;
    this._candles.visible = this._cakeWeight > 0.004;
    this._plate.visible = this._cakeWeight > 0.004;
    this._flames.visible = this._flameWeight > 0.004;
    if (this._flames.visible) this._updateFlames(this._time);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    for (const object of [this._points, this._candles, this._flames, this._plate]) {
      object.geometry.dispose();
      object.material.dispose();
      this.group.remove(object);
    }
    this.group.removeFromParent();
    this._canvas = null;
    this._context = null;
  }
}
