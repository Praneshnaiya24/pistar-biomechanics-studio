/**
 * Clinical PDF Report Generator (jsPDF)
 * --------------------------------------------------------------------------
 * Produces a clean, print-ready medical biomechanics screening report suitable
 * for EMR attachment, featuring:
 *  - Patient & Clinician metadata block
 *  - Executive screening KPIs & IWGDF ulcer risk alert banner
 *  - High-resolution calibrated 2D bilateral plantar heatmap + optional 3D twin snapshot
 *  - Regional Left vs. Right Peak Pressure grouped bar chart with 75 kPa threshold line
 *  - Anatomical risk highlights table & clinician assessment sign-off
 */

import { jsPDF } from 'jspdf';
import {
  PatientMetadata,
  PiStarDataset,
  ULCER_HIGH_RISK_KPA,
} from '../data/biomechanics';
import { renderPlantarHeatmapCanvas } from '../data/heatmapRenderer';
import {
  HeatmapPaletteId,
  PRESSURE_SCALE_CONFIG,
  PressureScaleMode,
} from '../theme/colorOptions';

export interface PdfExportOptions {
  dataset: PiStarDataset;
  patient: PatientMetadata;
  paletteId?: HeatmapPaletteId;
  scaleMode?: PressureScaleMode;
  snapshot3dDataUrl?: string | null;
  plantar3dDataUrl?: string | null;
  activeFrameIndex?: number | null;
  baselineDataset?: PiStarDataset | null;
}

const REGION_ROWS: Array<{
  key: keyof PiStarDataset['metrics']['left']['regionsKpa'];
  label: string;
}> = [
  { key: 'heel', label: 'Calcaneus (Heel)' },
  { key: 'lateralMidfoot', label: 'Lateral Midfoot' },
  { key: 'medialMidfoot', label: 'Medial Arch' },
  { key: 'mt1', label: '1st Metatarsal' },
  { key: 'mt23', label: '2nd–3rd Metatarsal' },
  { key: 'mt45', label: '4th–5th Metatarsal' },
  { key: 'hallux', label: 'Hallux (Great Toe)' },
  { key: 'lesserToes', label: 'Lesser Toes' },
];

export function exportClinicalPdfReport({
  dataset,
  patient,
  paletteId = 'clinical',
  scaleMode = 'static',
  snapshot3dDataUrl,
  plantar3dDataUrl,
  activeFrameIndex = null,
  baselineDataset,
}: PdfExportOptions): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 11;

  const { metrics } = dataset;
  const scaleMaxKpa = PRESSURE_SCALE_CONFIG[scaleMode].maxKpa;
  const isDynamicScan = dataset.scanType === 'dynamic' || scaleMode === 'dynamic';
  const activeFrame =
    activeFrameIndex !== null && dataset.frames[activeFrameIndex]
      ? dataset.frames[activeFrameIndex]
      : null;
  const isHighRisk = metrics.hotspot.peakPressureKpa >= ULCER_HIGH_RISK_KPA;
  const isElevated = !isHighRisk && metrics.hotspot.peakPressureKpa >= 55;

  // 1. Clean Medical Report Header
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentW, 20, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('PiStar Biomechanics Studio — Plantar Pressure & Ulcer Screening Report', margin + 5, y + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${patient.clinicName || 'Clinical Biomechanics Unit'}  |  32x32 Velostat Crossbar Mat (7.0 mm pitch, 20 Hz)`,
    margin + 5,
    y + 15
  );

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`Scan: ${dataset.capturedAt}`, pageW - margin - 5, y + 8, { align: 'right' });
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.text(`MRN: ${patient.patientId || 'N/A'}`, pageW - margin - 5, y + 15, { align: 'right' });

  y += 24;

  // 2. Patient & Clinical Metadata Grid
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentW, 24, 1.5, 1.5, 'FD');

  const metaCols = [
    { label: 'Patient Name', value: patient.patientName || 'Unspecified' },
    { label: 'Date of Birth', value: patient.dateOfBirth || 'Unspecified' },
    { label: 'Referring Clinician', value: patient.clinicianName || 'Unspecified' },
    { label: 'Screening Protocol', value: patient.footwearCondition || 'Barefoot 5s Static' },
  ];

  const colW = contentW / 2;
  metaCols.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const xPos = margin + 4 + col * colW;
    const yPos = y + 6 + row * 10.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label.toUpperCase(), xPos, yPos);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(item.value.slice(0, 48), xPos, yPos + 4.3);
  });

  y += 28;

  // 3. Risk Alert Summary Banner
  if (isHighRisk) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(239, 68, 68);
  } else if (isElevated) {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(245, 158, 11);
  } else {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(16, 185, 129);
  }
  doc.roundedRect(margin, y, contentW, 13, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(isHighRisk ? 185 : isElevated ? 180 : 6, isHighRisk ? 28 : isElevated ? 83 : 95, isHighRisk ? 28 : isElevated ? 9 : 70);
  const riskHeading = isHighRisk
    ? `HIGH DIABETIC ULCER RISK (>75 kPa): ${metrics.hotspot.landmark}`
    : isElevated
      ? `ELEVATED PLANTAR LOAD (55–75 kPa): ${metrics.hotspot.landmark}`
      : `NOMINAL PLANTAR LOADING (<55 kPa): No focal ulcer threshold exceedance`;
  doc.text(riskHeading, margin + 4, y + 5.5);

  const flagSummary =
    metrics.ulcerRiskFlags.length > 0
      ? metrics.ulcerRiskFlags
          .map(
            (f) =>
              `${f.landmark} (${f.peakPressureKpa.toFixed(1)} kPa, ${f.severity.toUpperCase()})`
          )
          .join('  |  ')
      : 'No regions above 55 kPa clinical warning threshold';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `Flags: ${flagSummary.slice(0, 108)}`,
    margin + 4,
    y + 10.5
  );

  y += 16.5;

  // 4. Four Executive Screening KPIs (with CoP Migration Path Length & Active Frame Context)
  const kpis = [
    {
      title: 'Left Foot Peak',
      value: `${metrics.left.peakPressureKpa.toFixed(1)} kPa`,
      sub: `${metrics.left.archType.split(' (')[0]} · AI ${metrics.left.archIndex.toFixed(2)}`,
    },
    {
      title: 'Right Foot Peak',
      value: `${metrics.right.peakPressureKpa.toFixed(1)} kPa`,
      sub: `${metrics.right.archType.split(' (')[0]} · AI ${metrics.right.archIndex.toFixed(2)}`,
    },
    {
      title: 'Peak Shear Stress',
      value: `${metrics.peakShearNcm2.toFixed(2)} N/cm^2`,
      sub: `Asymmetry ${metrics.asymmetryPercent.toFixed(1)}%`,
    },
    {
      title: 'CoP Migration Path',
      value: `${dataset.copPathLengthMm.left.toFixed(0)} / ${dataset.copPathLengthMm.right.toFixed(0)} mm`,
      sub: activeFrame
        ? `Snapshot: F${activeFrame.index + 1} (${activeFrame.phaseLabel})`
        : `L / R · ${dataset.frames.length}f @ 20 Hz`,
    },
  ];

  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 3) / 4;
  kpis.forEach((k, i) => {
    const kx = margin + i * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(kx, y, kpiW, 18, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(k.title.toUpperCase(), kx + 3, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(k.value, kx + 3, y + 11.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(k.sub, kx + 3, y + 15.8);
  });

  y += 20;

  // 4B. Additive PistarTech v3.1.1 Static/Dynamic Summary Strip (Foot Length, Front/Back %, Avg Pressure, Step Duration)
  const stripH = 12;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, stripH, 1.2, 1.2, 'FD');

  const summaryCols = isDynamicScan
    ? [
        {
          label: 'FOOT LENGTH (CM)',
          val: `L ${metrics.left.footLengthCm.toFixed(1)} / R ${metrics.right.footLengthCm.toFixed(1)} cm`,
        },
        {
          label: 'FRONT / BACK % (L | R)',
          val: `${metrics.left.frontPercent.toFixed(1)}/${metrics.left.backPercent.toFixed(1)}% | ${metrics.right.frontPercent.toFixed(1)}/${metrics.right.backPercent.toFixed(1)}%`,
        },
        {
          label: 'AVG PRESSURE (KPA)',
          val: `L ${metrics.left.avgPressureKpa.toFixed(1)} / R ${metrics.right.avgPressureKpa.toFixed(1)} kPa`,
        },
        {
          label: 'STEP DURATION (SEC)',
          val: `${(dataset.stepDurationSec ?? dataset.frames[dataset.frames.length - 1]?.timeSec ?? 0).toFixed(2)} s (${dataset.frames.length}f)`,
        },
      ]
    : [
        {
          label: 'FOOT LENGTH (CM)',
          val: `Left ${metrics.left.footLengthCm.toFixed(1)} cm  |  Right ${metrics.right.footLengthCm.toFixed(1)} cm`,
        },
        {
          label: 'FRONT % / BACK % DISTRIBUTION',
          val: `L ${metrics.left.frontPercent.toFixed(1)}%/${metrics.left.backPercent.toFixed(1)}%  |  R ${metrics.right.frontPercent.toFixed(1)}%/${metrics.right.backPercent.toFixed(1)}%`,
        },
        {
          label: 'AVERAGE PRESSURE (KPA)',
          val: `L ${metrics.left.avgPressureKpa.toFixed(1)} kPa  |  R ${metrics.right.avgPressureKpa.toFixed(1)} kPa`,
        },
      ];

  const sumColW = contentW / summaryCols.length;
  summaryCols.forEach((col, i) => {
    const sx = margin + i * sumColW + 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, sx, y + 4.3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text(col.val, sx, y + 9.4);
  });

  y += stripH + 3.5;

  // 5. Visual Figures Row: Live 3D Viewport Snapshot + 3D Plantar Sole Snapshot + 2D CoP Map
  const heatmapCanvas = document.createElement('canvas');
  heatmapCanvas.width = 520;
  heatmapCanvas.height = 560;
  renderPlantarHeatmapCanvas(heatmapCanvas, dataset, {
    lightBackground: true,
    paletteId,
    maxKpa: scaleMaxKpa,
    showGrid: true,
    showCop: true,
    showCopPath: true,
    showHotspot: true,
    showLabels: true,
  });
  const heatmapDataUrl = heatmapCanvas.toDataURL('image/png');

  const figH = 56;
  const figGap = 3;

  if (snapshot3dDataUrl && plantar3dDataUrl) {
    const col3W = (contentW - figGap * 2) / 3;
    const panels = [
      {
        title: activeFrame
          ? `3D Viewport (F${activeFrame.index + 1} · ${activeFrame.timeSec.toFixed(2)}s)`
          : '3D Viewport Snapshot (Current)',
        img: snapshot3dDataUrl,
        padX: 2,
      },
      {
        title: '3D Plantar Sole Heatmap',
        img: plantar3dDataUrl,
        padX: 2,
      },
      {
        title: '2D Pressure & CoP Trajectory',
        img: heatmapDataUrl,
        padX: 4,
      },
    ];

    panels.forEach((panel, idx) => {
      const px = margin + idx * (col3W + figGap);
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(px, y, col3W, figH, 1.2, 1.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(30, 41, 59);
      doc.text(panel.title, px + 2.5, y + 4.8);
      doc.addImage(
        panel.img,
        'PNG',
        px + panel.padX,
        y + 6.8,
        col3W - panel.padX * 2,
        figH - 9.0
      );
    });
  } else {
    const halfW = (contentW - figGap) / 2;
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, halfW, figH, 1.2, 1.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text('Bilateral Plantar Map & CoP Migration (128x128)', margin + 3, y + 5.2);
    doc.addImage(heatmapDataUrl, 'PNG', margin + 12, y + 7.2, halfW - 24, figH - 9.5);

    const rightX = margin + halfW + figGap;
    doc.roundedRect(rightX, y, halfW, figH, 1.2, 1.2, 'FD');
    if (snapshot3dDataUrl) {
      doc.text('3D Anatomical Foot Twin Snapshot', rightX + 3, y + 5.2);
      doc.addImage(snapshot3dDataUrl, 'PNG', rightX + 3, y + 7.2, halfW - 6, figH - 9.5);
    } else {
      doc.text('Center of Pressure & Bilateral Summary', rightX + 3, y + 5.2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(51, 65, 85);
      doc.text(`Left CoP: (${metrics.left.copMm.x} mm, ${metrics.left.copMm.z} mm)`, rightX + 4, y + 16);
      doc.text(`Right CoP: (${metrics.right.copMm.x} mm, ${metrics.right.copMm.z} mm)`, rightX + 4, y + 23);
      doc.text(`Dominant Hotspot: ${metrics.hotspot.landmark}`, rightX + 4, y + 32);
      doc.text(`Hotspot Coords: (${metrics.hotspot.xMm} mm, ${metrics.hotspot.zMm} mm)`, rightX + 4, y + 39);
    }
  }

  y += figH + 4.5;

  // 6. Regional Peak Pressure Grouped Bar Chart (Left vs Right + 75 kPa Ulcer Threshold)
  const chartH = 44;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, chartH, 1.2, 1.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text('Regional Peak Plantar Pressure Profile — Left vs. Right (kPa)', margin + 4, y + 5.5);

  // Legend
  doc.setFillColor(14, 165, 233);
  doc.rect(pageW - margin - 52, y + 3, 3.2, 3.2, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text('Left Foot', pageW - margin - 47.5, y + 5.6);

  doc.setFillColor(239, 68, 68);
  doc.rect(pageW - margin - 28, y + 3, 3.2, 3.2, 'F');
  doc.text('Right Foot', pageW - margin - 23.5, y + 5.6);

  const plotX = margin + 12;
  const plotY = y + 9.5;
  const plotW = contentW - 18;
  const plotH = 24;
  const peakRegionVal = Math.max(
    80,
    ...REGION_ROWS.flatMap((r) => [
      metrics.left.regionsKpa[r.key],
      metrics.right.regionsKpa[r.key],
    ])
  );
  const maxScale = peakRegionVal > 260 ? 950 : peakRegionVal > 105 ? 250 : 100;
  const scaleTicks =
    maxScale === 950
      ? [0, 250, 500, 750, 950]
      : maxScale === 250
        ? [0, 75, 125, 200, 250]
        : [0, 25, 50, 75, 100];

  // Horizontal gridlines & 75 kPa risk threshold
  scaleTicks.forEach((val) => {
    const gy = plotY + plotH - (val / maxScale) * plotH;
    if (val === 75) {
      doc.setDrawColor(239, 68, 68);
      doc.setLineDashPattern([1.5, 1.5], 0);
    } else {
      doc.setDrawColor(226, 232, 240);
      doc.setLineDashPattern([], 0);
    }
    doc.line(plotX, gy, plotX + plotW, gy);
    doc.setFontSize(6.5);
    doc.setTextColor(val === 75 ? 220 : 100, val === 75 ? 38 : 116, val === 75 ? 38 : 139);
    doc.text(`${val}`, plotX - 2, gy + 1.8, { align: 'right' });
  });
  if (maxScale === 950) {
    const gy75 = plotY + plotH - (75 / maxScale) * plotH;
    doc.setDrawColor(239, 68, 68);
    doc.setLineDashPattern([1.5, 1.5], 0);
    doc.line(plotX, gy75, plotX + plotW, gy75);
  }
  doc.setLineDashPattern([], 0);

  const groupW = plotW / REGION_ROWS.length;
  REGION_ROWS.forEach((reg, idx) => {
    const lVal = metrics.left.regionsKpa[reg.key];
    const rVal = metrics.right.regionsKpa[reg.key];
    const gx = plotX + idx * groupW;
    const barW = Math.min(5.2, groupW * 0.3);

    const lh = (Math.min(maxScale, lVal) / maxScale) * plotH;
    const rh = (Math.min(maxScale, rVal) / maxScale) * plotH;

    doc.setFillColor(14, 165, 233);
    doc.rect(gx + groupW * 0.16, plotY + plotH - lh, barW, lh, 'F');

    doc.setFillColor(rVal >= 75 ? 220 : 245, rVal >= 75 ? 38 : 158, rVal >= 75 ? 38 : 11);
    doc.rect(gx + groupW * 0.16 + barW + 1.2, plotY + plotH - rh, barW, rh, 'F');

    doc.setFontSize(6.3);
    doc.setTextColor(51, 65, 85);
    const shortName = reg.label.replace('Metatarsal', 'MT').replace('Calcaneus (Heel)', 'Heel');
    doc.text(shortName, gx + groupW * 0.5, plotY + plotH + 4.5, { align: 'center' });
  });

  y += chartH + 5;

  // 7. Anatomical Risk Highlights Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Anatomical Zone Risk Summary', margin, y + 3);
  y += 5.5;

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentW, 6.5, 'FD');
  doc.setFontSize(7.2);
  doc.setTextColor(51, 65, 85);
  doc.text('Anatomical Region', margin + 3, y + 4.4);
  doc.text('Left (kPa)', margin + 68, y + 4.4, { align: 'right' });
  doc.text('Right (kPa)', margin + 96, y + 4.4, { align: 'right' });
  doc.text('Delta (R-L)', margin + 124, y + 4.4, { align: 'right' });
  doc.text('Screening Status', margin + 132, y + 4.4);
  y += 6.5;

  const highlightRegions = REGION_ROWS.slice(0, 7);
  highlightRegions.forEach((reg, idx) => {
    const lVal = metrics.left.regionsKpa[reg.key];
    const rVal = metrics.right.regionsKpa[reg.key];
    const maxV = Math.max(lVal, rVal);
    const delta = rVal - lVal;
    const status =
      maxV >= ULCER_HIGH_RISK_KPA ? 'HIGH RISK (>75)' : maxV >= 55 ? 'Elevated' : 'Nominal';

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, 5.6, 'F');
    }
    doc.setFont('helvetica', maxV >= ULCER_HIGH_RISK_KPA ? 'bold' : 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(reg.label, margin + 3, y + 4);
    doc.text(lVal.toFixed(1), margin + 68, y + 4, { align: 'right' });
    doc.text(rVal.toFixed(1), margin + 96, y + 4, { align: 'right' });
    doc.text(`${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`, margin + 124, y + 4, {
      align: 'right',
    });

    doc.setTextColor(
      maxV >= ULCER_HIGH_RISK_KPA ? 185 : maxV >= 55 ? 180 : 15,
      maxV >= ULCER_HIGH_RISK_KPA ? 28 : maxV >= 55 ? 83 : 118,
      maxV >= ULCER_HIGH_RISK_KPA ? 28 : maxV >= 55 ? 9 : 110
    );
    doc.text(status, margin + 132, y + 4);
    y += 5.6;
  });

  y += 4;

  // Optional longitudinal note if baseline selected
  if (baselineDataset && baselineDataset.id !== dataset.id) {
    const dRight = metrics.right.peakPressureKpa - baselineDataset.metrics.right.peakPressureKpa;
    const dLeft = metrics.left.peakPressureKpa - baselineDataset.metrics.left.peakPressureKpa;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `Longitudinal Comparison vs. ${baselineDataset.capturedAt} (${baselineDataset.scanLabel}): Left ${dLeft >= 0 ? '+' : ''}${dLeft.toFixed(1)} kPa  |  Right ${dRight >= 0 ? '+' : ''}${dRight.toFixed(1)} kPa`,
      margin,
      y + 2
    );
    y += 6;
  }

  // 8. Clinical Notes & Sign-Off Block
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentW, 25, 1.2, 1.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  doc.text('Clinical Impression & Offloading Recommendations', margin + 3.5, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const wrappedNotes = doc.splitTextToSize(
    patient.clinicalNotes || 'No clinical notes entered.',
    contentW - 7
  );
  doc.text(wrappedNotes.slice(0, 4), margin + 3.5, y + 10.2);

  y += 29;

  // Clinician Signature Line & Footer
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, y + 6, margin + 68, y + 6);
  doc.line(pageW - margin - 45, y + 6, pageW - margin, y + 6);

  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(`Clinician Signature: ${patient.clinicianName || ''}`, margin, y + 10);
  doc.text('Date / EMR Verification', pageW - margin - 45, y + 10);

  const safeId = (patient.patientId || 'patient').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`PiStar_Clinical_Report_${safeId}_${dataset.capturedAt}.pdf`);
}
