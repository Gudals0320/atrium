// 원격 웹·휴대폰 전달 문서 바로 보기(web-files.mjs + WebServer /web/file-stat, /web/file) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { inspectWebFile, statWebFiles, serveWebFile, inlineHtmlImages, isBlockedFile, normalizeRoots } from '../src/web-files.mjs';
import { WebServer } from '../src/web.mjs';
import { Store } from '../src/store.mjs';
import { Backend } from '../src/backend.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-web-files-'));

test('web-files: 허용 루트 안의 md·pdf·html·png는 통과하고, 루트 밖·민감 파일·비지원 확장자·디렉토리는 차단한다', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });

  const md = path.join(root, 'report.md');
  const pdf = path.join(root, 'paper.pdf');
  const html = path.join(root, 'chart.html');
  const png = path.join(root, 'fig.png');
  const svg = path.join(root, 'icon.svg');
  const envFile = path.join(root, '.env');
  const envProd = path.join(root, '.env.production');
  const pem = path.join(root, 'key.pem');
  const gitCfg = path.join(root, '.git', 'config');
  const exe = path.join(root, 'run.exe');
  const js = path.join(root, 'app.js');
  const outMd = path.join(outside, 'secret.md');
  for (const [f, c] of [[md, '# hi'], [pdf, '%PDF-1.4'], [html, '<h1>ok</h1>'], [png, 'PNG'], [svg, '<svg/>'], [envFile, 'A=1'], [envProd, 'B=2'], [pem, 'KEY'], [gitCfg, '[core]'], [exe, 'MZ'], [js, '1'], [outMd, 'no']]) {
    fs.writeFileSync(f, c);
  }

  assert.equal(inspectWebFile(md, [root]).ok, true);
  assert.equal(inspectWebFile(pdf, [root]).spec.mime, 'application/pdf');
  assert.equal(inspectWebFile(html, [root]).spec.sandbox, true);
  assert.equal(inspectWebFile(svg, [root]).spec.sandbox, true);
  assert.equal(inspectWebFile(png, [root]).spec.view, 'image');

  assert.equal(inspectWebFile(outMd, [root]).code, 'outside_workspace');
  assert.equal(inspectWebFile(envFile, [root]).ok, false);
  assert.equal(inspectWebFile(envProd, [root]).ok, false);
  assert.equal(inspectWebFile(pem, [root]).ok, false);
  assert.equal(inspectWebFile(gitCfg, [root]).ok, false);
  assert.equal(inspectWebFile(exe, [root]).code, 'unsupported_type');
  assert.equal(inspectWebFile(js, [root]).code, 'unsupported_type');
  assert.equal(inspectWebFile(root, [root]).ok, false);
  assert.equal(isBlockedFile(path.join(root, 'backend.json')), true);
  assert.equal(isBlockedFile(path.join(root, 'secrets.yaml')), true);
  assert.equal(isBlockedFile(path.join(root, '.docker', 'config.json')), true);
  assert.equal(isBlockedFile(path.join(root, '.ssh', 'id_rsa')), true);
  assert.equal(isBlockedFile(path.join(root, 'sessions', 's1.token')), true);
  assert.equal(isBlockedFile(path.join(root, 'keys', 'api.bin')), true);
  if (process.platform === 'win32') {
    assert.equal(inspectWebFile('\\\\attacker\\share\\a.md', [root]).code, 'bad_path');
    assert.equal(inspectWebFile('\\\\?\\C:\\repo\\a.md', [root]).code, 'bad_path');
    assert.equal(inspectWebFile(`${md}::$DATA`, [root]).code, 'bad_path');
  }

  const kinds = statWebFiles([md, pdf, html, png, outMd, envFile, js, root], [root]);
  assert.deepEqual(kinds, ['file', 'file', 'file', 'file', null, null, null, null]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('web-files: serveWebFile은 HTML·SVG·XML·일반 인라인에 정책별 CSP를 강제하고 download=1은 attachment로 내보낸다', async () => {
  const dir = tmp();
  const html = path.join(dir, 'preview.html');
  const svg = path.join(dir, 'icon.svg');
  const xml = path.join(dir, 'feed.xml');
  const md = path.join(dir, 'note.md');
  const pdf = path.join(dir, '요약.pdf');
  fs.writeFileSync(html, '<html><body>ok</body></html>');
  fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  fs.writeFileSync(xml, '<root xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script></root>');
  fs.writeFileSync(md, '# title');
  fs.writeFileSync(pdf, '%PDF-1.4\n');

  assert.equal(inspectWebFile(xml, [dir]).spec.sandbox, true);

  const routes = { '/html': html, '/svg': svg, '/xml': xml, '/md': md, '/pdf': pdf };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const target = routes[u.pathname] || pdf;
    const r = inspectWebFile(target, [dir]);
    serveWebFile(req, res, { ...r, download: u.searchParams.get('download') === '1' });
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const { port } = srv.address();

  const r1 = await fetch(`http://127.0.0.1:${port}/html`);
  assert.equal(r1.status, 200);
  const cspHtml = r1.headers.get('content-security-policy') || '';
  assert.equal(cspHtml, 'sandbox allow-scripts allow-forms allow-popups');
  assert.ok(!cspHtml.includes('allow-same-origin'), 'HTML sandbox에 allow-same-origin을 넣지 않는다');
  assert.equal(r1.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(await r1.text(), '<html><body>ok</body></html>');

  const rXml = await fetch(`http://127.0.0.1:${port}/xml`);
  assert.equal(rXml.status, 200);
  assert.equal(rXml.headers.get('content-security-policy'), 'sandbox');
  assert.equal(rXml.headers.get('x-content-type-options'), 'nosniff');

  const rSvg = await fetch(`http://127.0.0.1:${port}/svg`);
  assert.equal(rSvg.status, 200);
  assert.equal(rSvg.headers.get('content-security-policy'), 'sandbox');

  const rMd = await fetch(`http://127.0.0.1:${port}/md`);
  assert.equal(rMd.status, 200);
  assert.equal(rMd.headers.get('content-security-policy'), "default-src 'none'; sandbox");

  const r2 = await fetch(`http://127.0.0.1:${port}/pdf?download=1`);
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get('content-type'), 'application/pdf');
  assert.equal(r2.headers.get('content-security-policy'), "default-src 'none'; object-src 'self'");
  assert.match(r2.headers.get('content-disposition') || '', /^attachment;/);

  srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('web-files: 홈 폴더·드라이브 루트 거부, maxBytes 초과(413), 심볼릭 링크 탈출 차단', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });

  const okFile = path.join(root, 'ok.txt');
  const bigFile = path.join(root, 'big.txt');
  const secretOutside = path.join(outside, 'secret.md');
  fs.writeFileSync(okFile, 'ok');
  fs.writeFileSync(bigFile, Buffer.alloc(5 * 1024 * 1024 + 1, 0x61));
  fs.writeFileSync(secretOutside, '# secret');

  // os.homedir()과 드라이브 루트는 허용 루트에서 제외한다
  const driveRoot = path.parse(dir).root;
  const homeDir = os.homedir();
  const norm = normalizeRoots([driveRoot, homeDir, root]);
  assert.equal(norm.length, 1);
  assert.equal(inspectWebFile(okFile, [driveRoot]).code, 'outside_workspace');
  assert.equal(inspectWebFile(okFile, [homeDir]).code, 'outside_workspace');
  assert.equal(inspectWebFile(okFile, [root]).ok, true);

  // maxBytes 초과(413)
  const bigRes = inspectWebFile(bigFile, [root]);
  assert.deepEqual(bigRes, { ok: false, code: 'too_big', status: 413 });

  // 심볼릭 링크/정션 탈출 차단
  const escapeDir = path.join(root, 'escape-dir');
  fs.symlinkSync(outside, escapeDir, process.platform === 'win32' ? 'junction' : 'dir');
  const dirEsc = inspectWebFile(path.join(escapeDir, 'secret.md'), [root]);
  assert.deepEqual(dirEsc, { ok: false, code: 'outside_workspace', status: 403 });

  // 파일 심볼릭 링크도 권한이 있으면 함께 검증한다
  const escapeFile = path.join(root, 'escape.md');
  try {
    fs.symlinkSync(secretOutside, escapeFile, 'file');
    const fileEsc = inspectWebFile(escapeFile, [root]);
    assert.deepEqual(fileEsc, { ok: false, code: 'outside_workspace', status: 403 });
  } catch (e) {
    if (e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Backend.webFileRoots: worktreeRoot 전체를 넣지 않고 실제 활성 워크트리 경로만 포함한다', () => {
  const dir = tmp();
  const repo = path.join(dir, 'repo');
  const wtRoot = path.join(dir, 'all-worktrees');
  const wtActive = path.join(wtRoot, 'wt-1');
  const wtLive = path.join(wtRoot, 'wt-2');
  const localCwd = path.join(dir, 'local-session');
  for (const d of [repo, wtActive, wtLive, localCwd]) fs.mkdirSync(d, { recursive: true });

  const fake = {
    features: { settings: { get: () => ({ worktreeRoot: wtRoot }) } },
    store: {
      workspaces: () => [{ key: 'ws1', root: repo }, { key: 'box:/home/u/repo', root: '/home/u/repo' }],
      worktreeAreas: () => [{ wsKey: 'ws1', wt: 'wt-1', path: wtActive }],
    },
    worktrees: { live: (k) => (k === 'ws1' ? [{ key: 'wt-2', path: wtLive }] : []) },
    sessions: new Map([
      ['s1', { machine: null, cwd: localCwd }],
      ['s2', { machine: 'remote-box', cwd: '/home/remote/repo' }],
    ]),
  };
  const roots = Backend.prototype.webFileRoots.call(fake);
  assert.ok(roots.includes(repo));
  assert.ok(roots.includes(localCwd));
  assert.ok(roots.includes(wtActive));
  assert.ok(roots.includes(wtLive));
  assert.ok(!roots.includes(wtRoot), 'worktreeRoot 전체를 노출하지 않는다');
  assert.ok(!roots.includes('/home/remote/repo'), '원격 세션 경로는 포함하지 않는다');
  assert.ok(!roots.includes('/home/u/repo'), '원격 워크스페이스 경로는 포함하지 않는다');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('WebServer /web/file-stat·/web/file: 미인증은 401, 짝 맺은 기기는 허용 파일만 조회·열기, cross-site는 403', async () => {
  const dir = tmp();
  const dataDir = path.join(dir, 'data');
  const repo = path.join(dir, 'repo');
  const other = path.join(dir, 'other');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(other, { recursive: true });
  const md = path.join(repo, 'doc.md');
  const outside = path.join(other, 'no.md');
  fs.writeFileSync(md, '# hello');
  fs.writeFileSync(outside, '# secret');

  const store = new Store(path.join(dataDir, 'board.db'));
  const srv = http.createServer();
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const { port } = srv.address();
  const web = new WebServer({
    cfg: { port, dataDir, profile: 'dev', terminalSession: 't' },
    store, api: null,
    allowedDirs: () => [repo],
    settings: () => ({ remoteAccess: true, remotePasskey: false }),
  });
  srv.on('request', (req, res) => { if (!web.handleHttp(req, res)) { res.writeHead(404); res.end(); } });

  const base = `http://127.0.0.1:${port}`;
  // 미인증 차단
  const unauth = await fetch(`${base}/web/file?path=${encodeURIComponent(md)}`);
  assert.equal(unauth.status, 401);

  // 짝 맺기(패스키 끔)로 세션 쿠키 발급
  const { code } = web.pairing.newCode();
  const pair = await fetch(`${base}/web/pair/code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ code, name: 'TestPhone' }),
  });
  assert.equal(pair.status, 200);
  const cookie = (pair.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(cookie.includes('='));

  // /web/file-stat
  const st = await fetch(`${base}/web/file-stat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, origin: base },
    body: JSON.stringify({ paths: [md, outside] }),
  });
  assert.equal(st.status, 200);
  const stBody = await st.json();
  assert.deepEqual(stBody.kinds, ['file', null]);
  assert.equal(typeof stBody.home, 'string');

  // /web/file 허용 파일(Sec-Fetch-Site: none 포함)
  const ok = await fetch(`${base}/web/file?path=${encodeURIComponent(md)}`, {
    headers: { cookie, 'sec-fetch-site': 'none' },
  });
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '# hello');

  // /web/file 루트 밖 403
  const out = await fetch(`${base}/web/file?path=${encodeURIComponent(outside)}`, { headers: { cookie } });
  assert.equal(out.status, 403);

  // /web/file cross-site 403
  const cross = await fetch(`${base}/web/file?path=${encodeURIComponent(md)}`, {
    headers: { cookie, 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(cross.status, 403);

  web.stop();
  srv.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('inlineHtmlImages: 상대·인코딩·절대·file URL과 img/srcset/svg/video/CSS url을 data URI로 치환한다', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  const pages = path.join(root, 'pages');
  const sub = path.join(pages, 'sub');
  fs.mkdirSync(sub, { recursive: true });

  const pngBuf = Buffer.from('PNG_FIG_1');
  const jpgBuf = Buffer.from('JPG_SUB_A');
  const webpBuf = Buffer.from('WEBP_UP_B');
  const korBuf = Buffer.from('PNG_KOREAN_SPACE');
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
  const gifBuf = Buffer.from('GIF89a');

  const fPng = path.join(pages, 'fig.png');
  const fJpg = path.join(sub, 'a.jpg');
  const fWebp = path.join(root, 'b.webp');
  const fKor = path.join(pages, '그림 1.png');
  const fSvg = path.join(pages, 'icon.svg');
  const fGif = path.join(pages, 'poster.gif');
  const htmlFile = path.join(pages, 'report.html');

  fs.writeFileSync(fPng, pngBuf);
  fs.writeFileSync(fJpg, jpgBuf);
  fs.writeFileSync(fWebp, webpBuf);
  fs.writeFileSync(fKor, korBuf);
  fs.writeFileSync(fSvg, svgBuf);
  fs.writeFileSync(fGif, gifBuf);

  const fileUrl = pathToFileURL(fPng).href;
  const html = [
    '<!doctype html><html><head><style>',
    '/* url("fig.png") */',
    '.hero { background: url("fig.png?v=1"); }',
    '.card { background-image: url(\'./sub/a.jpg#top\'); }',
    '.raw { background-image: url(../b.webp); }',
    '</style></head><body>',
    '<img src="fig.png?v=2#frag">',
    "<img src='./sub/a.jpg'>",
    '<img src=../b.webp>',
    '<img src="%EA%B7%B8%EB%A6%BC%201.png">',
    `<img src="${fileUrl}">`,
    `<img src="${fJpg}">`,
    '<img srcset="fig.png 1x, ./sub/a.jpg 2x, https://example.com/c.png 3x">',
    '<picture><source srcset="../b.webp 800w, %EA%B7%B8%EB%A6%BC%201.png 1600w"></picture>',
    '<svg><image href="icon.svg" /><image xlink:href="fig.png" /></svg>',
    '<video poster="poster.gif"></video>',
    '<div style="background: url(\'fig.png\')"></div>',
    "<div style='background: url(\"./sub/a.jpg\")'></div>",
    '<div style="background: url(&quot;fig.png&quot;)"></div>',
    '</body></html>',
  ].join('\n');

  const out = inlineHtmlImages(html, { htmlFile, roots: [root] });
  const pngUri = `data:image/png;base64,${pngBuf.toString('base64')}`;
  const jpgUri = `data:image/jpeg;base64,${jpgBuf.toString('base64')}`;
  const webpUri = `data:image/webp;base64,${webpBuf.toString('base64')}`;
  const korUri = `data:image/png;base64,${korBuf.toString('base64')}`;
  const svgUri = `data:image/svg+xml;base64,${svgBuf.toString('base64')}`;
  const gifUri = `data:image/gif;base64,${gifBuf.toString('base64')}`;

  assert.ok(out.includes('/* url("fig.png") */'), 'CSS 주석 안 url은 건드리지 않는다');
  assert.ok(out.includes(`.hero { background: url("${pngUri}"); }`));
  assert.ok(out.includes(`.card { background-image: url('${jpgUri}'); }`));
  assert.ok(out.includes(`.raw { background-image: url(${webpUri}); }`));
  assert.ok(out.includes(`<img src="${pngUri}">`));
  assert.ok(out.includes(`<img src='${jpgUri}'>`));
  assert.ok(out.includes(`<img src="${webpUri}">`), '따옴표 없던 속성은 안전하게 따옴표로 감싼다');
  assert.ok(out.includes(`<img src="${korUri}">`));
  assert.ok(!out.includes(fileUrl), 'file:/// URL이 data URI로 치환된다');
  assert.ok(!out.includes(fJpg), '절대 경로 이미지가 data URI로 치환된다');
  assert.ok(out.includes(`<img src="${jpgUri}">`));
  assert.ok(out.includes(`srcset="${pngUri} 1x, ${jpgUri} 2x, https://example.com/c.png 3x"`));
  assert.ok(out.includes(`srcset="${webpUri} 800w, ${korUri} 1600w"`));
  assert.ok(out.includes(`<image href="${svgUri}" />`));
  assert.ok(out.includes(`<image xlink:href="${pngUri}" />`));
  assert.ok(out.includes(`<video poster="${gifUri}"></video>`));
  assert.ok(out.includes(`<div style="background: url('${pngUri}')"></div>`));
  assert.ok(out.includes(`<div style='background: url("${jpgUri}")'></div>`));
  assert.ok(out.includes(`<div style="background: url(&quot;${pngUri}&quot;)"></div>`));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('inlineHtmlImages: 외부·인라인 스킴 URL과 <script>·HTML 주석 내부는 건드리지 않는다', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'fig.png'), 'PNG_DATA');
  const htmlFile = path.join(root, 'index.html');

  const html = [
    '<!-- <img src="fig.png"> -->',
    '<img src="http://example.com/a.png">',
    '<img src="https://example.com/b.png">',
    '<img src="data:image/png;base64,AAAA">',
    '<img src="blob:https://example.com/1">',
    '<img src="javascript:alert(1)">',
    '<img src="mailto:a@b.c">',
    '<img src="#anchor">',
    '<img src="//cdn.example.com/x.png">',
    '<script>const s = \'<img src="fig.png">\'; const c = "url(fig.png)";</script>',
  ].join('\n');

  const out = inlineHtmlImages(html, { htmlFile, roots: [root] });
  assert.equal(out, html);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('inlineHtmlImages: 루트 밖·심볼릭 링크 탈출·민감 파일·비이미지 파일은 인라인하지 않는다', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });

  fs.writeFileSync(path.join(outside, 'outside.png'), 'SECRET_OUTSIDE_PNG');
  fs.writeFileSync(path.join(root, '.git', 'logo.png'), 'SECRET_GIT_PNG');
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1');
  fs.writeFileSync(path.join(root, 'note.txt'), 'plain text');
  fs.writeFileSync(path.join(root, 'data.json'), '{"k":"v"}');
  fs.writeFileSync(path.join(root, 'other.html'), '<p>hi</p>');

  const escapeDir = path.join(root, 'escape');
  fs.symlinkSync(outside, escapeDir, process.platform === 'win32' ? 'junction' : 'dir');

  const htmlFile = path.join(root, 'index.html');
  const html = [
    '<img src="../outside/outside.png">',
    '<img src="escape/outside.png">',
    '<img src=".git/logo.png">',
    '<img src=".env">',
    '<img src="note.txt">',
    '<img src="data.json">',
    '<img src="other.html">',
    '<style>.a{background:url("data.json")}.b{background:url("../outside/outside.png")}</style>',
  ].join('\n');

  const out = inlineHtmlImages(html, { htmlFile, roots: [root] });
  assert.equal(out, html);
  assert.ok(!out.includes('data:'), '차단·비이미지 대상은 하나도 data URI로 바뀌지 않는다');

  // 파일 심볼릭 링크(.png -> 비이미지 .txt) 차단 검증(권한 있는 환경에서)
  const sneakyLink = path.join(root, 'fake.png');
  try {
    fs.symlinkSync(path.join(root, 'note.txt'), sneakyLink, 'file');
    const linkHtml = '<img src="fake.png">';
    assert.equal(inlineHtmlImages(linkHtml, { htmlFile, roots: [root] }), linkHtml);
  } catch (e) {
    if (e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

test('inlineHtmlImages: maxTotalBytes·maxPerImageBytes 초과 시 안전하게 중단하고 동일 파일은 캐시한다', () => {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  fs.mkdirSync(root, { recursive: true });

  const aBuf = Buffer.alloc(60, 0x41);
  const bBuf = Buffer.alloc(60, 0x42);
  const bigBuf = Buffer.alloc(200, 0x43);
  fs.writeFileSync(path.join(root, 'a.png'), aBuf);
  fs.writeFileSync(path.join(root, 'b.png'), bBuf);
  fs.writeFileSync(path.join(root, 'big.png'), bigBuf);
  const htmlFile = path.join(root, 'index.html');

  // maxPerImageBytes(100) 초과 big.png는 건너뛰고, maxTotalBytes(100) 초과 b.png는 원본 유지
  const html = '<img src="big.png"><img src="a.png"><img src="b.png">';
  const out = inlineHtmlImages(html, { htmlFile, roots: [root], maxPerImageBytes: 100, maxTotalBytes: 100 });
  const aUri = `data:image/png;base64,${aBuf.toString('base64')}`;
  assert.equal(out, `<img src="big.png"><img src="${aUri}"><img src="b.png">`);

  // 동일 real 파일 반복 참조 시 한 번만 읽는다
  const dupHtml = '<img src="a.png"><img src="./a.png">';
  const origRead = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = (...args) => { reads++; return origRead(...args); };
  let dupOut;
  try {
    dupOut = inlineHtmlImages(dupHtml, { htmlFile, roots: [root], maxTotalBytes: 500 });
  } finally {
    fs.readFileSync = origRead;
  }
  assert.equal(reads, 1);
  assert.equal(dupOut, `<img src="${aUri}"><img src="${aUri}">`);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('WebServer /web/file HTML 미리보기: GET/HEAD 인라인·content-length·CSP 유지, download=1은 원본 유지', async () => {
  const dir = tmp();
  const dataDir = path.join(dir, 'data');
  const repo = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });

  const pngBuf = Buffer.from('PNG_PREVIEW_BYTES');
  fs.writeFileSync(path.join(repo, 'chart.png'), pngBuf);
  fs.writeFileSync(path.join(outside, 'secret.png'), 'NOPE');
  const rawHtml = '<!doctype html><html><body><img src="chart.png"><img src="../outside/secret.png"></body></html>';
  const htmlPath = path.join(repo, 'view.html');
  fs.writeFileSync(htmlPath, rawHtml);

  const store = new Store(path.join(dataDir, 'board.db'));
  const srv = http.createServer();
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const { port } = srv.address();
  const web = new WebServer({
    cfg: { port, dataDir, profile: 'dev', terminalSession: 't' },
    store, api: null,
    allowedDirs: () => [repo],
    settings: () => ({ remoteAccess: true, remotePasskey: false }),
  });
  srv.on('request', (req, res) => { if (!web.handleHttp(req, res)) { res.writeHead(404); res.end(); } });

  const base = `http://127.0.0.1:${port}`;
  const { code } = web.pairing.newCode();
  const pair = await fetch(`${base}/web/pair/code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ code, name: 'HtmlPreviewTest' }),
  });
  const cookie = (pair.headers.get('set-cookie') || '').split(';')[0];

  const pngUri = `data:image/png;base64,${pngBuf.toString('base64')}`;
  const expectedInlined = `<!doctype html><html><body><img src="${pngUri}"><img src="../outside/secret.png"></body></html>`;
  const expectedLen = String(Buffer.byteLength(expectedInlined, 'utf8'));

  // GET 인라인 미리보기
  const rGet = await fetch(`${base}/web/file?path=${encodeURIComponent(htmlPath)}`, { headers: { cookie } });
  assert.equal(rGet.status, 200);
  assert.equal(rGet.headers.get('content-security-policy'), 'sandbox allow-scripts allow-forms allow-popups');
  assert.equal(rGet.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(rGet.headers.get('cache-control'), 'private, no-store');
  assert.equal(rGet.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.equal(rGet.headers.get('content-length'), expectedLen);
  assert.equal(await rGet.text(), expectedInlined);

  // HEAD 요청도 치환된 본문 길이와 일치
  const rHead = await fetch(`${base}/web/file?path=${encodeURIComponent(htmlPath)}`, { method: 'HEAD', headers: { cookie } });
  assert.equal(rHead.status, 200);
  assert.equal(rHead.headers.get('content-length'), expectedLen);
  assert.equal(rHead.headers.get('content-security-policy'), 'sandbox allow-scripts allow-forms allow-popups');

  // download=1은 원본 HTML 그대로 내려준다
  const rDl = await fetch(`${base}/web/file?path=${encodeURIComponent(htmlPath)}&download=1`, { headers: { cookie } });
  assert.equal(rDl.status, 200);
  assert.match(rDl.headers.get('content-disposition') || '', /^attachment;/);
  assert.equal(rDl.headers.get('content-length'), String(Buffer.byteLength(rawHtml, 'utf8')));
  assert.equal(await rDl.text(), rawHtml);

  web.stop();
  srv.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
