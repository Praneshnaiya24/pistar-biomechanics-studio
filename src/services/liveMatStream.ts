/**
 * PiStar Live Mat Connection Engine (Web Serial API + Baseline Tare + Person Detection + 20 Hz Simulator)
 * ------------------------------------------------------------------------------------------------------
 * Provides a self-contained, zero-dependency real-time hardware acquisition module:
 *  1. Web Serial API (USB-connected 32x32 Velostat mat) with selectable baud rate & clean lifecycle
 *  2. Automatic 10-frame baseline calibration ("Zero / Tare Mat") subtracting idle crossbar noise
 *  3. Configurable ADC -> kPa calibration multiplier
 *  4. Automatic Person Detection (>= 18 active taxels > 5 kPa):
 *     "Mat Empty / Waiting" -> "Foot Detected — Scanning" -> "Scan Complete"
 *  5. Built-in 20 Hz synthetic "Simulate Person Stepping On" generator (Empty -> Stepping On -> Standing -> Lifting Off)
 *  6. 5-second Static Scan auto-recorder & Start/Stop Dynamic Gait recorder producing full PiStarDataset scans
 */

import {
  DEFAULT_PATIENT_METADATA,
  PiStarDataset,
  RAW_DIM,
  TimeSeriesFrame,
  buildDatasetFromGrid,
  gridToMm,
  isBlankPressureFrame,
  processLiveFrame32,
} from '../data/biomechanics';

export type LiveConnectionState = 'disconnected' | 'connecting' | 'connected' | 'simulated' | 'error';

export type MatDetectionStatus =
  | 'idle'
  | 'calibrating'
  | 'waiting'
  | 'scanning'
  | 'complete';

export type RecordingMode = 'none' | 'static5s' | 'dynamic';

export interface LiveMatSnapshot {
  connectionState: LiveConnectionState;
  detectionStatus: MatDetectionStatus;
  baudRate: number;
  calibrationMultiplier: number;
  tareProgress: number; // 0..10
  isCalibrated: boolean;
  activeCells: number;
  fps: number;
  simulating: boolean;
  simPhaseLabel: string;
  recordingMode: RecordingMode;
  recordingElapsedSec: number;
  recordingFrameCount: number;
  errorMessage: string | null;
  serialSupported: boolean;
}

export interface LiveFrameEvent {
  frame: TimeSeriesFrame;
  rawCalibrated32: number[][];
  activeCells: number;
  trail: Array<{ left: { x: number; z: number }; right: { x: number; z: number } }>;
}

// Minimal Web Serial API type definitions for clean TypeScript compilation without extra @types
interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

interface NavigatorSerialLike {
  requestPort(): Promise<SerialPortLike>;
}

const TOTAL_TAXELS = RAW_DIM * RAW_DIM; // 1,024
const TARE_FRAME_COUNT = 10;
const PERSON_DETECT_MIN_CELLS = 18; // Trigger within requested 15–20 cells
const PERSON_DETECT_KPA_THRESHOLD = 5.0;
const STATIC_RECORD_DURATION_SEC = 5.0;

export const BAUD_RATE_OPTIONS = [57600, 115200, 230400, 460800, 921600] as const;

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

/**
 * Parse a newline-terminated serial line containing 1,024 comma-separated numeric values.
 */
export function parseSerialFrameLine(line: string): Float32Array | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return null;

  // Accept comma, semicolon, tab, or space delimiters
  const parts = trimmed.split(/[,;\t\s]+/);
  if (parts.length < TOTAL_TAXELS) return null;

  const out = new Float32Array(TOTAL_TAXELS);
  let validCount = 0;
  for (let i = 0; i < parts.length && validCount < TOTAL_TAXELS; i++) {
    const val = Number(parts[i]);
    if (!Number.isNaN(val)) {
      out[validCount++] = val;
    }
  }
  return validCount === TOTAL_TAXELS ? out : null;
}

/**
 * Synthesize one realistic 20 Hz frame of the "Simulate Person Stepping On" cycle:
 *  - 0.0–1.5 s (frames 0..29):   Empty mat (idle Velostat noise, lets 10-frame tare lock in!)
 *  - 1.5–3.0 s (frames 30..59):  Stepping On (heel strike -> forefoot loading ramp)
 *  - 3.0–7.5 s (frames 60..149): Standing (natural bilateral postural sway + Right 1st MT hotspot)
 *  - 7.5–9.0 s (frames 150..179): Lifting Off (anterior push-off unloading -> Scan Complete)
 *  - 9.0–10.5 s (frames 180..209): Empty recovery pause before repeating
 */
function generateSimulatedRawFrame(simTick: number): {
  rawFlat: Float32Array;
  phaseLabel: string;
} {
  const cycleFrames = 210; // 10.5 seconds at 20 Hz
  const f = simTick % cycleFrames;
  const rawFlat = new Float32Array(TOTAL_TAXELS);

  let phaseLabel = 'Mat Empty (Baseline Noise)';
  let heelWeight = 0;
  let midWeight = 0;
  let foreWeight = 0;
  let toeWeight = 0;
  let swayX = 0;
  let swayZ = 0;

  if (f < 30) {
    phaseLabel = 'Empty Mat';
  } else if (f < 60) {
    // Stepping On (0 -> 1 over 1.5s, heel lands first, forefoot follows)
    const u = (f - 30) / 29;
    phaseLabel = 'Stepping On';
    heelWeight = Math.min(1, u * 1.45);
    midWeight = Math.max(0, Math.min(1, (u - 0.15) * 1.35));
    foreWeight = Math.max(0, Math.min(1, (u - 0.28) * 1.45));
    toeWeight = Math.max(0, Math.min(1, (u - 0.45) * 1.75));
  } else if (f < 150) {
    // Standing with gentle physiological sway (4.5s)
    const t = (f - 60) / 20;
    phaseLabel = 'Standing (Active Scan)';
    heelWeight = 0.96 + 0.06 * Math.sin(t * 2.2);
    midWeight = 0.94 + 0.05 * Math.cos(t * 1.7);
    foreWeight = 1.0 + 0.07 * Math.sin(t * 2.2 + 1.1);
    toeWeight = 0.95 + 0.08 * Math.sin(t * 2.5 + 0.6);
    swayX = Math.sin(t * 1.8) * 3.2;
    swayZ = Math.cos(t * 1.3) * 4.5;
  } else if (f < 180) {
    // Lifting Off (heel rises first, forefoot/hallux push-off peak, then clears mat)
    const u = (f - 150) / 29;
    phaseLabel = 'Lifting Off';
    heelWeight = Math.max(0, 1 - u * 2.1);
    midWeight = Math.max(0, 1 - u * 1.8);
    foreWeight = u < 0.45 ? 1.0 + u * 0.42 : Math.max(0, 1.19 - (u - 0.45) * 2.25);
    toeWeight = u < 0.55 ? 1.0 + u * 0.55 : Math.max(0, 1.3 - (u - 0.55) * 3.0);
  } else {
    phaseLabel = 'Empty Mat (Post-Step)';
  }

  const evalLobe = (
    med: number,
    zMm: number,
    mx: number,
    mz: number,
    sx: number,
    sz: number,
    amp: number
  ) => {
    const dx = (med - mx) / sx;
    const dz = (zMm - mz) / sz;
    return amp * Math.exp(-0.5 * (dx * dx + dz * dz));
  };

  for (let r = 0; r < RAW_DIM; r++) {
    for (let c = 0; c < RAW_DIM; c++) {
      // Static Velostat baseline floor + tiny reproducible jitter (~1.4 to 2.8 ADC units)
      const baselineFloor = 1.55 + 0.45 * Math.sin(r * 0.7 + c * 0.45) + 0.25 * Math.cos(c * 0.9);
      const jitter = (Math.random() - 0.5) * 0.45;
      let val = baselineFloor + jitter;

      if (heelWeight > 0.01 || foreWeight > 0.01) {
        const { xMm, zMm } = gridToMm(r, c, RAW_DIM);
        const side: 'left' | 'right' = xMm < 0 ? 'left' : 'right';
        const cx = (side === 'left' ? -62 : 62) + swayX * 0.5;
        const med = side === 'left' ? xMm - cx : cx - xMm;
        const zz = zMm + swayZ;
        const rightBias = side === 'right' ? 1.06 : 0.96;

        let p = 0;
        if (heelWeight > 0.01) {
          p += evalLobe(med, zz, -2, 85, 16.5, 20.5, 168 * rightBias * heelWeight);
        }
        if (midWeight > 0.01) {
          p += evalLobe(med, zz, -20, 22, 12.5, 28.0, 58 * midWeight);
        }
        if (foreWeight > 0.01) {
          const mt1Amp = side === 'right' ? 216.0 : 184.0;
          p += evalLobe(med, zz, 24, -46, 12.0, 14.0, mt1Amp * foreWeight);
          p += evalLobe(med, zz, 7, -55, 11.0, 13.0, 164 * foreWeight);
          p += evalLobe(med, zz, -8, -51, 10.5, 12.5, 132 * foreWeight);
          p += evalLobe(med, zz, -20, -43, 10.0, 11.5, 98 * foreWeight);
          p += evalLobe(med, zz, -30, -33, 9.5, 11.0, 76 * foreWeight);
        }
        if (toeWeight > 0.01) {
          p += evalLobe(med, zz, 25, -101, 10.5, 12.0, 128 * rightBias * toeWeight);
          p += evalLobe(med, zz, 7, -105, 7.5, 8.8, 56 * toeWeight);
          p += evalLobe(med, zz, -7, -97, 7.0, 8.2, 44 * toeWeight);
        }
        val += p * (1 + (Math.random() - 0.5) * 0.03);
      }

      rawFlat[r * RAW_DIM + c] = Math.max(0, val);
    }
  }

  return { rawFlat, phaseLabel };
}

export class LiveMatStreamController {
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private readLoopAbort = false;
  private simTimer: number | null = null;
  private simTick = 0;

  private baudRate = 115200;
  private calibrationMultiplier = 1.0;

  private baseline = new Float32Array(TOTAL_TAXELS);
  private tareAccum = new Float32Array(TOTAL_TAXELS);
  private tareCount = 0;
  private isCalibrated = false;

  private connectionState: LiveConnectionState = 'disconnected';
  private detectionStatus: MatDetectionStatus = 'idle';
  private simPhaseLabel = 'Standby';
  private errorMessage: string | null = null;

  private frameCounter = 0;
  private startMs = 0;
  private activeCells = 0;
  private personPresentSinceMs: number | null = null;
  private fpsSamples: number[] = [];
  private currentFps = 0;

  private liveTrail: Array<{ left: { x: number; z: number }; right: { x: number; z: number } }> = [];

  // Recording buffers
  private recordingMode: RecordingMode = 'none';
  private recordingStartMs = 0;
  private recordedFrames32: number[][][] = [];
  private recordingElapsedSec = 0;

  private onStatusChange: (snap: LiveMatSnapshot) => void;
  private onLiveFrame: (event: LiveFrameEvent) => void;
  private onScanCaptured: (dataset: PiStarDataset, mode: 'static5s' | 'dynamic') => void;

  constructor(callbacks: {
    onStatusChange: (snap: LiveMatSnapshot) => void;
    onLiveFrame: (event: LiveFrameEvent) => void;
    onScanCaptured: (dataset: PiStarDataset, mode: 'static5s' | 'dynamic') => void;
  }) {
    this.onStatusChange = callbacks.onStatusChange;
    this.onLiveFrame = callbacks.onLiveFrame;
    this.onScanCaptured = callbacks.onScanCaptured;
  }

  public getSnapshot(): LiveMatSnapshot {
    return {
      connectionState: this.connectionState,
      detectionStatus: this.detectionStatus,
      baudRate: this.baudRate,
      calibrationMultiplier: this.calibrationMultiplier,
      tareProgress: this.tareCount,
      isCalibrated: this.isCalibrated,
      activeCells: this.activeCells,
      fps: this.currentFps,
      simulating: this.simTimer !== null,
      simPhaseLabel: this.simPhaseLabel,
      recordingMode: this.recordingMode,
      recordingElapsedSec: this.recordingElapsedSec,
      recordingFrameCount: this.recordedFrames32.length,
      errorMessage: this.errorMessage,
      serialSupported: isWebSerialSupported(),
    };
  }

  private emitStatus(): void {
    this.onStatusChange(this.getSnapshot());
  }

  public setBaudRate(rate: number): void {
    this.baudRate = rate;
    this.emitStatus();
  }

  public setCalibrationMultiplier(mult: number): void {
    if (!Number.isFinite(mult) || mult <= 0) return;
    this.calibrationMultiplier = Number(Math.max(0.01, Math.min(50, mult)).toFixed(3));
    this.emitStatus();
  }

  /**
   * Capture the average of the next 10 empty frames as the per-taxel noise baseline.
   */
  public triggerZeroTare(): void {
    this.tareAccum.fill(0);
    this.tareCount = 0;
    this.isCalibrated = false;
    this.liveTrail = [];
    this.personPresentSinceMs = null;
    if (this.connectionState === 'connected' || this.connectionState === 'simulated') {
      this.detectionStatus = 'calibrating';
    }
    this.emitStatus();
  }

  public async connectSerial(): Promise<void> {
    if (!isWebSerialSupported()) {
      this.connectionState = 'error';
      this.errorMessage =
        'Web Serial API requires Chrome or Edge over HTTPS. Use "Simulate Person Stepping On" below to test live streaming.';
      this.emitStatus();
      return;
    }

    // Stop simulator if currently running
    if (this.simTimer !== null) {
      this.stopSimulator(false);
    }

    this.errorMessage = null;
    this.connectionState = 'connecting';
    this.emitStatus();

    try {
      const serial = (navigator as unknown as { serial: NavigatorSerialLike }).serial;
      const port = await serial.requestPort();
      await port.open({ baudRate: this.baudRate });

      this.port = port;
      this.readLoopAbort = false;
      this.connectionState = 'connected';
      this.startMs = performance.now();
      this.frameCounter = 0;
      this.liveTrail = [];
      this.triggerZeroTare();
      this.emitStatus();

      void this.runSerialReadLoop(port);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open serial port.';
      if (/No port selected/i.test(msg) || /cancelled/i.test(msg)) {
        this.connectionState = 'disconnected';
        this.detectionStatus = 'idle';
        this.errorMessage = null;
      } else {
        this.connectionState = 'error';
        this.errorMessage = msg;
      }
      this.emitStatus();
    }
  }

  private async runSerialReadLoop(port: SerialPortLike): Promise<void> {
    if (!port.readable) {
      this.connectionState = 'error';
      this.errorMessage = 'Serial device opened without a readable stream.';
      this.emitStatus();
      return;
    }

    const decoder = new TextDecoder();
    let lineBuffer = '';
    const reader = port.readable.getReader();
    this.reader = reader;

    try {
      while (!this.readLoopAbort) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          lineBuffer += decoder.decode(value, { stream: true });
          let nlIndex = lineBuffer.indexOf('\n');
          while (nlIndex !== -1) {
            const line = lineBuffer.slice(0, nlIndex);
            lineBuffer = lineBuffer.slice(nlIndex + 1);
            const parsed = parseSerialFrameLine(line);
            if (parsed) {
              this.ingestRawFrame(parsed, 'USB Live Mat');
            }
            nlIndex = lineBuffer.indexOf('\n');
          }
          // Guard against unbounded buffer if malformed stream has no newlines
          if (lineBuffer.length > 65536) {
            lineBuffer = lineBuffer.slice(-8192);
          }
        }
      }
    } catch (err) {
      if (!this.readLoopAbort) {
        this.connectionState = 'error';
        this.errorMessage =
          err instanceof Error ? err.message : 'Serial connection interrupted.';
        this.emitStatus();
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore lock release error
      }
      this.reader = null;
    }
  }

  public async disconnect(): Promise<void> {
    this.stopRecording(false);
    if (this.simTimer !== null) {
      this.stopSimulator(false);
    }

    this.readLoopAbort = true;
    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // ignore
      }
      this.reader = null;
    }
    if (this.port) {
      try {
        await this.port.close();
      } catch {
        // ignore
      }
      this.port = null;
    }

    this.connectionState = 'disconnected';
    this.detectionStatus = 'idle';
    this.activeCells = 0;
    this.currentFps = 0;
    this.errorMessage = null;
    this.liveTrail = [];
    this.emitStatus();
  }

  public startSimulator(): void {
    if (this.simTimer !== null) return;
    if (this.port) {
      void this.disconnect();
    }

    this.errorMessage = null;
    this.connectionState = 'simulated';
    this.simTick = 0;
    this.frameCounter = 0;
    this.startMs = performance.now();
    this.liveTrail = [];
    this.triggerZeroTare();

    this.simTimer = window.setInterval(() => {
      const { rawFlat, phaseLabel } = generateSimulatedRawFrame(this.simTick++);
      this.simPhaseLabel = phaseLabel;
      this.ingestRawFrame(rawFlat, `Sim · ${phaseLabel}`);
    }, 50); // 20 Hz

    this.emitStatus();
  }

  public stopSimulator(emit = true): void {
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.stopRecording(false);
    if (this.connectionState === 'simulated') {
      this.connectionState = 'disconnected';
      this.detectionStatus = 'idle';
      this.activeCells = 0;
      this.currentFps = 0;
      this.simPhaseLabel = 'Standby';
      this.liveTrail = [];
    }
    if (emit) this.emitStatus();
  }

  public startStatic5sRecording(): void {
    if (this.connectionState !== 'connected' && this.connectionState !== 'simulated') return;
    this.recordingMode = 'static5s';
    this.recordingStartMs = performance.now();
    this.recordedFrames32 = [];
    this.recordingElapsedSec = 0;
    this.emitStatus();
  }

  public toggleDynamicRecording(): void {
    if (this.recordingMode === 'dynamic') {
      this.stopRecording(true);
      return;
    }
    if (this.connectionState !== 'connected' && this.connectionState !== 'simulated') return;
    this.recordingMode = 'dynamic';
    this.recordingStartMs = performance.now();
    this.recordedFrames32 = [];
    this.recordingElapsedSec = 0;
    this.emitStatus();
  }

  public stopRecording(finalizeScan: boolean): void {
    const mode = this.recordingMode;
    if (mode === 'none') return;

    const frames = this.recordedFrames32;
    const elapsedSec = Math.max(0.25, (performance.now() - this.recordingStartMs) / 1000);

    this.recordingMode = 'none';
    this.recordedFrames32 = [];
    this.recordingElapsedSec = 0;

    if (finalizeScan && frames.length > 0) {
      const dataset = this.finalizeCapturedDataset(frames, mode, elapsedSec);
      this.detectionStatus = 'complete';
      this.onScanCaptured(dataset, mode);
    }

    this.emitStatus();
  }

  private finalizeCapturedDataset(
    frames: number[][][],
    mode: 'static5s' | 'dynamic',
    elapsedSec: number
  ): PiStarDataset {
    const activeFrames = frames.filter((f) => !isBlankPressureFrame(f, 2.5));
    const sourceFrames = activeFrames.length > 0 ? activeFrames : frames.slice(0, 1);

    const now = new Date();
    const capturedAt = now.toISOString().slice(0, 10);
    const timeTag = now.toTimeString().slice(0, 5);
    const id = `live-${mode}-${Date.now()}`;
    const isSim = this.connectionState === 'simulated';

    if (mode === 'static5s') {
      // Mean static stance pressure across active frames (reduces transient micro-sway noise)
      const avg32: number[][] = Array.from({ length: RAW_DIM }, (_, r) =>
        Array.from({ length: RAW_DIM }, (_, c) => {
          let sum = 0;
          for (let i = 0; i < sourceFrames.length; i++) sum += sourceFrames[i][r][c];
          return Number((sum / sourceFrames.length).toFixed(2));
        })
      );

      return buildDatasetFromGrid(avg32, {
        id,
        sourceFile: isSim ? 'simulated_live_5s_static.csv' : 'usb_mat_live_5s_static.csv',
        patientId: DEFAULT_PATIENT_METADATA.patientId,
        scanLabel: `${isSim ? 'Simulated' : 'Live Mat'} 5s Static (${timeTag})`,
        capturedAt,
        scanType: 'static',
        stepDurationSec: null,
        rawFrames32: frames.length >= 2 ? frames : undefined,
      });
    }

    // Dynamic recording: peak envelope + full auto-filtered multi-frame sequence
    const peakEnvelope32: number[][] = Array.from({ length: RAW_DIM }, (_, r) =>
      Array.from({ length: RAW_DIM }, (_, c) => {
        let maxV = 0;
        for (let i = 0; i < sourceFrames.length; i++) {
          if (sourceFrames[i][r][c] > maxV) maxV = sourceFrames[i][r][c];
        }
        return Number(maxV.toFixed(2));
      })
    );

    return buildDatasetFromGrid(peakEnvelope32, {
      id,
      sourceFile: isSim ? 'simulated_live_dynamic.csv' : 'usb_mat_live_dynamic.csv',
      patientId: DEFAULT_PATIENT_METADATA.patientId,
      scanLabel: `${isSim ? 'Simulated' : 'Live Mat'} Dynamic Gait (${timeTag})`,
      capturedAt,
      scanType: 'dynamic',
      stepDurationSec: Number(elapsedSec.toFixed(2)),
      rawFrames32: frames,
    });
  }

  private ingestRawFrame(rawFlat: Float32Array, phaseLabel: string): void {
    const now = performance.now();
    this.fpsSamples.push(now);
    while (this.fpsSamples.length > 0 && now - this.fpsSamples[0] > 1000) {
      this.fpsSamples.shift();
    }
    this.currentFps = this.fpsSamples.length;

    // 1. Automatic 10-frame baseline calibration ("Zero / Tare Mat")
    if (!this.isCalibrated) {
      for (let i = 0; i < TOTAL_TAXELS; i++) {
        this.tareAccum[i] += rawFlat[i];
      }
      this.tareCount++;
      if (this.tareCount >= TARE_FRAME_COUNT) {
        for (let i = 0; i < TOTAL_TAXELS; i++) {
          this.baseline[i] = this.tareAccum[i] / TARE_FRAME_COUNT;
        }
        this.isCalibrated = true;
        this.detectionStatus = 'waiting';
      } else {
        this.detectionStatus = 'calibrating';
      }
      // Emit zeroed frame while calibrating so viewport shows clean empty mat
      const zeroGrid = Array.from({ length: RAW_DIM }, () => new Array(RAW_DIM).fill(0));
      const emptyFrame = processLiveFrame32(
        zeroGrid,
        this.frameCounter++,
        (now - this.startMs) / 1000,
        `Calibrating (${this.tareCount}/${TARE_FRAME_COUNT})`
      );
      this.onLiveFrame({ frame: emptyFrame, rawCalibrated32: zeroGrid, activeCells: 0, trail: [] });
      this.emitStatus();
      return;
    }

    // 2. Baseline subtraction + clamp >= 0 + ADC->kPa multiplier
    const calibrated32: number[][] = Array.from({ length: RAW_DIM }, () =>
      new Array(RAW_DIM).fill(0)
    );
    let activeCells = 0;
    const mult = this.calibrationMultiplier;

    for (let r = 0; r < RAW_DIM; r++) {
      const row = calibrated32[r];
      const baseOffset = r * RAW_DIM;
      for (let c = 0; c < RAW_DIM; c++) {
        const idx = baseOffset + c;
        const kpa = Math.max(0, rawFlat[idx] - this.baseline[idx]) * mult;
        const cleanVal = kpa < 1.2 ? 0 : Number(kpa.toFixed(2));
        row[c] = cleanVal;
        if (cleanVal > PERSON_DETECT_KPA_THRESHOLD) {
          activeCells++;
        }
      }
    }
    this.activeCells = activeCells;

    // 3. Automatic Person Detection state machine
    const footPresent = activeCells >= PERSON_DETECT_MIN_CELLS;
    if (footPresent) {
      if (this.personPresentSinceMs === null) {
        this.personPresentSinceMs = now;
        this.liveTrail = [];
      }
      this.detectionStatus = 'scanning';
    } else {
      if (
        this.personPresentSinceMs !== null &&
        now - this.personPresentSinceMs >= 1400 &&
        this.recordingMode === 'none'
      ) {
        // Person stood for >= 1.4s and stepped off -> transition cleanly to Scan Complete
        this.detectionStatus = 'complete';
      } else if (this.detectionStatus !== 'complete') {
        this.detectionStatus = 'waiting';
      }
      this.personPresentSinceMs = null;
    }

    // 4. Process live 32x32 frame -> 128x128 + shear vectors + CoP
    const elapsedSec = (now - this.startMs) / 1000;
    const liveFrame = processLiveFrame32(
      calibrated32,
      this.frameCounter++,
      elapsedSec,
      phaseLabel
    );

    if (footPresent) {
      this.liveTrail.push({
        left: { ...liveFrame.leftCopMm },
        right: { ...liveFrame.rightCopMm },
      });
      if (this.liveTrail.length > 96) {
        this.liveTrail.shift();
      }
    }

    // 5. Handle active static 5s or dynamic recording buffers
    if (this.recordingMode !== 'none') {
      this.recordedFrames32.push(calibrated32);
      this.recordingElapsedSec = Number(((now - this.recordingStartMs) / 1000).toFixed(1));
      if (
        this.recordingMode === 'static5s' &&
        this.recordingElapsedSec >= STATIC_RECORD_DURATION_SEC
      ) {
        this.stopRecording(true);
      }
    }

    this.onLiveFrame({
      frame: liveFrame,
      rawCalibrated32: calibrated32,
      activeCells,
      trail: this.liveTrail,
    });
    this.emitStatus();
  }

  public dispose(): void {
    void this.disconnect();
  }
}
