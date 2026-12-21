// heavy: 무거운 작업 차례(atrium heavy)·시험 병렬 제한·시험 임시 뿌리 자리·워크트리 node_modules 잇기의 불변식.
// 2026-12-21: 워커들이 backend·app 전체 시험과 앱 빌드를 겹쳐 돌려 PC가 멈추듯 느려졌고(p257·p428 시간 초과), 워크트리마다 npm ci를 돌렸다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { HeavyTurns } from '../src/heavy.mjs';
import { runHeavy, splitHeavyArgv, commandLine, queueLine } from '../src/heavy-run.mjs';
import { sameLock, depsPlan, linkDeps } from '../src/wt-deps.mjs';
import { dropLinks } from '../src/wt-leftovers.mjs';
import { testArgs, concurrencyOf, lowersPriority, pickBase, gitAbove, removeRunRoot, makeRunRoot } from '../../scripts/test-tmp.mjs';
import { VERB_NAMES, verbsOf } from '../src/cli-contract.mjs';
import { ATRIUM_ALLOW, testTmpEnvOf } from '../src/branch.mjs';
import { ALLOW_VERBS } from '../src/atrium-allow.mjs';
import { SETTINGS, normalizePatch } from '../src/settings.mjs';
import { TEXTS as LAND } from '../src/texts/land.mjs';
import { Backend } from '../src/backend.mjs';
import { newRuntime } from '../src/state.mjs';

const fake = ({ slots = 1, alive = () => true } = {}) => {
  let t = 1000;
  const events = [];
  const bus = new EventEmitter();
  const b = { store: { addEvent: (sid, kind, data) => events.push({ sid, kind, data }) }, bus, log: () => {} };
  const h = new HeavyTurns(b, { slots, leaseMs: 30000, sweepMs: 0, alive, now: () => t });
  return { h, bus, events, tick: (ms) => { t += ms; } };
};

test('heavy 차례: 먼저 선 순서대로 slots만큼 돌고, 끝나면(leave) 다음이 차례를 받는다. 앞의 것은 도는 것부터 보인다', () => {
  const { h, events, tick } = fake();
  const a = h.join({ sessionId: 's1', name: 'a', cmd: 'npm test', pid: 11 });
  const b = h.join({ sessionId: 's2', name: 'b', cmd: 'npm run build', pid: 12 });
  const c = h.join({ name: 'human', cmd: 'npm test', pid: 13 });
  assert.equal(a.granted, true); assert.equal(b.granted, false); assert.equal(b.position, 1); assert.equal(c.position, 2);
  tick(180000);
  const vc = h.beat(c.id);
  assert.deepEqual(vc.ahead.map((x) => [x.name, x.running]), [['a', true], ['b', false]]);
  assert.equal(vc.ahead[0].ms, 180000);
  assert.match(queueLine(vc, 'ko'), /^\[atrium heavy\] 차례 2번째, 앞: @a\(npm test, 3분째\) 외 1$/);
  assert.match(queueLine(vc, 'en'), /in line 2nd, ahead: @a \(npm test, running 3 min\) \+1 more/);
  h.leave(a.id, { code: 0 });
  assert.equal(h.beat(b.id).granted, true);
  assert.equal(h.beat(c.id).granted, false);
  assert.ok(events.some((e) => e.kind === 'heavy_leave' && e.data.why === 'done' && e.data.code === 0));
  assert.ok(events.some((e) => e.kind === 'heavy_grant' && e.data.name === 'b'));
});

test('heavy 풀림: 숨이 lease 넘게 없으면, 프로세스가 없으면, 부른 세션이 닫히면 차례가 풀려 다음이 받는다', () => {
  const dead = new Set();
  const { h, bus, events, tick } = fake({ alive: (pid) => !dead.has(pid) });
  const a = h.join({ sessionId: 's1', name: 'a', cmd: 'x', pid: 21 });
  const b = h.join({ sessionId: 's2', name: 'b', cmd: 'y', pid: 22 });
  const c = h.join({ sessionId: 's3', name: 'c', cmd: 'z', pid: 23 });
  dead.add(21); h.sweep();
  assert.equal(h.find(a.id), null);
  assert.equal(h.beat(b.id).granted, true);
  bus.emit('closed', { sessionId: 's2' });
  assert.equal(h.find(b.id), null);
  assert.equal(h.beat(c.id).granted, true);
  tick(31000); h.sweep();
  assert.equal(h.find(c.id), null);
  assert.deepEqual(events.filter((e) => e.kind === 'heavy_leave').map((e) => e.data.why), ['dead', 'closed', 'lease']);
  assert.deepEqual(h.beat(c.id), { id: c.id, gone: true });
});

test('heavy slots 2: 둘이 함께 돌고 셋째는 기다린다. 판이 다시 떠 표를 잃으면 도는 CLI는 running으로 다시 든다', () => {
  const { h } = fake({ slots: 2 });
  const a = h.join({ name: 'a', cmd: 'x' }); const b = h.join({ name: 'b', cmd: 'y' }); const c = h.join({ name: 'c', cmd: 'z' });
  assert.deepEqual([a.granted, b.granted, c.granted], [true, true, false]);
  const { h: h2 } = fake({ slots: 1 });
  const w = h2.join({ name: 'w', cmd: 'x' });
  const r = h2.join({ name: 'r', cmd: 'y', running: true });
  assert.equal(w.granted, true); assert.equal(r.granted, true);
});

test('heavy CLI: 명령의 종료 코드와 출력을 그대로, 줄 서는 동안 바뀔 때만 한 줄, 판이 없으면 차례 없이 바로 돈다', async () => {
  const { h } = fake();
  const call = async (body) => h.op(null, body);
  const lines = [];
  const first = h.join({ name: 'other', cmd: 'npm test' });
  const p = runHeavy({ call, cmd: [process.execPath, '-e', 'process.exit(7)'], name: 'me', lang: 'ko', beatMs: 20, write: (s) => lines.push(s), onSignal: () => {} });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(lines.filter((l) => l.includes('차례 1번째')).length, 1, lines.join('\n'));
  h.leave(first.id);
  assert.equal(await p, 7);
  assert.ok(lines.some((l) => l.startsWith('[atrium heavy] 차례가 왔다')), lines.join('\n'));
  assert.equal(h.list.length, 0, '끝나면 차례를 놓는다');
  const out = [];
  const code = await runHeavy({ call: async () => { throw new Error('no board'); }, cmd: [process.execPath, '-e', 'process.exit(3)'], lang: 'en', write: (s) => out.push(s), onSignal: () => {} });
  assert.equal(code, 3);
  assert.match(out[0], /did not answer \(no board\): running now/);
  assert.equal(await runHeavy({ call, cmd: [], write: () => {}, onSignal: () => {} }), 2);
});

test('heavy CLI 인자: -- 뒤가 명령, --name은 앞에서만. 빈칸이 든 낱말만 따옴표', () => {
  assert.deepEqual(splitHeavyArgv(['--name', 'x', '--', 'npm', 'test', '--', '--name', 'y']), { flags: { name: 'x' }, cmd: ['npm', 'test', '--', '--name', 'y'] });
  assert.deepEqual(splitHeavyArgv(['npm', 'test']).cmd, ['npm', 'test']);
  assert.equal(commandLine(['cd backend && npm test']), 'cd backend && npm test');
  assert.equal(commandLine(['node', '-e', 'a b']), 'node -e "a b"');
});

test('heavy는 자동 허용하지 않는다(어떤 명령이든 돌린다). 계약에는 동사로 있다', () => {
  assert.ok(VERB_NAMES.includes('heavy'));
  assert.ok(!ATRIUM_ALLOW.some((r) => /\bheavy\b/.test(r)));
  assert.ok(!ALLOW_VERBS.has('heavy'));
  for (const l of ['en', 'ko']) assert.match(verbsOf(l).find((v) => v.name === 'heavy').does, /heavySlots/);
});

test('브랜치 워커 일 머리 꼬리: 전체 시험·빌드는 atrium heavy로, 바꾼 부분 시험만, 착지 전 한 번, backend·app 차례로, 앱 빌드는 화면 묶음이 바뀔 때만', () => {
  const ko = LAND.ko['child.landTail']({ target: 'dev' }), en = LAND.en['child.landTail']({ target: 'dev' });
  for (const s of [ko, LAND.ko['child.landTail']({ target: 'dev', review: true })]) assert.match(s, /atrium heavy -- <명령>.*바꾼 부분 시험만.*착지 전 한 번.*차례로.*화면 묶음/);
  assert.match(en, /atrium heavy -- <command>.*only the tests for what you changed.*once before landing.*one after the other.*UI bundle/);
  assert.doesNotMatch(LAND.ko['child.landTail']({ target: 'dev', remote: true }), /atrium heavy/);
});

test('시험 실행기: 병렬은 코어 절반(최소 1), 환경 변수와 인자의 --test-concurrency가 이긴다. Windows만 낮은 우선순위(끌 수 있다)', () => {
  assert.equal(concurrencyOf({}, 16), 8); assert.equal(concurrencyOf({}, 1), 1); assert.equal(concurrencyOf({ ATRIUM_TEST_CONCURRENCY: '3' }, 16), 3);
  assert.equal(concurrencyOf({ ATRIUM_TEST_CONCURRENCY: 'x' }, 8), 4);
  assert.deepEqual(testArgs([], {}, 8), ['--test', '--test-concurrency=4', 'test/*.test.mjs']);
  assert.deepEqual(testArgs(['--test-concurrency=1', 'test/a.test.mjs'], {}, 8), ['--test', '--test-concurrency=1', 'test/a.test.mjs']);
  assert.equal(lowersPriority({}, 'win32'), true); assert.equal(lowersPriority({ ATRIUM_TEST_PRIORITY: 'normal' }, 'win32'), false); assert.equal(lowersPriority({}, 'linux'), false);
});

test('시험 임시 뿌리 자리: ATRIUM_TEST_TMP가 있으면 그 아래(없으면 만든다), git 작업 트리 안이면 쓰지 않고 os.tmpdir(). 지우기 안전장치는 그대로', () => {
  const tmp = os.tmpdir();
  assert.deepEqual(pickBase({}, { tmp }), { base: tmp, note: null });
  const out = fs.mkdtempSync(path.join(tmp, 'mtask-heavy-'));
  const want = path.join(out, 'roots');
  const r = pickBase({ ATRIUM_TEST_TMP: want }, { tmp });
  assert.equal(r.base, path.resolve(want)); assert.ok(fs.existsSync(want));
  const root = makeRunRoot(r.base);
  assert.throws(() => removeRunRoot(root, tmp), /시험 임시 뿌리가 아니다/);
  assert.equal(removeRunRoot(root, r.base), true);
  fs.mkdirSync(path.join(out, 'repo', '.git'), { recursive: true });
  const inRepo = pickBase({ ATRIUM_TEST_TMP: path.join(out, 'repo', 'deep') }, { tmp });
  assert.equal(inRepo.base, tmp); assert.match(inRepo.note, /git 작업 트리/);
  assert.equal(gitAbove(path.join(out, 'repo', 'deep')), path.join(out, 'repo'));
  fs.rmSync(out, { recursive: true, force: true });
});

test('판 설정: heavySlots 기본 1(1~8), testTmpDir이 있으면 판이 띄우는 세션 env에 ATRIUM_TEST_TMP', () => {
  assert.equal(SETTINGS.heavySlots.default, 1);
  assert.throws(() => normalizePatch({ heavySlots: 0 }));
  assert.deepEqual(normalizePatch({ testTmpDir: 'E:/worktrees/_test-tmp' }), { testTmpDir: 'E:/worktrees/_test-tmp' });
  assert.throws(() => normalizePatch({ testTmpDir: 'relative/x' }));
  const env = (v) => testTmpEnvOf({ features: { settings: { get: () => ({ testTmpDir: v }) } } });
  assert.deepEqual(testTmpEnvOf({}), {}, '설정이 없는 판(시험)');
  assert.deepEqual(env('E:/t'), { ATRIUM_TEST_TMP: 'E:/t' });
  assert.deepEqual(env(''), {});
});

test('잠금 파일 견주기: npm은 맨 위·뿌리 패키지 version과 줄 끝을 빼고, 다른 것은 줄 끝만', () => {
  const lock = (v, dep = '^8.0.0') => JSON.stringify({ name: 'x', version: v, lockfileVersion: 3, packages: { '': { name: 'x', version: v, dependencies: { ws: dep } } } }, null, 2);
  assert.equal(sameLock('package-lock.json', lock('0.4.3-dev.2'), lock('0.4.3-dev.3').replace(/\n/g, '\r\n')), true);
  assert.equal(sameLock('package-lock.json', lock('1'), lock('1', '^9.0.0')), false);
  assert.equal(sameLock('yarn.lock', 'a\nb\n', 'a\r\nb\r\n'), true);
  assert.equal(sameLock('yarn.lock', 'a\n', 'b\n'), false);
  assert.equal(sameLock('package-lock.json', '{', '{'), false);
});

test('워크트리 node_modules: 잠금 파일이 같으면 junction으로 잇고, 다르면 잇지 않는다. node_modules가 없는 폴더·있는 node_modules는 건드리지 않는다. 치우기는 링크만 지우고 대상은 남는다', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-wtdeps-'));
  const main = path.join(d, 'main'), wt = path.join(d, 'wt');
  const lock = (v) => JSON.stringify({ name: 'x', version: v, lockfileVersion: 3, packages: { '': { version: v } } });
  for (const sub of ['backend', 'app', 'docs', 'py']) { fs.mkdirSync(path.join(main, sub), { recursive: true }); fs.mkdirSync(path.join(wt, sub), { recursive: true }); }
  fs.mkdirSync(path.join(main, 'backend', 'node_modules', 'ws'), { recursive: true });
  fs.writeFileSync(path.join(main, 'backend', 'node_modules', 'ws', 'index.js'), 'keep');
  fs.writeFileSync(path.join(main, 'backend', 'package-lock.json'), lock('1.0.0'));
  fs.writeFileSync(path.join(wt, 'backend', 'package-lock.json'), lock('1.0.1').replace(/,/g, ',\r\n'));
  fs.mkdirSync(path.join(main, 'app', 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(main, 'app', 'package-lock.json'), lock('1'));
  fs.writeFileSync(path.join(wt, 'app', 'package-lock.json'), JSON.stringify({ name: 'x', lockfileVersion: 3, packages: { '': {}, 'node_modules/a': { version: '2' } } }));
  fs.mkdirSync(path.join(main, 'py', '.venv'), { recursive: true }); // node_modules 없는 폴더(다른 언어)
  const plan = depsPlan(main, wt);
  assert.deepEqual(plan.map((p) => [p.rel, p.action]), [['app', 'differ'], ['backend', 'link']]);
  const r = linkDeps(main, wt);
  assert.deepEqual(r, { linked: ['backend'], differ: ['app'], failed: [] });
  assert.equal(fs.readFileSync(path.join(wt, 'backend', 'node_modules', 'ws', 'index.js'), 'utf8'), 'keep');
  assert.ok(fs.lstatSync(path.join(wt, 'backend', 'node_modules')).isSymbolicLink());
  assert.ok(!fs.existsSync(path.join(wt, 'app', 'node_modules')));
  assert.deepEqual(depsPlan(main, wt).find((p) => p.rel === 'backend').why, 'exists', '이미 있으면 다시 잇지 않는다');
  assert.deepEqual(depsPlan(main, main), [], '주 체크아웃 자신에는 잇지 않는다');
  dropLinks(wt);
  assert.ok(!fs.existsSync(path.join(wt, 'backend', 'node_modules')), '링크는 지워진다');
  assert.equal(fs.readFileSync(path.join(main, 'backend', 'node_modules', 'ws', 'index.js'), 'utf8'), 'keep', '대상은 남는다');
  fs.rmSync(d, { recursive: true, force: true });
});

test('판이 잇는 자리: 워커 워크트리 세션(--worktree 하위·빠른 워크트리)만, 세션·워크트리마다 한 번. 사람이 연 워크트리 세션은 건드리지 않는다', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-wtdeps2-'));
  const main = path.join(d, 'main'), wt = path.join(d, 'wt');
  fs.mkdirSync(path.join(main, 'node_modules'), { recursive: true }); fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(path.join(main, 'package-lock.json'), '{"version":"1"}'); fs.writeFileSync(path.join(wt, 'package-lock.json'), '{"version":"2"}');
  const events = []; const sent = [];
  const fakeB = { branch: { info: new Map([['w1', { worktree: 'x' }]]) }, store: { addEvent: (sid, kind, data) => events.push({ sid, kind, data }) }, log: () => {}, queue: { enqueue: (sid, text) => sent.push({ sid, text }) }, sessions: new Map(), features: null };
  const g = { isWorktree: true, mainRoot: main, root: wt };
  const human = { sessionId: 'h1', name: 'h', rt: newRuntime() };
  assert.equal(Backend.prototype.depsFor.call(fakeB, human, g), null);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), '사람 세션의 워크트리는 그대로');
  const worker = { sessionId: 'w1', name: 'w', rt: newRuntime() };
  const r = Backend.prototype.depsFor.call(fakeB, worker, g);
  assert.deepEqual(r.linked, ['']);
  assert.ok(fs.lstatSync(path.join(wt, 'node_modules')).isSymbolicLink());
  assert.equal(events.filter((e) => e.kind === 'wt_deps').length, 1);
  assert.equal(Backend.prototype.depsFor.call(fakeB, worker, g), null, '두 번째는 하지 않는다');
  assert.equal(sent.length, 0, '쉬는 세션에는 알림으로 새 턴을 만들지 않는다');
  dropLinks(wt);
  fs.rmSync(d, { recursive: true, force: true });
});
