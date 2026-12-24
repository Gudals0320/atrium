// k13 단위 시험: OSC 8 file: 링크를 이 PC 경로로 풀기(lib/links.js fileUrlPath)와 터미널 링크 연결(term-links.js).
// P283 불변식: PC 그냥 누르기는 열지 않고 Ctrl+누르기(경로는 가운데 누르기도)만 연다, 글 고르기보다 먼저 잡은 누르기만 멈춘다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileUrlPath, linkTarget, opensOnClick } from '../src/renderer/lib/links.js';
import { pathOpensOnClick } from '../src/renderer/lib/paths.js';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');

test('file: 주소 → 이 PC 경로(한글·빈칸·퍼센트 인코딩)', () => {
  assert.equal(fileUrlPath('file:///C:/Workspace/t/프로젝트/2차발표-new/3d-viewer/사용법.txt'), 'C:\\Workspace\\t\\프로젝트\\2차발표-new\\3d-viewer\\사용법.txt');
  assert.equal(fileUrlPath('file:///c:/a%20b/%ED%94%84%EB%A1%9C.txt'), 'C:\\a b\\프로.txt');
  assert.equal(fileUrlPath('file:///D:/my folder/x.md'), 'D:\\my folder\\x.md');
  assert.equal(fileUrlPath('file://localhost/C:/x'), 'C:\\x');
  assert.equal(fileUrlPath('file:///C:'), 'C:\\');
});

test('이 PC 경로로 못 푸는 file: 주소는 null(예전 알림)', () => {
  for (const raw of ['file:///home/u/a.txt', 'file://server/share/a.txt', 'file:///C:/W/프\uFFFD', 'https://example.com/a', 'file:///C:/%E0%A4%A', '', null]) assert.equal(fileUrlPath(raw), null, String(raw));
  assert.equal(linkTarget('file:///C:/a').href, null); // http(s) 여는 길로는 여전히 안 연다
});

test('P283 불변식: PC 그냥 누르기는 열지 않고 Ctrl+누르기만, 경로는 가운데 누르기로 보이기, 손가락은 경로를 열지 않는다', () => {
  assert.equal(opensOnClick({ ctrlKey: false, metaKey: false }, 'mouse'), false);
  assert.equal(opensOnClick({ ctrlKey: true }, 'mouse'), true);
  assert.equal(pathOpensOnClick({ button: 0 }, 'mouse'), null);
  assert.equal(pathOpensOnClick({ button: 0, ctrlKey: true }, 'mouse'), 'open');
  assert.equal(pathOpensOnClick({ button: 1 }, 'mouse'), 'reveal');
  assert.equal(pathOpensOnClick({ button: 0, ctrlKey: true }, 'touch'), null);
});

test('연결: file: OSC 8은 PC 창에서 경로 규칙과 path-open, 원격 기계는 알림, 웹은 예전 길', () => {
  const src = read('src/renderer/term-links.js');
  assert.match(src, /activate: \(e, text, range\) => \(canPaths\(\) && isFileUrl\(text\) \? activateFileUrl\(e, text\) : activate\(e, oscUrl\(text, range\), 'osc8'\)\)/);
  assert.match(src, /const pathRule = cur\.link && \(cur\.link\.mtPath \|\| \(canPaths\(\) && isFileUrl\(cur\.link\.text\)\)\)/);
  assert.match(src, /const opens = pathRule \? !!pathOpensOnClick\(e, pointerType\) : e\.button === 0 && opensOnClick\(e, pointerType\)/);
  assert.match(src, /if \(!opens\) return;\s*e\.stopImmediatePropagation\(\); e\.preventDefault\(\);/); // 여는 누르기만 고르기를 멈춘다
  const fn = src.slice(src.indexOf('const activateFileUrl'), src.indexOf('// 줄 y의 경로 링크'));
  assert.match(fn, /if \(!pathOpensOnClick\(e, pointerType\)\) return;/);
  assert.match(fn, /if \(remote\(\)\) \{[^}]*toast\(t\('pathLink\.remote'\)\)/);
  assert.match(fn, /activatePath\(e, abs, 'osc8'\)/);
  assert.match(read('src/renderer/TerminalView.jsx'), /attachTermLinks\(term, host, \{ log: .*pathBases, isRemote \}\)/);
  for (const l of ['ko', 'en']) assert.ok(/pathLink: \{[\s\S]*?remote: '/.test(read(`src/renderer/locales/${l}.js`)), l);
});
