// P445 시험: Claude Code에 판 전달로 보낸 "!" 셸 명령(!echo hi, !git status …)은 셸 모드로 돌아 UserPromptSubmit hook이 오지 않는다.
// 고치기 전에는 P79 손쓰기가 빈 입력 칸을 보고 다시 보내 모든 "!" 명령이 두 번 돌았고(개발용 판 실측 2026-12-03, experiments/p445/round-1), 뒤 글이 13~44초 묶였다.
// 고친 뒤: P442 슬래시 길로 보내 세션 기록의 <bash-input> 줄(이 전달을 넣기 시작한 뒤에 쓰인 같은 명령)로 1초 남짓에 'shell'로 확인하고,
// 못 보면 화면(빈 입력 칸 'command', 셸 모드 입력 칸에 남은 명령은 Enter 한 번), 8초에 'command_unseen'. 어느 길로도 "!" 글은 두 번 넣지 않는다(불변식).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DeliveryQueue, isBangCommand, bangBody, bashBoxIsOurs, STEER_WHYS } from '../src/delivery.mjs';
import { bashInputOf, bashInputSeen } from '../src/transcript.mjs';
import { claudeBashBox, claudeInputBox, promptOnScreen } from '../src/screen.mjs';
import { TEXTS as CHILD } from '../src/texts/child.mjs';

const cfg = { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000, submitRetryMs: 6000, submitEnterMs: 3000, submitRetries: 2 };
const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fakeStore = (active = []) => ({ rows: new Map(), activeDeliveries: () => active, insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { const r = this.rows.get(id) || {}; Object.assign(r, { status: p.status, reason: p.reason ?? null }); this.rows.set(id, r); }, getDelivery(id) { return this.rows.get(id) || null; } });
const RULE = '─'.repeat(80);
// 실측 화면(Claude Code 2.1.x, haiku): 셸 모드 입력 칸은 첫 줄이 "!"다
const BASH_BOX = ['✻ Worked for 1s · done', RULE, '! sleep 15 && echo done', RULE, '  Haiku 5.5 (medium) | Cost $0.011', '  ! for shell mode'].join('\n');
const EMPTY_BOX = ['  ⎿  hi', RULE, '❯', RULE, '  Haiku 5.5 (medium) | Cost $0.000', '  ⏸ manual mode on · esc to interrupt'].join('\n');
const ASK = 'Reply with exactly one line: PONG and nothing else.';

// 가짜 세션 기록: 넣기(send)가 시작된 뒤 recordDelayMs에 <bash-input> 줄이 생긴다(실측 0.24~0.54초). lines는 미리 있던 줄
function rig(t, { look = () => ({ box: 'empty', seen: true }), view = {}, dialog = null, record = true, recordDelayMs = 300, lines = [], active = [], opts = {}, send = null } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const log = { sent: [], enter: 0, inspect: 0, recover: [], events: [], notSubmitted: 0, steer: [], tx: [...lines] };
  const v = { state: 'ready', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, kind: 'claude', hooked: true, ...view };
  const store = fakeStore(active);
  const q = new DeliveryQueue({
    store, cfg: { ...cfg, ...opts }, view: () => v,
    send: send || (async (sid, text) => { log.sent.push(text); if (isBangCommand(text) && record) log.tx.push({ at: Date.now() + recordDelayMs, cmd: bangBody(text) }); }),
    inspect: async () => { log.inspect++; return look(); },
    pressEnter: async () => { log.enter++; },
    ...(dialog ? { dialogOpen: async () => dialog() } : {}),
    bashSeen: (sid, text, since) => log.tx.some((x) => x.at >= since && x.at <= Date.now() && x.cmd === bangBody(text)),
  });
  q.on('delivery', (d) => log.events.push(`${d.deliveryId}:${d.status}${d.reason ? `(${d.reason})` : ''}`));
  q.on('recover', (r) => log.recover.push(r.action));
  q.on('not_submitted', () => log.notSubmitted++);
  q.on('steer_blocked', (r) => log.steer.push(r.why));
  const step = async (ms) => { t.mock.timers.tick(ms); q.pump(); await tick(); };
  const run = async (ms, every = 250) => { for (let x = 0; x < ms; x += every) await step(every); };
  return { q, log, v, store, step, run };
}
const pastes = (log, text) => log.sent.filter((x) => x === text).length;

test('P445 isBangCommand: 맨 앞 "!" 뒤에 명령이 있는 글(여러 줄 포함). 앞 빈칸·"!"만·글 가운데 "!"는 아니다', () => {
  for (const s of ['!echo hi', '!git status', '!sleep 15 && echo done', '!echo one\necho two', '! ls', '!ls /no/such/dir']) assert.equal(isBangCommand(s), true, s);
  for (const s of ['', '!', '!   ', ' !echo hi', 'hello !echo', 'Important!', '/model']) assert.equal(isBangCommand(s), false, s);
  assert.equal(bangBody('!echo one\r\necho two\n'), 'echo one\necho two');
  assert.equal(bangBody('! ls'), 'ls');
  assert.ok(STEER_WHYS.includes('shell_command'));
});

test('P445 기록 줄: <bash-input>만 셸 명령으로 읽고, bashInputSeen은 since 뒤에 쓰인 같은 명령의 user 줄만 친다', () => {
  assert.equal(bashInputOf('<bash-input>echo one\necho two</bash-input>'), 'echo one\necho two');
  assert.equal(bashInputOf('<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>'), null);
  assert.equal(bashInputOf('echo hi'), null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-run-p445-'));
  try {
    const f = path.join(dir, 's.jsonl');
    const row = (at, content, type = 'user') => JSON.stringify({ type, timestamp: new Date(at).toISOString(), message: { role: type, content } });
    fs.writeFileSync(f, [row(1000, '<bash-input>echo hi</bash-input>'), row(1100, '<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>'), row(5000, [{ type: 'text', text: '<bash-input>git status</bash-input>' }]), row(6000, '<bash-input>echo hi</bash-input>', 'assistant'), '{broken'].join('\n') + '\n');
    assert.equal(bashInputSeen(f, 'echo hi', 900), true);
    assert.equal(bashInputSeen(f, 'echo hi', 2000), false, '앞서 같은 명령을 돌린 줄(since 앞)은 치지 않는다');
    assert.equal(bashInputSeen(f, 'git status', 4000), true, '내용이 배열이어도');
    assert.equal(bashInputSeen(f, 'git status', 5001), false);
    assert.equal(bashInputSeen(f, 'ls', 0), false);
    assert.equal(bashInputSeen(path.join(dir, 'none.jsonl'), 'echo hi', 0), false, '기록이 없으면 false');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P445 셸 모드 입력 칸: 첫 줄이 "!"인 칸만 읽고(claudeInputBox는 못 찾는다: box unknown), 우리 명령인지 견준다', () => {
  assert.deepEqual(claudeBashBox(BASH_BOX), { found: true, text: 'sleep 15 && echo done' });
  assert.equal(claudeInputBox(BASH_BOX).found, false);
  assert.equal(promptOnScreen(BASH_BOX, '!sleep 15 && echo done').box, 'unknown');
  assert.equal(claudeBashBox(EMPTY_BOX).found, false);
  assert.equal(bashBoxIsOurs('sleep 15 && echo done', '!sleep 15 && echo done'), true);
  assert.equal(bashBoxIsOurs('sleep 15 && ec ho done', '!sleep 15 && echo done'), true, '꺾인 줄의 빈칸');
  assert.equal(bashBoxIsOurs('rm -rf build', '!sleep 15 && echo done'), false);
  assert.equal(bashBoxIsOurs('', '!echo hi'), false);
  assert.equal(bashBoxIsOurs(undefined, '!echo hi'), false);
});

test('P445 사람 보고 재현: "!" 명령은 기록 줄로 1초 남짓에 confirmed(shell), 뒤 글이 곧 들어가고 명령은 한 번만 넣는다(고치기 전: 두 번 돌고 뒤 글 13~44초)', async (t) => {
  for (const cmd of ['!echo hi', '!git status', '!ls /no/such/dir', '!seq 1 3000', '!echo one\necho two', '!sleep 15 && echo done']) {
    const { q, log, run } = rig(t);
    const d = q.enqueue('s', cmd);
    const next = q.enqueue('s', ASK);
    await run(250);
    assert.equal(d.status, 'sent', cmd);
    assert.equal(next.status, 'queued', '확인 전에는 뒤 글이 기다린다');
    await run(1500);
    assert.equal(d.status, 'confirmed', cmd); assert.equal(d.reason, 'shell', cmd);
    assert.ok(d.confirmedAt - d.sentAt <= 1500, `${cmd}: 확인까지 ${d.confirmedAt - d.sentAt}ms`);
    await run(500);
    assert.equal(next.status, 'sent', '뒤 글이 들어갔다');
    await run(60000);
    assert.equal(pastes(log, cmd), 1, `${cmd}: 한 번만 넣었다`);
    assert.equal(log.enter, 0);
    assert.ok(!log.recover.includes('resend'));
    t.mock.timers.reset();
  }
});

test('P445 불변식: 기록 줄은 이 전달의 것만 친다. 앞서 같은 "!" 명령을 돌린 줄은 새 전달을 확인하지 않는다(다시 넣지도 않는다)', async (t) => {
  const { q, log, run } = rig(t, { record: false, look: () => ({ box: 'unknown', seen: false }), lines: [{ at: 999_000, cmd: 'echo hi' }] });
  const d = q.enqueue('s', '!echo hi');
  const next = q.enqueue('s', ASK);
  await run(7000);
  assert.equal(d.status, 'sent', '앞선 같은 명령의 줄로 확인하지 않았다');
  await run(2000);
  assert.equal(d.status, 'unconfirmed'); assert.equal(d.reason, 'command_unseen');
  await run(500);
  assert.equal(next.status, 'sent', '8초 남짓에 뒤 글을 푼다');
  await run(60000);
  assert.equal(pastes(log, '!echo hi'), 1);
  assert.equal(log.enter, 0);
});

test('P445 같은 "!" 명령을 두 번 보내면 각자 자기 기록 줄로 확인된다(둘째가 첫째 줄로 확인되지 않는다)', async (t) => {
  const { q, log, run } = rig(t);
  const a = q.enqueue('s', '!git status');
  const b = q.enqueue('s', '!git status');
  await run(1500);
  assert.equal(a.reason, 'shell');
  await run(1500);
  assert.equal(b.status, 'confirmed'); assert.equal(b.reason, 'shell');
  assert.equal(log.tx.length, 2);
  assert.ok(b.confirmedAt >= log.tx[1].at, '둘째는 둘째 줄이 생긴 뒤 확인됐다');
  assert.equal(pastes(log, '!git status'), 2, '보낸 두 번 그대로(각 한 번)');
});

test('P445 기록을 못 읽으면 화면: 빈 입력 칸은 command, 셸 모드 입력 칸에 우리 명령이 남으면 Enter 한 번(다시 넣지 않음)', async (t) => {
  {
    const { q, log, run } = rig(t, { record: false, look: () => ({ box: 'empty', seen: false }) });
    const d = q.enqueue('s', '!echo hi');
    await run(20000);
    assert.equal(d.reason, 'command');
    assert.equal(pastes(log, '!echo hi'), 1);
    t.mock.timers.reset();
  }
  {
    let scr = BASH_BOX;
    const look = () => { const r = promptOnScreen(scr, '!sleep 15 && echo done'); if (r.box === 'unknown') { const bb = claudeBashBox(scr); if (bb.found) r.bash = bb.text; } return r; };
    const { q, log, run } = rig(t, { record: false, look });
    const d = q.enqueue('s', '!sleep 15 && echo done');
    await run(1500);
    assert.equal(log.enter, 1, '셸 모드 입력 칸에 남은 명령: Enter');
    await run(1500);
    assert.equal(log.enter, 1, 'Enter는 한 번');
    scr = EMPTY_BOX;
    await run(1500);
    assert.equal(d.reason, 'command');
    await run(30000);
    assert.equal(pastes(log, '!sleep 15 && echo done'), 1);
    t.mock.timers.reset();
  }
  {
    const { q, log, run } = rig(t, { record: false, look: () => ({ box: 'unknown', seen: false, bash: 'rm -rf build' }) });
    const d = q.enqueue('s', '!echo hi');
    await run(10000);
    assert.equal(log.enter, 0, '셸 모드 칸에 다른 글이면 손대지 않는다');
    assert.equal(d.reason, 'command_unseen');
    assert.equal(pastes(log, '!echo hi'), 1);
  }
});

test('P445 불변식(P79 손쓰기): 슬래시 길 밖으로 간 "!" 글(화면으로만 확인하는 종류 등)도 빈 입력 칸을 보고 다시 넣지 않는다', async (t) => {
  // dsh는 P79 inspect를 받지만 Claude Code가 아니라 슬래시·셸 길 밖이다. 고치기 전에는 여기서 다시 넣었다
  const { q, log, run } = rig(t, { record: false, view: { kind: 'dsh' }, look: () => ({ box: 'empty', seen: false }) });
  const d = q.enqueue('s', '!echo hi');
  await run(40000);
  assert.equal(pastes(log, '!echo hi'), 1, '다시 넣지 않았다');
  assert.ok(!log.recover.includes('resend'));
  assert.equal(d.status, 'unconfirmed');
  // 보통 글은 지금처럼(P79 다시 보내기 그대로)
  t.mock.timers.reset();
  const r2 = rig(t, { view: { kind: 'dsh' }, look: () => ({ box: 'empty', seen: false }) });
  r2.q.enqueue('s', ASK);
  await r2.run(40000);
  assert.equal(pastes(r2.log, ASK), 2, '보통 글은 P79 다시 보내기 그대로');
});

test('P445 불변식(창 기다림): 고르기 창이 떠 있으면 "!" 명령도 dialog_open으로 기다렸다가 닫히면 한 번만 넣는다', async (t) => {
  let open = 'enter_to_save';
  const { q, log, run } = rig(t, { dialog: () => open });
  const d = q.enqueue('s', '!echo hi');
  await run(5000);
  assert.equal(d.status, 'queued'); assert.equal(d.reason, 'dialog_open');
  assert.deepEqual(log.sent, []);
  open = null;
  await run(2500);
  assert.equal(d.status, 'confirmed'); assert.equal(d.reason, 'shell');
  await run(30000);
  assert.equal(pastes(log, '!echo hi'), 1);
});

test('P445 일하는 중 바로 넣기·스티어링의 "!" 명령: 입력 칸에 넣지 않고 판 대기열에서 기다리며(steerWhy shell_command), 턴이 끝나면 한 번만 넣는다', async (t) => {
  for (const opts of [{ typeNow: true, aside: true }, { typeNow: true }]) {
    const { q, log, v, run } = rig(t, { view: { state: 'working' } });
    const d = q.enqueue('s', '!git status', opts);
    await run(5000);
    assert.equal(d.status, 'queued'); assert.equal(d.reason, 'working');
    assert.equal(d.steerWhy, 'shell_command', '보낸 쪽에 까닭이 보인다(스티어링·바로 넣기로 들어간 것이 아니다)');
    assert.deepEqual(log.steer, ['shell_command'], '까닭 이벤트는 한 번');
    assert.deepEqual(log.sent, [], '도는 턴에 넣지 않았다');
    assert.ok(!d.typed);
    v.state = 'ready';
    await run(2000);
    assert.equal(d.status, 'confirmed'); assert.equal(d.reason, 'shell');
    await run(30000);
    assert.equal(pastes(log, '!git status'), 1);
    t.mock.timers.reset();
  }
  {
    // 바로 보내기 단추(P172 sendNow)도 일하는 중이면 넣지 않는다: how는 'send'(type 아님)
    const { q, log, v, run } = rig(t, { view: { state: 'working' } });
    const d = q.enqueue('s', '!echo hi');
    await run(500);
    const r = q.sendNow(d.deliveryId);
    assert.equal(r.how, 'send');
    await run(3000);
    assert.deepEqual(log.sent, []);
    assert.equal(d.steerWhy, 'shell_command');
    v.state = 'ready';
    await run(2000);
    assert.equal(d.reason, 'shell');
    assert.equal(pastes(log, '!echo hi'), 1);
    t.mock.timers.reset();
  }
  {
    // 보통 글의 스티어링은 지금처럼 바로 넣는다
    const { q, log, run } = rig(t, { view: { state: 'working' } });
    const d = q.enqueue('s', ASK, { typeNow: true, aside: true });
    await run(3000);
    assert.deepEqual(log.sent, [ASK]);
    assert.ok(d.typed);
  }
});

test('P445 불변식(백엔드 다시 뜸): 되살린 보낸 "!" 전달은 다시 넣지 않고, 기록 줄이나 대화 기록 맞추기로 확인한다', async (t) => {
  const mk = (over = {}) => ({ deliveryId: 'dr1', sessionId: 's', text: '!echo hi', status: 'sending', reason: null, createdAt: 990_000, sentAt: 995_000, attempts: 1, ...over });
  {
    const { q, log, run } = rig(t, { active: [mk()], record: false, look: () => ({ box: 'empty', seen: false }) });
    await run(40000);
    const d = q.items.get('dr1') || null;
    assert.equal(log.sent.length, 0, '다시 넣지 않았다');
    assert.ok(!log.recover.includes('resend'));
    assert.ok(!d || ['confirmed', 'unconfirmed'].includes(d.status));
    t.mock.timers.reset();
  }
  {
    const { q, log, run } = rig(t, { active: [mk({ deliveryId: 'dr2' })], record: false, lines: [{ at: 995_100, cmd: 'echo hi' }], look: () => ({ box: 'unknown', seen: false }) });
    const d = q.items.get('dr2');
    await run(1000);
    assert.equal(d.status, 'confirmed'); assert.equal(d.reason, 'shell', '보낸 뒤 쓰인 기록 줄로');
    assert.equal(log.sent.length, 0);
    t.mock.timers.reset();
  }
  {
    const { q, log } = rig(t, { active: [mk({ deliveryId: 'dr3', status: 'sent' })], record: false });
    q.reconcile('s', ['<bash-input>echo hi</bash-input>', '<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>']);
    assert.equal(q.items.get('dr3') ? q.items.get('dr3').status : 'confirmed', 'confirmed');
    assert.equal(log.sent.length, 0);
  }
});

test('P445 범위: 보통 글은 hook 확인·P79 그대로, Codex의 "!"는 이 길 밖(화면 확인 길)', async (t) => {
  {
    const { q, run } = rig(t);
    const d = q.enqueue('s', ASK);
    await run(500);
    q.onUserPromptSubmit('s', ASK);
    assert.equal(d.status, 'confirmed'); assert.equal(d.reason, null);
    assert.ok(!d.slash && !d.bang);
    t.mock.timers.reset();
  }
  {
    const { q, run } = rig(t, { view: { kind: 'codex' } });
    const d = q.enqueue('s', '!ls');
    await run(500);
    assert.ok(!d.slash && !d.bang, 'Codex는 셸 길을 타지 않는다');
  }
});

test('P445 atrium prompt --steer "!…"의 출력은 판 대기열에서 기다린다고 말한다(바로 넣었다고 하지 않는다)', () => {
  for (const lang of ['en', 'ko']) {
    const s = CHILD[lang].queued({ reason: 'R', id: 'D', nowFail: true, flag: 'steer', shell: true });
    assert.match(s, lang === 'en' ? /shell command \(!\).*board queue/i : /셸 명령\(!\).*판 대기열/);
    assert.doesNotMatch(s, lang === 'en' ? /not a Claude Code the board launched/ : /판이 띄운 Claude Code가 아니거나/, '다른 까닭을 대지 않는다');
    assert.doesNotMatch(CHILD[lang].queued({ reason: 'R', id: 'D', nowFail: false, flag: 'steer' }), /shell|셸/, '보통 글은 그대로');
  }
});
