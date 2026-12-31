// k21 시험(이슈 #22 M22): 배정 때 일 머리 셋째 줄이 지시에 적힌 경로의 관할 정본 경로를 대고(route, 글로브만), 아니면 지금과 바이트 단위로 같다.
// git 프로세스 없이 .git 폴더·gitdir 파일·commondir을 손으로 만든다(k18과 같은 꼴). 판 기록은 실제 Store(임시 폴더)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { WorkUnits, unitHeader } from '../src/work-units.mjs';
import { DocWatch, headTargetsOf, CANON_HEAD_TARGETS } from '../src/doc-watch.mjs';
import { workerTail, setDocsOff } from '../src/doc-check.mjs';
import { route } from '../src/know-core.mjs';
import { pathKey } from '../src/workspaces.mjs';
import { TEXTS } from '../src/texts/docs.mjs';

const tmp = (p = 'mtask-k21-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const NOW = 'NOW-BODY-MARK';
const TOPIC = (title, jur) => '# ' + title + '\n관할: ' + jur + '\n\n## 지금 기준\n- ' + NOW + ' ' + title + '\n\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n';
const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;
const BE = '.atrium/topics/be.md';
const CANVAS = '.atrium/topics/canvas.md';
const SPLIT = '.atrium/topics/split.md';
const DIR = '.atrium';

// 주 체크아웃(be: backend/src/**, canvas: 대문자 든 글로브) + 같은 저장소 워크트리(가지에만 split topic)
function repo({ topics = true } = {}) {
  const root = tmp();
  put(root, '.git/HEAD', 'ref: refs/heads/dev\n');
  put(root, '.atrium/BRIEF.md', '# BRIEF\n'); // 살아 있는 문서가 있어 문서 점검이 켜진다(docsOn)
  put(root, 'backend/src/a.mjs', '// a\n');
  if (topics) {
    put(root, BE, TOPIC('Backend', '`backend/src/**`'));
    put(root, CANVAS, TOPIC('Canvas', '`app/src/renderer/Canvas.jsx`'));
  }
  const wt = path.join(tmp(), 'w1');
  put(root, '.git/worktrees/w1/commondir', '../..\n');
  put(wt, '.git', 'gitdir: ' + path.join(root, '.git', 'worktrees', 'w1').split(path.sep).join('/') + '\n');
  put(wt, '.atrium/BRIEF.md', '# BRIEF\n');
  if (topics) {
    put(wt, BE, TOPIC('Backend', '`backend/src/**`'));
    put(wt, SPLIT, TOPIC('Split', '`backend/src/new.mjs`'));
  }
  return { root, key: pathKey(path.join(root, '.git')), wt };
}

function board({ root, key }) {
  const store = new Store(path.join(tmp('mtask-k21db-'), 'board.db'));
  store.insertWorkspace({ key, kind: 'git', root, createdAt: 1 });
  store.insertWorkspace({ key: 'm1:/srv/repo', kind: 'git', root: 'm1:/srv/repo', createdAt: 2 }); // 경로 대응 없는 원격 키
  const events = [];
  const add = store.addEvent.bind(store);
  store.addEvent = (sid, type, data) => { events.push({ sid, type, data }); return add(sid, type, data); };
  const b = {
    store, sessions: new Map(), log: () => {}, api: { broadcast: () => {} }, machines: { pathsOf: () => [] },
    features: { settings: { get: () => ({ language: 'ko' }) } },
    queue: { n: 0, enqueue() { return { deliveryId: 'd' + ++this.n }; }, cancel() {} },
  };
  b.docs = new DocWatch(b, null);
  const U = new WorkUnits(b, null);
  let n = 0;
  const sess = (o) => { const s = { sessionId: 's' + ++n, name: 'n' + n, kind: 'claude', lang: 'ko', workspaceKey: key, cwd: root, createdAt: n, ...o }; b.sessions.set(s.sessionId, s); return s; };
  const lead = sess({ name: 'lead' });
  const unit = (to, spec, origin = 'child') => ({ id: 'u' + ++n, from: lead.sessionId, to: to.sessionId, origin, spec, status: 'open', createdAt: n });
  // 지금 코드가 낼 머리(관할 정본 줄이 있으면 topics를 넘긴다)
  const expect = (u, to, topics = null, lang = 'ko') => unitHeader({ parent: U.nameOf(u.from), unitId: u.id, kind: 'claude', docs: workerTail(DIR, lang, topics), lang });
  return { b, U, store, events, sess, lead, unit, expect };
}
const third = (h) => h.split('\n')[2];

test('k21 (가): 지시에 관할 경로가 있으면 셋째 줄이 workerTail(dir, lang, [topic])과 같고, 본문·발췌는 붙지 않는다', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({});
  const u = B.unit(w, '`backend/src/a.mjs`의 버그를 고친다');
  const h = B.U.headerOf(u);
  assert.equal(h, B.expect(u, w, [BE]));
  assert.equal(third(h).endsWith(workerTail(DIR, 'ko', [BE])), true);
  assert.notEqual(workerTail(DIR, 'ko', [BE]), workerTail(DIR, 'ko'), '줄이 있으면 라우팅 문장 자리가 바뀐다');
  assert.ok(!h.includes(NOW), '지금 기준 발췌를 싣지 않는다');
  assert.equal(h.split('\n').length, 3, '머리는 세 줄 그대로');
});

test('k21 (가): 힌트 줄이 먼저고, 관할 topic이 여럿이면 route 순서대로 CANON_SHOWN개까지', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({});
  const u = B.unit(w, '할 일: app/src/renderer/Canvas.jsx 정리\n힌트: backend/src/a.mjs');
  const res = route({ root: r.root }, { targets: ['backend/src/a.mjs', 'app/src/renderer/canvas.jsx'], globOnly: true }).results.map((x) => x.pointer);
  assert.equal(B.U.headerOf(u), B.expect(u, w, res));
  assert.deepEqual([...res].sort(), [BE, CANVAS].sort());
});

test('k21 dispatch: 줄을 만든 시간이 unit_try 이벤트의 canonMs로 남고, topics가 없으면 남지 않는다', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({});
  B.U.dispatch(B.unit(w, 'backend/src/a.mjs 고치기'));
  const ev = B.events.filter((e) => e.type === 'unit_try');
  assert.equal(ev.length, 1);
  assert.equal(typeof ev[0].data.canonMs, 'number');
  const r2 = repo({ topics: false }); const B2 = board(r2);
  const w2 = B2.sess({});
  B2.U.dispatch(B2.unit(w2, 'backend/src/a.mjs 고치기'));
  const ev2 = B2.events.filter((e) => e.type === 'unit_try');
  assert.equal(ev2.length, 1);
  assert.equal('canonMs' in ev2[0].data, false);
});

test('k21 (나): 경로가 없거나 관할에 맞지 않거나 topics 폴더가 없으면 머리가 지금과 바이트 단위로 같다', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({});
  const plain = TEXTS.ko['rule.workerTail']({ dir: DIR }); // 줄이 없을 때의 글(canon 칸 없음)
  assert.equal(workerTail(DIR, 'ko'), plain);
  assert.equal(workerTail(DIR, 'ko', []), plain);
  for (const spec of ['경로 없는 지시', 'docs/notes.txt 와 tools/x.py 정리', '/abs/backend/src/a.mjs', 'a.mjs 만 적힌 지시']) {
    const u = B.unit(w, spec);
    assert.equal(B.U.headerOf(u), B.expect(u, w), spec);
    assert.ok(third(B.U.headerOf(u)).endsWith(plain), spec);
  }
  const r2 = repo({ topics: false }); const B2 = board(r2);
  const w2 = B2.sess({});
  const u2 = B2.unit(w2, 'backend/src/a.mjs 고치기');
  const noTopics = workerTail(DIR, 'ko', null, { hasTopics: false });
  assert.equal(B2.U.headerOf(u2), unitHeader({ parent: B2.U.nameOf(u2.from), unitId: u2.id, kind: 'claude', docs: noTopics, lang: 'ko' }));
  assert.equal(B2.U.headerOf(u2).includes('atrium know'), false);
});

test('k21 (다): 워크트리 워커는 가지에만 있는 topic을 받고, 작업 트리를 아직 모르는 갓 띄운 -w 워커는 주 체크아웃으로 판정한다', () => {
  const r = repo(); const B = board(r);
  const spec = 'backend/src/new.mjs 를 만든다';
  const wtw = B.sess({ rt: { home: { path: r.wt.split(path.sep).join('/') } } });
  const u1 = B.unit(wtw, spec);
  assert.equal(B.U.headerOf(u1), B.expect(u1, wtw, [BE, SPLIT]));
  const fresh = B.sess({}); // s.cwd = 주 체크아웃, rt.home 없음(첫 hook 전)
  const u2 = B.unit(fresh, spec);
  assert.equal(B.U.headerOf(u2), B.expect(u2, fresh, [BE]));
});

test('k21 (라): 문서 점검이 꺼진 곳, 경로 대응 없는 원격 키, raw·merge_request 일은 지금과 같다(줄 없음)', () => {
  const r = repo(); const B = board(r);
  const remote = B.sess({ workspaceKey: 'm1:/srv/repo', cwd: '/srv/repo', machine: 'm1' });
  const ur = B.unit(remote, 'backend/src/a.mjs 고치기');
  assert.equal(B.U.headerOf(ur), unitHeader({ parent: B.U.nameOf(ur.from), unitId: ur.id, kind: 'claude', docs: null, lang: 'ko' }));
  const w = B.sess({});
  assert.equal(B.U.headerOf(B.unit(w, 'backend/src/a.mjs', 'raw')), '');
  B.b.wtSessions = { headerFor: () => 'REQ-HEAD' };
  assert.equal(B.U.headerOf(B.unit(w, 'backend/src/a.mjs', 'merge_request')), 'REQ-HEAD');
  delete B.b.wtSessions;
  setDocsOff(r.root, true);
  const uo = B.unit(w, 'backend/src/a.mjs 고치기');
  assert.equal(B.U.headerOf(uo), unitHeader({ parent: B.U.nameOf(uo.from), unitId: uo.id, kind: 'claude', docs: null, lang: 'ko' }));
});

test('k21 (마): 부모 워크스페이스에 선 원격 하위는 주 체크아웃 기준 줄을 받고 가지에만 있는 topic은 나오지 않는다', () => {
  const r = repo(); const B = board(r);
  const rc = B.sess({ machine: 'm1', cwd: '/srv/wt', rt: { home: { path: r.wt.split(path.sep).join('/') } } });
  const u = B.unit(rc, 'backend/src/new.mjs 를 만든다');
  assert.equal(B.U.headerOf(u), B.expect(u, rc, [BE]));
});

test('k21 (바): 소문자로 뽑힌 경로가 대문자 든 관할 글로브(Canvas.jsx)에 맞는다', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({});
  const u = B.unit(w, 'APP/SRC/RENDERER/CANVAS.JSX 의 줄을 고친다');
  assert.equal(B.U.headerOf(u), B.expect(u, w, [CANVAS]));
});

test('k21 (사): en 머리와 rule.workerCanon en에 한글이 없고, en·ko 둘 다 키가 있다', () => {
  const r = repo(); const B = board(r);
  const w = B.sess({ lang: 'en' });
  const u = B.unit(w, 'fix backend/src/a.mjs');
  const h = B.U.headerOf(u);
  assert.equal(h, B.expect(u, w, [BE], 'en'));
  assert.ok(!HANGUL.test(h), h);
  assert.equal(typeof TEXTS.en['rule.workerCanon'], 'function');
  assert.equal(typeof TEXTS.ko['rule.workerCanon'], 'function');
  assert.ok(!HANGUL.test(TEXTS.en['rule.workerCanon']({ topics: [BE] })));
  assert.ok(TEXTS.en['rule.workerCanon']({ topics: [BE, CANVAS] }).includes(BE));
});

test('k21 route globOnly: 글로브에 안 맞는 경로는 끝 이름·주제어로 넘어가지 않는다(배정 때 git·파일 목록을 읽지 않는다)', () => {
  const r = repo();
  put(r.root, 'backend/src/x/a.mjs', '// a\n');
  const loose = route({ root: r.root }, { targets: ['backend'] });
  const strict = route({ root: r.root }, { targets: ['backend'], globOnly: true });
  assert.ok(loose.results.length >= 1, '주제어 부분 일치는 기본 길에서 산다');
  assert.equal(strict.results.length, 0);
  assert.deepEqual(strict.unmatched, ['backend']);
});

// route-hints(know 코호트 routing_error 4건): 지시가 "먼저 읽어라"로 적은 .atrium/topics 경로가 knowledge 정본의 관할 `.atrium/**`에 걸려
// 일 머리가 고칠 코드와 상관없이 knowledge 하나만 댔다. 지시가 짚은 topic은 그대로, 그 밖의 .atrium/ 경로는 route에 태우지 않는다
const KNOW = '.atrium/topics/knowledge.md';
const SEND = '.atrium/topics/send.md';
function repoK() {
  const r = repo();
  put(r.root, KNOW, TOPIC('Knowledge', '정본, `.atrium/**`, `scripts/check-docs.mjs`'));
  put(r.root, SEND, TOPIC('Send', '`app/src/renderer/Sidebar.jsx`'));
  return r;
}

test('route-hints: 지시가 짚은 topic 경로는 그 topic이고 knowledge(.atrium/**)로 가지 않는다(코호트 4건의 지시 꼴)', () => {
  const r = repoK(); const B = board(r);
  const w = B.sess({});
  const cases = [
    ['지시서 C:/work/repo/experiments/knowledge/brief-x.md 대로 고쳐라. 정본 .atrium/topics/be.md 와 canvas.md K5 문단을 읽어라.', [BE]],
    ['지시서 C:/work/repo/experiments/knowledge/brief-y.md 대로 고쳐라. 정본 .atrium/topics/send.md 와 feature-recall.md J를 먼저 읽어라.', [SEND]],
    ['정본 .atrium/topics/send.md, .atrium/topics/be.md, recovery.md D2를 먼저 읽어라.', [SEND, BE]],
  ];
  for (const [spec, want] of cases) {
    const u = B.unit(w, spec);
    assert.equal(B.U.headerOf(u), B.expect(u, w, want), spec);
    assert.ok(!B.U.headerOf(u).includes(KNOW), spec);
  }
});

test('route-hints: 지시가 짚은 topic과 고칠 코드의 관할 topic이 함께 나오고(짚은 것 먼저, 겹치면 한 번), 없는 topic·다른 .atrium/ 경로는 줄을 만들지 않는다', () => {
  const r = repoK(); const B = board(r);
  const w = B.sess({});
  const u1 = B.unit(w, '정본 .atrium/topics/send.md 를 읽고 app/src/renderer/Sidebar.jsx 와 backend/src/a.mjs 를 고친다');
  assert.equal(B.U.headerOf(u1), B.expect(u1, w, [SEND, BE]));
  const u2 = B.unit(w, 'scripts/check-docs.mjs 를 고친다. .atrium/ARCH.md 라우팅 표를 읽어라');
  assert.equal(B.U.headerOf(u2), B.expect(u2, w, [KNOW]), '코드 경로가 knowledge 관할이면 knowledge는 그대로 나온다');
  for (const spec of ['.atrium/ARCH.md 와 .atrium/BRIEF.md 를 먼저 읽어라', '정본 .atrium/topics/nope.md 를 읽어라']) {
    const u = B.unit(w, spec);
    assert.equal(B.U.headerOf(u), B.expect(u, w), spec);
  }
});

test('route-hints headTargetsOf: .atrium/ 경로는 route에서 빠지고 topic 경로만 named, 절대 경로 꼴은 빠진다, routed는 CANON_HEAD_TARGETS까지', () => {
  assert.deepEqual(headTargetsOf(['.atrium/topics/a.md', '.atrium/arch.md', '/x/b.mjs', 'backend/src/c.mjs', '.atrium/topics/a.md', '.atrium/topics/sub/d.md']),
    { named: ['.atrium/topics/a.md', '.atrium/topics/sub/d.md'], routed: ['backend/src/c.mjs'] });
  assert.deepEqual(headTargetsOf([]), { named: [], routed: [] });
  const many = Array.from({ length: CANON_HEAD_TARGETS + 3 }, (_, i) => `src/f${i}.mjs`);
  assert.equal(headTargetsOf(many).routed.length, CANON_HEAD_TARGETS);
});
