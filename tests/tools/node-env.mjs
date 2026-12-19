// What the page's modules need from a browser, for Node: DOMParser and a document (linkedom)
// and JSZip (the vendored browser build, given a CommonJS module to fill in).
import { readFileSync } from "node:fs";
import { DOMParser, parseHTML } from "linkedom";

export function nodeEnv() {
  if (!globalThis.DOMParser) globalThis.DOMParser = DOMParser;
  if (!globalThis.JSZip) {
    const jszip = { exports: {} };
    new Function("module", "exports", readFileSync(new URL("../../vendor/jszip.min.js", import.meta.url), "utf8"))(jszip, jszip.exports);
    globalThis.JSZip = jszip.exports;
  }
  return { JSZip: globalThis.JSZip, document: parseHTML("<!doctype html><html><body></body></html>").document };
}
