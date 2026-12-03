// 全部时间以歌曲进度表示；粒子运动与音量无关。
export const INFALL = [.55, .72, .18];
export const clamp01 = n => Math.min(1, Math.max(0, n));
export function smooth(a, b, x) { const t = clamp01((x-a)/(b-a)); return t*t*(3-2*t); }
export function pixelRatioFor(width, height, deviceRatio, budget = 9_000_000) {
  return Math.min(Math.max(1,deviceRatio || 1), 3.25, Math.sqrt(budget / Math.max(1,width*height)));
}
export function skyCue(progress, active, reduced = false) {
  const p = clamp01(Number.isFinite(progress) ? progress : 0);
  const phase = !active ? 'idle' : p < .29 ? 'gathering' : p < INFALL[0] ? 'drift' : p < .84 ? 'infall' : 'finale';
  const open = active ? smooth(.12,.34,p) : 0;
  // 尾段压暗云盘，给「生日快乐」留出安静的阅读空间。
  return {phase,p:active?p:0,open: reduced ? 0 : open, fade:active ? 1-.92*smooth(.74,.86,p) : 1};
}
export function shredAt(radius, seed = .5) { return INFALL[1]+(INFALL[0]-INFALL[1])*clamp01(radius)+seed*.018; }
