const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const requestPattern = /^[a-zA-Z0-9_-]{16,80}$/;
const pageSize = 25;

function clean(value, max, required = true) {
  if (typeof value !== 'string' || Array.from(value.trim()).length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) {
    fail(400, `请输入不超过 ${max} 字的文本。`);
  }
  const normalized = value.replace(/\r\n?/g, '\n').trim();
  if (required && !normalized) fail(400, '内容不能为空。');
  return normalized;
}

function checkRequest(version, requestId) {
  if (!Number.isSafeInteger(version) || version < 0 || typeof requestId !== 'string' || !requestPattern.test(requestId)) {
    fail(400, '心愿请求格式无效。');
  }
}

export function createWishStore(db, arcade) {
  db.exec(`CREATE TABLE IF NOT EXISTS wishes (
    ticketId TEXT NOT NULL REFERENCES arcade_tickets(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
    text TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
    submittedAt INTEGER NOT NULL, reviewedAt INTEGER,
    submitId TEXT NOT NULL, reviewId TEXT,
    PRIMARY KEY(ticketId, version), UNIQUE(ticketId, submitId), UNIQUE(ticketId, reviewId)
  );`);
  const fields = 'ticketId,version,status,text,reason,submittedAt,reviewedAt';
  const ticket = db.prepare("SELECT username FROM arcade_tickets WHERE id=? AND prizeId='luck'");
  const latest = db.prepare(`SELECT ${fields} FROM wishes WHERE ticketId=? ORDER BY version DESC LIMIT 1`);
  const previousSubmit = db.prepare(`SELECT ${fields} FROM wishes WHERE ticketId=? AND submitId=?`);
  const previousReview = db.prepare(`SELECT ${fields} FROM wishes WHERE ticketId=? AND reviewId=?`);
  const add = db.prepare("INSERT INTO wishes (ticketId,version,status,text,submittedAt,submitId) VALUES (?,?,'pending',?,?,?)");
  const update = db.prepare('UPDATE wishes SET status=?,reason=?,reviewedAt=?,reviewId=? WHERE ticketId=? AND version=?');
  const allVersions = db.prepare(`SELECT ${fields} FROM wishes WHERE ticketId=? ORDER BY version DESC`);
  const latestEntries = `FROM wishes AS w JOIN arcade_tickets AS t ON t.id=w.ticketId
    JOIN users AS u ON u.username=t.username
    WHERE w.version=(SELECT MAX(version) FROM wishes WHERE ticketId=w.ticketId)`;
  const inbox = db.prepare(`SELECT w.*,t.number,t.title,u.username,u.name ${latestEntries}
    AND (?='all' OR w.status=?) ORDER BY w.submittedAt DESC,w.ticketId LIMIT ? OFFSET ?`);
  const pendingCount = db.prepare(`SELECT COUNT(*) AS count ${latestEntries} AND w.status='pending'`);
  const forClient = ({ submitId, reviewId, ...entry }) => entry;
  const current = id => latest.get(id) ?? { ticketId: id, version: 0, status: 'unsubmitted', text: '', reason: '', submittedAt: null, reviewedAt: null };

  function requireTicket(id, username) {
    const owner = ticket.get(id);
    if (!owner || (username !== undefined && owner.username !== username)) fail(404, '找不到可许愿的奖券。');
  }

  return {
    current,
    get(username, id) { requireTicket(id, username); return current(id); },
    submit(username, id, { epoch, version, requestId, text }) {
      checkRequest(version, requestId);
      text = clean(text, 500);
      return arcade.transaction(() => {
        if (arcade.state(username).epoch !== epoch) fail(409, '游玩进度已更新，请重新打开机台。');
        requireTicket(id, username);
        const repeat = previousSubmit.get(id, requestId);
        if (repeat) {
          if (repeat.version !== version + 1 || repeat.text !== text) fail(409, '请求已用于其他心愿内容。');
          return current(id);
        }
        const wish = current(id);
        if (wish.version !== version || !['unsubmitted', 'rejected'].includes(wish.status)) fail(409, '心愿状态已更新，请重新查看。');
        add.run(id, version + 1, text, Date.now(), requestId);
        return current(id);
      });
    },
    review(id, { version, requestId, decision, reason }) {
      checkRequest(version, requestId);
      if (!['approved', 'rejected'].includes(decision)) fail(400, '请选择审核结果。');
      reason = decision === 'rejected' ? clean(reason, 300) : '';
      return arcade.transaction(() => {
        requireTicket(id);
        const repeat = previousReview.get(id, requestId);
        if (repeat) {
          if (repeat.version !== version || repeat.status !== decision || repeat.reason !== reason) fail(409, '请求已用于其他审核结果。');
          return current(id);
        }
        const wish = current(id);
        if (wish.version !== version || wish.status !== 'pending') fail(409, '这版心愿已经处理或更新。');
        update.run(decision, reason, Date.now(), requestId, id, version);
        return current(id);
      });
    },
    history(id) { requireTicket(id); return allVersions.all(id); },
    inbox(status, page) {
      if (!['all', 'pending', 'approved', 'rejected'].includes(status) || !Number.isInteger(page) || page < 0 || page > 10_000) fail(400, '心愿收件箱筛选无效。');
      const rows = inbox.all(status, status, pageSize + 1, pageSize * page);
      return { pendingCount: pendingCount.get().count, wishes: rows.slice(0, pageSize).map(forClient), hasMore: rows.length > pageSize };
    },
  };
}
