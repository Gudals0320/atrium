// P427: 입력 칸의 쓰던 글을 판이 정확히 몰라 비키지 않고 기다리는 전달의 창 쪽 글(사전 두 벌)
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText } from '../src/renderer/lib/labels.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';
const inAny = (s, k) => s.includes(k(ko)) || s.includes(k(en));

test('P427 전달 줄: 쓰던 글 때문에 기다리는 전달은 까닭(inexact면 정확히 몰라 기다림)을 보인다. 그 밖은 옛 글', () => {
  const x = deliveryText({ status: 'queued', reason: 'draft', draftWhy: 'inexact', kind: 'omo' });
  assert.ok(inAny(x, (d) => d.p427.draftInexact), x);
  const old = deliveryText({ status: 'queued', reason: 'draft' });
  assert.ok(inAny(old, (d) => d.typeNow.draft) && !inAny(old, (d) => d.p427.draftInexact), old);
  const held = deliveryText({ status: 'confirmed', reason: 'draft_held', kind: 'omo' });
  assert.ok(inAny(held, (d) => d.draftAside.held), '되돌리지 못한 글은 판 기록에 있다고 보인다: ' + held);
});

test('P427 사전: ko·en 열쇠가 같다', () => {
  assert.deepEqual(Object.keys(ko.p427).sort(), Object.keys(en.p427).sort());
  for (const d of [ko, en]) assert.ok(d.p427.draftInexact);
});
