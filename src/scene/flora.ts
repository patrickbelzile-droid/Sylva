import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BiomeId } from '../types';
import {
  clamp,
  createRng,
  domeRadiusAtY,
  groundHeightAt,
  groundNormalAt,
  overlapsAny,
  pondNormalizedDist,
  TERRARIUM,
  type PlacementCircle,
} from './math';
import type { ProceduralTextureSet } from './textures';

export interface FloraRig {
  root: THREE.Group;
  mushroomGlowPos: THREE.Vector3;
  mushroomGlowColor: THREE.Color;
  wettableMaterials: { mat: THREE.MeshStandardMaterial; baseRoughness: number }[];
  update: (time: number, windStrength: number, rainStrength: number, nightFactor: number) => void;
  dispose: () => void;
}

interface BiomeFloraPalette {
  bark: number;
  leafDark: THREE.Color;
  leafMid: THREE.Color;
  leafBright: THREE.Color;
  leafTip: THREE.Color;
  fernBase: number;
  grassBase: THREE.Color;
  grassTip: THREE.Color;
  succBase: THREE.Color;
  succTip: THREE.Color;
  mushroomCap: number;
  mushroomEmissive: THREE.Color;
  flowerPetal: number;
  fallenLeafColors?: number[];
}

const FLORA_PALETTES: Record<BiomeId, BiomeFloraPalette> = {
  'cloud-forest': {
    bark: 0x5c4636,
    leafDark: new THREE.Color('#214521'),
    leafMid: new THREE.Color('#3a6d2e'),
    leafBright: new THREE.Color('#649c3d'),
    leafTip: new THREE.Color('#8ec252'),
    fernBase: 0x4b8536,
    grassBase: new THREE.Color('#3a6129'),
    grassTip: new THREE.Color('#86b84b'),
    succBase: new THREE.Color('#5a8f7b'),
    succTip: new THREE.Color('#a8cfb0'),
    mushroomCap: 0xd9cdb2,
    mushroomEmissive: new THREE.Color('#6cf2be'),
    flowerPetal: 0xf7efe4,
  },
  'autumn-maple': {
    bark: 0x55473e,
    leafDark: new THREE.Color('#5e1915'),
    leafMid: new THREE.Color('#a6281c'),
    leafBright: new THREE.Color('#d44d22'),
    leafTip: new THREE.Color('#ec9432'),
    fernBase: 0x6c7c32,
    grassBase: new THREE.Color('#5c5c29'),
    grassTip: new THREE.Color('#b89b48'),
    succBase: new THREE.Color('#6b8267'),
    succTip: new THREE.Color('#c77562'),
    mushroomCap: 0xc24938,
    mushroomEmissive: new THREE.Color('#ffbe6b'),
    flowerPetal: 0xf7dfc0,
    fallenLeafColors: [0xa6281c, 0xd44d22, 0xe88f2e, 0x7c2017],
  },
  'alpine-crag': {
    bark: 0x8c8377,
    leafDark: new THREE.Color('#2c4743'),
    leafMid: new THREE.Color('#476e64'),
    leafBright: new THREE.Color('#6c9686'),
    leafTip: new THREE.Color('#9abdae'),
    fernBase: 0x547864,
    grassBase: new THREE.Color('#4f6353'),
    grassTip: new THREE.Color('#9db093'),
    succBase: new THREE.Color('#5e8f88'),
    succTip: new THREE.Color('#cf8290'),
    mushroomCap: 0xc8d2d1,
    mushroomEmissive: new THREE.Color('#7ee8f7'),
    flowerPetal: 0xe9d4f2,
  },
};

interface SwayUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uDroop: { value: number };
}

function attachSwayShader(
  mat: THREE.MeshStandardMaterial,
  shared: SwayUniforms,
  amp: number,
  droopAmp: number,
  key: string
): void {
  mat.customProgramCacheKey = () => `sylva-sway-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.uTime;
    shader.uniforms.uWind = shared.uWind;
    shader.uniforms.uDroop = shared.uDroop;

    shader.vertexShader =
      `uniform float uTime;\nuniform float uWind;\nuniform float uDroop;\n` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      #include <begin_vertex>
      float swayWeight = uv.y * uv.y;
      #ifdef USE_INSTANCING
        vec3 instSeed = instanceMatrix[3].xyz;
      #else
        vec3 instSeed = vec3(modelMatrix[3].x, modelMatrix[3].y, modelMatrix[3].z);
      #endif
      float phase = uTime * (1.45 + uWind * 1.15) + instSeed.x * 2.9 + instSeed.z * 3.4 + instSeed.y * 1.3;
      float bend = (sin(phase) * 0.7 + sin(phase * 2.13 + 1.1) * 0.3) * ${amp.toFixed(4)} * (0.28 + uWind * 0.92);
      transformed.x += bend * swayWeight;
      transformed.z += bend * 0.58 * swayWeight;
      transformed.y -= uDroop * ${droopAmp.toFixed(4)} * swayWeight;
      `
    );
  };
}

/** Smooth custom tapered tube geometry swept along a 3D spline with parallel-transport frames. */
function buildTaperedBranchGeo(
  curve: THREE.CatmullRomCurve3,
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  flareBase = 0
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const ringStride = radialSegs + 1;
  const positions = new Float32Array((tubularSegs + 1) * ringStride * 3);
  const uvs = new Float32Array((tubularSegs + 1) * ringStride * 2);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const nVec = new THREE.Vector3();
  const bVec = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    nVec.copy(frames.normals[i]);
    bVec.copy(frames.binormals[i]);

    const flare = flareBase > 0 ? Math.pow(1 - t, 4.2) * flareBase : 0;
    const radius = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.85)) + flare;

    for (let j = 0; j <= radialSegs; j++) {
      const v = j / radialSegs;
      const theta = v * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      // Slight organic fluting near flared root collar
      const flute = flareBase > 0 ? 1 + Math.sin(theta * 5) * Math.pow(1 - t, 3) * 0.14 : 1;
      const rr = radius * flute;

      const idx = i * ringStride + j;
      positions[idx * 3] = pt.x + (cosT * nVec.x + sinT * bVec.x) * rr;
      positions[idx * 3 + 1] = pt.y + (cosT * nVec.y + sinT * bVec.y) * rr;
      positions[idx * 3 + 2] = pt.z + (cosT * nVec.z + sinT * bVec.z) * rr;
      uvs[idx * 2] = v;
      uvs[idx * 2 + 1] = t * 2.2;
    }
  }

  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * ringStride + j;
      const b = (i + 1) * ringStride + j;
      const c = (i + 1) * ringStride + j + 1;
      const d = i * ringStride + j + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted folded ovate leaf cluster quad-pair for lush lacy bonsai foliage pads. */
function buildBonsaiLeafGeo(isMaple: boolean): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  if (isMaple) {
    // Graceful stylized 3-lobed palmate maple sprig blade
    const positions = new Float32Array([
      0.0, 0.0, 0.0,       // 0 base stem
      -0.068, 0.012, 0.04, // 1 left lobe tip
      -0.026, 0.014, 0.048,// 2 left notch
      0.0, 0.018, 0.118,   // 3 central apex tip
      0.026, 0.014, 0.048, // 4 right notch
      0.068, 0.012, 0.04,  // 5 right lobe tip
      0.0, 0.008, 0.042,   // 6 center midrib
    ]);
    const uvs = new Float32Array([
      0.5, 0.0,
      0.0, 0.55,
      0.32, 0.52,
      0.5, 1.0,
      0.68, 0.52,
      1.0, 0.55,
      0.5, 0.42,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex([
      0, 1, 6,
      1, 2, 6,
      2, 3, 6,
      6, 3, 4,
      6, 4, 5,
      0, 6, 5,
    ]);
  } else {
    // Gently arched cupped botanical leaf blade with soft central rib fold
    const positions = new Float32Array([
      0.0, 0.0, 0.0,        // 0 stem base
      -0.042, 0.016, 0.042, // 1 left mid
      0.0, 0.009, 0.052,    // 2 center mid
      0.042, 0.016, 0.042,  // 3 right mid
      -0.026, 0.012, 0.088, // 4 left upper
      0.0, 0.004, 0.118,    // 5 tapered tip
      0.026, 0.012, 0.088,  // 6 right upper
    ]);
    const uvs = new Float32Array([
      0.5, 0.0,
      0.0, 0.42,
      0.5, 0.45,
      1.0, 0.42,
      0.2, 0.78,
      0.5, 1.0,
      0.8, 0.78,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex([
      0, 1, 2,
      0, 2, 3,
      1, 4, 2,
      2, 4, 5,
      2, 5, 6,
      2, 6, 3,
    ]);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Graceful merged arched woodland fern frond with tapered paired pinnae leaflets. */
function buildFernFrondGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.24, 0.14),
    new THREE.Vector3(0, 0.34, 0.36),
    new THREE.Vector3(0, 0.27, 0.56),
    new THREE.Vector3(0, 0.15, 0.70),
  ]);

  const stem = buildTaperedBranchGeo(curve, 0.010, 0.002, 10, 5, 0);
  // Normalize uv.y to [0,1] along frond length so wind sway tapers smoothly from base
  const sUv = stem.attributes.uv;
  for (let i = 0; i < sUv.count; i++) sUv.setY(i, clamp(sUv.getY(i) / 2.2, 0, 1));
  parts.push(stem);

  const pairs = 10;
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  for (let p = 1; p <= pairs; p++) {
    const t = 0.18 + (p / (pairs + 0.5)) * 0.78;
    curve.getPointAt(t, pt);
    curve.getTangentAt(t, tan).normalize();
    sideVec.crossVectors(tan, upVec).normalize();

    const envelope = Math.sin(Math.pow(clamp((t - 0.12) / 0.88, 0, 1), 0.72) * Math.PI);
    const len = 0.195 * envelope + 0.024;
    const wid = 0.044 * envelope + 0.011;

    for (const dir of [-1, 1]) {
      const leaf = new THREE.BufferGeometry();
      const base = pt.clone();
      const forward = tan.clone().multiplyScalar(len * 0.28);
      const out = sideVec.clone().multiplyScalar(dir * len);
      const lift = upVec.clone().multiplyScalar(len * 0.16);
      const edgeA = tan.clone().multiplyScalar(wid * 0.55);
      const edgeB = tan.clone().multiplyScalar(-wid * 0.45);

      const p0 = base;
      const p1 = base.clone().addScaledVector(out, 0.45).add(edgeA).add(lift);
      const p2 = base.clone().addScaledVector(out, 0.45).add(edgeB).addScaledVector(lift, 0.7);
      const p3 = base.clone().add(out).add(forward);

      leaf.setAttribute(
        'position',
        new THREE.BufferAttribute(
          new Float32Array([
            p0.x, p0.y, p0.z,
            p1.x, p1.y, p1.z,
            p2.x, p2.y, p2.z,
            p3.x, p3.y, p3.z,
          ]),
          3
        )
      );
      leaf.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array([0.5, t, 0, t, 1, t, 0.5, Math.min(1, t + 0.08)]), 2)
      );
      leaf.setIndex(dir > 0 ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2]);
      leaf.computeVertexNormals();
      parts.push(leaf);
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('Failed to merge fern frond geometry');
  return merged;
}

/** Plump cupped tapered succulent petal blade with base-to-tip vertex color gradient. */
function buildSucculentPetalGeo(baseColor: THREE.Color, tipColor: THREE.Color): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 8, 7);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Map z from [-1, 1] -> t in [0, 1] extending away from rosette heart
    const t = (z + 1) * 0.5;
    const widthProfile = Math.sin(Math.pow(t, 0.65) * Math.PI) * (1.05 - Math.pow(t, 3.0) * 0.92);
    const thickProfile = (1 - t * 0.68) * 0.34;
    const cup = x * x * 0.22 * (1 - t * 0.4);
    const curlUp = Math.pow(t, 1.85) * 0.44;

    x *= widthProfile * 0.56;
    y = y * thickProfile + cup + curlUp;
    z = t * 1.12;
    pos.setXYZ(i, x, y, z);

    const tipBlend = Math.pow(clamp((t - 0.52) / 0.48, 0, 1), 1.6);
    c.copy(baseColor).lerp(tipColor, tipBlend);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Graceful curved pointed woodland grass blade with bottom-center pivot. */
function buildGrassBladeGeo(): THREE.BufferGeometry {
  const segs = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * 0.28;
    const z = t * t * 0.075;
    const halfW = (1 - t) * 0.011;
    positions.push(-halfW, y, z, halfW, y, z);
    uvs.push(0, t, 1, t);
    if (i < segs) {
      const row = i * 2;
      indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createFlora(
  biome: BiomeId,
  seed: number,
  textures: ProceduralTextureSet,
  terrainOccupied: PlacementCircle[]
): FloraRig {
  const root = new THREE.Group();
  root.name = 'TerrariumFlora';
  const rng = createRng(seed + 1907);
  const palette = FLORA_PALETTES[biome];
  const occupied: PlacementCircle[] = terrainOccupied.map((o) => ({ ...o }));

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const wettableMaterials: { mat: THREE.MeshStandardMaterial; baseRoughness: number }[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const swayUniforms: SwayUniforms = {
    uTime: { value: 0 },
    uWind: { value: 0.25 },
    uDroop: { value: 0.0 },
  };

  // =========================================================================
  // 1. HERO GNARLED MINIATURE BONSAI (flared roots + S-trunk + tiered pads)
  // =========================================================================
  const bonsaiGroup = new THREE.Group();
  bonsaiGroup.name = 'HeroBonsai';
  const bx = TERRARIUM.bonsaiX;
  const bz = TERRARIUM.bonsaiZ;
  const by = groundHeightAt(bx, bz, biome, seed);
  bonsaiGroup.position.set(bx, by - 0.02, bz);

  const barkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.bark,
      map: textures.barkMap,
      bumpMap: textures.barkBump,
      bumpScale: 0.028,
      roughness: 0.89,
      metalness: 0.0,
    })
  );
  wettableMaterials.push({ mat: barkMat, baseRoughness: 0.89 });

  const woodParts: THREE.BufferGeometry[] = [];

  // 5 flared nebari surface roots gripping contours of the sculpted moss mound
  const rootCount = 5;
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
    const len = 0.44 + rng() * 0.28;
    const curvePts: THREE.Vector3[] = [];
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const wobble = (rng() - 0.5) * 0.08 * t;
      const lx = Math.cos(a + wobble) * len * t;
      const lz = Math.sin(a + wobble) * len * t;
      const gy = groundHeightAt(bx + lx, bz + lz, biome, seed) - (by - 0.02);
      const arch = Math.sin(t * Math.PI) * 0.055;
      const sink = t > 0.72 ? -(t - 0.72) * 0.24 : 0;
      curvePts.push(new THREE.Vector3(lx, t === 0 ? 0.075 : gy + arch + sink, lz));
    }
    woodParts.push(buildTaperedBranchGeo(new THREE.CatmullRomCurve3(curvePts), 0.068, 0.014, 12, 7, 0.02));
  }

  // Sweeping informal-upright (moyōgi) gnarled main trunk reaching graciously over the pond
  const twistAngle = (rng() - 0.5) * 0.48;
  const trunkHeight = biome === 'alpine-crag' ? 1.72 : 1.98;
  const rotXZ = (x: number, y: number, z: number) => {
    const c = Math.cos(twistAngle);
    const s = Math.sin(twistAngle);
    return new THREE.Vector3(x * c - z * s, y, x * s + z * c);
  };

  const trunkPts = [
    rotXZ(0.0, -0.02, 0.0),
    rotXZ(-0.22, trunkHeight * 0.25, -0.09),
    rotXZ(0.10, trunkHeight * 0.53, 0.08),
    rotXZ(0.42, trunkHeight * 0.77, 0.18),
    rotXZ(0.62, trunkHeight, 0.24),
  ];
  const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);
  woodParts.push(buildTaperedBranchGeo(trunkCurve, 0.165, 0.042, 24, 12, 0.068));

  interface CanopyPad {
    center: THREE.Vector3;
    rx: number;
    ry: number;
    rz: number;
  }
  const pads: CanopyPad[] = [];

  const branchSpecs = [
    { t: 0.40, dir: new THREE.Vector3(-0.84, 0.26, 0.30), len: 0.84, r: 0.072, pad: [0.58, 0.24, 0.48] },
    { t: 0.50, dir: new THREE.Vector3(0.90, 0.20, 0.38), len: 1.02, r: 0.068, pad: [0.68, 0.26, 0.54] },
    { t: 0.60, dir: new THREE.Vector3(-0.24, 0.32, -0.88), len: 0.82, r: 0.060, pad: [0.56, 0.24, 0.46] },
    { t: 0.70, dir: new THREE.Vector3(0.50, 0.34, -0.72), len: 0.78, r: 0.054, pad: [0.54, 0.22, 0.46] },
    { t: 0.78, dir: new THREE.Vector3(-0.68, 0.36, -0.18), len: 0.68, r: 0.048, pad: [0.52, 0.22, 0.44] },
    { t: 0.88, dir: new THREE.Vector3(0.58, 0.40, 0.50), len: 0.64, r: 0.042, pad: [0.54, 0.22, 0.46] },
    { t: 0.99, dir: new THREE.Vector3(0.08, 0.50, 0.04), len: 0.38, r: 0.036, pad: [0.70, 0.30, 0.58] },
  ];

  const clampInsideDome = (localPt: THREE.Vector3, margin: number) => {
    const wx = bx + localPt.x;
    const wy = by - 0.02 + localPt.y;
    const wz = bz + localPt.z;
    const clampedY = Math.min(wy, TERRARIUM.domeApexY - 0.72);
    const maxR = Math.max(0.2, domeRadiusAtY(clampedY) - margin);
    const curR = Math.hypot(wx, wz);
    if (curR > maxR) {
      const f = maxR / curR;
      localPt.x = wx * f - bx;
      localPt.z = wz * f - bz;
    }
    localPt.y = clampedY - (by - 0.02);
  };

  for (const spec of branchSpecs) {
    const origin = trunkCurve.getPointAt(spec.t);
    const dir = rotXZ(spec.dir.x, spec.dir.y, spec.dir.z);
    dir.x += (rng() - 0.5) * 0.22;
    dir.z += (rng() - 0.5) * 0.22;
    dir.normalize();

    const mid = origin.clone().addScaledVector(dir, spec.len * 0.52);
    mid.y += (rng() - 0.35) * 0.12;
    const tip = origin.clone().addScaledVector(dir, spec.len);
    clampInsideDome(mid, 0.48);
    clampInsideDome(tip, 0.56);

    const bCurve = new THREE.CatmullRomCurve3([origin, mid, tip]);
    woodParts.push(buildTaperedBranchGeo(bCurve, spec.r, spec.r * 0.28, 11, 7, 0.01));

    const padScale = 0.88 + rng() * 0.24;
    pads.push({
      center: tip.clone().add(new THREE.Vector3(0, 0.04, 0)),
      rx: spec.pad[0] * padScale,
      ry: spec.pad[1] * padScale,
      rz: spec.pad[2] * padScale,
    });

    // Two expressive fine sub-twigs supporting outer sculpted cloud edges
    for (let s = 0; s < 2; s++) {
      const subOrigin = bCurve.getPointAt(0.48 + s * 0.26);
      const sideAngle = (s === 0 ? 1 : -1) * (0.58 + rng() * 0.38);
      const ca = Math.cos(sideAngle);
      const sa = Math.sin(sideAngle);
      const subDir = new THREE.Vector3(dir.x * ca - dir.z * sa, dir.y + 0.16, dir.x * sa + dir.z * ca).normalize();
      const subTip = subOrigin.clone().addScaledVector(subDir, spec.len * (0.38 + rng() * 0.16));
      clampInsideDome(subTip, 0.52);
      woodParts.push(
        buildTaperedBranchGeo(
          new THREE.CatmullRomCurve3([subOrigin, subOrigin.clone().lerp(subTip, 0.5).add(new THREE.Vector3(0, 0.04, 0)), subTip]),
          spec.r * 0.52,
          spec.r * 0.16,
          7,
          5
        )
      );
      pads.push({
        center: subTip.clone().add(new THREE.Vector3(0, 0.03, 0)),
        rx: spec.pad[0] * 0.58,
        ry: spec.pad[1] * 0.62,
        rz: spec.pad[2] * 0.58,
      });
    }
  }

  const mergedWood = mergeGeometries(woodParts, false);
  for (const g of woodParts) g.dispose();
  if (mergedWood) {
    trackGeo(mergedWood);
    const woodMesh = new THREE.Mesh(mergedWood, barkMat);
    woodMesh.castShadow = true;
    woodMesh.receiveShadow = true;
    bonsaiGroup.add(woodMesh);
  }

  // Instanced sculpted lacy leaf blades packed across the tiered horizontal bonsai foliage clouds
  const leafGeo = trackGeo(buildBonsaiLeafGeo(biome === 'autumn-maple'));
  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: biome === 'autumn-maple' ? 0.56 : 0.62,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  attachSwayShader(leafMat, swayUniforms, 0.034, 0.022, `leaf-${biome}`);
  wettableMaterials.push({ mat: leafMat, baseRoughness: biome === 'autumn-maple' ? 0.56 : 0.62 });

  const leavesPerPad = 78;
  const totalLeaves = pads.length * leavesPerPad;
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, totalLeaves);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const localLeafPos = new THREE.Vector3();
  let leafIdx = 0;

  for (const pad of pads) {
    for (let i = 0; i < leavesPerPad; i++) {
      // Uniform flattened dome distribution so undersides stay flat and tops puff softly
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const rad = Math.pow(rng(), 0.44);
      const ox = Math.sin(phi) * Math.cos(theta) * rad;
      let oy = Math.cos(phi) * rad;
      if (oy < 0) oy *= 0.42;
      const oz = Math.sin(phi) * Math.sin(theta) * rad;

      localLeafPos.set(pad.center.x + ox * pad.rx, pad.center.y + oy * pad.ry, pad.center.z + oz * pad.rz);
      const wx = bx + localLeafPos.x;
      const wy = by - 0.02 + localLeafPos.y;
      const wz = bz + localLeafPos.z;
      if (Math.hypot(wx, wz) > domeRadiusAtY(wy) - 0.20) continue;

      dummy.position.copy(localLeafPos);
      const outAngle = Math.atan2(oz, ox) + (rng() - 0.5) * 1.1;
      dummy.rotation.set(
        -0.36 + (1 - (oy + 0.42) / 1.42) * 0.62 + (rng() - 0.5) * 0.48,
        outAngle,
        (rng() - 0.5) * 0.55
      );
      const sc = (1.18 + rng() * 0.86) * (biome === 'autumn-maple' ? 1.24 : 1.18);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      leafMesh.setMatrixAt(leafIdx, dummy.matrix);

      // Rich sun-facing occlusion gradient inside every pad (deep shadow below → luminous tips above)
      const lightT = clamp((oy + 0.45) / 1.45 * 0.78 + rad * 0.24 + (rng() - 0.5) * 0.18, 0, 1);
      if (lightT < 0.38) {
        c.copy(palette.leafDark).lerp(palette.leafMid, lightT / 0.38);
      } else if (lightT < 0.76) {
        c.copy(palette.leafMid).lerp(palette.leafBright, (lightT - 0.38) / 0.38);
      } else {
        c.copy(palette.leafBright).lerp(palette.leafTip, (lightT - 0.76) / 0.24);
      }
      c.offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.04);
      leafMesh.setColorAt(leafIdx, c);
      leafIdx++;
    }
  }
  leafMesh.count = leafIdx;
  leafMesh.instanceMatrix.needsUpdate = true;
  if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  leafMesh.castShadow = true;
  leafMesh.receiveShadow = true;
  leafMesh.frustumCulled = false;
  bonsaiGroup.add(leafMesh);
  root.add(bonsaiGroup);

  // =========================================================================
  // 2. ARCHED WOODLAND SWORD FERNS (radiating crowns of merged pinnate fronds)
  // =========================================================================
  const frondGeo = trackGeo(buildFernFrondGeo());
  const fernMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.64,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  attachSwayShader(fernMat, swayUniforms, 0.046, 0.058, `fern-${biome}`);
  wettableMaterials.push({ mat: fernMat, baseRoughness: 0.64 });

  const fernTargetCount = biome === 'alpine-crag' ? 5 : biome === 'autumn-maple' ? 8 : 11;
  const frondTransforms: Array<{ mat: THREE.Matrix4; color: THREE.Color }> = [];
  const fernBaseCol = new THREE.Color(palette.fernBase);

  for (let attempt = 0; attempt < 220 && frondTransforms.length < fernTargetCount * 9; attempt++) {
    const a = rng() * Math.PI * 2;
    const r = 0.65 + rng() * 1.24;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (pondNormalizedDist(x, z) < 1.04) continue;
    if (overlapsAny(x, z, 0.30, occupied)) continue;
    const y = groundHeightAt(x, z, biome, seed);
    if (y < TERRARIUM.waterLevel + 0.03) continue;

    const fronds = 8 + Math.floor(rng() * 3);
    const crownScale = (0.78 + rng() * 0.48) * (r > 1.58 ? 0.78 : 1.0);
    // Aim slight bias inward if close to curved glass wall
    const inwardAngle = Math.atan2(-z, -x);

    for (let f = 0; f < fronds; f++) {
      let yaw = (f / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.36;
      const tipX = x + Math.sin(yaw) * 0.66 * crownScale;
      const tipZ = z + Math.cos(yaw) * 0.66 * crownScale;
      const localScale = Math.hypot(tipX, tipZ) > TERRARIUM.soilRadius - 0.16 ? crownScale * 0.58 : crownScale;
      if (r > 1.65) {
        yaw = yaw * 0.8 + (inwardAngle + (f - fronds * 0.5) * 0.52) * 0.2;
      }

      dummy.position.set(x, y - 0.015, z);
      const innerTier = f % 3 === 0 ? -0.34 : 0.08 + rng() * 0.26;
      dummy.rotation.set(innerTier, yaw, (rng() - 0.5) * 0.14);
      dummy.scale.setScalar(localScale * (f % 3 === 0 ? 0.74 : 0.92 + rng() * 0.2));
      dummy.updateMatrix();

      const fc = fernBaseCol.clone();
      fc.offsetHSL((rng() - 0.5) * 0.04, (rng() - 0.5) * 0.08, (f % 3 === 0 ? 0.09 : 0) + (rng() - 0.5) * 0.07);
      frondTransforms.push({ mat: dummy.matrix.clone(), color: fc });
    }
    occupied.push({ x, z, r: 0.32 });
  }

  if (frondTransforms.length > 0) {
    const fernInst = new THREE.InstancedMesh(frondGeo, fernMat, frondTransforms.length);
    frondTransforms.forEach((ft, i) => {
      fernInst.setMatrixAt(i, ft.mat);
      fernInst.setColorAt(i, ft.color);
    });
    fernInst.instanceMatrix.needsUpdate = true;
    if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
    fernInst.castShadow = true;
    fernInst.receiveShadow = true;
    fernInst.computeBoundingSphere();
    root.add(fernInst);
  }

  // =========================================================================
  // 3. SCULPTURAL ECHEVERIA SUCCULENT ROSETTES (golden-angle phyllotaxis)
  // =========================================================================
  const petalGeo = trackGeo(buildSucculentPetalGeo(palette.succBase, palette.succTip));
  const petalMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.0,
      clearcoat: 0.2,
      clearcoatRoughness: 0.48,
    })
  );
  wettableMaterials.push({ mat: petalMat, baseRoughness: 0.44 });

  const rosetteCount = biome === 'alpine-crag' ? 9 : 4;
  const leavesPerRosette = 21;
  const goldenAngle = 2.399963229728653;
  const upVec = new THREE.Vector3(0, 1, 0);
  const normVec = new THREE.Vector3();

  let placedRosettes = 0;
  for (let attempt = 0; attempt < 180 && placedRosettes < rosetteCount; attempt++) {
    const a = rng() * Math.PI * 2;
    const r = 0.62 + rng() * 1.38;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (pondNormalizedDist(x, z) < 1.05) continue;
    if (overlapsAny(x, z, 0.25, occupied)) continue;
    const y = groundHeightAt(x, z, biome, seed);
    if (y < TERRARIUM.waterLevel + 0.04) continue;

    const rosette = new THREE.Group();
    rosette.position.set(x, y - 0.008, z);
    const [nx, ny, nz] = groundNormalAt(x, z, biome, seed);
    normVec.set(nx, ny, nz);
    rosette.quaternion.setFromUnitVectors(upVec, normVec);

    const rScale = (biome === 'alpine-crag' ? 0.24 : 0.17) * (0.76 + rng() * 0.56);
    const rotInst = new THREE.InstancedMesh(petalGeo, petalMat, leavesPerRosette);
    for (let k = 0; k < leavesPerRosette; k++) {
      const t = k / (leavesPerRosette - 1); // 0 inner upright bud -> 1 outer relaxed whorl
      const yaw = k * goldenAngle;
      const pitch = THREE.MathUtils.lerp(-1.18, -0.14, Math.pow(t, 0.72));
      const leafSc = rScale * THREE.MathUtils.lerp(0.32, 1.08, Math.pow(t, 0.62));
      dummy.position.set(Math.sin(yaw) * t * rScale * 0.24, (1 - t) * rScale * 0.28, Math.cos(yaw) * t * rScale * 0.24);
      dummy.rotation.set(pitch, yaw, 0, 'YXZ');
      dummy.scale.set(leafSc, leafSc, leafSc);
      dummy.updateMatrix();
      rotInst.setMatrixAt(k, dummy.matrix);
    }
    rotInst.instanceMatrix.needsUpdate = true;
    rotInst.castShadow = true;
    rotInst.receiveShadow = true;
    rotInst.computeBoundingSphere();
    rosette.add(rotInst);
    root.add(rosette);
    occupied.push({ x, z, r: rScale * 1.45 + 0.06 });
    placedRosettes++;
  }

  // =========================================================================
  // 4. CLUSTERED WOODLAND MUSHROOMS WITH NOCTURNAL BIOLUMINESCENCE
  // =========================================================================
  const capProfile = [
    new THREE.Vector2(0.001, 0.056),
    new THREE.Vector2(0.018, 0.052),
    new THREE.Vector2(0.044, 0.036),
    new THREE.Vector2(0.062, 0.012),
    new THREE.Vector2(0.066, 0.0),
    new THREE.Vector2(0.052, -0.002),
    new THREE.Vector2(0.014, 0.012),
  ];
  const capGeo = trackGeo(new THREE.LatheGeometry(capProfile, 16));
  const gillGeo = trackGeo(new THREE.CircleGeometry(0.056, 14));
  gillGeo.rotateX(Math.PI / 2);

  const stemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xebe3d3,
      roughness: 0.68,
      metalness: 0.0,
    })
  );
  const capMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.mushroomCap,
      emissive: palette.mushroomEmissive,
      emissiveIntensity: 0.02,
      roughness: 0.42,
      metalness: 0.0,
    })
  );
  const gillMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf7f2e6,
      emissive: palette.mushroomEmissive,
      emissiveIntensity: 0.08,
      roughness: 0.5,
      metalness: 0.0,
    })
  );
  wettableMaterials.push({ mat: capMat, baseRoughness: 0.42 });

  const mushroomAnchors: Array<[number, number]> = [
    [-0.58, 0.84],
    [-1.16, -0.14],
    [0.54, -0.52],
  ];
  const mushroomGlowPos = new THREE.Vector3(-0.58, groundHeightAt(-0.58, 0.84, biome, seed) + 0.16, 0.84);

  mushroomAnchors.forEach(([ax, az], ci) => {
    const cx = ax + (rng() - 0.5) * 0.14;
    const cz = az + (rng() - 0.5) * 0.14;
    const cy = groundHeightAt(cx, cz, biome, seed);
    if (cy < TERRARIUM.waterLevel + 0.03) return;
    if (ci === 0) mushroomGlowPos.set(cx, cy + 0.18, cz);

    const count = ci === 0 ? 6 : 4;
    const cluster = new THREE.Group();
    for (let m = 0; m < count; m++) {
      const ma = (m / count) * Math.PI * 2 + rng() * 0.5;
      const md = m === 0 ? 0 : 0.055 + rng() * 0.105;
      const mx = cx + Math.cos(ma) * md;
      const mz = cz + Math.sin(ma) * md;
      const my = groundHeightAt(mx, mz, biome, seed);
      const h = (m === 0 ? 0.21 : 0.10 + rng() * 0.11) * (ci === 0 ? 1.08 : 0.92);
      const leanX = Math.cos(ma) * h * 0.26;
      const leanZ = Math.sin(ma) * h * 0.26;

      const sCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(mx, my - 0.015, mz),
        new THREE.Vector3(mx + leanX * 0.35, my + h * 0.55, mz + leanZ * 0.35),
        new THREE.Vector3(mx + leanX, my + h, mz + leanZ),
      ]);
      const stem = new THREE.Mesh(
        trackGeo(buildTaperedBranchGeo(sCurve, 0.011, 0.0065, 8, 6)),
        stemMat
      );
      cluster.add(stem);

      const capScale = h * 5.2 * (0.85 + rng() * 0.32);
      const capGroup = new THREE.Group();
      capGroup.position.set(mx + leanX, my + h - 0.004, mz + leanZ);
      capGroup.rotation.set(leanZ * 1.9, rng() * Math.PI * 2, -leanX * 1.9);
      capGroup.scale.setScalar(capScale);

      const capMesh = new THREE.Mesh(capGeo, capMat);
      capMesh.castShadow = true;
      capGroup.add(capMesh);

      const gill = new THREE.Mesh(gillGeo, gillMat);
      gill.position.y = 0.006;
      capGroup.add(gill);
      cluster.add(capGroup);
    }
    root.add(cluster);
  });

  // =========================================================================
  // 5. INSTANCED WOODLAND GRASS TUFTS & SHORELINE REEDS
  // =========================================================================
  const bladeGeo = trackGeo(buildGrassBladeGeo());
  const bladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  attachSwayShader(bladeMat, swayUniforms, 0.068, 0.044, `grass-${biome}`);

  const tuftCount = biome === 'alpine-crag' ? 38 : 60;
  const bladesPerTuft = 8;
  const bladeInst = new THREE.InstancedMesh(bladeGeo, bladeMat, tuftCount * bladesPerTuft);
  let bIdx = 0;

  for (let t = 0; t < tuftCount; t++) {
    const isShore = t < 12;
    let tx = 0;
    let tz = 0;
    if (isShore) {
      const a = rng() * Math.PI * 2;
      tx = TERRARIUM.pondCenterX + Math.cos(a) * TERRARIUM.pondRadiusX * (0.94 + rng() * 0.16);
      tz = TERRARIUM.pondCenterZ + Math.sin(a) * TERRARIUM.pondRadiusZ * (0.94 + rng() * 0.16);
    } else {
      const a = rng() * Math.PI * 2;
      const r = 0.4 + Math.sqrt(rng()) * (TERRARIUM.soilRadius - 0.56);
      tx = Math.cos(a) * r;
      tz = Math.sin(a) * r;
    }
    if (Math.hypot(tx, tz) > TERRARIUM.soilRadius - 0.16) continue;
    if (!isShore && pondNormalizedDist(tx, tz) < 0.98) continue;
    const ty = groundHeightAt(tx, tz, biome, seed);
    if (ty < TERRARIUM.waterLevel - 0.03) continue;

    for (let b = 0; b < bladesPerTuft; b++) {
      const ba = (b / bladesPerTuft) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const ox = Math.cos(ba) * rng() * 0.055;
      const oz = Math.sin(ba) * rng() * 0.055;
      dummy.position.set(tx + ox, ty - 0.015, tz + oz);
      dummy.rotation.set(0.14 + rng() * 0.36, ba, (rng() - 0.5) * 0.18);
      const heightSc = (isShore ? 1.15 : 0.56) + rng() * 0.65;
      dummy.scale.set(0.85 + rng() * 0.4, heightSc, 1);
      dummy.updateMatrix();
      bladeInst.setMatrixAt(bIdx, dummy.matrix);

      c.copy(palette.grassBase).lerp(palette.grassTip, 0.25 + rng() * 0.7);
      c.offsetHSL((rng() - 0.5) * 0.03, 0, (rng() - 0.5) * 0.05);
      bladeInst.setColorAt(bIdx, c);
      bIdx++;
    }
  }
  bladeInst.count = bIdx;
  bladeInst.instanceMatrix.needsUpdate = true;
  if (bladeInst.instanceColor) bladeInst.instanceColor.needsUpdate = true;
  bladeInst.receiveShadow = true;
  bladeInst.computeBoundingSphere();
  root.add(bladeInst);

  // =========================================================================
  // 6. DELICATE MINIATURE 5-PETAL WILDFLOWER SPRIGS
  // =========================================================================
  const flowerPetalGeo = trackGeo(new THREE.CircleGeometry(0.022, 6));
  flowerPetalGeo.scale(0.68, 1.25, 1);
  flowerPetalGeo.translate(0, 0.02, 0);
  const flowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.flowerPetal,
      roughness: 0.48,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );
  const flowerCenterGeo = trackGeo(new THREE.SphereGeometry(0.011, 8, 6));
  const flowerCenterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe8b948,
      roughness: 0.55,
      metalness: 0.0,
    })
  );
  const fStemMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: palette.fernBase,
      roughness: 0.72,
    })
  );

  let flowerPlaced = 0;
  for (let attempt = 0; attempt < 90 && flowerPlaced < 9; attempt++) {
    const a = rng() * Math.PI * 2;
    const r = 0.65 + rng() * 1.38;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (pondNormalizedDist(x, z) < 1.1) continue;
    const y = groundHeightAt(x, z, biome, seed);
    if (y < TERRARIUM.waterLevel + 0.05) continue;

    const fh = 0.16 + rng() * 0.16;
    const fx = (rng() - 0.5) * 0.08;
    const fz = (rng() - 0.5) * 0.08;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, y - 0.01, z),
      new THREE.Vector3(x + fx * 0.4, y + fh * 0.6, z + fz * 0.4),
      new THREE.Vector3(x + fx, y + fh, z + fz),
    ]);
    root.add(new THREE.Mesh(trackGeo(new THREE.TubeGeometry(curve, 6, 0.0042, 5, false)), fStemMat));

    const blossom = new THREE.Group();
    blossom.position.set(x + fx, y + fh, z + fz);
    blossom.rotation.set(-Math.PI * 0.36 + (rng() - 0.5) * 0.45, rng() * Math.PI * 2, 0);
    blossom.add(new THREE.Mesh(flowerCenterGeo, flowerCenterMat));
    for (let p = 0; p < 5; p++) {
      const pm = new THREE.Mesh(flowerPetalGeo, flowerMat);
      pm.rotation.z = (p / 5) * Math.PI * 2;
      pm.rotation.x = 0.28;
      blossom.add(pm);
    }
    root.add(blossom);
    flowerPlaced++;
  }

  // Scattered fallen scarlet/gold maple leaves across moss and floating calmly on pond surface
  if (palette.fallenLeafColors) {
    const fallenCount = 64;
    const fallenMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.64,
        side: THREE.DoubleSide,
      })
    );
    const fallenInst = new THREE.InstancedMesh(leafGeo, fallenMat, fallenCount);
    for (let i = 0; i < fallenCount; i++) {
      const a = rng() * Math.PI * 2;
      const r = 0.22 + Math.sqrt(rng()) * (TERRARIUM.soilRadius - 0.32);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const gy = groundHeightAt(x, z, biome, seed);
      const onWater = gy < TERRARIUM.waterLevel;
      dummy.position.set(x, onWater ? TERRARIUM.waterLevel + 0.008 : gy + 0.012, z);
      dummy.rotation.set(onWater ? 0 : (rng() - 0.5) * 0.28, rng() * Math.PI * 2, onWater ? 0 : (rng() - 0.5) * 0.28);
      dummy.scale.setScalar(0.55 + rng() * 0.42);
      dummy.updateMatrix();
      fallenInst.setMatrixAt(i, dummy.matrix);
      const hex = palette.fallenLeafColors[Math.floor(rng() * palette.fallenLeafColors.length)];
      c.setHex(hex);
      fallenInst.setColorAt(i, c);
    }
    fallenInst.instanceMatrix.needsUpdate = true;
    if (fallenInst.instanceColor) fallenInst.instanceColor.needsUpdate = true;
    fallenInst.computeBoundingSphere();
    root.add(fallenInst);
  }

  const update = (time: number, windStrength: number, rainStrength: number, nightFactor: number) => {
    swayUniforms.uTime.value = time;
    swayUniforms.uWind.value = windStrength;
    swayUniforms.uDroop.value = rainStrength;

    // Gentle ethereal bioluminescence rising gracefully across mushroom gills & translucent caps at dusk/night
    const breathe = 0.9 + Math.sin(time * 1.8) * 0.1;
    capMat.emissiveIntensity = (0.02 + nightFactor * 0.92) * breathe;
    gillMat.emissiveIntensity = (0.08 + nightFactor * 2.15) * breathe;
  };

  return {
    root,
    mushroomGlowPos,
    mushroomGlowColor: palette.mushroomEmissive.clone(),
    wettableMaterials,
    update,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
