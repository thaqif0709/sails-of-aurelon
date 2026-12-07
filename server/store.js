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
    this.data.friends ??= [];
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
  // Friends: rows of { a (who asked), b (who was asked), status: 'pending' | 'accepted', since }.
  async listFriends(key) {
    return this.data.friends.filter((f) => f.a === key || f.b === key).map((f) => {
      const other = f.a === key ? f.b : f.a;
      return { key: other, username: this.data.users[other]?.username ?? other, status: f.status, outgoing: f.a === key, since: f.since };
    });
  }
  async getFriend(a, b) { return this.data.friends.find((f) => (f.a === a && f.b === b) || (f.a === b && f.b === a)) ?? null; }
  async addFriendRequest(a, b, now) {
    if (await this.getFriend(a, b)) return false;
    this.data.friends.push({ a, b, status: 'pending', since: now });
    this.dirty = true;
    return true;
  }
  async acceptFriend(from, to, now) {
    const f = this.data.friends.find((r) => r.a === from && r.b === to && r.status === 'pending');
    if (!f) return false;
    f.status = 'accepted'; f.since = now; this.dirty = true;
    return true;
  }
  async removeFriend(a, b) {
    const n = this.data.friends.length;
    this.data.friends = this.data.friends.filter((f) => !((f.a === a && f.b === b) || (f.a === b && f.b === a)));
    this.dirty ||= this.data.friends.length !== n;
    return this.data.friends.length !== n;
  }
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
      );
      create table if not exists soa_friends (
        a text not null references soa_users(key) on delete cascade,
        b text not null references soa_users(key) on delete cascade,
        status text not null,
        since bigint not null,
        primary key (a, b)
      );
      create index if not exists soa_friends_b on soa_friends (b);`);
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

  // Friends: a asked b; status 'pending' until b accepts.
  async listFriends(key) {
    const r = await this.pool.query(
      `select f.a, f.b, f.status, f.since, u.username from soa_friends f
       join soa_users u on u.key = case when f.a = $1 then f.b else f.a end
       where f.a = $1 or f.b = $1`, [key]);
    return r.rows.map((x) => ({ key: x.a === key ? x.b : x.a, username: x.username, status: x.status, outgoing: x.a === key, since: Number(x.since) }));
  }
  async getFriend(a, b) {
    const r = await this.pool.query('select a, b, status from soa_friends where (a = $1 and b = $2) or (a = $2 and b = $1)', [a, b]);
    return r.rows[0] ?? null;
  }
  async addFriendRequest(a, b, now) {
    if (await this.getFriend(a, b)) return false;
    const r = await this.pool.query("insert into soa_friends (a, b, status, since) values ($1, $2, 'pending', $3) on conflict do nothing", [a, b, now]);
    return r.rowCount === 1;
  }
  async acceptFriend(from, to, now) {
    const r = await this.pool.query("update soa_friends set status = 'accepted', since = $3 where a = $1 and b = $2 and status = 'pending'", [from, to, now]);
    return r.rowCount === 1;
  }
  async removeFriend(a, b) {
    const r = await this.pool.query('delete from soa_friends where (a = $1 and b = $2) or (a = $2 and b = $1)', [a, b]);
    return r.rowCount > 0;
  }
}

export function makeStore() {
  if (process.env.DATABASE_URL) return new PgStore(process.env.DATABASE_URL);
  return new FileStore(process.env.DATA_DIR || path.resolve('data'));
}
