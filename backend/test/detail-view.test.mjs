// Claude Code 자세히 보기(Ctrl+O): 그 화면에 넣은 글은 사라지므로 판이 먼저 닫고 넣는다. 화면 꼴은 2.1.358 실측(폭 55칸)
import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeDetailView } from '../src/screen.mjs';
import { Backend } from '../src/backend.mjs';
import { keyChain } from '../src/keys.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';

const RULE = '─'.repeat(55);
const VIEW = ['❯ Read LONG.md', '', '● Read(LONG.md)', '  ⎿  Read 80 lines', '● first done', '', RULE, '  Showing detailed transcript · ctrl+o to toggl…verbose', ''].join('\n');
const BOX = ['● first done', '', RULE, '❯ ', RULE, '  Haiku 5.5 (medium) | Usage', '  ⏸ manual mode on'].join('\n');

test('claudeDetailView: 맨 아래 표지만 본다. 입력 칸이 있거나 대화 속 글이면 아니다', () => {
  assert.equal(claudeDetailView(VIEW), true);
  assert.equal(claudeDetailView([RULE, '  working · Showing detailed transcript · ctrl+o to to…'].join('\n')), true, '일하는 중');
  assert.equal(claudeDetailView(BOX), false);
  assert.equal(claudeDetailView(['  Showing detailed transcript · ctrl+o to toggle', BOX].join('\n')), false);
  assert.equal(claudeDetailView([RULE, '  Showing detailed transcript · ctrl+o to toggle', BOX].join('\n')), false);
  assert.equal(claudeDetailView(''), false); assert.equal(claudeDetailView(null), false);
});

const board = (screens) => { const keys = []; let i = 0; return { keys, b: { keyChain: keyChain(), log() {}, adapter: { readScreen: async () => screens[Math.min(i++, screens.length - 1)], paneKeys: async (p, k) => { keys.push(...k); } } } }; };
const close = (b) => Backend.prototype.closeDetailView.call(b, { sessionId: 's', paneId: 'p', name: 'a' });
test('closeDetailView: 열려 있을 때만 Ctrl+O를 한 번 누르고 닫힌 것을 본다', async () => {
  const a = board([BOX]); assert.equal(await close(a.b), true); assert.deepEqual(a.keys, [], '닫힌 화면에는 누르지 않는다');
  const c = board([VIEW, VIEW, BOX]); assert.equal(await close(c.b), true); assert.deepEqual(c.keys, ['ctrl+o']);
  const d = board([VIEW]); assert.equal(await close(d.b), false, '닫히지 않으면 거짓(글은 기다린다)'); assert.deepEqual(d.keys, ['ctrl+o'], '두 번 누르지 않는다');
});

test('바로 넣기는 입력 칸을 보기 전에 자세히 보기를 닫는다', async () => {
  const log = [];
  const store = { activeDeliveries: () => [], insertDelivery() {}, updateDelivery() {}, getDelivery: () => null };
  const v = { state: 'working', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, kind: 'claude', hooked: true };
  const q = new DeliveryQueue({ store, cfg: { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000 }, view: () => v, send: async () => { log.push('send'); }, inspect: async () => { log.push('look'); return { box: 'empty', seen: false }; }, leaveView: async () => { log.push('leave'); } });
  q.enqueue('s', '지금 넣을 글', { typeNow: true });
  q.pump(); for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(log.slice(0, 3), ['leave', 'look', 'send']);
});
