// P404: Atrium 창 실행기. 설치 폴더(<설치>\launcher)에 복사되고, <설치>\runtime(지금 버전의 Electron dist를 가리키는 연결, backend/src/update.mjs writeGuiLauncher)의
// electron.exe가 이 폴더를 앱으로 띄운다. 작업 표시줄 고정 단추·점프 목록(창의 RelaunchCommand)과 새 바탕화면 바로 가기가 이것을 부른다.
// Atrium.cmd(콘솔 프로그램)와 달리 Electron은 창 프로그램이라 콘솔 창이 뜨지 않는다. 경로가 버전과 상관없어 업데이트 뒤에도 그대로다.
// - current.json의 버전 창을 떼어 띄우고 곧바로 끝난다. 판의 단일 실행 잠금을 잡지 않는다(이미 떠 있으면 띄운 창이 second-instance로 넘긴다)
// - 사용자 데이터는 임시 폴더로 돌린다(%APPDATA%에 아무것도 남기지 않는다). 창·GPU를 쓰지 않는다
// - 띄우지 못하면 까닭을 오류 상자로 보이고(Atrium.cmd의 pause 대신) 끝난다. ATRIUM_LAUNCHER_QUIET=1이면 상자 없이 끝난다(시험)
'use strict';
const path = require('path');
const { spawn } = require('child_process');
const { app, dialog } = require('electron');
const { pick, errorText, textOf, langOfLocale } = require('./pick.cjs');

try { app.setPath('userData', path.join(app.getPath('temp'), 'atrium-launcher')); } catch {}
try { app.disableHardwareAcceleration(); } catch {}
// P422: 오류 상자의 언어는 OS 언어(ko로 시작하면 한국어, 그 밖은 영어). getLocale()은 ready 전에는 빈 글이라 선호 언어·Intl로 잇는다
function uiLang() {
  let l = '';
  try { l = app.getLocale(); } catch {}
  if (!l) try { l = (app.getPreferredSystemLanguages() || [])[0] || ''; } catch {}
  if (!l) try { l = Intl.DateTimeFormat().resolvedOptions().locale; } catch {}
  return langOfLocale(l);
}
let problem = null;
try {
  const t = pick(path.resolve(__dirname, '..'), process.argv.slice(2), process.env);
  if (t.error) throw Object.assign(new Error(t.error), { pick: t });
  const child = spawn(t.exe, t.args, { cwd: t.cwd, env: t.env, detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
} catch (e) { problem = (e && e.pick) || String((e && e.message) || e); }
if (problem && process.env.ATRIUM_LAUNCHER_QUIET !== '1') {
  try { const lang = uiLang(); const T = textOf(lang); dialog.showErrorBox('Atrium', `${T.failed}\n\n${errorText(problem, lang)}\n\n${T.hint}`); } catch {}
}
app.exit(problem ? 1 : 0);
