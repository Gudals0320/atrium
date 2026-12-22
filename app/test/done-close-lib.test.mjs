// done-autoclose 창 단위 시험: 설정 › 절전의 세 번째 칸(끝난 하위 세션 닫기), 설정 찾기, 두 사전
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';
import { setLanguage, t } from '../src/renderer/lib/i18n.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');

test('두 사전: doneClose 키가 같고 비지 않으며 분 자리가 있다', () => {
  const keys = ['afterLabel', 'afterHint', 'afterNote', 'afterSet', 'afterOff'];
  for (const d of [en, ko]) {
    assert.deepEqual(Object.keys(d.doneClose).sort(), [...keys].sort());
    for (const k of keys) assert.ok(d.doneClose[k].trim(), k);
    for (const k of ['afterHint', 'afterSet']) assert.match(d.doneClose[k], /\{n\}/);
    assert.match(d.doneClose.afterNote, /--keep/);
  }
  setLanguage('ko'); assert.equal(t('doneClose.afterSet', { n: 10 }), '끝난 하위 세션을 10분 뒤에 종료합니다.');
  setLanguage('en'); assert.equal(t('doneClose.afterSet', { n: 10 }), 'Finished sub-sessions close after 10 minutes');
});

test('설정 › 절전: 절전 두 칸 다음에 닫기 칸이 오고 설정 찾기에도 나온다', () => {
  const s = read('Settings.jsx');
  const at = ['sleepAfterMin', 'sessionSleepAfterMin', 'doneCloseAfterMin'].map((k) => s.indexOf('k="' + k + '"'));
  assert.ok(at.every((i) => i > 0)); assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(s, /settings\.doneCloseAfterMin != null &&/, '이 설정을 모르는 옛 백엔드에서는 보이지 않는다');
  assert.match(read('lib/settings-nav.js'), /id: 'doneCloseAfterMin', page: 'sleep'/);
});
