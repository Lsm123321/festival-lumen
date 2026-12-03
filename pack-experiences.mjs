import { getPrizePool, iconURL } from './smart_pro31/src/prizes.js';

const videoPath = './mmexport1796268960547.mp4';
const experiences = {
  birthday: { title: '烛光心愿', color: '#ffc6a5', page: './smart_pro31/birthday.html', explore: '照片星云' },
  fortune: { title: '幸运时刻', color: '#d8afff', page: './smart_pro31/arcade.html', explore: '查看票种' },
  winter: { title: '冬夜星树', color: '#a0f5d2', video: videoPath },
  joker: { title: '假面戏谑', color: '#ff9b98', page: './joker-experience.html' },
};

const sealFields = [
  ['jadeTitle', '我命由我不由天'],
  ['jadeMessage', '御印已落，幸运加持已生效。'],
  ['jadeHint', '下次进入「幸运时刻」，留意票根上的额外祝福。'],
];

export function createJadeReveal(panel, announcement, content) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN') : null;
  const lines = sealFields.map(([key, fallback]) => {
    const value = content?.[key];
    const text = (typeof value === 'string' && value.trim()) || fallback;
    return {
      node: panel.querySelector(`[data-jade="${key}"]`), text,
      glyphs: segmenter ? Array.from(segmenter.segment(text), part => part.segment) : Array.from(text),
    };
  });
  const length = lines.reduce((sum, line) => sum + line.glyphs.length, 0);
  let animation = 0;

  function render(count) {
    for (const { node, glyphs } of lines) {
      node.textContent = glyphs.slice(0, Math.max(0, count)).join('');
      count -= glyphs.length;
    }
  }

  function cancel() {
    cancelAnimationFrame(animation);
    animation = 0;
    panel.hidden = true;
    announcement.textContent = '';
  }

  function play() {
    cancel();
    panel.hidden = false;
    panel.scrollTop = 0;
    // 动画字符不进入读屏队列，始终一次播报完整文案。
    announcement.textContent = lines.map(line => line.text).join('\n');
    if (motion.matches) { render(length); return; }

    const start = performance.now();
    const duration = Math.min(length * 27, 2100);
    let visible = 1;
    render(visible);
    function type(now) {
      const count = Math.min(length, 1 + Math.floor((now - start) / duration * length));
      if (count > visible) { visible = count; render(count); }
      animation = count < length ? requestAnimationFrame(type) : 0;
    }
    animation = requestAnimationFrame(type);
  }

  motion.addEventListener('change', () => {
    if (!motion.matches || panel.hidden) return;
    cancelAnimationFrame(animation);
    animation = 0;
    render(length);
  });
  return { play, cancel };
}

const validPrize = prize => prize && [prize.id, prize.title, prize.content, prize.icon].every(value => typeof value === 'string') &&
  Number.isInteger(prize.bps) && prize.bps >= 0 && prize.bps <= 10_000;

export function createExperiences(dialog, collection, { managed = false } = {}) {
  const title = dialog.querySelector('h2');
  const body = dialog.querySelector('.portal-body');
  const returnButton = dialog.querySelector('[data-return]');
  const replay = dialog.querySelector('[data-replay]');
  const explore = dialog.querySelector('[data-explore]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let active, frame, previousFocus, view, animation = 0, locked = false, transitioning = false;

  function updateControls() {
    returnButton.disabled = locked;
    replay.disabled = explore.disabled = locked || transitioning;
  }

  function teardownView() {
    view?.abort();
    view = null;
    cancelAnimationFrame(animation);
    animation = 0;
    frame = null;
    body.replaceChildren();
    locked = false;
    transitioning = false;
  }

  function note(text) {
    const status = document.createElement('p');
    status.className = 'portal-note';
    status.setAttribute('role', 'status');
    body.append(status);
    status.textContent = text;
    return status;
  }

  function mountFrame(mode) {
    const experience = experiences[active];
    const url = new URL(experience.page, location.href);
    url.searchParams.set('pack', '1');
    if (mode === 'explore') url.searchParams.set('view', 'cloud');
    frame = document.createElement('iframe');
    frame.title = experience.title;
    frame.src = url.href;
    body.replaceChildren(frame);
  }

  async function mountFortune(signal) {
    const status = note('正在同步抽卡进度…');
    try {
      // 离开弹层只取消这次进入，收藏保存队列仍可完成提交。
      await collection.sync();
      if (!signal.aborted && dialog.open) mountFrame('main');
    } catch {
      if (!signal.aborted && dialog.open) status.textContent = '暂时无法同步抽卡进度，请点击「重来」重试。';
    }
  }

  function renderPool(panel, pool, showOdds) {
    if (!pool.length) { panel.append('当前没有可查看的票种。'); return; }
    const list = document.createElement('dl');
    list.className = 'portal-prizes';
    for (const prize of pool) {
      const term = document.createElement('dt');
      const definition = document.createElement('dd');
      const url = prize.icon && iconURL(prize);
      if (url && new URL(url).origin === location.origin) {
        const icon = document.createElement('img');
        icon.src = url;
        icon.alt = '';
        term.append(icon);
      }
      term.append(prize.title);
      if (showOdds) {
        const odds = document.createElement('span');
        odds.className = 'portal-odds';
        odds.textContent = `${(prize.bps / 100).toFixed(2)}%`;
        term.append(odds);
      }
      definition.textContent = prize.content;
      list.append(term, definition);
    }
    panel.append(list);
  }

  function mountExplore(signal) {
    const panel = document.createElement('section');
    panel.className = 'portal-note';
    const heading = document.createElement('h3');
    heading.textContent = active === 'fortune' ? '好运印务 · 票种' : '已解锁的体验';
    panel.append(heading);
    body.append(panel);
    if (active !== 'fortune') {
      for (const [id, entry] of Object.entries(experiences)) {
        if (!collection.has(id) || id === active) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = entry.title;
        button.addEventListener('click', () => open(id));
        panel.append(button);
      }
      if (panel.children.length === 1) panel.append('其他卡牌体验可从抽卡页进入。');
      return;
    }

    if (!managed) { renderPool(panel, getPrizePool(), false); return; }
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    panel.append(status);
    status.textContent = '正在读取票种…';
    void (async () => {
      try {
        const response = await fetch('/api/arcade', {
          method: 'GET', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error('Prize pool is unavailable');
        const { pool } = await response.json();
        if (signal.aborted || !dialog.open) return;
        if (!Array.isArray(pool) || !pool.every(validPrize)) throw new Error('Invalid prize pool');
        renderPool(panel, pool, true);
        status.remove();
      } catch {
        if (!signal.aborted && dialog.open) status.textContent = '暂时无法读取票种，请返回体验后再打开票种列表。';
      }
    })();
  }

  function mount(mode = 'main') {
    teardownView();
    view = new AbortController();
    dialog.dataset.mode = mode;
    explore.textContent = mode === 'explore' ? '继续体验' : experiences[active].explore || '探索已收集的卡牌';
    updateControls();
    const experience = experiences[active];
    if (mode === 'explore' && active !== 'birthday') {
      mountExplore(view.signal);
    } else if (active === 'fortune' && managed) {
      void mountFortune(view.signal);
    } else if (experience.page) {
      mountFrame(mode);
    } else if (experience.video) {
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = experience.video;
      body.append(video);
      // 转场后浏览器可能要求再点一次播放，保留原生控件。
      void video.play().catch(() => {});
    }
  }

  function open(id) {
    if (locked || !collection.has(id) || !Object.hasOwn(experiences, id)) return;
    if (!dialog.open) { previousFocus = document.activeElement; dialog.showModal(); }
    teardownView();
    active = id;
    title.textContent = experiences[id].title;
    transitioning = true;
    updateControls();
    explore.textContent = '探索';
    dialog.style.setProperty('--portal-accent', experiences[id].color);
    if (motion.matches) { mount(); return; }

    const canvas = document.createElement('canvas');
    canvas.className = 'portal-warp';
    canvas.setAttribute('aria-hidden', 'true');
    const status = document.createElement('p');
    status.className = 'portal-travel';
    status.textContent = '正在穿越星光…';
    body.append(canvas, status);
    const ctx = canvas.getContext('2d');
    if (!ctx) { mount(); return; }
    const particles = Array.from({ length: 175 }, () => ({
      angle: Math.random() * Math.PI * 2,
      offset: Math.random(),
      speed: .42 + Math.random() * .9,
    }));
    const start = performance.now();
    function draw(now) {
      if (!dialog.open) return;
      const progress = Math.min((now - start) / 1100, 1);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.fillStyle = '#100b20'; ctx.fillRect(0, 0, w, h);
      const reach = Math.hypot(w, h) * .65;
      for (const { angle, offset, speed } of particles) {
        const z = (offset + progress * speed * (1 + progress)) % 1;
        const radius = Math.max(1, reach * z ** 2.4);
        const tail = radius * (.91 - .46 * progress);
        const x = Math.cos(angle), y = Math.sin(angle);
        ctx.strokeStyle = experiences[id].color;
        ctx.globalAlpha = Math.min(1, z * 1.7) * (.45 + progress * .55);
        ctx.lineWidth = .6 + z * 2.4;
        ctx.beginPath(); ctx.moveTo(w / 2 + x * tail, h / 2 + y * tail);
        ctx.lineTo(w / 2 + x * radius, h / 2 + y * radius); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (progress < 1) animation = requestAnimationFrame(draw);
      else mount();
    }
    animation = requestAnimationFrame(draw);
  }

  function requestClose() {
    if (locked || !dialog.open) return;
    dialog.close();
  }

  returnButton.addEventListener('click', requestClose);
  replay.addEventListener('click', () => { if (!replay.disabled) open(active); });
  explore.addEventListener('click', () => {
    if (!explore.disabled) mount(dialog.dataset.mode === 'explore' ? 'main' : 'explore');
  });
  dialog.addEventListener('cancel', event => { if (locked) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    teardownView();
    updateControls();
    previousFocus?.focus({ preventScroll: true });
  });
  window.addEventListener('message', event => {
    if (!dialog.open || !frame || location.origin === 'null' || event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data === 'lumen-return-to-pack') requestClose();
    if (active !== 'fortune') return;
    if (event.data?.type === 'lumen-arcade-lock' && typeof event.data.active === 'boolean') {
      locked = event.data.active;
      updateControls();
    }
    // 只有独立预览的旧票根需要这条消息，正式票根由服务端生成。
    if (!managed && event.data === 'lumen-check-blessing') {
      event.source.postMessage({ type: 'lumen-blessing', active: collection.has('jade-seal') }, location.origin);
    }
  });
  return { open };
}
