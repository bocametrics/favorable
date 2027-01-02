const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { launch } = require('puppeteer-core');
const html = readFileSync(path.join(__dirname,'../../index.html'));
const sha = val => createHash('sha256').update(val).digest('hex');
const server = createServer((req,res) => req.url === '/favorable/'
  ? res.writeHead(200,{'Content-Type':'text/html'}).end(html) : res.writeHead(204).end());
const mode = process.argv[2] || 'all';
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = `http://127.0.0.1:${server.address().port}/favorable/`;
  const browser = await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,args:['--no-sandbox']});
  try {
    for (const [theme, zone] of [['light','America/New_York'],['dark','Pacific/Kiritimati']]) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        await page.setViewport({width:390,height:844});
        await page.emulateTimezone(zone);
        const errors = [];
        page.on('pageerror',e=>errors.push(e.message));
        await page.evaluateOnNewDocument(theme=>{
          localStorage.setItem('wavelength_theme',theme);
          navigator.serviceWorker.register=async()=>{};
          const DateReal=Date;
          window.clarityNow=new DateReal(2026,11,26,10).getTime();
          window.Date=class extends DateReal {
            constructor(...args) {super(...(args.length ? args : [window.clarityNow]));}
            static now() {return window.clarityNow;}
          };
          window.statusPermission = new EventTarget();
          statusPermission.state = 'granted';
          Object.defineProperty(navigator.permissions,'query',{value:async()=>statusPermission});
          Object.defineProperty(navigator.geolocation,'getCurrentPosition',{value:ok=>ok({coords:{latitude:12.34,longitude:56.78}})});
          window.providerCalls=[];
          const actualFetch=window.fetch;
          window.fetch = (url,options) => {
            if (!String(url).startsWith('https://')) return actualFetch(url,options);
            const name=new URL(url).hostname;
            providerCalls.push(name);
            if (name === 'api.open-meteo.com') return Promise.resolve(new Response(JSON.stringify({current:{uv_index:6,apparent_temperature:82,is_day:1}})));
            return Promise.resolve(new Response('{}',{status:503}));
          };
        },theme);
        const response=await page.goto(url);
        assert.equal(sha(await response.buffer()),sha(html));
        if (process.env.WAVELENGTH_SOURCE_SHA256) assert.equal(sha(html),process.env.WAVELENGTH_SOURCE_SHA256);
        await page.waitForFunction(()=>document.documentElement.dataset.favorableBoot==='tracker');
        if (mode==='all'||mode==='week') {
          const fixtures=[
            [2026,12,26,52,2026,'2026-12-21'],[2026,12,28,53,2026,'2026-12-28'],
            [2027,1,1,53,2026,'2026-12-28'],[2027,1,4,1,2027,'2027-01-04'],
            [2028,1,1,52,2027,'2027-12-27'],[2018,12,31,1,2019,'2018-12-31'],
            [2026,3,8,10,2026,'2026-03-02'],[2026,3,9,11,2026,'2026-03-09'],
            [2026,11,1,44,2026,'2026-10-26'],[2026,11,2,45,2026,'2026-11-02'],
          ];
          const checks = await page.evaluate(fixtures=>fixtures.flatMap(([y,m,d,w,weekYear,monday])=>[0,10,23].map(hour=>{
            const local=new Date(y,m-1,d,hour,0,0);
            updateDateDisplay(local);
            const dates=getWeekDates(local).map(dateKey);
            return {actual:document.querySelector('#dateLabel').textContent, expected:`Week ${w} · ${weekYear}`,dates,monday,date:dateKey(local),hour};
          })),fixtures);
          for (const row of checks) {
            assert.equal(row.actual,row.expected,`${zone} ${row.date} local ${row.hour}: the header uses the ISO week-year`);
            assert.equal(row.dates[0],row.monday);
            assert.equal(new Set(row.dates).size,7);
            assert.ok(row.dates.includes(row.date));
          }
          await page.evaluate(()=>updateDateDisplay());
          console.log(`${theme}: ${checks.length} local-hour ISO header/Insights week checks passed (${zone})`);
        }
        if (mode==='all'||mode==='count') {
          const count = await page.evaluate(()=>document.getElementById('doneCount').textContent);
          const tab = '#categoryTabRail .cat-tab[data-cat="morning"]';
          await page.locator(tab).click();
          const total = await page.evaluate(()=>({visible:document.querySelector('#homeDailyScope')?.textContent,
            label:document.querySelector('#homeDailyTotal')?.hidden,numeric:document.querySelector('#doneCount').textContent,
            accessible:document.querySelector('#homeDailyTotal').getAttribute('aria-label'), IDs:[...document.querySelectorAll('#habitList .habit')].map(n=>n.dataset.cat)}));
          assert.equal(total.numeric,count,'category does not recalculate the app-wide total');
          assert.ok(total.IDs.length && total.IDs.every(cat=>cat==='morning'));
          assert.equal(total.visible,'All today','label global count when viewing one category');
          assert.equal(total.label,false);
          assert.match(total.accessible,/All today: \d+ of \d+ habits? complete/);
          await page.setViewport({width:320,height:680});
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-all-today.png`)});
          await page.setViewport({width:390,height:844});
          await page.locator('#categoryTabRail .cat-tab[data-cat="all"]').click();
          assert.equal(await page.$eval('#homeDailyTotal', node => node.hidden),false, 'All today remains visible in All');
          assert.equal(await page.$eval('#doneCount', node => node.textContent),count);
          console.log(`${theme}: category scope and app-wide total passed`);
        }
        if (mode==='all'||mode==='insights') {
          const before = await page.evaluate(()=>{
            for (let day=1;day<=10;day++) {
              const then=new Date(2026,11,26-day,10);
              const id='sunscreen';
              const candidate={habitId:id,reason:'uv-protect',action:'View habit'};
              recordInsightSuggestion(insightHistory,candidate,{uv:6,weatherObservedAt:then.getTime()},then,getInsightExposureSnapshot(candidate,ALL_HABITS));
              if (day<=8) {
                state.done[dateKey(then)]={[id]:true};
                recordInsightCompletion(insightHistory,id,then,true);
              }
            }
            saveState(); saveInsightHistory(); renderHabits();
            return localStorage.getItem(INSIGHT_STORAGE_KEY);
          });
          const read = () => page.evaluate(()=>({status:document.querySelector('#insightLearning').dataset.conditions,
            copy:document.querySelector('#insightLearningHeading').textContent,history:document.querySelector('#conditionInsightSection').hidden,
            historyTitle:document.querySelector('#conditionInsightTitle').textContent,
            progress:['#streakCount','#weekGrid','#last30Chart'].every(selector=>document.querySelector(selector)?.getClientRects().length),
            countHidden:document.querySelector('#insightLearningProgress').hidden,requests:[...providerCalls]}));
          await page.locator('#navInsights').click();
          const off = await read();
          assert.equal(off.copy,'Local conditions are off','no opt-in must not say it is learning');
          assert.equal(off.status,'off');
          assert.equal(off.history,false);
          assert.match(off.historyTitle,/8 of 10 days/);
          assert.equal(off.progress,true);
          assert.equal(off.countHidden,true);
          assert.deepEqual(off.requests,[]);
          await page.locator('#navSettings').click();
    if (!await page.$eval('#starterWeatherSettings', n=>n.open)) await page.click('#starterWeatherSettings > summary');
          await page.evaluate(()=>document.querySelector('#starterWeatherToggle').scrollIntoView({block:'center'}));
          await page.locator('#starterWeatherToggle').click();
          await page.waitForFunction(()=>providerCalls.length===2 && !rhythmWeatherRefreshPromise && Number.isFinite(rhythmWeatherData?.weatherObservedAt));
          await page.locator('#navInsights').click();
          assert.equal((await read()).status,'collecting','usable fresh weather can support insights even if AQI fails');
          assert.match((await read()).copy,/More insights forming/);
          await page.evaluate(()=>{statusPermission.state='denied';statusPermission.dispatchEvent(new Event('change'));});
          const unavailable = await read();
          assert.equal(unavailable.copy,'Local conditions unavailable');
          assert.equal(unavailable.status,'unavailable');
          assert.equal(unavailable.historyTitle,off.historyTitle);
          assert.equal(unavailable.countHidden,true);
          assert.equal(await page.evaluate(()=>localStorage.getItem(INSIGHT_STORAGE_KEY)),before,'turning conditions off or losing permission doesn’t erase retained insights');
          if (process.env.WAVELENGTH_SHOT_DIR) {
            const panel=await page.$('#insightLearning');
            await panel.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-conditions-insights.png`)});
          }
          // An aging last reading must expire even while Insights remains open and no request is pending.
          await page.evaluate(()=>{
            rhythmWeatherData={aqi:43,aqiObservedAt:clarityNow-90*60000+120};
            renderAdaptiveInsights(new Date());
            clarityNow+=180;
          });
          await page.waitForFunction(()=>document.querySelector('#insightLearning').dataset.conditions==='unavailable');
          console.log(`${theme}: conditions off, partly available, revoked, expiry, and retained history passed`);
        }
        assert.deepEqual(errors,[]);
      } finally {await context.close();}
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
