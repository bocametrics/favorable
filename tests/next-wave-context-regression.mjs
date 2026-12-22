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

function loadFunctions(html) {
  const names = [
    'normalizeMeasurementConfig',
    'getHabitProgress',
    'isHabitProgressComplete',
    'dateKey',
    'normalizeHabitDays',
    'isHabitScheduledOn',
    'getScheduledHabits',
    'isConciseRhythmNote',
    'normalizeRhythmConfig',
    'getAqiCategory',
    'parseDisplayClockMinutes',
    'getDaylightState',
    'getEffectiveRecommendationContext',
    'getHabitRecommendationFit',
    'getHabitAdaptiveSuggestion',
    'getNextWaveRefreshDelay',
    'createNextWaveProgressCue',
    'isNextWaveProgressCueActive',
    'getNextWaveSuggestion',
  ];
  const rhythmPrelude = html.match(/const RHYTHM_TYPES\s*=\s*[^;]+;/);
  assert.ok(rhythmPrelude, 'rhythm constants are missing');
  const defaultsPrelude = html.match(/const DEFAULT_HABITS = (\[[\s\S]*?\n\]);/);
  const systemIdsPrelude = html.match(/const SYSTEM_HABIT_IDS\s*=\s*[^;]+;/);
  assert.ok(defaultsPrelude && systemIdsPrelude, 'actual shipped identity constants are missing');
  const context = {};
  vm.createContext(context);
  vm.runInContext(
    `${defaultsPrelude[0]}\n${systemIdsPrelude[0]}\n${rhythmPrelude[0]}\n${names.map(name => extractFunction(html, name)).join('\n')}\n` +
    `globalThis.exports = { ${names.join(', ')} };`,
    context,
  );
  return context.exports;
}

function loadDefaultHabits(html) {
  const match = html.match(/const DEFAULT_HABITS = (\[[\s\S]*?\n\]);/);
  assert.ok(match, 'default habits are missing');
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${match[0]}\nglobalThis.defaults = DEFAULT_HABITS;`, context);
  return context.defaults;
}

const atTime = (hour, minute = 0) => new Date(2026, 7, 31, hour, minute, 0, 0);
const doneFor = (date, ids) => ({
  [`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`]: Object.fromEntries(ids.map(id => [id, true])),
});
const plain = value => JSON.parse(JSON.stringify(value));

const contextualHabits = [
  {
    id:'beach', cat:'movement', icon:'🌊', text:'Outdoor walk or movement', note:'Walk or roll',
    rhythm:{ type:'aqi-below', threshold:100 },
    context:{ start:390, idealStart:480, urgencyStart:1110, end:1260, setting:'outdoor', daylight:'required', duration:20,
      goal:'Move every day', versions:{ indoor:{ setting:'indoor', duration:10, conditions:{
        dark:{ reason:'after-dark-adapt', priority:'fallback', eyebrow:'Adapt tonight', detail:'Try 10 minutes of gentle indoor movement.' },
        'daylight-short':{ reason:'low-light-adapt', priority:'fallback', eyebrow:'Adapt tonight', detail:'Try 10 minutes of gentle indoor movement.' },
        'poor-air-sensitive':{ reason:'aqi-adapt', priority:'environmental', eyebrow:'Adapt today', detail:'AQI {aqi} · Move indoors if you’re sensitive.' },
        'poor-air':{ reason:'aqi-adapt', priority:'environmental', eyebrow:'Adapt today', detail:'AQI {aqi} · Move indoors today.' },
      } } } },
  },
  {
    id:'meditate', cat:'mind', icon:'🧠', text:'Meditate', note:'Breath focus',
    context:{ start:360, idealStart:720, end:1350, setting:'either', duration:10 },
  },
  {
    id:'winddown', cat:'evening', icon:'🌙', text:'Wind down', note:'Settle down',
    context:{ start:1230, idealStart:1275, urgencyStart:1290, end:1320, setting:'indoor', duration:30,
      timelyDetail:'Your wind-down window before bed is open.', urgentDetail:'Bedtime is approaching.' },
  },
];

const dinner = {
  id:'dinner', cat:'fuel', icon:'🍳', text:'Finish dinner', note:'Leave time to wind down before bed',
  context:{ start:960, idealStart:1020, urgencyStart:1080, end:1140, setting:'indoor', duration:30,
    timelyDetail:'Your dinner window is open.', urgentDetail:'Your dinner window is closing.' },
};

for (const [label, htmlPath] of builds) {
  const html = fs.readFileSync(htmlPath, 'utf8');
  const {
    dateKey, getEffectiveRecommendationContext, getHabitRecommendationFit, getNextWaveRefreshDelay,
    createNextWaveProgressCue, isNextWaveProgressCueActive, getNextWaveSuggestion,
  } = loadFunctions(html);
  const productionHabits = loadDefaultHabits(html);
  const beach = contextualHabits[0];
  const winddown = contextualHabits[2];

  // A check-off habit has no planned duration but still becomes unavailable at sunset.
  const daylightCheck = {id:'daylight-check',cat:'movement',text:'Daylight check',measurement:'check',
    context:{transparent:true,recommend:true,start:0,end:1080,urgencyStart:1065,setting:'outdoor',daylight:'required',authoredDuration:true}};
  const indoorTen = {id:'indoor-ten',cat:'movement',text:'Indoor ten',measurement:'check',
    context:{transparent:true,recommend:true,start:0,end:1085,urgencyStart:1065,setting:'indoor',duration:10,authoredDuration:true}};
  const dusk = {sunrise:'6:00 AM',sunset:'5:52 PM'};
  const duskNow = atTime(17,48);
  const duskPeers = [indoorTen,daylightCheck];
  const selectFirst = {choose:peers=>peers[0]};
  const chooseAt = (date, weather=dusk) => getNextWaveSuggestion(duskPeers,{}, {},date,weather,null,null,null,selectFirst).habitId;
  assert.deepEqual(duskPeers.map(h=>getHabitRecommendationFit(h,duskNow,dusk).phase),['urgent','urgent']);
  assert.equal(chooseAt(duskNow),daylightCheck.id,`${label}: sunset beats the later indoor latest start even with no planned duration`);
  assert.equal(chooseAt(atTime(17,52)),indoorTen.id,`${label}: at sunset the daylight-only habit is unavailable`);
  const partialDusk = {sunset:dusk.sunset,isDay:true};
  assert.equal(chooseAt(duskNow,partialDusk),daylightCheck.id,`${label}: sunset without sunrise still ranks ahead of a later indoor cutoff`);
  for (const time of [atTime(17,52),atTime(17,53)]) {
    assert.equal(chooseAt(time,partialDusk),indoorTen.id,`${label}: a stale daytime flag must not outrank a known sunset`);
    assert.equal(getHabitRecommendationFit(daylightCheck,time,partialDusk).eligible,false,`${label}: eligibility and ranking agree at sunset`);
  }

  assert.deepEqual(
    plain(getHabitRecommendationFit(winddown, atTime(19, 21), { isDay:1 })),
    { eligible:false, reason:'early', phase:'unavailable', nextBoundary:1230 },
    `${label}: the pre-bed habit is not eligible at 7:21 PM`,
  );
  assert.equal(
    getHabitRecommendationFit(winddown, atTime(20, 30), { isDay:0 }).eligible,
    true,
    `${label}: the wind-down window opens at 8:30 PM`,
  );
  assert.deepEqual(
    plain(getHabitRecommendationFit(beach, atTime(20), { isDay:0 })),
    { eligible:false, reason:'dark', phase:'unavailable', nextBoundary:null },
    `${label}: an outdoor habit is ineligible after dark`,
  );
  assert.equal(
    getHabitRecommendationFit(beach, atTime(19), { isDay:1 }).eligible,
    true,
    `${label}: the same outdoor habit remains eligible while daylight is present`,
  );
  assert.equal(
    getHabitRecommendationFit(beach, atTime(20), { isDay:1, sunrise:'6:58 AM', sunset:'7:30 PM' }).reason,
    'dark',
    `${label}: known solar times override a stale current is-day snapshot after sunset`,
  );

  assert.equal(
    getNextWaveRefreshDelay([winddown], atTime(20, 29), null),
    60050,
    `${label}: the recommendation refreshes just after the wind-down window opens`,
  );
  assert.equal(
    getNextWaveRefreshDelay([beach], atTime(19, 20), { sunrise:'6:58 AM', sunset:'7:30 PM' }),
    600050,
    `${label}: sunset becomes the next automatic recommendation boundary`,
  );

  const earlyEvening = atTime(19, 21);
  const earlyEveningSuggestion = getNextWaveSuggestion(
    contextualHabits, doneFor(earlyEvening, ['beach']), {}, earlyEvening, { isDay:1 },
  );
  assert.equal(
    earlyEveningSuggestion?.habitId,
    'meditate',
    `${label}: a fitting Mind habit outranks an Evening habit whose window has not opened`,
  );
  assert.equal(earlyEveningSuggestion.recommendationBoundaryAt, atTime(20, 30).getTime(),
    `${label}: ordinary guidance expires at the earliest open-habit phase transition, not only the selected habit’s boundary`);

  const progressNow = atTime(9);
  const progressKey = dateKey(progressNow);
  const countHabits = [
    {
      id:'hydrate', cat:'fuel', icon:'💧', text:'Drink water', note:'One glass at a time',
      measurement:{ type:'count', target:8, step:1 },
      context:{ start:0, idealStart:0, end:1440 },
    },
    {
      id:'meditate', cat:'mind', icon:'🧠', text:'Meditate', note:'Take one quiet minute',
      context:{ start:0, idealStart:0, end:1440 },
    },
  ];
  const partialProgress = { [progressKey]:{ hydrate:1 } };
  const focusedAt = progressNow.getTime() - 5 * 60 * 1000;
  const focusCue = { habitId:'hydrate', dateKey:progressKey, focusedAt };
  const createdProgressCue = plain(createNextWaveProgressCue(focusCue, 'hydrate', 1, false, progressNow));
  assert.deepEqual(createdProgressCue, { habitId:'hydrate', dateKey:progressKey, actedAt:progressNow.getTime() },
    `${label}: positive partial progress on a freshly opened Next Wave creates a cooldown cue`);
  assert.deepEqual(plain(createNextWaveProgressCue(null, 'hydrate', 1, false, progressNow)), createdProgressCue,
    `${label}: an ordinary positive partial increment creates the same per-habit pause without View focus`);
  assert.equal(createNextWaveProgressCue(focusCue, 'hydrate', -1, false, progressNow), null,
    `${label}: subtracting progress creates no cooldown`);
  assert.equal(createNextWaveProgressCue(null, 'hydrate', 0, false, progressNow), null,
    `${label}: zero progress creates no pause`);
  assert.equal(createNextWaveProgressCue(focusCue, 'hydrate', 1, true, progressNow), null,
    `${label}: completed progress relies on normal completion behavior`);
  const staleFocus = { ...focusCue, focusedAt:progressNow.getTime() - 16 * 60 * 1000 };
  assert.deepEqual(plain(createNextWaveProgressCue(staleFocus, 'hydrate', 1, false, progressNow)), createdProgressCue,
    `${label}: stale View focus does not change a new positive partial increment pause`);
  assert.equal(isNextWaveProgressCueActive(createdProgressCue, progressNow), true,
    `${label}: a fresh progress cue is active`);
  assert.equal(isNextWaveProgressCueActive(createdProgressCue, atTime(10, 1)), false,
    `${label}: a progress cue expires after 60 minutes`);
  assert.equal(isNextWaveProgressCueActive({ ...createdProgressCue, dateKey:'2026-08-30' }, progressNow), false,
    `${label}: a prior-date pause is inactive even with a recent timestamp`);
  // Exercise the production scheduler, not an inline imitation of its old timer.
  let clock = progressNow.getTime();
  const timers = [], renders = [];
  class ClockDate extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } }
  const timerBox = {
    Date:ClockDate, setTimeout:(fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    clearTimeout:() => {}, renderNextWave:now => renders.push(now.getTime()),
    COMPLETION_CUE_WINDOW_MS:15 * 60 * 1000,
  };
  vm.createContext(timerBox);
  vm.runInContext(['dateKey','isNextWaveProgressCueActive','getWidgetTransientCueDeadline','scheduleNextWaveProgressCueRefresh']
    .map(name => extractFunction(html, name)).join('\n') +
    '\nlet recentNextWaveProgressCue=null, nextWaveProgressCueTimer=null;', timerBox);
  const peerPauses = [
    { habitId:'hydrate', dateKey:progressKey, actedAt:clock - 50 * 60 * 1000 },
    { habitId:'meditate', dateKey:progressKey, actedAt:clock - 40 * 60 * 1000 },
  ];
  timerBox.seed = { pauses:peerPauses };
  vm.runInContext('recentNextWaveProgressCue=seed; scheduleNextWaveProgressCueRefresh(new Date());', timerBox);
  assert.equal(vm.runInContext('getWidgetTransientCueDeadline(new Date(), null, seed)', timerBox), peerPauses[0].actedAt + 60 * 60 * 1000,
    `${label}: widget freshness uses the earliest peer pause`);
  assert.equal(timers[0].delay, peerPauses[0].actedAt + 60 * 60 * 1000 + 1 - clock);
  clock += timers[0].delay; timers[0].fn();
  assert.deepEqual(plain(vm.runInContext('recentNextWaveProgressCue', timerBox)), { pauses:[peerPauses[1]] },
    `${label}: expiry prunes only the expired pause and retains its peer`);
  assert.equal(timers[1].delay, peerPauses[1].actedAt + 60 * 60 * 1000 + 1 - clock);
  clock += timers[1].delay; timers[1].fn();
  assert.equal(vm.runInContext('recentNextWaveProgressCue', timerBox), null);
  assert.equal(vm.runInContext('nextWaveProgressCueTimer', timerBox), null);
  assert.equal(renders.length, 2, `${label}: both independent expiry boundaries refresh the real selector caller`);

  const freshProgressCue = { habitId:'hydrate', dateKey:progressKey, actedAt:progressNow.getTime() - 30 * 60 * 1000 };
  assert.equal(
    getNextWaveSuggestion(countHabits, {}, partialProgress, progressNow, null, null, null, freshProgressCue)?.habitId,
    'meditate',
    `${label}: a partially progressed Next Wave count habit rotates out during its cooldown`,
  );
  const expiredProgressCue = { habitId:'hydrate', dateKey:progressKey, actedAt:progressNow.getTime() - 61 * 60 * 1000 };
  assert.equal(
    getNextWaveSuggestion(countHabits, {}, partialProgress, progressNow, null, null, null, expiredProgressCue)?.habitId,
    'hydrate',
    `${label}: a partially progressed count habit can return after the 60-minute cooldown`,
  );
  assert.equal(
    getNextWaveSuggestion([countHabits[0]], {}, partialProgress, progressNow, null, null, null, freshProgressCue)?.reason,
    'progress-pause',
    `${label}: a cooling-down habit alone produces a quiet progress acknowledgment instead of a false completion`,
  );
  assert.match(html, /let nextWaveFocusCue = null;[\s\S]*let recentNextWaveProgressCue = null;/,
    `${label}: focused and acted-on Next Wave cues have explicit runtime state`);
  assert.match(html, /function focusNextWaveHabit\(\)[\s\S]*nextWaveFocusCue = \{ habitId, dateKey:dateKey\(now\), focusedAt:now\.getTime\(\) \};/,
    `${label}: opening a Next Wave habit records a fresh focus cue`);
  assert.match(extractFunction(html, 'adjustMeasuredHabit'), /createNextWaveProgressCue\(nextWaveFocusCue, id, direction, change\.complete, now\)[\s\S]*if\(progressCue\)pauses\.push\(progressCue\);[\s\S]*recentNextWaveProgressCue=pauses\.length\?\{pauses\}:null/,
    `${label}: measured progress retains peer pauses and adds the new per-habit cue`);
  assert.match(html, /getNextWaveSuggestion\(\s*HABITS,[\s\S]*recentCompletionCue, preferenceWindows, recentNextWaveProgressCue, selection\s*\)/,
    `${label}: rendering passes the progress cooldown into Next Wave selection`);

  const bedtimeWindow = atTime(21, 15);
  const bedtimeSuggestion = getNextWaveSuggestion(contextualHabits, doneFor(bedtimeWindow, ['beach']), {}, bedtimeWindow, { isDay:0 });
  assert.equal(bedtimeSuggestion.recommendationBoundaryAt, atTime(21, 30).getTime(),
    `${label}: an ideal recommendation carries its next actual phase transition as internal freshness metadata`);
  assert.deepEqual(
    plain(bedtimeSuggestion),
    {
      habitId:'winddown', category:'evening', icon:'🌙', reason:'ideal-now', eyebrow:'Ideal now',
      title:'Wind down', detail:'Your wind-down window before bed is open.', action:'View habit', targetLabel:'',
    },
    `${label}: the opening wind-down window is explained rather than selected only by category`,
  );

  const dinnerClosing = atTime(18, 10);
  const dinnerClosingSuggestion = getNextWaveSuggestion(
    [contextualHabits[0], dinner], doneFor(dinnerClosing, []), {}, dinnerClosing, { aqi:43, isDay:1 },
  );
  assert.equal(dinnerClosingSuggestion.recommendationBoundaryAt, atTime(19).getTime(),
    `${label}: closing guidance carries the actual end of its useful window rather than a routine refresh check`);
  assert.deepEqual(
    plain(dinnerClosingSuggestion),
    {
      habitId:'dinner', category:'fuel', icon:'🍳', reason:'window-closing', eyebrow:'Window closing',
      title:'Finish dinner', detail:'Your dinner window is closing.', action:'View habit', targetLabel:'',
    },
    `${label}: a closing meal window outranks favorable AQI as an optional outdoor opportunity`,
  );
  assert.deepEqual(
    plain(getNextWaveSuggestion([contextualHabits[0], dinner], doneFor(dinnerClosing, []), {}, dinnerClosing, { aqi:121, isDay:1 })),
    {
      habitId:'dinner', category:'fuel', icon:'🍳', reason:'window-closing', eyebrow:'Window closing',
      title:'Finish dinner', detail:'Your dinner window is closing.', action:'View habit', targetLabel:'',
    },
    `${label}: a genuine closing window outranks an environmental indoor adaptation`,
  );

  const afterDark = atTime(20);
  assert.equal(
    getNextWaveSuggestion(contextualHabits, doneFor(afterDark, ['winddown']), {}, afterDark, { aqi:43, isDay:0 })?.habitId,
    'meditate',
    `${label}: good AQI cannot make an after-dark outdoor walk outrank an eligible indoor habit`,
  );

  assert.deepEqual(
    plain(getNextWaveSuggestion([beach], doneFor(afterDark, []), {}, afterDark, { aqi:43, isDay:0 })),
    {
      habitId:'beach', category:'movement', icon:'🌊', reason:'after-dark-adapt', eyebrow:'Adapt tonight',
      title:'Outdoor walk or movement', detail:'Try 10 minutes of gentle indoor movement.', action:'View habit', targetLabel:'',
    },
    `${label}: an indoor version preserves the movement goal when darkness is the only blocker`,
  );

  const phaseCompetitors = [
    ['flexible', { id:'flexible-fit', context:{ start:360, idealStart:420, idealEnd:720, end:1260, setting:'indoor', duration:5 } }, 'still-fits'],
    ['late', { id:'late-fit', context:{ start:360, idealStart:420, idealEnd:720, lateStart:1140, end:1260, setting:'indoor', duration:5 } }, 'late-form'],
    ['available', { id:'available-fit', context:{ start:360, idealStart:1260, end:1320, setting:'indoor', duration:5 } }, 'available-now'],
  ];
  for (const [phase, partialHabit, expectedReason] of phaseCompetitors) {
    const competitor = { cat:'mind', icon:'○', text:`${phase} habit`, note:'Fits indoors', ...partialHabit };
    const suggestion = getNextWaveSuggestion([beach, competitor], doneFor(afterDark, []), {}, afterDark, { aqi:43, isDay:0 });
    assert.equal(suggestion.habitId, competitor.id,
      `${label}: an eligible ${phase} habit outranks a darkness fallback`);
    assert.equal(suggestion.reason, expectedReason,
      `${label}: the eligible ${phase} habit keeps its phase-specific framing`);
  }

  const veryLate = atTime(23);
  assert.equal(
    getNextWaveSuggestion([beach], doneFor(veryLate, []), {}, veryLate, { aqi:43, isDay:0 }).reason,
    'not-timely',
    `${label}: the indoor alternative is not used after the movement window itself has passed`,
  );

  const tooEarly = atTime(19, 21);
  const quiet = getNextWaveSuggestion([winddown], doneFor(tooEarly, []), {}, tooEarly, { isDay:1 });
  assert.equal(quiet.recommendationBoundaryAt, atTime(20, 30).getTime(),
    `${label}: Quiet Moment remains current until an open habit actually becomes eligible`);
  assert.deepEqual(
    plain(quiet),
    {
      habitId:null, category:null, icon:'○', reason:'not-timely', eyebrow:'A quiet moment',
      title:'Nothing stands out right now.', detail:'You still have 1 habit open today.', action:null,
    },
    `${label}: no-fit state is honest instead of forcing an untimely recommendation`,
  );

  const solarData = { isDay:0, sunrise:'6:58 AM', sunset:'7:30 PM' };
  const daylightBeforeSunrise = {
    id:'sunrise-walk', cat:'movement', icon:'🌅', text:'Morning outdoor light', note:'Step outside',
    context:{ start:360, end:720, setting:'outdoor', daylight:'required', duration:20 },
  };
  const beforeSunrise = atTime(6, 30);
  assert.deepEqual(
    plain(getHabitRecommendationFit(daylightBeforeSunrise, beforeSunrise, solarData)),
    { eligible:false, reason:'dark', phase:'unavailable', nextBoundary:418 },
    `${label}: a daylight-required habit whose window is open carries sunrise as its actual eligibility boundary`,
  );
  const sunriseQuiet = getNextWaveSuggestion(
    [daylightBeforeSunrise], doneFor(beforeSunrise, []), {}, beforeSunrise, solarData,
  );
  assert.equal(sunriseQuiet.recommendationBoundaryAt, atTime(6, 58).getTime(),
    `${label}: pre-sunrise Quiet Moment expires when the daylight-required habit becomes eligible`);

  const weatherObservedAt = atTime(4, 30).getTime();
  const sourceSensitiveQuiet = getNextWaveSuggestion(
    [daylightBeforeSunrise], doneFor(atTime(4, 30), []), {}, atTime(4, 30),
    { ...solarData, weatherObservedAt },
  );
  assert.equal(sourceSensitiveQuiet.recommendationSourceFreshUntil, atTime(6).getTime(),
    `${label}: daylight-dependent selection carries the observed weather source’s 90-minute hard deadline`);
  assert.equal(Object.keys(sourceSensitiveQuiet).includes('recommendationSourceFreshUntil'), false,
    `${label}: source-freshness metadata remains internal to snapshot authoring`);

  const daylightAfterSunrise = {
    ...daylightBeforeSunrise,
    id:'later-walk',
    context:{ ...daylightBeforeSunrise.context, start:450 },
  };
  assert.deepEqual(
    plain(getHabitRecommendationFit(daylightAfterSunrise, atTime(6, 15), solarData)),
    { eligible:false, reason:'early', phase:'unavailable', nextBoundary:450 },
    `${label}: a daylight-required habit whose configured start follows sunrise expires at that later opening`,
  );

  const tooLate = atTime(23);
  const lateQuiet = getNextWaveSuggestion(contextualHabits, doneFor(tooLate, []), {}, tooLate, { aqi:43, isDay:0 });
  assert.equal(lateQuiet.reason, 'not-timely', `${label}: passed windows produce the calm no-fit state`);
  assert.equal(lateQuiet.habitId, null, `${label}: passed windows do not force a habit`);

  const sunsetData = { aqi:43, isDay:1, sunrise:'6:58 AM', sunset:'7:42 PM' };
  const productionBeach = productionHabits.find(habit => habit.id === 'beach');
  const productionSleep = productionHabits.find(habit => habit.id === 'sleep');
  const productionFloss = productionHabits.find(habit => habit.id === 'floss');
  const productionMobility = productionHabits.find(habit => habit.id === 'stretch');
  const productionHydration = productionHabits.find(habit => habit.id === 'hydrate');
  const productionSunscreen = productionHabits.find(habit => habit.id === 'sunscreen');
  const productionDaylight = productionHabits.find(habit => habit.id === 'daylight');
  const completedExcept = (date, openIds) => doneFor(date, productionHabits
    .filter(habit => !openIds.includes(habit.id))
    .map(habit => habit.id));

  const poorAirSensitiveFit = getHabitRecommendationFit(productionBeach, atTime(12), { aqi:121, isDay:1 });
  assert.equal(poorAirSensitiveFit.eligible, false,
    `${label}: unfavorable air makes the standard outdoor version ineligible`);
  assert.equal(poorAirSensitiveFit.reason, 'poor-air-sensitive',
    `${label}: moderate sensitivity guidance is represented as an explicit blocker`);
  assert.equal(poorAirSensitiveFit.aqi, 121,
    `${label}: the blocker retains the reading needed by the adaptive version`);
  const indoorVersion = productionBeach.context?.versions?.indoor;
  assert.equal(indoorVersion?.setting, 'indoor', `${label}: movement declares an indoor adaptive version`);
  assert.equal(indoorVersion?.duration, 10, `${label}: the indoor version carries its own bounded duration`);
  assert.deepEqual(
    Object.keys(indoorVersion?.conditions || {}).sort(),
    ['dark','daylight-short','poor-air','poor-air-sensitive'],
    `${label}: one data-driven version covers light and air blockers without selector-specific copy`,
  );

  assert.equal(getHabitRecommendationFit(productionMobility, atTime(9), { isDay:1 }).phase, 'ideal',
    `${label}: mobility is ideal during its default preferred window`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(13), { isDay:1 }).phase, 'flexible',
    `${label}: mobility remains flexible after its default preferred window`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(21, 9), { isDay:0 }).phase, 'late',
    `${label}: mobility enters its gentle late form near the end of its eligible window`);

  const eveningPreference = {
    eligibleStart:840,
    idealStart:1080,
    idealEnd:1200,
    lateStart:1320,
    eligibleEnd:1380,
  };
  assert.deepEqual(
    plain(getEffectiveRecommendationContext(productionMobility, eveningPreference)),
    {
      ...plain(productionMobility.context),
      purpose:'none', cueEffect:'advisory', legacyBriefExposure:false,
      start:840,
      idealStart:1080,
      idealEnd:1200,
      lateStart:1320,
      end:1380,
    },
    `${label}: a future personal window replaces timing defaults without changing habit identity or category`,
  );
  assert.deepEqual(
    plain(getEffectiveRecommendationContext(productionMobility, { ...eveningPreference, idealEnd:1390 })),
    { ...plain(productionMobility.context), purpose:'none', cueEffect:'advisory', legacyBriefExposure:false },
    `${label}: malformed future preference windows fail closed as one atomic override`,
  );
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(17), { isDay:1 }, eveningPreference).phase, 'available',
    `${label}: a personalized habit can be available before its ideal window`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(19), { isDay:0 }, eveningPreference).phase, 'ideal',
    `${label}: a personalized evening preference determines the ideal phase`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(21), { isDay:0 }, eveningPreference).phase, 'flexible',
    `${label}: a personalized evening preference determines the flexible phase`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(22, 30), { isDay:0 }, eveningPreference).phase, 'late',
    `${label}: a personalized evening preference determines the late phase`);
  assert.equal(getHabitRecommendationFit(productionMobility, atTime(23), { isDay:0 }, eveningPreference).eligible, false,
    `${label}: a personalized eligibility boundary closes the recommendation window`);
  assert.equal(
    getHabitRecommendationFit({ ...productionMobility, cat:'movement' }, atTime(21, 9), { isDay:0 }).phase,
    'late',
    `${label}: moving mobility between browse categories does not alter recommendation timing`,
  );

  const mobilityIdeal = getNextWaveSuggestion(
    productionHabits, completedExcept(atTime(9), ['stretch']), {}, atTime(9), { isDay:1 }, null,
  );
  assert.deepEqual(
    plain(mobilityIdeal),
    {
      habitId:'stretch', category:'morning', icon:'🧘', reason:'ideal-now', eyebrow:'Ideal now',
      title:'Mobility', detail:'This is a good time for it.', action:'View habit', targetLabel:'',
    },
    `${label}: mobility keeps its habit title during its ideal window`,
  );
  const mobilityFlexible = getNextWaveSuggestion(
    productionHabits, completedExcept(atTime(13), ['stretch']), {}, atTime(13), { isDay:1 }, null,
  );
  assert.deepEqual(
    plain(mobilityFlexible),
    {
      habitId:'stretch', category:'morning', icon:'🧘', reason:'still-fits', eyebrow:'Still fits today',
      title:'Mobility', detail:'A mobility session can still work later in the day.', action:'View habit', targetLabel:'',
    },
    `${label}: mobility is framed as flexible after its preferred window`,
  );
  const mobilityLate = getNextWaveSuggestion(
    productionHabits, completedExcept(atTime(21, 9), ['stretch']), {}, atTime(21, 9), { isDay:0 }, null,
  );
  assert.deepEqual(
    plain(mobilityLate),
    {
      habitId:'stretch', category:'morning', icon:'🧘', reason:'late-form', eyebrow:'Keep it gentle',
      title:'Mobility', detail:'A lighter session can still work tonight.', action:'View habit', targetLabel:'',
    },
    `${label}: mobility keeps its title while late-form copy changes around it`,
  );

  const personalizedIdeal = getNextWaveSuggestion(
    productionHabits, completedExcept(atTime(19), ['stretch']), {}, atTime(19), { isDay:0 }, null,
    { stretch:eveningPreference },
  );
  assert.equal(personalizedIdeal.reason, 'ideal-now', `${label}: future personal windows flow through the selector`);
  assert.equal(personalizedIdeal.title, productionMobility.text, `${label}: personalization never changes habit identity`);

  const titleInvariantScenarios = [
    ['AQI adaptation', [productionBeach], atTime(12), { aqi:160, isDay:1 }, null],
    ['AQI opportunity', [productionBeach], atTime(12), { aqi:43, isDay:1 }, null],
    ['daylight cue', [productionDaylight], atTime(8), { isDay:1, sunrise:'6:58 AM', sunset:'7:42 PM' }, null],
    ['UV cue', [productionSunscreen], atTime(12), { uv:4, isDay:1 }, null],
    ['heat cue', [{ ...productionHydration, text:'Drink 24 oz water' }], atTime(12), { feel:95, isDay:1 }, null],
  ];
  for (const [scenario, habits, date, data, cue] of titleInvariantScenarios) {
    const suggestion = getNextWaveSuggestion(habits, doneFor(date, []), {}, date, data, cue);
    assert.equal(suggestion.title, habits[0].text, `${label}: ${scenario} preserves the current habit title`);
  }

  const afterBreakfast = atTime(9);
  const breakfastCue = {
    habitId:'breakfast',
    dateKey:'2026-08-31',
    completedAt:afterBreakfast.getTime() - 5 * 60 * 1000,
  };
  assert.deepEqual(
    plain(getNextWaveSuggestion(
      productionHabits,
      completedExcept(afterBreakfast, ['floss']),
      {},
      afterBreakfast,
      { isDay:1 },
      breakfastCue,
    )),
    {
      habitId:'floss', category:'hygiene', icon:'🦷', reason:'completion-cue', eyebrow:'An easy next step',
      title:'Floss', targetLabel:'',
      detail:'Breakfast is done. Take two minutes to floss.',
      action:'View habit',
    },
    `${label}: a fresh breakfast completion makes Floss the useful next step`,
  );
  const afterDinner = atTime(19);
  assert.equal(
    getNextWaveSuggestion(
      productionHabits,
      completedExcept(afterDinner, ['floss']),
      {},
      afterDinner,
      { isDay:0 },
      { habitId:'dinner', dateKey:'2026-08-31', completedAt:afterDinner.getTime() - 60 * 1000 },
    ).detail,
    'Dinner is done. Take two minutes to floss.',
    `${label}: dinner uses the same calm cue with the correct meal name`,
  );
  assert.notEqual(
    getNextWaveSuggestion(
      productionHabits,
      completedExcept(afterBreakfast, ['floss']),
      {},
      afterBreakfast,
      { isDay:1 },
      { habitId:'breakfast', dateKey:'2026-08-31', completedAt:afterBreakfast.getTime() - 16 * 60 * 1000 },
    ).reason,
    'completion-cue',
    `${label}: a meal checked more than 15 minutes ago does not masquerade as recent`,
  );
  assert.notEqual(
    getNextWaveSuggestion(
      productionHabits,
      completedExcept(afterBreakfast, ['floss', 'breakfast']),
      {},
      afterBreakfast,
      { isDay:1 },
      breakfastCue,
    ).reason,
    'completion-cue',
    `${label}: unchecking the source meal invalidates its cue`,
  );
  assert.notEqual(
    getNextWaveSuggestion(
      productionHabits,
      completedExcept(afterBreakfast, ['floss']),
      {},
      afterBreakfast,
      { isDay:1 },
      { habitId:'lunch', dateKey:'2026-08-31', completedAt:afterBreakfast.getTime() - 60 * 1000 },
    ).reason,
    'completion-cue',
    `${label}: lunch is not silently added to the approved breakfast/dinner cue`,
  );
  assert.deepEqual(Array.from(productionFloss.context.afterCompletion), ['breakfast','dinner'],
    `${label}: Floss declares its completion relationship independently of category`);

  const daylightClosing = atTime(19, 21);
  assert.equal(
    getNextWaveRefreshDelay([productionBeach], atTime(19), sunsetData),
    420050,
    `${label}: the clock refreshes when the final comfortable daylight window begins`,
  );
  assert.equal(
    getNextWaveRefreshDelay([productionBeach], daylightClosing, sunsetData),
    60050,
    `${label}: the clock refreshes when the full-duration outdoor version stops fitting`,
  );
  assert.equal(
    getNextWaveRefreshDelay([productionMobility], atTime(11, 59), null),
    60050,
    `${label}: the card refreshes when mobility leaves its ideal window`,
  );
  assert.equal(
    getNextWaveRefreshDelay([productionMobility], atTime(20, 29), null),
    60050,
    `${label}: the card refreshes when mobility enters its late form`,
  );
  assert.equal(
    getNextWaveRefreshDelay([productionMobility], atTime(19, 59), null, { stretch:eveningPreference }),
    60050,
    `${label}: future personal boundaries also schedule an immediate phase refresh`,
  );
  assert.deepEqual(
    plain(getNextWaveSuggestion(productionHabits, completedExcept(daylightClosing, ['beach']), {}, daylightClosing, sunsetData)),
    {
      habitId:'beach', category:'movement', icon:'🌊', reason:'daylight-closing', eyebrow:'Daylight closing',
      title:'Outdoor walk or movement', detail:'About 21 minutes of daylight remain.', action:'View habit', targetLabel:'',
    },
    `${label}: a barely sufficient daylight window is surfaced as closing rather than broadly favorable`,
  );

  const daylightTooShort = atTime(19, 30);
  assert.equal(
    getHabitRecommendationFit(productionBeach, daylightTooShort, sunsetData).reason,
    'daylight-short',
    `${label}: an outdoor habit is ineligible when its duration no longer fits before sunset`,
  );
  assert.equal(
    getNextWaveSuggestion(productionHabits, completedExcept(daylightTooShort, ['beach']), {}, daylightTooShort, sunsetData).reason,
    'low-light-adapt',
    `${label}: insufficient remaining daylight can preserve the movement goal indoors`,
  );

  const missedBedtime = atTime(22, 5);
  assert.equal(
    getNextWaveSuggestion(productionHabits, completedExcept(missedBedtime, ['sleep']), {}, missedBedtime, { isDay:0 }).reason,
    'not-timely',
    `${label}: the 10 PM bedtime target is not recommended after 10 PM`,
  );
  assert.equal(productionSleep.context.end, 1320, `${label}: the shipped sleep window closes at its stated 10 PM target`);

  assert.match(html, /id:'beach'[\s\S]{0,500}context:\{[^}]*setting:'outdoor'[^}]*daylight:'required'/,
    `${label}: the shipped outdoor habit declares setting and daylight context`);
  assert.match(html, /id:'beach'[\s\S]{0,700}goal:'Move every day'[\s\S]{0,500}versions:\{ indoor:/,
    `${label}: the shipped movement habit separates its goal from a structured indoor version`);
  assert.match(html, /id:'winddown'[\s\S]{0,500}context:\{[^}]*start:1230[^}]*idealStart:1275/,
    `${label}: the shipped wind-down habit has an explicit bedtime-relative window`);
  assert.match(html, /id:'medication'[\s\S]{0,500}context:\{[^}]*recommend:false/,
    `${label}: prescribed medication is never selected by a generic fallback`);
  assert.match(html, /function renderNextWave\(now = new Date\(\)\)[\s\S]*scheduleNextWaveContextRefresh\(now\)/,
    `${label}: every recommendation render schedules the next context boundary refresh`);
}

console.log('next wave context eligibility regression tests passed for mobile and desktop');
