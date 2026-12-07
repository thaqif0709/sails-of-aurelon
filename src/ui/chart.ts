import type { Island } from '../shared/terrain';

/**
 * The sea chart (M): an old-paper map of the Shallows drawn from the same terrain the
 * world is built from. Islands you haven't found yet lie under a fog with a question
 * mark. Your sailor, your ship, the voyage goal and other sailors are drawn on top,
 * live, while it's open. Wheel zooms about the pointer; drag pans.
 */

export interface ChartPoint { x: number; z: number }
export interface ChartState {
  you: ChartPoint & { heading: number };
  ship: ChartPoint & { heading: number };
  goal: (ChartPoint & { label: string }) | null;
  mates: (ChartPoint & { name: string })[];
  wrecks: (ChartPoint & { name: string })[];
  places: (ChartPoint & { name: string })[];
  discovered: Set<string>;
}

const M_PER_PX = 4; // the base image's resolution

export class SeaChart {
  private base: HTMLCanvasElement | null = null;
  private bounds = { x0: 0, z0: 0, x1: 0, z1: 0 };
  // View: the world point at the canvas centre, and pixels per metre.
  private cx = 0;
  private cz = 0;
  private scale = 0.4;
  private fitScale = 0.4;
  private dragging: { x: number; y: number; cx: number; cz: number } | null = null;
  private ctx: CanvasRenderingContext2D;

  constructor(private canvas: HTMLCanvasElement, private height: (x: number, z: number) => number, private islands: Island[]) {
    this.ctx = canvas.getContext('2d')!;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const i of islands) {
      x0 = Math.min(x0, i.x - i.r * 2); x1 = Math.max(x1, i.x + i.r * 2);
      z0 = Math.min(z0, i.z - i.r * 2); z1 = Math.max(z1, i.z + i.r * 2);
    }
    this.bounds = { x0: x0 - 120, z0: z0 - 120, x1: x1 + 120, z1: z1 + 120 };
    this.cx = (this.bounds.x0 + this.bounds.x1) / 2;
    this.cz = (this.bounds.z0 + this.bounds.z1) / 2;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const [wx, wz] = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      const k = Math.exp(-e.deltaY * 0.0015);
      this.scale = Math.min(6, Math.max(this.fitScale * 0.8, this.scale * k));
      // Keep the point under the pointer where it is.
      const [nx, nz] = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      this.cx += wx - nx;
      this.cz += wz - nz;
    }, { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      this.dragging = { x: e.clientX, y: e.clientY, cx: this.cx, cz: this.cz };
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add('drag');
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.cx = this.dragging.cx - (e.clientX - this.dragging.x) / this.scale;
      this.cz = this.dragging.cz - (e.clientY - this.dragging.y) / this.scale;
    });
    const stop = () => { this.dragging = null; canvas.classList.remove('drag'); };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
  }

  /** Fit the whole sea, centred on where you are. */
  open(you: ChartPoint) {
    this.resize();
    const b = this.bounds;
    this.fitScale = Math.min(this.canvas.width / (b.x1 - b.x0), this.canvas.height / (b.z1 - b.z0));
    this.scale = this.fitScale * 1.6;
    this.cx = you.x;
    this.cz = you.z;
  }

  private resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(200, Math.round(r.width)), h = Math.max(150, Math.round(r.height));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  private toScreen(x: number, z: number): [number, number] {
    return [(x - this.cx) * this.scale + this.canvas.width / 2, (z - this.cz) * this.scale + this.canvas.height / 2];
  }
  private toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.canvas.width / 2) / this.scale + this.cx, (sy - this.canvas.height / 2) / this.scale + this.cz];
  }

  /** Paint the sea and land once, from the terrain. */
  private buildBase() {
    const b = this.bounds;
    const w = Math.ceil((b.x1 - b.x0) / M_PER_PX), h = Math.ceil((b.z1 - b.z0) / M_PER_PX);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(w, h);
    const d = img.data;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = b.x0 + (i + 0.5) * M_PER_PX, z = b.z0 + (j + 0.5) * M_PER_PX;
        const y = this.height(x, z);
        let r: number, gg: number, bb: number;
        if (y < 0) {
          // Paper-blue water, darker with depth, a pale ring in the shallows.
          const t = Math.min(1, -y / 40);
          r = 196 - 70 * t; gg = 214 - 58 * t; bb = 206 - 28 * t;
          if (y > -2.5) { r += 18; gg += 14; bb += 6; }
        } else if (y < 1.6) {
          r = 228; gg = 208; bb = 158; // sand
        } else {
          const t = Math.min(1, (y - 1.6) / 30);
          r = 160 - 30 * t + 40 * t * t; gg = 168 - 40 * t + 30 * t * t; bb = 104 - 20 * t + 40 * t * t;
        }
        // Paper grain.
        const n = ((i * 73856093) ^ (j * 19349663)) % 7;
        const k = (j * w + i) * 4;
        d[k] = r - n; d[k + 1] = gg - n; d[k + 2] = bb - n; d[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    this.base = c;
  }

  draw(s: ChartState) {
    if (!this.base) this.buildBase();
    this.resize();
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height, b = this.bounds;
    g.fillStyle = 'rgb(140, 167, 182)'; // the open sea beyond the chart's edge
    g.fillRect(0, 0, W, H);
    // The terrain image, pixelated so it matches the game.
    const [ox, oy] = this.toScreen(b.x0, b.z0);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.base!, ox, oy, (b.x1 - b.x0) * this.scale, (b.z1 - b.z0) * this.scale);

    // Grid every 200 m, like a sea chart.
    g.strokeStyle = 'rgba(90, 70, 40, 0.18)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = Math.ceil(b.x0 / 200) * 200; x < b.x1; x += 200) { const [sx] = this.toScreen(x, 0); g.moveTo(sx, 0); g.lineTo(sx, H); }
    for (let z = Math.ceil(b.z0 / 200) * 200; z < b.z1; z += 200) { const [, sy] = this.toScreen(0, z); g.moveTo(0, sy); g.lineTo(W, sy); }
    g.stroke();

    // Fog over islands not yet found.
    for (const isl of this.islands) {
      if (s.discovered.has(isl.name)) continue;
      const [sx, sy] = this.toScreen(isl.x, isl.z);
      const r = isl.r * 1.5 * this.scale;
      const grad = g.createRadialGradient(sx, sy, r * 0.3, sx, sy, r);
      grad.addColorStop(0, 'rgba(214, 206, 186, 0.97)');
      grad.addColorStop(1, 'rgba(214, 206, 186, 0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(sx, sy, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(90, 70, 40, 0.7)';
      g.font = `bold ${Math.round(Math.max(14, Math.min(30, r * 0.5)))}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', sx, sy);
    }

    const label = (text: string, sx: number, sy: number, size: number, color = '#3a2a16', italic = false) => {
      g.font = `${italic ? 'italic ' : ''}bold ${size}px Georgia, serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(240, 230, 205, 0.85)';
      g.strokeText(text, sx, sy);
      g.fillStyle = color;
      g.fillText(text, sx, sy);
    };
    for (const isl of this.islands) {
      if (!s.discovered.has(isl.name)) continue;
      const [sx, sy] = this.toScreen(isl.x, isl.z);
      label(isl.name, sx, sy - isl.r * this.scale - 10, Math.round(Math.max(12, Math.min(18, 12 + this.scale * 6))));
    }
    for (const p of s.places) {
      const [sx, sy] = this.toScreen(p.x, p.z);
      g.fillStyle = '#7a3a1a';
      g.fillRect(sx - 3, sy - 3, 6, 6);
      if (this.scale > this.fitScale * 1.3) label(p.name, sx, sy + 12, 11, '#5a2a10', true);
    }
    for (const w of s.wrecks) {
      const [sx, sy] = this.toScreen(w.x, w.z);
      g.strokeStyle = '#6a2a1a';
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(sx - 5, sy - 5); g.lineTo(sx + 5, sy + 5); g.moveTo(sx + 5, sy - 5); g.lineTo(sx - 5, sy + 5); g.stroke();
      if (this.scale > this.fitScale * 1.3) label(w.name, sx, sy + 13, 11, '#6a2a1a', true);
    }
    for (const m of s.mates) {
      const [sx, sy] = this.toScreen(m.x, m.z);
      g.fillStyle = '#2a6fb0';
      g.beginPath(); g.arc(sx, sy, 4, 0, Math.PI * 2); g.fill();
      label(m.name, sx, sy - 11, 11, '#1a4a80');
    }
    if (s.goal) {
      const [sx, sy] = this.toScreen(s.goal.x, s.goal.z);
      const pulse = 1 + 0.15 * Math.sin(performance.now() / 250);
      g.save();
      g.translate(sx, sy);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#e8a91c';
      g.strokeStyle = '#3a2a16';
      g.lineWidth = 2;
      const r = 6 * pulse;
      g.fillRect(-r, -r, r * 2, r * 2);
      g.strokeRect(-r, -r, r * 2, r * 2);
      g.restore();
      label(s.goal.label, sx, sy - 16, 12, '#7a4a00');
    }
    // Your ship: a little hull pointing where she's headed (heading 0 is bow to -Z, north).
    {
      const [sx, sy] = this.toScreen(s.ship.x, s.ship.z);
      g.save();
      g.translate(sx, sy);
      g.rotate(-s.ship.heading);
      g.fillStyle = '#5a3a1a';
      g.beginPath(); g.moveTo(0, -9); g.lineTo(4.5, 2); g.lineTo(3.5, 7); g.lineTo(-3.5, 7); g.lineTo(-4.5, 2); g.closePath(); g.fill();
      g.restore();
    }
    // You: a red arrow.
    {
      const [sx, sy] = this.toScreen(s.you.x, s.you.z);
      g.save();
      g.translate(sx, sy);
      g.rotate(-s.you.heading);
      g.fillStyle = '#d2342c';
      g.strokeStyle = '#fff4dc';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.stroke(); g.fill();
      g.restore();
    }
    // Compass rose, top right.
    {
      const x = W - 46, y = 46;
      g.strokeStyle = '#3a2a16';
      g.fillStyle = '#3a2a16';
      g.lineWidth = 1.5;
      g.beginPath(); g.arc(x, y, 24, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x + 6, y); g.lineTo(x, y + 30); g.lineTo(x - 6, y); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x + 6, y); g.lineTo(x - 6, y); g.closePath(); g.fill();
      label('N', x, y - 38, 13);
    }
    // Scale bar.
    {
      const m = this.scale * 200 > 60 ? 200 : 500;
      const px = m * this.scale, x = 16, y = H - 18;
      g.strokeStyle = '#3a2a16';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x, y); g.lineTo(x + px, y); g.lineTo(x + px, y - 4); g.stroke();
      g.font = '11px Georgia, serif';
      g.textAlign = 'left';
      g.fillStyle = '#3a2a16';
      g.fillText(`${m} m`, x + px + 6, y - 2);
    }
  }
}
