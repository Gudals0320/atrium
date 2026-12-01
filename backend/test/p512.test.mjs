// P512 시험: atrium child의 거짓 exited.
// 부모가 신뢰 기록이 없는 폴더(자기 워크트리 등)에서 --worktree 하위를 띄우면 신뢰 관문이 열린다. 하위가 준비되면 판이 /exit로 끄고 같은 패널에
// claude -w로 다시 띄우는데(relaunchInWorktree), 그 사이의 잠깐의 끝남(exited)을 waitReady·child-wait가 끝으로 읽어 "제대로 뜨지 않았다"고 알렸다.
// 가짜 패널이 진짜 상태 함수(state.mjs)로 claude의 차례(준비 → /exit의 SessionEnd·놓임 → 다시 뜸 → 첫 요청에 일함)를 밟는다. claude와 터미널 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Branch } from '../src/branch.mjs';
import { newRuntime, applyAgentDetected, applyAgentReleased, applyTermStatus, deriveState } from '../src/state.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p512-'));

// 가짜 판: 하위 하나(관문 중), 가짜 패널. failStart면 claude -w로 다시 띄우기가 실패한다
function rig({ failStart = false, readyWaitMs = 3000 } = {}) {
  const dir = tmp();
  const deliveries = new Map();
  const events = [];
  const seen = []; // 하위가 지난 상태(차례에 정말 exited가 있었는지 본다)
  const s = { sessionId: 'id-w1', name: 'w1', agentName: 'w1', paneId: 'p1', kind: 'claude', cwd: dir, rt: newRuntime({ kind: 'claude' }) };
  const note = () => { const st = deriveState(s.rt).state; if (seen[seen.length - 1] !== st) seen.push(st); };
  const b = {
    cfg: { claudeJson: path.join(dir, 'no-claude.json'), killWaitMs: 2000 },
    sessions: new Map([[s.sessionId, s]]),
    store: { getDelivery: (id) => deliveries.get(id) || null, addEvent: (sid, kind, data) => events.push({ sid, kind, data }), setBranch: () => {} },
    log: () => {}, broadcastSession: () => {}, queue: { enqueue: () => ({ deliveryId: 'slip' }) },
    launchOf: (x) => ({ sessionId: x.sessionId }),
    adapter: {
      sendKeys: async () => {}, sendText: async () => {},
      // /exit 뒤 Enter: claude가 SessionEnd(prompt_input_exit)를 보내고 패널이 셸로 돌아간다(판이 끄라고 한 표시 없이. 실제 판의 p509~p511 기록과 같다)
      paneKeys: async () => { setTimeout(() => { s.rt.sessionEnd = { reason: 'prompt_input_exit', at: Date.now() }; applyAgentReleased(s.rt); note(); }, 20); },
      waitShellReady: async () => { await tick(20); },
      startAgent: async ({ args }) => {
        if (failStart) throw new Error('start failed');
        b.started = args;
        // 다시 뜬 claude -w가 준비되고, 판이 붙잡아 둔 첫 요청이 있으면 그것이 들어가 일한다.
        // P430: 첫 요청이 없으면 ready에 머문다(실제 claude도 그렇다). 전에는 첫 요청 없이도 120ms에 일함으로 바꿔 ready가 60ms만 있었고,
        //   waitReady의 250ms 되묻기가 그 창을 부하 때 놓쳐 'working' 시간 초과로 떨어졌다(동시 6벌 부하 없이 3/12, 부하 아래 17/18)
        setTimeout(() => { applyAgentDetected(s.rt); applyTermStatus(s.rt, 'idle'); note(); }, 60);
        setTimeout(() => { if (!deliveries.size) return; for (const d of deliveries.values()) d.status = 'confirmed'; applyTermStatus(s.rt, 'working'); note(); }, 120);
      },
    },
  };
  const br = Object.create(Branch.prototype);
  Object.assign(br, { b, readyWaitMs, submitWaitMs: 500, childWaitMs: readyWaitMs, gateTrustWaitMs: 0, passing: new Set(), info: new Map(), modelErrors: new Map() });
  br.info.set(s.sessionId, { role: '워커', depth: 2, by: 'id-lead', at: Date.now(), worktree: 'w1', wtHome: 1, gate: 'trust' });
  // 첫 띄움(-w 없이): 준비되면 판의 상태 방송(bus 'session')이 onSession을 부른다 → 관문을 지난다
  const boot = () => setTimeout(() => { applyAgentDetected(s.rt); applyTermStatus(s.rt, 'idle'); note(); br.onSession(s, { state: deriveState(s.rt).state }); }, 30);
  return { b, br, s, deliveries, events, seen, boot };
}

test('P512 C1: 관문을 지나며 다시 띄우는 사이의 exited를 끝으로 읽지 않는다(첫 요청: 일함·confirmed)', async () => {
  const { br, s, deliveries, events, seen, boot } = rig();
  deliveries.set('d1', { deliveryId: 'd1', status: 'queued', createdAt: Date.now() });
  boot();
  const w = await br.waitReady(s, { deliveryId: 'd1', status: 'queued' });
  assert.ok(seen.includes('exited'), `차례에 잠깐의 exited가 있었다: ${seen.join(' → ')}`);
  assert.equal(w.state, 'working', `답은 실제 상태: ${JSON.stringify(w)} (차례 ${seen.join(' → ')})`);
  assert.equal(w.delivery, 'confirmed');
  assert.ok(!w.timeout);
  assert.ok(events.some((e) => e.kind === 'trust_gate_passed'), '관문을 지났다');
  assert.equal(br.gated(s.sessionId), false);
  assert.ok(br.b.started.includes('--worktree'), 'claude -w로 다시 띄웠다');
});

test('P512 C1: 첫 요청 없이 띄워도 다시 뜬 뒤의 ready를 돌려준다', async () => {
  const { br, s, seen, boot } = rig();
  boot();
  const w = await br.waitReady(s, null);
  assert.ok(seen.includes('exited'));
  assert.equal(w.state, 'ready', JSON.stringify(w));
});

test('P512: atrium child-wait도 관문 사이의 exited를 끝으로 읽지 않는다', async () => {
  const { br, s, seen, boot } = rig();
  const lead = { sessionId: 'id-lead', name: 'lead' };
  s.parentSessionId = lead.sessionId;
  br.rowOf = (id) => (id === s.sessionId ? { parentSessionId: lead.sessionId, name: s.name } : id === lead.sessionId ? { parentSessionId: null, name: 'lead' } : null);
  br.childView = (t) => ({ name: t.name });
  br.nextOf = () => ({});
  boot();
  const w = await br.waitChild(lead, { name: 'w1' });
  assert.ok(seen.includes('exited'));
  assert.ok(['ready', 'working'].includes(w.state), JSON.stringify(w));
  assert.equal(w.gated, false);
});

test('P512 C2: 다시 띄우기가 실패하면 끝남이 남아 exited를 알린다(기다림을 다 쓰지 않는다)', async () => {
  const { br, s, events, boot } = rig({ failStart: true });
  boot();
  const t0 = Date.now();
  const w = await br.waitReady(s, null);
  assert.equal(w.state, 'exited', JSON.stringify(w));
  assert.ok(!w.timeout && Date.now() - t0 < 2000, '실패를 바로 돌려준다');
  await tick(10);
  assert.ok(events.some((e) => e.kind === 'trust_gate_failed'));
  assert.equal(br.passing.size, 0);
});

test('P512 C2: 관문을 지나기 전의 끝남(신뢰 질문에서 거절)은 그대로 exited다', async () => {
  const { br, s } = rig();
  // 신뢰 질문이 떠 있다가 거절로 끝남. 관문은 그대로(passing 아님)
  applyAgentDetected(s.rt); s.rt.trustScreen = { at: Date.now() };
  setTimeout(() => applyAgentReleased(s.rt), 30);
  const t0 = Date.now();
  const w = await br.waitReady(s, null);
  assert.equal(w.state, 'exited');
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(br.relaunching(s.sessionId, 'exited'), false);
});

test('P512: relaunching은 관문을 지나는 중의 exited만이다', () => {
  const { br, s } = rig();
  assert.equal(br.relaunching(s.sessionId, 'exited'), false);
  br.passing.add(s.sessionId);
  assert.equal(br.relaunching(s.sessionId, 'exited'), true);
  for (const st of ['closed', 'error', 'trust_wait', 'waiting', 'ready']) assert.equal(br.relaunching(s.sessionId, st), false, st);
});
