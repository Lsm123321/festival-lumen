import { createServer } from 'node:http';
import { createReadStream, mkdirSync, realpathSync, statSync } from 'node:fs';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import path from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { CARD_IDS } from './pack-collection.mjs';
import { normalizeActivityContent } from './activity-content.mjs';
import { createArcadeStore } from './arcade-store.mjs';
import { createWishStore } from './wish-store.mjs';

const ticketPath = scope => new RegExp(`^/api/${scope}/wishes/([a-f0-9-]{36})$`);
const guestWishPath = ticketPath('arcade');
const adminWishPath = ticketPath('admin');

const root = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SETTINGS = { title: '节日藏光', subtitle: '五份心愿，等你拆封', unlockAt: '2026-12-05T00:00:00+08:00' };
const derive = promisify(scrypt);
const days = 86400_000;
const empty = () => ({ owned: [], selected: null, blessed: false });
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
};
const media = new Set(['东北雨姐大东北爵士版.mp3', '葫芦娃救爷爷音频.mp3', '重生之我是大女主音频.mp3', 'mmexport1796268960547.mp4']);
const packFiles = new Set(['index.html', 'pack-collection.mjs', 'pack-experiences.mjs', 'pack-experiences.css', 'pack-balloons.mjs', 'joker-experience.html', 'joker-experience.css', 'joker-experience.mjs']);
const idPattern = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const hash = s => createHash('sha256').update(s).digest('hex');
const text = (s, max) => typeof s === 'string' && s.length <= max;
const isoTime = s => text(s, 40) && /(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s));

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}
function defaultSettings() {
  return { ...DEFAULT_SETTINGS, unlockAt: new Date(DEFAULT_SETTINGS.unlockAt).toISOString(), content: {} };
}
function redirect(res, location) { res.writeHead(303, { Location: location, 'Cache-Control': 'no-store' }).end(); }
function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(value));
}
function fault(status, message) { throw Object.assign(new Error(message), { status }); }
async function body(req) {
  if (String(req.headers['content-type'] ?? '').split(';')[0] !== 'application/json') fault(415, '需要 JSON 请求');
  if (Number(req.headers['content-length']) > 8192) { req.resume(); fault(413, '请求过大'); }
  const chunks = [];
  let size = 0;
  // 不终止迭代器消费后销毁连接；超出上限就停止缓冲并返回 413。
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > 8192) { req.resume(); fault(413, '请求过大'); }
    chunks.push(part);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks)); } catch { fault(400, 'JSON 无法读取'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fault(400, '需要 JSON 对象');
  return value;
}
function hit(buckets, key, max, interval) {
  const now = Date.now();
  const old = buckets.get(key);
  if (old && old.until > now) return ++old.hits <= max;
  if (buckets.size >= 8000) {
    for (const [k, b] of buckets) if (b.until <= now) buckets.delete(k);
    if (buckets.size >= 8000 && !old) return false;
  }
  buckets.set(key, { hits: 1, until: now + interval });
  return true;
}
function safeFile(relative) {
  const file = path.resolve(root, relative);
  const canonical = realpathSync(file);
  if (!canonical.startsWith(root + path.sep) || !statSync(canonical).isFile()) fault(404, '文件不存在');
  return canonical;
}
function serve(req, res, relative) {
  let file;
  try { file = safeFile(relative); } catch { return json(res, 404, { error: '文件不存在' }); }
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) return json(res, 404, { error: '文件不存在' });
  const size = statSync(file).size;
  const headers = { 'Content-Type': type, 'Cache-Control': 'private, no-cache', 'Accept-Ranges': 'bytes' };
  let start = 0, end = size - 1, status = 200;
  if (req.headers.range && /^(?:audio|video)\//.test(type)) {
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range && range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(end, Number(range[2])) : end;
    } else if (range?.[2]) start = Math.max(0, size - Number(range[2]));
    else start = size;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return;
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) return res.end();
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

export async function createApp({ origin, dataDir = path.join(homedir(), '.lumen-birthday'), adminPassword, adminUsername = 'admin', unlockAt = DEFAULT_SETTINGS.unlockAt, setLocalAdminPassword = false } = {}) {
  const publicURL = new URL(origin);
  if (!['http:', 'https:'].includes(publicURL.protocol) || publicURL.origin !== origin) throw Error('LUMEN_ORIGIN 必须是 http/https origin（无结尾斜线）');
  const secure = publicURL.protocol === 'https:';
  if (!secure && !['127.0.0.1', 'localhost', '[::1]'].includes(publicURL.hostname)) throw Error('公网必须配置 HTTPS origin');
  if (!idPattern.test(adminUsername) || !isoTime(unlockAt)) throw Error('管理员账号或默认解锁时间格式无效');
  if (typeof DatabaseSync !== 'function') throw Error('此服务需要提供 node:sqlite 的 Node.js 运行时');
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'birthday.sqlite'));
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL, unlockAt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity_content (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, role TEXT NOT NULL, secret TEXT NOT NULL, name TEXT NOT NULL, message TEXT NOT NULL, progress TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, unlocked INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS opening_version (id INTEGER PRIMARY KEY CHECK (id=1), version INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS opening_seen (username TEXT PRIMARY KEY REFERENCES users(username), version INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), expires INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);`);
    db.prepare('INSERT OR IGNORE INTO settings (id,title,subtitle,unlockAt) VALUES (1,?,?,?)').run(DEFAULT_SETTINGS.title, DEFAULT_SETTINGS.subtitle, new Date(unlockAt).toISOString());
    db.prepare('INSERT OR IGNORE INTO activity_content (id,value) VALUES (1,?)').run('{}');
    const firstAdmin = !db.prepare("SELECT 1 FROM users WHERE role='admin'").get();
    if (setLocalAdminPassword && secure) throw Error('本机密码设置命令仅支持 HTTP 回环地址');
    if (firstAdmin || setLocalAdminPassword) {
      const minimum = setLocalAdminPassword ? 8 : 12;
      if (!text(adminPassword, 128) || adminPassword.length < minimum) throw Error(`需设置 LUMEN_ADMIN_PASSWORD（至少 ${minimum} 字符）`);
      const secret = await passwordHash(adminPassword);
      const existing = db.prepare('SELECT role FROM users WHERE username=?').get(adminUsername);
      if (existing && existing.role !== 'admin') throw Error('管理员用户名已被来宾使用');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (existing) {
          db.prepare('UPDATE users SET secret=? WHERE username=?').run(secret, adminUsername);
          db.prepare('DELETE FROM sessions WHERE username=?').run(adminUsername);
        } else {
          db.prepare('INSERT INTO users (username,role,secret,name,message,progress) VALUES (?,?,?,?,?,?)').run(adminUsername, 'admin', secret, '管理员', '', JSON.stringify(empty()));
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    const user = db.prepare('SELECT * FROM users WHERE username=?');
    const settingsRow = db.prepare('SELECT title,subtitle,unlockAt FROM settings WHERE id=1');
    const contentRow = db.prepare('SELECT value FROM activity_content WHERE id=1');
    const readSettings = () => {
      const row = settingsRow.get();
      const defaults = defaultSettings();
      let content = {};
      try { content = normalizeActivityContent(JSON.parse(contentRow.get().value)); }
      catch { content = {}; }
      return { ...(row ?? defaults), content };
    };
    const arcade = createArcadeStore(db, readSettings);
    const wishes = createWishStore(db, arcade);
    db.exec('INSERT OR IGNORE INTO opening_version VALUES (1,0)');
    const openingVersion = db.prepare('SELECT version FROM opening_version WHERE id=1');
    const openingSeen = db.prepare('SELECT version FROM opening_seen WHERE username=?');
    const markOpening = db.prepare(`INSERT INTO opening_seen VALUES (?,?)
      ON CONFLICT(username) DO UPDATE SET version=excluded.version`);
    const getSession = db.prepare('SELECT users.* FROM users JOIN sessions USING(username) WHERE token=? AND expires>?');
    const dummy = await passwordHash(randomBytes(32).toString('hex'));
    const buckets = new Map();
    let checking = 0;
    const cookieKey = secure ? '__Host-lumen' : 'lumen_local';
    function cookie(value, maxAge) { return `${cookieKey}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`; }
    function identity(req) {
      const raw = String(req.headers.cookie ?? '').split(';').find(s => s.trim().startsWith(`${cookieKey}=`))?.trim().slice(cookieKey.length + 1);
      const token = /^[a-f0-9]{64}$/.test(raw ?? '') ? hash(raw) : null;
      return { token, account: token ? getSession.get(token, Date.now()) : null };
    }
    function snapshot(account) {
      const settings = readSettings();
      const serverTime = Date.now();
      const version = openingVersion.get().version;
      const required = account.role === 'guest' && version > (openingSeen.get(account.username)?.version ?? 0);
      const due = serverTime >= Date.parse(settings.unlockAt);
      const unlocked = account.role === 'admin' || (!required && due);
      if (account.role === 'guest' && unlocked && !account.unlocked) db.prepare('UPDATE users SET unlocked=1 WHERE username=?').run(account.username);
      return { role: account.role, profile: { name: account.name, message: account.message }, settings, opening: { version, required, due }, unlocked, serverTime, progress: JSON.parse(account.progress), revision: account.revision };
    }
    function throttle(res) { res.setHeader('Retry-After', '60'); fault(429, '请求过于频繁，请稍后重试'); }
    function guestFields(data) {
      if (!text(data.name, 64) || !data.name.trim() || !text(data.message, 400)) fault(400, '称呼或题赠无效');
      return [data.name.trim(), data.message];
    }
    async function api(req, res, route, ip, account, token) {
      if (!hit(buckets, `api:${ip}`, 600, 60_000)) throttle(res);
      if (req.method !== 'GET' && req.headers.origin !== origin) fault(403, '仅允许同源写入');
      if (route === '/api/login' && req.method === 'POST') {
        if (!hit(buckets, `login-ip:${ip}`, 12, 60_000) || checking >= 3) throttle(res);
        const data = await body(req);
        if (!['guest', 'admin'].includes(data.role) || typeof data.username !== 'string' || !idPattern.test(data.username) || !text(data.password, 128)) fault(400, '凭据格式无效');
        if (!hit(buckets, `login-user:${data.username}`, 8, 60_000) || checking >= 3) throttle(res);
        const found = user.get(data.username);
        const secret = found?.secret ?? dummy;
        checking++;
        let valid;
        try { valid = timingSafeEqual(Buffer.from(await passwordHash(data.password, secret.split(':')[0])), Buffer.from(secret)); }
        finally { checking--; }
        if (!valid || found?.role !== data.role) fault(401, '身份识别未通过');
        const key = randomBytes(32).toString('hex');
        if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(token);
        db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
        db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(key), found.username, Date.now() + 7 * days);
        res.setHeader('Set-Cookie', cookie(key, 7 * 86400));
        return json(res, 200, { ok: true, ...snapshot(found) });
      }
      if (!account) fault(401, '请先验证身份');
      if (route === '/api/logout' && req.method === 'POST') {
        db.prepare('DELETE FROM sessions WHERE token=?').run(token);
        res.setHeader('Set-Cookie', cookie('', 0));
        return json(res, 200, { ok: true });
      }
      if (route === '/api/me' && req.method === 'GET') return json(res, 200, snapshot(account));
      if (route === '/api/opening/complete' && req.method === 'POST') {
        if (account.role !== 'guest') fault(403, '仅来宾可确认开场');
        const { version } = await body(req);
        arcade.transaction(() => {
          const current = openingVersion.get().version;
          if (!Number.isSafeInteger(version) || version !== current || Date.now() < Date.parse(settingsRow.get().unlockAt)) fault(409, '开场时间已更新或尚未到达');
          markOpening.run(account.username, version);
        });
        return json(res, 200, { ok: true, ...snapshot(user.get(account.username)) });
      }
      if (route === '/api/arcade' || route.startsWith('/api/arcade/')) {
        const payload = req.method === 'POST' ? await body(req) : undefined;
        if (!snapshot(account).unlocked) fault(403, '尚未解锁');
        const wish = guestWishPath.exec(route);
        if (wish && ['GET', 'POST'].includes(req.method)) {
          if (account.role !== 'guest') fault(403, '仅来宾可填写自己的心愿');
          const result = req.method === 'GET' ? wishes.get(account.username, wish[1]) : wishes.submit(account.username, wish[1], payload);
          return json(res, 200, { wish: result });
        }
        if (route === '/api/arcade' && req.method === 'GET') return json(res, 200, arcade.state(account.username));
        if (route === '/api/arcade/history' && req.method === 'GET') {
          const page = new URL(req.url, origin).searchParams.get('page') ?? '0';
          if (!/^\d{1,3}$/.test(page)) fault(400, '无效的背包页码。');
          const history = arcade.history(account.username, Number(page));
          return json(res, 200, { ...history, tickets: history.tickets.map(ticket => ({
            ...ticket, wish: ticket.prizeId === 'luck' ? wishes.current(ticket.id) : null,
          })) });
        }
        if (route === '/api/arcade/draw' && req.method === 'POST') return json(res, 200, arcade.draw(account.username, payload));
        if (route === '/api/arcade/claim' && req.method === 'POST') return json(res, 200, arcade.claim(account.username, payload));
        fault(404, '接口不存在');
      }
      if (route === '/api/progress' && req.method === 'POST') {
        if (!snapshot(account).unlocked) fault(403, '尚未解锁');
        const data = await body(req);
        const current = user.get(account.username);
        if (data.revision !== current.revision) fault(409, '进度有变更，请重新加载');
        const old = JSON.parse(current.progress);
        const next = { owned: data.owned, selected: data.selected, blessed: data.blessed };
        if (!Array.isArray(next.owned) || next.owned.length > 5 || new Set(next.owned).size !== next.owned.length || !next.owned.every(id => CARD_IDS.includes(id)) || typeof next.blessed !== 'boolean') fault(400, '收集状态无效');
        if (!old.owned.every((id, i) => next.owned[i] === id) || next.owned.length > old.owned.length + 1) fault(409, '收集顺序无效');
        const isPick = next.owned.length > old.owned.length;
        if (isPick ? old.selected !== null || next.selected !== next.owned.at(-1) : next.selected !== null && next.selected !== old.selected) fault(409, '每包只能抽一张');
        if ((old.blessed && !next.blessed) || (next.blessed && !next.owned.includes('jade-seal'))) fault(400, '加持状态无效');
        arcade.transaction(() => {
          db.prepare('UPDATE users SET progress=?,revision=revision+1 WHERE username=?').run(JSON.stringify(next), account.username);
          if (isPick && next.selected === 'jade-seal') arcade.acquireJade(account.username);
        });
        return json(res, 200, { ok: true, revision: current.revision + 1 });
      }
      if (route === '/api/admin' || route.startsWith('/api/admin/')) {
        if (account.role !== 'admin') fault(403, '需要管理员身份');
        if (route === '/api/admin' && req.method === 'GET') {
          const guests = db.prepare("SELECT username,name,message,progress,revision,unlocked FROM users WHERE role='guest' ORDER BY username").all()
            .map(({ progress, ...row }) => ({ ...row, owned: JSON.parse(progress).owned, arcade: arcade.summary(row.username) }));
          return json(res, 200, { settings: readSettings(), guests, arcade: arcade.rules(), wishCount: wishes.inbox('pending', 0).pendingCount, serverTime: Date.now() });
        }
        if (route === '/api/admin/wishes' && req.method === 'GET') {
          const params = new URL(req.url, origin).searchParams;
          const page = params.get('page') ?? '0';
          if (!/^\d{1,5}$/.test(page)) fault(400, '无效的心愿页码。');
          return json(res, 200, wishes.inbox(params.get('status') ?? 'pending', Number(page)));
        }
        const wish = adminWishPath.exec(route);
        if (wish && req.method === 'GET') return json(res, 200, { history: wishes.history(wish[1]) });
        if (!hit(buckets, `manage:${account.username}`, 45, 60_000)) throttle(res);
        if (wish && req.method === 'POST') return json(res, 200, { wish: wishes.review(wish[1], await body(req)) });
        if (route === '/api/admin/arcade' && req.method === 'PUT') {
          return json(res, 200, { ok: true, arcade: arcade.setRules(await body(req)) });
        }
        const guestArcade = /^\/api\/admin\/guests\/([a-z0-9_-]+)\/arcade$/.exec(route);
        if (guestArcade && req.method === 'PUT') {
          const target = user.get(guestArcade[1]);
          if (target?.role !== 'guest') fault(404, '找不到来宾');
          return json(res, 200, { ok: true, arcade: arcade.setGuest(target.username, await body(req)) });
        }
        if (route === '/api/admin/settings' && req.method === 'PUT') {
          const data = await body(req);
          if (!text(data.title, 60) || !data.title.trim() || !text(data.subtitle, 160) || !isoTime(data.unlockAt)) fault(400, '活动信息或时间无效');
          const unlockAt = new Date(data.unlockAt).toISOString();
          arcade.transaction(() => {
            // 更新文案不会重播，只有实际截止时刻变化才开启新一轮。
            if (Date.parse(settingsRow.get().unlockAt) !== Date.parse(unlockAt)) {
              db.exec('UPDATE opening_version SET version=version+1 WHERE id=1');
            }
            db.prepare('UPDATE settings SET title=?,subtitle=?,unlockAt=? WHERE id=1').run(data.title, data.subtitle, unlockAt);
          });
          return json(res, 200, { ok: true, serverTime: Date.now() });
        }
        if (route === '/api/admin/content' && req.method === 'PUT') {
          const data = await body(req);
          let content;
          try { content = normalizeActivityContent(data.content); }
          catch (error) { fault(400, error.message); }
          db.prepare('UPDATE activity_content SET value=? WHERE id=1').run(JSON.stringify(content));
          return json(res, 200, { ok: true, content });
        }
        if (route === '/api/admin/guests' && req.method === 'POST') {
          const data = await body(req);
          if (typeof data.username !== 'string' || !idPattern.test(data.username)) fault(400, '账号使用 2–32 位小写字母、数字、下划线或连字符');
          const fields = guestFields(data);
          if (user.get(data.username)) fault(409, '该账号已经存在');
          const password = randomBytes(18).toString('base64url');
          const secret = await passwordHash(password);
          const created = db.prepare('INSERT OR IGNORE INTO users (username,role,secret,name,message,progress) VALUES (?,?,?,?,?,?)').run(data.username, 'guest', secret, ...fields, JSON.stringify(empty()));
          if (!created.changes) fault(409, '该账号已经存在');
          return json(res, 201, { ok: true, password });
        }
        const match = /^\/api\/admin\/guests\/([a-z0-9_-]+)(\/reset)?$/.exec(route);
        if (match && (req.method === 'PUT' && !match[2] || req.method === 'POST' && match[2])) {
          const data = await body(req);
          const target = user.get(match[1]);
          if (target?.role !== 'guest') fault(404, '找不到来宾');
          if (match[2]) {
            arcade.transaction(() => {
              db.prepare('UPDATE users SET progress=?,revision=revision+1,unlocked=0 WHERE username=?').run(JSON.stringify(empty()), target.username);
              arcade.reset(target.username);
            });
          } else db.prepare('UPDATE users SET name=?,message=? WHERE username=?').run(...guestFields(data), target.username);
          return json(res, 200, { ok: true });
        }
      }
      fault(404, '接口不存在');
    }
    const server = createServer(async (req, res) => {
      try {
        res.setHeader('X-Lumen-Managed', '1');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:");
        if (secure) res.setHeader('Strict-Transport-Security', 'max-age=86400');
        if (req.headers.host !== publicURL.host) fault(421, '无效访问域名');
        const raw = req.url?.split('?')[0];
        if (!raw?.startsWith('/') || raw.startsWith('//') || raw.length > 2048) fault(400, '路径无效');
        let route;
        try { route = decodeURIComponent(raw); } catch { fault(400, '路径无效'); }
        if (route.includes('\\') || /[\x00-\x1f]/.test(route) || route.split('/').some(p => p.startsWith('.'))) fault(404, '文件不存在');
        if (!['GET', 'HEAD', 'POST', 'PUT'].includes(req.method)) fault(405, '方法不支持');
        const ip = req.socket.remoteAddress ?? 'unknown'; // 不信任任何未经配置的代理头。
        const { account, token } = identity(req);
        if (route.startsWith('/api/')) return await api(req, res, route, ip, account, token);
        if (!['GET', 'HEAD'].includes(req.method)) fault(405, '方法不支持');
        if (['/login', '/gate.html'].includes(route)) return serve(req, res, 'gate.html');
        if (['/gate.css', '/gate.mjs', '/sentience-countdown/js/pattern-waves.js', '/admin.css', '/admin.mjs', '/sentience-countdown/assets/fonts/united_sans_medium.woff2', '/sentience-countdown/assets/fonts/fira_mono.woff2'].includes(route) || route === '/sentience-countdown/assets/audio/granted.wav') return serve(req, res, route.slice(1));
        if (!account) {
          if (route === '/' || route === '/index.html' || route === '/manage') return redirect(res, '/login');
          fault(401, '请先验证身份');
        }
        if (['/manage', '/admin.html', '/admin.mjs', '/activity-content.mjs'].includes(route)) {
          if (account.role !== 'admin') fault(403, '需要管理员身份');
          return serve(req, res, route === '/manage' ? 'admin.html' : route.slice(1));
        }
        const { unlocked } = snapshot(account);
        if (route === '/' || route === '/index.html') {
          return unlocked ? serve(req, res, 'index.html') : redirect(res, '/sentience-countdown/');
        }
        const countdownAsset = /^\/sentience-countdown\/(?:js\/[\w-]+\.js|css\/[\w-]+\.css|assets\/(?:audio|fonts|misc)\/[\w.-]+)$/.test(route);
        if (route.startsWith('/sentience-countdown/')) {
          if (route === '/sentience-countdown/' || route === '/sentience-countdown/index.html') return unlocked ? redirect(res, '/') : serve(req, res, 'sentience-countdown/index.html');
          if (countdownAsset) return serve(req, res, route.slice(1));
          fault(404, '文件不存在');
        }
        if (!unlocked) fault(403, '尚未解锁');
        const relative = route.slice(1);
        if (packFiles.has(relative) || media.has(relative)) return serve(req, res, relative);
        if (/^\/holographic-gallery\/cards\/(?:winter|fortune|birthday|joker|jade-seal)\/assets\/(?:subject|background|text|effects|lineart)\.png$/.test(route)) return serve(req, res, relative);
        if (/^\/smart_pro31\/(?:birthday\.html|arcade\.html|observatory\.css|src\/[\w-]+\.(?:js|mjs|css)|src\/media\/(?:[\w-]+\/)*[\w.-]+)$/.test(route) && !relative.includes('backup')) return serve(req, res, relative);
        if (route === '/src/media/birthday.wav') return serve(req, res, 'smart_pro31/src/media/birthday.wav');
        fault(404, '文件不存在');
      } catch (error) {
        if (res.headersSent) return res.destroy();
        if (!error.status) console.error(error);
        return json(res, error.status || 500, { error: error.status ? error.message : '服务暂时不可用' });
      }
    });
    server.requestTimeout = 15000;
    server.headersTimeout = 10000;
    server.maxHeadersCount = 60;
    server.maxConnections = 150;
    server.on('close', () => db.close());
    return server;
  } catch (error) { db.close(); throw error; }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LUMEN_PORT ?? 4190);
  // 默认只监听回环；容器内由反向代理访问时才显式放开。
  const host = process.env.LUMEN_HOST ?? '127.0.0.1';
  const origin = process.env.LUMEN_ORIGIN ?? `http://127.0.0.1:${port}`;
  if (host !== '127.0.0.1' && !['0.0.0.0', '::'].includes(host)) throw Error('LUMEN_HOST 只能是回环、0.0.0.0 或 ::');
  if (host !== '127.0.0.1' && !origin.startsWith('https://')) throw Error('非回环监听必须配置 HTTPS LUMEN_ORIGIN');
  const setLocalAdminPassword = process.argv[2] === '--set-local-admin-password';
  const server = await createApp({ origin, dataDir: process.env.LUMEN_DATA_DIR, adminPassword: process.env.LUMEN_ADMIN_PASSWORD, adminUsername: process.env.LUMEN_ADMIN_USERNAME, unlockAt: process.env.LUMEN_UNLOCK_AT, setLocalAdminPassword });
  if (setLocalAdminPassword) {
    await new Promise(resolve => server.close(() => resolve()));
    console.log('本机管理员密码已设置');
  } else {
    server.listen(port, host, () => console.log(`Lumen listening on ${host}:${port}; origin ${origin}`));
  }
}
