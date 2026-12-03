const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function extended(points, base, joint, tip, palm) {
  const a = points[base], b = points[joint], c = points[tip];
  const ab = { x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) };
  const cb = { x: c.x - b.x, y: c.y - b.y, z: (c.z || 0) - (b.z || 0) };
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z;
  const denominator = distance(a, b) * distance(c, b);
  return denominator > .00001 && dot / denominator < -.5 && distance(c, points[0]) > distance(b, points[0]) + palm * .12;
}

export function classifyHand(points) {
  if (!Array.isArray(points) || points.length !== 21 || points.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || (point.z !== undefined && !Number.isFinite(point.z)))) return null;
  const palm = distance(points[0], points[9]);
  if (palm < .015) return null;
  // 用手掌长度归一化距离，手的远近和左右旋转不会改变阈值含义。
  const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
  const count = fingers.filter(([base, joint, tip]) => extended(points, base, joint, tip, palm)).length;
  // 握拳时拇指会自然搭在食指上，必须先判握拳再判捏合。
  // 刻意捏合时其余手指至少两根保持伸直；半握、握拳过渡（count<=1）不触发捏合，
  // 避免许愿或选中照片被误触。拇指-中指距离仅作辅助排除（>0.30 掌长）。
  if (count === 0) {
    const dx = points[9].x - points[0].x, dy = points[0].y - points[9].y;
    return { gesture: 'fist', rotation: clamp(-Math.atan2(dx, dy), -1.6, 1.6), pointer: { x: clamp(1 - points[8].x, 0, 1), y: clamp(points[8].y, 0, 1) } };
  }
  const pinch = count >= 2 &&
    distance(points[4], points[8]) / palm < .29 &&
    distance(points[4], points[12]) / palm > .30;
  const gesture = pinch ? 'pinch' : count >= 4 ? 'open' : 'neutral';
  const dx = points[9].x - points[0].x, dy = points[0].y - points[9].y;
  return { gesture, rotation: clamp(-Math.atan2(dx, dy), -1.6, 1.6), pointer: { x: clamp(1 - points[8].x, 0, 1), y: clamp(points[8].y, 0, 1) } };
}

export class GestureLatch {
  constructor({ hold = 220, cooldown = 900 } = {}) { this.hold = hold; this.cooldown = cooldown; this.reset(); }
  reset() { this.candidate = 'neutral'; this.since = 0; this.latched = 'neutral'; this.lastEvent = -Infinity; }
  update(gesture, now) {
    if (gesture !== this.candidate) { this.candidate = gesture; this.since = now; }
    if (now - this.since < this.hold) return null;
    if (gesture === 'neutral') { this.latched = 'neutral'; return null; }
    if (gesture === this.latched || now - this.lastEvent < this.cooldown) return null;
    this.latched = gesture; this.lastEvent = now; return gesture;
  }
}
