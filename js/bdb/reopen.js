// Reopening a run kept on BDB. BDB's run page links to FPLC-ed with
// `?open=/purification/<id>/reading.json`; `?open=<id>` is read the same way. That answers with
// the export's address, the reading and the state; the export is fetched and opened as if it
// had been dropped, and the state is laid over it (state.js).
import { parseState } from "./state.js";
import { paths } from "./share.js";

export const OPEN_PARAM = "open";

/**
 * The address to reopen from the page's query string: a path on this site or an address on it,
 * or a run's number. Anything else (another site, a script) is not followed.
 */
export function openAddress(search, origin, root) {
  const wanted = new URLSearchParams(search).get(OPEN_PARAM);
  if (!wanted) return null;
  if (/^\d+$/.test(wanted)) return paths(root).reading(wanted);
  try {
    const url = new URL(wanted, origin);
    if (url.origin !== origin) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/** The run's page on BDB, from its reading.json address: /purification/12/reading.json -> /purification/12/. */
export function stepPage(address) {
  const m = /^(.*\/purification\/\d+\/)reading\.json$/.exec(address.split("?")[0]);
  return m ? m[1] : null;
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

/**
 * Fetches what is needed to reopen. Returns, never throws:
 *   { ok: true, bytes, name, reading, state, notes, page }
 *   { ok: false, message, login? }
 */
export async function reopen(fetch, address) {
  try {
    const res = await fetch(address, { credentials: "same-origin", headers: { Accept: "application/json" } });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (res.status === 403 && isObj(body) && typeof body.login === "string") {
      return { ok: false, login: body.login, message: "Sign in to BDB to open this run." };
    }
    if (!res.ok && body === null) {
      return { ok: false, message: "BDB is not behind this page, so the run could not be opened from it." };
    }
    if (!res.ok) {
      const said = isObj(body) && typeof body.error === "string" ? body.error : null;
      return { ok: false, message: said ?? `BDB answered ${res.status} for this run, so it was not opened.` };
    }
    if (!isObj(body) || typeof body.export !== "string" || !isObj(body.state)) {
      return { ok: false, message: "BDB sent no export or no saved state for this run." };
    }
    const parsed = parseState(body.state);
    if (!parsed.ok) return { ok: false, message: parsed.message };
    const file = await fetch(body.export, { credentials: "same-origin" });
    if (!file.ok) return { ok: false, message: `BDB answered ${file.status} for the export, so the run was not opened.` };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const reading = isObj(body.reading) ? body.reading : {};
    const name = `${(reading.run?.result_name || "export").replace(/[\\/:*?"<>|]+/g, "_")}.zip`;
    return { ok: true, bytes, name, reading, state: parsed.state, notes: parsed.notes, page: stepPage(address) };
  } catch (err) {
    return { ok: false, message: `Couldn't reach BDB (${err?.message || String(err)}).` };
  }
}
