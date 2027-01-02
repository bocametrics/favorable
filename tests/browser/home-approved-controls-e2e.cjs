const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdirSync, readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');

const html = readFileSync(join(process.env.FAVORABLE_HTML_ROOT || join(__dirname, '../..'), 'index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const scope = '.cat-tab[data-cat="cat_abcdef12"]';
const manage = '#homeManageBtn';
const settled = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const active = page => page.evaluate(() => document.activeElement.id);
const total = page => page.$eval('#homeDailyTotal', el => ({
  label:el.getAttribute('aria-label'), text:el.innerText.trim().replace(/\s+/g, ' '), visible:el.checkVisibility(),
  ring:el.querySelector('[aria-hidden="true"]')?.getBoundingClientRect().width,
}));
const stored = page => page.evaluate(() => JSON.stringify([localStorage.getItem(STORAGE_KEY), localStorage.getItem(INSIGHT_STORAGE_KEY)]));
const tap = async (page, selector) => {
  const target = await page.waitForSelector(selector, { visible:true });
  await target.evaluate(node => node.scrollIntoView({ block:'center', behavior:'instant' }));
  const { x, y, width, height } = await target.boundingBox();
  assert.ok(y + height / 2 < await page.$eval('.app-dock', node => node.getBoundingClientRect().top), `dock leaves ${selector} tappable`);
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await target.dispose();
};

(async () => {
  const server = createServer((req, res) => {
    if (req.url === '/app') return res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' }).end(html);
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const shotDir = process.env.HOME_CONTROLS_SHOTS || process.env.WAVELENGTH_SHOT_DIR;
  if (shotDir) mkdirSync(shotDir, { recursive:true });
  let browser, failures = 0;
  try {
    browser = await launch({ executablePath:process.env.FAVORABLE_BROWSER || process.env.WAVELENGTH_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname, '../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    }), headless:true, protocolTimeout:15000, timeout:10000, args:['--no-sandbox'] });
    console.log(`${await browser.version()} HTML SHA-256 ${sha(html)}`);
    for (const [width, height] of [[320, 640], [390, 844]]) for (const theme of ['light', 'dark']) {
      const context = await browser.createBrowserContext();
      const errors = [];
      const check = async (name, fn) => {
        try { await fn(); console.log(`PASS ${width} ${theme} ${name}`); }
        catch (error) { failures++; console.error(`FAIL ${width} ${theme} ${name}: ${error.stack}`); }
      };
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(4000);
        page.setDefaultNavigationTimeout(20000);
        page.on('pageerror', error => errors.push(error.message));
        await page.setViewport({ width, height, isMobile:true, hasTouch:true });
        await page.emulateMediaFeatures([{ name:'prefers-reduced-motion', value:'reduce' }]);
        await page.setBypassServiceWorker(true);
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(origin + '/') ? request.continue() : request.abort());
        await page.evaluateOnNewDocument(() => {
          const RealDate = Date;
          const time = new RealDate(2026, 11, 27, 8, 20).getTime();
          window.Date = class extends RealDate {
            constructor(...args) { super(...(args.length ? args : [time])); }
            static now() { return time; }
          };
        });
        const response = await page.goto(`${origin}/app`, { waitUntil:'domcontentloaded' });
        assert.equal(sha(await response.buffer()), sha(html));
        await page.waitForSelector('#onboardingSkip', { visible:true });
        await page.click('#onboardingSkip');
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        await page.evaluate(theme => applyThemePreference(theme), theme);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
        await check('empty day hides the progress indicator and retains Friend greeting', async () => {
          assert.equal((await total(page)).visible, false, 'no visible 0/0 on a day with no denominator');
          assert.match(await page.$eval('#greeting', el => el.textContent), /Friend/);
          await page.click('#navInsights');
          assert.match(await page.$eval('#insightsView #dateLabel', el => el.innerText), /^Week \d+ · \d{4}$/i);
          await page.click('#navHome');
        });
        await page.evaluate(() => {
          const cat = 'cat_abcdef12';
          categoryState = addCategoryDefinition(categoryState, cat, 'LongUnbrokenCategoryName', 'star', DEFAULT_HABITS);
          const sample = (id, config = {}) => ({ ...ALL_HABITS.find(h => h.id === id),
            cat, days:[0,1,2,3,4,5,6], context:{ recommend:false }, ...config });
          ALL_HABITS = HABITS = [sample('floss', { text:'VeryLongUnbrokenHabitTitleForSmallScreens plus more words' }),
            sample('hydrate', { measurement:'amount', target:8, step:2, unit:'cups' }), sample('journal', { cat:'mind' }),
            sample('breakfast', { cat:'fuel' }), sample('brush-teeth'), sample('meditate'), sample('beach'), sample('dinner')];
          userOrder = HABITS.map(h => h.id);
          const now = new Date(), day = dateKey(now);
          state = { ...state, done:{ [day]:{ journal:true, 'brush-teeth':true } }, progress:{ [day]:{ hydrate:2 } } };
          firstName = normalizeFirstName('VeryLongUnbrokenFirstNameForSmallScreens');
          currentCat = 'all';
          saveState(); saveInsightHistory(now); renderCategoryTabs(); renderHabits(now);
        });
        await check('compact global total, scoped heading, and preserved row geometry', async () => {
          const allToday = await total(page);
          assert.deepEqual({ ...allToday, ring:undefined }, { label:'All today: 2 of 8 habits complete', text:'All today · 2/8', visible:true, ring:undefined });
          assert.ok(allToday.ring >= 12 && allToday.ring <= 28, `compact ring: ${allToday.ring}`);
          assert.equal(await page.$eval('.greeting', el => el.contains(document.querySelector('#homeDailyTotal'))), true);
          assert.equal(await page.$('#homeView #dateLabel, header #dateLabel'), null, 'ISO week is not in Home header');
          const ax = await page.createCDPSession();
          const { nodes } = await ax.send('Accessibility.getFullAXTree');
          assert.ok(nodes.some(node => !node.ignored && node.name?.value === allToday.label), 'global total is in the accessibility tree');
          await ax.detach();
          await page.click(scope);
          assert.deepEqual(await total(page), allToday, 'count stays global when filtered');
          assert.equal(await page.$eval('#homeDailyTotal', el => el.style.getPropertyValue('--home-progress')), '25%');
          const metrics = await page.evaluate(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
            const row = id => `.habit[data-id="${id}"]`;
            return { width:document.documentElement.scrollWidth, card:rect('#nextWaveCard'), heading:rect('#homeHabitsHeading'),
              manage:rect('#homeManageBtn'), greeting:rect('#greeting'), total:rect('#homeDailyTotal'),
              headingText:document.querySelector('.section-title-copy').innerText.replace(/\s+/g, ' '),
              dock:rect('.app-dock'), dockPosition:getComputedStyle(document.querySelector('.app-dock')).position,
              rows:['floss','hydrate','brush-teeth'].map(id => ['',' .habit-icon',' .checkbox',' .habit-name'].map(suffix => rect(row(id) + suffix))),
              plus:rect(`${row('hydrate')} .progress-plus`), minus:rect(`${row('hydrate')} .progress-minus`),
              passive:document.querySelector(`${row('hydrate')} .checkbox`).getAttribute('aria-hidden'),
              chip:document.querySelector(`${row('hydrate')} .progress-chip`).innerText,
              bar:document.querySelector(`${row('hydrate')} [role=progressbar]`).getAttribute('aria-valuenow') };
          });
          assert.equal(metrics.width, width);
          assert.match(metrics.headingText, /LongUnbrokenCategoryName\s*·\s*1\/6/i);
          assert.ok(metrics.heading.right <= metrics.manage.left && metrics.manage.right <= width && metrics.manage.height >= 44);
          assert.ok(metrics.greeting.right <= width && metrics.total.right <= width);
          assert.equal(metrics.dockPosition, 'fixed');
          assert.equal(metrics.dock.bottom, height);
          for (const [row, icon, circle, name] of metrics.rows) {
            assert.ok(Math.abs(row.left - metrics.card.left) <= 1 && Math.abs(row.right - metrics.card.right) <= 1);
            assert.ok(icon.right <= circle.left && circle.right <= name.left);
          }
          assert.ok(metrics.plus.bottom <= metrics.minus.top && Math.abs(metrics.plus.left - metrics.minus.left) <= 1);
          assert.ok(metrics.plus.left > metrics.rows[1][3].left && metrics.plus.right < metrics.rows[1][0].right);
          assert.equal(metrics.passive, 'true');
          assert.match(metrics.chip, /2\s*\/\s*8.*cups/);
          assert.equal(metrics.bar, '2');
          if (shotDir) {
            await page.waitForSelector('.toast.show', { hidden:true });
            await page.evaluate(() => window.scrollTo({ top:0, behavior:'instant' }));
            await settled(page);
            await page.screenshot({ path:join(shotDir, `${width}-${theme}-home.png`) });
          }
        });
        await check('check-once gestures toggle once, and only the measured stepper changes progress', async () => {
          const checkRow = '.habit[data-id="floss"]';
          const measuredRow = '.habit[data-id="hydrate"]';
          await tap(page, `${checkRow} .checkbox`);
          assert.equal(await page.$eval(`${checkRow} .checkbox`, el => el.getAttribute('aria-checked')), 'true');
          assert.equal((await total(page)).text, 'All today · 3/8');
          await tap(page, `${checkRow} .habit-icon`);
          assert.equal(await page.$eval(`${checkRow} .checkbox`, el => el.getAttribute('aria-checked')), 'false');
          const before = await stored(page);
          await tap(page, `${measuredRow} .checkbox`);
          await tap(page, `${measuredRow} .habit-icon`);
          assert.equal(await stored(page), before, 'measured indicator and row are passive');
          const value = () => page.$eval(`${measuredRow} [role=progressbar]`, el => el.getAttribute('aria-valuenow'));
          await tap(page, `${measuredRow} .progress-plus`);
          assert.equal(await value(), '4');
          assert.equal((await total(page)).text, 'All today · 2/8', 'partial measured progress is not a completed habit');
          await tap(page, `${measuredRow} .progress-minus`);
          assert.equal(await value(), '2');
        });
        await check('one labeled Manage opens real routes and restores scope, focus and scroll', async () => {
          const control = await page.$(manage);
          assert.ok(control, 'single labeled Home Manage entry is missing');
          assert.equal(await control.evaluate(el => el.textContent.trim()), 'Manage');
          await page.click(scope);
          const before = await stored(page);
          await control.evaluate(el => el.scrollIntoView({ block:'center', behavior:'instant' }));
          await settled(page);
          const position = () => page.evaluate(() => [window.scrollY, document.querySelector('#categoryTabRail').scrollLeft]);
          const start = await position();
          assert.ok(start[0] > 0 && start[1] > 0, 'exercise vertical and horizontal scroll restoration');
          const restored = async () => {
            await page.waitForFunction(() => !document.documentElement.dataset.managementOpen && !document.querySelector('#homeManageDialog').open);
            await settled(page);
            assert.equal(await active(page), 'homeManageBtn');
            assert.equal(await page.$eval('.cat-tab.active', el => el.dataset.cat), 'cat_abcdef12');
            assert.deepEqual(await position(), start, 'returns to the same scroll and filter rail');
            assert.equal(await stored(page), before, 'navigation does not log or erase progress');
          };
          for (const [action, destination, back, openKey, closeKey] of [
            ['manageBtn','manageCategoryView','manageCategoryBack','Enter','Enter'],
            ['manageCategoriesBtn','categoriesView','categoriesBack','Space','Escape'],
            ['manageCategoriesBtn','categoriesView','categoriesBack','Enter','BrowserBack'],
          ]) {
            await control.focus();
            await page.keyboard.press(openKey);
            await page.waitForSelector('#homeManageDialog[open]');
            assert.equal(await active(page), 'manageBtn');
            assert.deepEqual(await page.$$eval('#homeManageDialog button', els => els.map(el => el.innerText.trim())), ['Manage habits','Manage routines','Cancel']);
            if (shotDir && action === 'manageBtn') await page.screenshot({ path:join(shotDir, `${width}-${theme}-manage.png`) });
            if (action !== 'manageBtn') await page.keyboard.press('Tab');
            assert.equal(await active(page), action);
            await page.keyboard.press('Enter');
            await page.waitForSelector(`#${destination}:not([hidden])`, { visible:true });
            assert.equal(await active(page), back, 'destination focuses its real Back button');
            if (action === 'manageBtn') {
              assert.match(await page.$eval('#manageCategoryHeading', el => el.textContent), /LongUnbrokenCategoryName/);
              assert.equal(await page.$('#manageCategoryList [data-habit-id="journal"]'), null, 'current selection is carried');
            } else assert.equal(await page.$eval('#categoriesHeading', el => el.textContent), 'Routines');
            if (closeKey === 'BrowserBack') await page.goBack();
            else await page.keyboard.press(closeKey);
            await restored();
          }
          await control.focus();
          await page.keyboard.press('Enter');
          await page.keyboard.press('Escape');
          await restored();
          await control.focus();
          await page.keyboard.press('Enter');
          await page.mouse.click(4, 4);
          await restored();
        });
        assert.deepEqual(errors, [], 'no uncaught browser errors');
      } catch (error) {
        failures++;
        console.error(`FAIL ${width} ${theme} setup: ${error.stack}`);
      } finally { await context.close(); }
    }
  } finally {
    try { await browser?.close(); }
    finally {
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    }
  }
  process.exitCode = failures ? 1 : 0;
})().catch(error => { console.error(error); process.exitCode = 1; });
