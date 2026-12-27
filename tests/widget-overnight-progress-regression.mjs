// Overnight progress-only look-ahead publisher regression (isolated Build 18 candidate).
// RED contract: the widget snapshot must carry a precomputed, date- and timezone-bound
// progress-only entry for the NEXT local calendar day so the Home Screen timeline can
// roll over without launching Favorable. It must use each future day's effective active
// habits (catalog lifecycle) and weekday schedule, must never copy recorded progress or
// a suggestion from another day, and must stay inside the existing snapshot-size budget.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = path.resolve(here, '../index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

assert.match(html, /function buildOvernightWidgetSnapshot\(/,
  'the overnight progress-only publisher helper is missing');
assert.match(html, /snapshot\.nextDay = buildOvernightWidgetSnapshot\(now\)/,
  'publishWidgetSnapshot must attach the overnight look-ahead before publication');

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is missing`);
  const brace = source.indexOf('{', start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = brace; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    if (char === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

function makeContext({ zone, allHabits, catalogState, done }) {
  process.env.TZ = zone;
  const calls = [];
  const context = vm.createContext({
    Date, Intl, Promise,
    window: { WavelengthNative: { isNative: true, widgets: { publish: value => calls.push(value) } } },
    ALL_HABITS: allHabits,
    HABITS: allHabits,
    habitCatalogState: catalogState,
    state: { done, progress: {} },
    userOrder: [],
    rhythmWeatherData: {},
    FORECAST_COPY_MAX_AGE_MS: 90 * 60 * 1000,
    COMPLETION_CUE_WINDOW_MS: 15 * 60 * 1000,
    recentCompletionCue: null,
    recentNextWaveProgressCue: null,
    getPreferenceWindowsMap: () => ({}),
    getNextWaveRefreshDelay: () => 15 * 60 * 1000,
  });
  const names = [
    'dateKey', 'normalizeHabitDays', 'isHabitScheduledOn', 'getScheduledHabits',
    'isHabitActiveOnDate', 'isValidDateKey', 'getHabitsActiveOnDate', 'getOvernightWidgetHabits',
    'normalizeMeasurementConfig', 'getHabitProgress', 'isHabitProgressComplete',
    'buildWidgetSnapshot', 'buildOvernightWidgetSnapshot', 'getWidgetSnapshotExpiry',
    'getWidgetSuggestionFreshUntil', 'getWidgetTransientCueDeadline', 'publishWidgetSnapshot',
  ];
  vm.runInContext(`${names.map(name => extractFunction(html, name)).join('\n')}\nthis.publishWidgetSnapshot = publishWidgetSnapshot;`, context);
  return { calls, publish: context.publishWidgetSnapshot };
}

const daily = { id: 'daily', icon: '🌊', text: 'Daily habit', targetLabel: '', measurement: 'check' };
const retiring = { id: 'retiring', icon: '🚪', text: 'Retiring habit', targetLabel: '', measurement: 'check' };
const weekend = { id: 'weekend', icon: '🏖️', text: 'Weekend habit', targetLabel: '', measurement: 'check', days: [0, 6] };
const counter = { id: 'counter', icon: '💧', text: 'Water', targetLabel: '8 glasses', measurement: 'count', target: 8, step: 1, unit: 'glasses' };

const suggestion = {
  reason: 'available-now', eyebrow: 'Available now', habitId: 'daily',
  title: 'Daily habit', targetLabel: '', detail: 'This still fits today.', action: 'View habit',
};

// New York, Sunday 2026-12-20 at noon. Today schedules all four habits; two are done.
// Tomorrow (Monday) the catalog archives `retiring` and `weekend` is unscheduled, so the
// precomputed overnight denominator is exactly { daily, counter } with zero recorded progress.
{
  const { calls, publish } = makeContext({
    zone: 'America/New_York',
    allHabits: [daily, retiring, weekend, counter],
    catalogState: {
      schemaVersion: 1,
      customDefinitions: [],
      status: [{ habitId: 'retiring', initialActive: true, changes: [{ date: '2026-12-21', active: false }] }],
    },
    done: { '2026-12-20': { daily: true, retiring: true } },
  });
  const now = new Date('2026-12-20T12:00:00');
  const snapshot = publish(now, suggestion);
  assert.ok(snapshot, 'native publication must return the snapshot');
  assert.equal(calls.length, 1, 'one native publication occurs');

  assert.equal(snapshot.dayKey, '2026-12-20');
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.progress)), { completed: 2, total: 4 }, 'today keeps real recorded progress');

  assert.ok(snapshot.nextDay, 'the snapshot must carry a precomputed overnight entry');
  assert.deepEqual(Object.keys(snapshot.nextDay).sort(), ['dayKey', 'expiresAt', 'progress'],
    'the overnight entry is progress-only: no suggestion, habit rows or metadata');
  assert.equal(snapshot.nextDay.dayKey, '2026-12-21',
    'the overnight entry is bound to the next local calendar day');
  assert.equal(snapshot.nextDay.expiresAt, '2026-12-22T05:00:00.000Z',
    'the overnight entry expires at the following local midnight (EST)');
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.nextDay.progress)), { completed: 0, total: 2 },
    'the overnight denominator uses tomorrow’s effective active + weekday-scheduled habits, never recorded or previous-day progress');

  assert.equal(JSON.stringify(snapshot).length <= 64 * 1024, true,
    'the extended snapshot stays inside the existing 64 KiB budget');
  assert.deepEqual(calls[0], snapshot, 'published bytes match the returned snapshot');
}

// Zero-habit future day must publish an explicit empty progress entry, not omit the field.
{
  const { publish } = makeContext({
    zone: 'America/New_York',
    allHabits: [weekend],
    catalogState: { schemaVersion: 1, customDefinitions: [], status: [] },
    done: {},
  });
  const snapshot = publish(new Date('2026-12-21T12:00:00'), suggestion); // Monday noon → Tuesday has no habits
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.nextDay.progress)), { completed: 0, total: 0 },
    'a zero-habit day stays explicit and bounded');
  assert.equal(snapshot.nextDay.dayKey, '2026-12-22');
}

// Timezone-bound: the overnight midnight is computed in the device zone, not UTC.
{
  const { publish } = makeContext({
    zone: 'Asia/Kathmandu',
    allHabits: [daily, counter],
    catalogState: { schemaVersion: 1, customDefinitions: [], status: [] },
    done: { '2026-12-20': { daily: true } },
  });
  const snapshot = publish(new Date('2026-12-20T12:00:00'), suggestion);
  assert.equal(snapshot.nextDay.dayKey, '2026-12-21');
  assert.equal(snapshot.nextDay.expiresAt, '2026-12-21T18:15:00.000Z',
    'the overnight expiry is Kathmandu’s next local midnight (UTC+05:45)');
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot.nextDay.progress)), { completed: 0, total: 2 });
}

// Browser/PWA remains a no-op and never publishes an overnight entry.
{
  const { calls, publish } = makeContext({
    zone: 'America/New_York',
    allHabits: [daily],
    catalogState: { schemaVersion: 1, customDefinitions: [], status: [] },
    done: {},
  });
  const result = publish(new Date('2026-12-20T12:00:00'), suggestion, { isNative: false, widgets: null });
  assert.equal(result, null, 'browser/PWA publication is a no-op');
  assert.equal(calls.length, 0, 'browser/PWA does not touch native storage');
}

console.log('overnight progress-only publisher regression checks passed');
