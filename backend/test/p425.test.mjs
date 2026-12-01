// README 다시 쓰기의 불변식: 영어·한국어 README가 같은 그림과 같은 절 수를 쓰고, 그림은 있고 작으며,
// 공개 글(README 두 벌, llms.txt)에 내부 단위 번호가 없고, 적은 런처·에이전트 명령이 지금 코드에 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESSES } from '../src/launchers.mjs';
import { VERB_NAMES } from '../src/cli-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const EN = read('README.md');
const KO = read('README.ko.md');
const LLMS = read('llms.txt');
const images = (s) => s.match(/\.github\/images\/[a-z0-9-]+\.png/g) || [];
const heads = (s) => s.split('\n').filter((l) => /^#{2,3} /.test(l));
// GitHub 머리 앵커: 작은 글자, 글자·숫자·빈칸·-만 남기고 빈칸은 -
const slug = (h) => h.replace(/^#+ /, '').trim().toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-');
// 표의 한 절(머리부터 다음 머리 전까지)
const section = (s, head) => { const i = s.indexOf(head); assert.ok(i >= 0, head); const j = s.indexOf('\n#', i + head.length); return s.slice(i, j < 0 ? undefined : j); };

test('영어·한국어 README는 같은 그림을 같은 차례로, 같은 수의 절로 쓴다', () => {
  assert.deepEqual(images(KO), images(EN));
  assert.equal(heads(KO).length, heads(EN).length);
});

test('README 그림은 저장소에 있고 1MiB 아래다(공개 검사 상한)', () => {
  for (const img of new Set(images(EN))) {
    const f = path.join(ROOT, img);
    assert.ok(fs.existsSync(f), img);
    assert.ok(fs.statSync(f).size < 1024 * 1024, img);
  }
});

test('공개 글에 내부 단위 번호(P와 숫자)가 없다', () => {
  for (const [name, s] of [['README.md', EN], ['README.ko.md', KO], ['llms.txt', LLMS]]) {
    assert.equal((s.match(/\bP\d{2,3}\b/g) || []).length, 0, name);
  }
});

test('llms.txt의 README 고리는 README에 있는 머리를 가리킨다', () => {
  const anchors = new Set(heads(EN).map(slug));
  const links = [...LLMS.matchAll(/\(README\.md#([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(links.length >= 5);
  for (const a of links) assert.ok(anchors.has(a), a);
  // README 안의 차례 고리도 같다(영어·한국어)
  for (const s of [EN, KO]) {
    const own = new Set(heads(s).map(slug));
    for (const m of section(s, '**').matchAll(/\]\(#([^)]+)\)/g)) assert.ok(own.has(m[1]), m[1]);
  }
});

test('지원 에이전트 표는 지금 런처 하네스를 모두 적는다(영어·한국어)', () => {
  for (const [s, head] of [[EN, '## Supported agents'], [KO, '## 지원하는 에이전트']]) {
    const t = section(s, head);
    for (const id of Object.keys(HARNESSES)) assert.ok(t.includes('`' + id + '`'), head + ' ' + id);
  }
});

test('에이전트 명령 표의 명령은 지금 atrium 계약에 있다(영어·한국어)', () => {
  for (const [s, head] of [[EN, '### For agents'], [KO, '### 에이전트용']]) {
    const rows = section(s, head).split('\n').filter((l) => l.startsWith('| `'));
    assert.ok(rows.length >= 8, head);
    for (const r of rows) {
      const cell = r.split(' | ')[0];
      for (const m of cell.matchAll(/`([a-z][a-z-]*)/g)) assert.ok(VERB_NAMES.includes(m[1]), head + ' ' + m[1]);
    }
  }
});

test('걷어낸 기능을 쓰지 않는다(역할 조직 rig·tool 명령, 승인 카드, 모델 연결은 옮기기 안내에만)', () => {
  for (const s of [EN, KO, LLMS]) {
    assert.ok(!/atrium (rig|tool)\b/.test(s));
    assert.ok(!/approval card/i.test(s));
  }
  // 모델 연결은 옛 판을 올리는 안내(details) 한 곳에만 나온다
  assert.equal((EN.match(/Model connections/g) || []).length, 1);
});
