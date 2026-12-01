// P257: 문서 점검(판이 돌리는 정적 점검). 옛 scripts/check-docs.mjs(ledger 훅)를 판 안으로 옮겼다. git 훅·Claude Code 훅 없이 모든 하네스에서 돈다.
// - 보는 것: 파일별·합계 크기 예산, 허락한 파일 꼴(git 안의 마크다운만: git ls-files, .git/info/exclude로 뺀 기록은 보지 않는다),
//   PLAN의 세 절(지금 / 다음 / 열린 결정), PLAN에 남은 끝남 표시, BRIEF 정한 것 표 행 길이, HEAD보다 커졌는지(git diff만 읽어서).
// - 어겨도 막지 않는다. 판이 지휘 세션의 다음 지시나 done 알림에 한 줄 경고를 붙인다(doc-watch.mjs).
// - 문서 자리는 워크스페이스마다 정한다: 워크스페이스 뿌리의 .atrium/docs.json { dir, budgets, total, leads, off }.
//   없으면 <dir>/.docs-budget.json·뿌리의 .docs-budget.json(옛 예산 파일, "docs/ARCH.md" 꼴 키)을 읽는다. dir 기본은 docs.
//   문서 자리가 따로 받은 git 저장소(<dir>/.git, 공개 저장소의 비공개 문서)면 그 안의 파일 목록과 HEAD는 그 저장소에서 읽는다.
// - .atrium/은 늦게 만든다(첫 위임 때, 사람이 켤 때). git 밖에 두려고 .git/info/exclude에 줄을 더한다(.gitignore가 아니다).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/docs.mjs';

// P420: 글은 받는 쪽 언어로(texts/docs.mjs). 내보내는 함수의 lang 기본값 'ko'는 이 파일 밖 부르는 곳(scripts/check-docs.mjs, 옛 시험)이 그대로 한국어를 받게 한다
const t = makeT(TEXTS, 'docs');

export const ATRIUM_DIR = '.atrium';
export const DOCS_CONFIG = '.atrium/docs.json';
export const DOC_DEFAULTS = {
  dir: 'docs',
  // 뿌리 파일(CLAUDE.md·AGENTS.md)은 뿌리 기준, 그 밖은 문서 자리 기준 이름
  budgets: { 'CLAUDE.md': 4000, 'AGENTS.md': 4000, 'BRIEF.md': 20000, 'ARCH.md': 40000, 'PLAN.md': 15000, 'testing.md': 8000, 'README.md': 12000 },
  total: 70000,
  rootAllow: ['README.md', 'README.ko.md', 'CHANGELOG.md', 'CLAUDE.md', 'AGENTS.md', 'LICENSE.md'],
  docsAllow: ['README.md', 'BRIEF.md', 'ARCH.md', 'PLAN.md', 'testing.md'],
  docsDirs: ['research', 'experiments', 'log'],
  briefRowMax: 500,
  growth: { 'BRIEF.md': 500, 'ARCH.md': 1000 }, // HEAD보다 이만큼 넘게 커지면 경고(문장 하나를 고쳐 쓰는 몇십 자는 괜찮다)
};
const ROOT_FILES = ['CLAUDE.md', 'AGENTS.md'];
const LIVE = ['BRIEF.md', 'ARCH.md', 'PLAN.md', 'testing.md', 'README.md'];
const MD = /\.(md|mdx|markdown)$/i;
// P346: 영어 틀(atrium docs init, 화면 언어 en)의 Now / Next / Open decisions도 세 절로 본다
const PLAN_H2 = /^(지금|다음|Now|Next)(\s*[:：].*)?$|^(열린 결정|Open decisions)$/i;
const PLAN_ALIASES = { now: ['지금', 'now'], next: ['다음', 'next'], open: ['열린 결정', 'open decisions'] }; // 절 코드 → 알아보는 이름(ko·en 절 이름 감지). 없는 절 이름은 texts/docs.mjs가 언어별로
const PLAN_DONE = /끝남|끝났다|완료했다|\(P\d+[a-z]?\)/g;

const norm = (s) => String(s).replace(/\r\n/g, '\n');
export const countChars = (s) => [...norm(s)].length;
const fmt = (n) => Number(n).toLocaleString('en-US');
const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const readJson = (p) => { const t = readText(p); if (t == null) return null; try { return JSON.parse(t.replace(/^﻿/, '')); } catch (e) { return { __bad: e.message }; } };

function git(cwd, args, timeout = 8000) {
  return new Promise((res) => execFile('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: cleanGitEnv() }, (err, out) => res(err ? null : String(out))));
}
// 훅 안 등에서 넘어온 GIT_DIR·GIT_INDEX_FILE이 다른 저장소를 가리키지 않게 지운다
function cleanGitEnv() { return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))); }

// 설정 → { ok, config, source, note }. 잘못된 설정은 기본값으로 돌고 note에 까닭(점검 결과의 한 줄)
export function loadDocConfig(root) {
  const config = { ...DOC_DEFAULTS, budgets: { ...DOC_DEFAULTS.budgets }, growth: { ...DOC_DEFAULTS.growth }, leads: [], off: false, explicit: false, ownFiles: [] };
  let source = null; let note = null;
  const own = readJson(path.join(root, DOCS_CONFIG));
  let user = null;
  let noteVars = null;
  if (own && own.__bad) noteVars = { file: DOCS_CONFIG, error: own.__bad };
  else if (own) { user = own; source = DOCS_CONFIG; }
  if (typeof (user && user.dir) === 'string' && user.dir.trim()) config.dir = user.dir.trim().replace(/\\/g, '/').replace(/^\.\/|\/+$/g, '') || '.';
  if (!user) {
    for (const rel of [config.dir + '/.docs-budget.json', '.docs-budget.json']) {
      const j = readJson(path.join(root, rel));
      if (j && j.__bad) { noteVars = { file: rel, error: j.__bad }; break; }
      if (j) { user = j; source = rel; break; }
    }
  }
  if (user) {
    for (const [k0, v] of Object.entries(user.budgets || {})) {
      const k = k0.startsWith(config.dir + '/') ? k0.slice(config.dir.length + 1) : k0; // 옛 키 "docs/ARCH.md"
      if (Number.isFinite(v) && v > 0) { config.budgets[k] = v; if (!(k in DOC_DEFAULTS.budgets)) config.ownFiles.push(k); }
    }
    if (Number.isFinite(user.total) && user.total > 0) config.total = user.total;
    if (Array.isArray(user.leads)) config.leads = user.leads.map((x) => String(x).replace(/^@/, '')).filter(Boolean);
    if (user.off === true) config.off = true;
    for (const k of ['docsAllow', 'docsDirs', 'rootAllow']) if (Array.isArray(user[k])) config[k] = user[k].map(String);
    // P334: .atrium/docs.json을 손으로 둔 워크스페이스는 BRIEF·ARCH·PLAN이 없어도 점검한다(off가 아니면). 예산에 적은 파일은 그 저장소의 살아 있는 문서다:
    //   docsAllow를 따로 주지 않았으면 허락 목록에 더하고 합계에 센다
    if (source === DOCS_CONFIG) config.explicit = true;
    if (!Array.isArray(user.docsAllow)) for (const k of config.ownFiles) if (!k.includes('/') && !ROOT_FILES.includes(k) && !config.docsAllow.includes(k)) config.docsAllow = [...config.docsAllow, k];
  }
  if (noteVars) note = t('ko', 'note.badConfig', noteVars); // note는 옛 꼴(한국어), noteVars로 다른 언어를 다시 짓는다
  return { config, source, note, noteVars };
}

// 문서 자리의 꼴 → { docsAbs, privateRepo, present }. present: 살아 있는 문서(BRIEF·ARCH·PLAN) 가운데 하나라도 있다
export function docPlace(root, config) {
  const docsAbs = path.resolve(root, config.dir);
  const privateRepo = config.dir !== '.' && exists(path.join(docsAbs, '.git'));
  const present = ['BRIEF.md', 'ARCH.md', 'PLAN.md'].some((f) => exists(path.join(docsAbs, f)));
  return { docsAbs, privateRepo, present };
}

// 점검이 켜졌는가: 꺼 두지 않았고, 살아 있는 문서(BRIEF·ARCH·PLAN)가 있거나 .atrium/docs.json을 손으로 두었다(P334)
export const activeOf = (config, place) => !config.off && (place.present || !!config.explicit);
// 이 워크스페이스에서 점검을 하는가
export function docsOn(root) {
  if (!root) return false;
  const { config } = loadDocConfig(root);
  return activeOf(config, docPlace(root, config));
}

// git 안의 마크다운 목록(따로 받은 문서 저장소면 그 저장소에서). git이 아니면 폴더를 한 겹만 본다
async function listFiles(root, config, place) {
  const out = new Set();
  const lsRoot = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ':(glob)*.md', ...(place.privateRepo || config.dir === '.' ? [] : [':(glob)' + config.dir + '/**'])]);
  if (lsRoot != null) for (const f of lsRoot.split('\0').filter(Boolean)) out.add(f);
  else for (const f of safeDir(root)) if (MD.test(f)) out.add(f);
  if (place.privateRepo) {
    const ls = await git(place.docsAbs, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    if (ls != null) for (const f of ls.split('\0').filter(Boolean)) out.add(config.dir + '/' + f);
  } else if (lsRoot == null && config.dir !== '.') {
    for (const f of safeDir(place.docsAbs)) out.add(config.dir + '/' + f);
  }
  return [...out];
}
function safeDir(dir) { try { return fs.readdirSync(dir, { withFileTypes: true }).map((d) => d.isDirectory() ? d.name + '/x' : d.name); } catch { return []; } }

// HEAD보다 늘어난 글자 수(git diff만 읽는다). 저장소가 아니거나 HEAD에 없으면 null
async function growthOf(repo, rel) {
  const out = await git(repo, ['diff', '--no-color', '--no-ext-diff', '--unified=0', 'HEAD', '--', rel]);
  if (out == null) return null;
  let add = 0, del = 0;
  for (const l of norm(out).split('\n')) {
    if (l.startsWith('+++') || l.startsWith('---')) continue;
    if (l.startsWith('+')) add += countChars(l.slice(1)) + 1;
    else if (l.startsWith('-')) del += countChars(l.slice(1)) + 1;
  }
  return add - del;
}

function h2s(text) { return norm(text).split('\n').filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim()); }

// 점검 → { root, on, dir, privateRepo, source, note, noteVars, rows: [{ file, chars, budget, over }], total, problems: [{ code, file, key, vars, text, short }] }
// P420: 문제는 열쇠(key)와 값(vars)을 남기고 text·short는 lang으로 짓는다. 다른 언어로는 localizeDocs·problemText·problemShort가 다시 짓는다
export async function checkDocs(root, { config: given = null, lang = 'ko' } = {}) {
  const loaded = given ? { config: given, source: 'given', note: null, noteVars: null } : loadDocConfig(root);
  const { config } = loaded;
  const place = docPlace(root, config);
  const res = { root, on: activeOf(config, place), dir: config.dir, privateRepo: place.privateRepo, source: loaded.source, note: loaded.noteVars ? t(lang, 'note.badConfig', loaded.noteVars) : loaded.note, noteVars: loaded.noteVars || null, rows: [], total: { chars: 0, budget: config.total, over: false }, problems: [] };
  if (!res.on) return res;
  const P = (code, file, key, vars) => res.problems.push(makeProblem(code, file, key, vars, lang));
  const dirRel = (f) => config.dir === '.' ? f : config.dir + '/' + f;
  const abs = (f) => ROOT_FILES.includes(f) ? path.join(root, f) : path.join(place.docsAbs, f);
  const shown = (f) => ROOT_FILES.includes(f) ? f : dirRel(f);

  // 1. 예산
  for (const [f, budget] of Object.entries(config.budgets)) {
    const tx = readText(abs(f));
    if (tx == null) continue;
    const chars = countChars(tx);
    if (ROOT_FILES.includes(f) || LIVE.includes(f) || (config.ownFiles || []).includes(f)) res.total.chars += chars; // P334: docs.json 예산에 적은 파일도 합계에
    const over = chars > budget;
    res.rows.push({ file: shown(f), chars, budget, over });
    if (over) P('budget', shown(f), 'budget', { shown: shown(f), name: f, chars, budget });
  }
  if (res.total.chars > config.total) { res.total.over = true; P('total', null, 'total', { chars: res.total.chars, budget: config.total }); }

  // 2. 허락한 파일 꼴(git 안의 마크다운만)
  const files = await listFiles(root, config, place);
  for (const rel of files) {
    if (!MD.test(rel)) continue;
    const parts = rel.split('/');
    const inDocs = config.dir === '.' ? parts.length <= 2 : rel.startsWith(config.dir + '/');
    if (config.dir === '.' && parts.length === 1) {
      if (!config.rootAllow.includes(rel) && !config.docsAllow.includes(rel)) P('shape', rel, 'shapeRoot', { rel });
      continue;
    }
    if (parts.length === 1) { if (!config.rootAllow.includes(rel)) P('shape', rel, 'shapeRoot', { rel }); continue; }
    if (!inDocs) continue;
    const sub = config.dir === '.' ? parts : rel.slice(config.dir.length + 1).split('/');
    if (sub.length === 1) { if (!config.docsAllow.includes(sub[0])) P('shape', rel, 'shapeTop', { place: dirRel(''), rel, allow: config.docsAllow.join(', ') }); }
    else if (!config.docsDirs.includes(sub[0])) P('shape', rel, 'shapeDir', { place: dirRel(''), folder: dirRel(sub[0]), rel, dirs: config.docsDirs.join(', ') });
  }

  // 3·4. PLAN의 세 절과 끝남 표시
  const plan = readText(path.join(place.docsAbs, 'PLAN.md'));
  if (plan != null) {
    const hs = h2s(plan);
    const bad = hs.filter((h) => !PLAN_H2.test(h));
    if (bad.length) P('plan_sections', dirRel('PLAN.md'), 'planSections', { plan: dirRel('PLAN.md'), n: bad.length, heads: bad.slice(0, 3) });
    const missing = Object.keys(PLAN_ALIASES).filter((w) => !hs.some((h0) => { const h = h0.toLowerCase(); return PLAN_ALIASES[w].some((a) => h === a || h.startsWith(a + ':') || h.startsWith(a + '：') || h.startsWith(a + ' ')); }));
    if (missing.length) P('plan_missing', dirRel('PLAN.md'), 'planMissing', { plan: dirRel('PLAN.md'), missing });
    const done = norm(plan).match(PLAN_DONE);
    if (done) P('plan_done', dirRel('PLAN.md'), 'planDone', { plan: dirRel('PLAN.md'), n: done.length, marks: [...new Set(done)].slice(0, 4).join(', ') });
  }

  // 5. BRIEF 정한 것 표 행
  const brief = readText(path.join(place.docsAbs, 'BRIEF.md'));
  if (brief != null) {
    const long = norm(brief).split('\n').filter((l) => l.startsWith('|') && countChars(l) > config.briefRowMax);
    if (long.length) P('brief_row', dirRel('BRIEF.md'), 'briefRow', { brief: dirRel('BRIEF.md'), max: config.briefRowMax, n: long.length, sample: long[0].slice(0, 40) });
  }

  // 6. HEAD보다 커졌는가(git diff만)
  const repo = place.privateRepo ? place.docsAbs : root;
  for (const [f, slack] of Object.entries(config.growth)) {
    if (!exists(abs(f))) continue;
    const rel = place.privateRepo ? f : path.relative(root, abs(f)).split(path.sep).join('/');
    const g = await growthOf(repo, rel);
    if (g != null && g > slack) P('growth', shown(f), 'growth', { shown: shown(f), name: f, g, slack });
  }
  return res;
}

// P420: 문제 하나 → { code, file, key, vars, text, short }(text·short는 lang)
function makeProblem(code, file, key, vars, lang) {
  return { code, file, key, vars, text: t(lang, 'p.' + key, vars), short: t(lang, 'p.' + key + '.short', vars) };
}
// 문제의 글을 lang으로(열쇠가 없는 문제, 예: 시험의 가짜 점검은 있는 글 그대로)
export const problemText = (p, lang = 'ko') => (p && p.key && p.vars ? t(lang, 'p.' + p.key, p.vars) : p && p.text);
export const problemShort = (p, lang = 'ko') => (p && p.key && p.vars ? t(lang, 'p.' + p.key + '.short', p.vars) : p && p.short);
// 점검 결과를 lang으로 다시 짓는다(판이 워크스페이스마다 한 번 돌린 결과를 받는 쪽 언어로 보인다)
export function localizeDocs(res, lang = 'ko') {
  if (!res || typeof res !== 'object') return res;
  return { ...res, ...(res.noteVars ? { note: t(lang, 'note.badConfig', res.noteVars) } : {}), problems: (res.problems || []).map((p) => ({ ...p, text: problemText(p, lang), short: problemShort(p, lang) })) };
}

// 문제 묶음의 서명(같은 문제면 다시 알리지 않는다)
export const problemSig = (res) => (res && res.problems && res.problems.length ? res.problems.map((p) => p.code + ':' + (p.file || '')).sort().join('|') : '');

// 한 줄 경고(막지 않는다). 앞의 둘만 보이고 나머지는 수. P420: 받는 세션의 언어(lang)
export const WARN_MAX = 300;
export const shapeTail = (lang = 'ko') => t(lang, 'warn.shapeTail');
export const SHAPE_TAIL = shapeTail('ko');
export function warnLine(res, lang = 'ko') {
  if (!res || !res.problems || !res.problems.length) return null;
  const ps = res.problems;
  const head = ps.slice(0, 2).map((p) => problemShort(p, lang)).join('; ');
  const more = ps.length > 2 ? t(lang, 'warn.more', { n: ps.length - 2 }) : '';
  // P334: 허락 밖 파일이 있으면 "일 결과면 .atrium/records/로"를 더한다(잘려도 이 꼬리는 남게)
  const tail = ps.some((p) => p.code === 'shape') ? shapeTail(lang) : '';
  let line = t(lang, 'warn.line', { head, more });
  if (line.length + tail.length > WARN_MAX) line = line.slice(0, WARN_MAX - tail.length - 1) + '…';
  return line + tail;
}

// 판이 싣는 짧은 규칙. done 알림에 붙는다(지휘 세션이 처음 받는 done에는 RULES, 그 뒤로는 한 줄). P420: 받는 지휘 세션의 언어(lang)
// P346: 문서는 그것을 바꾼 코드가 합쳐진 뒤 지휘 세션이 고친다(문서 자리가 따로 받은 저장소일 수 있어 "같은 커밋"을 요구하지 않는다)
export const DOC_FIX_WHEN = t('ko', 'rule.fixWhen');
export const docDoneLine = (lang = 'ko') => t(lang, 'rule.doneLine');
export const DOC_DONE_LINE = docDoneLine('ko');
export function docRules(dir = 'docs', lang = 'ko') {
  const d = dir === '.' ? '' : dir + '/';
  return t(lang, 'rule.all', { d, fixWhen: t(lang, 'rule.fixWhen') });
}
// 일 머리 셋째 줄 끝(일을 받는 쪽: 문서는 고치지 않고 보고만). lang: 일을 받는 세션의 언어
export const workerTail = (dir = 'docs', lang = 'ko') => t(lang, 'rule.workerTail', { dir });

// .atrium/을 만들고 git 밖에 둔다(.git/info/exclude). → { created, excluded, exclude }
export function ensureAtriumDir(root) {
  const r = { created: false, excluded: false, exclude: null };
  if (!root || !exists(root)) return r;
  const dir = path.join(root, ATRIUM_DIR);
  if (!exists(dir)) { fs.mkdirSync(dir, { recursive: true }); r.created = true; }
  const ex = excludeFileOf(root);
  if (!ex) return r;
  r.exclude = ex;
  const cur = readText(ex) ?? '';
  const has = norm(cur).split('\n').some((l) => /^\/?\.atrium\/?$/.test(l.trim()));
  if (!has) {
    fs.mkdirSync(path.dirname(ex), { recursive: true });
    fs.appendFileSync(ex, (cur && !cur.endsWith('\n') ? '\n' : '') + '# Atrium: board folder (outside git)\n/.atrium/\n');
    r.excluded = true;
  }
  return r;
}
// 뿌리의 .git이 폴더면 그 info/exclude, 파일(gitdir: …, 워크트리·하위 모듈)이면 공통 git 폴더의 info/exclude
export function excludeFileOf(root) {
  const g = path.join(root, '.git');
  let st; try { st = fs.statSync(g); } catch { return null; }
  if (st.isDirectory()) return path.join(g, 'info', 'exclude');
  const m = /^gitdir:\s*(.+)$/m.exec(readText(g) || '');
  if (!m) return null;
  const gitDir = path.resolve(root, m[1].trim());
  const common = (readText(path.join(gitDir, 'commondir')) || '').trim();
  return path.join(common ? path.resolve(gitDir, common) : gitDir, 'info', 'exclude');
}

// 사람이 읽는 결과(atrium docs, scripts/check-docs.mjs). P420: lang은 읽는 쪽(부른 세션, 창은 판 언어). 문제 글도 lang으로 다시 짓는다
export function reportLines(res, lang = 'ko') {
  const note = res.noteVars ? t(lang, 'note.badConfig', res.noteVars) : res.note;
  if (!res.on) return [t(lang, 'r.off', { why: note || t(lang, 'r.offWhy', { dir: res.dir, file: DOCS_CONFIG }) })];
  const lines = [t(lang, 'r.head', { dir: res.dir, priv: !!res.privateRepo, source: res.source })];
  if (note) lines.push(t(lang, 'r.note', { note }));
  const over = t(lang, 'r.over');
  for (const r of res.rows) lines.push('  ' + r.file.padEnd(18) + ' ' + fmt(r.chars).padStart(8) + ' / ' + fmt(r.budget).padStart(8) + (r.over ? over : ''));
  lines.push('  ' + t(lang, 'r.total').padEnd(18) + ' ' + fmt(res.total.chars).padStart(8) + ' / ' + fmt(res.total.budget).padStart(8) + (res.total.over ? over : ''));
  if (!res.problems.length) lines.push(t(lang, 'r.none'));
  else { lines.push(t(lang, 'r.some', { n: res.problems.length })); for (const p of res.problems) lines.push('- ' + problemText(p, lang)); }
  return lines;
}

// ---------- P346: 문서 시작(atrium docs init, 판 API docs.init) ----------
// 살아 있는 문서가 없는 저장소에 BRIEF·ARCH·PLAN 틀을 만들고 .atrium/docs.json에 예산을 적어 점검을 켠다.
// - 없는 파일만 만든다. 있는 파일은 절대 덮지 않는다(건너뛴 것으로 알린다).
// - 틀은 제목과 한 줄 풀이만(문서 규칙: BRIEF 정한 것 표, ARCH 지금 구조, PLAN 지금 / 다음 / 열린 결정). 화면 언어(ko | en)를 따른다.
// - docs.json: 만든 문서와 CLAUDE.md·AGENTS.md(있으면)·문서 자리의 기존 *.md를 예산과 함께 적는다. 기존 문서는 지금 크기보다 넉넉히.
//   있던 docs.json은 사람이 적은 값을 그대로 두고 빠진 예산만 더한다(off는 지운다: init이 곧 켜기다).
export const INIT_KINDS = { brief: 'BRIEF.md', arch: 'ARCH.md', plan: 'PLAN.md' };
export const DOC_TEMPLATES = {
  ko: {
    'BRIEF.md': '# BRIEF\n\n이 저장소가 왜 있고 무엇을 하며 무엇을 정했는가. 지금 상태만 담고, 바뀌면 그 문장·행을 다시 쓴다(덧붙이지 않는다).\n\n## 왜\n\n## 무엇\n\n## 정한 것\n\n| 주제 | 정한 것 | 까닭 |\n|---|---|---|\n',
    'ARCH.md': '# ARCH\n\n코드·데이터·흐름의 지금 구조. 길을 찾는 데 필요한 것만 적고, 조율 값(수치·상한)과 지난 경위는 적지 않는다.\n',
    'PLAN.md': '# PLAN\n\n지금 하는 일, 다음 할 일, 열린 결정. 끝난 일은 지우고, 정해진 결정은 BRIEF 정한 것 표의 행으로 옮긴다.\n\n## 지금\n\n## 다음\n\n## 열린 결정\n',
  },
  en: {
    'BRIEF.md': '# BRIEF\n\nWhy this repository exists, what it does, and what has been decided. Keep only the current state; when something changes, rewrite that sentence or row (do not append).\n\n## Why\n\n## What\n\n## Decided\n\n| Topic | Decision | Reason |\n|---|---|---|\n',
    'ARCH.md': '# ARCH\n\nThe current structure of the code, data and flows. Only what is needed to find your way; no tuning values (numbers, limits) and no history.\n',
    'PLAN.md': '# PLAN\n\nWhat is being done now, what comes next, and open decisions. Delete finished work; move settled decisions into a row of the BRIEF decision table.\n\n## Now\n\n## Next\n\n## Open decisions\n',
  },
};
// 지금 크기보다 넉넉한 예산(천 자 단위로 올림)
export const roomyBudget = (chars, floor = 0) => Math.max(floor, Math.ceil((chars * 1.25 + 1000) / 1000) * 1000);
// --only "brief,arch" → ['BRIEF.md', 'ARCH.md']. 모르는 이름은 오류
export function parseOnly(only, lang = 'ko') {
  if (only == null || only === '' || only === true) return Object.values(INIT_KINDS);
  const list = (Array.isArray(only) ? only : String(only).split(/[,\s]+/)).map((x) => String(x).trim().toLowerCase().replace(/\.md$/, '')).filter(Boolean);
  const bad = list.filter((x) => !INIT_KINDS[x]);
  if (bad.length || !list.length) throw Object.assign(new Error(t(lang, 'init.badOnly', { bad: bad.join(', ') })), { code: 'bad_request' });
  return [...new Set(list.map((x) => INIT_KINDS[x]))];
}
// 문서 자리 이름 다듬기. 저장소 밖(.., 절대 경로)은 받지 않는다
export function normDocDir(dir, lang = 'ko') {
  const d = String(dir || 'docs').trim().replace(/\\/g, '/').replace(/^\.\/|\/+$/g, '') || '.';
  if (path.isAbsolute(d) || /^[a-zA-Z]:/.test(d) || d.split('/').includes('..')) throw Object.assign(new Error(t(lang, 'init.badDir', { dir })), { code: 'bad_request' });
  return d;
}
export const initNext = (lang = 'ko') => [t(lang, 'init.next1'), t(lang, 'init.next2'), t(lang, 'init.next3')];
export const INIT_NEXT = initNext('ko');
// → { dir, created: [상대 경로], skipped: [상대 경로], config: DOCS_CONFIG, budgets, total, lang, next, lines }
// P420: lang은 틀의 언어(판 언어), msgLang은 lines·next·오류의 언어(읽는 쪽: 부른 세션, 창은 판 언어). msgLang이 없으면 lang
export function initDocs(root, { dir = null, only = null, lang = 'en', msgLang = null } = {}) {
  const ml = msgLang === 'ko' || msgLang === 'en' ? msgLang : (lang === 'ko' ? 'ko' : 'en');
  if (!root || !exists(root)) throw Object.assign(new Error(t(ml, 'init.noRoot')), { code: 'not_found' });
  const cfgPath = path.join(root, DOCS_CONFIG);
  const cur = readJson(cfgPath);
  if (cur && cur.__bad) throw Object.assign(new Error(t(ml, 'init.badConfig', { file: DOCS_CONFIG, error: cur.__bad })), { code: 'bad_config' });
  const d = normDocDir(dir || (cur && typeof cur.dir === 'string' && cur.dir.trim() ? cur.dir : 'docs'), ml);
  const files = parseOnly(only, ml);
  const tpl = DOC_TEMPLATES[lang === 'ko' ? 'ko' : 'en'];
  const docsAbs = path.resolve(root, d);
  const rel = (f) => (d === '.' ? f : d + '/' + f);
  const created = []; const skipped = [];
  for (const f of files) {
    const abs = path.join(docsAbs, f);
    if (exists(abs)) { skipped.push(rel(f)); continue; }
    fs.mkdirSync(docsAbs, { recursive: true });
    fs.writeFileSync(abs, tpl[f], { flag: 'wx' }); // wx: 그새 생긴 파일도 덮지 않는다
    created.push(rel(f));
  }
  // 예산: 사람이 적은 값은 그대로, 빠진 것만
  const next = cur && typeof cur === 'object' ? { ...cur } : {};
  next.dir = d; delete next.off;
  const budgets = { ...(next.budgets || {}) };
  const keyOf = (k) => (k.startsWith(d + '/') ? k.slice(d.length + 1) : k);
  const have = new Set(Object.keys(budgets).map(keyOf));
  let sum = 0;
  const note = (key, abs, floor) => {
    const t = readText(abs); if (t == null) return;
    const chars = countChars(t); sum += chars;
    if (!have.has(key)) { budgets[key] = roomyBudget(chars, floor); have.add(key); }
  };
  for (const f of ROOT_FILES) note(f, path.join(root, f), DOC_DEFAULTS.budgets[f]);
  for (const f of Object.values(INIT_KINDS)) note(f, path.join(docsAbs, f), DOC_DEFAULTS.budgets[f]);
  if (d !== '.') for (const ent of (() => { try { return fs.readdirSync(docsAbs, { withFileTypes: true }); } catch { return []; } })()) {
    if (!ent.isFile() || !MD.test(ent.name) || Object.values(INIT_KINDS).includes(ent.name)) continue;
    note(ent.name, path.join(docsAbs, ent.name), DOC_DEFAULTS.budgets[ent.name] || 0);
  }
  next.budgets = budgets;
  if (!(Number.isFinite(next.total) && next.total > 0)) next.total = roomyBudget(sum, DOC_DEFAULTS.total);
  ensureAtriumDir(root);
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2) + '\n');
  const steps = initNext(ml);
  const lines = [
    t(ml, 'init.done', { dir: d, tpl: lang === 'ko' ? 'ko' : 'en', created: created.join(', '), skipped: skipped.join(', ') }),
    t(ml, 'init.config', { file: DOCS_CONFIG }),
    t(ml, 'init.nextHead'), ...steps.map((l, i) => '  ' + (i + 1) + '. ' + l),
  ];
  return { dir: d, created, skipped, config: DOCS_CONFIG, budgets, total: next.total, lang: lang === 'ko' ? 'ko' : 'en', next: steps, lines };
}
// docs.json의 off를 켜고 끈다(dir을 주면 그 자리). 읽지 못한 설정은 빈 것에서
export function setDocsOff(root, off, dir = null) {
  const file = path.join(root, DOCS_CONFIG);
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { cur = {}; }
  const next = { ...cur, ...(dir ? { dir } : {}), off };
  if (!off) delete next.off;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n');
  return next;
}
// 문서 시작 알림을 보낼 저장소인가: git 워크스페이스이고, 살아 있는 문서(BRIEF·ARCH·PLAN)도 docs.json(옛 예산 파일 포함)도 없다
export function needsDocStart(root) {
  if (!root || !excludeFileOf(root)) return false;
  const { config, source, note } = loadDocConfig(root);
  if (source || note || config.off || exists(path.join(root, DOCS_CONFIG))) return false;
  return !docPlace(root, config).present;
}
// P420: 받는 지휘 세션의 언어(lang)
export const docStartLine = (lang = 'ko') => t(lang, 'start.line');
export const DOC_START_LINE = docStartLine('ko');
