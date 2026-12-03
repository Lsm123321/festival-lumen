# 礼物收藏册：生日快乐 · 一封星光来信

首页提供三张独立卡片：生日蛋糕进入 `birthday.html`，老虎机抽奖进入 `arcade.html`，圣诞树卡面保留为「暂未开放」。两张开放卡支持点击打开，也可向右拖动撕条；系统启用减少动态时显示直达链接，不要求拖动。

## 预览

需要 Node 20+，无需安装 npm 依赖或构建：

```sh
npm run dev -- --port 4198
```

打开 http://127.0.0.1:4201/ 。手机与电脑处于同一 Wi-Fi 时，可运行：

```sh
npm run dev -- --host 0.0.0.0 --port 4198
```

再从手机访问电脑的局域网 IPv4 地址及端口。摄像头与麦克风需要 localhost 或 HTTPS；没有权限也能使用按钮、鼠标和触摸完成流程。项目不会自动发布公网，公开分享前请确认音乐与照片的使用权。

静态托管需要 `index.html`、`birthday.html`、`arcade.html`、`observatory.css`、`src/` 与 `src/media/cards/`。Three.js、MediaPipe 与 Google Fonts 使用外部 CDN；字体不可用时回退到本机字体。生日歌是基于公版《生日快乐》旋律原创合成的 23.85 秒柔和钢琴录音，由本站提供 `src/media/birthday.wav`。可用 `node scripts/make-birthday-wav.mjs` 重新生成。

## 一次完整的体验

1. **礼物收藏册**：桌面三列、手机单列展示生日、抽奖和暂未开放卡。卡片使用本地 768×1024 PNG；撕条拖动达阈值后分开封套并导航，点击、键盘和减少动态模式均可直达。
2. **生日蛋糕**：点击蛋糕卡进入生日页。毛笔艺术字、手写副题与草莓粒子蛋糕。粒子蝴蝶会缓慢跟随鼠标或触摸，停留片刻后飞离并散作星尘；它不会拦截按钮、拖动或页面滚动。
3. **许愿与倒数**：点击许愿，五支蜡烛上方由独立粒子组成 `3 → 2 → 1`。倒数结束后不限时等待，可点击吹灭、主动允许麦克风吹气，或在手势已开启时捏合。
4. **银河**：金尘汇入由实时 GPU 粒子组成的暖金核心、粉紫旋臂、冰蓝星团与暗尘带。鼠标或指尖经过时，附近星粒会局部避让并产生短暂扰动，离开后归位。没有青色波壳，也没有任何粒子随音量、频谱或节拍起伏。
5. **照片入演**：中段流星引出最近查看的一张真实照片；没有真实照片时只显示流星，不用示意图代替。
6. **曲尾**：粒子聚成「生日快乐」，萤火虫以独立时间明暗呼吸，烟火收尾。演出结束后只保留「返回蛋糕」；从机台页关闭或返回都会回到收藏册。
7. **老虎机抽奖**：可直接点击首页卡进入，机台使用原奖池和本地 Blender 模型。

底部星轨播放器显示真实播放进度。暖金音符随钢琴旋律的起音在舞台两侧浮现，静音、无声播放或系统启用「减少动态」时隐藏。频谱柱与音符均为界面效果，静音时演出时间线照常推进。浏览器阻止音频时提供无声流程与手动重试。

## 相册与撕卡

- 支持 JPG、PNG、WebP 和 GIF 静态帧，每张最多 8 MB，最多 12 张；上传图片只保留在本次页面。
- 点击照片，或指尖光圈对准后捏合，可打开照片。首次打开每张照片时会出现礼物卡套。
- 向右拖动顶部撕条，或点击「拆开这份回忆」／按 Enter，即可拆开；已拆照片在本次会话中不会重复封装。
- 左右按钮、方向键和手机横划换图。关闭按钮、Esc 或稳定握拳约半秒返回；保持握拳不会连带切换到底层场景。
- 空相册使用明确标注的原创风景示意图。

撕卡使用原生 Pointer Events、CSS 锯齿边缘和轻量纸屑。设计调研参考了 MIT 项目 [TornPaper](https://github.com/happy358/TornPaper) 与 [Codrops LookbookHoverEffects](https://github.com/codrops/LookbookHoverEffects)；运行时没有引入这两个项目的代码或额外依赖。

## 手势与减少动态

手势功能只在主动开启后加载 MediaPipe。握拳聚合、张掌展开照片星云、捏合选择／许愿；握拳优先于捏合，捏合要求其余手指至少两根伸直，降低半握误触。摄像头画面仅用于本地识别。

系统开启「减少动态」时，蝴蝶跟随、银河扰动、信件逐字飞散和大幅运动会停用或简化为静态／淡入淡出。手机使用较低的粒子与像素预算；无 WebGL 时背景银河退化为 Canvas 2D 粒子，完整 3D 蛋糕仍需要 WebGL。

## 修改文字与蛋糕

- 首页留言：页面「编辑题赠」，或 `src/main.js` 的 `DEFAULT_MESSAGE`。
- 手写信：`src/letter.js` 的 `LETTER_MESSAGE`。
- 蛋糕尺寸、草莓数量与五支蜡烛：`src/cake-layout.js`。
- 歌曲分镜：`src/score.js`；银河时间窗：`src/galaxy-score.js`。
- 曲尾奖池：`src/prizes.js`。隐藏票默认禁用，不参与抽取。

## 文件索引

| 文件 | 职责 |
| --- | --- |
| `index.html`、`src/card-gallery.css`、`src/card-gallery.js` | 三卡礼物收藏册与首页撕卡转场 |
| `birthday.html` | 独立生日卡入口 |
| `arcade.html`、`src/arcade-page.js` | 独立老虎机入口与返回首页 |
| `observatory.css`、`src/main.js` | 生日页排版、相册、响应式和页面交互 |
| `src/particles.js`、`src/cake-layout.js` | 单层草莓蛋糕、螺旋奶油、五支蜡烛与文字粒子 |
| `src/galaxy-particles.js`、`src/galaxy-score.js` | 实时银河、自然运动、尾段渐暗 |
| `src/galaxy-interaction.js`、`src/starfield.js` | 局部指针扰动、GPU 渲染与 2D 降级 |
| `src/letter.js`、`src/letter.css` | 手写信、打字、停留与金尘消散 |
| `src/butterfly.js` | 跟随指尖的蝴蝶状态与 Canvas 粒子 |
| `src/fireflies.js` | 独立于音频的曲尾萤火虫 |
| `src/photo-viewer.js`、`src/photo-unwrap.css` | 照片查看、返回轨迹与撕卡 |
| `src/ceremony.js`、`src/score.js` | 倒数、吹灭、歌曲分镜、信件与曲终状态 |
| `src/ritual-audio.js`、`src/rhythm.js` | 同源音频、播放器频谱与吹气检测 |
| `src/main.js`、`src/gestures.js` | 页面交互与可选 MediaPipe 手势 |

## 备份

本轮修改前的完整项目快照：`art/backup-20261130-pre-redesign.tar`。归档已校验，共 237 个条目；创建时排除了历史备份包，未覆盖旧文件。

## 验证

```sh
npm run check
npm test
```

最终结果为 39 个 JavaScript 模块语法通过、68 项测试全部通过。

本轮检查覆盖语法、手势去抖、音频与麦克风生命周期、银河粒子预算、卡片路由与圣诞树占位、曲终不出现抽奖入口、无音频粒子耦合、五支蜡烛布局、蝴蝶跟随／消散、Unicode 打字、信件时间窗和撕卡阈值。

浏览器已在桌面与 390×844 手机视口走过许愿、手动吹灭、信件、跳过信件、银河、自然曲终、照片按钮拆开与拖拽撕开、抽奖出票；控制台未出现错误。模拟手机视口不等同于 iOS／Android 真机；真实摄像头、麦克风与扬声器听感仍需在目标设备体验。信件消散的纯函数测试已通过，但短暂粒子窗口未获得可靠截图，不把该瞬间算作视觉取证。

新版截图：[桌面](docs/screenshots/redesign-desktop-final.png) · [手机](docs/screenshots/redesign-mobile-final.png) · [手写信](docs/screenshots/redesign-letter-writing.png) · [曲尾](docs/screenshots/redesign-finale.png) · [照片卡套](docs/screenshots/redesign-photo-wrapped.png) · [拆开照片](docs/screenshots/redesign-photo-opened.png) · [抽奖出票](docs/screenshots/redesign-arcade.png)。

## 曲终模型

街机仍使用本地 Blender 源文件与网页 GLB：`art/arcade.blend`、`src/media/arcade/cabinet.glb`。只有主动点击曲终入口后才加载。建模脚本为 `scripts/model_arcade.py`；日常修改票面无需重新生成模型。
