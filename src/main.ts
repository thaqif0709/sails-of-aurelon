import * as THREE from 'three';
import './ui/style.css';
import { PixelPipeline } from './render/pixel';
import { Sky } from './world/sky';
import { Water } from './world/water';
import { floraUniforms } from './world/flora';
import { buildIslands, ISLANDS, nearestIsland, terrainHeight } from './world/islands';
import { look, sampleLook, sunDirection, moonDirection } from './world/daycycle';
import { heightAt, sea } from './world/waves';
import { Ship, DECK_Y } from './entities/ship';
import { Player, type ShipRef } from './player/player';
import { Input } from './player/input';
import { SeaLink, type SailorState, type SailorInfo } from './net/net';
import { RemoteSailor } from './net/remote';
import { SeaAudio } from './audio/audio';
import { loadProfile, saveProfile, buildCustomizer } from './ui/title';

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

// ───────────────────────── profile & local sailor ─────────────────────────

const profile = loadProfile();
const myShip = new Ship(profile.ship, true);
scene.add(myShip.group, myShip.wakeObject);
const player = new Player(profile.look);
scene.add(player.character.root);
let myId = 1;
const myRef: ShipRef = { id: myId, ship: myShip, mine: true };
player.board(myRef, 0.7, -4.4);

function placeShipAtStart() {
  // Somewhere in open water south of Dawnwatch, facing the island.
  for (let tries = 0; tries < 50; tries++) {
    const x = 20 + (Math.random() - 0.5) * 140;
    const z = -10 + Math.random() * 60;
    let clear = true;
    for (let k = -12; k <= 12 && clear; k += 3) if (terrainHeight(x, z + k) > -4) clear = false;
    if (clear) {
      myShip.state.x = x;
      myShip.state.z = z;
      myShip.state.heading = Math.atan2(x - 0, z + 170) * 0.6;
      return;
    }
  }
  myShip.state.x = 40;
  myShip.state.z = 40;
}
placeShipAtStart();

// Ship and character customization updates.
function applyProfile() {
  player.character.setLook(profile.look);
  myShip.setStyle(profile.ship);
}

// ───────────────────────── time, wind, weather ─────────────────────────

let dayMs = 48 * 60 * 1000;
let clockBase = 0.22 * dayMs; // ms into the cycle at clockAt
let clockAt = performance.now();
let timeOffset = 0; // local "hurry time" preview
const timeParam = params.get('t');
if (timeParam !== null) clockBase = Number(timeParam) * dayMs;

function seaClock() {
  return clockBase + (performance.now() - clockAt) + timeOffset;
}

const wind = { dir: new THREE.Vector2(0.6, -0.8).normalize(), strength: 0.8 };
let t = 0; // seconds of sea time, for waves

// ───────────────────────── multiplayer ─────────────────────────

const labelLayer = $('labels');
const remotes = new Map<number, RemoteSailor>();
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
    timeOffset = 0;
    seaName = code;
    for (const r of [...remotes.keys()]) removeRemote(r);
    for (const s of sailors) addRemote(s);
  },
  join(info) { addRemote(info); toast(`${info.name}`, 'A sail on the horizon', 3500); },
  leave(id) { removeRemote(id); },
  states(list: [number, SailorState][]) {
    for (const [id, s] of list) if (id !== myId) remotes.get(id)?.push(s);
  },
  look(id, l, name) { remotes.get(id)?.setLook(l, name); },
  emote(id, e) {
    const r = remotes.get(id);
    if (r && e === 'wave') r.wave = 2.5;
  },
  status(s) { netStatus = s; },
  clock(c) {
    // Gently correct drift.
    const now = seaClock() - timeOffset;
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
const customizer = buildCustomizer($('custom'), profile, () => { applyProfile(); saveProfile(profile); lastCustomize = performance.now(); });
$('randomize').onclick = () => customizer.randomize();
$('set-sail').onclick = () => setSail();
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') setSail(); });

function setSail() {
  profile.name = nameInput.value.trim() || 'Sailor';
  profile.sea = seaInput.value.trim().toUpperCase();
  saveProfile(profile);
  audio.start();
  titleEl.classList.add('hidden');
  hud.classList.remove('hidden');
  input.enabled = true;
  playing = true;
  player.board(myRef, 0.6, 2.2);
  player.camYaw = 0.5;
  player.camPitch = -0.2;
  if (params.get('offline') !== '1') link.connect(profile.name, lookPayload(), profile.sea);
  toast('Dawnwatch', 'The Shallows', 4500);
  $('help-tip').classList.add('pulse');
  window.setTimeout(() => $('help-tip').classList.remove('pulse'), 12000);
  discovered.add('Dawnwatch');
  saveDiscovered();
}

// Discovered islands: a first collection.
const discovered = new Set<string>(JSON.parse(localStorage.getItem('soa.discovered') || '[]'));
function saveDiscovered() { localStorage.setItem('soa.discovered', JSON.stringify([...discovered])); }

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
    const list = $('discovered');
    list.innerHTML = '';
    const found = ISLANDS.filter((i) => discovered.has(i.name));
    for (const i of found) { const li = document.createElement('li'); li.textContent = i.name; list.appendChild(li); }
    const left = ISLANDS.length - found.length;
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = left ? `${left} more island${left > 1 ? 's' : ''} to find` : 'Every island found!';
    list.appendChild(li);
  }
}
$('menu-close').onclick = () => openMenu(false);
window.addEventListener('keydown', (e) => {
  if (!playing) return;
  if (e.code === 'Tab') { e.preventDefault(); openMenu(menuEl.classList.contains('hidden')); }
  if (e.code === 'Escape') openMenu(menuEl.classList.contains('hidden'));
});
// Esc while the pointer is locked only unlocks it (the browser eats the key), so treat
// losing the lock during play as a request for the menu, the way most games pause.
document.addEventListener('pointerlockchange', () => {
  if (playing && !document.pointerLockElement && menuEl.classList.contains('hidden')) openMenu(true);
});
const resButtons = [...document.querySelectorAll<HTMLButtonElement>('#res-seg button')];
function setRes(h: number) {
  resHeight = h;
  localStorage.setItem('soa.res', String(h));
  resButtons.forEach((b) => b.classList.toggle('on', Number(b.dataset.res) === h));
  onResize();
}
resButtons.forEach((b) => (b.onclick = () => setRes(Number(b.dataset.res))));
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

// ───────────────────────── loop ─────────────────────────

const sunDir = new THREE.Vector3();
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

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;

  // Time of day.
  if (playing && input.held('KeyT')) timeOffset += dt * 1000 * 60;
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
    if (input.tap('KeyM')) audio.toggleMute();
    if (input.tap('KeyG')) { link.send({ t: 'emote', e: 'wave' }); waveTimer = 2.5; }
    myShip.simulate(dt, wind);
    // Keep clear of other ships.
    for (const r of remotes.values()) {
      if (!r.hasState) continue;
      const dx = myShip.state.x - r.ship.state.x, dz = myShip.state.z - r.ship.state.z;
      const d = Math.hypot(dx, dz);
      if (d < 11 && d > 0.01) {
        const push = (11 - d) * dt * 3;
        myShip.state.x += (dx / d) * push;
        myShip.state.z += (dz / d) * push;
        myShip.state.speed *= 1 - dt * 2;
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
    c.animate(dt, { speed: r.pSpeed, swimming: r.pMode === 'swim', airborne: r.pMode === 'air', steering: r.pMode === 'helm' ? r.ship.state.rudder : undefined, wave: r.wave });
  }

  if (playing) {
    player.update(dt, input, t, shipRefs(), camera);
    waveTimer = Math.max(0, waveTimer - dt);
    if (waveTimer > 0) player.character.animate(0, { speed: 0, wave: waveTimer });
  } else {
    titleCamera(dt);
  }

  // Network: send our state 10 times a second.
  sendAcc += dt;
  if (playing && link.online && sendAcc > 0.1) {
    sendAcc = 0;
    const s = myShip.state;
    link.send({
      t: 'state',
      s: {
        ship: { x: +s.x.toFixed(2), z: +s.z.toFixed(2), h: +s.heading.toFixed(3), sp: +s.speed.toFixed(2), sl: +s.sail.toFixed(2), r: +s.rudder.toFixed(2), st: [profile.ship.hull, profile.ship.sail, profile.ship.trim] },
        p: player.netState(),
      },
    });
  }

  // World look.
  islands.update(t, dt, look, sunDir);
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
  const camWater = heightAt(camera.position.x, camera.position.z, t);
  u.uUnderwater.value = camera.position.y < camWater ? 1 : 0;

  // Audio.
  const near = nearestIsland(focus.x, focus.z);
  audio.update({
    sunY: sunDir.y,
    phaseName,
    swell: sea.scale,
    wind: wind.strength,
    speed: Math.abs(myShip.state.speed),
    crew: 1 + [...remotes.values()].filter((r) => r.hasState && Math.hypot(r.ship.state.x - focus.x, r.ship.state.z - focus.z) < 120).length,
    underwater: camera.position.y < camWater,
    onShip: !!player.ship && (player.mode === 'deck' || player.mode === 'helm'),
    nearLand: THREE.MathUtils.clamp(1 - near.dist / 120, 0, 1),
    time: t,
  });

  if (playing) {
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

function titleCamera(dt: number) {
  titleT += dt;
  // Frame the captain on deck with the dawn behind.
  player.updateWorldFromLocal();
  const c = player.character;
  c.root.position.copy(player.world);
  const close = performance.now() - lastCustomize < 7000;
  // Face the sunrise so the light falls on the captain's face.
  const faceYaw = -1.25;
  c.root.rotation.set(0, faceYaw, 0);
  c.animate(dt, { speed: 0 });
  c.setVisible(true);
  const h = myShip.state.heading;
  const fx = -Math.sin(h), fz = -Math.cos(h);
  const rx = -fz, rz = fx;
  // Wide postcard of the ship at dawn; close on the captain while customizing.
  const sway = Math.sin(titleT * 0.08);
  const ship = myShip.group.position;
  const center = close
    ? player.world.clone().add(new THREE.Vector3(0, 1.25, 0))
    : new THREE.Vector3(ship.x, myShip.y + 6, ship.z).addScaledVector(new THREE.Vector3(fx, 0, fz), -1.5);
  const dist = 27 + sway * 2;
  const facing = new THREE.Vector3(-Math.sin(faceYaw), 0, -Math.cos(faceYaw));
  const camPos = close
    ? center.clone().addScaledVector(facing, 3.6).add(new THREE.Vector3(0, 0.25, 0))
    : center.clone()
      .add(new THREE.Vector3(-rx * dist, -2.5 + Math.sin(titleT * 0.2) * 0.3, -rz * dist))
      .add(new THREE.Vector3(fx * 3, 0, fz * 3));
  camera.position.lerp(camPos, Math.min(1, dt * (close ? 3 : 1.2)));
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

  seaEl.textContent = netStatus === 'online' ? `Sea: ${seaName === 'PUBLIC' ? 'Public sea' : seaName}` : netStatus === 'connecting' ? 'Finding the sea...' : netStatus === 'full' ? 'That sea is full' : 'Sailing alone (offline)';
  const others = [...remotes.values()].filter((r) => r.hasState).length;
  sailorsEl.textContent = netStatus === 'online' ? `${others + 1} sailor${others ? 's' : ''} in this sea` : '';

  const atHelm = player.mode === 'helm';
  helmPanel.classList.toggle('hidden', !atHelm);
  if (atHelm) {
    sailBar.style.width = `${Math.round(myShip.state.sail * 100)}%`;
    rudderMark.style.left = `calc(${50 - myShip.state.rudder * 48}% - 2px)`;
    speedEl.textContent = `${Math.max(0, myShip.state.speed * 1.4).toFixed(1)} knots`;
  }
  if (player.hint !== lastHint) {
    hintEl.textContent = player.hint;
    lastHint = player.hint;
  }
}

function updateLabels() {
  const w = window.innerWidth, h = window.innerHeight;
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
onResize();
requestAnimationFrame(frame);

// Debug hooks for testing.
(window as unknown as { soa: unknown }).soa = { player, myShip, remotes, link, terrainHeight, setTime: (f: number) => { timeOffset = 0; clockBase = f * dayMs; clockAt = performance.now(); }, DECK_Y };
