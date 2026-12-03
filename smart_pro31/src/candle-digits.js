// 统一字框、手绘衬线和粗细对比，让三个数字切换时有一致的视觉重心。
const GLYPHS = {
  3: 'M23 30 C24 15 37 8 53 8 C72 8 84 19 84 36 C84 52 73 64 59 69 C77 72 88 83 88 103 C88 125 71 139 50 139 C32 139 19 131 15 119 L19 109 C24 126 35 134 50 134 C67 134 75 121 75 104 C75 84 64 74 44 74 L38 74 L38 69 L44 69 C62 68 72 54 72 37 C72 22 64 13 52 13 C40 13 31 20 29 33 Z',
  2: 'M18 37 C21 18 34 8 53 8 C73 8 86 20 86 39 C86 59 74 73 56 91 L26 122 L66 122 C78 122 82 118 86 108 L90 109 L85 136 L15 136 L15 129 L48 91 C67 70 73 54 73 39 C73 23 65 13 52 13 C37 13 28 23 25 39 Z',
  1: 'M54 9 L59 9 L59 118 C59 128 62 131 78 132 L78 136 L28 136 L28 132 C44 131 47 128 47 118 L47 27 L28 36 L26 32 Z',
};
const COLORS = ['#fff3db', '#f8dfb5', '#eebd7d'];
const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => 1 - (1 - clamp(value)) ** 3;
const noise = index => ((Math.imul(index + 713, 2654435761) >>> 8) % 4093) / 4093;

function sampleGlyphs(context) {
  return new Map(Object.entries(GLYPHS).map(([digit, outline]) => {
    const path = new Path2D(outline);
    const points = [];
    // 分格取样保留细衬线，用小偏移打破点阵的横竖条纹。
    for (let y = 9; y < 140; y += 2) {
      for (let x = 15; x < 90; x += 2) {
        const index = y * 97 + x;
        const px = x + noise(index) * 1.35;
        const py = y + noise(index * 11) * 1.35;
        if (!context.isPointInPath(path, px, py)) continue;
        points.push({ x: px - 52, y: py - 74, seed: noise(index * 29), step: noise(index * 53) });
      }
    }
    return [Number(digit), points];
  }));
}

export class CandleDigits {
  constructor(stage, reducedMotion) {
    this.reduced = reducedMotion;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'countdown-digits';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    this.context = this.canvas.getContext('2d');
    this.glyphs = this.context ? sampleGlyphs(this.context) : new Map();
    this.value = null;
    this.previous = null;
    this.elapsed = 0;
    stage.append(this.canvas);
  }

  resize() {
    if (this.canvas.hidden) return;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (pixelWidth !== this.canvas.width) this.canvas.width = pixelWidth;
    if (pixelHeight !== this.canvas.height) this.canvas.height = pixelHeight;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.draw();
  }

  show(value, immediate = false) {
    if (value !== null && !this.glyphs.has(value)) return;
    if (value === null && (immediate || this.reduced || this.value === null)) {
      this.hide();
      return;
    }
    this.previous = !this.reduced && !immediate ? this.value : null;
    this.value = value;
    this.elapsed = immediate ? 1 : 0;
    this.canvas.hidden = false;
    this.resize();
  }

  hide() {
    this.value = this.previous = null;
    this.canvas.hidden = true;
  }

  draw() {
    if (!this.context || !this.width || !this.height) return;
    const { context: pen, width, height, dpr } = this;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, width, height);
    // 字形和粒子的位移一起缩放，横屏也有余量容纳完整笔画。
    const scale = Math.min(width / 150, height / 182, 1.3);
    const centerY = height * .53;
    const paint = (value, leaving) => {
      for (const { x, y, seed, step } of this.glyphs.get(value) || []) {
        const settle = this.reduced ? 1 : ease((this.elapsed - (1 - (y + 66) / 132) * .075) / .28);
        const fade = leaving ? ease(this.elapsed / (this.value === null ? .3 : .16)) : 1 - settle;
        const alpha = leaving ? 1 - fade : .18 + settle * .82;
        if (alpha < .01) continue;
        const spread = fade * (4 + step * 7);
        const px = width * .5 + (x + spread * (seed - .5)) * scale;
        const py = centerY + (y + spread * (leaving ? -.8 : .75)) * scale;
        const radius = Math.max(.27, scale * (.68 + seed * .55));
        pen.globalAlpha = alpha * (.76 + step * .24);
        pen.fillStyle = COLORS[seed < .68 ? 0 : seed < .91 ? 1 : 2];
        pen.beginPath();
        pen.arc(px, py, radius, 0, Math.PI * 2);
        pen.fill();
      }
    };
    paint(this.previous, true);
    paint(this.value, false);
    pen.globalAlpha = 1;
  }

  update(dt) {
    if (this.canvas.hidden || this.reduced || this.elapsed >= .44) return;
    this.elapsed += dt;
    if (this.value === null && this.elapsed >= .3) this.hide();
    else this.draw();
  }

  dispose() { this.canvas.remove(); }
}
