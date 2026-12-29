import '@fontsource-variable/unbounded';
import '@fontsource-variable/onest';
import './style.css';
import { rpc, watch } from './api.js';
import { miniBoard } from './board.js';
import { ONLINE } from './config.js';
import { choice, h, onLeave, run, show, store, sureButton } from './dom.js';
import { other, replay, START } from './engine.js';
import { icon, star } from './icons.js';
import { lookButton } from './look.js';
import { play, unlock } from './sound.js';
import { stitches } from './stitch.js';
import { avatar, createTable, tool } from './table.js';

document.documentElement.style.setProperty('--stitch', stitches());
document.addEventListener('pointerdown', unlock);
document.addEventListener('keydown', unlock);

const COLOR = { w: 'Білі', b: 'Чорні' };
const WHY = {
  moves: 'Ходів більше немає.', repeat: 'Та сама позиція виникла тричі.', kings: '15 ходів поспіль лише дамками, без жодного удару.', agreed: 'Гравці домовились.',
};
const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;

let user = store.get('user'); // { token, nick }

// ---------- партія на одному екрані ----------

function localGame() {
  let moves = store.get('local', []);
  if (!replay(moves).valid) moves = [];
  const ui = createTable({ names: { w: 'Білі', b: 'Чорні' }, faces: false, onBack: home, onMove: (text) => { moves.push(text); update(true); } });
  const undo = tool('undo', 'Повернути хід', () => { moves.pop(); ui.reopen(); ui.rewind(); update(); });
  const again = sureButton('Спочатку', 'Точно?', restart, 'tool', icon('restart'));
  ui.tools.append(undo, again);

  function update(live = false) {
    store.set('local', moves);
    const game = replay(moves);
    ui.set(game, game.legal);
    undo.disabled = !moves.length;
    again.disabled = !moves.length;
    if (!game.result) { ui.say(`Ходять ${COLOR[game.side].toLowerCase()}`, game.legal[0].taken.length ? 'Треба бити' : ''); return; }
    const title = game.result === 'd' ? 'Нічия' : `Перемогли ${COLOR[game.result].toLowerCase()}`;
    ui.say(title);
    if (live) ui.finish({ title, text: WHY[game.reason], mood: game.result === 'd' ? 'draw' : 'win', actions: h('button', { class: 'go', type: 'button', onclick: restart }, 'Нова партія') });
  }
  function restart() { moves = []; ui.reopen(); ui.rewind(); update(); play('start'); }
  show(ui.root);
  update();
}

// ---------- вхід і акаунт ----------

const inviteCode = () => new URLSearchParams(location.search).get('game')?.toUpperCase().match(/^[A-Z]{5}$/)?.[0] ?? null;
const gameUrl = (code) => `${location.origin}${location.pathname}?game=${code}`;
const clearUrl = () => window.history.replaceState(null, '', location.pathname);

function signOut() {
  if (user) rpc('logout', { p_token: user.token }).catch(() => {});
  user = null;
  store.set('user', null);
  home();
}

/** Сеанс закінчився (наприклад, змінили пароль): просимо увійти ще раз. */
function expired(e) {
  if (e.code !== 'AUTH') return false;
  user = null;
  store.set('user', null);
  guest();
  return true;
}

const page = (cls, ...kids) => h('main', { class: `page ${cls}` }, ...kids);
const bar = (...right) => h('header', { class: 'bar' }, h('h1', {}, h('span', { class: 'logo' }, star()), 'Шашки'), ...right, lookButton());
const localButton = (cls) => h('button', { class: cls, type: 'button', onclick: localGame }, icon('two'), store.get('local', []).length ? 'Продовжити на одному екрані' : 'Грати на одному екрані');
const footer = () => h('footer', {}, 'Зробив nazyxxs');
// Позиція з партії для вітальної дошки
const SHOWCASE = ['c3-d4', 'f6-g5', 'b2-c3', 'g5-h4', 'c3-b4', 'b6-a5', 'd4-c5', 'a5:c3', 'd2:b4', 'd6-e5', 'e3-d4'];
const showcase = () => miniBoard(replay(SHOWCASE).board, false);

function guest() {
  let mode = store.get('known') ? 'login' : 'register';
  const nick = h('input', { id: 'nick', name: 'username', type: 'text', maxLength: 16, required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: false });
  const pass = h('input', { id: 'pass', name: 'password', type: 'password', minLength: 6, maxLength: 72, required: true });
  const hint = h('p', { class: 'hint' });
  const submit = h('button', { class: 'go', type: 'submit' });
  function update() {
    const fresh = mode === 'register';
    pass.autocomplete = fresh ? 'new-password' : 'current-password';
    submit.textContent = fresh ? 'Створити акаунт' : 'Увійти';
    hint.textContent = fresh ? 'Щонайменше 6 символів. Запиши пароль: листа для відновлення не буде.' : '';
    form.querySelector('.error')?.remove();
  }
  const form = h('form', { class: 'card', 'data-errors': '', onsubmit: (e) => {
    e.preventDefault();
    run(submit, async () => {
      user = await rpc(mode, { p_nick: nick.value, p_pass: pass.value });
      store.set('user', user);
      store.set('known', true);
      start();
    });
  } },
  choice('mode', [['login', 'Маю акаунт'], ['register', 'Новий гравець']], mode, (v) => { mode = v; update(); }),
  h('label', { class: 'field' }, 'Нік', nick), h('label', { class: 'field' }, 'Пароль', pass), hint, submit);
  update();
  show(page('welcome', bar(), h('div', { class: 'hero wide' }, showcase()),
    h('div', { class: 'col' }, h('p', { class: 'lead' }, inviteCode() ? 'Тебе запросили на партію. Увійди, щоб почати.' : 'Грай онлайн, кожен зі свого телефона.'), form, localButton('plain')), footer()));
}

// ---------- головна ----------

function home() {
  clearUrl();
  if (!ONLINE) { show(page('welcome', bar(), h('div', { class: 'hero' }, showcase()), h('div', { class: 'col' }, h('p', { class: 'lead' }, 'Двоє гравців, одна дошка.'), localButton('go')), footer())); return; }
  if (!user) { guest(); return; }

  const active = h('section', { class: 'active' });
  const score = h('section');
  const past = h('section');
  const quick = h('div', { class: 'quick' });
  const rival = h('input', { id: 'rival', type: 'text', maxLength: 16, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'Наприклад, Влад', value: store.get('rival', ''), oninput: () => pickQuick() });
  let side = 'any';
  const create = (button, nick) => run(button, async () => {
    const g = await rpc('create', { p_token: user.token, p_rival: nick, p_side: side });
    if (nick) store.set('rival', nick);
    onlineGame(g);
  });
  const submit = h('button', { class: 'go', type: 'submit' }, 'Почати партію');
  const invite = h('button', { class: 'plain', type: 'button', onclick: () => create(invite, '') }, icon('link'), 'Запросити посиланням');
  const offline = h('p', { class: 'error', hidden: true }, "Немає зв'язку. Пробуємо знову...");
  const pickQuick = () => [...quick.children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.nick.toLowerCase() === rival.value.trim().toLowerCase())));
  const sides = choice('side', [['w', 'Білі'], ['any', 'Як випаде'], ['b', 'Чорні']], side, (v) => { side = v; });
  sides.classList.add('sides');

  show(page('home', bar(h('span', { class: 'me' }, avatar(user.nick), h('b', {}, user.nick))), offline,
    h('div', { class: 'col' }, active,
      h('form', { class: 'card', 'data-errors': '', onsubmit: (e) => {
        e.preventDefault();
        if (rival.value.trim()) create(submit, rival.value.trim()); else rival.focus();
      } }, h('h2', {}, 'Нова партія'), h('label', { class: 'field' }, 'Нік суперника', rival), quick, sides, submit, invite)),
    h('div', { class: 'col' }, score, past, localButton('plain'), sureButton('Вийти з акаунта', 'Точно вийти?', signOut)), footer()));

  const open = (g) => (e) => run(e.currentTarget, async () => onlineGame(await rpc('game', { p_token: user.token, p_id: g.id }).catch((err) => { if (!expired(err)) throw err; })));
  const mine = (g) => g.status === 'play' && (g.count % 2 ? 'b' : 'w') === g.me;

  // Для міні-дошок потрібні самі ходи: беремо їх окремо і лише коли партія змінилась
  const boards = new Map();
  function thumb(g) {
    const key = `${g.id}:${g.count}`;
    const slot = h('span', { class: 'thumb' }, miniBoard(boards.get(key) ?? START, g.me === 'b'));
    if (!boards.has(key) && g.count) {
      rpc('game', { p_token: user.token, p_id: g.id }).then((full) => {
        boards.set(key, replay(full.moves).board);
        slot.replaceChildren(miniBoard(boards.get(key), g.me === 'b'));
      }).catch(() => {});
    }
    return slot;
  }
  const card = (g) => h('li', {}, h('button', { type: 'button', class: mine(g) ? 'match mine' : 'match', onclick: open(g) }, thumb(g),
    h('span', { class: 'match-text' }, h('b', {}, g.rival ?? 'За посиланням'), h('span', { class: 'pill' }, g.status === 'wait' ? 'чекає на суперника' : mine(g) ? 'твій хід' : 'ходить суперник'))));
  const verdict = (g) => (g.result === 'd' ? ['draw', 'нічия'] : g.result === g.me ? ['win', 'перемога'] : ['lose', 'поразка']);
  const row = (g) => h('li', {}, h('button', { type: 'button', class: 'row', onclick: open(g) }, h('i', { class: `mark ${verdict(g)[0]}` }), h('b', {}, g.rival ?? '-'), h('span', {}, verdict(g)[1])));
  const tally = (r) => h('li', { class: 'tally' }, avatar(r.nick), h('div', {}, h('b', {}, r.nick),
    h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { class: 'win', style: `flex:${r.won}` }), h('i', { class: 'draw', style: `flex:${r.drawn}` }), h('i', { class: 'lose', style: `flex:${r.lost}` })),
    h('small', {}, `${plural(r.won, 'перемога', 'перемоги', 'перемог')}, ${plural(r.drawn, 'нічия', 'нічиї', 'нічиїх')}, ${plural(r.lost, 'поразка', 'поразки', 'поразок')}`)), h('strong', {}, `${r.won}:${r.lost}`));

  let shown = '';
  const w = watch(() => rpc('home', { p_token: user.token }), 4000, (d) => {
    offline.hidden = true;
    const waiting = d.active.filter(mine).length;
    document.title = waiting ? `(${waiting}) Твій хід - Шашки` : 'Шашки';
    if (JSON.stringify(d) === shown) return;
    shown = JSON.stringify(d);
    const order = [...d.active].sort((a, b) => mine(b) - mine(a));
    active.replaceChildren(...(order.length ? [h('h2', {}, 'Зараз граєш'), h('ul', { class: 'matches' }, order.map(card))] : []));
    quick.replaceChildren(...d.rivals.slice(0, 4).map((r) => h('button', { type: 'button', dataset: { nick: r.nick }, onclick: () => { rival.value = r.nick; pickQuick(); } }, avatar(r.nick), r.nick)));
    pickQuick();
    const played = d.rivals.filter((r) => r.won + r.lost + r.drawn);
    score.replaceChildren(...(played.length ? [h('h2', {}, 'Рахунок'), h('ul', {}, played.map(tally))] : []));
    past.replaceChildren(...(d.over.length ? [h('h2', {}, 'Зіграні партії'), h('ul', { class: 'rows' }, d.over.map(row))] : []));
  }, (e) => { if (!expired(e)) offline.hidden = false; });
  onLeave(w.stop);
}

// ---------- онлайн-партія ----------

function onlineGame(first) {
  if (!first) return;
  window.history.replaceState(null, '', gameUrl(first.code));
  if (first.status === 'wait') { waitRival(first); return; }

  const { id, me } = first;
  const rival = me === 'w' ? first.black : first.white;
  const act = (action) => (button) => run(button, async () => {
    const next = await rpc('act', { p_token: user.token, p_id: id, p_action: action });
    if (action === 'rematch') { onlineGame(next); play('start'); } else w.accept(next);
  });
  const button = (cls, text, action) => { const b = h('button', { class: cls, type: 'button', onclick: () => act(action)(b) }, text); return b; };

  let s = first;
  let pending = null; // мій хід, який ще летить на сервер
  let offline = false;
  let shown = '';
  let live = first.status === 'play'; // результат показуємо вікном, лише якщо партія закінчилась при нас
  const ui = createTable({ flip: me === 'b', names: { w: first.white, b: first.black }, thinking: other(me), onMove: send, onBack: home });
  const draw = tool('half', 'Нічия', () => act('draw')(draw));
  const resign = sureButton('Здатися', 'Точно?', act('resign'), 'tool', icon('flag'));

  async function send(text) {
    const count = s.moves.length;
    pending = [...s.moves, text];
    const after = replay(pending);
    update();
    while (pending && ui.root.isConnected) {
      try {
        const next = await rpc('move', { p_token: user.token, p_id: id, p_count: count, p_move: text, p_result: after.result, p_reason: after.reason });
        pending = null;
        offline = false;
        w.accept(next);
        return;
      } catch (e) {
        if (expired(e)) return;
        if (e.code !== 'NET') { pending = null; ui.rewind(); update(); return; }
        offline = true;
        update();
        await new Promise((ok) => { setTimeout(ok, 2000); }); // мобільний інтернет моргнув - пробуємо ще
      }
    }
  }

  function headline(game) {
    if (!game.valid) return ['Партія зупинилась', 'Прийшов хід, якого немає в правилах'];
    if (s.status === 'over') {
      const why = s.reason === 'resign' ? (s.result === me ? `${rival} здається.` : 'Ти здаєшся.') : WHY[s.reason] ?? '';
      return [s.result === 'd' ? 'Нічия' : s.result === me ? 'Ти переміг!' : `Переміг ${rival}`, why];
    }
    if (offline) return ["Немає зв'язку", 'Пробуємо знову...'];
    if (s.draw_by === other(me)) return ['Нічия?', `${rival} пропонує`];
    const wait = s.draw_by === me ? 'Нічию запропоновано' : '';
    if (game.side !== me || pending) return [`Ходить ${rival}`, wait];
    return ['Твій хід', game.legal[0]?.taken.length ? 'Треба бити' : wait];
  }

  function update() {
    const key = JSON.stringify([s.rev, s.rematch, pending, offline]);
    if (key === shown) return;
    shown = key;
    const game = replay(pending ?? s.moves);
    const over = s.status === 'over';
    game.over = over;
    const myTurn = game.valid && !over && !pending && game.side === me;
    ui.set(game, myTurn ? game.legal : []);
    const [strong, text] = headline(game);
    ui.say(strong, text);
    document.title = myTurn ? 'Твій хід - Шашки' : 'Шашки';
    const rematch = () => button('go', s.rematch ? 'Перейти до реваншу' : 'Реванш', 'rematch');
    draw.disabled = Boolean(s.draw_by) || s.moves.length < 2;
    ui.tools.replaceChildren(...(over ? [rematch()] : [draw, resign]));
    ui.extra.replaceChildren(...(!over && s.draw_by === other(me) ? [h('p', {}, `${rival} пропонує нічию`), h('div', { class: 'pair' }, button('go', 'Погодитись', 'draw'), button('plain', 'Грати далі', 'decline'))] : []));
    if (over && live) {
      live = false;
      ui.finish({ title: strong, text, mood: s.result === 'd' ? 'draw' : s.result === me ? 'win' : 'lose', actions: rematch() });
    }
  }

  show(ui.root);
  update();
  const w = watch(() => rpc('game', { p_token: user.token, p_id: id }), 1500, (next) => {
    offline = false;
    if (pending && next.moves.length < pending.length && next.status === 'play') { update(); return; } // мій хід ще не дійшов
    if (next.rev < s.rev) return;
    if (next.moves.length > s.moves.length && next.moves.length % 2 === (me === 'w' ? 0 : 1)) navigator.vibrate?.(40);
    pending = null;
    s = next;
    update();
  }, (e) => { if (!expired(e)) { offline = true; update(); } });
  onLeave(w.stop);
}

function waitRival(first) {
  const url = gameUrl(first.code);
  const label = h('span', {}, 'Надіслати посилання');
  const share = h('button', { class: 'go', type: 'button', onclick: async () => {
    try {
      if (navigator.share) await navigator.share({ text: `${user.nick} кличе тебе зіграти в шашки`, url });
      else { await navigator.clipboard.writeText(url); label.textContent = 'Посилання скопійовано'; }
    } catch { /* людина закрила вікно */ }
  } }, icon('link'), label);
  show(page('welcome', bar(), h('div', { class: 'hero' }, miniBoard(START, first.me === 'b')),
    h('div', { class: 'col' }, h('div', { class: 'card', 'data-errors': '' }, h('h2', {}, 'Чекаємо суперника'),
      h('p', {}, `Надішли посилання. Партія почнеться, коли суперник його відкриє. Твої шашки: ${COLOR[first.me].toLowerCase()}.`),
      h('p', { class: 'link' }, url), share,
      h('button', { class: 'plain', type: 'button', onclick: home }, 'У меню'),
      sureButton('Скасувати партію', 'Точно скасувати?', (b) => run(b, async () => { await rpc('act', { p_token: user.token, p_id: first.id, p_action: 'cancel' }); home(); })))), footer()));
  const w = watch(() => rpc('game', { p_token: user.token, p_id: first.id }), 1500,
    (s) => { if (s.status !== 'wait') { onlineGame(s); play('start'); } }, (e) => { if (!expired(e) && e.code === 'NO_GAME') home(); });
  onLeave(w.stop);
}

/** Відкриває партію з посилання або головну. */
async function start() {
  const code = ONLINE && inviteCode();
  if (!code) { home(); return; }
  if (!user) { guest(); return; }
  show(page('welcome', bar(), h('p', { class: 'lead', role: 'status' }, 'Відкриваємо партію...')));
  try { onlineGame(await rpc('join', { p_token: user.token, p_code: code })); } catch (e) {
    if (expired(e)) return;
    show(page('welcome', bar(), h('div', { class: 'col' }, h('p', { class: 'lead' }, e.message),
      e.code === 'NET' && h('button', { class: 'go', type: 'button', onclick: start }, 'Спробувати ще раз'),
      h('button', { class: 'plain', type: 'button', onclick: home }, 'У меню'))));
  }
}

start();
