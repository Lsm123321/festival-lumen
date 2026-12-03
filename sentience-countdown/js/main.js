/* ============================================================
   入口：页面打开即预加载音频 → 门控点击 → boot 序列 → 过场
   流程：门控 → boot 日志 → SENTIENCE 标题 → CRT 短路 → 数字雨
   → 倒计时锁定屏。粒子消散与生日卡解锁已按需求剔除。
   ============================================================ */

import { AudioManager, createAudioProxy } from "./audio.js";
import { runBootSequence } from "./boot.js";
import { runInterlude } from "./interlude.js";

const audioManager = new AudioManager();
const audio = createAudioProxy(audioManager);
const reloadCountdown = () => location.replace('/sentience-countdown/');

async function readSession(allowStandalone = false) {
    const started = performance.now();
    const response = await fetch('/api/me', {
        credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(6000)
    });
    if (response.status === 401) {
        location.replace('/login');
        return null;
    }
    // 仅在首次确认没有 API 时走独立演示；受管模式的错误不降级。
    if (allowStandalone && [404, 405, 501].includes(response.status)) return { standalone: true };
    if (!response.ok) throw new Error('Session check failed');
    const state = await response.json();
    if (state.role === 'admin') {
        location.replace('/manage');
        return null;
    }
    const opening = state.opening;
    if (state.role !== 'guest' || typeof state.unlocked !== 'boolean' ||
        !Number.isFinite(state.serverTime) || !Number.isFinite(Date.parse(state.settings?.unlockAt)) ||
        !Number.isSafeInteger(opening?.version) || opening.version < 0 ||
        typeof opening.required !== 'boolean' || typeof opening.due !== 'boolean') {
        throw new Error('Invalid countdown state');
    }
    // 用单调时钟保持服务器时间偏移，客户端手动改时间也不会跳秒。
    return { ...state, clockOffset: state.serverTime - (started + performance.now()) / 2 };
}

async function completeOpening(version) {
    const response = await fetch('/api/opening/complete', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version }), signal: AbortSignal.timeout(6000)
    });
    if (response.status === 401) {
        location.replace('/login');
        return false;
    }
    if (response.status === 409) {
        reloadCountdown();
        return false;
    }
    if (response.status !== 200) throw new Error('Opening confirmation failed');
    const result = await response.json();
    if (result?.ok !== true || !result.opening) throw new Error('Opening confirmation failed');
    return result;
}

window.addEventListener('DOMContentLoaded', () => {
    const gate = document.getElementById('boot_gate');
    const gateBtn = document.getElementById('boot_gate_btn');
    const hint = gateBtn.querySelector('.gate_hint');
    let state = null;
    let ready = false;
    let audioHint = 'AUDIO LOADING IN BACKGROUND';

    audioManager.preload().then(() => {
        const n = audioManager.loadedCount;
        audioHint = n === audioManager.total ? 'AUDIO SYSTEM READY' : `AUDIO AVAILABLE ${n}/${audioManager.total}`;
        if (ready) hint.textContent = `${audioHint} // CLICK TO START`;
    });

    async function prepare(start = false) {
        gateBtn.disabled = true;
        ready = false;
        hint.textContent = 'CHECKING SESSION...';
        try {
            // 门控可能已打开很久；以点击时确认的版本绑定本次启动动画。
            if (!state?.standalone) state = await readSession(!state);
            if (!state) return; // 会话无效或管理员：已开始跳转。
            if (state.unlocked && !state.opening.required) {
                location.replace('/');
                return;
            }
        } catch {
            hint.textContent = 'SESSION CHECK FAILED // CLICK TO RETRY';
            gateBtn.disabled = false;
            return;
        }
        if (!start) {
            ready = true;
            hint.textContent = `${audioHint} // CLICK TO START`;
            gateBtn.disabled = false;
            return;
        }
        gate.remove();
        await runBootSequence(audio);
        await runInterlude(audio, state.standalone ? null : {
            state, refresh: readSession, complete: completeOpening, reload: reloadCountdown
        });
    }

    gateBtn.addEventListener('click', () => void prepare(Boolean(state)));
    void prepare();
});
