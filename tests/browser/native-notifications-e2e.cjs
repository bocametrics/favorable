const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const ORIGIN = process.env.WAVELENGTH_ORIGIN || 'http://127.0.0.1:8784';
const URL = process.env.WAVELENGTH_URL || `${ORIGIN}/?native-notifications-e2e=local`;
const SHOT_DIR = process.env.WAVELENGTH_SHOT_DIR || 'C:\\Temp';
const THEME = process.env.WAVELENGTH_THEME || 'light';
let browser;

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

(async () => {
  browser = await puppeteer.launch({
    executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless:true,
    args:['--no-sandbox'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width:390, height:844, deviceScaleFactor:1 });
  const errors = collectErrors(page);
  await page.evaluateOnNewDocument(() => {
    const calls = { checked:0, requested:0, scheduled:[], cancelled:[], readbacks:[], action:null };
    const pending = new Map([[42, { id:42, title:'Unrelated reminder' }]]);
    const copy = value => JSON.parse(JSON.stringify(value));
    window.__nativePending = () => copy([...pending.values()]);
    window.__nativeNotificationCalls = calls;
    window.WavelengthNative = {
      isNative:true,
      platform:'ios',
      notifications:{
        checkPermissions: async () => { calls.checked += 1; return { display:'granted' }; },
        requestPermissions: async () => { calls.requested += 1; return { display:'granted' }; },
        getPending: async () => { const notifications = copy([...pending.values()]); calls.readbacks.push(notifications); return { notifications }; },
        schedule: async payload => { calls.scheduled.push(copy(payload)); for (const row of payload.notifications) pending.set(row.id, copy(row)); return {}; },
        cancel: async payload => { calls.cancelled.push(copy(payload)); for (const row of payload.notifications) pending.delete(row.id); return {}; },
        addActionListener: async callback => { calls.action = callback; return { remove:async () => {} }; },
      },
    };
  });
  await page.goto(URL, { waitUntil:'networkidle0' });
  await page.evaluate(theme => {
    localStorage.clear();
    localStorage.setItem('wavelength_theme', theme);
  }, THEME);
  await page.reload({ waitUntil:'networkidle0' });

  await page.click('#navSettings');
  await page.waitForFunction(() => !document.getElementById('nativeNotificationCard').hidden);
  const initial = await page.evaluate(() => ({
    enabled:document.getElementById('nextWaveNotificationsEnabled').checked,
    time:document.getElementById('nextWaveNotificationTime').value,
    status:document.getElementById('nativeNotificationStatus').textContent,
    calls:window.__nativeNotificationCalls,
    width:{ document:document.documentElement.scrollWidth, viewport:innerWidth },
    geometry:(() => {
      const card = document.getElementById('nativeNotificationCard').getBoundingClientRect();
      const input = document.getElementById('nextWaveNotificationTime').getBoundingClientRect();
      return { cardLeft:card.left, cardRight:card.right, inputLeft:input.left, inputRight:input.right };
    })(),
  }));
  assert.equal(initial.enabled, false);
  assert.equal(initial.time, '11:00');
  assert.equal(initial.calls.requested, 0, 'launch does not prompt for notification permission');
  assert.equal(initial.calls.scheduled.length, 0, 'disabled reminders schedule nothing');
  assert.equal(initial.width.document, initial.width.viewport, JSON.stringify(initial.width));
  assert.ok(initial.geometry.inputLeft > initial.geometry.cardLeft &&
    initial.geometry.inputRight < initial.geometry.cardRight,
  `native time field must stay inside its card: ${JSON.stringify(initial.geometry)}`);
  await page.setViewport({ width:320, height:844, deviceScaleFactor:1 });
  const narrowGeometry = await page.evaluate(() => {
    const card = document.getElementById('nativeNotificationCard').getBoundingClientRect();
    const input = document.getElementById('nextWaveNotificationTime').getBoundingClientRect();
    return { cardLeft:card.left, cardRight:card.right, inputLeft:input.left, inputRight:input.right,
      documentWidth:document.documentElement.scrollWidth, viewportWidth:innerWidth };
  });
  assert.ok(narrowGeometry.inputLeft > narrowGeometry.cardLeft &&
    narrowGeometry.inputRight < narrowGeometry.cardRight,
  `320px native time field must stay inside its card: ${JSON.stringify(narrowGeometry)}`);
  assert.ok(narrowGeometry.documentWidth <= narrowGeometry.viewportWidth, JSON.stringify(narrowGeometry));
  await page.setViewport({ width:390, height:844, deviceScaleFactor:1 });

  const reminderTime = await page.evaluate(() => {
    const now = new Date();
    const nextHour = (now.getHours() + 1) % 24;
    return `${String(nextHour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });
  await page.$eval('#nextWaveNotificationTime', (element, value) => {
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles:true }));
  }, reminderTime);
  await page.click('label[for="nextWaveNotificationsEnabled"]');
  await page.waitForFunction(() => window.__nativeNotificationCalls.requested === 1 && window.__nativeNotificationCalls.scheduled.length === 1);

  const enabled = await page.evaluate(() => ({
    enabled:document.getElementById('nextWaveNotificationsEnabled').checked,
    time:document.getElementById('nextWaveNotificationTime').value,
    status:document.getElementById('nativeNotificationStatus').textContent,
    calls:window.__nativeNotificationCalls,
  }));
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.time, reminderTime);
  assert.match(enabled.status, /^Daily at \d{1,2}:\d{2} [AP]M$/);
  assert.ok(enabled.calls.scheduled[0].notifications.length >= 13 && enabled.calls.scheduled[0].notifications.length <= 14);
  assert.ok(enabled.calls.scheduled[0].notifications.every(request =>
    request.title === 'Time for a quick check-in' &&
    request.body === 'Open Favorable to check in on your habits.' &&
    request.extra.route === 'home'
  ));

  await page.waitForFunction(() => /^Daily at /.test(document.getElementById('nativeNotificationStatus').textContent));
  const readback = await page.evaluate(() => ({ pending:window.__nativePending(), ids:JSON.parse(localStorage.getItem(NATIVE_NOTIFICATION_IDS_KEY)) }));
  const requests = enabled.calls.scheduled[0].notifications;
  assert.deepEqual(readback.pending.filter(n => n.id !== 42), requests, 'pending readback retains exact scheduled payload');
  assert.deepEqual(readback.ids, requests.map(n => n.id), 'metadata records only read-back owned IDs');
  const [hour, minute] = reminderTime.split(':').map(Number);
  assert.ok(requests.every(n => n.schedule.repeats === false && !Object.hasOwn(n.schedule, 'at') &&
    n.schedule.on.hour === hour && n.schedule.on.minute === minute && n.schedule.on.second === 0 &&
    ['year','month','day'].every(k => Number.isInteger(n.schedule.on[k]))), 'one-shot local calendar triggers, not absolute instants');

  await page.click('#navInsights');
  await page.waitForFunction(() => !document.getElementById('insightsView').hidden);
  await page.evaluate(() => window.__nativeNotificationCalls.action({ notification:{ extra:{ route:'home' } } }));
  await page.waitForFunction(() => !document.getElementById('homeView').hidden);
  const route = await page.evaluate(() => document.getElementById('navHome').getAttribute('aria-current'));
  assert.equal(route, 'page', 'tapping a native reminder returns to Home');

  await page.click('#navSettings');
  await page.$eval('#nativeNotificationCard', element => element.scrollIntoView({ block:'center' }));
  await page.waitForFunction(() => getComputedStyle(document.getElementById('nativeNotificationCard')).opacity === '1');
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-native-notifications-${THEME}.png`) });
  await page.click('label[for="nextWaveNotificationsEnabled"]');
  await page.waitForFunction(() => document.getElementById('nativeNotificationStatus').textContent === 'Off');
  const disabled = await page.evaluate(() => ({ pending:window.__nativePending(), calls:window.__nativeNotificationCalls,
    ids:JSON.parse(localStorage.getItem(NATIVE_NOTIFICATION_IDS_KEY)) }));
  assert.deepEqual(disabled.pending, [{ id:42, title:'Unrelated reminder' }], 'disable cancels owned reminders only');
  assert.deepEqual(disabled.calls.cancelled.at(-1).notifications.map(n => n.id).sort(), requests.map(n => n.id).sort());
  assert.deepEqual(disabled.ids, [], 'empty owned readback clears metadata');
  assert.equal(disabled.calls.requested, 1, 'disable never prompts');
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log(`native notification 390px ${THEME} Edge flow passed`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
});
