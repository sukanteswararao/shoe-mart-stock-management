import { classifyGlyph, numericGlyphs } from "./digitRecognition";
import { digitExamples } from "./digitExamples";
import { currencyExamples } from "./currencyExamples";

type Bounds = [number, number, number, number];

// Use real sticker glyph features to locate a *separate* currency sign before
// the price. A genuine numeral 1 competes against the rupee templates and is
// not removed. Crop only very confident matches and keep every following digit.
export function cropLeadingRupee(data: Uint8ClampedArray, width: number, height: number, bounds: Bounds): { bounds: Bounds; removed: boolean } {
  const glyphs = numericGlyphs(data, width, height, bounds);
  if (glyphs.length < 3) return { bounds, removed: false };
  const first = glyphs[0];
  const match = classifyGlyph(first, [...digitExamples, ...currencyExamples]);
  if (!match || match.digit !== "\u20b9" || match.distance > .28 || match.margin < .06) return { bounds, removed: false };
  const next = glyphs[1];
  const edge = Math.min(next.x, first.x + first.w + 1) / width;
  if (edge <= bounds[0] || edge >= bounds[2]) return { bounds, removed: false };
  return { bounds: [edge, bounds[1], bounds[2], bounds[3]], removed: true };
}
