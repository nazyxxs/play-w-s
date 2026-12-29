// Ігровий стіл: дошка, гравці, список ходів і кнопки. Спільний для партій онлайн і на одному екрані.
import { createBoard } from './board.js';
import { h, onLeave } from './dom.js';
import { isKing, moveText, other, sideOf } from './engine.js';
import { icon } from './icons.js';
import { lookButton } from './look.js';
import { play } from './sound.js';

/** Кружечок із першою літерою ніка; колір завжди той самий для того самого ніка. */
export function avatar(name) {
  const hue = [...name.toLowerCase()].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7);
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: `--hue:${hue}` }, name[0].toUpperCase());
}
export const tool = (ico, text, onclick, props = {}) => h('button', { class: 'tool', type: 'button', onclick, ...props }, icon(ico), h('span', {}, text));

export function createTable({ flip = false, names, faces = true, thinking = '', onMove, onBack }) {
  let game = null;
  let legal = [];
  let ply = null; // null - остання позиція, інакше перегляд
  let shown = null;

  const view = createBoard({ flip, onMove: (text, move) => { shown += 1; sound(move, game.board); onMove(text); } });
  const player = (side) => {
    const caught = h('span', { class: 'caught' });
    const pill = h('span', { class: 'pill' });
    const el = h('div', { class: 'player' }, faces ? avatar(names[side]) : h('span', { class: `chip ${side === 'w' ? 'white' : 'black'}` }),
      h('div', { class: 'who' }, h('b', {}, names[side], faces && h('i', { class: `chip small ${side === 'w' ? 'white' : 'black'}` })), caught), pill);
    return { el, side, caught, pill };
  };
  const seats = flip ? [player('w'), player('b')] : [player('b'), player('w')];
  const status = h('p', { class: 'status', role: 'status' });
  const list = h('ol', { class: 'moves', 'aria-label': 'Ходи' });
  const nav = ['first', 'back', 'next', 'last'].map((name, i) => h('button', { type: 'button', 'aria-label': ['До початку', 'Попередній хід', 'Наступний хід', 'До останнього'][i], onclick: () => go([0, at() - 1, at() + 1, Infinity][i]) }, icon(name)));
  const extra = h('div', { class: 'extra', 'data-errors': '' });
  const tools = h('div', { class: 'tools', 'data-errors': '' });
  const stage = h('div', { class: 'stage' }, view.el);
  const root = h('main', { class: 'game' },
    h('header', { class: 'top' }, h('button', { class: 'round', type: 'button', 'aria-label': 'У меню', onclick: onBack }, icon('back')), status, lookButton()),
    h('div', { class: 'desk' }, seats[0].el, stage, seats[1].el),
    h('aside', { class: 'side' }, extra, h('div', { class: 'log' }, list, h('div', { class: 'nav' }, nav)), tools));

  const end = () => game.boards.length - 1;
  const at = () => ply ?? end();
  function go(n) {
    if (!game) return;
    const to = Math.max(0, Math.min(end(), n));
    ply = to === end() ? null : to;
    paint();
  }
  const keys = (e) => {
    if (e.target.closest?.('input, dialog')) return;
    if (e.key === 'ArrowLeft') go(at() - 1);
    if (e.key === 'ArrowRight') go(at() + 1);
  };
  document.addEventListener('keydown', keys);
  onLeave(() => document.removeEventListener('keydown', keys));

  function sound(move, before) {
    const crowned = isKing(move.piece) && !isKing(before[move.path[0]]);
    play(crowned ? 'king' : move.taken.length ? 'hit' : 'move');
  }

  function paint() {
    const n = at();
    const forward = shown !== null && n === shown + 1;
    if (forward) sound(game.played[n - 1], game.boards[n - 1]);
    view.set({ board: game.boards[n], legal: ply === null ? legal : [], last: game.played[n - 1] ?? null, before: game.boards[n - 1], animate: forward });
    shown = n;
    root.classList.toggle('past', ply !== null);
    seats.forEach((s) => {
      const lost = 12 - [...game.boards[n]].filter((c) => sideOf(c) === other(s.side)).length;
      if (s.caught.childElementCount !== lost) s.caught.replaceChildren(...Array.from({ length: lost }, () => h('i', { class: s.side === 'w' ? 'black' : 'white' })));
      s.caught.setAttribute('aria-label', `Побито шашок: ${lost}`);
      const turn = !game.over && !game.result && game.side === s.side;
      s.el.classList.toggle('turn', turn);
      s.pill.textContent = turn ? (s.side === thinking ? 'думає' : 'хід') : '';
    });
    list.querySelector('.on')?.classList.remove('on');
    const current = list.querySelector(`[data-ply="${n}"]`);
    current?.classList.add('on');
    if (current) list.scrollTo({ left: current.offsetLeft - list.clientWidth / 2 + current.offsetWidth / 2, top: current.offsetTop - list.clientHeight / 2 });
    nav.forEach((b, i) => { b.disabled = i < 2 ? n === 0 : n === end(); });
  }

  return {
    root, tools, extra,
    say(strong, text = '') { status.replaceChildren(h('strong', {}, strong), text && h('span', {}, text)); },
    /** Показує партію. Новий хід завжди повертає з перегляду до останньої позиції. */
    set(next, moves = []) {
      const count = game?.boards.length;
      game = next;
      legal = moves;
      if (count !== next.boards.length) {
        ply = null;
        list.replaceChildren(...next.played.map((m, i) => h('li', { class: i % 2 ? '' : 'pair-start' }, i % 2 === 0 && h('small', {}, `${i / 2 + 1}.`),
          h('button', { type: 'button', dataset: { ply: i + 1 }, onclick: () => go(i + 1) }, moveText(m)))));
      }
      paint();
    },
    /** Після повернення ходу анімація вперед не потрібна. */
    rewind() { shown = null; },
    /** Вікно з результатом поверх дошки. */
    finish({ title, text, mood, actions }) {
      play(mood);
      const card = h('div', { class: 'ending', role: 'dialog', 'aria-label': title },
        h('div', { class: `ending-in ${mood}`, 'data-errors': '' }, h('button', { class: 'round', type: 'button', 'aria-label': 'Закрити', onclick: () => card.remove() }, icon('close')),
          h('h2', {}, title), h('p', {}, text), actions));
      stage.querySelector('.ending')?.remove();
      stage.append(card);
      if (mood === 'win' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.prepend(...Array.from({ length: 34 }, (_, i) => h('i', { class: 'bit', style: `left:${Math.random() * 100}%;--d:${(Math.random() * 0.6).toFixed(2)}s;--t:${(1.6 + Math.random()).toFixed(2)}s;--c:var(--bit${i % 3})` })));
      }
    },
    reopen() { stage.querySelector('.ending')?.remove(); },
  };
}
