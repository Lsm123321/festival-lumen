import test from 'node:test';
import assert from 'node:assert/strict';
import * as score from '../src/score.js';

const cue = t => score.scoreAt(t, 23.85);

test('照片只在流星窗口出现，中间约三秒静止，不把示意图当照片', () => {
  for (const [t, phase] of [[38.9, 'off'], [39,'approach'], [44,'hold'], [56.9,'hold'], [57,'return'], [63,'off']]) {
    assert.equal(score.scoreAt(t, 100).photo.phase, phase);
  }
  assert.deepEqual(cue(10.5).photo, cue(13.55).photo);
  const real = {url:'blob:portrait', title:'春游', demo:false};
  assert.equal(score.realPhoto(real), real);
  for (const missing of [null, {}, {...real, demo:true}, {...real, url:''}]) assert.equal(score.realPhoto(missing), null);
});

test('最后五秒只定格「生日快乐」，名字不再单独成字（烟火由仪式层燃放）', () => {
  assert.equal(cue(18.7).text, null);
  assert.equal(cue(19).key, 'greeting'); assert.equal(cue(19).text, '生日快乐');
  assert.equal(cue(23.85).text, '生日快乐');
  for (const name of [null, '', '徐子涵', '生日快乐']) assert.equal(score.scoreAt(23, 23.85).text, '生日快乐');
  assert.equal(score.scoreAt(95, 100).key, 'greeting');
});

test('手写信在银河与照片之前展开、书写、停留并消散', () => {
  assert.equal(cue(.5).key, 'dance');
  assert.equal(cue(2).key, 'letter');
  assert.equal(cue(10).key, 'dust');
  const phases = [.03,.05,.15,.24,.33,.38].map(p => score.letterAt(p).phase);
  assert.deepEqual(phases,['off','arrive','write','hold','dissolve','off']);
  assert.ok(score.letterAt(.15).fraction>.61 && score.letterAt(.15).fraction<.62);
  assert.equal(score.letterAt(NaN).phase, 'off');
});

test('无效时间和音轨元数据仍有界，较长音轨也在最后五秒才祝福', () => {
  assert.equal(cue(-1).progress, 0); assert.equal(cue(NaN).progress, 0);
  assert.equal(cue(25).progress, 1); assert.equal(score.scoreAt(11.925, NaN).progress, .5);
  assert.equal(score.scoreAt(94, 100).text, null); assert.equal(score.scoreAt(95, 100).text, '生日快乐');
});

test('只有自然曲终后经过留白才进入完成态，不会再打开抽奖入口', () => {
  const next = score.nextCurtain;
  assert.equal(next('concert', 'hold-ended'), 'concert');
  for (const reason of ['audio-ended', 'silent-ended']) {
    const hold = next('concert', reason);
    assert.equal(hold, 'holding');
    assert.equal(next(hold, reason), hold);
    const finale = next(hold, 'hold-ended');
    assert.equal(finale, 'finale');
    assert.equal(next(finale, 'hold-ended'), finale);
    assert.equal(next(finale, 'arcade-click'), finale);
  }
  for (const phase of ['countdown', 'armed', 'concert', 'holding', 'finale']) {
    const idle = next(phase, 'cancel');
    assert.equal(idle, 'idle');
    for (const stale of ['audio-ended', 'silent-ended', 'hold-ended', 'arcade-click', 'cancel']) assert.equal(next(idle, stale), 'idle');
  }
});
