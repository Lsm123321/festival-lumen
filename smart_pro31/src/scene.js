import * as THREE from 'three';
import { ParticleCake } from './particles.js';
import { Fireworks } from './fireworks.js';
import { pixelRatioFor } from './galaxy-score.js';
import { CandleDigits } from './candle-digits.js';
import { FireflySwarm } from './fireflies.js';
import { PhotoCloud } from './photos.js';
import { CAKE } from './cake-layout.js';

export class BirthdayScene {
  constructor(container, { onPhoto, onError, reducedMotion = false } = {}) {
    this.container = container; this.onPhoto = onPhoto; this.onError = onError;
    this.reducedMotion = reducedMotion; this.mode = 'cake'; this.rotation = 0; this.tilt = 0; this.drag = null; this.elapsed = 0; this.previous = 0; this.disposed = false; this.idleUntil = 0;
    this.events = new AbortController();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, .1, 100);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    // 透明黑直绘：粒子只在光斑内贡献覆盖率，照片按自身纹理和淡入透明度合成。
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);
    this.scene.add(new THREE.AmbientLight(0xffe4bb, .7));
    const light = new THREE.PointLight(0xffcf88, 8); light.position.set(2, 4, 5); this.scene.add(light);
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.cake = new ParticleCake({ count: matchMedia('(max-width: 600px)').matches ? 6500 : 12000, reducedMotion });
    this.world.add(this.cake.group);
    this.digits = new CandleDigits(container.parentElement, reducedMotion);
    this.fireflies = new FireflySwarm(reducedMotion); this.world.add(this.fireflies.points);
    this.receding = false; this.textRising = false;
    this.photos = new PhotoCloud(); this.world.add(this.photos.group);
    this.fireworks = new Fireworks({ reducedMotion }); this.scene.add(this.fireworks.group);
    // 烟花着色器也输出直通 alpha，不能沿用在不透明背景上的加色混合。
    this.fireworks.group.traverse(object => {
      if (object.isPoints) object.material.blending = THREE.NormalBlending;
    });
    this.buildOrbit();
    this.raycaster = new THREE.Raycaster(); this.pointer = new THREE.Vector2();
    this.resizeObserver = new ResizeObserver(() => this.resize()); this.resizeObserver.observe(container);
    const controls = container.closest('#experience').querySelector('.wish-area');
    // 底栏换行时以实际高度给舞台留位，窄屏不会被操作按钮盖住。
    this.controlsObserver = new ResizeObserver(([entry]) => {
      const height = entry.target.getBoundingClientRect().height;
      document.body.style.setProperty('--ritual-height', `${height}px`);
    });
    this.controlsObserver.observe(controls);
    this.resize(); this.bindEvents();
    this.animate = this.animate.bind(this); this.raf = requestAnimationFrame(this.animate);
  }

  buildOrbit() {
    this.orbits = new THREE.Group(); this.world.add(this.orbits);
    for (let layer = 0; layer < 3; layer++) {
      const points = [];
      for (let i = 0; i <= 160; i++) { const angle = i / 160 * Math.PI * 2; const radius = CAKE.plateRadius + .28 + layer * .32; points.push(new THREE.Vector3(Math.cos(angle) * radius, CAKE.bottom - .13 - layer * .05, Math.sin(angle) * radius)); }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      this.orbits.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xbfa375, transparent: true, opacity: .17 - layer * .04, depthWrite: false })));
    }
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    const mobile = width < 600; this.mobile = mobile;
    this.camera.aspect = width / height;
    // 窄屏增加观察距离，避免云端照片或生日文字被横向裁切。
    const textMode = !['cake', 'cloud'].includes(this.mode);
    const fullStage = ['countdown','celebration'].includes(this.container.closest('#experience')?.dataset.mode);
    const distance = mobile ? (textMode ? 20.7 : this.mode === 'cloud' ? 19 : 13.2) : this.mode === 'cake' ? 12 : 15.5;
    this.camera.position.set(0, mobile ? 2.7 : 3.25, distance); this.camera.lookAt(0, -.2, 0); this.camera.updateProjectionMatrix();
    this.offsetX = mobile || this.mode !== 'cake' || fullStage ? 0 : Math.min(2, width / 600);
    this.world.position.set(this.offsetX, mobile && this.mode === 'cake' && !fullStage ? -.45 : -.1, 0);
    const pixelRatio = pixelRatioFor(width, height, devicePixelRatio, 6_000_000);
    this.cake.setPixelRatio(pixelRatio);
    this.fireflies.setPixelRatio(pixelRatio);
    this.digits.resize();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  bindEvents() {
    const options = { signal: this.events.signal };
    const element = this.container;
    element.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !['cake', 'cloud'].includes(this.mode)) return;
      this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false };
      element.setPointerCapture(event.pointerId); element.classList.add('dragging'); this.idleUntil = this.elapsed + 5;
    }, options);
    element.addEventListener('pointermove', event => {
      if (!this.drag || event.pointerId !== this.drag.id) return;
      const dx = event.clientX - this.drag.x, dy = event.clientY - this.drag.y;
      if (Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY) > 5) this.drag.moved = true;
      this.rotation += dx * .007; this.tilt = THREE.MathUtils.clamp(this.tilt + dy * .003, -.25, .25);
      this.drag.x = event.clientX; this.drag.y = event.clientY;
    }, options);
    const finishDrag = event => {
      if (!this.drag || event.pointerId !== this.drag.id) return;
      if (!this.drag.moved && event.type === 'pointerup' && this.mode === 'cloud') this.selectAt(event.clientX, event.clientY);
      this.drag = null; element.classList.remove('dragging');
      if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
    };
    element.addEventListener('pointerup', finishDrag, options); element.addEventListener('pointercancel', finishDrag, options);
    element.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); this.rotation += event.key === 'ArrowLeft' ? -.2 : .2; }
      if ((event.key === 'Enter' || event.key === ' ') && this.mode === 'cloud') { event.preventDefault(); this.onPhoto?.(0); }
    }, options);
    this.renderer.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); cancelAnimationFrame(this.raf); this.onError?.('图形渲染暂时中断，请重新加载页面。'); }, options);
    document.addEventListener('visibilitychange', () => {
      cancelAnimationFrame(this.raf); this.previous = 0;
      if (!document.hidden && !this.disposed) this.raf = requestAnimationFrame(this.animate);
    }, options);
  }

  selectAt(clientX, clientY) {
    const rect = this.container.getBoundingClientRect();
    this.pointer.set((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const index = this.photos.pick(this.raycaster);
    if (index >= 0) this.onPhoto?.(index);
    return index;
  }
  selectNormalized(pointer) {
    const rect = this.container.getBoundingClientRect();
    return this.selectAt(rect.left + pointer.x * rect.width, rect.top + pointer.y * rect.height);
  }
  setMode(mode) {
    this.mode = mode; this.cake.setShape(mode); this.photos.setVisible(mode === 'cloud');
    this.cake.setCandlesLit(mode === 'cake'); this.rotation = 0; this.tilt = 0; this.resize();
    // 任何一次回到蛋糕/星云模式都恢复完整蛋糕，并清掉上一场演出的余烬。
    this.receding = false; this.textRising = false;
    this.cake.setPresence(1); this.cake.group.position.y = 0;
    this.fireflies.clear();
  }
  setText(text, mode = 'countdown') {
    this.mode = mode; this.cake.setText(text); this.cake.setCandlesLit(false); this.photos.setVisible(false);
    this.fireflies.show();
    this.rotation = 0; this.tilt = 0; this.resize();
  }
  setCountdownDigit(value, immediate=false) { this.digits.show(value, immediate); }
  // 谢幕：蛋糕整体下沉并渐隐，把舞台交给银河；文字阶段粒子再聚回字形。
  setCakeRecede(enabled) {
    this.receding = Boolean(enabled);
    if (!enabled) { this.cake.setPresence(1); this.cake.group.position.y = 0; }
  }
  // 文字阶段：停止下沉，让粒子边升回边聚成字形，形成“尘归字”的连续动作。
  riseForText() {
    this.receding = false;
    this.textRising = true;
  }
  disable() { this.fireflies.clear(); }
  setCandlesLit(lit) { this.cake.setCandlesLit(lit); }
  setGestureRotation(rotation) { this.rotation = THREE.MathUtils.clamp(rotation, -1.6, 1.6); this.idleUntil = this.elapsed + 2; }
  launchFirework(options) { this.fireworks.launch(options); }
  async addPhotos(files) { return this.photos.addFiles(files); }

  animate(now) {
    if (this.disposed || document.hidden) return;
    // 阻尼与烟花均使用解析公式，保留真实时间差，低帧率时仍与倒计时同步。
    const dt = this.previous ? Math.max(0, (now - this.previous) / 1000) : 1 / 60; this.previous = now; this.elapsed += dt;
    if (!this.photoViewing) {
      if (['cake', 'cloud'].includes(this.mode) && !this.drag && this.elapsed > this.idleUntil && !this.reducedMotion && this.photos.focusIndex < 0) this.rotation += dt * (this.mode === 'cloud' ? .055 : .085);
      this.world.rotation.y = THREE.MathUtils.lerp(this.world.rotation.y, this.rotation, 1 - Math.exp(-5 * dt));
      this.world.rotation.x = THREE.MathUtils.lerp(this.world.rotation.x, this.tilt, 1 - Math.exp(-5 * dt));
    }
    this.digits.update(dt); this.fireflies.update(dt);
    this.cake.update(dt, this.elapsed); if(!this.photoViewing)this.photos.update(dt, this.elapsed, this.camera); this.fireworks.update(dt, this.elapsed);
    // 谢幕：蛋糕下沉并按秒衰减存在感；粒子随后在同一高度聚成文字。
    if (this.receding) {
      this.cake.group.position.y += (-1.25 - this.cake.group.position.y) * (1 - Math.exp(-2.1 * dt));
      const current = this.cake.presence ?? 1;
      this.cake.setPresence(Math.max(0, current - dt * 1.15));
    } else if (this.textRising) {
      const group = this.cake.group;
      group.position.y += (0 - group.position.y) * (1 - Math.exp(-3.2 * dt));
      const presence = Math.min(1, (this.cake.presence ?? 1) + dt * 1.5);
      this.cake.setPresence(presence);
      if (presence >= 1 && Math.abs(group.position.y) < .012) { group.position.y = 0; this.textRising = false; }
    }
    this.orbits.visible = this.mode === 'cake';
    this.renderer.render(this.scene, this.camera); this.raf = requestAnimationFrame(this.animate);
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.events.abort(); this.resizeObserver.disconnect();
    this.controlsObserver.disconnect(); document.body.style.removeProperty('--ritual-height');
    this.digits.dispose(); this.fireflies.dispose(); this.cake.dispose(); this.photos.dispose(); this.fireworks.dispose();
    this.orbits.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
