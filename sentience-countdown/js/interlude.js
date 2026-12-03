/* ============================================================
   过场编排 runInterlude()（桌面锁定屏版）：
   ③ CRT 电视短路（标题压扁成线 → 亮点 → 白闪熄屏）
   ④ 全屏数字雨（双层视差滚动，青色系）
   ⑤ 倒计时锁定屏（服务器时钟 / 独立演示时钟）
   ⑥ 服务器确认解锁后 CRT 反转重亮，再返回入口
   URL 的 ?skip=1 只在独立演示中生效
   ============================================================ */

import { delay } from "./util.js";

// 倒计时目标时刻（本地时区）。要改日期只动这一行。
const UNLOCK_AT = new Date("2026-12-05T00:00:00");

// 确定性伪随机（shader hash 风格）
const det = s => {
    const x = Math.sin(s * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
};

export async function runInterlude(audio, managed = null) {
    const skip = !managed && new URLSearchParams(location.search).has("skip");

    await crtCollapse(audio);

    const rain = startRain();
    audio.scan.play();
    // 数据倾泻音：短促输出音按固定节奏连发；倒计时浮现后停止
    const rainSound = setInterval(() => audio.stdout.play(), 160);
    await delay(skip ? 1000 : 2600);
    clearInterval(rainSound);

    showCountdown(rain, audio);
    if (skip) {
        setCountdown(0, 0, 0, 0);        // 联调态：归零亮相后保持画面
        return;
    }
    await waitLoop(audio, rain, managed);
}

/* ---------- ③ CRT 电视短路 ---------- */
async function crtCollapse(audio) {
    const boot = document.getElementById("boot_screen");
    const flash = document.getElementById("crt_flash");

    audio.alarm.play();                      // 电流异常音
    boot.classList.add("crt_shake");         // 画面抖动 + 网格退场
    document.body.setAttribute("class", "solidBackground");
    await delay(500);

    boot.classList.add("crt_collapse");      // 垂直压成一条亮线
    await delay(340);
    boot.classList.add("crt_dot");           // 亮线缩成中心亮点
    await delay(240);

    audio.error.play();                      // 短路爆音
    flash.classList.add("fired");            // 全屏白闪 = 熄屏瞬间
    await delay(120);
    boot.remove();
    flash.classList.add("fading");
    await delay(520);
    flash.remove();
}

/* ---------- ④ 全屏数字雨 ----------
   双层列（远层小字慢速淡，近层大字快速亮）制造纵深视差 */
function startRain() {
    const canvas = document.getElementById("rain_canvas");
    canvas.style.display = "block";
    const ctx = canvas.getContext("2d");
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let layers = null;
    let frame = 0;
    let alpha = 1;                 // 倒计时出现后整体调暗
    let stopped = false;

    const build = () => {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(innerWidth * dpr);
        canvas.height = Math.round(innerHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        layers = [makeLayer(16, 0.10, 0.35), makeLayer(24, 0.24, 0.85)];
    };

    // 一层 = 一组列；speed 为每帧下落行数。
    // 列的初始 y 都压在顶部 → 雨"灌入式"倾泻而下，而非瞬间满屏
    const makeLayer = (cell, speed, bright) => {
        const cols = Math.ceil(innerWidth / cell) + 1;
        const drops = Array.from({ length: cols }, (_, c) =>
            Math.floor(det(c * 7.3 + cell) * -8));
        return { cell, speed, bright, drops };
    };

    build();
    window.addEventListener("resize", build);

    const draw = () => {
        if (stopped) return;
        frame++;
        // 半透明底色覆盖出拖尾
        ctx.fillStyle = "rgba(5, 8, 13, " + (0.16 * alpha) + ")";
        ctx.fillRect(0, 0, innerWidth, innerHeight);

        for (const L of layers) {
            ctx.font = Math.round(L.cell * 0.72) + "px 'Fira Mono', monospace";
            L.drops.forEach((y, c) => {
                const ch = String(Math.floor(det(c * 31.7 + frame * 0.113) * 10));
                const x = c * L.cell + 2;
                const yy = y * L.cell;
                // 首字符亮白青，上一格拖尾半透明主题色
                ctx.fillStyle = "rgba(214,244,246," + (L.bright * alpha) + ")";
                ctx.fillText(ch, x, yy);
                ctx.fillStyle = "rgba(170,207,209," + (L.bright * 0.28 * alpha) + ")";
                ctx.fillText(String(Math.floor(det(c * 17.3 + frame * 0.071) * 10)), x, yy - L.cell);

                L.drops[c] = y + L.speed * (0.7 + det(c * 3.1 + frame * 0.021) * 0.9);
                if (yy > innerHeight + L.cell * 4) L.drops[c] = -det(frame * 0.017 + c) * 6;
            });
        }
        requestAnimationFrame(draw);
    };
    draw();

    return {
        dim() { alpha = 0.34; canvas.style.opacity = "0.55"; },
        stop() {
            stopped = true;
            canvas.style.opacity = "0";
            setTimeout(() => canvas.remove(), 900);
        }
    };
}

/* ---------- ⑤ 倒计时锁定屏 ---------- */
function showCountdown(rain, audio) {
    rain.dim();
    // 数字倒计时阶段恢复原有背景，启动终端阶段的波浪背景淡出。
    document.body.classList.add("countdown-mode");
    document.getElementById("countdown_section").classList.add("shown");
    audio.info.play();       // 系统提示音：锁定界面浮现
}

const pad2 = n => String(n).padStart(2, "0");
const spinTimers = new WeakMap();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 时钟校正可能在前一次滚动结束前更新同一位，取消旧定时器防止覆写。
function spinTo(el, value, audio) {
    clearInterval(spinTimers.get(el));
    if (reducedMotion()) {
        el.classList.remove('spin');
        el.textContent = value;
        return;
    }
    el.classList.add('spin');
    let flip = 0;
    const timer = setInterval(() => {
        el.textContent = pad2(Math.floor(det(flip++ * 97.3 + value.length * 13.7) * 60));
        if (flip === 3) {
            clearInterval(timer);
            spinTimers.delete(el);
            el.classList.remove('spin');
            el.textContent = value;
        }
    }, 55);
    spinTimers.set(el, timer);
    audio.stdin.play();
}

function tickCountdown(audio, last, diff) {
    const s = Math.max(0, Math.ceil(diff / 1000));
    const parts = {
        d: pad2(Math.floor(s / 86400)),
        h: pad2(Math.floor(s / 3600) % 24),
        m: pad2(Math.floor(s / 60) % 60),
        s: pad2(s % 60)
    };
    for (const key of ['d', 'h', 'm', 's']) {
        if (parts[key] === last[key]) continue;
        last[key] = parts[key];
        spinTo(document.getElementById('cd_' + key), parts[key], audio);
        if (key !== 's') audio.folder.play();
    }
}

function applySettings({ settings }) {
    const title = document.getElementById('managed_title');
    const subtitle = document.getElementById('managed_subtitle');
    title.textContent = settings.title ?? '';
    subtitle.textContent = settings.subtitle ?? '';
    title.hidden = !title.textContent;
    subtitle.hidden = !subtitle.textContent;
    document.querySelector('#countdown_head b').textContent = new Date(settings.unlockAt).toLocaleString();
}

async function waitLoop(audio, rain, managed) {
    const foot = document.getElementById('countdown_foot');
    const opening = managed?.state.opening;
    if (managed) {
        if (!await waitForManagedOpening(audio, foot, managed)) return;
        foot.textContent = 'ACCESS GRANTED // SIGNAL RESTORED';
    } else {
        const last = {};
        while (UNLOCK_AT > Date.now()) {
            tickCountdown(audio, last, UNLOCK_AT - Date.now());
            await delay(140);
        }
    }
    setCountdown(0, 0, 0, 0);
    await delay(reducedMotion() ? 100 : 600);
    await crtRelight(audio, rain, Boolean(managed));
    // 确认须在重亮结束后，刷新中的来宾不会跳过尚未播完的开场。
    if (opening?.required && !await confirmOpening(foot, managed.complete, opening.version)) return;
    if (managed) location.replace('/');
}

async function waitForManagedOpening(audio, foot, managed) {
    let state = managed.state;
    const { version, required } = state.opening;
    const last = {};
    let verified = false;
    let nextSync = 0;
    let syncing = false;
    let syncFailed = false;
    let routed = false;
    let expiryChecked = false;
    const remaining = () => Date.parse(state.settings.unlockAt) - (performance.now() + state.clockOffset);
    applySettings(state);

    while (!routed) {
        // 动画前观察到的版本固定不变；动画后至少核对一次，归零本身不算到期。
        if (verified && state.unlocked && !state.opening.required) {
            if (required) {
                location.replace('/'); // 同账号另一页已完成本轮开场。
                return false;
            }
            return true; // 已解锁的旧版本来宾走原有重亮流程。
        }
        if (verified && required && state.opening.required && state.opening.due) {
            setCountdown(0, 0, 0, 0);
            return true; // 解锁后播放 CRT 重亮；开场版本在重亮结束后确认。
        }

        const diff = remaining();
        tickCountdown(audio, last, state.opening.due ? 0 : diff);
        const status = syncFailed ? 'SERVER UNREACHABLE // RETRYING'
            : state.opening.due || diff <= 0 ? 'AWAITING SERVER CONFIRMATION // STILL LOCKED'
            : 'SYSTEM LOCKED // SENTIENCE ONLINE';
        if (foot.textContent !== status) foot.textContent = status;

        // 本地显示首次归零时立即查一次，之后按间隔轮询，避免连续请求。
        if (!syncing && (performance.now() >= nextSync || (diff <= 0 && !expiryChecked))) {
            syncing = true;
            if (diff <= 0) expiryChecked = true;
            void managed.refresh().then(fresh => {
                if (!fresh) { routed = true; return; }
                if (fresh.opening.version !== version) {
                    routed = true;
                    managed.reload();
                    return;
                }
                if (fresh.settings.title !== state.settings.title || fresh.settings.subtitle !== state.settings.subtitle ||
                    fresh.settings.unlockAt !== state.settings.unlockAt) applySettings(fresh);
                state = fresh;
                if (remaining() > 0) expiryChecked = false;
                verified = true;
                syncFailed = false;
            }).catch(() => {
                syncFailed = true;
            }).finally(() => {
                nextSync = performance.now() + (remaining() <= 0 || state.opening.due || syncFailed ? 2000 : 10000);
                syncing = false;
            });
        }
        await delay(140);
    }
    return false;
}

async function confirmOpening(foot, complete, version) {
    const retry = document.getElementById('opening_retry');
    for (;;) {
        foot.textContent = 'CONFIRMING OPENING...';
        try {
            const result = await complete(version);
            if (result?.opening?.required === false) return true;
            if (result?.opening?.due === false) {
                location.replace('/');
                return false;
            }
            throw new Error('Opening confirmation did not finish.');
        } catch {
            // 断线不重播、不自动重发；重试仍提交原版本，交给服务器判定。
            foot.textContent = 'OPENING CONFIRMATION FAILED';
            retry.hidden = false;
            retry.focus();
            await new Promise(resolve => retry.addEventListener('click', resolve, { once: true }));
            retry.hidden = true;
        }
    }
}

async function crtRelight(audio, rain, opening) {
    audio.expand.play();
    if (reducedMotion()) return;
    const flash = document.createElement('div');
    flash.className = 'crt_relight';
    flash.setAttribute('aria-hidden', 'true');
    document.body.appendChild(flash);
    if (!opening) {
        await delay(1200);
        return;
    }
    await delay(360);
    rain.stop();
    document.getElementById('countdown_section').classList.add('gone');
    // 原本的中心亮线向上下扩散，形成短暂的显像管辉光。
    const radiation = document.createElement('div');
    radiation.setAttribute('aria-hidden', 'true');
    Object.assign(radiation.style, {
        position: 'fixed', inset: '0', zIndex: '849', pointerEvents: 'none',
        background: 'radial-gradient(ellipse at center, #d6f4f6 0%, #54a2a3 34%, #081311 75%)'
    });
    document.body.appendChild(radiation);
    radiation.animate([
        { opacity: 0, transform: 'scaleY(0)' },
        { opacity: .8, transform: 'scaleY(.28)', offset: .36 },
        { opacity: 1, transform: 'scaleY(1)' }
    ], { duration: 720, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'forwards' });
    await delay(760);
}

function setCountdown(d, h, m, s) {
    const map = { cd_d: d, cd_h: h, cd_m: m, cd_s: s };
    for (const id in map) {
        const el = document.getElementById(id);
        clearInterval(spinTimers.get(el));
        spinTimers.delete(el);
        el.classList.remove('spin');
        el.textContent = pad2(map[id]);
    }
}
