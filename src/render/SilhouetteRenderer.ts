import * as THREE from 'three';
import { clamp, degToRad } from '../core/geo';
import type { DemoTheme, TerrainMeshData } from '../core/types';
import {
  DEMO_SKY_FRAGMENT,
  DEMO_SKY_VERTEX,
  DEMO_TERRAIN_FRAGMENT,
  DEMO_TERRAIN_VERTEX,
  SILHOUETTE_FRAGMENT,
  SILHOUETTE_VERTEX,
  TERRAIN_MASK_FRAGMENT,
  TERRAIN_MASK_VERTEX,
} from './ridgeShader';

export interface CameraPose {
  /** Preferred in AR mode: exact world-space camera quaternion (avoids Euler round-trip) */
  quaternion?: THREE.Quaternion;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  vFovDeg: number;
}

export interface ScreenProjection {
  x: number;
  y: number;
  inFront: boolean;
  ndcX: number;
  ndcY: number;
}

export class SilhouetteRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly maskScene: THREE.Scene;
  private readonly maskMaterial: THREE.ShaderMaterial;

  private readonly demoSkyScene: THREE.Scene;
  private readonly demoSkyMaterial: THREE.ShaderMaterial;

  private readonly demoTerrainScene: THREE.Scene;
  private readonly demoTerrainMaterial: THREE.ShaderMaterial;

  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadMaterial: THREE.ShaderMaterial;

  private renderTarget: THREE.WebGLRenderTarget;
  private sharedGeometry: THREE.BufferGeometry | null = null;
  private maskMesh: THREE.Mesh | null = null;
  private demoTerrainMesh: THREE.Mesh | null = null;

  private cssWidth = 1;
  private cssHeight = 1;
  private demoBackdrop = false;
  private readonly defaultSunDir = new THREE.Vector3(-0.62, 0.48, -0.62).normalize();
  private readonly scratchVec = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3(0, 0, -1);
  private readonly camRight = new THREE.Vector3(1, 0, 0);
  private readonly camUp = new THREE.Vector3(0, 1, 0);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
    });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.camera = new THREE.PerspectiveCamera(60, 1, 15, 220_000);
    this.camera.rotation.order = 'YXZ';

    this.maskScene = new THREE.Scene();
    this.maskMaterial = new THREE.ShaderMaterial({
      vertexShader: TERRAIN_MASK_VERTEX,
      fragmentShader: TERRAIN_MASK_FRAGMENT,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });

    this.renderTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.demoSkyScene = new THREE.Scene();
    this.demoSkyMaterial = new THREE.ShaderMaterial({
      vertexShader: DEMO_SKY_VERTEX,
      fragmentShader: DEMO_SKY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uCamForward: { value: new THREE.Vector3(0, 0, -1) },
        uCamRight: { value: new THREE.Vector3(1, 0, 0) },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
        uTanHalfVFov: { value: Math.tan(degToRad(30)) },
        uAspect: { value: 1 },
        uSunDir: { value: this.defaultSunDir.clone() },
        uTheme: { value: 0.0 },
      },
    });
    const skyQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.demoSkyMaterial);
    skyQuad.frustumCulled = false;
    this.demoSkyScene.add(skyQuad);

    this.demoTerrainScene = new THREE.Scene();
    this.demoTerrainMaterial = new THREE.ShaderMaterial({
      vertexShader: DEMO_TERRAIN_VERTEX,
      fragmentShader: DEMO_TERRAIN_FRAGMENT,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
      uniforms: {
        uSunDir: { value: this.defaultSunDir.clone() },
        uSnowlineM: { value: 2600.0 },
        uMinElevM: { value: 400.0 },
        uMaxElevM: { value: 4200.0 },
        uTheme: { value: 0.0 },
      },
    });

    this.quadScene = new THREE.Scene();
    this.quadMaterial = new THREE.ShaderMaterial({
      vertexShader: SILHOUETTE_VERTEX,
      fragmentShader: SILHOUETTE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tMask: { value: this.renderTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1, 1) },
        uRidgeOpacity: { value: 0.9 },
        uDemoBackdrop: { value: 0.0 },
        uTheme: { value: 0.0 },
        uDragVeil: { value: 0.0 },
        uCamForward: { value: new THREE.Vector3(0, 0, -1) },
        uCamRight: { value: new THREE.Vector3(1, 0, 0) },
        uCamUp: { value: new THREE.Vector3(0, 1, 0) },
        uTanHalfVFov: { value: Math.tan(degToRad(30)) },
        uAspect: { value: 1 },
      },
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.quadMaterial);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.cssWidth = w;
    this.cssHeight = h;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    const rtW = Math.max(1, Math.round(w * dpr));
    const rtH = Math.max(1, Math.round(h * dpr));
    this.renderTarget.setSize(rtW, rtH);
    this.quadMaterial.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);

    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.demoSkyMaterial.uniforms.uAspect.value = aspect;
    this.quadMaterial.uniforms.uAspect.value = aspect;
  }

  setTerrainMesh(meshData: TerrainMeshData, observerLat = 45): void {
    if (this.maskMesh) {
      this.maskScene.remove(this.maskMesh);
      this.maskMesh = null;
    }
    if (this.demoTerrainMesh) {
      this.demoTerrainScene.remove(this.demoTerrainMesh);
      this.demoTerrainMesh = null;
    }
    if (this.sharedGeometry) {
      this.sharedGeometry.dispose();
      this.sharedGeometry = null;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(meshData.positions, 3),
    );
    geometry.setAttribute(
      'aNormal',
      new THREE.BufferAttribute(meshData.normals, 3),
    );
    geometry.setAttribute(
      'aElev',
      new THREE.BufferAttribute(meshData.elevations, 1),
    );
    geometry.setAttribute('aDist', new THREE.BufferAttribute(meshData.dists, 1));
    geometry.setAttribute(
      'aShade',
      new THREE.BufferAttribute(meshData.shades, 1),
    );
    geometry.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
    geometry.computeBoundingSphere();
    this.sharedGeometry = geometry;

    // Derive adaptive elevation range & latitude-aware snowline for Demo View
    let minE = Infinity;
    let maxE = -Infinity;
    const elevs = meshData.elevations;
    for (let i = 0; i < elevs.length; i += 4) {
      const e = elevs[i];
      if (e < minE) minE = e;
      if (e > maxE) maxE = e;
    }
    if (!Number.isFinite(minE) || !Number.isFinite(maxE)) {
      minE = 0;
      maxE = 3000;
    }
    const latSnowline = clamp(5400 - Math.abs(observerLat) * 75, 1100, 4400);
    const adaptiveSnowline = Math.min(
      latSnowline,
      minE + Math.max(450, (maxE - minE) * 0.72),
    );

    this.demoTerrainMaterial.uniforms.uMinElevM.value = minE;
    this.demoTerrainMaterial.uniforms.uMaxElevM.value = Math.max(maxE, minE + 400);
    this.demoTerrainMaterial.uniforms.uSnowlineM.value = adaptiveSnowline;

    this.maskMesh = new THREE.Mesh(geometry, this.maskMaterial);
    this.maskMesh.frustumCulled = false;
    this.maskScene.add(this.maskMesh);

    this.demoTerrainMesh = new THREE.Mesh(geometry, this.demoTerrainMaterial);
    this.demoTerrainMesh.frustumCulled = false;
    this.demoTerrainScene.add(this.demoTerrainMesh);
  }

  updateCamera(pose: CameraPose): void {
    if (Math.abs(this.camera.fov - pose.vFovDeg) > 0.01) {
      this.camera.fov = pose.vFovDeg;
      this.camera.updateProjectionMatrix();
    }

    if (pose.quaternion) {
      this.camera.quaternion.copy(pose.quaternion);
    } else {
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(
        degToRad(pose.pitchDeg),
        degToRad(-pose.yawDeg),
        degToRad(pose.rollDeg),
      );
    }
    this.camera.updateMatrixWorld(true);

    // Update exact world-space camera basis vectors for sky/horizon shaders
    this.camForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.camRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const tanHalfVFov = Math.tan(degToRad(pose.vFovDeg) * 0.5);

    this.demoSkyMaterial.uniforms.uCamForward.value.copy(this.camForward);
    this.demoSkyMaterial.uniforms.uCamRight.value.copy(this.camRight);
    this.demoSkyMaterial.uniforms.uCamUp.value.copy(this.camUp);
    this.demoSkyMaterial.uniforms.uTanHalfVFov.value = tanHalfVFov;

    this.quadMaterial.uniforms.uCamForward.value.copy(this.camForward);
    this.quadMaterial.uniforms.uCamRight.value.copy(this.camRight);
    this.quadMaterial.uniforms.uCamUp.value.copy(this.camUp);
    this.quadMaterial.uniforms.uTanHalfVFov.value = tanHalfVFov;
  }

  setStyle(opts: {
    ridgeOpacity: number;
    demoBackdrop: boolean;
    demoTheme: DemoTheme;
    dragVeil: number;
    sunDir?: { x: number; y: number; z: number } | null;
  }): void {
    this.demoBackdrop = opts.demoBackdrop;
    const themeVal = opts.demoTheme === 'topo' ? 1.0 : 0.0;

    this.quadMaterial.uniforms.uRidgeOpacity.value = opts.ridgeOpacity;
    this.quadMaterial.uniforms.uDemoBackdrop.value = opts.demoBackdrop ? 1.0 : 0.0;
    this.quadMaterial.uniforms.uTheme.value = themeVal;
    this.quadMaterial.uniforms.uDragVeil.value = opts.dragVeil;

    this.demoSkyMaterial.uniforms.uTheme.value = themeVal;
    this.demoTerrainMaterial.uniforms.uTheme.value = themeVal;

    if (opts.sunDir) {
      this.scratchVec.set(opts.sunDir.x, opts.sunDir.y, opts.sunDir.z).normalize();
      if (this.scratchVec.y > 0.22) {
        this.demoSkyMaterial.uniforms.uSunDir.value.copy(this.scratchVec);
        this.demoTerrainMaterial.uniforms.uSunDir.value.copy(this.scratchVec);
      } else {
        this.demoSkyMaterial.uniforms.uSunDir.value.copy(this.defaultSunDir);
        this.demoTerrainMaterial.uniforms.uSunDir.value.copy(this.defaultSunDir);
      }
    } else {
      this.demoSkyMaterial.uniforms.uSunDir.value.copy(this.defaultSunDir);
      this.demoTerrainMaterial.uniforms.uSunDir.value.copy(this.defaultSunDir);
    }
  }

  render(): void {
    // Pass 1: Render log-distance mask offscreen for skyline & foreground ridges
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.maskScene, this.camera);

    // Pass 2: Render onto antialiased main canvas
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);

    if (this.demoBackdrop) {
      // 2A: Physically-inspired sky + 0° horizon hairline
      this.renderer.render(this.demoSkyScene, this.quadCamera);
      // 2B: Antialiased 3D relief terrain (biomes, snowlines, contours, haze)
      this.renderer.render(this.demoTerrainScene, this.camera);
    }

    // 2C: Crisp skyline & foreground ridge stroke composite
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  projectPoint(x: number, y: number, z: number): ScreenProjection {
    this.scratchVec.set(x, y, z).project(this.camera);
    const inFront = this.scratchVec.z >= -1 && this.scratchVec.z <= 1;
    const sx = (this.scratchVec.x * 0.5 + 0.5) * this.cssWidth;
    const sy = (-this.scratchVec.y * 0.5 + 0.5) * this.cssHeight;
    return {
      x: sx,
      y: sy,
      inFront,
      ndcX: this.scratchVec.x,
      ndcY: this.scratchVec.y,
    };
  }

  dispose(): void {
    if (this.sharedGeometry) {
      this.sharedGeometry.dispose();
    }
    this.maskMaterial.dispose();
    this.demoSkyMaterial.dispose();
    this.demoTerrainMaterial.dispose();
    this.quadMaterial.dispose();
    this.renderTarget.dispose();
    this.renderer.dispose();
  }
}
