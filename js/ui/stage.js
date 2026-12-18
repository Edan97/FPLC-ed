// The middle of the workbench: the chromatogram as the chosen section shows it, its bar of
// buttons, the hover readout, dragging across it to set a range and clicking a phase or a fraction.
import { drawChromatogram, nearestIndex } from "../plot.js";
import { shortName } from "../table.js";
import { volumeAt, overPlot, dragRange, indexAt } from "../hits.js";
import { foldPanel } from "../workbench.js";
import { $, h } from "./dom.js";
import { figureOptions, tablesOf, fractionsOf } from "./model.js";
import { copyFigure, downloadFigure } from "./figures.js";

const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2));
const range = (r) => `${fmt(r[0])}–${fmt(r[1])} ml`;

// Shading drawn on the plot (on screen only): the accent for what is picked or kept.
const PICKED = "rgba(42, 120, 214, 0.16)";
const KEPT = "rgba(42, 120, 214, 0.20)";
const EDGE = "rgba(42, 120, 214, 0.95)";
const ALTERNATE = "rgba(11, 11, 11, 0.045)";

/** What the middle shows under the chosen section. */
export function viewOf(s) {
  switch (s.section) {
    case "elution":
      return { which: "focus", range: s.focus.range, drag: "focus" };
    case "method":
      return { which: "overview", range: [0, s.end], click: "phase", phases: true };
    case "fractions":
      return s.fractionsView === "whole"
        ? { which: "overview", range: [0, s.end], click: "fraction", fractions: true }
        : { which: "focus", range: s.focus.range, click: "fraction", fractions: true };
    case "notebook":
      return { images: true };
    default:
      return { which: "overview", range: s.overview.range, drag: s.section === "overview" ? "overview" : null };
  }
}

function bandsFor(s, view) {
  if (view.phases && s.pickedPhase != null) {
    const p = tablesOf(s).phases[s.pickedPhase];
    if (p?.ran) return [{ from: p.start, to: p.end, fill: PICKED, edge: EDGE, edgeWidth: 1.5 }];
  }
  if (view.fractions) {
    return fractionsOf(s).map((f, i) => ({
      from: f.start, to: f.end,
      fill: f.kept ? KEPT : i % 2 ? ALTERNATE : null,
      edge: i === s.pickedFraction ? EDGE : null,
      edgeWidth: 3,
    }));
  }
  return [];
}

export function mountStage(store, { onStatus }) {
  const fit = $("plot-fit");
  const canvas = $("chart");
  const tip = $("tooltip");
  const line = $("crosshair");
  const box = $("drag-box");
  let geom = null;
  let drawn = null; // what the canvas shows: { view, opts }

  // ---------------------------------------------------------------- drawing
  let frame = 0;
  const draw = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const s = store.get();
      const view = s.run ? viewOf(s) : null;
      $("nb-figures").hidden = !view?.images;
      canvas.hidden = !view || view.images;
      if (!view || view.images) {
        geom = null;
        return;
      }
      const cssW = fit.clientWidth;
      const cssH = fit.clientHeight;
      if (!cssW || !cssH) return;
      // Text in proportion to the page: about 13 px tick labels whatever the window.
      const W = Math.min(2600, Math.max(1200, cssW * 1.9));
      const opts = {
        ...figureOptions(s, view.which, { width: W, height: (W * cssH) / cssW }),
        xmin: view.range[0], xmax: view.range[1],
        bands: bandsFor(s, view),
      };
      if (view.phases) opts.showPhases = true;
      if (view.fractions) opts.showFractions = true;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      geom = drawChromatogram(canvas, s.run, opts);
      if (geom) geom.k = W / cssW; // logical units per CSS pixel
      drawn = { view, opts };
      fit.dataset.drag = view.drag ? "range" : "";
      fit.dataset.click = view.click ? "pick" : "";
    });
  };
  new ResizeObserver(draw).observe(fit);

  // ---------------------------------------------------------------- pointer
  const local = (e) => {
    const r = canvas.getBoundingClientRect();
    return { cx: e.clientX - r.left, cy: e.clientY - r.top, x: (e.clientX - r.left) * geom.k, y: (e.clientY - r.top) * geom.k };
  };

  function hover(e) {
    if (!geom || press) return;
    const p = local(e);
    if (!overPlot(geom, p.x, p.y)) {
      tip.hidden = line.hidden = true;
      return;
    }
    const s = store.get();
    const v = volumeAt(geom, p.x);
    line.style.left = `${p.x / geom.k}px`;
    line.style.top = `${geom.top / geom.k}px`;
    line.style.height = `${(geom.bottom - geom.top) / geom.k}px`;
    const phase = [...s.run.phases].reverse().find((ph) => ph.volume <= v);
    let head = `${v.toFixed(2)} ml${phase ? ` · ${phase.name}` : ""}`;
    if (drawn.view.fractions) {
      const f = fractionsOf(s)[indexAt(fractionsOf(s), v)];
      if (f) head += ` · ${f.name}${f.kept ? ", kept" : ""}`;
    }
    const rows = geom.panels.map((pn) => {
      const c = pn.curve;
      const val = c.amplitude[nearestIndex(c.volume, v)];
      return h("div", { className: "t-row" },
        h("span", { className: "swatch", style: `background:${pn.color}` }),
        h("span", {}, shortName(c, s.run.curves)),
        h("span", { className: "t-val" }, `${val.toFixed(Math.min(c.precision ?? 2, 3))} ${c.unit}`.trim()));
    });
    tip.replaceChildren(h("div", { className: "t-head" }, head), ...rows);
    tip.hidden = line.hidden = false;
    const w = fit.clientWidth;
    tip.style.top = `${Math.max(4, p.cy - tip.offsetHeight - 12)}px`;
    tip.style.left = `${p.cx + 14 + tip.offsetWidth > w ? p.cx - tip.offsetWidth - 14 : p.cx + 14}px`;
  }

  let press = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (!geom || e.button !== 0) return;
    const p = local(e);
    if (!overPlot(geom, p.x, p.y)) return;
    press = { x: p.x, cx: p.cx, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
    tip.hidden = line.hidden = true;
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!press) return hover(e);
    if (!drawn.view.drag) return;
    const p = local(e);
    const r = dragRange(geom, press.x, p.x);
    box.hidden = !r;
    if (!r) return;
    const a = Math.max(geom.left, Math.min(press.x, p.x));
    const b = Math.min(geom.right, Math.max(press.x, p.x));
    box.style.left = `${a / geom.k}px`;
    box.style.width = `${(b - a) / geom.k}px`;
    box.style.top = `${geom.top / geom.k}px`;
    box.style.height = `${(geom.bottom - geom.top) / geom.k}px`;
  });
  const release = (e, cancelled) => {
    if (!press) return;
    const p = local(e);
    const start = press;
    press = null;
    box.hidden = true;
    if (cancelled) return;
    const view = drawn.view;
    const r = dragRange(geom, start.x, p.x);
    if (r && view.drag) {
      store.set((s) => ({ ...s, [view.drag]: { ...s[view.drag], preset: "custom", range: r } }));
      return;
    }
    if (r) return;
    const v = volumeAt(geom, start.x);
    const s = store.get();
    if (view.click === "fraction") {
      const fr = fractionsOf(s);
      const i = indexAt(fr, v);
      if (i === -1) return;
      store.set({ kept: { ...s.kept, [i]: !fr[i].kept }, pickedFraction: i });
    } else if (view.click === "phase") {
      const i = indexAt(tablesOf(s).phases, v);
      store.set({ pickedPhase: i === -1 || i === s.pickedPhase ? null : i });
    }
  };
  canvas.addEventListener("pointerup", (e) => release(e, false));
  canvas.addEventListener("pointercancel", (e) => release(e, true));
  canvas.addEventListener("pointerleave", () => {
    if (!press) tip.hidden = line.hidden = true;
  });

  // ---------------------------------------------------------------- the bar over the plot
  const button = (label, onClick, extra = {}) => h("button", { type: "button", className: "btn", on: { click: onClick }, ...extra }, label);
  const copyButtons = (which) => [
    button("Copy image", (e) => copyFigure(e.currentTarget, store.get(), which, (msg) => onStatus(msg, true))),
    button("Download PNG", () => downloadFigure(store.get(), which).catch((err) => onStatus(`Download failed: ${err.message || err}`, true))),
  ];

  function renderBar(s) {
    const bar = $("plot-bar");
    const parts = [];
    if (s.folded) {
      parts.push(button("» Show panel", () => {
        store.set((x) => foldPanel(x, false));
        $("panel-title").focus();
      }, { id: "show-panel" }));
    }
    const name = (text) => h("span", { className: "view-name" }, text);
    const note = (text) => h("span", { className: "view-note" }, text);
    const spacer = h("span", { className: "spacer" });
    switch (s.section) {
      case "run":
        parts.push(name("Whole run"), spacer);
        break;
      case "overview": {
        const whole = s.overview.preset === "whole";
        parts.push(name(whole ? "Whole run" : `Whole run, ${range(s.overview.range)}`), spacer);
        if (!whole) parts.push(button("Reset zoom", () => store.set((x) => ({ ...x, overview: { ...x.overview, preset: "whole", range: [0, x.end] } }))));
        parts.push(...copyButtons("overview"));
        break;
      }
      case "elution": {
        const auto = s.focus.preset === "auto";
        parts.push(name("Elution"), note(auto && s.auto ? `${s.auto.phase}, ${range(s.focus.range)}, automatic` : range(s.focus.range)), spacer);
        if (!auto && s.auto) {
          parts.push(button("Back to automatic", () => store.set((x) => ({ ...x, focus: { ...x.focus, preset: "auto", range: [x.auto.from, x.auto.to] } }))));
        }
        parts.push(...copyButtons("focus"));
        break;
      }
      case "method": {
        const p = s.pickedPhase != null ? tablesOf(s).phases[s.pickedPhase] : null;
        parts.push(name("Whole run, by phase"), note(p ? `${p.name}${p.ran ? `, ${range([p.start, p.end])}` : ", not run"}` : ""), spacer);
        if (p) parts.push(button("Clear", () => store.set({ pickedPhase: null })));
        break;
      }
      case "fractions": {
        const seg = h("span", { className: "seg", attrs: { role: "group", "aria-label": "Show" } },
          ...[["elution", "Elution"], ["whole", "Whole run"]].map(([v, label]) =>
            button(label, () => store.set({ fractionsView: v }), { attrs: { "aria-pressed": String(s.fractionsView === v) } })));
        parts.push(name("Fractions"), spacer, seg);
        break;
      }
      case "notebook":
        parts.push(name("Figures for the block"), note("as copied, 1600 px wide"), spacer);
        break;
      default:
    }
    bar.replaceChildren(...parts);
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

  // ---------------------------------------------------------------- the summary under the plot
  function summary(s) {
    if (s.status.error) return s.status.text;
    if (!s.run) return s.status.text;
    switch (s.section) {
      case "overview": {
        const { width, height } = figureOptions(s, "overview");
        return `${range(s.overview.range)} · copied at ${width} × ${height} px`;
      }
      case "elution":
        return range(s.focus.range);
      case "method": {
        const t = tablesOf(s).phases;
        return `${t.filter((p) => p.tick).length} of ${t.length} phases in the notebook`;
      }
      case "fractions": {
        const fr = fractionsOf(s);
        return fr.length ? `${fr.filter((f) => f.kept).length} of ${fr.length} fractions kept` : "No fractions collected";
      }
      case "notebook":
        return s.blockDirty ? "Block edited by hand" : "";
      default:
        return `${s.curves.length} curves · ${s.summary.phases.length} phases · UNICORN ${s.run.info.UNICORNVersion ?? ""}`.trim();
    }
  }

  let last = [];
  return function renderStage(s, before) {
    const text = summary(s);
    const el = $("hint-summary");
    if (el.textContent !== text) el.textContent = text;
    el.style.color = s.status.error ? "var(--error)" : "";
    const keys = [s.section, s.folded, s.overview, s.focus, s.fractionsView, s.pickedPhase, s.auto, s.end];
    if (keys.some((k, i) => k !== last[i])) renderBar(s);
    last = keys;
    if (!before || s.figures !== before.figures || s.section !== before.section) renderImages(s);
    const watch = ["run", "section", "overview", "focus", "style", "fractionsView", "pickedPhase", "pickedFraction", "kept", "ticks", "form", "baseline", "pathCm", "loaded"];
    if (!before || watch.some((k) => s[k] !== before[k])) draw();
  };
}
