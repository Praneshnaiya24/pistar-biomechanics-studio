/**
 * High-Fidelity Procedural 3D Anatomical Foot Shell & Internal Volumetric Skeleton
 * --------------------------------------------------------------------------
 * Constructs anatomically accurate, outward-wound Left & Right 3D human feet
 * resting flush on the calibrated Velostat sensor mat (y = 0):
 *  - Clean sculpted lower-ankle collar with Achilles tendon & malleoli contours
 *  - Organic foot body with rounded calcaneal heel, scooped & elevated medial
 *    longitudinal arch vault, smooth dorsal instep slope, and broad parabolic
 *    forefoot metatarsal ball (zero pinched tips)
 *  - 5 individually sculpted toes (stout Hallux through 5th pinky toe) seated
 *    seamlessly along the natural oblique MTP web line
 *  - Verified outward-facing normals on both feet & all toes so plantar sole
 *    heatmaps render crisply from every angle
 *  - Volumetric internal 3D skeleton (distal tibia/fibula, calcaneus, talus,
 *    tarsal arch, 5 flared metatarsals, phalanges, cyan/stress joint markers)
 */

import * as THREE from 'three';
import { MAT_LENGTH_MM, MAT_WIDTH_MM } from '../data/biomechanics';

export const FOOT_CENTER_X_LEFT = -0.62;
export const FOOT_CENTER_X_RIGHT = 0.62;

export const MM_TO_WORLD = 0.01;
export const MAT_WIDTH_WORLD = MAT_WIDTH_MM * MM_TO_WORLD; // 2.60
export const MAT_LENGTH_WORLD = MAT_LENGTH_MM * MM_TO_WORLD; // 2.80

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Compute world-registered plantar UV coordinates [0..1] matching the 128x128 heatmap texture.
 * Row 0 (v = 0) = posterior heel (+Z), Row 127 (v = 1) = anterior toes (-Z).
 */
function worldXZToHeatmapUV(worldX: number, worldZ: number): [number, number] {
  const u = clamp01(worldX / MAT_WIDTH_WORLD + 0.5);
  const v = clamp01(0.5 - worldZ / MAT_LENGTH_WORLD);
  return [u, v];
}

interface FootSectionProfile {
  z: number;
  medialExtent: number;
  lateralExtent: number;
  dorsalHeight: number;
  medialArchLift: number;
  lateralSoleLift: number;
  instepShift: number;
}

/**
 * Evaluate smooth human foot cross-section profile along t in [0, 1]:
 *   t = 0.00 : posterior calcaneal heel (z = +1.10)
 *   t = 0.24 : ankle / malleoli zone (z = +0.64)
 *   t = 0.45 : medial longitudinal arch waist (z = +0.24)
 *   t = 0.84 : broad forefoot metatarsal ball (z = -0.50)
 *   t = 1.00 : curved anterior MTP web face (z = -0.80)
 */
function sampleFootProfile(t: number): FootSectionProfile {
  const z = 1.10 - t * 1.90;

  // Smooth rounded heel at t -> 0 and broad smooth forefoot dome at t -> 1
  const heelRound = Math.pow(smoothstep(0.0, 0.14, t), 0.45);
  const foreRound = Math.pow(1.0 - smoothstep(0.90, 1.0, t), 0.42);

  // Medial border: rounded heel -> scooped medial arch -> wide 1st MT ball
  const medialArchScoop = Math.exp(-Math.pow((t - 0.42) / 0.16, 2)) * 0.135;
  const medialForeBulge = Math.exp(-Math.pow((t - 0.78) / 0.22, 2)) * 0.135;
  const medialExtent = Math.max(
    0.015,
    (0.285 - medialArchScoop + medialForeBulge) * heelRound * foreRound
  );

  // Lateral border: smooth outward curve through midfoot to 5th MT, gently curving inward at front
  const lateralBulge = Math.exp(-Math.pow((t - 0.65) / 0.28, 2)) * 0.135;
  const lateralForeCurve = smoothstep(0.76, 1.0, t) * 0.09;
  const lateralExtent = Math.max(
    0.015,
    (0.285 + lateralBulge - lateralForeCurve) * heelRound * foreRound
  );

  // Dorsal instep contour: descends gracefully from the anterior ankle crease (t ~ 0.30)
  // down to the flat forefoot metatarsal heads (t ~ 0.85)
  const heelBack = smoothstep(0.0, 0.10, t);
  const instepHeight =
    0.44 * Math.exp(-Math.pow((t - 0.26) / 0.24, 2)) +
    0.22 * (1.0 - 0.32 * smoothstep(0.45, 0.94, t));
  const dorsalHeight = Math.max(
    0.04,
    instepHeight * (0.45 + 0.55 * heelBack) * (0.42 + 0.58 * foreRound)
  );

  // True concave medial longitudinal arch vault (lifted 15 mm above the mat under medial midfoot)
  const medialArchLift =
    Math.exp(-Math.pow((t - 0.44) / 0.15, 2)) * 0.155 +
    (1.0 - smoothstep(0.0, 0.10, t)) * 0.045 +
    smoothstep(0.92, 1.0, t) * 0.025;

  const lateralSoleLift =
    (1.0 - smoothstep(0.0, 0.10, t)) * 0.045 +
    smoothstep(0.92, 1.0, t) * 0.025;

  const instepShift = 0.065 * Math.exp(-Math.pow((t - 0.42) / 0.30, 2));

  return {
    z,
    medialExtent,
    lateralExtent,
    dorsalHeight,
    medialArchLift,
    lateralSoleLift,
    instepShift,
  };
}

/**
 * Build the sculpted main foot body BufferGeometry with verified OUTWARD-facing normals.
 */
function buildFootMainBodyGeometry(side: 'left' | 'right'): THREE.BufferGeometry {
  const centerX = side === 'left' ? FOOT_CENTER_X_LEFT : FOOT_CENTER_X_RIGHT;
  const medialSign = side === 'left' ? 1 : -1;

  const rings = 76;
  const radialSegs = 56;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const p = sampleFootProfile(t);

    // Smooth closed cap radii at very first and last ring
    const isEndCap = i === 0 || i === rings;
    const capScale = isEndCap ? 0.008 : 1.0;

    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta); // +1 = medial, -1 = lateral
      const sinT = Math.sin(theta); // +1 = dorsal top, -1 = plantar sole

      const halfW = cosT >= 0 ? p.medialExtent : p.lateralExtent;
      let localMedial = cosT * halfW * capScale;
      let y: number;

      // Ground elevation across the sole width (elevated medially under the arch, grounded laterally)
      const medialFrac = clamp01((cosT + 0.32) / 1.32);
      const soleBaseY =
        p.lateralSoleLift +
        (p.medialArchLift - p.lateralSoleLift) * Math.pow(medialFrac, 1.35);

      if (sinT >= 0) {
        // Smooth organic dorsal dome & instep ridge
        const dorsalCurve = Math.pow(sinT, 0.76);
        localMedial += p.instepShift * Math.pow(sinT, 1.25) * capScale;
        y = soleBaseY + 0.045 + dorsalCurve * p.dorsalHeight * capScale;
      } else {
        // Flattened anatomical plantar contact pad curving gently up into the side walls
        const absSin = Math.abs(sinT);
        const flatFloor = Math.pow(absSin, 0.35);
        y = soleBaseY + (1.0 - flatFloor) * 0.055;
      }

      if (i === 0) y = 0.16;
      if (i === rings) y = 0.09;

      const localX = localMedial * medialSign;
      // Natural diagonal MTP toe-web curve: 1st MT (medial) sits farther forward than 5th MT (lateral)
      const diagToeLine = smoothstep(0.55, 1.0, t) * (cosT * 0.135);
      const localZ = p.z - diagToeLine;

      positions.push(localX, y, localZ);
      const [u, v] = worldXZToHeatmapUV(centerX + localX, localZ);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Mathematically verified OUTWARD winding for both Left (medialSign=+1) and Right (medialSign=-1)
      if (medialSign > 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Build a clean sculpted vertical lower-ankle collar (distal shin / malleoli / Achilles contour)
 * that blends smoothly into the posterior dorsal heel/talus area like a clinical 3D scan.
 */
function buildAnkleCollarGeometry(side: 'left' | 'right'): THREE.BufferGeometry {
  const centerX = side === 'left' ? FOOT_CENTER_X_LEFT : FOOT_CENTER_X_RIGHT;
  const medialSign = side === 'left' ? 1 : -1;

  const rings = 24;
  const radialSegs = 40;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yBottom = 0.24;
  const yTop = 0.80;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings; // 0 = base embedded in talus/heel, 1 = clean top cut plane
    const y = yBottom + t * (yTop - yBottom);
    const isTopCap = i === rings;

    // Slight flare at the bottom into the heel/instep, subtle malleoli widening at t ~ 0.35, narrow ankle at t ~ 0.72
    const baseFlare = 1.0 + 0.24 * Math.pow(1.0 - t, 2.2);
    const malleoliBulge = 1.0 + 0.08 * Math.exp(-Math.pow((t - 0.32) / 0.16, 2));
    const rx = (isTopCap ? 0.004 : 0.225 * baseFlare * malleoliBulge);
    const rz = (isTopCap ? 0.004 : 0.265 * baseFlare);

    // Ankle tilts very slightly posteriorly as it rises
    const zCenter = 0.66 + t * 0.05;

    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Subtle Achilles tendon pinch at posterior (+Z, sinT > 0)
      const achillesPinch = sinT > 0 ? 1.0 - 0.14 * Math.pow(sinT, 2.0) * smoothstep(0.1, 0.8, t) : 1.0;

      const localMedial = cosT * rx * achillesPinch;
      const localX = localMedial * medialSign;
      const localZ = zCenter + sinT * rz;

      positions.push(localX, y, localZ);
      const [u, v] = worldXZToHeatmapUV(centerX + localX, localZ);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Verified outward radial normals for vertical ankle cylinder (T_i = +Y, T_j = +Z at theta=0)
      if (medialSign > 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

interface ToeSpec {
  medialX: number;
  baseZ: number;
  length: number;
  width: number;
  height: number;
  splayRad: number;
}

const TOE_SPECS: ToeSpec[] = [
  // 1. Hallux (Great Toe) — stout, broad plantar pulp pad
  { medialX: 0.255, baseZ: -0.74, length: 0.44, width: 0.128, height: 0.098, splayRad: -0.02 },
  // 2. Second Toe — slender, extends furthest anteriorly
  { medialX: 0.082, baseZ: -0.76, length: 0.43, width: 0.078, height: 0.082, splayRad: 0.01 },
  // 3. Third Toe
  { medialX: -0.052, baseZ: -0.72, length: 0.37, width: 0.072, height: 0.076, splayRad: 0.05 },
  // 4. Fourth Toe
  { medialX: -0.168, baseZ: -0.66, length: 0.31, width: 0.068, height: 0.070, splayRad: 0.09 },
  // 5. Fifth (Pinky) Toe
  { medialX: -0.268, baseZ: -0.58, length: 0.24, width: 0.062, height: 0.064, splayRad: 0.14 },
];

/**
 * Build a sculpted anatomical toe mesh with verified OUTWARD-facing normals.
 */
function buildSculptedToeGeometry(spec: ToeSpec, side: 'left' | 'right'): THREE.BufferGeometry {
  const centerX = side === 'left' ? FOOT_CENTER_X_LEFT : FOOT_CENTER_X_RIGHT;
  const medialSign = side === 'left' ? 1 : -1;

  const rings = 22;
  const radialSegs = 26;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const isEnd = i === 0 || i === rings;
    const padBulge = 1.0 + 0.11 * Math.exp(-Math.pow((t - 0.74) / 0.18, 2));
    const tipRound = Math.pow(Math.max(0.0005, 1.0 - Math.pow(t, 3.8)), 0.46);
    const scale = isEnd ? 0.008 : padBulge * tipRound;

    const radiusX = spec.width * scale;
    const radiusY = spec.height * (1.0 - 0.14 * t) * scale;

    // Subtle plantar curve under proximal phalanx, touching down smoothly at toe pulp pad
    const plantarBase = 0.008 + 0.016 * Math.sin(Math.PI * clamp01(t * 1.15)) * (1.0 - t * 0.65);

    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const dxLocal = cosT * radiusX;
      const centerY = plantarBase + spec.height * 0.52 * (1.0 - 0.12 * t);
      const y =
        sinT >= 0
          ? centerY + Math.pow(sinT, 0.85) * radiusY
          : centerY - Math.pow(Math.abs(sinT), 0.55) * radiusY * 0.72;

      const forwardDist = t * spec.length;
      const splayOffset = Math.sin(spec.splayRad) * forwardDist;

      const localMedial = spec.medialX - splayOffset + dxLocal;
      const localX = localMedial * medialSign;
      const localZ = spec.baseZ - Math.cos(spec.splayRad) * forwardDist;

      positions.push(localX, Math.max(0.004, y), localZ);
      const [u, v] = worldXZToHeatmapUV(centerX + localX, localZ);
      uvs.push(u, v);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Verified OUTWARD winding matching main foot body
      if (medialSign > 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Assemble complete sculpted 3D Foot Shell (ankle collar + body + 5 distinct toes).
 */
export function createAnatomicalFootShellGroup(
  side: 'left' | 'right',
  material: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  group.name = `foot_shell_${side}`;
  group.position.set(side === 'left' ? FOOT_CENTER_X_LEFT : FOOT_CENTER_X_RIGHT, 0, 0);

  const bodyMesh = new THREE.Mesh(buildFootMainBodyGeometry(side), material);
  bodyMesh.name = `foot_body_${side}`;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyMesh.renderOrder = 4;
  bodyMesh.userData = { footSide: side, inspectable: true };
  group.add(bodyMesh);

  const ankleMesh = new THREE.Mesh(buildAnkleCollarGeometry(side), material);
  ankleMesh.name = `foot_ankle_${side}`;
  ankleMesh.castShadow = true;
  ankleMesh.receiveShadow = true;
  ankleMesh.renderOrder = 4;
  ankleMesh.userData = { footSide: side, inspectable: true };
  group.add(ankleMesh);

  TOE_SPECS.forEach((spec, idx) => {
    const toeMesh = new THREE.Mesh(buildSculptedToeGeometry(spec, side), material);
    toeMesh.name = `foot_toe_${side}_${idx + 1}`;
    toeMesh.castShadow = true;
    toeMesh.receiveShadow = true;
    toeMesh.renderOrder = 4;
    toeMesh.userData = { footSide: side, toeIndex: idx + 1, inspectable: true };
    group.add(toeMesh);
  });

  return group;
}

/**
 * Create a realistic flared long-bone mesh (metatarsal or phalanx) aligned from start to end.
 */
function createLongBoneMesh(
  start: THREE.Vector3,
  end: THREE.Vector3,
  proximalRadius: number,
  shaftRadius: number,
  distalRadius: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(end, start);
  const length = dir.length();

  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0),
    new THREE.Vector2(proximalRadius * 0.92, length * 0.05),
    new THREE.Vector2(proximalRadius * 1.05, length * 0.14),
    new THREE.Vector2(shaftRadius * 1.12, length * 0.28),
    new THREE.Vector2(shaftRadius, length * 0.5),
    new THREE.Vector2(shaftRadius * 1.1, length * 0.72),
    new THREE.Vector2(distalRadius * 1.12, length * 0.88),
    new THREE.Vector2(distalRadius * 0.95, length * 0.96),
    new THREE.Vector2(0.001, length),
  ];

  const geom = new THREE.LatheGeometry(pts, 14);
  const mesh = new THREE.Mesh(geom, material);
  mesh.position.copy(start);

  const up = new THREE.Vector3(0, 1, 0);
  mesh.quaternion.setFromUnitVectors(up, dir.normalize());
  mesh.renderOrder = 2;
  return mesh;
}

/**
 * Create a volumetric, anatomically proportioned 3D Internal Foot Skeleton.
 */
export function createInternalFootSkeleton(
  side: 'left' | 'right',
  boneMaterial: THREE.Material,
  jointMaterial: THREE.Material,
  stressJointMaterial: THREE.Material
): { group: THREE.Group; mt1JointMarker: THREE.Mesh } {
  const group = new THREE.Group();
  group.name = `foot_skeleton_${side}`;
  group.position.set(side === 'left' ? FOOT_CENTER_X_LEFT : FOOT_CENTER_X_RIGHT, 0, 0);

  const m = side === 'left' ? 1 : -1;
  const pt = (med: number, y: number, z: number) => new THREE.Vector3(med * m, y, z);

  // 1. Calcaneus (Heel Bone)
  const calcBody = new THREE.Mesh(new THREE.SphereGeometry(0.132, 18, 14), boneMaterial);
  calcBody.scale.set(0.9, 0.86, 1.82);
  calcBody.position.copy(pt(-0.02, 0.18, 0.76));
  calcBody.rotation.x = -0.12;
  calcBody.renderOrder = 2;
  group.add(calcBody);

  const calcTuberosity = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12), boneMaterial);
  calcTuberosity.scale.set(0.92, 1.0, 1.12);
  calcTuberosity.position.copy(pt(-0.02, 0.155, 0.92));
  calcTuberosity.renderOrder = 2;
  group.add(calcTuberosity);

  // 2. Talus
  const talus = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 14), boneMaterial);
  talus.scale.set(1.02, 0.9, 1.28);
  talus.position.copy(pt(0.03, 0.355, 0.62));
  talus.rotation.x = 0.18;
  talus.renderOrder = 2;
  group.add(talus);

  // 3. Distal Tibia & Fibula inside the vertical ankle collar
  group.add(
    createLongBoneMesh(pt(0.055, 0.42, 0.67), pt(0.055, 0.76, 0.70), 0.1, 0.084, 0.09, boneMaterial)
  );
  group.add(
    createLongBoneMesh(
      pt(-0.125, 0.37, 0.70),
      pt(-0.125, 0.75, 0.73),
      0.052,
      0.042,
      0.045,
      boneMaterial
    )
  );

  // 4. Midfoot Tarsal Arch (Navicular, Cuboid, 3 Cuneiforms)
  const tarsals: Array<{ pos: THREE.Vector3; scale: [number, number, number] }> = [
    { pos: pt(0.095, 0.32, 0.38), scale: [1.12, 0.84, 0.76] },
    { pos: pt(-0.135, 0.20, 0.34), scale: [1.08, 0.80, 1.12] },
    { pos: pt(0.155, 0.28, 0.20), scale: [0.84, 0.86, 0.9] },
    { pos: pt(0.04, 0.275, 0.19), scale: [0.66, 0.76, 0.8] },
    { pos: pt(-0.06, 0.245, 0.18), scale: [0.66, 0.74, 0.82] },
  ];
  const tarsalGeo = new THREE.SphereGeometry(0.068, 14, 12);
  tarsals.forEach((t) => {
    const mesh = new THREE.Mesh(tarsalGeo, boneMaterial);
    mesh.position.copy(t.pos);
    mesh.scale.set(...t.scale);
    mesh.renderOrder = 2;
    group.add(mesh);
  });

  // 5. All 5 Metatarsal Rays (MT1–MT5) & Phalanges aligned to sculpted toes
  interface RaySpec {
    base: THREE.Vector3;
    head: THREE.Vector3;
    proxTip: THREE.Vector3;
    distTip: THREE.Vector3;
    rProx: number;
    rShaft: number;
    rHead: number;
    isHallux?: boolean;
  }

  const rays: RaySpec[] = [
    {
      base: pt(0.175, 0.26, 0.08),
      head: pt(0.245, 0.078, -0.52),
      proxTip: pt(0.252, 0.074, -0.89),
      distTip: pt(0.258, 0.062, -1.12),
      rProx: 0.06,
      rShaft: 0.042,
      rHead: 0.062,
      isHallux: true,
    },
    {
      base: pt(0.05, 0.26, 0.07),
      head: pt(0.078, 0.082, -0.58),
      proxTip: pt(0.08, 0.074, -0.92),
      distTip: pt(0.08, 0.06, -1.14),
      rProx: 0.044,
      rShaft: 0.028,
      rHead: 0.042,
    },
    {
      base: pt(-0.055, 0.23, 0.07),
      head: pt(-0.052, 0.084, -0.54),
      proxTip: pt(-0.056, 0.072, -0.86),
      distTip: pt(-0.064, 0.058, -1.04),
      rProx: 0.04,
      rShaft: 0.026,
      rHead: 0.039,
    },
    {
      base: pt(-0.145, 0.195, 0.11),
      head: pt(-0.165, 0.086, -0.47),
      proxTip: pt(-0.176, 0.07, -0.76),
      distTip: pt(-0.188, 0.056, -0.92),
      rProx: 0.038,
      rShaft: 0.024,
      rHead: 0.036,
    },
    {
      base: pt(-0.23, 0.165, 0.18),
      head: pt(-0.265, 0.086, -0.39),
      proxTip: pt(-0.278, 0.068, -0.64),
      distTip: pt(-0.29, 0.054, -0.78),
      rProx: 0.042,
      rShaft: 0.023,
      rHead: 0.034,
    },
  ];

  const jointSphereGeo = new THREE.SphereGeometry(0.026, 12, 10);
  const addJoint = (pos: THREE.Vector3, radiusScale = 1.0, mat = jointMaterial) => {
    const j = new THREE.Mesh(jointSphereGeo, mat);
    j.position.copy(pos);
    j.scale.setScalar(radiusScale);
    j.renderOrder = 3;
    group.add(j);
    return j;
  };

  addJoint(pt(0.01, 0.275, 0.66), 1.1);
  addJoint(pt(0.065, 0.335, 0.49), 1.0);
  addJoint(pt(-0.105, 0.20, 0.48), 0.92);

  let mt1JointMarker!: THREE.Mesh;

  rays.forEach((ray, idx) => {
    group.add(
      createLongBoneMesh(ray.base, ray.head, ray.rProx, ray.rShaft, ray.rHead, boneMaterial)
    );
    addJoint(ray.base, 0.82);

    const mtpMarker = addJoint(
      ray.head,
      idx === 0 ? 1.45 : 1.0,
      idx === 0 ? stressJointMaterial : jointMaterial
    );
    if (idx === 0) mt1JointMarker = mtpMarker;

    const phalRadius = ray.isHallux ? 0.036 : 0.021;
    group.add(
      createLongBoneMesh(
        ray.head,
        ray.proxTip,
        phalRadius * 1.15,
        phalRadius * 0.84,
        phalRadius * 1.04,
        boneMaterial
      )
    );
    addJoint(ray.proxTip, ray.isHallux ? 0.92 : 0.65);

    if (ray.isHallux) {
      group.add(createLongBoneMesh(ray.proxTip, ray.distTip, 0.034, 0.025, 0.028, boneMaterial));
    } else {
      const midPt = new THREE.Vector3().lerpVectors(ray.proxTip, ray.distTip, 0.56);
      group.add(createLongBoneMesh(ray.proxTip, midPt, 0.021, 0.016, 0.019, boneMaterial));
      group.add(createLongBoneMesh(midPt, ray.distTip, 0.018, 0.013, 0.015, boneMaterial));
    }
  });

  return { group, mt1JointMarker };
}
