// 읽기 화면의 멈추기(session.stopTurn): 일하는 동안만, 질문이 없고 입력 칸이 보일 때만 Esc 한 번을 보낸다
import test from 'node:test';
import assert from 'node:assert/strict';
import { StopTurn, STOP_KINDS, STOP_AGAIN_MS, boxShown, whyNot } from '../src/stop-turn.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { STOP_KINDS as APP_KINDS } from '../../app/src/renderer/lib/read-view.js';

const RULE = '─'.repeat(80);
const BOX = `● 일하는 중\n\n✽ Processing… (3s)\n\n${RULE}\n❯ \n${RULE}\n  Haiku · esc to interrupt`;
const ASK = `● Bash(rm x)\n\n${RULE}\n Bash command\n\n   rm x\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel · Tab to amend`;
function board({ kind = 'claude', status = 'working', screen = BOX, ...more } = {}) {
  const rt = newRuntime(); applyTermStatus(rt, status); if (status === 'working') rt.turn = { startedAt: 100, endedAt: null };
  const s = { sessionId: 's1', name: 's1', kind, paneId: 'p1', rt, ...more }, sent = [], b = {
    s, sent, screen, reads: 0, resolve: () => s, requireTerminal() {},
    adapter: { readScreen: async () => { b.reads++; if (b.onRead) b.onRead(); return b.screen; } },
    sendKeysTo: async (p, c, { guard }) => { if (!(await guard())) return { sent: false }; if (b.fail) throw new Error('pane'); sent.push([p.keys.join('+'), c]); return { sent: true }; },
    deliveryView: () => ({ bgOnly: !!b.bg }),
  };
  let now = 1000; const st = new StopTurn(b, { now: () => now });
  return { b, s, sent, stop: () => st.stop({ session: 's1' }, 'me'), tick: (n) => { now += n; } };
}

test('일하는 동안 입력 칸이 보이면 Esc를 한 번 보낸다(부른 쪽을 함께 넘긴다)', async () => {
  const x = board();
  assert.deepEqual(await x.stop(), { sent: true }); assert.deepEqual(x.sent, [['esc', 'me']]);
});
test('쉬는 세션, 잠든 세션, SDK, 모르는 종류에는 보내지 않는다. 화면도 읽지 않는다', async () => {
  for (const [o, why] of [[{ status: 'idle' }, 'not_working'], [{ paneId: null }, 'unsupported'], [{ billing: 'sdk' }, 'unsupported'], [{ kind: 'dsh' }, 'unsupported'], [{ kind: 'shell' }, 'unsupported']]) {
    const x = board(o); assert.deepEqual(await x.stop(), { sent: false, reason: why }, JSON.stringify(o)); assert.equal(x.sent.length + x.b.reads, 0);
  }
});
test('질문이 떠 있으면 보내지 않는다: 판이 아는 질문, 막힌 화면, 답을 넣는 중', async () => {
  let x = board(); x.s.rt.pendingAsk = { kind: 'permission', tool: 'Bash' }; assert.equal((await x.stop()).reason, 'asking');
  x = board({ status: 'blocked' }); assert.equal((await x.stop()).reason, 'asking');
  x = board(); x.s.answering = true; assert.equal((await x.stop()).reason, 'asking');
});
test('기록에서 읽은 질문(OmO)이 열려 있으면 보내지 않고, 턴은 끝나고 뒤 일만 돌면 그렇다고 답한다', async () => {
  let x = board({ kind: 'omo' }); x.s.rt.recordAsk = { kind: 'question' }; assert.equal((await x.stop()).reason, 'asking');
  x = board(); x.b.bg = true; assert.equal((await x.stop()).reason, 'background'); assert.equal(x.sent.length + x.b.reads, 0);
});
test('판이 아직 모르는 질문도 화면에서 막는다. 화면을 못 읽어도 보내지 않는다. 막힌 뒤에는 바로 다시 누를 수 있다', async () => {
  const x = board({ screen: ASK });
  assert.deepEqual(await x.stop(), { sent: false, reason: 'screen' });
  x.b.screen = ''; assert.equal((await x.stop()).reason, 'screen'); assert.equal(x.sent.length, 0);
  x.b.screen = BOX; assert.deepEqual(await x.stop(), { sent: true });
});
test('화면을 읽는 사이에 턴이 끝나거나 질문이 뜨면 보내지 않는다', async () => {
  let x = board(); x.b.onRead = () => applyTermStatus(x.s.rt, 'idle'); assert.equal((await x.stop()).reason, 'not_working'); assert.equal(x.sent.length, 0);
  x = board(); x.b.onRead = () => { x.s.rt.pendingAsk = { kind: 'question' }; }; assert.equal((await x.stop()).reason, 'asking'); assert.equal(x.sent.length, 0);
});
test('같은 턴에 겹쳐 누르면 한 번만 보내고, 시간이 지나거나 새 턴이면 다시 보낸다', async () => {
  const x = board();
  const r = await Promise.all([x.stop(), x.stop()]); assert.deepEqual(r.map((y) => y.sent), [true, false]); assert.equal(r[1].reason, 'again');
  x.tick(STOP_AGAIN_MS + 1); assert.equal((await x.stop()).sent, true);
  x.s.rt.turn = { startedAt: 200, endedAt: null }; assert.equal((await x.stop()).sent, true); assert.equal(x.sent.length, 3);
});
test('키를 보내지 못하면 오류를 알리고 다시 누를 수 있다', async () => {
  const x = board(); x.b.fail = true; await assert.rejects(x.stop(), /pane/); x.b.fail = false; assert.equal((await x.stop()).sent, true);
});
test('종류 목록은 창과 같고, 종류마다 입력 칸을 읽을 줄 안다', () => {
  assert.deepEqual(STOP_KINDS, APP_KINDS);
  assert.ok(boxShown('claude', BOX)); assert.ok(!boxShown('claude', ASK)); assert.ok(!boxShown('dsh', BOX));
  assert.ok(boxShown('codex', '• Working (3s • esc to interrupt)\n\n› Ask Codex to do anything\n\n  gpt-6')); assert.ok(!boxShown('codex', '  1. Yes\n  2. No'));
  assert.ok(!boxShown('codex', '  Allow Codex to run this?\n\n› 1. Yes, proceed (y)\n  2. No (esc)\n\n  Press enter to confirm or esc to cancel')); assert.ok(!boxShown('codex', '› 1. Trust and continue\n  2. Quit')); // 고르는 줄도 "› "다
  assert.ok(!boxShown('pi', `${RULE}\n\n${RULE}\n enter to select · esc to cancel`));
  assert.ok(boxShown('pi', `${RULE}\n\n${RULE}\n ~/x`)); assert.ok(boxShown('omo', `── • Running eval (10s • esc to interrupt) ${'─'.repeat(30)}\n❯\n${RULE}\n ~/x`));
  assert.ok(boxShown('agy', `${RULE}\n>\n${RULE}\n esc to cancel`)); assert.ok(!boxShown('agy', `Run this command?\n> Yes, allow tool call\n${RULE}\n>\n${RULE}`));
  assert.equal(whyNot(board().s), null);
});
