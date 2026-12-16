// 감사 F P1: 판 창의 주 프레임 이동과 창 main IPC를 판 첫 쪽(dist/index.html)에 묶는다.
// - 판 창은 판 첫 쪽만 연다. 파일을 창에 끌어 놓는 등 렌더러가 시작한 다른 문서로의 이동(will-navigate)은 막는다(Chromium 기본은 놓은 파일로 옮겨 간다).
// - preload는 창의 어느 문서에나 붙으므로(window.mt), IPC 처리기는 부른 쪽이 판 창의 주 프레임이고 그 주소가 판 첫 쪽일 때만 답한다.
//   전에는 주 프레임이 다른 로컬 문서로 옮겨 가면 그 문서가 window.mt.backend()로 백엔드 토큰을 받았다(재현: 판 창과 같은 preload·설정의 Electron 창).
// 마이크 권한은 media-permission.mjs가 같은 생각(판 창 + 판 첫 쪽)으로 따로 본다.
import { pathToFileURL } from 'node:url';

// 비교용 주소: 조각(#)·물음(?)을 떼고 소문자(Windows 경로는 대소문자를 가리지 않는다)
const norm = (u) => { try { const x = new URL(String(u)); x.hash = ''; x.search = ''; return x.href.toLowerCase(); } catch { return null; } };

export function isBoardUrl(url, boardFile) {
  const a = norm(url);
  return !!a && a.startsWith('file:') && a === norm(pathToFileURL(boardFile).href);
}

// 판 창의 주 프레임이 url로 옮겨 가도 되는가
export const navAllowed = (url, boardFile) => isBoardUrl(url, boardFile);

// IPC 이벤트(e)가 판 창(win)의 주 프레임, 판 첫 쪽에서 왔는가
export function ipcFromBoard(e, win, boardFile) {
  if (!e || !win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false;
  const wc = win.webContents;
  if (!wc || e.sender !== wc) return false;
  const f = e.senderFrame, main = wc.mainFrame;
  if (!f || !main || f.processId !== main.processId || f.routingId !== main.routingId) return false;
  return isBoardUrl(f.url, boardFile);
}
