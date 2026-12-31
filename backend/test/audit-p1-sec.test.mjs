// 정적검토 2/3 P1-11~P1-14 회귀 단위 시험: 악성 URL/JSON, Windows UNC 차단, pcOnly 권한 경계, 업데이트 무결성·격리 자식 실행
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { WebSocket } from 'ws';
import { StaticFiles, WebServer, listDirs, isSafeLocalPath } from '../src/web.mjs';
import { ApiServer } from '../src/api.mjs';
import { Backend } from '../src/backend.mjs';
import { Updater } from '../src/updater.mjs';
import { parseRelease, prepareRelease, checkDownloadUrl, parseTarballChecksum } from '../src/update.mjs';

const tmp = (p = 'mtask-p1-sec-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

function tarEntry(name, content) {
  const data = Buffer.from(content);
  const h = Buffer.alloc(512, 0);
  Buffer.from(name).copy(h, 0);
  Buffer.from('0000644\0').copy(h, 100);
  Buffer.from('0000000\0').copy(h, 108);
  Buffer.from('0000000\0').copy(h, 116);
  Buffer.from(data.length.toString(8).padStart(11, '0') + '\0').copy(h, 124);
  Buffer.from('00000000000\0').copy(h, 136);
  h.fill(0x20, 148, 156);
  h[156] = 0x30;
  Buffer.from('ustar\0').copy(h, 257);
  Buffer.from('00').copy(h, 263);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  Buffer.from(sum.toString(8).padStart(6, '0') + '\0 ').copy(h, 148);
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512, 0);
  return Buffer.concat([h, data, pad]);
}

function makeTgz(files) {
  const parts = Object.entries(files).map(([k, v]) => tarEntry(k, v));
  parts.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(parts));
}

test('P1-11: StaticFiles.serve와 WebServer는 잘못된 퍼센트 인코딩·URL에 예외 없이 400/거부를 반환한다', () => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'index.html'), '<h1>ok</h1>');
    const sf = new StaticFiles(dir);
    let status = null, body = '';
    const res = {
      headersSent: false,
      writeHead(s) { status = s; this.headersSent = true; },
      end(b) { body = String(b || ''); },
    };
    const handled = sf.serve({ method: 'GET', url: '/%ZZ', headers: {} }, res);
    assert.equal(handled, true);
    assert.equal(status, 400);
    assert.match(body, /bad request/i);

    // WebServer.authorize / handleHttp: 비정상 URL (http://[::1]:bad)
    const ws = Object.create(WebServer.prototype);
    ws.refuse = (_req, reason) => ({ refused: reason });
    const ar = ws.authorize({ url: 'http://[::1', headers: {} }, 'tok');
    assert.deepEqual(ar, { refused: 'bad_url' });

    let st2 = null;
    const res2 = { headersSent: false, writeHead(s) { st2 = s; }, end() {} };
    assert.equal(ws.handleHttp({ method: 'GET', url: 'http://[::1', headers: {} }, res2), true);
    assert.equal(st2, 400);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-11: ApiServer는 null/원시값/프로토타입 속성 method에 unhandledRejection 없이 오류를 응답한다', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  const api = new ApiServer({ token: 'secret', handlers: { ping: () => ({ ok: true }) }, log: () => {}, onOpen: () => {}, onClose: () => {} });
  const srv = http.createServer();
  srv.on('upgrade', (req, sock, head) => api.handleUpgrade(req, sock, head));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api?token=secret`);
    await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
    const ask = (payload) => new Promise((res) => {
      ws.once('message', (d) => res(JSON.parse(String(d))));
      ws.send(payload);
    });
    const rNull = await ask('null');
    assert.equal(rNull.error.code, 'bad_request');
    const rPrim = await ask('123');
    assert.equal(rPrim.error.code, 'bad_request');
    const rArr = await ask('[]');
    assert.equal(rArr.error.code, 'bad_request');
    const rProto = await ask(JSON.stringify({ id: 7, method: 'toString' }));
    assert.equal(rProto.id, 7);
    assert.equal(rProto.error.code, 'unknown_method');
    const rCtor = await ask(JSON.stringify({ id: 8, method: 'constructor' }));
    assert.equal(rCtor.error.code, 'unknown_method');
    const rOk = await ask(JSON.stringify({ id: 9, method: 'ping' }));
    assert.deepEqual(rOk.result, { ok: true });
    ws.close();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(unhandled.length, 0);
  } finally {
    api.close();
    await new Promise((r) => srv.close(r));
    process.off('unhandledRejection', onUnhandled);
  }
});

test('P1-12: isSafeLocalPath·listDirs·workspaceOpen·workspace.gitState는 Windows UNC/디바이스/ADS 경로를 차단한다', async () => {
  assert.equal(isSafeLocalPath('\\\\evil.example\\share', 'win32'), false);
  assert.equal(isSafeLocalPath('\\\\?\\C:\\Windows', 'win32'), false);
  assert.equal(isSafeLocalPath('\\\\.\\PhysicalDrive0', 'win32'), false);
  assert.equal(isSafeLocalPath('C:\\foo:bar', 'win32'), false);
  assert.equal(isSafeLocalPath('C:\\Projects\\demo', 'win32'), true);

  assert.throws(() => listDirs('\\\\evil.example\\share', { platform: 'win32' }), (e) => e.code === 'bad_path');
  assert.throws(() => listDirs('\\\\?\\C:\\Windows', { platform: 'win32' }), (e) => e.code === 'bad_path');

  if (process.platform === 'win32') {
    const fake = Object.create(Backend.prototype);
    await assert.rejects(() => fake.workspaceOpen({ path: '\\\\evil.example\\share' }), (e) => e.code === 'bad_request');
    const h = fake.handlers();
    const gs = await h['workspace.gitState']({ path: '\\\\evil.example\\share' });
    assert.deepEqual(gs, { state: 'missing' });
  }
});

test('P1-13: 원격 기기(device)는 backend.shutdown·terminal.*·update.leaving을 호출할 수 없다(forbidden)', async () => {
  const fake = Object.create(Backend.prototype);
  fake.terminalControl = () => ({ ok: true });
  const h = fake.handlers();
  const remoteClient = { auth: { kind: 'device', device: { id: 'd1', name: 'phone' } } };

  for (const m of ['backend.shutdown', 'terminal.stop', 'terminal.start', 'terminal.restart']) {
    assert.throws(() => h[m]({ confirm: true }, remoteClient), (e) => e.code === 'forbidden', `${m} must reject remote device`);
  }

  const dir = tmp();
  try {
    const b = { cfg: { dataDir: dir, logDir: dir, profile: 'dev' }, store: { getMeta: () => null, setMeta: () => {} }, api: { broadcast: () => {} }, log: () => {} };
    const up = new Updater(b, { installDir: dir, codeRoot: dir, timers: false });
    assert.throws(() => up.handlers['update.leaving']({ pid: 4 }, remoteClient), (e) => e.code === 'forbidden');
    assert.deepEqual(up.handlers['update.leaving']({ pid: 1234 }, { auth: { kind: 'local' } }), { ok: true });
    assert.equal(up.leaving.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-14: prepareRelease는 SHA-256 해시 불일치 시 풀기 전에 integrity_failed로 거절하고, 해시 없는 기존 릴리즈는 호환 유지한다', async () => {
  const dir = tmp();
  try {
    const tgz = makeTgz({
      'repo-v0.9.0/backend/package.json': JSON.stringify({ name: 'b', version: '0.9.0' }),
      'repo-v0.9.0/app/package.json': JSON.stringify({ name: 'a', version: '0.9.0' }),
    });
    const goodSha = crypto.createHash('sha256').update(tgz).digest('hex');
    const badSha = '0'.repeat(64);

    // 1. parseRelease가 assets의 SHA256SUMS를 선택적으로 추출한다
    const parsed = parseRelease({
      tag_name: 'v0.9.0',
      tarball_url: 'https://api.github.com/repos/Gudals0320/atrium/tarball/v0.9.0',
      assets: [{ name: 'SHA256SUMS', browser_download_url: 'https://github.com/Gudals0320/atrium/releases/download/v0.9.0/SHA256SUMS' }],
    });
    assert.equal(parsed.sha256Url, 'https://github.com/Gudals0320/atrium/releases/download/v0.9.0/SHA256SUMS');

    // 2. sha256 불일치 시 untar/npm 전에 integrity_failed로 거절
    let npmCalled = false;
    await assert.rejects(
      () => prepareRelease({
        dir,
        release: { tag: 'v0.9.0', version: '0.9.0', tarball: 'http://127.0.0.1/t.tgz', sha256: badSha },
        fetchBuf: async () => tgz,
        npm: async () => { npmCalled = true; },
        verify: async () => ({ ok: true, problems: [] }),
      }),
      (e) => e.code === 'integrity_failed',
    );
    assert.equal(npmCalled, false);

    // 3. sha256 일치 시 정상 진행
    const rOk = await prepareRelease({
      dir,
      release: { tag: 'v0.9.0', version: '0.9.0', tarball: 'http://127.0.0.1/t.tgz', sha256: goodSha },
      fetchBuf: async () => tgz,
      npm: async () => {},
      verify: async () => ({ ok: true, problems: [] }),
    });
    assert.ok(fs.existsSync(rOk.root));

    // 4. 다중 항목 SHA256SUMS 자산(sha256Url)에서 타르볼 해시만 골라 검증하고, 체크섬 없는 기존 릴리즈도 호환 유지한다
    const multiSums = `${badSha}  Atrium-Setup.exe\n${goodSha}  v0.9.1.tar.gz\n`;
    assert.equal(parseTarballChecksum(multiSums, 'v0.9.1'), goodSha);
    assert.equal(parseTarballChecksum(`${badSha}  Atrium-Setup.exe\n`, 'v0.9.1'), null);
    assert.equal(checkDownloadUrl('https://objects.githubusercontent.com/abc/SHA256SUMS').ok, false, '직접 CDN 주소는 거부');
    assert.equal(checkDownloadUrl('https://objects.githubusercontent.com/abc/SHA256SUMS', undefined, { allowAssetCdn: true }).ok, true, '리다이렉트 hop에서만 CDN 허용');

    const tgz2 = makeTgz({
      'repo-v0.9.1/backend/package.json': JSON.stringify({ name: 'b', version: '0.9.1' }),
      'repo-v0.9.1/app/package.json': JSON.stringify({ name: 'a', version: '0.9.1' }),
    });
    const sha2 = crypto.createHash('sha256').update(tgz2).digest('hex');
    const rUrl = await prepareRelease({
      dir,
      release: { tag: 'v0.9.1', version: '0.9.1', tarball: 'http://127.0.0.1/t2.tgz', sha256Url: 'http://127.0.0.1/SHA256SUMS' },
      fetchBuf: async (u) => (u.endsWith('SHA256SUMS') ? Buffer.from(`${badSha}  Atrium.exe\n${sha2}  v0.9.1.tar.gz\n`) : tgz2),
      npm: async () => {},
      verify: async () => ({ ok: true, problems: [] }),
    });
    assert.ok(fs.existsSync(rUrl.root));

    const tgz3 = makeTgz({
      'repo-v0.9.2/backend/package.json': JSON.stringify({ name: 'b', version: '0.9.2' }),
      'repo-v0.9.2/app/package.json': JSON.stringify({ name: 'a', version: '0.9.2' }),
    });
    const rLegacy = await prepareRelease({
      dir,
      release: { tag: 'v0.9.2', version: '0.9.2', tarball: 'http://127.0.0.1/t3.tgz' },
      fetchBuf: async () => tgz3,
      npm: async () => {},
      verify: async () => ({ ok: true, problems: [] }),
    });
    assert.ok(fs.existsSync(rLegacy.root), '체크섬 없는 기존 릴리즈 호환 유지');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-14: Updater.prefetchHc는 주 프로세스 동적 import 대신 격리된 자식 프로세스(childEnv)에서 pin.mjs를 실행한다', async () => {
  const dir = tmp();
  const root = path.join(dir, 'v0.9.0');
  const dataDir = path.join(dir, 'data');
  try {
    fs.mkdirSync(path.join(root, 'backend', 'src', 'hc'), { recursive: true });
    fs.mkdirSync(dataDir, { recursive: true });
    // 가짜 pin.mjs: 부모 process.pid와 달라야 하고, 비밀 env가 제거돼 있어야 한다
    const marker = path.join(dir, 'child-check.json');
    fs.writeFileSync(path.join(root, 'backend', 'src', 'hc', 'pin.mjs'), `
import fs from 'node:fs';
export const HC_PIN = { version: '9.9.9-test' };
export async function prefetchHc({ dataDir }) {
  fs.writeFileSync(${JSON.stringify(marker)}, JSON.stringify({ pid: process.pid, hasDeny: 'ATRIUM_ENV_DENY' in process.env, hasSecret: 'TEST_SECRET_KEY' in process.env, dataDir }));
  return { cached: true };
}
`);
    const prevDeny = process.env.ATRIUM_ENV_DENY;
    const prevSecret = process.env.TEST_SECRET_KEY;
    process.env.ATRIUM_ENV_DENY = 'TEST_SECRET_KEY';
    process.env.TEST_SECRET_KEY = 'super-secret';
    try {
      const b = { cfg: { dataDir, logDir: dir, profile: 'dev' }, store: { getMeta: () => null, setMeta: () => {} }, api: { broadcast: () => {} }, log: () => {} };
      const up = new Updater(b, { installDir: dir, codeRoot: dir, timers: false });
      const res = await up.prefetchHc(root);
      assert.equal(res.cached, true);
      assert.equal(res.version, '9.9.9-test');
      const info = JSON.parse(fs.readFileSync(marker, 'utf8'));
      assert.notEqual(info.pid, process.pid, '별도 자식 프로세스에서 실행되어야 한다');
      assert.equal(info.hasDeny, false, 'ATRIUM_ENV_DENY가 제거되어야 한다');
      assert.equal(info.hasSecret, false, '거부 목록 비밀 변수가 자식 환경에 전달되면 안 된다');
    } finally {
      if (prevDeny === undefined) delete process.env.ATRIUM_ENV_DENY; else process.env.ATRIUM_ENV_DENY = prevDeny;
      if (prevSecret === undefined) delete process.env.TEST_SECRET_KEY; else process.env.TEST_SECRET_KEY = prevSecret;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
