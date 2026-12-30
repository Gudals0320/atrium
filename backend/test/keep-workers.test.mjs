// lean-workers 2·3단계: 오래 쓰는 워커(--keep). 착지 뒤에도 닫지 않고(마지막 치우기 일을 남김), 새 일 앞에 /clear를 넣는다.
// /clear를 넣지 않는 때(부모 결정): --continue, 앞 일 실패·done 없음(부모에게 알림), 답을 기다리는 질문, 줄 선 --continue 일, 띄울 때의 첫 일, --keep 아님.
// 진짜 Store·WorkUnits·Lander와 임시 git 저장소. 전달 대기열은 넣은 글만 모으는 가짜다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import * as git from '../src/git.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { Lander } from '../src/land.mjs';
import { keepClearPlan, isKeep, convTokens } from '../src/keep-worker.mjs';
import { SDK_BILLING } from '../src/sdk-session.mjs';

const tmp = (p = 'mtask-keep-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), '1\n');
  G(dir, 'add', '-A'); G(dir, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp('mtask-keepwt-'), 'k1');
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-k1', wt, 'dev');
  return { dir, wt };
}
async function board(dir, { summary = null } = {}) {
  const store = new Store(path.join(tmp('mtask-keepdb-'), 'board.db'));
  const ws = await git.workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sent = [];
  const b = {
    store, sessions: new Map(), log: () => {}, api: { broadcast: () => {} }, features: { settings: { get: () => ({ language: 'ko' }) } },
    queue: { n: 0, enqueue(sid, text, opts = {}) { const d = { deliveryId: 'd' + ++this.n, status: 'queued' }; sent.push({ sid, text, raw: !!opts.raw, origin: opts.origin || null, ...d }); return d; }, cancel() {} },
    ...(summary ? { summary } : {}),
  };
  const U = new WorkUnits(b, null);
  b.lander = new Lander(b, U);
  let n = 0;
  const add = (name, cwd, extra = {}) => { const s = { sessionId: 's' + ++n + '-' + name, name, cwd, kind: 'claude', origin: 'board', workspaceKey: ws.key, rt: newRuntime({ kind: 'claude' }), createdAt: n, ...extra }; b.sessions.set(s.sessionId, s); store.insertSession ? null : null; return s; };
  const lead = add('lead', dir, { git: { branch: 'dev' } });
  const child = (name, wt, worker, extra = {}) => add(name, wt, { parentSessionId: lead.sessionId, git: { isWorktree: true, cwd: wt }, worker, ...extra });
  const to = (s) => sent.filter((d) => d.sid === s.sessionId);
  let clock = Date.now(); // 닫힌 시각은 늘 앞으로(같은 밀리초에 닫혀 순서가 흔들리지 않게)
  const close = (unitId, status) => { const u = store.getUnit(unitId); const at = ++clock; const result = status === 'done' ? 'ok' : status === 'failed' ? 'failed' : null; for (const tr of store.triesOfUnit(unitId)) if (!tr.endedAt) store.updateTry(tr.id, { endedAt: at, ...(result ? { result } : { stopReason: status }) }); store.updateUnit(unitId, { status, closedAt: at }); return u; };
  // 판이 쉼으로 끝낸 시도(결과 없음, 일은 열린 채: delivery-fu 2)
  const rest = (unitId) => { for (const tr of store.triesOfUnit(unitId)) if (!tr.endedAt) store.updateTry(tr.id, { endedAt: ++clock, stopReason: 'idle_no_done' }); };
  const stop = () => { U.stops.stop(); store.close(); };
  return { b, U, store, lead, child, to, close, rest, sent, stop };
}
const KEEP = { keep: true, lean: { mcp: [], plugins: [] } };

test('--keep 워커의 다음 일: /clear(raw)를 머리보다 먼저 넣고, 머리 셋째 줄 끝에 맞추기·진행 메모·지시서 한 줄', async () => {
  const { dir, wt } = repo();
  const B = await board(dir);
  try {
    const k = B.child('k1', wt, KEEP);
    const first = B.U.create(B.lead, k, 'first task', 'child');
    assert.equal(first.keep, undefined, '띄울 때의 첫 일은 새 대화라 /clear 없음');
    assert.equal(B.to(k).length, 1);
    assert.doesNotMatch(B.to(k)[0].text, /계속 쓰는 워커/);
    B.close(first.unit.id, 'done');
    const next = B.U.create(B.lead, k, 'second task', 'prompt');
    assert.deepEqual(next.keep, { clear: true });
    const got = B.to(k).slice(1);
    assert.equal(got.length, 2);
    assert.equal(got[0].text, '/clear'); assert.equal(got[0].raw, true); assert.equal(got[0].origin.kind, 'board', '판의 글(부모의 대기 글 목록에 나오지 않는다)');
    const head = got[1].text.split('\n');
    assert.match(head[2], /계속 쓰는 워커의 다음 일이다\(판이 \/clear로 대화를 비웠다\): 먼저 맞추고\(`git fetch` 뒤 `git merge --ff-only dev`.*진행 메모와 지시서를 읽고, 메모에 이 일의 새 절을 연다/);
    assert.ok(head.filter((l) => l.startsWith('[Atrium]')).length <= 3, '판 줄은 세 줄 이하');
    assert.equal(head[2].split('--ff-only').length - 1, 1, '맞추라는 말은 한 번(착지 꼬리의 시작 문장은 뺀다)');
    assert.equal(B.to(k)[0].text.split('--ff-only').length - 1, 1, '첫 일은 착지 꼬리가 맞추라고 한다');
    assert.match(got[1].text, /second task$/);
    const ev = B.store.eventsOf ? B.store.eventsOf(k.sessionId) : null;
    if (ev) assert.ok(ev.some((e) => e.type === 'keep_clear'));
  } finally { B.stop(); }
});

test('/clear를 넣지 않는 때: --continue, 앞 일 실패·done 없음, 답을 기다리는 질문, 줄 선 --continue 일, --keep 아님', async () => {
  const { dir, wt } = repo();
  let ask = false;
  const B = await board(dir, { summary: () => ({ state: ask ? 'waiting' : 'ready', ask: ask ? { kind: 'question' } : null }) });
  try {
    const k = B.child('k1', wt, KEEP);
    const u1 = B.U.create(B.lead, k, 't1', 'child'); B.close(u1.unit.id, 'done');
    const c = B.U.create(B.lead, k, 't2', 'prompt', { meta: { continue: true } });
    assert.deepEqual(c.keep, { clear: false, skip: 'continue' });
    assert.ok(!B.to(k).some((d) => d.text === '/clear'));
    assert.match(B.to(k).at(-1).text, /계속 쓰는 워커의 다음 일이다: 먼저 맞추고/, '머리는 있되 새 대화라고 하지 않는다');
    B.close(c.unit.id, 'failed');
    const f = B.U.create(B.lead, k, 't3', 'prompt');
    assert.deepEqual(f.keep, { clear: false, skip: 'prev_failed', prev: c.unit.id });
    B.close(f.unit.id, 'cancelled');
    const nd = B.U.create(B.lead, k, 't4', 'prompt');
    assert.equal(nd.keep.skip, 'prev_no_done');
    B.close(nd.unit.id, 'done');
    ask = true;
    const a = B.U.create(B.lead, k, 't5', 'prompt');
    assert.equal(a.keep.skip, 'ask');
    ask = false; B.close(a.unit.id, 'done');
    assert.ok(!B.to(k).some((d) => d.text === '/clear'), '위 어느 때도 /clear 없음');
    // 줄 선 --continue 일: 열린 일 뒤에 --continue 일이 줄 서 있으면 그 앞 일에도 /clear를 넣지 않는다
    const open = B.U.create(B.lead, k, 't6', 'prompt');
    assert.equal(open.keep.clear, true);
    const q1 = B.U.create(B.lead, k, 't7', 'prompt'); assert.equal(q1.held, true);
    const q2 = B.U.create(B.lead, k, 't8', 'prompt', { meta: { continue: true } }); assert.equal(q2.held, true);
    B.close(open.unit.id, 'done');
    const p = B.U.pump(k.sessionId);
    assert.equal(p.keep.skip, 'continue_queued');
    // --keep 아닌 워커: 머리 그대로, /clear 없음
    const w = B.child('w1', wt, { lean: { mcp: [], plugins: [] } });
    const w1 = B.U.create(B.lead, w, 'x', 'child'); B.close(w1.unit.id, 'done');
    const w2 = B.U.create(B.lead, w, 'y', 'prompt');
    assert.equal(w2.keep, undefined);
    assert.ok(!B.to(w).some((d) => d.text === '/clear' || /계속 쓰는 워커/.test(d.text)));
  } finally { B.stop(); }
});

test('판이 쉼으로 끝낸 앞 시도(일은 열린 채) 뒤의 새 일에는 /clear를 넣지 않는다(늦은 done이 앞 일의 보고가 되게)', async () => {
  const { dir, wt } = repo();
  const B = await board(dir);
  try {
    const k = B.child('k1', wt, KEEP);
    const u1 = B.U.create(B.lead, k, 't1', 'child'); B.close(u1.unit.id, 'done');
    const u2 = B.U.create(B.lead, k, 't2', 'prompt'); assert.equal(u2.keep.clear, true);
    const held = B.U.create(B.lead, k, 't3', 'prompt'); assert.equal(held.held, true);
    B.rest(u2.unit.id);
    assert.equal(B.store.getUnit(u2.unit.id).status, 'open', '일은 열린 채');
    const p = B.U.pump(k.sessionId);
    assert.deepEqual(p.keep, { clear: false, skip: 'prev_no_done', prev: u2.unit.id });
    assert.equal(B.to(k).filter((d) => d.text === '/clear').length, 1, '/clear는 t2 앞의 한 번뿐');
  } finally { B.stop(); }
});

test('붙잡아 두었다 넣은 일이 앞 일 실패로 /clear를 건너뛰면 부모에게 한 줄', async () => {
  const { dir, wt } = repo();
  const B = await board(dir);
  try {
    const k = B.child('k1', wt, KEEP);
    const u1 = B.U.create(B.lead, k, 't1', 'child');
    const held = B.U.create(B.lead, k, 't2', 'prompt'); assert.equal(held.held, true);
    B.close(u1.unit.id, 'failed');
    const p = B.U.pump(k.sessionId);
    assert.equal(p.keep.skip, 'prev_failed');
    const note = B.to(B.lead).map((d) => d.text).find((x) => /\/clear 없이/.test(x));
    assert.equal(note, '[Atrium] 일 ' + held.unit.id + '을 /clear 없이 @k1에게 넣었다: 앞 일 ' + u1.unit.id + '이 실패로 끝나 같은 대화로 잇는다.');
  } finally { B.stop(); }
});

test('착지 뒤 --keep 워커는 닫지 않고 치우기 일을 남긴다. 착지 줄은 열어 둔다고 말한다', async () => {
  const { dir, wt } = repo();
  const B = await board(dir);
  try {
    const k = B.child('k1', wt, KEEP);
    const job = { root: dir, worktree: wt, branch: 'worktree-k1', target: 'dev', holder: null, parent: B.lead.sessionId, name: 'k1' };
    assert.equal(B.b.lander.closeSoon(k, job), 'kept');
    assert.equal(B.b.lander.pendingClose.has(k.sessionId), false, '닫기 일을 걸지 않는다');
    assert.deepEqual(k.worker.keptJob, job);
    assert.ok(fs.existsSync(wt), '워크트리 그대로');
    const lines = B.b.lander.landedLines({ tip: 'abcdef1234', branch: 'worktree-k1', target: 'dev' }, 'en', 'k1');
    assert.match(lines[0], /Kept \(--keep\): @k1 and its worktree stay for the next task.*child-kill k1/);
    assert.match(B.b.lander.childTail(k, null), /다음 일을 위해 너와 워크트리를 둔다/);
    assert.doesNotMatch(B.b.lander.childTail(B.child('w0', wt, null), null), /다음 일을 위해/);
    // --keep 아닌 워커는 옛 그대로 닫기 일을 건다
    const w = B.child('w1', wt, null);
    B.b.lander.closeDelayMs = 1e9;
    B.b.lander.closeSoon(w, job);
    assert.equal(B.b.lander.pendingClose.has(w.sessionId), true);
    assert.equal(isKeep(w), false);
  } finally { B.stop(); }
});

test('keepClearPlan: SDK·다른 종류는 넣지 않는다, 열린 시도가 있으면 넣지 않는다', () => {
  const st = { openTryOf: (sid) => (sid === 'busy' ? { id: 't' } : null), queuedUnitsOf: () => [], unitsTo: () => [] };
  const b = { hooked: (s) => s.kind === 'claude' };
  const unit = { id: 'u2', origin: 'prompt', createdAt: 2 };
  assert.equal(keepClearPlan(b, st, unit, { sessionId: 'a', kind: 'claude', worker: null }), null);
  assert.equal(keepClearPlan(b, st, { ...unit, origin: 'child' }, { sessionId: 'a', kind: 'claude', worker: KEEP }), null);
  assert.deepEqual(keepClearPlan(b, st, unit, { sessionId: 'a', kind: 'codex', worker: KEEP }), { clear: false, skip: 'not_claude' });
  assert.deepEqual(keepClearPlan({ hooked: () => false }, st, unit, { sessionId: 'a', kind: 'claude', worker: KEEP }), { clear: false, skip: 'not_claude' });
  assert.deepEqual(keepClearPlan(b, st, unit, { sessionId: 'a', kind: 'claude', billing: SDK_BILLING, worker: KEEP }), { clear: false, skip: 'sdk' });
  assert.deepEqual(keepClearPlan(b, st, unit, { sessionId: 'busy', kind: 'claude', worker: KEEP }), { clear: false, skip: 'open_try' });
  assert.deepEqual(keepClearPlan(b, st, unit, { sessionId: 'a', kind: 'claude', worker: KEEP }), { clear: true });
});

test('keepClearPlan: AGY --keep 워커는 hook 없이도 /clear를 넣고, 기존 건너뜀 조건은 그대로 따른다', () => {
  const baseSt = { openTryOf: () => null, queuedUnitsOf: () => [], lastTryOfSession: () => null, unitsTo: () => [] };
  const b = { hooked: () => false }; // AGY는 hook이 없다
  const agy = { sessionId: 'agy1', kind: 'agy', worker: KEEP };
  const unit = { id: 'u2', origin: 'prompt', createdAt: 2 };

  // hook이 false여도 AGY --keep는 /clear
  assert.deepEqual(keepClearPlan(b, baseSt, unit, agy), { clear: true });
  // --continue
  assert.deepEqual(keepClearPlan(b, baseSt, { ...unit, meta: { continue: true } }, agy), { clear: false, skip: 'continue' });
  // prev_failed
  assert.deepEqual(keepClearPlan(b, { ...baseSt, lastTryOfSession: () => ({ unitId: 'u1', result: 'failed' }) }, unit, agy), { clear: false, skip: 'prev_failed', prev: 'u1' });
  // prev_no_done
  assert.deepEqual(keepClearPlan(b, { ...baseSt, lastTryOfSession: () => ({ unitId: 'u1', result: null }) }, unit, agy), { clear: false, skip: 'prev_no_done', prev: 'u1' });
  // ask (summary 또는 rt.ask)
  assert.deepEqual(keepClearPlan({ ...b, summary: () => ({ state: 'waiting', ask: { kind: 'question' } }) }, baseSt, unit, agy), { clear: false, skip: 'ask' });
  assert.deepEqual(keepClearPlan(b, baseSt, unit, { ...agy, rt: { ask: { kind: 'question' } } }), { clear: false, skip: 'ask' });
  // open_try
  assert.deepEqual(keepClearPlan(b, { ...baseSt, openTryOf: () => ({ id: 'tr1' }) }, unit, agy), { clear: false, skip: 'open_try' });
  // continue_queued
  assert.deepEqual(keepClearPlan(b, { ...baseSt, queuedUnitsOf: () => [{ id: 'u3', meta: { continue: true } }] }, unit, agy), { clear: false, skip: 'continue_queued' });
});

test('WorkUnits.dispatch: AGY --keep 워커의 다음 일 앞에 /clear(raw)를 넣고 keep_clear 이벤트를 남긴다', async () => {
  const { dir, wt } = repo();
  const B = await board(dir);
  B.b.hooked = () => false; // AGY는 hook이 없다
  try {
    const k = B.child('agy1', wt, KEEP, { kind: 'agy', rt: newRuntime({ kind: 'agy' }) });
    const first = B.U.create(B.lead, k, 'first agy task', 'child');
    assert.equal(first.keep, undefined, '띄울 때의 첫 일은 /clear 없음');
    B.close(first.unit.id, 'done');

    const next = B.U.create(B.lead, k, 'second agy task', 'prompt');
    assert.deepEqual(next.keep, { clear: true });
    const got = B.to(k).slice(1);
    assert.equal(got.length, 2);
    assert.equal(got[0].text, '/clear');
    assert.equal(got[0].raw, true);
    assert.equal(got[0].origin.kind, 'board');
    assert.match(got[1].text, /second agy task$/);
    assert.match(got[1].text, /판이 \/clear로 대화를 비웠다/);
    const evs = B.store.firstEvents(k.sessionId, 'keep_clear');
    assert.equal(evs.length, 1);
    assert.equal(evs[0].data.unitId, next.unit.id);
    assert.equal(evs[0].data.deliveryId, got[0].deliveryId);
  } finally { B.stop(); }
});

test('convTokens: AGY는 tmp/statusline/<sid>.json의 meter.used 토큰 수를 읽고 없으면 null', () => {
  const dataDir = tmp('mtask-keep-agy-');
  try {
    const slDir = path.join(dataDir, 'tmp', 'statusline');
    fs.mkdirSync(slDir, { recursive: true });
    const b = { cfg: { dataDir } };
    const t = { sessionId: 'agy-s1', kind: 'agy' };

    // 파일 없음 → null
    assert.equal(convTokens(b, t), null);
    // 정상 meter.used 값(atrium-statusline.mjs writeCache 꼴)
    fs.writeFileSync(path.join(slDir, 'agy-s1.json'), JSON.stringify({ key: 'k', at: 1, out: '', meter: { used: 42000, conv: 'c1' } }));
    assert.equal(convTokens(b, t), 42000);
    // 0도 유효한 토큰 수
    fs.writeFileSync(path.join(slDir, 'agy-s1.json'), JSON.stringify({ meter: { used: 0 } }));
    assert.equal(convTokens(b, t), 0);
    // 음수·meter 없음·깨진 JSON → null
    fs.writeFileSync(path.join(slDir, 'agy-s1.json'), JSON.stringify({ meter: { used: -5 } }));
    assert.equal(convTokens(b, t), null);
    fs.writeFileSync(path.join(slDir, 'agy-s1.json'), JSON.stringify({ used: 42000 }));
    assert.equal(convTokens(b, t), null);
    fs.writeFileSync(path.join(slDir, 'agy-s1.json'), '{bad json');
    assert.equal(convTokens(b, t), null);
    // dataDir 없음 → null
    assert.equal(convTokens({}, t), null);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
