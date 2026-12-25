import { cleanToken, distanceKm, pick, pickPlace, randomPoint } from './logic.js';
import { looksOutdoor } from './filter.js';

export const TOKEN = cleanToken(import.meta.env?.VITE_MAPILLARY_TOKEN);

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    const api = (await res.json().catch(() => null))?.error;
    const err = new Error(api?.message ? `${res.status}: ${api.message}` : `HTTP ${res.status}`);
    // Код 190 - Mapillary не визнає токен (відповідь приходить зі статусом 400 або 401)
    err.badToken = api?.code === 190 || res.status === 401 || res.status === 403;
    throw err;
  }
  return res.json();
}

// ---------- Mapillary: вуличні панорами, потрібен токен ----------

async function mapillaryNear(place, half, pano) {
  const p = randomPoint(place);
  const bbox = [p.lng - half, p.lat - half, p.lng + half, p.lat + half].map((n) => n.toFixed(5)).join(',');
  const q = new URLSearchParams({
    access_token: TOKEN, bbox, limit: '60',
    fields: 'id,computed_geometry,is_pano,quality_score,thumb_1024_url,thumb_2048_url',
  });
  if (pano) q.set('is_pano', 'true');
  const { data = [] } = await getJson(`https://graph.mapillary.com/images?${q}`);
  // Без computed_geometry кадр ще не оброблений: переглядач часто не може його відкрити
  // а без жодної мініатюри показувати нічого
  const ok = data.filter((i) => i.computed_geometry && (i.quality_score ?? 1) > 0.25 && (i.thumb_2048_url || i.thumb_1024_url));
  if (!ok.length) return null;
  // Перший кадр - загадане місце, решта - запасні, якщо він не відкриється
  const shots = ok.sort(() => Math.random() - 0.5).slice(0, 5).map((i) => {
    const [lng, lat] = i.computed_geometry.coordinates;
    return { imageId: String(i.id), lat, lng };
  });
  return { kind: 'street', ...shots[0], spare: shots.slice(1), place };
}

async function mapillaryPlace(places, used) {
  // Спочатку шукаємо панорами 360, потім згодні й на звичайні вуличні кадри
  let lastError;
  for (let step = 0; step < 8; step += 1) {
    const pano = step < 5;
    const half = step % 2 ? 0.02 : 0.008;
    const tries = Array.from({ length: 3 }, () => mapillaryNear(pickPlace(places, used), half, pano));
    const results = await Promise.allSettled(tries);
    const hit = results.find((r) => r.status === 'fulfilled' && r.value);
    if (hit) return hit.value;
    lastError = results.find((r) => r.status === 'rejected')?.reason ?? lastError;
    if (lastError?.badToken) break;
  }
  throw lastError ?? new Error('Немає панорам поруч');
}

// ---------- Wikimedia Commons: фото з координатами, без ключів ----------

const plain = (html = '') => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();

async function commonsNear(place) {
  const p = randomPoint(place, place.r * 0.6);
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'geosearch', ggscoord: `${p.lat.toFixed(5)}|${p.lng.toFixed(5)}`,
    ggsradius: '4000', ggslimit: '100', ggsnamespace: '6',
    prop: 'imageinfo|coordinates', colimit: '100',
    iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280',
    iiextmetadatafilter: 'Artist|LicenseShortName|Categories',
  });
  const json = await getJson(`https://commons.wikimedia.org/w/api.php?${q}`);
  const photos = (json.query?.pages ?? []).flatMap((page) => {
    const info = page.imageinfo?.[0];
    const at = page.coordinates?.[0];
    if (!info || !at || info.mime !== 'image/jpeg') return [];
    if (!looksOutdoor(page.title, info.extmetadata?.Categories?.value)) return [];
    if (info.width < 1400 || info.width < info.height * 1.2 || info.width > info.height * 4) return [];
    return [{
      src: info.thumburl ?? info.url, page: info.descriptionurl, lat: at.lat, lng: at.lon,
      author: plain(info.extmetadata?.Artist?.value).slice(0, 80) || 'автор не вказаний',
      license: plain(info.extmetadata?.LicenseShortName?.value),
    }];
  });
  if (!photos.length) return null;
  const first = pick(photos);
  const near = photos.filter((x) => x !== first && distanceKm(x, first) < 0.4)
    .sort(() => Math.random() - 0.5).slice(0, 2);
  return { kind: 'photo', photos: [first, ...near], lat: first.lat, lng: first.lng, place };
}

async function commonsPlace(places, used) {
  // Три місця одночасно: беремо те, що знайшлося першим
  let lastError;
  for (let step = 0; step < 5; step += 1) {
    const tries = Array.from({ length: 3 }, async () => (await commonsNear(pickPlace(places, used))) ?? Promise.reject(new Error('Немає фото поруч')));
    try { return await Promise.any(tries); } catch (e) { lastError = e.errors?.at(-1) ?? e; }
  }
  throw lastError ?? new Error('Немає фото поруч');
}

/** Знаходить нове місце для раунду. */
export async function findLocation(places, used) {
  // Mapillary з 2022 року не показує знімки України заради безпеки, тож там граємо з фото
  const abroad = places.filter((p) => p.country !== 'Україна');
  if (!TOKEN || !abroad.length) return commonsPlace(places, used);
  try {
    return await mapillaryPlace(abroad, used);
  } catch (e) {
    // Панорами недоступні - граємо з фото, але чесно кажемо чому
    const loc = await commonsPlace(places, used);
    const why = String(e.message).replaceAll(TOKEN, '***').slice(0, 160);
    return { ...loc, notice: e.badToken ? `Mapillary не прийняв токен, тому показуємо фото. ${why}` : `Панорами зараз недоступні, тому показуємо фото. ${why}` };
  }
}
