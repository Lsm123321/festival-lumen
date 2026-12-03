/* ============================================================
   AudioManager —— HTMLAudioElement 版
   放弃 Web Audio API 的原因：AudioContext 的 suspended 状态机在
   "无手势创建 + 手势 resume"链路上对时序敏感，容易整段静音。
   <audio> 元素在"用户已点击"的页面里 play() 可靠出声。
   预加载 = 每个音效建一小池 <audio> 实例（preload='auto'），
   播放时轮转实例并把 currentTime 归零，支持快速连播/重叠。
   ============================================================ */

// 音效清单：文件名 → 音量（缺省 1.0，与原版 AudioManager 一致）
const SOUND_LIST = {
    stdout:   0.4,
    stdin:    0.4,
    folder:   1.0,
    granted:  1.0,
    keyboard: 1.0,
    theme:    1.0,
    expand:   1.0,
    panels:   1.0,
    scan:     1.0,
    denied:   1.0,
    info:     1.0,
    alarm:    1.0,
    error:    1.0
};

const POOL_SIZE = 3;   // 每个音效的实例数：够 25ms 间隔连播不互相打断

export class AudioManager {
    constructor() {
        this.pools = {};        // 音效名 → <audio> 实例数组
        this.rollover = {};     // 音效名 → 下一个待用实例下标
        this.loadedCount = 0;   // 成功加载的音效种类数
        this.failed = [];       // 加载失败的音效名（供界面显示）
        this.total = Object.keys(SOUND_LIST).length;
        this.masterVolume = 1.0;   // 总音量系数（音量控件调节）
    }

    /* 总音量：遍历所有实例把"音效基础音量 × 总音量"落到 volume 属性。
       档位切换 / 静音都走这里 */
    setVolume(master) {
        this.masterVolume = master;
        for (const name in this.pools) {
            for (const a of this.pools[name]) {
                a.volume = SOUND_LIST[name] * master;
            }
        }
        return master;
    }

    /* 页面打开时即可调用（无需手势）：预加载全部音效。
       成功/失败逐个记录，失败不阻塞启动 */
    preload() {
        const names = Object.keys(SOUND_LIST);
        const jobs = names.map(name => new Promise(resolve => {
            const pool = [];
            for (let i = 0; i < POOL_SIZE; i++) {
                const a = new Audio();
                a.preload = "auto";
                a.volume = SOUND_LIST[name];
                a.src = "assets/audio/" + name + ".wav";
                pool.push(a);
            }
            this.pools[name] = pool;
            this.rollover[name] = 0;

            // 以池首实例的加载结果代表该音效；8s 超时兜底防卡死
            const first = pool[0];
            const settle = ok => {
                if (this.settled.has(name)) return;
                this.settled.add(name);
                if (ok) this.loadedCount++;
                else this.failed.push(name);
                resolve(ok);
            };
            first.addEventListener("canplaythrough", () => settle(true), { once: true });
            first.addEventListener("error", () => settle(false), { once: true });
            setTimeout(() => settle(first.readyState >= 3), 8000);
        }));

        return Promise.allSettled(jobs).then(() => this);
    }

    /* 播放：轮转池内实例，归零后 play。play() 的 promise 拒绝时静默
       （理论上点击后不会发生，防御极端环境） */
    play(name) {
        const pool = this.pools[name];
        if (!pool || !pool.length) return false;
        const a = pool[this.rollover[name]++ % pool.length];
        try { a.currentTime = 0; } catch (e) { /* 元数据未就绪时忽略 */ }
        a.play().catch(() => {});
        return true;
    }
}

// settled 集合挂原型外，避免构造函数里多一处状态初始化
AudioManager.prototype.settled = new Set();

// 对外暴露"永不报错"的代理：audio.音效名.play() 都安全。
// 音效名先查 pools 字典（audio.stdout 等），再查实例属性/方法，
// 都没有才给空操作——这是上一版静音 bug 的修复点（旧逻辑只认
// 实例属性，pools 里的音效名全部落进了空操作分支）
export function createAudioProxy(manager) {
    return new Proxy(manager, {
        get(target, prop) {
            if (typeof prop !== "string") return undefined;
            if (prop in target.pools) {
                return { play: () => target.play(prop) };
            }
            if (prop in target) {
                const v = target[prop];
                return typeof v === "function" ? v.bind(target) : v;
            }
            return { play: () => false };   // 未知"音效名"给一个空操作
        }
    });
}
