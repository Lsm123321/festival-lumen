// 倒计时页背景：按需求使用 PatternWaves 的指定参数，WebGL2 不可用时保留原网格背景。
import { createPatternWaves } from './pattern-waves.js';

const host = document.getElementById('pattern-waves');

function mount() {
  if (!host) return;
  const waves = createPatternWaves(host, {
    preset: 'silk',
    color: '#ffffff',
    backgroundColor: '#000000',
    fade: 'edges',
    interactive: true,
    cursorSize: 50,
    cursorStrength: 0.6,
  });
  // 没有 WebGL2 时放开原背景，页面仍可正常使用。
  if (!waves) host.remove();
  else window.addEventListener('pagehide', () => waves.destroy(), { once: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
