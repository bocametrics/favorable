import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const builds = [
  ['mobile', path.resolve(here, '../index.html')],
  ['desktop', path.resolve(here, 'fixtures/friday_app_2026-07-12.html')],
];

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
  const brace = source.indexOf('{', start);
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let index = brace; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`${name} does not terminate`);
}

function loadInsightFunctions(html) {
  const constants = html.match(/const INSIGHT_HISTORY_VERSION\s*=\s*2;[\s\S]*?const CONTEXT_INSIGHT_REASONS\s*=\s*new Set\([^;]+;/);
  assert.ok(constants, 'insight history constants are missing');
  const names = [
    'dateKey',
    'isValidDateKey',
    'normalizeInsightHistory',
    'getInsightExposureSnapshot',
    'recordInsightSuggestion',
    'markInsightViewed',
    'recordInsightCompletion',
    'clearInsightDate',
    'pruneInsightHistory',
    'getConditionInsightCards',
    'getConditionInsightProgress',
    'selectConditionInsightCard',
    'getWavesRiddenCard',
  ];
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    `${constants[0]}\n${names.map(name => extractFunction(html, name)).join('\n')}\n` +
    `globalThis.exports = { ${names.join(', ')} };`,
    context,
  );
  return context.exports;
}

function renderLearningState(html, allCards, formingDays) {
  const ids = [
    'conditionInsightSection', 'adaptiveDaySection', 'insightLearning',
    'conditionInsightIcon', 'conditionInsightEyebrow', 'conditionInsightTitle', 'conditionInsightDetail',
    'adaptiveDayIcon', 'adaptiveDayEyebrow', 'adaptiveDayTitle', 'adaptiveDayDetail',
    'insightLearningHeading', 'insightLearningBody', 'insightLearningProgress',
  ];
  const elements = Object.fromEntries(ids.map(id => [id, { hidden:false, textContent:'', dataset:{} }]));
  const context = {
    document:{ getElementById:id => elements[id] || null },
    insightHistory:{},
    getConditionInsightCards:() => allCards,
    selectConditionInsightCard:cards => cards[0] || null,
    getWavesRiddenCard:() => null,
    getConditionInsightProgress:() => formingDays,
    getConditionCollectionStatus:() => ({mode:'collecting'}),
    conditionStatusTimer:null,
  };
  vm.createContext(context);
  vm.runInContext(`${extractFunction(html, 'renderAdaptiveInsights')}\nrenderAdaptiveInsights(new Date(2026, 7, 30, 12));`, context);
  return elements;
}

const plain = value => JSON.parse(JSON.stringify(value));

for (const [label, htmlPath] of builds) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const {
    normalizeInsightHistory,
    getInsightExposureSnapshot,
    recordInsightSuggestion,
    markInsightViewed,
    recordInsightCompletion,
    clearInsightDate,
    pruneInsightHistory,
    getConditionInsightCards,
    getConditionInsightProgress,
    selectConditionInsightCard,
    getWavesRiddenCard,
  } = loadInsightFunctions(html);

  const homeStart = html.indexOf('id="homeView"');
  const insightsStart = html.indexOf('id="insightsView"');
  const settingsStart = html.indexOf('id="settingsView"');
  const wave = html.indexOf('id="nextWaveCard"');
  const tabs = html.indexOf('id="categoryTabRail"');
  const habitList = html.indexOf('id="habitList"');
  const reset = html.indexOf('id="resetBtn"');
  const streak = html.indexOf('class="streak-bar"');
  const weekly = html.indexOf('class="weekly"');
  const dock = html.indexOf('class="app-dock"');

  assert.ok(homeStart > 0, `${label}: Home view exists`);
  assert.ok(insightsStart > homeStart, `${label}: Insights view follows Home`);
  assert.ok(settingsStart > insightsStart, `${label}: Settings view follows Insights`);
  assert.ok(homeStart < wave && wave < tabs && tabs < habitList && habitList < reset && reset < insightsStart,
    `${label}: Home is action-first with Next Wave before today's controls and habits`);
  assert.ok(insightsStart < streak && streak < weekly && weekly < dock,
    `${label}: Insights starts with Streak/Today completion, followed by This week`);

  assert.match(html, /<nav class="app-dock"[^>]*aria-label="Primary navigation"/,
    `${label}: dock is an accessible primary navigation landmark`);
  assert.match(html, /<nav class="app-dock"[^>]*role="tablist"/,
    `${label}: dock exposes tablist semantics`);
  assert.match(html, /id="navHome"[^>]*data-view="home"[^>]*aria-current="page"/,
    `${label}: Home is the default current destination`);
  assert.match(html, /id="navHome"[^>]*role="tab"[^>]*aria-controls="homeView"[^>]*aria-selected="true"/,
    `${label}: Home control identifies its panel and selected state`);
  assert.match(html, /id="navInsights"[^>]*data-view="insights"/,
    `${label}: Insights is a dock destination`);
  assert.match(html, /id="navInsights"[^>]*role="tab"[^>]*aria-controls="insightsView"[^>]*aria-selected="false"/,
    `${label}: Insights control identifies its panel and selected state`);
  assert.match(html, /id="navSettings"[^>]*data-view="settings"/,
    `${label}: Settings is a dock destination`);
  assert.match(html, /id="navSettings"[^>]*role="tab"[^>]*aria-controls="settingsView"[^>]*aria-selected="false"/,
    `${label}: Settings control identifies its panel and selected state`);
  assert.match(html, /id="homeView"[^>]*role="tabpanel"/, `${label}: Home is a tab panel`);
  assert.match(html, /id="insightsView"[^>]*role="tabpanel"[^>]*inert/, `${label}: inactive Insights begins inert`);
  assert.match(html, /id="settingsView"[^>]*role="tabpanel"[^>]*inert/, `${label}: inactive Settings begins inert`);
  assert.match(html, /id="insightsView"[^>]*hidden/,
    `${label}: Insights starts hidden so launch remains action-oriented`);
  assert.match(html, /id="settingsView"[^>]*hidden/,
    `${label}: Settings starts hidden so launch remains action-oriented`);

  assert.match(html, /\.app-dock\s*\{[^}]*position:\s*fixed[^}]*bottom:\s*0;[^}]*padding:[^;]*env\(safe-area-inset-bottom\)/s,
    `${label}: fixed bottom bar contains the iPhone home-indicator safe area`);
  assert.match(html, /body\s*\{[^}]*padding-bottom:\s*calc\([^}]*var\(--dock-space\)[^}]*env\(safe-area-inset-bottom\)/s,
    `${label}: page content reserves dock and safe-area space`);
  assert.match(html, /\.dock-button\s*\{[^}]*min-height:\s*44px/s,
    `${label}: dock buttons meet the mobile touch-target requirement`);

  assert.match(html, /function setActiveView\(view,[^)]*\)/,
    `${label}: navigation has one shared view-switch function`);
  assert.match(html, /const viewScrollPositions = \{ home:0, insights:0, settings:0 \}/,
    `${label}: each view retains its own scroll position`);
  assert.match(html, /function setActiveView\(view,[^)]*\)[\s\S]*\.inert =[\s\S]*aria-selected[\s\S]*viewScrollPositions\[activeView\]/,
    `${label}: switching tabs updates inert, selection, and restores destination scroll`);
  assert.match(html, /document\.getElementById\('navHome'\)\.addEventListener\('click'/,
    `${label}: Home dock action is wired`);
  assert.match(html, /document\.getElementById\('navInsights'\)\.addEventListener\('click'/,
    `${label}: Insights dock action is wired`);
  assert.match(html, /document\.getElementById\('navSettings'\)\.addEventListener\('click'/,
    `${label}: Settings dock action is wired`);
  assert.match(html, /const dockViews = \['home','insights','settings'\]/,
    `${label}: dock keyboard navigation cycles across all three views`);

  const habits = [
    { id:'sunscreen', title:'Sun protection before outdoor time', measurement:{ type:'check' }, rhythm:{ type:'uv-above', threshold:3 } },
    { id:'hydrate', title:'Drink water', measurement:{ type:'amount' }, rhythm:{ type:'temp-above', threshold:85 } },
    { id:'beach', title:'Outdoor walk or movement', measurement:{ type:'check' }, rhythm:{ type:'aqi-below', threshold:100 } },
    { id:'daylight', title:'Get outdoor light after waking', measurement:{ type:'check' }, rhythm:{ type:'sunrise' } },
  ];
  const shown = new Date(2026, 7, 30, 9, 15, 0, 0);
  const shownLater = new Date(2026, 7, 30, 9, 45, 0, 0);
  const weatherObservedAt = shown.getTime() - 5000;
  const aqiObservedAt = shown.getTime() - 3000;
  const sunscreenExposure = plain(getInsightExposureSnapshot({ habitId:'sunscreen', reason:'uv-protect' }, habits));
  assert.deepEqual(sunscreenExposure, {
    habitLabel:'Sun protection before outdoor time', measurementType:'check', ruleVersion:1,
    rule:{ channel:'weather', reading:'uv', operator:'>=', threshold:3 },
  }, `${label}: an exposure snapshots the editable label, measurement, and cue rule`);
  const shippedStyleExposure = plain(getInsightExposureSnapshot({ habitId:'sunscreen', reason:'uv-protect' }, [{
    id:'sunscreen', text:'Sun protection before outdoor time', rhythm:{ type:'uv-above', threshold:3 },
  }]));
  assert.equal(shippedStyleExposure?.habitLabel, 'Sun protection before outdoor time',
    `${label}: shipped habits using the text field can produce an evidence snapshot`);
  const empty = plain(normalizeInsightHistory(null, habits));
  assert.deepEqual(empty, { version:2, days:{} }, `${label}: missing insight history starts empty at schema v2`);

  const ignored = plain(empty);
  assert.equal(recordInsightSuggestion(ignored, {
    habitId:'hydrate', reason:'time-fallback', action:'View habit',
  }, { feel:96 }, shown), false, `${label}: non-context fallback suggestions are never evidence`);
  assert.deepEqual(ignored, empty, `${label}: ignored suggestions do not mutate history`);

  const history = plain(empty);
  assert.equal(recordInsightSuggestion(history, {
    habitId:'sunscreen', reason:'uv-protect', action:'View habit',
  }, {
    uv:4.2, aqi:43, feel:91.5, sunrise:'6:58 AM', sunset:'7:42 PM', weatherObservedAt, aqiObservedAt,
    lat:26.71, lon:-80.05, city:'Private Place',
  }, shown, sunscreenExposure), true, `${label}: a complete contextual recommendation is recorded`);
  const day = history.days['2026-08-30'];
  assert.equal(day.recommendations.length, 1, `${label}: recommendation creates one day record`);
  assert.deepEqual(plain(day.recommendations[0].conditions), {
    uv:4.2, aqi:43, feel:91.5, sunrise:'6:58 AM', sunset:'7:42 PM',
  }, `${label}: evidence keeps exact readings but no location coordinates or city`);
  assert.deepEqual(plain(day.recommendations[0].sources), {
    weather:'open-meteo', aqi:'open-meteo',
  }, `${label}: evidence records the providers used`);
  assert.equal(day.recommendations[0].habitLabel, sunscreenExposure.habitLabel,
    `${label}: the shown habit label is retained with the exposure`);
  assert.deepEqual(plain(day.recommendations[0].rule), sunscreenExposure.rule,
    `${label}: the cue rule is retained with the exposure`);
  assert.equal(day.recommendations[0].observedAt, weatherObservedAt,
    `${label}: a UV recommendation uses the weather observation timestamp, not its render time`);

  assert.equal(recordInsightSuggestion(history, {
    habitId:'sunscreen', reason:'uv-protect', action:'View habit',
  }, { uv:4.6, aqi:45, weatherObservedAt, aqiObservedAt }, shownLater, sunscreenExposure), true,
  `${label}: a cached same-day reading refreshes the existing record`);
  assert.equal(day.recommendations.length, 1, `${label}: same habit and reason dedupe within a date`);
  assert.equal(day.recommendations[0].shownAt, shown.getTime(), `${label}: dedupe preserves first shown timestamp`);
  assert.equal(day.recommendations[0].lastShownAt, shownLater.getTime(), `${label}: dedupe records the latest shown timestamp`);
  assert.equal(day.recommendations[0].conditions.uv, 4.2,
    `${label}: same-day rerenders do not overwrite the first visible exposure`);
  assert.equal(day.recommendations[0].observedAt, weatherObservedAt,
    `${label}: showing a cached snapshot again does not invent a newer observation`);

  const aqiOnly = { version:1, days:{} };
  const beachExposure = plain(getInsightExposureSnapshot({ habitId:'beach', reason:'aqi-opportunity' }, habits));
  const beachAdaptExposure = plain(getInsightExposureSnapshot({ habitId:'beach', reason:'aqi-adapt' }, habits));
  assert.equal(recordInsightSuggestion(aqiOnly, {
    habitId:'beach', reason:'aqi-opportunity', action:'View habit',
  }, { aqi:43, aqiObservedAt }, shown, beachExposure), true, `${label}: AQI-only recommendations are recordable`);
  assert.deepEqual(plain(aqiOnly.days['2026-08-30'].recommendations[0].sources), { aqi:'open-meteo' },
    `${label}: AQI-only evidence does not claim a weather observation`);
  assert.equal(aqiOnly.days['2026-08-30'].recommendations[0].observedAt, aqiObservedAt,
    `${label}: an AQI recommendation uses the AQI observation timestamp`);
  const weatherOnly = { version:1, days:{} };
  assert.equal(recordInsightSuggestion(weatherOnly, {
    habitId:'sunscreen', reason:'uv-protect', action:'View habit',
  }, { uv:7, weatherObservedAt }, shown, sunscreenExposure), true, `${label}: weather-only recommendations are recordable`);
  assert.deepEqual(plain(weatherOnly.days['2026-08-30'].recommendations[0].sources), { weather:'open-meteo' },
    `${label}: weather-only evidence does not claim an AQI observation`);

  assert.equal(markInsightViewed(history, 'sunscreen', shownLater), true, `${label}: View habit marks the latest matching recommendation`);
  assert.equal(day.recommendations[0].viewedAt, shownLater.getTime(), `${label}: view timestamp is retained`);
  assert.equal(recordInsightCompletion(history, 'sunscreen', shownLater, true), true, `${label}: completion is timestamped`);
  assert.equal(day.completions.sunscreen, shownLater.getTime(), `${label}: day completion timestamp is stored`);
  assert.equal(day.recommendations[0].completedAt, shownLater.getTime(), `${label}: matching recommendation records follow-through`);
  assert.equal(recordInsightCompletion(history, 'sunscreen', shownLater, false), true, `${label}: uncompletion reverses prospective completion evidence`);
  assert.equal(Object.hasOwn(day.completions, 'sunscreen'), false, `${label}: uncompleted habit is removed from the day ledger`);
  assert.equal(Object.hasOwn(day.recommendations[0], 'completedAt'), false, `${label}: uncompletion clears recommendation follow-through`);
  const resetHistory = plain(history);
  assert.equal(clearInsightDate(resetHistory, shownLater), true, `${label}: Reset today clears the date's exposure ledger`);
  assert.equal(Object.hasOwn(resetHistory.days, '2026-08-30'), false,
    `${label}: reset exposure cannot enter a denominator at date close`);

  const preExposure = plain(history);
  preExposure.days['2026-08-30'].completions = {};
  delete preExposure.days['2026-08-30'].recommendations[0].completedAt;
  assert.equal(recordInsightCompletion(preExposure, 'sunscreen', new Date(shown.getTime() - 1), true), true,
    `${label}: the completion projection may still record a pre-exposure transition`);
  assert.equal(Object.hasOwn(preExposure.days['2026-08-30'].recommendations[0], 'completedAt'), false,
    `${label}: a completion before the visible cue is never attributed to that cue`);

  const missingReading = plain(empty);
  assert.equal(recordInsightSuggestion(missingReading, {
    habitId:'beach', reason:'aqi-adapt', action:'View habit',
  }, { aqi:null }, shown), false, `${label}: missing AQI cannot become poor-air evidence`);
  assert.equal(recordInsightSuggestion(missingReading, {
    habitId:'hydrate', reason:'heat-hydrate', action:'View habit',
  }, { feel:'96' }, shown), false, `${label}: string readings cannot become heat evidence`);

  assert.throws(
    () => normalizeInsightHistory({ version:1, days:{ '2026-08-30':{ recommendations:[{
      habitId:'unknown', reason:'uv-protect', shownAt:shown.getTime(), lastShownAt:shown.getTime(),
      conditions:{ uv:4 }, sources:{ weather:'open-meteo', aqi:'open-meteo' },
    }], completions:{} } } }, habits, true),
    /unknown habit/i,
    `${label}: strict backup validation rejects unknown habit IDs`,
  );
  assert.throws(
    () => normalizeInsightHistory({ version:1, days:{ '2026-08-30':{ recommendations:[{
      habitId:'beach', reason:'aqi-adapt', shownAt:shown.getTime(), lastShownAt:shown.getTime(),
      habitLabel:beachAdaptExposure.habitLabel, measurementType:beachAdaptExposure.measurementType,
      ruleVersion:1, rule:beachAdaptExposure.rule,
      conditions:{ aqi:-1 }, sources:{ weather:'open-meteo', aqi:'open-meteo' },
    }], completions:{} } } }, habits, true),
    /reading/i,
    `${label}: strict backup validation rejects out-of-domain environmental readings`,
  );

  const contradictory = plain(history);
  contradictory.days['2026-08-30'].completions = {};
  contradictory.days['2026-08-30'].recommendations[0].completedAt = shownLater.getTime();
  assert.throws(
    () => normalizeInsightHistory(contradictory, habits, true),
    /completion evidence/i,
    `${label}: strict validation rejects recommendation follow-through without a matching completion`,
  );

  const oversized = { version:1, days:{} };
  for (let index = 0; index < 401; index += 1) {
    const date = new Date(2025, 0, 1 + index, 12);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    oversized.days[key] = { recommendations:[], completions:{} };
  }
  pruneInsightHistory(oversized, new Date(2026, 2, 1, 12), 400);
  assert.equal(Object.keys(oversized.days).length, 400, `${label}: local evidence stays bounded to 400 dates`);
  assert.equal(Object.hasOwn(oversized.days, '2025-01-01'), false, `${label}: pruning removes the oldest date first`);

  assert.match(html, /const INSIGHT_STORAGE_KEY = 'wavelength_insights_v1'/,
    `${label}: prospective evidence uses its own local-only storage domain`);
  assert.match(html, /let insightHistory = normalizeInsightHistory\(null, DEFAULT_HABITS\)/,
    `${label}: evidence starts empty and never backfills historical weather`);
  assert.match(extractFunction(html, 'saveInsightHistory'), /pruneInsightHistory\(candidate, now, 400\)[\s\S]*normalizeInsightHistory\(candidate,[\s\S]*localStorage\.setItem\(INSIGHT_STORAGE_KEY/,
    `${label}: persisted evidence is normalized and retention-bounded`);
  assert.match(html, /let rhythmWeatherReadyGeneration = -1/,
    `${label}: partial environmental responses are not ready for evidence`);
  assert.match(html, /Promise\.allSettled\(\[forecastRequest, aqiRequest\]\)[\s\S]*rhythmWeatherReadyGeneration = generation[\s\S]*renderNextWave\(now\)/,
    `${label}: recommendation evidence waits for both environmental channels to settle`);
  assert.match(html, /rhythmUpdate\.weatherObservedAt\s*=\s*Date\.now\(\)/,
    `${label}: successful forecast snapshots carry their acquisition timestamp`);
  assert.match(html, /const aqiObservedAt = Date\.now\(\)[\s\S]*updateRhythmAnchors\(\{ \.\.\.rhythmWeatherData, aqi, aqiObservedAt \}, now\)/,
    `${label}: successful AQI snapshots carry their acquisition timestamp`);
  assert.match(extractFunction(html, 'renderNextWave'), /homeVisible && exposure &&[\s\S]*rhythmWeatherReadyGeneration === rhythmWeatherGeneration[\s\S]*saveCurrentInsightChange\(now, history => recordInsightSuggestion\(history, suggestion, rhythmWeatherData, now, exposure\)/,
    `${label}: only the stable final recommendation and its cue snapshot are recorded`);
  assert.match(extractFunction(html, 'renderNextWave'), /const home = document\.getElementById\('homeView'\);\s*const homeVisible = !home\.hidden;/,
    `${label}: contextual evidence requires a visible Home recommendation`);
  assert.match(html, /function setActiveView\(view,[^)]*\)[\s\S]*activeView === 'home'[\s\S]*renderNextWave\(viewNow\)/,
    `${label}: returning Home reconsiders a finalized candidate only after it becomes visible`);
  assert.match(html, /visibilitychange[\s\S]*document\.visibilityState === 'visible'[\s\S]*renderNextWave\(visibilityNow\)/,
    `${label}: a finalized candidate is reconsidered when the document becomes visible`);
  assert.match(html, /let rhythmWeatherController = null[\s\S]*rhythmWeatherController\?\.abort\(\)[\s\S]*rhythmWeatherData = null/,
    `${label}: each refresh aborts its predecessor and starts from a generation-local empty snapshot`);
  assert.match(html, /const controller = rhythmWeatherController = new AbortController\(\)[\s\S]*fetch\([^\n]+\{ signal:controller\.signal \}\)/,
    `${label}: environmental requests use their own generation's abort signal`);
  assertClockReconciliation(html, label);
  assert.match(html, /function ensureCurrentRenderedDate\(now\)[\s\S]*lastRenderedDateKey !== dateKey\(now\)[\s\S]*return false/,
    `${label}: stale pre-midnight controls can be rejected before mutation`);
  assert.match(html, /function toggleHabit\(id\)[\s\S]*if \(!ensureCurrentRenderedDate\(now\)\) return/,
    `${label}: check-once toggles reject stale rendered dates`);
  assert.match(html, /function adjustMeasuredHabit\(id, direction\)[\s\S]*if \(!ensureCurrentRenderedDate\(now\)\) return/,
    `${label}: measured controls reject stale rendered dates`);
  assert.match(extractFunction(html, 'focusNextWaveHabit'), /saveCurrentInsightChange\(now, history => markInsightViewed\(history, habitId, now\)\)/,
    `${label}: View habit records an explicit view timestamp`);
  assert.match(html, /function applyCheckOnceHabit\(id, complete, now,[\s\S]*recordInsightCompletion\(history, id, now, complete\)[\s\S]*commitStorageSnapshot\(localStorage, \{[\s\S]*\[INSIGHT_STORAGE_KEY\]:JSON\.stringify\(nextHistory\)/,
    `${label}: both directions use the same journaled ledger update`);
  assert.match(html, /function undoNextUpHabit\(\)[\s\S]*applyCheckOnceHabit\(entry\.id, false, now, \{ undo:entry \}\)/,
    `${label}: Next Up Undo routes to the inverse of the shared check-once transition`);
  assert.match(extractFunction(html, 'adjustMeasuredHabit'), /recordInsightCompletion\(history, id, now, change\.complete\)[\s\S]*commitProgressChange\(nextState, nextHistory, writeBase, now\)/,
    `${label}: measured completion stages prospective evidence before committing`);
  assert.match(extractFunction(html, 'confirmResetToday'), /resetHabitDay\(nextState, resetDate\)[\s\S]*clearInsightDate\(nextHistory, resetDate\)[\s\S]*commitProgressChange\(nextState, nextHistory, base, resetDate,[\s\S]*clearRecentCompletionCue\(\)[\s\S]*renderCommittedProgress\(resetDate, true\)/,
    `${label}: Reset today removes the date's evidence before committing, clears the cue and then renders`);
  const systemHabitSave = extractFunction(html, 'saveHabitEditorForm');
  assert.match(systemHabitSave, /stageTrackingCatalog[\s\S]*dateKey\(editDate\)[\s\S]*const nextState = JSON\.parse\(JSON\.stringify\(state\)\)[\s\S]*normalizeInsightHistoryAgainstState\(nextInsightHistory, nextState, true\)[\s\S]*commitStorageSnapshot/,
    `${label}: Manage stages date-effective settings and validates retained completion evidence before committing`);
  assert.doesNotMatch(systemHabitSave, /\breconcileMeasurementTypeChanges\(|\breconcileMeasuredDay\(/,
    `${label}: a goal edit does not delete quantities or retroactively regrade completions`);
  assert.match(systemHabitSave, /commitStorageSnapshot\(localStorage,\s*\{[\s\S]*\[CUSTOM_HABITS_KEY\][\s\S]*\[CATEGORY_STATE_KEY\][\s\S]*\[STORAGE_KEY\][\s\S]*\[INSIGHT_STORAGE_KEY\]/,
    `${label}: system goal edits commit configuration, category, progress and Insights together`);
  assert.doesNotMatch(systemHabitSave, /\bsaveState\(|\bsaveInsightHistory\(/,
    `${label}: no separate late persistence can split a completed system edit transaction`);
  assert.match(systemHabitSave, /renderingCommittedHabitEditorSnapshot = true;[\s\S]*renderHabits\(editDate\);[\s\S]*finally[\s\S]*renderingCommittedHabitEditorSnapshot = false;/,
    `${label}: committed system edits render without unjournaled streak/evidence writes`);

  if (label === 'mobile') {
    assert.match(html, /function createBackupPayload\(\)[\s\S]*normalizeInsightHistoryAgainstState\([\s\S]*state, false\)/,
      `${label}: backup export repairs contradictory local evidence before serializing it`);
    assert.match(html, /const BACKUP_VERSION = 12;/, `${label}: personalized backups identify v11 while retaining lifecycle and evidence schemas`);
    assert.match(html, /const backupInsightHistory = normalizeInsightHistory\(insightHistory, ALL_HABITS, false\)[\s\S]*insightHistory:\s*backupInsightHistory/,
      `${label}: version-9 backups retain validated evidence for active and archived habits`);
    assert.match(html, /!\[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, BACKUP_VERSION\]\.includes\(payload\.version\)/,
      `${label}: version-1 through version-8 backups remain importable`);
    assert.match(html, /payload\.version === 1 && !payload\.insightHistory\s*\?\s*normalizeInsightHistory\(null, importedAllHabits\)\s*:\s*normalizeInsightHistory\(payload\.insightHistory, importedAllHabits, true\)/,
      `${label}: evidence-free v1 imports remain empty while active and archived evidence documents migrate`);
    assert.match(html, /normalizeInsightHistoryAgainstState\(importedInsightHistory, importedState, true\)/,
      `${label}: backup evidence is cross-checked against imported completion history before writes`);
  }

  const insightSeed = { version:1, days:{} };
  for (let index = 0; index < 10; index += 1) {
    const key = `2026-08-${String(10 + index).padStart(2, '0')}`;
    const timestamp = new Date(2026, 7, 10 + index, 9).getTime();
    const completedAt = timestamp + 1000;
    insightSeed.days[key] = {
      recommendations:[{
        habitId:'sunscreen', reason:'uv-protect', shownAt:timestamp, lastShownAt:timestamp,
        observedAt:timestamp - 1000,
        habitLabel:sunscreenExposure.habitLabel, measurementType:'check', ruleVersion:1, rule:sunscreenExposure.rule,
        completedAt:index < 8 ? completedAt : undefined,
        conditions:{ uv:5 + index / 10 }, sources:{ weather:'open-meteo' },
      }],
      completions:index < 8 ? { sunscreen:completedAt } : {},
    };
  }
  assert.deepEqual(plain(getConditionInsightCards({
    version:1,
    days:Object.fromEntries(Object.entries(insightSeed.days).slice(0, 9)),
  }, 10, new Date(2026, 7, 30, 12))), [], `${label}: comparative cards remain hidden below 10 distinct closed relevant days`);

  const conditionCards = plain(getConditionInsightCards(insightSeed, 10, new Date(2026, 7, 30, 12)));
  assert.deepEqual(conditionCards, [{
    id:'sun-wise', icon:'🧴', eyebrow:'Sun-wise', relevant:10, completed:8,
    title:'You marked “Sun protection before outdoor time” complete on 8 of 10 days when UV conditions shaped your Next Up suggestion.',
    detail:'Observed in your history · Based on 10 past days with UV conditions',
  }], `${label}: UV insight explains its condition history without technical cue terminology`);
  assert.equal(getConditionInsightProgress({
    version:1,
    days:Object.fromEntries(Object.entries(insightSeed.days).slice(0, 9)),
  }, 10, new Date(2026, 7, 30, 12)), 9,
  `${label}: progress toward the first pattern reports the closest matching history below eligibility`);
  assert.equal(getConditionInsightProgress(insightSeed, 10, new Date(2026, 7, 30, 12)), 0,
    `${label}: an already eligible pattern is not misreported as still forming`);
  const formingSeed = plain(insightSeed);
  Object.values(formingSeed.days).slice(0, 6).forEach(day => {
    const timestamp = day.recommendations[0].shownAt + 2;
    day.recommendations.push({
      habitId:'daylight', reason:'sunrise-light', shownAt:timestamp, lastShownAt:timestamp,
      observedAt:timestamp - 1000, habitLabel:'Get outdoor light after waking', measurementType:'check',
      ruleVersion:1, rule:{channel:'light',reading:'sunrise',operator:'after'},
      conditions:{sunrise:'6:58 AM'}, sources:{weather:'open-meteo'},
    });
  });
  assert.equal(getConditionInsightProgress(formingSeed, 10, new Date(2026, 7, 30, 12)), 6,
    `${label}: after one insight appears, progress reports the closest distinct pattern still forming`);

  const sameConditionSeed = plain(insightSeed);
  Object.values(sameConditionSeed.days).slice(0, 9).forEach(day => {
    const timestamp = day.recommendations[0].shownAt + 3;
    day.recommendations.push({
      habitId:'custom-sunscreen', reason:'uv-protect', shownAt:timestamp, lastShownAt:timestamp,
      observedAt:timestamp - 1000, habitLabel:'Reapply sunscreen before afternoon activity', measurementType:'check',
      ruleVersion:1, rule:{channel:'uv',reading:'uv',operator:'gte',threshold:5},
      conditions:{uv:7}, sources:{weather:'open-meteo'},
    });
  });
  assert.equal(getConditionInsightProgress(sameConditionSeed, 10, new Date(2026, 7, 30, 12)), 9,
    `${label}: an eligible pattern does not hide a second same-condition pattern still forming`);
  const sixEligibleCards = Array.from({ length:6 }, (_, index) => ({
    icon:'•', eyebrow:`Pattern ${index + 1}`, title:'Eligible pattern', detail:'Observed in history',
  }));
  const renderedBoundary = renderLearningState(html, sixEligibleCards, 9);
  assert.equal(renderedBoundary.insightLearning.hidden, false,
    `${label}: six eligible condition families do not hide a distinct pattern still forming`);
  assert.equal(renderedBoundary.insightLearningProgress.textContent, '9 of 10 matching days toward another pattern',
    `${label}: the rendered all-family boundary reports the closest distinct forming pattern`);

  const currentDateSeed = plain(insightSeed);
  const currentTimestamp = new Date(2026, 7, 30, 9).getTime();
  currentDateSeed.days['2026-08-30'] = {
    recommendations:[{
      habitId:'sunscreen', reason:'uv-protect', shownAt:currentTimestamp, lastShownAt:currentTimestamp,
      observedAt:currentTimestamp - 1000, habitLabel:sunscreenExposure.habitLabel,
      measurementType:'check', ruleVersion:1, rule:sunscreenExposure.rule,
      completedAt:currentTimestamp + 1000, conditions:{uv:7}, sources:{weather:'open-meteo'},
    }],
    completions:{sunscreen:currentTimestamp + 1000},
  };
  assert.equal(getConditionInsightCards(currentDateSeed, 10, new Date(2026, 7, 30, 12))[0].relevant, 10,
    `${label}: the still-open current date is excluded from comparative denominators`);
  assert.deepEqual(
    plain(selectConditionInsightCard(conditionCards, new Date(2026, 7, 30, 12))),
    conditionCards[0],
    `${label}: one eligible condition insight is selected deterministically`,
  );

  const rotationSeed = plain(insightSeed);
  rotationSeed.days['2026-08-20'] = plain(rotationSeed.days['2026-08-19']);
  rotationSeed.days['2026-08-20'].recommendations[0].shownAt += 86400000;
  rotationSeed.days['2026-08-20'].recommendations[0].lastShownAt += 86400000;
  delete rotationSeed.days['2026-08-20'].recommendations[0].completedAt;
  rotationSeed.days['2026-08-20'].completions = {};
  Object.values(rotationSeed.days).slice(0, 10).forEach((day, index) => {
    const timestamp = day.recommendations[0].shownAt + 1;
    day.recommendations.push({
      habitId:'hydrate', reason:'heat-hydrate', shownAt:timestamp, lastShownAt:timestamp, observedAt:timestamp - 1000,
      habitLabel:'Drink water', measurementType:'amount', ruleVersion:1,
      rule:{channel:'weather',reading:'feel',operator:'>',threshold:85},
      ...(index < 6 ? { completedAt:timestamp + 1000 } : {}),
      conditions:{feel:96}, sources:{weather:'open-meteo'},
    });
    if (index < 6) day.completions.hydrate = timestamp + 1000;
  });
  const rotatingCards = plain(getConditionInsightCards(rotationSeed, 10, new Date(2026, 7, 30, 12)));
  assert.deepEqual(rotatingCards.map(card => [card.id, card.relevant]), [['sun-wise', 11], ['heatwise', 10]],
    `${label}: eligible cards retain their own exact sample sizes`);
  const rotatedIds = new Set([
    selectConditionInsightCard(rotatingCards, new Date(2026, 7, 30, 12)).id,
    selectConditionInsightCard(rotatingCards, new Date(2026, 7, 31, 12)).id,
  ]);
  assert.deepEqual([...rotatedIds].sort(), ['heatwise', 'sun-wise'],
    `${label}: daily rotation includes every eligible card, not only the largest sample`);

  const adaptiveTimestamp = new Date(2026, 7, 30, 9).getTime();
  const adaptiveCompletedAt = adaptiveTimestamp + 1000;
  const adaptiveHistory = {
    version:1,
    days:{
      '2026-08-30':{
        recommendations:[
          { habitId:'sunscreen', reason:'uv-protect', shownAt:adaptiveTimestamp, lastShownAt:adaptiveTimestamp, observedAt:adaptiveTimestamp - 1000, completedAt:adaptiveCompletedAt, habitLabel:sunscreenExposure.habitLabel, measurementType:'check', ruleVersion:1, rule:sunscreenExposure.rule, conditions:{uv:7}, sources:{weather:'open-meteo'} },
          { habitId:'hydrate', reason:'heat-hydrate', shownAt:adaptiveTimestamp, lastShownAt:adaptiveTimestamp, observedAt:adaptiveTimestamp - 1000, completedAt:adaptiveCompletedAt, habitLabel:'Drink water', measurementType:'amount', ruleVersion:1, rule:{channel:'weather',reading:'feel',operator:'>',threshold:85}, conditions:{feel:96}, sources:{weather:'open-meteo'} },
          { habitId:'sunscreen', reason:'uv-protect', shownAt:adaptiveTimestamp + 10, lastShownAt:adaptiveTimestamp + 10, observedAt:adaptiveTimestamp - 1000, completedAt:adaptiveCompletedAt, habitLabel:sunscreenExposure.habitLabel, measurementType:'check', ruleVersion:1, rule:sunscreenExposure.rule, conditions:{uv:7}, sources:{weather:'open-meteo'} },
          { habitId:'meditate', reason:'time-fallback', shownAt:adaptiveTimestamp, lastShownAt:adaptiveTimestamp, completedAt:adaptiveCompletedAt, habitLabel:'Meditate', measurementType:'check', ruleVersion:1, rule:{}, conditions:{}, sources:{} },
        ],
        completions:{ sunscreen:adaptiveCompletedAt, hydrate:adaptiveCompletedAt, meditate:adaptiveCompletedAt },
      },
    },
  };
  assert.deepEqual(plain(getWavesRiddenCard(adaptiveHistory, new Date(2026, 7, 30, 12))), {
    id:'waves-ridden', icon:'✅', eyebrow:'Follow-through',
    title:'You followed through on 1 day when conditions shaped your Next Up suggestion.',
    detail:'2 suggested habits completed in the last 30 days. Most recently on Aug 30: “Sun protection before outdoor time” and “Drink water”.',
    days:1, completed:2, latestDate:'2026-08-30',
  }, `${label}: verified context-aware completions today produce one cumulative wave without duplicate inflation`);

  const priorTimestamp = new Date(2026, 7, 29, 8).getTime();
  adaptiveHistory.days['2026-08-29'] = {
    recommendations:[{
      habitId:'daylight', reason:'sunrise-light', shownAt:priorTimestamp, lastShownAt:priorTimestamp,
      observedAt:priorTimestamp - 1000, completedAt:priorTimestamp + 1000,
      habitLabel:'Get outdoor light after waking', measurementType:'check', ruleVersion:1,
      rule:{channel:'light',reading:'sunrise',operator:'after'}, conditions:{sunrise:'6:58 AM'}, sources:{weather:'open-meteo'},
    }],
    completions:{daylight:priorTimestamp + 1000},
  };
  assert.deepEqual(plain(getWavesRiddenCard(adaptiveHistory, new Date(2026, 7, 30, 12))), {
    id:'waves-ridden', icon:'✅', eyebrow:'Follow-through',
    title:'You followed through on 2 days when conditions shaped your Next Up suggestion.',
    detail:'3 suggested habits completed in the last 30 days. Most recently on Aug 30: “Sun protection before outdoor time” and “Drink water”.',
    days:2, completed:3, latestDate:'2026-08-30',
  }, `${label}: the Waves ridden headline counts distinct days while detail counts distinct completed suggestions`);

  adaptiveHistory.days['2026-08-30'].completions = { sunscreen:adaptiveCompletedAt, meditate:adaptiveCompletedAt };
  delete adaptiveHistory.days['2026-08-30'].recommendations[1].completedAt;
  assert.deepEqual(plain(getWavesRiddenCard(adaptiveHistory, new Date(2026, 7, 30, 12))), {
    id:'waves-ridden', icon:'✅', eyebrow:'Follow-through',
    title:'You followed through on 2 days when conditions shaped your Next Up suggestion.',
    detail:'2 suggested habits completed in the last 30 days. Most recently on Aug 30: “Sun protection before outdoor time”.',
    days:2, completed:2, latestDate:'2026-08-30',
  }, `${label}: one verified completion still qualifies a day and singular detail remains grammatical`);
  assert.equal(getWavesRiddenCard(adaptiveHistory, new Date(2026, 9, 1, 12)), null,
    `${label}: evidence older than the rolling 30-day window does not produce a Waves ridden card`);

  assert.match(html, /id="conditionInsightSection"[^>]*hidden/, `${label}: evidence-gated condition card starts hidden`);
  assert.match(html, /id="adaptiveDaySection"[^>]*hidden/, `${label}: narrative card starts hidden`);
  assert.match(html, /id="insightLearning"/, `${label}: Insights explains why adaptive cards are not visible yet`);
  assert.match(html, /A pattern can appear after 10 matching past days\./,
    `${label}: learning copy states the threshold and introduces the pattern concept`);
  assert.doesNotMatch(html, /\d+ of 6 patterns taking shape|allCards\.length\} of 6 patterns taking shape/,
    `${label}: forming progress never reports only fully eligible output cards`);
  assert.match(html, /const formingDays = getConditionInsightProgress\(insightHistory, 10, now\);[\s\S]*if \(selected \|\| wavesRidden\)/,
    `${label}: progress toward the nearest not-yet-eligible pattern is computed before either learning state renders`);
  assert.match(html, /formingDays > 0[\s\S]*`\$\{formingDays\} of 10 matching days toward another pattern`[\s\S]*'More patterns will appear as matching conditions repeat'/,
    `${label}: forming copy cannot show a completed 10-of-10 counter while another pattern is still pending`);
  assert.match(html, /`\$\{formingDays\} of 10 matching days toward your first pattern`/,
    `${label}: the first-pattern learning state retains meaningful live progress`);
  assert.doesNotMatch(extractFunction(html, 'getConditionInsightCards'), /\bcue\b|cue-/i,
    `${label}: condition insight cards avoid technical cue terminology`);
  assert.doesNotMatch(extractFunction(html, 'getWavesRiddenCard'), /forecast cues/i,
    `${label}: Waves ridden refers to forecasts directly`);
  assert.match(html, /function renderAdaptiveInsights\(now = new Date\(\)\)[\s\S]*\.textContent = selected\.title[\s\S]*\.textContent = wavesRidden\.detail/,
    `${label}: adaptive card copy renders as text rather than HTML`);
  assert.match(html, /icon:'✅', eyebrow:'Follow-through'/,
    `${label}: Follow-through uses the approved completion identity`);
  assert.doesNotMatch(html, /Context-aware follow-through|high-UV days met|poor-air days still included|You adapted well|A flexible win|Rescue Swap/,
    `${label}: reporting copy avoids generalized condition and inferred-adaptation claims`);
}

console.log('navigation and insights regression tests passed for mobile and desktop');
