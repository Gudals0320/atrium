// 음성 다듬기 반영(lib/voice-fix.js). 불변식: 사람이 고친 토막은 덮지 않는다, 되돌리기는 그대로인 낱말만, 들은 글 자리(reg)는 다듬기 뒤에도 맞다
import test from 'node:test';
import assert from 'node:assert/strict';
import { shiftSpans, editSpans, addSeg, applyFix, undoFixes, pruneSpans, regAfterFix, fixPairs, fixSummary, SEG_KEEP_MS, namesCount, fmtUsd, NAMES_MAX } from '../src/renderer/lib/voice-fix.js';
import { voiceStart, voiceApply, voiceEdit } from '../src/renderer/lib/voice-text.js';

test('들은 토막을 넣고 다듬기를 그대로인 토막에만 반영한다', () => {
  let text = '@gpu ';
  let reg = voiceStart(text, text.length);
  let spans = [];
  const put = (final, seq) => {
    const before = reg.fin;
    const out = voiceApply(text, reg, { final });
    spans = shiftSpans(spans, out.at, out.removed, out.added);
    spans = addSeg(spans, { id: 'v1', seq, a: out.at, text: out.text.slice(out.at, out.at + out.reg.fin - before) });
    text = out.text; reg = out.reg;
  };
  put('파이토워치 설치하고', 1);
  put(' 쿠더 메모리 봐', 2);
  assert.equal(text, '@gpu 파이토워치 설치하고 쿠더 메모리 봐');
  const r = applyFix(text, spans, { id: 'v1', seq: 2, from: '쿠더 메모리 봐', to: 'CUDA 메모리 봐' });
  assert.equal(r.text, '@gpu 파이토워치 설치하고 CUDA 메모리 봐');
  reg = regAfterFix(reg, r.at, r.removed, r.added);
  text = r.text; spans = r.spans;
  const r1 = applyFix(text, spans, { id: 'v1', seq: 1, from: '파이토워치 설치하고', to: 'PyTorch 설치하고' });
  assert.equal(r1.text, '@gpu PyTorch 설치하고 CUDA 메모리 봐');
  reg = regAfterFix(reg, r1.at, r1.removed, r1.added);
  text = r1.text; spans = r1.spans;
  // 다듬기 뒤에도 다음 들은 글은 끝에 이어진다(빈칸으로 띄운 들은 글은 다듬은 낱말을 건드린 것이 아니다)
  const out = voiceApply(text, reg, { final: ' 끝' });
  assert.equal(out.text, '@gpu PyTorch 설치하고 CUDA 메모리 봐 끝');
  assert.equal(shiftSpans(spans, out.at, out.removed, out.added, out.text.slice(out.at, out.at + out.added)).filter((x) => x.kind === 'fix').length, 2);
  // 되돌리기: 둘 다 원문으로
  const u = undoFixes(text, spans);
  assert.equal(u.undone, 2);
  assert.equal(u.text, '@gpu 파이토워치 설치하고 쿠더 메모리 봐');
});

test('불변식: 사람이 그 토막 안을 고쳤으면 다듬기가 덮지 않는다(앞·뒤를 고친 것은 따라간다)', () => {
  let spans = addSeg([], { id: 'v1', seq: 1, a: 0, text: '쿠더 메모리' });
  // 토막 안 고침
  const inside = '쿠더 메모리이';
  assert.equal(applyFix('쿠더 메모리', editSpans(spans, '쿠더 메모리', '쿠다 메모리'), { id: 'v1', seq: 1, from: '쿠더 메모리', to: 'CUDA 메모리' }), null);
  // 토막 앞에 친 글: 자리를 민다
  const s2 = editSpans(spans, '쿠더 메모리', '아 쿠더 메모리');
  assert.equal(applyFix('아 쿠더 메모리', s2, { id: 'v1', seq: 1, from: '쿠더 메모리', to: 'CUDA 메모리' }).text, '아 CUDA 메모리');
  // 토막 뒤에 친 글: 그대로
  const s3 = editSpans(spans, '쿠더 메모리', '쿠더 메모리 줄여');
  assert.equal(applyFix('쿠더 메모리 줄여', s3, { id: 'v1', seq: 1, from: '쿠더 메모리', to: 'CUDA 메모리' }).text, 'CUDA 메모리 줄여');
  // 글 전체를 지움(보냄)
  assert.deepEqual(editSpans(spans, '쿠더 메모리', ''), []);
  // 모르는 녹음·토막
  assert.equal(applyFix('쿠더 메모리', spans, { id: 'v2', seq: 1, from: '쿠더', to: 'CUDA' }), null);
  assert.equal(inside.length > 0, true);
});

test('불변식: 되돌리기는 손대지 않은 다듬은 낱말만 원문으로', () => {
  const seg = addSeg([], { id: 'v1', seq: 1, a: 0, text: '쿠더 일렉트란' });
  const r = applyFix('쿠더 일렉트란', seg, { id: 'v1', seq: 1, from: '쿠더 일렉트란', to: 'CUDA Electron' });
  const edited = 'CUDA Electron!!';
  const u = undoFixes(edited, editSpans(r.spans, r.text, edited));
  assert.equal(u.text, '쿠더 일렉트란!!');
  const touched = 'CUDA Electrons';
  const u2 = undoFixes(touched, editSpans(r.spans, r.text, touched));
  assert.deepEqual([u2.undone, u2.text], [0, touched]);
});

test('오래된 토막 버리기·녹음 중 토막은 둔다', () => {
  const now = 100000;
  const sp = [
    { id: 'v1', seq: 1, a: 0, b: 1, text: 'a', kind: 'seg', at: now - 50000 },
    { id: 'v2', seq: 1, a: 2, b: 3, text: 'b', kind: 'seg', at: now - 50000 },
    { id: 'v3', seq: 1, a: 4, b: 5, text: 'c', kind: 'seg', at: now - 50000 },
    { id: 'v1', seq: 1, a: 0, b: 1, text: 'X', kind: 'fix', from: 'a', at: now - 70000 },
  ];
  const kept = pruneSpans(sp, { now, liveId: 'v1', endedAt: { v2: now - SEG_KEEP_MS - 1, v3: now - 1000 } });
  assert.deepEqual(kept.map((x) => x.id + x.kind), ['v1seg', 'v3seg']);
});

test('알림 글: 바뀐 낱말 짝', () => {
  assert.deepEqual(fixPairs('파이토워치 쿠더 메모리', 'PyTorch CUDA 메모리'), [{ from: '파이토워치', to: 'PyTorch' }, { from: '쿠더', to: 'CUDA' }]);
  assert.equal(fixSummary(fixPairs('클라우드 코드에서', 'Claude Code에서')), '클라우드 → Claude, 코드에서 → Code에서');
  assert.ok(fixSummary([{ from: 'x'.repeat(200), to: 'y' }]).length <= 80);
  assert.ok(voiceEdit);
});

test('맞는 이름 칸: 이름 수는 줄·쉼표로 나눠 같은 이름을 한 번 센다. 상한은 백엔드와 같다', () => {
  assert.equal(namesCount('Soniox\n tailscale , Soniox,,\n'), 2);
  assert.equal(namesCount(''), 0);
  assert.equal(NAMES_MAX, 600);
});

test('추정 금액 글: 0, 1센트 아래 네 자리, 그 위 두 자리, 모르면 ?', () => {
  assert.equal(fmtUsd(0), '$0');
  assert.equal(fmtUsd(0.00012), '$0.0001');
  assert.equal(fmtUsd(0.00001), '$<0.0001');
  assert.equal(fmtUsd(0.0345), '$0.03');
  assert.equal(fmtUsd(1.5), '$1.50');
  assert.equal(fmtUsd(null), '$?');
});
