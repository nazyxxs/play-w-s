// Правила шашок 8x8 (звичні в Україні): бити обов'язково, шашка б'є і назад,
// дамка ходить на будь-яку відстань, побиті шашки знімаються після завершення ходу.
//
// Дошка - рядок з 64 символів, клітинка 0 = a8, 63 = h1.
// 'w'/'b' - шашка, 'W'/'B' - дамка, '.' - порожньо. Хід - рядок клітинок: "c3-d4" або "c3:e5:g7".

const DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
export const START = Array.from({ length: 64 }, (_, i) => {
  const row = i >> 3;
  if ((row + (i & 7)) % 2 === 0) return '.';
  return row < 3 ? 'b' : row > 4 ? 'w' : '.';
}).join('');

export const other = (side) => (side === 'w' ? 'b' : 'w');
export const sideOf = (piece) => (piece === '.' ? null : piece.toLowerCase());
export const isKing = (piece) => piece === 'W' || piece === 'B';
export const squareName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
const crowned = (piece, sq) => ((piece === 'w' && sq < 8) || (piece === 'b' && sq > 55) ? piece.toUpperCase() : piece);

function step(sq, [dr, dc], n = 1) {
  const r = (sq >> 3) + dr * n;
  const c = (sq & 7) + dc * n;
  return r < 0 || r > 7 || c < 0 || c > 7 ? -1 : r * 8 + c;
}

/** Куди можна вдарити з клітинки: [{ over, to }] */
function jumps(board, sq, piece, taken) {
  const out = [];
  for (const dir of DIRS) {
    let n = 1;
    let over = step(sq, dir, n);
    if (isKing(piece)) while (over >= 0 && board[over] === '.') { n += 1; over = step(sq, dir, n); }
    // Вже побита шашка ще стоїть на дошці: перестрибнути її вдруге не можна
    if (over < 0 || sideOf(board[over]) !== other(sideOf(piece)) || taken.includes(over)) continue;
    const landings = [];
    for (let to = step(sq, dir, n + 1); to >= 0 && board[to] === '.'; to = step(sq, dir, n + 1)) {
      landings.push(to);
      n += 1;
      if (!isKing(piece)) break;
    }
    out.push(...landings.map((to) => ({ over, to, dir })));
  }
  return out;
}

function captures(board, sq, piece, path, taken, out) {
  const next = jumps(board, sq, piece, taken);
  if (!next.length) {
    if (taken.length) out.push({ path, taken, piece });
    return;
  }
  // Якщо з якоїсь клітинки за побитою шашкою можна бити далі, треба ставати саме на неї
  const goesOn = next.map(({ over, to }) => jumps(board, to, crowned(piece, to), [...taken, over]).length > 0);
  next.forEach(({ over, to }, i) => {
    if (!goesOn[i] && next.some((x, j) => x.over === over && goesOn[j])) return;
    captures(board, to, crowned(piece, to), [...path, to], [...taken, over], out);
  });
}

/** Усі дозволені ходи сторони: [{ path, taken, piece }], piece - чим фігура стане після ходу. */
export function legalMoves(board, side) {
  const hits = [];
  const quiet = [];
  for (let sq = 0; sq < 64; sq += 1) {
    const piece = board[sq];
    if (sideOf(piece) !== side) continue;
    const lifted = `${board.slice(0, sq)}.${board.slice(sq + 1)}`; // фігура б'є зі своєї клітинки, тож та вже вільна
    captures(lifted, sq, piece, [sq], [], hits);
    if (hits.length) continue;
    for (const dir of DIRS) {
      if (!isKing(piece) && dir[0] !== (side === 'w' ? -1 : 1)) continue;
      for (let n = 1, to = step(sq, dir); to >= 0 && board[to] === '.'; n += 1, to = step(sq, dir, n)) {
        quiet.push({ path: [sq, to], taken: [], piece: crowned(piece, to) });
        if (!isKing(piece)) break;
      }
    }
  }
  return hits.length ? hits : quiet;
}

export function applyMove(board, move) {
  const cells = [...board];
  cells[move.path[0]] = '.';
  move.taken.forEach((sq) => { cells[sq] = '.'; });
  cells[move.path.at(-1)] = move.piece;
  return cells.join('');
}

export const moveText = (move) => move.path.map(squareName).join(move.taken.length ? ':' : '-');

/** Відтворює партію за списком ходів. Незаконний хід зупиняє відтворення: valid = false. */
export function replay(moves) {
  const boards = [START];
  const played = [];
  const seen = new Map([[`${START}w`, 1]]);
  let side = 'w';
  let quietKings = 0; // півходів поспіль лише дамками й без биття
  let draw = null;
  let valid = true;
  for (const text of moves) {
    const move = legalMoves(boards.at(-1), side).find((m) => moveText(m) === text);
    if (!move) { valid = false; break; }
    const before = boards.at(-1);
    quietKings = isKing(before[move.path[0]]) && !move.taken.length ? quietKings + 1 : 0;
    boards.push(applyMove(before, move));
    played.push(move);
    side = other(side);
    const key = boards.at(-1) + side;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key) >= 3) draw = 'repeat';
    else if (quietKings >= 30) draw = 'kings';
  }
  const board = boards.at(-1);
  const legal = legalMoves(board, side);
  const result = !legal.length ? other(side) : draw ? 'd' : null;
  return { board, boards, played, side, legal: result ? [] : legal, result, reason: !legal.length ? 'moves' : draw, valid };
}
