// P422: 사람 CLI(atrium.mjs·atrium-update·atrium-remote)가 글 언어를 고르는 길. 판 설정은 판 기록(SQLite) 안이라
// 백엔드가 판 언어를 데이터 폴더의 작은 파일(board-lang)에 적어 두고(뜰 때와 설정을 바꿀 때), CLI는 그 파일을 읽는다.
// 백엔드가 꺼져 있어도 마지막 판 언어를 따른다. 고르는 차례: env ATRIUM_LANG(판이 띄운 세션) → board-lang 파일 → en.
import fs from 'node:fs';
import path from 'node:path';
import { langOf, envLang } from './lang.mjs';

export const BOARD_LANG_FILE = 'board-lang';
const fileOf = (cfg) => path.join(cfg.dataDir, BOARD_LANG_FILE);
export function writeBoardLang(cfg, lang) {
  try { const l = langOf(lang); const f = fileOf(cfg); if (readBoardLang(cfg) !== l) fs.writeFileSync(f, l + '\n'); } catch {}
}
export function readBoardLang(cfg) {
  try { const v = fs.readFileSync(fileOf(cfg), 'utf8').trim(); return v ? langOf(v) : null; } catch { return null; }
}
export function cliLang(cfg, env = process.env) {
  const e = envLang(env, null);
  if (e) return e;
  return (cfg && cfg.dataDir && readBoardLang(cfg)) || 'en';
}
