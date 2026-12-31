// AGY 세션 읽기 화면 되돌아가기(고쳐 다시 보내기): rewind-screen agyRewindList/agyRewindOpen, convo-read syncAgy truncation,
// read-view AGY edit/ed/older/tail/back, take-back AGY 끝 메시지·앞 메시지·draft 거절·화면 불일치 취소·settle.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Backend } from '../src/backend.mjs';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { ConvoReader } from '../src/convo-read.mjs';
import { ReadView } from '../src/read-view.mjs';
import { TakeBack, canTake } from '../src/take-back.mjs';
import { agyRewindList, agyRewindPage, agyRewindOpen, rowIs } from '../src/rewind-screen.mjs';
import { agyDialogOf, parseAgyQuestionDialog } from '../src/screen.mjs';
import { boxShown } from '../src/stop-turn.mjs';
import { keyChain } from '../src/keys.mjs';

const T0 = Date.parse('2026-12-30T01:00:00Z');
const vint = (n) => { const out = []; let v = n; do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 0x80; out.push(b); } while (v); return Buffer.from(out); };
const fld = (no, val) => (typeof val === 'number' ? Buffer.concat([vint(no * 8), vint(val)]) : (() => { const b = Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'utf8'); return Buffer.concat([vint(no * 8 + 2), vint(b.length), b]); })());
const msg = (...parts) => Buffer.concat(parts);
const head = (s) => msg(fld(1, msg(fld(1, Math.floor((T0 + s * 1000) / 1000)), fld(2, 0))));
const agyUser = (s, text) => msg(fld(1, 14), fld(5, head(s)), fld(19, msg(fld(2, text))));
const agyResp = (s, text, calls = []) => msg(fld(1, 15), fld(5, head(s)), fld(20, msg(...(text ? [fld(1, text)] : []), ...calls.map((c) => fld(7, msg(fld(1, c.id), fld(2, c.name), fld(3, JSON.stringify(c.args || {}))))))));
const agyToolRes = (s, { id, name = 'read_file', text = 'ok' }) => msg(
  fld(1, 132),
  fld(4, 3),
  fld(5, msg(fld(1, msg(fld(1, Math.floor((T0 + s * 1000) / 1000)), fld(2, 0))), fld(4, msg(fld(1, id), fld(2, name), fld(3, '{}'))))),
  fld(140, msg(fld(2, msg(fld(1, text))))),
);

const RULE = '─'.repeat(60);
const AGY_LIST_SAMPLE = [
  'Rewind Conversation',
  '',
  '  첫 번째 지시',
  '    (just now)',
  '',
  '> 두 번째 지시…',
  '    (1m ago)',
  '',
  '  (current)',
  '',
  'Keyboard: ↑/↓ Navigate  enter Select  esc Cancel',
].join('\n');

test('agyRewindList/agyRewindOpen/agyDialogOf: 실측 AGY /rewind 목록 파싱 및 대화 창 차단', () => {
  const l = agyRewindList(AGY_LIST_SAMPLE);
  assert.ok(l);
  assert.equal(l.above, 0);
  assert.equal(l.below, 0);
  assert.deepEqual(l.rows, [
    { text: '첫 번째 지시', cut: false, on: false, current: false },
    { text: '두 번째 지시', cut: true, on: true, current: false },
    { text: '(current)', cut: false, on: false, current: true },
  ]);
  assert.ok(rowIs(l.rows[1], '두 번째 지시 긴 글'));
  assert.equal(agyRewindPage(AGY_LIST_SAMPLE), 'list');
  assert.equal(agyRewindOpen(AGY_LIST_SAMPLE), true);
  assert.equal(agyDialogOf(AGY_LIST_SAMPLE), 'rewind');
  assert.equal(parseAgyQuestionDialog(AGY_LIST_SAMPLE), null);
  assert.equal(boxShown('agy', AGY_LIST_SAMPLE), false);

  const idle = `● 답\n\n${RULE}\n> \n${RULE}\n  gemini-4-neon-medium`;
  assert.equal(agyRewindList(idle), null);
  assert.equal(agyRewindOpen(idle), false);
  assert.equal(agyDialogOf(idle), null);
  assert.equal(boxShown('agy', idle), true);

  // 회귀: 대화 출력에 "Rewind Conversation"이 남고 아래에 권한/질문 창이 떠 있어도 rewind로 오탐하지 않는다
  const permAfterMention = [
    'Rewind Conversation',
    '위 문구를 출력했습니다.',
    '╭──────────────────────────╮',
    '│ Requesting permission for: run_command',
    '│ > Yes, allow tool call',
    '│   No, deny access',
    '╰──────────────────────────╯',
    '↑/↓ Navigate · enter Confirm',
  ].join('\n');
  assert.equal(agyRewindOpen(permAfterMention), false);
  assert.equal(agyDialogOf(permAfterMention), 'confirm_hint');

  // 회귀(1.6.7 실측): 입력 칸 아래에 열리고 안내 줄 아래에 상태 줄(Gemini ... | Context ...)이 남아도 파싱·열림 인식이 된다
  const real167 = [
    '> Reply with exactly: OK1',
    '',
    '  OK1',
    '',
    RULE,
    '>',
    RULE,
    'Rewind Conversation',
    '',
    '  Reply with exactly: OK1',
    '    (just now)',
    '',
    '> Reply with exactly: OK2',
    '    (just now)',
    '',
    '  (current)',
    '',
    'Keyboard: ↑/↓ navigate  enter select  esc cancel',
    '',
    '  Gemini Hydrogen (Low) | Context 17.5k/1M 6% | Usage 5h 30% 1W 11% | Cost ~$0.031',
  ].join('\n');
  const rl = agyRewindList(real167);
  assert.ok(rl && rl.rows.length === 3 && rl.rows[1].on && rl.rows[2].current);
  assert.equal(rl.rows[1].text, 'Reply with exactly: OK2');
  assert.equal(agyRewindPage(real167), 'list');
  assert.equal(agyRewindOpen(real167), true);
  assert.equal(agyDialogOf(real167), 'rewind');
  assert.equal(boxShown('agy', real167), false);

  // 회귀: 좁은 터미널에서 안내 줄이 두 줄로 꺾이고 그 아래에 상태 줄이 있어도 파싱된다
  const wrappedFoot = [
    'Rewind Conversation',
    '',
    '> 첫 번째',
    '    (just now)',
    '',
    '  (current)',
    '',
    'Keyboard: ↑/↓ navigate',
    '  enter select  esc cancel',
    '  Gemini Hydrogen (Low) | Context 6%',
  ].join('\n');
  const wl = agyRewindList(wrappedFoot);
  assert.ok(wl && wl.rows.length === 2 && wl.rows[0].on && wl.rows[1].current);

  // 회귀: 대화에 인용된 /rewind 화면 뒤에 일반 입력 칸이나 권한 창이 떠 있으면 rewind로 오탐하지 않는다
  const quotedBeforeBox = `${AGY_LIST_SAMPLE}\n${RULE}\n> \n${RULE}\n  Gemini Hydrogen (Low) | Context 6%`;
  assert.equal(agyRewindList(quotedBeforeBox), null);
  assert.equal(agyRewindOpen(quotedBeforeBox), false);
  assert.notEqual(agyDialogOf(quotedBeforeBox), 'rewind');

  const quotedBeforePerm = `${AGY_LIST_SAMPLE}\n╭──────────────────────────╮\n│ Requesting permission for: run_command\n╰──────────────────────────╯\n↑/↓ Navigate · enter Confirm`;
  assert.equal(agyRewindList(quotedBeforePerm), null);
  assert.equal(agyRewindOpen(quotedBeforePerm), false);
  assert.equal(agyDialogOf(quotedBeforePerm), 'confirm_hint');

  // 회귀: 빈 줄 없는 좁은 레이아웃에서도 메타 줄 뒤 항목이 분리된다
  const tight = [
    'Rewind Conversation',
    '  첫 번째',
    '    (just now)',
    '> 두 번째',
    '    (1m ago)',
    '  (current)',
    'Keyboard: ↑/↓ Navigate  enter Select  esc Cancel',
  ].join('\n');
  const tl = agyRewindList(tight);
  assert.ok(tl && tl.rows.length === 3 && tl.rows[2].current && tl.rows[1].on);
});

test('syncAgy: AGY /rewind 뒤 steps 표 행 삭제(truncation) 시 캐시 잘라내기 및 재동기화', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-trunc-'));
  try {
    const f = path.join(dir, 'conv.db');
    const db = new DatabaseSync(f);
    db.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, step_payload blob)');
    const put = db.prepare('INSERT OR REPLACE INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, 3, ?)');
    put.run(0, 14, agyUser(1, '하나'));
    put.run(1, 15, agyResp(2, '답1'));
    put.run(2, 14, agyUser(3, '둘'));
    put.run(3, 15, agyResp(4, '답2'));
    const r = new ConvoReader();
    const e = r.entry({ k: 'agy', f });
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => [m.seq, m.text]), [[0, '하나'], [1, '답1'], [2, '둘'], [3, '답2']]);
    assert.equal(e.lastIdx, 3);

    // /rewind로 idx 2, 3 삭제
    db.exec('DELETE FROM steps WHERE idx >= 2');
    // mtime 강제 갱신(파일 시스템 해상도 보정)
    const now = new Date(Date.now() + 2000);
    fs.utimesSync(f, now, now);
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => [m.seq, m.text]), [[0, '하나'], [1, '답1']]);
    assert.equal(e.lastIdx, 1);
    assert.ok(e.rewoundAt > 0 && e.rewoundFrom === 2);

    // 새 메시지 덮어쓰기
    put.run(2, 14, agyUser(5, '새 둘'));
    const later = new Date(Date.now() + 4000);
    fs.utimesSync(f, later, later);
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => [m.seq, m.text]), [[0, '하나'], [1, '답1'], [2, '새 둘']]);
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 가짜 AGY 세션: SQLite steps + /rewind TUI ----------
function fakeAgy({ box = '', limits = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-tb-'));
  const file = path.join(dir, 'agy-conv-1.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, step_payload blob)');
  const ins = db.prepare('INSERT OR REPLACE INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, 3, ?)');
  let nextIdx = 0;
  let clock = 1;
  const touchDb = () => {
    const t = new Date(Date.now() + (++clock) * 1000);
    try { fs.utimesSync(file, t, t); } catch {}
  };

  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db'));
  b.api = { broadcast() {}, handlers: {} };
  b.log = () => {};
  b.keyChain = keyChain();
  b.peers = { touch() {} };
  b.touch = () => {};
  b.broadcastSession = () => {};
  b.requireTerminal = () => {};
  b.cfg = { ...b.cfg, inputQuietMs: 20, draftPollMs: 5, agyHome: dir };
  b.features = null; b.decisions = null; b.planNotes = null;
  b.modelFileOf = () => file;

  const s = {
    sessionId: 's-agy', name: 'w-agy', cwd: dir, kind: 'agy', origin: 'board',
    agentName: 'w-agy', paneId: 'p-agy', hooked: false, workspaceKey: null,
    rt: newRuntime({ kind: 'agy', hooked: false }), createdAt: 1,
    permissionMode: 'default', settingsPath: '', hookToken: '',
    harnessPlan: { harnessSessionId: 'agy-conv-1', launchedAt: 1 },
  };
  applyTermStatus(s.rt, 'idle');
  s.rt.term.present = true;
  b.sessions = new Map([[s.sessionId, s]]);
  b.store.insertSession({ ...s, runtime: s.rt });

  const prompts = []; // { idx, text }
  const f = {
    b, s, db, dir, file, box, page: null, sel: 0, keys: [], texts: [], sent: [], wrongList: false,
    prompt(text) {
      const idx = nextIdx++;
      ins.run(idx, 14, agyUser(clock, text));
      prompts.push({ idx, text });
      touchDb();
      return idx;
    },
    answer(text) {
      const idx = nextIdx++;
      ins.run(idx, 15, agyResp(clock, text));
      touchDb();
      return idx;
    },
    rows() {
      const base = f.wrongList ? ['전혀 다른 글'] : prompts.map((p) => p.text);
      return [...base, '(current)'];
    },
    screen() {
      if (f.page === 'list') {
        const rows = f.rows();
        const body = rows.map((t, i) => {
          const first = t.includes('\n') ? t.split('\n')[0] + '…' : t;
          const mark = i === f.sel ? '> ' : '  ';
          return t === '(current)' ? `${mark}${first}` : `${mark}${first}\n    (just now)`;
        }).join('\n\n');
        return `● 답\n\n${RULE}\n> \n${RULE}\nRewind Conversation\n\n${body}\n\nKeyboard: ↑/↓ navigate  enter select  esc cancel\n\n  Gemini Hydrogen (Low) | Context 6%`;
      }
      const boxLines = String(f.box || '').split('\n').map((l, i) => (i === 0 ? `> ${l}` : `  ${l}`)).join('\n');
      return `● 답\n\n${RULE}\n${boxLines}\n${RULE}\n  Gemini Hydrogen (Low) | Context 6%`;
    },
    close() {
      try { b.queue && b.queue.stop && b.queue.stop(); } catch {}
      try { db.close(); } catch {}
      try { b.store.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };

  b.adapter = {
    connected: true,
    readScreen: async () => f.screen(),
    sendText: async (_paneId, text) => { f.texts.push(text); f.box += text; },
    paneKeys: async (_paneId, ks) => {
      for (const k of ks) {
        f.keys.push(k);
        if (f.page === 'list') {
          if (k === 'esc') { f.page = null; continue; }
          if (k === 'up') { f.sel = Math.max(0, f.sel - 1); continue; }
          if (k === 'down') { f.sel = Math.min(f.rows().length - 1, f.sel + 1); continue; }
          if (k === 'enter') {
            const rows = f.rows();
            if (f.sel < rows.length - 1) {
              const target = prompts[f.sel];
              if (target) {
                db.prepare('DELETE FROM steps WHERE idx >= ?').run(target.idx);
                nextIdx = target.idx;
                prompts.splice(f.sel);
                touchDb();
                f.box = target.text;
              }
            }
            f.page = null;
          }
          continue;
        }
        if (k === 'enter' && f.box.trim() === '/rewind') {
          f.box = '';
          f.page = 'list';
          f.sel = f.rows().length - 1;
          continue;
        }
        if (k === 'ctrl+u') {
          // AGY 1.6.7 실측: Ctrl+U는 현재 줄(마지막 줄)만 비운다. 여러 줄이면 줄바꿈은 남는다
          const ls = f.box.split('\n');
          ls[ls.length - 1] = '';
          f.box = ls.join('\n');
          continue;
        }
        if (k === 'backspace') {
          if (f.box.length > 0) f.box = f.box.slice(0, -1);
          continue;
        }
        if (k === 'ctrl+c') {
          // AGY 1.6.7 실측: Ctrl+C는 입력 칸을 비우지 않는다(Go back / dismiss)
        }
      }
    },
  };

  b.queue = new DeliveryQueue({
    store: b.store,
    cfg: b.cfg,
    view: (sid, d) => b.deliveryView(sid, d),
    send: async (_sid, text) => { f.sent.push(text); f.prompt(text); },
  });
  b.queue.pump = async () => {};
  b.send = async ({ text }, opts) => {
    const id = 'd-' + (f.sent.length + 1);
    const d = { deliveryId: id, sessionId: s.sessionId, text, status: 'confirmed', origin: 'human', createdAt: Date.now(), confirmedAt: Date.now(), ...opts };
    b.queue.items.set(id, d);
    f.sent.push(text);
    f.prompt(text);
    return { deliveries: [{ deliveryId: id }] };
  };

  const view = new ReadView(b);
  const tb = new TakeBack(b, view, { limits: { poll: 5, page: 300, box: 300, send: 300, all: 3000, ...limits } });
  b.takeBack = tb;
  f.view = view; f.tb = tb;
  return f;
}

test('AGY canTake·ReadView(edit/ed)·끝 메시지 고쳐 다시 보내기', async () => {
  const f = fakeAgy();
  try {
    assert.equal(canTake(f.s), true);
    const seq1 = f.prompt('첫 질문');
    f.answer('첫 답');
    const seq2 = f.prompt('오타 질문');
    f.answer('오타 답');

    const r = await f.view.read({ session: f.s.sessionId });
    assert.equal(r.ok, true);
    assert.equal(r.edit, seq2);
    const users = r.messages.filter((m) => m.role === 'user');
    assert.equal(users.length, 2);
    assert.equal(users[0].ed, true);
    assert.equal(users[1].ed, true);

    const res = await f.tb.run({ session: f.s.sessionId, rec: r.rec, seq: seq2, text: '고친 질문' });
    assert.equal(res.ok, true);
    assert.deepEqual(f.sent, ['고친 질문']);
    assert.ok(f.texts.includes('/rewind'));
    assert.ok(f.keys.includes('ctrl+u'), 'AGY 입력 칸 비우기는 Ctrl+U를 쓴다');
    assert.ok(!f.keys.includes('ctrl+c'), 'AGY 입력 칸 비우기는 Ctrl+C를 쓰지 않는다');

    // 되돌아가기 후 다시 읽으면 오타 질문/답이 사라지고 고친 질문이 반영된다
    const r2 = await f.view.read({ session: f.s.sessionId, rec: r.rec, afterSeq: r.lastSeq });
    assert.equal(r2.ok, true);
    assert.ok(r2.messages.some((m) => m.text === '고친 질문'));
    assert.ok(!r2.messages.some((m) => m.text === '오타 질문'));
  } finally { f.close(); }
});

test('AGY 여러 줄 메시지 고쳐 다시 보내기: End+Ctrl+U+Backspace로 긴 여러 줄(20줄) 입력 칸도 지연 없이 비운다', async () => {
  const f = fakeAgy();
  try {
    f.prompt('첫 질문');
    f.answer('첫 답');
    const many = Array.from({ length: 20 }, (_, i) => `줄 ${i + 1}`).join('\n');
    const seq2 = f.prompt(many);
    f.answer('둘째 답');

    const r = await f.view.read({ session: f.s.sessionId });
    const res = await f.tb.run({ session: f.s.sessionId, rec: r.rec, seq: seq2, text: '고친 한 줄' });
    assert.equal(res.ok, true);
    assert.deepEqual(f.sent, ['고친 한 줄']);
    assert.ok(f.keys.filter((k) => k === 'ctrl+u').length >= 20);
    assert.ok(f.keys.includes('backspace'));
  } finally { f.close(); }
});

test('AGY 앞 메시지(editCheck + older editResend): 뒤 대화를 함께 거두고 새 글 전송', async () => {
  const f = fakeAgy();
  try {
    const seq1 = f.prompt('첫 지시');
    f.answer('첫 답');
    const seq2 = f.prompt('둘째 지시');
    f.answer('둘째 답');

    const r = await f.view.read({ session: f.s.sessionId });
    const chk = await f.tb.check({ session: f.s.sessionId, rec: r.rec, seq: seq1 });
    assert.equal(chk.ok, true);
    assert.equal(chk.n, 1);
    assert.equal(chk.last, seq2);
    assert.equal(chk.files, false);

    const res = await f.tb.run({ session: f.s.sessionId, rec: r.rec, seq: seq1, text: '새 첫 지시', older: true, last: chk.last });
    assert.equal(res.ok, true);
    assert.deepEqual(f.sent, ['새 첫 지시']);

    const r2 = await f.view.read({ session: f.s.sessionId });
    assert.deepEqual(r2.messages.map((m) => m.text), ['새 첫 지시']);
  } finally { f.close(); }
});

test('AGY 쓰다 만 글(draft) 거절, 목록 불일치 시 Enter 없이 Esc로 닫고 종료, settle 닫기', async () => {
  // 1) 쓰다 만 글 거절
  const f1 = fakeAgy({ box: '쓰던 초안' });
  try {
    const seq1 = f1.prompt('원래 질문');
    f1.answer('원래 답');
    const r = await f1.view.read({ session: f1.s.sessionId });
    const res = await f1.tb.run({ session: f1.s.sessionId, rec: r.rec, seq: seq1, text: '고친 질문' });
    assert.equal(res.ok, false);
    assert.equal(res.at, 'none');
    assert.equal(res.reason, 'draft');
    assert.equal(f1.box, '쓰던 초안');
  } finally { f1.close(); }

  // 2) 목록 불일치 → Enter 없이 Esc로 닫기
  const f2 = fakeAgy();
  try {
    const seq1 = f2.prompt('원래 질문');
    f2.answer('원래 답');
    f2.wrongList = true;
    const r = await f2.view.read({ session: f2.s.sessionId });
    const res = await f2.tb.run({ session: f2.s.sessionId, rec: r.rec, seq: seq1, text: '고친 질문' });
    assert.equal(res.ok, false);
    assert.equal(res.at, 'none');
    assert.equal(res.reason, 'other_row');
    assert.equal(f2.page, null, '실패 시 열린 /rewind 화면을 Esc로 닫아야 한다');
    assert.ok(f2.keys.includes('esc'));
  } finally { f2.close(); }

  // 3) settle: 열린 AGY /rewind 화면을 Esc로 닫는다
  const f3 = fakeAgy();
  try {
    f3.prompt('질문');
    f3.page = 'list';
    f3.sel = 1;
    const ok = await f3.tb.settle(f3.s);
    assert.equal(ok, true);
    assert.equal(f3.page, null);
  } finally { f3.close(); }
});

test('AGY 터미널 직접 /rewind 회귀(P1): syncAgy shrunk 시 ReadView 이전 tool_result가 증발하지 않는다', async () => {
  const f = fakeAgy();
  try {
    const ins = f.db.prepare('INSERT OR REPLACE INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, 3, ?)');
    // 앞쪽 턴(idx 0..2): user + tool_use + tool_result(정상 결과 글 있음)
    ins.run(0, 14, agyUser(1, '파일 읽어줘'));
    ins.run(1, 15, agyResp(2, '읽겠습니다', [{ id: 'tc-1', name: 'read_file', args: { Path: 'a.txt' } }]));
    ins.run(2, 132, agyToolRes(3, { id: 'tc-1', name: 'read_file', text: 'file content ok' }));
    // 뒤쪽 턴(idx 3..9): shrunk 시 from = maxIdx - 3(idx 3)보다 앞(idx 0..2)이 keep에 남도록 넉넉히 채운다
    ins.run(3, 15, agyResp(4, '첫 답'));
    ins.run(4, 14, agyUser(5, '둘째 질문'));
    ins.run(5, 15, agyResp(6, '둘째 답'));
    ins.run(6, 14, agyUser(7, '셋째 질문'));
    ins.run(7, 15, agyResp(8, '셋째 답'));
    ins.run(8, 14, agyUser(9, '넷째 질문'));
    ins.run(9, 15, agyResp(10, '넷째 답'));
    const t1 = new Date(Date.now() + 2000);
    fs.utimesSync(f.file, t1, t1);

    // 1) ReadView 최초 읽기: readOther가 idx 2 tool_result의 text를 떼고 e.done에 등록한다
    const r1 = await f.view.read({ session: f.s.sessionId });
    assert.equal(r1.ok, true);
    assert.equal(r1.messages.some((m) => m.role === 'tool_result' && m.toolUseId === 'tc-1'), true);

    // 2) 터미널에서 직접 /rewind 실행(invalidateAgy 없이 idx 7..9 삭제 → maxIdx = 6 < prevIdx = 9)
    f.db.exec('DELETE FROM steps WHERE idx >= 7');
    const t2 = new Date(Date.now() + 5000);
    fs.utimesSync(f.file, t2, t2);

    const r2 = await f.view.read({ session: f.s.sessionId });
    assert.equal(r2.ok, true);
    assert.equal(r2.messages.some((m) => m.role === 'tool_result' && m.toolUseId === 'tc-1'), true, '되돌리기 이전의 정상 tool_result가 증발하면 안 된다');
    assert.equal(r2.messages.some((m) => m.text === '넷째 질문'), false);
  } finally { f.close(); }
});
