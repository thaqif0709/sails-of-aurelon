import * as THREE from 'three';
import './ui/style.css';
import { PixelPipeline } from './render/pixel';
import { Sky } from './world/sky';
import { Water } from './world/water';
import { floraUniforms } from './world/flora';
import { buildTown, type TownSpot } from './world/hub/town';
import { HAVEN_LOTS, HAVEN_PIERS } from './shared/terrain';
import { WRECKS } from './shared/sites';
import { CHAPTERS, ALL, TOTAL, HARBOURMASTER, current as currentQuest, type QuestTarget, type QuestCheck, type Objective } from './game/quests';
import { Folk, KEEPERS, RUSH_TEXT } from './world/hub/folk';
import { bardPlaying, tuneAt, TUNE_MS } from './world/hub/tune';
import { buildIslands, ISLANDS, VILLAGE, HUB, nearestIsland, terrainHeight, safeAt } from './world/islands';
import { look, sampleLook, sunDirection, moonDirection } from './world/daycycle';
import { heightAt, sea } from './world/waves';
import { Ship, DECK_Y, hullGap, HOLE_SPOTS } from './entities/ship';
import { Cannonade } from './entities/cannon';
import { Player, type ShipRef } from './player/player';
import { Input } from './player/input';
import { SeaLink, type SailorState, type SailorInfo } from './net/net';
import { RemoteSailor } from './net/remote';
import { SeaAudio } from './audio/audio';
import { loadProfile, buildCustomizer, type CustomTab } from './ui/title';
import { Underwater, type WreckSite } from './world/underwater';
import { Creatures } from './entities/creatures';
import { Sharks } from './entities/sharks';
import { Monsters } from './entities/monsters';
import { Character } from './entities/character';
import { Harpoon } from './player/harpoon';
import { SHOPS, FOODS, BUFFS, REPAIR_PER_POINT, type ShopDef, type BuffId } from './game/shops';
import { ITEMS, UPGRADES, loadLocal, saveLocal, normalize, upgradeValue, itemCount, satchelValue, type SaveData } from './game/save';
import { addBoxSolid, addCircle } from './world/collide';
import { toonMaterial } from './render/materials';
import { lightPool } from './world/hub/glow';
import { Account } from './net/account';
import { SeaChart } from './ui/chart';
import { Minimap } from './ui/minimap';
import { Social } from './ui/social';

// ───────────────────────── setup ─────────────────────────

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('game');
const pipeline = new PixelPipeline(canvas);
const renderer = pipeline.renderer;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const params = new URLSearchParams(location.search);
const storedRes = Number(localStorage.getItem('soa.res'));
let resHeight = Number(params.get('res')) || (storedRes > 0 ? storedRes : 270);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.002);
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 6000);

const sky = new Sky();
scene.add(sky.mesh);
const water = new Water();
scene.add(water.mesh);
const islands = buildIslands();
scene.add(islands.group);
const town = buildTown();
scene.add(town.group);

const sunLight = new THREE.DirectionalLight(0xffffff, 2);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.left = -22;
sunLight.shadow.camera.right = 22;
sunLight.shadow.camera.top = 22;
sunLight.shadow.camera.bottom = -22;
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 200;
sunLight.shadow.bias = -0.0015;
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0x333333, 1);
scene.add(hemi);

// Studio lights for dressing your captain on the title screen: a warm key from the front,
// a cool rim from behind, and a pool of light on the deck, strongest after dark so the
// colours you pick can be seen. They stay in the scene (at 0 in play) so shaders don't rebuild.
const studioKey = new THREE.SpotLight('#fff0d8', 0, 9, 0.3, 0.7, 1.4);
const studioPool = lightPool('#fff2d6', 3.2);
studioPool.mesh.visible = false;
scene.add(studioKey, studioKey.target, studioPool.mesh);
let studioLevel = 0;
/** at: the captain's feet; facing: the way they face; want: 0 in play, 1 close-up, less when wide. */
function updateStudio(dt: number, at: THREE.Vector3, facing: THREE.Vector3, want: number) {
  // Dark makes it matter: a touch by day, full at night.
  const target = want * (0.3 + 0.7 * look.lanterns);
  studioLevel += (target - studioLevel) * Math.min(1, dt * 3);
  const on = studioLevel > 0.01;
  studioPool.mesh.visible = on;
  if (!on) { studioKey.intensity = 0; return; }
  const side = new THREE.Vector3(-facing.z, 0, facing.x);
  studioKey.position.copy(at).addScaledVector(facing, 3.2).addScaledVector(side, -1.2).setY(at.y + 4.2);
  studioKey.target.position.copy(at).setY(at.y + 1.0);
  studioKey.intensity = 12 * studioLevel;
  studioPool.mesh.position.copy(at).setY(at.y + 0.04);
  studioPool.mat.opacity = 0.22 * studioLevel;
}

// ───────────────────────── profile & local sailor ─────────────────────────

const defaults = loadProfile();
const save: SaveData = loadLocal(defaults);
// The save doubles as the profile: name, sea, look and ship.
const profile = save;
const myShip = new Ship(profile.ship, true);
scene.add(myShip.group, myShip.wakeObject);
const player = new Player(profile.look);
scene.add(player.character.root);
let myId = 1;
const myRef: ShipRef = { id: myId, ship: myShip, mine: true };
player.board(myRef, 0.7, -4.4);

// Where ships wait in Tidehaven: berths along both sides of the two piers (bow out to
// sea), then anchorage spots in rows beyond the pier ends. Each sailor takes the first
// one that no other ship is sitting in, so a busy harbour fills up instead of stacking
// every new arrival in the same place.
const BERTHS: { x: number; z: number; heading: number }[] = (() => {
  const out: { x: number; z: number; heading: number }[] = [];
  const off = HAVEN_PIERS.w / 2 + 4.4;
  // The harbourmaster's berth first: the outer side of the east pier, near its end.
  for (const z of [100, 84]) for (const [px, side] of [[HAVEN_PIERS.xs[1], 1], [HAVEN_PIERS.xs[1], -1], [HAVEN_PIERS.xs[0], 1], [HAVEN_PIERS.xs[0], -1]]) {
    out.push({ x: HUB.x + px + side * off, z: HUB.z + z, heading: Math.PI });
  }
  for (let row = 0; row < 4; row++) for (let col = 0; col < 7; col++) {
    const x = HUB.x - 17 + (col % 2 ? 1 : -1) * Math.ceil(col / 2) * 15 + (row % 2) * 7;
    const z = HUB.z + 128 + row * 20;
    if (terrainHeight(x, z - 9) < -3.5 && terrainHeight(x, z + 9) < -3.5) out.push({ x, z, heading: 0 });
  }
  return out.filter((b, i) => i < 8 ? terrainHeight(b.x, b.z) < -1.5 && terrainHeight(b.x, b.z - 7) < -0.8 : true);
})();
let berthAt: { x: number; z: number } | null = null;
/** Put the ship in the first free berth (pier berths only from `from`). */
function takeBerth(pierFirst: boolean) {
  const ships = [...remotes.values()].filter((r) => r.hasState).map((r) => r.ship.state);
  const list = pierFirst ? BERTHS : BERTHS.slice(BERTHS.findIndex((b) => b.heading === 0));
  const free = list.find((b) => ships.every((o) => hullGap(b, o).gap > 1.5)) ?? list[(myId * 7) % list.length];
  myShip.state.x = free.x;
  myShip.state.z = free.z;
  myShip.state.heading = free.heading;
  myShip.state.speed = 0;
  myShip.state.sail = 0;
  berthAt = { x: free.x, z: free.z };
}

// Ship and character customization updates.
function applyProfile() {
  player.character.setLook(profile.look);
  myShip.setStyle(profile.ship);
}

// ───────────────────────── time, wind, weather ─────────────────────────

let dayMs = 48 * 60 * 1000;
let clockBase = 0.22 * dayMs; // ms into the cycle at clockAt
let clockAt = performance.now();
const timeParam = params.get('t');
if (timeParam !== null) clockBase = Number(timeParam) * dayMs;

function seaClock() {
  return clockBase + (performance.now() - clockAt);
}

const wind = { dir: new THREE.Vector2(0.6, -0.8).normalize(), strength: 0.8 };
let t = 0; // seconds of sea time, for waves

// ───────────────────────── multiplayer ─────────────────────────

const labelLayer = $('labels');
const remotes = new Map<number, RemoteSailor>();
takeBerth(false);
let netStatus: 'connecting' | 'online' | 'offline' | 'full' = 'offline';
let seaName = '';

function addRemote(info: SailorInfo) {
  if (info.id === myId || remotes.has(info.id)) return;
  const r = new RemoteSailor(info.id, info.name, info.look, labelLayer);
  remotes.set(info.id, r);
  scene.add(r.ship.group, r.ship.wakeObject, r.character.root);
  if (info.state) r.push(info.state);
}
function removeRemote(id: number) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.ship.group, r.ship.wakeObject, r.character.root);
  r.dispose();
  remotes.delete(id);
}

const link = new SeaLink({
  welcome(id, code, clock, dms, sailors) {
    myId = id;
    myRef.id = id;
    dayMs = dms;
    clockBase = clock;
    clockAt = performance.now();
    seaName = code;
    for (const r of [...remotes.keys()]) removeRemote(r);
    for (const s of sailors) addRemote(s);
    social.clearLog();
    // Now that we can see the harbour, move off a berth someone else already holds.
    if (berthAt && Math.hypot(myShip.state.x - berthAt.x, myShip.state.z - berthAt.z) < 1 && playing) {
      takeBerth(BERTHS.some((b) => b.heading !== 0 && b.x === berthAt!.x && b.z === berthAt!.z));
    }
  },
  join(info) { addRemote(info); toast(`${info.name}`, 'A sail on the horizon', 3500); },
  leave(id) { removeRemote(id); },
  chat(line) { social.add(line); },
  friends() { void social.refresh(); },
  sharks(list) { sharks.receive(list); },
  sharkEvents(list) { sharks.apply(list); },
  monsters(list) { monsters.receive(list); },
  monsterEvents(list) { monsters.apply(list); },
  states(list: [number, SailorState][]) {
    for (const [id, s] of list) if (id !== myId) remotes.get(id)?.push(s);
  },
  look(id, l, name) { remotes.get(id)?.setLook(l, name); },
  shot(o, d) {
    const at = new THREE.Vector3(o[0], o[1], o[2]);
    cannonade.fire(at, new THREE.Vector3(d[0], d[1], d[2]), false);
    if (at.distanceTo(camera.position) < 260) audio.sfx('cannon');
  },
  patch(k) { mendHole(k); },
  emote(id, e) {
    const r = remotes.get(id);
    if (r && e === 'wave') r.wave = 2.5;
  },
  status(s) { netStatus = s; },
  clock(c) {
    // Gently correct drift.
    const now = seaClock();
    if (Math.abs(now - c) > 2000) { clockBase = c; clockAt = performance.now(); }
  },
});

function lookPayload() {
  return { ...profile.look, ...profile.ship };
}

// ───────────────────────── UI ─────────────────────────

const input = new Input(canvas);
const audio = new SeaAudio();
const hud = $('hud');
const titleEl = $('title');
const menuEl = $('menu');
let playing = false;
let photo = false;
let idleTimer = 0;

const nameInput = $<HTMLInputElement>('name');
const seaInput = $<HTMLInputElement>('sea-code');
nameInput.value = profile.name;
seaInput.value = params.get('sea') || profile.sea;
let lastCustomize = -1e9;
const customizer = buildCustomizer($('custom'), profile, () => { applyProfile(); persist(); lastCustomize = performance.now(); }, (t) => focusOn(t));
$('randomize').onclick = () => customizer.randomize();
$('set-sail').onclick = () => setSail();
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') setSail(); });

/** An account is required to play, so progress is never lost. `?offline=1` skips it for testing. */
const needAccount = params.get('offline') !== '1';
function setSail() {
  if (needAccount && !account.signedIn) {
    $('acct-msg').textContent = 'Log in or create an account to set sail.';
    $<HTMLInputElement>('acct-user').focus();
    return;
  }
  profile.name = nameInput.value.trim() || 'Sailor';
  profile.sea = seaInput.value.trim().toUpperCase();
  persist();
  audio.start();
  titleEl.classList.add('hidden');
  hud.classList.remove('hidden');
  input.enabled = true;
  playing = true;
  if (save.quest.step === 0 && !save.quest.skipped) {
    // A first voyage starts on the east pier, by the harbourmaster, with your sloop alongside.
    moorAtPier();
    player.standAt(new THREE.Vector3(PIER_X - 0.6, HAVEN_PIERS.top, HM_POS.z - 5), Math.atan2(-(HM_POS.x - PIER_X + 0.6), -5));
    player.camPitch = -0.18;
  } else {
    player.board(myRef, 0.6, 2.2);
    player.camYaw = 0.5;
    player.camPitch = -0.2;
  }
  if (params.get('offline') !== '1') link.connect(profile.name, lookPayload(), profile.sea);
  toast('Tidehaven', 'The Shallows', 4500);
  $('help-tip').classList.add('pulse');
  window.setTimeout(() => $('help-tip').classList.remove('pulse'), 12000);
  discovered.add('Tidehaven');
  saveDiscovered();
}

// Discovered islands: a first collection.
const discovered = new Set<string>(save.discovered);
function saveDiscovered() { save.discovered = [...discovered]; persist(); }

let toastTimer = 0;
function toast(big: string, small: string, ms = 4000) {
  const el = $('toast');
  el.innerHTML = `<div class="small">${small}</div><div class="big">${big.replace(/[<>&]/g, '')}</div>`;
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
}

function openMenu(open: boolean) {
  menuEl.classList.toggle('hidden', !open);
  input.enabled = !open && playing;
  if (open) {
    input.release();
    renderQuestMenu();
    void social.refresh();
    const list = $('discovered');
    list.innerHTML = '';
    const found = ISLANDS.filter((i) => discovered.has(i.name));
    for (const i of found) { const li = document.createElement('li'); li.textContent = i.name; list.appendChild(li); }
    const left = ISLANDS.length - found.length;
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = left ? `${left} more island${left > 1 ? 's' : ''} to find` : 'Every island found!';
    list.appendChild(li);
    const best = $('bestiary');
    best.innerHTML = '';
    const ALL = ['Reef darter', 'Silverscale', 'Sunfin', 'Shellback crab', 'Fangfin'];
    for (const name of ALL) {
      const n = save.bestiary[name];
      const b = document.createElement('li');
      b.textContent = n ? `${name} · caught ${n}` : '???';
      if (!n) b.className = 'none';
      best.appendChild(b);
    }
    const sat = $('satchel-list');
    sat.innerHTML = '';
    const items = Object.entries(save.items).filter(([, n]) => n > 0);
    for (const [id, n] of items) { const e = document.createElement('li'); e.textContent = `${ITEMS[id].name} x${n}`; sat.appendChild(e); }
    const g = document.createElement('li');
    g.className = 'none';
    g.textContent = `${save.gold} gold in your purse${items.length ? ` · satchel worth ${satchelValue(save)} at Marrow's stall in Dawnwatch` : ''}`;
    sat.appendChild(g);
  }
}
$('menu-close').onclick = () => openMenu(false);
window.addEventListener('keydown', (e) => {
  if (!playing) return;
  if (social.typing) return;
  if (e.code === 'Enter' && !talking() && !panelOpen()) { e.preventDefault(); social.open(); return; }
  if (talking()) {
    if (['KeyE', 'Space', 'Enter'].includes(e.code)) { e.preventDefault(); nextTalk(); }
    return;
  }
  if (!chartEl.classList.contains('hidden')) {
    if (['Escape', 'Tab', 'KeyM'].includes(e.code)) { e.preventDefault(); openChart(false); }
    return;
  }
  if (!tradeEl.classList.contains('hidden') || !boardEl.classList.contains('hidden')) {
    if (e.code === 'Escape' || e.code === 'Tab' || e.code === 'KeyE') { e.preventDefault(); openTrade(false); openBoard(false); }
    return;
  }
  if (e.code === 'Tab') { e.preventDefault(); openMenu(menuEl.classList.contains('hidden')); }
  if (e.code === 'Escape') openMenu(menuEl.classList.contains('hidden'));
});
// Esc while the pointer is locked only unlocks it (the browser eats the key), so treat
// losing the lock during play as a request for the menu, the way most games pause.
document.addEventListener('pointerlockchange', () => {
  if (playing && !document.pointerLockElement && !panelOpen() && blackoutT <= 0) openMenu(true);
});
/** Any screen over the game (menu, trade, notice board, chart, a conversation). */
function panelOpen() {
  return ['menu', 'trade', 'board', 'talk', 'chart'].some((id) => !$(id).classList.contains('hidden'));
}
const resButtons = [...document.querySelectorAll<HTMLButtonElement>('#res-seg button')];
function setRes(h: number) {
  resHeight = h;
  localStorage.setItem('soa.res', String(h));
  resButtons.forEach((b) => b.classList.toggle('on', Number(b.dataset.res) === h));
  onResize();
}
resButtons.forEach((b) => (b.onclick = () => setRes(Number(b.dataset.res))));
// Graphics: Pretty draws sun shadows; Fast skips them (the costliest extra pass) for
// slower laptops. Auto starts pretty and drops to fast if frames stay slow.
type Gfx = 'auto' | 'fast' | 'pretty';
let gfx: Gfx = (['auto', 'fast', 'pretty'] as const).find((g) => g === localStorage.getItem('soa.gfx')) ?? 'auto';
let gfxFast = false;
const gfxButtons = [...document.querySelectorAll<HTMLButtonElement>('#gfx-seg button')];
function setFast(fast: boolean) {
  if (fast === gfxFast) return;
  gfxFast = fast;
  sunLight.castShadow = !fast;
  // Lit materials compile shadow code in or out: let them rebuild once.
  scene.traverse((o) => { const m = (o as THREE.Mesh).material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true)); });
}
function setGfx(g: Gfx) {
  gfx = g;
  localStorage.setItem('soa.gfx', g);
  gfxButtons.forEach((b) => b.classList.toggle('on', b.dataset.gfx === g));
  setFast(g === 'fast');
  slowFor = 0;
}
gfxButtons.forEach((b) => (b.onclick = () => setGfx(b.dataset.gfx as Gfx)));
let slowFor = 0, frameAvg = 1 / 60;
/** Auto graphics: watch the frame time while sailing and ease off if it stays slow. */
function watchFrames(dt: number) {
  if (gfx !== 'auto' || gfxFast || !playing || document.hidden) return;
  frameAvg += (dt - frameAvg) * 0.05;
  slowFor = frameAvg > 1 / 40 ? slowFor + dt : 0;
  if (slowFor > 5) {
    setFast(true);
    toast('Graphics eased', 'Shadows off to keep things smooth. Change it under Esc · Settings.', 5000);
  }
}
$<HTMLInputElement>('volume').oninput = (e) => {
  audio.volume = Number((e.target as HTMLInputElement).value) / 100;
  audio.toggleMute(); audio.toggleMute();
};

// Compass strip.
const strip = $('compass-strip');
{
  const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  let html = '';
  for (let d = -360; d < 720; d += 15) {
    const n = names[((d % 360) + 360) % 360];
    html += n ? `<span class="major">${n}</span>` : '<span>·</span>';
  }
  strip.innerHTML = html;
}
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compassName = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

function onResize() {
  const { aspect } = pipeline.resize(resHeight);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
setRes(resHeight);
setGfx(gfx);


// ───────────────────────── saving & accounts ─────────────────────────

const account = new Account();
link.token = () => account.sessionToken;
const social = new Social(account, (m) => link.send(m), {
  focus(on) {
    input.enabled = !on && playing && !panelOpen();
    if (on) input.release();
  },
  toast: (a, b) => toast(a, b, 5000),
  feed: (t) => feed(t, 'new'),
});
function persist() {
  saveLocal(save);
  account.queue(save);
}
/** Take on a save from the server, keeping the same objects the game already points at. */
function adoptSave(raw: SaveData) {
  const n = normalize(raw, defaults);
  Object.assign(save.look, n.look);
  Object.assign(save.ship, n.ship);
  const { look: _l, ship: _s, ...rest } = n;
  void _l; void _s;
  Object.assign(save, rest);
  discovered.clear();
  for (const d of save.discovered) discovered.add(d);
  nameInput.value = save.name;
  if (!params.get('sea')) seaInput.value = save.sea;
  customizer.refresh();
  applyProfile();
  applyUpgrades();
  saveLocal(save);
}

// ───────────────────────── the deep, the hunt, the trade ─────────────────────────

const feedEl = $('feed');
function feed(text: string, cls = '') {
  const d = document.createElement('div');
  d.textContent = text;
  if (cls) d.className = cls;
  feedEl.appendChild(d);
  while (feedEl.children.length > 6) feedEl.firstChild?.remove();
  window.setTimeout(() => d.remove(), 4500);
}
function addItem(id: string, n = 1) {
  save.items[id] = (save.items[id] ?? 0) + n;
  feed(`+${n} ${ITEMS[id]?.name ?? id}`);
}
function logBestiary(name: string) {
  const first = !save.bestiary[name];
  save.bestiary[name] = (save.bestiary[name] ?? 0) + 1;
  if (first) { feed(`New in the bestiary: ${name}`, 'new'); }
}

const underwater = new Underwater({
  pearl() { addItem('pearl'); audio.sfx('pearl'); persist(); questEvent('treasure'); },
  chest(site: WreckSite) {
    const gold = Math.floor((site.tier === 1 ? 40 : site.tier === 2 ? 100 : 190) * (0.8 + Math.random() * 0.5));
    save.gold += gold;
    feed(`+${gold} gold`, 'gold');
    addItem('trinket', site.tier === 3 ? 1 : site.tier);
    if (site.tier === 3) addItem('relicShard');
    save.looted[site.name] = Date.now();
    audio.sfx('chest');
    toast(site.name, 'Treasure recovered', 3500);
    persist();
    questEvent('treasure');
  },
}, save.looted);
scene.add(underwater.group);

const creatures = new Creatures(underwater.reefSpots);
scene.add(creatures.group);

// The Fangfins are shared: the sea server runs them for everyone in the sea.
const sharks = new Sharks({
  send: (m) => link.send(m),
  myId: () => (link.online ? myId : 0),
  online: () => link.online,
  onTell: (p) => { if (p.distanceTo(camera.position) < 40) audio.sfx('tell'); },
  onBite: (dmg) => { player.hurt(dmg); audio.sfx('bite'); },
  onHit: () => {},
  onKill: (mine, p) => { if (mine || p.distanceTo(camera.position) < 60) audio.sfx('kill'); },
  onLoot: (items, bestiary) => {
    for (const id of items) addItem(id);
    logBestiary(bestiary);
    audio.sfx('catch');
    persist();
  },
});
scene.add(sharks.group);

// The great sea monsters, shared like the sharks: a whole crew fights the same beast.
const warnEl = $('warn'), flareEl = $('flare'), inkEl = $('ink');
let warnT = 0;
const monsters = new Monsters({
  send: (m) => link.send(m),
  myId: () => (link.online ? myId : 0),
  online: () => link.online,
  onTell: (name, attack, p) => {
    if (p.distanceTo(player.world) > 70) return;
    warnEl.textContent = `${name} · ${attack}`;
    warnEl.classList.add('on');
    warnT = 1.6;
    audio.sfx('tell');
  },
  onHurt: (dmg) => { player.hurt(dmg); audio.sfx('bite'); },
  onRam: (dmg) => { if (player.ship === myRef) { damageHull(dmg); springPlank(); } },
  onFlare: (p) => {
    if (p.distanceTo(player.world) > 40) return;
    flareEl.classList.remove('on');
    void flareEl.offsetWidth;
    flareEl.classList.add('on');
  },
  onInk: (p) => {
    if (p.distanceTo(player.world) > 16) return;
    inkEl.classList.remove('on');
    void inkEl.offsetWidth;
    inkEl.classList.add('on');
  },
  onStruck: (mine, exposed) => { if (mine && exposed) feed('A telling strike! (double damage)', 'gold'); },
  onStagger: (mine, name, p) => {
    if (mine || p.distanceTo(camera.position) < 120) { feed(`${name} reels from the shot! Its attack is broken.`, 'gold'); audio.sfx('strike'); }
  },
  onKill: (mine, name, p) => {
    if (mine || p.distanceTo(camera.position) < 90) { audio.sfx('kill'); feed(`${name} is slain!`, 'new'); }
  },
  onLoot: (items, bestiary) => {
    for (const id of items) addItem(id);
    logBestiary(bestiary);
    audio.sfx('catch');
    persist();
  },
});
scene.add(monsters.group);
const bossEl = $('boss'), bossName = $('boss-name'), bossBar = $('boss-bar');
const huntTargets = () => [...creatures.targets, ...sharks.targets, ...monsters.targets];

// The ships' guns: round shot in flight, smoke and splashes.
const cannonade = new Cannonade();
scene.add(cannonade.group);
cannonade.onHit = (killed) => audio.sfx(killed ? 'kill' : 'strike');
cannonade.onSplash = (at) => { if (at.distanceTo(camera.position) < 120) audio.sfx('splash'); };

const harpoon = new Harpoon();
scene.add(harpoon.root);
harpoon.onThrow = () => audio.sfx('throw');
harpoon.onStrike = (killed) => audio.sfx(killed ? 'kill' : 'strike');
harpoon.onCatch = (c) => {
  for (const id of c.items) addItem(id);
  logBestiary(c.bestiary);
  audio.sfx('catch');
  persist();
  questEvent('catch');
};

function applyUpgrades() {
  player.maxOxygen = upgradeValue(save, 'lungs');
  player.oxygen = Math.min(player.oxygen, player.maxOxygen);
  player.maxDepth = upgradeValue(save, 'suit');
  player.swimBoost = upgradeValue(save, 'fins');
  harpoon.damage = upgradeValue(save, 'harpoon');
  harpoon.range = upgradeValue(save, 'line');
  // Food buffs, and the ship: rigging speeds it up, a badly holed hull slows it.
  if (buffActive('air')) player.maxOxygen *= 1.4;
  if (buffActive('swift')) player.swimBoost *= 1.25;
  player.regenMul = buffActive('regen') ? 3 : 1;
  const hull = 1 - Math.min(save.hullDamage, maxHull()) / maxHull();
  myShip.speedMul = upgradeValue(save, 'rig') * (hull < 0.5 ? 0.55 + hull * 0.9 : 1);
  renderBuffs();
}
applyUpgrades();
player.oxygen = player.maxOxygen;

// Marrow the trader keeps a stall in Dawnwatch village, by the dock.
// Marrow's stall stands on dry sand near the dock's foot.
const TRADER = new THREE.Vector3(9, 0, VILLAGE.z + 6);
{
  // First spot south of the village that is low enough, with dry sand in front of the counter.
  const fx = Math.sin(0.35) * 2.6, fz = Math.cos(0.35) * 2.6;
  for (let z = VILLAGE.z + 6; z < VILLAGE.z + 30; z += 0.5) {
    if (terrainHeight(TRADER.x, z) <= 2.6 && terrainHeight(TRADER.x + fx, z + fz) >= 0.8) { TRADER.z = z; break; }
  }
  TRADER.y = terrainHeight(TRADER.x, TRADER.z);
  const stall = new THREE.Group();
  stall.position.copy(TRADER);
  stall.rotation.y = 0.35;
  const wood = toonMaterial({ color: '#8a6a44' });
  const dark = toonMaterial({ color: '#5a4430' });
  const cloth = toonMaterial({ color: '#c84a3a' });
  const cloth2 = toonMaterial({ color: '#f2ece0' });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = true;
    stall.add(b);
    return b;
  };
  box(4.4, 1.1, 1.2, 0, 0.55, 1.2, wood);
  box(4.6, 0.12, 1.4, 0, 1.15, 1.2, dark);
  for (const x of [-2.1, 2.1]) for (const z of [0.6, -1.2]) box(0.16, 3.2, 0.16, x, 1.6, z, dark);
  for (let k = 0; k < 6; k++) box(0.75, 0.08, 2.4, -1.9 + k * 0.76, 3.25 + (k % 2) * 0.04, -0.2, k % 2 ? cloth : cloth2).rotation.x = -0.25;
  // Wares: a fish on a hook, a crate, barrels, a sign.
  box(0.8, 0.6, 0.6, 1.4, 1.5, 1.2, toonMaterial({ color: '#7a5c3c' }));
  const fish = new THREE.Mesh(new THREE.OctahedronGeometry(0.3, 0), toonMaterial({ color: '#3fb6ff' }));
  fish.scale.set(0.4, 0.5, 1.1);
  fish.position.set(-1.6, 2.4, 1.0);
  stall.add(fish);
  for (const [x, z] of [[-3, 1.4], [-3.2, 0.3]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.1, 8), wood);
    b.position.set(x, 0.55, z);
    stall.add(b);
  }
  const sign = box(1.6, 0.6, 0.08, 0, 3.9, 0.9, cloth2);
  sign.rotation.x = -0.1;
  scene.add(stall);
  addBoxSolid(TRADER.x + Math.sin(0.35) * 1.2, TRADER.z + Math.cos(0.35) * 1.2, 4.6, 1.4, 0.35, TRADER.y - 1, TRADER.y + 1.2);
  addCircle(TRADER.x - 3, TRADER.z + 1, 0.6, TRADER.y - 1, TRADER.y + 1.2);
}
const marrow = new Character({ skin: 3, hair: 5, beard: 1, coat: 3, pants: 6, sash: 0, hat: 1, hatColor: 0 });
marrow.root.position.set(TRADER.x, TRADER.y, TRADER.z);
marrow.root.rotation.y = 0.35 + Math.PI;
scene.add(marrow.root);
addCircle(TRADER.x, TRADER.z, 0.5, TRADER.y - 1, TRADER.y + 2);

// Tidehaven's keepers, one at each 'npc:' spot the buildings mark. A spot's facing is the
// model's yaw (0 looks toward -Z), so they face their counters.
const doorFolk: { x: number; z: number }[] = [];
const townsfolk = town.spots.filter((sp) => sp.id.startsWith('npc:')).map((sp, k) => {
  const r = (n: number, salt: number) => (k * 7 + salt * 13 + sp.id.length) % n;
  const c = new Character({ skin: r(6, 1), hair: r(7, 2), beard: r(2, 3), coat: r(19, 4), pants: r(19, 5), sash: r(19, 6), hat: r(6, 7), hatColor: r(19, 8), style: r(7, 9), outfit: r(8, 10), accent: r(19, 11) });
  c.root.position.copy(sp.pos);
  c.root.rotation.y = sp.facing;
  scene.add(c.root);
  addCircle(sp.pos.x, sp.pos.z, 0.45, sp.pos.y - 1, sp.pos.y + 2);
  const info = KEEPERS[`${sp.piece}/${sp.id}`];
  // A speech bubble with their name, shown when you walk up to them.
  const bubble = document.createElement('div');
  bubble.className = 'speech hidden';
  labelLayer.appendChild(bubble);
  return { c, spot: sp, info, bubble, near: false, sayT: 0 };
});
const bardSpot = town.spots.find((sp) => sp.id === 'npc:bard');
// The bard's fiddle (tucked under his chin, neck out to his left hand) and bow (in his right).
const fiddle = new THREE.Group(), bow = new THREE.Group();
{
  const wood = toonMaterial({ color: '#a0522d' }), dark = toonMaterial({ color: '#2a1a12' }), hair = toonMaterial({ color: '#efe6d0' });
  const box = (g: THREE.Group, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o);
  };
  // Built along +Z from the chin rest.
  box(fiddle, wood, 0.2, 0.07, 0.16, 0, 0, 0.08); // lower bout
  box(fiddle, wood, 0.15, 0.07, 0.08, 0, 0, 0.19); // waist
  box(fiddle, wood, 0.18, 0.07, 0.12, 0, 0, 0.28); // upper bout
  box(fiddle, dark, 0.04, 0.04, 0.26, 0, 0.04, 0.42); // fingerboard and neck
  box(fiddle, dark, 0.05, 0.06, 0.06, 0, 0.03, 0.57); // scroll
  box(fiddle, dark, 0.02, 0.05, 0.02, 0, 0.06, 0.2); // bridge
  // From under the chin toward where the left hand holds the neck.
  const chin = new THREE.Vector3(-0.1, 1.44, -0.2), hand = new THREE.Vector3(-0.66, 1.5, -0.5);
  fiddle.position.copy(chin);
  fiddle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), hand.sub(chin).normalize());
  fiddle.rotateZ(-0.5); // tilted, the way it sits on the shoulder
  // The bow: a long thin stick and its hair, held across the strings.
  box(bow, dark, 0.66, 0.02, 0.02, 0.3, 0, 0);
  box(bow, hair, 0.6, 0.01, 0.01, 0.3, -0.035, 0);
  bow.position.set(0, -0.62, -0.02);
}
/** Turn the bow, in the sawing hand, so it always crosses the strings by the bridge. */
const BOW_X = new THREE.Vector3(1, 0, 0), BRIDGE = new THREE.Vector3(0, 0.07, 0.17);
const bowFrom = new THREE.Vector3(), bowTo = new THREE.Vector3(), bowQ = new THREE.Quaternion();
function aimBow(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  bow.getWorldPosition(bowFrom);
  fiddle.localToWorld(bowTo.copy(BRIDGE));
  const dir = bowTo.sub(bowFrom).normalize().applyQuaternion(bow.parent!.getWorldQuaternion(bowQ).invert());
  bow.quaternion.setFromUnitVectors(BOW_X, dir);
}
const tavernLot = HAVEN_LOTS.find((l) => l.id === 'tavern')!;

// Strollers, dockhands, the fisher, the lamplighter, the tavern crowd and the rushes, all
// worked out from the shared sea clock so everyone sees the same town.
const folk = new Folk({ dayMs, spots: town.spots });
scene.add(folk.group);
folk.onRush = (kind) => { if (safeAt(player.world.x, player.world.z)) feed(RUSH_TEXT[kind], 'new'); };

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** What a keeper says as you walk up. */
function keeperLine(spot: TownSpot, info: { lines: string[] }, clock: number, dayT: number): string {
  if (spot.id === 'npc:barkeep') {
    const r = monsters.rumour(spot.pos);
    if (!r) return 'Quiet seas. Every beast out there has been put down. For now.';
    // -z is north on the chart.
    const dir = WINDS[Math.round(((Math.atan2(r.dx, -r.dz) / (Math.PI * 2)) * 8 + 8)) % 8];
    const far = r.dist < 400 ? 'not far' : r.dist < 900 ? 'a fair sail' : 'a long way';
    return `Word is ${r.name}, ${r.title}, stirs ${far} ${dir} of here. Keep your harpoon close.`;
  }
  if (spot.id === 'npc:bard' && bardPlaying(clock, dayT)) return `This one's "${tuneAt(Math.floor(clock / TUNE_MS)).name}". Stamp along!`;
  return info.lines[Math.floor(Math.random() * info.lines.length)];
}

// Reefs and rocks scrape the hull (not in a safe harbour); the shipwright mends it.
myShip.onScrape = (speed) => damageHull(Math.round(speed * 2.5));
function damageHull(points: number, quiet = false) {
  if (safeAt(myShip.state.x, myShip.state.z)) return;
  const before = save.hullDamage;
  save.hullDamage = Math.min(maxHull(), save.hullDamage + points);
  if (save.hullDamage === before) return;
  if (!quiet) audio.sfx('strike');
  const left = maxHull() - save.hullDamage;
  if (left <= maxHull() * 0.5 && before < maxHull() * 0.5) feed('The hull is holed: she sails slow. A shipwright can mend her.', 'new');
  applyUpgrades();
  persist();
}

// Sprung planks: a monster's blow opens one, the sea comes in through it until someone
// kneels and mends it. (Kept on the ship, not in the save: a shipwright's repair or a
// fresh voyage starts with a tight deck.)
let leakT = 0, patchT = 0;
function springPlank() {
  if (safeAt(myShip.state.x, myShip.state.z)) return;
  const shut = HOLE_SPOTS.map((_, k) => k).filter((k) => !(myShip.holes & (1 << k)));
  if (shut.length <= HOLE_SPOTS.length - 4) { feed('The hull groans!', 'new'); return; }
  myShip.holes |= 1 << shut[Math.floor(Math.random() * shut.length)];
  feed('A plank has sprung! Mend it before she fills.', 'new');
}
function mendHole(k: number) {
  if (!(myShip.holes & (1 << k))) return;
  myShip.holes &= ~(1 << k);
  audio.sfx('buy');
  feed(myShip.holes ? 'Plank mended. More to do!' : 'Plank mended. She is tight again.', 'gold');
}

/** Counters and boards in Tidehaven: what 'E' does at each 'use:' spot. */
const townUses = town.spots.filter((sp) => sp.id.startsWith('use:')).map((sp) => {
  const shop = sp.id === 'use:bar' ? 'tavern' : sp.id === 'use:repair' ? 'shipwright' : sp.id === 'use:shop' ? sp.piece : '';
  const label = shop ? `E  ${SHOPS[shop]?.title ?? 'trade'}` : sp.id === 'use:board' ? 'E  read the notice board' : '';
  return { spot: sp, shop, label };
}).filter((u) => u.label && (!u.shop || SHOPS[u.shop]));

const boardEl = $('board');
function openBoard(open: boolean) {
  boardEl.classList.toggle('hidden', !open);
  input.enabled = !open && playing;
  if (open) { input.release(); questEvent('board'); }
}
$('board-close').onclick = () => openBoard(false);

const tradeEl = $('trade');
let shopId = 'marrow';
function openTrade(open: boolean, id = shopId) {
  shopId = id;
  tradeEl.classList.toggle('hidden', !open);
  input.enabled = !open && playing;
  if (open) { input.release(); renderTrade(); questEvent(`shop:${id}`); }
}
/** What this keeper pays for one of an item, or 0 if they don't buy it. */
function offer(shop: ShopDef, id: string): number {
  const b = shop.buys;
  if (!b || (b.items !== 'all' && !b.items.includes(id))) return 0;
  return Math.round((ITEMS[id]?.value ?? 0) * b.rate * (buffActive('luck') ? 1.1 : 1));
}
function maxHull() { return upgradeValue(save, 'hull'); }
function renderTrade() {
  const shop = SHOPS[shopId] ?? SHOPS.marrow;
  $('trade-title').textContent = shop.title;
  $('trade-kicker').textContent = shop.kicker;
  const sell = $('sell-list');
  sell.innerHTML = '';
  $('sell-col').classList.toggle('hidden', !shop.buys);
  const entries = Object.entries(save.items).filter(([id, n]) => n > 0 && offer(shop, id) > 0);
  if (!entries.length) sell.innerHTML = `<tr><td class="empty">${Object.keys(save.items).length ? 'Nothing this keeper wants. Try another stall.' : 'Your satchel is empty. Hunt, dive, and come back.'}</td></tr>`;
  let total = 0;
  for (const [id, n] of entries) {
    const def = ITEMS[id];
    const g = offer(shop, id) * n;
    total += g;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td title="${def.blurb}">${def.name}</td><td class="n">x${n}</td><td class="v">${g} g</td><td></td>`;
    const b = document.createElement('button');
    b.textContent = 'Sell';
    b.style.cssText = 'font-size:11px;padding:2px 6px';
    b.onclick = () => sellItems([id]);
    tr.lastElementChild!.appendChild(b);
    sell.appendChild(tr);
  }
  const all = $<HTMLButtonElement>('sell-all');
  all.disabled = !entries.length;
  all.textContent = entries.length ? `Sell everything (${total} gold)` : 'Sell everything';
  all.onclick = () => sellItems(entries.map(([id]) => id));

  const ups = $('upgrade-list');
  ups.innerHTML = '';
  $('buy-head').textContent = shop.foods ? 'Menu' : shop.repair ? 'Yard' : 'Gear';
  $('buy-col').classList.toggle('hidden', !shop.upgrades && !shop.foods && !shop.repair);
  const row = (title: string, sub: string, label: string, enabled: boolean, onBuy: () => void, tip = '') => {
    const div = document.createElement('div');
    div.className = 'upgrade';
    div.innerHTML = `<b title="${tip}">${title}</b><span class="lvl">${sub}</span>`;
    const b = document.createElement('button');
    b.textContent = label;
    b.disabled = !enabled;
    b.onclick = onBuy;
    div.appendChild(b);
    ups.appendChild(div);
  };
  if (shop.repair) {
    const dmg = Math.min(save.hullDamage, maxHull());
    const cost = Math.ceil(dmg * REPAIR_PER_POINT);
    row('Mend the hull', `Hull ${maxHull() - dmg} / ${maxHull()}`, dmg ? `Repair ${cost} g` : 'Sound', dmg > 0 && save.gold >= cost, () => {
      save.gold -= cost;
      save.hullDamage = 0;
      myShip.holes = 0;
      applyUpgrades();
      audio.sfx('buy');
      feed('Hull mended', 'new');
      persist();
      renderTrade();
    });
  }
  for (const id of shop.upgrades ?? []) {
    const def = UPGRADES[id];
    const lvl = save.upgrades[id] ?? 0;
    const next = def.levels[lvl + 1];
    row(def.name, `${def.levels[lvl].label}${next ? ` → ${next.label}` : ' (best)'}`, next ? `Buy ${next.price} g` : 'Owned', !!next && save.gold >= next.price, () => {
      if (!next || save.gold < next.price) return;
      save.gold -= next.price;
      save.upgrades[id] = lvl + 1;
      applyUpgrades();
      audio.sfx('buy');
      feed(`${def.name}: ${next.label}`, 'new');
      persist();
      renderTrade();
    }, def.blurb);
  }
  for (const id of shop.foods ?? []) {
    const f = FOODS[id];
    const what = [f.heal ? `+${f.heal} health` : '', ...f.buffs.map((b) => `${BUFFS[b].name} ${f.minutes} min`)].filter(Boolean).join(', ');
    row(f.name, what, `Buy ${f.price} g`, save.gold >= f.price, () => eat(id), f.blurb);
  }
  $('trade-gold').textContent = String(save.gold);
}
function sellItems(ids: string[]) {
  const shop = SHOPS[shopId] ?? SHOPS.marrow;
  let g = 0;
  for (const id of ids) {
    const n = save.items[id] ?? 0;
    const each = offer(shop, id);
    if (!n || !each) continue;
    g += each * n;
    delete save.items[id];
  }
  if (!g) return;
  save.gold += g;
  audio.sfx('coin');
  feed(`+${g} gold`, 'gold');
  persist();
  renderTrade();
  if (shopId === 'marrow') questEvent('sell:marrow');
}
function buffActive(id: BuffId) { return (save.buffs[id] ?? 0) > Date.now(); }
function eat(id: string) {
  const f = FOODS[id];
  if (!f || save.gold < f.price) return;
  save.gold -= f.price;
  if (f.heal) player.health = Math.min(100, player.health + f.heal);
  for (const b of f.buffs) save.buffs[b] = Math.max(save.buffs[b] ?? 0, Date.now()) + f.minutes * 60_000;
  applyUpgrades();
  audio.sfx('buy');
  feed(`${f.name}${f.buffs.length ? ': ' + f.buffs.map((b) => BUFFS[b].name).join(', ') : ''}`, 'new');
  persist();
  renderTrade();
  questEvent('eat');
}
$('trade-close').onclick = () => openTrade(false);

/** Black out, then wake aboard your ship. The sea keeps some of what you carried. */
let blackoutT = 0;
function blackOut() {
  blackoutT = 3;
  $('blackout').classList.add('on');
  input.release();
  input.enabled = false;
}
function wakeUp() {
  $('blackout').classList.remove('on');
  let lost = 0;
  for (const [id, n] of Object.entries(save.items)) {
    const l = Math.floor(n * 0.3 + Math.random() * 0.7);
    if (l > 0) { save.items[id] = n - l; lost += l; if (!save.items[id]) delete save.items[id]; }
  }
  player.revive(myRef);
  input.enabled = playing;
  toast('You come to on deck', lost ? `The sea kept ${lost} thing${lost > 1 ? 's' : ''} from your satchel` : 'Coughing up seawater', 4500);
  persist();
}

// ───────────────────────── loop ─────────────────────────

const sunDir = new THREE.Vector3();
const underColor = new THREE.Color();
const moonDir = new THREE.Vector3();
const tmp = new THREE.Vector3();
const shipRefs = (): ShipRef[] => {
  const list: ShipRef[] = [myRef];
  for (const r of remotes.values()) if (r.hasState) list.push({ id: r.id, ship: r.ship, mine: false });
  return list;
};
let last = performance.now();
let sendAcc = 0;
let titleT = 0;
let phaseName = '';

// ───────────────────────── the starter voyage ─────────────────────────

// Wenna Cole, the harbourmaster, keeps the east pier, with the new captain's sloop tied up
// alongside its end (bow out to sea), so a first voyage starts on the pier.
const PIER_X = HUB.x + HAVEN_PIERS.xs[1];
const HM_POS = new THREE.Vector3(PIER_X + 1.0, HAVEN_PIERS.top, HUB.z + 96);
const harbourmaster = new Character({ skin: 1, hair: 4, beard: 0, coat: 5, pants: 2, sash: 3, hat: 2, hatColor: 2, style: 2 });
harbourmaster.root.position.copy(HM_POS);
harbourmaster.root.rotation.y = -Math.PI / 2;
scene.add(harbourmaster.root);
addCircle(HM_POS.x, HM_POS.z, 0.45, HM_POS.y - 1, HM_POS.y + 2);
const hmBubble = document.createElement('div');
hmBubble.className = 'speech hidden';
labelLayer.appendChild(hmBubble);
let hmSayT = 0;
const HM_LINES = [
  'Mind the bollards, captain. And the gulls.',
  'Fair winds today. Or foul ones. I only keep the ledger.',
  'Every ship in and out of Tidehaven goes in my book.',
  'Bring me any old pages you find down there. I pay fair.',
];

function moorAtPier() { takeBerth(true); }

// What each objective points at.
const spotOf = (pred: (sp: TownSpot) => boolean) => town.spots.find(pred)?.pos.clone() ?? new THREE.Vector3(HUB.x, HUB.ground, HUB.z);
const GULLWING = WRECKS.find((w) => w.name === 'The Gullwing')!.pos;
const REEF = (() => {
  let best = new THREE.Vector3(TRADER.x, -3, TRADER.z + 30), bd = Infinity;
  for (const r of underwater.reefSpots) {
    const d = Math.hypot(r.x - TRADER.x, r.z - TRADER.z);
    if (d < bd && d > 15) { bd = d; best = r; }
  }
  return best;
})();
const FOOD_SPOTS = town.spots.filter((sp) => (sp.id === 'use:shop' && (sp.piece === 'stall-food' || sp.piece === 'stall-tea')) || sp.id === 'use:bar').map((sp) => sp.pos);
const TARGETS: Record<QuestTarget, () => THREE.Vector3> = {
  harbourmaster: () => HM_POS,
  ship: () => tmpT.set(myShip.state.x, DECK_Y + 1, myShip.state.z),
  dawnwatch: () => tmpT.set(TRADER.x, 2, TRADER.z + 40),
  marrow: () => TRADER,
  reef: () => REEF,
  gullwing: () => tmpT.set(GULLWING.x, GULLWING.y + 2, GULLWING.z),
  tidehaven: () => tmpT.set(HUB.x, HUB.ground, HUB.z),
  outfitter: (() => { const p = spotOf((sp) => sp.id === 'use:shop' && sp.piece === 'stall-outfitter'); return () => p; })(),
  food: () => FOOD_SPOTS.reduce((a, b) => (a.distanceTo(player.world) < b.distanceTo(player.world) ? a : b), FOOD_SPOTS[0] ?? HM_POS),
  shipwright: (() => { const p = spotOf((sp) => sp.id === 'use:repair'); return () => p; })(),
  board: (() => { const p = spotOf((sp) => sp.id === 'use:board'); return () => p; })(),
};
const tmpT = new THREE.Vector3(), goalV = new THREE.Vector3();

const CHECKS: Record<QuestCheck, () => boolean> = {
  aboard: () => player.ship === myRef,
  atDawnwatch: () => Math.hypot(player.world.x - TRADER.x, player.world.z - TRADER.z) < 75,
  dived: () => player.mode === 'dive' && player.depth >= 5,
  inTidehaven: () => player.mode === 'land' && safeAt(player.world.x, player.world.z) === 'Tidehaven' && Math.hypot(player.world.x - HUB.x, player.world.z - HUB.z) < HUB.r,
};

// The dialogue box: one line at a time, then whatever comes next.
const talkEl = $('talk');
let talkLines: string[] = [], talkAt = 0, talkThen: (() => void) | null = null, talkShownAt = 0;
function showTalk(who: string, lines: string[], then?: () => void) {
  openTrade(false);
  openBoard(false);
  talkLines = lines;
  talkAt = 0;
  talkThen = then ?? null;
  $('talk-who').textContent = who;
  renderTalk();
  talkEl.classList.remove('hidden');
  input.enabled = false;
  input.release();
}
/**
 * A dialogue line as HTML: [W] becomes a key cap, *words* turn gold, and each word fades in
 * a moment after the last, as if spoken. Clicking on finishes the line at once.
 */
function talkHtml(line: string): string {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let k = 0;
  const words = (t: string, cls = '') => esc(t).split(/(\s+)/).map((w) => (/^\s*$/.test(w) ? w : `<span class="w${cls}" style="animation-delay:${(k++ * 0.035).toFixed(3)}s">${w}</span>`)).join('');
  return line.split(/(\[[^\]]+\]|\*[^*]+\*)/).map((part) => {
    if (/^\[[^\]]+\]$/.test(part)) return `<kbd class="w" style="animation-delay:${(k++ * 0.035).toFixed(3)}s">${esc(part.slice(1, -1))}</kbd>`;
    if (/^\*[^*]+\*$/.test(part)) return words(part.slice(1, -1), ' hl');
    return words(part);
  }).join('');
}
function renderTalk() {
  const el = $('talk-line');
  el.classList.remove('shown');
  el.innerHTML = talkHtml(talkLines[talkAt]);
  talkShownAt = performance.now();
  $('talk-step').textContent = talkLines.length > 1 ? `${talkAt + 1} / ${talkLines.length}` : '';
  $('talk-next').textContent = talkAt < talkLines.length - 1 ? 'Go on' : 'Aye';
}
function nextTalk() {
  // A line still appearing: show the rest of it first.
  const el = $('talk-line');
  const spans = el.querySelectorAll('.w');
  const lastDelay = spans.length ? parseFloat((spans[spans.length - 1] as HTMLElement).style.animationDelay) : 0;
  if (!el.classList.contains('shown') && performance.now() - talkShownAt < lastDelay * 1000 + 150) { el.classList.add('shown'); return; }
  if (talkAt < talkLines.length - 1) { talkAt++; renderTalk(); return; }
  talkEl.classList.add('hidden');
  input.enabled = playing;
  const then = talkThen;
  talkThen = null;
  then?.();
}
$('talk-next').onclick = () => nextTalk();
const talking = () => !talkEl.classList.contains('hidden');

const questEl = $('quest'), compassQuest = $('compass-quest');
const goalMark = document.createElement('div');
goalMark.className = 'goal-mark';
labelLayer.appendChild(goalMark);
// Your own ship: a marker over its mast and a tick on the compass whenever you're off it.
const shipMark = document.createElement('div');
shipMark.className = 'ship-mark';
labelLayer.appendChild(shipMark);
const compassShip = $('compass-ship');
const shipV = new THREE.Vector3();

function updateShipMark() {
  const off = playing && !photo && player.ship !== myRef;
  if (!off) { shipMark.style.display = 'none'; compassShip.style.display = 'none'; return; }
  const s = myShip.group.position;
  const dist = Math.hypot(s.x - player.world.x, s.z - player.world.z);
  camera.getWorldDirection(shipV);
  const heading = THREE.MathUtils.radToDeg(Math.atan2(shipV.x, -shipV.z));
  const bearing = THREE.MathUtils.radToDeg(Math.atan2(s.x - player.world.x, -(s.z - player.world.z)));
  const o = ((bearing - heading + 540) % 360) - 180;
  compassShip.style.display = Math.abs(o) < 80 && dist > 6 ? 'block' : 'none';
  compassShip.style.left = `${170 + o * 2}px`;
  shipV.set(s.x, s.y + 18, s.z).project(camera);
  const show = dist > 5 && shipV.z < 1 && Math.abs(shipV.x) < 1.1 && Math.abs(shipV.y) < 1.1;
  shipMark.style.display = show ? '' : 'none';
  if (show) {
    shipMark.style.left = `${(shipV.x * 0.5 + 0.5) * window.innerWidth}px`;
    shipMark.style.top = `${(-shipV.y * 0.5 + 0.5) * window.innerHeight}px`;
    shipMark.textContent = `Your ship${dist > 12 ? ` · ${dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`}` : ''}`;
  }
}

function giveReward(r: NonNullable<Objective['reward']>) {
  if (r.gold) { save.gold += r.gold; feed(`+${r.gold} gold`, 'gold'); }
  if (r.upgrade) {
    const def = UPGRADES[r.upgrade];
    if ((save.upgrades[r.upgrade] ?? 0) < 1) {
      save.upgrades[r.upgrade] = 1;
      feed(`New gear: ${def.name} (${def.levels[1].label})`, 'new');
      applyUpgrades();
    } else {
      save.gold += def.levels[1].price;
      feed(`+${def.levels[1].price} gold (you already had the ${def.name.toLowerCase()})`, 'gold');
    }
  }
}

/** Finish the current objective: reward, say its lines, move on. */
function completeObjective(then?: () => void) {
  const cur = currentQuest(save.quest);
  if (!cur) return;
  const { chapter, obj } = cur;
  if (obj.reward) giveReward(obj.reward);
  save.quest = { step: save.quest.step + 1, n: 0 };
  persist();
  audio.sfx('pearl');
  questEl.classList.remove('done');
  void questEl.offsetWidth;
  questEl.classList.add('done');
  const next = currentQuest(save.quest);
  const announce = () => {
    if (!next) toast('Starter voyage complete', 'Well sailed, captain', 5000);
    else if (next.chapter !== chapter) toast(CHAPTERS[next.chapter].title, 'New chapter', 4000);
    then?.();
  };
  if (obj.say) showTalk(obj.say.who, obj.say.lines, announce);
  else { feed(`Done: ${obj.text}`, 'new'); announce(); }
}

/** Report something that happened. Returns true if it finished an objective (and its lines, if any, are showing). */
function questEvent(ev: string, then?: () => void): boolean {
  const cur = currentQuest(save.quest);
  if (!cur || cur.obj.on !== ev) return false;
  save.quest.n++;
  const need = cur.obj.count ?? 1;
  if (save.quest.n < need) { persist(); feed(`${cur.obj.text}: ${save.quest.n} / ${need}`); return false; }
  completeObjective(then);
  return true;
}

function updateQuest() {
  const cur = playing && !photo ? currentQuest(save.quest) : null;
  questEl.classList.toggle('hidden', !cur);
  if (!cur) { compassQuest.style.display = 'none'; goalMark.style.display = 'none'; return; }
  const { chapter, obj } = cur;
  if (obj.check && !talking() && CHECKS[obj.check]()) { completeObjective(); return; }
  const target = goalV.copy(TARGETS[obj.target]());
  const dist = Math.hypot(target.x - player.world.x, target.z - player.world.z);
  const count = obj.count ? ` (${save.quest.n}/${obj.count})` : '';
  const far = dist > 12 ? `${dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`}` : '';
  questEl.querySelector('.qc')!.textContent = `${CHAPTERS[chapter].title} · ${chapter + 1}/${CHAPTERS.length}`;
  questEl.querySelector('.qo')!.innerHTML = `${obj.text}${count}${far ? `<span class="d">${far}</span>` : ''}`;
  questEl.querySelector('.qh')!.textContent = obj.how ?? '';
  // On the compass: where the goal lies, from where the camera looks.
  camera.getWorldDirection(tmpT);
  const heading = THREE.MathUtils.radToDeg(Math.atan2(tmpT.x, -tmpT.z));
  const bearing = THREE.MathUtils.radToDeg(Math.atan2(target.x - player.world.x, -(target.z - player.world.z)));
  const off = ((bearing - heading + 540) % 360) - 180;
  compassQuest.style.display = Math.abs(off) < 80 && dist > 4 ? 'block' : 'none';
  compassQuest.style.left = `${170 + off * 2}px`;
  // In the world: a marker over the goal, while it's in front of you and not right beside you.
  tmpT.copy(target);
  tmpT.y += 2.6;
  tmpT.project(camera);
  const show = dist > 6 && tmpT.z < 1 && Math.abs(tmpT.x) < 1.1 && Math.abs(tmpT.y) < 1.1;
  goalMark.style.display = show ? '' : 'none';
  if (show) {
    goalMark.style.left = `${(tmpT.x * 0.5 + 0.5) * window.innerWidth}px`;
    goalMark.style.top = `${(-tmpT.y * 0.5 + 0.5) * window.innerHeight}px`;
    goalMark.textContent = far;
  }
}

/** Wenna looks round at sailors near her, and chats when you speak to her. */
function updateHarbourmaster(dt: number) {
  const d = player.world.distanceTo(HM_POS);
  const toYou = Math.atan2(-(player.world.x - HM_POS.x), -(player.world.z - HM_POS.z));
  const want = d < 7 ? toYou : -Math.PI / 2;
  let dy = want - harbourmaster.root.rotation.y;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  harbourmaster.root.rotation.y += dy * Math.min(1, dt * 2.5);
  if (d < 80) harbourmaster.animate(dt, { speed: 0, talk: talking() && $('talk-who').textContent === HARBOURMASTER ? 1 : hmSayT > 0 ? 0.4 : 0, wave: playing && d > 5 && d < 14 && currentQuest(save.quest)?.obj.target === 'harbourmaster' ? 1 : 0 });
  hmSayT = Math.max(0, hmSayT - dt);
  hmBubble.classList.toggle('hidden', hmSayT <= 0 || photo);
  if (hmSayT > 0) {
    tmpT.copy(HM_POS);
    tmpT.y += 2.5;
    tmpT.project(camera);
    if (tmpT.z > 1) hmBubble.classList.add('hidden');
    hmBubble.style.left = `${(tmpT.x * 0.5 + 0.5) * window.innerWidth}px`;
    hmBubble.style.top = `${(-tmpT.y * 0.5 + 0.5) * window.innerHeight}px`;
  }
}
function talkToHarbourmaster() {
  if (questEvent('talk:harbourmaster')) return;
  hmBubble.innerHTML = `<b>${HARBOURMASTER}, harbourmaster</b>${HM_LINES[Math.floor(Math.random() * HM_LINES.length)]}`;
  hmSayT = 5;
}

// Skipping (or taking up again) from the ship's log.
function renderQuestMenu() {
  const q = save.quest;
  const done = q.step >= TOTAL;
  $('quest-menu').classList.toggle('hidden', done);
  $('quest-menu-text').textContent = q.skipped ? 'Starter voyage skipped.' : `Starter voyage: ${CHAPTERS[ALL[Math.min(q.step, TOTAL - 1)].chapter].title}.`;
  $('quest-skip').textContent = q.skipped ? 'Take it up again' : 'Skip it';
}
$('quest-skip').onclick = () => {
  if (save.quest.skipped) save.quest = { step: save.quest.step, n: 0 };
  else save.quest = { ...save.quest, skipped: true };
  persist();
  renderQuestMenu();
};

// The sea chart (M).
const chartEl = $('chart');
const chart = new SeaChart($<HTMLCanvasElement>('chart-canvas'), terrainHeight, ISLANDS);
const CHART_PLACES = [{ name: "Marrow's stall", x: TRADER.x, z: TRADER.z }, { name: 'Harbourmaster', x: HM_POS.x, z: HM_POS.z }];
function openChart(open: boolean) {
  chartEl.classList.toggle('hidden', !open);
  input.enabled = !open && playing;
  if (open) { input.release(); chart.open(player.world); drawChart(); }
}
const minimap = new Minimap($<HTMLCanvasElement>('minimap'), terrainHeight);
const minimapEl = $('minimap');
function drawMinimap(dt: number) {
  const show = playing && !photo && chartEl.classList.contains('hidden');
  minimapEl.style.display = show ? '' : 'none';
  if (!show) return;
  camera.getWorldDirection(tmpT);
  const cur = currentQuest(save.quest);
  const goal = cur ? TARGETS[cur.obj.target]() : null;
  minimap.draw({
    you: { x: player.world.x, z: player.world.z, facing: player.ship ? player.ship.ship.state.heading + player.yaw : player.yaw },
    view: Math.atan2(tmpT.x, -tmpT.z),
    ship: player.ship === myRef ? null : { x: myShip.state.x, z: myShip.state.z, heading: myShip.state.heading },
    goal: goal ? { x: goal.x, z: goal.z } : null,
    mates: [...remotes.values()].filter((r) => r.hasState).map((r) => ({ x: r.character.root.position.x, z: r.character.root.position.z })),
    atSea: !!player.ship || player.mode === 'swim' || player.mode === 'dive',
  }, dt);
}

function drawChart() {
  const cur = currentQuest(save.quest);
  const goal = cur ? TARGETS[cur.obj.target]() : null;
  camera.getWorldDirection(tmpT);
  chart.draw({
    you: { x: player.world.x, z: player.world.z, heading: Math.atan2(-tmpT.x, -tmpT.z) },
    ship: { x: myShip.state.x, z: myShip.state.z, heading: myShip.state.heading },
    goal: goal && cur ? { x: goal.x, z: goal.z, label: cur.obj.text } : null,
    mates: [...remotes.values()].filter((r) => r.hasState).map((r) => ({ x: r.character.root.position.x, z: r.character.root.position.z, name: r.name })),
    wrecks: WRECKS.filter((w) => save.looted[w.name]).map((w) => ({ x: w.pos.x, z: w.pos.z, name: w.name })),
    places: CHART_PLACES,
    discovered,
  });
}

// Townsfolk murmur when they talk: no words, just the sound of a busy town. Each talker gets
// a voice of their own the first time they speak; only the nearest few are heard.
type Voice = { pitch: number; formant: number; pace: number };
const voices = new WeakMap<object, Voice>();
const nextPhrase = new WeakMap<object, number>();
function voiceOf(key: object): Voice {
  let v = voices.get(key);
  if (!v) {
    const high = Math.random() < 0.45;
    v = { pitch: high ? 190 + Math.random() * 70 : 95 + Math.random() * 55, formant: high ? 1.1 + Math.random() * 0.12 : 0.9 + Math.random() * 0.1, pace: 0.85 + Math.random() * 0.35 };
    voices.set(key, v);
  }
  return v;
}
const mumbleRight = new THREE.Vector3();
/** Murmur for each of the nearest talkers whose last phrase has finished. */
function mumble(talkers: { key: object; pos: THREE.Vector3 }[]) {
  if (!playing) return;
  const now = performance.now() / 1000;
  mumbleRight.setFromMatrixColumn(camera.matrixWorld, 0);
  const near = talkers
    .map((tk) => ({ tk, d: tk.pos.distanceTo(player.world) }))
    .filter((x) => x.d < 18)
    .sort((a, b) => a.d - b.d)
    .slice(0, 3);
  for (const { tk, d } of near) {
    if ((nextPhrase.get(tk.key) ?? 0) > now) continue;
    tmpM.copy(tk.pos).sub(camera.position).normalize();
    const pan = tmpM.dot(mumbleRight) * 0.8;
    const level = Math.max(0, 1 - d / 18) ** 1.5;
    const dur = audio.murmur(voiceOf(tk.key), pan, level, Math.min(1, d / 22));
    nextPhrase.set(tk.key, now + dur + 0.35 + Math.random() * 1.1);
  }
}
const tmpM = new THREE.Vector3();
const keeperTalkers: { key: object; pos: THREE.Vector3 }[] = [];

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;
  watchFrames(dt);

  // Time of day.
  const clock = seaClock();
  const dayT = (((clock / dayMs) % 1) + 1) % 1;
  const dayCount = Math.floor(clock / dayMs);
  phaseName = sampleLook(dayT);
  sunDirection(dayT, sunDir);
  moonDirection(dayT, moonDir);

  // Wind veers slowly; the sea breathes.
  const wa = -0.9 + Math.sin(t * 0.004) * 0.6 + Math.sin(t * 0.011) * 0.2;
  wind.dir.set(Math.sin(wa), -Math.cos(wa));
  wind.strength = 0.75 + 0.2 * Math.sin(t * 0.017);
  floraUniforms.uWindDir.value.copy(wind.dir);
  floraUniforms.uWindStrength.value = wind.strength;
  sea.scale = 0.85 + 0.25 * Math.sin(t * 0.006 + 1);

  // Local sailor.
  if (playing) {
    if (input.tap('KeyP')) { photo = !photo; hud.style.opacity = photo ? '0' : ''; labelLayer.style.opacity = photo ? '0' : ''; }
    if (input.tap('KeyN')) audio.toggleMute();
    if (input.tap('KeyM')) openChart(true);
    if (input.tap('KeyG')) { link.send({ t: 'emote', e: 'wave' }); waveTimer = 2.5; }
    myShip.simulate(dt, wind);
    // Keep clear of other ships: hulls push apart, and a knock takes the way off her.
    for (const r of remotes.values()) {
      if (!r.hasState) continue;
      const h = hullGap(myShip.state, r.ship.state);
      if (h.gap < 0) {
        const push = Math.min(-h.gap, 4 * dt + -h.gap * dt * 6);
        const nx = myShip.state.x + h.nx * push, nz = myShip.state.z + h.nz * push;
        if (!myShip.hullHits(nx, nz, myShip.state.heading)) { myShip.state.x = nx; myShip.state.z = nz; }
        myShip.state.speed *= 1 - Math.min(1, dt * 3);
      }
    }
  } else {
    // Title: drift gently.
    myShip.sailTarget = 0;
  }
  myShip.float(t, dt, look, wind);

  // Remote sailors.
  for (const r of remotes.values()) {
    if (!r.interpolate()) { r.ship.group.visible = false; r.character.root.visible = false; continue; }
    r.ship.group.visible = true;
    r.character.root.visible = true;
    r.ship.float(t, dt, look, wind);
  }
  for (const r of remotes.values()) {
    if (!r.hasState) continue;
    const c = r.character;
    const carrier = r.pShip === myId ? myShip : r.pShip ? remotes.get(r.pShip)?.ship : undefined;
    if (carrier && (r.pMode === 'deck' || r.pMode === 'helm')) {
      carrier.hull.updateWorldMatrix(true, false);
      tmp.copy(r.pPos).applyMatrix4(carrier.hull.matrixWorld);
      c.root.position.copy(tmp);
      c.root.rotation.set(0, carrier.state.heading + r.pYaw, 0);
    } else {
      c.root.position.copy(r.pPos);
      c.root.rotation.set(0, r.pYaw, 0);
    }
    r.wave = Math.max(0, r.wave - dt);
    c.animate(dt, { speed: r.pSpeed, swimming: r.pMode === 'swim' || r.pMode === 'dive', airborne: r.pMode === 'air', steering: r.pMode === 'helm' ? r.ship.state.rudder : undefined, wave: r.wave });
  }

  if (playing) {
    const wasMode = player.mode;
    if (blackoutT <= 0) player.update(dt, input, t, shipRefs(), camera);
    waveTimer = Math.max(0, waveTimer - dt);
    if (waveTimer > 0) player.character.animate(0, { speed: 0, wave: waveTimer });
    // Splash, dive and surface sounds on mode changes.
    if (wasMode !== player.mode) {
      if (player.mode === 'swim' && wasMode === 'air') audio.sfx('splash');
      if (player.mode === 'dive') audio.sfx('dive');
      if (player.mode === 'swim' && wasMode === 'dive') audio.sfx(player.oxygen < player.maxOxygen * 0.3 ? 'gasp' : 'surface');
    }
    if (player.mode === 'dive' && Math.random() < dt * 0.6) audio.sfx('bubble');
    const prevHealth = player.health;
    if (player.updateVitals(dt)) blackOut();
    if (player.health < prevHealth - 5) audio.sfx('hurt');
    if (blackoutT > 0) { blackoutT -= dt; if (blackoutT <= 0) wakeUp(); }

    // The harpoon: thrown toward the crosshair.
    const hand = player.world.clone().add(new THREE.Vector3(0, player.mode === 'dive' ? 0.5 : 1.3, 0));
    // Working a gun: it follows the crosshair, and a click sets it off.
    if (player.gun >= 0 && player.ship) {
      const ship = player.ship.ship, g = player.gun;
      camera.getWorldDirection(tmp);
      ship.aimGun(g, camera.position.clone().addScaledVector(tmp, 90));
      if (input.firePressed && ship.reload[g] <= 0 && blackoutT <= 0) {
        const from = new THREE.Vector3(), dir = new THREE.Vector3();
        ship.muzzle(g, from, dir);
        ship.fireGun(g);
        cannonade.fire(from, dir, true);
        audio.sfx('cannon');
        if (link.online) link.send({ t: 'shot', o: from.toArray().map((n) => +n.toFixed(2)), d: dir.toArray().map((n) => +n.toFixed(3)) });
      }
    } else if (input.firePressed && harpoon.ready && player.mode !== 'helm' && blackoutT <= 0) {
      camera.getWorldDirection(tmp);
      const aim = camera.position.clone().addScaledVector(tmp, harpoon.range + 6);
      const from = player.firstPerson ? camera.position.clone().addScaledVector(tmp, 0.6) : hand.clone();
      harpoon.fire(from, aim.sub(from), t);
    }
    harpoon.update(dt, t, hand, huntTargets());

    // Sprung planks let the sea in; kneel on one and hold E to mend it.
    if (myShip.holes) {
      if (safeAt(myShip.state.x, myShip.state.z)) leakT = 0;
      else {
        leakT += dt * [...HOLE_SPOTS.keys()].filter((k) => myShip.holes & (1 << k)).length;
        if (leakT > 4) { leakT = 0; damageHull(1, true); }
      }
    }
    let mending = false;
    if (player.ship && player.mode === 'deck' && player.gun < 0 && player.ship.ship.holes) {
      const ship = player.ship.ship;
      const k = HOLE_SPOTS.findIndex((h, i) => (ship.holes & (1 << i)) && Math.hypot(player.local.x - h.x, player.local.z - h.z) < 1.25);
      if (k >= 0) {
        mending = input.held('KeyE');
        if (mending) patchT += dt;
        player.hint = mending ? `Mending${'.'.repeat(1 + Math.floor(patchT * 3) % 3)}` : 'Hold E  mend the plank';
        if (patchT > 1.4) {
          patchT = 0;
          if (player.ship === myRef) mendHole(k);
          else { link.send({ t: 'patch', to: player.ship.id, k }); ship.holes &= ~(1 << k); audio.sfx('buy'); }
        }
      }
    }
    if (!mending) patchT = 0;

    // Things to use nearby: clams, chests, the trader.
    let nearUse: (typeof underwater.interactables)[number] | null = null;
    let bestD = Infinity;
    for (const it of underwater.interactables) {
      const d = it.pos.distanceTo(player.world);
      if (d < it.reach && d < bestD && it.ready()) { bestD = d; nearUse = it; }
    }
    if (nearUse) {
      player.hint = nearUse.label();
      if (input.tap('KeyE')) nearUse.use();
    } else if (player.mode === 'land' && Math.hypot(player.world.x - TRADER.x, player.world.z - TRADER.z) < 3.8 && Math.abs(player.world.y - TRADER.y) < 2.5) {
      player.hint = 'E  trade with Marrow';
      if (input.tap('KeyE') && !questEvent('talk:marrow', () => openTrade(true, 'marrow'))) openTrade(true, 'marrow');
    } else if (player.mode === 'land' && player.world.distanceTo(HM_POS) < 2.8) {
      player.hint = `E  talk to ${HARBOURMASTER}`;
      if (input.tap('KeyE')) talkToHarbourmaster();
    } else if (player.mode === 'land') {
      let best: (typeof townUses)[number] | null = null, bd = 2.6;
      for (const u of townUses) {
        const d = Math.hypot(player.world.x - u.spot.pos.x, player.world.z - u.spot.pos.z);
        if (d < bd && Math.abs(player.world.y - u.spot.pos.y) < 2) { bd = d; best = u; }
      }
      if (best) {
        player.hint = best.label;
        if (input.tap('KeyE')) { if (best.shop) openTrade(true, best.shop); else openBoard(true); }
      }
    }
  } else {
    titleCamera(dt);
  }
  if (playing && studioLevel > 0) updateStudio(dt, player.world, tmp.set(0, 0, -1), 0);
  // Marrow watches the dock and looks up when you come near.
  {
    const toYou = Math.atan2(-(player.world.x - marrow.root.position.x), -(player.world.z - marrow.root.position.z));
    const near = player.world.distanceTo(marrow.root.position) < 10;
    const want = near ? toYou + Math.PI : 0.35 + Math.PI;
    let dy = want - marrow.root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    marrow.root.rotation.y += dy * Math.min(1, dt * 3);
    marrow.animate(dt, { speed: 0, wave: near && player.world.distanceTo(marrow.root.position) > 5 ? 1 : 0 });
  }
  // Keepers glance at sailors who come close, and say hello.
  const bardOn = bardPlaying(clock, dayT);
  for (const k of townsfolk) {
    const { c, spot } = k;
    const d = player.world.distanceTo(spot.pos);
    const close = playing && d < 5;
    if (close && !k.near && k.info) {
      k.bubble.innerHTML = `<b>${k.info.name}</b>${keeperLine(spot, k.info, clock, dayT)}`;
      k.sayT = 7;
    }
    k.near = close;
    k.sayT = close ? Math.max(k.sayT - dt, 0) : 0;
    k.bubble.classList.toggle('hidden', k.sayT <= 0 || photo);
    if (d > 60) continue;
    const fiddling = spot.id === 'npc:bard' && bardOn;
    if (spot.id === 'npc:bard') {
      if (!fiddle.parent) { c.hold(fiddle, 'body'); c.hold(bow, 'right'); }
      fiddle.visible = bow.visible = fiddling;
    }
    const toYou = Math.atan2(-(player.world.x - spot.pos.x), -(player.world.z - spot.pos.z));
    const want = d < 6 && !fiddling ? toYou : spot.facing;
    let dy = want - c.root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    c.root.rotation.y += dy * Math.min(1, dt * 2.5);
    c.animate(dt, { speed: 0, fiddle: fiddling, talk: k.sayT > 0 && !fiddling ? 1 : 0 });
    if (fiddling) aimBow(c.root);
  }
  updateHarbourmaster(dt);
  folk.update(dt, clock, player.world, camera.position);
  // Keepers mutter along with their speech bubbles; Wenna and Marrow while they talk to you.
  keeperTalkers.length = 0;
  for (const k of townsfolk) if (k.sayT > 0 && !(k.spot.id === 'npc:bard' && bardOn)) keeperTalkers.push({ key: k, pos: k.spot.pos });
  const speaker = talking() ? $('talk-who').textContent : '';
  if (hmSayT > 0 || speaker === HARBOURMASTER) keeperTalkers.push({ key: harbourmaster, pos: HM_POS });
  if (speaker === 'Marrow') keeperTalkers.push({ key: marrow, pos: marrow.root.position });
  mumble([...keeperTalkers, ...folk.talkers]);
  if (player.mode === 'land') folk.pushOut(player.world);
  // Each lamp lights when the lamplighter reaches it.
  town.lamps.forEach((lamp, k) => { lamp.light = folk.lampLight(k, clock, look.lanterns); });
  // The bard's jig: the same notes for everyone, louder the nearer you stand, muffled outside.
  if (bardSpot) {
    const c = Math.cos(tavernLot.rot), s = Math.sin(tavernLot.rot);
    const dx = player.world.x - (HUB.x + tavernLot.x), dz = player.world.z - (HUB.z + tavernLot.z);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const inside = Math.abs(lx) < tavernLot.w / 2 - 0.8 && Math.abs(lz) < tavernLot.d / 2 - 0.8;
    const db = player.world.distanceTo(bardSpot.pos);
    const level = inside ? Math.max(0.55, 1 - db / 25) : Math.max(0, 1 - db / 30) * 0.55;
    audio.tavern(clock, bardOn, level, inside ? 0 : 0.85);
  }
  const inWater = playing && blackoutT <= 0 && (player.mode === 'swim' || player.mode === 'dive');
  creatures.update(dt, t, { pos: player.world, inWater }, camera.position);
  sharks.update(dt, t, { pos: player.world, inWater });
  monsters.update(dt, t, { pos: player.world, inWater, onShip: !!player.ship, heading: player.ship?.ship.state.heading }, camera.position);
  cannonade.update(dt, t, huntTargets());
  if (warnT > 0) { warnT -= dt; if (warnT <= 0) warnEl.classList.remove('on'); }
  {
    const boss = playing ? monsters.nearest(player.world) : null;
    bossEl.classList.toggle('on', !!boss);
    if (boss) {
      bossName.textContent = `${boss.name}, ${boss.title}${boss.exposed ? '  ·  exposed!' : ''}`;
      bossBar.style.width = `${(boss.hp / boss.max) * 100}%`;
      bossEl.classList.toggle('exposed', boss.exposed);
    }
  }

  // Network: send our state 10 times a second.
  sendAcc += dt;
  if (playing && link.online && sendAcc > 0.1) {
    sendAcc = 0;
    const s = myShip.state;
    link.send({
      t: 'state',
      s: {
        ship: { x: +s.x.toFixed(2), z: +s.z.toFixed(2), h: +s.heading.toFixed(3), sp: +s.speed.toFixed(2), sl: +s.sail.toFixed(2), r: +s.rudder.toFixed(2), st: [profile.ship.hull, profile.ship.sail, profile.ship.trim], ho: myShip.holes || undefined },
        p: player.netState(),
      },
    });
  }

  // World look.
  islands.update(t, dt, look, sunDir, camera.position);
  doorFolk.length = 0;
  if (playing) doorFolk.push(player.world);
  for (const r of remotes.values()) doorFolk.push(r.character.root.position);
  town.update(dt, t, look.lanterns, camera.position, doorFolk);
  const night = sunDir.y < -0.02;
  const lightDir = night ? moonDir : sunDir;
  const focus = playing ? player.world : myShip.group.position;
  sunLight.position.copy(focus).addScaledVector(lightDir, 80);
  sunLight.target.position.copy(focus);
  sunLight.color.copy(look.sun);
  sunLight.intensity = look.sunIntensity * (night ? 0.9 : 2.2) * THREE.MathUtils.smoothstep(Math.abs(lightDir.y), 0.0, 0.08);
  hemi.color.copy(look.ambientSky);
  hemi.groundColor.copy(look.ambientGround);
  hemi.intensity = look.ambientIntensity * 1.7;
  const fog = scene.fog as THREE.FogExp2;
  fog.color.copy(look.fog).lerp(look.horizon, 0.5);
  fog.density = look.fogDensity;
  renderer.setClearColor(look.fog);

  const aurora = dayCount % 2 === 1 ? 0.9 : 0.3;
  const clouds = 0.42 + 0.18 * Math.sin(dayCount * 1.7 + dayT * 6.28);
  sky.update(look, sunDir, moonDir, t, camera.position, { aurora, clouds, haze: 0 });
  water.update(look, t, sunDir, moonDir, camera.position);

  // Under the sea: everything sinks into a blue-green haze that darkens with depth.
  const camWater = heightAt(camera.position.x, camera.position.z, t);
  const under = camera.position.y < camWater;
  const camDepth = Math.max(0, camWater - camera.position.y);
  const dayLight = THREE.MathUtils.clamp(sunDir.y * 3 + 0.35, 0.12, 1);
  underColor.copy(look.waterLit).lerp(look.waterDeep, 0.55).multiplyScalar(dayLight * Math.exp(-camDepth * 0.035) * 0.95);
  underColor.r = Math.max(underColor.r, 0.004); underColor.g = Math.max(underColor.g, 0.02); underColor.b = Math.max(underColor.b, 0.04);
  water.uniforms.uUnderFog.value.copy(underColor);
  water.uniforms.uUnderDensity.value = 0.03 + camDepth * 0.0006;
  sky.mesh.visible = !under;
  if (under) {
    fog.color.copy(underColor);
    fog.density = 0.034 + camDepth * 0.0008;
    renderer.setClearColor(underColor);
    sunLight.intensity *= Math.exp(-camDepth * 0.05);
  }
  underwater.update(dt, t, camera.position, under, look, sunDir);

  // Post-processing uniforms.
  const u = pipeline.uniforms;
  tmp.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
  const onScreen = tmp.z < 1 && Math.abs(tmp.x) < 1.4 && Math.abs(tmp.y) < 1.4;
  u.uSunPos.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5);
  const lowSun = 1 - THREE.MathUtils.smoothstep(sunDir.y, 0.05, 0.4);
  u.uSunVisible.value = onScreen ? THREE.MathUtils.smoothstep(sunDir.y, -0.04, 0.02) : 0;
  u.uSunColor.value.copy(look.sun);
  u.uRays.value = 0.35 + lowSun * 0.75;
  u.uBloom.value = 0.35 + look.bloom * 0.45;
  u.uLift.value.copy(look.ambientSky);
  u.uTime.value = t;
  u.uUnderwater.value = under ? 1 : 0;
  u.uSunVisible.value *= under ? 0 : 1;

  // Audio.
  const near = nearestIsland(focus.x, focus.z);
  audio.update({
    sunY: sunDir.y,
    phaseName,
    swell: sea.scale,
    wind: wind.strength,
    speed: Math.abs(myShip.state.speed),
    crew: 1 + [...remotes.values()].filter((r) => r.hasState && Math.hypot(r.ship.state.x - focus.x, r.ship.state.z - focus.z) < 120).length,
    underwater: under,
    onShip: !!player.ship && (player.mode === 'deck' || player.mode === 'helm'),
    nearLand: THREE.MathUtils.clamp(1 - near.dist / 120, 0, 1),
    time: t,
  });

  if (playing) {
    // Safe harbour badge.
    const haven = safeAt(focus.x, focus.z);
    const badge = $('safe');
    badge.textContent = haven ? `${haven} · safe harbour` : '';
    badge.classList.toggle('on', !!haven);

    // Discover islands.
    if (near.dist < 45 && !discovered.has(near.island.name)) {
      discovered.add(near.island.name);
      saveDiscovered();
      toast(near.island.name, 'Island discovered', 4500);
    }
    updateHud(dt, dayT);
    if (input.leftPressed || input.mouseDX || input.held('KeyW')) idleTimer = 0;
    input.endFrame();
  }

  pipeline.render(scene, camera);
  updateLabels();
}

let waveTimer = 0;

// The title camera: a wide postcard of the ship at dawn, or, while customizing, a close
// view of the sailor or the ship that the player can turn (drag), move (right-drag or
// shift-drag) and zoom (wheel). It drifts back to the postcard after a while untouched.
const orbit = { mode: 'sailor' as CustomTab, yaw: 0, pitch: 0.05, dist: 3.6, panX: 0, panY: 0 };
const ORBIT_LIMIT = { sailor: { near: 1.2, far: 8, pan: 1.1 }, ship: { near: 8, far: 46, pan: 9 } };
function focusOn(t: CustomTab) {
  if (orbit.mode !== t || performance.now() - lastCustomize > 20000) {
    orbit.mode = t;
    orbit.yaw = t === 'ship' ? 0.35 : 0;
    orbit.pitch = t === 'ship' ? 0.18 : 0.05;
    orbit.dist = t === 'ship' ? 24 : 3.6;
    orbit.panX = orbit.panY = 0;
  }
  lastCustomize = performance.now();
}
{
  let drag: { x: number; y: number; pan: boolean } | null = null;
  const onTitle = (e: Event) => !playing && !(e.target as HTMLElement).closest('.title-card, .title-sign, button, input');
  window.addEventListener('pointerdown', (e) => {
    if (!onTitle(e)) return;
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
    focusOn(orbit.mode);
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || playing) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    const lim = ORBIT_LIMIT[orbit.mode];
    if (drag.pan) {
      const k = orbit.dist * 0.0022;
      orbit.panX = Math.max(-lim.pan, Math.min(lim.pan, orbit.panX - dx * k));
      orbit.panY = Math.max(-lim.pan, Math.min(lim.pan, orbit.panY + dy * k));
    } else {
      orbit.yaw -= dx * 0.008;
      orbit.pitch = Math.max(-0.45, Math.min(1.25, orbit.pitch + dy * 0.006));
    }
    lastCustomize = performance.now();
  });
  window.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('contextmenu', (e) => { if (onTitle(e)) e.preventDefault(); });
  window.addEventListener('wheel', (e) => {
    if (!onTitle(e)) return;
    focusOn(orbit.mode);
    const lim = ORBIT_LIMIT[orbit.mode];
    orbit.dist = Math.max(lim.near, Math.min(lim.far, orbit.dist * Math.exp(e.deltaY * 0.0012)));
  }, { passive: true });
}

function titleCamera(dt: number) {
  titleT += dt;
  player.updateWorldFromLocal();
  const c = player.character;
  c.root.position.copy(player.world);
  const close = performance.now() - lastCustomize < 20000;
  // Face the sunrise so the light falls on the captain's face.
  const faceYaw = -1.25;
  c.root.rotation.set(0, faceYaw, 0);
  c.animate(dt, { speed: 0 });
  c.setVisible(true);
  const h = myShip.state.heading;
  const fx = -Math.sin(h), fz = -Math.cos(h);
  const rx = -fz, rz = fx;
  const sway = Math.sin(titleT * 0.08);
  const ship = myShip.group.position;
  const facing = new THREE.Vector3(-Math.sin(faceYaw), 0, -Math.cos(faceYaw));
  let center: THREE.Vector3, camPos: THREE.Vector3;
  if (close) {
    // Orbit the subject: `base` is the direction the camera sits in at yaw 0.
    const ship_ = orbit.mode === 'ship';
    const base = ship_ ? new THREE.Vector3(-rx, 0, -rz) : facing.clone();
    base.applyAxisAngle(new THREE.Vector3(0, 1, 0), orbit.yaw);
    const dir = base.multiplyScalar(Math.cos(orbit.pitch)).add(new THREE.Vector3(0, Math.sin(orbit.pitch), 0));
    const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    center = ship_
      ? new THREE.Vector3(ship.x, myShip.y + 4, ship.z)
      : player.world.clone().add(new THREE.Vector3(0, 1.15, 0));
    center.addScaledVector(right, orbit.panX).add(new THREE.Vector3(0, orbit.panY, 0));
    camPos = center.clone().addScaledVector(dir, orbit.dist);
    camPos.y = Math.max(camPos.y, 0.6);
  } else {
    center = new THREE.Vector3(ship.x, myShip.y + 6, ship.z).addScaledVector(new THREE.Vector3(fx, 0, fz), -1.5);
    const dist = 27 + sway * 2;
    camPos = center.clone()
      .add(new THREE.Vector3(-rx * dist, -2.5 + Math.sin(titleT * 0.2) * 0.3, -rz * dist))
      .add(new THREE.Vector3(fx * 3, 0, fz * 3));
  }
  updateStudio(dt, player.world, facing, close && orbit.mode === 'sailor' ? 1 : 0.5);
  camera.position.lerp(camPos, Math.min(1, dt * (close ? 6 : 1.2)));
  camera.lookAt(center);
  // Turn so the subject sits to the right of the title card.
  camera.rotateY(0.32);
  if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
}

// ───────────────────────── HUD ─────────────────────────

const phaseEl = $('phase');
const windEl = $('wind');
const seaEl = $('sea');
const sailorsEl = $('sailors');
const hintEl = $('hint');
const helmPanel = $('helm-panel');
const sailBar = $('sail-bar');
const rudderMark = $('rudder-mark');
const speedEl = $('speed');
let lastHint = '';
const goldEl = $('gold');
const satchelEl = $('satchel');
const vitalsEl = $('vitals');
const healthBar = $('health-bar');
const airBar = $('air-bar');
const dashBar = $('dash-bar'), threatEl = $('threat'), dangerEl = $('danger');
const threatV = new THREE.Vector3();
player.onDodge = () => feed('Dodged!', 'gold');
player.onDash = () => audio.sfx('dive');
const hullBar = $('hull-bar');
let buffTick = 0, liveBuffs = -1;
function renderBuffs() {
  const el = document.getElementById('buffs');
  if (!el) return;
  el.innerHTML = '';
  for (const [id, end] of Object.entries(save.buffs)) {
    const left = end - Date.now();
    if (left <= 0) { delete save.buffs[id]; continue; }
    const def = BUFFS[id as BuffId];
    if (!def) continue;
    const sp = document.createElement('span');
    sp.textContent = `${def.short} ${Math.ceil(left / 60000)}m`;
    sp.title = `${def.name}: ${def.blurb}`;
    el.appendChild(sp);
  }
}
const depthEl = $('depth');
const hurtEl = $('hurt');

function updateHud(dt: number, dayT: number) {
  idleTimer += dt;
  hud.classList.toggle('idle', idleTimer > 8 && player.mode !== 'helm');
  hud.classList.toggle('fp', player.firstPerson || player.zoom);
  const hours = Math.floor(dayT * 24);
  const mins = Math.floor((dayT * 24 * 60) % 60);
  phaseEl.textContent = phaseName;
  phaseEl.title = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

  // Compass from the camera's view direction.
  camera.getWorldDirection(tmp);
  const heading = THREE.MathUtils.radToDeg(Math.atan2(tmp.x, -tmp.z));
  strip.style.transform = `translateX(${170 - ((heading + 360) * 2 + 15)}px)`;
  const windFrom = THREE.MathUtils.radToDeg(Math.atan2(-wind.dir.x, wind.dir.y));
  const strength = wind.strength > 0.85 ? 'fresh breeze' : wind.strength > 0.65 ? 'steady breeze' : 'light airs';
  windEl.textContent = `Wind from the ${compassName(windFrom)} · ${strength}`;

  seaEl.textContent = netStatus === 'online' ? `Sea: ${seaName === 'PUBLIC' ? 'Public sea' : /^PUBLIC\d+$/.test(seaName) ? `Public sea ${seaName.slice(6)}` : seaName}` : netStatus === 'connecting' ? 'Finding the sea...' : netStatus === 'full' ? 'That sea is full' : 'Sailing alone (offline)';
  const others = [...remotes.values()].filter((r) => r.hasState).length;
  sailorsEl.textContent = netStatus === 'online' ? `${others + 1} sailor${others ? 's' : ''} in this sea` : '';

  const atHelm = player.mode === 'helm';
  helmPanel.classList.toggle('hidden', !atHelm);
  if (atHelm) {
    sailBar.style.width = `${Math.round(myShip.state.sail * 100)}%`;
    rudderMark.style.left = `calc(${50 - myShip.state.rudder * 48}% - 2px)`;
    speedEl.textContent = `${Math.max(0, myShip.state.speed * 1.4).toFixed(1)} knots`;
  }
  // Purse, breath, health, depth.
  goldEl.textContent = String(save.gold);
  satchelEl.textContent = String(itemCount(save));
  const diving = player.mode === 'dive';
  const hullLeft = 1 - Math.min(save.hullDamage, maxHull()) / maxHull();
  hullBar.style.width = `${hullLeft * 100}%`;
  hullBar.parentElement!.classList.toggle('hidden', hullLeft >= 1);
  vitalsEl.classList.toggle('calm', !diving && hullLeft >= 1 && player.health >= 99.5 && player.oxygen >= player.maxOxygen - 0.1);
  // Buffs wear off on their own; recompute stats when one does.
  buffTick -= dt;
  if (buffTick <= 0) {
    buffTick = 1;
    const live = Object.entries(save.buffs).filter(([, end]) => end > Date.now()).length;
    if (live !== liveBuffs) { liveBuffs = live; applyUpgrades(); }
    renderBuffs();
  }
  healthBar.style.width = `${player.health}%`;
  {
    // The dash meter shows only in the water; the arrow points at a hunting monster off-screen.
    const wet = player.mode === 'swim' || player.mode === 'dive';
    dashBar.parentElement!.classList.toggle('on', wet);
    dashBar.style.width = `${(1 - player.dashCd / 1.6) * 100}%`;
    dashBar.classList.toggle('ready', player.dashCd <= 0);
    const th = playing ? monsters.threat(player.world) : null;
    let show = false;
    if (th) {
      threatV.copy(th).project(camera);
      const behind = threatV.z > 1;
      if (behind || Math.abs(threatV.x) > 0.92 || Math.abs(threatV.y) > 0.92) {
        let dx = threatV.x, dy = threatV.y;
        if (behind) { dx = -dx; dy = -dy; }
        const l = Math.hypot(dx, dy) || 1, k = 0.86 / Math.max(Math.abs(dx / l), Math.abs(dy / l));
        const x = (0.5 + (dx / l) * k * 0.5) * innerWidth, y = (0.5 - (dy / l) * k * 0.5) * innerHeight;
        threatEl.style.transform = `translate(${x - 14}px, ${y - 15}px) rotate(${Math.atan2(dx, dy)}rad)`;
        show = true;
      }
    }
    threatEl.classList.toggle('on', show);
    dangerEl.classList.toggle('on', playing && !player.ship && monsters.inDanger());
  }
  airBar.style.width = `${(player.oxygen / player.maxOxygen) * 100}%`;
  airBar.parentElement!.classList.toggle('low', player.oxygen < player.maxOxygen * 0.25);
  depthEl.textContent = diving ? `Depth ${player.depth.toFixed(0)} m · safe to ${player.maxDepth} m` : '';
  depthEl.classList.toggle('danger', diving && player.depth > player.maxDepth);
  hurtEl.style.opacity = String(Math.max(player.hurtFlash, player.health < 30 ? 0.35 + 0.15 * Math.sin(performance.now() / 200) : 0, diving && player.depth > player.maxDepth ? 0.4 : 0));
  hud.classList.toggle('aim', player.mode !== 'helm' && !photo);
  hud.classList.toggle('loading', !harpoon.ready);
  updateQuest();
  updateShipMark();
  drawMinimap(dt);
  if (!chartEl.classList.contains('hidden')) drawChart();
  if (player.hint !== lastHint) {
    hintEl.textContent = player.hint;
    lastHint = player.hint;
  }
}

function updateLabels() {
  const w = window.innerWidth, h = window.innerHeight;
  for (const k of townsfolk) {
    if (k.bubble.classList.contains('hidden')) continue;
    tmp.copy(k.spot.pos);
    tmp.y += 2.5;
    tmp.project(camera);
    if (tmp.z > 1) { k.bubble.classList.add('hidden'); continue; }
    k.bubble.style.left = `${(tmp.x * 0.5 + 0.5) * w}px`;
    k.bubble.style.top = `${(-tmp.y * 0.5 + 0.5) * h}px`;
  }
  for (const r of remotes.values()) {
    if (!r.hasState || photo) { r.label.style.display = 'none'; continue; }
    tmp.copy(r.character.root.position);
    tmp.y += 2.4;
    const d = tmp.distanceTo(camera.position);
    tmp.project(camera);
    if (tmp.z > 1 || d > 260) { r.label.style.display = 'none'; continue; }
    r.label.style.display = '';
    r.label.style.left = `${(tmp.x * 0.5 + 0.5) * w}px`;
    r.label.style.top = `${(-tmp.y * 0.5 + 0.5) * h}px`;
    r.label.classList.toggle('wave', r.wave > 0);
  }
}

$('status-line').textContent = 'Best with headphones. Sail together: share a sea code.';

// Accounts on the title card.
{
  const out = $('acct-out'), inn = $('acct-in'), msg = $('acct-msg');
  const user = $<HTMLInputElement>('acct-user'), pass = $<HTMLInputElement>('acct-pass');
  const syncText: Record<string, string> = { idle: 'progress saved to your account', saving: 'saving...', saved: 'saved', error: 'could not save; will retry', offline: 'offline; will retry' };
  // Whose progress this browser holds, so it never passes from one account to another.
  const OWNER = 'soa.owner';
  const freshProgress = () => adoptSave({ ...save, gold: 0, items: {}, upgrades: {}, discovered: [], bestiary: {}, looted: {}, buffs: {}, hullDamage: 0, quest: { step: 0, n: 0 }, updated: 0 });
  let friendsFor: string | null | undefined;
  // The title has two steps: a home page with the signboard and the log-in, then the
  // side card for your name, sea and looks. The account box moves between the two.
  const acctBox = $('account'), acctSpot = document.createComment('account'), homePlay = $('home-play');
  acctBox.before(acctSpot);
  let wasIn: boolean | null = null;
  // Only a log-in you just made carries on by itself; a remembered one waits for Continue.
  let asked = false;
  for (const id of ['acct-login', 'acct-register']) $(id).addEventListener('click', () => { asked = true; }, true);
  for (const id of ['acct-user', 'acct-pass']) $(id).addEventListener('keydown', (e) => { if ((e as KeyboardEvent).code === 'Enter') asked = true; }, true);
  const setHome = (on: boolean) => {
    titleEl.classList.toggle('home', on);
    if (on) $('home-acct').append(acctBox); else acctSpot.after(acctBox);
  };
  setHome(true);
  homePlay.addEventListener('click', () => setHome(false));
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && !playing && titleEl.classList.contains('home') && !homePlay.classList.contains('hidden') && !(e.target as HTMLElement).closest('input, button')) setHome(false);
  });
  account.onChange = () => {
    if (account.signedIn) localStorage.setItem(OWNER, account.username!.toLowerCase());
    // Logging in from the home page carries straight on; logging out comes back to it.
    homePlay.classList.toggle('hidden', needAccount && !account.signedIn);
    homePlay.textContent = account.signedIn ? `Continue as ${account.username}` : 'Play';
    if (!playing && wasIn !== null && wasIn !== account.signedIn && (asked || !account.signedIn)) setHome(!account.signedIn);
    if (account.signedIn) asked = false;
    wasIn = account.signedIn;
    $('set-sail').classList.toggle('locked', needAccount && !account.signedIn);
    out.classList.toggle('hidden', account.signedIn);
    inn.classList.toggle('hidden', !account.signedIn);
    $('acct-name').textContent = account.username ?? '';
    $('acct-sync').textContent = syncText[account.status];
    $('menu-acct').classList.toggle('hidden', !account.signedIn);
    $('menu-acct-name').textContent = account.username ?? '';
    if (account.username !== friendsFor) { friendsFor = account.username; void social.refresh(); }
  };
  const go = async (create: boolean) => {
    msg.textContent = '';
    const u = user.value.trim(), p = pass.value;
    if (!u || !p) { msg.textContent = 'Enter a username and password.'; return; }
    try {
      const owner = localStorage.getItem(OWNER);
      const remote = await account.login(u, p, create);
      pass.value = '';
      if (remote && remote.updated) {
        adoptSave(remote);
        msg.textContent = `Welcome back, ${account.username}.`;
      } else {
        // A new account takes this browser's voyage only if it belonged to no account
        // (progress from before accounts were required); otherwise it starts fresh.
        if (owner && owner !== account.username!.toLowerCase()) freshProgress();
        if (!nameInput.value.trim()) nameInput.value = account.username ?? '';
        account.queue(save, 0);
        msg.textContent = create ? 'Account made. Your progress will be kept.' : 'Signed in.';
      }
    } catch (e) {
      msg.textContent = (e as Error).message;
    }
  };
  $('acct-login').onclick = () => void go(false);
  $('acct-register').onclick = () => void go(true);
  pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') void go(false); });
  const logOut = async () => {
    account.queue(save, 0);
    await account.flush();
    await account.logout();
    // The voyage stays with the account, not with this browser.
    freshProgress();
    localStorage.removeItem(OWNER);
  };
  $('acct-logout').onclick = async () => {
    await logOut();
    msg.textContent = 'Logged out. Your voyage is safe in your account.';
  };
  // From the ship's log: save, log out and go back to the title screen.
  $('menu-logout').onclick = async () => {
    if (!confirm('Log out? Your voyage is saved to your account.')) return;
    $('menu-logout').textContent = 'Saving...';
    await logOut();
    location.reload();
  };
  account.onChange();
  void account.resume().then((remote) => { if (remote && remote.updated) adoptSave(remote); });
  window.addEventListener('pagehide', () => { if (account.signedIn) { account.queue(save, 0); void account.flush(); } });
}
onResize();
requestAnimationFrame(frame);

// Debug hooks for testing.
(window as unknown as { soa: unknown }).soa = { lots: HAVEN_LOTS, HUB, renderer, scene, player, myShip, remotes, link, terrainHeight, setTime: (f: number) => { clockBase = f * dayMs; clockAt = performance.now(); }, DECK_Y, save, underwater, creatures, sharks, monsters, harpoon, account, openTrade, input, camera, marrowPos: TRADER, town, folk, townsfolk, seaClock: () => seaClock(), dayMs, questEvent, openChart, myRef, audio };
