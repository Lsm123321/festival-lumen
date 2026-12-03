import { drawPrize, getPrizePool } from './prizes.js';

const API = '/api/arcade';
const localPool = getPrizePool();
const localWeight = localPool.reduce((sum, prize) => sum + prize.weight, 0);
const isText = value => typeof value === 'string';
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;

function isTicket(row) {
  return row && typeof row.id === 'string' && row.id && nonnegative(row.number) && row.number > 0 &&
    [row.prizeId, row.title, row.content, row.tail].every(isText) && nonnegative(row.createdAt);
}

const wishStatuses = new Set(['unsubmitted', 'pending', 'approved', 'rejected']);
const nullable = (value, check) => value === null || check(value);

function isWish(wish, ticketId) {
  return wish && wish.ticketId === ticketId && wishStatuses.has(wish.status) && nonnegative(wish.version) &&
    (wish.version === 0) === (wish.status === 'unsubmitted') && isText(wish.text) && isText(wish.reason) &&
    nullable(wish.submittedAt, nonnegative) && nullable(wish.reviewedAt, nonnegative) &&
    (wish.status === 'unsubmitted' ? !wish.text && !wish.reason && wish.submittedAt === null && wish.reviewedAt === null
      : wish.version > 0 && wish.text.trim().length > 0 && wish.submittedAt !== null &&
        (wish.status === 'rejected' ? Boolean(wish.reason.trim()) && wish.reviewedAt !== null
          : wish.status === 'approved' ? !wish.reason && wish.reviewedAt !== null
            : !wish.reason && wish.reviewedAt === null));
}

function validState(data) {
  const pool = data?.pool;
  return data && [data.total, data.remaining, data.used, data.epoch].every(nonnegative) &&
    ['none', 'pending', 'fulfilled'].includes(data.jade) && typeof data.blessed === 'boolean' &&
    data.content && typeof data.content === 'object' && !Array.isArray(data.content) &&
    (data.pending === null || isTicket(data.pending)) && Array.isArray(pool) && pool.length === localPool.length &&
    new Set(pool.map(prize => prize?.id)).size === pool.length && pool.every(prize =>
      prize && [prize.id, prize.title, prize.content, prize.icon].every(isText) && nonnegative(prize.bps) && prize.bps <= 10_000);
}

export function makeDrawRequestId() {
  // randomUUID 只在安全上下文可用，局域网 HTTP 也需要稳定的幂等键。
  return globalThis.crypto.randomUUID?.() ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}

export function createArcadeApi({ fetcher = fetch, protocol, pageURL, managed = false, isBlessed = () => false, signal } = {}) {
  let preview = protocol === 'file:' && !managed;
  let confirmed = managed;
  let localPending = null;
  const localTickets = [];
  const pool = localPool.map(prize => ({ ...prize, bps: Math.round(10_000 * prize.weight / localWeight) }));
  const demoState = () => ({ total: 0, used: localTickets.length, remaining: 0, epoch: 0, jade: 'none', blessed: isBlessed(), pool, content: {}, pending: localPending });
  const invalid = () => new Error('机台返回的数据不完整，请刷新重试。');

  async function request(path, body, canPreview = false) {
    const timeout = AbortSignal.timeout(8000);
    const response = await fetcher(path, {
      mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (response.headers.get('X-Lumen-Managed')?.trim() === '1') confirmed = true;
    // 仅首次探测得到无正式标识的 404 才进入预览。已确认的正式机台始终保留账号模式。
    if (canPreview && !confirmed && !response.redirected && response.status === 404) {
      // 脚本读不到导航响应头。探测页面本身，避免代理生成的 API 404 将正式机台误切到预览。
      if (pageURL) {
        const page = await fetcher(pageURL, {
          method: 'HEAD', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
          redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (page.headers.get('X-Lumen-Managed')?.trim() === '1') confirmed = true;
        if (!page.ok || page.redirected || confirmed) throw new Error('无法确认静态预览。');
      }
      preview = true;
      return demoState();
    }
    if (!response.ok) {
      const auth = response.status === 401 || response.status === 403;
      throw Object.assign(new Error(auth ? '无法验证来宾身份，请检查登录后重试。' : `票务服务暂时未能完成请求（HTTP ${response.status}），请重试。`), { status: response.status });
    }
    confirmed = true;
    return response.json();
  }

  async function stateRequest(path, body, canPreview) {
    const data = await request(path, body, canPreview);
    if (!validState(data) || (path === `${API}/draw` && !isTicket(data.ticket))) throw invalid();
    return data;
  }

  async function wishRequest(ticketId, body) {
    if (preview) throw new Error('静态预览不支持许愿。');
    const result = await request(`${API}/wishes/${encodeURIComponent(ticketId)}`, body);
    if (!isWish(result?.wish, ticketId)) throw invalid();
    return result;
  }

  return {
    get preview() { return preview; },
    getWish(ticketId) { return wishRequest(ticketId); },
    async submitWish(ticketId, body) {
      if (preview) throw new Error('静态预览不支持许愿。');
      if (!Number.isSafeInteger(body?.version) || body.version < 0 || !Number.isSafeInteger(body?.epoch) || body.epoch < 0 ||
          typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(body.requestId) ||
          typeof body.text !== 'string' || !body.text.trim() || Array.from(body.text.trim()).length > 500) {
        throw new Error('许愿内容须为 1 至 500 个字。');
      }
      return wishRequest(ticketId, body);
    },
    state() { return preview ? Promise.resolve(demoState()) : stateRequest(API, undefined, true); },
    async draw(epoch, requestId) {
      if (!preview) return stateRequest(`${API}/draw`, { epoch, requestId });
      const { id: prizeId, title, content } = drawPrize(localPool);
      localPending = {
        id: requestId, number: localTickets.length + 1, prizeId, title, content,
        tail: isBlessed() ? '御印加持 · 愿你每一步都遇见好运' : '生日特别发行', createdAt: Date.now(),
      };
      localTickets.unshift(localPending);
      return { ...demoState(), ticket: localPending };
    },
    async claim(epoch, id) {
      if (!preview) return stateRequest(`${API}/claim`, { epoch, id });
      if (localPending?.id === id) localPending = null;
      return demoState();
    },
    async history(page) {
      if (preview) {
        const size = 25;
        return { tickets: localTickets.slice(page * size, (page + 1) * size), hasMore: localTickets.length > (page + 1) * size };
      }
      const data = await request(`${API}/history?page=${page}`);
      const validWishProjection = row => row.wish == null || (row.prizeId === 'luck' && isWish(row.wish, row.id));
      if (!Array.isArray(data?.tickets) || !data.tickets.every(row => isTicket(row) && validWishProjection(row)) || typeof data.hasMore !== 'boolean') throw invalid();
      return data;
    },
  };
}
