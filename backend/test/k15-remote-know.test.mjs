// k15 시험(이슈 #20 1번): 원격 기계 워크스페이스(`<기계>:/경로`)와 워크트리 워커에서 atrium know·docs가 읽는 뿌리.
// - 경로 대응 없는 원격 뿌리는 조용히 빈 결과(빈 색인·topics 0)를 내지 않고 remote_unmapped로 거절한다. 대응이 있으면 그 이 PC 폴더를 읽는다.
// - 워크트리 워커(s.workspaceKey는 주 체크아웃)의 know --for와 docs 점검은 그 작업 트리의 .atrium/을 읽는다. 색인 찾기는 주 체크아웃 그대로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { KnowService } from '../src/know.mjs';
import { DocWatch, docHandlers } from '../src/doc-watch.mjs';
import { checkDocs } from '../src/doc-check.mjs';
import { localRootOf, sessionCheckoutOf, checkoutTopOf } from '../src/know-root.mjs';
import { closeAll } from '../src/know-core.mjs';
import { pathKey } from '../src/workspaces.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k15-'));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const TOPIC = (title, jur) => `# ${title}\n관할: ${jur}\n\n## 지금 기준\n- x\n\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n`;

// 주 체크아웃(topics: api) + 워크트리(브랜치에서 topics를 나눠 새 topic: split)
function repo() {
  const root = tmp();
  G(root, 'init', '-q', '-b', 'dev');
  put(root, 'backend/src/api.mjs', '// api\n');
  put(root, '.atrium/topics/api.md', TOPIC('API', '`backend/src/**`'));
  G(root, 'add', '-A'); G(root, 'commit', '-q', '-m', 'init');
  const wt = path.join(root, '.claude', 'worktrees', 'w1');
  G(root, 'worktree', 'add', '-q', '-b', 'worktree-w1', wt, 'dev');
  put(wt, 'backend/src/new.mjs', '// 새 파일\n');
  put(wt, '.atrium/topics/split.md', TOPIC('나눈 주제', '`backend/src/new.mjs`'));
  return { root, wt };
}
function fakeBoard(workspaces, paths = {}) {
  return {
    cfg: { dataDir: tmp() }, log: () => {},
    store: { getWorkspace: (k) => workspaces[k] || null, addEvent: () => {}, unitsFrom: () => [] },
    machines: { pathsOf: (m) => paths[m] || [] },
    sessions: new Map(),
    async resolveWorkspace(ref) { return { key: ref }; },
  };
}
const sess = (o) => ({ sessionId: 's-' + Math.random().toString(16).slice(2), name: 'w', kind: 'claude', lang: 'ko', ...o });

test('k15 localRootOf: 이 PC 뿌리는 그대로, 원격 뿌리는 경로 대응으로, 대응 없거나 대응 폴더가 없으면 root null', () => {
  const local = tmp();
  assert.deepEqual(localRootOf(local), { root: local, remote: null });
  const un = localRootOf('box:/home/u/repo', () => []);
  assert.equal(un.root, null); assert.deepEqual(un.remote, { machine: 'box', path: '/home/u/repo', local: null });
  const pathsOf = (m) => (m === 'box' ? [{ local: local.split(path.sep).join('/'), remote: '/mnt/pc' }] : []);
  const hit = localRootOf('box:/mnt/pc', pathsOf);
  assert.equal(path.resolve(hit.root), path.resolve(local));
  const gone = localRootOf('box:/mnt/pc/none', pathsOf);
  assert.equal(gone.root, null, '대응 폴더가 이 PC에 없다'); assert.ok(gone.remote.local);
  assert.equal(localRootOf('C:/x').remote, null, '드라이브 문자는 원격이 아니다');
});

test('k15 1a: 경로 대응 없는 원격 워크스페이스의 know --for·찾기는 remote_unmapped(조용한 빈 결과 아님), 대응이 있으면 그 폴더를 읽는다', async () => {
  const { root } = repo();
  const b = fakeBoard({ 'box:/home/u/repo': { root: 'box:/home/u/repo' }, 'box:/mnt/pc': { root: 'box:/mnt/pc' } }, { box: [{ local: root.split(path.sep).join('/'), remote: '/mnt/pc' }] });
  const k = new KnowService(b, { worker: false });
  try {
    const s = sess({ workspaceKey: 'box:/home/u/repo', paneId: 'box/t1' });
    for (const body of [{ action: 'route', targets: ['backend/src/api.mjs'] }, { action: 'search', q: 'api' }]) {
      await assert.rejects(k.verb(s, body), (e) => e.code === 'remote_unmapped' && /box:\/home\/u\/repo/.test(e.message) && /경로 대응/.test(e.message) && /\.atrium\/topics/.test(e.message), body.action);
    }
    const en = sess({ workspaceKey: 'box:/home/u/repo', paneId: 'box/t2', lang: 'en' });
    await assert.rejects(k.verb(en, { action: 'route', targets: ['x'] }), (e) => e.code === 'remote_unmapped' && /Path mappings/.test(e.message));
    const m = sess({ workspaceKey: 'box:/mnt/pc', paneId: 'box/t3' });
    const r = await k.verb(m, { action: 'route', targets: ['backend/src/api.mjs'] });
    assert.deepEqual(r.result.results.map((x) => x.pointer), ['.atrium/topics/api.md'], '대응한 이 PC 폴더의 topics');
    // 사람 API도 같은 판정
    b.know = k;
    const { knowHandlers } = await import('../src/know.mjs');
    await assert.rejects(knowHandlers(b)['know.route']({ workspace: 'box:/home/u/repo', targets: ['x'] }), (e) => e.code === 'remote_unmapped');
    // 미리 짓기·고치기는 대응 없는 원격 뿌리를 짓지 않는다
    assert.equal(k.prebuild('box:/home/u/repo', 't'), null);
  } finally { await k.close(); closeAll(); }
});

test('k15 1a: 경로 대응 없는 원격 워크스페이스의 atrium docs는 경로 오류 대신 remote_unmapped, 대응이 있으면 그 폴더를 본다', async () => {
  const { root } = repo();
  const b = fakeBoard({ 'box:/home/u/repo': { root: 'box:/home/u/repo' }, 'box:/mnt/pc': { root: 'box:/mnt/pc' } }, { box: [{ local: root.split(path.sep).join('/'), remote: '/mnt/pc' }] });
  const seen = [];
  const dw = new DocWatch(b, null, { checker: (r) => { seen.push(r); return checkDocs(r); } });
  const s = sess({ workspaceKey: 'box:/home/u/repo', paneId: 'box/t1' });
  for (const action of ['status', 'init', 'on', 'off']) await assert.rejects(dw.verb(s, { action }), (e) => e.code === 'remote_unmapped', action);
  assert.equal(dw.rootOf(s), null, '판 길목(턴 끝 점검·done 꼬리·첫 위임)도 원격 뿌리를 이 PC 경로로 넘기지 않는다');
  assert.equal(dw.onDelegate(s), null);
  assert.ok(!fs.existsSync(path.resolve('box:')), '백엔드 cwd에 원격 이름 폴더를 만들지 않는다');
  await dw.verb(sess({ workspaceKey: 'box:/mnt/pc', paneId: 'box/t2' }), {});
  assert.equal(path.resolve(seen.at(-1)), path.resolve(root));
  const h = docHandlers(b);
  await assert.rejects(h['docs.status']({ workspace: 'box:/home/u/repo' }), (e) => e.code === 'remote_unmapped');
});

test('k15 1b: 워크트리 워커의 know --for와 docs 점검은 그 작업 트리의 .atrium/을 읽는다(찾기 색인·주 체크아웃 세션은 그대로)', async () => {
  const { root, wt } = repo();
  const key = pathKey(path.join(root, '.git')); // k18(M2c): 워크스페이스 키는 git 공통 폴더(workspaces.mjs)
  const b = fakeBoard({ [key]: { root } });
  const k = new KnowService(b, { worker: false });
  try {
    const worker = sess({ workspaceKey: key, cwd: path.join(wt, 'backend'), git: { isWorktree: true, cwd: path.join(wt, 'backend'), root: wt } });
    const lead = sess({ workspaceKey: key, cwd: root, git: { isWorktree: false, cwd: root, root } });
    assert.equal(path.resolve(sessionCheckoutOf(worker, root)), path.resolve(wt));
    assert.equal(sessionCheckoutOf(lead, root), null, '주 체크아웃 세션은 워크스페이스 뿌리 그대로');
    assert.equal(sessionCheckoutOf({ ...worker, paneId: 'box/t1' }, root), null, '원격 기계 세션은 보지 않는다');
    const w = await k.verb(worker, { action: 'route', targets: ['backend/src/new.mjs'] });
    assert.deepEqual(w.result.results.map((x) => x.pointer).sort(), ['.atrium/topics/api.md', '.atrium/topics/split.md'], '워커 브랜치에서 나눈 topic도');
    const l = await k.verb(lead, { action: 'route', targets: ['backend/src/new.mjs'] });
    assert.deepEqual(l.result.results.map((x) => x.pointer), ['.atrium/topics/api.md'], '주 체크아웃은 옛 관할');
    // .atrium/이 없는 작업 트리는 주 체크아웃으로
    const bare = tmp(); G(bare, 'init', '-q');
    assert.equal(sessionCheckoutOf(sess({ cwd: bare }), root), null);
    assert.equal(path.resolve(checkoutTopOf(path.join(wt, 'backend', 'src'))), path.resolve(wt));
    // docs 점검
    const seen = [];
    const dw = new DocWatch(b, null, { checker: (r) => { seen.push(r); return checkDocs(r); } });
    await dw.verb(worker, {});
    assert.equal(path.resolve(seen.at(-1)), path.resolve(wt));
    await dw.verb(lead, {});
    assert.equal(path.resolve(seen.at(-1)), path.resolve(root));
  } finally { await k.close(); closeAll(); }
});
