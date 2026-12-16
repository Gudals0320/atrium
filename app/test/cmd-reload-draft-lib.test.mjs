// 감사 창 14·원격 R1: 외부 PC 웹이 판 업데이트로 다시 불러오면 명령 바에 쓰던 글이 사라지고 시선 태그만 남았다
// (lib/shell-reload.js packCmdDraft·takeCmdDraft, shell-update.js, CommandBar.jsx)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { packCmdDraft, takeCmdDraft, packDraft, takeDraft, DRAFT_TTL_MS } from '../src/renderer/lib/shell-reload.js';
import { autoTag } from '../src/renderer/lib/cmd-input.js';
import { gazeTag } from '../src/renderer/lib/gaze-pick.js';

const read = (p) => fs.readFileSync(new URL('../src/renderer/' + p, import.meta.url), 'utf8');

test('명령 바 글은 받는 이와 본문을 함께 두고 한 번 되살린다', () => {
  const now = 1_000_000;
  const raw = packCmdDraft('@lead DRAFT DESKTOP', {}, now);
  assert.equal(takeCmdDraft(raw, now + 1000), '@lead DRAFT DESKTOP');
  assert.equal(takeCmdDraft(raw, now + DRAFT_TTL_MS + 1), null); // 오래된 글은 버린다
  assert.equal(packCmdDraft('   ', {}, now), null);
  assert.equal(packCmdDraft('@lead ', { autoOnly: true }, now), null); // 저절로 넣은 태그만 있으면 두지 않는다
});

test('휴대폰 입력 칸 글과 서로 섞이지 않는다', () => {
  const now = 1_000_000;
  assert.equal(takeDraft(packCmdDraft('@lead x', {}, now), 's1', now), null);
  assert.equal(takeCmdDraft(packDraft('s1', 'phone', now), now), null);
});

test('되살린 글은 판 누르기·시선 태그가 덮지 않는다', () => {
  const st = { text: '@lead please keep this draft', auto: null, by: null };
  assert.equal(autoTag(st, 'other').text, st.text);
  assert.equal(gazeTag(st, 'other', {}, autoTag).text, st.text);
});

test('다시 불러오기 전에 명령 바 글을 두고, 새 화면의 명령 바가 꺼낸다', () => {
  const su = read('shell-update.js');
  assert.match(su, /cmdDraftFn && cmdDraftFn\(\)/);
  assert.match(su, /put\(CMD_DRAFT_KEY, v\)/);
  const cb = read('CommandBar.jsx');
  assert.match(cb, /setCmdDraftSource\(/);
  assert.match(cb, /useState\(\(\) => \(isWeb \? takeSavedCmdDraft\(\) : null\) \|\| ''\)/);
});
