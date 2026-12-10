// 바깥 입구 창 쪽 불변식: 설정 › 연결에 "바깥 입구" 쪽이 키 다음에 판이 /entry를 알 때만 보인다, 찾기 칸, Thread 출처 표식(entry), 사전 en·ko 짝
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { navOf, pageLabel, pageDesc, PAGE_ICON, ITEMS } from '../src/renderer/lib/settings-nav.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const S = { sleepAfterMin: 1, archiveDays: 1 };
test('바깥 입구 쪽: 연결 묶음에서 키 다음, settings.get entries가 있을 때만', () => {
  const on = navOf(S, [], false, { keys: true, entries: true }).find((g) => g.group === 'connect').pages;
  assert.deepEqual(on.slice(0, 2), ['keys', 'entries']);
  const off = navOf(S, [], false, { keys: true }).find((g) => g.group === 'connect').pages;
  assert.ok(!off.includes('entries'), '옛 판(입구를 모르는 백엔드)에는 쪽이 없다');
  assert.equal(pageLabel('entries'), 'entry.page'); assert.equal(pageDesc('entries'), 'entry.desc'); assert.equal(PAGE_ICON.entries, 'plug');
  assert.ok(ITEMS.some((x) => x.page === 'entries' && x.hint === 'entry.searchHint'));
});
test('바깥 입구 글: en·ko 열쇠가 같고, Thread 출처·카드 표식·지우기 확인 글이 있다', () => {
  const keys = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, pre + k + '.') : [pre + k]));
  assert.deepEqual(keys(en.entry).sort(), keys(ko.entry).sort());
  for (const d of [en, ko]) { assert.ok(d.items.source.entry); assert.ok(d.node.entryTitle.includes('{name}')); assert.ok(d.backend.entryDelete.includes('{name}')); }
  const thread = fs.readFileSync(new URL('../src/renderer/Thread.jsx', import.meta.url), 'utf8');
  assert.match(thread, /it\.source === 'entry' && it\.via/, 'Thread 줄은 입구 이름을 보인다(사람 글 bar와 가른다)');
  const tab = fs.readFileSync(new URL('../src/renderer/Entries.jsx', import.meta.url), 'utf8');
  assert.ok(!/localStorage|sessionStorage/.test(tab), '한 번 보이는 토큰을 창 저장소에 남기지 않는다');
});
