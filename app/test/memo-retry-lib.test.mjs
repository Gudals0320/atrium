// 감사 창 05: 메모 저장이 실패한 뒤 같은 글로 다시 완료하면 저장 요청을 건너뛰었다(lib/memo-edit.js memoSavePlan·memoSaveFailed)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoSavePlan, memoSaveFailed } from '../src/renderer/lib/memo-edit.js';

const here = path.dirname(fileURLToPath(import.meta.url));

test('저장 실패 → 창의 글은 저장 전 글로 돌아가고 초안은 편집 칸에 남아 같은 글로 다시 저장한다', () => {
  let local = 'old';
  assert.equal(memoSavePlan(local, 'revision'), 'save');
  local = 'revision'; // 낙관적으로 넣는다
  const f = memoSaveFailed({ before: 'old', current: local, draft: 'revision' });
  assert.deepEqual(f, { local: 'old', draft: 'revision', edit: true });
  local = f.local;
  assert.equal(memoSavePlan(local, f.draft), 'save'); // 다시 완료하면 다시 요청한다
});

test('그새 서버가 다른 글을 보냈으면 그 글을 둔다', () => {
  assert.equal(memoSaveFailed({ before: 'old', current: 'server', draft: 'revision' }).local, 'server');
});

test('할 일 상자 누르기(편집 칸 밖) 실패는 편집 칸을 열지 않고 글만 되돌린다', () => {
  assert.deepEqual(memoSaveFailed({ before: '- [ ] a', current: '- [x] a', draft: '- [x] a', fromEdit: false }), { local: '- [ ] a', draft: '- [x] a', edit: false });
  assert.equal(memoSavePlan('- [ ] a', '- [x] a'), 'save');
});

test('Memo.jsx가 실패한 저장을 되돌린다', () => {
  const s = fs.readFileSync(path.join(here, '../src/renderer/Memo.jsx'), 'utf8');
  assert.match(s, /memoSaveFailed\(/);
  assert.doesNotMatch(s, /if \(text === m\.text\) return;/);
});
