import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const section = (from, to) => {
  const start = html.indexOf(from), end = html.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `Missing source: ${from}`);
  return html.slice(start, end);
};

test('rendered water settings distinguish the goal, amount per tap, and check-off', () => {
  const markup = runInNewContext(section('function starterWaterFields()', 'function syncStarterCount()') + '\nstarterWaterFields()', {
    starterDraft:{ water:true, values:{ target:'60', step:'12', unit:'oz' } }, escapeHtml: String,
    STARTER_WATER_UNITS:['oz','mL','L','cups'], starterFieldError:id => `<small id="${id}-error" hidden></small>`,
  });
  assert.match(markup, /<label for="onboardingWaterGoal">Daily goal<\/label>/);
  assert.match(markup, /<label for="onboardingWaterStep">Add per tap<\/label>/);
  assert.match(markup, /<input id="onboardingWaterGoal"[^>]*data-onboarding-value="target"[^>]*aria-describedby="onboardingWaterGoalUnit"[^>]*value="60"/);
  assert.match(markup, /<input id="onboardingWaterStep"[^>]*data-onboarding-value="step"[^>]*aria-describedby="onboardingWaterStepHelp onboardingWaterStepUnit"[^>]*value="12"/);
  assert.equal([...markup.matchAll(/data-onboarding-water-unit>oz<\/span>/g)].length,2);
  assert.match(markup, /Each tap on the habit adds this amount toward your daily goal\./);
  assert.match(markup, /Leave both amounts blank to use Check once\./);
});

test('water input sizing prevents the sub-16px iOS focus-zoom trigger without a global zoom clamp', () => {
  const css = section('.first-run-fields { padding:', '.first-run-toolbar {');
  const rule = css.match(/#onboardingWaterFields :is\(input,select\)\s*\{([^}]+)\}/);
  assert.ok(rule && /font-size:\s*(?:16px|max\([^;]*16px[^;]*\));/.test(rule[1]), 'water inputs need a 16px minimum font size');
  assert.doesNotMatch(html.match(/<meta name="viewport"[^>]+>/)[0], /maximum-scale|user-scalable/i);
});

test('the Home offer names Local conditions as an optional action in Settings', () => {
  const offer = section('function showStarterWeatherOffer()', 'function changeStarterWeather(');
  assert.match(offer, /To check local conditions, Favorable can send coordinates to Open-Meteo for weather and air quality\. You can turn this on later in Settings\./);
  assert.match(offer, /starterButton\('starterWeatherLater','Not now'\)/);
});
