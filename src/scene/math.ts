import type { BiomeId } from '../types';

/** Shared physical dimensions (in meters-ish scene units) so vessel, terrain, flora, and weather lock cleanly together. */
export const TERRARIUM = {
  tableY: 0,
  plinthBottomY: 0,
  plinthTopY: 0.34,
  soilBottomY: 0.32,
  soilRadius: 2.39,
  glassRadius: 2.46,
  glassWallBaseY: 0.31,
  shoulderStartY: 2.72,
  domeApexY: 4.58,
  oculusRadius: 0.48,
  waterLevel: 0.87,
  pondCenterX: 0.84,
  pondCenterZ: 0.64,
  pondRadiusX: 0.92,
  pondRadiusZ: 0.72,
  moundCenterX: -0.62,
  moundCenterZ: -0.44,
  lanternX: 0.24,
  lanternZ: 1.18,
  bonsaiX: -0.56,
  bonsaiZ: -0.34,
} as const;

export function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(ix: number, iz: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x: number, z: number, seed: number, octaves = 3): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise2D(x * freq, z * freq, seed + i * 97) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.08;
  }
  return value / norm;
}

/** Exact inner glass bell contour radius at height y (mirrors vessel LatheGeometry). */
export function domeRadiusAtY(y: number): number {
  const { glassRadius, shoulderStartY, domeApexY, oculusRadius } = TERRARIUM;
  if (y <= shoulderStartY) {
    // Very slight graceful outward belly along the vertical wall
    const t = clamp((y - TERRARIUM.glassWallBaseY) / (shoulderStartY - TERRARIUM.glassWallBaseY), 0, 1);
    return glassRadius + Math.sin(t * Math.PI) * 0.04;
  }
  if (y >= domeApexY) {
    return oculusRadius;
  }
  const u = clamp((y - shoulderStartY) / (domeApexY - shoulderStartY), 0, 1);
  // Smooth arch blending tangentially from the cylinder shoulder into the crown oculus
  const angle = u * (Math.PI * 0.5);
  const profile = Math.pow(Math.cos(angle), 0.78);
  return oculusRadius + (glassRadius - oculusRadius) * profile;
}

/** Normalized pond distance (< 1 means inside pond basin). */
export function pondNormalizedDist(x: number, z: number): number {
  const dx = x - TERRARIUM.pondCenterX;
  const dz = z - TERRARIUM.pondCenterZ;
  // Subtle organic kidney angle rotation
  const cosA = 0.88;
  const sinA = 0.47;
  const rx = (dx * cosA - dz * sinA) / TERRARIUM.pondRadiusX;
  const rz = (dx * sinA + dz * cosA) / TERRARIUM.pondRadiusZ;
  const wobble = Math.sin(Math.atan2(rz, rx) * 2.0 + 0.9) * 0.08 + Math.cos(Math.atan2(rz, rx) * 3.0) * 0.05;
  return Math.hypot(rx, rz) + wobble;
}

/** Shared deterministic micro-terrain heightfield so every prop, root, rock, and raindrop anchors flush. */
export function groundHeightAt(x: number, z: number, biome: BiomeId, seed: number): number {
  const r = Math.hypot(x, z);
  const edgeT = smoothstep(TERRARIUM.soilRadius * 0.65, TERRARIUM.soilRadius, r);

  // Primary off-center moss ridge anchoring the hero bonsai
  const mdx = x - TERRARIUM.moundCenterX;
  const mdz = z - TERRARIUM.moundCenterZ;
  const moundDistSq = mdx * mdx + mdz * mdz;
  const moundScale = biome === 'alpine-crag' ? 0.56 : 0.48;
  const mainMound = Math.exp(-moundDistSq / 2.25) * moundScale;

  // Secondary gentle back-right rocky shoulder
  const sdx = x - 0.82;
  const sdz = z + 0.98;
  const shoulderHeight = biome === 'alpine-crag' ? 0.34 : 0.24;
  const shoulder = Math.exp(-(sdx * sdx + sdz * sdz) / 1.45) * shoulderHeight;

  // Subtle front-left grassy rise
  const fdx = x + 1.12;
  const fdz = z - 0.95;
  const frontKnoll = Math.exp(-(fdx * fdx + fdz * fdz) / 1.5) * 0.14;

  // Organic micro-relief noise
  const reliefAmp = biome === 'alpine-crag' ? 0.14 : 0.095;
  const relief = fbm2D(x * 0.85, z * 0.85, seed + 17, 3) * reliefAmp * (1 - edgeT * 0.35);

  let y = 0.94 + mainMound + shoulder + frontKnoll + relief;

  // Slightly bevel down at glass contact edge so strata cross-section stays rich and expressive
  y -= edgeT * 0.06;

  // Gentle flattened shelf for the miniature granite garden lantern
  const ldx = x - TERRARIUM.lanternX;
  const ldz = z - TERRARIUM.lanternZ;
  const lanternShelf = 1 - smoothstep(0.16, 0.44, Math.hypot(ldx, ldz));
  y = y * (1 - lanternShelf * 0.65) + 0.99 * (lanternShelf * 0.65);

  // Carved shallow woodland pond depression on front-right quadrant
  const pDist = pondNormalizedDist(x, z);
  const pondCarve = 1 - smoothstep(0.28, 1.18, pDist);
  y -= pondCarve * 0.34;

  // Guarantee minimum strata depth above bottom glass plate
  return Math.max(TERRARIUM.soilBottomY + 0.31, y);
}

/** Surface normal estimate via central differences for nesting moss, rocks, and succulents onto slopes. */
export function groundNormalAt(
  x: number,
  z: number,
  biome: BiomeId,
  seed: number
): [number, number, number] {
  const eps = 0.06;
  const hL = groundHeightAt(x - eps, z, biome, seed);
  const hR = groundHeightAt(x + eps, z, biome, seed);
  const hD = groundHeightAt(x, z - eps, biome, seed);
  const hU = groundHeightAt(x, z + eps, biome, seed);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export interface PlacementCircle {
  x: number;
  z: number;
  r: number;
}

export function overlapsAny(x: number, z: number, r: number, items: PlacementCircle[]): boolean {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const minD = r + it.r;
    const dx = x - it.x;
    const dz = z - it.z;
    if (dx * dx + dz * dz < minD * minD) return true;
  }
  return false;
}
