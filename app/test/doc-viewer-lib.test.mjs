// 원격 웹·휴대폰 전달 문서 바로 보기(lib/doc-viewer.js + 사전 + statPaths·ReadView·DocViewer·web·MobileSession 회귀) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { docKindOf, docExtOf, docBaseName, webFileUrl, openDocViewer, closeDocViewer, getDocViewer, subscribeDocViewer } from '../src/renderer/lib/doc-viewer.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = 'data:text/javascript,' + encodeURIComponent('export const toast = () => {}; export const getState = () => ({}); export const subscribe = () => () => {};');
registerHooks({ resolve: (spec, ctx, next) => (spec === './store.js' && /renderer\/(term-links|open-link)\.js$/.test(ctx.parentURL || '') ? { url: STORE, shortCircuit: true } : next(spec, ctx)) });

const { statPaths } = await import('../src/renderer/term-links.js');

test('doc-viewer: 확장자별 보기 종류(markdown·text·image·tab·null)와 URL 생성', () => {
  assert.equal(docKindOf('C:\\repo\\report.md'), 'markdown');
  assert.equal(docKindOf('/a/b/README.MARKDOWN'), 'markdown');
  assert.equal(docKindOf('C:\\repo\\out.txt'), 'text');
  assert.equal(docKindOf('C:\\repo\\data.json'), 'text');
  assert.equal(docKindOf('C:\\repo\\fig.png'), 'image');
  assert.equal(docKindOf('C:\\repo\\diagram.svg'), 'image');
  assert.equal(docKindOf('C:\\repo\\paper.pdf'), 'tab');
  assert.equal(docKindOf('C:\\repo\\preview.html'), 'tab');
  assert.equal(docKindOf('C:\\repo\\run.exe'), null);
  assert.equal(docKindOf('C:\\repo\\index.js'), null);
  assert.equal(docExtOf('C:\\repo\\.env'), '');
  assert.equal(docBaseName('C:\\repo\\docs\\요약.md'), '요약.md');
  assert.equal(webFileUrl('C:/a b/요약.pdf'), '/web/file?path=C%3A%2Fa%20b%2F%EC%9A%94%EC%95%BD.pdf');
  assert.equal(webFileUrl('C:/a/b.md', { download: true }), '/web/file?path=C%3A%2Fa%2Fb.md&download=1');
});

test('doc-viewer: 열기·닫기·구독 상태 전이와 두 사전(ko·en) 문구', () => {
  closeDocViewer();
  let calls = 0;
  const off = subscribeDocViewer(() => { calls++; });
  assert.equal(getDocViewer(), null);
  openDocViewer('C:/repo/a.md');
  assert.equal(getDocViewer(), 'C:/repo/a.md');
  assert.equal(calls, 1);
  closeDocViewer();
  assert.equal(getDocViewer(), null);
  assert.equal(calls, 2);
  off();
  for (const dict of [ko, en]) {
    assert.ok(dict.docViewer && dict.docViewer.newTab && dict.docViewer.download && dict.docViewer.close && dict.docViewer.loading && dict.docViewer.failed);
  }
});

test('statPaths: 같은 틱 요청을 마이크로태스크로 묶고 in-flight 중복을 제거한다', async () => {
  const prevWin = globalThis.window;
  const reqs = [];
  let releaseSlow = null;
  globalThis.window = {
    mt: {
      web: true,
      pathStat: async (list) => {
        reqs.push([...list]);
        if (list.includes('C:/fly/slow.md')) {
          await new Promise((res) => { releaseSlow = res; });
        }
        return list.map(() => 'file');
      },
      pathOpen: async () => ({ ok: true }),
    },
  };
  try {
    // 1) 같은 틱의 두 호출은 중복 경로를 합쳐 pathStat 1회로 묶는다
    const [k1, k2] = await Promise.all([
      statPaths(['C:/batch/a.md', 'C:/batch/b.txt']),
      statPaths(['C:/batch/b.txt', 'C:/batch/c.pdf']),
    ]);
    assert.equal(reqs.length, 1);
    assert.deepEqual(reqs[0], ['C:/batch/a.md', 'C:/batch/b.txt', 'C:/batch/c.pdf']);
    assert.equal(k1('C:/batch/a.md'), 'file');
    assert.equal(k2('C:/batch/c.pdf'), 'file');

    // 2) 진행 중(in-flight)인 경로를 다음 틱에 다시 물어도 중복 요청을 보내지 않는다
    reqs.length = 0;
    const p1 = statPaths(['C:/fly/slow.md']);
    await Promise.resolve(); // flushStatBatch 시작 대기
    assert.equal(reqs.length, 1);
    const p2 = statPaths(['C:/fly/slow.md']);
    await Promise.resolve();
    assert.equal(reqs.length, 1, 'in-flight 경로는 재요청하지 않는다');
    releaseSlow();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1('C:/fly/slow.md'), 'file');
    assert.equal(r2('C:/fly/slow.md'), 'file');

    // 3) pathStat이 실패(reject)해도 in-flight가 누수되지 않고 null로 마무리된다
    globalThis.window.mt.pathStat = async () => { throw new Error('boom'); };
    const kErr = await statPaths(['C:/fly/err.md']);
    assert.equal(kErr('C:/fly/err.md'), null);
  } finally {
    globalThis.window = prevWin;
  }
});

test('statPaths: 웹 모드에서는 docKindOf가 참인 후보만 /web/file-stat으로 보낸다', async () => {
  const prevWin = globalThis.window;
  const reqs = [];
  globalThis.window = {
    mt: {
      web: true,
      pathStat: async (list) => { reqs.push([...list]); return list.map(() => 'file'); },
      pathOpen: async () => ({ ok: true }),
    },
  };
  try {
    const kWeb = await statPaths(['C:/web/app.js', 'C:/web/style.css', 'C:/web/folder', 'C:/web/readme.md', 'C:/web/paper.pdf']);
    assert.equal(reqs.length, 1);
    assert.deepEqual(reqs[0], ['C:/web/readme.md', 'C:/web/paper.pdf']);
    assert.equal(kWeb('C:/web/app.js'), null);
    assert.equal(kWeb('C:/web/readme.md'), 'file');
    assert.equal(kWeb('C:/web/paper.pdf'), 'file');

    // 전달 문서가 하나도 없으면 서버 요청 자체를 보내지 않는다
    reqs.length = 0;
    const kNone = await statPaths(['C:/web/only.js', 'C:/web/only.css', 'C:/web/only-dir']);
    assert.equal(reqs.length, 0);
    assert.equal(kNone('C:/web/only.js'), null);

    // PC(비웹) 모드에서는 .js 같은 일반 파일도 그대로 pathStat으로 보낸다
    globalThis.window.mt.web = false;
    reqs.length = 0;
    const kPc = await statPaths(['C:/pc/app.js']);
    assert.equal(reqs.length, 1);
    assert.deepEqual(reqs[0], ['C:/pc/app.js']);
    assert.equal(kPc('C:/pc/app.js'), 'file');
  } finally {
    globalThis.window = prevWin;
  }
});

test('회귀 계약: web.js 새 탭 열기·iOS PWA, ReadView info.cwd, DocViewer rv-ans, MobileSession turnAt', () => {
  const webJs = fs.readFileSync(path.join(ROOT, 'src/renderer/web.js'), 'utf8');
  assert.ok(!/const\s+\w+\s*=\s*window\.open\([^)]*noopener[^)]*\);\s*return\s+Promise\.resolve\(\w+\s*\?/.test(webJs), 'noopener window.open null 반환으로 popup_blocked 오판 금지');
  assert.match(webJs, /rel\s*=\s*['"]noopener noreferrer['"]/);
  assert.match(webJs, /isIOS\(\)\s*&&\s*isStandalone\(\)/);

  const readView = fs.readFileSync(path.join(ROOT, 'src/renderer/ReadView.jsx'), 'utf8');
  assert.match(readView, /read\.v\.info\s*&&\s*read\.v\.info\.cwd/, 'ReadView dirs에 read.v.info.cwd 포함');
  assert.match(readView, /dirs\.split\('\|'\)\.filter\(Boolean\)/, 'ReadView bases 빈 문자열 필터링');

  const docViewer = fs.readFileSync(path.join(ROOT, 'src/renderer/DocViewer.jsx'), 'utf8');
  assert.match(docViewer, /className="rv-ans\b/, 'DocViewer 본문에 rv-ans 클래스 적용');
  assert.match(docViewer, /import\s+['"]\.\/read\.css['"]/, 'DocViewer에서 read.css 로드');
  assert.match(docViewer, /kind === 'tab'/, 'DocViewer iOS PWA용 tab(iframe) 보기 지원');

  const readCss = fs.readFileSync(path.join(ROOT, 'src/renderer/read.css'), 'utf8');
  assert.match(readCss, /\.mt-doc-body\b/);
  assert.match(readCss, /\.rv-ans\s+\.mt-md-code-wrap\b/);
  assert.match(readCss, /\.rv-ans\s+\.mt-md-copy\b/);

  const mobileSession = fs.readFileSync(path.join(ROOT, 'src/renderer/MobileSession.jsx'), 'utf8');
  assert.match(mobileSession, /turnAt\s*=\s*s\.turnAt\s*\|\|\s*\(s\.turn\s*&&\s*s\.turn\.startedAt\)\s*\|\|\s*0/);
});
