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

const store = createStore(initialState());
const setStatus = (text, error = false) => store.set({ status: { text, error } });

// ------------------------------------------------------------------ loading

async function openRun(i) {
  const s = store.get();
  setStatus(`Decoding ${s.found[i].name}…`);
  try {
    const run = await UnicornResult.open(s.found[i].zip, s.found[i].name);
    store.set((x) => afterLoad({ ...stateForRun(x, run), runIndex: i }, { several: x.found.length > 1 }));
    const n = run.fractions.length;
    setStatus(`Loaded ${run.info.Name || run.name}: ${run.curves.length} curves, ${n} fraction event${n === 1 ? "" : "s"}.`);
  } catch (err) {
    console.error(err);
    setStatus(err.message || String(err), true);
  }
}

async function handleFile(file) {
  if (!file) return;
  setStatus(`Reading ${file.name}…`);
  try {
    const found = await findResults(await file.arrayBuffer(), file.name);
    if (!found.length) throw new Error("No UNICORN result found. Export it from UNICORN with File › Export › Result.");
    store.set({ found, fileName: file.name, runIndex: 0 });
    await openRun(0);
  } catch (err) {
    console.error(err);
    setStatus(err.message || String(err), true);
  }
}

const chooseFile = () => $("file").click();
$("file").addEventListener("change", (e) => {
  handleFile(e.target.files[0]);
  e.target.value = "";
});

// A file dropped anywhere on the middle is opened; the drop zone also opens the file chooser.
const area = $("plot-area");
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

const renders = [
  mountShell(store),
  mountRun(store, { chooseFile, openRun }),
  mountFigurePanels(store),
  mountMethod(store),
  mountFractions(store),
  mountNotebook(store),
  mountDownloads(store, { onStatus: setStatus }),
  mountStage(store, { onStatus: setStatus }),
];
const render = (s, before) => {
  for (const r of renders) r(s, before);
};
store.subscribe(render);
render(store.get(), null);
