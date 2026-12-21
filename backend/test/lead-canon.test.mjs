// lead-canon 시험(일 ud67246): 지휘 세션을 위임 전부터 판정하고 스스로 알게 하며, 정본 놓침을 위임 순간·사람 턴에 알리고 확인(ack) 길을 둔다.
// 배경: echo-head(사람이 연 맨 위 세션)가 계획 스킬과 대화로 스펙·설계·계획·워커 둘 투입까지 했는데 .atrium/ 정본이 하나도 없었다.
//   P346 문서 시작 알림은 첫 위임 뒤 다음 판 전달에 실렸고, 터미널에 직접 친 글에는 아무것도 실리지 않아 워커 done 전까지 보이지 않았다.
//   사람은 비대해진 head에게 정본 정리를 시킨 뒤 /clear로 새로 시작하기도 한다: 그 뒤에도 그 세션이 head임을 알아야 한다.
// 진짜 Store·임시 git 저장소·진짜 DocWatch, 가짜 일 관계(에이전트·터미널 없음). hook 앞문은 진짜 worker thread.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import * as git from '../src/git.mjs';
import { ensureAtriumDir } from '../src/doc-check.mjs';
import { TEXTS } from '../src/texts/docs.mjs';
import { DocWatch, inWorktree } from '../src/doc-watch.mjs';
import { shouldNotify, overThreshold, TURN_MIN, TURN_STEP } from '../src/doc-drift.mjs';
import { cardData, renderCard, CARD_MAX } from '../src/session-card.mjs';
import { HookFront } from '../src/hook-front.mjs';
import { humanPrompt } from '../src/decisions.mjs';

const tmp = (p = 'mtask-leadcanon-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const T0 = Date.parse('2026-01-01T00:00:00Z');
const H = 3600 * 1000;
const G = (dir, at, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } }).trim();
const commit = (dir, at, msg) => { G(dir, at, 'add', '-A'); G(dir, at, 'commit', '-q', '-m', msg); };
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_OK = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const BRIEF_OK = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
// docs: 정본이 있는 저장소(아니면 코드만 있는 git 저장소)
function repo({ docs = true } = {}) {
  const root = tmp();
  G(root, T0, 'init', '-q', '-b', 'dev');
  put(root, 'backend/a.mjs', 'export const a = 1;\n');
  if (docs) { put(root, '.atrium/BRIEF.md', BRIEF_OK); put(root, '.atrium/PLAN.md', PLAN_OK); put(root, '.atrium/ARCH.md', '# 구조\n'); ensureAtriumDir(root); }
  commit(root, T0, 'init');
  return root;
}

// 판: 세션은 add로. parents = 일 상위, units = 맡긴 일이 있는 세션, tries = 받은 열린 일이 있는 세션
async function board(root) {
  const store = new Store(path.join(tmp('mtask-leadcanondb-'), 'board.db'));
  const ws = await git.workspaceOf(root);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sessions = new Map();
  const parents = {}; const kids = {};
  const ctx = new Map(); // setHookContext로 앞문에 쥐어 준 글
  let now = T0 + 2 * H;
  const b = { store, sessions, log: () => {}, features: { settings: { get: () => ({ language: 'ko' }) } }, setHookContext: (sid, text) => { if (text) ctx.set(sid, text); else ctx.delete(sid); } };
  const branch = { relIndex: () => ({ workParentOf: (sid) => parents[sid] || null }), workChildren: (sid) => kids[sid] || [] };
  const w = new DocWatch(b, branch, { checker: async () => ({ problems: [] }), now: () => now });
  const add = (name, o = {}) => { const s = { sessionId: 's-' + name, name, workspaceKey: ws.key, kind: 'claude', origin: 'board', lang: 'ko', cwd: root, rt: { turn: { startedAt: 1 } }, ...o }; sessions.set(s.sessionId, s); return s; };
  const card = (question, { at = now, s }) => { const d = store.addDecision({ sessionId: s.sessionId, name: s.name, question, createdAt: at - 1000, kind: 'decide' }); store.endDecision(d.id, { state: 'answered', answer: '진행', via: 'pc', at }); return d; };
  const turnEnd = async (s) => { w.onSession(s, { state: 'working' }); await w.onSession(s, { state: 'ready' }); };
  const deliver = (s, origin = 'agent') => { const d = { sessionId: s.sessionId, deliveryId: 'd' + Math.random(), text: '글', origin }; w.beforeDeliver(d); return d.text === '글' ? null : d.text.slice('글\n\n'.length); };
  return { store, w, ws, b, add, card, ctx, parents, kids, turnEnd, deliver, setNow: (t) => { now = t; }, now: () => now, close: () => store.close() };
}

// ---------- A1. 지휘 판정(위임 전) ----------
test('lead-canon A1: 위임 전에도 사람이 연 맨 위 세션은 지휘 세션이고, 하위·동료·워크트리·받은 일·셸은 아니다(맡겼으면 워크트리여도), leads가 이긴다', async () => {
  const root = repo();
  const wt = path.join(tmp('mtask-leadcanonwt-'), 'q1');
  G(root, T0, 'worktree', 'add', '-q', '-b', 'worktree-q1', wt, 'dev');
  const B = await board(root);
  try {
    const head = B.add('head');
    assert.equal(B.w.isLead(head, root), true, '맡긴 적 없는 맨 위 세션');
    const worker = B.add('worker', { parentSessionId: head.sessionId }); B.parents[worker.sessionId] = head.sessionId;
    assert.equal(B.w.isLead(worker, root), false, '일 하위');
    const peer = B.add('peer', { parentSessionId: head.sessionId });
    assert.equal(B.w.isLead(peer, root), false, '다른 세션이 띄운 동료');
    const quick = B.add('quick', { worktree: 'q1' });
    assert.equal(B.w.isLead(quick, root), false, '사람이 판에서 띄운 claude -w 워크트리 세션');
    const quick2 = B.add('quick2', { cwd: wt });
    assert.equal(inWorktree(quick2, root), true, '지금 폴더가 같은 저장소의 워크트리');
    assert.equal(B.w.isLead(quick2, root), false, '다른 하네스의 워크트리 세션(--cwd)');
    B.kids[quick2.sessionId] = [{}];
    assert.equal(B.w.isLead(quick2, root), true, '워크트리 세션이라도 일을 맡겼으면 지휘 세션(지금 규칙 그대로)');
    const shell = B.add('sh', { kind: 'shell' });
    assert.equal(B.w.isLead(shell, root), false, '셸');
    const landing = B.add('landing');
    B.store.insertUnit({ id: 'u1', from: head.sessionId, to: landing.sessionId, origin: 'merge_request', spec: '착지', status: 'open', createdAt: T0 });
    B.store.insertTry({ id: 't1', unitId: 'u1', sessionId: landing.sessionId, startedAt: T0 });
    assert.ok(B.store.openTryOf(landing.sessionId));
    assert.equal(B.w.isLead(landing, root), false, '받은 열린 일이 있는 세션(판이 맡긴 착지 등)');
    put(root, '.atrium/docs.json', JSON.stringify({ leads: ['peer'] }));
    assert.equal(B.w.isLead(head, root), false, 'leads가 있으면 그 이름만');
    assert.equal(B.w.isLead(peer, root), true);
  } finally { B.close(); }
});

// ---------- A2. 스스로 알게 ----------
test('lead-canon A2: 지휘 세션의 첫 사람 턴에 한 번 "너는 지휘 세션이다"(hook 앞문에 쥐어 둠·사람 글 끝), 다른 지휘 세션 이름, 워커는 없음', async () => {
  const root = repo();
  const B = await board(root);
  try {
    const head = B.add('head');
    const worker = B.add('worker', { parentSessionId: head.sessionId }); B.parents[worker.sessionId] = head.sessionId;
    const wsName = B.store.getWorkspace(B.ws.key).name || path.basename(root);
    const intro = TEXTS.ko['lead.intro']({ ws: wsName, others: [], docs: true });
    assert.equal(intro, `[Atrium] 너는 이 워크스페이스(${wsName})의 지휘 세션이다(일 상위 없음, 사람과 직접 일한다). 사람과 정한 것은 어디서 정했든(계획 스킬·보드·대화) 그 턴에 .atrium/ 정본(BRIEF·PLAN·topics)에 적는다. 결정을 파일로 남기는 도구를 쓰면 그 파일을 .atrium/docs.json decisionSources에 적는다.`);
    // 처음 본 세션(판의 상태 방송)에서 앞문에 쥐어 둔다
    B.w.onSession(head, { state: 'ready' }); B.w.onSession(worker, { state: 'ready' });
    assert.equal(B.ctx.get(head.sessionId), intro);
    assert.equal(B.ctx.has(worker.sessionId), false, '워커에게는 없다');
    // 앞문이 사람 턴(UserPromptSubmit)에 실었다 → 다시 싣지 않는다
    B.w.ctxGiven(head.sessionId);
    assert.equal(B.ctx.has(head.sessionId), false);
    assert.ok(B.store.getMeta('leadTold:' + head.sessionId));
    assert.equal(B.w.introLine(head), null, '한 번만');
    assert.equal(B.deliver(head, 'human'), null, '판 입력창 글에도 다시 싣지 않는다');
    // 판 입력창·휴대폰 글(origin human)이 먼저면 그 끝에. 에이전트 글에는 싣지 않는다
    const h2 = B.add('h2');
    assert.equal(B.deliver(h2, 'agent'), null, '에이전트 글에는 지휘 한 줄이 없다');
    const line = B.deliver(h2, 'human');
    assert.equal(line, TEXTS.ko['lead.intro']({ ws: wsName, others: ['head'], docs: true }), '다른 지휘 세션 이름을 붙인다');
    assert.ok(line.includes('(다른 지휘 세션 @head도 있다: 정본을 고칠 때 겹치지 않게)'));
    assert.equal(B.ctx.has(h2.sessionId), false, '판 전달이 가져가면 앞문의 몫도 거둔다');
    assert.ok(!TEXTS.ko['lead.intro']({ ws: 'x', others: [], docs: true }).includes('다른 지휘 세션'), '혼자면 붙이지 않는다');
    assert.ok(TEXTS.en['lead.intro']({ ws: 'x', others: ['a'], docs: false }).includes('(another lead session @a is here too: do not overlap when editing the canon)'));
    assert.ok(!/[가-힣]/.test(TEXTS.en['lead.intro']({ ws: 'x', others: ['a'], docs: false })));
  } finally { B.close(); }
  // 정본이 없는 저장소: 지휘 한 줄 끝에 docs init
  const B2 = await board(repo({ docs: false }));
  try { const h = B2.add('h'); assert.ok(B2.w.introLine(h).endsWith(' 정본이 아직 없다: atrium docs init.')); } finally { B2.close(); }
});

// ---------- A+. /clear 뒤 신원 카드 ----------
test('lead-canon A+: 맡긴 적·하위가 없는 맨 위 세션의 /clear 카드에 지휘 줄과 정본 읽기 줄(다른 지휘 세션 이름), 워커는 없음, 1200자 안', async () => {
  const root = repo();
  const B = await board(root);
  try {
    const head = B.add('head');
    const worker = B.add('worker', { parentSessionId: head.sessionId }); B.parents[worker.sessionId] = head.sessionId;
    const fake = (s, parent) => ({
      me: () => ({ me: { name: s.name, kind: 'claude', workspace: 'ws' }, parent: parent ? { name: parent.name, state: 'working' } : null, peers: [], children: [], roles: [] }),
      units: { item: () => ({ item: null, queued: 0 }), items: () => ({ items: [] }) },
      decisions: { activeOpen: () => [] },
      docs: B.w,
    });
    const lead = renderCard(cardData(fake(head, null), head), 'ko', 'clear');
    assert.ok(lead.includes('상위: 없음(사람이 직접 부린다). 너는 이 워크스페이스의 지휘 세션이다(.atrium/ 문서를 고친다).'), lead);
    assert.ok(lead.includes('이제 정본이 기억이다: 먼저 .atrium/BRIEF.md·PLAN.md를 읽는다. 사람과 정한 것은 그 턴에 정본에 적고, 결정을 파일로 남기는 도구를 쓰면 그 파일을 .atrium/docs.json decisionSources에 적는다.'), lead);
    assert.ok(lead.length <= CARD_MAX);
    const sub = renderCard(cardData(fake(worker, head), worker), 'ko', 'clear');
    assert.ok(!sub.includes('지휘 세션') && !sub.includes('정본이 기억'), sub);
    const h2 = B.add('h2');
    const two = renderCard(cardData(fake(head, null), head), 'en', 'compact');
    assert.ok(two.includes('The canon is your memory now: read .atrium/BRIEF.md and PLAN.md first.') && two.includes('Another lead session is here too (@h2)'), two);
    assert.ok(!/[가-힣]/.test(two));
    void h2;
  } finally { B.close(); }
});

// ---------- B1. 위임 순간 ----------
test('lead-canon B1: 위임 명령 결과에 정본 한 줄(문서 없음 → 문서 시작 줄을 당겨 오고 다음 전달에는 없음, 밀림 문턱 위 → 밀림 줄), 한 턴에 한 번, 워커는 없음', async () => {
  const B = await board(repo({ docs: false }));
  try {
    const head = B.add('head');
    B.w.maybeStart(head, B.w.rootOf(head)); // 첫 위임(work-units create → onDelegate)
    assert.equal(await B.w.delegateLine(head), TEXTS.ko['delegate.start']);
    assert.equal(B.w.attachFront(head.sessionId, 'd1'), null, '다음 전달 앞에는 두지 않는다(중복 없음)');
    assert.equal(await B.w.delegateLine(head), null, '같은 턴에 다시 맡겨도 한 번');
  } finally { B.close(); }
  const root = repo();
  const B2 = await board(root);
  try {
    const head = B2.add('head');
    const worker = B2.add('worker', { parentSessionId: head.sessionId }); B2.parents[worker.sessionId] = head.sessionId;
    B2.card('하나', { s: head }); B2.card('둘', { s: head });
    assert.equal(await B2.w.delegateLine(head), null, '문턱 아래');
    B2.card('셋', { s: head });
    assert.equal(await B2.w.delegateLine(worker), null, '워커가 맡길 때는 없다');
    const line = await B2.w.delegateLine(head);
    const sha = G(root, T0, 'rev-parse', '--short=7', 'HEAD');
    assert.equal(line, `[Atrium] 정본: 마지막 BRIEF 커밋 ${sha}(2시간 전) 뒤 사람 턴 0·결정 3개: "하나" · "둘" · "셋"가 쌓였다. 맡기기 전·후에 사람과 정한 것을 BRIEF에 적는다. 적을 것이 없으면 atrium docs ack --note "<까닭>".`);
    assert.equal(await B2.w.delegateLine(head), null, '같은 턴에는 한 번');
    head.rt.turn = { startedAt: 2 };
    assert.ok((await B2.w.delegateLine(head)).startsWith('[Atrium] 정본: '), '다음 턴에 다시 맡기면 다시(문턱 위인 동안)');
    await B2.turnEnd(head);
    assert.equal(B2.deliver(head), null, '위임 줄이 알림 기록을 옮겨 턴 끝 알림이 되풀이하지 않는다');
  } finally { B2.close(); }
});

// ---------- B2. 사람 턴 ----------
test('lead-canon B2: 사람 턴(human_turn)만 센다(다른 워크스페이스·기준점 앞·셸 제외), 15턴이면 결정 없이도 알리고 15턴 더면 다시, 판 알림 머리 글은 사람 글이 아니다', async () => {
  assert.deepEqual([TURN_MIN, TURN_STEP], [15, 15]);
  assert.equal(overThreshold({ n: 0, turns: 14 }, T0), false);
  assert.equal(overThreshold({ n: 0, turns: 15 }, T0), true);
  assert.equal(shouldNotify({ sha: 'b', anchor: 'b', n: 0, turns: 29 }, { brief: 'b', anchor: 'b', n: 0, turns: 15 }, T0), false);
  assert.equal(shouldNotify({ sha: 'b', anchor: 'b', n: 0, turns: 30 }, { brief: 'b', anchor: 'b', n: 0, turns: 15 }, T0), true);
  // 판 알림 머리로 시작하는 글(판 전달·알림)은 사람이 친 글로 보지 않는다(backend processHook: 전달과 맞지 않고 humanPrompt일 때만 onHuman)
  assert.equal(humanPrompt('[Atrium] 하위 보고'), false);
  assert.equal(humanPrompt('이거 해 줘'), true);
  const root = repo();
  const B = await board(root);
  try {
    const head = B.add('head');
    const other = B.add('other', { workspaceKey: 'elsewhere' });
    const sh = B.add('sh', { kind: 'shell' });
    B.setNow(T0 - H); B.w.onHuman(head.sessionId, 'terminal'); // BRIEF 커밋 앞
    B.setNow(T0 + H);
    for (let i = 0; i < 14; i++) B.w.onHuman(head.sessionId, i % 2 ? 'bar' : 'terminal');
    B.w.onHuman(other.sessionId, 'terminal'); B.w.onHuman(sh.sessionId, 'terminal');
    B.setNow(T0 + 2 * H);
    assert.equal((await B.w.driftOf(B.ws.key, root)).turns, 14);
    await B.turnEnd(head);
    assert.equal(B.deliver(head), null, '14턴은 문턱 아래');
    B.w.onHuman(head.sessionId, 'terminal');
    await B.turnEnd(head);
    const line = B.deliver(head);
    assert.ok(line.startsWith('[Atrium] BRIEF 밀림: 마지막 BRIEF 커밋 ') && line.includes(' 뒤 결정 0개(답한 결정 카드 0, 결정 원천 커밋 0)·사람 턴 15. BRIEF 정한 것 행을'), line);
    assert.ok(line.endsWith('BRIEF감이 없으면 atrium docs ack --note "<까닭>"(자세히: atrium docs)'));
    // 다음 사람 턴에도 실린다(앞문): 밀림 줄은 판 전달이 먼저 가져갔으니 지금은 지휘 한 줄만 남는다
    B.w.ctxGiven(head.sessionId);
    for (let i = 0; i < 14; i++) B.w.onHuman(head.sessionId, 'terminal');
    await B.turnEnd(head);
    assert.equal(B.ctx.get(head.sessionId) || null, null, '15턴 더 쌓이기 전에는 다시 알리지 않는다');
    B.w.onHuman(head.sessionId, 'terminal');
    await B.turnEnd(head);
    assert.ok((B.ctx.get(head.sessionId) || '').includes('·사람 턴 30'), '턴 끝에 둔 밀림 줄을 다음 사람 턴(hook 앞문)에 싣는다');
    assert.ok(B.deliver(head).includes('·사람 턴 30'), '판 전달이 먼저 오면 거기에');
    assert.equal(B.ctx.has(head.sessionId), false, '한 쪽에만 실린다');
  } finally { B.close(); }
});

// ---------- B3. 확인 ----------
test('lead-canon B3: atrium docs ack는 지휘 세션만, 기준점을 지금으로 옮겨 결정·사람 턴을 다시 센다(까닭 기록), BRIEF 커밋이 더 늦으면 그것이 기준점', async () => {
  const root = repo();
  const B = await board(root);
  try {
    const head = B.add('head');
    const worker = B.add('worker', { parentSessionId: head.sessionId }); B.parents[worker.sessionId] = head.sessionId;
    B.card('브랜치 정리할까', { s: head }); B.card('dev 빌드 낼까', { s: head }); B.card('p398 시험 여유', { s: head });
    for (let i = 0; i < 3; i++) B.w.onHuman(head.sessionId, 'terminal');
    await assert.rejects(B.w.verb(worker, { action: 'ack' }), (e) => e.code === 'not_lead' && e.message === TEXTS.ko['w.ackLeadOnly']);
    const r = await B.w.verb(head, { action: 'ack', note: '운영 확인 카드뿐' });
    assert.equal(r.acked, true);
    assert.deepEqual(r.lines, ['확인했다: 밀림을 지금부터 다시 센다(그새 결정 3개·사람 턴 3, 까닭: 운영 확인 카드뿐). BRIEF를 커밋해도 다시 센다.']);
    assert.equal(B.store.getMeta('docsAck:' + B.ws.key).note, '운영 확인 카드뿐');
    let d = await B.w.driftOf(B.ws.key, root);
    assert.deepEqual([d.n, d.turns, d.acked], [0, 0, true]);
    B.setNow(T0 + 3 * H);
    B.card('진짜 결정', { s: head }); B.w.onHuman(head.sessionId, 'bar');
    d = await B.w.driftOf(B.ws.key, root);
    assert.deepEqual([d.n, d.turns], [1, 1]);
    B.setNow(T0 + 10 * H);
    await B.turnEnd(head);
    assert.match(B.deliver(head), /^\[Atrium\] BRIEF 밀림: 마지막 확인\(8시간 전\) 뒤 결정 1개.*·사람 턴 1: "진짜 결정"/, '확인 뒤 1개라도 6시간이면');
    // BRIEF를 커밋하면(확인보다 늦게) 그 커밋이 기준점
    put(root, '.atrium/BRIEF.md', BRIEF_OK + '| 결정 | 까닭 |\n'); commit(root, T0 + 9 * H, 'BRIEF');
    d = await B.w.driftOf(B.ws.key, root);
    assert.deepEqual([d.acked, d.n], [false, 0]);
  } finally { B.close(); }
});

// ---------- 앞문 ----------
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const post = (port, body, headers) => new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port, path: '/hooks/claude', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), ...headers } }, (res) => { let s = ''; res.on('data', (x) => { s += x; }); res.on('end', () => resolve({ status: res.statusCode, body: s })); }); r.on('error', (e) => resolve({ error: e.code })); r.end(body); });
test('lead-canon 앞문: 쥐어 둔 글은 그 세션(토큰이 맞을 때)의 UserPromptSubmit에 additionalContext로 한 번, 주 스레드에 ctx 표시', async () => {
  const port = await freePort();
  const got = [];
  const f = new HookFront({ port, deadlineMs: 300, onHook: (m) => got.push(m) });
  await f.start();
  try {
    const ups = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'c1', prompt: '이거 해 줘' });
    f.setContext('sidA', 'Bearer tokA', '[Atrium] 지휘 한 줄');
    await new Promise((r) => setTimeout(r, 50));
    const wrong = await post(port, ups, { authorization: 'Bearer nope', 'x-mt-session': 'sidA' });
    assert.equal(wrong.body, '', '토큰이 틀리면 싣지 않는다');
    const stop = await post(port, JSON.stringify({ hook_event_name: 'Stop', session_id: 'c1' }), { authorization: 'Bearer tokA', 'x-mt-session': 'sidA' });
    assert.equal(stop.body, '', 'UserPromptSubmit만');
    const a = await post(port, ups, { authorization: 'Bearer tokA', 'x-mt-session': 'sidA' });
    assert.deepEqual(JSON.parse(a.body), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: '[Atrium] 지휘 한 줄' } });
    const again = await post(port, ups, { authorization: 'Bearer tokA', 'x-mt-session': 'sidA' });
    assert.equal(again.body, '', '한 번만');
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(got.map((m) => !!m.ctx), [false, false, true, false], '실은 hook에 ctx 표시(주 스레드가 몫을 거둔다)');
    f.setContext('sidB', 'Bearer tokB', '글'); f.setContext('sidB', null, null);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await post(port, ups, { authorization: 'Bearer tokB', 'x-mt-session': 'sidB' })).body, '', '거둔 글은 싣지 않는다');
  } finally { await f.close(); }
});
