// The Download menu's first item, Copy for ELN: it is there, ahead of the figures and a separator,
// and it calls the Notebook panel's copy with the figures, showing the outcome by the menu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { nodeEnv } from "./tools/node-env.mjs";

nodeEnv();
const { document, window } = parseHTML(readFileSync(new URL("../index.html", import.meta.url), "utf8"));
Object.assign(globalThis, { document, window, Node: window.Node });

const { mountDownloads } = await import("../js/ui/downloads.js");
const { createStore } = await import("../js/store.js");

const calls = [];
let result = { ok: true, text: "Copied the block with both figures. Paste it into the notebook page." };
mountDownloads(createStore({ run: null }), { onStatus() {}, copyEntry: async (withImages) => { calls.push(withImages); return result; } });
const items = () => [...document.getElementById("downloads").children];
const note = document.getElementById("eln-notice");

test("Copy for ELN is the first item, then a separator, then the figures", () => {
  const [first, sep, figure] = items();
  assert.equal(first.firstChild.textContent, "Copy for ELN");
  assert.equal(first.querySelector(".menu-note").textContent, "Copies the notebook entry, to paste into the LabArchives ELN.");
  assert.equal(sep.className, "menu-sep");
  assert.match(figure.textContent, /Overview chromatogram/);
});

test("it copies with the figures and says so beside the menu, then closes the menu", async () => {
  items()[0].click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, [true]);
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /Copied the block with both figures/);
  assert.equal(document.getElementById("downloads").hidden, true);
});

test("a refused copy is shown as an error", async () => {
  result = { ok: false, text: "This browser blocked copying." };
  items()[0].click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(note.querySelector("p").className, "error");
  assert.match(note.textContent, /blocked copying/);
  note.hidden = true;
});
