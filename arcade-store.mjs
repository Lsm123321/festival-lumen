import { randomInt, randomUUID } from 'node:crypto';
import { PRIZES } from './smart_pro31/src/prizes.js';

const defaults = PRIZES.filter(prize => prize.enabled);
const prizeIds = new Set(defaults.map(prize => prize.id));
const jackpot = 'luck';
const oddsTotal = 10_000;
const historyPageSize = 25;
const defaultRules = {
  pity: 0,
  prizes: defaults.map(({ id, title, content }) => ({ id, title, content, bps: id === jackpot ? 244 : 2439 })),
};
const emptyGuest = { total: 0, presets: '[]', epoch: 0, jade: 0 };
const integerBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function prizeText(value, fallback, max, label) {
  if (typeof value !== 'string' || Array.from(value.trim()).length > max || /[\x00-\x1f\x7f]/.test(value)) {
    fail(400, `${label}最多 ${max} 字，且只能填一行。`);
  }
  return value.trim() || fallback;
}

function validateRules(value) {
  if (!integerBetween(value.pity, 0, 10_000)) fail(400, '保底抽数必须为 0 至 10000 的整数。');
  if (!Array.isArray(value.prizes) || value.prizes.length !== defaults.length) fail(400, '请配置全部五种奖品。');
  const entries = new Map(value.prizes.map(entry => [entry?.id, entry]));
  const prizes = defaults.map(prize => {
    const entry = entries.get(prize.id);
    if (!integerBetween(entry?.bps, 0, oddsTotal)) fail(400, '概率必须为 0% 至 100%，最多两位小数。');
    return {
      id: prize.id,
      title: prizeText(entry.title, prize.title, 48, '奖品名称'),
      content: prizeText(entry.content, prize.content, 160, '奖品说明'),
      bps: entry.bps,
    };
  });
  if (prizes.reduce((sum, prize) => sum + prize.bps, 0) !== oddsTotal) fail(400, '奖品基础概率合计必须为 100%。');
  return { pity: value.pity, prizes };
}

function choosePrize(rules, { number, lastJackpot, jadePending, remaining, preset }) {
  // 基础概率和指定奖品都让位给保底，保证触发当抽兑现。
  if ((rules.pity > 0 && number - lastJackpot >= rules.pity) || (jadePending && remaining === 1)) return jackpot;
  if (preset) return preset;
  let sample = randomInt(oddsTotal);
  for (const prize of rules.prizes) {
    if (sample < prize.bps) return prize.id;
    sample -= prize.bps;
  }
  throw new Error('Invalid arcade probability total');
}

export function createArcadeStore(db, readSettings) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS arcade_rules (id INTEGER PRIMARY KEY CHECK (id=1), value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS arcade_guests (
      username TEXT PRIMARY KEY REFERENCES users(username),
      total INTEGER NOT NULL DEFAULT 0, presets TEXT NOT NULL DEFAULT '[]',
      epoch INTEGER NOT NULL DEFAULT 0, jade INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS arcade_tickets (
      id TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username),
      number INTEGER NOT NULL, requestId TEXT NOT NULL, prizeId TEXT NOT NULL,
      title TEXT NOT NULL, content TEXT NOT NULL, tail TEXT NOT NULL,
      createdAt INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0,
      UNIQUE(username, number), UNIQUE(username, requestId)
    );
    CREATE INDEX IF NOT EXISTS arcade_jackpot ON arcade_tickets(username, prizeId, number);
    CREATE UNIQUE INDEX IF NOT EXISTS arcade_pending ON arcade_tickets(username) WHERE claimed=0;
  `);
  db.prepare('INSERT OR IGNORE INTO arcade_rules VALUES (1,?)').run(JSON.stringify(defaultRules));
  // 旧存档的御印资格只在首次建立机台档案时补发，重置后的账号不会重复补发。
  db.exec(`INSERT OR IGNORE INTO arcade_guests (username, jade)
    SELECT u.username, EXISTS(SELECT 1 FROM json_each(u.progress, '$.owned') WHERE value='jade-seal')
    FROM users AS u WHERE role='guest'`);

  const ruleRow = db.prepare('SELECT value FROM arcade_rules WHERE id=1');
  const guestRow = db.prepare('SELECT total,presets,epoch,jade FROM arcade_guests WHERE username=?');
  const latest = db.prepare('SELECT MAX(number) AS number FROM arcade_tickets WHERE username=?');
  const latestJackpot = db.prepare("SELECT MAX(number) AS number FROM arcade_tickets WHERE username=? AND prizeId='luck'");
  const columns = 'id,number,prizeId,title,content,tail,createdAt';
  const pendingRow = db.prepare(`SELECT ${columns} FROM arcade_tickets WHERE username=? AND claimed=0`);
  const requestRow = db.prepare(`SELECT ${columns} FROM arcade_tickets WHERE username=? AND requestId=?`);
  const historyRows = db.prepare(`SELECT ${columns} FROM arcade_tickets WHERE username=? ORDER BY number DESC LIMIT ? OFFSET ?`);
  const addTicket = db.prepare('INSERT INTO arcade_tickets (id,username,number,requestId,prizeId,title,content,tail,createdAt) VALUES (?,?,?,?,?,?,?,?,?)');
  const markClaimed = db.prepare('UPDATE arcade_tickets SET claimed=1 WHERE username=? AND id=?');
  const findTicket = db.prepare('SELECT 1 FROM arcade_tickets WHERE username=? AND id=?');
  const quota = db.prepare(`INSERT INTO arcade_guests (username,total,presets) VALUES (?,?,?)
    ON CONFLICT(username) DO UPDATE SET total=excluded.total,presets=excluded.presets`);
  const addJade = db.prepare(`INSERT INTO arcade_guests (username,jade) VALUES (?,1)
    ON CONFLICT(username) DO UPDATE SET jade=1`);
  const resetGuest = db.prepare(`INSERT INTO arcade_guests (username,epoch) VALUES (?,1)
    ON CONFLICT(username) DO UPDATE SET epoch=epoch+1,jade=0`);
  const clearTickets = db.prepare('DELETE FROM arcade_tickets WHERE username=?');

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const rules = () => JSON.parse(ruleRow.get().value);
  function stats(username) {
    const row = guestRow.get(username) ?? emptyGuest;
    const used = latest.get(username).number ?? 0;
    const lastJackpot = latestJackpot.get(username).number ?? 0;
    const remaining = Math.max(0, row.total - used);
    const jade = row.jade ? (lastJackpot ? 'fulfilled' : 'pending') : 'none';
    return { total: row.total, used, remaining, jade, lastJackpot, epoch: row.epoch, presets: JSON.parse(row.presets) };
  }

  function state(username, config = rules(), content = readSettings().content) {
    const { total, used, remaining, epoch, jade } = stats(username);
    const pool = config.prizes.map((prize, index) => ({ ...prize, icon: defaults[index].icon }));
    return { total, used, remaining, epoch, jade, blessed: jade !== 'none', pool, content, pending: pendingRow.get(username) ?? null };
  }

  function draw(username, { epoch, requestId }) {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
      fail(400, '抽奖请求格式无效。');
    }
    return transaction(() => {
      const current = stats(username);
      if (current.epoch !== epoch) fail(409, '游玩进度已重置，请重新打开机台。');
      const previous = requestRow.get(username, requestId);
      if (previous) return { ...state(username), ticket: previous };
      if (pendingRow.get(username)) fail(409, '请先完成上一张票根。');
      if (!current.remaining) fail(409, '抽奖次数已用完。');
      const config = rules();
      const copy = readSettings().content;
      const number = current.used + 1;
      const prizeId = choosePrize(config, {
        number, lastJackpot: current.lastJackpot, jadePending: current.jade === 'pending',
        remaining: current.remaining, preset: current.presets[number - 1],
      });
      const { title, content } = config.prizes.find(prize => prize.id === prizeId);
      const tail = current.jade === 'none' ? copy.arcadeTicket || '生日特别发行'
        : copy.arcadeBlessedTicket || '御印加持 · 愿你每一步都遇见好运';
      const ticket = { id: randomUUID(), number, prizeId, title, content, tail, createdAt: Date.now() };
      addTicket.run(ticket.id, username, number, requestId, prizeId, title, content, tail, ticket.createdAt);
      return { ...state(username, config, copy), ticket };
    });
  }

  function claim(username, { epoch, id }) {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail(400, '票根请求格式无效。');
    return transaction(() => {
      if ((guestRow.get(username)?.epoch ?? 0) !== epoch) fail(409, '游玩进度已重置，请重新打开机台。');
      if (!findTicket.get(username, id)) fail(404, '没有找到这张票根。');
      markClaimed.run(username, id);
      return state(username);
    });
  }

  return {
    transaction, rules, state, draw, claim,
    acquireJade: username => addJade.run(username),
    reset(username) { clearTickets.run(username); resetGuest.run(username); },
    summary(username) {
      const { total, used, remaining, presets, jade } = stats(username);
      return { total, used, remaining, presets, jade };
    },
    history(username, page) {
      if (!integerBetween(page, 0, 10_000 / historyPageSize)) fail(400, '无效的背包页码。');
      const tickets = historyRows.all(username, historyPageSize + 1, page * historyPageSize);
      return { tickets: tickets.slice(0, historyPageSize), hasMore: tickets.length > historyPageSize };
    },
    setRules(input) {
      const next = validateRules(input);
      db.prepare('UPDATE arcade_rules SET value=? WHERE id=1').run(JSON.stringify(next));
      return next;
    },
    setGuest(username, { total, presets }) {
      if (!integerBetween(total, 0, 10_000) || !Array.isArray(presets) || presets.length > 100 ||
          presets.some(id => id !== null && !prizeIds.has(id))) fail(400, '总额度须为 0 至 10000，最多预设前 100 抽的奖品。');
      const next = [...presets];
      while (next.length && next.at(-1) === null) next.pop();
      quota.run(username, total, JSON.stringify(next));
      return this.summary(username);
    },
  };
}
