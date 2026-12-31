// P257: 문서 점검(판이 돌리는 정적 점검). 옛 scripts/check-docs.mjs(ledger 훅)를 판 안으로 옮겼다. git 훅·Claude Code 훅 없이 모든 하네스에서 돈다.
// - 문서 자리는 워크스페이스 뿌리의 .atrium/ 하나다(K1). 루트 마크다운·CLAUDE.md·사용자 docs/는 사용자 영역이라 보지 않는다.
//   설정은 .atrium/docs.json { budgets, total, topicBudget, leads, off, coverage, decisionSources }. 옛 dir(.atrium 밖, 예: docs)은 따르지 않고 한 줄 안내만 한다.
//   decisionSources(canon-drift): 결정이 나는 파일(저장소 상대 경로·글로브, 관할과 같은 globMatch 문법, 기본 빈 목록). 그 파일을 바꾼 커밋을
//   BRIEF 밀림의 결정으로 세고(doc-drift.mjs), 하위 가지가 바꿨으면 done의 관할 정본 줄에 한 줄을 더한다(land-plan.mjs canonOfChange).
// - 보는 것: 파일별·합계 크기 예산, .atrium/ 안의 허락한 꼴(git 안의 마크다운만: .atrium/.gitignore로 뺀 런타임 폴더는 보지 않는다),
//   PLAN의 세 절(지금 / 다음 / 열린 결정), PLAN에 남은 끝남 표시, BRIEF 정한 것 표 행 길이, HEAD보다 커졌는지(git diff만 읽어서),
//   topics/ 주제 정본: 파일당 상한(합계 밖), 공통 꼴(# 제목, 관할: 줄, 세 절), ARCH.md 링크가 없는 주제(orphan_topic),
//   깨졌거나 know.json이 걷은·대체한 것을 가리키는 근거 포인터(stale_pointer), HEAD에 있던 포인터가 선언 없이 사라짐(lost_evidence),
//   k19: .atrium/know.json 선언 자체(bad_know_json, know_entry_dropped, now_pointer_private, now_pointer_stale).
//   k27(#22 M21): 상한의 TOPIC_NEAR 이상이고 상한을 넘지 않은 topic(topic_near)과 공개 클론에서 열리지 않는 근거 포인터 수(localOnly)는 문제가 아니라 알림이다(notices·localOnly, 결과 줄에만).
// - 어겨도 막지 않는다. 판이 지휘 세션의 다음 지시나 done 알림에 한 줄 경고를 붙인다(doc-watch.mjs).
// - 문서 자리가 따로 받은 git 저장소(.atrium/.git)면 그 안의 파일 목록과 HEAD는 그 저장소에서 읽는다.
// - .atrium/은 늦게 만든다(첫 위임 때, 사람이 켤 때). 정본 문서·설정은 git으로 추적하고, 판이 실행 중에 쓰는 런타임 폴더
//   (records/ briefs/ progress/ merge/ private/)만 .atrium/.gitignore로 뺀다. 판이 예전에 .git/info/exclude에 넣은 /.atrium/ 줄은 걷는다.
//   그 .gitignore를 아직 추적하지 않는 옛 기준 워크트리에서는 파일 대신 info/exclude에 런타임 줄을 둔다(첫 ff 병합을 막지 않게, ensureAtriumDir).
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/docs.mjs';
import { parsePointer, pointerTokens, isPointerShape, normalizeRetired, normalizeSuperseded, parseTopic, parseRouteTable, globMatch } from './know-text.mjs';
import { knowJsonOf } from './know-sources.mjs'; // k19: know-core와 같은 읽기(없음과 깨짐을 가른다)

// P420: 글은 받는 쪽 언어로(texts/docs.mjs). 내보내는 함수의 lang 기본값 'ko'는 이 파일 밖 부르는 곳(scripts/check-docs.mjs, 옛 시험)이 그대로 한국어를 받게 한다
const t = makeT(TEXTS, 'docs');

export const ATRIUM_DIR = '.atrium';
export const DOCS_CONFIG = '.atrium/docs.json';
// 판이 실행 중에 쓰는 로컬 폴더(.atrium/.gitignore가 git에서 뺀다). private/: 공개하지 못하는 옛 기록의 로컬 보관(사람 결정 2026-12-06). worktrees/: 비-Claude 고정 슬롯 풀. transcripts/: 헤드 세션 대화 자동 보존
export const RUNTIME_DIRS = ['records', 'briefs', 'progress', 'merge', 'private', 'worktrees', 'transcripts'];
export const TOPICS_DIR = 'topics';
// 주제 정본의 꼴(.atrium/topics/<주제>.md): 1행 # 제목, 다음 비지 않은 줄 관할:, 절은 이 셋이 이 순서로.
// 영어 판(atrium docs init, 화면 언어 en)을 위해 Scope:와 영어 세 절도 같은 꼴로 받는다(한 파일 안에서 섞지 않는다)
export const TOPIC_SECTIONS = ['지금 기준', '불변식과 함정', '원문 입구'];
export const TOPIC_SECTIONS_EN = ['Current baseline', 'Invariants and pitfalls', 'Source entry points'];
export const TOPIC_SCOPE = /^(관할|Scope)\s*[:：]\s*(.*)$/i;
export const DOC_DEFAULTS = {
  dir: ATRIUM_DIR, // K1: 고정. docs.json의 dir은 따르지 않는다
  // 문서 자리(.atrium/) 기준 이름. topics/는 합계 밖이라 따로(topicBudget)
  budgets: { 'BRIEF.md': 20000, 'ARCH.md': 15000, 'PLAN.md': 15000, 'testing.md': 15000, 'README.md': 12000 },
  total: 70000,
  topicBudget: 8000,
  docsAllow: ['README.md', 'BRIEF.md', 'ARCH.md', 'PLAN.md', 'testing.md'],
  docsDirs: [TOPICS_DIR, 'log'],
  briefRowMax: 500,
  growth: { 'BRIEF.md': 500, 'ARCH.md': 1000 }, // HEAD보다 이만큼 넘게 커지면 경고(문장 하나를 고쳐 쓰는 몇십 자는 괜찮다)
};
const LIVE = ['BRIEF.md', 'ARCH.md', 'PLAN.md', 'testing.md', 'README.md'];
const MD = /\.(md|mdx|markdown)$/i;
// P346: 영어 틀(atrium docs init, 화면 언어 en)의 Now / Next / Open decisions도 세 절로 본다
const PLAN_H2 = /^(지금|다음|Now|Next)(\s*[:：].*)?$|^(열린 결정|Open decisions)$/i;
const PLAN_ALIASES = { now: ['지금', 'now'], next: ['다음', 'next'], open: ['열린 결정', 'open decisions'] }; // 절 코드 → 알아보는 이름(ko·en 절 이름 감지). 없는 절 이름은 texts/docs.mjs가 언어별로
const PLAN_DONE = /끝남|끝났다|완료했다|\(P\d+[a-z]?\)/g;

const norm = (s) => String(s).replace(/\r\n/g, '\n');
const normGlob = (s) => String(s).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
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

// 설정 → { config, source, note, noteVars, noteKey }. 잘못된 설정은 기본값으로 돌고 note에 까닭(점검 결과의 한 줄)
export function loadDocConfig(root) {
  const config = { ...DOC_DEFAULTS, budgets: { ...DOC_DEFAULTS.budgets }, growth: { ...DOC_DEFAULTS.growth }, topicBudgets: {}, leads: [], off: false, explicit: false, ownFiles: [], coverage: {}, decisionSources: [], decisionSourcesBad: false };
  let source = null; let note = null;
  const own = readJson(path.join(root, DOCS_CONFIG));
  let user = null;
  let noteVars = null; let noteKey = null;
  if (own && own.__bad) { noteVars = { file: DOCS_CONFIG, error: own.__bad }; noteKey = 'note.badConfig'; }
  else if (own) { user = own; source = DOCS_CONFIG; }
  // K1: 문서 자리는 .atrium/ 하나다. 옛 설정의 dir(.atrium 밖)은 따르지 않고 한 줄 안내만(옛 예산 파일 .docs-budget.json도 읽지 않는다)
  const oldDir = typeof (user && user.dir) === 'string' ? user.dir.trim().replace(/\\/g, '/').replace(/^\.\/|\/+$/g, '') : '';
  if (oldDir && oldDir !== ATRIUM_DIR) { noteVars = { file: DOCS_CONFIG, dir: oldDir }; noteKey = 'note.dirMoved'; }
  if (user) {
    for (const [k0, v] of Object.entries(user.budgets || {})) {
      const k = k0.startsWith(ATRIUM_DIR + '/') ? k0.slice(ATRIUM_DIR.length + 1) : k0; // ".atrium/ARCH.md" 꼴 키도 받는다
      if (!(Number.isFinite(v) && v > 0)) continue;
      if (k.startsWith(TOPICS_DIR + '/')) { config.topicBudgets[k] = v; continue; } // 주제 정본 하나의 상한(합계 밖)
      config.budgets[k] = v; if (!(k in DOC_DEFAULTS.budgets)) config.ownFiles.push(k);
    }
    if (Number.isFinite(user.total) && user.total > 0) config.total = user.total;
    if (Number.isFinite(user.topicBudget) && user.topicBudget > 0) config.topicBudget = user.topicBudget;
    if (Array.isArray(user.leads)) config.leads = user.leads.map((x) => String(x).replace(/^@/, '')).filter(Boolean);
    if (user.off === true) config.off = true;
    if (user.coverage && typeof user.coverage === 'object' && !Array.isArray(user.coverage)) config.coverage = user.coverage; // k8: 관할 빈틈 점검 { dirs, off }
    for (const k of ['docsAllow', 'docsDirs']) if (Array.isArray(user[k])) config[k] = user[k].map(String);
    // canon-drift: 결정 원천. 꼴이 틀리면(문자열 목록이 아님) 쓰지 않고 점검이 decision_sources로 알린다
    if (user.decisionSources !== undefined) {
      const v = user.decisionSources;
      if (Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim())) config.decisionSources = v.map(normGlob);
      else config.decisionSourcesBad = true;
    }
    // P334: .atrium/docs.json을 손으로 둔 워크스페이스는 BRIEF·ARCH·PLAN이 없어도 점검한다(off가 아니면). 예산에 적은 파일은 그 저장소의 살아 있는 문서다:
    //   docsAllow를 따로 주지 않았으면 허락 목록에 더하고 합계에 센다
    if (source === DOCS_CONFIG) config.explicit = true;
    if (!Array.isArray(user.docsAllow)) for (const k of config.ownFiles) if (!k.includes('/') && !config.docsAllow.includes(k)) config.docsAllow = [...config.docsAllow, k];
  }
  if (noteVars) note = t('ko', noteKey, noteVars); // note는 옛 꼴(한국어), noteKey·noteVars로 다른 언어를 다시 짓는다
  return { config, source, note, noteVars, noteKey };
}

// 문서 자리의 꼴 → { docsAbs, privateRepo, present }. present: 살아 있는 문서(BRIEF·ARCH·PLAN) 가운데 하나라도 있다
export function docPlace(root, config) {
  const docsAbs = path.resolve(root, config.dir);
  const privateRepo = exists(path.join(docsAbs, '.git'));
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
  // K1: .atrium/ 안만 본다(루트 마크다운·사용자 docs/는 사용자 영역)
  const lsRoot = place.privateRepo ? null : await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ':(glob)' + config.dir + '/**']);
  if (lsRoot != null) for (const f of lsRoot.split('\0').filter(Boolean)) out.add(f);
  if (place.privateRepo) {
    const ls = await git(place.docsAbs, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    if (ls != null) for (const f of ls.split('\0').filter(Boolean)) out.add(config.dir + '/' + f);
  } else if (lsRoot == null) {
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
  const noteKey = loaded.noteKey || 'note.badConfig';
  const res = { root, on: activeOf(config, place), dir: config.dir, privateRepo: place.privateRepo, source: loaded.source, note: loaded.noteVars ? t(lang, noteKey, loaded.noteVars) : loaded.note, noteVars: loaded.noteVars || null, noteKey: loaded.noteVars ? noteKey : null, rows: [], topics: [], total: { chars: 0, budget: config.total, over: false }, problems: [], notices: [], localOnly: 0 };
  if (!res.on) return res;
  const P = (code, file, key, vars) => res.problems.push(makeProblem(code, file, key, vars, lang));
  const dirRel = (f) => config.dir + '/' + f;
  const abs = (f) => path.join(place.docsAbs, f);
  const shown = dirRel;

  // 1. 예산
  for (const [f, budget] of Object.entries(config.budgets)) {
    const tx = readText(abs(f));
    if (tx == null) continue;
    const chars = countChars(tx);
    if (LIVE.includes(f) || (config.ownFiles || []).includes(f)) res.total.chars += chars; // P334: docs.json 예산에 적은 파일도 합계에
    const over = chars > budget;
    res.rows.push({ file: shown(f), chars, budget, over });
    if (over) P('budget', shown(f), 'budget', { shown: shown(f), name: f, chars, budget });
  }
  if (res.total.chars > config.total) { res.total.over = true; P('total', null, 'total', { chars: res.total.chars, budget: config.total }); }

  // 2. 허락한 꼴(.atrium/ 안, git 안의 마크다운만. 런타임 폴더는 .gitignore로 빠지고, git 밖 워크스페이스에서도 보지 않는다)
  const files = await listFiles(root, config, place);
  for (const rel of files) {
    if (!MD.test(rel) || !rel.startsWith(config.dir + '/')) continue;
    const sub = rel.slice(config.dir.length + 1).split('/');
    if (sub.length === 1) { if (!config.docsAllow.includes(sub[0])) P('shape', rel, 'shapeTop', { place: dirRel(''), rel, allow: config.docsAllow.join(', ') }); }
    else if (!config.docsDirs.includes(sub[0]) && !RUNTIME_DIRS.includes(sub[0])) P('shape', rel, 'shapeDir', { place: dirRel(''), folder: dirRel(sub[0]), rel, dirs: config.docsDirs.join(', ') });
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

  // 7. topics/ 주제 정본(K1)
  const decl = knowDecl(root);
  let trackedP = null; const tracked = () => (trackedP ||= trackedFiles(root)); // canon-drift: 추적 파일 목록(git ls-files 한 번, 쓸 때만)
  await checkTopics(root, config, place, res, P, decl, tracked);
  // 8. know.json 선언(k19)
  await checkKnowDecl(root, config, place, decl, P);
  // 9. canon-drift: docs.json decisionSources. 꼴이 틀리면 문제, 추적 파일에 하나도 맞지 않는 항목은 알림(아직 만들지 않은 파일일 수 있다)
  if (config.decisionSourcesBad) P('decision_sources', DOCS_CONFIG, 'decisionSources', { file: DOCS_CONFIG });
  else if (config.decisionSources.length) {
    const files = await tracked();
    const miss = files ? config.decisionSources.filter((g) => !files.some((f) => globMatch(g, f))) : [];
    if (miss.length) res.notices.push({ code: 'decision_nomatch', file: DOCS_CONFIG, n: miss.length, sample: miss[0] });
  }
  return res;
}

// ---------- K1: topics/ 주제 정본 점검 ----------
// .atrium/topics/ 아래 마크다운(하위 폴더 포함) → ['topics/a.md', 'topics/x/b.md']
function topicFiles(docsAbs) {
  const out = [];
  const walk = (abs, rel) => {
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isDirectory()) walk(path.join(abs, e.name), rel + '/' + e.name);
      else if (e.isFile() && MD.test(e.name)) out.push(rel + '/' + e.name);
    }
  };
  walk(path.join(docsAbs, TOPICS_DIR), TOPICS_DIR);
  return out.sort();
}
// k6: topics/ 밖의 살아 있는 정본(.atrium/ 바로 아래 BRIEF·ARCH·PLAN·testing·README와 docs.json이 허락한 문서) → [.atrium 기준 상대 경로]
// k8(검수 결함 4): log/ 같은 3층 기록은 넣지 않는다. 옛 기록에 한 번 적힌 경로를 합집합에 넣으면, topic에서 선언 없이 지운 근거도
//   "다른 곳에 있다"로 보여 lost_evidence가 울리지 않는다. 근거의 이동은 살아 있는 1·2층(이 목록 + topics/**) 사이에서만 인정한다
function canonFiles(docsAbs, allow) {
  return [...new Set(allow)].filter((f) => MD.test(f) && !f.includes('/') && exists(path.join(docsAbs, f)));
}
// 주제 문서의 꼴 → 어긴 것 { miss: ['title' | 'scope'], heads: [실제 ## 절] | null }
export function topicShape(text) {
  const lines = norm(text).split('\n');
  const nonEmpty = lines.map((l, i) => [l, i]).filter(([l]) => l.trim());
  const miss = [];
  if (!nonEmpty[0] || !/^# \S/.test(nonEmpty[0][0])) miss.push('title');
  const scope = nonEmpty[1] && TOPIC_SCOPE.exec(nonEmpty[1][0].trim());
  if (!scope || !scope[2].trim()) miss.push('scope');
  const heads = h2s(text);
  const okHeads = [TOPIC_SECTIONS, TOPIC_SECTIONS_EN].some((want) => heads.length === want.length && heads.every((h, i) => h.toLowerCase() === want[i].toLowerCase()));
  return { miss, heads: okHeads ? null : heads };
}
// 글 안의 근거 포인터(백틱 안의 <저장소 상대 경로>[:줄[-줄]]). 코드 펜스 안은 보지 않는다
// 경로로 보는 것: 공백·글로브·괄호가 없고, / 가 있으면서 끝 조각에 확장자가 있거나 / 로 끝나는 것, 또는 줄 번호가 붙은 파일 이름.
//   db:·git:·주소·단위 번호(P123)·저장소 밖(절대 경로, ..)은 포인터로 따지지 않는다
// k6: 토큰은 know-text.mjs pointerTokens(백틱·[경로:L12] 대괄호, 관할 줄·펜스 제외), 줄 꼴은 parsePointer 하나로 읽는다(know topiclink와 같은 집합)
export function topicPointers(text) {
  const out = [];
  for (const tk of pointerTokens(norm(text))) { const p = pointerOf(tk.raw); if (p) out.push({ ...p, raw: tk.raw, line: tk.line }); }
  return out;
}
function pointerOf(s0) {
  const s = String(s0).trim();
  if (!s || /[\s*?{}[\]<>|()"',=;`]/.test(s)) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(db|git):/i.test(s) || /^P\d+[a-z]?$/i.test(s)) return null;
  const p = parsePointer(s);
  if (!p || p.type !== 'file') return null;
  const rel = p.path.replace(/^\.\//, '');
  if (/^[a-zA-Z]:|^[/~]/.test(rel) || rel.split('/').includes('..') || rel.includes(':')) return null;
  const last = rel.split('/').filter(Boolean).pop() || '';
  const looks = rel.includes('/') ? (rel.endsWith('/') || /\.[A-Za-z0-9]{1,8}$/.test(last)) : (p.a != null && /\.[A-Za-z0-9]{1,8}$/.test(last));
  return looks ? { path: rel, a: p.a, b: p.b } : null;
}
const overlaps = (p, q) => !!p && p.type === 'file' && p.path === q.path && (p.a == null || q.a == null || (p.a <= q.b && q.a <= p.b));
// know.json의 선언 → { retired, superseded }(know-text.mjs와 같은 꼴로 읽는다).
// k19(#22 M4): bad(깨졌으면 오류 위치)와 dropped(꼴이 틀려 버린 항목 [{ list, index, id, why }])도 돌려준다(checkKnowDecl)
function knowDecl(root) {
  const { json: j, bad } = knowJsonOf(root);
  const ok = j && typeof j === 'object' ? j : {};
  const dropped = [];
  const drop = (list) => (d) => dropped.push({ list, ...d });
  return { retired: normalizeRetired(ok.retired, drop('retired')), superseded: normalizeSuperseded(ok.superseded, drop('superseded')), bad, dropped };
}
// 이 포인터를 know.json이 걷었거나(경로 조각이 retired 이름) 대체했다고(superseded old) 선언했는가 → 'retired' | 'superseded' | null
function declaredOf(decl, ptr) {
  for (const e of decl.superseded) {
    if (e.nowPointer && isPointerShape(e.nowPointer) && overlaps(parsePointer(e.nowPointer), ptr)) continue;
    if (e.old.some((o) => o.type === 'pointer' && overlaps(o.p, ptr))) return 'superseded';
  }
  const segs = ptr.path.split('/').filter(Boolean).map((x) => x.replace(/\.[^.]*$/, '').toLowerCase());
  for (const r of decl.retired) {
    if (r.terms.some((tm) => segs.includes(tm.toLowerCase())) && !segs.some((x) => r.exclude.includes(x))) return 'retired';
  }
  return null;
}
// git이 무시하는 경로(로컬 전용: experiments/, .atrium/records/ 등)는 다른 PC·공개 클론에 원래 없으니 있는지 따지지 않는다
async function ignoredSet(root, paths) {
  const out = new Set();
  const rt = new RegExp('^' + ATRIUM_DIR.replace('.', '\\.') + '/(' + RUNTIME_DIRS.join('|') + ')(/|$)');
  const rest = [];
  for (const p of paths) (rt.test(p) ? out.add(p) : rest.push(p));
  if (!rest.length) return out;
  const res = await gitIn(root, ['check-ignore', '--stdin', '-z'], rest.join('\0') + '\0');
  if (res) for (const p of res.split('\0').filter(Boolean)) out.add(p.replace(/\\/g, '/'));
  return out;
}
function gitIn(cwd, args, input, timeout = 8000) {
  return new Promise((res) => {
    const ch = execFile('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: cleanGitEnv() }, (err, out) => res(err && !out ? null : String(out || '')));
    try { ch.stdin.end(input); } catch { /* git이 없다 */ }
  });
}
const lineCount = (text) => { const ls = norm(text).split('\n'); return ls.length && ls[ls.length - 1] === '' ? ls.length - 1 : ls.length; };

// k27(#22 M21): 주제 문서가 상한의 이 비율 이상이면 나눌 후보로 알린다(topic_near). 문제(problems)가 아니라 알림(notices)이라
//   한 줄 경고·서명(problemSig)·check-docs 종료 코드를 움직이지 않는다. 상한을 넘으면 topic_budget만 낸다
const TOPIC_NEAR = 0.9;
async function checkTopics(root, config, place, res, P, decl, tracked = () => trackedFiles(root)) {
  const topics = topicFiles(place.docsAbs);
  const shown = (f) => config.dir + '/' + f;
  const name = (f) => f.slice(TOPICS_DIR.length + 1);
  // ARCH.md의 링크(라우팅 표 또는 어디든) → .atrium/ 기준 상대 경로
  const arch = readText(path.join(place.docsAbs, 'ARCH.md')) || '';
  const linked = new Set();
  for (const m of norm(arch).matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
    let target = m[1].replace(/[#?].*$/, '');
    try { target = decodeURI(target); } catch { /* 그대로 */ }
    target = target.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/?\.atrium\//, '');
    linked.add(target);
  }
  const current = new Map(); // 주제 → 포인터
  const words = []; // canon-drift: 관할 줄·라우팅 표 관할 칸의 주제어 항목 [{ shown, item }]
  for (const f of topics) {
    const text = readText(path.join(place.docsAbs, f));
    if (text == null) continue;
    const chars = countChars(text);
    const budget = config.topicBudgets[f] || config.topicBudget;
    const over = chars > budget;
    res.topics.push({ file: shown(f), chars, budget, over });
    if (over) P('topic_budget', shown(f), 'topicBudget', { shown: shown(f), name: name(f), chars, budget });
    else if (chars >= budget * TOPIC_NEAR) res.notices.push({ code: 'topic_near', file: shown(f), chars, budget });
    const sh = topicShape(text);
    if (sh.miss.length || sh.heads) P('topic_shape', shown(f), 'topicShape', { shown: shown(f), name: name(f), miss: sh.miss, heads: sh.heads });
    if (!linked.has(f)) P('orphan_topic', shown(f), 'orphanTopic', { shown: shown(f), name: name(f) });
    current.set(f, topicPointers(text));
    for (const j of parseTopic(text).jurisdiction) if (j.type === 'word') words.push({ shown: shown(f), item: j.value });
  }
  for (const r of parseRouteTable(arch)) for (const j of r.jurisdiction) if (j.type === 'word') words.push({ shown: shown('ARCH.md'), item: j.value });
  // canon-drift: 백틱 없이 쓴 경로 항목. 라우터(parseJurisdiction)는 백틱 항목만 글로브로 읽어 이런 항목은 주제어가 되고, 그 파일은 관할 밖이 된다
  //   (logos topics 다섯: `관할: app/core/src/bot/**, …`). 백틱으로 감쌌다면 추적 파일에 맞는 것만 잡는다(공백 든 설명 글·맞는 파일 없는 낱말은 그대로 주제어)
  const bare = [];
  const cand = words.map((w) => ({ ...w, glob: bareScopeGlob(w.item) })).filter((w) => w.glob);
  if (cand.length) { const files = await tracked(); if (files) for (const w of cand) if (files.some((f) => globMatch(w.glob, f))) bare.push(w); }
  if (bare.length) P('bare_scope_path', bare[0].shown, 'bareScopePath', { n: bare.length, item: bare[0].item, shown: bare[0].shown });
  // 저장소 상대 경로로 쓴 포인터만 본다: 첫 조각이 워크스페이스 뿌리에 있는 것(또는 .atrium/). lib/x.js·hc/core.mjs 같은
  // 줄임 표기(어느 폴더 기준인지 글이 말하는 언급)는 포인터가 아니다. 그래서 뿌리 폴더째 사라진 경로는 놓친다(받아들인 빈틈)
  const anchored = (p) => { const top = p.path.split('/')[0]; return top === ATRIUM_DIR || exists(path.join(root, top)); };
  const raw = [...current.values()].flat(); // k27: 로컬 전용 수는 거르기 전 포인터로 센다(git 밖 폴더가 이 PC에 없어도 같은 수)
  for (const [f, ptrs] of current) current.set(f, ptrs.filter(anchored));
  // stale_pointer: 없는 파일, 줄 범위 밖, know.json이 걷은·대체한 것. git이 무시하는 경로는 따지지 않는다
  const all = [...current.values()].flat();
  const ignored = await ignoredSet(root, [...new Set(raw.map((p) => p.path.replace(/\/$/, '')))]);
  // k27(#22 M21): 공개 클론에서 열리지 않는 근거 포인터(git이 무시하는 경로·런타임 폴더) 수. 문제가 아니다(결과 줄 하나)
  res.localOnly = raw.filter((p) => ignored.has(p.path.replace(/\/$/, ''))).length;
  for (const [f, ptrs] of current) {
    const bad = [];
    for (const p of ptrs) {
      const why = declaredOf(decl, p) || (ignored.has(p.path.replace(/\/$/, '')) ? null : pointerProblem(root, p));
      if (why) bad.push({ ptr: p.raw, line: p.line, why });
    }
    if (bad.length) P('stale_pointer', shown(f), 'stalePointer', { shown: shown(f), name: name(f), n: bad.length, sample: bad[0].ptr, why: bad[0].why, line: bad[0].line });
  }
  // uncovered_paths(k8): 어느 주제 관할에도 들지 않는 소스 파일. 주제가 하나도 없으면 조용
  if (topics.length && !(config.coverage && config.coverage.off === true)) {
    const cov = await uncoveredPaths(root, config.coverage || {}).catch(() => null);
    if (cov && cov.uncovered.length) {
      // canon-drift: 관할 밖 파일이 백틱 없는 관할 항목에 맞으면 "관할 줄에 더한다" 대신 그 까닭을 말한다(이미 줄에 있었다)
      const hit = bare.length ? cov.uncovered.filter((f) => bare.some((w) => globMatch(w.glob, f))) : [];
      const b0 = hit.length ? bare.find((w) => globMatch(w.glob, hit[0])) : null;
      P('uncovered_paths', null, 'uncoveredPaths', { n: cov.uncovered.length, total: cov.total, sample: cov.uncovered.slice(0, COVER_SAMPLE), bare: b0 ? { m: hit.length, item: b0.item } : null });
    }
  }
  // lost_evidence: HEAD의 주제 문서에 있던 포인터(경로 기준)가 지금 어느 주제 문서에도 없고 know.json 선언도 없다
  const repo = place.privateRepo ? place.docsAbs : root;
  const base = place.privateRepo ? TOPICS_DIR : config.dir + '/' + TOPICS_DIR;
  const ls = await git(repo, ['ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', base]);
  if (ls == null) return;
  // k6(QA 2-5): 지금 쪽은 살아 있는 정본(topics/ + BRIEF·ARCH·PLAN·testing·README)의 포인터 합집합이다(k8: log/ 기록은 빼고).
  //   주제를 나누거나(Split) 근거를 다른 topic·ARCH로 옮긴 것은 사라진 것이 아니다. git이 아닌 폴더면 위의 ls-tree가 null이라 조용히 건너뛴다
  const now = new Set(all.map((p) => p.path));
  for (const f of canonFiles(place.docsAbs, config.docsAllow)) {
    const text = readText(path.join(place.docsAbs, f));
    if (text != null) for (const p of topicPointers(text)) now.add(p.path);
  }
  for (const hp of ls.split('\0').filter((x) => x && MD.test(x))) {
    const old = await git(repo, ['show', 'HEAD:' + hp]);
    if (old == null) continue;
    const f = place.privateRepo ? hp : hp.slice(config.dir.length + 1);
    const lost = [];
    const seen = new Set();
    for (const p of topicPointers(old).filter(anchored)) {
      if (now.has(p.path) || seen.has(p.path) || declaredOf(decl, p)) continue;
      seen.add(p.path); lost.push(p.raw);
    }
    if (lost.length) P('lost_evidence', shown(f), 'lostEvidence', { shown: shown(f), name: name(f), n: lost.length, sample: lost[0] });
  }
}
// canon-drift: 관할 주제어 항목이 경로 꼴인가 → 백틱으로 감쌌다면 읽혔을 글로브 | null.
//   공백이 없고, / 나 * 가 있고, 주소가 아닌 것. 끝의 / 는 뗀다(globMatch는 폴더 글로브면 그 아래 파일도 맞춘다)
export function bareScopeGlob(word) {
  const v = String(word || '').trim();
  if (!v || /\s/.test(v) || !/[/*]/.test(v) || /^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return null;
  return normGlob(v) || null;
}
// canon-drift: 저장소의 추적 파일(git ls-files) → [저장소 상대 경로] | null(git이 아님)
async function trackedFiles(root) {
  const out = await git(root, ['ls-files', '-z']);
  return out == null ? null : out.split('\0').filter(Boolean);
}
// ---------- k8(검수 위험 4): 관할 빈틈 점검 ----------
// 워크스페이스의 추적 소스 파일 가운데 어느 주제 정본의 관할에도 들지 않는 것(가벼운 경고, 막지 않는다).
// - 파일 목록은 know 색인과 같은 길(know-sources listFiles: .ignore·know.json ignore를 따르고, git이 아닌 연구 폴더도 본다)의 코드 파일이다.
// - 기본은 저장소에서 자동: 코드 확장자 파일 가운데 시험·고정 자료 자리(test/·fixtures/·*.test.* 등)는 뺀다.
//   .atrium/docs.json coverage.dirs(폴더 목록)를 주면 그 아래만 보고, coverage.off가 true면 보지 않는다.
// - 관할 해석은 새로 짜지 않고 know-core route(atrium know --for와 같은 판정)를 그대로 쓴다: 그 unmatched가 빈틈이다.
//   know-core는 색인(sqlite)까지 싣는 모듈이라 이 점검을 할 때만 늦게 읽는다
export const COVER_SAMPLE = 3;
const TEST_PATH = /(^|\/)(test|tests|__tests__|spec|specs|fixtures|e2e)\/|\.(test|spec)\.[^/]+$/i;
const slashDir = (d) => String(d).replace(/\\/g, '/').replace(/^\.\/|\/+$/g, '');
// → { total, uncovered: [워크스페이스 상대 경로] }
export async function uncoveredPaths(root, cov = {}) {
  const [{ listFiles }, { route }] = await Promise.all([import('./know-sources.mjs'), import('./know-core.mjs')]);
  const dirs = (Array.isArray(cov.dirs) ? cov.dirs : []).map(slashDir).filter(Boolean);
  const inScope = (rel) => (dirs.length ? dirs.some((d) => rel === d || rel.startsWith(d + '/')) : !TEST_PATH.test(rel));
  const files = listFiles(root).files.filter((f) => f.kind === 'code' && f.tracked && !f.rel.startsWith(ATRIUM_DIR + '/') && inScope(f.rel)).map((f) => f.rel);
  if (!files.length) return { total: 0, uncovered: [] };
  return { total: files.length, uncovered: route({ root }, { targets: files }).unmatched };
}

// ---------- k19(#22 M4): know.json 선언 점검 ----------
// 깨진 파일은 선언을 통째로 끄고(know-core configOf가 빈 목록), 꼴이 틀린 항목은 말없이 버려진다. nowPointer("대체됨, 지금은 여기")는
// 모든 클론에서 열려야 하는 자리라 git이 무시하는 경로(.atrium/private 등)를 가리키면 알린다(D8). 문서 자리가 따로 받은 비공개 저장소면 알리지 않는다.
// 막지 않는다. 코드마다 건수와 첫 표본 하나로 한 줄
async function checkKnowDecl(root, config, place, decl, P) {
  const file = config.dir + '/know.json';
  if (decl.bad) { P('bad_know_json', file, 'badKnowJson', { file, err: decl.bad }); return; }
  const d0 = decl.dropped[0];
  if (d0) P('know_entry_dropped', file, 'knowEntryDropped', { file, n: decl.dropped.length, sample: d0.id || (d0.index == null ? d0.list : `${d0.list}[${d0.index}]`), why: d0.why });
  const ptrs = [];
  for (const [i, e] of decl.superseded.entries()) {
    const p = e.nowPointer && isPointerShape(e.nowPointer) ? parsePointer(e.nowPointer) : null;
    if (p && p.type === 'file') ptrs.push({ id: e.id || `superseded#${i + 1}`, raw: e.nowPointer, p: { ...p, path: p.path.replace(/^\.\//, '') } });
  }
  if (!ptrs.length) return;
  const ignored = await ignoredSet(root, [...new Set(ptrs.map((x) => x.p.path.replace(/\/$/, '')))]);
  const priv = []; const stale = [];
  for (const x of ptrs) {
    if (ignored.has(x.p.path.replace(/\/$/, ''))) { if (!place.privateRepo) priv.push(x); continue; }
    const why = pointerProblem(root, x.p);
    if (why) stale.push({ ...x, why });
  }
  if (priv.length) P('now_pointer_private', file, 'nowPointerPrivate', { file, n: priv.length, sample: priv[0].id, ptr: priv[0].raw });
  if (stale.length) P('now_pointer_stale', file, 'nowPointerStale', { file, n: stale.length, sample: stale[0].id, ptr: stale[0].raw, why: stale[0].why });
}

// 포인터 하나 → 'missing' | 'range' | null
function pointerProblem(root, p) {
  let st; try { st = fs.statSync(path.join(root, p.path)); } catch { return 'missing'; }
  if (p.a == null) return null;
  if (!st.isFile()) return 'range';
  const text = readText(path.join(root, p.path));
  return text != null && p.b > lineCount(text) ? 'range' : null;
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
  return { ...res, ...(res.noteVars ? { note: t(lang, res.noteKey || 'note.badConfig', res.noteVars) } : {}), problems: (res.problems || []).map((p) => ({ ...p, text: problemText(p, lang), short: problemShort(p, lang) })) };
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
export function docRules(dir = ATRIUM_DIR, lang = 'ko') {
  const d = dir === '.' ? '' : dir + '/';
  return t(lang, 'rule.all', { d, fixWhen: t(lang, 'rule.fixWhen') });
}
// 일 머리 셋째 줄 끝(일을 받는 쪽: 문서는 고치지 않고 보고만). lang: 일을 받는 세션의 언어
// k21(#22 M22): topics = 배정 때 route()로 고른 관할 정본 경로들. 있으면 라우팅 문장 자리에 rule.workerCanon이 들어간다(없으면 글이 지금과 바이트 단위로 같다)
export const workerTail = (dir = ATRIUM_DIR, lang = 'ko', topics = null, { hasTopics = true } = {}) => t(lang, 'rule.workerTail', { dir, canon: topics && topics.length ? t(lang, 'rule.workerCanon', { topics }) : null, hasTopics });

// K1: .atrium/을 만들고, 런타임 폴더만 git 밖에 둔다(.atrium/.gitignore). 정본 문서·설정(BRIEF·ARCH·PLAN·testing·topics/·log/·*.json)은 추적한다.
// - .gitignore가 없으면 만들고, 있으면 빠진 줄만 더한다(사람이 적은 줄은 그대로). 줄은 /records/ 꼴로 묶는다(topics/ 아래 같은 이름 폴더를 빼지 않게).
// - 판이 예전에 .git/info/exclude에 넣은 /.atrium/ 줄(과 그 앞 머리 주석)은 걷는다. 사람이 직접 쓴 다른 줄은 건드리지 않는다.
// - 워크 트리에 .atrium/.gitignore가 없고 HEAD·인덱스는 추적하지 않는데 다른 브랜치·원격 브랜치가 추적하면(옛 기준에서 연 워커 워크트리,
//   예: origin/main에서 열고 origin/dev로 ff할 워크트리) 그 파일을 쓰지 않는다. 쓰면 추적 안 된 파일이 되어 첫 git merge --ff-only를
//   "untracked working tree files would be overwritten"으로 막고, 그러면 .atrium/topics가 안 와 정본이 보이지 않았다(know 코호트의 가장 흔한 함정).
//   그때 런타임 폴더는 공통 git 폴더의 info/exclude에 /.atrium/<폴더>/ 줄로 뺀다(모든 워크트리가 함께 읽는다. 추적하는 .gitignore와 같은 자리라 겹쳐도 해가 없다).
//   판이 이미 써 둔 같은 꼴의 파일(판이 쓴 줄만 있는 것)은 걷는다. 사람이 줄을 더한 파일은 그대로 둔다.
// → { created, ignore, ignoreAdded: [줄], unexcluded, exclude, excludeAdded: [줄], healed }
export const ATRIUM_IGNORE = ATRIUM_DIR + '/.gitignore';
const IGNORE_HEAD = '# Atrium: runtime folders the board writes (kept out of git). Docs and settings in .atrium/ are tracked.';
const OLD_EXCLUDE_HEAD = '# Atrium: board folder (outside git)';
const EXCLUDE_HEAD = '# Atrium: runtime folders (a checkout whose base does not track .atrium/.gitignore yet)';
// 판이 쓴 꼴의 .gitignore인가: 빈 줄이 아닌 줄이 모두 IGNORE_HEAD나 /<런타임 폴더>/
const boardWritten = (text) => norm(text).split('\n').filter((l) => l.trim()).every((l) => l.trim() === IGNORE_HEAD || RUNTIME_DIRS.some((d) => l.trim() === '/' + d + '/'));
// .atrium/.gitignore를 어디서 추적하는가(cat-file 한 번): { here: 인덱스나 HEAD, other: 다른 브랜치·원격 브랜치 }. git이 아니거나 실패하면 null
//   HEAD·인덱스가 추적한다는 답은 뿌리별로 기억한다(주 체크아웃은 records·진행 메모마다 부르므로 git을 한 번만 띄운다). 안 한다는 답은 기억하지 않는다
const trackedHere = new Set();
function ignoreTracking(root) {
  const key = path.resolve(root).toLowerCase();
  if (trackedHere.has(key)) return { here: true, other: false };
  const run = (args, input) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', input, timeout: 5000, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  try {
    const refs = run(['for-each-ref', '--format=%(objectname)', 'refs/heads', 'refs/remotes']).split(/\r?\n/).filter(Boolean);
    const specs = [':' + ATRIUM_IGNORE, 'HEAD:' + ATRIUM_IGNORE, ...[...new Set(refs)].map((s) => s + ':' + ATRIUM_IGNORE)];
    const found = run(['cat-file', '--batch-check'], specs.join('\n') + '\n').split(/\r?\n/).slice(0, specs.length).map((l) => !/ missing$/.test(l) && /^[0-9a-f]+ blob /.test(l));
    const here = found[0] || found[1];
    if (here) trackedHere.add(key);
    return { here, other: found.slice(2).some(Boolean) };
  } catch { return null; }
}
export function ensureAtriumDir(root) {
  const r = { created: false, ignore: null, ignoreAdded: [], unexcluded: false, exclude: null, excludeAdded: [], healed: false };
  if (!root || !exists(root)) return r;
  const dir = path.join(root, ATRIUM_DIR);
  if (!exists(dir)) { fs.mkdirSync(dir, { recursive: true }); r.created = true; }
  // .atrium/.gitignore
  const ig = path.join(root, ATRIUM_IGNORE);
  r.ignore = ig;
  let cur = readText(ig);
  const ex0 = excludeFileOf(root);
  // 옛 기준 워크트리: 다른 브랜치가 추적하는 파일을 추적 안 된 채 두지 않는다(첫 ff를 막는다)
  let viaExclude = false;
  if (ex0 && (cur == null || boardWritten(cur))) {
    const tr = ignoreTracking(root);
    if (tr && !tr.here && tr.other) {
      viaExclude = true;
      if (cur != null) { try { fs.unlinkSync(ig); r.healed = true; } catch {} cur = null; }
    }
  }
  const have = new Set(norm(cur || '').split('\n').map((l) => l.trim().replace(/^\//, '').replace(/\/?$/, '/')).filter((l) => l !== '/'));
  const want = viaExclude ? [] : RUNTIME_DIRS.filter((d) => !have.has(d + '/'));
  if (want.length) {
    const lines = want.map((d) => '/' + d + '/');
    const head = cur == null || !cur.trim() ? IGNORE_HEAD + '\n' : (cur.endsWith('\n') ? '' : '\n');
    fs.writeFileSync(ig, (cur || '') + head + lines.join('\n') + '\n');
    r.ignoreAdded = lines;
  }
  // 옛 .git/info/exclude의 /.atrium/ 줄 걷기
  const ex = excludeFileOf(root);
  if (ex) {
    r.exclude = ex;
    const old = readText(ex);
    if (old != null) {
      const ls = norm(old).split('\n');
      const isAtrium = (l) => /^\/?\.atrium\/?$/.test(l.trim());
      if (ls.some(isAtrium)) {
        const keep = ls.filter((l, i) => !isAtrium(l) && !(l.trim() === OLD_EXCLUDE_HEAD && i + 1 < ls.length && isAtrium(ls[i + 1])));
        fs.writeFileSync(ex, keep.join(old.includes('\r\n') ? '\r\n' : '\n'));
        r.unexcluded = true;
      }
    }
    if (viaExclude) {
      const now = norm(readText(ex) || '');
      const haveEx = new Set(now.split('\n').map((l) => l.trim()));
      const add = RUNTIME_DIRS.map((d) => '/' + ATRIUM_DIR + '/' + d + '/').filter((l) => !haveEx.has(l));
      if (add.length) {
        const block = (haveEx.has(EXCLUDE_HEAD) ? [] : [EXCLUDE_HEAD]).concat(add).join('\n') + '\n';
        fs.mkdirSync(path.dirname(ex), { recursive: true });
        fs.appendFileSync(ex, (now && !now.endsWith('\n') ? '\n' : '') + block);
        r.excludeAdded = add;
      }
    }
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

const NOTICE_KEYS = { topic_near: 'r.topicNear', decision_nomatch: 'r.decisionNomatch' }; // 알림 코드 → 결과 줄 열쇠
// 사람이 읽는 결과(atrium docs, scripts/check-docs.mjs). P420: lang은 읽는 쪽(부른 세션, 창은 판 언어). 문제 글도 lang으로 다시 짓는다
export function reportLines(res, lang = 'ko') {
  const note = res.noteVars ? t(lang, res.noteKey || 'note.badConfig', res.noteVars) : res.note;
  if (!res.on) return [t(lang, 'r.off', { why: note || t(lang, 'r.offWhy', { dir: res.dir, file: DOCS_CONFIG }) })];
  const lines = [t(lang, 'r.head', { dir: res.dir, priv: !!res.privateRepo, source: res.source })];
  if (note) lines.push(t(lang, 'r.note', { note }));
  const over = t(lang, 'r.over');
  for (const r of res.rows) lines.push('  ' + r.file.padEnd(18) + ' ' + fmt(r.chars).padStart(8) + ' / ' + fmt(r.budget).padStart(8) + (r.over ? over : ''));
  lines.push('  ' + t(lang, 'r.total').padEnd(18) + ' ' + fmt(res.total.chars).padStart(8) + ' / ' + fmt(res.total.budget).padStart(8) + (res.total.over ? over : ''));
  if (!res.problems.length) lines.push(t(lang, 'r.none'));
  else { lines.push(t(lang, 'r.some', { n: res.problems.length })); for (const p of res.problems) lines.push('- ' + problemText(p, lang)); }
  // k27(#22 M21): 알림(문제 아님). 있을 때만 줄을 더한다
  for (const n of res.notices) lines.push(t(lang, NOTICE_KEYS[n.code] || 'r.topicNear', n));
  if (res.localOnly) lines.push(t(lang, 'r.localOnly', { n: res.localOnly }));
  return lines;
}

// ---------- P346: 문서 시작(atrium docs init, 판 API docs.init) ----------
// 살아 있는 문서가 없는 저장소에 .atrium/ 아래 BRIEF·ARCH(주제 라우팅 표 절 포함)·PLAN 틀을 만들고 .atrium/docs.json에 예산을 적어 점검을 켠다.
// - 없는 파일만 만든다. 있는 파일은 절대 덮지 않는다(건너뛴 것으로 알린다).
// - 틀은 제목과 한 줄 풀이만(문서 규칙: BRIEF 정한 것 표, ARCH 지금 구조, PLAN 지금 / 다음 / 열린 결정). 화면 언어(ko | en)를 따른다.
// - docs.json: 만든 문서와 .atrium/ 바로 아래 기존 *.md를 예산과 함께 적는다. 기존 문서는 지금 크기보다 넉넉히(CLAUDE.md 등 뿌리 파일은 사용자 것이라 적지 않는다).
// - .atrium/.gitignore(런타임 폴더만 git 밖)도 이때 둔다(ensureAtriumDir).
//   있던 docs.json은 사람이 적은 값을 그대로 두고 빠진 예산만 더한다(off는 지운다: init이 곧 켜기다).
export const INIT_KINDS = { brief: 'BRIEF.md', arch: 'ARCH.md', plan: 'PLAN.md' };
export const DOC_TEMPLATES = {
  ko: {
    'BRIEF.md': '# BRIEF\n\n이 저장소가 왜 있고 무엇을 하며 무엇을 정했는가. 지금 상태만 담고, 바뀌면 그 문장·행을 다시 쓴다(덧붙이지 않는다).\n\n## 왜\n\n## 무엇\n\n## 정한 것\n\n| 주제 | 정한 것 | 까닭 |\n|---|---|---|\n',
    'ARCH.md': '# ARCH\n\n코드·데이터·흐름의 지금 구조. 길을 찾는 데 필요한 것만 적고, 조율 값(수치·상한)과 지난 경위는 적지 않는다. 주제별 세부는 topics/의 주제 정본에 둔다.\n\n## 주제 라우팅\n\n작업할 경로·주제가 관할에 걸리면 그 주제 정본을 먼저 읽는다. 주제 정본(topics/<주제>.md)은 # 제목, 관할: 줄(이 표의 관할 칸과 같이 경로·글로브는 `app/**`처럼 백틱으로 감싸고, 백틱 없는 항목은 주제어), ## 지금 기준 · ## 불변식과 함정 · ## 원문 입구 세 절로 쓰고 파일당 8,000자를 넘으면 둘로 나눠 이 표에 올린다.\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n',
    'PLAN.md': '# PLAN\n\n지금 하는 일, 다음 할 일, 열린 결정. 끝난 일은 지우고, 정해진 결정은 BRIEF 정한 것 표의 행으로 옮긴다.\n\n## 지금\n\n## 다음\n\n## 열린 결정\n',
  },
  en: {
    'BRIEF.md': '# BRIEF\n\nWhy this repository exists, what it does, and what has been decided. Keep only the current state; when something changes, rewrite that sentence or row (do not append).\n\n## Why\n\n## What\n\n## Decided\n\n| Topic | Decision | Reason |\n|---|---|---|\n',
    'ARCH.md': '# ARCH\n\nThe current structure of the code, data and flows. Only what is needed to find your way; no tuning values (numbers, limits) and no history. Details per topic live in the topic docs under topics/.\n\n## Topic routing\n\nWhen the path or topic you work on falls under a scope below, read that topic doc first. A topic doc (topics/<topic>.md) has a # title, a Scope: line (as in the Scope column below, wrap paths and globs in backticks like `app/**`; items without them are topic words) and three sections (## Current baseline · ## Invariants and pitfalls · ## Source entry points); past 8,000 chars, split it in two and add both here.\n\n| Topic | File | Scope |\n|---|---|---|\n',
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
// K1: 문서 자리는 .atrium/ 하나다. 다른 자리(--dir, 옛 docs.json의 dir)를 주면 따르지 않는다 → 다듬은 그 이름 | null(.atrium이거나 없음)
export function otherDocDir(dir) {
  if (dir == null) return null;
  const d = String(dir).trim().replace(/\\/g, '/').replace(/^\.\/|\/+$/g, '');
  return d && d !== ATRIUM_DIR ? d : null;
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
  const d = ATRIUM_DIR;
  const ignoredDir = otherDocDir(dir) || otherDocDir(cur && typeof cur.dir === 'string' ? cur.dir : null);
  const files = parseOnly(only, ml);
  const tpl = DOC_TEMPLATES[lang === 'ko' ? 'ko' : 'en'];
  const docsAbs = path.resolve(root, d);
  const rel = (f) => d + '/' + f;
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
  delete next.dir; delete next.off; // dir: 옛 설정(문서 자리는 .atrium/로 고정)
  const budgets = { ...(next.budgets || {}) };
  const keyOf = (k) => (k.startsWith(d + '/') ? k.slice(d.length + 1) : k);
  const have = new Set(Object.keys(budgets).map(keyOf));
  let sum = 0;
  const note = (key, abs, floor) => {
    const t = readText(abs); if (t == null) return;
    const chars = countChars(t); sum += chars;
    if (!have.has(key)) { budgets[key] = roomyBudget(chars, floor); have.add(key); }
  };
  for (const f of Object.values(INIT_KINDS)) note(f, path.join(docsAbs, f), DOC_DEFAULTS.budgets[f]);
  for (const ent of (() => { try { return fs.readdirSync(docsAbs, { withFileTypes: true }); } catch { return []; } })()) {
    if (!ent.isFile() || !MD.test(ent.name) || Object.values(INIT_KINDS).includes(ent.name)) continue;
    note(ent.name, path.join(docsAbs, ent.name), DOC_DEFAULTS.budgets[ent.name] || 0);
  }
  next.budgets = budgets;
  if (!(Number.isFinite(next.total) && next.total > 0)) next.total = roomyBudget(sum, DOC_DEFAULTS.total);
  ensureAtriumDir(root);
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2) + '\n');
  const steps = initNext(ml);
  const lines = [
    ...(ignoredDir ? [t(ml, 'init.dirIgnored', { dir: ignoredDir })] : []),
    t(ml, 'init.done', { dir: d, tpl: lang === 'ko' ? 'ko' : 'en', created: created.join(', '), skipped: skipped.join(', ') }),
    t(ml, 'init.config', { file: DOCS_CONFIG }),
    t(ml, 'init.nextHead'), ...steps.map((l, i) => '  ' + (i + 1) + '. ' + l),
  ];
  return { dir: d, created, skipped, config: DOCS_CONFIG, budgets, total: next.total, lang: lang === 'ko' ? 'ko' : 'en', next: steps, lines };
}
// docs.json의 off를 켜고 끈다. 읽지 못한 설정은 빈 것에서
// K1: dir은 받지 않는다(문서 자리는 .atrium/). 옛 dir 키는 그대로 둔다(점검이 한 줄 안내를 낸다)
export function setDocsOff(root, off) {
  const file = path.join(root, DOCS_CONFIG);
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { cur = {}; }
  const next = { ...cur, off };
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
