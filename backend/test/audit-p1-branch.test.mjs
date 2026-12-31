// 정적검토 2/3 P1-01~P1-04 회귀 단위 시험: 착지·워크트리 정리·슬롯 생성·워크트리 버리기 안전장치
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Lander } from '../src/land.mjs';
import { landGit } from '../src/land-git.mjs';
import { makeChildWorktree } from '../src/child-worktree.mjs';
import { WorktreeSessions } from '../src/worktree-session.mjs';

const tmp = (p = 'mtask-p1-br-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();

function makeRepo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.');
  G(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

function makeWorktree(dir, name) {
  const wt = path.join(dir, '.atrium', 'worktrees', name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  fs.writeFileSync(path.join(wt, name + '.txt'), name + '\n');
  G(wt, 'add', '.');
  G(wt, 'commit', '-q', '-m', 'work ' + name);
  return wt;
}

test('P1-01: landGit은 holder가 null이어도 update-ref 직전 worktree list를 확인해 체크아웃된 대상 브랜치를 보호한다', () => {
  const dir = makeRepo();
  const wt = makeWorktree(dir, 'w1');
  try {
    // 주 체크아웃이 dev를 체크아웃 중인 상태에서 holder: null로 호출 → holder_moved로 거절
    const r = landGit({ cwd: wt, branch: 'worktree-w1', target: 'dev', holder: null });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'holder_moved');

    // worktree list 자체가 실패하면 holder_unknown으로 거절
    const tip = G(wt, 'rev-parse', 'refs/heads/worktree-w1');
    const from = G(dir, 'rev-parse', 'refs/heads/dev');
    const fakeGit = (_cwd, args) => {
      if (args.includes('status')) return { ok: true, out: '', err: '' };
      if (args[0] === 'rev-parse' && args.includes('refs/heads/worktree-w1^{commit}')) return { ok: true, out: tip, err: '' };
      if (args[0] === 'rev-parse' && args.includes('refs/heads/dev^{commit}')) return { ok: true, out: from, err: '' };
      if (args[0] === 'merge-base') return { ok: true, out: '', err: '' };
      if (args[0] === 'worktree' && args[1] === 'list') return { ok: false, out: '', err: 'timeout' };
      throw new Error('unexpected git call: ' + args.join(' '));
    };
    const r2 = landGit({ cwd: wt, branch: 'worktree-w1', target: 'dev', holder: null, git: fakeGit });
    assert.equal(r2.ok, false);
    assert.equal(r2.code, 'holder_unknown');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-01: Lander.planFor와 plan은 worktreeList 실패 시 holder: null로 폴백하지 않고 git_failed를 던진다', async () => {
  const dir = makeRepo();
  const wt = makeWorktree(dir, 'w1');
  try {
    const fakeStore = {
      getWorkspace: () => ({ key: 'ws1', root: dir }),
      openTryOf: () => null,
      unitsTo: () => [{ id: 'u1', from: 'p1', to: 'c1', status: 'done', meta: { landWait: { ws: 'ws1', root: dir, worktree: wt, branch: 'worktree-w1', tip: G(wt, 'rev-parse', 'HEAD'), target: 'dev' } } }],
      addEvent: () => {},
    };
    const child = { sessionId: 'c1', name: 'w1', cwd: wt, workspaceKey: 'ws1', rt: {}, git: { isWorktree: true, cwd: wt, root: wt } };
    const parent = { sessionId: 'p1', name: 'lead', cwd: dir, workspaceKey: 'ws1', rt: {}, git: { branch: 'dev' } };
    const b = { sessions: new Map([['c1', child], ['p1', parent]]), store: fakeStore, log: () => {} };
    const units = { nameOf: () => 'lead', branch: null };
    const lander = new Lander(b, units, { worktreeList: async () => { throw new Error('git timeout'); } });

    await assert.rejects(
      () => lander.planFor(child, { id: 'u1', from: 'p1', to: 'c1' }),
      (e) => e.code === 'git_failed',
    );
    await assert.rejects(
      () => lander.plan(parent, { name: 'w1' }),
      (e) => e.code === 'git_failed',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-02: Lander.clean은 worktreeList 실패 시 제거 완료로 오인하지 않고 git_failed를 돌려준다', async () => {
  const dir = makeRepo();
  const wt = makeWorktree(dir, 'w1');
  try {
    const b = { sessions: new Map(), store: { addEvent: () => {} }, log: () => {} };
    const lander = new Lander(b, { nameOf: () => 'w1' }, { worktreeList: async () => null });
    const res = await lander.clean({ root: dir, worktree: wt, branch: 'worktree-w1', target: 'dev', keepBranch: true });
    assert.deepEqual(res, { ok: false, why: 'git_failed', worktree: false, branch: false });
    assert.ok(fs.existsSync(wt), '워크트리는 그대로 남아 있어야 한다');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-03: makeChildWorktree는 worktree list 또는 rev-parse HEAD 실패 시 폴백하지 않고 git_failed를 던진다', async () => {
  const dir = makeRepo();
  try {
    const probe = { mainRoot: dir, root: dir, branch: 'dev' };
    // worktree list 실패
    await assert.rejects(
      () => makeChildWorktree({
        cwd: dir, name: 'w1', probe,
        _git: async (args) => args.includes('worktree') ? { ok: false, out: '', err: 'timed out' } : { ok: true, out: 'abc123\n', err: '' },
      }),
      (e) => e.code === 'git_failed',
    );
    // rev-parse HEAD 실패 (from 미지정)
    await assert.rejects(
      () => makeChildWorktree({
        cwd: dir, name: 'w2', probe,
        _git: async (args) => {
          if (args.includes('worktree')) return { ok: true, out: `worktree ${dir}\nHEAD abc123\nbranch refs/heads/dev\n`, err: '' };
          if (args.includes('HEAD')) return { ok: false, out: '', err: 'timeout' };
          return { ok: false, out: '', err: '' };
        },
      }),
      (e) => e.code === 'git_failed',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-04: WorktreeSessions.discard는 b.kill이 closed: false를 반환하면 워크트리를 제거하지 않고 not_closed를 던진다', async () => {
  const dir = makeRepo();
  const wt = makeWorktree(dir, 'w1');
  try {
    const s = { sessionId: 's1', name: 'w1', cwd: wt, kind: 'claude', workspaceKey: 'ws1', rt: {} };
    const byParentKill = new Set();
    let removeCalled = false;
    const b = {
      cfg: {},
      sessions: new Map([['s1', s]]),
      store: { getWorkspace: () => ({ key: 'ws1', root: dir }), addEvent: () => {}, openTryOf: () => null, unitsTo: () => [] },
      branch: { byParentKill },
      lander: null,
      features: { settings: { get: () => ({ language: 'ko' }) } },
      resolve: () => s,
      log: () => {},
      kill: async () => ({ closed: false }),
      api: { broadcast: () => {} },
      bus: new EventEmitter(),
    };
    const ws = new WorktreeSessions(b);
    ws.removeDirect = async () => { removeCalled = true; return { removed: true }; };

    await assert.rejects(
      () => ws.discard({ session: 's1' }),
      (e) => e.code === 'not_closed',
    );
    assert.equal(removeCalled, false, '세션 종료 실패 시 removeDirect를 호출하면 안 된다');
    assert.equal(byParentKill.has('s1'), false, 'byParentKill에서 세션 ID가 정리되어야 한다');
    assert.ok(fs.existsSync(wt), '워크트리는 유지되어야 한다');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
