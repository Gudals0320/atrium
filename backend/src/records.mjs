// P334: 일 기록(atrium done ok|failed "<보고>" --record <파일>). 조사·감사·제안·측정·인계 같은 긴 일의 결과물은 저장소 문서(docs/)로 커밋하지 않고
//   판이 워크스페이스 주 체크아웃의 .atrium/records/<세션 이름>-<일 ID>/로 복사해 둔다(워크트리를 치워도 남게. records/는 .atrium/.gitignore로 git 밖, K1).
// - 받는 파일: 그 세션의 작업 폴더·제 워크트리(rt.home)·워크스페이스 뿌리·주 체크아웃과 OS 임시 폴더(tempRoot, 사람 결정 2026-12-22) 안의 보통 파일만
//   (진짜 경로로 본다: 정션·심볼릭 링크로 밖을 가리키면 거절). 임시 폴더는 기록과 레인 근거에만 연다. 지시서(--brief)와 원격 세션은 받지 않는다.
//   .git 안, 비밀 같은 이름(.env, 키·인증서, id_rsa, secret·token·password·credential이 든 이름)은 거절한다. 파일 하나 RECORD_FILE_MAX, 한 일에 RECORD_FILES_MAX개까지.
// - 일(work_units.records)에 { dir, files: [{ name, bytes }], at }를 남기고, 위 세션이 받는 done 글에 "기록 <경로>"가 붙고,
//   창(PC 카드·휴대폰)이 그 세션의 마지막 기록을 눌러 연다(records.read).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ATRIUM_DIR, ensureAtriumDir } from './doc-check.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/records.mjs';

// P420: 글은 받는 쪽 언어로(texts/records.mjs). lang 기본값 'ko'는 이 파일 밖 부르는 곳(work-units.mjs·lane-contract.mjs)이 lang을 넘기기 전까지 지금 글 그대로이게 한다
const t = makeT(TEXTS, 'records');

export const RECORDS_DIR = ATRIUM_DIR + '/records';
export const BRIEFS_DIR = ATRIUM_DIR + '/briefs'; // P510: 지시서 기록(work-units.mjs saveBrief, 같은 복사 규칙)
export const RECORD_FILE_MAX = 2 * 1024 * 1024;
export const RECORD_FILES_MAX = 20;
export const RECORD_LINES_MAX = 5; // 알림에 보이는 파일 줄 수(나머지는 폴더 한 줄)

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const slash = (p) => String(p).split(path.sep).join('/');
const real = (p) => { try { return fs.realpathSync.native(p); } catch { try { return fs.realpathSync(p); } catch { return null; } } };
const low = (p) => (process.platform === 'win32' ? slash(p).toLowerCase() : slash(p));
// a가 dir 안(같거나 아래)인가
export function inside(a, dir) { const x = low(a).replace(/\/+$/, ''), d = low(dir).replace(/\/+$/, ''); return x === d || x.startsWith(d + '/'); }

// 기록·근거로 받는 임시 폴더. b.tempDir은 시험이 자리를 바꿀 때만 쓴다(판은 os.tmpdir())
export const tempRoot = (b) => (b && b.tempDir) || os.tmpdir();

// 비밀 같은 이름(파일 이름 기준)
const SECRET_NAMES = [
  /^\.env(\..*)?$/i, /^\.?(npmrc|netrc|pypirc|pgpass|git-credentials)$/i, /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc|gpg|crt|cer)$/i,
  /secret|credential|passw(or)?d|token|api[-_]?key|private[-_]?key/i,
];
export const secretName = (name) => SECRET_NAMES.some((r) => r.test(String(name || '')));

// 주 체크아웃: 뿌리의 .git이 폴더면 그 뿌리, 파일(gitdir: …, 워크트리)이면 공통 git 폴더(…/.git)의 부모. git이 아니면 그 폴더
export function mainCheckoutOf(root) {
  if (!root) return null;
  const g = path.join(root, '.git');
  let st; try { st = fs.statSync(g); } catch { return root; }
  if (st.isDirectory()) return root;
  let txt = ''; try { txt = fs.readFileSync(g, 'utf8'); } catch { return root; }
  const m = /^gitdir:\s*(.+)$/m.exec(txt);
  if (!m) return root;
  const gitDir = path.resolve(root, m[1].trim());
  let common = ''; try { common = fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim(); } catch {}
  const c = common ? path.resolve(gitDir, common) : gitDir;
  return path.basename(c).toLowerCase() === '.git' ? path.dirname(c) : root;
}

// 기록 폴더 이름: <세션 이름>-<일 ID>(파일 이름에 못 쓰는 글자는 -)
export function recordFolder(name, unitId) {
  const n = String(name || 'session').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'session';
  return n + '-' + String(unitId || 'unit').replace(/[^\w-]+/g, '');
}

// 받은 경로들을 검사한다 → [{ src, name, bytes }]. roots: 받는 폴더들(진짜 경로로 비교). temp: 함께 받는 임시 폴더(없으면 받지 않는다)
// P420: lang = 부른 세션의 언어. ko 글은 lane-contract.mjs·work-units.mjs가 낱말을 바꿔 다시 쓰므로 바꾸지 않는다
export function checkRecordFiles(paths, roots, { fileMax = RECORD_FILE_MAX, filesMax = RECORD_FILES_MAX, lang = 'ko', temp = null } = {}) {
  const list = (Array.isArray(paths) ? paths : [paths]).filter((p) => p != null && String(p).trim()).map(String);
  if (!list.length) return [];
  if (list.length > filesMax) throw apiError('bad_request', t(lang, 'rec.tooMany', { n: list.length, max: filesMax }));
  const okRoots = [...new Set((roots || []).filter(Boolean).map(real).filter(Boolean))];
  if (!okRoots.length) throw apiError('bad_request', t(lang, 'rec.noRoots'));
  const tempReal = temp ? real(temp) : null;
  if (tempReal) okRoots.push(tempReal);
  const out = [];
  for (const p of list) {
    if (!path.isAbsolute(p)) throw apiError('bad_request', t(lang, 'rec.notAbs', { p }));
    const r = real(p);
    if (!r) throw apiError('bad_request', t(lang, 'rec.missing', { p }));
    let st; try { st = fs.statSync(r); } catch (e) { throw apiError('bad_request', t(lang, 'rec.unreadable', { p, error: e.message })); }
    if (!st.isFile()) throw apiError('bad_request', t(lang, 'rec.notFile', { p }));
    if (!okRoots.some((d) => inside(r, d))) throw apiError('bad_request', t(lang, 'rec.outside', { p, temp: !!temp }));
    if (low(r).split('/').some((seg) => seg === '.git' || seg === '.ssh')) throw apiError('bad_request', t(lang, 'rec.gitSsh', { p }));
    const name = path.basename(r);
    if (secretName(name)) throw apiError('bad_request', t(lang, 'rec.secret', { name }));
    if (st.size > fileMax) throw apiError('bad_request', t(lang, 'rec.tooBig', { name, size: st.size, max: fileMax }));
    out.push({ src: r, name, bytes: st.size });
  }
  return out;
}

// 검사한 파일을 주 체크아웃의 .atrium/records/<폴더>/로 복사한다 → { dir, files: [{ name, bytes }], at }
export function copyRecords(files, main, folder, { now = Date.now(), base = RECORDS_DIR } = {}) {
  if (!files.length) return null;
  ensureAtriumDir(main); // .atrium/을 만들고 런타임 폴더(records/ 등)는 git 밖(.atrium/.gitignore)에
  const dir = path.join(main, base, folder);
  fs.mkdirSync(dir, { recursive: true });
  const used = new Set(fs.readdirSync(dir).map((n) => n.toLowerCase()));
  const done = [];
  for (const f of files) {
    let name = f.name; const ext = path.extname(name); const base = name.slice(0, name.length - ext.length);
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}-${i}${ext}`; // 같은 이름은 -2, -3
    used.add(name.toLowerCase());
    fs.copyFileSync(f.src, path.join(dir, name));
    done.push({ name, bytes: f.bytes });
  }
  return { dir: slash(dir), files: done, at: now };
}

// 모든 워커 atrium done 보고 자동 기록(done.md) 본문 생성(2026-12-31 사용자 결정)
const SPEC_SUMMARY_MAX = 1500;
export function formatDoneRecord({ unitId, session, result, at = Date.now(), branch = null, target = null, tip = null, spec = '', text = '', attached = [] } = {}) {
  const iso = new Date(at).toISOString();
  const meta = [
    `# Done Report: ${unitId || ''}`,
    '',
    `- Unit: \`${unitId || ''}\``,
    `- Worker: \`@${session || 'unknown'}\``,
    `- Result: \`${result || ''}\``,
    `- Timestamp: \`${iso}\``,
  ];
  if (branch) meta.push(`- Branch: \`${branch}\``);
  if (target) meta.push(`- Target: \`${target}\``);
  if (tip) meta.push(`- Commit: \`${tip}\``);

  const specStr = String(spec || '').trim();
  const specClip = specStr.length > SPEC_SUMMARY_MAX ? specStr.slice(0, SPEC_SUMMARY_MAX) + '…' : specStr;
  const body = String(text || '').trim();
  const parts = [meta.join('\n')];
  if (specClip) parts.push(`## Prompt\n\n${specClip}`);
  parts.push(`## Report\n\n${body}`);
  if (Array.isArray(attached) && attached.length) {
    const list = attached.map((f) => `- \`${f.name}\`${f.bytes != null ? ` (${f.bytes} B)` : ''}`).join('\n');
    parts.push(`## Attached Records\n\n${list}`);
  }
  return parts.join('\n\n') + '\n';
}

// done.md를 주 체크아웃의 .atrium/records/<폴더>/에 원자적으로 쓰고 기존 --record 목록과 합친다.
// --record 첨부 파일이 있으면 기존 카드 열기 호환성을 위해 첨부 파일을 앞에, done.md를 뒤에 둔다.
export function writeDoneRecord(main, folder, content, { now = Date.now(), base = RECORDS_DIR, existing = null } = {}) {
  ensureAtriumDir(main);
  const dir = existing && existing.dir ? existing.dir : path.join(main, base, folder);
  fs.mkdirSync(dir, { recursive: true });
  const prevFiles = existing && Array.isArray(existing.files) ? existing.files : [];
  const used = new Set(prevFiles.map((f) => String(f.name || '').toLowerCase()));
  let name = 'done.md';
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `done-${i}.md`;
  const dest = path.join(dir, name);
  const tmp = path.join(dir, `.${name}.${process.pid}.${now}.${crypto.randomBytes(3).toString('hex')}.tmp`);
  const buf = Buffer.from(String(content ?? ''), 'utf8');
  try {
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dest);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
  return { dir: slash(dir), files: [...prevFiles, { name, bytes: buf.length }], at: existing && existing.at ? existing.at : now };
}

// 알림 줄: "기록 <경로>"(파일마다, RECORD_LINES_MAX개까지. 넘으면 폴더 한 줄). P420: lang = done 알림을 받는 세션의 언어
export function recordLines(rec, lang = 'ko') {
  if (!rec || !rec.files || !rec.files.length) return [];
  const shown = rec.files.length > RECORD_LINES_MAX ? rec.files.slice(0, RECORD_LINES_MAX - 1) : rec.files;
  const lines = shown.map((f) => t(lang, 'rec.line', { path: `${rec.dir}/${f.name}` }));
  if (shown.length < rec.files.length) lines.push(t(lang, 'rec.more', { dir: rec.dir, n: rec.files.length - shown.length }));
  return lines;
}
// 요약(창)에 싣는 꼴
export const recordBrief = (unitId, rec) => (rec && rec.files && rec.files.length ? { unitId, dir: rec.dir, count: rec.files.length, files: rec.files.map((f) => f.name), at: rec.at } : null);

// 기록 파일 하나를 읽는다(창의 보기). 폴더 밖 이름은 거절. P420: lang = 판 언어(창)
export function readRecord(rec, name = null, { max = RECORD_FILE_MAX, lang = 'ko' } = {}) {
  if (!rec || !rec.files || !rec.files.length) throw apiError('not_found', t(lang, 'rec.none'));
  const f = name ? rec.files.find((x) => x.name === name) : rec.files[0];
  if (!f) throw apiError('not_found', t(lang, 'rec.notInRecord', { name }));
  const p = path.join(rec.dir, f.name);
  let buf; try { buf = fs.readFileSync(p); } catch (e) { throw apiError('not_found', t(lang, 'rec.readFail', { path: slash(p) })); }
  const clipped = buf.length > max;
  const body = clipped ? buf.subarray(0, max) : buf;
  const binary = body.subarray(0, 8000).includes(0);
  return { name: f.name, path: slash(p), bytes: buf.length, text: binary ? null : body.toString('utf8'), binary, clipped, markdown: /\.(md|markdown|mdx)$/i.test(f.name) };
}
