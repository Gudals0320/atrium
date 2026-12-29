// P280 단위 시험: 휴대폰 입력 칸의 안내 글은 이름 없는 짧은 고정 글이고 한 줄로 말줄임한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');

test('휴대폰 입력 칸 안내 글: 이름 없는 짧은 고정 글(ko·en), 한 줄 말줄임 CSS', () => {
  for (const d of [en, ko]) {
    for (const v of [d.phone.inputAgent, d.phoneBoard.fullType, d.cmdHead.phoneSteerOn]) { assert.ok(!/\{name\}/.test(v), v); assert.ok(v.length <= 16, v); }
  }
  assert.equal(ko.phone.inputAgent, '메시지'); assert.equal(ko.cmdHead.phoneSteerOn, '지금 일에 넣기'); assert.equal(ko.phoneBoard.fullType, '입력');
  assert.equal(en.phone.inputAgent, 'Message'); assert.equal(en.cmdHead.phoneSteerOn, 'Into this turn'); assert.equal(en.phoneBoard.fullType, 'Type');
  const ph = fs.readFileSync(path.join(SRC, 'Phone.jsx'), 'utf8'), pf = fs.readFileSync(path.join(SRC, 'PhoneFull.jsx'), 'utf8');
  assert.match(ph, /t\('phone\.inputAgent'\)/); assert.match(pf, /t\('phoneBoard\.fullType'\)/);
  assert.ok(!/placeholder=\{t\([^)]*name:/.test(ph + pf), '안내 글에 이름을 끼우지 않는다');
  const css = fs.readFileSync(path.join(SRC, 'phone.css'), 'utf8');
  assert.match(css, /\.mt-ph-input textarea::placeholder, \.mt-full-line textarea::placeholder \{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/);
});
