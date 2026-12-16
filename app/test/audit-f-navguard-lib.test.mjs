// 감사 F P1: 판 창은 판 첫 쪽만 열고, 창 main IPC는 판 창의 주 프레임·판 첫 쪽에서 온 것만 받는다(app/src/main/nav-guard.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isBoardUrl, navAllowed, ipcFromBoard } from '../src/main/nav-guard.mjs';

const BOARD = 'C:\\inst\\app\\dist\\index.html';
const boardUrl = pathToFileURL(BOARD).href;

test('P1 이동: 판 첫 쪽(조각·대소문자 무관)만, 다른 로컬 문서·웹 주소·깨진 주소는 막는다', () => {
  assert.equal(navAllowed(boardUrl, BOARD), true);
  assert.equal(navAllowed(boardUrl + '#x', BOARD), true);
  assert.equal(navAllowed(boardUrl.toUpperCase().replace('FILE:', 'file:'), BOARD), true);
  for (const u of [pathToFileURL('C:\\Users\\u\\Downloads\\evil.html').href, pathToFileURL('C:\\inst\\app\\dist\\other.html').href, 'https://example.com/', 'about:blank', 'not a url', '']) assert.equal(navAllowed(u, BOARD), false, u);
  assert.equal(isBoardUrl(null, BOARD), false);
});

test('P1 IPC: 판 창의 주 프레임이고 판 첫 쪽일 때만', () => {
  const main = { processId: 4, routingId: 1, url: boardUrl };
  const wc = { mainFrame: main };
  const win = { webContents: wc, isDestroyed: () => false };
  const ev = (over = {}) => ({ sender: wc, senderFrame: { processId: 4, routingId: 1, url: boardUrl }, ...over });
  assert.equal(ipcFromBoard(ev(), win, BOARD), true);
  assert.equal(ipcFromBoard(ev({ senderFrame: { processId: 4, routingId: 1, url: pathToFileURL('C:\\x\\evil.html').href } }), win, BOARD), false, '주 프레임이 다른 문서로 옮겨 감');
  assert.equal(ipcFromBoard(ev({ senderFrame: { processId: 4, routingId: 9, url: boardUrl } }), win, BOARD), false, '하위 프레임');
  assert.equal(ipcFromBoard(ev({ sender: {} }), win, BOARD), false, '다른 webContents');
  assert.equal(ipcFromBoard(ev({ senderFrame: null }), win, BOARD), false);
  assert.equal(ipcFromBoard(ev(), null, BOARD), false, '창이 없다');
  assert.equal(ipcFromBoard(ev(), { ...win, isDestroyed: () => true }, BOARD), false);
});

test('P1 연결: main.mjs의 모든 IPC 처리기가 가드를 거치고 판 창은 다른 문서로 옮겨 가지 않는다', () => {
  const src = fs.readFileSync(new URL('../src/main/main.mjs', import.meta.url), 'utf8');
  const direct = src.split('\n').filter((l) => /ipcMain\.(handle|on)\(/.test(l));
  assert.equal(direct.length, 2, 'ipcMain을 바로 쓰는 곳은 가드 둘뿐');
  assert.ok(direct.every((l) => /^function board(Handle|On)\(/.test(l) && /if \(!fromBoard\(e\)\)/.test(l)), direct.join('\n'));
  for (const ch of ['mt:backend', 'mt:metrics', 'mt:log', 'mt:pickFolder', 'mt:clipPaste', 'mt:pathStat', 'mt:pathOpen', 'mt:pathHome', 'mt:notify', 'mt:trayNotified', 'mt:loginItem', 'mt:setLoginItem']) assert.match(src, new RegExp(`board(Handle|On)\\('${ch}'`), ch);
  assert.match(src, /on\('will-navigate', \(e, url\) => \{ if \(!navAllowed\(url, BOARD_FILE\)\)/);
});
