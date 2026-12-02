import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export const id = () => randomUUID();
export const now = () => Date.now();
export function openStore(path = process.env.DATABASE_PATH || './data/2121.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS market_workspace (owner_id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, data TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS faqs (id TEXT PRIMARY KEY, data TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY, channel TEXT NOT NULL, external_id TEXT NOT NULL,
      name TEXT NOT NULL, memory TEXT NOT NULL DEFAULT '{}', last_customer INTEGER NOT NULL,
      last_activity INTEGER NOT NULL, staff_replied INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
      UNIQUE(channel, external_id));
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id) ON DELETE CASCADE,
      status TEXT NOT NULL, reason TEXT NOT NULL, summary TEXT NOT NULL, created INTEGER NOT NULL,
      updated INTEGER NOT NULL, closed INTEGER, claimed INTEGER, staff_replied INTEGER NOT NULL DEFAULT 0,
      reminder_count INTEGER NOT NULL DEFAULT 0, last_alert INTEGER NOT NULL, apology INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      at INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, payload TEXT, status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      payload TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, product_id TEXT, test INTEGER NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created);
    CREATE INDEX IF NOT EXISTS idx_events_date ON events(created);`);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const settings = () => ({ open: '08:00', close: '24:00', reminderLimit: 3, ...JSON.parse(get("SELECT value FROM settings WHERE key='shop'")?.value || '{}') });
  return { db, all, get, run, settings,
    products: (sample) => all('SELECT * FROM products' + (sample === undefined ? '' : ' WHERE sample=?'), ...(sample === undefined ? [] : [sample ? 1 : 0])).map(r => ({ ...JSON.parse(r.data), id: r.id, sample: !!r.sample })),
    faqs: (sample) => all('SELECT * FROM faqs' + (sample === undefined ? '' : ' WHERE sample=?'), ...(sample === undefined ? [] : [sample ? 1 : 0])).map(r => ({ ...JSON.parse(r.data), id: r.id, sample: !!r.sample })),
    conversation(channel, externalId, name) {
      const t = now();
      run('INSERT OR IGNORE INTO conversations(id,channel,external_id,name,last_customer,last_activity) VALUES(?,?,?,?,?,?)', id(), channel, externalId, name || (channel === 'test' ? 'Khách kiểm thử' : 'Khách Messenger'), t, t);
      const c = get('SELECT * FROM conversations WHERE channel=? AND external_id=?', channel, externalId);
      return c;
    },
    message(cid, role, text) {
      run('INSERT INTO messages VALUES(?,?,?,?,?)', id(), cid, role, String(text).slice(0, 4000), now());
      run('UPDATE conversations SET last_activity=? WHERE id=?', now(), cid);
      if(role==='customer') {
        const t=now(), start=Math.floor((t+7*3600000)/86400000)*86400000-7*3600000;
        const test=get('SELECT channel FROM conversations WHERE id=?',cid).channel==='test'?1:0;
        run("INSERT INTO events(kind,test,created) VALUES('message',?,?)",test,t);
        run("INSERT INTO events(kind,product_id,test,created) SELECT 'customer',?,?,? WHERE NOT EXISTS(SELECT 1 FROM events WHERE kind='customer' AND product_id=? AND created>=?)",cid,test,t,cid,start);
      }
    },
    memory(cid, value) { run('UPDATE conversations SET memory=? WHERE id=?', JSON.stringify(value), cid); },
    card(cid, reason, summary) {
      const old = get('SELECT * FROM cards WHERE conversation_id=?', cid);
      const t = now();
      if (old && old.status !== 'closed') {
        run('UPDATE cards SET reason=?,summary=?,updated=? WHERE id=?', reason, summary ?? old.summary, t, old.id);
        return old.id;
      }
      if (old) run('DELETE FROM cards WHERE id=?', old.id);
      const key = id();
      run("INSERT INTO cards(id,conversation_id,status,reason,summary,created,updated,last_alert) VALUES(?,?,'waiting',?,?,?,?,?)", key, cid, reason, summary ?? '', t, t, t);
      run('UPDATE conversations SET staff_replied=0 WHERE id=?', cid);
      return key;
    },
    paused(cid) {
      const card = get('SELECT status FROM cards WHERE conversation_id=?', cid);
      return !!card && ['processing', 'potential'].includes(card.status);
    },
    cards() {
      return all(`SELECT cards.*, c.name, c.channel, c.last_customer, c.last_activity,
        (SELECT text FROM messages WHERE conversation_id=c.id ORDER BY created DESC, rowid DESC LIMIT 1) AS latest,
        (SELECT text FROM messages WHERE conversation_id=c.id AND role='customer' ORDER BY created DESC, rowid DESC LIMIT 1) AS latest_customer_text
        FROM cards JOIN conversations c ON c.id=cards.conversation_id ORDER BY cards.created ASC`);
    }
  };
}
