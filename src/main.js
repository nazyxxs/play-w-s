import 'leaflet/dist/leaflet.css';
import 'mapillary-js/dist/mapillary.css';
import '@fontsource-variable/overpass';
import './style.css';
import L from 'leaflet';
import { distanceKm, formatKm, formatNumber, MAX_POINTS, points, ROUNDS, totals, wrapLng } from './logic.js';
import { modeConfig, UKRAINE } from './places.js';
import { findLocation, TOKEN } from './sources.js';

const app = document.getElementById('app');
const COLORS = ['#ffcb05', '#12a05c'];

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
  mode: 'world', city: 'Львів', duo: false, names: ['Гравець 1', 'Гравець 2'], time: 0,
  ...store.get('settings', {}),
};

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

function menu() {
  const save = () => store.set('settings', settings);
  const best = h('p', { class: 'best' });
  const cityRow = h('div', { class: 'sub' }, h('label', { for: 'city' }, 'Місто'),
    h('select', { id: 'city', onchange: (e) => { settings.city = e.target.value; update(); } },
      [...UKRAINE].sort((a, b) => a.name.localeCompare(b.name, 'uk'))
        .map((c) => h('option', { value: c.name, selected: c.name === settings.city }, c.name))));
  const namesRow = h('div', { class: 'sub names' }, [0, 1].map((i) => h('input', {
    type: 'text', maxLength: 16, value: settings.names[i], 'aria-label': `Ім'я гравця ${i + 1}`,
    oninput: (e) => { settings.names[i] = e.target.value; save(); },
  })));

  function update() {
    save();
    cityRow.hidden = settings.mode !== 'city';
    namesRow.hidden = !settings.duo;
    const record = store.get('best', {})[bestKey()];
    best.textContent = record ? `Рекорд тут: ${formatNumber(record)} з ${formatNumber(MAX_POINTS * ROUNDS)}` : '';
  }

  show(h('main', { class: 'menu' },
    h('header', { class: 'sign title' }, h('h1', {}, 'Де ми?'),
      h('p', {}, 'Роздивись місце навколо і познач його на карті.')),
    h('form', { onsubmit: (e) => { e.preventDefault(); startGame(); } },
      h('fieldset', {}, h('legend', {}, 'Куди їдемо'),
        choice('mode', [['world', 'Весь світ'], ['ukraine', 'Україна'], ['city', 'Одне місто']], settings.mode,
          (v) => { settings.mode = v; update(); }), cityRow),
      h('fieldset', {}, h('legend', {}, 'Хто грає'),
        choice('duo', [['1', 'Сам'], ['2', 'Удвох']], settings.duo ? '2' : '1',
          (v) => { settings.duo = v === '2'; update(); }), namesRow),
      h('fieldset', {}, h('legend', {}, 'Час на відповідь'),
        choice('time', [['0', 'Без ліміту'], ['60', '1 хв'], ['120', '2 хв']], String(settings.time),
          (v) => { settings.time = Number(v); update(); })),
      h('button', { class: 'go', type: 'submit' }, 'Поїхали'), best),
    h('footer', {}, TOKEN ? 'Панорами: Mapillary. ' : 'Фото: Wikimedia Commons. ', 'Зробив nazyxxs.')));
  update();
}

const bestKey = () => (settings.mode === 'city' ? `city:${settings.city}` : settings.mode);

// ---------- гра ----------

let game;

function startGame() {
  const names = settings.duo ? settings.names.map((n, i) => n.trim() || `Гравець ${i + 1}`) : ['Ти'];
  game = { cfg: modeConfig(settings.mode, settings.city), names, rounds: [], used: new Set(), next: null, key: bestKey() };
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

function quit() { game = null; menu(); }

function passPhone(loc, guesses) {
  show(h('main', { class: 'wait' }, h('div', { class: 'sign' }, h('h2', {}, `Черга: ${game.names[guesses.length]}`),
    h('p', {}, `${game.names[guesses.length - 1]}, твоя мітка збережена. Передай телефон і не підказуй.`)),
  h('button', { class: 'go', onclick: () => turn(loc, guesses) }, 'Почати мій хід')));
}

function turn(loc, guesses) {
  const g = game;
  const who = guesses.length;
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
      h('span', { class: 'plate' }, `${g.rounds.length + 1}/${ROUNDS}`, g.names.length > 1 && h('b', {}, g.names[who]), settings.time > 0 && timerEl),
      h('span', { class: 'bar-actions' },
        who === 0 && h('button', { class: 'plate', onclick: () => { prepare(); nextRound(); } }, 'Інше місце'),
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

  if (settings.time > 0) {
    const end = Date.now() + settings.time * 1000;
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
    const all = [...guesses, { at: guess, km, points: points(km, g.cfg.scale) }];
    if (all.length < g.names.length) { passPhone(loc, all); return; }
    g.rounds.push({ loc, guesses: all });
    roundResult();
  }
}

async function streetView(el, loc) {
  el.classList.add('street');
  let alive = true;
  cleanup.push(() => { alive = false; });
  const { Viewer, GraphDataProvider } = await import('mapillary-js');
  if (!alive) return;
  // mapillary-js 4.1.2 падає, якщо в панорами немає мініатюри 2048: підставляємо 1024
  const dataProvider = new GraphDataProvider({ accessToken: TOKEN });
  const getImages = dataProvider.getImages.bind(dataProvider);
  dataProvider.getImages = async (ids) => (await getImages(ids)).map((item) => {
    const { node } = item;
    if (node?.thumb && !node.thumb.url) node.thumb.url = node.thumb_2048_url ?? node.thumb_1024_url;
    return item;
  });
  const viewer = new Viewer({ dataProvider, container: el, component: { cover: false, sequence: false, zoom: false } });
  cleanup.push(() => viewer.remove());
  while (alive) {
    try {
      await viewer.moveTo(loc.imageId);
      return;
    } catch (e) {
      if (!alive || e?.name === 'CancelMapillaryError') return;
      const next = loc.spare.shift();
      if (!next) {
        el.append(h('p', { class: 'view-error' }, 'Панорама не відкрилась. Натисни "Інше місце".'));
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
  img.onerror = () => { if (!el.querySelector('.view-error')) el.append(h('p', { class: 'view-error' }, 'Фото не відкрилось. Натисни "Інше місце".')); };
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
    h('button', { class: 'go', onclick: last ? finalResult : nextRound }, last ? 'Показати підсумок' : 'Далі'),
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
  const record = top > (best[g.key] ?? 0);
  if (record) store.set('best', { ...best, [g.key]: top });
  const headline = !duo ? `${formatNumber(top)} балів` : sums[0] === sums[1] ? 'Нічия' : `Виграє ${g.names[sums.indexOf(top)]}`;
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
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Місце'), g.names.map((n) => h('th', {}, duo ? n : 'Бали')))),
      h('tbody', {}, g.rounds.map((r) => h('tr', {}, h('td', {}, r.loc.place.name),
        r.guesses.map((x) => h('td', {}, h('b', {}, formatNumber(x.points)), h('small', {}, formatKm(x.km))))))),
      h('tfoot', {}, h('tr', {}, h('td', {}, 'Разом'), sums.map((s) => h('td', {}, h('b', {}, formatNumber(s))))))),
    h('button', { class: 'go', onclick: startGame }, 'Грати ще раз'), share,
    h('button', { class: 'quiet', onclick: quit }, 'У меню')));
}

menu();
