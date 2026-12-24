// 워크트리를 치울 때 git이 무시하는 파일(experiments/, .env, backend/.dev/ 등)이 말없이 지워지던 결함(2026-12-24).
// 경위: 깨끗함은 git status(무시 파일은 나오지 않는다)로 보고, git worktree remove는 --force 없이도 무시 파일을 함께 지운다. 옮기던 것은 진행 메모뿐이었다.
// 불변식:
//   1. 워커가 만든 무시 파일은 지우기 전에 주 체크아웃의 git 밖 자리(.atrium/records/wt-<워크트리 폴더>/)로 옮긴다. 있는 파일은 덮지 않는다.
//   2. 다시 만들 수 있는 것(node_modules, 캐시, git이 폴더째 무시하는 빌드 산출물)과 주 체크아웃 같은 자리에 같은 내용이 있는 파일은 옮기지 않는다.
//   3. 링크·정션 안으로 들어가지 않는다. git이 무시하지 않는 자리로는 옮기지 않는다.
//   4. 상한을 넘거나 옮기지 못하면 워크트리·브랜치를 그대로 두고 부모에게 알린다. 옮긴 것은 부모의 다음 글 앞에 한 줄(턴을 만들지 않는다).
//   5. 사람이 카드에서 고른 지우기도 카드가 말하지 않은 무시 파일은 지우지 않는다(다시 묻는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Lander } from '../src/land.mjs';
import { markGoneWorktree, retryLeftovers, leftoverInventory } from '../src/wt-leftovers.mjs';

const tmp = (p = 'mtask-wtig-') => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const put = (dir, rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); return p; };
const read = (dir, rel) => { try { return fs.readFileSync(path.join(dir, rel), 'utf8'); } catch { return null; } };
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };
const IGNORE = 'node_modules/\ndist/\nout/\n*.log\n.env\n/experiments/\nbackend/.dev/\n';
function memStore() {
  const meta = new Map(); const events = [];
  return { events, getMeta: (k) => (meta.has(k) ? JSON.parse(meta.get(k)) : null), setMeta: (k, v) => meta.set(k, JSON.stringify(v)), addEvent: (sid, type, data) => events.push({ sid, type, data }), openTryOf: () => null };
}
function setup(name, ignore = IGNORE) {
  const main = tmp();
  G(main, 'init', '-q', '-b', 'dev'); put(main, '.gitignore', ignore); put(main, 'a.txt', 'a\n'); G(main, 'add', '.'); G(main, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp('mtask-wtig-wt-'), name);
  G(main, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  return { main, wt, branch: 'worktree-' + name, kept: path.join(main, '.atrium', 'records', 'wt-' + name), job: { root: main, worktree: wt, branch: 'worktree-' + name, target: 'dev', holder: main } };
}
function lander(opts = {}) {
  const sent = []; const queue = Object.assign(new EventEmitter(), { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } });
  const parent = { sessionId: 'P', name: 'lead' };
  const b = { store: memStore(), sessions: new Map([['P', parent]]), queue, log: () => {} };
  const L = new Lander(b, { nameOf: () => null }, { cleanDelayMs: 10, closeDelayMs: 1, leftoverDelaysMs: [], ...opts });
  L.langOf = () => 'ko';
  return { L, b, sent, queue };
}

test('무시 파일: 워커가 만든 것은 주 체크아웃의 git 밖 자리로 옮긴 뒤 지운다. 다시 만들 수 있는 것과 같은 내용은 옮기지 않는다', async () => {
  const x = setup('ig1');
  put(x.wt, 'experiments/deep/r.md', 'result\n'); put(x.wt, 'experiments/run/out/r.json', '{}'); put(x.wt, '.env', 'KEY=worker\n'); put(x.wt, 'backend/.dev/board.db', 'db'); put(x.wt, 'sub/한글 폴더/k.log', 'log\n');
  put(x.wt, 'dist/app.js', 'built'); put(x.wt, 'node_modules/p/i.js', 'dep'); put(x.wt, 'experiments/tool/node_modules/q/i.js', 'dep');
  put(x.wt, 'experiments/same.md', 'same\n'); put(x.main, 'experiments/same.md', 'same\n');
  put(x.wt, 'experiments/diff.md', 'worker\n'); put(x.main, 'experiments/diff.md', 'main\n'); put(x.main, '.env', 'KEY=main\n');
  const r = await lander().L.clean(x.job);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(fs.existsSync(x.wt), false);
  assert.equal(read(x.kept, 'experiments/deep/r.md'), 'result\n'); assert.equal(read(x.kept, 'experiments/run/out/r.json'), '{}', '무시 폴더 안의 out은 결과일 수 있다');
  assert.equal(read(x.kept, '.env'), 'KEY=worker\n'); assert.equal(read(x.kept, 'backend/.dev/board.db'), 'db'); assert.equal(read(x.kept, 'sub/한글 폴더/k.log'), 'log\n');
  assert.equal(read(x.kept, 'experiments/diff.md'), 'worker\n');
  assert.equal(read(x.main, 'experiments/diff.md'), 'main\n', '주 체크아웃의 것은 그대로'); assert.equal(read(x.main, '.env'), 'KEY=main\n');
  for (const f of ['experiments/same.md', 'dist/app.js', 'node_modules/p/i.js', 'experiments/tool/node_modules/q/i.js']) assert.equal(fs.existsSync(path.join(x.kept, f)), false, f);
  assert.equal(r.ignored.files, 6); assert.equal(r.ignored.dir, x.kept.split(path.sep).join('/'));
  assert.doesNotMatch(G(x.main, 'status', '--porcelain', '-uall'), /records|\.env/, 'git이 추적하는 자리로 옮기지 않는다');
});

test('무시 파일: 옮길 것이 없으면 자리를 만들지 않고 전처럼 지운다', async () => {
  const x = setup('ig2');
  put(x.wt, 'dist/app.js', 'built'); put(x.wt, 'node_modules/p/i.js', 'dep');
  const r = await lander().L.clean(x.job);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.ignored, undefined);
  assert.equal(fs.existsSync(x.wt), false); assert.equal(fs.existsSync(path.join(x.main, '.atrium')), false);
});

test('무시 파일: 링크·정션 안으로 들어가지 않고 대상도 그대로 둔다', async () => {
  const x = setup('ig3', IGNORE + '/linked/\n');
  const ext = tmp('mtask-wtig-ext-'); put(ext, 'keep.txt', 'keep');
  put(x.wt, 'experiments/r.md', 'r'); fs.symlinkSync(ext, path.join(x.wt, 'experiments', 'link'), 'junction'); fs.symlinkSync(ext, path.join(x.wt, 'linked'), 'junction');
  const r = await lander().L.clean(x.job);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.ignored.files, 1);
  assert.equal(read(x.kept, 'experiments/r.md'), 'r'); assert.equal(fs.existsSync(path.join(x.kept, 'experiments', 'link')), false); assert.equal(fs.existsSync(path.join(x.kept, 'linked')), false);
  assert.equal(read(ext, 'keep.txt'), 'keep');
});

test('무시 파일: 같은 이름의 앞 워크트리 것을 덮지 않고 옆 자리에 둔다. 같은 것을 다시 옮기면 늘지 않는다', async () => {
  const x = setup('ig4');
  put(x.kept, 'experiments/r.md', 'older worker\n'); put(x.wt, 'experiments/r.md', 'newer\n');
  G(x.main, 'worktree', 'lock', x.wt); // 옮긴 뒤 지우기만 실패한다
  const L = lander().L;
  const a = await L.clean(x.job);
  assert.equal(a.why, 'remove_failed', JSON.stringify(a));
  G(x.main, 'worktree', 'unlock', x.wt);
  const r = await L.clean(x.job);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(read(x.kept, 'experiments/r.md'), 'older worker\n'); assert.equal(read(x.kept + '-2', 'experiments/r.md'), 'newer\n');
  assert.equal(fs.existsSync(x.kept + '-3'), false);
});

test('무시 파일: 상한을 넘거나 옮기지 못하면 워크트리와 브랜치를 그대로 둔다', async () => {
  for (const [name, opts, prep] of [
    ['ig5a', { ignoredMaxBytes: 10 }, () => {}],
    ['ig5b', { ignoredMaxFiles: 1 }, () => {}],
    ['ig5c', {}, (x) => put(x.main, '.atrium', 'not a folder')],
    ['ig5d', {}, (x) => put(x.main, '.atrium/.gitignore', '/records/\n/briefs/\n/progress/\n/merge/\n/private/\n!/records/\n')], // git이 그 자리를 무시하지 않는다
  ]) {
    const x = setup(name); prep(x);
    put(x.wt, 'experiments/r1.md', 'long result one\n'); put(x.wt, '.env', 'K=1\n');
    const r = await lander(opts).L.clean(x.job);
    assert.equal(r.ok, false, name + JSON.stringify(r)); assert.equal(r.why, 'ignored_failed', name); assert.equal(r.ignored.files >= 1, true, name);
    assert.equal(read(x.wt, 'experiments/r1.md'), 'long result one\n', name); assert.equal(read(x.wt, '.env'), 'K=1\n', name); assert.equal(hasRef(x.main, 'refs/heads/' + x.branch), true, name);
  }
});

test('착지 뒤 알림: 옮긴 자리는 부모의 다음 글 앞에 한 줄(전달이 실패하면 되돌린다), 못 옮겼으면 곧바로 한 번', async () => {
  const x = setup('ig6'); put(x.wt, 'experiments/r.md', 'r');
  const t = lander();
  t.L.pendingClose.set('S', { ...x.job, parent: 'P', name: 'ig6' }); await t.L.run('S');
  assert.equal(fs.existsSync(x.wt), false);
  assert.equal(t.sent.length, 0, '옮기기만으로 부모의 턴을 만들지 않는다');
  const line = t.L.attachFront('P', 'dx');
  assert.ok(line.includes(x.kept.split(path.sep).join('/')) && line.includes('@ig6'), line);
  assert.equal(t.L.attachFront('P', 'dy'), null, '한 번만');
  t.queue.emit('delivery', { deliveryId: 'dx', status: 'failed' });
  assert.equal(t.L.attachFront('P', 'dz'), line);
  const y = setup('ig7'); put(y.wt, 'experiments/r.md', 'too long for the cap');
  const u = lander({ ignoredMaxBytes: 4 });
  u.L.pendingClose.set('S', { ...y.job, parent: 'P', name: 'ig7' }); await u.L.run('S');
  assert.equal(read(y.wt, 'experiments/r.md'), 'too long for the cap');
  assert.equal(u.sent.length, 1, JSON.stringify(u.sent)); assert.equal(u.sent[0].sid, 'P');
  assert.ok(u.sent[0].text.startsWith('[Atrium] ') && u.sent[0].text.includes('experiments/r.md') && u.sent[0].text.includes('ig7'), u.sent[0].text);
});

test('사람이 고른 지우기(force): 무시 파일을 옮기고 지운다. 못 옮기면 카드가 말한 뒤(dropIgnored)에만 지운다', async () => {
  const x = setup('ig8'); put(x.wt, 'experiments/r.md', 'r'); put(x.wt, 'draft.txt', 'uncommitted');
  const r = await lander().L.clean({ root: x.main, worktree: x.wt, branch: x.branch, force: true });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(read(x.kept, 'experiments/r.md'), 'r');
  const y = setup('ig9'); put(y.wt, 'experiments/r.md', 'too long for the cap');
  const L = lander({ ignoredMaxBytes: 4 }).L; const job = { root: y.main, worktree: y.wt, branch: y.branch, force: true };
  assert.equal((await L.clean(job)).why, 'ignored_failed'); assert.ok(fs.existsSync(y.wt));
  assert.equal((await L.clean({ ...job, dropIgnored: true })).ok, true); assert.equal(fs.existsSync(y.wt), false);
});

test('반쯤 지운 자리: 옮긴 뒤 바뀐 무시 파일은 다시 치우기가 지우지 않는다', () => {
  const d = path.join(tmp(), 'wt'); put(d, 'experiments/r.md', 'changed after the copy'); put(d, 'old.txt', 'o');
  const store = memStore();
  markGoneWorktree(store, d, { left: true, tries: 1, files: [], inv: leftoverInventory(d, undefined, { 'experiments/r.md': [1, 1] }) });
  const [r] = retryLeftovers(store);
  assert.equal(r.kept, 'changed', JSON.stringify(r)); assert.equal(read(d, 'experiments/r.md'), 'changed after the copy');
});
