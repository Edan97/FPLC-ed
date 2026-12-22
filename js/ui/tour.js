// The guided tour of the page: one step for each part, in the order a run is worked through. It
// shows and never does: it switches the page to the view a step is about, outlines the part with
// the rest of the frame dimmed, and says a sentence or two. It never types, drags, presses a
// control's action, saves or shares. The words are in js/tour/steps.js.
//
// It starts from the Tour button, or from the card offered once on a first visit; never by itself.
// With no run loaded its first step offers a made-up example run (js/tour/example.js), which is
// taken away again when the tour ends. Whatever the tour changed (the section, the panel's fold,
// the Run part's table, the scroll) is put back at the end; the only thing it writes to storage
// is the key saying the offer was made.
import { STEPS, WORDS, OFFER_KEY, MIN_WIDTH } from "../tour/steps.js";
import { withExample } from "../tour/example.js";
import { chooseSection, foldPanel } from "../workbench.js";
import { $, h, storage } from "./dom.js";
import { scrollColumnTo } from "./shell.js";

const TABBABLE = "a[href], button, input, select, textarea, [tabindex], [contenteditable='true']";
const GAP = 12; // between the outlined part and the card
const CARD_WIDTH = 320;

// ------------------------------------------------------------------ what is on the page

/** Whether an element is on the page now: no hidden ancestor, other than the panels the strip shows. */
export function onPage(el) {
  if (!el) return false;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n.hidden && !n.matches("[data-section]")) return false;
  }
  return true;
}

/** Whether a step is shown for this state: its parts are on the page, and a run is (or is not) loaded. */
export function applies(step, s, doc = document) {
  if (!!step.empty === !!s.run) return false;
  if (!onPage(doc.querySelector(step.selector))) return false;
  return !step.needs || onPage(doc.querySelector(step.needs));
}

/** The steps shown now, in order. */
export const plan = (s, doc = document) => STEPS.filter((step) => applies(step, s, doc));

// ------------------------------------------------------------------ where the card goes

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Where a card of `size` goes beside `target`, within `bounds` (all { left, top, right, bottom }):
 * to the right, the left, below or above, the first that fits without covering the part. When none
 * does (a part that fills the column) the card sits over the part's lower right corner, inside the
 * bounds.
 */
export function placeCard(target, size, bounds, gap = GAP) {
  const { width: w, height: ht } = size;
  const fit = (left, top) => ({ left, top, right: left + w, bottom: top + ht });
  const inside = (r) => r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom;
  const midY = Math.max(bounds.top, Math.min(bounds.bottom - ht, target.top));
  const midX = Math.max(bounds.left, Math.min(bounds.right - w, target.left));
  const tries = [
    fit(target.right + gap, midY), fit(target.left - gap - w, midY),
    fit(midX, target.bottom + gap), fit(midX, target.top - gap - ht),
  ];
  const ok = tries.find((r) => inside(r) && !overlaps(r, target));
  const at = ok ?? fit(Math.max(bounds.left, bounds.right - w - gap * 2), Math.max(bounds.top, bounds.bottom - ht - gap * 2));
  return { left: at.left, top: at.top };
}

/** The part of `a` that lies within `b`. */
const clip = (a, b) => ({
  left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
  right: Math.max(Math.max(a.left, b.left), Math.min(a.right, b.right)),
  bottom: Math.max(Math.max(a.top, b.top), Math.min(a.bottom, b.bottom)),
});

const rectOf = (el) => {
  const r = el.getBoundingClientRect?.();
  return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : { left: 0, top: 0, right: 0, bottom: 0 };
};

const visible = (el) => onPage(el) && !el.disabled && el.getAttribute("tabindex") !== "-1";
const tabbables = (root) => (root ? [...root.querySelectorAll(TABBABLE)].filter(visible) : []);

// ------------------------------------------------------------------ the tour

export function mountTour(store, { choose } = {}) {
  const button = $("tour-button");
  const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
  const stripTo = choose ?? ((section) => {
    const tab = $(`section-${section}`);
    if (tab) tab.click(); // the strip's own way: it scrolls the column to the part and unfolds the panel
    else store.set((s) => chooseSection(s, section));
  });

  let tour = null; // { step, before, scroll, example, parts, card, target }

  // ---- the offer, once, on a first visit and only while no run is loaded
  const offer = h("div", { className: "popover tour-offer", attrs: { role: "group", "aria-label": "Guided tour" }, hidden: true },
    h("p", { id: "tour-offer-text" }, WORDS.offer),
    h("div", { className: "buttons" },
      h("button", { type: "button", className: "btn", on: { click: () => hideOffer() } }, WORDS.offerNo),
      h("button", { type: "button", className: "btn primary", on: { click: () => { hideOffer(); start(); } } }, WORDS.offerYes)));
  offer.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideOffer();
      button.focus();
    }
  });
  button.after(offer);
  function hideOffer() {
    offer.hidden = true;
  }
  function offered() {
    try {
      const st = storage();
      if (!st) return false;
      if (st.getItem(OFFER_KEY)) return true;
      st.setItem(OFFER_KEY, "1");
    } catch {
      // a browser that refuses storage is offered the tour on every visit
    }
    return false;
  }
  if (!store.get().run && !offered()) offer.hidden = false;
  store.subscribe((s) => {
    if (s.run) hideOffer();
  });

  // ---- showing a step
  const narrow = () => window.innerWidth < MIN_WIDTH;

  function applyView(step, target) {
    const v = step.view ?? {};
    let s = store.get();
    if (v.runView && s.runView !== v.runView) store.set({ runView: v.runView });
    if (v.section && s.section !== v.section) stripTo(v.section);
    s = store.get();
    if (s.folded && $("panel").contains(target)) store.set((x) => foldPanel(x, false));
    if ($("main").contains(target)) scrollColumnTo(target);
    else target.scrollIntoView?.({ block: "nearest", behavior: smooth() });
  }

  /** Focus goes into the card: to its main button, or to its title when that button is off. */
  function focusCard() {
    const primary = [...tour.card.querySelectorAll("[data-primary]")].find((b) => !b.disabled);
    (primary ?? tour.card.querySelector("h2")).focus();
  }

  function go(step) {
    tour.step = step;
    const target = document.querySelector(step.selector);
    tour.target = target;
    applyView(step, target);
    buildCard(step);
    place();
    focusCard();
  }

  const order = (step) => STEPS.indexOf(step);
  const nextOf = (step) => plan(store.get()).find((x) => order(x) > order(step));
  const prevOf = (step) => plan(store.get()).filter((x) => order(x) < order(step)).pop();
  const next = () => {
    const to = nextOf(tour.step);
    if (to) go(to);
    else end();
  };
  const back = () => {
    const to = prevOf(tour.step);
    if (to) go(to);
  };

  function useExample() {
    tour.loading = true;
    store.set((s) => (s.run ? s : withExample(s)));
    tour.example = store.get().run;
    tour.loading = false;
    requestAnimationFrame(() => tour && next());
  }

  function buildCard(step) {
    tour.card?.remove();
    const s = store.get();
    const shown = plan(s);
    const at = shown.indexOf(step);
    const last = !shown.some((x) => STEPS.indexOf(x) > STEPS.indexOf(step));
    const waiting = !!step.empty;
    const btn = (label, onClick, props = {}) => h("button", { type: "button", className: "btn", on: { click: onClick }, ...props }, label);
    const card = h("div", {
      className: "tour-card",
      attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-title", "aria-describedby": "tour-text" },
    },
    waiting ? null : h("p", { className: "tour-count" }, WORDS.count(at + 1, shown.length)),
    h("h2", { id: "tour-title", tabIndex: -1 }, step.title),
    h("p", { id: "tour-text" }, step.text, s.example && step.example ? ` ${step.example}` : ""),
    waiting ? h("div", { className: "buttons" }, btn(WORDS.example, useExample, { className: "btn primary", dataset: { primary: "" } })) : null,
    h("div", { className: "tour-actions" },
      btn(WORDS.back, back, { disabled: at <= 0 }),
      btn(last && !waiting ? WORDS.finish : WORDS.next, next, {
        className: waiting ? "btn" : "btn primary", disabled: waiting, dataset: waiting ? {} : { primary: "" },
        title: waiting ? WORDS.exampleWait : "",
      }),
      h("span", { className: "spacer" }),
      btn(WORDS.close, () => end(), { className: "btn quiet" })));
    tour.card = card;
    document.body.append(card);
  }

  // ---- the outline, the dimming and the card's place; kept in step with scrolling and resizing
  function place() {
    if (!tour) return;
    const frame = rectOf($("frame"));
    const part = tour.target.closest(".bench-main, .panel-body");
    let box = rectOf(tour.target);
    if (part) box = clip(box, rectOf(part));
    box = clip(box, frame);
    const fit = (el, r) => Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
    const [top, bottom, left, right, outline] = tour.parts;
    fit(top, { left: frame.left, top: frame.top, right: frame.right, bottom: box.top });
    fit(bottom, { left: frame.left, top: box.bottom, right: frame.right, bottom: frame.bottom });
    fit(left, { left: frame.left, top: box.top, right: box.left, bottom: box.bottom });
    fit(right, { left: box.right, top: box.top, right: frame.right, bottom: box.bottom });
    fit(outline, box);
    const card = tour.card;
    const at = placeCard(box, { width: card.offsetWidth || CARD_WIDTH, height: card.offsetHeight || 160 }, frame);
    card.style.left = `${at.left}px`;
    card.style.top = `${at.top}px`;
  }
  let queued = 0;
  const replace = () => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      place();
    });
  };

  // ---- keys: Escape ends the tour; Tab stays within the card and the outlined part
  function onKey(e) {
    if (!tour) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      end();
    } else if (e.key === "Tab") {
      const list = [...tabbables(tour.card), ...tabbables(tour.target)];
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement);
      const to = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i < 0 || i === list.length - 1 ? 0 : i + 1);
      list[to].focus();
    }
  }
  function onFocusIn(e) {
    if (!tour?.card || tour.card.contains(e.target) || tour.target.contains(e.target)) return;
    focusCard();
  }
  const onResize = () => {
    if (narrow()) end();
    else replace();
  };
  // a run opened while the first step waits (the person's own export) is the run the tour goes on with
  const unsubscribe = (() => {
    let off = null;
    return {
      on() {
        off = store.subscribe((s, before) => {
          if (!tour) return;
          if (s.run && !before.run && tour.step.empty && !tour.loading) requestAnimationFrame(() => tour?.step.empty && next());
          if (tour.example && s.run !== tour.example) {
            // the example was replaced by a run of the person's: that run is theirs to keep
            tour.example = null;
            if (s.example) store.set({ example: false });
          }
        });
      },
      off() {
        off?.();
      },
    };
  })();

  function start() {
    if (tour || narrow()) return;
    const s = store.get();
    hideOffer();
    const main = $("main");
    tour = {
      before: s, scroll: [main.scrollTop, $("panel-body").scrollTop], example: null, loading: false,
      parts: ["top", "bottom", "left", "right", "outline"].map((k) => h("div", { className: `tour-${k === "outline" ? "outline" : "dim"}`, attrs: { "aria-hidden": "true" },
        on: k === "outline" ? {} : { mousedown: (e) => e.preventDefault() } })),
    };
    document.body.append(...tour.parts);
    button.disabled = true;
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("resize", onResize);
    document.addEventListener("scroll", replace, { capture: true, passive: true });
    unsubscribe.on();
    go(plan(s)[0]);
  }

  /** However it ends: the page is put back as it was when the tour started. */
  function end() {
    if (!tour) return;
    const { before, card, parts, scroll } = tour;
    const mine = tour.example && store.get().run === tour.example;
    tour = null;
    card.remove();
    for (const p of parts) p.remove();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("scroll", replace, { capture: true });
    unsubscribe.off();
    if (mine) store.set(() => before); // the example goes, and the page is as it was
    else store.set({ section: before.section, folded: before.folded, runView: before.runView });
    $("main").scrollTop = scroll[0];
    $("panel-body").scrollTop = scroll[1];
    button.disabled = false;
    button.focus();
  }

  button.addEventListener("click", () => start());
  return { start, end, active: () => !!tour };
}
