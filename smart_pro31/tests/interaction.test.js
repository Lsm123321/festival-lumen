import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyHand, GestureLatch } from '../src/gesture-math.js';
import { WISHES, createWishPicker } from '../src/wishes.js';
import { validatePhoto, fitImage, MAX_FILE_BYTES } from '../src/photo-utils.js';

function hand(open = true) {
  const points = Array.from({ length: 21 }, () => ({ x: .5, y: .7, z: 0 }));
  points[0] = { x: .5, y: .9, z: 0 };
  // 指尖间距取接近真实比例的 0.13 掌宽，避免理想化手型掩盖判定缺陷。
  for (let f = 0; f < 4; f++) {
    const base = 5 + f * 4, x = .32 + f * .13;
    points[base] = { x, y: .6, z: 0 }; points[base + 1] = { x, y: .45, z: 0 };
    points[base + 2] = { x, y: open ? .33 : .6, z: 0 }; points[base + 3] = { x, y: open ? .2 : .72, z: 0 };
  }
  points[4] = { x: .18, y: .65, z: 0 };
  return points;
}

test('open palm and fist remain distinguishable after rotation and scaling', () => {
  for (const open of [true, false]) {
    for (const angle of [-1.2, 0, .8]) for (const scale of [.4, 1, 1.8]) {
      const points = hand(open).map(p => ({ x: (p.x * Math.cos(angle) - p.y * Math.sin(angle)) * scale, y: (p.x * Math.sin(angle) + p.y * Math.cos(angle)) * scale, z: 0 }));
      assert.equal(classifyHand(points).gesture, open ? 'open' : 'fist');
    }
  }
});
test('pinch detection is scale invariant and pointer is mirrored', () => {
  const points = hand(); points[4] = { ...points[8], x: points[8].x + .02 };
  assert.equal(classifyHand(points).gesture, 'pinch');
  assert.equal(classifyHand(points).pointer.x, 1 - points[8].x);
  assert.equal(classifyHand(points.map(p => ({ x: p.x * .3, y: p.y * .3, z: 0 }))).gesture, 'pinch');
});
test('a fist with thumb resting on the index finger must not read as pinch', () => {
  // 真实握拳时拇指自然搭在食指上；此时四指全蜷（count=0），须判握拳以免误许愿。
  const points = hand(false); points[4] = { x: points[8].x + .01, y: points[8].y + .01, z: 0 };
  assert.equal(classifyHand(points).gesture, 'fist');
});
test('a half-closed hand with only the index finger free cannot pinch', () => {
  // 半握过渡：拇指食指偶尔靠近，但其余手指未张开（count=1），不应触发捏合。
  const points = hand(false);
  points[5] = { x: .32, y: .6, z: 0 }; points[6] = { x: .32, y: .45, z: 0 };
  points[8] = { x: .32, y: .33, z: 0 };
  points[4] = { x: points[8].x + .02, y: points[8].y + .02, z: 0 };
  assert.equal(classifyHand(points).gesture, 'neutral');
});
test('a pinch with a naturally curled middle finger still registers', () => {
  // 真实捏合时中指可能微弯：只要中指无名指至少两根伸直即可判定。
  const points = hand(); points[4] = { ...points[8], x: points[8].x + .02 };
  points[12] = { x: points[10].x, y: points[10].y + .07, z: 0 };
  assert.equal(classifyHand(points).gesture, 'pinch');
});
test('invalid or tiny hand data cannot trigger gestures', () => {
  for (const value of [null, [], [{ x: 1 }], Array(21).fill({ x: NaN, y: .2 }), Array(21).fill({ x: .5, y: .5 })]) assert.equal(classifyHand(value), null);
});
test('gesture latch filters flicker and fires only once while pinch is held', () => {
  const latch = new GestureLatch();
  assert.equal(latch.update('pinch', 0), null); assert.equal(latch.update('open', 100), null);
  assert.equal(latch.update('pinch', 150), null); assert.equal(latch.update('pinch', 390), 'pinch');
  assert.equal(latch.update('pinch', 4000), null);
  latch.update('neutral', 5000); latch.update('neutral', 5300);
  latch.update('pinch', 5400); assert.equal(latch.update('pinch', 5700), 'pinch');
});
test('exactly 100 distinct wishes and no consecutive repeats, even with constant RNG', () => {
  assert.equal(WISHES.length, 100); assert.equal(new Set(WISHES).size, 100);
  for (const random of [() => 0, () => .999, Math.random]) {
    const next = createWishPicker(random); let previous;
    for (let i = 0; i < 500; i++) { const value = next(); assert.ok(WISHES.includes(value)); assert.notEqual(value, previous); previous = value; }
  }
});
test('photo validation rejects unsupported, empty and oversized files', () => {
  assert.equal(validatePhoto({ type: 'image/jpeg', size: MAX_FILE_BYTES }), null);
  assert.ok(validatePhoto({ type: 'image/svg+xml', size: 12 }));
  assert.ok(validatePhoto({ type: 'image/png', size: 0 }));
  assert.ok(validatePhoto({ type: 'image/png', size: MAX_FILE_BYTES + 1 }));
});
test('photo resizing respects maximum dimensions and does not upscale', () => {
  assert.deepEqual(fitImage(4000, 2000), { width: 1024, height: 512 });
  assert.deepEqual(fitImage(100, 200), { width: 100, height: 200 });
  assert.deepEqual(fitImage(1, 10000), { width: 1, height: 1024 });
  assert.throws(() => fitImage(0, 10), RangeError);
});
