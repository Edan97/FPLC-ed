// Peak areas for the fraction table: trapezoid integration of a UV trace over each fraction's
// volume range, against a baseline the person can see, with a flag for a flat-topped (saturated)
// trace and an on-screen mass estimate.
//
// The baseline is morphological by default, the family UNICORN's own Peak Integrate uses and the
// one gel-ed's pseudochromatograms use: a floor under the whole trace that a horizontal bar of a
// set width (the structure width) can reach from below. Anything narrower than the bar stands
// above the floor and is counted; anything wider (a drift, a long plateau, a monotonic decay) is
// floor. See morphologicalBaseline.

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
  morphological: "Morphological (UNICORN's default)",
  zero: "Zero (raw area)",
  phase: "Level at the start of the phase",
  lowest: "Lowest level in the phase",
};

/** The baseline mode everything starts with, the page and the reading shared with BDB alike. */
export const DEFAULT_BASELINE = "morphological";

/**
 * The structure width as a share of the run's volume: a fifth. It needs no tuning per run and is
 * wider than a product peak with its tail on an affinity run, a desalted protein, or an
 * aggregate-and-monomer cluster on SEC, so those stand whole above the floor; a flow-through
 * plateau as wide as a fifth of the run or wider is floor, and a narrower one is counted.
 */
export const STRUCTURE_SHARE = 0.2;

/** Noise smoothing before the floor is found, and after, as a share of the structure width. */
const SMOOTH_SHARE = 0.05;

/** The structure width for a curve, in ml: a fifth of the volume it spans. */
export function structureWidth(curve) {
  const x = curve.volume;
  const n = x.length;
  return n > 1 ? STRUCTURE_SHARE * (x[n - 1] - x[0]) : 0;
}

// Rolling minimum or maximum of y over [x_i - half, x_i + half] (cut at the ends), O(n) with a
// monotone deque; x ascending, spacing need not be even.
function rolling(x, y, half, better) {
  const n = x.length;
  const out = new Float64Array(n);
  const dq = new Int32Array(n);
  let head = 0;
  let tail = 0;
  let r = 0;
  for (let i = 0; i < n; i++) {
    while (r < n && x[r] <= x[i] + half) {
      while (tail > head && !better(y[dq[tail - 1]], y[r])) tail--;
      dq[tail++] = r++;
    }
    while (x[dq[head]] < x[i] - half) head++;
    out[i] = y[dq[head]];
  }
  return out;
}
const lower = (a, b) => a < b; // a stays ahead of b in a minimum
const higher = (a, b) => a > b;

// Rolling mean of y over [x_i - half, x_i + half] (cut at the ends), by samples.
function rollingMean(x, y, half) {
  const n = x.length;
  const sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + y[i];
  const out = new Float64Array(n);
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    while (x[lo] < x[i] - half) lo++;
    while (hi < n && x[hi] <= x[i] + half) hi++;
    out[i] = (sum[hi] - sum[lo]) / (hi - lo);
  }
  return out;
}

const baselines = new WeakMap(); // curve -> Map(width -> baseline)

/**
 * The morphological baseline of a curve over the whole run: a Float64Array with a value for
 * each sample. The trace is first smoothed over a twentieth of the structure width, so the floor
 * runs through the noise rather than along its lowest points; the floor is the grey opening of
 * that (a rolling minimum over the structure width, then a rolling maximum over it), smoothed
 * again over the same twentieth so it has no corners, and never above the trace. A feature
 * narrower than the structure width (a peak, a cluster of peaks, a short plateau) stands above
 * the floor; one wider than it, and any stretch where the trace only rises or only falls (a
 * drift, a step, a decay after loading), is floor. A dip below the floor is floor too, so it is
 * never a negative peak. width is in ml, by default structureWidth(curve).
 */
export function morphologicalBaseline(curve, width = structureWidth(curve)) {
  let byWidth = baselines.get(curve);
  if (!byWidth) baselines.set(curve, (byWidth = new Map()));
  if (byWidth.has(width)) return byWidth.get(width);
  const { volume: x, amplitude: y } = curve;
  let base;
  if (!(width > 0) || x.length < 3) {
    base = Float64Array.from(y);
  } else {
    const half = width / 2;
    const soft = (width * SMOOTH_SHARE) / 2;
    const smooth = rollingMean(x, y, soft);
    const opened = rolling(x, rolling(x, smooth, half, lower), half, higher);
    base = rollingMean(x, opened, soft);
    for (let i = 0; i < base.length; i++) base[i] = Math.min(base[i], smooth[i], y[i]);
  }
  byWidth.set(width, base);
  return base;
}

/** The least noise a trace is taken to have, in mAU: UNICORN records absorbance to 0.001 mAU. */
const NOISE_FLOOR = 0.001;

const residuals = new WeakMap(); // curve -> Map(width -> { curve, noise })

// The trace less its morphological baseline, as a curve, and the noise left in it: per ml of
// fraction, the median of what the trace stands above the floor by plus three times the spread
// about that median (both robust, so the peaks, a small part of a run, do not count), and never
// less than NOISE_FLOOR, the last digit UNICORN records.
function residual(curve, width) {
  let byWidth = residuals.get(curve);
  if (!byWidth) residuals.set(curve, (byWidth = new Map()));
  if (byWidth.has(width)) return byWidth.get(width);
  const base = morphologicalBaseline(curve, width);
  const amplitude = Float64Array.from(curve.amplitude, (v, i) => v - base[i]);
  const sorted = Float64Array.from(amplitude).sort();
  const median = sorted.length ? sorted[sorted.length >> 1] : 0;
  const dev = Float64Array.from(amplitude, (v) => Math.abs(v - median)).sort();
  const spread = dev.length ? 1.4826 * dev[dev.length >> 1] : 0;
  const out = { curve: { volume: curve.volume, amplitude }, noise: Math.max(NOISE_FLOOR, Math.abs(median) + 3 * spread) };
  byWidth.set(width, out);
  return out;
}

/** Lowest sample in [a, b], or 0 when the range holds none. */
function minIn(curve, a, b) {
  let m = null;
  for (let i = firstAtOrAfter(curve.volume, a); i < curve.volume.length && curve.volume[i] <= b; i++) {
    if (m === null || curve.amplitude[i] < m) m = curve.amplitude[i];
  }
  return m ?? 0;
}

/** What the areas were taken against, in one plain phrase: "Areas against ..." reads on. */
export function baselineText(mode, widthMl) {
  if (mode === "zero") return "zero (raw areas)";
  if (mode === "lowest") return "the lowest level in each phase";
  if (mode === "phase") return "the level at the start of each phase";
  return `a morphological baseline, structure width ${widthMl.toFixed(1)} ml (a fifth of the run)`;
}

/** The structure width the areas of a run are taken with: that of its 280 nm trace, else its first UV trace. */
export function runStructureWidth(result) {
  const channels = uvChannels(result);
  const c = channels.find((k) => k.nm === 280) ?? channels[0];
  return c ? structureWidth(c.curve) : 0;
}

/**
 * Per-fraction areas. summary is phaseSummary(result). Options:
 *   baseline  "morphological" (default: see morphologicalBaseline), "zero" (raw area), or a
 *             constant per phase: "phase" (the trace's value at the start of the fraction's
 *             phase) or "lowest" (its lowest value in the phase)
 *   structureWidth  in ml, for the morphological baseline; runStructureWidth(result) by default
 *   molecule  { mw, ext } with MW in Da and ε in M-1 cm-1 (both needed for a mass estimate)
 *   pathCm    UV path length in cm for the mass estimate
 * Returns one entry per summary.fractions, in order, with a row for each recorded wavelength
 * (the 280 nm trace first, then any other):
 *   { ..., waves: [{ nm, baseline, area, max, maxRaw, withinNoise, saturated }], mg, saturated }
 * baseline is the mean baseline over the fraction (mAU); area (mAU ml) and max (mAU) are both
 * above that baseline; maxRaw is the trace's own highest value. Under the morphological baseline
 * an area within the trace's noise of zero is 0 with withinNoise set. A saturated area is a lower
 * bound. mg comes from the 280 nm area only: mg = area[mAU ml] / 1000 * MW / (ε * path).
 */
export function fractionAreas(result, summary, opts = {}) {
  const mode = opts.baseline in BASELINES ? opts.baseline : DEFAULT_BASELINE;
  const channels = uvChannels(result);
  const tops = new Map(channels.map((c) => [c.name, flatTops(c.curve)]));
  const width = opts.structureWidth > 0 ? opts.structureWidth : runStructureWidth(result);
  const mw = Number(opts.molecule?.mw);
  const ext = Number(opts.molecule?.ext);
  const haveMass = mw > 0 && ext > 0 && opts.pathCm > 0;
  return summary.fractions.map((f) => {
    const phase = summary.phases.find((p) => p.name === f.phase && p.start <= f.start && f.start < p.end)
      ?? [...summary.phases].reverse().find((p) => p.start <= f.start);
    const waves = channels.map(({ name, nm, curve }) => {
      const saturated = tops.get(name).some((t) => t.to >= f.start && t.from < f.end);
      const maxRaw = maxIn(curve, f.start, f.end);
      if (mode === "morphological") {
        const r = residual(curve, width);
        const area = trapezoidArea(r.curve, f.start, f.end);
        const span = f.end - f.start;
        const withinNoise = !saturated && Math.abs(area) <= r.noise * span;
        const max = maxIn(r.curve, f.start, f.end);
        return {
          nm,
          baseline: span > 0 ? (trapezoidArea(curve, f.start, f.end) - area) / span : valueAt(curve, f.start),
          area: withinNoise ? 0 : area,
          max: max === null ? null : withinNoise ? Math.max(0, max) : max,
          maxRaw, withinNoise, saturated,
        };
      }
      const baseline = mode === "zero" || !phase ? 0
        : mode === "lowest" ? minIn(curve, phase.start, phase.end) : valueAt(curve, phase.start);
      return {
        nm, baseline,
        area: trapezoidArea(curve, f.start, f.end, baseline),
        max: maxRaw === null ? null : maxRaw - baseline,
        maxRaw, withinNoise: false, saturated,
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
