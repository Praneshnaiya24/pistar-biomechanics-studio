/**
 * Dashboard Color Themes & Clinical Heatmap Colormap Palettes
 * --------------------------------------------------------------------------
 * Provides 4 curated medical workstation themes (3 dark + 1 crisp light)
 * and 4 calibrated scientific pressure colormaps synchronized across:
 *   - 3D Foot Shell & Sensor Mat WebGL Shader (via 256x1 LUT DataTexture)
 *   - 2D Longitudinal Side-by-Side Heatmaps
 *   - Viewport Colorbar Legend
 *   - Clinical PDF Report Export
 */

export type DashboardThemeId = 'obsidian' | 'light' | 'emerald' | 'cobalt';
export type HeatmapPaletteId = 'clinical' | 'ironbow' | 'viridis' | 'crimson';
export type PressureScaleMode = 'static' | 'dynamic';

export interface PressureScaleConfig {
  mode: PressureScaleMode;
  label: string;
  shortLabel: string;
  maxKpa: number;
  riskKpa: number;
  ticks: number[];
}

export const PRESSURE_SCALE_CONFIG: Record<PressureScaleMode, PressureScaleConfig> = {
  static: {
    mode: 'static',
    label: 'Static (0–250 kPa)',
    shortLabel: 'Static',
    maxKpa: 250,
    riskKpa: 200,
    ticks: [250, 200, 150, 100, 50, 0],
  },
  dynamic: {
    mode: 'dynamic',
    label: 'Dynamic (0–950 kPa)',
    shortLabel: 'Dynamic',
    maxKpa: 950,
    riskKpa: 750,
    ticks: [950, 750, 550, 350, 150, 0],
  },
};

export interface DashboardTheme {
  id: DashboardThemeId;
  name: string;
  swatch: string;
  isLight: boolean;
  // Core CSS variable tokens
  bgMain: string;
  bgSidebar: string;
  bgCard: string;
  bgInput: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentText: string;
  accentSoftBg: string;
  accentBorder: string;
  // 3D Scene environment colors
  sceneBgHex: string;
  floorHex: string;
  matBaseHex: string;
  matGridLine: string;
  matTextColor: string;
}

export const DASHBOARD_THEMES: Record<DashboardThemeId, DashboardTheme> = {
  obsidian: {
    id: 'obsidian',
    name: 'Obsidian',
    swatch: '#0ea5e9',
    isLight: false,
    bgMain: '#090e1a',
    bgSidebar: '#0b1120',
    bgCard: '#111a2e',
    bgInput: '#090f1d',
    border: '#1e293b',
    borderStrong: '#334155',
    textPrimary: '#f1f5f9',
    textSecondary: '#cbd5e1',
    textMuted: '#94a3b8',
    accent: '#0891b2',
    accentText: '#22d3ee',
    accentSoftBg: 'rgba(6, 182, 212, 0.14)',
    accentBorder: 'rgba(6, 182, 212, 0.45)',
    sceneBgHex: '#090e1a',
    floorHex: '#070b15',
    matBaseHex: '#0e1729',
    matGridLine: 'rgba(148, 163, 184, 0.12)',
    matTextColor: 'rgba(148, 163, 184, 0.78)',
  },
  light: {
    id: 'light',
    name: 'Clinical Light',
    swatch: '#2563eb',
    isLight: true,
    bgMain: '#eef3f9',
    bgSidebar: '#ffffff',
    bgCard: '#f8fafc',
    bgInput: '#ffffff',
    border: '#dbe3ee',
    borderStrong: '#cbd5e1',
    textPrimary: '#0f172a',
    textSecondary: '#334155',
    textMuted: '#64748b',
    accent: '#2563eb',
    accentText: '#1d4ed8',
    accentSoftBg: 'rgba(37, 99, 235, 0.10)',
    accentBorder: 'rgba(37, 99, 235, 0.42)',
    sceneBgHex: '#e6edf6',
    floorHex: '#dce5f0',
    matBaseHex: '#182234',
    matGridLine: 'rgba(148, 163, 184, 0.16)',
    matTextColor: 'rgba(203, 213, 225, 0.85)',
  },
  emerald: {
    id: 'emerald',
    name: 'Surgical Teal',
    swatch: '#10b981',
    isLight: false,
    bgMain: '#061214',
    bgSidebar: '#08181a',
    bgCard: '#0e2326',
    bgInput: '#061315',
    border: '#18363a',
    borderStrong: '#244d53',
    textPrimary: '#ecfdf5',
    textSecondary: '#cbd5e1',
    textMuted: '#86a7aa',
    accent: '#059669',
    accentText: '#34d399',
    accentSoftBg: 'rgba(16, 185, 129, 0.15)',
    accentBorder: 'rgba(16, 185, 129, 0.45)',
    sceneBgHex: '#061214',
    floorHex: '#050e10',
    matBaseHex: '#0c1f22',
    matGridLine: 'rgba(134, 167, 170, 0.14)',
    matTextColor: 'rgba(167, 243, 208, 0.72)',
  },
  cobalt: {
    id: 'cobalt',
    name: 'Cobalt Rad',
    swatch: '#6366f1',
    isLight: false,
    bgMain: '#080c1c',
    bgSidebar: '#0b1126',
    bgCard: '#121a36',
    bgInput: '#080d20',
    border: '#1f2b52',
    borderStrong: '#334477',
    textPrimary: '#eef2ff',
    textSecondary: '#cbd5e1',
    textMuted: '#94a3c8',
    accent: '#4f46e5',
    accentText: '#818cf8',
    accentSoftBg: 'rgba(99, 102, 241, 0.16)',
    accentBorder: 'rgba(99, 102, 241, 0.48)',
    sceneBgHex: '#080c1c',
    floorHex: '#060916',
    matBaseHex: '#101833',
    matGridLine: 'rgba(165, 180, 252, 0.13)',
    matTextColor: 'rgba(199, 210, 254, 0.75)',
  },
};

export interface HeatmapPalette {
  id: HeatmapPaletteId;
  name: string;
  stops: Array<{ kpa: number; rgb: [number, number, number] }>;
  cssGradientHorizontal: string;
  cssGradientVertical: string;
}

export const HEATMAP_PALETTES: Record<HeatmapPaletteId, HeatmapPalette> = {
  clinical: {
    id: 'clinical',
    name: 'Clinical Jet',
    stops: [
      { kpa: 0, rgb: [16, 26, 48] },
      { kpa: 5, rgb: [29, 78, 216] },
      { kpa: 22, rgb: [6, 182, 212] },
      { kpa: 40, rgb: [16, 185, 129] },
      { kpa: 58, rgb: [245, 158, 11] },
      { kpa: 75, rgb: [239, 68, 68] },
      { kpa: 95, rgb: [185, 28, 28] },
    ],
    cssGradientHorizontal:
      'linear-gradient(to right, #1d4ed8 0%, #06b6d4 26%, #10b981 50%, #f59e0b 74%, #ef4444 90%, #b91c1c 100%)',
    cssGradientVertical:
      'linear-gradient(to top, #1d4ed8 0%, #06b6d4 26%, #10b981 50%, #f59e0b 74%, #ef4444 90%, #b91c1c 100%)',
  },
  ironbow: {
    id: 'ironbow',
    name: 'Thermal Iron',
    stops: [
      { kpa: 0, rgb: [18, 12, 42] },
      { kpa: 6, rgb: [67, 20, 126] },
      { kpa: 24, rgb: [147, 38, 139] },
      { kpa: 44, rgb: [215, 74, 79] },
      { kpa: 62, rgb: [249, 142, 18] },
      { kpa: 78, rgb: [252, 218, 56] },
      { kpa: 95, rgb: [255, 252, 215] },
    ],
    cssGradientHorizontal:
      'linear-gradient(to right, #43147e 0%, #93268b 26%, #d74a4f 52%, #f98e12 74%, #fcda38 90%, #fffcd7 100%)',
    cssGradientVertical:
      'linear-gradient(to top, #43147e 0%, #93268b 26%, #d74a4f 52%, #f98e12 74%, #fcda38 90%, #fffcd7 100%)',
  },
  viridis: {
    id: 'viridis',
    name: 'Viridis Safe',
    stops: [
      { kpa: 0, rgb: [24, 16, 48] },
      { kpa: 6, rgb: [68, 1, 84] },
      { kpa: 24, rgb: [59, 82, 139] },
      { kpa: 44, rgb: [33, 145, 140] },
      { kpa: 64, rgb: [94, 201, 98] },
      { kpa: 80, rgb: [218, 227, 45] },
      { kpa: 95, rgb: [253, 231, 37] },
    ],
    cssGradientHorizontal:
      'linear-gradient(to right, #440154 0%, #3b528b 26%, #21918c 52%, #5ec962 76%, #fde725 100%)',
    cssGradientVertical:
      'linear-gradient(to top, #440154 0%, #3b528b 26%, #21918c 52%, #5ec962 76%, #fde725 100%)',
  },
  crimson: {
    id: 'crimson',
    name: 'Radiology Red',
    stops: [
      { kpa: 0, rgb: [18, 24, 38] },
      { kpa: 6, rgb: [51, 88, 130] },
      { kpa: 26, rgb: [110, 152, 186] },
      { kpa: 46, rgb: [226, 180, 130] },
      { kpa: 64, rgb: [244, 108, 63] },
      { kpa: 78, rgb: [225, 29, 72] },
      { kpa: 95, rgb: [159, 18, 57] },
    ],
    cssGradientHorizontal:
      'linear-gradient(to right, #335882 0%, #6e98ba 28%, #e2b482 54%, #f46c3f 75%, #e11d48 90%, #9f1239 100%)',
    cssGradientVertical:
      'linear-gradient(to top, #335882 0%, #6e98ba 28%, #e2b482 54%, #f46c3f 75%, #e11d48 90%, #9f1239 100%)',
  },
};

/**
 * Sample RGB from a clinical heatmap palette for a given kPa value normalized to maxKpa.
 */
export function samplePaletteRgb(
  kpa: number,
  paletteId: HeatmapPaletteId,
  maxKpa = 95
): [number, number, number] {
  const stops = HEATMAP_PALETTES[paletteId].stops;
  const safeMax = Math.max(1, maxKpa);
  const clamped = Math.min(95, Math.max(0, (kpa / safeMax) * 95));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (clamped >= a.kpa && clamped <= b.kpa) {
      const t = (clamped - a.kpa) / Math.max(0.001, b.kpa - a.kpa);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return stops[stops.length - 1].rgb;
}
