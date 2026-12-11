import * as THREE from 'three';
import type { BiomeId, WeatherId } from '../types';
import { clamp, createRng, domeRadiusAtY, groundHeightAt, TERRARIUM } from './math';
import type { ProceduralTextureSet } from './textures';

export interface WeatherSnapshot {
  overcast: number;
  rainStrength: number;
  mistStrength: number;
  windStrength: number;
  wetness: number;
  humidity: number;
  lightningFlash: number;
  thunderTriggered: boolean;
}

export interface WeatherSystem {
  root: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    targetWeather: WeatherId,
    biome: BiomeId,
    seed: number,
    nightFactor: number,
    dawnDewFactor: number,
    lidOpenFactor: number,
    skyTint: THREE.Color
  ) => WeatherSnapshot;
  dispose: () => void;
}

interface WeatherProfile {
  overcast: number;
  rain: number;
  mist: number;
  wind: number;
  humidity: number;
}

const WEATHER_PROFILES: Record<WeatherId, WeatherProfile> = {
  clear: { overcast: 0.0, rain: 0.0, mist: 0.04, wind: 0.22, humidity: 0.09 },
  mist: { overcast: 0.42, rain: 0.0, mist: 0.92, wind: 0.34, humidity: 0.72 },
  rain: { overcast: 0.68, rain: 0.68, mist: 0.46, wind: 0.62, humidity: 0.84 },
  storm: { overcast: 0.94, rain: 1.0, mist: 0.66, wind: 1.0, humidity: 0.96 },
};

const _dummy = new THREE.Object3D();
const _rainHighlight = new THREE.Color('#edf6ff');

export function createWeatherSystem(textures: ProceduralTextureSet): WeatherSystem {
  const root = new THREE.Group();
  root.name = 'TerrariumWeather';
  const rng = createRng(6061);

  // Smoothly damped state values
  let overcast = 0;
  let rainStrength = 0;
  let mistStrength = 0.04;
  let windStrength = 0.22;
  let wetness = 0.08;
  let humidity = 0.12;
  let nextLightningTimer = 2.6;
  let flashTimer = -1;

  // =========================================================================
  // 1. INTERIOR DOME-BOUNDED RAIN STREAKS (LineSegments, zero GC in tick)
  // =========================================================================
  const dropCount = 340;
  const dropX = new Float32Array(dropCount);
  const dropY = new Float32Array(dropCount);
  const dropZ = new Float32Array(dropCount);
  const dropSpeed = new Float32Array(dropCount);
  const dropFloor = new Float32Array(dropCount);
  const dropLen = new Float32Array(dropCount);
  const rainPositions = new Float32Array(dropCount * 2 * 3);

  const respawnDrop = (i: number, randomHeight: boolean, biome: BiomeId, seed: number) => {
    const startY = randomHeight ? 1.15 + Math.random() * 2.95 : 3.25 + Math.random() * 0.92;
    const maxR = Math.max(0.28, domeRadiusAtY(startY) - 0.26);
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * maxR;
    dropX[i] = Math.cos(a) * r;
    dropZ[i] = Math.sin(a) * r;
    dropY[i] = startY;
    dropSpeed[i] = 3.6 + Math.random() * 2.2;
    dropLen[i] = 0.22 + Math.random() * 0.20;
    dropFloor[i] = Math.max(TERRARIUM.waterLevel + 0.01, groundHeightAt(dropX[i], dropZ[i], biome, seed) + 0.02);
  };

  for (let i = 0; i < dropCount; i++) {
    respawnDrop(i, true, 'cloud-forest', 101);
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#dcebf5'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.renderOrder = 4;
  root.add(rainLines);

  // =========================================================================
  // 2. TINY SURFACE RAIN SPLASH RINGS (InstancedMesh)
  // =========================================================================
  const splashCount = 26;
  const splashGeo = new THREE.RingGeometry(0.018, 0.026, 14);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#e3f0f7'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, splashCount);
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 4;
  const splashX = new Float32Array(splashCount);
  const splashY = new Float32Array(splashCount);
  const splashZ = new Float32Array(splashCount);
  const splashAge = new Float32Array(splashCount).fill(10);
  let nextSplash = 0;
  for (let i = 0; i < splashCount; i++) {
    _dummy.scale.setScalar(0.0001);
    _dummy.updateMatrix();
    splashMesh.setMatrixAt(i, _dummy.matrix);
  }
  splashMesh.instanceMatrix.needsUpdate = true;
  root.add(splashMesh);

  // =========================================================================
  // 3. SOFT DRIFTING INTERIOR MIST & CANOPY CLOUD WISPS (Sprites)
  // =========================================================================
  interface MistWisp {
    sprite: THREE.Sprite;
    baseRadius: number;
    baseY: number;
    angle: number;
    speed: number;
    scale: number;
    layer: 'low' | 'upper';
  }
  const mistMatLow = new THREE.SpriteMaterial({
    map: textures.mistMap,
    color: new THREE.Color('#e8f0ed'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const mistMatUpper = new THREE.SpriteMaterial({
    map: textures.mistMap,
    color: new THREE.Color('#dce5eb'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const wisps: MistWisp[] = [];
  for (let i = 0; i < 18; i++) {
    const isUpper = i >= 9;
    const baseY = isUpper ? 3.22 + rng() * 0.72 : 1.18 + rng() * 0.62;
    const maxR = Math.max(0.2, domeRadiusAtY(baseY) - (isUpper ? 0.68 : 0.78));
    const scale = isUpper ? 1.15 + rng() * 0.58 : 1.25 + rng() * 0.62;
    const sprite = new THREE.Sprite(isUpper ? mistMatUpper : mistMatLow);
    sprite.scale.set(scale * 1.38, scale * 0.56, 1);
    sprite.renderOrder = 5;
    root.add(sprite);
    wisps.push({
      sprite,
      baseRadius: Math.sqrt(rng()) * maxR,
      baseY,
      angle: rng() * Math.PI * 2,
      speed: (isUpper ? 0.14 : 0.10) * (0.65 + rng() * 0.7) * (rng() > 0.5 ? 1 : -1),
      scale,
      layer: isUpper ? 'upper' : 'low',
    });
  }

  // =========================================================================
  // 4. FLOATING SUNBEAM MOTES (DAY) -> WARM PULSING FIREFLIES (NIGHT)
  // =========================================================================
  const moteCount = 42;
  const moteBase = new Float32Array(moteCount * 3);
  const motePhase = new Float32Array(moteCount);
  const moteSize = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    const y = 1.25 + rng() * 2.55;
    const r = Math.sqrt(rng()) * (domeRadiusAtY(y) - 0.42);
    const a = rng() * Math.PI * 2;
    moteBase[i * 3] = Math.cos(a) * r;
    moteBase[i * 3 + 1] = y;
    moteBase[i * 3 + 2] = Math.sin(a) * r;
    motePhase[i] = rng() * Math.PI * 2;
    moteSize[i] = 0.65 + rng() * 0.9;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(moteBase, 3));
  moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
  moteGeo.setAttribute('aSize', new THREE.BufferAttribute(moteSize, 1));

  const moteUniforms = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uCalm: { value: 1 },
    uDayColor: { value: new THREE.Color('#fff4cf') },
    uNightColor: { value: new THREE.Color('#e3ff82') },
  };
  const moteMat = new THREE.ShaderMaterial({
    uniforms: moteUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uNight;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float t = uTime * (0.42 + uNight * 0.35) + aPhase;
        p.x += sin(t * 1.13 + aPhase) * 0.16;
        p.y += sin(t * 0.87 + aPhase * 1.7) * 0.13;
        p.z += cos(t * 0.97 + aPhase * 0.6) * 0.16;

        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float basePx = mix(22.0, 44.0, uNight) * aSize;
        gl_PointSize = clamp(basePx / max(-mvPos.z, 1.2), 2.5, 18.0);
        gl_Position = projectionMatrix * mvPos;

        float dayGlow = 0.28 + 0.22 * sin(t * 1.4);
        float pulse = pow(0.5 + 0.5 * sin(uTime * 2.3 + aPhase * 3.1), 2.8);
        float nightGlow = 0.12 + 0.88 * pulse;
        vAlpha = mix(dayGlow, nightGlow, uNight);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      uniform float uCalm;
      uniform vec3 uDayColor;
      uniform vec3 uNightColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 4.8);
        vec3 col = mix(uDayColor, uNightColor, uNight);
        gl_FragColor = vec4(col, core * vAlpha * uCalm);
      }
    `,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.renderOrder = 6;
  root.add(motes);

  const snapshot: WeatherSnapshot = {
    overcast: 0,
    rainStrength: 0,
    mistStrength: 0.04,
    windStrength: 0.22,
    wetness: 0.08,
    humidity: 0.12,
    lightningFlash: 0,
    thunderTriggered: false,
  };

  const update = (
    dt: number,
    elapsed: number,
    targetWeather: WeatherId,
    biome: BiomeId,
    seed: number,
    nightFactor: number,
    dawnDewFactor: number,
    lidOpenFactor: number,
    skyTint: THREE.Color
  ): WeatherSnapshot => {
    const profile = WEATHER_PROFILES[targetWeather];
    const k = 1 - Math.exp(-2.4 * dt);

    overcast += (profile.overcast - overcast) * k;
    rainStrength += (profile.rain - rainStrength) * k;
    mistStrength += (profile.mist - mistStrength) * k;
    windStrength += (profile.wind - windStrength) * k;

    const targetHumidity = clamp(
      (profile.humidity + dawnDewFactor * 0.26) * (1 - lidOpenFactor * 0.45),
      0,
      0.98
    );
    humidity += (targetHumidity - humidity) * (1 - Math.exp(-1.5 * dt));

    const targetWetness = clamp(profile.rain * 0.9 + profile.mist * 0.35 + dawnDewFactor * 0.18, 0.05, 1.0);
    wetness += (targetWetness - wetness) * (1 - Math.exp(-1.2 * dt));

    // Storm double-pulse lightning flash timing
    let thunderTriggered = false;
    let lightningFlash = 0;
    if (targetWeather === 'storm' && rainStrength > 0.72) {
      nextLightningTimer -= dt;
      if (nextLightningTimer <= 0) {
        flashTimer = 0;
        nextLightningTimer = 4.2 + Math.random() * 5.2;
        thunderTriggered = true;
      }
    }
    if (flashTimer >= 0) {
      flashTimer += dt;
      if (flashTimer < 0.08) {
        lightningFlash = 1.0 - flashTimer / 0.08;
      } else if (flashTimer > 0.14 && flashTimer < 0.29) {
        lightningFlash = (1.0 - (flashTimer - 0.14) / 0.15) * 0.72;
      } else if (flashTimer > 0.34) {
        flashTimer = -1;
      }
    }

    // Update falling rain streaks contained inside bell profile
    const activeDrops = Math.floor(dropCount * clamp(rainStrength, 0, 1));
    rainLines.visible = activeDrops > 2;
    if (rainLines.visible) {
      const slantX = (0.14 + windStrength * 0.34) * dt;
      const slantZ = (0.06 + windStrength * 0.12) * dt;
      const posAttr = rainGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const speedMult = 0.78 + rainStrength * 0.45;

      for (let i = 0; i < dropCount; i++) {
        const base = i * 6;
        if (i >= activeDrops) {
          arr[base + 1] = -20;
          arr[base + 4] = -20;
          continue;
        }
        dropY[i] -= dropSpeed[i] * speedMult * dt;
        dropX[i] += slantX;
        dropZ[i] += slantZ;

        const maxR = domeRadiusAtY(dropY[i]) - 0.14;
        if (dropY[i] <= dropFloor[i] || Math.hypot(dropX[i], dropZ[i]) > maxR) {
          if (dropY[i] <= dropFloor[i] && Math.random() < 0.38) {
            splashX[nextSplash] = dropX[i];
            splashY[nextSplash] = dropFloor[i] + 0.008;
            splashZ[nextSplash] = dropZ[i];
            splashAge[nextSplash] = 0;
            nextSplash = (nextSplash + 1) % splashCount;
          }
          respawnDrop(i, false, biome, seed);
        }

        const len = dropLen[i] * (0.8 + rainStrength * 0.48);
        const dx = (0.012 + windStrength * 0.025) * (len / 0.2);
        arr[base] = dropX[i];
        arr[base + 1] = dropY[i];
        arr[base + 2] = dropZ[i];
        arr[base + 3] = dropX[i] - dx;
        arr[base + 4] = dropY[i] + len;
        arr[base + 5] = dropZ[i] - dx * 0.35;
      }
      posAttr.needsUpdate = true;
      rainMat.opacity = clamp(rainStrength * (0.72 - nightFactor * 0.12) + lightningFlash * 0.3, 0, 0.88);
      rainMat.color.copy(skyTint).lerp(_rainHighlight, 0.78);
    }

    // Update surface raindrop splashes
    splashMesh.visible = rainStrength > 0.04;
    if (splashMesh.visible) {
      let dirty = false;
      for (let i = 0; i < splashCount; i++) {
        if (splashAge[i] < 0.34) {
          splashAge[i] += dt;
          const p = clamp(splashAge[i] / 0.34, 0, 1);
          const sc = 0.55 + p * 2.25;
          _dummy.position.set(splashX[i], splashY[i], splashZ[i]);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.setScalar(p >= 1 ? 0.0001 : sc * (1 - p * 0.35));
          _dummy.updateMatrix();
          splashMesh.setMatrixAt(i, _dummy.matrix);
          dirty = true;
        }
      }
      if (dirty) splashMesh.instanceMatrix.needsUpdate = true;
      splashMat.opacity = rainStrength * 0.42;
    }

    // Update soft drifting interior mist & upper rain-cloud cushion
    const lowOpacity = clamp(mistStrength * (0.44 - lidOpenFactor * 0.14) + dawnDewFactor * 0.06, 0, 0.48);
    const upperOpacity = clamp((mistStrength * 0.34 + rainStrength * 0.32) * (1 - lidOpenFactor * 0.25), 0, 0.46);
    mistMatLow.opacity = lowOpacity;
    mistMatUpper.opacity = upperOpacity;
    const mistVisible = lowOpacity > 0.012 || upperOpacity > 0.012;
    for (let i = 0; i < wisps.length; i++) {
      const w = wisps[i];
      w.sprite.visible = mistVisible;
      if (!mistVisible) continue;
      const a = w.angle + elapsed * w.speed * (0.75 + windStrength * 0.55);
      const lift = w.layer === 'upper' ? lidOpenFactor * 0.35 : 0;
      const y = w.baseY + lift + Math.sin(elapsed * 0.55 + i) * 0.07;
      w.sprite.position.set(Math.cos(a) * w.baseRadius, y, Math.sin(a) * w.baseRadius);
    }
    mistMatLow.color.setRGB(
      THREE.MathUtils.lerp(skyTint.r, 0.94, 0.45) * (1 - nightFactor * 0.38),
      THREE.MathUtils.lerp(skyTint.g, 0.96, 0.45) * (1 - nightFactor * 0.34),
      THREE.MathUtils.lerp(skyTint.b, 0.95, 0.45) * (1 - nightFactor * 0.25)
    );
    mistMatUpper.color.setRGB(
      mistMatLow.color.r * (1 - overcast * 0.22) + lightningFlash * 0.35,
      mistMatLow.color.g * (1 - overcast * 0.2) + lightningFlash * 0.38,
      mistMatLow.color.b * (1 - overcast * 0.14) + lightningFlash * 0.44
    );

    // Sunbeam pollen motes by day, fireflies by night (retreat softly in heavy downpour)
    moteUniforms.uTime.value = elapsed;
    moteUniforms.uNight.value = nightFactor;
    moteUniforms.uCalm.value = clamp(1 - rainStrength * 0.78, 0.12, 1.0);

    snapshot.overcast = overcast;
    snapshot.rainStrength = rainStrength;
    snapshot.mistStrength = mistStrength;
    snapshot.windStrength = windStrength;
    snapshot.wetness = wetness;
    snapshot.humidity = humidity;
    snapshot.lightningFlash = lightningFlash;
    snapshot.thunderTriggered = thunderTriggered;
    return snapshot;
  };

  return {
    root,
    update,
    dispose: () => {
      rainGeo.dispose();
      rainMat.dispose();
      splashGeo.dispose();
      splashMat.dispose();
      mistMatLow.dispose();
      mistMatUpper.dispose();
      moteGeo.dispose();
      moteMat.dispose();
    },
  };
}
