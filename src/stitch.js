/** Смуга, вишита хрестиком: восьмикутна зірка, як на дамці. Повертає CSS-значення url(...). */
export function stitches() {
  const W = 22;
  const H = 17;
  const S = 4;
  const cells = [];
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const dx = Math.abs(x - 8);
      const dy = Math.abs(y - 8);
      const star = (Math.max(dx, dy) <= 5 || dx + dy <= 7) && dx && dy && dx !== dy;
      const gx = Math.abs(x - 19);
      const gem = gx + dy <= 2 || (gx + Math.abs(dy - 6) <= 1);
      const edge = (y === 0 || y === H - 1) && x % 2 === 0;
      if (star) cells.push([x, y, '#e0435f']);
      else if (gem || edge) cells.push([x, y, '#e8e3da']);
    }
  }
  const cross = ([x, y, c]) => `<path stroke="${c}" d="M${x * S + 0.6} ${y * S + 0.6}l2.8 2.8m0-2.8l-2.8 2.8"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * S}" height="${H * S}" stroke-width="1.5" stroke-linecap="round">${cells.map(cross).join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
