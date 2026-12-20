/**
 * Crisp Clinical Colormap & High-Resolution 2D Plantar Heatmap Renderer
 * --------------------------------------------------------------------------
 * Renders razor-sharp, smooth, noise-free bilateral plantar heatmaps and
 * longitudinal difference maps directly at native canvas resolution using
 * bilinear interpolation + clean iso-pressure contour lines + selectable
 * clinical colormaps (Clinical Jet, Thermal Iron, Viridis Safe, Radiology Red).
 */

import { PiStarDataset, UPSAMPLED_DIM, gridToMm } from './biomechanics';
import { HeatmapPaletteId, samplePaletteRgb } from '../theme/colorOptions';

export function pressureToRgb(
  kpa: number,
  lightBackground = false,
  paletteId: HeatmapPaletteId = 'clinical',
  maxKpa = 250
): [number, number, number, number] {
  const bg: [number, number, number] = lightBackground ? [246, 249, 253] : [11, 18, 32];
  if (kpa < 3.0) {
    return [bg[0], bg[1], bg[2], 255];
  }
  const [cr, cg, cb] = samplePaletteRgb(kpa, paletteId, maxKpa);
  // Smooth anti-aliased edge feathering between 3 kPa and 7.5 kPa for crisp footprints
  const edge = Math.min(1, Math.max(0, (kpa - 3.0) / 4.5));
  const blend = edge * edge * (3 - 2 * edge);
  return [
    Math.round(bg[0] + (cr - bg[0]) * blend),
    Math.round(bg[1] + (cg - bg[1]) * blend),
    Math.round(bg[2] + (cb - bg[2]) * blend),
    255,
  ];
}

/**
 * Crisp diverging clinical colormap for longitudinal Delta (T1 - T0) shifts.
 */
export function deltaToRgb(
  deltaKpa: number,
  lightBackground = false
): [number, number, number, number] {
  const bg: [number, number, number] = lightBackground ? [246, 249, 253] : [11, 18, 32];
  const absD = Math.abs(deltaKpa);
  if (absD < 2.2) return [bg[0], bg[1], bg[2], 255];

  const edge = Math.min(1, (absD - 2.2) / 3.0);
  const alpha = edge * edge * (3 - 2 * edge);
  const t = Math.min(1, (absD - 2.2) / 24.0);

  let tr: number;
  let tg: number;
  let tb: number;

  if (deltaKpa < 0) {
    // Pressure relief -> crisp sky/cyan
    tr = Math.round(14 + 42 * (1 - t));
    tg = Math.round(165 + 45 * t);
    tb = Math.round(233 + 18 * t);
  } else if (t < 0.45) {
    const k = t / 0.45;
    tr = Math.round(190 + (245 - 190) * k);
    tg = Math.round(125 + (158 - 125) * k);
    tb = Math.round(25 + (11 - 25) * k);
  } else {
    const k = (t - 0.45) / 0.55;
    tr = Math.round(245 + (220 - 245) * k);
    tg = Math.round(158 + (38 - 158) * k);
    tb = Math.round(11 + (38 - 11) * k);
  }

  return [
    Math.round(bg[0] + (tr - bg[0]) * alpha),
    Math.round(bg[1] + (tg - bg[1]) * alpha),
    Math.round(bg[2] + (tb - bg[2]) * alpha),
    255,
  ];
}

/**
 * Sample bilinearly from a 128x128 grid at continuous canvas coordinates so
 * full-resolution 2D heatmaps have zero pixelation or aliasing noise.
 */
function sampleGridBilinear(grid: number[][], rowF: number, colF: number): number {
  const r0 = Math.max(0, Math.min(UPSAMPLED_DIM - 1, Math.floor(rowF)));
  const c0 = Math.max(0, Math.min(UPSAMPLED_DIM - 1, Math.floor(colF)));
  const r1 = Math.min(UPSAMPLED_DIM - 1, r0 + 1);
  const c1 = Math.min(UPSAMPLED_DIM - 1, c0 + 1);
  const fr = rowF - r0;
  const fc = colF - c0;

  return (
    grid[r0][c0] * (1 - fr) * (1 - fc) +
    grid[r0][c1] * (1 - fr) * fc +
    grid[r1][c0] * fr * (1 - fc) +
    grid[r1][c1] * fr * fc
  );
}

/**
 * Render a razor-sharp, full-resolution calibrated 2D bilateral plantar pressure heatmap.
 */
export function renderPlantarHeatmapCanvas(
  canvas: HTMLCanvasElement,
  dataset: PiStarDataset,
  options: {
    lightBackground?: boolean;
    paletteId?: HeatmapPaletteId;
    maxKpa?: number;
    showGrid?: boolean;
    showCop?: boolean;
    showCopPath?: boolean;
    showHotspot?: boolean;
    showLabels?: boolean;
  } = {}
): void {
  const {
    lightBackground = false,
    paletteId = 'clinical',
    maxKpa = 250,
    showGrid = true,
    showCop = true,
    showCopPath = false,
    showHotspot = true,
    showLabels = true,
  } = options;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  const img = ctx.createImageData(width, height);
  const data = img.data;
  const grid = dataset.upsampledGrid128;

  const c1 = maxKpa * 0.26;
  const c2 = maxKpa * 0.52;
  const c3 = maxKpa * 0.78;
  const tol1 = maxKpa * 0.008;
  const tol2 = maxKpa * 0.009;
  const tol3 = maxKpa * 0.011;

  for (let py = 0; py < height; py++) {
    const rowF = (1 - (py + 0.5) / height) * (UPSAMPLED_DIM - 1);
    for (let px = 0; px < width; px++) {
      const colF = ((px + 0.5) / width) * (UPSAMPLED_DIM - 1);
      const kpa = sampleGridBilinear(grid, rowF, colF);

      let [rr, gg, bb, aa] = pressureToRgb(kpa, lightBackground, paletteId, maxKpa);

      // Subtle crisp clinical iso-pressure contour lines at 26%, 52%, and 78% of active scale
      if (kpa >= c1 * 0.75) {
        const d1 = Math.abs(kpa - c1);
        const d2 = Math.abs(kpa - c2);
        const d3 = Math.abs(kpa - c3);
        const contour =
          d3 < tol3 ? 0.58 : d2 < tol2 ? 0.28 : d1 < tol1 ? 0.2 : 0;
        if (contour > 0) {
          const target = lightBackground ? 20 : 255;
          rr = Math.round(rr + (target - rr) * contour);
          gg = Math.round(gg + (target - gg) * contour);
          bb = Math.round(bb + (target - bb) * contour);
        }
      }

      const idx = (py * width + px) * 4;
      data[idx] = rr;
      data[idx + 1] = gg;
      data[idx + 2] = bb;
      data[idx + 3] = aa;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle calibrated sensor grid
  if (showGrid) {
    ctx.strokeStyle = lightBackground ? 'rgba(15, 23, 42, 0.065)' : 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const stepX = width / 12;
    const stepY = height / 12;
    ctx.beginPath();
    for (let i = 1; i < 12; i++) {
      ctx.moveTo(Math.round(i * stepX) + 0.5, 0);
      ctx.lineTo(Math.round(i * stepX) + 0.5, height);
      ctx.moveTo(0, Math.round(i * stepY) + 0.5);
      ctx.lineTo(width, Math.round(i * stepY) + 0.5);
    }
    ctx.stroke();

    // Midline divider
    ctx.strokeStyle = lightBackground ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.25)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(width / 2, 12);
    ctx.lineTo(width / 2, height - 12);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Optional CoP Migration Path (heel-to-toe progression butterfly)
  if (showCopPath && dataset.frames && dataset.frames.length >= 2) {
    const drawPath = (side: 'left' | 'right', strokeCol: string) => {
      ctx.save();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      dataset.frames.forEach((f, idx) => {
        const pt = side === 'left' ? f.leftCopMm : f.rightCopMm;
        const u = pt.x / 260 + 0.5;
        const v = 0.5 - pt.z / 280;
        const cx = u * width;
        const cy = (1 - v) * height;
        if (idx === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      });
      ctx.stroke();

      // Start (heel) and end (toe-off) markers
      const first = side === 'left' ? dataset.frames[0].leftCopMm : dataset.frames[0].rightCopMm;
      const last =
        side === 'left'
          ? dataset.frames[dataset.frames.length - 1].leftCopMm
          : dataset.frames[dataset.frames.length - 1].rightCopMm;
      [first, last].forEach((pt, idx) => {
        const cx = (pt.x / 260 + 0.5) * width;
        const cy = (1 - (0.5 - pt.z / 280)) * height;
        ctx.fillStyle = idx === 0 ? '#0284c7' : '#ef4444';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    };
    drawPath('left', lightBackground ? 'rgba(2, 132, 199, 0.85)' : 'rgba(56, 189, 248, 0.9)');
    drawPath('right', lightBackground ? 'rgba(220, 38, 38, 0.85)' : 'rgba(251, 113, 133, 0.92)');
  }

  // CoP crosshairs
  if (showCop) {
    const drawCop = (cop: { x: number; z: number }) => {
      const u = cop.x / 260 + 0.5;
      const v = 0.5 - cop.z / 280;
      const cx = u * width;
      const cy = (1 - v) * height;
      ctx.strokeStyle = lightBackground ? '#0f172a' : '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 5, 0, Math.PI * 2);
      ctx.moveTo(cx - 8.5, cy);
      ctx.lineTo(cx + 8.5, cy);
      ctx.moveTo(cx, cy - 8.5);
      ctx.lineTo(cx, cy + 8.5);
      ctx.stroke();
    };
    drawCop(dataset.metrics.left.copMm);
    drawCop(dataset.metrics.right.copMm);
  }

  // Hotspot target ring
  if (showHotspot && dataset.metrics.hotspot.peakPressureKpa >= 55) {
    const hs = dataset.metrics.hotspot;
    const cx = ((hs.col + 0.5) / UPSAMPLED_DIM) * width;
    const cy = (1 - (hs.row + 0.5) / UPSAMPLED_DIM) * height;
    ctx.strokeStyle = hs.peakPressureKpa >= 75 ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (showLabels) {
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = lightBackground ? '#334155' : '#94a3b8';
    ctx.fillText('LEFT FOOT', 10, 18);
    ctx.fillText('RIGHT FOOT', width / 2 + 10, 18);
    ctx.font = '500 10.5px "IBM Plex Mono", monospace';
    ctx.fillText(`Peak ${dataset.metrics.left.peakPressureKpa.toFixed(1)} kPa`, 10, height - 10);
    ctx.fillText(
      `Peak ${dataset.metrics.right.peakPressureKpa.toFixed(1)} kPa`,
      width / 2 + 10,
      height - 10
    );
  }
}

/**
 * Render a razor-sharp Longitudinal Delta Heatmap (Follow-Up T1 minus Baseline T0).
 */
export function renderDeltaHeatmapCanvas(
  canvas: HTMLCanvasElement,
  baseline: PiStarDataset,
  followUp: PiStarDataset,
  lightBackground = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  const img = ctx.createImageData(width, height);
  const data = img.data;

  let maxIncrease = 0;
  let maxIncreaseR = 0;
  let maxIncreaseC = 0;

  for (let r = 0; r < UPSAMPLED_DIM; r++) {
    for (let c = 0; c < UPSAMPLED_DIM; c++) {
      const d = followUp.upsampledGrid128[r][c] - baseline.upsampledGrid128[r][c];
      if (d > maxIncrease) {
        maxIncrease = d;
        maxIncreaseR = r;
        maxIncreaseC = c;
      }
    }
  }

  for (let py = 0; py < height; py++) {
    const rowF = (1 - (py + 0.5) / height) * (UPSAMPLED_DIM - 1);
    for (let px = 0; px < width; px++) {
      const colF = ((px + 0.5) / width) * (UPSAMPLED_DIM - 1);
      const p1 = sampleGridBilinear(followUp.upsampledGrid128, rowF, colF);
      const p0 = sampleGridBilinear(baseline.upsampledGrid128, rowF, colF);
      const delta = p1 - p0;
      const [rr, gg, bb, aa] = deltaToRgb(delta, lightBackground);
      const idx = (py * width + px) * 4;
      data[idx] = rr;
      data[idx + 1] = gg;
      data[idx + 2] = bb;
      data[idx + 3] = aa;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle grid & midline
  ctx.strokeStyle = lightBackground ? 'rgba(15, 23, 42, 0.065)' : 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(Math.round((i * width) / 12) + 0.5, 0);
    ctx.lineTo(Math.round((i * width) / 12) + 0.5, height);
    ctx.moveTo(0, Math.round((i * height) / 12) + 0.5);
    ctx.lineTo(width, Math.round((i * height) / 12) + 0.5);
    ctx.stroke();
  }
  ctx.strokeStyle = lightBackground ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.25)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(width / 2, 12);
  ctx.lineTo(width / 2, height - 12);
  ctx.stroke();
  ctx.setLineDash([]);

  if (maxIncrease >= 5) {
    const cx = ((maxIncreaseC + 0.5) / UPSAMPLED_DIM) * width;
    const cy = (1 - (maxIncreaseR + 0.5) / UPSAMPLED_DIM) * height;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.stroke();

    const { xMm } = gridToMm(maxIncreaseR, maxIncreaseC);
    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = lightBackground ? '#b91c1c' : '#fca5a5';
    const label = `+${maxIncrease.toFixed(1)} kPa (${xMm >= 0 ? 'R' : 'L'})`;
    ctx.fillText(label, Math.min(width - 120, Math.max(8, cx - 36)), Math.max(26, cy - 16));
  }

  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = lightBackground ? '#334155' : '#94a3b8';
  ctx.fillText('DELTA (T1 - T0)', 10, 18);
}
