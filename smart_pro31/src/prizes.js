// 图标相对本模块定位；换票面、权重或文案都不需要修改 GLB。
export const PRIZES = Object.freeze([
  { id: 'tea', title: '你得到了惩罚+1', content: '从两段意想不到的节目里随机播放一段。', icon: './media/prizes/punishment.svg', weight: 20, enabled: true },
  { id: 'jukebox', title: '乐曲鉴赏15s', content: '请欣赏《重生之我是大女主》，完整播放后领取票根。', icon: './media/prizes/tape.svg', weight: 20, enabled: true },
  { id: 'cake', title: '生日祝福', content: '一封来自复古街机的像素祝福。', icon: './media/prizes/blessing.svg', weight: 20, enabled: true },
  { id: 'weekend', title: '周末空白券', content: '这半天先不安排，睡醒再说。', icon: './media/prizes/calendar.svg', weight: 20, enabled: true },
  { id: 'luck', title: '梦想成真', content: '神秘大奖。校准能量后，见证好运爆发。', icon: './media/prizes/star.svg', weight: 2, enabled: true },
  { id: 'secret', title: '', content: '', icon: '', weight: 0, enabled: false },
].map(Object.freeze));

const filled = value => typeof value === 'string' && value.trim().length > 0;
export function getPrizePool(entries = PRIZES) {
  return entries.filter(p => p?.enabled === true && filled(p.id) && filled(p.title) && filled(p.content) && Number.isFinite(p.weight) && p.weight > 0);
}

export function drawPrize(entries = PRIZES, random = Math.random) {
  const pool = getPrizePool(entries);
  if (!pool.length) return null;
  const sample = random();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new RangeError('random must be in [0, 1)');
  const total = pool.reduce((sum, p) => sum + p.weight, 0);
  let pick = sample * total;
  for (const p of pool) {
    if (pick < p.weight) return p;
    pick -= p.weight;
  }
  return pool.at(-1); // 浮点乘法可能把上界舍入到 total。
}

export function iconURL(prize) {
  return filled(prize?.icon) ? new URL(prize.icon.trim(), import.meta.url).href : null;
}

// 调用方在 null 时画内置像素票根；不依赖第二个可能也丢失的文件。
export async function loadPrizeIcon(prize, load) {
  try { const url = iconURL(prize); return url ? await load(url) : null; } catch { return null; }
}

// 相位单位为一个图格；2D 窗口与圆柱正面的第 0 格都从同一中心开始。
export function stopPhase(start, index, count, laps = 2) {
  const delta = ((index - start) % count + count) % count;
  return start + laps * count + delta;
}
