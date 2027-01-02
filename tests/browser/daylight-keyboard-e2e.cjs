const assert = require('node:assert/strict');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { launch } = require('puppeteer-core');
const { createServer } = require('node:http');
const html = readFileSync(path.join(__dirname,'../../index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const originServer = createServer((req,res) => {
  if (req.url === '/favorable/') res.writeHead(200,{'Content-Type':'text/html'}).end(html);
  else res.writeHead(204).end();
});
const mode = process.argv[2] || 'all';
(async () => {
  await new Promise(resolve => originServer.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${originServer.address().port}/favorable/`;
  const browser = await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,args:['--no-sandbox']});
  try {
    for (const theme of ['light','dark']) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const errors = [];
        await page.setViewport({width:390,height:760});
        page.on('pageerror', e => errors.push(e.message));
        await page.evaluateOnNewDocument(theme => {
          localStorage.setItem('wavelength_theme',theme);
          navigator.serviceWorker.register = async () => {};
        },theme);
        const response = await page.goto(url);
        assert.equal(sha(await response.buffer()),sha(html));
        if (process.env.WAVELENGTH_SOURCE_SHA256) assert.equal(sha(html),process.env.WAVELENGTH_SOURCE_SHA256);
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        await page.evaluate(() => localStorage.setItem(CUSTOM_HABITS_KEY,JSON.stringify({hydrate:{measurement:'amount',target:40,step:8,unit:'oz'}})));
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        await page.waitForFunction(theme => document.documentElement.dataset.theme === theme,{},theme);
        if (mode !== 'keyboard') {
          const outcomes = await page.evaluate(() => {
            const now = new Date(2026,11,27,21,0);
            const beach = HABITS.find(h => h.id === 'beach');
            const custom = {...beach,id:'habit_9ca968ef-cd14-4b37-8dac-9143cddd1d0a'};
            const logged = {id:'lunch',cat:'fuel',icon:'🍴',text:'Lunch'};
            const observed = now.getTime();
            const evaluate = habit => {
              const snapshot = data => {
                const fit = getHabitRecommendationFit(habit,now,data);
                const result = getNextWaveSuggestion([habit],{},{},now,data);
                return [fit.reason,fit.eligible,result.habitId,result.detail];
              };
              const afterLunch = getNextWaveSuggestion([logged,habit],{[dateKey(now)]:{lunch:true}},{},now,null,
                {habitId:'lunch',dateKey:dateKey(now),completedAt:observed - 1000});
              return {id:habit.id,missing:snapshot(null), staleDark:snapshot({isDay:false,weatherObservedAt:observed-91*60000}),
                staleLight:snapshot({sunrise:'7:00 AM',sunset:'10:00 PM',weatherObservedAt:observed-91*60000}),
                dark:snapshot({isDay:false,weatherObservedAt:observed}), daylight:snapshot({isDay:true,weatherObservedAt:observed}),
                solar:snapshot({sunrise:'7:00 AM',sunset:'10:00 PM',weatherObservedAt:observed}),
                short:snapshot({sunrise:'7:00 AM',sunset:'9:08 PM',weatherObservedAt:observed}),
                partial:snapshot({sunset:'10:00 PM',weatherObservedAt:observed}),
                cue:afterLunch.habitId};
            };
            const timerHabit = {...custom,rhythm:null,context:{daylight:'required'}};
            return {rows:[beach,custom].map(evaluate),timer:getNextWaveRefreshDelay([timerHabit],now,{isDay:true,weatherObservedAt:observed-89*60000}),
              noRule:getHabitRecommendationFit({...custom,context:{...custom.context,daylight:undefined}},now,null).eligible};
          });
          for (const row of outcomes.rows) {
            for (const key of ['missing','staleDark','staleLight','partial']) {
              assert.deepEqual(row[key].slice(0,3),['daylight-unverified',false,null],`${row.id}: ${key} cannot authorize a daylight-only suggestion`);
              assert.match(row[key][3],/Daylight couldn’t be verified/);
            }
            assert.deepEqual(row.dark.slice(0,3),['dark',false,null]);
            assert.deepEqual(row.short.slice(0,3),['daylight-short',false,null]);
            for (const key of ['daylight','solar']) assert.deepEqual(row[key].slice(1,3),[true,row.id],`${row.id}: fresh positive daylight reopens eligibility`);
            assert.equal(row.cue,null,'a related completion cannot bypass daylight');
          }
          assert.equal(outcomes.noRule,true,'habits without a daylight rule are unaffected');
          assert.ok(outcomes.timer >= 60_000 && outcomes.timer <= 60_050,'a foreground tab reevaluates at daylight evidence expiry without a forecast');
          const refreshed = await page.evaluate(async () => {
            const originalLocation = getLocation, originalFetch = window.fetch;
            try {
              getLocation = async () => ({lat:12,lon:34});
              localStorage.setItem('favorable_local_conditions_v1','on');
              const now = new Date();
              const beach = HABITS.find(h=>h.id==='beach');
              rhythmWeatherData = {isDay:true,sunrise:'7:00 AM',sunset:'10:00 PM',weatherObservedAt:+now-91*60000};
              let full = false;
              window.fetch = async url => new Response(JSON.stringify(String(url).includes('air-quality') ? {current:{us_aqi:20}} :
                {current:full ? {apparent_temperature:70,is_day:1} : {apparent_temperature:70}}));
              await renderInsights(now);
              const partial = {temperature:rhythmWeatherData.feel, aqi:rhythmWeatherData.aqi, reason:getHabitRecommendationFit(beach,new Date(),rhythmWeatherData).reason,
                positive:getFreshEnvironmentalSnapshot(rhythmWeatherData,new Date()).isDay === true};
              full = true;
              await renderInsights(now);
              const fresh = getFreshEnvironmentalSnapshot(rhythmWeatherData,new Date());
              const afterExpiry = getFreshEnvironmentalSnapshot({...rhythmWeatherData, weatherObservedAt:rhythmWeatherData.daylightObservedAt+60000},
                new Date(rhythmWeatherData.daylightObservedAt+90*60000+1));
              return {partial,fresh:fresh.isDay === true, oldSolarReused:Boolean(fresh.sunrise || fresh.sunset),
                expiresIndependently:afterExpiry.isDay === undefined && afterExpiry.feel === 70};
            } finally {
              getLocation=originalLocation; window.fetch=originalFetch;
              localStorage.removeItem('favorable_local_conditions_v1'); clearStarterWeatherData();
            }
          });
          assert.deepEqual(refreshed,{partial:{temperature:70,aqi:20,reason:'daylight-unverified',positive:false},fresh:true,oldSolarReused:false,expiresIndependently:true},
            'a temperature-only provider refresh cannot renew old daylight; fresh affirmative daylight can');
          console.log(`${theme}: strict daylight selector, cue, and expiry passed`);
        }
        if (mode !== 'daylight') {
          const card = '#habitList .habit[data-id="beach"]';
          const control = `${card} button[role="checkbox"]`;
          const read = () => page.evaluate(selector => {
            const node = document.querySelector(selector);
            return {checked:node?.getAttribute('aria-checked'), focused:node === document.activeElement,
              stored:!!JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}').done?.[dateKey(new Date())]?.beach,
              grouped:Boolean(node && (document.querySelector('.completed-divider')?.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING))};
          },control);
          await page.focus('#homeManageBtn');
          let visited = false;
          for (let i = 0; i < 38; i++) {
            await page.keyboard.press('Tab');
            if (await page.evaluate(s => document.activeElement.matches(s), control)) {visited=true;break;}
            if (await page.evaluate(() => document.activeElement.closest('.habit-lifecycle-actions') !== null)) break;
          }
          assert.equal(visited,true,'Tab from Manage categories reaches the outdoor habit checkbox before Add a habit');
          const ax = await page.accessibility.snapshot({root:await page.$(control)});
          assert.equal(ax.role,'checkbox');
          assert.match(ax.name,/Outdoor walk or movement/);
          assert.equal(ax.checked,false);
          assert.equal(await page.evaluate(s => getComputedStyle(document.querySelector(s)).outlineStyle !== 'none',control),true);
          if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-keyboard-habit.png`)});
          await page.keyboard.press('Space');
          assert.deepEqual(await read(), {checked:'true',focused:true,stored:true,grouped:true},'Space checks once, with location off, and keeps focus in Completed');
          await page.waitForFunction(s => {
            const node = document.querySelector(s);
            const rect = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(rect.x + rect.width / 2,rect.y + rect.height / 2));
          },{},control);
          if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-keyboard-completed.png`)});
          await page.keyboard.press('Enter');
          assert.deepEqual(await read(), {checked:'false',focused:true,stored:false,grouped:false},'Enter unchecks once and keeps focus in the active group');
          await page.locator(`${card} .habit-name`).click();
          assert.equal((await read()).stored,true,'tapping the title still toggles exactly once');
          await page.locator(control).click();
          assert.equal((await read()).stored,false,'clicking the checkbox toggles exactly once');
          const plus = '#habitList .progress-plus:not([disabled])';
          await page.focus(plus);
          const measuredId = await page.evaluate(() => document.activeElement.dataset.progressId);
          await page.keyboard.press('Space');
          assert.ok(await page.evaluate(id => state.progress[dateKey(new Date())][id] > 0,measuredId),'measured steppers still track progress');
          assert.equal(await page.evaluate(() => document.querySelectorAll('.habit.measured [role=checkbox]').length),0);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
          console.log(`${theme}: keyboard completion, focus and measured controls passed`);
        }
        assert.deepEqual(errors,[]);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode = 1;}).finally(() => originServer.close());
