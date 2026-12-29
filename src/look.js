import { choice, h, store } from './dom.js';
import { icon } from './icons.js';

export const BOARDS = [['wood', 'Горіх'], ['stitch', 'Вишивка'], ['forest', 'Ліс'], ['sea', 'Море']];
export const look = { board: 'wood', sound: true, hints: true, ...store.get('look', {}) };

function apply() {
  document.documentElement.dataset.board = look.board;
  document.documentElement.dataset.hints = look.hints ? 'on' : 'off';
  store.set('look', look);
}
apply();

/** Кнопка, що відкриває вікно з дошкою, звуком і підказками. */
export function lookButton() {
  return h('button', { class: 'round', type: 'button', 'aria-label': 'Вигляд і звук', onclick: open }, icon('look'));
}

function open() {
  const set = (key) => (v) => { look[key] = v; apply(); };
  const dialog = h('dialog', { class: 'sheet', 'aria-label': 'Вигляд і звук', onclose: () => dialog.remove(), onclick: (e) => { if (e.target === dialog) dialog.close(); } },
    h('div', { class: 'sheet-in' },
      h('header', {}, h('h2', {}, 'Вигляд і звук'), h('button', { class: 'round', type: 'button', 'aria-label': 'Закрити', onclick: () => dialog.close() }, icon('close'))),
      h('div', { class: 'boards', role: 'radiogroup', 'aria-label': 'Дошка' }, BOARDS.map(([id, name]) => h('label', { dataset: { board: id } },
        h('input', { type: 'radio', name: 'board', checked: look.board === id, onchange: () => set('board')(id) }),
        h('span', { class: 'swatch' }, h('i'), h('i'), h('i'), h('i')), name))),
      h('div', { class: 'line' }, 'Звуки', choice('sound', [['1', 'Так'], ['', 'Ні']], look.sound ? '1' : '', (v) => set('sound')(Boolean(v)))),
      h('div', { class: 'line' }, 'Показувати ходи', choice('hints', [['1', 'Так'], ['', 'Ні']], look.hints ? '1' : '', (v) => set('hints')(Boolean(v))))));
  document.body.append(dialog);
  dialog.showModal();
}
