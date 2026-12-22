// P513 판 조립 시험: 한 판에 en 세션과 ko 세션이 있으면 각자 자기 언어로 받는다(C3), en 세션의 atrium plan·--item·근거·guide 글은 영어(C2).
//   p500 시험의 가짜 판 틀(진짜 저장소·전달 대기열·Branch, 가짜 에이전트)을 그대로 쓴다. 판 언어는 b.boardLang(기본 en), 띄우는 하위의 언어는 b.childLang.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { PLAN_HELPS } from '../src/plan-cli.mjs';
import { readLaneGuide } from '../src/lane-guide.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p304-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p304test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    features: { settings: { get: () => ({ language: b.boardLang || 'en', doneCloseAfterMin: 0 }) } }, // done-autoclose: 닫는다는 줄은 done-close 시험이 본다. 판 언어(설정 language)
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    // 상태가 바뀌면 판처럼 bus로 알린다(Branch.onSession → WorkUnits.onSession)
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async spawn(p) {
      const s = add(p.name, { parentSessionId: p.parentSessionId || null, ...(b.childLang ? { lang: b.childLang } : {}) }); // P513: 띄우는 세션의 언어(실제 판: 그때의 판 언어)
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      b.spawned.push(p);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { if (b.stopped) return; b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 } });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  // 가짜 에이전트: 글을 받으면 일하고(workMs) 쉰다. onText(text, s)는 일하는 중에 부른다(done을 치는 워커 등)
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 80, onText = null, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: `${name}:p1`, agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    idle(s);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.texts = [];
    s.agent = (text) => {
      s.texts.push(text);
      if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); applyTermStatus(s.rt, 'working'); }
      else { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(s.sessionId); }
      b.broadcastSession(s);
      const h = s.onText || onText;
      setTimeout(async () => {
        if (b.stopped) return;
        if (h) try { await h(text, s); } catch (e) { s.err = e; }
        if (b.stopped) return;
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: `답: ${text.slice(-20)}` });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  const busy = (s) => { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '사람의 일' }); applyTermStatus(s.rt, 'working'); b.broadcastSession(s); };
  const rest = (s) => { applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }); applyTermStatus(s.rt, 'idle'); b.broadcastSession(s); };
  return { b, dir, ws, add, busy, rest, stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); await tick(400); store.close(); } };
}
function idle(s) { s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); }
const U = (b) => b.branch.units;
const units = (b) => b.store.db.prepare('SELECT * FROM work_units').all();
const tries = (b) => b.store.db.prepare('SELECT * FROM unit_tries').all();
const toParent = (b, p) => b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ?').all(p.sessionId);
function serve(b) {
  const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); }));
}
function runCli(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_|HC_)/.test(k)));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}
const envOf = (b, s) => ({ ATRIUM_LANG: s.lang || 'ko' /* 판이 세션 env에 넣는 세션 언어 */, ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });

const HANGUL = /[가-힣ㄱ-ㆎ]/;
const H = (b) => b.plans.handlers();
async function lane(B, lead, name) {
  const n = B.b.plans.verb(lead, { action: 'new', name });
  B.b.plans.verb(lead, { action: 'op', plan: name, ops: [{ op: 'goal', text: 'search under one second' }, { op: 'ms', code: 'M1', title: 'index' }, { op: 'itemAdd', ms: 'M1', text: 'build index' }, { op: 'itemAdd', ms: 'M1', text: 'screen' }, { op: 'crit', code: 'M1', text: 'fast', check: 'bench' }] });
  return n.plan.planId;
}

test('P513 C3: 한 판(en)에 en·ko 세션이 있으면 일 머리·done 알림·끝 줄·오류·[Goal] 줄을 각자 자기 언어로 받는다', async () => {
  const B = await board();
  try {
    const leadEn = B.add('lead-en', { lang: 'en' }); const leadKo = B.add('lead-ko', { lang: 'ko' });
    const pid = await lane(B, leadEn, 'collect');
    // en 관리자가 ko 워커에게, ko 세션이 en 워커에게 맡긴다
    B.b.childLang = 'ko';
    const r1 = await B.b.branch.spawnChild(leadEn, { name: 'w-ko', prompt: 'work one', items: ['M1.1'], wait: false });
    B.b.childLang = 'en';
    const r2 = await B.b.branch.spawnChild(leadKo, { name: 'w-en', prompt: 'work two', items: ['M1.2'], plan: 'collect', wait: false });
    const wKo = B.b.sessions.get(r1.sessionId), wEn = B.b.sessions.get(r2.sessionId);
    await until(() => wKo.texts.length >= 1 && wEn.texts.length >= 1);
    assert.match(wKo.texts[0], /^\[Atrium\] 관계: 너는 @lead-en의 하위 워커다\. .*\(레인 항목 M1\.1\)\n\[Atrium\] 끝나면 /);
    assert.match(wEn.texts[0], /^\[Atrium\] Relationship: you are a sub worker of @lead-ko\. .*\(lane item M1\.2\)\n\[Atrium\] When finished, close with /);
    assert.ok(!HANGUL.test(wEn.texts[0]), wEn.texts[0]);
    // done: 맡긴 세션의 언어(끝 줄 포함)
    await B.b.branch.units.doneVerb(wKo, { result: 'ok', text: 'did it' });
    await B.b.branch.units.doneVerb(wEn, { result: 'ok', text: 'did it' });
    await until(() => leadEn.texts.length >= 1 && leadKo.texts.length >= 1, 5000);
    await until(() => leadKo.texts.some((t) => t.includes('을 닫았다')) && leadEn.texts.some((t) => t.includes('closed task')), 5000).catch(() => { throw new Error(JSON.stringify({ en: leadEn.texts, ko: leadKo.texts })); });
    const nEn = leadEn.texts.find((t) => t.includes('closed task')), nKo = leadKo.texts.find((t) => t.includes('을 닫았다'));
    assert.match(nEn, /^\[Atrium\] @w-ko closed task u[0-9a-f]+ \("work one"\): ok\ndid it\n\nLane #1 collect M1\.1 reported\. When verified: atrium plan check M1\.1$/);
    assert.ok(!HANGUL.test(nEn), nEn);
    assert.match(nKo, /^\[Atrium\] @w-en가 일 u[0-9a-f]+\("work two"\)을 닫았다: ok\ndid it\n\n레인 #1 collect M1\.2 보고됨\. 확인하면 atrium plan check M1\.2 --plan 1$/);
    // 바뀜 기록 줄은 판 언어(en)로 저장
    const log = B.b.store.planLog(pid, { limit: 50 }).map((l) => l.summary);
    assert.ok(log.includes('lane created: collect') && log.some((s) => /^M1\.1 @w-ko assigned\(@lead-en\)$/.test(s)) && log.some((s) => /^M1\.2 @w-en reported$/.test(s)), log.join(' | '));
    assert.ok(log.every((s) => !HANGUL.test(s)), log.join(' | '));
    // 오류는 부른 세션의 언어
    const e1 = (() => { try { B.b.plans.verb(leadEn, { action: 'op', plan: 'collect', ops: [{ op: 'itemEdit', id: 'M9.9', text: 'x' }] }); } catch (e) { return e; } })();
    const e2 = (() => { try { B.b.plans.verb(leadKo, { action: 'op', plan: 'collect', ops: [{ op: 'itemEdit', id: 'M9.9', text: 'x' }] }); } catch (e) { return e; } })();
    assert.equal(e1.message, 'No such item: M9.9 (item IDs look like "M2.4". List: atrium plan --all)');
    assert.equal(e2.message, '항목이 없다: M9.9(항목 ID는 "M2.4" 꼴. 목록: atrium plan --all)');
    const ei = await B.b.branch.spawnChild(leadEn, { name: 'w9', prompt: 'x', items: ['M9.9'], wait: false }).catch((x) => x);
    assert.equal(ei.code, 'no_item'); assert.match(ei.message, /^Lane #1 collect \(@lead-en\) has no such item: M9\.9\. Items: /); assert.ok(!HANGUL.test(ei.message), ei.message);
    const eiKo = await B.b.branch.spawnChild(leadKo, { name: 'w9', prompt: 'x', items: ['M9.9'], plan: 'collect', wait: false }).catch((x) => x);
    assert.match(eiKo.message, /^레인 #1 collect\(@lead-en\)에 없는 항목이다: M9\.9\. 있는 항목: /);
    // 근거 오류(부른 세션)
    const ev = (() => { try { B.b.plans.verb(leadEn, { action: 'op', plan: 'collect', ops: [{ op: 'pass', id: 'M1.c1', evidence: ['nope-unit-file.md'] }] }); } catch (e) { return e; } })();
    assert.match(ev.message, /^The evidence file was not taken: /, '머리는 en(뒤의 records 글은 U4가 옮긴다)');
    const ev2 = (() => { try { B.b.plans.verb(leadEn, { action: 'op', plan: 'collect', ops: [{ op: 'pass', id: 'M1.c1', evidence: ['  '] }] }); } catch (e) { return e; } })();
    assert.equal(ev2.message, 'The evidence is empty.');
    // 관리자에게 실려 가는 [Goal] 줄: 사람의 바뀜(창, 판 언어 en)
    await H(B.b)['plan.op']({ planId: pid, op: { op: 'check', ids: ['M1.1'] } }, null);
    const ride = B.b.planNotes.take(leadEn.sessionId);
    assert.match(ride.text, /^\[Goal\] collect M1\.1 checked\(user\) · M1 1\/2$/);
    assert.equal(B.b.laneDrive.langOfId(leadKo.sessionId), 'ko'); assert.equal(B.b.laneDrive.langOfId(leadEn.sessionId), 'en');
    // guide: 부른 세션의 언어
    assert.equal(B.b.branch.guideVerb(leadEn, { topic: 'lane' }).lane.text, readLaneGuide('en'));
    assert.equal(B.b.branch.guideVerb(leadKo, { topic: 'lane' }).lane.text, readLaneGuide('ko'));
  } finally { await B.stop(); }
});

test('P513 C2: en 세션의 atrium plan help·show·log·쓰기·오류와 guide lane(CLI)이 영어다', async () => {
  const B = await board();
  try {
    const lead = B.add('lead', { lang: 'en' });
    await lane(B, lead, 'collect');
    const srv = await serve(B.b);
    try {
      const env = envOf(B.b, lead);
      const out = async (args) => { const r = await runCli(args, env); return r.stdout + r.stderr; };
      const help = await out(['help', 'plan']);
      assert.equal(help.trim(), PLAN_HELPS.en);
      const texts = {
        show: await out(['plan']), showAll: await out(['plan', '--all']), list: await out(['plan', 'list']), log: await out(['plan', 'log']),
        write: await out(['plan', 'item', 'M1', 'third']), check: await out(['plan', 'check', 'M1.1']), crit: await out(['plan', 'crit', 'M1', 'looks right', '--check', 'see it', '--who', 'user']),
        errArg: await out(['plan', 'zz']), errOp: await out(['plan', 'item', 'M9.9', '--text', 'x']), errPass: await out(['plan', 'pass', 'M1.c1']),
        md: await out(['plan', 'export', '--md']), guide: await out(['guide', 'lane']), me: await out(['me']),
      };
      for (const [k, v] of Object.entries(texts)) if (k !== 'me') assert.ok(!HANGUL.test(v), k + ': ' + v);
      assert.match(texts.show, /^Lane  #1 collect · @lead · active \(you\)\nGoal  search under one second\nnow   M1 index  0\/2/);
      assert.match(texts.show, /How to run a lane: atrium guide lane/);
      assert.match(texts.log, /lane created: collect/);
      assert.match(texts.check, /M1\.1 checked · M1 1\/3 · rev/);
      assert.match(texts.crit, /is checked by the person\. When there is something to look at/);
      assert.match(texts.errArg, /The atrium plan subcommands are .*: zz\. Usage: atrium help plan/);
      assert.match(texts.errOp, /No such item: M9\.9/);
      assert.match(texts.errPass, /A pass needs at least one piece of evidence/);
      assert.match(texts.md, /^# .* · collect goal\n\nsearch under one second\n/);
      assert.equal(texts.guide.trim(), readLaneGuide('en').trim());
      assert.match(texts.me, /plan: #1 collect · M1 index 1\/3 · you are the manager → atrium plan --plan collect/);
    } finally { srv.close(); }
  } finally { await B.stop(); }
});
