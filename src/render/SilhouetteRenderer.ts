import * as THREE from 'three';
import { degToRad } from '../core/geo';
import type { TerrainMeshData } from '../core/types';
import {
  SILHOUETTE_FRAGMENT,
  SILHOUETTE_VERTEX,
  TERRAIN_MASK_FRAGMENT,
  TERRAIN_MASK_VERTEX,
} from './ridgeShader';

export interface CameraPose {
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
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadMaterial: THREE.ShaderMaterial;
  private renderTarget: THREE.WebGLRenderTarget;
  private terrainMesh: THREE.Mesh | null = null;

  private cssWidth = 1;
  private cssHeight = 1;
  private readonly scratchVec = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
    });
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

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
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
        uDragVeil: { value: 0.0 },
        uCameraPitchRad: { value: 0.0 },
        uVFovRad: { value: degToRad(60) },
      },
    });

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quad = new THREE.Mesh(quadGeo, this.quadMaterial);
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

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setTerrainMesh(meshData: TerrainMeshData): void {
    if (this.terrainMesh) {
      this.maskScene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh = null;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(meshData.positions, 3),
    );
    geometry.setAttribute('aDist', new THREE.BufferAttribute(meshData.dists, 1));
    geometry.setAttribute(
      'aShade',
      new THREE.BufferAttribute(meshData.shades, 1),
    );
    geometry.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
    geometry.computeBoundingSphere();

    this.terrainMesh = new THREE.Mesh(geometry, this.maskMaterial);
    this.terrainMesh.frustumCulled = false;
    this.maskScene.add(this.terrainMesh);
  }

  updateCamera(pose: CameraPose): void {
    if (Math.abs(this.camera.fov - pose.vFovDeg) > 0.01) {
      this.camera.fov = pose.vFovDeg;
      this.camera.updateProjectionMatrix();
    }
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(
      degToRad(pose.pitchDeg),
      degToRad(-pose.yawDeg),
      degToRad(-pose.rollDeg),
    );
    this.camera.updateMatrixWorld(true);

    this.quadMaterial.uniforms.uCameraPitchRad.value = degToRad(pose.pitchDeg);
    this.quadMaterial.uniforms.uVFovRad.value = degToRad(pose.vFovDeg);
  }

  setStyle(opts: {
    ridgeOpacity: number;
    demoBackdrop: boolean;
    dragVeil: number;
  }): void {
    this.quadMaterial.uniforms.uRidgeOpacity.value = opts.ridgeOpacity;
    this.quadMaterial.uniforms.uDemoBackdrop.value = opts.demoBackdrop
      ? 1.0
      : 0.0;
    this.quadMaterial.uniforms.uDragVeil.value = opts.dragVeil;
  }

  render(): void {
    // Pass 1: Render log-distance & hillshade mask offscreen
    this.renderer.setRenderTarget(this.renderTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.maskScene, this.camera);

    // Pass 2: Extract skyline & foreground ridges onto screen
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, false, false);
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
    if (this.terrainMesh) {
      this.terrainMesh.geometry.dispose();
    }
    this.maskMaterial.dispose();
    this.quadMaterial.dispose();
    this.renderTarget.dispose();
    this.renderer.dispose();
  }
}
