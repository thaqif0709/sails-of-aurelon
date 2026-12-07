/**
 * Dev-only preview of the sea monsters: `npm run dev`, then open /monsters.html.
 * ?m=<id> picks one, ?pose=tell holds a pose, ?yaw=0.8 fixes the angle, ?ui=0 hides the UI,
 * ?all=1 lines them all up with a sailor and a Fangfin for scale.
 */
import * as THREE from 'three';
import { toonMaterial } from '../render/materials';
import { Character, DEFAULT_LOOK } from '../entities/character';
import { POSES, type MonsterModule, type MonsterPose, type MonsterRig } from '../entities/monsters/types';

const mods = Object.values(import.meta.glob<{ default: MonsterModule }>('../entities/monsters/*.ts', { eager: true }))
  .map((m) => m.default).filter((m) => m && m.info && m.build);
const q = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(q.get('px') || 0.5));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const water = new THREE.Color('#1d6f8a');
scene.background = water;
scene.fog = new THREE.Fog(water, 25, 140);
scene.add(new THREE.HemisphereLight('#bfe8ff', '#20404a', 1.6));
const sun = new THREE.DirectionalLight('#fff4d8', 2.2);
sun.position.set(20, 40, 10);
scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(160, 40), toonMaterial({ color: '#c9ac76' }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.02;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);

// A sailor for scale.
const sailor = new Character({ ...DEFAULT_LOOK });
scene.add(sailor.root);

let current: { mod: MonsterModule; rig: MonsterRig }[] = [];
let pose: MonsterPose = (q.get('pose') as MonsterPose) || 'idle';
let poseTime = 0;

function bounds(rig: MonsterRig) {
  rig.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(rig.root);
}

function show(ids: string[]) {
  for (const c of current) scene.remove(c.rig.root);
  current = ids.map((id) => mods.find((m) => m.info.id === id)!).filter(Boolean).map((mod) => ({ mod, rig: mod.build() }));
  // Line them up along x, each resting on the sand.
  let x = 0;
  for (const c of current) {
    const b = bounds(c.rig);
    const w = b.max.x - b.min.x;
    c.rig.root.position.set(x + w / 2 - (b.min.x + b.max.x) / 2 + c.rig.root.position.x, -b.min.y + 0.3, 0);
    x += w + 4;
    scene.add(c.rig.root);
  }
  const all = new THREE.Box3();
  for (const c of current) all.union(bounds(c.rig));
  sailor.root.position.set(all.min.x - 2.5, 0, 2);
  const size = all.getSize(new THREE.Vector3());
  const centre = all.getCenter(new THREE.Vector3());
  const dist = Math.max(size.x * 0.9, size.y * 1.4, size.z * 0.9, 8);
  camTarget.copy(centre);
  camDist = dist;
  card(current.length === 1 ? current[0].mod : null);
}

const camTarget = new THREE.Vector3();
let camDist = 10;
let yaw = q.has('yaw') ? Number(q.get('yaw')) : 0.6;

function card(mod: MonsterModule | null) {
  const el = document.getElementById('card')!;
  if (!mod || q.get('ui') === '0') { el.style.display = 'none'; return; }
  const i = mod.info;
  el.style.display = '';
  el.innerHTML = `<h2>${i.name}</h2><small>${i.title} · ${i.length} m · ${i.hp} HP · party of ${i.party} · ${i.depth[0]}–${i.depth[1]} m</small>
    <div>${i.blurb}</div><ul>${i.attacks.map((a) => `<li><b>${a.name}</b>: ${a.tell} → ${a.effect}</li>`).join('')}</ul>
    <div style="margin-top:6px"><b>Weak point:</b> ${i.weakPoint}</div>`;
}

const ui = document.getElementById('ui')!;
if (q.get('ui') === '0') ui.style.display = 'none';
function button(label: string, on: () => void) { const b = document.createElement('button'); b.textContent = label; b.onclick = on; ui.appendChild(b); return b; }
for (const m of mods) button(m.info.name, () => show([m.info.id]));
button('All', () => show(mods.map((m) => m.info.id)));
for (const p of POSES) button(p, () => { pose = p; poseTime = 0; });

show(q.get('all') === '1' ? mods.map((m) => m.info.id) : [q.get('m') || mods[0]?.info.id].filter(Boolean) as string[]);

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const time = clock.elapsedTime;
  poseTime += dt;
  // Cycle tell → attack → idle when holding "attack", so the telegraph reads in sequence.
  for (const c of current) c.rig.animate(dt, time, pose, poseTime);
  sailor.animate(dt, { speed: 0, wave: 0 });
  if (!q.has('yaw')) yaw += dt * 0.15;
  camera.position.set(camTarget.x + Math.sin(yaw) * camDist, camTarget.y + camDist * 0.35, camTarget.z + Math.cos(yaw) * camDist);
  camera.lookAt(camTarget);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
(window as unknown as { preview: unknown }).preview = { mods: mods.map((m) => m.info), setPose: (p: MonsterPose) => { pose = p; poseTime = 0; } };
