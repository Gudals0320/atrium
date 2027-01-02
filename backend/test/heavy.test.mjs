// heavy: 무거운 작업 차례(atrium heavy)·시험 병렬 제한·시험 임시 뿌리 자리·워크트리 node_modules 잇기의 불변식.
// 2026-12-21: 워커들이 backend·app 전체 시험과 앱 빌드를 겹쳐 돌려 PC가 멈추듯 느려졌고(p257·p428 시간 초과), 워크트리마다 npm ci를 돌렸다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { HeavyTurns, HEAVY_DEFAULT_SLOTS } from '../src/heavy.mjs';
import { runHeavy, heavyCli, splitHeavyArgv, resolveMaxWaitMs, HEAVY_MAX_WAIT_MS, commandLine, queueLine } from '../src/heavy-run.mjs';
import { sameLock, depsPlan, linkDeps } from '../src/wt-deps.mjs';
import { dropLinks } from '../src/wt-leftovers.mjs';
import { testArgs, concurrencyOf, lowersPriority, pickBase, gitAbove, removeRunRoot, makeRunRoot } from '../../scripts/test-tmp.mjs';
import { VERB_NAMES, verbsOf } from '../src/cli-contract.mjs';
import { ATRIUM_ALLOW, testTmpEnvOf } from '../src/branch.mjs';
import { ALLOW_VERBS } from '../src/atrium-allow.mjs';
import { SETTINGS, normalizePatch } from '../src/settings.mjs';
import { TEXTS as LAND } from '../src/texts/land.mjs';
import { Lander } from '../src/land.mjs';
import { Bundles } from '../src/bundle.mjs';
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
  // 표 보기는 명령 앞에서만. 명령 안의 --list는 그 명령의 것
  for (const a of [['--list'], ['--status'], ['--list', '--']]) assert.deepEqual(splitHeavyArgv(a), { flags: { list: true }, cmd: [] }, a.join(' '));
  assert.deepEqual(splitHeavyArgv(['--name', 'x', '--list']), { flags: { name: 'x', list: true }, cmd: [] });
  assert.deepEqual(splitHeavyArgv(['npm', 'run', 'x', '--list']), { flags: {}, cmd: ['npm', 'run', 'x', '--list'] });
  assert.deepEqual(splitHeavyArgv(['--', '--list']), { flags: {}, cmd: ['--list'] });
  // 모르는 깃발, 표 보기와 명령을 함께: 명령으로 줄 세우지 않는다(cmd가 비면 사용법과 2)
  for (const a of [['--foo'], ['--foo', 'npm', 'test'], ['--name', 'x', '--foo'], ['--list', 'npm', 'test'], ['--list', '--', 'npm', 'test'], ['--list', '--foo']]) assert.deepEqual(splitHeavyArgv(a), { flags: {}, cmd: [] }, a.join(' '));
  assert.deepEqual(splitHeavyArgv(['--foo', '--', 'npm']).cmd, ['--foo', 'npm'], '-- 가 있으면 예전 그대로');
  assert.equal(commandLine(['cd backend && npm test']), 'cd backend && npm test');
  assert.equal(commandLine(['node', '-e', 'a b']), 'node -e "a b"');
});

// 2026-12-24: atrium heavy --list가 --list라는 명령으로 3분 반을 줄 섰다
test('heavy --list: 줄 서지 않고 도는 것부터 보인다(en·ko). 모르는 깃발은 사용법과 2. 판이 없으면 1이고 아무것도 돌리지 않는다', async () => {
  const { h, tick } = fake();
  const actions = [];
  const call = async (body) => { actions.push(body.action); return h.op(null, body); };
  const run = async (argv, o = {}) => {
    const out = [], err = []; let spawned = 0;
    const code = await heavyCli({ call, argv, name: 'me', lang: 'en', out: (s) => out.push(s), write: (s) => err.push(s), spawnFn: () => { spawned++; throw new Error('spawn'); }, onSignal: () => {}, ...o });
    return { code, out: out.join('\n'), err: err.join('\n'), spawned };
  };
  assert.deepEqual(await run(['--list']), { code: 0, out: '[atrium heavy] nothing running or waiting (1 at a time)', err: '', spawned: 0 });
  h.join({ name: 'a', cmd: 'npm test' }); h.join({ name: 'b', cmd: 'npm run build' });
  h.join({ name: 'c', cmd: 'cargo test', running: true }); // 판이 다시 뜬 뒤 다시 든 것: 표에서는 기다리는 b 뒤에 있다
  tick(180000);
  const en = '[atrium heavy] 2 running (1 at a time), 1 waiting\n  running: @a (npm test), 3 min\n  running: @c (cargo test), 3 min\n  1st in line: @b (npm run build), 3 min';
  for (const a of [['--list'], ['--status'], ['--name', 'x', '--list']]) assert.deepEqual(await run(a), { code: 0, out: en, err: '', spawned: 0 }, a.join(' '));
  assert.equal((await run(['--list'], { lang: 'ko' })).out, '[atrium heavy] 도는 것 2(한 번에 1), 기다리는 것 1\n  도는 중: @a(npm test), 3분째\n  도는 중: @c(cargo test), 3분째\n  차례 1번째: @b(npm run build), 3분째');
  assert.ok(actions.every((a) => a === 'list'), actions.join());
  assert.equal(h.list.length, 3, '표에 들지 않는다');
  actions.length = 0;
  for (const a of [['--foo'], ['--foo', 'npm', 'test'], []]) { const r = await run(a); assert.equal(r.code, 2); assert.match(r.err, /^usage: atrium heavy .*\n.*--list/); assert.equal(r.spawned, 0); }
  const help = await run(['--help']);
  assert.equal(help.code, 0); assert.match(help.out, /^usage: atrium heavy /);
  assert.deepEqual(actions, [], '사용법만 보일 때 판을 부르지 않는다');
  for (const [lang, re] of [['en', /could not get the list from the board \(no board\)/], ['ko', /판에서 표를 받지 못했다\(no board\)/]]) {
    const r = await run(['--list'], { lang, call: async () => { throw new Error('no board'); } });
    assert.equal(r.code, 1); assert.equal(r.out, ''); assert.match(r.err, re); assert.equal(r.spawned, 0);
  }
});

test('heavy 깃발: 판 세션 CLI와 사람 CLI 모두 모르는 깃발은 사용법과 2, 사람 CLI의 --help는 0', () => {
  const bin = (f) => path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', f);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-heavycli-'));
  // 시험을 돌리는 세션의 판에 붙지 않게 판 환경 변수를 뺀다
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM|MTASK)_/.test(k))), ATRIUM_LANG: 'en', ATRIUM_DATA_DIR: d };
  const run = (f, ...args) => spawnSync(process.execPath, [bin(f), ...args], { encoding: 'utf8', env, timeout: 30000 });
  try {
    for (const r of [run('atrium-child.mjs', 'heavy', '--foo'), run('atrium.mjs', '--dev', 'heavy', '--foo')]) { assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, /usage: atrium heavy/); }
    const help = run('atrium.mjs', '--dev', 'heavy', '--help');
    assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /^usage: atrium heavy/);
    const list = run('atrium-child.mjs', 'heavy', '--list'); // 판 세션이 아니다
    assert.equal(list.status, 1); assert.equal(list.stdout, ''); assert.match(list.stderr, /could not get the list/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('heavy는 자동 허용하지 않는다(어떤 명령이든 돌린다). 계약에는 동사로 있다', () => {
  assert.ok(VERB_NAMES.includes('heavy'));
  assert.ok(!ATRIUM_ALLOW.some((r) => /\bheavy\b/.test(r)));
  assert.ok(!ALLOW_VERBS.has('heavy'));
  for (const l of ['en', 'ko']) assert.match(verbsOf(l).find((v) => v.name === 'heavy').does, /heavySlots/);
});

test('브랜치 워커 일 머리 꼬리: 전체 시험·빌드·창 시험·실제 확인은 atrium heavy로, 바꾼 부분 시험만, 착지 전 한 번, 차례로, 앱 빌드는 화면 묶음이 바뀔 때만, 되풀이 없음, 못 돌리면 미리 부모에게', () => {
  const ko = LAND.ko['child.landTail']({ target: 'dev' }), en = LAND.en['child.landTail']({ target: 'dev' });
  for (const s of [ko, LAND.ko['child.landTail']({ target: 'dev', review: true })]) assert.match(s, /전체 시험·빌드·창\(e2e\) 시험·실제 에이전트 확인은 `atrium heavy -- <명령>.*바꾼 부분 시험만.*착지 전 한 번.*차례로.*화면 묶음.*그대로면 다시 돌리지 않는다.*못 돌리면 착지·done 전에 `atrium prompt`로 부모에게/);
  for (const s of [en, LAND.en['child.landTail']({ target: 'dev', review: true })]) assert.match(s, /full test suites, builds, window \(e2e\) tests and runs with real agents with `atrium heavy -- <command>.*only the tests for what you changed.*once before landing.*one after the other.*UI bundle.*Do not repeat a passed check.*cannot run, tell your parent with `atrium prompt` before landing and done/);
  // 시작할 때 대상부터 맞추고(착지 안 한 커밋이 있으면 그냥 합치기), 끝에 다시 합친다. 모든 저장소에 가는 글이라 이 저장소만의 이름은 없다
  // 검토는 최대 2번, 남은 꼭 고칠 지적은 착지·done 전에 부모에게: 자체 오케스트레이션 워커에게도 간다
  for (const review of [false, true]) for (const orch of [false, true]) for (const l of ['ko', 'en']) {
    const s = LAND[l]['child.landTail']({ target: 'dev', review, orch });
    assert.match(s, /`git merge --ff-only dev`[ (].*`git merge`.*`git merge dev`/); assert.doesNotMatch(s, /testing\.md|backend|QA 줄/);
    assert.match(s, l === 'ko' ? /diff 검토는 최대 2번.*꼭 고칠 지적이 남으면 착지·done 전에 부모에게/ : /diff reviewed at most twice.*must-fix finding still remains, give it to your parent before landing and done/);
    assert.doesNotMatch(LAND[l]['child.landTail']({ target: 'dev', review, orch, synced: true }), /--ff-only/, '--keep의 다음 일은 keepHead가 맞추라고 한다');
  }
  for (const l of ['ko', 'en']) assert.match(LAND[l]['child.landTail']({ target: 'dev', remote: true }), /`atrium prompt`/, '원격 워커도 못 돌린 확인은 done 전에 알린다');
  assert.doesNotMatch(LAND.ko['child.landTail']({ target: 'dev', remote: true }), /atrium heavy/);
});

// 일 하나에 큰 묶음을 맡긴다: 그 안은 서브에이전트로 나누고 빌드·시험·git은 맡은 세션만
test('브랜치 워커 일 머리 꼬리: 조사 먼저, 겹치지 않는 파일로 수정, 빌드·시험·커밋은 너만. 자체 오케스트레이션·원격에는 없다', () => {
  const tail = (l, o = {}) => LAND[l]['child.landTail']({ target: 'dev', ...o });
  assert.match(tail('ko'), /서브에이전트가 있으면.*읽기 전용 조사.*겹치지 않는 파일.*빌드·시험·커밋·병합·착지는 하지 말라고.*너만 한다/);
  assert.match(tail('en'), /If you have subagents.*read-only research in parallel first.*separate set of files.*not to build, test, commit, merge or land: only you do that/);
  // --review는 워커도 착지하지 않는다
  assert.match(tail('ko', { review: true }), /커밋·병합은 하지 말라고/); assert.match(tail('en', { review: true }), /not to build, test, commit or merge: only you/);
  for (const o of [{ orch: true }, { orch: true, review: true }]) {
    assert.doesNotMatch(tail('ko', o), /서브에이전트/); assert.doesNotMatch(tail('en', o), /subagent/);
    assert.match(tail('ko', o), /atrium heavy -- <명령>/); assert.match(tail('en', o), /atrium heavy -- <command>/);
  }
  assert.doesNotMatch(tail('ko', { remote: true }), /서브에이전트/); assert.doesNotMatch(tail('en', { remote: true }), /subagent/);
  // childTail이 세션의 orch를 넘긴다(orch.on이 없으면 켜진 것으로 본다)
  const of = (orch) => Lander.prototype.childTail.call({ units: {}, b: {}, bundles: new Bundles({}, {}), wsRoot: () => null, langOf: () => 'en' }, { sessionId: 's', git: { isWorktree: true }, orch });
  assert.match(of(null), /subagents/); assert.match(of({ on: false }), /subagents/);
  assert.doesNotMatch(of({ on: true }), /subagents/); assert.doesNotMatch(of({}), /subagents/);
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

test('판 설정: heavySlots 기본 2(1~8), testTmpDir이 있으면 판이 띄우는 세션 env에 ATRIUM_TEST_TMP', () => {
  assert.equal(SETTINGS.heavySlots.default, 2);
  assert.equal(HEAVY_DEFAULT_SLOTS, 2);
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

test('heavy 기본 슬롯 2 + leave why=timeout 기록(허용 외 값은 done)', () => {
  const events = [];
  const h = new HeavyTurns({ store: { addEvent: (sid, kind, data) => events.push({ sid, kind, data }) }, log: () => {} }, { sweepMs: 0 });
  assert.equal(h.slots(), 2);
  const a = h.join({ name: 'a', cmd: 't1' });
  const b = h.join({ name: 'b', cmd: 't2' });
  const c = h.join({ name: 'c', cmd: 't3' });
  assert.deepEqual([a.granted, b.granted, c.granted], [true, true, false]);
  h.op(null, { action: 'leave', id: c.id, why: 'timeout' });
  assert.equal(h.find(c.id), null);
  h.op(null, { action: 'leave', id: b.id, code: 0, why: 'bogus' });
  const leaves = events.filter((e) => e.kind === 'heavy_leave');
  assert.equal(leaves[0].data.why, 'timeout');
  assert.equal(leaves[0].data.ran, false);
  assert.equal(leaves[1].data.why, 'done');
  assert.equal(leaves[1].data.code, 0);
});

test('heavy --max-wait 인자 파싱과 우선순위(플래그 > ATRIUM_HEAVY_MAX_WAIT_S > 기본 180초)', async () => {
  assert.equal(HEAVY_MAX_WAIT_MS, 180_000);
  assert.deepEqual(splitHeavyArgv(['--max-wait', '60', '--', 'npm', 'test']), { flags: { maxWaitMs: 60_000 }, cmd: ['npm', 'test'] });
  assert.deepEqual(splitHeavyArgv(['--max-wait', '0', 'npm', 'test']), { flags: { maxWaitMs: 0 }, cmd: ['npm', 'test'] });
  assert.deepEqual(splitHeavyArgv(['--name', 'w', '--max-wait', '12.5', '--', 'echo', 'hi']), { flags: { name: 'w', maxWaitMs: 12_500 }, cmd: ['echo', 'hi'] });
  assert.deepEqual(splitHeavyArgv(['--max-wait', '0.0001', '--', 'echo', 'hi']), { flags: { maxWaitMs: 1 }, cmd: ['echo', 'hi'] });
  assert.deepEqual(splitHeavyArgv(['npm', 'test', '--max-wait', '10']), { flags: {}, cmd: ['npm', 'test', '--max-wait', '10'] });
  for (const bad of [['--max-wait', 'abc', '--', 'npm', 'test'], ['--max-wait', '-1', '--', 'npm', 'test'], ['--max-wait', '', '--', 'npm', 'test'], ['--max-wait']]) {
    assert.deepEqual(splitHeavyArgv(bad), { flags: {}, cmd: [] }, bad.join(' '));
  }
  const err = [];
  const badCode = await heavyCli({ call: async () => { throw new Error('should not call'); }, argv: ['--max-wait', 'abc', '--', 'echo', 'hi'], lang: 'en', write: (s) => err.push(s), onSignal: () => {} });
  assert.equal(badCode, 2);
  assert.match(err.join('\n'), /^usage: atrium heavy /);
  assert.equal(resolveMaxWaitMs(null, {}), 180_000);
  assert.equal(resolveMaxWaitMs(null, { ATRIUM_HEAVY_MAX_WAIT_S: '45' }), 45_000);
  assert.equal(resolveMaxWaitMs(null, { ATRIUM_HEAVY_MAX_WAIT_S: '0' }), 0);
  assert.equal(resolveMaxWaitMs(null, { ATRIUM_HEAVY_MAX_WAIT_S: '0.0001' }), 1);
  assert.equal(resolveMaxWaitMs(10_000, { ATRIUM_HEAVY_MAX_WAIT_S: '45' }), 10_000);
  assert.equal(resolveMaxWaitMs(0, { ATRIUM_HEAVY_MAX_WAIT_S: '45' }), 0);
  assert.equal(resolveMaxWaitMs(null, { ATRIUM_HEAVY_MAX_WAIT_S: '-5' }), 180_000);
});

test('heavy CLI 대기 상한 초과: leave(why=timeout) + waitTimeout 경고 + 명령 실행 + 실행 중 beat/leave 없음', async () => {
  const { h, events } = fake({ slots: 1 });
  const first = h.join({ name: 'other', cmd: 'long-job' });
  const calls = [];
  const call = async (body) => { calls.push(body); return h.op(null, body); };
  const lines = [];
  const code = await runHeavy({
    call,
    cmd: [process.execPath, '-e', 'setTimeout(() => process.exit(5), 80)'],
    name: 'me',
    lang: 'en',
    beatMs: 20,
    maxWaitMs: 50,
    write: (s) => lines.push(s),
    onSignal: () => {},
  });
  assert.equal(code, 5);
  assert.ok(lines.some((l) => l.includes('(max wait): running now without waiting further')), lines.join('\n'));
  assert.ok(!lines.some((l) => l.includes('your turn')), '타임아웃 우회 시 granted 줄을 찍지 않는다');
  const leaveIdx = calls.findIndex((c) => c.action === 'leave' && c.why === 'timeout');
  assert.ok(leaveIdx >= 0, 'leave(why=timeout) 호출');
  assert.equal(calls.slice(leaveIdx + 1).length, 0, '타임아웃 뒤 실행 중 beat·leave를 보내지 않는다');
  assert.ok(events.some((e) => e.kind === 'heavy_leave' && e.data.name === 'me' && e.data.why === 'timeout'));
  assert.equal(h.list.length, 1);
  assert.equal(h.list[0].id, first.id);
});

test('heavy CLI maxWaitMs=0: 타임아웃 없이 차례가 올 때까지 대기한다', async () => {
  const { h } = fake({ slots: 1 });
  const first = h.join({ name: 'other', cmd: 'job' });
  const lines = [];
  const p = runHeavy({
    call: async (body) => h.op(null, body),
    cmd: [process.execPath, '-e', 'process.exit(0)'],
    name: 'me',
    lang: 'ko',
    beatMs: 15,
    maxWaitMs: 0,
    write: (s) => lines.push(s),
    onSignal: () => {},
  });
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(!lines.some((l) => l.includes('대기 상한')), lines.join('\n'));
  h.leave(first.id, { code: 0 });
  assert.equal(await p, 0);
  assert.ok(lines.some((l) => l.startsWith('[atrium heavy] 차례가 왔다')), lines.join('\n'));
});

test('워커 안내문: 장기 작업(백테스트·학습 등)은 atrium heavy에 넣지 말라는 안내가 en·ko 모두에 있다', () => {
  assert.match(LAND.ko['child.landTail']({ target: 'dev' }), /장기 실행.*`atrium heavy`에 넣지 말고 스레드 수만 낮춰 따로 돌린다/);
  assert.match(LAND.en['child.landTail']({ target: 'dev' }), /Do not put long runs.*`atrium heavy`; run them separately with fewer threads/);
});
