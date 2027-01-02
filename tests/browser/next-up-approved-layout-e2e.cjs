const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');
const { launch, PUPPETEER_REVISIONS } = require('puppeteer-core');
const { Browser, computeExecutablePath } = require('@puppeteer/browsers');

const html = readFileSync(path.join(__dirname, '../../index.html'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const server = createServer((req, res) => req.url === '/favorable/'
  ? res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }).end(html) : res.writeHead(204).end());

const why = '#nextUpWhyButton';
const mark = '#nextWaveComplete';
const card = '#nextWaveCard';
const view = '#nextWaveAction';
const edit = '#nextUpWhyEdit';
const undo = '#nextUpUndo';
const waterTitle = 'Drink from the kitchen bottle';

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.all(document.querySelector('#homeView').getAnimations({ subtree:true })
      .filter(animation => Number.isFinite(animation.effect.getComputedTiming().endTime))
      .map(animation => animation.finished.catch(() => {})));
  });
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#homeView')).opacity === '1');
}

async function shot(page, name) {
  if (!process.env.WAVELENGTH_SHOT_DIR) return;
  await settle(page);
  const cdp = await page.createCDPSession();
  try {
    const { data } = await cdp.send('Page.captureScreenshot', { format:'png', captureBeyondViewport:false, optimizeForSpeed:true });
    writeFileSync(path.join(process.env.WAVELENGTH_SHOT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
  } finally { await cdp.detach(); }
}

const readCard = page => page.evaluate(() => {
  const get = id => document.getElementById(id);
  const button = get('nextUpWhyButton');
  const card = get('nextWaveCard');
  return { id:get('nextWaveAction').dataset.habitId, eye:get('nextWaveEyebrow').textContent,
    title:get('nextWaveTitle').textContent, detail:get('nextWaveDetail').textContent,
    target:get('nextWaveTarget').hidden ? '' : get('nextWaveTarget').textContent,
    cardCopy:card.innerText, widget:widgetWrites.at(-1)?.nextWave,
    why:!button.hidden, expanded:button.getAttribute('aria-expanded'), panelHidden:get(button.getAttribute('aria-controls'))?.hidden,
    explanation:get('nextUpWhyText').textContent, view:!get('nextWaveAction').hidden, mark:!get('nextWaveComplete').hidden,
    focus:document.activeElement.id };
});

async function seed(page, ids, setup = 'normal') {
  const data = await page.evaluate(async ({ ids, setup, waterTitle }) => {
    const backup = createBackupPayload();
    const day = dateKey(new Date());
    backup.habitCatalog.status = DEFAULT_HABITS.map(habit => ({
      habitId:habit.id, initialActive:false, changes:ids.includes(habit.id) ? [{ date:day, active:true }] : [],
    }));
    backup.customHabits.wake = { params:{ targetTime:'07:00' } };
    if (ids.includes('brush-teeth')) {
      // This user has chosen to prefer Brush teeth 90 minutes after waking.
      // It does not compete with breakfast at 7:40 or 8:20, but its real
      // related-habit rule can bring it forward after breakfast is logged.
      const brush = ALL_HABITS.find(h => h.id === 'brush-teeth');
      backup.recommendationConfig = { schemaVersion:1, settings:[{
        habitId:brush.id, history:[], policy:{ ...brush.recommendationPolicy,
          preference:{ mode:'relative', anchor:'wake', offset:90, span:90 } },
      }] };
    }
    if (setup === 'amount' || setup === 'count') {
      backup.customHabits.hydrate = { displayName:waterTitle, measurement:'amount', target:8, step:2, unit:'cups' };
      if (setup === 'count') backup.customHabits.hydrate = { displayName:waterTitle, measurement:'count', target:8 };
      backup.habitCatalog.fieldSettings = [{ habitId:'hydrate', durationMode:'planned', plannedDuration:2, targetMode:'standard' }];
    }
    backup.state = { ...backup.state, done:{}, progress:ids.includes('hydrate') ? { [day]:{ hydrate:2 } } : {} };
    backup.insightHistory = { version:2, days:{} };
    await importBackupFile(new File([JSON.stringify(backup)], 'next-up-layout.json', { type:'application/json' }));
    return { ids:HABITS.map(h => h.id), toast:document.getElementById('toast').textContent };
  }, { ids, setup, waterTitle });
  assert.match(data.toast, /Backup imported/);
  assert.deepEqual(data.ids.sort(), [...ids].sort());
  await page.reload();
  await page.waitForSelector(card, { visible:true });
  await settle(page);
}

const geometry = page => page.evaluate(() => {
  const rect = element => {
    if (!element) return null;
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, right, bottom };
  };
  const select = s => document.querySelector(s);
  const card = select('#nextWaveCard');
  const why = select('#nextUpWhyButton');
  const panel = select('#nextUpWhyPanel');
  return { screen:innerWidth, doc:document.documentElement.scrollWidth, card:rect(card), heading:rect(select('#nextWaveHeading')),
    why:rect(why), inCard:card.contains(why), panel:rect(panel), mark:rect(select('#nextWaveComplete')), view:rect(select('#nextWaveAction')),
    body:rect(select('.next-wave-body')), icon:rect(select('#nextWaveIcon')), detail:rect(select('#nextWaveDetail')),
    row:rect(select('#habitList .habit')), dock:rect(select('.app-dock')), border:parseFloat(getComputedStyle(panel).borderTopWidth),
    disclosureCount:document.querySelectorAll('[aria-controls="nextUpWhyPanel"]:not([hidden])').length };
});

const exposure = page => page.evaluate(() => ({ stored:{ ...localStorage }, publications:widgetWrites.length }));

async function tap(page, selector) {
  const node = await page.waitForSelector(selector, { visible:true });
  await node.scrollIntoView();
  const { x, y, width, height } = await node.boundingBox();
  await page.touchscreen.tap(x + width / 2, y + height / 2);
}

async function reflow(page, width, large = false) {
  await page.setViewport({ width, height:width === 320 ? 640 : 844, hasTouch:true, isMobile:true });
  await page.evaluate(large => {
    document.documentElement.style.fontSize = large ? '160%' : '';
    window.scrollTo(0, 0);
  }, large);
  await settle(page);
}

async function measured(page, theme) {
  await seed(page, ['hydrate'], 'amount');
  const result = await readCard(page);
  assert.equal(result.id, 'hydrate');
  assert.equal(result.title, waterTitle);
  assert.equal(result.view, true);
  assert.equal(result.mark, false);
  assert.match(result.cardCopy, /2 of 8 cups logged\./, 'measured Next Up needs current progress in the stored unit');
  assert.equal(result.cardCopy.match(/8 cups/g)?.length, 1, 'do not repeat the goal qualifier when it adds no information');
  assert.ok(result.cardCopy.includes(result.widget.detail), 'preserve the selector’s underlying detail');
  const tracked = await page.evaluate(() => localStorage.getItem(STORAGE_KEY));
  await page.evaluate(() => document.querySelector('.cat-tab[data-cat="mind"]').click());
  assert.equal((await readCard(page)).id, result.id);
  await page.locator(view).click();
  await page.waitForFunction(() => document.activeElement.closest('.habit')?.dataset.id === 'hydrate');
  assert.equal(await page.evaluate(() => currentCat), 'morning');
  assert.equal(await page.evaluate(() => localStorage.getItem(STORAGE_KEY)), tracked, 'View habit must not change the stored 2 cups');

  const warning = 'Start by 8:25 AM. Air quality is unhealthy for sensitive groups.';
  await page.evaluate(warning => {
    // Deterministic selector fixture: use the real habit and tracking records,
    // but supply a supporting line to exercise the display’s append/dedupe rule.
    const h = HABITS.find(h => h.id === 'hydrate');
    h.context = { recommend:true, transparent:true, setting:'indoor', start:0, idealStart:420,
      idealEnd:480, end:1440, flexibleDetail:warning };
    qaClock = new Date(2026, 11, 27, 8, 20).getTime();
    renderNextWave();
  }, warning);
  for (const width of [320, 390]) {
    await reflow(page, width, true);
    const large = await readCard(page);
    const g = await geometry(page);
    assert.equal(large.id, 'hydrate');
    assert.equal(large.title, waterTitle);
    assert.equal(large.detail, warning);
    assert.match(large.cardCopy, /2 of 8 cups logged\./);
    assert.equal(g.doc, width);
    assert.equal(g.view.x, g.icon.x, 'large labels use the full card width');
    assert.ok(g.view.right <= g.card.right && g.view.y >= g.detail.bottom);
    const fits = await page.evaluate(() => ['nextWaveTitle','nextWaveDetail','nextWaveAction'].every(id => {
      const el = document.getElementById(id);
      const range = document.createRange();
      range.selectNodeContents(el);
      const bounds = el.getBoundingClientRect();
      return [...range.getClientRects()].every(r => r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.bottom <= bounds.bottom + 1);
    }));
    assert.equal(fits, true, 'long title, warning and action render without clipping');
    await page.evaluate(() => document.querySelector('#nextWaveHeading').scrollIntoView({ block:'start', behavior:'instant' }));
    await settle(page);
    const revealed = await geometry(page);
    assert.ok(revealed.card.y >= 0 && revealed.view.bottom < revealed.dock.y, 'scrolling can reveal the entire large-type card above the dock');
    await shot(page, `${theme}-${width}-large-measured`);
  }
  await page.evaluate(warning => {
    HABITS.find(h => h.id === 'hydrate').context.flexibleDetail = `${warning} 2 of 8 cups logged.`;
    renderNextWave();
  }, warning);
  assert.equal((await readCard(page)).cardCopy.match(/2 of 8 cups/g)?.length, 1, 'do not duplicate progress already in the detail');

  await reflow(page, 390);
  await seed(page, ['hydrate'], 'count');
  const count = await readCard(page);
  assert.equal(count.view, true);
  assert.equal(count.mark, false);
  assert.match(count.cardCopy, /2 of 8 logged\./);
  await page.evaluate(() => { qaClock = new Date(2026, 11, 27, 2).getTime(); renderNextWave(); });
  const fallback = await readCard(page);
  assert.deepEqual([fallback.id, fallback.view, fallback.mark, fallback.why], ['', false, false, false]);
  assert.doesNotMatch(fallback.cardCopy, /2 of 8/);
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/favorable/`;
  const browser = await launch({ executablePath:process.env.FAVORABLE_BROWSER || computeExecutablePath({
    cacheDir:path.join(__dirname, '../../node_modules/.cache/chrome-for-testing'), browser:Browser.CHROME, buildId:PUPPETEER_REVISIONS.chrome,
  }), headless:true, pipe:true, protocolTimeout:15_000, args:['--no-sandbox'] });
  try {
    for (const theme of ['light', 'dark']) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(7_500);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setViewport({ width:390, height:844, hasTouch:true, isMobile:true });
        await page.emulateTimezone('America/New_York');
        await page.emulateMediaFeatures([{ name:'prefers-reduced-motion', value:'reduce' }]);
        await page.evaluateOnNewDocument(theme => {
          localStorage.setItem('wavelength_theme', theme);
          navigator.serviceWorker.register = async () => {};
          const NativeDate = Date;
          window.qaClock = new NativeDate(2026, 11, 27, 7, 40).getTime();
          window.Date = class extends NativeDate {
            constructor(...args) { super(...(args.length ? args : [qaClock])); }
            static now() { return qaClock; }
          };
          window.widgetWrites = [];
          window.WavelengthNative = { isNative:true, startupEvidence:{ check:async () => ({ status:'absent' }) },
            widgets:{ publish:async snapshot => widgetWrites.push(snapshot) } };
        }, theme);
        const response = await page.goto(url);
        assert.equal(sha(await response.buffer()), sha(html));
        if (process.env.WAVELENGTH_SOURCE_SHA256) assert.equal(sha(html), process.env.WAVELENGTH_SOURCE_SHA256);
        await page.evaluate(() => document.getElementById('onboardingSkip')?.click());
        await page.waitForSelector(card, { visible:true });
        if (process.env.NEXT_UP_LAYOUT_CASE === 'measured') {
          await measured(page, theme);
          assert.deepEqual(errors, []);
          continue;
        }
        await seed(page, ['breakfast', 'brush-teeth']);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
        const ideal = await readCard(page);
        assert.equal(ideal.id, 'breakfast');
        assert.equal(ideal.title, 'Have a balanced breakfast');
        assert.equal(ideal.eye, 'Ideal now');
        assert.equal(ideal.widget?.eyebrow, ideal.eye);
        await page.evaluate(() => { qaClock += 40 * 60000; renderNextWave(); });
        await settle(page);
        const still = await readCard(page);
        assert.equal(still.id, 'breakfast');
        assert.equal(still.title, ideal.title);
        assert.equal(still.eye, 'Still fits today');
        assert.equal(still.target, 'by 10:00 AM');
        assert.equal(still.detail, 'There’s still room for this today.');
        assert.deepEqual([still.widget?.habitId, still.widget?.eyebrow, still.widget?.title], [still.id, still.eye, still.title]);
        const g = await geometry(page);
        console.log(`${theme} breakfast geometry: ${JSON.stringify(g)}`);
        await shot(page, `${theme}-390-breakfast`);
        assert.equal(g.inCard, false, 'Why now? must sit above the card beside the heading, not inside the card');
        assert.equal(g.disclosureCount, 1);
        assert.ok(g.why.height >= 44 && g.why.bottom <= g.card.y && g.heading.right <= g.why.x);
        assert.ok(g.why.y <= g.heading.y && g.why.bottom >= g.heading.bottom);
        assert.ok(Math.abs(g.mark.y + g.mark.height / 2 - g.view.y - g.view.height / 2) <= 1);
        assert.ok(g.mark.right < g.view.x && g.mark.x === g.body.x);
        assert.ok(g.row && g.row.x === g.card.x && g.row.right === g.card.right && g.row.bottom < g.dock.y);
        assert.equal(still.expanded, 'false');
        assert.equal(still.panelHidden, true);

        const disclosureAX = await page.accessibility.snapshot({ root:await page.$(why) });
        assert.equal(disclosureAX.name, 'Why now?');
        await settle(page);
        const beforeToggle = await exposure(page);
        await tap(page, why);
        const opened = await readCard(page);
        assert.deepEqual([opened.expanded, opened.panelHidden, opened.eye, opened.title, opened.detail],
          ['true', false, still.eye, still.title, still.detail]);
        assert.equal(opened.focus, 'nextUpWhyButton');
        assert.match(opened.explanation, /preferred time has passed/i);
        const expanded = await geometry(page);
        assert.equal(expanded.panel.x, expanded.icon.x);
        assert.equal(expanded.panel.right, expanded.body.right);
        assert.ok(expanded.panel.y >= Math.max(expanded.mark.bottom, expanded.view.bottom) && expanded.border > 0);
        assert.deepEqual(expanded.mark, g.mark, 'expansion does not move the actions');
        await shot(page, `${theme}-390-breakfast-expanded`);
        await tap(page, why);
        assert.equal((await readCard(page)).panelHidden, true);
        await page.focus(why);
        await page.keyboard.press('Space');
        assert.equal((await readCard(page)).focus, 'nextUpWhyButton');
        await page.keyboard.press('Enter');
        assert.equal((await readCard(page)).panelHidden, true);
        assert.deepEqual(await exposure(page), beforeToggle, 'disclosure never changes selection, tracking, exposure or widget publication');

        await reflow(page, 320);
        const narrow = await geometry(page);
        assert.equal(narrow.doc, 320);
        assert.equal(narrow.mark.x, narrow.icon.x, 'narrow action row extends beneath the icon');
        assert.ok(narrow.card.right >= narrow.view.right && narrow.detail.bottom <= narrow.mark.y);
        await shot(page, `${theme}-320-breakfast`);
        await reflow(page, 390);

        await page.focus(why);
        await page.keyboard.press('Enter');
        await page.focus(edit);
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !document.getElementById('habitEditorView').hidden && editingHabitId === 'breakfast');
        await page.locator('#habitEditorBack').click();
        await page.waitForFunction(() => document.getElementById('habitEditorView').hidden);
        assert.equal((await readCard(page)).focus, 'nextUpWhyEdit', 'return from editor restores the precise invoker');

        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !document.getElementById('habitEditorView').hidden);
        await page.evaluate(() => { qaClock -= 40 * 60000; history.back(); });
        await page.waitForFunction(() => document.getElementById('habitEditorView').hidden);
        const changedWhileEditing = await readCard(page);
        assert.deepEqual([changedWhileEditing.id, changedWhileEditing.eye, changedWhileEditing.panelHidden, changedWhileEditing.focus],
          ['breakfast', 'Ideal now', true, 'nextUpWhyButton'], 'if the reason changes, return to the disclosure instead of a hidden link');
        await page.evaluate(() => { qaClock += 40 * 60000; renderNextWave(); });
        await page.focus(why);
        await page.keyboard.press('Enter');

        await page.locator(mark).click();
        const linked = await readCard(page);
        assert.deepEqual([linked.id, linked.title, linked.eye, linked.panelHidden], ['brush-teeth', 'Brush teeth', 'An easy next step', true]);
        assert.equal(await page.evaluate(() => document.querySelector('#nextUpUndo').getAttribute('aria-label')), 'Undo completion: Have a balanced breakfast');
        await page.locator(undo).click();
        assert.equal((await readCard(page)).id, still.id);
        assert.equal(await page.evaluate(() => !!state.done[dateKey(new Date())]?.breakfast), false);
        await page.locator(mark).click();
        await page.locator(mark).click();
        const finished = await readCard(page);
        assert.deepEqual([finished.id, finished.title, finished.why, finished.expanded, finished.panelHidden, finished.explanation, finished.view, finished.mark],
          ['', 'Today’s habits are complete.', false, 'false', true, '', false, false]);

        await reflow(page, 390);
        await measured(page, theme);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
    console.log('Next Up approved layout passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
