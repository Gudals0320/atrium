// P405 불변식: 바쁜 PC에서 흔들리던 merger 흐름 시험의 두 원인이 다시 생기지 않는다.
// 1) 제품: git 읽기 상한이 짧으면 바쁠 때 null(워크트리 아님)로 읽혀 done이 merger 대신 부모에게 갔다 → 상한은 git.mjs 한 곳, 넉넉히.
// 2) 시험: 파일마다 둔 until 5초 상한·tick(5) 대신 공통 도구(test/wait.mjs)를 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GIT_TIMEOUT_MS } from '../src/git.mjs';
import { until, flush, UNTIL_MS } from './wait.mjs';

const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('P405 git 읽기 상한: 한 상수(넉넉히), git.mjs에 따로 적은 짧은 상한이 없다', () => {
  assert.ok(GIT_TIMEOUT_MS >= 20000, String(GIT_TIMEOUT_MS));
  const g = src('../src/git.mjs');
  assert.doesNotMatch(g, /timeout:\s*\d/, 'execFile 상한은 GIT_TIMEOUT_MS로만');
});

test('P405 부하에 흔들리던 시험 파일은 공통 until을 쓴다(제 상한을 따로 두지 않는다)', () => {
  for (const f of ['p267', 'p296', 'p298', 'p321', 'p369', 'p383']) {
    const s = src('./' + f + '.test.mjs');
    assert.match(s, /import \{ until \} from '\.\/wait\.mjs'/, f);
    assert.doesNotMatch(s, /function until\(|const until =/, f + ': 제 until');
    assert.doesNotMatch(s, /until\([^\n]*?, \d{3,5}\)[;.)]/, f + ': 호출마다 다른 상한');
  }
  for (const f of ['p384', 'p397']) assert.doesNotMatch(src('./' + f + '.test.mjs'), /await tick\(5\)/, f + ': setImmediate로 미룬 일은 flush()로');
  assert.ok(UNTIL_MS >= 30000);
});

test('P405 flush: 앞서 건 setImmediate 일을 다 돌린 뒤 돌아온다(곧 울릴 시계와 상관없이)', async () => {
  const seen = [];
  setTimeout(() => seen.push('timer'), 0);
  setImmediate(() => seen.push('a'));
  setImmediate(() => setImmediate(() => seen.push('b')));
  await flush();
  assert.ok(seen.includes('a') && seen.includes('b'), JSON.stringify(seen));
});

test('P405 until: 참이 되면 곧 그 값을 돌려주고, 비동기 조건도 기다린다', async () => {
  let n = 0;
  const t0 = Date.now();
  assert.equal(await until(() => (++n >= 3 ? 'ok' : null)), 'ok');
  assert.equal(await until(async () => 7), 7);
  assert.ok(Date.now() - t0 < UNTIL_MS);
});
