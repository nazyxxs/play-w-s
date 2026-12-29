import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMove, legalMoves, moveText, other, replay, START } from '../src/engine.js';

const sq = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
const pos = (pieces) => { const b = [...'.'.repeat(64)]; for (const [n, p] of Object.entries(pieces)) b[sq(n)] = p; return b.join(''); };
const texts = (board, side) => legalMoves(board, side).map(moveText).sort();

test('кількість позицій на кожній глибині збігається з відомими числами', () => {
  const perft = (b, s, d) => legalMoves(b, s).reduce((n, m) => n + (d === 1 ? 1 : perft(applyMove(b, m), other(s), d - 1)), 0);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((d) => perft(START, 'w', d)), [7, 49, 302, 1469, 7482, 37986]);
});
test("бити обов'язково, і шашка б'є назад", () => {
  assert.deepEqual(texts(pos({ e5: 'w', d4: 'b', a1: 'w' }), 'w'), ['e5:c3']);
});
test('дамка ходить і бʼє на будь-яку відстань та стає там, де можна бити далі', () => {
  assert.equal(texts(pos({ a1: 'W' }), 'w').length, 7);
  assert.deepEqual(texts(pos({ a1: 'W', c3: 'b', f6: 'b', h8: '.' }), 'w'), ['a1:d4:g7', 'a1:d4:h8', 'a1:e5:g7', 'a1:e5:h8']);
});
test('шашка стає дамкою посеред удару і бʼє далі вже як дамка', () => {
  const b = pos({ a5: 'w', b6: 'b', d6: 'b', f6: 'b' });
  const [m] = legalMoves(pos({ c7: 'w', d8: '.', b8: '.', a1: 'b' }), 'w');
  assert.equal(m.piece, 'W');
  const hit = legalMoves(pos({ f6: 'w', e7: 'b', b6: 'b' }), 'w');
  assert.ok(hit.every((x) => x.taken.length === 2 && x.piece === 'W'));
  assert.ok(legalMoves(b, 'w').length > 0);
});
test('через ту саму шашку двічі не перестрибують', () => {
  for (const m of legalMoves(pos({ d4: 'W', e5: 'b', e3: 'b', c3: 'b', c5: 'b' }), 'w')) assert.equal(new Set(m.taken).size, m.taken.length);
});
test('без ходів - поразка', () => {
  assert.deepEqual(legalMoves(pos({ a5: 'w', b6: 'b', c7: 'b' }), 'w'), []);
});
test('незаконний хід зупиняє партію', () => {
  assert.equal(replay(['c3-d4']).valid, true);
  assert.equal(replay(['c3-e5']).valid, false);
  assert.equal(replay(['b6-a5']).valid, false);
});
test('випадкові партії завжди закінчуються', () => {
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const reasons = new Set();
  for (let g = 0; g < 25; g += 1) {
    const moves = [];
    let r = replay(moves);
    while (!r.result) { moves.push(moveText(r.legal[Math.floor(rnd() * r.legal.length)])); r = replay(moves); assert.ok(moves.length < 500); }
    reasons.add(r.reason);
  }
  assert.ok(reasons.has('moves'));
});
