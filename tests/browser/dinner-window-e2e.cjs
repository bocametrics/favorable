const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const origin = process.env.WAVELENGTH_ORIGIN || 'http://127.0.0.1:8791';
const theme = process.env.WAVELENGTH_THEME || 'light';
const executablePath = process.env.WAVELENGTH_BROWSER || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const output = process.env.WAVELENGTH_SHOT_DIR;
const day = '2026-12-06';

(async () => {
  let browser;
  const errors = [];
  try {
    browser = await puppeteer.launch({ executablePath, headless:true, args:['--no-sandbox', '--disable-gpu'] });
    const page = await browser.newPage();
    await page.setViewport({ width:390, height:844, isMobile:true, hasTouch:true });
    await page.emulateTimezone(process.env.WAVELENGTH_TZ || 'America/New_York');
    page.on('pageerror', error => errors.push(error.message));
    await page.evaluateOnNewDocument((day, theme) => {
      const RealDate = Date;
      window.clock = new RealDate(`${day}T04:37:00`).getTime();
      window.Date = class extends RealDate {
        constructor(...args) { super(...(args.length ? args : [window.clock])); }
        static now() { return window.clock; }
      };
      localStorage.setItem('wavelength_theme', theme);
      Object.defineProperty(navigator, 'geolocation', { configurable:true, value:null });
    }, day, theme);
    const response = await page.goto(origin, { waitUntil:'load' });
    assert.equal(response.status(), 200);
    const servedHash = crypto.createHash('sha256').update(await response.buffer()).digest('hex');
    const candidateHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../../index.html'))).digest('hex');
    assert.equal(servedHash, candidateHash);
    await page.waitForSelector('html[data-favorable-boot="tracker"] #nextWaveCard',{visible:true});
    if (output) {
      fs.mkdirSync(output, { recursive:true });
      await page.screenshot({ path:path.join(output, `dinner-0437-${theme}.png`) });
    }
    const rows = await page.evaluate(() => {
      const original = HABITS;
      const defaults = DEFAULT_HABITS.find(habit => habit.id === 'dinner');
      const catalog = createDefaultHabitCatalogState(dateKey(new Date()));
      const base = buildCompleteHabitCatalog(DEFAULT_HABITS, {}, catalog, customNextWaveState, null)
        .find(habit => habit.id === 'dinner');
      const policy = normalizeRecommendationPolicy(legacyRecommendationPolicy(base, true));
      const update = changes => normalizeRecommendationState({ schemaVersion:1, settings:[{
        habitId:'dinner', policy:{ ...policy, ...changes }, history:[],
      }] }, recommendationKnownIds(catalog));
      const by = clock => ({ ...policy.constraints, finishBy:{ clock } });
      const project = (overrides = {}, rules = null) =>
        buildCompleteHabitCatalog(DEFAULT_HABITS, overrides, catalog, customNextWaveState, null, rules)
          .find(habit => habit.id === 'dinner');
      const defaultDinner = project();
      function observe(label, habits, minute = 277) {
        window.clock = new Date(2026, 11, 6, Math.floor(minute / 60), minute % 60).getTime();
        const now = new Date();
        HABITS = habits;
        const preferences = getPreferenceWindowsMap(habits);
        // Render and read the exact Home fields. Run the same selector separately for diagnostics.
        renderNextWave(now);
        const suggestion = getNextWaveSuggestion(habits, state.done, state.progress, now, rhythmWeatherData,
          recentCompletionCue, preferences, recentNextWaveProgressCue, createNextUpSelection(now));
        const habit = habits.find(h => h.id === 'dinner') || habits[0];
        const text = id => document.getElementById(id).textContent;
        return { label, minute, greeting:getGreetingForHour(now.getHours()).text,
          context:getEffectiveRecommendationContext(habit, preferences[habit.id]),
          fit:getHabitRecommendationFit(habit, now, rhythmWeatherData, preferences[habit.id]),
          suggestion:{ ...suggestion, boundaryAt:suggestion.recommendationBoundaryAt },
          card:{ habitId:document.getElementById('nextWaveAction').dataset.habitId,
            eyebrow:text('nextWaveEyebrow'), title:text('nextWaveTitle'), target:text('nextWaveTarget'), detail:text('nextWaveDetail') } };
      }
      const custom = { id:'custom-early', text:'Early routine', cat:'fuel', icon:'☕', weight:1,
        context:compileRecommendationPolicy({ ...policy, preference:{ mode:'around', minute:277 }, constraints:by(330) }, {}, 15) };
      return { theme:document.documentElement.dataset.theme, authoredStart:defaults.context.start, rows:[
        observe('fresh catalog', original),
        observe('default dinner isolated', [defaultDinner]),
        observe('minute before stock preference', [defaultDinner], 1004),
        observe('stock preference starts', [defaultDinner], 1005),
        observe('stock ideal', [defaultDinner], 1020),
        observe('stock latest fit', [defaultDinner], 1110),
        observe('stock no longer fits', [defaultDinner], 1111),
        observe('legacy edited deadline', [project({ dinner:{ params:{ targetTime:'12:00' } } })]),
        observe('legacy edited deadline preference starts', [project({ dinner:{ params:{ targetTime:'12:00' } } })], 585),
        observe('unrelated saved rule change', [project({}, update({ setting:'either' }))]),
        observe('explicit early deadline only', [project({}, update({ constraints:by(330) }))]),
        observe('explicit early deadline is actually closing', [project({}, update({ constraints:by(330) }))], 285),
        observe('explicit early preference with stock deadline', [project({}, update({ preference:{ mode:'around', minute:277 } }))]),
        observe('explicit early preference and deadline', [project({}, update({ preference:{ mode:'around', minute:277 }, constraints:by(330) }))]),
        observe('explicit any time with stock deadline', [project({}, update({ preference:{ mode:'any' } }))]),
        observe('explicit saved opening still gates', [project({}, update({ preference:{ mode:'legacy-window', eligibleStart:450, idealStart:480, idealEnd:570 } }))]),
        observe('custom early schedule', [custom]),
      ] };
    });
    console.log(JSON.stringify({ servedHash, ...rows, errors }, null, 2));
    assert.deepEqual(errors, []);
    assert.equal(rows.theme, theme);
    const byLabel = Object.fromEntries(rows.rows.map(row => [row.label, row]));
    assert.equal(rows.authoredStart, 960);
    assert.equal(byLabel['default dinner isolated'].greeting, 'Good night');
    assert.notEqual(byLabel['fresh catalog'].card.habitId,'dinner');
    for (const label of ['default dinner isolated', 'minute before stock preference', 'legacy edited deadline', 'unrelated saved rule change', 'explicit early deadline only']) {
      const row = byLabel[label];
      assert.notEqual(row.card.habitId, 'dinner', `${label}: ${JSON.stringify(row.card)}`);
      assert.equal(row.context.start, 0, label);
      assert.equal(row.fit.eligible, true, label);
      assert.equal(row.suggestion.reason,'not-timely',label);
    }
    assert.equal(byLabel['explicit saved opening still gates'].fit.reason,'early');
    assert.equal(byLabel['explicit saved opening still gates'].fit.nextBoundary,450);
    for (const [label, reason, id, target] of [
      ['stock preference starts', 'ideal-now', 'dinner', 'by 7:00 PM'],
      ['stock ideal', 'ideal-now', 'dinner', 'by 7:00 PM'],
      ['stock latest fit', 'window-closing', 'dinner', 'by 7:00 PM'],
      ['legacy edited deadline preference starts', 'ideal-now', 'dinner', 'by 12:00 PM'],
      ['explicit early deadline is actually closing', 'window-closing', 'dinner', 'by 5:30 AM'],
      ['explicit early preference with stock deadline', 'ideal-now', 'dinner', 'by 7:00 PM'],
      ['explicit early preference and deadline', 'ideal-now', 'dinner', 'by 5:30 AM'],
      ['explicit any time with stock deadline', 'available-now', 'dinner', 'by 7:00 PM'],
      ['custom early schedule', 'ideal-now', 'custom-early', ''],
    ]) {
      const row = byLabel[label];
      assert.equal(row.suggestion.reason, reason, label);
      assert.equal(row.card.habitId, id, label);
      assert.equal(row.card.target, target, label);
    }
    assert.equal(byLabel['stock no longer fits'].fit.reason, 'duration-short');
    assert.equal(byLabel['stock no longer fits'].card.habitId, '');
  } finally {
    await browser?.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
