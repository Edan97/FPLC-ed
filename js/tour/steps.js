// The guided tour's words and the parts it points at, in one place. Every sentence the tour shows
// is here and nowhere else (docs/tour.md lists the same words as drafts for the page's owner), so
// rewording the tour means editing this file only.
//
// A step is { id, selector, view, title, text }, and may carry:
//   empty    the step is for a page with no run loaded; every other step needs one
//   needs    a second selector that must also be on the page for this step to be shown
//   example  a sentence added when the tour is running on its own example run
// `selector` is the one part outlined; `view` is what the page is switched to for it:
//   section  the strip's section (the panel beside the column), runView  the Run part's table.
// A step whose selector (or `needs`) is not on the page for this run, or is hidden there, is left out.

export const STEPS = [
  {
    id: "load", empty: true, selector: "#dropzone", view: { section: "run" },
    title: "Load an export",
    text: "Drop a UNICORN result .zip here, or choose a file. To look around first, use an example run; it is made up and goes when the tour ends.",
  },
  {
    id: "run", selector: "#part-run", view: { section: "run", runView: "details" },
    title: "The run",
    text: "The run as read from the export. The bar above the table switches it to the method variables or the run log.",
  },
  {
    id: "runs", selector: "#pick", view: { section: "run" },
    title: "Runs in one file",
    text: "A zip of several results lists them here. Opening another run starts its choices again, so pick before you set anything.",
  },
  {
    id: "overview", selector: "#part-overview", view: { section: "overview" },
    title: "The whole run",
    text: "Phases and fractions are marked. Hover for values, drag across to zoom, and click to pick the phase and fraction under the pointer; their rows are marked in the tables.",
  },
  {
    id: "curves", selector: "#panel", view: { section: "overview" },
    title: "Curves and layout",
    text: "Tick the curves and set the range for this figure. Layout, marks, title and the size both figures are copied at apply to both.",
  },
  {
    id: "elution", selector: "#part-elution", view: { section: "elution" },
    title: "Elution",
    text: "The same curves zoomed on the elution. Its range is derived from the run, from the start of the phase to a little after the signal ends, and is set apart from the overview's.",
  },
  {
    id: "method", selector: "#panel", view: { section: "method" },
    title: "Inlets and phases",
    text: "Type the buffer on each inlet and tick the phases that go into the notebook block. The tables on the right set what was programmed beside what ran.",
  },
  {
    id: "areas", selector: '[data-section="fractions"] .group', view: { section: "fractions" },
    title: "Areas and baseline",
    text: "Each fraction's area is derived for every recorded wavelength, less a morphological baseline (UNICORN's default) unless you choose another; the dashed line under the A280 trace. The UV path length is read from the export.",
  },
  {
    id: "kept", selector: "#part-fractions", view: { section: "fractions" },
    title: "Retained fractions and their roles",
    text: "Tick the fractions you took; only those go into the notebook block and to BDB, each with a role: product, flow-through or other. While Fractions is chosen, a click on a fraction in either figure retains it or lets it go.",
  },
  {
    id: "target", selector: "#target-group", view: { section: "fractions" },
    title: "Target protein",
    text: "Pick the protein the run was of, so BDB links the run to it. Left empty, BDB guesses from the run's name and marks it as a guess.",
  },
  {
    id: "notebook", selector: "#part-notebook", view: { section: "notebook" },
    title: "The notebook block",
    text: "The run, method, retained fractions, both figures and the handling paragraph, as they will be pasted. Edit it here; Copy for notebook, in the panel, takes it with both figures in one go.",
  },
  {
    id: "share", selector: "#bdb-card", needs: "#bdb-actions", view: { section: "notebook" },
    title: "Share or save",
    text: "Share to BDB sends the export, both figures and this reading to the lab; Save to account keeps a draft only you see. Nothing is sent until you press one, and the run's page on BDB reopens it here as you left it.",
    example: "On the example run both are switched off.",
  },
];

/** The words around the steps: the offer card, the card's buttons and its counter. */
export const WORDS = {
  offer: "New to FPLC-ed? Take a three-minute tour.",
  offerNo: "No thanks",
  offerYes: "Take the tour",
  example: "Use an example run",
  exampleWait: "Load an export, or use the example, to go on.",
  back: "Back",
  next: "Next",
  finish: "Finish",
  close: "Close",
  count: (n, of) => `Step ${n} of ${of}`,
};

/** The one key the tour writes: that the offer was made. */
export const OFFER_KEY = "fplc-ed-tour-offered";

/** Under this window width (px) the layout cannot show a part beside the card: no tour. */
export const MIN_WIDTH = 880;
