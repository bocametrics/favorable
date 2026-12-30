'use strict';
const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { launch } = require('puppeteer-core');

const html = readFileSync(join(__dirname, '../../index.html'));
const server = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type':'text/html' }).end(html);
});

(async () => {
  const profile = mkdtempSync(join(tmpdir(), 'brush-blockers-'));
  let browser;
  const errors = [];
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await launch({ executablePath:process.env.FAVORABLE_BROWSER, headless:true, pipe:true,
      userDataDir:profile, defaultViewport:{ width:390, height:844 } });
    const page = await browser.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin + '/') ? request.continue() : request.abort());
    await page.evaluateOnNewDocument(theme => {
      Object.defineProperty(navigator, 'geolocation', { configurable:true, value:null });
      localStorage.setItem('wavelength_theme', theme);
    }, process.env.WAVELENGTH_THEME || 'light');
    const fresh = async () => {
      if (page.url().startsWith(origin)) await page.evaluate(() => localStorage.clear());
      assert.deepEqual(await (await page.goto(origin)).buffer(), html, 'exact served candidate');
    };
    async function test(name, run) {
      try { await fresh(); await run(); console.log(`PASS ${name}`); }
      catch (error) { process.exitCode = 1; console.error(`FAIL ${name}`, error); }
    }
    const links = id => page.evaluate(id => ALL_HABITS.find(h => h.id === id).recommendationPolicy.afterAny, id);
    await test('new reverse link is rejected without disabling inherited Brush', async () => {
      assert.deepEqual(await links('brush-teeth'), ['breakfast']);
      await page.evaluate(() => openHabitEditorPage('breakfast'));
      const selector = '.eh-related-source[value="brush-teeth"]';
      await page.click('[data-editor-disclosure="related"] > summary');
      await page.click(selector);
      const save = await page.evaluate(selector => {
        const input = document.querySelector(selector);
        const snapshot = () => JSON.stringify(Object.fromEntries(Object.entries(localStorage).sort()));
        const before = snapshot();
        return { checked:input.checked, disabled:document.getElementById('habitEditorSave').disabled,
          invalid:input.closest('.eh-related-habits').getAttribute('aria-invalid'), saved:saveHabitEditorPage(), unchanged:before === snapshot() };
      }, selector);
      assert.equal(save.checked, true);
      assert.equal(save.saved, false, 'new Breakfast → Brush must not displace inherited Brush → Breakfast');
      assert.equal(save.disabled, true);
      assert.equal(save.invalid, 'true');
      assert.equal(save.unchanged, true);
      assert.deepEqual(await links('brush-teeth'), ['breakfast']);
    });
    await test('pre-upgrade indirect reverse path survives import, Reset, and reload', async () => {
      const result = await page.evaluate(async () => {
        const payload = createBackupPayload();
        const entry = (habitId, sources) => {
          const prior = ALL_HABITS.find(h => h.id === habitId).recommendationPolicy;
          const policy = { ...prior, afterAny:sources };
          return { habitId, policy, history:[{ at:0, policy:prior }, { at:1700000000000, policy }] };
        };
        payload.recommendationConfig = { schemaVersion:1, settings:[entry('breakfast',['lunch']), entry('lunch',['brush-teeth'])] };
        await importBackupFile({ text:async () => JSON.stringify(payload) });
        const raw = () => JSON.parse(localStorage.getItem(RECOMMENDATION_CONFIG_KEY));
        const before = raw();
        const inherited = ALL_HABITS.find(h => h.id === 'brush-teeth').recommendationPolicy.afterAny;
        // Make this inactive-by-default habit reachable in the normal editor.
        openAddHabitPage('all', 'home');
        Object.assign(addHabitRoute, { scope:'all', habitId:'brush-teeth', destination:'hygiene' });
        if (!confirmLibraryHabit()) throw new Error('Could not add the Brush fixture');
        openHabitEditorPage('brush-teeth');
        const checked = document.querySelector('.eh-related-source[value="breakfast"]').checked;
        const reset = resetHabitEditorDefaults();
        return { expected:payload.recommendationConfig, before, inherited, checked, reset, after:raw() };
      });
      assert.deepEqual(result.before, result.expected);
      assert.deepEqual(result.inherited, []);
      assert.equal(result.checked, false);
      assert.equal(result.reset, true, 'Reset must restore compatible defaults without deleting the old reverse path');
      assert.deepEqual(result.after.settings.filter(entry => entry.habitId !== 'brush-teeth'), result.before.settings);
      assert.deepEqual(result.after.settings.find(entry => entry.habitId === 'brush-teeth').policy.afterAny, []);
      await page.reload();
      assert.deepEqual(await links('brush-teeth'), []);
      assert.deepEqual(await links('breakfast'), ['lunch']);
      assert.deepEqual(await links('lunch'), ['brush-teeth']);
      const afterImport = await page.evaluate(async () => {
        const payload = createBackupPayload();
        const brush = payload.recommendationConfig.settings.find(entry => entry.habitId === 'brush-teeth');
        const before = localStorage.getItem(RECOMMENDATION_CONFIG_KEY);
        brush.policy.afterAny = ['breakfast'];
        brush.history.at(-1).policy = brush.policy;
        await importBackupFile({ text:async () => JSON.stringify(payload) });
        return { unchanged:localStorage.getItem(RECOMMENDATION_CONFIG_KEY) === before,
          failed:document.getElementById('toast').textContent.includes('Import failed') };
      });
      assert.deepEqual(afterImport, { unchanged:true, failed:true }, 'current authored cycles are not grandfathered');
    });
    await test('late Brush cue widget expires at the exact full-fit cutoff, not Finish by', async () => {
      const result = await page.evaluate(() => {
        const brush = DEFAULT_HABITS.find(h => h.id === 'brush-teeth');
        const breakfast = DEFAULT_HABITS.find(h => h.id === 'breakfast');
        const policy = { ...legacyRecommendationPolicy(brush,true), constraints:{ daylight:false, finishBy:{ clock:540 } } };
        const configuration = { schemaVersion:1, settings:[{ habitId:brush.id, policy, history:[] }] };
        const habits = projectRecommendationCatalog([{ ...brush, context:{ ...brush.context, duration:2 } }, breakfast], configuration, null);
        const time = (h,m,s=0,ms=0) => new Date(2026,11,29,h,m,s,ms);
        const at = time(8,51), key = dateKey(at);
        const done = { [key]:{ breakfast:true } };
        const cue = { habitId:'breakfast', dateKey:key, completedAt:at.getTime() };
        const suggest = (date, source = cue) => getNextWaveSuggestion(habits, done, {}, date, null, source, null, null,
          createNextUpSelection(date, habits));
        const current = suggest(at);
        const earlier = time(8,20), earlyCue = { ...cue, completedAt:earlier.getTime() };
        const earlyBoundary = suggest(earlier, earlyCue).recommendationBoundaryAt;
        const priorCue = recentCompletionCue;
        recentCompletionCue = cue;
        let snapshot;
        try { snapshot = publishWidgetSnapshot(at, current, { isNative:true, widgets:{ publish() {} } }); }
        finally { recentCompletionCue = priorCue; }
        return { current:current.reason, exact:suggest(time(8,58)).reason, after:suggest(time(8,58,0,1)).habitId,
          freshUntil:snapshot.nextWave.freshUntil, nextRefreshAt:snapshot.nextRefreshAt,
          retainUntil:snapshot.nextWave.retainUntil, cutoff:time(8,58,0,1).toISOString(),
          earlyBoundary, freshnessEnd:time(8,35).getTime() };
      });
      assert.equal(result.current, 'completion-cue');
      assert.equal(result.exact, 'completion-cue');
      assert.equal(result.after, null);
      assert.equal(result.freshUntil, result.cutoff);
      assert.ok(Date.parse(result.nextRefreshAt) <= Date.parse(result.cutoff));
      assert.equal(result.retainUntil, undefined, 'transient cues must not be retained');
      assert.equal(result.earlyBoundary, result.freshnessEnd, 'the source age still expires an earlier cue first');
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
    rmSync(profile, { recursive:true, force:true });
    console.log('Owned browser profile removed');
  }
})().catch(error => { process.exitCode = 1; console.error(error); });
