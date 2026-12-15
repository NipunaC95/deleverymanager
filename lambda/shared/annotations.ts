import type { AnnotationPoint } from '@shared/types';

export function sanitizeStrokes(raw: unknown): AnnotationPoint[][] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const cleaned: AnnotationPoint[][] = [];

  for (const stroke of raw.slice(0, 40)) {
    if (!Array.isArray(stroke) || stroke.length === 0) continue;

    const pts: AnnotationPoint[] = [];

    for (const pt of stroke.slice(0, 400)) {
      if (
        pt &&
        typeof pt === 'object' &&
        Number.isFinite((pt as AnnotationPoint).x) &&
        Number.isFinite((pt as AnnotationPoint).y)
      ) {
        pts.push({
          x: Number(Math.max(0, Math.min(100, (pt as AnnotationPoint).x)).toFixed(2)),
          y: Number(Math.max(0, Math.min(100, (pt as AnnotationPoint).y)).toFixed(2)),
        });
      }
    }

    if (pts.length) cleaned.push(pts);
  }

  return cleaned.length ? cleaned : null;
}
