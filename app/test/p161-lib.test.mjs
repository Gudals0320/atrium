// P161 단위 시험: .mt-ln-*은 설정 런처·새 세션 대화상자만 쓴다. 다른 화면이 같은 이름을 쓰면 그 규칙이 런처 목록 줄에 걸려 글이 한 자리에 포개진다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const css = read('styles.css');
const SETTINGS = ['Launchers.jsx', 'SpawnDialog.jsx']; // P255: 연결 칸(Connections.jsx)은 걷어 냈다

test('styles.css의 .mt-ln 규칙은 모두 설정 쪽 클래스만 가리킨다', () => {
  // 설정 파일들이 실제로 쓰는 mt-ln 클래스
  const used = new Set();
  for (const f of [...SETTINGS, 'Phone.jsx', 'PhoneLaunch.jsx'].filter((f) => fs.existsSync(path.join(R, f)))) for (const m of read(f).matchAll(/mt-ln(-[a-z-]+)?/g)) used.add(m[0]);
  for (const m of css.matchAll(/\.(mt-ln(?:-[a-z-]+)?)/g)) assert.ok(used.has(m[1]), `쓰는 곳이 없는 이름: .${m[1]}`);
  // 런처 줄은 제자리에 흐른다(포개지지 않는다)
  for (const m of css.matchAll(/^([^{]*\.mt-ln-row[^{]*)\{([^}]*)\}/gm)) assert.ok(!/position:\s*absolute/.test(m[2]), m[0]);
  for (const m of css.matchAll(/^\.mt-ln \{([^}]*)\}/gm)) assert.ok(!/--ln-|color:/.test(m[1]), m[0]);
});

test('P255: 연결 칸과 그 빈 상태 글은 없다', () => {
  assert.equal(fs.existsSync(path.join(R, 'Connections.jsx')), false);
  for (const d of [en, ko]) { assert.equal(d.connEmpty, undefined); assert.equal(d.connections, undefined); assert.equal(d.launcherConn, undefined); }
  assert.ok(!/\.mt-cn[ -{]/.test(css));
});
