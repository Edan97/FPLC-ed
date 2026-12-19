// Small helpers for building the page. Everything typed by a person or read from a file goes in
// as text (textContent, setAttribute), never as markup.

export const $ = (id) => document.getElementById(id);

/**
 * An element: h("td", { className: "num" }, "12.5"). Props are set as properties, except
 * attributes given as attrs: { "aria-label": ... } and data as dataset: {...}. Children are nodes
 * or strings (put in as text); null and false are skipped.
 */
export function h(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  const { attrs, dataset, on, ...rest } = props ?? {};
  Object.assign(e, rest);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null && v !== false) e.setAttribute(k, String(v));
  Object.assign(e.dataset, dataset ?? {});
  for (const [k, f] of Object.entries(on ?? {})) e.addEventListener(k, f);
  for (const c of children.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}

/** A header row: labels, the numeric ones right-aligned. */
export function headRow(labels, numeric = []) {
  return h("tr", {}, labels.map((l, j) => h("th", { className: numeric.includes(j) ? "num" : "" }, l)));
}

/** A row of text cells. */
export function row(values, numeric = []) {
  return h("tr", {}, values.map((v, j) => h("td", { className: numeric.includes(j) ? "num" : "" }, v ?? "")));
}

// a cell's text; a choice in it reads as the option chosen
const cellText = (c) => {
  const sel = c.querySelector("select");
  return (sel ? sel.selectedOptions[0]?.text ?? "" : c.textContent).trim();
};

/** Tab-separated text of a table's rows, header included: pastes as a table into a spreadsheet. */
export function tableText(table) {
  return Array.from(table.querySelectorAll("tr"))
    .map((tr) => Array.from(tr.children).map(cellText).join("\t"))
    .join("\n");
}

/** A button says Copied (or Copy failed) for a moment. */
export function flash(btn, ok) {
  const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
  btn.textContent = ok ? "Copied" : "Copy failed";
  btn.classList.toggle("done", ok);
  clearTimeout(btn._timer);
  btn._timer = setTimeout(() => {
    btn.textContent = label;
    btn.classList.remove("done");
  }, 1600);
}

export async function copyText(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
    flash(btn, true);
  } catch (err) {
    console.error(err);
    flash(btn, false);
  }
}

/** Save a blob as a file. */
export function save(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** localStorage, or undefined where the browser refuses it. */
export function storage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
