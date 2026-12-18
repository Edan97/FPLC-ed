// The workbench's frame: the strip of sections, the panel with its head and fold, and the
// right-hand column that holds every part of the run. Choosing a section scrolls the column to its
// part; scrolling the column by hand chooses the section in view. The column is the only thing on
// the page that scrolls up and down.
import {
  SECTIONS, SECTION_GROUPS, SECTION_NAMES, available, chooseSection, followScroll, foldPanel,
  sectionAfterKey, partInView,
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

const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** Scroll the column so `el` is at its top (or, with `centre`, in its middle), smoothly. */
export function scrollColumnTo(el, { centre = false } = {}) {
  const col = $("main");
  const c = col.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const at = col.scrollTop + r.top - c.top;
  const top = centre ? at - (c.height - r.height) / 2 : at;
  col.scrollTo({ top: Math.max(0, top), behavior: smooth() });
}

/** Whether any of `el` is in the column's view. */
export function inView(el) {
  if (!el || el.hidden) return false;
  const c = $("main").getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return r.bottom > c.top + 8 && r.top < c.bottom - 8 && r.height > 0;
}

/** A field in the panel being typed in, which the panel must not be switched away from. */
const typing = () => {
  const a = document.activeElement;
  return !!a && $("panel").contains(a) && (a.matches("input:not([type=checkbox]):not([type=radio]), select, textarea") || a.isContentEditable);
};

export function mountShell(store) {
  const firsts = new Set(SECTION_GROUPS.slice(1).map((g) => g[0]));
  const tools = new Map();
  const col = $("main");
  const parts = new Map(SECTIONS.map((x) => [x, $(`part-${x}`)]));

  // ---- following the column. While the column is being scrolled to a chosen part, the part
  // passed on the way are not chosen; that ends when the scroll does.
  let going = null; // the section being scrolled to
  let goTimer = 0;
  const arrived = () => {
    going = null;
    clearTimeout(goTimer);
  };
  const spy = () => {
    const s = store.get();
    if (!s.loaded || going || typing()) return;
    const top = col.scrollTop;
    const base = col.getBoundingClientRect().top - top;
    const list = SECTIONS.map((x) => {
      const r = parts.get(x).getBoundingClientRect();
      return { section: x, top: r.top - base, bottom: r.bottom - base };
    });
    const now = partInView(list, { top, height: col.clientHeight, scrollHeight: col.scrollHeight }, s.section);
    if (now && now !== s.section) store.set((x) => followScroll(x, now));
  };
  col.addEventListener("scroll", () => {
    if (going) {
      // scrollend is not everywhere yet: a pause in scrolling ends it too
      clearTimeout(goTimer);
      goTimer = setTimeout(arrived, 150);
      return;
    }
    spy();
  }, { passive: true });
  col.addEventListener("scrollend", () => { if (going) arrived(); });
  $("panel").addEventListener("focusout", () => setTimeout(spy, 0));
  // a wheel or a touch on the column is the person scrolling, even mid-way through a jump
  for (const ev of ["wheel", "touchstart"]) col.addEventListener(ev, () => { if (going) arrived(); }, { passive: true });

  const scrollToPart = (section) => {
    const el = parts.get(section);
    if (!el || el.hidden) return;
    going = section;
    clearTimeout(goTimer);
    goTimer = setTimeout(arrived, 1200);
    scrollColumnTo(el);
  };

  // ---- the strip: one stop for Tab, arrows/Home/End move and choose
  const go = (section) => {
    if (!section) return;
    const before = store.get().section;
    store.set((s) => chooseSection(s, section));
    if (store.get().section !== before) scrollToPart(section);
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

  // ---- the panel's fold
  $("fold").addEventListener("click", () => {
    store.set((s) => foldPanel(s, true));
    tools.get(store.get().section)?.focus();
  });

  // ---- header rows of tables kept in view. A table in a box that scrolls sideways cannot use
  // position: sticky against the column, so its header row is moved down by hand.
  const keepHeads = () => {
    const c = col.getBoundingClientRect();
    for (const table of col.querySelectorAll("table.data")) {
      const head = table.tHead;
      if (!head || !head.rows.length) continue;
      const t = table.getBoundingClientRect();
      const lastRow = table.rows[table.rows.length - 1]?.getBoundingClientRect().height ?? 0;
      const room = t.height - head.getBoundingClientRect().height - lastRow;
      const by = Math.max(0, Math.min(room, c.top - t.top));
      head.style.transform = by > 0 ? `translateY(${by}px)` : "";
      head.classList.toggle("stuck", by > 0);
    }
  };
  col.addEventListener("scroll", keepHeads, { passive: true });
  new ResizeObserver(keepHeads).observe(col);

  return function renderShell(s, before) {
    if (changed(s, before, "loaded", "section", "folded")) {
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
      for (const [section, el] of parts) el.setAttribute("aria-current", String(s.loaded && section === s.section));
      if (before && s.section !== before.section) $("section-live").textContent = SECTION_NAMES[s.section];
    }
    if (changed(s, before, "loaded")) {
      for (const el of parts.values()) el.hidden = !s.loaded;
      $("dropzone").hidden = s.loaded;
      if (s.loaded && before && !before.loaded) {
        // a run just opened: the column starts at its top, or at the part chosen
        col.scrollTop = 0;
        if (s.section !== "run") requestAnimationFrame(() => scrollToPart(s.section));
      }
    }
    requestAnimationFrame(keepHeads);
  };
}
