// AGY 하위 세션 물려받기(branch.mjs): 권한 생략 보강, 지금 모델·노력 수준 물려받기, routeOf의 인자·effort 정리
import test from 'node:test';
import assert from 'node:assert/strict';
import { Branch, otherKindPlan, inheritedModel } from '../src/branch.mjs';
import { resolveLauncher, splitArgs } from '../src/launchers.mjs';

function makeBranch(launchers = []) {
  const br = Object.create(Branch.prototype);
  br.b = {
    features: {
      launchers: {
        find: (ref) => launchers.find((l) => l.id === ref || l.name === ref) || null,
      },
    },
  };
  return br;
}

test('otherKindPlan: AGY inherit-harness는 승인 인자가 없으면 --dangerously-skip-permissions를 붙이고, 있으면 그대로 따른다', () => {
  const baseDef = { id: 'a1', name: 'AGY', harness: 'agy', model: 'gemini-4-neon-medium', effort: '', permissionMode: 'manual', args: '' };

  // 부모 인자가 비어 있으면 기본 --dangerously-skip-permissions를 붙인다
  const empty = otherKindPlan({
    route: { type: 'inherit-harness', kind: 'agy', launcherDef: { ...baseDef, args: '' } },
    permissionMode: 'manual',
    lists: { items: [baseDef], favorites: ['a1'] },
  });
  assert.deepEqual(empty.args, ['--dangerously-skip-permissions']);
  assert.equal(empty.record.approvalFrom, 'agy-bypass');

  // 부모 인자에 --mode plan이 이미 있으면 보존하고 권한 생략을 덧붙이지 않는다
  const withMode = otherKindPlan({
    route: { type: 'inherit-harness', kind: 'agy', launcherDef: { ...baseDef, args: '--mode plan' } },
    permissionMode: 'manual',
    lists: { items: [baseDef], favorites: ['a1'] },
  });
  assert.deepEqual(withMode.args, ['--mode', 'plan']);
  assert.equal(withMode.record.approvalFrom, 'parent-harness');

  // 부모 인자에 --dangerously-skip-permissions가 이미 있으면 중복하지 않는다
  const withBypass = otherKindPlan({
    route: { type: 'inherit-harness', kind: 'agy', launcherDef: { ...baseDef, args: '--dangerously-skip-permissions' } },
    permissionMode: 'manual',
    lists: { items: [baseDef], favorites: ['a1'] },
  });
  assert.deepEqual(withBypass.args, ['--dangerously-skip-permissions']);
  assert.equal(withBypass.record.approvalFrom, 'parent-harness');

  // 다른 하네스(codex)의 inherit-harness는 여전히 승인 인자를 덧붙이지 않는다
  const codexDef = { id: 'x1', name: 'Codex', harness: 'codex', model: '', effort: '', permissionMode: 'manual', args: '' };
  const codex = otherKindPlan({
    route: { type: 'inherit-harness', kind: 'codex', launcherDef: codexDef },
    permissionMode: 'bypassPermissions',
    lists: { items: [codexDef], favorites: ['x1'] },
  });
  assert.deepEqual(codex.args, []);
  assert.equal(codex.record.approvalFrom, 'parent-harness');
});

test('inheritedModel: AGY 부모는 rt.modelNow를 우선 쓰고, 없으면 harnessPlan·model과 --effort를 따른다', () => {
  // /model로 바꾼 현재 모델과 단계가 있으면 그것을 물려준다
  const switched = inheritedModel({
    kind: 'agy',
    model: 'gemini-4-neon-medium',
    effort: 'medium',
    harnessPlan: { model: 'gemini-4-neon-medium', args: [] },
    rt: { modelNow: { model: 'gemini-4-neon-high', effort: 'high' } },
  });
  assert.deepEqual(switched, { model: 'gemini-4-neon-high', effort: 'high' });

  // rt.modelNow가 없으면 harnessPlan.model → p.model로 돌아간다
  const fromPlan = inheritedModel({
    kind: 'agy',
    model: 'gemini-3.8-flash-low',
    harnessPlan: { model: 'gemini-4-neon-medium', args: [] },
    rt: {},
  });
  assert.deepEqual(fromPlan, { model: 'gemini-4-neon-medium', effort: 'medium' });

  const fromParentModel = inheritedModel({
    kind: 'agy',
    model: 'gemini-3.8-flash-low',
    rt: {},
  });
  assert.deepEqual(fromParentModel, { model: 'gemini-3.8-flash-low', effort: 'low' });

  // 단계 접미사가 없는 모델이면 harnessPlan.args의 --effort에서 노력 수준을 읽는다
  const fromArgEffort = inheritedModel({
    kind: 'agy',
    model: 'gemini-4-neon',
    harnessPlan: { model: 'gemini-4-neon', args: ['--effort', 'high'] },
    rt: {},
  });
  assert.deepEqual(fromArgEffort, { model: 'gemini-4-neon', effort: 'high' });

  // modelNow에 단계 접미사가 있으면 args의 옛 --effort도 새 단계로 맞춘다
  const tierSynced = inheritedModel({
    kind: 'agy',
    model: 'gemini-4-neon-low',
    harnessPlan: { model: 'gemini-4-neon-low', args: ['--effort', 'low'] },
    rt: { modelNow: { model: 'gemini-4-neon-xhigh' } },
  });
  assert.deepEqual(tierSynced, { model: 'gemini-4-neon-xhigh', effort: 'xhigh' });
});

test('Branch.routeOf: AGY inherit-harness는 공백·따옴표 인자를 보존하고, 지금 모델과 단계를 반영하며 옛 def.effort를 비운다', async () => {
  const savedLauncher = {
    id: 'agy-1',
    name: 'AGY Neon',
    harness: 'agy',
    icon: '',
    model: 'gemini-4-neon-low',
    effort: 'low',
    permissionMode: 'bypassPermissions',
    args: '',
    env: {},
    command: '',
  };
  const br = makeBranch([savedLauncher]);

  // 공백·따옴표가 든 --settings JSON과 --add-dir 경로가 joinArgs → splitArgs 왕복에서 깨지지 않는다
  const spacedParent = {
    kind: 'agy',
    model: 'gemini-4-neon-medium',
    harnessPlan: {
      launcherId: 'agy-1',
      model: 'gemini-4-neon-medium',
      args: ['--settings', '{"theme": "dark"}', '--add-dir', 'C:\\My Projects\\demo space'],
    },
    rt: { modelNow: { model: 'gemini-4-neon-high', effort: 'high' } },
  };
  const r1 = await br.routeOf(spacedParent, {});
  assert.equal(r1.type, 'inherit-harness');
  assert.equal(r1.kind, 'agy');
  assert.equal(r1.launcherDef.model, 'gemini-4-neon-high');
  assert.equal(r1.launcherDef.effort, '');
  assert.deepEqual(splitArgs(r1.launcherDef.args), [
    '--settings',
    '{"theme": "dark"}',
    '--add-dir',
    'C:\\My Projects\\demo space',
  ]);

  // resolveLauncher를 거쳐도 저장된 런처의 옛 effort('low')가 --effort로 다시 붙지 않는다
  const resolved = resolveLauncher(r1.launcherDef);
  assert.equal(resolved.model, 'gemini-4-neon-high');
  assert.equal(resolved.args.includes('--effort'), false);

  // plan.args에 옛 --effort가 있으면 modelNow의 새 단계로 바꾼다
  const effortParent = {
    kind: 'agy',
    model: 'gemini-4-neon-low',
    harnessPlan: {
      launcherId: 'agy-1',
      model: 'gemini-4-neon-low',
      args: ['--effort', 'low', '--settings', '{"theme": "dark"}'],
    },
    rt: { modelNow: { model: 'gemini-4-neon-high', effort: 'high' } },
  };
  const r2 = await br.routeOf(effortParent, {});
  assert.equal(r2.launcherDef.model, 'gemini-4-neon-high');
  assert.equal(r2.launcherDef.effort, '');
  assert.deepEqual(splitArgs(r2.launcherDef.args), ['--effort', 'high', '--settings', '{"theme": "dark"}']);
});
