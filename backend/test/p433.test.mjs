// P433: 조건 예약(--when). 판이 확인 명령을 턴 없이 돌리고 종료 코드 0일 때만 한 번 글을 넣는다(schedules.mjs parseWatch·check·onCheck, watch-run.mjs, schedule-board.mjs).
//   순수 함수: --when 풀기(간격 30초~1시간 기본 1분, 끝 기본 24시간·최대 7일, --missed 거절, 셸·시간 상한), 결과 갈래, 출력 끝.
//   엔진(진짜 저장소 + 흉내 시계·실행기): 맞기 전에는 세션에 아무것도 넣지 않는다(턴·토큰 0), 맞으면 한 번 보내고 멈춤, 끝까지 안 맞으면 대상에 한 줄,
//   history는 결과가 바뀔 때만, 판 재시작 뒤 이어 확인, 터미널에 붙지 않았으면 확인 안 함, 동시 확인 4개, 앞 확인이 돌면 겹치지 않음, 멈춤·지금 확인·이어 가기, 잠든 대상 깨움.
//   실행기(진짜 자식 프로세스): 성공·실패·시간 넘김(트리 끔), 비밀 env 없음(ATRIUM_*·CLAUDE_CODE_*·envDenyList), 폴더.
//   판(진짜 저장소·대기열·Branch): 권한(자기·일 하위만, 동료 not_yours), 사람 API(schedule.create)는 조건 예약을 만들지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { parseWhen, parseWatch, checkKey, tailOf, ScheduleEngine, SCHED } from '../src/schedules.mjs';
import { attachSchedules, createdLines, runsUnasked } from '../src/schedule-board.mjs';
import { makeRunner, shellCommand, findBash } from '../src/watch-run.mjs';
import { cardOf } from '../src/phone.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p433-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const H = 3600_000, M = 60_000, S = 1000;
const WIN = process.platform === 'win32';

// ---------- 순수 함수 ----------
test('P433 --when 풀기: 기본 간격 1분·첫 확인 곧·끝 24시간, 30초~1시간, 7일 상한, --missed·셸·시간 상한 거절', () => {
  const now = L(2026, 12, 2, 12, 0);
  const a = parseWhen({ cmd: 'test -f done' }, now);
  assert.equal(a.dueAt, now, '첫 확인은 곧');
  assert.deepEqual(a.spec.when, { cmd: 'test -f done', shell: 'bash', timeoutMs: 30 * S });
  assert.equal(a.spec.everyMs, M);
  assert.equal(a.spec.untilAt, now + 24 * H, '끝을 주지 않으면 24시간');
  assert.equal(parseWhen({ cmd: 'x', every: '30s' }, now).spec.everyMs, 30 * S, '조건 예약은 30초까지 내려간다(일반 예약 10분 하한과 따로)');
  assert.equal(parseWhen({ cmd: 'x', times: '5' }, now).spec.untilAt, now + 7 * 86400_000, '--times만이면 7일 상한');
  assert.equal(parseWhen({ cmd: 'x', in: '10m' }, now).dueAt, now + 10 * M);
  assert.equal(parseWhen({ cmd: 'x', timeout: '90' }, now).spec.when.timeoutMs, 90 * S, '숫자만이면 초');
  assert.equal(parseWhen({ cmd: 'x', shell: 'PowerShell' }, now).spec.when.shell, 'powershell');
  for (const [w, re] of [[{ cmd: 'x', every: '10s' }, /30초~1시간/], [{ cmd: 'x', every: '2h' }, /30초~1시간/], [{ cmd: 'x', shell: 'zsh' }, /--shell/],
    [{ cmd: 'x', timeout: '10m' }, /1초~5분/], [{ cmd: 'x', until: '2026-12-10 12:00' }, /7일/], [{ cmd: 'x', in: '1h', at: '14:00' }, /함께 쓰지 않는다/], [{ cmd: 'x'.repeat(2001) }, /너무 길다/]]) {
    assert.throws(() => parseWhen(w, now), (e) => e.code === 'bad_request' && re.test(e.message), JSON.stringify(w).slice(0, 80));
  }
  assert.throws(() => parseWatch({ cmd: ' ' }, now), /확인 명령/);
  assert.throws(() => parseWhen({ every: '5m', in: '1h' }, now, 'ko'), /10분~7일/, '--when이 없으면 옛 예약(10분 하한 그대로)');
});

test('P433 결과 갈래와 출력 끝', () => {
  assert.equal(checkKey({ code: 0 }), 'ok');
  assert.equal(checkKey({ code: 1 }), 'exit:1');
  assert.equal(checkKey({ code: null, timedOut: true }), 'timeout');
  assert.equal(checkKey({ code: null, error: 'ENOENT' }), 'error');
  const out = Array.from({ length: 30 }, (_, i) => 'line ' + i).join('\r\n') + '\n\n';
  const t = tailOf(out);
  assert.equal(t.split('\n').length, 20); assert.ok(t.startsWith('line 10') && t.endsWith('line 29'));
  assert.ok(tailOf('x'.repeat(5000)).length <= 2000);
});

// ---------- 엔진(진짜 저장소, 흉내 시계·실행기) ----------
function rig() {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const clock = { t: L(2026, 12, 2, 12, 0) };
  const targets = new Map([['w', { exists: true, kind: 'claude', name: 'w' }], ['h', { exists: true, kind: 'claude', name: 'head' }]]);
  const sent = [], notes = [], woke = [], runs = [];
  let canRun = true;
  // 실행기 흉내: next 결과를 차례로(없으면 exit 1). hold면 끝나지 않는 약속
  const results = []; let hold = false; const holds = [];
  const ctx = {
    store, now: () => clock.t, log() {}, broadcast() {},
    targetOf: (id) => targets.get(id) || null,
    enqueue: (sid, text, o) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; sent.push({ sid, text, ...o, ...d }); return d; },
    wake: (sid) => woke.push(sid), notify: (sid, text) => notes.push({ sid, text }), thread() {}, link() {},
    canRun: () => canRun, cwdOf: (sid) => '/work/' + sid,
    runCheck: (o) => { runs.push(o); if (hold) return new Promise((res) => holds.push(res)); return Promise.resolve(results.length ? results.shift() : { code: 1, out: 'not yet' }); },
  };
  const engine = () => { const e = new ScheduleEngine(ctx); e.start({ timers: false }); return e; };
  const settle = async (e) => { await Promise.all([...e.checking.values()]); };
  const step = async (e, ms) => { clock.t += ms; e.tick(); await settle(e); };
  const events = (kind) => store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((x) => ({ ...x, data: JSON.parse(x.data) }));
  return { store, clock, targets, sent, notes, woke, runs, results, holds, ctx, engine, settle, step, events, setRun: (v) => { canRun = v; }, setHold: (v) => { hold = v; }, stop: () => store.close() };
}
const SELF = { kind: 'agent', sessionId: 'w', name: 'w', via: 'cli' };
const HEAD = { kind: 'agent', sessionId: 'h', name: 'head', via: 'cli' };
const W = { sessionId: 'w', name: 'w' };

test('P433 불변식: 조건이 맞기 전에는 세션에 아무것도 넣지 않고(턴·토큰 0), 맞으면 한 번만 보내고 멈춘다', async () => {
  const x = rig();
  try {
    const e = x.engine();
    const v = e.create({ target: W, text: 'ghub 켜짐: 진단 시작', when: { cmd: 'tailscale ping -c 1 box', every: '1m' }, by: SELF, lang: 'ko' });
    assert.ok(v.watch && v.watch.cmd === 'tailscale ping -c 1 box');
    e.tick(); await x.settle(e);
    for (let i = 0; i < 9; i++) await x.step(e, M);
    assert.equal(x.runs.length, 10, '1분마다 확인');
    assert.equal(x.sent.length, 0, '안 맞는 동안 세션에 넣은 글 없음');
    assert.equal(x.runs[0].cwd, '/work/w', '대상 세션 폴더');
    const r = e.find(v.id);
    assert.equal(r.check.n, 10); assert.equal(r.check.key, 'exit:1');
    assert.equal(r.history.filter((h) => h.kind === 'checked').length, 1, '결과가 같으면 history를 쌓지 않는다');
    assert.equal(x.events('schedule_fired').length, 0);
    x.results.push({ code: 0, out: 'pong from box in 12ms' });
    await x.step(e, M);
    assert.equal(x.sent.length, 1);
    assert.match(x.sent[0].text, /^\[Atrium\] 예약 #1\(네가 12:00에 건 것, 12:10, 11번째 확인에서 조건이 맞음\): ghub 켜짐: 진단 시작\n확인 명령: tailscale ping -c 1 box\n출력 끝:\npong from box in 12ms$/);
    assert.equal(e.find(v.id).status, 'done'); assert.equal(e.find(v.id).reason, 'matched');
    for (let i = 0; i < 5; i++) await x.step(e, M);
    assert.equal(x.runs.length, 11, '맞은 뒤에는 확인도 멈춤'); assert.equal(x.sent.length, 1, '한 번만');
    assert.equal(x.events('schedule_matched').length, 1);
    assert.equal(e.find(v.id).history.filter((h) => h.kind === 'checked').length, 2, 'exit:1 → ok 바뀜만');
  } finally { x.stop(); }
});

test('P433 끝까지 안 맞으면(--times, 기본 24시간) 대상에 한 줄 한 번, 건 쪽이 다른 에이전트면 그쪽에도', async () => {
  const x = rig();
  try {
    const e = x.engine();
    const v = e.create({ target: W, text: '빌드 끝 확인', when: { cmd: 'test -f out/done', every: '30s', times: '3' }, by: HEAD, lang: 'ko' });
    e.tick(); await x.settle(e);
    await x.step(e, 30 * S); await x.step(e, 30 * S);
    assert.equal(x.runs.length, 3);
    const r = e.find(v.id);
    assert.equal(r.status, 'done'); assert.equal(r.reason, 'watch_times');
    assert.equal(x.sent.length, 1, '대상에 끝 알림 한 번');
    assert.match(x.sent[0].text, /조건이 끝내 맞지 않아 예약을 끝냈다\(3번 확인, 마지막: 종료 코드 1\)/);
    assert.equal(x.notes.length, 1); assert.equal(x.notes[0].sid, 'h');
    await x.step(e, M); assert.equal(x.runs.length, 3);
    // 기본 24시간
    const v2 = e.create({ target: W, text: 'b', when: { cmd: 'false', every: '1h' }, by: SELF, lang: 'en' });
    e.tick(); await x.settle(e);
    for (let i = 0; i < 24; i++) await x.step(e, H);
    assert.equal(e.find(v2.id).reason, 'watch_until');
    assert.equal(x.runs.length, 3 + 25, '첫 확인부터 24시간째 확인까지(끝 때의 확인도 한다), 그다음은 끝을 넘는다');
    assert.match(x.sent.at(-1).text, /조건이 끝내 맞지 않아/, '끝 알림은 받는 세션 언어(ctx.langOf, 없으면 ko)');
  } finally { x.stop(); }
});

test('P433 판 재시작: 마지막 확인이 저장되고 다시 켜면 이어 확인한다. 터미널에 붙지 않은 동안은 확인하지 않는다', async () => {
  const x = rig();
  try {
    let e = x.engine();
    const v = e.create({ target: W, text: 'r', when: { cmd: 'c' }, by: SELF });
    e.tick(); await x.settle(e);
    e.stop();
    x.clock.t += 3 * H;
    e = x.engine();
    const r = e.find(v.id);
    assert.equal(r.check.n, 1, '마지막 확인이 저장됨'); assert.equal(r.status, 'active');
    x.setRun(false); e.tick(); await x.settle(e);
    assert.equal(x.runs.length, 1, '터미널에 붙지 않았으면 확인 안 함');
    x.setRun(true); x.results.push({ code: 0, out: '' });
    e.tick(); await x.settle(e);
    assert.equal(x.runs.length, 2); assert.equal(x.sent.length, 1);
    assert.ok(!/늦게/.test(x.sent[0].text), '조건 예약에는 늦음 처리가 없다');
  } finally { x.stop(); }
});

test('P433 동시 확인 4개, 앞 확인이 돌면 겹치지 않음, 멈춘 동안 끝난 확인은 보내지 않음, 지금 확인·이어 가기', async () => {
  const x = rig();
  try {
    const e = x.engine();
    x.setHold(true);
    const ids = [];
    for (let i = 0; i < 6; i++) ids.push(e.create({ target: W, text: 't' + i, when: { cmd: 'c' + i }, by: SELF }).id);
    e.tick(); e.tick(); await tick(5);
    assert.equal(x.runs.length, SCHED.watchConcurrent, '판 전체 4개까지(앞 확인이 돌면 겹치지 않는다)');
    assert.equal(e.view(e.find(ids[0])).checking, true);
    e.pause(ids[0]);
    x.holds.shift()({ code: 0, out: 'ok' });
    await tick(5);
    assert.equal(x.sent.length, 0, '멈춘 동안 맞아도 보내지 않는다');
    assert.equal(e.find(ids[0]).status, 'paused'); assert.equal(e.find(ids[0]).check.key, 'ok');
    e.tick(); await tick(5);
    assert.equal(x.runs.length, 5, '자리가 나면 밀린 것');
    x.setHold(false);
    for (const h of x.holds.splice(0)) h({ code: 1, out: '' });
    await x.settle(e);
    // 이어 가기는 곧 확인
    const rv = e.resume(ids[0]);
    assert.equal(rv.dueAt, x.clock.t);
    // 지금 확인: 조건을 건너뛰고 보내지 않고 확인을 돌린다
    const before = x.runs.length;
    x.results.push({ code: 0, out: 'now' });
    e.fireNow(ids[1]); await x.settle(e);
    assert.equal(x.runs.length, before + 1);
    assert.equal(x.sent.length, 1); assert.equal(x.sent[0].sid, 'w');
    assert.throws(() => e.create({ target: W, text: 'm', when: { cmd: 'c' }, missed: 'skip', by: SELF }), /--missed/);
  } finally { x.stop(); }
});

test('P433 잠든 대상은 맞을 때 깨우고, 닫힌 대상은 실패로 끝내 건 쪽에 알린다', async () => {
  const x = rig();
  try {
    const e = x.engine();
    x.targets.set('w', { exists: true, kind: 'claude', name: 'w', sleeping: true });
    x.results.push({ code: 0, out: 'up' });
    e.create({ target: W, text: 'a', when: { cmd: 'c' }, by: SELF });
    e.tick(); await x.settle(e);
    assert.deepEqual(x.woke, ['w']); assert.equal(x.sent.length, 1);
    x.targets.set('w', { exists: false, name: 'w' });
    x.results.push({ code: 0, out: 'up' });
    const v = e.create({ target: W, text: 'b', when: { cmd: 'c' }, by: HEAD });
    e.tick(); await x.settle(e);
    assert.equal(e.find(v.id).status, 'failed'); assert.equal(x.sent.length, 1);
    assert.equal(x.notes.length, 1);
  } finally { x.stop(); }
});

test('P433 만든 글(createdLines): 간격·끝·셸·턴 없음, 두 언어', () => {
  const now = L(2026, 12, 2, 12, 0);
  const v = { id: 7, targetName: 'w', watch: { cmd: 'x', shell: 'bash', timeoutMs: 30000 }, everyMs: 60000, dueAt: now, untilAt: now + 24 * H };
  const ko = createdLines(v, { now, lang: 'ko' }).join('\n');
  assert.match(ko, /예약 #7: 판이 1분마다 명령을 돌려 종료 코드 0이면 너에게 글을 한 번 보낸다/);
  assert.match(ko, /턴·토큰을 쓰지 않고/);
  const en = createdLines(v, { now, lang: 'en' }).join('\n');
  assert.match(en, /checks the command every 1 minute/); assert.ok(!/[가-힣]/.test(en), '영어 글에 한국어가 새지 않는다');
  assert.match(createdLines({ ...v, everyMs: 30000 }, { now, lang: 'ko' })[0], /판이 30초마다/, '30초 간격은 "1분"으로 반올림하지 않는다(실시험에서 찾은 것)');
});

// ---------- 실행기(진짜 자식 프로세스) ----------
const SH = WIN ? 'cmd' : 'bash';
const exitCmd = (n) => (WIN ? 'exit /b ' + n : 'exit ' + n);
test('P433 실행기: 종료 코드, 출력, 시간 넘김(트리 끔), 폴더', { timeout: 60000 }, async () => {
  const run = makeRunner();
  const dir = tmp();
  const ok = await run({ cmd: 'echo hello&& ' + exitCmd(0), shell: SH, timeoutMs: 20000, cwd: dir });
  assert.equal(ok.code, 0); assert.match(ok.out, /hello/); assert.equal(checkKey(ok), 'ok');
  const bad = await run({ cmd: exitCmd(3), shell: SH, timeoutMs: 20000, cwd: dir });
  assert.equal(bad.code, 3); assert.equal(checkKey(bad), 'exit:3');
  const node = JSON.stringify(process.execPath);
  const cwd = await run({ cmd: node + ' -e "console.log(process.cwd())"', shell: SH, timeoutMs: 20000, cwd: dir });
  assert.equal(fs.realpathSync(cwd.out.trim()).toLowerCase(), fs.realpathSync(dir).toLowerCase());
  const t0 = Date.now();
  const slow = await run({ cmd: node + ' -e "setTimeout(()=>{},60000)"', shell: SH, timeoutMs: 1500, cwd: dir });
  assert.equal(slow.timedOut, true); assert.equal(checkKey(slow), 'timeout');
  assert.ok(Date.now() - t0 < 15000, '시간 상한에서 끝남');
  const gone = await run({ cmd: exitCmd(0), shell: SH, timeoutMs: 20000, cwd: path.join(dir, 'nope') });
  assert.equal(gone.code, 0, '없는 폴더면 홈에서 돈다');
});

test('P433 실행기: 판·세션 변수와 비밀 env를 넘기지 않는다', { timeout: 60000 }, async () => {
  const env = { ...process.env, SONIOX_API_KEY: 'k1', ATRIUM_TOKEN: 'k2', ATRIUM_PORT: '1', CLAUDE_CODE_OAUTH_TOKEN: 'k3', ATRIUM_ENV_DENY: 'MY_SECRET', MY_SECRET: 'k4', P433_KEEP: 'keep' };
  const run = makeRunner({ env });
  const node = JSON.stringify(process.execPath);
  const r = await run({ cmd: node + ' -e "console.log(JSON.stringify(Object.keys(process.env).filter(k=>/^(SONIOX_API_KEY|ATRIUM_|CLAUDE_CODE_|MY_SECRET|P433_KEEP)/.test(k))))"', shell: SH, timeoutMs: 20000 });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(JSON.parse(r.out.trim().split(/\r?\n/).pop()), ['P433_KEEP']);
});

test('P433 셸 고르기: Git Bash를 찾고 WSL 실행기는 고르지 않으며, 못 찾으면 powershell', () => {
  const env = { PATH: 'C:\\Windows\\System32;C:\\Tools\\Git\\bin', ProgramFiles: 'C:\\PF' };
  const has = (set) => (p) => set.includes(p);
  assert.equal(findBash(env, { platform: 'win32', exists: has(['C:\\Windows\\System32\\bash.exe', 'C:\\Tools\\Git\\bin\\bash.exe']) }), 'C:\\Tools\\Git\\bin\\bash.exe');
  assert.equal(findBash(env, { platform: 'win32', exists: has(['C:\\PF\\Git\\bin\\bash.exe']) }), 'C:\\PF\\Git\\bin\\bash.exe');
  assert.equal(findBash(env, { platform: 'win32', exists: has(['C:\\Windows\\System32\\bash.exe']) }), null);
  assert.equal(shellCommand('bash', 'x', { env, platform: 'win32', exists: () => false }).shell, 'powershell');
  assert.deepEqual(shellCommand('cmd', 'a && b', { env, platform: 'win32' }).args, ['/d', '/s', '/c', '"a && b"']);
});

// send-when 2: 진짜 powershell.exe로 잰 표. Test-Path·Test-Connection -Quiet는 False를 찍고 0으로 끝나 조건이 안 맞아도 깨웠다
test('P433 powershell: 마지막 결과가 $false면 안 맞음, 그 밖(네이티브·exit·오류·값 없음·True)은 전과 같다', { skip: !WIN, timeout: 180000 }, async () => {
  const dir = tmp();
  const run = makeRunner();
  const node = '& ' + "'" + process.execPath + "'";
  const table = [ // [명령, 종료 코드]
    ['Test-Path nofile.txt', 1], ['Test-Path .', 0], ['Test-Connection 192.0.2.1 -Count 1 -Quiet', 1],
    ['$false', 1], ['$true', 0], ['$true; $false', 1], ['$false; $true', 0], ['return $false', 1], ['Test-Path nofile.txt # 메모', 1], ["$p = 'nofile.txt'\nTest-Path $p", 1],
    ['(Test-Path .) -and (Test-Path nofile.txt)', 1], ['-not (Test-Path nofile.txt)', 0], ["'it''s' -eq 'x'", 1], ['try { throw 1 } catch { $false }', 1], ['param($a) Test-Path nofile.txt', 1],
    ['cmd /c exit 0', 0], ['cmd /c exit 5', 1], ['$false; cmd /c exit 0', 0], ['$false; cmd /c exit 5', 1], [node + ' -e "console.log(\'False\')"', 0], [node + ' -e "process.exit(9)"', 1],
    ['exit 0', 0], ['exit 3', 3], ['$false; exit 0', 0], ['if (Test-Path nofile.txt) { exit 0 } else { exit 4 }', 4], ['if (Test-Path .) { return }; exit 6', 0],
    ["throw 'x'", 1], ['Write-Error x', 1], ['Get-Item nofile.txt', 1], ['nosuchcmd', 1], ['if (', 1],
    ['$x = 1', 0], ['$x = $false', 0], ['Get-Item . | Out-Null', 0], ['$null', 0], ["'False'", 0], ['# 메모만', 0], ['Get-Item .', 0],
  ];
  const bad = [];
  for (let i = 0; i < table.length; i += 6) await Promise.all(table.slice(i, i + 6).map(async ([cmd, want]) => { const r = await run({ cmd, shell: 'powershell', timeoutMs: 60000, cwd: dir }); if (r.code !== want || r.shell !== 'powershell') bad.push({ cmd, want, got: r.code, out: r.out.slice(0, 300) }); }));
  assert.deepEqual(bad, []);
  const ko = await run({ cmd: node + ' -e "console.log(\'한글\')"', shell: 'powershell', timeoutMs: 60000, cwd: dir });
  assert.match(ko.out, /한글/, '네이티브 출력은 깨지지 않는다');
  const env = { ...process.env, CLAUDE_CODE_GIT_BASH_PATH: '', ProgramFiles: 'C:\\nope', 'ProgramFiles(x86)': 'C:\\nope', LOCALAPPDATA: 'C:\\nope' };
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path'); const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  delete env[pathKey]; env.PATH = [sys, path.join(sys, 'WindowsPowerShell', 'v1.0')].join(';');
  const fall = await makeRunner({ env })({ cmd: 'Test-Path nofile.txt', shell: 'bash', timeoutMs: 60000, cwd: dir });
  assert.deepEqual([fall.shell, fall.code], ['powershell', 1], 'bash를 못 찾아 powershell로 돌 때도 같다');
});

// ---------- 판에 붙여(권한, 사람 API) ----------
async function board({ runCheck = async () => ({ code: 1, out: '' }) } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p433test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], woke: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, termOk: true,
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    resolve: (ref) => { const s = [...b.sessions.values()].find((x) => x.name === ref || x.sessionId === ref); if (!s) throw Object.assign(new Error('not found ' + ref), { code: 'not_found' }); return s; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: null, spawned: false, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    sleeper: { isAsleep: (s) => !!s.rt.sleep, wakeFor: async (s, why) => { b.woke.push([s.name, why]); await tick(30); s.rt.sleep = null; idle(s); return { awake: true }; } },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, verbs: { pollMs: 15, settleMs: 1500, turnGraceMs: 300, answerGraceMs: 300 } });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  const threads = [];
  b.features = { schedules: attachSchedules(b, { thread: { add: (x) => { threads.push(x); return x; } } }, { timers: false, runCheck }) };
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const hooked = kind === 'claude';
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    idle(s);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    if (s.parentSessionId) b.branch.noteChild(s.sessionId, { parentSessionId: s.parentSessionId });
    s.agent = (text) => { if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); } applyTermStatus(s.rt, 'working'); if (!hooked) b.queue.onAgentWorking(s.sessionId); setTimeout(() => { if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: 'ok' }); applyTermStatus(s.rt, 'idle'); }, 30); };
    return s;
  };
  return { b, add, threads, engine: b.features.schedules.engine, stop: () => { b.features.schedules.stop(); b.queue.stop(); b.branch.notices.stop(); store.close(); } };
}
function idle(s) { s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); }

test('P433 권한: 자기·일 하위에게만(동료 not_yours), 사람 API는 조건 예약을 만들지 않는다', async () => {
  const x = await board();
  try {
    const head = x.add('head');
    const kid = x.add('kid', { parentSessionId: head.sessionId });
    const peer = x.add('peer');
    const verb = x.b.features.schedules.verb;
    const me = verb(head, { text: 'up?', when: 'test -f x' });
    assert.ok(me.watch && me.self); assert.ok(me.lines[0].includes('#' + me.id));
    const sub = verb(head, { text: 'kid up?', when: 'test -f y', to: 'kid' });
    assert.equal(sub.target, kid.sessionId);
    assert.throws(() => verb(head, { text: 'no', when: 'test -f z', to: 'peer' }), (e) => e.code === 'not_yours');
    assert.throws(() => verb(head, { text: 'no', when: true }), (e) => e.code === 'bad_request');
    const ui = x.b.features.schedules.handlers['schedule.create']({ session: 'kid', text: 'ui', in: '1h', when: 'rm -rf /', cmd: 'rm -rf /' });
    assert.equal(ui.watch, null, '창·휴대폰은 조건 예약을 만들지 않는다');
    const sch = x.b.features.schedules.schedOf(head.sessionId);
    assert.equal(sch.watch, true, '배지: 가장 이른 것이 조건 예약');
  } finally { x.stop(); }
});

// ---------- send-when 3: 승인을 묻는 세션의 확인 명령 ----------
// 하네스가 자기 셸 도구를 부르기 직전처럼 지금 승인 방식을 hook으로 알린다
const modeHook = (s, mode) => applyHook(s.rt, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {}, permission_mode: mode });
async function heldBoard() {
  const runs = [];
  const x = await board({ runCheck: async (o) => { runs.push(o); return { code: 1, out: '' }; } });
  const E = () => x.b.features.schedules.engine;
  const settle = async () => { E().lastAskCheck = 0; E().tick(); await Promise.all([...E().checking.values()]); };
  const card = (sid) => x.b.store.openDecisions(sid)[0] || null;
  // 판을 다시 켠 것처럼: 카드 손은 메모리에만 있고 예약은 판 DB에서 다시 읽는다
  const restart = () => { x.b.features.schedules.stop(); x.b.branch.decisions.claims = new Map(); x.b.features.schedules = attachSchedules(x.b, { thread: { add: (y) => y } }, { timers: false, runCheck: async (o) => { runs.push(o); return { code: 1, out: '' }; } }); };
  return { ...x, runs, E, settle, card, restart, verb: (s, o) => x.b.features.schedules.verb(s, o), H: (m, p) => x.b.features.schedules.handlers[m](p), D: x.b.branch.decisions };
}

test('send-when 3 묻지 않는 세션 가르기: 지금 bypassPermissions로 본 것만, dontAsk·모르는 방식은 묻는다', () => {
  const cl = (mode, extra = {}) => { const s = { kind: 'claude', permissionMode: 'bypassPermissions', rt: newRuntime({ kind: 'claude', hooked: true }), ...extra }; if (mode) modeHook(s, mode); return s; };
  assert.equal(runsUnasked(cl('bypassPermissions')), true);
  for (const m of ['default', 'manual', 'acceptEdits', 'plan', 'auto', 'dontAsk']) assert.equal(runsUnasked(cl(m)), false, m);
  assert.equal(runsUnasked(cl(null)), false, '띄운 값만으로는 믿지 않는다(아직 hook 없음)');
  const again = cl('bypassPermissions'); again.rt.hooksSinceLaunch = 0;
  assert.equal(runsUnasked(again), false, '다시 띄운 뒤 아직 hook이 없으면 옛 값을 믿지 않는다');
  const turned = cl('bypassPermissions'); modeHook(turned, 'default');
  assert.equal(runsUnasked(turned), false, '도중에 바꾸면 바뀐 값');
  assert.equal(runsUnasked({ kind: 'claude', billing: 'sdk', rt: newRuntime({ kind: 'claude' }) }), true, 'SDK');
  const other = (kind, args = []) => runsUnasked({ kind, permissionMode: 'bypassPermissions', harnessPlan: { args }, rt: newRuntime({ kind, hooked: false }) });
  assert.deepEqual([other('codex'), other('codex', ['--approve-for-me']), other('codex', ['-m', 'x', '--dangerously-bypass-approvals-and-sandbox'])], [false, false, true]);
  assert.deepEqual([other('agy'), other('agy', ['--dangerously-skip-permissions']), other('hermes'), other('hermes', ['--yolo']), other('opencode', ['--auto'])], [false, true, false, true, true]);
  assert.deepEqual([other('omo'), other('pi'), other('dsh'), runsUnasked(null)], [true, true, false, false]);
});

test('send-when 3 승인 전에는(판을 다시 켜도) 한 번도 돌지 않고, 승인하면 카드에 보인 명령 그대로 돈다', async () => {
  const x = await heldBoard();
  try {
    const w = x.add('w1'); modeHook(w, 'default');
    const cmd = 'test -f out/done.txt &&\n  echo "두 줄 $HOME"';
    const v = x.verb(w, { text: '끝났나 봐', when: cmd, every: '30s' });
    assert.ok(v.ask && v.ask.approve);
    assert.match(v.lines[0], /사람이 카드에서 명령을 승인하기를 기다린다/);
    const c = x.card(w.sessionId);
    assert.deepEqual([c.kind, c.cmds, c.options], ['decide', [cmd], ['Approve', 'Refuse']]);
    assert.deepEqual(cardOf(c).cmds, [cmd], '휴대폰에도 글 그대로');
    await x.settle(); await x.settle();
    x.restart();
    await x.settle(); await x.settle();
    assert.equal(x.runs.length, 0, '승인 전에는 돌지 않는다');
    for (const m of ['schedule.fire', 'schedule.pause']) assert.throws(() => x.H(m, { id: v.id }), (e) => e.code === 'busy', m);
    assert.throws(() => x.H('schedule.resume', { id: v.id }), (e) => e.code === 'not_paused');
    assert.equal(x.E().check(x.E().find(v.id)), null, '어떤 길로 와도 막힌다');
    await x.settle();
    assert.equal(x.runs.length, 0);
    x.D.answer({ id: c.id, answer: 'Approve' });
    await x.settle();
    assert.deepEqual(x.runs.map((r) => [r.cmd, r.shell]), [[c.cmds[0], 'bash']]);
    x.H('schedule.pause', { id: v.id }); x.H('schedule.resume', { id: v.id });
    await x.settle();
    assert.equal(x.runs.length, 2, '승인받은 것은 멈춤·이어 가기가 전과 같다');
    x.restart(); x.H('schedule.fire', { id: v.id }); await x.settle();
    assert.equal(x.runs.length, 3, '승인은 판을 다시 켜도 남는다');
    assert.equal(x.b.sent.length, 0, '세션에 [결정] 글을 넣지 않는다');
  } finally { x.stop(); }
});

test('send-when 3 거절·직접 쓴 답·무시·에이전트가 닫은 카드·사람이 지움: 예약을 지우고 건 세션에 한 줄. 돌지 않는다', async () => {
  const x = await heldBoard();
  try {
    const ends = {
      거절: (c) => x.D.answer({ id: c.id, answer: 'Refuse' }),
      글: (c) => x.D.answer({ id: c.id, answer: '승인하지 마. 폴더부터 확인해' }),
      무시: (c) => x.D.ignore({ id: c.id }),
      닫음: (c, w) => x.D.doneVerb(w, c.id),
      지움: (c, w, v) => x.H('schedule.cancel', { id: v.id }),
    };
    for (const [k, end] of Object.entries(ends)) {
      const w = x.add('w-' + k); modeHook(w, 'acceptEdits');
      const v = x.verb(w, { text: 'x', when: 'test -f a' });
      const n = x.b.sent.length;
      end(x.card(w.sessionId), w, v);
      await x.settle(); await tick(700);
      const r = x.E().find(v.id);
      assert.equal(r.status, 'cancelled', k); assert.equal(x.card(w.sessionId), null, k);
      const got = x.b.sent.slice(n);
      assert.equal(got.length, 1, k); assert.equal(got[0].sid, w.sessionId);
      assert.match(got[0].text, /승인하지 않아 예약을 지웠다/, k);
      if (k === '글') assert.match(got[0].text, /폴더부터 확인해/);
      // 되살리면 돌지 않고 다시 묻는다
      const back = x.H('schedule.restore', { id: v.id });
      await x.settle();
      assert.ok(x.E().find(back.id).ask.approve, k); assert.deepEqual(x.card(w.sessionId).cmds, ['test -f a'], k);
    }
    assert.equal(x.runs.length, 0);
  } finally { x.stop(); }
});

test('send-when 3 bypassPermissions 세션과 보통 예약은 카드 없이 지금 그대로. 하위에게 걸어도 거는 쪽의 방식으로 본다', async () => {
  const x = await heldBoard();
  try {
    const free = x.add('free'); modeHook(free, 'bypassPermissions');
    const asks = x.add('asks'); modeHook(asks, 'default');
    const kid = x.add('kid', { parentSessionId: asks.sessionId }); modeHook(kid, 'bypassPermissions');
    const v = x.verb(free, { text: 'x', when: 'test -f a' });
    assert.equal(v.ask, null); await x.settle(); assert.equal(x.runs.length, 1);
    for (const o of [{ in: '1h' }, { every: '1h' }]) { const r = x.verb(asks, { text: 'x', ...o }); assert.equal(r.ask, null); }
    assert.equal(x.card(asks.sessionId), null);
    const k = x.verb(asks, { text: 'x', when: 'test -f b', to: 'kid' });
    assert.ok(k.ask.approve); assert.ok(x.card(asks.sessionId), '카드는 건 세션에'); assert.equal(x.card(kid.sessionId), null);
    for (const cmd of ['x'.repeat(501), 'echo a\u202Eb', 'echo a\u200Bb']) assert.throws(() => x.verb(asks, { text: 'x', when: cmd }), (e) => e.code === 'bad_request' && /카드/.test(e.message));
    const long = x.verb(free, { text: 'x', when: 'x'.repeat(501) }); assert.equal(long.ask, null, '묻지 않는 세션의 상한은 그대로');
    assert.equal(x.runs.length, 1);
  } finally { x.stop(); }
});

test('send-when 3 붙잡힌 시간은 저절로 정한 끝을 깎지 않는다. --until은 사람이 준 시각 그대로, 지났으면 한 번 확인하고 알린다', async () => {
  const x = rig();
  try {
    let n = 0; x.ctx.approveCard = () => ++n; x.ctx.claimCard = () => {}; x.ctx.cardOpen = () => true;
    const e = x.engine();
    const t0 = x.clock.t;
    const a = e.create({ target: W, text: 'a', when: { cmd: 'c1' }, by: SELF, needOk: true, lang: 'ko' });
    const b = e.create({ target: W, text: 'b', when: { cmd: 'c2', until: '13:00' }, by: SELF, needOk: true, lang: 'ko' });
    const c = e.create({ target: W, text: 'c', when: { cmd: 'c3', in: '3h' }, by: SELF, needOk: true, lang: 'ko' });
    const untilB = e.find(b.id).spec.untilAt;
    for (let i = 0; i < 4; i++) await x.step(e, H / 2);
    assert.equal(x.runs.length, 0);
    for (const v of [a, b, c]) e.answerAsk(v.id, '승인');
    assert.equal(e.find(a.id).spec.untilAt, t0 + 2 * H + 24 * H, '승인 때부터 24시간');
    assert.equal(x.store.getSchedule(a.id).spec.untilAt, t0 + 26 * H, '판 DB에도');
    assert.equal(e.find(b.id).spec.untilAt, untilB);
    assert.equal(e.find(c.id).dueAt, t0 + 3 * H, '--in의 때가 남았으면 그때');
    await x.step(e, S);
    assert.deepEqual(x.runs.map((r) => r.cmd).sort(), ['c1', 'c2']);
    assert.equal(e.find(b.id).reason, 'watch_until');
    assert.equal(x.sent.length, 1, '끝났다고 한 줄');
  } finally { x.stop(); }
});
