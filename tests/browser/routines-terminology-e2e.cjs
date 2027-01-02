'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');

const html = readFileSync(join(process.env.FAVORABLE_HTML_ROOT || join(__dirname, '../..'), 'index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const savedName = 'Category & Music';
const morning = '#categoriesList [data-category-id="morning"]';
const archivedMorning = '#archivedCategoriesList [data-category-id="morning"]';
const read = (page, selector, attribute) => page.evaluate(({selector, attribute}) => {
  const node = document.querySelector(selector);
  if (!node?.checkVisibility()) throw Error(`Not visible: ${selector}`);
  return attribute ? node.getAttribute(attribute) : node.innerText.trim();
}, {selector, attribute});
const copy = async (page, selector, expected, attribute) => assert.equal(await read(page, selector, attribute), expected, selector);
const click = async (page, selector) => {
  const button = await page.waitForSelector(selector, {visible:true});
  try {
    await button.evaluate(node => node.scrollIntoView({block:'center'}));
    await button.click();
  } finally { await button.dispose(); }
};
const noOverflow = async page => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), await page.evaluate(() => innerWidth));
const placeholder = async (page, selector) => {
  await page.waitForSelector(selector, {visible:true});
  assert.equal(await page.evaluate(selector => document.querySelector(`${selector} option[value=""]`).textContent, selector), 'Choose a routine');
};
const openManage = async (page, entry = '#manageBtn') => {
  await click(page, '#homeManageBtn');
  await click(page, entry);
};
const name = (page, value) => page.evaluate(value => {
  const field = document.getElementById('categoryNameInput');
  field.value = value;
  field.dispatchEvent(new Event('input', {bubbles:true}));
}, value);
const validation = async (page, expected) => {
  await copy(page, '#categoryNameInput', 'true', 'aria-invalid');
  await copy(page, '#categoryNameInput', 'categoryNameError', 'aria-describedby');
  await copy(page, '#categoryNameError', expected);
  assert.equal(await page.evaluate(() => document.getElementById('categoryEditorSave').disabled), true);
};
const archiveMorning = async page => {
  await click(page, `${morning} .category-row-button`);
  await click(page, '#categoryOptionsBtn');
  await click(page, '#categoryRemovalOption');
  await click(page, '#categoryRemovalConfirm');
};
const cases = [
  ['Home and management entry', async page => {
    await copy(page, '#categoryTabRail', 'Filter today’s habits by routine', 'aria-label');
    await copy(page, '.cat-tab[data-cat="all"]', 'All');
    await copy(page, '#homeView .management-empty', 'Start with one habit.');
    await click(page, '#homeManageBtn');
    await copy(page, '#manageBtn', 'Manage habits');
    await copy(page, '#manageCategoriesBtn', 'Manage routines');
    await click(page, '#manageBtn');
    await copy(page, '#manageCategoryHeading', 'Manage habits');
    await copy(page, '#manageCategoryList .management-empty', 'No habits yet.\n\nCreate a habit or choose one from the library.');
    await noOverflow(page);
    await click(page, '#manageCategoryBack');
    await openManage(page, '#manageCategoriesBtn');
    await copy(page, '#categoriesHeading', 'Routines');
    await copy(page, '#categoriesView .management-header + p', 'Group habits you like to see together. Each habit keeps its own schedule.');
    await copy(page, '#newCategoryBtn', 'Add a routine');
    await noOverflow(page);
  }],
  ['Rename verbatim and archive and restore a routine', async page => {
    await openManage(page, '#manageCategoriesBtn');
    await click(page, `${morning} .category-row-button`);
    await copy(page, '#categoryOptionsBtn', 'Routine options', 'aria-label');
    await click(page, '#categoryOptionsBtn');
    await copy(page, '#categoryOptionsHeading', 'Routine options');
    await copy(page, '#editCategoryOption', 'Edit routine');
    await click(page, '#editCategoryOption');
    await copy(page, '#categoryEditorHeading', 'Edit routine');
    await copy(page, 'label[for="categoryNameInput"] span', 'Routine name');
    await copy(page, '#categoryIconHeading', 'Routine icon');
    await copy(page, '#categoryEditorSave', 'Save changes');
    await name(page, '');
    await validation(page, 'Enter a routine name.');
    await name(page, 'Movement');
    await validation(page, 'A routine with that name already exists.');
    await name(page, 'All');
    await validation(page, 'Choose a name other than All.');
    await name(page, 'A'.repeat(25));
    await validation(page, 'Use 24 characters or fewer.');
    await name(page, savedName);
    await click(page, '#categoryEditorSave');
    await copy(page, '#toast', 'Routine saved.');
    await copy(page, '#manageCategoryHeading', `Manage ${savedName}`);
    await copy(page, '#manageCategoryList .management-empty', `No habits in ${savedName} yet.`);
    await click(page, '#categoryOptionsBtn');
    await copy(page, '#categoryRemovalOption', 'Archive routine');
    await click(page, '#categoryRemovalOption');
    await copy(page, '#categoryRemovalHeading', `Archive ${savedName}?`);
    await copy(page, '#categoryRemovalMessage', 'This hides the routine on Home. You can restore it from Routines.');
    await copy(page, '#categoryRemovalConfirm', 'Archive routine');
    await click(page, '#categoryRemovalCancel');
    await click(page, '#categoryOptionsBtn');
    await click(page, '#categoryRemovalOption');
    await click(page, '#categoryRemovalConfirm');
    await copy(page, '#archivedCategoriesHeading', 'Archived routines · 1');
    await copy(page, `${archivedMorning} .category-row-name`, savedName);
    await copy(page, `${archivedMorning} .restore-category-btn`, 'Restore');
    await copy(page, `${archivedMorning} .restore-category-btn`, `Restore ${savedName}`, 'aria-label');
    await click(page, '#newCategoryBtn');
    await copy(page, '#categoryEditorHeading', 'New routine');
    await copy(page, '#categoryEditorSave', 'Add routine');
    await name(page, savedName.toUpperCase());
    await validation(page, `${savedName} is archived. Restore it in Routines or choose another name.`);
    const discard = new Promise(resolve => page.once('dialog', async dialog => {
      const message = dialog.message(); await dialog.accept(); resolve(message);
    }));
    await click(page, '#categoryEditorBack');
    assert.equal(await discard, 'Discard unsaved changes?');
    await click(page, `${archivedMorning} .restore-category-btn`);
    await copy(page, `${morning} .category-row-name`, savedName);
    await click(page, '#navHome');
    await page.waitForSelector('#homeView .cat-tab[data-cat="morning"]', {visible:true});
    await copy(page, '.cat-tab[data-cat="morning"]', `🌅 ${savedName}`);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(CATEGORY_STATE_KEY)).definitions.find(item => item.id === 'morning').name), savedName);
    await openManage(page, '#manageCategoriesBtn');
    await click(page, '#newCategoryBtn');
    await name(page, 'Music');
    await click(page, '#categoryEditorSave');
    await copy(page, '#manageCategoryList .management-empty', 'No habits in Music yet.');
    await click(page, '#categoryOptionsBtn');
    await copy(page, '#categoryRemovalOption', 'Delete routine');
    await click(page, '#categoryRemovalOption');
    await copy(page, '#categoryRemovalHeading', 'Delete Music?');
    await copy(page, '#categoryRemovalMessage', 'This permanently removes this empty routine.');
    await click(page, '#categoryRemovalConfirm');
    assert.equal(await page.evaluate(() => categoryState.definitions.some(item => item.name === 'Music')), false);
  }],
  ['Library and habit editor labels and archived destination', async page => {
    await click(page, '#homeAddHabit');
    await click(page, '#addHabitCreate');
    await copy(page, '#habitEditorHeading', 'New habit');
    await click(page, '[data-editor-disclosure="category"] summary');
    await copy(page, '.eh-category-field span', 'Routine');
    await placeholder(page, '#habitCategoryInput');
    await noOverflow(page);
    await click(page, '#habitEditorBack');
    await click(page, '[data-library-habit="brush-teeth"]');
    await page.waitForSelector('#libraryDestinationField ::-p-aria([name="Routine"][role="combobox"])', {visible:true});
    await placeholder(page, '#libraryHabitDestination');
    await copy(page, '#confirmLibraryHabit', 'Add habit');
    await page.select('#libraryHabitDestination', 'morning');
    await click(page, '#confirmLibraryHabit');
    await click(page, '.cat-tab[data-cat="morning"]');
    await openManage(page);
    await click(page, '[data-habit-id="brush-teeth"] .manage-habit-row-button');
    await copy(page, '#habitEditorHeading', 'Edit habit');
    await click(page, '[data-editor-disclosure="category"] summary');
    await copy(page, '.eh-category-field span', 'Routine');
    await click(page, '#habitEditorArchive');
    await click(page, '#habitArchiveConfirm');
    await click(page, '#manageCategoryBack');
    await openManage(page, '#manageCategoriesBtn');
    await archiveMorning(page);
    await click(page, '#navHome');
    await click(page, '#homeView [data-habit-lifecycle-action="archived"]');
    await copy(page, '#archivedHabitsHeading', 'Archived habits');
    await copy(page, '[data-restore-habit-id="brush-teeth"]', 'Restore habit');
    await click(page, '[data-restore-habit-id="brush-teeth"]');
    await copy(page, '#restoreHabitCategoryHeading', 'Choose a routine');
    await copy(page, '#restoreHabitCategoryDialog .restore-category-field span', 'Routine');
    await copy(page, '#restoreHabitCategoryConfirm', 'Restore habit');
    await click(page, '#restoreHabitCategoryCancel');
    assert.equal(await page.evaluate(() => document.getElementById('restoreHabitCategoryDialog').open), false);
    await click(page, '[data-restore-habit-id="brush-teeth"]');
    await page.select('#restoreHabitCategoryInput', 'evening');
    await click(page, '#restoreHabitCategoryConfirm');
    await copy(page, '#toast', 'Habit restored to Evening.');
    assert.equal(await page.evaluate(() => HABITS.find(habit => habit.id === 'brush-teeth').cat), 'evening');
  }],
  ['Legacy backup keeps category records and maps an import error only when shown', async page => {
    const result = await page.evaluate(async savedName => {
      const backup = createBackupPayload();
      backup.version = 11;
      delete backup.recommendationConfig;
      const original = backup.categoryState;
      original.definitions.find(item => item.id === 'morning').name = savedName;
      original.definitions.find(item => item.id === 'evening').archived = true;
      original.order.push('cat_deadbeef');
      original.definitions.push({id:'cat_deadbeef', name:'Music', iconKey:'star', archived:false});
      await importBackupFile(new File([JSON.stringify(backup)], 'legacy.json'));
      const accepted = JSON.parse(localStorage.getItem(CATEGORY_STATE_KEY));
      const acceptToast = document.getElementById('toast').textContent;
      const corrupted = structuredClone(backup);
      corrupted.categoryState.order.pop();
      let dataError;
      try { normalizeCategoryState(corrupted.categoryState, [], true); }
      catch (error) { dataError = error.message; }
      const snapshot = () => Object.fromEntries(Object.entries(localStorage));
      const before = snapshot();
      await importBackupFile(new File([JSON.stringify(corrupted)], 'invalid.json'));
      return {original, accepted, acceptToast, dataError, before, after:snapshot()};
    }, savedName);
    assert.equal(result.acceptToast, '✓ Backup imported');
    assert.deepEqual(result.accepted, result.original);
    assert.equal(result.dataError, 'Category order must contain every category exactly once.');
    assert.deepEqual(result.after, result.before);
    await copy(page, '#toast', 'Import failed: Routine order must include each routine exactly once.');
    await openManage(page, '#manageCategoriesBtn');
    await copy(page, `${morning} .category-row-name`, savedName);
    await copy(page, '#archivedCategoriesList [data-category-id="evening"] .restore-category-btn', 'Restore Evening', 'aria-label');
    assert.equal(await page.evaluate(() => localStorage.getItem(CATEGORY_STATE_KEY)), result.before.wavelength_categories_v1);
  }],
];

(async () => {
  const server = createServer((req, res) => {
    if (req.url === '/app') return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser, passed = 0, failed = 0;
  try {
    browser = await launch({executablePath:process.env.FAVORABLE_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname, '../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    }), headless:true, pipe:true, args:['--no-sandbox']});
    const url = `http://127.0.0.1:${server.address().port}/app`;
    console.log(`${await browser.version()} HTML SHA-256 ${sha(html)}`);
    for (const width of [320, 390]) for (const theme of ['light', 'dark']) for (const [label, run] of cases) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.setDefaultTimeout(5000);
        await page.setViewport({width, height:844, isMobile:true, hasTouch:true});
        await page.emulateMediaFeatures([{name:'prefers-color-scheme', value:theme}]);
        await page.setBypassServiceWorker(true);
        await page.setRequestInterception(true);
        page.on('request', request => request.url().startsWith(new URL(url).origin + '/') ? request.continue() : request.abort());
        const response = await page.goto(url, {waitUntil:'domcontentloaded'});
        assert.ok((await response.buffer()).equals(html), 'served exact candidate bytes');
        await click(page, '#onboardingSkip');
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        assert.deepEqual(await page.evaluate(() => [innerWidth, document.documentElement.dataset.theme]), [width, theme]);
        await run(page);
        await noOverflow(page);
        assert.deepEqual(errors, [], 'no uncaught page errors');
        console.log(`PASS ${width} ${theme}: ${label}`); passed++;
      } catch (error) {
        console.error(`FAIL ${width} ${theme}: ${label}: ${error.stack}`); failed++;
      } finally { await context.close(); }
    }
  } finally {
    try { await browser?.close(); } finally { await new Promise(resolve => server.close(resolve)); }
  }
  console.log(`${passed} passed, ${failed} failed`);
  if (failed || !passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
