import { applyMove, isKing, moveText, sideOf, squareName } from './engine.js';
import { h } from './dom.js';
import { star } from './icons.js';

const NAMES = { w: 'біла шашка', b: 'чорна шашка', W: 'біла дамка', B: 'чорна дамка' };
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const STEP = 170; // мс на один відрізок шляху

/** Дошка: шашку можна перетягнути або торкнутись її, а потім клітинки. flip - чорні внизу. */
export function createBoard({ flip = false, onMove }) {
  const at = (sq) => (flip ? 63 - sq : sq);
  const layer = h('div', { class: 'pieces', 'aria-hidden': 'true' });
  const cells = Array.from({ length: 64 }, (_, i) => {
    const sq = at(i);
    const name = squareName(sq);
    const marks = [i % 8 === 0 && h('small', { class: 'rank' }, name[1]), i > 55 && h('small', { class: 'file' }, name[0])];
    if (((sq >> 3) + (sq & 7)) % 2 === 0) return h('span', { class: 'cell' }, marks);
    // Дотик і мишу обробляє вся дошка, сюди доходить лише клавіатура
    return h('button', { type: 'button', class: 'cell dark', dataset: { sq: name }, onclick: (e) => { if (e.detail === 0) tap(sq); } }, marks);
  });
  const cell = (sq) => cells[at(sq)];
  const el = h('div', { class: 'board', role: 'group', 'aria-label': 'Дошка', onpointerdown: down, onpointermove: move, onpointerup: up, onpointercancel: cancel }, cells, layer);

  let board = '';
  let legal = [];
  let path = [];
  let pieces = new Map();
  let drag = null;

  const place = (sq) => `translate(${(at(sq) & 7) * 100}%, ${(at(sq) >> 3) * 100}%)`;
  const optionsFor = (p) => legal.filter((m) => p.every((sq, i) => m.path[i] === sq));

  function pieceEl(kind, sq) {
    const p = h('div', { class: `piece ${sideOf(kind) === 'w' ? 'white' : 'black'}` }, h('i', {}, isKing(kind) && star()));
    p.style.transform = place(sq);
    return p;
  }

  function build() {
    pieces = new Map();
    for (let sq = 0; sq < 64; sq += 1) if (board[sq] !== '.') pieces.set(sq, pieceEl(board[sq], sq));
    layer.replaceChildren(...pieces.values());
  }

  /** Підсвічує клітинки й ставить фігуру туди, куди гравець її вже довів. */
  function mark() {
    const options = path.length ? optionsFor(path) : [];
    const eaten = path.length > 1 ? options[0].taken.slice(0, path.length - 1) : [];
    pieces.forEach((p, sq) => {
      p.style.transform = place(sq === path[0] ? path.at(-1) : sq);
      p.classList.toggle('eaten', eaten.includes(sq));
      p.classList.toggle('held', sq === path[0]);
    });
    const starts = new Set(legal.map((m) => m.path[0]));
    const hitting = legal[0]?.taken.length > 0;
    for (let sq = 0; sq < 64; sq += 1) {
      const c = cell(sq);
      if (c.tagName !== 'BUTTON') continue;
      const target = options.some((m) => m.path[path.length] === sq);
      const own = starts.has(sq);
      c.classList.toggle('from', path.length > 0 && sq === path.at(-1));
      c.classList.toggle('target', target);
      c.classList.toggle('grab', (own && path.length < 2) || (path.length > 0 && sq === path.at(-1)));
      c.classList.toggle('must', own && hitting && !path.length);
      c.setAttribute('aria-disabled', String(!legal.length));
      c.tabIndex = own || target ? 0 : -1;
      const kind = board[sq];
      c.setAttribute('aria-label', `${squareName(sq)}${kind === '.' ? '' : `, ${NAMES[kind]}`}${target ? ', сюди можна піти' : ''}`);
    }
  }

  /** Крок на клітинку sq. dropped - фігуру туди вже перетягнули. */
  function stepTo(sq, dropped = false) {
    if (!path.length) return false;
    const options = optionsFor(path);
    const next = [...path, sq];
    const done = options.find((m) => m.path.length === next.length && m.path.at(-1) === sq);
    if (done) { finish(done, dropped ? next.length - 1 : path.length - 1); return true; }
    if (options.some((m) => m.path[path.length] === sq)) { path = next; mark(); return true; }
    // Одразу вибрали кінцеву клітинку довгого удару
    const direct = options.filter((m) => m.path.at(-1) === sq);
    if (direct.length === 1) { finish(direct[0], dropped ? direct[0].path.length - 1 : path.length - 1); return true; }
    return false;
  }

  const movable = (sq) => path.length < 2 && legal.some((m) => m.path[0] === sq);

  function tap(sq) {
    if (!legal.length || stepTo(sq)) return;
    path = movable(sq) && path[0] !== sq ? [sq] : [];
    mark();
  }

  function finish(move, skip) {
    const before = board;
    path = [];
    legal = [];
    set({ board: applyMove(board, move), last: move, animate: true, skip, before });
    onMove(moveText(move), move);
  }

  // ---------- перетягування ----------

  function under(e) {
    const r = el.getBoundingClientRect();
    const c = Math.floor(((e.clientX - r.left) / r.width) * 8);
    const row = Math.floor(((e.clientY - r.top) / r.height) * 8);
    return c < 0 || c > 7 || row < 0 || row > 7 ? -1 : at(row * 8 + c);
  }
  function down(e) {
    if (e.button || drag || !legal.length) return;
    const sq = under(e);
    const fresh = movable(sq) && path[0] !== sq;
    if (fresh) { path = [sq]; mark(); }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sq, fresh, on: false, piece: path.length && sq === path.at(-1) ? pieces.get(path[0]) : null };
    el.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (e.pointerId !== drag?.id || !drag.piece) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.on = true;
    drag.piece.classList.add('dragged');
    const r = el.getBoundingClientRect();
    const size = r.width / 8;
    drag.piece.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2 - (e.pointerType === 'touch' ? size * 0.35 : 0)}px)`;
    const sq = under(e);
    cells.forEach((c) => c.classList.remove('over'));
    if (sq >= 0) cell(sq).classList.add('over');
  }
  function release() {
    drag?.piece?.classList.remove('dragged');
    cells.forEach((c) => c.classList.remove('over'));
    drag = null;
  }
  function up(e) {
    if (e.pointerId !== drag?.id) return;
    const { on, fresh } = drag;
    const sq = under(e);
    release();
    if (on) { if (!stepTo(sq, true)) mark(); } else if (!fresh) tap(sq);
  }
  function cancel() { release(); mark(); }

  /** last - останній хід для підсвітки, before - дошка до нього, skip - скільки відрізків шляху гравець уже бачив. */
  function set({ board: b, legal: l = [], last = null, animate = false, before = '', skip = 0 }) {
    if (drag) release();
    legal = l;
    path = [];
    if (b !== board || !pieces.size) { board = b; build(); }
    mark();
    cells.forEach((c) => c.classList.remove('last'));
    if (!last) return;
    cell(last.path[0]).classList.add('last');
    cell(last.path.at(-1)).classList.add('last');
    if (!animate || calm.matches) return;
    const route = last.path.slice(skip);
    const mover = pieces.get(last.path.at(-1));
    if (route.length > 1) {
      mover.classList.add('moving');
      mover.animate(route.map((sq) => ({ transform: place(sq), easing: 'cubic-bezier(.3,.1,.3,1)' })), { duration: STEP * (route.length - 1) }).onfinish = () => mover.classList.remove('moving');
    }
    if (isKing(last.piece) && !isKing(before[last.path[0]])) mover.classList.add('crowned');
    last.taken.forEach((sq, i) => {
      if (i < skip - 1 || !before) return;
      const ghost = pieceEl(before[sq], sq);
      layer.prepend(ghost);
      ghost.firstChild.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.5)' }], { duration: 220, delay: Math.max(0, STEP * (i - skip) + 70), fill: 'both' }).onfinish = () => ghost.remove();
    });
  }

  return { el, set };
}

/** Маленька дошка для списку партій. */
export function miniBoard(board, flip) {
  const el = h('span', { class: 'mini', 'aria-hidden': 'true' });
  for (let i = 0; i < 64; i += 1) {
    const sq = flip ? 63 - i : i;
    const kind = board[sq];
    el.append(h('i', { class: ((sq >> 3) + (sq & 7)) % 2 ? 'dark' : '' }, kind !== '.' && h('b', { class: `${sideOf(kind) === 'w' ? 'white' : 'black'}${isKing(kind) ? ' king' : ''}` })));
  }
  return el;
}
