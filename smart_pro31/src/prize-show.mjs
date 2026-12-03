const STORAGE_KEY = 'lw031:prize-show:';
const STALL_MS = 12000;
const PUNISHMENTS = ['/东北雨姐大东北爵士版.mp3', '/葫芦娃救爷爷音频.mp3'];
const JUKEBOX = '/重生之我是大女主音频.mp3';
const BIRTHDAY_SECONDS = 15;
const JACKPOT_SECONDS = 5.8;

const SHOWS = {
  cake: { code: '01 / BIRTHDAY', icon: new URL('./media/prizes/blessing.svg', import.meta.url).href },
  jukebox: { code: '02 / JUKEBOX', icon: new URL('./media/prizes/tape.svg', import.meta.url).href },
  tea: { code: '03 / PENALTY', icon: new URL('./media/prizes/punishment.svg', import.meta.url).href },
  luck: { code: '04 / JACKPOT', icon: new URL('./media/prizes/star.svg', import.meta.url).href },
};
const BLESSINGS = [
  '愿每次赶路，都能碰巧遇到绿灯。',
  '愿你喜欢的歌，总在需要它时响起。',
  '愿你有说「不」的底气，也有说「试试」的好奇。',
  '愿每一个普通的周三，也有值得收进口袋的小事。',
  '新的一岁，愿你用自己的节奏，把日子过成想要的样子。',
];
let titleSerial = 0;

// 只读取服务端当前待领票对应的进度。旧票或切换账号留下的记录不能顶替新演出。
function remember(key, pending) {
  try { sessionStorage.setItem(STORAGE_KEY + key, JSON.stringify(pending)); } catch { /* 隐私设置禁用存储。 */ }
}

function readPending(key, id) {
  try {
    const pending = JSON.parse(sessionStorage.getItem(STORAGE_KEY + key));
    if (pending?.id !== id) return null;
    if (id === 'tea' && !PUNISHMENTS.includes(pending.file)) return null;
    const duration = Number.isFinite(pending.duration) && pending.duration > 0 ? pending.duration : null;
    return { id, file: pending.file, ready: pending.ready === true, acknowledged: pending.acknowledged === true, duration };
  } catch { return null; }
}

export function clearPrizeShow(ticketId) {
  try { sessionStorage.removeItem(STORAGE_KEY + ticketId); } catch { /* 隐私设置禁用存储。 */ }
}

const hz = note => 440 * 2 ** ((note - 69) / 12);
function note(ctx, output, start, duration, pitch, volume, type = 'square', endPitch = pitch) {
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(hz(pitch), start);
  if (endPitch !== pitch) osc.frequency.exponentialRampToValueAtTime(hz(endPitch), start + duration);
  gain.gain.setValueAtTime(.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + .008);
  gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
  osc.connect(gain); gain.connect(output);
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  osc.start(start); osc.stop(start + duration);
}

function birthdayScore(ctx, output, start) {
  // 公版《Happy Birthday to You》旋律，共 24 拍；两条新编复古声部不采样录音。
  const beat = BIRTHDAY_SECONDS / 24;
  const phrases = [[67,67,69,67,72,71], [67,67,69,67,74,72], [67,67,79,76,72,71,69], [77,77,76,72,74,72]];
  const bass = [[48,43], [43,48], [48,53], [43,48]];
  phrases.forEach((phrase, bar) => {
    const lengths = phrase.length === 7 ? [.75,.25,1,1,1,1,1] : [.75,.25,1,1,1,2];
    let t = start + bar * 6 * beat;
    phrase.forEach((pitch, i) => {
      const length = lengths[i] * beat;
      note(ctx, output, t, length * .96, pitch, .115);
      t += length;
    });
    for (let i = 0; i < 6; i++) {
      const pitch = bass[bar][i < 3 ? 0 : 1];
      note(ctx, output, start + (bar * 6 + i) * beat, beat * .68, pitch + (i % 3 === 1 ? 7 : 0), .13, 'triangle');
    }
  });
}

function jackpotScore(ctx, output, start) {
  // 错频提示、越来越密的上行脉冲、最后的和弦，与画面三段共用同一条时钟。
  note(ctx, output, start, .24, 58, .13, 'square', 39);
  note(ctx, output, start + .32, .32, 54, .12, 'triangle', 34);
  for (let i = 0; i < 18; i++) {
    const offset = .8 + 2.82 * (1 - (1 - i / 18) ** 1.65);
    note(ctx, output, start + offset, .11, 46 + i * 1.8, .055 + i * .003, i % 3 ? 'square' : 'triangle');
  }
  note(ctx, output, start + 3.7, .55, 52, .19, 'triangle', 29);
  [60, 67, 72, 76, 79, 84].forEach((pitch, i) => note(ctx, output, start + 3.7 + i * .055, 1.14, pitch, .075, 'square'));
  [79, 84, 88, 91].forEach((pitch, i) => note(ctx, output, start + 4.65 + i * .16, .6, pitch, .055, 'triangle'));
}

const timecode = seconds => {
  const s = Math.floor(Math.max(0, seconds) + .00001);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

export function createPrizeShow(host, { onLock = () => {}, onDone = () => {}, signal } = {}) {
  let active = null;
  const isLive = show => active === show && !signal?.aborted;

  function stop(show) {
    const dispose = show.dispose;
    show.dispose = null;
    if (dispose) dispose();
  }

  function remove(show) {
    stop(show);
    show.section.remove();
    signal?.removeEventListener('abort', show.abort);
  }

  function finish(show) {
    if (!isLive(show) || !['ready', 'error'].includes(show.state)) return;
    active = null;
    show.pending.acknowledged = true;
    remember(show.ticketId, show.pending);
    remove(show);
    onLock(false);
    onDone();
  }

  function status(show, text) { show.status.textContent = text; }

  function phase(show, name) {
    if (show.section.dataset.phase === name) return;
    show.section.dataset.phase = name;
    if (name === 'anomaly') status(show, '异常：滚轮信号溢出');
    if (name === 'buildup') status(show, '正在校准头奖信号…');
    if (name === 'burst') status(show, '好运爆表，头奖已命中！');
  }

  function clock(show, elapsed, total) {
    const ratio = total ? Math.min(1, elapsed / total) : 0;
    const text = `${timecode(ratio === 1 ? Math.ceil(total) : elapsed)} / ${total ? timecode(Math.ceil(total)) : '--:--'}`;
    if (text !== show.time.textContent) show.time.textContent = text;
    show.meter.style.setProperty('--arc-ps-progress', ratio);
    if (show.id === 'cake') {
      phase(show, elapsed < .48 ? 'shutdown' : 'relight');
      const lines = show.blessingLines.length;
      const line = Math.min(lines - 1, Math.floor(ratio * lines));
      if (line !== show.line) {
        show.line = line;
        show.blessings.style.setProperty('--arc-ps-line', line);
      }
    }
    if (show.id === 'luck') phase(show, elapsed < .8 ? 'anomaly' : elapsed < 3.7 ? 'buildup' : 'burst');
  }

  function ready(show) {
    if (!isLive(show)) return;
    stop(show);
    show.state = 'ready';
    show.section.dataset.phase = 'ready';
    show.pending.ready = true;
    if (show.pending.duration) {
      const end = timecode(Math.ceil(show.pending.duration));
      show.time.textContent = `${end} / ${end}`;
      show.meter.style.setProperty('--arc-ps-progress', 1);
    }
    remember(show.ticketId, show.pending);
    status(show, show.id === 'cake' ? `${show.finale} · ${show.blessingLines.at(-1)}` : show.id === 'luck' ? '好运爆表，愿这份好运在下一次需要的时候刚好赶到。' : '播放完毕');
    show.confirm.hidden = false;
    show.confirm.focus({ preventScroll: true });
  }

  function failure(show) {
    if (!isLive(show)) return;
    stop(show);
    show.state = 'error';
    show.section.dataset.phase = 'error';
    status(show, '声音未能播放。');
    show.retry.hidden = show.exit.hidden = false;
    show.retry.focus({ preventScroll: true });
  }

  function play(show) {
    if (!isLive(show)) return;
    stop(show);
    show.state = 'playing';
    show.retry.hidden = show.exit.hidden = show.confirm.hidden = show.resume.hidden = true;
    show.section.focus({ preventScroll: true });
    status(show, '正在启动声音…');
    phase(show, 'loading');
    show.line = -1;
    const synth = show.id === 'cake' || show.id === 'luck';
    const duration = show.id === 'cake' ? BIRTHDAY_SECONDS : JACKPOT_SECONDS;
    clock(show, 0, synth ? duration : null);

    let media, ctx, output, poll;
    const listeners = new AbortController();
    // 每次重试生成新的清理函数，旧播放 promise 和事件即使晚到也不能解锁。
    const dispose = () => {
      clearInterval(poll);
      listeners.abort();
      if (media) { media.pause(); media.removeAttribute('src'); media.load(); }
      output?.disconnect();
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
    };
    show.dispose = dispose;
    const liveAttempt = () => isLive(show) && show.dispose === dispose;
    const failAttempt = () => { if (liveAttempt()) failure(show); };
    const endAttempt = seconds => {
      if (!liveAttempt()) return;
      show.pending.duration = Number.isFinite(seconds) && seconds > 0 ? seconds : null;
      ready(show);
    };
    let last = 0, lastProgress = performance.now();
    const watch = current => {
      if (current > last) { last = current; lastProgress = performance.now(); }
      else if (performance.now() - lastProgress >= STALL_MS) failAttempt();
    };

    try {
      if (!synth) {
        // 不把原生播放器放进 DOM，媒体结束以 ended 为准，不按票面上的「15s」截断。
        media = new Audio();
        media.preload = 'auto';
        media.disableRemotePlayback = true;
        const tick = () => {
          if (!liveAttempt()) return;
          clock(show, media.currentTime, Number.isFinite(media.duration) ? media.duration : null);
          watch(media.currentTime);
        };
        const listen = (event, fn) => media.addEventListener(event, fn, { signal: listeners.signal });
        listen('playing', () => {
          if (!liveAttempt()) return;
          phase(show, 'playing');
          status(show, '正在播放…');
        });
        listen('loadedmetadata', tick);
        listen('timeupdate', tick);
        listen('ended', () => endAttempt(media.duration));
        listen('error', failAttempt);
        media.src = show.id === 'tea' ? show.pending.file : JUKEBOX;
        poll = setInterval(tick, 120);
        void media.play().catch(failAttempt);
        return;
      }

      const AudioContext = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioContext();
      // 系统暂停或自动播放受阻时，AudioContext.currentTime 不会把演出偷偷跑完。
      let startAt;
      poll = setInterval(() => {
        if (!liveAttempt()) return;
        const elapsed = startAt === undefined ? 0 : Math.max(0, ctx.currentTime - startAt);
        clock(show, Math.min(duration, elapsed), duration);
        if (elapsed >= duration) endAttempt(duration);
        else watch(elapsed);
      }, 100);
      void ctx.resume().then(() => {
        if (!liveAttempt()) return;
        output = ctx.createGain();
        output.gain.value = .7;
        output.connect(ctx.destination);
        startAt = ctx.currentTime + .045;
        if (show.id === 'cake') {
          status(show, '生日专线已接通');
          birthdayScore(ctx, output, startAt);
        } else jackpotScore(ctx, output, startAt);
      }).catch(failAttempt);
    } catch { failAttempt(); }
  }

  function mount(pending, ticket, content, restored) {
    if (active || signal?.aborted) return false;
    const { id } = pending;
    const { icon, code } = SHOWS[id];
    const customBlessings = Array.isArray(content?.arcadeBlessings)
      ? content.arcadeBlessings.filter(line => typeof line === 'string' && line.trim()) : [];
    const blessings = customBlessings.length ? customBlessings : BLESSINGS;
    const finale = content?.arcadeFinale?.trim() || '生日快乐';
    const section = host.ownerDocument.createElement('section');
    section.className = 'arc-prize-show';
    section.dataset.show = id;
    section.tabIndex = -1;
    const titleID = `arc-ps-title-${++titleSerial}`;
    section.setAttribute('aria-labelledby', titleID);
    section.innerHTML = `
      <div class="arc-ps-panel">
        <header class="arc-ps-header"><span>LUCKY WORKS</span><span>${code}</span></header>
        <div class="arc-ps-screen">
          <div class="arc-ps-sparks" aria-hidden="true">${id === 'luck' ? '<i></i>'.repeat(12) : ''}</div>
          <img class="arc-ps-icon" alt="" width="64" height="64">
          <h3 class="arc-ps-title" id="${titleID}"></h3>
          <p class="arc-ps-copy"></p>
          ${id === 'cake' ? '<div class="arc-ps-scroll" aria-hidden="true"><div class="arc-ps-blessings"></div></div><p class="arc-ps-sr"></p>' : ''}
          <p class="arc-ps-status" role="status"></p>
        </div>
        <footer class="arc-ps-footer">
          <div class="arc-ps-telemetry" aria-hidden="true"><span class="arc-ps-meter"></span><span class="arc-ps-time">00:00 / --:--</span></div>
          <div class="arc-ps-actions">
            <button type="button" class="arc-ps-resume" hidden>播放演出</button>
            <button type="button" class="arc-ps-exit" hidden>退出演出</button>
            <button type="button" class="arc-ps-retry" hidden>重试</button>
            <button type="button" class="arc-ps-confirm" hidden>确定</button>
          </div>
        </footer>
      </div>`;
    const $ = name => section.querySelector(`.arc-ps-${name}`);
    $('icon').src = icon;
    $('title').textContent = ticket.title;
    $('copy').textContent = ticket.content;
    const scroll = $('blessings');
    if (scroll) {
      for (const line of blessings) {
        const row = host.ownerDocument.createElement('div');
        row.textContent = line;
        scroll.append(row);
      }
      // 最后一条由结束时的状态区域播报，避免读屏重复朗读。
      $('sr').textContent = blessings.slice(0, -1).join(' ');
    }
    const show = { id, ticketId: ticket.id, pending, section, status: $('status'), time: $('time'), meter: $('meter'),
      blessings: scroll, blessingLines: blessings, finale, line: -1,
      confirm: $('confirm'), retry: $('retry'), exit: $('exit'), resume: $('resume') };
    show.abort = () => {
      if (active !== show) return;
      active = null;
      remove(show); // 调用方已退场，保留会话记录；不回调旧弹窗的锁或确认。
    };
    active = show;
    remember(ticket.id, pending);
    signal?.addEventListener('abort', show.abort, { once: true });
    show.confirm.addEventListener('click', () => { if (show.state === 'ready') finish(show); });
    show.exit.addEventListener('click', () => { if (show.state === 'error') finish(show); });
    show.retry.addEventListener('click', () => { if (show.state === 'error') play(show); });
    show.resume.addEventListener('click', () => { if (show.state === 'waiting') play(show); });
    host.append(section);
    onLock(true);
    if (pending.ready) ready(show);
    else if (restored) {
      show.state = 'waiting';
      status(show, '已恢复待领票。点击播放继续演出。');
      show.resume.hidden = false;
      show.resume.focus({ preventScroll: true });
    } else play(show);
    return true;
  }

  return {
    start(ticket, { content, restored = false } = {}) {
      const id = ticket.prizeId;
      if (active || signal?.aborted || !Object.hasOwn(SHOWS, id)) return false;
      const pending = readPending(ticket.id, id);
      if (pending?.acknowledged) return false;
      const file = id === 'tea' ? PUNISHMENTS[Math.floor(Math.random() * PUNISHMENTS.length)] : undefined;
      return mount(pending ?? { id, file, ready: false }, ticket, content, restored);
    },
  };
}
