// The target protein box: what the person types, BDB's suggestions for it, and the protein
// chosen. A model with no page in it, so the tests drive it with a stand-in fetch and clock.
//
// Nothing is the person's choice until they pick a suggestion or confirm BDB's guess; only
// then is `target` sent with a share. Otherwise BDB guesses from the run's name itself and
// flags the guess.
import { paths } from "./share.js";

/** How long typing must pause before BDB is asked, in ms. */
export const TYPE_DELAY = 200;

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

/** One suggestion as BDB sent it, checked; null when it is not one. */
export function readSuggestion(raw) {
  if (!isObj(raw) || !Number.isInteger(raw.protein) || typeof raw.name !== "string") return null;
  const m = isObj(raw.matched) ? raw.matched : {};
  return {
    id: raw.protein,
    name: raw.name,
    antibody: raw.is_antibody === true,
    projects: Array.isArray(raw.projects) ? raw.projects.filter((p) => typeof p === "string") : [],
    matched: { kind: typeof m.kind === "string" ? m.kind : "", text: typeof m.text === "string" ? m.text : "", of: typeof m.of === "string" ? m.of : null },
  };
}

/** What matched, in a few words: "alias 12B4", "lot AR000-001-01", "culture alias X, of BP900-001-e01". */
export function matchedWords(m) {
  const of = m.of ? `, of ${m.of}` : "";
  switch (m.kind) {
    case "name": return "name";
    case "alias": return `alias ${m.text}`;
    case "culture code": return `culture ${m.text}`;
    case "culture alias": return `culture alias ${m.text}${of}`;
    case "lot code": return `lot ${m.text}`;
    case "lot alias": return `lot alias ${m.text}${of}`;
    case "guess": return m.text;
    default: return m.text;
  }
}

/** The second line of a suggestion: antibody or protein, its projects, what matched. */
export function suggestionLine(s) {
  return [s.antibody ? "antibody" : "protein", s.projects.join(", "), s.matched.kind === "name" ? "" : `matched ${matchedWords(s.matched)}`]
    .filter(Boolean).join(" · ");
}

/**
 * The box's model. `fetch` and `root` reach BDB; `clock` is { set, clear } (setTimeout's).
 * State, read with get(), told to subscribe():
 *   text         what is in the box
 *   list         suggestions on show; open when non-empty and `open`
 *   open, active the list shown, and the suggestion the arrow keys are on (-1: none)
 *   guess        { list, note } BDB's guesses from the run's name: one is shown in the box to
 *                confirm, several are offered; null before asking or after a choice
 *   chosen       { id, name, how: "picked" | "confirmed" | "saved" } or null
 *   loading, error
 */
export function createTargetBox({ fetch, root, clock = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) }, delay = TYPE_DELAY }) {
  let state = { text: "", list: [], open: false, active: -1, guess: null, chosen: null, loading: false, error: null };
  const listeners = new Set();
  const set = (patch) => {
    state = { ...state, ...patch };
    for (const f of listeners) f(state);
  };
  let timer = null;
  let asked = 0;

  async function ask(params) {
    const seq = ++asked;
    set({ loading: true, error: null });
    try {
      const url = `${paths(root).targets}?${new URLSearchParams(params)}`;
      const res = await fetch(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
      const body = await res.json().catch(() => null);
      if (seq !== asked) return null; // a later question has been asked
      if (!res.ok) {
        set({ loading: false, error: res.status === 403 ? "Sign in to BDB to look up proteins." : `BDB answered ${res.status}.` });
        return null;
      }
      const list = (Array.isArray(body?.suggestions) ? body.suggestions : []).map(readSuggestion).filter(Boolean);
      set({ loading: false });
      return list;
    } catch (err) {
      if (seq === asked) set({ loading: false, error: `Couldn't reach BDB (${err?.message || String(err)}).` });
      return null;
    }
  }

  return {
    get: () => state,
    subscribe(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },

    /** Typing: the choice is let go, and BDB is asked once typing pauses. */
    type(text) {
      clock.clear(timer);
      set({ text, chosen: null, active: -1 });
      const q = text.trim();
      if (!q) {
        asked++;
        set({ list: [], open: false, loading: false });
        return;
      }
      timer = clock.set(async () => {
        const list = await ask({ q });
        if (list) set({ list, open: true, active: list.length ? 0 : -1 });
      }, delay);
    },

    /** Arrow keys: move along the list (opening it if it has suggestions). */
    move(by) {
      const n = state.list.length;
      if (!n) return;
      if (!state.open) return set({ open: true, active: by > 0 ? 0 : n - 1 });
      set({ active: (state.active + by + n) % n });
    },

    /** A suggestion chosen (click, or Enter on the active one): it is the person's choice. */
    pick(i = state.active) {
      const s = state.list[i];
      if (!s) return false;
      clock.clear(timer);
      asked++;
      set({ chosen: { id: s.id, name: s.name, how: "picked" }, text: s.name, list: [], open: false, active: -1, guess: null });
      return true;
    },

    /** BDB's guess confirmed with one click. */
    confirm(i = 0) {
      const s = state.guess?.list[i];
      if (!s) return false;
      set({ chosen: { id: s.id, name: s.name, how: "confirmed" }, text: s.name, guess: null, list: [], open: false });
      return true;
    },

    /** Escape: the list closes; a second Escape clears what was typed. */
    escape() {
      if (state.open) return set({ open: false, active: -1 });
      if (!state.chosen && state.text) {
        clock.clear(timer);
        asked++;
        set({ text: "", list: [], loading: false });
      }
    },

    /** The choice let go, and the box emptied. */
    clear() {
      clock.clear(timer);
      asked++;
      set({ text: "", list: [], open: false, active: -1, chosen: null, loading: false, error: null });
    },

    /** A choice restored from a saved state. */
    restore(target) {
      set({ chosen: target ? { ...target, how: "saved" } : null, text: target?.name ?? "", guess: null, list: [], open: false });
    },

    /** On loading a run: what BDB would guess it is of, unless a choice is already made. */
    async guessFor(runName) {
      if (!runName) return;
      const list = await ask({ run: runName });
      if (!list || state.chosen || state.text.trim()) return;
      set({ guess: list.length ? { list: list.slice(0, 5) } : null });
    },

    /** The id to send as `target`: only a protein the person picked or confirmed. */
    target: () => state.chosen?.id ?? null,
  };
}
