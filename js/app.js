import * as display from './display.js';
import * as db from './db.js';
import { toast } from './ui.js';
import { renderEntry } from './views/entry.js';
import { renderDay, renderMonth } from './views/summary.js';
import { renderSettings } from './views/settings.js';
import { renderLogin } from './views/login.js';
import { renderSearch } from './views/search.js';
import { renderTodos } from './views/todos.js';
import { renderCalendar, autoIncome, askPending } from './views/calendar.js';
import { renderHome, refreshLive, clearCaches } from './views/home.js';
import { renderContacts } from './views/contacts.js';
import { renderCalc } from './views/calc.js';
import { renderNameday } from './views/nameday.js';
import * as gc from './gcontacts.js';
import { initClearButtons } from './clearfield.js';
import { monthStartDay, periodOf, anchorFor } from './period.js';
import { pad, dayKey, ft } from './format.js';

const TABS = {
  home: { title: 'Főoldal', render: renderHome },
  entry: { title: 'Új tétel', render: renderEntry },
  day: { title: 'Napi összesítő', render: renderDay },
  search: { title: 'Keresés és lista', render: renderSearch },
  month: { title: 'Havi összesítő', render: renderMonth },
  todos: { title: 'Teendők', render: renderTodos },
  calendar: { title: 'Naptár', render: renderCalendar },
  settings: { title: 'Beállítások', render: renderSettings },
  contacts: { title: 'Gmail névjegyzék', render: renderContacts },
  calc: { title: 'Számológép', render: renderCalc },
  nameday: { title: 'Névnapok és ünnepek', render: renderNameday },
};

const view = document.getElementById('view');
const title = document.getElementById('title');
// Az alsó fülsáv gombjai és a fejléc Beállítások gombja.
const tabButtons = [...document.querySelectorAll('button[data-tab]')];

const state = { tab: 'home', day: new Date(), month: new Date(), editId: null, presetDay: null };
let navToken = 0;

// Nézetváltás; a patch-ben adható át pl. { day }, { month }, { editId }, { presetDay }.
// Műveleti űrlap: tétel (bevétel / kiadás / emlékeztető), találkozó vagy emlékeztető szerkesztése.
const isForm = (tab, s) => tab === 'entry' || (tab === 'calendar' && !!(s.apptId || s.apptNew || s.remNew));

async function go(tab, patch = {}) {
  // A naptár a Főoldalon van; külön 'calendar' nézet csak a találkozó / emlékeztető űrlapja.
  if (tab === 'calendar' && !(patch.apptId || patch.apptNew || patch.remNew)) {
    // Űrlapról visszatérve oda görgetünk, ahol voltunk; naptáron belüli váltáskor helyben maradunk.
    const scroll = isForm(state.tab, state)
      ? { scrollTo: state.origin?.tab === 'home' ? state.origin.scroll : 0 }
      : { keepScroll: true };
    patch = { ...scroll, ...patch };
    tab = 'home';
  }
  if (state.tab !== tab) state.prevTab = state.tab;
  // Űrlapba lépéskor megjegyezzük, honnan jöttünk (fül, naptárnézet, görgetés),
  // hogy a Mégse pontosan oda vigyen vissza.
  const wasForm = isForm(state.tab, state);
  const from = {
    tab: state.tab, todoId: state.todoId, weather: state.weather, scroll: view.scrollTop,
    cal: state.cal ? { ...state.cal } : null,
  };
  Object.assign(state, {
    editId: null, presetDay: null, returnTo: null, apptId: null, apptNew: false, apptDate: null, remNew: false,
    presetType: null, presetCat: null, presetAmount: null, weather: false, contact: null, contactsForce: false,
  }, patch, { tab });
  if (!isForm(tab, state)) state.origin = null;
  else if (!wasForm) state.origin = from;
  for (const b of tabButtons) {
    if (b.dataset.tab === (tab === 'calendar' ? 'home' : tab)) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  title.textContent = state.editId ? 'Tétel szerkesztése' : state.weather ? 'Időjárás' : TABS[tab].title;
  updateFab();
  updateHeader();
  // Minden nézet saját konténerbe rajzol; ha közben újabb váltás indult, a régit eldobjuk.
  const token = ++navToken;
  const page = document.createElement('div');
  try {
    await TABS[tab].render(page, ctx);
  } catch (err) {
    // Ne „fagyjon be” a képernyő: jelezzük, és maradunk az előző nézeten.
    console.error(err);
    if (token === navToken) toast('Ezt most nem sikerült megnyitni. Próbáld újra.');
    return;
  }
  if (token !== navToken) return;
  view.replaceChildren(page);
  if (patch.scrollTo != null) view.scrollTop = patch.scrollTo;
  else if (!patch.keepScroll) view.scrollTop = 0;
}

// Vissza oda, ahonnan az űrlapot megnyitották (ha nem tudjuk, a fallback nézetre).
function goBack(fallback = 'home', fallbackPatch = {}) {
  const o = state.origin;
  if (!o) return go(fallback, fallbackPatch);
  if (o.cal && state.cal) Object.assign(state.cal, o.cal);
  return go(o.tab, { todoId: o.todoId, weather: o.weather, scrollTo: o.scroll });
}

const ctx = { state, go, goBack };

/* ----- Fejléc: aktuális pénzügyi hónap és utolsó szinkron ----- */

const topMonth = document.getElementById('top-month');
const topSync = document.getElementById('top-sync');
const ymd = d => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}.`;

async function updateHeader() {
  try {
    const s = await monthStartDay();
    const p = periodOf(anchorFor(new Date(), s), s);
    const last = new Date(p.to.getFullYear(), p.to.getMonth(), p.to.getDate() - 1);
    topMonth.textContent = `${ymd(p.from)} – ${ymd(last)}`;
  } catch { /* még nincs betöltve */ }
  if (!db.cloud) {
    topSync.textContent = 'Helyi tárolás';
  } else if (!navigator.onLine) {
    topSync.textContent = 'Nincs internet – a telefonon tárolt adatok';
  } else {
    const t = db.lastSyncAt();
    topSync.textContent = t ? `Utolsó szinkron: ${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}` : 'Szinkronizálás…';
  }
}
// Gépel vagy szerkeszt-e épp valamit (ilyenkor a képernyőt nem rajzoljuk újra).
const isBusy = () => !!document.activeElement?.matches?.('#view input, #view textarea, #view select')
  || !!document.querySelector('#appt-form, dialog[open]')
  || ['entry', 'settings'].includes(state.tab);

// Napváltás: indításkor, előtérbe kerüléskor és 30 mp-enként ellenőrizzük. Új napon a
// Főoldal (mai névnap, „Ma” egyenleg, mai találkozók) és a fejléc is újrarajzolódik.
let shownDay = dayKey(new Date());
function checkNewDay() {
  const today = dayKey(new Date());
  if (today === shownDay) return false;
  shownDay = today;
  updateHeader();
  if (state.tab === 'home' && !isBusy()) go('home', { keepScroll: true, weather: state.weather });
  askAboutPast();
  return true;
}

// Elmúlt, nem „Biztos” találkozók: létrejöttek-e? (Űrlap kitöltése közben nem zavarunk.)
function askAboutPast() {
  if (loggedIn && !isBusy()) askPending(ctx);
}

// Véget ért találkozók Összes díja automatikusan a bevételek közé (lásd autoIncome).
let loggedIn = false;
async function runAutoIncome() {
  if (!loggedIn) return;
  const saved = await autoIncome();
  if (!saved.length) return;
  toast(saved.length === 1
    ? `Bevétel automatikusan mentve: ${saved[0].clientName} – ${ft(saved[0].amount)}`
    : `${saved.length} találkozó bevétele automatikusan mentve`);
  if (['home', 'day', 'month', 'calendar', 'search'].includes(state.tab) && !isBusy()) {
    go(state.tab, { keepScroll: true, weather: state.weather });
  }
}

// Időjárás: 30 mp-enként frissül, ha az app látszik (háttérben nem kérdez le semmit).
setInterval(() => {
  updateHeader();
  if (document.hidden) return;
  runAutoIncome();
  if (!checkNewDay()) refreshLive(true);
}, 30000);

// Háttérből előtérbe kerülve: napváltás-ellenőrzés és friss időjárás.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  updateHeader();
  runAutoIncome();
  if (!checkNewDay()) { refreshLive(true); askAboutPast(); }
});
addEventListener('online', updateHeader);
addEventListener('offline', updateHeader);

// Frissítés gomb: kapcsolat-ellenőrzés a felhővel, app-frissítés keresése, a nézet újrarajzolása.
const refreshBtn = document.getElementById('refresh');
refreshBtn.addEventListener('click', async () => {
  if (refreshBtn.classList.contains('spinning')) return;
  refreshBtn.classList.add('spinning');
  // Minden, ami frissíthető: tárolt időjárás és névnap eldobása, a felhő újraszinkronja,
  // app-frissítés keresése, majd a fejléc és a képernyő újrarajzolása.
  clearCaches();
  gc.clearCache();
  const ok = await db.resync();
  navigator.serviceWorker?.getRegistration?.().then(r => r?.update()).catch(() => {});
  shownDay = dayKey(new Date());
  updateHeader();
  if (!isBusy()) {
    await go(state.tab, { keepScroll: true, todoId: state.todoId, apptId: state.apptId, weather: state.weather });
  } else {
    await refreshLive(true); // szerkesztés közben legalább az időjárás frissüljön, ha látszik
  }
  refreshBtn.classList.remove('spinning');
  toast(ok ? 'Minden adat frissítve' : 'Nincs kapcsolat a felhővel – a telefonon tárolt adatok látszanak');
});

/* ----- Lebegő + gomb: új tétel (a listanézetekben) ----- */

const fab = document.getElementById('fab');
const FAB_TABS = ['day', 'search', 'month'];
function updateFab() {
  const show = FAB_TABS.includes(state.tab) && !state.weather;
  fab.hidden = !show;
  document.body.classList.toggle('has-fab', show);
}
// A Napi nézetben a léptetett (épp látott) nap legyen az új tétel dátuma.
fab.addEventListener('click', () => go('entry', state.tab === 'day' ? { presetDay: state.day } : {}));

// A Teendők fülre koppintva (ha már ott vagyunk) vissza a listák áttekintéséhez.
// A Főoldal fülre koppintva a naptár a havi nézetre és a mai hónapra áll vissza (keresés nélkül).
for (const b of tabButtons) {
  b.addEventListener('click', () => {
    if (b.dataset.tab === 'home' && state.cal) {
      Object.assign(state.cal, { mode: 'month', date: new Date(), searching: false });
    }
    go(b.dataset.tab, b.dataset.tab === 'todos' && state.tab === 'todos' ? { todoId: null } : {});
  });
}

function showMessage(text) {
  navToken++;
  const box = document.createElement('div');
  box.className = 'empty';
  box.append(Object.assign(document.createElement('p'), { textContent: text }));
  view.replaceChildren(box);
}

// Belépés figyelése. Helyi módban (felhő nélkül) azonnal „belépett” állapot érkezik.
db.onAuth(async user => {
  if (!user) {
    loggedIn = false;
    navToken++;
    document.body.classList.add('locked');
    title.textContent = 'Belépés';
    const page = document.createElement('div');
    renderLogin(page);
    view.replaceChildren(page);
    return;
  }
  try {
    await db.init();
    display.applyStored(await db.getMeta(display.cloudKey())); // a mentett méret
    document.body.classList.remove('locked');
    // Visszatérés a Google-bejelentkezésből: egyenesen a névjegyzék nyílik meg.
    const back = await gc.consumeRedirect();
    if (back && !back.ok && !back.silent) toast('A Google-bejelentkezés nem sikerült vagy megszakadt.');
    loggedIn = true;
    await runAutoIncome();
    await go(back ? 'contacts' : 'home');
    askAboutPast();
  } catch (err) {
    console.error(err);
    showMessage(db.cloud
      ? 'A felhőben tárolt adatokat nem sikerült elérni. Ellenőrizd az internetkapcsolatot, majd nyisd meg újra az appot.'
      : 'Az adattárolót nem sikerült megnyitni. Privát böngészés módban az app nem tud adatot menteni – nyisd meg normál Safari-ablakban.');
  }
});

// Másik telefonról érkezett változás: az összesítő nézetek frissülnek.
// Az űrlapokat (új tétel, beállítások) nem rajzoljuk újra, hogy a beírt szöveg ne vesszen el.
db.onChange(() => {
  // A keresést sem rajzoljuk újra, hogy a beírt keresőszó és a görgetés megmaradjon.
  // A teendőket csak akkor, ha épp nem gépelünk bennük.
  const typing = document.activeElement?.matches?.('#view input');
  // A naptárat sem, ha épp egy találkozót szerkesztünk.
  const editingAppt = !!document.querySelector('#appt-form');
  updateHeader();
  if ((['home', 'day', 'month'].includes(state.tab) && !typing
       || (['todos', 'calendar'].includes(state.tab) && !typing && !editingAppt))
      && !document.querySelector('dialog[open]')) {
    // A nyitott al-nézetek (időjárás, teendőlista) megmaradnak.
    go(state.tab, { keepScroll: true, weather: state.weather, todoId: state.todoId });
  }
});

// iPhone: ha a billentyűzet miatt a böngésző feltolta az egész oldalt, a billentyűzet bezárása
// után nem húzza vissza, így a fejléc (és benne pl. a „‹ Listák” gomb) kilóg a képből.
// A felület maga nem görgethető (csak a középső rész), ezért ilyenkor visszaállítjuk.
const resetPageShift = () => {
  if (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop) {
    window.scrollTo(0, 0);
    document.body.scrollTop = 0;
  }
};
document.addEventListener('focusout', () => {
  setTimeout(() => {
    if (!document.activeElement?.matches?.('input, textarea, select')) {
      resetPageShift();
      document.getElementById('view').style.setProperty('--kb', '0px');
    }
  }, 60);
});
window.visualViewport?.addEventListener('resize', () => {
  if (window.visualViewport.height >= window.innerHeight - 2) resetPageShift(); // billentyűzet bezárva
  keepFieldVisible();
});

// iPhone: a görgethető rész a <main>, ezt a Safari nem görgeti a mező fölé, amikor feljön a
// billentyűzet – a mező csak az első leütéskor ugrik elő. Ezért mi görgetjük a mezőt
// a billentyűzet fölötti látható sávba (a címkéjével együtt).
const FIELD = '#view input, #view textarea, #view select';
initClearButtons(); // ⓧ törlő gomb minden szöveges mezőben

function keepFieldVisible() {
  const view = document.getElementById('view');
  const vv = window.visualViewport;
  const a = document.activeElement;
  const kb = vv ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
  view.style.setProperty('--kb', a?.matches?.(FIELD) && kb > 80 ? kb + 'px' : '0px');
  if (!vv || !a?.matches?.(FIELD) || kb <= 80) return;
  resetPageShift();
  const box = (a.closest('.field') || a).getBoundingClientRect();
  const r = a.getBoundingClientRect();
  const sticky = view.querySelector('.form-bar, .todo-bar');
  const top = Math.max(view.getBoundingClientRect().top, vv.offsetTop)
    + (sticky && getComputedStyle(sticky).position === 'sticky' ? sticky.offsetHeight : 0) + 8;
  const bottom = vv.offsetTop + vv.height - 12;
  if (r.bottom > bottom) view.scrollTop += r.bottom - bottom;      // a billentyűzet alatt van
  else if (box.top < top) view.scrollTop -= top - box.top;         // felül, a fejléc/sáv alatt van
}
document.addEventListener('focusin', e => {
  if (!e.target.matches?.(FIELD)) return;
  // A billentyűzet animálva jön fel: többször is igazítunk.
  for (const ms of [60, 300, 600]) setTimeout(keepFieldVisible, ms);
});
window.addEventListener('scroll', () => {
  if (!document.activeElement?.matches?.('input, textarea, select')) resetPageShift();
});

// Offline működés: csak HTTPS-en (éles), vagy helyi teszthez a ?sw paraméterrel.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || new URLSearchParams(location.search).has('sw'))) {
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    // A háttérből visszahozott app is nézzen frissítést (az iPhone nem mindig indítja újra).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(err => console.warn('Service worker hiba:', err));

  // Új változat vette át az irányítást: újratöltjük, hogy azonnal az fusson.
  // Ha épp félig kitöltött tétel van a képernyőn, megvárjuk, amíg az app háttérbe kerül.
  let reloading = false;
  const reload = () => { if (!reloading) { reloading = true; location.reload(); } };
  const busy = () => !!document.querySelector('dialog[open]')
    || (state.tab === 'entry' && ['#amount', '#client', '#note', '#newcat-name']
      .some(sel => document.querySelector(sel)?.value?.trim()));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // legelső telepítés: nincs mit frissíteni
    if (!busy()) return reload();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') reload();
    });
  });
}
