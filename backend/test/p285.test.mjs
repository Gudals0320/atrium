// P285: hc가 하네스 목록을 읽지 못한 것(모름)과 읽었는데 없는 것을 나눈다.
// 2026-12-10: 병합 봇(merger)을 걷어 merger 종류 고르기·남은 합치기 일 다시 맡기기 시험은 걷었다. hc 쪽 불변식만 남는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HcAdapter } from '../src/hc/adapter.mjs';

test('P285 hc where.exe가 답하지 못한 종류는 모름(null)이고 담아 두지 않는다', async () => {
  const a = Object.create(HcAdapter.prototype);
  let fail = true;
  a._where = async (k) => (k === 'claude' && fail ? undefined : k === 'claude' ? 'C:/bin/claude.exe' : null);
  const first = await a.agentKinds();
  const c = first.find((k) => k.kind === 'claude');
  assert.equal(c.installed, null); assert.equal(c.error, 'where_failed');
  assert.equal(first.find((k) => k.kind === 'codex').installed, false);
  fail = false;
  assert.equal((await a.agentKinds()).find((k) => k.kind === 'claude').installed, true, '다음 물음에 다시 찾는다');
});
