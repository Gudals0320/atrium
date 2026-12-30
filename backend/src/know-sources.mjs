// P364: atrium know의 원천 목록. 워크스페이스 뿌리(본 저장소 체크아웃)에서 읽기만 한다.
// - 추적되는 글(md·txt): 문서(doc), docs/log(log), experiments·.atrium/records(record, 이름에 review·검토가 있으면 review)
// - 추적되는 코드: 주석만(code)
// - git 밖 기록: docs/(따로 받은 저장소여도), experiments/, .atrium/records/의 글 파일
// - 판 DB: 그 워크스페이스 세션들의 work_units.spec, unit_tries.done_text, 결정·할 일 카드(db)
// - k2: .atrium/의 글 전부(추적 여부와 상관없이). 정본(BRIEF·ARCH·testing·topics/**)은 canon, log/·private/(git 밖 옛 기록 보관)는 log,
//   records/는 record·review, briefs/는 record, 그 밖(PLAN·README 등)은 doc. progress/·merge/와 json은 넣지 않는다
// - k2: 루트 .ignore(gitignore 문법)와 .atrium/know.json "ignore"(같은 문법의 줄 배열)에 맞는 경로는 넣지 않는다(연구 저장소의 legacy/ 같은 보관 폴더)
// 빼는 것: 대화 기록(~/.claude/projects), 바이너리, 큰 파일(MAX_BYTES), node_modules·빌드 결과, 비밀 같은 이름의 파일.
// worker thread(know-worker.mjs) 안에서 돈다: git·파일 읽기가 동기라 판의 이벤트 고리를 막지 않게.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ownerOfPath, ownerOfName, unitsIn, redact, isCanonPath, ignoreRules, ignoreMatcher } from './know-text.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS as KNOW_TEXTS } from './texts/know.mjs'; // P423: 카드 글 칸 이름(en·ko)
const TK = makeT(KNOW_TEXTS, 'know');

export const MAX_BYTES = 1024 * 1024; // 이보다 큰 파일은 넣지 않는다
export const MAX_FILES = 60000;
const TEXT_EXT = new Set(['.md', '.markdown', '.txt']);
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.css', '.scss', '.cs', '.py', '.sh', '.ps1', '.psm1', '.rs', '.go', '.c', '.h', '.cc', '.cpp', '.hpp', '.java', '.kt', '.swift', '.rb', '.php', '.lua', '.yml', '.yaml', '.toml']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', '.next', '.cache', 'generated', 'target', '__pycache__', '.venv', 'venv', 'bower_components']);
// git 밖 기록을 찾는 폴더(워크스페이스 뿌리 기준)
export const LOCAL_ROOTS = ['docs', 'experiments', '.atrium']; // k2: .atrium 전체(records·log·private·topics가 git 밖이어도)
const SECRET_NAME = /^(?:\.env(?:\..*)?|.*credential.*|.*secrets?(?:\.[a-z]+)?|.*private[-_]?key.*|auth\.json|.*\.pem|.*\.key|.*\.p12|.*\.pfx)$/i;

const ext = (p) => path.posix.extname(p).toLowerCase();
const skippedPath = (rel) => rel.split('/').some((s, i, a) => (i < a.length - 1 && SKIP_DIRS.has(s))) || SECRET_NAME.test(path.posix.basename(rel));
// 경로 → 종류 | null(넣지 않음)
export function kindOf(rel, tracked = true) {
  if (skippedPath(rel)) return null;
  const e = ext(rel);
  if (/^\.atrium\//i.test(rel)) { // k2
    if (!TEXT_EXT.has(e) || /^\.atrium\/(?:progress|merge|worktrees)\//i.test(rel)) return null;
    if (isCanonPath(rel)) return 'canon';
    if (/^\.atrium\/(?:log|private)\//i.test(rel)) return 'log';
    if (/^\.atrium\/briefs\//i.test(rel)) return 'record';
    if (!/^\.atrium\/records\//i.test(rel)) return 'doc';
  }
  if (TEXT_EXT.has(e)) {
    if (/^docs\/log\//i.test(rel)) return 'log';
    if (/^(?:experiments|\.atrium\/records)\//i.test(rel)) {
      const base = path.posix.basename(rel);
      // 시험 폴더의 txt는 대부분 화면·이벤트 캡처와 시험 출력이라(이 저장소에서 2,421개·22MB) 기록·보고·검토·메모 이름일 때만 넣는다. md는 모두
      if (e === '.txt' && !/record|report|review|summary|notes?|memo|result|findings|보고|검토|기록|결과|메모/i.test(base)) return null;
      return /review|검토/i.test(base) ? 'review' : 'record';
    }
    return 'doc';
  }
  if (tracked && CODE_EXT.has(e)) return 'code';
  return null;
}

export function gitOut(root, args, { maxBuffer = 256 * 1024 * 1024 } = {}) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', '--no-optional-locks', '-C', root, ...args], { encoding: 'utf8', windowsHide: true, maxBuffer, timeout: 120000 });
  return r.status === 0 ? r.stdout : null;
}
export const isRepo = (root) => (gitOut(root, ['rev-parse', '--is-inside-work-tree']) || '').trim() === 'true';

// 짓는 차례(P408): 처음 짓기를 상한에서 끊으면 앞의 것만 색인에 든다. 방향 잡기에 쓰는 문서부터, 코드 주석, 기록 순
const KIND_RANK = { canon: -1, doc: 0, log: 1, code: 2, review: 3, record: 4 };
const docRank = (rel) => (/^(?:readme|claude|agents)[^/]*$/i.test(rel) ? 0 : /^(?:docs|\.atrium)\/[^/]+$/i.test(rel) ? 1 : 2); // k6: .atrium/ 뿌리 글(PLAN·README)도
// 추적되는 파일(git ls-files) + 추적 안 되고 무시되지 않는 파일(P408) + git 밖 기록 폴더의 글 → [{ rel, kind, tracked }](짓는 차례로)
// P408: 새 리포는 판이 만든 빈 첫 커밋 뒤 한동안 거의 모든 파일이 추적되지 않는다(첫 물음이 빈 색인을 찾았다). 그래서 git이 무시하지 않는 파일은
// 추적 여부와 상관없이 같은 규칙(글·코드 주석)으로 넣는다. tracked는 git 이력 날짜를 쓸지만 가른다
// k2: 저장소의 know 선언(.atrium/know.json). 없거나 깨졌으면 null
export const readKnowJson = (root) => knowJsonOf(root).json;
// k19(#22 M4): 없음과 깨짐을 가른다 → { json, bad }(bad: 깨졌으면 오류 위치 'line 3 column 5'·'position 40'·'unreadable', 아니면 null).
//   파싱 오류 글 전체는 파일 내용 조각(한국어 포함)을 싣기도 해서 위치만 남긴다
export function knowJsonOf(root) {
  let text; try { text = fs.readFileSync(path.join(root, '.atrium', 'know.json'), 'utf8'); } catch { return { json: null, bad: null }; }
  try { return { json: JSON.parse(text.replace(/^\uFEFF/, '')), bad: null }; } catch (e) { return { json: null, bad: (/line \d+ column \d+|position \d+/.exec(e.message) || ['unreadable'])[0] }; }
}
// k2: 색인에서 뺄 경로 판정(루트 .ignore + know.json "ignore") → (rel, isDir) → boolean
export function ignoreOf(root, j = readKnowJson(root)) {
  let lines = [];
  try { lines = fs.readFileSync(path.join(root, '.ignore'), 'utf8').replace(/^\uFEFF/, '').split('\n'); } catch {}
  const extra = j && Array.isArray(j.ignore) ? j.ignore.filter((x) => typeof x === 'string') : [];
  return ignoreMatcher(ignoreRules([...lines, ...extra]));
}
export function listFiles(root) {
  const out = []; const seen = new Set();
  const ignored = ignoreOf(root);
  const add = (rel, tracked) => { if (seen.has(rel) || out.length >= MAX_FILES || ignored(rel)) return; const k = kindOf(rel, tracked); if (!k) return; seen.add(rel); out.push({ rel, kind: k, tracked }); };
  const repo = isRepo(root);
  if (repo) for (const rel of (gitOut(root, ['ls-files', '-z']) || '').split('\0')) if (rel) add(rel, true);
  const untracked = [];
  if (repo) for (const rel of (gitOut(root, ['ls-files', '-z', '--others', '--exclude-standard']) || '').split('\0')) if (rel && !seen.has(rel)) untracked.push(rel);
  for (const rel of untracked) { const before = out.length; add(rel, true); if (out.length > before) out[out.length - 1].tracked = false; }
  const walk = (relDir, allowCode) => {
    let ents; try { ents = fs.readdirSync(path.join(root, relDir), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.length >= MAX_FILES) return;
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !ignored(rel, true) && !/^\.atrium\/(?:progress|merge|worktrees)$/i.test(rel)) walk(rel, allowCode); }
      else if (e.isFile()) add(rel, allowCode);
    }
  };
  if (repo) { for (const r of LOCAL_ROOTS) walk(r, false); }
  else walk('', true); // git이 아닌 폴더 워크스페이스: 폴더 전체(코드도)
  const at = new Map(out.map((f, i) => [f, i]));
  out.sort((x, y) => (KIND_RANK[x.kind] ?? 9) - (KIND_RANK[y.kind] ?? 9) || (x.kind === 'doc' ? docRank(x.rel) - docRank(y.rel) : 0) || at.get(x) - at.get(y));
  return { repo, files: out };
}

// git 이력 → 파일마다 처음 생긴 때·마지막 바뀐 때, 커밋 제목의 단위 번호. 지난번 HEAD에서 이어 읽는다(조상이 아니면 처음부터)
export function scanGitLog(idx, root, full = false) {
  const head = (gitOut(root, ['rev-parse', 'HEAD']) || '').trim();
  if (!head) return { head: null, commits: 0 };
  const old = idx.meta('gitHead');
  if (old === head && !full) return { head, commits: 0 };
  let range = head;
  if (old && !full && spawnSync('git', ['-C', root, 'merge-base', '--is-ancestor', old, head], { windowsHide: true }).status === 0) range = `${old}..${head}`;
  else idx.clearGit();
  const log = gitOut(root, ['log', '--no-renames', '--name-only', '--format=%x1e%H%x1f%ct%x1f%s', range]) || '';
  let n = 0;
  for (const block of log.split('\x1e')) {
    if (!block.trim()) continue;
    const [first, ...files] = block.split('\n');
    const [sha, ct, subject = ''] = first.split('\x1f');
    if (!sha || !ct) continue;
    const t = Number(ct) * 1000; n++;
    idx.putCommit(sha, t, redact(subject).slice(0, 300), unitsIn(subject));
    for (const f of files) if (f.trim()) idx.noteGitFile(f.trim(), t);
  }
  idx.setMeta('gitHead', head);
  return { head, commits: n };
}

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
// 파일 → { text, size, mtime, born } | null(없음·큼·바이너리)
export function readText(abs) {
  let st; try { st = fs.statSync(abs); } catch { return null; }
  if (!st.isFile() || st.size > MAX_BYTES) return { skip: true, st };
  const buf = fs.readFileSync(abs);
  if (buf.subarray(0, 4096).includes(0)) return { skip: true, st };
  return { text: buf.toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n'), st };
}
export const tokenOf = (st) => `${st.size}:${Math.floor(st.mtimeMs)}`;
export const bornOf = (st) => (st.birthtimeMs > 0 ? Math.min(st.birthtimeMs, st.mtimeMs) : st.mtimeMs);
// 경로의 단위(docs/log/p364-know.md, experiments/p364/…, .atrium/records/p364-u1/…, backend/test/p364.test.mjs)
export const ownerOf = (rel) => ownerOfPath(rel);

// ---------- 판 DB 행 → 원천 ----------
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
// 결정·할 일 카드의 글. 사람의 답은 "사용자: …" 줄로 넣는다(색인으로는 찾되 발췌·열기에서는 가려진다)
// P423: lang = 칸 이름의 말. 색인은 ko로 짓고(값이 굳는다) 열기(know open)는 부른 세션의 말로 다시 짓는다. 발췌는 dbLabels로 바꾼다
export function decisionText(r, lang = 'ko') {
  const L = (k) => TK(lang, k);
  const opts = Array.isArray(json(r.options)) ? json(r.options) : [];
  const cmds = Array.isArray(json(r.cmds)) ? json(r.cmds) : [];
  return [r.question, ...(opts.length ? [`${L('dbOptions')}: ${opts.join(' | ')}`] : []), ...(r.why ? [`${L('dbContext')}: ${r.why}`] : []), ...cmds.map((c) => `${L('dbCommand')}: ${c}`),
    ...(r.answer ? String(r.answer).split('\n').map((l) => `${L('dbUser')}: ${l}`) : [])].filter(Boolean).join('\n');
}
// P423: 색인에 든 카드 글(ko 칸 이름)의 발췌를 lang 말로: 줄 머리(발췌 첫머리, 이은 줄 ⏎ 뒤, 잘린 앞 …)의 칸 이름만 바꾼다
const DB_KEYS = ['dbOptions', 'dbContext', 'dbCommand', 'dbUser'];
const DB_HEAD = new RegExp(`(^|⏎ |…)(${DB_KEYS.map((k) => TK('ko', k)).join('|')}): `, 'g');
export function dbLabels(text, lang = 'ko') {
  if (lang === 'ko' || !text) return text;
  const to = Object.fromEntries(DB_KEYS.map((k) => [TK('ko', k), TK(lang, k)]));
  return String(text).replace(DB_HEAD, (m, pre, w) => `${pre}${to[w]}: `);
}
// boardRowsOf 결과 → [{ path, kind: 'db', born, changed, unit, heading, text }]
export function boardSources(rows) {
  const name = (id) => rows.sessions.get(id) || null;
  const out = [];
  const unitOfText = (t) => { const us = unitsIn(t); return us.size === 1 ? [...us][0] : null; };
  for (const u of rows.units) {
    if (!u.spec || !u.spec.trim()) continue;
    const who = name(u.to_session);
    out.push({ path: `db:work_units/${u.id}`, born: u.created_at, changed: u.created_at, unit: ownerOfName(who) || unitOfText(u.spec), heading: `일 ${u.id} → ${who || '?'}`, text: u.spec });
  }
  for (const t of rows.tries) {
    if (!t.done_text || !t.done_text.trim()) continue;
    const who = name(t.session_id);
    const at = t.ended_at || 0;
    out.push({ path: `db:unit_tries/${t.id}`, born: at, changed: at, unit: ownerOfName(who) || unitOfText(t.done_text), heading: `done ${t.result || ''} ${who || '?'} (일 ${t.unit_id})`.replace(/\s+/g, ' '), text: t.done_text });
  }
  for (const d of rows.decisions) {
    if (!d.question) continue;
    const who = d.name || name(d.session_id);
    out.push({ path: `db:decisions/${d.id}`, born: d.created_at, changed: d.answered_at || d.created_at, unit: ownerOfName(who), heading: `${d.kind && d.kind !== 'decision' ? `할 일(${d.kind})` : '결정'} #${d.id} ${who || ''}`.trim(), text: decisionText(d) });
  }
  return out;
}
