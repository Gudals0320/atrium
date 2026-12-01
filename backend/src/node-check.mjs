// 이슈 #18: 지원하는 Node 버전 확인. 백엔드(main.mjs), atrium CLI(bin/atrium.mjs), 업데이트 미리 보기(update-verify.mjs)가
// 다른 모듈을 불러오기 전에 부른다. 그래서 이 파일은 node: 내장 모듈만 쓴다(패키지를 불러오지 않는다).
// - Node 22.13.0은 경로에 한글이 있으면 패키지(ws)를 불러올 때 0xC0000005로 끝난다(22.14.0에서 고쳐짐).
//   이 확인은 ws를 부르기 전에 돌아서, 그 Node에서도 까닭을 남기고 끝난다
// - 압축된 Codex 기록(.jsonl.zst)을 읽는 zlib zstd는 22.15.0부터 있다
// - Node 24.10~24.13은 한글·공백 경로에서 백엔드 시험(p119·p159) 프로세스가 0xC0000409로 끝난다(24.14.0부터 없음, 영문 경로는 없음)
// 그래서 범위는 "^22.15.0 || >=24.14.0"(backend/package.json의 engines.node가 정한다)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');

// backend/package.json의 engines.node(예: ">=22.15"). 읽지 못하면 null
export function engineRange(file = PKG) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).engines?.node || null; } catch { return null; }
}
// engines 범위의 한 비교: ">=24.14.0", "<23", "^22.15.0"(=">=22.15.0 <23.0.0"), "22.15.0"(같음). 모르는 꼴이면 null
const verOf = (s) => { const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(s || '').trim()); return m ? [+m[1], +(m[2] || 0), +(m[3] || 0)] : null; };
const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
function comparators(part) {
  const out = [];
  for (const tok of part.trim().split(/\s+/).filter(Boolean)) {
    const m = /^(>=|<=|>|<|=|\^)?(.+)$/.exec(tok);
    const v = m && verOf(m[2]);
    if (!v) return null;
    if (m[1] === '^') out.push(['>=', v], ['<', [v[0] + 1, 0, 0]]);
    else out.push([m[1] || '=', v]);
  }
  return out.length ? out : null;
}
const OPS = { '>=': (c) => c >= 0, '>': (c) => c > 0, '<': (c) => c < 0, '<=': (c) => c <= 0, '=': (c) => c === 0 };
// engines 범위(이 저장소가 쓰는 꼴: 비교들을 띄어 쓴 묶음을 "||"로 잇는다). 모르는 꼴이면 통과
export function nodeSatisfies(version, range) {
  if (!range) return true;
  const sets = String(range).split('||').map(comparators);
  if (sets.some((s) => !s)) return true;
  const have = verOf(String(version || '').trim().replace(/[-+].*$/, '')) || [0, 0, 0];
  return sets.some((set) => set.every(([op, v]) => OPS[op](cmp(have, v))));
}
// P422: 글은 lang(en 기본, ko)으로 고른다. 이 파일은 node: 모듈만 쓰므로(위) texts 사전 대신 작은 표를 둔다. ko는 P422 전 글 그대로
const TEXT = {
  en: { caret: (major, v) => `${v} or a later ${major}.x`, atLeast: (v) => `${v} or later`, or: ', or ', problem: (version, need) => `Unsupported Node version (${version}). Required: ${need} (https://nodejs.org/)` },
  ko: { caret: (major, v) => `${major}.x는 ${v} 이상`, atLeast: (v) => `${v} 이상`, or: ', 또는 ', problem: (version, need) => `지원하지 않는 Node 버전입니다(${version}). 필요한 버전: ${need}(https://nodejs.org/)` },
};
const textOf = (lang) => (String(lang || '').toLowerCase() === 'ko' ? TEXT.ko : TEXT.en);
// 범위를 사람이 읽을 글로: "^22.15.0 || >=24.14.0" → "22.x from 22.15, or 24.14 or later"(ko: "22.x는 22.15 이상, 또는 24.14 이상")
const short = (v) => (v[2] ? v.join('.') : `${v[0]}.${v[1]}`);
export function rangeText(range, lang = 'en') {
  const T = textOf(lang);
  return String(range).split('||').map((p) => {
    const t = p.trim();
    let m = /^\^(.+)$/.exec(t);
    if (m && verOf(m[1])) { const v = verOf(m[1]); return T.caret(v[0], short(v)); }
    m = /^>=\s*(.+)$/.exec(t);
    if (m && verOf(m[1])) return T.atLeast(short(verOf(m[1])));
    return t;
  }).join(T.or);
}
// 이 확인은 판 설정·판 언어 파일을 읽기 전(설치·시작 때)이라 판 밖 글처럼 고른다: env ATRIUM_LANG(판이 띄운 세션), 없으면 OS 지역 설정(ko로 시작하면 ko)
export function nodeLang(env = process.env) {
  const v = env.ATRIUM_LANG || env.MTASK_LANG;
  if (v) return String(v).trim().toLowerCase() === 'ko' ? 'ko' : 'en';
  try { return /^ko\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ko' : 'en'; } catch { return 'en'; }
}
// 맞지 않으면 사람에게 보일 한 줄, 맞으면 null
export function nodeProblem(version = process.versions.node, range = engineRange(), lang = nodeLang()) {
  if (nodeSatisfies(version, range)) return null;
  return textOf(lang).problem(version, rangeText(range, lang));
}
