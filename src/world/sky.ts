import * as THREE from 'three';
import type { Look } from './daycycle';

/**
 * The sky dome: a four-stop gradient, a banded oversized sun, a moon, stars,
 * clouds lit from below, and on some nights an aurora. Everything is drawn in one
 * shader so the pixel filter can band it.
 */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uZenith: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uFog: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uSunColor: { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uStars: { value: 0 },
    uAurora: { value: 0 },
    uCloudCover: { value: 0.45 },
    uHaze: { value: 0 },
    uTime: { value: 0 },
  };

  constructor() {
    const geo = new THREE.SphereGeometry(4000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  update(look: Look, sunDir: THREE.Vector3, moonDir: THREE.Vector3, time: number, cameraPos: THREE.Vector3, opts: { aurora: number; clouds: number; haze: number }) {
    const u = this.uniforms;
    u.uZenith.value.copy(look.zenith);
    u.uMid.value.copy(look.mid);
    u.uHorizon.value.copy(look.horizon);
    u.uGlow.value.copy(look.glow);
    u.uFog.value.copy(look.fog);
    u.uSunDir.value.copy(sunDir);
    u.uMoonDir.value.copy(moonDir);
    u.uSunColor.value.copy(look.sun);
    u.uCloudLit.value.copy(look.cloudLit);
    u.uCloudShade.value.copy(look.cloudShade);
    u.uStars.value = look.stars;
    u.uAurora.value = opts.aurora * look.stars;
    u.uCloudCover.value = opts.clouds;
    u.uHaze.value = opts.haze;
    u.uTime.value = time;
    this.mesh.position.copy(cameraPos);
  }
}

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith, uMid, uHorizon, uGlow, uFog, uSunColor, uCloudLit, uCloudShade;
uniform vec3 uSunDir, uMoonDir;
uniform float uStars, uAurora, uCloudCover, uHaze, uTime;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  float sunDot = dot(d, normalize(uSunDir));

  // Gradient: horizon -> mid -> zenith, with a warm glow band toward the sun.
  float hy = max(y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, hy));
  col = mix(col, uZenith, smoothstep(0.18, 0.75, hy));
  float sunSide = pow(max(sunDot, 0.0), 3.0);
  float nearHorizon = 1.0 - smoothstep(0.0, 0.25, abs(y));
  col = mix(col, uGlow, sunSide * nearHorizon * 0.85);
  // Below the horizon: fog colour (hidden by the sea, seen through gaps).
  col = mix(col, uFog, smoothstep(0.02, -0.08, y));

  // Stars and a faint star-river.
  if (uStars > 0.0 && y > 0.0) {
    vec2 sp = d.xz / (y + 0.35) * 220.0;
    float h = hash(floor(sp));
    float star = step(0.9955, h) * (0.6 + 0.4 * sin(uTime * 2.0 + h * 80.0));
    float river = smoothstep(0.55, 0.85, fbm(vec2(d.x * 3.0 + d.z * 2.0, d.z * 6.0 - d.x)) ) * smoothstep(0.1, 0.6, 1.0 - abs(d.x * 0.7 - d.z * 0.5));
    col += vec3(star) * uStars * smoothstep(0.0, 0.2, y);
    col += vec3(0.35, 0.4, 0.7) * river * 0.18 * uStars * smoothstep(0.05, 0.5, y);
  }

  // Aurora ribbons.
  if (uAurora > 0.0 && y > 0.0) {
    vec2 ap = d.xz / (y + 0.25);
    float band = sin(ap.x * 2.2 + fbm(ap * 1.3 + uTime * 0.03) * 6.0 + uTime * 0.05);
    float a = smoothstep(0.75, 1.0, band) * smoothstep(0.08, 0.35, y) * (1.0 - smoothstep(0.55, 0.9, y));
    vec3 ac = mix(vec3(0.2, 1.0, 0.55), vec3(0.6, 0.35, 1.0), smoothstep(0.15, 0.6, y));
    col += ac * a * uAurora * 0.55;
  }

  // Sun: an oversized disk in three bands, with a soft halo.
  vec3 sd = normalize(uSunDir);
  float sunUp = smoothstep(-0.12, 0.02, sd.y);
  float ang = acos(clamp(sunDot, -1.0, 1.0));
  float r = 0.034;
  vec3 core = mix(uSunColor, vec3(1.0, 0.98, 0.9), 0.65);
  float disk = 0.0;
  vec3 sunCol = vec3(0.0);
  if (ang < r) { sunCol = core * 2.2; disk = 1.0; }
  else if (ang < r * 1.25) { sunCol = mix(core, uSunColor, 0.5) * 1.6; disk = 1.0; }
  else if (ang < r * 1.55) { sunCol = uSunColor * 1.15; disk = 0.8; }
  float halo = exp(-ang * 9.0) * 0.55 + exp(-ang * 2.5) * 0.18;
  col += uSunColor * halo * sunUp;

  // Moon.
  vec3 md = normalize(uMoonDir);
  float moonDot = dot(d, md);
  float mang = acos(clamp(moonDot, -1.0, 1.0));
  float moonUp = smoothstep(-0.05, 0.05, md.y);
  float moon = step(mang, 0.026);
  float crater = noise(d.xy * 400.0) * 0.18;
  col = mix(col, vec3(0.87, 0.91, 1.0) * (1.5 - crater), moon * moonUp);
  col += vec3(0.5, 0.6, 0.9) * exp(-mang * 14.0) * 0.18 * moonUp * uStars;

  // Clouds on a flat layer, lit from below near the sun.
  if (y > 0.0) {
    vec2 cp = d.xz / (y + 0.06) * 1.2 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(cp * 1.4);
    float cover = smoothstep(1.0 - uCloudCover, 1.08 - uCloudCover * 0.6, n);
    float thick = smoothstep(0.0, 0.25, n - (1.0 - uCloudCover));
    float lit = clamp(0.35 + sunSide * 0.9 + (1.0 - thick) * 0.4, 0.0, 1.0);
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    cc += uSunColor * pow(max(sunDot, 0.0), 14.0) * 0.6 * (1.0 - thick);
    float fade = smoothstep(0.0, 0.08, y);
    col = mix(col, cc, cover * fade * 0.95);
    disk *= 1.0 - cover * 0.9 * fade;
  }

  // Sun drawn over thin cloud; its lower edge dissolves into the horizon haze.
  float hazeCut = smoothstep(-0.02, 0.05, y + (hash(gl_FragCoord.xy) - 0.5) * 0.03);
  col = mix(col, sunCol, disk * sunUp * hazeCut);

  // Haze toward the horizon (fog weather).
  col = mix(col, uFog, uHaze * (1.0 - smoothstep(0.0, 0.5, abs(y))));

  gl_FragColor = vec4(col, 1.0);
}
`;
