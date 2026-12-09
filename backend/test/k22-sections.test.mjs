// k22(#22 M10) 시험: search가 절·제약 줄·정본 슬롯을 고르는 지금 동작을 고정한다(M18이 일부러 바꿀 때 시험 차이로 드러나게).
// (가) 한 파일에서 H3 둘이 맞으면 결과는 하나이고 다른 절은 also, (나) 다른 절의 제약 낱말은 caution에 나오지 않는다(같은 절이면 나온다),
// (다) 기록 셋이 4낱말을 맞고 topic이 2낱말을 맞으면 topic이 슬롯으로 2번 자리(0부터), (라) topic이 1낱말만 맞으면 슬롯 없음,
// (마) BRIEF 행이 결과에 있으면 topic 슬롯 없음, (바) mdChunks가 H3마다 다른 절(sa·sb)을 준다.
// 파일 시각은 고정하고, 임시 폴더는 시험마다 만들고 지운다. 실제 기록은 넣지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { search, closeAll, CANON_SLOT_AT } from '../src/know-core.mjs';
import { mdChunks } from '../src/know-text.mjs';

const T0 = new Date('2026-01-02T03:04:05Z'); // 모든 픽스처 파일의 고친 시각(순위가 시각에 기대지 않게)
const write = (root, rel, lines) => {
  const f = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, lines.join('\n'));
  fs.utimesSync(f, T0, T0);
};
// 픽스처 뿌리 하나를 만들고 fill로 채운 뒤 run(ctx)을 부른다. 끝나면 색인을 닫고 두 폴더를 지운다
function withRoot(fill, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22s-'));
  const ix = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22s-ix-'));
  try {
    fill(root);
    return run({ root, key: root, dbFile: null, indexFile: path.join(ix, 'know', 'i.sqlite'), freshMs: 0 });
  } finally {
    closeAll();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(ix, { recursive: true, force: true });
  }
}
const fileOf = (x) => x.pointer.replace(/:.*$/, '');

test('k22 (가) 한 파일에서 H3 둘이 맞으면 결과는 하나(더 많이 맞은 절)이고 다른 절은 also 줄 범위', () => {
  withRoot((root) => {
    write(root, 'docs/notes.md', ['# 노트', '', '### 첫째 절', 'alphaword betaword 둘 다 여기 있다', '이어지는 설명 줄', '',
      '### 둘째 절', 'alphaword 하나만 여기 있다', '덧붙인 설명 줄', '', '### 셋째 절', '관계없는 줄']);
  }, (ctx) => {
    const r = search(ctx, { q: 'alphaword betaword', k: 5 });
    const mine = r.results.filter((x) => fileOf(x) === 'docs/notes.md');
    assert.equal(mine.length, 1, JSON.stringify(r.results));
    assert.equal(mine[0].pointer, 'docs/notes.md:3-5', '대표 절 = 두 낱말이 맞은 첫째 절');
    assert.equal(mine[0].line, 4);
    assert.deepEqual(mine[0].also, ['7-9'], '맞은 다른 절(둘째)만, 안 맞은 셋째 절은 빼고');
  });
});

test('k22 (나) 제약 줄은 대표 절 안에서만 찾는다: 가까워도 다른 절의 제약 낱말은 caution에 없고, 같은 절이면 있다', () => {
  withRoot((root) => {
    // other: 맞은 줄(4)에서 3줄 아래(CAUTION_NEAR 안)지만 다른 H3 절에 제약 줄이 있다
    write(root, 'docs/other.md', ['# 다른', '', '### 맞는 절', 'gammaword deltaword 여기', '', '### 제약 절', 'deltaword must not exceed the limit']);
    // same: 같은 거리의 제약 줄이 같은 절 안에 있다(대조)
    write(root, 'docs/same.md', ['# 같은', '', '### 맞는 절', 'gammaword deltaword 저기', '중간 설명 줄 하나', '중간 설명 줄 둘', 'deltaword must not exceed the limit']);
  }, (ctx) => {
    const r = search(ctx, { q: 'gammaword deltaword', k: 5 });
    const other = r.results.find((x) => fileOf(x) === 'docs/other.md');
    const same = r.results.find((x) => fileOf(x) === 'docs/same.md');
    assert.ok(other && same, JSON.stringify(r.results));
    assert.equal(other.pointer, 'docs/other.md:3-4');
    assert.equal(other.caution, undefined, '다른 절의 제약 줄은 붙지 않는다');
    assert.deepEqual(other.also, ['6-7'], '그 절은 also 줄 범위로만 보인다');
    assert.equal(same.pointer, 'docs/same.md:3-7');
    assert.equal(same.caution && same.caution.line, 7, '같은 절의 제약 줄은 붙는다');
  });
});

// (다)·(라)·(마)의 픽스처: 4낱말을 여러 줄에서 맞는 기록 셋(서로 다른 글이라 복사본으로 접히지 않는다), 맞는 줄이 채움 줄 사이에 묻힌 topic
const Q4 = 'alphaword betaword gammaword deltaword';
const REC = (i) => [`# 기록 ${i}`, '', ...Array.from({ length: 12 }, (_, j) => `alphaword betaword gammaword deltaword 측정 ${i}회 ${j}번째 줄 결과 ${i * 100 + j}`)];
const FILL = Array.from({ length: 14 }, (_, j) => `- 채움 문장 ${j} 다른 이야기 lorem ipsum dolor sit amet consectetur ${j}`);
const TOPIC = (now) => ['# 주제', '관할: `src/x.mjs`', '', '## 지금 기준', `- ${now}`, ...FILL, '', '## 불변식과 함정', '- 없음', ''];
const fillRecords = (root) => { for (let i = 1; i <= 3; i++) write(root, `.atrium/records/p${10 + i}-u1/report.md`, REC(i)); };
const TOPIC_FILE = '.atrium/topics/x.md';

test('k22 (다) 기록 셋이 4낱말을 맞고 topic이 2낱말을 맞으면 topic이 정본 슬롯으로 2번 자리(0부터)에 든다', () => {
  withRoot((root) => { fillRecords(root); write(root, TOPIC_FILE, TOPIC('alphaword betaword 정한다')); }, (ctx) => {
    const r = search(ctx, { q: Q4, k: 3 });
    assert.equal(CANON_SLOT_AT, 2);
    assert.deepEqual(r.results.map(fileOf), ['.atrium/records/p11-u1/report.md', '.atrium/records/p12-u1/report.md', TOPIC_FILE], '세 번째 기록이 밀려난다');
    // 대조: 슬롯 없이(가중치만) 같은 k면 topic은 상위 3에 들지 못한다. 위 자리는 슬롯이 준 것이다
    const w = search(ctx, { q: Q4, k: 3, canonPolicy: 'weight' });
    assert.ok(!w.results.some((x) => x.kind === 'canon'), JSON.stringify(w.results.map(fileOf)));
  });
});

test('k22 (라) topic이 1낱말만 맞으면(가장 많이 맞은 결과 4낱말의 절반 미만) 슬롯 없음', () => {
  withRoot((root) => { fillRecords(root); write(root, TOPIC_FILE, TOPIC('alphaword 하나만')); }, (ctx) => {
    const r = search(ctx, { q: Q4, k: 3 });
    assert.deepEqual(r.results.map(fileOf), ['.atrium/records/p11-u1/report.md', '.atrium/records/p12-u1/report.md', '.atrium/records/p13-u1/report.md']);
    // 대조: 자리가 남으면(k=4) 그 topic도 순위로는 들어온다(색인·검색에서 빠진 것이 아니다)
    assert.ok(search(ctx, { q: Q4, k: 4 }).results.some((x) => fileOf(x) === TOPIC_FILE));
  });
});

test('k22 (마) BRIEF 행이 결과에 있으면 2낱말을 맞는 topic도 슬롯을 받지 못한다', () => {
  withRoot((root) => {
    fillRecords(root);
    write(root, TOPIC_FILE, TOPIC('alphaword betaword 정한다'));
    write(root, '.atrium/BRIEF.md', ['# BRIEF', '', '## 정한 것', '', '| 항목 | 내용 |', '| --- | --- |', '| 하나 | alphaword betaword gammaword 정한 것 |', '']);
  }, (ctx) => {
    const r = search(ctx, { q: Q4, k: 4 });
    assert.deepEqual(r.results.map(fileOf), ['.atrium/records/p11-u1/report.md', '.atrium/records/p12-u1/report.md', '.atrium/records/p13-u1/report.md', '.atrium/BRIEF.md'],
      'BRIEF는 순위로 4번째, topic은 없다');
    // 대조: 자리가 하나 더 있으면 topic도 순위로 들어온다(슬롯이 없어서 빠진 것이다)
    assert.ok(search(ctx, { q: Q4, k: 5 }).results.some((x) => fileOf(x) === TOPIC_FILE));
  });
});

test('k22 (바) mdChunks는 H3 제목마다 다른 절(sa·sb)을 준다', () => {
  const text = ['# 제목', '머리 글', '', '## 큰 절', '큰 절 글', '', '### 작은 절 하나', '하나 글', '하나 둘째 줄', '', '### 작은 절 둘', '둘 글', ''].join('\r\n');
  const secs = mdChunks(text).map((c) => [c.heading, c.sa, c.sb]);
  assert.deepEqual(secs, [['제목', 1, 2], ['큰 절', 4, 5], ['작은 절 하나', 7, 9], ['작은 절 둘', 11, 12]]);
});
