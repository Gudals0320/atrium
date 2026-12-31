// P393 단위 시험: 터미널 글 속 파일·폴더 경로(lib/paths.js)와 창 main의 여는 곳(main/path-open.mjs).
// - 경로 꼴 찾기: 절대·Git Bash 꼴·집 폴더·상대·확장자 붙은 이름, 줄·열 꼬리·문장 부호·괄호·따옴표 떼기, 빈칸 든 따옴표 경로, 감싼 줄, http 주소와 겹치지 않음
// - 상대 경로 풀기(지금 폴더 → 작업 폴더 → git 뿌리), 정리(. ..)
// - 막는 확장자: 실행 꼴은 늘 보이기만, 스크립트는 연결 프로그램이 실행기면 보이기만(가짜 연결 찾기)
// - 누르기 규칙 한 곳(Ctrl+왼쪽 = 열기, 가운데 = 보이기, 손가락·펜 = 없음), 휴대폰·원격 창은 경로를 보지 않음
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { findPaths, cellPaths, absCandidates, normWin, looksLikePath, pathOpensOnClick, openPlan, commandExe, extOf } from '../src/renderer/lib/paths.js';
import { findUrls } from '../src/renderer/lib/links.js';
import { makePathOpener, parseRegValue } from '../src/main/path-open.mjs';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');
// P424: 빈칸을 끼고 이은 후보(joined)는 p424-lib이 본다. 여기서는 이어 붙이지 않은 후보가 P393 그대로인지 본다
const paths = (s, skip) => findPaths(s, skip).map((c) => c.tries.filter((t) => !t.joined).map((t) => t.path));

test('경로 꼴: 절대·Git Bash·집·상대·이름, 꼬리와 문장 부호를 뗀다', () => {
  assert.deepEqual(paths('see src/app.js:12 and C:\\x\\y.txt, then /c/Users/a (12,3)'), [['src/app.js'], ['C:\\x\\y.txt'], ['/c/Users/a']]);
  assert.deepEqual(paths('C:/a/b.js:12:3 a/b.ts(4,5) x/y.md#L7-L9 ./x ../y docs/ .\\z ~/n'), [['C:/a/b.js'], ['a/b.ts'], ['x/y.md'], ['./x'], ['../y'], ['docs/'], ['.\\z'], ['~/n']]);
  assert.deepEqual(paths('(app/x.js) [b/c.md], "d/e.txt" \'f/g\' <h/i>'), [['app/x.js'], ['b/c.md'], ['d/e.txt'], ['f/g'], ['h/i']]);
  assert.deepEqual(paths('@app/src/x.js package.json. README.md!'), [['app/src/x.js'], ['package.json'], ['README.md']]);
  // 한글 조사가 붙으면 붙은 것과 뗀 것 둘 다(있는 것이 이긴다)
  assert.deepEqual(paths('src/app.js에서 보세요 문서/메모.md'), [['src/app.js에서', 'src/app.js'], ['문서/메모.md']]);
});

test('경로가 아닌 것: 수·버전·옵션·cmd /c·UNC·주소·점 파일 하나', () => {
  assert.deepEqual(paths('1/2 12:30/45 v0.2.4 -x --flag cmd /c dir \\\\srv\\share //x .env'), []);
  for (const s of ['http://a.b/c.js', 'file:///C:/x', 'mailto:a@b.c', '/etc/hosts', '\\Windows', 'C:', '']) assert.equal(looksLikePath(s), false, s);
  for (const s of ['C:\\', 'D:/x', '/c/x', '~/a', 'a/b', 'x.js']) assert.equal(looksLikePath(s), true, s);
});

test('따옴표로 묶인 빈칸 든 경로', () => {
  assert.deepEqual(paths('open "C:/Program Files/x y.txt" now'), [['C:/Program Files/x y.txt']]);
  assert.deepEqual(paths("cd 'my dir/sub folder'"), [['my dir/sub folder']]);
  assert.deepEqual(paths('say "hello world" ok'), []); // 경로 아닌 따옴표 글은 낱말로 본다(낱말도 경로가 아님)
  const [c] = findPaths('x "a b/c.txt" y');
  assert.deepEqual([c.start, c.tries[0].end], [3, 12]);
});

test('http 주소와 겹치지 않는다', () => {
  const s = 'go https://example.com/a/b.js and src/a.js';
  const skip = findUrls(s);
  assert.deepEqual(paths(s, skip), [['src/a.js']]);
  const cells = [...s].map((ch, i) => ({ ch, x: i + 1, y: 1 }));
  assert.deepEqual(cellPaths(cells).map((c) => c.tries[0].path), ['src/a.js']);
});

test('터미널 칸 → 경로 자리: 감싼 줄을 이어 찾고 넓은 글자 칸을 센다', () => {
  // 10칸: "가 C:\\ab" + 다음 줄 "c\\d.txt ." (감싼 줄)
  const row1 = [{ ch: '가', x: 1, y: 3 }, { ch: ' ', x: 3, y: 3 }, ...[...'C:\\ab'].map((ch, i) => ({ ch, x: 4 + i, y: 3 }))];
  const row2 = [...'c\\d.txt .'].map((ch, i) => ({ ch, x: 1 + i, y: 4 }));
  const [c, ...rest] = cellPaths([...row1, ...row2]);
  assert.equal(rest.length, 0);
  assert.equal(c.tries[0].path, 'C:\\abc\\d.txt');
  assert.deepEqual(c.tries[0].range, { start: { x: 4, y: 3 }, end: { x: 7, y: 4 } });
});

test('풀기: 절대·Git Bash·집·상대(바탕 차례), . 과 ..', () => {
  assert.equal(normWin('c:/a/./b/../c\\d'), 'C:\\a\\c\\d');
  assert.equal(normWin('a/b'), null);
  assert.deepEqual(absCandidates('/c/Users/x', {}), ['C:\\Users\\x']);
  assert.deepEqual(absCandidates('~/q', { home: 'C:\\H' }), ['C:\\H\\q']);
  assert.deepEqual(absCandidates('~/q', {}), []);
  assert.deepEqual(absCandidates('../x/y.js', { bases: ['C:\\a\\b', 'C:\\w', 'C:\\w', null] }), ['C:\\a\\x\\y.js', 'C:\\x\\y.js']);
  assert.deepEqual(absCandidates('src/a.js', { bases: [] }), []);
});

test('누르기 규칙 한 곳: Ctrl+왼쪽 = 열기, 가운데 = 보이기, 그냥 누르기·손가락·펜 = 없음', () => {
  assert.equal(pathOpensOnClick({ button: 0, ctrlKey: true }, 'mouse'), 'open');
  assert.equal(pathOpensOnClick({ button: 0, metaKey: true }, 'mouse'), 'open');
  assert.equal(pathOpensOnClick({ button: 0 }, 'mouse'), null);
  assert.equal(pathOpensOnClick({ button: 1 }, 'mouse'), 'reveal');
  assert.equal(pathOpensOnClick({ button: 1, ctrlKey: true }, 'mouse'), 'reveal');
  assert.equal(pathOpensOnClick({ button: 2, ctrlKey: true }, 'mouse'), null);
  assert.equal(pathOpensOnClick({ button: 0, ctrlKey: true }, 'touch'), null);
  assert.equal(pathOpensOnClick({ button: 1 }, 'pen'), null);
});

test('여는 방법: 폴더 열기, 파일 기본 앱, 가운데는 보이기, 실행 꼴은 보이기만, 스크립트는 연결 프로그램 따라', () => {
  assert.deepEqual(openPlan({ kind: 'dir', how: 'open', path: 'C:\\a' }), { act: 'openPath', blocked: false });
  assert.deepEqual(openPlan({ kind: 'dir', how: 'reveal', path: 'C:\\a' }), { act: 'showItem', blocked: false });
  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\a\\b.txt' }), { act: 'openPath', blocked: false });
  assert.deepEqual(openPlan({ kind: 'file', how: 'reveal', path: 'C:\\a\\b.exe' }), { act: 'showItem', blocked: false });
  for (const e of ['exe', 'com', 'bat', 'cmd', 'msi', 'msp', 'scr', 'pif', 'lnk', 'reg', 'cpl', 'hta', 'url', 'appref-ms', 'application', 'gadget', 'msc', 'inf', 'jar']) {
    assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\a\\x.' + e.toUpperCase(), assocExe: 'code' }), { act: 'showItem', blocked: true }, e);
  }
  for (const e of ['js', 'jse', 'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'psm1', 'psd1', 'py', 'pyw', 'sh']) {
    assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\a\\x.' + e, assocExe: 'code' }), { act: 'openPath', blocked: false }, e);
    assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\a\\x.' + e, assocExe: null }), { act: 'showItem', blocked: true }, e);
    for (const x of ['wscript', 'cscript', 'mshta', 'py', 'python', 'pythonw', 'powershell', 'pwsh', 'bash', 'sh', 'cmd', 'java', 'javaw', 'node', 'git-bash', 'wsl']) {
      assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\a\\x.' + e, assocExe: x }), { act: 'showItem', blocked: true }, e + ' ' + x);
    }
  }
  assert.equal(extOf('C:\\a.b\\c'), '');
  assert.equal(commandExe('"%SystemRoot%\\System32\\WScript.exe" "%1" %*'), 'wscript');
  assert.equal(commandExe('C:\\Windows\\py.exe "%L" %*'), 'py');
  assert.equal(commandExe('"C:\\Program Files\\Microsoft VS Code\\Code.exe" "%1"'), 'code');
  assert.equal(commandExe(''), null);
});

test('reg 값 읽기: 언어와 상관없이 형식 뒤의 값', () => {
  assert.equal(parseRegValue('\r\nHKEY_CLASSES_ROOT\\.js\r\n    (기본값)    REG_SZ    JSFile\r\n'), 'JSFile');
  assert.equal(parseRegValue('HKEY\\x\n    ProgId    REG_SZ    Applications\\Code.exe\n'), 'Applications\\Code.exe');
  assert.equal(parseRegValue('X\n    (Default)    REG_EXPAND_SZ    "%SystemRoot%\\System32\\WScript.exe" "%1" %*\n'), '"%SystemRoot%\\System32\\WScript.exe" "%1" %*');
  assert.equal(parseRegValue(''), null);
});

test('창 main 여는 곳: 있는지 보기, 절대 경로만, 실행 꼴은 보이기만, 스크립트 연결은 확장자마다 한 번 찾는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p393-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
    fs.writeFileSync(path.join(dir, 'b.js'), 'x');
    fs.writeFileSync(path.join(dir, 'c.exe'), 'x');
    fs.writeFileSync(path.join(dir, 'd.py'), 'x');
    fs.mkdirSync(path.join(dir, 'sub'));
    const calls = [];
    const assocAsked = [];
    const assoc = { js: 'code', py: 'py' };
    const op = makePathOpener({
      shell: { openPath: async (p) => { calls.push(['openPath', p]); return ''; }, showItemInFolder: (p) => calls.push(['showItem', p]) },
      lookupAssoc: async (ext) => { assocAsked.push(ext); return assoc[ext] ?? null; },
    });
    const win = (f) => path.join(dir, f);
    assert.deepEqual(await op.stat([win('a.txt'), win('sub'), win('none'), 'rel/x', '\\\\srv\\s\\x', 5, win('sub') + '\\..\\a.txt']), ['file', 'dir', null, null, null, null, 'file']);
    assert.deepEqual(await op.open({ path: win('sub'), how: 'open' }), { ok: true, did: 'openPath', blocked: false });
    assert.deepEqual(await op.open({ path: win('a.txt'), how: 'open' }), { ok: true, did: 'openPath', blocked: false });
    assert.deepEqual(await op.open({ path: win('a.txt'), how: 'reveal' }), { ok: true, did: 'showItem', blocked: false });
    assert.deepEqual(await op.open({ path: win('c.exe'), how: 'open' }), { ok: true, did: 'showItem', blocked: true });
    assert.deepEqual(await op.open({ path: win('b.js'), how: 'open' }), { ok: true, did: 'openPath', blocked: false });
    assert.deepEqual(await op.open({ path: win('d.py'), how: 'open' }), { ok: true, did: 'showItem', blocked: true });
    assert.deepEqual(await op.open({ path: win('b.js'), how: 'open' }), { ok: true, did: 'openPath', blocked: false });
    assert.deepEqual(assocAsked, ['js', 'py']); // 확장자마다 한 번
    assert.equal((await op.open({ path: win('none'), how: 'open' })).ok, false);
    for (const n of ['c.exe::$DATA', 'c.exe.', 'c.exe ']) assert.equal((await op.open({ path: win(n), how: 'open' })).ok, false, n); // 확장자를 숨기는 이름
    for (const n of ['x.pyz', 'x.chm', 'x.iso', 'x.msix']) assert.equal(openPlan({ kind: 'file', how: 'open', path: win(n), assocExe: null }).act, 'showItem', n);
    assert.equal((await op.open({ path: 'rel/a.txt', how: 'open' })).ok, false);
    assert.equal((await op.open({ path: win('a.txt'), how: 'run' })).ok, false);
    assert.deepEqual(calls, [['openPath', win('sub')], ['openPath', win('a.txt')], ['showItem', win('a.txt')], ['showItem', win('c.exe')], ['openPath', win('b.js')], ['showItem', win('d.py')], ['openPath', win('b.js')]]);
    // 연결 찾기가 실패하면 보이기만
    const op2 = makePathOpener({ shell: { openPath: async () => '', showItemInFolder: () => {} }, lookupAssoc: async () => { throw new Error('x'); } });
    assert.deepEqual(await op2.open({ path: win('b.js'), how: 'open' }), { ok: true, did: 'showItem', blocked: true });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('연결: 창 main IPC 두 개, preload, 터미널 링크 제공자, 원격 웹·휴대폰은 전달 문서만 연다', () => {
  const main = read('src/main/main.mjs');
  assert.match(main, /boardHandle\('mt:pathStat'/); // 감사 F P1: 판 창 주 프레임에서 온 것만(nav-guard.mjs)
  assert.match(main, /boardHandle\('mt:pathOpen'/);
  const pre = read('src/main/preload.cjs');
  assert.match(pre, /pathStat: \(list\) => ipcRenderer\.invoke\('mt:pathStat', list\)/);
  assert.match(pre, /pathOpen: \(req\) => ipcRenderer\.invoke\('mt:pathOpen', req\)/);
  const tl = read('src/renderer/term-links.js');
  assert.match(tl, /pathOpensOnClick\(/);
  assert.match(tl, /canPaths/);
  assert.match(read('src/renderer/TerminalView.jsx'), /attachTermLinks\(term, host, \{ log: .*pathBases(, isRemote)? \}\)/);
  // 원격 웹·휴대폰 어댑터(web.js)는 /web/file-stat과 전달 문서 뷰어(doc-viewer)로만 연다
  assert.match(read('src/renderer/web.js'), /\/web\/file-stat/);
  assert.match(read('src/renderer/web.js'), /openDocViewer/);
  // setWindowOpenHandler(P283)는 그대로
  assert.match(main, /setWindowOpenHandler\(\(\{ url \}\) => \{ if \(\/\^https\?:\/\.test\(url\)\) shell\.openExternal\(url\); return \{ action: 'deny' \}; \}\)/);
});

test('사전: 두 언어에 경로 링크 글', async () => {
  const { default: en } = await import('../src/renderer/locales/en.js');
  const { default: ko } = await import('../src/renderer/locales/ko.js');
  for (const d of [en, ko]) {
    assert.ok(d.pathLink.hint && d.pathLink.blocked.includes('{name}') && d.pathLink.failed.includes('{name}'));
  }
});
