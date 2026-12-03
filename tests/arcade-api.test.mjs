import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer as createProbe } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.mjs';

async function reservePort() {
  const probe = createProbe().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  return port;
}

test('账号抽奖、保底、幂等、背包和全游玩状态重置', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lumen-arcade-api-'));
  const port = await reservePort();
  const origin = `http://127.0.0.1:${port}`;
  const password = 'temporary-arcade-admin-password';
  const unlockAt = new Date(Date.now() - 60_000).toISOString();
  let server;

  async function start() {
    server = await createApp({ origin, dataDir, adminPassword: password, unlockAt });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  }

  async function stop() {
    if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }

  async function call(route, { method = 'GET', cookie, data, status = 200 } = {}) {
    const response = await fetch(`${origin}${route}`, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data === undefined ? {} : { Origin: origin, 'Content-Type': 'application/json' }),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${method} ${route}: ${JSON.stringify(body)}`);
    return { body, response };
  }

  async function login(role, username, pass) {
    const { response } = await call('/api/login', { method: 'POST', data: { role, username, password: pass } });
    return response.headers.get('set-cookie').split(';')[0];
  }

  async function createGuest(admin, username) {
    const { body } = await call('/api/admin/guests', {
      cookie: admin, method: 'POST', status: 201, data: { username, name: username, message: '' },
    });
    return login('guest', username, body.password);
  }

  async function acquireJade(cookie) {
    await call('/api/progress', {
      cookie, method: 'POST', data: { revision: 0, owned: ['jade-seal'], selected: 'jade-seal', blessed: false },
    });
  }

  async function draw(cookie, state, requestId = randomUUID(), status = 200) {
    return (await call('/api/arcade/draw', {
      cookie, method: 'POST', status, data: { epoch: state.epoch, requestId },
    })).body;
  }

  try {
    await start();
    const admin = await login('admin', 'admin', password);
    const presetGuest = await createGuest(admin, 'presetguest');
    const jadeGuest = await createGuest(admin, 'jadeguest');
    const raceGuest = await createGuest(admin, 'raceguest');

    const initial = (await call('/api/admin', { cookie: admin })).body;
    assert.deepEqual(initial.arcade.prizes.map(prize => prize.id), ['tea', 'jukebox', 'cake', 'weekend', 'luck']);
    assert.equal(initial.guests.find(guest => guest.username === 'presetguest').arcade.total, 0);
    await call('/api/admin/arcade', { cookie: admin, method: 'PUT', data: {
      pity: 3,
      prizes: initial.arcade.prizes.map(prize => ({
        ...prize, title: prize.id === 'jukebox' ? '自定义乐曲奖' : prize.title,
        content: prize.id === 'jukebox' ? '管理员修改的票面说明' : prize.content,
        bps: prize.id === 'tea' ? 10_000 : 0,
      })),
    } });
    await call('/api/admin/arcade', { cookie: admin, method: 'PUT', status: 400, data: {
      pity: 100, prizes: initial.arcade.prizes.map(prize => ({ ...prize, bps: 1 })),
    } });
    await call('/api/admin/arcade', { cookie: presetGuest, method: 'PUT', status: 403, data: initial.arcade });

    const presets = ['jukebox', 'tea', 'tea'];
    await call('/api/admin/guests/presetguest/arcade', {
      cookie: admin, method: 'PUT', data: { total: 4, presets },
    });
    await acquireJade(presetGuest);
    let state = (await call('/api/arcade', { cookie: presetGuest })).body;
    assert.equal(state.remaining, 4);
    assert.equal(state.jade, 'pending');

    const firstRequest = randomUUID();
    const first = await draw(presetGuest, state, firstRequest);
    assert.equal(first.ticket.number, 1);
    assert.equal(first.ticket.prizeId, 'jukebox');
    assert.equal(first.ticket.title, '自定义乐曲奖');
    assert.equal(first.ticket.content, '管理员修改的票面说明');
    assert.equal(first.remaining, 3);
    assert.equal(first.jade, 'pending');
    const retried = await draw(presetGuest, state, firstRequest);
    assert.equal(retried.ticket.id, first.ticket.id);
    assert.equal(retried.remaining, 3);
    const historyBeforeClaim = (await call('/api/arcade/history?page=0', { cookie: presetGuest })).body;
    assert.equal(historyBeforeClaim.tickets[0].title, '自定义乐曲奖');
    await call('/api/arcade/claim', { cookie: presetGuest, method: 'POST', data: { epoch: state.epoch, id: first.ticket.id } });

    state = (await call('/api/arcade', { cookie: presetGuest })).body;
    const second = await draw(presetGuest, state);
    assert.equal(second.ticket.prizeId, 'tea');
    await call('/api/arcade/claim', { cookie: presetGuest, method: 'POST', data: { epoch: state.epoch, id: second.ticket.id } });

    state = (await call('/api/arcade', { cookie: presetGuest })).body;
    const third = await draw(presetGuest, state);
    assert.equal(third.ticket.prizeId, 'luck', 'the configured third-draw pity overrides the preset and 0% base weight');
    assert.equal(third.jade, 'fulfilled');
    await call('/api/arcade/claim', { cookie: presetGuest, method: 'POST', data: { epoch: state.epoch, id: third.ticket.id } });
    state = (await call('/api/arcade', { cookie: presetGuest })).body;
    const fourth = await draw(presetGuest, state);
    assert.equal(fourth.ticket.prizeId, 'tea');
    assert.equal(fourth.remaining, 0);
    await call('/api/arcade/draw', { cookie: presetGuest, method: 'POST', status: 409, data: { epoch: state.epoch, requestId: randomUUID() } });

    await call('/api/admin/guests/jadeguest/arcade', { cookie: admin, method: 'PUT', data: { total: 2, presets: ['tea', 'tea'] } });
    await acquireJade(jadeGuest);
    state = (await call('/api/arcade', { cookie: jadeGuest })).body;
    const beforeFinal = await draw(jadeGuest, state);
    assert.equal(beforeFinal.ticket.prizeId, 'tea');
    await call('/api/arcade/claim', { cookie: jadeGuest, method: 'POST', data: { epoch: state.epoch, id: beforeFinal.ticket.id } });
    state = (await call('/api/arcade', { cookie: jadeGuest })).body;
    const guaranteed = await draw(jadeGuest, state);
    assert.equal(guaranteed.ticket.number, 2);
    assert.equal(guaranteed.ticket.prizeId, 'luck', '御印 guarantees the final remaining draw');
    assert.equal(guaranteed.jade, 'fulfilled');
    await call('/api/arcade/claim', { cookie: jadeGuest, method: 'POST', data: { epoch: state.epoch, id: guaranteed.ticket.id } });

    await call('/api/admin/guests/raceguest/arcade', { cookie: admin, method: 'PUT', data: { total: 1, presets: [] } });
    state = (await call('/api/arcade', { cookie: raceGuest })).body;
    const [left, right] = await Promise.all([
      draw(raceGuest, state, randomUUID()).then(body => ({ ok: true, body }), error => ({ ok: false, error })),
      draw(raceGuest, state, randomUUID()).then(body => ({ ok: true, body }), error => ({ ok: false, error })),
    ]);
    assert.equal([left, right].filter(result => result.ok).length, 1);
    assert.equal([left, right].filter(result => !result.ok).length, 1);
    assert.equal((await call('/api/arcade/history?page=0', { cookie: raceGuest })).body.tickets.length, 1);

    const oldEpoch = state.epoch;
    await call('/api/admin/guests/raceguest/reset', { cookie: admin, method: 'POST', data: {} });
    const reset = (await call('/api/arcade', { cookie: raceGuest })).body;
    assert.equal(reset.total, 1, 'admin reset retains the configured quota');
    assert.equal(reset.remaining, 1);
    assert.equal(reset.used, 0);
    assert.equal(reset.jade, 'none');
    assert.ok(reset.epoch > oldEpoch);
    assert.equal((await call('/api/arcade/history?page=0', { cookie: raceGuest })).body.tickets.length, 0);
    await call('/api/arcade/draw', { cookie: raceGuest, method: 'POST', status: 409, data: { epoch: oldEpoch, requestId: randomUUID() } });
    const afterResetAdmin = (await call('/api/admin', { cookie: admin })).body.guests.find(guest => guest.username === 'raceguest');
    assert.deepEqual(afterResetAdmin.owned, []);
    assert.equal(afterResetAdmin.arcade.remaining, 1);

    // 重启后仍能找到原来的待收票；重复请求继续返回同一张票。
    await stop();
    await start();
    const recovered = (await call('/api/arcade', { cookie: presetGuest })).body;
    assert.equal(recovered.pending.id, fourth.ticket.id);
    assert.equal(recovered.remaining, 0);
    assert.equal((await draw(presetGuest, recovered, firstRequest)).ticket.id, first.ticket.id);
    assert.deepEqual((await call('/api/arcade/history', { cookie: raceGuest })).body.tickets, []);

    const pityGuest = await createGuest(admin, 'pityguest');
    await call('/api/admin/arcade', { cookie: admin, method: 'PUT', data: {
      pity: 100,
      prizes: initial.arcade.prizes.map(prize => ({ ...prize, bps: prize.id === 'tea' ? 10_000 : 0 })),
    } });
    await call('/api/admin/guests/pityguest/arcade', { cookie: admin, method: 'PUT', data: { total: 101, presets: [] } });
    state = (await call('/api/arcade', { cookie: pityGuest })).body;
    for (let number = 1; number <= 101; number++) {
      const result = await draw(pityGuest, state);
      assert.equal(result.ticket.number, number);
      assert.equal(result.ticket.prizeId, number === 100 ? 'luck' : 'tea');
      state = (await call('/api/arcade/claim', { cookie: pityGuest, method: 'POST', data: { epoch: state.epoch, id: result.ticket.id } })).body;
    }
    assert.equal(state.remaining, 0);
    const page = (await call('/api/arcade/history?page=1', { cookie: pityGuest })).body;
    assert.equal(page.tickets[0].number, 76);
    assert.equal(page.hasMore, true);
  } finally {
    await stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('开场版本只在截止时刻变更后重播，并保护新版本完成状态', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lumen-opening-api-'));
  const port = await reservePort(), origin = `http://127.0.0.1:${port}`, password = 'temporary-opening-admin-password';
  let server;
  async function start() { server = await createApp({ origin, dataDir, adminPassword: password, unlockAt: new Date(Date.now() - 60_000).toISOString() }); server.listen(port, '127.0.0.1'); await once(server, 'listening'); }
  async function stop() { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
  async function call(route, { cookie, method = 'GET', data, status = 200 } = {}) {
    const response = await fetch(origin + route, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data === undefined ? {} : { Origin: origin, 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${route}: ${JSON.stringify(value)}`); return value;
  }
  try {
    await start();
    const adminLogin = await fetch(origin + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'admin', username: 'admin', password }) });
    const admin = adminLogin.headers.get('set-cookie').split(';')[0];
    const created = await call('/api/admin/guests', { cookie: admin, method: 'POST', status: 201, data: { username: 'openingguest', name: '开场测试', message: '' } });
    const guestLogin = await fetch(origin + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'guest', username: 'openingguest', password: created.password }) });
    const guest = guestLogin.headers.get('set-cookie').split(';')[0];
    let me = await call('/api/me', { cookie: guest });
    assert.equal(me.opening.required, false); assert.equal(me.unlocked, true);
    await call('/api/progress', { cookie: guest, method: 'POST', data: { revision: 0, owned: ['fortune'], selected: 'fortune', blessed: false } });
    const arcadeBefore = await call('/api/arcade', { cookie: guest });
    await call('/api/admin/settings', { cookie: admin, method: 'PUT', data: { title: '仅标题更改', subtitle: '同一活动', unlockAt: me.settings.unlockAt } });
    assert.equal((await call('/api/me', { cookie: guest })).opening.required, false);
    const nextTime = new Date(Date.now() + 200).toISOString();
    await call('/api/admin/settings', { cookie: admin, method: 'PUT', data: { title: '新的开场', subtitle: '', unlockAt: nextTime } });
    me = await call('/api/me', { cookie: guest });
    assert.equal(me.opening.version, 1); assert.equal(me.opening.required, true); assert.equal(me.opening.due, false); assert.equal(me.unlocked, false);
    await call('/api/opening/complete', { cookie: guest, method: 'POST', status: 409, data: { version: 1 } });
    await new Promise(resolve => setTimeout(resolve, 250));
    me = await call('/api/me', { cookie: guest });
    assert.equal(me.opening.due, true); assert.equal(me.unlocked, false);
    await call('/api/opening/complete', { cookie: guest, method: 'POST', status: 409, data: { version: 0 } });
    await call('/api/opening/complete', { cookie: guest, method: 'POST', data: { version: 1 } });
    assert.equal((await call('/api/me', { cookie: guest })).unlocked, true);
    const after = await call('/api/arcade', { cookie: guest });
    assert.equal(after.total, arcadeBefore.total); assert.equal(after.used, arcadeBefore.used);
    assert.deepEqual((await call('/api/arcade/history?page=0', { cookie: guest })).tickets, []);
    await call('/api/admin/settings', { cookie: admin, method: 'PUT', data: { title: '过去截止', subtitle: '', unlockAt: new Date(Date.now() - 1000).toISOString() } });
    me = await call('/api/me', { cookie: guest });
    assert.equal(me.opening.version, 2); assert.equal(me.opening.required, true); assert.equal(me.opening.due, true); assert.equal(me.unlocked, false);
    await call('/api/opening/complete', { cookie: guest, method: 'POST', data: { version: 2 } });
    assert.equal((await call('/api/me', { cookie: guest })).unlocked, true);
  } finally { await stop(); await rm(dataDir, { recursive: true, force: true }); }
});

test('梦想成真票归属、驳回重填、幂等审核和重置', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'lumen-wish-api-'));
  const port = await reservePort(), origin = `http://127.0.0.1:${port}`, password = 'temporary-wish-admin-password';
  let server;
  async function start() { server = await createApp({ origin, dataDir, adminPassword: password, unlockAt: new Date(Date.now() - 60_000).toISOString() }); server.listen(port, '127.0.0.1'); await once(server, 'listening'); }
  async function stop() { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
  async function call(route, { cookie, method = 'GET', data, status = 200 } = {}) {
    const response = await fetch(origin + route, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(data === undefined ? {} : { Origin: origin, 'Content-Type': 'application/json' }) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
    assert.equal(response.status, status, `${route}: ${JSON.stringify(value)}`); return value;
  }
  async function login(role, username, pass) {
    const response = await fetch(origin + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ role, username, password: pass }) });
    assert.equal(response.status, 200); return response.headers.get('set-cookie').split(';')[0];
  }
  try {
    await start();
    const admin = await login('admin', 'admin', password);
    const created = await call('/api/admin/guests', { cookie: admin, method: 'POST', status: 201, data: { username: 'wishguest', name: '许愿来宾', message: '' } });
    const guest = await login('guest', 'wishguest', created.password);
    const rules = (await call('/api/admin', { cookie: admin })).arcade;
    await call('/api/admin/arcade', { cookie: admin, method: 'PUT', data: { pity: 1, prizes: rules.prizes.map(prize => ({ ...prize, bps: prize.id === 'luck' ? 10_000 : 0 })) } });
    await call('/api/admin/guests/wishguest/arcade', { cookie: admin, method: 'PUT', data: { total: 2, presets: [] } });
    let state = await call('/api/arcade', { cookie: guest });
    const drawn = await call('/api/arcade/draw', { cookie: guest, method: 'POST', data: { epoch: state.epoch, requestId: randomUUID() } });
    const id = drawn.ticket.id, url = `/api/arcade/wishes/${id}`;
    assert.equal(drawn.ticket.prizeId, 'luck');
    assert.equal((await call(url, { cookie: guest })).wish.status, 'unsubmitted');
    await call(`/api/arcade/wishes/${id}`, { cookie: guest, method: 'POST', data: { epoch: state.epoch, version: 0, requestId: randomUUID(), text: '去看一次海边的日出\n' } }).then(result => assert.match(result.wish.text, /日出$/));
    const first = await call(url, { cookie: guest });
    assert.equal(first.wish.version, 1); assert.equal(first.wish.status, 'pending');
    const inbox = await call('/api/admin/wishes?status=pending', { cookie: admin });
    assert.equal(inbox.pendingCount, 1); assert.equal(inbox.wishes[0].ticketId, id);
    await call(`/api/admin/wishes/${id}`, { cookie: guest, method: 'POST', status: 403, data: { version: 1, requestId: randomUUID(), decision: 'approved' } });
    const rejectId = randomUUID(), rejection = { version: 1, requestId: rejectId, decision: 'rejected', reason: '请说明日期和预算。' };
    const reviewUrl = `/api/admin/wishes/${id}`;
    const rejected = await call(reviewUrl, { cookie: admin, method: 'POST', data: rejection });
    assert.equal(rejected.wish.status, 'rejected');
    assert.deepEqual(await call(reviewUrl, { cookie: admin, method: 'POST', data: rejection }), rejected);
    const updated = { epoch: state.epoch, version: 1, requestId: randomUUID(), text: '下个月去海边看日出。' };
    const resubmitted = await call(url, { cookie: guest, method: 'POST', data: updated });
    assert.equal(resubmitted.wish.version, 2);
    assert.deepEqual(await call(url, { cookie: guest, method: 'POST', data: updated }), resubmitted);
    await call(reviewUrl, { cookie: admin, method: 'POST', status: 409, data: { version: 1, requestId: randomUUID(), decision: 'approved' } });
    await call(reviewUrl, { cookie: admin, method: 'POST', data: { version: 2, requestId: randomUUID(), decision: 'approved' } });
    assert.equal((await call(url, { cookie: guest })).wish.status, 'approved');
    assert.deepEqual((await call(reviewUrl, { cookie: admin })).history.map(entry => entry.status), ['approved', 'rejected']);
    assert.equal((await call('/api/arcade/history', { cookie: guest })).tickets[0].wish.status, 'approved');
    await call('/api/admin/guests/wishguest/reset', { cookie: admin, method: 'POST', data: {} });
    await call(url, { cookie: guest, status: 404 });
    assert.equal((await call('/api/admin/wishes?status=all', { cookie: admin })).wishes.length, 0);
  } finally { await stop(); await rm(dataDir, { recursive: true, force: true }); }
});
