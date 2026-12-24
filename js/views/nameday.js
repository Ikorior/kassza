// Névnapok és ünnepek (a Főoldal Névnap csempéjéről): a mai fő és további névnapok,
// a következő napok névnapjai, valamint a mai és a közelgő ünnepnapok.
// A további névnapok a vendor/nevnapok.json-ból jönnek (MIT, froccsos/nevnapok-json),
// a fő névnap ugyanaz, mint a Főoldal csempéjén.

import * as db from '../db.js';
import { addDays, dayKey, esc } from '../format.js';
import { namedays } from './home.js';

let table;
const loadTable = () => (table ??= fetch('vendor/nevnapok.json').then(r => {
  if (!r.ok) throw new Error('nevnapok');
  return r.json();
}).catch(err => { table = null; throw err; }));
const fromTable = (t, d) => t?.[d.getMonth() + 1]?.[d.getDate()] ?? [[], []];

const norm = s => String(s ?? '').toLocaleLowerCase('hu').normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ---------- Ünnepnapok (helyben számolva, internet nélkül is) ---------- */

// Húsvétvasárnap (Gauss / Meeus–Jones–Butcher).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
// A hónap n-edik vasárnapja (n = -1: az utolsó).
function sunday(y, m, n) {
  if (n > 0) {
    const first = new Date(y, m, 1);
    return addDays(first, ((7 - first.getDay()) % 7) + (n - 1) * 7);
  }
  const last = new Date(y, m + 1, 0);
  return addDays(last, -last.getDay());
}

function holidays(y) {
  const e = easter(y);
  const off = [ // munkaszüneti napok
    [new Date(y, 0, 1), 'Újév'],
    [new Date(y, 2, 15), 'Nemzeti ünnep (1848)'],
    [addDays(e, -2), 'Nagypéntek'],
    [e, 'Húsvétvasárnap'],
    [addDays(e, 1), 'Húsvéthétfő'],
    [new Date(y, 4, 1), 'A munka ünnepe'],
    [addDays(e, 49), 'Pünkösdvasárnap'],
    [addDays(e, 50), 'Pünkösdhétfő'],
    [new Date(y, 7, 20), 'Államalapítás ünnepe'],
    [new Date(y, 9, 23), 'Nemzeti ünnep (1956)'],
    [new Date(y, 10, 1), 'Mindenszentek'],
    ...(y >= 2025 ? [[new Date(y, 11, 24), 'Szenteste']] : []),
    [new Date(y, 11, 25), 'Karácsony'],
    [new Date(y, 11, 26), 'Karácsony másnapja'],
  ].map(([d, name]) => ({ d, name, off: true }));
  const other = [ // jeles napok (nem munkaszüneti)
    [new Date(y, 1, 14), 'Valentin-nap'],
    [new Date(y, 2, 8), 'Nőnap'],
    [sunday(y, 4, 1), 'Anyák napja'],
    [sunday(y, 4, -1), 'Gyereknap'],
    [sunday(y, 5, 3), 'Apák napja'],
    [new Date(y, 10, 2), 'Halottak napja'],
    [new Date(y, 11, 6), 'Mikulás'],
    [new Date(y, 11, 31), 'Szilveszter'],
  ].map(([d, name]) => ({ d, name, off: false }));
  return [...off, ...other];
}
const holidaysOn = d => holidays(d.getFullYear()).filter(h => dayKey(h.d) === dayKey(d));

/* ---------- Nézet ---------- */

const longDay = d => d.toLocaleDateString('hu-HU', { month: 'long', day: 'numeric', weekday: 'long' });
const shortDay = d => d.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric', weekday: 'short' });
const hTag = h => `<span class="nd-tag ${h.off ? 'off' : ''}">${h.off ? 'Munkaszüneti nap' : 'Jeles nap'}</span>`;

export async function renderNameday(el, ctx) {
  const today = new Date();
  el.innerHTML = `
    <div class="todo-bar">
      <button type="button" class="btn small" data-act="back">‹ Főoldal</button>
      <span>${esc(longDay(today))}</span>
    </div>
    <div id="nd-body"><p class="hint">Betöltés…</p></div>`;
  el.onclick = e => { if (e.target.closest('[data-act="back"]')) ctx.go('home'); };

  const [mainRes, tabRes, clientsRes] = await Promise.allSettled([namedays(today), loadTable(), db.getClients()]);
  const t = tabRes.status === 'fulfilled' ? tabRes.value : null;
  const [tMain, tOther] = fromTable(t, today);
  const main = mainRes.status === 'fulfilled' && mainRes.value.length ? mainRes.value : tMain;
  const other = tOther.filter(n => !main.some(m => norm(m) === norm(n)));
  const wanted = new Set([...main, ...other].map(norm));
  const clients = clientsRes.status === 'fulfilled' ? clientsRes.value : [];
  const hits = clients.filter(c => c.split(/\s+/).some(p => wanted.has(norm(p))));

  const todayHol = holidaysOn(today);
  const next = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));
  const upcoming = [...holidays(today.getFullYear()), ...holidays(today.getFullYear() + 1)]
    .filter(h => h.d > today && dayKey(h.d) !== dayKey(today)).sort((a, b) => a.d - b.d).slice(0, 6);

  const body = el.querySelector('#nd-body');
  if (!body) return; // közben elnavigáltak
  body.innerHTML = `
    ${todayHol.map(h => `
      <div class="nd-holiday"><span class="nd-hi">🎉</span><div><b>${esc(h.name)}</b>${hTag(h)}</div></div>`).join('')}

    <h2>Mai névnap</h2>
    <div class="card nd-today">
      <strong>${main.length ? main.map(esc).join(' · ') : 'Ma nincs fő névnap'}</strong>
      ${hits.length ? `<p class="nd-hits">🎉 Ma névnapja van: <b>${hits.map(esc).join(', ')}</b></p>` : ''}
    </div>

    <h2>További névnapok ma${other.length ? ` (${other.length})` : ''}</h2>
    ${other.length
      ? `<div class="nd-chips">${other.map(n => `<span class="nd-chip${hits.some(c => c.split(/\s+/).some(p => norm(p) === norm(n))) ? ' hit' : ''}">${esc(n)}</span>`).join('')}</div>`
      : `<p class="hint">${t ? 'Mára nincs további névnap.' : 'A további névnapok most nem tölthetők be (az első megnyitáshoz internet kell).'}</p>`}

    <h2>Következő napok</h2>
    <ul class="list nd-next">${next.map(d => {
      const [m, o] = fromTable(t, d);
      const hol = holidaysOn(d);
      return `<li><div class="nd-row">
        <span class="nd-day">${esc(shortDay(d))}</span>
        <span class="nd-names"><b>${m.length ? m.map(esc).join(' · ') : '–'}</b>${o.length ? `<small>és még ${o.length} név</small>` : ''}
          ${hol.map(h => `<small class="nd-h ${h.off ? 'off' : ''}">🎉 ${esc(h.name)}</small>`).join('')}</span>
      </div></li>`;
    }).join('')}</ul>

    <h2>Közelgő ünnepek</h2>
    <ul class="list nd-next">${upcoming.map(h => `<li><div class="nd-row">
      <span class="nd-day">${esc(shortDay(h.d))}</span>
      <span class="nd-names"><b>${esc(h.name)}</b>${hTag(h)}</span>
    </div></li>`).join('')}</ul>`;
}
