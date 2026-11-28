/**
 * Client-side chart export (no server round trip, no dependency). PNG is drawn on a canvas from the layout; PDF embeds the same canvas as a JPEG in a
 * minimal single-page PDF. The export carries ONLY what the chart shows: company name, export date, position titles, holder names, vacancies.
 * Never national id, phone, birth date, email, salary, account state, roles or pictures.
 */
import { NODE_H, NODE_W, type Layout } from "./layout";

export interface ExportLabels { vacant: string; acting: string; deputy: string; title: string; exportedOn: string }
export interface ExportInput {
  layout: Layout;
  companyName: string;
  dateLabel: string;
  rtl: boolean;
  dark: boolean;
  labels: ExportLabels;
  holder: (id: number) => { name: string; line: string } | null;
  titleOf: (n: Layout["placed"][number]["node"]) => string;
}

/** Canvas limits: longest side and total pixels. Beyond them the export is scaled down (the UI warns when the scale drops below READABLE_SCALE). */
const MAX_SIDE = 16000, MAX_AREA = 90_000_000;
export const READABLE_SCALE = 0.45;

export function exportScale(layout: Layout): number {
  const w = layout.width + 80, h = layout.height + 80 + 84;
  return Math.min(2, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_AREA / (w * h)));
}

export function drawChart(input: ExportInput): HTMLCanvasElement {
  const { layout, rtl, dark } = input;
  const pad = 40, head = 84;
  const wLogical = layout.width + pad * 2, hLogical = layout.height + pad * 2 + head;
  const scale = exportScale(layout);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.floor(wLogical * scale));
  c.height = Math.max(1, Math.floor(hLogical * scale));
  const g = c.getContext("2d");
  if (!g) throw new Error("canvas unavailable");
  g.scale(scale, scale);
  const bg = dark ? "#101810" : "#ffffff", fg = dark ? "#f2f6f2" : "#18221c", muted = dark ? "#9db0a1" : "#51604f", line = dark ? "#3a4d40" : "#b8c6bb", card = dark ? "#16211a" : "#f5f7f4";
  g.fillStyle = bg; g.fillRect(0, 0, wLogical, hLogical);
  g.direction = rtl ? "rtl" : "ltr";
  g.textBaseline = "alphabetic";
  const align = rtl ? "right" : "left";
  g.fillStyle = fg; g.font = "700 22px sans-serif"; g.textAlign = align;
  g.fillText(input.companyName, rtl ? wLogical - pad : pad, 40);
  g.font = "400 14px sans-serif"; g.fillStyle = muted;
  g.fillText(`${input.labels.title} · ${input.labels.exportedOn} ${input.dateLabel}`, rtl ? wLogical - pad : pad, 64);
  g.translate(pad, pad + head);
  g.strokeStyle = line; g.lineWidth = 1.5;
  for (const e of layout.edges) {
    const my = (e.y1 + e.y2) / 2;
    g.beginPath(); g.moveTo(e.x1, e.y1);
    if (e.hang) { g.lineTo(e.x1, e.y2); g.lineTo(e.x2, e.y2); } else { g.lineTo(e.x1, my); g.lineTo(e.x2, my); g.lineTo(e.x2, e.y2); }
    g.stroke();
  }
  const fit = (text: string, max: number) => {
    if (g.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1);
    return t + "…";
  };
  for (const p of layout.placed) {
    g.fillStyle = card; g.strokeStyle = p.node.vacant ? "#b3261e" : line; g.lineWidth = 1.5;
    if (p.node.vacant) g.setLineDash([6, 4]);
    g.beginPath(); g.roundRect(p.x, p.y, NODE_W, NODE_H, 10); g.fill(); g.stroke(); g.setLineDash([]);
    g.textAlign = align;
    const tx = rtl ? p.x + NODE_W - 12 : p.x + 12;
    g.fillStyle = fg; g.font = "600 14px sans-serif"; g.fillText(fit(input.titleOf(p.node), NODE_W - 24), tx, p.y + 26);
    const h = p.node.effective_holder_id ? input.holder(p.node.effective_holder_id) : null;
    g.font = "400 13px sans-serif";
    const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");
    const avatar = (name: string, cy: number) => {
      const cx = rtl ? p.x + NODE_W - 22 : p.x + 22;
      g.fillStyle = dark ? "#2f6b3f" : "#1f5a2e"; g.beginPath(); g.arc(cx, cy, 10, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ffffff"; g.font = "700 9px sans-serif"; g.textAlign = "center"; g.fillText(initials(name), cx, cy + 3); g.textAlign = align;
    };
    const txx = rtl ? p.x + NODE_W - 40 : p.x + 40;
    g.font = "400 13px sans-serif";
    if (p.node.vacant) {
      g.fillStyle = "#b3261e"; g.fillText(input.labels.vacant, tx, p.y + 48);
      if (h) { avatar(h.name, p.y + 68); g.fillStyle = fg; g.fillText(fit(`${input.labels.acting}: ${h.name}`, NODE_W - 52), txx, p.y + 72); }
    } else if (h) {
      avatar(h.name, p.y + 52); g.fillStyle = fg; g.fillText(fit(h.name, NODE_W - 52), txx, p.y + 50); g.fillStyle = muted; g.fillText(fit(h.line, NODE_W - 52), txx, p.y + 68);
    }
    if (!p.node.vacant && p.node.acting_id) { g.fillStyle = muted; g.font = "400 12px sans-serif"; g.fillText(input.labels.acting, tx, p.y + 92); }
    else if (p.node.deputy_ids.length > 0) { g.fillStyle = muted; g.font = "400 12px sans-serif"; g.fillText(`${input.labels.deputy} ×${p.node.deputy_ids.length}`, tx, p.y + 92); }
    if (p.collapsed && p.hiddenCount > 0) {
      g.font = "700 12px sans-serif"; g.fillStyle = fg; g.textAlign = rtl ? "left" : "right";
      g.fillText(`+${p.hiddenCount}`, rtl ? p.x + 12 : p.x + NODE_W - 12, p.y + 92); g.textAlign = align;
    }
  }
  return c;
}

export function canvasToPngBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("png failed"))), "image/png"));
}

const ISO_PAGES: readonly (readonly [string, number, number])[] = [["A4", 595.28, 841.89], ["A3", 841.89, 1190.55], ["A2", 1190.55, 1683.78], ["A1", 1683.78, 2383.94], ["A0", 2383.94, 3370.39]];
const PAGE_MARGIN = 24, MIN_PRINT_FIT = 0.6;

/** Page for a chart image whose natural size is (wPt, hPt): the smallest ISO A page, orientation following the chart's aspect, where it fits at 60% or more of natural size; otherwise a custom page the size of the chart. */
export function choosePdfPage(wPt: number, hPt: number): { name: string; w: number; h: number; fit: number } {
  const landscape = wPt >= hPt;
  for (const [name, a, b] of ISO_PAGES) {
    const pw = landscape ? b : a, ph = landscape ? a : b;
    const fit = Math.min((pw - PAGE_MARGIN * 2) / wPt, (ph - PAGE_MARGIN * 2) / hPt, 1);
    if (fit >= MIN_PRINT_FIT) return { name: `${name}-${landscape ? "landscape" : "portrait"}`, w: pw, h: ph, fit };
  }
  const k = Math.min(1, 14400 / wPt, 14400 / hPt);
  return { name: "custom", w: +(wPt * k).toFixed(2), h: +(hPt * k).toFixed(2), fit: k };
}

/** Single-page PDF with the canvas embedded as a DCT (JPEG) image, on a page chosen by choosePdfPage. `scale` is the canvas pixels per logical pixel. */
export type PaperChoice = "auto" | "A4" | "A3" | "A2";
/** Fixed paper (A4/A3/A2), orientation following the chart; `fit` is the print scale (1 = natural size) and may be well below READABLE_PRINT. */
export function fixedPdfPage(paper: Exclude<PaperChoice, "auto">, wPt: number, hPt: number): { name: string; w: number; h: number; fit: number } {
  const [name, a, b] = ISO_PAGES.find((p) => p[0] === paper)!;
  const landscape = wPt >= hPt;
  const pw = landscape ? b : a, ph = landscape ? a : b;
  return { name: `${name}-${landscape ? "landscape" : "portrait"}`, w: pw, h: ph, fit: Math.min((pw - PAGE_MARGIN * 2) / wPt, (ph - PAGE_MARGIN * 2) / hPt, 1) };
}
/** Body text is drawn at 13 px (9.75 pt) at natural size. Below this printed size text is hard to read. */
export const MIN_READABLE_PT = 6;
export const BODY_PT = 13 * 0.75;
export function printedTextPt(fit: number): number { return +(BODY_PT * fit).toFixed(1); }

export function canvasToPdfBlob(c: HTMLCanvasElement, title: string, scale = 1, paper: PaperChoice = "auto"): { blob: Blob; page: ReturnType<typeof choosePdfPage> } {
  const jpeg = atob(c.toDataURL("image/jpeg", 0.92).split(",")[1]);
  const jb = new Uint8Array(jpeg.length);
  for (let i = 0; i < jpeg.length; i++) jb[i] = jpeg.charCodeAt(i);
  const page = paper === "auto" ? choosePdfPage((c.width / scale) * 0.75, (c.height / scale) * 0.75) : fixedPdfPage(paper, (c.width / scale) * 0.75, (c.height / scale) * 0.75);
  const pw = +page.w.toFixed(2), ph = +page.h.toFixed(2);
  const iw = +((c.width / scale) * 0.75 * page.fit).toFixed(2), ih = +((c.height / scale) * 0.75 * page.fit).toFixed(2);
  const ix = +((pw - iw) / 2).toFixed(2), iy = +((ph - ih) / 2).toFixed(2);
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array | string) => { const u = typeof b === "string" ? enc.encode(b) : b; parts.push(u); len += u.length; };
  const obj = (n: number, body: string) => { offsets[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = len;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jb.length} >>\nstream\n`);
  push(jb); push("\nendstream\nendobj\n");
  const content = `q ${iw} 0 0 ${ih} ${ix} ${iy} cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const safe = title.replace(/[^\x20-\x7e]/g, "").replace(/[()\\]/g, "");
  obj(6, `<< /Title (${safe}) /Producer (Conure) >>`);
  const xref = len;
  push(`xref\n0 7\n0000000000 65535 f \n${[1, 2, 3, 4, 5, 6].map((i) => String(offsets[i]).padStart(10, "0") + " 00000 n \n").join("")}`);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return { blob: new Blob(parts as BlobPart[], { type: "application/pdf" }), page };
}
