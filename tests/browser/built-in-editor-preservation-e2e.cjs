'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {launch} = require('puppeteer-core');
const html = readFileSync(require('node:path').resolve(__dirname, '../../index.html'));
const server = createServer((req,res) => {
  if (req.url !== '/') { res.writeHead(404).end(); return; }
  res.writeHead(200, {'Content-Type':'text/html'}).end(html);
});

(async () => {
  let browser;
  const failures = [];
  async function test(label, fn) {
    try { await fn(); console.log('PASS', label); }
    catch (error) { failures.push(label); console.error('FAIL', label, error); }
  }
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,defaultViewport:{width:375,height:800}});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    page.on('dialog', dialog => dialog.accept());
    await page.setRequestInterception(true);
    page.on('request', request => request.url().startsWith(origin + '/') ? request.continue() : request.abort());
    page.setDefaultTimeout(6000);
    await page.goto(origin);
    async function fresh(overrides = {}) {
      await page.evaluate(overrides => {
        localStorage.clear();
        localStorage.setItem(CUSTOM_HABITS_KEY, JSON.stringify(overrides));
        localStorage.setItem(THEME_STORAGE_KEY, 'light');
      }, overrides);
      await page.reload();
    }
    async function click(selector) {
      await page.waitForSelector(selector, {visible:true});
      await page.evaluate(selector => document.querySelector(selector).scrollIntoView({block:'center',behavior:'instant'}), selector);
      await page.click(selector);
    }
    async function edit(id) {
      if (await page.evaluate(() => document.querySelector('#manageCategoryView').hidden)) {
        await click('#homeManageBtn');
        await click('#manageBtn');
      }
      await click(`#manageCategoryList [data-habit-id="${id}"] .manage-habit-row-button`);
      await page.waitForSelector(`#habitEditorView [data-id="${id}"]`, {visible:true});
    }
    async function set(selector, value) {
      await page.evaluate((selector, value) => {
        const node = document.querySelector(selector);
        node.value = value;
        node.dispatchEvent(new Event('input', {bubbles:true}));
      }, selector, value);
    }
    const name = () => page.evaluate(() => document.querySelector('.eh-text').value);
    const stored = id => page.evaluate(id => loadCustomHabits()?.[id], id);
    const storage = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).sort()));
    async function save() {
      await click('#habitEditorSave:not(:disabled)');
      await page.waitForSelector('#habitEditorView', {hidden:true});
    }

    await test('changed names are safe and unique; renaming/reset keeps recorded completion and the stable ID', async () => {
      await fresh();
      const activity = await page.evaluate(() => {
        const day = dateKey(new Date());
        toggleHabit('beach');
        return [day, state.done[day].beach, insightHistory.days[day]?.completions?.beach];
      });
      assert.equal(activity[1], true);
      assert.ok(activity[2]);
      await edit('beach');
      const initial = await name();
      for (const invalid of ['  ＦＬＯＳＳ ', '\u200d', 'Hidden\u202Ename', 'A'.repeat(31)]) {
        const before = await storage();
        await set('.eh-text', invalid);
        assert.equal(await page.evaluate(() => document.querySelector('.eh-text').getAttribute('aria-invalid')), 'true', invalid);
        assert.equal(await page.evaluate(() => saveHabitEditorPage()), false, invalid);
        assert.deepEqual(await storage(), before, invalid);
      }
      await set('.eh-text', '  Café  &  <tea>  ');
      await save();
      await page.reload();
      await edit('beach');
      assert.equal(await name(), 'Café & <tea>');
      await click('#habitEditorReset');
      await page.waitForFunction(initial => document.querySelector('.eh-text')?.value === initial, {}, initial);
      await page.reload();
      assert.deepEqual(await page.evaluate(([day]) => [day, state.done[day].beach, insightHistory.days[day]?.completions?.beach], activity), activity);
      await edit('beach');
      assert.equal(await name(), initial);
    });

    await test('untouched legacy title is exact and a new clock-shaped name cannot edit the actual clock', async () => {
      const legacy = '  Original unrecognized wake name with  spacing\r\nand lines  ';
      await fresh({wake:{text:legacy,params:{targetTime:'08:15'}}});
      await edit('wake');
      assert.equal(await name(), legacy.replace(/\r\n/g, '\n'));
      await set('.eh-note', 'Describe my morning');
      await save();
      assert.equal((await stored('wake')).text, legacy);
      await edit('wake');
      await set('.eh-text', 'Wake at 7:30 AM');
      await save();
      await page.reload();
      await edit('wake');
      assert.equal(await name(), 'Wake at 7:30 AM');
      assert.equal((await stored('wake')).params.targetTime, '08:15');
      const backup = await page.evaluate(() => createBackupPayload());
      await page.evaluate(async backup => importBackupFile({text:async () => JSON.stringify(backup)}), backup);
      await page.reload();
      await edit('wake');
      assert.equal(await name(), 'Wake at 7:30 AM');
      assert.equal((await stored('wake')).text, legacy);
      await click('#habitEditorReset');
      await page.waitForFunction(() => document.querySelector('.eh-text')?.value === 'Wake');
      assert.equal((await stored('wake')).params.targetTime, '08:15');
    });

    await test('backup import rejects duplicate or unsafe new names without changing stored data', async () => {
      await fresh();
      const original = await page.evaluate(() => createBackupPayload());
      for (const [displayName, message] of [['Ｆｌｏｓｓ', /already exists/], ['\u200d', /invalid display name/i]]) {
        const before = await storage();
        await page.evaluate(async backup => importBackupFile({text:async () => JSON.stringify(backup)}),
          {...original,customHabits:{beach:{displayName}}});
        assert.match(await page.evaluate(() => document.querySelector('#toast').textContent), message);
        assert.deepEqual(await storage(), before);
      }
    });

    for (const [setting, label] of [['indoor','Indoor'], ['either','Indoors or outdoors'], [null,'Not set']]) {
      await test(`locked Outdoor walk displays and preserves ${label}`, async () => {
        await fresh();
        const raw = await page.evaluate(setting => {
          const habit = ALL_HABITS.find(h => h.id === 'beach');
          const policy = {...habit.recommendationPolicy, setting};
          const config = JSON.stringify({schemaVersion:1,settings:[{habitId:'beach',policy,history:[{at:0,policy}]}]});
          localStorage.setItem(RECOMMENDATION_CONFIG_KEY, config);
          return config;
        }, setting);
        await page.reload();
        await edit('beach');
        await click('[data-editor-disclosure="setting"] > summary');
        assert.match(await page.evaluate(() => document.querySelector('[data-editor-disclosure="setting"]').innerText), new RegExp(label));
        assert.equal(await page.$('select.eh-setting'), null);
        await set('.eh-note', 'Leave location intact');
        assert.equal(await page.evaluate(() => recommendationDraftFromEditor('beach').setting), setting);
        await save();
        assert.equal(await page.evaluate(() => localStorage.getItem(RECOMMENDATION_CONFIG_KEY)), raw);
        await edit('beach');
        await click('#habitEditorReset');
        assert.equal(await page.evaluate(() => document.querySelector('.eh-setting-value').textContent), label);
        assert.equal(await page.evaluate(() => ALL_HABITS.find(h => h.id === 'beach').recommendationPolicy.setting), setting);
      });
    }

    for (const [id, title, input, changed] of [['wake','Wake','#dailyWakeTime','08:20'], ['sleep','In bed','#dailyBedtime','23:25']]) {
      await test(`${title}: one shared schedule destination, guarded Keep/Discard and real Back/Forward`, async () => {
        await fresh({[id]:{preferenceWindow:null}});
        const savedRules = await page.evaluate(id => {
          const policy = {...ALL_HABITS.find(h => h.id === id).recommendationPolicy,
            afterAny:['floss'],setting:'indoor',constraints:{daylight:true,finishBy:{clock:720}}};
          const raw = JSON.stringify({schemaVersion:1,settings:[{habitId:id,policy,history:[{at:0,policy}]}]});
          localStorage.setItem(RECOMMENDATION_CONFIG_KEY, raw);
          return raw;
        }, id);
        await page.reload();
        await edit(id);
        const before = await name();
        const link = '#habitEditorView .eh-edit-daily-schedule';
        assert.equal((await page.$$(link)).length, 1);
        assert.equal(await page.$('.eh-next-wave-enabled, .eh-duration-field, .eh-finish-mode, .eh-custom-preferred-time'), null);
        await set('.eh-note', 'Keep my stored rules');
        await save();
        assert.equal(await page.evaluate(() => localStorage.getItem(RECOMMENDATION_CONFIG_KEY)), savedRules);
        assert.equal((await stored(id)).preferenceWindow, null);
        await edit(id);
        await set('.eh-text', 'Discard me');
        await click('[data-editor-disclosure="preferred"] > summary');
        await click(link);
        await click('#habitDiscardKeep');
        assert.equal(await name(), 'Discard me');
        assert.equal(await page.evaluate(() => document.activeElement.matches('.eh-edit-daily-schedule')), true);
        await click(link);
        await click('#habitDiscardConfirm');
        await page.waitForFunction(() => !document.querySelector('#settingsView').hidden && document.activeElement.id === 'habitAnchorsHeading');
        assert.equal(await page.evaluate(() => document.querySelector('#habitEditorView').hidden), true);
        assert.equal(await page.evaluate(() => history.state.wavelengthMainView), 'settings');
        await set(input, changed);
    if (!await page.$eval('#settingsSchedule', n=>n.open)) await page.click('#settingsSchedule > summary');
        await click('#dailyScheduleSave');
        assert.equal((await stored(id)).params.targetTime, changed);
        await page.goBack();
        await page.waitForSelector('#habitEditorView .eh-text', {visible:true});
        assert.equal(await name(), before);
        assert.equal(await page.evaluate(id => document.querySelector('.eh-shared-schedule-help').textContent.includes(formatSystemClockTime(ALL_HABITS.find(h => h.id === id).params.targetTime)), id), true);
        await page.goForward();
        await page.waitForFunction(() => !document.querySelector('#settingsView').hidden && document.activeElement.id === 'habitAnchorsHeading');
        assert.equal(await page.evaluate(selector => document.querySelector(selector).value, input), changed);
        assert.equal(await page.evaluate(() => localStorage.getItem(RECOMMENDATION_CONFIG_KEY)), savedRules);
      });
    }
    await test('no runtime errors', () => assert.deepEqual(errors, []));
  } finally {
    await browser?.close();
    server.close();
  }
  assert.deepEqual(failures, []);
})().catch(error => { console.error(error); process.exitCode = 1; });
