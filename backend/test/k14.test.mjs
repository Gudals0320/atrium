// k14 시험: AGY가 지금 쓰는 모델(대화 기록 SQLite gen_metadata)을 읽고, 깨우기·되살리기·다시 열기에서 그 모델·단계로 잇는다(이 PC·원격 같음).
// 불변식: P227(이어 갈 때는 그 대화의 마지막 모델 → 판 DB modelNow → 띄운 값) / P330(단계 붙은 ID와 --effort를 함께 주면 AGY가 모델을 버린다:
//   --effort가 있으면 단계 뗀 이름 + 지금 단계, 없으면 단계 붙은 ID 하나) / 처음 띄울 때는 띄운 값 / 원격 대화 기록은 원격에서 읽기만 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { agyIdFromLabel, agyTierOf, agyModelOfData, readAgyModel, refreshAgyModel, agyEffortIn, withAgyEffort, agyResumeLaunch, remoteAgyModelScript, parseRemoteAgyModel, agyStatusModelId, agyRecordNews } from '../src/agy-model.mjs';
import { reportOf } from '../bin/atrium-statusline.mjs';
import { agyModelLine } from '../src/remote/remote-agy.mjs';
import { remoteHarnessLaunch } from '../src/remote/board.mjs';
import { Backend } from '../src/backend.mjs';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Sleeper } from '../src/sleep.mjs';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/\r\n/g, '\n');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'k14-'));
const CID = '6a2c0f4e-1b7d-4c1e-9a55-0123456789ab';
const flag = (args, f) => { const i = args.indexOf(f); return i < 0 ? null : args[i + 1]; };

// 작은 protobuf 쓰개(길이 붙은 필드만)
const vint = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); };
const fld = (no, v) => { const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8'); return Buffer.concat([vint(no * 8 + 2), vint(b.length), b]); };
const reply = (inner, label) => fld(1, Buffer.concat([fld(19, inner), fld(20, Buffer.concat([fld(1, 'last_step_index'), fld(2, '3')])), fld(21, label)]));
const config = (id) => fld(3, Buffer.concat([fld(13, fld(2, '.ipynb')), fld(28, id)]));
function agyDb(dir, id, rows) {
  const file = path.join(dir, 'conversations', id + '.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
  const n = db.prepare('SELECT COUNT(*) c FROM gen_metadata').get().c;
  const ins = db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)');
  rows.forEach((r, i) => ins.run(n + i, r));
  db.close();
  return file;
}

test('k14 이름 꼴: 보이는 이름 → agy models ID, 단계', () => {
  assert.equal(agyIdFromLabel('Gemini 4 Neon (High)'), 'gemini-4-neon-high');
  assert.equal(agyIdFromLabel('Gemini 3.8 Flash (Low)'), 'gemini-3.8-flash-low');
  assert.equal(agyIdFromLabel('Gemini 4 Hydrogen (XHigh)'), 'gemini-4-hydrogen-xhigh');
  assert.equal(agyIdFromLabel(''), null);
  assert.equal(agyTierOf('gemini-4-neon-high'), 'high');
  assert.equal(agyTierOf('gemini-4-neon'), null);
});

test('k14 기록 한 행: 요청 설정(3.28)이 먼저, 응답 행은 보이는 이름(1.21)으로(안쪽 ID 1.19는 agy models ID가 아니라 쓰지 않는다)', () => {
  assert.equal(agyModelOfData(config('gemini-4-neon-high')), 'gemini-4-neon-high');
  assert.equal(agyModelOfData(reply('gemini-4-argon-trial', 'Gemini 4 Argon (High)')), 'gemini-4-argon-high');
  assert.equal(agyModelOfData(Buffer.from([0xff])), null, '깨진 행');
});

test('k14 이 PC 대화 기록: 마지막 행의 모델, /model로 바꾼 뒤 응답이 오면 그 값. 같은 파일은 다시 읽지 않는다', () => {
  const home = tmp();
  const file = agyDb(home, CID, [reply('gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)'), reply('gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)')]);
  assert.deepEqual(readAgyModel(file), { model: 'gemini-4-hydrogen-high', effort: 'high' });
  let reads = 0;
  const st = refreshAgyModel(file, null, (f) => { reads++; return readAgyModel(f); });
  assert.equal(st.model, 'gemini-4-hydrogen-high');
  assert.equal(refreshAgyModel(file, st, () => { reads++; return null; }), st, '바뀌지 않은 파일');
  assert.equal(reads, 1);
  agyDb(home, CID, [reply('gemini-4-neon', 'Gemini 4 Neon (High)'), config('gemini-4-neon-high')]);
  const st2 = refreshAgyModel(file, st);
  assert.deepEqual([st2.model, st2.effort], ['gemini-4-neon-high', 'high']);
});

test('k14 이어 갈 인자(P227·P330): --effort가 있으면 단계 뗀 이름 + 지금 단계, 없으면 단계 붙은 ID, 모르면 띄운 값', () => {
  assert.equal(agyEffortIn(['--effort', 'medium']), 'medium');
  assert.equal(agyEffortIn(['--effort=low']), 'low');
  assert.deepEqual(withAgyEffort(['--x', '--effort', 'medium'], 'high'), ['--x', '--effort', 'high']);
  assert.deepEqual(withAgyEffort(['--effort=medium'], 'high'), ['--effort=high']);
  // 사용자 보고: hydrogen(high)로 띄우고 neon(high)로 바꿨다
  let r = agyResumeLaunch({ model: 'gemini-4-hydrogen', args: ['--effort', 'high'] }, { model: 'gemini-4-neon-high', effort: 'high' });
  assert.deepEqual([r.model, r.args], ['gemini-4-neon-high', ['--effort', 'high']]);
  r = agyResumeLaunch({ model: 'gemini-4-hydrogen-high', args: [] }, { model: 'gemini-4-neon-high', effort: 'high' });
  assert.deepEqual([r.model, r.args], ['gemini-4-neon-high', []]);
  r = agyResumeLaunch({ model: 'gemini-4-hydrogen', args: ['--effort', 'high'] }, { model: 'gemini-4-hydrogen-xhigh', effort: 'xhigh' });
  assert.deepEqual([r.model, r.args], ['gemini-4-hydrogen-xhigh', ['--effort', 'xhigh']], '단계만 바뀜');
  r = agyResumeLaunch({ model: 'gemini-4-hydrogen', args: ['--effort', 'high'] }, null);
  assert.deepEqual([r.model, r.args], ['gemini-4-hydrogen', ['--effort', 'high']], '모르면 띄운 값');
});

// 진짜 판(Backend)과 판 DB, 가짜 터미널
function board() {
  const dir = tmp(), agyHome = tmp(), cwd = tmp();
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir, sessionsDir: path.join(dir, 'sessions'), claudeJson: path.join(dir, 'none.json'), claudeCommand: 'claude', hookTimeoutSec: 2 });
  b.cfg.agyHome = agyHome;
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map();
  b.broadcastSession = () => {};
  const s = { sessionId: 'A1', name: 'ag', cwd, paneId: 'w1:p1', termWorkspaceId: 'w1', agentName: 'ag', permissionMode: 'bypassPermissions', settingsPath: '', hookToken: '', resumeArgv: null, resumeVerified: false, createdAt: Date.now(), closedAt: null, seenAt: null, touchedAt: null, lastState: null, parentSessionId: null, workspaceKey: 'k', flavor: null, extraArgs: [], startCommand: '', kind: 'agy', origin: 'board', model: 'gemini-4-hydrogen', effort: null, rt: newRuntime({ kind: 'agy', hooked: false }), harnessPlan: { model: 'gemini-4-hydrogen', args: ['--effort', 'high', '--dangerously-skip-permissions'], harnessSessionId: CID } };
  b.store.insertSession({ ...s, runtime: s.rt });
  b.sessions.set('A1', s);
  return { b, s, agyHome };
}

test('k14 이 PC AGY: 지금 모델을 판이 알고(modelNow), 이어 갈 때 그 모델로, 처음 띄울 때는 띄운 값', () => {
  const { b, s, agyHome } = board();
  agyDb(agyHome, CID, [reply('gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)'), reply('gemini-4-neon', 'Gemini 4 Neon (High)'), config('gemini-4-neon-high')]);
  assert.equal(b.refreshModelNow(s), true);
  assert.deepEqual([s.rt.modelNow.model, s.rt.modelNow.effort], ['gemini-4-neon-high', 'high']);
  let hl = b.harnessLaunchOf(s, { resume: true });
  assert.deepEqual(hl.args.slice(0, 2), ['--conversation', CID]);
  assert.equal(flag(hl.args, '--model'), 'gemini-4-neon', 'P330: --effort와 함께면 단계 뗀 이름');
  assert.equal(flag(hl.args, '--effort'), 'high');
  hl = b.harnessLaunchOf(s, { resume: false });
  assert.equal(flag(hl.args, '--model'), 'gemini-4-hydrogen');
  // 잠든 뒤(패널 없음)·판이 다시 뜬 뒤(읽기 상태 없음)에도 기록을 다시 읽는다
  s.paneId = null; s._modelSt = null; s._modelFind = null; s.rt.modelNow = null;
  assert.equal(flag(b.harnessLaunchOf(s, { resume: true }).args, '--model'), 'gemini-4-neon');
  // 기록을 못 읽으면 판 DB에 남은 값
  s._modelFind = null; s._modelSt = null; s.rt.modelNow = { model: 'gemini-4-carbon-medium', effort: 'medium', at: 1 };
  fs.rmSync(path.join(agyHome, 'conversations'), { recursive: true, force: true });
  hl = b.harnessLaunchOf(s, { resume: true });
  assert.deepEqual([flag(hl.args, '--model'), flag(hl.args, '--effort')], ['gemini-4-carbon', 'medium']);
  b.store.close();
});

test('k14 원격 AGY: 이어 갈 때 원격 기록에서 읽어 둔 modelNow로, 처음 띄울 때는 띄운 값', () => {
  const s = { sessionId: 'x', kind: 'agy', paneId: 'box/t1', rt: { modelNow: { model: 'gemini-4-neon-high', effort: 'high' } }, harnessPlan: { model: 'gemini-4-hydrogen-high', args: [], harnessSessionId: CID, machine: 'box' } };
  let r = remoteHarnessLaunch(s, null, { resume: true });
  assert.deepEqual(r.args.slice(0, 2), ['--conversation', CID]);
  assert.equal(flag(r.args, '--model'), 'gemini-4-neon-high');
  r = remoteHarnessLaunch(s, null);
  assert.equal(flag(r.args, '--model'), 'gemini-4-hydrogen-high');
  r = remoteHarnessLaunch({ ...s, harnessPlan: { ...s.harnessPlan, args: ['--effort', 'medium'] } }, null, { resume: true });
  assert.deepEqual([flag(r.args, '--model'), flag(r.args, '--effort')], ['gemini-4-neon', 'high']);
});

test('k14 원격 읽기 스크립트: 원격 node가 stdin으로 돌려 JSON 한 줄(여기서는 이 PC node로 같은 스크립트를 돌린다)', () => {
  const home = tmp();
  const file = agyDb(home, CID, [reply('gemini-4-neon', 'Gemini 4 Neon (High)'), config('gemini-4-neon-high')]);
  const out = execFileSync(process.execPath, ['--no-warnings', '-', file], { input: remoteAgyModelScript() }).toString();
  const r = parseRemoteAgyModel(out);
  assert.deepEqual([r.model, r.effort], ['gemini-4-neon-high', 'high']);
  assert.ok(r.at > 0);
  assert.throws(() => parseRemoteAgyModel(execFileSync(process.execPath, ['--no-warnings', '-', path.join(home, 'none.db')], { input: remoteAgyModelScript() }).toString()));
  assert.match(agyModelLine('/h/u/.atrium-remote/s/node/bin/node', CID), /^'\/h\/u\/\.atrium-remote\/s\/node\/bin\/node' --no-warnings - "\$HOME\/\.gemini\/antigravity-cli\/conversations\/6a2c0f4e-[0-9a-f-]+\.db"$/);
  assert.throws(() => agyModelLine('/n', 'x; rm -rf ~'), /bad conversation id/, '대화 ID 아닌 글은 셸에 넣지 않는다');
});

test('k14 원격 지금 모델: refreshRemoteModel이 ssh로 읽어 modelNow·판 DB에 두고, 잠재우기 tick은 턴이 끝났을 때만 다시 읽는다', async () => {
  const { b, s } = board();
  s.paneId = 'box/t1'; s.harnessPlan = { ...s.harnessPlan, machine: 'box' };
  const reads = [];
  b.machines = { agyModel: async (m, id) => { reads.push([m, id]); return { model: 'gemini-4-neon-high', effort: 'high', at: 5 }; } };
  assert.equal(await b.refreshRemoteModel(s), true);
  assert.deepEqual(reads, [['box', CID]]);
  assert.equal(s.rt.modelNow.model, 'gemini-4-neon-high');
  assert.equal(b.store.getSession('A1').runtime.modelNow.model, 'gemini-4-neon-high', '판이 다시 떠도 이어 갈 때 쓴다');
  assert.equal(b.refreshModelNow(s, { asleep: true }), false, '원격은 이 PC 기록을 찾지 않는다');
  b.machines.agyModel = async () => { throw Object.assign(new Error('x'), { code: 'unreachable' }); };
  assert.equal(await b.refreshRemoteModel(s), false, '닿지 않으면 남은 값 그대로');
  assert.equal(s.rt.modelNow.model, 'gemini-4-neon-high');
  // tick 주기
  const sl = Object.create(Sleeper.prototype);
  sl.b = b; sl.remoteModelAt = new Map(); sl.machineOf = (x) => (x === s ? 'box' : null); sl.reachable = () => true;
  let n = 0; b.refreshRemoteModel = async () => { n++; return false; };
  s.rt.turn = { endedAt: 100 };
  assert.equal(await sl.refreshRemoteModels(1000), 1);
  assert.equal(await sl.refreshRemoteModels(1000 + 120000), 0, '턴이 끝나지 않았다');
  s.rt.turn = { endedAt: 2000 };
  assert.equal(await sl.refreshRemoteModels(1000 + 120000), 1);
  assert.equal(n, 2);
  b.store.close();
});

test('k14 상태 줄: /model로 바꾼 값은 응답 전에 상태 줄로 온다(AGY 1.5.27 입력 꼴). 옛 기록 값이 덮지 않는다', () => {
  const input = { model: { id: 'Gemini 4 Neon (High)', display_name: 'Gemini 4 Neon (High)', effort: 'high' }, quota: { 'gemini-5h': { used: 1 } }, email: 'x@y' };
  const rep = reportOf('agy', input);
  assert.deepEqual(rep.model, { id: 'Gemini 4 Neon (High)', display_name: 'Gemini 4 Neon (High)', effort: 'high' });
  assert.ok(!('email' in rep));
  assert.equal(agyStatusModelId(rep.model), 'gemini-4-neon-high');
  assert.equal(agyStatusModelId({ id: 'gemini-4-neon', effort: 'medium' }), 'gemini-4-neon-medium');
  assert.equal(agyStatusModelId(null), null);
  // 겹치기 규칙
  const now = { model: 'gemini-4-neon-high', effort: 'high', at: 2000, via: 'status' };
  assert.equal(agyRecordNews({ model: 'gemini-4-hydrogen-high', effort: 'high' }, { model: 'gemini-4-hydrogen-high', effort: 'high', at: 3000 }, now), false, '기록 값이 그대로');
  assert.equal(agyRecordNews({ model: 'gemini-4-hydrogen-high', effort: 'high' }, { model: 'gemini-4-neon-high', effort: 'high' }, now), true, '새 요청이 기록됐다');
  assert.equal(agyRecordNews(null, { model: 'gemini-4-hydrogen-high', effort: 'high', at: 1000 }, now), false, '판이 다시 떴고 기록이 더 옛것');
  assert.equal(agyRecordNews(null, { model: 'gemini-4-hydrogen-high', effort: 'high', at: 3000 }, now), true, '기록이 더 새것');
  assert.equal(agyRecordNews(null, { model: 'gemini-4-hydrogen-high', effort: 'high' }, { ...now, via: 'record' }), true);
  // 판: 기록(hydrogen) → 상태 줄(neon) → 기록 다시 읽기(그대로 hydrogen)
  const { b, s, agyHome } = board();
  const file = agyDb(agyHome, CID, [reply('gemini-4-hydrogen', 'Gemini 4 Hydrogen (High)')]);
  assert.equal(b.refreshModelNow(s), true);
  assert.equal(s.rt.modelNow.model, 'gemini-4-hydrogen-high');
  assert.equal(b.noteAgyStatusModel(s, rep.model), true);
  assert.deepEqual([s.rt.modelNow.model, s.rt.modelNow.via], ['gemini-4-neon-high', 'status']);
  const t = new Date(Date.now() + 5000); fs.utimesSync(file, t, t); // 기록 파일이 (모델 아닌 까닭으로) 바뀌었다
  assert.equal(b.refreshModelNow(s), false);
  assert.equal(s.rt.modelNow.model, 'gemini-4-neon-high', '옛 기록 값이 덮지 않는다');
  assert.equal(flag(b.harnessLaunchOf(s, { resume: true }).args, '--model'), 'gemini-4-neon', '잠들었다 깨도 neon(high)');
  assert.equal(flag(b.harnessLaunchOf(s, { resume: true }).args, '--effort'), 'high');
  b.store.close();
});

test('k14 소스 불변식: 잠재우기 직전·원격 다시 열기·되살리기·되살리기(닫힌 행)에서 원격 모델을 읽는다', () => {
  assert.match(read('sleep.mjs'), /if \(mach && typeof b\.refreshRemoteModel === 'function'\) await b\.refreshRemoteModel\(s\)/);
  assert.match(read('remote/board.mjs'), /await b\.refreshRemoteModel\(s\)/);
  assert.match(read('user-close.mjs'), /await b\.refreshRemoteModel\(s\)/);
  assert.match(read('recall.mjs'), /await b\.refreshRemoteModel\(s\)/);
  assert.match(read('backend.mjs'), /resume && s\.kind === 'agy' && hsid \? agyResumeLaunch/);
  assert.match(read('branch.mjs'), /s\.kind === 'agy' && body\.input[^\n]*noteAgyStatusModel\(s, body\.input\.model\)/, '상태 줄 알림(원격은 앞문을 거쳐 같은 길)');
});
