// Accounts: register, log in, log out, and keep one save per account.
//
// Passwords are hashed with scrypt and a random salt. Session tokens are random and
// only their SHA-256 hashes are stored. Logins are rate-limited per address.
//
//   POST /api/register  { username, password }  -> { token, username, save }
//   POST /api/login     { username, password }  -> { token, username, save }
//   POST /api/logout    (Bearer token)          -> { ok }
//   GET  /api/me        (Bearer token)          -> { username, save }
//   PUT  /api/save      (Bearer token) { save } -> { ok, updated }
//   GET  /api/friends   (Bearer token)          -> { friends: [{ username, status, online, sea }] }
//   POST /api/friends/add | accept | remove  (Bearer token) { username } -> { ok, friends }
//     status: 'friends', 'incoming' (they asked you) or 'outgoing' (you asked them).

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { makeStore } from './store.js';
import { isOnline, seaOf, notify } from './presence.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
const MAX_BODY = 64 * 1024;
const MAX_SAVE = 48 * 1024;
const USERNAME = /^[A-Za-z0-9_]{3,20}$/;

const store = makeStore();
// Connect to the store, retrying on the next request if it fails: a database that is
// down or asleep must never take the sea server down with it.
let starting = null;
function ready() {
  starting ??= store.init().then(
    () => console.log(`Accounts stored in ${store.kind}`),
    (e) => { starting = null; console.error(`Account store unavailable (${store.kind}):`, e.message || e.code || e); throw new Error('store down'); },
  );
  return starting;
}
ready().catch(() => {});
setInterval(() => store.sweep(Date.now()).catch(() => {}), 60 * 60 * 1000).unref();

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(password, stored) {
  const [kind, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(password, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function newSession(userKey) {
  const token = crypto.randomBytes(32).toString('base64url');
  await store.putSession(sha(token), { user: userKey, expires: Date.now() + SESSION_DAYS * 864e5 });
  return token;
}

async function sessionUser(req) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const s = await store.getSession(sha(m[1]));
  if (!s || s.expires < Date.now()) return null;
  const user = await store.getUser(s.user);
  return user ? { key: s.user, user, tokenId: sha(m[1]) } : null;
}

/** For the sea server: the account behind a session token, or null. */
export async function userFromToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  try {
    await ready();
    const s = await store.getSession(sha(token));
    if (!s || s.expires < Date.now()) return null;
    const user = await store.getUser(s.user);
    return user ? { key: s.user, username: user.username } : null;
  } catch { return null; }
}

/** For the sea server: the keys of someone's accepted friends. */
export async function friendKeys(key) {
  try {
    await ready();
    return (await store.listFriends(key)).filter((f) => f.status === 'accepted').map((f) => f.key);
  } catch { return []; }
}

const MAX_FRIENDS = 100;
async function friendList(key) {
  const rows = await store.listFriends(key);
  return rows.map((f) => ({
    username: f.username,
    status: f.status === 'accepted' ? 'friends' : f.outgoing ? 'outgoing' : 'incoming',
    online: f.status === 'accepted' && isOnline(f.key),
    sea: f.status === 'accepted' ? seaOf(f.key) : null,
  })).sort((a, b) => Number(b.status === 'incoming') - Number(a.status === 'incoming') || Number(b.online) - Number(a.online) || a.username.localeCompare(b.username));
}

// A small sliding-window limit on login and register attempts, per address.
const attempts = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  attempts.set(ip, list);
  if (attempts.size > 5000) for (const [k, v] of attempts) if (!v.some((t) => now - t < 10 * 60 * 1000)) attempts.delete(k);
  return list.length > 20;
}

// How many proxies sit in front of this server (Render: 1). Their entries are appended to
// X-Forwarded-For, so the client's address is that many from the end; anything earlier
// could be forged by the client. Set TRUST_PROXY=0 when the server faces the internet.
const TRUST_PROXY = Number(process.env.TRUST_PROXY ?? 1);
function clientIp(req) {
  if (TRUST_PROXY > 0) {
    const list = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length >= TRUST_PROXY) return list[list.length - TRUST_PROXY];
  }
  return req.socket.remoteAddress || '?';
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); }
    });
    req.on('error', reject);
  });
}

/** Handles /api/* requests. Returns true if it took the request. */
export async function handleApi(req, res, url) {
  if (!url.pathname.startsWith('/api/')) return false;
  try {
    await ready();
    const route = `${req.method} ${url.pathname}`;
    if (route === 'POST /api/register' || route === 'POST /api/login') {
      if (limited(clientIp(req))) return send(res, 429, { error: 'Too many tries. Rest a few minutes, then try again.' }), true;
      const body = await readJson(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!USERNAME.test(username)) return send(res, 400, { error: 'Usernames are 3 to 20 letters, numbers or _.' }), true;
      if (password.length < 8 || password.length > 100) return send(res, 400, { error: 'Passwords need at least 8 characters.' }), true;
      const key = username.toLowerCase();
      if (route === 'POST /api/register') {
        const now = Date.now();
        const ok = await store.createUser(key, { username, hash: await hashPassword(password), save: null, created: now, updated: now });
        if (!ok) return send(res, 409, { error: 'That name is taken. Try another.' }), true;
        return send(res, 200, { token: await newSession(key), username, save: null }), true;
      }
      const user = await store.getUser(key);
      // Same answer and similar work whether the name exists or not.
      const valid = user ? await checkPassword(password, user.hash) : (await hashPassword(password), false);
      if (!user || !valid) return send(res, 401, { error: 'Wrong username or password.' }), true;
      return send(res, 200, { token: await newSession(key), username: user.username, save: user.save }), true;
    }
    const who = await sessionUser(req);
    if (!who) return send(res, 401, { error: 'Please log in again.' }), true;
    if (route === 'GET /api/friends') return send(res, 200, { friends: await friendList(who.key) }), true;
    if (route === 'POST /api/friends/add' || route === 'POST /api/friends/accept' || route === 'POST /api/friends/remove') {
      const body = await readJson(req);
      const name = String(body.username || '').trim();
      if (!USERNAME.test(name)) return send(res, 400, { error: 'No sailor by that name.' }), true;
      const other = name.toLowerCase();
      if (other === who.key) return send(res, 400, { error: "You can't befriend yourself, captain." }), true;
      const now = Date.now();
      if (route === 'POST /api/friends/add') {
        const them = await store.getUser(other);
        if (!them) return send(res, 404, { error: 'No sailor by that name.' }), true;
        const existing = await store.getFriend(who.key, other);
        if (existing) {
          // They already asked you: adding them back accepts.
          if (existing.status === 'pending' && existing.a === other) await store.acceptFriend(other, who.key, now);
          else return send(res, 409, { error: existing.status === 'accepted' ? 'You are already friends.' : 'Request already sent.' }), true;
        } else {
          if ((await store.listFriends(who.key)).length >= MAX_FRIENDS) return send(res, 400, { error: 'Your friends list is full.' }), true;
          await store.addFriendRequest(who.key, other, now);
        }
      } else if (route === 'POST /api/friends/accept') {
        if (!(await store.acceptFriend(other, who.key, now))) return send(res, 404, { error: 'No request from that sailor.' }), true;
      } else {
        await store.removeFriend(who.key, other);
      }
      notify([other], { t: 'friends' });
      return send(res, 200, { ok: true, friends: await friendList(who.key) }), true;
    }
    if (route === 'GET /api/me') return send(res, 200, { username: who.user.username, save: who.user.save }), true;
    if (route === 'POST /api/logout') {
      await store.dropSession(who.tokenId);
      return send(res, 200, { ok: true }), true;
    }
    if (route === 'PUT /api/save') {
      const body = await readJson(req);
      const save = body.save;
      if (!save || typeof save !== 'object' || Array.isArray(save)) return send(res, 400, { error: 'No save sent.' }), true;
      if (JSON.stringify(save).length > MAX_SAVE) return send(res, 413, { error: 'Save too large.' }), true;
      const updated = Date.now();
      await store.setSave(who.key, save, updated);
      return send(res, 200, { ok: true, updated }), true;
    }
    send(res, 404, { error: 'No such thing here.' });
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'too large') send(res, 413, { error: 'Too large.' });
    else if (msg === 'bad json') send(res, 400, { error: 'Bad request.' });
    else if (msg === 'store down') send(res, 503, { error: 'The harbour master is away. Your progress is kept in this browser for now.' });
    else { console.error('api error', e); send(res, 500, { error: 'The harbour master dropped the ledger. Try again.' }); }
    return true;
  }
}
