const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');

const html = readFileSync(join(process.env.FAVORABLE_HTML_ROOT || join(__dirname, '../..'), 'index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const view = (page, id) => page.waitForFunction(id => {
  const element = document.getElementById(id);
  const { managementView } = document.documentElement.dataset;
  return !element.hidden && !element.inert && (element.classList.contains('management-view') ? managementView === id : !managementView);
}, {}, id);
const text = (page, selector) => page.evaluate(selector => document.querySelector(selector)?.innerText.trim() ?? null, selector);
const buttons = (page, selector) => page.evaluate(selector => Array.from(document.querySelectorAll(`${selector} button`))
  .filter(button => button.checkVisibility()).map(button => button.innerText.trim()), selector);
const click = async (page, selector) => {
  const button = await page.waitForSelector(selector, { visible:true });
  await button.evaluate(node => node.scrollIntoView({ block:'center' }));
  await button.click();
  await button.dispose();
};
const action = (container, label) => `${container} ::-p-aria([name="${label}"][role="button"])`;
const back = async (page, id, target) => { await click(page, `#${id}`); await view(page, target); };
const manageEmpty = (page, expected) => text(page, '#manageCategoryList .management-empty').then(actual => assert.equal(actual, expected));
const manageActions = (page, expected) => buttons(page, '#manageHabitLifecycleActions').then(actual => assert.deepEqual(actual, expected));
const homeActions = (page, expected) => buttons(page, '#homeView .habit-lifecycle-actions').then(actual => assert.deepEqual(actual, expected));
const openManage = async page => { await click(page, '#homeManageBtn'); await click(page, '#manageBtn'); await view(page, 'manageCategoryView'); };
const tab = (page, category) => click(page, `.cat-tab[data-cat="${category}"]`);
const openEveningLibrary = async page => {
  await tab(page, 'evening');
  await click(page, '#homeAddHabit');
  await view(page, 'addHabitView');
  await click(page, '#seeAllLibraryHabits');
  await click(page, '[data-library-habit="brush-teeth"]');
  await back(page, 'confirmLibraryHabit', 'homeView');
};

(async () => {
  const server = createServer((req, res) => {
    if (req.url.startsWith('/app')) return res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' }).end(html);
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/app`;
  let browser, passed = 0, failed = 0;
  try {
    const executablePath = process.env.FAVORABLE_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname, '../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    });
    browser = await launch({ executablePath, headless:true, pipe:true, args:['--no-sandbox'],
      defaultViewport:{ width:390, height:844, isMobile:true, hasTouch:true } });
    console.log(`${await browser.version()} 390×844, HTML SHA-256 ${sha(html)}`);
    for (const theme of ['light', 'dark']) {
      const run = async (name, test) => {
        if (process.env.EMPTY_CASE && !name.includes(process.env.EMPTY_CASE)) return;
        const context = await browser.createBrowserContext();
        try {
          const errors = [];
          const page = await context.newPage();
          page.setDefaultTimeout(10000);
          page.on('pageerror', error => errors.push(error.message));
          await page.evaluateOnNewDocument(() => {
            const RealDate = Date;
            const time = new RealDate(2026,11,27,10,30).getTime(); // Sunday
            window.Date = class extends RealDate {
              constructor(...args) { super(...(args.length ? args : [time])); }
              static now() { return time; }
            };
          });
          await page.setBypassServiceWorker(true);
          await page.setRequestInterception(true);
          page.on('request', request => request.url().startsWith(new URL(url).origin + '/') ? request.continue() : request.abort());
          const response = await page.goto(url, { waitUntil:'domcontentloaded' });
          assert.equal(sha(await response.buffer()), sha(html));
          await click(page, '#onboardingSkip');
          await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
          await page.evaluate(theme => applyThemePreference(theme), theme);
          assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
          await test(page);
          assert.deepEqual(errors, [], 'uncaught browser errors');
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'no horizontal overflow');
          console.log(`PASS ${theme} ${name}`); passed++;
        } catch (error) {
          console.error(`FAIL ${theme} ${name}: ${error.stack}`); failed++;
        } finally { await context.close(); }
      };

      await run('new profile: All has usable guidance and no archive affordance', async page => {
        assert.equal(await text(page, '#homeView .management-empty'), 'Start with one habit.');
        await openManage(page);
        await manageEmpty(page, 'No habits yet.\n\nCreate a habit or choose one from the library.');
        await manageActions(page, ['Add a habit']);
        await click(page, '#manageAddHabit');
        await view(page, 'addHabitView');
        assert.equal(await text(page, '#addHabitHeading'), 'Add a habit');
        assert.ok(await text(page, '#addHabitCreate'));
        assert.ok(await text(page, '[data-library-habit="brush-teeth"]'), 'never-added item remains browseable');
        await back(page, 'addHabitBack', 'manageCategoryView');
        await back(page, 'manageCategoryBack', 'homeView');
        await homeActions(page, ['Add a habit', 'Choose starter habits']);
      });

      await run('new profile: Home never offers an empty archive', async page => {
        await homeActions(page, ['Add a habit', 'Choose starter habits']);
      });

      await run('empty Morning without active habits elsewhere: scoped Add only', async page => {
        await tab(page, 'morning');
        await openManage(page);
        await manageEmpty(page, 'No habits in Morning yet.');
        await manageActions(page, ['Add a habit']);
        await click(page, '#manageAddHabit');
        await view(page, 'addHabitView');
        assert.equal(await text(page, '#libraryFilter'), 'Morning habits');
        await back(page, 'addHabitBack', 'manageCategoryView');
        assert.equal(await text(page, '#manageCategoryHeading'), 'Manage Morning');
      });

      await run('empty Morning with active habits elsewhere: View all then Back preserves scope', async page => {
        await openEveningLibrary(page);
        await tab(page, 'morning');
        await openManage(page);
        assert.ok((await buttons(page, '#manageHabitLifecycleActions')).includes('View all habits'), 'offers a route to the active habits');
        await manageEmpty(page, 'No habits in Morning yet.');
        await manageActions(page, ['Add a habit', 'View all habits']);
        await click(page, action('#manageHabitLifecycleActions', 'View all habits'));
        assert.equal(await text(page, '#manageCategoryHeading'), 'Manage habits');
        assert.match(await text(page, '#manageCategoryList'), /Brush teeth[\s\S]*Evening/);
        await back(page, 'manageCategoryBack', 'manageCategoryView');
        await page.waitForFunction(() => document.getElementById('manageCategoryHeading').innerText === 'Manage Morning');
        assert.equal(await page.evaluate(() => document.activeElement.innerText), 'View all habits');
        await page.goForward({ waitUntil:'domcontentloaded' });
        assert.equal(await text(page, '#manageCategoryHeading'), 'Manage habits');
        await page.goBack({ waitUntil:'domcontentloaded' });
        assert.equal(await text(page, '#manageCategoryHeading'), 'Manage Morning');
        await back(page, 'manageCategoryBack', 'homeView');
        assert.equal(await page.evaluate(() => document.querySelector('.cat-tab.active').dataset.cat), 'morning');
      });

      await run('scheduled-off Sunday: Home is not empty and Manage retains the habit', async page => {
        await openEveningLibrary(page);
        await page.evaluate(() => saveCustomHabits({ ...loadCustomHabits(), 'brush-teeth':{ days:[1] } }));
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        assert.equal(await text(page, '#homeView .habit-empty'), 'No habits scheduled today.');
        await homeActions(page, ['Add a habit']);
        await openManage(page);
        assert.match(await text(page, '#manageCategoryList'), /Brush teeth/);
        await manageActions(page, ['Add a habit']);
      });

      await run('archive history: same-day archive counts once, is scoped, shows elsewhere and restores', async page => {
        await openEveningLibrary(page);
        await openManage(page);
        await click(page, '[data-habit-id="brush-teeth"] .manage-habit-row-button');
        await view(page, 'habitEditorView');
        await click(page, '#habitEditorArchive');
        await click(page, '#habitArchiveConfirm');
        await view(page, 'manageCategoryView');
        await manageActions(page, ['Add a habit', 'Archived habits (1)']);
        await click(page, '#manageHabitLifecycleActions [data-habit-lifecycle-action="archived"]');
        await view(page, 'archivedHabitsView');
        assert.equal(await text(page, '#archivedHabitsList .archived-habit-name'), 'Brush teeth');
        assert.equal(await buttons(page, '#archivedHabitsList').then(x => x.length), 1);
        assert.equal(await page.evaluate(() => document.getElementById('viewAllArchivedHabits').hidden), true);
        await back(page, 'archivedHabitsBack', 'manageCategoryView');
        await back(page, 'manageCategoryBack', 'homeView');
        await tab(page, 'all');
        await homeActions(page, ['Add a habit', 'Archived habits (1)', 'Choose starter habits']);
        await openManage(page);
        await manageEmpty(page, 'No habits yet.\n\nCreate a habit or choose one from the library.');
        await manageActions(page, ['Add a habit', 'Archived habits (1)']);
        await back(page, 'manageCategoryBack', 'homeView');
        await tab(page, 'morning');
        await homeActions(page, ['Add a habit', 'Archived habits (1)']);
        await openManage(page);
        await manageActions(page, ['Add a habit', 'Archived habits (1)']);
        await click(page, '#manageHabitLifecycleActions [data-habit-lifecycle-action="archived"]');
        await view(page, 'archivedHabitsView');
        assert.equal(await text(page, '#archivedHabitsList .management-empty'), 'No archived habits in Morning.');
        await click(page, '#viewAllArchivedHabits');
        assert.equal(await text(page, '#archivedHabitsList .archived-habit-name'), 'Brush teeth');
        await back(page, 'archivedHabitsBack', 'manageCategoryView');
        assert.equal(await text(page, '#manageCategoryHeading'), 'Manage Morning');
        await back(page, 'manageCategoryBack', 'homeView');
        await click(page, '#homeView [data-habit-lifecycle-action="archived"]');
        await view(page, 'archivedHabitsView');
        assert.equal(await text(page, '#archivedHabitsList .management-empty'), 'No archived habits in Morning.');
        await click(page, '#viewAllArchivedHabits');
        assert.equal(await text(page, '#archivedHabitsList .archived-habit-name'), 'Brush teeth');
        await click(page, '[data-restore-habit-id="brush-teeth"]');
        await page.waitForFunction(() => !document.querySelector('[data-restore-habit-id="brush-teeth"]'));
        await back(page, 'archivedHabitsBack', 'homeView');
        assert.equal(await page.evaluate(() => document.querySelector('.cat-tab.active').dataset.cat), 'morning');
        await homeActions(page, ['Add a habit']);
        await page.waitForFunction(() => document.activeElement.id === 'homeAddHabit', { timeout:1000 })
          .catch(() => assert.fail('Back from the last archive focuses the remaining Add action'));
        await tab(page, 'evening');
        assert.match(await text(page, '#homeView .habits'), /Brush teeth/);
      });

      await run('no active destination: Categories recovery from Home and Manage', async page => {
        await page.evaluate(() => {
          const { completeHabits, activeHabits } = getCategoryValidationCatalogs();
          let state = categoryState;
          for (const { id } of getActiveCategoryDefinitions(state)) state = setCategoryArchived(state, id, true, completeHabits, activeHabits);
          saveCategoryState(state, completeHabits, localStorage, activeHabits);
        });
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        assert.equal(await text(page, '#homeView .management-empty'), 'Create or restore a routine first.');
        await homeActions(page, ['Create or restore a routine']);
        await click(page, action('#homeView .habit-lifecycle-actions', 'Create or restore a routine'));
        await view(page, 'categoriesView');
        await back(page, 'categoriesBack', 'homeView');
        await openManage(page);
        await manageEmpty(page, 'Create or restore a routine first.');
        await manageActions(page, ['Create or restore a routine']);
        await click(page, action('#manageHabitLifecycleActions', 'Create or restore a routine'));
        await view(page, 'categoriesView');
        assert.equal(await text(page, '#categoriesHeading'), 'Routines');
        await click(page, '#archivedCategoriesList [data-category-id="morning"] .restore-category-btn');
        await back(page, 'categoriesBack', 'manageCategoryView');
        await manageActions(page, ['Add a habit']);
        await click(page, '#manageAddHabit');
        await view(page, 'addHabitView');
      });
    }
    console.log(`${passed} passed, ${failed} failed`);
    if (failed || !passed) process.exitCode = 1;
  } finally {
    try { await browser?.close(); } finally { await new Promise(resolve => server.close(resolve)); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
