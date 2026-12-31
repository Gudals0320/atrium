// 원격 웹·휴대폰 전달 문서 바로 보기(web-files.mjs + WebServer /web/file-stat, /web/file) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { inspectWebFile, statWebFiles, serveWebFile, isBlockedFile, normalizeRoots } from '../src/web-files.mjs';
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
