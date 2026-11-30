// P506: 검증 봇(레인 개편 M3.6, 설계 lane-rework s3-checker.md). 레인 항목에 이어 맡긴 일이 done ok로 닫히면 합치거나 보고하기 전에 판의 봇 세션이 한 번 본다.
// - 들어가는 조건(모두 참일 때만, planFor): 일이 레인 항목에 이어져 있다(unit_lanes), 결과가 ok, 그 워크스페이스 뿌리의 .atrium/check.json이 on,
//   일에 --no-check가 없다(work_units.meta.noCheck), 닫는 세션이 봇(병합 봇·검증 봇)이 아니다, 일의 origin이 merge·merge_request·check가 아니다.
//   하나라도 아니면 done 길은 고치기 전과 같다. 값싼 것부터 본다: meta(읽은 행) → unit_lanes 기본키 조회 → 봇 기록(meta 키) → check.json 읽기 한 번.
// - 들어가면(take): 워커의 시도는 claimedBy 'checker'로 닫히고 부모 알림·병합 일은 만들지 않는다(붙잡아 둔다). 확인 일(work_units origin check,
//   from = 원래 부모, to = 봇, source = 닫은 일)을 만들어 그 워크스페이스의 검증 봇에게 넣는다(없으면 띄우고, 앞 일이 열려 있으면 줄 세운다). 워커는 병합 때처럼 턴 끝에 재운다.
//   병합 판정(merger.planFor)과 워크트리 지문(끝 커밋, git.mjs treeSnap)을 이때 읽어 둔다. 같은 일 또는 같은 브랜치·끝 커밋의 열린·통과한 확인 일이 있으면 새로 만들지 않는다(P369와 같다).
// - 봇이 닫는 길 셋(글이 아니라 명령으로 가른다, onCheckDone):
//   done ok = 통과. 판이 git을 다시 읽어(verifyFor) 끝 커밋·지문이 같고 병합 판정이 그대로면 붙잡아 둔 원래 길(release): 병합이면 merger.take, 아니면 부모에게 done 알림 + "확인 통과" 줄.
//     다르면 무효(held invalid): 맡긴 세션에게 까닭을 보내고 붙잡는다.
//   done failed --to worker = 고칠 것. 확인 횟수가 상한(rounds)보다 작으면 봇의 글을 워커에게 check_fix 일로 넣는다(from = 원래 부모, 같은 레인 항목에 이음, 잠들었으면 판이 깨운다).
//     워커가 다시 done ok면 round + 1로 같은 봇(살아 있으면 그 세션, 아니면 앞 보고서를 받은 새 봇)이 본다. 상한이면 맡긴 세션에게 "확인에서 남은 것"(held cap).
//   done failed --to parent(또는 --to 없음) = 결정 필요(held decision): 봇의 글이 맡긴 세션에게 간다.
//   붙잡힌 일은 맡긴 세션이 atrium check go <일 ID> --why "<까닭>"으로 원래 길로 보낸다(까닭은 레인 바뀜 기록에 남는다).
// - 관리자(맡긴 세션)는 통과·고칠 것으로 깨지 않는다(레인 바뀜 기록에만). 결정 필요·상한·무효·봇이 확인하지 못함만 글로 간다.
// - 봇을 띄우지 못하거나(종류 없음, 연결된 터미널 서버가 띄우기를 거절) 봇이 확인 중에 닫히거나 끝나면 그 확인 일은 원래 길로 가고 맡긴 세션에게 한 줄(fallback).
//   줄만 선 확인 일은 새 봇에게. 봇이 done 없이 쉬기만 하면 일 표의 멈춤 알림(unit-stops.mjs)이 맡긴 세션에게 한 번 간다.
// - 봇은 워크스페이스마다 하나(meta checkers, 이름 checker-<워크스페이스>), 뿌리 폴더에서 띄운다. 첫 확인 CHECKER_JOBS건을 닫으면(다시 확인은 세지 않는다) 또는
//   열린 확인 일도 돌아올 고칠 것(열린 check_fix 일)도 없으면 그 턴이 끝난 뒤 닫고 보관한다.
// - 판을 다시 켜도 줄 선 확인 일·횟수·붙잡은 것은 일 표(work_units.meta.check)와 봇 기록(meta)에 있다. 터미널 서버에 연결되면(recover) 맡은 봇이 없는 확인 일을 새 봇에게 넣는다.
// - 판은 git을 읽기만 한다. 봇은 읽고 시험만 돌린다(checker-guide.md, 무효 판정이 그 규칙을 지킨다).
// - 봇의 확인 일은 레인 항목에 잇지 않는다(이으면 봇이 그 레인의 만든 쪽이 된다). 돌려보낸 일은 잇는다(워커는 이미 만든 쪽이다).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { revOf, mergeBaseOf, treeSnap } from './git.mjs';
import { shownName } from './session-label.mjs';
import { ensureAtriumDir, excludeFileOf } from './doc-check.mjs';
import { DEFAULTS, resolveBotSettings } from './settings.mjs';
import { readKinds, kindsLine, permissionModesOf, short, TERM_WAIT_MS, KINDS_WAIT_MS, RECOVER_DELAY_MS } from './merger.mjs';
import { workspaceNames } from './workspaces.mjs';
import { clip } from './text.mjs';
import { findItem } from './plan.mjs';
import { LANE_STATE_TEXT } from './lane-work.mjs';

export const CHECK_CONFIG = '.atrium/check.json';
export const CHECKER_JOBS = 5; // 첫 확인 다섯 건마다 새 봇(다시 확인은 세지 않는다)
export const CHECK_ROUNDS_MIN = 1;
export const CHECK_ROUNDS_MAX = 3;
export const CHECK_ROUNDS_DEFAULT = 2;
export const CHECK_SKIP_ORIGINS = ['merge', 'merge_request', 'check'];
export const CHECK_VERDICTS = ['pass', 'fix', 'decision', 'cap', 'invalid', 'fallback'];
export const CHECK_HELD = ['cap', 'decision', 'invalid'];
export const CHECKER_GUIDE_FILE = fileURLToPath(new URL('./checker-guide.md', import.meta.url));
const META_RECS = 'checkers';
const META_PROBLEM = 'checkerProblem';
const NAME_MAX = 32;
const SPEC_MAX = 8000; // 확인 일에 싣는 원래 일의 지시 글
const BT = '\x60';
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const newId = (p, n = 3) => p + crypto.randomBytes(n).toString('hex');
const slash = (p) => (p ? String(p).split(path.sep).join('/') : p);
const HELD_TEXT = { cap: '확인 상한', decision: '결정 필요', invalid: '확인 무효' };

export function readCheckerGuide(file = CHECKER_GUIDE_FILE) { try { return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return '(검증 봇 안내 파일을 읽지 못했다: ' + e.message + ')'; } }

// ---------- .atrium/check.json ----------
// → { config: { on, rounds, guide }, source, problems }. 칸은 이 셋으로 그친다. 잘못된 칸은 기본값으로 두고 problems에 적는다(파일 읽기 한 번)
export function readCheckConfig(root) {
  const config = { on: false, rounds: CHECK_ROUNDS_DEFAULT, guide: null };
  const problems = [];
  if (!root) return { config, source: null, problems };
  let raw = null;
  try { raw = fs.readFileSync(path.join(root, CHECK_CONFIG), 'utf8').replace(/^\uFEFF/, ''); } catch { return { config, source: null, problems }; }
  let j;
  try { j = JSON.parse(raw); } catch (e) { return { config, source: CHECK_CONFIG, problems: [CHECK_CONFIG + '을 읽지 못했다(JSON): ' + e.message] }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { config, source: CHECK_CONFIG, problems: [CHECK_CONFIG + '은 객체여야 한다'] };
  for (const k of Object.keys(j)) if (!['on', 'rounds', 'guide'].includes(k)) problems.push('모르는 칸: ' + k);
  if (j.on != null) { if (typeof j.on === 'boolean') config.on = j.on; else problems.push('on은 true 또는 false다: ' + JSON.stringify(j.on)); }
  if (j.rounds != null) { if (Number.isInteger(j.rounds) && j.rounds >= CHECK_ROUNDS_MIN && j.rounds <= CHECK_ROUNDS_MAX) config.rounds = j.rounds; else problems.push('rounds는 ' + CHECK_ROUNDS_MIN + '~' + CHECK_ROUNDS_MAX + '의 정수다: ' + JSON.stringify(j.rounds)); }
  if (j.guide != null) {
    const g = typeof j.guide === 'string' ? j.guide.trim() : '';
    if (g && !path.isAbsolute(g) && !g.split(/[\\/]/).includes('..')) config.guide = g.split('\\').join('/'); else problems.push('guide는 저장소 안 상대 경로다: ' + JSON.stringify(j.guide));
  }
  return { config, source: CHECK_CONFIG, problems };
}
// 칸 고치기(순수) → 새 값 또는 throw
export function patchCheckConfig(cur, patch = {}) {
  const next = { on: !!cur.on, rounds: cur.rounds || CHECK_ROUNDS_DEFAULT, guide: cur.guide ?? null };
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === 'on') { if (typeof v !== 'boolean') throw apiError('bad_request', 'on은 true 또는 false다'); next.on = v; }
    else if (k === 'rounds') { const n = Number(v); if (!Number.isInteger(n) || n < CHECK_ROUNDS_MIN || n > CHECK_ROUNDS_MAX) throw apiError('bad_request', 'rounds는 ' + CHECK_ROUNDS_MIN + '~' + CHECK_ROUNDS_MAX + '의 정수다'); next.rounds = n; }
    else if (k === 'guide') {
      const g = String(v ?? '').trim();
      if (g && (path.isAbsolute(g) || g.split(/[\\/]/).includes('..'))) throw apiError('bad_request', 'guide는 저장소 안 상대 경로다');
      next.guide = g ? g.split('\\').join('/') : null;
    } else throw apiError('bad_request', '모르는 칸: ' + k);
  }
  return next;
}
// 파일에 쓸 모양: 기본값인 칸은 뺀다(on false, rounds 2, guide 없음)
export function checkConfigJson(c) {
  const j = {};
  if (c.on) j.on = true;
  if (c.rounds && c.rounds !== CHECK_ROUNDS_DEFAULT) j.rounds = c.rounds;
  if (c.guide) j.guide = c.guide;
  return j;
}
export function writeCheckConfig(root, patch) {
  if (!root || !fs.existsSync(root)) throw apiError('not_found', '프로젝트 폴더가 없다');
  const cur = readCheckConfig(root);
  const file = path.join(root, CHECK_CONFIG);
  let extra = {};
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); if (j && typeof j === 'object' && !Array.isArray(j)) extra = Object.fromEntries(Object.entries(j).filter(([k]) => !['on', 'rounds', 'guide'].includes(k))); } catch {}
  const next = patchCheckConfig(cur.config, patch);
  ensureAtriumDir(root);
  fs.writeFileSync(file, JSON.stringify({ ...extra, ...checkConfigJson(next) }, null, 2) + '\n');
  return readCheckConfig(root);
}

// ---------- 이름·종류·승인 방식(순수) ----------
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
export function checkerNameOf({ wsName, taken = new Set() }) {
  let base = ('checker-' + slug(wsName)).slice(0, NAME_MAX).replace(/[-_]+$/, '');
  if (!/^[a-z]/.test(base)) base = 'checker';
  const has = (n) => [...taken].some((x) => String(x).toLowerCase() === n);
  if (!has(base)) return base;
  for (let i = 2; i < 100; i++) { const n = base.slice(0, NAME_MAX - String(i).length - 1) + '-' + i; if (!has(n)) return n; }
  return 'checker-' + Date.now().toString(36);
}
export const CHECKER_FALLBACKS = [{ kind: 'claude', model: null, effort: null }, { kind: 'codex', model: null, effort: null }];
// 설정 종류가 설치돼 있으면(또는 판이 목록을 못 읽었으면) 설정대로, 아니면 Claude Code → Codex(그 하네스의 기본 모델). 없으면 null
export function pickCheckerSpawn({ kinds = [], set = {}, read = true } = {}) {
  const kind = String(set.checkerKind || '').trim().toLowerCase() || 'claude';
  const has = (k) => kinds.some((x) => x && x.kind === k && x.installed !== false);
  if (!read || !kinds.length || has(kind)) {
    const model = set.checkerModel && !(kind !== 'claude' && set.checkerModel === DEFAULTS.checkerModel) ? set.checkerModel : null;
    return { kind, model, effort: set.checkerEffort || null, picked: 'setting', wanted: kind };
  }
  for (const f of CHECKER_FALLBACKS) if (has(f.kind)) return { ...f, ...(f.kind === 'claude' ? { model: set.checkerModel || null, effort: set.checkerEffort || null } : {}), picked: 'installed', wanted: kind };
  return null;
}
export function checkerPermissionOf({ kind, set = {}, parentMode = null } = {}) {
  const want = String(set.checkerPermission || '').trim();
  const parent = parentMode ? { mode: parentMode, from: 'parent' } : { mode: null, from: null };
  if (!want || want === 'inherit') return { ...parent, dropped: null };
  if (permissionModesOf(kind).includes(want)) return { mode: want, from: 'setting', dropped: null };
  return { ...parent, dropped: want };
}

// ---------- 글(순수) ----------
// 워커 일 머리 셋째 줄 끝(켠 저장소의 --item 일)
export const CHECK_CHILD_TAIL = 'done ok 뒤 검증 봇이 한 번 보고, 고칠 것이 있으면 너에게 돌아온다.';
// 돌려보낸 일(check_fix)의 머리 셋째 줄 끝
export const fixTail = ({ round, rounds }) => '검증 봇이 고칠 것을 보냈다(확인 ' + round + '/' + rounds + '). 고쳐 커밋한 뒤 ' + BT + 'atrium done ok' + BT + '로 다시 닫는다.';
// 확인 일 머리(세 줄, 판 알림 꼴. 첫 줄은 text.mjs RELATION_LINE 꼴)
export function checkHeader({ unitId, parent, child, round, rounds }) {
  return [
    '[Atrium 보드] 관계: 너는 이 워크스페이스의 검증 봇이다. 아래는 @' + parent + '가 맡긴 @' + child + '의 일을 합치거나 보고하기 전에 한 번 보는 확인 일 ' + unitId + '이다(확인 ' + round + '/' + rounds + ', 지금 일과 줄 선 일 수: ' + BT + 'atrium item' + BT + ').',
    '[Atrium 보드] 통과면 ' + BT + 'atrium done ok "<한 줄>" --record <보고서>' + BT + ', 고칠 것이면 ' + BT + 'atrium done failed --to worker "<고칠 것>" --record <보고서>' + BT + '(보드가 @' + child + '에게 보낸다), 규칙·범위를 정해야 풀리면 ' + BT + 'atrium done failed --to parent "<물음>" --record <보고서>' + BT + '.',
    '[Atrium 보드] 저장소를 고치거나 커밋하지 않는다(읽기와 시험만. 확인하는 동안 워크트리가 바뀌면 그 확인은 무효다). 워커에게 직접 지시하지 않는다. 안내: ' + BT + 'atrium guide checker' + BT + '(처음 일에는 아래에 붙였다).',
  ].join('\n');
}
// 마일스톤 기준 줄과 레인 계약 줄(확인 일에 싣는다)
export function laneLinesFor(doc, items) {
  const out = [];
  if (!doc) return out;
  const seen = new Set();
  for (const id of items || []) {
    const f = findItem(doc, id);
    if (!f || seen.has(f.ms.code)) continue;
    seen.add(f.ms.code);
    out.push('## 마일스톤 ' + f.ms.code + ' ' + (f.ms.title || '') + '의 기준');
    const cs = f.ms.criteria || [];
    if (!cs.length) out.push('(기준 없음)');
    for (const c of cs) out.push('- ' + c.id + ' [' + c.state + (c.who === 'user' ? ', 사람 몫' : '') + '] ' + c.text + (c.check ? ' (확인: ' + c.check + ')' : ''));
  }
  const bs = (doc.bounds || []).filter((x) => (x.kind === 'out' || x.kind === 'must') && !x.vetoed);
  if (bs.length) { out.push('## 레인 계약'); for (const x of bs) out.push('- ' + (x.kind === 'out' ? '하지 않는 것' : '지킬 것') + ': ' + x.text); }
  return out;
}
// 확인 일의 할 일(첫 줄이 카드와 알림의 일 이름)
export function checkJobText(x) {
  const lines = [
    '확인: @' + x.child + ' (' + (x.branch ? x.branch + ' ' + short(x.tip) : '워크트리 아님') + ', 확인 ' + x.round + '/' + x.rounds + ')',
    '',
    '- 맡긴 부모: @' + x.parent,
    '- 일: ' + x.src + (x.lane ? ' (레인 #' + x.lane.no + ' ' + x.lane.name + ' 항목 ' + x.lane.items.join(', ') + ')' : ''),
  ];
  if (x.worktree) {
    lines.push('- 워커의 워크트리: ' + slash(x.worktree));
    lines.push('- 브랜치: ' + x.branch + ', 끝 커밋 ' + (x.tip || '?') + (x.base ? ', 비교 기준(' + (x.target || '합칠 브랜치') + '와의 merge-base) ' + x.base : ''));
    if (x.base && x.tip) lines.push('- 볼 변경: ' + BT + 'git -C ' + slash(x.worktree) + ' diff ' + x.base + '..' + x.tip + BT);
  } else lines.push('- 워커 폴더: ' + (x.cwd ? slash(x.cwd) : '?') + ' (워크트리 일이 아니다: 통과면 보드가 부모에게 보고한다)');
  if (x.guide) lines.push('- 저장소 확인 안내: ' + x.guide);
  lines.push('- 확인 ' + x.round + '/' + x.rounds + (x.prev ? ': 다시 확인이다. 앞 확인 ' + x.prev + (x.prevReport ? ', 앞 보고서 ' + x.prevReport : '') + '. 앞에서 보낸 고칠 것이 고쳐졌는지와 그 뒤 바뀐 부분을 본다' : ''));
  if (x.laneLines && x.laneLines.length) lines.push('', ...x.laneLines);
  const spec = String(x.spec || '');
  lines.push('', '## 원래 일의 지시(@' + x.parent + ' → @' + x.child + ')', spec.length > SPEC_MAX ? spec.slice(0, SPEC_MAX) + '\n…(' + spec.length + '자 가운데 앞 ' + SPEC_MAX + '자)' : spec);
  if (x.prevText) lines.push('', '## 앞 확인에서 보낸 고칠 것', clip(String(x.prevText), 4000));
  lines.push('', '## @' + x.child + '의 done 글(주장으로 읽는다)', String(x.doneText || '').replace(/\s+$/, ''));
  return lines.join('\n');
}
// 맡긴 세션이 받는 붙잡힘 글
export function heldText({ held, bot, child, src, unitId, round, rounds, lane, text, report, why }) {
  const where = '일 ' + src + (lane ? '(레인 #' + lane.no + ' ' + lane.items.join(', ') + ')' : '');
  const head = held === 'cap'
    ? '[Atrium 보드] 확인에서 남은 것: 검증 봇 @' + bot + '이 @' + child + '의 ' + where + '에 또 고칠 것을 냈지만 확인 상한(' + rounds + '번)에 닿아 @' + child + '에게 보내지 않았다. 병합·보고를 붙잡아 두었다.'
    : held === 'invalid'
      ? '[Atrium 보드] 검증 봇 @' + bot + '의 확인(@' + child + '의 ' + where + ', 확인 ' + round + '/' + rounds + ')은 무효다: ' + why + '. 병합·보고를 붙잡아 두었다.'
      : '[Atrium 보드] 검증 봇 @' + bot + '이 @' + child + '의 ' + where + '에서 정할 것이 있다고 했다(확인 ' + round + '/' + rounds + '). 병합·보고를 붙잡아 두었다.';
  const pick = '[Atrium 보드] 고르기: 원래 길로 보내기 ' + BT + 'atrium check go ' + unitId + ' --why "<까닭>"' + BT + ', 다시 맡기기 ' + BT + 'atrium prompt ' + child + ' "<할 일>"' + (lane ? ' --item ' + lane.items.join(',') : '') + BT + '(새 일이라 다시 확인한다), 또는 사람에게 묻기(' + BT + 'atrium ask' + BT + ').';
  const out = [head, pick];
  if (text && String(text).trim()) out.push('', '## 검증 봇의 글', String(text).replace(/\s+$/, ''));
  if (report) out.push('', '기록 ' + report);
  return out.join('\n');
}
export const passedLine = (id) => '[Atrium 보드] 이 끝 커밋은 이미 확인을 통과했다(확인 일 ' + id + ').';
export const skipLine = (fx) => '[Atrium 보드] 이 저장소에서 검증 봇이 꺼져 다시 확인(확인 ' + ((fx && fx.round) || 1) + '/' + ((fx && fx.rounds) || CHECK_ROUNDS_DEFAULT) + ' 다음)을 건너뛰었다(앞 확인 ' + ((fx && fx.check) || '?') + ').';
export const followLine = (id) => '같은 끝 커밋의 확인 ' + id + '을 따랐다';
export const fallbackLine = (why) => '[Atrium 보드] 검증 봇이 확인하지 못해 그대로 보냈다(' + why + ').';
export const passLine = ({ bot, round, rounds, report }) => '[Atrium 보드] 검증 봇 @' + bot + ' 확인 통과(확인 ' + round + '/' + rounds + ')' + (report ? '. 보고서 ' + report : '') + '.';
export const goLine = ({ why }) => '[Atrium 보드] 맡긴 세션이 붙잡힌 확인을 넘겼다: ' + String(why).replace(/[.。]+$/, '') + '.';
const reportOf = (records) => (records && records.files && records.files.length ? records.dir + (records.files.length === 1 ? '/' + records.files[0].name : '/ (' + records.files.length + '개)') : null);
const recLinesOf = (records) => (records && records.files && records.files.length ? ['기록 ' + reportOf(records)] : []);

// 확인 일의 상태(창·items) → queued | checking | pass | fix | held | fallback | go | cancelled
export function checkState(cu, lastTry) {
  if (!cu) return null;
  const m = (cu.meta && cu.meta.check) || {};
  if (cu.status === 'open') return cu.to && lastTry ? 'checking' : 'queued';
  if (m.go) return 'go';
  if (m.held) return 'held';
  return m.verdict || (cu.status === 'cancelled' ? 'cancelled' : null);
}

export class Checker {
  // b: 백엔드(sessions, store, spawn, kill, sleeper, queue, adapter, api, log, merger). units: WorkUnits. opts.settings: () => 설정(시험)
  constructor(b, units, { settings = null, jobs = CHECKER_JOBS, termWaitMs = TERM_WAIT_MS, kindsWaitMs = KINDS_WAIT_MS, recoverDelayMs = RECOVER_DELAY_MS } = {}) {
    this.b = b; this.units = units; this.jobs = jobs; this._settings = settings;
    this.termWaitMs = termWaitMs; this.kindsWaitMs = kindsWaitMs; this.recoverDelayMs = recoverDelayMs;
    this.pendingCheck = new Set(); // 확인 일을 닫은 봇(그 턴이 끝나면 수명을 본다)
    this.retiring = new Set();
    this.spawning = new Map(); // 워크스페이스 → 띄우는 약속
    this.termWaiting = new Set();
    this._recoverT = null;
    this.termWaits = new Map(); // 터미널 서버 기다림 타이머 → 끝내기(stop이 지운다)
    this.stopped = false;
    if (b.adapter && typeof b.adapter.on === 'function') b.adapter.on('connected', () => this.recoverSoon('connected'));
  }
  store() { return this.b.store; }
  log(m) { if (this.b.log) this.b.log(m); }
  emit(e, v) { try { if (this.b.api && this.b.api.broadcast) this.b.api.broadcast(e, v); } catch {} }
  settings() { const f = this.b.features; const find = (id) => (f && f.launchers ? f.launchers.find(id) : null); if (this._settings) return resolveBotSettings({ ...DEFAULTS, ...this._settings() }, find); try { return f && f.settings ? resolveBotSettings(f.settings.get(), find) : DEFAULTS; } catch { return DEFAULTS; } }
  nameOf(id) { return this.units.nameOf(id); }
  // 판을 끌 때: 다시 보기 타이머와 터미널 서버 기다림을 멈춘다(기다리던 띄우기는 연결 안 됨으로 끝나 일을 붙잡아 둔다)
  stop() {
    this.stopped = true;
    if (this._recoverT) { clearTimeout(this._recoverT); this._recoverT = null; }
    for (const [t, done] of this.termWaits) { clearTimeout(t); done(false); }
    this.termWaits.clear();
  }
  // ---------- 기록 ----------
  meta(k) { return this.store().getMeta(k) || {}; }
  recs() { return this.meta(META_RECS); }
  rec(ws) { return this.recs()[ws] || null; }
  saveRec(ws, r) { const all = this.recs(); if (r) all[ws] = r; else delete all[ws]; this.store().setMeta(META_RECS, all); }
  recOfSession(sid) { for (const [k, r] of Object.entries(this.recs())) if (r && r.sessionId === sid) return [k, r]; return [null, null]; }
  isChecker(s) { return !!s && (!!s.checkerKey || !!this.recOfSession(s.sessionId)[0]); }
  isBot(s) { return this.isChecker(s) || !!(this.b.merger && this.b.merger.isMerger(s)); }
  sessionOfWs(ws) { const r = this.rec(ws); const s = r && r.sessionId ? this.b.sessions.get(r.sessionId) : null; return s && !s.closedAt ? s : null; }
  wsRoot(ws) { const w = this.store().getWorkspace ? this.store().getWorkspace(ws) : null; return w && w.root ? w.root : null; }
  wsName(ws) { try { return workspaceNames(this.store().workspaces()).get(ws) || null; } catch { return null; } }
  changed(ws) { this.emit('checker.updated', { workspace: ws || null }); }
  configFor(ws) { return readCheckConfig(ws ? this.wsRoot(ws) : null); }

  // ---------- 워커 일 머리 한 줄(work-units headerOf) ----------
  childTail(unit, t) {
    if (!unit || !t) return null;
    if (unit.origin === 'check_fix') { const f = unit.meta && unit.meta.checkFix; return f ? fixTail(f) : null; }
    if (CHECK_SKIP_ORIGINS.includes(unit.origin) || (unit.meta && unit.meta.noCheck)) return null;
    if (!this.store().unitLanes(unit.id).length) return null;
    if (this.isBot(t)) return null;
    const root = t.workspaceKey ? this.wsRoot(t.workspaceKey) : null;
    return root && readCheckConfig(root).config.on ? CHECK_CHILD_TAIL : null;
  }

  // ---------- done ok의 갈래(work-units doneVerb) ----------
  // → null(이 기능과 상관없음) | { route: true, ... }
  async planFor(child, unit) {
    if (!child || !unit || CHECK_SKIP_ORIGINS.includes(unit.origin) || (unit.meta && unit.meta.noCheck)) return null;
    const st = this.store();
    const links = st.unitLanes(unit.id);
    if (!links.length) return null;
    if (this.isBot(child)) return null;
    const ws = child.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    if (!root) return null;
    const cfg = readCheckConfig(root);
    const fx = unit.origin === 'check_fix' && unit.meta && unit.meta.checkFix ? unit.meta.checkFix : null;
    if (!cfg.config.on) return fx ? { route: false, unitId: unit.id, fixEnd: true, line: skipLine(fx) } : null; // 고치는 동안 꺼졌다: 다시 확인을 건너뛰고 원래 길 + 한 줄
    const round = fx ? fx.round + 1 : 1; const rounds = fx ? fx.rounds : cfg.config.rounds;
    let merge = null;
    try { merge = this.b.merger ? await this.b.merger.planFor(child, unit) : null; } catch (e) { this.log('check merge plan ' + e.message); merge = null; }
    const probe = merge && merge.probe && merge.probe.isWorktree && merge.probe.tip ? merge.probe : null;
    let base = null, snap = null;
    if (probe) [base, snap] = await Promise.all([merge.target ? mergeBaseOf(probe.root, merge.target, probe.tip).catch(() => null) : null, treeSnap(probe.root).catch(() => null)]);
    // 같은 워커·브랜치·끝 커밋의 다른 일: 이미 통과했으면 봇을 건너뛰고 원래 길 + 한 줄, 아직 확인 중이면 그 확인 뒤에 붙어 판정을 따른다
    const same = probe ? this.sameTip(child, unit, probe) : { passed: null, open: null };
    if (same.passed) return { route: false, unitId: unit.id, passed: same.passed, mergePlan: merge, line: passedLine(same.passed.id) };
    return { route: true, unitId: unit.id, ws, root, cfg, round, rounds, fix: fx, links, mergePlan: merge, follow: same.open ? same.open.id : null,
      merge: merge ? { route: !!merge.route, why: merge.why || null, target: merge.target || null } : null,
      git: probe ? { worktree: slash(probe.root), branch: probe.branch, tip: probe.tip, base, snap } : null, cwd: (child.rt && child.rt.cwd) || child.cwd || null };
  }
  // 같은 일, 또는 같은 하위의 같은 브랜치·끝 커밋을 보는 열린·통과한 확인 일
  // 같은 일이 자기 확인이 열린 동안 다시 닫힐 때만 흡수한다(다른 일의 done은 삼키지 않는다)
  dupOf(child, unit) {
    const same = this.store().checkUnitOf(unit.id);
    return same && same.status === 'open' ? same : null;
  }
  // 같은 워커·브랜치·끝 커밋을 본 다른 일의 확인: 통과한 것(passed)과 열린 것(open, 따라 붙은 것은 빼고 맨 앞)
  sameTip(child, unit, probe) {
    const list = this.store().checkUnitsOfChild(child.sessionId).filter((u) => { const m = u.meta.check; return u.source !== unit.id && m.tip === probe.tip && m.branch === probe.branch; });
    return { passed: list.find((u) => u.meta.check.verdict === 'pass') || null, open: list.find((u) => u.status === 'open' && !u.meta.check.follow && !u.meta.check.followFix) || null };
  }
  laneOf(links) {
    if (!links || !links.length) return null;
    const planId = links[0].planId;
    const r = this.store().getPlan(planId);
    return { planId, no: r ? r.no : null, name: r ? r.name : null, items: links.filter((l) => l.planId === planId).map((l) => l.item) };
  }
  sleepWorker(child) { const M = this.b.merger; if (!M || !child) return; M.pendingSleep.set(child.sessionId, 0); M.sleepSoon(child); }
  // 확인 일을 만들고 봇에게 넣는다(없으면 띄운다). done()이 부른다(동기) → { unit, bot, round, rounds }
  take(plan, child, unit, text) {
    const st = this.store();
    const childName = shownName(child) || child.name;
    const dup = this.dupOf(child, unit);
    if (dup) {
      st.addEvent(child.sessionId, 'check_dup', { unitId: dup.id, source: unit.id, tip: plan.git ? plan.git.tip : null });
      this.log('check dup ' + dup.id + ' @' + childName);
      this.sleepWorker(child);
      return { unit: dup.id, bot: dup.to ? this.nameOf(dup.to) : null, round: dup.meta.check.round, rounds: dup.meta.check.rounds, dup: true };
    }
    const lane = this.laneOf(plan.links);
    const prev = plan.fix ? st.getUnit(plan.fix.check) : null;
    const g = plan.git || {};
    const c = { src: unit.id, first: plan.fix ? plan.fix.first : unit.id, child: childName, childId: child.sessionId, parentId: unit.from, ws: plan.ws, root: slash(plan.root),
      round: plan.round, rounds: plan.rounds, branch: g.branch || null, tip: g.tip || null, base: g.base || null, worktree: g.worktree || null, snap: g.snap || null,
      target: plan.merge ? plan.merge.target : null, merge: !!(plan.merge && plan.merge.route), lane, prev: prev ? prev.id : null, prevBot: prev ? prev.to || null : null,
      held: null, verdict: null, guide: plan.cfg.config.guide || null, ...(plan.follow ? { follow: plan.follow } : {}) };
    let laneLines = [];
    try { const r = lane ? st.getPlan(lane.planId) : null; laneLines = r ? laneLinesFor(r.doc, lane.items) : []; } catch (e) { this.log('check lane lines ' + e.message); }
    const pm = prev ? prev.meta.check : null;
    const spec = checkJobText({ ...c, parent: this.nameOf(unit.from), cwd: plan.cwd, spec: plan.fix ? (st.getUnit(c.first) || {}).spec : unit.spec, doneText: text, laneLines,
      prevReport: pm ? pm.report || null : null, prevText: pm ? pm.said || null : null });
    const cu = { id: newId('u'), from: unit.from, to: '', origin: 'check', spec, status: 'open', createdAt: Date.now(), source: unit.id, meta: { check: c } };
    st.insertUnit(cu);
    st.addEvent(child.sessionId, 'check_job', { unitId: cu.id, src: unit.id, round: c.round });
    this.log('check ' + cu.id + ' @' + childName + ' round ' + c.round + '/' + c.rounds + ' (' + plan.ws + ')');
    this.sleepWorker(child);
    if (plan.follow) { this.changed(plan.ws); return { unit: cu.id, bot: null, round: c.round, rounds: c.rounds, follow: plan.follow }; } // 같은 끝 커밋의 열린 확인 뒤에 붙는다(봇에게 넣지 않는다)
    if (plan.fix) this.refollow(unit.id, cu.id); // 고칠 것을 기다리던 따라 붙은 확인은 이 다시 확인을 따른다
    // 다시 확인은 앞 확인을 한 봇이 살아 있으면 그 세션(워크스페이스마다 봇이 하나라 지금 봇과 같다), 아니면 새 봇
    const s = this.sessionOfWs(plan.ws);
    if (s && !this.retiring.has(s.sessionId)) this.assign(st.getUnit(cu.id), s);
    else this.ensure(plan.ws).catch(() => {});
    this.changed(plan.ws);
    const r = this.rec(plan.ws);
    return { unit: cu.id, bot: s ? shownName(s) || s.name : r ? r.name : null, round: c.round, rounds: c.rounds };
  }
  assign(cu, s) {
    const st = this.store();
    st.updateUnit(cu.id, { to: s.sessionId });
    const hold = !!st.openTryOf(s.sessionId) || st.queuedUnitsOf(s.sessionId).some((u) => u.id !== cu.id) || this.retiring.has(s.sessionId);
    st.addEvent(s.sessionId, 'unit_open', { unitId: cu.id, from: this.nameOf(cu.from), origin: 'check', held: hold, chars: cu.spec.length });
    if (hold) { this.units.queued.add(s.sessionId); return null; }
    return this.units.dispatch(st.getUnit(cu.id));
  }
  headerFor(unit) { const m = (unit.meta && unit.meta.check) || {}; return checkHeader({ unitId: unit.id, parent: this.nameOf(unit.from), child: m.child || '?', round: m.round || 1, rounds: m.rounds || CHECK_ROUNDS_DEFAULT }); }
  tailFor(unit) {
    const [k, r] = this.recOfSession(unit.to);
    if (!k || r.guided) return '';
    this.saveRec(k, { ...r, guided: true });
    return '\n\n' + readCheckerGuide().trim();
  }

  // ---------- 봇 띄우기(merger와 같은 틀) ----------
  ensure(ws) {
    if (this.spawning.has(ws)) return this.spawning.get(ws);
    const job = this._ensure(ws).finally(() => this.spawning.delete(ws));
    this.spawning.set(ws, job);
    return job;
  }
  async _ensure(ws) {
    const st = this.store();
    if (this.stopped) return null;
    const waiting = () => st.unassignedCheckUnits().filter((u) => u.meta && u.meta.check && u.meta.check.ws === ws && !u.meta.check.follow && !u.meta.check.followFix); // 따라 붙은 확인은 봇에게 넣지 않는다
    if (!waiting().length) return null;
    let s = this.sessionOfWs(ws);
    try {
      if (!s || this.retiring.has(s.sessionId)) s = await this.spawnFor(ws, waiting()[0]);
    } catch (e) {
      if (e.code === 'terminal_down' && this.b.adapter && this.b.adapter.connected === false) {
        this.termWaiting.add(ws);
        this.log('checker spawn waits for the terminal server ' + ws);
        try { st.addEvent(null, 'checker_wait_terminal', { workspace: ws, units: waiting().map((u) => u.id) }); } catch {}
        return null;
      }
      this.log('checker spawn failed ' + ws + ': ' + (e.code || e.message));
      const why = e.code === 'no_kind' ? e.message : '검증 봇을 띄우지 못했다: ' + (e.code || e.message || 'spawn failed');
      this.problem(ws, why);
      for (const u of waiting()) await this.fallback(u, why);
      return null;
    }
    this.termWaiting.delete(ws);
    for (const u of waiting()) this.assign(u, s);
    this.changed(ws);
    return s;
  }
  async spawnFor(ws, cu) {
    const b = this.b;
    const root = this.wsRoot(ws) || (cu.meta && cu.meta.check && cu.meta.check.root);
    const set = this.settings();
    const parent = b.sessions.get(cu.from) || null;
    if (!(await this.waitTerminal())) throw apiError('terminal_down', '터미널 서버에 연결되지 않았다(' + Math.round(this.termWaitMs / 1000) + '초 기다림)');
    const kr = await readKinds(b.adapter, { timeoutMs: this.kindsWaitMs });
    const pick = pickCheckerSpawn({ kinds: kr.kinds, set, read: kr.read });
    if (!pick) throw apiError('no_kind', '검증 봇을 띄울 하네스가 이 PC에 설치돼 있지 않다(설정 종류 ' + (String(set.checkerKind || '').trim() || 'claude') + ', Claude Code와 Codex도 없음. 판이 읽은 하네스 목록: ' + (kindsLine(kr.kinds) || '없음') + ')');
    const p = { kind: pick.kind, ...(pick.model ? { model: pick.model } : {}), ...(pick.effort ? { effort: pick.effort } : {}) };
    const taken = new Set([...b.sessions.values()].filter((x) => !x.closedAt).flatMap((x) => [x.name, shownName(x)].filter(Boolean)));
    const old = this.rec(ws);
    const name = checkerNameOf({ wsName: this.wsName(ws) || path.basename(root || ''), taken });
    try { if (root && excludeFileOf(root)) ensureAtriumDir(root); } catch (e) { this.log('checker atrium dir ' + e.message); }
    const perm = checkerPermissionOf({ kind: p.kind, set, parentMode: parent && parent.permissionMode });
    const res = await b.spawn({ name, cwd: root, ...p, ...(perm.mode ? { permissionMode: perm.mode } : {}) });
    const s = b.sessions.get(res.sessionId);
    if (!s) throw apiError('spawn_failed', '검증 봇 세션이 판에 등록되지 않았다');
    s.checkerKey = ws;
    const rec = { ws, root: slash(root), sessionId: s.sessionId, name: s.name, jobs: 0, gen: ((old && old.gen) || 0) + 1, spawnedAt: Date.now(), guided: false, kind: p.kind, model: p.model || null, closed: (old && old.closed) || 0 };
    this.saveRec(ws, rec);
    try { if (this.store().getMeta(META_PROBLEM)) this.store().setMeta(META_PROBLEM, null); } catch {}
    try { this.store().addEvent(s.sessionId, 'checker_spawn', { workspace: ws, gen: rec.gen, kind: p.kind, model: p.model || null, effort: p.effort || null, permissionMode: perm.mode, picked: pick.picked, wanted: pick.wanted, kindsRead: kr.read }); } catch {}
    this.log('checker ' + ws + ' spawned ' + s.name + ' gen ' + rec.gen);
    return s;
  }
  waitTerminal(ms = this.termWaitMs) {
    const a = this.b.adapter;
    if (!a || a.connected !== false) return Promise.resolve(true);
    if (typeof a.once !== 'function') return Promise.resolve(false);
    if (this.stopped) return Promise.resolve(false);
    return new Promise((res) => {
      let t = null;
      const done = (v) => { if (t) { clearTimeout(t); this.termWaits.delete(t); } (a.off || a.removeListener).call(a, 'connected', on); res(v); };
      const on = () => done(true);
      a.once('connected', on);
      t = setTimeout(() => done(a.connected !== false), ms);
      if (t.unref) t.unref();
      this.termWaits.set(t, done);
    });
  }
  recoverSoon(why) {
    if (this._recoverT || this.stopped) return;
    this._recoverT = setTimeout(() => { this._recoverT = null; this.recover(why).catch((e) => this.log('checker recover ' + e.message)); }, this.recoverDelayMs);
    if (this._recoverT.unref) this._recoverT.unref();
  }
  // 열린 확인 일 가운데 맡은 봇이 없는 일(띄우는 중이었거나 판이 꺼진 사이 봇이 닫혔다)과 맡은 봇이 판에 없는 일 → 새 봇에게(되풀이 배정 없음: 맡은 봇이 살아 있으면 그대로)
  async recover(why = 'recover') {
    const st = this.store(); const wss = new Set(); const now = Date.now();
    for (const u of st.openCheckUnits()) {
      const ws = u.meta && u.meta.check && u.meta.check.ws;
      if (!ws) continue;
      if (u.meta.check.follow || u.meta.check.followFix) { this.recoverFollower(u); continue; } // 따라 붙은 확인: 앞 확인이 이미 끝났으면 그 판정을 따른다
      if (!u.to) { wss.add(ws); continue; }
      const s = this.b.sessions.get(u.to);
      if (s && !s.closedAt) continue;
      const tr = st.lastTryOfUnit(u.id);
      if (tr && !tr.endedAt) st.updateTry(tr.id, { endedAt: now, stopReason: 'closed' });
      st.updateUnit(u.id, { to: '' });
      try { st.addEvent(null, 'check_requeue', { unitId: u.id, lostBot: u.to, why }); } catch {}
      wss.add(ws);
    }
    const out = [];
    for (const ws of wss) { this.termWaiting.delete(ws); out.push(await this.ensure(ws).catch(() => null)); }
    if (wss.size) this.log('checker recover (' + why + '): ' + [...wss].join(', '));
    return { workspaces: [...wss], spawned: out.filter(Boolean).length };
  }
  problem(ws, why) {
    const p = { at: Date.now(), workspace: ws || null, workspaceName: ws ? this.wsName(ws) : null, why: String(why || '') };
    try { this.store().setMeta(META_PROBLEM, p); } catch {}
    this.emit('checker.problem', p);
    this.changed(ws);
  }

  // ---------- 원래 길(통과·넘김·확인하지 못함) ----------
  // 판이 git을 다시 읽는다(통과 때 doneVerb가 먼저, 넘김·확인하지 못함은 release가) → { tip, snap, merge, childOpen }
  async verifyFor(cu) {
    const m = (cu && cu.meta && cu.meta.check) || {};
    const st = this.store();
    const src = m.src ? st.getUnit(m.src) : null;
    const child = m.childId ? this.b.sessions.get(m.childId) || null : null;
    let tip = null, snap = null, merge = null;
    if (m.worktree) [tip, snap] = await Promise.all([revOf(m.worktree, 'HEAD').catch(() => null), treeSnap(m.worktree).catch(() => null)]);
    if (child && src && this.b.merger) { try { merge = await this.b.merger.planFor(child, src); } catch (e) { this.log('check verify plan ' + e.message); merge = null; } }
    return { tip, snap, merge, childOpen: !!child };
  }
  // 통과를 믿기 전에 → 무효 까닭 | null
  invalidWhy(m, pre) {
    if (!pre) return '보드가 git을 다시 읽지 못했다';
    if (m.worktree) {
      if (!pre.tip) return '워커의 워크트리 ' + m.worktree + '를 읽지 못했다';
      if (pre.tip !== m.tip) return '확인한 끝 커밋 ' + short(m.tip) + '과 지금 끝 커밋 ' + short(pre.tip) + '이 다르다';
      if (m.snap && pre.snap !== m.snap) return '확인하는 동안 워커 워크트리의 추적 파일이 바뀌었다';
    }
    if (m.merge && !(pre.merge && pre.merge.route)) return '확인을 맡길 때는 병합할 일이었는데 지금 판정은 ' + ((pre.merge && pre.merge.why) || (pre.childOpen ? '읽지 못함' : '워커 세션 없음')) + '이다';
    return null;
  }
  // 붙잡아 둔 원래 길(동기). extra: 부모가 받는 글 끝 줄(넘김·확인하지 못함). notify: 병합 길이어도 부모에게 extra를 한 번 보낸다 → { path, merge?, deliveryId? }
  releaseNow(cu, pre, extra = [], { notify = false } = {}) {
    const st = this.store(); const b = this.b; const m = cu.meta.check;
    const src = st.getUnit(m.src); const tr = src ? st.lastTryOfUnit(src.id) : null;
    if (!src || !tr) return { path: 'none' };
    const child = m.childId ? b.sessions.get(m.childId) : null;
    const parent = b.sessions.get(src.from) || null;
    const text = String(tr.doneText || '');
    if (pre && pre.merge && pre.merge.route && child && b.merger) {
      const rl = recLinesOf(src.records);
      const taken = b.merger.take(pre.merge, child, src, rl.length ? text + '\n\n' + rl.join('\n') : text);
      st.updateTry(tr.id, { claimedBy: 'merger' });
      let deliveryId = null;
      if (notify && extra.length && parent && b.queue) deliveryId = b.queue.enqueue(parent.sessionId, extra.join('\n')).deliveryId;
      return { path: 'merge', merge: taken, deliveryId };
    }
    if (!parent || !b.queue) { st.updateTry(tr.id, { claimedBy: 'record' }); return { path: 'record' }; }
    const home = pre && pre.merge && pre.merge.homeNote ? [pre.merge.homeNote] : [];
    const d = b.queue.enqueue(parent.sessionId, this.units.noticeOf({ unit: src, result: tr.result || 'ok', text, extra: [...recLinesOf(src.records), ...home, ...extra] }));
    st.updateTry(tr.id, { claimedBy: 'queue', noticeDeliveryId: d.deliveryId });
    return { path: 'parent', deliveryId: d.deliveryId };
  }
  async release(cu, extra = [], opts = {}) {
    const pre = await this.verifyFor(cu).catch(() => null);
    const cur = this.store().getUnit(cu.id) || cu;
    const out = this.releaseNow(cur, pre, extra, opts);
    if (cur.source && this.units.laneTouch) this.units.laneTouch(cur.source);
    this.changed(cur.meta.check.ws);
    return out;
  }
  // 봇을 띄우지 못했거나 봇이 확인하지 못하고 끝났다: 확인 일을 취소하고 원래 길 + 맡긴 세션에게 한 줄
  async fallback(cu, why) {
    const st = this.store(); const now = Date.now();
    const cur = st.getUnit(cu.id) || cu;
    if (cur.status !== 'open' && cur.meta.check.verdict) return null;
    st.updateUnit(cu.id, { status: 'cancelled', closedAt: now, meta: { ...cur.meta, check: { ...cur.meta.check, verdict: 'fallback', fallback: { at: now, why: String(why) } } } });
    st.addEvent(cur.meta.check.childId || null, 'check_done', { unitId: cu.id, src: cur.meta.check.src, round: cur.meta.check.round, verdict: 'fallback', ms: now - cur.createdAt });
    this.log('check ' + cu.id + ' fallback: ' + why);
    const out = await this.release(st.getUnit(cu.id), [fallbackLine(why)], { notify: true });
    this.settleFollowers(st.getUnit(cu.id), 'fallback', { why });
    return out;
  }

  // ---------- 봇이 확인 일을 닫았다(work-units done, 동기) ----------
  // to: worker | parent | null. records: --record. pre: verifyFor(ok일 때 doneVerb가 먼저 읽는다) → { claimedBy, noticeDeliveryId, verdict, retire }
  onCheckDone(caller, cu, said, text, to, records, pre) {
    const st = this.store(); const b = this.b; const now = Date.now();
    const m = { ...cu.meta.check };
    const [ws, rec] = this.recOfSession(caller.sessionId);
    let retire = false;
    if (ws && m.round === 1) { const jobs = (rec.jobs || 0) + 1; this.saveRec(ws, { ...rec, jobs, closed: (rec.closed || 0) + 1 }); retire = jobs >= this.jobs; }
    if (retire) this.retiring.add(caller.sessionId);
    this.pendingCheck.add(caller.sessionId);
    const bot = shownName(caller) || caller.name;
    const report = reportOf(records);
    Object.assign(m, { bot, botId: caller.sessionId, said: clip(String(text || ''), 4000), report, closedAt: now });
    let verdict, held = null, why = null, noticeDeliveryId = null, claimedBy = 'record', touch = true;
    const parent = b.sessions.get(cu.from) || null;
    const sendParent = (t, to = parent) => { if (!to || !b.queue) return null; const d = b.queue.enqueue(to.sessionId, t); claimedBy = 'checker'; noticeDeliveryId = d.deliveryId; return d; };
    if (said === 'ok') {
      why = this.invalidWhy(m, pre);
      if (why) { verdict = 'invalid'; held = 'invalid'; }
      else verdict = 'pass';
    } else if (to === 'worker') {
      if (m.round >= m.rounds) { verdict = 'cap'; held = 'cap'; }
      else {
        const worker = m.childId ? b.sessions.get(m.childId) : null;
        if (!worker) { verdict = 'invalid'; held = 'invalid'; why = '고칠 것을 받을 워커 @' + m.child + '가 판에 없다'; }
        else verdict = 'fix';
      }
    } else { verdict = 'decision'; held = 'decision'; }
    m.verdict = verdict; m.held = held; if (why) m.why = why;
    st.updateUnit(cu.id, { meta: { ...cu.meta, check: m } });
    const fresh = st.getUnit(cu.id);
    if (verdict === 'pass') {
      const r = this.releaseNow(fresh, pre, m.merge ? [] : [passLine({ bot, round: m.round, rounds: m.rounds, report })]);
      m.path = r.path;
    } else if (verdict === 'fix') {
      const worker = b.sessions.get(m.childId);
      const parentLike = parent || { sessionId: cu.from, name: this.nameOf(cu.from), workspaceKey: worker.workspaceKey };
      const sel = m.lane ? { planId: m.lane.planId, no: m.lane.no, name: m.lane.name, items: m.lane.items, reopen: {} } : null;
      const spec = String(text || '').replace(/\s+$/, '') + (report ? '\n\n기록 ' + report : '');
      const made = this.units.create(parentLike, worker, spec, 'check_fix', { lane: sel, meta: { checkFix: { check: cu.id, src: m.src, first: m.first, ws: m.ws, round: m.round, rounds: m.rounds, bot } }, quietDocs: !parent });
      m.fixUnit = made.unit.id;
      touch = false; // 고치는 중은 돌려보낸 일의 이음이 적는다(원래 일에 같은 줄을 두 번 쓰지 않는다)
    } else {
      const to = this.heldTo(cu);
      if (to) { sendParent(heldText({ held, bot, child: m.child, src: m.src, unitId: cu.id, round: m.round, rounds: m.rounds, lane: m.lane, text, report, why }), to); m.heldTo = to.sessionId; }
    }
    st.updateUnit(cu.id, { meta: { ...cu.meta, check: m } });
    this.settleFollowers(st.getUnit(cu.id), verdict, { fixUnit: m.fixUnit || null });
    st.addEvent(m.childId || null, 'check_done', { unitId: cu.id, src: m.src, round: m.round, verdict, ms: now - cu.createdAt });
    this.log('check ' + cu.id + ' ' + verdict + ' by ' + bot);
    this.changed(m.ws);
    return { claimedBy, noticeDeliveryId, verdict, retire, touch };
  }

  // ---------- atrium check go <일 ID> --why "<까닭>" ----------
  findHeld(id) {
    const st = this.store();
    const u = st.getUnit(id);
    if (u && u.origin === 'check') return u;
    let cu = u ? st.checkUnitOf(u.id) : null;
    if (!cu) cu = st.checkUnitsOfFirst(id)[0] || null;
    if (!cu) return null;
    const latest = st.checkUnitsOfFirst(cu.meta.check.first)[0]; // 그 고리의 마지막 확인(확인 2/2에서 붙잡혔으면 그것)
    return latest && latest.createdAt >= cu.createdAt ? latest : cu;
  }
  // 이 확인 일의 레인 관리자(지금 레인 주인) 세션 ID | null
  laneOwnerOf(cu) { const l = cu.meta.check.lane; const r = l ? this.store().getPlan(l.planId) : null; return r && !r.deletedAt ? r.owner || null : null; }
  // 붙잡힘 글을 받을 세션: 맡긴 세션이 열려 있고 레인 주인이거나 주인이 없으면 맡긴 세션, 아니면 지금 레인 관리자, 그도 없으면 맡긴 세션(열려 있으면)
  heldTo(cu) {
    const b = this.b; const open = (id) => { const s = id ? b.sessions.get(id) : null; return s && !s.closedAt ? s : null; };
    const parent = open(cu.from); const ownerId = this.laneOwnerOf(cu); const owner = open(ownerId);
    if (parent && (!ownerId || ownerId === cu.from)) return parent;
    return owner || parent || null;
  }
  // 레인의 붙잡힌 확인 수(관리자 없음 카드)
  heldOfLane(planId) { return this.store().checkUnitsClosedSince(0).filter((u) => { const m = u.meta.check; return m.held && !m.go && m.lane && Number(m.lane.planId) === Number(planId); }).length; }
  async verb(caller, o = {}) {
    const action = String(o.action || '');
    if (action !== 'go') throw apiError('bad_request', '사용: atrium check go <일 ID> --why "<까닭>"');
    const id = String(o.id || '').trim();
    if (!id) throw apiError('bad_request', '붙잡힌 일의 ID를 준다: atrium check go <일 ID> --why "<까닭>"');
    const why = String(o.why || '').trim();
    if (!why) throw apiError('bad_request', '--why "<까닭>"을 준다(레인 바뀜 기록에 남는다).');
    const cu = this.findHeld(id);
    if (!cu) throw apiError('not_found', '그 ID의 확인 일이 없다: ' + id + '. 붙잡힌 일은 atrium items의 check 칸에 보인다.');
    const m = cu.meta.check;
    const ownerId = this.laneOwnerOf(cu);
    if (cu.from !== caller.sessionId && ownerId !== caller.sessionId) throw apiError('not_yours', '그 일은 @' + this.nameOf(cu.from) + '가 맡겼다. 붙잡힌 확인은 그 일을 맡긴 세션이나 그 레인의 관리자' + (ownerId ? '(@' + this.nameOf(ownerId) + ')' : '') + '만 넘긴다.');
    if (!m.held || m.go) throw apiError('not_held', '그 확인은 붙잡혀 있지 않다(' + (m.go ? '이미 넘겼다' : cu.status === 'open' ? '확인 중' : '판정 ' + (m.verdict || '없음')) + ').');
    const now = Date.now();
    const go = { at: now, by: shownName(caller) || caller.name, why: clip(why, 300) };
    this.store().updateUnit(cu.id, { meta: { ...cu.meta, check: { ...m, go } } });
    this.store().addEvent(caller.sessionId, 'check_go', { src: m.src, unitId: cu.id, held: m.held });
    const r = await this.release(this.store().getUnit(cu.id), [goLine(go)]);
    return { unit: cu.id, src: m.src, held: m.held, path: r.path, ...(r.merge ? { merge: r.merge } : {}) };
  }

  // ---------- 같은 끝 커밋의 확인을 따르는 확인(follow) ----------
  followersOf(pred) { return this.store().openCheckUnits().filter((u) => pred(u.meta.check)); }
  // 앞 확인이 닫혔다: 고칠 것이면 그 돌려보낸 일의 다시 확인을 기다리고, 그 밖은 같은 판정으로 닫는다
  settleFollowers(leader, verdict, { fixUnit = null, why = null } = {}) {
    if (!leader) return;
    for (const u of this.followersOf((m) => m.follow === leader.id)) {
      if (verdict === 'fix' && fixUnit) { this.store().updateUnit(u.id, { meta: { ...u.meta, check: { ...u.meta.check, follow: null, followFix: fixUnit } } }); continue; }
      this.closeFollower(u, verdict, leader, why);
    }
  }
  // 고칠 것을 기다리던 확인이 그 다시 확인을 따른다
  refollow(fixUnitId, cuId) { for (const u of this.followersOf((m) => m.followFix === fixUnitId)) this.store().updateUnit(u.id, { meta: { ...u.meta, check: { ...u.meta.check, followFix: null, follow: cuId } } }); }
  closeFollower(u, verdict, leader, why = null) {
    const st = this.store(); const now = Date.now();
    const lm = (leader && leader.meta && leader.meta.check) || {};
    const m = { ...u.meta.check, follow: null, followFix: null, followed: leader ? leader.id : null, closedAt: now };
    const note = leader ? followLine(leader.id) : null;
    if (verdict === 'pass') {
      m.verdict = 'pass';
      st.updateUnit(u.id, { status: 'done', closedAt: now, meta: { ...u.meta, check: m } });
      this.release(st.getUnit(u.id), m.merge ? [] : ['[Atrium 보드] ' + note + ': 확인 통과.']).catch((e) => this.log('check follow ' + e.message));
    } else if (CHECK_HELD.includes(verdict)) {
      Object.assign(m, { verdict, held: verdict, why: lm.why || note });
      st.updateUnit(u.id, { status: 'failed', closedAt: now, meta: { ...u.meta, check: m } });
      const to = this.heldTo(u);
      if (to && this.b.queue) { this.b.queue.enqueue(to.sessionId, heldText({ held: verdict, bot: lm.bot || '?', child: m.child, src: m.src, unitId: u.id, round: m.round, rounds: m.rounds, lane: m.lane, text: note, report: lm.report || null, why: m.why })); m.heldTo = to.sessionId; st.updateUnit(u.id, { meta: { ...u.meta, check: m } }); }
      if (u.source && this.units.laneTouch) this.units.laneTouch(u.source);
    } else {
      const w = why || (leader ? note + '(' + (lm.verdict || verdict) + ')' : '다시 확인 없이 고칠 것이 끝났다');
      Object.assign(m, { verdict: 'fallback', fallback: { at: now, why: w } });
      st.updateUnit(u.id, { status: 'cancelled', closedAt: now, meta: { ...u.meta, check: m } });
      this.release(st.getUnit(u.id), [fallbackLine(w)], { notify: true }).catch((e) => this.log('check follow ' + e.message));
    }
    st.addEvent(m.childId || null, 'check_done', { unitId: u.id, src: m.src, round: m.round, verdict: m.verdict, ms: now - u.createdAt });
  }
  // 판을 다시 켰을 때 따라 붙은 확인: 앞 확인이나 고칠 것이 이미 끝났으면 그 판정을 따른다
  recoverFollower(u) {
    const st = this.store(); const m = u.meta.check;
    if (m.follow) { const l = st.getUnit(m.follow); if (!l) return this.closeFollower(u, 'fallback', null, '따르던 확인이 없다'); if (l.status !== 'open') { const v = l.meta.check.verdict; if (v === 'fix' && l.meta.check.fixUnit) { st.updateUnit(u.id, { meta: { ...u.meta, check: { ...m, follow: null, followFix: l.meta.check.fixUnit } } }); return this.recoverFollower(st.getUnit(u.id)); } return this.closeFollower(u, v || 'fallback', l); } return; }
    if (m.followFix) { const next = st.checkUnitOf(m.followFix); if (next) { this.refollow(m.followFix, next.id); return this.recoverFollower(st.getUnit(u.id)); } const f = st.getUnit(m.followFix); if (!f || f.status !== 'open') return this.closeFollower(u, 'fallback', null, '다시 확인 없이 고칠 것이 끝났다'); }
  }
  // 돌려보낸 일이 다시 확인 없이 끝났다(실패로 닫음, 워커가 닫힘·끝남, 고치는 동안 검증 봇이 꺼짐): 기다리던 확인을 원래 길로, 봇의 수명을 다시 본다
  onFixEnd(fu, why) {
    if (!fu || fu.origin !== 'check_fix') return;
    for (const u of this.followersOf((m) => m.followFix === fu.id)) this.closeFollower(u, 'fallback', null, why);
    const ws = fu.meta && fu.meta.checkFix && fu.meta.checkFix.ws;
    const s = ws ? this.sessionOfWs(ws) : null;
    if (s && !this.store().openTryOf(s.sessionId) && !this.retiring.has(s.sessionId)) { const st = this.b.summary ? this.b.summary(s).state : null; if (st === 'ready' || st === 'error') this.lifecycle(s).catch((e) => this.log('checker lifecycle ' + e.message)); else this.pendingCheck.add(s.sessionId); }
  }

  // ---------- 레인(lane-work) ----------
  // 레인 바뀜 기록 줄 꼬리(상태 글 대신) | null
  laneNote(u, state, to) {
    if (!u) return null;
    const who = '@' + to;
    if (state === 'fixing' && u.origin === 'check_fix') { const f = (u.meta && u.meta.checkFix) || {}; return '고칠 것 → ' + who + '(확인 ' + f.round + '/' + f.rounds + ')'; }
    const cu = u.status === 'done' ? this.store().checkUnitOf(u.id) : null;
    if (!cu) return null;
    const m = cu.meta.check || {};
    if (state === 'checking') return who + ' 확인 중' + (m.round > 1 ? '(확인 ' + m.round + '/' + m.rounds + ')' : '');
    if (state === 'held') return who + ' 결정 기다림(' + (HELD_TEXT[m.held] || m.held) + ')';
    const after = ['merging', 'reported', 'merged'].includes(state) ? LANE_STATE_TEXT[state] : null;
    if (!after || state === 'merged') return null;
    if (m.go) return who + ' 확인 넘김(' + clip(m.go.why, 120) + ') → ' + after;
    if (m.verdict === 'pass') return who + ' 확인 통과 → ' + after;
    if (m.verdict === 'fallback') return who + ' 확인 못 함 → ' + after;
    return null;
  }
  // 레인 보기 줄의 check 칸 | null
  laneCheck(u, cu) {
    if (u && u.origin === 'check_fix' && u.meta && u.meta.checkFix) return { round: u.meta.checkFix.round, rounds: u.meta.checkFix.rounds };
    const m = cu && cu.meta && cu.meta.check;
    return m ? { round: m.round, rounds: m.rounds } : null;
  }
  // 부모의 atrium items 한 줄에 붙는 확인 상태 | null
  itemCheck(u) {
    if (!u || u.origin === 'check') return null;
    const cu = this.store().checkUnitOf(u.id);
    if (!cu) return null;
    const m = cu.meta.check; const tr = this.store().lastTryOfUnit(cu.id);
    return { unit: cu.id, state: checkState(cu, tr), round: m.round, rounds: m.rounds, bot: cu.to ? this.nameOf(cu.to) : null, held: m.held || null, report: m.report || null, ...(m.why ? { why: m.why } : {}) };
  }

  // ---------- 상태 변화 ----------
  onSession(s, sum) {
    const sid = s.sessionId; const rest = sum.state === 'ready' || sum.state === 'error';
    if (sum.state === 'exited' && this.isChecker(s) && !this.retiring.has(sid)) { this.retire(s, 'exited').catch(() => {}); return; }
    if (this.pendingCheck.has(sid) && rest && !this.store().openTryOf(sid)) { this.pendingCheck.delete(sid); this.lifecycle(s).catch((e) => this.log('checker lifecycle ' + e.message)); }
  }
  // 그 워크스페이스에 돌아올 고칠 것(열린 check_fix 일)
  waitingFix(ws) { return this.store().openFixUnits().some((u) => u.meta && u.meta.checkFix && u.meta.checkFix.ws === ws); }
  async lifecycle(s) {
    const [ws, rec] = this.recOfSession(s.sessionId);
    if (!ws) return null;
    if (this.retiring.has(s.sessionId) || (rec.jobs || 0) >= this.jobs) return this.retire(s, 'jobs');
    if (this.store().queuedUnitsOf(s.sessionId).length) { this.units.pump(s.sessionId); return null; }
    if (this.store().openCheckUnits().some((u) => u.meta.check.ws === ws)) return null;
    if (this.waitingFix(ws)) return null;
    return this.retire(s, 'idle');
  }
  async retire(s, why) {
    const b = this.b; const st = this.store(); const sid = s.sessionId; const br = this.units.branch;
    const [ws, rec] = this.recOfSession(sid);
    this.retiring.add(sid);
    try {
      for (const u of st.queuedUnitsOf(sid)) if (u.origin === 'check') st.updateUnit(u.id, { to: '' });
      this.units.queued.delete(sid);
      if (br && br.byParentKill) br.byParentKill.add(sid);
      if (b.sleeper && b.sleeper.going && b.sleeper.going.has(sid)) await b.sleeper.going.get(sid).catch(() => {});
      if (b.sessions.has(sid)) await b.kill({ session: sid, confirm: true, after: 'archive' }).catch((e) => this.log('checker close ' + s.name + ' failed: ' + (e.code || e.message)));
      if (ws) this.saveRec(ws, { ...rec, sessionId: null, jobs: 0, closedAt: Date.now(), closedWhy: why });
      try { st.addEvent(sid, 'checker_retire', { workspace: ws, why, jobs: rec ? rec.jobs : null }); } catch {}
      this.log('checker ' + (ws || '?') + ' retired ' + s.name + ' (' + why + ')');
    } finally { this.retiring.delete(sid); this.pendingCheck.delete(sid); }
    if (ws) { this.changed(ws); if (st.unassignedCheckUnits().some((u) => u.meta.check.ws === ws && !u.meta.check.follow && !u.meta.check.followFix)) await this.ensure(ws); }
    return { retired: s.name, why };
  }
  // 일 표가 봇의 닫힘을 볼 때(units.onClosed가 줄 선 일을 취소하기 전에): 확인 중이던 일은 원래 길 + 한 줄, 줄 선 일은 새 봇에게
  onClosing(s) {
    if (!this.isChecker(s) || this.retiring.has(s.sessionId)) return;
    const st = this.store(); const [ws, rec] = this.recOfSession(s.sessionId); const now = Date.now();
    const tr = st.openTryOf(s.sessionId);
    const cur = tr ? st.getUnit(tr.unitId) : null;
    if (cur && cur.origin === 'check' && cur.status === 'open') { st.updateTry(tr.id, { endedAt: now, stopReason: 'closed' }); this.fallback(cur, '검증 봇 @' + (shownName(s) || s.name) + '이 확인 중에 닫혔다').catch((e) => this.log('check fallback ' + e.message)); }
    const moved = st.queuedUnitsOf(s.sessionId).filter((u) => u.origin === 'check');
    for (const u of moved) st.updateUnit(u.id, { to: '' });
    if (ws) this.saveRec(ws, { ...rec, sessionId: null, jobs: 0, closedAt: now, closedWhy: 'closed' });
    this.pendingCheck.delete(s.sessionId);
    if (ws && moved.length) { const t = setTimeout(() => this.ensure(ws).catch(() => {}), 0); if (t.unref) t.unref(); }
    if (ws) this.changed(ws);
  }
  // work-units onExited: 봇의 에이전트가 끝나 셸만 남았다(시도는 이미 닫혔다) → 원래 길 + 한 줄
  onExited(s, cu) { return this.fallback(cu, '검증 봇 @' + (shownName(s) || s.name) + '이 확인 중에 끝났다(종료)').catch((e) => this.log('check fallback ' + e.message)); }

  // ---------- 판 API ----------
  status(ws = null) {
    const st = this.store();
    const open = st.openCheckUnits();
    const bots = Object.values(this.recs()).filter((r) => r && (!ws || r.ws === ws)).map((r) => {
      const s = r.sessionId ? this.b.sessions.get(r.sessionId) : null;
      if (!s || s.closedAt) return null;
      const jobs = open.filter((u) => u.to === s.sessionId).map((u) => ({ unitId: u.id, child: u.meta.check.child, round: u.meta.check.round, state: st.lastTryOfUnit(u.id) ? 'checking' : 'queued' }));
      return { workspace: r.ws, name: shownName(s) || s.name, sessionId: s.sessionId, jobs, closed: r.jobs || 0 };
    }).filter(Boolean);
    const p = this.meta(META_PROBLEM);
    const problem = p && p.at && (!ws || p.workspace === ws) ? p : null;
    for (const x of bots) x.problem = problem && problem.workspace === x.workspace ? problem : null;
    const queued = open.filter((u) => !u.to && (!ws || u.meta.check.ws === ws)).map((u) => ({ unitId: u.id, workspace: u.meta.check.ws, child: u.meta.check.child, round: u.meta.check.round, state: 'queued' }));
    return { bots, queued, problem };
  }
  configs() {
    return this.store().workspaces().filter((w) => w.root && fs.existsSync(w.root)).map((w) => {
      const r = readCheckConfig(w.root);
      return { workspace: w.key, name: this.wsName(w.key), root: slash(w.root), config: r.config, source: r.source, problems: r.problems };
    });
  }
  setConfig(ws, patch) {
    const root = this.wsRoot(ws);
    const r = writeCheckConfig(root, patch || {});
    try { this.store().addEvent(null, 'checker_config', { workspace: ws, config: r.config }); } catch {}
    this.changed(ws);
    return { workspace: ws, name: this.wsName(ws), root: slash(root), config: r.config, source: r.source, problems: r.problems };
  }
}

// 판 API(창·휴대폰·사람의 atrium call). 설정 값은 settings.set(checkerLauncher, checkerKind, checkerModel, checkerEffort, checkerPermission)
export function checkerHandlers(b) {
  const c = () => { if (!b.checker) throw apiError('checker_off', '검증 봇 기능이 없다'); return b.checker; };
  const wsOf = async (p, required) => { if (!(p && p.workspace) && !required) return null; return (await b.resolveWorkspace(p && p.workspace)).key; };
  return {
    'checker.status': async (p = {}) => c().status(await wsOf(p, false)),
    'checker.configs': () => c().configs(),
    'checker.config.set': async (p = {}) => c().setConfig(await wsOf(p, true), (p && p.patch) || {}),
  };
}
