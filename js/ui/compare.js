// Compare mode: the chromatograms of runs BDB holds, overlaid as a simple figure. A mode of its
// own, apart from the run on the page: entering it hides the workbench and leaving shows it again
// as it was, so nothing about an open run is touched. The curves come from BDB only (never from a
// file), so the mode is offered only where BDB is behind the page, and says so when nobody is
// signed in. Nothing is saved or shared; the comparison rides in the page address.
import { bdbRoot, probe } from "../bdb/share.js";
import { searchRuns, runsByIds, createVectors } from "../compare/bdb.js";
import {
  MAX_RUNS, ALIGNS, emptyCompare, addRun, removeRun, setLabel, setOffset, alignAvailable, effectiveAlign,
  fullRange, seriesOf, fileBase, toQuery, fromQuery, restore,
} from "../compare/model.js";
import { drawCompare, compareSvg, browserMeasure, figureOptions, SIZE } from "../compare/figure.js";
import { changed } from "../store.js";
import { $, h, save } from "./dom.js";

const root = bdbRoot(location.href);
const where = () => ({ back: location.pathname + location.search, origin: location.origin });
const TYPE_DELAY = 200;
const QUERY_KEYS = ["compare", "align", "offset", "from", "to", "cond", "label"];

/** "2 Nov 2026" from an ISO date, or "date not recorded". */
function dateWords(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return "date not recorded";
  return `${Number(m[3])} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1]} ${m[1]}`;
}

/** The second line of a listed run: when it was run, on what column, and what it purified. */
export function runLine(meta) {
  return [dateWords(meta.performed_on), meta.column || "column not recorded", meta.target || "not placed"].join(" · ");
}

export function mountCompare(store) {
  const vectors = createVectors(fetch, root, where());
  const data = vectors.cache;
  let conn = null; // what is known of BDB: { bdb, user, login }
  let cs = emptyCompare();
  let notes = new Map(); // run id -> a line about that run (not loaded, no A280)
  let list = { items: [], open: false, active: -1, loading: false, error: null, text: "" };
  let capMessage = "";
  let timer = 0;
  let asked = 0;
  let geom = null;

  const canvas = $("cmp-canvas");
  const input = $("cmp-search");

  // ---------------------------------------------------------------- the address
  const writeAddress = () => {
    if (store.get().mode !== "compare") return;
    const q = new URLSearchParams(location.search);
    for (const k of QUERY_KEYS) q.delete(k);
    for (const [k, v] of new URLSearchParams(toQuery(cs))) q.append(k, v);
    const s = q.toString();
    history.replaceState(null, "", `${location.pathname}${s ? `?${s}` : ""}${location.hash}`);
  };
  const clearAddress = () => {
    const q = new URLSearchParams(location.search);
    for (const k of QUERY_KEYS) q.delete(k);
    const s = q.toString();
    history.replaceState(null, "", `${location.pathname}${s ? `?${s}` : ""}${location.hash}`);
  };

  // ---------------------------------------------------------------- vectors for the runs chosen
  async function fetchFor(id) {
    const got = await vectors.load(id);
    notes = new Map(notes);
    if (!got.ok) notes.set(id, got.message);
    else if (!got.data.a280) notes.set(id, "BDB holds no A280 channel for this run.");
    else notes.delete(id);
    if (got.login) conn = { ...(conn ?? { bdb: true }), user: null, login: got.login };
    renderAll();
  }

  function change(next) {
    cs = next;
    writeAddress();
    renderAll();
  }

  function add(meta) {
    const got = addRun(cs, meta);
    capMessage = got.error ?? "";
    if (got.error) return renderAll();
    change(got.state);
    fetchFor(meta.run);
  }

  // ---------------------------------------------------------------- the type-ahead
  function setList(patch) {
    list = { ...list, ...patch };
    renderList();
  }

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    setList({ text: input.value, active: -1 });
    timer = setTimeout(async () => {
      const seq = ++asked;
      setList({ loading: true, error: null, open: true });
      const got = await searchRuns(fetch, root, q, where());
      if (seq !== asked) return;
      if (!got.ok) return setList({ loading: false, error: got.message, items: [], open: true });
      setList({ loading: false, items: got.runs, open: true, active: got.runs.length ? 0 : -1 });
    }, TYPE_DELAY);
  });
  input.addEventListener("focus", () => { if (!list.items.length && !input.value) input.dispatchEvent(new Event("input")); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = list.items.length;
      if (!n) return;
      setList({ open: true, active: list.open ? (list.active + (e.key === "ArrowDown" ? 1 : -1) + n) % n : 0 });
    } else if (e.key === "Enter" && list.open && list.active >= 0) {
      e.preventDefault();
      pick(list.active);
    } else if (e.key === "Escape" && list.open) {
      e.preventDefault();
      setList({ open: false, active: -1 });
    }
  });
  input.addEventListener("blur", () => setTimeout(() => { if (list.open) setList({ open: false, active: -1 }); }, 150));

  function pick(i) {
    const meta = list.items[i];
    if (!meta) return;
    setList({ open: false, active: -1 });
    input.value = "";
    add(meta);
  }

  function renderList() {
    const el = $("cmp-list");
    input.setAttribute("aria-expanded", String(list.open));
    el.hidden = !list.open;
    if (!list.open) return input.removeAttribute("aria-activedescendant");
    el.replaceChildren(...(list.items.length ? list.items.map((m, i) => {
      const name = m.result_name || `Run ${m.run}`;
      return h("li", {
        id: `cmp-option-${i}`, title: name,
        attrs: { role: "option", "aria-selected": String(i === list.active) },
        on: { mousedown: (e) => e.preventDefault(), click: () => pick(i) },
      }, h("span", { className: "s-name trunc" }, name), h("span", { className: "s-line" }, runLine(m)));
    }) : [h("li", { className: "s-empty", attrs: { role: "option", "aria-disabled": "true" } },
      list.loading ? "Looking…" : list.error ?? "No run with a stored chromatogram matches.")]));
    if (list.active >= 0) {
      input.setAttribute("aria-activedescendant", `cmp-option-${list.active}`);
      $(`cmp-option-${list.active}`)?.scrollIntoView?.({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  // ---------------------------------------------------------------- the runs chosen
  function renderRuns() {
    $("cmp-cap").textContent = capMessage || (cs.runs.length >= MAX_RUNS ? `${MAX_RUNS} runs, the most a comparison holds.` : "");
    $("cmp-runs").replaceChildren(...cs.runs.map((r) => {
      const name = r.meta.result_name || `Run ${r.id}`;
      const note = notes.get(r.id) ?? (data.has(r.id) ? null : "Loading the chromatogram…");
      return h("li", {},
        h("span", { className: "cmp-swatch", style: `background:${r.colour}`, attrs: { "aria-hidden": "true" } }),
        h("input", {
          className: "cmp-label", type: "text", value: r.label, attrs: { "aria-label": `Legend name for ${name}` },
          on: { change: (e) => change(setLabel(cs, r.id, e.target.value)) },
        }),
        h("button", {
          type: "button", className: "icon-button", title: "Take off", attrs: { "aria-label": `Take ${name} off` },
          on: { click: () => { capMessage = ""; notes.delete(r.id); change(removeRun(cs, r.id)); } },
        }, "×"),
        h("span", { className: "cmp-full", title: name, tabIndex: 0 }, name),
        h("label", { className: "cmp-offset" }, "Offset",
          h("input", { type: "number", step: "any", inputmode: "decimal", value: r.offset || "", placeholder: "0", on: { change: (e) => change(setOffset(cs, r.id, e.target.value)) } }), "ml"),
        note ? h("span", { className: "cmp-missing" }, note) : null);
    }));
  }

  function renderControls() {
    const sel = $("cmp-align");
    const now = effectiveAlign(cs);
    sel.replaceChildren(...Object.entries(ALIGNS).map(([k, a]) => h("option", {
      value: k, selected: k === now, disabled: !alignAvailable(cs, k),
    }, alignAvailable(cs, k) ? a.name : `${a.name} (not in every run)`)));
    $("cmp-align-note").textContent = now !== cs.align
      ? `${ALIGNS[cs.align].name} is not in every run, so volumes are as run.` : `Zero on the axis: ${now === "run" ? "as each run recorded it" : ALIGNS[now].name}.`;
    $("cmp-cond").checked = cs.conductivity;
    const full = fullRange(seriesOf(cs, data));
    for (const [id, v, end] of [["cmp-from", cs.from, 0], ["cmp-to", cs.to, 1]]) {
      const el = $(id);
      if (document.activeElement !== el) el.value = v ?? "";
      el.placeholder = full ? String(Math.round(full[end] * 100) / 100) : "";
    }
  }

  // ---------------------------------------------------------------- drawing
  function draw() {
    const room = canvas.closest(".part").clientWidth - 24;
    const have = !!figureOptions(cs, data);
    $("cmp-svg").disabled = $("cmp-png").disabled = !have;
    $("cmp-note").textContent = have ? "" : cs.runs.length ? "Nothing to draw yet." : "Choose runs to overlay.";
    if (room <= 0) return;
    const col = canvas.closest(".bench-main");
    let w = room;
    let hh = (w * SIZE.height) / SIZE.width;
    const tallest = Math.max(160, col.clientHeight - 44 - 12 - 16);
    if (hh > tallest) {
      hh = tallest;
      w = (hh * SIZE.width) / SIZE.height;
    }
    w = Math.floor(w);
    hh = Math.floor(hh);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${hh}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hh * dpr);
    geom = drawCompare(canvas, cs, data);
    if (!geom) {
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  function renderAll() {
    renderRuns();
    renderControls();
    renderSignIn();
    if (store.get().mode === "compare") draw();
  }

  function renderSignIn() {
    const out = conn && conn.bdb && !conn.user;
    $("cmp-signin").hidden = !out;
    $("cmp-controls").hidden = !!out;
    if (out) {
      $("cmp-signin").replaceChildren(h("p", { className: "cmp-signin" }, "You are not signed in to BDB. ",
        h("a", { href: conn.login ?? "/accounts/login/", target: "_blank", rel: "noopener noreferrer" }, "Sign in"),
        " (it opens in another tab, so this one keeps your work), then come back to this one."));
    }
  }

  // ---------------------------------------------------------------- the controls
  $("cmp-cond").addEventListener("change", (e) => change({ ...cs, conductivity: e.target.checked }));
  $("cmp-align").addEventListener("change", (e) => change({ ...cs, align: e.target.value }));
  const number = (v) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
  $("cmp-from").addEventListener("change", (e) => change({ ...cs, from: number(e.target.value) }));
  $("cmp-to").addEventListener("change", (e) => change({ ...cs, to: number(e.target.value) }));
  $("cmp-reset").addEventListener("click", () => { $("cmp-from").value = $("cmp-to").value = ""; change({ ...cs, from: null, to: null }); });

  $("cmp-svg").addEventListener("click", () => {
    const text = compareSvg(cs, data, browserMeasure());
    if (text) save(new Blob([text], { type: "image/svg+xml" }), `${fileBase(cs)}.svg`);
  });
  $("cmp-png").addEventListener("click", async () => {
    const out = document.createElement("canvas");
    out.width = SIZE.width * 2;
    out.height = SIZE.height * 2;
    if (!drawCompare(out, cs, data)) return;
    const blob = await new Promise((r) => out.toBlob(r, "image/png"));
    if (blob) save(blob, `${fileBase(cs)}.png`);
  });

  // ---------------------------------------------------------------- the way in
  const button = $("compare-button");
  button.addEventListener("click", () => store.set((s) => ({ ...s, mode: s.mode === "compare" ? "run" : "compare" })));
  new ResizeObserver(() => { if (store.get().mode === "compare") draw(); }).observe($("compare"));

  function ask() {
    return probe(fetch, root, where()).then((c) => {
      conn = c;
      button.hidden = !c.bdb;
      if (c.bdb && c.login) window.addEventListener("focus", () => ask().then(renderAll), { once: true });
      renderAll();
      return c;
    });
  }

  // an address that holds a comparison opens it, once BDB has been asked
  const address = fromQuery(location.search);
  const probed = ask();
  if (address) {
    probed.then(async (c) => {
      if (!c.bdb) return;
      store.set({ mode: "compare" });
      if (!c.user) return;
      const got = await runsByIds(fetch, root, address.ids, where());
      if (!got.ok) {
        $("cmp-status").textContent = got.message;
        return;
      }
      cs = restore(address, got.runs);
      const dropped = address.ids.length - cs.runs.length;
      if (dropped > 0) $("cmp-status").textContent = `${dropped} run${dropped === 1 ? "" : "s"} in the link could not be opened: BDB does not show ${dropped === 1 ? "it" : "them"} to you, or holds no chromatogram for ${dropped === 1 ? "it" : "them"}.`;
      renderAll();
      for (const r of cs.runs) fetchFor(r.id);
    });
  }

  return function renderCompare(s, before) {
    if (!changed(s, before, "mode")) return;
    const on = s.mode === "compare";
    $("frame").dataset.mode = s.mode;
    $("compare").hidden = !on;
    button.setAttribute("aria-pressed", String(on));
    if (on) {
      writeAddress();
      renderAll();
      if (conn?.user && !cs.runs.length) input.focus();
    } else if (before) {
      clearAddress();
    }
  };
}
