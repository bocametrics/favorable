import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const head = source.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>/)[1];

function prepaint(seed) {
  const storage = new Map(seed);
  const dataset = {};
  const writes = [];
  const context = {
    localStorage: {
      get length() { return storage.size; },
      getItem: key => storage.get(key) ?? null,
      setItem(key, value) { writes.push([key, value]); storage.set(key, value); },
    },
    document:{ documentElement:{ dataset, style:{} }, getElementById:() => null },
    window:{ matchMedia:() => ({ matches:false }) },
  };
  runInNewContext(head, context);
  return { dataset, writes };
}

test('prepaint selects the appearance on a clean origin without turning it into an existing profile', () => {
  const { dataset, writes } = prepaint([]);
  assert.equal(dataset.theme, 'light');
  assert.equal(dataset.themePreference, 'system');
  assert.deepEqual(writes, []);
});

test('legacy tracker theme migration still keeps a profile with history in Night', () => {
  const { dataset, writes } = prepaint([['wavelength_wpb', '{}']]);
  assert.equal(dataset.theme, 'dark');
  assert.deepEqual(writes, [['wavelength_theme', 'dark']]);
});

test('explicit Day and Night are never rewritten', () => {
  for (const theme of ['light','dark']) {
    const { dataset, writes } = prepaint([['wavelength_theme', theme]]);
    assert.equal(dataset.theme, theme);
    assert.deepEqual(writes, []);
  }
});

test('prepaint does not turn an interrupted onboarding transaction into a legacy profile', () => {
  const { writes } = prepaint([['wavelength_import_journal_v1','{}'],['wavelength_habit_catalog_v1','partial']]);
  assert.deepEqual(writes, []);
});
