// Peak areas for the fraction table: trapezoid integration of a UV trace over each fraction's
// volume range, against a baseline the person can see, with a flag for a flat-topped (saturated)
// trace and an on-screen mass estimate.

/** Value of a curve at volume v, interpolated linearly between samples (end values beyond the ends). */
export function valueAt(curve, v) {
  const { volume: x, amplitude: y } = curve;
  const n = x.length;
  if (!n) return NaN;
  if (v <= x[0]) return y[0];
  if (v >= x[n - 1]) return y[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid] <= v) lo = mid;
    else hi = mid;
  }
  const span = x[hi] - x[lo];
  return span > 0 ? y[lo] + ((y[hi] - y[lo]) * (v - x[lo])) / span : y[lo];
}

/** Index of the first sample at or after volume v. */
function firstAtOrAfter(x, v) {
  let lo = 0;
  let hi = x.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Area under a curve between volumes a and b, minus a constant baseline, by the trapezoid rule on
 * the recorded samples, with the end segments cut at a and b by linear interpolation. Units are
 * curve units times ml (mAU ml for an absorbance trace). Negative excursions are not clipped.
 */
export function trapezoidArea(curve, a, b, baseline = 0) {
  if (!(b > a) || !curve.volume.length) return 0;
  const { volume: x, amplitude: y } = curve;
  let px = a;
  let py = valueAt(curve, a);
  let area = 0;
  for (let i = firstAtOrAfter(x, a); i < x.length && x[i] < b; i++) {
    if (x[i] <= px) continue;
    area += ((x[i] - px) * (y[i] + py - 2 * baseline)) / 2;
    px = x[i];
    py = y[i];
  }
  area += ((b - px) * (valueAt(curve, b) + py - 2 * baseline)) / 2;
  return area;
}

/** Largest sample in [a, b), or null when the range holds none. */
export function maxIn(curve, a, b) {
  let m = null;
  for (let i = firstAtOrAfter(curve.volume, a); i < curve.volume.length && curve.volume[i] < b; i++) {
    if (m === null || curve.amplitude[i] > m) m = curve.amplitude[i];
  }
  return m;
}

/** Samples in a row at the top level that count as a flat top. */
export const FLAT_TOP_SAMPLES = 5;

/**
 * Where a trace is clipped by the detector: runs of at least FLAT_TOP_SAMPLES consecutive samples
 * exactly equal to the curve's overall maximum (a clipped signal repeats one value; a real apex,
 * even a broad one, keeps moving in the last decimal). Across the seventeen runs this was written
 * against, the longest such run at a trace's maximum was two. Returns [{from, to, level}] in ml.
 */
export function flatTops(curve) {
  const { volume: x, amplitude: y } = curve;
  if (!y.length) return [];
  let max = -Infinity;
  for (const v of y) if (v > max) max = v;
  const tol = 1e-6;
  const tops = [];
  let start = -1;
  for (let i = 0; i <= y.length; i++) {
    const on = i < y.length && y[i] >= max - tol;
    if (on && start === -1) start = i;
    if (!on && start !== -1) {
      if (i - start >= FLAT_TOP_SAMPLES) tops.push({ from: x[start], to: x[i - 1], level: max });
      start = -1;
    }
  }
  return tops;
}

/** UV cell path length in cm: the export's own trace when it has one, else the stated default. */
export function pathLength(result, fallback = 0.2) {
  const c = result.curves.find((k) => k.name === "UV cell path length");
  if (c && c.amplitude.length) {
    const cm = c.amplitude[Math.floor(c.amplitude.length / 2)];
    if (cm > 0) return { cm: Math.round(cm * 1000) / 1000, from: "export" };
  }
  return { cm: fallback, from: "default" };
}

/** A whole number for a table cell, with no "-0". */
export function whole(v) {
  const r = Math.round(v);
  return String(r === 0 ? 0 : r);
}

/** A number to a fixed count of decimals, with no "-0.000". */
export function fixed(v, digits) {
  const t = v.toFixed(digits);
  return /^-0(\.0*)?$/.test(t) ? t.slice(1) : t;
}

/** More elution fractions than this and none is kept by default (SEC, for one). */
export const MAX_DEFAULT_KEPT = 12;

/** Whether the fractions are few enough to start with the elution ones kept. */
export function keepElutionByDefault(fractions) {
  return fractions.filter(isElutionFraction).length <= MAX_DEFAULT_KEPT;
}

/** The UV curves that were recorded (not switched off): [{name, nm, curve}] in channel order. */
export function uvChannels(result) {
  return result.curves
    .map((curve) => ({ curve, m: curve.name.match(/^UV (\d)_(\d+)$/) }))
    .filter((c) => c.m && Number(c.m[2]) > 0)
    .map(({ curve, m }) => ({ name: curve.name, channel: Number(m[1]), nm: Number(m[2]), curve }))
    .sort((a, b) => a.channel - b.channel);
}

export const BASELINES = {
  phase: "Level at the start of the phase",
  lowest: "Lowest level in the phase",
  zero: "Zero",
};

/** Lowest sample in [a, b], or 0 when the range holds none. */
function minIn(curve, a, b) {
  let m = null;
  for (let i = firstAtOrAfter(curve.volume, a); i < curve.volume.length && curve.volume[i] <= b; i++) {
    if (m === null || curve.amplitude[i] < m) m = curve.amplitude[i];
  }
  return m ?? 0;
}

/**
 * Per-fraction areas. summary is phaseSummary(result). Options:
 *   baseline  "phase" (default: the trace's value at the start of the fraction's phase),
 *             "lowest" (its lowest value in the phase; suits a wash that starts high) or "zero"
 *   molecule  { mw, ext } with MW in Da and ε in M-1 cm-1 (both needed for a mass estimate)
 *   pathCm    UV path length in cm for the mass estimate
 * Returns one entry per summary.fractions, in order, with a row for each recorded wavelength
 * (the 280 nm trace first, then any other):
 *   { ..., waves: [{ nm, baseline, area, max, saturated }], mg, saturated }
 * mg comes from the 280 nm area only: mg = area[mAU ml] / 1000 * MW / (ε * path).
 */
export function fractionAreas(result, summary, opts = {}) {
  const mode = opts.baseline ?? "phase";
  const channels = uvChannels(result);
  const tops = new Map(channels.map((c) => [c.name, flatTops(c.curve)]));
  const mw = Number(opts.molecule?.mw);
  const ext = Number(opts.molecule?.ext);
  const haveMass = mw > 0 && ext > 0 && opts.pathCm > 0;
  return summary.fractions.map((f) => {
    const phase = summary.phases.find((p) => p.name === f.phase && p.start <= f.start && f.start < p.end)
      ?? [...summary.phases].reverse().find((p) => p.start <= f.start);
    const waves = channels.map(({ name, nm, curve }) => {
      const baseline = mode === "zero" || !phase ? 0
        : mode === "lowest" ? minIn(curve, phase.start, phase.end) : valueAt(curve, phase.start);
      const saturated = tops.get(name).some((t) => t.to >= f.start && t.from < f.end);
      return {
        nm, baseline,
        area: trapezoidArea(curve, f.start, f.end, baseline),
        max: maxIn(curve, f.start, f.end),
        saturated,
      };
    });
    const w280 = waves.find((w) => w.nm === 280);
    return {
      ...f,
      waves,
      saturated: !!w280?.saturated,
      mg: haveMass && w280 ? ((w280.area / 1000) * mw) / (ext * opts.pathCm) : null,
    };
  });
}

/** Default "kept" tick: fractions collected during an elution phase. */
export function isElutionFraction(f) {
  return /elut/i.test(f.phase);
}
