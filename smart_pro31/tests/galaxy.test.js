import test from 'node:test';
import assert from 'node:assert/strict';
import { particleSeeds, vertex } from '../src/galaxy-particles.js';
import { pixelRatioFor, skyCue, shredAt } from '../src/galaxy-score.js';
import { PointerRipples } from '../src/galaxy-interaction.js';
import { CAKE, CANDLES } from '../src/cake-layout.js';

test('高清画布按真实 DPR 绘制，仅在超过像素预算时降采样',()=>{
  assert.equal(pixelRatioFor(390,844,3),3);assert.equal(pixelRatioFor(2549,1403,1),1);
  assert.ok(3840*2160*pixelRatioFor(3840,2160,3)**2 <= 9000001);
});
test('银河只有聚合、缓行、回卷和终章，不再包含波壳阶段',()=>{
  assert.deepEqual([.1,.4,.65,.95].map(p=>skyCue(p,true).phase),['gathering','drift','infall','finale']);
  assert.equal(skyCue(.73,false).phase,'idle');assert.equal(skyCue(.5,true,true).open,0);
  assert.ok(shredAt(1,1)<shredAt(0,0));
});
test('种子包含远星、旋臂、暖核、粉紫星团、星晕、亮星和流星，且无波壳预算',()=>{
  const data=particleSeeds(true),kinds=new Set();let left=0,right=0,trail=0;
  for(let i=0;i<data.length;i+=8){kinds.add(data[i+3]);if(data[i+3]===0){left+=data[i]<-.95;right+=data[i]>.95;}trail+=data[i+7]>0;}
  assert.deepEqual([...kinds],[0,1,2,3,4,5,6]);assert.ok(left>20 && right>20 && trail>500);
  assert.ok(data.length/8<100000,'手机粒子预算保持有界');
});
test('银河着色器不含青色波或音乐响应，指针扰动仅使用局部衰减',()=>{
  assert.doesNotMatch(vertex,/uMusic|uRadii|aqua|shellLight|waveRadii/);
  assert.match(vertex,/uRipples\[4\]/);assert.match(vertex,/exp\(-d\*d\*24\.\)/);
});
test('指针轨迹会衰减、清空，并拒绝无效坐标',()=>{
  const trail=new PointerRipples();trail.add(0,0,0);trail.add(.1,.1,.1);
  assert.equal(trail.points.length,2);assert.ok(trail.values(.2)[2]>0);
  assert.ok(trail.values(2).every(value=>value===0));
  trail.add(0,0,0);trail.add(NaN,0,.1);assert.equal(trail.points.length,1);
  trail.clear();assert.equal(trail.points.length,0);
});
test('新版蛋糕是一层高胚、九颗草莓和五支长蜡烛',()=>{
  assert.equal(CAKE.berries,9);assert.ok(CAKE.top-CAKE.bottom>2.5);
  assert.equal(CANDLES.length,5);assert.equal(new Set(CANDLES.map(c=>`${c.x}/${c.z}`)).size,5);
  for(const candle of CANDLES)assert.ok(candle.height>1);
});
