// Онлайн-кімнати: стан живе в базі Supabase, а кожен телефон питає його раз на півтори секунди.
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

const MESSAGES = {
  NO_ROOM: 'Такої кімнати немає. Перевір код.',
  STARTED: 'У цій кімнаті гра вже йде. Зачекай, поки вона закінчиться.',
  FULL: 'Кімната повна: грати можуть до 8 людей.',
  BUSY: 'Зараз забагато кімнат. Спробуй пізніше.',
};

export async function rpc(name, args) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/geo_${name}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (res.ok) return text ? JSON.parse(text) : null;
  let code = '';
  try { code = JSON.parse(text).message ?? ''; } catch { /* відповідь не JSON */ }
  const err = new Error(MESSAGES[code] ?? "Немає зв'язку із сервером гри. Спробуй ще раз.");
  err.code = MESSAGES[code] ? code : 'NET';
  throw err;
}

const isNum = (n, max) => Number.isFinite(n) && Math.abs(n) <= max;
const text = (s) => String(s ?? '').slice(0, 120);

/** Місце приходить від іншого гравця, тож беремо лише відомі поля й адреси. */
export function safeLoc(raw) {
  if (!raw || !isNum(raw.lat, 90) || !isNum(raw.lng, 180)) return null;
  const base = { lat: raw.lat, lng: raw.lng, place: { name: text(raw.place?.name), country: text(raw.place?.country) } };
  if (raw.kind === 'street') {
    const id = (s) => /^\d{1,30}$/.test(s);
    if (!id(raw.imageId)) return null;
    const spare = (Array.isArray(raw.spare) ? raw.spare : []).filter((s) => id(s?.imageId) && isNum(s.lat, 90) && isNum(s.lng, 180))
      .map(({ imageId, lat, lng }) => ({ imageId, lat, lng }));
    return { ...base, kind: 'street', imageId: raw.imageId, spare };
  }
  const photos = (Array.isArray(raw.photos) ? raw.photos : [])
    .filter((p) => String(p?.src).startsWith('https://upload.wikimedia.org/') && String(p?.page).startsWith('https://commons.wikimedia.org/'))
    .slice(0, 3).map((p) => ({ src: p.src, page: p.page, author: text(p.author), license: text(p.license) }));
  return photos.length ? { ...base, kind: 'photo', photos } : null;
}

/** Опитує кімнату. onState отримує кожен свіжий стан, onTrouble - true/false про зв'язок. */
export function watchRoom(id, onState, onTrouble) {
  let alive = true;
  let timer;
  let fails = 0;
  let seq = 0; // відповідь, що запізнилась, не повинна затерти новішу
  let shown = 0;

  function accept(ticket, state) {
    if (!alive || ticket < shown) return;
    shown = ticket;
    if (fails) { fails = 0; onTrouble(false); }
    onState(state);
  }
  async function poll() {
    clearTimeout(timer);
    seq += 1;
    const ticket = seq;
    try {
      accept(ticket, await rpc('state', { p_id: id }));
    } catch (e) {
      if (!alive) return;
      if (e.code === 'NO_ROOM') { onState(null); return; }
      fails += 1;
      if (fails === 3) onTrouble(true);
    }
    if (alive) { clearTimeout(timer); timer = setTimeout(poll, 1500); }
  }
  const wake = () => { if (!document.hidden) poll(); };
  document.addEventListener('visibilitychange', wake);
  poll();

  return {
    /** Дія гравця: одразу застосовує стан, який повернув сервер. */
    async act(name, args = {}) {
      const state = await rpc(name, { p_id: id, ...args });
      seq += 1;
      accept(seq, state);
      return state;
    },
    stop() { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); },
  };
}

/** Перетворює стан із бази на раунди, з якими працює решта гри. */
export function roundsFrom(state, locs = state.locs.map(safeLoc)) {
  return locs.slice(0, state.closed).map((loc, i) => ({
    loc,
    guesses: state.players.map((p) => {
      const g = state.guesses.find((x) => x.n === p.n && x.round === i + 1);
      return { at: g && g.lat !== null ? { lat: g.lat, lng: g.lng } : null, km: g?.km ?? null, points: g?.points ?? 0 };
    }),
  }));
}
