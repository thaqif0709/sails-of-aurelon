import * as THREE from 'three';
import { WAVE_GLSL, waveUniforms, islandUniform, sea } from './waves';
import { chunk2, chunk4 } from './islands';
import type { Look } from './daycycle';

/**
 * The sea: one large grid that follows the camera, dense near the centre and
 * sparse at the edges, displaced by Gerstner waves and flat-shaded into facets.
 */
export class Water {
  readonly mesh: THREE.Mesh;
  readonly uniforms;

  constructor() {
    const SEG = 256;
    const R = 2400;
    const g = new THREE.PlaneGeometry(2, 2, SEG, SEG);
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const warp = (u: number) => Math.sign(u) * (Math.abs(u) * 0.07 + Math.pow(Math.abs(u), 3) * 0.93) * R;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, warp(p.getX(i)), 0, warp(p.getZ(i)));
    g.computeBoundingSphere();
    const w = waveUniforms();
    this.uniforms = {
      uTime: { value: 0 },
      uSeaScale: { value: 1 },
      uWaveA: { value: chunk4(w.a) },
      uWaveB: { value: chunk2(w.b) },
      uIslands: { value: chunk4(islandUniform()) },
      uDeep: { value: new THREE.Color() },
      uLit: { value: new THREE.Color() },
      uShallow: { value: new THREE.Color('#3fd6c6') },
      uFoam: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() },
      uZenith: { value: new THREE.Color() },
      uFogColor: { value: new THREE.Color() },
      uFogDensity: { value: 0.002 },
      uSunDir: { value: new THREE.Vector3() },
      uMoonDir: { value: new THREE.Vector3() },
      uSunColor: { value: new THREE.Color() },
      uNight: { value: 0 },
      uDay: { value: 1 },
      uUnderFog: { value: new THREE.Color('#0b4a5a') },
      uUnderDensity: { value: 0.04 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      extensions: { derivatives: true } as never,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  update(look: Look, time: number, sunDir: THREE.Vector3, moonDir: THREE.Vector3, camPos: THREE.Vector3) {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uSeaScale.value = sea.scale;
    u.uDeep.value.copy(look.waterDeep);
    u.uLit.value.copy(look.waterLit);
    u.uFoam.value.copy(look.foam);
    u.uHorizon.value.copy(look.horizon);
    u.uGlow.value.copy(look.glow);
    u.uZenith.value.copy(look.mid);
    u.uFogColor.value.copy(look.fog);
    u.uFogDensity.value = look.fogDensity;
    u.uSunDir.value.copy(sunDir);
    u.uMoonDir.value.copy(moonDir);
    u.uSunColor.value.copy(look.sun);
    u.uNight.value = look.stars;
    u.uDay.value = THREE.MathUtils.clamp(sunDir.y * 4 + 0.3, 0, 1);
    const snap = 4;
    this.mesh.position.set(Math.round(camPos.x / snap) * snap, 0, Math.round(camPos.z / snap) * snap);
  }
}

const WATER_VERT = /* glsl */ `
${WAVE_GLSL}
varying vec3 vWorld;
varying float vHeight;
varying vec2 vBase;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 d = gerstner(wp.xz);
  vBase = wp.xz;
  wp.xyz += d;
  vHeight = d.y;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */ `
uniform vec3 uDeep, uLit, uShallow, uFoam, uHorizon, uGlow, uZenith, uFogColor, uSunColor;
uniform vec3 uSunDir, uMoonDir;
uniform float uFogDensity, uNight, uDay, uTime, uSeaScale, uUnderDensity;
uniform vec3 uUnderFog;
uniform vec4 uIslands[16];
varying vec3 vWorld;
varying float vHeight;
varying vec2 vBase;

float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

void main() {
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (N.y < 0.0) N = -N;
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  if (!gl_FrontFacing) {
    // Seen from below: a bright, rippling ceiling with a window of sky straight up.
    vec3 sdn = normalize(uSunDir);
    float upLook = clamp(-V.y, 0.0, 1.0);
    vec3 skyTint = mix(uZenith, uHorizon, 0.3) * (0.5 + 0.9 * uDay) + uUnderFog * 0.4;
    vec3 ceil = mix(uUnderFog * 1.35, skyTint, smoothstep(0.62, 0.9, upLook));
    float ripple = (N.x * 0.7 + N.z * 0.5) * 0.35;
    ceil *= 1.0 + ripple;
    float sunSpot = pow(max(dot(-V, sdn), 0.0), 40.0) * uDay;
    ceil += uSunColor * sunSpot * 1.4;
    float uf = 1.0 - exp(-uUnderDensity * uUnderDensity * dist * dist);
    gl_FragColor = vec4(mix(ceil, uUnderFog, uf), 1.0);
    return;
  }

  // Calmer, flatter-looking normals far away so the horizon reads as a sheet.
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), smoothstep(120.0, 900.0, dist) * 0.7));

  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 sd = normalize(uSunDir);
  float sunSide = pow(max(dot(normalize(vec3(-V.x, 0.0, -V.z)), normalize(vec3(sd.x, 0.0, sd.z))), 0.0), 2.0);

  // Body colour: deep in troughs, lit toward the crests.
  float crest = smoothstep(-1.2, 1.6, vHeight);
  vec3 col = mix(uDeep, uLit, crest * 0.55 + 0.15);

  // Shallow lagoons around islands.
  float shallow = 0.0;
  for (int i = 0; i < 16; i++) {
    vec4 c = uIslands[i];
    if (c.z <= 0.0) continue;
    float d = length(vBase - c.xy);
    shallow = max(shallow, 1.0 - smoothstep(c.z * 0.9, c.z * 1.45, d));
  }
  col = mix(col, uShallow * (0.25 + 0.75 * uDay) + uLit * 0.15, shallow * 0.6);

  // Sky reflection: each facet mirrors the part of the sky it faces.
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uHorizon, uZenith, clamp(R.y * 2.2, 0.0, 1.0));
  sky = mix(sky, uGlow, sunSide * 0.6 * (1.0 - clamp(R.y * 2.0, 0.0, 1.0)));
  col = mix(col, sky, clamp(fres * 0.7 + 0.06, 0.0, 0.7));

  // Sun path: a broad sheen plus faceted glints.
  float sunUp = smoothstep(-0.05, 0.05, sd.y);
  float sheen = pow(max(dot(R, sd), 0.0), 18.0);
  float glint = step(0.9965, dot(R, sd)) * (0.6 + 0.4 * hash(floor(vWorld.xz * 0.7) + floor(uTime * 6.0)));
  col += uSunColor * (sheen * 0.55 + glint * 1.6) * sunUp;

  // Moon path.
  vec3 md = normalize(uMoonDir);
  float moonUp = smoothstep(-0.05, 0.05, md.y);
  float mglint = step(0.996, dot(R, md)) * (0.5 + 0.5 * hash(floor(vWorld.xz * 0.6) + floor(uTime * 5.0)));
  col += vec3(0.75, 0.82, 1.0) * (pow(max(dot(R, md), 0.0), 24.0) * 0.3 + mglint) * moonUp * uNight;

  // Foam on the steepest crests.
  float steep = 1.0 - N.y;
  float foam = step(1.25 * uSeaScale, vHeight + (hash(floor(vWorld.xz * 0.7)) - 0.5) * 0.35) * step(0.06, steep) * (1.0 - smoothstep(60.0, 260.0, dist));
  col = mix(col, uFoam, foam * 0.75);

  // Night bioluminescence on breaking crests.
  float bio = step(0.985, hash(floor(vWorld.xz * 0.8) + floor(uTime * 2.0))) * smoothstep(0.6, 1.4, vHeight) * uNight;
  col += vec3(0.2, 0.95, 0.9) * bio * 0.8;

  // Fog toward the sky's own horizon colour, so the sea melts into the sky.
  vec3 hdir = normalize(vec3(-V.x, 0.0, -V.z));
  vec3 fogCol = mix(uHorizon, uGlow, pow(max(dot(hdir, sd), 0.0), 3.0) * 0.85);
  fogCol = mix(fogCol, uFogColor, 0.25);
  float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, fogCol, f);

  gl_FragColor = vec4(col, 1.0);
}
`;
