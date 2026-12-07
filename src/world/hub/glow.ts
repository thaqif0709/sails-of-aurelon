import * as THREE from 'three';

/**
 * Soft light for lamps and lanterns: a glow that always faces the camera and fades from a
 * bright core to nothing, and a pool of light on the ground beneath. Both are additive and
 * share one radial-gradient texture.
 */

let tex: THREE.Texture | null = null;
/** A white disc that falls off smoothly to clear at its rim (like light through haze). */
export function glowTexture(): THREE.Texture {
  if (tex) return tex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  // Roughly exp(-4 r^2): a hot centre, a long soft tail, exactly clear at the edge.
  for (let k = 0; k <= 10; k++) {
    const r = k / 10;
    const a = Math.max(0, Math.exp(-4.2 * r * r) - Math.exp(-4.2) * r);
    grad.addColorStop(r, `rgba(255,255,255,${a.toFixed(3)})`);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** An additive glow material; set .opacity to fade it with the night. */
export function glowMaterial(color: THREE.ColorRepresentation): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
}

/** A camera-facing glow `size` metres across. */
export function glowSprite(mat: THREE.SpriteMaterial, size: number): THREE.Sprite {
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  s.renderOrder = 2;
  return s;
}

const POOL_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
/** A pool of light on the ground, `size` metres across. Its material's opacity is the brightness. */
export function lightPool(color: THREE.ColorRepresentation, size: number): { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } {
  const mat = new THREE.MeshBasicMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(POOL_GEO, mat);
  mesh.scale.set(size, 1, size);
  mesh.renderOrder = 1;
  return { mesh, mat };
}
