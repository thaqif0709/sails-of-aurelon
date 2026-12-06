import * as THREE from 'three';

/**
 * The pixel filter. The scene renders into a low-resolution target, then one post
 * pass adds god rays from the sun, a soft glow on bright pixels, colour grading,
 * and banded colour with a fixed 4x4 Bayer dither. The canvas itself stays at the
 * low resolution and the browser upscales it with nearest-neighbour (CSS).
 */
export class PixelPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly target: THREE.WebGLRenderTarget;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly uniforms = {
    tScene: { value: null as THREE.Texture | null },
    uRes: { value: new THREE.Vector2(480, 270) },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVisible: { value: 0 },
    uSunColor: { value: new THREE.Color('#ffd9a0') },
    uRays: { value: 0.5 },
    uBloom: { value: 0.5 },
    uLevels: { value: 28 },
    uDither: { value: 1 },
    uVignette: { value: 0.25 },
    uLift: { value: new THREE.Color(0, 0, 0) },
    uFlash: { value: 0 },
    uUnderwater: { value: 0 },
    uTime: { value: 0 },
  };
  height = 270;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.target = new THREE.WebGLRenderTarget(480, 270, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      colorSpace: THREE.LinearSRGBColorSpace,
    });
    this.uniforms.tScene.value = this.target.texture;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: POST_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  }

  /** Fit the internal resolution to the window: fixed height, width from the aspect. */
  resize(height = this.height) {
    this.height = height;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const h = height;
    const w = Math.max(160, Math.round(h * aspect));
    this.renderer.setSize(w, h, false);
    this.target.setSize(w, h);
    this.uniforms.uRes.value.set(w, h);
    return { w, h, aspect };
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}

const POST_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 uRes;
uniform vec2 uSunPos;
uniform float uSunVisible;
uniform vec3 uSunColor;
uniform float uRays;
uniform float uBloom;
uniform float uLevels;
uniform float uDither;
uniform float uVignette;
uniform vec3 uLift;
uniform float uFlash;
uniform float uUnderwater;
uniform float uTime;
varying vec2 vUv;

float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  float i = q.x + q.y * 4.0;
  // 4x4 Bayer matrix, row major.
  float m[16];
  m[0]=0.0; m[1]=8.0; m[2]=2.0; m[3]=10.0;
  m[4]=12.0; m[5]=4.0; m[6]=14.0; m[7]=6.0;
  m[8]=3.0; m[9]=11.0; m[10]=1.0; m[11]=9.0;
  m[12]=15.0; m[13]=7.0; m[14]=13.0; m[15]=5.0;
  for (int k = 0; k < 16; k++) if (float(k) == i) return (m[k] + 0.5) / 16.0;
  return 0.5;
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 linearToSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vUv;
  if (uUnderwater > 0.0) {
    uv.x += sin(uv.y * 40.0 + uTime * 2.0) * 0.002 * uUnderwater;
  }
  vec3 col = texture2D(tScene, uv).rgb;

  // Glow: a small blur of bright pixels.
  if (uBloom > 0.0) {
    vec3 glow = vec3(0.0);
    vec2 px = 1.0 / uRes;
    for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
      vec3 s = texture2D(tScene, uv + vec2(float(x), float(y)) * px * 1.5).rgb;
      glow += max(s - 0.85, 0.0);
    }
    col += glow / 25.0 * uBloom * 2.2;
  }

  // God rays: march toward the sun, gathering bright sky.
  if (uSunVisible > 0.0 && uRays > 0.0) {
    vec2 dir = (uSunPos - uv);
    float rays = 0.0;
    float decay = 1.0;
    vec2 st = dir / 28.0;
    vec2 p = uv;
    for (int i = 0; i < 28; i++) {
      p += st;
      vec3 s = texture2D(tScene, p).rgb;
      rays += smoothstep(0.62, 1.15, luma(s)) * decay;
      decay *= 0.94;
    }
    float fall = 1.0 - smoothstep(0.0, 0.9, length(dir * vec2(uRes.x / uRes.y, 1.0)));
    col += uSunColor * rays / 28.0 * uRays * uSunVisible * (0.45 + fall);
  }

  // Grade: lift shadows toward the scene's tint, gentle contrast.
  col = max(col, 0.0);
  col = col + uLift * (1.0 - clamp(luma(col) * 2.0, 0.0, 1.0)) * 0.25;
  // Soft shoulder so very bright light (the sun) rolls off instead of clipping.
  col = col / (1.0 + max(col - 0.8, 0.0) * 0.6);
  vec3 cc = clamp(col, 0.0, 1.0);
  col = mix(col, cc * cc * (3.0 - 2.0 * cc), 0.18);

  // Vignette.
  vec2 c = vUv - 0.5;
  col *= 1.0 - uVignette * dot(c, c) * 1.6;

  col += uFlash;

  // Into sRGB, then band and dither.
  vec3 s = linearToSrgb(col);
  float d = (bayer4(gl_FragCoord.xy) - 0.5) * uDither;
  s = floor(s * uLevels + 0.5 + d) / uLevels;
  gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
}
`;
