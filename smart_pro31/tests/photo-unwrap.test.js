import test from 'node:test';
import assert from 'node:assert/strict';
import { UNWRAP_THRESHOLD, unwrapPhotoKey, unwrapProgress } from '../src/photo-viewer.js';

test('撕条进度从右向位移计算，反向拖动不会变成负数',()=>{
  assert.equal(UNWRAP_THRESHOLD,.62);
  assert.equal(unwrapProgress(0,200),0);
  assert.equal(unwrapProgress(-40,200),0);
  assert.equal(unwrapProgress(50,200),.25);
});

test('撕条只有达到 62% 阈值才完成，差一点也不触发',()=>{
  const width=240,thresholdX=width*UNWRAP_THRESHOLD;
  assert.ok(unwrapProgress(thresholdX-.01,width)<UNWRAP_THRESHOLD);
  assert.ok(unwrapProgress(thresholdX,width)>=UNWRAP_THRESHOLD);
  assert.equal(unwrapProgress(thresholdX,width),UNWRAP_THRESHOLD);
});

test('拖出轨道后进度封顶为一，不会继续放大纸张位移',()=>{
  assert.equal(unwrapProgress(200,200),1);
  assert.equal(unwrapProgress(500,200),1);
  assert.equal(unwrapProgress(Infinity,200),0);
});

test('照片拆开状态同时绑定索引和图片地址，替换内容会重新封装',()=>{
  assert.equal(unwrapPhotoKey(0,'demo.svg'),unwrapPhotoKey(0,'demo.svg'));
  assert.notEqual(unwrapPhotoKey(0,'demo.svg'),unwrapPhotoKey(0,'data:image/jpeg,new'));
  assert.notEqual(unwrapPhotoKey(0,'same'),unwrapPhotoKey(1,'same'));
  assert.equal(unwrapPhotoKey(NaN,null),'-1\n');
});

test('零、负数与非有限轨道尺寸均有确定边界，不产生 NaN',()=>{
  for(const width of [0,-10,NaN,Infinity,undefined]){
    assert.equal(unwrapProgress(0,width),0);
    assert.equal(unwrapProgress(.5,width),.5);
    assert.equal(unwrapProgress(2,width),1);
  }
  assert.equal(unwrapProgress(NaN,200),0);
});
