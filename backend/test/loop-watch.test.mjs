// 주 스레드 막힘 줄: 막힌 동안 쓴 CPU 시간과 막힘 앞에 시작한 작업의 이름. 폴더 확인은 주 스레드를 막지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { watchLoop, runJob, beginJob } from '../src/loop-watch.mjs';
import { attachWorktrees } from '../src/worktrees.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // CPU를 쓰지 않고 막는다(디스크 기다림처럼)
const spin = (ms) => { const t = performance.now(); while (performance.now() - t < ms); }; // CPU를 쓰며 막는다
const nums = (l) => { const m = /^event loop blocked (\d+)ms, cpu (\d+)ms/.exec(l); return m && [Number(m[1]), Number(m[2])]; };

test('막힘 줄: 기다리다 막힌 것은 CPU가 적고 계산하다 막힌 것은 막힌 시간만큼이다, 막은 작업의 이름이 남는다', async () => {
  const lines = [];
  const stop = watchLoop({ log: (m) => lines.push(m), everyMs: 20, warnMs: 200, minGapMs: 0 });
  try {
    await sleep(60); runJob('timer slow disk', () => wait(500)); runJob('timer next', () => {}); await sleep(80);
    assert.equal(lines.length, 1, lines.join('\n'));
    const [ms, cpu] = nums(lines[0]);
    assert.ok(ms >= 400 && cpu < ms / 2, lines[0]);
    assert.match(lines[0], /, last job timer slow disk$/, '막힌 뒤에 돈 작업이 아니라 막은 작업');
    runJob('api board.get', () => spin(500)); await sleep(80);
    assert.equal(lines.length, 2, lines.join('\n'));
    const [ms2, cpu2] = nums(lines[1]);
    assert.ok(cpu2 > ms2 / 2, lines[1]); assert.match(lines[1], /last job api board\.get$/);
    // 작업의 곧바로 도는 부분이 끝난 뒤(await 뒤나 이름 없는 일)에 막히면 returned로 적는다
    runJob('timer git poll', () => {}); wait(400); await sleep(80);
    assert.match(lines[2], /last job timer git poll \(returned\)/);
  } finally { stop(); }
});

test('막힘 줄: 자주 막히면 모아서 가장 긴 것을 함께 적는다. 작업의 오류와 값은 그대로 지나간다', async () => {
  const lines = [];
  const stop = watchLoop({ log: (m) => lines.push(m), everyMs: 20, warnMs: 100, minGapMs: 900 });
  try {
    await sleep(40); runJob('a', () => wait(200)); await sleep(60);
    runJob('worst one', () => wait(400)); await sleep(60);
    await sleep(700); runJob('c', () => wait(200)); await sleep(60);
    assert.equal(lines.length, 2, lines.join('\n'));
    assert.match(lines[1], /last job c \(2 times since the last line, worst \d+ms, cpu \d+ms, last job worst one\)$/);
  } finally { stop(); }
  assert.equal(runJob('v', () => 7), 7);
  assert.throws(() => runJob('e', () => { throw new Error('x'); }), /x/);
  await assert.rejects(runJob('p', async () => { throw new Error('y'); }), /y/);
  beginJob('done');
});

function board(roots) {
  const wss = new Map(roots.map((r) => [r.toLowerCase(), { key: r.toLowerCase(), root: r, kind: 'repo', x: 0, y: 0 }]));
  const removed = [];
  const b = {
    log: () => {}, sessions: new Map(), workspacesChanged: () => {},
    store: new Proxy({ workspaces: () => [...wss.values()], getWorkspace: (k) => wss.get(k) || null, closedWorkspaceKeys: () => new Set(), worktreeAreas: () => [], nodes: () => [], addEvent: () => {} }, { get: (o, k) => (k in o ? o[k] : () => []) }),
    removeWorkspace: (k) => { removed.push(k); wss.delete(k); },
  };
  return { b, wss, removed };
}

test('없는 폴더 확인: 디스크가 느려도 기다리지 않고, 묻는 사이 생긴·닫힌 워크스페이스는 건드리지 않고, 규칙(유예)은 그대로다', async () => {
  const { b, wss, removed } = board(['C:/r/live', 'C:/r/gone', 'C:/r/shut']);
  let t = 0, during = null; const asked = [];
  const wt = attachWorktrees(b, {
    tickMs: 0, orphans: false, goneGraceMs: 60000, now: () => t, list: async () => null,
    exists: async (p) => { asked.push(p); await sleep(30); if (during) { const f = during; during = null; f(); } return p === 'C:/r/live'; },
  });
  try {
    let ticks = 0; const iv = setInterval(() => { ticks++; }, 5);
    const p = wt.pruneGone();
    assert.equal(typeof p.then, 'function');
    assert.deepEqual(await p, []); clearInterval(iv);
    assert.ok(ticks >= 3, '묻는 동안 다른 일이 돈다');
    assert.deepEqual([...asked].sort(), ['C:/r/gone', 'C:/r/live', 'C:/r/shut']);
    assert.deepEqual(removed, []);
    t = 61000;
    during = () => { wss.delete('c:/r/shut'); wss.set('c:/r/new', { key: 'c:/r/new', root: 'C:/r/new', kind: 'repo', x: 0, y: 0 }); };
    await wt.pruneGone();
    assert.deepEqual(removed, ['c:/r/gone']);
    assert.ok(wss.has('c:/r/new'));
    await wt.pruneGone(); // 새로 생긴 것은 이제부터 유예를 센다
    assert.deepEqual(removed, ['c:/r/gone']);
  } finally { wt.stop(); }
});
