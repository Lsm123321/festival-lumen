const stages = [...document.querySelectorAll('.stage')];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function setTilt(stage, x, y) {
  const rect = stage.getBoundingClientRect();
  const px = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  const py = Math.max(0, Math.min(1, (y - rect.top) / rect.height));
  const rx = (0.5 - py) * 17;
  const ry = (px - 0.5) * 19;
  stage.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
  stage.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
  stage.style.setProperty('--dx', `${((px - .5) * 14).toFixed(2)}px`);
  stage.style.setProperty('--dy', `${((py - .46) * 14).toFixed(2)}px`);
  stage.style.setProperty('--x', `${(px * 100).toFixed(1)}%`);
  stage.style.setProperty('--y', `${(py * 100).toFixed(1)}%`);
}
function resetTilt(stage) {
  stage.classList.remove('active', 'dragging');
  stage.style.setProperty('--rx', '0deg');
  stage.style.setProperty('--ry', '0deg');
  stage.style.setProperty('--dx', '0px');
  stage.style.setProperty('--dy', '0px');
  stage.style.setProperty('--x', '50%');
  stage.style.setProperty('--y', '46%');
}

stages.forEach((stage) => {
  let pointerId = null;
  let moved = false;
  stage.addEventListener('pointerenter', (event) => {
    if (!reduced) { stage.classList.add('active'); setTilt(stage, event.clientX, event.clientY); }
  });
  stage.addEventListener('pointermove', (event) => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    if (pointerId !== null) moved = true;
    if (!reduced) setTilt(stage, event.clientX, event.clientY);
  });
  stage.addEventListener('pointerleave', () => { if (pointerId === null) resetTilt(stage); });
  stage.addEventListener('pointerdown', (event) => {
    pointerId = event.pointerId; moved = false; stage.classList.add('active', 'dragging'); stage.setPointerCapture(pointerId);
  });
  stage.addEventListener('pointerup', (event) => {
    if (event.pointerId !== pointerId) return;
    stage.releasePointerCapture(pointerId); pointerId = null; stage.classList.remove('dragging');
    if (!moved) {
      const flipped = stage.getAttribute('aria-pressed') === 'true';
      stage.setAttribute('aria-pressed', String(!flipped));
    }
  });
  stage.addEventListener('pointercancel', () => { pointerId = null; resetTilt(stage); });
  stage.addEventListener('keydown', (event) => {
    const key = event.key;
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const flipped = stage.getAttribute('aria-pressed') === 'true';
      stage.setAttribute('aria-pressed', String(!flipped));
    }
    const amount = 8;
    if (key === 'ArrowLeft') { event.preventDefault(); stage.style.setProperty('--ry', `-${amount}deg`); }
    if (key === 'ArrowRight') { event.preventDefault(); stage.style.setProperty('--ry', `${amount}deg`); }
    if (key === 'ArrowUp') { event.preventDefault(); stage.style.setProperty('--rx', `${amount}deg`); }
    if (key === 'ArrowDown') { event.preventDefault(); stage.style.setProperty('--rx', `-${amount}deg`); }
  });
});

if (reduced) document.querySelector('#controls').textContent = '点击卡面翻转；已根据系统设置关闭自动动效。';
