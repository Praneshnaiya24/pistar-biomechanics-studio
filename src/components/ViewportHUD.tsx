/**
 * 3D Clinical Viewport HUD Overlay (Multi-Theme & Multi-Palette Synced)
 * --------------------------------------------------------------------------
 * Renders:
 *  - Compact Top Bar: Scan title, Static/Dynamic scale toggle, Import CSV/TXT,
 *    Device popover trigger + live mat detection status badge, and Export 3D PDF
 *  - Calibrated kPa Clinical Colorbar Legend matching active HeatmapPaletteId & PressureScaleMode
 *  - Projected 3D->2D Anatomical Zone Callout Pins
 *  - Interactive Floating Hover / Pinned Clinical Inspector Tooltip
 */

import React, { useRef, useState } from 'react';
import { Check, Cpu, FileDown, Upload, X } from 'lucide-react';
import { PiStarDataset, ULCER_HIGH_RISK_KPA } from '../data/biomechanics';
import { InspectorProbeData, ProjectedCalloutPin } from '../scene/BiomechanicsScene';
import { LiveMatSnapshot } from '../services/liveMatStream';
import {
  DASHBOARD_THEMES,
  DashboardThemeId,
  HEATMAP_PALETTES,
  HeatmapPaletteId,
  PRESSURE_SCALE_CONFIG,
  PressureScaleMode,
} from '../theme/colorOptions';
import { LiveDevicePopover } from './LiveDevicePopover';

interface ViewportHUDProps {
  probe: InspectorProbeData | null;
  onDismissPinnedProbe: () => void;
  calloutPins: ProjectedCalloutPin[];
  showCalloutPins: boolean;
  scanLabel: string;
  themeId: DashboardThemeId;
  paletteId: HeatmapPaletteId;
  scaleMode: PressureScaleMode;
  onScaleModeChange: (mode: PressureScaleMode) => void;
  onFilesUploaded: (files: FileList) => void;
  onQuickExportPdf: () => void;
  // Live Mat Device Connection
  liveStatus: LiveMatSnapshot;
  lastCapturedScan: PiStarDataset | null;
  onConnectSerial: () => void;
  onDisconnectDevice: () => void;
  onBaudRateChange: (rate: number) => void;
  onCalibrationMultiplierChange: (mult: number) => void;
  onZeroTare: () => void;
  onToggleSimulator: () => void;
  onRecordStatic5s: () => void;
  onToggleDynamicRecord: () => void;
  onPushCapturedToCompare: (scanId: string) => void;
  onPushCapturedToReport: (scanId: string) => void;
}

export const ViewportHUD: React.FC<ViewportHUDProps> = ({
  probe,
  onDismissPinnedProbe,
  calloutPins,
  showCalloutPins,
  scanLabel,
  themeId,
  paletteId,
  scaleMode,
  onScaleModeChange,
  onFilesUploaded,
  onQuickExportPdf,
  liveStatus,
  lastCapturedScan,
  onConnectSerial,
  onDisconnectDevice,
  onBaudRateChange,
  onCalibrationMultiplierChange,
  onZeroTare,
  onToggleSimulator,
  onRecordStatic5s,
  onToggleDynamicRecord,
  onPushCapturedToCompare,
  onPushCapturedToReport,
}) => {
  const [exportedRecently, setExportedRecently] = useState(false);
  const [deviceOpen, setDeviceOpen] = useState(false);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const theme = DASHBOARD_THEMES[themeId];
  const palette = HEATMAP_PALETTES[paletteId];
  const scaleConfig = PRESSURE_SCALE_CONFIG[scaleMode];

  const isStreaming =
    liveStatus.connectionState === 'connected' || liveStatus.connectionState === 'simulated';

  const handleQuickExport = () => {
    onQuickExportPdf();
    setExportedRecently(true);
    window.setTimeout(() => setExportedRecently(false), 2200);
  };

  const probeRisk =
    probe && probe.pressureKpa >= ULCER_HIGH_RISK_KPA
      ? { label: 'Ulcer Risk', cls: 'text-rose-500' }
      : probe && probe.pressureKpa >= 55
        ? { label: 'Elevated', cls: 'text-amber-500' }
        : { label: 'Nominal', cls: 'text-emerald-500' };

  const liveBadge =
    isStreaming || liveStatus.detectionStatus === 'complete'
      ? liveStatus.detectionStatus === 'scanning'
        ? {
            text: 'Foot Detected — Scanning',
            cls: theme.isLight
              ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
              : 'bg-emerald-950/90 border-emerald-500/60 text-emerald-300',
          }
        : liveStatus.detectionStatus === 'calibrating'
          ? {
              text: `Zeroing (${liveStatus.tareProgress}/10)`,
              cls: theme.isLight
                ? 'bg-amber-50 border-amber-400 text-amber-800'
                : 'bg-amber-950/90 border-amber-500/60 text-amber-300',
            }
          : liveStatus.detectionStatus === 'complete'
            ? {
                text: 'Scan Complete',
                cls: theme.isLight
                  ? 'bg-sky-50 border-sky-400 text-sky-800'
                  : 'bg-sky-950/90 border-sky-500/60 text-sky-300',
              }
            : {
                text: 'Mat Empty / Waiting',
                cls: 'bg-[var(--bg-sidebar)] border-[var(--border-strong)] text-[var(--text-secondary)]',
              }
      : null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
      {/* Top-Left Clinical Toolbar: Scan Title + Scale Toggle + Import CSV/TXT + Device + Export 3D PDF */}
      <div className="absolute top-3.5 left-5 right-[150px] flex flex-wrap items-center gap-2 text-[12px]">
        <div className="flex items-center gap-2 mr-1">
          <span className="font-semibold text-[var(--text-primary)] truncate max-w-[260px]">
            {isStreaming
              ? liveStatus.simulating
                ? 'Live Mat Simulator (20 Hz)'
                : 'USB Live Mat Stream (20 Hz)'
              : scanLabel}
          </span>
          <span className="text-[var(--text-muted)] hidden 2xl:inline" aria-hidden="true">
            ·
          </span>
          <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] hidden 2xl:inline">
            7.0 mm · 20 Hz
          </span>
        </div>

        {/* Static (0-250 kPa) vs Dynamic (0-950 kPa) Pressure Scale Toggle */}
        <div
          className="pointer-events-auto inline-flex items-center p-0.5 rounded-md bg-[var(--bg-sidebar)] border border-[var(--border-strong)] shadow-sm shrink-0"
          role="group"
          aria-label="Pressure scale range"
        >
          <button
            type="button"
            onClick={() => onScaleModeChange('static')}
            className={`h-6 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              scaleMode === 'static'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Static (0–250 kPa)
          </button>
          <button
            type="button"
            onClick={() => onScaleModeChange('dynamic')}
            className={`h-6 px-2 rounded text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              scaleMode === 'dynamic'
                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            Dynamic (0–950 kPa)
          </button>
        </div>

        {/* Device Button + Anchored Live Mat Connection Popover */}
        <div className="relative pointer-events-auto shrink-0">
          <button
            type="button"
            data-device-popover-trigger="true"
            onClick={() => setDeviceOpen((v) => !v)}
            aria-expanded={deviceOpen}
            className={`h-7 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isStreaming || deviceOpen
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                : 'bg-[var(--bg-sidebar)] border-[var(--border-strong)] hover:border-[var(--accent-border)] text-[var(--text-primary)] hover:text-[var(--accent-text)]'
            }`}
            title="Connect USB Velostat 32x32 mat via Web Serial or test with live simulator"
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>Device</span>
            {isStreaming && (
              <span className="font-mono-tabular text-[10px] opacity-90">
                · {liveStatus.simulating ? 'SIM' : 'USB'}
              </span>
            )}
          </button>

          <LiveDevicePopover
            open={deviceOpen}
            onClose={() => setDeviceOpen(false)}
            status={liveStatus}
            lastCapturedScan={lastCapturedScan}
            onConnectSerial={onConnectSerial}
            onDisconnect={onDisconnectDevice}
            onBaudRateChange={onBaudRateChange}
            onCalibrationMultiplierChange={onCalibrationMultiplierChange}
            onZeroTare={onZeroTare}
            onToggleSimulator={onToggleSimulator}
            onRecordStatic5s={onRecordStatic5s}
            onToggleDynamicRecord={onToggleDynamicRecord}
            onPushCapturedToCompare={onPushCapturedToCompare}
            onPushCapturedToReport={onPushCapturedToReport}
          />
        </div>

        {/* Live Mat Auto-Detection Status Badge */}
        {liveBadge && (
          <div
            className={`pointer-events-auto h-7 px-2.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0 ${liveBadge.cls}`}
          >
            <span>{liveBadge.text}</span>
            {liveStatus.recordingMode !== 'none' && (
              <span className="font-mono-tabular text-[10px] text-rose-400 ml-0.5">
                · REC {liveStatus.recordingElapsedSec.toFixed(1)}s
              </span>
            )}
          </div>
        )}

        {/* Non-Intrusive Raw Mat CSV / TXT Upload Button */}
        <button
          type="button"
          onClick={() => csvInputRef.current?.click()}
          className="pointer-events-auto h-7 px-2.5 rounded-md bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:border-[var(--accent-border)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-[11px] font-medium flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Import 32x32 single-frame or multi-frame PistarTech CSV / TXT pressure matrix"
        >
          <Upload className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
          <span>Import Mat CSV/TXT</span>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,.txt,.json,.js"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onFilesUploaded(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </button>

        {/* One-Click 3D Snapshot PDF Export */}
        <button
          type="button"
          onClick={handleQuickExport}
          className="pointer-events-auto h-7 px-2.5 rounded-md bg-[var(--bg-sidebar)] border border-[var(--border-strong)] hover:border-[var(--accent-border)] text-[var(--text-primary)] hover:text-[var(--accent-text)] text-[11px] font-medium flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Download structured jsPDF diagnostic report with current 3D viewport snapshots, peak pressures, and risk flags"
        >
          {exportedRecently ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>PDF Saved</span>
            </>
          ) : (
            <>
              <FileDown className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
              <span>Export 3D PDF</span>
            </>
          )}
        </button>
      </div>

      {/* Top-Right Calibrated kPa Clinical Colorbar Legend (Remaps dynamically to Static 0-250 / Dynamic 0-950) */}
      <div className="absolute top-3.5 right-5 bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] rounded-lg p-3 w-[126px] shadow-sm">
        <div className="text-[10px] font-mono-tabular text-[var(--text-muted)] leading-tight">
          {palette.name.toUpperCase()}
        </div>
        <div className="text-[9.5px] font-mono-tabular text-[var(--accent-text)] font-semibold mb-2">
          {scaleMode === 'static' ? 'STATIC 0–250' : 'DYNAMIC 0–950'}
        </div>
        <div className="flex items-stretch gap-2.5">
          <div
            className="w-3 h-36 rounded-sm border border-[var(--border-strong)] shrink-0"
            style={{ background: palette.cssGradientVertical }}
          />
          <div className="flex flex-col justify-between text-[10px] font-mono-tabular text-[var(--text-secondary)] leading-none py-0.5">
            {scaleConfig.ticks.map((tick, idx) => (
              <span
                key={tick}
                className={
                  idx === 0
                    ? 'text-rose-500 font-semibold'
                    : idx === scaleConfig.ticks.length - 1
                      ? 'text-[var(--text-muted)]'
                      : ''
                }
              >
                {idx === 0
                  ? `${tick}+`
                  : idx === scaleConfig.ticks.length - 1
                    ? `${tick} kPa`
                    : `${tick}`}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Projected 3D Anatomical Zone Callout Pins */}
      {showCalloutPins &&
        calloutPins.map((pin) =>
          pin.visible ? (
            <div
              key={pin.id}
              className="absolute -translate-x-1/2 -translate-y-full transition-opacity duration-150"
              style={{
                left: `${pin.screenX}px`,
                top: `${pin.screenY - 8}px`,
              }}
            >
              <div
                className={`px-2.5 py-1.5 rounded-md border text-[11px] leading-tight whitespace-nowrap shadow-sm ${
                  pin.severity === 'high'
                    ? theme.isLight
                      ? 'bg-rose-50 border-rose-400 text-rose-900'
                      : 'bg-[#1f0a12] border-rose-500/70 text-rose-100'
                    : pin.severity === 'elevated'
                      ? theme.isLight
                        ? 'bg-amber-50 border-amber-400 text-amber-900'
                        : 'bg-[#1c1408] border-amber-500/60 text-amber-100'
                      : 'bg-[var(--bg-sidebar)] border-[var(--border-strong)] text-[var(--text-primary)]'
                }`}
              >
                <div className="font-semibold">{pin.label}</div>
                <div className="font-mono-tabular text-[10px] opacity-85 mt-0.5">{pin.detail}</div>
              </div>
              <div
                className={`w-px h-3 mx-auto ${
                  pin.severity === 'high' ? 'bg-rose-500' : 'bg-[var(--accent-text)]'
                }`}
              />
            </div>
          ) : null
        )}

      {/* Interactive Hover / Pinned Clinical Inspector Tooltip */}
      {probe && (
        <div
          className={`absolute z-20 w-[238px] bg-[var(--bg-sidebar)] border rounded-lg p-3 shadow-lg ${
            probe.pinned
              ? 'pointer-events-auto border-[var(--accent-border)]'
              : 'pointer-events-none border-[var(--border-strong)]'
          }`}
          style={{
            left: `min(calc(100% - 252px), max(14px, ${probe.screenX + 16}px))`,
            top: `min(calc(100% - 148px), max(14px, ${probe.screenY - 12}px))`,
          }}
        >
          <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
            <div>
              <div className="text-[12px] font-semibold text-[var(--text-primary)] leading-snug">
                {probe.landmark}
              </div>
              <div className="text-[10px] font-mono-tabular text-[var(--text-muted)] mt-0.5">
                X {probe.xMm >= 0 ? `+${probe.xMm}` : probe.xMm} mm · Y{' '}
                {probe.zMm >= 0 ? `+${probe.zMm}` : probe.zMm} mm
              </div>
            </div>
            {probe.pinned && (
              <button
                type="button"
                onClick={onDismissPinnedProbe}
                aria-label="Close pinned readout"
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <div className="text-[10px] text-[var(--text-muted)]">Local Pressure</div>
              <div className="text-[15px] font-mono-tabular font-semibold text-[var(--text-primary)]">
                {probe.pressureKpa.toFixed(1)}{' '}
                <span className="text-[10px] font-normal text-[var(--text-muted)]">kPa</span>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--text-muted)]">Est. Shear Stress</div>
              <div className="text-[15px] font-mono-tabular font-semibold text-amber-500">
                {probe.shearNcm2.toFixed(2)}{' '}
                <span className="text-[10px] font-normal text-[var(--text-muted)]">N/cm²</span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px]">
            <span className="text-[var(--text-muted)]">Tissue Status</span>
            <span className={`font-semibold ${probeRisk.cls}`}>{probeRisk.label}</span>
          </div>
        </div>
      )}

      {/* Subtle Navigation Hint */}
      <div className="hidden xl:block absolute top-14 left-5 text-[11px] text-[var(--text-muted)]">
        Drag to orbit · Scroll to zoom · Click foot to pin readout · Space to play/pause
      </div>
    </div>
  );
};
