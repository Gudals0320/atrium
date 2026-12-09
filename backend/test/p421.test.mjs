// P421 영어 전환 U5 봇: merger 글·merger 안내·할 일 정리 프롬프트가 받는 쪽 언어를 따른다(영어 판 사용자에게 한국어가 나오지 않게, 2026-12-01 사용자 요청).
// 받는 쪽: merger 일 글·머리·안내 = merger 세션 언어, 부모·워커·맡긴 세션에게 가는 알림 = 그 세션의 언어, 할 일 정리 = 부를 때의 판 언어.
// 불변식: 영어로 지은 글에는 한글이 없다(ASCII 입력일 때). 한국어 글은 P421 전과 같다(옛 시험 p267·p285·p290·p316·p325·p328·p410·p510이 한국어 판으로 지킨다).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { promptTask } from '../src/text.mjs';
import * as MG from '../src/merger.mjs';
import { tidyPrompt, parseTidy, TodoTidy } from '../src/todo-tidy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const noKo = (s, what) => assert.ok(!HANGUL.test(String(s)), what + ': 한글이 있다: ' + String(s).match(/.{0,40}[\uAC00-\uD7A3].{0,40}/s)?.[0]);

test('P421 merger 순수 글: en은 한글 없음, 같은 열쇠의 ko는 P421 전 글', async () => {
  const job = { child: 'w1', parent: 'lead', worktree: 'C:/r/.claude/worktrees/w1', branch: 'worktree-w1', tip: 'abc', ahead: 2, dirty: 0, target: 'dev', holder: null, mergerWorktree: 'C:/r/.atrium/merge/dev', where: 'worktree', push: false, guide: 'docs/merge.md', configSource: null, problems: ['unknown field: x'], doneText: 'done. User gets: a button',
    brief: { dir: 'C:/b', files: [{ name: 'a.md' }, { name: 'b.md' }], followups: 1 },
    review: { round: 2, rounds: 2, base: 'b0', prev: { merger: 'm', unit: 'u1', text: 'fix it' }, laneLines: MG.laneLinesFor(null, [], 'en'), spec: 'do x', followups: [{ at: Date.now(), from: 'lead', text: 'also y' }] } };
  const en = MG.mergeJobText({ ...job, lang: 'en' });
  noKo(en, 'mergeJobText');
  assert.match(en, /^Merge: @w1 \(worktree-w1 → dev\)/); assert.match(en, /## @w1's done report\ndone\. User gets: a button$/);
  assert.match(en, /not checked out anywhere: your worktree checks it out/); assert.match(en, /push to the remote \(push\): off/);
  assert.equal(MG.childDoneOf(en), 'done. User gets: a button', '영어 머리 아래가 done 글');
  assert.match(MG.mergeJobText({ ...job, lang: 'ko' }), /^병합: @w1 \(worktree-w1 → dev\)[\s\S]*## @w1의 done 글/);
  const h = MG.mergeHeader({ unitId: 'u9', parent: 'lead', child: 'w1', review: true, lang: 'en' });
  noKo(h, 'mergeHeader'); assert.equal(h.split('\n').length, 3);
  assert.ok(h.startsWith('[Atrium] Relationship: you are the merger'));
  assert.equal(promptTask(h + '\n\n' + en), en, '관계 줄(Relationship:) 묶음은 떼고 일 글만 지시로');
  assert.match(h, /atrium done ok "merged <hash> …"/); assert.match(h, /--to worker/);
  const dh = MG.discardHeader({ unitId: 'u8', child: 'w2', lang: 'en' }); noKo(dh, 'discardHeader'); assert.equal(promptTask(dh + '\n\nx'), 'x');
  const dj = MG.discardJobText({ child: 'w2', root: '/r', worktree: '/r/wt', branch: 'b', tip: 't', target: 'dev', ahead: 1, dirty: 0, keepBranch: false, force: true, lang: 'en' });
  noKo(dj, 'discardJobText'); assert.match(dj, /^Cleanup: @w2 \(b, discarded without merging\)/); assert.match(dj, /worktree remove --force \/r\/wt/); assert.match(dj, /then `git -C \/r branch -D b`/);
  noKo(MG.MERGE_CHILD_TAIL.en, 'MERGE_CHILD_TAIL.en'); assert.match(MG.MERGE_CHILD_TAIL.en, /"User gets: …"/);
  assert.equal(MG.MERGE_CHILD_TAIL.ko, '브랜치에서 일했으면 done ok 뒤 보드가 너를 재우고 병합을 merger에게 맡긴다: done 글에 브랜치, 끝 커밋, 돌린 시험과 결과, 사용자가 얻는 것 한 줄을 적는다.');
  noKo(MG.fixTail({ round: 1, rounds: 2, lang: 'en' }), 'fixTail');
  assert.match(MG.fixTail({ round: 1, rounds: 2 }), /^merger가 고칠 것을 보냈다\(1\/2\)/, 'lang 없는 옛 고칠 것 일(P421 전)은 한국어 머리');
  const lane = { no: 3, items: ['M1.1', 'M1.2'] };
  for (const s of [
    MG.fixOpenLine({ fix: 'u2', child: 'w1', lang: 'en' }),
    MG.heldText({ held: 'cap', merger: 'm', child: 'w1', src: 'u1', unitId: 'u3', round: 2, rounds: 2, lane, text: 'fix', report: 'C:/r/x.md', lang: 'en' }),
    MG.heldText({ held: 'invalid', merger: 'm', child: 'w1', src: 'u1', unitId: 'u3', round: 1, rounds: 2, lane: null, why: 'gone', lang: 'en' }),
    MG.goSkip('passed.', 'en'), MG.skipLine('x', 'en'),
    ...MG.mergeFailLines({ child: 'w1', worktree: 'C:\\r\\wt', branch: 'b', merger: 'm', lang: 'en' }),
    MG.mergeUnverifiedLine({ merger: 'm', child: 'w1', tip: 'abcdef1234', target: 'dev', hash: '0123456789', contains: false, lang: 'en' }),
    MG.mergeUnverifiedLine({ merger: 'm', child: 'w1', tip: 'abcdef1234', target: 'dev', hash: null, contains: null, lang: 'en' }),
    MG.mergeFallbackLine('no harness', 'en'), MG.noKindWhy({ set: {}, kinds: [{ kind: 'claude', installed: false }, { kind: 'pi', installed: null }], lang: 'en' }),
    MG.kindsLine([{ kind: 'claude', installed: true }], 'en'), MG.briefLine({ dir: 'd', files: [{ name: 'a' }, { name: 'b' }], followups: 2 }, 'en'), MG.clipMore('x'.repeat(10), 3, 'en'),
    MG.homeNoteOf({ rt: { home: { path: '/w', branch: 'b' } }, git: { cwd: '/r' } }, 'w1', { gone: true, lang: 'en' }), MG.homeNoteOf({ rt: { home: { path: '/w', branch: 'b' } }, git: { cwd: '/r' } }, 'w1', { lang: 'en' }),
    MG.readMergerGuide('en'), MG.readReviewGuide('en'), MG.readMergerGuide('en', path.join(HERE, 'no-such.md')),
  ]) { noKo(s, String(s).slice(0, 40)); assert.ok(String(s).length > 0); }
  for (const s of [MG.fixOpenLine({ fix: 'u2', child: 'w1', lang: 'en' }), MG.heldText({ held: 'cap', merger: 'm', child: 'w1', src: 'u1', unitId: 'u3', round: 2, rounds: 2, lane, lang: 'en' }), MG.mergeFallbackLine('x', 'en')]) assert.ok(s.startsWith('[Atrium] '), s);
  assert.equal(MG.goSkip('passed.', 'ko'), '보지 말고 합친다(맡긴 세션이 넘김: passed)');
  // 안내: en 본문과 ko 본문(P421 전 merger-guide.md 그대로) 두 벌
  const g = MG.readMergerGuide('en');
  for (const re of [/^# Merger guide/, /ok = nothing more to look at/, /failed = the parent must look/, /could not merge:/, /merged, needs a fix:/, /decision needed:/, /merge --ff-only/, /Do not instruct the child/, /Cleanup: @<session>/]) assert.match(g, re);
  assert.match(MG.readMergerGuide('ko'), /^# merger 안내/); assert.match(MG.readReviewGuide('ko'), /^## 보고 합치기/); assert.match(MG.readReviewGuide('en'), /^## Review before merging/);
  assert.equal(MG.readMergerGuide('fr'), g, '모르는 말은 en');
});

test('P421 merge.json 문제 글과 하네스 목록 까닭: 판 언어, 사용자가 얻는 것은 "User gets"도', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p421-'));
  try {
    fs.mkdirSync(path.join(d, '.atrium'));
    fs.writeFileSync(path.join(d, '.atrium', 'merge.json'), JSON.stringify({ target: '-x', where: 'there', push: 'yes', guide: '../x', review: 1, model: '', effort: 'z', extra: 1 }));
    const en = MG.readMergeConfig(d, { lang: 'en' }); const ko = MG.readMergeConfig(d, { lang: 'ko' });
    assert.equal(en.problems.length, 8); assert.equal(ko.problems.length, 8);
    for (const p of en.problems) noKo(p, 'problem');
    assert.ok(ko.problems.includes('모르는 칸: extra'));
    assert.deepEqual(MG.readMergeConfig(d).problems, en.problems, '기본은 en');
    fs.writeFileSync(path.join(d, '.atrium', 'merge.json'), '{ no');
    assert.match(MG.readMergeConfig(d).problems[0], /^could not read \.atrium\/merge\.json \(JSON\)/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
  assert.deepEqual(await MG.readKinds(null), { kinds: [], read: false, why: 'the board has no harness list' });
  assert.equal((await MG.readKinds({ agentKinds: () => new Promise(() => {}) }, { timeoutMs: 20 })).why, 'read failed: no answer within 0.02s');
  assert.equal(MG.gainOf('p: branch b; tests ok; User gets: a faster board; record r.md'), 'a faster board');
  assert.equal(MG.gainOf('what the user gets: x'), 'x');
  assert.equal(MG.gainOf('a; 사용자가 얻는 것 버튼; b'), '버튼', '한국어 done 글은 그대로');
  const u = { status: 'done', meta: { child: 'w1', target: 'dev', merged: { hash: 'f00dbeef1234', text: 'merged f00d\nreview experiments/p1/review.md, dev.7' } }, spec: MG.mergeJobText({ child: 'w1', parent: 'l', worktree: 'w', branch: 'b', target: 'dev', mergerWorktree: 'm', where: 'worktree', push: false, doneText: 'ok; User gets: a faster board', lang: 'en' }), records: { dir: 'experiments/p1', files: [{ name: 'a.md' }, { name: 'b.md' }] } };
  const s = MG.mergeSummaryText({ merger: 'merger-x', units: [u, { status: 'failed', meta: { child: 'w2' } }], lang: 'en' });
  noKo(s, 'mergeSummaryText');
  assert.equal(s, '[Atrium] Merge summary: before closing, @merger-x merged 1, failed 1\n- @w1: ok, merged f00dbeef1 → dev · dev.7 · User gets: a faster board · review experiments/p1/review.md · record experiments/p1/ (2 files)\n- @w2: failed (already notified)');
});

// 판(가짜): 판 설정 language와 세션 lang으로 글 언어가 갈린다
function board(lang = 'en', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p421-'))) {
  const store = new Store(path.join(dir, 'board.db'));
  const adapter = Object.assign(new EventEmitter(), { connected: true, agentKinds: async () => [{ kind: 'claude', installed: true }] });
  const sent = []; const logs = [];
  const SET = { mergerMode: 'on', mergerKind: 'claude', mergerModel: 'claude-sonnet-5-5', mergerEffort: 'medium', language: lang };
  const b = {
    store, adapter, sessions: new Map(), log: (m) => logs.push(m), api: { broadcast: () => {} },
    queue: { enqueue: (sid, text) => { const d = { deliveryId: 'd' + sent.length, sessionId: sid, text }; sent.push(d); return d; } },
    docs: { doneLines: () => [] },
    async spawn(p) { const s = { sessionId: crypto.randomUUID(), name: p.name, kind: p.kind, cwd: p.cwd, lang: SET.language }; b.sessions.set(s.sessionId, s); return { sessionId: s.sessionId }; }, // 판은 띄울 때의 판 언어를 적는다(P416)
    async kill({ session }) { b.sessions.delete(session); return { after: { archived: true } }; },
  };
  b.sessions.set('lead-en', { sessionId: 'lead-en', name: 'lead', lang: 'en' });
  b.sessions.set('lead-ko', { sessionId: 'lead-ko', name: 'oldlead', lang: 'ko' });
  b.sessions.set('w-en', { sessionId: 'w-en', name: 'w1', lang: 'en', git: { isWorktree: true }, workspaceKey: 'ws1' });
  b.sessions.set('w-old', { sessionId: 'w-old', name: 'w0', git: { isWorktree: true }, workspaceKey: 'ws1' }); // P416 전에 띄운 판 세션(lang 없음 = ko)
  const units = { queued: new Set(), nameOf: (id) => (b.sessions.get(id) || {}).name || id, dispatch: () => ({}), pump: () => null };
  const m = new Merger(b, units, { settings: () => SET, kindsWaitMs: 100, recoverDelayMs: 10, landDefault: 'merger' }); // k16: 옛 merger 흐름
  const key = 'ws1|dev';
  const job = (from, child, doneText) => {
    const meta = { key, ws: 'ws1', root: dir.split(path.sep).join('/'), target: 'dev', child, childId: child + '-id', tip: 'abc' };
    const u = { id: 'u' + crypto.randomBytes(3).toString('hex'), from, to: '', origin: 'merge', spec: MG.mergeJobText({ ...meta, lang: m.mergerLang(key), parent: from, branch: 'wt-' + child, mergerWorktree: 'x', where: 'worktree', push: false, doneText }), status: 'open', createdAt: Date.now(), source: null, meta };
    store.insertUnit(u); return u;
  };
  return { dir, b, m, store, sent, logs, key, job, SET, stop: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const { Merger } = MG;

test('P421 판 흐름(영어 판): 하위 머리 꼬리는 하위 세션 언어, merger 머리·안내는 merger 세션 언어, 정리 알림은 부모 언어', async () => {
  const x = board('en');
  try {
    assert.equal(x.m.boardLang(), 'en');
    assert.equal(x.m.childTail(x.b.sessions.get('w-en')), MG.MERGE_CHILD_TAIL.en);
    assert.equal(x.m.childTail(x.b.sessions.get('w-old')), MG.MERGE_CHILD_TAIL.ko, 'P416 전 세션은 한국어 머리를 받던 대화');
    assert.equal(x.m.mergerLang(x.key), 'en', 'merger가 없으면 새로 띄울 판 언어');
    const a = x.job('lead-en', 'w1', 'p: branch wt-w1; tests pass; User gets: faster merges');
    const c = x.job('lead-ko', 'w0', 'p: 브랜치 wt-w0; 사용자가 얻는 것 버튼');
    const s = await x.m.ensure(x.key);
    assert.ok(s); assert.equal(s.lang, 'en');
    const mu = x.store.getUnit(a.id); assert.equal(mu.to, s.sessionId);
    const head = x.m.headerFor(mu); noKo(head, 'merge header'); assert.match(head, /^\[Atrium\] Relationship: you are the merger/);
    const tail = x.m.tailFor(mu); noKo(tail, 'guide tail'); assert.match(tail, /# Merger guide/);
    assert.equal(x.m.tailFor(mu), '', '안내는 처음 일에만');
    noKo(mu.spec, 'merge unit spec');
    const close = (u, result, text) => { const r = x.m.onMergeDone(s, x.store.getUnit(u.id), result, text, result === 'ok' ? { hash: 'f00dbeef1234', contains: true } : null); x.store.updateUnit(u.id, { status: r.result === 'failed' ? 'failed' : 'done', closedAt: Date.now() }); return r; };
    close(a, 'ok', 'merged f00dbeef1 w1 → dev');
    const f = close(c, 'failed', 'could not merge: conflict');
    assert.match(f.extra[0], /^\[Atrium\] @merger-[\w-]+가 합치지 못했거나/, '실패 줄은 받는 부모(한국어 세션)의 말');
    x.m.summarize(x.key, 'merger-x', 'idle');
    const toEn = x.sent.filter((d) => d.sessionId === 'lead-en').map((d) => d.text);
    const toKo = x.sent.filter((d) => d.sessionId === 'lead-ko').map((d) => d.text);
    assert.equal(toEn.length, 1); noKo(toEn[0], 'summary to an English lead');
    assert.match(toEn[0], /^\[Atrium\] Merge summary: before closing, @merger-x merged 1\n- @w1: ok, merged f00dbeef1 → dev · User gets: faster merges/);
    assert.equal(toKo.length, 1); assert.match(toKo[0], /^\[Atrium\] 병합 정리: @merger-x가 닫히기 전에 합친 것 0개, 실패 1개/);
    const news = x.store.db.prepare("SELECT * FROM peer_news").all();
    assert.ok(news.some((n) => /^Merge: @w1$/.test(n.task) && /^@w1 merged f00dbeef1 → dev$/.test(n.text)), JSON.stringify(news));
    // merge go 오류는 친 세션의 말
    await assert.rejects(x.m.verb(x.b.sessions.get('lead-en'), { action: 'x' }), /^Error: usage: atrium merge go/);
    await assert.rejects(x.m.verb(x.b.sessions.get('lead-ko'), { action: 'x' }), /사용: atrium merge go/);
    assert.throws(() => x.m.answer('ws1', 'maybe'), /answer must be one of on, off, ask: maybe/);
  } finally { x.stop(); }
});

test('P421 판 흐름(한국어 판): merger가 없으면 새로 띄울 판 언어(ko), 띄운 merger는 ko 안내', async () => {
  const x = board('ko');
  try {
    assert.equal(x.m.mergerLang(x.key), 'ko');
    const a = x.job('lead-en', 'w1', 'User gets: x');
    const s = await x.m.ensure(x.key);
    const mu = x.store.getUnit(a.id);
    assert.match(x.m.headerFor(mu), /^\[Atrium\] 관계: 너는 이 워크스페이스의 merger다/);
    assert.match(x.m.tailFor(mu), /# merger 안내/);
    assert.match(mu.spec, /^병합: @w1/);
    assert.ok(s);
  } finally { x.stop(); }
});

test('P421 할 일 정리: 카드 말은 부를 때의 판 언어(답의 말이 아니라), 프롬프트에 그 언어 규칙', async () => {
  const en = tidyPrompt('지금 올릴까요?', 'en'); const ko = tidyPrompt('Shall I push?', 'ko');
  assert.match(en, /Write question, options and context in English/); assert.match(en, /options \["Proceed","Hold"\]/); assert.doesNotMatch(en, /"진행"|열린 결정 n개|\(권장\)/);
  assert.match(ko, /Write question, options and context in Korean/); assert.match(ko, /options \["진행","보류"\]/);
  assert.equal(tidyPrompt('x'), en.replace('지금 올릴까요?', 'x'), '기본은 en');
  const card = (q, o = []) => JSON.stringify({ cards: [{ kind: 'decide', question: q, options: o }] });
  assert.deepEqual(parseTidy(card('지금 올리기', ['진행', '보류']), '지금 올릴까요?', 'en'), { error: 'bad_lang' }, '영어 판에 한국어 카드는 버리고 규칙으로');
  assert.deepEqual(parseTidy(card('Push now', ['Proceed', 'Hold']), '지금 올릴까요?', 'en').cards[0].options, ['Proceed', 'Hold']);
  assert.deepEqual(parseTidy(card('Push now', ['진행', '보류']), 'x', 'en'), { error: 'bad_lang' }, '보기만 한글이어도');
  assert.deepEqual(parseTidy(card('지금 올리기', ['Proceed', 'Hold']), 'Shall I push?', 'ko').cards[0].options, ['진행', '보류'], '한국어 판의 진행·보류');
  const calls = [];
  const conf = { todoTidyMode: 'on', language: 'en' };
  const t = new TodoTidy({ settings: () => conf, dir: 'D', call: async (o) => { calls.push(o); return { ok: true, raw: card('지금 올리기'), ms: 1 }; }, minGapMs: 0 });
  assert.equal((await t.ask('s1', '지금 올릴까요?')).fallback, 'bad_lang');
  conf.language = 'ko';
  assert.equal((await t.ask('s2', '지금 올릴까요?')).cards.length, 1);
  assert.deepEqual(calls.map((c) => c.lang), ['en', 'ko'], '부를 때마다 그때의 판 언어');
});
