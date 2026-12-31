// 2026-12-31 사용자 결정:
// 1. 모든 워커 atrium done 보고 자동 기록(.atrium/records/<세션>-<일ID>/done.md, git 밖)
// 2. 지휘(헤드) 세션 대화 리포 자동 보존(.atrium/transcripts/<세션명>-<세션ID앞8자>.md, git 밖)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { formatDoneRecord, writeDoneRecord } from '../src/records.mjs';
import { RUNTIME_DIRS, ensureAtriumDir } from '../src/doc-check.mjs';
import { landGit, boardIgnoreText } from '../src/land-git.mjs';
import {
  TRANSCRIPTS_DIR,
  isHeadSession,
  transcriptFileName,
  toolSummaryLine,
  renderHeadTranscript,
  HeadTranscriptSaver,
} from '../src/head-transcript.mjs';

const tmp = (p = 'atrium-rec-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], {
  encoding: 'utf8',
  windowsHide: true,
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
}).trim();

function makeRepo() {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'README.md'), '# test\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

async function makeBoard({ worktree = false } = {}) {
  const main = makeRepo();
  let workerCwd = main;
  if (worktree) {
    workerCwd = path.join(tmp('atrium-wt-'), 'wt1');
    git(main, 'worktree', 'add', '-q', '-b', 'worktree-w1', workerCwd, 'dev');
  }
  const store = new Store(path.join(tmp(), 'board.db'));
  const ws = await workspaceOf(main);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sent = [];
  const logs = [];
  const b = {
    store,
    sessions: new Map(),
    log: (m) => logs.push(String(m)),
    linkEvent: () => {},
    tempDir: path.join(main, 'no-temp'),
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } },
    broadcastSession: () => {},
  };
  const branch = { relIndex: () => ({ workParentOf: () => null }), rowOf: () => null };
  const units = new WorkUnits(b, branch);
  const add = (name, cwd, extra = {}) => {
    const s = {
      sessionId: crypto.randomUUID(),
      name,
      cwd,
      workspaceKey: ws.key,
      kind: 'agy',
      origin: 'board',
      rt: newRuntime({ kind: 'agy', hooked: false }),
      createdAt: Date.now(),
      ...extra,
    };
    b.sessions.set(s.sessionId, s);
    return s;
  };
  const lead = add('lead', main);
  const w = add('w1', workerCwd, { parentSessionId: lead.sessionId, git: worktree ? { branch: 'worktree-w1', isWorktree: true } : null });
  const unit = {
    id: 'u' + crypto.randomBytes(3).toString('hex'),
    from: lead.sessionId,
    to: w.sessionId,
    origin: 'child',
    spec: '구현 지시 요약 테스트',
    status: 'open',
    createdAt: Date.now(),
    meta: worktree ? { landTarget: 'dev', landed: { branch: 'worktree-w1', target: 'dev', tip: 'abc1234567890' } } : undefined,
  };
  store.insertUnit(unit);
  store.insertTry({ id: 't1', unitId: unit.id, sessionId: w.sessionId, header: true, deliveryId: null, startedAt: Date.now() });
  return { main, workerCwd, store, b, units, lead, w, unit, sent, logs };
}

test('done.md 자동 생성: --record 없이 done ok/failed 시 주 체크아웃 .atrium/records/<세션>-<일ID>/done.md 저장', async () => {
  const { main, store, units, w, unit, sent } = await makeBoard({ worktree: true });
  const r = await units.doneVerb(w, { result: 'ok', text: '모든 기능 구현 및 시험 통과' });
  assert.equal(r.result, 'ok');
  assert.equal(r.records, undefined, '--record 미첨부 시 done 응답 records는 기존 계약 유지');

  const donePath = path.join(main, '.atrium', 'records', `w1-${unit.id}`, 'done.md');
  assert.ok(fs.existsSync(donePath), '워크트리 워커도 주 체크아웃에 done.md 저장');
  const md = fs.readFileSync(donePath, 'utf8');
  assert.ok(md.includes(unit.id));
  assert.ok(md.includes('@w1'));
  assert.ok(md.includes('`ok`'));
  assert.ok(md.includes('worktree-w1'));
  assert.ok(md.includes('abc1234567890'));
  assert.ok(md.includes('구현 지시 요약 테스트'));
  assert.ok(md.includes('모든 기능 구현 및 시험 통과'));

  const u = store.getUnit(unit.id);
  assert.deepEqual(u.records.files.map((f) => f.name), ['done.md']);
  assert.ok(!sent[0].text.includes('기록 '), '--record 미첨부 시 부모 done 알림에 불필요한 기록 줄을 붙이지 않음');
  const view = units.readRecords({ session: w.sessionId });
  assert.equal(view.doc.name, 'done.md');
  assert.ok(view.doc.text.includes('모든 기능 구현 및 시험 통과'));
  // git status에서 records/가 보이지 않아야 함
  assert.ok(!git(main, 'status', '--porcelain', '--untracked-files=all').includes('.atrium/records'));
  store.close();
});

test('done.md 자동 생성: done failed와 --record 동시 첨부·이름 충돌(done.md) 안전 처리', async () => {
  const { main, store, units, w, unit } = await makeBoard();
  const extraFile = path.join(main, 'done.md');
  fs.writeFileSync(extraFile, '# 워커가 직접 첨부한 done.md\n');
  const r = await units.doneVerb(w, { result: 'failed', text: '외부 API 장애로 실패', records: [extraFile] });
  assert.equal(r.result, 'failed');
  assert.deepEqual(r.records.files.map((f) => f.name), ['done.md']);
  assert.deepEqual(store.getUnit(unit.id).records.files.map((f) => f.name), ['done.md', 'done-2.md']);

  const dir = path.join(main, '.atrium', 'records', `w1-${unit.id}`);
  assert.equal(fs.readFileSync(path.join(dir, 'done.md'), 'utf8'), '# 워커가 직접 첨부한 done.md\n', '첨부 파일 덮어쓰지 않음');
  const autoMd = fs.readFileSync(path.join(dir, 'done-2.md'), 'utf8');
  assert.ok(autoMd.includes('`failed`'));
  assert.ok(autoMd.includes('외부 API 장애로 실패'));
  assert.ok(autoMd.includes('## Attached Records'));
  assert.ok(autoMd.includes('`done.md`'));
  store.close();
});

test('done.md 실패 격리: 주 체크아웃 경로가 없어도 done 닫기가 실패하지 않는다', async () => {
  const { store, units, w, unit } = await makeBoard();
  w.cwd = path.join(tmp(), 'non-existent-dir');
  w.workspaceKey = 'missing-ws';
  const r = await units.doneVerb(w, { result: 'ok', text: '경로 없는 모의 세션 보고' });
  assert.equal(r.result, 'ok');
  assert.equal(store.getUnit(unit.id).status, 'done');
  store.close();
});

test('transcripts gitignore 및 B02 착지 안전성: 기존 .atrium/.gitignore 자동 보강·구/신 모두 허용·사용자 줄 거절', () => {
  assert.ok(RUNTIME_DIRS.includes('transcripts'));
  const oldIgnore = '# Atrium\n/records/\n/briefs/\n/progress/\n/merge/\n/private/\n';
  const newIgnore = oldIgnore + '/worktrees/\n/transcripts/\n';
  assert.equal(boardIgnoreText(oldIgnore), true, '옛 .atrium/.gitignore 호환');
  assert.equal(boardIgnoreText(newIgnore), true, '신규 transcripts 포함 .atrium/.gitignore 허용');
  assert.equal(boardIgnoreText(newIgnore + '/mystuff/\n'), false, 'B02: 사용자 줄은 거절');

  const main = makeRepo();
  fs.mkdirSync(path.join(main, '.atrium'), { recursive: true });
  fs.writeFileSync(path.join(main, '.atrium', '.gitignore'), oldIgnore);
  const res = ensureAtriumDir(main);
  assert.ok(res.ignoreAdded.includes('/transcripts/'));
  const ig = fs.readFileSync(path.join(main, '.atrium', '.gitignore'), 'utf8');
  assert.ok(ig.includes('/transcripts/'));

  // transcripts/ 안의 파일은 git 밖이라 landGit을 막지 않는다
  const wt = path.join(tmp('atrium-wt-'), 'w2');
  git(main, 'worktree', 'add', '-q', '-b', 'worktree-w2', wt, 'dev');
  fs.writeFileSync(path.join(wt, 'feat.txt'), 'ok\n');
  git(wt, 'add', '.');
  git(wt, 'commit', '-q', '-m', 'feat');
  fs.mkdirSync(path.join(wt, '.atrium', 'transcripts'), { recursive: true });
  fs.writeFileSync(path.join(wt, '.atrium', '.gitignore'), newIgnore);
  fs.writeFileSync(path.join(wt, '.atrium', 'transcripts', 'lead-12345678.md'), '# head\n');
  const lr = landGit({ cwd: wt, branch: 'worktree-w2', target: 'dev', holder: main });
  assert.equal(lr.ok, true, JSON.stringify(lr));
});

test('head-transcript 순수 함수: 헤드 판별·파일명·도구 요약·마크다운 렌더링·빈 대화 스킵', () => {
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'claude' }), true);
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'agy' }), true);
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'codex' }), true);
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'claude', parentSessionId: 'p1' }), false, '하위 제외');
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'shell' }), false, '일반 셸 제외');
  assert.equal(isHeadSession({ sessionId: '12345678-aaaa', kind: 'agy', machine: 'linux-box' }), false, '원격 기계 제외');

  assert.equal(transcriptFileName({ name: 'atrium-head 6', sessionId: 'abcdef12-3456-7890' }), 'atrium-head-6-abcdef12.md');

  // 도구는 이름과 요점 한 줄만, 파일 원문·diff 없음
  const editLine = toolSummaryLine({
    role: 'tool_use',
    tool: 'edit_file',
    input: { Path: 'backend/src/records.mjs', Target: 'SECRET_DIFF_OLD', Replacement: 'SECRET_DIFF_NEW' },
  });
  assert.equal(editLine, '- `Edit` backend/src/records.mjs');
  assert.ok(!editLine.includes('SECRET_DIFF'));

  // 빈 대화(도구 결과·thinking만)는 null
  assert.equal(renderHeadTranscript({ name: 'lead', sessionId: 's1', kind: 'claude' }, [
    { role: 'thinking', text: 'internal' },
    { role: 'tool_result', text: 'HUGE_FILE_CONTENT' },
  ]), null);

  const rendered = renderHeadTranscript(
    { name: 'lead', sessionId: 'abcdef12-0000', kind: 'claude', model: 'sonnet', cwd: 'C:/repo' },
    [
      { role: 'user', at: Date.UTC(2026, 11, 31, 6, 0, 0), text: '이 기능 구현해줘' },
      { role: 'tool_use', tool: 'Read', input: { file_path: 'src/a.mjs', content: 'DO_NOT_LEAK' } },
      { role: 'tool_result', text: 'LONG_TOOL_RESULT_SHOULD_NOT_APPEAR' },
      { role: 'assistant', at: Date.UTC(2026, 11, 31, 6, 1, 0), text: '구현 완료했습니다.' },
    ],
    { now: Date.UTC(2026, 11, 31, 6, 2, 0) },
  );
  assert.ok(rendered);
  assert.ok(rendered.markdown.includes('# lead'));
  assert.ok(rendered.markdown.includes('`sonnet`'));
  assert.ok(rendered.markdown.includes('이 기능 구현해줘'));
  assert.ok(rendered.markdown.includes('- `Read` src/a.mjs'));
  assert.ok(rendered.markdown.includes('구현 완료했습니다.'));
  assert.ok(!rendered.markdown.includes('DO_NOT_LEAK'));
  assert.ok(!rendered.markdown.includes('LONG_TOOL_RESULT_SHOULD_NOT_APPEAR'));
});

test('HeadTranscriptSaver: Claude/Codex 저장·변경 없음 스킵·빈 대화 스킵·실패 격리', async () => {
  const main = makeRepo();
  const convoDir = tmp('atrium-convo-');
  const claudeFile = path.join(convoDir, 'claude.jsonl');
  const claudeLines = [
    JSON.stringify({ type: 'user', timestamp: '2026-12-31T06:00:00.000Z', message: { role: 'user', content: '안녕 헤드' } }),
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-12-31T06:00:05.000Z',
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: '안녕하세요!' },
          { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm test', description: '단위 시험' } },
        ],
      },
    }),
    JSON.stringify({
      type: 'user',
      timestamp: '2026-12-31T06:00:06.000Z',
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'SUPER_LONG_STDOUT_99999' }] },
    }),
  ];
  fs.writeFileSync(claudeFile, claudeLines.join('\n') + '\n');

  const logs = [];
  const head = { sessionId: '12345678-aaaa-bbbb', name: 'my-head', kind: 'claude', cwd: main, model: 'claude-sonnet', rt: { cwd: main } };
  const saver = new HeadTranscriptSaver(
    { log: (m) => logs.push(String(m)), store: { getWorkspace: () => ({ root: main }) } },
    { debounceMs: 0, findSource: () => ({ k: 'claude', f: claudeFile }) },
  );

  // 1회차 저장
  const r1 = await saver.save(head, { reason: 'turn_end' });
  assert.equal(r1.saved, true);
  const dest = path.join(main, TRANSCRIPTS_DIR, 'my-head-12345678.md');
  assert.ok(fs.existsSync(dest));
  const content = fs.readFileSync(dest, 'utf8');
  assert.ok(content.includes('안녕 헤드'));
  assert.ok(content.includes('안녕하세요!'));
  assert.ok(content.includes('- `Bash` 단위 시험'));
  assert.ok(!content.includes('SUPER_LONG_STDOUT_99999'));
  assert.ok(!git(main, 'status', '--porcelain', '--untracked-files=all').includes('.atrium/transcripts'));

  // 2회차 변경 없음 → 스킵
  const r2 = await saver.save(head, { reason: 'turn_end' });
  assert.equal(r2.saved, false);
  assert.equal(r2.why, 'unchanged_file');

  // 도구 결과만 추가되어도 대화/도구 호출 변경 없으면 본문 해시 스킵
  fs.appendFileSync(claudeFile, JSON.stringify({
    type: 'user',
    timestamp: '2026-12-31T06:00:07.000Z',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'MORE_OUTPUT' }] },
  }) + '\n');
  const r3 = await saver.save(head, { reason: 'turn_end' });
  assert.equal(r3.saved, false);
  assert.equal(r3.why, 'unchanged_body');

  // 새 어시스턴트 응답 추가 → 다시 저장
  fs.appendFileSync(claudeFile, JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-31T06:00:10.000Z',
    message: { role: 'assistant', content: [{ type: 'text', text: '두 번째 답장' }] },
  }) + '\n');
  const r4 = await saver.save(head, { reason: 'sleep' });
  assert.equal(r4.saved, true);
  assert.ok(fs.readFileSync(dest, 'utf8').includes('두 번째 답장'));

  // 빈 대화 파일 → 스킵
  const emptyFile = path.join(convoDir, 'empty.jsonl');
  fs.writeFileSync(emptyFile, '');
  const emptyHead = { sessionId: '99998888-aaaa', name: 'empty-head', kind: 'claude', cwd: main, rt: { cwd: main } };
  const saverEmpty = new HeadTranscriptSaver(
    { log: () => {}, store: { getWorkspace: () => ({ root: main }) } },
    { debounceMs: 0, findSource: () => ({ k: 'claude', f: emptyFile }) },
  );
  const re = await saverEmpty.save(emptyHead);
  assert.equal(re.saved, false);
  assert.equal(re.why, 'empty');
  assert.equal(fs.existsSync(path.join(main, TRANSCRIPTS_DIR, 'empty-head-99998888.md')), false);

  // 실패 격리: trigger 중 예외가 나도 호출자에 던지지 않고 로그만 남김
  const errLogs = [];
  const brokenSaver = new HeadTranscriptSaver(
    { log: (m) => errLogs.push(String(m)), store: { getWorkspace: () => ({ root: main }) } },
    { debounceMs: 0, findSource: () => { throw new Error('boom-source'); } },
  );
  brokenSaver.trigger(head, 'close', { immediate: true });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(errLogs.some((l) => l.includes('boom-source')), JSON.stringify(errLogs));
  saver.stop();
  saverEmpty.stop();
  brokenSaver.stop();
});

test('formatDoneRecord / writeDoneRecord 순수 단위 검증', () => {
  const main = makeRepo();
  const md = formatDoneRecord({
    unitId: 'u123456',
    session: 'worker-a',
    result: 'ok',
    at: Date.UTC(2026, 11, 31, 7, 0, 0),
    branch: 'worktree-a',
    target: 'dev',
    tip: 'deadbeef',
    spec: '지시 내용',
    text: '보고 본문',
    attached: [{ name: 'audit.md', bytes: 42 }],
  });
  const rec = writeDoneRecord(main, 'worker-a-u123456', md, { now: Date.UTC(2026, 11, 31, 7, 0, 0) });
  assert.equal(rec.files.length, 1);
  assert.equal(rec.files[0].name, 'done.md');
  assert.ok(fs.readFileSync(path.join(main, '.atrium/records/worker-a-u123456/done.md'), 'utf8').includes('보고 본문'));
});

test('HeadTranscriptSaver 안전성: 일시 쓰기 오류 시 fileSig 미오염·동시 저장 직렬화·stop 시 예약 취소', async () => {
  const main = makeRepo();
  const convoDir = tmp('atrium-convo-race-');
  const file = path.join(convoDir, 'claude.jsonl');
  fs.writeFileSync(file, JSON.stringify({ type: 'user', timestamp: '2026-12-31T06:00:00.000Z', message: { role: 'user', content: '첫 질문' } }) + '\n');
  const head = { sessionId: 'aaaa1111-2222-3333', name: 'race-head', kind: 'claude', cwd: main, rt: { cwd: main } };

  // 1) 일시 쓰기 오류 시 fileSig가 오염되지 않아 다음 재시도에서 정상 저장된다
  let failOnce = true;
  let writes = 0;
  const retrySaver = new HeadTranscriptSaver(
    { log: () => {}, store: { getWorkspace: () => ({ root: main }) } },
    {
      debounceMs: 0,
      findSource: () => ({ k: 'claude', f: file }),
      writeAtomic: (dest, content) => {
        if (failOnce) { failOnce = false; throw new Error('EPERM transient'); }
        writes++;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, content, 'utf8');
      },
    },
  );
  await assert.rejects(() => retrySaver.save(head, { reason: 'turn_end' }), /EPERM/);
  const ok = await retrySaver.save(head, { reason: 'sleep' });
  assert.equal(ok.saved, true);
  assert.equal(writes, 1);
  retrySaver.stop();

  // 2) stop()은 예약된 setImmediate 실행을 취소한다
  let ran = false;
  const stopSaver = new HeadTranscriptSaver(
    { log: () => {}, store: { getWorkspace: () => ({ root: main }) } },
    { debounceMs: 0, findSource: () => { ran = true; return { k: 'claude', f: file }; } },
  );
  stopSaver.trigger(head, 'close', { immediate: true });
  stopSaver.stop();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ran, false, 'stop() 뒤 예약된 setImmediate가 실행되지 않음');

  // 3) 동시 save/trigger는 직렬화되어 뒤따르는 1회 실행으로 최신 내용을 반영한다
  const serialSaver = new HeadTranscriptSaver(
    { log: () => {}, store: { getWorkspace: () => ({ root: main }) } },
    { debounceMs: 0, findSource: () => ({ k: 'claude', f: file }) },
  );
  const p1 = serialSaver.save(head, { reason: 'turn_end' });
  fs.appendFileSync(file, JSON.stringify({ type: 'assistant', timestamp: '2026-12-31T06:00:05.000Z', message: { role: 'assistant', content: [{ type: 'text', text: '최신 답장' }] } }) + '\n');
  const p2 = serialSaver.save(head, { reason: 'close' });
  const [res1, res2] = await Promise.all([p1, p2]);
  assert.equal(res1.saved, true);
  assert.equal(res2.why, 'coalesced');
  await new Promise((r) => setTimeout(r, 50));
  const finalDest = path.join(main, TRANSCRIPTS_DIR, 'race-head-aaaa1111.md');
  assert.ok(fs.readFileSync(finalDest, 'utf8').includes('최신 답장'), '뒤따른 저장이 최신 내용을 기록');
  assert.equal(serialSaver.state.has(head.sessionId), false, 'close 완료 후 state 정리');
  serialSaver.stop();
});
