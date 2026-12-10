// P442 시험: Claude Code 로컬 슬래시 명령(/autocompact 400k, /effort xhigh, /model …)은 UserPromptSubmit hook이 오지 않는다.
// 보낸 뒤 화면으로 빨리 한 번 확인하고(입력 칸이 비면 'command', 고르기·설정 창이면 'command_dialog') 뒤 글을 묶지 않으며, 슬래시 명령은 절대 다시 보내지 않는다.
// 보내기 직전에 고르기·설정 창(잰 표지)이 떠 있으면 뒤 글은 'dialog_open'으로 기다리고 닫히면 간다. 표지 없이 입력 칸만 못 읽은 화면은 지금처럼 보낸다.
// 화면 꼴은 개발용 판 실측(Claude Code 2.1.335, experiments/p442/round-1)에서 옮겼다
import test from 'node:test';
import assert from 'node:assert/strict';
import { DeliveryQueue, isSlashCommand } from '../src/delivery.mjs';
import { claudeDialog, promptOnScreen } from '../src/screen.mjs';

const cfg = { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000, submitRetryMs: 6000, submitEnterMs: 3000, submitRetries: 2 };
const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fakeStore = () => ({ rows: new Map(), activeDeliveries: () => [], insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { const r = this.rows.get(id) || {}; Object.assign(r, { status: p.status, reason: p.reason ?? null }); this.rows.set(id, r); }, getDelivery(id) { return this.rows.get(id) || null; } });
const RULE = '─'.repeat(80);
const boxScreen = (box = '', above = []) => [...above, RULE, `❯ ${box}`, RULE, '  Opus 5.5 (xhigh) | Usage 1W 15%', '  ⏸ manual mode on'].join('\n');
// 실측: 인자 없는 /model 고르기 창(입력 칸이 사라진다)
const MODEL_PICKER = ['  Select model', '    1.  Default (recommended)  Opus 5.5 · Best for everyday, complex tasks', '    2.  Opus 5.5               For complex work and everyday tasks', '  ❯ 5.  Haiku 5.5 ✔            Fastest for quick answers', '    ▸   More models', '  ◐ Medium effort (default) ←/→ to adjust', '  s to use this session only · Enter to save · Esc to cancel'].join('\n');
// 실측: /cost(이 판에서는 설정 창의 Usage 탭)
const USAGE_TAB = [RULE, '  Settings  Status   Config   Usage   Stats', '', '  Current week (all models)', '  ██                                                 4% used', '  Usage credits are off · /usage-credits to turn them on', '  ←/→ to switch · d to show day · w to show week · Esc to close'].join('\n');
const SETTINGS_TOP = [RULE, '  Settings  Status   Config   Usage   Stats', '', '  Model: claude-opus-5-5', '  Auto-compact: on', '  …'].join('\n');
const ASK = 'Reply with exactly one line: PONG and nothing else.';

function rig(t, { look = () => ({ box: 'empty', seen: true }), view = {}, dialog = null, opts = {} } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const log = { sent: [], enter: 0, inspect: 0, recover: [], events: [], dialog: [], notSubmitted: 0 };
  const v = { state: 'ready', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, kind: 'claude', hooked: true, ...view };
  const store = fakeStore();
  const q = new DeliveryQueue({
    store, cfg: { ...cfg, ...opts }, view: () => v,
    send: async (sid, text) => { log.sent.push(text); },
    inspect: async () => { log.inspect++; return look(); },
    pressEnter: async () => { log.enter++; },
    ...(dialog ? { dialogOpen: async () => dialog() } : {}),
  });
  q.on('delivery', (d) => log.events.push(`${d.deliveryId}:${d.status}${d.reason ? `(${d.reason})` : ''}`));
  q.on('recover', (r) => log.recover.push(r.action));
  q.on('dialog', (r) => log.dialog.push(r.phase));
  q.on('not_submitted', () => log.notSubmitted++);
  const step = async (ms) => { t.mock.timers.tick(ms); q.pump(); await tick(); };
  const run = async (ms, every = 250) => { for (let x = 0; x < ms; x += every) await step(every); };
  return { q, log, v, store, step, run };
}

test('P442 isSlashCommand: 한 줄 슬래시 명령만(인자·플러그인 이름 포함). 경로·여러 줄·글 가운데 슬래시는 아니다', () => {
  for (const s of ['/autocompact 400k', '/effort xhigh', '/model', '/cost', '/compact', '  /config  ', '/gudals:doi-get 10.1/x', '/p442-echo', '/auto-compact 400k']) assert.equal(isSlashCommand(s), true, s);
  for (const s of ['', 'hello /model', '/c/Users/x', 'C:/x', '/model\nand more', '/ 3', '//x', '/1abc', 'please run /compact']) assert.equal(isSlashCommand(s), false, s);
});

test('P442 claudeDialog: 잰 표지(Enter to save·Esc to cancel·Esc to close·설정 탭 줄)가 있고 입력 칸이 없을 때만 창이다', () => {
  assert.equal(claudeDialog(MODEL_PICKER), 'enter_to_save');
  assert.equal(claudeDialog(USAGE_TAB), 'esc_to_close');
  assert.equal(claudeDialog(SETTINGS_TOP), 'settings_tabs');
  assert.equal(claudeDialog(boxScreen('')), null, '입력 칸이 보이면 창이 아니다');
  assert.equal(claudeDialog(boxScreen('', ['  Enter to save · Esc to cancel'])), null, '대화 속 글에 표지가 있어도 입력 칸이 보이면 창이 아니다');
  assert.equal(promptOnScreen(MODEL_PICKER, '/model').box, 'unknown', '창이 뜨면 입력 칸을 못 읽는다(실측 box unknown)');
});

test('P442 불변식: 표지 없이 입력 칸만 못 읽은 화면은 창(dialog_open)이 아니다. 뒤 글은 지금처럼 보낸다', async (t) => {
  const blank = ['✻ Compacting conversation…', '', '  (no input box drawn yet)'].join('\n');
  assert.equal(claudeDialog(blank), null);
  assert.equal(claudeDialog(''), null);
  const { q, log, run } = rig(t, { look: () => ({ box: 'unknown', seen: false }), dialog: () => claudeDialog(blank) });
  const d = q.enqueue('s', ASK);
  await run(500);
  assert.deepEqual(log.sent, [ASK], '보냈다');
  assert.notEqual(d.reason, 'dialog_open');
  assert.deepEqual(log.dialog, []);
});

test('P442 사람 보고: /autocompact 400k 뒤 입력 칸이 비면 1초 남짓에 confirmed(command)이고 뒤 글이 곧 들어간다(고치기 전 34초 묶임)', async (t) => {
  const { q, log, run } = rig(t);
  const cmd = q.enqueue('s', '/autocompact 400k');
  const next = q.enqueue('s', ASK);
  await run(250);
  assert.equal(cmd.status, 'sent');
  assert.equal(next.status, 'queued', '확인 전에는 뒤 글이 기다린다');
  await run(1500);
  assert.equal(cmd.status, 'confirmed'); assert.equal(cmd.reason, 'command');
  assert.ok(cmd.confirmedAt - cmd.sentAt <= 2000, `확인까지 ${cmd.confirmedAt - cmd.sentAt}ms`);
  await run(500);
  assert.deepEqual(log.sent, ['/autocompact 400k', ASK], '명령은 한 번, 뒤 글이 들어갔다');
  assert.equal(next.status, 'sent');
  assert.equal(log.enter, 0);
});

test('P442 슬래시 명령은 절대 다시 보내지 않는다: 입력 칸을 끝내 못 읽으면 8초에 unconfirmed(command_unseen), 다른 글이면 input_box_other', async (t) => {
  {
    const { q, log, run } = rig(t, { look: () => ({ box: 'unknown', seen: false }) });
    const cmd = q.enqueue('s', '/effort xhigh');
    const next = q.enqueue('s', ASK);
    await run(7000);
    assert.equal(cmd.status, 'sent');
    await run(2000);
    assert.equal(cmd.status, 'unconfirmed'); assert.equal(cmd.reason, 'command_unseen');
    await run(500);
    assert.equal(next.status, 'sent', '뒤 글은 묶이지 않는다(8초 남짓에 들어감)');
    await run(60000);
    assert.equal(log.sent.filter((x) => x === '/effort xhigh').length, 1, '다시 보내지 않았다');
    assert.equal(log.enter, 0);
    assert.deepEqual(log.sent, ['/effort xhigh', ASK]);
    t.mock.timers.reset();
  }
  {
    const { q, log, run } = rig(t, { look: () => ({ box: 'other', seen: false, peek: 'half typed' }) });
    const cmd = q.enqueue('s', '/effort xhigh');
    await run(10000);
    assert.equal(cmd.status, 'unconfirmed'); assert.equal(cmd.reason, 'input_box_other');
    assert.equal(log.notSubmitted, 1);
    assert.deepEqual(log.sent, ['/effort xhigh']);
  }
});

test('P442 입력 칸이 비어 있고 보낸 글이 안 보여도(seen 없음) 슬래시 명령은 다시 보내지 않고 command로 확인한다', async (t) => {
  const { q, log, run } = rig(t, { look: () => ({ box: 'empty', seen: false }) });
  const cmd = q.enqueue('s', '/autocompact 400k');
  await run(20000);
  assert.equal(cmd.reason, 'command');
  assert.deepEqual(log.sent, ['/autocompact 400k']);
  assert.ok(!log.recover.includes('resend'));
});

test('P442 입력 칸에 명령이 남았으면 Enter 한 번만(다시 보내기 없음)', async (t) => {
  let box = 'ours';
  const { q, log, run } = rig(t, { look: () => ({ box, seen: false }) });
  const cmd = q.enqueue('s', '/effort high');
  await run(1500);
  assert.equal(log.enter, 1);
  await run(1500);
  assert.equal(log.enter, 1, 'Enter는 한 번');
  box = 'empty';
  await run(1500);
  assert.equal(cmd.reason, 'command');
  assert.deepEqual(log.sent, ['/effort high']);
});

test('P442 명령이 고르기 창을 열면 command_dialog로 확인하고, 뒤 글은 dialog_open으로 기다리다 Esc로 닫히면 간다', async (t) => {
  let screen = MODEL_PICKER;
  const look = () => { const r = promptOnScreen(screen, '/model'); if (r.box === 'unknown') r.dialog = claudeDialog(screen); return r; };
  const { q, log, run } = rig(t, { look, dialog: () => claudeDialog(screen) });
  const cmd = q.enqueue('s', '/model');
  // 명령 자체는 창이 뜨기 전에 보내진다(보낼 때는 입력 칸)
  screen = boxScreen('');
  await run(250);
  screen = MODEL_PICKER;
  const next = q.enqueue('s', ASK);
  await run(1500);
  assert.equal(cmd.status, 'confirmed'); assert.equal(cmd.reason, 'command_dialog');
  await run(5000);
  assert.equal(next.status, 'queued'); assert.equal(next.reason, 'dialog_open', '창에 글을 넣지 않는다');
  assert.deepEqual(log.sent, ['/model']);
  assert.deepEqual(log.dialog, ['open']);
  const evN = log.events.length;
  await run(5000);
  assert.ok(log.events.length - evN <= 0, '기다리는 동안 이벤트를 다시 쓰지 않는다');
  screen = boxScreen(''); // 사람이 Esc로 닫았다
  await run(1500);
  assert.equal(next.status, 'sent');
  assert.deepEqual(log.sent, ['/model', ASK]);
  assert.deepEqual(log.dialog, ['open', 'closed']);
});

test('P442 사람이 터미널에서 연 창도 막는다(슬래시 명령이 아닌 보통 글). 15분이 지나면 지금처럼 시간 초과', async (t) => {
  const { q, log, run } = rig(t, { dialog: () => claudeDialog(USAGE_TAB), opts: { deliveryMaxWaitMs: 60000 } });
  const d = q.enqueue('s', ASK);
  await run(3000, 500);
  assert.equal(d.reason, 'dialog_open');
  assert.deepEqual(log.sent, []);
  await run(60000, 1000);
  assert.equal(d.status, 'failed'); assert.match(d.reason, /dialog_open/);
});

test('P442 hook이 이긴다: 스킬처럼 프롬프트로 펼쳐지는 명령은 UserPromptSubmit으로 확인(이유 없음). 화면 확인 뒤 늦게 온 hook은 올리고 뒤 글의 mismatch로 치지 않는다', async (t) => {
  {
    const { q, log, run } = rig(t);
    const cmd = q.enqueue('s', '/p442-echo');
    await run(250);
    q.onUserPromptSubmit('s', '/p442-echo');
    await run(2000);
    assert.equal(cmd.status, 'confirmed'); assert.equal(cmd.reason, null, 'hook 확인');
    assert.equal(log.inspect, 0, '화면을 볼 필요도 없었다');
    t.mock.timers.reset();
  }
  {
    const { q, store, run } = rig(t, { view: { state: 'ready' } });
    const cmd = q.enqueue('s', '/p442-echo');
    const next = q.enqueue('s', ASK);
    await run(1500);
    assert.equal(cmd.reason, 'command');
    await run(250);
    assert.equal(next.status, 'sent');
    q.onUserPromptSubmit('s', '/p442-echo'); // 늦게 온 명령의 hook
    assert.equal(cmd.reason, null, 'hook 확인으로 올렸다');
    assert.equal(store.rows.get(cmd.deliveryId).reason, null);
    assert.ok(!next.mismatchSeen, '뒤 전달의 다른 글로 치지 않는다');
    q.onUserPromptSubmit('s', ASK);
    assert.equal(next.status, 'confirmed'); assert.equal(next.reason, null);
  }
});

test('P442 일하는 상태로 바뀌어도(/compact) 슬래시 확인은 막지 않는다. 뒤 글은 턴이 끝날 때까지 working으로 기다린다', async (t) => {
  const { q, v, run } = rig(t);
  const cmd = q.enqueue('s', '/compact');
  const next = q.enqueue('s', ASK);
  await run(250);
  v.state = 'working';
  await run(1500);
  assert.equal(cmd.reason, 'command');
  await run(500);
  assert.equal(next.status, 'queued'); assert.equal(next.reason, 'working');
  v.state = 'ready';
  await run(500);
  assert.equal(next.status, 'sent');
});

test('P442 보통 글의 손쓰기는 그대로: 빈 입력 칸이 이어지면 P79 다시 보내기 한 번', async (t) => {
  const { q, log, run } = rig(t, { look: () => ({ box: 'empty', seen: false }) });
  const d = q.enqueue('s', ASK);
  await run(20000, 500);
  assert.equal(log.sent.filter((x) => x === ASK).length, 2, '보통 글은 지금처럼 한 번 다시 보낸다');
  assert.ok(log.recover.includes('resend'));
  assert.notEqual(d.reason, 'command');
});

test('P442 Codex·OmO 등 다른 종류의 슬래시 글은 이 길을 타지 않는다(지금 길 그대로)', async (t) => {
  const { q, log, run } = rig(t, { view: { kind: 'codex', hooked: false }, look: () => ({ box: 'empty', seen: false, noResend: true }) });
  const d = q.enqueue('s', '/model');
  await run(2000);
  assert.equal(d.slash, false);
  assert.notEqual(d.reason, 'command');
  assert.deepEqual(log.sent, ['/model']);
});
