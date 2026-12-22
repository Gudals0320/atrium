// K10: Claude Code 모델 claude-fable-5-2를 못 띄우던 문제.
// 고정 목록에 5-2가 없어 --model claude-fable-5-2가 느슨한 맞춤(이제 없다)으로 pi의 anthropic/claude-fable-5-2로 풀렸다(사람이 원한 것은 Claude Code).
// 불변식: Claude Code 온전한 ID는 다른 종류로 풀지 않는다, 목록 밖 온전한 ID는 그대로 Claude Code로 넘긴다, 모르는 모델 글은 종류를 바꾸라고 하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalog, resolveModel, CLAUDE_ALIASES, CLAUDE_ID_RE } from '../src/models.mjs';
import { HARNESSES } from '../src/launchers.mjs';
import { TEXTS } from '../src/texts/board-cli.mjs';

const PI = ['anthropic/claude-fable-5-1', 'anthropic/claude-fable-5-2', 'anthropic/claude-opus-5-5', 'anthropic/claude-haiku-4-5-20251001'];
const OPUS = { id: 'claude', name: 'Claude Code', harness: 'claude', model: 'claude-opus-5-5' };
const cat = (launchers = [OPUS], claudeSeen = []) => buildCatalog({ launchers, harnessModels: { pi: PI }, claudeSeen });

test('K10 지금 모델: 고정 목록에 claude-fable-5-2, 별칭 fable은 5-2', () => {
  assert.ok(HARNESSES.claude.models.includes('claude-fable-5-2'));
  assert.equal(CLAUDE_ALIASES.fable, 'claude-fable-5-2');
  const r = resolveModel('claude-fable-5-2', cat());
  assert.deepEqual([r.ok, r.how, r.entry.source, r.entry.harness, r.entry.model], [true, 'exact', 'harness', 'claude', 'claude-fable-5-2']);
});

test('지금 모델: Claude Code와 SDK 목록에 claude-opus-5-6·claude-sonnet-5-6, 5.5도 남는다', () => {
  for (const h of ['claude', 'claude-sdk']) for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5']) assert.ok(HARNESSES[h].models.includes(m), `${h} ${m}`);
  for (const m of ['claude-opus-5-6', 'claude-sonnet-5-6']) assert.equal(resolveModel(m, cat()).how, 'exact');
});

test('K10 온전한 Claude ID는 pi로 풀리지 않고, 목록 밖이면 그대로 Claude Code로 넘긴다', () => {
  for (const id of ['claude-fable-5-3', 'claude-opus-6', 'claude-haiku-4-5-20251001', 'claude-fable-5-3[1m]']) {
    const r = resolveModel(id, cat());
    assert.equal(r.ok, true, id);
    assert.equal(r.entry.harness, 'claude', id);
    assert.equal(r.entry.model, id, id);
    assert.equal(r.how, 'as-is', id);
    assert.equal(r.unlisted, true, id);
    assert.equal(r.entry.command, `atrium child <이름> --model ${id.includes('[') ? `"${id}"` : id}`);
  }
  // pi로 띄우려면 --kind pi(제공자 붙은 ID)로 직접 말한다
  const p = resolveModel('anthropic/claude-fable-5-2', cat(), { kind: 'pi' });
  assert.equal(p.entry.harness, 'pi');
  // 다른 종류를 지정하면 그 종류 목록에서만 푼다. 제공자를 뗀 이름은 맞지 않고, 어느 쪽으로도 새지 않는다
  const q = resolveModel('claude-fable-5-2', cat(), { kind: 'pi' });
  assert.equal(q.ok, false);
});

test('K10 꼴이 다른 이름(게이트웨이 꼴, AGY 노력 접미, 짧은 이름)은 지금처럼 푼다', () => {
  assert.equal(CLAUDE_ID_RE.test('claude-fable-5-p08e'), false);
  assert.equal(CLAUDE_ID_RE.test('claude-opus-5-5-low'), false);
  assert.equal(CLAUDE_ID_RE.test('fable-5-2'), false);
  assert.equal(resolveModel('fable', cat()).how, 'alias');
});

test('K10 Claude Code 목록 = 고정 목록 + Claude Code 런처의 ID + 판 세션에서 본 ID', () => {
  const fable = { id: 'l1', name: 'claude fable', harness: 'claude', model: 'claude-fable-5-9' };
  const c = cat([OPUS, fable], ['claude-sonnet-6-1[1m]', 'opus', 'gpt-6-astra']);
  const ms = c.entries.filter((e) => e.source === 'harness' && e.harness === 'claude').map((e) => e.model);
  assert.ok(ms.includes('claude-fable-5-9'), '런처 모델');
  assert.ok(ms.includes('claude-sonnet-6-1'), '본 모델([1m]은 뗀다)');
  assert.ok(!ms.includes('gpt-6-astra'));
  assert.equal(ms.filter((m) => m === 'claude-opus-5-5').length, 1, '같은 이름은 한 번');
  // 런처에만 있는 모델 ID도 Claude Code로 정확히 풀린다
  assert.equal(resolveModel('claude-fable-5-9', c).entry.harness, 'claude');
});

test('K10 모르는 모델 글은 같은 종류의 온전한 ID나 atrium models를 말하고 다른 종류로 옮기지 않게 한다', () => {
  for (const lang of ['ko', 'en']) {
    const t = TEXTS[lang].modelUnknown({ query: 'x', label: 'Claude Code', lines: '' });
    assert.match(t, /atrium models/);
    assert.match(t, lang === 'ko' ? /다른 종류\(pi 등\)로 바꿔 띄우지 않는다/ : /Do not switch to another kind/);
  }
});
