// 할 일 카드 합치기(2026-12-10 사람 요청) 창 단위 시험:
// 1) 결정·실행·확인은 보이는 꼬리표 하나(결정)와 한 몸통(보기 단추 + 늘 자유 답 칸), 나중에·폭주는 그대로
// 2) 보기 단추는 앞세우지 않는다(primary 없음), 추천 보기 꼬리는 작은 표식으로
// 3) 넘침 버그 불변식: 목록·미니 창 칸은 minmax(0, 1fr), 보기 단추는 여러 줄로 감긴다(PC·휴대폰)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kindWord, kindClass, choicesOf, recSplit, MERGED_KINDS } from '../src/renderer/lib/decisions.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(HERE, '..', 'src', 'renderer', p), 'utf8');

test('할 일 카드 합치기: 결정·실행·확인은 꼬리표 하나, 나중에·폭주는 그대로', () => {
  assert.deepEqual(MERGED_KINDS, ['decide', 'do', 'check']);
  for (const k of MERGED_KINDS) { assert.equal(kindWord(k), 'userTasks.kind.decide', k); assert.equal(kindClass(k), 'decide', k); }
  assert.equal(kindWord('later'), 'userTasks.kind.later'); assert.equal(kindClass('later'), 'later');
  assert.equal(kindWord('guard'), 'userTasks.kind.guard'); assert.equal(kindClass('guard'), 'guard');
  assert.equal(kindWord('zzz'), 'userTasks.kind.decide');
});

test('할 일 카드 합치기: 보기 단추(결정 보기 · 확인 됐다/안 됐다 · 실행 했음), 추천 꼬리는 표식으로', () => {
  assert.deepEqual(choicesOf({ kind: 'decide', options: ['A안: 빠르게 (권장)', 'B안'] }).map((c) => [c.act, c.value, c.text, c.rec]), [['answer', 'A안: 빠르게 (권장)', 'A안: 빠르게', true], ['answer', 'B안', 'B안', false]]);
  assert.deepEqual(choicesOf({ kind: 'decide', options: [] }), []);
  assert.deepEqual(choicesOf({ kind: 'check' }).map((c) => c.act), ['ok', 'fail']);
  assert.deepEqual(choicesOf({ kind: 'do' }).map((c) => c.act), ['did']);
  assert.deepEqual(choicesOf({ kind: 'later' }).map((c) => c.act), ['did'], '띄워진 나중에 카드는 했음');
  for (const [o, want] of [['X (recommended)', ['X', true]], ['X（추천）', ['X', true]], ['(권장)', ['(권장)', false]], ['Y', ['Y', false]]]) assert.deepEqual([recSplit(o).text, recSplit(o).rec], want, o);
});

test('할 일 카드 합치기: 한 몸통에 보기는 primary가 아니고 자유 답 칸은 늘 있다(PC·휴대폰)', () => {
  const D = read('Decisions.jsx');
  const body = D.slice(D.indexOf('function AnswerBody('), D.indexOf('// P502: 목표 레인 카드.'));
  assert.ok(body.length > 100, 'AnswerBody가 있다');
  assert.ok(!/function (DecideBody|DoBody|CheckBody)\(/.test(D), '옛 몸통 셋은 걷음');
  const opt = body.slice(body.indexOf('mt-dc-opt'), body.indexOf('mt-dc-opt') + 200);
  assert.ok(!/primary/.test(opt), '보기 단추는 primary가 아니다');
  assert.match(body, /data-field="decision-text"/); assert.ok(!/choices\.length\s*===?\s*0\s*&&[^\n]*decision-text/.test(body), '자유 답 칸은 보기 수와 상관없이');
  assert.match(D, /<AnswerBody d=\{d\}/);
  const M = read('MobileApp.jsx');
  const card = M.slice(M.indexOf('export function TodoCard('), M.indexOf('// 세션 줄 하나.'));
  assert.ok(!/writing/.test(card), '휴대폰도 답 쓰기 단추 없이 칸이 늘 보인다');
  assert.match(card, /data-role="mp-todo-reply"/);
  assert.ok(!/mt-mp-btn' \+ \(i === 0 \? ' pri'/.test(card), '첫 보기를 앞세우지 않는다');
});

test('넘침 불변식: 목록·미니 창 칸은 minmax(0, 1fr), 보기 단추는 감기고 카드 안 줄은 줄어든다', () => {
  const css = read('styles.css');
  assert.match(css, /\.mt-dc-list, \.mt-sm-todopop, \.mt-sm-todopop-body \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.mt-btn\.mt-dc-opt \{[^}]*height: auto;[^}]*max-width: 100%;[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/);
  assert.match(css, /\.mt-dc-row > \*, [^{]*\{ min-width: 0; \}/);
  assert.match(css, /\.mt-dc-name \{ min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
  // .mt-btn.mt-dc-opt가 .mt-btn.small(높이 24px, nowrap)보다 뒤에 있어야 이긴다
  assert.ok(css.indexOf('.mt-btn.mt-dc-opt {') > css.indexOf('.mt-btn.small {'));
  const m = read('mobile.css');
  assert.match(m, /\.mt-mp-todo \.mt-mp-acts > \.mt-mp-btn \{ max-width: 100%; min-width: 0; overflow-wrap: anywhere; \}/);
  assert.match(m, /\.mt-mp-todo \.mt-mp-q, \.mt-mp-todo \.mt-mp-why \{ overflow-wrap: anywhere; \}/);
});

// 휴대폰 세션 화면 아래 대기 글 줄(할 일 답이 대기 글이 된 것 포함): 긴 글이 grid 칸을 늘려 바로 보내기·취소가 화면 오른쪽 밖으로 밀리던 버그(2026-12-12)
test('넘침 불변식: 휴대폰 대기 글 줄은 minmax(0, 1fr) 칸, 글은 줄임표, 단추는 줄지 않는다', () => {
  const m = read('mobile.css');
  assert.match(m, /\.mt-mp-queue \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(m, /\.mt-mp-queue \.q \{[^}]*display: flex;[^}]*min-width: 0;/);
  assert.match(m, /\.mt-mp-queue \.q span \{[^}]*flex: 1;[^}]*min-width: 0;[^}]*overflow: hidden;[^}]*white-space: nowrap;[^}]*text-overflow: ellipsis;/);
  assert.match(m, /\.mt-mp-queue \.q button \{[^}]*flex: none;[^}]*white-space: nowrap;/);
});
