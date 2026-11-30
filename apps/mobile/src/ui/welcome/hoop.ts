// The mark of assets/icon.svg: radius 28, stroke 11, seven dashes of 15.99 with gaps of 6, the first at -87 degrees.
const RADIUS = 28;
const THICKNESS = 11;
const DASH = 15.99;
const GAP = 6;
const START_DEG = -87;
const SLOT_DEG = 45;
const OUTER_DIAMETER = 2 * RADIUS + THICKNESS;

export const HOOP_PIECES = 7;
const LEFT_GAP_PIECE = 6;
const RIGHT_GAP_PIECE = 2;

function pieceAngle(index: number): number {
  return ((START_DEG + SLOT_DEG * index) * Math.PI) / 180;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function piece(index: number, scale: number): string {
  const inner = (RADIUS - THICKNESS / 2) * scale;
  const outer = (RADIUS + THICKNESS / 2) * scale;
  const from = pieceAngle(index);
  const to = from + DASH / RADIUS;
  const at = (r: number, angle: number): string => `${round(r * Math.cos(angle))} ${round(r * Math.sin(angle))}`;
  return `M${at(outer, from)}A${round(outer)} ${round(outer)} 0 0 1 ${at(outer, to)}L${at(inner, to)}A${round(inner)} ${round(inner)} 0 0 0 ${at(inner, from)}Z`;
}

export function hoopPath(size: number, pieces: readonly number[]): string {
  return pieces.map((index) => piece(index, size / OUTER_DIAMETER)).join('');
}

export function hoopGradientReach(size: number): number {
  return (RADIUS * size) / OUTER_DIAMETER;
}

function gapOffset(size: number, beforePiece: number): number {
  return hoopGradientReach(size) * Math.sin(pieceAngle(beforePiece) - GAP / RADIUS / 2);
}

export function hoopGaps(size: number): { left: number; right: number } {
  return { left: gapOffset(size, LEFT_GAP_PIECE), right: gapOffset(size, RIGHT_GAP_PIECE) };
}
