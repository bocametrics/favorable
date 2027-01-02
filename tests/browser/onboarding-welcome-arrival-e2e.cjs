'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createHash } = require('node:crypto');
const puppeteer = require(process.env.FAVORABLE_PUPPETEER || 'puppeteer-core');
const root = path.resolve(process.env.FAVORABLE_HTML_ROOT || path.join(__dirname, '../..'));
const source = fs.readFileSync(path.join(root, 'index.html'));
const sourceHash = createHash('sha256').update(source).digest('hex');
const server = http.createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }).end(source);
});
const themes = process.env.WAVELENGTH_THEME ? [process.env.WAVELENGTH_THEME] : ['light','dark'];
const cases = {
  async example({page, snapshot}) {
    const before = await snapshot();
    assert.deepEqual(before, {external:[], writes:[], permissions:[], local:{}, session:{}});
    assert.equal(await page.$eval('#app', n => n.getClientRects().length), 0);
    assert.match(await page.$eval('#onboardingScreen', n => n.innerText), /Step 1 of 2/i);
    assert.equal(await page.$eval('#firstRunBrand .logo-label', n => n.textContent), 'Favorable');
    assert.equal(await page.$eval('#onboardingContinue', n => n.disabled), true);
    assert.equal(await page.$$eval('[data-onboarding-area][aria-pressed="false"]', nodes => nodes.length), 6);
    await page.click('#onboardingExampleToggle');
    for (let i = 0; i < 2; i++) {
      assert.match(await page.$eval('#onboardingExample', n => n.innerText), /Example[\s\S]*Breakfast/);
      await page.click('#onboardingExampleDone');
      assert.match(await page.$eval('#onboardingExample', n => n.innerText), /Brush teeth[\s\S]*Suggested because you finished breakfast\./);
      await page.click('#onboardingExampleRetry');
    }
    await page.click('#onboardingExampleClose');
    assert.equal(await page.$eval('#onboardingExample', n => n.hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'onboardingExampleToggle');
    await page.click('#onboardingBackupToggle');
    assert.match(await page.$eval('#onboardingBackup', n => n.innerText), /Export[\s\S]*Settings[\s\S]*Import backup[\s\S]*review/i);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'onboardingSkip');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'onboardingBackupToggle');
    assert.deepEqual(await snapshot(), before, 'optional example and backup help must not touch storage, tracking or permissions');
  },
  async skip({page, snapshot, navigate}) {
    assert.equal(await page.$eval('#onboardingSkip', n => n.textContent), 'Start with no habits');
    for (const id of ['meal','rest']) await page.click(`[data-onboarding-area="${id}"]`);
    assert.equal(await page.$eval('#onboardingContinue', n => n.textContent), 'Review 3 suggested habits');
    await page.click('#onboardingContinue');
    await page.click('#onboardingEditAreas');
    const before = await snapshot();
    await page.click('#onboardingSkip');
    assert.equal(await page.$eval('#onboardingDiscardDialog', n => n.open), true);
    await page.click('#onboardingDiscardKeep');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'onboardingSkip');
    assert.deepEqual(await snapshot(), before);
    await navigate();
    assert.equal(await page.$$eval('[data-onboarding-area][aria-pressed="true"]', nodes => nodes.length), 2);
    await page.click('#onboardingSkip');
    await page.click('#onboardingDiscardConfirm');
    await assertEmptyHome(page);
  },
  async areaDraft({page}) {
    const area = '[data-onboarding-area="hygiene"]';
    await page.click(area);
    await page.click('#onboardingContinue');
    await page.click('[data-onboarding-habit="floss"]');
    await page.click('#onboardingEditAreas');
    await page.click(area);
    assert.equal(await page.$eval('#onboardingContinue', n => n.disabled), true);
    await page.click(area);
    await page.click('#onboardingContinue');
    assert.deepEqual(await page.$$eval('[data-onboarding-habit]:checked', nodes => nodes.map(n => n.dataset.onboardingHabit)), ['brush-teeth']);
  },
  async empty({page}) {
    await page.click('#onboardingSkip');
    await assertEmptyHome(page);
    await page.click('#homeAddHabit');
    assert.equal(await page.$eval('#browseHabitsHeading', n => n.textContent), 'Browse habits to add');
    await page.click('[data-library-habit="brush-teeth"]');
    await page.click('#confirmLibraryHabit');
    await page.waitForFunction(() => document.getElementById('addHabitView').hidden && HABITS.some(h => h.id === 'brush-teeth'));
  },
  async replay({page, snapshot}) {
    await page.click('#onboardingSkip');
    await assertEmptyHome(page);
    const before = await snapshot();
    await page.click('#homeChooseStarterHabits');
    assert.equal(await page.$eval('#starterReplayDialog', n => n.open), true);
    await page.click('[data-replay-area="hygiene"]');
    await page.click('#starterReplayCancel');
    assert.deepEqual(await snapshot(), before);
  },
  async privacy({page, external}) {
    await page.click('[data-onboarding-area="move"]');
    await page.click('#onboardingContinue');
    await page.click('#onboardingFinish');
    await page.waitForSelector('#starterWeatherOffer', {visible:true, timeout:3000});
    assert.equal(await page.evaluate(() => document.activeElement.id), 'greeting');
    assert.equal(await page.evaluate(() => Boolean(document.getElementById('habitList').compareDocumentPosition(document.getElementById('starterWeatherOffer')) & Node.DOCUMENT_POSITION_FOLLOWING)), true, 'conditions offer belongs below the first actionable list');
    assert.match(await page.$eval('#toast', n => n.textContent), /1 habit added\./);
    assert.match(await page.$eval('#starterWeatherOffer p', n => n.textContent), /coordinates to Open-Meteo for weather and air quality/);
    assert.deepEqual(await page.evaluate(() => window.qaPermissions), []);
    assert.deepEqual(external, []);
    await page.click('#starterWeatherSettings');
    await page.waitForFunction(() => document.activeElement.id === 'starterWeatherHeading');
    assert.deepEqual(await page.evaluate(() => window.qaPermissions), []);
    assert.deepEqual(external, []);
    await page.click('#navHome');
    await page.click('#starterWeatherLater');
    assert.equal(await page.$('#starterWeatherOffer'), null);
    assert.equal(await page.evaluate(() => localStorage.getItem('favorable_local_conditions_v1')), 'off');
    assert.deepEqual(await page.evaluate(() => window.qaPermissions), []);
    assert.deepEqual(external, []);
    await page.click('#navSettings');
    if (!await page.$eval('#starterWeatherSettings', n=>n.open)) await page.click('#starterWeatherSettings > summary');
    await page.waitForSelector('#starterWeatherSettings .settings-row-body > p', {visible:true});
    assert.match(await page.$eval('#starterWeatherSettings .settings-row-body > p', n => n.textContent), /coordinates to Open-Meteo for weather and air quality/);
    await page.click('#starterWeatherToggle');
    await page.waitForFunction(() => /Location is unavailable/.test(document.querySelector('#starterWeatherStatus').textContent));
    assert.ok((await page.evaluate(() => window.qaPermissions)).includes('position'));
    assert.equal(await page.evaluate(() => localStorage.getItem('favorable_local_conditions_v1')), 'off');
    assert.deepEqual(external, []);
  },
};

async function assertEmptyHome(page) {
  await page.waitForSelector('#homeAddHabit', {visible:true, timeout:3000});
  assert.equal(await page.evaluate(() => document.activeElement.id), 'greeting');
  const text = await page.$eval('#homeView', n => n.innerText);
  assert.match(text, /Start with one habit/);
  assert.match(text, /Add a habit/);
  assert.match(text, /Choose starter habits/);
  assert.doesNotMatch(await page.$eval('#toast', n => n.textContent), /Setup complete/i);
  assert.deepEqual(await page.evaluate(() => HABITS.map(h => h.id)), []);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('favorable_onboarding_complete_v1')).outcome), 'skipped');
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const evidence = {sourceHash, cases:[]};
  let browser;
  try {
    browser = await puppeteer.launch({executablePath:process.env.FAVORABLE_CHROME || process.env.WAVELENGTH_BROWSER || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true, pipe:true, args:process.platform === 'linux' ? ['--no-sandbox'] : []});
    for (const theme of themes) for (const width of [320,390]) for (const [name, run] of Object.entries(cases)) {
      if (process.env.FAVORABLE_CASE_FILTER && !name.includes(process.env.FAVORABLE_CASE_FILTER)) continue;
      const browserContext = await browser.createBrowserContext();
      const errors = [], external = [];
      try {
        const page = await browserContext.newPage();
        page.setDefaultTimeout(3500);
        await page.setBypassServiceWorker(true);
        await page.setViewport({width,height:width === 320 ? 568 : 844,isMobile:true,hasTouch:true});
        await page.emulateMediaFeatures([{name:'prefers-color-scheme',value:theme}]);
        await page.setRequestInterception(true);
        page.on('request', request => {
          if (request.url().startsWith(`${origin}/`) || request.url().startsWith('data:')) return request.continue();
          external.push(request.url()); return request.abort();
        });
        page.on('pageerror', error => errors.push(String(error)));
        await page.evaluateOnNewDocument(() => {
          window.qaPermissions = [];
          window.qaWrites = [];
          for (const method of ['setItem','removeItem','clear']) {
            const original = Storage.prototype[method];
            Storage.prototype[method] = function(...args) { window.qaWrites.push([method,...args]); return original.apply(this,args); };
          }
          Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {value:(_ok, fail) => { window.qaPermissions.push('position'); fail({code:1,PERMISSION_DENIED:1}); }});
          Object.defineProperty(navigator.permissions, 'query', {value:async () => {window.qaPermissions.push('query'); return {state:'prompt'};}});
        });
        async function navigate() {
          const response = await page.goto(`${origin}/`, {waitUntil:'load'});
          assert.equal(createHash('sha256').update(await response.buffer()).digest('hex'), sourceHash);
        }
        async function snapshot() {
          return { external:[...external], ...await page.evaluate(() => ({ writes:window.qaWrites, permissions:window.qaPermissions, local:{...localStorage}, session:{...sessionStorage} })) };
        }
        await navigate();
        assert.equal(await page.$eval('html', n => n.dataset.theme), theme);
        assert.equal(await page.$eval('html', n => n.scrollWidth), width);
        await run({page, snapshot, navigate, external});
        assert.deepEqual(errors, []);
        evidence.cases.push({theme,width,name,pass:true});
      } catch (error) { evidence.cases.push({theme,width,name,pass:false,error:String(error.stack)}); }
      finally { await browserContext.close(); }
    }
  } finally { if (browser) await browser.close(); server.close(); }
  console.log(JSON.stringify(evidence,null,2));
  if (evidence.cases.some(c => !c.pass)) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
