import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LETTER_MESSAGE,
  createLetterSequence,
  typedLetterText,
  letterMotionAt,
  dustParticleAt,
} from '../src/letter.js';

test('模块可在没有 DOM 的 Node 中导入，短信长度与换行固定', () => {
  assert.equal(typeof createLetterSequence, 'function');
  const hanCount = LETTER_MESSAGE.match(/\p{Script=Han}/gu).length;
  assert.ok(hanCount >= 35 && hanCount <= 45);
  assert.equal(LETTER_MESSAGE.split('\n').length, 4);
});

test('逐字只在 Unicode 码点边界切分，不拆开 emoji 代理对', () => {
  const text = 'A🎂，\n好🎉。';
  const characters = Array.from(text);
  for (let count = 0; count <= characters.length; count++) {
    assert.equal(
      typedLetterText(text, count / characters.length),
      characters.slice(0, count).join(''),
    );
  }
  assert.equal(typedLetterText('A🎂B', 1 / 3), 'A');
  assert.equal(typedLetterText('A🎂B', 2 / 3), 'A🎂');
  assert.equal(typedLetterText(text, -1), '');
  assert.equal(typedLetterText(text, NaN), '');
  assert.equal(typedLetterText(text, 1), text);
  assert.equal(typedLetterText(text, 10), text);
});

test('打字进度单调且完全由 fraction 决定，标点和换行不产生隐藏时钟', () => {
  let previous = '';
  for (let step = 0; step <= 200; step++) {
    const fraction = step / 200;
    const current = typedLetterText(LETTER_MESSAGE, fraction);
    assert.ok(current.startsWith(previous));
    assert.equal(current, typedLetterText(LETTER_MESSAGE, fraction));
    assert.ok(LETTER_MESSAGE.startsWith(current));
    previous = current;
  }
  assert.equal(typedLetterText('你，好。', .5), '你，');
});

test('信件姿态是跳过状态无关的纯计算，无效帧与越界进度安全', () => {
  const frame = { phase: 'dissolve', fraction: .37 };
  const snapshot = { ...frame };
  const first = letterMotionAt(frame);
  assert.deepEqual(letterMotionAt(frame), first);
  assert.deepEqual(frame, snapshot);
  assert.ok(first.opacity > 0 && first.opacity < 1);
  assert.ok(first.dissolve > 0 && first.glow > 0);
  assert.equal(letterMotionAt({ phase: 'off', fraction: 1 }).opacity, 0);
  assert.equal(letterMotionAt({ phase: 'unknown', fraction: 1 }).opacity, 0);
  assert.equal(letterMotionAt({ phase: 'hold', fraction: -4 }).opacity, 1);
  assert.equal(letterMotionAt({ phase: 'dissolve', fraction: 9 }).opacity, 0);
});

test('减弱动态只淡入淡出：全文逻辑不依赖姿态，也没有飞行、碎解或尘粒', () => {
  for (const phase of ['arrive', 'write', 'hold', 'dissolve']) {
    const motion = letterMotionAt({ phase, fraction: .4 }, true);
    assert.equal(motion.lift, 0);
    assert.equal(motion.rotation, 0);
    assert.equal(motion.scale, 1);
    assert.equal(motion.dissolve, 0);
    assert.ok(motion.opacity >= 0 && motion.opacity <= 1);
  }
  assert.equal(typedLetterText(LETTER_MESSAGE, 1), LETTER_MESSAGE);
  assert.equal(dustParticleAt(4, .4).alpha > 0, true);
});

test('金尘使用有界固定粒子数学，端点无残留且重复调用结果一致', () => {
  for (let index = 0; index < 72; index++) {
    assert.equal(dustParticleAt(index, 0).alpha, 0);
    assert.equal(dustParticleAt(index, 1).alpha, 0);
    for (const fraction of [-.2, .17, .5, .93, 1.2, NaN]) {
      const particle = dustParticleAt(index, fraction);
      assert.deepEqual(dustParticleAt(index, fraction), particle);
      for (const value of Object.values(particle)) assert.ok(Number.isFinite(value));
      assert.ok(particle.x >= 0 && particle.x <= 1);
      assert.ok(particle.y >= 0 && particle.y <= 1);
      assert.ok(particle.alpha >= 0 && particle.alpha <= 1);
      assert.ok(Math.abs(particle.dx) <= .2);
      assert.ok(Math.abs(particle.dy) <= .25);
      assert.ok(particle.size > 0 && particle.size < 3);
    }
  }
});
