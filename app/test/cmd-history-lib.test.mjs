// 명령줄 ↑/↓ 보낸 글 기록 넘기기 단위 시험(lib/cmd-history.js).
// 옛 버그: 기록 밖에서 ↓를 누르면 쓰던 글이 지워졌고, ↑로 들어갔다가 ↓로 끝까지 내려오면 쓰던 글 대신 빈칸이 됐다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newHistory, historyStep, historyPush, historyCleared } from '../src/renderer/lib/cmd-history.js';

const filled = () => { const h = newHistory(); historyPush(h, '첫 글'); historyPush(h, '둘째 글'); return h; }; // list: [둘째, 첫]

test('기록 밖(i=-1)에서 ↓는 아무것도 하지 않는다(쓰던 글 그대로)', () => {
  const h = filled();
  assert.equal(historyStep(h, 'down', '쓰던 글', 2), null);
  assert.equal(h.i, -1);
  assert.equal(historyStep(newHistory(), 'down', '', 0), null);
});

test('빈 기록에서 ↑도 아무것도 하지 않는다', () => {
  assert.equal(historyStep(newHistory(), 'up', '쓰던 글', 0), null);
});

test('↑로 들어갔다가 ↓로 내려오면 쓰던 글과 커서 자리로 돌아간다', () => {
  const h = filled();
  assert.deepEqual(historyStep(h, 'up', '쓰던 글', 2), { text: '둘째 글', caret: null });
  assert.deepEqual(historyStep(h, 'up', '둘째 글', 4), { text: '첫 글', caret: null });
  assert.deepEqual(historyStep(h, 'up', '첫 글', 3), { text: '첫 글', caret: null }); // 맨 위에서 멈춘다
  assert.deepEqual(historyStep(h, 'down', '첫 글', 3), { text: '둘째 글', caret: null });
  assert.deepEqual(historyStep(h, 'down', '둘째 글', 4), { text: '쓰던 글', caret: 2 });
  assert.equal(h.i, -1);
  assert.equal(historyStep(h, 'down', '쓰던 글', 2), null); // 다시 기록 밖
});

test('빈칸에서 ↑ 뒤 ↓는 빈칸으로 돌아간다', () => {
  const h = filled();
  historyStep(h, 'up', '', 0);
  assert.deepEqual(historyStep(h, 'down', '둘째 글', 4), { text: '', caret: 0 });
});

test('불러온 글을 고친 뒤 ↑/↓해도 쓰던 글은 잃지 않는다', () => {
  const h = filled();
  historyStep(h, 'up', '쓰던 글', 4);
  historyStep(h, 'up', '둘째 글 고침', 7); // 고친 글이 쓰던 글을 덮지 않는다
  historyStep(h, 'down', '첫 글', 3);
  assert.deepEqual(historyStep(h, 'down', '둘째 글', 4), { text: '쓰던 글', caret: 4 });
});

test('보내면 기록 맨 앞에 넣고 둔 글을 버린다', () => {
  const h = filled();
  historyStep(h, 'up', '쓰던 글', 1);
  historyPush(h, '첫 글');
  assert.deepEqual(h.list, ['첫 글', '둘째 글']);
  assert.equal(h.i, -1);
  assert.equal(h.draft, null);
  assert.equal(historyStep(h, 'down', '', 0), null);
});

test('기록 안에서 글을 직접 비우면 둔 글을 버리고 기록 밖으로 나간다', () => {
  const h = filled();
  historyStep(h, 'up', '쓰던 글', 1);
  historyCleared(h, '');
  assert.equal(h.i, -1);
  assert.equal(h.draft, null);
  assert.equal(historyStep(h, 'down', '', 0), null);
  historyCleared(h, 'x'); // 비우지 않은 바뀜은 그대로
  assert.equal(h.i, -1);
});

test('기록은 50개까지만 둔다', () => {
  const h = newHistory();
  for (let n = 0; n < 60; n++) historyPush(h, 'g' + n);
  assert.equal(h.list.length, 50);
  assert.equal(h.list[0], 'g59');
});

test('CommandBar는 이 함수로 기록을 넘긴다(옛 빈칸 덮어쓰기 없음)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = fs.readFileSync(path.join(here, '../src/renderer/CommandBar.jsx'), 'utf8');
  assert.match(src, /historyStep\(hist\.current/);
  assert.match(src, /historyPush\(hist\.current, out\)/);
  assert.match(src, /historyCleared\(hist\.current, e\.target\.value\)/);
  assert.doesNotMatch(src, /h\.i < 0 \? ''/);
});
