// Talking to BDB, as gel-ed does: FPLC-ed is served under BDB's address (at /fplc/), so the
// requests are same-origin, BDB's session cookie says who the person is, and Django's CSRF
// token is read from its cookie and sent as a header. BDB is found at the site root above
// this page. When nothing answers there as BDB does (the page opened from a local server, or
// the standalone site), the page says so quietly and offers nothing that needs BDB.
//
// Nothing here runs until a run is loaded, and nothing is sent until a button is pressed.
// Every function takes `fetch` so the tests can stand in for BDB.

/** BDB's root: the site root above this page's folder ("/" for a page at /fplc/). */
export function bdbRoot(href) {
  return new URL("..", new URL(".", href)).pathname;
}

export const paths = (root) => ({
  share: `${root}purification/share/`,
  targets: `${root}purification/targets.json`,
  reading: (id) => `${root}purification/${id}/reading.json`,
});

/** Django's CSRF token from a cookie string, or null. */
export function csrfToken(cookie) {
  const found = String(cookie ?? "").split(/;\s*/).find((c) => c.startsWith("csrftoken="));
  return found ? decodeURIComponent(found.slice("csrftoken=".length)) : null;
}

/**
 * BDB's sign-in address with `next` set to `back` (this page) unless BDB already said where to
 * return to. A path on this site stays a path; anything but http(s) becomes BDB's own sign-in.
 */
export function loginUrl(login, back, origin) {
  let url;
  try {
    url = new URL(login, origin);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return `/accounts/login/?next=${encodeURIComponent(back)}`;
  }
  if (!url.searchParams.has("next")) url.searchParams.set("next", back);
  return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : url.toString();
}

async function bodyOf(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

/**
 * Whether BDB is behind this page, and whether the person is signed in to it:
 *   { bdb: false }                      nothing answered as BDB does
 *   { bdb: true, user }                 signed in
 *   { bdb: true, user: null, login }    not signed in; where to sign in
 * Never throws.
 */
export async function probe(fetch, root, { back, origin }) {
  try {
    const res = await fetch(paths(root).share, { credentials: "same-origin", headers: { Accept: "application/json" } });
    const body = await bodyOf(res);
    if (res.ok && isObj(body) && typeof body.user === "string") return { bdb: true, user: body.user };
    if (res.status === 403 && isObj(body) && typeof body.login === "string") {
      return { bdb: true, user: null, login: loginUrl(body.login, back, origin) };
    }
    return { bdb: false };
  } catch {
    return { bdb: false };
  }
}

/**
 * The share request's fields, in a FormData. The export goes as the bytes dropped (for a zip
 * of results, the inner result's bytes), never re-zipped.
 *   exportFile  File of the export
 *   reading     buildReading(...)
 *   state       exportState(...)
 *   overview, elution  PNG Blobs of the figures at copy size, or null
 *   draft       true for "Save to account"
 *   target      a protein id the person picked or confirmed, or null
 *   kept        keptField(...)
 */
export function shareForm({ exportFile, reading, state, overview, elution, draft, target, kept }) {
  const form = new FormData();
  form.append("export", exportFile, exportFile.name);
  form.append("reading", JSON.stringify(reading));
  form.append("state", JSON.stringify(state));
  if (overview) form.append("overview", overview, "overview.png");
  if (elution) form.append("elution", elution, "elution.png");
  form.append("draft", draft ? "true" : "false");
  if (target != null) form.append("target", String(target));
  if (kept) form.append("kept", JSON.stringify(kept));
  return form;
}

// BDB's own words when it gave some, never a page of HTML
function messageOf(body, status) {
  const said = isObj(body) ? body.error ?? body.message ?? body.detail : null;
  return typeof said === "string" && said ? said : `BDB answered ${status} and did not say why.`;
}

/** BDB's answer to a share, checked: { purification, reading, reading_json, created, told }, or null. */
export function readReply(body) {
  if (!isObj(body)) return null;
  const path = (p) => typeof p === "string" && /^\/(?!\/)/.test(p);
  if (!path(body.purification) || typeof body.reading !== "number") return null;
  return {
    purification: body.purification,
    reading: body.reading,
    reading_json: path(body.reading_json) ? body.reading_json : null,
    created: !!body.created,
    told: Array.isArray(body.told) ? body.told.filter((t) => typeof t === "string") : [],
  };
}

/**
 * Sends the share. Returns, never throws:
 *   { kind: "ok", reply }        BDB took it
 *   { kind: "login", login }     nobody signed in: where to sign in
 *   { kind: "error", message }   anything else, in words a person can read (409 included)
 */
export async function sendShare(fetch, root, form, { token, back, origin }) {
  try {
    const res = await fetch(paths(root).share, {
      method: "POST",
      body: form,
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(token ? { "X-CSRFToken": token } : {}) },
    });
    const body = await bodyOf(res);
    if (res.status === 403) {
      if (isObj(body) && typeof body.login === "string") return { kind: "login", login: loginUrl(body.login, back, origin) };
      return { kind: "error", message: "BDB refused the request (403). Sign in to BDB again, then try once more." };
    }
    if (!res.ok) {
      const said = messageOf(body, res.status);
      // an older BDB that does not take the chromatogram vectors: say so, never retry without them
      if (/curves/i.test(JSON.stringify(body ?? "")) && String(form.get?.("reading") ?? "").includes('"curves":')) {
        return { kind: "error", message: `BDB did not accept the chromatogram vectors this FPLC-ed sends (this BDB may be older than FPLC-ed). Nothing was kept. BDB said: ${said}` };
      }
      return { kind: "error", message: said };
    }
    const reply = readReply(body);
    if (!reply) {
      return { kind: "error", message: "BDB's answer was not what FPLC-ed expects, so it is not known whether the run was kept." };
    }
    return { kind: "ok", reply };
  } catch (err) {
    return { kind: "error", message: `Couldn't reach BDB (${err?.message || String(err)}).` };
  }
}

// ------------------------------------------------------------------ the step a run belongs to

const STEPS_KEY = "fplc-ed.bdb-steps.v1";

/** The key a run is remembered under: its BatchId, else its result name. */
export function runKey(reading) {
  const id = reading.run.batch_id;
  return id ? `id:${String(id).replace(/[{}]/g, "").toLowerCase()}` : `name:${reading.run.result_name}`;
}

/** The step on BDB this run was last shared or saved to from this browser: { page, draft } or null. */
export function rememberedStep(storage, key) {
  try {
    const all = JSON.parse(storage?.getItem(STEPS_KEY) ?? "{}");
    const v = all?.[key];
    return v && typeof v.page === "string" ? v : null;
  } catch {
    return null;
  }
}

export function rememberStep(storage, key, step) {
  try {
    const all = JSON.parse(storage.getItem(STEPS_KEY) ?? "{}") || {};
    all[key] = step;
    storage.setItem(STEPS_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}
