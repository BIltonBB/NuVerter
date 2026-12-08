'use strict';

/* NuVerter — extra tools
   Copyright (C) 2026 BiltonB — GPL-3.0-or-later
   Self-contained modules for the newer utility tabs. app.js only wires the
   tab groups and delegates unknown actions/files to this file. */

const XESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const xesc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => XESC[c]);
const $x = (sel, root = document) => root.querySelector(sel);
const $$x = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const xfmt = (bytes) => (window.NU_FORMAT_BYTES ? window.NU_FORMAT_BYTES(bytes) : String(bytes) + ' B');
const xtoast = (title, message = '', type = 'info') => {
  if (window.NU_TOAST) window.NU_TOAST(title, message, type);
  else console.log('[NuVerter]', title, message);
};
const xdebounce = (fn, ms = 220) => {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};
const PDF_LIB_URL = new URL('../../vendor/pdf-lib/pdf-lib.esm.min.js', import.meta.url).href;
let pdfLibPromise = null;
async function xGetPdfLib() {
  if (window.PDFLib) return window.PDFLib;
  if (!pdfLibPromise) pdfLibPromise = import(PDF_LIB_URL);
  window.PDFLib = await pdfLibPromise;
  return window.PDFLib;
}
function xDownload(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function xDownloadText(text, name, mime = 'text/plain;charset=utf-8') {
  xDownload(new Blob([text], { type: mime }), name);
}
async function xReadText(file) {
  if (file && typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error || new Error('Could not read file'));
    r.readAsText(file);
  });
}
async function xReadArrayBuffer(file) {
  if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('Could not read file'));
    r.readAsArrayBuffer(file);
  });
}
function xBlobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error || new Error('Could not read file'));
    r.readAsDataURL(blob);
  });
}
const xbuf = (text) => new TextEncoder().encode(text);

/* ==========================================================================
   1. PDF page organizer
   ========================================================================== */
const PDF_ORG = { file: null, doc: null, pages: [], name: '' };

function pdfOrgBody() {
  return `<div class="stage-card">
    <div class="stage-head"><div class="stage-head-copy"><strong>Organize PDF</strong><span>Reorder, rotate, delete, extract or insert blank pages, then export a clean copy</span></div></div>
    <div class="stage-body">
      <input type="file" accept="application/pdf" id="pdf-org-file" data-extra-file="pdforg" hidden />
      <label class="btn btn-secondary btn-sm" for="pdf-org-file">Choose PDF</label>
      <span id="pdf-org-status" class="field-help" style="margin-left:8px"></span>
      <div id="pdf-org-list" class="extra-list"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-secondary btn-sm" data-action="pdf-org-add-blank" ${PDF_ORG.pages.length ? '' : 'disabled'}>Add blank page</button>
        <button class="btn btn-secondary btn-sm" data-action="pdf-org-select-all" ${PDF_ORG.pages.length ? '' : 'disabled'}>Select all</button>
        <button class="btn btn-secondary btn-sm" data-action="pdf-org-select-none" ${PDF_ORG.pages.length ? '' : 'disabled'}>Select none</button>
        <button class="btn btn-primary btn-sm" data-action="pdf-org-export" ${PDF_ORG.pages.length ? '' : 'disabled'}>Export PDF</button>
      </div>
      <p class="field-help" style="margin:8px 0 0">Use ↑ ↓ to reorder, ↻ to rotate, × to delete. Unchecked pages are skipped on export — that is also how you extract a subset.</p>
      <div id="pdf-org-out" class="util-out"></div>
    </div>
  </div>`;
}

function pdfOrgRender() {
  const list = $x('#pdf-org-list');
  const status = $x('#pdf-org-status');
  if (status) {
    status.textContent = PDF_ORG.file
      ? `${PDF_ORG.file.name} · ${PDF_ORG.pages.length} page(s)`
      : 'Choose a PDF to begin.';
  }
  if (!list) return;
  if (!PDF_ORG.pages.length) {
    list.innerHTML = '<p class="field-help">No pages loaded.</p>';
    return;
  }
  list.innerHTML = PDF_ORG.pages.map((p, i) => `
    <div class="extra-row${p.include ? '' : ' is-muted'}">
      <label class="extra-check"><input type="checkbox" data-pdf-include="${i}" ${p.include ? 'checked' : ''} /> ${i + 1}</label>
      <span class="extra-row-title">${p.blank ? '<em>Blank page</em>' : 'Page ' + (p.src + 1)}</span>
      <span class="extra-row-meta">${Math.round(p.w)}×${Math.round(p.h)}</span>
      <span class="extra-row-meta">${p.rotate ? '↻ ' + p.rotate + '°' : '—'}</span>
      <span class="extra-row-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-action="pdf-org-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="pdf-org-down" data-i="${i}" ${i === PDF_ORG.pages.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="pdf-org-rotate" data-i="${i}" title="Rotate 90°">↻</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="pdf-org-delete" data-i="${i}" title="Delete">×</button>
      </span>
    </div>`).join('');
}

async function pdfOrgLoad(file) {
  const status = $x('#pdf-org-status');
  if (status) status.textContent = 'Opening PDF…';
  try {
    const { PDFDocument } = await xGetPdfLib();
    const doc = await PDFDocument.load(await xReadArrayBuffer(file), { ignoreEncryption: true });
    PDF_ORG.file = file;
    PDF_ORG.doc = doc;
    PDF_ORG.name = file.name.replace(/\.[^.]+$/, '') || 'document';
    PDF_ORG.pages = doc.getPages().map((page, i) => ({
      src: i, blank: false, rotate: 0, include: true,
      w: page.getWidth(), h: page.getHeight()
    }));
    pdfOrgRender();
    xtoast('PDF loaded', `${file.name} · ${PDF_ORG.pages.length} page(s).`, 'success');
  } catch (e) {
    if (status) status.textContent = '';
    xtoast('PDF load failed', e?.message || 'Could not open the PDF.', 'error');
  }
}

async function pdfOrgExport() {
  const out = $x('#pdf-org-out');
  const selected = PDF_ORG.pages.filter((p) => p.include);
  if (!selected.length) { xtoast('Nothing selected', 'Tick at least one page.', 'error'); return; }
  try {
    const { PDFDocument, degrees } = await xGetPdfLib();
    const target = await PDFDocument.create();
    for (const entry of selected) {
      if (entry.blank) {
        const page = target.addPage([entry.w || 595.28, entry.h || 841.89]);
        if (entry.rotate) page.setRotation(degrees(entry.rotate % 360));
      } else {
        const [page] = await target.copyPages(PDF_ORG.doc, [entry.src]);
        const base = (page.getRotation()?.angle || 0);
        page.setRotation(degrees((base + entry.rotate) % 360));
        target.addPage(page);
      }
    }
    target.setTitle(PDF_ORG.name + ' (organized)');
    const bytes = await target.save({ useObjectStreams: true });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const name = `${PDF_ORG.name}-organized.pdf`;
    xDownload(blob, name);
    if (out) {
      out.innerHTML = `<a class="btn btn-secondary btn-sm" href="${URL.createObjectURL(blob)}" download="${xesc(name)}">Download ${xesc(name)}</a> <span class="muted" style="font-size:12px">${selected.length} page(s) · ${xfmt(blob.size)}</span>`;
    }
    xtoast('PDF exported', `${name} · ${selected.length} page(s).`, 'success');
  } catch (e) {
    xtoast('Export failed', e?.message || 'Could not build the PDF.', 'error');
  }
}

/* ==========================================================================
   2. Standalone text cleanup
   ========================================================================== */
function textCleanBody() {
  return `<div class="stage-card" id="txtclean-panel">
    <div class="stage-head"><div class="stage-head-copy"><strong>Text cleanup</strong><span>Fix pasted text before it goes anywhere — blank lines, wrapped lines, spacing, bullets, tables and code</span></div></div>
    <div class="stage-body">
      <input type="file" accept=".txt,.md,.markdown,.csv,.log,text/plain,text/markdown" id="txtclean-file" data-extra-file="txtclean" hidden />
      <label class="btn btn-secondary btn-sm" for="txtclean-file">Load text file</label>
      <textarea id="txtclean-in" class="input" rows="7" style="width:100%;margin-top:8px;font-family:var(--font-mono)" placeholder="Paste messy text here…"></textarea>
      <div class="tp-fields" style="margin-top:10px">
        <div class="field"><div class="field-head"><span class="field-label">Blank lines</span></div>
          <select id="tc-blank" class="select"><option value="off">Keep as-is</option><option value="collapse">Collapse repeats</option><option value="remove" selected>Remove empty lines</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Join wrapped lines</span></div>
          <select id="tc-join" class="select"><option value="off">Off</option><option value="on">On</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Flatten blocks</span></div>
          <select id="tc-flat" class="select"><option value="off">Off</option><option value="on">On</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Join with</span></div><input id="tc-sep" class="input" value=", " maxlength="12" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Protect</span></div>
          <select id="tc-protect" class="select"><option value="both" selected>Tables + code</option><option value="tables">Tables only</option><option value="none">Nothing</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Collapse extra spaces</span></div>
          <select id="tc-spaces" class="select"><option value="off">Off</option><option value="on">On</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Fix bullet markers</span></div>
          <select id="tc-bullets" class="select"><option value="off">Off</option><option value="on">On</option></select></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" data-action="txtclean-run">Clean</button>
        <button class="btn btn-secondary btn-sm" data-action="txtclean-copy">Copy result</button>
        <button class="btn btn-secondary btn-sm" data-action="txtclean-download">Download .txt</button>
        <button class="btn btn-ghost btn-sm" data-action="txtclean-clear">Clear</button>
      </div>
      <p id="txtclean-stats" class="field-help" style="margin:6px 0"></p>
      <textarea id="txtclean-out" class="input util-out" rows="10" readonly style="width:100%;font-family:var(--font-mono);white-space:pre"></textarea>
    </div>
  </div>`;
}

function textCleanOptions() {
  return {
    blank: $x('#tc-blank')?.value || 'off',
    join: ($x('#tc-join')?.value || 'off') === 'on',
    flatten: ($x('#tc-flat')?.value || 'off') === 'on',
    sep: $x('#tc-sep')?.value ?? ', ',
    protect: $x('#tc-protect')?.value || 'both',
    spaces: ($x('#tc-spaces')?.value || 'off') === 'on',
    bullets: ($x('#tc-bullets')?.value || 'off') === 'on'
  };
}

function textCleanRun() {
  const input = $x('#txtclean-in');
  const output = $x('#txtclean-out');
  const stats = $x('#txtclean-stats');
  if (!input || !output) return;
  const src = input.value;
  const clean = window.NU_CLEAN_TEXT || ((text) => text);
  const result = src.trim() ? clean(src, textCleanOptions()) : '';
  output.value = result;
  if (stats) {
    const before = src ? src.split(/\r?\n/).length : 0;
    const after = result ? result.split(/\r?\n/).length : 0;
    stats.textContent = `${before} → ${after} line(s) · ${src.length} → ${result.length} chars`;
  }
}

/* ==========================================================================
   3. CSV / TSV studio
   ========================================================================== */
const CSV_STUDIO = { headers: [], rows: [], output: '', ext: 'csv', mime: 'text/csv;charset=utf-8' };

function csvStudioBody() {
  return `<div class="stage-card">
    <div class="stage-head"><div class="stage-head-copy"><strong>CSV / TSV studio</strong><span>Parse, filter, sort and transpose delimited data; export JSON, Markdown or TSV</span></div></div>
    <div class="stage-body">
      <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values" id="csv-file" data-extra-file="csv" hidden />
      <label class="btn btn-secondary btn-sm" for="csv-file">Load CSV / TSV</label>
      <textarea id="csv-in" class="input" rows="6" style="width:100%;margin-top:8px;font-family:var(--font-mono)" placeholder="name,role,score&#10;Ada,Engineer,98&#10;Grace,Admiral,95"></textarea>
      <div class="tp-fields" style="margin-top:10px">
        <div class="field"><div class="field-head"><span class="field-label">Delimiter</span></div>
          <select id="csv-delim" class="select"><option value="auto" selected>Auto-detect</option><option value=",">Comma</option><option value="\t">Tab</option><option value=";">Semicolon</option><option value="|">Pipe</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">First row is header</span></div>
          <select id="csv-header" class="select"><option value="on" selected>Yes</option><option value="off">No</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Output</span></div>
          <select id="csv-format" class="select"><option value="table" selected>Table preview</option><option value="json">JSON</option><option value="md">Markdown table</option><option value="tsv">TSV</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Filter rows</span></div><input id="csv-filter" class="input" placeholder="contains…" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Sort column</span></div><select id="csv-sortcol" class="select"><option value="">No sort</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Sort direction</span></div>
          <select id="csv-sortdir" class="select"><option value="asc" selected>Ascending</option><option value="desc">Descending</option></select></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" data-action="csv-run">Parse &amp; preview</button>
        <button class="btn btn-secondary btn-sm" data-action="csv-transpose">Transpose</button>
        <button class="btn btn-secondary btn-sm" data-action="csv-copy">Copy output</button>
        <button class="btn btn-secondary btn-sm" data-action="csv-download">Download</button>
      </div>
      <p id="csv-stats" class="field-help" style="margin:6px 0"></p>
      <div id="csv-out" class="util-out extra-table-wrap"></div>
    </div>
  </div>`;
}

function csvDetectDelimiter(text) {
  const sample = String(text || '').split(/\r?\n/).slice(0, 8).join('\n');
  const candidates = [',', '\t', ';', '|'];
  let best = ',', bestScore = -1;
  for (const delim of candidates) {
    let count = 0, inQuotes = false;
    for (let i = 0; i < sample.length; i++) {
      const ch = sample[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count++;
    }
    if (count > bestScore) { bestScore = count; best = delim; }
  }
  return bestScore > 0 ? best : ',';
}

function csvParse(text, delim) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === delim) { row.push(cell); cell = ''; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
    cell += ch;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows.filter((r) => !(r.length === 1 && !r[0].trim()));
}

function csvEscapeCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvBuild() {
  const input = $x('#csv-in');
  const out = $x('#csv-out');
  const stats = $x('#csv-stats');
  if (!input) return;
  const text = input.value;
  if (!text.trim()) { if (out) out.innerHTML = '<p class="muted">Paste CSV or load a file first.</p>'; return; }
  const delimSel = $x('#csv-delim')?.value || 'auto';
  const delim = delimSel === 'auto' ? csvDetectDelimiter(text) : (delimSel === '\\t' ? '\t' : delimSel);
  const matrix = csvParse(text, delim);
  if (!matrix.length) { if (out) out.innerHTML = '<p class="muted">No rows found.</p>'; return; }
  const hasHeader = ($x('#csv-header')?.value || 'on') === 'on';
  const width = Math.max(1, ...matrix.map((r) => r.length));
  const rawHeaders = hasHeader ? matrix[0] : Array.from({ length: width }, (_, i) => 'Column ' + (i + 1));
  const seen = {};
  const headers = Array.from({ length: width }, (_, i) => {
    let h = String(rawHeaders[i] ?? '').trim() || 'Column ' + (i + 1);
    if (seen[h]) { seen[h]++; h += ' (' + seen[h] + ')'; } else seen[h] = 1;
    return h;
  });
  let rows = (hasHeader ? matrix.slice(1) : matrix).map((r) => Array.from({ length: width }, (_, i) => String(r[i] ?? '')));
  const filter = ($x('#csv-filter')?.value || '').trim().toLowerCase();
  if (filter) rows = rows.filter((r) => r.some((c) => c.toLowerCase().includes(filter)));
  const sortSel = $x('#csv-sortcol')?.value || '';
  const dir = ($x('#csv-sortdir')?.value || 'asc') === 'desc' ? -1 : 1;
  if (sortSel !== '') {
    const col = Number(sortSel);
    rows.sort((a, b) => {
      const av = a[col] ?? '', bv = b[col] ?? '';
      const an = Number(av), bn = Number(bv);
      const cmp = av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)
        ? an - bn : av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
      return cmp * dir;
    });
  }
  CSV_STUDIO.headers = headers;
  CSV_STUDIO.rows = rows;
  const format = $x('#csv-format')?.value || 'table';
  if (format === 'json') {
    const objects = rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
    CSV_STUDIO.output = JSON.stringify(objects, null, 2);
    CSV_STUDIO.ext = 'json'; CSV_STUDIO.mime = 'application/json;charset=utf-8';
  } else if (format === 'md') {
    const line = (cells) => '| ' + cells.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ') + ' |';
    CSV_STUDIO.output = [line(headers), line(headers.map(() => '---')), ...rows.map(line)].join('\n');
    CSV_STUDIO.ext = 'md'; CSV_STUDIO.mime = 'text/markdown;charset=utf-8';
  } else if (format === 'tsv') {
    CSV_STUDIO.output = [headers, ...rows].map((r) => r.join('\t')).join('\n');
    CSV_STUDIO.ext = 'tsv'; CSV_STUDIO.mime = 'text/tab-separated-values;charset=utf-8';
  } else {
    const head = '<tr>' + headers.map((h) => `<th>${xesc(h)}</th>`).join('') + '</tr>';
    const body = rows.map((r) => '<tr>' + r.map((c) => `<td>${xesc(c)}</td>`).join('') + '</tr>').join('');
    CSV_STUDIO.output = `<table class="extra-data-table"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    CSV_STUDIO.ext = 'csv'; CSV_STUDIO.mime = 'text/csv;charset=utf-8';
  }
  if (out) out.innerHTML = format === 'table'
    ? (rows.length ? CSV_STUDIO.output : '<p class="muted">No rows match the filter.</p>')
    : `<pre class="mono" style="white-space:pre-wrap;word-break:break-word">${xesc(CSV_STUDIO.output)}</pre>`;
  if (stats) stats.textContent = `${rows.length} row(s) × ${headers.length} column(s) · delimiter ${delim === '\t' ? 'tab' : delim}`;
  const sortCol = $x('#csv-sortcol');
  if (sortCol) {
    const current = sortCol.value;
    sortCol.innerHTML = '<option value="">No sort</option>' + headers.map((h, i) => `<option value="${i}">${xesc(h)}</option>`).join('');
    if (current && Number(current) < headers.length) sortCol.value = current;
  }
}

function csvTranspose() {
  const input = $x('#csv-in');
  if (!input || !input.value.trim()) return;
  const delimSel = $x('#csv-delim')?.value || 'auto';
  const delim = delimSel === 'auto' ? csvDetectDelimiter(input.value) : (delimSel === '\\t' ? '\t' : delimSel);
  const matrix = csvParse(input.value, delim);
  const width = Math.max(0, ...matrix.map((r) => r.length));
  const transposed = Array.from({ length: width }, (_, c) => matrix.map((r) => r[c] ?? ''));
  input.value = transposed.map((r) => r.map(csvEscapeCell).join(delim === '\t' ? '\t' : delim)).join('\n');
  csvBuild();
  xtoast('Transposed', 'Rows and columns were swapped.', 'success');
}

/* ==========================================================================
   4. Word & readability counter
   ========================================================================== */
const WC_STOP = new Set(('a,an,and,are,as,at,be,been,but,by,can,could,did,do,does,for,from,had,has,have,he,her,here,him,his,how,i,if,in,into,is,it,its,just,me,more,most,my,no,not,of,on,or,our,out,she,should,so,some,such,than,that,the,their,them,then,there,these,they,this,to,too,up,us,was,we,were,what,when,where,which,who,why,will,with,would,you,your').split(','));

function wordCountBody() {
  return `<div class="stage-card" id="wordcount-panel">
    <div class="stage-head"><div class="stage-head-copy"><strong>Word &amp; readability counter</strong><span>Words, reading time, keyword density and readability scores</span></div></div>
    <div class="stage-body">
      <input type="file" accept=".txt,.md,.markdown,.html,.htm,text/plain,text/markdown,text/html" id="wordcount-file" data-extra-file="wordcount" hidden />
      <label class="btn btn-secondary btn-sm" for="wordcount-file">Load text file</label>
      <textarea id="wordcount-in" class="input" rows="7" style="width:100%;margin-top:8px" placeholder="Paste text here…"></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" data-action="wc-run">Analyze</button>
        <button class="btn btn-secondary btn-sm" data-action="wc-copy">Copy report</button>
      </div>
      <div id="wc-stats" class="extra-stats" style="margin-top:12px"></div>
      <div id="wc-keywords" class="extra-keywords"></div>
    </div>
  </div>`;
}

function wcSyllables(word) {
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function wordCountAnalyze() {
  const text = $x('#wordcount-in')?.value || '';
  const statsEl = $x('#wc-stats');
  const keyEl = $x('#wc-keywords');
  if (!statsEl) return;
  const trimmed = text.trim();
  const words = trimmed.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
  const wordCount = words.length;
  const charCount = text.length;
  const charNoSpace = text.replace(/\s/g, '').length;
  const sentences = trimmed ? (trimmed.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) || []).filter((s) => s.trim()).length : 0;
  const paragraphs = trimmed ? trimmed.split(/\n\s*\n/).filter((p) => p.trim()).length : 0;
  const lines = trimmed ? trimmed.split(/\r?\n/).length : 0;
  const readingMin = wordCount / 200;
  const speakingMin = wordCount / 130;
  const syl = words.reduce((n, w) => n + wcSyllables(w), 0);
  const wps = sentences ? wordCount / sentences : 0;
  const spw = wordCount ? syl / wordCount : 0;
  const flesch = wordCount && sentences ? 206.835 - 1.015 * wps - 84.6 * spw : 0;
  const grade = wordCount && sentences ? 0.39 * wps + 11.8 * spw - 15.59 : 0;
  const complex = words.filter((w) => wcSyllables(w) >= 3).length;
  const fog = wordCount && sentences ? 0.4 * (wps + 100 * (complex / wordCount)) : 0;
  const label = flesch >= 80 ? 'Easy' : flesch >= 60 ? 'Plain' : flesch >= 40 ? 'Fairly hard' : flesch >= 20 ? 'Difficult' : 'Very difficult';
  const minutes = (n) => n < 1 ? `${Math.max(1, Math.round(n * 60))} sec` : `${n.toFixed(1)} min`;
  const freq = new Map();
  words.forEach((w) => {
    const key = w.toLowerCase();
    if (key.length < 2 || WC_STOP.has(key)) return;
    freq.set(key, (freq.get(key) || 0) + 1);
  });
  const top = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const cells = [
    ['Words', wordCount], ['Characters', charCount], ['No spaces', charNoSpace],
    ['Sentences', sentences], ['Paragraphs', paragraphs], ['Lines', lines],
    ['Reading time', minutes(readingMin)], ['Speaking time', minutes(speakingMin)],
    ['Unique words', freq.size + Math.max(0, 0)], ['Syllables', syl],
    ['Flesch ease', flesch.toFixed(1) + ' · ' + label], ['Grade level', grade.toFixed(1)],
    ['Gunning Fog', fog.toFixed(1)]
  ];
  statsEl.innerHTML = cells.map(([label, value]) => `<div class="extra-stat"><span>${xesc(label)}</span><strong>${xesc(value)}</strong></div>`).join('');
  if (keyEl) {
    keyEl.innerHTML = top.length
      ? '<div class="field-label" style="margin:10px 0 6px">Top keywords</div>' + top.map(([word, count]) => `<span class="extra-chip">${xesc(word)} <b>${count}</b></span>`).join('')
      : '<p class="field-help">Add more text to see keyword density.</p>';
  }
  return { text, wordCount, charCount, charNoSpace, sentences, paragraphs, lines, readingMin, speakingMin, syl, flesch, grade, fog, top };
}

/* ==========================================================================
   5. Subtitle converter / sync
   ========================================================================== */
function subConvBody() {
  return `<div class="stage-card">
    <div class="stage-head"><div class="stage-head-copy"><strong>Subtitle converter &amp; sync</strong><span>Convert SRT ↔ VTT ↔ ASS, shift timings, merge short cues or split long ones</span></div></div>
    <div class="stage-body">
      <input type="file" accept=".srt,.vtt,.ass,.ssa,text/plain" id="subconv-file" data-extra-file="subconv" multiple hidden />
      <label class="btn btn-secondary btn-sm" for="subconv-file">Load subtitle files</label>
      <textarea id="subconv-in" class="input" rows="7" style="width:100%;margin-top:8px;font-family:var(--font-mono)" placeholder="Paste SRT, VTT or ASS here…"></textarea>
      <div class="tp-fields" style="margin-top:10px">
        <div class="field"><div class="field-head"><span class="field-label">Input format</span></div>
          <select id="subconv-infmt" class="select"><option value="auto" selected>Auto-detect</option><option value="srt">SRT</option><option value="vtt">VTT</option><option value="ass">ASS</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Output format</span></div>
          <select id="subconv-outfmt" class="select"><option value="srt" selected>SRT</option><option value="vtt">VTT</option><option value="ass">ASS</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Time shift (seconds)</span></div><input id="subconv-offset" class="input" type="number" step="0.1" value="0" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Cleanup</span></div>
          <select id="subconv-clean" class="select"><option value="none" selected>None</option><option value="merge">Merge short cues</option><option value="split">Split long cues</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Max cue length (chars)</span></div><input id="subconv-max" class="input" type="number" min="20" max="400" value="84" /></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" data-action="subconv-run">Convert</button>
        <button class="btn btn-secondary btn-sm" data-action="subconv-copy">Copy result</button>
        <button class="btn btn-secondary btn-sm" data-action="subconv-download">Download</button>
      </div>
      <p id="subconv-stats" class="field-help" style="margin:6px 0"></p>
      <textarea id="subconv-out" class="input util-out" rows="10" readonly style="width:100%;font-family:var(--font-mono);white-space:pre"></textarea>
    </div>
  </div>`;
}

function subTimeToSeconds(stamp) {
  const m = String(stamp || '').trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return 0;
  const frac = Number('0.' + m[4]);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}
function subSecondsToSrt(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
function subSecondsToVtt(sec) {
  return subSecondsToSrt(sec).replace(',', '.');
}
function subSecondsToAss(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const cs = Math.round((s - Math.floor(s)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
function subCleanText(text) {
  return String(text || '').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/<[^>]+>/g, '').trim();
}
function subParseSrt(text) {
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues = [];
  blocks.forEach((block) => {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) return;
    let idx = 0;
    if (/^\d+$/.test(lines[0].trim())) idx = 1;
    const tm = String(lines[idx] || '').match(/(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})/);
    if (!tm) return;
    const body = lines.slice(idx + 1).join('\n').trim();
    if (!body) return;
    cues.push({ start: subTimeToSeconds(tm[1]), end: subTimeToSeconds(tm[2]), text: body });
  });
  return cues;
}
function subParseVtt(text) {
  const src = String(text || '').replace(/\r\n?/g, '\n').replace(/^WEBVTT[^\n]*\n?/i, '');
  const blocks = src.split(/\n{2,}/);
  const cues = [];
  blocks.forEach((block) => {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    if (!lines.length) return;
    let tmIndex = lines.findIndex((l) => /-->/.test(l));
    if (tmIndex < 0) return;
    const tm = lines[tmIndex].match(/(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[.,]\d{1,3})/);
    if (!tm) return;
    const body = subCleanText(lines.slice(tmIndex + 1).join('\n'));
    if (!body) return;
    cues.push({ start: subTimeToSeconds(tm[1]), end: subTimeToSeconds(tm[2]), text: body });
  });
  return cues;
}
function subSplitN(str, n) {
  const out = [];
  let rest = String(str || '');
  while (out.length < n - 1) {
    const i = rest.indexOf(',');
    if (i < 0) break;
    out.push(rest.slice(0, i));
    rest = rest.slice(i + 1);
  }
  out.push(rest);
  return out;
}
function subParseAss(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const cues = [];
  let inEvents = false, fields = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (/^\[Events\]$/i.test(line)) { inEvents = true; continue; }
    if (/^\[/.test(line)) { inEvents = false; continue; }
    if (!inEvents) continue;
    if (/^Format:/i.test(line)) { fields = line.slice(7).split(',').map((s) => s.trim().toLowerCase()); continue; }
    if (!/^Dialogue:/i.test(line) || !fields) continue;
    const parts = subSplitN(line.slice(9).trim(), fields.length);
    const get = (name) => { const i = fields.indexOf(name); return i >= 0 ? (parts[i] || '').trim() : ''; };
    const start = get('start'), end = get('end');
    let body = parts[fields.indexOf('text')] ?? '';
    body = subCleanText(body);
    if (!body) continue;
    cues.push({ start: subTimeToSeconds(start), end: subTimeToSeconds(end), text: body });
  }
  return cues;
}
function subParse(text, format) {
  const fmt = format === 'auto'
    ? (/^\s*\[Script Info\]/i.test(text) || /\[Events\]/i.test(text) ? 'ass' : /^\s*WEBVTT/i.test(text) ? 'vtt' : 'srt')
    : format;
  if (fmt === 'ass') return subParseAss(text);
  if (fmt === 'vtt') return subParseVtt(text);
  return subParseSrt(text);
}
function subApplyOffset(cues, offset) {
  const by = Number(offset) || 0;
  if (!by) return cues;
  return cues.map((c) => {
    const start = Math.max(0, c.start + by);
    const end = Math.max(start + 0.05, c.end + by);
    return { ...c, start, end };
  });
}
function subMergeCues(cues, maxChars) {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  const out = [];
  sorted.forEach((cue) => {
    const prev = out[out.length - 1];
    const gap = prev ? cue.start - prev.end : 99;
    const joined = prev ? (prev.text + ' ' + cue.text).replace(/\s+/g, ' ').trim() : '';
    if (prev && gap <= 0.45 && joined.length <= maxChars) {
      prev.text = joined;
      prev.end = Math.max(prev.end, cue.end);
    } else out.push({ ...cue });
  });
  return out;
}
function subSplitLongCues(cues, maxChars) {
  const out = [];
  cues.forEach((cue) => {
    const text = String(cue.text || '').trim();
    if (text.length <= maxChars) { out.push({ ...cue }); return; }
    const words = text.split(/\s+/);
    const chunks = [];
    let cur = '';
    words.forEach((w) => {
      if (cur && (cur + ' ' + w).length > maxChars) { chunks.push(cur); cur = w; }
      else cur = cur ? cur + ' ' + w : w;
    });
    if (cur) chunks.push(cur);
    const total = Math.max(0.05, cue.end - cue.start);
    const weights = chunks.map((c) => c.length);
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    let t = cue.start;
    chunks.forEach((chunk, i) => {
      const dur = total * weights[i] / sum;
      out.push({ start: t, end: t + dur, text: chunk });
      t += dur;
    });
  });
  return out;
}
function subSerialize(cues, format) {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  if (format === 'vtt') {
    return 'WEBVTT\n\n' + sorted.map((c, i) => `${i + 1}\n${subSecondsToVtt(c.start)} --> ${subSecondsToVtt(c.end)}\n${c.text}`).join('\n\n') + '\n';
  }
  if (format === 'ass') {
    return `[Script Info]\nScriptType: v4.00+\nPlayResX: 384\nPlayResY: 288\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` + sorted.map((c) => `Dialogue: 0,${subSecondsToAss(c.start)},${subSecondsToAss(c.end)},Default,,0,0,0,,${String(c.text).replace(/\n/g, '\\N')}`).join('\n') + '\n';
  }
  return sorted.map((c, i) => `${i + 1}\n${subSecondsToSrt(c.start)} --> ${subSecondsToSrt(c.end)}\n${c.text}`).join('\n\n') + '\n';
}
function subConvRun() {
  const input = $x('#subconv-in');
  const out = $x('#subconv-out');
  const stats = $x('#subconv-stats');
  if (!input || !out) return;
  if (!input.value.trim()) { out.value = ''; if (stats) stats.textContent = 'Paste or load subtitles first.'; return; }
  const format = $x('#subconv-infmt')?.value || 'auto';
  let cues = subParse(input.value, format);
  if (!cues.length) { out.value = ''; if (stats) stats.textContent = 'No cues found. Check the input format.'; xtoast('No cues', 'Could not parse subtitles.', 'error'); return; }
  cues = subApplyOffset(cues, Number($x('#subconv-offset')?.value || 0));
  const cleanup = $x('#subconv-clean')?.value || 'none';
  const maxChars = Math.max(20, Math.min(400, Number($x('#subconv-max')?.value || 84)));
  if (cleanup === 'merge') cues = subMergeCues(cues, maxChars);
  else if (cleanup === 'split') cues = subSplitLongCues(cues, maxChars);
  const target = $x('#subconv-outfmt')?.value || 'srt';
  out.value = subSerialize(cues, target);
  if (stats) stats.textContent = `${cues.length} cue(s) · ${target.toUpperCase()} · ${cues[0] ? subSecondsToSrt(cues[0].start) : '0'}`;
  xtoast('Subtitles ready', `${cues.length} cue(s) as ${target.toUpperCase()}.`, 'success');
}

/* ==========================================================================
   6. Image compare
   ========================================================================== */
const IMG_CMP = { a: null, b: null, split: 50, threshold: 32 };

function imgCompareBody() {
  return `<div class="stage-card">
    <div class="stage-head"><div class="stage-head-copy"><strong>Image compare</strong><span>Before/after slider, side-by-side view and pixel-diff heatmap</span></div></div>
    <div class="stage-body">
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px">
        <div class="field"><div class="field-head"><span class="field-label">Image A</span></div>
          <input type="file" accept="image/*" id="imgcmp-a-file" data-extra-file="imgcmp-a" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Image B</span></div>
          <input type="file" accept="image/*" id="imgcmp-b-file" data-extra-file="imgcmp-b" class="input" /></div>
      </div>
      <div class="tp-fields" style="margin-top:10px">
        <div class="field"><div class="field-head"><span class="field-label">Mode</span></div>
          <select id="imgcmp-mode" class="select"><option value="slider" selected>Slider</option><option value="side">Side by side</option><option value="diff">Pixel diff</option></select></div>
        <div class="field"><div class="field-head"><span class="field-label">Diff threshold</span></div><input id="imgcmp-threshold" class="input" type="number" min="0" max="255" value="32" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Slider position</span></div><input id="imgcmp-split" type="range" min="0" max="100" value="50" style="width:100%" /></div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="btn btn-primary btn-sm" data-action="imgcmp-run">Compare</button>
        <button class="btn btn-secondary btn-sm" data-action="imgcmp-download">Download PNG</button>
      </div>
      <p id="imgcmp-stats" class="field-help" style="margin:6px 0"></p>
      <div id="imgcmp-out" class="util-out" style="overflow:auto"></div>
    </div>
  </div>`;
}

function imgCmpLoad(file, key) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const old = IMG_CMP[key];
      if (old?.url) URL.revokeObjectURL(old.url);
      IMG_CMP[key] = { img, url, name: file.name, w: img.naturalWidth, h: img.naturalHeight };
      resolve();
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read ' + file.name)); };
    img.src = url;
  });
}

function imgCmpRender() {
  const out = $x('#imgcmp-out');
  const stats = $x('#imgcmp-stats');
  if (!out) return;
  if (!IMG_CMP.a || !IMG_CMP.b) { out.innerHTML = '<p class="muted">Load both images first.</p>'; return; }
  const mode = $x('#imgcmp-mode')?.value || 'slider';
  IMG_CMP.split = Number($x('#imgcmp-split')?.value || 50);
  IMG_CMP.threshold = Number($x('#imgcmp-threshold')?.value || 32);
  const maxW = 980;
  const a = IMG_CMP.a, b = IMG_CMP.b;
  let targetW = mode === 'side' ? Math.min(470, Math.floor(maxW / 2)) : Math.min(900, Math.max(a.w, b.w));
  const scaleA = targetW / a.w;
  const scaleB = (mode === 'side' ? targetW : targetW) / b.w;
  const hA = Math.round(a.h * scaleA), hB = Math.round(b.h * scaleB);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let info = '';
  if (mode === 'side') {
    const gap = 10;
    canvas.width = targetW * 2 + gap;
    canvas.height = Math.max(hA, hB) + 34;
    ctx.fillStyle = '#111317'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(a.img, 0, 28, targetW, hA);
    ctx.drawImage(b.img, targetW + gap, 28, targetW, hB);
    ctx.fillStyle = '#e5e7eb'; ctx.font = '13px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('A · ' + a.name, 6, 18);
    ctx.fillText('B · ' + b.name, targetW + gap + 6, 18);
    info = `A ${a.w}×${a.h} · B ${b.w}×${b.h}`;
  } else if (mode === 'diff') {
    canvas.width = targetW;
    canvas.height = Math.max(hA, hB);
    const tmpA = document.createElement('canvas'); tmpA.width = targetW; tmpA.height = canvas.height;
    const tmpB = document.createElement('canvas'); tmpB.width = targetW; tmpB.height = canvas.height;
    const ca = tmpA.getContext('2d'), cb = tmpB.getContext('2d');
    ca.fillStyle = '#000'; ca.fillRect(0, 0, targetW, canvas.height);
    cb.fillStyle = '#000'; cb.fillRect(0, 0, targetW, canvas.height);
    ca.drawImage(a.img, 0, 0, targetW, hA);
    cb.drawImage(b.img, 0, 0, targetW, hB);
    const da = ca.getImageData(0, 0, targetW, canvas.height).data;
    const db = cb.getImageData(0, 0, targetW, canvas.height).data;
    const outData = ctx.createImageData(targetW, canvas.height);
    const threshold = IMG_CMP.threshold;
    let changed = 0, total = targetW * canvas.height, sum = 0;
    for (let i = 0; i < da.length; i += 4) {
      const dr = Math.abs(da[i] - db[i]), dg = Math.abs(da[i + 1] - db[i + 1]), dbv = Math.abs(da[i + 2] - db[i + 2]);
      const d = Math.max(dr, dg, dbv);
      sum += d;
      const g = Math.round((da[i] * 0.299 + da[i + 1] * 0.587 + da[i + 2] * 0.114) * 0.25);
      if (d > threshold) {
        changed++;
        outData.data[i] = 255; outData.data[i + 1] = Math.max(40, 200 - d); outData.data[i + 2] = 40; outData.data[i + 3] = 255;
      } else {
        outData.data[i] = g; outData.data[i + 1] = g; outData.data[i + 2] = g; outData.data[i + 3] = 255;
      }
    }
    ctx.putImageData(outData, 0, 0);
    const pct = (changed / total) * 100;
    const mean = sum / total;
    info = `Changed ${pct.toFixed(2)}% of pixels · mean difference ${mean.toFixed(1)} · threshold ${threshold}`;
  } else {
    canvas.width = targetW;
    canvas.height = Math.max(hA, hB) + 28;
    ctx.fillStyle = '#111317'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(a.img, 0, 28, targetW, hA);
    const splitX = Math.round(targetW * IMG_CMP.split / 100);
    ctx.save();
    ctx.beginPath(); ctx.rect(splitX, 28, targetW - splitX, canvas.height - 28); ctx.clip();
    ctx.drawImage(b.img, 0, 28, targetW, hB);
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.fillRect(splitX - 1, 28, 2, canvas.height - 28);
    ctx.fillStyle = '#e5e7eb'; ctx.font = '13px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('A · ' + a.name, 6, 18);
    ctx.textAlign = 'right'; ctx.fillText('B · ' + b.name, targetW - 6, 18);
    info = `A ${a.w}×${a.h} · B ${b.w}×${b.h} · split ${IMG_CMP.split}%`;
  }
  canvas.style.cssText = 'max-width:100%;height:auto;border-radius:8px;border:1px solid var(--border)';
  out.innerHTML = '';
  out.appendChild(canvas);
  IMG_CMP.canvas = canvas;
  if (stats) stats.textContent = info;
  return info;
}

/* ==========================================================================
   7. Media tag editor
   ========================================================================== */
const TAG_EDITOR = { file: null, cover: null, coverUrl: null, coverData: null };

function tagEditorBody() {
  return `<div class="stage-card">
    <div class="stage-head"><div class="stage-head-copy"><strong>Media tag editor</strong><span>Read and write title, artist, album, year, genre, comment and cover art for MP3/MP4/M4A</span></div></div>
    <div class="stage-body">
      <input type="file" accept="audio/mpeg,audio/mp4,video/mp4,audio/x-m4a,.mp3,.m4a,.mp4,.mov" id="tag-media-file" data-extra-file="tag-media" hidden />
      <label class="btn btn-secondary btn-sm" for="tag-media-file">Choose audio / video</label>
      <span id="tag-media-name" class="field-help" style="margin-left:8px"></span>
      <div class="tp-fields" style="margin-top:10px">
        <div class="field"><div class="field-head"><span class="field-label">Title</span></div><input id="tag-title" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Artist</span></div><input id="tag-artist" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Album</span></div><input id="tag-album" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Album artist</span></div><input id="tag-albumartist" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Genre</span></div><input id="tag-genre" class="input" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Year</span></div><input id="tag-year" class="input" inputmode="numeric" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Track</span></div><input id="tag-track" class="input" inputmode="numeric" /></div>
        <div class="field"><div class="field-head"><span class="field-label">Comment</span></div><input id="tag-comment" class="input" /></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px">
        <input type="file" accept="image/*" id="tag-cover-file" data-extra-file="tag-cover" hidden />
        <label class="btn btn-secondary btn-sm" for="tag-cover-file">Choose cover art</label>
        <span id="tag-cover-name" class="field-help"></span>
        <img id="tag-cover-preview" alt="" style="display:none;width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid var(--border)" />
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button class="btn btn-primary btn-sm" data-action="tag-write">Write tags &amp; download</button>
        <button class="btn btn-ghost btn-sm" data-action="tag-clear">Clear</button>
      </div>
      <p id="tag-status" class="field-help" style="margin:8px 0 0"></p>
      <div id="tag-out" class="util-out"></div>
    </div>
  </div>`;
}

function tagDecodeText(bytes) {
  if (!bytes || !bytes.length) return '';
  const enc = bytes[0];
  const payload = bytes.slice(1);
  let text = '';
  if (enc === 0 || enc === 3) {
    text = new TextDecoder(enc === 3 ? 'utf-8' : 'windows-1252').decode(payload);
  } else if (enc === 1 || enc === 2) {
    const little = enc === 1 && payload[0] === 0xff && payload[1] === 0xfe;
    const be = enc === 2 || (enc === 1 && payload[0] === 0xfe && payload[1] === 0xff);
    const data = (enc === 1 && (little || be)) ? payload.slice(2) : payload;
    text = new TextDecoder(be ? 'utf-16be' : 'utf-16le').decode(data);
  } else text = new TextDecoder('utf-8').decode(payload);
  return text.replace(/\0+$/g, '').trim();
}

function readId3Tags(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 10 || String.fromCharCode(bytes[0], bytes[1], bytes[2]) !== 'ID3') return null;
  const ver = bytes[3];
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const end = Math.min(bytes.length, 10 + size);
  let pos = 10;
  const tags = {}, cover = [];
  const map = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TPE2: 'albumartist', TCON: 'genre', TDRC: 'year', TYER: 'year', TRCK: 'track', COMM: 'comment' };
  while (pos + 10 <= end) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    let fsize = 0;
    if (ver === 4) fsize = ((bytes[pos + 4] & 0x7f) << 21) | ((bytes[pos + 5] & 0x7f) << 14) | ((bytes[pos + 6] & 0x7f) << 7) | (bytes[pos + 7] & 0x7f);
    else fsize = (bytes[pos + 4] << 24) | (bytes[pos + 5] << 16) | (bytes[pos + 6] << 8) | bytes[pos + 7];
    const dataStart = pos + 10;
    const dataEnd = Math.min(end, dataStart + fsize);
    if (fsize <= 0) break;
    if (id === 'APIC') {
      let p = dataStart;
      const enc = bytes[p++];
      let mime = '';
      while (p < dataEnd && bytes[p] !== 0) mime += String.fromCharCode(bytes[p++]);
      p++;
      const picType = bytes[p++];
      if (enc === 1 || enc === 2) { while (p + 1 < dataEnd && !(bytes[p] === 0 && bytes[p + 1] === 0)) p += 2; p += 2; }
      else { while (p < dataEnd && bytes[p] !== 0) p++; p++; }
      if (p < dataEnd) cover.push({ mime: mime || 'image/jpeg', type: picType, data: bytes.slice(p, dataEnd) });
    } else if (map[id]) {
      const val = tagDecodeText(bytes.slice(dataStart, dataEnd));
      if (id === 'COMM') {
        const parts = val.split('\0');
        tags.comment = (parts[parts.length - 1] || val).trim();
      } else if (val) tags[map[id]] = val;
    }
    pos = dataEnd;
  }
  return { tags, cover: cover[0] || null };
}

function readMp4Tags(buffer) {
  const bytes = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const str4 = (p) => String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
  function atoms(start, end) {
    const list = [];
    let p = start;
    while (p + 8 <= end) {
      let size = dv.getUint32(p);
      const type = str4(p + 4);
      let head = 8;
      if (size === 1 && p + 16 <= end) { size = Number(dv.getBigUint64(p + 8)); head = 16; }
      if (!size || size < head || p + size > end) break;
      list.push({ type, start: p, body: p + head, end: p + size });
      p += size;
    }
    return list;
  }
  const top = atoms(0, bytes.length);
  const moov = top.find((a) => a.type === 'moov');
  if (!moov) return null;
  const udta = atoms(moov.body, moov.end).find((a) => a.type === 'udta');
  if (!udta) return null;
  const meta = atoms(udta.body, udta.end).find((a) => a.type === 'meta');
  if (!meta) return null;
  const ilst = atoms(meta.body + 4, meta.end).find((a) => a.type === 'ilst');
  if (!ilst) return null;
  const tags = {};
  const map = { '\u00A9nam': 'title', '\u00A9ART': 'artist', '\u00A9alb': 'album', 'aART': 'albumartist', '\u00A9gen': 'genre', '\u00A9day': 'year', 'trkn': 'track', '\u00A9cmt': 'comment' };
  let cover = null;
  atoms(ilst.body, ilst.end).forEach((item) => {
    const data = atoms(item.body, item.end).find((a) => a.type === 'data');
    if (!data) return;
    const type = dv.getUint32(data.body);
    const payload = bytes.slice(data.body + 8, data.end);
    if (item.type === 'covr') {
      cover = { mime: type === 14 ? 'image/png' : 'image/jpeg', data: payload };
      return;
    }
    const key = map[item.type];
    if (!key) return;
    if (key === 'track') {
      if (payload.length >= 4) tags.track = String((payload[2] << 8) | payload[3]);
      return;
    }
    if (type === 1) tags[key] = new TextDecoder('utf-8').decode(payload).replace(/\0+$/g, '').trim();
  });
  return { tags, cover };
}

async function tagLoadMedia(file) {
  TAG_EDITOR.file = file;
  const name = $x('#tag-media-name');
  if (name) name.textContent = `${file.name} · ${xfmt(file.size)}`;
  const status = $x('#tag-status');
  if (status) status.textContent = 'Reading existing tags…';
  try {
    const buffer = await xReadArrayBuffer(file);
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    let result = null;
    if (ext === 'mp3') result = readId3Tags(buffer);
    else if (['mp4', 'm4a', 'mov'].includes(ext)) result = readMp4Tags(buffer);
    if (result) {
      Object.entries(result.tags || {}).forEach(([key, value]) => {
        const field = $x('#tag-' + key);
        if (field && !field.value) field.value = value;
      });
      if (result.cover) {
        const url = URL.createObjectURL(new Blob([result.cover.data], { type: result.cover.mime }));
        TAG_EDITOR.coverUrl = url;
        TAG_EDITOR.coverData = result.cover.data;
        const preview = $x('#tag-cover-preview');
        if (preview) { preview.src = url; preview.style.display = 'block'; }
        const coverName = $x('#tag-cover-name');
        if (coverName) coverName.textContent = 'Existing cover art';
      }
      if (status) status.textContent = 'Existing tags loaded. Edit and write a copy.';
    } else if (status) status.textContent = 'No readable tags found — set new values below.';
  } catch (e) {
    if (status) status.textContent = 'Could not read tags: ' + (e?.message || e);
  }
}

async function tagAddCover(file) {
  TAG_EDITOR.cover = file;
  TAG_EDITOR.coverData = new Uint8Array(await xReadArrayBuffer(file));
  if (TAG_EDITOR.coverUrl) URL.revokeObjectURL(TAG_EDITOR.coverUrl);
  TAG_EDITOR.coverUrl = URL.createObjectURL(file);
  const preview = $x('#tag-cover-preview');
  if (preview) { preview.src = TAG_EDITOR.coverUrl; preview.style.display = 'block'; }
  const name = $x('#tag-cover-name');
  if (name) name.textContent = file.name;
}

async function tagWrite() {
  const file = TAG_EDITOR.file;
  const status = $x('#tag-status');
  const out = $x('#tag-out');
  if (!file) { xtoast('No media', 'Choose an MP3 or MP4 first.', 'error'); return; }
  if (!window.NU_ENGINE) { xtoast('Engine unavailable', 'The local FFmpeg engine is not ready.', 'error'); return; }
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase();
  const isMp3 = ext === 'mp3';
  const metaFields = [
    ['title', 'title'], ['artist', 'artist'], ['album', 'album'], ['albumArtist', 'album_artist'],
    ['genre', 'genre'], ['year', 'date'], ['track', 'track'], ['comment', 'comment']
  ];
  const metadata = [];
  metaFields.forEach(([id, key]) => {
    const v = $x('#tag-' + id)?.value?.trim();
    if (v) metadata.push('-metadata', `${key}=${v}`);
  });
  const cover = TAG_EDITOR.coverData;
  const args = ['-hide_banner', '-y', '-i', '{in}'];
  const extraFiles = [];
  if (cover && cover.length) {
    extraFiles.push({ name: 'cover.jpg', blob: new Blob([cover], { type: TAG_EDITOR.cover?.type || 'image/jpeg' }) });
    args.push('-i', 'cover.jpg');
    if (isMp3) {
      args.push('-map', '0:a', '-map', '1:v', '-c', 'copy', '-id3v2_version', '3');
      args.push(...metadata);
      args.push('-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)');
    } else {
      args.push('-map', '0:a?', '-map', '0:v?', '-map', '1:v', '-c', 'copy', '-disposition:v', 'attached_pic');
      args.push(...metadata);
    }
  } else {
    args.push('-map', '0', '-c', 'copy', ...metadata);
  }
  args.push('{out}');
  const mime = file.type || (isMp3 ? 'audio/mpeg' : 'video/mp4');
  if (status) status.textContent = 'Writing tags with the local engine…';
  if (out) out.innerHTML = '';
  try {
    const result = await window.NU_ENGINE.run({
      blob: file, inputName: ext, outputName: ext, args, mime, extraFiles,
      onProgress: (p) => { if (status) status.textContent = `Writing tags… ${Math.round(p * 100)}%`; }
    });
    const name = file.name.replace(/(\.[^.]+)$/, '-tagged$1');
    xDownload(result.blob, name);
    if (out) out.innerHTML = `<a class="btn btn-secondary btn-sm" href="${URL.createObjectURL(result.blob)}" download="${xesc(name)}">Download ${xesc(name)}</a> <span class="muted" style="font-size:12px">${xfmt(result.size)}</span>`;
    if (status) status.textContent = 'Done — tagged copy downloaded.';
    xtoast('Tags written', name, 'success');
  } catch (e) {
    if (status) status.textContent = '';
    xtoast('Tag write failed', e?.message || 'The engine could not write tags.', 'error');
  }
}

