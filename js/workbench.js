// The workbench: which section is chosen and whether its panel is folded away. Pure functions of
// the state, so they are tested without a page.
//
// The right-hand column holds every part of the run at once, in the strip's order. Choosing a
// section in the strip scrolls the column to its part; scrolling the column by hand chooses the
// section whose part is in view. Before a run is loaded only the first section can be chosen.

/** The sections, in the strip's order, which is also the order of the parts down the column. */
export const SECTIONS = ["run", "overview", "elution", "method", "fractions", "notebook"];

/** The strip's groups: the run, the two figures, the tables, the output. */
export const SECTION_GROUPS = [["run"], ["overview", "elution"], ["method", "fractions"], ["notebook"]];

export const SECTION_NAMES = {
  run: "Run",
  overview: "Overview",
  elution: "Elution",
  method: "Method",
  fractions: "Fractions",
  notebook: "Notebook",
};

/** The workbench before anything is loaded. */
export function initialWorkbench() {
  return { loaded: false, section: "run", folded: false };
}

/** Whether a section can be chosen: all of them once a run is loaded, only Run before. */
export function available(s, section) {
  return SECTIONS.includes(section) && (s.loaded || section === "run");
}

/**
 * A section chosen in the strip: the column scrolls to its part and its panel is shown again if it
 * was folded. Choosing the section already chosen changes nothing (the strip folds the panel instead).
 */
export function chooseSection(s, section) {
  if (!available(s, section) || s.section === section) return s;
  return { ...s, section, folded: false };
}

/**
 * The section whose part has come into view as the column was scrolled by hand. A folded panel
 * stays folded: reading down the column does not bring it back.
 */
export function followScroll(s, section) {
  if (!available(s, section) || s.section === section) return s;
  return { ...s, section };
}

/** The panel folded away or shown again. Only once a run is loaded: before, nothing takes its room. */
export function foldPanel(s, folded) {
  if (s.folded === folded || (folded && !s.loaded)) return s;
  return { ...s, folded };
}

/**
 * After a run is loaded: Run when the file held several runs to choose from, the overview
 * otherwise. Opening another file keeps the section chosen.
 */
export function afterLoad(s, { several = false } = {}) {
  if (s.loaded) return s;
  return { ...s, loaded: true, section: several ? "run" : "overview", folded: false };
}

/** The section a key moves to in the strip (arrows, Home, End), skipping those not available. */
export function sectionAfterKey(s, key) {
  const open = SECTIONS.filter((x) => available(s, x));
  const at = Math.max(0, open.indexOf(s.section));
  const n = open.length;
  switch (key) {
    case "ArrowDown": return open[(at + 1) % n];
    case "ArrowUp": return open[(at - 1 + n) % n];
    case "Home": return open[0];
    case "End": return open[n - 1];
    default: return null;
  }
}

// ------------------------------------------------------------------ following the column

/** How far the reading line must pass a part's edge before the chosen section changes, in px. */
export const SPY_SLACK = 24;

/**
 * The section in view in the scrolled column. `parts` are the parts' sections, tops and bottoms in
 * px from the top of the column's content, in order; `top`, `height` and `scrollHeight` are the
 * column's. The part holding the reading line, a third of the way down the column, is in view. The
 * part chosen now stays chosen until the line is SPY_SLACK past its edge, so a part ending near the
 * line does not flicker. At the very top the first part is in view, at the very bottom the last.
 */
export function partInView(parts, { top, height, scrollHeight }, current) {
  if (!parts.length) return null;
  if (top <= 1) return parts[0].section;
  if (scrollHeight != null && top + height >= scrollHeight - 1) return parts[parts.length - 1].section;
  const line = top + height / 3;
  const now = parts.find((p) => p.section === current);
  if (now && line >= now.top - SPY_SLACK && line < now.bottom + SPY_SLACK) return current;
  let found = parts[0].section;
  for (const p of parts) if (p.top <= line) found = p.section;
  return found;
}
