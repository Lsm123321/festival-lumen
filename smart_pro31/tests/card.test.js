import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { WISHES } from '../src/wishes.js';

const root = new URL('../', import.meta.url);
test('主星云与降级路径均不加载星云图片或纹理采样器', async () => {
  const files = ['src/starfield.js','src/galaxy-particles.js','observatory.css'];
  const source = await Promise.all(files.map(name => readFile(new URL(name,root),'utf8')));
  assert.doesNotMatch(source.join('\n'), /dust-band\.webp|lit-grains\.webp|sampler2D|new Image\(/);
});
test('静态卡片与活动文案不再使用旧情书署名、示意回忆或出版编号', async () => {
  const files = ['index.html', 'birthday.html', 'src/main.js', 'src/score.js', 'src/ceremony.js', 'src/photos.js'];
  const copy = await Promise.all(files.map(name => readFile(new URL(name, root), 'utf8')));
  assert.doesNotMatch([...copy, ...WISHES].join('\n'), /Dearest|With all my love|INVITATION Nº|PLATE II|只为你开放|未完待续的我们|那些一起看过的光/i);
});

test('默认页面和演出不再显示固定姓名', async () => {
  const files = ['index.html','birthday.html','src/main.js','src/score.js','src/ceremony.js'];
  const copy = await Promise.all(files.map(name => readFile(new URL(name,root),'utf8')));
  assert.doesNotMatch(copy.join('\n'),/徐子涵|recipient-input|recipient-display/);
});

test('粒子场景不接收音频节奏；频谱只保留给播放器', async () => {
  const files = ['src/particles.js','src/scene.js','src/galaxy-particles.js','src/starfield.js','src/ceremony.js'];
  const source = (await Promise.all(files.map(name => readFile(new URL(name,root),'utf8')))).join('\n');
  assert.doesNotMatch(source,/uRhythm|uMusic|setRhythm|pulseMotes|SongMotes|waveRadii|shellLight/);
  assert.match(source,/show\.meter\(t,duration,energy,playing\)/);
});
