/**
 * Left Clinical Sidebar (340px fixed, multi-theme medical workstation UI)
 * --------------------------------------------------------------------------
 * Houses:
 *  - PiStar Biomechanics Studio header & workspace mode tabs
 *  - Dashboard Color Theme & Heatmap Palette switchers
 *  - Live Clinical Screening KPIs & Ulcer Risk Alert
 *  - Anatomical X-Ray Skin Opacity slider & 4 layer toggles
 *  - 4 smooth Doctor Camera Presets
 *  - Drag-and-drop JSON / CSV / data.js patient scan loader + scan switcher
 */

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bone,
  Camera,
  CheckCircle2,
  Crosshair,
  FileDown,
  FileText,
  GitCompareArrows,
  Grid3x3,
  Layers,
  MapPin,
  MoveUpRight,
  Palette,
  Route,
  Upload,
} from 'lucide-react';
import { PiStarDataset, TimeSeriesFrame, ULCER_HIGH_RISK_KPA } from '../data/biomechanics';
import { CameraPresetId, SceneLayerState } from '../scene/BiomechanicsScene';
import {
  DASHBOARD_THEMES,
  DashboardThemeId,
  HEATMAP_PALETTES,
  HeatmapPaletteId,
} from '../theme/colorOptions';

export type WorkspaceMode = '3d' | 'longitudinal' | 'report';

interface ClinicalSidebarProps {
  mode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  themeId: DashboardThemeId;
  onThemeChange: (id: DashboardThemeId) => void;
  paletteId: HeatmapPaletteId;
  onPaletteChange: (id: HeatmapPaletteId) => void;
  scans: PiStarDataset[];
  activeScan: PiStarDataset;
  activeFrameIndex: number | null;
  liveFrame?: TimeSeriesFrame | null;
  onSelectScan: (scanId: string) => void;
  onFilesUploaded: (files: FileList) => void;
  uploadError: string | null;
  layers: SceneLayerState;
  onLayersChange: (next: SceneLayerState) => void;
  activePreset: CameraPresetId;
  onSelectPreset: (preset: CameraPresetId) => void;
  onDownloadPythonScript: () => void;
}

const CAMERA_PRESETS: Array<{ id: CameraPresetId; label: string }> = [
  { id: 'overview', label: '3D Overview' },
  { id: 'plantar', label: 'Plantar Sole Heatmap' },
  { id: 'hotspot', label: 'Zoom Ulcer Hotspot' },
  { id: 'medial', label: 'Medial Arch Profile' },
];

const THEME_LIST = Object.values(DASHBOARD_THEMES);
const PALETTE_LIST = Object.values(HEATMAP_PALETTES);

export const ClinicalSidebar: React.FC<ClinicalSidebarProps> = ({
  mode,
  onModeChange,
  themeId,
  onThemeChange,
  paletteId,
  onPaletteChange,
  scans,
  activeScan,
  activeFrameIndex,
  liveFrame = null,
  onSelectScan,
  onFilesUploaded,
  uploadError,
  layers,
  onLayersChange,
  activePreset,
  onSelectPreset,
  onDownloadPythonScript,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const theme = DASHBOARD_THEMES[themeId];
  const { metrics } = activeScan;
  const activeFrame =
    liveFrame ??
    (activeFrameIndex !== null && activeScan.frames[activeFrameIndex]
      ? activeScan.frames[activeFrameIndex]
      : null);

  const displayLeftPeak = activeFrame ? activeFrame.leftPeakKpa : metrics.left.peakPressureKpa;
  const displayRightPeak = activeFrame ? activeFrame.rightPeakKpa : metrics.right.peakPressureKpa;
  const displayPeakShear = activeFrame ? activeFrame.peakShearNcm2 : metrics.peakShearNcm2;
  const hotspot = activeFrame ? activeFrame.hotspot : metrics.hotspot;
  const isHighRisk = hotspot.peakPressureKpa >= ULCER_HIGH_RISK_KPA;
  const isElevated = !isHighRisk && hotspot.peakPressureKpa >= 55;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesUploaded(e.dataTransfer.files);
    }
  };

  const toggleLayer = (key: keyof Omit<SceneLayerState, 'skinOpacity'>) => {
    onLayersChange({ ...layers, [key]: !layers[key] });
  };

  return (
    <aside className="no-print w-[340px] shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none transition-colors duration-200">
      {/* Header */}
      <div className="px-5 pt-4 pb-3.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
            PiStar Biomechanics Studio
          </h1>
          <span className="text-[11px] font-mono-tabular text-[var(--accent-text)] whitespace-nowrap font-medium">
            32×32 MAT
          </span>
        </div>
        <p className="mt-0.5 text-[12px] text-[var(--text-muted)] leading-snug">
          32×32 Velostat Sensor Mat → 3D Anatomical Twin
        </p>

        {/* Workspace Mode Switcher */}
        <div
          className="mt-3 grid grid-cols-3 gap-1 p-1 bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-lg"
          role="tablist"
          aria-label="Workspace mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === '3d'}
            onClick={() => onModeChange('3d')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === '3d'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>3D Twin</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'longitudinal'}
            onClick={() => onModeChange('longitudinal')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'longitudinal'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
            <span>Compare</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'report'}
            onClick={() => onModeChange('report')}
            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'report'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>PDF Report</span>
          </button>
        </div>
      </div>

      {/* Scrollable Clinical Controls Body */}
      <div className="flex-1 overflow-y-auto clinical-scroll px-5 py-4 space-y-5">
        {/* Clinical Screening KPIs */}
        <section aria-label="Clinical Screening KPIs">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-[12px] font-semibold text-[var(--text-secondary)] tracking-wide">
              Clinical Screening KPIs
            </h2>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              {activeFrame ? `F${activeFrame.index + 1} · ${activeFrame.timeSec.toFixed(2)}s` : activeScan.capturedAt}
            </span>
          </div>

          {/* Left / Right Peak Pressure Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Left Foot Peak</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span
                  className={`text-[21px] font-semibold font-mono-tabular leading-none ${
                    displayLeftPeak >= ULCER_HIGH_RISK_KPA
                      ? 'text-rose-500'
                      : displayLeftPeak >= 55
                        ? 'text-amber-500'
                        : 'text-[var(--text-primary)]'
                  }`}
                >
                  {displayLeftPeak.toFixed(1)}
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">kPa</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">
                {activeFrame ? activeFrame.phaseLabel : metrics.left.peakLandmark.replace('Left ', '')}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Right Foot Peak</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span
                  className={`text-[21px] font-semibold font-mono-tabular leading-none ${
                    displayRightPeak >= ULCER_HIGH_RISK_KPA
                      ? 'text-rose-500'
                      : displayRightPeak >= 55
                        ? 'text-amber-500'
                        : 'text-[var(--text-primary)]'
                  }`}
                >
                  {displayRightPeak.toFixed(1)}
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">kPa</span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)] truncate">
                {activeFrame ? activeFrame.phaseLabel : metrics.right.peakLandmark.replace('Right ', '')}
              </div>
            </div>
          </div>

          {/* Shear Stress & Arch Type */}
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Peak Shear Stress</div>
              <div className="mt-1 flex items-baseline gap-1">
                <span
                  className={`text-[18px] font-semibold font-mono-tabular leading-none ${
                    theme.isLight ? 'text-amber-600' : 'text-amber-300'
                  }`}
                >
                  {displayPeakShear.toFixed(2)}
                </span>
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  N/cm²
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)] font-mono-tabular">
                CoP Path {activeScan.copPathLengthMm.right.toFixed(0)} mm
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Arch Classification</div>
              <div className="mt-1 text-[13px] font-semibold text-[var(--text-primary)] leading-tight">
                {metrics.right.archType.split(' (')[0]}
              </div>
              <div className="mt-1 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                L {metrics.left.archIndex.toFixed(2)} · R {metrics.right.archIndex.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Ulcer Risk Alert Card */}
          <div
            className={`mt-2.5 p-3 rounded-lg border ${
              isHighRisk
                ? theme.isLight
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-rose-950/35 border-rose-500/40 text-rose-100'
                : isElevated
                  ? theme.isLight
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-amber-950/30 border-amber-500/35 text-amber-100'
                  : theme.isLight
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-emerald-950/25 border-emerald-500/30 text-emerald-100'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {isHighRisk ? (
                  <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                ) : isElevated ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
                <span className="text-[12px] font-semibold">
                  {isHighRisk
                    ? 'High Ulcer Risk (>75 kPa)'
                    : isElevated
                      ? 'Elevated Load (55–75 kPa)'
                      : 'Low Ulcer Risk (<55 kPa)'}
                </span>
              </div>
              <span className="text-[11px] font-mono-tabular font-semibold shrink-0">
                {hotspot.peakPressureKpa.toFixed(1)} kPa
              </span>
            </div>

            <div className="mt-1.5 text-[12px] opacity-90 leading-snug">
              Primary hotspot: <strong className="font-semibold">{hotspot.landmark}</strong>
            </div>

            {mode === '3d' && isHighRisk && (
              <button
                type="button"
                onClick={() => onSelectPreset('hotspot')}
                className="mt-2.5 w-full py-1.5 px-3 text-[12px] font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Inspect Ulcer Hotspot</span>
              </button>
            )}
          </div>
        </section>

        {/* Anatomical X-Ray & Layer Controls */}
        <section
          aria-label="Anatomical X-Ray & Layer Controls"
          className="pt-4 border-t border-[var(--border-subtle)]"
        >
          <h2 className="text-[12px] font-semibold text-[var(--text-secondary)] tracking-wide mb-3">
            Anatomical X-Ray & Layers
          </h2>

          {/* Skin Opacity Slider */}
          <div className="mb-3.5">
            <div className="flex items-center justify-between text-[12px] mb-1.5">
              <label htmlFor="skin-opacity-slider" className="text-[var(--text-secondary)]">
                Skin & Soft Tissue Opacity
              </label>
              <span className="font-mono-tabular text-[var(--accent-text)] font-medium">
                {Math.round(layers.skinOpacity * 100)}%
              </span>
            </div>
            <input
              id="skin-opacity-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(layers.skinOpacity * 100)}
              onChange={(e) =>
                onLayersChange({ ...layers, skinOpacity: Number(e.target.value) / 100 })
              }
              className="clinical-slider w-full"
            />
            <div className="flex justify-between text-[10px] font-mono-tabular text-[var(--text-muted)] mt-1">
              <span>0% X-Ray</span>
              <span>50%</span>
              <span>100% Solid</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <LayerToggleRow
              icon={<Bone className="w-3.5 h-3.5" />}
              label="Internal Foot Skeleton"
              active={layers.showSkeleton}
              onClick={() => toggleLayer('showSkeleton')}
            />
            <LayerToggleRow
              icon={<MoveUpRight className="w-3.5 h-3.5" />}
              label="Tangential Shear Vectors"
              active={layers.showShearVectors}
              onClick={() => toggleLayer('showShearVectors')}
            />
            <LayerToggleRow
              icon={<MapPin className="w-3.5 h-3.5" />}
              label="Anatomical Zone Callout Pins"
              active={layers.showCalloutPins}
              onClick={() => toggleLayer('showCalloutPins')}
            />
            <LayerToggleRow
              icon={<Route className="w-3.5 h-3.5" />}
              label="CoP Migration Trail"
              active={layers.showCopTrail}
              onClick={() => toggleLayer('showCopTrail')}
            />
            <LayerToggleRow
              icon={<Grid3x3 className="w-3.5 h-3.5" />}
              label="2D Sensor Grid Overlay"
              active={layers.showSensorGrid}
              onClick={() => toggleLayer('showSensorGrid')}
            />
          </div>
        </section>

        {/* Doctor Camera Presets */}
        <section
          aria-label="Doctor Camera Presets"
          className="pt-4 border-t border-[var(--border-subtle)]"
        >
          <div className="flex items-center gap-1.5 mb-2.5">
            <Camera className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <h2 className="text-[12px] font-semibold text-[var(--text-secondary)] tracking-wide">
              Doctor Camera Presets
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {CAMERA_PRESETS.map((preset) => {
              const isActive = mode === '3d' && activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    if (mode !== '3d') onModeChange('3d');
                    onSelectPreset(preset.id);
                  }}
                  className={`py-2 px-2.5 text-[12px] font-medium rounded-md border text-left transition-colors truncate cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Dashboard Color Theme & Heatmap Colormap Options */}
        <section
          aria-label="Color & Heatmap Options"
          className="pt-4 border-t border-[var(--border-subtle)]"
        >
          <div className="flex items-center gap-1.5 mb-2.5">
            <Palette className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <h2 className="text-[12px] font-semibold text-[var(--text-secondary)] tracking-wide">
              Color Theme & Heatmap Scale
            </h2>
          </div>

          {/* 4 Dashboard Themes */}
          <div className="text-[11px] text-[var(--text-muted)] mb-1.5">Dashboard Theme</div>
          <div className="grid grid-cols-2 gap-1.5 mb-3">
            {THEME_LIST.map((t) => {
              const active = t.id === themeId;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onThemeChange(t.id)}
                  className={`px-2.5 py-1.5 rounded-md border text-[11.5px] font-medium flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-black/20"
                    style={{ backgroundColor: t.isLight ? '#f8fafc' : t.bgCard, boxShadow: `inset 0 0 0 3px ${t.swatch}` }}
                  />
                  <span className="truncate">{t.name}</span>
                </button>
              );
            })}
          </div>

          {/* 4 Clinical Heatmap Colormaps */}
          <div className="text-[11px] text-[var(--text-muted)] mb-1.5">Heatmap Colormap</div>
          <div className="grid grid-cols-2 gap-1.5">
            {PALETTE_LIST.map((p) => {
              const active = p.id === paletteId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPaletteChange(p.id)}
                  className={`p-2 rounded-md border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="text-[11px] font-medium truncate">{p.name}</div>
                  <div
                    className="mt-1.5 h-1.5 w-full rounded-sm"
                    style={{ background: p.cssGradientHorizontal }}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* Patient Scan Loader */}
        <section
          aria-label="Patient Scan Data"
          className="pt-4 border-t border-[var(--border-subtle)]"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[12px] font-semibold text-[var(--text-secondary)] tracking-wide">
              Patient Scan Data
            </h2>
            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
              {scans.length} loaded
            </span>
          </div>

          <label htmlFor="active-scan-select" className="sr-only">
            Select active patient scan
          </label>
          <select
            id="active-scan-select"
            value={activeScan.id}
            onChange={(e) => onSelectScan(e.target.value)}
            className="w-full mb-2.5 px-2.5 py-2 text-[12px] bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-md text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
          >
            {scans.map((scan) => (
              <option key={scan.id} value={scan.id}>
                {scan.capturedAt} · {scan.scanLabel}
              </option>
            ))}
          </select>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
            }}
            className={`p-3 rounded-lg border border-dashed text-center transition-colors cursor-pointer ${
              dragActive
                ? 'border-[var(--accent-text)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-card)] hover:border-[var(--accent-border)]'
            }`}
          >
            <Upload className="w-4 h-4 text-[var(--accent-text)] mx-auto mb-1" />
            <div className="text-[12px] font-medium text-[var(--text-primary)]">
              Drop data.js, JSON, or CSV scans
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Supports multi-visit files for comparison
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".js,.json,.csv,.txt"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onFilesUploaded(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          {uploadError && (
            <p className="mt-2 text-[11px] text-rose-400 leading-snug">{uploadError}</p>
          )}

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onDownloadPythonScript}
              className="py-1.5 px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] rounded-md transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>process_mat.py</span>
            </button>
            <button
              type="button"
              onClick={() => onModeChange('report')}
              className="py-1.5 px-2.5 text-[11px] font-medium text-white bg-[var(--accent)] hover:opacity-90 rounded-md transition-opacity flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Export PDF</span>
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
};

interface LayerToggleRowProps {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}

const LayerToggleRow: React.FC<LayerToggleRowProps> = ({ icon, label, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md border text-[12px] transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--bg-card)] border-[var(--border-strong)] text-[var(--text-primary)]'
        : 'bg-[var(--bg-sidebar)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
    }`}
  >
    <span className="flex items-center gap-2 truncate">
      <span className={active ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}>
        {icon}
      </span>
      <span className="truncate">{label}</span>
    </span>
    <span
      className={`text-[10px] font-mono-tabular font-semibold tracking-wider px-1.5 py-0.5 rounded shrink-0 ${
        active
          ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
          : 'bg-[var(--bg-input)] text-[var(--text-muted)]'
      }`}
    >
      {active ? 'ON' : 'OFF'}
    </span>
  </button>
);
