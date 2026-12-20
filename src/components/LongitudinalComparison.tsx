/**
 * Longitudinal Time-Series Comparison Module (Multi-Theme & Crisp Heatmaps)
 * --------------------------------------------------------------------------
 * Side-by-side comparison of Baseline (T0), Follow-Up (T1), and Difference
 * (T1 - T0) plantar pressure heatmaps with synchronized crosshair probe,
 * delta KPIs, trajectory chart, and regional anatomical delta table.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Box,
  Minus,
  Upload,
} from 'lucide-react';
import {
  PiStarDataset,
  ULCER_HIGH_RISK_KPA,
  UPSAMPLED_DIM,
  classifyAnatomicalLandmark,
  gridToMm,
} from '../data/biomechanics';
import {
  renderDeltaHeatmapCanvas,
  renderPlantarHeatmapCanvas,
} from '../data/heatmapRenderer';
import {
  DASHBOARD_THEMES,
  DashboardThemeId,
  HEATMAP_PALETTES,
  HeatmapPaletteId,
  PRESSURE_SCALE_CONFIG,
  PressureScaleMode,
} from '../theme/colorOptions';

interface LongitudinalComparisonProps {
  scans: PiStarDataset[];
  baselineId: string;
  followUpId: string;
  themeId: DashboardThemeId;
  paletteId: HeatmapPaletteId;
  scaleMode: PressureScaleMode;
  onBaselineChange: (id: string) => void;
  onFollowUpChange: (id: string) => void;
  onFilesUploaded: (files: FileList) => void;
  onOpenIn3D: (scanId: string) => void;
}

interface SyncedHoverState {
  row: number;
  col: number;
  xFrac: number;
  yFrac: number;
  landmark: string;
  baseKpa: number;
  followKpa: number;
  deltaKpa: number;
}

const REGION_LIST: Array<{
  key: keyof PiStarDataset['metrics']['left']['regionsKpa'];
  label: string;
}> = [
  { key: 'heel', label: 'Calcaneus (Heel)' },
  { key: 'lateralMidfoot', label: 'Lateral Midfoot' },
  { key: 'medialMidfoot', label: 'Medial Longitudinal Arch' },
  { key: 'mt1', label: '1st Metatarsal Head' },
  { key: 'mt23', label: '2nd–3rd Metatarsal Heads' },
  { key: 'mt45', label: '4th–5th Metatarsal Heads' },
  { key: 'hallux', label: 'Hallux (Great Toe)' },
  { key: 'lesserToes', label: 'Lesser Toes (2nd–5th)' },
];

export const LongitudinalComparison: React.FC<LongitudinalComparisonProps> = ({
  scans,
  baselineId,
  followUpId,
  themeId,
  paletteId,
  scaleMode,
  onBaselineChange,
  onFollowUpChange,
  onFilesUploaded,
  onOpenIn3D,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement>(null);
  const followCanvasRef = useRef<HTMLCanvasElement>(null);
  const deltaCanvasRef = useRef<HTMLCanvasElement>(null);

  const [hoverProbe, setHoverProbe] = useState<SyncedHoverState | null>(null);
  const theme = DASHBOARD_THEMES[themeId];
  const palette = HEATMAP_PALETTES[paletteId];
  const maxKpa = PRESSURE_SCALE_CONFIG[scaleMode].maxKpa;

  const baselineScan = useMemo(
    () => scans.find((s) => s.id === baselineId) || scans[0],
    [scans, baselineId]
  );
  const followUpScan = useMemo(
    () => scans.find((s) => s.id === followUpId) || scans[Math.min(1, scans.length - 1)],
    [scans, followUpId]
  );

  const chronologicalScans = useMemo(
    () => [...scans].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)),
    [scans]
  );

  useEffect(() => {
    if (baseCanvasRef.current && baselineScan) {
      renderPlantarHeatmapCanvas(baseCanvasRef.current, baselineScan, {
        lightBackground: theme.isLight,
        paletteId,
        maxKpa,
        showGrid: true,
        showCop: true,
        showHotspot: true,
        showLabels: true,
      });
    }
    if (followCanvasRef.current && followUpScan) {
      renderPlantarHeatmapCanvas(followCanvasRef.current, followUpScan, {
        lightBackground: theme.isLight,
        paletteId,
        maxKpa,
        showGrid: true,
        showCop: true,
        showHotspot: true,
        showLabels: true,
      });
    }
    if (deltaCanvasRef.current && baselineScan && followUpScan) {
      renderDeltaHeatmapCanvas(deltaCanvasRef.current, baselineScan, followUpScan, theme.isLight);
    }
  }, [baselineScan, followUpScan, theme.isLight, paletteId, maxKpa]);

  const handleHeatmapMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!baselineScan || !followUpScan) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xFrac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yFrac = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const col = Math.min(UPSAMPLED_DIM - 1, Math.floor(xFrac * UPSAMPLED_DIM));
    const row = Math.min(UPSAMPLED_DIM - 1, UPSAMPLED_DIM - 1 - Math.floor(yFrac * UPSAMPLED_DIM));
    const { xMm, zMm } = gridToMm(row, col);
    const { landmark } = classifyAnatomicalLandmark(xMm, zMm);
    const baseKpa = baselineScan.upsampledGrid128[row][col];
    const followKpa = followUpScan.upsampledGrid128[row][col];

    setHoverProbe({
      row,
      col,
      xFrac,
      yFrac,
      landmark,
      baseKpa,
      followKpa,
      deltaKpa: followKpa - baseKpa,
    });
  };

  const dLeftPeak =
    followUpScan.metrics.left.peakPressureKpa - baselineScan.metrics.left.peakPressureKpa;
  const dLeftPct =
    (dLeftPeak / Math.max(1, baselineScan.metrics.left.peakPressureKpa)) * 100;

  const dRightPeak =
    followUpScan.metrics.right.peakPressureKpa - baselineScan.metrics.right.peakPressureKpa;
  const dRightPct =
    (dRightPeak / Math.max(1, baselineScan.metrics.right.peakPressureKpa)) * 100;

  const dShear =
    followUpScan.metrics.peakShearNcm2 - baselineScan.metrics.peakShearNcm2;

  const dArchRight =
    followUpScan.metrics.right.archIndex - baselineScan.metrics.right.archIndex;

  return (
    <div className="flex-1 h-full overflow-y-auto clinical-scroll bg-[var(--bg-main)] px-7 py-6 transition-colors duration-200">
      <div className="max-w-[1160px] mx-auto space-y-6">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
              Longitudinal Plantar Comparison
            </h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
              Compare multi-visit patient scans side-by-side to evaluate offloading efficacy or ulcer risk escalation.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 text-[12px] font-medium text-white bg-[var(--accent)] hover:opacity-90 rounded-md transition-opacity flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Add Patient Scans</span>
            </button>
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
        </div>

        {/* Visit Selectors (T0 Baseline vs T1 Follow-Up) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="baseline-scan-select"
                className="block text-[11px] font-mono-tabular text-[var(--text-muted)] mb-1"
              >
                BASELINE SCAN (T0)
              </label>
              <select
                id="baseline-scan-select"
                value={baselineScan.id}
                onChange={(e) => onBaselineChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
              >
                {scans.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.capturedAt} · {s.scanLabel}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => onOpenIn3D(baselineScan.id)}
              className="mt-4 px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D View</span>
            </button>
          </div>

          <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="followup-scan-select"
                className="block text-[11px] font-mono-tabular text-[var(--accent-text)] mb-1"
              >
                FOLLOW-UP SCAN (T1)
              </label>
              <select
                id="followup-scan-select"
                value={followUpScan.id}
                onChange={(e) => onFollowUpChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-[12px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
              >
                {scans.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.capturedAt} · {s.scanLabel}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => onOpenIn3D(followUpScan.id)}
              className="mt-4 px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-text)] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D View</span>
            </button>
          </div>
        </div>

        {/* Key Delta KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <DeltaKpiCard
            title="Left Foot Peak Delta"
            current={`${followUpScan.metrics.left.peakPressureKpa.toFixed(1)} kPa`}
            deltaValue={dLeftPeak}
            deltaUnit="kPa"
            deltaPct={dLeftPct}
          />
          <DeltaKpiCard
            title="Right Foot Peak Delta"
            current={`${followUpScan.metrics.right.peakPressureKpa.toFixed(1)} kPa`}
            deltaValue={dRightPeak}
            deltaUnit="kPa"
            deltaPct={dRightPct}
          />
          <DeltaKpiCard
            title="Peak Shear Stress Delta"
            current={`${followUpScan.metrics.peakShearNcm2.toFixed(2)} N/cm²`}
            deltaValue={dShear}
            deltaUnit="N/cm²"
          />
          <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <div className="text-[11px] text-[var(--text-muted)]">Right Arch Index Shift</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[20px] font-semibold font-mono-tabular text-[var(--text-primary)]">
                {followUpScan.metrics.right.archIndex.toFixed(3)}
              </span>
              <span className="text-[12px] font-mono-tabular text-[var(--text-muted)]">
                ({dArchRight >= 0 ? '+' : ''}
                {dArchRight.toFixed(3)})
              </span>
            </div>
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              {followUpScan.metrics.right.archType}
            </div>
          </div>
        </div>

        {/* Side-by-Side Crisp High-Res Bilateral Heatmaps + Delta Map */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <HeatmapPanel
            title={`Baseline (T0) · ${baselineScan.capturedAt}`}
            subtitle={baselineScan.scanLabel}
            canvasRef={baseCanvasRef}
            hoverProbe={hoverProbe}
            onMouseMove={handleHeatmapMove}
            onMouseLeave={() => setHoverProbe(null)}
            footerRight={`Peak ${Math.max(baselineScan.metrics.left.peakPressureKpa, baselineScan.metrics.right.peakPressureKpa).toFixed(1)} kPa`}
            scaleGradient={palette.cssGradientHorizontal}
            maxLabel={`${maxKpa} kPa`}
            isLight={theme.isLight}
          />
          <HeatmapPanel
            title={`Follow-Up (T1) · ${followUpScan.capturedAt}`}
            subtitle={followUpScan.scanLabel}
            canvasRef={followCanvasRef}
            hoverProbe={hoverProbe}
            onMouseMove={handleHeatmapMove}
            onMouseLeave={() => setHoverProbe(null)}
            footerRight={`Peak ${Math.max(followUpScan.metrics.left.peakPressureKpa, followUpScan.metrics.right.peakPressureKpa).toFixed(1)} kPa`}
            scaleGradient={palette.cssGradientHorizontal}
            maxLabel={`${maxKpa} kPa`}
            isLight={theme.isLight}
          />
          <HeatmapPanel
            title="Difference Map (T1 − T0)"
            subtitle="Cyan = Offloaded · Crimson = Escalated"
            canvasRef={deltaCanvasRef}
            hoverProbe={hoverProbe}
            onMouseMove={handleHeatmapMove}
            onMouseLeave={() => setHoverProbe(null)}
            footerRight={`ΔR ${dRightPeak >= 0 ? '+' : ''}${dRightPeak.toFixed(1)} kPa`}
            scaleGradient="linear-gradient(to right, #38bdf8 0%, #334155 50%, #f59e0b 78%, #dc2626 100%)"
            maxLabel="+25 kPa"
            isDelta
            isLight={theme.isLight}
          />
        </div>

        {/* Synchronized Hover Readout Strip */}
        <div className="px-4 py-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-[12px]">
          {hoverProbe ? (
            <>
              <div className="font-semibold text-[var(--text-primary)]">{hoverProbe.landmark}</div>
              <div className="flex items-center gap-5 font-mono-tabular">
                <span className="text-[var(--text-secondary)]">
                  T0: <strong>{hoverProbe.baseKpa.toFixed(1)}</strong> kPa
                </span>
                <span className="text-[var(--text-secondary)]">
                  T1: <strong>{hoverProbe.followKpa.toFixed(1)}</strong> kPa
                </span>
                <span
                  className={
                    hoverProbe.deltaKpa > 3
                      ? 'text-rose-500 font-semibold'
                      : hoverProbe.deltaKpa < -3
                        ? 'text-sky-500 font-semibold'
                        : 'text-[var(--text-secondary)]'
                  }
                >
                  Δ {hoverProbe.deltaKpa >= 0 ? '+' : ''}
                  {hoverProbe.deltaKpa.toFixed(1)} kPa
                </span>
              </div>
            </>
          ) : (
            <span className="text-[var(--text-muted)]">
              Hover over any heatmap to inspect synchronized T0, T1, and delta kPa values by anatomical zone.
            </span>
          )}
        </div>

        {/* Multi-Visit Longitudinal Trend Chart + Regional Delta Table */}
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
          <div className="xl:col-span-2 p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] flex flex-col">
            <div className="mb-3">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                Peak Pressure Trajectory
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Across {chronologicalScans.length} loaded scans (dashed red = 75 kPa risk)
              </p>
            </div>
            <div className="flex-1 min-h-[210px]">
              <LongitudinalTrendChart scans={chronologicalScans} isLight={theme.isLight} />
            </div>
            <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)] flex items-center gap-4 text-[11px] text-[var(--text-muted)]">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-sky-500 inline-block" /> Left Peak
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-rose-500 inline-block" /> Right Peak
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-amber-500 inline-block" /> R 1st MT
              </span>
            </div>
          </div>

          <div className="xl:col-span-3 p-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-x-auto">
            <h3 className="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
              Regional Anatomical Load Comparison (kPa)
            </h3>
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-medium">Anatomical Zone</th>
                  <th className="py-2 px-2 text-right font-medium">L T0</th>
                  <th className="py-2 px-2 text-right font-medium">L T1</th>
                  <th className="py-2 px-2 text-right font-medium">L Δ</th>
                  <th className="py-2 px-2 text-right font-medium">R T0</th>
                  <th className="py-2 px-2 text-right font-medium">R T1</th>
                  <th className="py-2 pl-2 text-right font-medium">R Δ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
                {REGION_LIST.map((reg) => {
                  const l0 = baselineScan.metrics.left.regionsKpa[reg.key];
                  const l1 = followUpScan.metrics.left.regionsKpa[reg.key];
                  const dl = l1 - l0;
                  const r0 = baselineScan.metrics.right.regionsKpa[reg.key];
                  const r1 = followUpScan.metrics.right.regionsKpa[reg.key];
                  const dr = r1 - r0;
                  const rowHigh = Math.max(l1, r1) >= ULCER_HIGH_RISK_KPA;
                  return (
                    <tr
                      key={reg.key}
                      className={
                        rowHigh
                          ? theme.isLight
                            ? 'bg-rose-50/80'
                            : 'bg-rose-950/25'
                          : ''
                      }
                    >
                      <td className="py-2 pr-3 font-sans text-[var(--text-primary)] whitespace-nowrap">
                        {reg.label}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-muted)]">
                        {l0.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-primary)]">
                        {l1.toFixed(1)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right ${
                          dl > 4
                            ? 'text-rose-500'
                            : dl < -4
                              ? 'text-sky-500'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {dl >= 0 ? '+' : ''}
                        {dl.toFixed(1)}
                      </td>
                      <td className="py-2 px-2 text-right text-[var(--text-muted)]">
                        {r0.toFixed(1)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-semibold ${
                          r1 >= ULCER_HIGH_RISK_KPA
                            ? 'text-rose-500'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {r1.toFixed(1)}
                      </td>
                      <td
                        className={`py-2 pl-2 text-right font-medium ${
                          dr > 4
                            ? 'text-rose-500'
                            : dr < -4
                              ? 'text-sky-500'
                              : 'text-[var(--text-muted)]'
                        }`}
                      >
                        {dr >= 0 ? '+' : ''}
                        {dr.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

const DeltaKpiCard: React.FC<{
  title: string;
  current: string;
  deltaValue: number;
  deltaUnit: string;
  deltaPct?: number;
}> = ({ title, current, deltaValue, deltaUnit, deltaPct }) => {
  const isRising = deltaValue > 0.5;
  const isFalling = deltaValue < -0.5;

  return (
    <div className="p-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
      <div className="text-[11px] text-[var(--text-muted)]">{title}</div>
      <div className="mt-1 text-[20px] font-semibold font-mono-tabular text-[var(--text-primary)]">
        {current}
      </div>
      <div
        className={`mt-1 flex items-center gap-1 text-[11px] font-mono-tabular font-medium ${
          isRising ? 'text-rose-500' : isFalling ? 'text-sky-500' : 'text-[var(--text-muted)]'
        }`}
      >
        {isRising ? (
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
        ) : isFalling ? (
          <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Minus className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>
          {deltaValue >= 0 ? '+' : ''}
          {deltaValue.toFixed(deltaUnit === 'kPa' ? 1 : 2)} {deltaUnit}
          {deltaPct !== undefined
            ? ` (${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%)`
            : ''}
        </span>
      </div>
    </div>
  );
};

const HeatmapPanel: React.FC<{
  title: string;
  subtitle: string;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  hoverProbe: SyncedHoverState | null;
  onMouseMove: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onMouseLeave: () => void;
  footerRight: string;
  scaleGradient: string;
  maxLabel: string;
  isDelta?: boolean;
  isLight: boolean;
}> = ({
  title,
  subtitle,
  canvasRef,
  hoverProbe,
  onMouseMove,
  onMouseLeave,
  footerRight,
  scaleGradient,
  maxLabel,
  isDelta = false,
  isLight,
}) => (
  <div className="rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-hidden flex flex-col">
    <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="text-[12px] font-semibold text-[var(--text-primary)] truncate">{title}</div>
        <div className="text-[11px] text-[var(--text-muted)] truncate">{subtitle}</div>
      </div>
      <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] shrink-0">
        {footerRight}
      </span>
    </div>

    <div className="relative bg-[var(--bg-main)] aspect-[13/14] w-full">
      <canvas
        ref={canvasRef}
        width={420}
        height={452}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
        className="w-full h-full block cursor-crosshair"
      />
      {hoverProbe && (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div
            className={`absolute top-0 bottom-0 w-px ${isLight ? 'bg-slate-900/45' : 'bg-white/45'}`}
            style={{ left: `${hoverProbe.xFrac * 100}%` }}
          />
          <div
            className={`absolute left-0 right-0 h-px ${isLight ? 'bg-slate-900/45' : 'bg-white/45'}`}
            style={{ top: `${hoverProbe.yFrac * 100}%` }}
          />
        </div>
      )}
    </div>

    <div className="px-3.5 py-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[10px] font-mono-tabular text-[var(--text-muted)]">
      <span>{isDelta ? '-25 kPa' : '0 kPa'}</span>
      <div className="h-2 flex-1 rounded-sm" style={{ background: scaleGradient }} />
      <span>{maxLabel}</span>
    </div>
  </div>
);

const LongitudinalTrendChart: React.FC<{ scans: PiStarDataset[]; isLight: boolean }> = ({
  scans,
  isLight,
}) => {
  const width = 420;
  const height = 210;
  const padL = 34;
  const padR = 16;
  const padT = 14;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const maxKpa = 100;

  const xAt = (i: number) =>
    scans.length <= 1 ? padL + plotW / 2 : padL + (i / (scans.length - 1)) * plotW;
  const yAt = (kpa: number) => padT + plotH - (Math.min(maxKpa, kpa) / maxKpa) * plotH;

  const makePath = (getter: (s: PiStarDataset) => number) =>
    scans
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(getter(s)).toFixed(1)}`)
      .join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full">
      {[0, 25, 50, 75, 100].map((v) => {
        const y = yAt(v);
        const isRisk = v === 75;
        return (
          <g key={v}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke={isRisk ? '#ef4444' : isLight ? '#cbd5e1' : '#1e293b'}
              strokeDasharray={isRisk ? '4 4' : undefined}
              strokeWidth={isRisk ? 1.2 : 1}
            />
            <text
              x={padL - 6}
              y={y + 3.5}
              textAnchor="end"
              fill={isRisk ? '#ef4444' : '#64748b'}
              fontSize="10"
              fontFamily="IBM Plex Mono, monospace"
            >
              {v}
            </text>
          </g>
        );
      })}

      <path
        d={makePath((s) => s.metrics.left.peakPressureKpa)}
        fill="none"
        stroke="#0ea5e9"
        strokeWidth={2}
      />
      <path
        d={makePath((s) => s.metrics.right.peakPressureKpa)}
        fill="none"
        stroke="#f43f5e"
        strokeWidth={2.2}
      />
      <path
        d={makePath((s) => s.metrics.right.regionsKpa.mt1)}
        fill="none"
        stroke="#f59e0b"
        strokeWidth={1.6}
        strokeDasharray="3 3"
      />

      {scans.map((s, i) => {
        const x = xAt(i);
        return (
          <g key={s.id}>
            <circle cx={x} cy={yAt(s.metrics.left.peakPressureKpa)} r={3.5} fill="#0ea5e9" />
            <circle cx={x} cy={yAt(s.metrics.right.peakPressureKpa)} r={4} fill="#f43f5e" />
            <text
              x={x}
              y={height - 8}
              textAnchor="middle"
              fill={isLight ? '#475569' : '#94a3b8'}
              fontSize="9.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              {s.capturedAt.slice(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
