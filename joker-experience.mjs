// 雪夜圣诞树：按 snowletter 源码的结构复刻，保留逐枝生长、代码雨、信使光点、
// 双色光带、礼盒、烟花、星与落雪；配色改为深紫夜空配铜金与冷银。
const canvas = document.getElementById('winter-tree');
const ctx = canvas.getContext('2d', { alpha: false });
const replay = document.getElementById('replay-lights');
const snow = document.getElementById('toggle-snow');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

const TAU = Math.PI * 2;
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const x = clamp(value); return x * x * (3 - 2 * x); };

let state = 82361;
function random() {
  state = (1664525 * state + 1013904223) >>> 0;
  return state / 4294967296;
}
const between = (low, high) => low + random() * (high - low);
const pick = list => list[Math.floor(random() * list.length)];
const gauss = () => random() + random() + random() - 1.5;
const rgba = (r, g, b, a) => `rgba(${r},${g},${b},${Math.max(0, a)})`;

function surface(w, h) {
  const element = document.createElement('canvas');
  element.width = Math.ceil(w);
  element.height = Math.ceil(h);
  return element;
}
function wash(context, x, y, radius, stops, rx = 1, ry = 1) {
  context.save();
  context.translate(x, y);
  context.scale(rx, ry);
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, radius);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  context.fillStyle = gradient;
  context.fillRect(-radius, -radius, radius * 2, radius * 2);
  context.restore();
}
function line(context, points, color, width = 1, close = false) {
  context.beginPath();
  points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)));
  if (close) context.closePath();
  if (color) { context.strokeStyle = color; context.lineWidth = width; context.stroke(); }
}
function polygon(context, points, color) {
  line(context, points, null, 1, true);
  context.fillStyle = color;
  context.fill();
}
function flare(context, x, y, radius, color) {
  context.save();
  context.translate(x, y);
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(0, -radius);
  context.quadraticCurveTo(radius * 0.06, -radius * 0.08, radius * 0.72, 0);
  context.quadraticCurveTo(radius * 0.07, radius * 0.06, 0, radius);
  context.quadraticCurveTo(-radius * 0.05, radius * 0.08, -radius * 0.72, 0);
  context.quadraticCurveTo(-radius * 0.06, -radius * 0.07, 0, -radius);
  context.fill();
  context.restore();
}

const crownY = 104;
const foot = 545;
const project = (x, y, z) => [x, y + z * 0.16];

const branches = [];
const baubles = [];
const glints = [];
const jets = [];
const snowflakes = [];
const bursts = [];
const needles = ['#f6e3c4', '#d9b98a', '#f3d7a4', '#b98f62', '#fff3da', '#e8cfae', '#c9a273'];

for (let tier = 0; tier < 26; tier++) {
  const u = (tier + 0.3) / 26;
  const half = 8 + 171 * u ** 0.94;
  const y = crownY + u * (foot - crownY - 28);
  const count = 12 + Math.floor(u * 8);
  for (let j = 0; j < count; j++) {
    const angle = (j / count) * TAU + tier * 2.399 + between(-0.1, 0.1);
    const radius = half * between(0.72, 1.08);
    const z = Math.sin(angle) * radius;
    const x = Math.cos(angle) * radius;
    const arm = { z, x, y, radius, drop: between(11, 27) + u * 17, shade: Math.sin(angle) * 0.5 + 0.5, pts: [] };
    const total = Math.ceil(12 + radius * 0.37);
    for (let k = 0; k < total; k++) {
      const f = between(0.09, 1);
      const len = between(3, 9) * (1.2 - 0.44 * f) * (1 + 0.28 * u);
      const sign = random() < 0.5 ? -1 : 1;
      const px = x * f + gauss() * 3.2;
      const py = y + arm.drop * (f ** 0.83) - 11 * f ** 3 + z * f * 0.16 + gauss() * 2.9;
      const dx = Math.cos(angle) * len * (0.2 + random() * 0.6) + sign * len * 0.5;
      const dy = -len * between(0.48, 1.15);
      arm.pts.push({ f, px, py, dx, dy, h: random(), w: between(0.35, 0.9), col: pick(needles) });
      if (random() < 0.008) glints.push({ arm, f, x: px, y: py, r: between(0.9, 3.1), phase: between(0, TAU), spd: between(0.75, 1.8) });
    }
    branches.push(arm);
  }
}
branches.sort((a, b) => a.z - b.z);

for (let j = 0; j < 71; j++) {
  const u = Math.sqrt(between(0.005, 0.97));
  const angle = between(-0.23, Math.PI + 0.23);
  const rad = (9 + 164 * u) * between(0.75, 1.01);
  const z = Math.sin(angle) * rad;
  baubles.push({
    x: Math.cos(angle) * rad,
    y: crownY + u * (foot - crownY - 30) + z * 0.16,
    r: between(2.4, 5.4) * (0.68 + 0.68 * u),
    tone: pick(['gold', 'gold', 'silver', 'silver', 'pearl', 'copper', 'violet']),
    z,
  });
}

// 与雪信同结构的金属球渐变，只把蓝银换成紫铜与冷银。
const metal = {
  gold: ['#fff4d0', '#f0cf95', '#b98a4f', '#6b5540'],
  silver: ['#ffffff', '#e2ecf7', '#8fa4bd', '#44536b'],
  pearl: ['#fff8ee', '#f0e2cf', '#aea6a9', '#605d6b'],
  copper: ['#ffe0cf', '#d79a74', '#9b5f45', '#4f3429'],
  violet: ['#f7ecff', '#c9aede', '#8a6fa4', '#3d3457'],
};
function ball(context, item) {
  const { x, y, r } = item;
  const palette = metal[item.tone];
  line(context, [[x, y - r * 2], [x, y - r]], '#a9a0a4', 0.55);
  context.fillStyle = '#c9b18b';
  context.fillRect(x - r * 0.25, y - r - 1.3, r * 0.5, 1.7);
  const gradient = context.createRadialGradient(x - r * 0.39, y - r * 0.43, 0.12, x + r * 0.12, y + r * 0.15, r * 1.15);
  [0, 0.25, 0.73, 0.92, 1].forEach((at, index) => gradient.addColorStop(at, [palette[0], palette[1], palette[2], palette[3], palette[2]][index]));
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(x, y, r, 0, TAU);
  context.fill();
  context.fillStyle = '#ffffffdf';
  context.beginPath();
  context.ellipse(x - r * 0.31, y - r * 0.46, r * 0.22, r * 0.12, -0.5, 0, TAU);
  context.fill();
}

const wire = [];
for (const strand of [0, 1]) {
  const points = [];
  for (let i = 0; i <= 690; i++) {
    const u = i / 690;
    const angle = u * TAU * (strand ? 4.8 : 4.15) + (strand ? 1.95 : -0.62);
    const r = (5 + 186 * u ** 0.9) * (strand ? 1.04 : 1);
    const z = r * Math.sin(angle);
    points.push({ x: Math.cos(angle) * r, y: crownY - 6 + u * 426 + z * 0.14, front: z >= 0, u });
  }
  wire.push(points);
}
function ribbon(context, strand, front, progress) {
  const points = wire[strand];
  let chain = [];
  function draw() {
    if (chain.length > 1) {
      const pts = chain.map(p => [p.x, p.y]);
      const gold = strand === 1;
      const alpha = front ? 1 : 0.35;
      const layers = gold
        ? [[3, 'rgba(240,181,116,.16)'], [1, 'rgba(250,206,142,.78)'], [0.4, '#fff4d7']]
        : [[12, 'rgba(148,170,255,.05)'], [7, 'rgba(176,196,255,.12)'], [3.3, 'rgba(208,224,255,.62)'], [1.4, '#f4f7ff']];
      for (const [width, color] of layers) {
        context.globalAlpha = alpha;
        line(context, pts, color, width);
      }
      context.globalAlpha = 1;
      for (let j = 2; j < chain.length; j += 7) {
        const p = chain[j];
        context.fillStyle = gold ? '#ffecc0' : '#f4f8ff';
        context.fillRect(p.x - 0.5, p.y - 0.6, 1.15, 1.2);
      }
    }
    chain = [];
  }
  for (const p of points) {
    if (p.u < 1 - progress || p.front !== front) { if (chain.length) draw(); }
    else chain.push(p);
  }
  if (chain.length) draw();
}

const plate = surface(1040, 1240);
const plateCtx = plate.getContext('2d');
plateCtx.scale(2, 2);
plateCtx.translate(260, 0);
plateCtx.lineCap = 'round';
const strokes = [];
const queueStroke = (time, kind, params) => strokes.push({ time, kind, params });
const onBranch = (branch, f) => project(branch.x * f, branch.y + branch.drop * f ** 0.83 - 11 * f ** 3, branch.z * f);

for (const branch of branches) {
  const height = (foot - branch.y) / (foot - crownY);
  branch.birth = 0.85 + height * 1.95 + between(0, 2.25) + 0.54 * Math.sin(branch.y * 0.04 + branch.x * 0.016);
  branch.duration = between(0.83, 1.63);
  const spine = rgba(196, 180, 165, 0.29 + 0.34 * branch.shade);
  let previous = onBranch(branch, 0);
  for (let i = 1; i <= 20; i++) {
    const f = i / 20;
    const next = onBranch(branch, f);
    queueStroke(branch.birth + branch.duration * f, 'line', [...previous, ...next, spine, 0.72]);
    previous = next;
  }
  for (const n of branch.pts) {
    const reach = branch.birth + branch.duration * n.f;
    const bud = reach + 0.09 + n.h * 0.2;
    const midX = n.px + n.dx * 0.46;
    const midY = n.py + n.dy * 0.46;
    const tipX = n.px + n.dx;
    const tipY = n.py + n.dy;
    const alpha = (0.28 + 0.57 * branch.shade) * (0.57 + 0.43 * n.h);
    queueStroke(bud, 'line', [n.px, n.py, midX, midY, n.col, n.w, alpha]);
    queueStroke(bud + 0.13, 'line', [midX, midY, tipX, tipY, n.col, n.w, alpha]);
    if (n.h > 0.39) queueStroke(bud + 0.31 + n.h * 0.16, 'dot', [tipX, tipY, n.w * (branch.z > 0 ? 1.17 : 0.78), n.col, alpha]);
    if (n.h > 0.83) queueStroke(bud + 0.54, 'dot', [n.px, n.py, n.w * 1.2, n.col, 0.92]);
    if (branch.z > 0 && n.h > 0.946) queueStroke(bud + 0.6, 'star', [tipX, tipY, 2 + n.w * 2.4, '#fff8e6', 0.65]);
  }
}
strokes.sort((a, b) => a.time - b.time);
let cursor = 0;
let paintTime = -1;
function grow(time) {
  if (time < paintTime) {
    plateCtx.clearRect(-260, 0, 520, 620);
    cursor = 0;
  }
  while (cursor < strokes.length && strokes[cursor].time <= time) {
    const { kind, params } = strokes[cursor++];
    if (kind === 'line') {
      plateCtx.globalAlpha = params[6] ?? 1;
      plateCtx.strokeStyle = params[4];
      plateCtx.lineWidth = params[5];
      plateCtx.beginPath();
      plateCtx.moveTo(params[0], params[1]);
      plateCtx.lineTo(params[2], params[3]);
      plateCtx.stroke();
    } else {
      plateCtx.globalAlpha = params[4];
      plateCtx.fillStyle = params[3];
      if (kind === 'dot') {
        plateCtx.beginPath();
        plateCtx.arc(params[0], params[1], params[2], 0, TAU);
        plateCtx.fill();
      } else flare(plateCtx, params[0], params[1], params[2], params[3]);
    }
  }
  plateCtx.globalAlpha = 1;
  paintTime = time;
}

baubles.sort((a, b) => a.z - b.z);
for (const item of baubles) item.appear = 4.3 + between(0, 1.85);
const chosen = branches.filter((branch, index) => index % 19 === 0 && Math.abs(branch.x) > 6);
for (const [index, branch] of chosen.entries()) jets.push({ branch, row: index * 5, lane: between(0, 1), travel: between(0.68, 1.1) });
for (let i = 0; i < 220; i++) snowflakes.push({ x: random(), y: random(), d: random(), p: between(0, TAU) });
for (let i = 0; i < 3; i++) {
  const sparks = [];
  for (let n = 0; n < 105; n++) {
    const angle = between(0, TAU);
    const z = between(-1, 1);
    const r = Math.sqrt(1 - z * z);
    sparks.push([Math.cos(angle) * r, Math.sin(angle) * r, random()]);
  }
  bursts.push(sparks);
}

const presents = [
  [-188, 541, 25, 30, 12, 'plum'], [-166, 537, 18, 23, 10, 'cream'], [-144, 550, 32, 24, 13, 'rose'],
  [-136, 563, 24, 33, 11, 'plum'], [-61, 566, 37, 17, 13, 'cream'], [-21, 577, 19, 15, 10, 'rose'],
  [30, 566, 34, 28, 14, 'plum'], [31, 531, 20, 13, 9, 'cream'], [92, 557, 18, 15, 7, 'rose'],
];
function gift(context, [x, y, w, h, k, material]) {
  const palette = {
    plum: ['#2d2144', '#1b142e', '#5b4576', '#e3c9a0'],
    cream: ['#d3c8c1', '#948781', '#f0e9e3', '#bc9a63'],
    rose: ['#7a4b5c', '#52303f', '#b4808f', '#f0dcb6'],
  }[material];
  const depth = k * 0.45;
  wash(context, x + w * 0.5, y + 1, w, [[0, '#0a061380'], [1, '#0b081700']], 1.3, 0.18);
  polygon(context, [[x, y - h], [x + w, y - h + 2], [x + w, y + 2], [x, y]], palette[0]);
  polygon(context, [[x + w, y - h + 2], [x + w + k, y - h - depth], [x + w + k, y - depth], [x + w, y + 2]], palette[1]);
  polygon(context, [[x, y - h], [x + k, y - h - depth - 2], [x + w + k, y - h - depth], [x + w, y - h + 2]], palette[2]);
  line(context, [[x, y - h], [x + w, y - h + 2], [x + w + k, y - h - depth]], '#d8c8bd90', 0.55);
  for (let i = 2; i < w; i += 3) line(context, [[x + i, y - h + i / w * 2], [x + i, y + i / w * 2]], '#c4b1a91c', 0.5);
  const knotX = x + w * 0.42;
  const bow = w * 0.15;
  polygon(context, [[knotX, y - h + 0.8], [knotX + bow, y - h + 1], [knotX + bow, y + 1], [knotX, y + 0.7]], palette[3]);
  polygon(context, [[knotX, y - h + 0.8], [knotX + k, y - h - depth - 1], [knotX + k + bow, y - h - depth - 1], [knotX + bow, y - h + 1]], palette[3]);
  const knot = [knotX + k * 0.5 + bow * 0.5, y - h - depth * 0.5];
  for (const dir of [-1, 1]) {
    context.beginPath();
    context.moveTo(...knot);
    context.bezierCurveTo(knot[0] + dir * 9, knot[1] - 9, knot[0] + dir * 11, knot[1] - 1, ...knot);
    context.strokeStyle = palette[3];
    context.lineWidth = 1.2;
    context.stroke();
  }
}

let W;
let H;
let S;
let X;
let Y;
let back;
let compact;
let many = false;
let started = performance.now();
let frame;
let manual = false;
let codeSheet;
let codeLeft;
let codeTop;
let codeWidth;
let codeHeight;
let leading;
let cycle;

// 代码雨内容与雪信一致，只是配色改为暖金/紫。
const score = [
  'function growFir(seed) {', '  const fir = root(seed);', '  for (const bud of fir) {', '    branch(bud).open();', '  }', '  return fir;', '}', '', '',
  'const frost = new Frost();', 'for (const tip of needles) {', '  frost.settle(tip, {', '    tint: "moon silver",', '    weight: 0.08', '  });', '}', '', '',
  'function windLights(fir) {', '  const silk = spiral(fir);', '  silk.wind("ice blue");', '  silk.wind("pale gold");', '  silk.follow(starlight);', '}', '', '',
  'const snow = field("night");', 'snow.drift({', '  wind: 0.12,', '  depth: "far to near"', '});', 'snow.reflect(theStar);', '', ''
];

function setup() {
  W = canvas.clientWidth;
  H = canvas.clientHeight;
  const density = Math.min(devicePixelRatio || 1, 1.7);
  canvas.width = Math.round(W * density);
  canvas.height = Math.round(H * density);
  compact = W / H < 0.8;
  S = compact ? Math.min(W / 450, H / 742) : Math.min(W / 950, H / 640);
  X = W * (compact ? 0.5 : 0.55);
  Y = (H - S * 640) * (compact ? 0.39 : 0.5) + (compact ? -8 : 0);
  back = surface(canvas.width, canvas.height);
  const c = back.getContext('2d');
  c.scale(canvas.width / W, canvas.height / H);
  state = 90212;
  // 深紫夜空，底部带一点暖铜反光。
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#05030d');
  sky.addColorStop(0.42, '#0c0819');
  sky.addColorStop(0.8, '#160f24');
  sky.addColorStop(1, '#0a0714');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);
  wash(c, X, Y + S * 510, 360 * S, [[0, '#9d765299'], [0.38, '#6d533e6e'], [0.75, '#3a2d2838'], [1, '#2b232000']], 1.52, 0.74);
  for (let i = 0; i < 2100; i++) {
    const x = random() * W;
    const y = random() * H;
    c.fillStyle = rgba(228, 214, 255, between(0.055, 0.39));
    const r = between(0.3, 1.6) * S;
    c.fillRect(x, y, r, r);
  }
  for (let i = 0; i < 50; i++) {
    const x = random() * W;
    const y = random() * H;
    const rad = between(1, 9) * S;
    wash(c, x, y, rad, [[0, '#d8c9ff0e'], [0.8, '#e6dcff17'], [0.94, '#d9c8f01b'], [1, '#cebcff00']]);
  }
  c.translate(X, Y);
  c.scale(S, S);
  wash(c, 0, 552, 265, [[0, '#e5d4c394'], [0.34, '#b39a7f6c'], [0.69, '#7b63532a'], [1, '#6a5a4a00']], 1, 0.25);
  for (let i = 0; i < 3800; i++) {
    const x = gauss() * 180;
    const y = 554 + gauss() * (24 + Math.abs(x) * 0.03);
    const r = between(0.25, 1.4);
    c.fillStyle = rgba(232, 219, 243, between(0.04, 0.4) * Math.exp(-Math.abs(x) / 200));
    c.fillRect(x, y, r * 1.8, r * 0.75);
  }
}
function setCode() {
  codeLeft = W * (compact ? 0.037 : 0.065);
  codeTop = H * (compact ? 0.12 : 0.165);
  codeWidth = W * (compact ? 0.43 : 0.365);
  codeHeight = H * (compact ? 0.37 : 0.59);
  const font = compact ? 9.2 : Math.max(11, Math.min(15, W * 0.0115));
  leading = Math.round(font * 1.55);
  cycle = score.length * leading;
  const dpi = canvas.width / W;
  codeSheet = surface(codeWidth * dpi, cycle * dpi);
  const c = codeSheet.getContext('2d');
  c.scale(dpi, dpi);
  c.font = `${font}px Consolas, monospace`;
  c.textBaseline = 'top';
  for (const [index, text] of score.entries()) {
    let x = 0;
    for (const token of text.match(/"[^"]*"|[a-zA-Z]+|[^a-zA-Z"]+/g) || []) {
      c.fillStyle = token[0] === '"' ? '#e8cf9f' : /^(const|for|function|return|of|new)$/.test(token) ? '#d9a9e0' : '#a9a2cc';
      c.fillText(token, x, index * leading);
      x += c.measureText(token).width;
    }
  }
  c.globalCompositeOperation = 'destination-in';
  const fade = c.createLinearGradient(codeWidth * 0.72, 0, codeWidth, 0);
  fade.addColorStop(0, 'white');
  fade.addColorStop(1, 'transparent');
  c.fillStyle = fade;
  c.fillRect(0, 0, codeWidth, cycle);
}
function drawCode(time) {
  const offset = (leading * 2 + time * leading / 4.6) % cycle;
  ctx.save();
  ctx.translate(codeLeft, codeTop);
  for (let y = 0; y < codeHeight;) {
    const src = (offset + y) % cycle;
    const row = src % leading;
    const span = Math.min(leading - row, codeHeight - y, cycle - src);
    if (span < 0.00001) { y += 0.001; continue; }
    const mid = y + span / 2;
    ctx.globalAlpha = 0.28 * smooth(mid / (leading * 2.5)) * smooth((codeHeight - mid) / (leading * 2.5));
    ctx.drawImage(codeSheet, 0, src / cycle * codeSheet.height, codeSheet.width, span / cycle * codeSheet.height, 0, y, codeWidth, span);
    y += span;
  }
  ctx.restore();
}
function couriers(time) {
  for (const jet of jets) {
    const branch = jet.branch;
    const age = time - branch.birth;
    if (age < -jet.travel || age > branch.duration + 0.22) continue;
    let x;
    let y;
    let alpha;
    if (age < 0) {
      const f = smooth(1 + age / jet.travel);
      const row = Math.max(1, Math.floor(codeHeight / leading) - 4);
      const sourceX = (codeLeft + codeWidth * (0.1 + 0.43 * jet.lane) - X) / S;
      const sourceY = (codeTop + (2 + jet.row % row) * leading - ((leading * 2 + (branch.birth - jet.travel) * leading / 4.6) % leading) - Y) / S;
      x = sourceX * (1 - f);
      y = sourceY + (branch.y - sourceY) * f - 30 * Math.sin(Math.PI * f);
      alpha = smooth((age + jet.travel) / 0.22);
    } else {
      [x, y] = onBranch(branch, clamp(age / branch.duration));
      alpha = 1 - smooth((age - branch.duration) / 0.22);
    }
    ctx.globalAlpha = 0.85 * alpha;
    flare(ctx, x, y, 2.1, '#f2e2ff');
  }
  ctx.globalAlpha = 1;
}
function draw(ms) {
  const time = motion.matches && !manual ? 12 : (ms - started) / 1000;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(back, 0, 0);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  drawCode(time);
  ctx.save();
  ctx.translate(X, Y);
  ctx.scale(S, S);
  const fireworks = compact
    ? [[-150, 166, 29], [160, 270, 36], [-132, 364, 21]]
    : [[-257, 96, 41], [Math.min(447, (W - X) / S - 58), 191, 51], [-368, 280, 33]];
  for (let k = 0; k < 3; k++) {
    const [x, y, radius] = fireworks[k];
    const u = (time * 0.12 + k * 0.37 + 0.15) % 1;
    if (u > 0.88) continue;
    for (const [dx, dy, h] of bursts[k]) {
      const spread = radius * (0.22 + 0.9 * Math.sin(u * 1.3)) * (0.94 + 0.09 * h);
      const px = x + dx * spread;
      const py = y + dy * spread + 12 * u * u;
      ctx.fillStyle = rgba(238, 220, 255, Math.sin(u / 0.88 * Math.PI) * (0.2 + 0.6 * h));
      ctx.fillRect(px, py, 0.65 + h, 0.7 + h);
      if (h > 0.65) line(ctx, [[px - dx * 2, py - dy * 2], [px, py]], '#e7d6ff48', 0.55);
    }
  }
  const progress = [smooth((time - 6.05) / 3.2), smooth((time - 6.57) / 3.2)];
  for (let i = 0; i < 2; i++) if (progress[i] > 0) ribbon(ctx, i, false, progress[i]);
  grow(time);
  ctx.drawImage(plate, -260, 0, 520, 620);
  for (const item of baubles) {
    const opacity = smooth((time - item.appear) / 0.78);
    if (opacity) { ctx.globalAlpha = opacity; ball(ctx, item); }
  }
  ctx.globalAlpha = 1;
  for (const glint of glints) {
    if (time < glint.arm.birth + glint.arm.duration * glint.f + 0.7) continue;
    const twinkle = Math.max(0, Math.sin(time * glint.spd + glint.phase)) ** 9;
    if (twinkle > 0.24) { ctx.globalAlpha = twinkle * 0.85; flare(ctx, glint.x, glint.y, glint.r * 1.4, '#fff6ff'); }
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 2; i++) {
    if (!progress[i]) continue;
    ribbon(ctx, i, true, progress[i]);
    if (progress[i] < 1) {
      const list = wire[i];
      const tip = list[Math.round((1 - progress[i]) * (list.length - 1))];
      if (tip.front) {
        wash(ctx, tip.x, tip.y, 8, [[0, '#fff4dcdf'], [1, '#e6d9ff00']]);
        flare(ctx, tip.x, tip.y, 4, '#ffffff');
      }
    }
  }
  if (time < 8) couriers(time);
  ctx.globalAlpha = smooth((time - 9.2) / 0.87);
  // 金星：铜金光晕 + 十角星。
  wash(ctx, 0, 88, 66, [[0, '#fff5dcf5'], [0.16, '#ffd9a8bd'], [0.48, '#e0b07742'], [1, '#e0b07700']]);
  const vertices = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5;
    const k = i % 2 ? 0.48 : 1;
    vertices.push([Math.cos(angle) * 17 * k, 88 + Math.sin(angle) * 17 * k]);
  }
  for (let i = 0; i < 10; i++) polygon(ctx, [[0, 88], vertices[i], vertices[(i + 1) % 10]], i % 2 ? '#ffe5a8' : '#fff7dd');
  for (let i = 0; i < 9; i++) {
    const angle = i * 0.72 + 0.13;
    const len = 26 + (i % 3) * 15;
    line(ctx, [[Math.cos(angle) * 14, 88 + Math.sin(angle) * 14], [Math.cos(angle) * len, 88 + Math.sin(angle) * len]], '#ffeec064', 0.65);
  }
  const beam = ctx.createLinearGradient(-220, 88, 220, 88);
  beam.addColorStop(0, '#e8d7ff00');
  beam.addColorStop(0.47, '#efe2ff44');
  beam.addColorStop(0.5, '#fff4d7be');
  beam.addColorStop(1, '#e8d7ff00');
  ctx.fillStyle = beam;
  ctx.fillRect(-220, 88, 440, 0.8);
  ctx.globalAlpha = 1;
  for (const present of presents) gift(ctx, present);
  ctx.restore();
  const count = many ? 220 : 85;
  for (let i = 0; i < count; i++) {
    const flake = snowflakes[i];
    const f = (flake.y + time * (0.014 + flake.d * 0.035)) % 1;
    const x = flake.x * W + Math.sin(time * 0.34 + flake.p + f * 3) * 9 * S;
    const y = f * H;
    const r = (0.4 + flake.d ** 3 * 3.1) * S;
    ctx.globalAlpha = (0.21 + flake.d * 0.42) * clamp(f * 16) * clamp((1 - f) * 17);
    if (flake.d > 0.9) {
      wash(ctx, x, y, r * 2.5, [[0, '#f4edff88'], [0.63, '#cdc2e75b'], [0.88, '#e6dcff4a'], [1, '#cbbcff00']]);
      continue;
    }
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.3, r), 0, TAU);
    ctx.fillStyle = flake.d > 0.84 ? '#d8cbff' : '#efe6ff';
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (!motion.matches || manual) frame = requestAnimationFrame(draw);
}
function redraw() {
  cancelAnimationFrame(frame);
  setup();
  setCode();
  draw(performance.now());
}

replay.addEventListener('click', () => {
  manual = true;
  started = performance.now();
  cancelAnimationFrame(frame);
  draw(started);
});
snow.addEventListener('click', event => {
  many = !many;
  event.currentTarget.setAttribute('aria-pressed', String(many));
  cancelAnimationFrame(frame);
  draw(performance.now());
});
new ResizeObserver(redraw).observe(canvas);
motion.addEventListener('change', () => { manual = false; redraw(); });
document.addEventListener('visibilitychange', () => {
  cancelAnimationFrame(frame);
  if (!document.hidden) draw(performance.now());
});
redraw();
