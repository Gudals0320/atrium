// P420 시험(영어 전환 U4, 문서 점검·일 기록·동료 소식): 글은 받는 쪽 언어로.
// - 한국어(세션 lang ko, 판 언어 ko, 기본값)는 전환 전 글과 한 글자도 같다(fixtures/p420-before의 옛 모듈과 견준다).
//   K1(문서 자리 .atrium/, 뿌리·CLAUDE.md 불간섭, topics/ 점검)로 일부러 바뀐 글(규칙 묶음·문서 시작 알림·init 줄)은 옛 모듈과 견주지 않고 새 글을 직접 본다.
// - 영어(세션 lang en, 판 언어 en)는 한글이 없고 명령·플래그·자리표는 그대로다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as NEW from '../src/doc-check.mjs';
import * as OLD from './fixtures/p420-before/doc-check.mjs';
import * as RNEW from '../src/records.mjs';
import * as ROLD from './fixtures/p420-before/records.mjs';
import { DocWatch, docHandlers } from '../src/doc-watch.mjs';
import { PeerNews } from '../src/peer-news.mjs';
import { NEWS_LOG_MAX } from '../src/cli-contract.mjs';
import { textProblems } from '../src/texts/index.mjs';
import { TEXTS as DOCS_TEXTS } from '../src/texts/docs.mjs';
import { TEXTS as REC_TEXTS } from '../src/texts/records.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const noKo = (s, what = '') => assert.ok(!HANGUL.test(String(s)), what + ': 한글이 있다: ' + s);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p420-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_BAD = { ko: '# 계획\n\n## 지금: 일 하나\n- a 끝남 (P12)\n\n## 메모\n- x\n\n## 잡담\n', en: '# Plan\n\n## Now: one\n- a (P12) (P13)\n\n## Notes\n- x\n\n## Chat\n' };
const BRIEF_LONG = { ko: '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| ' + '긴 행 '.repeat(200) + ' |\n', en: '# Brief\n\n| Decision | Reason |\n|---|---|\n| ' + 'long row '.repeat(100) + ' |\n' };
// 모든 문제(예산·합계·꼴 둘·PLAN 셋·BRIEF 행·커짐)가 나는 저장소. lang: 문서 내용의 말(en이면 문제 글에 실리는 인용도 영어)
function badRepo(lang = 'ko') {
  const root = tmp();
  g(root, 'init', '-q');
  put(root, 'README.md', '# Read me\n');
  put(root, '.atrium/BRIEF.md', BRIEF_LONG[lang]); put(root, '.atrium/ARCH.md', '# Arch\n'); put(root, '.atrium/PLAN.md', PLAN_BAD[lang]);
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x');
  put(root, '.atrium/ARCH.md', '# Arch\n' + (lang === 'ko' ? '덧붙인 문단. ' : 'Appended text. ').repeat(300));
  put(root, 'NOTES.md', '사용자 영역(K1: 보지 않는다)'); put(root, '.atrium/extra.md', '꼴 밖'); put(root, '.atrium/drafts/y.md', '꼴 밖');
  put(root, '.atrium/docs.json', JSON.stringify({ budgets: { 'ARCH.md': 1000 }, total: 2000 }));
  return root;
}

test('P420 사전: en에 한글 없음, ko 열쇠는 en에도(docs·records)', () => {
  assert.deepEqual([...textProblems(DOCS_TEXTS, 'docs'), ...textProblems(REC_TEXTS, 'records')], []);
});

test('P420 문서 점검 ko 불변식: 문제 글·한 줄 경고·설정 오류·상수가 전환 전과 같다(K1로 바뀐 것은 새 글을 직접 본다)', async () => {
  const root = badRepo();
  const n = await NEW.checkDocs(root);
  assert.deepEqual(n.problems.map((p) => p.code).sort(), ['brief_row', 'budget', 'growth', 'plan_done', 'plan_missing', 'plan_sections', 'shape', 'shape', 'total']);
  // 옛 모듈을 같은 자리(.atrium)·같은 폴더 목록으로 돌리면, 뿌리 꼴(K1에서 걷음)만 빼고 글이 같다
  const oc = { ...OLD.loadDocConfig(root).config, dir: '.atrium', docsDirs: [...NEW.DOC_DEFAULTS.docsDirs] };
  const o = await OLD.checkDocs(root, { config: oc });
  const oldP = o.problems.filter((p) => p.file !== 'NOTES.md');
  assert.equal(o.problems.length - oldP.length, 1, '옛 점검은 뿌리 NOTES.md를 꼴 밖으로 봤다');
  assert.deepEqual(n.problems.map((p) => [p.code, p.file, p.text, p.short]), oldP.map((p) => [p.code, p.file, p.text, p.short]));
  assert.equal(NEW.warnLine(n), OLD.warnLine({ problems: oldP }));
  assert.equal(NEW.warnLine(n, 'ko'), OLD.warnLine({ problems: oldP }));
  assert.deepEqual(NEW.reportLines(NEW.localizeDocs(n, 'ko'), 'ko'), NEW.reportLines(n));
  // 꺼짐·설정 못 읽음
  assert.deepEqual(NEW.reportLines(await NEW.checkDocs(tmp())), ['문서 점검: 꺼짐(.atrium/에 BRIEF·ARCH·PLAN이 없거나 .atrium/docs.json의 off)']);
  const broken = badRepo(); put(broken, '.atrium/docs.json', '{ 깨짐');
  const [bn, bo] = [await NEW.checkDocs(broken), await OLD.checkDocs(broken)];
  assert.equal(bn.note, bo.note);
  assert.equal(NEW.loadDocConfig(broken).note, OLD.loadDocConfig(broken).note);
  // 상수와 규칙(K1로 바뀌지 않은 것)
  for (const k of ['SHAPE_TAIL', 'DOC_FIX_WHEN']) assert.equal(NEW[k], OLD[k], k);
  // K3: 일 머리 한 마디(관할 정본부터·워크트리 자리·대조표)와 done 한 줄(주제 정본)은 바뀌었다(p257이 내용을 본다)
  for (const d of ['docs', '.', 'notes', '.atrium']) assert.ok(NEW.workerTail(d, 'ko').includes('는 고치지 않고 바꿀 사실과 근거를 done 보고'), d);
  assert.equal(NEW.docDoneLine('ko'), NEW.DOC_DONE_LINE);
  assert.equal(NEW.docRules(), NEW.docRules('.atrium', 'ko'));
  assert.ok(NEW.docRules().startsWith('[Atrium] 문서 규칙(.atrium/): '));
  // init 오류
  const a = tmp(); const b = tmp();
  const msg = (fn) => { try { fn(); } catch (e) { return [e.code, e.message]; } return null; };
  assert.deepEqual(msg(() => NEW.parseOnly('readme')), msg(() => OLD.parseOnly('readme')));
  assert.deepEqual(msg(() => NEW.parseOnly(',')), msg(() => OLD.parseOnly(',')));
  assert.deepEqual(msg(() => NEW.initDocs(path.join(a, 'none'), { msgLang: 'ko' })), msg(() => OLD.initDocs(path.join(b, 'none'))));
  const bc = tmp(); put(bc, '.atrium/docs.json', '{ x');
  assert.deepEqual(msg(() => NEW.initDocs(bc, { lang: 'ko' })), msg(() => OLD.initDocs(bc, { lang: 'ko' })));
});

test('P420 문서 점검 en: 문제·경고·결과 줄·규칙·알림이 영어(한글 없음), 명령은 그대로, 경고는 WARN_MAX 안', async () => {
  const root = badRepo('en');
  const en = await NEW.checkDocs(root, { lang: 'en' });
  for (const p of en.problems) { noKo(p.text, p.code); noKo(p.short, p.code); }
  assert.match(en.problems.find((p) => p.code === 'plan_missing').text, /missing section\(s\): Next, Open decisions/);
  assert.match(en.problems.find((p) => p.code === 'growth').text, /\.atrium\/ARCH\.md grew by [\d,]+ chars since HEAD/);
  // 한 번 돈 한국어 결과를 영어로 다시 짓기(판은 워크스페이스마다 한 번 점검하고 받는 세션마다 언어를 고른다)
  const ko = await NEW.checkDocs(root);
  assert.deepEqual(NEW.localizeDocs(ko, 'en').problems.map((p) => [p.text, p.short]), en.problems.map((p) => [p.text, p.short]));
  const line = NEW.warnLine(ko, 'en');
  assert.ok(line.startsWith('[Atrium] Docs check (not blocking): ')); noKo(line, 'warn');
  assert.ok(line.endsWith(NEW.shapeTail('en')) && line.includes('atrium done --record'));
  assert.ok(line.length <= NEW.WARN_MAX, String(line.length));
  const two = NEW.warnLine({ problems: ko.problems.slice(0, 3).map((p) => ({ ...p, code: 'x' })) }, 'en');
  assert.match(two, / and 1 more\. Details: atrium docs$/);
  const lines = NEW.reportLines(ko, 'en');
  noKo(lines.join('\n'), 'reportLines');
  assert.match(lines[0], /^Docs check: \.atrium\/, config \.atrium\/docs\.json$/);
  assert.ok(lines.some((l) => /^  Total +[\d,]+ \/ +[\d,]+  over$/.test(l)));
  assert.match(NEW.reportLines(await NEW.checkDocs(tmp()), 'en')[0], /^Docs check: off \(no BRIEF, ARCH or PLAN in \.atrium\/, or off in \.atrium\/docs\.json\)$/);
  const broken = badRepo('en'); put(broken, '.atrium/docs.json', '{ x');
  assert.match(NEW.reportLines(await NEW.checkDocs(broken), 'en').join('\n'), /config: Could not read \.atrium\/docs\.json: /);
  // 규칙·한 줄·일 머리 한 마디·문서 시작 알림
  for (const [k, s] of [['rules', NEW.docRules('.atrium', 'en')], ['rulesRoot', NEW.docRules('.', 'en')], ['done', NEW.docDoneLine('en')], ['tail', NEW.workerTail('.atrium', 'en')], ['tailRoot', NEW.workerTail('.', 'en')], ['start', NEW.docStartLine('en')]]) noKo(s, k);
  const rules = NEW.docRules('.atrium', 'en');
  assert.ok(rules.startsWith('[Atrium] Doc rules (.atrium/): ') && !rules.includes('\n') && rules.length <= 2000);
  for (const w of ['.atrium/BRIEF.md', '.atrium/ARCH.md', '.atrium/PLAN.md', '.atrium/topics/<topic>.md', 'topic routing table', '8,000 chars', 'Now / Next / Open decisions', 'merged', 'ARCH, PLAN or a topic doc', 'sentence by sentence', 'superseded', 'retired', 'two sub-topic files', "Person's words", "Lead's reading"]) assert.ok(rules.includes(w), w); // K3
  assert.ok(NEW.docDoneLine('en').startsWith('[Atrium] ') && NEW.docDoneLine('en').length < 200);
  const st = NEW.docStartLine('en');
  assert.ok(st.startsWith('[Atrium] ') && st.length < 250, String(st.length)); // ko 상한은 220(p346), 영어는 더 길다(242자)
  for (const w of ['atrium docs init', '.atrium/', 'BRIEF', 'ARCH', 'PLAN', 'atrium docs off']) assert.ok(st.includes(w), w);
});

test('P420 docs init: 틀은 lang(판 언어), 줄·다음 할 일·오류는 msgLang(읽는 쪽)', () => {
  const a = tmp(); g(a, 'init', '-q');
  const r = NEW.initDocs(a, { lang: 'ko', msgLang: 'en' });
  assert.equal(r.lang, 'ko'); assert.ok(fs.readFileSync(path.join(a, '.atrium', 'PLAN.md'), 'utf8').includes('## 열린 결정'));
  noKo(r.lines.join('\n'), 'init lines'); noKo(r.next.join('\n'), 'next');
  assert.match(r.lines[0], /^Docs started \(\.atrium\/, ko templates\): created \.atrium\/BRIEF\.md, \.atrium\/ARCH\.md, \.atrium\/PLAN\.md; skipped \(already there, not overwritten\) none\.$/);
  assert.ok(r.lines.join('\n').includes('--record') && r.lines.join('\n').includes('atrium plan'));
  const k = NEW.initDocs(tmp(), { lang: 'en', msgLang: 'ko' });
  assert.ok(k.lines[0].startsWith('문서 시작(.atrium/, en 틀)'));
  const d = NEW.initDocs(tmp(), { dir: 'docs', msgLang: 'en' });
  assert.equal(d.lines[0], 'Docs live in .atrium/; "docs" is not followed.'); assert.deepEqual(d.created, ['.atrium/BRIEF.md', '.atrium/ARCH.md', '.atrium/PLAN.md']);
  assert.throws(() => NEW.parseOnly('readme', 'en'), (e) => e.message === '--only takes brief, arch or plan (comma-separated): readme');
  assert.throws(() => NEW.initDocs(path.join(tmp(), 'none'), { msgLang: 'en' }), (e) => e.code === 'not_found' && !HANGUL.test(e.message));
});

// ---------- 판: 받는 세션의 언어 ----------
function fakeBoard(root, boardLang = 'en') {
  const events = [];
  const meta = new Map();
  const store = { getWorkspace: () => ({ root }), addEvent: (...a) => events.push(a), getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v) };
  return { store, sessions: new Map(), features: { settings: { get: () => ({ language: boardLang }) } }, log: () => {}, events };
}
const sess = (name, lang) => ({ sessionId: 's-' + name, name, workspaceKey: 'w', origin: 'board', ...(lang ? { lang } : {}) });

test('P420 DocWatch: 경고·규칙·한 줄·일 머리 한 마디·atrium docs 응답은 그 세션의 언어(값 없는 옛 세션은 ko)', async () => {
  const root = badRepo('en');
  put(root, '.atrium/docs.json', JSON.stringify({ budgets: { 'ARCH.md': 1000 }, total: 2000, leads: ['lead-en', 'lead-ko', 'lead-old'] }));
  const b = fakeBoard(root, 'en');
  const w = new DocWatch(b, { relIndex: () => ({ workParentOf: () => null }) });
  const en = sess('lead-en', 'en'); const ko = sess('lead-ko', 'ko'); const old = sess('lead-old');
  // done 알림 꼬리: 처음은 규칙 묶음, 그 뒤 한 줄
  assert.deepEqual(w.doneLines(en), [NEW.docRules('.atrium', 'en')]);
  assert.deepEqual(w.doneLines(en), [NEW.docDoneLine('en')]);
  assert.deepEqual(w.doneLines(ko), [NEW.docRules('.atrium', 'ko')]);
  assert.deepEqual(w.doneLines(old), [NEW.docRules('.atrium', 'ko')], '값 없는 판 세션(P416 전)은 ko');
  // 전달 끝 경고(점검 뒤)
  await w.runFor(en, root, { force: true }); await w.runFor(ko, root, { force: true });
  const enLine = w.pending.get(en.sessionId); const koLine = w.pending.get(ko.sessionId);
  assert.ok(enLine.startsWith('[Atrium] Docs check (not blocking): ')); noKo(enLine, 'warn en');
  assert.equal(koLine, NEW.warnLine(await NEW.checkDocs(root), 'ko')); assert.ok(koLine.startsWith('[Atrium] 문서 점검(막지 않는다): '));
  // 일 머리 셋째 줄 끝(topics 없는 저장소는 atrium know 문구 생략)
  assert.equal(w.headerTail(sess('w1', 'en')), NEW.workerTail('.atrium', 'en', null, { hasTopics: false }));
  assert.equal(w.headerTail(sess('w1', 'ko')), NEW.workerTail('.atrium', 'ko', null, { hasTopics: false }));
  // atrium docs(부른 세션의 언어): 결과 줄, 지휘 세션 줄, 문제 글
  const ve = await w.verb(en, {});
  noKo(ve.lines.join('\n'), 'verb en'); ve.problems.forEach((p) => noKo(p.text, 'problem'));
  assert.equal(ve.lines.at(-1), 'You are the lead session of this workspace: fix the wrong sentences (after that code is merged).');
  const vk = await w.verb(ko, {});
  assert.deepEqual(vk.lines.slice(0, -1), NEW.reportLines(await NEW.checkDocs(root)));
  assert.equal(vk.lines.at(-1), '너는 이 워크스페이스의 지휘 세션이다: 틀린 문장을 고친다(그 코드가 합쳐진 뒤).');
  const worker = sess('w9', 'en');
  assert.match((await w.verb(worker, {})).lines.at(-1), /^You are not the lead session: /);
  // 오류와 on|off
  await assert.rejects(w.verb(worker, { action: 'init' }), (e) => e.code === 'not_lead' && !HANGUL.test(e.message));
  await assert.rejects(w.verb(sess('w9', 'ko'), { action: 'init' }), (e) => e.code === 'not_lead' && e.message.startsWith('문서 시작·켜기·끄기는 지휘 세션만 한다.'));
  await assert.rejects(w.verb(en, { action: 'zap' }), (e) => e.message === 'Unknown docs word: zap. atrium docs [init|on|off|ack]');
  assert.deepEqual((await w.verb(en, { action: 'off' })).lines, ['Docs check turned off (.atrium/docs.json off). To turn it back on: atrium docs on']);
  assert.deepEqual((await w.verb(ko, { action: 'on' })).lines, ['문서 점검을 켰다(.atrium/docs.json, 문서 자리 .atrium/).']);
  assert.deepEqual((await w.verb(en, { action: 'on' })).lines, ['Docs check turned on (.atrium/docs.json, docs folder .atrium/).']);
  const nows = new DocWatch({ ...b, store: { ...b.store, getWorkspace: () => null } }, null);
  await assert.rejects(nows.verb(en, {}), (e) => e.code === 'no_workspace' && e.message === "The board does not know this session's workspace.");
  await assert.rejects(nows.verb(ko, {}), (e) => e.message === '이 세션의 워크스페이스를 모른다.');
});

test('P420 DocWatch: 문서 시작 알림은 맡긴 지휘 세션의 언어, init 틀은 판 언어·줄은 부른 세션의 언어', async () => {
  for (const [lang, want] of [['en', NEW.docStartLine('en')], ['ko', NEW.docStartLine('ko')], [null, NEW.DOC_START_LINE]]) {
    const root = tmp(); g(root, 'init', '-q');
    const b = fakeBoard(root, 'en');
    const w = new DocWatch(b, { relIndex: () => ({ workParentOf: () => null }), workChildren: () => [1] });
    const lead = sess('lead', lang);
    assert.equal(w.maybeStart(lead, root), true);
    assert.equal(w.attachFront(lead.sessionId, 'd1'), want, String(lang));
  }
  const root = tmp(); g(root, 'init', '-q');
  const b = fakeBoard(root, 'ko');
  const w = new DocWatch(b, { relIndex: () => ({ workParentOf: () => null }) });
  const r = await w.verb(sess('lead', 'en'), { action: 'init' });
  assert.equal(r.lang, 'ko', '틀은 판 언어'); noKo(r.lines.join('\n'), 'init lines en');
  assert.ok(fs.readFileSync(path.join(root, '.atrium', 'PLAN.md'), 'utf8').includes('## 지금'));
});

test('P420 판 API docs.*: 창·사람에게 가는 오류와 결과 줄은 판 언어', async () => {
  const root = badRepo('en');
  for (const [lang, forbid, unknown] of [['en', 'Turning the docs check on or off is done from the board on this PC (board API token).', 'Unknown workspace.'], ['ko', '문서 점검 켜기·끄기는 이 PC의 보드에서 한다(판 API 토큰).', '워크스페이스를 모른다.']]) {
    const b = fakeBoard(root, lang);
    const h = docHandlers({ ...b, resolveWorkspace: async () => ({ key: 'w' }) });
    await assert.rejects(h['docs.enable']({}, { auth: { kind: 'device' } }), (e) => e.code === 'forbidden' && e.message === forbid);
    const h2 = docHandlers({ ...b, store: { ...b.store, getWorkspace: () => null }, resolveWorkspace: async () => ({ key: 'w' }) });
    await assert.rejects(h2['docs.status']({}), (e) => e.code === 'not_found' && e.message === unknown);
    const st = await h['docs.status']({});
    if (lang === 'en') { noKo(st.lines.join('\n'), 'status'); st.problems.forEach((p) => noKo(p.text)); }
    else assert.deepEqual(st.lines, NEW.reportLines(await NEW.checkDocs(root)));
  }
});

// ---------- 일 기록 ----------
test('P420 일 기록: ko 오류·기록 줄은 전환 전과 같고, en은 영어이며 lane-contract·work-units의 한국어 낱말 바꾸기 없이도 맞게 읽힌다', () => {
  const root = tmp();
  put(root, 'a.md', 'a'); put(root, 'big.md', 'x'.repeat(50)); put(root, '.env', 's'); fs.mkdirSync(path.join(root, 'dir'));
  const outside = tmp(); put(outside, 'o.md', 'o');
  const cases = [
    [[path.join(root, 'a.md'), path.join(root, 'a.md')], [root], { filesMax: 1 }],
    [['a.md'], [root]],
    [[path.join(root, 'nope.md')], [root]],
    [[path.join(root, 'dir')], [root]],
    [[path.join(outside, 'o.md')], [root]],
    [[path.join(root, '.env')], [root]],
    [[path.join(root, 'big.md')], [root], { fileMax: 10 }],
    [[path.join(root, 'a.md')], []],
  ];
  const err = (fn) => { try { fn(); } catch (e) { return [e.code, e.message]; } return null; };
  for (const [p, roots, o = {}] of cases) {
    const before = err(() => ROLD.checkRecordFiles(p, roots, o));
    assert.ok(before, JSON.stringify(p));
    assert.deepEqual(err(() => RNEW.checkRecordFiles(p, roots, o)), before);
    assert.deepEqual(err(() => RNEW.checkRecordFiles(p, roots, { ...o, lang: 'ko' })), before);
    const [code, en] = err(() => RNEW.checkRecordFiles(p, roots, { ...o, lang: 'en' }));
    assert.equal(code, before[0]); noKo(en.replaceAll(root, '').replaceAll(outside, ''), 'record error');
    // lane-contract.mjs:93과 work-units.mjs:199의 낱말 바꾸기는 한국어 낱말만 본다: en 글은 그대로 지나가고 "기록"이라는 말이 없어 근거·지시서 자리에서도 맞다
    assert.equal(en.replaceAll('기록 파일', '파일').replaceAll('기록으로', '근거로').replaceAll('기록은', '근거는'), en);
    assert.equal(en.replace(/기록으로/g, '지시서로').replace(/기록은/g, '지시서는').replace(/기록/g, '지시서'), en);
    assert.ok(!/record/i.test(en), en);
  }
  // 기록 줄(done 알림을 받는 세션의 언어)
  const rec = { dir: 'C:/w/.atrium/records/w1-u1', files: Array.from({ length: 8 }, (_, i) => ({ name: 'f' + i + '.md', bytes: 1 })) };
  assert.deepEqual(RNEW.recordLines(rec), ROLD.recordLines(rec));
  assert.deepEqual(RNEW.recordLines({ ...rec, files: rec.files.slice(0, 2) }, 'ko'), ROLD.recordLines({ ...rec, files: rec.files.slice(0, 2) }));
  const en = RNEW.recordLines(rec, 'en');
  assert.equal(en[0], 'Record: C:/w/.atrium/records/w1-u1/f0.md');
  assert.equal(en.at(-1), 'Record: C:/w/.atrium/records/w1-u1/ (4 more)');
  // 기록 보기(창: 판 언어)
  const none = err(() => RNEW.readRecord(null, null, { lang: 'en' }));
  assert.deepEqual(none, ['not_found', 'No records were left for this unit.']);
  assert.deepEqual(err(() => RNEW.readRecord(null)), err(() => ROLD.readRecord(null)));
  assert.deepEqual(err(() => RNEW.readRecord(rec, '../x')), err(() => ROLD.readRecord(rec, '../x')));
  assert.deepEqual(err(() => RNEW.readRecord(rec, 'f1.md')), err(() => ROLD.readRecord(rec, 'f1.md')));
  assert.equal(err(() => RNEW.readRecord(rec, '../x', { lang: 'en' }))[1], 'Not in the records: ../x');
  assert.match(err(() => RNEW.readRecord(rec, 'f1.md', { lang: 'en' }))[1], /^Could not read the record file \(it may have been deleted\): /);
});

// ---------- 동료 소식 ----------
function newsBoard() {
  const rows = [];
  const store = {
    addNews: (n) => { const r = { id: rows.length + 1, ...n }; rows.push(r); return r; },
    lastNewsOf: (sid, kind) => [...rows].reverse().find((r) => r.sessionId === sid && (!kind || r.kind === kind)) || null,
  };
  return { rows, b: { sessions: new Map(), store, log: () => {}, hooked: () => true, bus: { on() {}, off() {} } } };
}

test('P420 동료 소식: 빈 답·보고는 빈 글로 두고 읽는 세션의 언어로 보인다(옛 한국어 표시 줄도), atrium log 오류는 부른 세션의 언어', () => {
  const { rows, b } = newsBoard();
  const news = new PeerNews(b, { relIndex: () => ({ peersOf: () => [] }) });
  const w = sess('w1', 'en');
  news.onDone(w, { spec: '일 하나' }, 'ok', '');
  assert.equal(rows[0].text, '', '보고 없음은 빈 글');
  const view = (r, lang) => news.rowOut(r, lang).text;
  assert.equal(view(rows[0], 'en'), '(no report)'); assert.equal(view(rows[0], 'ko'), '(보고 없음)');
  assert.equal(view({ ...rows[0], kind: 'turn' }, 'en'), '(no answer)'); assert.equal(view({ ...rows[0], kind: 'turn' }, 'ko'), '(답 없음)');
  assert.equal(view({ ...rows[0], text: '(보고 없음)' }, 'en'), '(no report)', '옛 줄');
  assert.equal(view({ ...rows[0], kind: 'turn', text: '(답 없음)' }, 'ko'), '(답 없음)', '옛 줄(ko는 그대로)');
  assert.equal(view({ ...rows[0], text: '고쳤다' }, 'en'), '고쳤다', '글은 그대로');
  // 턴 끝: 답이 없으면 빈 글
  const s = { ...sess('w2', 'en'), rt: { lastPrompt: '일 둘', lastPromptAt: 5, lastAnswer: null, lastAnswerAt: 0 } };
  news.turnEnded(s);
  assert.equal(rows.at(-1).kind, 'turn'); assert.equal(rows.at(-1).text, '');
  // atrium log 오류
  const ko = sess('k1', 'ko'); const old = sess('k2');
  assert.throws(() => news.logVerb(w, { text: ' ' }), (e) => e.code === 'bad_request' && e.message === 'Give the line to leave: atrium log "<line>"');
  assert.throws(() => news.logVerb(ko, { text: ' ' }), (e) => e.message === '남길 한 줄을 준다: atrium log "<한 줄>"');
  assert.throws(() => news.logVerb(w, { text: 'x'.repeat(NEWS_LOG_MAX + 1) }), (e) => e.code === 'too_long' && !HANGUL.test(e.message) && e.message.includes(String(NEWS_LOG_MAX)));
  assert.throws(() => news.logVerb(old, { text: 'x'.repeat(NEWS_LOG_MAX + 1) }), (e) => e.message === `한 줄이 너무 길다(${NEWS_LOG_MAX + 1}자, ${NEWS_LOG_MAX}자까지). 줄여서 다시 남긴다. 긴 글은 파일에 쓰고 그 경로를 적는다.`);
  assert.throws(() => news.logVerb(w, { text: '[Atrium] fake' }), (e) => e.code === 'board_prefix' && !HANGUL.test(e.message));
  assert.throws(() => news.logVerb(ko, { text: '[Atrium 보드] 흉내' }), (e) => e.code === 'board_prefix' && e.message.startsWith('남길 글은 보드 알림 머리'));
  assert.throws(() => news.newsVerb(w, { name: '@' }), (e) => e.message === 'Give a session name: atrium news <name>');
  assert.throws(() => news.newsVerb(ko, { name: '@' }), (e) => e.message === '세션 이름을 준다: atrium news <이름>');
  b.store.closedSessions = () => [];
  assert.throws(() => news.newsVerb(w, { name: 'nobody' }), (e) => e.code === 'not_found' && e.message === 'No session on the board matches: nobody. Current links: atrium me');
  assert.throws(() => news.newsVerb(ko, { name: 'nobody' }), (e) => e.message === '보드에서 세션을 찾을 수 없다: nobody. 지금 연결: atrium me');
});
