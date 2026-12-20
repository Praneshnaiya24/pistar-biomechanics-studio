/**
 * Clinical PBR Materials, Dynamic Plantar Heatmap Shaders & Sensor Mat Textures
 * --------------------------------------------------------------------------
 * - Uses a shared 256x1 RGBA Colormap LUT DataTexture so switching heatmap
 *   palettes (Clinical Jet, Thermal Iron, Viridis Safe, Radiology Red) updates
 *   BOTH the 3D foot soles AND the live glowing sensor mat heatmap in real time.
 * - Renders a dedicated, crisp, always-visible continuous 128x128 plantar
 *   pressure heatmap directly ON the Velostat mat beneath the feet.
 * - Renders vivid plantar heatmaps directly ON the outward-facing 3D foot soles
 *   while keeping dorsal surfaces clean, volumetric translucent clinical tissue.
 */

import * as THREE from 'three';
import { PiStarDataset, RAW_DIM, UPSAMPLED_DIM } from '../data/biomechanics';
import {
  DashboardTheme,
  HeatmapPaletteId,
  samplePaletteRgb,
} from '../theme/colorOptions';

export interface FootShaderUniforms {
  uPressureMap: { value: THREE.DataTexture };
  uPaletteLut: { value: THREE.DataTexture };
  uSkinOpacity: { value: number };
  uTime: { value: number };
  uHighlightHotspot: { value: number };
  uTissueTint: { value: THREE.Color };
}

export interface MatHeatmapUniforms {
  uPressureMap: { value: THREE.DataTexture };
  uPaletteLut: { value: THREE.DataTexture };
  uTime: { value: number };
}

/**
 * Create a 256x1 RGBA LUT DataTexture for instant GPU colormap lookup.
 */
export function createPaletteLutTexture(paletteId: HeatmapPaletteId): THREE.DataTexture {
  const data = new Uint8Array(256 * 4);
  fillPaletteLut(data, paletteId);
  const tex = new THREE.DataTexture(data, 256, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function updatePaletteLutTexture(
  tex: THREE.DataTexture,
  paletteId: HeatmapPaletteId
): void {
  fillPaletteLut(tex.image.data as Uint8Array, paletteId);
  tex.needsUpdate = true;
}

function fillPaletteLut(data: Uint8Array, paletteId: HeatmapPaletteId): void {
  for (let i = 0; i < 256; i++) {
    const kpa = (i / 255) * 95.0;
    const [r, g, b] = samplePaletteRgb(kpa, paletteId);
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = 255;
  }
}

/**
 * Create 128x128 RGBA pressure DataTexture:
 *   R = normalized pressure [0..1] (0 to maxKpa)
 *   G = normalized shear [0..1] (0 to 10 N/cm^2)
 *   B = contact edge mask [0..1] (smooth 2.6..8.5 kPa independent of full-scale ceiling)
 */
export function createPressureDataTexture(
  dataset: PiStarDataset,
  maxKpa = 250
): THREE.DataTexture {
  const data = new Uint8Array(UPSAMPLED_DIM * UPSAMPLED_DIM * 4);
  fillPressureDataArrayFromGrids(data, dataset.upsampledGrid128, dataset.shearMag128, maxKpa);

  const tex = new THREE.DataTexture(data, UPSAMPLED_DIM, UPSAMPLED_DIM, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

export function updatePressureDataTexture(
  tex: THREE.DataTexture,
  dataset: PiStarDataset,
  maxKpa = 250
): void {
  fillPressureDataArrayFromGrids(
    tex.image.data as Uint8Array,
    dataset.upsampledGrid128,
    dataset.shearMag128,
    maxKpa
  );
  tex.needsUpdate = true;
}

export function updatePressureDataTextureFromGrids(
  tex: THREE.DataTexture,
  pGrid: number[][],
  sGrid: number[][],
  maxKpa = 250
): void {
  fillPressureDataArrayFromGrids(tex.image.data as Uint8Array, pGrid, sGrid, maxKpa);
  tex.needsUpdate = true;
}

function fillPressureDataArrayFromGrids(
  data: Uint8Array,
  pGrid: number[][],
  sGrid: number[][],
  maxKpa = 250
): void {
  const safeMax = Math.max(1, maxKpa);
  for (let r = 0; r < UPSAMPLED_DIM; r++) {
    const pRow = pGrid[r];
    const sRow = sGrid[r];
    for (let c = 0; c < UPSAMPLED_DIM; c++) {
      const idx = (r * UPSAMPLED_DIM + c) * 4;
      const pVal = pRow[c];
      const pNorm = Math.min(1, Math.max(0, pVal / safeMax));
      const sNorm = Math.min(1, Math.max(0, sRow[c] / 10.0));
      const contactEdge = pVal <= 2.4 ? 0 : Math.min(1, (pVal - 2.4) / 6.0);
      data[idx] = Math.round(pNorm * 255);
      data[idx + 1] = Math.round(sNorm * 255);
      data[idx + 2] = Math.round(contactEdge * 255);
      data[idx + 3] = 255;
    }
  }
}

/**
 * Dedicated live crisp glowing 128x128 plantar heatmap material placed directly
 * on top of the Velostat sensor mat beneath both feet (always clearly visible!).
 */
export function createMatHeatmapMaterial(
  pressureTex: THREE.DataTexture,
  paletteLut: THREE.DataTexture
): { material: THREE.ShaderMaterial; uniforms: MatHeatmapUniforms } {
  const uniforms: MatHeatmapUniforms = {
    uPressureMap: { value: pressureTex },
    uPaletteLut: { value: paletteLut },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPressureMap;
      uniform sampler2D uPaletteLut;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        // PlaneGeometry rotated -PI/2 around X: uv.y = 0 maps to +Z (heel), uv.y = 1 maps to -Z (toes)
        vec4 sampleVal = texture2D(uPressureMap, vUv);
        float pNorm = sampleVal.r;
        float contact = sampleVal.b;

        if (contact < 0.04) discard;

        vec3 col = texture2D(uPaletteLut, vec2(clamp(pNorm, 0.02, 0.99), 0.5)).rgb;

        // Crisp clinical iso-pressure contours at 26%, 52%, and 78% of active scale
        float c25 = 1.0 - smoothstep(0.0, 0.013, abs(pNorm - 0.26));
        float c50 = 1.0 - smoothstep(0.0, 0.013, abs(pNorm - 0.52));
        float c75 = 1.0 - smoothstep(0.0, 0.016, abs(pNorm - 0.78));
        float contour = max(max(c25 * 0.24, c50 * 0.34), c75 * 0.65);
        col = mix(col, vec3(1.0, 0.98, 0.96), contour);

        // Subtle pulse boost on high-risk zone (>78% scale)
        float ulcer = smoothstep(0.76, 0.86, pNorm);
        col *= 1.0 + ulcer * (0.14 + 0.08 * sin(uTime * 3.4));

        // Clean anti-aliased footprint boundary feathering
        float alpha = smoothstep(0.04, 0.92, contact) * 0.92;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  return { material, uniforms };
}

/**
 * Translucent PBR anatomical foot shell material with crisp, vivid plantar sole heatmap.
 */
export function createAnatomicalFootMaterial(
  pressureTex: THREE.DataTexture,
  paletteLut: THREE.DataTexture
): { material: THREE.MeshPhysicalMaterial; uniforms: FootShaderUniforms } {
  const uniforms: FootShaderUniforms = {
    uPressureMap: { value: pressureTex },
    uPaletteLut: { value: paletteLut },
    uSkinOpacity: { value: 0.62 },
    uTime: { value: 0 },
    uHighlightHotspot: { value: 1.0 },
    uTissueTint: { value: new THREE.Color('#c8d4e3') },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#d2dce8'),
    roughness: 0.38,
    metalness: 0.02,
    clearcoat: 0.32,
    clearcoatRoughness: 0.42,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPressureMap = uniforms.uPressureMap;
    shader.uniforms.uPaletteLut = uniforms.uPaletteLut;
    shader.uniforms.uSkinOpacity = uniforms.uSkinOpacity;
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uHighlightHotspot = uniforms.uHighlightHotspot;
    shader.uniforms.uTissueTint = uniforms.uTissueTint;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vHeatUv;
        varying vec3 vObjNormal;
        varying vec3 vObjPos;
        varying vec3 vWorldNormalDir;
        varying vec3 vWorldPosDir;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vHeatUv = uv;
        vObjNormal = normalize(normal);
        vObjPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosDir = wp.xyz;
        vWorldNormalDir = normalize(mat3(modelMatrix) * normal);`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uPressureMap;
        uniform sampler2D uPaletteLut;
        uniform float uSkinOpacity;
        uniform float uTime;
        uniform float uHighlightHotspot;
        uniform vec3 uTissueTint;
        varying vec2 vHeatUv;
        varying vec3 vObjNormal;
        varying vec3 vObjPos;
        varying vec3 vWorldNormalDir;
        varying vec3 vWorldPosDir;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 pTex = texture2D(uPressureMap, vHeatUv);
        float pNorm = pTex.r;
        float pContact = pTex.b;

        // With outward normals fixed, bottom sole faces have vObjNormal.y ≈ -1.0
        float downFacing = smoothstep(0.12, -0.45, vObjNormal.y);
        float lowSoleBand = 1.0 - smoothstep(0.06, 0.17, vObjPos.y);
        float plantarMask = clamp(downFacing * 0.95 + lowSoleBand * 0.42 * smoothstep(0.28, -0.10, vObjNormal.y), 0.0, 1.0);

        float pressureWeight = smoothstep(0.05, 0.9, pContact) * plantarMask;
        vec3 heatCol = texture2D(uPaletteLut, vec2(clamp(pNorm, 0.02, 0.99), 0.5)).rgb;

        // Crisp iso-pressure contour rings on the 3D plantar sole
        float c25 = 1.0 - smoothstep(0.0, 0.013, abs(pNorm - 0.26));
        float c50 = 1.0 - smoothstep(0.0, 0.013, abs(pNorm - 0.52));
        float c75 = 1.0 - smoothstep(0.0, 0.016, abs(pNorm - 0.78));
        float contour = max(max(c25 * 0.25, c50 * 0.35), c75 * 0.65) * plantarMask;
        heatCol = mix(heatCol, vec3(1.0, 0.98, 0.95), contour);

        // Clean volumetric Fresnel anatomical tissue shading on the dorsal top & sides
        vec3 viewDirW = normalize(cameraPosition - vWorldPosDir);
        float ndotv = clamp(abs(dot(normalize(vWorldNormalDir), viewDirW)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 2.2);
        vec3 rimCol = mix(uTissueTint, vec3(0.42, 0.78, 0.94), 0.55);
        vec3 tissueCol = mix(uTissueTint, rimCol, fresnel * 0.65);

        diffuseColor.rgb = mix(tissueCol, heatCol, pressureWeight);

        // Peeling skin opacity reveals skeleton cleanly while keeping plantar sole heatmap bright & crisp
        float dorsalAlpha = clamp(uSkinOpacity * 0.82 + fresnel * 0.28 * smoothstep(0.02, 0.22, uSkinOpacity), 0.0, 0.95);
        float soleHeatAlpha = max(0.72, min(0.98, uSkinOpacity + 0.45));
        diffuseColor.a = mix(dorsalAlpha, soleHeatAlpha, pressureWeight);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec4 pEmTex = texture2D(uPressureMap, vHeatUv);
        float pEm = pEmTex.r;
        float cEm = pEmTex.b;
        float downEm = smoothstep(0.10, -0.45, vObjNormal.y);
        float lowEm = 1.0 - smoothstep(0.06, 0.17, vObjPos.y);
        float pMaskEm = clamp(downEm * 0.95 + lowEm * 0.35 * smoothstep(0.25, -0.10, vObjNormal.y), 0.0, 1.0);
        float pVis = smoothstep(0.05, 0.92, cEm) * pMaskEm;
        vec3 heatEm = texture2D(uPaletteLut, vec2(clamp(pEm, 0.02, 0.99), 0.5)).rgb;
        float ulcerPulse = smoothstep(0.76, 0.86, pEm) * (0.28 + 0.12 * sin(uTime * 3.4)) * uHighlightHotspot;
        // Generous calibrated self-illumination ensures sole heatmaps read vividly from underneath
        totalEmissiveRadiance += heatEm * (pVis * 0.52 + ulcerPulse * pMaskEm);`
      );
  };

  material.customProgramCacheKey = () => 'pistar-anatomical-plantar-lut-v2';
  return { material, uniforms };
}

export function createBoneMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ebe4d8'),
    roughness: 0.52,
    metalness: 0.04,
    emissive: new THREE.Color('#242c3c'),
    emissiveIntensity: 0.18,
  });
}

export function createJointMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#38bdf8'),
    roughness: 0.25,
    metalness: 0.1,
    emissive: new THREE.Color('#06b6d4'),
    emissiveIntensity: 1.1,
  });
}

export function createStressJointMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f87171'),
    roughness: 0.22,
    metalness: 0.1,
    emissive: new THREE.Color('#ef4444'),
    emissiveIntensity: 1.35,
  });
}

/**
 * Procedural calibrated Velostat sensor mat surface texture synced to DashboardTheme.
 */
export function createSensorMatBaseTexture(
  maxAnisotropy: number,
  theme: DashboardTheme
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  drawSensorMatBase(canvas, theme);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function updateSensorMatBaseTexture(
  tex: THREE.CanvasTexture,
  theme: DashboardTheme
): void {
  drawSensorMatBase(tex.image as HTMLCanvasElement, theme);
  tex.needsUpdate = true;
}

function drawSensorMatBase(canvas: HTMLCanvasElement, theme: DashboardTheme): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = theme.matBaseHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle Velostat 32x32 crossbar grid
  ctx.strokeStyle = theme.matGridLine;
  ctx.lineWidth = 1;
  const step = w / 32;
  for (let i = 0; i <= 32; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(w, p);
    ctx.stroke();
  }

  // Outer calibrated frame
  ctx.strokeStyle = theme.accentBorder;
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Midline clinical symmetry axis
  ctx.strokeStyle = theme.accentBorder;
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(w / 2, 26);
  ctx.lineTo(w / 2, h - 26);
  ctx.stroke();
  ctx.setLineDash([]);

  // Millimeter border calibration ticks
  ctx.strokeStyle = theme.matTextColor;
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 8; i++) {
    const x = 18 + (i / 8) * (w - 36);
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x, 32);
    ctx.moveTo(x, h - 18);
    ctx.lineTo(x, h - 32);
    ctx.stroke();
  }

  // Clinical L / R orientation markings
  ctx.fillStyle = theme.matTextColor;
  ctx.font = '600 26px "IBM Plex Mono", monospace';
  ctx.fillText('L · LEFT FOOT', 44, 62);
  ctx.fillText('R · RIGHT FOOT', w / 2 + 32, 62);

  ctx.font = '500 18px "IBM Plex Mono", monospace';
  ctx.fillText('VELOSTAT 32x32 CROSSBAR · 7.0 MM PITCH', 44, h - 38);
  ctx.fillText('20 HZ PASSIVE SCAN', w - 255, h - 38);
}

/**
 * Toggleable 2D 32x32 Discrete Sensor Taxel Grid Overlay texture.
 */
export function createSensorGridOverlayTexture(
  dataset: PiStarDataset,
  paletteId: HeatmapPaletteId,
  maxAnisotropy: number,
  maxKpa = 250
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  drawSensorGridOverlayFromRaw(canvas, dataset.rawGrid32, paletteId, maxKpa);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function updateSensorGridOverlayTexture(
  tex: THREE.CanvasTexture,
  dataset: PiStarDataset,
  paletteId: HeatmapPaletteId,
  maxKpa = 250
): void {
  drawSensorGridOverlayFromRaw(tex.image as HTMLCanvasElement, dataset.rawGrid32, paletteId, maxKpa);
  tex.needsUpdate = true;
}

export function updateSensorGridOverlayFromGrid32(
  tex: THREE.CanvasTexture,
  rawGrid32: number[][],
  paletteId: HeatmapPaletteId,
  maxKpa = 250
): void {
  drawSensorGridOverlayFromRaw(tex.image as HTMLCanvasElement, rawGrid32, paletteId, maxKpa);
  tex.needsUpdate = true;
}

function drawSensorGridOverlayFromRaw(
  canvas: HTMLCanvasElement,
  rawGrid32: number[][],
  paletteId: HeatmapPaletteId,
  maxKpa = 250
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cellW = w / RAW_DIM;
  const cellH = h / RAW_DIM;
  const safeMax = Math.max(1, maxKpa);

  for (let r = 0; r < RAW_DIM; r++) {
    const py = (RAW_DIM - 1 - r) * cellH;
    for (let c = 0; c < RAW_DIM; c++) {
      const kpa = rawGrid32[r][c];
      const px = c * cellW;
      if (kpa >= 3.2) {
        const [rr, gg, bb] = samplePaletteRgb(kpa, paletteId, safeMax);
        const alpha = Math.min(0.85, 0.25 + (kpa / safeMax) * 0.6);
        ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(2)})`;
        ctx.fillRect(px + 2.5, py + 2.5, cellW - 5, cellH - 5);
      }
    }
  }

  // Crisp Velostat crossbar electrode trace lines
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i <= RAW_DIM; i++) {
    const x = i * cellW;
    const y = i * cellH;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
}
