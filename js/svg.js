// A recorder with the part of CanvasRenderingContext2D that plot.js draws with, so the same drawing
// routine writes an SVG. `drawChromatogram(svgCanvas(...).canvas, ...)` is the figure as vectors;
// nothing about the figure is drawn twice. `measure(text, font)` gives a text's width in the
// canvas's units (a browser passes a canvas context's measureText), so the layout matches the PNG.

const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v) => String(Math.round(v * 100) / 100);

/** "600 38px Arial, ..." as SVG font attributes. */
function fontAttrs(font) {
  const m = /^(\d+|normal|bold)\s+([\d.]+)px\s+(.*)$/.exec(font);
  if (!m) return "";
  return ` font-family="${esc(m[3])}" font-size="${m[2]}" font-weight="${m[1]}"`;
}

const BASELINE = { top: "hanging", middle: "central", bottom: "text-after-edge", alphabetic: "auto" };
const ANCHOR = { left: "start", start: "start", right: "end", end: "end", center: "middle" };

/** { canvas, svg() }: pass `canvas` where plot.js takes one, then read the document with svg(). */
export function svgCanvas(width, height, measure) {
  const out = [];
  let clips = 0;
  let m = [1, 0, 0, 1, 0, 0];
  let path = [];
  const stack = [];
  let open = 0; // clip groups open now

  const mul = (a, b) => [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const dashAttr = (c) => (c.dash.length ? ` stroke-dasharray="${c.dash.map(num).join(" ")}"` : "");
  const d = () => path.map(([k, x, y]) => `${k}${num(x)} ${num(y)}`).join("");

  const ctx = {
    fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, lineJoin: "miter", lineCap: "butt",
    font: "400 10px sans-serif", textAlign: "start", textBaseline: "alphabetic", dash: [],
    setTransform(a, b, c, dd, e, f) { m = [a, b, c, dd, e, f]; },
    translate(x, y) { m = mul(m, [1, 0, 0, 1, x, y]); },
    rotate(r) { m = mul(m, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]); },
    setLineDash(v) { ctx.dash = [...v]; },
    save() { stack.push({ m, open, state: { ...ctx, dash: [...ctx.dash] } }); },
    restore() {
      const s = stack.pop();
      if (!s) return;
      for (; open > s.open; open--) out.push("</g>");
      m = s.m;
      Object.assign(ctx, s.state);
    },
    beginPath() { path = []; },
    moveTo(x, y) { path.push(["M", ...at(x, y)]); },
    lineTo(x, y) { path.push(["L", ...at(x, y)]); },
    rect(x, y, w, h) {
      const p = [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)];
      path.push(["M", ...p[0]], ["L", ...p[1]], ["L", ...p[2]], ["L", ...p[3]], ["Z", "", ""]);
    },
    stroke() {
      if (!path.length) return;
      out.push(`<path d="${d().replace(/Z\s?/g, "Z")}" fill="none" stroke="${esc(ctx.strokeStyle)}" stroke-width="${num(ctx.lineWidth * Math.hypot(m[0], m[1]))}" stroke-linejoin="${ctx.lineJoin}" stroke-linecap="${ctx.lineCap}"${dashAttr(ctx)}/>`);
    },
    clip() {
      const id = `clip${++clips}`;
      out.push(`<clipPath id="${id}"><path d="${d().replace(/Z\s?/g, "Z")}"/></clipPath><g clip-path="url(#${id})">`);
      open++;
    },
    fillRect(x, y, w, h) {
      const [px, py] = at(x, y);
      const s = Math.hypot(m[0], m[1]);
      out.push(`<rect x="${num(px)}" y="${num(py)}" width="${num(w * s)}" height="${num(h * s)}" fill="${esc(ctx.fillStyle)}"/>`);
    },
    strokeRect(x, y, w, h) {
      const [px, py] = at(x, y);
      const s = Math.hypot(m[0], m[1]);
      out.push(`<rect x="${num(px)}" y="${num(py)}" width="${num(w * s)}" height="${num(h * s)}" fill="none" stroke="${esc(ctx.strokeStyle)}" stroke-width="${num(ctx.lineWidth * s)}"${dashAttr(ctx)}/>`);
    },
    measureText(text) { return { width: measure(String(text), ctx.font) }; },
    fillText(text, x, y, maxWidth) {
      const [px, py] = at(x, y);
      const turn = Math.atan2(m[1], m[0]);
      const rotate = Math.abs(turn) > 1e-9 ? ` transform="rotate(${num((turn * 180) / Math.PI)} ${num(px)} ${num(py)})"` : "";
      const squeeze = maxWidth && measure(String(text), ctx.font) > maxWidth
        ? ` textLength="${num(maxWidth)}" lengthAdjust="spacingAndGlyphs"` : "";
      out.push(`<text x="${num(px)}" y="${num(py)}" fill="${esc(ctx.fillStyle)}" text-anchor="${ANCHOR[ctx.textAlign] ?? "start"}" dominant-baseline="${BASELINE[ctx.textBaseline] ?? "auto"}"${fontAttrs(ctx.font)}${rotate}${squeeze}>${esc(text)}</text>`);
    },
  };

  const canvas = { width, height, getContext: () => ctx };
  return {
    canvas,
    /** The finished document. */
    svg() {
      const body = [...out];
      for (let i = 0; i < open; i++) body.push("</g>");
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${body.join("\n")}\n</svg>\n`;
    },
  };
}
