import 'leaflet/dist/leaflet.css';
import 'mapillary-js/dist/mapillary.css';
import '@fontsource-variable/overpass';
import './style.css';
import L from 'leaflet';
import { distanceKm, formatKm, formatNumber, MAX_POINTS, points, ROUNDS, totals, wrapLng } from './logic.js';
import { modeConfig, UKRAINE } from './places.js';
import { findLocation, TOKEN } from './sources.js';
import { SUPABASE_KEY } from './config.js';
import { roundsFrom, rpc, safeLoc, watchRoom } from './online.js';

const app = document.getElementById('app');
const COLORS = ['#ffcb05', '#12a05c', '#c1121f', '#7b2cbf', '#e76f00', '#0096a8', '#d6338a', '#5b4636'];

// ---------- дрібні помічники ----------

/** h('button', { class: 'x', onclick }, 'текст', вузол) */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k === 'class' ? 'className' : k] = v;
    else el.setAttribute(k === 'class' ? 'class' : k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(`dewe:${key}`)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(`dewe:${key}`, JSON.stringify(value)); } catch { /* приватний режим */ } },
};

const settings = {
  mode: 'world', city: 'Львів', who: 'solo', nick: '', names: ['Гравець 1', 'Гравець 2'], time: 0,
  ...store.get('settings', {}),
};

if (!SUPABASE_KEY && settings.who === 'net') settings.who = 'solo';

let cleanup = [];
function show(...nodes) {
  cleanup.forEach((fn) => fn());
  cleanup = [];
  app.replaceChildren(...nodes);
  window.scrollTo(0, 0);
}

function pin(color, label) {
  const el = h('div', { class: 'pin' }, h('span', { class: 'pin-head', style: `background:${color};color:${color === COLORS[0] ? '#14202b' : '#fff'}` }, h('b', {}, label)));
  return L.divIcon({ className: '', html: el, iconSize: [34, 44], iconAnchor: [17, 42] });
}

function makeMap(el, center, zoom) {
  const map = L.map(el, { center, zoom, minZoom: 1, worldCopyJump: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  }).addTo(map);
  const ro = new ResizeObserver(() => map.invalidateSize());
  ro.observe(el);
  cleanup.push(() => { ro.disconnect(); map.remove(); });
  return map;
}

// ---------- меню ----------

function choice(name, options, value, onpick) {
  return h('div', { class: 'choice', role: 'radiogroup' }, options.map(([val, text]) => h('label', {},
    h('input', { type: 'radio', name, value: val, checked: val === value, onchange: () => onpick(val) }),
    h('span', {}, text))));
}

function nickInput() {
  return h('input', {
    id: 'nick', type: 'text', maxLength: 16, value: settings.nick, autocomplete: 'nickname',
    oninput: (e) => { settings.nick = e.target.value; store.set('settings', settings); },
  });
}

function menu() {
  const save = () => store.set('settings', settings);
  const best = h('p', { class: 'best' });
  const source = h('span');
  const cityRow = h('div', { class: 'sub' }, h('label', { for: 'city' }, 'Місто'),
    h('select', { id: 'city', onchange: (e) => { settings.city = e.target.value; update(); } },
      [...UKRAINE].sort((a, b) => a.name.localeCompare(b.name, 'uk'))
        .map((c) => h('option', { value: c.name, selected: c.name === settings.city }, c.name))));
  const codeInput = h('input', {
    id: 'code', type: 'text', maxLength: 4, placeholder: 'ABCD', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false,
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); joinRoom(codeInput.value); } },
  });
  const netRow = h('div', { class: 'net' },
    h('div', { class: 'sub' }, h('label', { for: 'nick' }, "Твоє ім'я"), nickInput()),
    h('div', { class: 'sub' }, h('label', { for: 'code' }, 'Є код?'), codeInput,
      h('button', { type: 'button', class: 'join', onclick: () => joinRoom(codeInput.value) }, 'Увійти')));
  const start = h('button', { class: 'go', type: 'submit' });
  const namesRow = h('div', { class: 'sub names' }, [0, 1].map((i) => h('input', {
    type: 'text', maxLength: 16, value: settings.names[i], 'aria-label': `Ім'я гравця ${i + 1}`,
    oninput: (e) => { settings.names[i] = e.target.value; save(); },
  })));

  function update() {
    save();
    cityRow.hidden = settings.mode !== 'city';
    namesRow.hidden = settings.who !== 'duo';
    netRow.hidden = settings.who !== 'net';
    start.textContent = settings.who === 'net' ? 'Створити кімнату' : 'Поїхали';
    const record = store.get('best', {})[bestKey()];
    source.textContent = TOKEN && settings.mode === 'world' ? 'Панорами: Mapillary. ' : 'Фото: Wikimedia Commons. ';
    best.textContent = record ? `Рекорд тут: ${formatNumber(record)} з ${formatNumber(MAX_POINTS * ROUNDS)}` : '';
  }

  show(h('main', { class: 'menu' },
    h('header', { class: 'sign title' }, h('h1', {}, 'Де ми?'),
      h('p', {}, 'Роздивись місце навколо і познач його на карті.')),
    h('form', { onsubmit: (e) => { e.preventDefault(); if (settings.who === 'net') createRoom(); else startGame(); } },
      h('fieldset', {}, h('legend', {}, 'Куди їдемо'),
        choice('mode', [['world', 'Весь світ'], ['ukraine', 'Україна'], ['city', 'Одне місто']], settings.mode,
          (v) => { settings.mode = v; update(); }), cityRow),
      h('fieldset', {}, h('legend', {}, 'Хто грає'),
        choice('who', [['solo', 'Сам'], ['duo', 'Удвох'], ...(SUPABASE_KEY ? [['net', 'Онлайн']] : [])], settings.who,
          (v) => { settings.who = v; update(); }), namesRow, netRow),
      h('fieldset', {}, h('legend', {}, 'Час на відповідь'),
        choice('time', [['0', 'Без ліміту'], ['60', '1 хв'], ['120', '2 хв']], String(settings.time),
          (v) => { settings.time = Number(v); update(); })),
      start, best),
    h('footer', {}, source, 'Зробив nazyxxs.')));
  update();
}

const bestKey = () => (settings.mode === 'city' ? `city:${settings.city}` : settings.mode);

// ---------- гра ----------

let game;

function startGame() {
  const names = settings.who === 'duo' ? settings.names.map((n, i) => n.trim() || `Гравець ${i + 1}`) : ['Ти'];
  game = { cfg: modeConfig(settings.mode, settings.city), names, rounds: [], used: new Set(), next: null, key: bestKey(), time: settings.time };
  prepare();
  nextRound();
}

/** Шукає місце наперед, щоб наступний раунд відкрився одразу. */
function prepare() {
  const g = game;
  g.next = findLocation(g.cfg.places, g.used).then((loc) => { g.used.add(loc.place.name); return loc; });
  g.next.catch(() => {}); // помилку покаже nextRound
}

async function nextRound() {
  const g = game;
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, `Раунд ${g.rounds.length + 1} з ${ROUNDS}`),
    h('p', { role: 'status' }, 'Шукаємо місце...')), h('button', { class: 'quiet', onclick: quit }, 'У меню')));
  try {
    const loc = await g.next;
    if (g !== game) return;
    if (g.rounds.length + 1 < ROUNDS) prepare();
    turn(loc, []);
  } catch {
    if (g !== game) return;
    show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, 'Місце не знайшлося'),
      h('p', {}, "Перевір інтернет і спробуй ще раз.")),
    h('button', { class: 'go', onclick: () => { prepare(); nextRound(); } }, 'Спробувати ще раз'),
    h('button', { class: 'quiet', onclick: quit }, 'У меню')));
  }
}

function quit() {
  if (game?.room) { game.room.act('leave').catch(() => {}); game.room.stop(); forgetRoom(); }
  game = null;
  menu();
}

function passPhone(loc, guesses) {
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, `Черга: ${game.names[guesses.length]}`),
    h('p', {}, `${game.names[guesses.length - 1]}, твоя мітка збережена. Передай телефон і не підказуй.`)),
  h('button', { class: 'go', onclick: () => turn(loc, guesses) }, 'Почати мій хід')));
}

function turn(loc, guesses) {
  const g = game;
  const who = g.room ? g.me : guesses.length;
  const canSwap = g.room ? g.host : who === 0;
  let guess = null;
  let marker = null;
  let done = false;

  const view = h('div', { class: 'view' });
  const mapEl = h('div', { class: 'map' });
  const timerEl = h('strong', { class: 'timer', role: 'timer' });
  const confirm = h('button', { class: 'go', disabled: true, onclick: () => finish() }, 'Постав мітку на карті');
  const panel = h('section', { class: 'panel', 'aria-label': 'Карта для відповіді' }, mapEl, confirm);
  const toggle = h('button', { class: 'go toggle', onclick: () => setOpen(!panel.classList.contains('open')) }, 'Відкрити карту');
  function setOpen(open) {
    panel.classList.toggle('open', open);
    toggle.textContent = open ? 'Сховати карту' : 'Відкрити карту';
  }

  show(h('main', { class: 'game' }, view,
    h('div', { class: 'bar' },
      h('span', { class: 'plate' }, `${g.rounds.length + 1}/${ROUNDS}`, g.names.length > 1 && h('b', {}, g.names[who]), g.time > 0 && timerEl),
      h('span', { class: 'bar-actions' },
        canSwap && h('button', { class: 'plate', onclick: (e) => { if (g.room) publishRound(g.state.round, e.target); else { prepare(); nextRound(); } } }, 'Інше місце'),
        h('button', { class: 'plate', onclick: () => { if (window.confirm('Вийти з гри? Бали не збережуться.')) quit(); } }, 'Вийти'))),
    panel, toggle));

  const map = makeMap(mapEl, g.cfg.center, g.cfg.zoom);
  map.on('click', (e) => {
    guess = { lat: e.latlng.lat, lng: wrapLng(e.latlng.lng) };
    if (marker) marker.setLatLng(e.latlng);
    else marker = L.marker(e.latlng, { icon: pin(COLORS[who], '') }).addTo(map);
    confirm.disabled = false;
    confirm.textContent = 'Ми тут';
  });

  if (loc.kind === 'street') streetView(view, loc);
  else photoView(view, loc);

  if (g.time > 0) {
    const end = Date.now() + (g.time - (g.room ? g.state.elapsed : 0)) * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      timerEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      timerEl.classList.toggle('late', left <= 10);
      if (left === 0) finish();
    };
    const id = setInterval(tick, 250);
    cleanup.push(() => clearInterval(id));
    tick();
  }

  function finish() {
    if (done) return;
    done = true;
    const km = guess ? distanceKm(guess, loc) : null;
    const mine = { at: guess, km, points: points(km, g.cfg.scale) };
    if (g.room) { sendGuess(mine); return; }
    const all = [...guesses, mine];
    if (all.length < g.names.length) { passPhone(loc, all); return; }
    g.rounds.push({ loc, guesses: all });
    roundResult();
  }
}

const swapHint = () => (game?.room && !game.host ? `Попроси ${game.names[0]} натиснути "Інше місце".` : 'Натисни "Інше місце".');

async function streetView(el, loc) {
  el.classList.add('street');
  let alive = true;
  cleanup.push(() => { alive = false; });
  const { Viewer } = await import('mapillary-js');
  if (!alive) return;
  const viewer = new Viewer({ accessToken: TOKEN, container: el, component: { cover: false, sequence: false, zoom: false } });
  cleanup.push(() => viewer.remove());
  while (alive) {
    try {
      await viewer.moveTo(loc.imageId);
      return;
    } catch (e) {
      if (!alive || e?.name === 'CancelMapillaryError') return;
      const next = loc.spare.shift();
      if (!next) {
        el.append(h('p', { class: 'view-error' }, `Панорама не відкрилась. ${swapHint()}`));
        return;
      }
      Object.assign(loc, next); // відповідь переїжджає разом із кадром
    }
  }
}

function photoView(el, loc) {
  const img = h('img', { alt: 'Фото загаданого місця' });
  const dots = h('div', { class: 'shots' });
  const zoom = { k: 1, x: 0, y: 0 };
  const apply = () => { img.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.k})`; };
  const setZoom = (k) => {
    zoom.k = Math.min(5, Math.max(1, k));
    if (zoom.k === 1) { zoom.x = 0; zoom.y = 0; }
    apply();
  };
  function open(i) {
    img.src = loc.photos[i].src;
    setZoom(1);
    [...dots.children].forEach((d, n) => d.setAttribute('aria-pressed', String(n === i)));
  }
  if (loc.notice) el.append(h('p', { class: 'notice' }, loc.notice));
  img.onerror = () => { if (!el.querySelector('.view-error')) el.append(h('p', { class: 'view-error' }, `Фото не відкрилось. ${swapHint()}`)); };
  if (loc.photos.length > 1) dots.append(...loc.photos.map((_, i) => h('button', { class: 'plate', onclick: () => open(i) }, `Фото ${i + 1}`)));

  // Один палець рухає збільшене фото, два - масштабують
  const touches = new Map();
  let gap = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    touches.set(e.pointerId, e);
    el.setPointerCapture(e.pointerId);
    gap = 0;
  });
  el.addEventListener('pointermove', (e) => {
    const prev = touches.get(e.pointerId);
    if (!prev) return;
    touches.set(e.pointerId, e);
    const pts = [...touches.values()];
    if (pts.length === 2) {
      const now = Math.hypot(pts[0].clientX - pts[1].clientX, pts[0].clientY - pts[1].clientY);
      if (gap) setZoom(zoom.k * (now / gap));
      gap = now;
    } else if (zoom.k > 1) {
      zoom.x += e.clientX - prev.clientX;
      zoom.y += e.clientY - prev.clientY;
      apply();
    }
  });
  const drop = (e) => { touches.delete(e.pointerId); gap = 0; };
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);
  el.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(zoom.k * (e.deltaY < 0 ? 1.2 : 1 / 1.2)); }, { passive: false });
  el.addEventListener('dblclick', () => setZoom(zoom.k > 1 ? 1 : 2.5));

  el.classList.add('photo');
  el.append(img, dots);
  open(0);
}

function drawRound(map, round) {
  const real = L.latLng(round.loc.lat, round.loc.lng);
  const all = [real];
  round.guesses.forEach((x, i) => {
    if (!x.at) return;
    // Лінія йде коротшим боком, навіть через лінію зміни дат
    let { lng } = x.at;
    if (lng - real.lng > 180) lng -= 360;
    if (lng - real.lng < -180) lng += 360;
    const at = L.latLng(x.at.lat, lng);
    all.push(at);
    L.polyline([at, real], { color: '#14202b', weight: 3, dashArray: '2 8' }).addTo(map);
    L.marker(at, { icon: pin(COLORS[i], game.names.length > 1 ? game.names[i][0].toUpperCase() : '') }).addTo(map);
  });
  L.marker(real, { icon: pin('#0a4da0', '★'), zIndexOffset: 1000 }).addTo(map);
  return L.latLngBounds(all);
}

function credit(loc) {
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  if (loc.kind === 'street') return h('p', { class: 'credit' }, link(`https://www.mapillary.com/app/?pKey=${loc.imageId}`, 'Це місце на Mapillary'));
  return h('p', { class: 'credit' }, loc.photos.map((p, i) => [i ? '; ' : 'Фото: ', link(p.page, p.author), p.license ? ` (${p.license})` : '']).flat());
}

function roundResult() {
  const g = game;
  const next = g.room ? (e) => publishRound(g.state.closed + 1, e.target) : nextRound;
  const round = g.rounds.at(-1);
  const last = g.rounds.length === ROUNDS;
  const { place } = round.loc;
  const mapEl = h('div', { class: 'map' });
  const order = round.guesses.map((x, i) => ({ ...x, i })).sort((a, b) => b.points - a.points);

  show(h('main', { class: 'result' }, mapEl, h('section', { class: 'sheet' },
    h('div', { class: 'sign' }, h('h2', {}, place.name, place.country !== 'Україна' && h('small', {}, place.country)),
      h('ul', { class: 'km' }, order.map((x) => h('li', {},
        h('span', {}, g.names.length > 1 && h('i', { style: `background:${COLORS[x.i]}` }), g.names.length > 1 ? g.names[x.i] : 'Промах'),
        h('b', {}, formatKm(x.km)))))),
    h('p', { class: 'score' }, order.map((x) => h('span', {}, g.names.length > 1 ? `${g.names[x.i]}: ` : '', h('b', {}, `+${formatNumber(x.points)}`), ' балів'))),
    h('button', { class: 'go', onclick: last ? finalResult : next }, last ? 'Показати підсумок' : 'Далі'),
    credit(round.loc))));

  const map = makeMap(mapEl, g.cfg.center, g.cfg.zoom);
  const bounds = drawRound(map, round);
  requestAnimationFrame(() => { if (mapEl.isConnected) { map.invalidateSize(); map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 }); } });
}

function finalResult() {
  const g = game;
  const sums = totals(g.rounds, g.names.length);
  const top = Math.max(...sums);
  const duo = g.names.length > 1;
  const best = store.get('best', {});
  const record = !g.room && top > (best[g.key] ?? 0);
  if (record) store.set('best', { ...best, [g.key]: top });
  const headline = !duo ? `${formatNumber(top)} балів` : sums.filter((x) => x === top).length > 1 ? 'Нічия' : `Виграє ${g.names[sums.indexOf(top)]}`;
  const shareText = `Де ми? (${g.cfg.title}): ${g.names.map((n, i) => (duo ? `${n} - ` : '') + formatNumber(sums[i])).join(', ')} з ${formatNumber(MAX_POINTS * ROUNDS)}`;
  const share = h('button', { class: 'quiet', onclick: async () => {
    try {
      if (navigator.share) await navigator.share({ text: shareText, url: location.href });
      else { await navigator.clipboard.writeText(`${shareText}\n${location.href}`); share.textContent = 'Скопійовано'; }
    } catch { /* людина закрила вікно */ }
  } }, 'Поділитися результатом');

  show(h('main', { class: 'final' },
    h('div', { class: 'sign' }, h('h2', {}, headline),
      h('p', {}, `${g.cfg.title}, максимум ${formatNumber(MAX_POINTS * ROUNDS)}.`, record && ' Новий рекорд!')),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Місце'), g.names.map((n) => h('th', {}, duo ? n : 'Бали')))),
      h('tbody', {}, g.rounds.map((r) => h('tr', {}, h('td', {}, r.loc.place.name),
        r.guesses.map((x) => h('td', {}, h('b', {}, formatNumber(x.points)), h('small', {}, formatKm(x.km))))))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Разом'), sums.map((s) => h('td', {}, h('b', {}, formatNumber(s)))))))),
    h('button', { class: 'go', onclick: g.room ? (e) => netAct(e.target, () => g.room.act('restart')) : startGame }, 'Грати ще раз'), share,
    h('button', { class: 'quiet', onclick: quit }, 'У меню')));
}

// ---------- онлайн-кімната ----------

const roomUrl = (code) => `${location.origin}${location.pathname}?room=${code}`;

function forgetRoom() {
  store.set('room', null);
  window.history.replaceState(null, '', location.pathname);
}

/** Виконує дію з кнопки: блокує її на час запиту і показує помилку поруч. */
async function netAct(button, action) {
  const label = button.textContent;
  button.disabled = true;
  button.parentElement.querySelector('.net-error')?.remove();
  try {
    await action();
  } catch (e) {
    if (button.isConnected) button.after(h('p', { class: 'net-error', role: 'alert' }, e.message));
  } finally {
    button.disabled = false;
    if (button.isConnected) button.textContent = label;
  }
}

function createRoom() {
  const cfg = { mode: settings.mode, city: settings.city, time: settings.time };
  netAct(app.querySelector('form .go'), async () => enterRoom(await rpc('create', { p_name: settings.nick, p_cfg: cfg })));
}

function joinRoom(code) {
  netAct(app.querySelector('.join'), async () => {
    if (!/^[a-z]{4}$/i.test(code.trim())) throw new Error('Код складається з 4 латинських літер.');
    enterRoom(await rpc('join', { p_code: code, p_name: settings.nick }));
  });
}

/** Екран для того, хто відкрив посилання-запрошення. */
function invite(code) {
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, `Кімната ${code}`),
    h('p', {}, "Впиши своє ім'я, щоб тебе впізнали на карті.")),
  h('div', { class: 'sub' }, h('label', { for: 'nick' }, "Твоє ім'я"), nickInput()),
  h('button', { class: 'go join', onclick: () => joinRoom(code) }, 'Увійти в кімнату'),
  h('button', { class: 'quiet', onclick: () => { forgetRoom(); menu(); } }, 'У меню')));
}

function enterRoom({ id, state }) {
  store.set('room', { id, code: state.code });
  window.history.replaceState(null, '', roomUrl(state.code));
  const { cfg } = state;
  const g = {
    cfg: modeConfig(cfg.mode, cfg.city), time: [60, 120].includes(cfg.time) ? cfg.time : 0,
    names: [], rounds: [], used: new Set(), next: null, screen: '', answered: -1, state,
  };
  game = g;
  g.room = watchRoom(id, (s) => { if (g === game) onRoom(s); }, (lost) => document.body.classList.toggle('offline', lost));
  onRoom(state);
}

function onRoom(state) {
  const g = game;
  if (!state) {
    g.room.stop();
    forgetRoom();
    game = null;
    show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, 'Кімнати вже немає'),
      h('p', {}, 'Кімнати живуть добу. Створи нову.')), h('button', { class: 'go', onclick: menu }, 'У меню')));
    return;
  }
  g.state = state;
  g.names = state.players.map((p) => p.name);
  g.me = state.players.findIndex((p) => p.n === state.me);
  g.host = g.me === 0; // якщо господар вийшов, ним стає наступний
  const playing = state.round > state.closed;
  const waiting = playing && (state.players[g.me].done || g.answered === state.rev);
  const roster = state.players.map((p) => `${p.n}${p.done ? '+' : ''}`).join();

  // Екран перемальовуємо, лише коли справді щось змінилось
  let screen;
  if (state.round === 0) screen = `lobby:${state.rev}:${roster}`;
  else if (waiting) screen = `wait:${state.rev}:${roster}`;
  else screen = `${playing ? 'play' : 'result'}:${state.rev}`;
  const locs = state.locs.map(safeLoc);
  if (locs.includes(null)) return;
  g.rounds = roundsFrom(state, locs);
  if (screen === g.screen) return;
  g.screen = screen;

  if (state.round === 0) { g.used.clear(); g.answered = -1; lobby(); return; }
  locs.forEach((l) => g.used.add(l.place.name));
  if (waiting) waitOthers();
  else if (playing) { if (g.host && state.round < ROUNDS) prepare(); turn(locs[state.round - 1], []); }
  else roundResult();
}

const dot = (i) => h('i', { style: `background:${COLORS[i]}` });

function lobby() {
  const g = game;
  const { code } = g.state;
  if (g.host && !g.next) prepare();
  const url = roomUrl(code);
  const share = h('button', { class: 'quiet', onclick: async () => {
    try {
      if (navigator.share) await navigator.share({ text: `Де ми? Заходь у кімнату ${code}`, url });
      else { await navigator.clipboard.writeText(url); share.textContent = 'Посилання скопійовано'; }
    } catch { /* людина закрила вікно */ }
  } }, 'Надіслати запрошення');
  const rules = g.time ? `${g.cfg.title}, ${g.time / 60} хв на відповідь.` : `${g.cfg.title}, без ліміту часу.`;
  show(h('main', { class: 'wait' }, h('div', { class: 'sign room' }, h('p', {}, 'Код кімнати'), h('h2', {}, code), h('p', {}, rules)),
    h('ul', { class: 'roster' }, g.names.map((n, i) => h('li', {}, dot(i), n, i === g.me && h('small', {}, 'це ти')))),
    g.host
      ? h('button', { class: 'go', disabled: g.names.length < 2, onclick: (e) => publishRound(1, e.target) }, g.names.length < 2 ? 'Чекаємо другого гравця' : 'Почати гру')
      : h('p', { class: 'hint', role: 'status' }, `Гру почне ${g.names[0]}.`),
    share, h('button', { class: 'quiet', onclick: quit }, 'Вийти з кімнати')));
}

/** Знаходить місце і відкриває раунд усім. Хто натиснув першим, той і вибрав. */
function publishRound(round, button) {
  const g = game;
  const { rev } = g.state;
  netAct(button, async () => {
    button.textContent = 'Шукаємо місце...';
    if (!g.next) prepare();
    let loc;
    try { loc = await g.next; } catch { throw new Error('Місце не знайшлося. Спробуй ще раз.'); } finally { g.next = null; }
    if (g !== game) return;
    const { lat, lng, kind, imageId, spare, photos, place } = loc;
    await g.room.act('round', { p_round: round, p_rev: rev, p_loc: { lat, lng, kind, imageId, spare, photos, place: { name: place.name, country: place.country } } });
  });
}

async function sendGuess({ at, km, points: score }) {
  const g = game;
  const { rev } = g.state;
  const args = { p_rev: rev, p_lat: at?.lat ?? null, p_lng: at?.lng ?? null, p_km: km, p_points: score };
  g.answered = rev;
  onRoom(g.state);
  // Мобільний інтернет може моргнути, тож пробуємо, поки відповідь не дійде
  while (g === game && g.state.rev === rev) {
    try { await g.room.act('guess', args); return; } catch { await new Promise((ok) => { setTimeout(ok, 2000); }); }
  }
}

function waitOthers() {
  const g = game;
  const { players, round } = g.state;
  const skip = h('button', { class: 'quiet', hidden: true, onclick: (e) => netAct(e.target, () => g.room.act('close', { p_round: round })) }, 'Не чекати інших');
  const id = setTimeout(() => { skip.hidden = false; }, 20000);
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, 'Мітка на місці'), h('p', { role: 'status' }, 'Чекаємо, поки відповідять усі.')),
    h('ul', { class: 'roster' }, players.map((p, i) => h('li', {}, dot(i), p.name, h('small', {}, p.done || i === g.me ? 'є відповідь' : 'ще думає')))), skip));
  cleanup.push(() => clearTimeout(id));
}

/** Після перезавантаження сторінки повертає в ту саму кімнату. */
async function boot() {
  const code = new URLSearchParams(location.search).get('room')?.toUpperCase();
  if (!SUPABASE_KEY || !code || !/^[A-Z]{4}$/.test(code)) { menu(); return; }
  const saved = store.get('room', null);
  if (saved?.code !== code) { invite(code); return; }
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, `Кімната ${code}`), h('p', { role: 'status' }, 'Повертаємось у гру...'))));
  try {
    enterRoom({ id: saved.id, state: await rpc('state', { p_id: saved.id }) });
  } catch (e) {
    if (e.code === 'NO_ROOM') { store.set('room', null); invite(code); return; }
    show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, "Немає зв'язку"), h('p', {}, e.message)),
      h('button', { class: 'go', onclick: boot }, 'Спробувати ще раз'), h('button', { class: 'quiet', onclick: () => { forgetRoom(); menu(); } }, 'У меню')));
  }
}

boot();
