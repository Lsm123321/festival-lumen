import test from 'node:test';
import assert from 'node:assert/strict';
import { PhotoGrip } from '../src/photo-viewer.js';

test('照片只在稳定握拳半秒时返回，保持握拳或丢手都不会再次切回蛋糕',()=>{
  const gate=new PhotoGrip();let closes=0;
  for(let t=0;t<=800;t+=50) if(gate.sample('fist',t,true))closes++;
  assert.equal(closes,1);assert.ok(gate.needRelease);
  for(let t=850;t<1500;t+=50)gate.sample(null,t,false);
  assert.ok(gate.needRelease);
  for(let t=1500;t<=1750;t+=50)gate.sample('neutral',t,false);
  assert.equal(gate.needRelease,false);
});
test('追踪中断与短暂握拳不会关闭照片',()=>{
  const gate=new PhotoGrip();gate.sample('fist',0,true);gate.sample('fist',120,true);
  assert.equal(gate.sample('fist',670,true),false);gate.sample(null,710,true);
  assert.equal(gate.sample('fist',780,true),false);
});
