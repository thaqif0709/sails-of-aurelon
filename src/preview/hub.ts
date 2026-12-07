/**
 * Dev-only preview of Tidehaven's buildings: `npm run dev`, then open /hub.html.
 * ?p=<piece> shows one piece, ?all=1 lines up every piece; ?yaw=0.8 fixes the angle;
 * ?pitch=0.5 sets camera height; ?dist=30 sets distance; ?night=1 for night lighting;
 * ?boxes=1 draws the colliders (red), platforms (green) and spots (yellow); ?ui=0 hides buttons;
 * ?inside=1 moves the camera to eye height at the piece's centre (for interiors).
 */
import * as THREE from 'three';
import { toonMaterial } from '../render/materials';
import { Character, DEFAULT_LOOK } from '../entities/character';
import type { HubKit, HubPiece } from '../world/hub/types';

const kits = Object.values(import.meta.glob<{ default: HubKit }>('../world/hub/pieces/*.ts', { eager: true })).map((m) => m.default).filter((k) => k && k.pieces);
const all: { id: string; make: () => HubPiece }[] = kits.flatMap((k) => Object.entries(k.pieces).map(([id, make]) => ({ id, make })));
const q = new URLSearchParams(location.search);
const night = q.get('night') === '1' ? 1 : 0;

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Number(q.get('px') || 0.5));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const sky = new THREE.Color(night ? '#1b2340' : '#8cc8e8');
scene.background = sky;
scene.fog = new THREE.Fog(sky, 80, 260);
scene.add(new THREE.HemisphereLight(night ? '#5a6aa0' : '#dff2ff', night ? '#1a1a28' : '#5a6a3a', night ? 0.7 : 1.5));
const sun = new THREE.DirectionalLight(night ? '#8090c0' : '#fff2d8', night ? 0.5 : 2.2);
sun.position.set(30, 50, 20);
scene.add(sun);
const ground = new THREE.Mesh(new THREE.CircleGeometry(200, 48), toonMaterial({ color: '#cdb783' }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const sailor = new Character({ ...DEFAULT_LOOK });
scene.add(sailor.root);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);

let shown: { id: string; piece: HubPiece; root: THREE.Group }[] = [];
const camTarget = new THREE.Vector3();
let camDist = 20;

function debugFor(p: HubPiece): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.LineBasicMaterial({ color: '#ff3030' }), green = new THREE.LineBasicMaterial({ color: '#30ff60' });
  for (const s of p.solids) {
    const b = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(s.w, s.y1 - s.y0, s.d)), red);
    b.position.set(s.x, (s.y0 + s.y1) / 2, s.z); b.rotation.y = s.rot; g.add(b);
  }
  for (const c of p.circles) {
    const b = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.CylinderGeometry(c.r, c.r, c.y1 - c.y0, 8)), red);
    b.position.set(c.x, (c.y0 + c.y1) / 2, c.z); g.add(b);
  }
  for (const f of p.platforms) {
    const b = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(f.w, 0.05, f.d)), green);
    b.position.set(f.x, f.top, f.z); b.rotation.y = f.rot; g.add(b);
  }
  for (const s of p.spots) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.8, 4), new THREE.MeshBasicMaterial({ color: '#ffe030' }));
    cone.rotation.x = -Math.PI / 2; // points along -Z, the facing direction
    cone.position.set(0, 0.4, -0.3);
    const arrow = new THREE.Group();
    arrow.add(cone);
    arrow.rotation.y = s.facing;
    arrow.position.set(s.x, s.y, s.z);
    g.add(arrow);
  }
  return g;
}

function show(ids: string[]) {
  for (const s of shown) scene.remove(s.root);
  shown = [];
  let x = 0;
  for (const id of ids) {
    const make = all.find((a) => a.id === id)?.make;
    if (!make) continue;
    const piece = make();
    const root = new THREE.Group();
    root.add(piece.group);
    if (q.get('boxes') === '1') root.add(debugFor(piece));
    root.position.x = x + piece.footprint.w / 2;
    x += piece.footprint.w + 6;
    scene.add(root);
    shown.push({ id, piece, root });
  }
  const box = new THREE.Box3();
  for (const s of shown) box.union(new THREE.Box3().setFromObject(s.root));
  const size = box.getSize(new THREE.Vector3());
  camTarget.copy(box.getCenter(new THREE.Vector3()));
  camTarget.y = Math.min(camTarget.y, size.y * 0.4);
  camDist = Number(q.get('dist')) || Math.max(size.x, size.z, size.y * 1.4, 10) * 1.05;
  // A sailor beside the first piece's front-left corner, for scale.
  const f = shown[0];
  if (f) sailor.root.position.set(f.root.position.x - f.piece.footprint.w / 2 - 1.5, 0, f.piece.footprint.d / 2 + 2);
}

const ui = document.getElementById('ui')!;
if (q.get('ui') === '0') ui.style.display = 'none';
for (const a of all) { const b = document.createElement('button'); b.textContent = a.id; b.onclick = () => show([a.id]); ui.appendChild(b); }
const allB = document.createElement('button'); allB.textContent = 'All'; allB.onclick = () => show(all.map((a) => a.id)); ui.appendChild(allB);

show(q.get('all') === '1' ? all.map((a) => a.id) : [q.get('p') || all[0]?.id].filter(Boolean) as string[]);

let yaw = q.has('yaw') ? Number(q.get('yaw')) : 0.5;
const pitch = q.has('pitch') ? Number(q.get('pitch')) : 0.42;
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  for (const s of shown) s.piece.update?.(dt, clock.elapsedTime, night);
  sailor.animate(dt, { speed: 0 });
  if (!q.has('yaw')) yaw += dt * 0.12;
  if (q.get('inside') === '1' && shown[0]) {
    const c = shown[0].root.position;
    camera.position.set(c.x + Math.sin(yaw) * 2, 1.7, c.z + Math.cos(yaw) * 2);
    camera.lookAt(c.x - Math.sin(yaw) * 6, 1.4, c.z - Math.cos(yaw) * 6);
  } else {
    camera.position.set(camTarget.x + Math.sin(yaw) * Math.cos(pitch) * camDist, camTarget.y + Math.sin(pitch) * camDist, camTarget.z + Math.cos(yaw) * Math.cos(pitch) * camDist);
    camera.lookAt(camTarget);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
