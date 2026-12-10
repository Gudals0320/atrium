// 사이드바로 세션을 옮기면 명령줄 받는 이 태그를 바로 그 세션으로 바꾼다(lib/cmd-input.js sideTag)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sideTag, autoTag } from '../src/renderer/lib/cmd-input.js';

test('사이드바 이동: 빈 명령줄이면 그 세션 태그를 넣고 임시로 둔다', () => {
  assert.deepEqual(sideTag('', 'b'), { text: '@b ', auto: 'b' });
  // 임시 태그라 판 누르기(autoTag)도 다음에 따라간다
  assert.deepEqual(autoTag(sideTag('', 'b'), 'c'), { text: '@c ', auto: 'c' });
});

test('사이드바 이동: 확정된 태그(사람이 고친 것)도 바꾸고 본문은 그대로 둔다', () => {
  assert.deepEqual(sideTag('@a ', 'b'), { text: '@b ', auto: 'b' }, '쳤다 지워 확정된 태그만');
  assert.deepEqual(sideTag('@a 할 일 해 줘', 'b'), { text: '@b 할 일 해 줘', auto: 'b' });
  assert.deepEqual(sideTag('@a @c @all 둘 다', 'b'), { text: '@b 둘 다', auto: 'b' }, '여러 태그는 하나로');
  assert.deepEqual(sideTag('@a\n둘째 줄', 'b'), { text: '@b 둘째 줄', auto: 'b' });
});

test('사이드바 이동: 태그 없는 본문은 앞에 태그를 붙이고, 글 중간의 @이름은 건드리지 않는다', () => {
  assert.deepEqual(sideTag('할 일', 'b'), { text: '@b 할 일', auto: 'b' });
  assert.deepEqual(sideTag('  할 일 @a 보고', 'b'), { text: '@b 할 일 @a 보고', auto: 'b' });
  assert.deepEqual(sideTag('메일 x@a 로', 'b'), { text: '@b 메일 x@a 로', auto: 'b' });
});

test('사이드바 이동: 이름이 없으면 손대지 않는다', () => {
  assert.deepEqual(sideTag('@a 글', null), { text: '@a 글', auto: null });
});

test('판 누르기(autoTag)의 옛 규칙은 그대로: 고친 글은 손대지 않는다(P176 불변식)', () => {
  assert.deepEqual(autoTag({ text: '@a 할 일', auto: 'a' }, 'b'), { text: '@a 할 일', auto: null });
  assert.deepEqual(autoTag({ text: '@x ', auto: null }, 'a'), { text: '@x ', auto: null });
});

test('사이드바 세션 줄(누르기·Enter)이 sidetag를 보내고, 세션 맵이 열린 동안은 보내지 않는다', () => {
  const src = fs.readFileSync(new URL('../src/renderer/Sidebar.jsx', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function goSession('), src.indexOf('function goSession(') + 300);
  assert.match(fn, /focusSession\(sid\)/);
  assert.match(fn, /'sidetag'/);
  assert.match(fn, /!st\.missionOpen/);
  assert.match(src, /onClick=\{\(\) => \{ setCursor\(r\.id\); goSession\(s\.sessionId\); \}\}/, '세션 줄 누르기');
  assert.match(src, /else if \(r\.type === 'session'\) goSession\(r\.s\.sessionId\);/, '세션 줄 Enter');
  const bar = fs.readFileSync(new URL('../src/renderer/CommandBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /addEventListener\('sidetag'/);
  const gaze = fs.readFileSync(new URL('../src/renderer/GazeTag.jsx', import.meta.url), 'utf8');
  assert.match(gaze, /addEventListener\('sidetag', onClick\)/);
});
