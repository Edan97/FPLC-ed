// What the pointer is over on a drawn chromatogram, and the volume range a drag across it sets.
// `geom` is what drawChromatogram returns: the plot's left, right, top and bottom in the figure's
// logical units, and the volume range xmin to xmax drawn between left and right.

/** The volume at logical x. */
export function volumeAt(geom, x) {
  return geom.xmin + ((x - geom.left) / (geom.right - geom.left)) * (geom.xmax - geom.xmin);
}

/** The logical x of volume v. */
export function xOf(geom, v) {
  return geom.left + ((v - geom.xmin) / (geom.xmax - geom.xmin)) * (geom.right - geom.left);
}

/** Whether a logical point is over the plot (with `slack` units to spare above it). */
export function overPlot(geom, x, y, slack = 0) {
  return x >= geom.left && x <= geom.right && y >= geom.top - slack && y <= geom.bottom;
}

/**
 * The volume range a drag from logical x0 to x1 sets, in order and kept inside the plot, or null
 * for a drag shorter than `least` units (taken as a click).
 */
export function dragRange(geom, x0, x1, least = 8) {
  const clamp = (x) => Math.min(geom.right, Math.max(geom.left, x));
  const a = clamp(x0);
  const b = clamp(x1);
  if (Math.abs(b - a) < least) return null;
  return [volumeAt(geom, Math.min(a, b)), volumeAt(geom, Math.max(a, b))];
}

/**
 * The index of the item whose [start, end) holds volume v, or -1. Items are fractions or phases,
 * in volume order; a zero-length one is never hit.
 */
export function indexAt(items, v) {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it && it.end > it.start && v >= it.start && v < it.end) return i;
  }
  return -1;
}

/**
 * A range typed as two volumes: [from, to] when both are numbers and to is past from, with a
 * blank start taken as 0 and a blank end as the run's end; null otherwise.
 */
export function typedRange(from, to, end) {
  const a = String(from ?? "").trim() === "" ? 0 : Number(from);
  const b = String(to ?? "").trim() === "" ? end : Number(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(b > a)) return null;
  return [a, b];
}
