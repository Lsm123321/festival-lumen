import assert from 'node:assert/strict';
import test from 'node:test';
import { createArcadeApi, makeDrawRequestId } from '../src/arcade-api.mjs';
import { getPrizePool } from '../src/prizes.js';

const pageURL = 'https://example.test/smart_pro31/arcade.html';
const pool = getPrizePool().map(({ id, title, content, icon }, i) => ({ id, title, content, icon, bps: i ? 2500 : 0 }));
const ticket = { id: 'ticket-one', number: 1, prizeId: pool[0].id, title: '出票时的名称', content: '出票时的说明', tail: '出票时的尾注', createdAt: 1000 };
const state = { total: 1, used: 1, remaining: 0, epoch: 3, jade: 'pending', blessed: true, pool, content: {}, pending: ticket };
const marked = { 'X-Lumen-Managed': '1' };
const json = data => Response.json(data, { headers: marked });

test('正式票务保留 0% 奖项，传递幂等键、预期版本和票券 ID', async () => {
  const calls = [];
  const responses = [state, { ...state, ticket }, { ...state, pending: null }, { tickets: [{ ...ticket, wish: null }], hasMore: true }];
  const api = createArcadeApi({ pageURL, fetcher: async (path, options) => { calls.push([path, options]); return json(responses.shift()); } });
  assert.deepEqual(await api.state(), state);
  assert.equal(api.preview, false);
  const requestId = makeDrawRequestId();
  assert.match(requestId, /^[a-zA-Z0-9_-]{16,80}$/);
  assert.deepEqual((await api.draw(3, requestId)).ticket, ticket);
  assert.equal((await api.claim(3, ticket.id)).pending, null);
  assert.deepEqual(await api.history(0), { tickets: [{ ...ticket, wish: null }], hasMore: true });
  assert.deepEqual(calls.map(([path, options]) => [path, options.method, options.body && JSON.parse(options.body)]), [
    ['/api/arcade', undefined, undefined],
    ['/api/arcade/draw', 'POST', { epoch: 3, requestId }],
    ['/api/arcade/claim', 'POST', { epoch: 3, id: ticket.id }],
    ['/api/arcade/history?page=0', undefined, undefined],
  ]);
});

test('仅无服务标记的 404 或 file: 可进入演示', async () => {
  const calls = [];
  const api = createArcadeApi({ pageURL, fetcher: async (path, options) => {
    calls.push([path, options.method]);
    return new Response(null, { status: path === pageURL ? 200 : 404 });
  } });
  assert.equal((await api.state()).pool.length, 5);
  assert.equal(api.preview, true);
  assert.deepEqual(calls, [['/api/arcade', undefined], [pageURL, 'HEAD']]);
  const { ticket: demo } = await api.draw(0, 'demo-ticket');
  assert.equal((await api.state()).pending.id, demo.id);
  assert.equal((await api.claim(0, demo.id)).pending, null);
  assert.deepEqual((await api.history(0)).tickets, [demo]);
  assert.equal(calls.length, 2);
  const local = createArcadeApi({ protocol: 'file:', fetcher: async () => assert.fail('file preview fetched an API') });
  await local.state();
  assert.equal(local.preview, true);
});

test('任何正式标记、服务异常、重定向或异常响应都不回退至演示', async () => {
  const cases = [
    { managed: true, fetcher: async () => new Response(null, { status: 404 }) },
    { fetcher: async () => new Response(null, { status: 404, headers: marked }) },
    { fetcher: async path => new Response(null, path === pageURL ? { headers: marked } : { status: 404 }) },
    { fetcher: async path => new Response(null, { status: path === pageURL ? 500 : 404 }) },
    { fetcher: async () => Object.defineProperty(new Response(null, { status: 404 }), 'redirected', { value: true }) },
    ...[401, 403, 429, 500, 503].map(status => ({ fetcher: async () => new Response(null, { status }) })),
    { fetcher: async () => new Response('<html>fallback</html>') },
    { fetcher: async () => { throw new TypeError('network disconnected'); } },
  ];
  for (const options of cases) {
    const api = createArcadeApi({ pageURL, ...options });
    await assert.rejects(api.state());
    assert.equal(api.preview, false);
  }
});

test('409 可识别并重新读取待领票，已确认正式模式不会被后续 404 覆盖', async () => {
  const responses = [json({ ...state, remaining: 1, pending: null }), new Response(null, { status: 409 }), json(state), new Response(null, { status: 404 })];
  const api = createArcadeApi({ pageURL, fetcher: async () => responses.shift() });
  await api.state();
  await assert.rejects(api.draw(3, makeDrawRequestId()), { status: 409 });
  assert.deepEqual((await api.state()).pending, ticket);
  await assert.rejects(api.state(), { status: 404 });
  assert.equal(api.preview, false);
});

const wishTicket = { ...ticket, prizeId: 'luck', id: 'jackpot/one' };
const unsubmitted = { ticketId: wishTicket.id, version: 0, status: 'unsubmitted', text: '', reason: '', submittedAt: null, reviewedAt: null };
const pending = { ...unsubmitted, version: 1, status: 'pending', text: '想一起吃蛋糕', submittedAt: 2000 };
const rejected = { ...pending, version: 2, status: 'rejected', reason: '<请补充日期>', reviewedAt: 3000 };

test('许愿接口按票根寻址，原样传递版本、幂等键和愿望', async () => {
  const calls = [];
  const responses = [unsubmitted, pending];
  const api = createArcadeApi({ managed: true, fetcher: async (path, options) => {
    calls.push([path, options.method, options.body && JSON.parse(options.body)]);
    return json({ wish: responses.shift() });
  } });
  const body = { epoch: 3, version: 0, requestId: 'wish-request-0001', text: pending.text };
  assert.deepEqual(await api.getWish(wishTicket.id), { wish: unsubmitted });
  assert.deepEqual(await api.submitWish(wishTicket.id, body), { wish: pending });
  assert.deepEqual(calls, [
    ['/api/arcade/wishes/jackpot%2Fone', undefined, undefined],
    ['/api/arcade/wishes/jackpot%2Fone', 'POST', body],
  ]);
});

test('许愿内容为空白或超过 500 个 Unicode 字符时不会发请求', async () => {
  const calls = [];
  const api = createArcadeApi({ managed: true, fetcher: async (path, options) => {
    calls.push(path);
    return json({ wish: path.endsWith('/wishes/jackpot%2Fone') ? pending : unsubmitted });
  } });
  for (const text of ['  \n  ', '心愿'.repeat(251), '🙂'.repeat(501)]) {
    const result = api.submitWish(wishTicket.id, { epoch: 3, version: 0, requestId: 'wish-request-0001', text });
    await assert.rejects(result, /许愿内容/);
  }
  assert.deepEqual(calls, []);
});

test('许愿版本冲突可识别，并能重新获取该票的最新驳回记录', async () => {
  const responses = [new Response(null, { status: 409 }), json({ wish: rejected })];
  const api = createArcadeApi({ managed: true, fetcher: async () => responses.shift() });
  await assert.rejects(api.submitWish(wishTicket.id, { epoch: 3, version: 0, requestId: 'wish-request-0001', text: pending.text }), { status: 409 });
  assert.deepEqual(await api.getWish(wishTicket.id), { wish: rejected });
});

test('许愿和背包接口拒绝串票、未知状态或无效版本的投影', async () => {
  for (const wish of [{ ...pending, ticketId: 'other' }, { ...pending, status: 'other' }, { ...unsubmitted, version: 1 }]) {
    const api = createArcadeApi({ managed: true, fetcher: async path => json(path.includes('/history')
      ? { tickets: [{ ...wishTicket, wish }], hasMore: false } : { wish }) });
    await assert.rejects(api.getWish(wishTicket.id), /数据不完整/);
    await assert.rejects(api.history(0), /数据不完整/);
  }
  const invalidNonJackpotProjection = createArcadeApi({ managed: true, fetcher: async () => json({
    tickets: [{ ...ticket, wish: unsubmitted }], hasMore: false,
  }) });
  await assert.rejects(invalidNonJackpotProjection.history(0), /数据不完整/);
  const tickets = [{ ...wishTicket, wish: rejected }, { ...ticket, wish: null }];
  const api = createArcadeApi({ managed: true, fetcher: async () => json({ tickets, hasMore: false }) });
  assert.deepEqual(await api.history(0), { tickets, hasMore: false });
});

test('静态预览不发送许愿请求', async () => {
  const api = createArcadeApi({ protocol: 'file:', fetcher: async () => assert.fail('预览不应访问网络') });
  await assert.rejects(api.getWish(wishTicket.id), /预览/);
  await assert.rejects(api.submitWish(wishTicket.id, { epoch: 3, version: 0, requestId: 'wish-request-0001', text: '不提交' }), /预览/);
});
