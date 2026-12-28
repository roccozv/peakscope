import {
  ElevationGrid,
  loadTilesIntoGrid,
  planConcentricTiles,
} from '../core/dem';
import { destinationLatLon, polarToLocalENU } from '../core/geo';
import { fetchPeaksAround } from '../core/peaks';
import type {
  Peak,
  TerrainMeshData,
  WorkerRequest,
  WorkerResponse,
} from '../core/types';
import { computePeakVisibility } from '../core/visibility';

const EYE_HEIGHT_M = 1.8;

const grid = new ElevationGrid();
let activeRequestId = 0;
let lastLat = 0;
let lastLon = 0;
let lastGroundElevM = 0;
let lastPeaks: Peak[] = [];
let lastPeakError: string | undefined;
let lastStage: 'coarse' | 'fine' = 'coarse';

function post(msg: WorkerResponse, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, { transfer });
  } else {
    self.postMessage(msg);
  }
}

function buildRadialTerrainMesh(
  obsLat: number,
  obsLon: number,
  obsElevM: number,
  nAz: number,
  nR: number,
  stage: 'coarse' | 'fine',
): TerrainMeshData {
  const minR = 90;
  const maxR = 150_000;
  const logMin = Math.log(minR);
  const logMax = Math.log(maxR);

  const cols = nAz + 1;
  const vertCount = cols * nR;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const elevations = new Float32Array(vertCount);
  const dists = new Float32Array(vertCount);
  const shades = new Float32Array(vertCount);

  // Precompute radial distances (log-spaced for fine foreground & wide horizon)
  const radii = new Float32Array(nR);
  for (let ri = 0; ri < nR; ri++) {
    const t = ri / (nR - 1);
    radii[ri] = Math.exp(logMin + t * (logMax - logMin));
  }

  for (let ai = 0; ai < cols; ai++) {
    const bearingDeg = ((ai % nAz) / nAz) * 360;
    for (let ri = 0; ri < nR; ri++) {
      const distM = radii[ri];
      const pt = destinationLatLon(obsLat, obsLon, bearingDeg, distM);
      const groundElev = grid.sampleElevation(pt.lat, pt.lon);
      const enu = polarToLocalENU(bearingDeg, distM, obsElevM, groundElev);

      const vIdx = ai * nR + ri;
      positions[vIdx * 3] = enu.x;
      positions[vIdx * 3 + 1] = enu.y;
      positions[vIdx * 3 + 2] = enu.z;
      elevations[vIdx] = groundElev;
      dists[vIdx] = distM;
    }
  }

  // Directional alpine hillshade (northwest sun) & true 3D surface normals
  const sunX = -0.6;
  const sunY = 0.58;
  const sunZ = -0.55;
  const sunLen = Math.hypot(sunX, sunY, sunZ);
  const sx = sunX / sunLen;
  const sy = sunY / sunLen;
  const sz = sunZ / sunLen;

  for (let ai = 0; ai < cols; ai++) {
    const aPrev = ai === 0 ? nAz - 1 : ai - 1;
    const aNext = ai === nAz ? 1 : ai + 1;
    for (let ri = 0; ri < nR; ri++) {
      const rPrev = Math.max(0, ri - 1);
      const rNext = Math.min(nR - 1, ri + 1);

      const iL = (aPrev * nR + ri) * 3;
      const iR = (aNext * nR + ri) * 3;
      const iB = (ai * nR + rPrev) * 3;
      const iF = (ai * nR + rNext) * 3;

      const tAx = positions[iR] - positions[iL];
      const tAy = positions[iR + 1] - positions[iL + 1];
      const tAz = positions[iR + 2] - positions[iL + 2];

      const tRx = positions[iF] - positions[iB];
      const tRy = positions[iF + 1] - positions[iB + 1];
      const tRz = positions[iF + 2] - positions[iB + 2];

      // Normal = radial × azimuth (keep upward-facing Y >= 0)
      let nx = tRy * tAz - tRz * tAy;
      let ny = tRz * tAx - tRx * tAz;
      let nz = tRx * tAy - tRy * tAx;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;

      const vIdx = ai * nR + ri;
      normals[vIdx * 3] = nx;
      normals[vIdx * 3 + 1] = ny;
      normals[vIdx * 3 + 2] = nz;

      const dot = nx * sx + ny * sy + nz * sz;
      shades[vIdx] = Math.max(0.08, Math.min(1, 0.28 + dot * 0.72));
    }
  }

  const quadCount = nAz * (nR - 1);
  const indices = new Uint32Array(quadCount * 6);
  let out = 0;
  for (let ai = 0; ai < nAz; ai++) {
    for (let ri = 0; ri < nR - 1; ri++) {
      const v00 = ai * nR + ri;
      const v10 = (ai + 1) * nR + ri;
      const v01 = ai * nR + ri + 1;
      const v11 = (ai + 1) * nR + ri + 1;

      indices[out++] = v00;
      indices[out++] = v01;
      indices[out++] = v10;

      indices[out++] = v10;
      indices[out++] = v01;
      indices[out++] = v11;
    }
  }

  return { positions, normals, elevations, dists, shades, indices, stage };
}

let peaksLoaded = false;
let lastMaxDistanceKm = 150;
let lastElevOffsetM = 0;

function emitTerrainStage(
  requestId: number,
  stage: 'coarse' | 'fine',
  manualElevOffsetM: number,
) {
  const observerElevM = lastGroundElevM + EYE_HEIGHT_M + manualElevOffsetM;
  const nAz = stage === 'coarse' ? 540 : 960;
  const nR = stage === 'coarse' ? 140 : 220;

  const mesh = buildRadialTerrainMesh(
    lastLat,
    lastLon,
    observerElevM,
    nAz,
    nR,
    stage,
  );

  post(
    {
      type: 'TERRAIN_READY',
      requestId,
      stage,
      observerGroundElevM: lastGroundElevM,
      observerElevM,
      mesh,
    },
    [
      mesh.positions.buffer,
      mesh.normals.buffer,
      mesh.elevations.buffer,
      mesh.dists.buffer,
      mesh.shades.buffer,
      mesh.indices.buffer,
    ],
  );
}

function emitPeaks(
  requestId: number,
  manualElevOffsetM: number,
  maxDistanceKm: number,
) {
  const observerElevM = lastGroundElevM + EYE_HEIGHT_M + manualElevOffsetM;
  const peaks = computePeakVisibility(
    lastLat,
    lastLon,
    observerElevM,
    lastPeaks,
    grid.sampleElevation,
    Math.max(150, maxDistanceKm),
  );

  post({
    type: 'PEAKS_READY',
    requestId,
    peaks,
    peakCountTotal: lastPeaks.length,
    peakError: lastPeakError,
  });
}

async function handleLoad(
  requestId: number,
  lat: number,
  lon: number,
  manualElevOffsetM: number,
  maxDistanceKm: number,
) {
  lastLat = lat;
  lastLon = lon;
  lastElevOffsetM = manualElevOffsetM;
  lastMaxDistanceKm = maxDistanceKm;
  lastStage = 'coarse';
  lastPeaks = [];
  lastPeakError = undefined;
  peaksLoaded = false;

  const plan = planConcentricTiles(lat, lon);
  const totalCoarse = plan.coarse.length;

  post({
    type: 'PROGRESS',
    requestId,
    stage: 'coarse',
    loadedTiles: 0,
    totalTiles: totalCoarse,
    message: 'Loading horizon terrain...',
  });

  // Fetch Overpass peaks concurrently WITHOUT blocking terrain silhouette rendering
  void fetchPeaksAround(lat, lon).then((peakResult) => {
    if (requestId !== activeRequestId) return;
    lastPeaks = peakResult.peaks;
    lastPeakError = peakResult.error;
    peaksLoaded = true;
    if (grid.tileCount > 0) {
      emitPeaks(requestId, lastElevOffsetM, lastMaxDistanceKm);
    }
  });

  await loadTilesIntoGrid(plan.coarse, grid, 8, (loaded, total) => {
    if (requestId !== activeRequestId) return;
    post({
      type: 'PROGRESS',
      requestId,
      stage: 'coarse',
      loadedTiles: loaded,
      totalTiles: total || totalCoarse,
      message: 'Loading horizon terrain...',
    });
  });

  if (requestId !== activeRequestId) return;

  lastGroundElevM = grid.sampleElevation(lat, lon);
  // Stage 1: Emit horizon silhouette immediately
  emitTerrainStage(requestId, 'coarse', lastElevOffsetM);
  if (peaksLoaded) {
    emitPeaks(requestId, lastElevOffsetM, lastMaxDistanceKm);
  }

  // Stage 2: High-res foreground z=12 refinement
  post({
    type: 'PROGRESS',
    requestId,
    stage: 'fine',
    loadedTiles: 0,
    totalTiles: plan.fine.length,
    message: 'Refining near ridges...',
  });

  await loadTilesIntoGrid(plan.fine, grid, 8, (loaded, total) => {
    if (requestId !== activeRequestId) return;
    post({
      type: 'PROGRESS',
      requestId,
      stage: 'fine',
      loadedTiles: loaded,
      totalTiles: total || plan.fine.length,
      message: 'Refining near ridges...',
    });
  });

  if (requestId !== activeRequestId) return;

  lastGroundElevM = grid.sampleElevation(lat, lon);
  lastStage = 'fine';
  emitTerrainStage(requestId, 'fine', lastElevOffsetM);
  if (peaksLoaded) {
    emitPeaks(requestId, lastElevOffsetM, lastMaxDistanceKm);
  }
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  try {
    if (req.type === 'LOAD_LOCATION') {
      activeRequestId = req.requestId;
      await handleLoad(
        req.requestId,
        req.lat,
        req.lon,
        req.manualElevOffsetM,
        req.maxDistanceKm,
      );
    } else if (req.type === 'RECOMPUTE_OFFSET') {
      if (grid.tileCount === 0) return;
      activeRequestId = req.requestId;
      lastElevOffsetM = req.manualElevOffsetM;
      lastMaxDistanceKm = req.maxDistanceKm;
      emitTerrainStage(req.requestId, lastStage, req.manualElevOffsetM);
      if (peaksLoaded) {
        emitPeaks(req.requestId, req.manualElevOffsetM, req.maxDistanceKm);
      }
    }
  } catch (err) {
    post({
      type: 'ERROR',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Terrain worker failed',
    });
  }
};
