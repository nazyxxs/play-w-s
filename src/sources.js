import { distanceKm, pick, pickPlace, randomPoint } from './logic.js';

export const TOKEN = (import.meta.env?.VITE_MAPILLARY_TOKEN ?? '').trim();

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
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
    fields: 'id,computed_geometry,geometry,is_pano,quality_score',
  });
  if (pano) q.set('is_pano', 'true');
  const { data = [] } = await getJson(`https://graph.mapillary.com/images?${q}`);
  const ok = data.filter((i) => (i.computed_geometry ?? i.geometry) && (i.quality_score ?? 1) > 0.25);
  if (!ok.length) return null;
  const img = pick(ok);
  const [lng, lat] = (img.computed_geometry ?? img.geometry).coordinates;
  return { kind: 'street', imageId: String(img.id), lat, lng, place };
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
    if (lastError?.status === 401 || lastError?.status === 403) break;
  }
  throw lastError ?? new Error('Немає панорам поруч');
}

// ---------- Wikimedia Commons: фото з координатами, без ключів ----------

const BAD_TITLE = /\b(map|plan|logo|coat of arms|flag|portrait|diagram|scan|stamp|coin|poster|painting|drawing|engraving|postcard|interior|museum|aerial|satellite|insect|bird|flower|18\d\d|19[0-7]\d)|мапа|карта|план|герб|прапор|портрет|інтер|поштів|листівк|музей|схема/i;

const plain = (html = '') => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();

async function commonsNear(place) {
  const p = randomPoint(place, place.r * 0.6);
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'geosearch', ggscoord: `${p.lat.toFixed(5)}|${p.lng.toFixed(5)}`,
    ggsradius: '2500', ggslimit: '50', ggsnamespace: '6',
    prop: 'imageinfo|coordinates', colimit: '50',
    iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280',
    iiextmetadatafilter: 'Artist|LicenseShortName',
  });
  const json = await getJson(`https://commons.wikimedia.org/w/api.php?${q}`);
  const photos = (json.query?.pages ?? []).flatMap((page) => {
    const info = page.imageinfo?.[0];
    const at = page.coordinates?.[0];
    if (!info || !at || info.mime !== 'image/jpeg' || BAD_TITLE.test(page.title)) return [];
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
  let lastError;
  for (let step = 0; step < 8; step += 1) {
    try {
      const hit = await commonsNear(pickPlace(places, used));
      if (hit) return hit;
    } catch (e) { lastError = e; }
  }
  throw lastError ?? new Error('Немає фото поруч');
}

/** Знаходить нове місце для раунду. */
export const findLocation = (places, used) => (TOKEN ? mapillaryPlace : commonsPlace)(places, used);
