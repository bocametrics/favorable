const assert = require('node:assert/strict');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { createServer } = require('node:http');
const { launch } = require('puppeteer-core');
const html = readFileSync(path.join(__dirname,'../../index.html'));
const hash = value => createHash('sha256').update(value).digest('hex');
const server = createServer((req,res) => req.url === '/favorable/'
  ? res.writeHead(200,{'Content-Type':'text/html'}).end(html) : res.writeHead(204).end());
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
        await page.emulateTimezone('America/New_York');
        page.on('pageerror', e => errors.push(e.message));
        await page.evaluateOnNewDocument(theme => {
          localStorage.setItem('wavelength_theme',theme);
          navigator.serviceWorker.register = async () => {};
          const NativeDate = Date;
          window.whyClock = new NativeDate(2026,11,27,11,39).getTime();
          window.Date = class extends NativeDate {
            constructor(...args) {super(...(args.length ? args : [window.whyClock]));}
            static now() { return window.whyClock; }
          };
        },theme);
        const response = await page.goto(url);
        assert.equal(hash(await response.buffer()), hash(html));
        if (process.env.WAVELENGTH_SOURCE_SHA256) assert.equal(hash(html),process.env.WAVELENGTH_SOURCE_SHA256);
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        const result = await page.evaluate(() => {
          const make = (id,text,options={}) => ({id,text,icon:'☀️',cat:'morning',context:{recommend:true,transparent:true,setting:'either',start:0,end:1440,...options}});
          const now = new Date();
          const key = dateKey(now);
          const deadline = make('deadline','Write a page',{end:720,urgencyStart:680,duration:20,authoredDuration:true});
          const lunch = make('lunch','Lunch');
          const linked = make('linked','Floss',{afterCompletion:['lunch'],idealStart:1080});
          const recent = {habitId:'lunch',dateKey:key,completedAt:now.getTime()-6*60000};
          const done = {[key]:{lunch:true}};
          const preferred = make('preferred','Stretch',{idealStart:600,idealEnd:730});
          const peer = make('peer','Read',{idealStart:600,idealEnd:730});
          const walk = {...make('walk','Walk',{setting:'outdoor',daylight:'required',duration:20,purpose:'exposure',idealStart:600,idealEnd:770}),rhythm:{type:'aqi-below',threshold:100}};
          const heat = {...make('heat','Drink water',{cueEffect:'favor',idealStart:1080}),rhythm:{type:'temp-above',threshold:85}};
          const advisory = {...walk,context:{...walk.context,cueEffect:'advisory'}};
          const help = (habitList, opts={}) => {
            const {date=now,data=null,done={},cue=null,selection=null} = opts;
            const r = getNextWaveSuggestion(habitList,done,{},date,data,cue,null,null,selection);
            const why = nextUpExplanation.get(r) ?? null;
            return {id:r.habitId,reason:r.reason,detail:r.detail,why,leaked:Reflect.ownKeys(r).includes('whyNow') || (why !== null && JSON.stringify(r).includes(why))};
          };
          const noon = new Date(2026,11,27,12);
          const day = dateKey(noon);
          const forecast = {isDay:true,weatherObservedAt:noon.getTime(),hourlyForecastFetchedAt:noon.getTime(),hourlyForecast:{timezone:'America/New_York',entries:[12,13,14].map(hour => ({time:`${day}T${hour}:00`,apparentTemperature:82,uv:2,precipitationProbability:hour===12?80:30,isDay:true,aqi:43}))}};
          const heatWeather = {feel:91,weatherObservedAt:now.getTime(),authoredCueSources:{feel:{value:91,observedAt:now.getTime(),dateKey:key,timezone:'America/New_York'}}};
          // Non-projected weather cues are also part of the engine. Their observed
          // condition must never replace an urgent or completion-linked reason.
          const legacyHeat = {...heat,context:{...heat.context,transparent:false}};
          return {
            linked:help([lunch,linked,legacyHeat],{done,cue:recent,data:heatWeather}),
            deadline:help([deadline,lunch,linked,legacyHeat],{done,cue:recent,data:heatWeather}),
            daylight:help([{...walk,context:{...walk.context,daylightClosing:true}}],{date:noon,data:{...forecast,sunrise:'6:00 AM',sunset:'12:25 PM'}}),
            preferred:help([preferred]), tie:help([preferred,peer],{selection:{choose:items=>items[1]}}),
            available:help([make('plain','Read')]),
            heat:help([legacyHeat],{data:heatWeather}),
            stale:help([legacyHeat],{date:new Date(now.getTime()+91*60000),data:heatWeather,selection:{choose:items=>items[0]}}),
            forecast:help([advisory],{date:noon,data:forecast}),
            quiet:help([walk]),
          };
        });
        assert.deepEqual([result.linked.id,result.linked.reason,result.linked.why],['linked','completion-cue','“Lunch” was completed at 11:33 AM and is linked to this habit.']);
        assert.deepEqual([result.deadline.id,result.deadline.reason,result.deadline.why],['deadline','window-closing','Start by 11:40 AM to allow 20 minutes before the 12:00 PM deadline.']);
        assert.deepEqual([result.daylight.reason,result.daylight.why],['daylight-closing','Start before 12:05 PM to allow 20 minutes before sunset.']);
        assert.equal(result.preferred.why,'This is within the habit’s preferred time.');
        assert.equal(result.tie.id,'peer');
        assert.match(result.tie.why,/Other habits fit equally well/);
        assert.equal(result.available.why,'It’s scheduled for today and still open.');
        assert.deepEqual([result.heat.reason,result.heat.why],['heat-hydrate','Feels like 91°F, above this habit’s 85°F cue.']);
        assert.equal(result.stale.why,null);
        assert.equal(result.forecast.reason,'forecast-window');
        assert.match(result.forecast.detail,/rain/i);
        assert.equal(result.forecast.why,result.preferred.why,'forecast changes guidance, not the reason for choosing');
        assert.equal(result.quiet.why,null);
        assert.ok(Object.values(result).every(row=>!row.leaked),'explanation must not change the serialized recommendation');

        await page.evaluate(() => {
          const deadline = {id:'why-test',cat:'morning',icon:'📝',text:'Write a page',context:{recommend:true,transparent:true,setting:'either',start:0,end:720,urgencyStart:690,authoredDuration:true,duration:20}};
          const peer = {id:'why-other',cat:'morning',icon:'📝',text:'Read a page',context:{recommend:true,transparent:true,setting:'either',start:0,end:1440}};
          ALL_HABITS = [deadline,peer]; HABITS = [deadline,peer];
          state.done = {}; state.progress = {}; rhythmWeatherData = null;
          protectedNextUpBootDay = dateKey(new Date());
          renderNextWave();
          window.whyPeer = peer;
        });
        const button = '#nextUpWhyButton';
        const panel = '#nextUpWhyPanel';
        await page.waitForSelector(button,{visible:true});
        assert.ok(await page.evaluate(s=>document.querySelector(s).getBoundingClientRect().height >= 44,button));
        const ax = await page.accessibility.snapshot({root:await page.$(button)});
        assert.equal(ax.name,'Why now?');
        const before = await page.evaluate(() => ({title:document.querySelector('#nextWaveTitle').textContent,
          detail:document.querySelector('#nextWaveDetail').textContent, storage:{...localStorage}}));
        assert.equal(before.title,'Write a page');
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,panel),true);
        await page.locator(button).click();
        assert.equal(await page.$eval('#nextUpWhyEdit',a=>a.textContent),'Edit habit');
        assert.equal(await page.evaluate(s=>document.querySelector(s).getAttribute('aria-expanded'),button),'true');
        assert.equal(await page.$eval('#nextUpWhyText',n=>n.textContent),result.deadline.why);
        assert.deepEqual(await page.evaluate(() => ({title:document.querySelector('#nextWaveTitle').textContent,
          detail:document.querySelector('#nextWaveDetail').textContent,storage:{...localStorage}})),before,'reading Why now does not change selection, history, or exposure');
        if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-next-up-why.png`)});
        await page.focus(button);
        await page.keyboard.press('Space');
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,panel),true);
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,panel),false);
        await page.evaluate(() => renderNextWave());
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,panel),false,'same suggestion stays open across refresh');
        await page.setViewport({width:320,height:680});
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
        await page.evaluate(() => {HABITS = [window.whyPeer]; renderNextWave();});
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,panel),true,'a new habit collapses the previous explanation');
        assert.equal(await page.$eval('#nextUpWhyText',n=>n.textContent),result.available.why);
        await page.focus(button);
        await page.evaluate(() => {HABITS = []; renderNextWave();});
        assert.equal(await page.evaluate(s=>document.querySelector(s).hidden,button),true);
        assert.equal(await page.evaluate(() => document.activeElement.id),'nextWaveCard');
        await page.reload();
        await page.evaluate(() => {
          const floss = ALL_HABITS.find(h=>h.id==='floss');
          HABITS=[{...floss,context:{recommend:true,transparent:true,setting:'either',start:0,end:1440}}];
          state.done={}; state.progress={}; renderNextWave();
        });
        await page.locator(button).click();
        await page.focus('#nextUpWhyEdit');
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>editingHabitId==='floss' && !document.getElementById('habitEditorView').hidden);
        assert.equal(await page.evaluate(()=>habitEditorOrigin),'home');
        assert.deepEqual(errors,[]);
        console.log(`${theme}: decisive reason, forecast separation, and keyboard disclosure passed`);
      } finally {await context.close();}
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
