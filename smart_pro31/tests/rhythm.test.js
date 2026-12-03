import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spectrumBands, nextRhythm, microphoneLevel, nextBlow } from '../src/rhythm.js';
import { RitualAudio, BlowDetector } from '../src/ritual-audio.js';

const quiet = { bass: 0, mid: 0, high: 0 };
const kick = { ...quiet, bass: 1 };
const silentOutput = { ...quiet, beat: 0 };

test('本地生日歌为完整的 23.85 秒 PCM WAV，带非零采样且未削波', async () => {
  const wav = await readFile(new URL('../src/media/birthday.wav', import.meta.url));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.readUInt16LE(20), 1);
  const byteRate = wav.readUInt32LE(28);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  assert.equal((wav.length - 44) / byteRate, 23.85);
  let peak = 0;
  for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
  assert.ok(peak > 8192 && peak < 32767);
  assert.equal(wav.readInt16LE(wav.length - 2), 0);
});

test('浮动音符跟随媒体当前时间，跳转或禁用时不补发旧音符', async () => {
  const { floatingNotesAt } = await import('../src/birthday-melody.js');
  const ids = (time, enabled = true) => floatingNotesAt(time, enabled).map(({ id }) => id);
  assert.deepEqual(ids(.23), []);
  assert.deepEqual(ids(.24), [0]);
  assert.deepEqual(ids(.9), [0, 1]);
  assert.deepEqual(ids(21), [22, 23]);
  assert.deepEqual(ids(21.78), [23, 24]);
  assert.deepEqual(ids(21.78, false), []);
  assert.deepEqual(ids(.24), [0]);
  assert.deepEqual(ids(23.55), []);
  assert.deepEqual(ids(23.85), []);
  assert.deepEqual(ids(NaN), []);
});

test('按 Hz 而非固定 bin 划分频带；忽略直流和空谱', () => {
  for (const rate of [32000, 48000]) {
    const bins = new Uint8Array(1024);
    bins[0] = 255;
    assert.deepEqual(spectrumBands(bins, rate), quiet);
    for (const [hz, band] of [[100, 'bass'], [1000, 'mid'], [5000, 'high']]) {
      bins.fill(0); bins[Math.round(hz * 2048 / rate)] = 255;
      const values = spectrumBands(bins, rate);
      for (const name of Object.keys(quiet)) {
        if (name === band) assert.ok(values[name] > 0 && values[name] <= 1);
        else assert.equal(values[name], 0);
      }
    }
  }
  assert.deepEqual(spectrumBands([], 48000), quiet);
});

test('攻快释慢，相同经过时间不依赖帧率', () => {
  const a = nextRhythm(null, kick, .02);
  const b = nextRhythm(nextRhythm(null, kick, .01), kick, .01);
  assert.ok(Math.abs(a.bass - b.bass) < 1e-8);
  const release = nextRhythm(a, quiet, .02);
  assert.ok(a.bass > 0 && a.bass < 1 && release.bass < a.bass && release.bass > a.bass / 2);
});

test('节拍只响应起音，相邻尖峰不能绕过冷却', () => {
  let s = nextRhythm(null, kick, .02);
  assert.ok(s.beat > .3);
  s = nextRhythm(s, quiet, .02);
  const second = nextRhythm(s, kick, .02);
  assert.ok(second.beat < s.beat);
  s = second;
  for (let i = 0; i < 80; i++) s = nextRhythm(s, kick, .02);
  assert.ok(s.beat < .01);
  for (let i = 0; i < 30; i++) s = nextRhythm(s, quiet, .02);
  assert.ok(nextRhythm(s, kick, .02).beat > .3);
});

test('麦克风能量去除直流偏置，宽带气流与单个响亮频点不同', () => {
  const tone = new Float32Array(512).fill(-100); tone[10] = -28;
  const air = new Float32Array(512).fill(-38);
  assert.equal(microphoneLevel([.5, .5], air, 48000).rms, 0);
  const broad = microphoneLevel([-.25, .25], air, 48000);
  assert.equal(broad.rms, .25);
  assert.ok(broad.air > microphoneLevel([-.25, .25], tone, 48000).air);
});

test('校准背景后只接受连续吹气；短促尖峰、纯音和后台帧间隔不算', () => {
  let s;
  function feed(rms, air, frames, dt = .02) {
    for (let i = 0; i < frames; i++) s = nextBlow(s, { rms, air }, dt);
    return s.blown;
  }
  assert.equal(feed(.08, .9, 80), false);
  assert.equal(feed(.1, .9, 25), false);
  assert.equal(feed(.32, .01, 25), false);
  assert.equal(feed(.32, .9, 5), false);
  assert.equal(feed(.08, .9, 1), false);
  assert.equal(feed(.32, .9, 1, 3), false);
  assert.equal(feed(.32, .9, 5), false);
  assert.equal(feed(.32, .9, 25), true);
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function substitute(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => original ? Object.defineProperty(globalThis, name, original) : delete globalThis[name]);
}
function browserAudio(t) {
  const env = { plays: 0, resumes: 0, connections: [], resume: () => Promise.resolve(), play: () => Promise.resolve() };
  substitute(t, 'Audio', class {
    constructor(src) { env.media = this; this.src = src; this.paused = true; this.currentTime = 0; this.ended = false; }
    play() { env.plays++; this.paused = false; return env.play(); }
    pause() { this.paused = true; }
    removeAttribute() {} load() {}
  });
  function node(name, props = {}) {
    return { name, connect(to) { env.connections.push([name, to.name]); return to; }, disconnect() {}, ...props };
  }
  substitute(t, 'AudioContext', class {
    state = 'suspended'; sampleRate = 48000; destination = node('speaker');
    resume() { env.resumes++; return env.resume().then(() => { this.state = 'running'; }); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createMediaElementSource() { return node('song'); }
    createMediaStreamSource() { return node('mic'); }
    createAnalyser() { return node('analyser', {
      frequencyBinCount: 1024, getByteFrequencyData(b) { b.fill(200); },
      getFloatFrequencyData(b) { b.fill(-40); },
      getFloatTimeDomainData(b) { for (let i = 0; i < b.length; i++) b[i] = (i % 2 ? 1 : -1) * (env.volume ?? .01); },
    }); }
    createGain() { return node('gain', { gain: env.gain = { value: 1 } }); }
  });
  return env;
}

test('prime 不播放，解锁失败可重试；媒体 play 不等待 resume，拒绝能传回 UI', async t => {
  const env = browserAudio(t), song = new RitualAudio();
  env.resume = () => Promise.reject(new Error('blocked'));
  await song.prime(); assert.equal(env.plays, 0); assert.ok(env.resumes > 0);
  const resume = deferred(); env.resume = () => resume.promise;
  const denied = new Error('not allowed'); env.play = () => Promise.reject(denied);
  const rejected = song.play(); assert.equal(env.plays, 1);
  await assert.rejects(rejected, e => e === denied);
  env.play = () => Promise.resolve(); const playing = song.play(); resume.resolve(); await playing;
  assert.equal(env.media.src, '/src/media/birthday.wav');
  assert.deepEqual(env.connections, [['song','analyser'], ['analyser','gain'], ['gain','speaker']]);
  assert.equal(song.duration, 23.85); env.media.duration = 19; assert.equal(song.duration, 19);
  song.setMuted(true); assert.equal(env.gain.value, 0); assert.ok(song.sample(.02).bass > 0);
  env.media.ended = true; assert.equal(song.ended, true); assert.deepEqual(song.sample(.02), silentOutput);
  song.dispose();
});

test('stop 立即取消悬挂播放；旧结果不能干扰新播放', async t => {
  const env = browserAudio(t), song = new RitualAudio();
  const old = deferred(); env.play = () => old.promise;
  const cancelled = assert.rejects(song.play(), { name: 'AbortError' });
  env.media.currentTime = 3; song.stop(); await cancelled;
  assert.equal(song.time, 0); assert.deepEqual(song.sample(.02), silentOutput);
  env.play = () => Promise.resolve(); await song.play(); old.resolve();
  await Promise.resolve(); assert.equal(song.playing, true);
  song.dispose(); assert.equal(song.playing, false);
});

test('权限请求只由 start 发起；stop 后迟到的麦克风立即释放', async t => {
  browserAudio(t); let asked = 0, stopped = 0;
  const mic = deferred();
  substitute(t, 'navigator', { mediaDevices: { getUserMedia() { asked++; return mic.promise; } } });
  const detector = new BlowDetector(); assert.equal(asked, 0);
  const cancelled = assert.rejects(detector.start(() => assert.fail('已取消')), { name: 'AbortError' });
  assert.equal(asked, 1); detector.stop(); await cancelled;
  mic.resolve({ getTracks: () => [{ stop() { stopped++; } }] });
  await Promise.resolve(); assert.equal(stopped, 1);
});

test('麦克风拒绝时使用中文错误，不将原始浏览器错误当提示', async t => {
  browserAudio(t);
  substitute(t, 'navigator', { mediaDevices: { getUserMedia: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')) } });
  await assert.rejects(new BlowDetector().start(() => {}), /麦克风.*权限|允许.*麦克风/);
});

test('设备同步抛错也只有调用者收到拒绝，不留下游离的取消 Promise', async t => {
  browserAudio(t);
  substitute(t, 'navigator', { mediaDevices: { getUserMedia() { throw new Error('driver'); } } });
  await assert.rejects(new BlowDetector().start(() => {}), /麦克风/);
  await new Promise(resolve => setImmediate(resolve));
});

test('忽略的权限提示会超时，超时后授权也不会占用麦克风', async t => {
  browserAudio(t); const mic = deferred(); let expire, stops = 0;
  substitute(t, 'setTimeout', callback => { expire = callback; return 1; });
  substitute(t, 'clearTimeout', () => {});
  substitute(t, 'navigator', { mediaDevices: { getUserMedia: () => mic.promise } });
  const result = new BlowDetector().start(() => assert.fail('已超时'));
  expire(); await assert.rejects(result, /超时/);
  mic.resolve({ getTracks: () => [{ stop() { stops++; } }] });
  await Promise.resolve(); assert.equal(stops, 1);
});

test('吹气达阈值先释放音轨再回调，不把麦克风接入扬声器', async t => {
  const env = browserAudio(t), detector = new BlowDetector(), events = [];
  const stream = { getTracks: () => [{ stop() { events.push('stop'); } }] };
  substitute(t, 'navigator', { mediaDevices: { getUserMedia: async () => stream } });
  let frame, now = performance.now();
  substitute(t, 'requestAnimationFrame', callback => { frame = callback; return 1; });
  substitute(t, 'cancelAnimationFrame', () => { frame = null; });
  await detector.start(() => events.push('blow'));
  assert.deepEqual(env.connections, [['mic', 'analyser']]);
  for (let i = 0; i < 60; i++) frame(now += 20);
  assert.deepEqual(events, []); env.volume = .25;
  for (let i = 0; i < 50 && frame; i++) frame(now += 20);
  detector.stop(); assert.deepEqual(events, ['stop', 'blow']);
});
