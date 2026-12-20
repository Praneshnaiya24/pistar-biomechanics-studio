/**
 * PiStar 3D Biomechanics Clinical Viewport Engine (Three.js)
 * --------------------------------------------------------------------------
 * Manages the full WebGL clinical scene:
 *  - Sculpted outward-wound Left & Right anatomical feet + volumetric skeletons
 *  - Always-visible crisp glowing 128x128 plantar pressure heatmap directly ON
 *    the Velostat sensor mat beneath both feet
 *  - Vivid sole heatmaps directly on the 3D foot soles (crystal clear from below)
 *  - Dynamic Dashboard Theme & Heatmap Colormap Palette syncing in real time
 *  - 3D InstancedMesh tangential shear vector arrows & pulsing ulcer hotspot marker
 *  - 4 smoothly damped doctor camera presets & throttled raycast anatomical probe
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PiStarDataset, ShearVector, TimeSeriesFrame, samplePlantarAtMm } from '../data/biomechanics';
import {
  DASHBOARD_THEMES,
  DashboardThemeId,
  HeatmapPaletteId,
  PRESSURE_SCALE_CONFIG,
  PressureScaleMode,
} from '../theme/colorOptions';
import {
  FOOT_CENTER_X_LEFT,
  FOOT_CENTER_X_RIGHT,
  MAT_LENGTH_WORLD,
  MAT_WIDTH_WORLD,
  MM_TO_WORLD,
  createAnatomicalFootShellGroup,
  createInternalFootSkeleton,
} from './footGeometry';
import {
  FootShaderUniforms,
  MatHeatmapUniforms,
  createAnatomicalFootMaterial,
  createBoneMaterial,
  createJointMaterial,
  createMatHeatmapMaterial,
  createPaletteLutTexture,
  createPressureDataTexture,
  createSensorGridOverlayTexture,
  createSensorMatBaseTexture,
  createStressJointMaterial,
  updatePaletteLutTexture,
  updatePressureDataTexture,
  updatePressureDataTextureFromGrids,
  updateSensorGridOverlayFromGrid32,
  updateSensorGridOverlayTexture,
  updateSensorMatBaseTexture,
} from './footMaterials';

export type CameraPresetId = 'overview' | 'plantar' | 'hotspot' | 'medial';

export interface SceneLayerState {
  skinOpacity: number;
  showSkeleton: boolean;
  showShearVectors: boolean;
  showCalloutPins: boolean;
  showSensorGrid: boolean;
  showCopTrail: boolean;
}

export interface InspectorProbeData {
  screenX: number;
  screenY: number;
  xMm: number;
  zMm: number;
  pressureKpa: number;
  shearNcm2: number;
  side: 'left' | 'right';
  landmark: string;
  pinned: boolean;
}

export interface ProjectedCalloutPin {
  id: string;
  label: string;
  detail: string;
  severity: 'normal' | 'elevated' | 'high';
  screenX: number;
  screenY: number;
  visible: boolean;
}

interface AnchorDescriptor {
  id: string;
  label: string;
  detail: string;
  severity: 'normal' | 'elevated' | 'high';
  worldPos: THREE.Vector3;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3Scale = new THREE.Vector3();
const _vec3Up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _mouseNdc = new THREE.Vector2();
const _cAmber = new THREE.Color('#f59e0b');
const _cOrange = new THREE.Color('#f97316');
const _cCrimson = new THREE.Color('#ef4444');
const MAX_SHEAR_ARROWS = 512;
const MAX_TRAIL_POINTS = 128;

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class BiomechanicsScene {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private dataset: PiStarDataset;
  private activeFrameIndex: number | null = null;
  private liveFrame: TimeSeriesFrame | null = null;
  private layers: SceneLayerState;
  private themeId: DashboardThemeId;
  private paletteId: HeatmapPaletteId;
  private scaleMode: PressureScaleMode;
  private scaleMaxKpa: number;

  private pressureTex: THREE.DataTexture;
  private paletteLutTex: THREE.DataTexture;
  private footUniforms: FootShaderUniforms;
  private footMaterial: THREE.MeshPhysicalMaterial;
  private matHeatmapUniforms: MatHeatmapUniforms;
  private matHeatmapMesh: THREE.Mesh;
  private matBaseTex: THREE.CanvasTexture;
  private sensorGridTex: THREE.CanvasTexture;

  private floorMaterial: THREE.MeshStandardMaterial;
  private matBaseMesh: THREE.Mesh;
  private matBaseMaterial: THREE.MeshStandardMaterial;
  private rimMesh: THREE.Mesh;
  private floorMesh: THREE.Mesh;
  private sensorGridMesh: THREE.Mesh;

  private leftFootGroup: THREE.Group;
  private rightFootGroup: THREE.Group;
  private leftSkeletonGroup: THREE.Group;
  private rightSkeletonGroup: THREE.Group;
  private leftMt1Marker: THREE.Mesh;
  private rightMt1Marker: THREE.Mesh;
  private jointMat: THREE.MeshStandardMaterial;
  private stressJointMat: THREE.MeshStandardMaterial;

  private shearGroup: THREE.Group;
  private shearShaftInst: THREE.InstancedMesh;
  private shearHeadInst: THREE.InstancedMesh;

  private hotspotGroup: THREE.Group;
  private hotspotRingInner: THREE.Mesh;
  private hotspotRingOuter: THREE.Mesh;
  private hotspotBeacon: THREE.Mesh;
  private copLeftMarker: THREE.Group;
  private copRightMarker: THREE.Group;

  // Dynamic 3D CoP Migration Trajectories (full ghost reference + glowing active trail + dots)
  private copTrailGroup: THREE.Group;
  private copLeftGhostLine: THREE.Line;
  private copRightGhostLine: THREE.Line;
  private copLeftActiveLine: THREE.Line;
  private copRightActiveLine: THREE.Line;
  private copLeftDots: THREE.InstancedMesh;
  private copRightDots: THREE.InstancedMesh;

  private inspectTargets: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private lastRaycastMs = 0;
  private isPointerDown = false;
  private pointerDownPos = { x: 0, y: 0 };
  private pinnedProbe: InspectorProbeData | null = null;

  private cameraTransition = {
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
  };

  private calloutAnchors: AnchorDescriptor[] = [];
  private onHoverChange: (probe: InspectorProbeData | null) => void;
  private onPinsUpdate: (pins: ProjectedCalloutPin[]) => void;

  private clock = new THREE.Clock();
  private elapsedTime = 0;
  private frameId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    initialDataset: PiStarDataset,
    initialLayers: SceneLayerState,
    initialTheme: DashboardThemeId,
    initialPalette: HeatmapPaletteId,
    initialScaleMode: PressureScaleMode,
    callbacks: {
      onHoverChange: (probe: InspectorProbeData | null) => void;
      onPinsUpdate: (pins: ProjectedCalloutPin[]) => void;
    }
  ) {
    this.container = container;
    this.dataset = initialDataset;
    this.layers = { ...initialLayers };
    this.themeId = initialTheme;
    this.paletteId = initialPalette;
    this.scaleMode = initialScaleMode;
    this.scaleMaxKpa = PRESSURE_SCALE_CONFIG[initialScaleMode].maxKpa;
    this.onHoverChange = callbacks.onHoverChange;
    this.onPinsUpdate = callbacks.onPinsUpdate;

    this.isSoftwareGl = detectSoftwareWebGL();
    const theme = DASHBOARD_THEMES[initialTheme];

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene & Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme.sceneBgHex);
    this.scene.fog = new THREE.FogExp2(theme.sceneBgHex, 0.072);

    // Studio Environment Reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera positioned at crisp 3/4 dorsal-anterior clinical overview
    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.08, 40);
    this.camera.position.set(1.42, 2.08, -2.42);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.2, -0.05);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 0.85;
    this.controls.maxDistance = 7.5;
    this.controls.minPolarAngle = 0.06;
    this.controls.maxPolarAngle = Math.PI - 0.06;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraTransition.active = false;
    });

    // Balanced 3-Point Warm/Cool Studio Rig + Bottom Podoscope Fill
    const hemi = new THREE.HemisphereLight('#d6e6ff', '#1e293b', 0.92);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff7ed', 2.05);
    keyLight.position.set(2.8, 4.6, -2.2);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 12;
      keyLight.shadow.camera.left = -2.4;
      keyLight.shadow.camera.right = 2.4;
      keyLight.shadow.camera.top = 2.4;
      keyLight.shadow.camera.bottom = -2.4;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#7dd3fc', 0.95);
    fillLight.position.set(-3.2, 2.4, 2.4);
    this.scene.add(fillLight);

    const underLight = new THREE.DirectionalLight('#f8fafc', 1.15);
    underLight.position.set(0.2, -3.5, -0.3);
    this.scene.add(underLight);

    // Calibrated Sensor Mat Base Platform
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.matBaseTex = createSensorMatBaseTexture(maxAniso, theme);
    this.matBaseMaterial = new THREE.MeshStandardMaterial({
      map: this.matBaseTex,
      roughness: 0.72,
      metalness: 0.14,
      transparent: true,
      opacity: 0.96,
    });
    const matGeom = new THREE.BoxGeometry(MAT_WIDTH_WORLD + 0.16, 0.036, MAT_LENGTH_WORLD + 0.16);
    this.matBaseMesh = new THREE.Mesh(matGeom, this.matBaseMaterial);
    this.matBaseMesh.position.set(0, -0.02, 0);
    this.matBaseMesh.receiveShadow = true;
    this.matBaseMesh.userData = { inspectable: true, isMat: true };
    this.scene.add(this.matBaseMesh);

    const rimMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.34,
      metalness: 0.7,
    });
    this.rimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(MAT_WIDTH_WORLD + 0.24, 0.022, MAT_LENGTH_WORLD + 0.24),
      rimMat
    );
    this.rimMesh.position.set(0, -0.034, 0);
    this.scene.add(this.rimMesh);

    this.floorMaterial = new THREE.MeshStandardMaterial({
      color: theme.floorHex,
      roughness: 0.92,
      metalness: 0.04,
    });
    this.floorMesh = new THREE.Mesh(new THREE.CircleGeometry(14, 48), this.floorMaterial);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.052;
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    // Shared Pressure DataTexture & Palette LUT DataTexture
    this.pressureTex = createPressureDataTexture(initialDataset, this.scaleMaxKpa);
    this.paletteLutTex = createPaletteLutTexture(initialPalette);

    // Dedicated Always-Visible Crisp 128x128 Live Plantar Heatmap directly ON the Velostat Mat
    const { material: matHeatMat, uniforms: matHeatUniforms } = createMatHeatmapMaterial(
      this.pressureTex,
      this.paletteLutTex
    );
    this.matHeatmapUniforms = matHeatUniforms;
    this.matHeatmapMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(MAT_WIDTH_WORLD, MAT_LENGTH_WORLD),
      matHeatMat
    );
    this.matHeatmapMesh.rotation.x = -Math.PI / 2;
    this.matHeatmapMesh.position.y = 0.002;
    this.matHeatmapMesh.renderOrder = 1;
    this.scene.add(this.matHeatmapMesh);

    // Toggleable 2D 32x32 Discrete Crossbar Sensor Grid Overlay
    this.sensorGridTex = createSensorGridOverlayTexture(
      initialDataset,
      initialPalette,
      maxAniso,
      this.scaleMaxKpa
    );
    const gridMat = new THREE.MeshBasicMaterial({
      map: this.sensorGridTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.sensorGridMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(MAT_WIDTH_WORLD, MAT_LENGTH_WORLD),
      gridMat
    );
    this.sensorGridMesh.rotation.x = -Math.PI / 2;
    this.sensorGridMesh.position.y = 0.005;
    this.sensorGridMesh.renderOrder = 2;
    this.sensorGridMesh.visible = this.layers.showSensorGrid;
    this.scene.add(this.sensorGridMesh);

    // Sculpted Left & Right Anatomical Feet with Verified Outward Normals + Sole Heatmap
    const { material: footMat, uniforms: footUniforms } = createAnatomicalFootMaterial(
      this.pressureTex,
      this.paletteLutTex
    );
    this.footMaterial = footMat;
    this.footUniforms = footUniforms;
    this.footUniforms.uSkinOpacity.value = this.layers.skinOpacity;
    this.footUniforms.uTissueTint.value.set(theme.isLight ? '#8ca0b8' : '#c8d4e3');

    this.leftFootGroup = createAnatomicalFootShellGroup('left', this.footMaterial);
    this.rightFootGroup = createAnatomicalFootShellGroup('right', this.footMaterial);
    this.scene.add(this.leftFootGroup, this.rightFootGroup);

    // Volumetric Internal Foot Skeletons
    const boneMat = createBoneMaterial();
    this.jointMat = createJointMaterial();
    this.stressJointMat = createStressJointMaterial();

    const leftSkel = createInternalFootSkeleton('left', boneMat, this.jointMat, this.jointMat);
    const rightSkel = createInternalFootSkeleton(
      'right',
      boneMat,
      this.jointMat,
      this.stressJointMat
    );
    this.leftSkeletonGroup = leftSkel.group;
    this.rightSkeletonGroup = rightSkel.group;
    this.leftMt1Marker = leftSkel.mt1JointMarker;
    this.rightMt1Marker = rightSkel.mt1JointMarker;
    this.leftSkeletonGroup.visible = this.layers.showSkeleton;
    this.rightSkeletonGroup.visible = this.layers.showSkeleton;
    this.scene.add(this.leftSkeletonGroup, this.rightSkeletonGroup);

    // 3D Shear / Friction Vector Field Container (pre-allocated zero-GC pool for smooth 20 Hz playback)
    this.shearGroup = new THREE.Group();
    this.shearGroup.visible = this.layers.showShearVectors;

    const shaftGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 1.0, 6);
    shaftGeo.translate(0, 0.5, 0);
    const headGeo = new THREE.ConeGeometry(0.017, 0.048, 8);
    headGeo.translate(0, 0.024, 0);
    const arrowMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.34,
      metalness: 0.12,
      emissive: '#451a03',
      emissiveIntensity: 0.38,
    });
    this.shearShaftInst = new THREE.InstancedMesh(shaftGeo, arrowMat, MAX_SHEAR_ARROWS);
    this.shearHeadInst = new THREE.InstancedMesh(headGeo, arrowMat.clone(), MAX_SHEAR_ARROWS);
    this.shearShaftInst.frustumCulled = false;
    this.shearHeadInst.frustumCulled = false;
    this.shearShaftInst.renderOrder = 5;
    this.shearHeadInst.renderOrder = 5;
    this.shearShaftInst.count = 0;
    this.shearHeadInst.count = 0;
    this.shearGroup.add(this.shearShaftInst, this.shearHeadInst);
    this.scene.add(this.shearGroup);

    // Pulsing 3D Ulcer Hotspot Marker
    this.hotspotGroup = new THREE.Group();
    const ringMatInner = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMatOuter = new THREE.MeshBasicMaterial({
      color: '#f87171',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.hotspotRingInner = new THREE.Mesh(new THREE.RingGeometry(0.068, 0.098, 36), ringMatInner);
    this.hotspotRingInner.rotation.x = -Math.PI / 2;
    this.hotspotRingInner.renderOrder = 6;

    this.hotspotRingOuter = new THREE.Mesh(new THREE.RingGeometry(0.118, 0.145, 36), ringMatOuter);
    this.hotspotRingOuter.rotation.x = -Math.PI / 2;
    this.hotspotRingOuter.renderOrder = 6;

    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    this.hotspotBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.4, 8), beaconMat);
    this.hotspotBeacon.position.y = 0.2;
    this.hotspotBeacon.renderOrder = 6;

    this.hotspotGroup.add(this.hotspotRingInner, this.hotspotRingOuter, this.hotspotBeacon);
    this.scene.add(this.hotspotGroup);

    // Bilateral CoP Crosshairs (glowing white + subtle inner disc)
    this.copLeftMarker = this.createCopMarker('#38bdf8');
    this.copRightMarker = this.createCopMarker('#fb7185');
    this.scene.add(this.copLeftMarker, this.copRightMarker);

    // 3D CoP Migration Trails (ghost full-cycle envelope + bright active progression ribbon + dots)
    this.copTrailGroup = new THREE.Group();
    this.copTrailGroup.visible = this.layers.showCopTrail;

    const makeTrailLine = (colorHex: string, opacity: number, renderOrder: number) => {
      const geo = new THREE.BufferGeometry();
      const positions = new Float32Array(MAX_TRAIL_POINTS * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setDrawRange(0, 0);
      const mat = new THREE.LineBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity,
        depthTest: false,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = renderOrder;
      line.frustumCulled = false;
      return line;
    };

    this.copLeftGhostLine = makeTrailLine('#38bdf8', 0.34, 6);
    this.copRightGhostLine = makeTrailLine('#fb7185', 0.34, 6);
    this.copLeftActiveLine = makeTrailLine('#7dd3fc', 0.96, 7);
    this.copRightActiveLine = makeTrailLine('#fda4af', 0.96, 7);

    const dotGeo = new THREE.SphereGeometry(0.011, 10, 8);
    const leftDotMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
    });
    const rightDotMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
    });
    this.copLeftDots = new THREE.InstancedMesh(dotGeo, leftDotMat, MAX_TRAIL_POINTS);
    this.copRightDots = new THREE.InstancedMesh(dotGeo, rightDotMat, MAX_TRAIL_POINTS);
    this.copLeftDots.frustumCulled = false;
    this.copRightDots.frustumCulled = false;
    this.copLeftDots.renderOrder = 7;
    this.copRightDots.renderOrder = 7;
    this.copLeftDots.count = 0;
    this.copRightDots.count = 0;

    this.copTrailGroup.add(
      this.copLeftGhostLine,
      this.copRightGhostLine,
      this.copLeftActiveLine,
      this.copRightActiveLine,
      this.copLeftDots,
      this.copRightDots
    );
    this.scene.add(this.copTrailGroup);

    this.inspectTargets = [
      ...this.leftFootGroup.children,
      ...this.rightFootGroup.children,
      this.matBaseMesh,
    ];

    this.rebuildDataVisuals(initialDataset);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.clock.start();
    this.tick();
  }

  private createCopMarker(accentHex: string): THREE.Group {
    const g = new THREE.Group();
    const whiteMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const accentMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.036, 0.052, 24), whiteMat);
    ring.rotation.x = -Math.PI / 2;
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16), accentMat);
    core.rotation.x = -Math.PI / 2;
    const bar1 = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.01), whiteMat);
    bar1.rotation.x = -Math.PI / 2;
    const bar2 = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.13), whiteMat);
    bar2.rotation.x = -Math.PI / 2;
    g.add(ring, core, bar1, bar2);
    g.position.y = 0.013;
    g.renderOrder = 8;
    return g;
  }

  public setDataset(next: PiStarDataset, frameIndex: number | null = null): void {
    this.dataset = next;
    this.activeFrameIndex = frameIndex;
    this.liveFrame = null;
    this.rebuildCopTrailGeometry(next);
    this.applyActiveState();
    this.pinnedProbe = null;
    this.onHoverChange(null);
  }

  public setFrameIndex(frameIndex: number | null): void {
    this.liveFrame = null;
    const clamped =
      frameIndex === null || !this.dataset.frames.length
        ? null
        : Math.max(0, Math.min(this.dataset.frames.length - 1, frameIndex));
    if (this.activeFrameIndex === clamped) return;
    this.activeFrameIndex = clamped;
    this.applyActiveState();
  }

  /**
   * Push a live 20 Hz streaming frame directly onto the 3D foot twin, sensor mat heatmap,
   * shear vectors, and live CoP trail with zero Three.js object churn.
   */
  public setLiveFrame(
    frame: TimeSeriesFrame | null,
    liveTrail?: Array<{ left: { x: number; z: number }; right: { x: number; z: number } }>
  ): void {
    this.liveFrame = frame;
    if (!frame) {
      this.rebuildCopTrailGeometry(this.dataset);
      this.applyActiveState();
      return;
    }

    if (liveTrail) {
      const count = Math.min(MAX_TRAIL_POINTS, liveTrail.length);
      this.copLeftGhostLine.geometry.setDrawRange(0, 0);
      this.copRightGhostLine.geometry.setDrawRange(0, 0);

      const leftAttr = this.copLeftActiveLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const rightAttr = this.copRightActiveLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const lArr = leftAttr.array as Float32Array;
      const rArr = rightAttr.array as Float32Array;
      let dotIdx = 0;
      _quat.identity();
      _vec3Scale.set(1, 0.35, 1);

      for (let i = 0; i < count; i++) {
        const lp = liveTrail[i].left;
        const rp = liveTrail[i].right;
        lArr[i * 3] = lp.x * MM_TO_WORLD;
        lArr[i * 3 + 1] = 0.012;
        lArr[i * 3 + 2] = lp.z * MM_TO_WORLD;
        rArr[i * 3] = rp.x * MM_TO_WORLD;
        rArr[i * 3 + 1] = 0.012;
        rArr[i * 3 + 2] = rp.z * MM_TO_WORLD;

        if (i % 2 === 0) {
          _vec3B.set(lp.x * MM_TO_WORLD, 0.012, lp.z * MM_TO_WORLD);
          _mat4.compose(_vec3B, _quat, _vec3Scale);
          this.copLeftDots.setMatrixAt(dotIdx, _mat4);
          _vec3B.set(rp.x * MM_TO_WORLD, 0.012, rp.z * MM_TO_WORLD);
          _mat4.compose(_vec3B, _quat, _vec3Scale);
          this.copRightDots.setMatrixAt(dotIdx, _mat4);
          dotIdx++;
        }
      }
      leftAttr.needsUpdate = true;
      rightAttr.needsUpdate = true;
      this.copLeftActiveLine.geometry.setDrawRange(0, count);
      this.copRightActiveLine.geometry.setDrawRange(0, count);
      this.copLeftDots.count = dotIdx;
      this.copRightDots.count = dotIdx;
      this.copLeftDots.instanceMatrix.needsUpdate = true;
      this.copRightDots.instanceMatrix.needsUpdate = true;
    }

    this.applyActiveState();
  }

  public setLayers(next: SceneLayerState): void {
    const gridJustEnabled = !this.layers.showSensorGrid && next.showSensorGrid;
    this.layers = { ...next };
    this.footUniforms.uSkinOpacity.value = next.skinOpacity;
    this.leftSkeletonGroup.visible = next.showSkeleton;
    this.rightSkeletonGroup.visible = next.showSkeleton;
    this.shearGroup.visible = next.showShearVectors;
    this.sensorGridMesh.visible = next.showSensorGrid;
    this.copTrailGroup.visible = next.showCopTrail;
    if (gridJustEnabled) {
      const activeFrame =
        this.activeFrameIndex !== null ? this.dataset.frames[this.activeFrameIndex] : null;
      if (activeFrame) {
        updateSensorGridOverlayFromGrid32(
          this.sensorGridTex,
          activeFrame.rawGrid32,
          this.paletteId,
          this.scaleMaxKpa
        );
      } else {
        updateSensorGridOverlayTexture(
          this.sensorGridTex,
          this.dataset,
          this.paletteId,
          this.scaleMaxKpa
        );
      }
    }
  }

  public setTheme(themeId: DashboardThemeId): void {
    if (this.themeId === themeId) return;
    this.themeId = themeId;
    const theme = DASHBOARD_THEMES[themeId];
    this.scene.background = new THREE.Color(theme.sceneBgHex);
    this.scene.fog = new THREE.FogExp2(theme.sceneBgHex, 0.072);
    this.floorMaterial.color.set(theme.floorHex);
    this.footUniforms.uTissueTint.value.set(theme.isLight ? '#8ca0b8' : '#c8d4e3');
    updateSensorMatBaseTexture(this.matBaseTex, theme);
  }

  public setPalette(paletteId: HeatmapPaletteId): void {
    if (this.paletteId === paletteId) return;
    this.paletteId = paletteId;
    updatePaletteLutTexture(this.paletteLutTex, paletteId);
    const activeFrame =
      this.activeFrameIndex !== null ? this.dataset.frames[this.activeFrameIndex] : null;
    if (activeFrame) {
      updateSensorGridOverlayFromGrid32(
        this.sensorGridTex,
        activeFrame.rawGrid32,
        paletteId,
        this.scaleMaxKpa
      );
    } else {
      updateSensorGridOverlayTexture(this.sensorGridTex, this.dataset, paletteId, this.scaleMaxKpa);
    }
  }

  public setScaleMode(scaleMode: PressureScaleMode): void {
    if (this.scaleMode === scaleMode) return;
    this.scaleMode = scaleMode;
    this.scaleMaxKpa = PRESSURE_SCALE_CONFIG[scaleMode].maxKpa;
    this.applyActiveState();
  }

  public setCameraPreset(preset: CameraPresetId): void {
    const hs = this.dataset.metrics.hotspot;
    const hsX = hs.xMm * MM_TO_WORLD;
    const hsZ = hs.zMm * MM_TO_WORLD;

    switch (preset) {
      case 'overview':
        this.cameraTransition.targetPos.set(1.42, 2.08, -2.42);
        this.cameraTransition.targetLook.set(0.0, 0.2, -0.05);
        break;
      case 'plantar':
        this.cameraTransition.targetPos.set(0.0, -3.28, -0.22);
        this.cameraTransition.targetLook.set(0.0, 0.0, -0.05);
        break;
      case 'hotspot': {
        const sideSign = hs.side === 'right' ? 1 : -1;
        this.cameraTransition.targetPos.set(hsX - sideSign * 0.54, 0.44, hsZ - 0.72);
        this.cameraTransition.targetLook.set(hsX, 0.08, hsZ);
        break;
      }
      case 'medial':
        this.cameraTransition.targetPos.set(-1.92, 0.4, -0.18);
        this.cameraTransition.targetLook.set(0.42, 0.22, -0.08);
        break;
    }
    this.cameraTransition.active = true;
  }

  public captureSnapshotDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  /**
   * Capture BOTH the clinician's live 3D perspective canvas AND a clean bottom-up
   * 3D Plantar Sole Heatmap view for structured diagnostic PDF export without flicker.
   */
  public captureMultiViewSnapshots(): { currentView: string; plantarView: string } {
    this.renderer.render(this.scene, this.camera);
    const currentView = this.renderer.domElement.toDataURL('image/png');

    // Save current camera & visibility state
    const prevPos = this.camera.position.clone();
    const prevTarget = this.controls.target.clone();
    const prevQuat = this.camera.quaternion.clone();
    const prevMatVis = this.matBaseMesh.visible;
    const prevRimVis = this.rimMesh.visible;
    const prevFloorVis = this.floorMesh.visible;
    const prevMatHeatVis = this.matHeatmapMesh.visible;

    // Position temporarily for clean podoscopic plantar sole capture
    this.camera.position.set(0.0, -3.26, -0.2);
    this.camera.lookAt(0.0, 0.0, -0.05);
    this.camera.updateMatrixWorld();
    this.matBaseMesh.visible = false;
    this.rimMesh.visible = false;
    this.floorMesh.visible = false;
    this.matHeatmapMesh.visible = false;

    this.renderer.render(this.scene, this.camera);
    const plantarView = this.renderer.domElement.toDataURL('image/png');

    // Restore exact clinician state immediately
    this.camera.position.copy(prevPos);
    this.camera.quaternion.copy(prevQuat);
    this.controls.target.copy(prevTarget);
    this.camera.updateMatrixWorld();
    this.matBaseMesh.visible = prevMatVis;
    this.rimMesh.visible = prevRimVis;
    this.floorMesh.visible = prevFloorVis;
    this.matHeatmapMesh.visible = prevMatHeatVis;
    this.renderer.render(this.scene, this.camera);

    return { currentView, plantarView };
  }

  private rebuildDataVisuals(dataset: PiStarDataset): void {
    this.rebuildCopTrailGeometry(dataset);
    this.applyActiveState();
  }

  private rebuildCopTrailGeometry(dataset: PiStarDataset): void {
    const frames = dataset.frames;
    const count = Math.min(MAX_TRAIL_POINTS, frames.length);

    const fillLine = (line: THREE.Line, side: 'left' | 'right', yOffset: number) => {
      const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const pt = side === 'left' ? frames[i].leftCopMm : frames[i].rightCopMm;
        arr[i * 3] = pt.x * MM_TO_WORLD;
        arr[i * 3 + 1] = yOffset;
        arr[i * 3 + 2] = pt.z * MM_TO_WORLD;
      }
      attr.needsUpdate = true;
      line.geometry.setDrawRange(0, count);
    };

    fillLine(this.copLeftGhostLine, 'left', 0.01);
    fillLine(this.copRightGhostLine, 'right', 0.01);
    fillLine(this.copLeftActiveLine, 'left', 0.012);
    fillLine(this.copRightActiveLine, 'right', 0.012);

    // Pre-populate breadcrumb dots along CoP trajectory (every 3rd frame)
    let leftDotIdx = 0;
    let rightDotIdx = 0;
    _quat.identity();
    for (let i = 0; i < count; i += 2) {
      const lp = frames[i].leftCopMm;
      const rp = frames[i].rightCopMm;
      _vec3Scale.set(1, 0.35, 1);

      _vec3B.set(lp.x * MM_TO_WORLD, 0.012, lp.z * MM_TO_WORLD);
      _mat4.compose(_vec3B, _quat, _vec3Scale);
      this.copLeftDots.setMatrixAt(leftDotIdx++, _mat4);

      _vec3B.set(rp.x * MM_TO_WORLD, 0.012, rp.z * MM_TO_WORLD);
      _mat4.compose(_vec3B, _quat, _vec3Scale);
      this.copRightDots.setMatrixAt(rightDotIdx++, _mat4);
    }
    this.copLeftDots.instanceMatrix.needsUpdate = true;
    this.copRightDots.instanceMatrix.needsUpdate = true;
  }

  private applyActiveState(): void {
    const dataset = this.dataset;
    const frame =
      this.liveFrame ??
      (this.activeFrameIndex !== null && dataset.frames[this.activeFrameIndex]
        ? dataset.frames[this.activeFrameIndex]
        : null);

    if (frame) {
      updatePressureDataTextureFromGrids(
        this.pressureTex,
        frame.upsampledGrid128,
        frame.shearMag128,
        this.scaleMaxKpa
      );
      if (this.layers.showSensorGrid) {
        updateSensorGridOverlayFromGrid32(
          this.sensorGridTex,
          frame.rawGrid32,
          this.paletteId,
          this.scaleMaxKpa
        );
      }
    } else {
      updatePressureDataTexture(this.pressureTex, dataset, this.scaleMaxKpa);
      updateSensorGridOverlayTexture(
        this.sensorGridTex,
        dataset,
        this.paletteId,
        this.scaleMaxKpa
      );
    }

    const leftPeak = frame ? frame.leftPeakKpa : dataset.metrics.left.regionsKpa.mt1;
    const rightPeak = frame ? frame.rightPeakKpa : dataset.metrics.right.regionsKpa.mt1;
    this.leftMt1Marker.material = leftPeak >= 75 ? this.stressJointMat : this.jointMat;
    this.rightMt1Marker.material = rightPeak >= 75 ? this.stressJointMat : this.jointMat;

    const leftCop = frame ? frame.leftCopMm : dataset.metrics.left.copMm;
    const rightCop = frame ? frame.rightCopMm : dataset.metrics.right.copMm;
    this.copLeftMarker.visible = !frame || frame.leftPeakKpa >= 4.0;
    this.copRightMarker.visible = !frame || frame.rightPeakKpa >= 4.0;
    this.copLeftMarker.position.set(leftCop.x * MM_TO_WORLD, 0.013, leftCop.z * MM_TO_WORLD);
    this.copRightMarker.position.set(rightCop.x * MM_TO_WORLD, 0.013, rightCop.z * MM_TO_WORLD);

    // Update CoP active trail progression range (only when using dataset frames, not live stream)
    if (!this.liveFrame) {
      const totalFrames = Math.min(MAX_TRAIL_POINTS, dataset.frames.length);
      const activeCount = frame ? Math.min(totalFrames, frame.index + 1) : totalFrames;
      this.copLeftActiveLine.geometry.setDrawRange(0, activeCount);
      this.copRightActiveLine.geometry.setDrawRange(0, activeCount);
      const activeDotCount = Math.ceil(activeCount / 2);
      this.copLeftDots.count = activeDotCount;
      this.copRightDots.count = activeDotCount;
    }

    const hs = frame ? frame.hotspot : dataset.metrics.hotspot;
    const hsX = hs.xMm * MM_TO_WORLD;
    const hsZ = hs.zMm * MM_TO_WORLD;
    this.hotspotGroup.position.set(hsX, 0.007, hsZ);
    this.hotspotGroup.visible = hs.peakPressureKpa >= 55;

    const ringColor = hs.peakPressureKpa >= 75 ? '#ef4444' : '#f59e0b';
    (this.hotspotRingInner.material as THREE.MeshBasicMaterial).color.set(ringColor);
    (this.hotspotRingOuter.material as THREE.MeshBasicMaterial).color.set(ringColor);
    (this.hotspotBeacon.material as THREE.MeshBasicMaterial).color.set(ringColor);

    this.updateShearArrowsPool(frame ? frame.shearVectors : dataset.shearVectors);

    this.calloutAnchors = [
      {
        id: 'hotspot',
        label: frame ? `${hs.landmark} (${frame.phaseLabel})` : hs.landmark,
        detail: `${hs.peakPressureKpa.toFixed(1)} kPa · ${hs.peakShearNcm2.toFixed(1)} N/cm²`,
        severity:
          hs.peakPressureKpa >= 75 ? 'high' : hs.peakPressureKpa >= 55 ? 'elevated' : 'normal',
        worldPos: new THREE.Vector3(hsX, 0.34, hsZ),
      },
      {
        id: 'left-heel',
        label: 'Left Calcaneus',
        detail: `${dataset.metrics.left.regionsKpa.heel.toFixed(1)} kPa`,
        severity: dataset.metrics.left.regionsKpa.heel >= 75 ? 'high' : 'normal',
        worldPos: new THREE.Vector3(FOOT_CENTER_X_LEFT, 0.28, 0.85),
      },
      {
        id: 'right-arch',
        label: 'Medial Longitudinal Arch',
        detail: `${dataset.metrics.right.archType.split(' ')[0]} · AI ${dataset.metrics.right.archIndex.toFixed(2)}`,
        severity: 'normal',
        worldPos: new THREE.Vector3(FOOT_CENTER_X_RIGHT - 0.18, 0.25, 0.22),
      },
      {
        id: 'left-hallux',
        label: 'Left Hallux',
        detail: `${dataset.metrics.left.regionsKpa.hallux.toFixed(1)} kPa`,
        severity: 'normal',
        worldPos: new THREE.Vector3(FOOT_CENTER_X_LEFT + 0.25, 0.16, -1.04),
      },
    ];
  }

  private updateShearArrowsPool(vectors: ShearVector[]): void {
    const count = Math.min(MAX_SHEAR_ARROWS, vectors.length);
    this.shearShaftInst.count = count;
    this.shearHeadInst.count = count;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const v = vectors[i];
      const wx = v.xMm * MM_TO_WORLD;
      const wz = v.zMm * MM_TO_WORLD;
      const len = Math.min(0.15, 0.045 + v.mag * 0.014);

      _vec3A.set(v.vx, 0, v.vz).normalize();
      _quat.setFromUnitVectors(_vec3Up, _vec3A);

      _vec3B.set(wx, 0.014, wz);
      _vec3Scale.set(1, len, 1);
      _mat4.compose(_vec3B, _quat, _vec3Scale);
      this.shearShaftInst.setMatrixAt(i, _mat4);

      _vec3B.set(wx + _vec3A.x * len, 0.014, wz + _vec3A.z * len);
      _vec3Scale.set(1, 1, 1);
      _mat4.compose(_vec3B, _quat, _vec3Scale);
      this.shearHeadInst.setMatrixAt(i, _mat4);

      const t = Math.min(1, Math.max(0, (v.mag - 1.5) / 5.5));
      if (t < 0.5) _color.lerpColors(_cAmber, _cOrange, t * 2);
      else _color.lerpColors(_cOrange, _cCrimson, (t - 0.5) * 2);

      this.shearShaftInst.setColorAt(i, _color);
      this.shearHeadInst.setColorAt(i, _color);
    }

    this.shearShaftInst.instanceMatrix.needsUpdate = true;
    this.shearHeadInst.instanceMatrix.needsUpdate = true;
    if (this.shearShaftInst.instanceColor) this.shearShaftInst.instanceColor.needsUpdate = true;
    if (this.shearHeadInst.instanceColor) this.shearHeadInst.instanceColor.needsUpdate = true;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.isPointerDown = true;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent) => {
    if (!this.isPointerDown) return;
    this.isPointerDown = false;
    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (dist < 5) {
      const hit = this.raycastProbe(e, true);
      this.pinnedProbe = hit;
      this.onHoverChange(hit);
    }
  };

  private handlePointerLeave = () => {
    if (!this.pinnedProbe) this.onHoverChange(null);
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (this.isPointerDown || this.pinnedProbe) return;
    const now = performance.now();
    if (now - this.lastRaycastMs < 40) return;
    this.lastRaycastMs = now;
    this.onHoverChange(this.raycastProbe(e, false));
  };

  private raycastProbe(e: PointerEvent, pinned: boolean): InspectorProbeData | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(_mouseNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.inspectTargets, false);
    if (!hits.length) return null;

    const hit = hits[0];
    const xMm = hit.point.x / MM_TO_WORLD;
    const zMm = hit.point.z / MM_TO_WORLD;
    if (Math.abs(xMm) > 130 || Math.abs(zMm) > 140) return null;

    const sample = this.liveFrame
      ? samplePlantarAtMm(
          {
            ...this.dataset,
            upsampledGrid128: this.liveFrame.upsampledGrid128,
            shearMag128: this.liveFrame.shearMag128,
          },
          xMm,
          zMm,
          null
        )
      : samplePlantarAtMm(this.dataset, xMm, zMm, this.activeFrameIndex);
    return {
      screenX: e.clientX - rect.left,
      screenY: e.clientY - rect.top,
      xMm: Number(xMm.toFixed(1)),
      zMm: Number(zMm.toFixed(1)),
      pressureKpa: sample.pressureKpa,
      shearNcm2: sample.shearNcm2,
      side: sample.side,
      landmark: sample.landmark,
      pinned,
    };
  }

  public clearPinnedProbe(): void {
    this.pinnedProbe = null;
    this.onHoverChange(null);
  }

  private projectCalloutPins(): void {
    if (!this.layers.showCalloutPins) {
      this.onPinsUpdate([]);
      return;
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const out: ProjectedCalloutPin[] = [];

    for (const anchor of this.calloutAnchors) {
      _vec3A.copy(anchor.worldPos).project(this.camera);
      const inFront = _vec3A.z > -1 && _vec3A.z < 1;
      const sx = ((_vec3A.x + 1) * 0.5) * w;
      const sy = ((-_vec3A.y + 1) * 0.5) * h;
      const inBounds = sx > 24 && sx < w - 24 && sy > 24 && sy < h - 24;

      out.push({
        id: anchor.id,
        label: anchor.label,
        detail: anchor.detail,
        severity: anchor.severity,
        screenX: sx,
        screenY: sy,
        visible: inFront && inBounds,
      });
    }

    this.onPinsUpdate(out);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsedTime += dt;
    this.footUniforms.uTime.value = this.elapsedTime;
    this.matHeatmapUniforms.uTime.value = this.elapsedTime;

    if (this.cameraTransition.active) {
      const lambda = 6.2;
      this.camera.position.x = THREE.MathUtils.damp(
        this.camera.position.x,
        this.cameraTransition.targetPos.x,
        lambda,
        dt
      );
      this.camera.position.y = THREE.MathUtils.damp(
        this.camera.position.y,
        this.cameraTransition.targetPos.y,
        lambda,
        dt
      );
      this.camera.position.z = THREE.MathUtils.damp(
        this.camera.position.z,
        this.cameraTransition.targetPos.z,
        lambda,
        dt
      );

      this.controls.target.x = THREE.MathUtils.damp(
        this.controls.target.x,
        this.cameraTransition.targetLook.x,
        lambda,
        dt
      );
      this.controls.target.y = THREE.MathUtils.damp(
        this.controls.target.y,
        this.cameraTransition.targetLook.y,
        lambda,
        dt
      );
      this.controls.target.z = THREE.MathUtils.damp(
        this.controls.target.z,
        this.cameraTransition.targetLook.z,
        lambda,
        dt
      );

      if (
        this.camera.position.distanceTo(this.cameraTransition.targetPos) < 0.012 &&
        this.controls.target.distanceTo(this.cameraTransition.targetLook) < 0.012
      ) {
        this.camera.position.copy(this.cameraTransition.targetPos);
        this.controls.target.copy(this.cameraTransition.targetLook);
        this.cameraTransition.active = false;
      }
    }

    // When inspecting from underneath (Plantar Sole Heatmap), hide the solid mat slab & floor
    // so both glowing plantar soles + mat heatmap shine through with crystal clarity!
    const lookingFromBelow = this.camera.position.y < -0.04;
    this.matBaseMesh.visible = !lookingFromBelow;
    this.rimMesh.visible = !lookingFromBelow;
    this.floorMesh.visible = !lookingFromBelow;
    // Also hide the separate mat heatmap plane when underneath so the 3D foot sole heatmap takes center stage cleanly without double-layering
    this.matHeatmapMesh.visible = !lookingFromBelow;

    if (this.hotspotGroup.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 3.2);
      this.hotspotRingOuter.scale.setScalar(0.92 + pulse * 0.42);
      (this.hotspotRingOuter.material as THREE.MeshBasicMaterial).opacity =
        0.72 * (1 - pulse * 0.65);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.projectCalloutPins();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);

    this.controls.dispose();
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
    this.pressureTex.dispose();
    this.paletteLutTex.dispose();
    this.matBaseTex.dispose();
    this.sensorGridTex.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
