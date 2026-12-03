// 管理端允许从双端口自动化测试倒计时；不改变公开服务默认立即运行的时限。
const params = new URLSearchParams(location.search);
if (params.has('demo-seconds')) {
  let remaining = Math.max(0, Math.floor(Number(params.get('demo-seconds')) || 0));
  const tick = () => {
    document.querySelector('b').textContent = `TEST // ${remaining}s`;
    if (remaining-- > 0) setTimeout(tick, 1000);
    else { document.querySelector('b').textContent = 'TEST // 00:00:00:00'; document.dispatchEvent(new Event('sentience-unlocked')); }
  };
  tick();
}
