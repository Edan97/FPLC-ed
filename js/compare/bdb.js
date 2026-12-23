// Compare mode's way to BDB: the runs BDB holds a chromatogram for, and a run's vectors. Every
// request goes to BDB's own views with the session cookie, so BDB decides who sees what; nothing
// is read from a file in this mode. The vectors of a run are fetched once and kept in memory for
// the session. Every function takes `fetch` so the tests can stand in for BDB.
import { loginUrl } from "../bdb/share.js";
import { pickChannels } from "./model.js";

export const paths = (root) => ({
  runs: `${root}purification/runs.json`,
  curves: (id) => `${root}purification/${id}/curves.json?kinds=uv,conductivity`,
});

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v : "");
const words = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const mark = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One listed run as BDB sent it, checked; null when it is not one. */
export function readRun(raw) {
  if (!isObj(raw) || !Number.isInteger(raw.run)) return null;
  const marks = isObj(raw.marks) ? raw.marks : {};
  return {
    run: raw.run, result_name: text(raw.result_name), performed_on: text(raw.performed_on) || null,
    column: text(raw.column), target: text(raw.target) || null, projects: words(raw.projects),
    cultures: words(raw.cultures), lots: words(raw.lots), page: text(raw.page),
    marks: { injection: mark(marks.injection), elution: mark(marks.elution) },
  };
}

async function ask(fetch, url, { back, origin }) {
  try {
    const res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
    let body = null;
    try {
      body = await res.json();
    } catch { /* not JSON */ }
    if (res.status === 403 && isObj(body) && typeof body.login === "string") {
      return { ok: false, login: loginUrl(body.login, back, origin), message: "Sign in to BDB to compare runs." };
    }
    if (!res.ok) return { ok: false, message: (isObj(body) && typeof body.error === "string" && body.error) || `BDB answered ${res.status}.` };
    return { ok: true, body };
  } catch (err) {
    return { ok: false, message: `Couldn't reach BDB (${err?.message || String(err)}).` };
  }
}

/** The runs matching what was typed: { ok: true, runs } or { ok: false, message, login? }. */
export async function searchRuns(fetch, root, q, where) {
  const got = await ask(fetch, `${paths(root).runs}?${new URLSearchParams({ q })}`, where);
  return got.ok ? { ok: true, runs: (Array.isArray(got.body?.runs) ? got.body.runs : []).map(readRun).filter(Boolean) } : got;
}

/** The listing of those run ids, for reopening an address. */
export async function runsByIds(fetch, root, ids, where) {
  const got = await ask(fetch, `${paths(root).runs}?${new URLSearchParams({ ids: ids.join(",") })}`, where);
  return got.ok ? { ok: true, runs: (Array.isArray(got.body?.runs) ? got.body.runs : []).map(readRun).filter(Boolean) } : got;
}

/** The vectors of runs, each fetched once: `cache` is a Map of run id to the channels picked. */
export function createVectors(fetch, root, where) {
  const cache = new Map();
  const pending = new Map();
  return {
    cache,
    /** The picked channels of a run, from memory after the first time: { ok: true, data } or { ok: false, message }. */
    async load(id) {
      if (cache.has(id)) return { ok: true, data: cache.get(id) };
      if (!pending.has(id)) {
        pending.set(id, ask(fetch, paths(root).curves(id), where).then((got) => {
          pending.delete(id);
          if (!got.ok) return got;
          const data = pickChannels(got.body);
          if (!data) return { ok: false, message: got.body?.message || "BDB holds no chromatogram for this run." };
          cache.set(id, data);
          return { ok: true, data };
        }));
      }
      return pending.get(id);
    },
  };
}
