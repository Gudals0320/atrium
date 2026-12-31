// 세션 되찾기(ARCH 4절 J1·J2·J4, P7): 터미널 서버가 다시 뜬 뒤 판 세션 되살리기, 닫힌 세션 다시 열기, 판 밖 대화를 판으로 이어 가기.
// backend.mjs에는 이 파일을 부르는 몇 줄만 둔다(attachRecall, resync의 두 곳, closeSession의 닫힌 까닭). 대화 기록 색인과 묶임 판정은 convos.mjs다.
// 판은 대화 ID를 새로 만들지 않는다. 판 밖 대화와 닫힌 claude는 늘 그 대화 ID로 이어 간다(`claude --resume <ID>`). 갈라 열기(--fork-session)는 쓰지 않는다.
// P10: 보관(판정은 archive.mjs). 보관된 것은 recall.list에서 빠지고 보관함(archive.list)에만 보인다. 손으로 보관한 대화는 파일이 바뀌어도 다시 읽지 않는다.
//   리포 스스로 찾기(discover): 기간 안의 터미널(cli) 대화가 있는 리포를 빈 워크스페이스로 연다. 사람이 닫은 워크스페이스는 기억해 다시 열지 않는다(meta autoOpenDeclined).
// P133: Codex 대화(cfg.codexConvoHome의 rollout)도 같은 색인(convo_index.harness = 'codex')에 넣어 같은 자리·같은 규칙으로 보인다. 묶임은 codex-convos.mjs,
//   판으로 열기는 판의 Codex 이어 가기 줄(`codex resume <ID>`, P115)로 새 판 세션을 띄운다. Codex 앱 대화는 열지 않고 갈라 열기(`codex fork <ID>`)만 한다.
// P13: 판 밖 대화를 캔버스에 읽기 전용 대화 노드로 올린다(리포 영역마다 최근 순 격자, 워크트리 블록, 상한 CONVO_CAP). 대화끼리의 띄움 관계(spawns.mjs)는 선과 "띄운 곳" 글로,
//   하위 에이전트는 수로 보인다. 폴더가 없어졌거나 이 앱의 시험 폴더인 대화는 missed로 따로 모아(missed.mjs) 캔버스와 사이드바 기본 목록에서 빼고, 한꺼번에 휴지통으로 지운다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { workspaceOf } from './git.mjs';
import { writeSessionSettings, buildStartArgs, buildResumeArgs, buildResumeArgv, predictTrust, transcriptPathFor, slash } from './launch.mjs';
import { usesRelay } from './auth-relay.mjs'; // P359
import { legacyFlavorLauncher } from './launcher-migrate.mjs'; // P115: P25 세션(flavor만 남음)의 연결
import { newRuntime } from './state.mjs';
import { canvasItems, slotFor, settleRegions, regions as areaRegions } from './canvas-ops.mjs';
import { areaKey, parseArea, worktreeOfPath } from './worktree-areas.mjs'; // P27: 워크트리 영역
import { claudeWtDirName, claudeWtName } from './worktree-names.mjs'; // P337
import { NEW_NODE as NODE, NEW_NODE_STEP, OLD_DEFAULT, DEFAULT_ASPECT, SIZE_STEPS, overlaps, regionRect, regionsOf, slotInRegion } from './canvas.mjs'; // P73: 새 노드는 16:9 가로 보통
import { pathKey, normPath, workspaceNames } from './workspaces.mjs';
import { clip } from './text.mjs';
import { archiveState, isOld, discoverable, itemKey, DISCOVER_DAYS, OLD_DAYS } from './archive.mjs';
import { CONVO_PARSER, listTranscriptFiles, readTranscriptSummary, readLiveSessions, readDesktopSessions, claudeProcesses, parseClaudeCmdlines, bindingOf, inWorkspace, convoView, readSpawns, mergeSpawns, countSubagents, listSubagents, branchName } from './convos.mjs';
import { matchSpawns } from './spawns.mjs';
import { CODEX_HARNESS, CODEX_PARSER, listCodexFiles, readCodexSummary, readCodexTitles, readCodexLocks, parseCodexCmdlines, codexBindingOf, indexCodexRollouts, codexRolloutName } from './codex-convos.mjs'; // P133: 판 밖 Codex 대화
import { classifyConvo, testDirKind, trashPlan, trashPaths, removeEmptyProjectDirs, planPaths, REFUSE_LABEL } from './missed.mjs';
import { findCodexRollout, refreshModel, resumeModel } from './model-now.mjs'; // P174: 판이 끈 Codex 세션의 rollout
import { CONVO_CAP, placeCards, boardSpawnDup } from './convo-canvas.mjs';
import { m, keyed } from './msg.mjs'; // P16: 화면 글 열쇠
import { boardLang } from './notice-lang.mjs'; // P420: 창·CLI 글(닫힌 까닭, 띄운 곳, 오류)은 판 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/sessions.mjs';
import { takenNames, keepLabel, findSession } from './session-label.mjs'; // P66
import { startOpt, keysOpt, paneKeysOpt } from './launchers.mjs'; // P97: 실행 명령. P444: 넣을 키
import { resumeCwdOf, tellSession } from './home-wt.mjs'; // P412: 제 워크트리에서 다시 열기
import { adapterOf, harnessResumable, codexSessionOf } from './harness.mjs'; // P115: Claude Code 밖 하네스의 이어 가기
import { SDK_BILLING } from './sdk-session.mjs'; // P360: SDK 세션 다시 열기
import { restoreRelations } from './revive.mjs'; // P360: 다시 연 세션의 계보 부모·선 되찾기
import { sessionLangOf } from './lang.mjs'; // P418: 다시 여는 세션의 언어
import { sessionMachine, remoteWorkspace } from './remote/machines.mjs'; // P455: 닫힌 원격 세션 되살리기
import { machineReachable, machineOfflineError, createRemotePane } from './remote/remote-wake.mjs'; // P455
import { inGoneWorktree } from './wt-leftovers.mjs'; // 판이 지운 워크트리 자리는 스스로 열지 않는다
import { runJob } from './loop-watch.mjs';
import { keepChannel } from './session-channel.mjs'; // ★는 다시 열어도 남는다(자리가 없으면 끈다)
// P418: 되살리기(옛 행)는 그 세션이 띄울 때 받은 언어(값 없는 판 세션은 ko), 새로 여는 대화는 판 언어
const recallLang = (b, row) => { const board = typeof b.boardLang === 'function' ? b.boardLang() : 'en'; return row ? sessionLangOf(row, board) : board; };

const SHELL = 'shell';
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
const BINDING_MS = 5000; // 세션 파일과 데스크톱 앱 목록을 다시 읽는 간격(파일 몇 개, 1ms 안팎)
const PROCS_MS = 30000; // claude 프로세스 명령줄(PowerShell 한 번)
const LIST_LIMIT = 300; // 워크스페이스 하나에 돌려줄 닫힌 세션·판 밖 대화 수(마지막 활동 순)
const WS_TTL_MS = 10 * 60 * 1000; // 대화 cwd → 워크스페이스 키 풀이를 이만큼 기억한다(git 한 번 약 30ms)
const SPAWN_DAYS = 30; // P13: 띄움 줄은 마지막 활동이 이 안인 대화만 읽는다(그보다 오래된 부모는 캔버스에 오를 자식이 없다)
const MISSED_TITLE_MAX = 300; // P13: missed 목록에서 제목을 그때그때 읽는 수(판 기록에 남기지 않는다)
const fmtBytes = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(1)}GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((n || 0) / 1024))}KB`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
// P133: 색인 줄·파일 하나의 요약(종류마다 읽는 법이 다르다)
const summaryOf = (f, o = {}) => (f.harness === CODEX_HARNESS ? readCodexSummary(f.path, o) : readTranscriptSummary(f.path, o));
// Codex가 남긴 대화 이름(session_index.jsonl의 thread_name)이 있으면 제목으로
function codexTitle(sum, name) { if (sum && name) { sum.title = name; sum.titleSource = 'codex'; } return sum; }

const T = makeT(TEXTS, 'sessions');
// 판 언어 글(창 오류 message). keyed(…) 안에서 T(boardLang(b), '…')를 쓰면 창 시험(p16-i18n)이 그 사전 열쇠를 창 열쇠로 읽는다
const BT = (b, key, vars) => T(boardLang(b), key, vars);
// 닫힌 까닭을 사람이 읽는 말로(사이드바). 'not resumed after herdr restart'는 P129 옛 까닭(업데이트 전 기록)
const CLOSE_REASONS = ['killed', 'pane gone', 'pane exited', 'pane closed outside board', 'workspace closed outside board', 'not resumed after terminal restart', 'not resumed after herdr restart'];
export const closeReasonLabel = (reason, lang) => (CLOSE_REASONS.includes(reason) ? T(lang, `closeReason.${reason}`) : null);
// 한국어 표(옛 이름 그대로 둔다). 판 언어에 따른 글은 closeReasonLabel
export const CLOSE_REASON = Object.fromEntries(CLOSE_REASONS.map((r) => [r, closeReasonLabel(r, 'ko')]));
// 대화 폴더를 모를 때 missed 묶음 이름(판 언어). 지우기 요청의 folder로 돌아오면 어느 언어의 이름이든 같은 묶음으로 본다
const NO_FOLDER_LABELS = ['en', 'ko'].map((l) => T(l, 'recall.noFolderGroup'));
// 세션(열린 것이나 닫힌 행)의 Claude Code 대화 ID. 판이 띄운 claude는 세션 ID 그대로, 판에 올린 claude는 터미널이 아는 대화 ID
export function convOf(row) {
  if ((row.kind || 'claude') !== 'claude') return null;
  const rt = row.rt || row.runtime || {};
  if ((row.origin || 'board') === 'board') return String(row.sessionId).toLowerCase();
  const id = rt.claudeSessionId || (rt.term && rt.term.agentSessionId);
  return id ? String(id).toLowerCase() : null;
}

// P174: 판이 띄운 Codex 세션(열린 것이나 닫힌 행)의 대화 ID(이어 갈 ID, 터미널이 아는 ID)
export function codexConvOf(row) {
  if (row.kind !== CODEX_HARNESS) return null;
  const rt = row.rt || row.runtime || {};
  const id = (row.harnessPlan || {}).harnessSessionId || (rt.term && rt.term.agentSessionId);
  return id ? String(id).toLowerCase() : null;
}

export function attachRecall(b, opts = {}) { const r = new Recall(b, opts); if (opts.timers !== false) r.start(); return r; }

// 설정이 없는 판(단위 시험의 가짜 백엔드)은 저절로 보관과 리포 스스로 찾기를 끈 것으로 본다. 실제 백엔드는 늘 features.settings가 있다
const NO_SETTINGS = { archiveDays: 0, autoOpenRepos: false };
// 리포 스스로 찾기가 열지 않는 폴더: 홈 폴더, 드라이브 루트, 임시 폴더 아래(그 아래 모든 대화가 한 워크스페이스로 묶인다)
export function skipDiscoverDir(dir, { home = os.homedir(), tmp = os.tmpdir(), extra = [] } = {}) {
  const k = pathKey(dir);
  if (!k || /^[a-z]:\/?$/.test(k) || k === '/') return true;
  if (k === pathKey(home)) return true;
  return [tmp, ...extra].filter(Boolean).some((d) => k === pathKey(d) || k.startsWith(pathKey(d) + '/'));
}

// P455: 되살리는 원격 세션의 워크스페이스. 닫힐 때의 키가 판에 있으면 그 상자(원격 하위를 부모 상자에 둔 경우 이 PC 키일 수 있다), 없으면 원격 폴더 키
function remoteWsOf(b, machine, cwd, key) {
  if (key) { try { const w = b.store.getWorkspace(key); if (w) return { key: w.key, kind: w.kind || 'folder', root: w.root || w.key }; } catch {} }
  return remoteWorkspace(machine, cwd);
}

export class Recall {
  constructor(b, { resolveCwd = workspaceOf, readProcs = claudeProcesses, settings = null, skipDir = null, trash = trashPaths } = {}) {
    this.trash = trash; // P13: 휴지통으로 보내기(단위 시험은 가짜를 넣는다)
    this.b = b; this.cfg = b.cfg; this.store = b.store;
    this.resolveCwd = resolveCwd; this.readProcs = readProcs;
    this.skipDir = skipDir || ((d) => skipDiscoverDir(d, { extra: [b.cfg.dataDir].filter(Boolean) }) || !!this.testDir(d)); // P13: 시험 폴더도 열지 않는다(missed)
    this.settings = settings || (() => (b.features && b.features.settings ? b.features.settings.get() : NO_SETTINGS));
    this.wsCache = new Map(); // pathKey(cwd) → { ws, at }
    this.desktopCache = new Map();
    this.live = new Map(); this.procs = new Map(); this.desktop = new Map();
    this.codexLocks = new Set(); this.codexTitleCache = {}; // P133
    this.views = new Map(); // workspaceKey → { closed, convos, digest }
    this.lastScan = null;
    this.timers = [];
    this.handlers = {
      'recall.list': (p) => this.list(p),
      'recall.closed': (p) => this.closedList(p),
      'recall.reopen': (p) => this.reopen(p),
      'recall.dismiss': (p) => this.dismiss(p),
      'convo.list': (p) => this.convoList(p),
      'convo.open': (p) => this.openConvo(p),
      'convo.binding': (p) => this.bindingCheck(p),
      'convo.scan': () => this.scan({ wait: true }).then(() => this.lastScan),
      'archive.list': (p) => this.archiveList(p),
      'archive.add': (p) => this.archiveAdd(p),
      'archive.restore': (p) => this.archiveRestore(p),
      'archive.old': (p) => this.archiveOld(p),
      'convo.discover': () => this.discover().then((opened) => ({ opened: opened.map((w) => ({ key: w.key, root: w.root })) })),
      // P13
      'convo.nodes': () => this.canvasView(),
      'convo.move': (p) => this.moveConvo(p),
      'convo.subagents': (p) => this.subagents(p),
      'convo.classify': () => this.classifyCounts(),
      'missed.list': (p) => this.missedList(p),
      'missed.delete': (p) => this.missedDelete(p),
    };
    this.canvas = { nodes: [], edges: [], digest: '' }; // P13: 캔버스의 대화 노드와 띄움 선(changeOnce가 만든다)
    this.titleCache = new Map(); // P13: missed 목록의 제목(경로|수정 시각 → 제목). 판 기록에는 남기지 않는다
    if (this.store.getMeta('convoParser') !== CONVO_PARSER) { this.store.clearConvos(); this.store.setMeta('convoParser', CONVO_PARSER); }
    if (this.store.getMeta('codexParser') !== CODEX_PARSER) { this.store.clearConvos('codex'); this.store.setMeta('codexParser', CODEX_PARSER); } // P133
    b.bus.on('closed', () => this.changed());
    b.bus.on('workspace', () => { if (this.scanning) this._rescan = true; else this.scan().catch(() => {}); });
    // P10: 사람이 닫은 워크스페이스는 기억해 다시 저절로 열지 않는다. 사람이 다시 열면 잊는다
    b.bus.on('workspace_closed', (key) => this.decline(key, true));
    b.bus.on('workspace_opened', (key) => { this.decline(key, false); this.store.setWorkspaceAuto(key, false); });
  }
  decline(key, on) {
    const set = new Set(this.store.getMeta('autoOpenDeclined') || []);
    if (on) set.add(key); else set.delete(key);
    this.store.setMeta('autoOpenDeclined', [...set]);
  }
  archiveDays() { const d = Number(this.settings().archiveDays); return Number.isFinite(d) && d > 0 ? d : 0; }
  // P13: 이 앱의 시험 폴더인가(missed.mjs testDirKind). 설정 값이 없는 가짜 백엔드(단위 시험)는 시험 폴더 규칙을 끈다
  testDir(cwd) { const c = this.cfg; return testDirKind(cwd, { codeRoots: c.codeRoots || [], tmp: c.tmpDir || null, prefix: c.testPrefix ?? null }); }
  // 대화 하나(색인 줄)가 지금 보관인가. 지금 다른 곳에서 열려 있는 대화는 저절로 보관하지 않는다
  convoArchive(c, marks = this.store.archiveMarks(), bind = null) {
    const mark = marks.get(itemKey('convo', c.convId)) || null;
    const st = archiveState({ lastAt: c.lastAt || c.mtime, mark, days: this.archiveDays() });
    if (st.why === 'auto' && bind && bind.open) return { archived: false, why: null, since: null };
    return st;
  }
  start() {
    this.refreshBindings();
    this.timers.push(setTimeout(() => this.scan().catch((e) => this.b.log('convo scan error', e.stack)), 300));
    this.timers.push(setInterval(() => runJob('timer conversation scan', () => this.scan()).catch((e) => this.b.log('convo scan error', e.stack)), this.cfg.convoScanMs));
    this.timers.push(setInterval(() => runJob('timer conversation bindings', () => { this.refreshBindings(); this.changed(); }), BINDING_MS));
    this.timers.push(setInterval(() => this.refreshProcs().then(() => this.changed()).catch(() => {}), PROCS_MS));
  }
  stop() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } this.timers = []; }

  // ---------- 묶임 출처 ----------
  refreshBindings() {
    this.live = readLiveSessions(this.cfg.claudeSessionsDir);
    this.desktop = readDesktopSessions(this.cfg.desktopSessionsDir, this.desktopCache);
    this.codexLocks = readCodexLocks(this.cfg.codexConvoHome); // P133: 잠금 파일 몇 개(1ms 안팎)
    this.learnCodexIds();
  }
  // P133: 판이 띄운 Codex 세션(새로 띄움, 갈라 열기)은 뜬 뒤에야 대화 ID를 안다. 그 폴더에서 띄운 뒤 생긴 rollout을 찾아 판 기록(harnessPlan)에 남긴다.
  // 그래야 판 밖 대화 목록에서 빠지고 이어 가기도 그 ID로 한다. 갈라 연 세션은 원본을 갈라 연 rollout(forked_from_id)만, 새로 띄운 세션은 갈라 연 것이 아닌 것만 본다.
  // 다른 판 세션이 가진 ID는 뺀다. 세션마다 10초에 한 번(오늘·어제 폴더의 rollout 머리만 읽는다). Codex 첫 지시 전에는 rollout이 없어 다음에 다시 본다
  learnCodexIds({ now = Date.now() } = {}) {
    const home = this.cfg.codexConvoHome;
    if (!home || !this.b.sessions) return 0;
    const todo = [...this.b.sessions.values()].filter((s) => s.kind === CODEX_HARNESS && s.harnessPlan && !s.harnessPlan.harnessSessionId && s.cwd);
    if (!todo.length) return 0;
    this.codexLearnAt ||= new Map();
    const claimed = [...this.store.boardConversations()].filter(([, v]) => v.kind === CODEX_HARNESS).map(([id]) => id);
    let n = 0;
    for (const s of todo) {
      if (now - (this.codexLearnAt.get(s.sessionId) || 0) < 10000) continue;
      this.codexLearnAt.set(s.sessionId, now);
      const plan = s.harnessPlan;
      const id = codexSessionOf({ cwd: s.cwd, since: plan.firstLaunchedAt || plan.launchedAt || s.createdAt || 0, home, now, bornOnly: true, forkedFrom: plan.forkFrom || null, exclude: [...claimed, ...(plan.forkFrom ? [plan.forkFrom] : [])] });
      if (!id) continue;
      s.harnessPlan = { ...plan, harnessSessionId: id.toLowerCase() };
      this.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan });
      this.store.addEvent(s.sessionId, 'codex_session_learned', { harnessSessionId: id.toLowerCase(), forkFrom: plan.forkFrom || null });
      claimed.push(id.toLowerCase()); n++;
    }
    return n;
  }
  // 명령줄의 대화 ID. P133: claude와 codex 줄을 한 지도에(대화 ID가 겹치지 않는다)
  async refreshProcs() { const rows = await this.readProcs(); if (rows) this.procs = new Map([...parseClaudeCmdlines(rows), ...parseCodexCmdlines(rows)]); return this.procs; }
  // strict: 판 밖 대화(약한 신호까지 본다). 판이 아는 대화는 강한 신호(세션 파일, 명령줄, 데스크톱 앱)만 본다. 판이 띄운 claude가 막 끝난 대화가 "방금 기록됨"으로 막히지 않게
  bindingFor(convId, row, { strict = true } = {}) {
    const bind = row && row.harness === CODEX_HARNESS ? codexBindingOf({ convId, entrypoints: row.entrypoints, mtime: row.mtime, locks: this.codexLocks, procs: this.procs }) : bindingOf({ convId, entrypoints: row ? row.entrypoints : [], mtime: row ? row.mtime : 0, live: this.live, procs: this.procs, desktop: this.desktop });
    if (!strict && bind.bound && !bind.sure) return { bound: false };
    return bind;
  }

  // ---------- 대화 기록 색인(J3) ----------
  async resolveWs(cwd) {
    if (!cwd) return null;
    const k = pathKey(cwd);
    const c = this.wsCache.get(k);
    if (c && Date.now() - c.at < WS_TTL_MS) return c.ws;
    const ws = fs.existsSync(cwd) ? await this.resolveCwd(cwd).catch(() => null) : { key: k, kind: 'folder', root: normPath(cwd), gone: true };
    this.wsCache.set(k, { ws, at: Date.now() });
    return ws;
  }
  // P27: 워크트리가 새로 생기면 그 폴더의 대화가 "폴더 없음"으로 기억돼 있을 수 있다(대화 기록이 폴더보다 먼저 읽혔다). 없던 폴더의 풀이만 잊는다
  // 그 대화는 글 없이 색인돼 있으므로(missed였다) 바로 다시 훑어 글을 채운다(훑기 끝에 대화 노드도 다시 놓는다)
  onWorktreesChanged() {
    for (const [k, v] of this.wsCache) if (v.ws && v.ws.gone) this.wsCache.delete(k);
    if (this.scanning) this._rescan = true; else this.scan().catch(() => {});
  }
  // 여러 폴더를 한 번에(git 8개씩 함께). 백엔드를 다시 띄운 뒤 첫 훑기에서 폴더 수십 개를 하나씩 풀면 몇 초 걸린다
  async resolveMany(cwds) {
    const todo = [...new Set(cwds.filter(Boolean))].filter((c) => { const x = this.wsCache.get(pathKey(c)); return !x || Date.now() - x.at >= WS_TTL_MS; });
    for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map((c) => this.resolveWs(c)));
  }
  matchWorkspace(cwd, resolved, open = this.store.workspaces()) { return open.find((w) => inWorkspace(w, cwd, resolved)) || null; }

  // 대화 기록 폴더를 훑는다. 바뀐 파일만 머리와 꼬리를 읽는다. 글(제목, 지시, 답)은 열린 워크스페이스의 대화만 저장한다(다른 대화의 글을 판 기록에 옮기지 않는다)
  scan({ wait = false } = {}) {
    if (this.scanning) return wait ? this.scanning : Promise.resolve(this.lastScan);
    this.scanning = this._scan().finally(() => { this.scanning = null; if (this._rescan) { this._rescan = false; this.scan().catch(() => {}); } });
    return this.scanning;
  }
  async _scan() {
    const t0 = Date.now();
    const files = [...(await listTranscriptFiles(this.cfg.convoRoots)), ...(await listCodexFiles(this.cfg.codexConvoHome))]; // P133: Codex 대화도
    const codexTitles = this.cfg.codexConvoHome ? readCodexTitles(this.cfg.codexConvoHome, this.codexTitleCache) : new Map();
    const known = new Map(this.store.convoIndex().map((c) => [c.path, c]));
    const open = this.store.workspaces();
    const marks = this.store.archiveMarks();
    let read = 0, failed = 0, skipped = 0;
    const want = [];
    for (let i = 0; i < files.length; i += 32) {
      const part = files.slice(i, i + 32);
      const stats = await Promise.all(part.map((f) => fs.promises.stat(f.path).catch(() => null)));
      part.forEach((f, j) => { if (stats[j]) want.push({ ...f, size: stats[j].size, mtime: Math.round(stats[j].mtimeMs) }); });
    }
    await this.resolveMany([...known.values()].map((k) => k.cwd));
    const todo = [], touched = [];
    for (const f of want) {
      const k = known.get(f.path);
      if (k && k.size === f.size && k.mtime === f.mtime) {
        if (k.hasText || !k.cwd) continue;
        // 글 없이 둔 대화가 이제 열린 워크스페이스에 들면 다시 읽어 글을 채운다. 보관된 대화는 채우지 않는다(보관함을 열 때 그 리포 것만, P10)
        if (this.convoArchive(k, marks).archived) { skipped++; continue; }
        const ws = await this.resolveWs(k.cwd);
        if (this.matchWorkspace(k.cwd, ws, open)) todo.push(f);
        continue;
      }
      // 손으로 보관한 대화는 파일이 바뀌어도 머리·꼬리를 다시 읽지 않고 크기와 시각만 고친다(P10)
      if (k && k.cwd) { const m = marks.get(itemKey('convo', k.convId)); if (m && m.archivedAt) { touched.push(f); skipped++; continue; } }
      todo.push(f);
    }
    const rows = [];
    for (let i = 0; i < todo.length; i += 8) {
      const part = todo.slice(i, i + 8);
      const sums = await Promise.all(part.map((f) => summaryOf(f, { size: f.size, mtime: f.mtime }).catch(() => null)));
      const subs = await Promise.all(part.map((f) => (f.harness === CODEX_HARNESS ? 0 : countSubagents(f.path)))); // P13
      await this.resolveMany(sums.map((x) => x && x.cwd));
      for (let j = 0; j < part.length; j++) {
        const f = part[j], sum = sums[j];
        if (!sum) { failed++; continue; }
        read++;
        const ws = await this.resolveWs(sum.cwd);
        const text = !!(sum.cwd && this.matchWorkspace(sum.cwd, ws, open));
        const k = known.get(f.path);
        // P13: 띄움 줄은 이어 읽는다(파일이 줄었으면 처음부터 다시). 글이 아니라 시각·이름·해시만 둔다
        const keep = k && f.size >= k.size ? { spawns: k.spawns, spawnOff: k.spawnOff } : { spawns: [], spawnOff: 0 };
        if (f.harness === CODEX_HARNESS) codexTitle(sum, codexTitles.get(f.convId));
        rows.push({ path: f.path, convId: f.convId, harness: f.harness || 'claude', size: f.size, mtime: f.mtime, cwd: sum.cwd, branch: sum.branch, entrypoints: sum.entrypoints, prompts: sum.prompts, answers: sum.answers, firstAt: sum.firstAt, lastAt: sum.lastAt,
          hasText: text, title: text ? sum.title : null, titleSource: text ? sum.titleSource : null, firstPrompt: text ? sum.firstPrompt : null, lastPrompt: text ? sum.lastPrompt : null, lastAnswer: text ? sum.lastAnswer : null, scannedAt: Date.now(),
          startAt: sum.startAt, promptKey: sum.promptKey, subagents: subs[j], ...keep });
      }
    }
    const gone = [...known.keys()].filter((p) => !want.some((f) => f.path === p));
    if (rows.length || gone.length || touched.length) this.store.tx(() => { for (const r of rows) this.store.putConvo(r); for (const f of touched) this.store.touchConvo(f.path, f.size, f.mtime); this.store.dropConvos(gone); });
    const opened = await this.discover().catch((e) => { this.b.log('discover error', e.stack); return []; });
    this.lastScan = { at: Date.now(), ms: Date.now() - t0, files: want.length, read, failed, skipped, dropped: gone.length, roots: this.cfg.convoRoots.length, opened: opened.map((w) => w.key) };
    if (opened.length) this._rescan = true; // 새로 연 리포의 대화 글을 바로 채운다
    await this.changed({ force: true });
    // P13: 띄움 줄(늘어난 부분만). 목록을 먼저 보인 뒤 읽고, 읽은 것이 있으면 관계를 다시 그린다
    const sp = await this.scanSpawns(want).catch((e) => { this.b.log('spawn scan error', e.stack); return null; });
    if (sp) { this.lastScan.spawns = sp; if (sp.read) await this.changed(); }
    return this.lastScan;
  }
  // P13: 바뀐 대화 기록의 띄움 줄을 읽은 바이트 위치부터 끝까지 읽는다. 마지막 활동이 SPAWN_DAYS 안인 것만(처음 훑기를 가볍게)
  async scanSpawns(files) {
    const t0 = Date.now();
    const idx = new Map(this.store.convoIndex().map((c) => [c.path, c]));
    const since = Date.now() - SPAWN_DAYS * 86400000;
    const todo = files.filter((f) => { const c = idx.get(f.path); return c && f.harness !== CODEX_HARNESS && f.mtime >= since && (c.spawnOff || 0) !== f.size; }); // P133: Codex 대화에는 띄움 줄이 없다
    let read = 0, bytes = 0, found = 0;
    for (let i = 0; i < todo.length; i += 4) {
      const part = todo.slice(i, i + 4);
      const got = await Promise.all(part.map((f) => { const c = idx.get(f.path); const from = (c.spawnOff || 0) <= f.size ? c.spawnOff || 0 : 0; return readSpawns(f.path, { from, size: f.size }).then((r) => ({ f, c, from, r })).catch(() => null); }));
      this.store.tx(() => {
        for (const g of got) {
          if (!g) continue;
          read++; bytes += g.r.off - g.from; found += g.r.spawns.length;
          this.store.setConvoSpawns(g.f.path, g.from ? mergeSpawns(g.c.spawns, g.r.spawns) : mergeSpawns([], g.r.spawns), g.r.off);
        }
      });
    }
    return { files: todo.length, read, bytes, found, ms: Date.now() - t0 };
  }
  // 보관된 대화의 글을 채운다(보관함에서 그 리포를 볼 때). 열린 워크스페이스의 것만
  async fillText(rows) {
    const open = this.store.workspaces();
    let n = 0;
    for (let i = 0; i < rows.length; i += 8) {
      const part = rows.slice(i, i + 8);
      const sums = await Promise.all(part.map((c) => summaryOf(c).catch(() => null)));
      for (let j = 0; j < part.length; j++) {
        const c = part[j], sum = sums[j];
        if (!sum || !sum.cwd) continue;
        if (c.harness === CODEX_HARNESS && this.cfg.codexConvoHome) codexTitle(sum, readCodexTitles(this.cfg.codexConvoHome, this.codexTitleCache).get(c.convId));
        const ws = await this.resolveWs(sum.cwd);
        if (!this.matchWorkspace(sum.cwd, ws, open)) continue;
        this.store.putConvo({ ...c, cwd: sum.cwd, branch: sum.branch, entrypoints: sum.entrypoints, prompts: sum.prompts, answers: sum.answers, firstAt: sum.firstAt, lastAt: Math.max(sum.lastAt || 0, c.lastAt || 0) || null, hasText: true, title: sum.title, titleSource: sum.titleSource, firstPrompt: sum.firstPrompt, lastPrompt: sum.lastPrompt, lastAnswer: sum.lastAnswer, scannedAt: Date.now() });
        n++;
      }
    }
    return n;
  }

  // ---------- 리포 스스로 찾기(P10) ----------
  // 기간 안에 활동한 터미널(cli) 출처 대화의 리포 중 열려 있지 않은 것을 빈 워크스페이스로 연다(노드는 띄우지 않는다).
  // 데스크톱 앱 출처만 있는 리포, 사람이 닫은 워크스페이스, 없어진 폴더, 홈·드라이브 루트·임시 폴더는 열지 않는다
  async discover() {
    const set = this.settings();
    if (!set.autoOpenRepos || !this.b.ensureWorkspace) return [];
    const declined = new Set(this.store.getMeta('autoOpenDeclined') || []);
    const marks = this.store.archiveMarks();
    const days = this.archiveDays() || DISCOVER_DAYS;
    const now = Date.now();
    const open = [...this.store.workspaces()];
    const rows = this.store.convoIndex().filter((c) => c.cwd && discoverable({ entrypoints: c.entrypoints, prompts: c.prompts, lastAt: c.lastAt || c.mtime, mark: marks.get(itemKey('convo', c.convId)), now, days }));
    rows.sort((a, b) => pathKey(a.cwd).length - pathKey(b.cwd).length); // 위 폴더부터(폴더 워크스페이스가 아래 폴더의 대화를 담는다)
    await this.resolveMany(rows.map((c) => c.cwd));
    const opened = [];
    for (const c of rows) {
      if (this.skipDir(c.cwd)) continue;
      if (inGoneWorktree(this.store, c.cwd)) continue; // 판이 지운 워크트리 자리(남은 폴더가 있어도, wt-leftovers.mjs)
      const ws = await this.resolveWs(c.cwd);
      if (!ws || ws.gone || !ws.key || this.skipDir(ws.root)) continue;
      if (declined.has(ws.key) || this.matchWorkspace(c.cwd, ws, open)) continue;
      if (!fs.existsSync(ws.root)) continue;
      this.b.ensureWorkspace({ ...ws, auto: true }, 'auto discover');
      this.store.setWorkspaceAuto(ws.key, true);
      const w = this.store.getWorkspace(ws.key);
      if (!w) continue;
      open.push(w); opened.push(w);
      this.store.addEvent(null, 'workspace_auto_opened', { key: ws.key, kind: ws.kind, root: ws.root });
      this.b.log(`auto opened workspace ${ws.root}`);
    }
    if (opened.length && this.b.broadcastWorkspaces) this.b.broadcastWorkspaces();
    return opened;
  }

  // ---------- 목록(J2·J3) ----------
  closedView(row, names) {
    const rt = row.runtime || {};
    const conv = convOf(row);
    const idx = conv ? this.store.getConvoById(conv) : null;
    const bind = conv ? this.bindingFor(conv, idx, { strict: false }) : { bound: false };
    return {
      sessionId: row.sessionId, name: row.label || row.name, address: row.name, label: row.label || null, kind: row.kind, flavor: row.flavor || null, origin: row.origin, cwd: row.cwd, workspaceKey: row.workspaceKey, closedAt: row.closedAt, createdAt: row.createdAt,
      reason: row.reason, reasonLabel: closeReasonLabel(row.reason, boardLang(this.b)) || row.reason || null,
      lastPrompt: clip(rt.lastPrompt, 300), lastAnswer: clip(rt.lastAnswer, 300), lastActivityAt: Math.max(rt.lastActivityAt || 0, row.closedAt || 0) || null,
      convId: conv, hasTranscript: !!idx, binding: bind, canReopen: !bind.bound, nameFree: !names.has(row.name),
    };
  }
  closedArchive(row, marks, view) {
    const mark = marks.get(itemKey('session', row.sessionId)) || null;
    return archiveState({ lastAt: view.lastActivityAt || row.closedAt, mark, days: this.archiveDays() });
  }
  convoRowView(c, ws, w) {
    const worktree = !!(ws && ws.kind === 'repo' && !pathKey(c.cwd).startsWith(pathKey(ws.root)));
    const view = convoView({ ...c, worktree, branch: ws && ws.kind === 'repo' ? c.branch : null }, { binding: this.bindingFor(c.convId, c), root: w.root });
    if (worktree && !view.folder) view.folder = normPath(c.cwd).split('/').pop();
    view.harness = c.harness || 'claude'; // P133: 종류 표시
    if (view.harness === CODEX_HARNESS) view.canFork = !!(view.binding.bound && view.binding.where === 'desktop'); // Codex 앱 대화는 갈라 열기만
    return view;
  }
  // 워크스페이스마다 기본 목록(보관되지 않은 닫힌 세션과 판 밖 대화)과 보관된 수. archived: true면 보관된 것만 모은다(보관함). only: 워크스페이스 하나만
  async compute({ archived = false, only = null } = {}) {
    this.refreshBindings(); // 세션 파일과 데스크톱 목록(바뀐 파일만)은 몇 ms라 계산마다 다시 읽는다
    const open = this.store.workspaces();
    const boardConvs = this.store.boardConversations();
    const marks = this.store.archiveMarks();
    const names = new Set([...this.b.sessions.values()].map((s) => s.name));
    const out = new Map(open.filter((w) => !only || w.key === only).map((w) => [w.key, { closed: [], convos: [], archived: 0 }]));
    for (const row of this.store.closedSessions()) {
      const v = out.get(row.workspaceKey);
      if (!v) continue;
      const view = this.closedView(row, names);
      const st = this.closedArchive(row, marks, view);
      if (st.archived) v.archived++;
      if (st.archived !== archived || v.closed.length >= LIST_LIMIT) continue;
      v.closed.push(archived ? { ...view, archive: st } : view);
    }
    const rows = this.store.convoIndex().filter((c) => c.cwd && c.prompts > 0 && !boardConvs.has(c.convId));
    rows.sort((a, b) => (b.lastAt || b.mtime) - (a.lastAt || a.mtime));
    const onCanvas = new Set(this.canvas.nodes.map((n) => n.convId));
    for (const c of rows) {
      const bind = this.bindingFor(c.convId, c);
      const cl = this.classOf(c, { bind, boardConvs, marks });
      if (cl.cls === 'missed' || cl.cls === 'live') continue; // P13: missed(와 시험 폴더에서 도는 대화)는 사이드바 기본 목록에 없다(missed 함). 데스크톱 줄은 P7처럼 묶임 표시로 둔다
      const st = this.convoArchive(c, marks, bind);
      if (st.archived !== archived) {
        // 기본 목록을 셀 때 보관된 것은 워크스페이스를 새로 풀지 않고(git을 부르지 않고) 이미 푼 것만 센다
        if (st.archived) { const x = this.wsCache.get(pathKey(c.cwd)); const w = x ? this.matchWorkspace(c.cwd, x.ws, open) : null; if (w && out.has(w.key)) out.get(w.key).archived++; }
        continue;
      }
      const ws = await this.resolveWs(c.cwd);
      const w = this.matchWorkspace(c.cwd, ws, open);
      if (!w || !out.has(w.key)) continue;
      const v = out.get(w.key);
      if (archived) v.archived++;
      if (v.convos.length >= LIST_LIMIT) continue;
      const view = this.convoRowView(c, ws, w);
      if (onCanvas.has(c.convId)) view.onCanvas = true; // P13: 캔버스에 대화 노드가 있다(누르면 그 노드로 간다)
      v.convos.push(archived ? { ...view, archive: st, hasText: c.hasText } : view);
    }
    return out;
  }
  // 바뀐 워크스페이스가 있으면 창에 알린다(recall.updated). 창은 사이드바를 연 동안 다시 읽는다.
  // 계산은 한 번에 하나만 돌고, 도는 중에 온 부름은 다음 계산 하나로 모은다. 돌려주는 약속은 그 부름 뒤의 계산이 끝날 때 풀린다(P10: 보관 바로 뒤의 recall.list가 옛 목록을 받지 않게)
  changed({ force = false } = {}) {
    if (this._queued) { this._queued.force = this._queued.force || force; return this._queued.p; }
    const q = { force };
    const prev = this._running || Promise.resolve();
    q.p = prev.catch(() => {}).then(async () => {
      this._queued = null; this._running = q.p;
      try { await this.changeOnce(q.force); } finally { if (this._running === q.p) this._running = null; }
    });
    this._queued = q;
    return q.p;
  }
  async changeOnce(force) {
    await this.layoutCanvas().catch((e) => this.b.log('convo canvas error', e.stack)); // P13: 캔버스의 대화 노드(사이드바의 onCanvas 표시가 이것을 본다)
    const views = await this.compute();
    const missed = this.missedRows().length; // P13: 사이드바 missed 함의 수
    const missedChanged = missed !== this.missedCount; this.missedCount = missed;
    const keys = [];
    for (const [k, v] of views) { const digest = JSON.stringify(v); const prev = this.views.get(k); if (!prev || prev.digest !== digest) keys.push(k); this.views.set(k, { ...v, digest }); }
    for (const k of [...this.views.keys()]) if (!views.has(k)) { this.views.delete(k); keys.push(k); }
    if (keys.length || force || missedChanged) this.b.api.broadcast('recall.updated', { workspaces: keys, scannedAt: this.lastScan ? this.lastScan.at : null, missed });
  }
  async list(p = {}) {
    if (this._queued || this._running) await (this._queued ? this._queued.p : this._running).catch(() => {}); // 도는 계산이 있으면 그 결과를 준다
    if (!this.views.size && this.store.workspaces().length) await this.changed();
    const want = p.workspace ? await this.b.resolveWorkspace(p.workspace) : null;
    const names = workspaceNames(this.store.workspaces());
    const workspaces = [...this.views.entries()].filter(([k]) => !want || k === want.key).map(([key, v]) => ({ key, name: names.get(key) || key, closed: v.closed, convos: v.convos, archived: v.archived || 0 }));
    return { scannedAt: this.lastScan ? this.lastScan.at : null, scan: this.lastScan, workspaces, missed: this.missedCount || 0 };
  }
  async closedList(p = {}) { const r = await this.list(p); return r.workspaces.flatMap((w) => w.closed); }
  async convoList(p = {}) { if (p.refresh) await this.scan({ wait: true }); const r = await this.list(p); return r.workspaces.flatMap((w) => w.convos.map((c) => ({ ...c, workspaceKey: w.key }))); }
  async bindingCheck(p) {
    const id = String(p.convo || '').toLowerCase();
    this.refreshBindings(); await this.refreshProcs();
    const row = this.store.getConvoById(id);
    const known = this.store.boardConversations().get(id) || null;
    return { convId: id, indexed: !!row, board: known, binding: this.bindingFor(id, row && { ...row, mtime: this.mtimeNow(row) }, { strict: !known }) };
  }
  mtimeNow(row) { try { return Math.round(fs.statSync(row.path).mtimeMs); } catch { return row.mtime; } }

  // ---------- P13: 분류 ----------
  // 폴더가 남아 있는가(30초 기억). 워크스페이스 풀이가 이미 없어졌다고 했으면 그것을 쓴다
  cwdExists(cwd) {
    if (!cwd) return false;
    const k = pathKey(cwd);
    const w = this.wsCache.get(k);
    if (w && w.ws && w.ws.gone) return false;
    this.existsCache ||= new Map();
    const e = this.existsCache.get(k);
    if (e && Date.now() - e.at < 30000) return e.v;
    const v = fs.existsSync(cwd);
    this.existsCache.set(k, { v, at: Date.now() });
    return v;
  }
  classOf(c, { bind = this.bindingFor(c.convId, c), boardConvs = this.store.boardConversations(), marks = this.store.archiveMarks() } = {}) {
    const archived = this.convoArchive(c, marks, bind).archived;
    return classifyConvo({ row: c, binding: bind, boardKnown: boardConvs.has(c.convId), archived, exists: this.cwdExists(c.cwd), testDir: c.cwd ? this.testDir(c.cwd) : null });
  }
  // 분류별 수(atrium classify, 보고). 글은 내지 않는다
  classifyCounts() {
    this.refreshBindings();
    const boardConvs = this.store.boardConversations(), marks = this.store.archiveMarks();
    const out = { files: 0, byClass: {}, running: 0, missedWhy: {}, onCanvas: this.canvas.nodes.length };
    for (const c of this.store.convoIndex()) {
      out.files++;
      const bind = this.bindingFor(c.convId, c);
      const cl = this.classOf(c, { bind, boardConvs, marks });
      out.byClass[cl.cls] = (out.byClass[cl.cls] || 0) + 1;
      if (bind.open && (cl.cls === 'board' || cl.cls === 'live')) out.running++;
      if (cl.cls === 'missed') out.missedWhy[cl.why] = (out.missedWhy[cl.why] || 0) + 1;
    }
    return out;
  }

  // ---------- P13: 캔버스의 대화 노드 ----------
  // 대화의 워크트리 블록 이름(w: 대화가 든 워크스페이스). 폴더가 .claude/worktrees/<이름> 아래면 그 이름(Claude Code 워크트리).
  // 리포 워크스페이스에서 본 저장소 폴더 밖(다른 곳의 git 워크트리)이면 그 워크트리의 이름(P337: 살아 있는 워크트리 목록에서 그 폴더가 든 것.
  // 브랜치 worktree-<이름>이면 그 이름, 아니면 워크트리 폴더 이름. 목록에 없으면 그 폴더 이름). 본 저장소면 ''
  blockOf(c, w) {
    if (!w || !c.cwd) return '';
    const rel = pathKey(c.cwd).startsWith(pathKey(w.root) + '/') ? normPath(c.cwd).slice(normPath(w.root).length) : null;
    const dir = claudeWtDirName(rel != null ? rel : c.cwd);
    if (dir) return dir;
    if (w.kind === 'repo' && rel == null && pathKey(c.cwd) !== pathKey(w.root)) {
      const live = this.b && this.b.worktrees && this.b.worktrees.live ? this.b.worktrees.live(w.key) : null;
      const wt = live ? worktreeOfPath(c.cwd, live) : '';
      const hit = wt ? live.find((x) => x.key === wt) : null;
      if (hit) return claudeWtName(hit) || normPath(hit.path).split('/').pop();
      return normPath(c.cwd).split('/').pop();
    }
    return '';
  }
  // 캔버스에 올릴 대화(분류 board, 열린 워크스페이스, 영역마다 최근 CONVO_CAP개)의 자리를 정하고, 노드와 띄움 선을 만든다. 바뀌면 convo.nodes를 보낸다
  // 한 번에 하나만 돈다(도는 중에 또 부르면 그 뒤에 한 번 더)
  layoutCanvas() { this._layout = (this._layout || Promise.resolve()).catch(() => {}).then(() => this._layoutCanvas()); return this._layout; }
  async _layoutCanvas() {
    const b = this.b;
    const open = this.store.workspaces();
    const boardConvs = this.store.boardConversations(), marks = this.store.archiveMarks();
    const rows = this.store.convoIndex();
    const byId = new Map();
    for (const r of rows) { const p = byId.get(r.convId); if (!p || (r.lastAt || 0) > (p.lastAt || 0)) byId.set(r.convId, r); }
    const per = new Map();
    const binds = new Map();
    for (const c of byId.values()) {
      if (!c.cwd || !c.prompts) continue;
      const bind = this.bindingFor(c.convId, c);
      binds.set(c.convId, bind);
      if (this.classOf(c, { bind, boardConvs, marks }).cls !== 'board') continue;
      const ws = await this.resolveWs(c.cwd);
      const w = ws && this.matchWorkspace(c.cwd, ws, open);
      if (!w) continue;
      if (!per.has(w.key)) per.set(w.key, []);
      per.get(w.key).push({ c, ws, w });
    }
    const want = new Map();
    for (const list of per.values()) { list.sort((a, b2) => (b2.c.lastAt || b2.c.mtime) - (a.c.lastAt || a.c.mtime)); for (const x of list.slice(0, CONVO_CAP)) want.set(x.c.convId, x); }
    // 자리: 이미 있는 줄은 그대로(숨겼던 것은 그 자리가 비었으면 그대로 다시 보인다), 새것만 영역 안 격자에
    const rowsN = new Map(this.store.convoNodes().map((n) => [n.convId, n]));
    const hide = [...rowsN.values()].filter((n) => n.shown && !want.has(n.convId)).map((n) => n.convId);
    if (hide.length) this.store.setConvoNodesShown(hide, false);
    // P27: 대화의 폴더가 살아 있는 워크트리 안이면 그 워크트리 영역(x.area: 워크트리 경로 키, 본 저장소는 ''). 저장한 영역과 다르면 그 영역에 새로 놓는다
    for (const x of want.values()) x.area = b.worktrees ? b.worktrees.areaOf(x.w.key, x.c.cwd) : '';
    const moving = new Set([...want].filter(([id, x]) => { const n = rowsN.get(id); return n && n.workspaceKey === x.w.key && (n.area || '') !== x.area; }).map(([id]) => `convo:${id}`));
    let items = canvasItems(b).filter((i) => !moving.has(i.id));
    const fresh = new Map(); // 영역 키 → [cards]
    const reshow = [];
    for (const [id, x] of want) {
      const n = rowsN.get(id);
      const same = n && n.workspaceKey === x.w.key && (n.area || '') === x.area;
      const ak = areaKey(x.w.key, x.area);
      if (n && n.shown && same) continue;
      if (n && !n.shown && same && !items.some((i) => overlaps(n, i, 8))) { reshow.push(id); items.push({ id: `convo:${id}`, kind: 'convo', ws: ak, wsKey: x.w.key, x: n.x, y: n.y, w: n.w, h: n.h }); continue; }
      if (!fresh.has(ak)) fresh.set(ak, []);
      fresh.get(ak).push(id);
    }
    if (reshow.length) this.store.setConvoNodesShown(reshow, true);
    let placed = 0;
    for (const [ak, ids] of fresh) {
      const { ws: wsKey, wt } = parseArea(ak);
      const wrow = wt ? (this.store.worktreeAreas ? this.store.worktreeAreas().find((a) => a.wsKey === wsKey && a.wt === wt) : null) : this.store.getWorkspace(wsKey);
      const mine = new Map(items.filter((i) => i.kind === 'convo' && i.ws === ak).map((i) => [i.id.slice(6), { x: i.x, y: i.y, w: i.w, h: i.h }]));
      // 워크트리 영역 안에서는 워크트리 블록(배경)을 따로 두지 않는다(영역이 곧 그 워크트리다)
      const cards = [...want.values()].filter((x) => x.w.key === wsKey && x.area === wt).map((x) => ({ id: x.c.convId, block: wt ? '' : this.blockOf(x.c, x.w), at: x.c.lastAt || x.c.mtime }));
      const at = placeCards({ wsKey: ak, cards: cards.filter((c) => mine.has(c.id) || ids.includes(c.id)), placed: mine, items: items.filter((i) => i.kind !== 'convo' || i.ws !== ak), anchor: wrow && wrow.x != null ? { x: wrow.x, y: wrow.y } : null });
      this.store.tx(() => { for (const [id, r] of at) this.store.putConvoNode({ convId: id, workspaceKey: wsKey, x: Math.round(r.x), y: Math.round(r.y), w: r.w, h: r.h, shown: true, area: wt }); });
      for (const [id, r] of at) items.push({ id: `convo:${id}`, kind: 'convo', ws: ak, wsKey, ...r });
      placed += at.size;
    }
    if (placed || reshow.length) { settleRegions(b, 'convo nodes'); this.store.addEvent(null, 'convo_nodes_placed', { placed, reshown: reshow.length, hidden: hide.length }); }
    // 노드와 띄움 선
    const shown = this.store.shownConvoNodes();
    const shownIds = new Set(shown.map((n) => n.convId));
    const openSess = new Map([...boardConvs].filter(([, v]) => v.open).map(([id, v]) => [id, v.sessionId]));
    const nodeIdOf = (conv) => openSess.get(conv) || (shownIds.has(conv) ? `convo:${conv}` : null);
    const rel = matchSpawns([...byId.values()].filter((r) => r.startAt).map((r) => ({ convId: r.convId, cwd: r.cwd, startAt: r.startAt, promptKey: r.promptKey, spawns: r.spawns })));
    this.relations = rel;
    const kids = new Map();
    for (const [child, r] of rel) kids.set(r.parent, (kids.get(r.parent) || 0) + 1);
    const edges = [];
    const linked = (a, z) => !!(this.store.linkByPair && this.store.linkByPair(a, z)); // P67: 판의 연결이 있는 판 세션끼리는 그 연결만 보인다
    for (const [child, r] of rel) { const from = nodeIdOf(r.parent), to = nodeIdOf(child); if (from && to && from !== to && !boardSpawnDup({ from, to, via: r.via }, linked)) edges.push({ id: `spawn:${r.parent}:${child}`, from, to, via: r.via, name: r.name, by: r.by, at: r.at }); }
    const names = workspaceNames(open);
    const nodes = shown.map((n) => {
      const c = byId.get(n.convId);
      if (!c) return null;
      const x = want.get(n.convId);
      const bind = binds.get(n.convId) || this.bindingFor(n.convId, c);
      const r = rel.get(n.convId);
      const parentNode = r ? nodeIdOf(r.parent) : null;
      return {
        convId: n.convId, workspaceKey: n.workspaceKey, wsName: names.get(n.workspaceKey) || null, x: n.x, y: n.y, w: n.w, h: n.h,
        block: x && !x.area ? this.blockOf(c, x.w) : '', area: n.area || '', cwd: c.cwd ? normPath(c.cwd) : null, branch: branchName(c.branch), // P27: area(놓인 워크트리 영역)
        title: c.title || null, firstPrompt: c.firstPrompt || null, lastPrompt: c.lastPrompt || null, lastAnswer: c.lastAnswer || null, lastAt: c.lastAt || c.mtime || null, prompts: c.prompts || 0,
        subagents: c.subagents || 0, binding: bind, canOpen: !bind.bound, children: kids.get(n.convId) || 0, harness: c.harness || 'claude', // P133
        spawnedBy: r ? { via: r.via, name: r.name, at: r.at, onCanvas: !!parentNode, label: parentNode ? null : this.parentLabel(r.parent, byId.get(r.parent), boardConvs, marks), labelMsg: parentNode ? null : this.parentLabelMsg(r.parent, byId.get(r.parent), boardConvs, marks) } : null,
      };
    }).filter(Boolean);
    const digest = JSON.stringify([nodes, edges]);
    if (digest !== this.canvas.digest) { this.canvas = { nodes, edges, digest }; b.api.broadcast('convo.nodes', { nodes, edges }); }
    return this.canvas;
  }
  // 부모가 캔버스에 없을 때 노드에 적는 "띄운 곳" 글. 글이 저장된 대화(열린 워크스페이스)면 제목, 아니면 분류와 폴더 이름
  parentLabel(conv, row, boardConvs, marks) {
    const lang = boardLang(this.b);
    const known = boardConvs.get(conv);
    if (known) return T(lang, known.open ? 'parent.board' : 'parent.boardClosed');
    if (!row) return T(lang, 'parent.other');
    const cl = this.classOf(row, { boardConvs, marks });
    const folder = row.cwd ? normPath(row.cwd).split('/').pop() : null;
    if (cl.cls === 'desktop') return T(lang, 'parent.desktop');
    if (cl.cls === 'missed') return T(lang, 'parent.missed', { folder });
    if (cl.cls === 'archived') return T(lang, 'parent.archived', { title: row.title ? clip(row.title, 40) : '' });
    return row.title ? clip(row.title, 60) : T(lang, 'parent.convo', { name: folder || conv.slice(0, 8) });
  }
  // P16: 같은 글을 화면 글 열쇠로(창이 번역한다). 대화 제목은 사용자 내용이라 그대로 넣는다
  parentLabelMsg(conv, row, boardConvs, marks) {
    const known = boardConvs.get(conv);
    if (known) return m(known.open ? 'parentBoard' : 'parentBoardClosed');
    if (!row) return m('parentOther');
    const cl = this.classOf(row, { boardConvs, marks });
    const folder = row.cwd ? normPath(row.cwd).split('/').pop() : null;
    if (cl.cls === 'desktop') return m('parentDesktop');
    if (cl.cls === 'missed') return m(folder ? 'parentMissedIn' : 'parentMissed', { folder });
    if (cl.cls === 'archived') return m(row.title ? 'parentArchivedTitle' : 'parentArchived', { title: row.title ? clip(row.title, 40) : '' });
    return row.title ? m('plain', { text: clip(row.title, 60) }) : m('parentConvo', { name: folder || conv.slice(0, 8) });
  }
  canvasView() { return { nodes: this.canvas.nodes, edges: this.canvas.edges }; }
  moveConvo(p) {
    const id = String(p.convo || '').toLowerCase();
    const n = this.store.convoNodes().find((x) => x.convId === id);
    if (!n) throw apiError('not_found', BT(this.b, 'recall.noCanvasConvo', { id: p.convo }));
    const x = Math.round(Number(p.x)), y = Math.round(Number(p.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw apiError('bad_request', 'x, y');
    this.store.putConvoNode({ ...n, x, y, movedAt: Date.now() });
    const v = this.canvas.nodes.find((m) => m.convId === id);
    if (v) { v.x = x; v.y = y; this.canvas.digest = JSON.stringify([this.canvas.nodes, this.canvas.edges]); }
    return { ok: true };
  }
  async subagents(p) {
    const row = this.store.getConvoById(String(p.convo || '').toLowerCase());
    if (!row) throw apiError('not_found', BT(this.b, 'recall.noTranscript', { id: p.convo }));
    return { convId: row.convId, subagents: row.harness === CODEX_HARNESS ? [] : await listSubagents(row.path) };
  }

  // ---------- P13: missed(지울 대화) ----------
  // 폴더(대화의 cwd)마다 수, 크기(대화 기록과 옆 폴더), 마지막 활동. 제목은 그때그때 읽고 판 기록에 남기지 않는다
  missedRows() {
    this.refreshBindings();
    const boardConvs = this.store.boardConversations(), marks = this.store.archiveMarks();
    return this.store.convoIndex().filter((c) => { const cl = this.classOf(c, { boardConvs, marks }); if (cl.cls !== 'missed') return false; c.why = cl.why; return true; });
  }
  // 대화 기록 옆 폴더(<대화 ID>/, 하위 에이전트 대화)의 크기. P174: Codex rollout은 옆 폴더가 없다
  sideSize(c) { return c.harness === CODEX_HARNESS ? 0 : this.dirSize(c.path.slice(0, -6)); }
  // P174: 지우기 계획의 뿌리와 Codex 대화의 함께 보낼 파일(지우는 순간 sessions를 한 번 훑는다)
  async trashOpts(withCodex) {
    const dirExists = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
    const home = this.cfg.codexConvoHome;
    const idx = withCodex && home ? await indexCodexRollouts(home) : new Map();
    return { dirExists, codexRoots: home ? [path.join(home, 'sessions')] : [], codexFiles: (id) => idx.get(id) || [] };
  }
  dirSize(dir) {
    let n = 0;
    const walk = (d, depth) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) { if (depth < 6) walk(p, depth + 1); } else { try { n += fs.statSync(p).size; } catch {} } } };
    walk(dir, 0);
    return n;
  }
  async titleOf(c) {
    const k = `${c.path}|${c.mtime}`;
    if (this.titleCache.has(k)) return this.titleCache.get(k);
    const s = await summaryOf(c, { size: c.size }).catch(() => null);
    const t = s ? s.title || null : null;
    if (this.titleCache.size > 2000) this.titleCache.clear();
    this.titleCache.set(k, t);
    return t;
  }
  async missedList(p = {}) {
    const rows = this.missedRows().sort((a, b) => (b.lastAt || b.mtime) - (a.lastAt || a.mtime));
    const groups = new Map();
    let bytes = 0, titled = 0;
    for (const c of rows) {
      const folder = c.cwd ? normPath(c.cwd) : BT(this.b, 'recall.noFolderGroup');
      const size = c.size + this.sideSize(c);
      bytes += size;
      const title = p.titles === false || titled >= MISSED_TITLE_MAX ? null : (titled++, await this.titleOf(c));
      if (!groups.has(folder)) groups.set(folder, { folder, why: c.why, count: 0, bytes: 0, lastAt: 0, items: [] });
      const g = groups.get(folder);
      g.count++; g.bytes += size; g.lastAt = Math.max(g.lastAt, c.lastAt || c.mtime || 0);
      g.items.push({ convId: c.convId, size, lastAt: c.lastAt || c.mtime || null, why: c.why, title, prompts: c.prompts, subagents: c.subagents || 0 });
    }
    const list = [...groups.values()].sort((a, b) => b.lastAt - a.lastAt);
    return { count: rows.length, bytes, folders: list };
  }
  // 지우기: convos(대화 ID 목록) | folder(그 폴더의 모든 missed) | all. confirm이 없으면 수, 크기, 폴더 목록과 확인 문구만.
  // 지우기 직전에 묶임을 다시 판정하고(세션 파일, 명령줄, 데스크톱 목록, 방금 기록됨), 휴지통으로 보낸 뒤 색인과 대화 노드에서 뺀다
  async missedDelete(p = {}) {
    const rows = this.missedRows();
    let targets;
    if (p.all) targets = rows;
    else if (p.folder) { const k = pathKey(p.folder); targets = rows.filter((c) => (c.cwd ? pathKey(c.cwd) === k : NO_FOLDER_LABELS.includes(p.folder) || NO_FOLDER_LABELS.includes(k))); }
    else if (Array.isArray(p.convos) || p.convo) {
      const ids = new Set([].concat(p.convos || [], p.convo || []).map((x) => String(x).toLowerCase()));
      targets = rows.filter((c) => ids.has(c.convId));
      for (const id of ids) if (!targets.some((c) => c.convId === id)) { const row = this.store.getConvoById(id); if (row) targets.push({ ...row, notMissed: true }); else targets.push({ convId: id, path: '', notFound: true }); }
    } else throw apiError('bad_request', BT(this.b, 'recall.missedPick'));
    const folders = new Map();
    let bytes = 0;
    for (const c of targets.filter((x) => !x.notMissed && !x.notFound)) { const f = c.cwd ? normPath(c.cwd) : BT(this.b, 'recall.noFolderGroup'); const size = c.size + this.sideSize(c); bytes += size; const g = folders.get(f) || { folder: f, count: 0, bytes: 0 }; g.count++; g.bytes += size; folders.set(f, g); }
    const n = targets.filter((x) => !x.notMissed && !x.notFound).length;
    if (!p.confirm) return { needsConfirm: true, count: n, bytes, folders: [...folders.values()], message: n ? BT(this.b, 'recall.missedTrash', { n, size: fmtBytes(bytes), folders: folders.size }) : BT(this.b, 'recall.missedNone'), msg: n ? m('missedTrash', { n, size: fmtBytes(bytes), folders: folders.size }) : m('missedNone') };
    // 지우기 직전 판정: 묶임은 출처 추측 없이(SDK 대화도 끝났으면 지운다) 세션 파일, 명령줄, 데스크톱 목록, 방금 기록됨으로
    this.refreshBindings(); await this.refreshProcs();
    const boardConvs = this.store.boardConversations(), marks = this.store.archiveMarks();
    const items = targets.map((c) => {
      if (c.notFound) return { convId: c.convId, path: '', cls: 'not_found' };
      const now = { ...c, mtime: this.mtimeNow(c) };
      const bind = c.harness === CODEX_HARNESS ? this.bindingFor(c.convId, now) : bindingOf({ convId: c.convId, entrypoints: ['cli'], mtime: now.mtime, live: this.live, procs: this.procs, desktop: this.desktop });
      const cl = this.classOf(now, { bind, boardConvs, marks });
      return { convId: c.convId, path: c.path, cwd: c.cwd, harness: c.harness || 'claude', entrypoints: c.entrypoints || [], cls: cl.cls, binding: bind, boardKnown: boardConvs.has(c.convId), desktop: (c.entrypoints || []).some((e) => /desktop/i.test(e)) || bind.where === 'desktop' };
    });
    const live = items.filter((i) => i.cls !== 'not_found');
    const plan = trashPlan(live, { roots: this.cfg.convoRoots, ...(await this.trashOpts(live.some((i) => i.harness === CODEX_HARNESS))) });
    plan.refused.push(...items.filter((i) => i.cls === 'not_found').map((i) => ({ convId: i.convId, reason: 'not_found' })));
    const paths = plan.ok.flatMap(planPaths);
    const res = await this.trash(paths, { tmpDir: path.join(this.cfg.dataDir, 'tmp') });
    const trashedSet = new Set(res.trashed.map(pathKey));
    const done = plan.ok.filter((x) => trashedSet.has(pathKey(x.file)));
    const emptied = removeEmptyProjectDirs(done.filter((x) => x.harness !== CODEX_HARNESS).map((x) => x.file), this.cfg.convoRoots); // Codex 날짜 폴더는 둔다(Codex가 쓰는 자리)
    this.store.tx(() => { this.store.dropConvos(done.map((x) => x.file)); this.store.deleteConvoNodes(done.map((x) => x.convId)); });
    this.store.addEvent(null, 'missed_trashed', { trashed: done.length, refused: plan.refused.length, failed: res.failed.length, emptied: emptied.length, by: p.all ? 'all' : p.folder ? 'folder' : 'items' });
    this.b.log(`missed trashed ${done.length} (refused ${plan.refused.length}, failed ${res.failed.length})`);
    this.changed({ force: true }).catch(() => {});
    return { trashed: done.length, convos: done.map((x) => x.convId), bytes, refused: plan.refused.map((r) => ({ ...r, label: REFUSE_LABEL[r.reason] || r.reason })), failed: res.failed, emptiedDirs: emptied.length };
  }

  // P15: 노드의 X에서 "삭제". 막 끈 세션의 대화 기록(<대화 ID>.jsonl과 옆 폴더)을 휴지통으로 보내고 닫힌 세션 행을 지운다.
  // 판이 방금 끈 자기 세션이라 "방금 기록됨"은 묶임으로 보지 않는다. 세션 파일·명령줄에 아직 살아 있으면 몇 초 기다리고,
  // 그래도 묶여 있거나 휴지통으로 못 보내면 지우지 않고 보관한다(대화 기록이 남으면 판 밖 대화로 다시 뜨므로).
  async forgetClosed(sessionId, { waitMs = 8000 } = {}) {
    const row = this.store.closedSession(sessionId);
    if (!row) throw apiError('not_found', BT(this.b, 'recall.notClosed', { ref: sessionId }));
    const codex = row.kind === CODEX_HARNESS; // P174: 판이 끈 Codex 세션도 그 rollout을 같은 규칙으로 지운다
    const conv = codex ? codexConvOf(row) : convOf(row);
    let file = null;
    const opts = codex && conv ? await this.trashOpts(true) : null;
    if (codex && conv) {
      const idx = this.store.getConvoById(conv);
      const cands = [idx && idx.harness === CODEX_HARNESS ? idx.path : null, findCodexRollout(this.cfg.codexConvoHome, conv), ...opts.codexFiles(conv).filter((f) => { const r = codexRolloutName(path.basename(f)); return r && !r.child; })].filter(Boolean);
      file = cands.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
    } else if (conv) {
      const idx = this.store.getConvoById(conv);
      const roots = [...new Set([this.cfg.claudeProjects, ...(this.cfg.convoRoots || [])].filter(Boolean))];
      const cands = [idx && idx.path, ...roots.map((r) => transcriptPathFor(r, row.cwd, conv))].filter(Boolean);
      file = cands.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
    }
    const keep = (reason) => {
      this.markArchive({ session: sessionId }, true, 'close');
      this.store.addEvent(sessionId, 'delete_refused', { reason, file: file ? slash(file) : null });
      return { deleted: false, archived: true, reason, label: REFUSE_LABEL[reason] || reason };
    };
    let trashed = 0;
    if (file) {
      let bind = { bound: true };
      for (const t0 = Date.now(); ; ) {
        this.refreshBindings(); await this.refreshProcs();
        bind = codex ? codexBindingOf({ convId: conv, entrypoints: ['cli'], locks: this.codexLocks, procs: this.procs, recentMs: 0 }) : bindingOf({ convId: conv, entrypoints: ['cli'], live: this.live, procs: this.procs, desktop: this.desktop, recentMs: 0 });
        if (!bind.bound || Date.now() - t0 > waitMs) break;
        await sleep(500);
      }
      const roots = [...new Set([this.cfg.claudeProjects, ...(this.cfg.convoRoots || [])].filter(Boolean))];
      // 판이 끈 자기 세션은 missed와 같은 거부 규칙(뿌리 밖, UUID 아님, 도는·묶인·데스크톱)으로 지운다
      // Codex는 대화 기록의 출처(데스크톱 앱·편집기 확장)도 본다(색인 줄이 있으면 그 출처, 없으면 판이 띄운 터미널 codex)
      const eps = codex ? ((this.store.getConvoById(conv) || {}).entrypoints || ['cli']) : null;
      const desktop = bind.where === 'desktop' || (codex && eps.some((e) => /desktop/i.test(e)));
      const plan = trashPlan([{ convId: conv, path: file, cls: 'missed', binding: bind, boardKnown: false, desktop, ...(codex ? { harness: CODEX_HARNESS, entrypoints: eps } : {}) }], { roots, ...(opts || await this.trashOpts(false)) });
      if (!plan.ok.length) return keep((plan.refused[0] && plan.refused[0].reason) || 'bound');
      const x = plan.ok[0];
      const res = await this.trash(planPaths(x), { tmpDir: path.join(this.cfg.dataDir, 'tmp') });
      if (!res.trashed.map(pathKey).includes(pathKey(x.file))) return keep('trash_failed');
      if (!codex) removeEmptyProjectDirs([x.file], roots);
      this.store.tx(() => { this.store.dropConvos([x.file]); this.store.deleteConvoNodes([conv]); });
      trashed = res.trashed.length;
    }
    this.store.tx(() => { this.store.deleteClosedSession(sessionId); this.store.addEvent(sessionId, 'session_deleted', { name: row.name, kind: row.kind, convo: conv, trashed }); });
    this.b.log(`session deleted ${row.name} ${sessionId} trashed=${trashed}`);
    this.changed({ force: true }).catch(() => {});
    return { deleted: true, convo: conv, trashed };
  }

  // ---------- 판으로 열기(J2·J4) ----------
  freeName(want, prefix = 's') {
    const taken = takenNames(this.b.sessions.values()); // P66: 판의 이름(label)도 피한다
    if (want && NAME_RE.test(want) && want !== 'all' && !taken.has(want)) return want;
    if (want && NAME_RE.test(want) && want !== 'all') { for (let i = 2; i < 100; i++) { const n = `${want.slice(0, 28)}-${i}`; if (!taken.has(n)) return n; } }
    let i = 1; while (taken.has(`${prefix}${i}`)) i++;
    return `${prefix}${i}`;
  }
  // 마지막 자리가 비어 있으면(다른 노드·메모·칸반과 겹치지 않으면) 그 자리, 아니면 그 워크스페이스 영역의 빈자리(H1).
  // 붙여 묶기 덩어리에 있던 노드는 옛 짝과 가장자리가 맞닿으므로 맞닿는 것은 겹침으로 보지 않는다. 덩어리·연결은 되살리지 않는다(J2)
  // P27: area(워크트리 경로 키)면 그 워크트리 영역 안(영역이 없으면 본 저장소 영역)
  // P73: 새 노드(prev 없음)는 16:9 가로 보통. 사람이 크기를 바꾸지 않은 옛 기본 크기(720×460, 크기 단계 없음) 노드도 다시 열 때 새 기본 크기로 연다
  placeFor(id, wsKey, prev, near = null, area = '') {
    const old = !!prev && !prev.size && prev.w === OLD_DEFAULT.w && prev.h === OLD_DEFAULT.h;
    const fresh = !prev || old;
    const size = fresh ? NODE : { w: prev.w, h: prev.h };
    const tag = fresh ? { size: NEW_NODE_STEP, aspect: DEFAULT_ASPECT } : {};
    const fits = (rect) => {
      const all0 = canvasItems(this.b).filter((i) => i.id !== id && i.id !== `convo:${id}`);
      const regs = areaRegions(this.b, all0);
      const ak = area && regs.has(areaKey(wsKey, area)) ? areaKey(wsKey, area) : wsKey;
      const all = all0.filter((i) => i.box !== ak); // P35: 워크트리 상자 안이면 그 상자 자신은 피하지 않는다
      // P9: 그 자리로 커진 영역이 다른 영역과 겹치면 마지막 자리를 쓰지 않는다(닫힌 동안 다른 영역이 그 자리로 왔다)
      const reg = regionRect([...all.filter((i) => i.ws === ak), rect]);
      const others = [...regs].filter(([k]) => parseArea(k).ws !== wsKey).map(([, r]) => r); // P35: 같은 리포의 리포 영역과 상자는 빼고(상자 겹침은 settleRegions가 민다)
      return !all.some((i) => overlaps(rect, i)) && !others.some((r) => overlaps(reg, r, -1));
    };
    if (prev) { const rect = { x: prev.x, y: prev.y, w: size.w, h: size.h }; if (fits(rect)) return { ...rect, kept: true, ...tag }; }
    // P13: 대화 노드에서 연 세션은 그 카드 자리(보통 크기, 안 되면 작게), 그것도 안 되면 그 카드 바로 옆 빈자리
    if (!prev && near) {
      for (const [step, s] of [[NEW_NODE_STEP, NODE], ['wide-small', SIZE_STEPS['wide-small']]]) { const rect = { x: near.x, y: near.y, w: s.w, h: s.h }; if (fits(rect)) return { ...rect, kept: true, size: step, aspect: DEFAULT_ASPECT }; }
      const slot = slotFor(this.b, { wsKey, size, near, area });
      return { x: slot.x, y: slot.y, w: size.w, h: size.h, kept: false, ...tag };
    }
    const slot = slotFor(this.b, { wsKey, size, area });
    return { x: slot.x, y: slot.y, w: size.w, h: size.h, kept: false, ...tag };
  }
  // 판 세션 하나를 새 작업 공간에 띄운다. 행이 있으면(닫힌 세션) 그 행을 다시 쓰고, 없으면(판 밖 대화) 만든다
  async bring(spec) {
    const b = this.b, cfg = this.cfg;
    // P360: SDK 세션(claude -p)은 터미널 없이 같은 세션 ID로 다시 연다(다음 글에서 --resume). 터미널 claude로 조용히 바꾸지 않는다
    if (spec.reuseRow && spec.reuseRow.billing === SDK_BILLING) return this.bringSdk(spec);
    b.requireTerminal();
    const machine = spec.machine || null; // P455: 닫힌 원격 세션은 같은 기계·같은 원격 폴더(posix 그대로, 폴더는 원격 hc가 본다)
    const cwd = machine ? String(spec.cwd || '') : path.resolve(String(spec.cwd || ''));
    if (machine) { if (!spec.cwd) throw keyed(apiError('bad_request', BT(this.b, 'noFolder', { path: spec.cwd })), 'noFolder', { path: spec.cwd }); if (!machineReachable(b, machine)) throw machineOfflineError(b, machine); }
    else if (!spec.cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw keyed(apiError('bad_request', BT(this.b, 'noFolder', { path: spec.cwd })), 'noFolder', { path: spec.cwd });
    const runCwd = !machine && spec.runCwd ? path.resolve(String(spec.runCwd)) : cwd; // P412: 패널을 열 폴더(제 워크트리)
    const id = spec.id;
    if (b.sessions.has(id)) throw apiError('already_open', BT(this.b, 'recall.alreadyOpen'));
    const kind = spec.kind || 'claude';
    const shell = kind === SHELL, claude = kind === 'claude';
    const name = this.freeName(spec.name, shell ? 'sh' : 's');
    const ws = machine ? remoteWsOf(b, machine, cwd, spec.workspaceKey) : await workspaceOf(cwd); // P455
    const permissionMode = spec.permissionMode || 'manual';
    const lang = recallLang(b, spec.reuseRow); // P418: 되살리기는 그 세션이 띄울 때 받은 언어, 새로 여는 대화는 판 언어
    let hookToken = '', settingsPath = '', resumeArgv = null, args = [], trust = { needsTrust: null, reason: `${kind}: not expected` };
    if (claude) {
      hookToken = crypto.randomBytes(24).toString('hex');
      const extra = b.branch ? b.branch.settingsExtra(id) : {}; // P8: 다시 연 세션도 하위 세션 명령을 쓴다
      // P33: 띄울 때의 호출자 환경 변수. P255: 옛 연결 세션은 연결 주소 없이 호출자 env만(하네스 기본 로그인)
      const env = spec.env || {};
      // P363: 옛 대화형 API 런처로 띄운 세션은 다시 열지 않고 까닭을 보인다(대화형 Claude Code는 요금제 월 API 크레딧을 쓰지 못한다. 조용히 구독으로 돌리지 않는다)
      if (usesRelay(env)) throw keyed(apiError('launcher_unusable', BT(this.b, 'recall.relayGone')), 'sdkSession.err.relayGone', { name: spec.name || '' });
      if (Object.keys(env).length) extra.env = { ...env, ...(extra.env || {}) };
      settingsPath = writeSessionSettings({ file: path.join(cfg.sessionsDir, `${id}.json`), hookUrl: b.hookUrl, token: hookToken, sessionId: id, timeoutSec: cfg.hookTimeoutSec, ...extra });
      trust = predictTrust(cwd, cfg.claudeJson);
      const launch = { sessionId: id, settingsPath, permissionMode, model: spec.model || null, effort: spec.effort || null, extraArgs: spec.extraArgs || [], ...(typeof b.pluginFor === 'function' ? b.pluginFor({ lang, cwd, workspaceKey: ws.key, wsRoot: ws.root }) : b.plugin) }; // P418: 그 세션 언어의 플러그인
      args = spec.resume ? buildResumeArgs(spec.resumeModel ? { ...launch, model: spec.resumeModel.model, effort: spec.resumeModel.effort } : launch) : buildStartArgs(launch); // P227: 이어 갈 때는 그 대화의 마지막 모델
      resumeArgv = buildResumeArgv({ claudeCommand: cfg.claudeCommand, startCommand: spec.startCommand || '', ...launch }); // P97: 실행 명령
    } else if (!shell) args = (spec.args || []).map(String);
    const harness = !claude && !shell && !!adapterOf(kind); // P115
    // P115 전에 띄운 행(harness 없음)은 띄운 인자(-m 모델이 든)를 호출자 추가 인자로 본다. Codex는 그때 터미널이 안 세션 ID가 runtime에 남아 있으면 이어 간다
    const harnessPlan = harness ? { model: null, args, launcher: null, launcherId: null, ...(spec.harnessPlan || {}), harnessSessionId: (spec.harnessPlan && spec.harnessPlan.harnessSessionId) || spec.harnessSessionId || null, ...(machine ? { machine } : {}) } : null; // P455: 기계
    b.ensureWorkspace(ws, `reopen ${name}`);
    const prev = this.store.nodeOf(spec.nodeFrom || id);
    const area = b.worktrees ? b.worktrees.areaOf(ws.key, runCwd) : ''; // P27: 워크트리 폴더의 세션은 그 워크트리 영역
    const at = this.placeFor(id, ws.key, prev && (prev.area || '') === area ? prev : null, spec.near || null, area);
    const rt = newRuntime({ trustPredicted: !!trust.needsTrust, kind, hooked: claude });
    if (spec.home) rt.home = { ...spec.home }; // P412: 다시 연 세션도 제 워크트리를 기억한다
    if (shell) rt.phase = 'running';
    if (spec.modelNow) rt.modelNow = spec.modelNow; // P227: 다시 연 세션도 지금 모델을 보인다(대화 기록을 다시 읽기 전에)
    let s;
    const injectKeys = (spec.reuseRow && spec.reuseRow.injectKeys) || null; // P444: 되살린 세션도 띄울 때 고른 키를 넣는다
    const hw = await b.withNewPane(() => (machine ? createRemotePane(b, machine, runCwd, name) : b.adapter.createWorkspace({ cwd: runCwd, label: name, ...paneKeysOpt({ kind, injectKeys }) })), (r) => {
      const now = Date.now();
      s = { sessionId: id, name, cwd, paneId: r.paneId, termWorkspaceId: r.workspaceId, agentName: shell ? r.paneId : name, model: claude ? spec.model || null : null, effort: claude ? spec.effort || null : null, permissionMode, settingsPath, hookToken, resumeArgv, resumeVerified: false, createdAt: spec.createdAt || now, closedAt: null, seenAt: null, touchedAt: now, rt, lastState: null, kind, origin: 'board', parentSessionId: spec.parentSessionId || null, workspaceKey: ws.key, flavor: spec.flavor || null, extraArgs: claude ? spec.extraArgs || [] : [], startCommand: shell ? '' : spec.startCommand || '', harnessPlan, lang, injectKeys }; // P444: injectKeys. P418: lang. P97: 실행 명령(P115: 모든 에이전트 하네스). P25: flavor는 다시 열어도 남는다
      if (spec.reuseRow) {
        s.channel = keepChannel(b, spec.reuseRow);
        this.store.reopenRow(id, { name, cwd, paneId: r.paneId, termWorkspaceId: r.workspaceId, agentName: s.agentName, settingsPath, hookToken, resumeArgv, resumeVerified: false, runtime: rt, kind, origin: 'board', workspaceKey: ws.key, permissionMode, model: s.model, effort: s.effort, touchedAt: now, parentSessionId: s.parentSessionId, startCommand: s.startCommand || null, harnessPlan }); // P360: 계보 부모는 사실이라 남긴다(spec.parentSessionId)
        if (spec.reuseRow.name !== name) this.store.addEvent(id, 'renamed', { from: spec.reuseRow.name, to: name, why: 'name taken on reopen' });
        // P66: 판의 이름은 다시 열어도 남는다. 그새 다른 세션이 그 이름을 쓰면 버린다
        s.label = keepLabel(spec.reuseRow.label, b.sessions.values(), s);
        if ((spec.reuseRow.label || null) !== s.label) this.store.setSessionLabel(id, s.label);
      } else this.store.insertSession({ ...s, runtime: rt });
      b.sessions.set(id, s);
    });
    if (claude && b.briefNotices) try { b.briefNotices.stamp(s, 'reopen'); } catch {} // P317: 다시 연 Claude Code는 지금 안내문을 받는다(옛 판 기록을 덮는다. 하네스는 startHarness가)
    this.store.setNode({ session_id: id, x: at.x, y: at.y, w: at.w, h: at.h, z: 0, size: at.size || null, aspect: at.aspect || null, area });
    if (spec.near) { this.store.setConvoNodesShown([id], false); this.layoutCanvas().catch(() => {}); } // P13: 대화 노드는 세션 노드가 됐다
    settleRegions(b, 'reopen');
    this.store.addEvent(id, 'reopened', { from: spec.from, kind, cwd: machine ? cwd : slash(cwd), ...(machine ? { machine } : {}), ...(runCwd !== cwd ? { runCwd: slash(runCwd), worktreeGone: !!spec.homeGone } : {}), workspace: ws.key, resume: !!spec.resume, args, place: at.kept ? 'last' : 'slot', name });
    await b.adapter.refreshSubscription();
    b.api.broadcast('session.created', { sessionId: id, name, workspaceKey: ws.key, reopened: true });
    b.broadcastSession(s, { cause: `reopen:${spec.from}` });
    b.probeGit(s, runCwd);
    if (spec.homeGone && spec.home) tellSession(b, s, spec.home, runCwd, 'reopen'); // P412
    this.changed().catch(() => {});
    const out = { sessionId: id, name, kind, paneId: hw.paneId, workspaceKey: ws.key, resume: !!spec.resume, trust, place: at.kept ? 'last' : 'slot' };
    if (shell) return out;
    await b.adapter.waitShellReady(hw.paneId);
    if (machine) await this.remoteReady(s, machine); // P455: 원격 대화 ID(모르면 ssh로 한 번)·원격 세션 토큰
    try { const st = harness ? await b.startHarness(s, { resume: true, why: 'start', name }) : await b.adapter.startAgent({ name, paneId: hw.paneId, args, kind, cwd: runCwd, ...startOpt(s) }); out.argv = st.argv; if (harness) out.resumed = !!st.resumed; rt.term.launchPending = st.agent ? st.agent.launchPending : true; } // P115: 하네스는 같은 세션 ID로 이어 간다
    catch (e) { if (e.code !== 'agent_not_ready') throw e; this.store.addEvent(id, 'agent_not_ready', { kind }); }
    b.log(`reopened ${name} ${kind} ${id} from=${spec.from} resume=${!!spec.resume} pane=${hw.paneId}`);
    return out;
  }
  // P360: 닫힌 SDK 세션 다시 열기. 터미널 없이 같은 세션 ID·새 설정 파일과 hook 토큰으로 판에 올리고, 프로세스는 다음 글에서 뜬다(SdkHost: 대화 기록이 있으면 --resume).
  //   키가 없거나 중계기를 못 띄우면 열지 않고 까닭을 던진다(auth_relay_no_key). 마지막 자리·이름(겹치면 -2)·판의 이름을 되찾는다
  async bringSdk(spec) {
    const b = this.b, cfg = this.cfg, row = spec.reuseRow, id = spec.id;
    if (b.sessions.has(id)) throw apiError('already_open', BT(this.b, 'recall.alreadyOpen'));
    const cwd = path.resolve(String(spec.cwd || ''));
    if (!spec.cwd || !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw keyed(apiError('bad_request', BT(this.b, 'noFolder', { path: spec.cwd })), 'noFolder', { path: spec.cwd });
    if (b.authRelay) await b.authRelay.ensure();
    const name = this.freeName(spec.name, 's');
    const ws = await workspaceOf(cwd);
    const hookToken = crypto.randomBytes(24).toString('hex');
    const settingsPath = writeSessionSettings({ file: path.join(cfg.sessionsDir, `${id}.json`), hookUrl: b.hookUrl, token: hookToken, sessionId: id, timeoutSec: cfg.hookTimeoutSec, ...(b.branch ? b.branch.settingsExtra(id) : {}) });
    const prevRt = row.runtime || {};
    const rt = newRuntime({ kind: 'claude', hooked: true });
    rt.phase = 'running'; rt.term.present = true; rt.term.status = 'idle'; rt.term.launchPending = false;
    if (prevRt.cwd) rt.cwd = prevRt.cwd; // 워크트리로 들어간 세션은 그 폴더에서 이어 간다
    if (prevRt.home) rt.home = prevRt.home; // P412: 제 워크트리(SdkHost.planOf가 먼저 본다)
    if (prevRt.forkFrom) rt.forkFrom = prevRt.forkFrom;
    if (prevRt.lastAnswer) { rt.lastAnswer = prevRt.lastAnswer; rt.lastAnswerAt = prevRt.lastAnswerAt || null; }
    if (spec.modelNow) rt.modelNow = spec.modelNow;
    const model = spec.resumeModel ? spec.resumeModel.model || spec.model || null : spec.model || null;
    const effort = spec.resumeModel ? spec.resumeModel.effort || null : spec.effort || null;
    b.ensureWorkspace(ws, `reopen ${name}`);
    const area = b.worktrees ? b.worktrees.areaOf(ws.key, cwd) : '';
    const prev = this.store.nodeOf(id);
    const at = this.placeFor(id, ws.key, prev && (prev.area || '') === area ? prev : null, null, area);
    const now = Date.now();
    const s = { sessionId: id, name, cwd, paneId: null, termWorkspaceId: null, agentName: name, model, effort, permissionMode: 'bypassPermissions', settingsPath, hookToken, resumeArgv: null, resumeVerified: false, createdAt: row.createdAt || now, closedAt: null, seenAt: null, touchedAt: now, rt, lastState: null, kind: 'claude', origin: 'board', parentSessionId: spec.parentSessionId || null, workspaceKey: ws.key, flavor: row.flavor || null, extraArgs: row.extraArgs || [], startCommand: '', harnessPlan: null, orch: null, billing: SDK_BILLING, sdkWorktree: null, lang: recallLang(b, row), injectKeys: row.injectKeys || null }; // P444: 넣을 키 이름 // P418: 그 세션 언어
    this.store.reopenRow(id, { name, cwd, paneId: null, termWorkspaceId: null, agentName: name, settingsPath, hookToken, resumeArgv: null, resumeVerified: false, runtime: rt, kind: 'claude', origin: 'board', workspaceKey: ws.key, permissionMode: 'bypassPermissions', model, effort, touchedAt: now, parentSessionId: s.parentSessionId, startCommand: null, harnessPlan: null });
    if (row.name !== name) this.store.addEvent(id, 'renamed', { from: row.name, to: name, why: 'name taken on reopen' });
    s.label = keepLabel(row.label, b.sessions.values(), s);
    if ((row.label || null) !== s.label) this.store.setSessionLabel(id, s.label);
    s.channel = keepChannel(b, row);
    b.sessions.set(id, s);
    if (b.briefNotices) try { b.briefNotices.stamp(s, 'reopen'); } catch {}
    this.store.setNode({ session_id: id, x: at.x, y: at.y, w: at.w, h: at.h, z: 0, size: at.size || null, aspect: at.aspect || null, area });
    settleRegions(b, 'reopen');
    const resume = b.sdk ? b.sdk.hasTranscript(s) : this.transcriptExists(id, rt.cwd || cwd);
    this.store.addEvent(id, 'reopened', { from: spec.from, kind: 'claude', sdk: true, cwd: slash(cwd), workspace: ws.key, resume, place: at.kept ? 'last' : 'slot', name });
    b.api.broadcast('session.created', { sessionId: id, name, workspaceKey: ws.key, reopened: true });
    b.broadcastSession(s, { cause: `reopen:${spec.from}` });
    if (b.probeGit) b.probeGit(s, rt.cwd || cwd);
    this.changed().catch(() => {});
    b.log(`reopened ${name} sdk ${id} from=${spec.from} resume=${resume}`);
    return { sessionId: id, name, kind: 'claude', sdk: true, billing: SDK_BILLING, paneId: null, workspaceKey: ws.key, resume, trust: { needsTrust: false, reason: 'sdk (claude -p)' }, place: at.kept ? 'last' : 'slot' };
  }
  // P227: 닫힌 claude 행의 지금 모델. 대화 기록을 읽고(P137 refreshModel), 못 읽으면 판 DB(runtime.modelNow)
  closedModelNow(row) {
    const rt = row.runtime || {};
    const conv = convOf(row) || row.sessionId;
    const tx = rt.transcriptPath || (row.cwd ? transcriptPathFor(this.cfg.claudeProjects, row.cwd, conv) : null);
    let st = null; try { st = tx ? refreshModel('claude', tx) : null; } catch {}
    if (st && (st.model || st.effort)) return { model: st.model || null, effort: st.effort || null, at: Date.now() };
    return rt.modelNow || null;
  }
  transcriptExists(convId, cwd) {
    const idx = this.store.getConvoById(convId);
    if (idx && fs.existsSync(idx.path)) return true;
    return !!cwd && fs.existsSync(transcriptPathFor(this.cfg.claudeProjects, cwd, convId));
  }
  // 닫힌 세션 다시 열기(J2). claude는 같은 대화 ID로 이어 가고(새 설정 파일과 hook 토큰), 셸은 같은 폴더에 새 셸, 다른 종류는 같은 인자로 새로 띄운다
  async reopen(p) {
    const ref = String(p.session || '');
    let row = this.store.closedSession(ref);
    if (!row) { const byName = findSession(this.store.closedSessions(), ref); row = byName ? this.store.closedSession(byName.sessionId) : null; } // P66: 판의 이름으로도
    if (!row) throw apiError('not_found', BT(this.b, 'recall.notClosed', { ref }));
    if (row.reopenedAs) throw apiError('moved', BT(this.b, 'recall.moved', { id: row.reopenedAs }));
    const kind = row.kind || 'claude';
    const info = this.store.spawnInfo(row.sessionId) || {};
    // P25 세션(flavor만, env 기록 없음)은 그 아이콘의 런처 env. P255: 옛 연결 세션(spawn의 connection)은 연결이 더한 주소 없이 호출자 env(launcherEnv)만
    const legacy = !info.connection && !info.env && kind === 'claude' && row.flavor && this.b.features && this.b.features.launchers ? legacyFlavorLauncher(this.b.features.launchers.data().items, row.flavor) : null;
    const base = { cwd: row.cwd, name: row.name, kind, permissionMode: p.permissionMode || row.permissionMode, model: p.model !== undefined ? p.model : row.model, effort: p.effort !== undefined ? p.effort : row.effort, createdAt: row.createdAt, flavor: row.flavor || null, env: info.connection ? info.launcherEnv || null : info.env || (legacy ? legacy.env : null), extraArgs: row.extraArgs && row.extraArgs.length ? row.extraArgs : info.extraArgs || [], startCommand: row.startCommand || info.startCommand || '', parentSessionId: row.parentSessionId || null }; // P360: 계보 부모. P97: 실행 명령. P33: 호출자의 환경 변수와 추가 인자도 그대로
    if (kind === 'claude') {
      const conv = convOf(row);
      if (conv) {
        this.refreshBindings(); await this.refreshProcs();
        const bind = this.bindingFor(conv, this.store.getConvoById(conv), { strict: false });
        if (bind.bound) throw keyed(apiError('bound', BT(this.b, 'recall.boundOpen', { label: bind.label }), { binding: bind }), 'boundOpen', { where: bind.where || '' });
      }
      if (!conv || conv === row.sessionId.toLowerCase()) {
        // 판이 띄운 claude(또는 대화 ID를 모르는 판에 올린 claude): 같은 행, 같은 세션 ID
        const resume = !!conv && this.transcriptExists(conv, row.cwd);
        // P412: 워크트리에서 일하던 세션은 그 워크트리에 패널을 연다(지워졌으면 주 체크아웃에서 열고 첫 글로 알린다). 띄운 폴더(row.cwd)는 그대로 둔다
        const rc = resumeCwdOf({ cwd: row.cwd, rt: row.runtime || {} });
        if (rc.home) Object.assign(base, { runCwd: rc.cwd, home: rc.home, homeGone: rc.gone });
        // P227: 띄운 값을 바꾸지 않고 다시 열면 그 대화가 마지막으로 쓰던 모델·노력 수준으로 이어 간다
        const now = resume && p.model === undefined && p.effort === undefined ? this.closedModelNow(row) : null;
        const out = await this.bring({ ...base, id: row.sessionId, reuseRow: row, from: 'closed', resume, ...(now ? { modelNow: now, resumeModel: resumeModel('claude', { model: base.model, effort: base.effort }, now) } : {}) });
        return this.withRelations(out, row);
      }
      // 판에 올린 claude: 판의 hook을 붙여 그 대화 ID로 이어 가는 판 세션이 된다. 세션 ID가 대화 ID와 달라 새 행을 쓰고, 옛 행은 옮겨 갔다고 남긴다
      const existing = this.store.getSession(conv);
      if (existing && !existing.closedAt) throw apiError('already_open', BT(this.b, 'recall.convoInUse'));
      const cwd = (row.runtime && row.runtime.cwd) || row.cwd;
      const out = await this.bring({ ...base, cwd, permissionMode: p.permissionMode || 'manual', model: p.model || null, effort: p.effort || null, id: conv, reuseRow: existing || null, nodeFrom: row.sessionId, from: 'adopted', resume: this.transcriptExists(conv, cwd) });
      this.store.updateSession(row.sessionId, { reopenedAs: conv });
      this.store.addEvent(row.sessionId, 'reopened_as', { sessionId: conv, name: out.name });
      this.changed().catch(() => {});
      return out;
    }
    const args = kind === SHELL ? [] : Array.isArray(info.args) ? info.args : [];
    // P115: 하네스 세션은 띄울 때의 값(모델·추가 인자·호출자)과 하네스 세션 ID로 같은 대화를 이어 간다
    const harnessSessionId = (row.runtime && row.runtime.term && row.runtime.term.agentSessionId) || null; // Codex: 터미널이 알았던 세션 ID(기록이 없을 때)
    const machine = sessionMachine(row); // P455: 닫힌 원격 세션은 같은 기계·같은 원격 폴더·같은 대화로
    return this.withRelations(await this.bring({ ...base, id: row.sessionId, reuseRow: row, from: 'closed', args, harnessPlan: row.harnessPlan || null, harnessSessionId, ...(machine ? { machine, workspaceKey: row.workspaceKey || null } : {}) }), row);
  }
  // P455: 되살린 원격 세션을 띄우기 전에. 대화 ID를 모르면 ssh로 한 번 찾고, 원격 atrium이 준비된 기계면 원격 세션 토큰을 다시 쓴다(닫을 때 지웠다)
  async remoteReady(s, machine) {
    const b = this.b;
    if (b.sleeper && typeof b.sleeper.learnRemote === 'function' && !(s.harnessPlan || {}).harnessSessionId) await b.sleeper.learnRemote(s, { force: true }).catch(() => null);
    if (typeof b.refreshRemoteModel === 'function') await b.refreshRemoteModel(s).catch(() => false); // k14: 원격 대화의 마지막 모델로 잇는다
    if (b.machines && b.machines.launchCtx && b.machines.launchCtx(machine) && b.branch && b.branch.remoteToken) {
      try { await b.machines.writeToken(machine, s.sessionId, b.branch.remoteToken(s.sessionId)); s.remoteCli = true; } catch (e) { b.log(`remote token for ${s.name} on ${machine} failed: ${e.message}`); }
    }
  }
  // P360: 다시 연 세션의 계보 부모와 닫힐 때 뗀 선(역할 그대로)을 되찾고, 지금 관계와 되찾지 못한 것을 응답에 붙인다(덩어리는 되찾지 않는다)
  withRelations(out, row) {
    try { out.relations = restoreRelations(this.b, out.sessionId, { closedAt: row.closedAt || 0, parentSessionId: row.parentSessionId || null }); }
    catch (e) { this.b.log(`relations restore failed ${out.name}: ${e.stack}`); }
    return out;
  }
  // P7의 "빼기"는 보관으로 합쳤다(P10). 판 기록과 대화 기록 파일은 그대로
  dismiss(p) { return { dismissed: true, ...this.archiveAdd({ session: p.session }) }; }

  // ---------- 보관(P10) ----------
  // 닫힌 세션(ID나 이름)이나 판 밖 대화(대화 ID) 하나 → { kind, id }. 판에 열려 있는 세션은 보관하지 않는다(먼저 끈다)
  archiveTarget(p) {
    if (p.session) {
      const ref = String(p.session).replace(/^@/, '');
      let row = this.store.closedSession(ref);
      if (!row) { const byName = this.store.closedSessions().find((x) => x.name === ref); row = byName ? this.store.closedSession(byName.sessionId) : null; }
      const open = this.b.sessions.get(ref) || [...this.b.sessions.values()].find((s) => s.name === ref);
      if (!row && open) throw keyed(apiError('open_session', BT(this.b, 'recall.openSession', { name: open.name })), 'openSession', { name: open.name });
      if (!row) throw apiError('not_found', BT(this.b, 'recall.notClosed', { ref: p.session }));
      return { kind: 'session', id: row.sessionId };
    }
    const id = String(p.convo || '').toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) throw apiError('bad_request', BT(this.b, 'recall.needConvo'));
    const known = this.store.boardConversations().get(id);
    if (known && known.open) throw keyed(apiError('open_session', BT(this.b, 'recall.openConvo')), 'openConvo');
    if (known && !known.movedTo) return { kind: 'session', id: known.sessionId }; // 판이 아는 대화는 그 닫힌 세션으로 보관한다
    if (!this.store.getConvoById(id)) throw apiError('not_found', BT(this.b, 'recall.noTranscript', { id }));
    return { kind: 'convo', id };
  }
  markArchive(p, on, by = 'hand') {
    const items = Array.isArray(p.items) ? p.items : [p];
    const targets = items.map((it) => this.archiveTarget(it)); // 하나라도 안 되면 아무것도 바꾸지 않는다
    const now = Date.now();
    this.store.tx(() => {
      for (const t of targets) {
        this.store.setArchive(t.kind, t.id, on ? { archivedAt: now, restoredAt: null } : { archivedAt: null, restoredAt: now });
        this.store.addEvent(t.kind === 'session' ? t.id : null, on ? 'archived' : 'unarchived', { kind: t.kind, id: t.id, by });
      }
    });
    this.changed().catch(() => {});
    return targets;
  }
  archiveAdd(p) { const t = this.markArchive(p, true, p.by || 'hand'); return { archived: t.length, items: t, ...(t.length === 1 && t[0].kind === 'session' ? { sessionId: t[0].id } : {}) }; }
  // 꺼내기: 기본 목록에 다시 나오고, 그때부터 기간을 다시 센다
  archiveRestore(p) { const t = this.markArchive(p, false); return { restored: t.length, items: t }; }
  // 리포 묶음의 "오래된 것 보관": 기본 목록에서 마지막 활동이 days(기본 1일)보다 오래된 닫힌 세션과 판 밖 대화(지금 다른 곳에서 열린 대화는 뺀다).
  // confirm이 없으면 수와 확인 문구만 돌려준다
  async archiveOld(p = {}) {
    const w = await this.b.resolveWorkspace(p.workspace);
    const days = p.days != null ? Number(p.days) : OLD_DAYS;
    if (!Number.isFinite(days) || days < 0) throw apiError('bad_request', BT(this.b, 'recall.badDays'));
    const marks = this.store.archiveMarks();
    const v = (await this.compute({ only: w.key })).get(w.key) || { closed: [], convos: [] };
    const items = [
      ...v.closed.filter((c) => isOld({ lastAt: c.lastActivityAt || c.closedAt, mark: marks.get(itemKey('session', c.sessionId)), olderThanDays: days })).map((c) => ({ session: c.sessionId })),
      ...v.convos.filter((c) => !(c.binding && c.binding.open) && isOld({ lastAt: c.lastAt, mark: marks.get(itemKey('convo', c.convId)), olderThanDays: days })).map((c) => ({ convo: c.convId })),
    ];
    if (!p.confirm) return { needsConfirm: true, count: items.length, days, message: items.length ? BT(this.b, 'recall.archiveOld', { days, n: items.length }) : BT(this.b, 'recall.archiveOldNone', { days }), msg: items.length ? m('archiveOld', { days, n: items.length }) : m('archiveOldNone', { days }) };
    if (!items.length) return { archived: 0, items: [] };
    return this.archiveAdd({ items, by: 'old' });
  }
  // 보관함: 워크스페이스마다 보관된 닫힌 세션과 판 밖 대화. 글이 없는 대화(보관된 채로 처음 연 리포)는 이때 그 리포 것만 읽어 채운다
  async archiveList(p = {}) {
    const want = p.workspace ? await this.b.resolveWorkspace(p.workspace) : null;
    const only = want ? want.key : null;
    let views = await this.compute({ archived: true, only });
    const bare = [...views.values()].flatMap((v) => v.convos.filter((c) => !c.hasText)).slice(0, LIST_LIMIT);
    if (bare.length && (await this.fillText(bare.map((c) => this.store.getConvoById(c.convId)).filter(Boolean)))) views = await this.compute({ archived: true, only });
    const names = workspaceNames(this.store.workspaces());
    const strip = ({ hasText: _h, ...rest }) => rest;
    return { days: this.archiveDays(), workspaces: [...views.entries()].map(([key, v]) => ({ key, name: names.get(key) || key, closed: v.closed, convos: v.convos.map(strip), archived: v.archived })) };
  }
  // 판 밖 대화를 판으로 연다(J4). 묶여 있지 않은 대화만 같은 대화 ID로 이어 간다. 이미 판 세션이면 그 노드로 갈 뿐 새로 띄우지 않는다
  async openConvo(p) {
    const id = String(p.convo || '').toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) throw apiError('bad_request', BT(this.b, 'recall.badConvoId', { id: p.convo }));
    const known = this.store.boardConversations().get(id);
    if (known && known.open) { const s = this.b.sessions.get(known.sessionId); return { existing: true, sessionId: known.sessionId, name: s ? s.name : null }; }
    if (known && known.movedTo) { const s = this.b.sessions.get(known.movedTo); if (s) return { existing: true, sessionId: s.sessionId, name: s.name }; }
    if (known) return { ...(await this.reopen({ ...p, session: known.sessionId })), reopenedClosed: true };
    let row = this.store.getConvoById(id);
    if (!row) { await this.scan({ wait: true }); row = this.store.getConvoById(id); }
    if (!row || !row.cwd) throw apiError('not_found', BT(this.b, 'recall.noTranscript', { id }));
    this.refreshBindings(); await this.refreshProcs();
    const bind = this.bindingFor(id, { ...row, mtime: this.mtimeNow(row) });
    // P133: Codex 앱 대화는 그 대화를 이어 가지 않고 갈라 연다(`codex fork <ID>`, 원본은 그대로). 갈라 열기는 Codex 앱 대화에만 쓴다
    const codex = row.harness === CODEX_HARNESS;
    const fork = codex && !!p.fork;
    if (p.fork && !(fork && bind.bound && bind.where === 'desktop')) throw keyed(apiError('bad_request', BT(this.b, 'recall.forkOnlyDesktop')), 'codexConvo.forkOnlyDesktop');
    if (bind.bound && !fork) throw keyed(apiError('bound', BT(this.b, 'recall.bound', { label: bind.label }), { binding: bind }), 'bound', { where: bind.where || '' });
    const ws = await this.resolveWs(row.cwd);
    if (!this.matchWorkspace(row.cwd, ws)) throw apiError('bad_request', BT(this.b, 'recall.notWorkspace'));
    const card = this.store.convoNodes().find((n) => n.convId === id && n.shown); // P13: 캔버스의 대화 노드에서 열면 그 자리에서 세션 노드가 된다
    const near = card ? { x: card.x, y: card.y, w: card.w, h: card.h } : null;
    // P133: Codex는 판 세션 ID를 새로 만들고 하네스 세션 ID로 그 대화를 이어 간다(판의 Codex 줄: env·안내문·연결, P115). 연결과 모델은 사용자 Codex 설정 그대로
    const out = codex
      ? await this.bring({ id: crypto.randomUUID(), cwd: row.cwd, kind: CODEX_HARNESS, name: p.name || null, permissionMode: 'manual', from: fork ? 'convo_fork' : 'convo', near, harnessPlan: { model: null, args: [], launcher: null, launcherId: null, connectionId: null, harnessSessionId: fork ? null : id, ...(fork ? { forkFrom: id } : {}) } })
      : await this.bring({ id, cwd: row.cwd, kind: 'claude', name: p.name || null, permissionMode: p.permissionMode || 'manual', model: p.model || null, effort: p.effort || null, from: 'convo', resume: true, near });
    if (codex && near) { this.store.setConvoNodesShown([id], false); this.layoutCanvas().catch(() => {}); }
    this.store.addEvent(out.sessionId || id, 'convo_opened', { convId: id, harness: row.harness || 'claude', fork, title: clip(row.title, 120), lastAt: row.lastAt });
    return { ...out, harness: row.harness || 'claude', fork };
  }

  // ---------- 다시 켜도 판이 그대로(J1) ----------
  // 터미널 서버를 다시 띄운 뒤 패널이 없어진 세션 중 판이 되살릴 수 있는 것: 셸(같은 폴더에 새 셸), 대화 ID를 아는 판에 올린 claude(그 대화로 이어 가기)
  restorable(s) {
    if (!s.cwd || !fs.existsSync(s.cwd)) return false;
    if (s.kind === SHELL) return true;
    if (s.kind === 'claude' && !this.b.hooked(s)) { const conv = convOf(s); return !!conv && this.transcriptExists(conv, s.rt.cwd || s.cwd); }
    if (harnessResumable(s)) return true; // P115: 판이 띄운 하네스 세션(같은 세션 ID로 이어 간다)
    return false;
  }
  async restoreGone(list) {
    for (const s of list) {
      if (!this.b.sessions.has(s.sessionId)) continue;
      try { await this.restoreInNewPane(s); }
      catch (e) { this.store.addEvent(s.sessionId, 'recover_failed', { plan: 'new_pane', error: e.code || e.message }); this.b.closeSession(s, 'pane gone'); }
    }
  }
  async restoreInNewPane(s) {
    const b = this.b;
    const r = await b.withNewPane(() => b.adapter.createWorkspace({ cwd: s.rt.cwd && fs.existsSync(s.rt.cwd) ? s.rt.cwd : s.cwd, label: s.name, ...paneKeysOpt(s) }), (x) => b.setPane(s, x.paneId, x.workspaceId, 'restored after terminal restart'));
    if (s.kind === SHELL) {
      const rt = newRuntime({ kind: SHELL, hooked: false });
      rt.phase = 'running'; rt.cwd = s.rt.cwd; rt.interruptedTurn = s.rt.interruptedTurn || null;
      s.rt = rt; s.agentName = r.paneId;
      this.store.updateSession(s.sessionId, { agentName: s.agentName, runtime: rt });
      s.recovered = { plan: 'shell_new_pane', at: Date.now() };
      this.store.addEvent(s.sessionId, 'recovered_by_board', { plan: 'shell_new_pane', paneId: r.paneId });
      b.broadcastSession(s, { cause: 'recover:shell_new_pane' });
      return;
    }
    if (harnessResumable(s)) { await b.startHarness(s, { resume: true, why: 'resume_new_pane' }); s.recovered = { plan: 'resume_new_pane', at: Date.now() }; b.broadcastSession(s, { cause: 'recover:resume_new_pane' }); return; } // P115
    await this.resumeHookless(s, 'resume_new_pane');
  }
  // 판에 올린 claude를 그 대화 ID로 이어 간다(판의 hook 없이, 그 하네스의 사용자 설정 그대로)
  async resumeHookless(s, plan) {
    const b = this.b;
    const conv = convOf(s);
    await b.adapter.waitShellReady(s.paneId, 8000);
    const name = NAME_RE.test(s.agentName || '') && !String(s.agentName).includes(':') ? s.agentName : undefined;
    const st = await b.adapter.startAgent({ name, paneId: s.paneId, args: ['--resume', conv], kind: 'claude', ...keysOpt(s) });
    if (st.agent && st.agent.name && st.agent.name !== s.agentName) { s.agentName = st.agent.name; this.store.updateSession(s.sessionId, { agentName: s.agentName }); }
    s.rt.exit = null; s.rt.phase = 'starting'; s.rt.launchedAt = Date.now();
    s.recovered = { plan, at: Date.now() };
    this.store.addEvent(s.sessionId, 'recovered_by_board', { plan, convId: conv, argv: st.argv });
    b.log(`recovered ${s.name}: ${plan} (${conv})`);
    b.broadcastSession(s, { cause: `recover:${plan}` });
  }
  // 터미널 서버를 다시 띄운 뒤 패널은 남았는데 hook이 없는 에이전트가 돌아오지 않은 세션. 잠깐(recoverGraceMs) 기다린 뒤 판이 맞춘다
  async recoverHookless(list) {
    const b = this.b;
    const down = (s) => b.sessions.has(s.sessionId) && s.rt.exit && s.rt.exit.kind === 'terminal_stopped';
    const t0 = Date.now();
    while (list.some(down) && Date.now() - t0 < this.cfg.recoverGraceMs) await sleep(1000);
    for (const s of list) {
      if (!down(s) || !b.adapter.connected) continue;
      try {
        if (s.kind === 'claude' && convOf(s) && this.transcriptExists(convOf(s), s.rt.cwd || s.cwd)) await this.resumeHookless(s, 'resume_same_pane');
        else if (s.origin === 'adopted' || s.rt.shellBase) b.demoteToShell(s, 'not resumed after terminal restart');
        else await this.closeUnresumed(s);
      } catch (e) { this.store.addEvent(s.sessionId, 'recover_failed', { plan: 'hookless', error: e.code || e.message }); }
    }
  }
  // P115: 터미널 서버를 다시 띄운 뒤 판이 띄운 하네스 세션(codex·opencode·pi). 터미널이 스스로 되살리지 않거나(빈 셸), 판의 인자 없이 이어 갈 수 있어(codex)
  // 세션 ID를 보고했으면 스스로 `codex resume <id>`를 띄운다(판의 env·연결·안내문 없음, 1단계 E5). 판은 Claude Code의 restart_with_settings처럼
  // 그 패널 프로세스의 argv로 판이 친 줄인지 보고, 아니면 끄고 판의 줄로 같은 세션을 이어 간다. 빈 셸이면 바로 판의 줄을 친다
  async recoverHarness(list) {
    const b = this.b;
    const settle = Math.min(this.cfg.recoverGraceMs || 15000, 15000); // 터미널이 스스로 띄우는 이어 가기가 뜰 시간
    const t0 = Date.now();
    const agentOf = async (s) => { const p = await b.adapter.getPane(s.paneId).catch(() => null); return p && p.agent ? p.agent : null; };
    while (Date.now() - t0 < settle) { const present = await Promise.all(list.map(agentOf)); if (present.every(Boolean)) break; await sleep(1000); }
    for (const s of list) {
      if (!b.sessions.has(s.sessionId) || !b.adapter.connected) continue;
      const steps = [];
      try {
        if (await agentOf(s)) {
          const info = await b.adapter.processInfo(s.paneId).catch(() => null);
          const argv = (info && info.foreground_processes || []).flatMap((p) => p.argv || []);
          const a = adapterOf(s.kind);
          if (a && a.isBoardLine(argv)) { this.store.addEvent(s.sessionId, 'recover_check', { result: 'resumed with board line' }); await b.ensureAgentName(s); continue; }
          // 터미널이 띄운 이어 가기: 그 세션 ID를 기록하고(Codex) 끈 뒤 판의 줄로
          const sid = s.kind === 'codex' && s.rt.term.agentSessionId ? s.rt.term.agentSessionId : null;
          if (sid && !(s.harnessPlan || {}).harnessSessionId) { s.harnessPlan = { ...(s.harnessPlan || {}), harnessSessionId: sid }; this.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); }
          const stopped = await b.stopHarnessAgent(s, steps);
          steps.push(stopped ? 'stopped terminal resume' : 'terminal resume did not stop');
          if (!stopped) { this.store.addEvent(s.sessionId, 'recover_failed', { plan: 'restart_with_board_line', steps, argv }); continue; }
        }
        await b.startHarness(s, { resume: true, why: steps.length ? 'restart_with_board_line' : 'start_resume' });
        s.recovered = { plan: steps.length ? 'restart_with_board_line' : 'start_resume', at: Date.now() };
        b.log(`recovered ${s.name}: ${s.recovered.plan} (${s.kind})`);
        b.broadcastSession(s, { cause: `recover:${s.recovered.plan}` });
      } catch (e) { this.store.addEvent(s.sessionId, 'recover_failed', { plan: 'harness', steps, error: e.code || e.message }); }
    }
  }
  // 판이 띄운 다른 종류(codex 등)를 터미널이 이어 가지 않았다. 판은 그 하네스의 이어 가기를 모르므로 닫힘으로 남기고(다시 열면 같은 폴더에 같은 인자로 새로 띄운다),
  // 남은 패널(셸)은 닫는다. 그대로 두면 판 밖 셸로 다시 올라온다
  async closeUnresumed(s) {
    const b = this.b;
    b.killing.add(s.sessionId);
    try {
      const shared = await b.adapter.workspacePanes(s.termWorkspaceId).then((ps) => ps.filter((x) => x.paneId !== s.paneId)).catch(() => []);
      if (shared.length) await b.adapter.closePane(s.paneId).catch(() => {}); else await b.adapter.closeWorkspace(s.termWorkspaceId).catch(() => {});
      b.closeSession(s, 'not resumed after terminal restart');
    } finally { b.killing.delete(s.sessionId); }
  }
}
