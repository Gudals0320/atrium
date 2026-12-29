// P206 단위 시험: 터미널 힌트 지우기(lib/term-hint.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeHint, hintNext, hintText, INPUT_FAIL_MS, FLASH_MS } from '../src/renderer/lib/term-hint.js';
import { translate, errText } from '../src/renderer/lib/i18n.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');

const fail = () => makeHint('inputFail', 'terminal.inputFail', { err: { code: 'X', message: 'Not connected to the backend' } });

test('입력 실패 힌트: 다음 입력이 성공하면 지운다', () => {
  const h = hintNext(null, { type: 'show', hint: fail() });
  assert.equal(h.kind, 'inputFail');
  assert.equal(hintNext(h, { type: 'input-ok' }), null);
});

test('입력 실패 힌트: 다시 연결되면 지운다', () => {
  const h = hintNext(null, { type: 'show', hint: fail() });
  assert.equal(hintNext(h, { type: 'connected' }), null);
});

test('입력 실패 힌트: 아무 일 없어도 정한 시간 뒤 사라진다(제 id의 타이머만)', () => {
  const h = fail();
  assert.equal(h.ms, INPUT_FAIL_MS);
  assert.ok(INPUT_FAIL_MS > 0 && INPUT_FAIL_MS <= 15000);
  assert.equal(hintNext(h, { type: 'expire', id: h.id }), null);
  const h2 = fail();
  assert.equal(hintNext(h2, { type: 'expire', id: h.id }), h2, '옛 힌트의 늦은 타이머는 새 힌트를 지우지 않는다');
});

test('짧은 알림(복사됨)은 입력 성공·다시 연결로 지우지 않고 제 시간에 사라진다', () => {
  const f = makeHint('flash', 'terminal.copied');
  assert.equal(f.ms, FLASH_MS);
  assert.equal(hintNext(f, { type: 'input-ok' }), f);
  assert.equal(hintNext(f, { type: 'connected' }), f);
  assert.equal(hintNext(f, { type: 'expire', id: f.id }), null);
});

test('힌트 글은 그릴 때 번역해 지금 언어를 따른다', () => {
  const h = fail();
  const en = hintText(h, (k, v) => translate('en', k, v), errText);
  const ko = hintText(h, (k, v) => translate('ko', k, v), errText);
  assert.match(en, /^Input failed: /);
  assert.match(ko, /^터미널에 입력을 보내지 못했습니다: /);
  assert.equal(hintText(makeHint('flash', 'upload.done', { vars: { n: 2 } }), (k, v) => translate('en', k, v), errText), translate('en', 'upload.done', { n: 2 }));
  assert.equal(hintText(null, () => 'x', errText), '');
});

test('TerminalView는 힌트를 열쇠로 두고 다시 연결·입력 성공·시간으로 지운다', () => {
  const src = fs.readFileSync(path.join(SRC, 'TerminalView.jsx'), 'utf8');
  assert.ok(!/setHint\(t\(/.test(src), '번역한 글을 상태에 두지 않는다');
  assert.ok(src.includes("hintEv({ type: 'input-ok' })"));
  assert.ok(src.includes("hintEv({ type: 'connected' })"));
  assert.ok(src.includes("hintEv({ type: 'expire', id: hint.id })"));
  assert.ok(src.includes('hintText(hint, t, errText)'));
});
