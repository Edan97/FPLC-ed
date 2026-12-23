#!/usr/bin/env node
// FPLC-ed's reading of a UNICORN result export, with the page's default choices, as JSON on
// stdout: the same document the page sends BDB (js/bdb/reading.js), for a reader with no
// person at it, such as BDB's ingest.
//
//   node bin/read-export.mjs RESULT.zip
//
// Defaults: the phases ticked as the page ticks them, areas against the morphological baseline
// (structure width a fifth of the run), the path length from the export, the elution fractions kept as product (none when
// there are more than twelve), wash fractions not kept, no buffers, the notebook block without
// figures. Needs `npm install` (linkedom) for its DOM.
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { nodeEnv } from "../tests/tools/node-env.mjs";

/** The default reading of an export's bytes. Throws when it holds no result, or several. */
export async function readExport(bytes, name = "export.zip") {
  const { document } = nodeEnv();
  const { findResults, UnicornResult } = await import("../js/unicorn.js");
  const { defaultReading } = await import("../js/bdb/reading.js");
  const found = await findResults(bytes, name);
  if (!found.length) throw new Error(`No UNICORN result in ${name}.`);
  if (found.length > 1) throw new Error(`${name} holds ${found.length} results; read one at a time.`);
  const run = await UnicornResult.open(found[0].zip, found[0].name);
  return defaultReading(run, document);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node bin/read-export.mjs RESULT.zip");
    process.exit(2);
  }
  try {
    const reading = await readExport(await readFile(path), basename(path));
    process.stdout.write(`${JSON.stringify(reading, null, 2)}\n`);
  } catch (err) {
    console.error(err.message || String(err));
    process.exit(1);
  }
}
