/**
 * Non-Intrusive Live Mat Connection Popover (Web Serial + Tare + Recording + 20 Hz Simulator)
 * -------------------------------------------------------------------------------------------
 * Anchored cleanly below the "Device" button in the top bar without disrupting any existing
 * 3D controls, shaders, X-ray toggles, Compare view, or PDF Composer.
 */

import React, { useEffect, useRef } from 'react';
import {
  Activity,
  CheckCircle2,
  Circle,
  Cpu,
  FileText,
  GitCompareArrows,
  Plug,
  Play,
  RotateCcw,
  Square,
  Unplug,
  X,
} from 'lucide-react';
import { PiStarDataset } from '../data/biomechanics';
import {
  BAUD_RATE_OPTIONS,
  LiveMatSnapshot,
} from '../services/liveMatStream';

interface LiveDevicePopoverProps {
  open: boolean;
  onClose: () => void;
  status: LiveMatSnapshot;
  lastCapturedScan: PiStarDataset | null;
  onConnectSerial: () => void;
  onDisconnect: () => void;
  onBaudRateChange: (rate: number) => void;
  onCalibrationMultiplierChange: (mult: number) => void;
  onZeroTare: () => void;
  onToggleSimulator: () => void;
  onRecordStatic5s: () => void;
  onToggleDynamicRecord: () => void;
  onPushCapturedToCompare: (scanId: string) => void;
  onPushCapturedToReport: (scanId: string) => void;
}

const MULT_PRESETS = [0.1, 0.5, 1.0, 2.0];

export const LiveDevicePopover: React.FC<LiveDevicePopoverProps> = ({
  open,
  onClose,
  status,
  lastCapturedScan,
  onConnectSerial,
  onDisconnect,
  onBaudRateChange,
  onCalibrationMultiplierChange,
  onZeroTare,
  onToggleSimulator,
  onRecordStatic5s,
  onToggleDynamicRecord,
  onPushCapturedToCompare,
  onPushCapturedToReport,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current && !panelRef.current.contains(target)) {
        const trigger = (e.target as HTMLElement)?.closest?.('[data-device-popover-trigger="true"]');
        if (!trigger) onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleMouseDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isStreaming =
    status.connectionState === 'connected' || status.connectionState === 'simulated';
  const isUsbConnected = status.connectionState === 'connected';
  const isConnecting = status.connectionState === 'connecting';

  const statusPill =
    status.detectionStatus === 'scanning'
      ? { label: 'Foot Detected — Scanning', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40' }
      : status.detectionStatus === 'calibrating'
        ? { label: `Zeroing Baseline (${status.tareProgress}/10)`, cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40' }
        : status.detectionStatus === 'complete'
          ? { label: 'Scan Complete', cls: 'bg-sky-500/15 text-sky-400 border-sky-500/40' }
          : isStreaming
            ? { label: 'Mat Empty / Waiting', cls: 'bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-strong)]' }
            : { label: 'Standby (Offline)', cls: 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)]' };

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Live Mat Connection"
      className="pointer-events-auto absolute top-11 left-0 z-40 w-[336px] bg-[var(--bg-sidebar)] border border-[var(--border-strong)] rounded-lg shadow-2xl p-3.5 text-[12px] text-[var(--text-primary)] select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-[12.5px] leading-tight truncate">
              Live Mat Connection
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] font-mono-tabular">
              32×32 Velostat · Web Serial 20 Hz
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close device panel"
          className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Live Status Strip */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${statusPill.cls}`}
        >
          <Activity className="w-3 h-3 shrink-0" />
          <span>{statusPill.label}</span>
        </span>
        {isStreaming && (
          <span className="text-[10.5px] font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
            {status.fps} Hz · {status.activeCells} cells
          </span>
        )}
      </div>

      {/* Section 1: USB Web Serial Connection */}
      <div className="mt-3 p-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="pistar-baud-select"
            className="text-[11px] text-[var(--text-muted)] font-medium"
          >
            Baud Rate
          </label>
          <select
            id="pistar-baud-select"
            value={status.baudRate}
            disabled={isUsbConnected || isConnecting}
            onChange={(e) => onBaudRateChange(Number(e.target.value))}
            className="px-2 py-1 text-[11px] font-mono-tabular bg-[var(--bg-input)] border border-[var(--border-strong)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)] disabled:opacity-60"
          >
            {BAUD_RATE_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {b} bps
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {!isUsbConnected ? (
            <button
              type="button"
              onClick={onConnectSerial}
              disabled={isConnecting}
              className="flex-1 h-8 px-3 rounded-md bg-[var(--accent)] hover:opacity-90 disabled:opacity-60 text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-opacity whitespace-nowrap cursor-pointer"
            >
              <Plug className="w-3.5 h-3.5 shrink-0" />
              <span>{isConnecting ? 'Requesting Port...' : 'Connect Live Mat (USB)'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onDisconnect}
              className="flex-1 h-8 px-3 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Unplug className="w-3.5 h-3.5 shrink-0" />
              <span>Disconnect USB Mat</span>
            </button>
          )}
        </div>

        {status.errorMessage && (
          <div className="text-[10.5px] text-rose-400 leading-snug pt-0.5">
            {status.errorMessage}
          </div>
        )}
      </div>

      {/* Section 2: Baseline Calibration & ADC -> kPa Multiplier */}
      <div className="mt-2.5 p-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              Baseline Noise Tare
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              {status.isCalibrated
                ? '10-frame empty floor active'
                : isStreaming
                  ? `Capturing empty mat (${status.tareProgress}/10)...`
                  : 'Auto-zeros first 10 frames on connect'}
            </div>
          </div>
          <button
            type="button"
            onClick={onZeroTare}
            disabled={!isStreaming}
            className="h-7 px-2.5 rounded-md bg-[var(--bg-input)] border border-[var(--border-strong)] hover:border-[var(--accent-border)] disabled:opacity-45 text-[11px] font-medium text-[var(--text-primary)] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3 h-3 shrink-0" />
            <span>Zero / Tare Mat</span>
          </button>
        </div>

        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="pistar-cal-mult"
              className="text-[11px] font-medium text-[var(--text-secondary)]"
            >
              Calibration (ADC → kPa)
            </label>
            <div className="flex items-center gap-1">
              <input
                id="pistar-cal-mult"
                type="number"
                step="0.05"
                min="0.01"
                max="50"
                value={status.calibrationMultiplier}
                onChange={(e) => onCalibrationMultiplierChange(Number(e.target.value))}
                className="w-16 px-1.5 py-0.5 text-right text-[11px] font-mono-tabular bg-[var(--bg-input)] border border-[var(--border-strong)] rounded text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
              />
              <span className="text-[10.5px] font-mono-tabular text-[var(--text-muted)]">×</span>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {MULT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onCalibrationMultiplierChange(preset)}
                className={`py-0.5 text-[10.5px] font-mono-tabular rounded border transition-colors cursor-pointer ${
                  Math.abs(status.calibrationMultiplier - preset) < 0.005
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)] font-semibold'
                    : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {preset.toFixed(1)}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Section 3: Auto-Capture (5s Static & Dynamic Recording) */}
      <div className="mt-2.5 p-2.5 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            Live Scan Capture
          </span>
          {status.recordingMode !== 'none' && (
            <span className="text-[10.5px] font-mono-tabular text-rose-400 font-semibold">
              REC {status.recordingElapsedSec.toFixed(1)}s · {status.recordingFrameCount}f
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!isStreaming || status.recordingMode !== 'none'}
            onClick={onRecordStatic5s}
            className="h-8 px-2 rounded-md bg-[var(--bg-input)] border border-[var(--border-strong)] hover:border-[var(--accent-border)] disabled:opacity-45 text-[11px] font-medium text-[var(--text-primary)] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Circle className="w-3 h-3 text-rose-500 fill-rose-500 shrink-0" />
            <span>Record 5s Static</span>
          </button>

          <button
            type="button"
            disabled={!isStreaming || status.recordingMode === 'static5s'}
            onClick={onToggleDynamicRecord}
            className={`h-8 px-2 rounded-md border text-[11px] font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              status.recordingMode === 'dynamic'
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-[var(--bg-input)] border-[var(--border-strong)] hover:border-[var(--accent-border)] text-[var(--text-primary)]'
            }`}
          >
            {status.recordingMode === 'dynamic' ? (
              <>
                <Square className="w-3 h-3 fill-current shrink-0" />
                <span>Stop Dynamic</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current shrink-0" />
                <span>Dynamic Record</span>
              </>
            )}
          </button>
        </div>

        {/* Progress Bar during 5s static capture */}
        {status.recordingMode === 'static5s' && (
          <div className="w-full h-1.5 rounded-full bg-[var(--bg-input)] overflow-hidden">
            <div
              className="h-full bg-rose-500 transition-all duration-100"
              style={{ width: `${Math.min(100, (status.recordingElapsedSec / 5.0) * 100)}%` }}
            />
          </div>
        )}

        {/* Push captured scan straight into Compare (T0/T1) or Clinical PDF Composer */}
        {lastCapturedScan && (
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Captured: {lastCapturedScan.scanLabel}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onPushCapturedToCompare(lastCapturedScan.id);
                  onClose();
                }}
                className="h-7 px-2 rounded bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent-text)] text-[10.5px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <GitCompareArrows className="w-3 h-3 shrink-0" />
                <span>Compare (T0/T1)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onPushCapturedToReport(lastCapturedScan.id);
                  onClose();
                }}
                className="h-7 px-2 rounded bg-[var(--accent)] text-white text-[10.5px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3 h-3 shrink-0" />
                <span>PDF Report</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 4: Hardware-Free Demo Simulator Toggle */}
      <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[11.5px] font-medium text-[var(--text-primary)]">
            Simulate Person Stepping On
          </div>
          <div className="text-[10px] text-[var(--text-muted)] truncate">
            {status.simulating
              ? `20 Hz · ${status.simPhaseLabel}`
              : '20 Hz: Empty → Step On → Stand → Lift Off'}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={status.simulating}
          onClick={onToggleSimulator}
          className={`relative w-10 h-5 rounded-full transition-colors shrink-0 cursor-pointer border ${
            status.simulating
              ? 'bg-[var(--accent)] border-[var(--accent-border)]'
              : 'bg-[var(--bg-input)] border-[var(--border-strong)]'
          }`}
        >
          <span
            className={`block w-3.5 h-3.5 rounded-full bg-white shadow transition-transform ${
              status.simulating ? 'translate-x-5' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
    </div>
  );
};
