import {
  ChevronDown,
  ChevronUp,
  CloudFog,
  CloudLightning,
  CloudRain,
  Pause,
  Play,
  RefreshCw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BIOME_OPTIONS,
  CAMERA_PRESETS,
  TIME_PRESETS,
  WEATHER_OPTIONS,
  formatClock,
  type BiomeId,
  type CameraPresetId,
  type TerrariumSettings,
  type WeatherId,
} from '../types';

interface ControlDockProps {
  settings: TerrariumSettings;
  activePreset: CameraPresetId | null;
  collapsed: boolean;
  isLightSky: boolean;
  onTimeChange: (hour: number) => void;
  onToggleCycle: () => void;
  onWeatherChange: (weather: WeatherId) => void;
  onBiomeChange: (biome: BiomeId) => void;
  onRegenerate: () => void;
  onCameraPreset: (preset: CameraPresetId) => void;
  onToggleLid: () => void;
  onToggleAudio: () => void;
  onToggleCollapsed: () => void;
}

const WEATHER_ICONS: Record<WeatherId, typeof Sun> = {
  clear: Sun,
  mist: CloudFog,
  rain: CloudRain,
  storm: CloudLightning,
};

export function ControlDock({
  settings,
  activePreset,
  collapsed,
  isLightSky,
  onTimeChange,
  onToggleCycle,
  onWeatherChange,
  onBiomeChange,
  onRegenerate,
  onCameraPreset,
  onToggleLid,
  onToggleAudio,
  onToggleCollapsed,
}: ControlDockProps) {
  const weatherLabel = WEATHER_OPTIONS.find((w) => w.id === settings.weather)?.label ?? 'Clear';
  const biomeLabel = BIOME_OPTIONS.find((b) => b.id === settings.biome)?.label ?? 'Cloud forest';

  const closestTimePreset = TIME_PRESETS.reduce((best, item) => {
    const diff = Math.min(
      Math.abs(settings.timeOfDay - item.hour),
      24 - Math.abs(settings.timeOfDay - item.hour)
    );
    const bestDiff = Math.min(
      Math.abs(settings.timeOfDay - best.hour),
      24 - Math.abs(settings.timeOfDay - best.hour)
    );
    return diff < bestDiff ? item : best;
  }, TIME_PRESETS[1]);

  const timePresetDistance = Math.min(
    Math.abs(settings.timeOfDay - closestTimePreset.hour),
    24 - Math.abs(settings.timeOfDay - closestTimePreset.hour)
  );

  return (
    <>
      {/* Minimal unboxed top-left identity adapting cleanly to sky brightness */}
      <header
        className={`pointer-events-none fixed top-5 left-6 z-10 select-none transition-colors duration-300 ${
          isLightSky ? 'text-[#1b221e]' : 'text-[#f2f0ea]'
        }`}
      >
        <h1 className="font-display text-2xl font-medium tracking-[-0.02em] leading-none">
          Sylva
        </h1>
        <p
          className={`mt-1.5 flex items-center gap-1.5 text-xs font-medium tracking-[0.01em] whitespace-nowrap transition-colors duration-300 ${
            isLightSky ? 'text-[#2c3831]/80' : 'text-[#e3e0d6]/75'
          }`}
        >
          <span className="tabular-nums">{formatClock(settings.timeOfDay)}</span>
          <span aria-hidden="true">·</span>
          <span>{weatherLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{biomeLabel}</span>
        </p>
      </header>

      {/* Collapsible unified bottom control dock (solid rgba surface, no backdrop-filter over WebGL) */}
      <div
        className={`sylva-dock-transition fixed bottom-4 left-1/2 z-20 w-max max-w-[94vw] -translate-x-1/2 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          collapsed ? 'translate-y-[calc(100%+18px)]' : 'translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          title={collapsed ? 'Show controls (H)' : 'Hide controls (H)'}
          className="absolute bottom-full left-1/2 mb-2.5 inline-flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-md border border-white/12 bg-[rgba(20,25,23,0.92)] px-3 text-[11px] font-medium tracking-[0.01em] text-[#e8e5dc] shadow-[0_6px_18px_rgba(0,0,0,0.28)] transition-colors duration-150 hover:bg-[rgba(30,37,34,0.96)] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-[#d4b26f]" aria-hidden="true" />
              <span>Show controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-[#d4b26f]" aria-hidden="true" />
              <span>Hide controls</span>
            </>
          )}
        </button>

        <nav
          aria-label="Terrarium controls"
          aria-hidden={collapsed}
          className={`no-scrollbar max-w-[94vw] overflow-x-auto rounded-xl border border-white/12 bg-[rgba(19,24,22,0.93)] px-4 py-2.5 text-[#efede6] shadow-[0_14px_36px_rgba(0,0,0,0.38)] ${
            collapsed ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          {/* Row 1: Day/night solar cycle and interior weather */}
          <div className="flex items-center gap-3.5 pb-2">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleCycle}
                aria-label={settings.cyclePlaying ? 'Pause day cycle' : 'Play day cycle'}
                title={settings.cyclePlaying ? 'Pause cycle (Space)' : 'Play cycle (Space)'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#efede6] transition-colors duration-150 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] shrink-0 cursor-pointer"
              >
                {settings.cyclePlaying ? (
                  <Pause className="h-3.5 w-3.5 text-[#d9b876]" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              <label htmlFor="sylva-time-slider" className="sr-only">
                Time of day
              </label>
              <input
                id="sylva-time-slider"
                type="range"
                min={0}
                max={24}
                step={0.05}
                value={settings.timeOfDay}
                onChange={(e) => onTimeChange(parseFloat(e.target.value))}
                className="sylva-slider w-28 sm:w-36 shrink-0"
              />
              <span className="w-10 text-right text-xs font-medium tabular-nums text-[#dfdcd2] shrink-0">
                {formatClock(settings.timeOfDay)}
              </span>
            </div>

            <div className="h-4 w-px bg-white/12 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Time presets">
              {TIME_PRESETS.map((preset) => {
                const isActive = timePresetDistance < 1.25 && closestTimePreset.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onTimeChange(preset.hour)}
                    aria-pressed={isActive}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[#d4b26f] text-[#141917]'
                        : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="h-4 w-px bg-white/12 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Weather">
              {WEATHER_OPTIONS.map((option) => {
                const Icon = WEATHER_ICONS[option.id];
                const isActive = settings.weather === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onWeatherChange(option.id)}
                    aria-pressed={isActive}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white/16 text-white'
                        : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${isActive ? 'text-[#d9b876]' : 'text-[#a6a39a]'}`}
                      aria-hidden="true"
                    />
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Flora biome, regenerate, camera viewpoints, dome lid, and ambience */}
          <div className="flex items-center justify-between gap-3.5 border-t border-white/10 pt-2">
            <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Flora biome">
              {BIOME_OPTIONS.map((biome) => {
                const isActive = settings.biome === biome.id;
                return (
                  <button
                    key={biome.id}
                    type="button"
                    onClick={() => onBiomeChange(biome.id)}
                    aria-pressed={isActive}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white/16 text-white'
                        : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    {biome.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onRegenerate}
                title="Regenerate flora layout (R)"
                className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[#e6c98c] transition-colors duration-150 hover:bg-white/10 hover:text-[#f2ddb0] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Regenerate</span>
              </button>
            </div>

            <div className="h-4 w-px bg-white/12 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Camera views">
              {CAMERA_PRESETS.map((preset, index) => {
                const isActive = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onCameraPreset(preset.id)}
                    aria-pressed={isActive}
                    title={`${preset.label} view (${index + 1})`}
                    className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white/16 text-white'
                        : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="h-4 w-px bg-white/12 shrink-0" aria-hidden="true" />

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleLid}
                aria-pressed={settings.lidOpen}
                title={settings.lidOpen ? 'Close glass dome (L)' : 'Open glass dome (L)'}
                className={`h-8 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] whitespace-nowrap shrink-0 cursor-pointer ${
                  settings.lidOpen
                    ? 'bg-[#d4b26f] text-[#141917]'
                    : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                }`}
              >
                {settings.lidOpen ? 'Close dome' : 'Open dome'}
              </button>

              <button
                type="button"
                onClick={onToggleAudio}
                aria-pressed={settings.audioEnabled}
                aria-label={settings.audioEnabled ? 'Mute ambience' : 'Play ambience'}
                title={settings.audioEnabled ? 'Mute ambience' : 'Play ambience'}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d4b26f] shrink-0 cursor-pointer ${
                  settings.audioEnabled
                    ? 'bg-white/16 text-[#d9b876]'
                    : 'text-[#cbc8be] hover:bg-white/8 hover:text-white'
                }`}
              >
                {settings.audioEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </nav>
      </div>
    </>
  );
}
