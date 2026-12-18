// The two figures as they are copied, downloaded and put into the notebook block.
import { drawChromatogram } from "../plot.js";
import { figureOptions, baseName } from "./model.js";
import { flash, save } from "./dom.js";

export const FIGURE_NAMES = { overview: "chromatogram", focus: "elution" };
const NOTEBOOK_WIDTH = 1600; // the images in the block are PNGs this many pixels wide

/** A figure drawn on a canvas of its own, `res` pixels per logical unit. */
export function figureCanvas(s, which, res = 1, size) {
  const opts = figureOptions(s, which, size);
  const canvas = document.createElement("canvas");
  canvas.width = opts.width * res;
  canvas.height = opts.height * res;
  drawChromatogram(canvas, s.run, opts);
  return canvas;
}

/** The key that says whether the block's figures need drawing again. */
export function figuresKey(s) {
  const o = ["overview", "focus"].map((w) => {
    const f = figureOptions(s, w);
    return { ...f, curves: f.curves.map((c) => c.name) };
  });
  return JSON.stringify([s.run?.name, o]);
}

/** Both figures as PNG data URLs at the notebook's width. */
export function figureUrls(s) {
  const { width, height } = figureOptions(s, "overview");
  const size = { width: NOTEBOOK_WIDTH, height: Math.round((NOTEBOOK_WIDTH * height) / width) };
  const url = (which) => figureCanvas(s, which, 1, size).toDataURL("image/png");
  return { key: figuresKey(s), overview: url("overview"), focus: url("focus") };
}

export async function copyFigure(btn, s, which, onRefused) {
  try {
    const canvas = figureCanvas(s, which, 2);
    // Pass a promise so the write starts inside the click (Safari requires that).
    const png = new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    flash(btn, true);
  } catch (err) {
    console.error(err);
    flash(btn, false);
    onRefused?.("This browser blocked copying the image. Download the PNG instead.");
  }
}

export async function downloadFigure(s, which, res = 2) {
  const blob = await new Promise((r) => figureCanvas(s, which, res).toBlob(r, "image/png"));
  save(blob, `${baseName(s.run)}_${FIGURE_NAMES[which]}.png`);
}
