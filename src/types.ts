export type BiomeId = 'cloud-forest' | 'autumn-maple' | 'alpine-crag';
export type WeatherId = 'clear' | 'mist' | 'rain' | 'storm';
export type CameraPresetId = 'overview' | 'canopy' | 'pond' | 'strata';

export interface TerrariumSettings {
  timeOfDay: number; // 0 to 24 hours
  cyclePlaying: boolean;
  weather: WeatherId;
  biome: BiomeId;
  seed: number;
  lidOpen: boolean;
  audioEnabled: boolean;
}

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

export const CAMERA_PRESETS: CameraPreset[] = [
  {
    id: 'overview',
    label: 'Overview',
    position: [6.95, 4.02, 9.45],
    target: [0, 1.98, 0],
  },
  {
    id: 'canopy',
    label: 'Canopy',
    position: [2.65, 3.05, 3.35],
    target: [-0.22, 2.28, -0.14],
  },
  {
    id: 'pond',
    label: 'Pond',
    position: [2.75, 2.08, 2.65],
    target: [0.58, 0.88, 0.56],
  },
  {
    id: 'strata',
    label: 'Strata',
    position: [0.45, 1.15, 5.25],
    target: [0, 0.72, 0],
  },
];

export interface TimePreset {
  id: string;
  label: string;
  hour: number;
}

export const TIME_PRESETS: TimePreset[] = [
  { id: 'dawn', label: 'Dawn', hour: 6.35 },
  { id: 'day', label: 'Noon', hour: 10.6 },
  { id: 'dusk', label: 'Dusk', hour: 18.25 },
  { id: 'night', label: 'Night', hour: 22.8 },
];

export interface WeatherOption {
  id: WeatherId;
  label: string;
}

export const WEATHER_OPTIONS: WeatherOption[] = [
  { id: 'clear', label: 'Clear' },
  { id: 'mist', label: 'Mist' },
  { id: 'rain', label: 'Rain' },
  { id: 'storm', label: 'Storm' },
];

export interface BiomeOption {
  id: BiomeId;
  label: string;
  shortLabel: string;
}

export const BIOME_OPTIONS: BiomeOption[] = [
  { id: 'cloud-forest', label: 'Cloud forest', shortLabel: 'Forest' },
  { id: 'autumn-maple', label: 'Autumn maple', shortLabel: 'Maple' },
  { id: 'alpine-crag', label: 'Alpine crag', shortLabel: 'Alpine' },
];

export function formatClock(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
