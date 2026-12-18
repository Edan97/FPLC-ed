// The workbench's frame: the strip of sections, the panel with its head and fold, the sheet's
// tabs and divider, and the hint line under the chromatogram.
import {
  SECTIONS, SECTION_GROUPS, SECTION_NAMES, SHEET_TABS, TAB_NAMES, available, chooseSection, pickTab, foldPanel,
  sectionAfterKey, tabAfterKey, sheetLimits, clampSheet, sheetAfterKey,
} from "../workbench.js";
import { changed } from "../store.js";
import { $, h } from "./dom.js";

// Drawn for FPLC-ed, in the manner of gel-ed's strip (24 x 24, stroked).
const ICONS = {
  run: ["M7 3h7l5 5v13H7z", "M14 3v5h5", "M10 13h6M10 17h6"],
  overview: ["M4 4v16h16", "M6.5 17c2.5 0 3-10 5-10s2.5 10 5 10H19"],
  elution: ["M15 15l5 5", "M6.5 12.5c1.2 0 1.6-5 3.5-5s2.3 5 3.5 5"],
  method: ["M4 6h2M4 12h2M4 18h2", "M9 6h11M9 12h11M9 18h7"],
  fractions: ["M5 4h5M14 4h5", "M6 4v13a1.5 1.5 0 0 0 3 0V4M15 4v13a1.5 1.5 0 0 0 3 0V4", "M6 12h3"],
  notebook: ["M6 3h11a2 2 0 0 1 2 2v16H8a2 2 0 0 1-2-2z", "M6 18a2 2 0 0 1 2-2h11", "M10 7h5"],
};

/** What a click or a drag does under each section, in one line. */
export const HINTS = {
  run: "Drop another export on the chromatogram to open it.",
  overview: "Drag across the plot to zoom in. Hover for values.",
  elution: "Drag across the plot to set the elution figure's range.",
  method: "Click a phase on the plot or in the table to mark it on both.",
  fractions: "Click a fraction on the plot to keep it or not.",
  notebook: "The two figures as they go into the block.",
};

function icon(section) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "tool-icon");
  svg.setAttribute("aria-hidden", "true");
  if (section === "elution") {
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    c.setAttribute("cx", "10");
    c.setAttribute("cy", "10");
    c.setAttribute("r", "6.5");
    svg.append(c);
  }
  for (const d of ICONS[section]) {
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

export function mountShell(store) {
  const firsts = new Set(SECTION_GROUPS.slice(1).map((g) => g[0]));
  const tools = new Map();

  // ---- the strip: one stop for Tab, arrows/Home/End move and choose
  const go = (section) => {
    if (!section) return;
    store.set((s) => chooseSection(s, section));
    tools.get(store.get().section)?.focus();
  };
  for (const section of SECTIONS) {
    const b = h("button", {
      type: "button", className: "tool", id: `section-${section}`,
      attrs: { role: "tab", "aria-controls": "panel", "data-group-start": firsts.has(section) ? "true" : null },
      on: {
        click: () => {
          const s = store.get();
          if (s.section === section) store.set((x) => foldPanel(x, !x.folded));
          else go(section);
        },
        keydown: (e) => {
          const to = sectionAfterKey(store.get(), e.key);
          if (to === null) return;
          e.preventDefault();
          go(to);
        },
      },
    }, icon(section), SECTION_NAMES[section]);
    tools.set(section, b);
    $("strip").append(b);
  }

  // ---- the panel's fold, and Show panel in the plot's bar
  $("fold").addEventListener("click", () => {
    store.set((s) => foldPanel(s, true));
    tools.get(store.get().section)?.focus();
  });

  // ---- the sheet's tabs
  const tabs = new Map();
  const pick = (tab) => {
    store.set((s) => pickTab(s, tab));
    tabs.get(store.get().sheet)?.focus();
  };
  for (const tab of SHEET_TABS) {
    const b = h("button", {
      type: "button", id: `tab-button-${tab}`,
      attrs: { role: "tab", "aria-controls": `tab-${tab}` },
      on: {
        click: () => pick(tab),
        keydown: (e) => {
          const to = tabAfterKey(store.get().sheet, e.key);
          if (to === null) return;
          e.preventDefault();
          pick(to);
        },
      },
    }, TAB_NAMES[tab]);
    tabs.set(tab, b);
    $("sheet-tabs").append(b);
  }

  // ---- the divider: drag or arrow keys make the sheet taller or shorter
  const divider = $("divider");
  const sheet = $("sheet");
  const plot = $("plot-fit");
  const limits = () => sheetLimits(sheet.getBoundingClientRect().height, plot.getBoundingClientRect().height);
  let drag = null;
  divider.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, from: sheet.getBoundingClientRect().height, limits: limits() };
  });
  divider.addEventListener("pointermove", (e) => {
    if (!drag) return;
    store.set({ sheetHeight: Math.round(clampSheet(drag.from + drag.y - e.clientY, drag.limits)) });
  });
  const end = () => { drag = null; };
  divider.addEventListener("pointerup", end);
  divider.addEventListener("pointercancel", end);
  divider.addEventListener("keydown", (e) => {
    const next = sheetAfterKey(e.key, sheet.getBoundingClientRect().height, limits());
    if (next === null) return;
    e.preventDefault();
    store.set({ sheetHeight: Math.round(next) });
  });
  const readOut = () => {
    const now = sheet.getBoundingClientRect().height;
    const { min, max } = limits();
    divider.setAttribute("aria-valuenow", String(Math.round(now)));
    divider.setAttribute("aria-valuemin", String(min));
    divider.setAttribute("aria-valuemax", String(Math.round(max)));
  };
  new ResizeObserver(readOut).observe(plot);

  return function renderShell(s, before) {
    if (changed(s, before, "loaded", "section", "sheet", "folded")) {
      $("frame").dataset.panel = s.folded ? "folded" : "open";
      for (const [section, b] of tools) {
        const on = section === s.section;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        b.disabled = !available(s, section);
      }
      $("panel-title").textContent = SECTION_NAMES[s.section];
      $("fold").hidden = !s.loaded;
      for (const sec of document.querySelectorAll("[data-section]")) sec.hidden = sec.dataset.section !== s.section;
      for (const [tab, b] of tabs) {
        const on = tab === s.sheet;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
        $(`tab-${tab}`).hidden = !on;
      }
      $("sheet").hidden = !s.loaded;
      $("divider").hidden = !s.loaded;
      $("plot-bar").hidden = !s.loaded;
      $("plot-fit").hidden = !s.loaded;
      $("dropzone").hidden = s.loaded;
      $("hint-tool").textContent = SECTION_NAMES[s.section];
      const line = s.loaded ? HINTS[s.section] : "Drop an export on the middle, or choose a file.";
      $("hint-text").textContent = line;
      $("hint-text").title = line;
      $("hint-live").textContent = `${SECTION_NAMES[s.section]}. ${line}`;
    }
    if (changed(s, before, "sheetHeight")) {
      $("sheet").style.height = s.sheetHeight == null ? "" : `${s.sheetHeight}px`;
      readOut();
    }
  };
}
