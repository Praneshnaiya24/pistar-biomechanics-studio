#!/usr/bin/env python3
"""
PiStar Biomechanics Studio — MATLAB (.mat) Plantar Pressure Preprocessor
=========================================================================
Converts raw 32x32 Velostat crossbar piezoresistive sensor mat scans (.mat)
from Dr. Anis Fatema's acquisition pipeline into a calibrated `data.js`
payload (`window.PISTAR_DATA = {...}`) consumed directly by PiStar Studio.

Features:
  - Supports both standard MATLAB <= v7.2 (`scipy.io.loadmat`) and
    MATLAB v7.3 HDF5 (`h5py`) `.mat` files.
  - Handles single-frame (32x32) and multi-frame time-series (T x 32 x 32 or
    32 x 32 x T) recordings via peak-pressure envelope or explicit frame index.
  - Removes Velostat crossbar baseline floor & subtle row/column ghosting.
  - Bicubic upsampling (32x32 -> 128x128) + Gaussian smoothing for smooth
    anatomical surface projection.
  - Computes spatial pressure gradients (nabla P) to estimate tangential
    friction / sub-surface shear stress vectors (N/cm^2).
  - Computes Left/Right peak pressures (kPa), Center of Pressure (CoP in mm),
    Cavanagh & Rodgers Arch Index (AI), regional anatomical loads, and
    diabetic ulcer risk flags (> 75 kPa high risk, 55-75 kPa elevated).

Dependencies:
  pip install numpy scipy h5py

Usage:
  python process_mat.py patient_scan.mat -o data.js
  python process_mat.py patient_scan.mat --frame peak --scale 1.0 -o public/data.js
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import sys
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from scipy.io import loadmat
from scipy.ndimage import gaussian_filter, zoom

try:
    import h5py
except ImportError:
    h5py = None


# Physical specifications of the PiStar Velostat 32x32 crossbar sensor mat
RAW_DIM = 32
UPSAMPLED_DIM = 128
PIXEL_PITCH_MM = 7.0  # ~7 mm crossbar pitch -> 224 mm x 224 mm active area
MAT_SIZE_MM = RAW_DIM * PIXEL_PITCH_MM
SAMPLING_RATE_HZ = 20.0
ULCER_HIGH_RISK_KPA = 75.0
ULCER_ELEVATED_KPA = 55.0

# Empirical coupling coefficient mapping spatial plantar pressure gradient
# (kPa / mm) to estimated sub-surface tangential shear stress (N / cm^2).
SHEAR_GRADIENT_COEFF = 0.88


def _is_numeric_array(obj: Any) -> bool:
    return isinstance(obj, np.ndarray) and np.issubdtype(obj.dtype, np.number)


def _select_pressure_array(candidates: Dict[str, np.ndarray]) -> Tuple[str, np.ndarray]:
    """Select the most likely 32x32 (or time-series) plantar pressure matrix."""
    scored: List[Tuple[int, str, np.ndarray]] = []
    preferred_keys = ("pressure", "p_mat", "mat", "data", "frames", "sensor", "velostat", "foot")

    for name, arr in candidates.items():
        squeezed = np.squeeze(np.asarray(arr, dtype=np.float64))
        if squeezed.ndim < 2 or squeezed.ndim > 3:
            continue
        shape = squeezed.shape
        score = 0
        if shape == (RAW_DIM, RAW_DIM):
            score += 100
        elif squeezed.ndim == 3 and shape.count(RAW_DIM) >= 2:
            score += 95
        elif squeezed.ndim == 2 and min(shape) >= 16 and max(shape) <= 256:
            score += 40
        else:
            continue

        lower_name = name.lower()
        if any(k in lower_name for k in preferred_keys):
            score += 20
        scored.append((score, name, squeezed))

    if not scored:
        raise ValueError(
            "No compatible 2D/3D pressure matrix (e.g., 32x32 or Tx32x32) found in .mat file."
        )

    scored.sort(key=lambda item: item[0], reverse=True)
    _, best_name, best_arr = scored[0]
    return best_name, best_arr


def load_mat_pressure(filepath: str, key: Optional[str] = None) -> Tuple[str, np.ndarray]:
    """Load pressure matrix from standard MATLAB (.mat) or MATLAB v7.3 (HDF5)."""
    candidates: Dict[str, np.ndarray] = {}

    try:
        mat_data = loadmat(filepath)
        for k, v in mat_data.items():
            if k.startswith("__"):
                continue
            if _is_numeric_array(v):
                candidates[k] = v
            elif isinstance(v, np.ndarray) and v.dtype.names:
                # Unpack MATLAB struct fields if present
                for field in v.dtype.names:
                    field_val = np.squeeze(v[field])
                    if field_val.ndim == 0 and _is_numeric_array(field_val.item()):
                        candidates[f"{k}.{field}"] = field_val.item()
    except NotImplementedError:
        # MATLAB v7.3 HDF5 format
        if h5py is None:
            raise RuntimeError(
                "This .mat file uses MATLAB v7.3 (HDF5). Install h5py: `pip install h5py`."
            )
        with h5py.File(filepath, "r") as f:
            def _visit(name: str, obj: Any) -> None:
                if isinstance(obj, h5py.Dataset) and np.issubdtype(obj.dtype, np.number):
                    # MATLAB HDF5 stores arrays in column-major order; transpose to match MATLAB layout
                    candidates[name] = np.asarray(obj[()]).T

            f.visititems(_visit)

    if key:
        if key not in candidates:
            raise KeyError(f"Key '{key}' not found. Available numeric keys: {list(candidates.keys())}")
        return key, np.squeeze(np.asarray(candidates[key], dtype=np.float64))

    return _select_pressure_array(candidates)


def extract_frame_32x32(raw_arr: np.ndarray, frame_mode: str = "peak") -> np.ndarray:
    """Collapse a 3D time-series into a single 32x32 kPa matrix or resample if needed."""
    arr = np.nan_to_num(raw_arr, nan=0.0, posinf=0.0, neginf=0.0)
    arr = np.maximum(arr, 0.0)

    if arr.ndim == 3:
        # Identify which axis is time (the axis != 32, or axis 0 if 32x32x32)
        if arr.shape[1] == RAW_DIM and arr.shape[2] == RAW_DIM:
            frames = arr
        elif arr.shape[0] == RAW_DIM and arr.shape[1] == RAW_DIM:
            frames = np.moveaxis(arr, 2, 0)
        elif arr.shape[0] == RAW_DIM and arr.shape[2] == RAW_DIM:
            frames = np.moveaxis(arr, 1, 0)
        else:
            frames = arr

        if frame_mode == "peak":
            grid = np.max(frames, axis=0)
        elif frame_mode == "mean":
            grid = np.mean(frames, axis=0)
        else:
            idx = max(0, min(int(frame_mode), frames.shape[0] - 1))
            grid = frames[idx]
    else:
        grid = arr

    if grid.shape != (RAW_DIM, RAW_DIM):
        zy = RAW_DIM / grid.shape[0]
        zx = RAW_DIM / grid.shape[1]
        grid = zoom(grid, (zy, zx), order=3)
        grid = np.maximum(grid, 0.0)

    return grid


def suppress_velostat_baseline(grid_32: np.ndarray, noise_floor_kpa: float = 1.8) -> np.ndarray:
    """Suppress idle Velostat crossbar leakage and low-amplitude ghosting."""
    cleaned = grid_32.copy()
    # Estimate subtle row/column crossbar bleed using 15th percentile floor
    row_bleed = np.percentile(cleaned, 15, axis=1, keepdims=True) * 0.35
    col_bleed = np.percentile(cleaned, 15, axis=0, keepdims=True) * 0.35
    cleaned = np.maximum(cleaned - 0.5 * (row_bleed + col_bleed), 0.0)
    cleaned[cleaned < noise_floor_kpa] = 0.0
    return cleaned


def upsample_and_smooth(grid_32: np.ndarray, sigma: float = 1.15) -> np.ndarray:
    """Upsample 32x32 Velostat matrix to 128x128 using bicubic spline + Gaussian smoothing."""
    factor = UPSAMPLED_DIM / RAW_DIM
    upsampled = zoom(grid_32, zoom=factor, order=3)
    upsampled = np.maximum(upsampled, 0.0)
    smoothed = gaussian_filter(upsampled, sigma=sigma)
    # Preserve clinical peak fidelity after smoothing
    raw_peak = float(np.max(grid_32))
    smooth_peak = float(np.max(smoothed))
    if raw_peak > 0 and smooth_peak > 0:
        smoothed *= raw_peak / smooth_peak
    return smoothed


def compute_shear_field(grid_128: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Compute spatial pressure gradient (nabla P) and convert to estimated
    tangential friction / sub-surface shear stress vectors (N/cm^2).
    """
    cell_pitch_mm = MAT_SIZE_MM / UPSAMPLED_DIM  # 1.75 mm per upsampled pixel
    # Row index 0 = heel (posterior), row 127 = toes (anterior)
    dp_dz, dp_dx = np.gradient(grid_128, cell_pitch_mm, cell_pitch_mm)

    # Outward tangential stretch runs down the pressure gradient (-nabla P)
    shear_x = -dp_dx * SHEAR_GRADIENT_COEFF
    shear_z = -dp_dz * SHEAR_GRADIENT_COEFF
    shear_mag = np.sqrt(shear_x ** 2 + shear_z ** 2)
    return shear_x, shear_z, shear_mag


def classify_landmark(side: str, col_norm: float, row_norm: float) -> str:
    """
    Map normalized foot-local coordinates to standard podiatric landmarks.
    col_norm: 0.0 = lateral edge -> 1.0 = medial edge
    row_norm: 0.0 = posterior heel -> 1.0 = distal toe tip
    """
    prefix = "Left" if side == "left" else "Right"
    if row_norm < 0.27:
        return f"{prefix} Calcaneus (Heel)"
    if row_norm < 0.54:
        return f"{prefix} Medial Longitudinal Arch" if col_norm > 0.52 else f"{prefix} Lateral Midfoot"
    if row_norm < 0.77:
        if col_norm >= 0.70:
            return f"{prefix} 1st Metatarsal Head"
        if col_norm >= 0.53:
            return f"{prefix} 2nd Metatarsal Head"
        if col_norm >= 0.36:
            return f"{prefix} 3rd Metatarsal Head"
        if col_norm >= 0.21:
            return f"{prefix} 4th Metatarsal Head"
        return f"{prefix} 5th Metatarsal Head"
    if col_norm >= 0.65:
        return f"{prefix} Hallux (Great Toe)"
    return f"{prefix} Lesser Toes (2nd-5th)"


def analyze_foot_half(
    grid_128: np.ndarray,
    shear_mag_128: np.ndarray,
    side: str,
) -> Dict[str, Any]:
    """Compute peak pressure, CoP, Cavanagh Arch Index, regional loads, and risk flags for one foot."""
    half = UPSAMPLED_DIM // 2
    col_start = 0 if side == "left" else half
    col_end = half if side == "left" else UPSAMPLED_DIM

    sub = grid_128[:, col_start:col_end]
    sub_shear = shear_mag_128[:, col_start:col_end]

    peak_idx = np.unravel_index(int(np.argmax(sub)), sub.shape)
    peak_row, peak_col_local = int(peak_idx[0]), int(peak_idx[1])
    peak_col_global = col_start + peak_col_local
    peak_kpa = float(sub[peak_row, peak_col_local])
    peak_shear = float(np.max(sub_shear))

    # Center of Pressure (CoP) in physical mat millimeters centered at (0, 0)
    total_pressure = float(np.sum(sub))
    cell_mm = MAT_SIZE_MM / UPSAMPLED_DIM
    if total_pressure > 1e-6:
        rows_idx, cols_idx = np.indices(sub.shape)
        cop_row = float(np.sum(rows_idx * sub) / total_pressure)
        cop_col_global = float(col_start + np.sum(cols_idx * sub) / total_pressure)
    else:
        cop_row = UPSAMPLED_DIM * 0.5
        cop_col_global = col_start + half * 0.5

    cop_x_mm = (cop_col_global + 0.5) * cell_mm - MAT_SIZE_MM * 0.5
    cop_z_mm = (cop_row + 0.5) * cell_mm - MAT_SIZE_MM * 0.5

    # Cavanagh & Rodgers Arch Index (excluding toes, rows 0.08..0.78)
    contact_mask = sub > 5.0
    heel_area = int(np.sum(contact_mask[int(0.06 * UPSAMPLED_DIM):int(0.30 * UPSAMPLED_DIM), :]))
    mid_area = int(np.sum(contact_mask[int(0.30 * UPSAMPLED_DIM):int(0.54 * UPSAMPLED_DIM), :]))
    fore_area = int(np.sum(contact_mask[int(0.54 * UPSAMPLED_DIM):int(0.78 * UPSAMPLED_DIM), :]))
    toeless_area = max(1, heel_area + mid_area + fore_area)
    arch_index = mid_area / float(toeless_area)

    if arch_index < 0.21:
        arch_type = "High Arch (Pes Cavus)"
    elif arch_index <= 0.26:
        arch_type = "Normal Arch"
    else:
        arch_type = "Flat Foot (Pes Planus)"

    # Normalize peak coordinates within foot bounding zone for landmark lookup
    row_norm = peak_row / float(UPSAMPLED_DIM - 1)
    # Medial edge is towards the midline (col_local -> 63 for left, col_local -> 0 for right)
    col_norm = (peak_col_local / float(half - 1)) if side == "left" else (1.0 - peak_col_local / float(half - 1))
    peak_landmark = classify_landmark(side, col_norm, row_norm)

    # Regional zone peak breakdown for clinical reporting & charts
    def _zone_peak(r0: float, r1: float, c0: float, c1: float) -> float:
        ri0, ri1 = int(r0 * UPSAMPLED_DIM), int(r1 * UPSAMPLED_DIM)
        if side == "left":
            ci0, ci1 = int(c0 * half), int(c1 * half)
        else:
            ci0, ci1 = int((1.0 - c1) * half), int((1.0 - c0) * half)
        region = sub[max(0, ri0):min(UPSAMPLED_DIM, ri1), max(0, ci0):min(half, ci1)]
        return round(float(np.max(region)) if region.size else 0.0, 2)

    regions = {
        "heel": _zone_peak(0.05, 0.27, 0.15, 0.85),
        "lateralMidfoot": _zone_peak(0.27, 0.54, 0.08, 0.52),
        "medialMidfoot": _zone_peak(0.27, 0.54, 0.52, 0.92),
        "mt1": _zone_peak(0.54, 0.77, 0.66, 0.96),
        "mt23": _zone_peak(0.54, 0.77, 0.36, 0.66),
        "mt45": _zone_peak(0.54, 0.77, 0.06, 0.36),
        "hallux": _zone_peak(0.77, 0.96, 0.62, 0.95),
        "lesserToes": _zone_peak(0.77, 0.96, 0.08, 0.62),
    }

    risk_level = (
        "high" if peak_kpa >= ULCER_HIGH_RISK_KPA
        else "elevated" if peak_kpa >= ULCER_ELEVATED_KPA
        else "normal"
    )

    return {
        "peakPressureKpa": round(peak_kpa, 2),
        "peakShearNcm2": round(peak_shear, 2),
        "copMm": {"x": round(cop_x_mm, 2), "z": round(cop_z_mm, 2)},
        "archIndex": round(arch_index, 3),
        "archType": arch_type,
        "peakGridCoord": {"row": peak_row, "col": peak_col_global},
        "peakLandmark": peak_landmark,
        "riskLevel": risk_level,
        "regionsKpa": regions,
    }


def extract_shear_vectors(
    grid_128: np.ndarray,
    shear_x: np.ndarray,
    shear_z: np.ndarray,
    shear_mag: np.ndarray,
    stride: int = 4,
    min_mag: float = 1.4,
) -> List[Dict[str, float]]:
    """Sample high-gradient plantar zones into compact 3D shear vector descriptors."""
    vectors: List[Dict[str, float]] = []
    cell_mm = MAT_SIZE_MM / UPSAMPLED_DIM

    for r in range(2, UPSAMPLED_DIM - 2, stride):
        for c in range(2, UPSAMPLED_DIM - 2, stride):
            mag = float(shear_mag[r, c])
            pressure = float(grid_128[r, c])
            if mag >= min_mag and pressure >= 8.0:
                x_mm = (c + 0.5) * cell_mm - MAT_SIZE_MM * 0.5
                z_mm = (r + 0.5) * cell_mm - MAT_SIZE_MM * 0.5
                vectors.append({
                    "row": r,
                    "col": c,
                    "xMm": round(x_mm, 2),
                    "zMm": round(z_mm, 2),
                    "vx": round(float(shear_x[r, c]), 3),
                    "vz": round(float(shear_z[r, c]), 3),
                    "mag": round(mag, 2),
                    "pressure": round(pressure, 2),
                })
    return vectors


def build_pistar_payload(
    filepath: str,
    frame_mode: str = "peak",
    scale_kpa: float = 1.0,
    key: Optional[str] = None,
    patient_id: str = "PAT-001",
    scan_label: Optional[str] = None,
) -> Dict[str, Any]:
    """Full preprocessing pipeline from .mat file to structured PiStar JSON payload."""
    detected_key, raw_arr = load_mat_pressure(filepath, key=key)
    grid_32 = extract_frame_32x32(raw_arr, frame_mode=frame_mode) * scale_kpa
    grid_32_clean = suppress_velostat_baseline(grid_32)
    grid_128 = upsample_and_smooth(grid_32_clean)

    shear_x, shear_z, shear_mag = compute_shear_field(grid_128)
    left_metrics = analyze_foot_half(grid_128, shear_mag, side="left")
    right_metrics = analyze_foot_half(grid_128, shear_mag, side="right")
    shear_vectors = extract_shear_vectors(grid_128, shear_x, shear_z, shear_mag)

    # Identify overall highest-risk ulcer hotspot
    dominant_side = (
        "right"
        if right_metrics["peakPressureKpa"] >= left_metrics["peakPressureKpa"]
        else "left"
    )
    dominant = right_metrics if dominant_side == "right" else left_metrics
    cell_mm = MAT_SIZE_MM / UPSAMPLED_DIM
    hs_x_mm = (dominant["peakGridCoord"]["col"] + 0.5) * cell_mm - MAT_SIZE_MM * 0.5
    hs_z_mm = (dominant["peakGridCoord"]["row"] + 0.5) * cell_mm - MAT_SIZE_MM * 0.5

    ulcer_flags: List[Dict[str, Any]] = []
    for side_name, m in (("left", left_metrics), ("right", right_metrics)):
        if m["peakPressureKpa"] >= ULCER_ELEVATED_KPA:
            ulcer_flags.append({
                "side": side_name,
                "landmark": m["peakLandmark"],
                "peakPressureKpa": m["peakPressureKpa"],
                "peakShearNcm2": m["peakShearNcm2"],
                "severity": "high" if m["peakPressureKpa"] >= ULCER_HIGH_RISK_KPA else "elevated",
            })

    # Also export active multi-frame sequence if the .mat file is 3D time-series
    frames_32_export: Optional[List[List[List[float]]]] = None
    blank_frames_filtered = 0
    scan_type = "static"
    arr_clean = np.maximum(np.nan_to_num(raw_arr, nan=0.0, posinf=0.0, neginf=0.0), 0.0) * scale_kpa
    if arr_clean.ndim == 3:
        if arr_clean.shape[1] == RAW_DIM and arr_clean.shape[2] == RAW_DIM:
            seq = arr_clean
        elif arr_clean.shape[0] == RAW_DIM and arr_clean.shape[1] == RAW_DIM:
            seq = np.moveaxis(arr_clean, 2, 0)
        elif arr_clean.shape[0] == RAW_DIM and arr_clean.shape[2] == RAW_DIM:
            seq = np.moveaxis(arr_clean, 1, 0)
        else:
            seq = arr_clean

        non_blank = [f for f in seq if float(np.max(f)) >= 2.5]
        blank_frames_filtered = int(seq.shape[0] - len(non_blank))
        if len(non_blank) >= 2:
            scan_type = "dynamic"
            max_export = 60
            step = len(non_blank) / float(max_export) if len(non_blank) > max_export else 1.0
            sampled = [
                suppress_velostat_baseline(non_blank[min(len(non_blank) - 1, int(i * step))])
                for i in range(min(len(non_blank), max_export))
            ]
            frames_32_export = [np.round(f, 2).tolist() for f in sampled]

    payload: Dict[str, Any] = {
        "schemaVersion": "1.2.0",
        "sourceFile": os.path.basename(filepath),
        "matKey": detected_key,
        "patientId": patient_id,
        "scanLabel": scan_label or os.path.splitext(os.path.basename(filepath))[0],
        "capturedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        "scanType": scan_type,
        "blankFramesFiltered": blank_frames_filtered,
        "hardware": {
            "sensor": "PiStar Velostat 32x32 Crossbar Matrix",
            "rawDim": RAW_DIM,
            "upsampledDim": UPSAMPLED_DIM,
            "pixelPitchMm": PIXEL_PITCH_MM,
            "samplingRateHz": SAMPLING_RATE_HZ,
        },
        "rawGrid32": np.round(grid_32, 2).tolist(),
        "upsampledGrid128": np.round(grid_128, 2).tolist(),
        "shearMag128": np.round(shear_mag, 2).tolist(),
        "shearVectors": shear_vectors,
        "metrics": {
            "left": left_metrics,
            "right": right_metrics,
            "peakShearNcm2": round(
                max(left_metrics["peakShearNcm2"], right_metrics["peakShearNcm2"]), 2
            ),
            "asymmetryPercent": round(
                abs(right_metrics["peakPressureKpa"] - left_metrics["peakPressureKpa"])
                / max(1.0, max(right_metrics["peakPressureKpa"], left_metrics["peakPressureKpa"]))
                * 100.0,
                1,
            ),
            "hotspot": {
                "side": dominant_side,
                "landmark": dominant["peakLandmark"],
                "peakPressureKpa": dominant["peakPressureKpa"],
                "peakShearNcm2": dominant["peakShearNcm2"],
                "xMm": round(hs_x_mm, 2),
                "zMm": round(hs_z_mm, 2),
                "row": dominant["peakGridCoord"]["row"],
                "col": dominant["peakGridCoord"]["col"],
            },
            "ulcerRiskFlags": ulcer_flags,
        },
    }
    if frames_32_export is not None:
        payload["frames32"] = frames_32_export
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Convert PiStar 32x32 Velostat MATLAB (.mat) pressure scans to data.js"
    )
    parser.add_argument("input_mat", help="Path to input MATLAB .mat scan file")
    parser.add_argument(
        "-o", "--output", default="data.js", help="Output JS file path (default: data.js)"
    )
    parser.add_argument(
        "--frame",
        default="peak",
        help="Frame selection for 3D time-series: 'peak', 'mean', or integer index (default: peak)",
    )
    parser.add_argument(
        "--scale",
        type=float,
        default=1.0,
        help="Calibration scale multiplier to convert raw ADC/voltage units into kPa (default: 1.0)",
    )
    parser.add_argument(
        "--key",
        default=None,
        help="Explicit MATLAB variable name if the .mat file contains multiple matrices",
    )
    parser.add_argument("--patient-id", default="PAT-001", help="Patient identifier tag")
    parser.add_argument("--label", default=None, help="Clinical visit label")

    args = parser.parse_args()
    if not os.path.isfile(args.input_mat):
        print(f"Error: File not found: {args.input_mat}", file=sys.stderr)
        return 1

    payload = build_pistar_payload(
        filepath=args.input_mat,
        frame_mode=args.frame,
        scale_kpa=args.scale,
        key=args.key,
        patient_id=args.patient_id,
        scan_label=args.label,
    )

    out_dir = os.path.dirname(os.path.abspath(args.output))
    if out_dir and not os.path.exists(out_dir):
        os.makedirs(out_dir, exist_ok=True)

    with open(args.output, "w", encoding="utf-8") as fh:
        fh.write("// Auto-generated by PiStar process_mat.py\n")
        fh.write("window.PISTAR_DATA = ")
        json.dump(payload, fh, separators=(",", ":"))
        fh.write(";\n")

    m = payload["metrics"]
    print(f"[PiStar] Processed '{args.input_mat}' (key='{payload['matKey']}') -> {args.output}")
    print(
        f"  Left Peak : {m['left']['peakPressureKpa']:6.1f} kPa  |  Arch: {m['left']['archType']} (AI={m['left']['archIndex']:.2f})"
    )
    print(
        f"  Right Peak: {m['right']['peakPressureKpa']:6.1f} kPa  |  Arch: {m['right']['archType']} (AI={m['right']['archIndex']:.2f})"
    )
    print(
        f"  Peak Shear: {m['peakShearNcm2']:6.2f} N/cm^2 |  Hotspot: {m['hotspot']['landmark']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
