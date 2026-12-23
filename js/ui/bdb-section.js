// FPLC-ed's side of BDB on the page: the two actions (in the top bar and in the Notebook panel),
// what a press came to, the target protein box in the Fractions panel, and reopening a run kept
// on BDB (`?open=`). BDB is asked whether it is there, and whether the person is signed in, once
// a run is loaded; when nothing answers as BDB does, the actions and the box stay hidden and the
// Notebook panel says so in one line. Text from BDB and from the person is inserted as text.
import { buildReading, keptField } from "../bdb/reading.js";
import { curvesToSend } from "../bdb/curves.js";
import { exportState, applyState } from "../bdb/state.js";
import {
  bdbRoot, probe, csrfToken, loginUrl, shareForm, sendShare, runKey, rememberStep, rememberedStep,
} from "../bdb/share.js";
import { openAddress, reopen, stepWords } from "../bdb/reopen.js";
import { createTargetBox, suggestionLine } from "../bdb/targets.js";
import { blockText, assembleModel, buildBlock } from "../notebook.js";
import { changed } from "../store.js";
import { $, h, storage } from "./dom.js";
import { tablesOf, fractionsOf } from "./model.js";
import { figureCanvas } from "./figures.js";

const root = bdbRoot(location.href);
const here = () => location.pathname + location.search;
const where = () => ({ back: here(), origin: location.origin });
const pngOf = (canvas) => new Promise((resolve) => {
  try {
    canvas.toBlob((b) => resolve(b), "image/png");
  } catch {
    resolve(null);
  }
});

export function mountBdb(store, { onStatus, openBytes }) {
  // what is known of BDB: null before asking; then { bdb, user, login }
  let conn = null;
  let busy = false;
  let outcome = null;
  let asking = null;

  function ask() {
    asking = probe(fetch, root, where()).then((c) => {
      conn = c;
      asking = null;
      renderConn();
      if (c.bdb && c.login) window.addEventListener("focus", ask, { once: true });
      if (c.bdb && c.user && !guessed) guessTarget();
      return c;
    });
    return asking;
  }

  // ---------------------------------------------------------------- the target protein box
  const box = createTargetBox({ fetch, root });
  const input = $("target");
  const list = $("target-list");
  let guessed = false;

  function guessTarget() {
    const s = store.get();
    if (!s.run || s.target || s.example) return;
    guessed = true;
    box.guessFor(s.run.info.Name || s.run.name);
  }

  input.addEventListener("input", () => box.type(input.value));
  input.addEventListener("keydown", (e) => {
    const st = box.get();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      box.move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      if (st.open && st.active >= 0) {
        e.preventDefault();
        box.pick();
      }
    } else if (e.key === "Escape") {
      if (st.open || st.text) e.preventDefault();
      box.escape();
    }
  });
  input.addEventListener("blur", () => setTimeout(() => {
    if (box.get().open) box.escape();
  }, 150));

  function renderBox(st) {
    if (input.value !== st.text) input.value = st.text;
    const open = st.open && st.text.trim() !== "";
    input.setAttribute("aria-expanded", String(open));
    list.hidden = !open;
    if (open) {
      list.replaceChildren(...(st.list.length ? st.list.map((sug, i) => h("li", {
        id: `target-option-${i}`,
        attrs: { role: "option", "aria-selected": String(i === st.active) },
        on: { mousedown: (e) => e.preventDefault(), click: () => box.pick(i) },
      }, h("span", { className: "s-name" }, sug.name), h("span", { className: "s-line" }, suggestionLine(sug))))
        : [h("li", { className: "s-empty", attrs: { role: "option", "aria-disabled": "true" } }, st.loading ? "Looking…" : "No protein in BDB matches.")]));
      const act = st.active >= 0 ? `target-option-${st.active}` : null;
      if (act) input.setAttribute("aria-activedescendant", act);
      else input.removeAttribute("aria-activedescendant");
      $(act ?? "")?.scrollIntoView?.({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
    // BDB's guesses from the run's name: confirm one, or type to replace
    const g = st.guess;
    $("target-guess").hidden = !g;
    if (g) {
      $("target-guess").replaceChildren(...g.list.map((sug, i) => h("div", { className: "guess" },
        h("span", {},
          h("span", { className: "tag" }, "guess"), sug.name,
          h("span", { className: "s-line" }, suggestionLine(sug))),
        h("button", { type: "button", className: "btn", on: { click: () => box.confirm(i) } }, g.list.length === 1 ? "Confirm" : "Use"))));
    }
    const note = st.error ?? (st.chosen
      ? `${st.chosen.how === "saved" ? "Saved with this run" : st.chosen.how === "confirmed" ? "Confirmed" : "Picked"}: sent as the run's protein when you share.`
      : g ? (g.list.length === 1 ? "BDB's guess from the run's name. Confirm it, or type another." : "BDB found several from the run's name. Use one, or type another.")
        : "Type to search BDB. Left empty, BDB guesses from the run's name and marks it as a guess.");
    $("target-note").textContent = note;
    // the choice into the page's state
    const want = st.chosen ? { id: st.chosen.id, name: st.chosen.name, how: st.chosen.how } : null;
    const now = store.get().target;
    if ((want?.id ?? null) !== (now?.id ?? null) || (want?.how ?? null) !== (now?.how ?? null)) store.set({ target: want });
  }
  box.subscribe(renderBox);

  // ---------------------------------------------------------------- sending
  function notebookText(s, tables, fractions) {
    const block = $("block");
    if (block.childNodes.length) return blockText(block);
    const model = assembleModel({ result: s.run, summary: s.summary, tables, form: s.form, fractions, figures: {}, baseline: s.baseline });
    return blockText(buildBlock(document, model));
  }

  async function send(draft, from) {
    const s = store.get();
    if (busy || !s.run || s.example) return; // the tour's example run is never sent
    if (conn?.login) {
      window.open(conn.login, "_blank", "noopener");
      return done({ kind: "login", login: conn.login }, from);
    }
    if (!s.exportFile) return done({ kind: "error", message: "The export is not available: open the file again." }, from);
    busy = true;
    outcome = null;
    renderOutcome(from);
    onStatus(draft ? "Saving to your account…" : "Sharing to BDB…");
    try {
      if (!csrfToken(document.cookie)) await ask();
      const tables = tablesOf(s);
      const fractions = fractionsOf(s);
      const { curves, notes: curveNotes } = curvesToSend(s);
      const reading = buildReading({
        result: s.run, summary: s.summary, tables, fractions, form: s.form,
        baseline: s.baseline, pathCm: s.pathCm, notebook: notebookText(s, tables, fractions), curves,
      });
      const [overview, elution] = await Promise.all(["overview", "focus"].map((w) => pngOf(figureCanvas(s, w, 1))));
      const form = shareForm({
        exportFile: s.exportFile, reading, state: exportState(s, { tables, fractions }), overview, elution,
        draft, target: s.target?.id ?? null, kept: keptField(fractions),
      });
      const result = await sendShare(fetch, root, form, { token: csrfToken(document.cookie), ...where() });
      if (result.kind === "ok") {
        const step = { page: result.reply.purification, draft };
        rememberStep(storage(), runKey(reading), step);
        store.set({ step });
        onStatus(draft ? "Saved to your account." : "Shared to BDB.");
        done({ kind: "sent", draft, reply: result.reply, notes: curveNotes }, from);
      } else {
        if (result.kind === "login") {
          conn = { ...(conn ?? { bdb: true }), user: null, login: result.login };
          window.addEventListener("focus", ask, { once: true });
        }
        onStatus(result.kind === "login" ? "Not signed in to BDB." : result.message, result.kind === "error");
        done(result, from);
      }
    } catch (err) {
      console.error(err);
      done({ kind: "error", message: err?.message || String(err) }, from);
    } finally {
      busy = false;
      renderBusy();
    }
  }

  function done(o, from) {
    outcome = o;
    renderOutcome(from);
  }

  // What a press came to, in words, with BDB's link and lines
  function outcomeNodes(o) {
    if (!o) return [busy ? h("p", {}, "Sending…") : null].filter(Boolean);
    if (o.kind === "sent") {
      return [
        h("p", {}, `${o.draft ? "Saved to your account." : "Shared to BDB."} `, h("a", { href: o.reply.purification }, "Open the run in BDB")),
        o.reply.told.length || o.notes?.length ? h("ul", {}, [...o.reply.told, ...(o.notes ?? [])].map((line) => h("li", {}, line))) : null,
      ].filter(Boolean);
    }
    if (o.kind === "login") {
      return [h("p", {}, "You are not signed in to BDB. ",
        h("a", { href: o.login, target: "_blank", rel: "noopener noreferrer" }, "Sign in"),
        " (it opens in another tab, so this one keeps your work), then press the button again.")];
    }
    return [h("p", { className: "error" }, o.message)];
  }

  function renderOutcome(from) {
    $("bdb-outcome").replaceChildren(...outcomeNodes(outcome));
    const notice = $("bdb-notice");
    if (from === "top") {
      notice.replaceChildren(...outcomeNodes(outcome));
      notice.hidden = notice.childNodes.length === 0;
    }
    renderBusy();
  }

  function renderBusy() {
    for (const id of ["bdb-share", "bdb-save", "bdb-share-top", "bdb-save-top"]) $(id).disabled = busy || !store.get().run || store.get().example;
  }

  $("bdb-share").addEventListener("click", () => send(false, "card"));
  $("bdb-save").addEventListener("click", () => send(true, "card"));
  $("bdb-share-top").addEventListener("click", () => send(false, "top"));
  $("bdb-save-top").addEventListener("click", () => send(true, "top"));
  // the notice under the top bar's buttons closes on Escape or a click elsewhere
  document.addEventListener("click", (e) => {
    if (!$("bdb-top").contains(e.target)) $("bdb-notice").hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") $("bdb-notice").hidden = true;
  });

  function renderConn() {
    const s = store.get();
    const present = !!conn?.bdb;
    $("bdb-top").hidden = !(present && s.run && !s.example);
    $("bdb-actions").hidden = !present;
    $("bdb-absent").hidden = present || conn === null;
    $("target-group").hidden = !(present && s.run && !s.example);
    renderBusy();
  }

  function renderStep(s) {
    const st = s.step;
    const el = $("bdb-step");
    if (s.example) {
      el.replaceChildren("This is the tour's example run. It cannot be shared or saved, and goes when the tour ends.");
      return;
    }
    if (!st) {
      el.replaceChildren();
      return;
    }
    const who = stepWords(st);
    el.replaceChildren(
      st.draft ? "Saved to your account before as " : "Shared to BDB before as ",
      h("a", { href: st.page }, "this run"),
      who ? ` (${who})` : "",
      st.draft
        ? ". Saving again replaces that reading; sharing publishes it to the lab."
        : ". Sharing again replaces that reading; BDB keeps the earlier one in the run's history.",
    );
  }

  // ---------------------------------------------------------------- reopening from BDB
  const address = openAddress(location.search, location.origin, root);
  if (address) {
    (async () => {
      onStatus("Opening the run from BDB…");
      const got = await reopen(fetch, address);
      if (!got.ok) {
        outcome = got.login
          ? { kind: "login", login: loginUrl(got.login, here(), location.origin) }
          : { kind: "error", message: got.message };
        onStatus(got.message, true);
        renderOutcome("card");
        return;
      }
      if (!(await openBytes(got.bytes, got.name))) return;
      const s = store.get();
      const { state: next, notes } = applyState(s, got.state, { tables: tablesOf(s), fractions: fractionsOf(s) });
      store.set({ ...next, step: got.step ?? s.step });
      if (next.target) box.restore(next.target);
      const all = [...got.notes, ...notes];
      const who = stepWords(got.step);
      const from = got.step?.draft ? "Reopened from your account" : "Reopened from BDB";
      onStatus(`${from}${who ? `: ${who}` : ""}.${all.length ? ` ${all.join(" ")}` : ""}`);
    })();
  }

  return function renderBdb(s, before) {
    if (changed(s, before, "run")) {
      if (s.run && !before?.run && conn === null && !asking) ask();
      if (s.run && before?.run !== s.run) {
        guessed = false;
        box.clear();
        // a run shared from this browser before: say so beside the buttons
        const key = runKey({ run: { batch_id: s.run.info.BatchId ?? null, result_name: s.run.info.Name || s.run.name } });
        const known = s.example ? null : rememberedStep(storage(), key);
        if (known && !s.step) store.set({ step: known });
        if (conn?.user) guessTarget();
      }
      renderConn();
    }
    if (changed(s, before, "example")) renderConn();
    if (changed(s, before, "step", "example")) renderStep(s);
    if (changed(s, before, "target") && s.target?.how === "saved" && box.get().chosen?.id !== s.target.id) box.restore(s.target);
  };
}
