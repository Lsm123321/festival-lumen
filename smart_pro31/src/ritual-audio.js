import { spectrumBands, nextRhythm, microphoneLevel, nextBlow } from './rhythm.js';
import { BIRTHDAY_AUDIO_URL, BIRTHDAY_SECONDS } from './birthday-melody.js';

const cancelled = () => new DOMException('操作已取消。', 'AbortError');
function context() {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Context) throw new Error('当前浏览器不支持音频分析。');
  return new Context();
}
async function resume(ctx) { if (ctx.state !== 'running') await ctx.resume(); }
function close(ctx) { if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {}); }
function release(stream) { stream?.getTracks().forEach(track => track.stop()); }

// 即使浏览器的权限或播放 Promise 一直不返回，调用者也能立即结束等待。
function pending() {
  let cancel;
  const promise = new Promise((_, reject) => { cancel = (reason = cancelled()) => reject(reason); });
  // 设备初始化也可能同步失败，此时清理早于 Promise.race 接管取消信号。
  void promise.catch(() => {});
  return { promise, cancel };
}

export class RitualAudio {
  #ctx; #media; #source; #analyser; #gain; #bins; #rhythm;
  #attempt; #active = false; #muted = false; #disposed = false;

  async prime() {
    if (this.#disposed) return;
    // 只解锁上下文。第一次手势可能不获准，下次 play 再试，不让预热错误逃逸。
    try { await resume(this.#ctx ??= context()); } catch { /* 等待下一次手势 */ }
  }

  #connect() {
    this.#ctx ??= context();
    if (this.#source) return;
    // Resolving from the module keeps the song available when the experience is embedded under /smart_pro31/.
    const inPack = globalThis.window?.parent !== globalThis.window && globalThis.location?.pathname.endsWith('/birthday.html');
    const url = inPack ? new URL('./media/birthday.wav', import.meta.url).href : BIRTHDAY_AUDIO_URL;
    this.#media ??= new Audio(url);
    const ctx = this.#ctx;
    this.#analyser = ctx.createAnalyser(); this.#analyser.fftSize = 2048;
    this.#analyser.smoothingTimeConstant = 0; // 攻释只由 rhythm.js 控制，避免两次平滑。
    this.#bins = new Uint8Array(this.#analyser.frequencyBinCount);
    this.#gain = ctx.createGain(); this.#gain.gain.value = this.#muted ? 0 : 1;
    this.#source = ctx.createMediaElementSource(this.#media);
    this.#source.connect(this.#analyser); this.#analyser.connect(this.#gain); this.#gain.connect(ctx.destination);
  }

  async play() {
    if (this.#disposed) throw new Error('音乐模块已释放。');
    this.#connect();
    this.#attempt?.cancel();
    const attempt = this.#attempt = pending();
    this.#active = false;
    try {
      // 两者都必须在原始手势栈内发起；不要先 await resume 再调用媒体 play。
      const ready = Promise.all([this.#media.play(), resume(this.#ctx)]);
      await Promise.race([ready, attempt.promise]);
      if (attempt !== this.#attempt) throw cancelled();
      this.#active = true;
    } catch (error) {
      if (attempt === this.#attempt) { this.#media.pause(); this.#rhythm = null; }
      throw error;
    } finally {
      if (attempt === this.#attempt) this.#attempt = null;
    }
  }

  get time() { return this.#media?.currentTime || 0; }
  get duration() { const d = this.#media?.duration; return Number.isFinite(d) && d > 0 ? d : BIRTHDAY_SECONDS; }
  get ended() { return Boolean(this.#media?.ended); }
  get playing() { return this.#active && !this.#media.paused && !this.ended; }
  setMuted(muted) {
    this.#muted = Boolean(muted);
    if (this.#gain) this.#gain.gain.value = this.#muted ? 0 : 1;
  }
  sample(dt) {
    if (!this.playing) return { bass: 0, mid: 0, high: 0, beat: 0 };
    this.#analyser.getByteFrequencyData(this.#bins);
    const { bass, mid, high, beat } = this.#rhythm = nextRhythm(this.#rhythm, spectrumBands(this.#bins, this.#ctx.sampleRate), dt);
    return { bass, mid, high, beat };
  }
  stop() {
    this.#attempt?.cancel(); this.#attempt = null; this.#active = false; this.#rhythm = null;
    if (this.#media) { this.#media.pause(); this.#media.currentTime = 0; }
  }
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true; this.stop();
    this.#source?.disconnect(); this.#analyser?.disconnect(); this.#gain?.disconnect();
    if (this.#media) { this.#media.removeAttribute('src'); this.#media.load(); }
    close(this.#ctx);
    this.#ctx = this.#source = this.#analyser = this.#gain = this.#media = this.#bins = null;
  }
}

export class BlowDetector {
  #session;
  async start(onBlow) {
    this.stop();
    if (typeof onBlow !== 'function') throw new TypeError('请提供吹气完成回调。');
    const devices = globalThis.navigator?.mediaDevices;
    if (!devices?.getUserMedia) throw new Error('无法使用麦克风，请用 HTTPS 或 localhost 打开页面。');
    const s = this.#session = { ...pending() };
    const timeout = new Error('等待麦克风就绪超时，请重试。');
    try {
      s.ctx = context();
      s.timer = setTimeout(() => s.cancel(timeout), 12000);
      // 权限弹窗不能被 JS 撤回；权限稍后获批时，旧请求只负责归还自己的音轨。
      const mic = devices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false })
        .then(stream => { if (this.#session === s) s.stream = stream; else release(stream); });
      await Promise.race([Promise.all([mic, resume(s.ctx)]), s.promise]);
      if (this.#session !== s) throw cancelled();
      clearTimeout(s.timer);
      s.analyser = s.ctx.createAnalyser(); s.analyser.fftSize = 1024; s.analyser.smoothingTimeConstant = 0;
      s.source = s.ctx.createMediaStreamSource(s.stream);
      s.source.connect(s.analyser); // 分析器没有输出连接；麦克风不会回放、录制或上传。
      const wave = new Float32Array(s.analyser.fftSize), db = new Float32Array(s.analyser.frequencyBinCount);
      let previous = performance.now(), state;
      const listen = now => {
        if (this.#session !== s) return;
        s.analyser.getFloatTimeDomainData(wave); s.analyser.getFloatFrequencyData(db);
        state = nextBlow(state, microphoneLevel(wave, db, s.ctx.sampleRate), (now - previous) / 1000);
        previous = now;
        if (state.blown) { this.stop(); onBlow(); }
        else s.frame = requestAnimationFrame(listen);
      };
      s.frame = requestAnimationFrame(listen);
    } catch (error) {
      const stale = this.#session !== s;
      if (!stale) this.stop();
      if (stale) throw cancelled();
      if (error === timeout) throw error;
      if (['NotAllowedError', 'SecurityError'].includes(error?.name)) throw new Error('未获得麦克风权限，请允许访问后重试。');
      if (error?.name === 'NotFoundError') throw new Error('没有找到麦克风，请检查输入设备。');
      throw new Error('麦克风未能启动，请检查设备或浏览器设置后重试。');
    }
  }
  stop() {
    const s = this.#session;
    if (!s) return;
    this.#session = null; s.cancel(); clearTimeout(s.timer);
    if (s.frame !== undefined) cancelAnimationFrame(s.frame);
    release(s.stream); s.source?.disconnect(); s.analyser?.disconnect(); close(s.ctx);
  }
}
