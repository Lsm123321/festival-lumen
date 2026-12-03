const home = document.getElementById('arcade-home');
const status = document.getElementById('arcade-load-status');
const parentOrigin = location.origin;
const fromPack = parentOrigin !== 'null' && new URLSearchParams(location.search).has('pack') && window.parent !== window;
let dialog, generation = 0, blessed = false, locked = false;

function sendToPack(message) {
  if (fromPack) window.parent.postMessage(message, parentOrigin);
}

function setLock(active) {
  locked = active;
  sendToPack({ type: 'lumen-arcade-lock', active });
}

function returnToPack() {
  if (!locked) sendToPack('lumen-return-to-pack');
}

if (fromPack) {
  home.textContent = '返回抽卡';
  home.addEventListener('click', event => { event.preventDefault(); returnToPack(); });
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== parentOrigin) return;
    if (event.data?.type === 'lumen-blessing') blessed = event.data.active === true;
  });
  sendToPack('lumen-check-blessing');
}

async function launch() {
  const token = ++generation;
  status.textContent = '正在启动机台…';
  try {
    const { openArcade } = await import('./arcade.js');
    if (token !== generation) return;
    const opened = openArcade({
      embedded: fromPack,
      isBlessed: () => blessed,
      onLock(active) { if (token === generation) setLock(active); },
      onClose() {
        // 页面离开时的清理不能触发返回，避免覆盖后退或刷新。
        if (token !== generation || !dialog) return;
        dialog = null;
        if (fromPack) returnToPack();
        else location.replace(home.href);
      },
    });
    dialog = opened;
    status.textContent = '';
  } catch (error) {
    if (token !== generation) return;
    setLock(false);
    console.error('Arcade initialization failed:', error);
    status.textContent = '暂时无法启动机台，请重新加载或返回首页。';
  }
}

window.addEventListener('pagehide', () => {
  generation++;
  if (dialog?.open) dialog.close();
  dialog = null;
  setLock(false);
});
window.addEventListener('pageshow', event => { if (event.persisted) void launch(); });
void launch();
