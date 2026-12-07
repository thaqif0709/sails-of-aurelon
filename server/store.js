// Where accounts and saves live.
// With DATABASE_URL set, a Postgres table (any Postgres: Render, Neon, Supabase...).
// Otherwise a JSON file in DATA_DIR (default ./data), written atomically. The file store
// is fine on a VPS or a host with a persistent disk; on hosts whose disk is wiped on
// every deploy or restart (Render's free plan), use Postgres or accounts will vanish.

import fs from 'node:fs';
import path from 'node:path';

/**
 * @typedef {{ username: string, hash: string, save: object | null, created: number, updated: number }} User
 * @typedef {{ user: string, expires: number }} Session
 */

class FileStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'accounts.json');
    /** @type {{ users: Record<string, User>, sessions: Record<string, Session> }} */
    this.data = { users: {}, sessions: {} };
    this.dirty = false;
    this.kind = `file (${this.file})`;
  }

  async init() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.existsSync(this.file)) this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    this.data.users ??= {};
    this.data.sessions ??= {};
    setInterval(() => this.flush(), 2000).unref();
    const bye = () => { this.flush(); process.exit(0); };
    process.once('SIGINT', bye);
    process.once('SIGTERM', bye);
  }

  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  async getUser(key) { return this.data.users[key] ?? null; }
  async createUser(key, user) {
    if (this.data.users[key]) return false;
    this.data.users[key] = user;
    this.dirty = true;
    return true;
  }
  async setSave(key, save, updated) {
    const u = this.data.users[key];
    if (!u) return;
    u.save = save;
    u.updated = updated;
    this.dirty = true;
  }
  async getSession(id) { return this.data.sessions[id] ?? null; }
  async putSession(id, session) { this.data.sessions[id] = session; this.dirty = true; }
  async dropSession(id) { delete this.data.sessions[id]; this.dirty = true; }
  async sweep(now) {
    for (const [id, s] of Object.entries(this.data.sessions)) if (s.expires < now) { delete this.data.sessions[id]; this.dirty = true; }
  }
}

class PgStore {
  constructor(url) {
    this.url = url;
    this.kind = 'postgres';
  }

  async init() {
    const { default: pg } = await import('pg');
    const local = /localhost|127\.0\.0\.1/.test(this.url);
    const ssl = local ? false : { rejectUnauthorized: false };
    this.pool = new pg.Pool({ connectionString: this.url, ssl, max: 5 });
    // Create the tables over a direct connection when one is given (Neon's
    // DATABASE_URL_UNPOOLED): schema changes don't belong on a pooled connection.
    const direct = process.env.DATABASE_URL_UNPOOLED;
    const admin = direct ? new pg.Client({ connectionString: direct, ssl }) : null;
    if (admin) admin.on('error', () => {});
    this.pool.on('error', (e) => console.error('postgres pool error', e.message));
    try {
      if (admin) await admin.connect();
      await (admin ?? this.pool).query(`
      create table if not exists soa_users (
        key text primary key,
        username text not null,
        hash text not null,
        save jsonb,
        created bigint not null,
        updated bigint not null
      );
      create table if not exists soa_sessions (
        id text primary key,
        user_key text not null references soa_users(key) on delete cascade,
        expires bigint not null
      );`);
    } catch (e) {
      await this.pool.end().catch(() => {});
      throw e;
    } finally {
      if (admin) await admin.end().catch(() => {});
    }
  }

  async getUser(key) {
    const r = await this.pool.query('select username, hash, save, created, updated from soa_users where key = $1', [key]);
    if (!r.rows[0]) return null;
    const u = r.rows[0];
    return { username: u.username, hash: u.hash, save: u.save, created: Number(u.created), updated: Number(u.updated) };
  }
  async createUser(key, user) {
    const r = await this.pool.query(
      'insert into soa_users (key, username, hash, save, created, updated) values ($1, $2, $3, $4, $5, $6) on conflict (key) do nothing',
      [key, user.username, user.hash, user.save, user.created, user.updated],
    );
    return r.rowCount === 1;
  }
  async setSave(key, save, updated) {
    await this.pool.query('update soa_users set save = $2, updated = $3 where key = $1', [key, save, updated]);
  }
  async getSession(id) {
    const r = await this.pool.query('select user_key, expires from soa_sessions where id = $1', [id]);
    return r.rows[0] ? { user: r.rows[0].user_key, expires: Number(r.rows[0].expires) } : null;
  }
  async putSession(id, s) {
    await this.pool.query('insert into soa_sessions (id, user_key, expires) values ($1, $2, $3) on conflict (id) do update set expires = $3', [id, s.user, s.expires]);
  }
  async dropSession(id) { await this.pool.query('delete from soa_sessions where id = $1', [id]); }
  async sweep(now) { await this.pool.query('delete from soa_sessions where expires < $1', [now]); }
}

export function makeStore() {
  if (process.env.DATABASE_URL) return new PgStore(process.env.DATABASE_URL);
  return new FileStore(process.env.DATA_DIR || path.resolve('data'));
}
