// Sails of Aurelon — sea server.
// Serves the built client from dist/ and hosts shared seas over WebSockets at /ws.
// Each sea (a public one, plus any private sea code) has its own clock, so every
// sailor in a sea sees the same sunrise.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { handleApi, userFromToken, friendKeys } from './accounts.js';
import { addOnline, removeOnline, notify } from './presence.js';
import { tickSharks, hitShark } from './sharks.js';
import { tickMonsters, hitMonster } from './monsters.js';

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const DAY_MS = 48 * 60 * 1000; // one in-game day = 48 real minutes
const START_FRACTION = 0.22; // new seas begin just before sunrise
const MAX_PER_SEA = 40;
const TICK_MS = 100; // state broadcast rate: 10 Hz

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  if (await handleApi(req, res, url)) return;
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, seas: seas.size, sailors: totalSailors() }));
    return;
  }
  let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Sea server is running. Build the client with `npm run build`, or use `npm run dev`.');
    return;
  }
  const ext = path.extname(file);
  const headers = { 'content-type': MIME[ext] || 'application/octet-stream' };
  if (file.includes(`${path.sep}assets${path.sep}`)) headers['cache-control'] = 'public, max-age=31536000, immutable';
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
});

/** @type {Map<string, {code:string, born:number, sailors:Map<number, any>}>} */
const seas = new Map();
let nextId = 1;

function totalSailors() {
  let n = 0;
  for (const s of seas.values()) n += s.sailors.size;
  return n;
}

function cleanCode(raw) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return code || 'PUBLIC';
}

function getSea(code) {
  let sea = seas.get(code);
  if (!sea) {
    sea = { code, born: Date.now() - START_FRACTION * DAY_MS, sailors: new Map() };
    seas.set(code, sea);
  }
  return sea;
}

function cleanName(raw) {
  const name = String(raw || '').replace(/[^\p{L}\p{N} _'-]/gu, '').trim().slice(0, 16);
  return name || 'Sailor';
}

function cleanLook(raw) {
  const look = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw).slice(0, 16)) {
      if (typeof v === 'number' && Number.isFinite(v)) look[k.slice(0, 16)] = Math.max(0, Math.min(64, Math.floor(v)));
    }
  }
  return look;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(sea, msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const [id, s] of sea.sailors) if (id !== exceptId && s.ws.readyState === 1) s.ws.send(data);
}

// ── Chat ──
// Global chat reaches every sailor on the server, in any sea; friends' chat reaches the
// sender's accepted friends wherever they are. Lines are short, plain text, rate-limited.
const CHAT_MAX = 160;
const history = []; // the last few global lines, for sailors who join
function cleanChat(raw) {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
}
function chatAllowed(me) {
  const now = Date.now();
  me.chatTimes = (me.chatTimes ?? []).filter((t) => now - t < 10000);
  if (me.chatTimes.length >= 5) return false;
  me.chatTimes.push(now);
  return true;
}
async function onChat(me, msg) {
  const text = cleanChat(msg.text);
  if (!text) return;
  if (!chatAllowed(me)) { send(me.ws, { t: 'chat', ch: 'system', text: 'Easy there, captain. Wait a moment before speaking again.' }); return; }
  const line = { t: 'chat', ch: msg.ch === 'friends' ? 'friends' : 'global', from: me.name, user: me.username ?? null, text, at: Date.now() };
  if (line.ch === 'global') {
    history.push(line);
    if (history.length > 30) history.shift();
    const data = JSON.stringify(line);
    for (const sea of seas.values()) for (const s of sea.sailors.values()) if (s.ws.readyState === 1) s.ws.send(data);
  } else {
    if (!me.key) { send(me.ws, { t: 'chat', ch: 'system', text: 'Sign in to an account to chat with friends.' }); return; }
    const keys = await friendKeys(me.key);
    notify([me.key, ...keys], line);
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws) => {
  let sea = null;
  let id = 0;
  let lastMsg = Date.now();

  ws.on('message', (raw) => {
    lastMsg = Date.now();
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'hello' && !sea) {
      let code = cleanCode(msg.sea);
      // The public sea overflows into Public 2, 3, ... rather than turning anyone away.
      if (code === 'PUBLIC') {
        for (let n = 2; getSea(code).sailors.size >= MAX_PER_SEA && n < 100; n++) code = 'PUBLIC' + n;
      }
      const target = getSea(code);
      if (target.sailors.size >= MAX_PER_SEA) {
        send(ws, { t: 'full', sea: code });
        ws.close();
        return;
      }
      sea = target;
      id = nextId++;
      const sailor = { id, ws, name: cleanName(msg.name), look: cleanLook(msg.look), state: null, key: null, username: null };
      sea.sailors.set(id, sailor);
      // A signed-in sailor: register them as online and tell their friends.
      if (msg.token) {
        const seaCode = sea.code;
        userFromToken(msg.token).then(async (u) => {
          if (!u || !sea || sea.sailors.get(id) !== sailor) return;
          sailor.key = u.key;
          sailor.username = u.username;
          sailor.conn = { ws, name: sailor.name, sea: seaCode };
          addOnline(u.key, sailor.conn);
          notify(await friendKeys(u.key), { t: 'friends' });
        });
      }
      send(ws, {
        t: 'welcome',
        id,
        sea: sea.code,
        dayMs: DAY_MS,
        clock: (Date.now() - sea.born) % DAY_MS,
        sailors: [...sea.sailors.values()].filter((s) => s.id !== id).map((s) => ({ id: s.id, name: s.name, look: s.look, state: s.state })),
        chat: history,
      });
      broadcast(sea, { t: 'join', id, name: sailor.name, look: sailor.look }, id);
      return;
    }

    if (!sea) return;
    const me = sea.sailors.get(id);
    if (!me) return;

    if (msg.t === 'state' && msg.s && typeof msg.s === 'object') {
      me.state = msg.s;
      me.dirty = true;
    } else if (msg.t === 'look') {
      me.look = cleanLook(msg.look);
      if (msg.name) me.name = cleanName(msg.name);
      broadcast(sea, { t: 'look', id, look: me.look, name: me.name }, id);
    } else if (msg.t === 'emote' && typeof msg.e === 'string') {
      broadcast(sea, { t: 'emote', id, e: msg.e.slice(0, 16) }, id);
    } else if (msg.t === 'shot') {
      // A ship's gun going off, for the other crews to see and hear.
      const ok = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e5);
      const now = Date.now();
      if (ok(msg.o) && ok(msg.d) && now - (me.lastShot || 0) > 400) {
        me.lastShot = now;
        broadcast(sea, { t: 'shot', id, o: msg.o, d: msg.d }, id);
      }
    } else if (msg.t === 'patch') {
      // A crewmate mends a sprung plank aboard another captain's ship: tell that captain.
      const owner = sea.sailors.get(Number(msg.to));
      const k = Number(msg.k);
      if (owner && owner !== me && Number.isInteger(k) && k >= 0 && k < 8 && me.state?.p?.s === owner.id) send(owner.ws, { t: 'patch', k });
    } else if (msg.t === 'hitShark') {
      hitShark(sea, me, msg, broadcast);
    } else if (msg.t === 'hitMon') {
      hitMonster(sea, me, msg, broadcast);
    } else if (msg.t === 'chat') {
      onChat(me, msg).catch(() => {});
    } else if (msg.t === 'ping') {
      send(ws, { t: 'pong', c: msg.c, clock: (Date.now() - sea.born) % DAY_MS });
    }
  });

  const leave = () => {
    if (!sea) return;
    const me = sea.sailors.get(id);
    if (me?.key && me.conn) {
      removeOnline(me.key, me.conn);
      friendKeys(me.key).then((keys) => notify(keys, { t: 'friends' })).catch(() => {});
    }
    sea.sailors.delete(id);
    broadcast(sea, { t: 'leave', id });
    if (sea.sailors.size === 0 && sea.code !== 'PUBLIC') seas.delete(sea.code); // overflow seas too
    sea = null;
  };
  ws.on('close', leave);
  ws.on('error', leave);

  // Drop silent connections.
  const idle = setInterval(() => {
    if (Date.now() - lastMsg > 30000) { ws.terminate(); clearInterval(idle); }
  }, 5000);
  ws.on('close', () => clearInterval(idle));
});

// Relay sailor states to everyone else in the same sea.
setInterval(() => {
  for (const sea of seas.values()) {
    const list = [];
    for (const s of sea.sailors.values()) {
      if (s.dirty && s.state) { list.push([s.id, s.state]); s.dirty = false; }
    }
    if (list.length) broadcast(sea, { t: 'states', list });
    tickSharks(sea, TICK_MS / 1000, broadcast);
    tickMonsters(sea, TICK_MS / 1000, broadcast);
  }
}, TICK_MS);

server.listen(PORT, () => {
  console.log(`Sails of Aurelon sea server listening on http://localhost:${PORT}`);
});
