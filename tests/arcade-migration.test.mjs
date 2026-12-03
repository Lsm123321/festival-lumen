import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createArcadeStore } from '../arcade-store.mjs';

test('迁移保留旧存档并补发御印资格，重置后重启不补发', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE users (
      username TEXT PRIMARY KEY, role TEXT NOT NULL, progress TEXT NOT NULL, revision INTEGER NOT NULL
    );`);
    const progress = JSON.stringify({ owned: ['jade-seal'], selected: 'jade-seal', blessed: true });
    const guest = 'legacyguest';
    db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(guest, 'guest', progress, 7);
    const readSettings = () => ({ content: {} });
    let store = createArcadeStore(db, readSettings);
    assert.equal(store.state(guest).jade, 'pending');
    assert.equal(store.state(guest).total, 0);
    assert.equal(db.prepare('SELECT progress FROM users WHERE username=?').get(guest).progress, progress);
    assert.equal(db.prepare('SELECT revision FROM users WHERE username=?').get(guest).revision, 7);

    store.setGuest(guest, { total: 3, presets: ['tea'] });
    store.transaction(() => {
      db.prepare('UPDATE users SET progress=? WHERE username=?').run('{"owned":[]}', guest);
      store.reset(guest);
    });
    store = createArcadeStore(db, readSettings);
    assert.deepEqual(store.summary(guest), { total: 3, used: 0, remaining: 3, presets: ['tea'], jade: 'none' });
    assert.equal(store.state(guest).epoch, 1);
  } finally {
    db.close();
  }
});
