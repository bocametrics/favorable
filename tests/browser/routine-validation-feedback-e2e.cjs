'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { computeExecutablePath, Browser } = require('@puppeteer/browsers');

const html = readFileSync(join(__dirname, '../../index.html'));
const click = (page, selector) => page.evaluate(selector => {
  const button = document.querySelector(selector);
  if (!button?.getClientRects().length || button.disabled) throw Error(`Not available: ${selector}`);
  button.click();
}, selector);
const setInput = (page, id, value) => page.evaluate(({id, value}) => {
  const input = document.getElementById(id);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles:true }));
}, {id, value});
const name = (page, value) => setInput(page, 'categoryNameInput', value);
const emoji = (page, value) => setInput(page, 'categoryEmojiInput', value);
const field = (page, id) => page.evaluate(id => {
  const input = document.getElementById(id);
  const described = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
    .map(id => document.getElementById(id)).filter(node => node?.getClientRects().length);
  const errors = described.filter(node => node.textContent &&
    (node.getAttribute('aria-live') === 'polite' || node.getAttribute('role') === 'status'));
  return { invalid:input.getAttribute('aria-invalid'), message:errors.map(node => node.textContent).join(' '),
    description:described.map(node => node.textContent).join(' '),
    disabled:document.getElementById('categoryEditorSave').disabled };
}, id);
const liveError = async (page, id, message) => {
  const actual = await field(page, id);
  assert.equal(actual.message, message, `${id}: visible, described, polite error`);
  assert.equal(actual.invalid, 'true', `${id}: invalid while message is shown`);
  assert.equal(actual.disabled, true, `${id}: invalid draft cannot be saved`);
};
const openNew = async page => {
  await click(page, '#homeManageBtn');
  await click(page, '#manageCategoriesBtn');
  await click(page, '#newCategoryBtn');
};
const openMorning = async page => {
  await click(page, '#homeManageBtn');
  await click(page, '#manageCategoriesBtn');
  await click(page, '#categoriesView [data-category-id="morning"] .category-row-button');
  await click(page, '#categoryOptionsBtn');
  await click(page, '#editCategoryOption');
};
const waitForEditorExit = page => page.waitForFunction(() => document.getElementById('categoryEditorView').hidden);
const confirmProbe = (page, keep = false) => {
  const messages = [];
  page.on('dialog', async dialog => {
    messages.push(dialog.message());
    if (keep && messages.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  return messages;
};

const cases = [
  ['name feedback and pristine blank', async page => {
    await page.evaluate(() => {
      const { completeHabits, activeHabits } = getCategoryValidationCatalogs();
      const renamed = updateCategoryDefinition(categoryState, 'evening', 'Recovery', 'evening', completeHabits, '', activeHabits);
      categoryState = saveCategoryState(setCategoryArchived(renamed, 'evening', true, completeHabits, activeHabits), completeHabits, localStorage, activeHabits);
    });
    await openNew(page);
    assert.deepEqual(await field(page, 'categoryNameInput'), {invalid:'false',message:'',description:'',disabled:true}, 'a pristine blank name is not presented as an error');
    assert.equal(await page.evaluate(() => document.getElementById('categoryNameInput').maxLength), 24);
    await page.type('#categoryNameInput', 'A');
    await page.keyboard.press('Backspace');
    await liveError(page, 'categoryNameInput', 'Enter a routine name.');
    for (const [draft, message] of [
      ['x'.repeat(25), 'Use 24 characters or fewer.'],
      ['ﬃ'.repeat(9), 'Use 24 characters or fewer.'],
      ['  mOvEmEnT  ', 'A routine with that name already exists.'],
      ['  recovERY  ', 'Recovery is archived. Restore it in Routines or choose another name.'],
      ['ＡＬＬ', 'Choose a name other than All.'],
      ['-Focus', 'Start with a letter or number.'],
      ['Focus!', 'Use letters, numbers, spaces, ampersands, apostrophes, periods or hyphens.'],
    ]) {
      await name(page, draft);
      await liveError(page, 'categoryNameInput', message);
    }
    await name(page, 'a'.repeat(24));
    assert.deepEqual(await field(page, 'categoryNameInput'), {invalid:'false',message:'',description:'',disabled:false}, '24 characters is valid and clears the stale error');
    await name(page, "  ２   Été & L’été's. Go-Now  ");
    await click(page, '#categoryEditorSave');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(CATEGORY_STATE_KEY)).definitions.at(-1).name);
    assert.equal(saved, "2 Été & L’été's. Go-Now", 'compatible characters save after normalization');
  }],
  ['emoji feedback and joined grapheme save', async page => {
    await openNew(page);
    await name(page, 'Weekend');
    await emoji(page, '🌅🌿');
    await liveError(page, 'categoryEmojiInput', 'Choose one emoji or select a suggested icon.');
    assert.match((await field(page, 'categoryEmojiInput')).description, /Use your emoji keyboard/, 'existing emoji help remains accessible');
    assert.equal((await field(page, 'categoryNameInput')).invalid, 'false', 'emoji error is isolated from the name');
    await click(page, '#categoryIconChoices [data-icon-key="recovery"]');
    assert.equal((await field(page, 'categoryEmojiInput')).message, '');
    assert.equal((await field(page, 'categoryEmojiInput')).disabled, false);
    for (const valid of ['🇺🇸', '#️⃣', ' 👩🏽‍💻 ']) {
      await emoji(page, valid);
      assert.equal((await field(page, 'categoryEmojiInput')).invalid, 'false', valid);
    }
    await click(page, '#categoryEditorSave');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(CATEGORY_STATE_KEY)).definitions.at(-1));
    assert.equal(saved.emoji, '👩🏽‍💻');
    assert.equal(saved.iconKey, 'recovery', 'custom emoji keeps the curated fallback');
  }],
  ['no-op name undo returns via Back without confirmation', async page => {
    await openMorning(page);
    await name(page, 'Movement');
    await liveError(page, 'categoryNameInput', 'A routine with that name already exists.');
    await name(page, '  Ｍorning  ');
    assert.equal((await field(page, 'categoryNameInput')).disabled, false, 'the current category does not collide with itself');
    const messages = confirmProbe(page);
    await click(page, '#categoryEditorBack');
    await waitForEditorExit(page);
    assert.deepEqual(messages, [], 'a reverted normalized name does not prompt');
  }],
  ['no-op effective icon returns via browser Back without confirmation', async page => {
    await openMorning(page);
    await click(page, '#categoryIconChoices [data-icon-key="recovery"]');
    await emoji(page, '🌅');
    const messages = confirmProbe(page);
    await page.evaluate(() => history.back());
    await waitForEditorExit(page);
    assert.deepEqual(messages, [], 'the same icon is a no-op even when entered as custom emoji');
  }],
  ['no-op custom emoji undo returns via Escape without confirmation', async page => {
    await page.evaluate(() => {
      const { completeHabits, activeHabits } = getCategoryValidationCatalogs();
      categoryState = updateCategoryDefinition(categoryState, 'morning', 'Morning', 'sunrise', completeHabits, '👩🏽‍💻', activeHabits);
    });
    await openMorning(page);
    await click(page, '#categoryIconChoices [data-icon-key="star"]');
    await emoji(page, '  👩🏽‍💻  ');
    const messages = confirmProbe(page);
    await page.keyboard.press('Escape');
    await waitForEditorExit(page);
    assert.deepEqual(messages, [], 'the original custom emoji is a no-op even after changing its fallback');
  }],
  ['changed invalid emoji is protected until the user discards it', async page => {
    await openMorning(page);
    await emoji(page, 'invalid');
    const messages = confirmProbe(page, true);
    await click(page, '#categoryEditorBack');
    assert.deepEqual(messages, ['Discard unsaved changes?']);
    assert.equal(await page.evaluate(() => document.getElementById('categoryEmojiInput').value), 'invalid');
    assert.equal(await page.evaluate(() => document.getElementById('categoryEditorView').hidden), false);
    await click(page, '#categoryEditorBack');
    await waitForEditorExit(page);
    assert.deepEqual(messages, ['Discard unsaved changes?', 'Discard unsaved changes?']);
  }],
  ['changed case is still a real name edit', async page => {
    await openMorning(page);
    await name(page, 'morning');
    const messages = confirmProbe(page);
    await click(page, '#categoryEditorBack');
    await waitForEditorExit(page);
    assert.deepEqual(messages, ['Discard unsaved changes?'], 'a case-only rename can still be saved and is tracked as dirty');
  }],
];

(async () => {
  const server = createServer((req, res) => {
    if (req.url === '/app') return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(html);
    res.writeHead(204).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser, failures = 0, passed = 0;
  try {
    browser = await launch({ executablePath:process.env.FAVORABLE_BROWSER || computeExecutablePath({
      cacheDir:join(__dirname, '../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
    }), headless:true, pipe:true, args:['--no-sandbox'], defaultViewport:{width:390,height:844} });
    for (const theme of ['light', 'dark']) for (const [label, run] of cases) {
      if (process.env.ROUTINE_CASE && !label.includes(process.env.ROUTINE_CASE)) continue;
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.setDefaultTimeout(5000);
        await page.emulateMediaFeatures([{name:'prefers-color-scheme', value:theme}]);
        await page.evaluateOnNewDocument(() => {
          navigator.serviceWorker.register = async () => {};
        });
        const response = await page.goto(`http://127.0.0.1:${server.address().port}/app`);
        assert.ok((await response.buffer()).equals(html), 'served exact candidate bytes');
        await page.waitForSelector('#onboardingSkip', {visible:true});
        await click(page, '#onboardingSkip');
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
        await run(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow at 390px');
        assert.deepEqual(errors, [], 'no uncaught page errors');
        console.log(`PASS ${theme} ${label}`);
        passed++;
      } catch (error) {
        console.error(`FAIL ${theme} ${label}: ${error.stack}`);
        failures++;
      } finally { await context.close(); }
    }
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
  console.log(`${passed} passed, ${failures} failed`);
  if (failures || !passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
