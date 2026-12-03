import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRIZES, getPrizePool, drawPrize, iconURL, loadPrizeIcon, stopPhase } from '../src/prizes.js';

test('五张有效票都有独立的本地像素图标；隐藏票保留空内容', async () => {
  const pool = getPrizePool();
  assert.equal(pool.length, 5);
  assert.equal(new Set(pool.map(p => p.id)).size, 5);
  assert.equal(new Set(pool.map(iconURL)).size, 5);
  for (const p of pool) {
    assert.match(p.icon, /^\.\/media\/prizes\/.*\.svg$/);
    assert.match(await readFile(new URL(iconURL(p)), 'utf8'), /shape-rendering="crispEdges"/);
  }
  const hidden = PRIZES.filter(p => !p.enabled);
  assert.equal(hidden.length, 1);
  assert.equal(hidden[0].content, '');
  assert.deepEqual(getPrizePool([{ ...hidden[0], weight: 1000 }]), []);
});

test('禁用、空内容及无效权重不会进入抽奖或滚轮', () => {
  const p = getPrizePool()[0];
  const invalid = [null, { ...p, enabled: false }, { ...p, title: '' }, { ...p, content: ' ' }, ...[0, -1, NaN, Infinity].map(weight => ({ ...p, weight }))];
  assert.deepEqual(getPrizePool([...invalid, p]), [p]);
  assert.equal(drawPrize(invalid, () => { throw Error('empty'); }), null);
});

test('加权区间左闭右开，隐藏票即便非零权重也不占区间', () => {
  const [a,b] = getPrizePool();
  const pool = [{ ...a, weight: 1 }, { ...a, enabled: false, weight: 99 }, { ...b, weight: 3 }];
  for (const [u,id] of [[0,a.id],[0.249999,a.id],[0.25,b.id],[1-Number.EPSILON,b.id]]) assert.equal(drawPrize(pool, () => u).id, id);
  assert.throws(() => drawPrize(pool, () => NaN), RangeError);
});

test('图标可替换；空路径、404 和解码失败均降级且不剔除奖项', async () => {
  const p = { ...getPrizePool()[0], icon: '' };
  assert.equal(drawPrize([p]), p);
  let calls = 0;
  assert.equal(await loadPrizeIcon(p, () => ++calls), null);
  assert.equal(calls, 0);
  p.icon = './media/prizes/new.svg';
  assert.equal(await loadPrizeIcon(p, url => url), new URL(p.icon, new URL('../src/prizes.js', import.meta.url)).href);
  assert.equal(await loadPrizeIcon(p, async () => { throw Error('bad image'); }), null);
});

test('三轮从不同位置连续抽奖，整圈前进并停在本次结果', () => {
  const count = getPrizePool().length;
  for (const start of [0, 1, 4, 12, 5.25]) for (let target = 0; target < count; target++) {
    const end = stopPhase(start, target, count, 2);
    assert.ok(end - start >= 2 * count);
    assert.equal(end % count, target);
  }
});
