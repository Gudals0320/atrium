// P420 세션 되살리기·잠재우기·되찾기 글(texts/sessions.mjs): 한국어 판은 옮기기 전 글과 한 글자도 다르지 않고, 영어 판은 한글 없는 영어다.
// 에이전트 응답(atrium revive·fork)은 부른 세션의 언어, 창·CLI 오류와 사이드바 글은 판 언어를 따른다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { pathKey, normPath } from '../src/workspaces.mjs';
import { Recall, CLOSE_REASON, closeReasonLabel } from '../src/recall.mjs';
import { findTarget, reviveSession, reviveLines, forkLines } from '../src/revive.mjs';
import { makeT, textProblems } from '../src/texts/index.mjs';
import { TEXTS } from '../src/texts/sessions.mjs';
import { DEFAULTS } from '../src/settings.mjs';

const T = makeT(TEXTS, 'sessions');
const HANGUL = /[\uAC00-\uD7A3]/;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p420s-'));

test('사전: en에 ko의 열쇠가 다 있고 en 값에 한글이 없다', () => {
  assert.deepEqual(textProblems(TEXTS, 'sessions'), []);
  assert.deepEqual(Object.keys(TEXTS.ko).filter((k) => !(k in TEXTS.en)), []);
});

// 옮기기 전 revive.mjs의 응답 글(그대로 베낌). 한국어 판의 글은 이것과 같아야 한다
function oldReviveLines(x) {
  const out = [];
  const how = { sleeping: '잠든 세션을 깨웠다', exited: '끝난 세션을 같은 자리에서 다시 열었다', closed: '닫힌 세션을 판으로 다시 열었다', archived: '보관된 세션을 꺼내 판으로 다시 열었다', convo: '판 밖 대화를 판으로 열었다' }[x.from] || '되살렸다';
  out.push(`@${x.name}: ${how}(같은 세션 ID·같은 대화${x.resume === false ? ', 대화 기록이 없어 새로 시작' : ''}). 상태 ${x.state || '?'} · ${x.billing === 'api' ? 'API 크레딧(SDK)' : '구독'}`);
  if (x.was && x.was !== x.name) out.push(`이름 @${x.was}는 다른 세션이 쓰고 있어 @${x.name}로 열었다.`);
  const r = x.relations;
  if (r) {
    const bits = [];
    if (r.parent) bits.push(`상위 @${r.parent}`);
    if (r.children.length) bits.push(`하위 ${r.children.map((n) => '@' + n).join(', ')}`);
    if (r.peers.length) bits.push(`동료 ${r.peers.map((n) => '@' + n).join(', ')}`);
    if (r.roles.length) bits.push(`다시 이은 역할 선 ${r.roles.map((l) => `@${l.name}(${l.role})`).join(', ')}`);
    out.push(bits.length ? `되찾은 관계: ${bits.join(' · ')}` : '되찾은 관계: 없음(독립)');
    const why = { parent_closed: '상위가 닫혀 있음', other_closed: '상대가 닫혀 있음', child_closed: '하위가 닫혀 있음' };
    if (r.missing.length) out.push(`되찾지 못한 것: ${r.missing.map((m) => `@${m.name}(${why[m.why] || m.why})`).join(', ')}. 붙여 묶기 덩어리는 되찾지 않는다.`);
  }
  out.push(`일 맡기기: atrium prompt ${x.name} "<할 일>" · 화면 읽기: atrium read ${x.name}`);
  return out;
}
function oldForkLines(x) {
  const out = [];
  out.push(`@${x.name}: @${x.from.name}의 대화를 이어받아 갈라 열었다(${x.sdk ? 'SDK, API 크레딧 과금' : '대화형, 구독 과금'}${x.model ? ` · 모델 ${x.model}` : ''}${x.effort ? ` · 노력 ${x.effort}` : ''}). 원래 세션은 그대로다.`);
  if (x.size) out.push(`대화 크기 약 ${x.size.tokens.toLocaleString('en-US')} 토큰${x.size.how === 'bytes' ? '(파일 크기로 어림)' : ''}. 첫 턴에 이 대화 전체를 캐시에 새로 쓴다${x.sdk ? '(API 크레딧에서 나간다)' : ''}.`);
  out.push(x.relation === 'peer' ? `관계: 너의 동료.` : '관계: 독립(너의 하위가 아니다. 보고는 오지 않는다).');
  out.push(`일 맡기기: atrium prompt ${x.name} "<할 일>" · 화면 읽기: atrium read ${x.name}`);
  return out;
}

const REVIVES = [
  { name: 'a1', from: 'sleeping', state: 'ready', billing: 'subscription' },
  { name: 'a1', from: 'exited', state: null, billing: 'api', resume: false },
  { name: 'a1-2', was: 'a1', from: 'closed', state: 'ready', billing: 'subscription', relations: { parent: 'boss', children: ['w1', 'w2'], peers: ['p1'], roles: [{ name: 'boss', role: 'lead' }], missing: [{ name: 'w3', why: 'other_closed' }, { name: 'w4', why: 'parent_closed' }, { name: 'w5', why: 'child_closed' }, { name: 'w6', why: 'odd' }] } },
  { name: 'a1', from: 'archived', state: 'ready', relations: { parent: null, children: [], peers: [], roles: [], missing: [] } },
  { name: 'a1', from: 'convo', state: 'ready' },
  { name: 'a1', from: 'weird', state: 'ready' },
];
const FORKS = [
  { name: 'f1', from: { name: 'lead' }, sdk: true, model: 'claude-haiku-5-5', effort: 'low', relation: 'none', size: { tokens: 40012, how: 'usage' } },
  { name: 'f2', from: { name: 'lead' }, sdk: false, model: null, effort: null, relation: 'peer', size: { tokens: 1234567, how: 'bytes' } },
  { name: 'f3', from: { name: 'lead' }, sdk: false, relation: 'none', size: null },
];

test('atrium revive·fork 응답: 한국어는 옮기기 전 글 그대로, 영어는 한글 없이 같은 명령을 적는다', () => {
  for (const x of REVIVES) {
    assert.deepEqual(reviveLines(x, 'ko'), oldReviveLines(x));
    assert.deepEqual(reviveLines({ ...x, lang: 'ko' }), oldReviveLines(x), '결과에 적힌 언어가 기본');
    const en = reviveLines(x, 'en');
    assert.equal(en.length, oldReviveLines(x).length, '줄 수가 같다');
    assert.ok(!HANGUL.test(en.join('\n')), en.join('\n'));
    assert.match(en.at(-1), new RegExp(`atrium prompt ${x.name} ".+" · .*atrium read ${x.name}`));
  }
  const en = reviveLines(REVIVES[2], 'en').join('\n');
  assert.match(en, /reopened the closed session on the board/); assert.match(en, /parent @boss/); assert.match(en, /@w3\(the other side is closed\)/); assert.match(en, /@w6\(odd\)/);
  assert.match(en, /The name @a1 is used by another session, so it opened as @a1-2/);
  for (const x of FORKS) {
    assert.deepEqual(forkLines(x, 'ko'), oldForkLines(x));
    const e = forkLines(x, 'en');
    assert.equal(e.length, oldForkLines(x).length);
    assert.ok(!HANGUL.test(e.join('\n')), e.join('\n'));
  }
  assert.match(forkLines(FORKS[0], 'en').join('\n'), /billed to API credits · model claude-haiku-5-5 · effort low[\s\S]*40,012 tokens/);
  assert.match(forkLines(FORKS[1], 'en').join('\n'), /estimated from the file size[\s\S]*Relation: your peer/);
});

test('오류 글: 한국어는 옮기기 전 글 그대로(잠재우기·깨우기·되살리기·되찾기)', () => {
  const ko = (k, v) => T('ko', k, v);
  const same = [
    [ko('sleep.repoRefused', { repo: 'r', who: 'a1', why: 'background', more: ko('sleep.moreBackground') }), '리포 r 프로젝트를 지금 절전 모드로 전환할 수 없습니다: @a1 background (백그라운드 작업이 실행 중입니다. 작업이 끝난 뒤 다시 시도하거나 세션에서 작업을 먼저 중지하세요.)'],
    [ko('sleep.repoRefused', { repo: 'r', who: null, why: 'scheduled', more: ko('sleep.moreScheduled') }), '리포 r 프로젝트를 지금 절전 모드로 전환할 수 없습니다: scheduled (세션에 예약된 작업이 있습니다. 절전하면 예약이 사라집니다. 예약이 끝난 뒤 다시 시도하세요.)'],
    [ko('sleep.repoRefused', { repo: 'r', who: 'a1', why: 'working', more: '' }), '리포 r 프로젝트를 지금 절전 모드로 전환할 수 없습니다: @a1 working'],
    [ko('sleep.refused', { name: 'a1', why: 'draft' }), '@a1 세션을 지금 절전 모드로 전환할 수 없습니다: draft'],
    [ko('sleep.stillRunningKeys', { name: 'a1', kind: 'codex' }), '@a1 세션의 codex 프로세스가 종료 키 입력 후에도 종료되지 않았습니다.'],
    [ko('sleep.stillRunningExit', { name: 'a1' }), '@a1 세션의 claude 프로세스가 /exit 후에도 종료되지 않았습니다.'],
    [ko('wake.worktreeGone', { path: 'C:/w', branch: '?' }), '워크트리 폴더가 없습니다: C:/w (브랜치 ?)'],
    [ko('noFolder', { path: 'C:/x' }), '폴더를 찾을 수 없습니다: C:/x'],
    [ko('wake.resumeExited', { kind: 'claude', exit: 'crash', reason: 'boom' }), '대화를 재개한 직후 claude 프로세스가 종료되었습니다 (crash: boom)'],
    [ko('wake.resumeExited', { kind: 'claude', exit: 'crash' }), '대화를 재개한 직후 claude 프로세스가 종료되었습니다 (crash)'],
    [ko('wake.closed'), '작업을 재개하는 동안 세션이 닫혔습니다.'],
    [ko('wake.timeout', { sec: 60 }), '60초 안에 준비되지 않았습니다.'],
    [ko('wake.failed', { name: 'a1', error: 'x' }), '@a1 세션의 작업을 재개하지 못했습니다: x'],
    [ko('revive.notFound', { ref: 'z' }), '판에서 그 이름이나 세션 ID를 찾지 못했다: z. 닫힌·보관된 세션은 판 사이드바의 닫힌 세션과 보관함에 있다'],
    [ko('revive.alive', { shown: 'A', name: 'a' }), '@A은 살아 있다(되살릴 것이 없다). 일을 맡기려면 atrium prompt a'],
    [ko('recall.missedTrash', { n: 3, size: '1 MB', folders: 2 }), 'missed 대화 3개(1 MB, 폴더 2개)를 Windows 휴지통으로 보냅니다. 해당 대화의 기록 파일과 하위 에이전트 기록만 이동합니다.'],
    [ko('recall.archiveOld', { days: 7, n: 2 }), '마지막 활동이 7일보다 오래된 2개(닫힌 세션과 보드 외부 대화)를 보관합니다. 삭제하지 않으며 보관함에서 복원할 수 있습니다.'],
    [ko('parent.missed', { folder: 'f' }), '정리 대상 대화 · f'], [ko('parent.missed', { folder: null }), '정리 대상 대화'],
    [ko('parent.archived', { title: '' }), '보관된 대화'], [ko('parent.convo', { name: 'n' }), '대화 · n'],
  ];
  for (const [got, want] of same) assert.equal(got, want);
  assert.deepEqual(CLOSE_REASON, {
    killed: '보드에서 종료', 'pane gone': '터미널 창을 찾을 수 없음', 'pane exited': '셸 종료', 'pane closed outside board': '보드 외부에서 터미널 창 종료',
    'workspace closed outside board': '보드 외부에서 작업 공간 종료', 'not resumed after terminal restart': '터미널 재시작 후 작업이 재개되지 않음',
    'not resumed after herdr restart': '터미널 재시작 후 작업이 재개되지 않음',
  });
  assert.equal(closeReasonLabel('pane gone', 'en'), 'Pane is gone');
  assert.equal(closeReasonLabel('other', 'en'), null);
});

// 되살리기 오류: 부른 세션의 언어(에이전트), 창(by user)은 판 언어
function reviveBoard(lang) {
  const lead = { sessionId: 'S-LEAD', name: 'lead', origin: 'board', lang: 'ko', rt: {} };
  const en = { sessionId: 'S-EN', name: 'eng', origin: 'board', lang: 'en', rt: {} };
  return {
    sessions: new Map([[lead.sessionId, lead], [en.sessionId, en]]),
    store: { closedSession: () => null, closedSessions: () => [], boardConversations: () => new Map() },
    features: { settings: { get: () => ({ language: lang }) } },
  };
}
test('atrium revive 오류: 부른 세션의 언어, 창은 판 언어. code·key는 그대로', async () => {
  assert.throws(() => findTarget(reviveBoard('ko'), ''), (e) => e.code === 'bad_request' && e.message === '되살릴 세션의 이름이나 세션 ID를 준다.');
  assert.throws(() => findTarget(reviveBoard('en'), ''), (e) => e.code === 'bad_request' && !HANGUL.test(e.message));
  await assert.rejects(reviveSession(reviveBoard('ko'), 'nobody', { by: 'agent:eng' }), (e) => e.code === 'not_found' && /^No session with that name/.test(e.message));
  await assert.rejects(reviveSession(reviveBoard('en'), 'nobody', { by: 'agent:lead' }), (e) => e.code === 'not_found' && /^판에서 그 이름이나/.test(e.message), 'en 판이어도 ko 세션이 부르면 한국어');
  await assert.rejects(reviveSession(reviveBoard('en'), 'nobody', { by: 'user' }), (e) => !HANGUL.test(e.message));
  await assert.rejects(reviveSession(reviveBoard('ko'), 'eng', { by: 'agent:eng' }), (e) => e.code === 'alive' && e.key === 'revive.err.alive' && e.name === 'eng' && e.message === '@eng is alive (nothing to revive). To give it work: atrium prompt eng');
  await assert.rejects(reviveSession(reviveBoard('ko'), 'eng', { by: 'user' }), (e) => e.code === 'alive' && e.message === '@eng은 살아 있다(되살릴 것이 없다). 일을 맡기려면 atrium prompt eng');
});

// 되찾기(Recall): 판 언어를 따른다. 한국어 판은 옛 글, 영어 판은 영어
function recallBoard(lang) {
  const root = tmp(), dataDir = tmp();
  const cwd = path.join(tmp(), 'repo'); fs.mkdirSync(cwd, { recursive: true });
  const ws = { key: pathKey(cwd), kind: 'folder', root: normPath(cwd) };
  const store = new Store(path.join(dataDir, 'board.db'));
  store.insertWorkspace({ ...ws, createdAt: Date.now() });
  const b = {
    cfg: { convoRoots: [root], claudeProjects: root, claudeSessionsDir: tmp(), desktopSessionsDir: null, convoScanMs: 60000, sessionsDir: path.join(dataDir, 'sessions'), dataDir, hookTimeoutSec: 2, claudeJson: path.join(dataDir, 'none.json'), claudeCommand: 'claude' },
    store, bus: new EventEmitter(), sessions: new Map(), killing: new Set(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true,
    ensureWorkspace: () => false, broadcastWorkspaces: () => {}, boardLang: () => lang, resolveWorkspace: async () => ws,
  };
  const r = new Recall(b, { resolveCwd: async () => ws, readProcs: async () => [], settings: () => ({ ...DEFAULTS, autoOpenRepos: false }) });
  store.insertSession({ sessionId: '00000001-0000-4000-8000-00000000c420', name: 'sh1', cwd, permissionMode: 'manual', createdAt: 1, runtime: newRuntime({ kind: 'shell', hooked: false }), kind: 'shell', origin: 'board', workspaceKey: ws.key });
  store.updateSession('00000001-0000-4000-8000-00000000c420', { closedAt: Date.now(), closeReason: 'pane gone' });
  return { b, r, store };
}
test('되찾기: 닫힌 까닭·띄운 곳·오류 글이 판 언어를 따른다', async () => {
  for (const lang of ['ko', 'en']) {
    const { r, store } = recallBoard(lang);
    try {
      const closed = await r.closedList();
      const sh = closed.find((c) => c.name === 'sh1');
      assert.equal(sh.reasonLabel, lang === 'ko' ? '터미널 창을 찾을 수 없음' : 'Pane is gone');
      await assert.rejects(r.reopen({ session: 'nope' }), (e) => e.code === 'not_found' && e.message === (lang === 'ko' ? '닫힌 세션이 아닙니다: nope' : 'Not a closed session: nope'));
      await assert.rejects(r.archiveOld({ days: -1 }), (e) => e.code === 'bad_request' && (lang === 'ko' ? e.message === 'days는 0 이상으로 설정하세요.' : !HANGUL.test(e.message)));
      const known = new Map([['c1', { open: true }], ['c2', { open: false }]]);
      assert.equal(r.parentLabel('c1', null, known, new Map()), lang === 'ko' ? '보드 세션' : 'Board session');
      assert.equal(r.parentLabel('c2', null, known, new Map()), lang === 'ko' ? '보드에서 닫힌 세션' : 'Closed board session');
      assert.equal(r.parentLabel('c3', null, known, new Map()), lang === 'ko' ? '다른 대화' : 'Another conversation');
      await assert.rejects(r.missedDelete({}), (e) => e.code === 'bad_request' && (lang === 'ko' ? e.message === 'all, folder 또는 convos 중 하나를 지정하세요.' : !HANGUL.test(e.message)));
    } finally { r.stop && r.stop(); store.close && store.close(); }
  }
});
