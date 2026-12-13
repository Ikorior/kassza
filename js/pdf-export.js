import * as db from './db.js';
import { pad } from './format.js';
import { STATUS, isRem } from './views/calendar.js';

// PDF-export (Beállítások → Exportálás PDF-be): naptár, kiadások, bevételek a megadott időszakra.
// A PDF teljesen a telefonon készül (jsPDF + AutoTable, a vendor/ mappából, csak első
// használatkor töltődik be). A betűtípus a magyar ékezetekre szűkített Roboto.

/* ---------- Könyvtárak betöltése ---------- */

let libs;
const loadScript = src => new Promise((resolve, reject) => {
  const s = Object.assign(document.createElement('script'), { src, onload: resolve, onerror: () => reject(new Error(src)) });
  document.head.append(s);
});
const toB64 = buf => {
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
export function loadLibs() {
  libs ??= (async () => {
    if (!window.jspdf) await loadScript('vendor/jspdf.umd.min.js');
    await loadScript('vendor/jspdf.plugin.autotable.min.js');
    const [reg, bold] = await Promise.all(['Regular', 'Bold'].map(w =>
      fetch(`vendor/Roboto-${w}.ttf`).then(r => { if (!r.ok) throw new Error('font'); return r.arrayBuffer(); })));
    return { jsPDF: window.jspdf.jsPDF, reg: toB64(reg), bold: toB64(bold) };
  })().catch(err => { libs = null; throw err; });
  return libs;
}

/* ---------- Segédek ---------- */

const C = {
  ink: '#10231f', muted: '#5b6f6a', line: '#e3ece9', alt: '#f7fbfa', dark: '#0b2e27', head: '#0d3a31',
  mint: '#1fc79e', mintLight: '#31e6bd', dayBg: '#e2f4ee', frame: '#8fa39d', stripe: '#a8e3d2', pos: '#0f8a68', neg: '#c2343f', warn: '#a87a00', foot: '#e9f7f2',
};
const PILL = { sure: ['#d4f6ea', '#0b6e53'], maybe: ['#fff1c7', '#8a6400'], bad: ['#ffd9dc', '#a4232e'] };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const PT = 0.3528; // pt → mm

// Ezres tagolás négyjegyű számoknál is (8 500 Ft), szóközzel.
const ft = n => {
  const v = Math.round(n || 0);
  return (v < 0 ? '−' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' Ft';
};
const dot = d => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}.`;
const dayOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const wday = d => d.toLocaleDateString('hu-HU', { weekday: 'long' });
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const durLabel = m => (m < 60 ? `${m} perc` : `${Math.floor(m / 60)} óra${m % 60 ? ` ${m % 60} perc` : ''}`);
const endTime = (time, dur) => {
  const [h, m] = time.split(':').map(Number);
  const t = h * 60 + m + (dur || 0);
  return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`;
};
const confirmText = v => {
  const d = new Date(v);
  return `${d.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' })} ${hm(d)}`;
};

const W = 210, H = 297, M = 12, TOP = 14, BOTTOM = 18;
const CW = W - 2 * M;

/* ---------- Rajzoló ---------- */

class Report {
  constructor(lib, title, sub, from, to) {
    const doc = new lib.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    doc.addFileToVFS('Roboto-Regular.ttf', lib.reg);
    doc.addFileToVFS('Roboto-Bold.ttf', lib.bold);
    doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
    doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
    doc.setFont('Roboto', 'normal');
    doc.setLineHeightFactor(1.2);
    doc.setProperties({ title: `Kassza – ${title}`, creator: 'Kassza' });
    Object.assign(this, { doc, title, y: TOP });
    this.header(title, sub, from, to);
  }

  font(size, bold = false, color = C.ink) {
    this.doc.setFont('Roboto', bold ? 'bold' : 'normal');
    this.doc.setFontSize(size);
    this.doc.setTextColor(color);
  }
  text(t, x, y, opt = {}) { this.doc.text(t, x, y, { baseline: 'top', ...opt }); }
  need(h) { if (this.y + h > H - BOTTOM) { this.doc.addPage(); this.y = TOP; } }

  header(title, sub, from, to) {
    const { doc } = this;
    // Egyszínű sötét sáv: balra logó + cím, jobbra (elválasztó vonal után) időszak és készítés ideje.
    const y = this.y, h = 24, pad = 5;
    doc.setFillColor(C.dark);
    doc.roundedRect(M, y, CW, h, 3, 3, 'F');
    const now = new Date();
    const rows = [['Időszak', `${dot(from)} – ${dot(to)}`], ['Készült', `${dot(now)} ${hm(now)}`]];
    this.font(8, true);
    const rw = Math.max(...rows.map(([, v]) => doc.getTextWidth(v)));
    const rx = M + CW - pad;            // jobb oldali blokk jobb széle
    const divX = rx - rw - pad;         // elválasztó vonal
    doc.setDrawColor('#1f5a4c');
    doc.setLineWidth(0.3);
    doc.line(divX, y + 5, divX, y + h - 5);
    rows.forEach(([k, v], i) => {
      const ty = y + 5.2 + i * 7.6;
      this.font(6.5, true, C.mintLight);
      this.text(k.toLocaleUpperCase('hu'), divX + pad, ty);
      this.font(8, true, '#f3fffb');
      this.text(v, divX + pad, ty + 2.9);
    });
    // Logó
    const ls = 10, lx = M + pad, ly = y + (h - ls) / 2;
    doc.setFillColor(C.mint);
    doc.roundedRect(lx, ly, ls, ls, 2.4, 2.4, 'F');
    this.font(13, true, '#062a22');
    this.text('K', lx + ls / 2, y + h / 2, { align: 'center', baseline: 'middle' });
    // Cím + alcím, a rendelkezésre álló szélességhez igazítva
    const tx = lx + ls + 4.5, maxW = divX - tx - 4;
    let size = 14;
    this.font(size, true);
    while (size > 10 && doc.getTextWidth(title) > maxW) this.font(size -= 0.5, true);
    this.font(size, true, '#f3fffb');
    this.text(doc.splitTextToSize(title, maxW)[0], tx, y + 6.8);
    this.font(8, false, '#9fd9c9');
    this.text(doc.splitTextToSize(sub, maxW)[0], tx, y + 6.8 + size * PT * 1.25 + 1.2);
    this.y = y + h + 4;
  }

  stats(items) {
    const { doc } = this;
    const gap = 2.5, w = (CW - gap * (items.length - 1)) / items.length;
    this.font(6.5, true);
    const labels = items.map(([l]) => doc.splitTextToSize(l.toLocaleUpperCase('hu'), w - 5));
    const lines = Math.max(...labels.map(l => l.length));
    const h = 5 + lines * 2.9 + 6.5;
    this.need(h);
    items.forEach(([, v, color], i) => {
      const x = M + i * (w + gap);
      doc.setFillColor('#f5faf8');
      doc.setDrawColor('#dbe7e3');
      doc.setLineWidth(0.25);
      doc.roundedRect(x, this.y, w, h, 2.2, 2.2, 'FD');
      this.font(6.5, true, C.muted);
      this.text(labels[i], x + 2.8, this.y + 2.6, { lineHeightFactor: 1.25 });
      this.font(11, true, color || C.ink);
      this.text(String(v), x + 2.8, this.y + h - 6.8);
    });
    this.y += h + 2;
  }

  heading(t) {
    this.need(14);
    this.y += 4;
    this.doc.setFillColor(C.mint);
    this.doc.rect(M, this.y, 0.9, 5, 'F');
    this.font(10.5, true, C.head);
    this.text(t, M + 2.8, this.y + 0.6);
    this.y += 7.5;
  }

  note(t) {
    this.need(8);
    this.font(9, false, C.muted);
    this.text(t, M, this.y);
    this.y += 7;
  }

  bars(items, total, color) {
    const { doc } = this;
    for (const [name, v] of items) {
      this.need(5.5);
      const pct = total ? v / total : 0;
      this.font(8.5, true);
      this.text(doc.splitTextToSize(name, CW * 0.3 - 2)[0], M, this.y);
      const bx = M + CW * 0.3, bw = CW * 0.42;
      doc.setFillColor('#e8efed');
      doc.roundedRect(bx, this.y + 0.6, bw, 2.8, 1.4, 1.4, 'F');
      if (pct > 0) {
        doc.setFillColor(color);
        doc.roundedRect(bx, this.y + 0.6, Math.max(2.8, bw * pct), 2.8, 1.4, 1.4, 'F');
      }
      this.text(ft(v), M + CW - 12, this.y, { align: 'right' });
      this.font(8.5, true, C.muted);
      this.text(`${Math.round(pct * 100)}%`, M + CW, this.y, { align: 'right' });
      this.y += 5.2;
    }
    this.y += 1;
  }

  // Táblázat. Egy cella lehet sima szöveg, vagy „gazdag” cella: { lines: [[szöveg, méret, félkövér, szín, áthúzott]], pill: [szöveg, állapot] }.
  // Csoportosításhoz (groups: true) a sor lehet napfejléc ({ day: [bal, jobb] }) vagy térköz ({ spacer: true });
  // ilyenkor minden sor bal szélén színes csík jelzi, melyik naphoz tartozik.
  // Előre megbecsüli a sorok magasságát (ahogy az AutoTable számolja: a cella teljes szövege 9-es félkövérrel),
  // hogy egy nap találkozói lehetőleg ne törjenek két oldalra.
  estimate(rows, widths) {
    const fixed = widths.filter(w => w !== 'auto').reduce((a, b) => a + b, 0);
    const ws = widths.map(w => (w === 'auto' ? CW - fixed : w));
    const lh = size => size * PT * this.doc.getLineHeightFactor();
    let h = 0;
    for (const r of rows) {
      if (r.day) { h += 4.4 + lh(9.5); continue; }
      this.font(9, true);
      h += Math.max(...r.map((c, i) => {
        const text = typeof c === 'object' ? [...(c.pill ? [c.pill[0]] : []), ...c.lines.map(l => l[0])].join('\n') : String(c ?? '');
        return 4 + this.doc.splitTextToSize(text, ws[i] - (i === 0 ? 6 : 4)).length * lh(9);
      }));
    }
    return h;
  }

  table({ head, body, foot, widths, align = {}, tableWidth, groups = false, showHead = 'everyPage' }) {
    const self = this;
    const n = head.length;
    const row = r => {
      if (r.day) return Object.assign([{ content: r.day[0], colSpan: n, rich: r, styles: { fillColor: rgb(C.dayBg), lineWidth: 0, cellPadding: { top: 2.2, bottom: 2.2, left: 4, right: 2 } } }], { kind: 'day' });
      if (r.spacer) return Object.assign([{ content: '', colSpan: n, styles: { minCellHeight: 3, cellPadding: 0, fontSize: 1, fillColor: false, lineWidth: 0 } }], { kind: 'spacer' });
      return Object.assign(r.map(cell), { kind: 'row' });
    };
    const cell = c => {
      if (c && typeof c === 'object') {
        const parts = [...(c.pill ? [c.pill[0]] : []), ...c.lines.map(l => l[0])];
        return { content: parts.join('\n'), rich: c };
      }
      return c ?? '';
    };
    // Csoportosításnál a nap köré vékony szürke keret is kerül (nyomtatásban a színek elhalványulnak).
    const box = {};
    this.doc.autoTable({
      startY: this.y,
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      tableWidth: tableWidth ?? 'auto',
      theme: 'plain',
      head: [head],
      body: body.map(row),
      // Összesítő sor: a felirat az utolsó oszlopig ér, az összeg jobbra igazítva.
      foot: foot ? [[{ content: foot[0], colSpan: head.length - 1 }, { content: foot[1], styles: { halign: 'right' } }]] : undefined,
      showFoot: 'lastPage',
      showHead,
      rowPageBreak: 'avoid',
      styles: {
        font: 'Roboto', fontSize: 8.5, textColor: rgb(C.ink), cellPadding: { top: 2, bottom: 2, left: 2, right: 2 },
        lineColor: rgb(C.line), lineWidth: { bottom: 0.2 }, valign: 'top', overflow: 'linebreak',
      },
      headStyles: { fillColor: rgb(C.head), textColor: rgb('#e9fff8'), fontStyle: 'bold', fontSize: 7, lineWidth: 0 },
      footStyles: { fillColor: rgb(C.foot), fontStyle: 'bold', fontSize: 9.5, lineWidth: 0 },
      alternateRowStyles: groups ? {} : { fillColor: rgb(C.alt) },
      columnStyles: Object.fromEntries(head.map((_, i) => [i, {
        ...(widths?.[i] ? { cellWidth: widths[i] } : {}),
        ...(align[i] ? { halign: align[i] } : {}),
        ...(groups && i === 0 ? { cellPadding: { top: 2, bottom: 2, left: 4, right: 2 } } : {}),
      }])),
      didParseCell(d) {
        if (d.section === 'head') {
          d.cell.text = d.cell.text.map(t => t.toLocaleUpperCase('hu'));
          if (align[d.column.index]) d.cell.styles.halign = align[d.column.index];
        }
        if (d.cell.raw?.rich) { d.cell.styles.fontStyle = 'bold'; d.cell.styles.fontSize = d.cell.raw.rich.day ? 9.5 : 9; }
      },
      willDrawCell(d) {
        if (d.cell.raw?.rich) d.cell.text = [];
      },
      didDrawCell(d) {
        const { doc } = self;
        const kind = d.row.raw?.kind;
        if (groups && d.section === 'body') {
          const pg = doc.getCurrentPageInfo().pageNumber;
          const b = box[pg] ??= { y0: d.cell.y, y1: 0 };
          b.y0 = Math.min(b.y0, d.cell.y);
          b.y1 = Math.max(b.y1, d.cell.y + d.cell.height);
        }
        if (groups && d.section === 'body' && d.column.index === 0 && (kind === 'row' || kind === 'day')) {
          doc.setFillColor(kind === 'day' ? C.mint : C.stripe);
          doc.rect(d.cell.x, d.cell.y, 1.3, d.cell.height, 'F');
        }
        const r = d.cell.raw?.rich;
        if (!r || d.section !== 'body') return;
        if (r.day) {
          doc.setDrawColor(C.frame);
          doc.setLineWidth(0.25);
          doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
          const y = d.cell.y + d.cell.padding('top');
          self.font(9.5, true, C.head);
          self.text(r.day[0], d.cell.x + d.cell.padding('left'), y);
          self.font(8.5, true, C.muted);
          self.text(r.day[1], d.cell.x + d.cell.width - d.cell.padding('right'), y + 0.4, { align: 'right' });
          return;
        }
        const p = d.cell.padding.bind(d.cell);
        const right = d.cell.styles.halign === 'right';
        const w = d.cell.width - p('left') - p('right');
        const x = right ? d.cell.x + d.cell.width - p('right') : d.cell.x + p('left');
        let y = d.cell.y + p('top');
        if (r.pill) {
          const [t, st] = r.pill;
          const [bg, fg] = PILL[st] ?? PILL.sure;
          self.font(7, true, fg);
          const tw = doc.getTextWidth(t);
          doc.setFillColor(bg);
          doc.roundedRect(right ? x - tw - 4 : x, y, tw + 4, 4.2, 2.1, 2.1, 'F');
          self.text(t, (right ? x - tw - 4 : x) + 2, y + 0.75);
          y += 5.4;
        }
        for (const [t, size = 8.5, bold = false, color = C.ink, strike = false] of r.lines) {
          if (!t) continue;
          self.font(size, bold, color);
          for (const piece of doc.splitTextToSize(String(t), w)) {
            self.text(piece, x, y, right ? { align: 'right' } : {});
            if (strike) {
              const tw = doc.getTextWidth(piece);
              doc.setDrawColor(C.neg);
              doc.setLineWidth(0.25);
              const ly = y + size * PT * 0.55;
              doc.line(right ? x - tw : x, ly, right ? x : x + tw, ly);
            }
            y += size * PT * 1.22;
          }
          y += 0.3;
        }
      },
    });
    if (groups) {
      const { doc } = this;
      const cur = doc.getCurrentPageInfo().pageNumber;
      for (const [pg, { y0, y1 }] of Object.entries(box)) {
        doc.setPage(Number(pg));
        doc.setDrawColor(C.frame);
        doc.setLineWidth(0.3);
        doc.roundedRect(M, y0, CW, y1 - y0, 1.2, 1.2, 'S');
      }
      doc.setPage(cur);
    }
    this.y = this.doc.lastAutoTable.finalY + 2;
  }

  finish() {
    const { doc } = this;
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      this.font(7.5, true, '#7b8a86');
      doc.text(`Kassza · ${this.title}`, M, H - 9);
      doc.text(`Oldal ${i} / ${n}`, W - M, H - 9, { align: 'right' });
    }
    return { blob: doc.output('blob'), pages: n };
  }
}

/* ---------- Jelentések ---------- */

const sum = (list, f = x => x.amount) => list.reduce((s, x) => s + (f(x) || 0), 0);
const groupSum = (list, key) => {
  const m = new Map();
  for (const x of list) m.set(key(x), (m.get(key(x)) || 0) + (x.amount || 0));
  return [...m].sort((a, b) => b[1] - a[1]);
};

// Egy találkozó sora a naptár PDF-ben (a dátum a napfejlécben van).
function apptRow(x) {
  const bad = x.status === 'bad';
  const muted = bad ? '#8b9a96' : C.ink;
  const fees = [];
  if (x.rate) fees.push(`${durLabel(x.duration)} × ${ft(x.rate)}`);
  for (const [k, l] of [['travel', 'kiszállás'], ['white', 'fehér'], ['extra', 'extra'], ['tip', 'borravaló']]) {
    if (x[k]) fees.push(`${l} ${ft(x[k])}`);
  }
  if (!fees.length && x.amount) fees.push('Rögzített összeg');
  const conf = [x.confirm1, x.confirm2].filter(Boolean).sort().map(confirmText);
  const det = [
    x.address && `Cím: ${x.address}`,
    conf.length && `SMS-megerősítés: ${conf.join(', ')}`,
    x.note && `Megjegyzés: ${x.note}`,
  ].filter(Boolean);
  return [
    { lines: [[`${x.time}–${x.arriveTo || endTime(x.time, 60)}`, 8.5, true, muted, bad], ['érkezés', 7.5, false, C.muted]] },
    { lines: [[x.name || '(név nélkül)', 9, true, muted, bad], ...det.map(t => [t, 7.5, false, C.muted])] },
    { pill: [STATUS[x.status]?.short ?? x.status, x.status], lines: [[durLabel(x.duration || 0), 7.5, false, C.muted]] },
    { lines: fees.map(t => [t, 7.8, false, bad ? '#8b9a96' : '#33524b']) },
    { lines: [[ft(x.amount), 9, true, muted, bad], [x.incomeTxId ? 'Bevételként mentve' : '–', 7.2, false, x.incomeTxId ? C.pos : C.muted]] },
  ];
}

async function calendarReport(lib, from, to) {
  const a = dayKey(from), b = dayKey(to);
  const all = (await db.getAppts()).filter(x => x.date >= a && x.date <= b)
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  const appts = all.filter(x => !isRem(x));
  const rems = all.filter(isRem);
  const by = s => appts.filter(x => x.status === s);
  const r = new Report(lib, 'Naptár – találkozók és emlékeztetők', 'Minden találkozó és emlékeztető a megadott időszakban', from, to);
  r.stats([
    ['Találkozók', `${appts.length} db`],
    ['Biztos / Bizonytalan / Elmaradó', `${by('sure').length} / ${by('maybe').length} / ${by('bad').length}`],
    ['Biztos találkozók díja', ft(sum(by('sure'))), C.pos],
    ['Bizonytalan (várható)', ft(sum(by('maybe'))), C.warn],
    ['Emlékeztetők', `${rems.length} db`],
  ]);

  r.heading('Találkozók');
  if (!appts.length) r.note('Ebben az időszakban nincs találkozó.');
  else {
    // Napok szerint csoportosítva: napfejléc (dátum, nap, darabszám, a nap díja), alatta a nap találkozói.
    const days = [];
    for (const x of appts) {
      if (days.at(-1)?.date !== x.date) days.push({ date: x.date, list: [] });
      days.at(-1).list.push(x);
    }
    // Minden nap külön kis táblázat. Ha a nap már nem fér ki az oldalon (de egy oldalon elférne),
    // új oldalon kezdődik, a fejléccel együtt; így egy nap találkozói egyben maradnak.
    const head = ['Időpont', 'Ügyfél és részletek', 'Állapot', 'Díjak', 'Összes díj'];
    const widths = [24, 'auto', 23, 36, 28];
    const headH = 4 + 7 * PT * 1.2;
    days.forEach(({ date, list }, i) => {
      const d = dayOf(date);
      const live = list.filter(x => x.status !== 'bad');
      const info = [`${list.length} találkozó`, live.length ? ft(sum(live)) : null].filter(Boolean).join(' · ');
      const rows = [{ day: [`${dot(d)}  ${wday(d)}`, info] }, ...list.map(apptRow)];
      const last = i === days.length - 1;
      const h = r.estimate(rows, widths) + (last ? 10 : 0);
      let top = i === 0;
      if (!top && r.y + h > H - BOTTOM && headH + h <= H - BOTTOM - TOP) {
        r.doc.addPage();
        r.y = TOP;
        top = true;
      }
      r.table({
        head, widths, align: { 4: 'right' }, groups: true, body: rows,
        showHead: top ? 'firstPage' : 'never',
        foot: last ? ['Biztos találkozók összesen', ft(sum(by('sure')))] : undefined,
      });
      r.y += 1;
    });
  }

  r.heading('Emlékeztetők');
  if (!rems.length) r.note('Ebben az időszakban nincs emlékeztető.');
  else {
    r.table({
      head: ['Dátum', 'Időpont', 'Emlékeztető'],
      widths: [24, 18, 'auto'],
      body: rems.map(x => {
        const d = dayOf(x.date);
        const [first, ...rest] = String(x.note || '').split('\n');
        return [
          { lines: [[dot(d), 8.5, true], [wday(d), 7.5, false, C.muted]] },
          { lines: [[x.time, 8.5, true]] },
          { lines: [[first, 9, true], ...rest.map(t => [t, 8.5, false])] },
        ];
      }),
    });
  }
  return r.finish();
}

async function txReport(lib, type, from, to) {
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
  const [txAll, cats] = await Promise.all([db.txInRange(from.getTime(), end.getTime()), db.getCategories()]);
  const cmap = new Map(cats.map(c => [c.id, c]));
  const txs = txAll.filter(t => t.type === type).sort((x, y) => x.timestamp - y.timestamp);
  const catName = t => cmap.get(t.categoryId)?.name ?? 'Ismeretlen';
  const total = sum(txs);
  const inc = type === 'income';
  const color = inc ? C.pos : C.neg;
  const r = new Report(lib, inc ? 'Bevételek' : 'Kiadások',
    `Minden rögzített ${inc ? 'bevétel' : 'kiadás'} a megadott időszakban`, from, to);

  if (inc) {
    const client = txs.filter(t => cmap.get(t.categoryId)?.isClientPayment);
    r.stats([
      ['Bevételek összesen', ft(total), C.pos],
      ['Tételek száma', `${txs.length} db`],
      ['Ügyfél befizetések', ft(sum(client))],
      ['Egyéb bevétel', ft(total - sum(client))],
    ]);
  } else {
    r.stats([
      ['Kiadások összesen', ft(total), C.neg],
      ['Tételek száma', `${txs.length} db`],
      ['Átlagos kiadás', ft(txs.length ? total / txs.length : 0)],
      ['Legnagyobb tétel', ft(txs.length ? Math.max(...txs.map(t => t.amount)) : 0)],
    ]);
  }

  if (!txs.length) {
    r.heading('Tételek');
    r.note(`Ebben az időszakban nincs rögzített ${inc ? 'bevétel' : 'kiadás'}.`);
    return r.finish();
  }

  r.heading(inc ? 'Bevételi forrásonként' : 'Költségtípusonként');
  r.bars(groupSum(txs, catName), total, color);

  if (inc) {
    const m = new Map();
    for (const t of txs) {
      const n = (t.clientName || '').trim();
      if (!n) continue;
      const v = m.get(n) ?? [0, 0];
      m.set(n, [v[0] + 1, v[1] + t.amount]);
    }
    if (m.size) {
      r.heading('Ügyfelenként');
      r.table({
        head: ['Ügyfél', 'Alkalmak', 'Összeg'],
        align: { 1: 'right', 2: 'right' },
        tableWidth: CW * 0.62,
        body: [...m].sort((a, b) => b[1][1] - a[1][1]).map(([n, [c, v]]) => [
          { lines: [[n, 8.5, true]] }, `${c} alkalom`, { lines: [[ft(v), 8.5, true, C.pos]] }]),
      });
    }
  }

  r.heading('Tételek');
  r.table({
    head: ['Dátum', 'Idő', inc ? 'Forrás / ügyfél' : 'Költségtípus', 'Megjegyzés', 'Összeg'],
    widths: [21, 12, 38, 'auto', 26],
    align: { 4: 'right' },
    body: txs.map(t => {
      const d = new Date(t.timestamp);
      return [
        { lines: [[dot(d), 8.5, true], [wday(d), 7.2, false, C.muted]] },
        hm(d),
        { lines: [[catName(t), 8.5, true], ...(t.clientName ? [[t.clientName, 7.5, false, C.muted]] : [])] },
        { lines: [[t.note || '–', 8, false, t.note ? C.ink : '#9aaba6'], ...(t.auto ? [['Naptárból automatikusan mentve', 7.2, true, C.pos]] : [])] },
        { lines: [[ft(t.amount), 9, true, color]] },
      ];
    }),
    foot: ['Összesen', ft(total)],
  });
  return r.finish();
}

function dayKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

export const KINDS = {
  calendar: { label: 'Naptár', icon: '📅', file: 'naptar' },
  expense: { label: 'Kiadások', icon: '🛍️', file: 'kiadasok' },
  income: { label: 'Bevételek', icon: '💵', file: 'bevetelek' },
};

// A PDF elkészítése: { file, pages }.
export async function buildPdf(kind, from, to) {
  const lib = await loadLibs();
  const { blob, pages } = kind === 'calendar' ? await calendarReport(lib, from, to) : await txReport(lib, kind, from, to);
  const name = `Kassza-${KINDS[kind].file}_${dayKey(from)}_${dayKey(to)}.pdf`;
  return { file: new File([blob], name, { type: 'application/pdf' }), pages };
}
