const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');
const { PUPPETEER_REVISIONS } = require('puppeteer-core');

const html = readFileSync(join(__dirname, '../../index.html'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const day = '2026-12-27', yesterday = '2026-12-26';
const snapshot = page => page.evaluate(() => ({
  tracking:localStorage.getItem(STORAGE_KEY), insights:localStorage.getItem(INSIGHT_STORAGE_KEY),
  journal:localStorage.getItem(IMPORT_JOURNAL_KEY), state:JSON.stringify(state), history:JSON.stringify(insightHistory),
  undo:nextUpUndo?.id ?? null, completion:recentCompletionCue?.habitId ?? null,
  pause:JSON.stringify(recentNextWaveProgressCue), focusCue:JSON.stringify(nextWaveFocusCue),
}));
const durable = ({tracking, insights, journal}) => ({tracking, insights, journal});
const measured = (page, id, direction) => page.evaluate(({id,direction}) => {
  const row = document.querySelector(`.habit[data-id="${id}"]`);
  const button = [...row.querySelectorAll('button')].find(b => b.classList.contains(`progress-${direction}`));
  if (!button || button.disabled) throw Error(`Missing enabled ${id} ${direction}`);
  button.click();
}, {id,direction});
const click = (page, id) => page.$eval(`#${id}`, node => node.click());
const resetClosed = page => page.waitForFunction(() => !document.querySelector('#resetTodayDialog[open]') && !history.state?.favorableResetToday);
const installFault = (page, boundary) => page.evaluate(boundary => {
  const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
  const keys = { tracking:STORAGE_KEY, insights:INSIGHT_STORAGE_KEY, journal:IMPORT_JOURNAL_KEY };
  const fail = () => { window.faultUsed = true; throw Error('synthetic storage failure'); };
  Storage.prototype.setItem = function(key, value) {
    if (!window.faultUsed && boundary !== 'cleanup' && key === keys[boundary]) fail();
    return set.call(this,key,value);
  };
  Storage.prototype.removeItem = function(key) {
    if (!window.faultUsed && boundary === 'cleanup' && key === keys.journal) fail();
    return remove.call(this,key);
  };
}, boundary);

(async () => {
  const server = createServer((req,res) => {
    if (req.url === '/app') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}/app`;
  let browser, failures = 0, passed = 0;
  try {
    browser = await launch({executablePath:process.env.FAVORABLE_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname,'../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    }),headless:true,pipe:true,args:['--no-sandbox'],defaultViewport:{width:390,height:844}});
    for (const theme of ['light','dark']) {
      const test = async (name, run) => {
        if (process.env.PROGRESS_CASE && !name.includes(process.env.PROGRESS_CASE)) return;
        const context = await browser.createBrowserContext();
        const errors = [];
        const open = async (seed = true) => {
          const page = await context.newPage();
          page.on('pageerror',error => errors.push(error.message));
          await page.evaluateOnNewDocument(theme => {
            const ActualDate = Date;
            window.testClock = new ActualDate(2026,11,27,10,30).getTime();
            window.Date = class extends ActualDate {
              constructor(...args) { super(...(args.length ? args : [window.testClock])); }
              static now() { return window.testClock; }
            };
            localStorage.setItem('wavelength_theme',theme);
            navigator.serviceWorker.register = async () => {};
            window.deferPeerEvents = false;
            window.observedPeerEvents = [];
            addEventListener('storage', e => {
              if (window.deferPeerEvents) { window.observedPeerEvents.push(e); e.stopImmediatePropagation(); }
            }, true);
          }, theme);
          const response = await page.goto(url);
          assert.equal(hash(await response.buffer()),hash(html));
          await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
          if (seed) await page.evaluate(() => {
            const sample = (id, config = {}) => ({...ALL_HABITS.find(h=>h.id===id),days:[0,1,2,3,4,5,6],context:{recommend:false},...config});
            ALL_HABITS = HABITS = [sample('journal'),sample('floss'),sample('hydrate',{measurement:'amount',target:8,step:2,unit:'cups'}),sample('meditate',{measurement:'count',target:4,step:1})];
            userOrder = HABITS.map(h=>h.id);
            const now = new Date(), key = dateKey(now);
            state = {...state,done:{'2026-12-26':{journal:true}},progress:{'2026-12-26':{hydrate:2},[key]:{hydrate:2,meditate:2}},streak:0,longestStreak:0};
            insightHistory = normalizeInsightHistory(null, ALL_HABITS, false);
            recordInsightCompletion(insightHistory,'journal',new Date(2026,11,26,10),true);
            currentCat = 'all';
            saveState(); saveInsightHistory(now); renderHabits(now);
          });
          return page;
        };
        try {
          await run(open);
          assert.deepEqual(errors,[], 'no errors escaped the event handler');
          console.log(`PASS ${theme} ${name}`); passed++;
        } catch (error) {
          console.error(`FAIL ${theme} ${name}: ${error.stack}`); failures++;
        } finally { await context.close(); }
      };
      await test('measured: stale Amount + and Count − cannot overwrite a peer, before or after the event',async open => {
        const first=await open(), stale=await open();
        await stale.evaluate(()=>window.deferPeerEvents=true);
        await first.$eval('.habit[data-id="journal"]',row=>row.click());
        const peer=await snapshot(first);
        assert.equal(JSON.parse(peer.tracking).done[day].journal,true,'actual peer UI completed Journal');
        assert.equal(await stale.evaluate(()=>nextUpStorageConflict),false,'peer event is withheld');
        await measured(stale,'hydrate','plus');
        assert.deepEqual(durable(await snapshot(stale)),durable(peer),'measured tap must not erase the saved peer completion');
        await stale.waitForFunction(()=>observedPeerEvents.some(e=>e.key===STORAGE_KEY));
        await stale.evaluate(()=>{window.deferPeerEvents=false; observedPeerEvents.forEach(e=>dispatchEvent(new StorageEvent('storage',{key:e.key,oldValue:e.oldValue,newValue:e.newValue,storageArea:localStorage})));});
        assert.equal(await stale.evaluate(()=>nextUpStorageConflict),true);
        await measured(stale,'meditate','minus');
        assert.deepEqual(durable(await snapshot(stale)),durable(peer));
      });
      await test('measured: pending recovery refuses to touch either document',async open => {
        const page=await open();
        await page.evaluate(()=>localStorage.setItem(IMPORT_JOURNAL_KEY,JSON.stringify({previous:[[STORAGE_KEY,localStorage.getItem(STORAGE_KEY)]]})));
        const before=await snapshot(page);
        await measured(page,'hydrate','plus');
        assert.deepEqual(await snapshot(page),before);
      });
      await test('measured: peer archive refuses a tap before the storage event',async open => {
        const stale=await open(), peer=await open();
        await stale.evaluate(()=>window.deferPeerEvents=true);
        const before=await snapshot(stale);
        await peer.evaluate(()=>{
          const today=dateKey(new Date());
          const next=setHabitActiveOnDate(habitCatalogState,'hydrate',false,today,ALL_HABITS);
          const saved=saveHabitCatalogState(next,DEFAULT_HABITS,categoryState.definitions.map(c=>c.id),today);
          if (isHabitActiveOnDate(saved,'hydrate',today)) throw Error('archive fixture did not take effect');
        });
        await stale.waitForFunction(()=>observedPeerEvents.some(e=>e.key===HABIT_CATALOG_KEY));
        assert.equal(await stale.evaluate(()=>nextUpStorageConflict),false);
        assert.deepEqual(durable(await snapshot(stale)),durable(before),'the peer changed only the catalog');
        await measured(stale,'hydrate','plus');
        assert.deepEqual(await snapshot(stale),before,'a stale row must not record progress for the archived habit');
      });
      await test('measured: completion and correction commit only the journaled documents',async open => {
        const page=await open();
        await page.evaluate(()=>{
          HABITS.find(h=>h.id==='floss').context.afterCompletion=['hydrate'];
          state.progress[dateKey(new Date())].hydrate=6;
          saveState();
          renderHabits(new Date());
          window.progressWrites=[];
          const set=Storage.prototype.setItem, remove=Storage.prototype.removeItem;
          const paths={[STORAGE_KEY]:'tracking',[INSIGHT_STORAGE_KEY]:'insights',[IMPORT_JOURNAL_KEY]:'journal'};
          Storage.prototype.setItem=function(key,value) { if(paths[key]) progressWrites.push(`set:${paths[key]}`); return set.call(this,key,value); };
          Storage.prototype.removeItem=function(key) { if(paths[key]) progressWrites.push(`remove:${paths[key]}`); return remove.call(this,key); };
        });
        const expected=['set:journal','set:tracking','set:insights','remove:journal'];
        await measured(page,'hydrate','plus');
        const complete=await snapshot(page);
        assert.equal(JSON.parse(complete.tracking).done[day].hydrate,true);
        assert.equal(JSON.parse(complete.tracking).progress[day].hydrate,8);
        assert.ok(JSON.parse(complete.insights).days[day].completions.hydrate);
        assert.equal(complete.completion,'hydrate');
        assert.deepEqual(await page.evaluate(()=>progressWrites.splice(0)),expected);
        await measured(page,'hydrate','minus');
        const reopened=await snapshot(page);
        assert.equal(JSON.parse(reopened.tracking).done[day].hydrate,undefined);
        assert.equal(JSON.parse(reopened.tracking).progress[day].hydrate,6);
        assert.equal(JSON.parse(reopened.insights).days[day]?.completions.hydrate,undefined);
        assert.equal(reopened.completion,null);
        assert.deepEqual(await page.evaluate(()=>progressWrites.splice(0)),expected);
      });
      for (const fault of ['journal','tracking','insights','cleanup']) await test(`measured: rollback on ${fault}`,async open => {
        const page=await open();
        const before=await snapshot(page);
        await installFault(page,fault);
        await measured(page,'hydrate','plus');
        assert.equal(await page.evaluate(()=>window.faultUsed),true,`${fault} boundary reached`);
        assert.deepEqual(await snapshot(page),before,'failure must preserve both documents and live state');
        await measured(page,'hydrate','plus');
        const after=await snapshot(page);
        assert.equal(JSON.parse(after.tracking).progress[day].hydrate,4,'one successful retry adds exactly one step');
        assert.equal(after.journal,null);
      });
      await test('reset: cancel and Escape preserve progress; confirm clears only the named day across routines',async open => {
        const page=await open();
        await page.$eval('.habit[data-id="journal"]',row=>row.click());
        await page.$eval('.habit[data-id="floss"]',row=>row.click());
        await page.evaluate(()=>{currentCat='move'; renderHabits(new Date());});
        const before=await snapshot(page);
        await click(page,'resetBtn');
        assert.deepEqual(await snapshot(page),before,'opening reset cannot clear anything');
        const dialog=await page.$eval('dialog[open]',el=>el.innerText);
        assert.match(dialog,/December 27, 2026/);
        assert.match(dialog,/across all routines/i);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'resetTodayCancel');
        await click(page,'resetTodayCancel');
        await resetClosed(page);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'resetBtn');
        assert.deepEqual(await snapshot(page),before);
        await click(page,'resetBtn'); await page.keyboard.press('Escape');
        await resetClosed(page);
        assert.deepEqual(await snapshot(page),before);
        await click(page,'resetBtn'); await page.evaluate(()=>history.back());
        await resetClosed(page);
        assert.deepEqual(await snapshot(page),before,'browser Back cancels without touching either document');
        await click(page,'resetBtn'); await click(page,'resetTodayConfirm');
        await resetClosed(page);
        const after=await snapshot(page), tracking=JSON.parse(after.tracking), prev=JSON.parse(before.tracking);
        assert.ok(!Object.hasOwn(tracking.done,day) && !Object.hasOwn(tracking.progress,day));
        assert.deepEqual(tracking.done[yesterday],prev.done[yesterday]);
        assert.deepEqual(tracking.progress[yesterday],prev.progress[yesterday]);
        assert.deepEqual(JSON.parse(after.insights).days[yesterday],JSON.parse(before.insights).days[yesterday]);
        assert.equal(JSON.parse(after.insights).days[day],undefined);
        assert.equal(after.completion,null);
        assert.equal(after.undo,null);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'homeDailyTotal');
        assert.equal(await page.$eval('#resetBtn',node=>node.getClientRects().length),0);
      });
      for (const invalid of ['midnight','timezone','peer','insights fault']) await test(`reset: refuses ${invalid}`,async open => {
        const page=await open();
        const other=invalid==='peer' ? await open(false) : null;
        const initial = await snapshot(page);
        await click(page,'resetBtn');
        assert.deepEqual(durable(await snapshot(page)),durable(initial),'no writes on open');
        if (invalid==='midnight') await page.evaluate(()=>window.testClock+=24*60*60*1000);
        if (invalid==='timezone') await page.emulateTimezone('Pacific/Honolulu');
        if (other) await other.evaluate(()=>{
          const peer=JSON.parse(localStorage.getItem(STORAGE_KEY)); peer.done[dateKey(new Date())]={journal:true}; localStorage.setItem(STORAGE_KEY,JSON.stringify(peer));
        });
        if(invalid==='insights fault') await installFault(page,'insights');
        const before=await snapshot(page);
        await click(page,'resetTodayConfirm');
        assert.deepEqual(durable(await snapshot(page)),durable(before),'invalid confirmation preserves durable state');
        if (invalid==='insights fault') {
          assert.equal(await page.evaluate(()=>window.faultUsed),true);
          assert.deepEqual(await snapshot(page),before,'failed confirmation preserves live state and cues');
          assert.match(await page.$eval('#resetTodayError',el=>el.textContent),/couldn’t save/i);
          await click(page,'resetTodayConfirm');
          await resetClosed(page);
          assert.equal(JSON.parse((await snapshot(page)).tracking).progress[day],undefined,'explicit retry succeeds');
        }
      });
    }
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
  assert.ok(passed+failures>0,'nonempty test inventory');
  console.log(`${passed} passed, ${failures} failed; HTML ${hash(html)}`);
  if (failures) process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
