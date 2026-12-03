const form = document.querySelector('#login-form');
const button = form.querySelector('button');
const status = document.querySelector('#gate-status');
const tone = document.querySelector('#access-audio');
const destinations = { guest: '/', admin: '/manage' };
const nextPage = role => Object.hasOwn(destinations, role) ? destinations[role] : null;

// 登录页背景：PatternWaves 以原配置铺满，失败时保留原终端背景。
function mountBackground() {
  const host = document.querySelector('#pattern-waves');
  if (!host) return;
  import('/sentience-countdown/js/pattern-waves.js').then(({ createPatternWaves }) => {
    const waves = createPatternWaves(host, {
      preset: 'silk', color: '#ffffff', backgroundColor: '#000000',
      fade: 'edges', interactive: true, cursorSize: 50, cursorStrength: 0.6,
    });
    if (!waves) host.remove();
  }).catch(() => host.remove());
}
mountBackground();

function announce(message, state = '') {
  status.textContent = message;
  status.dataset.state = state;
}

// 只在登录接口确认后尝试播放；设备静音或拦截音频时不阻塞跳转。
async function grantAccess(page) {
  announce('Access granted. Connecting...', 'success');
  document.body.classList.add('access-granted');
  const finished = new Promise(resolve => {
    tone.addEventListener('ended', resolve, { once: true });
    tone.addEventListener('error', resolve, { once: true });
  });
  try {
    const playback = tone.play().then(() => finished, () => new Promise(resolve => setTimeout(resolve, 380)));
    await Promise.race([playback, new Promise(resolve => setTimeout(resolve, 1250))]);
  } finally {
    location.replace(page);
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  const fields = new FormData(form);
  const username = fields.get('username').trim();
  if (!username) {
    announce('Enter a username.', 'error');
    form.elements.username.focus();
    return;
  }
  button.disabled = true;
  announce('Authenticating...');
  let authenticated = false;
  try {
    const response = await fetch('/api/login', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: fields.get('role'), username, password: fields.get('password') }),
      signal: AbortSignal.timeout(10000)
    });
    const result = await response.json().catch(() => null);
    const page = nextPage(result?.role);
    if (!response.ok || result?.ok !== true || !page) {
      announce([400, 401, 403].includes(response.status)
        ? 'Access denied. Check your credentials and access mode.'
        : response.status === 429 ? 'Too many attempts. Try again shortly.'
          : 'Sign-in unavailable. Try again.', 'error');
      return;
    }
    authenticated = true;
    form.elements.password.value = '';
    await grantAccess(page);
  } catch {
    announce('Could not reach the terminal. Try again.', 'error');
  } finally {
    if (!authenticated) button.disabled = false;
  }
});

try {
  const response = await fetch('/api/me', {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(5000)
  });
  const page = response.ok ? nextPage((await response.json()).role) : null;
  if (page) location.replace(page);
  else {
    announce('Awaiting credentials.');
    button.disabled = false;
  }
} catch {
  announce('Session check unavailable. You can still try to sign in.');
  button.disabled = false;
}
