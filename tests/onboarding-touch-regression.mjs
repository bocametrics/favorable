import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const onboardingStyle = style.slice(style.indexOf('#firstRunWelcome:not([hidden])'), style.indexOf('.first-run-actions .modal-btn'));

test('the actual Welcome and Review scroll surface and footer opt into pan and pinch without double-tap zoom', () => {
  for (const [id, selector] of [['onboardingBody','.first-run-body'], ['onboardingActions','.first-run-actions']]) {
    assert.match(html, new RegExp(`class="${selector.slice(1)}" id="${id}"`));
    const name = selector.replace('.', '\\.');
    assert.match(onboardingStyle, new RegExp(`${name}\\b[^{}]*\\{[^{}]*touch-action:\\s*manipulation\\s*;`), `${id} needs fast taps including card gaps and non-button content`);
  }
  assert.doesNotMatch(html.match(/<meta name="viewport"[^>]+>/)[0], /maximum-scale|minimum-scale|user-scalable/i);
  assert.match(onboardingStyle, /\.first-run-body\s*\{[^}]*overflow-y:\s*auto\b/);
});
