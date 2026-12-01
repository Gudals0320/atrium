// P404: 설치 폴더의 창 실행기(launcher)가 띄울 창 고르기. Node 기본 모듈만 쓴다(설치 폴더에는 node_modules가 없다).
// launch.mjs·real.mjs와 같은 일: current.json이 가리키는 버전의 Electron을 그 app 폴더(".")로, 부모 Claude Code 표시 변수와 ELECTRON_RUN_AS_NODE를 뺀 환경으로 띄운다.
// 설치된 버전은 이미 빌드되어 있으므로(설치·업데이트의 verify) 빌드 검사는 하지 않는다. 준비되지 않았으면 { error }
'use strict';
const fs = require('fs');
const path = require('path');

const TAG_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/; // backend/src/update.mjs와 같다
const CLEAN_RE = /^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/; // real.mjs cleanEnv와 같다
// P422: 오류 글은 OS 언어로 고른다(창 실행기는 판 설정을 읽지 못한다). pick은 { error(영어), code, detail }을 내고 main.cjs가 errorText로 고른다. ko는 P422 전 한국어 반쪽 그대로
const TEXT = {
  en: {
    no_install: (d) => `No installed version: ${d}`,
    bad_tag: (d) => `Bad version name in current.json: ${d}`,
    not_ready: (d) => `Version folder not ready: ${d}`,
    failed: 'Could not start Atrium',
    hint: 'Run Atrium.cmd in the install folder to see the details.',
  },
  ko: { no_install: (d) => `설치된 버전이 없습니다: ${d}`, bad_tag: (d) => `current.json의 버전 이름이 맞지 않습니다: ${d}`, not_ready: (d) => `버전 폴더가 준비되지 않았습니다: ${d}`, failed: 'Atrium을 띄우지 못했습니다', hint: '설치 폴더의 Atrium.cmd로 띄우면 자세한 까닭이 보입니다' },
};
// 언어 값(locale 문자열): ko로 시작하면 ko, 그 밖은 en
const langOfLocale = (l) => (/^ko\b/i.test(String(l || '')) ? 'ko' : 'en');
const textOf = (lang) => TEXT[lang === 'ko' ? 'ko' : 'en'];
const fail = (code, detail) => ({ error: TEXT.en[code](detail), code, detail });
// pick의 오류를 lang 글로. code가 없는 오류는 그 글 그대로
function errorText(r, lang) { return r && r.code && TEXT.en[r.code] ? textOf(lang)[r.code](r.detail) : String((r && r.error) || r || ''); }

function pick(dir, argv, env, exists, read) {
  exists = exists || fs.existsSync;
  read = read || ((f) => fs.readFileSync(f, 'utf8'));
  const curFile = path.join(dir, 'current.json');
  let cur = null;
  try { cur = JSON.parse(read(curFile)); } catch {}
  if (!cur || !cur.current) return fail('no_install', curFile);
  const tag = String(cur.current);
  if (!TAG_RE.test(tag)) return fail('bad_tag', tag);
  const root = path.join(dir, tag, 'app');
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!exists(exe) || !exists(path.join(root, 'dist', 'index.html'))) return fail('not_ready', path.join(dir, tag));
  const args = ['.', ...(argv || []).filter((a) => a !== '--dev')];
  return { exe, args, cwd: root, env: Object.fromEntries(Object.entries(env || process.env).filter(([k]) => !CLEAN_RE.test(k))) };
}
module.exports = { pick, errorText, textOf, langOfLocale, TEXT, TAG_RE, CLEAN_RE };
