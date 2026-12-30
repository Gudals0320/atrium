// hook 없는 AGY 터미널 직접 입력(결정 카드 자동 닫기·지휘 세션 문서 감시 알림) 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import * as git from '../src/git.mjs';
import { ensureAtriumDir } from '../src/doc-check.mjs';
import { DocWatch } from '../src/doc-watch.mjs';
import { Decisions, AUTO_FRESH_MS } from '../src/decisions.mjs';
import { agyLatestUserMsg } from '../src/convo-read.mjs';

const tmp = (p = 'mtask-agy-ux-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

// AGY protobuf 인코더(테스트용 최소 구현: varint + length-delimited)
function pbVarint(n) {
  const out = []; let v = BigInt(n);
  do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v);
  return Buffer.from(out);
}
function pbFieldVarint(no, val) { return Buffer.concat([pbVarint((no << 3) | 0), pbVarint(val)]); }
function pbFieldBytes(no, buf) { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8'); return Buffer.concat([pbVarint((no << 3) | 2), pbVarint(b.length), b]); }
function agyUserPayload(text, atMs = Date.now()) {
  const sec = Math.floor(atMs / 1000);
  const ts = pbFieldVarint(1, sec);
  const head = pbFieldBytes(1, ts);
  const body = pbFieldBytes(2, text);
  return Buffer.concat([pbFieldVarint(1, 14), pbFieldBytes(5, head), pbFieldBytes(19, body)]);
}
function makeAgyDb() {
  const file = path.join(tmp('mtask-agydb-'), 'conv.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER, step_payload BLOB)');
  const addUser = (idx, text, atMs = Date.now()) => {
    db.prepare('INSERT INTO steps (idx, step_type, status, step_payload) VALUES (?, 14, 3, ?)').run(idx, agyUserPayload(text, atMs));
  };
  return { file, db, addUser, close: () => db.close() };
}

function makeDecisionBoard(agyFile) {
  const store = new Store(path.join(tmp('mtask-agydb-store-'), 'board.db'));
  let now = Date.parse('2026-12-30T10:00:00Z');
  const sessions = new Map();
  const judgeCalls = [];
  let judgeReply = () => ({ raw: JSON.stringify([{ verdict: 'unsure', why: 'test' }]) });
  const b = {
    store, sessions, log: () => {},
    hooked: (s) => (s.kind || 'claude') === 'claude',
    agyFileOf: () => agyFile,
    summary: () => ({ state: 'ready' }),
    broadcast: () => {},
    todoTidy: {
      on: () => true,
      judge: async (req) => { judgeCalls.push(req); return judgeReply(req); },
    },
    queue: { enqueue: () => ({ deliveryId: 'd1' }), items: new Map(), pending: () => 0 },
  };
  const s = { sessionId: 's-agy', name: 'agy-head', kind: 'agy', cwd: process.cwd(), rt: { term: { status: 'idle', at: now }, lastAnswer: '어느 쪽으로 진행할까요?', lastAnswerAt: now - 20000 } };
  sessions.set(s.sessionId, s);
  const dec = new Decisions(b, null, { now: () => now, agyReadDelays: [15, 25, 40] });
  const addCard = (question, options = ['1안 진행', '2안 보류']) => {
    const d = store.addDecision({ sessionId: s.sessionId, name: s.name, question, options, createdAt: now - AUTO_FRESH_MS - 5000, kind: 'decide' });
    return d;
  };
  return { store, b, s, dec, addCard, judgeCalls, setJudge: (fn) => { judgeReply = fn; }, tick: (ms) => { now += ms; }, close: () => { dec.close && dec.close(); store.close(); } };
}

test('agyLatestUserMsg: afterIdx 이후 새 사용자 메시지만 읽고 판 알림([Atrium])은 건너뛴다', () => {
  const agy = makeAgyDb();
  try {
    agy.addUser(1, '옛 지시');
    agy.addUser(2, '2안 보류');
    agy.addUser(3, '[Atrium] 워커 보고입니다');
    assert.deepEqual(agyLatestUserMsg(agy.file, { afterIdx: 1 })?.text, '2안 보류');
    assert.equal(agyLatestUserMsg(agy.file, { afterIdx: 2 }), null, '판 알림은 사람 글로 읽지 않는다');
  } finally { agy.close(); }
});

test('Decisions.onHuman(AGY terminal): Enter 직후 SQLite에 쓰인 사용자 글로 규칙 자동 닫기 + 봇 판정 + 슬래시 명령 제외 + 중복 방지', async () => {
  const agy = makeAgyDb();
  const B = makeDecisionBoard(agy.file);
  try {
    agy.addUser(1, '이전 턴의 1안 진행'); // Enter 이전 글: 다시 판정하면 안 된다
    const c1 = B.addCard('방향을 골라 주세요', ['1안 진행', '2안 보류']);
    // Enter 시점에는 아직 새 step이 안 쓰임 → 20ms 뒤 AGY가 SQLite에 새 step 2를 기록
    setTimeout(() => agy.addUser(2, '2안 보류'), 20);
    B.dec.onHuman(B.s.sessionId, 'terminal');
    const look1 = (B.dec.looks.get(B.s.sessionId) || [])[0];
    assert.ok(look1, 'look 항목 생성');
    await look1.done;
    const after1 = B.store.getDecision(c1.id);
    assert.equal(after1.state, 'answered', 'AGY SQLite에서 읽은 보기 글로 규칙 자동 닫기');
    assert.equal(after1.via, 'terminal');
    assert.equal(B.judgeCalls.length, 0, '규칙으로 닫혀 봇을 부르지 않는다');

    // 두 번째 카드: 규칙으로 안 닫히는 자연어 답 → 봇 Stage 2에 실제 text가 전달돼 닫힌다
    const c2 = B.addCard('배포 시점을 정해 주세요', ['오늘 밤', '내일 아침']);
    B.setJudge((req) => {
      assert.ok(req.prompt.includes('내일 오전에 올리자'), '봇 프롬프트에 AGY SQLite 사용자 글이 들어간다');
      return { raw: JSON.stringify({ cards: [{ n: 1, verdict: 'answered', quote: '내일 오전에 올리자', why: 'direct' }] }) };
    });
    agy.addUser(3, '내일 오전에 올리자');
    B.dec.onHuman(B.s.sessionId, 'terminal');
    // step 3은 Enter 직전에 이미 있었으면 afterIdx=3이라 건너뜀! → 중복 방지 검증
    const lookSkip = B.dec.looks.get(B.s.sessionId).at(-1);
    await lookSkip.done;
    assert.equal(B.store.getDecision(c2.id).state, 'open', 'Enter 이전 step은 재판정하지 않는다');
    assert.equal(B.judgeCalls.length, 0);

    // 새 step 4가 Enter 뒤에 쓰이면 정상 판정
    setTimeout(() => agy.addUser(4, '내일 오전에 올리자'), 15);
    B.dec.onHuman(B.s.sessionId, 'terminal');
    const look2 = B.dec.looks.get(B.s.sessionId).at(-1);
    await look2.done;
    assert.equal(B.store.getDecision(c2.id).state, 'answered', '봇 판정으로 닫힘');
    assert.equal(B.judgeCalls.length, 1);

    // 세 번째 카드: 터미널에서 /clear 슬래시 명령 입력 → 카드를 닫지 않는다
    const c3 = B.addCard('계속할까요?', ['계속', '중단']);
    setTimeout(() => agy.addUser(5, '/clear'), 15);
    B.dec.onHuman(B.s.sessionId, 'terminal');
    const look3 = B.dec.looks.get(B.s.sessionId).at(-1);
    await look3.done;
    assert.equal(B.store.getDecision(c3.id).state, 'open', '슬래시 명령은 카드를 닫지 않는다');
    assert.equal(look3.ids.size, 0, '슬래시 명령은 턴 끝 lookAgain에서도 제외');

    // /clear 뒤 새 AGY 대화 DB로 전환되어 step idx가 1부터 다시 시작해도 옛 상한(5)에 막히지 않고 판정된다
    const agy2 = makeAgyDb();
    try {
      B.b.agyFileOf = () => agy2.file;
      setTimeout(() => agy2.addUser(1, '2안 보류'), 15);
      const c4 = B.addCard('새 대화 선택', ['1안 진행', '2안 보류']);
      B.dec.onHuman(B.s.sessionId, 'terminal');
      const look4 = B.dec.looks.get(B.s.sessionId).at(-1);
      await look4.done;
      assert.equal(B.store.getDecision(c4.id).state, 'answered', '새 대화 DB에서 idx 1이 정상 판정된다');
    } finally { agy2.close(); }
    B.dec.onClosed(B.s);
    assert.equal(B.dec.agyJudgedIdx.has(B.s.sessionId), false, '세션 종료 시 agyJudgedIdx 정리');
  } finally { B.close(); agy.close(); }
});

// ---------- DocWatch: hook 없는 AGY 지휘 세션 알림 보강 ----------
const T0 = Date.parse('2026-01-01T00:00:00Z');
const H = 3600 * 1000;
const G = (dir, at, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } }).trim();
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

function docRepo({ docs = true } = {}) {
  const root = tmp('mtask-agydoc-');
  G(root, T0, 'init', '-q', '-b', 'dev');
  put(root, 'backend/a.mjs', 'export const a = 1;\n');
  if (docs) {
    put(root, '.atrium/BRIEF.md', '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| a | b |\n');
    put(root, '.atrium/PLAN.md', '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n');
    put(root, '.atrium/ARCH.md', '# 구조\n');
    ensureAtriumDir(root);
  }
  G(root, T0, 'add', '-A');
  G(root, T0, 'commit', '-q', '-m', 'init');
  return root;
}

test('DocWatch: hook 없는 AGY 지휘 세션은 첫 위임·me·에이전트 전달에서 introLine·문서 경고·BRIEF 밀림이 누락되지 않고 Claude hook 동작은 유지된다', async () => {
  const root = docRepo({ docs: true });
  const store = new Store(path.join(tmp('mtask-agydocdb-'), 'board.db'));
  const ws = await git.workspaceOf(root);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sessions = new Map();
  let now = T0 + 2 * H;
  let problems = [{ code: 'orphan_topic', file: '.atrium/topics/x.md', msg: '고아 주제' }];
  const b = {
    store, sessions, log: () => {},
    hooked: (s) => (s.kind || 'claude') === 'claude',
    features: { settings: { get: () => ({ language: 'ko' }) } },
    setHookContext: () => {},
  };
  const branch = { relIndex: () => ({ workParentOf: () => null }), workChildren: () => [] };
  const w = new DocWatch(b, branch, { checker: async () => ({ problems }), now: () => now });
  const add = (name, kind) => {
    const s = { sessionId: 's-' + name, name, workspaceKey: ws.key, kind, origin: 'board', lang: 'ko', cwd: root, rt: { turn: { startedAt: 1 } } };
    sessions.set(s.sessionId, s);
    return s;
  };
  try {
    // 1. AGY 지휘 세션: 턴 끝에서 문서 경고 + 결정 3건(BRIEF 밀림) 누적 → 첫 위임 delegateLine에 introLine + warn + drift 모두 포함
    const agyLead = add('agy-head', 'agy');
    w.onSession(agyLead, { state: 'working' });
    for (let i = 0; i < 3; i++) {
      const d = store.addDecision({ sessionId: agyLead.sessionId, name: agyLead.name, question: 'q' + i, createdAt: now - 1000, kind: 'decide' });
      store.endDecision(d.id, { state: 'answered', answer: 'ok', via: 'pc', at: now });
    }
    await w.onSession(agyLead, { state: 'ready' });
    const line = await w.delegateLine(agyLead);
    assert.ok(line, '위임 결과에 알림 줄이 실린다');
    assert.ok(line.includes('지휘 세션이다'), 'AGY 첫 위임에 introLine 포함');
    assert.ok(line.includes('atrium docs'), 'AGY 첫 위임에 밀린 문서 경고 포함');
    assert.ok(line.includes('BRIEF'), 'AGY 첫 위임에 BRIEF 밀림 포함');
    assert.ok(store.getMeta('leadTold:' + agyLead.sessionId), 'leadTold 기록으로 중복 방지');
    assert.equal(await w.delegateLine(agyLead), null, '같은 턴에 중복 출력하지 않는다');

    // 2. 새 AGY 지휘 세션: 위임 전 워커 done(origin: agent) 전달에도 introLine 실림, 반면 Claude(hooked)는 기존처럼 origin: agent에 안 실림
    const agyLead2 = add('agy-head-2', 'agy');
    const dAgy = { sessionId: agyLead2.sessionId, deliveryId: 'd-agy', text: '보고', origin: 'agent' };
    w.beforeDeliver(dAgy);
    assert.ok(dAgy.text.includes('지휘 세션이다'), 'hook 없는 AGY는 agent 전달에도 introLine이 실린다');

    const claudeLead = add('claude-head', 'claude');
    const dClaude = { sessionId: claudeLead.sessionId, deliveryId: 'd-cl', text: '보고', origin: 'agent' };
    w.beforeDeliver(dClaude);
    assert.equal(dClaude.text, '보고', 'Claude(hooked)는 기존 규칙대로 agent 전달에 introLine을 싣지 않는다');

    // 3. hooklessNotice: atrium me / atrium child(프롬프트 없음)에서 AGY는 introLine을 받고, Claude는 null
    const agyLead3 = add('agy-head-3', 'agy');
    const meLine = w.hooklessNotice(agyLead3, { via: 'me' });
    assert.ok(meLine && meLine.includes('지휘 세션이다'), 'AGY me에서 introLine 반환');
    assert.equal(w.hooklessNotice(agyLead3, { via: 'me' }), null, '한 번 받으면 다시 안 나옴');
    assert.equal(w.hooklessNotice(claudeLead, { via: 'me' }), null, 'Claude는 hooklessNotice 대상이 아니다');
  } finally { store.close(); }
});
