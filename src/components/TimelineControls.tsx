/**
 * Clinical Gait Frames Playback & CoP Migration Timeline Controls
 * --------------------------------------------------------------------------
 * Compact bottom-docked HUD over the 3D viewport enabling doctors to:
 *  - Play / Pause multi-frame pressure sequences
 *  - Scrub frame-by-frame through Heel Strike -> Midstance -> Forefoot Loading -> Toe-Off
 *  - Toggle between active gait frames and Peak Envelope composite
 *  - View Step Duration (sec), Dynamic Peak Pressure (kPa), and filtered blank-frame count
 */

import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Layers,
  Pause,
  Play,
} from 'lucide-react';
import { PiStarDataset, ULCER_HIGH_RISK_KPA } from '../data/biomechanics';
import { PressureScaleMode } from '../theme/colorOptions';

export type PlaybackSpeed = 0.25 | 0.5 | 1 | 2;

interface TimelineControlsProps {
  dataset: PiStarDataset;
  scaleMode: PressureScaleMode;
  frameIndex: number | null; // null = Peak Envelope composite
  isPlaying: boolean;
  speed: PlaybackSpeed;
  onTogglePlay: () => void;
  onScrubFrame: (index: number) => void;
  onStepFrame: (delta: number) => void;
  onSelectPeakComposite: () => void;
  onJumpToPeakFrame: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
}

const SPEED_OPTIONS: PlaybackSpeed[] = [0.25, 0.5, 1, 2];

export const TimelineControls: React.FC<TimelineControlsProps> = ({
  dataset,
  scaleMode,
  frameIndex,
  isPlaying,
  speed,
  onTogglePlay,
  onScrubFrame,
  onStepFrame,
  onSelectPeakComposite,
  onJumpToPeakFrame,
  onSpeedChange,
}) => {
  const totalFrames = dataset.frames.length;
  if (totalFrames === 0) return null;

  const isComposite = frameIndex === null;
  const activeIdx = isComposite ? dataset.peakFrameIndex : frameIndex;
  const activeFrame = dataset.frames[activeIdx] || dataset.frames[0];
  const peakPct = totalFrames > 1 ? (dataset.peakFrameIndex / (totalFrames - 1)) * 100 : 50;

  const isDynamicView = scaleMode === 'dynamic' || dataset.scanType === 'dynamic';
  const dynamicPeakKpa = Math.max(
    dataset.metrics.left.peakPressureKpa,
    dataset.metrics.right.peakPressureKpa
  );
  const stepDurationSec =
    dataset.stepDurationSec ??
    dataset.frames[totalFrames - 1]?.timeSec ??
    Number((totalFrames / 20).toFixed(2));

  const displayLeftPeak = isComposite
    ? dataset.metrics.left.peakPressureKpa
    : activeFrame.leftPeakKpa;
  const displayRightPeak = isComposite
    ? dataset.metrics.right.peakPressureKpa
    : activeFrame.rightPeakKpa;
  const displayRightCop = isComposite
    ? dataset.metrics.right.copMm
    : activeFrame.rightCopMm;

  return (
    <div className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(810px,calc(100%-2.5rem))] bg-[var(--bg-sidebar)] border border-[var(--border-strong)] rounded-lg px-3.5 py-2.5 shadow-lg select-none">
      {/* Compact Gait Frames Header & Dynamic Metrics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-[var(--border-subtle)] text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--text-primary)] tracking-wide">
            Gait Frames
          </span>
          <span className="font-mono-tabular text-[var(--text-muted)]">
            {totalFrames} active
            {dataset.blankFramesFiltered > 0
              ? ` · ${dataset.blankFramesFiltered} blank skipped`
              : ''}
          </span>
        </div>

        <div className="flex items-center gap-3 font-mono-tabular">
          {isDynamicView && (
            <>
              <span className="text-[var(--text-secondary)] whitespace-nowrap">
                Step Duration:{' '}
                <strong className="text-[var(--text-primary)]">
                  {stepDurationSec.toFixed(2)} s
                </strong>
              </span>
              <span className="text-[var(--text-secondary)] whitespace-nowrap">
                Dynamic Peak:{' '}
                <strong
                  className={
                    dynamicPeakKpa >= ULCER_HIGH_RISK_KPA
                      ? 'text-rose-500'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {dynamicPeakKpa.toFixed(1)} kPa
                </strong>
              </span>
            </>
          )}
          <span className="text-[var(--text-muted)] hidden md:inline whitespace-nowrap">
            CoP ({displayRightCop.x.toFixed(0)}, {displayRightCop.z.toFixed(0)}) mm
          </span>
        </div>
      </div>

      {/* Top Transport & Telemetry Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Transport Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause gait playback' : 'Play gait playback'}
            className="h-8 px-3 rounded-md bg-[var(--accent)] hover:opacity-90 text-white text-[12px] font-semibold flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            aria-label="Previous frame"
            title="Previous frame"
            className="h-8 w-8 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            aria-label="Next frame"
            title="Next frame"
            className="h-8 w-8 rounded-md bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onJumpToPeakFrame}
            title="Jump to Peak Pressure Frame"
            className={`h-8 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              !isComposite && frameIndex === dataset.peakFrameIndex
                ? 'bg-rose-500/15 border-rose-500/50 text-rose-400'
                : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 shrink-0" />
            <span>Peak Frame</span>
          </button>

          <button
            type="button"
            onClick={onSelectPeakComposite}
            title="Show full-scan Peak Envelope Composite"
            className={`h-8 px-2.5 rounded-md border text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isComposite
                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-text)]'
                : 'bg-[var(--bg-card)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>Envelope</span>
          </button>
        </div>

        {/* Live Telemetry & Speed */}
        <div className="flex items-center gap-3 text-[11px]">
          <div className="flex items-center gap-2 font-mono-tabular">
            <span className="font-sans font-semibold text-[var(--accent-text)] whitespace-nowrap">
              {isComposite ? 'Peak Envelope' : activeFrame.phaseLabel}
            </span>
            <span className="text-[var(--text-muted)]">|</span>
            <span className="text-[var(--text-primary)] whitespace-nowrap">
              {isComposite ? `Peak @ F${dataset.peakFrameIndex + 1}` : `F${activeIdx + 1}/${totalFrames}`}
            </span>
            <span className="text-[var(--text-muted)] whitespace-nowrap">
              {activeFrame.timeSec.toFixed(2)}s
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2 font-mono-tabular text-[11px] pl-2 border-l border-[var(--border-subtle)]">
            <span className="text-[var(--text-muted)]">L</span>
            <span className="text-[var(--text-primary)] font-medium">
              {displayLeftPeak.toFixed(0)}
            </span>
            <span className="text-[var(--text-muted)]">R</span>
            <span
              className={`font-semibold ${
                displayRightPeak >= ULCER_HIGH_RISK_KPA
                  ? 'text-rose-500'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {displayRightPeak.toFixed(0)} kPa
            </span>
          </div>

          {/* Speed Selector */}
          <div
            className="flex items-center bg-[var(--bg-input)] border border-[var(--border-subtle)] rounded-md p-0.5 shrink-0"
            role="group"
            aria-label="Playback speed"
          >
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onSpeedChange(opt)}
                className={`px-1.5 py-0.5 text-[10px] font-mono-tabular font-medium rounded transition-colors cursor-pointer ${
                  speed === opt
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt}×
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrub Timeline Track */}
      <div className="mt-2">
        <div className="relative flex items-center">
          {/* Peak Pressure Frame Marker Tick */}
          <div
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-0.5 h-3.5 bg-rose-500 rounded-full z-10"
            style={{ left: `calc(${peakPct}% - 1px)` }}
            title={`Peak Load Frame (F${dataset.peakFrameIndex + 1})`}
          />
          <input
            type="range"
            aria-label="Scrub plantar pressure sequence timeline"
            min={0}
            max={Math.max(0, totalFrames - 1)}
            step={1}
            value={activeIdx}
            onChange={(e) => onScrubFrame(Number(e.target.value))}
            className="clinical-slider w-full"
          />
        </div>
        {totalFrames <= 6 ? (
          <div className="mt-1 flex items-center justify-between text-[10px] font-mono-tabular text-[var(--text-muted)]">
            {dataset.frames.map((fr, idx) => (
              <button
                key={fr.index}
                type="button"
                onClick={() => onScrubFrame(idx)}
                className={`transition-colors cursor-pointer ${
                  !isComposite && activeIdx === idx
                    ? 'text-[var(--accent-text)] font-semibold'
                    : idx === dataset.peakFrameIndex
                      ? 'text-rose-400 hover:text-rose-300'
                      : 'hover:text-[var(--text-primary)]'
                }`}
              >
                F{idx + 1} · {fr.phaseLabel}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-1 flex items-center justify-between text-[10px] font-mono-tabular text-[var(--text-muted)]">
            <span>0.00s · Heel Strike</span>
            <span className="hidden sm:inline">Midstance</span>
            <span className="text-rose-400">Forefoot Peak (F{dataset.peakFrameIndex + 1})</span>
            <span>
              {(dataset.frames[totalFrames - 1]?.timeSec ?? 2.35).toFixed(2)}s · Toe-Off
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
