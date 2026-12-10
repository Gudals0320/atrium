// u480f98: 대화에서 보기 창 쪽 순수 함수(lib/convo-jump.js)
// 불변식: 판 카드·셸 카드에는 단추가 없다, 닻 답 바로 뒤에만 "뒤에 n개" 줄, 잇단 도구는 생각이 끼어도 한 묶음,
//   이어 붙이기는 from(포함) 자리를 새 것으로 바꾼다(겹침·빠짐 없음), PC 패널은 어떤 창 폭에서도 화면 밖으로 나가지 않는다(900px 포함).
import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpOf, dice, sentenceSpans, bestSpan, convoItems, mergeTail, mergeHead, panelBox } from '../src/renderer/lib/convo-jump.js';

test('jumpOf: 판 카드·셸·옛 판(jump 없음)은 단추 없음, 그 밖의 까닭은 흐림', () => {
  assert.equal(jumpOf({ kind: 'guard', jump: 'ok' }), null);
  assert.equal(jumpOf({ kind: 'decide', jump: 'shell' }), null);
  assert.equal(jumpOf({ kind: 'decide' }), null);
  assert.deepEqual(jumpOf({ kind: 'decide', jump: 'ok' }), { ok: true });
  assert.deepEqual(jumpOf({ kind: 'do', jump: 'remote' }), { ok: false, why: 'remote' });
  assert.deepEqual(jumpOf({ kind: 'check', jump: 'weird' }), { ok: false, why: 'kind' });
});

test('문장 맞추기: 그대로 든 질문, 말을 바꾼 질문, 닮지 않으면 null', () => {
  const text = '두 길을 정리했습니다.\n\n1. 캐시\n2. 매번 읽기\n\n캐시를 둘까요, 매번 읽을까요? 정해 주세요.';
  const sp = sentenceSpans(text).map((x) => text.slice(x.start, x.end));
  assert.ok(sp.includes('두 길을 정리했습니다.'));
  assert.ok(sp.includes('캐시를 둘까요, 매번 읽을까요?'));
  const a = bestSpan(text, '캐시를 둘까요, 매번 읽을까요?');
  assert.equal(text.slice(a.start, a.end), '캐시를 둘까요, 매번 읽을까요?');
  const b = bestSpan(text, '캐시를 둘지 매번 읽을지 정해 주세요');
  assert.equal(text.slice(b.start, b.end), '캐시를 둘까요, 매번 읽을까요?');
  assert.equal(bestSpan(text, '배포 서버 주소가 무엇인가요'), null);
  assert.equal(bestSpan('', 'x'), null);
  assert.ok(dice('abc', 'abc') === 1 && dice('', 'a') === 0);
  const en = bestSpan('I compared both. Should we keep the cache or read every time? Tell me.', 'Keep the cache, or read each time?');
  assert.ok(en && en.score > 0.5);
});

test('convoItems: 도구 묶음(사이 생각 포함), 결과 짝, 생각·알림·표시 줄·gap, 닻과 그 뒤 줄', () => {
  const M = [
    { seq: 1, role: 'user', text: '지시' },
    { seq: 2, role: 'thinking', text: '먼저 본다' },
    { seq: 3, role: 'tool_use', tool: 'Bash', input: { command: 'ls' }, toolUseId: 'a' },
    { seq: 4, role: 'tool_result', toolUseId: 'a', text: 'x' },
    { seq: 5, role: 'thinking', text: '다음' },
    { seq: 6, role: 'tool_use', tool: 'Read', input: { file_path: 'a/b.txt' }, toolUseId: 'b' },
    { seq: 7, role: 'assistant', text: '답. 고를까요?' },
    { seq: 8, role: 'note', text: '[Request interrupted by user]' },
    { seq: 9, role: 'user', text: '[Atrium] 하위 끝\n둘째 줄', notice: true },
    { seq: 10, role: 'gap', n: 40 },
    { seq: 11, role: 'user', text: '<task-notification><summary>끝남</summary></task-notification>' },
    { seq: 12, role: 'assistant', text: '끝' },
  ];
  const it = convoItems(M, { anchorSeq: 7, after: 3 });
  assert.deepEqual(it.map((x) => x.type), ['user', 'thinking', 'tools', 'assistant', 'after', 'note', 'notice', 'gap', 'bgdone', 'assistant']);
  const g = it[2];
  assert.equal(g.calls.length, 2); assert.deepEqual(g.thinks, ['다음']); assert.equal(g.calls[0].result.text, 'x');
  assert.equal(it[3].anchor, true); assert.equal(it[4].n, 3);
  assert.equal(it[6].head, '[Atrium] 하위 끝');
  assert.equal(new Set(it.map((x) => x.key)).size, it.length, '줄 열쇠는 겹치지 않는다');
  assert.equal(convoItems(M, { anchorSeq: 7, after: 0 }).some((x) => x.type === 'after'), false, '뒤가 없으면 줄 없음');
  assert.equal(convoItems(M, { anchorSeq: 99, after: 3 }).some((x) => x.anchor || x.type === 'after'), false);
  assert.deepEqual(convoItems([null, 1, { seq: 1, role: 'assistant', text: '  ' }]), []);
});

test('mergeTail·mergeHead: 겹침·빠짐 없음', () => {
  const old = [{ seq: 1 }, { seq: 2, v: 'old' }, { seq: 2, v: 'old2' }];
  assert.deepEqual(mergeTail(old, [{ seq: 2, v: 'new' }, { seq: 3 }], 2), [{ seq: 1 }, { seq: 2, v: 'new' }, { seq: 3 }]);
  assert.deepEqual(mergeHead([{ seq: 0 }, { seq: 1, v: 'dup' }], [{ seq: 1 }, { seq: 2 }]), [{ seq: 0 }, { seq: 1 }, { seq: 2 }]);
});

test('panelBox: 목록 오른쪽 → 왼쪽 → 목록 위에 겹침, 어떤 폭에서도 화면 안(900px 포함)', () => {
  const list = { left: 180, right: 650, top: 48, bottom: 700 };
  assert.equal(panelBox({ list, vw: 1600, vh: 900 }).mode, 'right');
  assert.equal(panelBox({ list: { left: 900, right: 1370, top: 48 }, vw: 1400, vh: 900 }).mode, 'left');
  const narrow = panelBox({ list, vw: 900, vh: 700 });
  assert.equal(narrow.mode, 'over');
  for (const vw of [600, 900, 1024, 1280, 1600, 2560]) for (const l of [0, 100, 400, vw - 480]) {
    const L = { left: Math.max(0, l), right: Math.max(0, l) + 470, top: 48 };
    for (const b of [panelBox({ list: L, vw, vh: 800 }), panelBox({ vw, vh: 800 })]) {
      assert.ok(b.left >= 0 && b.left + b.width <= vw, `화면 안 ${vw} ${l} ${JSON.stringify(b)}`);
      assert.ok(b.top >= 0 && b.top + b.height <= 800);
      if (b.mode !== 'over') assert.ok(b.left >= L.right || b.left + b.width <= L.left, '옆에 둘 때는 목록을 가리지 않는다');
    }
  }
});
