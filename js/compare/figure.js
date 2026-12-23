// The comparison as a figure, drawn by plot.js (the same routine as the two figures of a run):
// on a canvas for the page and the PNG, and through js/svg.js for the SVG.
import { drawChromatogram } from "../plot.js";
import { svgCanvas } from "../svg.js";
import { ALIGNS, effectiveAlign, seriesOf, fullRange, viewRange } from "./model.js";

export const SIZE = { width: 1600, height: 900 }; // logical units, as the run's figures
const NO_RUN = { curves: [], phases: [], fractions: [] }; // a comparison has no phases or fractions of its own

/** What plot.js is given: the curves, the range, and what zero on the axis is. Null with nothing to draw. */
export function figureOptions(state, data, size = SIZE) {
  const curves = seriesOf(state, data);
  const full = fullRange(curves);
  if (!full) return null;
  const [xmin, xmax] = viewRange(state, full);
  return {
    curves, compare: true, xmin, xmax, showPhases: false, showFractions: false, title: "", subtitle: "",
    xLabel: ALIGNS[effectiveAlign(state)].axis, width: size.width, height: size.height, full,
  };
}

/** Draws onto a canvas; returns the geometry, or null with nothing to draw. */
export function drawCompare(canvas, state, data, size = SIZE) {
  const opts = figureOptions(state, data, size);
  if (!opts) return null;
  return drawChromatogram(canvas, NO_RUN, opts);
}

/** The figure as an SVG document (text). `measure(text, font)` is a text's width in logical units. */
export function compareSvg(state, data, measure, size = SIZE) {
  const opts = figureOptions(state, data, size);
  if (!opts) return null;
  const target = svgCanvas(size.width, size.height, measure);
  drawChromatogram(target.canvas, NO_RUN, opts);
  return target.svg();
}

/** A width for text in a browser: a canvas of its own measures it. */
export function browserMeasure() {
  const ctx = document.createElement("canvas").getContext("2d");
  return (text, font) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}
