// AGY --keep /clear 뒤 새 대화 ID(harnessPlan.harnessSessionId) 자동 갱신 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { syncAgyConvId, statuslineConvOf } from '../src/keep-worker.mjs';
import { Sleeper, harnessConvId } from '../src/sleep.mjs';
import { reportOf } from '../bin/atrium-statusline.mjs';

const tmp = (p = 'mtask-agy-keep-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const OLD_ID = '11111111-1111-4111-8111-111111111111';
const NEW_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = '33333333-3333-4333-8333-333333333333';

function writeStatusline(dataDir, sid, conv) {
  const dir = path.join(dataDir, 'tmp', 'statusline');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sid}.json`), JSON.stringify({ key: 'k', at: Date.now(), out: '', meter: { conv, used: 1200 } }));
}

function makeBoard(dataDir) {
  const store = new Store(path.join(dataDir, 'board.db'));
  const sessions = new Map();
  const b = {
    cfg: { dataDir },
    store,
    sessions,
    log: () => {},
    harnessResumable: (s) => s.kind === 'agy',
    harnessSessionIdOf: (s) => (s.harnessPlan || {}).harnessSessionId || null,
  };
  const add = (sid, { conv = OLD_ID, cwd = dataDir, machine = null } = {}) => {
    const s = {
      sessionId: sid, name: sid, kind: 'agy', origin: 'board', cwd, paneId: 'pane-' + sid,
      harnessPlan: { harness: 'agy', harnessSessionId: conv, ...(machine ? { machine } : {}) },
      rt: { sleep: null, term: { status: 'idle', present: true }, taskRest: { from: 1 } },
      _modelFind: { file: '/old.db', at: 1 }, _readPick: { f: '/old.db' }, _agyNow: { rest: true },
    };
    store.insertSession({ sessionId: sid, name: sid, kind: 'agy', origin: 'board', cwd, paneId: s.paneId, permissionMode: 'bypassPermissions', workspaceKey: 'ws1', harnessPlan: s.harnessPlan, createdAt: 1 });
    sessions.set(sid, s);
    return s;
  };
  return { b, store, sessions, add, close: () => store.close() };
}

test('syncAgyConvId: tmp/statusline/<sid>.json의 새 meter.conv로 harnessSessionId·DB·캐시 갱신 및 타 세션 충돌 방지', () => {
  const dataDir = tmp();
  const B = makeBoard(dataDir);
  try {
    const s1 = B.add('s1', { conv: OLD_ID });
    const s2 = B.add('s2', { conv: OTHER_ID });
    writeStatusline(dataDir, 's1', NEW_ID);
    assert.equal(statuslineConvOf(B.b, s1), NEW_ID);

    const updated = syncAgyConvId(B.b, s1, { by: 'sleep' });
    assert.equal(updated, NEW_ID);
    assert.equal(s1.harnessPlan.harnessSessionId, NEW_ID, '메모리 harnessSessionId 갱신');
    assert.equal(harnessConvId(s1), NEW_ID, 'sleep/wake가 새 대화 ID를 본다');
    assert.equal(B.store.getSession('s1').harnessPlan.harnessSessionId, NEW_ID, 'DB sessions.harness 영속화');
    assert.equal(s1._modelFind, null, '옛 DB 캐시 비움');
    assert.equal(s1._readPick, null);
    assert.equal(s1._agyNow, null);
    assert.equal(s1.rt.taskRest, null);
    const evs = B.store.events({ sessionId: 's1' }).filter((e) => e.kind === 'conv_changed');
    assert.equal(evs.length, 1);
    assert.equal(evs[0].data.from, OLD_ID);
    assert.equal(evs[0].data.to, NEW_ID);

    // 다른 활성 AGY 세션(s2)이 이미 가진 대화 ID는 훔치지 않는다
    writeStatusline(dataDir, 's1', OTHER_ID);
    assert.equal(syncAgyConvId(B.b, s1, { by: 'sleep' }), null, '충돌 ID 무시');
    assert.equal(s1.harnessPlan.harnessSessionId, NEW_ID);
    assert.equal(s2.harnessPlan.harnessSessionId, OTHER_ID);
  } finally { B.close(); }
});

test('syncAgyConvId: 상태 줄이 없을 때 /clear(_agyClearAt) 뒤 agySessionOf 폴백 및 같은 폴더 미확정 형제 보호', () => {
  const dataDir = tmp();
  const B = makeBoard(dataDir);
  try {
    const s1 = B.add('s1', { conv: OLD_ID });
    s1._agyClearAt = 10_000;
    let seenOpts = null;
    const fakeAgySessionOf = (opts) => { seenOpts = opts; return NEW_ID; };

    // 같은 폴더에 대화 ID를 아직 모르는 다른 AGY 세션이 있으면 폴백하지 않는다
    const sibling = B.add('s2', { conv: null });
    assert.equal(syncAgyConvId(B.b, s1, { agySessionOfFn: fakeAgySessionOf }), null, '형제 세션 미확정 시 추측 금지');
    assert.equal(seenOpts, null);

    // 형제 세션의 ID가 확정되면 폴백이 정상 동작해 옛 ID를 제외하고 새 ID로 갱신한다
    sibling.harnessPlan.harnessSessionId = OTHER_ID;
    const updated = syncAgyConvId(B.b, s1, { agySessionOfFn: fakeAgySessionOf });
    assert.equal(updated, NEW_ID);
    assert.ok(seenOpts.exclude.includes(OLD_ID), '옛 대화 ID 제외');
    assert.ok(seenOpts.exclude.includes(OTHER_ID), '다른 세션 ID 제외');
    assert.equal(seenOpts.newest, true);
    assert.equal(s1._agyClearAt, null, '갱신 뒤 대기 표식 정리');
  } finally { B.close(); }
});

test('Sleeper.learnHarnessIds & reportOf(agy): 이미 ID가 있는 AGY도 /clear 뒤 새 대화 ID로 자동 갱신된다', () => {
  const dataDir = tmp();
  const B = makeBoard(dataDir);
  try {
    const s1 = B.add('s1', { conv: OLD_ID });
    writeStatusline(dataDir, 's1', NEW_ID);
    const sleeper = new Sleeper(B.b, { timers: false });
    const n = sleeper.learnHarnessIds(Date.now() + 60_000);
    assert.equal(n, 1, '기존 ID가 있던 AGY 세션도 새 ID로 갱신');
    assert.equal(s1.harnessPlan.harnessSessionId, NEW_ID);

    // atrium-statusline reportOf가 AGY conversation_id를 포함해 원격/로컬 즉시 보고 지원
    const rep = reportOf('agy', { model: { id: 'gemini-4-neon-medium' }, conversation_id: NEW_ID.toUpperCase() });
    assert.equal(rep.conversation_id, NEW_ID);
    // 원격 AGY도 candidate(usage-report)로 갱신 가능
    const rem = B.add('s-rem', { conv: OLD_ID, machine: 'linux-box' });
    assert.equal(syncAgyConvId(B.b, rem, { by: 'statusline_report', candidate: NEW_ID }), null, '로컬 s1이 이미 가진 ID라 충돌 방지');
    const remNew = '44444444-4444-4444-8444-444444444444';
    assert.equal(syncAgyConvId(B.b, rem, { by: 'statusline_report', candidate: remNew }), remNew, '원격 AGY도 usage-report로 갱신');
    assert.equal(rem.harnessPlan.harnessSessionId, remNew);
  } finally { B.close(); }
});
