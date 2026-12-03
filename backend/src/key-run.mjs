// P444: 고른 키를 세션 env에 넣는 감싸개(bin/atrium-keys-run.mjs)의 argv 모양과 Windows 명령 풀기.
// 판은 키 값을 terminal.run env에 싣지 않는다(hc가 terminals.json restart_env에 평문으로 남긴다, p444 측정 1).
//   대신 [node, atrium-keys-run.mjs, --keys-dir, <data>/keys, --keys, A,B, --, ...원래 argv]로 띄우고, 감싸개가 DPAPI 암호문을 풀어 자식 env에만 넣는다.
//   argv에는 보관함 폴더와 이름만 들어가고 값은 없다. 키를 고르지 않은 세션의 argv·env는 지금과 같다(감싸지 않는다).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const KEYS_RUN_SCRIPT = 'atrium-keys-run.mjs';
export const KEYS_RUN_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', KEYS_RUN_SCRIPT);
const NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;

// 원래 argv → 감싼 argv. keys가 비면 원래 argv 그대로(바이트까지 같다)
export function wrapKeyedArgv({ node, script, keysDir }, keys, argv) {
  const names = [...new Set((keys || []).filter((n) => NAME_RE.test(n)))];
  if (!names.length || !node || !script || !keysDir) return argv;
  return [node, script, '--keys-dir', keysDir, '--keys', names.join(','), '--', ...argv];
}
// 감싼 argv인가: 둘째 낱말이 감싸개 스크립트이고 --가 있다
export function isKeyedArgv(argv) {
  return Array.isArray(argv) && argv.length > 2 && path.basename(String(argv[1] || '')).toLowerCase() === KEYS_RUN_SCRIPT && argv.indexOf('--') > 1;
}
// 감싼 argv → { argv: 원래 argv, keys, keysDir }. 감싸지 않았으면 null
export function unwrapKeyedArgv(argv) {
  if (!isKeyedArgv(argv)) return null;
  const sep = argv.indexOf('--');
  const head = argv.slice(2, sep);
  const opt = (f) => { const i = head.indexOf(f); return i >= 0 ? String(head[i + 1] || '') : ''; };
  return { argv: argv.slice(sep + 1), keys: opt('--keys').split(',').filter(Boolean), keysDir: opt('--keys-dir') };
}
// 프로세스 이름(node.exe)과 argv를 감싸개 안의 프로그램으로(이름 검사 /claude/·되살리기 argv가 보는 값)
export function unwrapProc(p) {
  const u = p && unwrapKeyedArgv(p.argv);
  if (!u || !u.argv.length) return p;
  return { ...p, name: path.basename(String(u.argv[0])), argv: u.argv };
}

// ---------- Windows 명령 풀기(감싸개 안에서) ----------
// 파일이 있나. Microsoft Store 앱 실행 별칭(%LOCALAPPDATA%\Microsoft\WindowsApps\pwsh.exe 따위)은 재분석 지점이라 stat이 EACCES로 실패한다
//   → lstat으로 있음만 본다(폴더가 아니면 실행할 수 있는 자리로 친다. CreateProcess는 별칭을 연다)
export function fileExists(f) {
  try { return fs.statSync(f).isFile(); } catch {}
  try { return !fs.lstatSync(f).isDirectory(); } catch { return false; }
}
// hc(terminal.run)처럼 첫 낱말을 PATH·PATHEXT로 찾는다. 경로가 있으면 그대로(확장자가 없으면 PATHEXT를 붙여 본다)
export function resolveCommand(cmd, env = process.env, exists = fileExists) {
  const get = (k) => env[Object.keys(env).find((x) => x.toUpperCase() === k)] || '';
  const exts = (get('PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const hasExt = !!path.extname(cmd);
  const tryOne = (base) => {
    if (hasExt && exists(base)) return base;
    for (const e of exts) if (exists(base + e)) return base + e;
    return null;
  };
  if (/[\\/]/.test(cmd) || path.isAbsolute(cmd)) return tryOne(cmd);
  for (const d of get('PATH').split(';')) { if (!d) continue; const f = tryOne(path.join(d.replace(/^"|"$/g, ''), cmd)); if (f) return f; }
  return null;
}
export const isBatch = (file) => /\.(cmd|bat)$/i.test(String(file || ''));

// 배치 파일 인자 하나(Rust std의 배치 규칙, hc가 .cmd에 넘기는 모양과 같다. p444 측정 3):
//   빈 값·끝이 \인 값·영문 숫자와 #$*+-./:?@\_ 밖의 ASCII 기호나 제어 문자가 있으면 따옴표로 싼다.
//   안의 "는 ""로(앞 \는 두 배), %는 %%cd:~,%로(환경 변수 펼침 막기), 끝 \는 닫는 따옴표 앞에서 두 배
export function batchArg(arg) {
  const s = String(arg);
  let quote = !s.length || s.endsWith('\\');
  for (const ch of s) { const c = ch.codePointAt(0); if ((c < 128 && !/[A-Za-z0-9#$*+\-./:?@\\_]/.test(ch)) || c < 32 || (c >= 0x7f && c <= 0x9f)) quote = true; }
  let out = quote ? '"' : '';
  let bs = 0;
  for (const ch of s) {
    if (ch === '\\') { bs++; out += ch; continue; }
    if (ch === '"') out += '\\'.repeat(bs) + '"';
    else if (ch === '%') out += '%%cd:~,';
    bs = 0;
    out += ch;
  }
  if (quote) out += '\\'.repeat(bs) + '"';
  return out;
}
// 배치 파일 실행 줄: cmd.exe /e:ON /v:OFF /d /c ""script" args". 줄바꿈 든 인자는 hc처럼 거부한다
export function batchCommandLine(script, args) {
  if (String(script).includes('"')) throw Object.assign(new Error('batch file path has a quote'), { code: 'bad_batch' });
  for (const a of args) if (/[\r\n]/.test(String(a))) throw Object.assign(new Error("is a batch file: it can't take an argument with a line break"), { code: 'bad_batch' });
  return `""${script}"${args.map((a) => ' ' + batchArg(a)).join('')}"`;
}
