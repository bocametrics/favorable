const assert = require('node:assert/strict');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const ORIGIN = process.env.WAVELENGTH_ORIGIN || 'http://127.0.0.1:8766';
const URL = process.env.WAVELENGTH_URL || `${ORIGIN}/?typography-e2e=local`;
const THEME = process.env.WAVELENGTH_THEME || 'light';
const SHOT_DIR = process.env.WAVELENGTH_SHOT_DIR || 'C:\\Temp';
let browser;

function px(value) { return Number.parseFloat(value); }
function contrastRatio(foreground, background) {
  const channels = value => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  const luminance = value => {
    const [red, green, blue] = channels(value).map(channel => {
      const normalized = channel / 255;
      return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

(async () => {
  browser = await puppeteer.launch({
    executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless:true,
    args:['--no-sandbox', '--disable-gpu'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width:390, height:844, deviceScaleFactor:3, isMobile:true, hasTouch:true });
  const runtimeErrors = [];
  page.on('pageerror', error => runtimeErrors.push(`pageerror: ${error.message}`));
  page.on('console', message => { if (message.type() === 'error') runtimeErrors.push(`console: ${message.text()}`); });

  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable:true,
      value:{ getCurrentPosition(success) { success({ coords:{ latitude:26.7153, longitude:-80.0534 } }); } },
    });
    window.fetch = async input => {
      const url = String(input);
      if (url.includes('api.open-meteo.com/v1/forecast')) {
        return new Response(JSON.stringify({
          current:{ apparent_temperature:84, uv_index:7, is_day:1 },
          daily:{ sunrise:['2026-09-13T06:58'], sunset:['2026-09-13T19:42'] },
          timezone:'America/New_York',
        }), { status:200, headers:{ 'Content-Type':'application/json' } });
      }
      if (url.includes('air-quality-api.open-meteo.com')) {
        return new Response(JSON.stringify({ current:{ us_aqi:43 } }), { status:200, headers:{ 'Content-Type':'application/json' } });
      }
      return new Response('', { status:404 });
    };
  });

  await page.goto(URL, { waitUntil:'networkidle0' });
  await page.evaluate(theme => {
    localStorage.clear();
    localStorage.setItem('wavelength_theme', theme);
  }, THEME);
  await page.reload({ waitUntil:'networkidle0' });
  await page.waitForSelector('.habit[data-id]');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.habit')).opacity === '1');
  await page.waitForFunction(() => rhythmWeatherReadyGeneration === rhythmWeatherGeneration);

  const home = await page.evaluate(() => {
    const style = selector => {
      const computed = getComputedStyle(document.querySelector(selector));
      return { fontSize:computed.fontSize, lineHeight:computed.lineHeight, fontWeight:computed.fontWeight, color:computed.color, opacity:computed.opacity };
    };
    const cards = [...document.querySelectorAll('.habit')];
    return {
      typography:Object.fromEntries([
        '.date-display .day', '.insights-week-label', '.greeting h1', '.insights h3',
        '.next-wave-eyebrow', '.next-wave-title', '.next-wave-detail', '.next-wave-action', '.cat-tab',
        '.section-title h2', '.section-title .count', '.habit-text', '.habit-target', '.habit-note', '.rhythm-anchor-label',
        '.reset-btn', '.dock-button',
      ].map(selector => [selector, style(selector)])),
      fontFamily:getComputedStyle(document.body).fontFamily,
      firstHabitGeometry:(() => {
        const card = cards[0];
        const icon = card.querySelector('.habit-icon').getBoundingClientRect();
        const checkbox = card.querySelector('.checkbox').getBoundingClientRect();
        const name = card.querySelector('.habit-name').getBoundingClientRect();
        return {
          iconToCheckbox:checkbox.left - icon.right,
          checkboxToName:name.left - checkbox.right,
          nameLeft:name.left,
        };
      })(),
      homeFinalVisual:(() => {
        const allTab = document.querySelector('.cat-tab[data-cat="all"]').getBoundingClientRect();
        const nextWaveCard = document.querySelector('.next-wave-card');
        const nextWaveRect = nextWaveCard.getBoundingClientRect();
        const sectionTitle = document.querySelector('.section-title');
        const titleRect = sectionTitle.getBoundingClientRect();
        const tools = sectionTitle.querySelector('.home-habit-tools');
        const toolButtons = [...tools.querySelectorAll('button')];
        const nextWaveStyle = getComputedStyle(nextWaveCard);
        const reportCardStyle = getComputedStyle(document.querySelector('.report-card'));
        const nextWaveIconStyle = getComputedStyle(document.querySelector('.next-wave-icon'));
        const reportCardIconStyle = getComputedStyle(document.querySelector('.report-card-icon'));
        return {
          categoryOpticalInset:allTab.left - nextWaveRect.left,
          titleAligned:titleRect.left - nextWaveRect.left,
          countText:document.getElementById('doneCount').textContent,
          countInGreeting:document.querySelector('.greeting').contains(document.getElementById('doneCount')),
          toolIds:toolButtons.map(button => button.id),
          toolWidths:toolButtons.map(button => button.getBoundingClientRect().width),
          nextWaveGradient:nextWaveStyle.backgroundImage,
          reportCardGradient:reportCardStyle.backgroundImage,
          nextWaveBorderColor:nextWaveStyle.borderColor,
          reportCardBorderColor:reportCardStyle.borderColor,
          nextWaveIconRadius:nextWaveIconStyle.borderRadius,
          reportCardIconRadius:reportCardIconStyle.borderRadius,
        };
      })(),
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth,
      identityOverflow:cards.filter(card => {
        const identity = card.querySelector('.habit-name');
        return identity && identity.scrollWidth > identity.clientWidth;
      }).map(card => card.dataset.id),
      targetOverflow:cards.filter(card => {
        const target = card.querySelector('.habit-target');
        return target && target.scrollWidth > target.clientWidth;
      }).map(card => card.dataset.id),
      noteOverflow:cards.filter(card => card.querySelector('.habit-note').scrollWidth > card.querySelector('.habit-note').clientWidth).map(card => card.dataset.id),
      anchorOverflow:cards.filter(card => {
        const anchor = card.querySelector('.rhythm-anchor-label');
        return anchor && anchor.scrollWidth > anchor.clientWidth;
      }).map(card => card.dataset.id),
      verticalOverflow:cards.filter(card => {
        const rect = card.getBoundingClientRect();
        return [...card.querySelectorAll('.habit-body > *')].some(child => child.getBoundingClientRect().bottom > rect.bottom + 0.5);
      }).map(card => card.dataset.id),
      habitNoteColor:getComputedStyle(document.querySelector('.habit-note')).color,
      habitSurface:getComputedStyle(document.querySelector('.habit')).backgroundColor,
    };
  });

  assert.equal(await page.$('.greeting p'), null, 'Home has no recurring motivational subtitle or empty spacer paragraph');
  const expectedHomeSizes = {
    '.date-display .day':16, '.insights-week-label':12, '.greeting h1':22,
    '.insights h3':14, '.next-wave-eyebrow':12, '.next-wave-title':17, '.next-wave-detail':14,
    '.next-wave-action':13, '.cat-tab':14, '.section-title h2':14, '.section-title .count':13,
    '.habit-text':16, '.habit-target':14, '.habit-note':14, '.rhythm-anchor-label':13,
    '.reset-btn':12.5, '.dock-button':13,
  };
  for (const [selector, expected] of Object.entries(expectedHomeSizes)) {
    assert.equal(px(home.typography[selector].fontSize), expected, `${selector} uses the approved mobile size`);
  }
  assert.equal(home.typography['.habit-target'].fontWeight, '500', 'habit target remains secondary rather than heavier than its identity');
  assert.match(home.fontFamily, /-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif/, 'the native system stack is explicit');
  assert.equal(home.homeFinalVisual.categoryOpticalInset, 4, 'the first category pill receives a four-pixel optical inset beyond the card edge');
  assert.equal(home.homeFinalVisual.titleAligned, 0, 'the Today’s Habits group remains aligned with the feature card');
  assert.equal(home.homeFinalVisual.countText, '0/21', 'the Home count stays compact and excludes the initially archived medication habit');
  assert.equal(home.homeFinalVisual.countInGreeting, true, 'the global Home count is grouped with the greeting');
  assert.deepEqual(home.homeFinalVisual.toolIds, ['homeManageBtn'], 'one labeled entry sits by the list heading');
  assert.ok(home.homeFinalVisual.toolWidths[0] >= 44, 'the management control retains a 44px tap area');
  assert.equal(home.homeFinalVisual.nextWaveGradient, home.homeFinalVisual.reportCardGradient,
    'Next Wave adopts the Insights card gradient direction');
  assert.notEqual(home.homeFinalVisual.nextWaveBorderColor, home.homeFinalVisual.reportCardBorderColor,
    'Next Wave retains a distinct blue feature border');
  assert.equal(home.homeFinalVisual.nextWaveIconRadius, home.homeFinalVisual.reportCardIconRadius,
    'Next Wave adopts the rounded-square Insights icon tile');
  const headerFlow = await page.evaluate(async () => {
    const header = document.querySelector('header');
    const before = header.getBoundingClientRect().top;
    const position = getComputedStyle(header).position;
    window.scrollTo(0, 300);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const after = header.getBoundingClientRect().top;
    window.scrollTo(0, 0);
    return { before, after, position };
  });
  assert.notEqual(headerFlow.position, 'sticky', 'the Home header is not sticky');
  assert.notEqual(headerFlow.position, 'fixed', 'the Home header is not fixed');
  assert.ok(headerFlow.after <= headerFlow.before - 250, 'the Home header and divider scroll away with the page');
  assert.equal(home.firstHabitGeometry.iconToCheckbox, 9, 'first mobile habit keeps a 9px icon-to-checkbox gap');
  assert.equal(home.firstHabitGeometry.checkboxToName, 9, 'first mobile habit keeps a 9px checkbox-to-name gap');
  assert.equal(home.firstHabitGeometry.nameLeft, 93, 'aligned mobile tracks preserve the existing habit-name left edge');
  await page.evaluate(() => document.getElementById('habitList').classList.add('reorder-mode'));
  await new Promise(resolve => setTimeout(resolve, 250));
  const reorderGeometry = await page.evaluate(() => {
    const card = document.querySelector('#habitList .habit');
    const icon = card.querySelector('.habit-icon').getBoundingClientRect();
    const checkbox = card.querySelector('.checkbox').getBoundingClientRect();
    const name = card.querySelector('.habit-name').getBoundingClientRect();
    return {
      iconToCheckbox:checkbox.left - icon.right,
      checkboxToName:name.left - checkbox.right,
      nameLeft:name.left,
    };
  });
  assert.equal(reorderGeometry.iconToCheckbox, 9, 'mobile Reorder keeps a 9px icon-to-checkbox gap');
  assert.equal(reorderGeometry.checkboxToName, 9, 'mobile Reorder keeps a 9px checkbox-to-name gap');
  assert.equal(reorderGeometry.nameLeft, 93, 'mobile Reorder preserves the habit-name left edge');
  await page.evaluate(() => document.getElementById('habitList').classList.remove('reorder-mode'));
  assert.equal(home.typography['.rhythm-anchor-label'].opacity, '1');
  assert.equal(home.documentWidth, home.viewportWidth, 'Home has no horizontal overflow');
  assert.deepEqual(home.identityOverflow, [], 'shipped habit identities fit without ellipsis');
  assert.deepEqual(home.targetOverflow, [], 'shipped habit targets fit without ellipsis');
  assert.deepEqual(home.noteOverflow, [], 'shipped descriptions fit without ellipsis');
  assert.deepEqual(home.anchorOverflow, [], 'live anchor labels fit without ellipsis');
  assert.deepEqual(home.verticalOverflow, [], 'habit content stays inside fixed cards');
  assert.ok(contrastRatio(home.habitNoteColor, home.habitSurface) >= 4.5, 'habit descriptions meet AA contrast');
  const completedDividerSize = await page.evaluate(() => {
    toggleHabit('wake');
    const divider = document.querySelector('.completed-divider');
    const size = divider ? getComputedStyle(divider).fontSize : null;
    toggleHabit('wake');
    return size;
  });
  assert.ok(completedDividerSize, 'completing a habit renders the completed section label');
  assert.equal(px(completedDividerSize), 12, 'the completed section label stays legible');
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-typography-home-${THEME}.png`), fullPage:false });

  await page.$eval('#homeManageBtn', element => element.click());
  await page.$eval('#manageBtn', element => element.click());
  assert.equal(await page.$eval('#manageCategoryView', element => element.hidden), false);
  const firstManagedId = await page.$eval('#manageCategoryList .manage-habit-row', row => row.dataset.habitId);
  await page.$eval(`#manageCategoryList [data-habit-id="${firstManagedId}"] .manage-habit-row-button`, element => element.click());
  assert.equal(await page.$eval('#habitEditorView', element => element.hidden), false);
  const manage = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('#habitEditorBody .eh-note')];
    const style = selector => getComputedStyle(document.querySelector(selector));
    return {
      sizes:{
        title:style('#habitEditorHeading').fontSize,
        systemTitle:style('.eh-system-title').fontSize,
        note:style('.eh-note').fontSize,
        counter:style('.eh-note-count').fontSize,
        measurementLabel:style('.eh-measurement-label').fontSize,
        measureField:style('.eh-measure-field').fontSize,
        day:style('.eh-day').fontSize,
        button:style('.modal-btn').fontSize,
      },
      maxLengths:[...new Set(inputs.map(input => input.maxLength))],
      counters:[...document.querySelectorAll('#habitEditorBody .eh-note-count')].map(item => item.textContent.trim()),
      notes:inputs.map(input => input.value),
      firstRow:(() => {
        const row = document.querySelector('#habitEditorBody .edit-habit .eh-row');
        const note = row.querySelector('.eh-note').getBoundingClientRect();
        const counter = row.querySelector('.eh-note-count').getBoundingClientRect();
        const parameter = document.querySelector('#habitEditorBody .edit-habit .eh-param-field, #habitEditorBody .edit-habit .eh-shared-schedule-help')?.getBoundingClientRect();
        return {
          noteWidth:note.width,
          noteRight:note.right,
          counterLeft:counter.left,
          counterRight:counter.right,
          counterBottom:counter.bottom,
          noteTop:note.top,
          parameterTop:parameter?.top ?? null,
          noteBottom:note.bottom,
        };
      })(),
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth,
    };
  });
  assert.deepEqual(manage.maxLengths, [32]);
  assert.ok(manage.counters.every((counter, index) => counter === `${manage.notes[index].length} / 32`));
  assert.ok(manage.notes.every(note => note.length <= 32));
  assert.equal(px(manage.sizes.title), 17);
  assert.equal(px(manage.sizes.systemTitle), 15);
  assert.equal(px(manage.sizes.note), 16);
  assert.equal(px(manage.sizes.counter), 12);
  assert.equal(px(manage.sizes.measurementLabel), 14);
  assert.equal(px(manage.sizes.measureField), 14);
  assert.equal(px(manage.sizes.day), 11.5);
  assert.equal(px(manage.sizes.button), 14);
  assert.equal(manage.documentWidth, manage.viewportWidth, 'Manage has no document overflow');
  assert.ok(manage.firstRow.noteWidth >= 200, 'the card-summary input keeps useful editing width');
  assert.ok(manage.firstRow.counterBottom <= manage.firstRow.noteTop, 'summary counter is on the label row above the field');
  assert.ok(manage.firstRow.counterRight <= manage.firstRow.noteRight + 0.5, 'label-row counter stays inside field content width');
  assert.notEqual(manage.firstRow.parameterTop, null, 'system parameter or shared-schedule guidance is present');
  assert.ok(manage.firstRow.parameterTop >= manage.firstRow.noteBottom, 'system parameters or shared-schedule guidance stay below the summary row');
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-typography-manage-${THEME}.png`), fullPage:false });

  await page.evaluate(() => {
    const input = document.querySelector('.eh-note');
    input.value = 'X'.repeat(33);
    input.dispatchEvent(new Event('input', { bubbles:true }));
  });
  await page.$eval('#habitEditorSave', element => element.click());
  assert.equal(await page.$eval('#habitEditorSave', element => element.disabled), true, 'invalid description blocks Save');
  assert.equal(await page.$eval('#habit-error-note', element => !element.hidden && /32/.test(element.textContent)), true, 'description error explains its new budget inline');
  assert.equal(await page.$eval('#habitEditorValidationSummary', element => !element.hidden && /32/.test(element.textContent)), true, 'blocked Save has a visible reason');
  assert.equal(await page.$eval('#habitEditorView', view => !view.hidden), true, 'edited over-limit description keeps editor open');
  assert.equal(await page.$eval('.eh-note-count', counter => counter.textContent.trim()), '33 / 32');
  assert.equal(await page.$eval('.eh-note', input => input.getAttribute('aria-invalid')), 'true');
  assert.equal(await page.evaluate(() => localStorage.getItem(CUSTOM_HABITS_KEY)), null, 'rejected description changes nothing');

  const longToast = await page.evaluate(() => {
    showToast('Use 60 characters or fewer; avoid semicolons, em dashes, “Anchor:”, and comparison phrases');
    const toast = document.getElementById('toast');
    const rect = toast.getBoundingClientRect();
    const computed = getComputedStyle(toast);
    return { left:rect.left, right:rect.right, width:rect.width, whiteSpace:computed.whiteSpace, fontSize:computed.fontSize, textAlign:computed.textAlign };
  });
  assert.ok(longToast.left >= 14, JSON.stringify(longToast));
  assert.ok(longToast.right <= 376, JSON.stringify(longToast));
  assert.equal(longToast.whiteSpace, 'normal');
  assert.equal(longToast.textAlign, 'center');
  assert.equal(px(longToast.fontSize), 14);
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-typography-manage-error-${THEME}.png`), fullPage:false });
  await page.evaluate(() => {
    habitEditorDirty = false;
    editingHabitId = null;
    renderManageCategoryPage();
    showManagementView('manageCategoryView', false);
    closeManagementFlow(true);
  });
  assert.notEqual(await page.$eval('html', element => element.dataset.managementOpen), 'true');
  await page.evaluate(() => {
    localStorage.setItem(CUSTOM_HABITS_KEY, JSON.stringify({ wake:{ note:'L'.repeat(60) } }));
    reloadHabits();
    renderHabits();
  });
  await page.$eval('#homeManageBtn', element => element.click());
  await page.$eval('#manageBtn', element => element.click());
  assert.equal(await page.$eval('#manageCategoryView', element => element.hidden), false);
  await page.$eval('#manageCategoryList [data-habit-id="wake"] .manage-habit-row-button', element => element.click());
  assert.equal(await page.$eval('#habitEditorView', element => element.hidden), false);
  assert.equal(await page.$eval('#habitEditorBody .eh-note', input => input.value.length), 60);
  await page.$eval('#habitEditorSave', element => element.click());
  assert.equal(await page.$eval('#manageCategoryView', element => element.hidden), false);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(CUSTOM_HABITS_KEY)).wake.note.length), 60,
    'unchanged legacy descriptions survive unrelated saves');
  await page.evaluate(() => closeManagementFlow(true));
  assert.notEqual(await page.$eval('html', element => element.dataset.managementOpen), 'true');

  await page.$eval('#navInsights', element => element.click());
  assert.equal(await page.$eval('#insightsView', element => element.hidden), false);
  const insights = await page.evaluate(() => {
    const size = selector => getComputedStyle(document.querySelector(selector)).fontSize;
    return {
      sizes:{
        introTitle:size('.insights-intro h1'), introBody:size('.insights-intro p'), streakLabel:size('.streak-info .label'),
        streakMeta:size('.streak-best'), weeklyTitle:size('.weekly-header h3'), weeklyStat:size('.weekly-header span'),
        dayLabel:size('.week-day .label'), dayCount:size('.week-day .count'), chartLabel:size('.trend-axis-label'),
        sectionLabel:size('.insight-section-label'), reportTitle:size('.report-card-title'), reportDetail:size('.report-card-detail'),
        learningTitle:size('.insight-learning strong'), learningBody:size('.insight-learning p'), progress:size('.insight-progress'),
      },
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth,
    };
  });
  const expectedInsightSizes = {
    introTitle:22, introBody:14, streakLabel:13, streakMeta:12, weeklyTitle:13, weeklyStat:13,
    dayLabel:12, dayCount:11, chartLabel:11, sectionLabel:12, reportTitle:16, reportDetail:14,
    learningTitle:14, learningBody:13.5, progress:12,
  };
  for (const [key, expected] of Object.entries(expectedInsightSizes)) assert.equal(px(insights.sizes[key]), expected, `${key} uses the approved size`);
  assert.equal(insights.documentWidth, insights.viewportWidth, 'Insights has no horizontal overflow');
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-typography-insights-${THEME}.png`), fullPage:false });

  await page.$eval('#navSettings', element => element.click());
  assert.equal(await page.$eval('#settingsView', element => element.hidden), false);
  const settings = await page.evaluate(() => {
    const size = selector => getComputedStyle(document.querySelector(selector)).fontSize;
    return {
      sizes:{
        introTitle:size('.settings-intro h1'), introBody:size('.settings-intro p'), cardTitle:size('.settings-card h2'),
        field:size('.settings-field'), input:size('.settings-field input'), themeStatus:size('.theme-status'),
        themeOption:size('.theme-option'), notificationBody:size('.native-notification-heading p'),
        notificationStatus:size('.native-notification-status'),
      },
      documentWidth:document.documentElement.scrollWidth,
      viewportWidth:innerWidth,
    };
  });
  const expectedSettingsSizes = {
    introTitle:22, introBody:14, cardTitle:15, field:14, input:16, themeStatus:12.5,
    themeOption:14, notificationBody:13, notificationStatus:13,
  };
  for (const [key, expected] of Object.entries(expectedSettingsSizes)) assert.equal(px(settings.sizes[key]), expected, `${key} uses the approved size`);
  assert.equal(settings.documentWidth, settings.viewportWidth, 'Settings has no horizontal overflow');
  await page.screenshot({ path:path.join(SHOT_DIR, `wavelength-typography-settings-${THEME}.png`), fullPage:false });

  assert.deepEqual(runtimeErrors, []);
  console.log(`typography and concise-description 390px Edge flow passed (${THEME})`);
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => { if (browser) await browser.close(); });
