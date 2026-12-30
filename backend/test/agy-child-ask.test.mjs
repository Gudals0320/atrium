// AGY 워커 질문 창('↑/↓ Navigate · enter Confirm' 꼴) 파싱과 atrium answer 부모 라우팅 시험
// 안전 불변식: 폴더 신뢰 질문(trust_wait)과 명령·파일 접근·계획 승인은 절대 부모에게 라우팅하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { parseAgyQuestionDialog } from '../src/screen.mjs';
import { newRuntime, applyTermStatus, applyAgyRest, deriveState, needKey, agyScreenAsk } from '../src/state.mjs';
import { ChildAsks, routableAsk, parseAnswers, agyAnswerSteps } from '../src/child-asks.mjs';

const tmp = (p = 'mtask-agy-ask-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

const Q_NUMBERED = [
  'Which color do you want?',
  '> 1. Red',
  '  2. Blue',
  '  3. Green',
  '↑/↓ navigate · 1-3 select · enter confirm · esc dismiss',
].join('\n');

const Q_UNNUMBERED = [
  'Choose merge strategy:',
  '  Rebase onto dev',
  '> Squash and merge',
  '  Create merge commit',
  '↑/↓ Navigate · enter Confirm',
].join('\n');

const TRUST_SCREEN = [
  'Do you trust the contents of this project?',
  '> Yes, I trust this folder',
  '  No, exit',
  '↑/↓ Navigate · enter Confirm',
].join('\n');

const PERM_CMD_SCREEN = [
  'Requesting permission for:',
  'Run this command?',
  '> Yes, allow tool call',
  '  No, deny tool call',
  '↑/↓ Navigate · enter Confirm',
].join('\n');

const PERM_FILE_SCREEN = [
  'Allow access to this file?',
  '> Yes, allow access',
  '  No, deny access',
  '↑/↓ Navigate · enter Confirm',
].join('\n');

const PLAN_SCREEN = [
  'Ready to proceed with the plan?',
  '> Approve plan',
  '  No, deny',
  '↑/↓ Navigate · enter Confirm',
].join('\n');

test('parseAgyQuestionDialog: 일반 선택지 질문만 파싱하고 신뢰·권한·파일 접근·계획 승인 창은 null 반환', () => {
  const n = parseAgyQuestionDialog(Q_NUMBERED);
  assert.deepEqual(n, { question: 'Which color do you want?', options: ['Red', 'Blue', 'Green'], selected: 0 });

  const u = parseAgyQuestionDialog(Q_UNNUMBERED);
  assert.deepEqual(u, { question: 'Choose merge strategy:', options: ['Rebase onto dev', 'Squash and merge', 'Create merge commit'], selected: 1 });

  // 안전 불변식: 모두 null이어야 한다
  assert.equal(parseAgyQuestionDialog(TRUST_SCREEN), null, '폴더 신뢰 질문은 라우팅 금지');
  assert.equal(parseAgyQuestionDialog(PERM_CMD_SCREEN), null, '명령 권한 승인은 라우팅 금지');
  assert.equal(parseAgyQuestionDialog(PERM_FILE_SCREEN), null, '파일 접근 승인은 라우팅 금지');
  assert.equal(parseAgyQuestionDialog(PLAN_SCREEN), null, '계획 승인은 라우팅 금지');
});

test('state.mjs: AGY agyAsk는 routableAsk 통과, trustScreen이 항상 우선, 상태 변화 시 정리된다', () => {
  const rt = newRuntime({ kind: 'agy', hooked: false });
  applyTermStatus(rt, 'blocked', 1000);
  rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 1000);
  const d1 = deriveState(rt);
  assert.equal(d1.state, 'waiting');
  assert.equal(routableAsk(d1), true);
  const k1 = needKey(d1);

  // 다른 질문은 다른 needKey를 갖는다
  rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_UNNUMBERED), 1100);
  assert.notEqual(needKey(deriveState(rt)), k1);

  // trustScreen이 있으면 trust_wait가 우선이며 routableAsk는 false
  rt.trustScreen = { at: 1200 };
  const dt = deriveState(rt);
  assert.equal(dt.state, 'trust_wait');
  assert.equal(routableAsk(dt), false);

  // applyAgyRest와 working 전환 시 agyAsk 정리
  rt.trustScreen = null;
  applyAgyRest(rt, 1300);
  assert.equal(rt.agyAsk, null);
  rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 1400);
  applyTermStatus(rt, 'working', 1500);
  assert.equal(rt.agyAsk, null);
});

test('agyAnswerSteps: 현재 커서 기준 방향키 + Enter 키 시퀀스 생성 및 자유 글 거절', () => {
  const ask = agyScreenAsk(parseAgyQuestionDialog(Q_UNNUMBERED), 1000); // selected: 1
  assert.deepEqual(agyAnswerSteps(ask, parseAnswers(ask, ['2'])), [{ keys: ['enter'] }]);
  assert.deepEqual(agyAnswerSteps(ask, parseAnswers(ask, ['3'])), [{ keys: ['down'] }, { keys: ['enter'] }]);
  assert.deepEqual(agyAnswerSteps(ask, parseAnswers(ask, ['1'])), [{ keys: ['up'] }, { keys: ['enter'] }]);
  assert.deepEqual(agyAnswerSteps(ask, parseAnswers(ask, ['3']), 'ko', 0), [{ keys: ['down', 'down'] }, { keys: ['enter'] }]);
  assert.throws(() => agyAnswerSteps(ask, parseAnswers(ask, ['직접 입력'])), { code: 'answer_in_terminal' });
});

test('ChildAsks.answerVerb(AGY): 부모가 방향키+Enter로 답하고, 직전 화면이 신뢰/권한 창으로 바뀌면 키를 보내지 않는다', async () => {
  const store = new Store(path.join(tmp(), 'board.db'));
  try {
    const parent = { sessionId: 'p1', name: 'lead', kind: 'agy', rt: newRuntime({ kind: 'agy', hooked: false }) };
    const child = { sessionId: 'c1', name: 'worker', kind: 'agy', paneId: 'pane-1', rt: newRuntime({ kind: 'agy', hooked: false }) };
    const sessions = new Map([[parent.sessionId, parent], [child.sessionId, child]]);
    const sentKeys = [];
    const notices = [];
    let currentScreen = Q_NUMBERED;
    const b = {
      store, sessions, log: () => {},
      hooked: (s) => (s.kind || 'claude') === 'claude',
      workParentOf: (sid) => (sid === child.sessionId ? parent.sessionId : null),
      branch: { verbs: { target: (_c, name) => (name === 'worker' ? child : null) } },
      queue: { enqueue: (sid, text) => { notices.push({ sid, text }); return { deliveryId: 'd1' }; } },
      adapter: {
        readScreen: async () => currentScreen,
        paneKeys: async (_paneId, keys) => {
          sentKeys.push(keys);
          if (keys.includes('enter')) {
            currentScreen = 'Working...\n> ';
            applyTermStatus(child.rt, 'working', Date.now());
          }
        },
      },
      broadcastSession: () => {},
      summary: (s) => deriveState(s.rt),
    };
    const ca = new ChildAsks(b, { stepMs: 10, settleMs: 600, submitMs: 50 });

    // 1. 일반 선택지 질문 라우팅 및 atrium answer worker 3 → down, down + enter
    applyTermStatus(child.rt, 'blocked', 1000);
    child.rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 1000);
    const route = ca.sync(child);
    assert.ok(route, '부모에게 라우팅됨');
    const res = await ca.answerVerb(parent, { name: 'worker', answers: ['3'] });
    assert.equal(res.answered, true);
    assert.deepEqual(sentKeys, [['down', 'down'], ['enter']], '방향키 2번 후 enter 1번(추가 enter 없음)');

    // 2. 보내기 직전 화면이 신뢰 질문으로 바뀐 경우 → 키를 절대 보내지 않고 not_sent
    sentKeys.length = 0;
    applyTermStatus(child.rt, 'blocked', 2000);
    child.rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 2000);
    currentScreen = TRUST_SCREEN;
    await assert.rejects(() => ca.answerVerb(parent, { name: 'worker', answers: ['1'] }), { code: 'not_sent' });
    assert.equal(sentKeys.length, 0, '신뢰 창에는 키를 하나도 보내지 않는다');
    assert.ok(child.rt.trustScreen, 'trustScreen으로 전환됨');
    assert.equal(child.rt.agyAsk, null);

    // 3. 보내기 직전 화면이 명령 권한 승인 창으로 바뀐 경우 → 키를 절대 보내지 않고 not_sent
    child.rt.trustScreen = null;
    child.rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 3000);
    currentScreen = PERM_CMD_SCREEN;
    await assert.rejects(() => ca.answerVerb(parent, { name: 'worker', answers: ['1'] }), { code: 'not_sent' });
    assert.equal(sentKeys.length, 0, '권한 승인 창에는 키를 하나도 보내지 않는다');

    // 4. 자유 글 거절(answer_in_terminal) 예외 시 r.answeredBy가 남지 않는다
    currentScreen = Q_NUMBERED;
    child.rt.agyAsk = agyScreenAsk(parseAgyQuestionDialog(Q_NUMBERED), 4000);
    ca.sync(child);
    await assert.rejects(() => ca.answerVerb(parent, { name: 'worker', answers: ['자유 글'] }), { code: 'answer_in_terminal' });
    assert.equal(child.rt.askRoute.answeredBy, null, '예외 시 answeredBy를 비운다');
  } finally { store.close(); }
});
