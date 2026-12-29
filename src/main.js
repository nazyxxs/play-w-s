import '@fontsource-variable/unbounded';
import '@fontsource-variable/onest';
import './style.css';
import { rpc, watch } from './api.js';
import { createBoard } from './board.js';
import { ONLINE } from './config.js';
import { choice, h, onLeave, run, show, store, sureButton } from './dom.js';
import { other, replay, sideOf } from './engine.js';
import { stitches } from './stitch.js';

document.documentElement.style.setProperty('--stitch', stitches());

const COLOR = { w: 'Білі', b: 'Чорні' };
const WHY = {
  moves: 'Ходів більше немає.', repeat: 'Та сама позиція виникла тричі.', kings: '15 ходів поспіль лише дамками, без жодного удару.', agreed: 'Гравці домовились.',
};
const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`;

let user = store.get('user'); // { token, nick }

// ---------- спільне для всіх партій ----------

function layout({ flip, onMove, top, bottom }) {
  const view = createBoard({ flip, onMove });
  const plate = (side, name) => {
    const count = h('small');
    const el = h('div', { class: 'player' }, h('i', { class: side === 'w' ? 'chip white' : 'chip black' }), h('b', {}, name), count);
    return { el, side, count };
  };
  const plates = [plate(flip ? 'w' : 'b', top), plate(flip ? 'b' : 'w', bottom)];
  const status = h('p', { class: 'status', role: 'status' });
  const actions = h('div', { class: 'actions', 'data-errors': '' });
  const root = h('main', { class: 'game' },
    h('div', { class: 'table' }, plates[0].el, view.el, plates[1].el),
    h('div', { class: 'side' }, status, actions));

  let shownMoves = null;
  /** Показує партію на ході ply. Анімує, якщо додався рівно один новий хід, якого гравець ще не бачив. */
  function render(game, { legal = [], ply = game.boards.length - 1, seen = false } = {}) {
    const board = game.boards[ply];
    view.set({
      board, legal, last: game.played[ply - 1] ?? null, before: game.boards[ply - 1],
      animate: !seen && shownMoves !== null && ply === shownMoves + 1,
    });
    shownMoves = ply;
    plates.forEach((p) => {
      const lost = 12 - [...board].filter((c) => sideOf(c) === other(p.side)).length;
      p.count.textContent = lost ? `побито ${lost}` : '';
      p.el.classList.toggle('turn', !game.result && !game.over && game.side === p.side);
    });
  }
  return { root, status, actions, render, note: (n) => { shownMoves = n; } };
}

/** Кнопки для перегляду закінченої партії хід за ходом. */
function stepper(game, ui) {
  let ply = game.boards.length - 1;
  const label = h('span', {});
  const go = (n) => {
    ply = Math.max(0, Math.min(game.boards.length - 1, n));
    ui.render(game, { ply });
    label.textContent = `Хід ${ply} з ${game.boards.length - 1}`;
    back.disabled = ply === 0;
    forth.disabled = ply === game.boards.length - 1;
  };
  const back = h('button', { type: 'button', onclick: () => go(ply - 1), 'aria-label': 'Попередній хід' }, 'Назад');
  const forth = h('button', { type: 'button', onclick: () => go(ply + 1), 'aria-label': 'Наступний хід' }, 'Вперед');
  go(ply);
  return h('div', { class: 'stepper' }, back, label, forth);
}

// ---------- партія на одному екрані ----------

function localGame() {
  let moves = store.get('local', []);
  if (!replay(moves).valid) moves = [];
  const ui = layout({ flip: false, top: 'Чорні', bottom: 'Білі', onMove: (text) => { moves.push(text); update(true); } });

  function update(seen = false) {
    store.set('local', moves);
    const game = replay(moves);
    ui.render(game, { legal: game.legal, seen });
    ui.status.replaceChildren(...(game.result
      ? [h('strong', {}, game.result === 'd' ? 'Нічия' : `Перемогли ${COLOR[game.result].toLowerCase()}`), ` ${WHY[game.reason]}`]
      : [h('strong', {}, `Ходять ${COLOR[game.side].toLowerCase()}`), game.legal[0].taken.length ? ' Треба бити.' : '']));
    ui.actions.replaceChildren(
      game.result ? h('button', { class: 'go', type: 'button', onclick: restart }, 'Нова партія') : '',
      game.result ? '' : h('button', { class: 'plain', type: 'button', disabled: !moves.length, onclick: () => { moves.pop(); update(); } }, 'Повернути хід'),
      game.result || !moves.length ? '' : sureButton('Почати спочатку', 'Точно почати спочатку?', restart),
      h('button', { class: 'quiet', type: 'button', onclick: home }, 'У меню'));
  }
  function restart() { moves = []; update(); }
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

const title = (text) => h('header', { class: 'title' }, h('h1', {}, 'Шашки'), h('p', {}, text));
const localButton = (cls) => h('button', { class: cls, type: 'button', onclick: localGame }, store.get('local', []).length ? 'Продовжити на одному екрані' : 'Грати на одному екрані');
const footer = () => h('footer', {}, 'Зробив nazyxxs.');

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
  const form = h('form', { 'data-errors': '', onsubmit: (e) => {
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
  show(h('main', { class: 'page' },
    title(inviteCode() ? 'Тебе запросили на партію. Увійди, щоб почати.' : 'Грай онлайн, кожен зі свого телефона.'),
    form, localButton('plain'), footer()));
}

// ---------- головна ----------

function home() {
  clearUrl();
  if (!ONLINE) {
    show(h('main', { class: 'page' }, title('Двоє гравців, одна дошка.'), localButton('go'), footer()));
    return;
  }
  if (!user) { guest(); return; }

  const active = h('section');
  const score = h('section');
  const past = h('section');
  const names = h('datalist', { id: 'rivals' });
  const rival = h('input', { id: 'rival', type: 'text', maxLength: 16, autocomplete: 'off', autocapitalize: 'none', spellcheck: false, value: store.get('rival', '') });
  rival.setAttribute('list', 'rivals');
  let side = 'any';
  const create = (button, nick) => run(button, async () => {
    const g = await rpc('create', { p_token: user.token, p_rival: nick, p_side: side });
    if (nick) store.set('rival', nick);
    onlineGame(g);
  });
  const submit = h('button', { class: 'go', type: 'submit' }, 'Почати партію');
  const invite = h('button', { class: 'quiet', type: 'button', onclick: () => create(invite, '') }, 'Запросити посиланням');
  const offline = h('p', { class: 'error', hidden: true }, "Немає зв'язку. Пробуємо знову...");

  show(h('main', { class: 'page' }, title(`Привіт, ${user.nick}!`), offline, active,
    h('form', { 'data-errors': '', onsubmit: (e) => {
      e.preventDefault();
      if (rival.value.trim()) create(submit, rival.value.trim()); else rival.focus();
    } },
    h('h2', {}, 'Нова партія'), h('label', { class: 'field' }, 'Нік суперника', rival), names,
    choice('side', [['any', 'Як випаде'], ['w', 'Я білими'], ['b', 'Я чорними']], side, (v) => { side = v; }), submit, invite),
    score, past, localButton('plain'), sureButton('Вийти з акаунта', 'Точно вийти?', signOut), footer()));

  const open = (g) => (e) => run(e.currentTarget, async () => onlineGame(await rpc('game', { p_token: user.token, p_id: g.id }).catch((err) => { if (!expired(err)) throw err; })));
  const state = (g) => {
    if (g.status === 'wait') return 'чекає на суперника';
    if (g.status === 'over') return g.result === 'd' ? 'нічия' : g.result === g.me ? 'перемога' : 'поразка';
    return (g.count % 2 ? 'b' : 'w') === g.me ? 'твій хід' : 'ходить суперник';
  };
  const row = (g) => h('li', {}, h('button', { type: 'button', class: state(g) === 'твій хід' ? 'row mine' : 'row', onclick: open(g) },
    h('i', { class: g.me === 'w' ? 'chip white' : 'chip black' }), h('b', {}, g.rival ?? 'За посиланням'), h('span', {}, state(g))));

  let shown = '';
  const w = watch(() => rpc('home', { p_token: user.token }), 4000, (d) => {
    offline.hidden = true;
    const waiting = d.active.filter((g) => state(g) === 'твій хід').length;
    document.title = waiting ? `(${waiting}) Твій хід - Шашки` : 'Шашки';
    if (JSON.stringify(d) === shown) return;
    shown = JSON.stringify(d);
    active.replaceChildren(...(d.active.length ? [h('h2', {}, 'Зараз граєш'), h('ul', { class: 'rows' }, d.active.map(row))] : []));
    names.replaceChildren(...d.rivals.map((r) => h('option', { value: r.nick })));
    const played = d.rivals.filter((r) => r.won + r.lost + r.drawn);
    score.replaceChildren(...(played.length ? [h('h2', {}, 'Рахунок'), h('ul', { class: 'score' }, played.map((r) => h('li', {},
      h('b', {}, r.nick), h('strong', {}, `${r.won} : ${r.lost}`), h('small', {}, r.drawn ? plural(r.drawn, 'нічия', 'нічиї', 'нічиїх') : ''))))] : []));
    past.replaceChildren(...(d.over.length ? [h('details', {}, h('summary', {}, 'Зіграні партії'), h('ul', { class: 'rows' }, d.over.map(row)))] : []));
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
    const s = await rpc('act', { p_token: user.token, p_id: id, p_action: action });
    if (action === 'rematch') onlineGame(s); else w.accept(s);
  });
  const button = (cls, text, action) => { const b = h('button', { class: cls, type: 'button', onclick: () => act(action)(b) }, text); return b; };

  let s = first;
  let pending = null; // мій хід, який ще летить на сервер
  let offline = false;
  let shown = '';
  const ui = layout({ flip: me === 'b', top: rival, bottom: user.nick, onMove: send });

  async function send(text) {
    const count = s.moves.length;
    pending = [...s.moves, text];
    const after = replay(pending);
    ui.note(pending.length);
    update();
    while (pending && root.isConnected) {
      try {
        const next = await rpc('move', { p_token: user.token, p_id: id, p_count: count, p_move: text, p_result: after.result, p_reason: after.reason });
        pending = null;
        offline = false;
        w.accept(next);
        return;
      } catch (e) {
        if (expired(e)) return;
        if (e.code !== 'NET') { pending = null; update(); return; }
        offline = true;
        update();
        await new Promise((ok) => { setTimeout(ok, 2000); }); // мобільний інтернет моргнув - пробуємо ще
      }
    }
  }

  function headline(game) {
    if (!game.valid) return ['Партія зупинилась', 'Прийшов хід, якого немає в правилах.'];
    if (s.status === 'over') {
      const why = s.reason === 'resign' ? (s.result === me ? `${rival} здається.` : 'Ти здаєшся.') : WHY[s.reason] ?? '';
      return [s.result === 'd' ? 'Нічия' : s.result === me ? 'Ти переміг!' : `Переміг ${rival}`, why];
    }
    if (offline) return ["Немає зв'язку", 'Пробуємо знову...'];
    if (s.draw_by === other(me)) return [`${rival} пропонує нічию`, ''];
    const wait = s.draw_by === me ? 'Нічию запропоновано.' : '';
    if (game.side !== me || pending) return [`Ходить ${rival}`, wait];
    return ['Твій хід', game.legal[0]?.taken.length ? 'Треба бити.' : wait];
  }

  function update() {
    const key = JSON.stringify([s.rev, s.rematch, pending, offline]);
    if (key === shown) return;
    shown = key;
    const game = replay(pending ?? s.moves);
    const over = s.status === 'over';
    game.over = over;
    const myTurn = game.valid && !over && !pending && game.side === me;
    ui.render(game, { legal: myTurn ? game.legal : [] });
    const [strong, text] = headline(game);
    ui.status.replaceChildren(h('strong', {}, strong), text ? ` ${text}` : '');
    document.title = myTurn ? 'Твій хід - Шашки' : 'Шашки';
    const menu = h('button', { class: 'quiet', type: 'button', onclick: home }, 'У меню');
    if (over) {
      ui.actions.replaceChildren(stepper(game, ui), button('go', s.rematch ? 'Перейти до реваншу' : 'Реванш', 'rematch'), menu);
    } else {
      ui.actions.replaceChildren(
        s.draw_by === other(me) ? h('div', { class: 'pair' }, button('go', 'Погодитись', 'draw'), button('plain', 'Грати далі', 'decline')) : '',
        !s.draw_by && s.moves.length > 1 ? button('quiet', 'Запропонувати нічию', 'draw') : '',
        sureButton('Здатися', 'Точно здатися?', act('resign')), menu);
    }
  }

  const { root } = ui;
  show(root);
  update();
  const w = watch(() => rpc('game', { p_token: user.token, p_id: id }), 1500, (next) => {
    offline = false;
    if (pending && next.moves.length < pending.length && next.status === 'play') { update(); return; } // мій хід ще не дійшов
    if (next.rev < s.rev) return;
    if (next.moves.length > s.moves.length && next.moves.length % 2 === (me === 'w' ? 0 : 1)) navigator.vibrate?.(60);
    pending = null;
    s = next;
    update();
  }, (e) => { if (!expired(e)) { offline = true; update(); } });
  onLeave(w.stop);
}

function waitRival(first) {
  const url = gameUrl(first.code);
  const share = h('button', { class: 'go', type: 'button', onclick: async () => {
    try {
      if (navigator.share) await navigator.share({ text: `${user.nick} кличе тебе зіграти в шашки`, url });
      else { await navigator.clipboard.writeText(url); share.textContent = 'Посилання скопійовано'; }
    } catch { /* людина закрила вікно */ }
  } }, 'Надіслати посилання');
  show(h('main', { class: 'page' }, title('Надішли посилання супернику. Партія почнеться, коли він його відкриє.'),
    h('p', { class: 'link' }, url), share, h('p', { class: 'hint', role: 'status' }, `Твої шашки: ${COLOR[first.me].toLowerCase()}. Чекаємо...`),
    h('div', { 'data-errors': '' }, sureButton('Скасувати партію', 'Точно скасувати?', (b) => run(b, async () => { await rpc('act', { p_token: user.token, p_id: first.id, p_action: 'cancel' }); home(); })),
      h('button', { class: 'quiet', type: 'button', onclick: home }, 'У меню'))));
  const w = watch(() => rpc('game', { p_token: user.token, p_id: first.id }), 1500,
    (s) => { if (s.status !== 'wait') onlineGame(s); }, (e) => { if (!expired(e) && e.code === 'NO_GAME') home(); });
  onLeave(w.stop);
}

/** Відкриває партію з посилання або головну. */
async function start() {
  const code = ONLINE && inviteCode();
  if (!code) { home(); return; }
  if (!user) { guest(); return; }
  show(h('main', { class: 'page' }, title('Відкриваємо партію...')));
  try { onlineGame(await rpc('join', { p_token: user.token, p_code: code })); } catch (e) {
    if (expired(e)) return;
    show(h('main', { class: 'page' }, title(e.message),
      e.code === 'NET' && h('button', { class: 'go', type: 'button', onclick: start }, 'Спробувати ще раз'),
      h('button', { class: 'plain', type: 'button', onclick: home }, 'У меню')));
  }
}

start();
