// README 불변식: 영어·한국어 README가 같은 그림을 같은 차례로, 같은 수의 절로 쓰고, 그림은 있고 작으며,
// 공개 글(README 두 벌, llms.txt)에 내부 단위 번호가 없고, 적은 런처·에이전트 명령이 지금 코드에 있다.
// README는 사람용 짧은 글(하는 일 셋 → 빠르게 시작하기 → 나눠 맡기기 → 그 밖의 기능 …)이고,
// 하네스 ID 표와 에이전트 명령 표 같은 전수 목록은 llms.txt가 맡는다.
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
// 글의 한 절(머리부터 다음 머리 전까지)
const section = (s, head) => { const i = s.indexOf(head); assert.ok(i >= 0, head); const j = s.indexOf('\n#', i + head.length); return s.slice(i, j < 0 ? undefined : j); };

test('영어·한국어 README는 같은 그림을 같은 차례로, 같은 수의 절로 쓴다', () => {
  assert.deepEqual(images(KO), images(EN));
  assert.equal(heads(KO).length, heads(EN).length);
  // 사람용 README의 그림 다섯 장(배너 빼고): 보드, 말 걸기, 할 일, 세션 맵, 휴대폰. 맨 위 데모 영상(demo.webp)은 아래 시험이 본다
  assert.deepEqual(images(EN), ['banner', 'board', 'dock', 'todo', 'session-map', 'phone'].map((n) => `.github/images/${n}.png`));
});

test('README 차례: 하는 일 → 빠르게 시작하기 → 나눠 맡기기 → 그 밖의 기능 → 지원 에이전트 → 하지 않는 것 → 동작 방식', () => {
  const want = ['## What it does', '## Quick start', '## Letting agents split the work', '## More', '## Supported agents', "## What Atrium doesn't do", '## How it works'];
  const at = want.map((h) => heads(EN).indexOf(h));
  for (let i = 0; i < want.length; i++) assert.ok(at[i] >= 0, want[i]);
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  // 전수 목록·되풀이 절은 README에 두지 않는다(llms.txt가 맡는다)
  for (const h of ['## At a glance', '## FAQ', '## CLI reference', '## Design goals and non-goals', '## Features']) assert.ok(!heads(EN).includes(h), h);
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
    const toc = section(s, '**');
    assert.ok([...toc.matchAll(/\]\(#([^)]+)\)/g)].length >= 5, '차례 고리');
    for (const m of toc.matchAll(/\]\(#([^)]+)\)/g)) assert.ok(own.has(m[1]), m[1]);
  }
});

test('지원 에이전트: README는 모든 에이전트 하네스를 이름으로, llms.txt 표는 모든 런처 하네스를 ID로 적는다', () => {
  for (const [s, head] of [[EN, '## Supported agents'], [KO, '## 지원하는 에이전트']]) {
    const t = section(s, head);
    for (const h of Object.values(HARNESSES)) {
      if (h.kind === 'shell') continue; // 셸·명령은 언어마다 다른 낱말(shells, 셸)로 적는다
      const word = new RegExp('(^|[^A-Za-z])' + h.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z]|$)');
      assert.ok(word.test(t), head + ' ' + h.label);
    }
  }
  const t = section(LLMS, '## Supported agents');
  for (const id of Object.keys(HARNESSES)) assert.ok(t.includes('`' + id + '`'), 'llms.txt ' + id);
});

test('llms.txt의 에이전트 명령 표와 공개 글에 적은 atrium 명령은 지금 atrium 계약에 있다', () => {
  const rows = section(LLMS, '## Agent commands').split('\n').filter((l) => l.startsWith('| `'));
  assert.ok(rows.length >= 8, 'llms.txt Agent commands');
  for (const r of rows) {
    const cell = r.split(' | ')[0];
    for (const m of cell.matchAll(/`([a-z][a-z-]*)/g)) assert.ok(VERB_NAMES.includes(m[1]), 'llms.txt ' + m[1]);
  }
  const known = new Set([...VERB_NAMES, 'help']);
  for (const [name, s] of [['README.md', EN], ['README.ko.md', KO], ['llms.txt', LLMS]]) {
    for (const m of s.matchAll(/\batrium ([a-z][a-z-]*)/g)) assert.ok(known.has(m[1]), name + ' atrium ' + m[1]);
  }
});

test('걷어낸 기능을 쓰지 않는다(역할 조직 rig·tool 명령, 승인 카드, 모델 연결)', () => {
  for (const s of [EN, KO, LLMS]) {
    assert.ok(!/atrium (rig|tool)\b/.test(s));
    assert.ok(!/approval card/i.test(s));
    assert.ok(!/model connections?/i.test(s) && !s.includes('모델 연결'));
  }
});

test('README 맨 위 데모 영상: 두 README가 한 줄 소개 바로 아래에 같은 움직이는 WebP를 대체 글과 함께 두고, 파일은 1MiB 아래다', () => {
  const VIDEO = '.github/images/demo.webp';
  for (const [name, s] of [['README.md', EN], ['README.ko.md', KO]]) {
    const vids = s.match(/\.github\/images\/[a-z0-9-]+\.(?:webp|gif|mp4)/g) || [];
    assert.deepEqual(vids, [VIDEO], name);
    const tag = (s.match(/<img src="\.github\/images\/demo\.webp"[^>]*>/) || [])[0];
    assert.ok(tag, name);
    const alt = (tag.match(/alt="([^"]+)"/) || [])[1] || '';
    assert.ok(alt.length >= 20, name + ' 대체 글');
    // 한 줄 소개(첫 <b> 문단) 바로 다음 문단이고, 정지 그림(board.png)보다 앞이다
    const paras = s.split(/\n\s*\n/);
    const lead = paras.findIndex((p) => /<b>[^<]{20,}<\/b>/.test(p));
    assert.ok(lead >= 0 && paras[lead + 1].includes(VIDEO), name + ' 자리');
    assert.ok(s.indexOf(VIDEO) < s.indexOf('.github/images/board.png'), name);
  }
  const f = path.join(ROOT, VIDEO);
  assert.ok(fs.existsSync(f));
  const size = fs.statSync(f).size;
  assert.ok(size < 1024 * 1024, '공개 검사 상한');
  const head = fs.readFileSync(f).subarray(0, 64);
  assert.equal(head.subarray(0, 4).toString('latin1'), 'RIFF');
  assert.equal(head.subarray(8, 12).toString('latin1'), 'WEBP');
  assert.ok(fs.readFileSync(f).includes(Buffer.from('ANIM')), '움직이는 WebP');
});

test('프로젝트 여는 길: README와 빈 보드 안내가 지금 있는 단추·메뉴 이름을 말하고, 없어진 왼쪽 위 +를 가리키지 않는다', () => {
  const loc = (l) => read(`app/src/renderer/locales/${l}.js`);
  const pick = (s, re) => { const m = s.match(re); assert.ok(m, String(re)); return m[1]; };
  for (const [l, s] of [['en', EN], ['ko', KO]]) {
    const src = loc(l);
    const empty = src.slice(src.indexOf('  emptyBoard: {'));
    assert.ok(s.includes(`**${pick(empty, /open: '([^']+)'/)}**`), `${l} 빈 보드 단추`);
    assert.ok(s.includes(`**${pick(src, /'ws-open': '([^']+)'/)}**`), `${l} 빈 곳 메뉴`);
    for (const x of [section(s, '## ' + (l === 'en' ? 'Quick start' : '빠르게 시작하기')), pick(empty, /body: '([^']+)'/)]) assert.doesNotMatch(x, /\+\*?\*? at the top left|왼쪽 위(의)? \*?\*?\+/);
  }
});
