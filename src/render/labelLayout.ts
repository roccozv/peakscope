import { clamp, formatDistance, formatElevation } from '../core/geo';
import type {
  LabelDensity,
  ProjectedPeakLabel,
  UnitSystem,
  VisiblePeak,
} from '../core/types';

export interface LayoutOptions {
  width: number;
  height: number;
  maxDistanceKm: number;
  showOccluded: boolean;
  labelDensity?: LabelDensity;
  units?: UnitSystem;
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

function overlaps(a: Box, b: Box, padX = 10, padY = 8): boolean {
  return !(
    a.right + padX < b.left ||
    a.left - padX > b.right ||
    a.bottom + padY < b.top ||
    a.top - padY > b.bottom
  );
}

function pointInsideBox(x: number, y: number, b: Box, pad = 6): boolean {
  return (
    x >= b.left - pad &&
    x <= b.right + pad &&
    y >= b.top - pad &&
    y <= b.bottom + pad
  );
}

/** Checks whether a vertical stem segment at x from yTop..yBottom intersects a box. */
function stemIntersectsBox(
  x: number,
  y1: number,
  y2: number,
  b: Box,
  pad = 4,
): boolean {
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  return (
    x >= b.left - pad &&
    x <= b.right + pad &&
    bottom >= b.top - pad &&
    top <= b.bottom + pad
  );
}

function estimatePillWidth(
  peak: VisiblePeak,
  units: UnitSystem = 'metric',
): number {
  const displayedName = peak.name.length > 22 ? `${peak.name.slice(0, 21)}…` : peak.name;
  const metaText = `${formatElevation(peak.resolvedEleM, units)} · ${formatDistance(peak.distM, units)}`;
  const nameW = displayedName.length * 6.5;
  const metaW = metaText.length * 5.8;
  return clamp(Math.ceil(Math.max(nameW, metaW) + 18), 76, 152);
}

function getDensityConfig(width: number, density: LabelDensity) {
  if (density === 'minimal') {
    return {
      cap: clamp(Math.floor(width / 120), 3, 7),
      minAnchorGapX: 72,
    };
  }
  if (density === 'detailed') {
    return {
      cap: clamp(Math.floor(width / 56), 6, 18),
      minAnchorGapX: 34,
    };
  }
  return {
    cap: clamp(Math.floor(width / 80), 4, 12),
    minAnchorGapX: 46,
  };
}

/**
 * Projects candidate peaks into screen space and places compact, non-overlapping
 * pills with short stems that preserve visual height order and never cover summit
 * dots or cross neighboring stems.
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
    labelDensity = 'balanced',
    units = 'metric',
    selectedPeakId = null,
  } = opts;

  const densityCfg = getDensityConfig(width, labelDensity);
  const maxLabels = opts.maxLabels ?? densityCfg.cap;
  const minAnchorGapX = densityCfg.minAnchorGapX;

  const maxDistM = maxDistanceKm * 1000;
  const topSafe = 104;
  const bottomSafe = 94;
  const sideSafe = 26;
  const pillHeight = 36;
  const tierGap = 44;
  const baseStem = 18;
  const maxTiers = 2;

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
    if (peak.horizonClearanceDeg > 0.25) rank += 6.5;
    if (!peak.visible) rank -= 5.0;
    if (peak.id === selectedPeakId) rank += 1000;

    candidates.push({
      peak,
      sx: proj.x,
      sy: proj.y,
      rank,
      pillWidth: estimatePillWidth(peak, units),
    });
  }

  candidates.sort((a, b) => b.rank - a.rank);

  const placed: ProjectedPeakLabel[] = [];
  const boxes: Box[] = [];

  for (const cand of candidates) {
    const isSelected = cand.peak.id === selectedPeakId;
    if (placed.length >= maxLabels && !isSelected) break;

    // Avoid crowding very close adjacent summits on narrow screens
    if (!isSelected) {
      let tooCloseToAnchor = false;
      for (const p of placed) {
        if (
          Math.abs(cand.sx - p.anchorX) < minAnchorGapX &&
          Math.abs(cand.sy - p.anchorY) < 42
        ) {
          tooCloseToAnchor = true;
          break;
        }
      }
      if (tooCloseToAnchor) continue;
    }

    let chosenTier = -1;
    let chosenLabelX = cand.sx;
    let chosenLabelY = cand.sy - baseStem;
    let chosenBox: Box | null = null;

    for (let tier = 0; tier < maxTiers; tier++) {
      const labelY = cand.sy - baseStem - tier * tierGap;
      if (labelY - pillHeight < topSafe - 10) {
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

      let rejected = false;
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i];
        const pBox = boxes[i];

        // 1. Pill-to-pill clearance
        if (overlaps(box, pBox, 8, 8)) {
          rejected = true;
          break;
        }

        // 2. Never cover an already-placed summit dot
        if (pointInsideBox(p.anchorX, p.anchorY, box, 6)) {
          rejected = true;
          break;
        }

        // 3. Never cover an already-placed stem
        if (stemIntersectsBox(p.anchorX, p.labelY, p.anchorY, box, 4)) {
          rejected = true;
          break;
        }

        // 4. Never slice own stem through an existing pill
        if (stemIntersectsBox(cand.sx, labelY, cand.sy, pBox, 4)) {
          rejected = true;
          break;
        }

        // 5. Respect actual elevation & screen height ordering among horizontal neighbors
        const nearHoriz =
          Math.abs(labelX - p.labelX) < (cand.pillWidth + p.width) * 0.52;
        if (nearHoriz) {
          const isShorter = cand.peak.resolvedEleM < p.peak.resolvedEleM - 50;
          const isLowerOnScreen = cand.sy > p.anchorY + 6;
          if ((isShorter || isLowerOnScreen) && labelY < p.labelY - 4) {
            rejected = true;
            break;
          }

          const isTaller = cand.peak.resolvedEleM > p.peak.resolvedEleM + 50;
          const isHigherOnScreen = cand.sy < p.anchorY - 6;
          if (isTaller && isHigherOnScreen && labelY > p.labelY + 4) {
            rejected = true;
            break;
          }
        }
      }

      if (!rejected) {
        chosenTier = tier;
        chosenLabelX = labelX;
        chosenLabelY = labelY;
        chosenBox = box;
        break;
      }
    }

    // Always render the actively selected peak even if crowded
    if (chosenTier === -1 && isSelected) {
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
