// /clear 뒤 대화 ID 따라가기 시험(lean-workers 실험, Claude Code 2.1.353): /clear는 SessionEnd(reason clear)를 내고
// 다음 UserPromptSubmit부터 hook의 session_id·transcript_path가 새 대화다. 판은 rt.claudeSessionId로 따라가 잠재우기·깨우기는 새 대화를 이었지만,
// 이어 가기 명령(resumeArgv)과 C3 복구(recoverSession → resumeLaunchOf)는 옛 대화 ID(띄울 때의 세션 ID)로 이었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Backend } from '../src/backend.mjs';
import { newRuntime, applyHook } from '../src/state.mjs';
import { convIdOf, buildResumeArgs } from '../src/launch.mjs';

const OLD = '976f42b3-37c1-41a0-8e53-92da1be392bf', NEW = '207de7e2-a46c-44b6-a73e-6efc5b02b65d';

function fakeBoard() {
  const s = { sessionId: OLD, name: 'w', kind: 'claude', cwd: 'C:/w', hookToken: 'tok', settingsPath: 'C:/d/s.json', permissionMode: 'manual', model: 'haiku', effort: null, extraArgs: [], startCommand: '', resumeArgv: ['claude', '--resume', OLD, '--plugin-dir', 'C:/p'], rt: newRuntime({ kind: 'claude', hooked: true }) };
  const ev = [], upd = [];
  const b = Object.create(Backend.prototype);
  Object.assign(b, {
    sessions: new Map([[OLD, s]]), cfg: { claudeCommand: 'claude' }, log: () => {},
    store: { addEvent: (sid, kind, data) => ev.push({ kind, data }), updateSession: (sid, f) => upd.push(f), saveRuntime: () => {} },
    api: { broadcast: () => {} }, queue: { onUserPromptSubmit: () => true }, decisions: null,
    hooked: () => true, launchOf: (x) => ({ sessionId: x.sessionId, settingsPath: x.settingsPath, permissionMode: x.permissionMode, model: x.model, effort: x.effort, extraArgs: [], startCommand: '' }),
    modelNowFor: () => null, broadcastSession: () => {}, probeGit: () => {}, noteHome: () => {}, onLinkTargetPrompt: () => {}, refreshModelNow: () => {},
  });
  return { b, s, ev, upd };
}
const hook = (b, body) => b.processHook({ 'x-mt-session': OLD, authorization: 'Bearer tok' }, JSON.stringify(body));

test('/clear: 새 대화 ID의 hook이 오면 이어 가기 명령과 C3 복구 인자가 새 대화를 가리킨다', () => {
  const { b, s, ev, upd } = fakeBoard();
  hook(b, { hook_event_name: 'UserPromptSubmit', session_id: OLD, prompt: 'one' });
  hook(b, { hook_event_name: 'Stop', session_id: OLD, last_assistant_message: 'ONE' });
  assert.equal(ev.filter((e) => e.kind === 'conv_changed').length, 0, '같은 대화면 바뀜이 아니다');
  hook(b, { hook_event_name: 'SessionEnd', session_id: OLD, reason: 'clear' });
  assert.equal(s.rt.sessionEnd.reason, 'clear');
  hook(b, { hook_event_name: 'UserPromptSubmit', session_id: NEW, prompt: 'three', transcript_path: 'C:/p/' + NEW + '.jsonl' });
  assert.equal(s.rt.claudeSessionId, NEW);
  assert.equal(s.rt.sessionEnd, null, '/clear 표시는 새 대화의 첫 지시에서 지운다');
  assert.deepEqual(ev.filter((e) => e.kind === 'conv_changed').map((e) => e.data), [{ from: OLD, to: NEW }]);
  assert.equal(s.resumeArgv[s.resumeArgv.indexOf('--resume') + 1], NEW, 'resumeArgv는 새 대화');
  assert.ok(upd.some((f) => f.resumeArgv && f.resumeArgv.includes(NEW)), 'DB에도 남긴다');
  const args = buildResumeArgs(b.resumeLaunchOf(s));
  assert.equal(args[args.indexOf('--resume') + 1], NEW, 'C3 복구(recoverSession)는 새 대화를 잇는다');
});

test('불변식: /clear 전(또는 hook 없는 세션)은 띄울 때의 세션 ID로 잇는다', () => {
  const { b, s } = fakeBoard();
  assert.equal(convIdOf(s), OLD);
  const args = buildResumeArgs(b.resumeLaunchOf(s));
  assert.equal(args[args.indexOf('--resume') + 1], OLD);
  assert.equal(convIdOf({ sessionId: 'x', rt: {} }), 'x');
});

test('불변식: SessionEnd(clear)는 끝남이 아니고, 다른 까닭의 SessionEnd 표시는 다음 지시가 지우지 않는다', () => {
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyHook(rt, { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' });
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: 'x' });
  assert.equal(rt.sessionEnd.reason, 'prompt_input_exit');
});
