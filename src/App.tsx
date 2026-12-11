import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import { TerrariumEngine } from './scene/TerrariumEngine';
import {
  CAMERA_PRESETS,
  type BiomeId,
  type CameraPresetId,
  type TerrariumSettings,
  type WeatherId,
} from './types';

const INITIAL_SETTINGS: TerrariumSettings = {
  timeOfDay: 10.6,
  cyclePlaying: false,
  weather: 'clear',
  biome: 'cloud-forest',
  seed: 108,
  lidOpen: false,
  audioEnabled: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TerrariumEngine | null>(null);
  const initialRef = useRef<TerrariumSettings>(INITIAL_SETTINGS);

  const [settings, setSettings] = useState<TerrariumSettings>(INITIAL_SETTINGS);
  const [activePreset, setActivePreset] = useState<CameraPresetId | null>('overview');
  const [collapsed, setCollapsed] = useState(false);
  const [isLightSky, setIsLightSky] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);

  const handleToggleLid = useCallback(() => {
    setSettings((prev) => ({ ...prev, lidOpen: !prev.lidOpen }));
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPresetId) => {
    setActivePreset(preset);
    engineRef.current?.setCameraPreset(preset);
  }, []);

  const handleRegenerate = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      seed: ((prev.seed * 1664525 + 1013904223) >>> 0) % 99991 + 1,
    }));
  }, []);

  // Mount WebGL renderer once inside isolated ref container
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    try {
      const engine = new TerrariumEngine(
        container,
        initialRef.current,
        {
          onTimeSync: (timeOfDay) => {
            setSettings((prev) =>
              Math.abs(prev.timeOfDay - timeOfDay) < 0.01 ? prev : { ...prev, timeOfDay }
            );
          },
          onLightSkyChange: (light) => setIsLightSky(light),
          onToggleLid: () => {
            setSettings((prev) => ({ ...prev, lidOpen: !prev.lidOpen }));
          },
          onCameraPresetCleared: () => setActivePreset(null),
          onContextLost: (lost) => {
            setWebglError(
              lost ? 'Graphics context was interrupted. Waiting for WebGL to recover.' : null
            );
          },
        },
        reducedMotion
      );
      engineRef.current = engine;
    } catch {
      setWebglError('WebGL rendering is unavailable in this browser.');
    }

    return () => {
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, []);

  // Push reactive UI adjustments into the running scene without remounting WebGL
  useEffect(() => {
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Subtle keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'h') {
        setCollapsed((c) => !c);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setSettings((prev) => ({ ...prev, cyclePlaying: !prev.cyclePlaying }));
      } else if (key === 'r') {
        handleRegenerate();
      } else if (key === 'l') {
        handleToggleLid();
      } else if (key === '1' || key === '2' || key === '3' || key === '4') {
        const preset = CAMERA_PRESETS[Number(key) - 1];
        if (preset) handleCameraPreset(preset.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCameraPreset, handleRegenerate, handleToggleLid]);

  const handleTimeChange = useCallback((timeOfDay: number) => {
    setSettings((prev) => ({ ...prev, timeOfDay }));
  }, []);

  const handleToggleCycle = useCallback(() => {
    setSettings((prev) => ({ ...prev, cyclePlaying: !prev.cyclePlaying }));
  }, []);

  const handleWeatherChange = useCallback((weather: WeatherId) => {
    setSettings((prev) => ({ ...prev, weather }));
  }, []);

  const handleBiomeChange = useCallback((biome: BiomeId) => {
    setSettings((prev) => ({ ...prev, biome }));
  }, []);

  const handleToggleAudio = useCallback(() => {
    setSettings((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }));
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#1a221f]">
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full cursor-grab" />

      {webglError ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#18201d] p-6 text-center text-[#efede6]">
          <div className="max-w-sm rounded-xl border border-white/12 bg-[rgba(24,31,28,0.96)] px-6 py-5">
            <h2 className="font-display text-xl font-medium">Sylva</h2>
            <p className="mt-2 text-sm text-[#c8c5bb]">{webglError}</p>
          </div>
        </div>
      ) : (
        <ControlDock
          settings={settings}
          activePreset={activePreset}
          collapsed={collapsed}
          isLightSky={isLightSky}
          onTimeChange={handleTimeChange}
          onToggleCycle={handleToggleCycle}
          onWeatherChange={handleWeatherChange}
          onBiomeChange={handleBiomeChange}
          onRegenerate={handleRegenerate}
          onCameraPreset={handleCameraPreset}
          onToggleLid={handleToggleLid}
          onToggleAudio={handleToggleAudio}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
        />
      )}
    </main>
  );
}
