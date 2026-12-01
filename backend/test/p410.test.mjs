// P410 단위 시험: 할 일 카드 범위 넓히기. 막힘 고침(이 턴에 만들었어도 이미 답한 손 카드는 자동 카드를 막지 않는다), 조건부 진행의 새 꼴(한국어·영어),
// 보고 끝의 열린 결정 목록 → 항목마다 결정 카드·넘치면 한 장으로 묶음(맥락에 항목마다 설명·권장), 사람 손 일 → 실행 카드(명령은 답에 있는 것만),
// 주어가 에이전트인 문장·겹침은 카드가 아니다, 할 일 정리가 꺼지거나 실패해도 규칙이 만든다, 만들지 않은 턴은 decision_skip 한 줄.
// 틀은 p385 시험(진짜 저장소, 가짜 할 일 정리). 표본은 모두 지어낸 글이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Decisions } from '../src/decisions.mjs';
import { findAsks, proceedOf, findOpenList, findHands, mayAsk, isAgentSentence, bundleOpen, fitCards, AUTO_CARDS_MAX, PROCEED_OPTIONS } from '../src/auto-ask.mjs';
import { tidyPrompt, parseTidy } from '../src/todo-tidy.mjs';
import { ASK_WHY_MAX } from '../src/cli-contract.mjs';

// 지어 쓴 답(예시 A~D)
export const A = '설계를 문서에 적었습니다.\n\n남은 열린 결정\n1. 원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (프록시 쪽을 권합니다)\n2. 연락 메일: 설정 값으로 받고, 없으면 건너뛰는 쪽을 권합니다\n\n개발을 시작하라고 하시면 PLAN의 1번(원격 접속 방식 조사)부터 합니다.';
export const B = '설계를 문서에 적었습니다.\n\n남은 열린 결정\n1. 원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (프록시 쪽을 권합니다)\n2. 연락 메일: 설정 값으로 받고, 없으면 건너뛰는 쪽을 권합니다\n3. 자격증명: 이 PC의 저장소를 쓸지 정해야 합니다\n4. 패키지 이름: 아직 확인하지 않았습니다\n\n개발을 시작하라고 하시면 PLAN의 1번(원격 접속 방식 조사)부터 합니다.';
export const C = '연결 코드는 마쳤습니다.\n\n토큰은 제가 넣을 수 없습니다. `secret-run set DEMO_TOKEN`으로 직접 넣어 주세요.';
export const D = 'The migration plan is in PLAN.md.\n\nIf you want me to start the migration, say so.';
const qs = (cs) => cs.map((c) => c.question);

test('P410 조건부 진행: 사람의 "하라" 말·허락 꼴(한국어)', () => {
  assert.equal(proceedOf('개발을 시작하라고 하시면 PLAN의 1번(원격 접속 방식 조사)부터 합니다.').question, '개발 시작하기 — PLAN의 1번(원격 접속 방식 조사)부터');
  assert.equal(proceedOf('go 주시면 배포하겠습니다.').question, '배포하기');
  assert.equal(proceedOf('괜찮으시면 PR을 올리겠습니다.').question, 'PR 올리기');
  assert.equal(proceedOf('진행해도 된다고 하시면 마이그레이션을 시작합니다.').question, '마이그레이션 시작하기');
  assert.equal(proceedOf('확인해 주시면 2번부터 합니다.').question, '2번부터 하기');
  const p = findAsks('문서를 고쳤습니다.\n\n개발을 시작하라고 하시면 1번부터 합니다.');
  assert.equal(p.length, 1); assert.deepEqual(p[0].options, PROCEED_OPTIONS.ko); assert.equal(p[0].proceed, true);
});
test('P410 조건부 진행: 영어 꼴', () => {
  assert.equal(proceedOf('If you want me to start the migration, say so.').question, 'Start the migration');
  assert.equal(proceedOf("Say go and I'll merge the branch.").question, 'Merge the branch');
  assert.equal(proceedOf("Once you give the go-ahead, I'll deploy to staging.").question, 'Deploy to staging');
  assert.equal(proceedOf('If you would like me to explain more, let me know.'), null, '도움·설명 제안은 아니다');
  const d = findAsks(D);
  assert.deepEqual(qs(d), ['Start the migration']); assert.deepEqual(d[0].options, PROCEED_OPTIONS.en);
});
test('P410 주어가 에이전트인 문장은 카드가 아니다(조건이 없으면)', () => {
  for (const s of ['제가 1번부터 합니다.', '1번부터 진행합니다.', '이제 제가 시험을 돌리겠습니다.', 'I will start with step 1.', '했습니다. 확인했습니다.'])
    assert.deepEqual(findAsks('정리했습니다.\n\n' + s), [], s);
  assert.equal(isAgentSentence('제가 1번부터 합니다.'), true);
  assert.equal(isAgentSentence('개발을 시작하라고 하시면 제가 1번부터 합니다.'), false, '사람에게 청하는 조건이 들었다');
  assert.equal(findAsks('정리했습니다.\n\n개발을 시작하라고 하시면 제가 1번부터 합니다.').length, 1);
  assert.deepEqual(findAsks('@builder에게 맡겼습니다. 워커는 다음 순서로 진행합니다:\n\n1. 로그인 화면을 확인합니다\n2. 시험 시간을 적습니다'), [], 'P328 그대로');
});
test('P410 열린 결정 목록 → 항목마다 결정 카드(보기·권장)', () => {
  const cs = findAsks(A);
  assert.deepEqual(qs(cs), ['개발 시작하기 — PLAN의 1번(원격 접속 방식 조사)부터', '원격 접속 방식 정하기', '연락 메일 정하기']);
  assert.deepEqual(cs[1].options, ['프록시 쪽 (권장)', 'VPN 쪽']);
  assert.match(cs[2].context, /건너뛰는 쪽을 권합니다/);
  assert.equal(cs[0].context, '설계를 문서에 적었습니다.', '머리 줄은 진행 카드의 맥락이 아니다');
  const en = findOpenList('Done.\n\nOpen decisions:\n- **Cache**: keep it or drop it (I recommend keeping it)\n- **Port**: which one to use\n');
  assert.deepEqual(qs(en), ['Decide: Cache', 'Decide: Port']);
  assert.match(en[0].brief, /recommended: keeping it/);
  assert.deepEqual(findOpenList('마쳤습니다.\n\n남은 일\n1. 시험 더하기\n2. 문서 고치기'), [], '에이전트의 남은 일은 결정 목록이 아니다');
  assert.deepEqual(findOpenList('목록:\n1. 하나\n2. 둘'), []);
});
test('P410 넘치면 한 장으로 묶고 맥락에 항목마다 설명·권장', () => {
  const cs = findAsks(B);
  assert.ok(cs.length <= AUTO_CARDS_MAX);
  assert.equal(cs.length, 2);
  assert.equal(cs[0].proceed, true);
  assert.equal(cs[1].question, '열린 결정 4개 정하기: 원격 접속 방식 · 연락 메일 · 자격증명 · 패키지 이름');
  assert.equal(cs[1].context, '원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (권장: 프록시 쪽) · 연락 메일 (권장: 설정 값으로 받고, 없으면 건너뛰는 쪽) · 자격증명: 이 PC의 저장소를 쓸지 정해야 합니다 · 패키지 이름: 아직 확인하지 않았습니다');
  assert.ok(cs[1].context.length <= ASK_WHY_MAX);
  const many = Array.from({ length: 8 }, (_, i) => ({ group: 'open', label: '항목' + i, brief: '항목' + i + ': ' + '설명'.repeat(30), question: '항목' + i + ' 정하기' }));
  assert.ok(bundleOpen(many).context.length <= ASK_WHY_MAX, '맥락 상한');
  assert.equal(fitCards([{ question: 'x' }, ...many]).length, 2);
});
test('P410 사람 손 일 → 실행 카드(명령은 답에 있는 것만)', () => {
  const c = findAsks(C);
  assert.equal(c.length, 1); assert.equal(c[0].kind, 'do');
  assert.deepEqual(c[0].cmds, ['secret-run set DEMO_TOKEN']);
  assert.match(c[0].question, /직접 넣어 주세요$/);
  assert.equal(c[0].context, '토큰은 제가 넣을 수 없습니다.', '맥락은 같은 줄의 앞 문장');
  const en = findHands('Wired up.\n\nYou will need to log in to the dashboard once with `npx demo login`.');
  assert.equal(en[0].kind, 'do'); assert.deepEqual(en[0].cmds, ['npx demo login']);
  assert.equal(findHands('바꿨습니다.\n\n실제 휴대폰에서 알림이 오는지 확인해 주세요.')[0].kind, 'check');
  const head = findHands('준비했습니다.\n\n직접 해 주실 것:\n1. 휴대폰 앱에 로그인\n2. 알림 허용');
  assert.deepEqual(qs(head), ['휴대폰 앱에 로그인', '알림 허용']);
  for (const s of ['제가 설치하겠습니다.', '필요하면 말씀해 주세요.', '설치가 끝나면 알려 주세요.', '로그인은 이미 되어 있습니다.', 'I installed the package.'])
    assert.deepEqual(findHands('마쳤습니다.\n\n' + s), [], s);
  assert.equal(findHands(C)[0].cmds.length, 1, 'DEMO_TOKEN 같은 이름만인 코드는 명령이 아니다');
});
test('P410 할 일 정리의 예비 거르기와 프롬프트가 새 꼴을 안다', () => {
  assert.equal(mayAsk(D), true);
  assert.equal(mayAsk('개발을 시작하라고 하시면 1번부터 합니다.'), true);
  assert.equal(mayAsk('Say go and I\'ll merge.'), true);
  const p = tidyPrompt(A, 'ko'); // P421: 카드 꼴은 판 언어(한국어 판)
  assert.match(p, /Open decisions/); assert.match(p, /열린 결정 n개 정하기/); assert.match(p, /하라고 하시면/); assert.match(p, /human-only/i);
  const e = tidyPrompt(A, 'en'); // 영어 판: 한국어 답도 알아보되 카드 꼴은 영어
  assert.match(e, /Open decisions/); assert.match(e, /Decide n open items/); assert.match(e, /하라고 하시면/); assert.doesNotMatch(e, /열린 결정 n개 정하기|"진행"/);
});
test('P410 P421 판 언어와 다른 말의 카드면 할 일 정리 결과를 버리고 규칙으로 물러선다(bad_lang)', () => {
  assert.deepEqual(parseTidy('{"cards":[{"kind":"decide","question":"마이그레이션 시작 여부 결정","options":["진행","보류"]}]}', D, 'en'), { error: 'bad_lang' });
  assert.equal(parseTidy('{"cards":[{"kind":"decide","question":"Start the migration","options":["Proceed","Hold"]}]}', D, 'en').cards.length, 1);
  assert.equal(parseTidy('{"cards":[{"kind":"decide","question":"개발 시작하기","options":["진행","보류"]}]}', A, 'ko').cards.length, 1);
  // P421: 기준은 답의 말이 아니라 판 언어. 영어 판에 한국어 답이 와도 한글 카드는 버리고, 한국어 판에 영어 질문 카드는 버린다
  assert.deepEqual(parseTidy('{"cards":[{"kind":"decide","question":"개발 시작하기","options":["진행","보류"]}]}', A, 'en'), { error: 'bad_lang' });
  assert.equal(parseTidy('{"cards":[{"kind":"decide","question":"Start development","options":["Proceed","Hold"]}]}', A, 'en').cards.length, 1);
  assert.deepEqual(parseTidy('{"cards":[{"kind":"decide","question":"Start the migration","options":["Proceed","Hold"]}]}', D, 'ko'), { error: 'bad_lang' });
  assert.deepEqual(parseTidy('{"cards":[{"kind":"do","question":"`npm test` 돌리기"}]}', D, 'ko').cards.length, 1);
  assert.deepEqual(parseTidy('{"cards":[{"kind":"do","question":"Start","options":[]},{"kind":"check","question":"보기 확인 a안"}]}', D, 'en'), { error: 'bad_lang' }, '카드 하나라도 어긋나면');
});

// ---------- 판 흐름 ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p410-'));
const fakeTidy = (result) => ({ asked: [], on: () => true, ask(sid, text) { this.asked.push(text); return Promise.resolve(typeof result === 'function' ? result(text) : result); } });
function board(tidy, lang = 'ko') { // P420: 카드 틀 낱말(…정하기·권장·열린 결정 n개)은 판 언어. 옛 단언은 한국어 판
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const b = { store, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true, todoTidy: tidy, boardLang: () => lang };
  const branch = { relIndex: () => ({ workParentOf: () => null }) };
  const decisions = new Decisions(b, branch, {});
  decisions.autoSetting = () => true;
  const add = (name) => { const s = { sessionId: crypto.randomUUID(), name, kind: 'claude', cwd: dir, rt: newRuntime({ kind: 'claude', hooked: true }) }; b.sessions.set(s.sessionId, s); return s; };
  const start = (s) => { s.rt.turn.startedAt = Date.now() - 1000; };
  const end = async (s, text) => { s.rt.lastAnswer = text; s.rt.lastAnswerAt = Date.now(); decisions.turnEnded(s); await new Promise((r) => setTimeout(r, 20)); };
  const hand = (s, question, kind = 'do', ago = 500) => store.addDecision({ sessionId: s.sessionId, name: s.name, question, options: [], createdAt: Date.now() - ago, kind });
  const open = (s) => store.openDecisions(s.sessionId);
  const events = (kind) => store.db.prepare('SELECT data FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => JSON.parse(e.data || '{}'));
  return { b, decisions, add, start, end, hand, open, events, store, done: () => { try { store.close(); } catch {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}

test('P410 막힘 고침: 이 턴에 만든 손 카드의 답이 턴 중에 들어와도 자동 카드를 만든다(규칙·할 일 정리 둘 다)', async () => {
  for (const tidy of [null, fakeTidy({ cards: [{ kind: 'decide', question: '개발 시작하기', options: ['진행', '보류'], context: '', cmds: [], timing: 'now' }] })]) {
    const t = board(tidy);
    try {
      const s = t.add('lead');
      t.start(s);
      const h = t.hand(s, '토큰 넣기'); // 이 턴에 만든 손 실행 카드
      t.store.endDecision(h.id, { state: 'answered', answer: '했음', via: 'pc' }); // 턴 중에 답이 들어옴
      await t.end(s, A);
      assert.ok(t.open(s).filter((d) => d.auto).length >= 1, tidy ? '할 일 정리' : '규칙');
      if (tidy) assert.equal(tidy.asked.length, 1, '할 일 정리를 부른다');
    } finally { t.done(); }
  }
});
test('P410 이 턴에 만들어 아직 열린 손 카드는 지금처럼 막고 decision_skip hand_turn 한 줄', async () => {
  const t = board(null);
  try {
    const s = t.add('lead');
    t.start(s);
    t.hand(s, '토큰 넣기');
    await t.end(s, A);
    assert.equal(t.open(s).filter((d) => d.auto).length, 0);
    assert.deepEqual(t.events('decision_skip'), [{ why: 'hand_turn', via: 'rules', fb: 'off' }]);
  } finally { t.done(); }
});
test('P410 이 턴에 답한 손 카드와 같은 질문은 만들지 않는다', async () => {
  const t = board(null);
  try {
    const s = t.add('lead');
    t.start(s);
    const h = t.hand(s, '원격 접속 방식 정하기', 'decide');
    t.store.endDecision(h.id, { state: 'answered', answer: '프록시 쪽', via: 'pc' });
    await t.end(s, A);
    assert.deepEqual(t.open(s).filter((d) => d.auto).map((d) => d.question), ['개발 시작하기 — PLAN의 1번(원격 접속 방식 조사)부터', '연락 메일 정하기']);
  } finally { t.done(); }
});
test('P410 할 일 정리가 꺼지거나 실패해도 규칙이 예시 A~D를 만든다', async () => {
  for (const tidy of [null, fakeTidy({ fallback: 'timeout', ms: 5 }), fakeTidy({ fallback: 'cap', skipped: true })]) {
    const t = board(tidy);
    try {
      const want = { A: 3, B: 2, C: 1, D: 1 };
      for (const [k, text] of Object.entries({ A, B, C, D })) {
        const s = t.add('s' + k); t.start(s); await t.end(s, text);
        assert.equal(t.open(s).length, want[k], k);
      }
      const c = t.open([...t.b.sessions.values()].find((x) => x.name === 'sC'));
      assert.equal(c[0].kind, 'do'); assert.deepEqual(c[0].cmds, ['secret-run set DEMO_TOKEN']);
      const bb = t.open([...t.b.sessions.values()].find((x) => x.name === 'sB'));
      assert.match(bb[1].why, /권장: 프록시 쪽/);
      assert.match(bb[1].why, /패키지 이름/);
    } finally { t.done(); }
  }
});
test('P410 열린 자리가 모자라면 열린 결정 항목을 한 장으로 묶는다', async () => {
  const t = board(null);
  try {
    const s = t.add('lead');
    for (let i = 0; i < 8; i++) t.hand(s, '옛 실행 ' + i, 'do', 60_000); // 앞 턴의 열린 실행 카드(막지 않는다)
    t.start(s);
    await t.end(s, A);
    const auto = t.open(s).filter((d) => d.auto);
    assert.deepEqual(auto.map((d) => d.question), ['개발 시작하기 — PLAN의 1번(원격 접속 방식 조사)부터', '열린 결정 2개 정하기: 원격 접속 방식 · 연락 메일']);
    assert.match(auto[1].why, /권장: 프록시 쪽/);
  } finally { t.done(); }
});
test('P420 영어 판: 한국어 글의 열린 결정 카드도 틀 낱말은 영어(Decide·recommended·Decide n open items), 옮긴 이름은 그대로', async () => {
  const t = board(null, 'en');
  try {
    const s = t.add('lead');
    for (let i = 0; i < 8; i++) t.hand(s, '옛 실행 ' + i, 'do', 60_000);
    t.start(s);
    await t.end(s, A);
    const auto = t.open(s).filter((d) => d.auto);
    assert.deepEqual(auto.map((d) => d.question), ['개발 시작하기 — PLAN의 1번(원격 접속 방식 조사)부터', 'Decide 2 open items: 원격 접속 방식 · 연락 메일']);
    assert.match(auto[1].why, /recommended: 프록시 쪽/);
    assert.doesNotMatch(auto[1].why, /권장:/);
  } finally { t.done(); }
});
test('P410 decision_skip: 턴마다 한 줄, 글 없음(no_ask·same)', async () => {
  const t = board(null);
  try {
    const s = t.add('lead');
    t.start(s); await t.end(s, '고쳤습니다. 시험이 모두 통과했습니다.');
    t.start(s); await t.end(s, D);
    t.start(s); await t.end(s, D);
    const ev = t.events('decision_skip');
    assert.deepEqual(ev, [{ why: 'no_ask', via: 'rules', fb: 'off' }, { why: 'same', via: 'rules', fb: 'off' }]);
    assert.equal(t.events('decision_auto').length, 1);
  } finally { t.done(); }
});
