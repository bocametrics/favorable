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
    const originalStorage = await page.evaluate(() => ({...localStorage}));
    await page.evaluate(() => openHabitEditorPage('dinner'));
    await page.locator('#habitEditorBody [data-editor-disclosure="preferred"] > summary').click();
    await page.waitForSelector('#habitEditorBody .eh-relative-offset',{visible:true});
    const editorDinner = await page.evaluate(() => {
      const row = document.querySelector('#habitEditorBody .edit-habit');
      const start = row.querySelector('.eh-relative-offset');
      const first = recommendationDraftFromEditor('dinner');
      const spanHidden = row.querySelector('.eh-relative-span').closest('label').hidden;
      start.value='270';
      start.dispatchEvent(new Event('input',{bubbles:true}));
      const updated = recommendationDraftFromEditor('dinner');
      return {first:first.preference,updated:updated.preference,finish:updated.constraints.finishBy,spanHidden};
    });
    assert.deepEqual(editorDinner,{first:{mode:'relative',anchor:'bedtime',offset:-300},updated:{mode:'relative',anchor:'bedtime',offset:-270},finish:{anchor:'bedtime',offset:-120},spanHidden:true});
    await page.locator('#habitEditorSave').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wavelength_recommendation_config_v1'))?.settings?.some(e=>e.habitId==='dinner'&&e.policy.preference.offset===-270));
    await page.reload({waitUntil:'load'});
    assert.deepEqual(await page.evaluate(() => ALL_HABITS.find(h=>h.id==='dinner').recommendationPolicy.preference),{mode:'relative',anchor:'bedtime',offset:-270},'the edited two-boundary rule survives Save and reload');
    await page.evaluate(saved => {localStorage.clear(); for(const [k,v] of Object.entries(saved)) localStorage.setItem(k,v);},originalStorage);
    await page.reload({waitUntil:'load'});
    if (output) {
      fs.mkdirSync(output, { recursive:true });
      await page.screenshot({ path:path.join(output, `dinner-0437-${theme}.png`) });
    }
    const lunchResult = await page.evaluate(() => {
      const catalog = createDefaultHabitCatalogState(dateKey(new Date()));
      const project = (overrides = {}, rules = null) => buildCompleteHabitCatalog(DEFAULT_HABITS, overrides, catalog, customNextWaveState, null, rules).find(h=>h.id==='lunch');
      const lunch = project();
      const saved = project({}, {settings:[{habitId:'lunch',policy:{...lunch.recommendationPolicy, constraints:{daylight:false,finishBy:null}},history:[]}]});
      const legacy = project({lunch:{preferenceWindow:{idealStart:720,idealEnd:750}}});
      const observe = (hour, minute) => {
        window.clock = +new Date(2026,11,6,hour,minute);
        HABITS = [lunch]; renderHabits(new Date());
        return {id:document.getElementById('nextWaveAction').dataset.habitId || '', manual:!!document.querySelector('.habit-toggle[data-habit-id="lunch"]')};
      };
      return {pref:lunch.recommendationPolicy.preference, finish:lunch.recommendationPolicy.constraints.finishBy,
        label:lunch.targetLabel, duration:lunch.context.duration ?? null, saved:saved.recommendationPolicy.constraints.finishBy,
        legacy:legacy.recommendationPolicy, samples:[observe(14,59),observe(15,0),observe(20,45)]};
    });
    assert.deepEqual(lunchResult.finish,{clock:900},'stock Lunch has an editable 3 p.m. deadline');
    assert.deepEqual(lunchResult.pref,{mode:'around',minute:690});
    assert.equal(lunchResult.label,'by 3:00 PM');
    assert.equal(lunchResult.duration,null);
    assert.equal(lunchResult.saved,null);
    assert.deepEqual(lunchResult.legacy.preference,{mode:'legacy-window',idealStart:720,idealEnd:750});
    assert.equal(lunchResult.legacy.constraints.finishBy,null);
    assert.deepEqual(lunchResult.samples,['lunch','',''].map(id=>({id,manual:true})));
    await page.reload({waitUntil:'load'});
    const mealDefaults = await page.evaluate(() => {
      const catalog = createDefaultHabitCatalogState(dateKey(new Date()));
      const project = (bedtime, overrides = {}) => buildCompleteHabitCatalog(DEFAULT_HABITS,
        {sleep:{params:{targetTime:bedtime}}, ...overrides}, catalog, customNextWaveState, null, null);
      const get = (list,id) => list.find(h=>h.id===id);
      const meals=project('23:00'), dinner=get(meals,'dinner');
      const observes = minute => {
        window.clock = +new Date(2026,11,6,Math.floor(minute/60),minute%60);
        HABITS=[dinner]; renderHabits(new Date());
        return {id:document.getElementById('nextWaveAction').dataset.habitId || '', manual:!!document.querySelector('[data-habit-id="dinner"].habit-toggle')};
      };
      return {duration:['breakfast','lunch','dinner'].map(id=>get(meals,id).context.duration ?? null),
        preference:dinner.recommendationPolicy.preference, deadline:dinner.recommendationPolicy.constraints.finishBy,
        midnight:compileRecommendationPolicy(dinner.recommendationPolicy,{bedtime:60}),
        legacy:get(project('23:00',{dinner:{params:{targetTime:'20:15'}}}),'dinner').recommendationPolicy.constraints.finishBy,
        savedDuration:resolveSharedHabitDuration(dinner,{durationMode:'planned',plannedDuration:25}).minutes,
        samples:[1079,1080,1259,1260].map(observes)};
    });
    assert.deepEqual(mealDefaults.duration,[null,null,null],'stock meals do not assume a planned duration');
    assert.deepEqual(mealDefaults.preference,{mode:'relative',anchor:'bedtime',offset:-300},'Dinner starts five hours before bedtime without an ideal-window span');
    assert.deepEqual(mealDefaults.deadline,{anchor:'bedtime',offset:-120});
    assert.deepEqual(mealDefaults.samples,['','dinner','dinner',''].map(id=>({id,manual:true})));
    assert.equal(mealDefaults.midnight.start,1200,'bedtime at 1 am starts dinner suggestions at 8 pm');
    assert.equal(mealDefaults.midnight.end,1380,'bedtime at 1 am stops dinner suggestions at 11 pm');
    assert.deepEqual(mealDefaults.legacy,{clock:1215},'an explicit legacy Dinner deadline is preserved');
    assert.equal(mealDefaults.savedDuration,25,'an explicitly planned meal duration is retained');
    const rows = await page.evaluate(() => {
      const original = HABITS;
      const defaults = DEFAULT_HABITS.find(habit => habit.id === 'dinner');
      const catalog = createDefaultHabitCatalogState(dateKey(new Date()));
      const base = buildCompleteHabitCatalog(DEFAULT_HABITS, {}, catalog, customNextWaveState, null)
        .find(habit => habit.id === 'dinner');
      // These cases are the legacy 30-minute clock-based Dinner contract.
      const policy = normalizeRecommendationPolicy(legacyRecommendationPolicy({...base,savedDinnerClock:true}, true));
      const update = changes => normalizeRecommendationState({ schemaVersion:1, settings:[{
        habitId:'dinner', policy:{ ...policy, ...changes }, history:[],
      }] }, recommendationKnownIds(catalog));
      const by = clock => ({ ...policy.constraints, finishBy:{ clock } });
      const project = (overrides = {}, rules = null) => {
        const legacyPolicy = overrides.dinner?.params?.targetTime ? null : update({});
        const projected = buildCompleteHabitCatalog(DEFAULT_HABITS, overrides, catalog, customNextWaveState, null, rules ?? legacyPolicy)
          .find(habit => habit.id === 'dinner');
        return {...projected, context:{...projected.context,duration:30,urgencyStart:Math.max(0,projected.context.end-45)}};
      };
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
    const breakfast = await page.evaluate(() => {
      const catalog = createDefaultHabitCatalogState(dateKey(new Date()));
      const project = (wake, overrides = {}, rules = null) => buildCompleteHabitCatalog(DEFAULT_HABITS,
        { wake:{params:{targetTime:wake}}, ...overrides }, catalog, customNextWaveState, null, rules).find(h=>h.id==='breakfast');
      const renderAt = (habit, hour, minute, second = 0) => {
        window.clock = +new Date(2026,11,6,hour,minute,second);
        HABITS = [habit];
        renderHabits(new Date());
        return { suggested:document.getElementById('nextWaveAction').dataset.habitId || '', manual:Boolean(document.querySelector('.habit-toggle[data-habit-id="breakfast"]')) };
      };
      const early = project('07:00'), late = project('10:00');
      const legacy = project('07:00',{breakfast:{preferenceWindow:{idealStart:525,idealEnd:555}}});
      const configured = project('07:00',{}, {schemaVersion:1,settings:[{habitId:'breakfast',policy:{...early.recommendationPolicy,
        preference:{mode:'any'}, constraints:{daylight:false,finishBy:null}},history:[]}]});
      const editor = document.createElement('div');
      editor.innerHTML = renderRecommendationFields(late,late.recommendationPolicy).finish;
      return { early:early.recommendationPolicy, lateEnd:late.context.end, target:late.targetLabel,
        legacy:legacy.recommendationPolicy, configured:configured.recommendationPolicy,
        editor:{mode:editor.querySelector('.eh-finish-mode').value, offset:editor.querySelector('.eh-finish-offset').value,
          direction:editor.querySelector('.eh-finish-direction').value},
        atWake:renderAt(early,7,0), lastStart:renderAt(early,9,59,59), noLongerFits:renderAt(early,10,0),
        lateWake:renderAt(late,10,0), afterDeadline:renderAt(late,13,0), evening:renderAt(late,20,45),
        clearedDeadline:renderAt(configured,20,45) };
    });
    assert.deepEqual(breakfast.early.preference,{mode:'relative',anchor:'wake',offset:0,span:60},'Breakfast preferred time defaults to one hour starting at wake');
    assert.deepEqual(breakfast.early.constraints.finishBy,{anchor:'wake',offset:180});
    assert.equal(breakfast.lateEnd,780);
    assert.equal(breakfast.target,'by 1:00 PM');
    assert.deepEqual(breakfast.legacy.preference,{mode:'legacy-window',idealStart:525,idealEnd:555});
    assert.equal(breakfast.legacy.constraints.finishBy,null);
    assert.equal(breakfast.configured.constraints.finishBy,null);
    assert.deepEqual(breakfast.editor,{mode:'wake',offset:'180',direction:'after'});
    for (const label of ['atWake','lastStart','lateWake','clearedDeadline']) assert.deepEqual(breakfast[label],{suggested:'breakfast',manual:true},label);
    for (const label of ['noLongerFits','afterDeadline','evening']) assert.deepEqual(breakfast[label],{suggested:'',manual:true},label);
    console.log(JSON.stringify({ servedHash, ...rows, breakfast, errors }, null, 2));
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
