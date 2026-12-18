// Where the focused chromatogram looks: the elution phase, or for a run without one the phase
// that carries the peak.

/** Largest A280 in [a, b], or 0. */
function peakIn(curve, a, b) {
  let m = 0;
  for (let i = 0; i < curve.volume.length; i++) {
    if (curve.volume[i] >= a && curve.volume[i] <= b && curve.amplitude[i] > m) m = curve.amplitude[i];
  }
  return m;
}

/**
 * The volume range to zoom on, as { from, to, phase }. Picks the phase named elution; failing
 * that, the phase with the highest A280. The range starts at the phase's start and runs to its
 * end, cut back when the signal ends long before the phase does (an elution at 1.5 CV of a
 * desalting column is mostly baseline): to the last volume where A280 is above 5 % of the phase
 * maximum, plus 15 % of the stretch from the phase start to there.
 */
export function focusRange(result, summary) {
  const phases = summary.phases.filter((p) => p.volume > 0.05 && !/method settings/i.test(p.name));
  const a280 = result.curves.find((c) => c.name === "UV 1_280");
  if (!phases.length) return null;
  let phase = phases.filter((p) => /elut/i.test(p.name)).sort((x, y) => y.volume - x.volume)[0];
  if (!phase && a280) phase = [...phases].sort((x, y) => peakIn(a280, y.start, y.end) - peakIn(a280, x.start, x.end))[0];
  phase ??= phases[0];
  let to = phase.end;
  if (a280) {
    const max = peakIn(a280, phase.start, phase.end);
    if (max > 5) {
      let last = phase.start;
      for (let i = 0; i < a280.volume.length; i++) {
        const v = a280.volume[i];
        if (v >= phase.start && v <= phase.end && a280.amplitude[i] >= 0.05 * max) last = v;
      }
      to = Math.min(phase.end, last + 0.15 * (last - phase.start));
    }
  }
  return { from: phase.start, to, phase: phase.name };
}
