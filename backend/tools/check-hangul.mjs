// P416 한글 줄 장부(cd backend && npm run check:hangul): 사람·에이전트·봇이 읽는 글을 짓는 파일에서 주석을 뗀 한글 줄 수를 파일마다 센다.
// 장부(tools/hangul-ledger.json)보다 늘면 떨어진다: 새 한국어 고정 글을 막는다(영어 판 사용자에게 한국어가 새는 것, P416 감사).
// 한국어 글은 백엔드 글 사전(backend/src/texts/의 ko 값, 언어별 두 벌 안내 *.ko.md)에 둔다. 거기는 세지 않는다.
// 장부는 줄기만 한다: 번역해 줄었으면 --write로 장부를 내린다(늘리는 --write는 거절, 꼭 늘려야 하면 --allow-grow와 까닭을 done 보고에).
// 한글을 알아보는 정규식(옛 머리·한국어 낱말 감지)과 코드 주석은 그대로 둔다(주석은 세지 않는다).
// 쓰기: node tools/check-hangul.mjs [--write [--allow-grow]] [--json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LEDGER = path.join(REPO, 'backend', 'tools', 'hangul-ledger.json');
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
// 세는 곳: 백엔드 src·bin(md 안내 포함), 창 main·renderer(사전 locales 빼고), 창 실행 스크립트
const ROOTS = ['backend/src', 'backend/bin', 'app/src', 'app/scripts/launcher', 'app/scripts/launch.mjs', 'app/scripts/real.mjs', 'app/scripts/make-shortcut.ps1'];
const SKIP = [/^backend\/src\/texts\//, /\.ko\.md$/, /^app\/src\/renderer\/locales\//, /(^|\/)AGENTS\.md$/]; // AGENTS.md: 사람마다 두는 git 밖 안내(있으면 이 시험이 늘 떨어져 진짜 늘어난 줄을 가렸다)
const EXT = /\.(mjs|cjs|js|jsx|md|ps1)$/;

// 주석을 뗀 글(줄 수는 그대로). 문자열·템플릿(${} 안 코드 포함)·정규식 리터럴을 지키고 // /* */ 주석만 뗀다
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);
export function codeOnly(src) {
  let out = '', i = 0, last = '';
  const n = src.length, modes = ['code'], depths = [0];
  const regexOk = () => !last || /[(,=:[!&|?{};+\-*%<>~^]$/.test(last) || REGEX_AFTER_WORD.has(last);
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (modes[modes.length - 1] === 'tpl') {
      if (c === '\\') { out += src.slice(i, i + 2); i += 2; continue; }
      if (c === '`') { out += c; i++; modes.pop(); depths.pop(); last = ')'; continue; }
      if (c === '$' && d === '{') { out += '${'; i += 2; modes.push('code'); depths.push(0); last = '('; continue; }
      out += c; i++; continue;
    }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; out += src.slice(i, end).replace(/[^\n]/g, ''); i = end; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < n && src[j] !== c && src[j] !== '\n') { if (src[j] === '\\') j++; j++; } out += src.slice(i, j + 1); i = j + 1; last = ')'; continue; }
    if (c === '`') { out += c; i++; modes.push('tpl'); depths.push(0); continue; }
    if (c === '/' && regexOk()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) break; j++; }
      j++; while (j < n && /[a-z]/i.test(src[j])) j++;
      out += src.slice(i, j); i = j; last = ')'; continue;
    }
    if (c === '{') depths[depths.length - 1]++;
    if (c === '}') { if (depths[depths.length - 1] === 0 && modes.length > 1) { out += c; i++; modes.pop(); depths.pop(); continue; } depths[depths.length - 1]--; }
    if (/[A-Za-z0-9_$]/.test(c)) { let j = i; while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++; last = src.slice(i, j); out += last; i = j; continue; }
    if (!/\s/.test(c)) last = c;
    out += c; i++;
  }
  return out;
}
// 파일 하나의 한글 줄(주석 뺌). md·ps1은 모든 줄(ps1 # 주석은 뺀다)
export function hangulLines(rel, text) {
  let body = text;
  if (/\.(mjs|cjs|js|jsx)$/.test(rel)) body = codeOnly(text);
  else if (/\.ps1$/.test(rel)) body = text.replace(/^\s*#.*$/gm, '');
  return body.split('\n').map((l, k) => [k + 1, l]).filter(([, l]) => HANGUL.test(l));
}
function walk(rel, out) {
  const abs = path.join(REPO, rel);
  let st; try { st = fs.statSync(abs); } catch { return; }
  if (st.isDirectory()) { for (const e of fs.readdirSync(abs)) walk(rel + '/' + e, out); return; }
  if (EXT.test(rel) && !SKIP.some((r) => r.test(rel))) out.push(rel);
}
export function scanFiles() { const out = []; for (const r of ROOTS) walk(r, out); return out.sort(); }
// { 파일: 한글 줄 수 } (0인 파일은 뺀다)
export function countAll() {
  const out = {};
  for (const rel of scanFiles()) { const n = hangulLines(rel, fs.readFileSync(path.join(REPO, rel), 'utf8')).length; if (n) out[rel] = n; }
  return out;
}
export const readLedger = () => JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
// 장부보다 는 파일 [{ file, now, ledger }]
export function grown(now = countAll(), ledger = readLedger()) {
  return Object.entries(now).filter(([f, c]) => c > (ledger[f] || 0)).map(([f, c]) => ({ file: f, now: c, ledger: ledger[f] || 0 }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const now = countAll();
  const ledger = fs.existsSync(LEDGER) ? readLedger() : {};
  const up = grown(now, ledger);
  if (a.includes('--write')) {
    if (up.length && !a.includes('--allow-grow')) { console.error('check:hangul: 장부를 늘리지 않는다(--allow-grow 없이):\n' + up.map((x) => `  ${x.file} ${x.ledger} → ${x.now}`).join('\n')); process.exit(1); }
    fs.writeFileSync(LEDGER, JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 1) + '\n');
    console.log(`check:hangul: 장부를 썼다(${Object.keys(now).length}파일, ${Object.values(now).reduce((x, y) => x + y, 0)}줄)`);
    process.exit(0);
  }
  const down = Object.entries(ledger).filter(([f, c]) => (now[f] || 0) < c).map(([f, c]) => `${f} ${c} → ${now[f] || 0}`);
  if (a.includes('--json')) { console.log(JSON.stringify({ now, grown: up, down }, null, 1)); process.exit(up.length ? 1 : 0); }
  const total = Object.values(now).reduce((x, y) => x + y, 0);
  console.log(`check:hangul — 주석 뺀 한글 줄 ${total}줄, ${Object.keys(now).length}파일(장부 ${Object.values(ledger).reduce((x, y) => x + y, 0)}줄)`);
  if (down.length) console.log('  줄었다(장부 내리기: node tools/check-hangul.mjs --write):\n' + down.map((x) => '    ' + x).join('\n'));
  if (up.length) {
    console.error('  늘었다(한국어 고정 글을 더함). 글은 backend/src/texts/의 사전(en·ko)으로 옮기고, 한글을 알아보는 정규식이면 장부를 --write --allow-grow로 올리고 까닭을 done 보고에:');
    for (const x of up) { console.error(`    ${x.file} ${x.ledger} → ${x.now}`); for (const [k, l] of hangulLines(x.file, fs.readFileSync(path.join(REPO, x.file), 'utf8')).slice(0, 8)) console.error(`      ${k}: ${l.trim().slice(0, 140)}`); }
    process.exit(1);
  }
}
