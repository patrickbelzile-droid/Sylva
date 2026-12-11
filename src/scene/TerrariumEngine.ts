import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  CAMERA_PRESETS,
  type BiomeId,
  type CameraPresetId,
  type TerrariumSettings,
} from '../types';
import { TerrariumAudio } from './audio';
import { createFlora, type FloraRig } from './flora';
import { createLighting, type LightingRig } from './lighting';
import { createTerrain, type TerrainRig } from './terrain';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { createVessel, type VesselRig } from './vessel';
import { createWeatherSystem, type WeatherSystem } from './weather';

export interface EngineCallbacks {
  onTimeSync: (timeOfDay: number) => void;
  onLightSkyChange: (isLightSky: boolean) => void;
  onToggleLid: () => void;
  onCameraPresetCleared: () => void;
  onContextLost: (lost: boolean) => void;
}

// Module-scoped scratch objects to prevent per-frame garbage collection
const _ndc = new THREE.Vector2();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlPos = new THREE.Vector3();
const _glassRimTint = new THREE.Color('#c8ebe1');

function detectSoftwareWebGL(): boolean {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class TerrariumEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private textures: ProceduralTextureSet;
  private vessel: VesselRig;
  private lighting: LightingRig;
  private weather: WeatherSystem;
  private terrain: TerrainRig;
  private flora: FloraRig;
  private audio: TerrariumAudio;
  private raycaster = new THREE.Raycaster();
  private callbacks: EngineCallbacks;
  private settings: TerrariumSettings;
  private currentBiome: BiomeId;
  private currentSeed: number;
  private isSoftwareGl: boolean;
  private reducedMotion: boolean;

  private frameId = 0;
  private destroyed = false;
  private contextLost = false;
  private lastNow = 0;
  private elapsedTime = 0;
  private lidLift = 0;
  private lastClockPush = 0;
  private lastHoverCheck = 0;
  private isLightSky = true;
  private lastNightFactor = 0;

  private pointerDownX = 0;
  private pointerDownY = 0;
  private isTransitioningCam = false;

  constructor(
    container: HTMLElement,
    initialSettings: TerrariumSettings,
    callbacks: EngineCallbacks,
    reducedMotion: boolean
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.currentBiome = initialSettings.biome;
    this.currentSeed = initialSettings.seed;
    this.callbacks = callbacks;
    this.reducedMotion = reducedMotion;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.setAttribute('aria-label', 'Interactive 3D glass botanical terrarium');
    container.appendChild(canvas);

    this.scene = new THREE.Scene();

    const overview = CAMERA_PRESETS[0];
    this.camera = new THREE.PerspectiveCamera(39, width / height, 0.12, 120);
    this.camera.position.set(overview.position[0], overview.position[1], overview.position[2]);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(overview.target[0], overview.target[1], overview.target[2]);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.055;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.9;
    this.controls.maxDistance = 16.5;
    this.controls.minPolarAngle = 0.16;
    this.controls.maxPolarAngle = Math.PI * 0.486;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.update();

    this.controls.addEventListener('start', this.handleControlStart);

    // Build shared procedural asset layers
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.vessel = createVessel(this.textures);
    this.scene.add(this.vessel.root);

    this.lighting = createLighting(
      this.scene,
      this.renderer,
      this.vessel.tableMaterial,
      this.isSoftwareGl
    );

    this.terrain = createTerrain(this.currentBiome, this.currentSeed, this.textures);
    this.scene.add(this.terrain.root);

    this.flora = createFlora(
      this.currentBiome,
      this.currentSeed,
      this.textures,
      this.terrain.occupied
    );
    this.scene.add(this.flora.root);

    this.weather = createWeatherSystem(this.textures);
    this.scene.add(this.weather.root);

    this.audio = new TerrariumAudio();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind listeners
    window.addEventListener('resize', this.handleResize);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.lastNow = performance.now();
    this.tick();
  }

  public updateSettings(next: TerrariumSettings): void {
    const needsRebuild = next.biome !== this.currentBiome || next.seed !== this.currentSeed;
    const audioChanged = next.audioEnabled !== this.settings.audioEnabled;
    this.settings = { ...next };

    if (audioChanged) {
      this.audio.setEnabled(next.audioEnabled);
    }

    if (needsRebuild) {
      this.currentBiome = next.biome;
      this.currentSeed = next.seed;
      this.rebuildGarden();
    }
  }

  public setCameraPreset(presetId: CameraPresetId): void {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    _targetCamPos.set(preset.position[0], preset.position[1], preset.position[2]);
    _targetCtrlPos.set(preset.target[0], preset.target[1], preset.target[2]);
    if (this.reducedMotion) {
      this.camera.position.copy(_targetCamPos);
      this.controls.target.copy(_targetCtrlPos);
      this.controls.update();
      this.isTransitioningCam = false;
      return;
    }
    this.isTransitioningCam = true;
  }

  private rebuildGarden(): void {
    this.scene.remove(this.terrain.root);
    this.scene.remove(this.flora.root);
    this.terrain.dispose();
    this.flora.dispose();

    this.terrain = createTerrain(this.currentBiome, this.currentSeed, this.textures);
    this.scene.add(this.terrain.root);

    this.flora = createFlora(
      this.currentBiome,
      this.currentSeed,
      this.textures,
      this.terrain.occupied
    );
    this.scene.add(this.flora.root);
  }

  private handleControlStart = (): void => {
    if (this.isTransitioningCam) {
      this.isTransitioningCam = false;
      this.callbacks.onCameraPresetCleared();
    }
  };

  private handleResize = (): void => {
    if (this.destroyed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private updateNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    _ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.buttons !== 0) {
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    const now = performance.now();
    if (now - this.lastHoverCheck < 65) return;
    this.lastHoverCheck = now;

    this.updateNdc(e);
    this.raycaster.setFromCamera(_ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      [this.vessel.lidHitProxy, this.terrain.waterHitMesh],
      false
    );
    this.renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.renderer.domElement.style.cursor = 'grab';
    const dist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    if (dist > 6) return;

    this.updateNdc(e);
    this.raycaster.setFromCamera(_ndc, this.camera);
    const lidHits = this.raycaster.intersectObject(this.vessel.lidHitProxy, false);
    if (lidHits.length > 0) {
      this.callbacks.onToggleLid();
      return;
    }

    const pondHits = this.raycaster.intersectObject(this.terrain.waterHitMesh, false);
    if (pondHits.length > 0) {
      const pt = pondHits[0].point;
      this.terrain.triggerRipple(pt.x, pt.z);
      this.audio.playWaterDrop();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.callbacks.onContextLost(false);
    this.lastNow = performance.now();
    this.scheduleNext();
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.destroyed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNext(): void {
    if (this.destroyed || this.contextLost) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.destroyed || this.contextLost) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastNow) / 1000);
    const dt = Math.min(rawDt, 0.1);
    this.lastNow = now;
    const motionDt = this.reducedMotion ? dt * 0.25 : dt;
    this.elapsedTime += motionDt;

    // Advance automated solar time-of-day cycle smoothly
    if (this.settings.cyclePlaying) {
      this.settings.timeOfDay = (this.settings.timeOfDay + dt * 0.92) % 24;
      if (now - this.lastClockPush > 85) {
        this.lastClockPush = now;
        this.callbacks.onTimeSync(this.settings.timeOfDay);
      }
    }

    // Smooth exponential glide when transitioning between camera presets
    if (this.isTransitioningCam) {
      const k = 1 - Math.exp(-5.4 * dt);
      this.camera.position.lerp(_targetCamPos, k);
      this.controls.target.lerp(_targetCtrlPos, k);
      if (
        this.camera.position.distanceToSquared(_targetCamPos) < 0.0004 &&
        this.controls.target.distanceToSquared(_targetCtrlPos) < 0.0004
      ) {
        this.camera.position.copy(_targetCamPos);
        this.controls.target.copy(_targetCtrlPos);
        this.isTransitioningCam = false;
      }
    }
    this.controls.update();

    // Smoothly lift and seat the arched Wardian glass cloche lid
    const targetLid = this.settings.lidOpen ? 0.6 : 0;
    this.lidLift = THREE.MathUtils.damp(this.lidLift, targetLid, 5.2, dt);
    const lidOpenFactor = this.lidLift / 0.6;
    this.vessel.domeLidGroup.position.y = this.lidLift;
    this.vessel.domeLidGroup.rotation.z = lidOpenFactor * 0.028;

    // Sample atmospheric lighting and update interior weather micro-climate
    const wSnap = this.weather.update(
      motionDt,
      this.elapsedTime,
      this.settings.weather,
      this.currentBiome,
      this.currentSeed,
      this.lastNightFactor,
      Math.exp(-Math.pow((this.settings.timeOfDay - 6.6) / 1.75, 2)),
      lidOpenFactor,
      this.vessel.condensationUniforms.uTint.value
    );

    const lightSample = this.lighting.update(
      this.settings.timeOfDay,
      this.elapsedTime,
      wSnap.overcast,
      wSnap.lightningFlash,
      this.terrain.lanternLightPos,
      this.flora.mushroomGlowPos,
      this.flora.mushroomGlowColor,
      this.lidLift
    );
    this.lastNightFactor = lightSample.nightFactor;

    if (wSnap.thunderTriggered) {
      this.audio.playThunder();
    }

    // Sync glass Fresnel highlights and condensation sheen with sun direction and humidity
    this.vessel.setNightFactor(lightSample.nightFactor);
    this.vessel.fresnelUniforms.uSunDir.value.copy(lightSample.sunDir);
    this.vessel.fresnelUniforms.uSpecColor.value.copy(lightSample.sunColor);
    this.vessel.fresnelUniforms.uRimColor.value
      .copy(lightSample.skyTint)
      .lerp(_glassRimTint, 0.42);
    this.vessel.fresnelUniforms.uOpacity.value = 0.56 - lightSample.nightFactor * 0.14;

    this.vessel.condensationUniforms.uTime.value = this.elapsedTime;
    this.vessel.condensationUniforms.uHumidity.value = wSnap.humidity;
    this.vessel.condensationUniforms.uRainTrickle.value = wSnap.rainStrength;
    this.vessel.condensationUniforms.uSunDir.value.copy(lightSample.sunDir);
    this.vessel.condensationUniforms.uSunColor.value.copy(lightSample.sunColor);
    this.vessel.condensationUniforms.uTint.value.copy(lightSample.horizonColor);

    // Wetness lowers roughness slightly across rocks, bark, moss, and leaves during rain
    const wetGloss = wSnap.wetness * 0.34;
    for (let i = 0; i < this.terrain.wettableMaterials.length; i++) {
      const entry = this.terrain.wettableMaterials[i];
      entry.mat.roughness = Math.max(0.24, entry.baseRoughness - wetGloss);
    }
    for (let i = 0; i < this.flora.wettableMaterials.length; i++) {
      const entry = this.flora.wettableMaterials[i];
      entry.mat.roughness = Math.max(0.24, entry.baseRoughness - wetGloss * 0.85);
    }

    this.terrain.update(
      this.elapsedTime,
      motionDt,
      wSnap.rainStrength,
      lightSample.nightFactor,
      lightSample.skyTint
    );
    this.flora.update(
      this.elapsedTime,
      wSnap.windStrength,
      wSnap.rainStrength,
      lightSample.nightFactor
    );
    this.audio.update(
      wSnap.rainStrength,
      wSnap.mistStrength,
      wSnap.windStrength,
      lightSample.nightFactor,
      lidOpenFactor
    );

    // Hysteresis sky brightness toggle for top-left bare editorial title contrast
    if (this.isLightSky && lightSample.skyLuminance < 0.43) {
      this.isLightSky = false;
      this.callbacks.onLightSkyChange(false);
    } else if (!this.isLightSky && lightSample.skyLuminance > 0.49) {
      this.isLightSky = true;
      this.callbacks.onLightSkyChange(true);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNext();
  };

  public destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    const canvas = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResize);
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.controls.removeEventListener('start', this.handleControlStart);
    this.controls.dispose();
    this.terrain.dispose();
    this.flora.dispose();
    this.vessel.dispose();
    this.weather.dispose();
    this.lighting.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();

    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
