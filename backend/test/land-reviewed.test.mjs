// 부모의 착지(atrium land <워커>)는 done ok로 보고한 끝 커밋까지만 올린다(land-git.mjs expect·sinceReview, land.mjs reviewPending).
// 전에는 판이 검토한 끝(landWait.tip)을 알려 줘도 CLI가 브랜치의 지금 끝을 올려, 보고 뒤에 붙은 커밋이 검토 없이 착지했다.
// 불변식: 새 일이 붙었으면 거절하고 그 커밋을 댄다. 다음 할 일(다시 보고)이 실제로 통한다. 대상을 저절로 합친 커밋뿐이면 받는다. 원격은 판이 가져온 끝과 견준다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { Lander } from '../src/land.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { landGit, sinceReview } from '../src/land-git.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = (p = 'mtask-landrev-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const put = (dir, file, text, msg) => { fs.writeFileSync(path.join(dir, file), text); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', msg); return G(dir, 'rev-parse', 'HEAD'); };
const head = (dir, ref = 'HEAD') => G(dir, 'rev-parse', ref);
// 주 체크아웃 dev, 워커 워크트리 worktree-w1(커밋 하나 = 보고한 끝)
function setup() {
  const dir = tmp(); G(dir, 'init', '-q', '-b', 'dev'); put(dir, 'a.txt', 'a\n', 'init');
  const wt = path.join(tmp(), 'w1'); G(dir, 'worktree', 'add', '-q', '-b', 'worktree-w1', wt, 'dev');
  const tip = put(wt, 'w.txt', 'w\n', 'work');
  return { dir, wt, tip, land: (o = {}) => landGit({ cwd: wt, branch: 'worktree-w1', target: 'dev', holder: dir, expect: tip, ...o }) };
}

test('보고한 끝 그대로면 착지한다. 끝을 주지 않은 스스로 착지는 견주지 않는다', () => {
  const x = setup();
  const r = x.land();
  assert.equal(r.ok, true); assert.equal(r.since, undefined); assert.equal(head(x.dir, 'dev'), x.tip);
  const y = setup(); put(y.wt, 'n.txt', 'n\n', 'more');
  assert.equal(y.land({ expect: null }).ok, true, 'atrium land(워커 스스로)');
});

test('보고 뒤에 붙은 커밋이 있으면 거절하고 수·짧은 해시·제목을 댄다. 아무것도 옮기지 않는다', () => {
  const x = setup(); const dev = head(x.dir, 'dev');
  const c1 = put(x.wt, 'b.txt', 'b\n', 'late fix one'), c2 = put(x.wt, 'c.txt', 'c\n', 'late fix two');
  fs.writeFileSync(path.join(x.wt, 'loose.txt'), 'x'); // 커밋 안 한 파일이 함께 있어도 새 커밋부터 알린다
  const r = x.land();
  assert.equal(r.code, 'tip_changed'); assert.equal(r.tip, c2); assert.equal(r.expect, x.tip); assert.equal(r.since.n, 2);
  assert.deepEqual(r.since.commits, [{ hash: G(x.wt, 'rev-parse', '--short', c2), subject: 'late fix two' }, { hash: G(x.wt, 'rev-parse', '--short', c1), subject: 'late fix one' }]);
  assert.equal(head(x.dir, 'dev'), dev);
});

test('다시 쓴 기록(amend)도 거절한다. 보고한 커밋보다 뒤로 되돌린 브랜치도 받지 않는다', () => {
  const x = setup(); G(x.wt, 'commit', '-q', '--amend', '-m', 'work, amended');
  const r = x.land(); assert.equal(r.code, 'tip_changed'); assert.equal(r.since.rewritten, true); assert.equal(r.since.n, 1);
  const y = setup(); G(y.wt, 'reset', '-q', '--hard', 'dev');
  assert.equal(y.land().code, 'tip_changed');
});

test('대상만 저절로 합친 커밋이면 받는다(새 일 없음). 그 위에 커밋이 붙거나 합침에 다른 변경을 끼우면 거절한다', () => {
  const x = setup(); put(x.dir, 'd.txt', 'd\n', 'dev moved');
  assert.equal(x.land().code, 'behind');
  G(x.wt, 'merge', '-q', '--no-edit', 'dev');
  const m = head(x.wt); const r = x.land();
  assert.equal(r.ok, true); assert.deepEqual([r.since.ok, r.since.merged], [true, 1]); assert.equal(head(x.dir, 'dev'), m);

  const y = setup(); put(y.dir, 'd.txt', 'd\n', 'dev moved'); G(y.wt, 'merge', '-q', '--no-edit', 'dev'); put(y.wt, 'e.txt', 'e\n', 'after merge');
  const ry = y.land(); assert.equal(ry.code, 'tip_changed'); assert.ok(ry.since.commits.some((c) => c.subject === 'after merge')); assert.ok(!ry.since.commits.some((c) => c.subject === 'dev moved'), '대상에 있는 커밋은 세지 않는다');

  const z = setup(); put(z.dir, 'd.txt', 'd\n', 'dev moved'); G(z.wt, 'merge', '-q', '--no-commit', '--no-ff', 'dev');
  fs.writeFileSync(path.join(z.wt, 'hidden.txt'), 'h\n'); G(z.wt, 'add', '.'); G(z.wt, 'commit', '-q', '-m', 'merge dev');
  assert.equal(z.land().code, 'tip_changed', '합침 커밋에 숨은 변경');
});

test('대상의 upstream(올려 둔 dev)을 합친 것도 새 일이 아니다', () => {
  const x = setup(); const bare = tmp('mtask-landrev-o-'); G(bare, 'init', '-q', '--bare');
  G(x.dir, 'remote', 'add', 'origin', bare); G(x.dir, 'push', '-q', '-u', 'origin', 'dev');
  const other = path.join(tmp(), 'o'); execFileSync('git', ['clone', '-q', '-b', 'dev', bare, other], { windowsHide: true }); put(other, 'o.txt', 'o\n', 'landed elsewhere'); G(other, 'push', '-q', 'origin', 'dev');
  G(x.wt, 'fetch', '-q', 'origin'); G(x.wt, 'merge', '-q', '--no-edit', 'origin/dev');
  assert.equal(x.land().ok, true);
});

test('손으로 푼 합침: 보통 워커는 거절(다시 보고), 원격은 착지하는 쪽이 이 PC에서 한 것이라 받는다. 원격도 새 커밋은 거절', () => {
  const x = setup(); put(x.wt, 'a.txt', 'worker\n', 'edit a'); const tip = head(x.wt);
  put(x.dir, 'a.txt', 'dev\n', 'dev edits a');
  assert.throws(() => G(x.wt, 'merge', '-q', '--no-edit', 'dev'));
  put(x.wt, 'a.txt', 'both\n', 'merge dev by hand');
  const a = { cwd: x.wt, expect: tip, tip: head(x.wt), target: 'dev' };
  assert.equal(sinceReview(a).ok, false); assert.equal(sinceReview({ ...a, ownMerges: true }).ok, true);
  put(x.wt, 'f.txt', 'f\n', 'local fix');
  assert.equal(x.land({ expect: tip, ownMerges: true }).code, 'tip_changed');
});

// ---------- 판: 다시 보고하는 길 ----------
function board(x) {
  const st = new Store(path.join(tmp('mtask-landrev-db-'), 'board.db'));
  const lead = { sessionId: 'L', name: 'lead', kind: 'claude', cwd: x.dir, workspaceKey: 'k', rt: {} };
  const w = { sessionId: 'W', name: 'w1', kind: 'claude', cwd: x.wt, workspaceKey: 'k', rt: {} };
  const b = { store: st, sessions: new Map([['L', lead], ['W', w]]), log: () => {}, boardLang: () => 'ko' };
  const L = new Lander(b, { nameOf: (id) => (b.sessions.get(id) || {}).name }, {});
  b.lander = L; L.wsRoot = () => x.dir;
  let n = 0;
  const unit = (meta, status = 'done', from = 'L') => { const id = 'u' + ++n; st.insertUnit({ id, from, to: 'W', origin: 'child', spec: 's', status: 'open', createdAt: n, meta }); if (status !== 'open') st.updateUnit(id, { status, closedAt: n }); return id; };
  const wait = (tip, why = 'review', extra = {}) => ({ ...(why === 'review' ? { landReview: true } : {}), landWait: { why, ws: 'k', root: x.dir, target: 'dev', worktree: x.wt, branch: 'worktree-w1', tip, ...extra } });
  return { b, st, L, lead, w, unit, wait };
}

test('다시 보고하면(새 done ok) 가장 새 보고의 끝이 검토할 끝이 되고, 그 끝으로 착지한다', async () => {
  const x = setup(); const y = board(x);
  y.unit(y.wait(x.tip));
  const t2 = put(x.wt, 'b.txt', 'b\n', 'late');
  let p = await y.L.verb(y.lead, { action: 'plan', name: 'w1' });
  assert.equal(p.tip, x.tip); assert.equal(landGit({ cwd: p.worktree, branch: p.branch, target: p.target, holder: p.holder, expect: p.tip }).code, 'tip_changed');
  y.unit(y.wait(t2));
  p = await y.L.verb(y.lead, { action: 'plan', name: 'w1' });
  assert.equal(p.tip, t2);
  assert.equal(landGit({ cwd: p.worktree, branch: p.branch, target: p.target, holder: p.holder, expect: p.tip }).ok, true);
  y.st.close();
});

test('검토를 기다리는 워커에게 이어 맡긴 일은 --review를 다시 주지 않아도 검토할 일이다(착지했거나 다른 세션의 일이면 아니다)', () => {
  const x = setup(); const y = board(x);
  assert.equal(y.L.reviewPending('L', 'W'), false);
  const id = y.unit(y.wait(x.tip));
  assert.equal(y.L.reviewPending('L', 'W'), true); assert.equal(y.L.reviewPending('other', 'W'), false);
  // 일을 만드는 자리(work-units create)에서 meta가 붙는다
  const U = Object.assign(Object.create(WorkUnits.prototype), { b: y.b, queued: new Set(), dispatch: () => ({}) });
  assert.deepEqual(U.create(y.lead, y.w, '다시 보고해 줘', 'prompt').unit.meta, { landReview: true });
  y.st.updateUnit(id, { meta: { ...y.wait(x.tip), landed: { tip: x.tip } } });
  assert.equal(y.L.reviewPending('L', 'W'), false);
  y.unit(y.wait(x.tip, 'remote')); assert.equal(y.L.reviewPending('L', 'W'), false, '원격은 늘 착지 대기라 필요 없다');
  y.st.close();
});

test('done ok로 닫은 뒤에도 검토를 기다리는 워커는 스스로 착지하지 못한다', async () => {
  const x = setup(); const y = board(x); y.unit(y.wait(x.tip));
  const e = await y.L.verb(y.w, { action: 'plan' }).catch((e) => e);
  assert.equal(e.code, 'review');
  y.st.close();
});

// ---------- CLI 글 ----------
async function cli(plan, args = ['land', 'w1'], lang = 'en') {
  const seen = [];
  const srv = http.createServer((req, res) => { let s = ''; req.setEncoding('utf8'); req.on('data', (d) => (s += d)); req.on('end', () => { const body = s ? JSON.parse(s) : {}; seen.push(body); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body.action === 'plan' ? { result: plan } : { result: { landed: true } })); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ATRIUM_'))), ATRIUM_PORT: String(srv.address().port), ATRIUM_SESSION_ID: 's1', ATRIUM_SESSION_TOKEN: 'tok', ATRIUM_LANG: lang };
    const r = await new Promise((resolve) => execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env, timeout: 60000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: stdout + stderr })));
    return { ...r, seen };
  } finally { srv.close(); srv.closeAllConnections(); }
}
const planOf = (x, o = {}) => ({ mode: 'self', name: 'w1', worktree: x.wt, branch: 'worktree-w1', tip: x.tip, target: 'dev', holder: x.dir, push: false, root: x.dir, ...o });

test('CLI: 거절 글이 새 커밋과 통하는 다음 명령을 댄다. 착지했다고 판에 알리지 않는다(종료 코드 1)', async () => {
  const x = setup(); put(x.wt, 'b.txt', 'b\n', 'late fix');
  const r = await cli(planOf(x));
  assert.equal(r.code, 1); assert.deepEqual(r.seen.map((s) => s.action), ['plan']);
  assert.match(r.out, /1 commit\(s\) you have not reviewed: [0-9a-f]+ late fix/); assert.match(r.out, /atrium prompt w1 "/); assert.match(r.out, /atrium land w1/);
  const ko = await cli(planOf(x), ['land', 'w1'], 'ko'); assert.match(ko.out, /검토하지 않은 커밋 1개: [0-9a-f]+ late fix/);
  const js = JSON.parse((await cli(planOf(x), ['land', 'w1', '--json'])).out); assert.equal(js.error.code, 'tip_changed'); assert.equal(js.since.n, 1);
  const rem = await cli(planOf(x, { remote: true })); assert.match(rem.out, /fetched from @w1/); assert.match(rem.out, /reset --hard/);
});

test('CLI: 대상이 앞서 갔을 때 부모에게는 워커에게 시키는 글(원격은 이 PC에서 합치는 글)이고, 그대로 하면 착지한다', async () => {
  const x = setup(); put(x.dir, 'd.txt', 'd\n', 'dev moved');
  const r = await cli(planOf(x)); assert.equal(r.code, 1); assert.match(r.out, /atrium prompt w1 "Merge dev/);
  const rem = await cli(planOf(x, { remote: true })); assert.match(rem.out, /git -C ".*" merge dev/);
  G(x.wt, 'merge', '-q', '--no-edit', 'dev');
  const ok = await cli(planOf(x, { remote: true })); assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /1 merge\(s\) of dev/); assert.equal(ok.seen[1].tip, head(x.wt));
});
