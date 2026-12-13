import { esc } from '../format.js';

// Számológép: négy alapművelet, százalék, előjelváltás, élő előnézet, előzmények.
// Az eredmény egy gombbal kiadásként vagy bevételként rögzíthető.
// Az állapot a modulban marad, így ha elmész és visszajössz, ott folytatod.

const HIST_KEY = 'kassza-calc-history';
const OPS = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const calc = { expr: '', result: null, fresh: false };

const loadHist = () => { try { return JSON.parse(localStorage.getItem(HIST_KEY)) ?? []; } catch { return []; } };
const saveHist = h => { try { localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(0, 20))); } catch { /* tele a tár */ } };

// Magyar formátum: ezres tagolás szóközzel, tizedesvessző.
function fmtNum(n) {
  if (!Number.isFinite(n)) return 'Hiba';
  const r = Math.round(n * 1e10) / 1e10;
  if (Math.abs(r) >= 1e15) return r.toExponential(6).replace('.', ',');
  const [i, d] = String(Math.abs(r)).split('.');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (r < 0 ? '−' : '') + int + (d ? ',' + d : '');
}
// A beírt kifejezés megjelenítése (a számok tagolva, szép műveleti jelekkel).
function fmtExpr(s) {
  return s.replace(/\d+(\.\d*)?/g, m => {
    const [i, d] = m.split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d != null ? ',' + d : '');
  }).replace(/[+\-*/]/g, o => ` ${OPS[o]} `).replace(/n/g, '−');
}

// Kiértékelés eval nélkül: szorzás/osztás előbb, a % a megszokott módon
// (200 + 10% = 220, 200 × 10% = 20, önmagában 10% = 0,1).
function evaluate(s) {
  const toks = s.match(/n?\d+(\.\d*)?%?|[+\-*/]/g);
  if (!toks) return null;
  if (/[+\-*/]$/.test(s)) toks.pop(); // félbehagyott művelet: az előnézet nélküle számol
  let sum = 0, term = null, op = '+', pend = '*';
  for (const t of toks) {
    if (t in OPS) {
      if (t === '+' || t === '-') { sum += term ?? 0; term = null; op = t; pend = '*'; }
      else pend = t;
      continue;
    }
    let v = parseFloat(t.replace('n', '-'));
    if (t.endsWith('%')) v = term == null && sum !== 0 ? sum * v / 100 : v / 100;
    if (term == null) term = op === '-' ? -v : v;
    else term = pend === '*' ? term * v : term / v;
  }
  return sum + (term ?? 0);
}

export function renderCalc(el, ctx) {
  el.innerHTML = `
    <div class="todo-bar calc-bar">
      <button type="button" class="btn small" data-act="back">‹ Főoldal</button>
      <span class="calc-save">
        <button type="button" class="btn small" data-save="expense">🛍️ Kiadásként</button>
        <button type="button" class="btn small" data-save="income">💵 Bevételként</button>
      </span>
    </div>
    <div class="calc">
      <div class="calc-screen" aria-live="polite">
        <div class="calc-expr" id="c-expr"></div>
        <div class="calc-out" id="c-out">0</div>
      </div>
      <div class="calc-pad" role="group" aria-label="Számológép gombjai">
        <button type="button" class="ck fn" data-k="C">C</button>
        <button type="button" class="ck fn" data-k="back" aria-label="Törlés">⌫</button>
        <button type="button" class="ck fn" data-k="%">%</button>
        <button type="button" class="ck op" data-k="/" aria-label="Osztás">÷</button>
        <button type="button" class="ck" data-k="7">7</button>
        <button type="button" class="ck" data-k="8">8</button>
        <button type="button" class="ck" data-k="9">9</button>
        <button type="button" class="ck op" data-k="*" aria-label="Szorzás">×</button>
        <button type="button" class="ck" data-k="4">4</button>
        <button type="button" class="ck" data-k="5">5</button>
        <button type="button" class="ck" data-k="6">6</button>
        <button type="button" class="ck op" data-k="-" aria-label="Kivonás">−</button>
        <button type="button" class="ck" data-k="1">1</button>
        <button type="button" class="ck" data-k="2">2</button>
        <button type="button" class="ck" data-k="3">3</button>
        <button type="button" class="ck op" data-k="+" aria-label="Összeadás">+</button>
        <button type="button" class="ck fn" data-k="neg" aria-label="Előjelváltás">±</button>
        <button type="button" class="ck" data-k="0">0</button>
        <button type="button" class="ck" data-k=".">,</button>
        <button type="button" class="ck eq" data-k="=" aria-label="Egyenlő">=</button>
      </div>
      <div class="home-head"><h2>Előzmények</h2><button type="button" class="linkish" data-k="clear-hist" id="c-clear">Törlés</button></div>
      <ul class="list calc-hist" id="c-hist"></ul>
    </div>`;

  const $ = id => el.querySelector('#' + id);

  const lastNum = () => calc.expr.match(/n?\d*(\.\d*)?%?$/)[0];

  function show() {
    const v = calc.expr ? evaluate(calc.expr) : null;
    $('c-expr').textContent = calc.fresh ? fmtExpr(calc.fresh) + ' =' : fmtExpr(calc.expr);
    const out = calc.fresh ? calc.result : v;
    $('c-out').textContent = out == null ? (calc.expr ? fmtExpr(lastNum()) || '0' : '0') : fmtNum(out);
    $('c-expr').scrollLeft = $('c-expr').scrollWidth; // mindig a kifejezés vége látsszon
    $('c-out').classList.toggle('preview', !calc.fresh && !!calc.expr && /[+\-*/%]/.test(calc.expr.replace(/^n/, '')));
    const hist = loadHist();
    $('c-hist').innerHTML = hist.length
      ? hist.map((h, i) => `<li><button type="button" class="calc-hrow" data-h="${i}"><span>${esc(fmtExpr(h.e))} =</span><b>${esc(fmtNum(h.r))}</b></button></li>`).join('')
      : '<li class="hint calc-empty">Még nincs számolás.</li>';
    $('c-clear').hidden = !hist.length;
  }

  // Ha az előző eredmény után folytatunk: műveleti jellel az eredményre építünk, számmal újat kezdünk.
  function cont(withOp) {
    if (calc.fresh === false) return;
    calc.expr = withOp && Number.isFinite(calc.result) ? String(calc.result).replace('-', 'n') : '';
    calc.fresh = false;
  }

  function press(k) {
    if (/^\d$/.test(k)) {
      cont(false);
      const n = lastNum();
      if (n.endsWith('%')) calc.expr += '*';
      if (/^n?0$/.test(n)) calc.expr = calc.expr.slice(0, -1);
      if (n.replace(/\D/g, '').length >= 15) return;
      calc.expr += k;
    } else if (k === '.') {
      cont(false);
      const n = lastNum();
      if (n.includes('.') || n.endsWith('%')) return;
      calc.expr += /\d$/.test(calc.expr) ? '.' : '0.';
    } else if (k in OPS) {
      cont(true);
      if (!calc.expr) { if (k === '-') calc.expr = 'n'; else return; }
      else if (/[+\-*/]$/.test(calc.expr)) calc.expr = calc.expr.slice(0, -1) + k;
      else if (calc.expr.endsWith('n')) return;
      else calc.expr += k;
    } else if (k === '%') {
      cont(true);
      if (/\d\.?$/.test(calc.expr)) calc.expr += '%';
    } else if (k === 'neg') {
      cont(true);
      const n = lastNum();
      const head = calc.expr.slice(0, calc.expr.length - n.length);
      calc.expr = head + (n.startsWith('n') ? n.slice(1) : 'n' + n);
    } else if (k === 'back') {
      if (calc.fresh !== false) { calc.fresh = false; }
      else calc.expr = calc.expr.slice(0, -1);
    } else if (k === 'C') {
      calc.expr = ''; calc.fresh = false; calc.result = null;
    } else if (k === '=') {
      if (calc.fresh !== false || !calc.expr) return;
      const r = evaluate(calc.expr);
      if (r == null) return;
      if (Number.isFinite(r) && /[+\-*/%]/.test(calc.expr.replace(/^n/, ''))) {
        const h = loadHist();
        h.unshift({ e: calc.expr.replace(/[+\-*/]$/, ''), r });
        saveHist(h);
      }
      calc.fresh = calc.expr.replace(/[+\-*/]$/, '');
      calc.result = r;
    } else if (k === 'clear-hist') {
      saveHist([]);
    }
    show();
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'back') return ctx.go('home');
    if (b.dataset.k) return press(b.dataset.k);
    if (b.dataset.h != null) {
      const h = loadHist()[+b.dataset.h];
      if (h) { calc.expr = h.e; calc.fresh = false; show(); }
      return;
    }
    if (b.dataset.save) {
      const v = calc.fresh !== false ? calc.result : evaluate(calc.expr);
      const amount = Math.round(Math.abs(v ?? 0));
      if (!amount) { $('c-out').classList.add('shake'); setTimeout(() => $('c-out')?.classList.remove('shake'), 400); return; }
      ctx.go('entry', { presetType: b.dataset.save, presetAmount: amount });
    }
  });

  // Fizikai billentyűzet (pl. tableten, számítógépen)
  const onKey = e => {
    if (!el.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, textarea')) return;
    const map = { Enter: '=', '=': '=', Backspace: 'back', Escape: 'C', Delete: 'C', ',': '.', x: '*', X: '*' };
    const k = map[e.key] ?? e.key;
    if (/^[\d.+\-*/%=]$/.test(k) || k === 'back' || k === 'C') { e.preventDefault(); press(k); }
  };
  document.addEventListener('keydown', onKey);

  show();
}
