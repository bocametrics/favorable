const assert = require('node:assert/strict');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');

const root = join(__dirname, '../..');
const html = readFileSync(join(process.env.FAVORABLE_HTML_ROOT || root, 'index.html'));
const day = '2026-12-27';
const click = (page, selector) => page.evaluate(selector => {
  const button = document.querySelector(selector);
  if (!button || button.hidden || button.disabled || !button.getClientRects().length) throw Error(`Missing active control ${selector}`);
  button.click();
}, selector);
const inspect = page => page.evaluate(() => ({
  tracking:localStorage.getItem(STORAGE_KEY), insights:localStorage.getItem(INSIGHT_STORAGE_KEY),
  journal:localStorage.getItem(IMPORT_JOURNAL_KEY), liveTracking:JSON.stringify(state), liveHistory:JSON.stringify(insightHistory),
  conflict:nextUpStorageConflict, toast:document.getElementById('toast').textContent,
  writes:window.probe.writes.slice(), widget:window.probe.widget.slice(), faults:window.probe.faults,
}));
const durable = ({tracking, insights, journal}) => ({tracking, insights, journal});
const capture = page => page.evaluate(() => {
  window.probe.writes.length = 0;
  window.probe.widget.length = 0;
  window.WavelengthNative = {isNative:true, widgets:{publish(snapshot) { window.probe.widget.push(snapshot.progress.completed); }}};
});
const weather = page => page.evaluate(() => {
  const now = new Date();
  HABITS = HABITS.map(h => ({ ...h, context:h.id === 'sunscreen'
    ? {start:390, idealStart:480, end:1140, setting:'outdoor', daylight:'required', duration:2, cueEffect:'favor'}
    : {recommend:false} }));
  rhythmWeatherData = {uv:7, aqi:40, isDay:true, sunrise:'7:00 AM', sunset:'6:00 PM', weatherObservedAt:now.getTime(), aqiObservedAt:now.getTime()};
  rhythmWeatherReadyGeneration = rhythmWeatherGeneration;
});
const navigate = async page => {
  await click(page, '#navInsights');
  await click(page, '#navSettings');
  await click(page, '#navHome');
  const routine = await page.evaluate(() => document.querySelector('.cat-tab:not(.active)').dataset.cat);
  await click(page, `.cat-tab[data-cat="${routine}"]`);
  assert.equal(await page.evaluate(() => document.querySelector('.cat-tab.active').dataset.cat), routine);
  await click(page, '.cat-tab[data-cat="all"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.activeView), 'home');
};
const releaseEvents = page => page.evaluate(() => {
  window.probe.defer = false;
  for (const event of window.probe.events.splice(0)) {
    dispatchEvent(new StorageEvent('storage', {...event, storageArea:localStorage}));
  }
});
const waitForPeerEvent = (page, domain) => page.waitForFunction(domain => window.probe.events.some(event =>
  event.key === (domain === 'tracking' ? STORAGE_KEY : INSIGHT_STORAGE_KEY)), {timeout:3500}, domain);

(async () => {
  const server = createServer((req, res) => {
    if (req.url === '/app') return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'}).end(html);
    res.writeHead(204).end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/app`;
  const profile = mkdtempSync(join(process.env.TMPDIR || require('node:os').tmpdir(), 'fr-'));
  const executablePath = process.env.FAVORABLE_BROWSER || process.env.WAVELENGTH_BROWSER || computeExecutablePath({
    cacheDir:join(root, 'node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
  });
  let browser, passed = 0, failures = 0;
  try {
    browser = await launch({executablePath, userDataDir:profile, headless:true, pipe:true, args:['--no-sandbox'], defaultViewport:{width:390,height:844}});
    for (const theme of ['light','dark']) {
      const test = async (name, run) => {
        if (process.env.RENDER_PROGRESS_CASE && !name.includes(process.env.RENDER_PROGRESS_CASE)) return;
        const context = await browser.createBrowserContext();
        const errors = [];
        const open = async (defer = false) => {
          const page = await context.newPage();
          page.on('pageerror', error => errors.push(error.message));
          await page.evaluateOnNewDocument(({theme, defer}) => {
            const RealDate = Date;
            window.testClock = new RealDate(2026, 11, 27, 10, 30).getTime();
            window.Date = class extends RealDate {
              constructor(...args) { super(...(args.length ? args : [window.testClock])); }
              static now() { return window.testClock; }
            };
            navigator.serviceWorker.register = async () => {};
            if (!localStorage.getItem('wavelength_theme')) {
              localStorage.setItem('wavelength_theme', theme);
              localStorage.setItem('wavelength_wpb_habits', JSON.stringify({hydrate:{measurement:'amount', target:8, step:2, unit:'cups'}}));
            }
            window.probe = {defer, events:[], writes:[], widget:[], faults:0, readFault:null};
            addEventListener('storage', event => {
              if (!window.probe.defer) return;
              const {key, oldValue, newValue} = event;
              window.probe.events.push({key, oldValue, newValue});
              event.stopImmediatePropagation();
            }, true);
            const {getItem, setItem, removeItem} = Storage.prototype;
            const protectedKeys = ['wavelength_wpb','wavelength_insights_v1','wavelength_import_journal_v1'];
            Storage.prototype.getItem = function(key) {
              if (key === window.probe.readFault) { window.probe.faults++; throw new Error(`Unreadable: ${key}`); }
              return getItem.call(this,key);
            };
            Storage.prototype.setItem = function(key, value) {
              if (protectedKeys.includes(key)) window.probe.writes.push(`set:${key}`);
              return setItem.call(this,key,value);
            };
            Storage.prototype.removeItem = function(key) {
              if (protectedKeys.includes(key)) window.probe.writes.push(`remove:${key}`);
              return removeItem.call(this,key);
            };
          }, {theme, defer});
          const response = await page.goto(url);
          assert.equal(response.status(), 200);
          assert.ok((await response.buffer()).equals(html), 'browser received exact local candidate bytes');
          await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker' && document.querySelector('.habit[data-id="journal"]'));
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
          return page;
        };
        try {
          await run(open);
          assert.deepEqual(errors, [], 'no browser runtime errors');
          console.log(`PASS ${theme} ${name}`); passed++;
        } catch (error) {
          console.error(`FAIL ${theme} ${name}: ${error.stack}`); failures++;
        } finally { await context.close(); }
      };
      for (const when of ['before', 'after']) await test(`ordinary navigation preserves peer checkoff and measured progress ${when} storage event`, async open => {
        const peer = await open();
        const stale = await open(true);
        const before = await inspect(stale);
        await click(peer, '.habit[data-id="journal"] .habit-toggle');
        await click(peer, '.habit[data-id="hydrate"] .progress-plus');
        const saved = await inspect(peer);
        assert.equal(JSON.parse(saved.tracking).done[day].journal, true);
        assert.ok(JSON.parse(saved.tracking).progress[day].hydrate > 0);
        assert.ok(JSON.parse(saved.insights).days[day].completions.journal);
        await waitForPeerEvent(stale, 'tracking');
        if (when === 'after') await releaseEvents(stale);
        assert.equal((await inspect(stale)).conflict, when === 'after');
        await capture(stale);
        await navigate(stale);
        const after = await inspect(stale);
        assert.deepEqual(durable(after), durable(saved), 'ordinary route/filter renders must not erase peer progress or completion evidence');
        assert.deepEqual(after.writes, [], 'ordinary stale renders never attempt a protected write');
        assert.deepEqual(after.widget, [], 'do not publish stale widget progress');
        assert.equal(after.liveTracking, before.liveTracking, 'navigation does not merge peer marks into a stale tab');
        assert.doesNotMatch(after.toast, /Reload Favorable/);
        await click(stale, '.habit[data-id="journal"] .habit-toggle');
        assert.match((await inspect(stale)).toast, /Reload Favorable/, 'explicit stale mutation calls for reload');
        assert.deepEqual(durable(await inspect(stale)), durable(saved));
        await stale.reload();
        await stale.waitForFunction(() => state.done[dateKey(new Date())]?.journal === true && state.progress[dateKey(new Date())]?.hydrate > 0);
      });
      await test('history-only peer evidence survives stale exposure and focus, while current exposure persists', async open => {
        const peer = await open();
        await click(peer, '#navInsights');
        await weather(peer);
        await capture(peer);
        await click(peer, '#navHome');
        assert.equal(await peer.evaluate(() => document.querySelector('#nextWaveAction').dataset.habitId), 'sunscreen');
        const exposed = await inspect(peer);
        assert.deepEqual(exposed.writes, ['set:wavelength_insights_v1'], 'fresh exposure should still persist one history update');
        assert.ok(exposed.widget.length > 0, 'current snapshot can still publish');
        const stale = await open(true);
        await weather(stale);
        await capture(stale);
        await click(stale, '#navSettings');
        await click(stale, '#navHome');
        const before = await inspect(stale);
        assert.ok(JSON.parse(before.liveHistory).days[day].recommendations.some(row => row.habitId === 'sunscreen' && !row.viewedAt));
        await peer.evaluate(() => window.testClock += 60000);
        await click(peer, '#nextWaveAction');
        const saved = await inspect(peer);
        const record = JSON.parse(saved.insights).days[day].recommendations.find(row => row.habitId === 'sunscreen');
        assert.ok(record.viewedAt > record.shownAt, 'peer actually recorded the view');
        assert.equal(saved.tracking, before.tracking, 'peer changed history only');
        await waitForPeerEvent(stale, 'insights');
        await capture(stale);
        await stale.evaluate(() => window.testClock += 30000);
        assert.equal(await stale.evaluate(() => document.querySelector('#nextWaveAction').dataset.habitId), 'sunscreen');
        await click(stale, '#nextWaveAction');
        let after = await inspect(stale);
        assert.equal(after.conflict, false, 'focus and its rerender occurred before the event handler ran');
        assert.deepEqual(durable(after), durable(saved), 'stale evidence exposure/focus must preserve the history-only peer update');
        assert.deepEqual(before.writes, [], 'an identical exposure does not attempt a write');
        assert.deepEqual(after.writes, []);
        assert.deepEqual(after.widget, []);
        assert.equal(after.liveHistory, before.liveHistory);
        await releaseEvents(stale);
        await navigate(stale);
        after = await inspect(stale);
        assert.equal(after.conflict, true);
        assert.deepEqual(durable(after), durable(saved));
        assert.deepEqual(after.writes, []);
        assert.deepEqual(after.widget, []);
        assert.doesNotMatch(after.toast, /Reload Favorable/);
      });
      for (const key of ['wavelength_wpb','wavelength_insights_v1','wavelength_import_journal_v1', null]) await test(`ordinary render fails closed with ${key ? `unreadable ${key}` : 'pending journal'}`, async open => {
        const page = await open();
        const peer = await open();
        if (!key) await peer.evaluate(() => localStorage.setItem(IMPORT_JOURNAL_KEY, JSON.stringify({previous:[[STORAGE_KEY,localStorage.getItem(STORAGE_KEY)]]})));
        await click(page, '#navSettings');
        const before = await inspect(peer);
        await weather(page);
        await capture(page);
        await page.evaluate(key => window.probe.readFault = key, key);
        try { await navigate(page); }
        finally { await page.evaluate(() => window.probe.readFault = null); }
        const after = await inspect(page);
        assert.deepEqual(durable(after), durable(before), 'unavailable storage or recovery must never be overwritten by rendering');
        assert.deepEqual(after.writes, [], 'no attempted write, including a write whose bytes would be identical');
        assert.deepEqual(after.widget, []);
        if (key) assert.ok(after.faults > 0, 'failed read was exercised');
        assert.doesNotMatch(after.toast, /Reload Favorable/, 'passive render must not tell the user to reload');
      });
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
    rmSync(profile, {recursive:true, force:true});
  }
  console.log(`Render progress integrity: ${passed} passed, ${failures} failed`);
  if (failures || !passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
