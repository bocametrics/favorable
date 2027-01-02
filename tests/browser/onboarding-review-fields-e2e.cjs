'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const puppeteer = require(process.env.FAVORABLE_PUPPETEER || 'puppeteer-core');
const root = path.resolve(process.env.FAVORABLE_HTML_ROOT || path.join(__dirname, '../..'));
const areas = { day:['daylight','hydrate'], move:['beach','sunscreen'], meal:['lunch','dinner'], pause:['meditate','journal'], rest:['winddown','dinner'], hygiene:['floss','brush-teeth'] };
const source = fs.readFileSync(path.join(root, 'index.html'));
const server = http.createServer((req,res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  if (name === '/') return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(source);
  const file = path.join(root, name);
  if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return res.end(fs.readFileSync(file));
  res.writeHead(404).end();
});
const area = key => `[data-onboarding-area="${key}"]`;
const habit = key => `[data-onboarding-habit="${key}"]`;
const field = key => `[data-onboarding-value="${key}"]`;
const snapshot = page => page.evaluate(() => ({...localStorage}));
const state = page => page.evaluate(() => ({ ids:HABITS.map(h => h.id).sort(), custom:JSON.parse(localStorage.getItem(CUSTOM_HABITS_KEY)), draft:localStorage.getItem(STARTER_DRAFT_KEY), outcome:JSON.parse(localStorage.getItem(STARTER_COMPLETE_KEY)).outcome }));
const text = (page, selector) => page.$eval(selector, node => node.innerText);
const review = async (page, ...ids) => { for (const id of ids) await page.click(area(id)); await page.click('#onboardingContinue'); };
const put = (page, key, value) => page.$eval(field(key), (input, value) => { input.value = value; input.dispatchEvent(new Event('input',{bubbles:true})); }, value);
const submit = page => page.click('#onboardingFinish');
const expectHome = page => page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
const errors = page => page.$$eval('[data-onboarding-value][aria-invalid="true"]', inputs => inputs.map(input => ({key:input.dataset.onboardingValue, element:input.id, linked:input.getAttribute('aria-describedby')?.split(' ').map(id => document.getElementById(id)).filter(node => node?.matches('.first-run-field-error') && node.getClientRects().length).map(node => node.textContent) || []})));
const assertErrors = async (page, keys) => {
  const found = await errors(page);
  assert.deepEqual(found.map(error => error.key), keys);
  for (const {linked} of found) assert.ok(linked.length === 1 && linked[0], 'each invalid field has one visible linked error');
  if (keys.length) {
    assert.equal(await page.evaluate(() => document.activeElement.id), found[0].element);
    assert.match(await text(page,'#onboardingError'), new RegExp(`\\b${keys.length}\\b`));
    assert.equal(await page.$eval('#onboardingError', e => e.getAttribute('role')), 'alert');
  }
};

(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  const failures = [];
  let count = 0;
  try {
    browser = await puppeteer.launch({executablePath:process.env.FAVORABLE_CHROME || process.env.WAVELENGTH_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true,pipe:true,args:process.platform === 'linux' ? ['--no-sandbox'] : []});
    async function check(name, body, {width=320,height=568,theme='light', draft}={}) {
      if (process.env.FAVORABLE_CASE_FILTER && !name.includes(process.env.FAVORABLE_CASE_FILTER)) return;
      count++;
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', error => pageErrors.push(String(error)));
        await page.setBypassServiceWorker(true);
        await page.setViewport({width,height,isMobile:true,hasTouch:true});
        await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:theme}]);
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(origin + '/') ? request.continue() : request.abort());
        if (draft) await page.evaluateOnNewDocument(draft => { if (!sessionStorage.seeded) { localStorage.setItem('favorable_onboarding_draft_v1', JSON.stringify(draft)); sessionStorage.seeded='1'; } }, draft);
        await page.goto(origin, {waitUntil:'load'});
        await body(page);
        assert.deepEqual(pageErrors,[]);
        console.log(`PASS ${name}`);
      } catch (error) { failures.push(name); console.error(`FAIL ${name}\n${error.stack}`); }
      finally { await context.close(); }
    }

    await check('O02: all 63 nonempty combinations keep every distinct offer and original default', async page => {
      const results = await page.evaluate(keys => Array.from({length:63}, (_, index) => {
        const mask = index + 1;
        starterDraft = {version:1,screen:'areas',areas:[],choices:{},values:{},water:false};
        renderStarterSetup();
        const selected = keys.filter((_,bit) => mask & (1 << bit));
        selected.forEach(id => document.querySelector(`[data-onboarding-area="${id}"]`).click());
        document.getElementById('onboardingContinue').click();
        const cards = [...document.querySelectorAll('[data-onboarding-habit]')];
        return {mask,selected,offered:cards.map(n => n.dataset.onboardingHabit),checked:cards.filter(n => n.checked).map(n => n.dataset.onboardingHabit),pending:document.getElementById('onboardingTimeCount').textContent};
      }), Object.keys(areas));
      assert.equal(results.length,63);
      let withTimes = 0;
      for (const {mask,selected,offered,checked,pending} of results) {
        const expected = [...new Set(selected.flatMap(id => areas[id]))];
        assert.deepEqual(offered,expected,`offers for mask ${mask}`);
        assert.deepEqual(checked,expected.filter(id => id !== 'sunscreen'),`defaults for mask ${mask}`);
        const times = checked.filter(id => ['daylight','dinner','winddown'].includes(id)).length;
        assert.equal(pending, times ? `${times} ${times === 1 ? 'time' : 'times'} to choose` : '');
        if (times) withTimes++;
      }
      assert.equal(results.at(-1).offered.length,11);
      assert.equal(results.at(-1).checked.length,10);
      assert.equal(withTimes,56);
    });

    await check('O02: older drafts retain both explicit consent and deselection after removing an area', async page => {
      assert.equal(await page.$eval(habit('daylight'),n => n.checked),false);
      assert.equal(await page.$eval(habit('sunscreen'),n => n.checked),true);
      await page.click('#onboardingEditAreas');
      for (const key of ['day','move']) await page.click(area(key));
      await page.click('#onboardingContinue');
      assert.deepEqual(await page.$$eval('[data-onboarding-habit]', ns => ns.map(n => n.dataset.onboardingHabit)),areas.hygiene);
      await page.click('#onboardingEditAreas');
      for (const key of ['day','move']) await page.click(area(key));
      await page.click('#onboardingContinue');
      await page.reload({waitUntil:'load'});
      assert.equal(await page.$eval(habit('daylight'),n => n.checked),false);
      assert.equal(await page.$eval(habit('hydrate'),n => n.checked),true);
      assert.equal(await page.$eval(habit('beach'),n => n.checked),false);
      assert.equal(await page.$eval(habit('sunscreen'),n => n.checked),true);
      await page.click(habit('daylight'));
      assert.equal(await page.$eval(field('wake'), n => n.value),'07:12');
    }, {draft:{version:1,screen:'review',areas:['day','move','hygiene'],choices:{daylight:false,hydrate:true,beach:false,sunscreen:true,floss:true,'brush-teeth':true},values:{wake:'07:12'},water:false}});

    await check('Clear all: previously offered choices stay cleared; zero finishes without adding a habit', async page => {
      await review(page,'day','hygiene');
      await put(page,'wake','07:30');
      await page.click('#onboardingEditAreas');
      await page.click(area('day'));
      await page.click('#onboardingContinue');
      await page.click('#onboardingClear');
      assert.equal(await page.evaluate(() => document.activeElement.id),'onboardingFinish');
      assert.equal(await text(page,'#onboardingFinish'),'Start with no habits');
      await page.click('#onboardingEditAreas');
      await page.click(area('day'));
      await page.click('#onboardingContinue');
      assert.deepEqual(await page.$$eval('[data-onboarding-habit]:checked',ns => ns.map(n => n.dataset.onboardingHabit)),[]);
      await page.focus('#onboardingFinish');
      await page.keyboard.press('Enter');
      await expectHome(page);
      assert.deepEqual(await state(page),{ids:[],custom:null,draft:null,outcome:'finished'});
    });

    await check('O03: shared Dinner is offered once, and an unchecked deadline stays draft-only', async page => {
      await review(page,'meal','rest');
      assert.equal(await page.$$eval(habit('dinner'),ns => ns.length),1);
      assert.equal(await page.$$eval(field('dinner'),ns => ns.length),1);
      assert.match(await text(page,'.first-run-review-card:has([data-onboarding-habit="dinner"])'),/Meals and wind down · Added once/);
      await put(page,'dinner','22:01');
      await page.click(habit('dinner'));
      await page.click('#onboardingEditAreas');
      await page.click(area('rest'));
      await page.click('#onboardingContinue');
      assert.equal(await text(page,'#onboardingFinish'),'Add 1 habit');
      assert.equal(await page.$eval(field('dinner'),n => n.getClientRects().length),0);
      assert.equal(await page.$eval(field('dinner'),n => n.value),'22:01');
      assert.equal(await page.$$eval('[data-onboarding-value]:not([type="hidden"])',ns => ns.filter(n => n.getClientRects().length).length),0);
      await submit(page);
      await expectHome(page);
      assert.deepEqual(await state(page),{ids:['lunch'],custom:null,draft:null,outcome:'finished'});
    });

    for (const theme of ['light','dark']) await check(`O04 ${theme} 320px: all missing clocks get linked errors and first focus`, async page => {
      await review(page, 'day','meal','rest');
      const before = await snapshot(page);
      await submit(page);
      await assertErrors(page,['wake','dinner','sleep']);
      assert.equal(await text(page,'#firstRunTitle'),'Review your habits');
      assert.match(await text(page,'#onboardingScreen'), /Step 2 of 2/);
      assert.equal(await text(page,'#onboardingFinish'),'Add 5 habits');
      assert.match(await text(page,'#onboardingControls'), /3 times to choose/);
      assert.deepEqual(await snapshot(page),before);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),320);
      assert.ok(await page.$eval(field('wake'), input => {
        const field = input.getBoundingClientRect(), pane = document.getElementById('onboardingBody').getBoundingClientRect();
        return field.top >= pane.top && field.bottom <= pane.bottom;
      }));
    }, {theme});

    for (const [theme, accepted] of [['light',{wake:'03:00',dinner:'12:00',sleep:'18:00'}],['dark',{wake:'12:00',dinner:'22:00',sleep:'23:59'}]]) await check(`O04 ${theme}: clock bounds, atomic validation, and real shared times`, async page => {
      await review(page,'day','meal','rest');
      for (const invalid of [{wake:'02:59',dinner:'11:59',sleep:'17:59'},{wake:'12:01',dinner:'22:01',sleep:''}]) {
        for (const [key,value] of Object.entries(invalid)) await put(page,key,value);
        const before = await snapshot(page);
        await submit(page);
        await assertErrors(page,['wake','dinner','sleep']);
        assert.deepEqual(await snapshot(page),before);
      }
      for (const [key,value] of Object.entries(accepted)) await put(page,key,value);
      await assertErrors(page,[]);
      assert.equal(await page.$eval('#onboardingTimeCount', n => n.hidden),true);
      await page.click(habit('hydrate'));
      await page.click(habit('hydrate'));
      await page.click('#onboardingEditAreas');
      await page.click('#onboardingContinue');
      for (const [key,value] of Object.entries(accepted)) assert.equal(await page.$eval(field(key), n => n.value),value);
      const before = await snapshot(page);
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key,value) {
          if (key !== 'favorable_onboarding_complete_v1') return set.call(this,key,value);
        };
      });
      await submit(page);
      assert.match(await text(page,'#onboardingError'), /Setup could not be verified/);
      assert.deepEqual(await snapshot(page),before);
      await page.reload({waitUntil:'load'});
      await submit(page);
      await expectHome(page);
      const committed = await state(page);
      assert.deepEqual(committed.ids,['daylight','dinner','hydrate','lunch','winddown']);
      assert.deepEqual(committed.custom,Object.fromEntries(Object.entries(accepted).map(([id,targetTime]) => [id,{params:{targetTime}}])));
      assert.equal(await page.evaluate(() => HABITS.find(h => h.id === 'dinner').context.end),parseInt(accepted.dinner,10)*60);
    }, {width:390,theme});

    await check('O05: water validates with clocks, keeps draft values, and never converts units', async page => {
      await review(page, 'day');
      assert.match(await text(page,'#onboardingScreen'), /Check once/);
      assert.equal(await text(page,'#onboardingWaterToggle'),'Track an amount instead');
      assert.equal(await page.$eval('#onboardingWaterFields', n => n.hidden),true);
      await page.click('#onboardingWaterToggle');
      assert.equal(await page.$eval(field('target'), n => n.labels[0].textContent),'Daily goal');
      assert.equal(await page.$eval(field('step'), n => n.labels[0].textContent),'Add per tap');
      await put(page,'target','0');
      await submit(page);
      await assertErrors(page,['wake','target','step']);
      await put(page,'wake','06:14');
      await put(page,'target','0.01');
      await put(page,'step','0.001');
      await submit(page);
      await assertErrors(page,['step']);
      await put(page,'step','0');
      await submit(page);
      await assertErrors(page,['step']);
      await put(page,'step','0.02');
      await submit(page);
      await assertErrors(page,['step']);
      await put(page,'target','');
      await submit(page);
      await assertErrors(page,['target']);
      await put(page,'target','20.25');
      await put(page,'step','3.75');
      for (const unit of ['mL','L','cups']) {
        await page.select(field('unit'),unit);
        assert.deepEqual(await page.$$eval('[data-onboarding-water-unit]', ns => ns.map(n => n.textContent)),[unit,unit]);
      }
      for (const hidden of [true,false,true,false]) {
        await page.click('#onboardingWaterToggle');
        assert.equal(await page.$eval('#onboardingWaterFields', n => n.hidden),hidden);
        assert.equal(await page.$eval(field('target'),n => n.value),'20.25');
        assert.equal(await page.$eval(field('step'),n => n.value),'3.75');
      }
      await page.reload({waitUntil:'load'});
      assert.equal(await page.$eval(field('unit'),n => n.value),'cups');
      await submit(page);
      await expectHome(page);
      const committed = await state(page);
      assert.deepEqual(committed.ids,['daylight','hydrate']);
      assert.deepEqual(committed.custom,{wake:{params:{targetTime:'06:14'}},hydrate:{measurement:'amount',target:20.25,step:3.75,unit:'cups'}});
      assert.equal(committed.draft,null);
    });

    await check('O05: software keyboard keeps the amount and inline error reachable', async page => {
      await review(page, 'day');
      await page.click(habit('daylight'));
      await page.click('#onboardingWaterToggle');
      await put(page,'target','2.25');
      await put(page,'step','10.01');
      await submit(page);
      await assertErrors(page,['step']);
      await page.evaluate(() => {
        Object.defineProperty(visualViewport,'height',{value:220,configurable:true});
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForSelector('#onboardingFinish',{hidden:true});
      await page.waitForFunction(() => {
        const input = document.getElementById('onboardingWaterStep');
        const error = document.querySelector('.first-run-field-error:not([hidden])');
        const pane = document.getElementById('onboardingBody').getBoundingClientRect();
        return input.getBoundingClientRect().top >= pane.top && error.getBoundingClientRect().bottom <= pane.bottom;
      }, {timeout:2500});
      await page.evaluate(() => {
        document.activeElement.blur();
        delete visualViewport.height;
        visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForSelector('#onboardingFinish',{visible:true});
    });

    for (const mode of ['water off','amount off','both blank']) await check(`O05: ${mode} never writes a water amount`, async page => {
      await review(page,'day','hygiene');
      await page.click(habit('daylight'));
      await page.click('#onboardingWaterToggle');
      await page.select(field('unit'),'L');
      if (mode !== 'both blank') {
        await put(page,'target','0');
        await put(page,'step','7.12');
        await submit(page);
        await assertErrors(page,['target']);
        if (mode === 'water off') await page.click(habit('hydrate'));
        else await page.click('#onboardingWaterToggle');
        await assertErrors(page,[]);
      }
      await submit(page);
      await expectHome(page);
      assert.deepEqual(await state(page),{ids:mode === 'water off' ? ['brush-teeth','floss'] : ['brush-teeth','floss','hydrate'],custom:null,draft:null,outcome:'finished'});
    });
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  if (!count) throw new Error('No matching tests');
  console.log(`${count-failures.length}/${count} review browser cases passed`);
  if (failures.length) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
