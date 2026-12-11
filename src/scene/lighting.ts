import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { clamp, smoothstep } from './math';

export interface LightingSample {
  nightFactor: number;
  dawnDewFactor: number;
  skyLuminance: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  horizonColor: THREE.Color;
  skyTint: THREE.Color;
}

export interface LightingRig {
  update: (
    timeOfDay: number,
    elapsedTime: number,
    overcast: number,
    lightningFlash: number,
    lanternPos: THREE.Vector3,
    mushroomPos: THREE.Vector3,
    mushroomColor: THREE.Color,
    lidLiftOffset: number
  ) => LightingSample;
  dispose: () => void;
}

interface SkyKeyframe {
  hour: number;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  table: THREE.Color;
  keyColor: THREE.Color;
  keyIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  rimColor: THREE.Color;
  rimIntensity: number;
  envIntensity: number;
  exposure: number;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0,
    zenith: new THREE.Color('#070c16'),
    mid: new THREE.Color('#0e1726'),
    horizon: new THREE.Color('#182433'),
    table: new THREE.Color('#3e464f'),
    keyColor: new THREE.Color('#9abbf0'),
    keyIntensity: 0.95,
    hemiSky: new THREE.Color('#3b5578'),
    hemiGround: new THREE.Color('#1b241f'),
    hemiIntensity: 0.56,
    rimColor: new THREE.Color('#7da9e6'),
    rimIntensity: 0.72,
    envIntensity: 0.34,
    exposure: 1.02,
  },
  {
    hour: 5.0,
    zenith: new THREE.Color('#111a2c'),
    mid: new THREE.Color('#273247'),
    horizon: new THREE.Color('#4a4654'),
    table: new THREE.Color('#5a5a5d'),
    keyColor: new THREE.Color('#d9a48f'),
    keyIntensity: 1.15,
    hemiSky: new THREE.Color('#66718a'),
    hemiGround: new THREE.Color('#2a2c26'),
    hemiIntensity: 0.64,
    rimColor: new THREE.Color('#a6b4d6'),
    rimIntensity: 0.68,
    envIntensity: 0.42,
    exposure: 1.05,
  },
  {
    hour: 6.5,
    zenith: new THREE.Color('#557394'),
    mid: new THREE.Color('#a79ca6'),
    horizon: new THREE.Color('#e6bba0'),
    table: new THREE.Color('#cfc7bc'),
    keyColor: new THREE.Color('#ffbe88'),
    keyIntensity: 2.35,
    hemiSky: new THREE.Color('#c7cbd4'),
    hemiGround: new THREE.Color('#5a5446'),
    hemiIntensity: 0.88,
    rimColor: new THREE.Color('#b8d2ec'),
    rimIntensity: 0.78,
    envIntensity: 0.66,
    exposure: 1.08,
  },
  {
    hour: 9.5,
    zenith: new THREE.Color('#7ba0b8'),
    mid: new THREE.Color('#b6cbd4'),
    horizon: new THREE.Color('#e1e4dc'),
    table: new THREE.Color('#d6d5cc'),
    keyColor: new THREE.Color('#fff2da'),
    keyIntensity: 2.75,
    hemiSky: new THREE.Color('#cfe1ea'),
    hemiGround: new THREE.Color('#6b6a58'),
    hemiIntensity: 1.02,
    rimColor: new THREE.Color('#cce2f2'),
    rimIntensity: 0.75,
    envIntensity: 0.78,
    exposure: 1.08,
  },
  {
    hour: 13.5,
    zenith: new THREE.Color('#6e98b6'),
    mid: new THREE.Color('#afc8d6'),
    horizon: new THREE.Color('#dfe4df'),
    table: new THREE.Color('#d4d5ce'),
    keyColor: new THREE.Color('#fff7e8'),
    keyIntensity: 2.85,
    hemiSky: new THREE.Color('#d4e5ef'),
    hemiGround: new THREE.Color('#6d6e5d'),
    hemiIntensity: 1.06,
    rimColor: new THREE.Color('#d2e6f5'),
    rimIntensity: 0.7,
    envIntensity: 0.8,
    exposure: 1.08,
  },
  {
    hour: 17.6,
    zenith: new THREE.Color('#394f75'),
    mid: new THREE.Color('#967c8c'),
    horizon: new THREE.Color('#e8b08a'),
    table: new THREE.Color('#d2c2b2'),
    keyColor: new THREE.Color('#ffa866'),
    keyIntensity: 2.45,
    hemiSky: new THREE.Color('#c2a9b4'),
    hemiGround: new THREE.Color('#534739'),
    hemiIntensity: 0.88,
    rimColor: new THREE.Color('#a4bfe0'),
    rimIntensity: 0.85,
    envIntensity: 0.64,
    exposure: 1.06,
  },
  {
    hour: 19.6,
    zenith: new THREE.Color('#131e33'),
    mid: new THREE.Color('#2c324a'),
    horizon: new THREE.Color('#5c4a55'),
    table: new THREE.Color('#5a5b62'),
    keyColor: new THREE.Color('#c4a4cc'),
    keyIntensity: 1.18,
    hemiSky: new THREE.Color('#566380'),
    hemiGround: new THREE.Color('#242824'),
    hemiIntensity: 0.62,
    rimColor: new THREE.Color('#83a4d4'),
    rimIntensity: 0.76,
    envIntensity: 0.42,
    exposure: 1.04,
  },
  {
    hour: 24,
    zenith: new THREE.Color('#070c16'),
    mid: new THREE.Color('#0e1726'),
    horizon: new THREE.Color('#182433'),
    table: new THREE.Color('#3e464f'),
    keyColor: new THREE.Color('#9abbf0'),
    keyIntensity: 0.95,
    hemiSky: new THREE.Color('#3b5578'),
    hemiGround: new THREE.Color('#1b241f'),
    hemiIntensity: 0.56,
    rimColor: new THREE.Color('#7da9e6'),
    rimIntensity: 0.72,
    envIntensity: 0.34,
    exposure: 1.02,
  },
];

// Reusable scratch colors to prevent per-frame GC allocations
const _zenith = new THREE.Color();
const _mid = new THREE.Color();
const _horizon = new THREE.Color();
const _table = new THREE.Color();
const _keyCol = new THREE.Color();
const _hemiSky = new THREE.Color();
const _hemiGround = new THREE.Color();
const _rimCol = new THREE.Color();
const _overcastZenith = new THREE.Color('#4d5a63');
const _overcastHorizon = new THREE.Color('#7c888e');
const _overcastNightZ = new THREE.Color('#090e14');
const _overcastNightH = new THREE.Color('#1a2229');
const _stormTint = new THREE.Color('#dbeaff');
const _tmpColor = new THREE.Color();

export function createLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  tableMaterial: THREE.MeshStandardMaterial,
  isSoftwareGl: boolean
): LightingRig {
  // Zero-dependency procedural studio environment map on every device
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRt = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRt.texture;
  scene.environmentIntensity = 0.78;
  pmrem.dispose();

  const fog = new THREE.FogExp2('#dfe4dc', 0.048);
  scene.fog = fog;
  const bgColor = new THREE.Color('#dfe4dc');
  scene.background = bgColor;

  // Seamless procedural atmospheric sky cyclorama sphere with starfield and celestial halo
  const skyGeo = new THREE.SphereGeometry(52, 36, 22);
  const skyUniforms = {
    uZenith: { value: new THREE.Color('#7ba0b8') },
    uMid: { value: new THREE.Color('#b6cbd4') },
    uHorizon: { value: new THREE.Color('#e1e4dc') },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uSunColor: { value: new THREE.Color('#fff2da') },
    uStarVisibility: { value: 0.0 },
    uTime: { value: 0.0 },
    uFlash: { value: 0.0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStarVisibility;
      uniform float uTime;
      uniform float uFlash;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.34, h));
        col = mix(col, uZenith, smoothstep(0.26, 0.88, h));

        // Soft diffused sun / moon atmospheric corona
        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunAmt, 10.0) * 0.24;
        col += uSunColor * pow(sunAmt, 140.0) * 0.75;

        // Crisp subtle procedural twinkling starfield on clear twilight/night sky
        if (uStarVisibility > 0.01 && h > 0.06) {
          vec2 starUv = vec2(atan(d.z, d.x) * 38.0, asin(clamp(d.y, -1.0, 1.0)) * 76.0);
          vec2 cell = floor(starUv);
          vec2 f = fract(starUv) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.968) {
            vec2 off = vec2(hash21(cell + 13.7) - 0.5, hash21(cell + 29.1) - 0.5) * 0.55;
            float dist = length(f - off);
            float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + rnd * 3.4) + rnd * 80.0);
            float star = smoothstep(0.16, 0.02, dist) * twinkle * uStarVisibility * smoothstep(0.06, 0.28, h);
            col += vec3(0.88, 0.93, 1.0) * star * 0.85;
          }
        }

        // Brief ambient sky brightening during storm lightning
        col = mix(col, vec3(0.84, 0.91, 1.0), clamp(uFlash * 0.58, 0.0, 0.65));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  // 1. Primary orbiting Sun / Moon shadow-casting key light (only shadow caster in scene)
  const keyLight = new THREE.DirectionalLight('#fff2da', 2.75);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 26.0;
  const bound = 4.6;
  keyLight.shadow.camera.left = -bound;
  keyLight.shadow.camera.right = bound;
  keyLight.shadow.camera.top = bound;
  keyLight.shadow.camera.bottom = -bound;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.022;
  keyLight.shadow.radius = 3.0;
  keyLight.target.position.set(0, 1.45, 0);
  scene.add(keyLight);
  scene.add(keyLight.target);

  // 2. Balanced sky / warm-ground bounce hemisphere fill light
  const hemiLight = new THREE.HemisphereLight('#cfe1ea', '#6b6a58', 1.02);
  hemiLight.position.set(0, 18, 0);
  scene.add(hemiLight);

  // 3. Cool silhouette separation rim backlight
  const rimLight = new THREE.DirectionalLight('#cce2f2', 0.75);
  rimLight.position.set(-6.5, 5.2, -5.8);
  scene.add(rimLight);

  // Studio softbox reflection strips for elongated vertical specular glints on glass/brass (GPU only)
  const softboxes: THREE.RectAreaLight[] = [];
  if (!isSoftwareGl) {
    RectAreaLightUniformsLib.init();
    const softLeft = new THREE.RectAreaLight('#eef6ff', 3.4, 1.6, 5.4);
    softLeft.position.set(-5.8, 3.6, 3.2);
    softLeft.lookAt(0, 2.2, 0);
    scene.add(softLeft);
    softboxes.push(softLeft);

    const softRight = new THREE.RectAreaLight('#fff4e2', 2.6, 1.4, 4.8);
    softRight.position.set(6.0, 3.8, -2.0);
    softRight.lookAt(0, 2.2, 0);
    scene.add(softRight);
    softboxes.push(softRight);
  }

  // Nocturnal concealed canopy micro grow-light halo illumination inside the bell crown
  const growLight = new THREE.PointLight('#ffd694', 0, 7.2, 1.7);
  growLight.position.set(0, 4.32, 0);
  scene.add(growLight);

  // Tiny warm hearth-flicker ember glow emanating from inside the carved granite lantern
  const lanternLight = new THREE.PointLight('#ffa23e', 0, 2.9, 1.9);
  scene.add(lanternLight);

  // Subtle emerald-teal/amber bioluminescence lifting the moss directly beside the mushrooms at night
  const mushroomLight = new THREE.PointLight('#6cf2be', 0, 1.95, 2.0);
  scene.add(mushroomLight);

  const sampleOut: LightingSample = {
    nightFactor: 0,
    dawnDewFactor: 0,
    skyLuminance: 0.65,
    sunDir: new THREE.Vector3(0.5, 0.7, 0.5).normalize(),
    sunColor: new THREE.Color('#fff2da'),
    horizonColor: new THREE.Color('#e1e4dc'),
    skyTint: new THREE.Color('#b6cbd4'),
  };

  const update = (
    timeOfDay: number,
    elapsedTime: number,
    overcast: number,
    lightningFlash: number,
    lanternPos: THREE.Vector3,
    mushroomPos: THREE.Vector3,
    mushroomColor: THREE.Color,
    lidLiftOffset: number
  ): LightingSample => {
    const h = ((timeOfDay % 24) + 24) % 24;
    let kfA = KEYFRAMES[0];
    let kfB = KEYFRAMES[1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        kfA = KEYFRAMES[i];
        kfB = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.0001, kfB.hour - kfA.hour);
    const rawT = (h - kfA.hour) / span;
    const t = rawT * rawT * (3 - 2 * rawT);

    _zenith.copy(kfA.zenith).lerp(kfB.zenith, t);
    _mid.copy(kfA.mid).lerp(kfB.mid, t);
    _horizon.copy(kfA.horizon).lerp(kfB.horizon, t);
    _table.copy(kfA.table).lerp(kfB.table, t);
    _keyCol.copy(kfA.keyColor).lerp(kfB.keyColor, t);
    _hemiSky.copy(kfA.hemiSky).lerp(kfB.hemiSky, t);
    _hemiGround.copy(kfA.hemiGround).lerp(kfB.hemiGround, t);
    _rimCol.copy(kfA.rimColor).lerp(kfB.rimColor, t);

    let keyInt = THREE.MathUtils.lerp(kfA.keyIntensity, kfB.keyIntensity, t);
    let hemiInt = THREE.MathUtils.lerp(kfA.hemiIntensity, kfB.hemiIntensity, t);
    const rimInt = THREE.MathUtils.lerp(kfA.rimIntensity, kfB.rimIntensity, t);
    const envInt = THREE.MathUtils.lerp(kfA.envIntensity, kfB.envIntensity, t);
    const exposure = THREE.MathUtils.lerp(kfA.exposure, kfB.exposure, t);

    // Night factor: 0 full daylight, 1 deep night
    const dayAmount = smoothstep(5.4, 7.6, h) * (1 - smoothstep(17.1, 19.8, h));
    const nightFactor = 1 - dayAmount;

    // Gentle dawn condensation bonus around 05:00 – 08:30
    const dawnDewFactor = Math.exp(-Math.pow((h - 6.6) / 1.75, 2));

    // Weather overcast cooling & softening
    if (overcast > 0.001) {
      const targetZ = _tmpColor.copy(_overcastZenith).lerp(_overcastNightZ, nightFactor);
      _zenith.lerp(targetZ, overcast * 0.72);
      const targetH = _tmpColor.copy(_overcastHorizon).lerp(_overcastNightH, nightFactor);
      _horizon.lerp(targetH, overcast * 0.76);
      _mid.copy(_horizon).lerp(_zenith, 0.45);
      _table.lerp(targetH, overcast * 0.34);
      _keyCol.lerp(_stormTint, overcast * 0.45);
      _hemiSky.lerp(targetH, overcast * 0.48);
      keyInt *= 1 - overcast * 0.48;
      hemiInt *= 1 - overcast * 0.14;
    }

    // Orbit celestial light arc (sun arcs east -> high south-front -> west; moon repeats softly at night)
    const isDayArc = h >= 5.5 && h <= 19.2;
    const arcPhase = isDayArc
      ? (h - 5.5) / (19.2 - 5.5)
      : h > 19.2
        ? (h - 19.2) / (24 - 19.2 + 5.5)
        : (h + 24 - 19.2) / (24 - 19.2 + 5.5);

    const azimuth = THREE.MathUtils.lerp(Math.PI * 0.78, -Math.PI * 0.22, arcPhase);
    const elevation = Math.sin(clamp(arcPhase, 0.04, 0.96) * Math.PI) * 0.96 + 0.22;
    const dist = 10.5;
    keyLight.position.set(
      Math.cos(azimuth) * Math.cos(elevation) * dist,
      Math.sin(elevation) * dist + 1.1,
      Math.sin(azimuth) * Math.cos(elevation) * dist
    );
    sampleOut.sunDir.copy(keyLight.position).normalize();

    if (lightningFlash > 0.005) {
      _keyCol.lerp(_stormTint, clamp(lightningFlash * 0.85, 0, 1));
      keyInt += lightningFlash * 4.4;
      hemiInt += lightningFlash * 1.45;
    }

    keyLight.color.copy(_keyCol);
    keyLight.intensity = keyInt;
    hemiLight.color.copy(_hemiSky);
    hemiLight.groundColor.copy(_hemiGround);
    hemiLight.intensity = hemiInt;
    rimLight.color.copy(_rimCol);
    rimLight.intensity = rimInt + lightningFlash * 2.1;

    scene.environmentIntensity = envInt * (1 - overcast * 0.24) + lightningFlash * 0.35;
    renderer.toneMappingExposure = exposure;

    if (softboxes.length === 2) {
      const sbScale = (1 - nightFactor * 0.68) * (1 - overcast * 0.32);
      softboxes[0].intensity = 3.2 * sbScale;
      softboxes[1].intensity = 2.4 * sbScale;
    }

    // Smooth atmospheric interior illumination as darkness falls
    growLight.position.y = 4.3 + lidLiftOffset;
    growLight.intensity = nightFactor * 5.2;

    const flicker = 0.88 + Math.sin(elapsedTime * 6.3) * 0.07 + Math.sin(elapsedTime * 13.7 + 1.2) * 0.05;
    lanternLight.position.copy(lanternPos);
    lanternLight.position.y += 0.04;
    lanternLight.intensity = nightFactor * 2.65 * flicker;

    mushroomLight.position.copy(mushroomPos);
    mushroomLight.color.copy(mushroomColor);
    mushroomLight.intensity = nightFactor * 1.35 * (0.9 + Math.sin(elapsedTime * 1.8) * 0.1);

    // Sync sky dome, fog, background, and honed limestone plinth
    skyUniforms.uZenith.value.copy(_zenith);
    skyUniforms.uMid.value.copy(_mid);
    skyUniforms.uHorizon.value.copy(_horizon);
    skyUniforms.uSunDir.value.copy(sampleOut.sunDir);
    skyUniforms.uSunColor.value.copy(_keyCol);
    skyUniforms.uStarVisibility.value = smoothstep(0.45, 0.92, nightFactor) * (1 - overcast * 0.88);
    skyUniforms.uTime.value = elapsedTime;
    skyUniforms.uFlash.value = lightningFlash;

    fog.color.copy(_horizon);
    fog.density = 0.046 + overcast * 0.018;
    bgColor.copy(_horizon);
    tableMaterial.color.copy(_table);

    // Perceived sRGB luminance at the elevation directly behind the top-left wordmark
    const toSrgb = (v: number) => Math.pow(clamp(v, 0, 1), 1 / 2.2);
    const midLum = toSrgb(_mid.r) * 0.299 + toSrgb(_mid.g) * 0.587 + toSrgb(_mid.b) * 0.114;
    const horizonLum =
      toSrgb(_horizon.r) * 0.299 + toSrgb(_horizon.g) * 0.587 + toSrgb(_horizon.b) * 0.114;

    sampleOut.nightFactor = nightFactor;
    sampleOut.dawnDewFactor = dawnDewFactor;
    sampleOut.skyLuminance = midLum * 0.65 + horizonLum * 0.35;
    sampleOut.sunColor.copy(_keyCol);
    sampleOut.horizonColor.copy(_horizon);
    sampleOut.skyTint.copy(_mid);
    return sampleOut;
  };

  return {
    update,
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      envRt.dispose();
    },
  };
}
