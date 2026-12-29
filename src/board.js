import { applyMove, isKing, moveText, sideOf, squareName } from './engine.js';
import { h } from './dom.js';

const NAMES = { w: 'біла шашка', b: 'чорна шашка', W: 'біла дамка', B: 'чорна дамка' };
const STAR = 'M12 1l3.2 3.2h4.6v4.6L23 12l-3.2 3.2v4.6h-4.6L12 23l-3.2-3.2H4.2v-4.6L1 12l3.2-3.2V4.2h4.6z';
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

function star() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', STAR);
  svg.append(path);
  return svg;
}

/**
 * Дошка. set() показує позицію, onMove отримує обраний гравцем хід.
 * flip - чорні внизу.
 */
export function createBoard({ flip = false, onMove }) {
  const at = (sq) => (flip ? 63 - sq : sq);
  const layer = h('div', { class: 'pieces', 'aria-hidden': 'true' });
  const cells = Array.from({ length: 64 }, (_, i) => {
    const sq = at(i);
    const dark = ((sq >> 3) + (sq & 7)) % 2 === 1;
    const name = squareName(sq);
    const marks = [i % 8 === 0 && h('small', { class: 'rank' }, name[1]), i > 55 && h('small', { class: 'file' }, name[0])];
    return dark ? h('button', { type: 'button', class: 'cell dark', onclick: () => tap(sq), dataset: { sq: name } }, marks) : h('span', { class: 'cell' }, marks);
  });
  const cell = (sq) => cells[at(sq)];
  const el = h('div', { class: 'board', role: 'group', 'aria-label': 'Дошка' }, cells, layer);

  let board = '';
  let legal = [];
  let path = [];

  const x = (sq) => (at(sq) & 7) * 100;
  const y = (sq) => (at(sq) >> 3) * 100;
  const place = (sq) => `translate(${x(sq)}%, ${y(sq)}%)`;

  function pieceEl(kind, sq) {
    const p = h('div', { class: `piece ${sideOf(kind) === 'w' ? 'white' : 'black'}` }, h('i', {}, isKing(kind) && star()));
    p.style.transform = place(sq);
    return p;
  }

  function draw() {
    // Поки гравець б'є кілька шашок поспіль, фігура стоїть там, куди він її вже довів
    const from = path[0];
    const now = path.at(-1);
    const options = legal.filter((m) => path.every((sq, i) => m.path[i] === sq));
    const eaten = path.length > 1 ? options[0].taken.slice(0, path.length - 1) : [];
    layer.replaceChildren();
    for (let sq = 0; sq < 64; sq += 1) {
      const kind = board[sq];
      if (kind !== '.') {
        const p = pieceEl(kind, sq === from ? now : sq);
        p.dataset.sq = sq;
        if (eaten.includes(sq)) p.classList.add('eaten');
        layer.append(p);
      }
      const c = cell(sq);
      if (c.tagName !== 'BUTTON') continue;
      const target = path.length > 0 && options.some((m) => m.path[path.length] === sq);
      const movable = !path.length && legal.some((m) => m.path[0] === sq);
      c.classList.toggle('from', sq === now && path.length > 0);
      c.classList.toggle('target', target);
      c.classList.toggle('must', movable && legal[0].taken.length > 0);
      c.disabled = !legal.length;
      c.setAttribute('aria-label', `${squareName(sq)}${kind === '.' ? '' : `, ${NAMES[kind]}`}${target ? ', сюди можна піти' : ''}`);
    }
  }

  function tap(sq) {
    if (!legal.length) return;
    if (path.length) {
      const options = legal.filter((m) => path.every((s, i) => m.path[i] === s));
      if (options.some((m) => m.path[path.length] === sq)) {
        path = [...path, sq];
        const done = options.find((m) => m.path.length === path.length && m.path.every((s, i) => s === path[i]));
        if (done) { finish(done, path.length > 2 ? path.length - 2 : 0); return; }
        draw();
        return;
      }
      // Одразу торкнулись кінцевої клітинки довгого удару
      const direct = options.filter((m) => m.path.at(-1) === sq);
      if (direct.length === 1) { finish(direct[0], path.length - 1); return; }
    }
    const own = legal.some((m) => m.path[0] === sq);
    path = own && path[0] !== sq ? [sq] : [];
    draw();
  }

  function finish(move, shown) {
    path = [];
    legal = [];
    const next = applyMove(board, move);
    set({ board: next, legal: [], last: move, animate: true, skip: shown, before: board });
    onMove(moveText(move), move);
  }

  /** last - останній хід (для підсвітки), before - дошка до нього, skip - скільки відрізків шляху гравець уже бачив. */
  function set({ board: b, legal: l = [], last = null, animate = false, before = '', skip = 0 }) {
    board = b;
    legal = l;
    path = [];
    draw();
    cells.forEach((c) => c.classList.remove('last'));
    if (!last) return;
    cell(last.path[0]).classList.add('last');
    cell(last.path.at(-1)).classList.add('last');
    if (!animate || calm.matches) return;
    const route = last.path.slice(skip);
    const mover = [...layer.children].find((p) => Number(p.dataset.sq) === last.path.at(-1));
    const time = 190 * (route.length - 1);
    mover.classList.add('moving');
    mover.animate(route.map((sq) => ({ transform: place(sq), easing: 'ease-in-out' })), { duration: time }).onfinish = () => mover.classList.remove('moving');
    last.taken.forEach((sq, i) => {
      if (!before) return;
      const ghost = pieceEl(before[sq], sq);
      layer.prepend(ghost);
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: Math.max(0, 190 * (i - skip) + 60), fill: 'forwards' }).onfinish = () => ghost.remove();
    });
  }

  return { el, set };
}
