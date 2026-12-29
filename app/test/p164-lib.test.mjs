// P164 단위 시험: 뒤 일 표시(SessionMarks.jsx BgBadge)는 움직이지 않고, 터미널로 보는 곳에만 단다. 보일 때와 글의 셈은 bg-work-lib
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');

test('CSS: P164 덩어리부터 파일 끝까지 움직임이 없다', () => {
  const css = read('styles.css'), at = css.indexOf('/* P164');
  assert.ok(at >= 0, 'P164 덩어리'); const block = css.slice(at);
  assert.match(block, /\.mt-bg-badge \{/); assert.match(block, /\.mt-bg-ico \{/);
  assert.ok(!/animation|transition/.test(block), '뒤 일 표시는 움직이지 않는다');
});

test('다는 곳: 판 노드 머리줄(가는 줄은 빼고)과 터미널로 보는 내 대화', () => {
  assert.match(read('SessionNode.jsx'), /\{!strip && <BgBadge s=\{s\} t=\{t\} \/>\}/);
  const mt = read('MyTalks.jsx');
  assert.equal((mt.match(/termShown\(s, term\) \? <BgBadge s=\{s\} t=\{t\} \/> : null/g) || []).length, 2, '타일과 칸 머리');
  assert.equal((mt.match(/<BgBadge /g) || []).length, 2);
});
