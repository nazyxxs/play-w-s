import test from 'node:test';
import assert from 'node:assert/strict';
import { looksOutdoor } from '../src/filter.js';

test('вулиці та будівлі проходять', () => {
  assert.ok(looksOutdoor('File:Rynok_Square_Lviv.jpg', 'Self-published work|Rynok Square'));
  assert.ok(looksOutdoor('File:IMG 1234.jpg', 'Streets in Lisbon|Trams in Lisbon|CC-BY-SA-4.0'));
  assert.ok(looksOutdoor('File:Вулиця Франка, 12.jpg', ''));
});
test('їжа, люди, інтер\'єри, архівне й воєнне - ні', () => {
  assert.ok(!looksOutdoor('File:Herbal soup.jpg', 'Soups of Singapore'));
  assert.ok(!looksOutdoor('File:IMG 1.jpg', 'Unidentified people|Streets in Paris'));
  assert.ok(!looksOutdoor('File:Church.jpg', 'Interior of churches in Rome'));
  assert.ok(!looksOutdoor('File:Main street 1935.jpg', ''));
  assert.ok(!looksOutdoor('File:Building after shelling.jpg', 'Destroyed buildings'));
  assert.ok(!looksOutdoor('File:DSC0001.jpg', ''));
});
