'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');
const puppeteer = require(process.env.FAVORABLE_PUPPETEER || 'puppeteer-core');
const root = path.resolve(process.env.FAVORABLE_HTML_ROOT || path.join(__dirname, '../..'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceHash = hash(fs.readFileSync(path.join(root, 'index.html')));
const theme = process.env.WAVELENGTH_THEME || 'light';
const out = process.env.WAVELENGTH_SHOT_DIR;
const projectPath = process.env.FAVORABLE_PROJECT_PATH || '/';
assert.ok(['/', '/favorable/'].includes(projectPath));
const evidence = { sourceHash, theme, cases:[] };
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (!pathname.startsWith(projectPath)) return res.writeHead(404).end();
  const file = path.join(root, pathname.slice(projectPath.length) || 'index.html');
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.webmanifest':'application/manifest+json', '.png':'image/png', '.ico':'image/x-icon' };
  res.writeHead(200, { 'Content-Type':types[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store' });
  res.end(fs.readFileSync(file));
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath:process.env.FAVORABLE_CHROME || process.env.WAVELENGTH_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true, pipe:true, timeout:60000, args:process.platform === 'linux' ? ['--no-sandbox'] : [] });
    async function check(name, options, body) {
      if (process.env.FAVORABLE_CASE_FILTER && !name.includes(process.env.FAVORABLE_CASE_FILTER)) return;
      const context = await browser.createBrowserContext();
      const errors = [], sources = [];
      try {
        const page = await context.newPage();
        await page.setBypassServiceWorker(true);
        await page.setViewport({ width:options.width || 390, height:options.height || 844, isMobile:true, hasTouch:true });
        await page.emulateMediaFeatures([{ name:'prefers-color-scheme', value:theme }]);
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(origin + '/') ? request.continue() : request.abort());
        page.on('pageerror', error => errors.push(String(error)));
        await page.evaluateOnNewDocument(({ seed, native, unavailable, readFails, pending, permission, allowNative, nativeEvidence, evidenceMutation, coldWidgetHabit }) => {
          const write = Storage.prototype.setItem;
          const remove = Storage.prototype.removeItem;
          const audit = window.onboardingAudit = { browserLocation:0, nativeLocation:[], reminders:[], widget:[], frames:[], writes:[], pending:pending || [] };
          if (!unavailable && !sessionStorage.getItem('qa-seeded')) {
            Object.entries(seed || {}).forEach(([key, value]) => write.call(localStorage, key, value));
            write.call(sessionStorage, 'qa-seeded', '1');
          }
          if (unavailable) Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('QA storage unavailable', 'SecurityError'); } });
          if (readFails) Object.defineProperty(Storage.prototype, 'length', { get() { throw new DOMException('QA enumeration unavailable', 'SecurityError'); } });
          Storage.prototype.setItem = function(key, value) { if (this !== sessionStorage) audit.writes.push(['set',key,value]); return write.call(this,key,value); };
          Storage.prototype.removeItem = function(key) { if (this !== sessionStorage) audit.writes.push(['remove',key]); return remove.call(this,key); };
          Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { value:(_ok, fail) => { audit.browserLocation++; fail({ code:1, PERMISSION_DENIED:1 }); } });
          Object.defineProperty(navigator.permissions, 'query', { value:async () => ({ state:permission || 'prompt' }) });
          if (native) {
            window.qaWidgetHabitLink = coldWidgetHabit ? {habitId:coldWidgetHabit, dayKey:new Intl.DateTimeFormat('en-CA').format(new Date()), expiresAt:Math.trunc(Date.now()/1000)+10} : null;
            let bridge;
            Object.defineProperty(window, 'WavelengthNative', { configurable:true, get() { return bridge; }, set(_) {} });
            bridge = {
              isNative:true,
              startupEvidence:{
                check:async () => {
                  (audit.startup ||= []).push('check');
                  if (evidenceMutation) write.call(localStorage, 'unexpected_restore', 'retained');
                  return nativeEvidence === 'throw' ? Promise.reject(new Error('unavailable')) :
                    nativeEvidence === 'pending' ? new Promise(() => {}) :
                    { status:nativeEvidence ?? (allowNative ? 'absent' : 'unknown') };
                },
                recordTracker:async () => { (audit.startup ||= []).push('record'); },
              },
              geolocation:{
                checkPermissions:async () => { audit.nativeLocation.push('check'); return { location:permission || 'prompt' }; },
                requestPermissions:async () => { audit.nativeLocation.push('request'); return { location:'denied' }; },
                getCurrentPosition:async () => { audit.nativeLocation.push('position'); return {}; },
              },
              notifications:{
                addActionListener:async () => { audit.reminders.push('listener'); },
                requestPermissions:async () => { audit.reminders.push('request'); return { display:'denied' }; },
                checkPermissions:async () => { audit.reminders.push('check'); return { display:'granted' }; },
                getPending:async () => ({ notifications:audit.pending }),
                cancel:async () => { audit.reminders.push('cancel'); audit.pending = []; },
                schedule:async () => { audit.reminders.push('schedule'); },
              },
              widgets:{ publish:async payload => { audit.widget.push(payload); }, takeHabitLink:async () => {
                const link = window.qaWidgetHabitLink;
                window.qaWidgetHabitLink = null;
                return {link};
              } },
            };
          }
          const observe = () => {
            const visible = selector => Boolean(document.querySelector(selector)?.getClientRects().length);
            if (audit.frames.length < 30) audit.frames.push({ tracker:visible('#homeView'), dock:visible('.app-dock') });
          };
          new MutationObserver(observe).observe(document, { subtree:true, childList:true, attributes:true, attributeFilter:['hidden','data-favorable-boot'] });
          requestAnimationFrame(observe);
        }, options);
        async function navigate(reload = false) {
          const response = reload ? await page.reload({ waitUntil:'networkidle0' }) : await page.goto(origin + projectPath, { waitUntil:'networkidle0' });
          assert.equal(response.status(), 200);
          sources.push(hash(await response.buffer()));
          assert.equal(sources.at(-1), sourceHash);
        }
        async function snapshot() {
          return page.evaluate(() => ({
            text:document.body.innerText,
            theme:document.documentElement.dataset.theme,
            tracker:!!document.querySelector('#homeView').getClientRects().length,
            habitIds:[...document.querySelectorAll('#habitList .habit[data-id]')].map(node => node.dataset.id),
            keys:(() => { try { return { ...localStorage }; } catch { return null; } })(),
            heading:document.activeElement?.textContent,
            audit:window.onboardingAudit,
            width:document.documentElement.scrollWidth,
          }));
        }
        await navigate();
        await body({ page,navigate,snapshot });
        assert.deepEqual(errors.filter(error => !options.expectedError?.test(error)), []);
        evidence.cases.push({ name,pass:true,sources,errors });
      } catch (error) {
        evidence.cases.push({ name,pass:false,sources,errors,error:error.stack });
      } finally { await context.close(); }
    }

    for (const width of [320,390]) await check(`fresh ${width}px and interruption`, { width }, async ({ page,navigate,snapshot }) => {
      for (const reload of [false,true]) {
        if (reload) await navigate(true);
        const s = await snapshot();
        assert.equal(s.theme, theme);
        assert.match(s.text, /What would you like help with\?/);
        assert.match(s.text, /Pick one or more areas\. Next Up suggests one habit at a time based on your schedule and progress\./);
        assert.match(s.text, /Start with no habits/);
        assert.match(s.heading, /What would you like help with\?/);
        assert.equal(s.width, width);
        assert.deepEqual(s.keys, {});
        assert.deepEqual(s.habitIds, []);
        assert.deepEqual(s.audit.writes, []);
        assert.equal(s.audit.browserLocation, 0);
        assert.ok(s.audit.frames.length > 0);
        assert.ok(s.audit.frames.every(frame => !frame.tracker && !frame.dock), 'tracker or dock appeared before the first-run decision');
        await page.evaluate(() => {
          window.dispatchEvent(new Event('pageshow'));
          window.dispatchEvent(new Event('online'));
          document.dispatchEvent(new Event('visibilitychange'));
          window.dispatchEvent(new Event('wavelengthNativeTimeChange'));
        });
        assert.deepEqual((await snapshot()).audit.writes, []);
        assert.equal((await snapshot()).audit.browserLocation, 0);
      }
      const otherTheme = theme === 'light' ? 'dark' : 'light';
      await page.emulateMediaFeatures([{ name:'prefers-color-scheme', value:otherTheme }]);
      await page.waitForFunction(value => document.documentElement.dataset.theme === value, { timeout:3000 }, otherTheme);
      assert.deepEqual((await snapshot()).keys, {});
      await page.emulateMediaFeatures([{ name:'prefers-color-scheme', value:theme }]);
      await page.waitForFunction(value => document.documentElement.dataset.theme === value, { timeout:3000 }, theme);
      if (out) await page.screenshot({ path:path.join(out, `${theme}-${width}-welcome.png`) });
    });
    await check('polish: Welcome and Review pin the actions without document overflow', {width:375,height:667}, async ({page}) => {
      const assertShell = async () => {
        const sizes = await page.evaluate(() => {
          const doc = document.scrollingElement, list = document.getElementById('onboardingBody'), footer = document.getElementById('onboardingActions');
          list.scrollTop = list.scrollHeight;
          const footerY = footer.getBoundingClientRect().top;
          doc.scrollTop = doc.scrollHeight;
          return {overflow:doc.scrollHeight-doc.clientHeight, outer:doc.scrollTop, moved:footer.getBoundingClientRect().top !== footerY};
        });
        assert.deepEqual(sizes,{overflow:0,outer:0,moved:false});
      };
      await assertShell();
      await page.click('[data-onboarding-area="meal"]');
      await page.click('#onboardingContinue');
      await assertShell();
    });
    await check('polish: blank dinner time has a visible cue and stays within its card', {width:320,height:568}, async ({page}) => {
      await page.click('[data-onboarding-area="meal"]');
      await page.click('#onboardingContinue');
      const control = await page.$eval('[data-onboarding-value="dinner"]', input => {
        const field = input.getBoundingClientRect(), card = input.closest('.first-run-review-card').getBoundingClientRect();
        return {value:input.value, type:input.type, cue:input.parentElement.innerText.includes('Choose a time'), contained:field.left > card.left && field.right < card.right};
      });
      assert.deepEqual(control,{value:'',type:'time',cue:true,contained:true});
    });
    await check('polish: archive empty copy and scoped library labels', {}, async ({page}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#homeAddHabit',{visible:true});
      await page.evaluate(() => openArchivedHabitsPage('all','home'));
      const copy = await page.$eval('#archivedHabitsView',n=>n.innerText);
      assert.match(copy,/No archived habits yet/);
      assert.doesNotMatch(copy,/Add a habit to start tracking/);
      await page.click('#archivedHabitsBack');
      await page.click('[data-cat="evening"].cat-tab');
      await page.click('#homeAddHabit');
      assert.equal(await page.$eval('#browseHabitsHeading',n=>n.textContent),'Browse habits to add');
      assert.equal(await page.$eval('#libraryFilter',n=>n.textContent),'Evening habits');
      assert.equal(await page.$eval('#librarySelection',n=>n.hidden),true);
      await page.click('#seeAllLibraryHabits');
      assert.equal(await page.$eval('#libraryFilter',n=>n.textContent),'All habits');
      assert.equal(await page.$eval('#librarySelection',n=>n.hidden),true);
      await page.click('[data-library-habit="brush-teeth"]');
      assert.equal(await page.$eval('#confirmLibraryHabit',n=>n.textContent),'Add habit');
      assert.equal(await page.evaluate(()=>addHabitRoute.destination),'evening');
      assert.equal(await page.$eval('#libraryDestinationField',n=>n.hidden),true);
      await page.click('#confirmLibraryHabit');
      await page.waitForFunction(() => document.getElementById('addHabitView').hidden && HABITS.some(h=>h.id==='brush-teeth' && h.cat==='evening'));
    });
    await check('polish: trend uses theme green and a separately styled average', {seed:{wavelength_theme:theme}}, async ({page}) => {
      const styles = await page.evaluate(() => {
        const ns='http://www.w3.org/2000/svg'; const svg=document.createElementNS(ns,'svg'); document.body.append(svg);
        const make = klass => {const p=document.createElementNS(ns,'path');p.setAttribute('class',klass);svg.append(p);return getComputedStyle(p);};
        const accent=document.createElement('span');accent.style.color='var(--accent)';document.body.append(accent);
        return {trend:make('trend-line').stroke, today:make('trend-point today').fill, average:make('trend-average-line').stroke, dash:make('trend-average-line').strokeDasharray, accent:getComputedStyle(accent).color,
          streak:getComputedStyle(document.getElementById('streakCount')).color, ringText:getComputedStyle(document.getElementById('ringPct')).color};
      });
      assert.equal(styles.trend,styles.accent);
      assert.equal(styles.today,styles.accent);
      assert.notEqual(styles.average,styles.accent);
      assert.notEqual(styles.dash,'none');
      assert.equal(styles.streak,styles.ringText,'streak heading follows the green progress ring');
    });
    await check('polish: replay is read-only until confirmation and preserves the seeded profile', {}, async ({page,navigate,snapshot}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#navSettings',{visible:true});
      await page.evaluate(async () => {
        const id='habit_cafecafe-1234-4234-8234-cafecafecafe';
        const today=dateKey(new Date());
        const payload=createBackupPayload();
        const catalog=payload.habitCatalog;
        const floss = catalog.status.find(e=>e.habitId==='floss');
        floss.initialActive=true; floss.changes=[{date:today,active:false}];
        const categoryId='cat_cafecafe';
        payload.categoryState=addCategoryDefinition(categoryState,categoryId,'My Pilates','star',ALL_HABITS);
        catalog.customDefinitions.push({id,cat:categoryId,icon:'⭐',text:'Owned habit',note:'Keep this',activeFrom:today,days:[0,1,2,3,4,5,6],measurement:'amount',target:20,step:5,unit:'pages'});
        payload.order.push(id);
        payload.state.progress={[today]:{[id]:5}};
        payload.customHabits={sleep:{params:{targetTime:'23:30'}}};
        payload.firstName='Quinn';
        await importBackupFile({text:async()=>JSON.stringify(payload)});
        if (!HABITS.some(h=>h.id===id) || getCategoryDisplayName(categoryId)!=='My Pilates') throw Error('Fixture import failed');
        localStorage.setItem('wavelength_native_notifications','{"enabled":true,"time":"09:00"}');
      });
      await navigate(true);
      await page.click('#navSettings');
      const before=(await snapshot()).keys;
      assert.ok(await page.$('#reviewStarterHabits'),'Settings must expose Review starter habits');
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      await page.click('[data-replay-area="rest"]');
      assert.equal(await page.$('[data-replay-habit="floss"]'),null);
      assert.match(await page.$eval('#starterReplayDialog',n=>n.innerText),/11:30\s*PM/i);
      await page.click('[data-replay-habit="brush-teeth"]');
      assert.deepEqual((await snapshot()).keys,before);
      await page.click('#starterReplayCancel');
      assert.deepEqual((await snapshot()).keys,before);
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      await page.click('[data-replay-habit="brush-teeth"]');
      await page.click('#starterReplayConfirm');
      await page.waitForFunction(() => !document.getElementById('starterReplayDialog').open);
      const after=(await snapshot()).keys;
      const catalogKey='wavelength_habit_catalog_v1';
      assert.deepEqual(Object.fromEntries(Object.entries(after).filter(([k])=>k!==catalogKey)),Object.fromEntries(Object.entries(before).filter(([k])=>k!==catalogKey)));
      const old=JSON.parse(before[catalogKey]), next=JSON.parse(after[catalogKey]);
      next.status.find(e=>e.habitId==='brush-teeth').changes=[];
      assert.deepEqual(next,old);
      await navigate(true);
      assert.deepEqual((await page.evaluate(()=>HABITS.map(h=>h.id))).sort(),['brush-teeth','habit_cafecafe-1234-4234-8234-cafecafecafe']);
      await page.click('#navSettings');
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      assert.equal(await page.$$eval('[data-replay-habit]',nodes=>nodes.length),0);
    });
    await check('replay copy: names an area whose starter habits are already added', {}, async ({page,snapshot}) => {
      await page.click('[data-onboarding-area="hygiene"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingFinish');
      await page.waitForSelector('#navSettings',{visible:true});
      await page.click('#navSettings');
      const before=(await snapshot()).keys;
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      assert.equal(await page.$eval('#starterReplayHabits',n=>n.innerText), 'You’ve already added all the starter habits for Hygiene.');
      assert.equal(await page.$eval('#starterReplayConfirm',n=>n.disabled),true);
      assert.deepEqual((await snapshot()).keys,before);
    });
    await check('replay copy: points to Archived habits when a starter has been archived', {seed:{wavelength_theme:theme}}, async ({page}) => {
      await page.evaluate(() => {
        for (const id of ['floss','brush-teeth']) habitCatalogState=setHabitActiveOnDate(habitCatalogState,id,true,dateKey(new Date()),ALL_HABITS);
        habitCatalogState=setHabitActiveOnDate(habitCatalogState,'floss',false,dateKey(new Date()),ALL_HABITS);
        localStorage.setItem(HABIT_CATALOG_KEY,JSON.stringify(habitCatalogState));
        reloadHabits();
      });
      await page.click('#navSettings');
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      assert.equal(await page.$eval('#starterReplayHabits',n=>n.innerText), 'You’ve already added all the starter habits for Hygiene. You can restore archived habits from Archived habits.');
      assert.equal(await page.$$eval('[data-replay-habit]',n=>n.length),0);
    });
    await check('replay copy: does not say already added when the category is archived', {}, async ({page}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#navSettings',{visible:true});
      await page.evaluate(() => {
        categoryState.definitions.find(c=>c.id==='hygiene').archived=true;
        localStorage.setItem(CATEGORY_STATE_KEY,JSON.stringify(categoryState));
      });
      await page.click('#navSettings');
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      assert.equal(await page.$eval('#starterReplayHabits',n=>n.innerText), 'The remaining starter habits for Hygiene are in archived routines. You can browse other habits from Home.');
      assert.equal(await page.$eval('#starterReplayConfirm',n=>n.disabled),true);
    });
    async function inSecondTab(page,callback) {
      const other=await page.browserContext().newPage();
      try {
        await other.setBypassServiceWorker(true);
        await other.setRequestInterception(true);
        other.on('request',r=>r.url().startsWith(origin+'/')?r.continue():r.abort());
        const response=await other.goto(origin + projectPath,{waitUntil:'domcontentloaded'});
        assert.equal(hash(await response.buffer()),sourceHash);
        await other.waitForFunction(()=>document.documentElement.dataset.favorableBoot==='tracker');
        await other.evaluate(callback);
      } finally { await other.close(); }
    }
    await check('release safety: stale replay cannot activate a starter in an archived category', {}, async ({page,snapshot}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#navSettings',{visible:true});
      await inSecondTab(page,()=>{
        const next=setCategoryArchived(categoryState,'hygiene',true,ALL_HABITS,HABITS);
        saveCategoryState(next,ALL_HABITS,localStorage,HABITS);
      });
      await page.click('#navSettings');
      const before=(await snapshot()).keys;
      await page.click('#reviewStarterHabits');
      if (await page.$eval('#starterReplayDialog',d=>d.open)) {
        await page.click('[data-replay-area="hygiene"]');
        const brush=await page.$('[data-replay-habit="brush-teeth"]');
        if (brush) { await brush.click(); await page.click('#starterReplayConfirm'); }
      }
      assert.deepEqual((await snapshot()).keys,before);
      assert.equal(await page.evaluate(()=>HABITS.some(h=>h.id==='brush-teeth')),false);
    });
    await check('release safety: stale library add cannot overwrite a newer category', {}, async ({page,snapshot}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#homeAddHabit',{visible:true});
      await page.click('[data-cat="evening"].cat-tab');
      await page.click('#homeAddHabit');
      await page.click('#seeAllLibraryHabits');
      await page.click('[data-library-habit="brush-teeth"]');
      await inSecondTab(page,()=>{
        const next=addCategoryDefinition(categoryState,'cat_cafecafe','Saved in another tab','star',ALL_HABITS,'',HABITS);
        saveCategoryState(next,ALL_HABITS,localStorage,HABITS);
      });
      const before=(await snapshot()).keys;
      await page.click('#confirmLibraryHabit');
      assert.deepEqual((await snapshot()).keys,before);
      assert.equal(await page.evaluate(()=>HABITS.some(h=>h.id==='brush-teeth')),false);
    });
    await check('release safety: upgraded profiles can explicitly request local conditions', {seed:{wavelength_theme:theme}}, async ({page,snapshot}) => {
      assert.equal((await snapshot()).audit.browserLocation,0);
      await page.click('#navSettings');
      assert.equal(await page.$eval('#starterWeatherSettings',e=>e.hidden),false);
    if (!await page.$eval('#starterWeatherSettings', n=>n.open)) await page.click('#starterWeatherSettings > summary');
      await page.click('#starterWeatherToggle');
      await page.waitForFunction(()=>document.getElementById('starterWeatherStatus').textContent.includes('Location is unavailable'));
      const s=await snapshot();
      assert.equal(s.audit.browserLocation,1);
      assert.equal(s.keys.favorable_local_conditions_v1,undefined);
    });
    await check('polish: replay refuses to commit when schedule changes during review', {}, async ({page,snapshot}) => {
      await page.click('#onboardingSkip');
      await page.waitForSelector('#navSettings',{visible:true});
      await page.click('#navSettings');
      await page.click('#reviewStarterHabits');
      await page.click('[data-replay-area="hygiene"]');
      await page.click('[data-replay-habit="brush-teeth"]');
      await page.evaluate(() => localStorage.setItem(CUSTOM_HABITS_KEY,JSON.stringify({sleep:{params:{targetTime:'23:15'}}})));
      const before=(await snapshot()).keys;
      await page.click('#starterReplayConfirm');
      assert.match(await page.$eval('#starterReplayError',n=>n.innerText),/Saved habits or settings changed/);
      assert.deepEqual((await snapshot()).keys,before);
    });
    await check('Hygiene draft survives Back and reload; Finish commits only checked choices', {}, async ({ page,navigate,snapshot }) => {
      const active = () => page.evaluate(() => HABITS.map(h => h.id));
      await page.click('[data-onboarding-area="hygiene"]');
      await page.click('#onboardingContinue');
      const checked = () => page.$$eval('[data-onboarding-habit]:checked', nodes => nodes.map(n => n.dataset.onboardingHabit));
      assert.deepEqual(await checked(), ['floss', 'brush-teeth']);
      await page.click('[data-onboarding-habit="floss"]');
      await page.click('#onboardingEditAreas');
      await page.click('#onboardingContinue');
      assert.deepEqual(await checked(), ['brush-teeth']);
      await navigate(true);
      assert.deepEqual(await checked(), ['brush-teeth']);
      assert.equal((await snapshot()).tracker, false);
      await page.click('#onboardingFinish');
      await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
      assert.deepEqual(await active(), ['brush-teeth']);
      await navigate(true);
      assert.deepEqual(await active(), ['brush-teeth']);
    });
    await check('Skip opens empty Home, with a single Add a habit and no restored defaults', {}, async ({ page,navigate,snapshot }) => {
      await page.click('#onboardingSkip');
      await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
      assert.deepEqual(await page.evaluate(() => HABITS.map(h => h.id)), []);
      assert.ok(await page.$eval('#categoryTabRail', el => el.innerText.includes('Hygiene')));
      const visibleHome = await page.$eval('#homeView', el => el.innerText);
      assert.equal((visibleHome.match(/Add a habit/g) || []).length, 1);
      assert.equal((await snapshot()).audit.browserLocation, 0);
      await navigate(true);
      assert.deepEqual(await page.evaluate(() => HABITS.map(h => h.id)), []);
    });
    await check('Upgrade hides Brush teeth from active and archived habits but allows intentional addition', {seed:{wavelength_theme:theme}}, async ({page}) => {
      assert.ok(!(await page.evaluate(() => HABITS.map(h => h.id))).includes('brush-teeth'));
      await page.evaluate(() => openArchivedHabitsPage('all', 'home'));
      assert.doesNotMatch(await page.$eval('#archivedHabitsView', el => el.innerText), /Brush teeth/);
      await page.click('#archivedHabitsBack');
      await page.click('#homeAddHabit');
      assert.match(await page.$eval('#addHabitView', el => el.innerText), /Create a habit[\s\S]*Browse habits to add[\s\S]*Brush teeth/);
      await page.click('[data-library-habit="brush-teeth"]');
      assert.equal(await page.$eval('#libraryDestinationField',n=>n.hidden),false);
      assert.equal(await page.$eval('#libraryHabitDestination',n=>n.value),'hygiene');
      assert.ok(!(await page.evaluate(() => HABITS.map(h => h.id))).includes('brush-teeth'));
      await page.click('#confirmLibraryHabit');
      await page.waitForFunction(() => HABITS.some(h => h.id === 'brush-teeth') && !document.getElementById('homeView').hidden);
      assert.equal(await page.$eval('#homeView', el => el.hidden), false);
    });
    await check('all 64 area combinations render the full independent review with no duplicate Dinner', {}, async ({ page }) => {
      const result = await page.evaluate(() => {
        const expected = { day:['daylight','hydrate'], move:['beach','sunscreen'], meal:['lunch','dinner'], pause:['meditate','journal'], rest:['winddown','dinner'], hygiene:['floss','brush-teeth'] };
        return Array.from({length:64}, (_, mask) => {
          starterDraft = {version:1,screen:'areas',areas:[],choices:{},values:{},water:false};
          renderStarterSetup();
          const ids = Object.keys(expected).filter((_, i) => mask & (1 << i));
          for (const id of ids) document.querySelector(`[data-onboarding-area="${id}"]`).click();
          document.getElementById('onboardingContinue').click();
          const want = [...new Set(ids.flatMap(id => expected[id]))];
          const got = [...document.querySelectorAll('[data-onboarding-habit]')];
          return { mask, want, got:got.map(el => el.dataset.onboardingHabit), defaults:got.filter(el => el.checked).map(el => el.dataset.onboardingHabit) };
        });
      });
      assert.equal(result.length,64);
      for (const {mask,want,got,defaults} of result) {
        assert.deepEqual(got,want,`area mask ${mask}`);
        assert.deepEqual(defaults,want.filter(id => id !== 'sunscreen'),`area mask ${mask} defaults`);
      }
    });
    await check('last review checkbox is reachable and keyboard-adjacent to Finish at 320×568', {width:320,height:568}, async ({page}) => {
      for (const id of ['day','move','meal','pause','rest','hygiene']) await page.click(`[data-onboarding-area="${id}"]`);
      await page.click('#onboardingContinue');
      const sel = '[data-onboarding-habit="brush-teeth"]';
      await page.$eval(sel, input => input.scrollIntoView({block:'end'}));
      const geometry = await page.$eval(sel, el => {
        const rect = el.getBoundingClientRect(), x = rect.x + rect.width/2, y = rect.y + rect.height/2;
        return {x,y,hit:document.elementFromPoint(x,y) === el, above:y < document.getElementById('onboardingActions').getBoundingClientRect().top};
      });
      assert.ok(geometry.hit && geometry.above);
      await page.mouse.click(geometry.x,geometry.y);
      assert.equal(await page.$eval(sel, el => el.checked),false);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id),'onboardingFinish');
      await page.keyboard.down('Shift'); await page.keyboard.press('Tab'); await page.keyboard.up('Shift');
      assert.equal(await page.evaluate(() => document.activeElement.dataset.onboardingHabit),'brush-teeth');
      if (out) await page.screenshot({path:path.join(out,`${theme}-320-last-review-row.png`)});
    });
    await check('review feedback: touch selects an area once and onboarding surfaces opt out of double-tap zoom', {width:390}, async ({page,snapshot}) => {
      const policy=()=>page.evaluate(()=>['onboardingBody','onboardingActions'].map(id=>getComputedStyle(document.getElementById(id)).touchAction));
      assert.deepEqual(await policy(),['manipulation','manipulation']);
      await page.tap('[data-onboarding-area="hygiene"]');
      assert.equal(await page.$eval('[data-onboarding-area="hygiene"]',el=>el.getAttribute('aria-pressed')),'true');
      assert.equal(await page.$eval('#onboardingContinue',el=>el.disabled),false);
      assert.deepEqual(JSON.parse((await snapshot()).keys.favorable_onboarding_draft_v1).areas,['hygiene']);
      await page.tap('#onboardingContinue');
      assert.equal(await page.$eval('#firstRunTitle',el=>el.textContent),'Review your habits');
      assert.deepEqual(await policy(),['manipulation','manipulation']);
      assert.equal(await page.evaluate(()=>visualViewport.scale),1);
    });
    await check('review feedback: water fields explain the total, tap and check-off', {}, async ({page}) => {
      await page.click('[data-onboarding-area="day"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingWaterToggle');
      const [goal,step] = await Promise.all(['target','step'].map(key=>page.$eval(`[data-onboarding-value="${key}"]`,el=>el.labels[0].textContent.trim())));
      assert.equal(goal,'Daily goal');
      assert.equal(step,'Add per tap');
      const description=await page.$eval('[data-onboarding-value="step"]',el=>document.getElementById(el.getAttribute('aria-describedby').split(' ')[0])?.textContent.trim());
      assert.equal(description,'Each tap on the habit adds this amount toward your daily goal.');
      assert.match(await page.$eval('#onboardingScreen',n=>n.innerText),/Leave both amounts blank to use Check once\./);
    });
    await check('review feedback: keyboard-sized viewport keeps water inputs usable and restores actions', {width:320}, async ({page,snapshot}) => {
      await page.click('[data-onboarding-area="day"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingWaterToggle');
      await page.select('[data-onboarding-value="unit"]','mL');
      await page.focus('#onboardingWaterGoal');
      assert.equal(await page.evaluate(()=>getComputedStyle(document.getElementById('onboardingActions')).display),'grid');
      await page.keyboard.type('23');
      await page.evaluate(()=>{
        Object.defineProperty(visualViewport,'height',{value:390,configurable:true});
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForSelector('#onboardingFinish',{hidden:true});
      assert.equal(await page.evaluate(()=>document.getElementById('firstRunWelcome').offsetHeight),390);
      for(const [id,unitId] of [['onboardingWaterGoal','onboardingWaterGoalUnit'],['onboardingWaterStep','onboardingWaterStepUnit']]) {
        await page.focus(`#${id}`);
        await page.waitForFunction((id,unitId)=>{
          const b=document.getElementById('onboardingBody').getBoundingClientRect();
          const field=document.getElementById(id).getBoundingClientRect();
          const unit=document.getElementById(unitId), u=unit.getBoundingClientRect();
          return unit.textContent==='mL' && field.top>=b.top && field.bottom<=b.bottom && u.top>=b.top && u.bottom<=b.bottom && u.left>=field.right && u.right<=innerWidth;
        },{},id,unitId);
      }
      await page.evaluate(()=>{
        document.activeElement.blur();
        delete visualViewport.height;
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForSelector('#onboardingFinish',{visible:true});
      const draft=JSON.parse((await snapshot()).keys.favorable_onboarding_draft_v1);
      assert.equal(draft.values.target,'23');
      assert.equal(draft.values.unit,'mL');
      assert.equal(await page.evaluate(()=>document.getElementById('firstRunWelcome').hasAttribute('data-keyboard-open')),false);
    });
    await check('review feedback: short Brush teeth instruction fits the narrow starter and Home rows', {width:320}, async ({page}) => {
      await page.click('[data-onboarding-area="hygiene"]');
      await page.click('#onboardingContinue');
      const expected='Brush for 2 minutes';
      const assertFits=()=>page.evaluate(expected=>{
        const e=[...document.querySelectorAll('small,.habit-note')].find(n=>n.textContent===expected && n.getClientRects().length);
        if(!e) return false;
        const range=document.createRange(); range.selectNodeContents(e);
        const rects=[...range.getClientRects()];
        const b=e.getBoundingClientRect();
        return rects.length===1 && rects[0].left>=b.left-1 && rects[0].right<=Math.min(b.right+1,innerWidth);
      },expected);
      assert.ok(await assertFits(),'Brush teeth instruction fits on the Review row');
      await page.click('#onboardingFinish');
      await page.waitForSelector('#navSettings',{visible:true});
      assert.ok(await assertFits(),'Brush teeth instruction fits on the Home row');
    });
    await check('widget habit navigation starts cold and routes warm from Settings', {native:true,coldWidgetHabit:'floss',seed:{wavelength_theme:'system'}}, async ({page}) => {
      const focused = () => page.waitForFunction(() => document.activeElement?.dataset.id === 'floss' && !document.querySelector('#homeView').hidden, {timeout:6000}).catch(async error => {
        const diagnostic = await page.evaluate(() => ({boot:document.documentElement.dataset.favorableBoot, view:currentActiveView, cat:currentCat, rows:HABITS.map(h=>h.id), queued:window.qaWidgetHabitLink, focus:document.activeElement?.outerHTML?.slice(0,100)}));
        throw new Error(`${error.message}: ${JSON.stringify(diagnostic)}`);
      });
      await focused();
      const read = () => page.evaluate(() => localStorage.getItem('wavelength_wpb'));
      const before = await read();
      for (const valid of [true,false]) {
        await page.locator('#navSettings').click();
        await page.evaluate(valid => {
          window.qaWidgetHabitLink = {habitId:'floss', dayKey:dateKey(new Date()), expiresAt:Math.trunc(Date.now()/1000)+(valid ? 10 : -10)};
          window.dispatchEvent(new Event('favorableWidgetHabitLink'));
        },valid);
        await page.waitForFunction(() => document.documentElement.dataset.activeView === 'home');
        if (valid) await focused();
        else assert.notEqual(await page.evaluate(() => document.activeElement?.dataset.id), 'floss');
        assert.equal(await read(), before);
      }
      for (const discard of [false,true]) {
        await page.evaluate(() => {
          if (document.querySelector('#habitEditorView').hidden) openHabitEditorPage('floss', 'home');
          habitEditorDirty = true;
          requestLeaveHabitEditor();
          window.qaWidgetHabitLink = {habitId:'floss', dayKey:dateKey(new Date()), expiresAt:Math.trunc(Date.now()/1000)+60};
          window.dispatchEvent(new Event('favorableWidgetHabitLink'));
        });
        await page.waitForFunction(() => pendingWidgetDiscardLink?.habitId === 'floss');
        assert.equal(await page.evaluate(() => document.querySelector('#habitDiscardDialog').open),true);
        await page.locator(discard ? '#habitDiscardConfirm' : '#habitDiscardKeep').click();
        assert.equal(await page.evaluate(() => pendingWidgetDiscardLink),null);
        if (discard) await focused();
        else assert.ok(await page.evaluate(() => habitEditorDirty && !document.querySelector('#habitEditorView').hidden));
        assert.equal(await read(), before);
      }
    });
    await check('native admission: verified clean install and draft resume before tracker writes', {native:true,nativeEvidence:'absent'}, async ({page,navigate,snapshot}) => {
      assert.match((await snapshot()).text, /What would you like help with/);
      assert.deepEqual((await snapshot()).keys, {});
      assert.deepEqual((await snapshot()).audit.startup, ['check']);
      await page.locator('[data-onboarding-area]').click();
      const draft = (await snapshot()).keys;
      assert.deepEqual(Object.keys(draft), ['favorable_onboarding_draft_v1']);
      await navigate(true);
      const resumed = await snapshot();
      assert.deepEqual(resumed.keys, draft);
      assert.deepEqual(resumed.audit.startup, ['check']);
      await page.locator('#onboardingSkip').click();
      await page.locator('#onboardingDiscardConfirm').click();
      await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
      assert.deepEqual((await snapshot()).audit.startup, ['check','record']);
      await navigate(true);
      assert.equal((await snapshot()).tracker, true);
      assert.deepEqual((await snapshot()).audit.startup, ['record']);
    });
    for (const nativeEvidence of ['present','unknown','malformed','throw','pending']) {
      await check(`native admission: ${nativeEvidence} protects potentially existing data`, {native:true,nativeEvidence}, async ({page,snapshot}) => {
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'hold', {timeout:5000});
        const s = await snapshot();
        assert.match(s.text, /Saved data needs review/);
        assert.deepEqual(s.keys, {});
        for (const key of ['writes','widget','reminders','nativeLocation']) assert.deepEqual(s.audit[key], []);
        assert.deepEqual(s.audit.startup, ['check']);
      });
    }
    await check('native admission: storage changed during evidence check', {native:true,nativeEvidence:'absent',evidenceMutation:true}, async ({snapshot}) => {
      const s = await snapshot();
      assert.match(s.text, /Saved data changed/);
      assert.deepEqual(s.keys, {unexpected_restore:'retained'});
      assert.deepEqual(s.audit.startup, ['check']);
    });
    await check('review feedback: editable onboarding inputs meet the iOS focus-size threshold and Home fits', {width:320,native:true,allowNative:true}, async ({page}) => {
      await page.click('[data-onboarding-area="day"]');
      await page.click('[data-onboarding-area="move"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingWaterToggle');
      const field=(key)=>`[data-onboarding-value="${key}"]`;
      for (const key of ['target','step','unit']) {
        await page.focus(field(key));
        const px=await page.$eval(field(key),el=>parseFloat(getComputedStyle(el).fontSize));
        assert.ok(px>=16, `${key} should compute to at least 16px when focused; got ${px}px`);
      }
      for(const [key,value] of Object.entries({wake:'06:12',target:'60',step:'12',unit:'oz'})) {
        if (key==='wake') {
          await page.$eval(field(key),(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));},value);
        } else {
          await page.focus(field(key));
          await page.keyboard.type(value);
        }
      }
      await page.click('#onboardingFinish');
      await page.waitForSelector('#starterWeatherOffer',{visible:true});
      const s=await page.evaluate(()=>{
        const root=document.scrollingElement,rail=document.querySelector('.category-tabs');
        window.scrollTo(80,window.scrollY);
        rail.scrollLeft=80;
        const meta=document.querySelector('meta[name="viewport"]').content;
        return {width:root.clientWidth,scrollWidth:root.scrollWidth,x:window.scrollX,scale:visualViewport.scale,railX:rail.scrollLeft,meta};
      });
      assert.equal(s.scrollWidth,s.width);
      assert.equal(s.x,0);
      assert.equal(s.scale,1);
      assert.ok(s.railX>0,'category chips should still scroll horizontally');
      assert.doesNotMatch(s.meta,/maximum-scale|user-scalable/i,'keep user-controlled zoom available');
    });
    await check('review feedback: Home names what can be enabled later in Settings', {native:true,allowNative:true}, async ({page,snapshot}) => {
      await page.click('[data-onboarding-area="move"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingFinish');
      await page.waitForSelector('#starterWeatherOffer',{visible:true});
      assert.equal(await page.$eval('#starterWeatherOffer p',n=>n.textContent), 'To check local conditions, Favorable can send coordinates to Open-Meteo for weather and air quality. You can turn this on later in Settings.');
      await page.click('#starterWeatherLater');
      await page.click('#navSettings');
      assert.equal(await page.$eval('#starterWeatherHeading',n=>n.textContent),'Local conditions');
      assert.equal(await page.$eval('#starterWeatherToggle',n=>n.textContent),'Use local conditions');
      assert.deepEqual((await snapshot()).audit.nativeLocation,[]);
    });
    await check('timed choices and explicit measurement commit from the same review, without a weather request', {native:true,allowNative:true,permission:'granted'}, async ({page,snapshot}) => {
      for (const id of ['day','meal','rest']) await page.click(`[data-onboarding-area="${id}"]`);
      await page.click('#onboardingContinue');
      await page.click('#onboardingFinish');
      assert.match((await snapshot()).text,/Wake time: choose a time/);
      assert.equal((await snapshot()).tracker,false);
      await page.click('#onboardingWaterToggle');
      await page.evaluate(() => {
        for (const [key,value] of Object.entries({wake:'07:10',dinner:'20:00',sleep:'23:30',target:'42.5',step:'7.25',unit:'oz'})) {
          const input = document.querySelector(`[data-onboarding-value="${key}"]`);
          input.value = value;
          input.dispatchEvent(new Event('input', {bubbles:true}));
        }
      });
      if (out) await page.screenshot({ path:path.join(out, `${theme}-starter-review.png`) });
      await page.click('#onboardingFinish');
      await page.waitForSelector('#starterWeatherOffer',{visible:true});
      const setup = await page.evaluate(() => ({
        ids:HABITS.map(h => h.id),times:Object.fromEntries(ALL_HABITS.filter(h=>['wake','sleep','dinner'].includes(h.id)).map(h=>[h.id,h.params.targetTime])),
        water:normalizeMeasurementConfig(HABITS.find(h=>h.id==='hydrate')), dinner:HABITS.find(h=>h.id==='dinner').context,
      }));
      assert.deepEqual(setup.ids.sort(),['daylight','dinner','hydrate','lunch','winddown']);
      assert.deepEqual(setup.times,{wake:'07:10',sleep:'23:30',dinner:'20:00'});
      assert.deepEqual(setup.water,{type:'amount',target:42.5,step:7.25,unit:'oz'});
      assert.equal(setup.dinner.end,1200);
      assert.ok(setup.dinner.start < setup.dinner.end);
      await page.click('#starterWeatherLater');
      await page.evaluate(() => localStorage.setItem('wavelength_loc',JSON.stringify({lat:12,lon:34,ts:Date.now()})));
      await page.evaluate(() => renderInsights());
      assert.deepEqual((await snapshot()).audit.nativeLocation,[]);
    });
    await check('denial requires an explicit post-setup action and does not undo tracking', {native:true,allowNative:true}, async ({page,snapshot}) => {
      await page.click('[data-onboarding-area="move"]');
      await page.click('#onboardingContinue');
      await page.click('#onboardingFinish');
      await page.waitForSelector('#starterWeatherEnable',{visible:true});
      assert.deepEqual((await snapshot()).audit.nativeLocation,[]);
      await page.click('#starterWeatherEnable');
      await page.waitForFunction(() => /Location is unavailable/.test(document.getElementById('starterWeatherOfferStatus')?.textContent));
      assert.deepEqual((await snapshot()).audit.nativeLocation,['check','request']);
      assert.deepEqual(await page.evaluate(() => HABITS.map(h=>h.id)),['beach']);
    });
    await check('recoverable failed completion never opens Home and survives retry', {}, async ({page,navigate,snapshot}) => {
      await page.click('[data-onboarding-area="pause"]');
      await page.click('#onboardingContinue');
      const before = (await snapshot()).keys;
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key,value) {
          if (key === 'favorable_onboarding_complete_v1') return;
          return set.call(this,key,value);
        };
      });
      await page.click('#onboardingFinish');
      assert.equal((await snapshot()).tracker,false);
      assert.match((await snapshot()).text,/Setup could not be verified/);
      assert.deepEqual((await snapshot()).keys,before);
      await navigate(true);
      await page.click('#onboardingFinish');
      await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
      assert.deepEqual(await page.evaluate(() => HABITS.map(h=>h.id)),['meditate','journal']);
    });
    await check('corrupt recovery evidence is retained and never enters tracker', {seed:{wavelength_import_journal_v1:'{',wavelength_theme:theme}}, async ({snapshot}) => {
      const s = await snapshot();
      assert.equal(s.tracker,false);
      assert.match(s.text,/Saved data needs recovery/);
      assert.equal(s.keys.wavelength_import_journal_v1,'{');
      assert.deepEqual(s.audit.writes,[]);
    });
    const interruptedDraft = JSON.stringify({version:1,screen:'review',areas:['pause'],choices:{meditate:true,journal:false},values:{},water:false});
    await check('interrupted setup rolls back to the draft, not a legacy tracker', {seed:{
      wavelength_import_journal_v1:JSON.stringify({previous:[['wavelength_habit_catalog_v1',null],['favorable_onboarding_draft_v1',interruptedDraft]]}),
      wavelength_habit_catalog_v1:'partial write',
    }}, async ({snapshot}) => {
      const s = await snapshot();
      assert.equal(s.tracker,false);
      assert.match(s.text,/Review your habits/);
      assert.deepEqual(s.keys,{favorable_onboarding_draft_v1:interruptedDraft});
      assert.deepEqual(s.audit.widget,[]);
    });
    for (const [label, seed] of Object.entries({
      'settings only':{ wavelength_first_name:'Quinn', wavelength_theme:theme },
      'theme only':{ wavelength_theme:'system' },
      'unknown key':{ unknown_evidence:'opaque' },
      'malformed settings':{ wavelength_first_name:'', wavelength_wpb_habits:'{', wavelength_theme:'unknown' },
    })) await check(`${label} bypasses without opting in`, { seed }, async ({ snapshot }) => {
      const s = await snapshot();
      assert.doesNotMatch(s.text, /A few habits that fit your day/);
      assert.ok(s.tracker && s.habitIds.length > 0);
      for (const [key,value] of Object.entries(seed)) assert.equal(s.keys[key], value);
      assert.equal(s.audit.browserLocation, 0);
      const legacyBootstrapKeys = ['wavelength_theme','wavelength_habit_catalog_v1','wavelength_wpb'];
      assert.ok(s.audit.writes.every(([action,key,value]) => action === 'set' && legacyBootstrapKeys.includes(key) && (!Object.hasOwn(seed,key) || seed[key] === value)), 'only legacy default creation or byte-identical writes are allowed');
    });
    await check('invalid catalog follows legacy recovery and preserves its raw value', { seed:{ wavelength_habit_catalog_v1:'{',wavelength_theme:theme }, expectedError:/Habit catalog cannot be loaded safely/ }, async ({ snapshot }) => {
      const s = await snapshot();
      assert.match(s.text, /Saved data needs recovery/);
      assert.doesNotMatch(s.text, /A few habits that fit your day/);
      assert.equal(s.keys.wavelength_habit_catalog_v1, '{');
      assert.equal(s.audit.browserLocation, 0);
    });
    await check('storage unavailable is not classified as first run', { unavailable:true }, async ({ snapshot }) => {
      const s = await snapshot();
      assert.match(s.text, /Storage is unavailable/);
      assert.equal(s.tracker, false);
      assert.equal(s.audit.browserLocation, 0);
    });
    await check('enumeration failure is ambiguous and also blocks storage writes', { readFails:true }, async ({ snapshot }) => {
      const s = await snapshot();
      assert.match(s.text, /Storage is unavailable/);
      assert.equal(s.tracker, false);
      assert.deepEqual(s.audit.writes, []);
    });
    await check('empty native web storage cannot establish App Group history', { native:true, pending:[{id:100000000+20261211}] }, async ({ navigate,snapshot }) => {
      for (const reload of [false,true]) {
        if (reload) await navigate(true);
        const s = await snapshot();
        assert.match(s.text, /Saved data needs review/);
        assert.equal(s.tracker, false);
        assert.deepEqual(s.keys, {});
        for (const key of ['writes','widget','reminders','nativeLocation']) assert.deepEqual(s.audit[key], []);
        assert.equal(s.audit.browserLocation, 0);
        assert.deepEqual(s.audit.pending, [{id:120261211}]);
      }
    });
    await check('native legacy profile without opt-in does not access location', { native:true, permission:'granted', seed:{ wavelength_theme:theme } }, async ({ snapshot }) => {
      const s = await snapshot();
      assert.equal(s.tracker, true);
      assert.deepEqual(s.audit.nativeLocation, []);
      assert.ok(!s.audit.reminders.includes('request'));
      assert.equal(s.audit.browserLocation, 0);
    });
    await check('protected upgrade retains real imported habit records, schedule and settings', { seed:{ wavelength_theme:theme } }, async ({ page,navigate,snapshot }) => {
      const fixture = await page.evaluate(async () => {
        const id = 'habit_cafecafe-1234-4234-8234-cafecafecafe';
        const today = dateKey(new Date());
        const payload = createBackupPayload();
        payload.firstName = 'Quinn';
        payload.customHabits = { wake:{ params:{ targetTime:'06:20' } } };
        payload.habitCatalog.customDefinitions.push({ id, cat:'movement', icon:'⭐', text:'Owned upgrade habit', note:'Retain me', activeFrom:today, days:[0,1,2,3,4,5,6], measurement:'amount', target:20, step:5, unit:'pages' });
        payload.habitCatalog.status.push({ habitId:'dinner', initialActive:true, changes:[{ date:today,active:false }] });
        payload.order.push(id);
        payload.state.done = { [today]:{ wake:true } };
        payload.state.progress = { [today]:{ [id]:5 } };
        await importBackupFile({ text:async () => JSON.stringify(payload) });
        localStorage.setItem('wavelength_native_notifications', '{"enabled":true,"time":"09:00"}');
        localStorage.setItem('wavelength_native_notification_ids', '[120261211]');
        localStorage.setItem('wavelength_loc', JSON.stringify({lat:0,lon:0,city:'Fixture',ts:Date.now()}));
        return { toast:document.getElementById('toast').textContent, id, active:HABITS.map(h => h.id), config:{ ...localStorage } };
      });
      assert.match(fixture.toast, /Backup imported/);
      assert.ok(fixture.active.includes(fixture.id));
      assert.ok(!fixture.active.includes('dinner'));
      for (let attempt=0; attempt<2; attempt++) {
        await navigate(true);
        const s = await snapshot();
        assert.equal(s.tracker, true);
        assert.doesNotMatch(s.text, /A few habits that fit your day/);
        const { wavelength_loc: discardedCoordinates, ...expected } = fixture.config;
        assert.ok(discardedCoordinates);
        assert.deepEqual(s.keys, expected);
        assert.deepEqual(await page.evaluate(() => HABITS.map(h => h.id)), fixture.active);
        // Established canonical tracking bytes need no startup write.
        assert.ok(s.audit.writes.every(([action,key]) => attempt === 0 && action === 'remove' && key === 'wavelength_loc'));
        assert.deepEqual(s.audit.widget, []);
        assert.deepEqual(s.audit.reminders, []);
        assert.equal(s.audit.browserLocation, 0);
      }
    });
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
  if (out) fs.writeFileSync(path.join(out, `${theme}-onboarding-first-run.json`), JSON.stringify(evidence, null, 2));
  for (const item of evidence.cases) console.log(`${item.pass ? 'PASS' : 'FAIL'} ${item.name}${item.error ? ': ' + item.error.split('\n')[0] : ''}`);
  console.log(`${evidence.cases.filter(item => item.pass).length}/${evidence.cases.length} ${theme}; served SHA-256 ${sourceHash}`);
  if (!evidence.cases.length || evidence.cases.some(item => !item.pass)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
