import * as THREE from 'three';
import { toonMaterial } from '../../render/materials';
import { HUB } from '../../shared/terrain';
import { addBoxSolid, addCircle, addPlatform } from '../collide';
import type { HubKit, HubPiece } from './types';

/**
 * Tidehaven, the hub town: lays the buildings from ./pieces/*.ts out on the island's
 * plateau, registers their colliders and floors, and builds the paving and the piers.
 * Positions are relative to the island's centre; +Z is south, toward the harbour.
 */

const kits = Object.values(import.meta.glob<{ default: HubKit }>('./pieces/*.ts', { eager: true }))
  .map((m) => m.default)
  .filter((k) => k && k.pieces);
const makers: Record<string, () => HubPiece> = Object.assign({}, ...kits.map((k) => k.pieces));

/** Yaw that turns a piece's front (+Z) to face the point (tx, tz) from (x, z). */
const faceTo = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);

interface Place { id: string; x: number; z: number; rot: number }

/** Where everything stands. Pieces a builder hasn't delivered yet are skipped. */
const LAYOUT: Place[] = (() => {
  const L: Place[] = [{ id: 'fountain', x: 0, z: 0, rot: 0 }];
  // Market stalls in a horseshoe around the fountain, open to the harbour street.
  const stalls: [string, number][] = [['stall-fish', -1.9], ['stall-curio', -0.95], ['stall-outfitter', 0], ['stall-food', 0.95], ['stall-tea', 1.9]];
  for (const [id, b] of stalls) {
    const x = Math.sin(b) * 15, z = -Math.cos(b) * 15;
    L.push({ id, x, z, rot: faceTo(x, z, 0, 0) });
  }
  L.push({ id: 'board', x: 9, z: 13, rot: faceTo(9, 13, 0, 0) });
  // The tavern faces the square from the west; the shipwright works the east shore.
  L.push({ id: 'tavern', x: -34, z: -2, rot: Math.PI / 2 });
  L.push({ id: 'shipwright', x: 33, z: 47, rot: 0 });
  // Townhouses ring the square.
  const houses: [number, number][] = [[-30, -28], [-12, -38], [8, -38], [27, -26], [38, -6], [-46, 22], [-30, 26], [40, 20]];
  houses.forEach(([x, z], k) => L.push({ id: k % 2 ? 'house-b' : 'house-a', x, z, rot: faceTo(x, z, 0, 0) }));
  // Lamps around the square and down the harbour street.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    L.push({ id: 'lamppost', x: Math.cos(a) * 23, z: Math.sin(a) * 23, rot: 0 });
  }
  for (const z of [34, 48, 60]) for (const x of [-12, 4]) L.push({ id: 'lamppost', x, z, rot: 0 });
  for (const [x, z, r] of [[-22, 52, 0.4], [14, 56, -0.8], [-46, 14, 1.2], [20, 30, 2.2]]) L.push({ id: 'crates', x, z, rot: r });
  return L;
})();

/** Piers reaching south into the harbour, where sailors tie up. */
const PIERS = [{ x: -30 }, { x: -4 }];
const PIER_Z0 = 63, PIER_Z1 = 112, PIER_TOP = 1.8, PIER_W = 4;

export interface TownSpot { id: string; piece: string; pos: THREE.Vector3; facing: number }

export interface Town {
  group: THREE.Group;
  /** Named points in world space: 'npc:barkeep', 'use:shop', ... with the piece they belong to. */
  spots: TownSpot[];
  /** cam: the camera's position, so roofs lift away when you look around indoors. */
  update(dt: number, time: number, night: number, cam?: THREE.Vector3): void;
}

export function buildTown(): Town {
  const group = new THREE.Group();
  group.name = 'tidehaven';
  const spots: TownSpot[] = [];
  const pieces: HubPiece[] = [];
  const Y = HUB.ground;
  // Roofs to hide while the camera is inside their building.
  const roofs: { obj: THREE.Object3D; x: number; z: number; c: number; s: number; hw: number; hd: number; top: number }[] = [];

  for (const p of LAYOUT) {
    const make = makers[p.id];
    if (!make) continue;
    const piece = make();
    pieces.push(piece);
    const wx = HUB.x + p.x, wz = HUB.z + p.z;
    piece.group.position.set(wx, Y, wz);
    piece.group.rotation.y = p.rot;
    group.add(piece.group);
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    // Local (x, z) to world, matching Object3D rotation about Y.
    const tx = (x: number, z: number) => wx + x * c + z * s;
    const tz = (x: number, z: number) => wz - x * s + z * c;
    for (const b of piece.solids) addBoxSolid(tx(b.x, b.z), tz(b.x, b.z), b.w, b.d, b.rot + p.rot, Y + b.y0, Y + b.y1);
    for (const o of piece.circles) addCircle(tx(o.x, o.z), tz(o.x, o.z), o.r, Y + o.y0, Y + o.y1);
    for (const f of piece.platforms) addPlatform(tx(f.x, f.z), tz(f.x, f.z), f.w, f.d, f.rot + p.rot, Y + f.top);
    piece.group.traverse((o) => {
      if (o.name.endsWith('-roof')) roofs.push({ obj: o, x: wx, z: wz, c, s, hw: piece.footprint.w * 0.45, hd: piece.footprint.d * 0.4, top: Y + 7 });
    });
    for (const sp of piece.spots) {
      spots.push({ id: sp.id, piece: p.id, pos: new THREE.Vector3(tx(sp.x, sp.z), Y + sp.y, tz(sp.x, sp.z)), facing: sp.facing + p.rot });
    }
  }

  group.add(buildPaving(Y));
  group.add(buildPiers());

  return {
    group,
    spots,
    update(dt, time, night, cam) {
      for (const p of pieces) p.update?.(dt, time, night);
      if (!cam) return;
      for (const r of roofs) {
        const dx = cam.x - r.x, dz = cam.z - r.z;
        const lx = dx * r.c - dz * r.s, lz = dx * r.s + dz * r.c;
        r.obj.visible = !(Math.abs(lx) < r.hw && Math.abs(lz) < r.hd && cam.y < r.top);
      }
    },
  };
}

/** Cobbles: a round square around the fountain and a street down to the piers. */
function buildPaving(y: number): THREE.Group {
  const g = new THREE.Group();
  const stone = toonMaterial({ color: '#a8a296' });
  const dark = toonMaterial({ color: '#7f786a' });
  const square = new THREE.Mesh(new THREE.CircleGeometry(26, 28), stone);
  square.rotation.x = -Math.PI / 2;
  square.position.set(HUB.x, y + 0.03, HUB.z);
  g.add(square);
  const ring = new THREE.Mesh(new THREE.RingGeometry(26, 27.4, 28), dark);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(HUB.x, y + 0.035, HUB.z);
  g.add(ring);
  // The harbour street, a little wider than the gap between the two piers.
  const street = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), stone);
  street.rotation.x = -Math.PI / 2;
  street.position.set(HUB.x - 17, y + 0.03, HUB.z + 42);
  g.add(street);
  return g;
}

function buildPiers(): THREE.Group {
  const g = new THREE.Group();
  const plank = [toonMaterial({ color: '#8a6a48' }), toonMaterial({ color: '#7a5c3c' })];
  const post = toonMaterial({ color: '#5a4430' });
  const plankGeo = new THREE.BoxGeometry(PIER_W, 0.35, 3.05);
  const postGeo = new THREE.BoxGeometry(0.5, 9, 0.5);
  for (const pier of PIERS) {
    const x = HUB.x + pier.x;
    const n = Math.round((PIER_Z1 - PIER_Z0) / 3);
    for (let k = 0; k < n; k++) {
      const z = HUB.z + PIER_Z0 + 1.5 + k * 3;
      const m = new THREE.Mesh(plankGeo, plank[k % 2]);
      m.position.set(x, PIER_TOP - 0.175, z);
      m.receiveShadow = true;
      g.add(m);
      if (k % 3 === 0) for (const side of [-1, 1]) {
        const p = new THREE.Mesh(postGeo, post);
        p.position.set(x + side * (PIER_W / 2), PIER_TOP - 4.3, z);
        g.add(p);
      }
    }
    // Bollards to tie up to along the far half.
    for (let z = PIER_Z0 + 24; z < PIER_Z1; z += 12) for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.6, 6), post);
      b.position.set(x + side * (PIER_W / 2 - 0.35), PIER_TOP + 0.3, HUB.z + z);
      g.add(b);
    }
    addPlatform(x, HUB.z + (PIER_Z0 + PIER_Z1) / 2, PIER_W, PIER_Z1 - PIER_Z0, 0, PIER_TOP);
  }
  return g;
}
