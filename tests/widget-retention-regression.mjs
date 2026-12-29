import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

process.env.TZ = 'UTC';
const source = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const swift = readFileSync(new URL('../ios/App/WavelengthWidget/WavelengthWidget.swift', import.meta.url), 'utf8');
const harness = readFileSync(new URL('./custom-next-wave-selection-regression.mjs', import.meta.url), 'utf8');
const widgetRecommendationTiming = new WeakMap();
const box = { assert, vm, widgetRecommendationTiming };
vm.createContext(box);
vm.runInContext(harness.slice(harness.indexOf('function extractFunction('), harness.indexOf('const id='))
  .replace('const sandbox={};', 'const sandbox={widgetRecommendationTiming};') +
  '\nthis.load = load; this.extract = extractFunction;', box);
const selector = box.load(source);
const now = new Date('2026-09-30T12:00:00.000Z');
const day = '2026-09-30';
const habit = { id:'learn-safe', icon:'📖', text:'Focused learning', targetLabel:'20 min', measurement:'check',
  context:{ transparent:true, setting:'indoor', start:600, idealStart:660, idealEnd:780, end:900, duration:20, authoredDuration:true } };
const other = { ...habit, id:'later', context:{ ...habit.context, start:735, idealStart:800, idealEnd:840 } };
const basic = ['dateKey', 'normalizeHabitDays', 'isHabitScheduledOn', 'getScheduledHabits',
  'isHabitActiveOnDate', 'isValidDateKey', 'getHabitsActiveOnDate', 'getOvernightWidgetHabits',
  'buildOvernightWidgetSnapshot',
  'normalizeMeasurementConfig', 'getHabitProgress', 'isHabitProgressComplete', 'buildWidgetSnapshot',
  'getWidgetSnapshotExpiry', 'getWidgetSuggestionFreshUntil', 'getWidgetTransientCueDeadline', 'publishWidgetSnapshot'];
function publish(habits, options = {}) {
  const done = options.done || {};
  const progress = options.progress || {};
  const data = options.data || {};
  const suggestion = options.suggestion || selector.getNextWaveSuggestion(habits, done, progress, now, data);
  let published;
  const context = vm.createContext({ HABITS:habits, state:{ done, progress }, rhythmWeatherData:data, userOrder:[], widgetRecommendationTiming,
    getPreferenceWindowsMap:() => ({}), getNextWaveRefreshDelay:() => 300000,
    recentCompletionCue:options.completionCue || null, recentNextWaveProgressCue:null,
    FORECAST_COPY_MAX_AGE_MS:5400000, COMPLETION_CUE_WINDOW_MS:900000,
    window:{ WavelengthNative:{ isNative:true, widgets:{ publish:value => { published = value; } } } },
  });
  vm.runInContext(basic.map(name => box.extract(source, name)).join('\n'), context);
  assert.equal(context.publishWidgetSnapshot(now, suggestion), published);
  return published;
}

test('an open indoor habit retains its identity past soft selection changes only until exact full-fit cutoff', () => {
  const snapshot = publish([habit, other]);
  assert.equal(snapshot.nextWave.habitId, habit.id);
  assert.equal(snapshot.nextWave.eyebrow, 'Ideal now');
  assert.equal(snapshot.nextRefreshAt, '2026-09-30T12:05:00.000Z');
  assert.equal(snapshot.nextWave.freshUntil, '2026-09-30T12:15:00.000Z');
  assert.equal(snapshot.nextWave.retainUntil, '2026-09-30T14:40:00.001Z');
  assert.equal(snapshot.schemaVersion, 1);
  assert.ok(!JSON.stringify(snapshot).includes('recommendationRetainUntil'));
});

test('environment, daylight and solar or transient cues cannot authorize retention', () => {
  for (const variant of [
    { ...habit, context:{ ...habit.context, setting:'outdoor' } },
    { ...habit, context:{ ...habit.context, daylight:'required' } },
    { ...habit, context:{ ...habit.context, purpose:'protection' } },
    { ...habit, rhythm:{ type:'sunset' } },
  ]) {
    assert.equal(publish([variant, other]).nextWave.retainUntil, undefined);
  }
  const forecast = { ...selector.getNextWaveSuggestion([habit, other], {}, {}, now, {}),
    reason:'forecast-conditions', detail:'Rain 70%', forecastEvidence:{ acquiredAt:now.getTime() - 30 * 60000 },
    recommendationBoundaryAt:now.getTime() + 2 * 3600000 };
  widgetRecommendationTiming.set(forecast, { retainUntil:now.getTime() + 3 * 3600000 });
  const wet = publish([habit], { suggestion:forecast });
  assert.equal(wet.nextWave.freshUntil, '2026-09-30T13:00:00.000Z');
  assert.equal(wet.nextWave.retainUntil, undefined);
  const paused = publish([habit, other], { completionCue:{ dateKey:day, habitId:'a-completed-habit', completedAt:now.getTime() } });
  assert.equal(paused.nextWave.retainUntil, undefined);
});

test('absent, out-of-window, completed or removed habits do not get a retainable record', () => {
  for (const snapshot of [publish([]), publish([other]), publish([{...habit, days:[4]}]),
    publish([habit], { done:{ [day]:{ [habit.id]:true } } })]) {
    assert.equal(snapshot.nextWave.habitId, '');
    assert.equal(snapshot.nextWave.retainUntil, undefined);
  }
  const stale = selector.getNextWaveSuggestion([habit, other], {}, {}, now, {});
  for (const snapshot of [publish([], { suggestion:stale }),
    publish([habit], { suggestion:stale, done:{ [day]:{ [habit.id]:true } } })]) {
    assert.equal(snapshot.nextWave.habitId, '', 'do not publish an outdated selection against current rows');
    assert.equal(snapshot.nextWave.action, '');
    assert.equal(snapshot.nextWave.retainUntil, undefined);
  }
});

test('a better forecast window stops being advertised as ahead when it begins', () => {
  const beach = selector.defaults.find(h => h.id === 'beach');
  const data = { isDay:true, weatherObservedAt:now.getTime(), hourlyForecastFetchedAt:now.getTime(), hourlyForecast:{ timezone:'UTC', entries:[12,13,14].map(hour => ({
    time:`${day}T${hour}:00`, apparentTemperature:82, uv:2, precipitationProbability:hour === 12 ? 80 : 30, isDay:true, aqi:43,
  })) } };
  const snapshot = publish([beach], { data });
  assert.equal(snapshot.nextWave.state, 'forecast-window');
  assert.equal(snapshot.nextWave.freshUntil, '2026-09-30T13:00:00.000Z');
  assert.equal(snapshot.nextWave.retainUntil, undefined);
});

test('WidgetKit live views do not emit a recovery CTA as visible or accessibility copy', () => {
  assert.doesNotMatch(swift, /Open (?:Favorable|Wavelength)|one useful habit|Open the app for|Refresh today’s progress|arrow\.up\.forward\.app/i);
  assert.match(swift, /case \.systemMedium:[\s\S]*?nextWaveView\(nextWave\)[\s\S]*?else\s*\{\s*smallWidgetView\s*\}/);
});
