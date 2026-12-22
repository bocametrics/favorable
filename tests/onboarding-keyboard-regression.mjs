import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');

test('only keyboard-sized viewport changes during water editing hide the footer',()=>{
  const src=html.match(/function starterKeyboardViewport\([^]*?\n}\n/);
  assert.ok(src,'onboarding needs an isolated keyboard viewport policy');
  const height=runInNewContext(src[0]+'\nstarterKeyboardViewport');
  const state={height:510,layoutHeight:844,scale:1,editing:true,wasOpen:false};
  assert.equal(height(state),510);
  assert.equal(height({...state,height:810}),0); // Small browser chrome changes aren't a keyboard.
  assert.equal(height({...state,editing:false}),0); // No keyboard mode on Welcome or unfocused.
  assert.equal(height({...state,editing:false,wasOpen:true}),510); // Keep the footer out during dismissal.
  assert.equal(height({...state,height:844,wasOpen:true}),0);
  assert.equal(height({...state,scale:1.5}),0); // Preserve pinch zoom.
  assert.match(html, /#firstRunWelcome\[data-keyboard-open\] \.first-run-actions\s*\{\s*display:none/);
});

test('Brush teeth has punctuation-free guidance, remains optional, and is included in suggestions by default',()=>{
  const row=html.match(/^\s*\{ id:'brush-teeth'.*$/m)[0];
  assert.match(row,/note:'Brush for 2 minutes'/);
  assert.match(row,/measurement:'check', initiallyActive:false, context:\{ recommend:true \}/);
});
