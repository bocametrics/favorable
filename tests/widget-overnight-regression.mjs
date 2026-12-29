// Generates Swift probes from the production publisher, plugin, reader, provider and view.
// See widget-overnight-native.swift for running without a bundle or App Group entitlement.
// Overnight candidate: fixtures additionally carry the publisher's precomputed
// progress-only next-day entry, and the probe drives the reader/provider per zone.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import vm from 'node:vm';

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../index.html');
const test = read('./widget-publication-regression.mjs');
const extract = vm.runInNewContext(test.slice(test.indexOf('function extractFunction('),
  test.indexOf('for (const [label, htmlPath]')) + '\nextractFunction', { assert });
const cases = [
  ['NY spring-forward', 'America/New_York', '2026-03-08', '2026-03-09T04:00:00Z', 23],
  ['NY fall-back', 'America/New_York', '2026-11-01', '2026-11-02T05:00:00Z', 25],
  ['Kathmandu quarter-hour offset', 'Asia/Kathmandu', '2026-11-01', '2026-11-01T18:15:00Z', 24],
];
const fixtures = cases.map(([label, zone, day, midnight, hours]) => {
  process.env.TZ = zone;
  const start = new Date(`${day}T00:00:00`);
  const next = new Date(midnight);
  assert.equal(next - start, hours * 3_600_000, label);
  const now = new Date(next - 20 * 60_000);
  const open = { id:'open', icon:'🌱', text:'Stretch', targetLabel:'5 min', measurement:'check' };
  const closed = { ...open, id:'closed', text:'Read' };
  const calls = [];
  const context = vm.createContext({
    HABITS:[open, closed], ALL_HABITS:[open, closed], habitCatalogState:null,
    state:{done:{[day]:{closed:true}},progress:{}}, userOrder:[],
    rhythmWeatherData:{}, getPreferenceWindowsMap:() => ({}), getNextWaveRefreshDelay:() => 300_000,
    recentCompletionCue:null, recentNextWaveProgressCue:null,
    window:{WavelengthNative:{isNative:true, widgets:{publish:value => calls.push(value)}}},
  });
  const names = ['dateKey', 'normalizeHabitDays', 'isHabitScheduledOn', 'getScheduledHabits',
    'isHabitActiveOnDate', 'isValidDateKey', 'getHabitsActiveOnDate', 'getOvernightWidgetHabits',
    'buildOvernightWidgetSnapshot',
    'normalizeMeasurementConfig', 'getHabitProgress', 'isHabitProgressComplete', 'buildWidgetSnapshot',
    'getWidgetSnapshotExpiry', 'getWidgetSuggestionFreshUntil', 'getWidgetTransientCueDeadline', 'publishWidgetSnapshot'];
  vm.runInContext(names.map(name => extract(html, name)).join('\n'), context);
  for (const date of [now, new Date(next.getTime() + 5 * 3_600_000)]) {
    assert.equal(context.publishWidgetSnapshot(date, {reason:'ideal-now', eyebrow:'Ideal now', habitId:'open',
      title:open.text, icon:open.icon, targetLabel:open.targetLabel, action:'View habit'}), calls.at(-1));
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].dayKey, day);
  assert.equal(Date.parse(calls[0].expiresAt), +next);
  assert.equal(calls[0].progress.completed, 1);
  assert.equal(calls[1].progress.completed, 0);
  assert.ok(calls[0].nextDay, `${label}: publisher must precompute the overnight entry`);
  const overnight = JSON.parse(JSON.stringify(calls[0].nextDay));
  const nextNoon = new Date(next.getTime() + 12 * 3_600_000);
  assert.equal(overnight.dayKey, `${nextNoon.getFullYear()}-${String(nextNoon.getMonth() + 1).padStart(2, '0')}-${String(nextNoon.getDate()).padStart(2, '0')}`,
    `${label}: overnight entry is bound to the next local day`);
  const overnightExpiry = new Date(nextNoon.getFullYear(), nextNoon.getMonth(), nextNoon.getDate() + 1);
  assert.equal(Date.parse(overnight.expiresAt), +overnightExpiry,
    `${label}: overnight entry expires at the following local midnight`);
  assert.deepEqual(overnight.progress, { completed: 0, total: 2 },
    `${label}: overnight progress records no completions and keeps tomorrow's effective denominator`);
  return {label, midnight, zone, prior:calls[0], fresh:calls[1], overnight};
});

function once(source, before, after) {
  assert.equal(source.split(before).length, 2, `Production seam changed: ${before}`);
  return source.replace(before, after);
}
let view = read('../ios/App/WavelengthWidget/WavelengthWidget.swift');
assert.equal(view.split('\n@main\n').length, 2);
view = once(view.split('\n@main\n')[0], '@Environment(\\.widgetFamily) private var widgetFamily', 'let widgetFamily: WidgetFamily');
view = once(view, 'FileManager.default.containerURL(\n            forSecurityApplicationGroupIdentifier: WavelengthWidgetConstants.appGroupIdentifier\n        )', 'probeContainer');
let plugin = read('../ios/App/App/WidgetSnapshotPlugin.swift');
plugin = once(plugin, 'import Capacitor\n', '');
plugin = once(plugin, '@objc(WidgetSnapshotPlugin)\nclass WidgetSnapshotPlugin: CAPPlugin, CAPBridgedPlugin {', 'class WidgetSnapshotPlugin {');
const bridgeOnly = /^    let pluginMethods: \[CAPPluginMethod\] = \[\n[\s\S]*?^    \]\n|^    @objc func (?:checkStartupEvidence|recordTrackerPresence|takeWidgetHabitLink)\(_ call: CAPPluginCall\) \{\n[\s\S]*?^    \}\n/gm;
assert.equal([...plugin.matchAll(bridgeOnly)].length, 4, 'remove only the Capacitor registration and non-publisher endpoints');
plugin = plugin.replace(bridgeOnly, '');
plugin = once(plugin, '@objc func publish', 'func publish');
plugin = once(plugin, 'FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: NativeStartupEvidence.appGroupIdentifier)', 'probeContainer');
plugin = once(plugin, 'WidgetCenter.shared.reloadTimelines(ofKind: "WavelengthWidget")', 'probeReloads += 1');
if (process.argv[2]) {
  writeFileSync(process.argv[2], [view, plugin, `private let widgetFixtures = #"${JSON.stringify(fixtures)}"#`, read('./widget-overnight-native.swift')].join('\n'));
}
console.log('PASS overnight publisher: both DST transitions and a fractional-offset timezone, with precomputed progress-only overnight entries');
