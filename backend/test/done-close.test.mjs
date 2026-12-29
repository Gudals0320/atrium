// done-autoclose B: 끝난 하위 워커를 판이 닫는다(done-close.mjs, 사람 결정 2026-12-22 "자동으로 닫기").
// 진짜 Store·WorkUnits·Lander·DoneCloser와 임시 git 저장소. 시계는 주입하고, 전달 대기열·잠재우기·끄기는 가짜다(잠재우기 판정 함수는 진짜).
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
import { DoneCloser, doneClosePlan, TREE_RECHECK_MS } from '../src/done-close.mjs';
import { Decisions, HOLD } from '../src/decisions.mjs';
import { SETTINGS as SCHEMA } from '../src/settings.mjs';
import { VERBS } from '../src/cli-contract.mjs';
import { TEXTS as CLI } from '../src/texts/board-cli.mjs';
import { attachWtOrphans } from '../src/wt-orphans.mjs';

const MIN = 60_000;
const dirs = [];
const tmp = (p = 'mtask-doneclose-') => { const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
test.after(() => { for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch {} });
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), '1\n');
  G(dir, 'add', '-A'); G(dir, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp('mtask-doneclosewt-'), 'w1');
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-w1', wt, 'dev');
  return { dir, wt };
}
// 판 하나. db를 주면 같은 기록으로 다시 뜬 판이다(메모리의 것은 비고 세션·일은 기록에서)
async function board({ dir = null, db = null, clock = null, sessions = null, min = 10 } = {}) {
  dir ||= tmp();
  db ||= path.join(tmp('mtask-doneclosedb-'), 'board.db');
  const store = new Store(db);
  const ws = await git.workspaceOf(dir);
  if (!store.getWorkspace(ws.key)) store.insertWorkspace({ ...ws, createdAt: 1 });
  clock ||= { t: Date.now() };
  const cfg = { doneCloseAfterMin: min, language: 'en' };
  const killed = [], sent = [];
  const infoOf = {}; // 세션 이름 → 잠재우기 info에 덮을 값
  const b = {
    dir, db, clock, store, cfg, sessions: sessions || new Map(), log: () => {}, api: { broadcast: () => {} }, killing: new Set(), killed, sent, infoOf,
    features: { settings: { get: () => cfg }, schedules: { engine: { rows: new Map() } } },
    summary: (s) => ({ state: (infoOf[s.name] || {}).state || 'ready', background: (infoOf[s.name] || {}).background || null }),
    sleeper: { going: new Map(), scanBackground: async () => {}, info: (s) => ({ kind: s.kind, state: 'ready', sleeping: false, idleSince: s.idleAt || 0, viewAt: 0, viewed: false, ...(infoOf[s.name] || {}) }) },
    // 진짜 대기열처럼 전달을 기록에 남긴다
    queue: { n: 0, enqueue(sid, text, opts = {}) { const o = opts.origin || { kind: 'board' }; const d = { deliveryId: 'd' + ++this.n + '-' + Math.random().toString(36).slice(2, 7), sessionId: sid, text, status: 'queued', createdAt: clock.t, origin: o.kind, fromSession: o.session || null }; store.insertDelivery(d); sent.push(d); return d; }, cancel(id) { store.updateDelivery(id, { status: 'cancelled' }); }, pending: () => 0 },
    async kill(p) { const s = b.sessions.get(p.session); if (b.killFails) throw Object.assign(new Error('x'), { code: 'close_failed' }); killed.push({ name: s.name, ...p, quiet: b.branch.byParentKill.has(p.session) }); b.sessions.delete(p.session); return { closed: true, after: { archived: true } }; },
  };
  const rel = new Map(); // 세션 ID → 일 부모(없는 열쇠는 계보 부모)
  b.rel = rel;
  b.branch = { byParentKill: new Set(), relIndex: () => ({ workParentOf: (id) => { if (rel.has(id)) return rel.get(id); const s = b.sessions.get(id); const p = s && s.parentSessionId; return p && b.sessions.has(p) ? p : null; } }) };
  const U = new WorkUnits(b, b.branch); b.branch.units = U;
  b.lander = new Lander(b, U, { closeDelayMs: 1 });
  const C = b.doneClose = new DoneCloser(b, U, { now: () => clock.t });
  let n = b.sessions.size;
  const add = (name, extra = {}) => { const s = { sessionId: 's' + ++n + '-' + name, name, cwd: dir, kind: 'claude', origin: 'board', workspaceKey: ws.key, rt: newRuntime({ kind: 'claude' }), createdAt: n, ...extra }; b.sessions.set(s.sessionId, s); return s; };
  const lead = [...b.sessions.values()].find((s) => s.name === 'lead') || add('lead', { git: { branch: 'dev', cwd: dir } });
  const child = (name, extra = {}) => add(name, { parentSessionId: lead.sessionId, ...extra });
  const give = (w, spec = '할 일', from = lead) => U.create(from, w, spec, 'prompt').unit;
  const done = async (w, result = 'ok') => { const r = await U.doneVerb(w, { result, text: 'done' }); return r; };
  const confirm = (sid = lead.sessionId) => { for (const d of sent) if (d.sessionId === sid && store.getDelivery(d.deliveryId).status === 'queued') store.updateDelivery(d.deliveryId, { status: 'confirmed', sentAt: clock.t, confirmedAt: clock.t }); };
  const wait = (m) => { clock.t += m * MIN; };
  const stop = () => { U.stops.stop(); C.stop(); store.close(); };
  return Object.assign(b, { U, C, add, lead, child, give, done, confirm, wait, stop, why: (s) => C.plan(s).why });
}
// done ok로 닫고 보고까지 전해진 워커 하나
async function finished(opts = {}, extra = {}) {
  const B = await board(opts);
  const w = B.child('w1', extra);
  const u = B.give(w);
  await B.done(w);
  B.confirm();
  return { B, w, u };
}
const events = (B, s, kind) => B.store.st('SELECT data FROM events WHERE session_id = ? AND kind = ?').all(s.sessionId, kind).map((r) => JSON.parse(r.data));

test('기다림이 끝나면 닫고 보관한다: 착지 뒤 닫기와 같은 길, 부모에게 알림 없음', async () => {
  const { B, w, u } = await finished();
  try {
    B.wait(9.9); assert.deepEqual(await B.C.tick(), []); assert.equal(B.killed.length, 0, '10분 전에는 닫지 않는다');
    const before = B.sent.length;
    B.wait(0.2); assert.deepEqual(await B.C.tick(), [w.sessionId]);
    assert.deepEqual(B.killed, [{ name: 'w1', session: w.sessionId, confirm: true, after: 'archive', quiet: true }], '보관으로 닫고, 부모의 닫힘 알림을 막는다(byParentKill)');
    assert.equal(B.sent.length, before, '부모에게 글을 더 보내지 않는다');
    assert.equal(events(B, w, 'done_closed')[0].unitId, u.id);
    assert.equal(events(B, w, 'land_closed').length, 0);
    assert.equal(B.sessions.has(B.lead.sessionId), true, '맡긴 세션(맨 위)은 닫지 않는다');
  } finally { B.stop(); }
});

test('기다림은 보고가 부모에게 전해진 때부터 센다(아직이면 닫지 않는다)', async () => {
  const B = await board();
  try {
    const w = B.child('w1'); B.give(w); await B.done(w);
    B.wait(60); assert.equal(B.why(w), 'not_delivered'); assert.deepEqual(await B.C.tick(), []);
    B.confirm(); assert.equal(B.why(w), 'wait');
    B.wait(9); assert.deepEqual(await B.C.tick(), []);
    B.wait(2); assert.equal((await B.C.tick()).length, 1);
  } finally { B.stop(); }
});

test('부모가 atrium wait로 보고를 늦게 가져가면 그때부터 센다', async () => {
  const B = await board();
  try {
    const w = B.child('w1'); B.give(w); await B.done(w);
    B.wait(30);
    assert.equal(B.U.claimForWait(B.lead, w).result, 'ok');
    assert.equal(B.why(w), 'wait');
    B.wait(10.1); assert.equal(B.why(w), null);
  } finally { B.stop(); }
});

test('새 글은 기다림을 처음부터 다시 세고, 새 일은 그 일이 done ok로 닫힐 때까지 둔다', async () => {
  const { B, w } = await finished();
  try {
    B.wait(8);
    const d = B.queue.enqueue(w.sessionId, '참고', { origin: { kind: 'agent', session: B.lead.sessionId } });
    B.store.updateDelivery(d.deliveryId, { status: 'confirmed', sentAt: B.clock.t, confirmedAt: B.clock.t });
    B.wait(5); assert.equal(B.why(w), 'wait', '첫 보고로부터 13분이지만 글로부터는 5분');
    w.idleAt = B.clock.t; B.wait(6); assert.equal(B.why(w), 'wait', '그 글로 돈 턴의 끝부터 다시');
    B.give(w, '이어서'); B.wait(60);
    assert.equal(B.why(w), 'no_mark', '새 일이 열려 있다'); assert.deepEqual(await B.C.tick(), []);
    await B.done(w); B.confirm(); B.wait(9); assert.equal(B.why(w), 'wait');
    B.wait(2); assert.equal((await B.C.tick()).length, 1);
  } finally { B.stop(); }
});

test('열어 두는 때: 워커의 종류·관계·결과', async () => {
  const B = await board();
  try {
    const end = async (w, result = 'ok') => { B.give(w); await B.done(w, result); B.confirm(); return w; };
    const keep = await end(B.child('keep', { worker: { keep: true } }));
    const failed = await end(B.child('failed'), 'failed');
    const peer = await end(B.child('peer')); B.rel.set(peer.sessionId, null); // 뒤에 동료·독립·헤드로 바뀜
    const moved = await end(B.child('moved')); const other = B.add('other'); B.rel.set(moved.sessionId, other.sessionId);
    const top = B.add('top'); // 맡은 일이 없는 맨 위 세션
    B.wait(60);
    assert.deepEqual([keep, failed, peer, moved, top].map(B.why), ['no_mark', 'no_mark', 'not_sub', 'not_sub', 'no_mark']);
    assert.deepEqual(await B.C.tick(), []);
    // 부모가 닫혔다
    const w = await end(B.child('w1')); B.wait(60); assert.equal(B.why(w), null);
    B.sessions.delete(B.lead.sessionId); assert.equal(B.why(w), 'not_sub');
  } finally { B.stop(); }
});

test('열어 두는 때: 남은 일·질문·예약·하위·사람(하나씩 켰다 끈다)', async () => {
  const { B, w, u } = await finished();
  try {
    B.wait(60);
    const sid = w.sessionId; const rows = B.features.schedules.engine.rows;
    const look = async (why, on, off) => {
      assert.equal(B.why(w), null, why + ': 켜기 전에는 닫을 셈이다');
      await on(); assert.equal(B.why(w), why); assert.deepEqual(await B.C.tick(), [], why);
      await off(); B.C.busyAt.clear();
    };
    const info = (v) => [() => { B.infoOf.w1 = v; }, () => { delete B.infoOf.w1; }];
    await look('working', ...info({ state: 'working' }));
    await look('needs_you', ...info({ state: 'waiting' }));
    await look('background', ...info({ bg: true }));
    await look('background', ...info({ background: [{ kind: 'shell' }] })); // SDK 세션의 뒤 일은 요약으로 온다
    await look('inner_work', ...info({ inner: true }));
    await look('scheduled', ...info({ sched: true })); // 세션 안 예약
    await look('draft', ...info({ draft: true })); // 치는 중(보내지 않은 글)
    await look('delivering', ...info({ delivering: 1 }));
    await look('viewing', ...info({ viewed: true, viewAt: B.clock.t }));
    await look('closing', ...info({ closing: true }));
    await look('offline', ...info({ offline: true }));
    await look('wait', () => { w.lastUserInputAt = B.clock.t; }, () => { w.lastUserInputAt = 0; }); // 방금 친 키
    await look('schedule', () => rows.set(1, { status: 'active', target: sid, by: { sessionId: B.lead.sessionId } }), () => rows.clear()); // 남이 건 것
    await look('schedule', () => rows.set(1, { status: 'paused', target: 'x', by: { sessionId: sid } }), () => rows.clear()); // 제가 건 것
    let card; await look('question', () => { card = B.store.addDecision({ sessionId: sid, name: 'w1', question: '?', options: [], createdAt: B.clock.t }); }, () => B.store.endDecision(card.id, { state: 'closed', via: 'agent' }));
    // 답했지만 아직 보내지 않은 답: 쉬면 가는 것도, 사람이 "다음 메시지와"로 붙잡아 둔 것(hold)도
    for (const timing of ['now', 'next', HOLD]) {
      let c; await look('question', () => { c = B.store.addDecision({ sessionId: sid, name: 'w1', question: '색은?', options: [], createdAt: B.clock.t }); B.store.endDecision(c.id, { state: 'answered', answer: '파랑', via: 'human' }); B.store.setHeld(c.id, true); B.store.setTiming(c.id, timing); assert.equal(B.store.openDecisions(sid).length, 0); assert.equal(B.store.heldAnswers(sid)[0].timing, timing); }, () => B.store.setHeld(c.id, false));
    }
    // 턴 끝의 자동 카드를 아직 정하는 중(3분 기다림·화면 답 기다림·할 일 정리)
    for (const k of ['autoWait', 'pending', 'tidying']) await look('card_wait', () => { B.decisions = Object.assign(Object.create(Decisions.prototype), { autoWait: new Map(), pending: new Map(), tidying: new Map() }); B.decisions[k].set(sid, 1); }, () => { delete B.decisions; });
    let kid; await look('live_subs', () => { kid = B.add('kid', { parentSessionId: sid }); }, () => B.sessions.delete(kid.sessionId));
    await look('lane', () => { B.laneDrive = { owners: new Map([[sid, new Set([1])]]) }; }, () => { delete B.laneDrive; });
    await look('parent_waits', () => B.U.waiters.set(B.lead.sessionId + '>' + sid, new Set([{}])), () => B.U.waiters.clear());
    await look('landing', () => B.lander.pendingClose.set(sid, {}), () => B.lander.pendingClose.clear());
    const meta = (m) => B.store.updateUnit(u.id, { meta: { ...B.store.getUnit(u.id).meta, ...m } });
    await look('land_wait', () => meta({ landWait: { why: 'review' } }), () => meta({ landWait: null })); // --review·원격 착지 대기
    await look('off', () => { B.cfg.doneCloseAfterMin = 0; }, () => { B.cfg.doneCloseAfterMin = 10; });
    assert.equal(B.killed.length, 0);
    assert.equal((await B.C.tick()).length, 1, '모두 끄면 닫는다');
  } finally { B.stop(); }
});

test('순수: 열린 일·줄 선 일은 표시가 있어도 둔다. 활동을 본 뒤에는 기다림을 다시 센다', async () => {
  const ok = { marked: true, sub: true, deliveredAt: 1, state: 'ready' };
  const o = { now: 100 * MIN, afterMs: 10 * MIN };
  assert.equal(doneClosePlan(ok, o).why, null);
  assert.equal(doneClosePlan({ ...ok, openUnit: true }, o).why, 'open_unit');
  assert.equal(doneClosePlan({ ...ok, queuedUnits: 1 }, o).why, 'queued_unit');
  assert.equal(doneClosePlan({ ...ok, state: 'error', limitStay: true }, o).why, 'limit_wait', '곧 풀리는 한도를 기다리는 ★ 세션'); assert.equal(doneClosePlan({ ...ok, state: 'error' }, o).why, null);
  assert.equal(doneClosePlan({ ...ok, state: 'compacting' }, o).why, 'state', '모르는 상태는 둔다');
  assert.equal(doneClosePlan({ ...ok, state: 'x', sleeping: true }, o).why, null, '잠든 워커도 닫는다');
  assert.deepEqual(doneClosePlan({ ...ok, idleSince: 95 * MIN }, o), { why: 'wait', dueAt: 105 * MIN });
  const { B, w } = await finished();
  try {
    B.wait(60); B.infoOf.w1 = { bg: true }; await B.C.tick(); delete B.infoOf.w1;
    assert.equal(B.why(w), 'wait', '뒤 일이 막 끝났다'); B.wait(10.1); assert.equal(B.why(w), null);
  } finally { B.stop(); }
});

test('사람이 done 뒤에 글을 쓴 워커는 다음 done ok까지 둔다(명령 바의 글, 터미널에 친 글, 다시 뜬 뒤에도)', async () => {
  const { B, w } = await finished();
  let R = null;
  try {
    B.wait(1); // 시도의 끝 시각은 진짜 시계라 주입한 시계를 그 뒤로 옮긴다
    const d = B.queue.enqueue(w.sessionId, '이건 왜?', { origin: { kind: 'human' } });
    B.store.updateDelivery(d.deliveryId, { status: 'confirmed', sentAt: B.clock.t, confirmedAt: B.clock.t });
    B.wait(120); assert.equal(B.why(w), 'human');
    const t = B.child('w2'); B.C.onHuman(t.sessionId); // 맡은 일이 없으면 아무것도 하지 않는다
    B.give(t); B.C.onHuman(t.sessionId); // 일하는 중의 말은 done 뒤의 것이 아니다
    B.wait(1); await B.done(t); B.confirm(); B.wait(20); assert.equal(B.why(t), null);
    B.C.onHuman(t.sessionId); assert.equal(B.why(t), 'human');
    const sessions = B.sessions; B.stop();
    R = await board({ dir: B.dir, db: B.db, clock: B.clock, sessions });
    assert.deepEqual([R.why(w), R.why(t)], ['human', 'human']);
  } finally { (R || B).stop(); }
});

test('백엔드가 기다리는 사이 다시 떠도 남은 시간만 더 기다린다', async () => {
  const { B, w } = await finished();
  B.wait(6); const sessions = B.sessions; B.stop();
  const R = await board({ dir: B.dir, db: B.db, clock: B.clock, sessions });
  try {
    assert.equal(R.why(w), 'wait'); assert.deepEqual(await R.C.tick(), []);
    R.wait(4.1); assert.deepEqual(await R.C.tick(), [w.sessionId]);
  } finally { R.stop(); }
});

test('이 기능 전에 끝난 일과 끔(0)인 동안 끝난 일은 건드리지 않는다', async () => {
  const B = await board();
  try {
    B.doneClose = null; // 옛 판: 표시를 남기지 않는다
    const olds = ['o1', 'o2', 'o3'].map((n) => B.child(n));
    for (const w of olds) { B.give(w); await B.done(w); }
    B.doneClose = B.C; B.cfg.doneCloseAfterMin = 0;
    const off = B.child('off'); B.give(off); await B.done(off); B.confirm();
    assert.ok(!B.sent.at(-1).text.includes('closes @off'), '끄면 닫는다고 말하지 않는다');
    B.cfg.doneCloseAfterMin = 10; B.wait(24 * 60);
    assert.deepEqual([...olds, off].map(B.why), Array(4).fill('no_mark'));
    assert.deepEqual(await B.C.tick(), []);
  } finally { B.stop(); }
});

test('되살린 워커는 새 일을 done ok로 닫기 전까지 다시 닫지 않는다. 닫기가 실패하면 표시를 되돌리고 나중에 다시 한다', async () => {
  const { B, w } = await finished();
  try {
    B.wait(11); B.killFails = true;
    assert.deepEqual(await B.C.tick(), []); assert.equal(B.why(w), null); assert.ok(!B.branch.byParentKill.has(w.sessionId));
    B.killFails = false; assert.deepEqual(await B.C.tick(), [], '곧바로 되풀이하지 않는다');
    B.wait(6); assert.equal((await B.C.tick()).length, 1);
    B.sessions.set(w.sessionId, w); B.wait(24 * 60); // atrium revive(같은 세션 ID)
    assert.equal(B.why(w), 'no_mark');
    B.give(w, '이어서'); await B.done(w); B.confirm(); B.wait(11);
    assert.equal((await B.C.tick()).length, 1);
  } finally { B.stop(); }
});

test('워크트리: 커밋 안 한 것·착지 안 한 커밋이 있으면 두고, 깨끗해지면 닫는다. 기록으로 복사된 파일은 세지 않는다', async () => {
  const { dir, wt } = repo();
  // 자다 깬 claude -w 하위: 지금 폴더는 주 체크아웃, 제 워크트리는 rt.home에만
  const { B, w, u } = await finished({ dir }, {});
  try {
    w.rt.cwd = dir; w.rt.home = { path: wt.split(path.sep).join('/'), branch: 'worktree-w1', commonDir: null };
    B.wait(11);
    fs.writeFileSync(path.join(wt, 'report.md'), '# r\n');
    assert.equal(await B.C.treeHold(w, u), 'uncommitted');
    assert.deepEqual(await B.C.tick(), []); assert.equal(B.killed.length, 0);
    assert.deepEqual(events(B, w, 'done_close_held').map((e) => e.why), ['uncommitted']);
    const recs = path.join(dir, '.atrium', 'records', 'w1-x'); fs.mkdirSync(recs, { recursive: true }); fs.copyFileSync(path.join(wt, 'report.md'), path.join(recs, 'report.md'));
    B.store.updateUnit(u.id, { records: { dir: recs, files: [{ name: 'report.md', bytes: 4 }], at: 1 } });
    assert.equal(await B.C.treeHold(w, u), null, 'done --record 사본이 있다');
    G(wt, 'add', '-A'); G(wt, 'commit', '-q', '-m', 'work');
    assert.equal(await B.C.treeHold(w, u), 'unlanded');
    B.wait(TREE_RECHECK_MS / MIN + 1); assert.deepEqual(await B.C.tick(), []); assert.equal(B.killed.length, 0);
    G(dir, 'merge', '-q', '--ff-only', 'worktree-w1');
    B.wait(TREE_RECHECK_MS / MIN + 1); assert.equal((await B.C.tick()).length, 1, '합쳐졌으면 닫는다');
  } finally { B.stop(); }
});

test('워크트리: 부모와 같은 트리는 제 것이 아니고, 재지 못하면 둔다', async () => {
  const { dir, wt } = repo();
  const { B, w, u } = await finished({ dir }, { cwd: wt, git: { isWorktree: true, cwd: wt, root: wt } });
  try {
    fs.writeFileSync(path.join(wt, 'x.txt'), 'x');
    assert.equal(await B.C.treeHold(w, u), 'uncommitted');
    B.lead.git = { isWorktree: true, cwd: wt, root: wt };
    assert.equal(await B.C.treeHold(w, u), null, '부모의 변경은 부모가 이어 간다');
    B.lead.git = { branch: 'dev', cwd: dir }; fs.rmSync(path.join(wt, 'x.txt'));
    assert.equal(await B.C.treeHold(w, u), null);
    B.lander.targetOf = async () => 'no-such-branch';
    assert.equal(await B.C.treeHold(w, u), 'tree_unknown');
  } finally { B.stop(); }
});

test('git을 보는 사이 새 글이 오면 닫지 않는다(닫기 바로 앞에 다시 본다)', async () => {
  const { B, w } = await finished();
  try {
    B.wait(11);
    B.C.treeHold = async () => { B.give(w, '급한 일'); return null; };
    assert.deepEqual(await B.C.tick(), []); assert.equal(B.killed.length, 0);
  } finally { B.stop(); }
});

test('done 글: 닫을 워커면 한 줄(닫는 때, 두는 법, 되살리는 법), --keep·실패·착지 대기면 없다', async () => {
  const { dir, wt } = repo();
  const B = await board({ dir });
  try {
    B.lead.lang = 'en'; const last = () => B.sent.filter((d) => d.sessionId === B.lead.sessionId).at(-1).text;
    const line = /The board closes @w1 in 10 min .*atrium prompt.*atrium revive w1/;
    const w = B.child('w1'); B.give(w); await B.done(w); assert.match(last(), line);
    B.give(w); await B.done(w, 'failed'); assert.doesNotMatch(last(), /The board closes/);
    const k = B.child('k1', { worker: { keep: true } }); B.give(k); await B.done(k); assert.doesNotMatch(last(), /The board closes/);
    fs.writeFileSync(path.join(wt, 'b.txt'), 'b'); G(wt, 'add', '-A'); G(wt, 'commit', '-q', '-m', 'b');
    const r = B.child('r1', { cwd: wt, git: { isWorktree: true, cwd: wt, root: wt } });
    const u = B.give(r); B.store.updateUnit(u.id, { meta: { landReview: true } });
    await B.done(r); assert.doesNotMatch(last(), /The board closes/);
    B.confirm(); B.wait(60); assert.equal(B.why(r), 'no_mark');
    B.lead.lang = 'ko'; B.give(w); await B.done(w); assert.match(last(), /판이 10분 뒤 @w1를 닫는다.*atrium prompt.*atrium revive w1/);
  } finally { B.stop(); }
});

test('판이 닫은 워커의 빈 워크트리를 나중에 치워도 부모에게 알리지 않는다', async () => {
  for (const quiet of [true, false]) {
    const { dir, wt } = repo();
    const { B, w, u } = await finished({ dir });
    try {
      if (quiet) B.C.patch(B.store.getUnit(u.id), { closedAt: B.clock.t });
      B.sessions.delete(w.sessionId);
      B.store.closedSessions = () => [{ sessionId: w.sessionId, name: 'w1', cwd: wt, runtime: {}, closedAt: 5 }];
      B.lander.clean = async () => ({ ok: true });
      let t = 1; const before = B.sent.length;
      const O = attachWtOrphans(B, { now: () => t, graceMs: 10 });
      const ws = await git.workspaceOf(dir);
      const list = [{ key: wt.split(path.sep).join('/').toLowerCase(), path: wt, branch: 'worktree-w1', head: 'h' }];
      O.scan(ws, list, () => 0); t = 100; O.scan(ws, list, () => 0);
      for (let i = 0; i < 100 && !B.store.st("SELECT 1 FROM events WHERE kind = 'worktree_orphan_removed'").get(); i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(B.sent.length - before, quiet ? 0 : 1, quiet ? '판이 닫은 워커' : '다른 까닭으로 닫힌 워커는 지금처럼');
    } finally { B.stop(); }
  }
});

test('설정 doneCloseAfterMin: 기본 10분, 0이면 끔. 닫힌 워커에게 보내면 되살리기를 다음 할 일로 말한다', () => {
  assert.deepEqual((({ type, default: d, min, max }) => ({ type, d, min, max }))(SCHEMA.doneCloseAfterMin), { type: 'number', d: 10, min: 0, max: 1440 });
  for (const l of ['en', 'ko']) assert.match(CLI[l].avClosed({ name: 'w1' }), /atrium revive w1/);
  assert.ok(VERBS.find((v) => v.name === 'revive'));
});
