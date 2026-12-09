// #22 M11 주장 건강도 표본기: 정본 topic 글에서 감사할 문장 줄을 씨앗 고정 난수로 topic별 층화해 뽑는다.
// 표본 단위 = `지금 기준`·`불변식과 함정` 절(그 안의 H3 소절 포함)의 글머리 줄과 표 본문 행. 코드 울타리 안, 표 머리 행·구분 행은 뺀다.
// `불변식과 함정`의 단위가 하나뿐이면 자리표시 줄이라 모집단에서 뺀다. 층마다 단위 수에 비례해 60줄을 나누되 2개 이상을 뽑는다.
// 절 이름은 doc-check.mjs의 TOPIC_SECTIONS(영어 판 TOPIC_SECTIONS_EN)를 쓴다. 판정 칸은 비워 둔다(감사하는 작업자가 채운다).
// 출력에는 저장소 상대 경로만 낸다(--root의 절대 경로는 내지 않는다). 판 API·포트·git은 쓰지 않는다.
// 쓰기: node backend/tools/claim-sample.mjs --root <저장소> --seed <n> [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOPIC_SECTIONS, TOPIC_SECTIONS_EN } from '../src/doc-check.mjs';
import { pointerTokens } from '../src/know-text.mjs';

export const TARGET = 60; // 전체 표본 줄 수의 바닥(#22 8절 주장 건강도 행)
export const MIN_PER_TOPIC = 2;
// 판정 기준(#22 6절 M11 행)
export const VERDICTS = {
  supported: 'every checkable fact in the line matches the current code',
  stale: 'the line disagrees with the code',
  unverifiable: 'checking needs a run, or the line has no pointer, or it states an intent',
  pointer_drift: 'a pointer names the wrong file (counted separately)',
};

// 두 절(지금 기준, 불변식과 함정)의 이름 → 절 번호 0·1. 원문 입구와 다른 H2는 -1
const SECTION_OF = new Map();
for (const set of [TOPIC_SECTIONS, TOPIC_SECTIONS_EN]) set.slice(0, 2).forEach((name, i) => SECTION_OF.set(name.toLowerCase(), i));
const FENCE = /^\s*(```|~~~)/;
const BULLET = /^\s*[-*+]\s+\S/;
const TABLE = /^\s*\|/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// topic 글 하나 → 단위 [{ line, kind: 'bullet'|'row', section: 0|1, text }]. 자리표시 줄은 이미 뺐다
export function topicUnits(text) {
  const out = [];
  let section = -1; let fence = false; let inTable = false;
  String(text).replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const l = raw.replace(/\s+$/, '');
    if (/^##\s/.test(l)) { section = SECTION_OF.get(l.replace(/^##\s+/, '').trim().toLowerCase()) ?? -1; fence = false; inTable = false; return; }
    if (section < 0) return;
    if (FENCE.test(l)) { fence = !fence; inTable = false; return; }
    if (fence) return;
    if (TABLE.test(l)) {
      const header = !inTable; inTable = true;
      if (!header && !SEPARATOR.test(l)) out.push({ line: i + 1, kind: 'row', section, text: l.trim() });
      return;
    }
    inTable = false;
    if (BULLET.test(l)) out.push({ line: i + 1, kind: 'bullet', section, text: l.trim() });
  });
  const inv = out.filter((u) => u.section === 1);
  return inv.length === 1 ? out.filter((u) => u.section !== 1) : out;
}

// 줄의 포인터: know·doc-check와 같은 토큰(백틱 덩어리, 대괄호 포인터), 처음 나온 차례로 겹침 없이
export function linePointers(text) {
  return [...new Set(pointerTokens(text).map((t) => t.raw))];
}

// 저장소 → 층 [{ topic, file, units }] (topic 이름 차례). .atrium/topics가 없으면 null
export function population(root) {
  const dir = path.join(root, '.atrium', 'topics');
  let names;
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.md')); } catch { return null; }
  return names.sort().map((f) => ({ topic: f.replace(/\.md$/, ''), file: `.atrium/topics/${f}`, units: topicUnits(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

// 층별 몫: 목표 줄 수를 단위 수에 비례해 최대 나머지 방식으로 나누고, 층마다 2개(단위가 그보다 적으면 전부) 이상으로 올린다
export function allocate(sizes, target = TARGET, min = MIN_PER_TOPIC) {
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total <= target) return sizes.slice();
  const quota = sizes.map((n) => (target * n) / total);
  const base = quota.map(Math.floor);
  let left = target - base.reduce((a, b) => a + b, 0);
  const order = quota.map((q, i) => [q - Math.floor(q), i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  for (const [, i] of order) { if (!left) break; base[i]++; left--; }
  return base.map((k, i) => Math.min(sizes[i], Math.max(min, k)));
}

// mulberry32: 씨앗 하나로 같은 수열을 내는 32비트 난수
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 표본 → { tool, seed, sections, verdicts, population, sampleSize, strata, sample }. 층 차례대로 한 난수 줄기에서 부분 Fisher-Yates로 뽑는다
export function drawSample(strata, seed) {
  const rand = mulberry32(seed);
  const ks = allocate(strata.map((s) => s.units.length));
  const sample = [];
  strata.forEach((s, si) => {
    const idx = s.units.map((_, i) => i);
    for (let i = 0; i < ks[si]; i++) { const j = i + Math.floor(rand() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    for (const i of idx.slice(0, ks[si]).sort((x, y) => x - y)) {
      const u = s.units[i];
      sample.push({ topic: s.topic, file: s.file, line: u.line, kind: u.kind, section: TOPIC_SECTIONS[u.section], text: u.text, pointers: linePointers(u.text), verdict: '' });
    }
  });
  return {
    tool: 'claim-sample',
    seed,
    sections: TOPIC_SECTIONS.slice(0, 2),
    verdicts: VERDICTS,
    population: strata.reduce((a, s) => a + s.units.length, 0),
    sampleSize: sample.length,
    strata: strata.map((s, si) => ({ topic: s.topic, file: s.file, population: s.units.length, sampled: ks[si] })),
    sample,
  };
}

export function formatJson(result) { return JSON.stringify(result, null, 2) + '\n'; }

export function formatText(r) {
  const out = ['claim-sample (#22 M11)', `seed ${r.seed}`, 'verdicts:'];
  for (const [k, v] of Object.entries(r.verdicts)) out.push(`  ${k}: ${v}`);
  out.push(`population ${r.population}, sample ${r.sampleSize}, topics ${r.strata.length}`, 'strata:');
  for (const s of r.strata) out.push(`  ${s.topic}: ${s.sampled}/${s.population}`);
  out.push('sample:');
  for (const u of r.sample) {
    out.push(`${u.file}:${u.line}  ${u.text}`);
    out.push(`  pointers: ${u.pointers.length ? u.pointers.join(', ') : '-'}`);
    out.push('  verdict: ');
  }
  return out.join('\n') + '\n';
}

// 명령줄 → { code, out, err }. 오류는 한 줄
export function run(argv) {
  const at = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const root = at('--root'); const seedArg = at('--seed');
  if (!root || seedArg == null || !/^\d+$/.test(seedArg)) return { code: 2, out: '', err: 'claim-sample: usage: node backend/tools/claim-sample.mjs --root <repo> --seed <n> [--json]\n' };
  const strata = population(path.resolve(root));
  if (!strata) return { code: 1, out: '', err: 'claim-sample: no .atrium/topics directory under --root\n' };
  const result = drawSample(strata, Number(seedArg) >>> 0);
  return { code: 0, out: argv.includes('--json') ? formatJson(result) : formatText(result), err: '' };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run(process.argv.slice(2));
  if (r.out) process.stdout.write(r.out);
  if (r.err) process.stderr.write(r.err);
  process.exitCode = r.code;
}
