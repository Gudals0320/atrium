// 감사(정적 백엔드, 84d52439) B05·B09: 세션 끄기(Backend.kill)가 다른 패널을 닫지 않고, 닫지 못한 것을 닫았다고 적지 않는다.
// 불변식:
//   1. 작업 공간의 패널 목록을 읽지 못하면 이 패널만 닫는다(작업 공간째 닫으면 같은 작업 공간의 다른 터미널이 함께 끝난다). feature-recovery D2
//   2. 목록은 닫기 바로 앞에서 다시 읽는다: 확인 뒤 끝나기를 기다리는 사이 새로 열린 패널은 남는다
//   3. 패널 닫기가 실패하고 패널이 사라졌는지도 모르면 close_failed로 돌려주고 세션·패널 연결·보관함을 건드리지 않는다. 이미 없으면(pane_not_found) 닫힌 것이다
// herdr·hc·claude 없이 돈다(가짜 판·가짜 어댑터. 실제 터미널을 끄지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Backend } from '../src/backend.mjs';
import { newRuntime } from '../src/state.mjs';

const E = (code) => Object.assign(new Error(code), { code });
// panes: 터미널 서버가 아는 작업 공간 w의 패널들. lists: workspacePanes가 차례로 돌려줄 것(오류 코드 문자열이면 던진다, 다 쓰면 panes)
function fakeBoard({ panes = ['w:p1', 'w:p2'], lists = [], closeFail = null, getPane = 'alive' } = {}) {
  const live = new Set(panes);
  const closed = [], sessionsClosed = [], archived = [];
  let li = 0;
  const workspacePanes = async () => { const x = li < lists.length ? lists[li++] : null; if (typeof x === 'string') throw E(x); return (x || [...live]).map((paneId) => ({ paneId })); };
  const adapter = {
    connected: true,
    workspacePanes,
    closePane: async (id) => { if (closeFail) throw E(closeFail); live.delete(id); closed.push(id); return { closed: true }; },
    // 진짜 어댑터처럼 목록을 다시 읽어 모두 닫는다(hc/adapter.mjs closeWorkspace)
    closeWorkspace: async () => { if (closeFail) throw E(closeFail); for (const p of [...live]) { live.delete(p); closed.push(p); } return { closed: true }; },
    getPane: async (id) => { if (getPane === 'gone' || !live.has(id)) throw E('pane_not_found'); if (getPane === 'unreachable') throw E('unreachable'); return { paneId: id }; },
  };
  const rt = newRuntime({ kind: 'claude', hooked: true });
  const s = { sessionId: 's1', name: 'a1', kind: 'claude', paneId: 'w:p1', termWorkspaceId: 'w', agentName: 'a1', rt };
  const b = {
    adapter, cfg: { killWaitMs: 50 }, killing: new Set(), branch: null, sleeper: null, log: () => {},
    resolve: () => s, requireTerminal: () => {}, broadcastSession: () => {},
    closeSession: (x, why) => sessionsClosed.push([x.name, why]),
    recall: { markArchive: (p) => archived.push(p.session), forgetClosed: async () => ({ deleted: true }) },
    boardLang: () => 'ko', features: { settings: { get: () => ({ language: 'ko' }) } },
  };
  return { b, s, closed, sessionsClosed, archived, live };
}
const kill = (b, p) => Backend.prototype.kill.call(b, { session: 'a1', confirm: true, ...p });

test('B05 패널 목록을 읽지 못하면 이 패널만 닫는다(다음 조회가 되살아나도 다른 패널은 남는다)', async () => {
  const t = fakeBoard({ lists: ['unreachable', 'unreachable'] });
  const out = await kill(t.b, { after: 'archive' });
  assert.equal(out.closed, true);
  assert.deepEqual(t.closed, ['w:p1'], '같은 작업 공간의 다른 패널(w:p2)을 닫지 않는다');
  assert.ok(t.live.has('w:p2'));
  // 확인 때 조회만 실패하고 닫기 앞 조회는 되는 경우(감사 재현: [p1,p2]가 닫혔다)
  const u = fakeBoard({ lists: ['unreachable'] });
  await kill(u.b);
  assert.deepEqual(u.closed, ['w:p1']);
});

test('B05 확인 뒤 끝나기를 기다리는 사이 같은 작업 공간에 새 패널이 열리면 그 패널은 남는다', async () => {
  const t = fakeBoard({ panes: ['w:p1', 'w:p9'], lists: [['w:p1']] }); // 처음엔 혼자였다. 닫기 앞에는 w:p9가 있다
  await kill(t.b);
  assert.deepEqual(t.closed, ['w:p1']);
  assert.ok(t.live.has('w:p9'));
  // 정말 혼자면 작업 공간째 닫는다(전과 같다)
  const u = fakeBoard({ panes: ['w:p1'] });
  const out = await kill(u.b);
  assert.deepEqual(u.closed, ['w:p1']);
  assert.ok(out.steps.includes('workspace w closed'), JSON.stringify(out.steps));
});

test('B09 패널을 닫지 못하고 패널이 남았거나 알 수 없으면 close_failed, 세션·패널 연결·보관함은 그대로', async () => {
  for (const getPane of ['alive', 'unreachable']) {
    for (const panes of [['w:p1', 'w:p2'], ['w:p1']]) { // closePane 길과 closeWorkspace 길
      const t = fakeBoard({ panes, closeFail: 'timeout', getPane });
      await assert.rejects(kill(t.b, { after: 'archive' }), (e) => e.code === 'close_failed' && /a1/.test(e.message), getPane + ' ' + panes);
      assert.deepEqual(t.sessionsClosed, [], '닫았다고 적지 않는다');
      assert.deepEqual(t.archived, [], '보관하지 않는다');
      assert.equal(t.s.paneId, 'w:p1'); assert.equal(t.s.termWorkspaceId, 'w');
      assert.equal(t.b.killing.size, 0);
    }
  }
});

test('B09 닫기가 실패해도 패널이 이미 없으면(pane_not_found) 닫힌 것이다', async () => {
  const t = fakeBoard({ closeFail: 'unreachable', getPane: 'gone' });
  const out = await kill(t.b, { after: 'archive' });
  assert.equal(out.closed, true);
  assert.deepEqual(t.sessionsClosed, [['a1', 'killed']]);
  assert.deepEqual(t.archived, ['s1']);
  assert.ok(out.steps.includes('pane w:p1 already gone'), JSON.stringify(out.steps));
});
