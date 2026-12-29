// P347 단위 시험: 화면 정리.
// 1) Hermes 사용량(설정 줄·사전·Codex 칸 합침)을 걷었다, 2) 변경 내역(명령 줄 위 알약, 위 오른쪽 단추, 복귀 요약 창)을 걷었다,
// 3) 연결 알약은 누르지 않는 점이고 끊겼을 때만 글이 붙는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';
import { navOf } from '../src/renderer/lib/settings-nav.js';
import { STATUS_PILLS } from '../src/renderer/lib/top-pills.js';
import * as attention from '../src/renderer/lib/attention.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const css = () => read('styles.css');

test('1) Hermes 사용량: 설정 줄·찾기 항목·사전 열쇠가 없다', () => {
  const nav = JSON.stringify(navOf ? navOf() : null) + read('lib/settings-nav.js');
  assert.doesNotMatch(nav, /usageHermes/);
  assert.doesNotMatch(read('Settings.jsx'), /usageHermes|usage-hermes-setting|hermesName/);
  for (const d of [ko, en]) {
    for (const k of ['hermesName', 'hermesHint', 'hermesSetOn', 'hermesSetOff', 'mergedWith']) assert.equal(k in d.usageProbe, false, k);
    assert.doesNotMatch(d.usageProbe.hint, /Hermes/);
  }
  assert.doesNotMatch(read('Usage.jsx'), /mergedInto|usage-merged|hermesProvider/);
});

test('2) 변경 내역: 명령 줄 위 알약·위 오른쪽 단추·복귀 요약 창과 그 사전·아이콘이 없다', () => {
  const chrome = read('Chrome.jsx');
  assert.doesNotMatch(chrome, /chip-changes|data-action="changes"|showChanges|top\.changes|chips\.changes/);
  assert.equal(fs.existsSync(path.join(R, 'ReturnSummary.jsx')), false);
  assert.doesNotMatch(read('main.jsx'), /ReturnSummary/);
  assert.doesNotMatch(read('store.js'), /boardSeenAt|showChanges/);
  assert.ok(!STATUS_PILLS.includes('changes'));
  for (const k of ['awayLongEnough', 'DEFAULT_AWAY_MS', 'CHANGE_LABEL']) assert.equal(k in attention, false, k);
  for (const d of [ko, en]) {
    for (const k of ['returnSummary', 'change', 'changeSys']) assert.equal(k in d, false, k);
    assert.equal('changes' in d.top, false); assert.equal('changes' in d.chips, false); assert.equal('changesTitle' in d.chips, false);
  }
  assert.doesNotMatch(css(), /\.mt-return[ -{]/);
  assert.doesNotMatch(read('phone.css'), /data-action=changes/);
  assert.doesNotMatch(read('lib/icons.jsx'), /\bhistory:/);
});

test('3) 연결 알약: 이어졌으면 점만, 끊겼으면 까닭 글. 단추가 아니고 읽는 이름이 있다', () => {
  const c = read('Chrome.jsx');
  const conn = c.slice(c.indexOf('function ConnPill('), c.indexOf('function ResourcePill('));
  const pill = conn.slice(conn.indexOf('<span className={`mt-cp conn'), conn.indexOf("{conn === 'open' && term.connected === false"));
  assert.match(pill, /data-role="conn" role="img" title=\{title\} aria-label=\{title\}/);
  assert.match(pill, /className=\{`mt-dot \$\{ok \? 'ok' : 'bad'\}`\}/);
  assert.match(pill, /\{badText \? <span className="mt-conn-state" data-role="conn-state">\{badText\}<\/span> : null\}/);
  assert.doesNotMatch(pill, /<button|onClick/);
  assert.doesNotMatch(conn, /dot-only/); assert.doesNotMatch(css(), /dot-only/);
  // 좁은 창 접기는 .dim 글만 숨긴다: 끊긴 까닭은 남는다
  assert.match(css(), /\.mt-cluster\.tr\.compact \.mt-cp \.dim \{ display: none; \}/);
  assert.doesNotMatch(pill, /className="[^"]*\bdim\b/);
});
