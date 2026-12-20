/**
 * Clinical PDF Report Composer & Print-Ready EMR Sheet Preview
 * --------------------------------------------------------------------------
 * Allows clinicians to enter patient metadata, preview a clean medical-grade
 * summary document (with calibrated bilateral heatmap, optional 3D twin
 * snapshot, regional peak pressure chart, and anatomical risk highlights),
 * and export directly to a downloadable `.pdf` file or native EMR print.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Printer,
} from 'lucide-react';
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
import { exportClinicalPdfReport } from '../utils/pdfExport';

interface ClinicalPdfReportProps {
  dataset: PiStarDataset;
  baselineDataset: PiStarDataset | null;
  activeFrameIndex: number | null;
  paletteId: HeatmapPaletteId;
  scaleMode: PressureScaleMode;
  patient: PatientMetadata;
  onPatientChange: (next: PatientMetadata) => void;
  onCapture3DSnapshots: () => { currentView: string; plantarView: string } | null;
}

const REGION_CHART_ITEMS: Array<{
  key: keyof PiStarDataset['metrics']['left']['regionsKpa'];
  label: string;
  short: string;
}> = [
  { key: 'heel', label: 'Calcaneus (Heel)', short: 'Heel' },
  { key: 'lateralMidfoot', label: 'Lateral Midfoot', short: 'Lat Mid' },
  { key: 'medialMidfoot', label: 'Medial Arch', short: 'Med Arch' },
  { key: 'mt1', label: '1st Metatarsal Head', short: '1st MT' },
  { key: 'mt23', label: '2nd–3rd Metatarsals', short: '2-3 MT' },
  { key: 'mt45', label: '4th–5th Metatarsals', short: '4-5 MT' },
  { key: 'hallux', label: 'Hallux (Great Toe)', short: 'Hallux' },
  { key: 'lesserToes', label: 'Lesser Toes', short: 'Toes' },
];

export const ClinicalPdfReport: React.FC<ClinicalPdfReportProps> = ({
  dataset,
  baselineDataset,
  activeFrameIndex,
  paletteId,
  scaleMode,
  patient,
  onPatientChange,
  onCapture3DSnapshots,
}) => {
  const heatmapPreviewRef = useRef<HTMLCanvasElement>(null);
  const [include3dSnapshot, setInclude3dSnapshot] = useState(true);
  const [snapshots, setSnapshots] = useState<{ currentView: string; plantarView: string } | null>(
    null
  );
  const [exportSuccess, setExportSuccess] = useState(false);

  const scaleMaxKpa = PRESSURE_SCALE_CONFIG[scaleMode].maxKpa;
  const isDynamicScan = dataset.scanType === 'dynamic' || scaleMode === 'dynamic';

  useEffect(() => {
    if (include3dSnapshot) {
      const snaps = onCapture3DSnapshots();
      if (snaps) setSnapshots(snaps);
    }
  }, [dataset.id, activeFrameIndex, paletteId, scaleMode, include3dSnapshot, onCapture3DSnapshots]);

  useEffect(() => {
    if (heatmapPreviewRef.current) {
      renderPlantarHeatmapCanvas(heatmapPreviewRef.current, dataset, {
        lightBackground: true,
        paletteId,
        maxKpa: scaleMaxKpa,
        showGrid: true,
        showCop: true,
        showCopPath: true,
        showHotspot: true,
        showLabels: true,
      });
    }
  }, [dataset, paletteId, scaleMaxKpa]);

  const handleDownloadPdf = () => {
    const snaps = include3dSnapshot ? snapshots || onCapture3DSnapshots() : null;
    exportClinicalPdfReport({
      dataset,
      patient,
      paletteId,
      scaleMode,
      snapshot3dDataUrl: snaps?.currentView ?? null,
      plantar3dDataUrl: snaps?.plantarView ?? null,
      activeFrameIndex,
      baselineDataset,
    });
    setExportSuccess(true);
    window.setTimeout(() => setExportSuccess(false), 2600);
  };

  const handleField = (field: keyof PatientMetadata, value: string) => {
    onPatientChange({ ...patient, [field]: value });
  };

  const { metrics } = dataset;
  const isHighRisk = metrics.hotspot.peakPressureKpa >= ULCER_HIGH_RISK_KPA;
  const isElevated = !isHighRisk && metrics.hotspot.peakPressureKpa >= 55;

  return (
    <div className="flex-1 h-full overflow-y-auto clinical-scroll bg-[var(--bg-main)] px-6 py-6 transition-colors duration-200">
      <div className="max-w-[1180px] mx-auto grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Metadata Input Column */}
        <div className="no-print xl:col-span-4 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] p-5 space-y-4">
          <div className="pb-3 border-b border-[var(--border-subtle)]">
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              Clinical PDF Report Composer
            </h2>
            <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
              Complete patient metadata for print or EMR attachment.
            </p>
          </div>

          <div className="space-y-3">
            <FormInput
              id="meta-name"
              label="Patient Full Name"
              value={patient.patientName}
              onChange={(v) => handleField('patientName', v)}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <FormInput
                id="meta-id"
                label="MRN / Patient ID"
                value={patient.patientId}
                onChange={(v) => handleField('patientId', v)}
              />
              <FormInput
                id="meta-dob"
                label="Date of Birth"
                type="date"
                value={patient.dateOfBirth}
                onChange={(v) => handleField('dateOfBirth', v)}
              />
            </div>
            <FormInput
              id="meta-clinician"
              label="Referring Clinician"
              value={patient.clinicianName}
              onChange={(v) => handleField('clinicianName', v)}
            />
            <FormInput
              id="meta-clinic"
              label="Clinic / Department"
              value={patient.clinicName}
              onChange={(v) => handleField('clinicName', v)}
            />
            <div>
              <label
                htmlFor="meta-iwgdf"
                className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
              >
                Diabetic Foot Risk Grade (IWGDF)
              </label>
              <select
                id="meta-iwgdf"
                value={patient.neuropathyGrade}
                onChange={(e) => handleField('neuropathyGrade', e.target.value)}
                className="w-full px-2.5 py-2 text-[12px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
              >
                <option value="IWGDF Risk 0 — Very Low Risk (No LOPS / PAD)">
                  IWGDF Risk 0 — Very Low Risk
                </option>
                <option value="IWGDF Risk 1 — Low Risk (LOPS or PAD)">
                  IWGDF Risk 1 — Low Risk (LOPS/PAD)
                </option>
                <option value="IWGDF Risk 2 — Loss of Protective Sensation + Deformity">
                  IWGDF Risk 2 — LOPS + Deformity
                </option>
                <option value="IWGDF Risk 3 — High Risk (History of Foot Ulcer)">
                  IWGDF Risk 3 — Prior Ulcer History
                </option>
              </select>
            </div>
            <FormInput
              id="meta-protocol"
              label="Screening Protocol / Footwear"
              value={patient.footwearCondition}
              onChange={(v) => handleField('footwearCondition', v)}
            />
            <div>
              <label
                htmlFor="meta-notes"
                className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
              >
                Clinical Impression & Offloading Plan
              </label>
              <textarea
                id="meta-notes"
                rows={4}
                value={patient.clinicalNotes}
                onChange={(e) => handleField('clinicalNotes', e.target.value)}
                className="w-full px-2.5 py-2 text-[12px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)] resize-none leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={include3dSnapshot}
                  onChange={(e) => setInclude3dSnapshot(e.target.checked)}
                  className="accent-cyan-500 rounded"
                />
                <span>Include 3D Viewport Snapshots</span>
              </label>
              {include3dSnapshot && (
                <button
                  type="button"
                  onClick={() => {
                    const snaps = onCapture3DSnapshots();
                    if (snaps) setSnapshots(snaps);
                  }}
                  className="text-[11px] text-[var(--accent-text)] hover:opacity-80 flex items-center gap-1 cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="w-full py-2.5 px-4 text-[13px] font-semibold text-white bg-[var(--accent)] hover:opacity-90 rounded-md transition-opacity flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download Clinical PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2 px-4 text-[12px] font-medium text-[var(--text-primary)] bg-[var(--bg-input)] hover:opacity-90 border border-[var(--border-strong)] rounded-md transition-opacity flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save via Browser</span>
            </button>
            {exportSuccess && (
              <div className="text-[11px] text-emerald-500 text-center pt-1 font-medium">
                PDF downloaded and formatted for EMR attachment.
              </div>
            )}
          </div>
        </div>

        {/* Right Live Printable Medical Summary Sheet */}
        <div className="xl:col-span-8">
          <div className="print-only-sheet bg-white text-slate-900 rounded-lg border border-slate-300 shadow-xl overflow-hidden">
            {/* Medical Sheet Header */}
            <div className="bg-slate-900 text-white px-7 py-5 flex items-start justify-between gap-4">
              <div>
                <div className="text-[17px] font-bold tracking-tight">
                  PiStar Biomechanics Studio — Clinical Plantar Screening Report
                </div>
                <div className="text-[11.5px] text-slate-300 mt-1">
                  {patient.clinicName} · 32×32 Velostat Crossbar Mat (7.0 mm pitch · 20 Hz)
                </div>
              </div>
              <div className="text-right font-mono-tabular text-[11.5px] shrink-0">
                <div className="text-cyan-300 font-semibold">Scan Date: {dataset.capturedAt}</div>
                <div className="text-slate-300 mt-0.5">MRN: {patient.patientId}</div>
              </div>
            </div>

            <div className="p-7 space-y-5">
              {/* Patient Demographics Bar */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-3.5 rounded-md bg-slate-50 border border-slate-200 text-[12px]">
                <div>
                  <div className="text-[10px] font-semibold text-slate-500">Patient Name</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{patient.patientName}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500">Date of Birth</div>
                  <div className="font-mono-tabular text-slate-800 mt-0.5">
                    {patient.dateOfBirth}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500">Clinician</div>
                  <div className="text-slate-800 mt-0.5">{patient.clinicianName}</div>
                </div>
                <div>
                  <div className="text-[10px] font-semibold text-slate-500">Protocol</div>
                  <div className="text-slate-800 mt-0.5 truncate">{patient.footwearCondition}</div>
                </div>
              </div>

              {/* Risk Highlight Banner */}
              <div
                className={`p-3.5 rounded-md border flex items-start justify-between gap-3 ${
                  isHighRisk
                    ? 'bg-rose-50 border-rose-300 text-rose-900'
                    : isElevated
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {isHighRisk || isElevated ? (
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isHighRisk ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
                  )}
                  <div>
                    <div className="text-[13px] font-bold">
                      {isHighRisk
                        ? `High Diabetic Ulcer Risk (>75 kPa): ${metrics.hotspot.landmark}`
                        : isElevated
                          ? `Elevated Plantar Load (55–75 kPa): ${metrics.hotspot.landmark}`
                          : 'Nominal Plantar Pressure Distribution (<55 kPa)'}
                    </div>
                    <div className="text-[11.5px] opacity-90 mt-0.5">
                      {patient.neuropathyGrade} · Peak {metrics.hotspot.peakPressureKpa.toFixed(1)}{' '}
                      kPa · Estimated Shear {metrics.hotspot.peakShearNcm2.toFixed(2)} N/cm²
                    </div>
                  </div>
                </div>
              </div>

              {/* 4 KPI Summary Cells */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <PaperKpi
                  label="Left Peak Pressure"
                  value={`${metrics.left.peakPressureKpa.toFixed(1)} kPa`}
                  sub={metrics.left.archType.split(' (')[0]}
                />
                <PaperKpi
                  label="Right Peak Pressure"
                  value={`${metrics.right.peakPressureKpa.toFixed(1)} kPa`}
                  sub={metrics.right.archType.split(' (')[0]}
                  alert={metrics.right.peakPressureKpa >= ULCER_HIGH_RISK_KPA}
                />
                <PaperKpi
                  label="Peak Est. Shear"
                  value={`${metrics.peakShearNcm2.toFixed(2)} N/cm²`}
                  sub={`Asymmetry ${metrics.asymmetryPercent.toFixed(1)}%`}
                />
                <PaperKpi
                  label="Arch Index (L / R)"
                  value={`${metrics.left.archIndex.toFixed(3)} / ${metrics.right.archIndex.toFixed(3)}`}
                  sub="Cavanagh & Rodgers"
                />
              </div>

              {/* Additive PistarTech v3.1.1 Static/Dynamic Podiatric Summary Table */}
              <div className="rounded-md border border-slate-200 bg-slate-50/80 overflow-hidden">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-600">
                      <th className="py-1.5 px-3 font-semibold">Foot Length (cm)</th>
                      <th className="py-1.5 px-3 font-semibold">Front % / Back % Distribution</th>
                      <th className="py-1.5 px-3 font-semibold">Avg Pressure (kPa)</th>
                      {isDynamicScan && (
                        <th className="py-1.5 px-3 font-semibold">Step Duration (sec)</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="font-mono-tabular text-slate-800">
                    <tr>
                      <td className="py-2 px-3">
                        L {metrics.left.footLengthCm.toFixed(1)} cm · R{' '}
                        {metrics.right.footLengthCm.toFixed(1)} cm
                      </td>
                      <td className="py-2 px-3">
                        L {metrics.left.frontPercent.toFixed(1)}% /{' '}
                        {metrics.left.backPercent.toFixed(1)}% · R{' '}
                        {metrics.right.frontPercent.toFixed(1)}% /{' '}
                        {metrics.right.backPercent.toFixed(1)}%
                      </td>
                      <td className="py-2 px-3">
                        L {metrics.left.avgPressureKpa.toFixed(1)} · R{' '}
                        {metrics.right.avgPressureKpa.toFixed(1)} kPa
                      </td>
                      {isDynamicScan && (
                        <td className="py-2 px-3 font-semibold text-slate-900">
                          {(
                            dataset.stepDurationSec ??
                            dataset.frames[dataset.frames.length - 1]?.timeSec ??
                            0
                          ).toFixed(2)}{' '}
                          s ({dataset.frames.length} active)
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Figures: 3D Viewport Snapshots + Calibrated 2D CoP Migration Heatmap */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50 flex flex-col">
                  <div className="text-[10.5px] font-semibold text-slate-700 mb-1.5">
                    3D Viewport Snapshot (Current)
                  </div>
                  {include3dSnapshot && snapshots?.currentView ? (
                    <div className="aspect-[4/3] rounded overflow-hidden border border-slate-200 bg-slate-950">
                      <img
                        src={snapshots.currentView}
                        alt="3D Anatomical Foot Twin Snapshot"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] rounded border border-slate-200 bg-white flex items-center justify-center text-[11px] text-slate-400">
                      3D Snapshot Disabled
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50 flex flex-col">
                  <div className="text-[10.5px] font-semibold text-slate-700 mb-1.5">
                    3D Plantar Sole Heatmap
                  </div>
                  {include3dSnapshot && snapshots?.plantarView ? (
                    <div className="aspect-[4/3] rounded overflow-hidden border border-slate-200 bg-slate-950">
                      <img
                        src={snapshots.plantarView}
                        alt="3D Plantar Sole Heatmap Snapshot"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="aspect-[4/3] rounded border border-slate-200 bg-white flex flex-col justify-center px-3 space-y-1.5 text-[11px] text-slate-600">
                      <div className="flex justify-between">
                        <span>Left CoP Path:</span>
                        <span className="font-mono-tabular font-semibold">
                          {dataset.copPathLengthMm.left.toFixed(1)} mm
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Right CoP Path:</span>
                        <span className="font-mono-tabular font-semibold">
                          {dataset.copPathLengthMm.right.toFixed(1)} mm
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-md border border-slate-200 bg-slate-50">
                  <div className="text-[10.5px] font-semibold text-slate-700 mb-1.5">
                    2D Pressure & CoP Trajectory
                  </div>
                  <div className="aspect-[13/14] max-h-[195px] mx-auto bg-white border border-slate-200 rounded overflow-hidden">
                    <canvas
                      ref={heatmapPreviewRef}
                      width={390}
                      height={420}
                      className="w-full h-full object-contain block"
                    />
                  </div>
                </div>
              </div>

              {/* Regional Peak Pressure Chart (SVG) */}
              <div className="p-4 rounded-md border border-slate-200 bg-white">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[12px] font-semibold text-slate-800">
                    Regional Peak Pressure Distribution — Left vs. Right (kPa)
                  </div>
                  <div className="flex items-center gap-3 text-[10.5px] text-slate-600">
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-sky-500 inline-block rounded-[2px]" /> Left
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 bg-rose-500 inline-block rounded-[2px]" /> Right
                    </span>
                    <span className="text-rose-600 font-mono-tabular">--- 75 kPa Risk</span>
                  </div>
                </div>
                <RegionalPressureBarChart dataset={dataset} />
              </div>

              {/* Anatomical Zone Risk Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="bg-slate-100 border-y border-slate-200 text-slate-600">
                      <th className="py-2 px-3 font-semibold">Anatomical Region</th>
                      <th className="py-2 px-3 text-right font-semibold">Left (kPa)</th>
                      <th className="py-2 px-3 text-right font-semibold">Right (kPa)</th>
                      <th className="py-2 px-3 text-right font-semibold">Delta (R − L)</th>
                      <th className="py-2 px-3 font-semibold">Clinical Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono-tabular">
                    {REGION_CHART_ITEMS.map((item) => {
                      const lVal = metrics.left.regionsKpa[item.key];
                      const rVal = metrics.right.regionsKpa[item.key];
                      const maxV = Math.max(lVal, rVal);
                      const diff = rVal - lVal;
                      return (
                        <tr
                          key={item.key}
                          className={maxV >= ULCER_HIGH_RISK_KPA ? 'bg-rose-50/70' : ''}
                        >
                          <td className="py-1.5 px-3 font-sans font-medium text-slate-800">
                            {item.label}
                          </td>
                          <td className="py-1.5 px-3 text-right text-slate-700">
                            {lVal.toFixed(1)}
                          </td>
                          <td
                            className={`py-1.5 px-3 text-right ${
                              rVal >= ULCER_HIGH_RISK_KPA
                                ? 'font-bold text-rose-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {rVal.toFixed(1)}
                          </td>
                          <td className="py-1.5 px-3 text-right text-slate-600">
                            {diff >= 0 ? '+' : ''}
                            {diff.toFixed(1)}
                          </td>
                          <td className="py-1.5 px-3 font-sans font-semibold">
                            {maxV >= ULCER_HIGH_RISK_KPA ? (
                              <span className="text-rose-700">High Ulcer Risk (&gt;75 kPa)</span>
                            ) : maxV >= 55 ? (
                              <span className="text-amber-700">Elevated Load</span>
                            ) : (
                              <span className="text-emerald-700 font-normal">Nominal</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Clinical Notes & Sign-Off */}
              <div className="p-4 rounded-md bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-700 mb-1">
                  Clinical Impression & Offloading Recommendations
                </div>
                <p className="text-[12px] text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {patient.clinicalNotes}
                </p>
              </div>

              <div className="pt-4 flex items-end justify-between text-[11px] text-slate-500">
                <div className="w-60 border-t border-slate-300 pt-1.5">
                  Clinician Signature · {patient.clinicianName}
                </div>
                <div className="w-44 border-t border-slate-300 pt-1.5 text-right">
                  Date / EMR Verification
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const FormInput: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}> = ({ id, label, value, onChange, type = 'text' }) => (
  <div>
    <label htmlFor={id} className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
      {label}
    </label>
    <input
      id={id}
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full px-2.5 py-2 text-[12px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-border)]"
    />
  </div>
);

const PaperKpi: React.FC<{
  label: string;
  value: string;
  sub: string;
  alert?: boolean;
}> = ({ label, value, sub, alert = false }) => (
  <div
    className={`p-3 rounded-md border ${
      alert ? 'border-rose-300 bg-rose-50/50' : 'border-slate-200 bg-white'
    }`}
  >
    <div className="text-[10px] font-semibold text-slate-500">{label}</div>
    <div
      className={`text-[15px] font-bold font-mono-tabular mt-0.5 ${
        alert ? 'text-rose-700' : 'text-slate-900'
      }`}
    >
      {value}
    </div>
    <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">{sub}</div>
  </div>
);

const RegionalPressureBarChart: React.FC<{ dataset: PiStarDataset }> = ({ dataset }) => {
  const w = 640;
  const h = 155;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = REGION_CHART_ITEMS.flatMap((it) => [
    dataset.metrics.left.regionsKpa[it.key],
    dataset.metrics.right.regionsKpa[it.key],
  ]);
  const peakReg = Math.max(80, ...allVals);
  const maxVal = peakReg > 260 ? 950 : peakReg > 105 ? 250 : 100;
  const gridTicks =
    maxVal === 950
      ? [0, 250, 500, 750, 950]
      : maxVal === 250
        ? [0, 75, 125, 200, 250]
        : [0, 25, 50, 75, 100];
  const groupW = plotW / REGION_CHART_ITEMS.length;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[155px]">
      {gridTicks.map((v) => {
        const y = padT + plotH - (v / maxVal) * plotH;
        const isRisk = v === 75;
        return (
          <g key={v}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke={isRisk ? '#ef4444' : '#e2e8f0'}
              strokeDasharray={isRisk ? '4 3' : undefined}
              strokeWidth={isRisk ? 1.3 : 1}
            />
            <text
              x={padL - 5}
              y={y + 3.5}
              textAnchor="end"
              fill={isRisk ? '#dc2626' : '#64748b'}
              fontSize="9.5"
              fontFamily="IBM Plex Mono, monospace"
            >
              {v}
            </text>
          </g>
        );
      })}
      {maxVal === 950 && (
        <line
          x1={padL}
          y1={padT + plotH - (75 / maxVal) * plotH}
          x2={w - padR}
          y2={padT + plotH - (75 / maxVal) * plotH}
          stroke="#ef4444"
          strokeDasharray="4 3"
          strokeWidth={1.1}
        />
      )}

      {REGION_CHART_ITEMS.map((item, idx) => {
        const lVal = dataset.metrics.left.regionsKpa[item.key];
        const rVal = dataset.metrics.right.regionsKpa[item.key];
        const gx = padL + idx * groupW;
        const barW = 16;
        const lH = (Math.min(maxVal, lVal) / maxVal) * plotH;
        const rH = (Math.min(maxVal, rVal) / maxVal) * plotH;

        return (
          <g key={item.key}>
            <rect
              x={gx + groupW * 0.5 - barW - 2}
              y={padT + plotH - lH}
              width={barW}
              height={lH}
              rx={2}
              fill="#0ea5e9"
            />
            <rect
              x={gx + groupW * 0.5 + 2}
              y={padT + plotH - rH}
              width={barW}
              height={rH}
              rx={2}
              fill={rVal >= ULCER_HIGH_RISK_KPA ? '#dc2626' : '#f59e0b'}
            />
            <text
              x={gx + groupW * 0.5}
              y={h - 8}
              textAnchor="middle"
              fill="#475569"
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {item.short}
            </text>
          </g>
        );
      })}
    </svg>
  );
};
