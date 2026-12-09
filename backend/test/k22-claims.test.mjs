// k22 시험(이슈 #22 M11): claim-sample 표본기. 글머리 topic 둘과 표 topic 하나의 합성 픽스처(임시 폴더)로
// (a) 같은 씨앗 두 번 바이트 동일 (b) 다른 씨앗이면 다른 표본 (c) 층마다 2개 이상 (d) 자리표시 줄 제외 (e) 코드 울타리 안 제외 (f) 표 머리·구분 행 제외
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOPIC_SECTIONS } from '../src/doc-check.mjs';
import { topicUnits, population, drawSample, allocate, run, TARGET } from '../tools/claim-sample.mjs';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'claim-sample.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22c-'));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const [NOW, INV, SRC] = TOPIC_SECTIONS;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// alpha: 글머리 40줄(H3 소절 포함) + 울타리 안 글머리·표 + 불변식 자리표시 한 줄. 원문 입구의 글머리는 단위가 아니다
const ALPHA = ['# Alpha', '관할: `a/`', '', `## ${NOW}`, '', ...range(20, (i) => `- alpha now ${i} \`a/f${i}.mjs\``),
  '', '```', '- FENCED bullet', '| FENCED | row |', '```', '', '### 1.1 sub', '', ...range(20, (i) => `  - alpha sub ${i}`),
  '', `## ${INV}`, '', '- PLACEHOLDER only line', '', `## ${SRC}`, '', '- SOURCE entry'].join('\r\n');
// beta: 글머리 25줄 + 불변식 글머리 5줄(둘 이상이라 남는다)
const BETA = ['# Beta', '관할: `b/`', '', `## ${NOW}`, '', ...range(25, (i) => `* beta now ${i} [b/x.mjs:L${i + 1}]`),
  '', `## ${INV}`, '', ...range(5, (i) => `- beta inv ${i}`), '', `## ${SRC}`, ''].join('\n');
// gamma: 본문이 표(머리·구분 행 + 본문 25행), H3 아래 두 번째 표
const GAMMA = ['# Gamma', '관할: `c/`', '', `## ${NOW}`, '', '| HEADER col | HEADER val |', '|---|:---:|', ...range(15, (i) => `| gamma ${i} | \`c/g${i}.mjs\` |`),
  '', '### 2.1 more', '', '| HEADER2 | x |', '| --- | --- |', ...range(10, (i) => `| gamma2 ${i} | v |`),
  '', `## ${INV}`, '', '- gamma placeholder', '', `## ${SRC}`, ''].join('\n');

function fixture() {
  const root = tmp();
  put(root, '.atrium/topics/alpha.md', ALPHA);
  put(root, '.atrium/topics/beta.md', BETA);
  put(root, '.atrium/topics/gamma.md', GAMMA);
  return root;
}
const cli = (root, seed) => execFileSync(process.execPath, [TOOL, '--root', root, '--seed', String(seed), '--json']);

test('k22 M11: 픽스처 모집단 - 자리표시·울타리·표 머리/구분·원문 입구 제외', () => {
  const root = fixture();
  const strata = population(root);
  assert.deepEqual(strata.map((s) => [s.topic, s.units.length]), [['alpha', 40], ['beta', 30], ['gamma', 25]]);
  const all = strata.flatMap((s) => s.units.map((u) => u.text)).join('\n');
  for (const mark of ['PLACEHOLDER', 'placeholder', 'FENCED', 'HEADER', '---', 'SOURCE']) assert.ok(!all.includes(mark), mark); // (d)(e)(f)
  assert.ok(strata[2].units.every((u) => u.kind === 'row'));
  assert.deepEqual(strata[1].units.filter((u) => u.section === 1).length, 5);
  assert.equal(strata[0].units[0].line, 6); // 파일:줄은 1부터, CRLF 글도 같은 줄 번호
  fs.rmSync(root, { recursive: true, force: true });
});

test('k22 M11: (a) 같은 씨앗 두 번 바이트 동일, (b) 다른 씨앗이면 다른 표본', () => {
  const root = fixture();
  const a1 = cli(root, 22); const a2 = cli(root, 22); const b = cli(root, 23);
  assert.ok(a1.equals(a2));
  const key = (buf) => JSON.parse(buf).sample.map((u) => `${u.file}:${u.line}`).join(',');
  assert.notEqual(key(a1), key(b));
  fs.rmSync(root, { recursive: true, force: true });
});

test('k22 M11: (c) 층마다 2개 이상, 비례 배분, 전체 60줄 이상, 출력 꼴', () => {
  const root = fixture();
  const r = drawSample(population(root), 7);
  assert.equal(r.population, 95);
  assert.deepEqual(r.strata.map((s) => s.sampled), [25, 19, 16]); // 60*40/95, 60*30/95, 60*25/95 최대 나머지
  assert.ok(r.sampleSize >= TARGET);
  for (const s of r.strata) assert.equal(r.sample.filter((u) => u.topic === s.topic).length, s.sampled);
  assert.deepEqual(Object.keys(r.verdicts), ['supported', 'stale', 'unverifiable', 'pointer_drift']);
  assert.ok(r.sample.every((u) => u.verdict === '' && Array.isArray(u.pointers)));
  const g = r.sample.find((u) => u.topic === 'gamma' && /c\/g\d+\.mjs/.test(u.text));
  if (g) assert.deepEqual(g.pointers, [g.text.match(/`([^`]+)`/)[1]]);
  const b = r.sample.find((u) => u.topic === 'beta' && u.section === NOW);
  assert.match(b.pointers[0], /^b\/x\.mjs:L\d+$/);
  // 작은 층은 비례 몫이 0이어도 2개
  assert.deepEqual(allocate([500, 3, 1, 0]), [60, 2, 1, 0]);
  fs.rmSync(root, { recursive: true, force: true });
});

test('k22 M11: 잘못된 입력 - 빈 뿌리는 오류 한 줄과 0 아닌 종료, 절 없는 topic은 0단위', () => {
  const empty = tmp();
  const p = spawnSync(process.execPath, [TOOL, '--root', empty, '--seed', '1'], { encoding: 'utf8' });
  assert.notEqual(p.status, 0);
  assert.equal(p.stdout, '');
  assert.equal(p.stderr.trim().split('\n').length, 1);
  assert.equal(run(['--root', empty]).code, 2); // 씨앗 없음
  put(empty, '.atrium/topics/bare.md', '# Bare\n관할: `x`\n\n- no sections\n');
  const r = drawSample(population(empty), 1);
  assert.deepEqual([r.population, r.sampleSize, r.strata[0].population], [0, 0, 0]);
  assert.deepEqual(topicUnits(''), []);
  fs.rmSync(empty, { recursive: true, force: true });
});
