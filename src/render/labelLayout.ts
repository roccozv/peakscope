import { clamp } from '../core/geo';
import type { ProjectedPeakLabel, VisiblePeak } from '../core/types';

export interface LayoutOptions {
  width: number;
  height: number;
  maxDistanceKm: number;
  showOccluded: boolean;
  maxLabels?: number;
  selectedPeakId?: number | null;
}

export type PointProjector = (
  x: number,
  y: number,
  z: number,
) => { x: number; y: number; inFront: boolean };

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: Box, b: Box, padX = 8, padY = 6): boolean {
  return !(
    a.right + padX < b.left ||
    a.left - padX > b.right ||
    a.bottom + padY < b.top ||
    a.top - padY > b.bottom
  );
}

function estimatePillWidth(name: string): number {
  const charPx = 6.9;
  return clamp(Math.round(name.length * charPx + 22), 68, 178);
}

/**
 * Projects candidate peaks into screen space and resolves overlapping pills
 * into clean staggered vertical tiers above their summit anchors.
 */
export function layoutPeakLabels(
  peaks: VisiblePeak[],
  project: PointProjector,
  opts: LayoutOptions,
): ProjectedPeakLabel[] {
  const {
    width,
    height,
    maxDistanceKm,
    showOccluded,
    maxLabels = 18,
    selectedPeakId = null,
  } = opts;

  const maxDistM = maxDistanceKm * 1000;
  const topSafe = 96; // Clear top compass tape + telemetry pill
  const bottomSafe = 96; // Clear bottom calibration dock
  const sideSafe = 38;
  const pillHeight = 36;
  const tierGap = 44;
  const baseStem = 26;
  const maxTiers = 4;

  const candidates: Array<{
    peak: VisiblePeak;
    sx: number;
    sy: number;
    rank: number;
    pillWidth: number;
  }> = [];

  for (const peak of peaks) {
    if (peak.distM > maxDistM) continue;
    if (!showOccluded && !peak.visible && peak.id !== selectedPeakId) continue;

    const proj = project(peak.x, peak.y, peak.z);
    if (!proj.inFront) continue;
    if (
      proj.x < sideSafe ||
      proj.x > width - sideSafe ||
      proj.y < topSafe - 16 ||
      proj.y > height - bottomSafe + 24
    ) {
      continue;
    }

    let rank = peak.importance;
    if (peak.horizonClearanceDeg > 0) rank += 2.5;
    if (!peak.visible) rank -= 5.0;
    if (peak.id === selectedPeakId) rank += 1000;

    candidates.push({
      peak,
      sx: proj.x,
      sy: proj.y,
      rank,
      pillWidth: estimatePillWidth(peak.name),
    });
  }

  candidates.sort((a, b) => b.rank - a.rank);

  const placed: ProjectedPeakLabel[] = [];
  const boxes: Box[] = [];

  for (const cand of candidates) {
    if (placed.length >= maxLabels && cand.peak.id !== selectedPeakId) break;

    let chosenTier = -1;
    let chosenLabelX = cand.sx;
    let chosenLabelY = cand.sy - baseStem;
    let chosenBox: Box | null = null;

    for (let tier = 0; tier < maxTiers; tier++) {
      const labelY = cand.sy - baseStem - tier * tierGap;
      if (labelY - pillHeight < topSafe - 14) {
        continue;
      }
      const labelX = clamp(
        cand.sx,
        cand.pillWidth * 0.5 + 8,
        width - cand.pillWidth * 0.5 - 8,
      );
      const box: Box = {
        left: labelX - cand.pillWidth * 0.5,
        right: labelX + cand.pillWidth * 0.5,
        top: labelY - pillHeight,
        bottom: labelY,
      };

      let collides = false;
      for (const existing of boxes) {
        if (overlaps(box, existing)) {
          collides = true;
          break;
        }
      }
      if (!collides) {
        chosenTier = tier;
        chosenLabelX = labelX;
        chosenLabelY = labelY;
        chosenBox = box;
        break;
      }
    }

    // Always render the actively selected peak even if crowded
    if (chosenTier === -1 && cand.peak.id === selectedPeakId) {
      chosenTier = 0;
      chosenLabelY = Math.max(topSafe + pillHeight, cand.sy - baseStem);
      chosenLabelX = clamp(
        cand.sx,
        cand.pillWidth * 0.5 + 8,
        width - cand.pillWidth * 0.5 - 8,
      );
      chosenBox = {
        left: chosenLabelX - cand.pillWidth * 0.5,
        right: chosenLabelX + cand.pillWidth * 0.5,
        top: chosenLabelY - pillHeight,
        bottom: chosenLabelY,
      };
    }

    if (chosenTier !== -1 && chosenBox) {
      boxes.push(chosenBox);
      placed.push({
        peak: cand.peak,
        anchorX: cand.sx,
        anchorY: cand.sy,
        labelX: chosenLabelX,
        labelY: chosenLabelY,
        width: cand.pillWidth,
        height: pillHeight,
        tier: chosenTier,
      });
    }
  }

  // Draw higher tiers behind lower front pills
  placed.sort((a, b) => b.tier - a.tier);
  return placed;
}
