// FPLC-ed as a workbench: one store, and each part of the page subscribed to it.
import { findResults, UnicornResult } from "./unicorn.js";
import { createStore } from "./store.js";
import { afterLoad } from "./workbench.js";
import { $ } from "./ui/dom.js";
import { initialState, stateForRun } from "./ui/model.js";
import { mountShell } from "./ui/shell.js";
import { mountStage } from "./ui/stage.js";
import { mountRun } from "./ui/run.js";
import { mountFigurePanels } from "./ui/figure-panels.js";
import { mountMethod } from "./ui/method-section.js";
import { mountFractions } from "./ui/fractions-section.js";
import { mountNotebook } from "./ui/notebook-section.js";
import { mountDownloads } from "./ui/downloads.js";
import { mountBdb } from "./ui/bdb-section.js";
import { mountTour } from "./ui/tour.js";
import { mountCompare } from "./ui/compare.js";

const store = createStore(initialState());
const setStatus = (text, error = false) => store.set({ status: { text, error } });

// ------------------------------------------------------------------ loading

/** Opens the i-th run found. Resolves true once it is on the page. */
async function openRun(i) {
  const s = store.get();
  const found = s.found[i];
  setStatus(`Decoding ${found.name}…`);
  try {
    const run = await UnicornResult.open(found.zip, found.name);
    // the export as UNICORN wrote it, for BDB: the dropped file's bytes, or the inner zip's
    const exportFile = new File([found.bytes], `${found.name}.zip`, { type: "application/zip" });
    store.set((x) => afterLoad({ ...stateForRun(x, run), runIndex: i, exportFile, step: null }, { several: x.found.length > 1 }));
    const n = run.fractions.length;
    setStatus(`Loaded ${run.info.Name || run.name}: ${run.curves.length} curves, ${n} fraction event${n === 1 ? "" : "s"}.`);
    return true;
  } catch (err) {
    console.error(err);
    setStatus(err.message || String(err), true);
    return false;
  }
}

/** Opens an export's bytes as if the file had been dropped. Resolves true once a run is on the page. */
async function openBytes(bytes, name) {
  setStatus(`Reading ${name}…`);
  try {
    const found = await findResults(bytes, name);
    if (!found.length) throw new Error("No UNICORN result found. Export it from UNICORN with File › Export › Result.");
    store.set({ found, fileName: name, runIndex: 0 });
    return await openRun(0);
  } catch (err) {
    console.error(err);
    setStatus(err.message || String(err), true);
    return false;
  }
}

async function handleFile(file) {
  if (!file) return;
  await openBytes(await file.arrayBuffer(), file.name);
}

const chooseFile = () => $("file").click();
$("file").addEventListener("change", (e) => {
  handleFile(e.target.files[0]);
  e.target.value = "";
});

// A file dropped anywhere on the column is opened; the drop zone also opens the file chooser.
const area = $("main");
area.addEventListener("dragover", (e) => {
  e.preventDefault();
  area.classList.add("over");
});
area.addEventListener("dragleave", (e) => {
  if (!area.contains(e.relatedTarget)) area.classList.remove("over");
});
area.addEventListener("drop", (e) => {
  e.preventDefault();
  area.classList.remove("over");
  handleFile(e.dataTransfer.files[0]);
});
$("dropzone").addEventListener("click", chooseFile);
$("dropzone").addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    chooseFile();
  }
});
// Don't let a near-miss drop navigate away from the page.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

// ------------------------------------------------------------------ the parts of the page

const notebook = mountNotebook(store);
const renders = [
  mountShell(store),
  mountRun(store, { chooseFile, openRun }),
  mountFigurePanels(store),
  mountMethod(store),
  mountFractions(store),
  notebook,
  mountDownloads(store, { onStatus: setStatus, copyEntry: notebook.copyEntry }),
  mountStage(store, { onStatus: setStatus }),
  mountBdb(store, { onStatus: setStatus, openBytes }),
  mountCompare(store),
];
const render = (s, before) => {
  for (const r of renders) r(s, before);
};
store.subscribe(render);
render(store.get(), null);
// after the page is drawn: the tour looks at what the parts have put on the page
mountTour(store);
