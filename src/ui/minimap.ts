import { HUB, HAVEN_LOTS, HAVEN_PIERS, havenPaved } from '../shared/terrain';

/**
 * The minimap: a round map in the corner, centred on you and turned so that what the
 * camera looks at is up. It is painted from the terrain in tiles as you travel (sea, sand,
 * grass, rock), with Tidehaven's streets, rooftops and piers drawn in. Your ship, the
 * voyage goal and other sailors are marked; ones beyond the rim sit on the rim, pointing.
 * It zooms out at sea and in on land.
 */

export interface MiniState {
  you: { x: number; z: number; facing: number };
  /** The camera's bearing: 0 looks north (-Z), clockwise positive. */
  view: number;
  ship: { x: number; z: number; heading: number } | null;
  goal: { x: number; z: number } | null;
  mates: { x: number; z: number }[];
  atSea: boolean;
}

const MPP = 1.25; // metres per tile pixel
const TILE = 128; // pixels per tile side
const SPAN = MPP * TILE;

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private tiles = new Map<string, HTMLCanvasElement>();
  private queue: string[] = [];
  private radius = 70; // metres from centre to rim, eased toward the target
  private size = 0;

  constructor(private canvas: HTMLCanvasElement, private height: (x: number, z: number) => number) {
    this.ctx = canvas.getContext('2d')!;
  }

  private tileAt(tx: number, tz: number): HTMLCanvasElement | null {
    const k = tx + ',' + tz;
    const t = this.tiles.get(k);
    if (t) return t;
    if (!this.queue.includes(k)) this.queue.push(k);
    return null;
  }

  /** Paint one queued tile (a frame's worth of work). */
  private buildOne() {
    const k = this.queue.shift();
    if (!k) return;
    const [tx, tz] = k.split(',').map(Number);
    const c = document.createElement('canvas');
    c.width = c.height = TILE;
    const g = c.getContext('2d')!;
    const img = g.createImageData(TILE, TILE);
    const d = img.data;
    const x0 = tx * SPAN, z0 = tz * SPAN;
    const town = Math.abs(x0 + SPAN / 2 - HUB.x) < HUB.r * 2 + SPAN && Math.abs(z0 + SPAN / 2 - HUB.z) < HUB.r * 2 + SPAN;
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
      const x = x0 + (i + 0.5) * MPP, z = z0 + (j + 0.5) * MPP;
      const y = this.height(x, z);
      let r: number, gg: number, bb: number;
      if (y < 0) {
        const t = Math.min(1, -y / 30);
        r = 92 - 50 * t; gg = 170 - 70 * t; bb = 178 - 40 * t;
        if (y > -1.2) { r += 40; gg += 30; bb += 20; } // the surf line
      } else if (y < 1.4) {
        r = 226; gg = 204; bb = 150;
      } else {
        const t = Math.min(1, (y - 1.4) / 26);
        r = 116 - 10 * t + 70 * t * t; gg = 156 - 30 * t + 40 * t * t; bb = 84 + 60 * t * t;
      }
      if (town && y >= 0) {
        const dx = x - HUB.x, dz = z - HUB.z;
        if (havenPaved(dx, dz) > 0) { r = 182; gg = 174; bb = 160; }
      }
      const n = ((i * 73856093) ^ (j * 19349663)) & 3;
      const p = (j * TILE + i) * 4;
      d[p] = r - n; d[p + 1] = gg - n; d[p + 2] = bb - n; d[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    if (town) {
      // Rooftops and piers, drawn in world metres over the tile.
      g.save();
      g.scale(1 / MPP, 1 / MPP);
      g.translate(-x0, -z0);
      for (const l of HAVEN_LOTS) {
        g.save();
        g.translate(HUB.x + l.x, HUB.z + l.z);
        g.rotate(-l.rot);
        g.fillStyle = '#9a5a44';
        g.fillRect(-l.w * 0.42, -l.d * 0.42, l.w * 0.84, l.d * 0.84);
        g.strokeStyle = '#5a3428';
        g.lineWidth = 0.8;
        g.strokeRect(-l.w * 0.42, -l.d * 0.42, l.w * 0.84, l.d * 0.84);
        g.restore();
      }
      g.fillStyle = '#8a6440';
      for (const px of HAVEN_PIERS.xs) g.fillRect(HUB.x + px - HAVEN_PIERS.w / 2, HUB.z + HAVEN_PIERS.z0, HAVEN_PIERS.w, HAVEN_PIERS.z1 - HAVEN_PIERS.z0);
      g.restore();
    }
    this.tiles.set(k, c);
    // Keep memory bounded: forget the oldest tiles past a few hundred.
    if (this.tiles.size > 300) this.tiles.delete(this.tiles.keys().next().value!);
  }

  draw(s: MiniState, dt: number) {
    const cv = this.canvas;
    const px = Math.round(cv.getBoundingClientRect().width * Math.min(2, window.devicePixelRatio || 1));
    if (px > 0 && px !== this.size) { cv.width = cv.height = px; this.size = px; }
    const S = this.size;
    if (!S) return;
    const g = this.ctx;
    const target = s.atSea ? 260 : 70;
    this.radius += (target - this.radius) * Math.min(1, dt * 2);
    const R = S / 2, k = R / this.radius; // pixels per metre

    // Build a tile or two per frame, nearest first.
    this.queue.sort((a, b) => {
      const [ax, az] = a.split(',').map(Number), [bx, bz] = b.split(',').map(Number);
      const da = Math.hypot((ax + 0.5) * SPAN - s.you.x, (az + 0.5) * SPAN - s.you.z);
      const db = Math.hypot((bx + 0.5) * SPAN - s.you.x, (bz + 0.5) * SPAN - s.you.z);
      return da - db;
    });
    this.buildOne();
    if (this.queue.length > 4) this.buildOne();

    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath();
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#3a7d8a';
    g.fillRect(0, 0, S, S);
    // The world, turned so the view direction is up.
    g.save();
    g.translate(R, R);
    g.rotate(-s.view);
    g.scale(k, k);
    g.translate(-s.you.x, -s.you.z);
    g.imageSmoothingEnabled = k * MPP < 2.5;
    const reach = this.radius * 1.5;
    const t0x = Math.floor((s.you.x - reach) / SPAN), t1x = Math.floor((s.you.x + reach) / SPAN);
    const t0z = Math.floor((s.you.z - reach) / SPAN), t1z = Math.floor((s.you.z + reach) / SPAN);
    for (let tx = t0x; tx <= t1x; tx++) for (let tz = t0z; tz <= t1z; tz++) {
      const t = this.tileAt(tx, tz);
      if (t) g.drawImage(t, tx * SPAN, tz * SPAN, SPAN + 0.05, SPAN + 0.05);
    }
    g.restore();

    // Markers: world point -> minimap pixel, clamped to the rim if beyond it.
    const cs = Math.cos(-s.view), sn = Math.sin(-s.view);
    const place = (x: number, z: number, inset: number): [number, number, boolean] => {
      const dx = (x - s.you.x) * k, dz = (z - s.you.z) * k;
      let mx = dx * cs - dz * sn, my = dx * sn + dz * cs;
      const m = Math.hypot(mx, my), lim = R - inset;
      const out = m > lim;
      if (out) { mx *= lim / m; my *= lim / m; }
      return [R + mx, R + my, out];
    };
    const u = S / 170; // marker scale
    for (const m of s.mates) {
      const [x, y] = place(m.x, m.z, 5 * u);
      g.fillStyle = '#f4f1ea';
      g.strokeStyle = '#1a2a30';
      g.lineWidth = 1.5 * u;
      g.beginPath(); g.arc(x, y, 3.2 * u, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    if (s.ship) {
      const [x, y, out] = place(s.ship.x, s.ship.z, 8 * u);
      g.save();
      g.translate(x, y);
      g.rotate(out ? Math.atan2(y - R, x - R) + Math.PI / 2 : -s.ship.heading - s.view);
      g.fillStyle = '#7fe0d4';
      g.strokeStyle = '#123';
      g.lineWidth = 1.5 * u;
      g.beginPath();
      if (out) { g.moveTo(0, -7 * u); g.lineTo(5 * u, 4 * u); g.lineTo(-5 * u, 4 * u); }
      else { g.moveTo(0, -8 * u); g.lineTo(4 * u, -2 * u); g.lineTo(3.5 * u, 7 * u); g.lineTo(-3.5 * u, 7 * u); g.lineTo(-4 * u, -2 * u); }
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
    if (s.goal) {
      const [x, y] = place(s.goal.x, s.goal.z, 7 * u);
      g.save();
      g.translate(x, y);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#ffd36e';
      g.strokeStyle = '#2a1a08';
      g.lineWidth = 1.5 * u;
      g.fillRect(-4.5 * u, -4.5 * u, 9 * u, 9 * u);
      g.strokeRect(-4.5 * u, -4.5 * u, 9 * u, 9 * u);
      g.restore();
    }
    // You: an arrow at the centre, pointing the way your sailor faces.
    g.save();
    g.translate(R, R);
    g.rotate(-s.you.facing - s.view);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#111';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(0, -8 * u); g.lineTo(6 * u, 6 * u); g.lineTo(0, 3 * u); g.lineTo(-6 * u, 6 * u);
    g.closePath(); g.stroke(); g.fill();
    g.restore();
    g.restore();

    // Rim, and N riding round it.
    g.strokeStyle = 'rgba(20, 16, 10, 0.85)';
    g.lineWidth = 4 * u;
    g.beginPath(); g.arc(R, R, R - 2 * u, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(232, 214, 170, 0.9)';
    g.lineWidth = 1.5 * u;
    g.beginPath(); g.arc(R, R, R - 4.5 * u, 0, Math.PI * 2); g.stroke();
    const na = -s.view - Math.PI / 2;
    const nx = R + Math.cos(na) * (R - 11 * u), ny = R + Math.sin(na) * (R - 11 * u);
    g.fillStyle = 'rgba(20, 16, 10, 0.8)';
    g.beginPath(); g.arc(nx, ny, 8 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffd36e';
    g.font = `${Math.round(10 * u)}px Silkscreen, monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', nx, ny + 0.5 * u);
  }
}
