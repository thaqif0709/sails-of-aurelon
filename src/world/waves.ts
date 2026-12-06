/**
 * Gerstner waves. The same function runs in the water vertex shader (GLSL) and on
 * the CPU for buoyancy, so ships sit on exactly the surface players see.
 */

export interface Wave { dirX: number; dirZ: number; length: number; steep: number; amp: number }

const BASE: Wave[] = [
  { dirX: 1.0, dirZ: 0.25, length: 62, steep: 0.22, amp: 1.05 },
  { dirX: 0.55, dirZ: 1.0, length: 35, steep: 0.26, amp: 0.6 },
  { dirX: -0.7, dirZ: 0.8, length: 21, steep: 0.3, amp: 0.32 },
  { dirX: 0.9, dirZ: -0.6, length: 11, steep: 0.32, amp: 0.15 },
];

export const WAVE_COUNT = BASE.length;
const G = 9.8;

/** Current sea state multiplier (calm 0.4 .. storm 2.0). */
export const sea = { scale: 1 };

/** Islands calm the sea around them: vec4(x, z, radius, 0) per island. */
export const MAX_ISLANDS = 16;
export const calmZones: { x: number; z: number; r: number }[] = [];

export function dampAt(x: number, z: number): number {
  let m = 1;
  for (const c of calmZones) {
    const d = Math.hypot(x - c.x, z - c.z);
    const t = Math.min(1, Math.max(0, (d - c.r * 0.55) / (c.r * 0.9)));
    m = Math.min(m, 0.25 + 0.75 * t * t * (3 - 2 * t));
  }
  return m;
}

function norm(w: Wave) {
  const l = Math.hypot(w.dirX, w.dirZ);
  return { x: w.dirX / l, z: w.dirZ / l };
}

/** Packed uniforms: vec4(dirX, dirZ, k, speed) and vec2(amp, steep). */
export function waveUniforms() {
  const a: number[] = [];
  const b: number[] = [];
  for (const w of BASE) {
    const d = norm(w);
    const k = (2 * Math.PI) / w.length;
    a.push(d.x, d.z, k, Math.sqrt(G * k));
    b.push(w.amp, w.steep);
  }
  return { a, b };
}

/** Displacement of the surface point that starts at (x, z). Writes [dx, y, dz]. */
export function displace(x: number, z: number, time: number, out: number[]): number[] {
  let dx = 0, dy = 0, dz = 0;
  const s = sea.scale;
  for (const w of BASE) {
    const d = norm(w);
    const k = (2 * Math.PI) / w.length;
    const c = Math.sqrt(G * k);
    const f = k * (d.x * x + d.z * z) - c * time;
    const amp = w.amp * s;
    const q = w.steep / (k * w.amp * BASE.length);
    const cos = Math.cos(f);
    dx += q * amp * d.x * cos;
    dz += q * amp * d.z * cos;
    dy += amp * Math.sin(f);
  }
  const m = dampAt(x, z);
  out[0] = dx * m; out[1] = dy * m; out[2] = dz * m;
  return out;
}

const tmp = [0, 0, 0];
/** Water height at world (x, z), inverting the horizontal displacement. */
export function heightAt(x: number, z: number, time: number): number {
  let px = x, pz = z;
  for (let i = 0; i < 3; i++) {
    displace(px, pz, time, tmp);
    px = x - tmp[0];
    pz = z - tmp[2];
  }
  displace(px, pz, time, tmp);
  return tmp[1];
}

export function islandUniform(): number[] {
  const out: number[] = [];
  for (let i = 0; i < MAX_ISLANDS; i++) {
    const c = calmZones[i];
    out.push(c ? c.x : 0, c ? c.z : 0, c ? c.r : 0, 0);
  }
  return out;
}

/** GLSL implementation matching `displace`. Requires uniforms uWaveA[n], uWaveB[n], uTime, uSeaScale, uIslands. */
export const WAVE_GLSL = /* glsl */ `
uniform vec4 uWaveA[${BASE.length}];
uniform vec2 uWaveB[${BASE.length}];
uniform float uTime;
uniform float uSeaScale;
uniform vec4 uIslands[${16}];
float calmAt(vec2 p) {
  float m = 1.0;
  for (int i = 0; i < ${16}; i++) {
    vec4 c = uIslands[i];
    if (c.z <= 0.0) continue;
    float d = length(p - c.xy);
    float t = clamp((d - c.z * 0.55) / (c.z * 0.9), 0.0, 1.0);
    m = min(m, 0.25 + 0.75 * t * t * (3.0 - 2.0 * t));
  }
  return m;
}
vec3 gerstner(vec2 p) {
  vec3 o = vec3(0.0);
  for (int i = 0; i < ${BASE.length}; i++) {
    vec4 a = uWaveA[i];
    vec2 b = uWaveB[i];
    float f = a.z * dot(a.xy, p) - a.w * uTime;
    float amp = b.x * uSeaScale;
    float q = b.y / (a.z * b.x * ${BASE.length}.0);
    float c = cos(f);
    o.x += q * amp * a.x * c;
    o.z += q * amp * a.y * c;
    o.y += amp * sin(f);
  }
  return o * calmAt(p);
}
`;
