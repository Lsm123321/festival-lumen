/* 公共小工具 */

// HTML 转义：所有来自外部文本（boot 日志、终端输入）都必须先过这一道
export function escapeHtml(text) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return text.replace(/[&<>"']/g, m => map[m]);
}

// Promise 化延时，boot 编排里的主要控制流工具
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// 动画抖动：基于时间戳的确定性扰动（非加密用途，刻意避开 Math.random）
export const jitter = (base, amp) =>
    base + Math.abs(Math.sin(performance.now() / 173)) * amp;

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
