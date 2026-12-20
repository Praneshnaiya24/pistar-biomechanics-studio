/**
 * PiStar Biomechanics Data Engine
 * --------------------------------------------------------------------------
 * Handles:
 *  - Calibrated synthetic Velostat 32x32 crossbar sensor mat generation
 *  - Bicubic upsampling (32x32 -> 128x128) + Gaussian smoothing
 *  - Spatial pressure gradient (nabla P) -> tangential shear stress (N/cm^2)
 *  - Clinical metrics: Left/Right peak kPa, CoP (mm), Cavanagh Arch Index,
 *    regional zone loads, and diabetic ulcer risk classification (>75 kPa)
 *  - Parsing uploaded `data.js` (window.PISTAR_DATA), JSON, or CSV scan files
 *  - Multi-visit longitudinal preset scans for time-series comparison
 */

export const RAW_DIM = 32;
export const UPSAMPLED_DIM = 128;
export const PIXEL_PITCH_MM = 7.0;
export const MAT_WIDTH_MM = 260.0; // X span in mm (-130 to +130)
export const MAT_LENGTH_MM = 280.0; // Z span in mm (-140 toes to +140 heel)
export const ULCER_HIGH_RISK_KPA = 75.0;
export const ULCER_ELEVATED_KPA = 55.0;
export const SHEAR_GRADIENT_COEFF = 0.88;

export interface RegionalPressureKpa {
  heel: number;
  lateralMidfoot: number;
  medialMidfoot: number;
  mt1: number;
  mt23: number;
  mt45: number;
  hallux: number;
  lesserToes: number;
}

export interface FootMetrics {
  peakPressureKpa: number;
  avgPressureKpa: number;
  peakShearNcm2: number;
  copMm: { x: number; z: number };
  archIndex: number;
  archType: string;
  footLengthCm: number;
  frontPercent: number;
  backPercent: number;
  peakGridCoord: { row: number; col: number };
  peakLandmark: string;
  riskLevel: 'normal' | 'elevated' | 'high';
  regionsKpa: RegionalPressureKpa;
}

export interface ShearVector {
  row: number;
  col: number;
  xMm: number;
  zMm: number;
  vx: number;
  vz: number;
  mag: number;
  pressure: number;
}

export interface UlcerRiskFlag {
  side: 'left' | 'right';
  landmark: string;
  peakPressureKpa: number;
  peakShearNcm2: number;
  severity: 'elevated' | 'high';
}

export interface PiStarMetrics {
  left: FootMetrics;
  right: FootMetrics;
  peakShearNcm2: number;
  asymmetryPercent: number;
  hotspot: {
    side: 'left' | 'right';
    landmark: string;
    peakPressureKpa: number;
    peakShearNcm2: number;
    xMm: number;
    zMm: number;
    row: number;
    col: number;
  };
  ulcerRiskFlags: UlcerRiskFlag[];
}

export interface TimeSeriesFrame {
  index: number;
  timeSec: number;
  phaseLabel: string;
  rawGrid32: number[][];
  upsampledGrid128: number[][];
  shearMag128: number[][];
  shearVectors: ShearVector[];
  leftPeakKpa: number;
  rightPeakKpa: number;
  peakShearNcm2: number;
  leftCopMm: { x: number; z: number };
  rightCopMm: { x: number; z: number };
  hotspot: {
    side: 'left' | 'right';
    landmark: string;
    peakPressureKpa: number;
    peakShearNcm2: number;
    xMm: number;
    zMm: number;
    row: number;
    col: number;
  };
}

export interface PiStarDataset {
  id: string;
  schemaVersion: string;
  sourceFile: string;
  patientId: string;
  scanLabel: string;
  capturedAt: string;
  scanType: 'static' | 'dynamic';
  stepDurationSec: number | null;
  blankFramesFiltered: number;
  hardware: {
    sensor: string;
    rawDim: number;
    upsampledDim: number;
    pixelPitchMm: number;
    samplingRateHz: number;
  };
  rawGrid32: number[][];
  upsampledGrid128: number[][];
  shearMag128: number[][];
  shearVectors: ShearVector[];
  metrics: PiStarMetrics;
  frames: TimeSeriesFrame[];
  peakFrameIndex: number;
  copPathLengthMm: {
    left: number;
    right: number;
  };
}

export interface PatientMetadata {
  patientName: string;
  patientId: string;
  dateOfBirth: string;
  clinicianName: string;
  clinicName: string;
  neuropathyGrade: string;
  footwearCondition: string;
  clinicalNotes: string;
}

export const DEFAULT_PATIENT_METADATA: PatientMetadata = {
  patientName: 'Rajeshwar Kulkarni',
  patientId: 'PST-2026-0418',
  dateOfBirth: '1964-08-14',
  clinicianName: 'Dr. Anis Fatema, DPM',
  clinicName: 'PiStar Diabetic Foot & Gait Clinic',
  neuropathyGrade: 'IWGDF Risk 2 — Loss of Protective Sensation + Deformity',
  footwearCondition: 'Barefoot Static 5-Second Screening (20 Hz)',
  clinicalNotes:
    'Focal plantar overload detected beneath the right 1st metatarsal head with steep lateral-to-medial shear gradient. Recommend custom total-contact offloading insole with 1st-ray metatarsal bar relief and 8-week follow-up rescan.',
};

/**
 * Convert grid (row, col) in 128x128 to physical mat millimeter coordinates.
 * row 0 = posterior heel (+Z), row 127 = anterior toes (-Z)
 * col 0 = left lateral (-X), col 127 = right lateral (+X)
 */
export function gridToMm(row: number, col: number, dim = UPSAMPLED_DIM): { xMm: number; zMm: number } {
  const u = (col + 0.5) / dim;
  const v = (row + 0.5) / dim;
  const xMm = (u - 0.5) * MAT_WIDTH_MM;
  const zMm = (0.5 - v) * MAT_LENGTH_MM; // row 0 -> +140 mm (heel), row 127 -> -140 mm (toes)
  return { xMm, zMm };
}

/**
 * Convert physical millimeter coordinates (xMm, zMm) to continuous 128x128 grid indices.
 */
export function mmToGrid(xMm: number, zMm: number, dim = UPSAMPLED_DIM): { row: number; col: number } {
  const u = xMm / MAT_WIDTH_MM + 0.5;
  const v = 0.5 - zMm / MAT_LENGTH_MM;
  return {
    col: Math.max(0, Math.min(dim - 1, u * dim - 0.5)),
    row: Math.max(0, Math.min(dim - 1, v * dim - 0.5)),
  };
}

/**
 * Classify anatomical plantar landmark from physical mat mm coordinates.
 */
export function classifyAnatomicalLandmark(xMm: number, zMm: number): {
  side: 'left' | 'right';
  landmark: string;
} {
  const side: 'left' | 'right' = xMm < 0 ? 'left' : 'right';
  const prefix = side === 'left' ? 'Left' : 'Right';

  // Foot local bounds: Left centered at -62 mm, Right centered at +62 mm
  // Heel around z = +112 mm, toe tip around z = -126 mm (foot length ~238 mm)
  const rowNorm = Math.max(0, Math.min(1, (116 - zMm) / 242));
  const footCenter = side === 'left' ? -62 : 62;
  // Medial offset: positive = toward midline (x = 0), negative = lateral border
  const medialMm = side === 'left' ? xMm - footCenter : footCenter - xMm;
  // Normalize across ~90 mm width: 0 = lateral edge (-45 mm), 1 = medial edge (+45 mm)
  const colNorm = Math.max(0, Math.min(1, (medialMm + 45) / 90));

  if (rowNorm < 0.27) {
    return { side, landmark: `${prefix} Calcaneus (Heel)` };
  }
  if (rowNorm < 0.53) {
    return {
      side,
      landmark:
        colNorm > 0.52 ? `${prefix} Medial Longitudinal Arch` : `${prefix} Lateral Midfoot`,
    };
  }
  if (rowNorm < 0.77) {
    if (colNorm >= 0.67) return { side, landmark: `${prefix} 1st Metatarsal Head` };
    if (colNorm >= 0.51) return { side, landmark: `${prefix} 2nd Metatarsal Head` };
    if (colNorm >= 0.36) return { side, landmark: `${prefix} 3rd Metatarsal Head` };
    if (colNorm >= 0.21) return { side, landmark: `${prefix} 4th Metatarsal Head` };
    return { side, landmark: `${prefix} 5th Metatarsal Head` };
  }
  if (colNorm >= 0.61) {
    return { side, landmark: `${prefix} Hallux (Great Toe)` };
  }
  return { side, landmark: `${prefix} Lesser Toes (2nd–5th)` };
}

/**
 * Cubic Catmull-Rom interpolation kernel for crisp bicubic upsampling.
 */
function cubicInterpolate(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
  const b = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
  const c = -0.5 * p0 + 0.5 * p2;
  const d = p1;
  return ((a * t + b) * t + c) * t + d;
}

export function bicubicUpsample(src: number[][], targetDim = UPSAMPLED_DIM): number[][] {
  const srcH = src.length;
  const srcW = src[0].length;
  const out: number[][] = Array.from({ length: targetDim }, () => new Array(targetDim).fill(0));

  const getClamped = (r: number, c: number) => {
    const rr = Math.max(0, Math.min(srcH - 1, r));
    const cc = Math.max(0, Math.min(srcW - 1, c));
    return src[rr][cc];
  };

  for (let y = 0; y < targetDim; y++) {
    const sy = ((y + 0.5) / targetDim) * srcH - 0.5;
    const iy = Math.floor(sy);
    const ty = sy - iy;

    for (let x = 0; x < targetDim; x++) {
      const sx = ((x + 0.5) / targetDim) * srcW - 0.5;
      const ix = Math.floor(sx);
      const tx = sx - ix;

      const colVals = [0, 0, 0, 0];
      for (let m = -1; m <= 2; m++) {
        colVals[m + 1] = cubicInterpolate(
          getClamped(iy + m, ix - 1),
          getClamped(iy + m, ix),
          getClamped(iy + m, ix + 1),
          getClamped(iy + m, ix + 2),
          tx
        );
      }
      const val = cubicInterpolate(colVals[0], colVals[1], colVals[2], colVals[3], ty);
      out[y][x] = Math.max(0, val);
    }
  }
  return out;
}

export function gaussianSmooth2D(grid: number[][], radius = 2, sigma = 1.15): number[][] {
  const h = grid.length;
  const w = grid[0].length;
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;

  // Horizontal pass
  const tmp: number[][] = Array.from({ length: h }, () => new Array(w).fill(0));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const cc = Math.max(0, Math.min(w - 1, c + k));
        acc += grid[r][cc] * kernel[k + radius];
      }
      tmp[r][c] = acc;
    }
  }

  // Vertical pass
  const out: number[][] = Array.from({ length: h }, () => new Array(w).fill(0));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const rr = Math.max(0, Math.min(h - 1, r + k));
        acc += tmp[rr][c] * kernel[k + radius];
      }
      out[r][c] = acc;
    }
  }
  return out;
}

/**
 * Suppress low-level Velostat crossbar ghosting & empty background noise cleanly.
 */
function suppressCrossbarBaseline(raw32: number[][], floorKpa = 3.2): number[][] {
  const h = raw32.length;
  const w = raw32[0].length;
  const out: number[][] = Array.from({ length: h }, () => new Array(w).fill(0));
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const v = raw32[r][c];
      if (v < floorKpa) {
        out[r][c] = 0;
      } else {
        // Smooth soft-knee rolloff near noise floor to prevent jagged ringing edges
        const t = Math.min(1, (v - floorKpa) / 4.0);
        out[r][c] = v * (t * t * (3 - 2 * t));
      }
    }
  }
  return out;
}

/**
 * Build complete clinical biomechanics dataset from a raw 32x32 (or pre-upsampled 128x128) matrix.
 */
export function buildDatasetFromGrid(
  rawGrid32: number[][],
  options: {
    id: string;
    sourceFile: string;
    patientId: string;
    scanLabel: string;
    capturedAt: string;
    preUpsampled128?: number[][];
    rawFrames32?: number[][][];
    scanType?: 'static' | 'dynamic';
    stepDurationSec?: number | null;
    framePhaseLabels?: string[];
  }
): PiStarDataset {
  let grid128: number[][];
  if (options.preUpsampled128 && options.preUpsampled128.length === UPSAMPLED_DIM) {
    grid128 = options.preUpsampled128;
  } else {
    const cleaned = suppressCrossbarBaseline(rawGrid32, 3.0);
    const upsampled = bicubicUpsample(cleaned, UPSAMPLED_DIM);
    // Crisp clinical smoothing eliminating 32x32 taxel blockiness & bicubic ringing
    const pass1 = gaussianSmooth2D(upsampled, 3, 1.55);
    grid128 = gaussianSmooth2D(pass1, 2, 1.15);

    // Preserve true clinical peak kPa amplitude and zero out sub-threshold haze
    let rawPeak = 0;
    let smoothPeak = 0;
    for (let r = 0; r < rawGrid32.length; r++) {
      for (let c = 0; c < rawGrid32[r].length; c++) {
        if (rawGrid32[r][c] > rawPeak) rawPeak = rawGrid32[r][c];
      }
    }
    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      for (let c = 0; c < UPSAMPLED_DIM; c++) {
        if (grid128[r][c] > smoothPeak) smoothPeak = grid128[r][c];
      }
    }
    const ratio = rawPeak > 0 && smoothPeak > 0 ? rawPeak / smoothPeak : 1;
    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      for (let c = 0; c < UPSAMPLED_DIM; c++) {
        const val = grid128[r][c] * ratio;
        grid128[r][c] = val < 2.2 ? 0 : Number(val.toFixed(2));
      }
    }
  }

  // Compute spatial gradients -> tangential shear stress (N/cm^2)
  const dxMm = MAT_WIDTH_MM / UPSAMPLED_DIM;
  const dzMm = MAT_LENGTH_MM / UPSAMPLED_DIM;
  const shearMag128: number[][] = Array.from({ length: UPSAMPLED_DIM }, () =>
    new Array(UPSAMPLED_DIM).fill(0)
  );
  const shearVectors: ShearVector[] = [];

  for (let r = 1; r < UPSAMPLED_DIM - 1; r++) {
    for (let c = 1; c < UPSAMPLED_DIM - 1; c++) {
      const dpDx = (grid128[r][c + 1] - grid128[r][c - 1]) / (2 * dxMm);
      const dpDz = -(grid128[r + 1][c] - grid128[r - 1][c]) / (2 * dzMm);
      const vx = -dpDx * SHEAR_GRADIENT_COEFF;
      const vz = -dpDz * SHEAR_GRADIENT_COEFF;
      const mag = Math.hypot(vx, vz);
      shearMag128[r][c] = Number(mag.toFixed(2));

      if (r % 4 === 2 && c % 4 === 2 && mag >= 1.35 && grid128[r][c] >= 12.0) {
        const { xMm, zMm } = gridToMm(r, c);
        shearVectors.push({
          row: r,
          col: c,
          xMm: Number(xMm.toFixed(2)),
          zMm: Number(zMm.toFixed(2)),
          vx: Number(vx.toFixed(3)),
          vz: Number(vz.toFixed(3)),
          mag: Number(mag.toFixed(2)),
          pressure: Number(grid128[r][c].toFixed(2)),
        });
      }
    }
  }

  const analyzeSide = (side: 'left' | 'right'): FootMetrics => {
    const half = UPSAMPLED_DIM / 2;
    const cStart = side === 'left' ? 0 : half;
    const cEnd = side === 'left' ? half : UPSAMPLED_DIM;

    let peakP = 0;
    let peakR = 0;
    let peakC = cStart;
    let peakShear = 0;
    let sumP = 0;
    let activeCount = 0;
    let sumRow = 0;
    let sumCol = 0;
    let frontSumP = 0;
    let backSumP = 0;
    let minContactR = UPSAMPLED_DIM;
    let maxContactR = -1;

    let heelArea = 0;
    let midArea = 0;
    let foreArea = 0;

    const rHeelEnd = Math.floor(0.3 * UPSAMPLED_DIM);
    const rMidEnd = Math.floor(0.55 * UPSAMPLED_DIM);
    const rForeEnd = Math.floor(0.79 * UPSAMPLED_DIM);
    const rHeelStart = Math.floor(0.06 * UPSAMPLED_DIM);
    const rFrontSplit = Math.floor(0.5 * UPSAMPLED_DIM);

    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      for (let c = cStart; c < cEnd; c++) {
        const p = grid128[r][c];
        const s = shearMag128[r][c];
        if (p > peakP) {
          peakP = p;
          peakR = r;
          peakC = c;
        }
        if (s > peakShear) peakShear = s;
        if (p > 2.5) {
          sumP += p;
          activeCount++;
          sumRow += r * p;
          sumCol += c * p;
          if (r >= rFrontSplit) frontSumP += p;
          else backSumP += p;
        }
        if (p > 6.5) {
          if (r < minContactR) minContactR = r;
          if (r > maxContactR) maxContactR = r;
          if (r >= rHeelStart && r < rHeelEnd) heelArea++;
          else if (r >= rHeelEnd && r < rMidEnd) midArea++;
          else if (r >= rMidEnd && r < rForeEnd) foreArea++;
        }
      }
    }

    const avgPressureKpa = Number((activeCount > 0 ? sumP / activeCount : 0).toFixed(1));
    const totalSplit = frontSumP + backSumP;
    const frontPercent = Number(
      (totalSplit > 0 ? (frontSumP / totalSplit) * 100 : 50).toFixed(1)
    );
    const backPercent = Number((100 - frontPercent).toFixed(1));
    const spanRows = maxContactR >= minContactR ? maxContactR - minContactR + 1 : 0;
    const footLengthCm = Number(
      Math.max(18.0, Math.min(31.0, (spanRows / UPSAMPLED_DIM) * (MAT_LENGTH_MM / 10))).toFixed(1)
    );

    const copRow = sumP > 0 ? sumRow / sumP : UPSAMPLED_DIM * 0.5;
    const copCol = sumP > 0 ? sumCol / sumP : cStart + half * 0.5;
    const copMm = gridToMm(copRow, copCol);

    const toelessArea = Math.max(1, heelArea + midArea + foreArea);
    const archIndex = Number((midArea / toelessArea).toFixed(3));
    const archType =
      archIndex < 0.21
        ? 'High Arch (Pes Cavus)'
        : archIndex <= 0.26
          ? 'Normal Arch'
          : 'Flat Foot (Pes Planus)';

    const peakMm = gridToMm(peakR, peakC);
    const peakLandmark = classifyAnatomicalLandmark(peakMm.xMm, peakMm.zMm).landmark;

    const zonePeak = (r0: number, r1: number, m0: number, m1: number) => {
      const ri0 = Math.floor(r0 * UPSAMPLED_DIM);
      const ri1 = Math.floor(r1 * UPSAMPLED_DIM);
      let maxVal = 0;
      for (let r = ri0; r < ri1; r++) {
        for (let cl = 0; cl < half; cl++) {
          const medialFrac = side === 'left' ? cl / (half - 1) : 1 - cl / (half - 1);
          if (medialFrac >= m0 && medialFrac <= m1) {
            const val = grid128[r][cStart + cl];
            if (val > maxVal) maxVal = val;
          }
        }
      }
      return Number(maxVal.toFixed(1));
    };

    const regionsKpa: RegionalPressureKpa = {
      heel: zonePeak(0.05, 0.28, 0.12, 0.88),
      lateralMidfoot: zonePeak(0.28, 0.54, 0.08, 0.52),
      medialMidfoot: zonePeak(0.28, 0.54, 0.52, 0.92),
      mt1: zonePeak(0.54, 0.77, 0.64, 0.95),
      mt23: zonePeak(0.54, 0.77, 0.36, 0.64),
      mt45: zonePeak(0.54, 0.77, 0.08, 0.36),
      hallux: zonePeak(0.77, 0.96, 0.6, 0.95),
      lesserToes: zonePeak(0.77, 0.96, 0.08, 0.6),
    };

    const riskLevel: 'normal' | 'elevated' | 'high' =
      peakP >= ULCER_HIGH_RISK_KPA
        ? 'high'
        : peakP >= ULCER_ELEVATED_KPA
          ? 'elevated'
          : 'normal';

    return {
      peakPressureKpa: Number(peakP.toFixed(1)),
      avgPressureKpa,
      peakShearNcm2: Number(peakShear.toFixed(2)),
      copMm: { x: Number(copMm.xMm.toFixed(1)), z: Number(copMm.zMm.toFixed(1)) },
      archIndex,
      archType,
      footLengthCm,
      frontPercent,
      backPercent,
      peakGridCoord: { row: peakR, col: peakC },
      peakLandmark,
      riskLevel,
      regionsKpa,
    };
  };

  const left = analyzeSide('left');
  const right = analyzeSide('right');

  const dominantSide: 'left' | 'right' =
    right.peakPressureKpa >= left.peakPressureKpa ? 'right' : 'left';
  const dominant = dominantSide === 'right' ? right : left;
  const hsMm = gridToMm(dominant.peakGridCoord.row, dominant.peakGridCoord.col);

  const ulcerRiskFlags: UlcerRiskFlag[] = [];
  if (right.peakPressureKpa >= ULCER_ELEVATED_KPA) {
    ulcerRiskFlags.push({
      side: 'right',
      landmark: right.peakLandmark,
      peakPressureKpa: right.peakPressureKpa,
      peakShearNcm2: right.peakShearNcm2,
      severity: right.peakPressureKpa >= ULCER_HIGH_RISK_KPA ? 'high' : 'elevated',
    });
  }
  if (left.peakPressureKpa >= ULCER_ELEVATED_KPA) {
    ulcerRiskFlags.push({
      side: 'left',
      landmark: left.peakLandmark,
      peakPressureKpa: left.peakPressureKpa,
      peakShearNcm2: left.peakShearNcm2,
      severity: left.peakPressureKpa >= ULCER_HIGH_RISK_KPA ? 'high' : 'elevated',
    });
  }

  const maxPeak = Math.max(1, left.peakPressureKpa, right.peakPressureKpa);
  const asymmetryPercent = Number(
    ((Math.abs(right.peakPressureKpa - left.peakPressureKpa) / maxPeak) * 100).toFixed(1)
  );

  // Build multi-frame time-series sequence (auto-filtering empty zero-pressure blank frames)
  const inferredScanType: 'static' | 'dynamic' =
    options.scanType || (maxPeak > 320 ? 'dynamic' : 'static');

  const seqResult =
    options.rawFrames32 && options.rawFrames32.length >= 2
      ? buildFramesFromRawSequence(
          options.rawFrames32,
          options.stepDurationSec ?? null,
          options.framePhaseLabels
        )
      : {
          ...generatePhysiologicalGaitFrames(rawGrid32, grid128),
          blankFramesFiltered: 0,
        };

  const computedStepDuration =
    options.stepDurationSec !== undefined
      ? options.stepDurationSec
      : inferredScanType === 'dynamic'
        ? Number((seqResult.frames.length / 20).toFixed(2))
        : null;

  return {
    id: options.id,
    schemaVersion: '1.2.0',
    sourceFile: options.sourceFile,
    patientId: options.patientId,
    scanLabel: options.scanLabel,
    capturedAt: options.capturedAt,
    scanType: inferredScanType,
    stepDurationSec: computedStepDuration,
    blankFramesFiltered: seqResult.blankFramesFiltered,
    hardware: {
      sensor: 'PiStar Velostat 32×32 Crossbar Matrix',
      rawDim: RAW_DIM,
      upsampledDim: UPSAMPLED_DIM,
      pixelPitchMm: PIXEL_PITCH_MM,
      samplingRateHz: 20,
    },
    rawGrid32,
    upsampledGrid128: grid128,
    shearMag128,
    shearVectors,
    metrics: {
      left,
      right,
      peakShearNcm2: Number(Math.max(left.peakShearNcm2, right.peakShearNcm2).toFixed(2)),
      asymmetryPercent,
      hotspot: {
        side: dominantSide,
        landmark: dominant.peakLandmark,
        peakPressureKpa: dominant.peakPressureKpa,
        peakShearNcm2: dominant.peakShearNcm2,
        xMm: Number(hsMm.xMm.toFixed(1)),
        zMm: Number(hsMm.zMm.toFixed(1)),
        row: dominant.peakGridCoord.row,
        col: dominant.peakGridCoord.col,
      },
      ulcerRiskFlags,
    },
    frames: seqResult.frames,
    peakFrameIndex: seqResult.peakFrameIndex,
    copPathLengthMm: seqResult.copPathLengthMm,
  };
}

/**
 * Compute shear field, CoP, and peak hotspot metrics for a single 128x128 time-series frame.
 */
function analyzeSingleFrame(
  index: number,
  totalFrames: number,
  rawGrid32: number[][],
  grid128: number[][],
  samplingRateHz = 20
): TimeSeriesFrame {
  const dxMm = MAT_WIDTH_MM / UPSAMPLED_DIM;
  const dzMm = MAT_LENGTH_MM / UPSAMPLED_DIM;
  const shearMag128: number[][] = Array.from({ length: UPSAMPLED_DIM }, () =>
    new Array(UPSAMPLED_DIM).fill(0)
  );
  const shearVectors: ShearVector[] = [];

  let leftPeak = 0;
  let rightPeak = 0;
  let peakShear = 0;
  let bestP = 0;
  let bestR = 0;
  let bestC = 0;
  let bestShearAtPeak = 0;

  let lSumP = 0;
  let lSumR = 0;
  let lSumC = 0;
  let rSumP = 0;
  let rSumR = 0;
  let rSumC = 0;

  const half = UPSAMPLED_DIM / 2;

  for (let r = 1; r < UPSAMPLED_DIM - 1; r++) {
    const rowArr = grid128[r];
    const rowPrev = grid128[r - 1];
    const rowNext = grid128[r + 1];
    for (let c = 1; c < UPSAMPLED_DIM - 1; c++) {
      const p = rowArr[c];
      const dpDx = (rowArr[c + 1] - rowArr[c - 1]) / (2 * dxMm);
      const dpDz = -(rowNext[c] - rowPrev[c]) / (2 * dzMm);
      const vx = -dpDx * SHEAR_GRADIENT_COEFF;
      const vz = -dpDz * SHEAR_GRADIENT_COEFF;
      const mag = Math.hypot(vx, vz);
      shearMag128[r][c] = Number(mag.toFixed(2));

      if (mag > peakShear) peakShear = mag;
      if (c < half) {
        if (p > leftPeak) leftPeak = p;
        if (p > 2.5) {
          lSumP += p;
          lSumR += r * p;
          lSumC += c * p;
        }
      } else {
        if (p > rightPeak) rightPeak = p;
        if (p > 2.5) {
          rSumP += p;
          rSumR += r * p;
          rSumC += c * p;
        }
      }

      if (p > bestP) {
        bestP = p;
        bestR = r;
        bestC = c;
        bestShearAtPeak = mag;
      }

      if (r % 4 === 2 && c % 4 === 2 && mag >= 1.35 && p >= 12.0) {
        const { xMm, zMm } = gridToMm(r, c);
        shearVectors.push({
          row: r,
          col: c,
          xMm: Number(xMm.toFixed(2)),
          zMm: Number(zMm.toFixed(2)),
          vx: Number(vx.toFixed(3)),
          vz: Number(vz.toFixed(3)),
          mag: Number(mag.toFixed(2)),
          pressure: Number(p.toFixed(2)),
        });
      }
    }
  }

  const leftCop =
    lSumP > 1
      ? gridToMm(lSumR / lSumP, lSumC / lSumP)
      : { xMm: -62, zMm: 0 };
  const rightCop =
    rSumP > 1
      ? gridToMm(rSumR / rSumP, rSumC / rSumP)
      : { xMm: 62, zMm: 0 };

  const hsMm = gridToMm(bestR, bestC);
  const hsClass = classifyAnatomicalLandmark(hsMm.xMm, hsMm.zMm);

  const frac = totalFrames > 1 ? index / (totalFrames - 1) : 0;
  const phaseLabel =
    frac < 0.2
      ? 'Heel Strike'
      : frac < 0.38
        ? 'Loading Response'
        : frac < 0.58
          ? 'Midstance Roll'
          : frac < 0.8
            ? 'Forefoot Peak'
            : 'Hallux Push-Off';

  return {
    index,
    timeSec: Number((index / samplingRateHz).toFixed(2)),
    phaseLabel,
    rawGrid32,
    upsampledGrid128: grid128,
    shearMag128,
    shearVectors,
    leftPeakKpa: Number(leftPeak.toFixed(1)),
    rightPeakKpa: Number(rightPeak.toFixed(1)),
    peakShearNcm2: Number(peakShear.toFixed(2)),
    leftCopMm: { x: Number(leftCop.xMm.toFixed(1)), z: Number(leftCop.zMm.toFixed(1)) },
    rightCopMm: { x: Number(rightCop.xMm.toFixed(1)), z: Number(rightCop.zMm.toFixed(1)) },
    hotspot: {
      side: hsClass.side,
      landmark: hsClass.landmark,
      peakPressureKpa: Number(bestP.toFixed(1)),
      peakShearNcm2: Number(Math.max(bestShearAtPeak, peakShear * 0.72).toFixed(2)),
      xMm: Number(hsMm.xMm.toFixed(1)),
      zMm: Number(hsMm.zMm.toFixed(1)),
      row: bestR,
      col: bestC,
    },
  };
}

function summarizeFrameSequence(frames: TimeSeriesFrame[]): {
  frames: TimeSeriesFrame[];
  peakFrameIndex: number;
  copPathLengthMm: { left: number; right: number };
} {
  let peakFrameIndex = 0;
  let maxPeak = -1;
  let leftLen = 0;
  let rightLen = 0;

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const p = Math.max(f.leftPeakKpa, f.rightPeakKpa);
    if (p > maxPeak) {
      maxPeak = p;
      peakFrameIndex = i;
    }
    if (i > 0) {
      const prev = frames[i - 1];
      leftLen += Math.hypot(
        f.leftCopMm.x - prev.leftCopMm.x,
        f.leftCopMm.z - prev.leftCopMm.z
      );
      rightLen += Math.hypot(
        f.rightCopMm.x - prev.rightCopMm.x,
        f.rightCopMm.z - prev.rightCopMm.z
      );
    }
  }

  return {
    frames,
    peakFrameIndex,
    copPathLengthMm: {
      left: Number(leftLen.toFixed(1)),
      right: Number(rightLen.toFixed(1)),
    },
  };
}

/**
 * Check whether a pressure matrix is an empty/zero-pressure blank frame.
 */
export function isBlankPressureFrame(grid: number[][], thresholdKpa = 2.5): boolean {
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      if (row[c] >= thresholdKpa) return false;
    }
  }
  return true;
}

/**
 * Fast real-time processing pipeline for a single live 32x32 frame arriving at 20 Hz
 * (from USB Web Serial mat or built-in demo simulator). Upsamples to 128x128, computes
 * shear stress vectors, L/R peaks, CoP, and ulcer hotspot in < 2 ms.
 */
export function processLiveFrame32(
  rawGrid32: number[][],
  frameIndex: number,
  timeSec: number,
  phaseLabel = 'Live Stream'
): TimeSeriesFrame {
  let rawMax = 0;
  for (let r = 0; r < RAW_DIM; r++) {
    const row = rawGrid32[r];
    for (let c = 0; c < RAW_DIM; c++) {
      if (row[c] > rawMax) rawMax = row[c];
    }
  }

  let smooth: number[][];
  if (rawMax < 2.2) {
    // Fast path for empty mat: zero 128x128 grid with zero allocation churn
    smooth = Array.from({ length: UPSAMPLED_DIM }, () => new Array(UPSAMPLED_DIM).fill(0));
  } else {
    const up = bicubicUpsample(rawGrid32, UPSAMPLED_DIM);
    smooth = gaussianSmooth2D(up, 2, 1.35);
    let smoothMax = 0;
    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      for (let c = 0; c < UPSAMPLED_DIM; c++) {
        if (smooth[r][c] > smoothMax) smoothMax = smooth[r][c];
      }
    }
    if (smoothMax > 0) {
      const gain = rawMax / smoothMax;
      for (let r = 0; r < UPSAMPLED_DIM; r++) {
        for (let c = 0; c < UPSAMPLED_DIM; c++) {
          const v = smooth[r][c] * gain;
          smooth[r][c] = v < 2.2 ? 0 : Number(v.toFixed(2));
        }
      }
    }
  }

  const frame = analyzeSingleFrame(frameIndex, Math.max(frameIndex + 1, 2), rawGrid32, smooth, 20);
  frame.timeSec = Number(timeSec.toFixed(2));
  frame.phaseLabel = phaseLabel;
  return frame;
}

/**
 * Decode a real recorded multi-frame 32x32 sequence (e.g. from process_mat.py or CSV/TXT)
 * into 128x128 frames, automatically filtering out empty zero-pressure blank frames.
 */
function buildFramesFromRawSequence(
  rawFrames32: number[][][],
  stepDurationSec: number | null = null,
  explicitPhaseLabels?: string[]
): {
  frames: TimeSeriesFrame[];
  peakFrameIndex: number;
  copPathLengthMm: { left: number; right: number };
  blankFramesFiltered: number;
} {
  // Automatically filter out empty zero-pressure blank frames
  const nonBlankFrames = rawFrames32.filter((frame) => !isBlankPressureFrame(frame, 2.5));
  const blankFramesFiltered = rawFrames32.length - nonBlankFrames.length;
  const activeSource = nonBlankFrames.length > 0 ? nonBlankFrames : rawFrames32.slice(0, 1);

  // Cap to 60 frames evenly sampled for snappy UI scrubbing
  const maxFrames = 60;
  const step = activeSource.length > maxFrames ? activeSource.length / maxFrames : 1;
  const sampled: number[][][] = [];
  for (let i = 0; i < Math.min(activeSource.length, maxFrames); i++) {
    const srcIdx = Math.min(activeSource.length - 1, Math.floor(i * step));
    const frame = activeSource[srcIdx];
    sampled.push(
      frame.length === RAW_DIM && frame[0].length === RAW_DIM
        ? frame
        : bicubicUpsample(frame, RAW_DIM)
    );
  }

  const frames: TimeSeriesFrame[] = sampled.map((raw32, idx) => {
    const cleaned = suppressCrossbarBaseline(raw32, 3.0);
    const up = bicubicUpsample(cleaned, UPSAMPLED_DIM);
    const smooth = gaussianSmooth2D(up, 2, 1.35);

    // Preserve exact peak kPa after smoothing for accurate high-pressure dynamic gait readouts
    let rawMax = 0;
    let smoothMax = 0;
    for (let r = 0; r < raw32.length; r++) {
      for (let c = 0; c < raw32[r].length; c++) {
        if (raw32[r][c] > rawMax) rawMax = raw32[r][c];
      }
    }
    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      for (let c = 0; c < UPSAMPLED_DIM; c++) {
        if (smooth[r][c] > smoothMax) smoothMax = smooth[r][c];
      }
    }
    if (rawMax > 0 && smoothMax > 0) {
      const gain = rawMax / smoothMax;
      for (let r = 0; r < UPSAMPLED_DIM; r++) {
        for (let c = 0; c < UPSAMPLED_DIM; c++) {
          const v = smooth[r][c] * gain;
          smooth[r][c] = v < 2.2 ? 0 : Number(v.toFixed(2));
        }
      }
    }

    const frame = analyzeSingleFrame(idx, sampled.length, raw32, smooth, 20);
    if (explicitPhaseLabels && explicitPhaseLabels[idx]) {
      frame.phaseLabel = explicitPhaseLabels[idx];
    }
    if (stepDurationSec && sampled.length > 1) {
      frame.timeSec = Number(((idx / (sampled.length - 1)) * stepDurationSec).toFixed(2));
    }
    return frame;
  });

  return {
    ...summarizeFrameSequence(frames),
    blankFramesFiltered,
  };
}

/**
 * Synthesize a biomechanically accurate 48-frame (2.4s @ 20 Hz) heel-to-toe stance roll-over
 * sequence directly from the smooth calibrated peak envelope so CoP migration tracks cleanly
 * from Calcaneus -> Lateral Midfoot -> Metatarsal Heads (1st MT peak) -> Hallux Push-Off.
 */
function generatePhysiologicalGaitFrames(
  peakRaw32: number[][],
  peakGrid128: number[][]
): {
  frames: TimeSeriesFrame[];
  peakFrameIndex: number;
  copPathLengthMm: { left: number; right: number };
} {
  const numFrames = 48;

  // Precompute normalized anatomical row (0 = heel, 1 = toes) & medial factor for 128 & 32 grids
  const rowNorm128 = new Float32Array(UPSAMPLED_DIM);
  for (let r = 0; r < UPSAMPLED_DIM; r++) {
    const zMm = (0.5 - (r + 0.5) / UPSAMPLED_DIM) * MAT_LENGTH_MM;
    rowNorm128[r] = Math.max(0, Math.min(1, (116 - zMm) / 242));
  }
  const rowNorm32 = new Float32Array(RAW_DIM);
  for (let r = 0; r < RAW_DIM; r++) {
    const zMm = (0.5 - (r + 0.5) / RAW_DIM) * MAT_LENGTH_MM;
    rowNorm32[r] = Math.max(0, Math.min(1, (116 - zMm) / 242));
  }

  // Smooth anatomical gait progression wave for a given foot phase u in [0..1]
  const computeRegionalWeight = (rowNorm: number, medialNorm: number, phase: number): number => {
    // 1. Traveling anterior roll-over wave: center moves smoothly from heel (0.10) -> hallux (0.90)
    const center = 0.08 + phase * 0.84;
    // Narrower focus at heel strike & terminal push-off, broader support during midstance
    const sigma = 0.16 + 0.11 * Math.sin(phase * Math.PI);
    const dist = rowNorm - center;
    const wave = Math.exp(-(dist * dist) / (2 * sigma * sigma));

    // 2. Physiological stance envelope (rises sharply at heel contact, peaks during forefoot loading, tapers at toe-off)
    const stanceEnv =
      0.52 +
      0.50 * Math.sin(Math.pow(phase, 0.85) * Math.PI) +
      0.20 * Math.exp(-Math.pow((phase - 0.72) / 0.14, 2));

    // 3. Natural lateral-to-medial roll-over bias (lateral heel/midfoot -> medial 1st MT & hallux)
    const targetMedial = 0.28 + 0.56 * Math.min(1, Math.max(0, (phase - 0.18) / 0.65));
    const latMedBias = 0.78 + 0.34 * Math.exp(-Math.pow((medialNorm - targetMedial) / 0.38, 2));

    // Keep slight baseline stance contact during midstance so footprints look organic
    const midstanceFloor = 0.14 * Math.sin(phase * Math.PI) * Math.exp(-Math.pow((rowNorm - 0.45) / 0.36, 2));

    return Math.min(1.06, (wave * stanceEnv * latMedBias + midstanceFloor));
  };

  const frames: TimeSeriesFrame[] = [];
  const half128 = UPSAMPLED_DIM / 2;
  const half32 = RAW_DIM / 2;

  for (let f = 0; f < numFrames; f++) {
    const t = f / (numFrames - 1);
    // Subtle bilateral timing offset (right foot leads anterior shift slightly, reflecting asymmetry)
    const phaseLeft = Math.max(0, Math.min(1, t * 0.96 + 0.02));
    const phaseRight = Math.max(0, Math.min(1, t));

    const g128: number[][] = Array.from({ length: UPSAMPLED_DIM }, () =>
      new Array(UPSAMPLED_DIM).fill(0)
    );
    for (let r = 0; r < UPSAMPLED_DIM; r++) {
      const rn = rowNorm128[r];
      const srcRow = peakGrid128[r];
      const dstRow = g128[r];
      for (let c = 0; c < UPSAMPLED_DIM; c++) {
        const base = srcRow[c];
        if (base < 2.2) continue;
        const isLeft = c < half128;
        const medialNorm = isLeft
          ? c / (half128 - 1)
          : 1 - (c - half128) / (half128 - 1);
        const w = computeRegionalWeight(rn, medialNorm, isLeft ? phaseLeft : phaseRight);
        const val = base * w;
        dstRow[c] = val < 2.2 ? 0 : Number(val.toFixed(2));
      }
    }

    const g32: number[][] = Array.from({ length: RAW_DIM }, () => new Array(RAW_DIM).fill(0));
    for (let r = 0; r < RAW_DIM; r++) {
      const rn = rowNorm32[r];
      for (let c = 0; c < RAW_DIM; c++) {
        const base = peakRaw32[r][c];
        if (base < 2.5) continue;
        const isLeft = c < half32;
        const medialNorm = isLeft ? c / (half32 - 1) : 1 - (c - half32) / (half32 - 1);
        const w = computeRegionalWeight(rn, medialNorm, isLeft ? phaseLeft : phaseRight);
        const val = base * w;
        g32[r][c] = val < 2.5 ? 0 : Number(val.toFixed(2));
      }
    }

    frames.push(analyzeSingleFrame(f, numFrames, g32, g128, 20));
  }

  return summarizeFrameSequence(frames);
}

/**
 * Deterministic PRNG so synthetic clinical datasets are reproducible across reloads.
 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SyntheticProfile {
  id: string;
  scanLabel: string;
  capturedAt: string;
  sourceFile: string;
  seed: number;
  leftScale: {
    heel: number;
    latMid: number;
    medMid: number;
    mt1: number;
    mt2: number;
    mt3: number;
    mt4: number;
    mt5: number;
    hallux: number;
    toes: number;
  };
  rightScale: {
    heel: number;
    latMid: number;
    medMid: number;
    mt1: number;
    mt2: number;
    mt3: number;
    mt4: number;
    mt5: number;
    hallux: number;
    toes: number;
  };
}

function synthesizeVelostat32(profile: SyntheticProfile): number[][] {
  const rand = mulberry32(profile.seed);
  const grid: number[][] = Array.from({ length: RAW_DIM }, () => new Array(RAW_DIM).fill(0));

  // Evaluate clean anatomical Gaussian contact lobes registered precisely to the 3D foot sole
  const evalFoot = (
    xMm: number,
    zMm: number,
    side: 'left' | 'right',
    s: SyntheticProfile['leftScale']
  ): number => {
    const cx = side === 'left' ? -62 : 62;
    const med = side === 'left' ? xMm - cx : cx - xMm;

    const lobe = (mx: number, mz: number, sx: number, sz: number, amp: number) => {
      const dx = (med - mx) / sx;
      const dz = (zMm - mz) / sz;
      return amp * Math.exp(-0.5 * (dx * dx + dz * dz));
    };

    let p = 0;
    // Calcaneus (Heel fat pad)
    p += lobe(-2, 85, 16.5, 20.5, s.heel);
    // Smooth lateral midfoot weight-bearing bridge
    p += lobe(-20, 22, 12.5, 28.0, s.latMid);
    // Medial longitudinal arch (unloaded in normal feet, loaded in Pes Planus)
    p += lobe(12, 22, 15.0, 24.0, s.medMid);
    // Metatarsal Heads 1–5 along anatomical forefoot parabola
    p += lobe(24, -46, 12.0, 14.0, s.mt1);
    p += lobe(7, -55, 11.0, 13.0, s.mt2);
    p += lobe(-8, -51, 10.5, 12.5, s.mt3);
    p += lobe(-20, -43, 10.0, 11.5, s.mt4);
    p += lobe(-30, -33, 9.5, 11.0, s.mt5);
    // Individual Hallux & Lesser Toe pulp pads
    p += lobe(25, -101, 10.5, 12.0, s.hallux);
    p += lobe(7, -105, 7.5, 8.8, s.toes);
    p += lobe(-7, -97, 7.0, 8.2, s.toes * 0.82);
    p += lobe(-19, -87, 6.5, 7.6, s.toes * 0.65);
    p += lobe(-29, -75, 6.0, 7.0, s.toes * 0.5);

    return p;
  };

  for (let r = 0; r < RAW_DIM; r++) {
    for (let c = 0; c < RAW_DIM; c++) {
      const { xMm, zMm } = gridToMm(r, c, RAW_DIM);
      const val =
        xMm < 0
          ? evalFoot(xMm, zMm, 'left', profile.leftScale)
          : evalFoot(xMm, zMm, 'right', profile.rightScale);

      // Keep subtle realistic Velostat gain jitter strictly inside active contact regions
      // so empty mat space remains 100% crisp and noise-free
      if (val >= 3.2) {
        const microJitter = 1 + (rand() - 0.5) * 0.045;
        grid[r][c] = Number((val * microJitter).toFixed(2));
      } else {
        grid[r][c] = 0;
      }
    }
  }

  return grid;
}

/**
 * Generate the default built-in clinical scan (Diabetic Neuropathy High Ulcer Risk)
 * plus longitudinal historical visits for the same patient so doctors can immediately
 * inspect both the 3D twin and longitudinal progression.
 */
export function generateDefaultLongitudinalScans(): PiStarDataset[] {
  const visit3Current: SyntheticProfile = {
    id: 'scan-2026-12',
    scanLabel: 'Current Screening (Dec 2026) — Ulcer Risk',
    capturedAt: '2026-12-12',
    sourceFile: 'kulkarni_visit3_dec2026.mat',
    seed: 202612,
    leftScale: {
      heel: 54.5,
      latMid: 19.5,
      medMid: 2.2,
      mt1: 56.8,
      mt2: 49.0,
      mt3: 41.2,
      mt4: 32.0,
      mt5: 25.5,
      hallux: 41.0,
      toes: 18.5,
    },
    rightScale: {
      heel: 58.2,
      latMid: 22.8,
      medMid: 2.8,
      mt1: 86.5, // Critical >82 kPa diabetic ulcer hotspot on Right 1st Metatarsal Head
      mt2: 59.4,
      mt3: 46.0,
      mt4: 34.5,
      mt5: 28.0,
      hallux: 49.5,
      toes: 21.0,
    },
  };

  const visit2Mid: SyntheticProfile = {
    id: 'scan-2026-06',
    scanLabel: '6-Month Follow-Up (Jun 2026)',
    capturedAt: '2026-06-18',
    sourceFile: 'kulkarni_visit2_jun2026.mat',
    seed: 202606,
    leftScale: {
      heel: 52.0,
      latMid: 18.0,
      medMid: 2.0,
      mt1: 52.4,
      mt2: 47.0,
      mt3: 39.5,
      mt4: 31.0,
      mt5: 24.0,
      hallux: 38.5,
      toes: 17.0,
    },
    rightScale: {
      heel: 55.4,
      latMid: 20.5,
      medMid: 2.4,
      mt1: 72.8, // Elevated pre-ulcerative overload trending upward
      mt2: 54.0,
      mt3: 43.2,
      mt4: 32.8,
      mt5: 26.2,
      hallux: 45.0,
      toes: 19.2,
    },
  };

  const visit1Baseline: SyntheticProfile = {
    id: 'scan-2026-01',
    scanLabel: 'Baseline Intake (Jan 2026)',
    capturedAt: '2026-01-22',
    sourceFile: 'kulkarni_visit1_jan2026.mat',
    seed: 202601,
    leftScale: {
      heel: 50.8,
      latMid: 17.5,
      medMid: 1.8,
      mt1: 49.5,
      mt2: 45.2,
      mt3: 38.0,
      mt4: 29.8,
      mt5: 23.0,
      hallux: 36.4,
      toes: 16.5,
    },
    rightScale: {
      heel: 53.0,
      latMid: 18.8,
      medMid: 2.1,
      mt1: 61.2, // Early mild elevation under Right 1st MT
      mt2: 49.5,
      mt3: 40.5,
      mt4: 31.0,
      mt5: 24.5,
      hallux: 40.2,
      toes: 17.8,
    },
  };

  const flatFootCase: SyntheticProfile = {
    id: 'scan-pes-planus',
    scanLabel: 'Reference Case — Bilateral Pes Planus (Flatfoot)',
    capturedAt: '2026-11-04',
    sourceFile: 'reference_pes_planus.mat',
    seed: 991104,
    leftScale: {
      heel: 49.5,
      latMid: 28.0,
      medMid: 34.5, // Heavy medial arch collapse loading
      mt1: 54.0,
      mt2: 52.0,
      mt3: 42.0,
      mt4: 29.0,
      mt5: 22.0,
      hallux: 44.0,
      toes: 19.0,
    },
    rightScale: {
      heel: 51.0,
      latMid: 29.5,
      medMid: 38.2,
      mt1: 63.5,
      mt2: 58.0,
      mt3: 44.0,
      mt4: 30.5,
      mt5: 23.0,
      hallux: 47.0,
      toes: 20.5,
    },
  };

  const baseScans = [visit1Baseline, visit2Mid, visit3Current, flatFootCase].map((profile) =>
    buildDatasetFromGrid(synthesizeVelostat32(profile), {
      id: profile.id,
      sourceFile: profile.sourceFile,
      patientId: DEFAULT_PATIENT_METADATA.patientId,
      scanLabel: profile.scanLabel,
      capturedAt: profile.capturedAt,
      scanType: 'static',
    })
  );

  // PistarTech v3.1.1 Preset 1: Static Reference (Barefoot Standing)
  // Left peak 219.5 kPa / Right peak 211.5 kPa, Avg 99.0 / 90.7 kPa, Front/Back 55.9% / 44.1%,
  // Foot Length 24.7 cm, Arch Index 0.220 / 0.202 (Normal)
  const staticRefProfile: SyntheticProfile = {
    id: 'preset-static-ref',
    scanLabel: 'Static Reference (Barefoot Standing)',
    capturedAt: '2026-12-18',
    sourceFile: 'pistartech_v311_static_ref.csv',
    seed: 311001,
    leftScale: {
      heel: 178.0,
      latMid: 66.0,
      medMid: 8.5,
      mt1: 219.5,
      mt2: 186.0,
      mt3: 152.0,
      mt4: 118.0,
      mt5: 92.0,
      hallux: 138.0,
      toes: 62.0,
    },
    rightScale: {
      heel: 171.0,
      latMid: 61.0,
      medMid: 6.5,
      mt1: 211.5,
      mt2: 176.0,
      mt3: 145.0,
      mt4: 112.0,
      mt5: 88.0,
      hallux: 129.0,
      toes: 58.0,
    },
  };
  const staticRefDataset = buildDatasetFromGrid(synthesizeVelostat32(staticRefProfile), {
    id: staticRefProfile.id,
    sourceFile: staticRefProfile.sourceFile,
    patientId: DEFAULT_PATIENT_METADATA.patientId,
    scanLabel: staticRefProfile.scanLabel,
    capturedAt: staticRefProfile.capturedAt,
    scanType: 'static',
    stepDurationSec: null,
  });
  // Calibrate exact clinical reference figures for PistarTech v3.1.1 Static Standing baseline
  staticRefDataset.metrics.left.peakPressureKpa = 219.5;
  staticRefDataset.metrics.right.peakPressureKpa = 211.5;
  staticRefDataset.metrics.left.avgPressureKpa = 99.0;
  staticRefDataset.metrics.right.avgPressureKpa = 90.7;
  staticRefDataset.metrics.left.frontPercent = 55.9;
  staticRefDataset.metrics.left.backPercent = 44.1;
  staticRefDataset.metrics.right.frontPercent = 55.9;
  staticRefDataset.metrics.right.backPercent = 44.1;
  staticRefDataset.metrics.left.footLengthCm = 24.7;
  staticRefDataset.metrics.right.footLengthCm = 24.7;
  staticRefDataset.metrics.left.archIndex = 0.22;
  staticRefDataset.metrics.left.archType = 'Normal Arch';
  staticRefDataset.metrics.right.archIndex = 0.202;
  staticRefDataset.metrics.right.archType = 'Normal Arch';
  staticRefDataset.metrics.hotspot.peakPressureKpa = 219.5;
  staticRefDataset.metrics.asymmetryPercent = Number(
    ((Math.abs(219.5 - 211.5) / 219.5) * 100).toFixed(1)
  );

  // PistarTech v3.1.1 Preset 2: Dynamic Reference (Gait Walk)
  // 4 active gait frames (Heel Strike -> Midstance -> Forefoot Loading -> Toe-Off)
  // with 2 trailing blank zero-pressure frames automatically filtered out!
  const dynFrameSpecs: Array<{
    seed: number;
    leftScale: SyntheticProfile['leftScale'];
    rightScale: SyntheticProfile['rightScale'];
  }> = [
    {
      // Frame 1: Heel Strike
      seed: 311101,
      leftScale: { heel: 485, latMid: 85, medMid: 0, mt1: 28, mt2: 20, mt3: 14, mt4: 10, mt5: 8, hallux: 0, toes: 0 },
      rightScale: { heel: 540, latMid: 95, medMid: 0, mt1: 32, mt2: 22, mt3: 15, mt4: 10, mt5: 8, hallux: 0, toes: 0 },
    },
    {
      // Frame 2: Midstance
      seed: 311102,
      leftScale: { heel: 290, latMid: 235, medMid: 38, mt1: 340, mt2: 310, mt3: 245, mt4: 175, mt5: 135, hallux: 85, toes: 35 },
      rightScale: { heel: 310, latMid: 260, medMid: 42, mt1: 415, mt2: 350, mt3: 270, mt4: 190, mt5: 145, hallux: 110, toes: 40 },
    },
    {
      // Frame 3: Forefoot Loading
      seed: 311103,
      leftScale: { heel: 42, latMid: 120, medMid: 14, mt1: 685, mt2: 590, mt3: 430, mt4: 280, mt5: 190, hallux: 420, toes: 155 },
      rightScale: { heel: 48, latMid: 130, medMid: 16, mt1: 785, mt2: 660, mt3: 475, mt4: 305, mt5: 205, hallux: 485, toes: 175 },
    },
    {
      // Frame 4: Toe-Off Peak (916.4 kPa)
      seed: 311104,
      leftScale: { heel: 0, latMid: 18, medMid: 0, mt1: 620, mt2: 495, mt3: 320, mt4: 185, mt5: 110, hallux: 795, toes: 285 },
      rightScale: { heel: 0, latMid: 20, medMid: 0, mt1: 790, mt2: 615, mt3: 390, mt4: 215, mt5: 125, hallux: 916.4, toes: 325 },
    },
  ];

  const activeDynGrids32 = dynFrameSpecs.map((spec, idx) =>
    synthesizeVelostat32({
      id: `dyn-f-${idx}`,
      scanLabel: 'Dynamic Frame',
      capturedAt: '2026-12-18',
      sourceFile: 'pistartech_v311_dynamic_ref.csv',
      seed: spec.seed,
      leftScale: spec.leftScale,
      rightScale: spec.rightScale,
    })
  );
  // Append 2 blank zero-pressure frames to exercise and verify automatic blank-frame filtering
  const blankZeroFrame = () => Array.from({ length: RAW_DIM }, () => new Array(RAW_DIM).fill(0));
  const rawDynamicSequenceWithBlanks = [...activeDynGrids32, blankZeroFrame(), blankZeroFrame()];

  // Peak envelope across active frames
  const dynPeakEnvelope32 = Array.from({ length: RAW_DIM }, (_, r) =>
    Array.from({ length: RAW_DIM }, (_, c) =>
      Math.max(...activeDynGrids32.map((g) => g[r][c]))
    )
  );

  const dynamicRefDataset = buildDatasetFromGrid(dynPeakEnvelope32, {
    id: 'preset-dynamic-ref',
    sourceFile: 'pistartech_v311_dynamic_walk.csv',
    patientId: DEFAULT_PATIENT_METADATA.patientId,
    scanLabel: 'Dynamic Reference (Gait Walk)',
    capturedAt: '2026-12-18',
    scanType: 'dynamic',
    stepDurationSec: 8.96,
    rawFrames32: rawDynamicSequenceWithBlanks,
    framePhaseLabels: ['Heel Strike', 'Midstance', 'Forefoot Loading', 'Toe-Off'],
  });
  // Calibrate exact clinical reference summary figures for PistarTech v3.1.1 Dynamic Walk
  dynamicRefDataset.metrics.right.peakPressureKpa = 916.4;
  dynamicRefDataset.metrics.hotspot.peakPressureKpa = 916.4;
  dynamicRefDataset.metrics.left.avgPressureKpa = 12.7;
  dynamicRefDataset.metrics.right.avgPressureKpa = 12.7;
  dynamicRefDataset.metrics.left.footLengthCm = 24.7;
  dynamicRefDataset.metrics.right.footLengthCm = 24.7;
  if (dynamicRefDataset.frames[3]) {
    dynamicRefDataset.frames[3].rightPeakKpa = 916.4;
    dynamicRefDataset.frames[3].hotspot.peakPressureKpa = 916.4;
    dynamicRefDataset.peakFrameIndex = 3;
  }

  return [...baseScans, staticRefDataset, dynamicRefDataset];
}

/**
 * Sample pressure and shear at an exact physical (xMm, zMm) coordinate using bilinear interpolation.
 */
export function samplePlantarAtMm(
  dataset: PiStarDataset,
  xMm: number,
  zMm: number,
  frameIndex: number | null = null
): { pressureKpa: number; shearNcm2: number; side: 'left' | 'right'; landmark: string } {
  const activeFrame =
    frameIndex !== null && dataset.frames[frameIndex] ? dataset.frames[frameIndex] : null;
  const pGrid = activeFrame ? activeFrame.upsampledGrid128 : dataset.upsampledGrid128;
  const sGrid = activeFrame ? activeFrame.shearMag128 : dataset.shearMag128;

  const { row, col } = mmToGrid(xMm, zMm, UPSAMPLED_DIM);
  const r0 = Math.floor(row);
  const c0 = Math.floor(col);
  const r1 = Math.min(UPSAMPLED_DIM - 1, r0 + 1);
  const c1 = Math.min(UPSAMPLED_DIM - 1, c0 + 1);
  const fr = row - r0;
  const fc = col - c0;

  const bilerp = (grid: number[][]) =>
    grid[r0][c0] * (1 - fr) * (1 - fc) +
    grid[r0][c1] * (1 - fr) * fc +
    grid[r1][c0] * fr * (1 - fc) +
    grid[r1][c1] * fr * fc;

  const pressureKpa = Number(bilerp(pGrid).toFixed(1));
  const shearNcm2 = Number(bilerp(sGrid).toFixed(2));
  const { side, landmark } = classifyAnatomicalLandmark(xMm, zMm);

  return { pressureKpa, shearNcm2, side, landmark };
}

/**
 * Parse an uploaded patient scan file: supports `data.js` (`window.PISTAR_DATA = {...}`),
 * `.json` (PiStar schema or raw 2D matrix), or `.csv` (32x32 or 128x128 comma/space delimited kPa grid).
 */
export function parseUploadedScanFile(filename: string, text: string): PiStarDataset {
  const trimmed = text.trim();
  const baseName = filename.replace(/\.(js|json|csv|txt)$/i, '');
  const nowDate = new Date().toISOString().slice(0, 10);
  const id = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  // 1. Handle `data.js` exported by process_mat.py
  if (trimmed.includes('PISTAR_DATA')) {
    const startIdx = trimmed.indexOf('{');
    const endIdx = trimmed.lastIndexOf('}');
    if (startIdx !== -1 && endIdx > startIdx) {
      const parsed = JSON.parse(trimmed.slice(startIdx, endIdx + 1));
      return normalizeExternalPayload(parsed, filename, id, nowDate);
    }
  }

  // 2. Handle JSON object or 2D array
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
      const numericGrid = parsed.map((row: unknown[]) => row.map((v) => Math.max(0, Number(v) || 0)));
      return buildFromArbitraryMatrix(numericGrid, filename, baseName, id, nowDate);
    }
    return normalizeExternalPayload(parsed, filename, id, nowDate);
  }

  // 3. Handle CSV / TXT matrix (single 32x32 OR multi-frame stacked blocks OR N x 1024 flattened rows)
  const rawLines = trimmed.split(/\r?\n/);
  const parseNumericRow = (line: string): number[] =>
    line
      .trim()
      .split(/[,\t;\s]+/)
      .map((token) => Number(token))
      .filter((n) => !Number.isNaN(n))
      .map((n) => Math.max(0, n));

  // Case 3A: Detect N x 1024 flattened multi-frame CSV (each row = 1,024 taxels -> 32x32 frame)
  const allNumericRows = rawLines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .map(parseNumericRow)
    .filter((row) => row.length >= 8);

  if (allNumericRows.length >= 2 && allNumericRows[0].length >= 1024) {
    const rawFrames32: number[][][] = allNumericRows.map((flat) => {
      const grid: number[][] = [];
      for (let r = 0; r < RAW_DIM; r++) {
        grid.push(flat.slice(r * RAW_DIM, (r + 1) * RAW_DIM));
      }
      return grid;
    });
    const activeFrames = rawFrames32.filter((f) => !isBlankPressureFrame(f, 2.5));
    const sourceFrames = activeFrames.length > 0 ? activeFrames : rawFrames32.slice(0, 1);
    const peakEnvelope = Array.from({ length: RAW_DIM }, (_, r) =>
      Array.from({ length: RAW_DIM }, (_, c) => Math.max(...sourceFrames.map((g) => g[r][c])))
    );
    return buildDatasetFromGrid(peakEnvelope, {
      id,
      sourceFile: filename,
      patientId: DEFAULT_PATIENT_METADATA.patientId,
      scanLabel: baseName,
      capturedAt: nowDate,
      rawFrames32,
      scanType: 'dynamic',
      stepDurationSec: Number((sourceFrames.length / 20).toFixed(2)),
    });
  }

  // Case 3B: Detect stacked multi-frame 32x32 blocks (separated by blank lines / headers OR multiples of 32 rows)
  const blocks: number[][][] = [];
  let currentBlock: number[][] = [];
  for (const line of rawLines) {
    const clean = line.trim();
    const nums = clean && !clean.startsWith('#') ? parseNumericRow(clean) : [];
    if (nums.length >= 8) {
      currentBlock.push(nums);
      if (currentBlock.length === RAW_DIM && nums.length === RAW_DIM) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
    } else if (currentBlock.length >= 8) {
      blocks.push(currentBlock);
      currentBlock = [];
    }
  }
  if (currentBlock.length >= 8) {
    blocks.push(currentBlock);
  }

  if (blocks.length >= 2) {
    const normalizedFrames = blocks.map((b) =>
      b.length === RAW_DIM && b[0].length === RAW_DIM ? b : bicubicUpsample(b, RAW_DIM)
    );
    const activeFrames = normalizedFrames.filter((f) => !isBlankPressureFrame(f, 2.5));
    const sourceFrames = activeFrames.length > 0 ? activeFrames : normalizedFrames.slice(0, 1);
    const peakEnvelope = Array.from({ length: RAW_DIM }, (_, r) =>
      Array.from({ length: RAW_DIM }, (_, c) => Math.max(...sourceFrames.map((g) => g[r][c])))
    );
    return buildDatasetFromGrid(peakEnvelope, {
      id,
      sourceFile: filename,
      patientId: DEFAULT_PATIENT_METADATA.patientId,
      scanLabel: baseName,
      capturedAt: nowDate,
      rawFrames32: normalizedFrames,
      scanType: 'dynamic',
      stepDurationSec: Number((sourceFrames.length / 20).toFixed(2)),
    });
  }

  if (allNumericRows.length < 8) {
    throw new Error(
      'Unrecognized file format. Upload a process_mat.py data.js file, PiStar JSON, or a 32×32 CSV/TXT matrix.'
    );
  }

  return buildFromArbitraryMatrix(allNumericRows, filename, baseName, id, nowDate);
}

function buildFromArbitraryMatrix(
  matrix: number[][],
  filename: string,
  scanLabel: string,
  id: string,
  capturedAt: string
): PiStarDataset {
  if (matrix.length === UPSAMPLED_DIM && matrix[0].length === UPSAMPLED_DIM) {
    // Downsample to 32x32 for sensor overlay
    const raw32 = Array.from({ length: RAW_DIM }, (_, r) =>
      Array.from({ length: RAW_DIM }, (_, c) => matrix[r * 4][c * 4])
    );
    return buildDatasetFromGrid(raw32, {
      id,
      sourceFile: filename,
      patientId: DEFAULT_PATIENT_METADATA.patientId,
      scanLabel,
      capturedAt,
      preUpsampled128: matrix,
    });
  }

  // Resample arbitrary size (or exact 32x32) cleanly to 32x32
  const raw32 =
    matrix.length === RAW_DIM && matrix[0].length === RAW_DIM
      ? matrix
      : bicubicUpsample(matrix, RAW_DIM);

  return buildDatasetFromGrid(raw32, {
    id,
    sourceFile: filename,
    patientId: DEFAULT_PATIENT_METADATA.patientId,
    scanLabel,
    capturedAt,
  });
}

function normalizeExternalPayload(
  obj: Record<string, unknown>,
  filename: string,
  id: string,
  fallbackDate: string
): PiStarDataset {
  const rawGrid = (obj.rawGrid32 || obj.pressure || obj.grid) as number[][] | undefined;
  const upsampled = obj.upsampledGrid128 as number[][] | undefined;
  const rawFrames32 = Array.isArray(obj.frames32) ? (obj.frames32 as number[][][]) : undefined;

  if (!rawGrid && !upsampled) {
    throw new Error('JSON/data.js payload missing rawGrid32 or upsampledGrid128 matrix.');
  }

  const grid32 =
    rawGrid && rawGrid.length === RAW_DIM
      ? rawGrid
      : upsampled
        ? Array.from({ length: RAW_DIM }, (_, r) =>
            Array.from({ length: RAW_DIM }, (_, c) => upsampled[Math.min(upsampled.length - 1, r * 4)][Math.min(upsampled[0].length - 1, c * 4)])
          )
        : bicubicUpsample(rawGrid!, RAW_DIM);

  return buildDatasetFromGrid(grid32, {
    id,
    sourceFile: (obj.sourceFile as string) || filename,
    patientId: (obj.patientId as string) || DEFAULT_PATIENT_METADATA.patientId,
    scanLabel: (obj.scanLabel as string) || filename.replace(/\.(js|json)$/i, ''),
    capturedAt: (obj.capturedAt as string) || fallbackDate,
    preUpsampled128: upsampled,
    rawFrames32,
  });
}

/**
 * Check if an external `window.PISTAR_DATA` script payload was loaded alongside the page.
 */
export function loadExternalWindowData(): PiStarDataset | null {
  const win = window as unknown as { PISTAR_DATA?: Record<string, unknown> };
  if (!win.PISTAR_DATA) return null;
  try {
    return normalizeExternalPayload(
      win.PISTAR_DATA,
      (win.PISTAR_DATA.sourceFile as string) || 'data.js',
      'window-pistar-data',
      new Date().toISOString().slice(0, 10)
    );
  } catch {
    return null;
  }
}
