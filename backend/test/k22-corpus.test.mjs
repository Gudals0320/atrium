// k22(#22 M9) 검색 회귀 코퍼스: 합성 코퍼스(test/fixtures/k22-corpus.json, 지어낸 사진 앱. 실제 저장소 글은 없다)를 임시 뿌리에 짓고
// 종류 묶음 여덟(5문항씩 40)의 정본 Recall@5와 낡은 결과 오염을 잰다. 한·영 교차 질의 8개는 지금 놓치는 수를 그대로 고정한다.
// 파일 시각은 fs.utimesSync로 고정하고 git을 쓰지 않는다(git 아닌 뿌리는 고친 시각이 changed다). 색인은 실행마다 새 임시 폴더에 짓는다.
// FLOOR만으로는 검색이 망가져도 통과할 수 있어서, canonPolicy 'none' 대조와 두 변이(canonBoost 1, staleSlots 3)가 실패할 수 있는 단언이다.
// 묶음별 Recall@5 줄은 console.log로 낸다(문구는 단언하지 않는다).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refresh, search, route, closeAll } from '../src/know-core.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FX = JSON.parse(fs.readFileSync(path.join(HERE, 'fixtures', 'k22-corpus.json'), 'utf8'));
// 고치지 않은 검색 코드에서 처음 잰 기본 Recall@5(맞은 기대 경로 수 / 40). 순위·토크나이저·덩어리를 바꿔 이 아래로 내려가면 실패한다
const FLOOR = 0.95;
// 교차 질의(한국어로 묻고 근거는 영어 식별자뿐) 8개 가운데 지금 놓치는 수. 게이트 조건이 아니라 변화를 알리는 고정값이다
const CROSS_MISSED = 8;
const K = 5;
const DEEP_K = 10;

let root; let ixDir; let ctx;
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22c-'));
  ixDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22i-'));
  const base = Date.parse(FX.baseTime); const old = Date.parse(FX.staleTime);
  const files = { ...FX.files, '.atrium/know.json': JSON.stringify(FX.knowJson) };
  Object.entries(files).forEach(([rel, text], i) => {
    const f = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    const t = new Date((FX.stalePaths.includes(rel) ? old : base) + i * 60000);
    fs.utimesSync(f, t, t);
  });
  const o = { root, key: root, dbFile: null, indexFile: path.join(ixDir, 'know.sqlite'), freshMs: 0 };
  const built = refresh(o);
  assert.equal(built.partial, undefined, 'the index is built in one pass');
  ctx = { ...o, noRefresh: true }; // 이 실행에서 지은 색인만 쓴다(물을 때마다 다시 고치지 않는다)
});
after(() => {
  closeAll();
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(ixDir, { recursive: true, force: true });
});

const pathsOf = (r) => r.results.map((x) => x.pointer.replace(/:\d+(?:-\d+)?$/, ''));
const isStale = (p) => FX.stalePaths.includes(p);
// opts를 더한 검색으로 묶음별 Recall@5와 낡은 결과 오염을 잰다.
// 오염 = 기대 경로가 상위 5에서 빠졌는데 그 자리에 낡은(대체·걷어냄) 결과가 있고, 같은 검색의 상위 10에는 기대 경로가 있는 경우의 수
function measure(opts = {}) {
  const per = {}; let hit = 0; let total = 0; let contamination = 0;
  for (const [group, qs] of Object.entries(FX.groups)) {
    let h = 0; let n = 0;
    for (const { q, expect } of qs) {
      const top = pathsOf(search(ctx, { q, k: K, ...opts }));
      const deep = pathsOf(search(ctx, { q, k: DEEP_K, ...opts }));
      for (const e of expect) {
        n++;
        if (top.includes(e)) h++;
        else if (top.some(isStale) && deep.includes(e)) contamination++;
      }
    }
    per[group] = { hit: h, n };
    hit += h; total += n;
  }
  return { recall: hit / total, hit, total, per, contamination };
}
const crossMissed = () => FX.cross.filter(({ q, expect }) => { const top = pathsOf(search(ctx, { q, k: K })); return !expect.every((e) => top.includes(e)); }).length;

test('k22 corpus: shape (8 groups x 5 queries, 8 cross queries, about 12 canon files)', () => {
  const groups = Object.values(FX.groups);
  assert.equal(groups.length, 8);
  assert.ok(groups.every((g) => g.length === 5));
  assert.equal(FX.cross.length, 8);
  const canon = Object.keys(FX.files).filter((p) => /^\.atrium\/(?:BRIEF|ARCH|testing)\.md$|^\.atrium\/topics\//.test(p));
  assert.equal(canon.length, 12);
  assert.ok(Object.keys(FX.files).length - canon.length >= 40);
});

test('k22 corpus: default Recall@5 holds FLOOR and beats canonPolicy none', () => {
  const def = measure();
  for (const [g, x] of Object.entries(def.per)) console.log(`k22 recall@5 ${g} ${x.hit}/${x.n} ${(x.hit / x.n).toFixed(2)}`);
  const missed = crossMissed();
  console.log(`k22 recall@5 cross ${FX.cross.length - missed}/${FX.cross.length} ${((FX.cross.length - missed) / FX.cross.length).toFixed(2)}`);
  console.log(`k22 total recall@5 ${def.hit}/${def.total} ${def.recall.toFixed(3)} contamination ${def.contamination}`);
  assert.ok(def.recall >= FLOOR, `recall ${def.recall} < FLOOR ${FLOOR}`);
  const none = measure({ canonPolicy: 'none' });
  console.log(`k22 total recall@5 canonPolicy=none ${none.hit}/${none.total}`);
  assert.ok(def.recall > none.recall, `default ${def.recall} must beat canonPolicy none ${none.recall}`);
  assert.equal(missed, CROSS_MISSED, 'cross-language misses changed; update CROSS_MISSED on purpose');
});

test('k22 corpus: default search has zero stale contamination', () => {
  assert.equal(measure().contamination, 0, 'no stale result takes the slot of an expected path');
});

test('k22 corpus: stale results are recognised by the declarations (status or flags), not just by path', () => {
  let seen = 0;
  for (const qs of Object.values(FX.groups)) for (const { q } of qs) {
    for (const x of search(ctx, { q, k: K }).results) {
      if (!isStale(x.pointer.replace(/:\d+(?:-\d+)?$/, ''))) continue;
      seen++;
      assert.ok(x.status || x.flags.length, x.pointer);
    }
  }
  assert.ok(seen > 0);
});

test('k22 corpus mutation: canonBoost 1 lowers Recall@5', () => {
  const def = measure(); const b1 = measure({ canonBoost: 1 });
  console.log(`k22 total recall@5 canonBoost=1 ${b1.hit}/${b1.total}`);
  assert.ok(b1.recall < def.recall, `canonBoost 1 ${b1.recall} should be below default ${def.recall}`);
});

test('k22 corpus mutation: staleSlots 3 lets stale results push expected paths out', () => {
  const s3 = measure({ staleSlots: 3 });
  console.log(`k22 contamination staleSlots=3 ${s3.contamination}`);
  assert.ok(s3.contamination > 0, 'staleSlots 3 should contaminate the top 5');
});

test('k22 corpus: route names the expected topic', () => {
  for (const { targets, expect } of FX.routes) {
    const r = route(ctx, { targets });
    assert.ok(r.results.some((x) => x.pointer === expect), `${targets.join(',')} -> ${r.results.map((x) => x.pointer).join(',')}`);
  }
});
