import { classifyHand, GestureLatch } from './gesture-math.js';

const VERSION = '0.10.18';
const SDK = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/+esm`;
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LABELS = { fist: '握拳 · 聚成生日蛋糕', open: '张掌 · 散成回忆星云', pinch: '捏合 · 选中 / 许愿', neutral: '手掌已识别 · 试试张掌' };

function errorMessage(error) {
  if (error.name === 'NotAllowedError') return '摄像头权限未开启。仍可用按钮、鼠标或触摸体验全部场景。';
  if (error.name === 'NotFoundError') return '没有找到摄像头。仍可使用鼠标或触摸操作。';
  if (error.name === 'NotReadableError') return '摄像头可能正被其他程序使用，请关闭后重试。';
  if (error.name === 'TimeoutError') return '连接超时，摄像头已关闭。请确认权限和网络后重试。';
  return '手势模型或摄像头暂时不可用，已切换回鼠标 / 触摸操作。';
}

export class GestureController {
  constructor({ video, onGesture = () => {}, onStatus = () => {} }) {
    this.video = video; this.onGesture = onGesture; this.onStatus = onStatus;
    this.active = false; this.starting = false; this.generation = 0; this.latch = new GestureLatch();
    this.stream = null; this.model = null; this.raf = 0; this.rotation = 0;
    this.lastFrame = 0; this.lastVideoTime = -1; this.lastLabel = ''; this.noHandSince = 0;
    this.minFrameTime = matchMedia('(max-width: 600px)').matches ? 50 : 34;
    this.pending = new Set();
  }

  report(state, message) { this.onStatus({ state, message }); }
  waitFor(promise, token, timeout, release = () => {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return; settled = true; clearTimeout(timer); this.pending.delete(cancel);
        if (error) reject(error); else resolve(value);
      };
      const cancel = () => finish(new DOMException('Cancelled', 'AbortError'));
      const timer = setTimeout(() => finish(new DOMException('Timed out', 'TimeoutError')), timeout);
      this.pending.add(cancel);
      Promise.resolve(promise).then(value => {
        // 浏览器权限请求不可取消，迟到的流或模型必须立即释放。
        if (settled || token !== this.generation) { release(value); cancel(); return; }
        finish(null, value);
      }, error => finish(error));
    });
  }

  async start() {
    if (this.active || this.starting) return;
    const token = ++this.generation; this.starting = true;
    this.report('loading', '请允许摄像头权限');
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Secure context required');
      this.stream = await this.waitFor(navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } }), token, 30000, stream => stream.getTracks().forEach(track => track.stop()));
      if (token !== this.generation) return;
      this.video.srcObject = this.stream;
      await this.waitFor(this.video.play(), token, 10000);
      this.report('loading', '正在加载本地识别模型…');
      const { FilesetResolver, HandLandmarker } = await this.waitFor(import(SDK), token, 25000);
      const vision = await this.waitFor(FilesetResolver.forVisionTasks(WASM), token, 20000);
      const options = { baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6 };
      try {
        this.model = await this.waitFor(HandLandmarker.createFromOptions(vision, options), token, 30000, model => model.close());
      } catch (error) {
        if (token !== this.generation || ['AbortError', 'TimeoutError'].includes(error.name)) throw error;
        options.baseOptions.delegate = 'CPU';
        this.model = await this.waitFor(HandLandmarker.createFromOptions(vision, options), token, 30000, model => model.close());
      }
      if (token !== this.generation) return;
      this.active = true; this.starting = false; this.lastVideoTime = -1; this.lastFrame = 0; this.lastLabel = ''; this.latch.reset();
      this.report('active', '伸出一只手，掌心朝向镜头');
      const tick = now => {
        if (!this.active || token !== this.generation) return;
        if (!document.hidden && now - this.lastFrame >= this.minFrameTime && this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
          this.lastFrame = now; this.lastVideoTime = this.video.currentTime;
          try {
            const result = this.model.detectForVideo(this.video, now);
            const hand = classifyHand(result.landmarks?.[0]);
            if (hand) {
              this.onGesture({ type:'sample', shape:hand.gesture, now });
              this.noHandSince = 0;
              this.rotation += (hand.rotation - this.rotation) * .18;
              this.onGesture({ type: 'rotate', rotation: this.rotation, pointer: hand.pointer });
              if (this.lastLabel !== hand.gesture) { this.lastLabel = hand.gesture; this.report('active', LABELS[hand.gesture]); }
              const type = this.latch.update(hand.gesture, now);
              if (type) this.onGesture({ type, rotation: this.rotation, pointer: hand.pointer });
            } else {
              this.onGesture({type:'sample',shape:null,now});
              this.latch.update('neutral', now);
              if (!this.noHandSince) this.noHandSince = now;
              if (now - this.noHandSince > 1000 && this.lastLabel !== 'none') { this.lastLabel = 'none'; this.report('active', '请将手掌放进镜头'); }
            }
          } catch (error) {
            console.warn('Hand tracking stopped:', error); this.stop(false); this.report('error', '识别暂时中断，摄像头已关闭，可以重新开启。'); return;
          }
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    } catch (error) {
      if (token !== this.generation) return;
      this.stop(false);
      this.report('error', errorMessage(error));
    }
  }

  stop(notify = true) {
    this.generation++; this.active = false; this.starting = false; cancelAnimationFrame(this.raf);
    for (const cancel of Array.from(this.pending)) cancel();
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null;
    this.video.pause(); this.video.srcObject = null;
    this.model?.close(); this.model = null; this.latch.reset();
    if (notify) this.report('off', '摄像头已关闭');
  }
  dispose() { this.stop(false); }
}
