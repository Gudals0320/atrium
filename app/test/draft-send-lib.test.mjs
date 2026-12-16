// 입력칸 보내기 공통 규칙 단위 시험(lib/draft-send.js). 감사 창 02(Enter 키 반복 중복 요청), 03(늦은 응답이 다음 초안을 지움), 16(조합 중 Ctrl+Enter)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendKey, newDraftGate, noteEdit, enterSend, sendMark, leaveSend } from '../src/renderer/lib/draft-send.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => fs.readFileSync(path.join(here, '../src/renderer', p), 'utf8');
const key = (o) => ({ key: 'Enter', repeat: false, isComposing: false, keyCode: 13, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...o });

test('창 02: Enter를 누르고 있어 생긴 반복 keydown은 보내지 않고 기본 동작만 막는다', () => {
  assert.equal(sendKey(key()), 'send');
  assert.equal(sendKey(key({ repeat: true })), 'hold');
  assert.equal(sendKey(key({ repeat: true, ctrlKey: true })), 'hold');
  assert.equal(sendKey(key({ shiftKey: true })), null); // 줄바꿈
  assert.equal(sendKey(key({ key: 'a' })), null);
});

test('창 16: 한글 조합 중에는 Enter·Ctrl+Enter·Meta+Enter 모두 보내지 않는다', () => {
  for (const mode of ['enter', 'ctrl']) {
    assert.equal(sendKey(key({ isComposing: true }), { mode }), null);
    assert.equal(sendKey(key({ isComposing: true, ctrlKey: true }), { mode }), null);
    assert.equal(sendKey(key({ isComposing: true, metaKey: true }), { mode }), null);
    assert.equal(sendKey(key({ keyCode: 229, ctrlKey: true }), { mode }), null);
  }
  // 휴대폰(ctrl 모드): 그냥 Enter는 줄바꿈, Ctrl·Meta+Enter는 보내기
  assert.equal(sendKey(key(), { mode: 'ctrl' }), null);
  assert.equal(sendKey(key({ ctrlKey: true }), { mode: 'ctrl' }), 'send');
  assert.equal(sendKey(key({ metaKey: true }), { mode: 'ctrl' }), 'send');
});

test('창 02: 보내는 중에는 두 번째 보내기가 들어가지 않는다(응답 뒤에는 다시 된다)', () => {
  const g = newDraftGate();
  assert.equal(enterSend(g), true);
  assert.equal(enterSend(g), false);
  leaveSend(g, sendMark(g), true);
  assert.equal(enterSend(g), true);
  leaveSend(g, sendMark(g), false);
  assert.equal(enterSend(g), true); // 실패해도 풀린다
});

test('창 03: 응답을 기다리는 사이 고친 글은 성공 처리가 지우지 않는다', () => {
  const g = newDraftGate();
  noteEdit(g); // "@demo first"
  enterSend(g);
  const mark = sendMark(g);
  noteEdit(g); // 응답 전에 "@demo two"로 고침
  assert.equal(leaveSend(g, mark, true), false);
  const g2 = newDraftGate();
  enterSend(g2);
  assert.equal(leaveSend(g2, sendMark(g2), true), true); // 그대로면 비운다
  enterSend(g2);
  assert.equal(leaveSend(g2, sendMark(g2), false), false); // 실패면 초안을 둔다
});

test('명령 바·휴대폰·SDK·구형 휴대폰 입력칸이 공통 규칙을 쓴다', () => {
  for (const f of ['CommandBar.jsx', 'MobileSession.jsx', 'SdkView.jsx', 'Phone.jsx']) {
    const s = src(f);
    assert.match(s, /from '\.\/lib\/draft-send\.js'/, f);
    assert.match(s, /leaveSend\(/, f + ': 성공 처리는 편집 번호를 본다');
    assert.match(s, /enterSend\(/, f + ': 보내는 중 잠금');
    assert.doesNotMatch(s, /e\.key === 'Enter' && \(e\.ctrlKey \|\| e\.metaKey\)\) \{ e\.preventDefault\(\); send\(\)/, f + ': 조합 확인 없는 Ctrl+Enter 보내기');
  }
});

test('창 04: 휴대폰 세션 화면이 보내지 않은 글을 쥔다(바로 치기로 입력 줄이 내려가도 남고, 다시 불러오기 저장도 세션 화면이 한다)', () => {
  const s = src('MobileSession.jsx');
  const screen = s.slice(s.indexOf('export function SessionScreen'), s.indexOf('function PhoneScheds'));
  const row = s.slice(s.indexOf('function InputRow'));
  assert.match(screen, /useState\(\(\) => takeSavedDraft\(id\)/);
  assert.match(screen, /setDraftSource\(/);
  assert.match(screen, /<InputRow s=\{s\} text=\{draft\} setText=\{setDraft\} gate=\{gate\.current\} \/>/);
  assert.doesNotMatch(row, /useState\(\(\) => takeSavedDraft/, 'InputRow가 글을 쥐면 내려갈 때 사라진다');
  assert.doesNotMatch(row, /setDraftSource\(/);
});
