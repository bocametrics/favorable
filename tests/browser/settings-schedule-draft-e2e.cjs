'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {launch, PUPPETEER_REVISIONS} = require('puppeteer-core');
const {computeExecutablePath, Browser} = require('@puppeteer/browsers');

const html = readFileSync(process.env.SCHEDULE_TEST_HTML || join(__dirname, '../../index.html'));
const dialog = '#dailyScheduleLeaveDialog';
const state = page => page.evaluate(() => ({
  view:document.documentElement.dataset.activeView,
  pair:[document.getElementById('dailyWakeTime').value, document.getElementById('dailyBedtime').value],
  help:document.getElementById('habitAnchorHelp').textContent,
  disabled:document.getElementById('dailyScheduleSave').disabled,
  focus:document.activeElement.id, scroll:scrollY,
  position:history.state?.wavelengthHistoryPosition,
  raw:localStorage.getItem(CUSTOM_HABITS_KEY), journal:localStorage.getItem(IMPORT_JOURNAL_KEY),
}));
const edit = (page, field, value, type = 'input') => page.evaluate(({field,value,type}) => {
  const input = document.getElementById(field);
  input.closest('details').open = true;
  input.scrollIntoView({block:'center'});
  input.focus({preventScroll:true});
  input.value = value;
  input.dispatchEvent(new Event(type,{bubbles:true}));
}, {field,value,type});
const waitView = (page, view) => page.waitForFunction(view => document.documentElement.dataset.activeView === view, {}, view);
const openDialog = page => page.waitForSelector(`${dialog}[open]`, {timeout:1000});
const closedDialog = page => page.waitForSelector(`${dialog}[open]`, {hidden:true});
const clickAction = (page, action) => page.click(`${dialog} button[data-schedule-action="${action}"]`);
const button = (page, id) => page.evaluate(id => {
  const node = document.getElementById(id);
  const disclosure = node.closest('details');
  if (disclosure) disclosure.open = true;
  node.scrollIntoView({block:'center'});
}, id).then(() => page.click(`#${id}`));
const assertNoWrites = async (page, before) => {
  const after = await state(page);
  assert.equal(after.raw,before.raw,'must not change saved clocks');
  assert.equal(after.journal,before.journal,'must not change journal');
};

async function main() {
  const server = createServer((req,res) => {
    if (req.url === '/app') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
    return res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}/app`;
  let browser, passed = 0, failed = 0;
  try {
    browser = await launch({executablePath:process.env.FAVORABLE_BROWSER || process.env.WAVELENGTH_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname,'../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    }),headless:true,pipe:true,args:['--no-sandbox'],defaultViewport:{width:390,height:844}});
    const themes = ['light','dark'].includes(process.env.WAVELENGTH_THEME) ? [process.env.WAVELENGTH_THEME] : ['light','dark'];
    for (const theme of themes) {
      const test = async (name, run) => {
        if (process.env.SCHEDULE_CASE && !name.includes(process.env.SCHEDULE_CASE)) return;
        const context = await browser.createBrowserContext();
        const errors = [];
        const open = async (enterSettings = true, nativeReminder = false) => {
          const page = await context.newPage();
          page.setDefaultTimeout(4000);
          page.setDefaultNavigationTimeout(20000);
          page.on('pageerror',error => errors.push(error.message));
          await page.setRequestInterception(true);
          page.on('request',request => (request.url().startsWith(url) ? request.continue() : request.abort()));
          await page.evaluateOnNewDocument((theme,nativeReminder) => {
            localStorage.setItem('wavelength_theme',theme);
            navigator.serviceWorker.register = async () => {};
            if (nativeReminder) {
              window.WavelengthNative = {isNative:true,notifications:{
                getPending:async () => ({notifications:[]}),
                addActionListener:callback => { window.tapNativeReminder = callback; },
              }};
            }
          }, theme,nativeReminder);
          const response = await page.goto(url,{waitUntil:'domcontentloaded'});
          assert.deepEqual(await response.buffer(),html,'server must use the exact candidate');
          if (await page.$('#onboardingSkip')) await button(page,'onboardingSkip');
          await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme),theme);
          if (enterSettings) {
            await page.click('#navSettings');
            await waitView(page,'settings');
            // Navigation restores the view's scroll position on the next frame.
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
          }
          return page;
        };
        try {
          await run(await open(),open);
          assert.deepEqual(errors,[], 'no uncaught browser errors');
          console.log(`PASS ${theme} ${name}`); passed++;
        } catch (error) {
          console.error(`FAIL ${theme} ${name}\n${error.stack}`); failed++;
        } finally { await context.close(); }
      };

      await test('dock Keep/Escape/Discard preserve the draft until resolved', async page => {
        const original = await state(page);
        await edit(page,'dailyWakeTime','07:15');
        await edit(page,'dailyBedtime','23:25','change');
        const draft = await state(page);
        await page.click('#navHome');
        assert.equal((await state(page)).view,'settings','dirty dock navigation must wait for a decision');
        await openDialog(page);
        const semantics = await page.evaluate(selector => {
          const el = document.querySelector(selector);
          return {label:document.getElementById(el.getAttribute('aria-labelledby'))?.textContent,
            description:document.getElementById(el.getAttribute('aria-describedby'))?.textContent,
            focus:document.activeElement.textContent, overflow:document.documentElement.scrollWidth > innerWidth};
        }, dialog);
        assert.match(semantics.label,/unsaved/i);
        assert.ok(semantics.description);
        assert.match(semantics.focus,/keep editing/i);
        assert.equal(semantics.overflow,false);
        await page.keyboard.press('Escape');
        await closedDialog(page);
        const kept = await state(page);
        assert.deepEqual(kept.pair,draft.pair);
        assert.equal(kept.focus,'dailyBedtime');
        assert.equal(kept.scroll,draft.scroll);
        assert.equal(kept.position,draft.position);
        await page.click('#navHome');
        await openDialog(page);
        await page.mouse.click(2,2);
        await closedDialog(page);
        assert.deepEqual((await state(page)).pair,draft.pair);
        await page.click('#navInsights');
        await openDialog(page);
        await clickAction(page,'keep');
        await closedDialog(page);
        assert.deepEqual((await state(page)).pair,draft.pair);
        await page.click('#navInsights');
        await openDialog(page);
        await clickAction(page,'discard');
        await waitView(page,'insights');
        await page.click('#navSettings');
        assert.deepEqual((await state(page)).pair,original.pair);
        await assertNoWrites(page,original);
      });

      await test('unchanged normalized values and same-tab taps are quiet', async page => {
        const original = await state(page);
        assert.equal(original.disabled,true,'unchanged save is disabled');
        const bounds = await page.evaluate(() => [...document.querySelectorAll('.daily-schedule-field input')].map(n=>[n.min,n.max]));
        assert.deepEqual(bounds,[['03:00','12:00'],['18:00','23:59']]);
        await edit(page,'dailyWakeTime','07:20');
        assert.equal((await state(page)).disabled,false);
        assert.equal(await page.evaluate(() => document.getElementById('dailyScheduleDirty').textContent),'Unsaved changes');
        await page.click('#navSettings');
        assert.equal((await state(page)).pair[0],'07:20');
        assert.equal((await state(page)).position,original.position);
        assert.equal(await page.$(`${dialog}[open]`),null);
        await edit(page,'dailyWakeTime',original.pair[0]);
        assert.equal((await state(page)).disabled,true);
        await page.click('#navHome');
        await waitView(page,'home');
        await assertNoWrites(page,original);
      });

      await test('Back and Forward keep or replay the original history entry', async page => {
        await page.click('#navInsights');
        await waitView(page,'insights');
        await page.click('#navSettings');
        const original = await state(page);
        await edit(page,'dailyWakeTime','08:05');
        await page.goBack();
        await openDialog(page);
        assert.equal((await state(page)).position,original.position,'restore current entry before prompting');
        await clickAction(page,'keep');
        await closedDialog(page);
        assert.equal((await state(page)).view,'settings');
        await page.evaluate(() => history.back());
        await openDialog(page);
        await clickAction(page,'save');
        await waitView(page,'insights');
        assert.equal((await state(page)).position,original.position-1);
        await page.goForward();
        await waitView(page,'settings');
        assert.equal((await state(page)).pair[0],'08:05');
        assert.equal((await state(page)).disabled,true);
      });

      await test('save from modal commits both inclusive boundaries exactly once', async page => {
        await edit(page,'dailyWakeTime','03:00');
        await edit(page,'dailyBedtime','23:59');
        await page.evaluate(() => {
          const setItem = Storage.prototype.setItem;
          window.clockWrites = 0;
          Storage.prototype.setItem = function(key,value) {
            if (key === CUSTOM_HABITS_KEY) window.clockWrites++;
            return setItem.call(this,key,value);
          };
        });
        await page.click('#navHome');
        await openDialog(page);
        await clickAction(page,'save');
        await waitView(page,'home');
        const saved = await state(page);
        const overrides = JSON.parse(saved.raw);
        assert.equal(overrides.wake.params.targetTime,'03:00');
        assert.equal(overrides.sleep.params.targetTime,'23:59');
        assert.equal(saved.journal,null);
        assert.equal(await page.evaluate(() => window.clockWrites),1);
        assert.equal(await page.evaluate(() => document.querySelector('#toast.show')?.textContent),'Daily schedule saved.');
        await page.click('#navSettings');
        assert.equal((await state(page)).help,'Daily schedule saved.');
        await edit(page,'dailyWakeTime','12:00');
        await edit(page,'dailyBedtime','18:00');
        assert.equal((await state(page)).help,'');
        assert.notEqual(await page.evaluate(() => document.querySelector('#toast.show')?.textContent),'Daily schedule saved.');
        await button(page,'dailyScheduleSave');
        assert.equal((await state(page)).help,'Daily schedule saved.');
        assert.equal((await state(page)).disabled,true);
      });

      await test('invalid time from modal never writes or leaves', async page => {
        const original = await state(page);
        await edit(page,'dailyWakeTime','12:01');
        await edit(page,'dailyBedtime','23:40');
        await page.click('#navHome');
        await openDialog(page);
        await clickAction(page,'save');
        await closedDialog(page);
        const after = await state(page);
        assert.equal(after.view,'settings');
        assert.equal(after.focus,'dailyWakeTime');
        assert.match(after.help,/wake time.*3:00 AM.*noon/i);
        assert.deepEqual(after.pair,['12:01','23:40']);
        assert.equal(await page.evaluate(() => document.getElementById('dailyWakeTime').getAttribute('aria-invalid')),'true');
        await assertNoWrites(page,original);
      });

      await test('a peer edit before the storage event cannot be overwritten', async (page, open) => {
        const peer = await open(false);
        await page.bringToFront();
        await edit(page,'dailyWakeTime','08:10');
        await page.click('#navHome');
        await openDialog(page);
        await page.evaluate(() => {
          window.blockedStorageEvents = 0;
          addEventListener('storage',event => {
            if (event.key === CUSTOM_HABITS_KEY) { window.blockedStorageEvents++; event.stopImmediatePropagation(); }
          }, true);
        });
        const external = '{"sleep":{"params":{"targetTime":"21:50"}}}';
        await peer.evaluate(raw => localStorage.setItem(CUSTOM_HABITS_KEY,raw),external);
        await page.waitForFunction(raw => localStorage.getItem(CUSTOM_HABITS_KEY) === raw,{},external);
        const before = await state(peer);
        await clickAction(page,'save');
        await closedDialog(page);
        const after = await state(page);
        assert.equal(after.view,'settings');
        assert.equal(after.pair[0],'08:10');
        assert.match(after.help,/saved habits changed/i);
        await assertNoWrites(page,before);
        assert.ok(await page.evaluate(() => window.blockedStorageEvents > 0));
        await page.click('#navHome');
        await openDialog(page);
        await clickAction(page,'discard');
        await waitView(page,'home');
        await page.click('#navSettings');
        assert.equal((await state(page)).pair[1],'21:50');
      });

      await test('an existing journal is kept and failed write rolls back both clocks', async page => {
        await edit(page,'dailyWakeTime','08:10');
        await edit(page,'dailyBedtime','22:50');
        await page.evaluate(() => localStorage.setItem(IMPORT_JOURNAL_KEY, '{"previous":[]}'));
        let before = await state(page);
        await button(page,'dailyScheduleSave');
        assert.match((await state(page)).help,/needs recovery/i);
        await assertNoWrites(page,before);
        await page.evaluate(() => {
          localStorage.removeItem(IMPORT_JOURNAL_KEY);
          const removeItem = Storage.prototype.removeItem;
          Storage.prototype.removeItem = function(key) {
            if (key === IMPORT_JOURNAL_KEY) {
              Storage.prototype.removeItem = removeItem;
              throw Error('Injected schedule cleanup failure');
            }
            return removeItem.call(this,key);
          };
        });
        before = await state(page);
        await page.click('#navHome');
        await openDialog(page);
        await clickAction(page,'save');
        await closedDialog(page);
        const failed = await state(page);
        assert.match(failed.help,/injected schedule cleanup failure/i);
        assert.equal(failed.view,'settings');
        assert.deepEqual(failed.pair,['08:10','22:50']);
        await assertNoWrites(page,before);
        await button(page,'dailyScheduleSave');
        assert.equal((await state(page)).help,'Daily schedule saved.');
      });

      await test('same-view repopulation preserves a draft', async page => {
        const original = await state(page);
        await edit(page,'dailyWakeTime','08:45');
        await page.evaluate(() => setActiveView('settings',false));
        assert.equal((await state(page)).pair[0],'08:45','same-view refresh cannot erase a draft');
        await assertNoWrites(page,original);
      });

      await test('backup entry waits to open the file picker', async page => {
        const original = await state(page);
        await edit(page,'dailyWakeTime','08:45');
        await page.evaluate(() => { document.getElementById('importFile').click = () => { window.pickerOpened = true; }; });
        await button(page,'importBtn');
        assert.equal(await page.evaluate(() => Boolean(window.pickerOpened)),false,'do not open the picker before resolving the draft');
        await openDialog(page);
        await clickAction(page,'keep');
        await closedDialog(page);
        assert.equal((await state(page)).pair[0],'08:45');
        await button(page,'importBtn');
        await openDialog(page);
        await clickAction(page,'discard');
        assert.equal(await page.evaluate(() => Boolean(window.pickerOpened)),true);
        assert.deepEqual((await state(page)).pair,original.pair);
        await assertNoWrites(page,original);
      });

      await test('native reminder navigation respects an open schedule draft', async (_, open) => {
        const page = await open(true,true);
        const original = await state(page);
        await edit(page,'dailyBedtime','23:33');
        await page.evaluate(() => window.tapNativeReminder());
        assert.equal((await state(page)).view,'settings','native route should not hide the draft');
        await openDialog(page);
        await clickAction(page,'discard');
        await waitView(page,'home');
        await assertNoWrites(page,original);
      });

      await test('a browser reload offers to keep the unsaved draft', async page => {
        const original = await state(page);
        await edit(page,'dailyWakeTime','09:42');
        const prompt = new Promise(resolve => page.once('dialog',async dialog => {
          await dialog.dismiss();
          resolve(dialog.type());
        }));
        const client = await page.createCDPSession();
        await client.send('Page.reload');
        const outcome = await Promise.race([prompt, new Promise(resolve => setTimeout(() => resolve(null),1000))]);
        assert.equal(outcome,'beforeunload','cross-document exit must not silently erase a draft');
        assert.equal((await state(page)).pair[0],'09:42');
        await assertNoWrites(page,original);
      });
    }
  } finally {
    await browser?.close();
    server.close();
  }
  console.log(`${passed} passed, ${failed} failed`);
  if (failed || !passed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
