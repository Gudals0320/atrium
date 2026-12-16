// 감사 PC 4: 빠른 찾기에서 검색어를 바꾸고 바로 Enter를 누르면 이전 검색어의 결과(이전 세션)로 갔다(lib/search-ui.js searchEnter·freshResults)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { searchEnter, freshResults } from '../src/renderer/lib/search-ui.js';

test('결과가 옛 검색어의 것이면 Enter는 가지 않고 새 결과를 기다린다', () => {
  assert.equal(searchEnter({ q: 'worker', resQ: 'solo', pending: true }), 'wait');
  assert.equal(searchEnter({ q: 'worker', resQ: 'worker', pending: false }), 'go');
  assert.equal(searchEnter({ q: ' worker ', resQ: 'worker', pending: true }), 'go'); // 빈칸만 다르면 같은 결과
  assert.equal(searchEnter({ q: 'worker', resQ: 'solo', pending: false }), 'none'); // 실패해 기다릴 것도 없음
  assert.equal(searchEnter({ q: '  ', resQ: '', pending: false }), 'none');
});

test('옛 검색어의 결과는 누르기로도 열지 않는다', () => {
  assert.equal(freshResults('worker', 'solo'), false);
  assert.equal(freshResults('worker', 'worker'), true);
  assert.equal(freshResults('', ''), false);
});

test('Search.jsx가 결과의 검색어를 함께 두고 기다린 Enter를 새 결과로 넘긴다', () => {
  const s = fs.readFileSync(new URL('../src/renderer/Search.jsx', import.meta.url), 'utf8');
  assert.match(s, /setResQ\(query\)/);
  assert.match(s, /searchEnter\(\{ q, resQ, pending \}\)/);
  assert.match(s, /if \(fresh\) go\(r\)/);
  assert.doesNotMatch(s, /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); go\(res\[pick\]\); \}/);
});
