// 이 PC의 프로세스가 직접 부른 요청인지(web.mjs에서 떼어 냈다, P400). hook 앞문(hook-front-worker.mjs)이 판 본체 모듈을 불러오지 않고 쓴다.
// req는 { headers(소문자 열쇠), socket: { remoteAddress } } 꼴이면 된다
const FORWARD_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'x-real-ip'];
// 이 PC의 프로세스가 직접 부른 요청인지(브라우저도, 앞단 프록시를 거친 것도 아니다). hook·branch·판 API 토큰 연결이 쓴다.
// allowFileOrigin: Electron 창(file:// 페이지)의 WebSocket은 Origin "file://"(또는 "null")을 보낸다
export function isLocalProcess(req, port, { allowFileOrigin = false } = {}) {
  const h = req.headers;
  if (String(h.host || '').toLowerCase() !== `127.0.0.1:${port}` && String(h.host || '').toLowerCase() !== `localhost:${port}`) return false;
  if (FORWARD_HEADERS.some((k) => h[k] != null) || Object.keys(h).some((k) => k.startsWith('tailscale-'))) return false;
  const a = req.socket && req.socket.remoteAddress;
  if (a && !/^(127\.|::1$|::ffff:127\.)/.test(a)) return false;
  if (h.origin != null) return allowFileOrigin && (h.origin === 'file://' || h.origin === 'null');
  if (h['sec-fetch-site'] != null) return false; // 브라우저가 보낸 요청
  return true;
}
