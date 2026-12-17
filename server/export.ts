/** CSV, Excel and PDF output. PDFs are printed by headless Chrome so Bangla text is shaped correctly. */
import ExcelJS from 'exceljs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright-core';
import { config } from './config';
import { AppError } from './lib';

export interface Table { title: string; subtitle?: string; columns: string[]; rows: unknown[][] }

/** Stops spreadsheet programs from running text typed by a customer as a formula. */
export const safeCell = (v: unknown) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v ?? '');

export async function toCsv(t: Table) {
  const esc = (v: unknown) => { const s = String(safeCell(v)); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return Buffer.from('﻿' + [t.columns, ...t.rows].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n', 'utf8');
}
export async function toXlsx(t: Table) {
  const wb = new ExcelJS.Workbook();
  wb.creator = config.company;
  const ws = wb.addWorksheet('Report', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(t.columns).font = { bold: true };
  for (const r of t.rows) ws.addRow(r.map(safeCell));
  ws.columns.forEach((c, i) => { c.width = Math.min(50, Math.max(12, t.columns[i].length + 2, ...t.rows.map((r) => String(r[i] ?? '').length + 2))); });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const font = (weight: number) => readFileSync(fileURLToPath(new URL(`../web/public/fonts/noto-sans-bengali-bengali-${weight}-normal.woff2`, import.meta.url))).toString('base64');
let css: string;
const style = () => (css ??= `
@font-face{font-family:BN;src:url(data:font/woff2;base64,${font(400)}) format('woff2');font-weight:400}
@font-face{font-family:BN;src:url(data:font/woff2;base64,${font(700)}) format('woff2');font-weight:700}
*{box-sizing:border-box}body{font-family:system-ui,'Segoe UI',Roboto,Arial,BN,sans-serif;font-size:11px;color:#14202b;margin:0;line-height:1.5}
header{display:flex;justify-content:space-between;border-bottom:3px solid #0f766e;padding-bottom:8px;margin-bottom:14px}header b{font-size:17px;color:#0f766e}
h1{font-size:18px;margin:0 0 4px}h2{font-size:12.5px;color:#0f766e;margin:16px 0 6px;border-bottom:1px solid #cbd5d1;padding-bottom:2px;break-after:avoid}
table{width:100%;border-collapse:collapse;margin:4px 0}th,td{border:1px solid #cbd5d1;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eef6f4}tr{break-inside:avoid}
td.n,th.n{text-align:right;white-space:nowrap}p{margin:3px 0;white-space:pre-wrap}ul{margin:3px 0;padding-left:18px}.muted{color:#5b6b75}
.draft{position:fixed;top:40%;left:0;right:0;text-align:center;font-size:52px;font-weight:700;color:rgba(190,30,30,.16);transform:rotate(-24deg)}`);

export const htmlTable = (head: string[], rows: unknown[][], numeric: number[] = []) =>
  `<table><thead><tr>${head.map((h, i) => `<th${numeric.includes(i) ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${numeric.includes(i) ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

let browser: Promise<Browser> | null = null;
export async function closeBrowser() { if (browser) { const b = await browser.catch(() => null); browser = null; await b?.close(); } }

export async function renderPdf(title: string, body: string, opts: { watermark?: string; landscape?: boolean } = {}): Promise<Buffer> {
  browser ??= chromium.launch({ executablePath: config.chromePath, args: ['--no-sandbox'] });
  let b: Browser;
  try { b = await browser; } catch {
    browser = null;
    throw new AppError(503, 'pdf_unavailable', ['PDF creation is not available on this server. Set CHROME_PATH.', 'এই server-এ PDF তৈরি করা যাচ্ছে না।']);
  }
  const context = await b.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${style()}</style></head><body>
      ${opts.watermark ? `<div class="draft">${esc(opts.watermark)}</div>` : ''}<header><div><b>${esc(config.company)}</b><div class="muted">Zen OS</div></div><div class="muted">${esc(new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }))}</div></header>${body}</body></html>`, { waitUntil: 'load' });
    return await page.pdf({ format: 'A4', landscape: opts.landscape, printBackground: true, margin: { top: '14mm', bottom: '16mm', left: '13mm', right: '13mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;color:#777">Confidential · <span class="pageNumber"></span> / <span class="totalPages"></span></div>' });
  } finally {
    await context.close();
  }
}
export const toPdf = (t: Table) => renderPdf(t.title, `<h1>${esc(t.title)}</h1><p class="muted">${esc(t.subtitle ?? '')}</p>${htmlTable(t.columns, t.rows)}${t.rows.length ? '' : '<p>—</p>'}`, { landscape: t.columns.length > 5 });
