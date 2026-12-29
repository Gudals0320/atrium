// P107 단위 시험: 작업 중 테두리 빛. 판 노드 둘레(.mt-node-run, P85)의 조건과 판 설정 workLight(lib/work-light.js).
// 설정 켬이면 움직임 줄이기에서도 돎(기본 켬), Windows 설정 따름은 no-preference에서만, 끔은 멈춘 고리, 내 대화가 판을 덮은 동안 판 둘레는 멈춤, 두 사전
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyWorkLight, applyCover, workLightOf, LIGHT_MODES } from '../src/renderer/lib/work-light.js';
import { SETTINGS, WORK_LIGHT, normalizePatch, DEFAULTS } from '../../backend/src/settings.mjs';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const noComments = (s) => s.replace(/\/\*[^]*?\*\//g, '');

test('설정 값: 기본 켬, 모르는 값은 켬, 문서 뿌리 data-work-light에 적는다, 판을 덮는 화면은 data-board-covered(문서가 없어도 던지지 않는다), 백엔드 선택지와 같다', () => {
  assert.deepEqual(LIGHT_MODES, ['on', 'system', 'off']);
  assert.deepEqual(WORK_LIGHT, LIGHT_MODES, '백엔드 settings.mjs와 같은 선택지');
  assert.equal(workLightOf(null), 'on'); assert.equal(workLightOf({}), 'on'); assert.equal(workLightOf({ workLight: 'blink' }), 'on');
  assert.equal(workLightOf({ missionLight: 'off' }), 'on', '옛 이름(릴리즈 전)은 읽지 않는다');
  for (const m of LIGHT_MODES) assert.equal(workLightOf({ workLight: m }), m);
  const doc = { documentElement: { dataset: {} } };
  assert.equal(applyWorkLight({ workLight: 'off' }, doc), 'off'); assert.equal(doc.documentElement.dataset.workLight, 'off');
  assert.equal(applyWorkLight(null, doc), 'on'); assert.equal(doc.documentElement.dataset.workLight, 'on');
  assert.equal(applyWorkLight({ workLight: 'system' }, null), null);
  assert.equal(applyWorkLight({ workLight: 'system' }, {}), null);
  assert.equal(applyCover(true, doc), true); assert.equal(doc.documentElement.dataset.boardCovered, '1');
  assert.equal(applyCover(false, doc), false); assert.ok(!('boardCovered' in doc.documentElement.dataset), '닫으면 지운다');
  assert.equal(applyCover(true, null), null);
});

test('판 설정 workLight: 고르기(on 기본, system, off), 다른 값은 거부, 창이 settings.updated로 따른다, 내 대화 덮개를 문서 뿌리에', () => {
  assert.equal(SETTINGS.workLight.type, 'choice');
  assert.equal(DEFAULTS.workLight, 'on', '사용자의 PC는 늘 움직임 줄이기라 기본은 켬');
  assert.ok(!('missionLight' in SETTINGS), '옛 이름은 없다(릴리즈 전이라 옮기기 없음)');
  assert.match(SETTINGS.workLight.label, /보드/);
  assert.deepEqual(normalizePatch({ workLight: 'system' }), { workLight: 'system' });
  assert.deepEqual(normalizePatch({ workLight: ' off ' }), { workLight: 'off' });
  assert.throws(() => normalizePatch({ workLight: 'blink' }), (e) => e.code === 'bad_request');
  assert.throws(() => normalizePatch({ missionLight: 'on' }), (e) => e.code === 'bad_request');
  const store = read('store.js');
  assert.match(store, /function putSettings\(s\) \{[^\n]*applyWorkLight\(s\);/, '설정을 받으면(처음 읽기·settings.updated) 문서 뿌리에 적는다(PC 창·웹·휴대폰)');
  const talks = store.slice(store.indexOf('export function setTalksOpen('), store.indexOf('\n}', store.indexOf('export function setTalksOpen(')));
  assert.match(talks, /applyCover\(!!v\); changed\(\);/, '내 대화를 열고 닫을 때 문서 뿌리에');
  const st = read('Settings.jsx');
  assert.match(st, /<WorkLightSetting settings=\{settings\} \/>/, '설정 › 일반에 칸');
  assert.match(st, /api\.call\('settings\.set', \{ key: 'workLight', value: mode \}\)/);
  assert.match(st, /LIGHT_MODES\.map/, '켬 / Windows 설정 따름 / 끔 세 단추');
});

test('두 사전: workLight 글이 같은 키로 둘 다 있다(판 노드를 말한다)', () => {
  const keys = ['name', 'on', 'system', 'off', 'hint', 'note'];
  for (const d of [en, ko]) for (const k of keys) assert.ok(typeof d.workLight[k] === 'string' && d.workLight[k].length > 0, k);
  assert.deepEqual(Object.keys(en.workLight).sort(), Object.keys(ko.workLight).sort());
  assert.ok(!en.missionLight && !ko.missionLight, '옛 키는 지웠다');
  assert.equal(en.workLight.name, 'Working session light'); assert.equal(ko.workLight.name, '작업 중 테두리 빛');
  assert.match(ko.workLight.system, /Windows/); assert.match(en.workLight.system, /Windows/);
  assert.match(ko.workLight.hint, /보드/);
  assert.match(en.workLight.hint, /board/);
});

test('CSS 판 노드 둘레: 설정을 따른다(켬은 움직임 줄이기에서도 돎, system은 움직임 줄이기에서 멈춤, 끔은 늘 멈춤), 내 대화가 판을 덮은 동안 멈춤, 모양·속도·가벼운 판은 그대로', () => {
  const css = read('styles.css'), body = noComments(css);
  assert.match(body, /\.mt-node-run > i \{[^}]*animation: mt-run 2\.6s linear infinite; \}/, '모양·속도(2.6초, 부드럽게) 그대로');
  assert.match(body, /\nhtml\[data-work-light="off"\] \.mt-node-run > i \{ animation: none; background: var\(--run\); \}/, '끔: 늘 멈춘 고리(움직임 줄이기 모양)');
  assert.match(body, /\nhtml\[data-board-covered="1"\] \.mt-node-run > i \{ animation-play-state: paused; \}/, '판을 덮은 동안 멈춤');
  assert.match(body, /\nhtml\[data-board-covered="1"\] \.react-flow \*, html\[data-board-covered="1"\] \.react-flow \*::before, html\[data-board-covered="1"\] \.react-flow \*::after \{ animation-play-state: paused !important; \}/, '덮개 뒤 판의 다른 움직임(응답 필요 깜빡임 등)도 멈춤(no-preference GPU, 작업 기록)');
  const reduced = body.slice(body.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(reduced, /html\[data-work-light="system"\] \.mt-node-run > i \{ animation: none; background: var\(--run\); \}/, 'system: 움직임 줄이기에서 멈춤');
  assert.ok(!/\n\s*\.mt-node-run > i \{ animation: none/.test(reduced), '켬(값 없음 포함)은 움직임 줄이기에서도 돈다(조건 없는 멈춤 규칙이 없다)');
  assert.match(body, /html\.mt-lite \.mt-node-run, html\.mt-lite \.mt-splash-lit \{ display: none !important; \}/, '가벼운 판은 그대로 숨긴다');
  assert.ok(!/\.mt-node-run[^{]*\{[^}]*steps\(/.test(body), '판 둘레는 부드럽게(steps 없음)');
});
