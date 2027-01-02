import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const builds = [
  ['mobile', path.resolve(here, '../index.html')],
  ['desktop', path.resolve(here, 'fixtures/friday_app_2026-07-12.html')],
];

async function assertStaleEnvironmentalResponses(html, label) {
  for (const change of ['generation','day','zone','offset']) {
    let day='2026-08-30', zone='America/New_York', offset=240, release, fetches=0, updates=0;
    const box={Date:class extends Date{getTimezoneOffset(){return offset;}},
      Intl:{DateTimeFormat:()=>({resolvedOptions:()=>({timeZone:zone})})}, dateKey:()=>day,
      AbortController, ENVIRONMENT_REQUEST_TIMEOUT_MS:1000, setTimeout:()=>1,clearTimeout:()=>{},
      getLocation:()=>new Promise(resolve=>release=resolve), fetch:()=>{fetches++;throw Error('stale request reached fetch');},
      refreshRhythmAnchorLabels:()=>{},renderNextWave:()=>{},updateRhythmAnchors:()=>updates++};
    vm.createContext(box);
    vm.runInContext(`let rhythmWeatherRefreshPromise=null,rhythmWeatherGeneration=1,rhythmWeatherReadyGeneration=1,rhythmWeatherController=null;\n`+
      ['getLocalClockSignature','renderInsights'].map(n=>extractFunction(html,n)).join('\n'),box);
    const pending=vm.runInContext('renderInsights(new Date())',box);
    if(change==='generation')vm.runInContext('rhythmWeatherGeneration++',box);
    else if(change==='day')day='2026-08-31';else if(change==='zone')zone='America/Chicago';else offset=300;
    release({lat:0,lon:0});await pending;
    assert.equal(fetches,0,`${label}: ${change} discards stale response before requests`);
    assert.equal(updates,0,`${label}: ${change} never publishes stale channels`);
    assert.equal(vm.runInContext('rhythmWeatherReadyGeneration',box),-1);
  }
}

function assertClockReconciliation(html, label, events = false) {
  let day='2026-08-30', zone='America/New_York', offset=240;
  const calls=[], handlers={};
  const box={Date:class extends Date { getTimezoneOffset(){return offset;} }, Intl:{DateTimeFormat:()=>({resolvedOptions:()=>({timeZone:zone})})},
    dateKey:()=>day, LOC_CACHE_KEY:'loc', localStorage:{removeItem:key=>calls.push(`cache:${key}`)},
    clearTimeout:id=>calls.push(`clear:${id}`),
    queueNativeNotificationSync:()=>calls.push('sync'),
    reloadHabits:()=>calls.push('reload'), updateDateDisplay:()=>calls.push('date'),
    renderHabits:()=>calls.push('habits'), renderInsights:()=>calls.push('insights'),
    scheduleNextDateRollover:()=>calls.push('dateTimer'), scheduleNextWaveContextRefresh:()=>calls.push('contextTimer'),
    document:{visibilityState:'visible',addEventListener:(n,f)=>handlers[n]=f}, window:{addEventListener:(n,f)=>handlers[n]=f},
    shouldRefreshEnvironmentalData:()=>false, renderNextWave:()=>calls.push('next'),
    abortSpy:()=>calls.push('abort'), now:{getTimezoneOffset:()=>offset}};
  vm.createContext(box);
  vm.runInContext(['getLocalClockSignature','refreshForDateRollover','reconcileLocalClock'].map(n=>extractFunction(html,n)).join('\n')+`
    let lastRenderedDateKey='2026-08-30', lastLocalClockSignature=getLocalClockSignature(now);
    let rhythmWeatherController, rhythmWeatherData, rhythmWeatherGeneration=4, rhythmWeatherReadyGeneration,
    rhythmWeatherRefreshPromise, environmentLifecycleRefreshAt, nextWaveFocusCue, recentNextWaveProgressCue,
    recentCompletionCue, nextWaveProgressCueTimer, completionCueTimer;
    function seed(){rhythmWeatherController={abort:abortSpy};rhythmWeatherData={uv:5,aqi:4,feel:80};
      rhythmWeatherReadyGeneration=4;rhythmWeatherRefreshPromise={};environmentLifecycleRefreshAt=99;
      nextWaveFocusCue={};recentNextWaveProgressCue={};recentCompletionCue={};nextWaveProgressCueTimer=7;completionCueTimer=8;}
    seed();`,box);
  if(events) for(const [target,event] of [['document','visibilitychange'],['window','pageshow']]) {
    const start=html.lastIndexOf(`${target}.addEventListener('${event}'`);
    assert.ok(start>=0, `${label}: ${event} exists`);
    const end=html.indexOf('\n  });',start);
    assert.ok(end>start);
    vm.runInContext(html.slice(start,end+7),box);
  }
  for(const change of ['day','zone','offset']) {
    vm.runInContext('seed()',box); calls.length=0;
    const generation=vm.runInContext('rhythmWeatherGeneration',box);
    if(change==='day')day='2026-08-31';else if(change==='zone')zone='America/Chicago';else offset=300;
    if(events) handlers[change==='zone'?'pageshow':'visibilitychange']();
    else assert.equal(vm.runInContext('reconcileLocalClock(now)',box),true);
    assert.deepEqual(calls.filter(x=>['abort','reload','date','habits','insights','sync','dateTimer','contextTimer'].includes(x)),
      ['abort','reload','date','habits','insights','sync','dateTimer','contextTimer'],`${label}: ${change} invalidates then rebuilds`);
    assert.equal(vm.runInContext('rhythmWeatherGeneration',box),generation+1);
    assert.equal(vm.runInContext('rhythmWeatherReadyGeneration',box),-1);
    assert.equal(vm.runInContext('environmentLifecycleRefreshAt',box),0);
    for(const name of ['rhythmWeatherController','rhythmWeatherData','rhythmWeatherRefreshPromise','nextWaveFocusCue','recentNextWaveProgressCue','recentCompletionCue','nextWaveProgressCueTimer','completionCueTimer'])
      assert.equal(vm.runInContext(name,box),null,`${label}: ${change} clears ${name}`);
    assert.ok(calls.includes('clear:7')&&calls.includes('clear:8'));
    if(change!=='day')assert.ok(calls.includes('cache:loc'));
  }
}

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} is missing`);
  const signatureEnd = source.indexOf(') {', start);
  assert.notEqual(signatureEnd, -1, `${name} signature does not terminate`);
  const brace = signatureEnd + 2;
  let depth = 0;
  let quote = null;
  let escaped = false;
  let templateExpressionDepth = 0;
  for (let i = brace; i < source.length; i++) {
    const char = source[i];
    if (escaped) { escaped = false; continue; }
    if (quote && char === '\\') { escaped = true; continue; }
    if (quote) {
      if (char === quote && (quote !== '`' || templateExpressionDepth === 0)) quote = null;
      else if (quote === '`' && char === '$' && source[i + 1] === '{') { templateExpressionDepth++; i++; }
      else if (quote === '`' && char === '}' && templateExpressionDepth > 0) templateExpressionDepth--;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') { quote = char; continue; }
    if (char === '{') depth++;
    if (char === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

function loadFunctions(html) {
  const names = [
    'normalizeMeasurementConfig',
    'isConciseRhythmNote',
    'normalizeRhythmConfig',
    'normalizeEnvironmentalReading',
    'normalizeHabitDays',
    'normalizeCustomHabitOverrides',
    'getHabitProgress',
    'adjustHabitProgress',
    'isHabitProgressComplete',
    'dateKey',
    'isHabitScheduledOn',
    'getScheduledHabits',
    'getDailyHabitStats',
    'isValidDateKey',
    'normalizeProgressByDate',
    'normalizeTrackingSnapshot',
    'normalizeTrackingHistory',
    'resolveTrackingConfigForDate',
    'normalizeStoredState',
    'updateMeasuredHabitState',
    'getMeasurementDisplay',
    'reconcileMeasuredDay',
    'calculateLongestScheduledStreak',
    'calculateCurrentStreak',
    'resetHabitDay',
    'reconcileMeasurementTypeChanges',
    'getAqiCategory',
    'getRhythmAnchorText',
    'parseSystemClockTime',
    'formatSystemClockTime',
    'normalizeSystemHabitParams',
    'parseLegacySystemHabitTitle',
    'formatSystemHabitTitle',
    'deriveSystemHabitContext',
    'buildRuntimeHabits',
    ];
  const rhythmPrelude = html.match(/const RHYTHM_TYPES\s*=\s*[^;]+;[\s\S]*?const RHYTHM_LABELS\s*=\s*\{[\s\S]*?\};/);
  assert.ok(rhythmPrelude, 'rhythm constants are missing');
  const systemPrelude = html.match(/const SYSTEM_HABIT_PARAMETER_DEFS\s*=\s*\{[\s\S]*?\n\};/);
  assert.ok(systemPrelude, 'system habit parameter definitions are missing');
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    `${rhythmPrelude[0]}\n${systemPrelude[0]}\n${names.map(name => extractFunction(html, name)).join('\n')}\n` +
    `globalThis.exports = { ${names.join(', ')} };`,
    context,
  );
  return context.exports;
}

for (const [label, htmlPath] of builds) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const {
    normalizeMeasurementConfig,
    normalizeRhythmConfig,
    normalizeEnvironmentalReading,
    normalizeCustomHabitOverrides,
    getHabitProgress,
    adjustHabitProgress,
    isHabitProgressComplete,
    getDailyHabitStats,
    isValidDateKey,
    normalizeProgressByDate,
    normalizeStoredState,
    updateMeasuredHabitState,
    getMeasurementDisplay,
    reconcileMeasuredDay,
    calculateLongestScheduledStreak,
    calculateCurrentStreak,
    resetHabitDay,
    reconcileMeasurementTypeChanges,
    getRhythmAnchorText,
    parseSystemClockTime,
    formatSystemClockTime,
    normalizeSystemHabitParams,
    parseLegacySystemHabitTitle,
    formatSystemHabitTitle,
    deriveSystemHabitContext,
    buildRuntimeHabits,
  } = loadFunctions(html);
  const plain = value => JSON.parse(JSON.stringify(value));

  assert.doesNotMatch(html, /Your evening cue is still open\./,
    `${label}: user-facing sunset guidance avoids technical cue terminology`);
  assert.match(html, /Your evening window is still open\./,
    `${label}: sunset fallback describes the open evening window directly`);

  assert.deepEqual(
    plain(normalizeMeasurementConfig({})),
    { type:'check', target:1, step:1, unit:'' },
    `${label}: legacy habits default to check-once measurement`,
  );
  assert.deepEqual(
    plain(normalizeMeasurementConfig({ measurement:'count', target:3 })),
    { type:'count', target:3, step:1, unit:'' },
    `${label}: count habits use whole-number goals and one-count increments`,
  );
  assert.deepEqual(
    plain(normalizeMeasurementConfig({ measurement:'amount', target:64, step:12, unit:'oz' })),
    { type:'amount', target:64, step:12, unit:'oz' },
    `${label}: amount habit keeps target, increment, and unit`,
  );
  assert.deepEqual(
    plain(normalizeMeasurementConfig({ measurement:'amount', target:0.000001, step:0.0000001, unit:'g' })),
    { type:'check', target:1, step:1, unit:'' },
    `${label}: unusable sub-cent amount precision is rejected`,
  );
  assert.deepEqual(
    plain(normalizeMeasurementConfig({ measurement:'amount', target:1, step:0.01, unit:'g' })),
    { type:'amount', target:1, step:0.01, unit:'g' },
    `${label}: two-decimal amount precision remains supported`,
  );
  assert.deepEqual(
    plain(normalizeMeasurementConfig({ measurement:'amount', target:-4, step:0, unit:'' })),
    { type:'check', target:1, step:1, unit:'' },
    `${label}: malformed legacy measurement settings fall back safely`,
  );

  const defaults = [{ id:'water' }, { id:'pushups' }];
  assert.equal(normalizeEnvironmentalReading(8.4), 8.4, `${label}: environmental readings retain decimal precision`);
  assert.equal(normalizeEnvironmentalReading(-12.5), -12.5, `${label}: negative temperatures remain valid by default`);
  assert.equal(normalizeEnvironmentalReading(-1, 0), null, `${label}: a nonnegative domain rejects negative readings`);
  for (const invalidReading of [null, undefined, '8.4', true, NaN, Infinity]) {
    assert.equal(
      normalizeEnvironmentalReading(invalidReading),
      null,
      `${label}: environmental readings reject null, coercible, and nonfinite values`,
    );
  }
  assert.deepEqual(
    plain(normalizeRhythmConfig({ type:'uv-above', threshold:8.2, note:'Move indoors' })),
    { type:'uv-above', threshold:8.2, note:'Move indoors' },
    `${label}: valid decimal rhythm thresholds retain decision precision`,
  );
  for (const malformedThreshold of ['50', true, null]) {
    assert.equal(
      normalizeRhythmConfig({ type:'aqi-below', threshold:malformedThreshold }),
      null,
      `${label}: rhythm thresholds reject coerced nonnumber values`,
    );
    assert.throws(
      () => normalizeCustomHabitOverrides({ water:{ rhythm:{ type:'aqi-below', threshold:malformedThreshold } } }, defaults, true),
      /rhythm|threshold/i,
      `${label}: strict imports reject malformed rhythm threshold types`,
    );
  }
  const legacyRhythms = plain(normalizeCustomHabitOverrides({
    hydrate:{ rhythm:{ type:'temp-above', threshold:85, note:'Extra water; electrolytes after hours of sweating' } },
    beach:{ rhythm:{ type:'aqi-below', threshold:100, note:'More favorable window for outdoor movement' } },
    sunscreen:{ rhythm:{ type:'uv-above', threshold:3, note:'Sun protection matters now' } },
  }, [{ id:'hydrate' }, { id:'beach' }, { id:'sunscreen' }], false));
  assert.deepEqual(legacyRhythms, {
    hydrate:{ rhythm:{ type:'temp-above', threshold:85, note:'Drink extra water' } },
    beach:{ rhythm:{ type:'aqi-below', threshold:100 } },
    sunscreen:{ rhythm:{ type:'uv-above', threshold:3, note:'Use sun protection' } },
  }, `${label}: exact former default notes migrate before concise-note validation`);
  for (const denseNote of [
    'Hydrate; avoid heat — now',
    'Anchor: move indoors',
    'AQI is at most 50',
    'Temperature exceeds 90',
    'UV reached 3',
    'X'.repeat(61),
  ]) {
    assert.equal(
      normalizeRhythmConfig({ type:'temp-above', threshold:85, note:denseNote }, true),
      null,
      `${label}: strict rhythm validation rejects dense note copy`,
    );
    assert.deepEqual(
      plain(normalizeRhythmConfig({ type:'temp-above', threshold:85, note:denseNote }, false)),
      { type:'temp-above', threshold:85 },
      `${label}: local legacy data keeps its anchor while dropping only an invalid note`,
    );
    assert.throws(
      () => normalizeCustomHabitOverrides({ water:{ rhythm:{ type:'temp-above', threshold:85, note:denseNote } } }, defaults, true),
      /rhythm|note/i,
      `${label}: strict imports reject dense rhythm notes`,
    );
  }
  assert.equal(
    getRhythmAnchorText({ type:'aqi-below', threshold:50 }, { feel:92 }),
    'Outdoor range · AQI 50 or lower',
    `${label}: a forecast-only partial result keeps the AQI threshold visible`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'uv-above', threshold:3 }, { aqi:43 }),
    'Sun protection at UV 3+',
    `${label}: an AQI-only partial result keeps the UV threshold visible`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'temp-below', threshold:50 }, { feel:null }),
    'Cold guidance below 50°F',
    `${label}: null feels-like data never becomes a favorable zero reading`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'aqi-below', threshold:49.6 }, { aqi:49.5 }),
    '🍃 AQI 49.5 · Good air quality',
    `${label}: AQI labels preserve the exact decimal and explain the reading instead of the threshold math`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'aqi-below', threshold:100 }, { aqi:78 }),
    '🍃 AQI 78 · Moderate air quality',
    `${label}: AQI copy names the standard category when the cue is active`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'aqi-below', threshold:100 }, { aqi:121 }),
    'AQI 121 · Unhealthy for sensitive groups',
    `${label}: AQI copy remains useful when the configured cue is not active`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'aqi-below', threshold:100 }, { aqi:-1 }),
    'Outdoor range · AQI 100 or lower',
    `${label}: negative AQI is invalid rather than favorable`,
  );
  for (const [aqi, category] of [
    [50, 'Good air quality'], [50.1, 'Moderate air quality'],
    [100, 'Moderate air quality'], [100.1, 'Unhealthy for sensitive groups'],
    [150, 'Unhealthy for sensitive groups'], [150.1, 'Unhealthy air quality'],
    [200, 'Unhealthy air quality'], [200.1, 'Very unhealthy air quality'],
    [300, 'Very unhealthy air quality'], [300.1, 'Hazardous air quality'],
  ]) {
    assert.equal(
      getRhythmAnchorText({ type:'aqi-below', threshold:500 }, { aqi }),
      `🍃 AQI ${aqi} · ${category}`,
      `${label}: AQI ${aqi} uses the correct category boundary`,
    );
  }
  assert.equal(
    getRhythmAnchorText({ type:'temp-above', threshold:85, note:'Drink extra water' }, { feel:96.2 }),
    '🔥 Feels like 96.2°F · Drink extra water',
    `${label}: active heat copy leads with the reading and a concise action`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'temp-above', threshold:85 }, { feel:78 }),
    'Feels like 78°F · Heat guidance above 85°F',
    `${label}: inactive heat copy avoids restating threshold math`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'temp-below', threshold:50, note:'Add a warm layer' }, { feel:42 }),
    '❄️ Feels like 42°F · Add a warm layer',
    `${label}: active cold copy leads with the reading and a concise action`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'temp-below', threshold:50 }, { feel:55 }),
    'Feels like 55°F · Cold guidance below 50°F',
    `${label}: inactive cold copy avoids restating threshold math`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'uv-above', threshold:3, note:'Use sun protection' }, { uv:3.9 }),
    '☀️ UV 3.9 · Use sun protection',
    `${label}: UV copy uses the same concise reading-and-action pattern`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'uv-above', threshold:3 }, { uv:2.1 }),
    'UV 2.1 · Sun protection at 3+',
    `${label}: inactive UV copy avoids threshold narration`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'sunrise' }, { sunrise:'6:58 AM' }),
    '🌅 Sunrise 6:58 AM · Get morning light',
    `${label}: sunrise copy is concise and action-led`,
  );
  assert.equal(
    getRhythmAnchorText({ type:'sunset' }, { sunset:'7:44 PM' }),
    '🌇 Sunset 7:44 PM · Start winding down',
    `${label}: sunset copy is concise and action-led`,
  );
  for (const text of [
    getRhythmAnchorText({ type:'temp-above', threshold:85, note:'Drink extra water' }, { feel:96.2 }),
    getRhythmAnchorText({ type:'uv-above', threshold:3, note:'Use sun protection' }, { uv:3.9 }),
    getRhythmAnchorText({ type:'aqi-below', threshold:100 }, { aqi:42 }),
  ]) {
    assert.doesNotMatch(text, /—|;|is at most|exceeds|reached/, `${label}: live rhythm copy avoids dense comparison prose`);
  }
  assert.deepEqual(
    plain(normalizeCustomHabitOverrides({
      water: { measurement:'amount', target:64, step:12, unit:'oz' },
      pushups: { measurement:'count', target:20 },
    }, defaults, true)),
    {
      water: { measurement:'amount', target:64, step:12, unit:'oz' },
      pushups: { measurement:'count', target:20 },
    },
    `${label}: valid measurement overrides survive strict backup validation`,
  );
  assert.throws(
    () => normalizeCustomHabitOverrides({ water: { measurement:'amount', target:64, step:12, unit:'' } }, defaults, true),
    /measurement|unit/i,
    `${label}: amount imports require a unit`,
  );
  assert.throws(
    () => normalizeCustomHabitOverrides({ water:{ measurement:'amount', target:1, step:0.001, unit:'g' } }, defaults, true),
    /measurement/i,
    `${label}: imported amounts cannot exceed supported display precision`,
  );
  for (const invalidAmount of [
    { measurement:'amount', target:'64', step:12, unit:'oz' },
    { measurement:'amount', target:true, step:1, unit:'oz' },
    { measurement:'amount', target:64, step:'12', unit:'oz' },
    { measurement:'amount', target:64, step:true, unit:'oz' },
    { measurement:'amount', target:64, step:12, unit:true },
    { measurement:'amount', target:64, step:12, unit:7 },
  ]) {
    assert.throws(
      () => normalizeCustomHabitOverrides({ water:invalidAmount }, defaults, true),
      /measurement/i,
      `${label}: strict imports reject nonnumeric Amount goal and increment types`,
    );
  }
  assert.throws(
    () => normalizeCustomHabitOverrides({ pushups: { measurement:'count', target:2.5 } }, defaults, true),
    /measurement|whole-number|target/i,
    `${label}: count imports require a whole-number target`,
  );
  assert.deepEqual(
    plain(normalizeCustomHabitOverrides({ water: { text:'Hydrate', measurement:'amount', target:-1, step:0, unit:'' } }, defaults, false)),
    { water: { text:'Hydrate' } },
    `${label}: malformed legacy measurement fields are omitted without losing valid edits`,
  );

  const water = { id:'water', measurement:'amount', target:64, step:12, unit:'oz' };
  const pushups = { id:'pushups', measurement:'count', target:3 };
  assert.equal(getHabitProgress({ water:true }, {}, water), null, `${label}: a recorded completion never invents a measured quantity`);
  assert.equal(getHabitProgress({}, { water:24 }, water), 24, `${label}: stored numeric progress takes precedence`);
  assert.equal(getHabitProgress({}, { water:-5 }, water), 0, `${label}: invalid negative progress is ignored`);
  assert.equal(adjustHabitProgress(60, water, 1), 72, `${label}: amount increments may cross the target by one configured serving`);
  assert.equal(adjustHabitProgress(72, water, 1), 72, `${label}: completed amounts stop incrementing`);
  assert.equal(adjustHabitProgress(72, water, -1), 60, `${label}: subtract reverses one full amount increment`);
  assert.equal(adjustHabitProgress(0, water, -1), 0, `${label}: measured progress cannot go below zero`);
  assert.equal(adjustHabitProgress(2, pushups, 1), 3, `${label}: count habits increment by one`);
  assert.equal(isHabitProgressComplete(water, 60), false, `${label}: amount habits remain incomplete below target`);
  assert.equal(isHabitProgressComplete(water, 72), true, `${label}: amount habits complete at or above target`);
  assert.equal(isHabitProgressComplete(pushups, 3), true, `${label}: count habits complete at target`);

  const day = new Date(2026, 7, 27, 12);
  const measuredHabits = [
    { id:'check' },
    pushups,
    water,
    { id:'other-day', measurement:'count', target:2, days:[5] },
  ];
  const doneByDate = { '2026-08-27': { check:true, water:true } };
  const progressByDate = { '2026-08-27': { pushups:2, water:72, 'other-day':2 } };
  let stats = getDailyHabitStats(doneByDate, measuredHabits, day, 5, progressByDate);
  assert.deepEqual(
    { scheduled:stats.scheduledCount, done:stats.doneCount, target:stats.target, pct:stats.pct },
    { scheduled:3, done:2, target:3, pct:67 },
    `${label}: daily totals count completed habits, not individual increments`,
  );
  progressByDate['2026-08-27'].pushups = 3;
  doneByDate['2026-08-27'].pushups = true;
  stats = getDailyHabitStats(doneByDate, measuredHabits, day, 5, progressByDate);
  assert.equal(stats.doneCount, 3, `${label}: reaching a measured goal completes exactly one habit`);
  assert.equal(
    getDailyHabitStats({ '2026-08-27': { pushups:true } }, [pushups], day).doneCount,
    1,
    `${label}: legacy measured completions remain complete without numeric progress`,
  );

  const validationHabits = [
    { id:'water', measurement:'amount', target:64, step:12, unit:'oz' },
    { id:'pushups', measurement:'count', target:20 },
    { id:'check' },
  ].map(habit => ({ ...habit, trackingHistory:{
    initial:{ ...normalizeMeasurementConfig(habit), planningMinutes:null }, changes:[],
  } }));
  const unknownTrackingHabits = validationHabits.map(({ trackingHistory, ...habit }) => habit);
  assert.deepEqual(plain(normalizeProgressByDate({ '2026-08-27':{ check:1, pushups:1.5, water:12.34 } }, unknownTrackingHabits, true)),
    { '2026-08-27':{ check:1, pushups:1.5, water:12.34 } },
    `${label}: unknown legacy configurations preserve quantities without assigning today's kind or units`);
  assert.equal(isValidDateKey('2026-08-27'), true, `${label}: real calendar dates are accepted`);
  assert.equal(isValidDateKey('2026-99-99'), false, `${label}: impossible calendar dates are rejected`);
  assert.deepEqual(
    plain(normalizeProgressByDate({ '2026-08-27': { water:24, pushups:2 } }, validationHabits, true)),
    { '2026-08-27': { water:24, pushups:2 } },
    `${label}: valid numeric progress survives strict validation`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-08-27': { water:-1 } }, validationHabits, true),
    /progress/i,
    `${label}: imported progress cannot be negative`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-08-27': { unknown:2 } }, validationHabits, true),
    /unknown habit/i,
    `${label}: imported progress cannot target unknown habits`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-99-99':{ water:12 } }, validationHabits, true),
    /date/i,
    `${label}: imported progress rejects impossible calendar dates`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-08-27':{ check:1 } }, validationHabits, true),
    /check/i,
    `${label}: Check once habits cannot carry numeric progress`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-08-27':{ pushups:1.5 } }, validationHabits, true),
    /count/i,
    `${label}: Count progress must remain whole-numbered`,
  );
  assert.throws(
    () => normalizeProgressByDate({ '2026-08-27':{ water:12.345 } }, validationHabits, true),
    /amount|precision/i,
    `${label}: Amount progress cannot exceed supported precision`,
  );
  assert.deepEqual(
    plain(normalizeProgressByDate({ bad:{ water:2 }, '2026-08-27':{ water:12, unknown:3, pushups:-1, check:1 } }, validationHabits, false)),
    { '2026-08-27': { water:12 } },
    `${label}: malformed legacy progress is omitted while valid entries survive`,
  );
  const legacyState = normalizeStoredState({ done:{ '2026-08-27':{ water:true } } }, defaults, false);
  assert.deepEqual(plain(legacyState.progress), {}, `${label}: old state without progress loads unchanged`);
  assert.deepEqual(plain(legacyState.done), { '2026-08-27':{ water:true } }, `${label}: old Boolean completion history is preserved`);
  assert.throws(
    () => normalizeStoredState({ done:{}, streak:'4' }, validationHabits, true),
    /streak/i,
    `${label}: strict imports reject malformed streak metadata`,
  );
  assert.throws(
    () => normalizeStoredState({ done:{}, week:[] }, validationHabits, true),
    /week/i,
    `${label}: strict imports reject malformed weekly metadata`,
  );
  const historicalSnapshot = normalizeStoredState({
    done:{ '2026-08-26':{ water:true } },
    progress:{ '2026-08-26':{ water:60 } },
  }, [{ ...validationHabits[0], target:80 }], true);
  assert.equal(historicalSnapshot.done['2026-08-26'].water, true, `${label}: strict imports preserve explicit historical completion snapshots across later goal edits`);

  const mutableDone = {};
  const mutableProgress = {};
  let change = updateMeasuredHabitState(mutableDone, mutableProgress, [water], day, 'water', 1);
  assert.deepEqual(plain(change), { progress:12, complete:false, changed:true }, `${label}: first amount increment is recorded without completing the habit`);
  for (let i = 0; i < 5; i++) change = updateMeasuredHabitState(mutableDone, mutableProgress, [water], day, 'water', 1);
  assert.equal(change.progress, 72, `${label}: repeated amount increments may cross the target`);
  assert.equal(change.complete, true, `${label}: crossing the amount target marks the habit complete`);
  assert.equal(mutableDone['2026-08-27'].water, true, `${label}: measured completion synchronizes the legacy done map`);
  change = updateMeasuredHabitState(mutableDone, mutableProgress, [water], day, 'water', -1);
  assert.equal(change.progress, 60, `${label}: subtract removes one configured amount increment`);
  assert.equal(change.complete, false, `${label}: dropping below target unmarks completion`);
  assert.equal(Object.hasOwn(mutableDone['2026-08-27'], 'water'), false, `${label}: legacy done map is cleared below target`);
  assert.equal(updateMeasuredHabitState(mutableDone, mutableProgress, [{ id:'check' }], day, 'check', 1), null, `${label}: check-once habits stay on the existing toggle path`);

  assert.deepEqual(
    plain(getMeasurementDisplay(pushups, 2)),
    { summary:'2 / 3', incrementLabel:'+1', pct:67 },
    `${label}: count progress has a concise card display`,
  );
  assert.deepEqual(
    plain(getMeasurementDisplay(water, 24)),
    { summary:'24 / 64 oz', incrementLabel:'+12 oz', pct:38 },
    `${label}: amount progress includes its unit and increment`,
  );
  assert.deepEqual(
    plain(getMeasurementDisplay(water, 72)),
    { summary:'72 / 64 oz', incrementLabel:'+12 oz', pct:100 },
    `${label}: progress display caps only its visual percentage, not the recorded amount`,
  );

  const changedDone = { '2026-08-27':{ water:true } };
  const changedProgress = { '2026-08-27':{ water:72 } };
  reconcileMeasuredDay(changedDone, changedProgress, [{ ...water, target:80 }], day);
  assert.equal(changedDone['2026-08-27'].water, true, `${label}: raising a goal never erases recorded completion evidence`);
  reconcileMeasuredDay(changedDone, changedProgress, [water], day);
  assert.equal(changedDone['2026-08-27'].water, true, `${label}: later goal changes retain the recorded completion`);
  assert.equal(changedProgress['2026-08-27'].water, 72, `${label}: goal edits never rewrite the recorded amount`);

  const measuredHistory = {
    '2026-08-25':{ pushups:3 },
    '2026-08-26':{ pushups:3 },
    '2026-08-27':{ pushups:2 },
  };
  const measuredDoneHistory = {
    '2026-08-25':{ pushups:true },
    '2026-08-26':{ pushups:true },
  };
  assert.equal(
    calculateCurrentStreak(measuredDoneHistory, [pushups], day, 1, measuredHistory),
    2,
    `${label}: incomplete measured progress today preserves the completed measured streak through yesterday`,
  );
  assert.equal(
    calculateLongestScheduledStreak(measuredDoneHistory, [pushups], day, 1, measuredHistory),
    2,
    `${label}: longest streak scans measured dates while honoring saved completion snapshots`,
  );
  const historicalGoalEdit = getDailyHabitStats(
    { '2026-08-26':{ water:true } },
    [{ ...water, target:80 }],
    new Date(2026, 7, 26, 12),
    1,
    { '2026-08-26':{ water:72 } },
  );
  assert.equal(historicalGoalEdit.doneCount, 1, `${label}: a saved historical completion survives later goal increases`);

  const resetState = {
    done:{ '2026-08-26':{ water:true }, '2026-08-27':{ water:true } },
    progress:{ '2026-08-26':{ water:72 }, '2026-08-27':{ water:24 } },
  };
  assert.equal(resetHabitDay(resetState, day), '2026-08-27', `${label}: reset resolves one supplied date key`);
  assert.deepEqual(plain(resetState), {
    done:{ '2026-08-26':{ water:true } },
    progress:{ '2026-08-26':{ water:72 } },
  }, `${label}: reset clears completion and progress for exactly the same date`);

  // Legacy utility behavior only: editor/create/reset paths explicitly prohibit this
  // destructive reconciler; dated migration preservation is exercised in browser.
  const convertedDone = { '2026-08-27':{ water:true, check:true } };
  const convertedProgress = {
    '2026-08-26':{ water:60 },
    '2026-08-27':{ water:72 },
  };
  reconcileMeasurementTypeChanges(
    convertedDone,
    convertedProgress,
    [water, { id:'check' }],
    [{ id:'water', measurement:'count', target:3 }, { id:'check', measurement:'amount', target:8, step:2, unit:'oz' }],
    day,
  );
  assert.equal(Object.hasOwn(convertedProgress, '2026-08-26'), false, `${label}: a type change purges incompatible numeric history on earlier dates`);
  assert.deepEqual(plain(convertedProgress['2026-08-27'] || {}), { check:8 }, `${label}: Amount-to-Count clears incompatible progress while Check-to-Amount materializes its completed target`);
  assert.equal(Object.hasOwn(convertedDone['2026-08-27'], 'water'), false, `${label}: Amount-to-Count conversion clears incompatible completion`);
  assert.equal(convertedDone['2026-08-27'].check, true, `${label}: Check-once conversion preserves an existing completion snapshot`);
  reconcileMeasuredDay(
    convertedDone,
    convertedProgress,
    [{ id:'check', measurement:'amount', target:10, step:2, unit:'oz' }],
    day,
  );
  assert.equal(convertedProgress['2026-08-27'].check, 8, `${label}: a later goal edit keeps the amount established at conversion`);
  assert.equal(convertedDone['2026-08-27'].check, true, `${label}: even legacy utility fixtures retain already-recorded completion across a later goal edit`);

  const resetDefaultsDone = {
    '2026-08-26':{ water:true },
    '2026-08-27':{ water:true },
  };
  const resetDefaultsProgress = {
    '2026-08-26':{ water:72 },
    '2026-08-27':{ water:24 },
  };
  reconcileMeasurementTypeChanges(resetDefaultsDone, resetDefaultsProgress, [water], [{ id:'water' }], day);
  assert.deepEqual(plain(resetDefaultsProgress), {}, `${label}: restoring Check-once defaults removes all incompatible measured progress`);
  assert.doesNotThrow(
    () => normalizeStoredState({ done:resetDefaultsDone, progress:resetDefaultsProgress }, [{ id:'water' }], true),
    `${label}: reset-default state remains valid for strict backup import`,
  );

  assert.match(html, /class=["']eh-measurement["']/, `${label}: Manage rows need a measurement type selector`);
  assert.doesNotMatch(html, /<span class=["']habit-badge["']>/, `${label}: daily cards must not display unused weight metadata`);
  assert.doesNotMatch(html, /class=["']eh-weight["']/, `${label}: Manage no longer exposes the obsolete weight selector`);
  assert.match(html, /class="eh-identity-row eh-system-title"[\s\S]*?<span class="eh-system-name"><textarea class="eh-text" rows="1" \$\{editableSystemName \? [^\n]+? : 'readonly'\} aria-label="Habit name">/, `${label}: system habits show the name in the shared identity field with conditional editability`);
  assert.match(html, /value=["']check["'][^>]*>Check once</, `${label}: Manage supports check-once habits`);
  assert.match(html, /value=["']count["'][^>]*>Count</, `${label}: Manage supports count habits`);
  assert.match(html, /value=["']amount["'][^>]*>Amount</, `${label}: Manage supports amount habits`);
  assert.match(html, /class=["']eh-target["']/, `${label}: measured habits expose a target input`);
  assert.match(html, /class=["']eh-step["']/, `${label}: amount habits expose an increment input`);
  assert.match(html, /class=["']eh-unit["']/, `${label}: amount habits expose a unit input`);
  assert.match(html, /class=["']progress-step progress-minus["']/, `${label}: measured cards need a subtract control`);
  assert.match(html, /class=["']progress-step progress-plus["']/, `${label}: measured cards need an add control`);
  assert.match(html, /class=["']progress-stepper["'][^>]*>[\s\S]*?progress-plus[\s\S]*?progress-minus/, `${label}: plus button sits above minus in the stepper`);
  assert.match(html, /\.progress-stepper\s*\{[^}]*transform:\s*translateY\(-2px\)/, `${label}: stepper is optically centered above the bottom progress bar`);
  assert.match(html, /class=["']progress-chip["']/, `${label}: measured cards display progress in a compact inline chip`);
  assert.match(html, /class=["']progress-step-copy["']/, `${label}: measured cards explain the per-tap increment outside the button`);
  assert.match(html, /class=["']progress-edge["']/, `${label}: measured cards place progress on the card bottom edge`);
  assert.match(html, /class=["']progress-stepper["']/, `${label}: measured controls use a dedicated trailing rail`);
  assert.doesNotMatch(html, /<div class=["']progress-meter["']/, `${label}: measured cards must not render the wrapping meter row`);
  assert.match(html, /\.habit\s*\{[^}]*height:\s*104px[^}]*min-height:\s*104px/s, `${label}: every habit card uses the same fixed height`);
  assert.doesNotMatch(html, /id=["']reorderBtn["']/, `${label}: Home no longer exposes a separate Reorder action`);
  assert.match(html, /id=["']manageCategoryView["'][^>]*hidden[^>]*inert/, `${label}: habit organization lives in a full-screen category manager`);
  assert.match(html, /className = isAll \? 'manage-habit-spacer' : 'manage-habit-grip'/, `${label}: All remains aggregate-only while real categories expose habit grips`);
  assert.match(html, /function attachGripReorder\(container, rowSelector, gripSelector, onCommit\)/, `${label}: full-screen ordering is grip-scoped`);
  assert.match(html, /reorderHabitIdsWithinCategory\(userOrder, HABITS, managedCategoryId, reorderedIds\)/, `${label}: scoped reorder preserves other categories' canonical slots`);
  assert.match(html, /\.manage-habit-grip\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*44px;[\s\S]*?margin:\s*0 -14px;/, `${label}: compact management grips preserve 44px touch targets without consuming text width`);
  assert.match(html, /\.progress-stepper\s*\{[^}]*grid-template-rows:\s*40px 40px/s, `${label}: measured controls use a vertical 40px rail`);
  assert.match(html, /\.progress-step\s*\{[^}]*min-height:\s*40px/s, `${label}: measured card controls need mobile-sized targets`);
  assert.match(html, /\.habit-name\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s, `${label}: habit titles stay on one line and ellipsize`);
  assert.match(html, /\.habit-note\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s, `${label}: habit descriptions stay on one line and ellipsize`);
  assert.match(html, /\.rhythm-anchor-label\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/s, `${label}: anchor labels stay on one line and ellipsize`);
  assert.match(html, /id=["']habitNameInput["'][^>]*maxlength=["']30["']/, `${label}: newly authored habit titles use the approved 30-character budget`);
  assert.match(html, /const HABIT_CARD_NOTE_MAX = 32;/, `${label}: newly authored card descriptions use the approved 32-character budget`);
  assert.match(html, /id=["']habitNoteInput["'][^>]*maxlength=["']32["']/, `${label}: create mode applies the new card-description limit`);
  assert.match(extractFunction(html, 'confirmResetToday'), /const resetDate = new Date\(\);[\s\S]*?request\.day !== dateKey\(resetDate\)[\s\S]*?resetHabitDay\(nextState, resetDate\);\s*clearInsightDate\(nextHistory, resetDate\);/, `${label}: confirmed Reset revalidates one date for completion, progress and Insights`);
  assert.match(html, /RHYTHM_TYPES.*'sunrise'.*'sunset'.*'temp-above'.*'uv-above'.*'aqi-below'/s, `${label}: rhythm anchor types include sunrise, sunset, temp, UV, and air quality`);
  assert.match(html, /class=["']eh-rhythm["']/, `${label}: Manage modal exposes a rhythm anchor selector`);
  assert.match(html, /class=["']eh-rhythm-note["']/, `${label}: Manage modal exposes an optional rhythm note field`);
  assert.match(html, /\.eh-rhythm-field\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/, `${label}: hidden rhythm threshold fields stay hidden despite the field display rule`);
  assert.match(html, /\.eh-rhythm-note\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/, `${label}: No anchor hides its inapplicable note field`);
  assert.match(html, /function updateRhythmRow\(row, restoreThreshold = false\)[\s\S]*noteInput\.hidden = type === 'none'/, `${label}: changing the anchor toggles its note field`);
  assert.match(html, /class=["']eh-rhythm-field eh-rhythm-threshold-field["'][\s\S]*?<input class=["']eh-rhythm-threshold["']/, `${label}: rhythm threshold wrapper and input use distinct selectors`);
  assert.match(html, /class=["']eh-rhythm-note["'][^>]*maxlength=["']60["']/, `${label}: rhythm notes are capped at one concise clause in Manage`);
  assert.match(html, /querySelectorAll\(['"]\.eh-rhythm-threshold, \.eh-rhythm-note['"]\)[\s\S]*addEventListener\(['"]input['"][\s\S]*classList\.remove\(['"]measurement-error['"]\)/, `${label}: correcting rhythm fields clears validation styling`);
  assert.match(html, /class=["']rhythm-anchor-label["']/, `${label}: habit cards render a rhythm anchor label when anchored`);
  assert.match(html, /function updateRhythmAnchors/, `${label}: live weather data updates rhythm anchor labels on cards`);
  assert.match(html, /air-quality-api\.open-meteo\.com\/v1\/air-quality[^`]*current=us_aqi/, `${label}: air-quality anchors use Open-Meteo's live AQI feed`);
  assert.match(html, /normalizeEnvironmentalReading\(d\.current\.us_aqi,\s*0\)/, `${label}: live AQI ingestion rejects negative values`);
  assert.match(html, /updateRhythmAnchors\(\{ \.\.\.rhythmWeatherData, aqi, aqiObservedAt \}, now\)/, `${label}: live AQI merges into the existing rhythm context with a timestamp`);
  assert.match(html, /function renderHabits\(now = new Date\(\)\)[\s\S]*if \(rhythmWeatherData\) updateRhythmAnchors\(rhythmWeatherData, now\);[\s\S]*?\n\}/, `${label}: card rerenders restore live rhythm labels with the render transaction timestamp`);
  assert.match(html, /function renderInsights\(now = new Date\(\)\)[\s\S]*const generation = \+\+rhythmWeatherGeneration/, `${label}: environmental refresh uses a generation guard to reject superseded responses`);
  await assertStaleEnvironmentalResponses(html, label);
  assertClockReconciliation(html, label);
  assert.match(html, /function toggleHabit\(id\) \{\s*const now = new Date\(\);\s*if \(!ensureCurrentRenderedDate\(now\)\) return;\s*const todayKey = dateKey\(now\);[\s\S]*renderHabits\(now\)/, `${label}: toggle threads its transaction timestamp through the rerender`);
  assert.match(html, /function adjustMeasuredHabit\(id, direction\) \{\s*const now = new Date\(\);\s*const writeBase = getProgressWriteBase\(now\);[\s\S]*?if \(!ensureCurrentRenderedDate\(now\)\) return;\s*const key = dateKey\(now\);[\s\S]*?renderCommittedProgress\(now\)/, `${label}: measured adjustments reject stale state and thread the transaction timestamp through the rerender`);
  assert.match(html, /case 'uv-above':[\s\S]*!Number\.isFinite\(data\.uv\)[\s\S]*Sun protection at UV \$\{rhythm\.threshold\}\+[\s\S]*data\.uv >= rhythm\.threshold/, `${label}: partial forecast data keeps the configured UV threshold visible`);
  assert.match(html, /case 'aqi-below':[\s\S]*!Number\.isFinite\(data\.aqi\)[\s\S]*Outdoor range · AQI \$\{rhythm\.threshold\} or lower[\s\S]*data\.aqi <= rhythm\.threshold/, `${label}: partial air-quality data keeps the configured AQI threshold visible`);
  assert.match(html, /normalizeRhythmConfig/, `${label}: rhythm config is normalized for validation and rendering`);
  assert.match(html, /JSON\.stringify\(rhythm\)\s*!==\s*JSON\.stringify\(defaultRhythm\)/, `${label}: Manage does not persist rhythm overrides identical to shipped defaults`);
  const resetDefaults = extractFunction(html, 'resetHabitEditorDefaults');
  assert.match(resetDefaults, /stageTrackingCatalog[\s\S]*normalizeInsightHistoryAgainstState[\s\S]*commitStorageSnapshot[\s\S]*\[STORAGE_KEY\][\s\S]*\[INSIGHT_STORAGE_KEY\][\s\S]*renderHabits\(resetDate\)/, `${label}: Reset defaults stages tracking and evidence atomically before rendering`);
  assert.doesNotMatch(resetDefaults, /reconcileMeasurementTypeChanges\(|reconcileMeasuredDay\(|\bsaveState\(/, `${label}: Reset defaults neither erases measurements nor regrades recorded completions`);
  assert.match(html, /getDailyHabitStats\(state\.done \|\| \{\}, HABITS, [^;]+state\.progress \|\| \{\}\)/, `${label}: rendered totals pass measured progress to shared calculations`);
  if (label === 'mobile') {
    assert.match(html, /const importedAllHabits = applyCategoryStateToHabits\(importedCompleteHabits, importedCategoryState\)[\s\S]*const importedHabits = getHabitsActiveOnDate\(\s*importedAllHabits, importedHabitCatalog, dateKey\(importDate\),?\s*\)/, `${label}: backup import builds complete and date-effective active habit catalogs before validating progress`);
    assert.match(html, /const importedState = normalizeStoredState\(payload\.state, importedAllHabits, true\)/, `${label}: backup import retains measured progress for active and archived habit identities`);
    assert.match(html, /reconcileMeasuredDay\(importedState\.done, importedState\.progress, importedHabits, importDate\);[\s\S]*commitStorageSnapshot\(localStorage, importedSnapshot\)/, `${label}: backup import reconciles today before its journaled storage commit`);
  }
}

console.log('measurement configuration regression tests passed for mobile and desktop');
