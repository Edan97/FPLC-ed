// Talking to BDB: finding it, the share request, its outcomes, the target box and reopening.
// BDB is stood in for by a fetch that answers as docs/purification.md in BDB says it does.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bdbRoot, csrfToken, loginUrl, probe, shareForm, sendShare, readReply, runKey, rememberStep, rememberedStep,
} from "../js/bdb/share.js";
import { openAddress, reopen, stepPage, stepOf, stepWords, dayWords } from "../js/bdb/reopen.js";
import { createTargetBox, suggestionLine, matchedWords, TYPE_DELAY } from "../js/bdb/targets.js";
import { STATE_VERSION } from "../js/bdb/state.js";

const ORIGIN = "https://bdb.example";
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const html = (status) => new Response("<!doctype html><p>Not found</p>", { status, headers: { "Content-Type": "text/html" } });
/** A fetch that records each call and answers from `answer(url, init)`. */
function stub(answer) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return answer(String(url), init);
  };
  f.calls = calls;
  return f;
}

test("BDB is found at the site root above the page", () => {
  assert.equal(bdbRoot("https://bdb.example/fplc/"), "/");
  assert.equal(bdbRoot("https://bdb.example/fplc/index.html?open=3"), "/");
  assert.equal(bdbRoot("http://127.0.0.1:8772/"), "/");
  assert.equal(bdbRoot("https://x.example/lab/fplc/"), "/lab/");
});

test("the CSRF token is read from its cookie", () => {
  assert.equal(csrfToken("a=1; csrftoken=abc%3D; b=2"), "abc=");
  assert.equal(csrfToken("a=1"), null);
  assert.equal(csrfToken(""), null);
});

test("signing in comes back to this page", () => {
  assert.equal(loginUrl("/accounts/login/", "/fplc/", ORIGIN), "/accounts/login/?next=%2Ffplc%2F");
  assert.equal(loginUrl("/accounts/login/?next=%2Ffplc%2F", "/elsewhere/", ORIGIN), "/accounts/login/?next=%2Ffplc%2F");
  assert.equal(loginUrl("javascript:alert(1)", "/fplc/", ORIGIN), "/accounts/login/?next=%2Ffplc%2F");
});

test("probing tells BDB signed in, BDB signed out, and no BDB apart", async () => {
  const opts = { back: "/fplc/", origin: ORIGIN };
  assert.deepEqual(await probe(stub(() => json(200, { user: "Someone" })), "/", opts), { bdb: true, user: "Someone" });
  assert.deepEqual(await probe(stub(() => json(403, { login: "/accounts/login/?next=%2Ffplc%2F" })), "/", opts),
    { bdb: true, user: null, login: "/accounts/login/?next=%2Ffplc%2F" });
  assert.deepEqual(await probe(stub(() => html(404)), "/", opts), { bdb: false }, "a local server's 404 page");
  assert.deepEqual(await probe(stub(() => json(200, { other: 1 })), "/", opts), { bdb: false });
  assert.deepEqual(await probe(stub(() => { throw new TypeError("Failed to fetch"); }), "/", opts), { bdb: false });
  const f = stub(() => json(200, { user: "x" }));
  await probe(f, "/", opts);
  assert.equal(f.calls[0].url, "/purification/share/");
  assert.equal(f.calls[0].init.credentials, "same-origin");
});

const exportBytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 250, 0, 7]);
const request = (over = {}) => ({
  exportFile: new File([exportBytes], "SYNTH run 001.zip", { type: "application/zip" }),
  reading: { reader: { name: "FPLC-ed" }, run: { result_name: "SYNTH run 001" }, fractions: [] },
  state: { version: STATE_VERSION },
  overview: new Blob([Uint8Array.of(0x89, 0x50, 0x4e, 0x47)], { type: "image/png" }),
  elution: null,
  draft: false,
  target: 41,
  kept: { "3.A.1": "product" },
  ...over,
});

test("the share request carries every field, the export's bytes unchanged", async () => {
  const form = shareForm(request());
  assert.deepEqual([...form.keys()], ["export", "reading", "state", "overview", "draft", "target", "kept"]);
  const sent = form.get("export");
  assert.equal(sent.name, "SYNTH run 001.zip");
  assert.deepEqual(new Uint8Array(await sent.arrayBuffer()), exportBytes);
  assert.deepEqual(JSON.parse(form.get("reading")).run, { result_name: "SYNTH run 001" });
  assert.equal(JSON.parse(form.get("state")).version, STATE_VERSION);
  assert.equal(form.get("overview").name, "overview.png");
  assert.equal(form.get("draft"), "false");
  assert.equal(form.get("target"), "41");
  assert.deepEqual(JSON.parse(form.get("kept")), { "3.A.1": "product" });
  const draft = shareForm(request({ draft: true, target: null, overview: null, elution: new Blob(["x"]) }));
  assert.equal(draft.get("draft"), "true");
  assert.equal(draft.has("target"), false, "no target unless the person picked or confirmed one");
  assert.equal(draft.has("overview"), false);
  assert.equal(draft.get("elution").name, "elution.png");
});

const OK = {
  purification: "/purification/12/", reading: 31, reading_json: "/purification/12/reading.json", created: true,
  told: ["Stored SYNTH run 001.zip (10 bytes).", "4 fractions recorded, 2 kept."],
};
const send = (answer) => {
  const f = stub(answer);
  return { f, result: sendShare(f, "/", shareForm(request()), { token: "tok", back: "/fplc/", origin: ORIGIN }) };
};

test("a share is posted with the CSRF token, and BDB's answer is read", async () => {
  const { f, result } = send(() => json(200, OK));
  const r = await result;
  assert.equal(r.kind, "ok");
  assert.deepEqual(r.reply.told, OK.told);
  assert.equal(r.reply.purification, "/purification/12/");
  const { url, init } = f.calls[0];
  assert.equal(url, "/purification/share/");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["X-CSRFToken"], "tok");
  assert.equal(init.credentials, "same-origin");
  assert.ok(init.body instanceof FormData);
});

test("each kind of failure comes back as words, never a throw", async () => {
  let r = await send(() => json(403, { login: "/accounts/login/?next=%2Ffplc%2F" })).result;
  assert.deepEqual(r, { kind: "login", login: "/accounts/login/?next=%2Ffplc%2F" });
  r = await send(() => json(403, { detail: "CSRF Failed" })).result;
  assert.equal(r.kind, "error");
  assert.match(r.message, /Sign in to BDB again/);
  r = await send(() => json(409, { error: "That run is already shared with the lab; a draft never overrides a share." })).result;
  assert.deepEqual(r, { kind: "error", message: "That run is already shared with the lab; a draft never overrides a share." });
  r = await send(() => json(400, { error: "The export and the reading are not of the same run." })).result;
  assert.equal(r.message, "The export and the reading are not of the same run.");
  r = await send(() => html(502)).result;
  assert.equal(r.message, "BDB answered 502 and did not say why.");
  r = await send(() => json(200, { purification: "//evil.example/" , reading: 1 })).result;
  assert.match(r.message, /not what FPLC-ed expects/);
  r = await send(() => { throw new TypeError("Failed to fetch"); }).result;
  assert.equal(r.message, "Couldn't reach BDB (Failed to fetch).");
});

test("a reply's told lines are kept only as text", () => {
  assert.deepEqual(readReply({ ...OK, told: ["a", 3, { x: 1 }, "b"] }).told, ["a", "b"]);
  assert.equal(readReply({ ...OK, purification: "https://evil.example/x" }), null);
  assert.equal(readReply(null), null);
});

test("the run's step on BDB is remembered by BatchId, else by name", () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const key = runKey({ run: { batch_id: "{ABC-1}", result_name: "x" } });
  assert.equal(key, "id:abc-1");
  assert.equal(runKey({ run: { batch_id: null, result_name: "SYNTH run" } }), "name:SYNTH run");
  assert.equal(rememberedStep(storage, key), null);
  rememberStep(storage, key, { page: "/purification/12/", draft: false });
  assert.deepEqual(rememberedStep(storage, key), { page: "/purification/12/", draft: false });
  assert.equal(rememberedStep(undefined, key), null);
});

// ------------------------------------------------------------------ the target box

/** A clock the test moves by hand. */
function fakeClock() {
  let now = 0;
  let id = 0;
  const due = new Map();
  return {
    set: (f, ms) => { due.set(++id, { at: now + ms, f }); return id; },
    clear: (i) => due.delete(i),
    async tick(ms) {
      now += ms;
      for (const [i, t] of [...due]) if (t.at <= now) { due.delete(i); await t.f(); }
    },
    pending: () => due.size,
  };
}
const SUGGEST = (name, id, matched = { kind: "name", text: name }) =>
  ({ protein: id, name, is_antibody: true, projects: ["SY900"], matched, cultures: [], batches: [] });

test("typing asks BDB once typing pauses, and the arrow keys and Enter choose", async () => {
  const clock = fakeClock();
  const f = stub((url) => json(200, { q: "x", guess: false, suggestions: [SUGGEST("SY900-001", 41), SUGGEST("SY900-002", 42), { bad: 1 }] }));
  const box = createTargetBox({ fetch: f, root: "/", clock });
  box.type("s");
  box.type("sy");
  box.type("sy9");
  await clock.tick(TYPE_DELAY - 1);
  assert.equal(f.calls.length, 0, "not while typing");
  await clock.tick(1);
  assert.equal(f.calls.length, 1, "once, for the last text");
  assert.equal(f.calls[0].url, "/purification/targets.json?q=sy9");
  let st = box.get();
  assert.deepEqual([st.open, st.active, st.list.length], [true, 0, 2], "what is not a suggestion is dropped");
  box.move(1);
  assert.equal(box.get().active, 1);
  box.move(1);
  assert.equal(box.get().active, 0, "wraps");
  box.move(-1);
  assert.ok(box.pick());
  st = box.get();
  assert.deepEqual(st.chosen, { id: 42, name: "SY900-002", how: "picked" });
  assert.equal(st.open, false);
  assert.equal(box.target(), 42);
  box.type("SY900-00");
  assert.equal(box.target(), null, "typing again lets the choice go");
});

test("Escape closes the list, then clears; a late answer is not shown", async () => {
  const clock = fakeClock();
  let release;
  const slow = new Promise((r) => { release = r; });
  const f = stub(async (url) => (url.includes("q=a") ? (await slow, json(200, { suggestions: [SUGGEST("A", 1)] })) : json(200, { suggestions: [SUGGEST("B", 2)] })));
  const box = createTargetBox({ fetch: f, root: "/", clock });
  box.type("a");
  const first = clock.tick(TYPE_DELAY);
  box.type("b");
  await clock.tick(TYPE_DELAY);
  release();
  await first;
  assert.deepEqual(box.get().list.map((s) => s.name), ["B"], "the answer for 'a' came late and is dropped");
  box.escape();
  assert.equal(box.get().open, false);
  assert.equal(box.get().text, "b");
  box.escape();
  assert.equal(box.get().text, "");
});

test("BDB's guess from the run's name is shown to confirm, never sent unconfirmed", async () => {
  const guess = SUGGEST("SY900-001", 41, { kind: "guess", text: "the culture code SY900-001-e01 in the name" });
  const one = createTargetBox({ fetch: stub(() => json(200, { q: "", guess: true, suggestions: [guess] })), root: "/" });
  await one.guessFor("SY900-001-e01 capture 001");
  assert.equal(one.get().guess.list.length, 1);
  assert.equal(one.target(), null, "a guess is not the person's choice");
  assert.ok(one.confirm());
  assert.deepEqual(one.get().chosen, { id: 41, name: "SY900-001", how: "confirmed" });
  assert.equal(one.target(), 41);

  const several = createTargetBox({ fetch: stub(() => json(200, { guess: true, suggestions: [guess, SUGGEST("SY900-002", 42, guess.matched)] })), root: "/" });
  await several.guessFor("x");
  assert.equal(several.get().guess.list.length, 2);
  assert.ok(several.confirm(1));
  assert.equal(several.target(), 42);

  const none = createTargetBox({ fetch: stub(() => json(200, { guess: true, suggestions: [] })), root: "/" });
  await none.guessFor("x");
  assert.equal(none.get().guess, null);
  assert.equal(none.get().text, "");

  const f = stub(() => json(200, { suggestions: [guess] }));
  const typed = createTargetBox({ fetch: f, root: "/" });
  typed.restore({ id: 7, name: "Kept" });
  await typed.guessFor("x");
  assert.equal(typed.get().guess, null, "a saved choice is not replaced by a guess");
  assert.equal(f.calls[0].url, "/purification/targets.json?run=x");
});

test("a signed-out or absent BDB leaves the box quiet", async () => {
  const clock = fakeClock();
  const box = createTargetBox({ fetch: stub(() => json(403, { login: "/accounts/login/" })), root: "/", clock });
  box.type("x");
  await clock.tick(TYPE_DELAY);
  assert.match(box.get().error, /Sign in/);
  const gone = createTargetBox({ fetch: stub(() => { throw new TypeError("Failed to fetch"); }), root: "/", clock });
  gone.type("x");
  await clock.tick(TYPE_DELAY);
  assert.match(gone.get().error, /Couldn't reach BDB/);
});

test("a suggestion says what it is and what matched", () => {
  assert.equal(matchedWords({ kind: "lot alias", text: "AR000-001-01", of: "SY900-001-e01-b01" }), "lot alias AR000-001-01, of SY900-001-e01-b01");
  assert.equal(suggestionLine({ antibody: true, projects: ["SY900"], matched: { kind: "name", text: "x" } }), "antibody · SY900");
  assert.equal(suggestionLine({ antibody: false, projects: [], matched: { kind: "culture code", text: "SY900-001-e01" } }), "protein · matched culture SY900-001-e01");
});

// ------------------------------------------------------------------ reopening

test("the address to reopen is a path on this site or a run's number", () => {
  assert.equal(openAddress("?open=%2Fpurification%2F12%2Freading.json", ORIGIN, "/"), "/purification/12/reading.json");
  assert.equal(openAddress("?open=12", ORIGIN, "/"), "/purification/12/reading.json");
  assert.equal(openAddress("?open=https%3A%2F%2Fevil.example%2Fx", ORIGIN, "/"), null);
  assert.equal(openAddress("?open=javascript%3Aalert(1)", ORIGIN, "/"), null);
  assert.equal(openAddress("", ORIGIN, "/"), null);
  assert.equal(stepPage("/purification/12/reading.json"), "/purification/12/");
});

test("reopening fetches the reading, then the export, and reads the state", async () => {
  const f = stub((url) => (url.endsWith("reading.json")
    ? json(200, { export: "/files/57/download/", reading: { run: { result_name: "SYNTH run 001" } }, state: { version: 1, baseline: "zero" } })
    : new Response(exportBytes, { status: 200 })));
  const r = await reopen(f, "/purification/12/reading.json");
  assert.equal(r.ok, true);
  assert.deepEqual(r.bytes, exportBytes);
  assert.equal(r.name, "SYNTH run 001.zip");
  assert.equal(r.state.baseline, "zero");
  assert.deepEqual(r.step, { page: "/purification/12/", draft: false, by: null, when: null }, "an answer without draft, shared_by and created reads as before");
  assert.equal(f.calls[1].url, "/files/57/download/");
});

test("reopening says plainly why it could not", async () => {
  let r = await reopen(stub(() => json(403, { login: "/accounts/login/" })), "/purification/12/reading.json");
  assert.deepEqual([r.ok, r.login, r.message], [false, "/accounts/login/", "Sign in to BDB to open this run."]);
  r = await reopen(stub(() => json(404, { error: "No FPLC-ed state was saved with this run, so there is nothing to reopen." })), "/x/reading.json");
  assert.equal(r.message, "No FPLC-ed state was saved with this run, so there is nothing to reopen.");
  r = await reopen(stub(() => json(403, { error: "That run is somebody's draft." })), "/x");
  assert.equal(r.message, "That run is somebody's draft.");
  r = await reopen(stub((url) => (url === "/x" ? json(200, { export: "/f/", state: { version: 1 } }) : html(404))), "/x");
  assert.equal(r.message, "BDB answered 404 for the export, so the run was not opened.");
  r = await reopen(stub(() => html(404)), "/x");
  assert.match(r.message, /BDB is not behind this page/);
  r = await reopen(stub(() => json(200, { state: {} })), "/x");
  assert.match(r.message, /no export/);
  r = await reopen(stub(() => { throw new TypeError("Failed to fetch"); }), "/x");
  assert.match(r.message, /Couldn't reach BDB/);
});

test("a reopened run says whether it is a draft, and who sent it when", async () => {
  const f = stub((url) => (url.endsWith("reading.json")
    ? json(200, { export: "/f/", reading: {}, state: { version: 1 }, draft: true, shared_by: "A <b>Person</b>", created: "2026-12-19T03:21:09.512340+00:00" })
    : new Response(exportBytes, { status: 200 })));
  const r = await reopen(f, "/purification/12/reading.json");
  assert.deepEqual(r.step, { page: "/purification/12/", draft: true, by: "A <b>Person</b>", when: "2026-12-19T03:21:09.512Z" });
  assert.equal(stepWords(r.step, "UTC"), "saved by A <b>Person</b>, 19 Dec 2026", "the name is kept as text");
  assert.equal(stepWords({ ...r.step, draft: false }, "UTC"), "shared by A <b>Person</b>, 19 Dec 2026");
  assert.equal(stepWords({ ...r.step, by: null }, "UTC"), "saved 19 Dec 2026");
  assert.equal(stepWords({ ...r.step, when: null, draft: false }), "shared by A <b>Person</b>");
  assert.equal(stepWords(stepOf({}, "/purification/3/")), "");
  assert.equal(stepWords(null), "");
  assert.deepEqual(stepOf({ draft: "yes", shared_by: 7, created: "not a date" }, "/p/"), { page: "/p/", draft: false, by: null, when: null });
  assert.equal(stepOf({ draft: true }, null), null);
  assert.equal(dayWords("2026-12-14T03:21:09Z", "Australia/Sydney"), "14 Dec 2026");
  assert.equal(dayWords("2026-12-14T23:30:00Z", "Australia/Sydney"), "15 Dec 2026", "the day where the reader is");
});
