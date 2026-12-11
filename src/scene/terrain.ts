import * as THREE from 'three';
import type { BiomeId } from '../types';
import {
  clamp,
  createRng,
  fbm2D,
  groundHeightAt,
  groundNormalAt,
  overlapsAny,
  pondNormalizedDist,
  smoothstep,
  TERRARIUM,
  type PlacementCircle,
} from './math';
import type { ProceduralTextureSet } from './textures';

export interface TerrainRig {
  root: THREE.Group;
  waterHitMesh: THREE.Mesh;
  occupied: PlacementCircle[];
  lanternLightPos: THREE.Vector3;
  lanternEmberMat: THREE.MeshStandardMaterial;
  wettableMaterials: { mat: THREE.MeshStandardMaterial; baseRoughness: number }[];
  update: (time: number, dt: number, rainStrength: number, nightFactor: number, skyTint: THREE.Color) => void;
  triggerRipple: (worldX: number, worldZ: number) => void;
  dispose: () => void;
}

interface BiomeTerrainPalette {
  mossHigh: THREE.Color;
  mossMid: THREE.Color;
  mossLow: THREE.Color;
  shoreWet: THREE.Color;
  pondBed: THREE.Color;
  cushionA: THREE.Color;
  cushionB: THREE.Color;
  rockBase: THREE.Color;
  rockCrevice: THREE.Color;
  rockMoss: THREE.Color;
  waterDeep: THREE.Color;
  waterEdge: THREE.Color;
}

const BIOME_PALETTES: Record<BiomeId, BiomeTerrainPalette> = {
  'cloud-forest': {
    mossHigh: new THREE.Color('#668c3e'),
    mossMid: new THREE.Color('#44692c'),
    mossLow: new THREE.Color('#344d24'),
    shoreWet: new THREE.Color('#2d251b'),
    pondBed: new THREE.Color('#19211d'),
    cushionA: new THREE.Color('#5f8c37'),
    cushionB: new THREE.Color('#7ca345'),
    rockBase: new THREE.Color('#5d6463'),
    rockCrevice: new THREE.Color('#353b3c'),
    rockMoss: new THREE.Color('#5a7e36'),
    waterDeep: new THREE.Color('#1c3c3a'),
    waterEdge: new THREE.Color('#4a7970'),
  },
  'autumn-maple': {
    mossHigh: new THREE.Color('#808239'),
    mossMid: new THREE.Color('#5d662d'),
    mossLow: new THREE.Color('#463f22'),
    shoreWet: new THREE.Color('#31241a'),
    pondBed: new THREE.Color('#201f1a'),
    cushionA: new THREE.Color('#767d34'),
    cushionB: new THREE.Color('#968b3d'),
    rockBase: new THREE.Color('#54514d'),
    rockCrevice: new THREE.Color('#2d2b2a'),
    rockMoss: new THREE.Color('#6f7432'),
    waterDeep: new THREE.Color('#223431'),
    waterEdge: new THREE.Color('#5a6d5e'),
  },
  'alpine-crag': {
    mossHigh: new THREE.Color('#6f8564'),
    mossMid: new THREE.Color('#55684d'),
    mossLow: new THREE.Color('#4d493d'),
    shoreWet: new THREE.Color('#3b372e'),
    pondBed: new THREE.Color('#1e2c30'),
    cushionA: new THREE.Color('#6b855e'),
    cushionB: new THREE.Color('#859b73'),
    rockBase: new THREE.Color('#939289'),
    rockCrevice: new THREE.Color('#5b5a53'),
    rockMoss: new THREE.Color('#6d825d'),
    waterDeep: new THREE.Color('#1d3d48'),
    waterEdge: new THREE.Color('#5d8c96'),
  },
};

function buildLayeredRockGeo(
  radius: number,
  flatness: number,
  seed: number,
  palette: BiomeTerrainPalette
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = fbm2D(v.x * 2.1 + seed * 0.13, v.z * 2.1 - seed * 0.09, seed, 3);
    const n2 = Math.sin(v.y * 8.5 + n1 * 2.4) * 0.08; // horizontal sedimentary strata step
    const factor = 0.84 + n1 * 0.28 + n2;
    v.x *= factor;
    v.z *= factor;
    v.y *= flatness * (0.85 + n1 * 0.2);
    // Flatten underside softly so stone seats firmly into moss
    if (v.y < -radius * flatness * 0.25) {
      v.y = -radius * flatness * 0.25 + (v.y + radius * flatness * 0.25) * 0.25;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();

  // Pivot bottom slightly below underside center for flush embedding
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  geo.translate(0, -minY - radius * flatness * 0.18, 0);

  const norm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const shadeNoise = fbm2D(px * 4.2, pz * 4.2, seed + 41, 2);

    c.copy(palette.rockCrevice).lerp(palette.rockBase, clamp(0.45 + py * 1.4 + shadeNoise * 0.35, 0, 1));
    const mossMask = smoothstep(0.56, 0.86, ny + shadeNoise * 0.18) * smoothstep(0.04, 0.2, py);
    c.lerp(palette.rockMoss, mossMask * 0.82);

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Composite 7-part weathered carved stone Japanese garden lantern (tōrō). */
function buildStoneLantern(
  textures: ProceduralTextureSet,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  wettable: { mat: THREE.MeshStandardMaterial; baseRoughness: number }[]
): { group: THREE.Group; emberMat: THREE.MeshStandardMaterial; emberLocalY: number } {
  const group = new THREE.Group();
  group.name = 'CarvedStoneLantern';

  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#9a968b'),
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.012,
      roughness: 0.88,
      metalness: 0.02,
    })
  );
  wettable.push({ mat: stoneMat, baseRoughness: 0.88 });

  const mossCapMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#667c41'),
      map: textures.mossMap,
      roughness: 0.94,
      metalness: 0.0,
    })
  );

  // 1. Hexagonal plinth foot (kiso)
  const baseGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.142, 0.068, 6));
  const base = new THREE.Mesh(baseGeo, stoneMat);
  base.position.y = 0.024;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // 2. Gently waisted turned pedestal post (sao)
  const postProfile = [
    new THREE.Vector2(0.064, 0.056),
    new THREE.Vector2(0.048, 0.11),
    new THREE.Vector2(0.045, 0.16),
    new THREE.Vector2(0.056, 0.175),
    new THREE.Vector2(0.045, 0.19),
    new THREE.Vector2(0.052, 0.255),
  ];
  const post = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(postProfile, 12)), stoneMat);
  post.castShadow = true;
  post.receiveShadow = true;
  group.add(post);

  // 3. Flared hexagonal lotus table (chūdai)
  const trayGeo = trackGeo(new THREE.CylinderGeometry(0.122, 0.062, 0.056, 6));
  const tray = new THREE.Mesh(trayGeo, stoneMat);
  tray.position.y = 0.28;
  tray.castShadow = true;
  tray.receiveShadow = true;
  group.add(tray);

  // 4. Warm flickering ember firebox core (hibukuro interior)
  const emberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f6e0b8'),
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 0.2,
      roughness: 0.4,
      metalness: 0.0,
    })
  );
  const emberGeo = trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.088, 10));
  const ember = new THREE.Mesh(emberGeo, emberMat);
  ember.position.y = 0.352;
  group.add(ember);

  // 5. Six delicate corner mullions framing the glowing firebox windows
  const mullionGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.012, 0.104, 6));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const postBit = new THREE.Mesh(mullionGeo, stoneMat);
    postBit.position.set(Math.cos(a) * 0.082, 0.356, Math.sin(a) * 0.082);
    postBit.castShadow = true;
    group.add(postBit);
  }

  // 6. Curved flaring pagoda umbrella roof (kasa)
  const roofProfile = [
    new THREE.Vector2(0.04, 0.495),
    new THREE.Vector2(0.095, 0.472),
    new THREE.Vector2(0.165, 0.432),
    new THREE.Vector2(0.196, 0.414),
    new THREE.Vector2(0.185, 0.40),
    new THREE.Vector2(0.085, 0.402),
  ];
  const roofGeo = trackGeo(new THREE.LatheGeometry(roofProfile, 6));
  const roof = new THREE.Mesh(roofGeo, stoneMat);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Delicate moss patch dusting one slope of the pagoda roof
  const roofMossGeo = trackGeo(new THREE.SphereGeometry(0.056, 10, 8));
  roofMossGeo.scale(1.15, 0.24, 0.85);
  const roofMoss = new THREE.Mesh(roofMossGeo, mossCapMat);
  roofMoss.position.set(-0.072, 0.456, -0.025);
  roofMoss.rotation.z = 0.42;
  group.add(roofMoss);

  // 7. Carved jewel-bud lotus finial (hōju)
  const finialProfile = [
    new THREE.Vector2(0.001, 0.562),
    new THREE.Vector2(0.018, 0.542),
    new THREE.Vector2(0.036, 0.514),
    new THREE.Vector2(0.028, 0.496),
    new THREE.Vector2(0.048, 0.492),
  ];
  const finial = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(finialProfile, 12)), stoneMat);
  finial.castShadow = true;
  group.add(finial);

  return { group, emberMat, emberLocalY: 0.352 };
}

export function createTerrain(
  biome: BiomeId,
  seed: number,
  textures: ProceduralTextureSet
): TerrainRig {
  const root = new THREE.Group();
  root.name = 'TerrariumTerrain';
  const rng = createRng(seed + 409);
  const palette = BIOME_PALETTES[biome];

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

  const occupied: PlacementCircle[] = [
    { x: TERRARIUM.bonsaiX, z: TERRARIUM.bonsaiZ, r: 0.52 },
    { x: TERRARIUM.lanternX, z: TERRARIUM.lanternZ, r: 0.32 },
  ];

  // 1. Sculpted 360° geological soil cross-section skirt matching exact top terrain edge contour
  const radialSegs = 96;
  const strataGeo = trackGeo(new THREE.BufferGeometry());
  const sPos = new Float32Array((radialSegs + 1) * 2 * 3);
  const sUv = new Float32Array((radialSegs + 1) * 2 * 2);
  const sIdx: number[] = [];

  for (let i = 0; i <= radialSegs; i++) {
    const u = i / radialSegs;
    const angle = u * Math.PI * 2;
    const x = Math.cos(angle) * TERRARIUM.soilRadius;
    const z = Math.sin(angle) * TERRARIUM.soilRadius;
    const topY = groundHeightAt(x, z, biome, seed);
    const botY = TERRARIUM.soilBottomY;

    const vi = i * 2;
    sPos[vi * 3] = x;
    sPos[vi * 3 + 1] = topY;
    sPos[vi * 3 + 2] = z;
    sUv[vi * 2] = u;
    sUv[vi * 2 + 1] = 1;

    sPos[(vi + 1) * 3] = x;
    sPos[(vi + 1) * 3 + 1] = botY;
    sPos[(vi + 1) * 3 + 2] = z;
    sUv[(vi + 1) * 2] = u;
    sUv[(vi + 1) * 2 + 1] = 0;

    if (i < radialSegs) {
      sIdx.push(vi, vi + 2, vi + 1);
      sIdx.push(vi + 1, vi + 2, vi + 3);
    }
  }
  strataGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  strataGeo.setAttribute('uv', new THREE.BufferAttribute(sUv, 2));
  strataGeo.setIndex(sIdx);
  strataGeo.computeVertexNormals();

  const strataMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.strataMap,
      bumpMap: textures.strataBump,
      bumpScale: 0.022,
      roughness: 0.90,
      metalness: 0.0,
    })
  );
  const strataMesh = new THREE.Mesh(strataGeo, strataMat);
  strataMesh.receiveShadow = true;
  root.add(strataMesh);

  // 2. Dimensional instanced river drainage pebbles nestled tightly along the lower glass rim
  const rimPebbleCount = 110;
  const pebbleGeo = trackGeo(new THREE.DodecahedronGeometry(0.055, 1));
  pebbleGeo.scale(1.25, 0.72, 0.9);
  const pebbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.68,
      metalness: 0.02,
    })
  );
  const rimPebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, rimPebbleCount);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const stoneSwatches = [0x8c8273, 0x6b6f70, 0xa8977e, 0x5c5750, 0x9b9286, 0x7a6b59];

  for (let i = 0; i < rimPebbleCount; i++) {
    const a = (i / rimPebbleCount) * Math.PI * 2 + (rng() - 0.5) * 0.05;
    const tier = rng();
    const r = TERRARIUM.soilRadius - 0.01;
    const y = TERRARIUM.soilBottomY + 0.08 + tier * 0.16;
    dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    dummy.rotation.set((rng() - 0.5) * 0.4, -a + (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.4);
    const sc = 0.68 + rng() * 0.68;
    dummy.scale.set(sc, sc * (0.75 + rng() * 0.4), sc * 0.65);
    dummy.updateMatrix();
    rimPebbles.setMatrixAt(i, dummy.matrix);
    col.setHex(stoneSwatches[Math.floor(rng() * stoneSwatches.length)]);
    col.offsetHSL(0, 0, (rng() - 0.5) * 0.1);
    rimPebbles.setColorAt(i, col);
  }
  rimPebbles.instanceMatrix.needsUpdate = true;
  if (rimPebbles.instanceColor) rimPebbles.instanceColor.needsUpdate = true;
  rimPebbles.computeBoundingSphere();
  root.add(rimPebbles);

  // 3. Polar undulating sculpted terrain surface disk with vertex coloring
  const rings = 34;
  const topGeo = trackGeo(new THREE.BufferGeometry());
  const vertCount = 1 + rings * (radialSegs + 1);
  const tPos = new Float32Array(vertCount * 3);
  const tUv = new Float32Array(vertCount * 2);
  const tCol = new Float32Array(vertCount * 3);
  const tIdx: number[] = [];

  const writeTopVertex = (idx: number, x: number, z: number) => {
    const y = groundHeightAt(x, z, biome, seed);
    tPos[idx * 3] = x;
    tPos[idx * 3 + 1] = y;
    tPos[idx * 3 + 2] = z;
    tUv[idx * 2] = x / (TERRARIUM.soilRadius * 2) + 0.5;
    tUv[idx * 2 + 1] = z / (TERRARIUM.soilRadius * 2) + 0.5;

    const elevT = smoothstep(0.92, 1.44, y);
    const patch = fbm2D(x * 1.9, z * 1.9, seed + 83, 2) * 0.5 + 0.5;
    col.copy(palette.mossLow).lerp(palette.mossMid, clamp(elevT * 0.8 + patch * 0.35, 0, 1));
    col.lerp(palette.mossHigh, smoothstep(0.45, 0.95, elevT * 0.7 + patch * 0.45));

    // Damp earthy shoreline rim & dark shaded pond bed
    const aboveWater = y - TERRARIUM.waterLevel;
    const shoreMask = 1 - smoothstep(0.0, 0.11, aboveWater);
    col.lerp(palette.shoreWet, shoreMask * 0.88);
    const bedMask = 1 - smoothstep(-0.14, 0.01, aboveWater);
    col.lerp(palette.pondBed, bedMask * 0.9);

    tCol[idx * 3] = col.r;
    tCol[idx * 3 + 1] = col.g;
    tCol[idx * 3 + 2] = col.b;
  };

  writeTopVertex(0, 0, 0);
  for (let rIdx = 1; rIdx <= rings; rIdx++) {
    const frac = rIdx / rings;
    const rad = frac * TERRARIUM.soilRadius;
    for (let sIdxI = 0; sIdxI <= radialSegs; sIdxI++) {
      const angle = (sIdxI / radialSegs) * Math.PI * 2;
      const vi = 1 + (rIdx - 1) * (radialSegs + 1) + sIdxI;
      writeTopVertex(vi, Math.cos(angle) * rad, Math.sin(angle) * rad);
    }
  }

  for (let sIdxI = 0; sIdxI < radialSegs; sIdxI++) {
    tIdx.push(0, 1 + sIdxI + 1, 1 + sIdxI);
  }
  for (let rIdx = 1; rIdx < rings; rIdx++) {
    const rowA = 1 + (rIdx - 1) * (radialSegs + 1);
    const rowB = 1 + rIdx * (radialSegs + 1);
    for (let sIdxI = 0; sIdxI < radialSegs; sIdxI++) {
      tIdx.push(rowA + sIdxI, rowA + sIdxI + 1, rowB + sIdxI);
      tIdx.push(rowA + sIdxI + 1, rowB + sIdxI + 1, rowB + sIdxI);
    }
  }
  topGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  topGeo.setAttribute('uv', new THREE.BufferAttribute(tUv, 2));
  topGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
  topGeo.setIndex(tIdx);
  topGeo.computeVertexNormals();

  const topMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.mossMap,
      bumpMap: textures.mossBump,
      bumpScale: 0.028,
      roughness: 0.93,
      metalness: 0.0,
    })
  );
  wettableMaterials.push({ mat: topMat, baseRoughness: 0.93 });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.receiveShadow = true;
  root.add(topMesh);

  // 4. Submerged smooth dark pebbles & shore gravel inside the pond basin
  const pondPebbleCount = 46;
  const pondPebbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.05,
    })
  );
  const pondPebbles = new THREE.InstancedMesh(pebbleGeo, pondPebbleMat, pondPebbleCount);
  let placedPond = 0;
  for (let attempt = 0; attempt < 260 && placedPond < pondPebbleCount; attempt++) {
    const x = TERRARIUM.pondCenterX + (rng() - 0.5) * 1.9;
    const z = TERRARIUM.pondCenterZ + (rng() - 0.5) * 1.6;
    if (Math.hypot(x, z) > TERRARIUM.soilRadius - 0.14) continue;
    const pd = pondNormalizedDist(x, z);
    if (pd > 1.06) continue;
    const y = groundHeightAt(x, z, biome, seed);
    dummy.position.set(x, y + 0.008, z);
    dummy.rotation.set((rng() - 0.5) * 0.25, rng() * Math.PI * 2, (rng() - 0.5) * 0.25);
    const sc = (pd > 0.72 ? 0.85 : 0.65) + rng() * 0.85;
    dummy.scale.set(sc * 1.1, sc * 0.45, sc);
    dummy.updateMatrix();
    pondPebbles.setMatrixAt(placedPond, dummy.matrix);
    col.setHex(stoneSwatches[Math.floor(rng() * stoneSwatches.length)]);
    col.multiplyScalar(0.58 + rng() * 0.28);
    pondPebbles.setColorAt(placedPond, col);
    placedPond++;
  }
  pondPebbles.count = placedPond;
  pondPebbles.instanceMatrix.needsUpdate = true;
  if (pondPebbles.instanceColor) pondPebbles.instanceColor.needsUpdate = true;
  pondPebbles.receiveShadow = true;
  pondPebbles.computeBoundingSphere();
  root.add(pondPebbles);

  // 5. Reflective animated woodland pond water shader surface with raindrop & click ripples
  const maxRipples = 6;
  const rippleUniformArray: THREE.Vector4[] = [];
  for (let i = 0; i < maxRipples; i++) {
    // xy = world offset from pond center, z = birth time (-10 = inactive), w = amplitude
    rippleUniformArray.push(new THREE.Vector4(0, 0, -10, 0));
  }
  let nextRippleSlot = 0;
  let elapsedRef = 0;
  let rainRippleCooldown = 0;

  const waterGeo = trackGeo(new THREE.CircleGeometry(1.06, 48));
  waterGeo.rotateX(-Math.PI / 2);
  waterGeo.scale(1.05, 1, 0.88);
  // Clip geometry softly inside the glass basin perimeter
  const wPos = waterGeo.attributes.position;
  for (let i = 0; i < wPos.count; i++) {
    const wx = wPos.getX(i) + TERRARIUM.pondCenterX;
    const wz = wPos.getZ(i) + TERRARIUM.pondCenterZ;
    const rr = Math.hypot(wx, wz);
    if (rr > TERRARIUM.soilRadius - 0.03) {
      const scale = (TERRARIUM.soilRadius - 0.03) / rr;
      wPos.setX(i, wx * scale - TERRARIUM.pondCenterX);
      wPos.setZ(i, wz * scale - TERRARIUM.pondCenterZ);
    }
  }
  waterGeo.computeVertexNormals();

  const waterUniforms = {
    uTime: { value: 0 },
    uRain: { value: 0 },
    uDeepColor: { value: palette.waterDeep.clone() },
    uEdgeColor: { value: palette.waterEdge.clone() },
    uSkyTint: { value: new THREE.Color('#c8dce6') },
    uRipples: { value: rippleUniformArray },
  };
  const waterMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: waterUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vLocalXZ = position.xz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRain;
        uniform vec3 uDeepColor;
        uniform vec3 uEdgeColor;
        uniform vec3 uSkyTint;
        uniform vec4 uRipples[6];
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;

        void main() {
          vec2 p = vLocalXZ;
          float waveX = sin(p.x * 16.0 + uTime * 1.45) * 0.015 + cos(p.y * 19.0 - uTime * 1.15) * 0.012;
          float waveZ = cos(p.y * 15.0 + uTime * 1.32) * 0.015 + sin(p.x * 21.0 + uTime * 1.65) * 0.012;
          float ringSpark = 0.0;

          for (int i = 0; i < 6; i++) {
            vec4 rp = uRipples[i];
            float age = uTime - rp.z;
            if (age > 0.0 && age < 1.85) {
              vec2 d = p - rp.xy;
              float dist = length(d);
              float radius = age * 0.62;
              float band = exp(-pow((dist - radius) * 16.0, 2.0));
              float fade = (1.0 - age / 1.85) * rp.w;
              float osc = sin((dist - radius) * 44.0);
              vec2 dir = dist > 0.001 ? d / dist : vec2(1.0, 0.0);
              waveX += dir.x * osc * band * fade * 0.16;
              waveZ += dir.y * osc * band * fade * 0.16;
              ringSpark += max(0.0, osc) * band * fade * 0.42;
            }
          }

          vec3 N = normalize(vec3(waveX * (1.0 + uRain * 0.8), 1.0, waveZ * (1.0 + uRain * 0.8)));
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.3);

          float distCenter = length(p / vec2(0.86, 0.68));
          vec3 bodyCol = mix(uDeepColor, uEdgeColor, smoothstep(0.18, 0.92, distCenter));
          vec3 col = mix(bodyCol, uSkyTint, clamp(0.24 + fresnel * 0.62, 0.0, 0.82));
          col += (uSkyTint * 0.65 + vec3(0.35)) * ringSpark;

          float alpha = clamp(0.84 - smoothstep(0.68, 1.02, distCenter) * 0.14 + fresnel * 0.12, 0.68, 0.94);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  const waterHitMesh = new THREE.Mesh(waterGeo, waterMat);
  waterHitMesh.position.set(TERRARIUM.pondCenterX, TERRARIUM.waterLevel, TERRARIUM.pondCenterZ);
  waterHitMesh.name = 'PondWaterSurface';
  waterHitMesh.renderOrder = 3;
  root.add(waterHitMesh);

  // 6. Velvety pillow cushion moss mounds nestled organically around the bonsai ridge
  const cushionBaseGeo = trackGeo(new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.72));
  const cPos = cushionBaseGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const cx = cPos.getX(i);
    const cy = cPos.getY(i);
    const cz = cPos.getZ(i);
    const wobble = 0.86 + fbm2D(cx * 2.4, cz * 2.4, seed + 303, 2) * 0.24;
    cPos.setXYZ(i, cx * wobble, cy * (0.9 + wobble * 0.14), cz * wobble);
  }
  cushionBaseGeo.computeVertexNormals();
  const cushionMatA = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: palette.mossMid,
      map: textures.mossMap,
      bumpMap: textures.mossBump,
      bumpScale: 0.042,
      roughness: 0.95,
      metalness: 0.0,
      sheen: 0.35,
      sheenRoughness: 0.88,
      sheenColor: palette.cushionB,
    })
  );
  const cushionMatB = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: palette.cushionA,
      map: textures.mossMap,
      bumpMap: textures.mossBump,
      bumpScale: 0.042,
      roughness: 0.93,
      metalness: 0.0,
      sheen: 0.4,
      sheenRoughness: 0.82,
      sheenColor: palette.mossHigh,
    })
  );
  wettableMaterials.push({ mat: cushionMatA, baseRoughness: 0.95 });
  wettableMaterials.push({ mat: cushionMatB, baseRoughness: 0.93 });

  const cushionCount = biome === 'alpine-crag' ? 5 : 10;
  const upVec = new THREE.Vector3(0, 1, 0);
  const normalVec = new THREE.Vector3();

  for (let i = 0; i < cushionCount; i++) {
    const a = rng() * Math.PI * 2;
    const dist = 0.58 + rng() * 1.38;
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist;
    if (pondNormalizedDist(x, z) < 1.15) continue;
    const y = groundHeightAt(x, z, biome, seed);
    if (y < TERRARIUM.waterLevel + 0.09) continue;

    const cushion = new THREE.Mesh(cushionBaseGeo, i % 2 === 0 ? cushionMatA : cushionMatB);
    const sx = 0.22 + rng() * 0.28;
    const sz = sx * (0.76 + rng() * 0.42);
    const sy = 0.11 + rng() * 0.10;
    cushion.scale.set(sx, sy, sz);
    cushion.position.set(x, y - sy * 0.52, z);
    cushion.rotation.y = rng() * Math.PI * 2;
    cushion.receiveShadow = true;
    cushion.castShadow = false;
    root.add(cushion);
  }

  // 7. Composite layered rock outcrop formations with crevice depth & mossy crowns
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.stoneMap,
      bumpMap: textures.stoneBump,
      bumpScale: 0.025,
      roughness: 0.84,
      metalness: 0.04,
      flatShading: true,
    })
  );
  wettableMaterials.push({ mat: rockMat, baseRoughness: 0.84 });

  const outcropAnchors: Array<{ x: number; z: number; scale: number; parts: number }> =
    biome === 'alpine-crag'
      ? [
          { x: -1.18, z: -0.92, scale: 0.56, parts: 4 },
          { x: 0.88, z: -0.96, scale: 0.52, parts: 4 },
          { x: 1.46, z: -0.22, scale: 0.38, parts: 3 },
          { x: -1.48, z: 0.54, scale: 0.42, parts: 3 },
          { x: -0.04, z: -1.36, scale: 0.40, parts: 3 },
          { x: 0.26, z: 0.12, scale: 0.24, parts: 2 },
        ]
      : [
          { x: 0.92, z: -0.92, scale: 0.48, parts: 3 },
          { x: -1.24, z: -0.88, scale: 0.44, parts: 3 },
          { x: 1.44, z: -0.14, scale: 0.32, parts: 2 },
          { x: -1.38, z: 0.62, scale: 0.30, parts: 2 },
          { x: 0.20, z: 0.08, scale: 0.22, parts: 2 },
        ];

  outcropAnchors.forEach((anchor, oi) => {
    const jitterX = anchor.x + (rng() - 0.5) * 0.22;
    const jitterZ = anchor.z + (rng() - 0.5) * 0.22;
    if (Math.hypot(jitterX, jitterZ) > TERRARIUM.soilRadius - 0.42) return;
    if (overlapsAny(jitterX, jitterZ, anchor.scale * 0.55, occupied)) return;

    const cluster = new THREE.Group();
    const cy = groundHeightAt(jitterX, jitterZ, biome, seed);
    cluster.position.set(jitterX, cy - 0.04, jitterZ);

    for (let p = 0; p < anchor.parts; p++) {
      const pr = anchor.scale * (p === 0 ? 1.0 : 0.46 + rng() * 0.36);
      const flat = p === 0 ? 0.66 + rng() * 0.24 : 0.48 + rng() * 0.34;
      const rGeo = trackGeo(buildLayeredRockGeo(pr, flat, seed + oi * 53 + p * 17, palette));
      const rock = new THREE.Mesh(rGeo, rockMat);
      if (p > 0) {
        const pa = (p / (anchor.parts - 1)) * Math.PI * 1.65 + rng() * 0.6;
        const pd = anchor.scale * (0.48 + rng() * 0.32);
        rock.position.set(Math.cos(pa) * pd, -0.02, Math.sin(pa) * pd);
      }
      rock.rotation.set((rng() - 0.5) * 0.24, rng() * Math.PI * 2, (rng() - 0.5) * 0.24);
      rock.castShadow = true;
      rock.receiveShadow = true;
      cluster.add(rock);
    }

    root.add(cluster);
    occupied.push({ x: jitterX, z: jitterZ, r: anchor.scale * 0.88 });
  });

  // 8. Miniature flat granite stepping stones arcing from front-left meadow toward the lantern
  const stepStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: biome === 'alpine-crag' ? 0xa3a198 : 0x7e8078,
      map: textures.stoneMap,
      roughness: 0.78,
      metalness: 0.03,
    })
  );
  wettableMaterials.push({ mat: stepStoneMat, baseRoughness: 0.78 });

  const stepCoords: Array<[number, number, number]> = [
    [-0.96, 1.48, 0.14],
    [-0.58, 1.38, 0.125],
    [-0.22, 1.24, 0.115],
    [0.08, 0.88, 0.11],
  ];
  const stepBaseGeo = trackGeo(new THREE.CylinderGeometry(1, 1.08, 0.055, 9));
  for (const [sx, sz, sr] of stepCoords) {
    const sy = groundHeightAt(sx, sz, biome, seed);
    if (sy < TERRARIUM.waterLevel - 0.02) continue;
    const stone = new THREE.Mesh(stepBaseGeo, stepStoneMat);
    stone.scale.set(sr, 1, sr * (0.76 + rng() * 0.28));
    stone.position.set(sx, sy + 0.004, sz);
    const [nx, ny, nz] = groundNormalAt(sx, sz, biome, seed);
    normalVec.set(nx, ny, nz);
    stone.quaternion.setFromUnitVectors(upVec, normalVec);
    stone.rotateY(rng() * Math.PI);
    stone.receiveShadow = true;
    root.add(stone);
    occupied.push({ x: sx, z: sz, r: sr + 0.08 });
  }

  // 9. Weathered mossy fallen driftwood log resting beside the front-left ridge slope
  const logStart = new THREE.Vector3(-1.32, groundHeightAt(-1.32, 0.05, biome, seed) + 0.02, 0.05);
  const logMid = new THREE.Vector3(-0.78, groundHeightAt(-0.78, 0.62, biome, seed) + 0.055, 0.62);
  const logEnd = new THREE.Vector3(-0.28, groundHeightAt(-0.28, 0.56, biome, seed) + 0.015, 0.56);
  const logCurve = new THREE.CatmullRomCurve3([logStart, logMid, logEnd]);
  const logGeo = trackGeo(new THREE.TubeGeometry(logCurve, 18, 0.072, 9, false));
  // Gently taper driftwood toward one weathered tip
  const lPos = logGeo.attributes.position;
  for (let i = 0; i < lPos.count; i++) {
    const t = Math.floor(i / 10) / 18;
    const center = logCurve.getPointAt(clamp(t, 0, 1));
    const taper = 1.08 - t * 0.48;
    lPos.setXYZ(
      i,
      center.x + (lPos.getX(i) - center.x) * taper,
      center.y + (lPos.getY(i) - center.y) * taper,
      center.z + (lPos.getZ(i) - center.z) * taper
    );
  }
  logGeo.computeVertexNormals();
  const logMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: biome === 'alpine-crag' ? 0x9b9284 : 0x5c4635,
      map: textures.barkMap,
      bumpMap: textures.barkBump,
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.0,
    })
  );
  wettableMaterials.push({ mat: logMat, baseRoughness: 0.9 });
  const logMesh = new THREE.Mesh(logGeo, logMat);
  logMesh.castShadow = true;
  logMesh.receiveShadow = true;
  root.add(logMesh);

  // Tiny bracket shelf fungi perched on the weathered driftwood
  const shelfGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.016, 0.016, 10, 1, false, 0, Math.PI * 1.15));
  const shelfMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd8c39b,
      roughness: 0.65,
      metalness: 0.0,
    })
  );
  for (let i = 0; i < 3; i++) {
    const pt = logCurve.getPointAt(0.32 + i * 0.14);
    const shelf = new THREE.Mesh(shelfGeo, shelfMat);
    shelf.position.set(pt.x + 0.035, pt.y + 0.02 + (i % 2) * 0.018, pt.z + 0.04);
    shelf.scale.setScalar(0.72 + (i === 1 ? 0.35 : 0));
    shelf.rotation.y = 0.5 + i * 0.25;
    root.add(shelf);
  }
  occupied.push({ x: logMid.x, z: logMid.z, r: 0.28 });

  // 10. Composite 7-part carved stone Japanese lantern (tōrō) overlooking the pond
  const lantern = buildStoneLantern(textures, trackGeo, trackMat, wettableMaterials);
  const ly = groundHeightAt(TERRARIUM.lanternX, TERRARIUM.lanternZ, biome, seed);
  lantern.group.position.set(TERRARIUM.lanternX, ly - 0.012, TERRARIUM.lanternZ);
  lantern.group.rotation.y = -0.45;
  root.add(lantern.group);

  const lanternLightPos = new THREE.Vector3(
    TERRARIUM.lanternX,
    ly - 0.012 + lantern.emberLocalY,
    TERRARIUM.lanternZ
  );

  const spawnRipple = (worldX: number, worldZ: number, strength = 1.0) => {
    const slot = rippleUniformArray[nextRippleSlot];
    slot.set(worldX - TERRARIUM.pondCenterX, worldZ - TERRARIUM.pondCenterZ, elapsedRef, strength);
    nextRippleSlot = (nextRippleSlot + 1) % maxRipples;
  };

  const update = (
    time: number,
    dt: number,
    rainStrength: number,
    nightFactor: number,
    skyTint: THREE.Color
  ) => {
    elapsedRef = time;
    waterUniforms.uTime.value = time;
    waterUniforms.uRain.value = rainStrength;
    waterUniforms.uSkyTint.value.copy(skyTint);

    // Occasional ambient water ripple in clear air, brisk raindrop rings during rain & storm
    rainRippleCooldown -= dt;
    if (rainRippleCooldown <= 0) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * 0.62;
      const rx = TERRARIUM.pondCenterX + Math.cos(angle) * dist * TERRARIUM.pondRadiusX;
      const rz = TERRARIUM.pondCenterZ + Math.sin(angle) * dist * TERRARIUM.pondRadiusZ;
      spawnRipple(rx, rz, 0.36 + rainStrength * 0.72);
      rainRippleCooldown = rainStrength > 0.08 ? 0.14 + (1 - rainStrength) * 0.45 : 2.1 + Math.random() * 1.9;
    }

    // Gentle living ember warmth inside the granite lantern at twilight/night
    const flicker = 0.88 + Math.sin(time * 6.3) * 0.07 + Math.sin(time * 13.7 + 1.2) * 0.05;
    lantern.emberMat.emissiveIntensity = (0.14 + nightFactor * 2.85) * flicker;
  };

  return {
    root,
    waterHitMesh,
    occupied,
    lanternLightPos,
    lanternEmberMat: lantern.emberMat,
    wettableMaterials,
    update,
    triggerRipple: (wx, wz) => spawnRipple(wx, wz, 1.35),
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
