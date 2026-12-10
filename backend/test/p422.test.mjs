// P422 영어 전환 U6(사람 쪽): 판 API 오류·확인 글이 판 언어를 따른다(board-msg.mjs, text-error.mjs), 사람 CLI가 판 언어 파일을 읽는다(cli-lang.mjs),
// 설정 이름표(describe), 창 역할 이름이 코드와 옛 한국어 값을 둘 다 받는다. 한국어 판은 옮기기 전 글 그대로(불변식).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WebSocket from 'ws';
import { localizeError, localizeResult, enText } from '../src/board-msg.mjs';
import { textError, textOf } from '../src/text-error.mjs';
import { errorPayload, ApiServer } from '../src/api.mjs';
import { confirmResult, m, keyed } from '../src/msg.mjs';
import { cliLang, writeBoardLang, readBoardLang } from '../src/cli-lang.mjs';
import { Settings, SETTINGS, normalizePatch } from '../src/settings.mjs';
import { effortIgnoredLine } from '../src/launchers.mjs';
import { TEXTS as CANVAS } from '../src/texts/canvas.mjs';
import { TEXTS as LAUNCHERS } from '../src/texts/launchers.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;

test('P422 글 열쇠 오류: 던지는 자리는 한국어(옛 글 그대로), 판 API가 en 판이면 영어, ko 판이면 그대로', () => {
  const e = textError('bad_request', 'canvas.dockSelf');
  assert.equal(e.message, '카드를 자기 자신과 묶을 수 없습니다.');
  assert.equal(localizeError(errorPayload(e), 'ko', e).message, e.message);
  assert.equal(localizeError(errorPayload(e), 'en', e).message, 'A card cannot be grouped with itself.');
  // 창 열쇠도 함께: 창은 자기 사전(backend.wsNotFound)을 쓴다
  const w = textError('not_found', 'canvas.wsNotFound', { ref: 'r1' }, 'wsNotFound');
  const pw = errorPayload(w);
  assert.deepEqual([pw.key, pw.vars], ['wsNotFound', { ref: 'r1' }]);
  assert.equal(w.message, '보드에서 프로젝트를 찾을 수 없습니다: r1');
  assert.equal(localizeError(pw, 'en', w).message, 'No such workspace on the board: r1');
  // 글 값과 창 값이 다르면 글 값으로 짓는다(옛 한국어 글이 영역 열쇠를 보였다)
  const o = textError('overlap', 'canvas.regionOverlap', { area: 'ws:a', ws: 'a' }, 'regionOverlap', { ws: 'a' });
  assert.equal(o.message, '다른 프로젝트 영역과 겹칩니다 (ws:a)');
  assert.equal(localizeError(errorPayload(o), 'en', o).message, 'Overlaps another workspace area (a)');
});

test('P422 불변식: 모든 글 열쇠의 ko 값은 던진 message와 같고(한국어 판 그대로), en 값에 한글이 없다', () => {
  const vars = new Proxy({}, { get: (_, p) => (p === 'options' ? ['', 'a'] : p === 'pattern' ? true : 'v') });
  for (const [area, T] of [['canvas', CANVAS], ['launchers', LAUNCHERS]]) {
    for (const k of Object.keys(T.ko)) {
      const e = textError('x', `${area}.${k}`, vars);
      assert.equal(localizeError(errorPayload(e), 'ko', e).message, e.message, k);
      assert.doesNotMatch(textOf('en', `${area}.${k}`, vars), HANGUL, k);
    }
  }
});

test('P422 창 열쇠만 있는 옛 오류와 확인: en 판은 창 영어 사전 글, ko 판은 백엔드 글 그대로', () => {
  const e = keyed(Object.assign(new Error('이름이 이미 있습니다: a'), { code: 'name_taken' }), 'nameTaken', { name: 'a' });
  assert.equal(localizeError(errorPayload(e), 'en', e).message, 'Name already taken: a');
  assert.equal(localizeError(errorPayload(e), 'ko', e).message, '이름이 이미 있습니다: a');
  const unknown = keyed(new Error('알 수 없는 열쇠 글'), 'noSuchKeyAnywhere');
  assert.equal(localizeError(errorPayload(unknown), 'en', unknown).message, '알 수 없는 열쇠 글', '사전에 없으면 그대로');
  // 점 있는 열쇠(launchers.err.*)
  assert.equal(enText({ key: 'launchers.err.nameTaken', vars: { name: 'x' } }), 'A launcher named x already exists');
  // 확인: 값 안의 { key, vars }도 먼저 바꾼다, 복수
  const r = confirmResult('셸 s1: 닫습니다.', m('killShell', { name: 's1', close: m('killCloseAll'), running: '' }));
  assert.equal(localizeResult(r, 'en').message, 'Shell s1: Closes the pane.');
  assert.equal(localizeResult(r, 'ko').message, '셸 s1: 닫습니다.');
  assert.equal(enText(m('wsCloseMany', { n: 1 })), 'Remove 1 workspace from the board. Folders and conversation files stay.');
  assert.equal(localizeResult({ ok: true }, 'en').ok, true);
});

test('P422 판 API: 판 언어 함수(lang)를 주면 오류·확인 message를 그 언어로 보낸다', async () => {
  let lang = 'en';
  const api = new ApiServer({ token: 't', lang: () => lang, onClose: () => {}, handlers: {
    'x.fail': () => { throw textError('bad_request', 'canvas.dockFew'); },
    'x.confirm': () => confirmResult('보드에서 이 연결선을 제거합니다. 주고받은 기록은 유지합니다.', m('linkRemove')),
  } });
  const srv = http.createServer();
  srv.on('upgrade', (req, sock, head) => api.handleUpgrade(req, sock, head));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const ws = new WebSocket(`ws://127.0.0.1:${srv.address().port}/api?token=t`);
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  let n = 0; const wait = new Map();
  ws.on('message', (raw) => { const x = JSON.parse(String(raw)); wait.get(x.id)?.(x); });
  const call = (method) => new Promise((r) => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method })); });
  try {
    assert.equal((await call('x.fail')).error.message, 'A window group needs at least 2 different cards.');
    assert.equal((await call('x.confirm')).result.message, 'Removes this line from the board. The history stays.');
    lang = 'ko';
    assert.equal((await call('x.fail')).error.message, '창 그룹에는 서로 다른 카드가 2개 이상 있어야 합니다.');
    assert.equal((await call('x.confirm')).result.message, '보드에서 이 연결선을 제거합니다. 주고받은 기록은 유지합니다.');
  } finally { ws.close(); srv.close(); }
});

test('P422 사람 CLI 언어: env ATRIUM_LANG → 데이터 폴더 board-lang → en', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p422-'));
  try {
    const cfg = { dataDir: dir };
    assert.equal(readBoardLang(cfg), null);
    assert.equal(cliLang(cfg, {}), 'en');
    writeBoardLang(cfg, 'ko');
    assert.equal(cliLang(cfg, {}), 'ko');
    assert.equal(cliLang(cfg, { ATRIUM_LANG: 'en' }), 'en', '판이 띄운 세션의 env가 먼저');
    writeBoardLang(cfg, 'en');
    assert.equal(cliLang(cfg, {}), 'en');
    assert.equal(cliLang(null, {}), 'en');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P422 설정: 이름표는 판 언어(describe), SETTINGS label은 옛 한국어 글, 바꾸기 오류도 글 열쇠', () => {
  let raw = {};
  const s = new Settings({ store: { getMeta: () => raw, setMeta: (_, v) => { raw = v; } }, broadcast: () => {} });
  assert.match(SETTINGS.language.label, /보드 언어/); // P423: 창·트레이에 더해 CLI·뒤에 띄우는 세션에도 적용된다는 이름표
  assert.equal(s.describe().language.label.startsWith('Board language'), true, '설정 language 기본 en');
  raw = { language: 'ko' };
  assert.equal(s.describe().language.label, SETTINGS.language.label);
  for (const v of Object.values(s.describe('en'))) assert.doesNotMatch(v.label, HANGUL);
  let e; try { normalizePatch({ archiveDays: 999 }); } catch (x) { e = x; }
  assert.equal(e.message, 'archiveDays: 0~365 범위의 정수를 입력하세요.');
  assert.equal(localizeError(errorPayload(e), 'en', e).message, 'archiveDays: give a whole number from 0 to 365.');
  try { normalizePatch({ worktreeRoot: 'rel/path' }); } catch (x) { e = x; }
  assert.equal(e.message, 'worktreeRoot: 유효하지 않은 값입니다 (200자까지, 드라이브로 시작하는 절대 경로(예: E:/worktrees))');
  assert.equal(localizeError(errorPayload(e), 'en', e).message, 'worktreeRoot: not a valid value (up to 200 characters, an absolute path starting with a drive (for example E:/worktrees))');
  // 병합 봇을 걷어 mergerPermission이 없다: 고르기 오류는 todoTidyEffort로 본다
  try { normalizePatch({ todoTidyEffort: 'zz' }); } catch (x) { e = x; }
  assert.match(e.message, /^todoTidyEffort: \(빈 값\), low/);
  assert.match(localizeError(errorPayload(e), 'en', e).message, /^todoTidyEffort: give one of \(empty\), low/);
  try { normalizePatch({ mergerPermission: 'inherit' }); } catch (x) { e = x; }
  assert.equal(e.message, '알 수 없는 설정입니다: mergerPermission');
});

test('P422 --effort 무시 알림: lang을 주면 그 언어, 안 주면 옛 한국어', () => {
  assert.match(effortIgnoredLine('claude', 'high', 'launcherArgs'), /^--effort는 무시했다/);
  assert.equal(effortIgnoredLine('claude', 'high', 'launcherArgs', 'en'), "Ignored --effort: the launcher's extra arg --reasoning high applies.");
});
