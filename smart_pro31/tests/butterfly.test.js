import test from 'node:test';
import assert from 'node:assert/strict';
import { ButterflyMotion } from '../src/butterfly.js';

const STEP = 1 / 60;

function advance(motion, seconds) {
  const frames = Math.ceil(seconds / STEP);
  for (let i = 0; i < frames; i++) motion.update(Math.min(STEP, seconds - i * STEP));
  return motion;
}

function reach(motion, phase, limit = 6) {
  for (let elapsed = 0; elapsed < limit; elapsed += STEP) {
    if (motion.phase === phase) return motion;
    motion.update(STEP);
  }
  assert.fail(`未在 ${limit} 秒内进入 ${phase}，当前为 ${motion.phase}`);
}

function stationaryButterfly() {
  const motion = new ButterflyMotion();
  assert.equal(motion.setTarget(180, 220), true);
  return reach(motion, 'hover');
}

test('初始无效输入不会制造目标；非有限坐标会被拒绝', () => {
  const motion = new ButterflyMotion();
  assert.equal(motion.phase, 'idle');
  assert.equal(motion.visible, false);
  for (const [x, y] of [[NaN, 1], [1, Infinity], [null, 2], [undefined, undefined]]) {
    assert.equal(motion.setTarget(x, y), false);
  }
  advance(motion, 3);
  assert.equal(motion.phase, 'idle');
  assert.equal(motion.hasTarget, false);
});

test('首次目标出现后缓慢靠近，而不是瞬移到指针', () => {
  const motion = new ButterflyMotion();
  motion.setTarget(300, 240);
  const startX = motion.x, startY = motion.y;
  const targetDistance = Math.hypot(motion.targetX + 26 - startX, motion.targetY - 24 - startY);
  advance(motion, .25);
  const distance = Math.hypot(motion.targetX + 26 - motion.x, motion.targetY - 24 - motion.y);
  assert.ok(Math.hypot(motion.x - startX, motion.y - startY) > 1);
  assert.ok(distance > 1 && distance < targetDistance);
  assert.ok(motion.opacity > 0 && motion.opacity < 1);
});

test('稳定指针先悬停约两秒，再主动飞离', () => {
  const motion = stationaryButterfly();
  advance(motion, 1);
  assert.equal(motion.phase, 'hover');
  advance(motion, 1);
  assert.equal(motion.phase, 'hover');
  reach(motion, 'depart', 1.5);
  const x = motion.x, y = motion.y;
  advance(motion, .4);
  assert.ok(Math.hypot(motion.x - x, motion.y - y) > 5);
  assert.equal(motion.phase, 'depart');
});

test('飞离后逐渐散作星尘，最终完全休眠', () => {
  const motion = stationaryButterfly();
  reach(motion, 'depart');
  reach(motion, 'dissolve', 2);
  advance(motion, .45);
  assert.ok(motion.dissolve > 0 && motion.dissolve < 1);
  assert.ok(motion.opacity > 0 && motion.opacity < 1);
  reach(motion, 'gone', 2);
  assert.equal(motion.opacity, 0);
  assert.equal(motion.dissolve, 1);
  assert.equal(motion.visible, false);
  const snapshot = { x: motion.x, y: motion.y, time: motion.time };
  advance(motion, 4);
  assert.deepEqual({ x: motion.x, y: motion.y, time: motion.time }, snapshot);
});

test('悬停时的小抖动不重置停留，明显移动才重新跟随', () => {
  const motion = stationaryButterfly();
  advance(motion, .6);
  const dwell = motion.dwell;
  motion.setTarget(184, 223);
  assert.equal(motion.phase, 'hover');
  assert.equal(motion.dwell, dwell);
  motion.setTarget(220, 220);
  assert.equal(motion.phase, 'follow');
  assert.equal(motion.dwell, 0);
  assert.equal(motion.dissolve, 0);
});

test('飞离和消散途中都可被有意义的新移动复活', () => {
  for (const phase of ['depart', 'dissolve']) {
    const motion = stationaryButterfly();
    reach(motion, phase);
    if (phase === 'dissolve') advance(motion, .3);
    motion.setTarget(260, 260);
    assert.equal(motion.phase, 'follow');
    assert.equal(motion.dissolve, 0);
    assert.equal(motion.dwell, 0);
    advance(motion, .5);
    assert.ok(motion.opacity > .5);
  }
});

test('休眠后仅阈值以上的新轨迹能复活，原目标不会自行复活', () => {
  const motion = stationaryButterfly();
  reach(motion, 'gone');
  advance(motion, 2);
  assert.equal(motion.phase, 'gone');
  motion.setTarget(184, 223);
  assert.equal(motion.phase, 'gone');
  motion.setTarget(205, 220);
  assert.equal(motion.phase, 'follow');
  assert.equal(motion.visible, true);
  assert.equal(motion.dissolve, 0);
});

test('clearTarget 取消停留计时，不保留触摸抬起前的坐标', () => {
  const motion = stationaryButterfly();
  advance(motion, .8);
  motion.clearTarget();
  assert.equal(motion.phase, 'idle');
  assert.equal(motion.hasTarget, false);
  assert.equal(motion.targetX, 0);
  assert.equal(motion.targetY, 0);
  assert.equal(motion.dwell, 0);
  assert.equal(motion.opacity, 0);
  advance(motion, 8);
  assert.equal(motion.phase, 'idle');
  motion.setTarget(180, 220);
  assert.equal(motion.phase, 'follow');
});

test('clearTarget 也能取消正在进行的消散，旧星尘不会迟到出现', () => {
  const motion = stationaryButterfly();
  reach(motion, 'dissolve');
  advance(motion, .4);
  motion.clearTarget();
  assert.equal(motion.phase, 'idle');
  assert.equal(motion.dissolve, 0);
  assert.equal(motion.opacity, 0);
  const snapshot = { x: motion.x, y: motion.y, time: motion.time };
  advance(motion, 5);
  assert.deepEqual({ x: motion.x, y: motion.y, time: motion.time }, snapshot);
});

test('后台恢复产生的大时间差不会一次跳完整个生命周期', () => {
  const motion = stationaryButterfly();
  const before = { phase: motion.phase, dwell: motion.dwell, time: motion.time };
  motion.update(NaN);
  assert.deepEqual({ phase: motion.phase, dwell: motion.dwell, time: motion.time }, before);
  motion.update(30);
  assert.equal(motion.phase, 'hover');
  assert.ok(motion.dwell - before.dwell <= .051);
});

test('阻尼跟随在常见帧率下具有一致轨迹', () => {
  const slow = new ButterflyMotion(), fast = new ButterflyMotion();
  slow.setTarget(320, 200); fast.setTarget(320, 200);
  for (let i = 0; i < 30; i++) slow.update(1 / 30);
  for (let i = 0; i < 120; i++) fast.update(1 / 120);
  assert.ok(Math.abs(slow.x - fast.x) < .001);
  assert.ok(Math.abs(slow.y - fast.y) < .001);
  assert.ok(Math.abs(slow.opacity - fast.opacity) < .001);
});
