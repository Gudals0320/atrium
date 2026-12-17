// remote-box: 위 세션을 따라 이 PC 상자로 옮겨 온 원격 노드의 소속 출처 한 줄(기계 칩·원격 폴더는 그대로)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { followLine, machineBadge } from '../src/renderer/lib/machines.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const fill = (dict) => (k, v = {}) => k.split('.').reduce((o, p) => (o ? o[p] : undefined), dict).replace(/\{(\w+)\}/g, (_, n) => String(v[n] ?? ''));

test('remote-box 출처 한 줄: 위 이름·원격 폴더 이름, 툴팁 판정 경로(원격 칸은 기계 이름), 따라오지 않은 노드는 없음', () => {
  const s = { name: 'r', machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/work', follow: { up: 'head', folder: 'work', path: [{ name: 'a', via: 'parent', machine: 'box-1' }, { name: 'head', via: 'role' }] } } };
  const t = fill(ko);
  const f = followLine(s, t);
  assert.equal(f.up, 'head');
  assert.equal(t('remoteBox.follow', f), '↑ head 따라옴 · 폴더 work');
  assert.equal(f.path, '@r → @a (원격 box-1, 일 부모) → @head (역할 연결)');
  assert.equal(followLine({ name: 'x', machine: { name: 'box-1' } }, t), null);
  assert.equal(followLine({ name: 'x', machine: null }, t), null);
  assert.equal(machineBadge(s).cwd, 'box-1:~/work', '기계 칩의 원격 폴더는 그대로');
  assert.equal(fill(en)('remoteBox.follow', f), '↑ follows head · folder work');
  const sn = fs.readFileSync(new URL('../src/renderer/SessionNode.jsx', import.meta.url), 'utf8');
  assert.match(sn, /<FollowLine s=\{s\} \/>/);
  assert.match(sn, /data-role="box-follow"/);
});
