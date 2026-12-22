// 착지 판정의 공용 부분(land.mjs·work-units.mjs·worktree-session.mjs·doc-watch.mjs가 쓴다).
// 2026-12-10: 판에서 병합 봇(merger)을 걷어 내며(사용자 결정 2026-12-09 "워커가 스스로 착지") merger.mjs에서 착지에 필요한 판정만 옮겼다.
// - .atrium/merge.json: target(대상 브랜치), push(착지 뒤 올리기), land(self만. 옛 판은 이 칸이 없으면 merger로 가므로 칸은 남긴다)만 읽는다.
//   land: merger와 merger 전용 칸(where, guide, review, model, effort)은 막지 않고 무시하며 ignored에 적는다(판 로그 한 줄, 사람 카드는 없다).
// - landVerdict(순수): 착지할 것이 있는가(워크트리, 같은 저장소, 부모 워크트리 아님, 브랜치, 대상, 앞선 커밋).
// - workCwd·awayFromHome·homeNoteOf: 세션이 지금 일하는 폴더(P363, P412, P510).
// - canonOfChange·canonLine·canonEditedLine·canonDoneLines: 하위 브랜치가 바꾼 파일의 관할 정본 줄(k8, k15, k17).
//   canon-drift: 바뀐 파일이 docs.json decisionSources에 맞으면 canon.decisions에 싣고 "BRIEF 행을 고치거나 원천 항목을 가리킨다" 한 줄을 더한다(canonDecisionsLine).
// 판은 git을 읽기만 한다(git.mjs). 착지 git은 워커 셸(land-git.mjs)이 하고, 판의 git 쓰기는 확인된 착지 뒤 워크트리 지우기(land.mjs)와 사람이 누른 치우기뿐이다.
import fs from 'node:fs';
import path from 'node:path';
import { mergeBaseOf, changedFiles } from './git.mjs';
import { inside as insidePath } from './home-wt.mjs'; // P510: 제 워크트리 안인가
import { DEFAULT_LANG } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/land.mjs';
import { loadDocConfig } from './doc-check.mjs'; // canon-drift: docs.json decisionSources
import { globMatch } from './know-text.mjs';
const t = makeT(TEXTS, 'land');

export const MERGE_CONFIG = '.atrium/merge.json';
export const LAND_KEYS = ['target', 'push', 'land'];
// 걷은 병합 봇의 칸(있으면 무시하고 ignored에 적는다)
export const MERGER_ONLY_KEYS = ['where', 'guide', 'review', 'model', 'effort'];
const BRANCH_RE = /^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._\/-]{1,200}(?<![/.])$/;
const slash = (p) => (p ? String(p).split(path.sep).join('/') : p);
const same = (a, b) => !!a && !!b && slash(path.resolve(a)).toLowerCase() === slash(path.resolve(b)).toLowerCase();
export const short = (h) => (h ? String(h).slice(0, 9) : '?');

// .atrium/merge.json → { config: { target, push }, source, problems, ignored }. 잘못된 칸은 기본값으로 두고 problems에 적는다.
//   ignored: 걷은 병합 봇 칸의 이름들(land: merger면 'land:merger')
export function readMergeConfig(root, { lang = DEFAULT_LANG } = {}) {
  const config = { target: null, push: false };
  const problems = []; const ignored = [];
  const file = root ? path.join(root, MERGE_CONFIG) : null;
  let raw = null;
  try { raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return { config, source: null, problems, ignored }; }
  let j;
  try { j = JSON.parse(raw); } catch (e) { return { config, source: MERGE_CONFIG, problems: [t(lang, 'cfg.json', { file: MERGE_CONFIG, error: e.message })], ignored }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { config, source: MERGE_CONFIG, problems: [t(lang, 'cfg.object', { file: MERGE_CONFIG })], ignored };
  for (const k of Object.keys(j)) {
    if (MERGER_ONLY_KEYS.includes(k)) ignored.push(k);
    else if (!LAND_KEYS.includes(k)) problems.push(t(lang, 'cfg.unknown', { key: k }));
  }
  if (j.target != null) { if (typeof j.target === 'string' && BRANCH_RE.test(j.target)) config.target = j.target; else problems.push(t(lang, 'cfg.target', { v: JSON.stringify(j.target) })); }
  if (j.push != null) { if (typeof j.push === 'boolean') config.push = j.push; else problems.push(t(lang, 'cfg.push', { v: JSON.stringify(j.push) })); }
  if (j.land === 'merger') ignored.push('land:merger');
  else if (j.land != null && j.land !== 'self') problems.push(t(lang, 'cfg.land', { v: JSON.stringify(j.land) }));
  return { config, source: MERGE_CONFIG, problems, ignored };
}
// 걷은 칸을 판 로그에 저장소마다 한 번만 남긴다(판이 다시 뜨면 다시 한 번)
const told = new Set();
export function logIgnored(root, r, log) {
  if (!r || !r.ignored || !r.ignored.length || typeof log !== 'function') return false;
  const key = slash(root) + '|' + r.ignored.join(',');
  if (told.has(key)) return false;
  told.add(key);
  log(MERGE_CONFIG + ' in ' + slash(root) + ': ignored removed merge-bot fields (' + r.ignored.join(', ') + '); landing is atrium land');
  return true;
}

// 세션이 지금 일하는 폴더: 판의 git 조사가 본 폴더(hook의 cwd·터미널의 foreground_cwd, claude -w면 워크트리) → 없으면 띄운 폴더
// P363: 판이 다시 떠 git을 아직 못 읽었으면 hook·stream이 알린 지금 폴더(rt.cwd, 판 기록에 남는다)를 쓴다(패널 없는 SDK 워크트리 세션이 저장소 뿌리로 판정되지 않게)
// P412: 판이 아는 제 워크트리(rt.home, home-wt.mjs)가 있고 지금 폴더가 워크트리가 아니면(잠재웠다 깬 뒤 주 체크아웃에서 이어 간 옛 세션 등) 그 워크트리로 판정한다
// P510: "지금 폴더가 워크트리"여도 제 워크트리 밖이면 제 워크트리로 판정한다. 부모가 자기 워크트리에서 띄운 하위는 띄운 폴더(s.cwd)가 부모의 워크트리라
//   잠재운 뒤(/exit) hook·git 기록이 그 폴더(링크 워크트리)로 바뀐다. 예전 조건(!isWorktree)으로는 부모의 워크트리로 판정해 parent_worktree가 됐다
export const awayFromHome = (s) => { const h = s && s.rt && s.rt.home; if (!h || !h.path) return false; const g = s.git; return !(g && g.isWorktree) || !insidePath(g.root || g.cwd, h.path); };
export const workCwd = (s) => {
  const h = s && s.rt && s.rt.home;
  if (h && h.path && awayFromHome(s)) return h.path;
  return (s && s.git && s.git.cwd) || (s && s.rt && s.rt.cwd) || (s && s.cwd) || null;
};
// P412: 판정을 제 워크트리로 했을 때 부모 글에 붙는 한 줄(브랜치와 두 경로). lang = 받는 부모의 세션 언어
export function homeNoteOf(child, name, { gone = false, lang = DEFAULT_LANG } = {}) {
  const h = child && child.rt && child.rt.home; if (!h) return null;
  const now = (child.git && child.git.cwd) || (child.rt && child.rt.cwd) || child.cwd || '?';
  return t(lang, gone ? 'home.gone' : 'home.moved', { name, path: h.path, branch: h.branch || null, now: slash(now) });
}

// 착지 판정(순수). → { route, why }. route = 착지할 커밋이 있는 워크트리 브랜치다
//   why: not_git, not_worktree, other_repo, parent_worktree, detached, no_target, same_branch, ahead_unknown, no_commits, ok
//   감사 B07 ahead_unknown: 대상과 비교하지 못했다(대상 브랜치가 없다, git이 답하지 않았다 → ahead null). 커밋 없음(0)과 다르다: done ok를 받지 않는다
//   P320 parent_worktree: 하위의 작업 트리 뿌리가 일을 맡긴 부모의 작업 트리 뿌리와 같다(--worktree 없이 부모 워크트리를 물려받은 보조 하위).
//     그 브랜치는 부모가 아직 일하는 브랜치라 착지하지 않고 보통 done(부모에게 보고)으로 둔다
export function landVerdict({ probe = null, repoCommonDir = null, target = null, parentRoot = null }) {
  const no = (why) => ({ route: false, why });
  if (!probe) return no('not_git');
  if (!probe.isWorktree) return no('not_worktree');
  if (repoCommonDir && !same(probe.commonDir, repoCommonDir)) return no('other_repo');
  if (parentRoot && probe.root && same(probe.root, parentRoot)) return no('parent_worktree');
  if (!probe.branch) return no('detached');
  if (!target) return no('no_target');
  if (probe.branch === target) return no('same_branch');
  if (typeof probe.ahead !== 'number' || !Number.isFinite(probe.ahead)) return no('ahead_unknown');
  if (probe.ahead <= 0) return no('no_commits');
  return { route: true, why: 'ok' };
}

// k8(검수 위험 2): 정본 신선도 고리. 하위 브랜치가 바꾼 파일(대상 브랜치와의 merge-base..끝 커밋)을 know-core route(atrium know --for와
//   같은 판정)에 태워, 지휘 세션이 손볼 주제 정본을 done 알림에 한 줄로 싣는다. LLM의 기억 대신 판이 고리를 닫는다.
//   root: 워크스페이스 뿌리(.atrium/topics가 있는 곳), cwd: 하위의 작업 트리. 주제 정본이 없는 저장소·git을 못 읽으면 null(조용)
export const CANON_TOPICS_MAX = 20; // 일 하나에 남기는 주제 수
export const CANON_NONE_MAX = 200; // 일 하나에 남기는 관할 밖 파일 수
export const CANON_SHOWN = 6; // 한 줄에 보이는 주제 수(나머지는 수)
// k17(M3d): 워커가 고친 정본 파일(I1: 지휘 세션만 고치는 BRIEF·ARCH·PLAN·testing·topics·know.json). 검색 등급의 isCanonPath(know-text.mjs)보다 넓다
const CANON_EDIT = /^\.atrium\/(?:(?:BRIEF|ARCH|PLAN|testing)\.md|know\.json|topics\/.+\.(?:md|markdown))$/i;
const hasTopics = (d) => !!d && fs.existsSync(path.join(d, '.atrium', 'topics'));
export async function canonOfChange(root, cwd, target, tip) {
  if (!root || !cwd || !target || !tip) return null;
  if (!hasTopics(root)) return null; // k17(M3c): 주제 정본이 없는 저장소는 git을 부르지 않는다
  const base = await mergeBaseOf(cwd, target, tip).catch(() => null);
  const files = base ? await changedFiles(cwd, base, tip).catch(() => null) : null;
  if (!files || !files.length) return null;
  const { route } = await import('./know-core.mjs'); // 색인(sqlite)까지 싣는 모듈이라 이때만 읽는다
  const own = hasTopics(cwd) ? cwd : root; // k15: 하위 브랜치가 나누거나 고친 topics로 판정한다(없으면 워크스페이스 뿌리)
  const r = route({ root: own }, { targets: files });
  if (!r.topics) return null;
  const edited = files.filter((f) => CANON_EDIT.test(f)).slice(0, CANON_TOPICS_MAX); // k17(M3d): 있을 때만 싣는다
  const sources = loadDocConfig(own).config.decisionSources; // canon-drift: 결정 원천을 바꾼 가지(있을 때만 싣는다)
  const decisions = sources.length ? files.filter((f) => sources.some((g) => globMatch(g, f))).slice(0, CANON_TOPICS_MAX) : [];
  return { topics: r.results.map((x) => x.pointer).slice(0, CANON_TOPICS_MAX), none: r.unmatched.slice(0, CANON_NONE_MAX), ...(edited.length ? { edited } : {}), ...(decisions.length ? { decisions } : {}) };
}
// 정본 한 줄(순수): 일들의 meta.canon 합집합 → 글 | null
export function canonLine(units, lang = DEFAULT_LANG) {
  const cs = units.filter((u) => u.status !== 'failed' && u.meta && u.meta.canon).map((u) => u.meta.canon);
  if (!cs.length) return null;
  const topics = [...new Set(cs.flatMap((c) => c.topics || []))];
  const none = new Set(cs.flatMap((c) => c.none || [])).size;
  if (!topics.length && !none) return null;
  return t(lang, 'sum.canon', { topics: topics.slice(0, CANON_SHOWN), more: Math.max(0, topics.length - CANON_SHOWN), none });
}
// k17(M3d): 하위 브랜치가 정본 파일을 고쳤다는 한 줄(순수)
export function canonEditedLine(units, lang = DEFAULT_LANG) {
  const files = [...new Set(units.filter((u) => u.status !== 'failed' && u.meta && u.meta.canon).flatMap((u) => u.meta.canon.edited || []))];
  if (!files.length) return null;
  return t(lang, 'sum.canonEdited', { files: files.slice(0, CANON_SHOWN), more: Math.max(0, files.length - CANON_SHOWN) });
}
// canon-drift: 하위 브랜치가 결정 원천(docs.json decisionSources)을 바꿨다는 한 줄(순수)
export function canonDecisionsLine(units, lang = DEFAULT_LANG) {
  const files = [...new Set(units.filter((u) => u.status !== 'failed' && u.meta && u.meta.canon).flatMap((u) => u.meta.canon.decisions || []))];
  if (!files.length) return null;
  return t(lang, 'sum.canonDecisions', { files: files.slice(0, CANON_SHOWN), more: Math.max(0, files.length - CANON_SHOWN) });
}
// k17: 부모에게 가는 done 알림의 정본 줄들(순수). canon = 단위 meta.canon
export function canonDoneLines(canon, lang = DEFAULT_LANG) {
  if (!canon) return [];
  const us = [{ status: 'done', meta: { canon } }];
  const line = canonLine(us, lang);
  return [line && (canon.topics || []).length ? line + '. ' + t(lang, 'sum.canonFix') : line, canonEditedLine(us, lang), canonDecisionsLine(us, lang)].filter(Boolean);
}
