// P267: 합치기 merger를 판의 기능으로(docs research merger-feature.md). 판 쪽: 찾기·띄우기, 합치기 일 머리, 수명, .atrium/merge.json 읽기, 하위 재우기·닫기·보관, 사람에게 묻기.
// - 브랜치(워크트리)에서 일한 하위가 atrium done ok로 닫으면(work-units.mjs doneVerb → planFor) 판이 git을 읽어 본다:
//   하위 폴더가 그 워크스페이스 저장소의 워크트리이고, 브랜치가 합칠 브랜치와 다르고, 합칠 브랜치보다 앞선 커밋이 있고, 이 워크스페이스에서 기능이 켜졌는가.
//   맞으면 done 값을 부모에게 보내지 않고(claimed_by merger) 합치기 일(work_units.origin merge, from = 원래 부모, to = merger)을 만들어 그 워크스페이스·합칠 브랜치의 merger에게 넣는다.
//   아니면 지금처럼 부모에게 간다. 설정이 ask이고 이 워크스페이스의 답이 없으면 사람에게 판 카드(merger.ask 이벤트)로 한 번 묻고, 답이 올 때까지 지금처럼 부모에게 간다.
// - 하위는 그 턴이 끝나면 판이 바로 재운다(Windows에서 워크트리 폴더가 풀리게). merger가 ok로 닫으면 판이 합칠 브랜치에 하위의 끝 커밋이 들어갔는지 git으로 보고(P275 verifyMerge),
//   들어갔을 때만 하위를 닫고 보관한다(워크트리·브랜치는 merger가 지웠다). 없거나 읽지 못하면 failed와 같이 다룬다(부모에게 알림, 하위는 재운 채).
//   merger가 failed로 닫으면 그 글이 원래 부모에게만 가고 하위는 재운 채 둔다(부모가 다시 시키면 깨어나 같은 워크트리에서 잇는다).
// - merger의 ok는 부모를 깨우지 않는다: 소식(peer_news kind merge) 한 줄과 부모의 atrium items의 "합침"으로만 보인다.
// - merger는 워크스페이스 + 합칠 브랜치마다 하나(meta mergers). 합치기 일 MERGER_JOBS번을 닫으면, 또는 줄 선 일이 없고 그 워크스페이스에 브랜치에서 일하는 하위가 없으면
//   그 턴이 끝난 뒤 판이 닫고 보관한다. 남은 일은 새 merger가 받는다(같은 이름을 다시 쓴다). merger의 워크트리 폴더(.atrium/merge/<브랜치>)는 남는다.
// - 판은 git을 읽기만 한다(git.mjs branchProbe·worktreeList·revOf·isAncestor). 합치기·충돌·시험·올리기·워크트리와 브랜치 지우기는 merger 에이전트가 한다(merger-guide.md).
// - merger의 멈춤(done 없이 쉼, 오류, 닫힘)은 일 표의 멈춤 알림(unit-stops.mjs)이 그 일의 from = 원래 부모에게 알린다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { branchProbe, worktreeList, revOf, branchOf, isAncestor, worktreeRootOf, mergeBaseOf, changedFiles } from './git.mjs';
import { shownName } from './session-label.mjs';
import { inside as insidePath } from './home-wt.mjs'; // P510: 제 워크트리 안인가
import { ensureAtriumDir, excludeFileOf } from './doc-check.mjs';
import { DEFAULTS, PERMISSION_MODES, EFFORTS, SETTINGS, resolveBotSettings } from './settings.mjs';
import { APPROVAL_ARGS } from './branch.mjs'; // P287: 종류마다 받는 승인 방식
import { workspaceNames } from './workspaces.mjs';
import { sessionMachine } from './remote/machines.mjs'; // P454: 원격 세션
import { clip, dropBoardHead } from './text.mjs';
import { findItem } from './plan.mjs'; // P510: 보고 합치기 일 글의 마일스톤 기준 줄
import { recordLines } from './records.mjs';
import { DEFAULT_LANG, langOf, boardLangOf, sessionLangOf } from './lang.mjs'; // P421: 글 언어(받는 쪽 세션 언어, 판 언어)
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/merger.mjs';
const t = makeT(TEXTS, 'merger');

export const MERGER_JOBS = 5; // 합치기 일 다섯 번마다 새 merger(설계 13절, 설정 칸으로 내지 않는다)
export const MERGER_MODES = ['on', 'ask', 'off'];
export const MERGE_CONFIG = '.atrium/merge.json';
export const MERGE_WHERE = ['worktree', 'main'];
// P421: merger 안내는 언어별 두 벌(en: merger-guide.md, ko: merger-guide.ko.md). merger 세션 언어로 고른다
export const MERGER_GUIDE_FILE = { en: fileURLToPath(new URL('./merger-guide.md', import.meta.url)), ko: fileURLToPath(new URL('./merger-guide.ko.md', import.meta.url)) };
// P510: 보고 합치기(merge.json review). 켠 저장소의 병합 일만 지시서·변경 명령·기준 줄을 싣고, merger가 합치기 전에 지시와 변경을 한 번 견준다.
//   고칠 것은 atrium done failed --to worker로 닫고 판이 워커에게 고칠 것 일(origin merge_fix)로 넣는다. 한 고리(처음 일 → 고칠 것 일들)에서 REVIEW_ROUNDS번째 고칠 것은
//   워커에게 보내지 않고 붙잡아(held) 맡긴 세션에게 보낸다(atrium merge go로 그대로 합친다). 켠 저장소의 merger는 MERGER_REVIEW_JOBS건마다 새로 띄운다.
export const MERGER_REVIEW_FILE = { en: fileURLToPath(new URL('./merger-review.md', import.meta.url)), ko: fileURLToPath(new URL('./merger-review.ko.md', import.meta.url)) };
export const MERGER_REVIEW_JOBS = 3;
export const REVIEW_ROUNDS = 2;
// 스스로 검증하는 종류(판이 아는 오케스트레이션 하네스): OmO(kind omo)와 OMH(kind hermes, flavor omh). 보통 Hermes 세션은 merger가 본다
export const SELF_REVIEW_KINDS = [{ kind: 'omo' }, { kind: 'hermes', flavor: 'omh' }];
export const selfReviewOf = (s) => { if (!s) return null; const k = s.kind || 'claude'; const hit = SELF_REVIEW_KINDS.find((x) => x.kind === k && (!x.flavor || x.flavor === s.flavor)); return hit ? hit.flavor || hit.kind : null; };
const INLINE_MAX = 4000; // 지시서 없는 일의 맡긴 글(병합 일 글에 싣는 몫)
const FOLLOWUP_MAX = 2000; // 덧붙인 지시 하나
const FOLLOWUPS_SHOWN = 6;
const MERGE_KEYS = ['target', 'where', 'push', 'guide', 'review', 'model', 'effort', 'land'];
// k16: 착지 방식(merge.json land). self = 워커가 atrium land로 스스로 착지(기본, 2026-12-09 사용자 결정), merger = 옛 병합 봇이 합친다(고르면 쓰는 방식)
export const MERGE_LANDS = ['self', 'merger'];
export const DEFAULT_LAND = 'self';
export const SLEEP_TRIES = 3; // 하위 재우기를 몇 번 해 보나(턴이 끝날 때마다 한 번)
const META_RECS = 'mergers';
const META_ANSWERS = 'mergerAnswers';
const META_ASKS = 'mergerAsks';
const META_PROBLEM = 'mergerProblem'; // P275: 마지막으로 merger를 띄우지 못한 까닭
const BRANCH_RE = /^(?![-/.])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._\/-]{1,200}(?<![/.])$/;
const NAME_MAX = 32;
const BT = '\x60';
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const newId = (p, n = 3) => p + crypto.randomBytes(n).toString('hex');
const slash = (p) => (p ? String(p).split(path.sep).join('/') : p);
const same = (a, b) => !!a && !!b && slash(path.resolve(a)).toLowerCase() === slash(path.resolve(b)).toLowerCase();
export const mergeKey = (ws, target) => ws + '|' + target;
export const short = (h) => (h ? String(h).slice(0, 9) : '?');
// 세션이 지금 일하는 폴더: 판의 git 조사가 본 폴더(hook의 cwd·터미널의 foreground_cwd, claude -w면 워크트리) → 없으면 띄운 폴더
// P363: 판이 다시 떠 git을 아직 못 읽었으면 hook·stream이 알린 지금 폴더(rt.cwd, 판 기록에 남는다)를 쓴다(패널 없는 SDK 워크트리 세션이 저장소 뿌리로 판정돼 병합을 놓치지 않게)
// P412: 판이 아는 제 워크트리(rt.home, home-wt.mjs)가 있고 지금 폴더가 워크트리가 아니면(잠재웠다 깬 뒤 주 체크아웃에서 이어 간 옛 세션 등) 그 워크트리로 판정한다
// P510: "지금 폴더가 워크트리"여도 제 워크트리 밖이면 제 워크트리로 판정한다. 부모가 자기 워크트리에서 띄운 하위는 띄운 폴더(s.cwd)가 부모의 워크트리라
//   잠재운 뒤(/exit) hook·git 기록이 그 폴더(링크 워크트리)로 바뀐다. 예전 조건(!isWorktree)으로는 부모의 워크트리로 판정해 parent_worktree가 됐다
export const awayFromHome = (s) => { const h = s && s.rt && s.rt.home; if (!h || !h.path) return false; const g = s.git; return !(g && g.isWorktree) || !insidePath(g.root || g.cwd, h.path); };
export const workCwd = (s) => {
  const h = s && s.rt && s.rt.home;
  if (h && h.path && awayFromHome(s)) return h.path;
  return (s && s.git && s.git.cwd) || (s && s.rt && s.rt.cwd) || (s && s.cwd) || null;
};
const dirExists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
// P412: done 판정을 제 워크트리로 했을 때 부모 글에 붙는 한 줄(브랜치와 두 경로)
// P421: lang = 받는 부모의 세션 언어
export function homeNoteOf(child, name, { gone = false, lang = DEFAULT_LANG } = {}) {
  const h = child && child.rt && child.rt.home; if (!h) return null;
  const now = (child.git && child.git.cwd) || (child.rt && child.rt.cwd) || child.cwd || '?';
  return t(lang, gone ? 'home.gone' : 'home.moved', { name, path: h.path, branch: h.branch || null, now: slash(now) });
}

// P421: lang = merger 세션 언어(또는 atrium guide merger를 친 세션의 언어). file을 주면 그 파일(시험)
const readGuide = (files, lang, file) => { const l = langOf(lang); const f = file || files[l] || files.en; try { return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return t(l, 'guide.unread', { error: e.message }); } };
export function readMergerGuide(lang = DEFAULT_LANG, file = null) { return readGuide(MERGER_GUIDE_FILE, lang, file); }
export function readReviewGuide(lang = DEFAULT_LANG, file = null) { return readGuide(MERGER_REVIEW_FILE, lang, file); }

// .atrium/merge.json → { config: { target, where, push, guide, review, model, effort, land }, source, problems }. 잘못된 칸은 기본값으로 두고 problems에 적는다
//   P510: review(보고 합치기, 기본 false), model·effort(그 저장소 merger의 모델·노력 덮어쓰기, null = 판 설정. 값은 판 설정 mergerModel·mergerEffort와 같은 범위)
// P421: lang = problems 글의 언어(받는 쪽: 창은 판 언어, 병합 일 글은 merger 언어)
export function readMergeConfig(root, { lang = DEFAULT_LANG } = {}) {
  const config = { target: null, where: 'worktree', push: false, guide: null, review: false, model: null, effort: null, land: DEFAULT_LAND };
  const problems = [];
  const file = root ? path.join(root, MERGE_CONFIG) : null;
  let raw = null;
  try { raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch { return { config, source: null, problems }; }
  let j;
  try { j = JSON.parse(raw); } catch (e) { return { config, source: MERGE_CONFIG, problems: [t(lang, 'cfg.json', { file: MERGE_CONFIG, error: e.message })] }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { config, source: MERGE_CONFIG, problems: [t(lang, 'cfg.object', { file: MERGE_CONFIG })] };
  for (const k of Object.keys(j)) if (!MERGE_KEYS.includes(k)) problems.push(t(lang, 'cfg.unknown', { key: k }));
  if (j.target != null) { if (typeof j.target === 'string' && BRANCH_RE.test(j.target)) config.target = j.target; else problems.push(t(lang, 'cfg.target', { v: JSON.stringify(j.target) })); }
  if (j.where != null) { if (MERGE_WHERE.includes(j.where)) config.where = j.where; else problems.push(t(lang, 'cfg.where', { v: JSON.stringify(j.where) })); }
  if (j.push != null) { if (typeof j.push === 'boolean') config.push = j.push; else problems.push(t(lang, 'cfg.push', { v: JSON.stringify(j.push) })); }
  if (j.guide != null) {
    const g = typeof j.guide === 'string' ? j.guide.trim() : '';
    if (g && !path.isAbsolute(g) && !g.split(/[\\/]/).includes('..')) config.guide = g.split('\\').join('/'); else problems.push(t(lang, 'cfg.guide', { v: JSON.stringify(j.guide) }));
  }
  if (j.review != null) { if (typeof j.review === 'boolean') config.review = j.review; else problems.push(t(lang, 'cfg.review', { v: JSON.stringify(j.review) })); }
  let landSet = false;
  if (j.land != null) { if (MERGE_LANDS.includes(j.land)) { config.land = j.land; landSet = true; } else problems.push(t(lang, 'cfg.land', { v: JSON.stringify(j.land) })); } // k16
  if (j.model != null) { if (validModel(j.model)) config.model = j.model; else problems.push(t(lang, 'cfg.model', { v: JSON.stringify(j.model) })); }
  if (j.effort != null) { if (validEffort(j.effort)) config.effort = j.effort; else problems.push(t(lang, 'cfg.effort', { list: EFFORTS.filter(Boolean).join('·'), v: JSON.stringify(j.effort) })); }
  return { config, source: MERGE_CONFIG, problems, ...(landSet ? { landSet } : {}) };
}

// P510: merge.json model·effort 칸 검사(판 설정의 병합 봇 모델·노력과 같은 범위. 빈 글은 받지 않는다: 지우려면 null)
export const validModel = (v) => typeof v === 'string' && !!v && SETTINGS.mergerModel.pattern.test(v);
export const validEffort = (v) => typeof v === 'string' && !!v && EFFORTS.includes(v);

// merger 이름: merger-<워크스페이스>-<브랜치>(영문 소문자로 시작, 소문자·숫자·-·_, 32자까지). 닫힌 세션의 이름은 다시 쓸 수 있다. 열린 다른 세션이 쓰면 -2, -3…
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
export function mergerNameOf({ wsName, target, taken = new Set() }) {
  const w = slug(wsName).slice(0, 12).replace(/-+$/, '');
  let base = ('merger-' + (w ? w + '-' : '') + slug(target)).slice(0, NAME_MAX).replace(/[-_]+$/, '');
  if (!/^[a-z]/.test(base)) base = 'merger';
  const has = (n) => [...taken].some((x) => String(x).toLowerCase() === n);
  if (!has(base)) return base;
  for (let i = 2; i < 100; i++) { const n = base.slice(0, NAME_MAX - String(i).length - 1) + '-' + i; if (!has(n)) return n; }
  return 'merger-' + Date.now().toString(36);
}
// merger의 워크트리 폴더(합칠 브랜치마다 하나, 세대가 바뀌어도 남는다). .atrium/의 런타임 폴더(merge/ 등)는 git 밖(.atrium/.gitignore, K1)
export const mergerWorktreeOf = (root, target) => slash(path.join(root, '.atrium', 'merge', slug(target) || 'target'));

// 판정(순수). → { route, why, ask }
//   why: merger(merger 자신·합치기 일), off, answered_off, not_git, not_worktree, other_repo, parent_worktree, detached, no_target, same_branch, no_commits, ask, ok
//   P320 parent_worktree: 하위의 작업 트리 뿌리가 일을 맡긴 부모의 작업 트리 뿌리와 같다(--worktree 없이 부모 워크트리를 물려받은 보조 하위).
//     그 브랜치는 부모가 아직 일하는 브랜치라 합치지 않고 보통 done(부모에게 보고)으로 둔다. 부모가 끝날 때 부모의 done이 합친다
export function mergeVerdict({ mode = 'ask', answer = null, probe = null, repoCommonDir = null, target = null, isMerger = false, parentRoot = null }) {
  const no = (why, extra = {}) => ({ route: false, why, ask: false, ...extra });
  if (isMerger) return no('merger');
  if (mode === 'off') return no('off');
  if (!probe) return no('not_git');
  if (!probe.isWorktree) return no('not_worktree');
  if (repoCommonDir && !same(probe.commonDir, repoCommonDir)) return no('other_repo');
  if (parentRoot && probe.root && same(probe.root, parentRoot)) return no('parent_worktree');
  if (!probe.branch) return no('detached');
  if (!target) return no('no_target');
  if (probe.branch === target) return no('same_branch');
  if (!(probe.ahead > 0)) return no('no_commits');
  if (mode === 'ask' && answer !== 'on') return answer === 'off' ? no('answered_off') : no('ask', { ask: true });
  return { route: true, why: 'ok', ask: false };
}

// 합치기 일의 할 일(판이 쓰는 머리 + 하위의 done 글 그대로). 첫 줄이 카드와 알림의 일 이름이 된다
// P510: x.brief = 지시서 기록({ dir, files, followups }, 있으면 한 줄), x.skip = 보지 않고 합치는 까닭 한 줄, x.review = 보고 합치기 칸(reviewLines)
// P421: x.lang = merger 세션 언어(없으면 en)
export function mergeJobText(x) {
  const lang = x.lang || DEFAULT_LANG;
  const lines = [
    t(lang, 'job.title', { child: x.child, branch: x.branch, target: x.target }),
    '',
    ...(x.skip ? ['- ' + x.skip] : []),
    t(lang, 'job.parent', { parent: x.parent }),
    t(lang, 'job.child', { child: x.child, kind: x.childKind && x.childKind !== 'claude' ? x.childKind : null }),
    t(lang, 'job.worktree', { path: slash(x.worktree) }),
    ...(x.remote ? [t(lang, 'job.remote', { path: x.remote.path, dirty: x.remote.dirty })] : []), // P450
    t(lang, 'job.branch', { branch: x.branch, tip: x.tip || '?', ahead: x.ahead ?? '?', dirty: x.dirty ?? '?' }),
    t(lang, 'job.target', { target: x.target, holder: x.holder ? slash(x.holder) : null }),
    t(lang, 'job.mine', { path: slash(x.mergerWorktree) }),
    t(lang, 'job.where', { where: x.where, push: t(lang, x.push ? 'on' : 'off'), guide: x.guide || null, source: x.configSource || null, file: MERGE_CONFIG }),
  ];
  if (x.brief) lines.push(t(lang, 'job.brief', { line: briefLine(x.brief, lang) }));
  if (x.problems && x.problems.length) lines.push(t(lang, 'job.problems', { file: MERGE_CONFIG, list: x.problems.join('; ') }));
  if (x.review) lines.push('', ...reviewLines(x));
  lines.push('', t(lang, 'job.done', { child: x.child }), String(x.doneText || '').replace(/\s+$/, ''));
  return lines.join('\n');
}
// P510: 지시서 기록 한 줄: 마지막 사본(여럿이면 수)과 덧붙인 지시 파일
export function briefPath(b) { const f = b && b.files && b.files.length ? b.files[b.files.length - 1] : null; return b ? b.dir + (f ? '/' + f.name : '') : null; }
export function briefLine(b, lang = DEFAULT_LANG) {
  if (!b) return null;
  const n = b.files ? b.files.length : 0;
  return briefPath(b) + (n > 1 ? t(lang, 'brief.copies', { n }) : '') + (b.followups ? t(lang, 'brief.followups', { n: b.followups, file: b.dir + '/followups.md' }) : '');
}
// 넘치는 글은 앞만 싣고 남은 수를 적는다
export const clipMore = (s, max, lang = DEFAULT_LANG) => { const x = String(s || '').replace(/\s+$/, ''); return x.length > max ? x.slice(0, max) + t(lang, 'clip.more', { n: x.length - max }) : x; };
// P510: 보고 합치기 칸(순수). r = { round, rounds, base, worktree, tip, target, branch, laneLines, spec, followups, prev, parent }
export function reviewLines(x) {
  const r = x.review; const wt = slash(x.worktree); const lang = x.lang || DEFAULT_LANG;
  const out = [t(lang, 'rv.head', { round: r.round, rounds: r.rounds })];
  if (r.base && x.tip) out.push(t(lang, 'rv.diff', { wt, base: r.base, tip: x.tip }));
  else out.push(t(lang, 'rv.nobase', { wt, target: x.target, branch: x.branch }));
  out.push(t(lang, x.brief ? 'rv.brief' : 'rv.nobrief'));
  if (r.prev) out.push(t(lang, 'rv.prev'));
  if (r.laneLines && r.laneLines.length) out.push('', ...r.laneLines);
  if (!x.brief && r.spec != null) out.push('', t(lang, 'rv.spec', { parent: x.parent, child: x.child }), clipMore(r.spec, INLINE_MAX, lang));
  if (!x.brief && r.followups && r.followups.length) {
    out.push('', t(lang, 'rv.followups', { n: r.followups.length }));
    for (const f of r.followups.slice(-FOLLOWUPS_SHOWN)) out.push('- ' + new Date(f.at).toISOString().slice(0, 16).replace('T', ' ') + ' @' + f.from + ': ' + clipMore(f.text, FOLLOWUP_MAX, lang));
    if (r.followups.length > FOLLOWUPS_SHOWN) out.push(t(lang, 'rv.more', { n: r.followups.length - FOLLOWUPS_SHOWN }));
  }
  if (r.prev) out.push('', t(lang, 'rv.prevHead', { merger: r.prev.merger || 'merger', unit: r.prev.unit }), clipMore(r.prev.text, INLINE_MAX, lang));
  return out;
}
// P510: 마일스톤 기준 줄(레인 항목으로 맡긴 일). 계약 줄은 싣지 않는다
export function laneLinesFor(doc, items, lang = DEFAULT_LANG) {
  const out = [];
  if (!doc) return out;
  const seen = new Set();
  for (const id of items || []) {
    const f = findItem(doc, id);
    if (!f || seen.has(f.ms.code)) continue;
    seen.add(f.ms.code);
    out.push(t(lang, 'lane.head', { code: f.ms.code, title: f.ms.title || '' }));
    const cs = f.ms.criteria || [];
    if (!cs.length) out.push(t(lang, 'lane.none'));
    for (const c of cs) out.push('- ' + c.id + ' [' + c.state + (c.who === 'user' ? t(lang, 'lane.human') : '') + '] ' + c.text);
  }
  return out;
}
// P325: 치우기 일(사람이 판에서 "워크트리 치우기"를 눌렀고 이 리포는 merger가 켜져 있다). 첫 줄이 카드와 알림의 일 이름
// P421: x.lang = merger 세션 언어
export function discardJobText(x) {
  const lang = x.lang || DEFAULT_LANG;
  const lines = [
    t(lang, 'dc.title', { child: x.child, branch: x.branch || null }),
    '',
    t(lang, 'dc.session', { child: x.child }),
    t(lang, 'dc.worktree', { path: slash(x.worktree) }),
    t(lang, 'dc.branch', { branch: x.branch || null, tip: x.tip || '?', target: x.target || '?', ahead: x.ahead ?? '?', dirty: x.dirty ?? '?' }),
    t(lang, 'dc.todo', { rm: BT + 'git -C ' + slash(x.root) + ' worktree remove ' + (x.force ? '--force ' : '') + slash(x.worktree) + BT, del: x.keepBranch || !x.branch ? null : BT + 'git -C ' + slash(x.root) + ' branch -D ' + x.branch + BT }),
    t(lang, 'dc.choice', { keepBranch: !!x.keepBranch, force: !!x.force }),
  ];
  return lines.join('\n');
}
export function discardHeader({ unitId, child, lang = DEFAULT_LANG }) {
  return [t(lang, 'dh.1', { child, unitId }), t(lang, 'dh.2'), t(lang, 'dh.3')].join('\n');
}
// 합치기 일 머리(세 줄, 판 알림 꼴). 첫 줄은 text.mjs RELATION_LINE 꼴이라 카드에는 아래 할 일만 지시로 보인다
// P510: review = 보고 합치기 일(둘째 줄에 고칠 것 길이 붙는다). 그 밖은 그대로
// P421: lang = merger 세션 언어
export function mergeHeader({ unitId, parent, child, review = false, lang = DEFAULT_LANG }) {
  return [t(lang, 'mh.1', { parent, child, unitId }), t(lang, 'mh.2', { child, review }), t(lang, 'mh.3')].join('\n');
}
// 하위 일 머리 셋째 줄 끝(브랜치에서 일하는 하위, 기능이 꺼지지 않은 워크스페이스). P421: 하위 세션 언어로 고른다
const landTailOf = (lang, v) => t(lang, 'child.landTail', v); // k16: childTail 안에서는 t가 세션 이름이라 밖에 둔다
export const MERGE_CHILD_TAIL = { en: t('en', 'child.tail'), ko: t('ko', 'child.tail') };
// P510: 고칠 것 일(merge_fix) 머리 셋째 줄 끝. P421: lang = 워커 세션 언어(일 meta.mergeFix.lang). P421 전에 만든 고칠 것 일(lang 없음)은 한국어 머리를 받던 워커라 ko
export const fixTail = ({ round, rounds, lang = 'ko' }) => t(lang, 'fix.tail', { round, rounds });
// P510: 고칠 것 일이 열린 고리의 다른 일이 done ok로 닫혔다(병합을 따로 맡기지 않는다: 한 고리에 열린 것 하나). P421: lang = 받는 부모의 언어
export const fixOpenLine = ({ fix, child, lang = DEFAULT_LANG }) => t(lang, 'fix.open', { fix, child });
// P510: 붙잡힌 병합(맡긴 세션이 받는 글). P421: lang = 받는 세션의 언어
export function heldText({ held, merger, child, src, unitId, round, rounds, lane, text, report, why, lang = DEFAULT_LANG }) {
  const where = t(lang, 'held.where', { src, lane: !!lane, no: lane ? lane.no : null, items: lane ? lane.items.join(', ') : '' });
  const head = held === 'cap' ? t(lang, 'held.cap', { merger, child, where, rounds }) : t(lang, 'held.why', { merger, child, where, round, rounds, why });
  const pick = t(lang, 'held.pick', { unitId, child, items: lane ? lane.items.join(',') : null });
  const out = [head, pick];
  if (text && String(text).trim()) out.push('', t(lang, 'held.text'), String(text).replace(/\s+$/, ''));
  if (report) out.push('', t(lang, 'record', { report }));
  return out.join('\n');
}
// P421: lang = 병합 일 글을 받는 merger의 언어
export const goSkip = (why, lang = DEFAULT_LANG) => t(lang, 'skip.go', { why: String(why).replace(/[.。]+$/, '') });
export const skipLine = (why, lang = DEFAULT_LANG) => t(lang, 'skip.line', { why });
const heldShort = (held, lang) => t(lang, held === 'cap' ? 'held.cap.short' : held === 'invalid' ? 'held.invalid.short' : 'held.short');
const reportOf = (records, lang = DEFAULT_LANG) => (records && records.files && records.files.length ? (records.files.length === 1 ? records.dir + '/' + records.files[0].name : t(lang, 'report.many', { dir: records.dir, n: records.files.length })) : null);

// merger가 failed로 닫은 글 끝에 붙는 줄(부모가 받는다). P421: lang = 부모의 언어
export function mergeFailLines({ child, worktree, branch, merger, lang = DEFAULT_LANG }) {
  return [t(lang, 'fail', { merger, child, worktree: slash(worktree), branch })];
}
// P275: merger가 ok로 닫았지만 판이 git으로 보니 합칠 브랜치에 하위의 끝 커밋이 없다(또는 읽지 못했다). failed와 같이 다루며 부모가 받는 글 맨 앞에 붙는 줄
export function mergeUnverifiedLine({ merger, child, tip, target, hash, contains, lang = DEFAULT_LANG }) {
  return t(lang, contains === false ? 'unverified.missing' : 'unverified.unknown', { merger, child, tip: short(tip), target, hash: short(hash) });
}
// P275: merger 종류 고르기(순수). 설정 종류가 설치돼 있으면(또는 판이 설치 목록을 모르면) 설정대로, 아니면 설치된 하네스 가운데 MERGER_FALLBACKS 차례로. 없으면 null
//   kinds: adapter.agentKinds()의 [{ kind, installed }]. 설정 모델이 Claude 기본 모델인데 종류가 Claude가 아니면 모델을 넘기지 않는다(그 하네스의 기본 모델)
export const MERGER_FALLBACKS = [{ kind: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' }, { kind: 'codex', model: null, effort: 'medium' }];
// P285: read = 판이 하네스 목록을 읽었는가(readKinds). 읽지 못했으면(오류·빈 목록·시간 넘김) 설정 종류로 띄워 본다(띄우기가 실패하면 그때 부모에게).
//   읽었는데 그 종류가 없을 때만(installed: false) Claude Code → Codex로 바꾸거나 null. installed: null(where.exe가 답하지 못함)은 있는 것으로 본다
export function pickMergerSpawn({ kinds = [], set = {}, read = true } = {}) {
  const kind = String(set.mergerKind || '').trim().toLowerCase() || 'claude';
  const has = (k) => kinds.some((x) => x && x.kind === k && x.installed !== false);
  if (!read || !kinds.length || has(kind)) {
    const model = set.mergerModel && !(kind !== 'claude' && set.mergerModel === DEFAULTS.mergerModel) ? set.mergerModel : null;
    return { kind, model, effort: set.mergerEffort || null, picked: 'setting', wanted: kind };
  }
  for (const f of MERGER_FALLBACKS) if (has(f.kind)) return { ...f, picked: 'installed', wanted: kind };
  return null;
}
// P287: merger 승인 방식 고르기(순수) → { mode, from: setting | parent | null, dropped }.
//   설정 mergerPermission이 빈 값·inherit이면 부모의 방식(전과 같음). 고른 종류(kind, 바뀌어 쓰인 종류)가 받지 않는 값이면 부모 따름으로 되돌리고 dropped에 그 값.
//   받는 값: Claude Code는 세션 띄우기 창의 승인 방식 모두, 그 밖은 판이 승인 인자로 옮기는 표(branch.mjs APPROVAL_ARGS)의 키
export const permissionModesOf = (kind) => (kind === 'claude' ? [...PERMISSION_MODES] : APPROVAL_ARGS[kind] ? Object.keys(APPROVAL_ARGS[kind]) : []);
export function mergerPermissionOf({ kind, set = {}, parentMode = null } = {}) {
  const want = String(set.mergerPermission || '').trim();
  const parent = parentMode ? { mode: parentMode, from: 'parent' } : { mode: null, from: null };
  if (!want || want === 'inherit') return { ...parent, dropped: null };
  if (permissionModesOf(kind).includes(want)) return { mode: want, from: 'setting', dropped: null };
  return { ...parent, dropped: want };
}
// P285: 하네스 목록 읽기 → { kinds, read, why }. 어댑터 없음·오류·빈 목록·시간 넘김은 read: false(why에 까닭)
export const KINDS_WAIT_MS = 15_000; // agentKinds를 기다리는 시간(where.exe가 종류마다 5초까지)
export const TERM_WAIT_MS = 120_000; // 판이 막 떴을 때 터미널 서버 연결을 기다리는 시간
export const RECOVER_DELAY_MS = 10_000; // 터미널 서버에 연결된 뒤(세션 다시 붙이기가 끝나도록) 남은 합치기 일을 보기까지
// P421: lang = 판 언어(까닭은 창 설정 › 합치기 탭과 부모 알림에 보인다)
export async function readKinds(adapter, { timeoutMs = KINDS_WAIT_MS, lang = DEFAULT_LANG } = {}) {
  if (!adapter || typeof adapter.agentKinds !== 'function') return { kinds: [], read: false, why: t(lang, 'kinds.none') };
  let tm = null;
  try {
    const ks = await Promise.race([adapter.agentKinds(), new Promise((_, rej) => { tm = setTimeout(() => rej(apiError('timeout', t(lang, 'kinds.timeout', { s: timeoutMs / 1000 }))), timeoutMs); })]);
    if (!Array.isArray(ks) || !ks.length) return { kinds: [], read: false, why: t(lang, 'kinds.empty') };
    return { kinds: ks, read: true, why: null };
  } catch (e) { return { kinds: [], read: false, why: t(lang, 'kinds.fail', { error: e.message || e.code || String(e) }) }; } finally { if (tm) clearTimeout(tm); }
}
// 사람과 판 로그에 보일 읽은 목록: "claude 없음, codex 없음, pi 있음, dsh 모름"(en: missing·installed·unknown)
export const kindsLine = (kinds, lang = DEFAULT_LANG) => (kinds || []).filter((k) => k && k.kind).map((k) => k.kind + ' ' + t(lang, k.installed === false ? 'kinds.missing' : k.installed == null ? 'kinds.unknown' : 'kinds.installed')).join(', ');
// P285: no_kind 까닭(읽은 목록을 붙인다)
export function noKindWhy({ set = {}, kinds = [], lang = DEFAULT_LANG } = {}) {
  return t(lang, 'noKind', { kind: String(set.mergerKind || '').trim() || 'claude', list: kindsLine(kinds, lang) || t(lang, 'kinds.nothing') });
}
// 부모에게 돌려보낼 때(merger를 띄우지 못함) 붙는 줄. P421: lang = 부모의 언어
export const mergeFallbackLine = (why, lang = DEFAULT_LANG) => t(lang, 'fallback', { why });
// 부모의 atrium items에 보이는 합치기 상태
// P510: 보고 합치기로 돌려보냈으면 fixing, 붙잡혔으면 held(넘김·새 일로 갈음되면 failed와 같이)
export const reviewHeld = (mu) => { const r = mu && mu.meta && mu.meta.review; return !!(r && r.verdict === 'held' && !r.go && !r.superseded); };
export function mergeState(mu, lastTry) {
  if (!mu) return null;
  if (mu.status === 'done') return 'merged';
  if (mu.status === 'failed' && mu.meta && mu.meta.review && mu.meta.review.verdict === 'fix') return 'fixing';
  if (mu.status === 'failed' && reviewHeld(mu)) return 'held';
  if (mu.status === 'failed') return 'failed';
  if (mu.status === 'cancelled') return 'cancelled';
  return mu.to && lastTry ? 'merging' : 'queued';
}

// P290: 합치기 정리 알림(merger가 닫힐 때 판이 쓴다. merger 에이전트는 따로 보고하지 않는다)
//   merger가 끝낸 합치기 일은 meta.summary = 'pending'으로 표시해 두고, 그 키의 merger가 닫힐 때(retire: idle·jobs·exited, 사람이 닫음)
//   또는 판이 그 키의 merger가 없음을 알아챌 때(recover) 부모별로 묶어 알림 하나씩 보낸 뒤 'sent'로 바꾼다(판 기록이라 판이 다시 떠도 다시 보내지 않는다)
// 하위 done 글에서 "사용자가 얻는 것 …"(; 또는 줄 끝까지). P421: 영어 done 글의 "User gets …"도
export function gainOf(text) {
  const m = /(?:사용자가\s*얻는\s*것|\buser\s+gets\b)\s*[:：]?\s*([^;\n]+)/i.exec(String(text || ''));
  return m ? clip(m[1].trim().replace(/[.。]$/, ''), 160) : null;
}
// merger done 글에서 검토 파일 경로와 dev 빌드
export function reviewOf(text) { const m = /[\w./\\-]*review\.md/.exec(String(text || '')); return m ? m[0].split('\\').join('/') : null; }
export function devBuildOf(text) { const m = /\bdev\.(\d+)\b/.exec(String(text || '')); return m ? 'dev.' + m[1] : null; }
// 합치기 일의 하위 done 글(spec의 "## @<하위>의 done 글" 아래)
// P421: 영어 머리("## @x's done report")도
export const childDoneOf = (spec) => { const s = String(spec || ''); const i = s.search(/^## @[^\n]*(?:의 done 글|'s done report)$/m); return i < 0 ? '' : s.slice(s.indexOf('\n', i) + 1); };
// 정리 줄 하나(순수)
// P421: lang = 받는 부모의 언어
export function summaryLine(u, lang = DEFAULT_LANG) {
  const m = u.meta || {}; const child = '@' + (m.child || '?');
  if (u.status === 'failed') return t(lang, 'sum.failed', { child });
  const said = (m.merged && m.merged.text) || (m.merged && m.merged.line) || '';
  const parts = [t(lang, 'sum.merged', { hash: short(m.merged && m.merged.hash), target: m.target || null })];
  const dev = devBuildOf(said); if (dev) parts.push(dev);
  const gain = gainOf(childDoneOf(u.spec)); if (gain) parts.push(t(lang, 'sum.gain', { gain }));
  const rv = reviewOf(said); if (rv) parts.push(t(lang, 'sum.review', { path: rv }));
  const rec = u.records; // P334: 하위가 done --record로 남긴 기록(원래 일의 records, summarize가 붙인다)
  if (rec && rec.files && rec.files.length) parts.push(t(lang, 'sum.record', { dir: rec.dir, name: rec.files[0].name, n: rec.files.length }));
  return '- ' + child + ': ok, ' + parts.join(' · ');
}
// k8(검수 위험 2): 정본 신선도 고리. 하위 브랜치가 바꾼 파일(합칠 브랜치와의 merge-base..끝 커밋)을 know-core route(atrium know --for와
//   같은 판정)에 태워, 합친 뒤 지휘 세션이 손볼 주제 정본을 정리 알림에 한 줄로 싣는다. LLM의 기억 대신 판이 고리를 닫는다.
//   root: 워크스페이스 뿌리(.atrium/topics가 있는 곳), cwd: 하위의 작업 트리. 주제 정본이 없는 저장소·git을 못 읽으면 null(조용)
export const CANON_TOPICS_MAX = 20; // 일 하나에 남기는 주제 수
export const CANON_NONE_MAX = 200; // 일 하나에 남기는 관할 밖 파일 수(여러 일의 합집합을 세는 데만 쓴다)
export const CANON_SHOWN = 6; // 정리 알림 한 줄에 보이는 주제 수(나머지는 수)
// k17(M3d): 워커가 고친 정본 파일(I1: 지휘 세션만 고치는 BRIEF·ARCH·PLAN·testing·topics·know.json). 검색 등급의 isCanonPath(know-text.mjs)보다 넓다
const CANON_EDIT = /^\.atrium\/(?:(?:BRIEF|ARCH|PLAN|testing)\.md|know\.json|topics\/.+\.(?:md|markdown))$/i;
const hasTopics = (d) => !!d && fs.existsSync(path.join(d, '.atrium', 'topics'));
export async function canonOfChange(root, cwd, target, tip) {
  if (!root || !cwd || !target || !tip) return null;
  if (!hasTopics(root)) return null; // k17(M3c): 주제 정본이 없는 저장소는 git을 부르지 않는다(뿌리에 topics가 없으면 아래 판정도 늘 null이었다)
  const base = await mergeBaseOf(cwd, target, tip).catch(() => null);
  const files = base ? await changedFiles(cwd, base, tip).catch(() => null) : null;
  if (!files || !files.length) return null;
  const { route } = await import('./know-core.mjs'); // 색인(sqlite)까지 싣는 모듈이라 이때만 읽는다
  const own = hasTopics(cwd) ? cwd : root; // k15: 하위 브랜치가 나누거나 고친 topics로 판정한다(없으면 워크스페이스 뿌리)
  const r = route({ root: own }, { targets: files });
  if (!r.topics) return null;
  const edited = files.filter((f) => CANON_EDIT.test(f)).slice(0, CANON_TOPICS_MAX); // k17(M3d): 있을 때만 싣는다(코드만 고친 일은 그대로)
  return { topics: r.results.map((x) => x.pointer).slice(0, CANON_TOPICS_MAX), none: r.unmatched.slice(0, CANON_NONE_MAX), ...(edited.length ? { edited } : {}) };
}
// 정리 알림의 정본 한 줄(순수): 합친 일들의 meta.canon 합집합 → 글 | null(실어 둔 것이 없다)
export function canonLine(units, lang = DEFAULT_LANG) {
  const cs = units.filter((u) => u.status !== 'failed' && u.meta && u.meta.canon).map((u) => u.meta.canon);
  if (!cs.length) return null;
  const topics = [...new Set(cs.flatMap((c) => c.topics || []))];
  const none = new Set(cs.flatMap((c) => c.none || [])).size;
  if (!topics.length && !none) return null;
  return t(lang, 'sum.canon', { topics: topics.slice(0, CANON_SHOWN), more: Math.max(0, topics.length - CANON_SHOWN), none });
}
// k17(M3d): 하위 브랜치가 정본 파일을 고쳤다는 한 줄(순수): 합친 일들의 meta.canon.edited 합집합 → 글 | null
export function canonEditedLine(units, lang = DEFAULT_LANG) {
  const files = [...new Set(units.filter((u) => u.status !== 'failed' && u.meta && u.meta.canon).flatMap((u) => u.meta.canon.edited || []))];
  if (!files.length) return null;
  return t(lang, 'sum.canonEdited', { files: files.slice(0, CANON_SHOWN), more: Math.max(0, files.length - CANON_SHOWN) });
}
// k17: 부모에게 바로 가는 done 알림의 정본 줄들(순수). canon = planFor가 실은 값(단위 meta.canon, 병합 일 meta.canon)
export function canonDoneLines(canon, lang = DEFAULT_LANG) {
  if (!canon) return [];
  const us = [{ status: 'done', meta: { canon } }];
  return [canonLine(us, lang), canonEditedLine(us, lang)].filter(Boolean);
}
// 부모 하나에게 가는 정리 알림(순수). extra: 문서 규칙 꼬리 줄
export function mergeSummaryText({ merger, units, extra = [], lang = DEFAULT_LANG }) {
  const ok = units.filter((u) => u.status !== 'failed').length; const bad = units.length - ok;
  const canon = [canonLine(units, lang), canonEditedLine(units, lang)].filter(Boolean); // k8. k17(M3d): 정본을 고친 하위
  return [t(lang, 'sum.head', { merger, ok, bad }), ...units.map((u) => summaryLine(u, lang)), ...canon, ...(extra.length ? ['', ...extra] : [])].join('\n');
}

export class Merger {
  // b: 백엔드(sessions, store, spawn, kill, sleeper, queue, adapter, api, log). units: WorkUnits. opts.settings: () => 설정(시험)
  // k16: landDefault = merge.json에 land가 없을 때의 착지 방식(판은 늘 self. 옛 merger 흐름 시험이 merger로 띄운다)
  constructor(b, units, { landDefault = DEFAULT_LAND, settings = null, jobs = MERGER_JOBS, sleepDelayMs = 300, termWaitMs = TERM_WAIT_MS, kindsWaitMs = KINDS_WAIT_MS, recoverDelayMs = RECOVER_DELAY_MS } = {}) {
    this.b = b; this.units = units; this.jobs = jobs; this.sleepDelayMs = sleepDelayMs; this._settings = settings; this.landDefault = MERGE_LANDS.includes(landDefault) ? landDefault : DEFAULT_LAND;
    this.termWaitMs = termWaitMs; this.kindsWaitMs = kindsWaitMs; this.recoverDelayMs = recoverDelayMs;
    this.termWaiting = new Set(); // P285: 터미널 서버를 기다리는 키(연결되면 다시 띄운다)
    // P285: 터미널 서버에 (다시) 연결되면 남은 합치기 일을 본다(판이 다시 떴을 때, 기다리던 일)
    if (b.adapter && typeof b.adapter.on === 'function') b.adapter.on('connected', () => this.recoverSoon('connected'));
    this.pendingSleep = new Map(); // 하위 세션 ID → 해 본 수(턴이 끝나면 재운다)
    this.sleeping = new Set();
    this.pendingCheck = new Set(); // 합치기 일을 닫은 merger(그 턴이 끝나면 수명을 본다)
    this.retiring = new Set(); // 닫는 중인 merger
    this.spawning = new Map(); // 키 → 띄우는 약속
    this.commonDirs = new Map(); // 워크스페이스 뿌리 → git 공통 폴더
    this.cfgs = new Map(); // P510: 키 → 판정 때 읽은 merge.json 칸(merger 띄우기가 파일을 다시 읽지 않게)
  }
  store() { return this.b.store; }
  log(m) { if (this.b.log) this.b.log(m); }
  emit(e, v) { try { if (this.b.api && this.b.api.broadcast) this.b.api.broadcast(e, v); } catch {} }
  // P338: 병합 봇이 런처를 골랐으면 종류·모델·노력은 그 런처를 따른다(settings.mjs resolveBotSettings)
  settings() { const f = this.b.features; const find = (id) => (f && f.launchers ? f.launchers.find(id) : null); if (this._settings) return resolveBotSettings({ ...DEFAULTS, ...this._settings() }, find); try { return f && f.settings ? resolveBotSettings(f.settings.get(), find) : DEFAULTS; } catch { return DEFAULTS; } }
  nameOf(id) { return this.units.nameOf(id); }
  // P421: 글 언어. 판 언어(설정 language), 세션 언어(띄울 때 값, 세션 ID나 세션), 그 키의 merger 언어(지금 merger가 없으면 새로 띄울 판 언어)
  boardLang() { try { return boardLangOf(this.settings()); } catch { return DEFAULT_LANG; } }
  langOf(x) { const s = typeof x === 'string' ? this.b.sessions.get(x) : x; return sessionLangOf(s || null, this.boardLang()); }
  mergerLang(key) { const s = key ? this.sessionOfKey(key) : null; return s ? this.langOf(s) : this.boardLang(); }
  // ---------- 기록(판 기록 meta) ----------
  meta(k) { return this.store().getMeta(k) || {}; }
  recs() { return this.meta(META_RECS); }
  rec(key) { return this.recs()[key] || null; }
  saveRec(key, r) { const all = this.recs(); if (r) all[key] = r; else delete all[key]; this.store().setMeta(META_RECS, all); }
  recOfSession(sid) { for (const [k, r] of Object.entries(this.recs())) if (r && r.sessionId === sid) return [k, r]; return [null, null]; }
  isMerger(s) { return !!s && (!!s.mergerKey || !!this.recOfSession(s.sessionId)[0]); }
  sessionOfKey(key) { const r = this.rec(key); const s = r && r.sessionId ? this.b.sessions.get(r.sessionId) : null; return s && !s.closedAt ? s : null; }
  wsRoot(ws) { const w = this.store().getWorkspace ? this.store().getWorkspace(ws) : null; return w && w.root ? w.root : null; }
  wsName(ws) { try { return workspaceNames(this.store().workspaces()).get(ws) || null; } catch { return null; } }
  // 이 워크스페이스의 모드: 설정(on|ask|off)과 기억한 답
  modeFor(ws) { const st = this.settings(); const mode = MERGER_MODES.includes(st.mergerMode) ? st.mergerMode : 'ask'; return { mode, answer: this.meta(META_ANSWERS)[ws] || null }; }
  enabledFor(ws) { const { mode, answer } = this.modeFor(ws); return mode === 'on' || (mode === 'ask' && answer === 'on'); }

  // ---------- 하위 일 머리 한 줄 ----------
  // k16: unit = 그 일(--review면 meta.landReview). 워커 착지 저장소면 착지 순서 꼬리, merger 저장소면 옛 꼬리
  childTail(t, unit = null) {
    if (!t || this.isMerger(t)) return null;
    const info = this.units.branch && this.units.branch.info ? this.units.branch.info.get(t.sessionId) : null;
    const remote = !!(this.b.remoteWt && this.b.remoteWt.isRemoteWt && this.b.remoteWt.isRemoteWt(t));
    const wt = (t.git && t.git.isWorktree) || (info && info.worktree) || remote;
    if (!wt) return null;
    const rec = remote && this.b.remoteWt.recOf ? this.b.remoteWt.recOf(t) : null;
    const ws = rec && rec.ws ? rec.ws : t.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    const r = root ? readMergeConfig(root) : null;
    const land = r && r.landSet ? r.config.land : this.landDefault;
    if (land === 'self') { const lang = this.langOf(t); const par = unit && unit.from && this.b.sessions ? this.b.sessions.get(unit.from) : null; // 대상이 비면 planFor처럼 맡긴 세션의 브랜치
      return landTailOf(lang, { target: (r && r.config.target) || (par && par.git && par.git.branch) || null, review: !!(unit && unit.meta && unit.meta.landReview), remote }); }
    const { mode, answer } = this.modeFor(t.workspaceKey);
    return mode === 'off' || (mode === 'ask' && answer === 'off') ? null : MERGE_CHILD_TAIL[this.langOf(t)];
  }
  // 합치기 일 머리와 꼬리(그 merger의 처음 일이면 안내를 붙인다)
  headerFor(unit) { const m = unit.meta || {}; const lang = this.langOf(unit.to); if (m.discard) return discardHeader({ unitId: unit.id, child: m.child || '?', lang }); return mergeHeader({ unitId: unit.id, parent: this.nameOf(unit.from), child: m.child || '?', lang, ...(m.review ? { review: true } : {}) }); } // P421: merger 세션 언어 // P325: 치우기 일. P510: 보고 합치기 일
  // 그 merger의 처음 일이면 merger 안내를, P510: 처음 받는 보고 합치기 일이면 "보고 합치기" 안내를 따로 붙인다(꺼진 저장소의 안내 글은 그대로)
  tailFor(unit) {
    const [k, r] = this.recOfSession(unit.to);
    if (!k) return '';
    const review = !!(unit.meta && unit.meta.review) && !r.reviewGuided;
    if (r.guided && !review) return '';
    this.saveRec(k, { ...r, guided: true, ...(review ? { reviewGuided: true } : {}) });
    const lang = this.langOf(unit.to); // P421: merger 세션 언어의 안내
    return (r.guided ? '' : '\n\n' + readMergerGuide(lang).trim()) + (review ? '\n\n' + readReviewGuide(lang).trim() : '');
  }
  // P510: 그 키의 merger가 닫히기까지의 병합 일 수(보고 합치기를 켠 저장소는 MERGER_REVIEW_JOBS)
  jobsOf(rec) { return rec && rec.review ? Math.min(this.jobs, MERGER_REVIEW_JOBS) : this.jobs; }

  // ---------- done ok의 갈래(work-units doneVerb) ----------
  async repoCommonDir(root) {
    if (this.commonDirs.has(root)) return this.commonDirs.get(root);
    const p = await branchProbe(root).catch(() => null);
    const c = p ? p.commonDir : null;
    if (c) this.commonDirs.set(root, c);
    return c;
  }
  // → null(이 기능과 상관없음) | { route: false, why, ask } | { route: true, ... }
  // k16: opts.land === 'self'면 워커 착지 판정(land.mjs): 판 설정 mergerMode·묻기를 보지 않고, 고칠 것·보고 합치기·정본 줄을 셈하지 않는다
  async planFor(child, unit, opts = {}) {
    if (!child || !unit || unit.origin === 'merge') return null;
    const self = opts.land === 'self';
    const isMerger = this.isMerger(child);
    const rw = this.b.remoteWt ? this.b.remoteWt.landingOf(child) : null; // P450: 원격 워크트리 하위는 판이 이 PC로 받아 둔 착지 워크트리로 판정한다
    if (!rw && sessionMachine(child)) return null; // P454: 착지한 원격 워크트리가 아닌 원격 하위(원격 폴더·홈)는 이 기능과 상관없다(부모에게). 키가 부모 것이어도 원격 posix 폴더로 이 PC git을 재지 않는다
    const ws = rw ? rw.ws : child.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    if (!root) return null;
    const { mode, answer } = self ? { mode: 'on', answer: null } : this.modeFor(ws);
    if (mode === 'off' || isMerger) {
      const v = mergeVerdict({ mode, isMerger });
      if (isMerger) return v;
      return { ...v, unitId: unit.id, canon: await this.directCanon(child, unit, root, rw).catch((e) => { this.log('done canon ' + e.message); return null; }) }; // k15: merger 없이 부모에게 바로 가는 done에도 관할 정본 줄
    }
    const cfg = opts.cfg && opts.root === root ? opts.cfg : readMergeConfig(root, { lang: this.boardLang() }); // P421: 문제 글은 병합 일 글(take가 merger 언어로 다시 맞춘다). k16: done이 착지 방식을 보며 읽은 것을 다시 쓴다
    const parent = unit.from !== unit.to ? this.b.sessions.get(unit.from) || null : null; // P321: 사람이 맡긴 병합(from = 그 세션 자신)은 리포의 브랜치
    const target = await this.mergeTargetOf(root, unit, cfg); // k17(M3c): planFor·directCanon이 같이 쓰는 대상 브랜치 계산
    const cwd = rw ? rw.dir : workCwd(child); // P450: 착지 워크트리. claude -w 하위는 띄운 폴더(s.cwd)가 아니라 판이 읽은 지금 폴더(s.git.cwd)에서 일한다
    // P412: 지금 폴더가 워크트리가 아니라 판이 아는 제 워크트리로 판정한다. 그 폴더가 지워졌으면 조용히 부모에게 보내지 않고 까닭(worktree_gone)과 한 줄을 붙인다
    const home = !rw && child.rt && child.rt.home && awayFromHome(child) && cwd === child.rt.home.path ? child.rt.home : null; // 지금 제 워크트리에 있으면 예전 판정 그대로(P510: 남의 워크트리에 있어도 제 워크트리로)
    const childName = shownName(child) || child.name;
    if (home) {
      const gone = !dirExists(home.path);
      this.store().addEvent(child.sessionId, 'merge_home', { unitId: unit.id, path: home.path, branch: home.branch || null, gone, now: (child.git && child.git.cwd) || (child.rt && child.rt.cwd) || null });
      this.log('merge plan @' + childName + ' by home worktree ' + home.path + (gone ? ' (gone)' : ''));
      if (gone) return { route: false, why: 'worktree_gone', ask: false, unitId: unit.id, ws, root, target, probe: null, cfg, homeNote: homeNoteOf(child, childName, { gone: true, lang: this.langOf(unit.from) }) };
    }
    const pcwd = workCwd(parent); // P320: 부모의 작업 트리 뿌리(같으면 같은 워크트리 보조 하위)
    const [probe, repoCommonDir, parentRoot] = await Promise.all([cwd ? branchProbe(cwd, target).catch(() => null) : null, this.repoCommonDir(root), pcwd ? worktreeRootOf(pcwd).catch(() => null) : null]);
    const v = mergeVerdict({ mode, answer, probe, repoCommonDir, target, parentRoot });
    const out = { ...v, unitId: unit.id, ws, root, target, probe, cfg, ...(rw ? { remote: rw.remote } : {}), ...(home ? { homeNote: homeNoteOf(child, childName, { lang: this.langOf(unit.from) }) } : {}) };
    if (v.ask) this.ask(ws, { child: shownName(child) || child.name, branch: probe.branch, target, root });
    if (!v.route) { // k15: 물어보는 중·사람이 끈 리포도 done은 부모에게 바로 간다. 하위 브랜치 변경의 관할 정본 줄을 싣는다
      if ((v.why === 'ask' || v.why === 'answered_off') && probe) out.canon = await canonOfChange(root, probe.root, target, probe.tip).catch(() => null);
      return out;
    }
    const list = await worktreeList(root).catch(() => null);
    const h = list ? list.find((w) => w.branch === target) : null;
    const res = { ...out, holder: h ? h.path : null };
    if (self) return res; // k16
    // P510: 한 고리에 열린 것 하나. 이 브랜치에 고칠 것 일이 열려 있으면(그 일 말고 다른 일이 닫혔다) 병합을 따로 맡기지 않고 부모에게 한 줄과 함께
    const fix = this.openFixOf(child, probe, unit);
    res.canon = await canonOfChange(root, probe.root, target, probe.tip).catch((e) => { this.log('merge canon ' + e.message); return null; }); // k8: 정리 알림의 정본 한 줄. k17(M3a): fix_open도 부모에게 바로 가므로 그 앞에서
    if (fix) return { ...res, route: false, why: 'fix_open', note: fixOpenLine({ fix: fix.id, child: childName, lang: this.langOf(unit.from) }) };
    if (cfg.config.review) res.review = await this.reviewPlan(child, unit, probe, target, mergeKey(ws, target)); // P510: 보고 합치기(켠 저장소만 git을 한 번 더 읽는다)
    return res;
  }
  // k16: 그 세션의 저장소 착지 방식(merge.json land: self | merger) | null(판정할 저장소가 없다). 원격 워크트리 하위는 판이 받아 둔 착지 워크트리의 저장소
  landOf(child) { const r = this.landInfo(child); return r ? r.mode : null; }
  // → { mode, cfg(readMergeConfig 결과: planFor가 다시 읽지 않게) } | null
  landInfo(child) {
    if (!child) return null;
    const rw = this.b.remoteWt ? this.b.remoteWt.landingOf(child) : null;
    if (!rw && sessionMachine(child)) return null;
    const ws = rw ? rw.ws : child.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    if (!root) return null;
    const r = readMergeConfig(root, { lang: this.boardLang() });
    return { mode: r.landSet ? r.config.land : this.landDefault, cfg: r, root };
  }
  // 합칠 브랜치: merge.json target, 부모 작업 트리의 브랜치, 워크스페이스 뿌리의 브랜치 순(planFor·directCanon이 같이 쓴다)
  //   P321: 사람이 맡긴 병합(from = 그 세션 자신)은 리포의 브랜치. #private가 아닌 까닭: 시험이 Object.create(Merger.prototype)로 판정을 부른다(p412)
  async mergeTargetOf(root, unit, cfg) {
    const parent = unit.from !== unit.to ? this.b.sessions.get(unit.from) || null : null;
    return cfg.config.target || (parent && parent.cwd ? await branchOf(parent.cwd).catch(() => null) : null) || (await branchOf(root).catch(() => null));
  }
  // k15: merger가 꺼진 리포의 done ok → 하위 작업 트리가 합칠 브랜치에서 갈라져 바꾼 파일의 관할 정본 | null(같은 브랜치·바꾼 것 없음·주제 정본 없음)
  async directCanon(child, unit, root, rw = null) {
    const cwd = rw ? rw.dir : workCwd(child);
    if (!cwd || !hasTopics(root)) return null; // k17(M3c): 주제 정본이 없는 저장소는 브랜치·작업 트리 뿌리도 읽지 않는다
    const target = await this.mergeTargetOf(root, unit, readMergeConfig(root, { lang: this.boardLang() }));
    if (!target) return null;
    const top = (await worktreeRootOf(cwd).catch(() => null)) || cwd;
    return canonOfChange(root, top, target, 'HEAD');
  }
  // P510: 그 하위의 같은 브랜치에 열린 고칠 것 일(그 일 자신은 빼고)
  openFixOf(child, probe, unit) {
    const st = this.store();
    if (!st.openMergeFixUnits || !probe) return null;
    return st.openMergeFixUnits().find((u) => u.id !== unit.id && u.meta && u.meta.mergeFix && u.meta.mergeFix.childId === child.sessionId && u.meta.mergeFix.branch === probe.branch) || null;
  }
  // P510: 보고 합치기 판정 → { skip } | { round, rounds, first, prev, base }
  async reviewPlan(child, unit, probe, target, key = null) {
    const fx = unit.origin === 'merge_fix' && unit.meta && unit.meta.mergeFix ? unit.meta.mergeFix : null;
    const first = fx ? fx.first : unit.id;
    const firstUnit = fx ? this.store().getUnit(first) : unit;
    const self = selfReviewOf(child);
    const lang = this.mergerLang(key); // P421: 병합 일 글을 받는 merger의 언어
    const skip = firstUnit && firstUnit.meta && firstUnit.meta.noReview ? t(lang, 'skip.noReview') : self ? t(lang, 'skip.self', { kind: self }) : null;
    if (skip) return { skip: skipLine(skip, lang) };
    const base = probe && probe.tip && target ? await mergeBaseOf(probe.root, target, probe.tip).catch(() => null) : null;
    return { round: fx ? fx.round + 1 : 1, rounds: fx ? fx.rounds : REVIEW_ROUNDS, first, prev: fx ? fx.merge : null, base };
  }
  // P510: 레인 항목 이음 → { planId, no, name, items } | null
  laneOfUnit(unitId) {
    const st = this.store();
    const links = st.unitLanes ? st.unitLanes(unitId) : [];
    if (!links.length) return null;
    const planId = links[0].planId; const r = st.getPlan ? st.getPlan(planId) : null;
    return { planId, no: r ? r.no : null, name: r ? r.name : null, items: links.filter((l) => l.planId === planId).map((l) => l.item) };
  }
  // P510: 보고 합치기 칸(병합 일 글에 싣는 것)
  reviewText(rv, lane, firstUnit, brief, lang = DEFAULT_LANG) {
    const st = this.store();
    let laneLines = [];
    try { const r = lane ? st.getPlan(lane.planId) : null; laneLines = r && !r.deletedAt ? laneLinesFor(r.doc, lane.items, lang) : []; } catch (e) { this.log('merge lane lines ' + e.message); }
    let prev = null;
    if (rv.prev) { const pu = st.getUnit(rv.prev); const pr = pu && pu.meta && pu.meta.review; if (pr) prev = { unit: pu.id, merger: pr.by || null, text: pr.said || '' }; }
    let followups = [];
    if (!brief && firstUnit && st.unitFollowups) try { followups = st.unitFollowups(firstUnit.to, firstUnit.id).map((f) => ({ at: f.at, from: f.from, text: f.text })); } catch (e) { this.log('merge followups ' + e.message); }
    return { round: rv.round, rounds: rv.rounds, base: rv.base, prev, laneLines, spec: brief ? null : firstUnit ? firstUnit.spec : null, followups };
  }
  // 합치기 일을 만들고 merger에게 넣는다(없으면 띄운다). done()이 부른다(동기) → { unit, merger }
  take(plan, child, unit, text) {
    const st = this.store();
    const key = mergeKey(plan.ws, plan.target);
    const mine = st.mergeUnitsOfChild ? st.mergeUnitsOfChild(child.sessionId) : [];
    const dup = this.dupOf(child, plan.probe, mine); // P369: 같은 하위·같은 끝 커밋의 합치기 일이 이미 있으면 새로 만들지 않는다
    if (dup) {
      st.addEvent(child.sessionId, 'merge_dup', { unitId: dup.id, source: unit.id, branch: plan.probe.branch, tip: plan.probe.tip, status: dup.status });
      this.log('merge dup ' + dup.id + ' @' + (shownName(child) || child.name) + ' ' + plan.probe.branch + ' ' + short(plan.probe.tip) + ' (' + dup.status + ')');
      this.pendingSleep.set(child.sessionId, 0);
      this.sleepSoon(child);
      const ds = dup.to ? this.b.sessions.get(dup.to) : null; const dr = this.rec(key);
      return { unit: dup.id, merger: ds ? shownName(ds) || ds.name : dr ? dr.name : null, dup: true };
    }
    const c = plan.cfg.config;
    this.cfgs.set(key, c);
    const childName = shownName(child) || child.name;
    // P510: 보고 합치기. 같은 브랜치의 붙잡힌 병합은 이 새 일로 갈음한다(한 고리에 열린 것 하나: 다시 맡긴 일의 done이 왔다)
    const rv = plan.review || null; const review = rv && !rv.skip ? rv : null;
    const fx = unit.origin === 'merge_fix' && unit.meta && unit.meta.mergeFix ? unit.meta.mergeFix : null;
    const firstUnit = fx ? st.getUnit(fx.first) || unit : unit;
    const brief = firstUnit.meta && firstUnit.meta.brief && firstUnit.meta.brief.files && firstUnit.meta.brief.files.length ? firstUnit.meta.brief : null;
    const lane = review ? this.laneOfUnit(firstUnit.id) : null;
    const meta = { key, ws: plan.ws, root: slash(plan.root), target: plan.target, child: childName, childId: child.sessionId, childKind: child.kind || 'claude', parentId: unit.from,
      worktree: slash(plan.probe.root), branch: plan.probe.branch, tip: plan.probe.tip, dirty: plan.probe.dirty, ahead: plan.probe.ahead, holder: plan.holder ? slash(plan.holder) : null, ...(plan.canon ? { canon: plan.canon } : {}), // k8
      where: c.where, push: c.push, guide: c.guide, mergerWorktree: mergerWorktreeOf(plan.root, plan.target), ...(plan.remote ? { remote: plan.remote } : {}), /* P450 */ ...(unit.meta && unit.meta.human ? { human: true } : {}), // P321: 사람이 맡긴 병합
      ...(review ? { review: { round: review.round, rounds: review.rounds, first: review.first, prev: review.prev || null, base: review.base || null, lane, verdict: null } } : {}), ...(rv && rv.skip ? { reviewSkip: rv.skip } : {}) };
    const { review: _r, reviewSkip: _s, ...shown } = meta;
    const lang = this.mergerLang(key); // P421: merger 세션 언어(지금 merger가 없으면 새로 띄울 판 언어)
    const problems = plan.cfg.problems && plan.cfg.problems.length && plan.root ? readMergeConfig(plan.root, { lang }).problems : plan.cfg.problems;
    const spec = mergeJobText({ ...shown, lang, parent: this.nameOf(unit.from), configSource: plan.cfg.source, problems, doneText: text, ...(brief ? { brief } : {}), ...(rv && rv.skip ? { skip: rv.skip } : {}), ...(review ? { review: this.reviewText(review, lane, firstUnit, brief, lang) } : {}) });
    const mu = { id: newId('u'), from: unit.from, to: '', origin: 'merge', spec, status: 'open', createdAt: Date.now(), source: unit.id, meta };
    st.insertUnit(mu);
    for (const hu of mine.filter((u) => reviewHeld(u) && u.meta.branch === meta.branch)) {
      st.updateUnit(hu.id, { meta: { ...hu.meta, review: { ...hu.meta.review, superseded: { by: mu.id, at: Date.now() } } } });
      st.addEvent(child.sessionId, 'merge_superseded', { unitId: hu.id, by: mu.id });
      if (hu.source && this.units.laneTouch) this.units.laneTouch(hu.source);
    }
    st.addEvent(child.sessionId, 'merge_open', { unitId: mu.id, source: unit.id, key, branch: meta.branch, tip: meta.tip, target: meta.target, ...(review ? { round: review.round } : {}), ...(rv && rv.skip ? { skip: true } : {}) });
    this.log('merge ' + mu.id + ' @' + childName + ' ' + meta.branch + ' -> ' + meta.target + ' (' + plan.ws + ')');
    this.pendingSleep.set(child.sessionId, 0);
    this.sleepSoon(child);
    const s = this.sessionOfKey(key);
    if (s && !this.retiring.has(s.sessionId)) this.assign(st.getUnit(mu.id), s);
    else this.ensure(key).catch(() => {});
    this.changed(plan.ws);
    const r = this.rec(key);
    return { unit: mu.id, merger: s ? shownName(s) || s.name : r ? r.name : null };
  }
  // P369: 그 하위의 같은 브랜치·같은 끝 커밋 합치기 일(열림 또는 합침). 실패·취소한 일은 보지 않는다(다시 done하면 새로 맡긴다)
  dupOf(child, probe, mine = null) {
    if (!child || !probe || !probe.tip) return null;
    const st = this.store();
    const list = mine || (st.mergeUnitsOfChild ? st.mergeUnitsOfChild(child.sessionId) : []);
    return list.find((u) => u.meta && !u.meta.discard && u.meta.tip === probe.tip && u.meta.branch === probe.branch && (u.status === 'open' || u.status === 'done')) || null;
  }
  // P325: 사람이 판에서 누른 치우기(worktree-session.mjs discard)를 merger 일로. 세션은 이미 닫혔다. from = 그 세션(닫힘: 알림은 판이 사람에게)
  takeDiscard(job) {
    const st = this.store();
    const key = mergeKey(job.workspace, job.target);
    const meta = { key, discard: true, ws: job.workspace, root: slash(job.root), target: job.target, child: job.name, childId: job.sessionId, childKind: job.kind || 'claude', worktree: slash(job.path), branch: job.branch, tip: job.tip, ahead: job.ahead, dirty: job.dirty, keepBranch: !!job.keepBranch, force: !!job.force, mergerWorktree: mergerWorktreeOf(job.root, job.target) };
    const mu = { id: newId('u'), from: job.sessionId, to: '', origin: 'merge', spec: discardJobText({ ...meta, lang: this.mergerLang(key) }), status: 'open', createdAt: Date.now(), source: null, meta }; // P421: merger 언어
    st.insertUnit(mu);
    st.addEvent(job.sessionId, 'discard_open', { unitId: mu.id, key, branch: meta.branch, worktree: meta.worktree, keepBranch: meta.keepBranch, force: meta.force });
    this.log('discard ' + mu.id + ' @' + job.name + ' ' + meta.worktree + ' (' + job.workspace + ')');
    const s = this.sessionOfKey(key);
    if (s && !this.retiring.has(s.sessionId)) this.assign(st.getUnit(mu.id), s);
    else this.ensure(key).catch(() => {});
    this.changed(job.workspace);
    const r = this.rec(key);
    return { unit: mu.id, merger: s ? shownName(s) || s.name : r ? r.name : null };
  }
  // P325: 치우기 일을 판이 확인한다(워크트리 목록에 그 자리가 없고, 브랜치를 지우라 했으면 브랜치도 없나) → { gone, branchGone, contains }
  async verifyDiscard(m) {
    const root = m.root || this.wsRoot(m.ws);
    if (!root) return { gone: null, branchGone: null, contains: null };
    const list = await worktreeList(root).catch(() => null);
    const gone = list ? !list.some((w) => same(w.path, m.worktree)) : null;
    const branchGone = m.branch ? !(await revOf(root, 'refs/heads/' + m.branch).catch(() => 'x')) : true;
    const contains = gone == null ? null : gone && (m.keepBranch || branchGone);
    return { gone, branchGone, contains };
  }
  // 합치기 일을 그 merger에게 넣는다(앞 일이 열려 있으면 판이 붙잡아 둔다)
  assign(mu, s) {
    const st = this.store();
    st.updateUnit(mu.id, { to: s.sessionId });
    const hold = !!st.openTryOf(s.sessionId) || st.queuedUnitsOf(s.sessionId).some((u) => u.id !== mu.id) || this.retiring.has(s.sessionId);
    st.addEvent(s.sessionId, 'unit_open', { unitId: mu.id, from: this.nameOf(mu.from), origin: 'merge', held: hold, chars: mu.spec.length });
    if (hold) { this.units.queued.add(s.sessionId); return null; }
    return this.units.dispatch(st.getUnit(mu.id));
  }
  // 그 키의 merger를 찾거나 띄우고, 맡은 merger가 없는 합치기 일을 넣는다(키마다 하나씩 차례로)
  ensure(key) {
    if (this.spawning.has(key)) return this.spawning.get(key);
    const job = this._ensure(key).finally(() => this.spawning.delete(key));
    this.spawning.set(key, job);
    return job;
  }
  async _ensure(key) {
    const st = this.store();
    const waiting = () => st.unassignedMergeUnits().filter((u) => u.meta && u.meta.key === key);
    if (!waiting().length) return null;
    let s = this.sessionOfKey(key);
    try {
      if (!s || this.retiring.has(s.sessionId)) s = await this.spawnFor(key, waiting()[0]);
    } catch (e) {
      // P285: 터미널 서버에 연결되지 않았다(판이 막 떴다 등): 부모에게 넘기지 않고 기다린다. 연결되면(recover) 다시 띄운다.
      //   연결돼 있는데 띄우기가 terminal_down이면 지금처럼 부모에게 넘긴다
      if (e.code === 'terminal_down' && this.b.adapter && this.b.adapter.connected === false) {
        this.termWaiting.add(key);
        this.log('merger spawn waits for the terminal server ' + key + ': ' + (e.message || e.code));
        try { st.addEvent(null, 'merger_wait_terminal', { key, units: waiting().map((u) => u.id) }); } catch {}
        return null;
      }
      this.log('merger spawn failed ' + key + ': ' + (e.code || e.message));
      for (const u of waiting()) this.fallback(u, e.code === 'no_kind' ? e.message : e.code || e.message || 'spawn failed');
      return null;
    }
    this.termWaiting.delete(key);
    for (const u of waiting()) this.assign(u, s);
    this.changed(key.split('|')[0]);
    return s;
  }
  // merger 띄우기(설정의 종류·모델·노력. 판에 그 종류가 없으면 부모의 종류·런처·모델). 승인 방식은 설정 mergerPermission, 빈 값이면 그 일을 맡긴 부모의 것(P287)
  async spawnFor(key, mu) {
    const b = this.b; const m = mu.meta || {};
    const ws = m.ws; const target = m.target;
    const root = this.wsRoot(ws) || m.root;
    // P510: 저장소의 merge.json model·effort가 있으면 그 키의 merger는 그 값(없으면 판 설정). review를 켰으면 MERGER_REVIEW_JOBS건마다 새로
    const mc = this.cfgs.get(key) || (root ? readMergeConfig(root, { lang: this.boardLang() }).config : null); // 판이 다시 떠 판정 없이 띄우면 그때 읽는다
    const over = mc && (mc.model || mc.effort) ? { ...(mc.model ? { mergerModel: mc.model } : {}), ...(mc.effort ? { mergerEffort: mc.effort } : {}) } : null;
    const set = over ? { ...this.settings(), ...over } : this.settings();
    const parent = b.sessions.get(mu.from) || null;
    // P285: 판이 막 떠 터미널 서버에 아직 닿지 않았으면 잠깐 기다린다(못 닿으면 terminal_down: _ensure가 일을 붙잡아 둔다)
    const lang = this.boardLang(); // P421: 까닭은 사람(창)과 부모 알림에 보인다
    if (!(await this.waitTerminal())) throw apiError('terminal_down', t(lang, 'terminal_down', { s: Math.round(this.termWaitMs / 1000) }));
    const kr = await readKinds(b.adapter, { timeoutMs: this.kindsWaitMs, lang });
    if (!kr.read) this.log('merger kinds unread (' + kr.why + '), trying setting kind');
    // P275: 설치된 하네스 가운데서 고른다(설정 종류가 설치돼 있지 않으면 Claude Code → Codex). 둘 다 없으면 띄우지 않는다(부모에게 그대로, 사람에게 까닭)
    const pick = pickMergerSpawn({ kinds: kr.kinds, set, read: kr.read });
    if (!pick) {
      const why = noKindWhy({ set, kinds: kr.kinds, lang });
      this.log('merger no_kind ' + key + ': read ' + (kindsLine(kr.kinds, lang) || '-'));
      throw apiError('no_kind', why);
    }
    const p = { kind: pick.kind, ...(pick.model ? { model: pick.model } : {}), ...(pick.effort ? { effort: pick.effort } : {}) };
    if (pick.picked === 'installed') this.log('merger kind ' + pick.wanted + ' not installed, using ' + pick.kind + ' (read ' + kindsLine(kr.kinds, lang) + ')');
    const taken = new Set([...b.sessions.values()].filter((x) => !x.closedAt).flatMap((x) => [x.name, shownName(x)].filter(Boolean)));
    const old = this.rec(key);
    const name = mergerNameOf({ wsName: this.wsName(ws) || path.basename(root || ''), target, taken });
    try { if (root && excludeFileOf(root)) ensureAtriumDir(root); } catch (e) { this.log('merger atrium dir ' + e.message); }
    // P287: 승인 방식은 설정 mergerPermission(빈 값이면 맡긴 부모의 것). 그 종류가 받지 않는 값이면 부모 따름과 판 로그 한 줄
    const perm = mergerPermissionOf({ kind: p.kind, set, parentMode: parent && parent.permissionMode });
    if (perm.dropped) this.log('merger permission ' + perm.dropped + ' not for kind ' + p.kind + ', using parent (' + (perm.mode || '-') + ')');
    const res = await b.spawn({ name, cwd: root, ...p, ...(perm.mode ? { permissionMode: perm.mode } : {}) });
    const s = b.sessions.get(res.sessionId);
    if (!s) throw apiError('spawn_failed', t(lang, 'spawn_failed'));
    s.mergerKey = key;
    const rec = { key, ws, target, root: slash(root), sessionId: s.sessionId, name: s.name, jobs: 0, gen: ((old && old.gen) || 0) + 1, spawnedAt: Date.now(), guided: false, kind: p.kind, model: p.model || null, ...(mc && mc.review ? { review: true } : {}) };
    this.saveRec(key, rec);
    try { if (this.store().getMeta(META_PROBLEM)) this.store().setMeta(META_PROBLEM, null); } catch {}
    try { this.store().addEvent(s.sessionId, 'merger_spawn', { key, gen: rec.gen, kind: p.kind, permissionMode: perm.mode, permissionFrom: perm.from, permissionDropped: perm.dropped, model: p.model || null, effort: p.effort || null, picked: pick.picked, wanted: pick.wanted, kindsRead: kr.read, kindsWhy: kr.why, ...(over ? { override: MERGE_CONFIG } : {}), ...(mc && mc.review ? { review: true } : {}) }); } catch {}
    this.log('merger ' + key + ' spawned ' + s.name + ' gen ' + rec.gen);
    return s;
  }
  // P285: 터미널 서버 연결 기다리기 → 연결됐는가. connected를 모르는 어댑터(시험 등)는 연결된 것으로 본다
  waitTerminal(ms = this.termWaitMs) {
    const a = this.b.adapter;
    if (!a || a.connected !== false) return Promise.resolve(true);
    if (typeof a.once !== 'function') return Promise.resolve(false);
    this.log('merger waits for the terminal server (' + Math.round(ms / 1000) + 's)');
    return new Promise((res) => {
      let t = null;
      const on = () => { if (t) clearTimeout(t); res(true); };
      a.once('connected', on);
      t = setTimeout(() => { (a.off || a.removeListener).call(a, 'connected', on); res(a.connected !== false); }, ms);
    });
  }
  // P285: 판이 다시 떴거나 터미널 서버에 다시 닿았다: 남은 합치기 일을 본다(세션 다시 붙이기가 끝나도록 조금 뒤에)
  recoverSoon(why) {
    if (this._recoverT) return;
    this._recoverT = setTimeout(() => { this._recoverT = null; this.recover(why).catch((e) => this.log('merger recover ' + e.message)); }, this.recoverDelayMs);
    if (this._recoverT.unref) this._recoverT.unref();
  }
  // 열린 합치기 일 가운데
  //   - 맡은 merger가 없는 일(to 빈칸: 터미널 서버를 기다렸거나, 판이 꺼진 사이 merger가 닫혀 떼어 둔 일) → 그 키의 merger에게(없으면 띄운다)
  //   - 맡은 merger 세션이 판에 없거나 닫힌 일 → 열린 시도를 closed로 닫고 다시 줄 세워 새 merger에게
  //   - 맡은 merger가 살아 있으면 그대로 둔다(다시 붙은 merger가 done 없이 쉬면 unit-stops가 부모에게 한 번 알린다. 에이전트가 끝나 셸만 남았으면
  //     work-units onExited가 일을 취소하고 부모에게 한 번 알린다)
  async recover(why = 'recover') {
    try { await this.retireChecker(); } catch (e) { this.log('checker retire ' + (e && e.stack)); } // P510: 걷은 검증 봇의 판 기록(한 번)
    const st = this.store(); const keys = new Set(); const now = Date.now();
    for (const u of st.openMergeUnits()) {
      const key = u.meta && u.meta.key;
      if (!key) continue;
      if (!u.to) { keys.add(key); continue; }
      const s = this.b.sessions.get(u.to);
      if (s && !s.closedAt) continue;
      const tr = st.lastTryOfUnit(u.id);
      if (tr && !tr.endedAt) st.updateTry(tr.id, { endedAt: now, stopReason: 'closed' });
      st.updateUnit(u.id, { to: '' });
      try { st.addEvent(null, 'merge_requeue', { unitId: u.id, key, lostMerger: u.to, why }); } catch {}
      this.log('merge ' + u.id + ' lost its merger, requeued (' + why + ')');
      keys.add(key);
    }
    // P290: 정리 없이 사라진 merger(판이 죽었다 등)의 남은 정리를 보낸다(그 키에 열린 merger가 없을 때)
    for (const k of new Set(st.pendingMergeSummaries().map((u) => u.meta.key))) if (!this.sessionOfKey(k)) this.summarize(k, null, 'recover');
    const out = [];
    for (const k of keys) { this.termWaiting.delete(k); out.push(await this.ensure(k).catch((e) => { this.log('merger recover ' + k + ' ' + e.message); return null; })); }
    if (keys.size) this.log('merger recover (' + why + '): ' + [...keys].join(', '));
    return { keys: [...keys], spawned: out.filter(Boolean).length };
  }
  // P510: 걷은 검증 봇(dev.4)의 판 기록을 한 번 치운다(meta checkerRetired). 열린 확인 일(origin check)은 취소하고, 열렸거나 붙잡힌(넘기지 않은) 확인 일의
  //   원래 일은 원래 길로 보낸다(병합 판정을 다시 읽어 merger에게, 아니면 맡긴 세션에게 done 알림 + 한 줄). 닫힌 통과·고칠 것·넘김·확인 못 함 행은
  //   이미 원래 길로 갔으므로 그대로 둔다. 남은 봇 세션은 닫고 보관하고 봇 기록(meta checkers·checkerProblem)은 지운다. 옛 check_fix 일은 보통 일로 남는다
  async retireChecker() {
    const st = this.store(); const b = this.b;
    if ((this.meta('checkerRetired') || {}).at || this._retiringChecker) return null;
    this._retiringChecker = true;
    const out = { at: Date.now(), cancelled: 0, released: 0, bots: 0 };
    try {
      const rows = st.unitsOfOrigin ? st.unitsOfOrigin('check') : [];
      for (const cu of rows) {
        const m = (cu.meta && cu.meta.check) || {};
        const open = cu.status === 'open';
        if (open) {
          const tr = st.lastTryOfUnit(cu.id);
          if (tr && !tr.endedAt) st.updateTry(tr.id, { endedAt: Date.now(), stopReason: 'closed' });
          st.updateUnit(cu.id, { status: 'cancelled', closedAt: Date.now() }); out.cancelled++;
        }
        if (!open && !(m.held && !m.go)) continue;
        const src = cu.source ? st.getUnit(cu.source) : null; const tr = src ? st.lastTryOfUnit(src.id) : null;
        if (!src || !tr || tr.claimedBy !== 'checker') continue;
        const text = String(tr.doneText || '');
        // 확인을 맡길 때 기록한 병합 판정·브랜치·끝 커밋으로(잠든 워커를 다시 판정하지 않는다)
        const plan = m.merge ? this.recordedPlan({ ...m, childId: m.childId || src.to }) : null;
        let path = 'record';
        if (plan) { this.take(plan, this.childOf({ ...m, childId: m.childId || src.to }), src, text); st.updateTry(tr.id, { claimedBy: 'merger' }); path = 'merge'; }
        else {
          const parent = b.sessions.get(src.from);
          if (parent && !parent.closedAt && b.queue) {
            const d = b.queue.enqueue(parent.sessionId, this.units.noticeOf({ unit: src, result: tr.result || 'ok', text, extra: [t(this.langOf(parent), 'checker.release')] }));
            st.updateTry(tr.id, { claimedBy: 'queue', noticeDeliveryId: d.deliveryId }); path = 'parent';
          } else st.updateTry(tr.id, { claimedBy: 'record' });
        }
        st.updateUnit(cu.id, { meta: { ...cu.meta, check: { ...m, retired: { at: Date.now(), path } } } });
        if (this.units.laneTouch) this.units.laneTouch(src.id);
        out.released++;
      }
      const bots = st.getMeta('checkers') || {};
      for (const r of Object.values(bots)) {
        const s = r && r.sessionId ? b.sessions.get(r.sessionId) : null;
        if (!s || s.closedAt) continue;
        const br = this.units.branch; if (br && br.byParentKill) br.byParentKill.add(s.sessionId);
        try { await b.kill({ session: s.sessionId, confirm: true, after: 'archive' }); out.bots++; } catch (e) { this.log('checker retire close ' + s.name + ' ' + (e.code || e.message)); }
      }
      if (st.getMeta('checkers')) st.setMeta('checkers', null);
      if (st.getMeta('checkerProblem')) st.setMeta('checkerProblem', null);
      st.setMeta('checkerRetired', out);
      if (out.cancelled || out.released || out.bots) { try { st.addEvent(null, 'checker_retired', out); } catch {} this.log('checker retired: ' + JSON.stringify(out)); }
      return out;
    } finally { this._retiringChecker = false; }
  }
  // P275: 사람이 볼 까닭(merger를 띄우지 못함). 설정 › 합치기 탭(merger.status problem)과 창 알림(merger.problem)
  problem(ws, why) {
    const p = { at: Date.now(), workspace: ws || null, workspaceName: ws ? this.wsName(ws) : null, why: String(why || '') };
    try { this.store().setMeta(META_PROBLEM, p); } catch {}
    this.emit('merger.problem', p);
    this.changed(ws);
  }
  // merger를 띄우지 못했다: 합치기 일을 취소하고 원래 done 값을 부모에게 그대로 보낸다
  fallback(mu, why) {
    const st = this.store(); const b = this.b;
    st.updateUnit(mu.id, { status: 'cancelled', closedAt: Date.now() });
    const m = mu.meta || {};
    this.problem(m.ws, why);
    if (m.discard) { // P325: 치우기 일은 판이 직접 한다
      const job = { name: m.child || '?', sessionId: m.childId, workspace: m.ws, root: m.root, path: m.worktree, branch: m.branch, keepBranch: m.keepBranch, force: m.force };
      if (b.wtSessions) b.wtSessions.removeDirect(job).then((r) => b.wtSessions.discarded(job, { via: 'board', ...r })).catch((e) => this.log('discard fallback ' + e.message));
      try { st.addEvent(m.childId || null, 'discard_fallback', { unitId: mu.id, why }); } catch {}
      return;
    }
    this.pendingSleep.delete(m.childId);
    const src = mu.source ? st.getUnit(mu.source) : null;
    if (src && this.units.laneTouch) this.units.laneTouch(src.id); // P500: 병합 중 → 보고됨(부모에게 그대로 보냄)
    const tr = src ? st.lastTryOfUnit(src.id) : null;
    const parent = b.sessions.get(mu.from);
    if (!src || !tr || !parent) return;
    const lang = this.langOf(parent);
    const canon = tr.result === 'ok' ? canonDoneLines(m.canon, lang) : []; // k17(M3b): take가 실어 둔 관할 정본(git을 다시 읽지 않는다)
    const d = b.queue.enqueue(parent.sessionId, this.units.noticeOf({ unit: src, result: tr.result, text: tr.doneText, extra: [mergeFallbackLine(why, lang), ...canon] }));
    st.updateTry(tr.id, { claimedBy: 'queue', noticeDeliveryId: d.deliveryId });
    st.addEvent(parent.sessionId, 'merge_fallback', { unitId: mu.id, source: src.id, why });
  }

  // ---------- merger가 합치기 일을 닫았다(work-units done) ----------
  // P275: merger의 ok를 믿기 전에 판이 git으로 본다: 합칠 브랜치(본 체크아웃 저장소의 로컬 브랜치 refs/heads/<target>)가 하위의 끝 커밋을 품는가.
  //   워크트리들은 브랜치 ref를 함께 쓰므로 where가 worktree든 main이든 같은 곳이다. push가 켜져도 원격은 보지 않는다(merger는 로컬에서 합친 뒤 올린다. 로컬에 없으면 원격에도 합쳐진 것이 아니다)
  //   → { hash, contains }(contains: true | false | null(읽지 못함))
  async verifyMerge(unit) {
    const m = (unit && unit.meta) || {};
    if (m.discard) return this.verifyDiscard(m); // P325
    const root = m.root || this.wsRoot(m.ws);
    if (!root || !m.target) return { hash: null, contains: null };
    const ref = 'refs/heads/' + m.target;
    const hash = await revOf(root, ref).catch(() => null);
    const contains = hash && m.tip ? await isAncestor(root, m.tip, hash).catch(() => null) : null;
    return { hash, contains };
  }
  // → { retire, extra, result }(extra: failed면 부모가 받는 글 끝 줄. result: 판이 본 결과. ok인데 확인되지 않으면 failed)
  // check: verifyMerge의 값(doneVerb가 ok일 때 먼저 읽는다). 없으면 확인하지 못한 것으로 본다
  // P510: opts.to = 'worker'(보고 합치기의 고칠 것, work-units doneCheck가 먼저 검사했다), opts.records = --record
  onMergeDone(caller, unit, result, text, check = null, opts = null) {
    const st = this.store();
    const m = unit.meta || {};
    if (opts && opts.to === 'worker' && m.review) return this.onReviewFix(caller, unit, text, opts.records || null);
    const [key, rec] = this.recOfSession(caller.sessionId);
    let retire = false;
    if (key) { const jobs = (rec.jobs || 0) + 1; this.saveRec(key, { ...rec, jobs }); retire = jobs >= this.jobsOf(rec); }
    if (retire) this.retiring.add(caller.sessionId);
    this.pendingCheck.add(caller.sessionId);
    const firstLine = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
    const mergerName = shownName(caller) || caller.name;
    if (m.discard) return this.onDiscardDone(caller, unit, result, text, check, retire); // P325
    const plang = this.langOf(unit.from); // P421: 받는 부모의 언어
    const failLines = mergeFailLines({ child: m.child || '?', worktree: m.worktree, branch: m.branch, merger: mergerName, lang: plang });
    if (result === 'ok' && check && check.contains === true) {
      st.updateUnit(unit.id, { meta: { ...m, summary: 'pending', merger: mergerName, merged: { at: Date.now(), line: clip(firstLine, 200), text: clip(String(text || ''), 600), hash: check.hash, contains: true } } }); // P290: 정리 알림에 넣을 일
      this.finishOk(caller, unit, check).catch((e) => this.log('merge finish ' + unit.id + ' ' + e.message));
      this.changed(m.ws);
      return { retire, extra: [], result: 'ok' };
    }
    if (result === 'ok') {
      // P275: ok라 했지만 합칠 브랜치에 커밋이 없다(또는 확인하지 못했다): failed와 같이. 하위는 재운 채 두고 부모에게 알린다
      const c = check || { hash: null, contains: null };
      const line = mergeUnverifiedLine({ merger: mergerName, child: m.child || '?', tip: m.tip, target: m.target, hash: c.hash, contains: c.contains, lang: plang });
      st.updateUnit(unit.id, { meta: { ...m, summary: 'pending', merger: mergerName, failed: { at: Date.now(), line: clip(dropBoardHead(line), 200), unverified: true, said: clip(firstLine, 200), hash: c.hash, contains: c.contains } } });
      try { st.addEvent(caller.sessionId, 'merge_unverified', { unitId: unit.id, target: m.target, tip: m.tip, hash: c.hash, contains: c.contains }); } catch {}
      try { st.addNews({ sessionId: caller.sessionId, name: mergerName, at: Date.now(), kind: 'merge', task: t(plang, 'news.task', { child: m.child || '?' }), text: t(plang, 'news.unverified', { child: m.child || '?', tip: short(m.tip), target: c.contains === false ? m.target : m.target || '?', hash: short(c.hash), missing: c.contains === false }), result: 'failed' }); } catch (e) { this.log('merge news ' + e.message); }
      this.log('merge ' + unit.id + ' ok by ' + mergerName + ' but not on ' + m.target + ' (contains ' + c.contains + ')');
      this.keepAsleep(m.childId);
      this.changed(m.ws);
      return { retire, extra: [line, ...failLines], result: 'failed', unverified: true };
    }
    st.updateUnit(unit.id, { meta: { ...m, summary: 'pending', merger: mergerName, failed: { at: Date.now(), line: clip(firstLine, 200) } } });
    this.changed(m.ws);
    return { retire, extra: failLines, result: 'failed' };
  }
  // P510: merger가 보고 합치기 일을 고칠 것으로 닫았다(atrium done failed --to worker). 병합 일 수는 세지 않는다(같은 merger가 다시 본다).
  //   상한 전이면 고칠 것 일(merge_fix)을 워커에게(같은 레인 항목, 잠들었으면 대기열이 깨운다). 맡긴 세션은 깨우지 않는다(레인 바뀜 기록만).
  //   상한이거나 워커가 판에 없으면 붙잡고(held) 맡긴 세션(→ 레인 관리자)에게 글. 받을 세션이 없으면 관리자 없음 카드가 센다
  onReviewFix(caller, unit, text, records) {
    const st = this.store(); const b = this.b; const now = Date.now();
    const m = unit.meta || {}; const r = { ...m.review };
    const mergerName = shownName(caller) || caller.name;
    const report = reportOf(records, this.langOf(m.childId)); // P421: 고칠 것 일(워커)과 붙잡힘 글에 싣는다
    this.pendingCheck.add(caller.sessionId);
    Object.assign(r, { by: mergerName, said: clip(String(text || ''), 4000), report, at: now });
    const worker = m.childId ? b.sessions.get(m.childId) : null;
    let held = null; let why = null;
    if (r.round >= r.rounds) held = 'cap';
    const to0 = held || !worker || worker.closedAt ? this.heldTo(unit) : null; const hlang = this.langOf(to0); // P421: 붙잡힘 글을 받는 세션의 언어
    if (!held && (!worker || worker.closedAt)) { held = 'invalid'; why = t(hlang, 'why.noWorker', { child: m.child || '?' }); }
    let claimedBy = 'record', noticeDeliveryId = null;
    if (!held) {
      const parent = b.sessions.get(unit.from) || null;
      const parentLike = parent || { sessionId: unit.from, name: this.nameOf(unit.from), workspaceKey: worker.workspaceKey };
      const lane = r.lane;
      const sel = lane ? { planId: lane.planId, no: lane.no, name: lane.name, items: lane.items, reopen: {} } : null;
      const spec = String(text || '').replace(/\s+$/, '') + (report ? '\n\n' + t(this.langOf(worker), 'record', { report }) : '');
      this.pendingSleep.delete(m.childId); // 고칠 것을 받은 워커를 재우지 않는다
      const made = this.units.create(parentLike, worker, spec, 'merge_fix', { lane: sel, meta: { mergeFix: { merge: unit.id, first: r.first, key: m.key, branch: m.branch, childId: m.childId, round: r.round, rounds: r.rounds, merger: mergerName, lang: this.langOf(worker) } }, quietDocs: !parent });
      Object.assign(r, { verdict: 'fix', fixUnit: made.unit.id });
    } else {
      Object.assign(r, { verdict: 'held', held, ...(why ? { why } : {}) });
      const to = to0;
      if (to && b.queue) {
        const d = b.queue.enqueue(to.sessionId, heldText({ held, merger: mergerName, child: m.child || '?', src: unit.source, unitId: unit.id, round: r.round, rounds: r.rounds, lane: r.lane, text, report: reportOf(records, hlang), why, lang: hlang }));
        claimedBy = 'merger'; noticeDeliveryId = d.deliveryId; r.heldTo = to.sessionId;
      }
      this.keepAsleep(m.childId);
    }
    st.updateUnit(unit.id, { meta: { ...m, merger: mergerName, review: r } });
    try { st.addEvent(caller.sessionId, 'merge_review', { unitId: unit.id, source: unit.source, round: r.round, verdict: r.verdict, held, fixUnit: r.fixUnit || null }); } catch {}
    this.log('merge ' + unit.id + ' review ' + r.verdict + (held ? ' (' + held + ')' : '') + ' by ' + mergerName + ' round ' + r.round + '/' + r.rounds);
    this.changed(m.ws);
    return { retire: false, extra: [], result: 'failed', review: r.verdict, held, round: r.round, rounds: r.rounds, fixUnit: r.fixUnit || null, claimedBy, noticeDeliveryId };
  }
  // P510: 이 병합 일의 레인 관리자(지금 레인 주인) 세션 ID | null
  laneOwnerOf(mu) { const l = mu && mu.meta && mu.meta.review && mu.meta.review.lane; const r = l && this.store().getPlan ? this.store().getPlan(l.planId) : null; return r && !r.deletedAt ? r.owner || null : null; }
  // P510: 붙잡힘 글을 받을 세션: 맡긴 세션이 열려 있고 레인 주인이거나 주인이 없으면 맡긴 세션, 아니면 지금 레인 관리자, 그도 없으면 맡긴 세션(열려 있으면)
  heldTo(mu) {
    const b = this.b; const open = (id) => { const s = id ? b.sessions.get(id) : null; return s && !s.closedAt ? s : null; };
    const parent = open(mu.from); const ownerId = this.laneOwnerOf(mu); const owner = open(ownerId);
    if (parent && (!ownerId || ownerId === mu.from)) return parent;
    return owner || parent || null;
  }
  // P510: 레인의 붙잡힌 병합 수(관리자 없음 카드)
  heldOfLane(planId) { const st = this.store(); return st.planLaneMergeUnits ? st.planLaneMergeUnits(planId).filter((u) => u.status === 'failed' && reviewHeld(u)).length : 0; }
  // P510: atrium merge go <일 ID> --why "<까닭>". <일 ID>는 병합 일·그 원래 일·처음 일 가운데 하나(그 고리의 마지막 병합 일을 찾는다)
  findHeld(id) {
    const st = this.store();
    const u = st.getUnit(id);
    if (!u) return null;
    if (u.origin === 'merge') return u;
    const own = st.mergeUnitOf(u.id);
    if (own && reviewHeld(own)) return own;
    const chain = st.mergeUnitsOfChild && u.to ? st.mergeUnitsOfChild(u.to).filter((x) => x.meta && x.meta.review && x.meta.review.first === u.id) : [];
    return chain[0] || own || null;
  }
  async verb(caller, o = {}) {
    const lang = this.langOf(caller); // P421: atrium merge go를 친 세션의 언어
    if (String(o.action || '') !== 'go') throw apiError('bad_request', t(lang, 'go.usage'));
    const id = String(o.id || '').trim();
    if (!id) throw apiError('bad_request', t(lang, 'go.noId'));
    const why = String(o.why || '').trim();
    if (!why) throw apiError('bad_request', t(lang, 'go.noWhy'));
    const mu = this.findHeld(id);
    if (!mu) throw apiError('not_found', t(lang, 'go.notFound', { id }));
    const ownerId = this.laneOwnerOf(mu);
    if (mu.from !== caller.sessionId && ownerId !== caller.sessionId) throw apiError('not_yours', t(lang, 'go.notYours', { owner: this.nameOf(mu.from), lane: ownerId ? this.nameOf(ownerId) : null }));
    if (!reviewHeld(mu)) { const r = (mu.meta && mu.meta.review) || {}; throw apiError('not_held', t(lang, 'go.notHeld', { state: r.go ? t(lang, 'go.state.go') : r.superseded ? t(lang, 'go.state.superseded') : mu.status === 'open' ? t(lang, 'go.state.open') : t(lang, 'go.state.other', { state: mergeState(mu, null) || mu.status }) })); }
    const st = this.store(); const m = mu.meta;
    const go = { at: Date.now(), by: shownName(caller) || caller.name, why: clip(why, 300) };
    st.updateUnit(mu.id, { meta: { ...m, review: { ...m.review, go } } });
    st.addEvent(caller.sessionId, 'merge_go', { unitId: mu.id, source: mu.source });
    const src = mu.source ? st.getUnit(mu.source) : null; const tr = src ? st.lastTryOfUnit(src.id) : null;
    const child = m.childId ? this.b.sessions.get(m.childId) : null;
    const text = String((tr && tr.doneText) || '');
    const rl = src ? recordLines(src.records, this.mergerLang(m.key)) : []; // P423: merger가 받는 글이라 merger 언어
    const plan = src ? this.recordedPlan(m) : null; // 잠든 워커를 다시 판정하지 않는다: 붙잡힌 병합 일에 적힌 브랜치·끝 커밋·워크트리로
    if (src) this.units.laneTouch(src.id);
    if (plan) {
      const taken = this.take({ ...plan, review: { skip: goSkip(go.why, this.mergerLang(m.key)) } }, this.childOf(m), src, rl.length ? text + '\n\n' + rl.join('\n') : text);
      return { unit: mu.id, src: src.id, path: 'merge', merge: taken };
    }
    // 합칠 것이 없다(워커가 닫혔거나 판정이 바뀜): 맡긴 세션에게 원래 done 글과 넘김 한 줄
    const parent = this.b.sessions.get(mu.from);
    if (!src || !tr || !parent || !this.b.queue) return { unit: mu.id, src: src ? src.id : null, path: 'record' };
    const d = this.b.queue.enqueue(parent.sessionId, this.units.noticeOf({ unit: src, result: tr.result || 'ok', text, extra: [t(this.langOf(parent), 'go.nothing')] }));
    return { unit: mu.id, src: src.id, path: 'parent', deliveryId: d.deliveryId };
  }
  // P510: 워커가 닫을 때 판이 기록한 브랜치·끝 커밋·워크트리로 만든 병합 계획(잠든 워커를 다시 판정하지 않는다: 잠든 하위의 지금 폴더는 띄운 폴더라
  //   판정이 흔들린다). m = 병합 일 meta 또는 옛 확인 일 meta.check(ws·target·worktree·branch·tip) → plan | null
  recordedPlan(m) {
    if (!m || !m.ws || !m.target || !m.worktree || !m.branch || !m.tip) return null;
    const root = this.wsRoot(m.ws) || m.root || null;
    if (!root) return null;
    return { route: true, why: 'ok', ask: false, ws: m.ws, root, target: m.target, cfg: readMergeConfig(root), holder: m.holder || null,
      probe: { repo: true, isWorktree: true, root: m.worktree, branch: m.branch, tip: m.tip, dirty: m.dirty ?? 0, ahead: m.ahead ?? null } };
  }
  // 기록의 하위 세션(판에 없으면 기록의 이름·종류로)
  childOf(m) { const s = m.childId ? this.b.sessions.get(m.childId) : null; return s || { sessionId: m.childId, name: m.child || '?', kind: m.childKind || 'claude', rt: {} }; }
  // P510: 고칠 것 일이 다시 병합 없이 끝났다(실패로 닫음, 워커가 닫힘·끝남): 그 키의 merger 수명을 다시 본다
  onFixEnd(fu) {
    const k = fu && fu.meta && fu.meta.mergeFix && fu.meta.mergeFix.key;
    const s = k ? this.sessionOfKey(k) : null;
    if (!s || this.store().openTryOf(s.sessionId) || this.retiring.has(s.sessionId)) return;
    const state = this.b.summary ? this.b.summary(s).state : null;
    if (state === 'ready' || state === 'error') this.lifecycle(s).catch((e) => this.log('merger lifecycle ' + e.message)); else this.pendingCheck.add(s.sessionId);
  }
  // P510: 그 키로 돌아올 고칠 것(열린 merge_fix 일)
  waitingFix(key) { const st = this.store(); return !!st.openMergeFixUnits && st.openMergeFixUnits().some((u) => u.meta && u.meta.mergeFix && u.meta.mergeFix.key === key); }
  // P510: 레인 바뀜 기록 줄 꼬리(상태 글 대신) | null
  laneNote(u, state, to) {
    if (!u) return null;
    const lang = this.boardLang(); // P421: 레인 바뀜 기록(사람·레인 관리자가 본다)은 판 언어
    if (state === 'fixing' && u.origin === 'merge_fix') { const f = (u.meta && u.meta.mergeFix) || {}; return t(lang, 'lane.fixing', { to, round: f.round, rounds: f.rounds }); }
    if (state === 'held') { const mu = this.store().mergeUnitOf(u.id); const r = mu && mu.meta && mu.meta.review; return t(lang, 'lane.held', { to, what: heldShort(r && r.held, lang) }); }
    return null;
  }
  // P510: 레인 보기 줄의 check 칸 { round, rounds } | null
  //   병합 일이 있으면 그 일의 차례(두 번째로 본다 = 2/2), 고치는 중이면 돌려보낸 차례(고칠 것 1/2)
  laneCheck(u, mu) {
    const r = mu && mu.meta && mu.meta.review;
    if (r) return { round: r.round, rounds: r.rounds };
    if (u && u.origin === 'merge_fix' && u.meta && u.meta.mergeFix) return { round: u.meta.mergeFix.round, rounds: u.meta.mergeFix.rounds };
    return null;
  }

  // P325: merger가 치우기 일을 닫았다. ok는 판이 git으로 확인한 때만 ok. 결과는 사람에게(소식·창 알림, worktree-session.mjs discarded). 세션은 이미 닫혔다
  onDiscardDone(caller, unit, result, text, check, retire) {
    const st = this.store(); const m = unit.meta || {};
    const mergerName = shownName(caller) || caller.name;
    const firstLine = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
    const c = check || { gone: null, branchGone: null, contains: null };
    const ok = result === 'ok' && c.contains === true;
    const lang = this.boardLang(); // P421: 치우기 결과는 사람(창·소식)에게
    const error = ok ? null : result === 'ok' ? (c.gone === false ? t(lang, 'dc.err.left') : c.gone == null ? t(lang, 'dc.err.unknown') : t(lang, 'dc.err.branch', { branch: m.branch })) : clip(firstLine, 200) || t(lang, 'dc.err.failed');
    const r = { via: 'merger', removed: c.gone === true, branchDeleted: !m.keepBranch && c.branchGone === true, error };
    st.updateUnit(unit.id, { meta: { ...m, merger: mergerName, discarded: { at: Date.now(), ok, line: clip(firstLine, 200), gone: c.gone, branchGone: c.branchGone } } });
    if (!ok) try { st.addEvent(caller.sessionId, 'discard_unverified', { unitId: unit.id, said: result, gone: c.gone, branchGone: c.branchGone }); } catch {}
    const job = { name: m.child || '?', sessionId: m.childId, workspace: m.ws, branch: m.branch, path: m.worktree, keepBranch: m.keepBranch };
    if (this.b.wtSessions) this.b.wtSessions.discarded(job, r);
    this.changed(m.ws);
    return { retire, extra: [], result: ok ? 'ok' : 'failed', ...(result === 'ok' && !ok ? { unverified: true } : {}) };
  }
  // P275: 하위가 아직 깨어 있으면(재우기가 거절됐거나 끝났으면) 다시 재운다
  keepAsleep(sid) {
    const s = sid ? this.b.sessions.get(sid) : null;
    if (!s || (s.rt && s.rt.sleep) || this.sleeping.has(sid)) return;
    if (!this.pendingSleep.has(sid)) this.pendingSleep.set(sid, 0);
    this.sleepSoon(s);
  }
  // 합침(판이 확인함): 소식 한 줄, 하위를 닫고 보관한다
  async finishOk(caller, unit, check) {
    const st = this.store(); const m = unit.meta || {};
    const hash = check ? check.hash : null;
    const lang = this.langOf(unit.from); // P421: 소식은 부모가 본다
    try { st.addNews({ sessionId: caller.sessionId, name: shownName(caller) || caller.name, at: Date.now(), kind: 'merge', task: t(lang, 'news.task', { child: m.child || '?' }), text: t(lang, 'news.merged', { child: m.child || '?', hash: short(hash), target: m.target || null }), result: 'ok' }); } catch (e) { this.log('merge news ' + e.message); }
    this.changed(m.ws);
    if (m.remote && this.b.remoteWt) await this.b.remoteWt.cleanup(m.remote).catch((e) => this.log('remote cleanup ' + e.message)); // P450: 합친 것을 확인한 뒤에만 원격 워크트리·브랜치·임시 ref를 지운다
    if (m.childId) await this.closeChild(m.childId);
  }
  async closeChild(sid) {
    const b = this.b; const br = this.units.branch;
    this.pendingSleep.delete(sid);
    if (b.sleeper && b.sleeper.going && b.sleeper.going.has(sid)) await b.sleeper.going.get(sid).catch(() => {});
    const s = b.sessions.get(sid);
    if (!s) return null;
    if (br && br.byParentKill) br.byParentKill.add(sid); // 부모에게 닫힘 알림을 보내지 않는다
    try {
      const r = await b.kill({ session: sid, confirm: true, after: 'archive' });
      this.store().addEvent(sid, 'merge_closed', { archived: !!(r && r.after && r.after.archived) });
      this.log('merge closed child ' + s.name);
      return r;
    } catch (e) { if (br && br.byParentKill) br.byParentKill.delete(sid); this.log('merge close child ' + s.name + ' failed: ' + (e.code || e.message)); return null; }
  }

  // ---------- 상태 변화(branch bus 'session') ----------
  onSession(s, sum) {
    const sid = s.sessionId; const rest = sum.state === 'ready' || sum.state === 'error';
    if (this.pendingSleep.has(sid) && rest) this.sleepSoon(s);
    if (sum.state === 'exited' && this.isMerger(s) && !this.retiring.has(sid)) { this.retire(s, 'exited').catch(() => {}); return; }
    if (this.pendingCheck.has(sid) && rest && !this.store().openTryOf(sid)) { this.pendingCheck.delete(sid); this.lifecycle(s).catch((e) => this.log('merger lifecycle ' + e.message)); }
  }
  // 하위 재우기(턴이 끝난 뒤. 거절되면 다음 턴 끝에 다시, SLEEP_TRIES번까지)
  sleepSoon(s) {
    const sid = s.sessionId;
    if (this.sleeping.has(sid) || !this.b.sleeper) return;
    const t = setTimeout(() => {
      const x = this.b.sessions.get(sid);
      if (!x || !this.pendingSleep.has(sid) || this.sleeping.has(sid)) return;
      const state = this.b.summary ? this.b.summary(x).state : null;
      if (state !== 'ready' && state !== 'error') return;
      if (x.rt && x.rt.sleep) { this.pendingSleep.delete(sid); return; }
      const n = this.pendingSleep.get(sid) || 0;
      if (n >= SLEEP_TRIES) { this.pendingSleep.delete(sid); return; }
      this.pendingSleep.set(sid, n + 1);
      this.sleeping.add(sid);
      Promise.resolve().then(() => this.b.sleeper.sleep(x, { by: 'merge', mode: 'hand', scope: 'session' }))
        .then(() => { this.pendingSleep.delete(sid); try { this.store().addEvent(sid, 'merge_sleep', { ok: true }); } catch {} })
        .catch((e) => { this.log('merge sleep ' + x.name + ' refused: ' + (e.code || e.message)); try { this.store().addEvent(sid, 'merge_sleep', { ok: false, error: e.code || e.message }); } catch {} })
        .finally(() => this.sleeping.delete(sid));
    }, this.sleepDelayMs);
    if (t.unref) t.unref();
  }
  // 그 워크스페이스에서 브랜치(워크트리)에서 일하는 중인 하위(열린 일이 있는 세션)
  openBranchWork(ws, except) {
    const root = this.wsRoot(ws);
    return [...this.b.sessions.values()].filter((x) => x.workspaceKey === ws && x !== except && !this.isMerger(x) && this.store().openTryOf(x.sessionId)
      && ((x.git && x.git.isWorktree) || (root && workCwd(x) && !same(workCwd(x), root)))).length;
  }
  // merger의 턴이 끝났고 열린 일이 없다: 다섯 번을 채웠거나 할 일이 없으면 닫고 보관한다
  async lifecycle(s) {
    const [key, rec] = this.recOfSession(s.sessionId);
    if (!key) return null;
    if (this.retiring.has(s.sessionId) || (rec.jobs || 0) >= this.jobsOf(rec)) return this.retire(s, 'jobs');
    if (this.store().queuedUnitsOf(s.sessionId).length) { this.units.pump(s.sessionId); return null; }
    if (this.openBranchWork(rec.ws, s) > 0) return null;
    if (this.waitingFix(key)) return null; // P510: 돌려보낸 고칠 것이 돌아오면 같은 merger가 다시 본다
    return this.retire(s, 'idle');
  }
  // merger를 닫고 보관한다. 줄 선 일은 떼어 두었다가 새 merger에게 넣는다
  async retire(s, why) {
    const b = this.b; const st = this.store(); const sid = s.sessionId; const br = this.units.branch;
    const [key, rec] = this.recOfSession(sid);
    this.retiring.add(sid);
    try {
      for (const u of st.queuedUnitsOf(sid)) if (u.origin === 'merge') st.updateUnit(u.id, { to: '' });
      this.units.queued.delete(sid);
      if (br && br.byParentKill) br.byParentKill.add(sid);
      if (b.sleeper && b.sleeper.going && b.sleeper.going.has(sid)) await b.sleeper.going.get(sid).catch(() => {});
      if (b.sessions.has(sid)) await b.kill({ session: sid, confirm: true, after: 'archive' }).catch((e) => this.log('merger close ' + s.name + ' failed: ' + (e.code || e.message)));
      if (key) this.saveRec(key, { ...rec, sessionId: null, jobs: 0, closedAt: Date.now(), closedWhy: why });
      try { st.addEvent(sid, 'merger_retire', { key, why, jobs: rec ? rec.jobs : null }); } catch {}
      this.log('merger ' + (key || '?') + ' retired ' + s.name + ' (' + why + ')');
      if (key) this.summarize(key, shownName(s) || s.name, why);
    } finally { this.retiring.delete(sid); this.pendingCheck.delete(sid); }
    if (key) { this.changed(rec.ws); if (st.unassignedMergeUnits().some((u) => u.meta && u.meta.key === key)) await this.ensure(key); }
    return { retired: s.name, why };
  }
  // P290: 그 키의 끝낸 합치기 일(정리 전)을 부모별로 묶어 알린다. merger: 머리에 쓸 이름(없으면 일에 적힌 이름)
  summarize(key, merger, why) {
    const st = this.store(); const b = this.b;
    let list;
    try { list = st.pendingMergeSummaries().filter((u) => u.meta.key === key); } catch (e) { this.log('merge summary ' + e.message); return []; }
    if (!list.length) return [];
    const groups = new Map();
    for (const u of list) { if (!groups.has(u.from)) groups.set(u.from, []); groups.get(u.from).push(u); }
    const out = [];
    for (const [from, units] of groups) {
      const parent = b.sessions.get(from) || null;
      const name = merger || units[units.length - 1].meta.merger || (this.rec(key) || {}).name || 'merger';
      let deliveryId = null;
      if (parent && !parent.closedAt && b.queue && !units.every((u) => u.meta && u.meta.human)) { // P321: 사람이 맡긴 병합은 정리 알림을 보내지 않는다(실패는 결정 카드, 합침은 소식)
        const extra = b.docs ? b.docs.doneLines(parent) : []; // P257 문서 규칙 꼬리(한 번)
        const withRec = units.map((u) => { let src = null; try { src = u.source ? st.getUnit(u.source) : null; } catch {} return src && src.records ? { ...u, records: src.records } : u; }); // P334
        const d = b.queue.enqueue(parent.sessionId, mergeSummaryText({ merger: name, units: withRec, extra, lang: this.langOf(parent) }));
        deliveryId = d ? d.deliveryId : null;
      }
      for (const u of units) st.updateUnit(u.id, { meta: { ...u.meta, summary: deliveryId ? 'sent' : 'dropped', summaryAt: Date.now(), ...(deliveryId ? { summaryDelivery: deliveryId } : {}) } });
      try { st.addEvent(parent ? parent.sessionId : null, 'merge_summary', { key, why, merger: name, units: units.map((u) => u.id), deliveryId }); } catch {}
      this.log('merge summary ' + key + ' → ' + (parent ? parent.name : '(closed parent)') + ': ' + units.length + ' (' + why + ')');
      out.push({ parent: from, units: units.length, deliveryId });
    }
    return out;
  }
  // 일 표가 merger의 닫힘을 볼 때(units.onClosed가 줄 선 일을 취소하기 전에): 줄 선 합치기 일을 떼어 두고 새 merger에게 넣는다
  onClosing(s) {
    if (!this.isMerger(s) || this.retiring.has(s.sessionId)) return;
    const st = this.store(); const [key, rec] = this.recOfSession(s.sessionId);
    const moved = st.queuedUnitsOf(s.sessionId).filter((u) => u.origin === 'merge');
    for (const u of moved) st.updateUnit(u.id, { to: '' });
    if (key) this.saveRec(key, { ...rec, sessionId: null, jobs: 0, closedAt: Date.now(), closedWhy: 'closed' });
    this.pendingCheck.delete(s.sessionId);
    if (key) this.summarize(key, shownName(s) || s.name, 'closed'); // P290
    if (key && moved.length) { const t = setTimeout(() => this.ensure(key).catch(() => {}), 0); if (t.unref) t.unref(); }
    if (key) this.changed(rec.ws);
  }

  // ---------- 사람에게 묻기(설정 ask, 워크스페이스마다 한 번) ----------
  ask(ws, info) {
    const asks = this.meta(META_ASKS);
    if (asks[ws]) return asks[ws];
    const card = { workspace: ws, workspaceName: this.wsName(ws), root: slash(info.root), at: Date.now(), child: info.child, branch: info.branch, target: info.target };
    this.store().setMeta(META_ASKS, { ...asks, [ws]: card });
    try { this.store().addEvent(null, 'merger_ask', card); } catch {}
    this.emit('merger.ask', card);
    this.log('merger ask ' + ws);
    return card;
  }
  asks() { return Object.values(this.meta(META_ASKS)); }
  // answer: on | off(기억) | ask(잊는다: 다음 브랜치 하위의 done ok에 다시 묻는다)
  answer(ws, answer) {
    if (!['on', 'off', 'ask'].includes(answer)) throw apiError('bad_request', t(this.boardLang(), 'api.answer', { answer }));
    const answers = this.meta(META_ANSWERS); const asks = this.meta(META_ASKS);
    if (answer === 'ask') delete answers[ws]; else answers[ws] = answer;
    delete asks[ws];
    this.store().setMeta(META_ANSWERS, answers); this.store().setMeta(META_ASKS, asks);
    try { this.store().addEvent(null, 'merger_answer', { workspace: ws, answer }); } catch {}
    const out = { workspace: ws, answer, ...this.modeFor(ws), enabled: this.enabledFor(ws) };
    this.emit('merger.answered', out);
    this.changed(ws);
    return out;
  }

  // ---------- 창이 보는 자료(merger.status) ----------
  changed(ws) { this.emit('merger.updated', { workspace: ws || null }); }
  status(ws = null) {
    const st = this.store(); const set = this.settings();
    const mergers = Object.values(this.recs()).filter((r) => r && (!ws || r.ws === ws)).map((r) => {
      const s = r.sessionId ? this.b.sessions.get(r.sessionId) : null;
      return { key: r.key, workspace: r.ws, target: r.target, name: s ? shownName(s) || s.name : r.name, sessionId: s ? s.sessionId : null, open: !!s, jobs: r.jobs || 0, jobsMax: this.jobsOf(r), gen: r.gen || 0, worktree: mergerWorktreeOf(r.root || this.wsRoot(r.ws) || '.', r.target), kind: r.kind || null, model: r.model || null };
    });
    const jobs = st.openMergeUnits().filter((u) => !ws || (u.meta && u.meta.ws === ws)).map((u) => this.jobView(u));
    const answers = this.meta(META_ANSWERS);
    return { mode: MERGER_MODES.includes(set.mergerMode) ? set.mergerMode : 'ask', enabled: ws ? this.enabledFor(ws) : null, settings: { mergerMode: set.mergerMode, mergerKind: set.mergerKind, mergerModel: set.mergerModel, mergerEffort: set.mergerEffort, mergerPermission: set.mergerPermission },
      answers: ws ? { [ws]: answers[ws] || null } : answers, asks: this.asks().filter((a) => !ws || a.workspace === ws), mergers, jobs, jobsMax: this.jobs,
      problem: (() => { const p = this.meta(META_PROBLEM); return p && p.at && (!ws || p.workspace === ws) ? p : null; })() }; // P275: merger를 띄우지 못한 마지막 까닭
  }
  // 합치기 일 하나(창이 하위 → merger 선을 그리는 자료)
  jobView(u) {
    const m = u.meta || {}; const tr = this.store().lastTryOfUnit(u.id);
    return { unit: u.id, source: u.source, state: mergeState(u, tr), ...(m.discard ? { discard: true } : {}), workspace: m.ws, target: m.target, branch: m.branch, tip: m.tip, child: m.child, childId: m.childId, childOpen: !!(m.childId && this.b.sessions.has(m.childId)), parentId: u.from, parent: this.nameOf(u.from), mergerId: u.to || null, merger: u.to ? this.nameOf(u.to) : null, createdAt: u.createdAt, closedAt: u.closedAt, hash: m.merged ? m.merged.hash || null : null };
  }
  // 부모의 atrium items 한 줄에 붙는 합치기 상태
  itemMerge(u) {
    if (!u || u.origin === 'merge') return null;
    const mu = this.store().mergeUnitOf(u.id);
    if (!mu) return null;
    const tr = this.store().lastTryOfUnit(mu.id); const m = mu.meta || {};
    const r = m.review; // P510: 보고 합치기(몇 번째, 고칠 것 일, 붙잡힌 까닭)
    return { unit: mu.id, state: mergeState(mu, tr), merger: mu.to ? this.nameOf(mu.to) : null, hash: m.merged ? m.merged.hash || null : null, line: m.failed ? m.failed.line : m.merged ? m.merged.line : null,
      ...(r ? { check: { round: r.round, rounds: r.rounds }, ...(r.fixUnit ? { fixUnit: r.fixUnit } : {}), ...(r.held ? { held: r.held } : {}) } : {}), ...(m.reviewSkip ? { skip: m.reviewSkip } : {}) };
  }
}

// 판 API(창·휴대폰·사람의 atrium call). 설정 값은 settings.set(mergerMode, mergerKind, mergerModel, mergerEffort, mergerPermission)
export function mergerHandlers(b) {
  const m = () => { if (!b.merger) throw apiError('merger_off', t(boardLangOf(b.features && b.features.settings), 'api.off')); return b.merger; };
  const wsOf = async (p, required) => { if (!(p && p.workspace) && !required) return null; return (await b.resolveWorkspace(p && p.workspace)).key; };
  return {
    'merger.status': async (p = {}) => m().status(await wsOf(p, false)),
    'merger.asks': () => ({ asks: m().asks() }),
    'merger.answer': async (p = {}) => m().answer(await wsOf(p, true), String((p && p.answer) || '')),
  };
}
