// P94 단위 시험: 세션 맵의 공용 역할·관계 모델(lib/mission-model.js). 역할 묶음, 나무 부모(같은 등급이면 리드 쪽), 등급(lead·sub·worker·solo),
// 팀 요약(기다림, 올라온 응답 필요), 관계 종류(spawn·role·prompt·human)
import test from 'node:test';
import assert from 'node:assert/strict';
import { roleFamily, missionTree, roleModel, relOf, roleText, mergeEdges } from '../src/renderer/lib/mission-model.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

let clock = 0;
const node = (id, ws, o = {}) => ({ id: `s:${id}`, kind: 'session', sessionId: id, name: id, agentKind: 'claude', state: 'ready', category: 'idle', workspaceKey: ws, parentId: null, role: null, order: null, createdAt: ++clock, ...o });
const kid = (id, ws, parent, o = {}) => node(id, ws, { parentId: `s:${parent}`, role: o.role || null, order: ++clock, ...o });
const T = (k, p = {}) => { const v = k.split('.').reduce((o, x) => o && o[x], en); return String(v).replace(/\{(\w+)\}/g, (_, n) => p[n]); };

// 판: 리드 A(워커 넷과 리뷰어, 리뷰어 아래 보관 워커), 리드 B(다른 워크스페이스의 워커), 역할 연결, 요청, 응답 필요, 잠듦, 연결 없음
function board() {
  clock = 0;
  const nodes = [
    { id: 'human', kind: 'human', name: 'you', column: 0 },
    node('lead', 'wa', { state: 'waiting', category: 'needs_you', ask: 'Bash: mkdir x' }),
    kid('rev', 'wa', 'lead', { role: 'reviewer', state: 'working', category: 'working' }),
    node('ui', 'wa', { agentKind: 'shell' }), node('tests', 'wa', { agentKind: 'shell', state: 'shell_running', category: 'working' }), node('build', 'wa', { agentKind: 'shell' }), node('copy', 'wa', { agentKind: 'shell' }),
    node('lead2', 'wb'), kid('port', 'wc', 'lead2', { role: 'porter', state: 'working', category: 'working' }), node('notes', 'wb', { agentKind: 'shell' }),
    node('docs', 'wc', { agentKind: 'shell' }), node('old', 'wd', { state: 'sleeping' }),
  ];
  const edges = [
    { from: 's:lead', to: 's:rev', kind: 'role', label: 'reviewer' }, { from: 's:lead', to: 's:rev', kind: 'spawn' },
    { from: 's:lead2', to: 's:port', kind: 'role', label: 'porter' }, { from: 's:lead2', to: 's:port', kind: 'spawn' },
    { from: 's:lead', to: 's:ui', kind: 'role', label: 'ui worker' }, { from: 's:lead', to: 's:tests', kind: 'role', label: 'test runner' },
    { from: 's:lead', to: 's:build', kind: 'role', label: 'build worker' }, { from: 's:lead', to: 's:copy', kind: 'role', label: 'copy writer' },
    { from: 's:lead2', to: 's:notes', kind: 'role', label: 'notes' },
    { from: 's:rev', to: 's:ui', kind: 'role', label: 'review' }, // 나무 밖(ui의 부모는 리드)
    { from: 's:rev', to: 's:old', kind: 'role', label: 'archive' }, // 다른 워크스페이스
    { from: 's:lead2', to: 's:docs', kind: 'prompt', label: 'fix the readme', count: 2, active: true },
    { from: 'human', to: 's:lead', kind: 'bar', count: 1 },
  ];
  return { nodes, edges, counts: {} };
}
const live = (g) => new Map(g.nodes.filter((n) => n.kind === 'session').map((n) => [n.sessionId, { state: n.state, kind: n.agentKind, shell: n.state === 'shell_running' ? { atPrompt: false } : n.agentKind === 'shell' ? { atPrompt: true } : null }]));

test('역할 이름 → 묶음: 리뷰·테스트·문서, 그 밖은 워커', () => {
  for (const s of ['reviewer', 'code review', 'auditor', '검토', 'Verify']) assert.equal(roleFamily(s), 'review', s);
  for (const s of ['test runner', 'qa', 'e2e', 'linter', '테스트']) assert.equal(roleFamily(s), 'test', s);
  for (const s of ['copy writer', 'notes', 'docs', 'ko-copy', '문서']) assert.equal(roleFamily(s), 'docs', s);
  for (const s of ['ui worker', 'porter', 'archive', '', null]) assert.equal(roleFamily(s), 'worker', String(s));
});

test('나무 부모: 하위 세션의 부모 > 역할, 같은 등급이면 더 얕은 쪽(리드). 고리는 만들지 않는다', () => {
  const t = missionTree(board());
  assert.equal(t.parent.get('s:rev'), 's:lead');
  assert.equal(t.parent.get('s:ui'), 's:lead', 'lead(깊이 0)와 rev(깊이 1)가 둘 다 역할 연결이면 리드');
  assert.equal(t.parent.get('s:old'), 's:rev');
  assert.equal(t.parent.get('s:docs'), 's:lead2', '요청도 나무 부모가 된다');
  assert.ok(!t.parent.has('s:lead') && !t.parent.has('s:lead2'));
  const loop = missionTree({ nodes: [node('a', 'w'), node('b', 'w')], edges: [{ from: 's:a', to: 's:b', kind: 'role', label: 'x' }, { from: 's:b', to: 's:a', kind: 'role', label: 'y' }] });
  assert.equal(loop.parent.size, 1, '고리면 하나만 부모');
});

test('나무: 하위 세션이 부모에게 보고하는 선(B → A)이 있어도 뒤집히지 않는다(부모는 parentId), 형제끼리 서로 이어도 부모는 리드(P101)', () => {
  const g = { nodes: [node('lead', 'a'), kid('rev', 'a', 'lead', { role: 'reviewer' }), node('t', 'a'), node('b', 'a')], edges: [
    { from: 's:rev', to: 's:lead', kind: 'role', label: 'report' }, { from: 's:lead', to: 's:rev', kind: 'spawn' },
    { from: 's:lead', to: 's:t', kind: 'role' }, { from: 's:lead', to: 's:b', kind: 'role' }, { from: 's:t', to: 's:b', kind: 'role', label: 'verify' }, { from: 's:b', to: 's:t', kind: 'role', label: 'rerun' }] };
  const t = missionTree(g);
  assert.equal(t.parent.get('s:rev'), 's:lead'); assert.ok(!t.parent.has('s:lead'), '리드는 뿌리');
  assert.equal(t.parent.get('s:t'), 's:lead'); assert.equal(t.parent.get('s:b'), 's:lead');
  // 형제는 띄운 순서(P75: 이름 순이 아니다), 번호가 없으면 띄운 때
  const s = missionTree({ nodes: [node('lead', 'a'), node('z', 'a', { parentId: 's:lead', order: 1 }), node('a', 'a', { parentId: 's:lead', order: 2 }), node('m', 'a', { parentId: 's:lead' })], edges: [] });
  assert.deepEqual(s.kids.get('s:lead').map((n) => n.name), ['z', 'a', 'm']);
});

test('mergeEdges: 없는 노드와 자기 자신 선은 뺀다, 횟수는 띄움을 빼고 더한다(P32)', () => {
  const ps = mergeEdges([{ from: 'a', to: 'b', kind: 'spawn', count: 9 }, { from: 'a', to: 'b', kind: 'prompt', count: 2, label: 'x', lastAt: 5 }, { from: 'a', to: 'a', kind: 'role' }, { from: 'a', to: 'z', kind: 'role' }], (id) => id !== 'z');
  assert.equal(ps.length, 1);
  assert.deepEqual(ps[0].kinds, ['prompt', 'spawn']);
  assert.equal(ps[0].count, 2);
  assert.equal(ps[0].text, 'x');
});

test('등급과 팀 요약: 리드·하위 리드·워커·연결 없음, 쉬는 리드는 워커를 기다리고 응답 필요는 리드에 올라온다', () => {
  const g = board();
  const m = roleModel(g, { live: live(g) });
  const r = (id) => m.get(`s:${id}`);
  assert.equal(r('lead').rank, 'lead'); assert.equal(r('lead').family, 'lead');
  assert.equal(r('lead2').rank, 'lead');
  assert.equal(r('rev').rank, 'sub'); assert.equal(r('rev').family, 'review'); assert.equal(r('rev').roleName, 'reviewer');
  assert.equal(r('tests').rank, 'worker'); assert.equal(r('tests').family, 'test');
  assert.equal(r('copy').family, 'docs');
  assert.equal(r('port').roleName, 'porter');
  assert.equal(r('old').rank, 'worker'); assert.equal(r('old').lead, 's:lead', '팀의 맨 위');
  assert.deepEqual(r('lead').team, { size: 6, work: 2, turn: 0, sleep: 1 });
  assert.equal(r('lead').waiting, 2, '응답 필요인 리드도 일하지 않으므로 기다림');
  assert.equal(r('lead2').waiting, 1, '쉬는 리드 B는 port를 기다린다');
  assert.equal(r('rev').waiting, 0, '일하는 rev는 기다리지 않는다');
  // 워커가 응답 필요면 리드에 올라온다
  const g2 = board(); g2.nodes.find((n) => n.id === 's:port').state = 'waiting';
  const m2 = roleModel(g2, { live: live(g2) });
  assert.equal(m2.get('s:lead2').climb, 1); assert.equal(m2.get('s:lead2').waiting, 0);
  assert.equal(m2.get('s:lead2').team.size, 3); assert.equal(m2.get('s:lead2').team.turn, 1);
  assert.equal(roleText(r('lead'), T), 'Lead');
  assert.equal(roleText(r('rev'), T), 'reviewer · leads');
  assert.equal(roleText(r('rev'), T, { short: true }), 'reviewer');
  assert.equal(roleText({ rank: 'solo' }, T), 'No links');
  // docs는 lead2의 요청을 받으므로 worker. 아무 선도 없는 세션은 solo
  const g3 = { nodes: [node('alone', 'w')], edges: [] };
  assert.equal(roleModel(g3).get('s:alone').rank, 'solo');
});

test('관계 종류: 띄운 하위 세션은 spawn(역할 이름이 있어도), 역할 연결은 role, 요청은 prompt, 사람은 human', () => {
  const g = board(), t = missionTree(g);
  const pair = (a, b) => mergeEdges(g.edges).find((p) => p.from === a && p.to === b);
  assert.equal(relOf(pair('s:lead', 's:rev'), t), 'spawn');
  assert.equal(relOf(pair('s:lead', 's:ui'), t), 'role');
  assert.equal(relOf(pair('s:lead2', 's:docs'), t), 'prompt');
  assert.equal(relOf(pair('human', 's:lead'), t), 'human');
  assert.equal(relOf({ from: 's:lead2', to: 's:port', kinds: ['role'] }, t), 'spawn', 'parentId가 같으면 띄움 선이 없어도 spawn');
});

const boxOverlap = (boxes) => { const bs = [...boxes.values()].filter((b) => !b.proxy); for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) { const a = bs[i], b = bs[j]; if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return `${a.node.id}↔${b.node.id}`; } return null; };

test('사전: mmRole 열쇠가 두 언어에 모두 있다', () => {
  assert.deepEqual(Object.keys(ko.mmRole).sort(), Object.keys(en.mmRole).sort());
  for (const k of ['lead', 'subLead', 'worker', 'solo']) assert.ok(en.mmRole[k] && ko.mmRole[k], k);
});
