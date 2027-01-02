const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { launch } = require('puppeteer-core');
const html = readFileSync(path.join(__dirname,'../../index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const server = createServer((req,res) => {
  if (req.url === '/favorable/') return res.writeHead(200,{'Content-Type':'text/html'}).end(html);
  if (req.url === '/peer') return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>QA peer</title>');
  res.writeHead(204).end();
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}/favorable/`;
  const browser = await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,args:['--no-sandbox']});
  try {
    for (const theme of ['light','dark']) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const errors = [];
        await page.setViewport({width:390,height:844});
        page.on('pageerror',e=>errors.push(e.message));
        await page.evaluateOnNewDocument(theme=>{
          localStorage.setItem('wavelength_theme',theme);
          navigator.serviceWorker.register = async () => {};
          const ActualDate = Date;
          window.quickClock = new ActualDate(2026,11,27,11,50).getTime();
          window.Date = class extends ActualDate {
            constructor(...args) {super(...(args.length ? args : [quickClock]));}
            static now() {return quickClock;}
          };
          window.widgetWrites = [];
          window.WavelengthNative = {isNative:true,widgets:{publish:async item=>{widgetWrites.push(item);}}};
        },theme);
        const res = await page.goto(url);
        assert.equal(sha(await res.buffer()),sha(html));
        if (process.env.WAVELENGTH_SOURCE_SHA256) assert.equal(sha(html),process.env.WAVELENGTH_SOURCE_SHA256);
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        const seed = (mode='pair') => page.evaluate(mode => {
          const now=new Date(), key=dateKey(now), existing=new Map(ALL_HABITS.map(h=>[h.id,h]));
          if (!window.quickOriginal) window.quickOriginal = existing;
          const get = id => ({...window.quickOriginal.get(id),days:[0,1,2,3,4,5,6],context:{transparent:true,recommend:true,setting:'either',start:0,end:1440}});
          const source = get('breakfast');
          source.context = {...source.context,end:720,urgencyStart:690,duration:5,authoredDuration:true};
          const linked = get('floss');
          linked.context = {...linked.context,idealStart:1080,afterCompletion:['affirm','breakfast']};
          const doneIds = ['affirm','goals','meditate','winddown'];
          const measured = {...get('hydrate'),measurement:'amount',target:40,step:8,unit:'oz'};
          ALL_HABITS = HABITS = mode === 'amount' ? [measured] : mode === 'single' ? [source] : [source,linked,...doneIds.map(get)];
          state = {created:key,done:{[key]:mode === 'pair' ? Object.fromEntries(doneIds.map(id=>[id,true])) : {}},progress:{},streak:0,longestStreak:0};
          insightHistory = {version:2,days:{}};
          if (mode !== 'amount') {
            const shown = new Date(now.getTime()-60000);
            const recommendation = {habitId:'breakfast',reason:'heat-hydrate',action:'View habit'};
            recordInsightSuggestion(insightHistory,recommendation,{feel:91,weatherObservedAt:shown.getTime()},shown,
              getInsightExposureSnapshot(recommendation,HABITS));
          }
          clearRecentCompletionCue();
          if (mode !== 'amount') setRecentCompletionCue('affirm',new Date(now.getTime()-120000));
          currentCat='all';
          rhythmWeatherReadyGeneration = rhythmWeatherGeneration;
          saveState();
          saveInsightHistory(now);
          renderHabits(now);
          window.widgetWrites.length=0;
        },mode);
        const view = () => page.evaluate(() => {
          const key = '2026-12-27';
          const doc = JSON.parse(localStorage.getItem(STORAGE_KEY));
          const history = JSON.parse(localStorage.getItem(INSIGHT_STORAGE_KEY));
          const undo = document.getElementById('nextUpUndo');
          return {id:document.getElementById('nextWaveAction').dataset.habitId,
            done:!!doc.done[key]?.breakfast,doneCount:Object.values(doc.done[key]||{}).filter(Boolean).length,
            stamp:history.days[key]?.completions?.breakfast ?? null,
            followed:history.days[key]?.recommendations?.filter(r=>r.habitId==='breakfast'&&Object.hasOwn(r,'completedAt')).length ?? 0,
            streak:doc.streak,cue:recentCompletionCue?.habitId ?? null,
            shown:!undo?.hidden,focus:document.activeElement.id,journal:localStorage.getItem(IMPORT_JOURNAL_KEY),
            widget:widgetWrites.at(-1)?.progress ?? null,pubs:widgetWrites.length};
        });
        await seed();
        const mark = '#nextWaveComplete';
        const undo = '#nextUpUndo';
        assert.equal(await page.evaluate(s=>document.querySelector(s)?.textContent.trim(),mark),'Mark done','show one-tap completion for the suggested check-once habit');
        assert.equal((await view()).id,'breakfast');
        const before = await view();
        assert.equal(before.streak,0);
        assert.equal(before.cue,'affirm');
        await page.focus(mark);
        await page.keyboard.press('Enter');
        const after = await view();
        assert.equal(after.done,true);
        assert.equal(after.doneCount,5);
        assert.equal(after.streak,1);
        assert.ok(Number.isFinite(after.stamp));
        assert.equal(after.followed,1);
        assert.equal(after.cue,'breakfast');
        assert.equal(after.id,'floss');
        assert.equal(after.shown,true);
        assert.equal(after.focus,'nextUpUndo');
        assert.equal(after.journal,null);
        assert.equal(after.pubs,1);
        assert.equal(after.widget?.completed,5);
        await page.evaluate(()=>document.getElementById('nextWaveComplete').dispatchEvent(new MouseEvent('click',{bubbles:true,detail:2})));
        assert.deepEqual(await view(),after,'a double-click cannot check the next recommendation');
        if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-next-up-undo.png`)});
        await page.keyboard.press('Space');
        const reverted = await view();
        assert.equal(reverted.done,false);
        assert.equal(reverted.doneCount,4);
        assert.equal(reverted.streak,0);
        assert.equal(reverted.stamp,null);
        assert.equal(reverted.followed,0);
        assert.equal(reverted.cue,'affirm','restore the prior live completion cue, not the undone cue');
        assert.equal(reverted.id,'breakfast');
        assert.equal(reverted.shown,false);
        assert.equal(reverted.focus,'nextWaveComplete');
        assert.equal(reverted.pubs,2);
        assert.equal(reverted.widget?.completed,4);
        await page.evaluate(()=>document.getElementById('nextUpUndo').click());
        assert.deepEqual(await view(),reverted,'Undo cannot apply twice');

        await page.evaluate(()=>{
          const set=Storage.prototype.setItem;
          window.injectQuickFailure = true;
          Storage.prototype.setItem = function(key,value) {
            if (window.injectQuickFailure && key === INSIGHT_STORAGE_KEY) {
              window.injectQuickFailure=false;
              throw new DOMException('Synthetic write failure','QuotaExceededError');
            }
            return set.call(this,key,value);
          };
        });
        await page.locator(mark).click();
        assert.deepEqual(await view(),reverted,'failed transaction rolls back both stored data and published state');
        await page.locator(mark).click();
        assert.equal((await view()).done,true);
        await page.evaluate(()=>{
          const set=Storage.prototype.setItem;
          window.injectUndoFailure = true;
          Storage.prototype.setItem = function(key,value) {
            if (window.injectUndoFailure && key === INSIGHT_STORAGE_KEY) {
              window.injectUndoFailure=false;
              throw new DOMException('Synthetic write failure','QuotaExceededError');
            }
            return set.call(this,key,value);
          };
        });
        await page.locator(undo).click();
        assert.equal((await view()).done,true,'failed Undo doesn’t uncheck or publish');
        assert.equal((await view()).shown,true,'Undo can be retried after a rolled-back write');
        await page.locator(undo).click();
        assert.equal((await view()).done,false);

        await seed();
        await page.locator(mark).click();
        await page.locator(mark).click();
        const linkedDone = () => page.evaluate(() => !!state.done[dateKey(new Date())].floss);
        assert.equal(await linkedDone(),true,'a deliberate second completion can check the next habit');
        await page.locator(undo).click();
        assert.equal(await linkedDone(),false);
        assert.equal((await view()).done,true,'Undo only reverses the latest completion');
        await seed();

        // The button is still painted for breakfast, but the clock has moved past its deadline.
        await page.evaluate(()=>{quickClock += 11*60000;});
        await page.locator(mark).click();
        assert.equal((await view()).done,false,'an expired recommendation cannot be checked from a stale card');
        await page.evaluate(()=>{quickClock -= 11*60000;});
        await seed();
        await page.focus(mark);
        await page.keyboard.down('Space');
        await page.evaluate(()=>{quickClock += 11*60000; renderNextWave(new Date());});
        assert.equal((await view()).id,'floss','the same focused button now advertises the next habit');
        const whileHeld = await view();
        await page.keyboard.up('Space');
        assert.deepEqual(await view(),whileHeld,'a Space press started on breakfast cannot complete the replacement habit');
        assert.equal(await linkedDone(),false);
        await page.keyboard.press('Space');
        assert.equal(await linkedDone(),true,'a new Space press on the replacement habit still works');
        await page.evaluate(()=>{quickClock -= 11*60000;});
        await seed('amount');
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,mark),true);
        assert.equal(await page.evaluate(()=>document.getElementById('nextWaveAction').hidden),false,'measured habits retain View habit only');
        await seed('single');
        await page.locator(mark).click();
        assert.equal((await view()).shown,true,'Undo remains offered when no recommendation is left');
        assert.match(await page.evaluate(()=>document.querySelector('#nextWaveTitle').textContent),/complete/);
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,mark),true);
        await page.setViewport({width:320,height:680});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
        await page.locator(undo).click();
        assert.equal((await view()).done,false);
        await page.setViewport({width:390,height:844});
        await seed();
        await page.locator(mark).click();
        assert.equal((await view()).done,true);
        await page.evaluate(()=>{quickClock += 24*60*60000;});
        await page.locator(undo).click();
        assert.equal((await view()).done,true,'Undo cannot affect yesterday after midnight');
        assert.equal((await view()).shown,false);
        await page.evaluate(()=>{quickClock -= 24*60*60000; reconcileLocalClock();});
        await seed();
        await page.locator(mark).click();
        assert.equal((await view()).shown,true,'Undo is visible before the peer changes storage');
        const peer = await context.newPage();
        await peer.goto(new URL('/peer',url).href);
        const trackerKey = await page.evaluate(()=>STORAGE_KEY);
        const insightKey = await page.evaluate(()=>INSIGHT_STORAGE_KEY);
        const peerState = await peer.evaluate(({key,insightKey})=>{
          const updated = JSON.parse(localStorage.getItem(key));
          updated.done['2026-12-27'].floss = true;
          const serialized = JSON.stringify(updated);
          localStorage.setItem(key,serialized);
          const history = JSON.parse(localStorage.getItem(insightKey));
          history.days['2026-12-27'].completions.floss = new Date(2026,11,27,11,50,1).getTime();
          localStorage.setItem(insightKey, JSON.stringify(history));
          return serialized;
        },{key:trackerKey,insightKey});
        // Keep the real cross-tab event and visible-state assertion, but don't
        // wait for animation frames in a backgrounded Chromium tab.
        await page.bringToFront();
        await page.waitForFunction(() => nextUpStorageConflict && document.getElementById('nextUpUndo').hidden,
          {polling:100});
        await page.evaluate(()=>document.getElementById('nextUpUndo').click());
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),trackerKey),peerState,'a second-tab write invalidates the old Undo without overwriting that tab');
        const peerHistory = await peer.evaluate(key=>localStorage.getItem(key),insightKey);
        await peer.close();
        await page.locator('.habit-toggle[data-habit-id="breakfast"]').click();
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),trackerKey),peerState,'habit-list checkoff must not overwrite the peer tracker record');
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),insightKey),peerHistory,'habit-list checkoff must not overwrite peer Insights evidence');
        assert.equal(await page.evaluate(()=>localStorage.getItem(IMPORT_JOURNAL_KEY)),null);
        // Simulate an Insights-only peer write whose storage event has not yet arrived.
        const beforeEvidenceOnly = await page.evaluate(() => {
          nextUpStorageConflict = false;
          const tracker = JSON.stringify(state);
          localStorage.setItem(STORAGE_KEY, tracker);
          const history = JSON.parse(JSON.stringify(insightHistory));
          history.days['2026-12-27'].completions.breakfast += 1;
          const evidence = JSON.stringify(history);
          localStorage.setItem(INSIGHT_STORAGE_KEY, evidence);
          return {tracker, evidence};
        });
        await page.locator('.habit-toggle[data-habit-id="breakfast"]').click();
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),trackerKey),beforeEvidenceOnly.tracker);
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),insightKey),beforeEvidenceOnly.evidence,'an Insights-only conflict must be checked at the write boundary without a storage event');
        assert.deepEqual(errors,[]);
        console.log(`${theme}: Mark done, Undo, evidence, streak, cue, widget, rollback, and stale guards passed`);
      } finally {await context.close();}
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
