// P420 영어 전환 U4 시험: 결정·할 일 카드(decisions.mjs), 승인 카드 답하기(answer.mjs), 열린 결정 카드 이름 꼴(auto-ask.mjs).
// - 답 줄(머리·낱말)은 받는 세션의 말: ko 세션은 고치기 전 그대로([결정]·[실행]·[확인], 했음·됐다·안 됐다), en 세션은 [Decision]·[Do]·[Check], done·works·doesn't work. 할 일 카드 합치기(2026-12-10): 보내는 머리는 [결정]·[Decision] 하나, 옛 [실행]·[확인]·[Do]·[Check]는 알아보기만.
// - 터미널 글 감지(humanPrompt)는 두 말의 머리와 옛 머리([할 일])를 모두 판 글로 본다.
// - atrium ask·todo 오류는 부른 세션의 말, 카드 답하기 API 오류와 승인 카드 답 이름은 판 언어. code는 그대로.
// - 저장 값(answered 카드의 answer)은 말과 상관없이 ko 낱말 그대로.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Decisions, answerText, humanPrompt, timingArg, HEADS, ANSWER_HEAD, DID, CHECK_OK, CHECK_FAIL } from '../src/decisions.mjs';
import { planAnswer, checkSteps } from '../src/answer.mjs';
import { bundleOpen, findOpenList, findAsks, findProceed, PROCEED_OPTIONS } from '../src/auto-ask.mjs';
import { textProblems } from '../src/texts/index.mjs';
import { TEXTS as DEC_TEXTS } from '../src/texts/decisions.mjs';
import { TEXTS as ANS_TEXTS } from '../src/texts/answer.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p420dec-'));

// 가짜 판(p385 틀): 진짜 저장소, 가짜 대기열(넣은 글을 모은다). lang: 판 언어(없으면 설정 없음 = en)
function board({ lang = null } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const parents = new Map();
  const sent = [];
  let n = 0;
  const b = { store, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true,
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + ++n }; } } };
  if (lang) b.features = { settings: { get: () => ({ language: lang }) } };
  const branch = { relIndex: () => ({ workParentOf: (id) => parents.get(id) || null }) };
  const decisions = new Decisions(b, branch, {});
  decisions.autoSetting = () => false;
  const add = (name, { parent = null, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, kind: 'claude', cwd: dir, rt: newRuntime({ kind: 'claude', hooked: true }), ...extra };
    b.sessions.set(s.sessionId, s);
    if (parent) parents.set(s.sessionId, parent.sessionId);
    return s;
  };
  return { b, D: decisions, add, sent, store, done: () => { try { decisions.stop(); } catch {} try { store.close(); } catch {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}
const errOf = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('던지지 않았다'); };

test('P420 사전: en에 한글 없음, ko에만 있는 열쇠 없음(decisions·answer)', () => {
  assert.deepEqual(textProblems(DEC_TEXTS, 'decisions'), []);
  assert.deepEqual(textProblems(ANS_TEXTS, 'answer'), []);
  for (const T of [DEC_TEXTS, ANS_TEXTS]) assert.deepEqual(Object.keys(T.en).sort(), Object.keys(T.ko).sort(), '두 말의 열쇠가 같다');
});

test('P420 불변식: ko 머리·낱말·내보낸 값은 고치기 전 글자 그대로', () => {
  assert.equal(ANSWER_HEAD, '[결정]');
  assert.deepEqual(HEADS, { decide: '[결정]', do: '[결정]', check: '[결정]', later: '[결정]' });
  assert.equal(DID, '했음'); assert.equal(CHECK_OK, '됐다'); assert.equal(CHECK_FAIL, '안 됐다');
  assert.equal(answerText('q', '했음', 'later'), '[결정] q → 했음');
  assert.equal(answerText('q', '안 됐다: 안 됨', 'check', 'ko'), '[결정] q → 안 됐다: 안 됨');
  assert.equal(answerText('배포할까요?', '아니오'), '[결정] 배포할까요? → 아니오');
  // 열린 결정 카드 이름 꼴(auto-ask.mjs)
  assert.equal(bundleOpen([{ label: 'A' }, { label: 'B' }], 'ko').question, '열린 결정 2개 정하기: A · B');
  assert.equal(bundleOpen([{ label: 'A' }, { label: 'B' }], 'en').question, 'Decide 2 open items: A · B');
  // 승인 카드 답 이름(lang 없음 = ko)
  const perm = { kind: 'permission', choices: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No, and tell Claude' }] };
  assert.equal(planAnswer(perm, { choice: 'reject' }).label, '거부');
  assert.equal(planAnswer(perm, { choice: 2 }).label, '거부(2. No, and tell Claude)');
  assert.equal(planAnswer(perm, { choice: 'amend', text: 'x' }).label, '승인 및 지시 추가');
  const q = { kind: 'question', questions: [{ question: 'Color?', options: ['Red', 'Green'], multiSelect: false }] };
  assert.equal(planAnswer(q, { choice: 3, text: '보라' }).label, '직접 입력: 보라');
  assert.equal(planAnswer(q, { choice: 'reject' }).label, '질문 취소');
  assert.equal(errOf(() => planAnswer(null, {})).message, '응답을 기다리는 요청이 없습니다.');
  assert.equal(errOf(() => planAnswer({ kind: 'unknown_dialog' }, {})).message, '알 수 없는 대화상자: 카드에서는 응답할 수 없습니다. 터미널에서 직접 응답하세요.');
  assert.equal(errOf(() => planAnswer(perm, { choice: 5 })).message, '권한 선택지 번호: 5(가능 1~2)');
  assert.equal(errOf(() => timingArg({ timing: 'x' })).message, '보내는 때는 now 또는 next다: x');
});

test('P420 en 답 줄: 머리·저장된 낱말을 영어로, 사람이 쓴 답·메모는 그대로', () => {
  assert.equal(answerText('Ship it?', 'yes', 'decide', 'en'), '[Decision] Ship it? → yes');
  assert.equal(answerText('Register the key', '했음', 'do', 'en'), '[Decision] Register the key → done');
  assert.equal(answerText('Later key', '했음', 'later', 'en'), '[Decision] Later key → done');
  assert.equal(answerText('Check login', '됐다', 'check', 'en'), '[Decision] Check login → works');
  assert.equal(answerText('Check login', '됐다: 좋음', 'check', 'en'), '[Decision] Check login → works: 좋음');
  assert.equal(answerText('Check login', '안 됐다: no button', 'check', 'en'), "[Decision] Check login → doesn't work: no button");
  assert.equal(answerText('Pick', '됐다고 봄', 'decide', 'en'), '[Decision] Pick → 됐다고 봄', '결정 답은 사람이 쓴 글');
});

test('P420 humanPrompt: 두 말의 답 줄 머리와 옛 머리는 사람 글이 아니다', () => {
  for (const p of ['[결정] a → b', '[실행] a → 했음', '[확인] a → 됐다', '[할 일] a → 했음', '[Decision] a → b', '[Do] a → done', '[Check] a → works', '[Atrium] notice']) assert.equal(humanPrompt(p), false, p);
  for (const p of ['please continue', '계속해', 'Decision: go']) assert.equal(humanPrompt(p), true, p);
});

test('P420 모은 답은 받는 세션의 말로 간다(ko 세션은 그대로, en 세션은 영어). 저장 값은 ko 낱말', () => {
  const t = board();
  try {
    for (const [lang, want] of [[null, ['[결정] 이름은? → A\n[결정] 키 넣기 → 했음', '[결정] 로그인 → 안 됐다: 단추 없음']], ['en', ['[Decision] 이름은? → A\n[Decision] 키 넣기 → done', "[Decision] 로그인 → doesn't work: 단추 없음"]]]) {
      const s = t.add('lead-' + (lang || 'ko'), lang ? { lang } : {});
      const a = t.D.askVerb(s, { question: '이름은?', options: ['A', 'B'] });
      const d = t.D.todoVerb(s, { text: '키 넣기', tell: true });
      t.D.did({ id: d.id, timing: 'now' });
      t.D.answer({ id: a.id, answer: 'A', timing: 'now' });
      assert.deepEqual(t.sent.at(-1).text.split('\n').sort(), want[0].split('\n').sort(), lang || 'ko'); // 같은 ms에 끝난 답의 순서는 정하지 않는다
      assert.equal(t.store.getDecision(d.id).answer, '했음', '저장 값은 ko 낱말');
      const c = t.D.todoVerb(s, { text: '로그인', check: true });
      t.D.checked({ id: c.id, ok: false, note: '단추 없음', timing: 'now' });
      assert.equal(t.sent.at(-1).text, want[1], lang || 'ko');
      assert.equal(t.store.getDecision(c.id).answer, '안 됐다: 단추 없음');
      if (lang === 'en') assert.ok(!HANGUL.test(t.sent.at(-1).text.replace(/로그인|단추 없음/g, '')), '판이 지은 부분에 한글 없음');
    }
  } finally { t.done(); }
});

test('P420 atrium ask·todo 오류: 부른 세션의 말(code 그대로)', () => {
  const t = board({ lang: 'ko' });
  try {
    const ko = t.add('ko'); const en = t.add('en', { lang: 'en' });
    const kid = t.add('kid', { parent: en, lang: 'en' }); const kidKo = t.add('kidko', { parent: ko });
    const cases = [
      [(s) => t.D.askVerb(s, {}), 'bad_request', '질문 한 줄을 준다: atrium ask "<질문>" [--option "<보기>"]… [--why "<맥락>"]'],
      [(s) => t.D.askVerb(s, { question: 'q', options: ['a', 'a'] }), 'bad_request', '같은 보기가 두 번 있다.'],
      [(s) => t.D.askVerb(s, { question: 'q', wait: true, noWait: true }), 'bad_request', '--wait와 --no-wait는 함께 쓰지 않는다.'],
      [(s) => t.D.todoVerb(s, {}), 'bad_request', '할 일 한 줄을 준다: atrium todo "<할 일>" [--cmd "<명령>"]… [--check] [--later "<날짜 또는 조건>"] [--why "<맥락>"] [--tell]'],
      [(s) => t.D.todoVerb(s, { text: 'x', check: true, later: '2099-01-01' }), 'bad_request', '--check와 --later는 함께 쓰지 않는다(나중에 할 확인은 --later로 남기고, 때가 되면 사람이 했음으로 닫는다).'],
      [(s) => t.D.todoVerb(s, { text: 'x', later: '2099-13-40' }), 'bad_request', '날짜가 틀렸다: 2099-13-40 (YYYY-MM-DD 또는 YYYY-MM-DD HH:MM)'],
      [(s) => t.D.todoVerb(s, { text: 'x', later: true }), 'bad_request', '언제·어떤 조건에 할지 준다: --later "YYYY-MM-DD[ HH:MM]" 또는 --later "<조건 글>"'],
      [(s) => t.D.askVerb(s, { done: 'x' }), 'bad_request', '닫을 카드 번호를 준다: atrium ask --done <번호>(목록: atrium ask --list)'],
      [(s) => t.D.todoVerb(s, { done: 999 }), 'not_found', '너의 카드 #999가 없다. 목록: atrium todo --list'],
      [(s) => t.D.askVerb(s, { reopen: 0 }), 'bad_request', '다시 열 카드 번호를 준다: atrium ask --reopen <번호>'],
      [(s) => t.D.askVerb(s, { question: 'q', why: 'w'.repeat(400) }), 'too_long', null],
    ];
    for (const [fn, code, koText] of cases) {
      const ek = errOf(() => fn(ko)); assert.equal(ek.code, code); if (koText) assert.equal(ek.message, koText);
      const ee = errOf(() => fn(en)); assert.equal(ee.code, code); assert.ok(!HANGUL.test(ee.message), ee.message);
    }
    assert.equal(errOf(() => t.D.askVerb(kidKo, { question: 'q' })).message, '하위 워커는 결정 카드를 남기지 않는다. 사람에게 물을 것은 부모에게 묻는다: atrium prompt ko "<질문>"');
    const e1 = errOf(() => t.D.todoVerb(kid, { text: 'x' })); assert.equal(e1.code, 'sub_worker'); assert.match(e1.message, /^Sub-workers .*atrium prompt en "<task for the human>"$/);
    // 상한
    for (let i = 0; i < 20; i++) { try { t.D.askVerb(ko, { question: 'k' + i }); } catch { break; } }
    for (let i = 0; i < 20; i++) { try { t.D.askVerb(en, { question: 'e' + i }); } catch { break; } }
    const mk = errOf(() => t.D.askVerb(ko, { question: 'more' })); assert.equal(mk.code, 'too_many'); assert.match(mk.message, /^열린 결정 카드가 이미 \d+장이다\(\d+장까지\)\. 사람이 끝냈거나 쓸모없어진 카드를 atrium ask --done <번호>로 닫는다\(목록: atrium ask --list\)\.$/);
    const me = errOf(() => t.D.askVerb(en, { question: 'more' })); assert.equal(me.code, 'too_many'); assert.match(me.message, /^You already have \d+ open decision cards .*atrium ask --done <number>/);
  } finally { t.done(); }
});

test('P420 카드 답하기 API 오류: 판 언어(ko 판은 그대로, en 판은 영어)', () => {
  for (const lang of ['ko', 'en']) {
    const t = board({ lang });
    try {
      const s = t.add('lead');
      const a = t.D.askVerb(s, { question: 'q?' });
      const d = t.D.todoVerb(s, { text: 'do it' });
      const check = (fn, code, koText) => { const e = errOf(fn); assert.equal(e.code, code); if (lang === 'ko') assert.equal(e.message, koText); else assert.ok(!HANGUL.test(e.message), e.message); };
      check(() => t.D.answer({ id: 999 }), 'not_found', '결정 카드를 찾을 수 없습니다: 999');
      check(() => t.D.flushNow({ sessionId: 'nope' }), 'not_found', '세션을 찾을 수 없습니다.');
      check(() => t.D.flushNow({ sessionId: s.sessionId }), 'nothing_held', '보낼 답이 없습니다.');
      t.D.ignore({ id: a.id });
      check(() => t.D.answer({ id: a.id, answer: 'x' }), 'already_closed', '이미 끝난 결정 카드입니다.');
      const a2 = t.D.askVerb(s, { question: 'q2?' });
      for (const [fn, code, koText] of [
        [() => t.D.answer({ id: a2.id, answer: ' ' }), 'bad_request', '답을 입력하세요.'],
        [() => t.D.checked({ id: d.id, ok: true }), 'wrong_kind', '확인 카드가 아닙니다.'],
        [() => t.D.did({ id: a2.id }), 'wrong_kind', '실행 카드가 아닙니다.'],
        [() => t.D.answer({ id: a2.id, answer: 'x', timing: 'soon' }), 'bad_request', '보내는 때는 now 또는 next입니다.'],
        [() => t.D.snooze({ id: a2.id, until: 1 }), 'bad_request', '미룰 때(지금보다 뒤)를 줍니다.'],
      ]) check(fn, code, koText);
    } finally { t.done(); }
  }
});

test('P420 승인 카드 답하기(en 판): 답 이름과 오류가 영어, 키 순서는 같다', () => {
  const perm = { kind: 'permission', choices: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No, and tell Claude' }] };
  assert.deepEqual(planAnswer(perm, { choice: 'reject' }, 'en'), { steps: [{ keys: ['esc'] }], label: 'Reject' });
  assert.equal(planAnswer(perm, { choice: 2 }, 'en').label, 'Reject (2. No, and tell Claude)');
  assert.deepEqual(planAnswer(perm, { choice: 'amend', text: 'go' }, 'en'), { steps: [{ keys: ['tab'] }, { text: 'go' }, { keys: ['enter'] }], label: 'Approve with instructions' });
  const q = { kind: 'question', questions: [{ question: 'Color?', options: ['Red', 'Green'], multiSelect: false }] };
  assert.equal(planAnswer(q, { choice: 3, text: 'Blue' }, 'en').label, 'Typed: Blue');
  assert.equal(planAnswer(q, { choice: 'reject' }, 'en').label, 'Cancel question');
  const errs = [
    () => planAnswer(null, {}, 'en'),
    () => planAnswer({ kind: 'unknown_dialog' }, {}, 'en'),
    () => planAnswer(perm, { choice: 9 }, 'en'),
    () => planAnswer(perm, { choice: 'amend', text: ' ' }, 'en'),
    () => planAnswer(q, { choice: 4 }, 'en'),
    () => planAnswer({ kind: 'plan', choices: [] }, { choice: 1 }, 'en'),
    () => planAnswer({ kind: 'question', questions: [] }, {}, 'en'),
    () => planAnswer({ kind: 'question', questions: [q.questions[0], q.questions[0]] }, { picks: [1] }, 'en'),
    () => planAnswer({ kind: 'question', questions: [q.questions[0], q.questions[0]] }, {}, 'en'),
    () => planAnswer({ kind: 'question', questions: [{ ...q.questions[0], multiSelect: true }, q.questions[0]] }, { picks: [1, 1] }, 'en'),
    () => planAnswer({ kind: 'worktree_exit', keep: { n: 1, label: 'Keep' }, remove: { n: 2, label: 'Remove' } }, { choice: 'remove' }, 'en'),
    () => planAnswer({ kind: 'worktree_exit', keep: { n: 1, label: 'Keep' }, remove: { n: 2, label: 'Remove' } }, { choice: 3 }, 'en'),
    () => planAnswer({ kind: 'weird' }, {}, 'en'),
    () => checkSteps([{ keys: ['ctrl+g'] }], 'en'),
  ];
  for (const fn of errs) { const e = errOf(fn); assert.ok(e.code, 'code'); assert.ok(!HANGUL.test(e.message), e.message); }
  assert.equal(errOf(() => planAnswer({ kind: 'unknown_dialog' }, {}, 'en')).code, 'answer_in_terminal');
});

test('P420 열린 결정 카드 이름 꼴은 글의 말을 따른다(판 언어가 아니다)', () => {
  const en = 'Design written.\n\nOpen decisions:\n1. Remote access: proxy or VPN (I recommend the proxy)\n2. Contact mail: read from settings';
  const cs = findOpenList(en);
  assert.equal(cs[0].question, 'Decide: Remote access');
  assert.ok(cs.every((c) => !HANGUL.test(c.question + (c.brief || '') + (c.options || []).join(''))));
  const ko = '설계를 적었습니다.\n\n남은 열린 결정\n1. 원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (프록시 쪽을 권합니다)\n2. 연락 메일: 설정 값으로 받는다';
  const kc = findOpenList(ko);
  assert.equal(kc[0].question, '원격 접속 방식 정하기');
  assert.ok(kc[0].options.some((o) => o.endsWith(' (권장)')), JSON.stringify(kc[0].options));
  assert.match(kc[0].brief, /\(권장: /);
});


// P421이 넘긴 일(2026-12-01 리드): 자동 카드 틀 낱말(…정하기, (권장), 진행·보류)은 판 언어. 에이전트 글에서 옮긴 질문·이름·맥락은 그대로
test('P420 자동 카드 틀 낱말은 판 언어(lang), 옮긴 글은 그대로, lang 없으면 옛 꼴(글의 말)', () => {
  const ko = '남은 열린 결정:\n1. **원격 접속 방식**: 프록시 쪽과 VPN 쪽 중 하나(프록시 쪽을 권합니다)\n2. **연락 메일**: 설정 값으로 받기';
  // 옛 꼴: 판이 lang을 주지 않으면 글의 말
  assert.deepEqual(findAsks(ko).map((c) => c.question), ['원격 접속 방식 정하기', '연락 메일 정하기']);
  // 한국어 판은 같다
  assert.deepEqual(findAsks(ko, { lang: 'ko' }), findAsks(ko));
  // 영어 판: 틀만 영어, 이름·보기는 에이전트 글 그대로
  const en = findAsks(ko, { lang: 'en' });
  assert.deepEqual(en.map((c) => c.question), ['Decide: 원격 접속 방식', 'Decide: 연락 메일']);
  assert.ok(en[0].options.some((o) => /\(recommended\)$/.test(o) && o.includes('프록시')), JSON.stringify(en[0].options));
  assert.ok(!en[0].options.some((o) => o.includes('(권장)')));
  // 조건부 진행 요청: 질문은 글 그대로, 보기(진행·보류)는 판 언어
  const proceed = '설정 파일을 바꿀 준비가 됐습니다. 괜찮으시면 진행하겠습니다.';
  const p0 = findProceed(proceed);
  assert.ok(p0, '조건부 진행 요청을 찾는다');
  assert.deepEqual(p0.options, PROCEED_OPTIONS.ko);
  assert.deepEqual(findProceed(proceed, 'ko').options, PROCEED_OPTIONS.ko);
  const pe = findProceed(proceed, 'en');
  assert.deepEqual(pe.options, ['Proceed', 'Hold']);
  assert.equal(pe.question, p0.question, '질문은 에이전트 글에서 옮긴 그대로');
  const enText = 'The config change is ready. If you are OK with it, I will proceed.';
  const pk = findProceed(enText, 'ko');
  if (pk) assert.deepEqual(pk.options, PROCEED_OPTIONS.ko, '한국어 판은 영어 글이어도 진행·보류');
  // 묶음 카드 틀
  assert.match(bundleOpen(findOpenList(ko, 'en'), 'en').question, /^Decide 2 open items: 원격 접속 방식 · 연락 메일/);
  assert.match(bundleOpen(findOpenList(ko, 'ko'), 'ko').question, /^열린 결정 2개 정하기: /);
});
