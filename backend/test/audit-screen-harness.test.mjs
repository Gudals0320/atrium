// 감사 P1 #7, #8, #9, #10 회귀 단위 시험(screen.mjs, harness.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  codexInputBox,
  hermesStateOf,
  hermesInputBox,
  dshInputBox,
  piInputBox,
  omoInputBox,
  agyDialogOf,
  agyRestingBlocked,
} from '../src/screen.mjs';
import {
  ADAPTERS,
  removeWrapperDir,
  writeLaunchFiles,
  agySessionOf,
  agyWorkspaceUri,
} from '../src/harness.mjs';

const tmp = (p = 'audit-sh-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const pad90 = (s) => `${s}\n${'\n'.repeat(90)}`;

test('P1 #7: 아래쪽 빈 뷰포트 90줄이 있어도 codex/hermes/dsh/pi/omo 입력 칸과 hermes 상태를 읽는다', () => {
  // Codex
  const codexScr = pad90(['● done', '', '› fix the bug', '  second line', '', 'gpt-5 · C:/work'].join('\n'));
  const cx = codexInputBox(codexScr);
  assert.equal(cx.found, true);
  assert.equal(cx.text, 'fix the bug second line');

  // Hermes Ink(ready, working, 상태 줄 없는 blocked 창)
  const hReady = pad90([' ╭───╮', ' │ Session │', ' ╰───╯', '', ' ─ ready │ gpt-x │ 10s │', ' ❯ hello hermes'].join('\n'));
  assert.equal(hermesStateOf(hReady), 'idle');
  assert.equal(hermesInputBox(hReady).found, true);
  assert.equal(hermesInputBox(hReady).text, 'hello hermes');

  const hWork = pad90([' ─ (°ロ°) reasoning… · 5s │ gpt-x │', ' ❯ '].join('\n'));
  assert.equal(hermesStateOf(hWork), 'working');

  const hBlockedNoStatus = pad90(['⚠ approval required', '  rm -rf tmp', '  ❯ Allow once', '    Deny'].join('\n'));
  assert.equal(hermesStateOf(hBlockedNoStatus), 'blocked');

  // dsh-TUI
  const dshScr = pad90(['● 답장', '╭────────────────────╮', '  ⌸ ❯ run tests    ⛶  ', '╰────────────────────╯'].join('\n'));
  const dsh = dshInputBox(dshScr);
  assert.equal(dsh.found, true);
  assert.equal(dsh.text, 'run tests');

  // pi
  const R = '─'.repeat(24);
  const piScr = pad90(['assistant reply', R, 'pi prompt text', R, 'model · cwd'].join('\n'));
  const pi = piInputBox(piScr);
  assert.equal(pi.found, true);
  assert.equal(pi.text, 'pi prompt text');

  // omo(piInputBox 경유)
  const omoScr = pad90(['assistant reply', R, '❯ omo prompt text', R, 'model · cwd'].join('\n'));
  const omo = omoInputBox(omoScr);
  assert.equal(omo.found, true);
  assert.equal(omo.text, 'omo prompt text');
});

test('P1 #8: AGY 일반 영어 문장(Yes,/No,)은 창으로 오탐하지 않고 선택 표식·거부 선택지는 창으로 잡는다', () => {
  const R = '─'.repeat(60);
  const wrap = (body) => ['  Antigravity CLI', '', ...body, '', R, '>', R, '? for shortcuts'].join('\n');

  const proseYes = wrap(['  Yes, I fixed the bug.']);
  assert.equal(agyDialogOf(proseYes), null);
  assert.equal(agyRestingBlocked(proseYes), true);

  const proseNo = wrap(['  No, that file is missing.']);
  assert.equal(agyDialogOf(proseNo), null);
  assert.equal(agyRestingBlocked(proseNo), true);

  const selArrow = wrap(['> Yes, allow']);
  assert.equal(agyDialogOf(selArrow), 'choice');
  assert.equal(agyRestingBlocked(selArrow), false);

  const selNum = wrap(['1. Yes, allow once']);
  assert.equal(agyDialogOf(selNum), 'choice');
  assert.equal(agyRestingBlocked(selNum), false);

  const deny = wrap(['  No, deny']);
  assert.equal(agyDialogOf(deny), 'choice');
  assert.equal(agyRestingBlocked(deny), false);
});

test('P1 #9: AGY 어댑터는 세션별 s-<sid>/AGENTS.md를 분리하고 isBoardLine·removeWrapperDir로 다룬다', () => {
  const filesDir = tmp('audit-agy-dir-');
  try {
    const a = ADAPTERS.agy.build({
      sessionId: 'sess-1',
      instructions: { file: 'p.md', text: 'PROMPT ONE' },
      filesDir,
      trustedWorkspaces: ['C:/w/a', 'C:/w/b'],
    });
    const b = ADAPTERS.agy.build({
      sessionId: 'sess-2',
      instructions: { file: 'p.md', text: 'PROMPT TWO' },
      filesDir,
    });
    const dirA = a.args[a.args.indexOf('--add-dir') + 1];
    const dirB = b.args[b.args.indexOf('--add-dir') + 1];
    assert.notEqual(dirA, dirB);
    assert.match(dirA, /\/agy\/s-sess-1$/);
    assert.match(dirB, /\/agy\/s-sess-2$/);
    assert.equal(a.files.find((f) => f.file.endsWith('/AGENTS.md')).file, `${dirA}/AGENTS.md`);
    assert.equal(b.files.find((f) => f.file.endsWith('/AGENTS.md')).file, `${dirB}/AGENTS.md`);

    // sessionId가 없으면 기존 공용 경로 유지
    const legacy = ADAPTERS.agy.build({
      instructions: { file: 'p.md', text: 'LEGACY' },
      filesDir,
    });
    assert.match(legacy.args[legacy.args.indexOf('--add-dir') + 1], /\/agy$/);

    // isBoardLine은 기존 공용 경로와 세션별 경로 모두 인식한다
    assert.equal(ADAPTERS.agy.isBoardLine(['agy', '--add-dir', 'C:/d/harness/agy']), true);
    assert.equal(ADAPTERS.agy.isBoardLine(['agy', '--add-dir', dirA]), true);
    assert.equal(ADAPTERS.agy.isBoardLine(['agy', '--conversation', 'abc']), false);

    // removeWrapperDir가 AGY 세션별 폴더와 settings 파일을 지운다
    writeLaunchFiles(a.files);
    assert.ok(fs.existsSync(path.join(filesDir, 'agy', 's-sess-1', 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(filesDir, 'agy', 'settings-sess-1.json')));
    assert.equal(removeWrapperDir(filesDir, 'agy', 'sess-1'), true);
    assert.equal(fs.existsSync(path.join(filesDir, 'agy', 's-sess-1')), false);
    assert.equal(fs.existsSync(path.join(filesDir, 'agy', 'settings-sess-1.json')), false);
  } finally {
    fs.rmSync(filesDir, { recursive: true, force: true });
  }
});

test('P1 #10: agySessionOf는 형제 워크트리 접두사 오탐을 막고 UTF-8 한글 경로를 찾는다', () => {
  const home = tmp('audit-agy-sess-');
  try {
    const conv = path.join(home, 'conversations');
    fs.mkdirSync(conv);
    const base = path.join(home, 'atrium');
    const sibling = path.join(home, 'atrium-wt');
    const korean = path.join(home, '작업폴더');
    const A = '11111111-1111-4111-8111-111111111111';
    const B = '22222222-2222-4222-8222-222222222222';
    const putUtf8 = (id, body) => fs.writeFileSync(
      path.join(conv, `${id}.db`),
      Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.from(body, 'utf8')]),
    );

    // 형제 워크트리 atrium-wt만 있을 때 atrium으로 검색하면 매칭되지 않아야 한다
    putUtf8(A, `\x12<${agyWorkspaceUri(sibling)}\x1a$`);
    const since = Date.now() - 1000;
    assert.equal(agySessionOf({ cwd: base, since, home }), null);
    assert.equal(agySessionOf({ cwd: sibling, since, home }), A);

    // 한글 경로가 원시 UTF-8 바이트로 저장된 .db도 정확히 찾는다
    putUtf8(B, `\x12<${agyWorkspaceUri(korean)}\x1a$`);
    assert.equal(agySessionOf({ cwd: korean, since, home }), B);

    // URI 바로 뒤에 비UTF-8 바이너리 바이트(예: 0x80)가 오는 경우도 경계로 인식한다
    const C = '33333333-3333-4333-8333-333333333333';
    fs.writeFileSync(
      path.join(conv, `${C}.db`),
      Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.from(agyWorkspaceUri(base), 'utf8'), Buffer.from([0x80, 0x01])]),
    );
    assert.equal(agySessionOf({ cwd: base, since, home }), C);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
