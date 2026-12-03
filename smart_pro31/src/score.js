import { BIRTHDAY_SECONDS } from './birthday-melody.js';

const GREETING = '生日快乐';

export function formatFinaleText(text) {
  if (typeof text !== 'string' || !text.trim()) return GREETING;
  // 粒子画布是 1024×384，最多三行，每行约十个全宽字，给笔画留出采样空间。
  const lines = [];
  let line = '', width = 0;
  for (const character of text.trim().replace(/\s+/gu, ' ')) {
    const units = character === ' ' ? .5 : /[\u0020-\u007e]/u.test(character) ? 1 : 2;
    if (width + units > 20) {
      if (lines.length === 2) {
        return [...lines, `${Array.from(line.trimEnd()).slice(0, -2).join('').trimEnd()}…`].join('\n');
      }
      lines.push(line.trimEnd()); line = ''; width = 0;
    }
    if (!line && character === ' ') continue;
    line += character; width += units;
  }
  return [...lines, line].join('\n');
}

export function realPhoto(entry) {
  return entry && !entry.demo && typeof entry.url === 'string' && entry.url.trim() ? entry : null;
}

function photoAt(p) {
  if (p < .39 || p >= .63) return { phase: 'off', fraction: 0 };
  if (p < .44) return { phase: 'approach', fraction: (p - .39) / .05 };
  if (p < .57) return { phase: 'hold', fraction: 1 };
  return { phase: 'return', fraction: (p - .57) / .06 };
}

export function letterAt(progress) {
  const p = Math.min(1,Math.max(0,Number.isFinite(progress)?progress:0));
  if (p < .04 || p >= .37) return {phase:'off',fraction:0};
  if (p < .07) return {phase:'arrive',fraction:(p-.04)/.03};
  if (p < .20) return {phase:'write',fraction:(p-.07)/.13};
  if (p < .29) return {phase:'hold',fraction:(p-.20)/.09};
  return {phase:'dissolve',fraction:(p-.29)/.08};
}

// 手写信先化作星尘，再进入照片与银河；最后五秒定格终幕祝福。
export function scoreAt(time, duration, finaleText = GREETING) {
  const length = Number.isFinite(duration) && duration > 0 ? duration : BIRTHDAY_SECONDS;
  const elapsed = Math.max(0, Math.min(length, Number.isFinite(time) ? time : 0));
  const progress = elapsed / length;
  const finalStart = Math.max(length * .63, length - 5);
  const key = elapsed >= finalStart ? 'greeting' : progress < .04 ? 'dance' : progress < .37 ? 'letter' : 'dust';
  const text = elapsed >= finalStart ? (typeof finaleText === 'string' && finaleText.trim() ? finaleText : GREETING) : null;
  return { key, text, progress, photo: photoAt(progress), letter: letterAt(progress) };
}

// 曲终留白后直接进入完成态；机台从首页独立进入，不依赖生日流程。
export function nextCurtain(phase, event) {
  if (event === 'cancel') return 'idle';
  if (phase === 'concert' && (event === 'audio-ended' || event === 'silent-ended')) return 'holding';
  if (phase === 'holding' && event === 'hold-ended') return 'finale';
  return phase;
}
