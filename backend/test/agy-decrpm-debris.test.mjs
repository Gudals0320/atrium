// AGY 읽기 모드 등에서 입력 칸에 남은 잘린 DECRPM 터미널 응답 찌꺼기(26;2$y, 7;1$y 등) 회귀 시험.
// - screen.mjs: termReplyNoise·stripInputNoise·isInputNoiseOnly·promptOnScreen
// - sleep.mjs: agyLookOf가 찌꺼기만 있는 칸을 빈 칸으로 본다
// - draft-aside.mjs & delivery.mjs: readDraftBox가 찌꺼기를 떼고 debris를 알린다(sleep_draft 오인 방지),
//   AGY(일반·스티어링)에서 찌꺼기만 있으면 End+Ctrl+U로 비우고(Ctrl+C 금지) 사람 글은 건드리지 않는다
// - read-view.mjs: 기록 앞머리에 DECRPM 찌꺼기가 붙어도 pend()가 1:1(same·alike)·합쳐진 줄(mergedIn)을 매칭해 치운다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { termReplyNoise, stripInputNoise, isInputNoiseOnly, promptOnScreen } from '../src/screen.mjs';
import { readDraftBox, draftMover } from '../src/draft-aside.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { agyLookOf } from '../src/sleep.mjs';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { ReadView } from '../src/read-view.mjs';

const RULE = '─'.repeat(40);
const agyScreen = (box, foot = '  ? for shortcuts') => ['  Antigravity', '', RULE, `> ${box}`, RULE, foot].join('\n');
const claudeScreen = (box) => ['  Claude Code', '', RULE, `❯ ${box}`, RULE, '  Sonnet'].join('\n');
const codexScreen = (box) => ['>_ OpenAI Codex', '', `› ${box}`, '', '  ? for shortcuts'].join('\n');
const omoScreen = (box) => ['  OmO', '', RULE, `❯ ${box}`, RULE, '  (OmO Native)'].join('\n');
const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

test('screen.mjs: termReplyNoise가 잘린 DECRPM 조각을 감지하고 일반 숫자·가격·문장은 오탐하지 않는다', () => {
  for (const s of ['26;2$y', '7;1$y', '2026;2$y', '?7;1$y', '?2026;2$y', '[?2026;2$y', '2004;1$y', '7;1$y26;2$y']) {
    assert.equal(termReplyNoise(s), s, `감지: ${s}`);
    assert.equal(isInputNoiseOnly(s), true, `찌꺼기뿐: ${s}`);
  }
  assert.equal(termReplyNoise('7;1$y 26;2$y'), '7;1$y26;2$y');
  assert.equal(isInputNoiseOnly('  7;1$y  26;2$y  '), true);
  assert.equal(isInputNoiseOnly('[<65;101;61M 7;1$y'), true);

  for (const ok of ['', 'hello world', '$26', '26$', '7;1', '7;1$', '26;2$x', '100;200$y', '12345;1$y', '가격은 7; 1$ yes', '12;34$y']) {
    assert.equal(termReplyNoise(ok), '', `오탐 금지: ${ok}`);
    assert.equal(isInputNoiseOnly(ok), false, `오탐 금지(only): ${ok}`);
  }

  assert.deepEqual(stripInputNoise('7;1$yC:\\Users\\u\\pasted.png'), { text: 'C:\\Users\\u\\pasted.png', noise: '7;1$y', debris: true });
  assert.deepEqual(stripInputNoise('26;2$y아마 대부분의'), { text: '아마 대부분의', noise: '26;2$y', debris: true });
  assert.deepEqual(stripInputNoise('123[<65;101;61M7;1$y'), { text: '123', noise: '[<65;101;61M7;1$y', debris: true });
  assert.deepEqual(stripInputNoise('사람 글'), { text: '사람 글', noise: '', debris: false });

  // promptOnScreen·agyLookOf가 DECRPM 찌꺼기만 있는 칸을 빈 칸으로 본다
  assert.deepEqual(promptOnScreen(agyScreen('7;1$y'), '안녕', 'agy'), { box: 'empty', seen: false, noise: '7;1$y' });
  assert.equal(promptOnScreen(agyScreen('7;1$y안녕'), '안녕', 'agy').box, 'ours');
  assert.equal(promptOnScreen(agyScreen('7;1$y사람 글'), '안녕', 'agy').box, 'other');
  const look = agyLookOf(agyScreen('26;2$y'));
  assert.equal(look.box, 'empty');
  assert.equal(look.clear, true);
});

test('draft-aside.mjs: readDraftBox가 DECRPM 찌꺼기만 있으면 text 빈 문자열과 debris: true를 돌려준다(sleep_draft 오인 방지)', () => {
  const d1 = readDraftBox(agyScreen('26;2$y'), 'agy');
  assert.equal(d1.found, true);
  assert.equal(d1.text, '');
  assert.equal(d1.debris, true);
  assert.equal(d1.rawText, '26;2$y');

  const d2 = readDraftBox(agyScreen('7;1$y26;2$y'), 'agy');
  assert.equal(d2.text, '');
  assert.equal(d2.debris, true);

  const d3 = readDraftBox(agyScreen('7;1$y 사람 초안'), 'agy');
  assert.equal(d3.text, '사람 초안');
  assert.equal(d3.debris, undefined);

  const d4 = readDraftBox(agyScreen(''), 'agy');
  assert.equal(d4.text, '');
  assert.equal(d4.debris, undefined);
});

test('draft-aside.mjs: AGY 입력 칸에 DECRPM 찌꺼기만 있으면 End+Ctrl+U로 비우고(Ctrl+C 금지) clear(debris_cleared)를 돌려준다', async () => {
  let box = '7;1$y';
  const typed = [];
  const mover = draftMover({
    kindOf: () => 'agy',
    read: async () => agyScreen(box),
    type: async (_sid, raw) => {
      typed.push(raw);
      if (raw === '\x1b[F\x15') box = '';
    },
  }, { pollMs: 0, polls: 4, sleep: async () => {} });

  const r = await mover.aside('s1');
  assert.deepEqual(r, { state: 'clear', why: 'debris_cleared' });
  assert.deepEqual(typed, ['\x1b[F\x15'], 'End+Ctrl+U만 보낸다');
  assert.ok(!typed.some((k) => k.includes('\x03')), 'AGY에는 절대 Ctrl+C를 쓰지 않는다');
  assert.equal(box, '');

  // 찌꺼기 비우는 도중 사람이 새 글을 치면 Backspace 폴백을 실행하지 않고 keep(box_changed)로 양보한다
  let raceBox = '7;1$y';
  const raceTyped = [];
  const raceMover = draftMover({
    kindOf: () => 'agy',
    read: async () => agyScreen(raceBox),
    type: async (_sid, raw) => {
      raceTyped.push(raw);
      if (raw === '\x1b[F\x15') raceBox = '방금 친 사람 글';
    },
  }, { pollMs: 0, polls: 2, sleep: async () => {} });
  const rr = await raceMover.aside('s1');
  assert.deepEqual(rr, { state: 'keep', why: 'box_changed', text: '방금 친 사람 글' });
  assert.deepEqual(raceTyped, ['\x1b[F\x15'], 'Backspace 폴백을 누르지 않는다');
});

test('draft-aside.mjs: AGY 입력 칸에 사람 글이 있으면(찌꺼기와 섞여도) 지우지 않고 기존 동작을 유지한다', async () => {
  for (const initial of ['사람이 쓰던 글', '7;1$y 사람이 쓰던 글']) {
    const typed = [];
    const mover = draftMover({
      kindOf: () => 'agy',
      read: async () => agyScreen(initial),
      type: async (_sid, raw) => { typed.push(raw); },
    }, { pollMs: 0, polls: 4, sleep: async () => {} });
    const r = await mover.aside('s1');
    assert.deepEqual(r, { state: 'clear', why: 'kind' }, initial);
    assert.deepEqual(typed, [], `사람 글에 손대지 않는다: ${initial}`);
  }
});

test('draft-aside.mjs: 다른 하네스(claude·codex·omo)도 찌꺼기만 있으면 비우고 debris_cleared를 돌려준다', async () => {
  for (const [kind, render] of [['claude', claudeScreen], ['codex', codexScreen], ['omo', omoScreen]]) {
    let box = '26;2$y';
    const typed = [];
    const mover = draftMover({
      kindOf: () => kind,
      read: async () => render(box),
      type: async (_sid, raw) => {
        typed.push(raw);
        if (kind === 'omo' ? raw === '\x03' : raw.startsWith('\x1b[F\x7f')) box = '';
      },
    }, { pollMs: 0, polls: 4, sleep: async () => {} });
    const r = await mover.aside('s1');
    assert.deepEqual(r, { state: 'clear', why: 'debris_cleared' }, kind);
    assert.equal(box, '', kind);
    if (kind !== 'omo') assert.ok(!typed.some((k) => k.includes('\x03')), `${kind} 찌꺼기 비우기에 Ctrl+C를 쓰지 않는다`);
  }
});

test('delivery.mjs: AGY 일반 전송과 일하는 중 스티어링(typeNow) 모두 DECRPM 찌꺼기를 비운 뒤 깨끗하게 보낸다', async () => {
  const fakeStore = () => ({ rows: new Map(), activeDeliveries: () => [], insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { const r = this.rows.get(id) || {}; Object.assign(r, p); }, getDelivery(id) { return this.rows.get(id) || null; } });
  const cfg = { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000, typeCheckMs: 0 };

  // 1) 일반 전송
  let box = '26;2$y';
  const order = [];
  const drafts = draftMover({
    kindOf: () => 'agy',
    read: async () => agyScreen(box),
    type: async (_sid, raw) => { order.push(['type', raw]); if (raw === '\x1b[F\x15') box = ''; },
  }, { pollMs: 0, polls: 4, sleep: async () => {} });
  const q1 = new DeliveryQueue({
    store: fakeStore(), cfg, drafts,
    view: () => ({ kind: 'agy', state: 'ready', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0 }),
    send: async (_sid, text) => { order.push(['send', box, text]); },
  });
  q1.enqueue('s1', '정상 메시지');
  await tick();
  assert.deepEqual(order, [['type', '\x1b[F\x15'], ['send', '', '정상 메시지']]);

  // 2) 일하는 중 스티어링(typeNow)
  box = '7;1$y';
  const order2 = [];
  const drafts2 = draftMover({
    kindOf: () => 'agy',
    read: async () => agyScreen(box, '  esc to cancel'),
    type: async (_sid, raw) => { order2.push(['type', raw]); if (raw === '\x1b[F\x15') box = ''; },
  }, { pollMs: 0, polls: 4, sleep: async () => {} });
  const q2 = new DeliveryQueue({
    store: fakeStore(), cfg, drafts: drafts2,
    view: () => ({ kind: 'agy', state: 'working', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0 }),
    inspect: async (_sid, text) => promptOnScreen(agyScreen(box, '  esc to cancel'), text, 'agy'),
    send: async (_sid, text) => { order2.push(['send', box, text]); },
  });
  q2.enqueue('s1', '스티어링 메시지', { typeNow: true });
  await tick();
  assert.deepEqual(order2, [['type', '\x1b[F\x15'], ['send', '', '스티어링 메시지']]);
});

test('read-view.mjs: 기록 앞머리에 DECRPM 찌꺼기가 붙어도 pend()가 원문 전달을 매칭해 들어감 말풍선을 제거한다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readdecrpm-'));
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map();
  b.log = () => {};
  b.features = null;
  const s = { sessionId: 'id-w', name: 'w', cwd: 'C:/t/a', kind: 'claude', origin: 'board', agentName: 'w', workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: 1, permissionMode: 'default', settingsPath: '', hookToken: '' };
  s.rt.transcriptPath = path.join(dir, 'w.jsonl');
  b.sessions.set(s.sessionId, s);
  b.store.insertSession({ ...s, runtime: s.rt });
  const send = (id, text, at) => {
    b.store.insertDelivery({ deliveryId: id, sessionId: 'id-w', text, status: 'queued', createdAt: at, origin: 'human' });
    b.store.updateDelivery(id, { status: 'confirmed', reason: null, sentAt: at + 50, confirmedAt: at + 100 });
  };
  const user = (at, text) => fs.appendFileSync(s.rt.transcriptPath, JSON.stringify({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } }) + '\n');
  const rv = new ReadView(b);
  const t = Date.now() - 5000;

  // 1) 일반 한글 메시지 + 26;2$y
  send('d1', '아마 대부분의 문제는 여기서 생긴다', t);
  user(t + 80, '26;2$y아마 대부분의 문제는 여기서 생긴다');
  // 2) 붙여넣은 이미지 경로 + 7;1$y
  send('d2', 'C:\\Users\\u\\pasted.png', t + 200);
  user(t + 280, '7;1$yC:\\Users\\u\\pasted.png');
  // 3) alike(그림 경로 → [Image #1]) + 7;1$y
  send('d3', '이 화면 봐 줘 C:\\Users\\u\\shot.png', t + 400);
  user(t + 480, '7;1$y이 화면 봐 줘 [Image #1]');
  // 4) mergedIn(연속 스티어링 합쳐진 줄) + 앞머리 DECRPM
  send('d4', '첫째 지시', t + 600);
  send('d5', '둘째 지시', t + 620);
  user(t + 700, '26;2$y첫째 지시\n7;1$y둘째 지시');

  const r = await rv.read({ session: 'w' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pend, [], '오염된 기록 메시지라도 모두 매칭되어 pend가 비어야 한다');
  const dids = r.messages.filter((m) => m.role === 'user').map((m) => m.did || null);
  assert.deepEqual(dids.slice(0, 3), ['d1', 'd2', 'd3']);
});
