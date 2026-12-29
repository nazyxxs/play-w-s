import { SUPABASE_KEY, SUPABASE_URL } from './config.js';

const MESSAGES = {
  AUTH: 'Увійди ще раз.',
  BAD_NICK: 'Нік: від 2 до 16 букв або цифр, без пробілів.',
  BAD_PASS: 'Пароль: щонайменше 6 символів.',
  NICK_TAKEN: 'Такий нік уже зайнятий. Вибери інший.',
  BAD_LOGIN: 'Нік або пароль не підходить.',
  LOCKED: 'Забагато невдалих спроб. Спробуй через 10 хвилин.',
  NO_PLAYER: 'Гравця з таким ніком немає.',
  SELF: 'Це твій нік. Впиши нік суперника.',
  NO_GAME: 'Такої партії немає.',
  FULL: 'У цій партії вже грають двоє.',
  TOO_MANY: 'У тебе вже 20 незакінчених партій. Спершу закінчи якусь.',
  BUSY: 'Зараз не можна створити новий акаунт.',
};

function fail(code) {
  const err = new Error(MESSAGES[code] ?? "Немає зв'язку із сервером. Спробуй ще раз.");
  err.code = MESSAGES[code] ? code : 'NET';
  return err;
}

export async function rpc(name, args) {
  let res;
  let text;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/sh_${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10000),
    });
    text = await res.text();
  } catch { throw fail('NET'); }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* відповідь не JSON */ }
  if (!res.ok) throw fail(data?.message);
  if (data?.error) throw fail(data.error);
  return data;
}

/**
 * Опитує сервер, поки сторінка відкрита на екрані. load() повертає свіжі дані.
 * Відповідь, що запізнилась, не затирає новішу.
 */
export function watch(load, every, onData, onError) {
  let alive = true;
  let timer;
  let sent = 0;
  let shown = 0;
  async function poll() {
    clearTimeout(timer);
    if (!alive || document.hidden) return;
    sent += 1;
    const ticket = sent;
    try {
      const data = await load();
      if (alive && ticket > shown) { shown = ticket; onData(data); }
    } catch (e) { if (alive) onError(e); }
    if (alive) { clearTimeout(timer); timer = setTimeout(poll, every); }
  }
  document.addEventListener('visibilitychange', poll);
  poll();
  return {
    /** Приймає стан, який повернула дія гравця, і відкидає старіші відповіді. */
    accept(data) { sent += 1; shown = sent; if (alive) onData(data); },
    stop() { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', poll); },
  };
}
