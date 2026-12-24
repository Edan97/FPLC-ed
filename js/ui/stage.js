// The two figures in the column, each at the proportions it is copied at, with the bar over each:
// the hover readout, dragging across a figure to zoom it, and clicking to pick what is under the
// pointer. Also the bars' buttons for the other parts, and the dock's link to the other end of a
// pick when that end is out of view and the place it was made is in view.
//
// The click rule: a click picks the phase under the pointer and the fraction under it, if any, and
// their rows are marked in the Method and Fractions tables; a click on what is already picked lets
// it go. While Fractions is the chosen section, a click on a fraction also keeps it or lets it go.
// A drag zooms the figure dragged on, whatever the section.
import { drawChromatogram, nearestIndex } from "../plot.js";
import { shortName } from "../table.js";
import { volumeAt, overPlot, dragRange, indexAt } from "../hits.js";
import { foldPanel } from "../workbench.js";
import { $, h } from "./dom.js";
import { figureOptions, tablesOf, fractionsOf } from "./model.js";
import { morphologicalBaseline, runStructureWidth, uvChannels } from "../areas.js";
import { copyFigure, downloadFigure } from "./figures.js";
import { scrollColumnTo, inView } from "./shell.js";

const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2));
const range = (r) => `${fmt(r[0])}–${fmt(r[1])} ml`;

// Shading drawn on the figures (on screen only): the accent for what is picked or kept.
const PICKED = "rgba(42, 120, 214, 0.16)";
const KEPT = "rgba(42, 120, 214, 0.20)";
const EDGE = "rgba(42, 120, 214, 0.95)";
const ALTERNATE = "rgba(11, 11, 11, 0.045)";

const PART = { overview: "overview", focus: "elution" };

/** The on-screen shading of one figure: the picked phase, and the fractions kept and picked. */
export function bandsFor(s, which) {
  const bands = [];
  if (s.style.showPhases && s.pickedPhase != null) {
    const p = tablesOf(s).phases[s.pickedPhase];
    if (p?.ran) bands.push({ from: p.start, to: p.end, fill: PICKED, edge: EDGE, edgeWidth: 1.5 });
  }
  if (s.style.showFractions) {
    fractionsOf(s).forEach((f, i) => {
      const fill = f.kept ? KEPT : which === "focus" && i % 2 ? ALTERNATE : null;
      const edge = i === s.pickedFraction ? EDGE : null;
      if (fill || edge) bands.push({ from: f.start, to: f.end, fill, edge, edgeWidth: 3 });
    });
  }
  return bands;
}

/**
 * The baselines drawn on the figures (on screen only): under the morphological baseline, the
 * floor each recorded UV trace's areas are taken above, under its own trace.
 */
export function baselinesFor(s) {
  if (s.baseline !== "morphological" || !s.run) return [];
  const width = runStructureWidth(s.run);
  return uvChannels(s.run).map(({ name, curve }) => ({ of: name, amplitude: morphologicalBaseline(curve, width) }));
}

/** The figure a fraction or phase is best seen on: the elution figure if it lies within its range. */
function figureFor(s, from, to) {
  const [a, b] = s.focus.range;
  return from >= a - 1e-9 && to <= b + 1e-9 ? "focus" : "overview";
}

export function mountStage(store, { onStatus }) {
  const col = $("main");
  const figs = {};
  for (const which of ["overview", "focus"]) {
    const box = document.querySelector(`[data-figure="${which}"]`);
    figs[which] = {
      which, box,
      canvas: box.querySelector("canvas"),
      tip: box.querySelector(".tooltip"),
      line: box.querySelector(".crosshair"),
      drag: box.querySelector(".drag-box"),
      geom: null,
    };
  }

  // ---------------------------------------------------------------- drawing
  // Each figure is as wide as the column allows, at its copy proportions, and never taller than
  // the column less its bar, so a figure and its bar are seen whole.
  let frame = 0;
  const draw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const s = store.get();
      if (!s.run) return;
      const bar = $("part-overview").querySelector(".part-bar").offsetHeight || 44;
      for (const f of Object.values(figs)) {
        const opts = { ...figureOptions(s, f.which), bands: bandsFor(s, f.which), baselines: baselinesFor(s) };
        const room = f.box.parentElement.clientWidth - 24;
        if (room <= 0) continue;
        const tallest = Math.max(160, col.clientHeight - bar - 12 - 16);
        let w = room;
        let hgt = (w * opts.height) / opts.width;
        if (hgt > tallest) {
          hgt = tallest;
          w = (hgt * opts.width) / opts.height;
        }
        w = Math.floor(w);
        hgt = Math.floor(hgt);
        const dpr = window.devicePixelRatio || 1;
        f.canvas.style.width = `${w}px`;
        f.canvas.style.height = `${hgt}px`;
        f.canvas.width = Math.round(w * dpr);
        f.canvas.height = Math.round(hgt * dpr);
        f.geom = drawChromatogram(f.canvas, s.run, opts);
        if (f.geom) f.geom.k = opts.width / w; // logical units per CSS pixel
        f.box.dataset.drag = "range";
      }
      positionDock();
    });
  };
  new ResizeObserver(draw).observe(col);

  // ---------------------------------------------------------------- pointer
  const local = (f, e) => {
    const r = f.canvas.getBoundingClientRect();
    const b = f.box.getBoundingClientRect();
    return {
      cx: e.clientX - b.left, cy: e.clientY - b.top, ox: r.left - b.left, oy: r.top - b.top,
      x: (e.clientX - r.left) * f.geom.k, y: (e.clientY - r.top) * f.geom.k,
    };
  };
  const place = (f, el, a, b, p) => {
    el.style.left = `${p.ox + a / f.geom.k}px`;
    el.style.width = b == null ? "" : `${(b - a) / f.geom.k}px`;
    el.style.top = `${p.oy + f.geom.top / f.geom.k}px`;
    el.style.height = `${(f.geom.bottom - f.geom.top) / f.geom.k}px`;
  };

  function hover(f, e) {
    if (!f.geom || press) return;
    const p = local(f, e);
    if (!overPlot(f.geom, p.x, p.y)) {
      f.tip.hidden = f.line.hidden = true;
      return;
    }
    const s = store.get();
    const v = volumeAt(f.geom, p.x);
    place(f, f.line, p.x, null, p);
    const phase = [...s.run.phases].reverse().find((ph) => ph.volume <= v);
    let head = `${v.toFixed(2)} ml${phase ? ` · ${phase.name}` : ""}`;
    const fr = fractionsOf(s);
    const fi = indexAt(fr, v);
    if (fi !== -1) head += ` · ${fr[fi].name}${fr[fi].kept ? ", retained" : ""}`;
    const rows = f.geom.panels.map((pn) => {
      const c = pn.curve;
      const val = c.amplitude[nearestIndex(c.volume, v)];
      return h("div", { className: "t-row" },
        h("span", { className: "swatch", style: `background:${pn.color}` }),
        h("span", {}, shortName(c, s.run.curves)),
        h("span", { className: "t-val" }, `${val.toFixed(Math.min(c.precision ?? 2, 3))} ${c.unit}`.trim()));
    });
    f.tip.replaceChildren(h("div", { className: "t-head" }, head), ...rows);
    f.tip.hidden = f.line.hidden = false;
    const w = f.box.clientWidth;
    f.tip.style.top = `${Math.max(4, p.cy - f.tip.offsetHeight - 12)}px`;
    f.tip.style.left = `${p.cx + 14 + f.tip.offsetWidth > w ? p.cx - f.tip.offsetWidth - 14 : p.cx + 14}px`;
  }

  let press = null;
  function pick(v) {
    const s = store.get();
    const phase = indexAt(tablesOf(s).phases, v);
    const fr = fractionsOf(s);
    const fraction = indexAt(fr, v);
    if (s.section === "fractions" && fraction !== -1) {
      store.set({ kept: { ...s.kept, [fraction]: !fr[fraction].kept }, pickedFraction: fraction, pickedPhase: phase === -1 ? null : phase, pickedFrom: "figure" });
      return;
    }
    const same = phase === (s.pickedPhase ?? -1) && fraction === (s.pickedFraction ?? -1);
    store.set(same
      ? { pickedPhase: null, pickedFraction: null, pickedFrom: null }
      : { pickedPhase: phase === -1 ? null : phase, pickedFraction: fraction === -1 ? null : fraction, pickedFrom: "figure" });
  }

  for (const f of Object.values(figs)) {
    const { canvas } = f;
    canvas.addEventListener("pointerdown", (e) => {
      if (!f.geom || e.button !== 0) return;
      const p = local(f, e);
      if (!overPlot(f.geom, p.x, p.y)) return;
      press = { f, x: p.x };
      canvas.setPointerCapture(e.pointerId);
      f.tip.hidden = f.line.hidden = true;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!press) return hover(f, e);
      if (press.f !== f) return;
      const p = local(f, e);
      const r = dragRange(f.geom, press.x, p.x);
      f.drag.hidden = !r;
      if (!r) return;
      place(f, f.drag, Math.max(f.geom.left, Math.min(press.x, p.x)), Math.min(f.geom.right, Math.max(press.x, p.x)), p);
    });
    const release = (e, cancelled) => {
      if (!press || press.f !== f) return;
      const p = local(f, e);
      const start = press;
      press = null;
      f.drag.hidden = true;
      if (cancelled) return;
      const r = dragRange(f.geom, start.x, p.x);
      if (r) {
        store.set((s) => ({ ...s, [f.which]: { ...s[f.which], preset: "custom", range: r } }));
        return;
      }
      pick(volumeAt(f.geom, start.x));
    };
    canvas.addEventListener("pointerup", (e) => release(e, false));
    canvas.addEventListener("pointercancel", (e) => release(e, true));
    canvas.addEventListener("pointerleave", () => {
      if (!press) f.tip.hidden = f.line.hidden = true;
    });
  }

  // ---------------------------------------------------------------- the dock: the other end of a pick
  // A pick made on a figure has its rows below; a pick made in a table is shown on a figure above.
  // When that other end is out of view, one link says where it is. Nothing scrolls by itself.
  const jump = $("jump");
  let target = null;
  jump.addEventListener("click", () => {
    if (!target) return;
    scrollColumnTo(target.el, { centre: target.centre });
    if (target.focus) target.focus.focus({ preventScroll: true });
  });
  function otherEnd(s) {
    if (!s.run || !s.pickedFrom) return null;
    if (s.pickedFrom === "figure") {
      if (s.pickedFraction != null) {
        const row = $("fraction-table").tBodies[0].rows[s.pickedFraction];
        return row && { el: row, centre: true, label: `${fractionsOf(s)[s.pickedFraction]?.name} in the fraction table ↓` };
      }
      if (s.pickedPhase != null) {
        const row = [...$("summary-table").tBodies[0].rows].find((r) => r.dataset.pick === String(s.pickedPhase));
        return row && { el: row, centre: true, label: `${tablesOf(s).phases[s.pickedPhase]?.name} in the method ↓` };
      }
      return null;
    }
    // picked in a table: shown on a figure, if the marks are on
    let which = null;
    if (s.pickedFrom === "fractions" && s.pickedFraction != null && s.style.showFractions) {
      const f = fractionsOf(s)[s.pickedFraction];
      if (f) which = figureFor(s, f.start, f.end);
    } else if (s.pickedFrom === "method" && s.pickedPhase != null && s.style.showPhases) {
      const p = tablesOf(s).phases[s.pickedPhase];
      if (p?.ran) which = figureFor(s, p.start, p.end) === "focus" && p.end - p.start < (s.overview.range[1] - s.overview.range[0]) / 4 ? "focus" : "overview";
    }
    if (!which) return null;
    return { el: $(`part-${PART[which]}`), centre: false, label: `Shown on the ${which === "focus" ? "elution figure" : "overview"} ↑` };
  }
  // The link stays only while the place the pick was made is in view: read on, and it goes.
  const origin = (s) => (s.pickedFrom === "figure"
    ? inView($("part-overview")) || inView($("part-elution"))
    : inView($(`part-${s.pickedFrom}`)));
  function positionDock() {
    const s = store.get();
    target = otherEnd(s);
    const show = !!target && origin(s) && !inView(target.el);
    jump.hidden = !show;
    if (show && jump.textContent !== target.label) jump.textContent = target.label;
  }
  col.addEventListener("scroll", () => requestAnimationFrame(positionDock), { passive: true });

  // ---------------------------------------------------------------- the parts' bars
  const button = (label, onClick, extra = {}) => h("button", { type: "button", className: "btn", on: { click: onClick }, ...extra }, label);
  const copyButtons = (which) => [
    button("Copy image", (e) => copyFigure(e.currentTarget, store.get(), which, (msg) => onStatus(msg, true))),
    button("Download PNG", () => downloadFigure(store.get(), which).catch((err) => onStatus(`Download failed: ${err.message || err}`, true))),
  ];
  const showPanel = (s) => (s.folded
    ? [button("» Show panel", () => {
      store.set((x) => foldPanel(x, false));
      $("panel-title").focus();
    })]
    : []);
  const extra = (part, ...nodes) => document.querySelector(`[data-extra="${part}"]`).replaceChildren(...nodes);

  function renderBars(s) {
    const { width, height } = figureOptions(s, "overview");
    const whole = s.overview.preset === "whole";
    $("overview-note").textContent = `${whole ? "Whole run" : range(s.overview.range)} · copied at ${width} × ${height} px`;
    extra("overview",
      ...showPanel(s),
      ...(whole ? [] : [button("Reset zoom", () => store.set((x) => ({ ...x, overview: { ...x.overview, preset: "whole", range: [0, x.end] } })))]),
      ...copyButtons("overview"));

    const auto = s.focus.preset === "auto";
    $("elution-note").textContent = auto && s.auto ? `${s.auto.phase}, ${range(s.focus.range)}, automatic` : range(s.focus.range);
    extra("elution",
      ...showPanel(s),
      ...(!auto && s.auto ? [button("Back to automatic", () => store.set((x) => ({ ...x, focus: { ...x.focus, preset: "auto", range: [x.auto.from, x.auto.to] } })))] : []),
      ...copyButtons("focus"));

    const p = s.pickedPhase != null ? tablesOf(s).phases[s.pickedPhase] : null;
    extra("method",
      ...showPanel(s),
      ...(p ? [h("span", { className: "part-note" }, `${p.name}${p.ran ? `, ${range([p.start, p.end])}` : ", not run"}`),
        button("Clear", () => store.set({ pickedPhase: null, pickedFrom: null }))] : []));
    extra("run", ...showPanel(s));
    extra("fractions", ...showPanel(s));
    extra("notebook", ...showPanel(s));
  }

  // ---------------------------------------------------------------- the notebook's figures
  function renderImages(s) {
    for (const which of ["overview", "focus"]) {
      const img = $(`nb-fig-${which}`);
      const url = s.figures[which];
      if (url && img.getAttribute("src") !== url) img.setAttribute("src", url);
      img.hidden = !url;
    }
  }

  let last = [];
  return function renderStage(s, before) {
    const err = $("dock-error");
    const showErr = !!(s.loaded && s.status.error);
    err.hidden = !showErr;
    if (showErr && err.textContent !== s.status.text) err.textContent = s.status.text;
    if (!s.run) return;
    const keys = [s.folded, s.overview, s.focus, s.pickedPhase, s.auto, s.end, s.style, tablesOf(s)];
    if (keys.some((k, i) => k !== last[i])) renderBars(s);
    last = keys;
    if (!before || s.figures !== before.figures) renderImages(s);
    const watch = ["run", "overview", "focus", "style", "pickedPhase", "pickedFraction", "kept", "ticks", "baseline", "pathCm", "loaded", "folded"];
    if (!before || watch.some((k) => s[k] !== before[k])) draw();
    else requestAnimationFrame(positionDock);
  };
}
