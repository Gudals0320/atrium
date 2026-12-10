// P313 단위 시험: 설정 › 에이전트(봇) 탭(lib/agents.js). 보조 에이전트 표 → 칸, 옛 판(표 없음), 걷은 병합 봇은 그리지 않음, 사전에 "합치기"가 남지 않음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agentsOf, agentValueOf, optionsOf, FALLBACK_AGENTS, AGENT_FIELDS, AGENT_PERMISSIONS, RETIRED_AGENTS, settingsTabOf } from '../src/renderer/lib/agents.js';
import { HELPER_AGENTS, agentsTable, SETTINGS, DEFAULTS, AGENT_FIELDS as BACK_FIELDS } from '../../backend/src/settings.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const OLD_MERGE = { id: 'merge', dict: 'merger', ready: true, fields: [{ field: 'mode', key: 'mergerMode', default: 'ask', options: ['on', 'ask', 'off'] }, { field: 'kind', key: 'mergerKind', default: 'claude' }] };

test('P313 판 표 → 칸: 할 일 정리 하나, 병합 봇은 판 표에도 창 표에도 없다', () => {
  assert.deepEqual(agentsOf(agentsTable(), DEFAULTS).map((a) => a.id), ['todoTidy']);
  assert.ok(!HELPER_AGENTS.some((a) => a.id === 'merge'), '판 표에 병합 줄이 없다');
  assert.ok(!FALLBACK_AGENTS.some((a) => a.id === 'merge'), '창 표에 병합 줄이 없다');
  assert.deepEqual(RETIRED_AGENTS, ['merge']);
  for (const k of ['mergerMode', 'mergerKind', 'mergerModel', 'mergerEffort', 'mergerLauncher', 'mergerPermission']) assert.equal(k in DEFAULTS, false, k);
});

test('P313 옛 판이 병합 줄과 그 키를 주어도 그리지 않는다(허용 짝: 다른 줄은 그린다)', () => {
  assert.deepEqual(agentsOf([OLD_MERGE], { mergerMode: 'on', mergerKind: 'codex' }), []);
  assert.deepEqual(agentsOf([OLD_MERGE, ...agentsTable()], { ...DEFAULTS, mergerMode: 'on' }).map((a) => a.id), ['todoTidy']);
  assert.deepEqual(agentsOf(agentsTable(), {}), [], '키가 하나도 없는 옛 판이면 탭이 없다');
  assert.deepEqual(agentsOf(agentsTable(), null), []);
});

test('P313 옛 판(표 없음)은 창의 FALLBACK_AGENTS: 판 표와 같다', () => {
  assert.deepEqual(agentsOf(null, DEFAULTS), agentsOf(agentsTable(), DEFAULTS));
  assert.deepEqual(agentsOf([], DEFAULTS), agentsOf(agentsTable(), DEFAULTS));
  const back = agentsTable(), front = FALLBACK_AGENTS;
  assert.deepEqual(front.map((a) => [a.id, a.dict, a.ready]), back.map((a) => [a.id, a.dict, a.ready]));
  for (let i = 0; i < back.length; i++) assert.deepEqual(front[i].fields.map((f) => [f.field, f.key, f.default]), back[i].fields.map((f) => [f.field, f.key, f.default]));
  assert.deepEqual(AGENT_FIELDS, BACK_FIELDS);
  for (const a of HELPER_AGENTS) for (const k of Object.values(a.keys)) assert.ok(SETTINGS[k], '표의 키는 설정에 있다: ' + k);
});

test('P313 새 보조 에이전트를 표에 더하면 같은 꼴의 칸이 생긴다', () => {
  const table = [...agentsTable(), { id: 'docs', dict: 'docsTidy', ready: true, fields: [{ field: 'model', key: 'docsModel', default: 'm1' }, { field: 'mode', key: 'docsMode', default: 'off', options: ['on', 'off'] }] }];
  const list = agentsOf(table, { ...DEFAULTS, docsMode: 'on' });
  assert.deepEqual(list.map((a) => a.id), ['todoTidy', 'docs']);
  assert.deepEqual(list[1].fields.map((f) => [f.field, f.value]), [['mode', 'on']], '판에 없는 키(docsModel)는 빠지고 칸은 차례대로');
  assert.deepEqual(list[1].fields[0].options, ['on', 'off']);
});

test('P313 칸 값 검사', () => {
  const f = { mode: { field: 'mode', options: ['on', 'ask', 'off'] }, kind: { field: 'kind', default: 'claude' }, model: { field: 'model', default: 'claude-sonnet-5-5' }, effort: { field: 'effort' }, permission: { field: 'permission' } };
  assert.deepEqual(agentValueOf(f.mode, 'off'), { value: 'off' });
  assert.deepEqual(agentValueOf(f.mode, 'nope'), { error: 'mode' });
  assert.deepEqual(agentValueOf(f.kind, ' Codex '), { value: 'codex' });
  assert.deepEqual(agentValueOf(f.kind, ''), { value: 'claude' });
  assert.deepEqual(agentValueOf(f.kind, 'a b'), { error: 'kind' });
  assert.deepEqual(agentValueOf(f.model, ''), { value: 'claude-sonnet-5-5' });
  assert.deepEqual(agentValueOf(f.model, 'bad model'), { error: 'model' });
  assert.deepEqual(agentValueOf(f.effort, ''), { value: '' });
  assert.deepEqual(agentValueOf(f.permission, 'inherit'), { error: 'permission' });
  assert.deepEqual(agentValueOf(f.permission, ''), { value: '' });
  assert.deepEqual(optionsOf({ field: 'permission' }), AGENT_PERMISSIONS);
});

test('P313 옛 탭 이름 merger → agents(봇 쪽)', () => {
  assert.equal(settingsTabOf('merger'), 'agents');
  assert.equal(settingsTabOf('launchers'), 'launchers');
  assert.equal(settingsTabOf(null), null);
});

test('P313 사전: 에이전트 탭·칸 이름이 두 사전에, merger 묶음은 없고 "합치기" 글이 남지 않음', () => {
  for (const d of [ko, en]) {
    assert.ok(d.agents.tab && d.agents.note && d.agents.effortNone && d.agents.permissionInherit);
    for (const k of AGENT_FIELDS) assert.ok(d.agents.field[k], k);
    for (const a of HELPER_AGENTS) { assert.ok(d[a.dict].name, a.dict); assert.ok(d[a.dict].desc, a.dict); }
    assert.equal('merger' in d, false);
    assert.equal('mergeReview' in d, false);
  }
  assert.equal(ko.agents.tab, '에이전트'); assert.equal(en.agents.tab, 'Agents');
  const walk = (o, at, out) => { for (const [k, v] of Object.entries(o)) { if (typeof v === 'string') { if (/합치기|합치는 중|합침/.test(v)) out.push(at + k + ': ' + v); } else if (v && typeof v === 'object') walk(v, at + k + '.', out); } return out; };
  assert.deepEqual(walk(ko, '', []), []);
});

test('P313 판 설정 풀이에 "합치기"가 남지 않음', () => {
  for (const [k, v] of Object.entries(SETTINGS)) assert.ok(!/합치기/.test(v.label || ''), k);
});
