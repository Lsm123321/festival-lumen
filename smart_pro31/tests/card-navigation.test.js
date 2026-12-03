import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

test('收藏册包含生日、抽奖和暂未开放的圣诞树三张卡', async () => {
  const html = await readFile(new URL('index.html',root),'utf8');
  assert.match(html,/href="\.\/birthday\.html"/);
  assert.match(html,/href="\.\/arcade\.html"/);
  assert.match(html,/src\/media\/cards\/christmas\.png/);
  assert.match(html,/暂未开放/);
  assert.doesNotMatch(html,/href="\.\/christmas\.html"/);
});

test('三张提供的卡面素材都存在且分别使用', async () => {
  const html = await readFile(new URL('index.html',root),'utf8');
  const assets = ['birthday.png','arcade.png','christmas.png'];
  for(const asset of assets){
    await readFile(new URL(`src/media/cards/${asset}`,root));
    assert.match(html,new RegExp(`src="\\.\/src\/media\/cards\/${asset}"`));
  }
});

test('生日页返回收藏册，老虎机为直达页面并能返回首页', async () => {
  const birthday = await readFile(new URL('birthday.html',root),'utf8');
  const arcade = await readFile(new URL('arcade.html',root),'utf8');
  const script = await readFile(new URL('src/arcade-page.js',root),'utf8');
  assert.match(birthday,/<a\b[^>]*href="\.\/"[^>]*>[^<]*<svg[\s\S]*?返回首页<\/a>/);
  assert.match(arcade,/src="\.\/src\/arcade-page\.js"/);
  assert.match(arcade,/href="\.\/"/);
  assert.match(script,/openArcade\(/);
});

test('生日页和曲终代码没有抽奖启动入口', async () => {
  const files = ['birthday.html','src/main.js','src/ceremony.js','src/score.js'];
  const code = (await Promise.all(files.map(name=>readFile(new URL(name,root),'utf8')))).join('\n');
  assert.doesNotMatch(code,/试试今年的手气|onArcade|arcade-click|choice/);
  const score = await readFile(new URL('src/score.js',root),'utf8');
  assert.match(score,/return 'finale'/);
});

// Real preview routing must allow these exact top-level HTML entry points.
test('本地预览服务器明确允许三个页面而非宽放任意根路径', async () => {
  const server = await readFile(new URL('server.mjs',root),'utf8');
  assert.match(server,/\(\?:index\|birthday\|arcade\)\\\.html/);
});
