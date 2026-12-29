// P328: 할 일 목록·위쪽 알약 목록·대화에서 보기·예약 목록에서 세션 이름을 누르면 모두 store.js goSession 하나로 간다(판의 navigateTo)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 화면 모듈(store.js → perf.js)이 읽는 브라우저 값
globalThis.location = globalThis.location || { search: '' };
globalThis.requestAnimationFrame = globalThis.requestAnimationFrame || (() => 0);
const { goSession, getState } = await import('../src/renderer/store.js');
const read = (f) => fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8');

test('goSession: 판의 navigateTo로 옵션 그대로, 갈 수 없으면 아무것도 하지 않는다', () => {
  const st = getState(), had = st.navigateTo, calls = [];
  try {
    st.navigateTo = null;
    assert.equal(goSession('x'), undefined);
    st.navigateTo = (id, o) => calls.push([id, o]);
    goSession(null);
    assert.deepEqual(calls, []);
    goSession('s1'); goSession('s2', { focusTerminal: true });
    assert.deepEqual(calls, [['s1', undefined], ['s2', { focusTerminal: true }]]);
  } finally { st.navigateTo = had; }
});

test('할 일 목록·위쪽 알약 목록·예약 목록이 goSession을 쓴다(휴대폰 시트는 그 화면의 길)', () => {
  const dj = read('Decisions.jsx');
  assert.match(dj, /const go = \(id\) => \{ setOpen\(false\); goSession\(id\); \};/);
  assert.match(dj, /<DecisionList onGo=\{\(id\) => \{ setOpen\(false\); if \(onOpen\) onOpen\(id\); \}\} \/>/);
  assert.match(read('Chrome.jsx'), /const go = \(id\) => goSession\(id\);/);
  assert.match(read('ConvoJump.jsx'), /goSession\(id\); \};/);
  assert.match(read('Schedules.jsx'), /data-action="rp-go" onClick=\{\(\) => goSession\(v\.target\)\}/);
});

test('판의 navigateTo: 내 대화가 열려 있으면 ★ 세션은 그 화면에서, 나머지는 내 대화를 닫고 캔버스로', () => {
  assert.match(read('Canvas.jsx'), /if \(getState\(\)\.talksOpen\) \{ if \(!viewOnly && getState\(\)\.talkGo && getState\(\)\.talkGo\(id\)\) return; setTalksOpen\(false\); \}/);
});
