// P442: 슬래시 명령 확인과 창 대기의 전달 상태 글(창·명령 바·휴대폰이 같은 deliveryText를 쓴다)
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText } from '../src/renderer/lib/labels.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('P442 명령 확인 까닭(command·command_dialog·command_unseen)과 창 대기(dialog_open)는 사전 글로 보인다', () => {
  for (const [reason, key] of [['command', 'command'], ['command_dialog', 'commandDialog'], ['command_unseen', 'commandUnseen'], ['dialog_open', 'dialogOpen']]) {
    const s = deliveryText({ status: reason === 'dialog_open' ? 'queued' : reason === 'command_unseen' ? 'unconfirmed' : 'confirmed', reason });
    assert.ok(ko.p442[key] && en.p442[key], key);
    assert.ok(s.includes(en.p442[key]) || s.includes(ko.p442[key]), `${reason}: 사전 글로 보인다 (${s})`);
  }
  assert.match(en.p442.dialogOpen, /Esc/); assert.match(ko.p442.dialogOpen, /Esc/);
});
