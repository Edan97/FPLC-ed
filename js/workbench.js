// The workbench: which section is chosen, which table of the sheet is in front, and whether the
// section's panel is folded away. Pure functions of the state, so they are tested without a page.
//
// Choosing a section brings its table forward in the sheet; clicking a tab of the sheet opens its
// section. Before a run is loaded only the first section can be chosen.

/** The sections, in the strip's order. */
export const SECTIONS = ["run", "chromatogram", "elution", "method", "fractions", "notebook"];

/** The strip's groups: the run, the two figures, the tables, the output. */
export const SECTION_GROUPS = [["run"], ["chromatogram", "elution"], ["method", "fractions"], ["notebook"]];

export const SECTION_NAMES = {
  run: "Run",
  chromatogram: "Chromatogram",
  elution: "Elution",
  method: "Method",
  fractions: "Fractions",
  notebook: "Notebook",
};

/** The sheet's tabs, in order. */
export const SHEET_TABS = ["run", "method", "fractions", "notebook"];

export const TAB_NAMES = { run: "Run", method: "Method", fractions: "Fractions", notebook: "Notebook" };

// The table each section works on. The two figure sections work on none, so they leave the
// sheet as it was.
const SHEET_FOR = {
  run: "run",
  chromatogram: null,
  elution: null,
  method: "method",
  fractions: "fractions",
  notebook: "notebook",
};

// The section each tab's table belongs to.
const SECTION_FOR = { run: "run", method: "method", fractions: "fractions", notebook: "notebook" };

/** The tab a section brings forward, or null for one that leaves the sheet as it was. */
export function sheetFor(section) {
  return SHEET_FOR[section] ?? null;
}

/** The section a tab of the sheet opens. */
export function sectionForTab(tab) {
  return SECTION_FOR[tab];
}

/** The workbench before anything is loaded. */
export function initialWorkbench() {
  return { loaded: false, section: "run", sheet: "run", folded: false };
}

/** Whether a section can be chosen: all of them once a run is loaded, only Run before. */
export function available(s, section) {
  return SECTIONS.includes(section) && (s.loaded || section === "run");
}

/**
 * A section chosen in the strip: its table comes forward and its panel is shown again if it was
 * folded. Choosing the section already chosen changes nothing (the strip folds the panel instead).
 */
export function chooseSection(s, section) {
  if (!available(s, section) || s.section === section) return s;
  return { ...s, section, sheet: sheetFor(section) ?? s.sheet, folded: false };
}

/**
 * A tab of the sheet clicked: it comes to the front and opens its section's panel. A section that
 * already brings this tab forward stays chosen.
 */
export function pickTab(s, tab) {
  if (!s.loaded || !SHEET_TABS.includes(tab)) return s;
  const section = sheetFor(s.section) === tab ? s.section : sectionForTab(tab);
  if (section === s.section && tab === s.sheet && !s.folded) return s;
  return { ...s, section, sheet: tab, folded: false };
}

/** The panel folded away or shown again. Only once a run is loaded: before, nothing takes its room. */
export function foldPanel(s, folded) {
  if (s.folded === folded || (folded && !s.loaded)) return s;
  return { ...s, folded };
}

/**
 * After a run is loaded: Run when the file held several runs to choose from, the chromatogram
 * otherwise, with the run's details in the sheet. Opening another file keeps the section chosen.
 */
export function afterLoad(s, { several = false } = {}) {
  if (s.loaded) return s;
  return { ...s, loaded: true, section: several ? "run" : "chromatogram", sheet: "run", folded: false };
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

/** The tab a key moves to along the sheet's tabs (arrows, Home, End). */
export function tabAfterKey(current, key) {
  const at = Math.max(0, SHEET_TABS.indexOf(current));
  const n = SHEET_TABS.length;
  switch (key) {
    case "ArrowRight": return SHEET_TABS[(at + 1) % n];
    case "ArrowLeft": return SHEET_TABS[(at - 1 + n) % n];
    case "Home": return SHEET_TABS[0];
    case "End": return SHEET_TABS[n - 1];
    default: return null;
  }
}

// ------------------------------------------------------------------ the sheet's height

/** The plot itself is never made shorter than this by the sheet. */
export const PLOT_MIN = 240;
/** The shortest the sheet is dragged to: its tabs, a header row and a row or two. */
export const SHEET_MIN = 136;
/** How far an arrow key moves the sheet's divider, in px. */
export const SHEET_STEP = 16;

/** How short and how tall the sheet can be, from its height now and the plot's. */
export function sheetLimits(sheet, plot) {
  return { min: SHEET_MIN, max: Math.max(SHEET_MIN, sheet + plot - PLOT_MIN) };
}

export function clampSheet(height, limits) {
  return Math.min(limits.max, Math.max(limits.min, height));
}

/** The sheet's height after a key on its divider: up taller, down shorter, Home and End the ends. */
export function sheetAfterKey(key, now, limits) {
  switch (key) {
    case "ArrowUp": return clampSheet(now + SHEET_STEP, limits);
    case "ArrowDown": return clampSheet(now - SHEET_STEP, limits);
    case "Home": return limits.min;
    case "End": return limits.max;
    default: return null;
  }
}
