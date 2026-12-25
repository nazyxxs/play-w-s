export const ROUNDS = 5;
export const MAX_POINTS = 5000;

const rad = (d) => (d * Math.PI) / 180;

/** Відстань між двома точками на Землі, км. */
export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Бали за раунд. km === null означає, що мітку не поставили. */
export function points(km, scale) {
  if (km === null) return 0;
  if (km <= scale * 0.01) return MAX_POINTS;
  return Math.round(MAX_POINTS * Math.exp(-km / scale));
}

export function formatKm(km) {
  if (km === null) return 'без мітки';
  if (km < 1) return `${Math.round(km * 1000)} м`;
  if (km < 10) return `${km.toFixed(1).replace('.', ',')} км`;
  return `${formatNumber(km)} км`;
}

export const formatNumber = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** Випадкова точка в радіусі r км від місця. */
export function randomPoint(place, r = place.r, rnd = Math.random) {
  const dist = r * Math.sqrt(rnd());
  const ang = 2 * Math.PI * rnd();
  return {
    lat: place.lat + (dist * Math.cos(ang)) / 111.32,
    lng: place.lng + (dist * Math.sin(ang)) / (111.32 * Math.cos(rad(place.lat))),
  };
}

export const pick = (list, rnd = Math.random) => list[Math.floor(rnd() * list.length)];

/** Місце, якого ще не було в цій грі (якщо такі лишились). */
export function pickPlace(places, used, rnd = Math.random) {
  const fresh = places.filter((p) => !used.has(p.name));
  return pick(fresh.length ? fresh : places, rnd);
}

/** Довгота після прокрутки карти "навколо світу" назад у -180..180. */
export const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;

export const totals = (rounds, playerCount) => Array.from({ length: playerCount },
  (_, i) => rounds.reduce((sum, r) => sum + r.guesses[i].points, 0));

/**
 * Приводить токен Mapillary до вигляду MLY|число|код.
 * Рятує, коли при копіюванні риски стали пробілами або додались переноси рядків.
 */
export function cleanToken(raw = '') {
  const m = raw.trim().match(/^MLY[\s|]+(\d+)[\s|]+([\da-f\s]+)$/i);
  return m ? `MLY|${m[1]}|${m[2].replace(/\s+/g, '')}` : raw.replace(/\s+/g, '');
}
