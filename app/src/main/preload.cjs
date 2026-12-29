// 창(renderer)에 넘기는 것: 백엔드 주소와 토큰, Electron 프로세스 측정값(E5), 로그 한 줄,
// OS 알림 띄우기와 알림을 눌렀을 때 갈 세션(A1, P3), 폴더 고르기(P5), 화면 배율(P45), 파일·그림 붙여 넣기(P162),
// 터미널 글 속 경로 있는지 보기·열기(P393, main/path-open.mjs. PC 창에만 있고 웹 어댑터 web.js에는 없다)
const { contextBridge, ipcRenderer, webFrame } = require('electron');
ipcRenderer.setMaxListeners(40); // 입력칸마다(명령줄, SDK 카드, 내 대화의 칸) mt:hidden을 듣는다. 새는 것이 아니다

// P45: 화면 배율(창 전체 UI). 값은 창의 localStorage mt.uiScale(renderer lib/scale.js와 같은 범위 70~150%). 판을 그리기 전에 맞춘다
const clampZoom = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0.7 && n <= 1.5 ? n : 1; };
try { const v = localStorage.getItem('mt.uiScale'); webFrame.setZoomFactor(v == null ? 1 : clampZoom(v)); } catch {}

// I7(P6b): 창이 없는 동안 트레이가 띄운 알림의 열쇠를 창의 "알린 대기" 기록(localStorage mt.notified)에 합친다. 창이 같은 대기에 다시 띄우지 않게
try {
  const keys = ipcRenderer.sendSync('mt:trayNotified');
  if (keys && keys.length) { const m = JSON.parse(localStorage.getItem('mt.notified') || '{}'); for (const [k, t] of keys) m[k] = t; localStorage.setItem('mt.notified', JSON.stringify(m)); }
} catch {}

contextBridge.exposeInMainWorld('mt', {
  backend: () => ipcRenderer.invoke('mt:backend'),
  metrics: () => ipcRenderer.invoke('mt:metrics'),
  log: (line) => ipcRenderer.send('mt:log', line),
  notify: (n) => ipcRenderer.invoke('mt:notify', n),
  pickFolder: () => ipcRenderer.invoke('mt:pickFolder'), // P5: 리포 열기
  clipPaste: () => ipcRenderer.invoke('mt:clipPaste'), // P162: 탐색기에서 복사한 파일 경로, 캡처한 그림 저장(main.mjs)
  pathStat: (list) => ipcRenderer.invoke('mt:pathStat', list), // P393
  pathOpen: (req) => ipcRenderer.invoke('mt:pathOpen', req), // P393: { path, how: 'open'|'reveal' }
  pathHome: () => ipcRenderer.invoke('mt:pathHome'), // P393
  loginItem: () => ipcRenderer.invoke('mt:loginItem'), // P397: 로그인 때 트레이로 켜기 { available, reason, on }
  setLoginItem: (on) => ipcRenderer.invoke('mt:setLoginItem', on), // P397
  setZoom: (f) => webFrame.setZoomFactor(clampZoom(f)), // P45: 화면 배율
  zoomFactor: () => webFrame.getZoomFactor(),
  onNavigate: (fn) => { const h = (_e, id) => fn(id); ipcRenderer.on('mt:navigate', h); return () => ipcRenderer.removeListener('mt:navigate', h); },
  onOpenCard: (fn) => { const h = (_e, id) => fn(id); ipcRenderer.on('mt:openCard', h); return () => ipcRenderer.removeListener('mt:openCard', h); }, // card-replies: 할 일 카드 알림을 누름
  onWindowHidden: (fn) => { const h = () => fn(); ipcRenderer.on('mt:hidden', h); return () => ipcRenderer.removeListener('mt:hidden', h); }, // P176: 창이 최소화되거나 숨음(음성 입력을 멈춘다)
});
