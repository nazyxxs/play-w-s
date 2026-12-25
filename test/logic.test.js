import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanToken, distanceKm, formatKm, pickPlace, points, randomPoint, totals, wrapLng } from '../src/logic.js';
import { modeConfig, UKRAINE, WORLD } from '../src/places.js';

const lviv = { lat: 49.8397, lng: 24.0297 };
const kyiv = { lat: 50.4501, lng: 30.5234 };

test('відстань Львів - Київ близько 468 км', () => {
  assert.ok(Math.abs(distanceKm(lviv, kyiv) - 468) < 5);
  assert.equal(distanceKm(lviv, lviv), 0);
});
test('відстань через лінію зміни дат коротка', () => {
  assert.ok(distanceKm({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 }) < 25);
});
test('бали: максимум поруч, менше з відстанню, 0 без мітки', () => {
  assert.equal(points(0, 2000), 5000);
  assert.equal(points(null, 2000), 0);
  assert.ok(points(100, 2000) > points(500, 2000));
  assert.ok(points(19000, 2000) < 5);
});
test('формат відстані', () => {
  assert.equal(formatKm(0.42), '420 м');
  assert.equal(formatKm(3.14), '3,1 км');
  assert.equal(formatKm(12345), '12\u00a0345 км');
  assert.equal(formatKm(null), 'без мітки');
});
test('випадкова точка не виходить за радіус', () => {
  for (const p of [...UKRAINE, ...WORLD]) {
    for (let i = 0; i < 50; i += 1) assert.ok(distanceKm(p, randomPoint(p)) <= p.r * 1.01);
  }
});
test('місця не повторюються, поки є нові', () => {
  const used = new Set();
  for (let i = 0; i < UKRAINE.length; i += 1) {
    const p = pickPlace(UKRAINE, used);
    assert.ok(!used.has(p.name));
    used.add(p.name);
  }
  assert.ok(pickPlace(UKRAINE, used));
});
test('координати міст правдоподібні, назви унікальні', () => {
  for (const p of UKRAINE) assert.ok(p.lat > 44 && p.lat < 52.5 && p.lng > 22 && p.lng < 40.3, p.name);
  for (const p of WORLD) assert.ok(Math.abs(p.lat) < 70 && Math.abs(p.lng) <= 180, p.name);
  for (const l of [UKRAINE, WORLD]) assert.equal(new Set(l.map((p) => p.name)).size, l.length);
});
test('кожен режим має налаштування', () => {
  assert.equal(modeConfig('city', 'Полтава').title, 'Полтава');
  assert.equal(modeConfig('city', 'немає такого').title, 'Львів');
  assert.ok(modeConfig('world').places.length > 90);
});
test('довгота загортається, суми рахуються', () => {
  assert.equal(wrapLng(190), -170);
  assert.equal(wrapLng(-540), -180);
  assert.deepEqual(totals([{ guesses: [{ points: 5 }, { points: 1 }] }, { guesses: [{ points: 2 }, { points: 9 }] }], 2), [7, 10]);
});
test('токен відновлюється після невдалого копіювання', () => {
  const good = 'MLY|123456|00aa11bb22cc';
  assert.equal(cleanToken(good), good);
  assert.equal(cleanToken(' MLY|123456|00aa11 bb22cc\n'), good);
  assert.equal(cleanToken('MLY 123456 00aa11 bb22cc'), good);
  assert.equal(cleanToken(undefined), '');
  assert.equal(cleanToken(''), '');
});
