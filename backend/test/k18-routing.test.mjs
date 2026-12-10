// k18 시험(이슈 #22 M2a·M2b·M2c, M1에서 넘어온 단언 넷): atrium know --for가 어느 트리를 읽고 그것을 남기고 말하는가.
// git 프로세스 없이 .git 폴더·gitdir 파일·commondir을 손으로 만든다(워크스페이스 키 = pathKey(git 공통 폴더), workspaces.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KnowService } from '../src/know.mjs';
import { DocWatch } from '../src/doc-watch.mjs';
import { sessionTreeOf, sessionCheckoutOf, commonDirOf } from '../src/know-root.mjs';
import { closeAll } from '../src/know-core.mjs';
import { pathKey } from '../src/workspaces.mjs';
import { TEXTS as KNOW } from '../src/texts/know.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k18-'));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const TOPIC = (title, jur) => `# ${title}\n관할: ${jur}\n\n## 지금 기준\n- x\n\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n`;
const HANGUL = /[\u3131-\u318e\uac00-\ud7a3]/;

// 주 체크아웃(.git 폴더, topic api) + 같은 저장소 워크트리 둘(wt: .atrium에 split topic, bare: .atrium 없음) + 다른 저장소(other: .atrium 있음)
function repo() {
  const root = tmp();
  put(root, '.git/HEAD', 'ref: refs/heads/dev\n');
  put(root, 'backend/src/api.mjs', '// api\n');
  put(root, '.atrium/topics/api.md', TOPIC('API', '`backend/src/**`'));
  const linked = (name) => {
    const dir = path.join(tmp(), name);
    put(root, `.git/worktrees/${name}/commondir`, '../..\n');
    put(dir, '.git', `gitdir: ${path.join(root, '.git', 'worktrees', name).split(path.sep).join('/')}\n`);
    put(dir, 'backend/src/api.mjs', '// api\n');
    return dir;
  };
  const wt = linked('w1');
  put(wt, 'backend/src/new.mjs', '// new\n');
  put(wt, '.atrium/topics/api.md', TOPIC('API', '`backend/src/**`')); // 워크트리는 같은 커밋의 사본에 topic 하나를 더했다
  put(wt, '.atrium/topics/split.md', TOPIC('Split', '`backend/src/new.mjs`'));
  const bare = linked('w2');
  const other = tmp();
  put(other, '.git/HEAD', 'ref: refs/heads/main\n');
  put(other, '.atrium/topics/elsewhere.md', TOPIC('Elsewhere', '`backend/src/**`'));
  // 다른 저장소의 워크트리(gitdir이 다른 공통 폴더로 간다)
  const foreign = path.join(tmp(), 'f1');
  put(other, '.git/worktrees/f1/commondir', '../..\n');
  put(foreign, '.git', `gitdir: ${path.join(other, '.git', 'worktrees', 'f1')}\n`);
  put(foreign, '.atrium/topics/foreign.md', TOPIC('Foreign', '`backend/src/**`'));
  return { root, key: pathKey(path.join(root, '.git')), wt, bare, other, foreign };
}
function fakeBoard(workspaces, { leads = [] } = {}) {
  const b = {
    cfg: { dataDir: tmp() }, log: () => {},
    store: { getWorkspace: (k) => workspaces[k] || null, addEvent: () => {}, unitsFrom: (sid) => (leads.includes(sid) ? [{ unitId: 'U1' }] : []) },
    machines: { pathsOf: () => [] },
    sessions: new Map(),
  };
  b.docs = new DocWatch(b, null); // 지휘 판정(isLead)은 실제 코드
  return b;
}
let n = 0;
const sess = (o) => ({ sessionId: `s${++n}`, name: `w${n}`, kind: 'claude', lang: 'ko', ...o });
const usage = (k) => fs.readFileSync(k.usageFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const ptrs = (r) => r.result.results.map((x) => x.pointer).sort();

test('k18 M2c: commonDirOf는 git 없이 .git 폴더·gitdir 파일의 commondir을 따라 공통 폴더를 찾는다', () => {
  const { root, key, wt, foreign, other } = repo();
  assert.equal(pathKey(commonDirOf(root)), key);
  assert.equal(pathKey(commonDirOf(wt)), key, '워크트리의 공통 폴더는 주 체크아웃의 .git');
  assert.equal(pathKey(commonDirOf(foreign)), pathKey(path.join(other, '.git')));
  assert.equal(commonDirOf(tmp()), null);
});

test('k18 M2a·M2c: s.cwd가 주 체크아웃이고 rt.home이 워크트리인 세션이 워크트리 topic을 받고, route 기록에 tree가 남는다', async () => {
  const { root, key, wt } = repo();
  const k = new KnowService(fakeBoard({ [key]: { root } }), { worker: false });
  try {
    const worker = sess({ workspaceKey: key, cwd: root, rt: { home: { path: wt.split(path.sep).join('/') } } });
    const lead = sess({ workspaceKey: key, cwd: root });
    assert.equal(path.resolve(sessionCheckoutOf(worker, root)), path.resolve(wt));
    const w = await k.verb(worker, { action: 'route', targets: ['backend/src/new.mjs'] });
    assert.deepEqual(ptrs(w), ['.atrium/topics/api.md', '.atrium/topics/split.md']);
    const l = await k.verb(lead, { action: 'route', targets: ['backend/src/new.mjs'] });
    assert.deepEqual(ptrs(l), ['.atrium/topics/api.md']);
    const recs = usage(k).filter((r) => r.cmd === 'route');
    assert.deepEqual(recs.map((r) => [r.session.id, r.tree]), [[worker.sessionId, 'worktree'], [lead.sessionId, 'main']]);
  } finally { await k.close(); closeAll(); }
});

test('k18 M2c: 공통 폴더가 워크스페이스 키와 다른 트리(.atrium이 있는 다른 저장소·그 워크트리)는 쓰지 않는다', async () => {
  const { root, key, other, foreign } = repo();
  const k = new KnowService(fakeBoard({ [key]: { root } }), { worker: false });
  try {
    for (const cwd of [other, path.join(foreign, '.atrium')]) {
      const s = sess({ workspaceKey: key, cwd });
      assert.deepEqual(sessionTreeOf(s, root), { root: null, mayDiffer: false }, cwd);
      const r = await k.verb(s, { action: 'route', targets: ['backend/src/api.mjs'] });
      assert.deepEqual(ptrs(r), ['.atrium/topics/api.md'], '주 체크아웃이 답한다');
      assert.ok(!r.out.includes(KNOW.ko.routeMainTree({ root })), '다른 저장소는 가지 고지 대상이 아니다');
    }
    assert.ok(usage(k).every((r) => r.tree === 'main'));
  } finally { await k.close(); closeAll(); }
});

test('k18 M2: 워크트리 세션도 검색 결과는 주 체크아웃 색인 그대로이고 search 기록에는 tree가 없다', async () => {
  const { root, key, wt } = repo();
  const k = new KnowService(fakeBoard({ [key]: { root } }), { worker: false });
  try {
    const worker = sess({ workspaceKey: key, cwd: root, rt: { home: { path: wt } } });
    const lead = sess({ workspaceKey: key, cwd: root });
    const a = await k.verb(worker, { action: 'search', q: 'API', json: true });
    const b2 = await k.verb(lead, { action: 'search', q: 'API', json: true });
    assert.deepEqual(a.result.results, b2.result.results);
    assert.ok(!a.result.results.some((x) => String(x.pointer).includes('split.md')), '워크트리 파일은 색인에 없다');
    assert.ok(usage(k).every((r) => !('tree' in r)));
  } finally { await k.close(); closeAll(); }
});

test('k18 M2b: 가지가 다를 수 있는데 주 체크아웃이 답하면 출력 끝에 routeMainTree 한 줄(지휘 세션·주 체크아웃 세션은 없음)', async () => {
  const { root, key, bare } = repo();
  const leadRemote = sess({ workspaceKey: key, paneId: 'box/t9', cwd: '/home/u/wt' });
  const b = fakeBoard({ [key]: { root } }, { leads: [leadRemote.sessionId] });
  const k = new KnowService(b, { worker: false });
  try {
    const remoteChild = sess({ workspaceKey: key, paneId: 'box/t1', cwd: '/home/u/wt' }); // 이 PC 부모의 워크스페이스에 선 원격 하위
    const noAtrium = sess({ workspaceKey: key, cwd: bare, lang: 'en' }); // .atrium이 없는 같은 저장소 워크트리
    const main = sess({ workspaceKey: key, cwd: root });
    const body = { action: 'route', targets: ['backend/src/api.mjs'] };
    const r1 = await k.verb(remoteChild, body);
    assert.equal(r1.out.trimEnd().split('\n').at(-1), KNOW.ko.routeMainTree({ root }));
    assert.equal(Number(/\d+/.exec(r1.out.split('\n')[0])[0]), r1.out.length, '머리 줄의 글자 수는 붙인 줄까지 센다');
    const r2 = await k.verb(noAtrium, body);
    const last = r2.out.trimEnd().split('\n').at(-1);
    assert.equal(last, KNOW.en.routeMainTree({ root }));
    assert.ok(!HANGUL.test(KNOW.en.routeMainTree({ root: 'C:/r' })), 'en 글에 한글 없음');
    const j = await k.verb(remoteChild, { ...body, json: true });
    const parsed = JSON.parse(j.out);
    assert.deepEqual(parsed.lines, [KNOW.ko.routeMainTree({ root })]); assert.equal(parsed.total_chars, j.out.length);
    for (const s of [leadRemote, main]) {
      const r = await k.verb(s, body);
      assert.ok(!r.out.includes(KNOW.ko.routeMainTree({ root })), s.name);
      assert.equal(r.result.lines, undefined);
    }
    assert.deepEqual(r1.result.results.map((x) => x.pointer), ['.atrium/topics/api.md'], '고지는 결과를 바꾸지 않는다');
    assert.ok(usage(k).every((r) => r.tree === 'main'));
  } finally { await k.close(); closeAll(); }
});

test('k18 M1(넘겨받은 단언 넷): 경로 대응 없는 원격 워크스페이스에서 know open 실패, --usage 통과, en 글에 한글 없음, 색인 파일 없음', async () => {
  const ws = 'box:/home/u/repo';
  const b = fakeBoard({ [ws]: { root: ws } });
  const k = new KnowService(b, { worker: false });
  try {
    const ko = sess({ workspaceKey: ws, paneId: 'box/t1' });
    const en = sess({ workspaceKey: ws, paneId: 'box/t2', lang: 'en' });
    await assert.rejects(k.verb(ko, { action: 'open', pointer: '.atrium/topics/api.md:1-3' }), (e) => e.code === 'remote_unmapped');
    for (const body of [{ action: 'open', pointer: 'x.md:1-2' }, { action: 'search', q: 'api' }, { action: 'route', targets: ['x'] }, { action: 'unit', unit: 'P1' }]) {
      await assert.rejects(k.verb(en, body), (e) => e.code === 'remote_unmapped' && !HANGUL.test(e.message), body.action);
    }
    const u = await k.verb(en, { action: 'usage' });
    assert.equal(typeof u.out, 'string'); assert.ok(u.usage && u.usage.total);
    assert.ok(!HANGUL.test(u.out), 'en 사용 집계에 한글 없음');
    const files = fs.existsSync(k.dir) ? fs.readdirSync(k.dir) : [];
    assert.deepEqual(files.filter((f) => f.endsWith('.sqlite')), [], '색인 파일을 만들지 않는다');
  } finally { await k.close(); closeAll(); }
});
