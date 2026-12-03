import { RitualAudio, BlowDetector } from './ritual-audio.js';
import { scoreAt, formatFinaleText, realPhoto, nextCurtain } from './score.js';
import { createLetterSequence } from './letter.js';
import { floatingNotesAt } from './birthday-melody.js';

const DIGIT_MS = 1000, HOLD_MS = 1200;
const silence = { bass: 0, mid: 0, high: 0, beat: 0 };
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const smooth = t => t * t * (3 - 2 * t);
function node(tag, className, text) {
  const element = document.createElement(tag); element.className = className;
  if (text) element.textContent = text;
  return element;
}

function mountShow(controls, stage, on) {
  if (!document.getElementById('ceremony-show-style')) {
    const link = document.createElement('link'); link.id = 'ceremony-show-style'; link.rel = 'stylesheet';
    link.href = new URL('./ceremony-show.css', import.meta.url).href; document.head.append(link);
  }
  const player = node('div', 'orbit-player'), track = node('div', 'orbit-track');
  const head = node('span', 'orbit-head'), bars = node('span', 'orbit-bands');
  const time = node('span', 'orbit-time');
  const segments = Array.from({length: 11}, () => node('i', 'orbit-band'));
  bars.append(...segments); head.append(bars); track.append(head); player.append(track, time);
  player.hidden = true; player.setAttribute('role', 'progressbar'); player.setAttribute('aria-label', '生日歌进度');
  track.setAttribute('aria-hidden', 'true'); time.setAttribute('aria-hidden', 'true'); controls.prepend(player);

  const photo = node('div', 'meteor-memory'), card = node('figure', 'meteor-card');
  const dust = node('span', 'meteor-dust'); dust.setAttribute('aria-hidden','true');
  for (let i = 0; i < 24; i++) {
    const mote = node('i','meteor-mote'), angle = i * 2.4;
    mote.style.setProperty('--dx', `${Math.cos(angle) * (3 + i % 5)}rem`);
    mote.style.setProperty('--dy', `${Math.sin(angle) * (3 + i % 4)}rem`); dust.append(mote);
  }
  photo.hidden = true; photo.append(card, dust); stage.append(photo);
  const notes = node('div', 'melody-notes');
  notes.hidden = true; notes.setAttribute('aria-hidden', 'true'); stage.append(notes);
  const visibleNotes = new Map();
  const clearNotes = () => {
    if (!notes.hidden) notes.replaceChildren();
    notes.hidden = true; visibleNotes.clear();
  };
  let image = null, lastTick = '';
  return {
    prepare(entry) {
      this.clear(); if (!entry) return;
      const img = image = node('img', 'meteor-print'); img.alt = entry.title || '相册里的照片';
      on(img, 'error', () => { if (image === img) { image = null; photo.hidden = true; card.replaceChildren(); } }, {once:true});
      img.src = entry.url; card.replaceChildren(img);
    },
    photo({phase, fraction}, reduced) {
      photo.hidden = !image?.naturalWidth || phase === 'off'; if (photo.hidden) return;
      if (phase === 'hold' && photo.dataset.flight === 'hold') return;
      photo.dataset.flight = phase;
      const f = smooth(Math.max(0, Math.min(1, fraction)));
      const enter = phase === 'approach' ? 1-f : 0, leave = phase === 'return' ? f : 0;
      card.style.opacity = 1-enter-leave;
      card.style.transform = reduced ? 'none' : `translate(${(enter*31-leave*9).toFixed(2)}vw,${(-enter*23+leave*7).toFixed(2)}vh) scale(${1-enter*.58-leave*.14})`;
      dust.style.opacity = reduced ? '0' : String(4 * leave * (1-leave));
      dust.style.setProperty('--scatter', String(leave));
    },
    meter(t, duration, energy, playing) {
      player.hidden = false;
      player.style.setProperty('--progress', `${100 * Math.min(1,t/duration)}%`);
      // 十一个段只插值现有的低、中、高三带；没有分析数据时不画频谱。
      bars.hidden = !playing;
      if (playing) segments.forEach((bar,i) => {
        const x = i / 5, lo = x <= 1 ? energy.bass : energy.mid, hi = x <= 1 ? energy.mid : energy.high;
        const f = x <= 1 ? x : x-1; bar.style.transform = `scaleY(${(lo*(1-f)+hi*f).toFixed(3)})`;
      });
      const tick = `${clock(t)} / ${clock(duration)}`;
      if (tick !== lastTick) {
        lastTick = tick; time.textContent = tick;
        player.setAttribute('aria-valuemax', String(Math.floor(duration)));
        player.setAttribute('aria-valuenow', String(Math.floor(t))); player.setAttribute('aria-valuetext', tick);
      }
    },
    notesAt(time, enabled) {
      const active = floatingNotesAt(time, enabled);
      if (!active.length) { clearNotes(); return; }
      notes.hidden = false;
      for (const [id, element] of visibleNotes) {
        if (!active.some(note => note.id === id)) { element.remove(); visibleNotes.delete(id); }
      }
      for (const { id, midi, progress } of active) {
        const side = id % 2 ? -1 : 1;
        let element = visibleNotes.get(id);
        if (!element) {
          element = node('span', 'melody-note', id % 4 === 1 ? '♫' : '♪');
          const offset = 14 + (midi % 5) * 1.8;
          element.style.left = `${side > 0 ? offset : 100 - offset}%`;
          element.style.bottom = `${24 + (id % 3) * 8}%`;
          notes.append(element); visibleNotes.set(id, element);
        }
        // 动画位置由播放时间给出，媒体缓冲时不会继续漂移。
        const rise = 1 - (1 - progress) ** 2;
        element.style.opacity = Math.min(1, .6 + progress * 5) * (1 - progress) ** 1.15;
        element.style.setProperty('--note-x', `${side * 2.2 * rise}rem`);
        element.style.setProperty('--note-y', `${-4.6 * progress}rem`);
        element.style.setProperty('--note-turn', `${side * (9 - 22 * progress)}deg`);
      }
    },
    clearNotes,
    clear() { clearNotes(); image = null; card.replaceChildren(); photo.hidden = player.hidden = true; delete photo.dataset.flight; lastTick = ''; },
    dispose() { clearNotes(); notes.remove(); player.remove(); photo.remove(); },
  };
}

export function createCeremony({ getScene, getPhoto = () => null, getContent = () => ({}), onBusy, resetCake, toast, reducedMotion }) {
  const el = id => document.getElementById(id);
  const events = new AbortController();
  const on = (target, type, listener, options) => target.addEventListener(type, listener, {...options, signal: events.signal});
  const song = new RitualAudio(), blow = new BlowDetector();
  const caption = el('countdown-caption'), stage = el('experience'), exit = el('ritual-exit');
  const show = mountShow(el('ritual-controls'), caption.parentElement, on);
  const noteMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const letter = createLetterSequence(caption.parentElement, { reducedMotion });
  caption.classList.add('sr-only');
  let phase = 'idle', generation = 0, frame = 0, timer, watchdog, playAttempt = 0;
  let muted = false, lastSection = '', last = 0, fallbackStart = null, audioStarted = false, finaleText;
  const salvo = [];
  let disposed = false;
  const status = message => { el('ritual-status').textContent = message; };
  const sky = (progress, active) => window.dispatchEvent(new CustomEvent('birthday:sky', {
    detail: { progress, active },
  }));
  function advance(event) {
    const next = nextCurtain(phase,event);
    if (next === phase) return false;
    phase = next; return true;
  }
  function clearCaption() { caption.hidden = true; caption.textContent = ''; }

  function finish(returnFocus = false) {
    if (!advance('cancel')) return;
    generation++; playAttempt++; clearTimeout(timer); clearTimeout(watchdog); cancelAnimationFrame(frame);
    salvo.forEach(clearTimeout); salvo.length = 0;
    blow.stop(); song.stop(); getScene()?.setCountdownDigit(null, true);
    sky(0, false);
    delete document.body.dataset.party; show.clear(); letter.clear(); exit.textContent = '结束许愿';
    el('ritual-controls').hidden = true; el('song-retry').hidden = true;
    clearCaption(); el('floating-wishes').replaceChildren(); el('floating-wishes').hidden = false;
    // 页面只在解除 busy 后才允许切回蛋糕并点亮蜡烛。
    onBusy(false); resetCake();
    if (returnFocus && !document.hidden) el('make-wish').focus({ preventScroll: true });
  }
  function fail() { finish(true); toast('演出已中断，可以重新许愿。'); }

  function start() {
    if (disposed || document.hidden || !getScene() || phase !== 'idle') return;
    const token = ++generation;
    // 一轮许愿共用起场时的文案，包括中途重试播放。
    const { finaleText: ending, letterText } = getContent();
    finaleText = formatFinaleText(ending);
    letter.setMessage(letterText);
    phase = 'countdown'; resetCake(); onBusy(true); void song.prime().catch(() => {});
    el('song-meter').hidden = el('song-retry').hidden = true; el('ritual-controls').hidden = false;
    for (const id of ['blow-manual', 'blow-mic']) { el(id).hidden = false; el(id).disabled = true; }
    el('floating-wishes').replaceChildren(); el('floating-wishes').hidden = true;
    el('scene-label').textContent = '许愿'; el('wish-button-label').textContent = '正在许愿';
    stage.dataset.mode = 'countdown'; getScene().resize(); status('请许愿，倒数结束后可以吹灭蜡烛。');
    caption.hidden = false; exit.focus({ preventScroll: true });
    function count(value) {
      if (token !== generation || phase !== 'countdown') return;
      try {
        getScene().setCountdownDigit(value || null);
        if (value) { caption.textContent = String(value); timer = setTimeout(() => count(value-1), DIGIT_MS); return; }
        clearCaption(); phase = 'armed'; el('scene-label').textContent = '等待吹灭'; el('wish-button-label').textContent = '等待吹灭蜡烛';
        el('blow-manual').disabled = el('blow-mic').disabled = false;
        status('准备好了就吹灭蜡烛。也可以用麦克风吹气，或用已开启的手势捏合指尖。');
        if (document.activeElement === exit) el('blow-manual').focus({ preventScroll: true });
      } catch { fail(); }
    }
    count(3);
  }

  function applySection(cue) {
    if (cue.key === lastSection) return;
    const previous = lastSection; lastSection = cue.key;
    const scene = getScene();
    if (cue.key === 'letter' || cue.key === 'dust') {
      // 信纸展开时蛋糕先退下，信件消散后银河接管同一舞台。
      scene.setCakeRecede(true);
    } else if (cue.text) {
      // 沉底的蛋糕粒子先升回原位，再聚成终幕文字；成形即以烟火收场。
      scene.riseForText();
      scene.setText(cue.text, 'celebration'); el('scene-container').setAttribute('aria-label', cue.text);
      const token = generation;
      for (let i = 0; i < (reducedMotion ? 2 : 5); i++) {
        salvo.push(setTimeout(() => {
          if (token === generation && phase === 'concert') getScene().launchFirework();
        }, i * 430));
      }
    } else if (previous) {
      // 静演中点击重试会从音轨起点播放，随音乐恢复熄灯后的蛋糕。
      scene.setMode('cake'); scene.cake.setCandlesLit(false);
    }
  }

  function endNaturally(reason) {
    if (!advance(reason)) return;
    const token = generation;
    clearTimeout(watchdog); playAttempt++; song.stop(); show.clearNotes();
    // 曲终谢幕一响：星光字定住，一发大弹体烟花收束整首歌。
    getScene().launchFirework({ grand: true });
    el('song-retry').hidden = true; status('');
    timer = setTimeout(() => {
      if (generation !== token || document.hidden || !advance('hold-ended')) return;
      exit.textContent = '返回蛋糕';
      status('演出结束。'); exit.focus({ preventScroll:true });
    }, HOLD_MS);
  }
  function animate(now) {
    if (phase !== 'concert') return;
    if (document.hidden) { finish(); return; }
    try {
      const dt = last ? (now-last)/1000 : 1/60; last = now;
      const playing = song.playing, ended = song.ended, duration = song.duration;
      if (audioStarted && !playing && !ended) { fail(); return; }
      const silent = !playing && !ended && fallbackStart !== null;
      const t = ended ? duration : playing ? song.time : silent ? Math.min(duration, Math.max(0,(now-fallbackStart)/1000)) : 0;
      const cue = scoreAt(t,duration,finaleText), energy = playing ? song.sample(dt) : silence;
      applySection(cue); show.photo(cue.photo, reducedMotion); letter.update(cue.letter);
      // 音频频谱只进入播放器 UI，不发送到蛋糕或银河。
      show.meter(t,duration,energy,playing);
      show.notesAt(t, playing && !muted && !(noteMotion?.matches ?? reducedMotion));
      sky(cue.progress,true);
      if (ended || (silent && t >= duration)) { endNaturally(ended ? 'audio-ended' : 'silent-ended'); return; }
      frame = requestAnimationFrame(animate);
    } catch { fail(); }
  }

  async function play() {
    const token = generation, attempt = ++playAttempt;
    const current = () => token === generation && attempt === playAttempt && phase === 'concert';
    el('song-retry').hidden = true; clearTimeout(watchdog);
    const silent = () => {
      fallbackStart ??= performance.now(); el('song-retry').hidden = false; status('无声演出中。可以点击重试音乐。');
    };
    watchdog = setTimeout(() => {
      if (!current()) return;
      playAttempt++; song.stop(); silent();
    }, 4000);
    try {
      await song.play(); if (!current()) return;
      audioStarted = true; fallbackStart = null; el('song-retry').hidden = true; status(muted ? '生日歌已静音' : '正在播放生日歌');
    } catch (error) {
      if (!current()) return;
      // 播放策略/无音频设备允许走完整无声乐谱；损坏媒体等运行错误不能冒充自然结束。
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError' || !(globalThis.AudioContext || globalThis.webkitAudioContext)) silent();
      else fail();
    } finally { if (current()) clearTimeout(watchdog); }
  }
  function extinguish() {
    if (phase !== 'armed' || document.hidden) return;
    phase = 'concert'; blow.stop(); lastSection = ''; last = 0; fallbackStart = null; audioStarted = false;
    try {
      getScene().cake.setCandlesLit(false);
      show.prepare(realPhoto(getPhoto())); document.body.dataset.party = 'on'; stage.dataset.mode = 'celebration'; getScene().resize();
      clearCaption(); el('blow-manual').hidden = el('blow-mic').hidden = true;
      el('scene-label').textContent = '生日歌'; el('wish-button-label').textContent = '演出中';
      status('正在播放生日歌…'); exit.focus({ preventScroll:true });
      void play(); frame = requestAnimationFrame(animate);
    } catch { fail(); }
  }

  on(el('blow-manual'), 'click', extinguish);
  on(el('blow-mic'), 'click', async () => {
    if (phase !== 'armed') return;
    const token = generation; el('blow-mic').disabled = true; status('请允许麦克风，先保持片刻安静，再轻轻吹气。');
    try { await blow.start(extinguish); if (generation === token && phase === 'armed') status('麦克风已就绪，请轻轻吹气。也可以点击吹灭。'); }
    catch (error) { if (generation === token && phase === 'armed') { status(`${error.message} 仍可点击吹灭。`); el('blow-mic').disabled = false; } }
  });
  on(el('song-retry'), 'click', () => { if (phase === 'concert') void play(); });
  on(exit, 'click', () => finish(true));
  on(el('sound-toggle'), 'click', () => {
    muted = !muted; song.setMuted(muted);
    if (muted) show.clearNotes();
    el('sound-toggle').setAttribute('aria-pressed', String(muted)); el('sound-toggle').setAttribute('aria-label', muted ? '取消生日歌静音' : '将生日歌静音');
    const message = muted ? '生日歌已静音。' : '生日歌已取消静音。'; if (phase === 'concert') status(message); else toast(message);
  });
  on(document, 'visibilitychange', () => { if (document.hidden) finish(); }); on(window, 'pagehide', () => finish());
  return { start, finish, extinguish, get armed(){ return phase === 'armed'; }, dispose(){ disposed = true; finish(); events.abort(); show.dispose(); letter.dispose(); song.dispose(); } };
}
