// atrium child CLI 옵션 검사 단위 시험: 값 빠짐·빈 값·모르는 옵션·--no-review 호환·영어 출력(한글 없음)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/atrium-child.mjs', import.meta.url));
const HANGUL = /[가-힣ㄱ-ㆎ]/;

function run(args, extraEnv = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM|MTASK|HC|HERDR)_/.test(k)));
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...clean, ATRIUM_LANG: 'ko', ...extraEnv },
    windowsHide: true,
    timeout: 20000,
  });
}

test('atrium child --worktree 값 빠짐·빈 값은 종료 코드 2로 거절한다', () => {
  const cases = [
    ['child', 'w1', '--worktree'],
    ['child', 'w1', '--worktree', '--prompt', 'hi'],
    ['child', 'w1', '--worktree', '--no-wait'],
    ['child', 'w1', '--worktree', ''],
  ];
  for (const args of cases) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.match(r.stderr, /--worktree/, args.join(' ') + ': ' + r.stderr);
  }
});

test('atrium child --model·--cwd 값 빠짐은 종료 코드 2로 옵션 이름을 알린다', () => {
  const rModel = run(['child', 'w1', '--model']);
  assert.equal(rModel.status, 2, rModel.stderr);
  assert.match(rModel.stderr, /--model/);

  const rCwd = run(['child', 'w1', '--cwd', '--keep']);
  assert.equal(rCwd.status, 2, rCwd.stderr);
  assert.match(rCwd.stderr, /--cwd/);
});

test('atrium child 모르는 옵션은 종료 코드 2로 모르는 옵션 오류를 낸다', () => {
  const rFile = run(['child', 'w1', '--file', 'task.md']);
  assert.equal(rFile.status, 2, rFile.stderr);
  assert.match(rFile.stderr, /모르는 옵션 --file/);

  // 인자 끝에 모르는 깃발이 와도 값 빠짐이 아니라 모르는 옵션으로 거절한다
  const rUnknown = run(['child', 'w1', '--unknown-flag']);
  assert.equal(rUnknown.status, 2, rUnknown.stderr);
  assert.match(rUnknown.stderr, /모르는 옵션 --unknown-flag/);
});

test('atrium child --no-review는 기존대로 병합 봇 걷음 오류(종료 코드 2)를 낸다', () => {
  const r = run(['child', 'w1', '--no-review']);
  assert.equal(r.status, 2, r.stderr);
  assert.ok(r.stderr.includes('병합 봇은 걷었다: --no-review'), r.stderr);
});

test('ATRIUM_LANG=en: 모르는 옵션과 값 빠짐 출력에 한글이 없다', () => {
  const rUnknown = run(['child', 'w1', '--file', 'task.md'], { ATRIUM_LANG: 'en' });
  assert.equal(rUnknown.status, 2, rUnknown.stderr);
  assert.match(rUnknown.stderr, /atrium child does not know --file/);
  assert.ok(!HANGUL.test(rUnknown.stdout + rUnknown.stderr), rUnknown.stderr);

  const rMissing = run(['child', 'w1', '--worktree'], { ATRIUM_LANG: 'en' });
  assert.equal(rMissing.status, 2, rMissing.stderr);
  assert.match(rMissing.stderr, /Give a value after --worktree/);
  assert.ok(!HANGUL.test(rMissing.stdout + rMissing.stderr), rMissing.stderr);
});
