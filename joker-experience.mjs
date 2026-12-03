const canvas = document.getElementById('winter-tree');
const ctx = canvas.getContext('2d');
const replay = document.getElementById('replay-lights');
const snow = document.getElementById('toggle-snow');
const motion = matchMedia('(prefers-reduced-motion: reduce)');

if (ctx) startScene();
else { replay.disabled = true; snow.disabled = true; }

function startScene() {
  const tau = Math.PI * 2;
  const treeWidth = 520;
  const treeHeight = 630;
  const crown = 78;
  const trunk = 548;
  const tree = document.createElement('canvas');
  tree.width = treeWidth * 2;
  tree.height = treeHeight * 2;
  const branches = tree.getContext('2d');
  branches.scale(2, 2);
  branches.translate(treeWidth / 2, 0);
  branches.lineCap = 'round';

  let seed = 76531;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const between = (low, high) => low + random() * (high - low);
  const limit = value => Math.min(1, Math.max(0, value));
  const ease = value => 1 - (1 - limit(value)) ** 3;

  // 将针叶预绘到透明画布，每帧只处理点亮遮罩、灯带和飞雪。
  const needles = ['#42857b', '#70ac9e', '#9dc9c1', '#d4ece7', '#5c9a91'];
  branches.fillStyle = '#37615a';
  branches.fillRect(-4, crown + 36, 8, trunk - crown - 30);
  for (let level = 20; level >= 0; level--) {
    const fraction = level / 20;
    const origin = crown + fraction * (trunk - crown - 22);
    const radius = 8 + 186 * fraction ** .83;
    for (let arm = 0; arm < 12; arm++) {
      const angle = (arm * tau) / 12 + level * 2.4;
      const x = Math.cos(angle) * radius * between(.62, 1.06);
      const depth = Math.sin(angle);
      const slope = (12 + fraction * 30) * depth + fraction * 21;
      branches.strokeStyle = depth > 0 ? '#6f9f92' : '#366b63';
      branches.globalAlpha = .48;
      branches.lineWidth = 1 + fraction;
      branches.beginPath();
      branches.moveTo(0, origin);
      branches.quadraticCurveTo(x * .48, origin + slope * .3, x, origin + slope);
      branches.stroke();
      for (let index = 0; index < 9 + Math.abs(x) * .38; index++) {
        const position = between(.08, 1.04);
        const nx = x * position + between(-3, 3);
        const ny = origin + slope * position + between(-5, 6);
        branches.strokeStyle = needles[Math.floor(random() * needles.length)];
        branches.globalAlpha = between(.29, depth > 0 ? .82 : .52);
        branches.lineWidth = between(.35, 1.05);
        branches.beginPath();
        branches.moveTo(nx, ny);
        branches.lineTo(nx + x * .047 + between(-6, 6), ny - between(3, 13));
        branches.stroke();
      }
    }
  }
  branches.globalAlpha = 1;

  const ornaments = Array.from({ length: 35 }, (_, index) => {
    const depth = between(.19, .94);
    const angle = index * 2.399;
    return {
      x: Math.cos(angle) * (8 + 176 * depth ** .83) * between(.55, .96),
      y: crown + depth * (trunk - crown) + between(-6, 12),
      depth, size: between(6, 11), phase: between(0, tau),
      suit: index % 4 === 0 ? ['♥', '♠', '♦', '♣'][Math.floor(index / 4) % 4] : '',
      color: index % 3 === 0 ? '#ff968d' : index % 3 === 1 ? '#f8d59a' : '#b9fff0',
    };
  });
  const flakes = Array.from({ length: 130 }, (_, index) => ({
    x: random(), y: random(), drift: between(4, 25), phase: between(0, tau),
    size: index < 94 ? between(.45, 1.25) : between(1.1, 2.7),
    rate: index < 94 ? between(.014, .04) : between(.041, .098),
  }));
  const stars = Array.from({ length: 170 }, () => [random(), random() * .78, between(.35, 1.4), between(.14, .62)]);
  let width = 0, height = 0, cx = 0, cy = 0, scale = 1;
  let frame = 0, previous = 0, elapsed = motion.matches ? 4 : 0, snowTime = 0;
  let snowing = !motion.matches;

  function halo(x, y, radius, color) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, color);
    glow.addColorStop(1, '#0000');
    ctx.fillStyle = glow;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
  function flurry(start, end) {
    for (let i = start; i < end; i++) {
      const flake = flakes[i];
      const y = ((flake.y + snowTime * flake.rate) % 1) * height;
      const x = flake.x * width + Math.sin(flake.phase + snowTime * .6 + y * .01) * flake.drift;
      ctx.fillStyle = i < 94 ? '#c6f5f342' : '#eefcff9c';
      ctx.beginPath();
      ctx.arc(x, y, flake.size, 0, tau);
      ctx.fill();
    }
  }
  function garland(front, progress) {
    ctx.beginPath();
    let continuing = false;
    for (let i = 0; i <= 290; i++) {
      const u = i / 290;
      const a = u * tau * 4.5 - .35;
      const length = 5 + 204 * u ** .9;
      const depth = Math.sin(a);
      if ((depth >= 0) !== front || u < 1 - progress) { continuing = false; continue; }
      const x = Math.cos(a) * length;
      const y = crown + 6 + u * (trunk - crown - 26) + depth * 16;
      if (continuing) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      continuing = true;
    }
    ctx.strokeStyle = front ? '#ffd99632' : '#dec7912a';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = front ? '#ffe2a49e' : '#eec78e57';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = front ? '#fff1c8' : '#ffdd9f75';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function draw() {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#061321');
    sky.addColorStop(.72, '#133137');
    sky.addColorStop(1, '#102831');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    halo(cx, cy + 240 * scale, Math.max(width * .35, height * .45), '#4cd5ac47');
    for (const [x, y, size, alpha] of stars) {
      ctx.fillStyle = `rgb(211 243 247 / ${alpha})`;
      ctx.fillRect(x * width, y * height, size, size);
    }
    if (snowing) flurry(0, 94);
    const horizon = cy + (trunk + 28) * scale;
    ctx.save();
    ctx.translate(cx, horizon);
    ctx.scale(1, .23);
    halo(0, 0, Math.max(width * .44, 155), '#b8e6dc52');
    halo(0, 0, 190 * scale, '#fae4aa54');
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    const progress = ease(elapsed / 2.8);
    ctx.globalAlpha = .40;
    ctx.drawImage(tree, -treeWidth / 2, 0, treeWidth, treeHeight);
    ctx.globalAlpha = 1;
    garland(false, progress);
    ctx.save();
    const edge = trunk - (trunk - crown + 34) * progress;
    ctx.beginPath();
    ctx.rect(-treeWidth / 2, edge, treeWidth, treeHeight - edge);
    ctx.clip();
    ctx.drawImage(tree, -treeWidth / 2, 0, treeWidth, treeHeight);
    ctx.restore();
    garland(true, progress);
    for (const item of ornaments) {
      ctx.globalAlpha = limit((progress + item.depth - 1) * 7);
      if (ctx.globalAlpha === 0) continue;
      ctx.fillStyle = item.color;
      ctx.shadowColor = item.color;
      ctx.shadowBlur = 8;
      if (item.suit) {
        ctx.font = `${Math.round(item.size * 2.3)}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.suit, item.x, item.y);
      } else {
        const radius = item.size * (.35 + .08 * Math.sin(elapsed * 2 + item.phase));
        ctx.beginPath();
        ctx.arc(item.x, item.y, radius, 0, tau);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = ease((elapsed - 1.3) / 1.25);
    halo(0, crown - 13, 64, '#ffd18380');
    ctx.fillStyle = '#fff0c4';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i * tau / 8 - Math.PI / 2;
      const r = i % 2 ? 6 : 22;
      const x = Math.cos(a) * r, y = crown - 13 + Math.sin(a) * r;
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (snowing) flurry(94, flakes.length);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    const density = Math.min(devicePixelRatio || 1, 1.6, Math.sqrt(2_500_000 / (width * height)));
    canvas.width = Math.max(1, Math.round(width * density));
    canvas.height = Math.max(1, Math.round(height * density));
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    const compact = width <= 680;
    scale = Math.min(width * (compact ? .96 : .72) / treeWidth, height * (compact ? .87 : 1.03) / treeHeight);
    cx = width * (compact ? .5 : .59);
    cy = (height - treeHeight * scale) * (compact ? .29 : .39);
    schedule();
  }
  function tick(now) {
    const delta = previous ? Math.min(.06, (now - previous) / 1000) : 0;
    frame = 0;
    previous = now;
    elapsed += delta;
    if (snowing) snowTime += delta;
    draw();
    if (snowing || elapsed < 4) frame = requestAnimationFrame(tick);
    else previous = 0;
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    if (!width || !height || document.hidden) return;
    draw();
    if (snowing || elapsed < 4) frame = requestAnimationFrame(tick);
  }
  replay.addEventListener('click', () => {
    elapsed = motion.matches ? 4 : 0;
    schedule();
  });
  snow.addEventListener('click', () => {
    snowing = !snowing;
    snow.setAttribute('aria-pressed', String(snowing));
    schedule();
  });
  motion.addEventListener('change', () => {
    if (motion.matches) { elapsed = 4; snowing = false; }
    snow.setAttribute('aria-pressed', String(snowing));
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  new ResizeObserver(resize).observe(canvas);
  snow.setAttribute('aria-pressed', String(snowing));
  resize();
}
