// One plain state object for the page, with a tiny subscribe pattern: set() replaces the state
// (a patch is merged in; a function maps the state to the next one) and tells every subscriber
// the new state and the one before, so each part redraws only when what it shows has changed.

export function createStore(initial) {
  let state = initial;
  const subscribers = new Set();
  return {
    get: () => state,
    set(change) {
      const next = typeof change === "function" ? change(state) : { ...state, ...change };
      if (next === state) return;
      const before = state;
      state = next;
      for (const f of subscribers) f(state, before);
    },
    subscribe(f) {
      subscribers.add(f);
      return () => subscribers.delete(f);
    },
  };
}

/** True when any of the named keys differs between two states (by identity). */
export function changed(state, before, ...keys) {
  return !before || keys.some((k) => state[k] !== before[k]);
}
