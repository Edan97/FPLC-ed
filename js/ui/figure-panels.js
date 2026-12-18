// The Chromatogram and Elution panels: which curves each figure shows, its range, and how both
// figures look.
import { curveColor } from "../plot.js";
import { shortName } from "../table.js";
import { typedRange } from "../hits.js";
import { changed } from "../store.js";
import { $, h } from "./dom.js";
import { DEFAULT_CURVES, phaseRanges, presetRange } from "./model.js";

const ml = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));

export function mountFigurePanels(store) {
  const setView = (which, change) => store.set((s) => ({ ...s, [which]: { ...s[which], ...change } }));

  // curves
  for (const b of document.querySelectorAll("[data-curves]")) {
    b.addEventListener("click", () => {
      const s = store.get();
      const which = b.dataset.fig;
      const names = new Set(s.curves.map((c) => c.name));
      const curves = { default: DEFAULT_CURVES.filter((n) => names.has(n)), none: [], same: s.overview.curves }[b.dataset.curves];
      setView(which, { curves: [...curves] });
    });
  }

  // ranges: a preset, or two typed volumes
  for (const which of ["overview", "focus"]) {
    $(`${which}-preset`).addEventListener("change", (e) => {
      const s = store.get();
      const r = presetRange(s, e.target.value);
      setView(which, r ? { preset: e.target.value, range: r } : { preset: "custom" });
    });
    for (const id of [`${which}-from`, `${which}-to`]) {
      $(id).addEventListener("input", () => {
        const r = typedRange($(`${which}-from`).value, $(`${which}-to`).value, store.get().end);
        if (r) setView(which, { preset: "custom", range: r });
      });
    }
  }

  // how both figures look
  const setStyle = (change) => store.set((s) => ({ ...s, style: { ...s.style, ...change } }));
  for (const b of document.querySelectorAll("[data-layout]")) b.addEventListener("click", () => setStyle({ layout: b.dataset.layout }));
  $("show-phases").addEventListener("change", (e) => setStyle({ showPhases: e.target.checked }));
  $("show-fractions").addEventListener("change", (e) => setStyle({ showFractions: e.target.checked }));
  $("show-subtitle").addEventListener("change", (e) => setStyle({ subtitle: e.target.checked }));
  $("title").addEventListener("input", (e) => setStyle({ title: e.target.value }));
  $("size").addEventListener("change", (e) => setStyle({ size: e.target.value }));

  // The first few curves (the order puts A280, conductivity, %B, A214 and pH first) and any
  // ticked; the rest behind More curves.
  const SHOWN = 6;
  const more = { overview: false, focus: false };
  function curveList(s, which) {
    const on = new Set(s[which].curves);
    const listed = s.curves.filter((c, i) => more[which] || i < SHOWN || on.has(c.name));
    const hiddenCount = s.curves.length - listed.length;
    const toggle = s.curves.length > SHOWN
      ? h("button", {
        type: "button", className: "link", style: "align-self:flex-start;margin-top:4px;font-size:12px",
        on: { click: () => { more[which] = !more[which]; listEl(which).replaceChildren(...curveList(store.get(), which)); } },
      }, more[which] ? "Fewer curves" : `More curves (${hiddenCount})`)
      : null;
    return [...listed.map((c) => h("label", {},
      h("input", {
        type: "checkbox", checked: on.has(c.name), value: c.name,
        on: {
          change: (e) => {
            const now = new Set(store.get()[which].curves);
            if (e.target.checked) now.add(c.name);
            else now.delete(c.name);
            // keep the strip's order
            setView(which, { curves: store.get().curves.map((k) => k.name).filter((n) => now.has(n)) });
          },
        },
      }),
      h("span", { className: "swatch", style: `background:${curveColor(c)}` }),
      h("span", { title: c.name }, shortName(c, s.run.curves)),
      h("span", { className: "unit" }, c.unit))), toggle].filter(Boolean);
  }
  const listEl = (which) => document.querySelector(`[data-curve-list="${which}"]`);

  function presets(s, which) {
    const opts = [];
    if (which === "focus" && s.auto) opts.push(new Option(`Elution, automatic (${s.auto.phase})`, "auto"));
    opts.push(new Option(`Whole run (0–${ml(s.end)} ml)`, "whole"));
    phaseRanges(s).forEach((p, i) => opts.push(new Option(`${p.label} (${ml(p.from)}–${ml(p.to)} ml)`, `phase:${i}`)));
    opts.push(new Option("Typed or dragged", "custom"));
    return opts;
  }

  /** Put a figure's range in its boxes, unless the person is typing in them. */
  function showRange(which, view) {
    for (const [i, id] of [[0, `${which}-from`], [1, `${which}-to`]]) {
      const box = $(id);
      if (document.activeElement !== box) box.value = view.range[i].toFixed(2);
    }
    $(`${which}-preset`).value = view.preset;
  }

  return function renderFigurePanels(s, before) {
    if (!s.run) return;
    if (changed(s, before, "run")) {
      $("overview-preset").replaceChildren(...presets(s, "overview"));
      $("focus-preset").replaceChildren(...presets(s, "focus"));
    }
    if (changed(s, before, "run", "overview")) {
      listEl("overview").replaceChildren(...curveList(s, "overview"));
      showRange("overview", s.overview);
    }
    if (changed(s, before, "run", "focus")) {
      listEl("focus").replaceChildren(...curveList(s, "focus"));
      showRange("focus", s.focus);
      $("focus-note").textContent = s.focus.preset === "auto"
        ? "From the start of the phase to a little after the signal ends."
        : s.auto ? "" : "No elution phase found: the whole run to start with.";
    }
    if (changed(s, before, "run", "style")) {
      for (const b of document.querySelectorAll("[data-layout]")) b.setAttribute("aria-pressed", String(b.dataset.layout === s.style.layout));
      $("show-phases").checked = s.style.showPhases;
      $("show-fractions").checked = s.style.showFractions;
      $("show-subtitle").checked = s.style.subtitle;
      if (document.activeElement !== $("title")) $("title").value = s.style.title;
      $("size").value = s.style.size;
    }
  };
}
