// 여러 개 고르기(Ctrl 누르기·빈 판 끌기)와 일괄 보관·삭제의 순수 함수 시험.
// selectTag(lib/cmd-input.js): 앞머리 태그 묶음 = 고른 세션 전부, 본문은 그대로. gazeTag: 고른 태그를 시선이 덮지 않는다. groupBarPlace·ctrlNoBox(lib/multi-select.js): 막대 자리, Ctrl 상자는 빈 판·영역에서만.
// closeKeyTargets(lib/keys.js, P22): Delete는 여럿이면 many(같은 CloseDialog 일괄 흐름)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectTag, autoTag, autoTagText } from '../src/renderer/lib/cmd-input.js';
import { gazeTag } from '../src/renderer/lib/gaze-pick.js';
import { groupBarPlace, ctrlNoBox } from '../src/renderer/lib/multi-select.js';
import { closeKeyTargets } from '../src/renderer/lib/keys.js';

test('selectTag: 빈 명령줄에 고른 세션 모두', () => {
  assert.deepEqual(selectTag({ text: '', auto: null }, ['a', 'b']), { text: '@a @b ', auto: ['a', 'b'] });
});
test('selectTag: 고르기가 바뀌면 앞머리만 바뀌고 본문은 그대로', () => {
  assert.deepEqual(selectTag({ text: '@a @b 안녕', auto: null }, ['a', 'b', 'c']), { text: '@a @b @c 안녕', auto: ['a', 'b', 'c'] });
  assert.deepEqual(selectTag({ text: '@a @b @c 안녕', auto: null }, ['b']), { text: '@b 안녕', auto: ['b'] });
  assert.deepEqual(selectTag({ text: '본문만', auto: null }, ['a', 'b']), { text: '@a @b 본문만', auto: ['a', 'b'] });
  assert.deepEqual(selectTag({ text: '@x 여러 줄\n둘째', auto: null }, ['a', 'b']), { text: '@a @b 여러 줄\n둘째', auto: ['a', 'b'] });
});
test('selectTag: 풀리면 저절로 넣은 묶음 그대로일 때만 뺀다', () => {
  assert.deepEqual(selectTag({ text: '@a @b ', auto: ['a', 'b'] }, []), { text: '', auto: null });
  assert.deepEqual(selectTag({ text: '@a @b 본문', auto: ['a', 'b'] }, []), { text: '본문', auto: null });
  assert.deepEqual(selectTag({ text: '@a @b 본문', auto: null }, []), { text: '@a @b 본문', auto: null }); // 사람이 고친 뒤
  assert.deepEqual(selectTag({ text: '@a 본문', auto: ['a', 'b'] }, []), { text: '@a 본문', auto: null });
});
test('autoTag(P176)는 묶음 태그도 저절로 넣은 것으로 안다', () => {
  assert.equal(autoTagText(['a', 'b']), '@a @b ');
  assert.equal(autoTagText('a'), '@a ');
  assert.deepEqual(autoTag({ text: '@a @b ', auto: ['a', 'b'] }, 'c'), { text: '@c ', auto: 'c' }); // 여럿 고른 뒤 그냥 누르기 = 그 하나
  assert.deepEqual(autoTag({ text: '@a @b ', auto: ['a', 'b'] }, null), { text: '', auto: null }); // 빈 판 누르기 = 지움
  assert.deepEqual(autoTag({ text: '사람 글', auto: null }, 'c'), { text: '사람 글', auto: null }); // P176 그대로
});
test('gazeTag: 고른 태그(by select)는 시선이 덮지 않는다', () => {
  const st = { text: '@a @b ', auto: ['a', 'b'], by: 'select' };
  assert.equal(gazeTag(st, 'z', {}, autoTag), st);
  assert.equal(gazeTag(st, 'z', { release: true }, autoTag), st);
});
test('groupBarPlace: 무리 위, 자리가 없으면 아래, 둘 다 없으면 화면 안', () => {
  const screen = { width: 1200, height: 800 };
  const rs = [{ x: 100, y: 300, w: 200, h: 100 }, { x: 400, y: 320, w: 200, h: 100 }];
  const a = groupBarPlace(rs, { x: 0, y: 0, zoom: 1 }, screen, 34);
  assert.equal(a.row, 'above'); assert.equal(a.x, 350); assert.equal(a.y, 300 - 8 - 34);
  const b = groupBarPlace(rs, { x: 0, y: -250, zoom: 1 }, screen, 34);
  assert.equal(b.row, 'below'); assert.equal(b.y, 420 - 250 + 8);
  const c = groupBarPlace([{ x: 0, y: 0, w: 1000, h: 1000 }], { x: 0, y: 0, zoom: 1 }, screen, 34);
  assert.equal(c.row, 'inside');
  assert.equal(groupBarPlace([], { x: 0, y: 0, zoom: 1 }, screen), null);
});
test('closeKeyTargets(P22): 여럿 고른 Delete는 many', () => {
  const sessions = new Map([['1', {}], ['2', {}]]);
  assert.deepEqual(closeKeyTargets({ key: 'Delete' }, { selected: ['1', '2'], sessions }), { many: ['1', '2'] });
  assert.deepEqual(closeKeyTargets({ key: 'Delete' }, { selected: ['1'], sessions }), { one: '1' });
  assert.equal(closeKeyTargets({ key: 'Delete', ctrlKey: true }, { selected: ['1', '2'], sessions }), null);
});
test('ctrlNoBox: Ctrl+끌기 상자는 빈 판·영역 바탕에서만, Shift는 어디서나', () => {
  assert.equal(ctrlNoBox({ ctrl: true, shift: false, nodeType: 'session' }), true); // 노드 머리 Ctrl+끌기 = 붙여 묶기(H5), 터미널 Ctrl+누르기 = 링크
  assert.equal(ctrlNoBox({ ctrl: true, shift: false, nodeType: 'memo' }), true);
  assert.equal(ctrlNoBox({ ctrl: true, shift: false, nodeType: 'region' }), false);
  assert.equal(ctrlNoBox({ ctrl: true, shift: false, nodeType: 'wtarea' }), false);
  assert.equal(ctrlNoBox({ ctrl: true, shift: false, nodeType: null }), false); // 빈 판
  assert.equal(ctrlNoBox({ ctrl: true, shift: true, nodeType: 'session' }), false);
  assert.equal(ctrlNoBox({ ctrl: false, shift: true, nodeType: 'session' }), false);
});
