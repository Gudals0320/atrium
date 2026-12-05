// P447: 원격 기계 화면 도우미와 설정 목록(개발자 스위치 remoteMachines, 기본 끔)
import test from 'node:test';
import assert from 'node:assert/strict';
import { machineNameOk, machineStateWord, sshHelpOf, machineBadge } from '../src/renderer/lib/machines.js';
import { navOf, pagesOf, searchItems } from '../src/renderer/lib/settings-nav.js';

test('P447 스위치가 꺼져 있으면(기본) 원격 기계 쪽이 보이지 않고, 켜면 연결 묶음에 생긴다', () => {
  const s = { perfTrace: false, remoteMachines: false, sleepAfterMin: 30 };
  const x = { keys: true, machines: true };
  assert.ok(!pagesOf(navOf(s, null, false, x)).includes('machines'));
  assert.ok(!pagesOf(navOf({ ...s }, null, false, { keys: true })).includes('machines'));
  const on = navOf({ ...s, remoteMachines: true }, null, false, x);
  assert.ok(pagesOf(on).includes('machines'));
  assert.deepEqual(on.find((g) => g.group === 'connect').pages.at(-1), 'machines');
  // 스위치는 개발자 쪽에 늘 있다
  const t = (k) => ({ 'p447.switchName': 'Remote machines', 'p447.switchHint': 'ssh', 'p447.page': 'Remote machines' }[k] || k);
  assert.ok(searchItems('remote machines', t, pagesOf(navOf(s, null, false, x))).some((r) => r.id === 'remoteMachines' && r.page === 'dev'));
});

test('P447 기계 이름·상태 낱말·ssh 안내·세션 칩', () => {
  assert.ok(machineNameOk('box-1'));
  for (const bad of ['Box', 'a', '-x', 'x_y', 'local', 'a'.repeat(25)]) assert.ok(!machineNameOk(bad), bad);
  assert.equal(machineStateWord({ connected: true, state: 'connected' }), 'connected');
  assert.equal(machineStateWord({ connected: false, state: 'connected' }), 'reconnecting');
  assert.equal(machineStateWord({ connected: false, state: 'error' }), 'error');
  assert.equal(machineStateWord(null), 'offline');
  assert.equal(sshHelpOf('hostKey'), 'hostKey');
  assert.equal(sshHelpOf('weird'), null);
  assert.equal(machineBadge({ machine: null }), null, '이 PC 세션은 칩 없음');
  assert.equal(machineBadge({}), null);
  assert.deepEqual(machineBadge({ machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/p' } }), { name: 'box-1', cwd: 'box-1:~/p', down: false, state: 'connected' });
  assert.equal(machineBadge({ machine: { name: 'box-1', state: 'reconnecting' } }).down, true);
  assert.equal(machineBadge({ machine: { name: 'box-1', state: 'off' } }).down, true);
});
