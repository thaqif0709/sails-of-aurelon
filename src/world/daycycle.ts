import * as THREE from 'three';

/**
 * Time of day is a fraction in [0, 1): 0.25 sunrise, 0.5 noon, 0.75 sunset.
 * Colours follow the design doc's day/night table. Each keyframe holds a full
 * look; the current look is a blend of the two keyframes around the time.
 */

export interface Look {
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  glow: THREE.Color; // band right at the horizon near the sun
  fog: THREE.Color;
  fogDensity: number;
  sun: THREE.Color; // light colour
  sunIntensity: number;
  ambientSky: THREE.Color;
  ambientGround: THREE.Color;
  ambientIntensity: number;
  waterDeep: THREE.Color;
  waterLit: THREE.Color;
  foam: THREE.Color;
  cloudLit: THREE.Color;
  cloudShade: THREE.Color;
  stars: number;
  sailTint: THREE.Color;
  lanterns: number; // 0..1 how lit lanterns are
  bloom: number;
}

interface Key {
  at: number;
  name: string;
  zenith: string; mid: string; horizon: string; glow: string;
  fog: string; fogDensity: number;
  sun: string; sunIntensity: number;
  ambientSky: string; ambientGround: string; ambientIntensity: number;
  waterDeep: string; waterLit: string; foam: string;
  cloudLit: string; cloudShade: string;
  stars: number; sailTint: string; lanterns: number; bloom: number;
}

const KEYS: Key[] = [
  { at: 0.0, name: 'Deep night', zenith: '#02040F', mid: '#060a22', horizon: '#0A1030', glow: '#0A1030', fog: '#0A1230', fogDensity: 0.0042, sun: '#8fa6e0', sunIntensity: 0.32, ambientSky: '#26346a', ambientGround: '#05070f', ambientIntensity: 0.5, waterDeep: '#02050f', waterLit: '#1b2d5c', foam: '#6f86b8', cloudLit: '#1d2950', cloudShade: '#070b1d', stars: 1, sailTint: '#7d8ab8', lanterns: 1, bloom: 1 },
  { at: 0.12, name: 'Night', zenith: '#060A1F', mid: '#0F1D45', horizon: '#1F3566', glow: '#1F3566', fog: '#152447', fogDensity: 0.0036, sun: '#a9bdf0', sunIntensity: 0.4, ambientSky: '#2c4080', ambientGround: '#070a16', ambientIntensity: 0.55, waterDeep: '#040a1e', waterLit: '#284a86', foam: '#8ea6d6', cloudLit: '#2a3d72', cloudShade: '#0a1230', stars: 0.9, sailTint: '#8b9ccc', lanterns: 1, bloom: 1 },
  { at: 0.205, name: 'Blue hour', zenith: '#141B3C', mid: '#3A4E8C', horizon: '#8FA3C8', glow: '#a8b4d6', fog: '#5A6C9E', fogDensity: 0.0034, sun: '#9fb0dc', sunIntensity: 0.45, ambientSky: '#5a6ca8', ambientGround: '#141a30', ambientIntensity: 0.6, waterDeep: '#141f44', waterLit: '#5a6c9e', foam: '#b9c6e6', cloudLit: '#8a96c4', cloudShade: '#2a3466', stars: 0.35, sailTint: '#aab4d8', lanterns: 0.8, bloom: 0.7 },
  { at: 0.25, name: 'Sunrise', zenith: '#2B3A78', mid: '#C8587A', horizon: '#FF9A4D', glow: '#FFE3A1', fog: '#F2A27A', fogDensity: 0.0026, sun: '#ffb27a', sunIntensity: 1.25, ambientSky: '#c87a8e', ambientGround: '#3a2440', ambientIntensity: 0.7, waterDeep: '#3a2a5e', waterLit: '#e9876c', foam: '#ffd9b8', cloudLit: '#ffb27a', cloudShade: '#7a3e6e', stars: 0, sailTint: '#ffc4a0', lanterns: 0.35, bloom: 0.9 },
  { at: 0.285, name: 'Sunrise', zenith: '#34509a', mid: '#d6707a', horizon: '#FFAB5e', glow: '#FFEAB0', fog: '#f4b48a', fogDensity: 0.0022, sun: '#ffc28a', sunIntensity: 1.4, ambientSky: '#d6909a', ambientGround: '#4a3040', ambientIntensity: 0.75, waterDeep: '#33406e', waterLit: '#efa078', foam: '#ffe4c4', cloudLit: '#ffc48e', cloudShade: '#8a5078', stars: 0, sailTint: '#ffd2b0', lanterns: 0.1, bloom: 0.8 },
  { at: 0.34, name: 'Golden morning', zenith: '#4FA3D9', mid: '#A9DCE8', horizon: '#FFF1C9', glow: '#FFF1C9', fog: '#DCEBE4', fogDensity: 0.0016, sun: '#fff0cc', sunIntensity: 1.7, ambientSky: '#a9dce8', ambientGround: '#5a5a48', ambientIntensity: 0.8, waterDeep: '#1e6f8e', waterLit: '#4fc4c4', foam: '#ffffff', cloudLit: '#fff8e6', cloudShade: '#a8bccc', stars: 0, sailTint: '#fff6e8', lanterns: 0, bloom: 0.4 },
  { at: 0.5, name: 'Noon', zenith: '#1E7FD6', mid: '#6CC4F2', horizon: '#D4F3FA', glow: '#eafbff', fog: '#BFE6F5', fogDensity: 0.0013, sun: '#ffffff', sunIntensity: 1.9, ambientSky: '#9ed8f2', ambientGround: '#5c6458', ambientIntensity: 0.85, waterDeep: '#0b6c8c', waterLit: '#2fc6c0', foam: '#ffffff', cloudLit: '#ffffff', cloudShade: '#b4c8dc', stars: 0, sailTint: '#ffffff', lanterns: 0, bloom: 0.3 },
  { at: 0.66, name: 'Golden hour', zenith: '#3B78C2', mid: '#F2B36B', horizon: '#FFD98A', glow: '#FFE7a8', fog: '#F0C48C', fogDensity: 0.0017, sun: '#ffcf86', sunIntensity: 1.6, ambientSky: '#e0b88a', ambientGround: '#4a4030', ambientIntensity: 0.78, waterDeep: '#1f5a5e', waterLit: '#d9a860', foam: '#fff0d0', cloudLit: '#ffd28a', cloudShade: '#9a7a8a', stars: 0, sailTint: '#ffe2b0', lanterns: 0.1, bloom: 0.6 },
  { at: 0.72, name: 'Sunset', zenith: '#2A1E5C', mid: '#8E2F6E', horizon: '#F2553D', glow: '#FFC24A', fog: '#D9664F', fogDensity: 0.0024, sun: '#ff8a4a', sunIntensity: 1.3, ambientSky: '#b45a78', ambientGround: '#2e1a36', ambientIntensity: 0.68, waterDeep: '#2c1c50', waterLit: '#f26a3e', foam: '#ffc49a', cloudLit: '#ff8a5a', cloudShade: '#5a2460', stars: 0, sailTint: '#ff9a70', lanterns: 0.5, bloom: 1 },
  { at: 0.755, name: 'Sunset', zenith: '#22184e', mid: '#7a2a68', horizon: '#e04a44', glow: '#ffa040', fog: '#b85a58', fogDensity: 0.0027, sun: '#ff6a40', sunIntensity: 1.0, ambientSky: '#9a4a74', ambientGround: '#24142e', ambientIntensity: 0.62, waterDeep: '#24184a', waterLit: '#d85040', foam: '#ffa888', cloudLit: '#ff6e60', cloudShade: '#4a1e58', stars: 0.05, sailTint: '#ff8064', lanterns: 0.8, bloom: 1 },
  { at: 0.8, name: 'Dusk', zenith: '#12163A', mid: '#4B2E6B', horizon: '#C9627A', glow: '#d8788a', fog: '#5B3F74', fogDensity: 0.003, sun: '#c07a9a', sunIntensity: 0.55, ambientSky: '#6a4a8a', ambientGround: '#160f26', ambientIntensity: 0.58, waterDeep: '#140f30', waterLit: '#7a4a80', foam: '#d88ab0', cloudLit: '#c86a8a', cloudShade: '#2a1a48', stars: 0.3, sailTint: '#c890b0', lanterns: 1, bloom: 1 },
  { at: 0.87, name: 'Night', zenith: '#060A1F', mid: '#0F1D45', horizon: '#1F3566', glow: '#1F3566', fog: '#152447', fogDensity: 0.0036, sun: '#a9bdf0', sunIntensity: 0.4, ambientSky: '#2c4080', ambientGround: '#070a16', ambientIntensity: 0.55, waterDeep: '#040a1e', waterLit: '#284a86', foam: '#8ea6d6', cloudLit: '#2a3d72', cloudShade: '#0a1230', stars: 0.9, sailTint: '#8b9ccc', lanterns: 1, bloom: 1 },
  { at: 1.0, name: 'Deep night', zenith: '#02040F', mid: '#060a22', horizon: '#0A1030', glow: '#0A1030', fog: '#0A1230', fogDensity: 0.0042, sun: '#8fa6e0', sunIntensity: 0.32, ambientSky: '#26346a', ambientGround: '#05070f', ambientIntensity: 0.5, waterDeep: '#02050f', waterLit: '#1b2d5c', foam: '#6f86b8', cloudLit: '#1d2950', cloudShade: '#070b1d', stars: 1, sailTint: '#7d8ab8', lanterns: 1, bloom: 1 },
];

const COLOR_FIELDS = ['zenith', 'mid', 'horizon', 'glow', 'fog', 'sun', 'ambientSky', 'ambientGround', 'waterDeep', 'waterLit', 'foam', 'cloudLit', 'cloudShade', 'sailTint'] as const;
const NUM_FIELDS = ['fogDensity', 'sunIntensity', 'ambientIntensity', 'stars', 'lanterns', 'bloom'] as const;

const parsed = KEYS.map((k) => {
  const out: Record<string, unknown> = { at: k.at, name: k.name };
  for (const f of COLOR_FIELDS) out[f] = new THREE.Color(k[f]);
  for (const f of NUM_FIELDS) out[f] = k[f];
  return out as unknown as Look & { at: number; name: string };
});

function makeLook(): Look {
  const l: Record<string, unknown> = {};
  for (const f of COLOR_FIELDS) l[f] = new THREE.Color();
  for (const f of NUM_FIELDS) l[f] = 0;
  return l as unknown as Look;
}

export const look: Look = makeLook();
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Blend the keyframes around `t` into the shared `look`. Returns the phase name. */
export function sampleLook(t: number, weather: { storm: number; fog: number } = { storm: 0, fog: 0 }): string {
  t = ((t % 1) + 1) % 1;
  let i = 0;
  while (i < parsed.length - 2 && parsed[i + 1].at <= t) i++;
  const a = parsed[i];
  const b = parsed[i + 1];
  const f = smooth((t - a.at) / (b.at - a.at));
  for (const c of COLOR_FIELDS) (look[c] as THREE.Color).copy(a[c] as THREE.Color).lerp(b[c] as THREE.Color, f);
  for (const n of NUM_FIELDS) (look as unknown as Record<string, number>)[n] = (a[n] as number) * (1 - f) + (b[n] as number) * f;

  if (weather.fog > 0) {
    look.fogDensity += weather.fog * 0.016;
    const grey = look.fog.clone().lerp(new THREE.Color('#9aa4b4').multiplyScalar(0.4 + 0.6 * look.ambientIntensity), 0.5);
    look.horizon.lerp(look.fog, weather.fog * 0.8);
    look.mid.lerp(grey, weather.fog * 0.5);
    look.fog.lerp(grey, weather.fog * 0.3);
  }
  if (weather.storm > 0) {
    const s = weather.storm;
    const storm = new THREE.Color('#2a3438');
    for (const c of ['zenith', 'mid', 'horizon', 'glow', 'fog', 'cloudLit', 'cloudShade'] as const) look[c].lerp(storm.clone().multiplyScalar(0.5 + 0.8 * look.ambientIntensity), s * 0.75);
    look.waterDeep.lerp(new THREE.Color('#0c1c1a'), s * 0.7);
    look.waterLit.lerp(new THREE.Color('#2a4a44'), s * 0.7);
    look.sunIntensity *= 1 - 0.6 * s;
    look.fogDensity += s * 0.006;
  }
  return f < 0.5 ? a.name : b.name;
}

/** Sun direction for time t. The sun lingers near the horizon so sunrise and sunset last. */
export function sunDirection(t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const s = Math.sin(2 * Math.PI * (t - 0.25));
  const elev = Math.sign(s) * Math.pow(Math.abs(s), 1.6) * THREE.MathUtils.degToRad(68);
  // Sun rises in the east (+x), sets in the west (-x), arcs through the south (-z).
  const az = Math.PI * (t - 0.25) * 2;
  const cosE = Math.cos(elev);
  out.set(Math.cos(az) * cosE, Math.sin(elev), -Math.sin(az) * cosE * 0.55 - 0.25 * cosE);
  return out.normalize();
}

export function moonDirection(t: number, out = new THREE.Vector3()): THREE.Vector3 {
  sunDirection(t + 0.5, out);
  out.z += 0.25;
  return out.normalize();
}
