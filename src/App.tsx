/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import processMatScriptRaw from '../process_mat.py?raw';
import {
  DEFAULT_PATIENT_METADATA,
  PatientMetadata,
  PiStarDataset,
  TimeSeriesFrame,
  generateDefaultLongitudinalScans,
  loadExternalWindowData,
  parseUploadedScanFile,
} from './data/biomechanics';
import {
  BiomechanicsScene,
  CameraPresetId,
  InspectorProbeData,
  ProjectedCalloutPin,
  SceneLayerState,
} from './scene/BiomechanicsScene';
import {
  DASHBOARD_THEMES,
  DashboardThemeId,
  HeatmapPaletteId,
  PressureScaleMode,
} from './theme/colorOptions';
import {
  LiveMatSnapshot,
  LiveMatStreamController,
  isWebSerialSupported,
} from './services/liveMatStream';
import { ClinicalSidebar, WorkspaceMode } from './components/ClinicalSidebar';
import { ViewportHUD } from './components/ViewportHUD';
import { PlaybackSpeed, TimelineControls } from './components/TimelineControls';
import { LongitudinalComparison } from './components/LongitudinalComparison';
import { ClinicalPdfReport } from './components/ClinicalPdfReport';
import { exportClinicalPdfReport } from './utils/pdfExport';

const INITIAL_LIVE_STATUS: LiveMatSnapshot = {
  connectionState: 'disconnected',
  detectionStatus: 'idle',
  baudRate: 115200,
  calibrationMultiplier: 1.0,
  tareProgress: 0,
  isCalibrated: false,
  activeCells: 0,
  fps: 0,
  simulating: false,
  simPhaseLabel: 'Standby',
  recordingMode: 'none',
  recordingElapsedSec: 0,
  recordingFrameCount: 0,
  errorMessage: null,
  serialSupported: isWebSerialSupported(),
};

export default function App() {
  const [scans, setScans] = useState<PiStarDataset[]>(() => {
    const builtIn = generateDefaultLongitudinalScans();
    const external = loadExternalWindowData();
    return external ? [...builtIn, external] : builtIn;
  });

  const [activeScanId, setActiveScanId] = useState<string>(() => {
    const external = loadExternalWindowData();
    return external ? external.id : 'scan-2026-12';
  });

  const [baselineId, setBaselineId] = useState<string>('scan-2026-01');
  const [followUpId, setFollowUpId] = useState<string>('scan-2026-12');

  const [mode, setMode] = useState<WorkspaceMode>('3d');
  const [themeId, setThemeId] = useState<DashboardThemeId>('obsidian');
  const [paletteId, setPaletteId] = useState<HeatmapPaletteId>('clinical');
  const [scaleMode, setScaleMode] = useState<PressureScaleMode>('static');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [patient, setPatient] = useState<PatientMetadata>(DEFAULT_PATIENT_METADATA);

  // Time-series playback state (null = Peak Envelope composite)
  const [frameIndex, setFrameIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);

  // Live Mat Connection state (Web Serial USB + 20 Hz Simulator)
  const [liveStatus, setLiveStatus] = useState<LiveMatSnapshot>(INITIAL_LIVE_STATUS);
  const [liveFrame, setLiveFrame] = useState<TimeSeriesFrame | null>(null);
  const [lastCapturedScan, setLastCapturedScan] = useState<PiStarDataset | null>(null);
  const lastLiveKpiSyncRef = useRef<number>(0);
  const liveControllerRef = useRef<LiveMatStreamController | null>(null);

  // Default 60% skin opacity so skeleton & glowing mat heatmap underneath both read clearly immediately
  const [layers, setLayers] = useState<SceneLayerState>({
    skinOpacity: 0.6,
    showSkeleton: true,
    showShearVectors: true,
    showCalloutPins: true,
    showSensorGrid: false,
    showCopTrail: true,
  });
  const [activePreset, setActivePreset] = useState<CameraPresetId>('overview');

  const [probe, setProbe] = useState<InspectorProbeData | null>(null);
  const [calloutPins, setCalloutPins] = useState<ProjectedCalloutPin[]>([]);

  const canvasMountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BiomechanicsScene | null>(null);

  const activeScan = useMemo(
    () => scans.find((s) => s.id === activeScanId) || scans[scans.length - 1],
    [scans, activeScanId]
  );

  const baselineScan = useMemo(
    () => scans.find((s) => s.id === baselineId) || null,
    [scans, baselineId]
  );

  const isLiveStreaming =
    liveStatus.connectionState === 'connected' || liveStatus.connectionState === 'simulated';

  // Initialize Live Mat Stream Controller once
  useEffect(() => {
    const controller = new LiveMatStreamController({
      onStatusChange: (snap) => {
        setLiveStatus(snap);
        if (snap.connectionState === 'disconnected' || snap.connectionState === 'error') {
          setLiveFrame(null);
          sceneRef.current?.setLiveFrame(null);
        }
      },
      onLiveFrame: (ev) => {
        // Push directly to Three.js WebGL scene at full 20 Hz with zero React re-render overhead
        sceneRef.current?.setLiveFrame(ev.frame, ev.trail);
        // Throttle React KPI card state updates to ~10 Hz
        const now = performance.now();
        if (now - lastLiveKpiSyncRef.current >= 95) {
          lastLiveKpiSyncRef.current = now;
          setLiveFrame(ev.frame);
        }
      },
      onScanCaptured: (dataset, recMode) => {
        setScans((prev) => [...prev, dataset]);
        setLastCapturedScan(dataset);
        setActiveScanId(dataset.id);
        setFollowUpId(dataset.id);
        setScaleMode(recMode === 'dynamic' ? 'dynamic' : 'static');
      },
    });
    liveControllerRef.current = controller;
    return () => {
      controller.dispose();
      liveControllerRef.current = null;
    };
  }, []);

  // Apply Dashboard Theme CSS Variables globally to documentElement
  useEffect(() => {
    const t = DASHBOARD_THEMES[themeId];
    const root = document.documentElement;
    root.style.setProperty('--bg-main', t.bgMain);
    root.style.setProperty('--bg-sidebar', t.bgSidebar);
    root.style.setProperty('--bg-card', t.bgCard);
    root.style.setProperty('--bg-input', t.bgInput);
    root.style.setProperty('--border-subtle', t.border);
    root.style.setProperty('--border-strong', t.borderStrong);
    root.style.setProperty('--text-primary', t.textPrimary);
    root.style.setProperty('--text-secondary', t.textSecondary);
    root.style.setProperty('--text-muted', t.textMuted);
    root.style.setProperty('--accent', t.accent);
    root.style.setProperty('--accent-text', t.accentText);
    root.style.setProperty('--accent-soft', t.accentSoftBg);
    root.style.setProperty('--accent-border', t.accentBorder);
    sceneRef.current?.setTheme(themeId);
  }, [themeId]);

  // Mount Three.js WebGL scene once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const engine = new BiomechanicsScene(
      container,
      activeScan,
      layers,
      themeId,
      paletteId,
      scaleMode,
      {
        onHoverChange: (nextProbe) => setProbe(nextProbe),
        onPinsUpdate: (nextPins) => setCalloutPins(nextPins),
      }
    );
    sceneRef.current = engine;

    return () => {
      engine.dispose();
      sceneRef.current = null;
    };
    // Mount once; updates sync imperatively
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isLiveStreaming) {
      sceneRef.current?.setDataset(activeScan, frameIndex);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScan]);

  useEffect(() => {
    if (!isLiveStreaming) {
      sceneRef.current?.setFrameIndex(frameIndex);
    }
  }, [frameIndex, isLiveStreaming]);

  useEffect(() => {
    sceneRef.current?.setLayers(layers);
  }, [layers]);

  useEffect(() => {
    sceneRef.current?.setPalette(paletteId);
  }, [paletteId]);

  useEffect(() => {
    sceneRef.current?.setScaleMode(scaleMode);
  }, [scaleMode]);

  // Time-series playback loop
  useEffect(() => {
    if (!isPlaying || isLiveStreaming || mode !== '3d' || activeScan.frames.length <= 1) return;
    const total = activeScan.frames.length;
    // Use comfortable pacing for compact 4-frame dynamic gait sequences, 20 Hz for full stance cycles
    const baseMs = total <= 6 ? 680 : 50;
    const intervalMs = Math.max(25, Math.round(baseMs / playbackSpeed));

    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev === null) return 0;
        return (prev + 1) % total;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, isLiveStreaming, mode, playbackSpeed, activeScan.frames.length]);

  // Spacebar shortcut to toggle gait playback in 3D view
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || mode !== '3d' || isLiveStreaming) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      setIsPlaying((playing) => {
        if (!playing) {
          setFrameIndex((prev) => (prev === null ? 0 : prev));
        }
        return !playing;
      });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, isLiveStreaming]);

  const handleSelectScan = useCallback(
    (scanId: string) => {
      setIsPlaying(false);
      setActiveScanId(scanId);
      const found = scans.find((s) => s.id === scanId);
      if (found) {
        setScaleMode(found.scanType === 'dynamic' ? 'dynamic' : 'static');
        setFrameIndex(found.scanType === 'dynamic' ? 0 : null);
      } else {
        setFrameIndex(null);
      }
    },
    [scans]
  );

  const handleSelectPreset = useCallback((preset: CameraPresetId) => {
    setActivePreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  }, []);

  const handleFilesUploaded = useCallback(async (fileList: FileList) => {
    setUploadError(null);
    const parsedScans: PiStarDataset[] = [];
    const errors: string[] = [];

    for (const file of Array.from(fileList)) {
      try {
        const text = await file.text();
        const dataset = parseUploadedScanFile(file.name, text);
        parsedScans.push(dataset);
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Invalid file'}`);
      }
    }

    if (parsedScans.length > 0) {
      setScans((prev) => [...prev, ...parsedScans]);
      const latest = parsedScans[parsedScans.length - 1];
      setActiveScanId(latest.id);
      setIsPlaying(false);
      setScaleMode(latest.scanType === 'dynamic' ? 'dynamic' : 'static');
      setFrameIndex(latest.scanType === 'dynamic' ? 0 : null);
      if (parsedScans.length >= 2) {
        setBaselineId(parsedScans[0].id);
        setFollowUpId(latest.id);
      } else {
        setFollowUpId(latest.id);
      }
    }
    if (errors.length > 0) {
      setUploadError(errors[0]);
    }
  }, []);

  const handleDownloadPythonScript = useCallback(() => {
    const blob = new Blob([processMatScriptRaw], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'process_mat.py';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, []);

  const handleCapture3DSnapshots = useCallback(() => {
    return sceneRef.current?.captureMultiViewSnapshots() ?? null;
  }, []);

  const handleQuickExportPdf = useCallback(() => {
    const snaps = sceneRef.current?.captureMultiViewSnapshots() ?? null;
    exportClinicalPdfReport({
      dataset: activeScan,
      patient,
      paletteId,
      scaleMode,
      snapshot3dDataUrl: snaps?.currentView ?? null,
      plantar3dDataUrl: snaps?.plantarView ?? null,
      activeFrameIndex: frameIndex,
      baselineDataset: baselineScan,
    });
  }, [activeScan, patient, paletteId, scaleMode, frameIndex, baselineScan]);

  const handleOpenIn3D = useCallback(
    (scanId: string) => {
      handleSelectScan(scanId);
      setMode('3d');
    },
    [handleSelectScan]
  );

  // Live Mat Device Handlers
  const handleConnectSerial = useCallback(() => {
    setIsPlaying(false);
    setMode('3d');
    void liveControllerRef.current?.connectSerial();
  }, []);

  const handleDisconnectDevice = useCallback(() => {
    void liveControllerRef.current?.disconnect();
  }, []);

  const handleToggleSimulator = useCallback(() => {
    const ctrl = liveControllerRef.current;
    if (!ctrl) return;
    if (liveStatus.simulating) {
      ctrl.stopSimulator(true);
    } else {
      setIsPlaying(false);
      setScaleMode('static');
      setMode('3d');
      ctrl.startSimulator();
    }
  }, [liveStatus.simulating]);

  const handlePushCapturedToCompare = useCallback((scanId: string) => {
    if (liveControllerRef.current?.getSnapshot().simulating) {
      liveControllerRef.current.stopSimulator(true);
    }
    setFollowUpId(scanId);
    setMode('longitudinal');
  }, []);

  const handlePushCapturedToReport = useCallback(
    (scanId: string) => {
      if (liveControllerRef.current?.getSnapshot().simulating) {
        liveControllerRef.current.stopSimulator(true);
      }
      setActiveScanId(scanId);
      const found = scans.find((s) => s.id === scanId);
      if (found) {
        setScaleMode(found.scanType === 'dynamic' ? 'dynamic' : 'static');
      }
      setMode('report');
    },
    [scans]
  );

  // Timeline Transport Handlers
  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev) {
        setFrameIndex((cur) => (cur === null ? 0 : cur));
      }
      return !prev;
    });
  }, []);

  const handleScrubFrame = useCallback((index: number) => {
    setIsPlaying(false);
    setFrameIndex(index);
  }, []);

  const handleStepFrame = useCallback(
    (delta: number) => {
      setIsPlaying(false);
      const total = activeScan.frames.length;
      if (total === 0) return;
      setFrameIndex((prev) => {
        const cur = prev === null ? activeScan.peakFrameIndex : prev;
        return (cur + delta + total) % total;
      });
    },
    [activeScan.frames.length, activeScan.peakFrameIndex]
  );

  const handleSelectPeakComposite = useCallback(() => {
    setIsPlaying(false);
    setFrameIndex(null);
  }, []);

  const handleJumpToPeakFrame = useCallback(() => {
    setIsPlaying(false);
    setFrameIndex(activeScan.peakFrameIndex);
  }, [activeScan.peakFrameIndex]);

  return (
    <div className="w-screen h-screen flex overflow-hidden bg-[var(--bg-main)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Left Fixed 340px Clinical Sidebar */}
      <ClinicalSidebar
        mode={mode}
        onModeChange={setMode}
        themeId={themeId}
        onThemeChange={setThemeId}
        paletteId={paletteId}
        onPaletteChange={setPaletteId}
        scans={scans}
        activeScan={activeScan}
        activeFrameIndex={frameIndex}
        liveFrame={isLiveStreaming ? liveFrame : null}
        onSelectScan={handleSelectScan}
        onFilesUploaded={handleFilesUploaded}
        uploadError={uploadError}
        layers={layers}
        onLayersChange={setLayers}
        activePreset={activePreset}
        onSelectPreset={handleSelectPreset}
        onDownloadPythonScript={handleDownloadPythonScript}
      />

      {/* Right Main Clinical Stage */}
      <main className="relative flex-1 h-full overflow-hidden flex flex-col">
        {/* Persistent Mounted 3D WebGL Viewport */}
        <div
          className={`absolute inset-0 ${
            mode === '3d'
              ? 'visible opacity-100 z-10'
              : 'invisible opacity-0 pointer-events-none z-0'
          }`}
        >
          <div ref={canvasMountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
          <ViewportHUD
            probe={probe}
            onDismissPinnedProbe={() => sceneRef.current?.clearPinnedProbe()}
            calloutPins={calloutPins}
            showCalloutPins={layers.showCalloutPins}
            scanLabel={activeScan.scanLabel}
            themeId={themeId}
            paletteId={paletteId}
            scaleMode={scaleMode}
            onScaleModeChange={setScaleMode}
            onFilesUploaded={handleFilesUploaded}
            onQuickExportPdf={handleQuickExportPdf}
            liveStatus={liveStatus}
            lastCapturedScan={lastCapturedScan}
            onConnectSerial={handleConnectSerial}
            onDisconnectDevice={handleDisconnectDevice}
            onBaudRateChange={(rate) => liveControllerRef.current?.setBaudRate(rate)}
            onCalibrationMultiplierChange={(mult) =>
              liveControllerRef.current?.setCalibrationMultiplier(mult)
            }
            onZeroTare={() => liveControllerRef.current?.triggerZeroTare()}
            onToggleSimulator={handleToggleSimulator}
            onRecordStatic5s={() => liveControllerRef.current?.startStatic5sRecording()}
            onToggleDynamicRecord={() => liveControllerRef.current?.toggleDynamicRecording()}
            onPushCapturedToCompare={handlePushCapturedToCompare}
            onPushCapturedToReport={handlePushCapturedToReport}
          />
          {!isLiveStreaming && (
            <TimelineControls
              dataset={activeScan}
              scaleMode={scaleMode}
              frameIndex={frameIndex}
              isPlaying={isPlaying}
              speed={playbackSpeed}
              onTogglePlay={handleTogglePlay}
              onScrubFrame={handleScrubFrame}
              onStepFrame={handleStepFrame}
              onSelectPeakComposite={handleSelectPeakComposite}
              onJumpToPeakFrame={handleJumpToPeakFrame}
              onSpeedChange={setPlaybackSpeed}
            />
          )}
        </div>

        {/* Longitudinal Time-Series Comparison Workspace */}
        {mode === 'longitudinal' && (
          <div className="relative z-20 flex-1 h-full flex">
            <LongitudinalComparison
              scans={scans}
              baselineId={baselineId}
              followUpId={followUpId}
              themeId={themeId}
              paletteId={paletteId}
              scaleMode={scaleMode}
              onBaselineChange={setBaselineId}
              onFollowUpChange={setFollowUpId}
              onFilesUploaded={handleFilesUploaded}
              onOpenIn3D={handleOpenIn3D}
            />
          </div>
        )}

        {/* Clinical PDF Report Composer & EMR Preview */}
        {mode === 'report' && (
          <div className="relative z-20 flex-1 h-full flex">
            <ClinicalPdfReport
              dataset={activeScan}
              baselineDataset={baselineScan}
              activeFrameIndex={frameIndex}
              paletteId={paletteId}
              scaleMode={scaleMode}
              patient={patient}
              onPatientChange={setPatient}
              onCapture3DSnapshots={handleCapture3DSnapshots}
            />
          </div>
        )}
      </main>
    </div>
  );
}
