import * as THREE from 'three';
import { MAX_PHOTOS, validatePhoto, fitImage } from './photo-utils.js';

const TITLES = ['金色山脊', '夜色山影', '粉霞远山', '灰蓝山峦', '青灰山谷', '暮紫山影'];

function createMemoryArt(index) {
  const canvas = document.createElement('canvas');
  canvas.width = 600; canvas.height = 600;
  const context = canvas.getContext('2d');
  const colors = [['#d7b387', '#816e69', '#294950'], ['#19283e', '#4b5869', '#152634'], ['#9d7880', '#b69b85', '#454853'], ['#536c79', '#c1b49a', '#293a46'], ['#2e4145', '#9c9c80', '#26383a'], ['#33415c', '#a58b98', '#242941']][index % 6];
  const sky = context.createLinearGradient(0, 0, 0, 600);
  sky.addColorStop(0, colors[0]); sky.addColorStop(.7, colors[1]); sky.addColorStop(1, colors[2]);
  context.fillStyle = sky; context.fillRect(0, 0, 600, 600);
  context.fillStyle = '#f4dfb3'; context.beginPath(); context.arc(390, 170, index % 2 ? 36 : 57, 0, Math.PI * 2); context.fill();
  for (let layer = 0; layer < 3; layer++) {
    context.fillStyle = colors[2]; context.globalAlpha = .38 + layer * .27;
    context.beginPath(); context.moveTo(0, 600);
    for (let x = 0; x <= 600; x += 8) context.lineTo(x, 370 + layer * 65 + Math.sin(x / 140 + index + layer * 2) * 60);
    context.lineTo(600, 600); context.fill();
  }
  context.globalAlpha = .7; context.fillStyle = '#f7e5bb';
  for (let i = 0; i < 28; i++) { const x = (i * 127 + index * 17) % 590, y = (i * 53 + 13) % 310; context.fillRect(x, y, i % 4 === 0 ? 2 : 1, 2); }
  context.globalAlpha = 1;
  return canvas;
}

function framedTexture(image, title) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 620;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e9dfcd'; ctx.fillRect(0, 0, 512, 620);
  const crop = Math.min(image.width, image.height);
  ctx.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 22, 22, 468, 478);
  ctx.fillStyle = '#655a50'; ctx.textAlign = 'center'; ctx.font = '24px serif';
  ctx.fillText(title.slice(0, 14), 256, 550, 440);
  ctx.fillStyle = '#8c8070'; ctx.font = '14px serif'; ctx.fillText('生日相册', 256, 584);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function decodeImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true; clearTimeout(timer); URL.revokeObjectURL(url);
      if (error) reject(error); else resolve(image);
    };
    const timer = setTimeout(() => finish(new Error('图片读取超时')), 12000);
    image.onload = () => finish();
    image.onerror = () => finish(new Error('这张图片无法解码，请换一张试试'));
    image.src = url;
  });
}

export class PhotoCloud {
  constructor() {
    this.group = new THREE.Group();
    this.entries = []; this.cards = []; this.visibleTarget = 0; this.opacity = 0;
    this.focusIndex = -1; this.userCount = 0; this.disposed = false;
    this.quaternion = new THREE.Quaternion();
    for (let i = 0; i < 6; i++) {
      const image = createMemoryArt(i);
      this.entries.push({ title: TITLES[i], image, url: image.toDataURL('image/jpeg', .88), demo: true });
    }
    this.rebuild();
  }

  rebuild() {
    for (const card of this.cards) { card.geometry.dispose(); card.material.map.dispose(); card.material.dispose(); }
    this.group.clear(); this.cards = [];
    const count = this.entries.length;
    this.entries.forEach((entry, i) => {
      const material = new THREE.MeshBasicMaterial({ map: framedTexture(entry.image, entry.title), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 2), material);
      // 分层椭圆布局为照片留出阅读空间，旋转时也保留前后景深。
      const angle = i / count * Math.PI * 2 + Math.PI / 6;
      const radius = count <= 3 ? 2.5 : 3.65;
      mesh.userData = { index: i, target: new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle * 2 + .4) * 1.45, Math.sin(angle) * 2.4), tilt: ((i % 3) - 1) * .09 };
      mesh.position.copy(mesh.userData.target);
      this.group.add(mesh); this.cards.push(mesh);
    });
  }

  async addFiles(files) {
    const errors = []; const staged = []; let added = 0;
    for (const file of Array.from(files)) {
      if (this.disposed) break;
      if (this.userCount + staged.length >= MAX_PHOTOS) { errors.push(`最多保存 ${MAX_PHOTOS} 张照片，请刷新页面后重新选择`); break; }
      const error = validatePhoto(file);
      if (error) { errors.push(`${file.name}：${error}`); continue; }
      try {
        const image = await decodeImage(file);
        if (this.disposed) break;
        // 解码后缩至 1024px，限制 GPU 纹理和内存；不保留原图或发送网络请求。
        const size = fitImage(image.naturalWidth, image.naturalHeight);
        const scaled = document.createElement('canvas'); scaled.width = size.width; scaled.height = size.height;
        scaled.getContext('2d').drawImage(image, 0, 0, size.width, size.height);
        const url = scaled.toDataURL('image/jpeg', .9);
        staged.push({ title: file.name.replace(/\.[^.]+$/, '').slice(0, 30), image: scaled, url, demo: false });
      } catch (error) { errors.push(`${file.name}：${error.message}`); }
    }
    // 整批解码后再提交，避免旧卡片索引暂时对应到新照片。
    if (staged.length && !this.disposed) {
      this.entries = [...(this.userCount ? this.entries : []), ...staged];
      added = staged.length; this.userCount += added; this.focusIndex = -1;
      this.rebuild();
    }
    return { added, total: this.userCount, errors };
  }

  setVisible(visible) { this.visibleTarget = visible ? 1 : 0; if (!visible) this.focusIndex = -1; }
  focus(index) { this.focusIndex = index; }
  update(dt, elapsed, camera) {
    this.opacity += (this.visibleTarget - this.opacity) * (1 - Math.exp(-4 * dt));
    this.group.visible = this.opacity > .005;
    if (!this.group.visible) return;
    this.group.getWorldQuaternion(this.quaternion); this.quaternion.invert();
    this.cards.forEach((card, index) => {
      const focused = this.focusIndex === index;
      const dimmed = this.focusIndex >= 0 && !focused;
      const target = card.userData.target;
      const destination = focused ? new THREE.Vector3(0, .1, 4.1) : target;
      card.position.lerp(destination, 1 - Math.exp(-5 * dt));
      if (!focused) card.position.y += Math.sin(elapsed * .6 + index) * dt * .055;
      const scale = THREE.MathUtils.lerp(card.scale.x, focused ? 1.4 : 1, 1 - Math.exp(-5 * dt));
      card.scale.setScalar(scale);
      card.quaternion.copy(this.quaternion).multiply(camera.quaternion);
      card.rotateZ(focused ? 0 : card.userData.tilt);
      card.material.opacity = this.opacity * (dimmed ? .2 : 1);
    });
  }
  pick(raycaster) {
    if (this.opacity < .5) return -1;
    const hit = raycaster.intersectObjects(this.cards, false)[0];
    return hit ? hit.object.userData.index : -1;
  }
  dispose() {
    this.disposed = true;
    for (const card of this.cards) { card.geometry.dispose(); card.material.map.dispose(); card.material.dispose(); }
    this.entries.length = 0; this.cards.length = 0; this.group.clear();
  }
}
