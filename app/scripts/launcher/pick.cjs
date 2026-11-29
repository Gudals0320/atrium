// P404: 설치 폴더의 창 실행기(launcher)가 띄울 창 고르기. Node 기본 모듈만 쓴다(설치 폴더에는 node_modules가 없다).
// launch.mjs·real.mjs와 같은 일: current.json이 가리키는 버전의 Electron을 그 app 폴더(".")로, 부모 Claude Code 표시 변수와 ELECTRON_RUN_AS_NODE를 뺀 환경으로 띄운다.
// 설치된 버전은 이미 빌드되어 있으므로(설치·업데이트의 verify) 빌드 검사는 하지 않는다. 준비되지 않았으면 { error }
'use strict';
const fs = require('fs');
const path = require('path');

const TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/; // backend/src/update.mjs와 같다
const CLEAN_RE = /^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/; // real.mjs cleanEnv와 같다

function pick(dir, argv, env, exists, read) {
  exists = exists || fs.existsSync;
  read = read || ((f) => fs.readFileSync(f, 'utf8'));
  const curFile = path.join(dir, 'current.json');
  let cur = null;
  try { cur = JSON.parse(read(curFile)); } catch {}
  if (!cur || !cur.current) return { error: `설치된 버전이 없습니다 / No installed version: ${curFile}` };
  const tag = String(cur.current);
  if (!TAG_RE.test(tag)) return { error: `current.json의 버전 이름이 맞지 않습니다 / Bad version name: ${tag}` };
  const root = path.join(dir, tag, 'app');
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!exists(exe) || !exists(path.join(root, 'dist', 'index.html'))) return { error: `버전 폴더가 준비되지 않았습니다 / Version folder not ready: ${path.join(dir, tag)}` };
  const args = ['.', ...(argv || []).filter((a) => a !== '--dev')];
  return { exe, args, cwd: root, env: Object.fromEntries(Object.entries(env || process.env).filter(([k]) => !CLEAN_RE.test(k))) };
}
module.exports = { pick, TAG_RE, CLEAN_RE };
