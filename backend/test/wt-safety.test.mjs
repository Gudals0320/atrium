// 감사 묶음 A(워크트리 치우기·착지 안전, gpt-6.3-astra 백엔드 정적 감사 B01·B02·B03·B04·B07·B08·B15) 불변식.
// 기준(K6): 사람이 고른 것 말고는 일한 결과(추적 안 한 파일, 안 합친 커밋, 새 메모)를 지우지 않는다. 확인이 실패하거나 모르면 지우지 않는다.
//   B01 사용자 git 설정(status.showUntrackedFiles=no)이 추적 안 한 파일을 숨겨도 착지·치우기가 깨끗하다고 보지 않는다(-uall로 본다).
//   B02 판 런타임 예외는 판이 쓴 .atrium/.gitignore와 진행 메모뿐이다. 새 정본(.atrium/topics/*.md 등)은 막는다.
//   B03 다 못 지운 자리의 다시 치우기는 처음 남은 파일만 지운다. 새 파일·바뀐 파일이 있으면 자리째 남긴다.
//   B04 치우기는 워크트리가 지금 가리키는 브랜치·HEAD가 계획과 같고 대상에 들었을 때만 한다.
//   B07 대상과 비교하지 못한 브랜치(ahead 모름)는 커밋 없음이 아니다: done ok를 받지 않는다.
//   B08 착지 직전 대상을 쥔 체크아웃이 그 대상·그 커밋에 있지 않으면 아무것도 옮기지 않는다.
//   B15 진행 메모는 주 체크아웃의 같은 이름 사본과 내용이 다르면 따로 남기고, 옮기지 못하면 지우지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { landGit } from '../src/land-git.mjs';
import { Lander } from '../src/land.mjs';
import { landVerdict } from '../src/land-plan.mjs';
import { branchProbe } from '../src/git.mjs';
import { markGoneWorktree, retryLeftovers, leftoverInventory } from '../src/wt-leftovers.mjs';

const tmp = (p = 'mtask-wts-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const commit = (dir, file, text, msg = file) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', msg); return G(dir, 'rev-parse', 'HEAD'); };
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };
const IGNORE = '# Atrium: runtime folders the board writes (kept out of git). Docs and settings in .atrium/ are tracked.\n/records/\n/briefs/\n/progress/\n/merge/\n/private/\n';

function repo({ trackIgnore = false } = {}) {
  const main = tmp();
  G(main, 'init', '-q', '-b', 'dev');
  commit(main, 'a.txt', 'a\n', 'init');
  if (trackIgnore) commit(main, '.atrium/.gitignore', IGNORE, 'atrium ignore');
  return main;
}
function worker(main, name) {
  const wt = path.join(tmp('mtask-wts-wt-'), name);
  G(main, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  return { wt, branch: 'worktree-' + name };
}
const lander = (store = null) => new Lander({ store: store || memStore(), sessions: new Map(), log: () => {} }, { nameOf: () => null }, { cleanDelayMs: 10, leftoverDelaysMs: [] });
function memStore() {
  const meta = new Map(); const events = [];
  return { events, getMeta: (k) => (meta.has(k) ? JSON.parse(meta.get(k)) : null), setMeta: (k, v) => meta.set(k, JSON.stringify(v)), addEvent: (sid, type, data) => events.push({ sid, type, data }) };
}
// 착지까지 마친 워커
function landed(name, opts) {
  const main = repo(opts); const w = worker(main, name);
  commit(w.wt, name + '.txt', name + '\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, true, JSON.stringify(r));
  return { main, ...w, job: { root: main, worktree: w.wt, branch: w.branch, target: 'dev', holder: main } };
}

// ---------- B01 ----------
test('B01: status.showUntrackedFiles=no가 추적 안 한 파일을 숨겨도 착지는 dirty로 막는다', () => {
  const main = repo(); const w = worker(main, 'b01a');
  commit(w.wt, 'w.txt', 'w\n');
  G(main, 'config', 'status.showUntrackedFiles', 'no');
  fs.writeFileSync(path.join(w.wt, 'notes.txt'), 'draft\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.code, 'dirty'); assert.deepEqual(r.files, ['notes.txt']);
});
test('B01: 같은 설정에서 치우기(주인 없는 워크트리 keepBranch 포함)는 초안을 지우지 않는다', async () => {
  const x = landed('b01b');
  G(x.main, 'config', 'status.showUntrackedFiles', 'no');
  fs.writeFileSync(path.join(x.wt, 'notes.txt'), 'draft\n');
  const L = lander();
  for (const job of [x.job, { ...x.job, keepBranch: true }]) {
    const r = await L.clean(job);
    assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.why, 'dirty');
  }
  assert.equal(fs.readFileSync(path.join(x.wt, 'notes.txt'), 'utf8'), 'draft\n');
});

// ---------- B02 ----------
test('B02: .atrium/ 아래 새 정본(추적 안 한 topics/*.md)은 런타임이 아니다: 착지·치우기 모두 막는다', async () => {
  const main = repo({ trackIgnore: true }); const w = worker(main, 'b02');
  commit(w.wt, 'w.txt', 'w\n');
  fs.mkdirSync(path.join(w.wt, '.atrium', 'topics'), { recursive: true });
  fs.writeFileSync(path.join(w.wt, '.atrium', 'topics', 'new.md'), '# new\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false); assert.equal(r.code, 'dirty'); assert.deepEqual(r.files, ['.atrium/topics/new.md']);
  // 착지는 따로(파일을 옮겨 두고) 하고, 되돌린 뒤 치우기
  fs.renameSync(path.join(w.wt, '.atrium', 'topics', 'new.md'), path.join(main, 'parked.md'));
  assert.equal(landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main }).ok, true);
  fs.renameSync(path.join(main, 'parked.md'), path.join(w.wt, '.atrium', 'topics', 'new.md'));
  const c = await lander().clean({ root: main, worktree: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(c.ok, false, JSON.stringify(c)); assert.equal(c.why, 'dirty');
  assert.ok(fs.existsSync(path.join(w.wt, '.atrium', 'topics', 'new.md')));
});
test('B02: 판이 쓴 꼴의 추적 안 한 .atrium/.gitignore와 진행 메모는 런타임이다. 사람이 줄을 더한 .gitignore는 막는다', () => {
  const main = repo(); const w = worker(main, 'b02b');
  const tip = commit(w.wt, 'w.txt', 'w\n');
  fs.mkdirSync(path.join(w.wt, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(w.wt, '.atrium', '.gitignore'), IGNORE + '/mystuff/\n');
  fs.writeFileSync(path.join(w.wt, '.atrium', 'progress', 'b02b-u1.md'), 'memo\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.code, 'dirty', JSON.stringify(r)); assert.deepEqual(r.files, ['.atrium/.gitignore']);
  fs.writeFileSync(path.join(w.wt, '.atrium', '.gitignore'), IGNORE);
  const r2 = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(G(main, 'rev-parse', 'dev'), tip);
});

// ---------- B15 ----------
test('B15: 주 체크아웃에 내용이 다른 같은 이름 메모가 있으면 워커의 최신 메모를 따로 남긴다', async () => {
  const x = landed('b15', { trackIgnore: true });
  fs.mkdirSync(path.join(x.main, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(x.main, '.atrium', 'progress', 'work-u1.md'), 'earlier\n');
  fs.mkdirSync(path.join(x.wt, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(x.wt, '.atrium', 'progress', 'work-u1.md'), 'earlier\nnewer\n');
  fs.writeFileSync(path.join(x.wt, '.atrium', 'progress', 'same-u2.md'), 'same\n');
  fs.writeFileSync(path.join(x.main, '.atrium', 'progress', 'same-u2.md'), 'same\n');
  const r = await lander().clean(x.job);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.ok(!fs.existsSync(x.wt));
  const dir = path.join(x.main, '.atrium', 'progress');
  assert.equal(fs.readFileSync(path.join(dir, 'work-u1.md'), 'utf8'), 'earlier\n', '주 체크아웃의 옛 메모는 덮지 않는다');
  const all = fs.readdirSync(dir);
  const kept = all.filter((f) => f !== 'work-u1.md' && f.startsWith('work-u1')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  assert.deepEqual(kept, ['earlier\nnewer\n'], JSON.stringify(all));
  assert.equal(all.filter((f) => f.startsWith('same-u2')).length, 1, '내용이 같으면 하나만');
});
test('B15: 메모를 옮기지 못하면 워크트리를 지우지 않는다', async () => {
  const x = landed('b15b', { trackIgnore: true });
  fs.mkdirSync(path.join(x.main, '.atrium'), { recursive: true });
  fs.writeFileSync(path.join(x.main, '.atrium', 'progress'), 'not a folder'); // 받을 폴더를 만들 수 없다
  fs.mkdirSync(path.join(x.wt, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(x.wt, '.atrium', 'progress', 'b15b-u1.md'), 'memo\n');
  const r = await lander().clean(x.job);
  assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.why, 'memo_failed');
  assert.equal(fs.readFileSync(path.join(x.wt, '.atrium', 'progress', 'b15b-u1.md'), 'utf8'), 'memo\n');
  assert.ok(hasRef(x.main, 'refs/heads/' + x.branch));
});

// ---------- B04 ----------
test('B04: 착지 뒤 같은 워크트리가 떼어 둔 HEAD로 커밋을 더 했으면 치우지 않는다', async () => {
  const x = landed('b04');
  G(x.wt, 'checkout', '-q', '--detach');
  const extra = commit(x.wt, 'extra.txt', 'more\n');
  for (const job of [x.job, { ...x.job, keepBranch: true }]) {
    const r = await lander().clean(job);
    assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.why, 'head_moved');
  }
  assert.ok(fs.existsSync(path.join(x.wt, 'extra.txt')));
  assert.equal(G(x.wt, 'rev-parse', 'HEAD'), extra);
  assert.ok(hasRef(x.main, 'refs/heads/' + x.branch));
});
test('B04: 같은 워크트리가 다른 브랜치로 옮겨 커밋했으면 치우지 않는다', async () => {
  const x = landed('b04b');
  G(x.wt, 'checkout', '-q', '-b', 'side');
  commit(x.wt, 'side.txt', 'side\n');
  const r = await lander().clean(x.job);
  assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.why, 'head_moved');
  assert.ok(fs.existsSync(path.join(x.wt, 'side.txt')));
});

// ---------- B03 ----------
test('B03: 다시 치우기는 처음 남은 파일 목록이 없으면(확인 못 함) 자리를 지우지 않고 다시 치우기에서 뺀다', () => {
  const dir = path.join(tmp('mtask-wts-left-'), 'wt'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'old.txt'), 'old');
  const store = memStore();
  markGoneWorktree(store, dir, { left: true, tries: 1, files: [{ path: dir.split(path.sep).join('/') + '/old.txt', code: 'EBUSY' }] });
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'new work');
  const out = retryLeftovers(store);
  assert.equal(out[0].gone, false); assert.equal(out[0].kept, 'unverified');
  assert.ok(fs.existsSync(path.join(dir, 'notes.txt'))); assert.ok(fs.existsSync(path.join(dir, 'old.txt')));
  assert.equal(store.getMeta('goneWorktrees')[0].left, undefined, '다시 치우기에서 빠진다(끊긴 폴더 카드가 묻는다)');
  assert.equal(retryLeftovers(store).length, 0);
});
test('B03: 남은 뒤 새로 쓴 파일·바뀐 파일이 있으면 자리째 남기고, 그대로면 지운다', () => {
  const base = tmp('mtask-wts-left2-');
  const mk = (n) => { const d = path.join(base, n); fs.mkdirSync(path.join(d, 'sub'), { recursive: true }); fs.writeFileSync(path.join(d, 'old.txt'), 'old'); fs.writeFileSync(path.join(d, 'sub', 'o2.txt'), 'o2'); return d; };
  const a = mk('newfile'), c = mk('changed'), s = mk('same');
  const store = memStore();
  for (const d of [a, c, s]) markGoneWorktree(store, d, { left: true, tries: 1, files: [], inv: leftoverInventory(d) });
  fs.writeFileSync(path.join(a, 'sub', 'notes.txt'), 'new work');
  fs.writeFileSync(path.join(c, 'old.txt'), 'rewritten by someone');
  const out = retryLeftovers(store);
  const by = Object.fromEntries(out.map((r) => [path.basename(r.path), r]));
  assert.equal(by.newfile.gone, false); assert.equal(by.newfile.kept, 'changed');
  assert.ok(fs.existsSync(path.join(a, 'sub', 'notes.txt'))); assert.ok(fs.existsSync(path.join(a, 'old.txt')), '바뀐 자리는 옛 파일도 남긴다');
  assert.equal(by.changed.gone, false); assert.equal(by.changed.kept, 'changed');
  assert.equal(fs.readFileSync(path.join(c, 'old.txt'), 'utf8'), 'rewritten by someone');
  assert.equal(by.same.gone, true, JSON.stringify(by.same)); assert.ok(!fs.existsSync(s));
});

// ---------- B07 ----------
test('B07: 대상과 비교하지 못한 브랜치(ahead 모름)는 커밋 없음이 아니다', async () => {
  const main = repo(); const w = worker(main, 'b07');
  commit(w.wt, 'w.txt', 'w\n');
  const p = await branchProbe(w.wt, 'retired');
  assert.equal(p.ahead, null);
  const v = landVerdict({ probe: p, target: 'retired' });
  assert.equal(v.route, false); assert.notEqual(v.why, 'no_commits'); assert.equal(v.why, 'ahead_unknown');
  assert.equal(landVerdict({ probe: { ...p, ahead: 0 }, target: 'retired' }).why, 'no_commits');
  assert.equal(landVerdict({ probe: { ...p, ahead: 1 }, target: 'retired' }).route, true);
  // done ok는 받지 않는다(일을 닫지 않는다)
  const L = lander();
  L.planFor = async () => ({ ...v, unitId: 'u1', ws: 'w', root: main, target: 'retired', probe: p, cfg: { config: {} } });
  L.langOf = () => 'ko';
  await assert.rejects(() => L.doneCheck({ sessionId: 's', name: 'b07' }, { id: 'u1', from: 'P', to: 's', meta: {} }), (e) => e.code === 'land_unknown' && /retired/.test(e.message));
});

// ---------- B08 ----------
test('B08: 대상을 쥔 체크아웃이 계획 뒤 다른 브랜치로 옮겼으면 아무 브랜치도 옮기지 않는다', () => {
  const main = repo(); const w = worker(main, 'b08');
  const devTip = G(main, 'rev-parse', 'dev');
  commit(w.wt, 'w.txt', 'w\n');
  G(main, 'checkout', '-q', '-b', 'unrelated'); // dev와 같은 끝
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(r.code, 'holder_moved');
  assert.equal(G(main, 'rev-parse', 'dev'), devTip);
  assert.equal(G(main, 'rev-parse', 'unrelated'), devTip, '다른 브랜치를 전진시키지 않는다');
  assert.ok(!fs.existsSync(path.join(main, 'w.txt')));
});
