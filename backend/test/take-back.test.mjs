// 고쳐 다시 보내기(take-back.mjs)와 되돌아가기 화면 읽기(rewind-screen.mjs). 화면 표본은 Claude Code 2.1.358에서 잰 것(글은 시험 글)
// 불변식: 아는 화면일 때만 키를 누른다, "Restore conversation"만 고른다, 실패하면 어디까지 갔는지 말하고 화면과 쓰다 만 글을 돌려놓고 놓는다, 붙잡은 동안 다른 글·키가 끼지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Backend } from '../src/backend.mjs';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { newRuntime, applyHook, applyTermStatus } from '../src/state.mjs';
import { ReadView } from '../src/read-view.mjs';
import { TakeBack, pendingInputs, boxIs, canTake } from '../src/take-back.mjs';
import { rewindList, rewindActions, rewindOpen, rewindPage, rewindSmall, rewindQuote, rewindFind, CUT, rowIs, quoteIs, vimShown } from '../src/rewind-screen.mjs';
import { claudeDialog } from '../src/screen.mjs';
import { WorkerTools } from '../src/worker-verbs.mjs';
import { keyChain } from '../src/keys.mjs';
import { sessionActivity } from '../src/sleep.mjs';

const shot = (n) => fs.readFileSync(new URL(`./fixtures/screens/rewind/${n}.txt`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // Windows 체크아웃은 CRLF일 수 있다
const LONG = '첫 줄은 이것이고\n둘째 줄은 이것이다. 아주 긴 글도 목록과 동작 화면에서 어떻게 보이는지 재려고 일부러 길게 쓴 글이며 한 줄을 넘기게 하려고 말을 계속 이어 붙인다. 숫자 2만 답해 줘.\n끝 줄';
const NOTE = 'Write 도구로 cap-note.txt 에 "a" 한 글자를 써 줘.';

test('목록: 고른 줄과 (current), 여러 줄 글의 첫 줄, 바뀐 파일 줄은 글이 아니다, 좁은 터미널', () => {
  const rows = (n) => { const l = rewindList(shot(n)); assert.deepEqual([l.above, l.below], [0, 0], n); return l.rows; };
  let l = rows('list'); assert.deepEqual(l.map((r) => [r.text, r.cut, r.on, r.current]), [['숫자 1만 답해 줘.', false, false, false], ['첫 줄은 이것이고', true, false, false], ['(current)', false, true, true]]);
  l = rows('list-up'); assert.ok(l[1].on && rowIs(l[1], LONG) && !rowIs(l[0], LONG) && !rowIs(l[2], '(current)'));
  for (const n of ['list-files', 'list-files-46']) { l = rows(n); assert.equal(l.length, 4, n); assert.ok(l[2].on && rowIs(l[2], NOTE), n); }
  assert.equal(rowIs({ text: '숫자 1만', cut: false }, '숫자 1만 답해 줘.'), false, '잘렸다는 표시가 없으면 온 글이 같아야 한다');
});
test('동작 화면: 번호는 이름으로 찾는다. 바뀐 파일이 있으면 대화만 되돌리기가 2번이다', () => {
  let a = rewindActions(shot('act')); assert.equal(a.actions['Restore conversation'], 1); assert.ok(quoteIs(a.quote, LONG)); assert.ok(!quoteIs(a.quote, NOTE));
  for (const n of ['act-files', 'act-files-46']) { a = rewindActions(shot(n)); assert.equal(a.actions['Restore conversation'], 2, n); assert.ok(quoteIs(a.quote, NOTE), n); assert.ok(!quoteIs(a.quote, NOTE + ' 더'), n); }
});
test('모르는 이름, 겹친 이름, 건너뛴 번호, 다른 머리·안내면 읽지 못한 것이다', () => {
  const s = shot('act-files');
  for (const [a, b] of [['Restore conversation', 'Restore chat'], ['Never mind', 'Cancel'], ['3. Restore code', '3. Restore conversation'], ['3. Restore code', '4. Restore code'], ['before you sent this message', 'before this message'], ['esc to go back', 'esc to leave']]) assert.equal(rewindActions(s.replace(a, b)), null, b);
  const l = shot('list-up'); for (const [a, b] of [['Rewind', 'History'], ['Restore the code', 'Go back to the code'], ['esc to cancel', 'q to quit']]) assert.equal(rewindList(l.replace(a, b)), null, b);
  for (const n of ['after-esc', 'working']) { assert.equal(rewindList(shot(n)), null); assert.equal(rewindActions(shot(n)), null); assert.equal(rewindOpen(shot(n)), false); }
  assert.ok(rewindOpen(shot('act')) && rewindOpen(shot('list')) && rewindOpen(s.replace('Never mind', 'Cancel')));
});
test('낮고 좁은 터미널의 목록: 가려진 줄 수, 줄 하나만 보이는 화면, 어디서 갈리는지 모르면 읽지 않는다', () => {
  const see = (n) => { const l = rewindList(shot(n)); return l && [l.above, l.rows.length, l.below, l.rows.findIndex((r) => r.on)]; };
  assert.deepEqual(see('low-0'), [8, 4, 0, 3]); assert.deepEqual(see('low-1'), [7, 4, 1, 3]); assert.deepEqual(see('low-8'), [0, 4, 8, 3]); assert.deepEqual(see('low-11'), [0, 4, 8, 0]); assert.deepEqual(see('low-down4'), [1, 4, 7, 3]);
  assert.deepEqual(see('p26-1'), [8, 5, 0, 3]); assert.deepEqual(see('p18'), [12, 2, 4, 1]); assert.deepEqual(see('p14-1'), [12, 1, 1, 0]); assert.deepEqual(see('w30'), [11, 3, 4, 2]); assert.deepEqual(see('w20'), [12, 2, 4, 1]);
  assert.deepEqual(see('p12-0'), [null, 1, 0, 0], '줄 하나만 보이고 위에 몇 줄이 있는지 모른다'); for (const n of ['p12-1', 'p10-1', 'w20-12']) assert.deepEqual(see(n), [null, 1, null, 0], n);
  assert.equal(see('p8'), null); assert.ok(rewindSmall(shot('p8')) && !rewindSmall(shot('list')) && !rewindSmall(shot('after-esc')));
  const l = rewindList(shot('low-1')).rows; assert.ok(rowIs(l[3], '숫자 10만 답해 줘.') && rowIs(l[0], '숫자 7만 답해 줘.'), '"↑ 7 more"는 글이 아니다');
  assert.equal(rewindList(shot('low-1').replace('↓ 1 more', '')), null, '아래가 가려졌는데 몇 줄인지 모른다');
  assert.equal(rewindList(shot('w20').replace('  ❯ 여러', '    여러')), null, '빈 줄 없이 붙은 줄');
});
test('낮은 터미널의 동작 화면: 인용은 다 보일 때만, 번호는 보이는 이름만. 잘려도 창으로 안다', () => {
  const A = 'Edit 또는 Write 도구로 a.txt 를 "two" 로 바꾸고 b.txt 도 "bee" 로 새로 써 줘. 짧게 답해.', W = 'Write 도구로 a.txt 에 "one" 을 써 줘. 짧게 답해.';
  let a = rewindActions(shot('low-act')); assert.ok(quoteIs(a.quote, A) && a.actions['Restore conversation'] === 2 && !a.all);
  a = rewindActions(shot('p14-act0')); assert.ok(quoteIs(a.quote, W)); assert.deepEqual([a.actions, a.on], [{ 'Restore code and conversation': 1 }, 'Restore code and conversation']);
  a = rewindActions(shot('p14-act1')); assert.ok(quoteIs(a.quote, W)); assert.deepEqual(a.actions, { 'Restore conversation': 2 });
  for (const n of ['p12-act', 'p10-act1', 'p8-act']) { a = rewindActions(shot(n)); assert.equal(a.quote, null, n); assert.equal(a.on, 'Restore conversation', n); }
  a = rewindActions(shot('p26-files')); assert.ok(quoteIs(a.quote, 'Write 도구로 t1014.txt 에 "x" 를 써 줘. 짧게 답해.') && a.actions['Restore conversation'] === 2, '안내 줄만 표시 없이 잘렸다');
  assert.equal(rewindActions(shot('p26-files').replace('⚠ Restored files', '⚠ Removed files')), null, '모르는 끝 글');
  assert.equal(rewindActions(shot('p12-files')).quote, null); assert.ok(quoteIs(rewindQuote(shot('p12-top')), 'Write 도구로 t1014.txt 에 "x" 를 써 줘. 짧게 답해.')); assert.equal(rewindActions(shot('p12-top')), null); assert.equal(rewindPage(shot('p12-top')), 'act'); assert.equal(rewindQuote(shot('p12-act')), null);
  for (const [n, act] of [['w20-act', { 'Restore conversation': 1 }], ['w30-files', { 'Restore code and conversation': 1, 'Restore conversation': 2, 'Restore code': 3, 'Summarize from here': 4 }]]) assert.deepEqual(rewindActions(shot(n)).actions, act, '이름이 꺾였다');
  assert.equal(rewindActions(shot('w30-files').replace('       conversation\n', '')), null, '이름이 잘렸다');
  assert.equal(rewindActions(shot('p10-mid')), null);
  for (const n of ['low-0', 'p14-1', 'p12-1', 'p10-1', 'p8', 'w20', 'w20-12']) { assert.equal(rewindPage(shot(n)), 'list', n); assert.ok(claudeDialog(shot(n)), n); }
  for (const n of ['low-act', 'p14-act0', 'p14-act2', 'p14-act3', 'p12-act', 'p10-act1', 'p8-act', 'w20-act', 'w30-act', 'w30-files', 'p10-mid']) { assert.equal(rewindPage(shot(n)), 'act', n); assert.ok(claudeDialog(shot(n)), n); }
});
test('vim 표시, 입력 칸의 글, Claude Code 대기열', () => {
  assert.ok(vimShown('────\n❯ \n────\n  -- INSERT --')); assert.ok(!vimShown(shot('after-esc')));
  assert.ok(boxIs('첫 줄 둘째 줄', '첫 줄\n둘째 줄') && !boxIs('', '글') && !boxIs('[Pasted text #1 +40 lines]', '글') && boxIs('[Pasted text #1 +40 lines]', '글', { folded: true }) && !boxIs('다른 글', '글', { folded: true }));
  const q = (...l) => pendingInputs(l.map(([operation, content]) => JSON.stringify({ type: 'queue-operation', operation, content })));
  assert.equal(q(['enqueue', '가'], ['dequeue']), 0); assert.equal(q(['enqueue', '가'], ['enqueue', '나'], ['dequeue']), 1); assert.equal(q(['enqueue', '<event a>'], ['enqueue', '나'], ['remove', '나']), 0); assert.equal(q(['enqueue', '가'], ['popAll']), 0); assert.equal(q(['enqueue', '<task-notification>']), 0);
});

// ---------- 가짜 Claude Code: 화면, 키, 기록 ----------
const RULE = '─'.repeat(60), TOP = '▔'.repeat(60);
const OLD = '잘못 보낸 지시', NEW = '고친 지시';
function fake({ working = false, answered = true, box = '', files = false, limits = {}, fit = 99, flat = 99 } = {}) { // fit: 목록에 보이는 줄 수(0이면 고른 줄 하나만, 표시 없이), flat: 동작 화면에 보이는 줄 수
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'takeback-')), file = path.join(dir, 'conv.jsonl');
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db')); b.api = { broadcast() {}, handlers: {} }; b.log = (...a) => { if (process.env.TB_LOG) console.log(...a); }; b.keyChain = keyChain(); b.peers = { touch() {} }; b.touch = () => {}; b.broadcastSession = () => {}; b.requireTerminal = () => {}; b.cfg = { ...b.cfg, inputQuietMs: 30, draftPollMs: 5 }; b.features = null; b.decisions = null; b.planNotes = null;
  const s = { sessionId: 's1', name: 'w', cwd: dir, kind: 'claude', origin: 'board', agentName: 'w', paneId: 'p1', hooked: true, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: 1, permissionMode: 'default', settingsPath: '', hookToken: '' };
  s.rt.transcriptPath = file; b.sessions = new Map([['s1', s]]); b.store.insertSession({ ...s, runtime: s.rt });
  let n = 0, leaf = null; const chain = [];
  const put = (o) => { const u = 'u' + (++n); fs.appendFileSync(file, JSON.stringify({ uuid: u, parentUuid: leaf, timestamp: new Date().toISOString(), ...o }) + '\n'); leaf = u; return u; };
  const f = {
    b, s, put, keys: [], sent: [], box, stash: null, page: null, sel: 0, extra: '', hook: null, list: null, actions: null,
    prompt(text) { chain.push({ text, parent: leaf }); put({ type: 'user', message: { role: 'user', content: text } }); },
    answer(text) { put({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }); f.answered = true; },
    turn(on) { applyTermStatus(s.rt, on ? 'working' : 'idle'); s.rt.term.present = true; const t = Date.now(); s.rt.turn = on ? { startedAt: t, endedAt: null } : { startedAt: (s.rt.turn && s.rt.turn.startedAt) || t, endedAt: t }; f.working = on; },
    rows() { return f.list || [...chain.map((x) => x.text), '(current)']; },
    low() { // 고른 줄이 맨 아래에 보이는 창
      const all = f.rows(), n = Math.max(1, fit), end = Math.max(Math.min(n, all.length), f.sel + 1), from = Math.max(0, end - n), line = (t, i) => `  ${from + i === f.sel ? '❯ ' : '  '}${t}${t === '(current)' ? '' : '\n    No code changes'}`;
      const mid = all.slice(from, end).map(line).join('\n\n'), up = fit && from ? `    ↑ ${from} more\n` : '', down = fit && end < all.length ? `\n\n    ↓ ${all.length - end} more` : '';
      return `● 답\n${TOP}\n  Rewind\n\n  Restore the code and/or conversation to\n  the point before…\n\n${up}${mid}${down}\n\n  enter to continue · esc to cancel`;
    },
    clip(t) { // 동작 화면: 고른 동작이 맨 아래에 오게 잘린다
      const l = t.split('\n').slice(2), at = l.findIndex((x) => /❯ \d/.test(x)); if (l.length <= flat) return t;
            const end = Math.max(flat, at + 1 - (f.back || 0)), v = l.slice(end - flat, end); if (end > flat) v[0] += '      ↑'; if (end < l.length) v[v.length - 1] += '      ↓'; return `● 답\n${TOP}\n${v.join('\n')}`;
    },
    screen() {
      if (f.page === 'list' && f.rows().length > fit) return f.low();
      if (f.page === 'list') return `● 답\n${TOP}\n  Rewind\n\n  Restore the code and/or conversation to the point before…\n\n${f.rows().map((t, i) => `  ${i === f.sel ? '❯ ' : '  '}${t}${t === '(current)' ? '' : '\n    No code changes'}`).join('\n\n')}\n\n  ↑/↓ to navigate · enter to continue · esc to cancel`;
      if (f.page === 'act') { const a = f.actions || (files ? ['Restore code and conversation', 'Restore conversation', 'Restore code', 'Summarize from here', 'Summarize up to here', 'Never mind'] : ['Restore conversation', 'Summarize from here', 'Summarize up to here', 'Never mind']); f.names = a; return f.clip(`● 답\n${TOP}\n  Rewind\n\n  Restore to the point before you sent this message:\n\n  │ ${f.quote || f.rows()[f.sel]}\n  │ (4s ago)\n\n  The code will be unchanged.\n\n${a.map((x, i) => `  ${i === f.pick ? '❯ ' : '  '}${i + 1}. ${x}`).join('\n')}\n\n  enter to confirm · esc to go back`); }
      return `● 답\n\n${f.failed && f.code ? '∷ Failed to restore the code:\n  No files were restored: 1 file failed (backup missing, or the file could not be updated)\n\n' : ''}${RULE}\n❯ ${f.box}\n${RULE}\n  Haiku${f.working ? ' · esc to interrupt' : ''}${f.extra}`;
    },
    async press(k) {
      f.keys.push(k); if (f.hook) { const r = await f.hook(k, f.keys.length); if (r === false) return; }
      if (f.page === 'list') { if (k === 'esc') f.page = null; if (k === 'up') f.sel = Math.max(0, f.sel - 1); if (k === 'down') f.sel = Math.min(f.rows().length - 1, f.sel + 1); if (k === 'enter') { f.page = f.sel === f.rows().length - 1 ? null : 'act'; f.pick = 0; } return; }
      if (f.page === 'act') {
        if (k === 'esc') { f.page = 'list'; return; }
        if (k === 'pageup' || k === 'pagedown') { if (!f.noPage) f.back = Math.max(0, Math.min(20, (f.back || 0) + (k === 'pageup' ? 5 : -5))); return; }
        f.back = 0;
        if (k === 'up' || k === 'down') { f.pick = Math.max(0, f.pick + (k === 'up' ? -1 : 1)); f.far = Math.max(f.far || 0, f.pick); return; }
        const at = files ? 2 : 1; if (files && f.both && k === '1') f.code = (f.code || 0) + 1; else if (k !== String(at)) { f.wrong = k; f.page = null; return; }
        const x = chain.splice(f.sel)[0]; leaf = x.parent; f.box = x.text; f.page = null; f.taken = true; return;
      }
      if (k === 'esc' && f.working) { f.turn(false); if (f.answered) put({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }); else { const x = chain.pop(); leaf = x.parent; f.box = x.text; } return; }
      if (k === 'esc') { if (f.esc) { f.page = 'list'; f.sel = f.rows().length - 1; f.esc = false; } else f.esc = true; return; }
      if (k === 'ctrl+c') { if (!f.box) f.exit = true; f.box = ''; }
    },
    submit(text) { if (f.page) f.wrong = '화면에 글'; f.sent.push(text); f.prompt(text); f.answered = false; f.turn(true); if (f.stash != null) { f.box = f.stash; f.stash = null; } setTimeout(() => b.queue.onUserPromptSubmit('s1', text), 5); },
  };
  b.adapter = { connected: true, readScreen: async () => { if (f.onRead) f.onRead(); return f.screen(); }, paneKeys: async (p, ks) => { for (const k of ks) await f.press(k); }, sendText: async (p, t) => { if (f.page && t !== '\x13') f.wrong = t; if (t === '\x13') { if (f.noStash) return; if (f.box) { f.stash = f.box; f.box = ''; } else if (f.stash != null) { f.box = f.stash; f.stash = null; } } } };
  b.queue = new DeliveryQueue({ store: b.store, cfg: b.cfg, view: (sid, d) => b.deliveryView(sid, d), send: async (sid, t) => { if (f.refuseSend) throw Object.assign(new Error('x'), { code: 'broken' }); f.submit(t); }, drafts: b.draftIo() });
  const view = new ReadView(b); b.takeBack = new TakeBack(b, view, { limits: { poll: 4, quiet: 200, flight: 200, stop: 200, page: 120, box: 120, send: 700, all: 4000, ...limits } });
  put({ type: 'attachment', attachment: { type: 'hook_success' } }); /* 실제 기록도 첫 글 앞에 시작 hook 줄이 있다 */ f.prompt('첫 지시'); f.answer('첫 답'); f.prompt(OLD); f.answered = false; if (answered) f.answer('엉뚱한 답');
  f.turn(true); if (!working) f.turn(false);
  f.view = view; f.read = () => view.read({ session: 's1' });
  f.go = async (over = {}) => { const r = await f.read(); return b.takeBack.run({ session: 's1', rec: r.rec, seq: r.edit, text: NEW, ...over }, null); };
  f.older = async (text, over = {}) => { const r = await f.read(), m = r.messages.filter((x) => x.text === text && x.ed)[over.nth || 0]; if (!m) return { ok: false, reason: '연필 없음' }; const c = await b.takeBack.check({ session: 's1', rec: r.rec, seq: m.seq }); f.check = c; if (!c.ok) return c; if (f.between) f.between(); return b.takeBack.run({ session: 's1', rec: r.rec, seq: m.seq, text: NEW, older: true, last: c.last, ...over }, null); };
  f.users = async () => (await f.read()).messages.filter((m) => m.role === 'user').map((m) => m.text);
  f.free = () => { assert.ok(!b.takeBack.holds('s1'), '놓았다'); assert.equal(s.rt.takeBack, null); assert.equal(f.page, null, '되돌아가기 화면을 닫았다'); assert.ok(!f.exit, '빈 칸에 Ctrl+C를 누르지 않았다'); assert.ok(!f.wrong, '다른 동작을 고르지 않았다'); };
  return f;
}
const good = async (f, r) => { assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(f.sent, [NEW]); assert.deepEqual(await f.users(), ['첫 지시', NEW]); f.free(); };

test('끝난 답 뒤: 대화만 되돌리고 새 글이 한 번 들어간다. 바뀐 파일이 있어도 대화만', async () => {
  for (const files of [false, true]) { const f = fake({ files }); await good(f, await f.go()); assert.deepEqual(f.keys, ['esc', 'esc', 'up', 'enter', files ? '2' : '1', 'ctrl+c']); }
});
test('낮은 터미널: 가려진 줄은 올라가며 읽고, 다 읽지 못하면 바뀐 것 없이 그만둔다', async () => {
  const talk = (o, ...more) => { const f = fake(o); for (const x of more) { f.prompt(x); f.answer('답'); } f.turn(false); return f; }, seen = async (f) => { const r = await f.go(); f.free(); return r; };
  // 메시지가 보이는 줄보다 많다: 끝 글과 그 앞의 다른 글이 화면에 있으면 그대로
  let f = talk({ fit: 4 }, '셋', '넷', '다섯', '여섯'); let r = await seen(f); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(f.keys, ['esc', 'esc', 'up', 'enter', '1', 'ctrl+c']); assert.deepEqual(await f.users(), ['첫 지시', OLD, '셋', '넷', '다섯', NEW]);
  // 같은 글이 이어져 다른 글이 가려져 있다: 거기까지 올라갔다가 끝 글로 내려온다
  f = talk({ fit: 2 }, '계속', '계속', '계속', '계속'); r = await seen(f); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(f.keys, ['esc', 'esc', ...Array(4).fill('up'), ...Array(3).fill('down'), 'enter', '1', 'ctrl+c']); assert.deepEqual(await f.users(), ['첫 지시', OLD, '계속', '계속', '계속', NEW]);
  // 줄 하나만 보이는 화면: 글이 서로 다르면 누른 수로 센다. 같은 글이 이어지면 모른다
  f = talk({ fit: 0 }, '셋', '넷'); r = await seen(f); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(f.keys, ['esc', 'esc', 'up', 'up', 'down', 'enter', '1', 'ctrl+c']); assert.deepEqual(await f.users(), ['첫 지시', OLD, '셋', NEW]);
  f = talk({ fit: 0 }, '계속', '계속'); r = await seen(f); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'small']); assert.ok(!f.taken && !f.sent.length);
  // 위를 읽는 중에 누른 키가 먹지 않거나 두 번 먹으면 그만둔다
  for (const hook of [(g) => (k) => (k === 'up' && g.sel === 3 ? false : undefined), (g) => (k) => { if (k === 'up' && g.sel === 3) g.sel--; }]) { f = talk({ fit: 2 }, '계속', '계속', '계속'); f.hook = hook(f); r = await seen(f); assert.deepEqual([r.at, r.reason], ['none', 'other_row']); assert.ok(!f.taken); }
});
test('낮은 동작 화면: 인용은 PageUp으로, 번호는 되돌리기 줄 안에서만 움직여 읽는다. 다 읽지 못하면 그만두고 화면을 닫는다', async () => {
  const at = async (o, keys) => { const f = fake(o); await good(f, await f.go()); assert.deepEqual(f.keys, ['esc', 'esc', 'up', 'enter', ...keys, 'ctrl+c']); };
  // 고른 동작까지만 보인다. 바뀐 파일이 있으면 대화만 되돌리기는 한 줄 아래다
  await at({ files: true, flat: 10 }, ['down', '2']); await at({ flat: 10 }, ['1']);
  // 인용이 위로 잘렸다
  await at({ files: true, flat: 7 }, ['pageup', 'pagedown', 'down', '2']); await at({ flat: 7 }, ['pageup', 'pagedown', '1']);
  let f = fake({ flat: 7 }); f.quote = '다른 글'; let r = await f.go(); assert.deepEqual([r.at, r.reason], ['none', 'other_quote']); f.free();
  for (const files of [false, true]) { f = fake({ files, flat: 7 }); f.noPage = true; r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'small'], JSON.stringify(r)); assert.ok(!f.taken && !f.sent.length && !f.far, '요약 줄로 가지 않는다'); f.free(); }
});
test('도는 턴: 멈춘 뒤 되돌린다. 답이 없으면 Claude Code가 돌려준 글만 지우고 되돌아가기를 열지 않는다', async () => {
  let f = fake({ working: true }); await good(f, await f.go()); assert.deepEqual(f.keys, ['esc', 'esc', 'esc', 'up', 'enter', '1', 'ctrl+c']);
  f = fake({ working: true, answered: false }); await good(f, await f.go()); assert.deepEqual(f.keys, ['esc', 'ctrl+c']);
});
test('사람이 터미널에서 먼저 멈춰 글이 입력 칸에 돌아와 있으면 그 글을 지우고 보낸다', async () => {
  const f = fake({ working: true, answered: false }); await f.press('esc'); f.keys.length = 0; await good(f, await f.go()); assert.deepEqual(f.keys, ['ctrl+c']);
});
test('쓰다 만 글은 비켜 두었다가 새 글이 들어간 뒤 돌아온다. 실패해도 돌아온다', async () => {
  for (const working of [false, true]) { const f = fake({ working, box: '쓰다 만 글' }); await good(f, await f.go()); assert.equal(f.box, '쓰다 만 글'); }
  const f = fake({ box: '쓰다 만 글' }); f.list = ['다른 글', '(current)']; const r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'other_row']); assert.equal(f.box, '쓰다 만 글'); f.free();
});
test('실패한 자리마다 어디까지 갔는지 말하고, 되돌리는 번호는 누르지 않는다', async () => {
  const cases = [
    ['no_list', 'none', (f) => { f.hook = (k) => (k === 'esc' ? false : undefined); }],
    ['other_row', 'none', (f) => { f.list = ['첫 지시', '다른 글', '(current)']; }],
    ['other_row', 'none', (f) => { f.hook = (k) => (k === 'up' ? false : undefined); }],
    ['other_row', 'none', (f) => { f.hook = (k) => { if (k === 'up') f.sel--; }; }],
    ['no_actions', 'none', (f) => { f.hook = (k) => (k === 'enter' ? false : undefined); }],
    ['no_actions', 'none', (f) => { f.actions = ['Summarize from here', 'Never mind']; }],
    ['no_actions', 'none', (f) => { f.actions = ['Restore chat', 'Never mind']; }],
    ['other_quote', 'none', (f) => { f.quote = '다른 글'; }],
    ['changed', 'none', (f) => { f.hook = (k) => { if (k === 'enter') f.put({ type: 'user', message: { role: 'user', content: '그새 들어온 글' } }); }; }],
    ['new_turn', 'none', (f) => { f.hook = (k) => { if (k === 'enter') f.turn(true); }; }],
    ['asking', 'none', (f) => { f.hook = (k) => { if (k === 'enter') f.s.rt.pendingAsk = { kind: 'permission', tool: 'Bash' }; }; }],
  ];
  for (const [reason, at, set] of cases) {
    const f = fake(); set(f); const r = await f.go();
    assert.deepEqual([r.ok, r.at, r.reason], [false, at, reason], JSON.stringify(r)); assert.ok(!f.taken && !f.sent.length, reason); f.free();
  }
});
test('멈춘 뒤 실패하면 stopped, 멈추지 않으면 바뀐 것 없음', async () => {
  let f = fake({ working: true }); f.list = ['다른 글', '(current)']; let r = await f.go(); assert.deepEqual([r.at, r.reason], ['stopped', 'other_row']); f.free();
  f = fake({ working: true }); f.hook = (k) => (k === 'esc' ? false : undefined); r = await f.go(); assert.deepEqual([r.at, r.reason], ['none', 'still_running']); f.free();
  f = fake({ working: true }); f.hook = (k) => { if (k === 'esc' && f.working) { f.turn(false); f.box = '알 수 없는 글'; return false; } return undefined; }; r = await f.go(); assert.deepEqual([r.at, r.reason], ['stopped', 'box']); f.free();
});
test('거둔 뒤 실패하면 taken: 옛 글이 지워지지 않음, 보내기 실패, 넣지 못하고 시간이 지남(그 전달은 취소된다)', async () => {
  let f = fake(); f.hook = (k) => (k === 'ctrl+c' ? false : undefined); let r = await f.go(); assert.deepEqual([r.at, r.reason], ['taken', 'box']); assert.equal(f.sent.length, 0); f.free();
  f = fake(); f.refuseSend = true; r = await f.go(); assert.deepEqual([r.at, r.reason], ['taken', 'not_sent']); f.free();
  f = fake(); f.hook = (k) => { if (k === 'ctrl+c') f.b.adapter.connected = false; }; r = await f.go(); assert.deepEqual([r.at, r.reason], ['taken', 'not_sent']); assert.equal(f.b.store.getDelivery(r.deliveryId).status, 'cancelled'); f.b.adapter.connected = true; f.b.queue.pump(); await new Promise((z) => setTimeout(z, 30)); assert.equal(f.sent.length, 0, '나중에 저절로 들어가지 않는다'); f.free();
});
test('시작하지 않는 까닭: 키를 하나도 누르지 않는다', async () => {
  const no = async (reason, set, o = {}, over = {}) => { const f = fake(o); await f.read(); set(f); const r = await f.go(over); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', reason], reason + JSON.stringify(r)); assert.deepEqual([f.keys, f.sent], [[], []], reason); assert.ok(!f.b.takeBack.holds('s1')); return f; };
  await no('empty', () => {}, {}, { text: ' \n ' });
  await no('asking', (f) => { f.s.rt.pendingAsk = { kind: 'question' }; });
  await no('compacting', (f) => { f.s.rt.compact = { at: Date.now() + 1000 }; });
  await no('busy', (f) => { f.s.answering = true; }); await no('busy', (f) => { f.b.killing.add('s1'); });
  await no('busy', (f) => { f.b.sleeper = { going: new Map([['s1', 1]]), wakes: new Map(), bgView: () => null }; });
  await no('unsupported', (f) => { f.s.kind = 'codex'; }, {}, { rec: 'conv', seq: 1 }); await no('unsupported', (f) => { f.s.billing = 'sdk'; }, {}, { rec: 'conv', seq: 1 });
  await no('vim', (f) => { f.extra = '\n  -- INSERT --'; });
  await no('screen', (f) => { f.page = 'list'; f.sel = 2; }); await no('screen', (f) => { f.extra = '\n  Enter to save · Esc to cancel'; });
  await no('changed', () => {}, {}, { seq: 1 }); await no('changed', () => {}, {}, { rec: '다른 기록' });
  await no('typing', (f) => { f.s.lastUserInputAt = Date.now() + 5000; });
  await no('draft', (f) => { f.noStash = true; }, { box: '쓰다 만 글' });
});
test('Claude Code 대기열에 글이 있으면 도는 턴을 멈추지 않는다', async () => {
  const f = fake({ working: true }); fs.appendFileSync(f.s.rt.transcriptPath, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '터미널에 친 글', timestamp: new Date().toISOString() }) + '\n');
  const r = await f.go(); assert.deepEqual([r.at, r.reason, f.keys.length], ['none', 'queued', 0]); f.free();
});
test('붙잡은 동안: 다른 전달은 기다리고 새 글 뒤에 들어간다, 키와 글은 거절, 둘째 요청도 거절, 잠재우지 않는다', async () => {
  const f = fake(), { b, s } = f; let seen = null, d = null;
  f.hook = async (k) => { if (k !== 'enter' || seen) return; d = b.queue.enqueue('s1', '세션이 보낸 글', { origin: { kind: 'agent', session: 'x' } }); b.queue.pump(); await new Promise((r) => setTimeout(r, 20));
    seen = { reason: d.reason, busy: (await b.takeBack.run({ session: 's1', rec: 'conv', seq: 0, text: 'x' })).reason, key: await b.sendKeysTo({ session: 's1', keys: ['esc'] }, null).then(() => null, (e) => [e.code, e.key]), held: b.takeBack.holds('s1') }; };
  assert.equal((await f.go()).ok, true);
  assert.deepEqual(seen, { reason: 'taking_back', busy: 'busy', key: ['busy', 'takingBack'], held: true });
  assert.deepEqual(f.sent, [NEW]); f.turn(false); b.queue.pump(); await new Promise((r) => setTimeout(r, 60)); assert.deepEqual(f.sent, [NEW, '세션이 보낸 글']); f.free(); assert.ok(s);
  assert.equal(sessionActivity({ kind: 'claude', state: 'ready', delivering: 1 }, { mode: 'hand' }), 'delivering');});
test('시간이 넘거나 예외가 나도 놓고, 버려진 일은 뒤늦게 키를 누르지 않는다', async () => {
  let f = fake({ limits: { all: 60 } }); f.hook = (k) => (k === 'enter' ? new Promise((r) => setTimeout(r, 200)) : undefined); let r = await f.go(); assert.deepEqual([r.ok, r.reason], [false, 'timeout']); const n = f.keys.length; await new Promise((z) => setTimeout(z, 300)); assert.ok(!f.taken && f.keys.slice(n).every((k) => k === 'esc')); assert.ok(!f.b.takeBack.holds('s1'));
  f = fake(); f.hook = (k) => { if (k === 'up') throw new Error('pane'); }; r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'error']); f.free();
  f = fake(); f.hook = (k) => { if (k === 'up') f.s.rt.term.present = false; }; r = await f.go(); assert.equal(r.reason, 'gone'); assert.deepEqual(f.keys, ['esc', 'esc', 'up'], '끝난 터미널에는 더 누르지 않는다');
});
test('도중에 판이 꺼졌으면 다시 뜬 판이 되돌아가기 화면만 닫는다. 다른 화면은 건드리지 않는다', async () => {
  let f = fake(); f.page = 'act'; f.sel = 1; f.s.rt.takeBack = { at: 1 }; await f.b.takeBack.recover(); assert.deepEqual(f.keys, ['esc', 'esc']); f.free();
  f = fake(); f.s.rt.takeBack = { at: 1 }; await f.b.takeBack.recover(); assert.deepEqual(f.keys, []); f.free();
  f = fake(); f.page = 'list'; f.sel = 2; await f.b.takeBack.recover(); assert.deepEqual(f.keys, [], '사람이 연 화면은 닫지 않는다');
});
test('연필이 붙는 메시지: 마지막 글이 사람이 보낸 하나일 때만', async () => {
  { const f = fake(); for (let i = 0; i < 6; i++) f.answer('긴 답 '.repeat(90000)); f.turn(false); const v = new ReadView(f.b); assert.ok((await v.read({ session: 's1' })).edit > 0, '판이 다시 뜬 뒤 첫 읽기부터 보인다(기록의 꼬리에 그 글이 없어도)'); }
  const edit = async (set) => { const f = fake(); set(f); return (await f.read()).edit; };
  assert.ok((await edit(() => {})) > 0); const u = (content, more = {}) => ({ type: 'user', message: { role: 'user', content }, ...more });
  assert.equal(await edit((f) => { f.b.store.insertDelivery({ deliveryId: 'd1', sessionId: 's1', text: '세션 글', status: 'confirmed', createdAt: Date.now(), origin: 'agent', fromSession: 'x' }); f.put(u('세션 글')); }), null, '세션 글이 뒤에');
  assert.equal(await edit((f) => f.put(u('[Atrium] 알림'))), null); assert.equal(await edit((f) => f.put(u('<command-name>/cost</command-name>'))), null); assert.equal(await edit((f) => f.put(u('/compact'))), null);
  assert.equal(await edit((f) => f.put(u([{ type: 'image', source: {} }, { type: 'text', text: '그림' }]))), null, '그림');
  assert.equal(await edit((f) => f.put({ type: 'attachment', attachment: { type: 'queued_command', prompt: '끼어든 글' } })), null);
  assert.equal(await edit((f) => f.put({ type: 'system', subtype: 'compact_boundary' })), null);
  assert.ok((await edit((f) => f.put(u([{ type: 'text', text: '[Request interrupted by user]' }])))) > 0, '중단 표시는 글이 아니다');
  assert.equal(await edit((f) => { f.s.kind = 'claude'; f.s.billing = 'sdk'; }), null);
  assert.ok(!canTake({ kind: 'codex', paneId: 'p' }) && !canTake({ kind: 'claude', paneId: null }) && canTake({ kind: 'claude', paneId: 'p' }));
});

// ---------- 검토에서 나온 자리(틀린 키, 잃는 글) ----------
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
test('되돌아가기의 두 화면 모두 창으로 읽힌다: 대기열이 거기에 글과 Enter를 넣지 않는다', () => {
  for (const n of ['list', 'list-files-46', 'act', 'act-files', 'act-files-46']) assert.ok(claudeDialog(shot(n)), n);
  for (const n of ['after-esc', 'working']) assert.equal(claudeDialog(shot(n)), null, n);
});
test('목록과 기록 맞추기: 있다, 이미 빠졌다, 모른다. 그 앞의 다른 글까지 맞아야 한다', () => {
  const L = (...t) => [...t.map((x) => (typeof x === 'string' ? { text: x, cut: false, on: false, current: false } : x)), { text: '(current)', on: true, current: true }], v = (l, texts, end = 'start') => { const r = rewindFind(L(...l).slice(0, -1).reverse(), true, { texts, end }); return r && r.i === 0 ? 'there' : r; };
  assert.equal(v(['가', '나'], ['나', '가']), 'there'); assert.equal(v(['나'], ['나'], 'start'), 'there'); assert.equal(v(['가'], ['나', '가'], 'start'), 'gone'); assert.equal(v(['다', '가'], ['나', '가']), null, '빠진 글이 있다고 보려면 끝까지 맞거나 넉넉히 맞아야 한다'); assert.equal(v(['다', '라'], ['나', '가']), null);
  assert.equal(v(['다', '계속'], ['계속', '가']), null, '끝 줄이 같아도 앞 글이 다르면 다른 대화다(사람이 여러 글을 되돌렸다)');
  assert.equal(v(['가', '계속', '계속'], ['계속', '계속', '가']), 'there'); assert.equal(v(['가', '계속'], ['계속', '계속', '가'], 'start'), 'gone'); assert.equal(v(['다', '계속'], ['계속', '계속', '가']), null);
  assert.equal(v(['계속', '계속'], ['계속', '계속'], 'start'), 'there'); assert.equal(v(['계속'], ['계속', '계속'], 'start'), 'gone'); assert.equal(v(['계속', '계속', '계속'], ['계속', '계속'], 'start'), null);
  // 목록에 있는지 모르는 줄(null)은 있어도 없어도 맞는다. 그 줄 너머의 같은 글까지 센다
  for (const mid of [[], ['/명령']]) { assert.equal(v(['가', ...mid, '나'], ['나', null, '가']), 'there'); assert.equal(v(['가', '계속', ...mid, '계속'], ['계속', null, '계속', '가']), 'there'); assert.equal(v(['가', '계속', ...mid], ['계속', null, '계속', '가']), 'gone'); }
  // 압축 뒤에는 목록이 거기서 끝날 수 있다
  for (const l of [['나'], ['/compact', '나'], ['가', '나'], ['가', '/compact', '나']]) assert.equal(v(l, ['나', null, CUT, null, '가']), 'there', l.join()); assert.equal(v(['가', '/compact'], ['나', null, CUT, null, '가']), 'gone'); assert.equal(v(['다', '라', '마', '나'], ['나', CUT, '가']), null);
  assert.equal(v(['계속'], ['계속'], 'open'), null, '더 앞을 모른다');
  const cut = (t) => ({ text: t, cut: true, on: false, current: false }), A = '같은 앞부분이 길게 이어지는 글 하나', B = '같은 앞부분이 길게 이어지는 글 둘';
  assert.equal(v(['가', cut('같은 앞부분이 길게 이어')], [B, A, '가']), 'gone', '잘려 보이는 두 글도 수로 가른다'); assert.equal(v(['가', cut('같은 앞부분이 길게 이어'), cut('같은 앞부분이 길게 이어')], [B, A, '가']), 'there');
});
test('기록에는 끝 글로 보이지만 이미 빠진 글: 같은 글인 앞 대화를 지우지 않고 화면만 닫고 보낸다', async () => {
  const f = fake(); f.prompt(OLD); f.answered = false; f.turn(true); await f.press('esc'); await f.press('ctrl+c'); f.keys.length = 0; // 같은 글을 또 보내고, 답이 없을 때 멈추고, 돌아온 글을 지웠다
  const r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!f.keys.includes('1') && !f.keys.includes('2') && !f.taken, f.keys.join()); assert.deepEqual(await f.users(), ['첫 지시', OLD, NEW]); f.free();
  const g = fake(); g.hook = (k) => (k === 'ctrl+c' ? false : undefined); assert.equal((await g.go()).at, 'taken'); g.hook = null; g.box = ''; g.taken = false; g.keys.length = 0; // 거두고 못 보낸 뒤 연필을 다시 눌렀다
  assert.equal((await g.go()).ok, true); assert.ok(!g.taken); assert.deepEqual(await g.users(), ['첫 지시', NEW]); g.free();
});
test('같은 글이 이어져도 끝 글만 거둔다', async () => {
  const f = fake(); f.answer('답'); f.turn(false); f.prompt(OLD); f.answer('또 답'); await f.go(); assert.ok(f.taken); assert.deepEqual(await f.users(), ['첫 지시', OLD, NEW]); f.free();
});
test('동작 화면이 열린 채 세션을 닫거나 도구를 다시 연다: 화면을 닫기 전에는 /exit를 넣지 않는다', async () => {
  let f = fake({ files: true }), done; f.hook = (k) => { if (k === 'enter' && !done) { f.b.killing.add('s1'); done = nap(20).then(() => f.b.takeBack.settle(f.s)).then((ok) => { assert.equal(ok, true); assert.equal(f.page, null); }); } };
  const r = await f.go(); assert.deepEqual([r.ok, r.reason], [false, 'gone']); await done; f.free();
  f = fake(); f.page = 'act'; f.sel = 1; assert.equal(await f.b.takeBack.settle(f.s), true, '사람이 연 화면도 닫고 끝낸다'); assert.equal(f.page, null); assert.ok(!f.wrong);
  f = fake(); f.page = 'act'; f.sel = 1; f.hook = () => false; assert.equal(await f.b.takeBack.settle(f.s), false, '닫히지 않으면 키를 넣지 않는다');
  f = fake(); const w = new WorkerTools({ b: f.b }); let opened = 0; w.reopen = async () => { opened++; return true; };
  f.hook = async (k) => { if (k === 'up') { assert.equal(await w.reopenSoon(f.s, 'tools'), 'turn_end'); w.onSession(f.s, { state: 'ready' }); } }; assert.equal((await f.go()).ok, true); assert.equal(opened, 0); w.onSession(f.s, { state: 'ready' }); assert.equal(opened, 1);
});
test('판이 다시 뜬 뒤 화면을 닫을 때까지 대기열이 기다린다. 화면을 못 읽어도 자리를 잃지 않는다', async () => {
  let f = fake({ limits: { again: 20 } }); f.page = 'act'; f.sel = 1; f.s.rt.takeBack = { at: 1, draft: { kind: 'claude', how: 'stash', text: '쓰다 만 글', rows: 1 } }; f.stash = '쓰다 만 글';
  const d = f.b.queue.enqueue('s1', '기다리던 글', { origin: { kind: 'agent', session: 'x' } }); f.b.queue.pump(); await nap(30); assert.deepEqual([d.reason, f.sent.length], ['taking_back', 0]);
  await f.b.takeBack.recover(); assert.equal(f.box, '쓰다 만 글', '치워 둔 글도 돌아온다'); await nap(150); assert.deepEqual(f.sent, ['기다리던 글']); f.free();
  f = fake({ limits: { again: 20 } }); const read = f.b.adapter.readScreen; f.hook = (k) => { if (k === 'enter') f.b.adapter.readScreen = async () => { throw new Error('연결 끊김'); }; };
  const r = await f.go(); assert.equal(r.ok, false); assert.equal(f.page, 'act'); assert.ok(f.b.takeBack.holds('s1'), '닫지 못한 동안 붙잡는다'); f.hook = null; f.b.adapter.readScreen = read; await nap(200); f.free();
  f = fake({ limits: { again: 5 } }); f.page = 'act'; f.sel = 1; f.s.rt.takeBack = { at: 1 }; f.hook = () => false; await f.b.takeBack.recover(); await nap(2200); assert.ok(!f.b.takeBack.holds('s1'), '끝내 닫히지 않으면 놓는다(대기열은 창 검사로 기다린다)'); assert.ok(!f.wrong);
});
test('보내지 못했다고 말한 글은 나중에 혼자 들어가지 않는다: 시간이 넘거나 세션이 사라져도 취소한다', async () => {
  for (const [why, set, limits] of [['timeout', () => {}, { all: 500, send: 5000 }], ['gone', (f) => setTimeout(() => { f.s.rt.term.present = false; }, 60), {}]]) {
    const f = fake({ limits }); f.hook = (k) => { if (k === 'ctrl+c') { f.b.adapter.connected = false; set(f); } }; const r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'taken', why]); assert.equal(f.b.store.getDelivery(r.deliveryId).status, 'cancelled');
    f.b.adapter.connected = true; f.s.rt.term.present = true; f.b.queue.pump(); await nap(40); assert.equal(f.sent.length, 0, why);
  }
});
test('되돌리는 키 뒤에 결과를 못 보면 unsure다. 접힌 글과 섞여 돌아와도 알아본다', async () => {
  let f = fake(); f.hook = (k) => { if (k === '1') { f.page = null; f.box = '전혀 다른 글'; return false; } return undefined; }; let r = await f.go(); assert.deepEqual([r.at, r.reason], ['unsure', 'not_seen']); f.free();
  f = fake({ limits: { all: 700, box: 5000 } }); f.hook = (k) => { if (k === '1') { f.page = null; return false; } return undefined; }; r = await f.go(); assert.deepEqual([r.at, r.reason], ['unsure', 'timeout']); f.free();
  assert.ok(boxIs('[Pasted text #1 +20 lines] 이것을 고쳐 줘', '긴 글\n'.repeat(20) + '이것을 고쳐 줘', { folded: true })); assert.ok(!boxIs('[Pasted text #1 +20 lines] 다른 말', '긴 글\n'.repeat(20) + '이것을 고쳐 줘', { folded: true }));
});
test('쓰다 만 글: 치워 둘 수 없으면 시작하지 않고 지우지 않는다. 돌려놓지 못하면 말하고 판 기록에 남긴다', async () => {
  let f = fake({ box: '쓰다 만 글' }); f.s.userStash = true; let r = await f.go(); assert.deepEqual([r.at, r.reason, f.box, f.keys.length], ['none', 'draft', '쓰다 만 글', 0]);
  f = fake({ box: '쓰다 만 글', working: true }); f.hook = (k) => { if (k === 'esc' && f.working) { f.turn(false); f.box = '알 수 없는 글'; return false; } return undefined; }; r = await f.go();
  assert.deepEqual([r.at, r.reason, r.draft, f.stash], ['stopped', 'box', 'stashed', '쓰다 만 글']); f.free();
  f = fake({ box: '쓰다 만 글', limits: { all: 40 } }); const put = f.b.adapter.sendText; f.b.adapter.sendText = async (p, t) => { if (t === '\x13' && f.box) await nap(120); return put(p, t); }; r = await f.go(); assert.equal(r.reason, 'timeout'); assert.equal(f.box, '쓰다 만 글', '비키는 중에 시간이 넘어도 돌아온다'); f.free();
});
test('느린 터미널: 화면이 바뀌는 것을 본 뒤에만 Esc를 다시 눌러 되돌아가기를 도로 열지 않는다', async () => {
  const f = fake({ limits: { page: 400 } }), press = f.press; f.quote = '다른 글'; let slow = false; f.press = async (k) => { if (f.page === 'act') slow = true; if (k === 'esc' && slow) { f.keys.push(k); setTimeout(() => { if (f.page === 'act') f.page = 'list'; else if (f.page === 'list') f.page = null; else if (f.esc) f.page = 'list'; else f.esc = true; }, 60); return; } await press(k); };
  const r = await f.go(); assert.equal(r.reason, 'other_quote'); await nap(150); f.free();
});

test('같은 글 사이에 목록에 없는 줄(백그라운드 끝남, 명령 출력)이 끼어도 앞 대화를 지우지 않는다', async () => {
  for (const line of ['<task-notification>끝났다</task-notification>', '<local-command-stdout>x</local-command-stdout>']) {
    const f = fake(); f.put({ type: 'user', message: { role: 'user', content: line } }); f.answer('알림의 답'); f.turn(false); f.prompt(OLD); f.answered = false; f.turn(true); await f.press('esc'); await f.press('ctrl+c'); f.keys.length = 0;
    const r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!f.taken && !f.keys.includes('1'), f.keys.join()); assert.ok((await f.users()).includes(OLD)); f.free();
  }
});
test('거두다 만 옛 글이 입력 칸에 남았으면 다시 누를 때 지운다. 치워 둔 사람의 글을 덮지 않는다', async () => {
  const f = fake({ box: '쓰다 만 글' }); f.hook = (k) => (k === 'ctrl+c' ? false : undefined); let r = await f.go(); assert.deepEqual([r.at, r.reason, r.draft, f.stash, f.box], ['taken', 'box', 'stashed', '쓰다 만 글', OLD]); assert.ok(f.b.draftIo && f.s.rt.boardStash, '대기열의 비키기도 그 위에 치워 두지 않는다');
  f.hook = null; f.taken = false; r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!f.taken); assert.equal(f.box, '쓰다 만 글', '새 글이 들어가며 돌아온다'); assert.ok(!f.s.rt.boardStash, '돌아왔으면 다음에는 다시 치워 둘 수 있다'); assert.deepEqual(await f.users(), ['첫 지시', NEW]);
});
test('동작 화면이 열린 채 터미널 연결이 끊겼다 붙으면 화면을 닫고 치워 둔 글을 돌려놓는다', async () => {
  const f = fake({ box: '쓰다 만 글', limits: { again: 10 } }); f.hook = (k) => { if (k === 'enter') { f.b.adapter.connected = false; f.s.rt.term.present = false; f.s.rt.exit = { kind: 'terminal_stopped', at: Date.now() }; } }; // onTermDisconnected가 남기는 모습
  const r = await f.go(); assert.equal(r.reason, 'gone'); assert.equal(f.page, 'act'); assert.ok(f.b.takeBack.holds('s1')); await nap(60); assert.ok(f.b.takeBack.holds('s1'), '끊긴 동안에는 자리를 지우지 않는다');
  f.hook = null; f.b.adapter.connected = true; await f.b.takeBack.recover(); assert.ok(f.b.takeBack.holds('s1'), '다시 맞추기 전에는 끝난 것으로 치지 않는다'); f.s.rt.term.present = true; f.s.rt.exit = null; await f.b.takeBack.recover(); assert.equal(f.box, '쓰다 만 글'); f.free();
});
test('화면을 끝내 못 읽어 놓을 때 치워 둔 글을 판 기록에 남긴다', async () => {
  const f = fake({ limits: { again: 5 } }); f.s.rt.takeBack = { at: 1, draft: { kind: 'claude', how: 'stash', text: '쓰다 만 글', rows: 1 } }; f.b.adapter.readScreen = async () => { throw new Error('못 읽음'); }; const seen = []; const add = f.b.store.addEvent.bind(f.b.store); f.b.store.addEvent = (s, t, x) => { seen.push([t, x]); return add(s, t, x); };
  await f.b.takeBack.recover(); for (let i = 0; i < 100 && f.b.takeBack.holds('s1'); i++) await nap(20); assert.ok(!f.b.takeBack.holds('s1')); assert.ok(seen.some(([t, x]) => t === 'delivery_draft' && x.text === '쓰다 만 글'));
});
test('사람이 터미널에서 여러 글을 되돌린 뒤: 끝 글이 같아도 남은 앞 대화를 지우지 않는다', async () => {
  const f = fake(); f.prompt('다른 지시'); f.answer('답'); f.prompt(OLD); f.answer('또 답'); f.turn(false); // 기록: 첫 지시, OLD, 다른 지시, OLD. 터미널에서는 다른 지시 앞으로 되돌렸다
  f.list = ['첫 지시', OLD, '(current)']; const r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!f.taken && !f.keys.includes('enter')); assert.deepEqual(f.sent, [NEW]); f.free(); // 거두려던 글은 이미 빠져 있다: 아무것도 되돌리지 않고 보낸다
});

// ---------- 낮은 화면 검토에서 나온 자리 ----------
test('위 대화에 옮겨 적힌 입력 칸이나 가로줄로 시작하는 글이 있어도 열린 되돌아가기 화면을 알아본다', async () => {
  const quoted = '● 화면은 이렇습니다\n  ' + RULE + '\n  ❯ 예\n  ' + RULE + '\n\n';
  for (const n of ['act-files', 'list', 'low-1', 'p12-act']) assert.equal(claudeDialog(quoted + shot(n)), 'rewind', n);
  assert.equal(claudeDialog(quoted + shot('after-esc')), null);
  const lined = shot('low-1').replace('    숫자 7만 답해 줘.', '    ' + '─'.repeat(40)); assert.equal(rewindPage(lined), 'list'); assert.ok(claudeDialog(lined)); assert.equal(rewindList(lined).rows.length, 4);
  const f = fake(); f.prompt('─'.repeat(30) + '\n표'); f.answer('답'); f.prompt(OLD); f.answer('답'); f.turn(false); f.list = ['첫 지시', OLD, '─'.repeat(30) + '…', OLD, '(current)']; f.quote = OLD;
  f.b.adapter.paneKeys = async (p, ks) => { for (const k of ks) { await f.press(k); if (f.taken) f.list = null; } }; const r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); f.free();
});
test('그리는 도중의 한 장면을 닫힌 것으로 읽지 않는다', async () => {
  const f = fake(); f.quote = '다른 글'; const real = f.screen; let half = 0;
  f.hook = (k) => { if (k === 'esc' && f.page === 'act') half = 1; }; f.screen = () => (half && half++ < 3 ? '● 답\n\n그리는 중 ' + half : real()); f.b.adapter.readScreen = async () => f.screen();
  const r = await f.go(); assert.deepEqual([r.at, r.reason], ['none', 'other_quote']); f.free();
  assert.equal(rewindPage('● 답\n' + TOP + '\n  Rewind\n'), 'list', '제목만 그려졌다');
  assert.equal(rewindPage(TOP + '\n  later changes by anyone. Bash changes to      ↑\n  other files are not undone.                   ↓'), 'act', '경고만 보인다');
});
test('줄 하나만 보이는 화면에서 두 번 먹은 키를 이미 빠진 글로 읽지 않는다. 정말 빠졌으면 현재 줄까지 내려가 확인한다', async () => {
  const more = (f, ...l) => { for (const x of ['셋', '넷', ...l]) { f.prompt(x); f.answer('답'); } f.turn(false); return f; };
  let f = more(fake({ fit: 0 })); let n = 0; f.hook = (k) => { if (k === 'up' && !n++) f.sel--; }; let r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'small'], JSON.stringify(r)); assert.ok(!f.sent.length); f.free();
  f = more(fake({ fit: 0 }), '다섯', '여섯'); f.hook = (k) => (k === 'ctrl+c' ? false : undefined); assert.equal((await f.go()).at, 'taken'); f.hook = null; f.box = ''; f.taken = false; f.keys.length = 0; // 거두고 못 보낸 뒤 다시
  r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!f.taken && f.keys.includes('down')); assert.deepEqual(await f.users(), ['첫 지시', OLD, '셋', '넷', '다섯', NEW]); f.free();
  f = more(fake({ fit: 0 })); f.hook = (k) => (k === 'ctrl+c' ? false : undefined); assert.equal((await f.go()).at, 'taken'); f.hook = null; f.box = ''; f.taken = false; r = await f.go(); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'small'], '몇 줄 안 되는데 목록의 끝을 알 수 없다: 빠졌다고 단정하지 않는다'); assert.ok(!f.sent.length); f.free();
});
test('목록에 달리 보이는 메시지를 모르는 명령 줄로 넘겨 이미 빠졌다고 보지 않는다', () => {
  const row = (text) => ({ text, cut: false, on: false, current: false }), find = (l, texts) => rewindFind(l.map(row), true, { texts, end: 'start' });
  assert.equal(find(['이 굵은 글', '앞 글', '가'], ['이 <b>굵은</b> 글', null, '앞 글', '가']), null); assert.equal(find(['/compact', '앞 글', '가'], ['나', null, '앞 글', '가']), 'gone'); assert.deepEqual(find(['나', '! echo hi', '앞 글'], ['나', null, '앞 글']), { i: 0 });
});
test('돌려놓지 못한 글의 표시는 판을 다시 띄워도 남고, 명령이 아닌 글이 들어갈 때 지워진다', () => {
  const rt = newRuntime({ kind: 'claude', hooked: true }); rt.boardStash = 5; const back = JSON.parse(JSON.stringify(rt)); assert.equal(back.boardStash, 5);
  applyHook(back, { hook_event_name: 'UserPromptSubmit', prompt: '/cost' }); assert.equal(back.boardStash, 5); applyHook(back, { hook_event_name: 'UserPromptSubmit', prompt: '이어서' }); assert.equal(back.boardStash, null);
});

// ---------- 앞 메시지 고쳐 다시 보내기 ----------
const stack = (o = {}, ...more) => { const f = fake({ ...o, working: false }); for (const x of more) { f.prompt(x); f.answer('답'); } f.turn(false); if (o.working) { f.prompt('끝 글'); f.answered = !!o.said; if (o.said) f.answer('도는 답'); f.turn(true); } return f; };
test('앞 메시지: 뒤의 대화 수를 먼저 알려 주고, 그 글 앞으로 되돌린 뒤 새 글이 들어간다', async () => {
  for (const o of [{}, { fit: 2 }, { fit: 0 }, { files: true }, { fit: 3, flat: 8, files: true }]) {
    const f = stack(o, '셋', '넷', '다섯'); const r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify([o, r])); assert.equal(f.check.n, 3); assert.equal(f.check.files, false); assert.equal(r.files, undefined);
    assert.deepEqual(await f.users(), ['첫 지시', NEW]); assert.deepEqual(f.sent, [NEW]); assert.ok(!f.code); f.free();
  }
  const f = stack({}, '셋'); const r = await f.older('첫 지시'); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(await f.users(), [NEW], '대화의 첫 글'); f.free();
});
test('앞 메시지: 세션 글과 판 알림은 따로 센다. 사람이 보낸 글에만 연필이 있고 명령·그림에는 없다', async () => {
  const f = fake(); f.prompt('[Atrium] 관계: 하위\n할 일'); f.answer('답'); f.prompt('[Atrium] 하위가 끝났다'); f.answer('답'); f.prompt('! echo hi'); f.prompt('<command-name>/cost</command-name>'); f.put({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '그림 글' }, { type: 'image', source: {} }] } }); f.prompt('<task-notification>\n끝'); f.answer('답'); f.turn(false);
  const l = (await f.read()).messages.filter((m) => m.role === 'user'); assert.deepEqual(l.filter((m) => m.ed).map((m) => m.text), ['첫 지시', OLD]); assert.equal((await f.read()).edit, null);
  const r = await f.read(), m = r.messages.find((x) => x.text === OLD), c = await f.b.takeBack.check({ session: 's1', rec: r.rec, seq: m.seq }); assert.deepEqual([c.ok, c.n, c.sessions, c.boards], [true, 4, 1, 1]);
  assert.equal((await f.b.takeBack.check({ session: 's1', rec: 'x', seq: m.seq })).reason, 'changed'); assert.equal((await f.b.takeBack.check({ session: 's1', rec: r.rec, seq: m.seq + 1 })).reason, 'changed'); assert.deepEqual(f.keys, []);
});
test('앞 메시지: 확인한 뒤 새 글이 들어왔거나 목록이 기록과 다르면 바뀐 것 없이 그만둔다', async () => {
  let f = stack({}, '셋'); f.between = () => { f.prompt('그새 온 글'); f.answer('답'); f.turn(false); }; let r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['none', 'changed']); assert.deepEqual(f.keys, []); f.free();
  f = stack({}, '셋', '넷'); f.list = ['첫 지시', OLD, '모르는 글', '넷', '(current)']; r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['none', 'other_row']); assert.ok(!f.sent.length); f.free();
  f = stack({}, '셋', '넷'); f.quote = '셋'; r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['none', 'other_quote']); f.free();
  f = stack({}, '셋', '넷'); f.actions = ['Summarize from here', 'Summarize up to here', 'Never mind']; r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['none', 'no_actions']); f.free();
});
test('앞 메시지: 같은 글이 여럿이면 위아래 이웃으로 자리가 하나일 때만 고른다', async () => {
  let f = stack({}, OLD, OLD, '끝'); let r = await f.older(OLD, { nth: 1 }); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(f.check.n, 2); assert.deepEqual(await f.users(), ['첫 지시', OLD, NEW]); f.free();
  f = stack({ fit: 2 }, OLD, OLD, '끝'); r = await f.older(OLD, { nth: 0 }); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(await f.users(), ['첫 지시', NEW]); f.free();
  f = stack({}, OLD, OLD, '끝'); f.list = ['첫 지시', OLD, OLD, '끝', '(current)']; r = await f.older(OLD, { nth: 1 }); assert.deepEqual([r.ok, r.reason], [false, 'other_row'], '목록에 하나 모자라 어느 것인지 모른다'); f.free();
  f = stack({ fit: 0 }, OLD, OLD, '끝'); r = await f.older(OLD, { nth: 1 }); assert.deepEqual([r.ok, r.reason], [false, 'small'], '줄 하나 화면의 같은 글'); f.free();
});
test('앞 메시지: 압축 앞의 글은 목록에 있으면 되고, 목록이 압축에서 끝나면 까닭을 말한다', async () => {
  const cut = (f) => { f.put({ type: 'system', subtype: 'compact_boundary', content: 'x' }); f.put({ type: 'user', isCompactSummary: true, message: { role: 'user', content: '요약' } }); f.prompt('/compact'); f.prompt('압축 뒤'); f.answer('답'); f.turn(false); return f; };
  let f = cut(stack({}, '셋')); let r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify(r)); f.free();
  f = cut(stack({}, '셋')); f.list = ['/compact', '압축 뒤', '(current)']; r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['none', 'compacted'], JSON.stringify(r)); f.free();
});
test('앞 메시지, 턴이 도는 중: 멈추고 한다. 멈추며 돌아온 끝 글은 비우고, 거두지 못했으면 돌려놓는다', async () => {
  let f = stack({ working: true, said: true }, '셋'); let r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(await f.users(), ['첫 지시', NEW]); f.free();
  f = stack({ working: true }, '셋'); r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(f.check.n, 2); assert.deepEqual(await f.users(), ['첫 지시', NEW]); assert.equal(f.box, ''); f.free();
  f = stack({ working: true }, '셋'); f.quote = '다른 글'; const paste = f.b.adapter.sendText; f.b.adapter.sendText = async (p, t) => { const m = /^\x1b\[200~([\s\S]*)\x1b\[201~$/.exec(t); if (m) f.box += m[1]; else await paste(p, t); };
  r = await f.older(OLD); assert.deepEqual([r.at, r.reason, f.box], ['stopped', 'other_quote', '끝 글'], JSON.stringify(r)); assert.ok(!f.s.rt.boardStash); f.free();
  f.quote = null; r = await f.older(OLD); assert.equal(r.ok, true, '다시 누르면 된다 ' + JSON.stringify(r)); assert.deepEqual(await f.users(), ['첫 지시', NEW]); f.free();
});
test('앞 메시지: 거뒀지만 보내지 못한 뒤 다시 하면 이미 빠진 것을 알아본다', async () => {
  const f = stack({}, '셋', '넷'); f.hook = (k) => (k === 'ctrl+c' ? false : undefined); let r = await f.older(OLD); assert.deepEqual([r.at, r.reason], ['taken', 'box']); f.hook = null; f.box = '';
  r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(f.sent, [NEW]); assert.deepEqual(f.rows(), ['첫 지시', NEW, '(current)']); f.free();
});
test('앞 메시지의 파일 되돌리기: 켰을 때만 고르고, 내놓지 않으면 대화만, 하네스가 실패를 알리면 그렇게 말한다', async () => {
  const wrote = (f) => { f.put({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: 'a.txt', content: 'x' } }] } }); f.answer('썼다'); f.turn(false); return f; };
  let f = wrote(stack({ files: true }, '셋')); f.both = true; let r = await f.older(OLD, { files: true }); assert.deepEqual([r.ok, r.files, f.code, f.check.files], [true, 'restored', 1, true], JSON.stringify(r)); assert.deepEqual(await f.users(), ['첫 지시', NEW]); f.free();
  f = wrote(stack({ files: true, fit: 2, flat: 6 }, '셋')); f.both = true; r = await f.older(OLD, { files: true }); assert.deepEqual([r.ok, r.files, f.code], [true, 'restored', 1], JSON.stringify(r)); f.free();
  f = stack({}, '셋'); r = await f.older(OLD, { files: true }); assert.deepEqual([r.ok, r.files], [true, 'none'], JSON.stringify(r)); f.free();
  f = wrote(stack({ files: true }, '셋')); f.both = f.failed = true; r = await f.older(OLD, { files: true }); assert.deepEqual([r.ok, r.files], [true, 'failed'], JSON.stringify(r)); f.free();
  f = wrote(stack({ files: true }, '셋')); f.both = true; r = await f.older(OLD); assert.ok(r.ok && !f.code && r.files === undefined, '끄면 대화만'); f.free();
  f = fake({ files: true }); f.both = true; r = await f.go({ files: true }); assert.ok(r.ok && !f.code, '끝 메시지에는 없다'); f.free();
});
test('목록의 줄이 기록과 달리 보이면, 같은 글이 되풀이되어도 다른 줄을 고르거나 이미 빠졌다고 하지 않는다', async () => {
  // 대화 O T X O (T): X가 목록에 달리 보인다
  for (const more of [[], ['T글']]) { const f = stack({}, 'T글', '이 <b>굵은</b> 글', OLD, ...more); f.list = ['첫 지시', OLD, 'T글', '이 굵은 글', OLD, ...more, '(current)']; const r = await f.older('T글', { nth: 0 }); assert.deepEqual([r.ok, r.at, r.reason], [false, 'none', 'other_row'], JSON.stringify([more, r])); assert.ok(!f.taken && !f.sent.length); f.free(); }
  // 그림만 있는 글은 기록에서 글을 모른다
  const g = stack({}, 'T글'); g.put({ type: 'user', message: { role: 'user', content: [{ type: 'image', source: {} }] } }); g.answer('답'); g.prompt(OLD); g.answer('답'); g.turn(false); g.list = ['첫 지시', OLD, 'T글', '[Image]', OLD, '(current)']; const q = await g.older('T글'); assert.deepEqual([q.ok, q.reason], [false, 'other_row'], JSON.stringify(q)); g.free();
  // O T O T 끝: 사람이 터미널에서 둘째 O 앞으로 되돌렸다. 첫째 T를 거두지 않는다
  const h = stack({}, 'T글', OLD, 'T글', '끝'); h.list = ['첫 지시', OLD, 'T글', '(current)']; const r = await h.older('T글', { nth: 1 }); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!h.taken && !h.keys.includes('enter')); h.free();
});
test('앞 메시지: 쓰다 만 글이 있고 끝 글이 돌아올 턴이면 멈추기 전에 그만둔다. 파일을 켰는데 손대지 못했으면 그렇게 말한다', async () => {
  let f = stack({ working: true, box: '쓰다 만 글' }, '셋'); let r = await f.older(OLD); assert.deepEqual([r.ok, r.at, r.reason, f.box], [false, 'none', 'draft', '쓰다 만 글'], JSON.stringify(r)); assert.ok(f.working && !f.keys.includes('esc')); f.b.takeBack.holds('s1');
  f = stack({ working: true, said: true, box: '쓰다 만 글' }, '셋'); r = await f.older(OLD); assert.equal(r.ok, true, JSON.stringify(r)); f.free();
  f = stack({ files: true }, '셋'); f.both = true; f.hook = (k) => (k === 'ctrl+c' ? false : undefined); r = await f.older(OLD); assert.equal(r.at, 'taken'); f.hook = null; f.box = ''; r = await f.older(OLD, { files: true }); assert.deepEqual([r.ok, r.files, f.code], [true, 'skipped', undefined], JSON.stringify(r)); f.free();
});
test('같은 글이 되풀이되는 긴 대화: 줄 수로 짝이 정해지면 끝까지 올라가지 않는다. 명령이 아주 많아도, 같은 줄이 다시 적혀도 된다', async () => {
  const f = stack({ fit: 4 }, ...Array(28).fill(0).map((_, i) => (i % 2 ? '나 글' : '가 글'))); let r = await f.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(f.keys.filter((k) => k === 'up').length <= 2, f.keys.join()); assert.equal(f.rows().length, 31); f.free();
  const row = (text) => ({ text, cut: false, on: false, current: false }), many = Array(20000).fill(null);
  assert.deepEqual(rewindFind([row('나'), row('/a'), row('가')], true, { texts: ['나', ...many, '가'], end: 'start', at: 0 }), { i: 0 });
  // 줄 수가 빠진 글이 없을 때와 맞지 않으면 수로 짝을 버리지 않는다
  assert.equal(rewindFind(['T', 'O'].map(row), true, { texts: ['T', 'O', 'T', 'O'], end: 'start', at: 0 }, 2), 'gone'); assert.equal(rewindFind([row('T')], false, { texts: ['T', 'O', 'T', 'O'], end: 'start', at: 0 }, 2), 'more');
  const g = fake(), file = g.s.rt.transcriptPath, l = fs.readFileSync(file, 'utf8').trim().split('\n').at(-1); fs.appendFileSync(file, l + '\n'); r = await g.go(); assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(g.taken); g.free();
});
