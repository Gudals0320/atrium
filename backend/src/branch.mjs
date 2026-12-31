// 가지 펼치기(ARCH 4절 K, P8): 판이 띄운 세션이 부르는 하위 세션 명령(atrium child, atrium children, atrium child-kill. 옛 이름 mtask도 같다).
// backend.mjs에는 이 파일을 부르는 몇 줄만 둔다(attachBranch, onHttp, spawn의 설정 파일·자리·부모, summary).
//
// - 판을 찾아가기(K1): 판은 세션 설정 파일의 env로 판의 값(프로필, 터미널 세션, 포트, 데이터 폴더)과 그 세션의 ID, 그 세션만의 토큰을 넘긴다.
//   명령은 판 플러그인의 bin/atrium과 별칭 bin/mtask(Bash 도구 PATH에 오른다)이고, node로 backend/bin/atrium-child.mjs를 부른다. 사용자의 PATH와 설정 파일은 고치지 않는다.
// - 할 수 있는 일(보안): 명령은 판의 API 토큰(backend.json)을 쓰지 않는다. 세션 토큰(판 API 토큰과 세션 ID의 HMAC)으로 POST /branch/*만 부르고,
//   백엔드는 부르는 세션을 부모로 정해 그 세션의 하위 세션 만들기·목록·끄기만 한다. 다른 판 API는 지금처럼 승인 카드로 묻는 atrium CLI(판 API 토큰)로만 된다.
// - 하위 세션(K1): Backend.spawn으로 띄우는 정식 판 세션(hook, 스킬 플러그인, 짧은 안내, 권한 모드, 에이전트 이름). 부모의 폴더·모델·노력 수준·권한 모드·그룹을 물려받는다.
// - 상한(K3): P36에서 하위 세션 수, 깊이, 판 전체 상한을 없앴다(사용자 요청: 한 작업에 워커 30개 넘게). 자기 자손이 아니면 끄기를 not_parent로 거부한다. 고리는 depthOf가 끊는다.
// - 신뢰 관문(P36): 신뢰를 받지 않은 저장소의 --worktree는 claude -w가 신뢰 대화상자 없이 바로 끝난다. 그래서 먼저 그 저장소에서 claude를 띄워 신뢰 질문을 노드에 보이고,
//   사람이 답해 ready가 되면 같은 패널·같은 세션 ID로 claude -w를 다시 띄운다. 그동안 판의 전달(--prompt)은 멈춰 둔다(passGate).
// - 나무 자리(K4): 새 하위 세션은 부모 오른쪽 한 열의 끝에 띄운 순서대로 선다(새 노드를 놓을 때만, P75 tree-line.mjs). 다른 워크스페이스면 그 영역의 빈자리.
// - 연결 읽기·떼기(P81): atrium me는 부르는 세션의 지금 연결(부모, 하위 세션, 역할 연결, 마지막 지시)을 판에서 읽어 준다. detach는 부모 관계를 지운다
//   (부모 기록, 하위 세션 기록, 부모 → 하위 역할 선. 오간 기록은 남는다). --head는 띄운 뒤 첫 요청이 들어가면(못 들어갔다고 판정되면) 판이 저절로 뗀다.
//   연결이 바뀌면 받는 쪽에 짧게 알린다(link-notice.mjs: 사람이 뗌, 부모의 child-kill이 아닌 하위 세션 닫힘. 10초 안은 묶는다, 잠든 세션은 깨우지 않는다).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { workspaceOf, gitProbe } from './git.mjs';
import { boardMakesWorktree, makeChildWorktree, undoChildWorktree, omoMainWarning, omoBranchNote, boardWtRoot, occupiedWorktrees, withRepoLock, isSlotBusy } from './child-worktree.mjs'; // P382: 다른 하네스의 --worktree, OMO 경고
import { isSlotWorktree } from './worktree-names.mjs';
import { uploadsReadRule } from './uploads.mjs'; // P162
import { ROLE_RE } from './links.mjs';
import { SIZE_STEPS } from './canvas.mjs';
import { canvasItems, areaOfNode, lineTree, dockOf, dockOuter, pinnedIds } from './canvas-ops.mjs';
import { parseArea, isBoxKey } from './worktree-areas.mjs'; // P27
import { lineSlot, peerSlot, bandOf, boxFrame, frameInner, LINE_GAP_Y } from './tree-line.mjs'; // P75: 하위 세션 줄
import { deriveState, isModelError } from './state.mjs';
import { EFFORTS } from './settings.mjs';
import { clip, promptTask, dropBoardLines } from './text.mjs';
import { sessionLangOf, boardLangOfBackend } from './lang.mjs'; // P416
import { textOf } from './text-error.mjs'; // P423: 글 열쇠가 있는 오류를 부른 세션의 언어로(errText)
import { makeT } from './texts/index.mjs';
import { TEXTS as BOARD_CLI_TEXTS } from './texts/board-cli.mjs'; // P419: atrium 명령에 돌려주는 글(en·ko)
import { BACKEND_ROOT, terminalSessionEnv } from './config.mjs';
import { predictTrust, repoHasCommit, buildStartArgs, fillBoardHooks, upgradeCardHook } from './launch.mjs';
import { cardVerb } from './session-card.mjs'; // clear-card: /branch/card
import { isSdk as isSdkSession } from './sdk-session.mjs';
// clear-card: 판(b)의 신원 카드 hook 값 { node, script } | null(판 플러그인을 아직 쓰지 않았다). lang 없으면 그 세션의 언어
function cardHookOfBoard(b, sessionId, lang = null) {
  const l = lang || sessionLangOf(b.sessions && b.sessions.get(sessionId), boardLangOfBackend(b));
  const p = b.plugins && b.plugins[l];
  return p && p.sessionCardScript ? { node: process.execPath, script: p.sessionCardScript } : null;
}
import { HARNESSES, harnessOf, splitArgs, joinArgs, startOpt, effortArgsOf, effortIgnoredLine, agentLauncherOf } from './launchers.mjs'; // P309: agentLauncherOf(하네스 계열 명령 런처) // P41. P96: splitArgs. P97: 실행 명령
import { isModelName } from './model-name.mjs'; // P96
import { shownModel, resumeModel } from './model-now.mjs'; // P299: atrium me의 모델·노력 수준. resumeModel: 하위가 물려받는 값
import { agyResumeLaunch, agyTierOf, agyEffortIn } from './agy-model.mjs'; // AGY 부모의 지금 모델·추론 단계 물려받기
import { AGY_APPROVAL } from './harness.mjs'; // P192. P329의 modelArgv는 계약 표 modelArgsFor로 합쳤다
import { CODEX_APPROVAL, HERMES_APPROVAL, OPENCODE_APPROVAL, hasApprovalArgs as contractHasApproval, approvalArgsFor, modelArgsFor, contractLines } from './harness-contract.mjs'; // P330: 하네스 계약 표
import { buildCatalog, resolveModel, candidateLines, describeEntry } from './models.mjs'; // P41
import { takenNames, shownName } from './session-label.mjs'; // P66
import { workspaceNames } from './workspaces.mjs';
import { NoticeBatcher, NOTICE_BATCH_MS, closeWhy, detachedParentLine, detachedChildLine, childClosedLine, noticeText } from './link-notice.mjs'; // P81
import { AgentVerbs, verbLines } from './agent-verbs.mjs'; // P116: atrium prompt | wait | read
import { installRelations, relationHeader, RELATION_WORD, roleWord, peerRule } from './branch-relations.mjs'; // P156: 일 관계. P420: 역할·동료 규칙을 받는 쪽 언어로
import { langFor as noticeLang, boardLang as noticeBoardLang } from './notice-lang.mjs'; // P420 U4: 알림·응답 글은 받는 세션의 언어
import { makeT as makeNoticeT } from './texts/index.mjs';
import { TEXTS as NOTICE_TEXTS } from './texts/notices.mjs';
import { WorkUnits, checkAgentText } from './work-units.mjs'; // P180: 일 단위와 시도
import { Lander } from './land.mjs'; // k16: 워커 착지
import { MODERATOR_ROLE, isModeratorInfo } from './bundle.mjs'; // 모더레이터(묶음 브랜치)
import { branchExists } from './git.mjs';
import { t as twork } from './texts/work.mjs'; // 2026-12-10: 걷은 병합 봇 동사의 거절 글
import { PEER_ROLE, workDescendantsOf, lineageKept } from './relations.mjs';
import { reviveSession, forkSession, reviveLines, forkLines } from './revive.mjs'; // P360
import { PEER_RULE } from './cli-contract.mjs'; // P204: 동료에게 보낼 때와 동료 소식
import { briefText } from './texts/brief.mjs'; // P418: 스킬의 동료 규칙(언어별)
import { skillText } from './texts/skill.mjs'; // P418: 스킬 글(언어별)
import { DocWatch } from './doc-watch.mjs'; // P257: 문서 점검(지휘 세션 턴 끝·done 알림)
import { Decisions } from './decisions.mjs'; // P284: 결정 카드(atrium ask)
import { Plans } from './plan-board.mjs';
import { BriefNotices, boardPromptOf } from './verbs-notice.mjs'; // P317: 판 명령이 늘었다는 한 줄
import { DoneCloser } from './done-close.mjs'; // done-autoclose: 끝난 하위 닫기
import { LaneDrive } from './lane-drive.mjs'; // P501: 판이 레인 관리자를 깨운다
import { readLaneGuide } from './lane-guide.mjs'; // P504: atrium guide lane
import { PlanNotes } from './plan-notify.mjs'; // P306 // P304: 리포별 목표·마일스톤(atrium plan, 판 API plan.*)
import { PeerNews } from './peer-news.mjs'; // P204: 동료 소식(atrium log | news, 턴 끝·done 자동 기록)
import { permOf, permKey, opRefusal, refusalText, orchOf, OP_VERB as OP_VERB_NAME } from './orchestration.mjs'; // P296: 자체 오케스트레이션 세션의 권한
import { VERB_NAMES } from './cli-contract.mjs';
import { remotePath, remoteWorkspace, sessionMachine, mapToRemote } from './remote/machines.mjs'; // P447: atrium child --machine. P454: 경로 대응
import { TEXTS as PLACE_TEXTS } from './texts/remote-place.mjs'; // P454: 원격 하위의 자리 글
import { REMOTE_OPS, REMOTE_VERBS, LINKED_OPS, remoteToken as remoteTokenOf, tokenMatches } from './remote/front.mjs'; // P449: 원격 기계 세션의 앞문
import { nameList, badNames, workerSpec } from './worker-tools.mjs'; // lean-workers
import { WorkerTools } from './worker-verbs.mjs'; // lean-workers
import { runJob } from './loop-watch.mjs';
// P449: 원격 기계의 세션인가 → 기계 이름 | null(remote/board.mjs machineOf와 같다. board.mjs를 부르지 않으려고 여기 둔다)
const remoteMachineOf = sessionMachine; // P455: remote/machines.mjs 한 곳
const tplace = makeT(PLACE_TEXTS, 'remote-place'); // P454

// P36·P321: 신뢰 관문을 지난 claude를 같은 패널·같은 세션 ID로 claude -w <이름>으로 다시 띄운다(하위의 --worktree와 빠른 워크트리 세션이 함께 쓴다).
//   since: 관문을 연 때(그 뒤 터미널로 직접 들어간 지시는 slipped로 돌려준다). → { trusted, slipped, args } | null(그 사이 세션이 닫힘)
export async function relaunchInWorktree(b, s, worktree, { since = 0, trustWaitMs = GATE_TRUST_WAIT_MS } = {}) {
  const t0 = Date.now();
  // 신뢰가 ~/.claude.json에 쓰였는지(claude -w가 다시 묻지 않고 만들게)
  while (predictTrust(s.cwd, b.cfg.claudeJson).needsTrust && Date.now() - t0 < trustWaitMs) await sleep(250);
  const trusted = !predictTrust(s.cwd, b.cfg.claudeJson).needsTrust;
  // 그 사이 터미널로 직접 들어간 지시(UserPromptSubmit)는 워크트리에서 다시 보낸다
  const slipped = s.rt.lastPromptAt && s.rt.lastPromptAt >= (since || 0) && s.rt.lastPrompt ? String(s.rt.lastPrompt) : null;
  const st = () => deriveState(s.rt).state;
  if (['working', 'waiting'].includes(st())) { await b.adapter.sendKeys(s.agentName, ['esc']).catch(() => {}); for (let i = 0; i < 25 && ['working', 'waiting'].includes(st()); i++) await sleep(200); }
  await b.adapter.sendText(s.paneId, '/exit'); await sleep(150); await b.adapter.paneKeys(s.paneId, ['enter']);
  for (const t = Date.now(); s.rt.term.present && Date.now() - t < (b.cfg.killWaitMs || 8000);) await sleep(200);
  if (!b.sessions.has(s.sessionId)) return null;
  await b.adapter.waitShellReady(s.paneId, 8000);
  const args = buildStartArgs({ ...b.launchOf(s), worktree });
  await b.adapter.startAgent({ name: s.agentName, paneId: s.paneId, args, ...startOpt(s) }); // P97: 실행 명령
  s.rt.exit = null; s.rt.phase = 'starting'; s.rt.launchedAt = Date.now(); s.rt.hooksSinceLaunch = 0; s.rt.sessionEnd = null;
  s.rt.term.launchPending = true; s.rt.term.agentSessionId = null; s.rt.trustPredicted = false; s.rt.trustScreen = null;
  return { trusted, slipped, args };
}

export const DEFAULT_ROLE = 'worker'; // P420: 역할은 코드로 저장한다(옛 줄의 '워커'는 relations.mjs roleCode가 같은 코드로 읽는다)
export const CHILD_NAME_RE = /^[a-z][a-z0-9_-]{0,31}$/; // 에이전트 이름 규칙(P8 때 터미널의 에이전트 이름 규칙과 같게 정했다)
export const WORKTREE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export { isModelName } from './model-name.mjs'; // P96: 슬래시 든 이름(zai/glm-flash)도 받는다. 검사는 model-name.mjs 한 곳
export const CHILD_SIZE = 'wide-normal'; // P73: 새로 띄운 하위 세션도 16:9 가로 보통(1440×810. 전에는 정리처럼 작게 480×300). 사람이 크기를 바꾸면 그대로 둔다
const READY_WAIT_MS = 75000; // atrium child가 하위 세션이 준비되기를 기다리는 시간. Claude Code Bash 도구의 기본 시간 제한(2분) 안쪽
const SUBMIT_WAIT_MS = 20000; // --prompt를 준 경우 첫 지시가 들어가 일을 시작하기까지 더 기다리는 시간
const CHILD_WAIT_MS = 100000; // P36: atrium child-wait 한 번의 최대(Bash 도구 2분 안쪽). 더 기다리려면 다시 부른다
const GATE_TRUST_WAIT_MS = 5000; // P36: 신뢰를 받은 뒤 ~/.claude.json에 쓰이기까지 기다리는 시간
export const LOST_BATCH_MS = 300; // P369: 같은 까닭으로 한꺼번에 끝난 전달의 잃음 알림을 모으는 시간(세션 닫힘이 대기열을 한 번에 취소한다)
const BODY_MAX = 256 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FINAL = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']); // P81: 전달이 끝난 상태
// P434: 기록으로만 확인하는 OmO에 넣은 글이 기록에 끝내 없어 확인 못 함으로 끝난 까닭(delivery.mjs RECORD_LOST와 같다). 보낸 세션에 잃음을 알린다
const RECORD_LOST = new Set(['record_missing', 'omo_held']);
export const HEAD_ROLE = 'head'; // P81: --head로 띄운 세션의 역할(첫 요청 뒤 판이 떼기 전까지). P420: 코드로 저장(옛 '헤드'도 읽는다)
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
// P423: 오류 글. 글 열쇠(text-error.mjs textError)가 있으면 그 언어로 다시 짓고, 없으면 message 그대로
const errText = (e, lang) => { if (e && e.textKey) { try { return textOf(lang, e.textKey, e.textVars || {}); } catch {} } return e.message; };

// ---------- 승인 규칙(K2) ----------
// 판이 띄운 세션의 설정 파일에 넣어 묻지 않고 돌게 하는 것: 하위 세션 명령, 일 시키기(atrium prompt), 끝나기 기다리기(atrium wait), 화면 읽기(atrium read). 다른 atrium 명령은 넣지 않는다.
// P18: 새 이름 atrium과 옛 이름 mtask(P18 전에 띄운 세션의 스킬 글이 말한다)를 함께 넣는다
// Claude Code는 $변수, $(…) 같은 셸 확장이 든 명령은 규칙과 상관없이 묻는다(P4). 스킬은 그런 모양을 쓰지 말라고 한다
// 범위는 같은 판의 모든 세션이다(atrium prompt는 판의 어느 에이전트에게나 간다. 같은 사용자 계정이라 격리는 아니다)
export const ATRIUM_ALLOW = [
  ...['atrium', 'mtask'].flatMap((c) => [`Bash(${c} child:*)`, `Bash(${c} child *)`, `Bash(${c} children:*)`, `Bash(${c} children)`, `Bash(${c} child-kill:*)`, `Bash(${c} child-kill *)`, `Bash(${c} wake:*)`, `Bash(${c} wake *)`, `Bash(${c} child-wait:*)`, `Bash(${c} child-wait *)`, `Bash(${c} models)`, `Bash(${c} models:*)`, `Bash(${c} models *)`, `Bash(${c} me)`, `Bash(${c} me:*)`, `Bash(${c} me *)`, `Bash(${c} help)`, `Bash(${c} help:*)`, `Bash(${c} help *)`, `Bash(${c} revive:*)`, `Bash(${c} revive *)`, `Bash(${c} fork:*)`, `Bash(${c} fork *)`, // P360 // P21: wake, P36: child-wait, P41: models, P81: me, P115: help
    `Bash(${c} prompt:*)`, `Bash(${c} prompt *)`, `Bash(${c} wait:*)`, `Bash(${c} wait *)`, `Bash(${c} read:*)`, `Bash(${c} read *)`, `Bash(${c} relate:*)`, `Bash(${c} relate *)`, `Bash(${c} done:*)`, `Bash(${c} done *)`, `Bash(${c} item)`, `Bash(${c} item:*)`, `Bash(${c} item *)`, `Bash(${c} items)`, `Bash(${c} items:*)`, `Bash(${c} items *)`, `Bash(${c} guide)`, `Bash(${c} guide:*)`, `Bash(${c} guide *)`, `Bash(${c} log:*)`, `Bash(${c} log *)`, `Bash(${c} news)`, `Bash(${c} news:*)`, `Bash(${c} news *)`, `Bash(${c} docs)`, `Bash(${c} docs:*)`, `Bash(${c} docs *)`, `Bash(${c} ask:*)`, `Bash(${c} ask *)`, `Bash(${c} todo:*)`, `Bash(${c} todo *)`, `Bash(${c} plan)`, `Bash(${c} plan:*)`, `Bash(${c} plan *)`, `Bash(${c} know:*)`, `Bash(${c} know *)`, `Bash(${c} answer:*)`, `Bash(${c} answer *)`, `Bash(${c} schedule:*)`, `Bash(${c} schedule *)`, `Bash(${c} land)`, `Bash(${c} land:*)`, `Bash(${c} land *)`]), // k16: land. P510: merge(2026-12-10 병합 봇과 함께 걷음). P396: schedule // P384: answer // P364: know // P304: plan // P292: todo. P284: ask. P257: docs. P116. P156: relate. P180: done·item·items. P182: guide. P183: tool. P204: log·news. P269: rig 걷음
  ...['atrium', 'mtask'].flatMap((c) => [`PowerShell(${c} child *)`, `PowerShell(${c} children)`, `PowerShell(${c} children *)`, `PowerShell(${c} child-kill *)`, `PowerShell(${c} wake *)`, `PowerShell(${c} child-wait *)`, `PowerShell(${c} models)`, `PowerShell(${c} models *)`, `PowerShell(${c} me)`, `PowerShell(${c} me *)`, `PowerShell(${c} help)`, `PowerShell(${c} help *)`,
    `PowerShell(${c} prompt *)`, `PowerShell(${c} wait *)`, `PowerShell(${c} read *)`, `PowerShell(${c} relate *)`, `PowerShell(${c} done *)`, `PowerShell(${c} item)`, `PowerShell(${c} item *)`, `PowerShell(${c} items)`, `PowerShell(${c} items *)`, `PowerShell(${c} guide)`, `PowerShell(${c} guide *)`, `PowerShell(${c} log *)`, `PowerShell(${c} news)`, `PowerShell(${c} news *)`, `PowerShell(${c} docs)`, `PowerShell(${c} docs *)`, `PowerShell(${c} ask *)`, `PowerShell(${c} todo *)`, `PowerShell(${c} plan)`, `PowerShell(${c} plan *)`, `PowerShell(${c} know *)`, `PowerShell(${c} answer *)`, `PowerShell(${c} schedule *)`, `PowerShell(${c} land)`, `PowerShell(${c} land *)`]), // k16: land. P510: merge(2026-12-10 병합 봇과 함께 걷음). P396: schedule // P384: answer // P364: know // P304: plan // P292: todo. P284: ask. P257: docs. P116. P156: relate. P180: done·item·items. P182: guide. P183: tool. P204: log·news. P269: rig 걷음
];
// P129: 옛 터미널 명령 규칙(P4~P115의 일 시키기·답 읽기, P4의 자동 승인). 도는 세션의 설정 파일에서 뺀다(refreshSettings)
const OLD_TERMINAL_RULE = /^(Bash|PowerShell)\(herdr[ :]/;
export const branchAllow = () => ATRIUM_ALLOW;

// ---------- P96: 다른 종류 하위 세션(Claude → Codex 등) ----------
// 무엇으로 띄우는가: --launcher면 그 호출자, 아니면(--kind만, --model이 그 하네스 모델로 풀림) 판 레일의 그 종류 기본 호출자를 바탕으로 띄운다
// (추가 인자·모델. --model을 주면 모델만 덮는다). 그 종류의 호출자가 없으면 맨 명령. 그래서 사람이 레일 단추로 띄운 것과 같은 설정이 된다.
// 권한: 부모(Claude Code)의 권한 모드를 그 하네스의 승인 인자로 옮긴다. 호출자의 추가 인자에 승인·샌드박스 인자가 있으면 호출자 것이 이긴다.
// 표는 하네스 계약(harness-contract.mjs, 근거 harness-contract.md). P330: Codex auto는 --approve-for-me(0.167: 승인 요청을 자동 검토로),
//   acceptEdits는 작업 폴더 쓰기 샌드박스 + 필요할 때 묻기, dontAsk·bypassPermissions는 묻지 않고 샌드박스 없이. manual·plan은 덧붙이지 않는다(Codex 사용자 설정).
//   Hermes·opencode는 묻지 않는 방식만(--yolo, --auto). 표에 없는 종류(pi, dsh 등)는 옮기지 않는다
export const APPROVAL_ARGS = {
  codex: CODEX_APPROVAL,
  agy: AGY_APPROVAL, // P192: AGY(manual은 덧붙이지 않음, plan·acceptEdits·auto는 --mode, dontAsk·bypassPermissions는 --dangerously-skip-permissions)
  hermes: HERMES_APPROVAL, // P330
  opencode: OPENCODE_APPROVAL, // P330
};
// 호출자의 추가 인자에 승인·샌드박스 인자가 있는가(Codex는 -c approval_policy=…, -c sandbox_mode=…도 센다). P330: 계약 표 한곳
export const hasApprovalArgs = (kind, args = []) => contractHasApproval(kind, args);
// → { args, from: parent(옮김) | launcher(호출자 것이 이김) | harness(덧붙이지 않음, 그 하네스의 사용자 설정) | null(옮기지 않는 종류) }
// P330: 실행 명령이 omh면(Hermes 승인 인자를 받지 않는다) 옮기지 않는다
export function approvalArgsOf(kind, mode, launcherArgs = [], startCommand = '') {
  const table = APPROVAL_ARGS[kind];
  if (!table) return { args: [], from: null };
  if (hasApprovalArgs(kind, launcherArgs)) return { args: [], from: 'launcher' };
  if (kind === 'hermes' && startCommand && !approvalArgsFor(kind, 'bypassPermissions', startCommand).length) return { args: [], from: null };
  const args = table[mode] || [];
  return { args: [...args], from: args.length ? 'parent' : 'harness' };
}
// 그 종류의 기본 호출자: 레일(즐겨찾기) 순서의 첫 것, 없으면 호출자 목록의 첫 것, 없으면 null
export function defaultLauncherOf(kind, { items = [], favorites = [] } = {}) {
  const ofKind = (l) => { const h = l && harnessOf(l.harness); return !!h && h.kind === kind && !['claude', 'shell', 'command'].includes(h.id); };
  for (const id of favorites) { const l = items.find((x) => x.id === id); if (ofKind(l)) return l; }
  return items.find(ofKind) || null;
}
// 모델을 덮을 때 호출자 인자의 -m·--model을 뺀다(Codex는 -m을 두 번 받지 않는다)
export function withoutModelArgs(args = []) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const [k] = args[i].split('=');
    if (k === '-m' || k === '--model') { if (!args[i].includes('=')) i++; continue; }
    out.push(args[i]);
  }
  return out;
}
// 다른 종류 하위 세션의 띄울 값. route: routeOf의 값, lists: 호출자 목록 { items, favorites }
// P115: route.type 'inherit-harness'(다른 종류 부모가 종류를 주지 않고 부름)는 부모의 하네스 값(호출자, 모델, 추가 인자)을 그대로 물려받는다. 승인 인자는 옮기지 않는다(이미 그 인자에 있다)
// P299: atrium me에 보일 모델·노력 수준(하네스가 지금 쓰는 값, 모르면 띄운 값. Hermes는 띄운 --reasoning)
const modelEffortOf = (x) => { const m = shownModel({ model: x.model, effort: x.effort }, x.rt && x.rt.modelNow); return { model: m.model || null, effort: m.effort || null }; };
// Claude Code·AGY 부모가 하위에게 물려주는 모델·노력 수준: 지금 쓰는 값(/model·/effort로 바꿨으면 바꾼 것, 깨우기와 같은 규칙). 모르거나 판이 모르는 노력 수준이면 띄운 값
export function inheritedModel(p) {
  const k = p.kind || 'claude';
  if (k === 'agy') {
    const r = agyResumeLaunch({ model: (p.harnessPlan && p.harnessPlan.model) || p.model || null, args: (p.harnessPlan && p.harnessPlan.args) || [] }, p.rt && p.rt.modelNow);
    return { model: r.model, effort: agyTierOf(r.model) || agyEffortIn(r.args) || (p.rt && p.rt.modelNow && p.rt.modelNow.effort) || p.effort || null };
  }
  if (k !== 'claude') return { model: p.model || null, effort: p.effort || null };
  const r = resumeModel('claude', { model: p.model, effort: p.effort }, p.rt && p.rt.modelNow);
  return { model: r.model, effort: r.effort && !EFFORTS.includes(r.effort) ? p.effort || null : r.effort };
}
// P329: 보일 명령의 모델 인자(그 하네스 모양: codex·hermes -m, pi·omo --model). 어댑터가 없거나 모델 인자를 받지 않는 하네스는 -m(예전과 같다)
export function otherKindPlan({ route, permissionMode = 'manual', lists = {} }) {
  const kind = route.kind;
  const inherit = route.type === 'inherit-harness';
  // P115: 연결 모델(route.type gateway)은 그 연결을 쓰는 런처를 바탕으로 모델만 덮는다
  const l = route.type === 'launcher' ? route.launcher : inherit || route.type === 'gateway' ? route.launcherDef : defaultLauncherOf(kind, lists);
  const h = l ? harnessOf(l.harness) : harnessOf(kind);
  const takesModel = !!h && h.fields.includes('model');
  const override = (route.type === 'model' || route.type === 'gateway') && route.model ? route.model : null;
  const model = override || (l && takesModel ? l.model || null : null);
  const largs = override ? withoutModelArgs(splitArgs(l ? l.args : '')) : splitArgs(l ? l.args : '');
  // P205: AGY 하위는 기본으로 권한 생략(--dangerously-skip-permissions)으로 띄운다(2026-12-31 사용자 결정).
  // 호출자·부모 인자에 AGY 승인 인자(--mode, --dangerously-skip-permissions)가 이미 있으면 그것을 따른다
  const agyBypass = kind === 'agy';
  const approval0 = inherit && !agyBypass ? { args: [], from: 'parent-harness' } : approvalArgsOf(kind, agyBypass ? 'bypassPermissions' : permissionMode, largs, l ? l.startCommand || '' : '');
  const approval = agyBypass && approval0.from === 'parent' ? { ...approval0, from: 'agy-bypass' }
    : inherit && approval0.from === 'launcher' ? { ...approval0, from: 'parent-harness' }
    : approval0;
  const args = [...largs, ...approval.args];
  return {
    launcher: l, model, args, argv: [...modelArgsFor(kind, model, l ? l.startCommand || '' : '', args), ...args], // P330: 그 하네스의 모델 모양(-m, --model, 설정·env면 없음)
    record: { base: route.type === 'launcher' ? 'launcher' : inherit ? 'parent' : l ? 'rail' : 'bare', launcher: l ? l.name : null, model, modelFrom: override ? 'model' : model ? 'launcher' : null, approvalArgs: approval.args, approvalFrom: approval.from, parentPermissionMode: permissionMode },
  };
}

// ---------- 나무 계산(순수 함수) ----------
// rowOf(id) → { parentSessionId } | null. 사람이 띄운 세션(부모 없음)이 1단계. 닫힌 중간 세션도 따라간다. 고리는 끊는다
export function depthOf(id, rowOf, max = 64) {
  let d = 1; const seen = new Set([id]);
  let cur = rowOf(id);
  while (cur && cur.parentSessionId && !seen.has(cur.parentSessionId) && d < max) { seen.add(cur.parentSessionId); d++; cur = rowOf(cur.parentSessionId); }
  return d;
}
// id가 ancestorId의 자손인가(자기 자신은 아니다)
export function isDescendant(id, ancestorId, rowOf) {
  if (!id || !ancestorId || id === ancestorId) return false;
  const seen = new Set([id]);
  let cur = rowOf(id);
  while (cur && cur.parentSessionId && !seen.has(cur.parentSessionId)) {
    if (cur.parentSessionId === ancestorId) return true;
    seen.add(cur.parentSessionId); cur = rowOf(cur.parentSessionId);
  }
  return false;
}
// rootId 아래의 자손(rows: [{ sessionId, parentSessionId }]). 깊은 것부터(끄는 순서). rel은 rootId에서 몇 단계 아래인지
export function descendantsOf(rootId, rows) {
  const kids = new Map();
  for (const r of rows) { if (!r.parentSessionId) continue; if (!kids.has(r.parentSessionId)) kids.set(r.parentSessionId, []); kids.get(r.parentSessionId).push(r); }
  const out = []; const seen = new Set([rootId]);
  const walk = (id, rel) => { for (const k of kids.get(id) || []) { if (seen.has(k.sessionId)) continue; seen.add(k.sessionId); out.push({ ...k, rel }); walk(k.sessionId, rel + 1); } };
  walk(rootId, 1);
  return out.sort((a, b) => b.rel - a.rel);
}
// 하위 세션 이름. want가 있으면 그대로(이름 규칙), 없으면 <부모>-w<n>(부모 이름이 규칙에 안 맞으면 w<n>)
// P419: 판이 atrium 명령에 돌려주는 글(부른 세션의 언어, Branch.callerLang)
const tb = makeT(BOARD_CLI_TEXTS, 'board-cli');
export function childName({ want, parentName, taken, lang = 'ko' }) {
  if (want) {
    if (!CHILD_NAME_RE.test(want) || want === 'all') throw apiError('bad_request', tb(lang, 'nameRule', { want }));
    if (taken.has(want)) throw apiError('name_taken', tb(lang, 'nameTaken', { want }));
    return want;
  }
  const p = String(parentName || '').toLowerCase();
  const base = CHILD_NAME_RE.test(`${p}-w`) ? `${p.slice(0, 26)}-w` : 'w';
  for (let i = 1; i < 1000; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
  throw apiError('name_taken', tb(lang, 'nameNone'));
}
// K4 자리 계산은 P75부터 tree-line.mjs(lineSlot: 부모 오른쪽 열, 띄운 순서, P200: 상한을 넘으면 오른쪽 새 열). 옛 childSlot(열을 부모 높이 두 배에서 접어 격자로 쌓았다)은 뺐다
// P36: 하위 세션이 신뢰 질문에서 멈췄을 때 부모가 사람에게 할 한 문장
// P41: Claude Code의 StopFailure(model_not_found)는 글 없이 온다. 판이 부모에게 보일 까닭
export const modelErrorText = (model, lang = 'ko') => tb(lang, 'modelError', { model });
export const trustSentence = (name, lang = 'ko') => tb(lang, 'trust', { name }); // P419: 에이전트가 사람에게 그대로 옮기는 문장이라 부른 세션의 언어로
// 부모가 받는 알림 글(명령의 응답에 넣는다. F2 연결 알림과 같은 내용)
// P116: 일 시키기·기다리기·읽기는 판의 atrium 명령(터미널 백엔드와 상관없다). 이름은 판의 세션 이름(주소)이다. paneId는 옛 호출 모양 때문에 받고 쓰지 않는다
// P420: lang은 받는 부모의 언어(주지 않으면 ko). 역할은 받는 쪽 언어의 낱말(roleWord: ko 워커·헤드·동료, 사람이 지은 역할은 그대로)
const nt = makeNoticeT(NOTICE_TEXTS, 'notices');
const withHead = (lines) => [`[Atrium] ${lines[0]}`, ...lines.slice(1)].join('\n');
export function childNotice({ role, agentName, name = agentName, kind = 'claude', depth, lang = 'ko' }) {
  const v = verbLines(name);
  return withHead(nt(lang, 'spawn.child', { name, kind, depth, role: roleWord(role, lang), read: v.read, wait: v.wait, prompt: v.prompt }));
}
// P81: --head로 띄운 세션. 부모의 워커가 아니다(첫 요청 뒤 판이 부모 관계를 뗀다)
export function headNotice({ agentName, name = agentName, kind = 'claude', lang = 'ko' }) {
  return withHead(nt(lang, 'spawn.head', { name, kind }));
}

// P156: --peer로 띄운 동료. 하위 워커가 아니다(child-kill 연쇄에서 빠진다). P204: 결과를 보내오지 않고 한 일은 동료 소식에 남는다
export function peerNotice({ role = PEER_ROLE, agentName, name = agentName, kind = 'claude', lang = 'ko' }) {
  return withHead(nt(lang, 'spawn.peer', { name, kind, role: roleWord(role, lang), rule: peerRule(lang) })); // P204
}

// ---------- 플러그인에 넣는 것(K2) ----------
// P36: 일 맡기기 스킬(delegate)을 판에서 일하는 법 전체를 담은 atrium 스킬로 넓혔다. 이미 돌고 있는 세션은 시작 때 본 목록의 옛 이름 delegate를 부르므로
// skills/delegate/SKILL.md에도 같은 글을 이름만 바꿔 쓴다(그 세션은 새로 생긴 스킬 atrium을 목록에 갖고 있지 않다)
export const SKILL_NAME = 'atrium';
export const LEGACY_SKILL_NAME = 'delegate';
// P418: 스킬 글은 언어별 사전(texts/skill.mjs, ko는 P418 전과 같은 글). lang은 그 플러그인의 언어(빼면 한국어 판, 시험과 옛 호출)
//   절의 까닭: P156 관계 고르기, P204 동료(PEER_RULE), P248 대기열·스티어링, P267 merger, P284 결정 카드, P292 사용자 몫, P295 보내는 때, P304 레인,
//   P334 일 기록, P360 되살리기, P364 힌트는 atrium know로, P380 슬래시 명령·OmO 계획 검토자, P382 --worktree, P384 질문 창은 부모가, P396 판 예약
export function boardSkill(name = SKILL_NAME, lang = 'ko') {
  const description = skillText(lang, name === SKILL_NAME ? 'description' : 'legacyDescription');
  // P169: 옛 이름은 모델이 보는 스킬 목록에서 뺀다(Claude Code 머리글 disable-model-invocation). 사람이 /atrium:delegate로 부르면 그대로 된다
  const hidden = name === SKILL_NAME ? '' : 'disable-model-invocation: true\n';
  return `---\nname: ${name}\ndescription: ${description}\n${hidden}---\n\n${skillText(lang, 'body', { peerRule: briefText(lang, 'peerRule') })}`;
}
export const delegateSkill = () => boardSkill(LEGACY_SKILL_NAME); // P8 이름(시험과 옛 호출)
// 플러그인 bin/: Git Bash(Bash 도구)용 sh와 PowerShell·cmd용 .cmd. 이 판의 node와 명령 파일을 절대 경로로 부른다
// P18: atrium이 본 이름이고, 옛 이름 mtask도 같은 명령이다(P18 전에 띄운 세션의 스킬 글이 mtask child를 말한다)
// P184: atrium 명령의 코드(bin/atrium-child.mjs와 그것이 부르는 src 파일들)를 { '<backend 안 상대 경로>': 글 }로 모은다.
//   판은 이것을 하네스 bin 폴더 안(lib/)에 함께 두고 거기를 부른다. 샌드박스 Codex(승인 모드)는 작업 폴더와 Codex가 권한을 준 폴더만 읽어서,
//   판 코드가 그 밖(개발용 판의 C:\Workspace 등)이면 atrium을 부르지 못했다. 이렇게 하면 판 데이터 폴더만 읽히면 된다
// P380: /branch 응답에 싣는 부른 세션의 종류(atrium 명령이 OmO면 출력에서 위험 낱말을 뺀다, risky-words.mjs)
export const callerKind = (s) => (s ? { kind: s.kind || 'claude', ...(s.flavor ? { flavor: s.flavor } : {}) } : null);
// heavy: 판 설정 testTmpDir이 있으면 세션 env의 ATRIUM_TEST_TMP(npm test의 시험 임시 뿌리 자리, scripts/test-tmp.mjs). 없거나 읽지 못하면 넣지 않는다
export function testTmpEnvOf(b) {
  let v = '';
  try { v = String(b.features.settings.get().testTmpDir || '').trim(); } catch {}
  return v ? { ATRIUM_TEST_TMP: v } : {};
}
export function childBundle(root = BACKEND_ROOT, entry = 'bin/atrium-child.mjs') {
  const out = {};
  const walk = (rel) => {
    if (out[rel] != null) return;
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    out[rel] = text;
    for (const m of text.matchAll(/^\s*import\s[^'"]*?from\s+['"](\.{1,2}\/[^'"]+)['"]/gm)) walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
  };
  walk(entry);
  return out;
}
// P208: <이름>.target은 실행 파일 꾸러미(<이름>.exe, shim-exe.mjs)가 읽는 두 줄(node 경로, atrium-child.mjs 경로)이다.
//   PowerShell·cmd는 PATHEXT 순서로 .exe를 .cmd보다 먼저 찾는다. Git Bash는 확장자 없는 sh 꾸러미를 쓴다
export function childShims({ node = process.execPath, script = path.join(BACKEND_ROOT, 'bin', 'atrium-child.mjs') } = {}) {
  const fwd = (p) => p.split(path.sep).join('/');
  const out = {};
  for (const c of ['atrium', 'mtask']) {
    out[c] = `#!/bin/sh\n# Atrium 보드(P8, P116): 보드가 띄운 세션의 명령. 사용법: ${c} help\nexec "${fwd(node)}" "${fwd(script)}" "$@"\n`;
    out[`${c}.cmd`] = `@echo off\r\nrem Atrium 보드(P8, P116): 보드가 띄운 세션의 명령. 사용법: ${c} help\r\n"${node}" "${script}" %*\r\n`;
    out[`${c}.target`] = `${node}\r\n${script}\r\n`;
  }
  return out;
}

export function attachBranch(b, opts) { return new Branch(b, opts); }

export class Branch {
  constructor(b, { readyWaitMs = READY_WAIT_MS, submitWaitMs = SUBMIT_WAIT_MS, childWaitMs = CHILD_WAIT_MS, gateTrustWaitMs = GATE_TRUST_WAIT_MS, noticeBatchMs = NOTICE_BATCH_MS, lostBatchMs = LOST_BATCH_MS, verbs: verbOpts = {}, news: newsOpts = {}, land: landOpts = null, decisions: decisionsOpts = {}, laneDrive: laneDriveOpts = {} } = {}) {
    this.b = b; this.readyWaitMs = readyWaitMs; this.submitWaitMs = submitWaitMs; this.childWaitMs = childWaitMs; this.gateTrustWaitMs = gateTrustWaitMs;
    this.modelErrors = new Map(); // P41: 세션 ID → 마지막으로 알린 모델 오류(rt.lastError 객체. P55: 시각으로 가리면 같은 밀리초의 다음 오류를 놓친다)
    this.passing = new Set(); // P36: 신뢰 관문을 지나는 중인 세션 ID(claude -w로 다시 띄우는 중)
    this.info = new Map(); // 세션 ID → 하위 세션 기록(sessions.branch)
    this.firstOf = new Map(); // P79: 첫 요청 전달 ID → 하위 세션 ID(들어가지 않으면 부모에게 알린다)
    this.lost = new Map(); // P79: 하위 세션 ID → 들어가지 않은 첫 요청 { status, reason, at, text }(atrium children에 보인다)
    this.lostBatchMs = lostBatchMs; this.lostGroups = new Map(); this.lostClosed = new Set(); // P369: 잃음 알림 묶음(보낸 세션·받는 세션·까닭마다), 닫힌 받는 쪽을 이미 알린 쌍
    this.closed = new Map(); // 닫힌 세션 ID → { parentSessionId, name }(깊이·자손을 셀 때 따라간다)
    this.pending = []; // 만드는 중인 하위 세션의 부모 ID(상한을 동시에 넘지 않게)
    this.pendingNames = new Set(); // 만드는 중인 하위 세션 이름(동시에 같은 이름을 짓지 않게)
    for (const r of b.store.branchRows()) {
      if (r.branch) this.info.set(r.sessionId, r.branch);
      if (r.closedAt) this.closed.set(r.sessionId, { parentSessionId: r.parentSessionId, name: r.name });
    }
    this.byParentKill = new Set(); // P81: 부모의 atrium child-kill로 끄는 세션 ID(닫힘 알림을 보내지 않는다)
    // P81: 연결이 바뀔 때 알림. 닫힘·닫는 중·잠든 세션에는 보내지 않는다(잠든 세션을 이 알림으로 깨우지 않는다)
    this.notices = new NoticeBatcher({
      batchMs: noticeBatchMs,
      canSend: (sid) => { const s = b.sessions.get(sid); return !!s && !(b.killing && b.killing.has(sid)) && !this.asleep(s); },
      format: (lines, sid) => noticeText(lines, noticeLang(b, sid)), // P420: 받는 세션의 언어
      send: (sid, text, lines) => { const d = b.queue.enqueue(sid, text); b.store.addEvent(sid, 'link_notice', { lines, deliveryId: d.deliveryId }); return d; },
      onDrop: (sid, lines) => { if (b.sessions.has(sid)) b.store.addEvent(sid, 'link_notice_dropped', { lines }); },
    });
    this.news = new PeerNews(b, this, newsOpts); // P204: 동료 소식(턴 끝·done 자동 기록, atrium log | news)
    this.decisions = new Decisions(b, this, decisionsOpts); b.decisions = this.decisions; // P284: 결정 카드(atrium ask, 판 API decision.*)
    this.plans = new Plans(b, this); b.plans = this.plans; // P304: 리포별 목표·마일스톤(atrium plan, 판 API plan.*)
    this.planNotes = new PlanNotes(b); b.planNotes = this.planNotes; // P306: 사람이 바꾼 레인을 관리자에게 알림(다음 메시지와 실어 보내기)
    // P317: 띄울 때 받은 판 안내문 판을 세션마다 남기고, 그 뒤 계약에 새 동사가 생기면 다음 전달 앞에 한 줄로 알린다(decisions.mjs attachFront)
    this.briefNotices = new BriefNotices(b, { promptOf: (s) => boardPromptOf(s, s.orch ? (this.permFor(s).scope === 'sub' ? 'sub' : 'free') : null), permOf: (s) => this.permFor(s) }); b.briefNotices = this.briefNotices;
    this.docs = new DocWatch(b, this); b.docs = this.docs; // P257: 문서 점검(일 단위가 done·머리에서 부른다)
    this.units = new WorkUnits(b, this, { noticeBatchMs }); // P180: 일 단위와 시도(bus 처리보다 먼저 만든다). P181: 멈춤 알림도 같은 묶음 시간
    if (b.queue && !b.queue.stale) b.queue.stale = (d) => this.units.staleDelivery(d); // P369: 대기열이 먼저 있는 판(시험). 판은 backend.mjs가 잇는다
    this.workers = new WorkerTools(this); // lean-workers: atrium child-tools(도구 켜고 같은 대화로 다시 열기)
    this.lander = new Lander(b, this.units, landOpts || {}); b.lander = this.lander; // k16: 워커 착지(atrium land, done ok 판정). 2026-12-10: 병합 봇(merger)을 걷어 합치기 길은 이것 하나다
    try { this.lander.retireOldMerges(); } catch (e) { b.log('retire old merges error', e.stack); } // 열린 채 남은 옛 합치기 일을 조용히 닫는다
    if (!(landOpts && landOpts.noStartSweep)) this.lander.startSweep(); // 다 못 지운 워크트리 자리를 다시 지우고, 그 자리에 열린 워크스페이스를 닫는다(wt-leftovers.mjs)
    this.doneClose = new DoneCloser(b, this.units); b.doneClose = this.doneClose; // done-autoclose: 끝난 하위 닫기(시계는 backend.mjs가 켠다)
    this.laneDrive = new LaneDrive(b, laneDriveOpts || {}); b.laneDrive = this.laneDrive; // P501: 켠 레인의 진행 깨우기·멈춤 재촉·멈춤·관리자 없음 카드
    b.bus.on('closed', (s, reason) => {
      this.closed.set(s.sessionId, { parentSessionId: s.parentSessionId || null, name: s.name });
      const told = this.units.onClosed(s, { reason, byParent: this.byParentKill.has(s.sessionId) }); // P181: 열린 일이 있으면 그 상위에게 멈춤(closed) 알림
      this.onClosed(s, reason, told);
      this.news.onClosed(s); // P204
      try { this.decisions.onClosed(s); } catch (e) { b.log('decisions closed error', e.stack); } // P284: 열린 결정 카드는 closed
      try { this.planNotes.onClosed(s); } catch {} // P306: 닫힌 관리자에게 모인 목표 알림은 버린다
      try { this.laneDrive.onClosed(s); } catch {} // P501: 관리자 없음 카드(판정은 미룬다)
    });
    b.bus.on('session', (s, sum) => { this.onSession(s, sum); try { this.units.onSession(s, sum); } catch (e) { b.log('units session error', e.stack); } try { this.news.onSession(s, sum); } catch (e) { b.log('news session error', e.stack); } try { this.decisions.onSession(s, sum); } catch (e) { b.log('decisions session error', e.stack); } try { this.docs.onSession(s, sum); } catch (e) { b.log('docs session error', e.stack); } try { this.lander.onSession(s, sum); } catch (e) { b.log('lander session error', e.stack); } try { this.workers.onSession(s, sum); } catch (e) { b.log('workers session error', e.stack); } try { this.laneDrive.onSession(s, sum); } catch (e) { b.log('lane drive session error', e.stack); } }); // P204: 동료 소식의 턴 끝 // P36: 신뢰 관문. P180: 시도의 턴 끝
    this.verbs = new AgentVerbs(b, this, verbOpts); // P116: atrium prompt | wait | read
    this.handlers = {
      'branch.tree': () => this.tree(),
      ...this.decisions.handlers(), // P284: decision.list | decision.answer | decision.ignore
      ...this.plans.handlers(), // P304: plan.list | plan.get | plan.op | plan.import | plan.export | plan.log
    };
  }
  asleep(s) { return !!(s.rt && s.rt.sleep) || !!(this.b.sleeper && this.b.sleeper.isAsleep && this.b.sleeper.isAsleep(s)); }
  // P81: 하위 세션이 부모의 child-kill이 아닌 까닭(사람이 닫음, 스스로 끝남, 패널 사라짐)으로 닫혔으면 부모에게
  // P159: 받는 쪽은 일 부모(사람이 다른 세션 아래로 옮겼으면 그 세션). 일 부모가 없으면(동료·독립으로 둔 세션) 옛처럼 계보 부모(띄운 짝)에게
  // P181: told = 일 멈춤 알림(closed)을 이미 건 상위. 같은 상위에게 닫힘 알림을 두 번 보내지 않는다
  onClosed(s, reason, told = null) {
    if (this.byParentKill.delete(s.sessionId)) return;
    const pid = this.relIndex().workParentOf(s.sessionId) || s.parentSessionId;
    if (!pid || !this.b.sessions.has(pid) || pid === told) return;
    const lang = noticeLang(this.b, pid); // P420: 받는 일 부모의 언어
    this.notices.add(pid, childClosedLine(s.name, closeWhy(reason, lang), lang));
  }

  // ---------- 판을 찾아가기, 승인 규칙 ----------
  token(sessionId) { return crypto.createHmac('sha256', this.b.apiToken).update(`branch:${sessionId}`).digest('hex'); }
  // P449: 원격 기계 세션의 토큰(앞문에서만 맞는다. 주 포트의 token과 다른 HMAC)
  remoteToken(sessionId) { return remoteTokenOf(this.b.apiToken, sessionId); }
  // P115: token false면 토큰을 빼고 준다(패널에 치는 줄과 셸 기록에 남지 않게. atrium은 데이터 폴더 sessions/<ID>.token을 읽는다)
  envFor(sessionId, { token = true } = {}) {
    const c = this.b.cfg;
    return { ATRIUM_PROFILE: c.profile, ...terminalSessionEnv(c.terminalSession), ATRIUM_PORT: String(c.port), ATRIUM_DATA_DIR: c.dataDir, ATRIUM_SESSION_ID: sessionId, ATRIUM_LANG: sessionLangOf(this.b.sessions && this.b.sessions.get(sessionId), boardLangOfBackend(this.b)), ...(token ? { ATRIUM_SESSION_TOKEN: this.token(sessionId) } : {}), ...testTmpEnvOf(this.b) }; // P416: 세션 언어(띄우기 전이면 판 언어)
  }
  allowRules() { return [...branchAllow(), uploadsReadRule(this.b.cfg.dataDir)]; } // P162: 업로드 자리(붙여 넣은 그림) 읽기
  // writeSessionSettings에 더할 값
  // P211: statusLine(판의 상태 줄 명령, 구독 사용량)
  // P443: compactNotice(압축 뒤 알림 hook): 세션 언어의 판 플러그인 알림 파일과 판의 node
  // clear-card: sessionCard(/clear·압축 뒤 신원 카드 hook): 세션 언어의 판 플러그인 카드 스크립트와 판의 node. 있으면 compactNotice 대신 쓴다
  settingsExtra(sessionId) {
    const sl = this.b.usage ? this.b.usage.claudeStatusLine() : null;
    const env = this.envFor(sessionId);
    const cn = this.b.plugins && this.b.plugins[env.ATRIUM_LANG] && this.b.plugins[env.ATRIUM_LANG].compactNoticeScript;
    const card = this.cardHookFor(sessionId, env.ATRIUM_LANG);
    return { env, allow: this.allowRules(), ...(sl ? { statusLine: sl } : {}), ...(cn ? { compactNotice: { node: process.execPath, script: cn } } : {}), ...(card ? { sessionCard: card } : {}) };
  }
  // clear-card: 신원 카드 hook 값 { node, script } | null(판 플러그인을 아직 쓰지 않았다). lang 없으면 그 세션의 언어
  cardHookFor(sessionId, lang = null) { return cardHookOfBoard(this.b, sessionId, lang); }
  // writeBoardPlugin에 더할 것: 일 맡기기 스킬, atrium 명령(별칭 mtask)
  // P36: atrium 스킬과 옛 이름 delegate(같은 글)
  // P418: lang은 그 플러그인의 언어(판은 en·ko 두 벌을 쓴다)
  pluginExtra(lang = 'ko') { return { skills: { [SKILL_NAME]: boardSkill(SKILL_NAME, lang), [LEGACY_SKILL_NAME]: boardSkill(LEGACY_SKILL_NAME, lang) }, bin: childShims(), lang }; }
  // P8 전에 띄운 판 세션의 설정 파일에도 env와 규칙을 더한다(이어 갈 때 다시 읽힌다). 다른 규칙은 그대로
  // P258: 빠진 판 hook만 더한다(fillBoardHooks). 있는 hook은 그대로
  // P18: 옛 이름의 env(MTASK_*)는 빼고 ATRIUM_*로 바꾼다(옛 데이터 폴더를 가리키는 값이 남지 않게)
  // P116: 판의 규칙(atrium prompt|wait|read)을 더한다. P129: 옛 터미널 명령 규칙은 뺀다
  refreshSettings() {
    let n = 0;
    const rules = this.allowRules();
    for (const s of this.b.sessions.values()) {
      if (!this.b.hooked(s) || !s.settingsPath || !fs.existsSync(s.settingsPath)) continue;
      try {
        const j = JSON.parse(fs.readFileSync(s.settingsPath, 'utf8'));
        const env = this.envFor(s.sessionId);
        const kept = Object.fromEntries(Object.entries(j.env || {}).filter(([k]) => !k.startsWith('MTASK_')));
        const before = (j.permissions && j.permissions.allow) || [];
        const allow = [...new Set([...before, ...rules])].filter((r) => !OLD_TERMINAL_RULE.test(r));
        const sl = this.b.usage ? this.b.usage.claudeStatusLine() : null; // P211: 판의 상태 줄 명령(이어 갈 때 다시 읽힌다)
        const added = fillBoardHooks(j); // P258: 그 뒤에 생긴 판 hook(P173 PreCompact·PostCompact 등)을 그 파일의 판 hook 값으로 채운다. 있는 hook은 그대로
        if (!isSdkSession(s) && upgradeCardHook(j, cardHookOfBoard(this.b, s.sessionId))) added.push('SessionStart'); // clear-card: 옛 압축 hook → 신원 카드 hook
        if (added.length) this.b.log(`branch: hooks added for ${s.name}: ${added.join(', ')}`);
        if (!added.length && JSON.stringify(j.env || {}) === JSON.stringify({ ...kept, ...env }) && allow.length === before.length && allow.every((r, i) => r === before[i]) && (!sl || JSON.stringify(j.statusLine || null) === JSON.stringify(sl))) continue;
        j.env = { ...kept, ...env }; j.permissions = { ...(j.permissions || {}), allow };
        if (sl) j.statusLine = sl; // 순서: 원래 규칙, 새 규칙(빠진 것 없이 같으면 쓰지 않는다)
        fs.writeFileSync(s.settingsPath, JSON.stringify(j, null, 2)); n++;
      } catch (e) { this.b.log(`branch settings refresh failed ${s.name}: ${e.message}`); }
    }
    if (n) this.b.log(`branch: settings refreshed for ${n} session(s)`);
    return n;
  }
  // backend.spawn이 하위 세션을 등록할 때(첫 요약을 보내기 전)
  noteChild(sessionId, info) { this.info.set(sessionId, info); this.b.store.setBranch(sessionId, info); }

  // ---------- 나무 ----------
  rowOf = (id) => {
    const s = this.b.sessions.get(id);
    if (s) return { parentSessionId: s.parentSessionId || null, name: s.name };
    return this.closed.get(id) || null;
  };
  depth(id) { return depthOf(id, this.rowOf); }
  openChildren(parentId) { return [...this.b.sessions.values()].filter((x) => x.parentSessionId === parentId && this.info.has(x.sessionId)); }
  openTotal() { return [...this.b.sessions.values()].filter((x) => this.info.has(x.sessionId)).length; }
  // 세션 요약에 붙인다(창의 머리줄·사이드바)
  // P159: 부모·단계·역할·하위 수는 일 관계(일 부모)를 따른다. 계보 부모는 lineageParentSessionId(relationSummary)에만
  summaryExtra(s) {
    const info = this.info.get(s.sessionId) || null;
    const idx = this.relIndex();
    const wp = idx.workParentOf(s.sessionId);
    const parent = wp ? this.rowOf(wp) : null;
    const child = this.isWorkChild(s.sessionId, wp, idx);
    return { branch: { depth: this.workDepth(s.sessionId, idx), parentSessionId: wp, parentName: shownName(parent), // P66: 보이는 이름
      parentAddress: parent ? parent.name : null, parentOpen: !!(wp && this.b.sessions.has(wp)), child, role: child ? this.workRole(s, wp, idx) : null, order: child && info && wp === (s.parentSessionId || null) ? this.orderOf(s.sessionId) : null, worktree: info ? info.worktree || null : null, gate: info && info.gate ? info.gate : null, children: this.workChildren(s.sessionId, idx).length,
      ...this.relationSummary(s, idx) }, // P156: 일 부모(workParentSessionId), 계보 부모와의 관계(parentRelation), 동료(peers)
      ...(s.orch ? { orch: this.orchSummary(s, idx) } : {}), // P296: 자체 오케스트레이션(카드 표)
      ...(() => { const r = this.units && this.units.recordsOf ? this.units.recordsOf(s.sessionId) : null; return r ? { records: r } : {}; })() }; // P334: 마지막 일 기록(카드의 기록 단추)
  }

  // ---------- P296: 자체 오케스트레이션 세션의 권한 ----------
  // 실제 권한: 성질(s.orch) × 관계(일 부모가 있는 하위인가). 바뀌면(띄울 때, 관계가 바뀔 때) 기록(perm_set 이벤트)하고 요약을 다시 보낸다
  permFor(s, idx = null) {
    if (!s || !s.orch) return permOf({});
    const ix = idx || this.relIndex();
    const wp = ix.workParentOf(s.sessionId);
    const sub = this.isWorkChild(s.sessionId, wp, ix);
    const p = permOf({ orch: s.orch, relation: sub ? 'sub' : 'none', parentId: sub ? wp : null, verbs: ['help', ...VERB_NAMES] });
    this.notePerm(s, p);
    return p;
  }
  notePerm(s, p) {
    if (!this.permKeys) this.permKeys = new Map();
    const k = permKey(p), prev = this.permKeys.get(s.sessionId);
    if (prev === k) return;
    this.permKeys.set(s.sessionId, k);
    try { this.b.store.addEvent(s.sessionId, 'perm_set', { scope: p.scope, allowed: p.allowed, parent: p.parentOnly || null, before: prev || null }); } catch {}
    if (prev !== undefined) { this.b.log(`perm ${s.name}: ${p.scope} (${(p.allowed || []).join(',')})`); if (this.b.broadcastSession) setImmediate(() => { if (this.b.sessions.has(s.sessionId)) this.b.broadcastSession(s, { cause: 'perm' }); }); }
  }
  // 관계가 바뀌었다: 오케스트레이션 세션의 권한을 다시 센다
  recomputePerms() { const idx = this.relIndex(); for (const s of this.b.sessions.values()) if (s.orch) this.permFor(s, idx); }
  permView(s) {
    const rm = remoteMachineOf(s); // P449: 원격 기계 세션의 허용 동사(atrium help·me가 보인다)
    if (rm) { const wp = this.relIndex().workParentOf(s.sessionId); return { orchestrates: false, scope: 'remote', allowed: [...REMOTE_VERBS], parent: wp ? shownName(this.b.sessions.get(wp) || this.rowOf(wp)) : null, machine: rm, reportFallback: null }; }
    const p = this.permFor(s);
    const pn = p.parentOnly ? shownName(this.b.sessions.get(p.parentOnly) || this.rowOf(p.parentOnly)) : null;
    return { orchestrates: p.orchestrates, scope: p.scope, allowed: p.allowed, parent: pn, reportFallback: s.orch ? s.orch.reportFallback || null : null };
  }
  orchSummary(s, idx) {
    const p = this.permFor(s, idx);
    const inner = this.b.sleeper && this.b.sleeper.innerView ? this.b.sleeper.innerView(s) : null;
    const progress = this.b.progress && this.b.progress.view ? this.b.progress.view(s) : null; // P300: 안 진행(읽기 전용)
    return { on: true, via: s.orch.via || null, scope: p.scope, allowed: p.allowed, reportFallback: s.orch.reportFallback || null, inner, progress };
  }
  // 요청을 거절할 까닭 | null. prompt면 받는 세션을 풀어 부모인지 본다
  refusalOf(s, op, body = {}) {
    if (!s || !s.orch) return null;
    const p = this.permFor(s);
    let targetId = null;
    if (op === 'prompt' && p.parentOnly) { try { targetId = this.verbs.target(s, body.name).sessionId; } catch { targetId = null; } }
    const r = opRefusal(p, op, { targetId });
    if (!r) return null;
    const parentName = p.parentOnly ? shownName(this.b.sessions.get(p.parentOnly) || this.rowOf(p.parentOnly)) : null;
    const message = refusalText(r, { parentName, allowed: p.allowed, lang: this.callerLang(s) }); // P423: 거절받는 세션의 언어
    try { this.b.store.addEvent(s.sessionId, 'branch_rejected', { op, why: 'not_permitted', reason: r.why }); } catch {}
    this.b.log(`branch ${op} not permitted for ${s.name} (${r.why})`);
    return { code: 'not_permitted', message, reason: r.why, verb: r.verb, allowed: p.allowed, scope: p.scope, ...(parentName ? { parent: parentName } : {}) };
  }
  tree() {
    // P159: atrium tree는 일 관계 나무(하위는 일 부모 아래, 동료·독립은 맨 위에 서고 동료 이름을 붙인다). lineageParentSessionId는 사실
    const idx = this.relIndex();
    const tlang = noticeBoardLang(this.b); // P420: 역할 낱말은 판 언어(사람의 atrium tree·창)
    const rows = [...this.b.sessions.values()].map((s) => { const wp = idx.workParentOf(s.sessionId); const child = this.isWorkChild(s.sessionId, wp, idx); return { sessionId: s.sessionId, name: s.name, label: s.label || null, parentSessionId: wp, lineageParentSessionId: s.parentSessionId || null, depth: this.workDepth(s.sessionId, idx), child, adopted: !!wp && !child, role: child ? roleWord(this.workRole(s, wp, idx), tlang) : null, order: child && wp === (s.parentSessionId || null) ? this.orderOf(s.sessionId) : null, peers: idx.peersOf(s.sessionId).map((p) => this.b.sessions.get(p.id)).filter(Boolean).map((x) => x.name), state: deriveState(s.rt).state, workspaceKey: s.workspaceKey || null }; });
    return { total: rows.filter((r) => r.child).length, rows }; // P159: 하위 세션 수도 일 관계
  }

  // P75: 띄운 순서(같은 부모 안에서 1, 2, 3…). 띄울 때 기록(info.order)에 남겨 형제가 닫혀도 번호가 겹치지 않는다. P75 전 기록은 띄운 때(at) 차례
  orderOf(sessionId) {
    const info = this.info.get(sessionId);
    if (!info) return null;
    if (info.order) return info.order;
    const sibs = [...this.info.entries()].filter(([, v]) => v.by === info.by && !v.order).sort(([a, x], [c, y]) => (x.at || 0) - (y.at || 0) || String(a).localeCompare(String(c)));
    return sibs.findIndex(([id]) => id === sessionId) + 1;
  }
  nextOrder(parentId) {
    let max = 0;
    for (const [id, v] of this.info) if (v.by === parentId) max = Math.max(max, this.orderOf(id) || 0);
    return max + 1;
  }

  // K4·P75: 하위 세션 노드 자리. backend.spawn이 부른다. 부모와 같은 워크스페이스면 부모 오른쪽 한 열의 끝(형제 띠의 맨 아래 다음), 아니면 null(그 워크스페이스의 빈자리 규칙).
  // P200: 부모에게 가까운 빈 칸, 상한(LINE_REACH) 밖이면 오른쪽 새 열(다른 노드를 옮기지 않는다. 부모 나무가 길어져 생기는 겹침은 spawn 뒤 reflowLines가 뒤 형제를 민다).
  // worktree를 주면(--worktree 워커) 상자가 들어설 테두리(이름표와 여백)까지 비워 두고 노드는 그 안에 놓는다. 노드는 본 저장소 쪽에 두고,
  // 워크트리가 생기면 상자가 그 노드 자리를 감싼다(worktrees.mjs). 그래서 상자도 줄에 선다
  // P175: peer(atrium child --peer)면 정리(arrangeTree P177)가 줄 자리와 크기: 짝(부모)과 같은 크기 단계, 짝의 나무 바로 아래(짝과 같은 x).
  //   짝이 누군가의 하위면 같은 줄의 형제 사이만큼, 뿌리면 나무 사이만큼 띄운다. 다른 노드는 옮기지 않는다(답에 peer: true → spawn이 줄 밀기를 하지 않는다)
  placeChild(parentId, wsKey, { worktree = null, peer = false } = {}) {
    const b = this.b;
    const parent = b.sessions.get(parentId);
    if (!parent || parent.workspaceKey !== wsKey) return null;
    const pn = b.store.nodes().find((n) => n.session_id === parentId);
    if (!pn) return null;
    const every = canvasItems(b);
    const ak = areaOfNode(b, parentId, every); // P27: 부모가 든 영역(워크트리 상자일 수 있다)
    // P350: 피할 것은 같은 워크스페이스의 것만. 다른 영역은 띄운 뒤 영역 겹침 풀기(settleRegions)가 영역째 민다.
    //   전에는 이웃 영역의 노드도 막는 것으로 봐서 열이 쉽게 막히고, 막히면 판 끝까지 내려갔다
    const all = every.filter((i) => (i.wsKey || null) === (wsKey || null));
    const inBox = !worktree && isBoxKey(ak); // 워크트리 없는 하위 세션은 부모의 상자 안에 든다
    const pd = dockOf(b, parentId);
    const pRect = pd ? dockOuter(b, pd) : pn;
    const tree = lineTree(b, wsKey, every);
    const pid = tree.blockOf.get(parentId);
    if (peer) {
      const ps = { w: pn.w, h: pn.h }; // 짝의 크기 그대로(단계 열쇠와 비율도)
      const idx = this.relIndex();
      const wp = idx.workParentOf(parentId);
      const sib = !!(wp && wp !== parentId && b.sessions.has(wp) && (b.sessions.get(wp).workspaceKey || null) === wsKey);
      const frame = worktree ? boxFrame({ x: 0, y: 0, ...ps }) : ps;
      const obstacles = all.filter((i) => !(inBox && i.box === ak));
      const band = pid ? bandOf(tree, pid) : pRect;
      const at = peerSlot({ partner: pRect, band, size: frame, obstacles: [...obstacles, pRect], gap: sib ? LINE_GAP_Y : LINE_GAP_Y * 2 });
      if (!at) return null;
      const pos = worktree ? frameInner(at) : at;
      return { x: Math.round(pos.x), y: Math.round(pos.y), w: pn.w, h: pn.h, size: pn.size ?? null, aspect: pn.aspect ?? null, area: inBox ? parseArea(ak).wt : '', peer: true, ...(at.push ? { push: true } : {}) };
    }
    const size = SIZE_STEPS[CHILD_SIZE];
    // 이미 줄에 선 형제의 띠: 부모와 다른 블록이면 그 블록의 나무째, 부모 블록 안(부모 상자 안의 형제)이면 그 노드
    const kidIds = this.openChildren(parentId).map((x) => x.sessionId);
    const bands = [];
    const seen = new Set();
    for (const k of kidIds) {
      const bid = tree.blockOf.get(k);
      const one = bid === pid ? k : bid; // P362: 부모 상자 안의 형제는 노드마다(전에는 상자 블록 하나로 보아 첫 형제만 세었고, 새 하위가 둘째 형제 위에 섰다)
      if (!bid || seen.has(one)) continue;
      seen.add(one);
      const r = bid === pid ? all.find((i) => i.kind === 'node' && i.id === k) : bandOf(tree, bid);
      if (r && r.x >= pRect.x + pRect.w - 1) bands.push(r);
    }
    const frame = worktree ? boxFrame({ x: 0, y: 0, ...size }) : { w: size.w, h: size.h };
    const obstacles = all.filter((i) => !(inBox && i.box === ak) && !(i.kind === 'node' && i.id === parentId)); // P35: 부모 상자 안에 놓을 때 그 상자 자신은 피하지 않는다
    const pins = pinnedIds(b);
    const at = lineSlot({ parent: pRect, bands, size: frame, obstacles: [...obstacles, pRect], keep: true, pinned: all.filter((i) => i.kind === 'node' && pins.has(i.id)) }); // P350(2단계): 정리 모양 지키기(정리가 놓을 자리), 핀 꽂힌 노드는 피한다
    if (!at) return null;
    const pos = worktree ? frameInner(at) : at;
    return { x: Math.round(pos.x), y: Math.round(pos.y), w: size.w, h: size.h, size: CHILD_SIZE, aspect: '16:9', area: inBox ? parseArea(ak).wt : '', ...(at.push ? { push: true } : {}) };
  }

  // ---------- HTTP: 하위 세션 명령 ----------
  // POST /branch/child | /branch/children | /branch/kill. 머리글 X-MT-Session(부르는 세션 ID), Authorization: Bearer <세션 토큰>
  // P449: remote = { machine }이면 원격 앞문(remote/front.mjs)에서 온 요청이다. 원격 세션 토큰·그 기계의 세션·허용 동사만 받는다
  handleHttp(req, res, remote = null) {
    const url = req.url.split('?')[0];
    if (req.method !== 'POST' || !url.startsWith('/branch/')) return false;
    const op = url.slice('/branch/'.length);
    // 2026-11-07: 답을 기다리는 요청(atrium child는 하위 세션이 준비될 때까지 붙잡는다)을 모아 두고, 백엔드가 끝날 때 바로 답한다(abortInflight)
    if (!this.inflight) this.inflight = new Set();
    this.inflight.add(res);
    res.once('close', () => this.inflight.delete(res));
    const chunks = []; let size = 0, tooBig = false;
    req.on('data', (d) => { size += d.length; if (size > BODY_MAX) tooBig = true; else chunks.push(d); });
    req.on('end', async () => {
      const send = (status, obj) => { if (!res.headersSent) { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); } };
      const boardLang = boardLangOfBackend(this.b); // P419: 세션을 알기 전의 글은 판 언어
      if (tooBig) return send(413, { lang: boardLang, error: { code: 'too_big', message: tb(boardLang, 'tooBig') } });
      let body = {};
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch { return send(400, { lang: boardLang, error: { code: 'bad_json', message: tb(boardLang, 'badJson') } }); }
      const caller = remote ? this.remoteAuth(req.headers, op, remote.machine) : this.auth(req.headers, op);
      if (caller.error) return send(caller.status, { lang: caller.lang || boardLang, error: caller.error });
      const lang = this.callerLang(caller.s); // P419: 응답 봉투에 부른 세션의 언어(atrium 명령이 판에 묻기 전 글과 판이 지은 글을 맞춘다)
      // P296: 오케스트레이션 세션은 허용 동사만(보드가 막는다. 안내 글만으로는 부족하다)
      const refused = remote ? this.remoteRefusalOf(caller.s, op, body, remote.machine) : this.refusalOf(caller.s, op, body);
      if (refused) return send(403, { caller: callerKind(caller.s), lang, error: refused });
      try {
        if (remote && this.b.remoteWt && (body.records != null || body.brief != null)) body = await this.b.remoteWt.stageBody(caller.s, body, lang); // P450: 원격 경로의 기록·지시서는 판이 ssh로 읽어 판 데이터 폴더에 둔다
        const result = await runJob(`command ${op.slice(0, 40)}`, () => this.dispatch(op, caller.s, body, res));
        send(200, { result, board: { terminalSession: this.b.cfg.terminalSession, port: this.b.cfg.port }, caller: callerKind(caller.s), lang }); // P380: 부른 세션의 종류(OmO면 atrium 명령이 출력을 거른다)
      } catch (e) {
        if (!e.code) this.b.log(`branch ${op} failed: ${e.stack}`);
        send(['not_parent', 'not_sub', 'not_linked', 'user_set'].includes(e.code) ? 403 : e.code === 'not_found' ? 404 : 400, { caller: callerKind(caller.s), lang, error: { code: e.code || 'error', message: errText(e, lang), /* P423: 글 열쇠(text-error.mjs)가 있으면 부른 세션의 언어로 */ ...(e.limit ? { limit: e.limit, now: e.now } : {}), ...(e.candidates ? { candidates: e.candidates } : {}), ...(e.problems ? { problems: e.problems } : {}), ...(e.parent ? { parent: e.parent } : {}) } }); // P304: 계획 가져오기의 문제 목록, 거절의 부모
      }
    });
    return true;
  }
  // 백엔드가 끝날 때(업데이트, 다시 띄우기): 아직 답하지 않은 /branch 요청에 다시 시작한다고 답한다. 열린 연결이 http.close를 붙잡아
  // 업데이트의 바꾸기가 옛 백엔드를 기다리다 포기한 일이 있었다(2026-11-07)
  abortInflight() {
    const msg = tb(boardLangOfBackend(this.b), 'restarting');
    let n = 0;
    for (const res of [...(this.inflight || [])]) {
      if (res.headersSent || res.writableEnded) continue;
      try { res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', connection: 'close' }); res.end(JSON.stringify({ error: { code: 'backend_restarting', message: msg } })); n++; } catch {}
    }
    if (this.inflight) this.inflight.clear();
    return n;
  }
  auth(headers, op) {
    const sid = String(headers['x-mt-session'] || '');
    const s = this.b.sessions.get(sid);
    if (!s) return { status: 404, error: { code: 'not_on_board', message: tb(boardLangOfBackend(this.b), 'notOnBoard', { board: this.b.cfg.terminalSession }) } };
    const given = String(headers.authorization || '').replace(/^Bearer /, '');
    const want = this.token(sid);
    const ok = given.length === want.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(want));
    if (!ok) { this.b.store.addEvent(sid, 'branch_rejected', { op, why: 'bad token' }); return { status: 401, lang: this.callerLang(s), error: { code: 'bad_token', message: tb(this.callerLang(s), 'badToken') } }; }
    // P115: hook 유무가 아니라 세션 토큰으로 본다(판이 띄운 에이전트 세션이면 종류와 상관없이). 셸은 에이전트가 아니다
    if ((s.kind || 'claude') === 'shell') return { status: 403, lang: this.callerLang(s), error: { code: 'not_board_session', message: tb(this.callerLang(s), 'shellSession') } };
    // P449: 원격 기계의 세션은 주 포트로 부르지 않는다(그 기계의 앞문으로만)
    if (remoteMachineOf(s)) { this.b.store.addEvent(sid, 'branch_rejected', { op, why: 'remote session on main port' }); return { status: 403, lang: this.callerLang(s), error: { code: 'remote_session', message: tb(this.callerLang(s), 'remoteSession') } }; }
    return { s };
  }
  // P449: 원격 앞문의 인증. 그 기계의 판 세션이고 원격 세션 토큰이 맞아야 한다(주 포트 토큰은 여기서 맞지 않는다)
  remoteAuth(headers, op, machine) {
    const sid = String(headers['x-mt-session'] || '');
    const s = this.b.sessions.get(sid);
    if (!s) return { status: 404, error: { code: 'not_on_board', message: tb(boardLangOfBackend(this.b), 'notOnBoard', { board: this.b.cfg.terminalSession }) } };
    if (s.closedAt) return { status: 404, error: { code: 'not_on_board', message: tb(this.callerLang(s), 'notOnBoard', { board: this.b.cfg.terminalSession }) } };
    if (remoteMachineOf(s) !== machine) { this.b.store.addEvent(sid, 'branch_rejected', { op, why: 'wrong machine', machine }); return { status: 403, lang: this.callerLang(s), error: { code: 'wrong_machine', message: tb(this.callerLang(s), 'remoteWrongMachine', { machine }) } }; }
    const given = String(headers.authorization || '').replace(/^Bearer /, '');
    if (!tokenMatches(given, this.remoteToken(sid))) { this.b.store.addEvent(sid, 'branch_rejected', { op, why: 'bad remote token', machine }); return { status: 401, lang: this.callerLang(s), error: { code: 'bad_token', message: tb(this.callerLang(s), 'badToken') } }; }
    if ((s.kind || 'claude') === 'shell') return { status: 403, lang: this.callerLang(s), error: { code: 'not_board_session', message: tb(this.callerLang(s), 'shellSession') } };
    return { s };
  }
  // P449: 원격 세션이 말할 수 있는 세션(일 부모·동료·역할 연결)
  linkedIds(s) {
    const idx = this.relIndex();
    const ids = new Set();
    const wp = idx.workParentOf(s.sessionId);
    if (wp) ids.add(wp);
    for (const p of idx.peersOf(s.sessionId)) ids.add(p.id);
    for (const l of this.b.store.links()) if (!l.removedAt && l.role && (l.from === s.sessionId || l.to === s.sessionId)) ids.add(l.from === s.sessionId ? l.to : l.from);
    ids.delete(s.sessionId);
    return ids;
  }
  // P449: 원격 앞문의 거절 | null. 허용 동사(REMOTE_OPS)만, prompt·read는 이어진 세션에만
  remoteRefusalOf(s, op, body = {}, machine) {
    const lang = this.callerLang(s);
    const allowed = REMOTE_VERBS.filter((v) => v !== 'help').map((v) => `atrium ${v}`).join(', ');
    const verb = OP_VERB_NAME[op] || op;
    const reject = (reason, message) => {
      try { this.b.store.addEvent(s.sessionId, 'branch_rejected', { op, why: 'not_permitted', reason, machine }); } catch {}
      this.b.log(`branch ${op} refused for remote ${s.name} on ${machine} (${reason})`);
      return { code: 'not_permitted', message, reason, verb, allowed: [...REMOTE_VERBS], scope: 'remote', machine };
    };
    if (!REMOTE_OPS.includes(op)) return reject('remote', tb(lang, 'remoteRefused', { verb, machine, allowed }));
    if (LINKED_OPS.includes(op)) {
      let t = null; try { t = this.verbs.target(s, body.name); } catch { t = null; } // 없는 이름은 그 동사가 알맞은 오류로 답한다
      if (t && t.sessionId && !this.linkedIds(s).has(t.sessionId)) return reject('target', tb(lang, 'remoteTarget', { verb, machine, name: t.name || String(body.name || '') }));
    }
    return null;
  }
  // P419: atrium 명령에 돌려주는 글의 언어(부른 세션의 언어. 세션이 없으면 판 언어)
  callerLang(s) { return sessionLangOf(s, boardLangOfBackend(this.b)); }
  dispatch(op, s, body, res) {
    if (op === 'card') return cardVerb(this, s, body, this.callerLang(s)); // clear-card: SessionStart hook이 부른다(에이전트 명령이 아니라 그 턴의 마지막 판 명령으로 세지 않는다)
    try { this.units.stops.noteCommand(s.sessionId, op); } catch {} // P281: 그 턴의 마지막 판 명령(멈춤 알림 줄이기)
    if (op === 'child') return this.spawnChild(s, body, res);
    if (op === 'children') return this.listChildren(s, body);
    if (op === 'kill') return this.killChild(s, body);
    if (op === 'tools') return this.workers.verb(s, body); // lean-workers: atrium child-tools
    if (op === 'wake') return this.wakeAgent(s, body); // P21(D4)
    if (op === 'wait') return this.waitChild(s, body); // P36
    if (op === 'models') return this.listModels(s, body); // P41
    if (op === 'me') return this.me(s); // P81
    if (op === 'prompt') return this.verbs.prompt(s, body, res); // P116: atrium prompt
    if (op === 'cancel') return this.verbs.cancel(s, body); // P440: atrium cancel(내가 보낸 대기 글 거두기)
    if (op === 'inbox') return this.verbs.inbox(s, body); // P440: atrium inbox(나에게 온 대기 글을 스스로 꺼내 받기)
    if (op === 'turn') return this.verbs.wait(s, body, res); // P116: atrium wait(옛 /branch/wait는 child-wait)
    if (op === 'read') return this.verbs.read(s, body); // P116: atrium read
    if (op === 'relate') return this.relateVerb(s, body); // P156: atrium relate
    if (op === 'done') { const r = this.units.doneVerb(s, body); try { if (this.b.know) this.b.know.touch(s.workspaceKey); } catch {} return r; } // P180: atrium done ok|failed "<글>". P364: 색인이 있으면 뒤에서 고쳐 둔다
    if (op === 'guide') return this.guideVerb(s, body); // P182: atrium guide [주제]
    if (op === 'land') return this.lander.verb(s, body); // k16: atrium land [<워커>]
    if (op === 'heavy') return this.b.heavy ? this.b.heavy.verb(s, body) : Promise.reject(apiError('unavailable', 'heavy turns are not available on this board')); // heavy: atrium heavy(무거운 작업 차례)
    if (op === 'merge') throw Object.assign(new Error(twork(this.callerLang(s), 'mergerRemoved', { what: 'atrium merge go' })), { code: 'merger_removed' }); // 2026-12-10: 걷은 병합 봇의 동사(옛 CLI)
    if (op === 'item') return this.units.item(s, body); // P180: atrium item
    if (op === 'items') return this.units.items(s, body); // P180: atrium items
    if (op === 'log') return this.news.logVerb(s, body); // P204: atrium log "<한 줄>"
    if (op === 'news') return this.news.newsVerb(s, body); // P204: atrium news [<이름>] [--all]
    if (op === 'ask') return this.decisions.askVerb(s, body); // P284: atrium ask "<질문>" | --done <번호> | --list
    if (op === 'todo') return this.decisions.todoVerb(s, body); // P292: atrium todo "<할 일>" [--cmd …] [--check] [--later …] [--tell] | --done <번호> | --list
    if (op === 'plan') return this.plans.verb(s, body); // P304: atrium plan …
    if (op === 'revive') return this.reviveVerb(s, body); // P360: atrium revive <이름|ID>
    if (op === 'fork') return this.forkVerb(s, body); // P360: atrium fork <이름|ID> [--launcher …]
    if (op === 'answer') return this.b.childAsks ? this.b.childAsks.answerVerb(s, body) : Promise.reject(apiError('unavailable', tb(this.callerLang(s), 'noAnswerVerb'))); // P384: 하위의 질문 창에 답하기(일 부모만)
    if (op === 'know') return this.b.know ? this.b.know.verb(s, body) : Promise.reject(apiError('unavailable', tb(this.callerLang(s), 'noKnowVerb'))); // P364: 작업 지식 찾기
    if (op === 'schedule') return this.b.features && this.b.features.schedules ? this.b.features.schedules.verb(s, body) : Promise.reject(apiError('unavailable', tb(this.callerLang(s), 'noScheduleVerb'))); // P396: 판 예약(자기·일 하위)
    if (op === 'docs') return this.docs.verb(s, body); // P257: atrium docs(문서 점검 결과). P346: init|on|off(지휘 세션만)
    if (op === 'usage') return this.b.usage ? this.b.usage.get() : { providers: {}, alertsOn: false, at: Date.now() }; // P211: atrium usage
    if (op === 'perm') return this.permView(s); // P296: 이 세션의 허용 동사(atrium help가 묻는다)
    if (op === 'usage-report') { // P211: 판의 상태 줄 명령이 알린 사용량. P359: API 키로 도는 세션(중계기)의 값은 구독 알약에 세지 않는다
      const sid = body.input && typeof body.input === 'object' ? body.input.session_id : null;
      const ss = (s && s.billing ? s : null) || (sid ? this.b.sessions.get(String(sid)) : null);
      if (ss && (ss.billing === 'api' || ss.billing === 'sdk')) return { ok: false, skipped: ss.billing }; // P363: SDK 세션도
      if (s && s.kind === 'agy' && body.input && typeof body.input === 'object' && typeof this.b.noteAgyStatusModel === 'function') { try { this.b.noteAgyStatusModel(s, body.input.model); } catch {} } // k14: AGY 지금 모델(/model 뒤 응답 전에도)
      if (s && s.kind === 'agy' && body.input && typeof body.input === 'object' && body.input.conversation_id && typeof this.b.noteAgyConv === 'function') { try { this.b.noteAgyConv(s, body.input.conversation_id, { by: 'statusline_report' }); } catch {} } // AGY /clear·/new 뒤 새 대화 ID 즉시 갱신(로컬·원격 공통)
      const live = !!(s && s.rt && s.rt.term && s.rt.term.status === 'working'); // usage-rework: 일하는 세션의 값만 "지금 값"(쉬는 세션이 같은 값을 다시 알려도 받은 때를 새로 하지 않는다)
      return this.b.usage ? this.b.usage.report(String(body.kind || ''), body.input, body.account || null, { machine: remoteMachineOf(s), live, session: s ? s.sessionId : null }) : { ok: false }; // P428: 상태 줄 명령이 본 계정, 답에 그 계정의 합친 값(line). P451: 원격 기계 세션의 값은 그 기계 칸에만
    }
    throw apiError('unknown_op', tb(this.callerLang(s), 'unknownOp', { op }));
  }

  // P360: atrium revive·fork. 사람이 시킬 때만(안내). 결과에 사람이 읽을 줄(lines)을 붙인다
  async reviveVerb(s, o = {}) {
    const x = await reviveSession(this.b, String(o.name || ''), { by: `agent:${s.name}` });
    return { ...x, lines: reviveLines(x, this.callerLang(s)) };
  }
  async forkVerb(s, o = {}) {
    const x = await forkSession(this.b, String(o.name || ''), { launcher: o.launcher || null, name: o.as || null, model: o.model || null, effort: o.effort || null, peer: !!o.peer, caller: s });
    return { ...x, lines: forkLines(x, this.callerLang(s)) };
  }
  // P182: atrium guide [주제]. 판의 일반 안내(help --long)는 CLI가 붙인다. P269: rig 안내는 걷어 냈다
  // P504: atrium guide lane은 레인 관리자 안내(lane-guide.md). 2026-12-10: guide merger는 걷었다(병합 봇이 없다)
  guideVerb(s, o = {}) {
    if (o.topic === 'merger') throw Object.assign(new Error(twork(this.callerLang(s), 'mergerRemoved', { what: 'atrium guide merger' })), { code: 'merger_removed' });
    if (o.topic === 'lane') return { lane: { text: readLaneGuide(this.units ? this.units.langOf(s) : 'en') } }; // P504: 레인 관리자 안내(lane-guide.md). P513: 부른 세션의 언어(lane-guide.ko.md)
    return {};
  }
  // K1: 하위 세션 만들기. o: { name, prompt, role, cwd(절대 경로), worktree, model, kind, wait }
  async spawnChild(parent, o = {}, res = null) {
    const b = this.b;
    b.requireTerminal();
    // P21(D4): 잠든 자기 하위 세션의 이름이면 새로 만들지 않고 깨운다(첫 지시가 있으면 깬 뒤 보낸다)
    const asleep = o.name && [...b.sessions.values()].find((x) => x.name === String(o.name).replace(/^@/, '') && x.parentSessionId === parent.sessionId && (x.rt.sleep || (b.sleeper && b.sleeper.wakes.has(x.sessionId))));
    if (asleep && o.moderator && !isModeratorInfo(this.info.get(asleep.sessionId))) throw apiError('bad_request', tb(this.callerLang(parent), 'moderatorTurn', { name: asleep.name })); // 떠 있는 세션을 모더레이터로 바꾸지 않는다
    if (asleep) return this.wakeAgent(parent, { name: asleep.name, prompt: o.prompt, ...(o.items != null ? { items: o.items, plan: o.plan } : {}) }); // P500: --item도 함께
    // P81: --head는 부모의 워커가 아니라 따로 일을 이끄는 세션이다. 워크트리는 리드가 합칠 브랜치를 만드는 워커의 방식이라(합치는 것은 띄운 쪽) 함께 받지 않는다
    const head = !!o.head;
    const lang = this.callerLang(parent); // P419
    if (head && o.worktree) throw apiError('bad_request', tb(lang, 'headWorktree'));
    // P156: --peer는 동료로 띄운다(계보는 남고 일 관계는 동료). 헤드는 띄운 뒤 떼는 세션이라 함께 받지 않는다
    const peer = !!o.peer;
    if (head && peer) throw apiError('bad_request', tb(lang, 'headPeer'));
    const relation = peer ? 'peer' : 'sub';
    // 모더레이터: 제 워크트리의 브랜치(묶음 브랜치)에 워커들이 착지한다. 맨 위 세션만 띄운다(모더레이터·워커 아래에는 없다)
    const moderator = !!o.moderator;
    if (moderator) {
      if (!o.worktree || head || peer || o.machine || (o.role != null && o.role !== '')) throw apiError('bad_request', tb(lang, 'moderatorFlags'));
      if (this.relIndex().workParentOf(parent.sessionId) || isModeratorInfo(this.info.get(parent.sessionId))) throw apiError('not_top', tb(lang, 'moderatorTop'));
    }
    const role = moderator ? MODERATOR_ROLE : o.role == null || o.role === '' ? (head ? HEAD_ROLE : peer ? PEER_ROLE : DEFAULT_ROLE) : String(o.role).trim();
    if (!ROLE_RE.test(role)) throw apiError('bad_request', tb(lang, 'roleBad'));
    if (o.kind != null && o.kind !== '') o = { ...o, kind: String(o.kind).toLowerCase() }; // P380: 종류 이름은 소문자로 맞춘다(OmO 세션은 출력에서 대문자 표기를 본다)
    if (o.kind === 'shell') throw apiError('bad_request', tb(lang, 'shellChild'));
    // P447: --machine(원격 기계). 원격은 AGY만, 폴더는 원격 posix 경로(빼면 원격 홈), 헤드는 받지 않는다
    // P450: --machine과 --worktree를 함께 주면 원격 워크트리 하위다. 그때 --cwd는 이 PC의 저장소 폴더(빼면 부모 폴더)고, 판이 원격에 클론·워크트리를 판다(remote/remote-wt-board.mjs)
    const machine = o.machine ? String(o.machine) : null;
    let remoteWt = !!(machine && o.worktree);
    if (machine && head) throw apiError('bad_request', tb(lang, 'machineHead'));
    if (machine) this.machineGate(machine, lang); // P453: 꺼짐·모르는 기계·끊김을 판 언어로(고칠 곳과 등록된 기계 이름)
    if (machine && !o.kind && !o.launcher) o = { ...o, kind: 'agy' };
    // P41: 무엇으로 띄우는가(호출자, 말로 한 모델 이름 풀기, 부모의 게이트웨이 물려받기)
    const route = await this.routeOf(parent, o);
    const kind = route.kind;
    const claude = kind === 'claude';
    if (kind === 'shell') throw apiError('bad_request', tb(lang, 'shellChild'));
    // lean-workers: Claude Code 하위(헤드·원격 빼고)는 가볍게 띄운다(사용자 플러그인 끔·MCP 끔·Workflow 뺌, --mcp·--plugin·--full로 켬). --keep은 착지 뒤에도 닫지 않는 오래 쓰는 워커
    const toolNames = [...nameList(o.mcp), ...nameList(o.plugin)];
    if (badNames(toolNames).length) throw apiError('bad_request', tb(lang, 'toolNameBad', { names: badNames(toolNames).join(', ') }));
    const worker = claude && !head && !machine ? workerSpec(o, this.settingsNow()) : o.keep ? { keep: true } : null;
    // 묶음의 워크트리 워커는 부모 워크트리 안이 아니라 부모를 띄운 폴더(주 체크아웃)에서 띄운다: Claude Code는 워크트리 안에서 친 claude -w를 신뢰가 없다며 거절할 수 있다
    //   (2.1.358 실측: 신뢰 기록과 실제 폴더의 대소문자가 달랐다. 부모도 그 폴더에서 -w로 떴다). 워크트리가 생기는 자리는 같다
    const inBundle = o.worktree && !o.cwd && !machine && claude && this.lander && (this.lander.bundles.ownRef(parent.sessionId) || this.lander.bundles.storedRef(parent.sessionId));
    const modAt = inBundle && parent.cwd && fs.existsSync(parent.cwd) ? await gitProbe(parent.cwd) : null; // 띄운 폴더가 이미 워크트리면(판이 만든 codex 워크트리, 모더레이터의 트리를 함께 쓰는 하위) 주 체크아웃
    const modDir = modAt && modAt.isRepo ? (modAt.isWorktree ? modAt.mainRoot : parent.cwd) : null;
    const pcwd = modDir && fs.existsSync(modDir) ? modDir : parent.rt.cwd && fs.existsSync(parent.rt.cwd) ? parent.rt.cwd : parent.cwd;
    const home = machine && b.machines ? b.machines.homeOf(machine) : null;
    // P454: --cwd·--worktree 없는 원격 하위(이 PC 부모)의 기본 자리: 부모 폴더가 경로 대응에 걸리면 그 원격 폴더 → 커밋 있는 저장소면 원격 워크트리(이름은 하위 이름) → 원격 홈(경고 줄)
    const remotePlace = machine && !o.cwd && !o.worktree && !remoteMachineOf(parent) ? await this.remotePlaceOf(machine, pcwd) : null;
    if (remotePlace && remotePlace.via === 'worktree') remoteWt = true;
    let cwd = machine && !remoteWt ? (remotePlace && remotePlace.via === 'map' ? remotePlace.remote : remotePath(o.cwd || '~', home)) : o.cwd ? path.resolve(pcwd, String(o.cwd)) : pcwd;
    if (machine && !remoteWt && !cwd) throw apiError('bad_request', tb(lang, 'machineCwd', { name: machine, cwd: o.cwd || '~' })); // P453: 판 언어
    if ((!machine || remoteWt) && (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory())) throw apiError('bad_request', tb(lang, 'noFolder', { cwd: o.cwd }));
    let worktree = o.worktree ? String(o.worktree) : null; // P454: 저절로 원격 워크트리면 아래에서 하위 이름
    if (worktree && !WORKTREE_RE.test(worktree)) throw apiError('bad_request', tb(lang, 'wtName', { wt: worktree }));
    // P382: Claude Code가 아닌 하네스는 판이 git worktree add로 만든 폴더에서 띄운다(child-worktree.mjs). omo는 주 체크아웃이면 경고 한 줄
    const probe = (worktree && !remoteWt) || kind === 'omo' ? await gitProbe(cwd) : null;
    let warning = omoMainWarning({ kind, worktree, probe, lang }); // P423: 부른 부모의 언어. P454: 원격 홈 경고 줄을 더한다
    if (worktree && !remoteWt && !probe.isRepo) throw apiError('bad_request', tb(lang, 'wtRepo', { cwd }));
    // P36: 커밋이 없는 저장소는 워크트리를 만들 곳이 없다. 판과 명령은 빈 커밋을 대신 만들지 않는다
    if (worktree && !repoHasCommit(cwd)) throw apiError('needs_commit', tb(lang, 'needsCommit', { repo: cwd.split(path.sep).join('/') }));
    // Claude Code는 신뢰를 받지 않은 저장소에서 -w를 신뢰 대화상자 없이 거부하고 바로 끝난다("Workspace trust not yet accepted", P8·P36 시험).
    // P36: 미리 거부하지 않고 신뢰 관문으로 띄운다(그 저장소에서 claude를 띄워 신뢰 질문을 노드에 보이고, 사람이 답하면 claude -w로 다시 띄운다)
    const gate = worktree && claude && !route.sdk && predictTrust(cwd, b.cfg.claudeJson).needsTrust ? worktree : null; // P363: SDK 세션(claude -p)은 신뢰 화면이 없다(관문 없이 -w)
    // P41: 모델은 풀린 값(호출자면 호출자의 모델). 빼면 부모의 것
    // P96: 다른 종류(codex 등)는 판 레일의 그 종류 호출자를 바탕으로 띄우고, 부모의 권한 모드를 그 하네스의 승인 인자로 옮긴다
    const other = claude ? null : otherKindPlan({ route, permissionMode: parent.permissionMode || 'manual', lists: this.launchersData() });
    const inh = inheritedModel(parent);
    const model = other ? other.model : route.sdk && o.model ? String(o.model) : route.type === 'launcher' ? route.launcher.model || null : route.type === 'model' || route.type === 'gateway' ? route.model : claude && (parent.kind || 'claude') === 'claude' ? (route.type === 'inherit-gateway' ? parent.model || null : inh.model) : null; // P185: 다른 종류 부모(codex)의 모델 이름을 Claude Code에 물려주지 않는다
    if (model && !isModelName(model)) throw apiError('bad_request', tb(lang, 'modelBad', { model }));
    const launcherEffort = route.type === 'launcher' && harnessOf(route.launcher.harness).fields.includes('effort') ? route.launcher.effort || null : null;
    const effort = claude ? (o.effort ? String(o.effort) : route.type === 'launcher' ? launcherEffort : inh.effort) : null; // P36: --effort, 빼면 물려받는다. P41: 호출자면 호출자의 것
    if (effort && !EFFORTS.includes(effort)) throw apiError('bad_request', tb(lang, 'effortBad', { list: EFFORTS.filter(Boolean).join(', '), effort }));
    // P208: 다른 종류에 준 --effort는 판의 띄우기 길(backend spawn, effortArgsOf)이 그 하네스 인자로 옮긴다(Codex -c model_reasoning_effort, 호출자 인자를 이긴다).
    //   여기서는 띄우기 전에 값을 검사하고 응답에 보일 인자·"무시했다" 줄을 만든다
    const otherEffort = !claude && o.effort ? String(o.effort) : null;
    const effortPlan = otherEffort ? effortArgsOf(kind, otherEffort, other.args) : null;
    const prompt = o.prompt == null ? null : String(o.prompt);
    if (prompt != null && !prompt.trim()) throw apiError('bad_request', tb(lang, 'firstEmpty'));
    if (prompt != null) checkAgentText(prompt, 'firstRequest', lang); // P180: 판 알림 머리로 시작할 수 없다. P423: 부른 세션의 언어
    const taken = takenNames(b.sessions.values(), [...this.pendingNames]); // P66: 판의 이름(label)도 피한다
    const name = childName({ want: o.name ? String(o.name) : null, parentName: parent.name, taken, lang });
    const promptText = prompt;
    if (remotePlace && remotePlace.via === 'worktree') worktree = name; // P454: 저절로 원격 워크트리(이름 = 하위 이름, 브랜치 worktree-<이름>)
    // P500: --item(레인 항목으로 맡김). 띄우기 전에 고르고, 못 고르면 띄우지 않고 거절한다
    let lane = null;
    if (o.items != null) {
      if (head || peer) throw apiError('bad_request', tb(lang, 'itemNotSub', { flag: head ? '--head' : '--peer' }));
      if (prompt == null) throw apiError('bad_request', tb(lang, 'itemNeedsPrompt'));
      lane = this.units.lanes.resolve(parent, { items: o.items, plan: o.plan });
    }
    const brief = prompt != null ? this.units.briefOpt(parent, o) : null; // P510: --brief는 띄우기 전에 검사한다(거절이면 띄우지 않는다)

    // K3: P36에서 상한을 없앴다
    const parentDepth = this.depth(parent.sessionId);
    let ws = machine && !remoteWt ? remoteWorkspace(machine, cwd) : remoteWt ? null : await workspaceOf(cwd); // P450: 원격 워크트리는 판 뒤에 정한다
    const depth = parentDepth + 1;
    if (moderator && orchOf(kind, route.type === 'launcher' ? route.launcher : null)) throw apiError('bad_request', tb(lang, 'moderatorOrch', { kind })); // 자체 오케스트레이션 하네스에는 하위를 띄우는 명령이 없다
    // 모더레이터(또는 그 워커)의 하위면 묶음 브랜치에서 갈라져 나와 거기에 착지한다(bundle.mjs)
    const bs = this.lander.bundles; const bundleTo = !moderator && !head && !peer && worktree && ws && ws.key === parent.workspaceKey ? bs.ownRef(parent.sessionId) || bs.storedRef(parent.sessionId) : null;
    if (bundleTo && bundleTo.mod === parent.sessionId) this.lander.refuseGone(parent, lang);
    const viaLauncher = route.type === 'launcher';
    const info = { role, depth, by: parent.sessionId, at: Date.now(), order: this.nextOrder(parent.sessionId), worktree, ...(worktree ? { wtHome: 1 } : {}), kind, via: 'atrium child', inherited: { cwd: !o.cwd, model: (claude || route.type === 'inherit-harness') && !o.model && !o.launcher, effort: (claude || (route.type === 'inherit-harness' && kind === 'agy')) && !o.effort && !viaLauncher && !!inh.effort, permissionMode: other ? other.record.approvalFrom === 'parent' : !viaLauncher }, ...(viaLauncher || (other && other.launcher) ? { launcher: (viaLauncher ? route.launcher : other.launcher).name } : {}), ...(other ? { harness: other.record } : {}), ...(route.resolved ? { resolved: route.resolved } : {}), ...(gate ? { gate: 'trust' } : {}), ...(head ? { head: true } : {}), ...(peer ? { relation: 'peer' } : {}), ...(moderator ? { moderator: true } : {}), ...(bundleTo ? { landTarget: bundleTo.branch, ...(bundleTo.mod ? { landMod: bundleTo.mod } : {}) } : {}), ...(remotePlace ? { remotePlace } : {}) }; // P454: 원격 하위의 기본 자리(atrium me 부모 폴더 줄)

    this.pending.push(parent.sessionId); this.pendingNames.add(name);
    let out, gw = null, rw = null;
    try {
      if (remoteWt) { rw = await b.remoteWt.prepare(parent, { machine, name: worktree, cwd, lang }); cwd = rw.cwd; ws = remoteWorkspace(machine, cwd); info.wtVia = 'remote'; info.wtPath = rw.display; info.remoteWt = rw.rec; } // P450: 원격 클론·기준 push·워크트리·데이터 링크
      else if (worktree && boardMakesWorktree(kind)) { gw = await makeChildWorktree({ cwd, name: worktree, probe, wtRoot: boardWtRoot(b), from: bundleTo && (await branchExists(cwd, bundleTo.branch)) === true ? bundleTo.branch : null, occupied: () => occupiedWorktrees(b) }); info.wtVia = 'git'; info.wtPath = gw.dir.split(path.sep).join('/'); } // P382
      // 신뢰 관문이면 처음에는 -w 없이 띄운다(그 저장소의 신뢰 질문이 뜬다)
      // P41: 호출자면 그 호출자의 하네스·모델·옵션·env를 그대로 쓴다(준 --effort만 덮는다). 게이트웨이 모델과 게이트웨이 물려받기는 그 게이트웨이 호출자의 env로, 권한 모드는 부모의 것
      const base = { cwd: gw ? gw.dir : cwd, name, worktree: gate || gw || rw ? null : worktree, parentSessionId: parent.sessionId, branch: info, ...(machine ? { machine } : {}), ...(worker ? { worker } : {}) }; // P447. lean-workers: worker
      // P96: 다른 종류는 그 호출자 값(모델·추가 인자에 옮긴 승인 인자를 더한 것)으로, 호출자가 없으면 맨 명령에 같은 인자로. 권한 모드는 판 기록용으로 부모의 것
      const oe = effortPlan && effortPlan.applied ? { effort: otherEffort } : {}; // P208
      const sp = other ? (other.launcher ? { ...base, launcherDef: { ...other.launcher, model: other.model || '', args: joinArgs(other.args) }, permissionMode: parent.permissionMode, ...oe } : { ...base, kind, model: other.model, args: other.args, permissionMode: parent.permissionMode, ...oe }) // P115: 모델과 추가 인자를 따로(어댑터가 모양을 정한다)
        : viaLauncher ? { ...base, launcher: route.launcher.id, effort: o.effort ? effort : undefined, ...(route.sdk && o.model ? { model } : {}) }
        : route.launcherDef ? { ...base, launcherDef: route.launcherDef, model, effort, permissionMode: parent.permissionMode }
        : { ...base, kind, model, effort, permissionMode: parent.permissionMode, ...(route.args ? { args: route.args } : {}) };
      try { out = await b.spawn(sp); } catch (e) { if (rw) await b.remoteWt.undo(rw.rec); if (gw) { await undoChildWorktree(gw, (probe && (probe.mainRoot || probe.root)) || cwd); b.log(`branch child ${name}: spawn failed, rolled back its worktree ${gw.dir}`); } throw e; }
      finally { if (gw && typeof gw.release === 'function') gw.release(); }
    } finally { this.pending.splice(this.pending.indexOf(parent.sessionId), 1); this.pendingNames.delete(name); }
    const child = b.sessions.get(out.sessionId);
    if (!child) throw apiError('spawn_failed', tb(lang, 'spawnFailed'));
    if (machine && out.workspaceKey) ws = { key: out.workspaceKey, root: out.workspaceRoot }; // P454: 원격 하위의 상자(이 PC 부모면 부모의 워크스페이스, remote/board.mjs remoteBoxOf)

    // 부모와 역할 선(F2처럼), 띄움 기록
    const l = b.ensureLink(parent.sessionId, child.sessionId, { role, spawned: true });
    b.linkEvent(l, 'spawn', `atrium child ${name}${peer ? ' --peer' : ''}`, { by: 'atrium child', paneId: child.paneId, kind, depth, relation }, { quiet: true });
    // P156: 동료면 일 관계를 저장한다(출처 agent, 알림 없음: 띄운 쪽은 이 응답, 띄운 세션은 첫 요청 앞 줄로 안다)
    if (peer) this.setRelation(parent, child, 'peer', { source: 'agent', by: parent.name, quiet: true });
    const pl = remotePlace ? this.remotePlaceLines(remotePlace, { name, lang }) : { note: [], warn: null }; // P454
    if (pl.warn) warning = [warning, pl.warn].filter(Boolean).join('\n');
    const branchNote = gw ? omoBranchNote({ kind, branch: gw.branch, name, lang }) : (rw || pl.note.length) ? [...pl.note, ...(rw ? rw.lines : [])].join('\n  ') : null; // P382. P423: 부모의 언어. P450: 원격 워크트리 줄(기준 push·데이터 링크). P454: 원격 자리 줄
    const plang = noticeLang(b, parent); // P420: 부모의 언어
    const notice = [head ? headNotice({ name: child.name, kind, lang: plang }) : peer ? peerNotice({ role, name: child.name, kind, lang: plang }) : childNotice({ role, name: child.name, kind, depth, lang: plang }), warning, branchNote].filter(Boolean).join('\n'); // P116: 판의 이름과 atrium 명령. P382: OMO 경고·브랜치 표시
    b.linkEvent(l, 'role', role, { notice, via: 'command' });
    b.store.addEvent(parent.sessionId, 'branch_child', { child: name, sessionId: child.sessionId, role, depth, cwd: cwd.split(path.sep).join('/'), workspace: ws.key, worktree, ...(gw ? { wtVia: 'git', wtPath: info.wtPath, wtReused: gw.reused } : {}), ...(warning ? { warning } : {}), kind, model, ...(viaLauncher || (other && other.launcher) ? { launcher: (viaLauncher ? route.launcher : other.launcher).name } : {}), ...(route.resolved ? { resolved: route.resolved } : {}), ...(other ? { harness: { ...other.record, argv: other.argv, ...(other.launcher && other.launcher.startCommand ? { start: other.launcher.startCommand } : {}) } } : {}) }); // P309: start(실행 명령, omh 등)
    b.store.addEvent(child.sessionId, 'branch_parent', { parent: parent.name, parentSessionId: parent.sessionId, role, depth });
    b.log(`branch child ${parent.name} → ${name} (${kind}, ${depth}단계, ws=${ws.key}${worktree ? `, worktree ${worktree}${gw ? ` (git ${gw.via || (gw.reused ? 'reused' : 'add')} ${info.wtPath})` : ''}` : ''}${warning ? ', omo in main checkout' : ''})`);
    // 명령의 응답이 부모에게 닿지 않았으면(명령이 시간 제한으로 끊김 등) F2처럼 판이 알림을 보낸다
    if (res) res.once('close', () => { if (!res.writableFinished && b.sessions.has(parent.sessionId)) { const d = b.queue.enqueue(parent.sessionId, notice); b.linkEvent(l, 'notice', notice, { deliveryId: d.deliveryId, why: 'command response lost' }, { quiet: true }); } });

    let first = null;
    if (prompt) {
      // 첫 지시는 ready 뒤 B1 규칙으로 보낸다
      // P156: 첫 요청 앞에 관계 한 줄(하위는 지시의 보고 방법을, 동료는 보낼 때와 동료 소식을. P204). 헤드는 따로 이끄는 세션이라 붙이지 않는다
      // P180: 하위로 띄우면 첫 요청은 일 단위다(머리: 관계 + 일 + 약속). 동료·헤드는 옛 그대로
      const u = !head && !peer ? this.units.create(parent, child, promptText, 'child', { lane, meta: this.units.reviewMeta(o), brief: this.units.briefFor(parent, brief, promptText) }) : null; // P500: lane. P510: --no-review, 지시서
      const header = head ? null : u ? u.header : relationHeader({ relation, parent: parent.name, lang: noticeLang(b, child) });
      const d = u ? u.d : b.queue.enqueue(child.sessionId, header ? `${header}\n\n${promptText}` : promptText, { origin: { kind: 'agent', session: parent.sessionId } });
      b.linkEvent(l, 'prompt', promptText, { via: 'board', deliveryId: d.deliveryId, ...(header ? { header, tag: 'assign' } : {}), ...(peer ? { tag: 'share' } : {}), ...(u ? { unitId: u.unit.id } : {}) });
      child.openPromptFrom = { linkId: l.linkId, at: Date.now(), text: promptText };
      first = { deliveryId: d.deliveryId, status: d.status, ...(u ? { unit: u.unit.id } : {}), ...(u && lane ? { lane: { no: lane.no, name: lane.name, items: lane.items } } : {}) }; // P500: lane
      this.firstOf.set(d.deliveryId, child.sessionId);
      this.verbs.noteSent(parent, child, d.deliveryId); // P116: 부모의 atrium wait <이름>이 이 첫 요청의 턴을 기다린다
      if (u && this.docs) first.docLine = await this.docs.delegateLine(parent); // lead-canon B1: 위임 순간 정본 한 줄(명령 결과)
    }
    // P81: 헤드는 여기서부터 뗄 수 있다(첫 요청이 끝나면, 없으면 준비되면). 판이 다시 켜져도 기록으로 이어 간다
    if (head && this.info.has(child.sessionId)) { this.noteChild(child.sessionId, { ...this.info.get(child.sessionId), headArmed: true, ...(first ? { headPrompt: first.deliveryId } : {}) }); this.maybeHead(child); }
    const wait = o.wait === false ? null : await this.waitReady(child, first);
    if (head && b.sessions.has(child.sessionId)) this.maybeHead(child);
    // P337: 띄우자마자 끝났으면 판이 끝 화면의 오류 문장을 읽어 붙이는 동안(셸로 바꾸기 전에 읽는다) 잠깐 기다려 응답에 넣는다
    for (let i = 0; i < 8 && b.sessions.has(child.sessionId) && child.rt.exit && !child.rt.exit.error && b.summary(child).state === 'exited'; i++) await sleep(250);
    const sum = b.sessions.has(child.sessionId) ? b.summary(child) : null;
    const state = sum ? sum.state : 'closed';
    // P36: 신뢰 질문에서 멈췄으면 needs_trust와 사람에게 할 한 문장(판 밖 터미널을 열라고 하지 않는다)
    const needsTrust = state === 'trust_wait' || (wait && wait.state === 'trust_wait') || (!!gate && !['exited', 'closed', 'error'].includes(state) && this.gated(child.sessionId));
    return {
      name, sessionId: child.sessionId, agentName: child.agentName, paneId: child.paneId, kind, role: roleWord(role, plang), depth, // P420: 역할은 부모 언어의 낱말
      relation: head ? null : relation, relationText: head ? null : tb(lang, peer ? 'relPeerText' : 'relSubText', { name }), /* P156 */ cwd: rw ? rw.display : (gw ? gw.dir : cwd).split(path.sep).join('/'), workspaceKey: ws.key, worktree, worktreeVia: worktree ? (rw ? 'remote' : gw ? 'git' : 'claude-w') : null, worktreePath: gw || rw ? info.wtPath : null, worktreeBranch: worktree ? (gw ? gw.branch : 'worktree-' + worktree) : null, worktreeReused: gw ? gw.reused : null, ...(rw ? { remoteWorktree: { machine, path: rw.display, base: rw.rec.base, baseBranch: rw.rec.baseBranch, links: rw.rec.links, lines: rw.lines } } : {}), /* P450 */ ...(remotePlace ? { remotePlace } : {}), /* P454 */ warning, branchNote, model: child.model || model, effort: child.effort || effort || (effortPlan && effortPlan.applied ? otherEffort : null),
      effortNote: effortPlan && effortPlan.ignored ? effortIgnoredLine(kind, effortPlan.why === 'launcherArgs' ? effortPlan.effort : otherEffort, effortPlan.why || null, lang) : null, // P419: 부른 세션의 언어. P299: Hermes 까닭 // P208: 노력 수준을 받지 않는 종류
      launcher: viaLauncher ? route.launcher.name : other && other.launcher ? other.launcher.name : null, resolved: route.resolved || null,
      gateway: route.gateway || null, inheritedGateway: route.type === 'inherit-gateway' ? route.gateway : null, // P41
      lean: out.lean || null, keep: !!(worker && worker.keep), // lean-workers
      harness: other ? { ...other.record, argv: effortPlan && effortPlan.applied ? [...modelArgsFor(kind, other.model, other.launcher ? other.launcher.startCommand || '' : '', effortPlan.args), ...effortPlan.args] : other.argv, ...(effortPlan && effortPlan.applied ? { effort: otherEffort } : {}) } : null, // P208: 옮긴 노력 수준 // P96: 다른 종류가 물려받은 것(바탕 호출자, 모델, 옮긴 승인 인자, 띄운 인자)
      permissionMode: child.permissionMode, state, trust: out.trust, waited: wait,
      status: needsTrust ? 'needs_trust' : state, needsTrust, tellHuman: needsTrust ? trustSentence(name, lang) : null, gate: gate ? 'trust' : null,
      exit: state === 'exited' && child.rt.exit ? { kind: child.rt.exit.kind, code: child.rt.exit.code ?? null, error: child.rt.exit.error || null } : null, // P337: 끝 화면의 오류 문장(claude -w가 워크트리를 만들지 못함 등)
      firstPrompt: first ? { ...first, docLine: undefined, status: (b.store.getDelivery(first.deliveryId) || {}).status || first.status } : null,
      notice, next: this.nextOf(child, { gated: !!gate && needsTrust, lang }),
      docLine: (first && first.docLine) || (!prompt && !head && !peer && this.docs && this.docs.hooklessNotice ? this.docs.hooklessNotice(parent, { via: 'child' }) : null), // lead-canon B1 + hook 없는 AGY 지휘 알림
      counts: this.countsOf(parent),
      head: head ? { detached: !child.parentSessionId } : null, // P81
    };
  }
  // ---------- P41: 모델 목록과 말로 한 이름 풀기 ----------
  launchersList() { return this.launchersData().items; }
  tbOf(lang, k, v) { return tb(lang, k, v); } // lean-workers: worker-verbs.mjs가 같은 사전을 쓴다
  settingsNow() { const st = this.b.features && this.b.features.settings; try { return st ? st.get() : {}; } catch { return {}; } } // lean-workers: workerLean·workerPlugins·workerMcp
  launchersData() { const L = this.b.features && this.b.features.launchers; return L ? L.data() : { items: [], favorites: [] }; } // P96: 레일 순서(즐겨찾기)도
  findLauncher(ref) { const L = this.b.features && this.b.features.launchers; return L ? L.find(ref) : null; }
  async catalog(lang = 'ko') { // P419: lang은 명령 견본의 자리표시(<name>·<이름>)
    const launchers = this.launchersData().items;
    const L = this.b.features && this.b.features.launchers;
    const lists = L && L.freshModelLists ? await L.freshModelLists() : L && L.modelLists ? L.modelLists() : {}; // P72: Codex 모델 목록(Codex 캐시). P192: AGY 목록은 잠깐 기다린다
    const harnessModels = Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.models]));
    // K10: 판의 Claude Code 세션이 지금 쓰는 모델 ID도 목록에 더한다(고정 목록이 낡아도 쓰는 모델은 보인다)
    const claudeSeen = [...(this.b.sessions ? this.b.sessions.values() : [])].filter((s) => (s.kind || 'claude') === 'claude').flatMap((s) => [s.model, inheritedModel(s).model]).filter(Boolean);
    return buildCatalog({ launchers, harnessModels, claudeSeen, lang });
  }
  // atrium models: 띄울 수 있는 것과 그 명령
  async listModels(parent) {
    const lang = this.callerLang(parent); // P419
    const cat = await this.catalog(lang);
    const row = (e) => ({ source: e.source, harness: e.harness, kind: e.kind, launcher: e.launcher, model: e.model || null, aliases: e.aliases, gateway: e.gateway, text: describeEntry(e, lang), command: e.command });
    const inherit = await this.routeOf(parent, {}).catch(() => null);
    // P299: 모델 목록을 판이 모르는 하네스(Hermes)는 안내 한 줄(이름을 그대로 -m으로, 노력 수준 값)
    const freeModels = Object.values(HARNESSES).filter((h) => h.freeModel).map((h) => ({ harness: h.id, kind: h.kind, label: h.label, efforts: (h.efforts || []).filter(Boolean), command: tb(lang, 'freeCmd', { kind: h.kind, efforts: !!h.efforts }) }));
    const machines = this.remoteMachinesView(); // P453: 원격 기계(스위치가 켜졌을 때만 칸이 있다)
    return { entries: cat.entries.map(row), freeModels, ...(machines ? { machines } : {}), contracts: contractLines(lang), /* P330: 하네스마다 --model·--effort가 무엇으로 넘어가는지 */ parent: { name: parent.name, ...((parent.kind || 'claude') === 'claude' ? inheritedModel(parent) : modelEffortOf(parent)), gateway: inherit && inherit.gateway ? inherit.gateway : null } };
  }
  // 풀지 못한 이름의 오류(후보와 고르는 명령을 글에 넣는다)
  modelError(query, r, lang = 'ko') {
    const h = harnessOf(r.kind);
    const lines = r.candidates.length ? candidateLines(r.candidates, lang) : '';
    return apiError(r.code, tb(lang, r.code === 'model_other_kind' ? 'modelOtherKind' : 'modelUnknown', { query, label: h ? h.label : r.kind, lines, near: (r.near || []).length ? candidateLines(r.near, lang) : '' }), { candidates: r.candidates.map((e) => ({ text: describeEntry(e, lang), command: e.command })) });
  }
  // 무엇으로 띄우는가. type: launcher(호출자 그대로) | model(하네스 모델) | inherit-gateway(부모가 연결을 쓰는 claude) | inherit-harness(P115) | plain
  async routeOf(parent, o) {
    const lang = this.callerLang(parent); // P419
    if (o.launcher) {
      const found = this.findLauncher(o.launcher);
      if (!found) throw apiError('no_launcher', tb(lang, 'noLauncher', { launcher: o.launcher }));
      const l = agentLauncherOf(found) || found; // P309: 하네스 계열 명령 런처(omh 등)는 그 계열의 에이전트 런처로
      const h = harnessOf(l.harness);
      if (!h || h.id === 'shell' || h.id === 'command') throw apiError('bad_request', tb(lang, 'agentLauncherOnly', { name: l.name, label: h ? h.label : l.harness }));
      if (o.kind && o.kind !== h.kind) throw apiError('bad_request', tb(lang, 'launcherKind', { name: l.name, kind: h.kind, want: o.kind }));
      if (o.model && !h.sdk) throw apiError('bad_request', tb(lang, 'launcherModel'));
      const gw = h.id === 'claude' && l.env && l.env.ANTHROPIC_BASE_URL ? l.env.ANTHROPIC_BASE_URL : null;
      return { type: 'launcher', launcher: l, kind: h.kind, gateway: gw, resolved: null, ...(h.sdk ? { sdk: true } : {}) }; // P363: SDK 런처는 --model·--effort로 덮을 수 있다
    }
    if (o.model) {
      const cat = await this.catalog(lang);
      const r = resolveModel(String(o.model), cat, { kind: o.kind || null, lang });
      // P299: 모델 목록을 판이 모르는 하네스(Hermes)는 --kind와 함께 준 이름을 그대로 넘긴다(-m)
      const fh = o.kind ? harnessOf(String(o.kind)) : null;
      if (!r.ok && fh && fh.freeModel && isModelName(String(o.model))) { const m = String(o.model); return { type: 'model', kind: fh.kind, model: m, args: ['-m', m], gateway: null, resolved: { from: m, how: 'as-is', source: 'harness', to: tb(lang, 'asIs', { label: fh.label, model: m, flag: fh.kind === 'omo' ? '--model' : '-m' }), launcher: null, model: m, gateway: null, command: `atrium child ${tb(lang, 'nameSlot')} --kind ${fh.kind} --model ${m}` } }; }
      if (!r.ok) { // 풀지 못한 이름은 사건으로 남긴다(어떤 이름을 치는지 보고 목록·글을 고친다)
        this.b.store.addEvent(parent.sessionId, 'model_unresolved', { model: String(o.model).slice(0, 80), kind: o.kind || null, why: r.code, near: r.candidates.map((e) => e.model || e.launcher) });
        throw this.modelError(String(o.model), r, lang);
      }
      const e = r.entry;
      const resolved = { from: String(o.model), how: r.how, source: e.source, to: describeEntry(e, lang), launcher: e.launcher || null, model: e.model || null, gateway: e.gateway || null, command: e.command, ...(r.unlisted ? { unlisted: true } : {}) }; // K10: 목록 밖 Claude Code ID를 그대로 넘겼다
      if (e.source === 'launcher') {
        const l = this.findLauncher(e.launcherId);
        return { type: 'launcher', launcher: l, kind: e.kind, gateway: e.gateway, resolved };
      }
      return { type: 'model', kind: e.kind, model: e.model, args: e.kind === 'claude' ? null : ['-m', e.model], gateway: null, resolved };
    }
    // P115: 다른 종류 부모(codex 등)가 종류를 주지 않으면 같은 하네스와 그 호출자 값(모델, 추가 인자, 실행 명령)을 물려준다. 권한 모드는 옮기지 않는다
    const pk = parent.kind || 'claude';
    if (!o.kind && pk !== 'claude' && pk !== 'shell') {
      const plan = parent.harnessPlan || {};
      const found = plan.launcherId ? this.findLauncher(plan.launcherId) : null;
      const def = found && harnessOf(found.harness) && harnessOf(found.harness).kind === pk ? found : { id: null, name: plan.launcher || pk, harness: pk, icon: '', model: '', effort: '', permissionMode: '', args: '', env: {}, command: '' };
      if (pk === 'agy') {
        // 함정: resolveLauncher가 저장된 런처 def.effort를 다시 붙이면 /model로 바꾼 현재 모델의 단계(tier)를 agyModelArg가 떼고 옛 --effort를 덮어쓴다
        const agy = agyResumeLaunch({ model: plan.model || parent.model || null, args: plan.args || [] }, parent.rt && parent.rt.modelNow);
        return { type: 'inherit-harness', kind: pk, launcherDef: { ...def, model: agy.model || '', effort: '', args: joinArgs(agy.args), startCommand: parent.startCommand || '' }, gateway: null, resolved: null };
      }
      return { type: 'inherit-harness', kind: pk, launcherDef: { ...def, model: plan.model || '', args: joinArgs(plan.args || []), startCommand: parent.startCommand || '' }, gateway: null, resolved: null };
    }
    // 물려받기: 부모가 게이트웨이를 쓰는 claude 세션이면(spawn 이벤트의 env) 하위 세션도 같은 env로 띄운다. P255: 옛 연결 기록은 읽지 않는다
    const kind = o.kind ? String(o.kind) : 'claude';
    if (kind === 'claude' && this.b.hooked(parent)) {
      const sp = this.b.store.spawnInfo(parent.sessionId) || {};
      const url = sp.env && sp.env.ANTHROPIC_BASE_URL;
      if (url) {
        const found = sp.launcher ? this.findLauncher(sp.launcher) : null;
        const def = found && found.harness === 'claude' && found.env && found.env.ANTHROPIC_BASE_URL === url ? found
          : { id: null, name: sp.launcher || 'gateway', harness: 'claude', icon: parent.flavor || '', model: '', effort: '', permissionMode: 'manual', args: joinArgs(sp.extraArgs || []), env: sp.env, command: '' };
        return { type: 'inherit-gateway', kind, launcherDef: { ...def, icon: parent.flavor || '', model: parent.model || def.model || '' }, gateway: url, resolved: null };
      }
    }
    return { type: 'plain', kind, gateway: null, resolved: null };
  }

  nextOf(x, { gated = false, lang = 'ko' } = {}) {
    const v = verbLines(x.name, lang); // P419: 견본 자리표시는 부른 세션의 언어로 // P116: 판의 atrium 명령(터미널 백엔드와 상관없다)
    return { prompt: v.prompt, wait: gated ? `atrium child-wait ${x.name}` : v.wait, read: v.read, ...(gated ? { childWait: `atrium child-wait ${x.name}` } : {}) };
  }
  // P156: 너의 하위 세션 수는 하위 관계(일 자식)만 센다(동료는 peers). total은 판 전체 atrium child 세션
  countsOf(parent) { const idx = this.relIndex(); return { children: this.workChildren(parent.sessionId, idx).length, peers: idx.peersOf(parent.sessionId).filter((p) => this.b.sessions.has(p.id)).length, total: this.openTotal() }; }

  // ---------- P36: 신뢰 관문 ----------
  gated(sessionId) { const i = this.info.get(sessionId); return !!(i && i.gate === 'trust'); }
  // backend.deliveryView가 부른다: 관문을 지나기 전에는 판의 전달(첫 지시 등)을 보내지 않는다(신뢰 질문이나 다시 띄울 claude에 글이 들어가지 않게)
  holds(sessionId) { return this.gated(sessionId); }
  // 상태가 바뀔 때(bus 'session'). 사람이 신뢰 질문에 답해 ready(또는 그 사이 들어간 지시로 working)가 되면 claude -w로 다시 띄운다
  onSession(s, sum) {
    this.noteModelError(s);
    this.maybeHead(s, sum.state); // P81
    if (!this.gated(s.sessionId) || this.passing.has(s.sessionId)) return;
    if (!['ready', 'working', 'waiting'].includes(sum.state)) return;
    this.passing.add(s.sessionId);
    this.passGate(s).catch((e) => { this.b.log(`trust gate failed ${s.name}: ${e.stack || e.message}`); this.b.store.addEvent(s.sessionId, 'trust_gate_failed', { error: e.code || e.message }); })
      .finally(() => this.passing.delete(s.sessionId));
  }
  // P41: 모델 오류(없는 모델, 닿지 않는 모델)로 턴이 끝났으면 판 이벤트로 남기고 부모에게도 남긴다(같은 오류는 한 번)
  noteModelError(s) {
    const e = s.rt && s.rt.lastError;
    if (!e || !isModelError(e) || this.modelErrors.get(s.sessionId) === e) return;
    this.modelErrors.set(s.sessionId, e);
    const data = { type: e.type, message: clip(e.message, 300) || modelErrorText(s.model), model: s.model || null };
    this.b.store.addEvent(s.sessionId, 'model_error', data);
    if (s.parentSessionId && this.info.has(s.sessionId)) this.b.store.addEvent(s.parentSessionId, 'branch_child_error', { child: s.name, sessionId: s.sessionId, ...data });
    this.b.log(`model error ${s.name}: ${e.type} ${clip(e.message, 120) || ''}`);
  }
  async passGate(s) {
    const b = this.b; const info = this.info.get(s.sessionId);
    const t0 = Date.now();
    const r = await relaunchInWorktree(b, s, info.worktree, { since: info.at || 0, trustWaitMs: this.gateTrustWaitMs }); // P321: 빠른 워크트리 세션도 같은 길
    if (!r) return;
    const { trusted, slipped, args } = r;
    const next = { ...info, gate: null, gatePassedAt: Date.now() };
    this.noteChild(s.sessionId, next);
    b.store.addEvent(s.sessionId, 'trust_gate_passed', { worktree: info.worktree, trusted, slipped: !!slipped, ms: Date.now() - t0, args });
    b.log(`trust gate passed ${s.name}: relaunch with --worktree ${info.worktree} (trusted=${trusted})`);
    b.broadcastSession(s, { cause: 'trust_gate' });
    if (slipped) b.queue.enqueue(s.sessionId, slipped);
  }
  // atrium child-wait <이름>: 자기 자손이 지시를 받을 수 있게 될 때까지(ready, 관문을 지난 뒤). 신뢰 질문·승인 대기·끝남이면 그대로 돌려준다
  async waitChild(parent, o = {}) {
    const b = this.b;
    const ref = String(o.name || '').replace(/^@/, '');
    const lang = this.callerLang(parent); // P419
    if (!ref) throw apiError('bad_request', tb(lang, 'cwName'));
    const t = [...b.sessions.values()].find((x) => x.name === ref || x.agentName === ref);
    if (!t) throw apiError('not_found', tb(lang, 'notFound', { ref }));
    if (!isDescendant(t.sessionId, parent.sessionId, this.rowOf)) throw apiError('not_parent', tb(lang, 'notYourSub', { name: t.name, parent: parent.name }));
    const limit = Math.min(Number(o.timeoutMs) || this.childWaitMs, this.childWaitMs);
    const t0 = Date.now();
    const st = () => (b.sessions.has(t.sessionId) ? deriveState(t.rt).state : 'closed');
    let s = st();
    while (Date.now() - t0 < limit) {
      s = st();
      if (['exited', 'closed', 'error'].includes(s) && !this.relaunching(t.sessionId, s)) break; // P512: 관문을 지나며 다시 띄우는 사이의 끝남은 기다린다
      if (!this.gated(t.sessionId) && !this.passing.has(t.sessionId) && ['ready', 'working', 'waiting'].includes(s)) break;
      if (s === 'trust_wait' && o.untilTrusted === false) break;
      await sleep(250);
    }
    const gated = this.gated(t.sessionId) || this.passing.has(t.sessionId);
    const v = b.sessions.has(t.sessionId) ? this.childView(t, lang) : { name: t.name, state: 'closed' };
    const needsTrust = s === 'trust_wait';
    return { ...v, state: s, ms: Date.now() - t0, timeout: Date.now() - t0 >= limit, gated, needsTrust, status: needsTrust ? 'needs_trust' : s, tellHuman: needsTrust ? trustSentence(t.name, lang) : null, next: this.nextOf(t, { gated, lang }) };
  }
  // P512: 신뢰 관문을 지나는 중(passing)의 끝남(exited)은 판이 /exit로 끄고 같은 패널에 claude -w로 다시 띄우는 사이다(relaunchInWorktree).
  //   부모가 신뢰 기록이 없는 폴더(자기 워크트리 등)에서 --worktree 하위를 띄우면 관문이 열리고, 하위가 준비되자마자 이 사이가 온다.
  //   그 끝남을 끝으로 읽으면 잘 뜬 하위를 "제대로 뜨지 않았다"고 알렸다. 다시 띄우기가 실패하면 passing이 풀리고 끝남이 남아 지금처럼 알린다.
  //   관문을 지나기 전의 끝남(신뢰 질문에서 거절)은 passing이 아니라 그대로 끝이다
  relaunching(sessionId, state) { return state === 'exited' && this.passing.has(sessionId); }
  // 하위 세션이 지시를 받을 수 있게 될 때까지(ready). 첫 지시를 줬으면 그것이 들어가 일을 시작할 때까지(그래야 부모의 atrium wait가 바로 끝나지 않는다)
  async waitReady(child, first) {
    const b = this.b; const t0 = Date.now();
    const st = () => (b.sessions.has(child.sessionId) ? deriveState(child.rt).state : 'closed');
    while (Date.now() - t0 < this.readyWaitMs) {
      const s = st();
      if (['trust_wait', 'waiting', 'error', 'exited', 'closed'].includes(s) && !this.relaunching(child.sessionId, s)) return { state: s, ms: Date.now() - t0 }; // P512
      if (s === 'ready' && !first && !this.gated(child.sessionId) && !this.passing.has(child.sessionId)) return { state: s, ms: Date.now() - t0 }; // P36: 관문을 지나 -w로 뜬 뒤가 ready다
      if (first) {
        const d = b.store.getDelivery(first.deliveryId);
        if (d && ['failed', 'cancelled', 'unconfirmed'].includes(d.status)) return { state: s, delivery: d.status, ms: Date.now() - t0 };
        if (d && d.status === 'confirmed' && (s === 'working' || child.rt.term.status === 'working' || (child.rt.turn && child.rt.turn.endedAt && child.rt.turn.endedAt > d.createdAt))) return { state: s, delivery: 'confirmed', ms: Date.now() - t0 };
        if (Date.now() - t0 > this.readyWaitMs - this.submitWaitMs && s === 'ready' && d && d.status === 'confirmed') return { state: s, delivery: 'confirmed', ms: Date.now() - t0 };
      }
      await sleep(250);
    }
    return { state: st(), timeout: true, ms: Date.now() - t0 };
  }

  // P21(D4)·P24: atrium wake <이름>(또는 잠든 하위 세션 이름으로 atrium child). 판의 어느 세션이든 그 리포째 깨운다
  async wakeAgent(caller, o = {}) {
    const b = this.b;
    const ref = String(o.name || '').replace(/^@/, '');
    const lang = this.callerLang(caller); // P419
    if (!ref) throw apiError('bad_request', tb(lang, 'wakeName'));
    const t = [...b.sessions.values()].find((x) => x.name === ref || x.agentName === ref || x.sessionId === ref);
    if (!t) throw apiError('not_found', tb(lang, 'notFound', { ref }));
    if (o.prompt != null && String(o.prompt).trim()) checkAgentText(String(o.prompt), 'instruction', lang); // P180. P423: 부른 세션의 언어
    // P500: --item은 깨우며 맡기는 일에만(일이 만들어지거나 열린 일에 붙을 때). 깨우기 전에 고르고 못 고르면 깨우지 않고 거절한다
    let lane = null, lanePlan = null;
    if (o.items != null) {
      if (o.prompt == null || !String(o.prompt).trim()) throw apiError('bad_request', tb(lang, 'itemWake'));
      lanePlan = this.units.plan(caller, t);
      if (lanePlan.kind === 'plain') throw apiError('not_unit', tb(lang, 'itemWakeNotSub', { name: t.name }));
      lane = this.units.lanes.resolve(caller, { items: o.items, plan: o.plan });
    }
    const brief = o.prompt != null && String(o.prompt).trim() ? this.units.briefOpt(caller, o) : null; // P510: --brief는 깨우기 전에 검사한다
    const was = !!(t.rt.sleep || (b.sleeper && b.sleeper.wakes.has(t.sessionId)));
    const r = was ? await b.sleeper.wakeFor(t, `atrium:${caller.name}`) : null; // P24: 그 리포의 잠든 세션을 모두 깨우고 이 세션이 준비될 때까지. P111: 혼자 잠든 세션은 그 세션만
    let first = null;
    if (o.prompt != null && String(o.prompt).trim()) {
      const text = String(o.prompt);
      // P180: 깨우며 맡긴 일. 일 하위면 일 단위(이어지는 지시면 그 시도에 붙는 글), 아니면 옛 그대로
      const plan = lanePlan || this.units.plan(caller, t);
      const u = plan.kind === 'unit' ? this.units.create(caller, t, text, 'wake', { lane, meta: this.units.reviewMeta(o), brief: this.units.briefFor(caller, brief, text) }) : null; // P500: lane. P510: --no-review, 지시서
      if (lane && plan.kind === 'followup') this.units.lanes.link(plan.unit, lane, caller); // P500: 열린 일에 항목을 더한다
      if (plan.kind === 'followup') { this.units.markNoReview(plan.unit, o); if (brief) this.units.saveBrief(plan.unit, brief); } // P510: 같은 일에 다시 준 지시서는 번호를 단 새 사본
      const laneOut = lane ? { lane: { no: lane.no, name: lane.name, items: lane.items } } : {}; // P500
      if (u && u.held) first = { deliveryId: null, status: 'queued', reason: 'unit_wait', unit: u.unit.id, ...laneOut };
      else {
        const d = u ? u.d : b.queue.enqueue(t.sessionId, text, { origin: { kind: 'agent', session: caller.sessionId } });
        if (plan.kind === 'followup') this.units.noteFollowup(plan.tryRow, caller, d.deliveryId, { text });
        first = { deliveryId: d.deliveryId, status: d.status, ...(u ? { unit: u.unit.id } : {}), ...laneOut }; this.firstOf.set(d.deliveryId, t.sessionId); this.verbs.noteSent(caller, t, d.deliveryId);
      }
    }
    b.store.addEvent(caller.sessionId, 'branch_wake', { target: t.name, woke: was, ms: r ? r.ms : null });
    const v = this.childView(t, lang);
    const docLine = first && first.unit && this.docs ? await this.docs.delegateLine(caller) : null; // lead-canon B1: 깨우며 맡긴 새 일
    return { ...v, woke: was, ms: r ? r.ms : null, firstPrompt: first, docLine, next: verbLines(t.name, lang) }; // P116
  }

  // P420 lang: 역할 낱말의 언어(기본: 그 세션의 일 부모, 보통 부르는 쪽). P419: 모델 오류 글도 이 언어(주지 않으면 P419 전 한국어)
  childView(x, lang = null) {
    const sum = this.b.summary(x);
    const info = this.info.get(x.sessionId) || {};
    return { name: x.name, sessionId: x.sessionId, agentName: x.agentName, paneId: x.paneId, kind: x.kind || 'claude', role: (() => { const i2 = this.relIndex(); const wp2 = i2.workParentOf(x.sessionId); return roleWord(this.workRole(x, wp2, i2), lang || (wp2 ? noticeLang(this.b, wp2) : noticeBoardLang(this.b))); })(), depth: this.workDepth(x.sessionId), parent: (() => { const p = this.relIndex().workParentOf(x.sessionId); return p ? (this.rowOf(p) || {}).name || null : null; })(), state: sum.state, ask: sum.ask ? clip(sum.ask.summary || sum.ask.kind, 160) : null, lastPrompt: clip(promptTask(x.rt.lastPrompt), 300), lastAnswer: clip(x.rt.lastAnswer, 1500), lastAnswerAt: x.rt.lastAnswerAt || null, error: sum.error ? { type: sum.error.type || null, message: clip(sum.error.message, 300) || (isModelError(sum.error) ? modelErrorText(x.model, lang || 'ko') : null) } : null, model: x.model || null, cwd: x.rt.cwd || x.cwd, worktree: info.worktree || null, gated: this.gated(x.sessionId), children: this.workChildren(x.sessionId).length, firstPromptLost: this.lost.get(x.sessionId) || null, deliveryStuck: sum.deliveryStuck || null, workParent: (() => { const p = this.relIndex().workParentOf(x.sessionId); return p ? shownName(this.rowOf(p)) : null; })() }; // P106. P156: workParent(일 부모): deliveryStuck(터미널이 오래 받지 않는 전달)
  }
  // P79: 하위 세션의 첫 요청이 끝내 들어가지 않았다(unconfirmed·failed). 판 이벤트로 남기고, 부모에게 그 사실과 다시 보낼 명령을 보낸다.
  //   첫 요청은 사람(리드)이 맡긴 일이라 조용히 사라지면 안 된다. 같은 전달은 한 번만 알린다
  onDeliveryEnd(d) {
    const sid = this.firstOf.get(d.deliveryId);
    if (this.verbs) this.verbs.onDeliveryEnd(d); // P116: atrium prompt가 들어갔으면 받는 쪽의 지금 지시로(연결 기록)
    try { this.units.stops.onDeliveryEnd(d); } catch {} // 미룬 대신 닫기: 이어지는 글이 턴 없이 끝났으면 다시 본다
    if (!sid) this.senderLost(d); // P215: 첫 요청은 아래 firstPromptEnd가 부모에게 알린다
    const r = this.firstPromptEnd(d);
    // P81: 헤드의 첫 요청이 들어갔거나 못 들어갔다고 판정됐다(P79 알림 뒤) → 판이 부모 관계를 뗀다
    const s = sid && FINAL.has(d.status) ? this.b.sessions.get(sid) : null;
    if (s) this.maybeHead(s, null, d);
    return r;
  }
  // P215: 에이전트가 보낸 글(atrium prompt, 맡긴 일)이 끝내 들어가지 못했다(기다림 상한, 받는 세션이 닫힘·깨지 못함 등) → 보낸 세션에 판 알림 한 줄.
  //   사람이 지운 것(cancelled user)은 알리지 않는다. 보낸 세션이 이미 닫혔으면 알리지 않는다. 사람이 창에서 보낸 글은 창의 전달 줄이 실패를 보인다
  // P369: 끝난 일의 머리 전달을 판이 거른 것(cancelled unit_closed)도 알리지 않는다(일은 이미 닫혔다). 같은 까닭으로 한꺼번에 끝난 전달(세션 닫힘 등)은
  //   lostBatchMs 동안 모아 보낸 세션·받는 세션·까닭마다 한 줄로 묶는다("글 n개"). 닫힌 받는 쪽을 이미 알린 쌍에는 늦게 끝난 전달을 다시 알리지 않는다
  senderLost(d) {
    if (d.status !== 'failed' && !(d.status === 'cancelled' && d.reason && d.reason !== 'user' && d.reason !== 'unit_closed') && !(d.status === 'unconfirmed' && RECORD_LOST.has(d.reason))) return null; // P434: OmO 기록에 끝내 없는 글도
    const b = this.b;
    const row = b.store.getDelivery(d.deliveryId);
    if (!row || row.origin !== 'agent' || !row.fromSession || row.fromSession === row.sessionId) return null;
    const from = b.sessions.get(row.fromSession);
    if (!from) return null;
    const pair = `${from.sessionId}>${row.sessionId}`;
    if (!b.sessions.has(row.sessionId) && this.lostClosed.has(pair)) { b.store.addEvent(from.sessionId, 'delivery_lost_quiet', { deliveryId: d.deliveryId, to: row.sessionId, status: d.status, reason: d.reason || null }); return null; }
    const body = dropBoardLines(row.text).replace(/\s+/g, ' ').trim(); // 일 머리는 떼고 본문 앞부분
    const key = `${pair}>${d.status}:${d.reason || '-'}`;
    let g = this.lostGroups.get(key);
    if (!g) {
      g = { key, from: from.sessionId, to: row.sessionId, status: d.status, reason: d.reason || null, items: [] };
      this.lostGroups.set(key, g);
      const tm = setTimeout(() => this.flushLost(key), this.lostBatchMs);
      if (tm.unref) tm.unref();
    }
    g.items.push({ deliveryId: d.deliveryId, body });
    return g;
  }
  // P369: 모은 잃음을 보낸 세션에 한 줄로(하나면 옛 꼴 그대로)
  flushLost(key) {
    const g = this.lostGroups.get(key);
    if (!g) return null;
    this.lostGroups.delete(key);
    const b = this.b;
    const from = b.sessions.get(g.from);
    if (!from || !g.items.length) return null;
    const to = b.sessions.get(g.to);
    const old = to ? null : b.store.getSession(g.to); // 닫힌 받는 쪽은 저장소의 이름
    const name = to ? to.name : (old && old.name) || String(g.to).slice(0, 8);
    const lang = noticeLang(b, from); // P420: 보낸 세션의 언어
    const again = nt(lang, to ? 'lost.again' : 'lost.closed', { name });
    const why = `${g.status}: ${g.reason || '-'}`;
    const n1 = g.items.length;
    const held = to && g.reason === 'omo_held'; // OmO가 받은 글은 확인만 못 했을 뿐 실행됐을 수 있다(본문이 펼쳐진 명령 등). 다시 보내라고 하면 두 번 돈다
    const text = '[Atrium] ' + (held ? nt(lang, 'lost.held', { name, n: n1, why, body: clip(g.items[0].body, 80) }) : n1 === 1
      ? nt(lang, 'lost.one', { name, body: clip(g.items[0].body, 80), why, again }) // P263: "알겠다" 줄을 뺐다(다시 보내라는 말과 어긋났다)
      : nt(lang, 'lost.many', { name, n: n1, why, body: clip(g.items[0].body, 80), again }));
    if (!to) this.lostClosed.add(`${g.from}>${g.to}`);
    const n = b.queue.enqueue(from.sessionId, text);
    const ids = g.items.map((x) => x.deliveryId);
    b.store.addEvent(from.sessionId, 'delivery_lost_notice', { deliveryId: ids[0], ...(n1 > 1 ? { deliveryIds: ids.slice(0, 50), n: n1 } : {}), to: g.to, status: g.status, reason: g.reason, noticeDeliveryId: n.deliveryId });
    b.log(`delivery lost ${name} (${n1 > 1 ? `${n1} deliveries` : ids[0]} ${why}) → notice to ${from.name}`);
    const l = to ? b.store.linkByPair(from.sessionId, to.sessionId) : null;
    if (l && !l.removedAt) b.linkEvent(l, 'notice', text, { deliveryId: n.deliveryId, why: 'delivery lost' }, { quiet: true });
    return n;
  }
  firstPromptEnd(d) {
    const sid = this.firstOf.get(d.deliveryId);
    if (!sid) return null;
    if (d.status === 'confirmed' || d.status === 'cancelled') { this.firstOf.delete(d.deliveryId); this.lost.delete(sid); return null; }
    if (d.status !== 'unconfirmed' && d.status !== 'failed') return null;
    this.firstOf.delete(d.deliveryId);
    const b = this.b;
    const child = b.sessions.get(sid);
    if (!child) return null;
    const row = b.store.getDelivery(d.deliveryId) || {};
    const lost = { deliveryId: d.deliveryId, status: d.status, reason: d.reason || null, at: Date.now(), text: clip(row.text || '', 300) };
    this.lost.set(sid, lost);
    b.store.addEvent(sid, 'first_prompt_lost', { deliveryId: d.deliveryId, status: d.status, reason: d.reason || null });
    b.log(`first prompt lost ${child.name} (${d.status}: ${d.reason || '-'})`);
    const parent = child.parentSessionId ? b.sessions.get(child.parentSessionId) : null;
    if (!parent) return lost;
    const text = nt(noticeLang(b, parent), 'lost.first', { name: child.name, status: d.status, reason: d.reason || null, read: this.readCmd(child) }); // P420: 부모의 언어
    const n = b.queue.enqueue(parent.sessionId, text);
    const l = b.ensureLink(parent.sessionId, child.sessionId, {});
    b.linkEvent(l, 'notice', text, { deliveryId: n.deliveryId, why: 'first prompt lost' }, { quiet: true });
    return lost;
  }
  // P258: 미확인으로 끝난 전달이 늦게 들어갔다(DeliveryQueue late_confirm). 첫 요청이었으면 부모에게 보낸 "들어가지 않았다" 알림(firstPromptEnd)을
  //   바로잡는다(다시 보내면 같은 일이 두 번 들어간다). atrium prompt의 보낸 쪽에는 미확인을 따로 알리지 않았으므로(senderLost는 failed·cancelled만) 다시 알리지 않는다
  onLateConfirm(r) {
    const b = this.b;
    for (const [sid, lost] of this.lost) {
      if (lost.deliveryId !== r.deliveryId) continue;
      this.lost.delete(sid);
      b.store.addEvent(sid, 'first_prompt_late', { deliveryId: r.deliveryId, afterMs: r.afterMs ?? null });
      const child = b.sessions.get(sid);
      const parent = child && child.parentSessionId ? b.sessions.get(child.parentSessionId) : null;
      if (!child || !parent) return null;
      const text = nt(noticeLang(b, parent), 'lost.late', { name: child.name }); // P420: 부모의 언어
      const n = b.queue.enqueue(parent.sessionId, text);
      const l = b.ensureLink(parent.sessionId, child.sessionId, {});
      b.linkEvent(l, 'notice', text, { deliveryId: n.deliveryId, why: 'first prompt late' }, { quiet: true });
      return n;
    }
    return null;
  }
  readCmd(x) { return `atrium read ${x.name} --lines 40`; } // P116
  // atrium children: 자기의 하위 세션(all이면 그 아래 모두, 나무 순서)
  // P156: 하위 관계(일 자식)만 내려간다. level은 부르는 세션에서 몇 단계 아래인지. 동료는 따로(peers)
  listChildren(parent, o = {}) {
    const b = this.b;
    const idx = this.relIndex();
    const list = []; const seen = new Set([parent.sessionId]);
    const walk = (id, level) => { for (const x of this.workChildren(id, idx).sort((a, c) => a.createdAt - c.createdAt)) { if (seen.has(x.sessionId)) continue; seen.add(x.sessionId); list.push({ ...this.childView(x, this.callerLang(parent)), level, relation: 'sub' }); if (o.all) walk(x.sessionId, level + 1); } };
    walk(parent.sessionId, 1);
    const peers = idx.peersOf(parent.sessionId).map((p) => b.sessions.get(p.id)).filter(Boolean).map((x) => ({ name: shownName(x), address: x.name, state: b.summary(x).state, kind: x.kind || 'claude' }));
    return { parent: parent.name, depth: this.depth(parent.sessionId), children: list, peers, counts: this.countsOf(parent) };
  }
  // atrium child-kill <이름>: 자기 자손만. 그 아래 자손도 깊은 것부터 끈다(only면 그것 하나)
  async killChild(parent, o = {}) {
    const b = this.b;
    const ref = String(o.name || '').replace(/^@/, '');
    const lang = this.callerLang(parent); // P419
    if (!ref) throw apiError('bad_request', tb(lang, 'killName'));
    const t = [...b.sessions.values()].find((x) => x.name === ref || x.agentName === ref || x.paneId === ref || x.sessionId === ref);
    if (!t) throw apiError('not_found', tb(lang, 'notFound', { ref }));
    // P156: 하위 관계(일 부모를 따라)로만 내려간다. 계보 자손이라도 동료·독립으로 바꾼 세션은 끄지 않는다
    const idx = this.relIndex();
    if (t === parent || !idx.isWorkDescendant(t.sessionId, parent.sessionId)) {
      const rel = t !== parent && isDescendant(t.sessionId, parent.sessionId, this.rowOf) ? idx.between(this.lineageOf(t.sessionId), t.sessionId) : null;
      const msg = t === parent ? tb(lang, 'killSelf')
        : rel && rel.relation !== 'sub' ? tb(lang, 'killRel', { name: t.name, parent: parent.name, rel: lang === 'ko' ? RELATION_WORD[rel.relation] : tb(lang, `relWord.${rel.relation}`) })
        : tb(lang, 'killNotSub', { name: t.name, parent: parent.name });
      const code = rel && rel.relation !== 'sub' ? 'not_sub' : 'not_parent';
      b.store.addEvent(parent.sessionId, 'branch_refused', { code, reason: msg, target: t.name });
      b.api.broadcast('branch.refused', { sessionId: parent.sessionId, name: parent.name, code, reason: msg, target: t.name });
      throw apiError(code, msg);
    }
    const ids = [...b.sessions.keys()];
    const order = o.only ? [] : workDescendantsOf(t.sessionId, ids, idx).map((x) => x.sessionId);
    order.push(t.sessionId);
    // 계보로는 아래지만 동료·독립으로 갈라져 남기는 세션(응답에 이름을 적는다)
    const keptIds = o.only ? [] : lineageKept(t.sessionId, ids, (id) => this.lineageOf(id), new Set(order));
    const kept = keptIds.map((id) => { const x = b.sessions.get(id); const p = this.lineageOf(id); const r = p ? idx.between(p, id) : null; return { name: x.name, relation: r ? r.relation : 'none' }; });
    const killed = [];
    for (const id of order) {
      const x = b.sessions.get(id);
      if (!x) continue;
      this.byParentKill.add(id); // P81: 부모가 끈 것이라 닫힘 알림을 보내지 않는다
      const kj = x.worker && x.worker.keep && x.worker.keptJob ? x.worker.keptJob : null; // lean-workers: --keep 워커가 마지막 착지 때 남긴 치우기 일
      const slotWt = !kj && x.cwd && x.workspaceKey ? (() => {
        const root = this.lander && typeof this.lander.wsRoot === 'function' ? this.lander.wsRoot(x.workspaceKey) : null;
        if (!root || !isSlotWorktree(x.cwd, root, boardWtRoot(b))) return null;
        return { root, worktree: x.cwd };
      })() : null;
      try {
        const r = await b.kill({ session: id, confirm: true }); if (!r.closed) this.byParentKill.delete(id);
        let cleanJob = kj;
        let cleaned = null;
        // 고정 슬롯 워크트리 워커를 child-kill로 닫았을 때: 깨끗하고 합쳐졌으면(커밋 없는 새 워커 포함) 30분 유예를 기다리지 않고 즉시 detached 주차해 다음 워커가 같은 슬롯을 바로 재사용하게 한다.
        // withRepoLock 안에서 점유·브랜치 확인과 주차를 함께 실행해 동시 makeChildWorktree와의 경합을 막는다.
        if (!cleanJob && slotWt && r.closed && this.lander) {
          cleaned = await withRepoLock(slotWt.root, async () => {
            if (isSlotBusy(b, slotWt.worktree)) return null;
            const pr = await gitProbe(slotWt.worktree).catch(() => null);
            const target = await this.lander.baseTarget(slotWt.root, null, this.lander.config(slotWt.root)).catch(() => null);
            if (!pr || !pr.isRepo || !pr.branch || !target) return null;
            cleanJob = { root: slotWt.root, worktree: slotWt.worktree, branch: pr.branch, target, keepBranch: true };
            return this.lander.clean(cleanJob, { locked: true });
          }).catch((e) => ({ ok: false, why: e.code || e.message }));
        } else if (cleanJob && r.closed && this.lander) {
          cleaned = await this.lander.clean(cleanJob).catch((e) => ({ ok: false, why: e.code || e.message })); // 깨끗하고 대상에 들었을 때만 지운다/주차한다(clean이 다시 본다)
        }
        if (cleaned) { b.store.addEvent(id, 'land_cleanup', { path: (cleanJob || slotWt).worktree, by: 'child-kill', ...cleaned }); this.lander.changed(null); }
        killed.push({ name: x.name, closed: !!r.closed, ...(cleaned ? { worktree: cleaned.ok ? 'removed' : 'kept:' + (cleaned.why || '?') } : {}), ...(cleaned && cleaned.ignored && cleanJob ? { note: this.lander.ignoredText(lang, cleanJob, cleaned).replace(/^\[Atrium\] /, '') } : {}) }); // note: 무시 파일을 옮긴 자리, 또는 옮기지 못해 워크트리를 남긴 까닭
      }
      catch (e) { this.byParentKill.delete(id); killed.push({ name: x.name, closed: false, error: e.code || e.message }); }
    }
    b.store.addEvent(parent.sessionId, 'branch_kill', { target: t.name, killed, kept });
    return { killed, kept };
  }

  // ---------- P81: 부모에서 떼기 → P159: 사람은 독립으로 두기 ----------
  // by: user(사람이 판에서) | head(--head의 첫 요청 뒤).
  // P159: 사람이 떼면 계보는 사실로 남기고 일 부모와의 관계를 독립(relation none, 출처 user)으로 둔다(independent). 되돌리기는 relation.set auto.
  // --head는 처음부터 부모 없이 띄우는 것이라 옛처럼 계보를 지운다(아래)
  detach(s, { by = 'user', notify = by === 'user' } = {}) {
    if (by === 'user') return this.independent(s, { notify });
    const b = this.b;
    const pid = s.parentSessionId;
    const lang = this.callerLang(s); // P423: --head 길(그 세션의 언어)
    if (!pid) throw apiError('no_parent', tb(lang, 'detachNoParent', { name: s.name }));
    if (this.gated(s.sessionId) || this.passing.has(s.sessionId)) throw apiError('gated', tb(lang, 'detachGated', { name: s.name }));
    const parent = b.sessions.get(pid) || null;
    const pname = parent ? parent.name : (this.rowOf(pid) || {}).name || '?';
    const info = this.info.get(s.sessionId) || null;
    s.parentSessionId = null;
    b.store.updateSession(s.sessionId, { parentSessionId: null });
    if (info) { this.info.delete(s.sessionId); b.store.setBranch(s.sessionId, null); }
    this.lost.delete(s.sessionId);
    for (const [d, sid] of this.firstOf) if (sid === s.sessionId) this.firstOf.delete(d);
    const l = b.store.linkByPair(pid, s.sessionId);
    if (l && !l.removedAt) {
      b.linkEvent(l, 'unlink', l.role || null, { why: 'detach', by }, { quiet: true });
      b.store.updateLink(l.linkId, { role: null, removedAt: Date.now() });
      b.api.broadcast('link.removed', { linkId: l.linkId, reason: 'detach' });
    }
    // 이 세션 아래의 단계 수를 다시 센다(기록의 depth도 맞춘다)
    const rows = [...b.sessions.values()].map((x) => ({ sessionId: x.sessionId, parentSessionId: x.parentSessionId || null }));
    const below = descendantsOf(s.sessionId, rows).map((r) => b.sessions.get(r.sessionId)).filter(Boolean);
    for (const x of below) { const i = this.info.get(x.sessionId); if (i && i.depth !== this.depth(x.sessionId)) this.noteChild(x.sessionId, { ...i, depth: this.depth(x.sessionId) }); }
    b.store.addEvent(s.sessionId, 'detached', { from: pname, parentSessionId: pid, by, role: info ? info.role : null });
    if (parent) b.store.addEvent(pid, 'branch_detached', { child: s.name, sessionId: s.sessionId, by });
    b.log(`branch detach ${s.name} from ${pname} (${by})`);
    if (b.broadcastSession) for (const x of [s, ...below, parent].filter(Boolean)) b.broadcastSession(x, { cause: 'detach' });
    if (notify) {
      if (parent) this.notices.add(pid, detachedParentLine(s.name, noticeLang(b, pid))); // P420: 받는 세션의 언어
      this.notices.add(s.sessionId, detachedChildLine(pname, noticeLang(b, s)));
    }
    return { detached: true, name: s.name, from: pname, by };
  }
  // P159: 사람이 판에서 "독립으로 두기"(session.detach, link.delete의 detach). 일 부모(명시한 하위 줄이나 계보 부모)와의 관계를 none으로 정한다.
  // 계보(parent_session_id)와 하위 세션 기록은 그대로다. 일 부모 → 이 세션 선의 역할 이름만 지운다(선은 독립 선으로 남는다)
  independent(s, { notify = true } = {}) {
    const b = this.b;
    const pid = this.relIndex().workParentOf(s.sessionId);
    const lang = boardLangOfBackend(b); // P423: 사람이 판에서(판 언어)
    if (!pid) throw apiError('no_parent', tb(lang, 'indepNoParent', { name: s.name }));
    if (this.gated(s.sessionId) || this.passing.has(s.sessionId)) throw apiError('gated', tb(lang, 'indepGated', { name: s.name }));
    const parent = b.sessions.get(pid) || null;
    const row = this.rowOf(pid) || {};
    const pname = parent ? shownName(parent) : row.name || '?';
    const up = parent || { sessionId: pid, name: row.name || '?' }; // 닫힌 일 부모: 관계 줄만 남긴다(선은 열지 않는다, setRelation)
    this.setRelation(up, s, 'none', { source: 'user', by: 'user', quiet: true });
    const l = parent ? b.store.linkByPair(pid, s.sessionId) : null;
    if (l && l.role) b.ensureLink(pid, s.sessionId, { role: null });
    b.store.addEvent(s.sessionId, 'detached', { from: pname, parentSessionId: pid, by: 'user', relation: 'none' });
    if (parent) b.store.addEvent(pid, 'branch_detached', { child: s.name, sessionId: s.sessionId, by: 'user', relation: 'none' });
    b.log(`branch independent ${s.name} from ${pname} (user)`);
    if (notify) {
      if (parent) this.notices.add(pid, detachedParentLine(s.name, noticeLang(b, pid))); // P420: 받는 세션의 언어
      this.notices.add(s.sessionId, detachedChildLine(pname, noticeLang(b, s)));
    }
    return { detached: true, name: s.name, from: pname, by: 'user', relation: 'none' };
  }
  // --head 세션: 첫 요청이 끝났으면(들어감, 못 들어감, 취소) 또는 첫 요청 없이 준비됐으면 뗀다. 신뢰 질문·관문 동안은 부모를 둔다
  maybeHead(s, state = null, delivery = null) {
    const info = this.info.get(s.sessionId);
    if (!info || !info.head || !info.headArmed || !s.parentSessionId) return false;
    if (this.gated(s.sessionId) || this.passing.has(s.sessionId)) return false;
    if (info.headPrompt) {
      const d = delivery && delivery.deliveryId === info.headPrompt ? delivery : this.b.store.getDelivery(info.headPrompt);
      if (d && !FINAL.has(d.status)) return false;
    } else {
      const st = state || (this.b.sessions.has(s.sessionId) ? this.b.summary(s).state : null);
      if (!['ready', 'working'].includes(st)) return false;
    }
    try { this.detach(s, { by: 'head', notify: false }); return true; } catch (e) { this.b.log(`head detach failed ${s.name}: ${e.message}`); return false; }
  }

  // ---------- P81: atrium me ----------
  // 부르는 세션의 지금 연결: 나, 부모, 열린 하위 세션, 역할 연결 양쪽, 연결마다 마지막 지시. 닫힌 하위 세션과 끊긴 연결은 뺀다
  // P263: 판의 잇기·끊기 알림이 없어졌으므로 그 알림이 주던 것(상대의 종류·패널)을 상대마다 싣는다
  // P454: --cwd·--worktree 없는 원격 하위의 기본 자리 → { via: 'map'|'worktree'|'home', machine, local, remote?, readOnly?, dirty? }
  async remotePlaceOf(machine, pcwd) {
    const local = String(pcwd).split(path.sep).join('/');
    const mg = this.b.machines;
    const hit = mapToRemote(mg && mg.pathsOf ? mg.pathsOf(machine) : [], local);
    if (hit) return { via: 'map', machine, local, remote: hit.remote, readOnly: hit.ro };
    const pr = await gitProbe(pcwd);
    if (pr.isRepo && repoHasCommit(pcwd)) return { via: 'worktree', machine, local, dirty: pr.changedFiles || 0 };
    return { via: 'home', machine, local };
  }
  // 띄우기 응답 줄: note(브랜치 줄 앞), warn(경고 줄)
  remotePlaceLines(rp, { name, lang }) {
    if (rp.via === 'map') return { note: [tplace(lang, 'placeMap', { machine: rp.machine, remote: rp.remote, ro: rp.readOnly, local: rp.local })], warn: null };
    if (rp.via === 'worktree') return { note: [tplace(lang, 'placeWt', { machine: rp.machine, local: rp.local, branch: 'worktree-' + name }), ...(rp.dirty > 0 ? [tplace(lang, 'dirty', { n: rp.dirty })] : [])], warn: null };
    return { note: [], warn: tplace(lang, 'placeHome', { machine: rp.machine, local: rp.local }) };
  }
  // 원격 세션 atrium me의 부모 폴더: 부모(이 PC 세션)의 지금 폴더와 그 원격 대응(지금의 경로 대응 표로). 원격 워크트리 하위면 부모 저장소와 브랜치
  parentFolderOf(s, info, lang) {
    const machine = remoteMachineOf(s);
    if (!machine) return null;
    const rp = (info && info.remotePlace) || null;
    const rec = (info && info.remoteWt) || null;
    const dirty = rp && rp.via === 'worktree' ? rp.dirty || 0 : 0;
    const tail = dirty > 0 ? ' · ' + tplace(lang, 'dirty', { n: dirty }) : ''; // 실시험: 공백만이면 브랜치 이름과 붙어 읽혔다
    if (rec) { const branch = (rec.places && rec.places.branch) || 'worktree-' + rec.name; return { machine, local: rec.root, remote: null, readOnly: null, worktree: { root: rec.root, branch }, dirty, text: tplace(lang, 'meWt', { root: rec.root, branch }) + tail }; }
    const p = s.parentSessionId ? this.b.sessions.get(s.parentSessionId) || null : null;
    if (p && remoteMachineOf(p)) return null;
    const raw = p ? (p.rt && p.rt.cwd) || p.cwd : rp ? rp.local : null;
    if (!raw) return null;
    const local = String(raw).split(path.sep).join('/');
    const mg = this.b.machines;
    const hit = mapToRemote(mg && mg.pathsOf ? mg.pathsOf(machine) : [], local);
    return hit ? { machine, local, remote: hit.remote, readOnly: hit.ro, worktree: null, dirty: 0, text: tplace(lang, 'meMap', { local, machine, remote: hit.remote, ro: hit.ro }) }
      : { machine, local, remote: null, readOnly: null, worktree: null, dirty: 0, text: tplace(lang, 'meNone', { local, machine }) };
  }
  // P453: 원격 기계(설정 remoteMachines 스위치가 켜져 판이 통로를 연 때만) → [{ name, state }] | null(꺼짐). state: connected | connecting | offline
  //   연결 여부는 spawnRemote(remote/board.mjs)와 같은 어댑터 machineConnected로 본다
  remoteMachinesView() {
    const mg = this.b.machines;
    if (!mg || !mg.on_) return null;
    const list = typeof mg.list === 'function' ? mg.list() : [];
    return list.map((m) => ({ name: m.name, state: this.machineStateWord(m.name) }));
  }
  machineStateWord(name) {
    const b = this.b;
    if (b.adapter && b.adapter.machineConnected && b.adapter.machineConnected(name)) return 'connected';
    const st = b.machines && typeof b.machines.stateOf === 'function' ? b.machines.stateOf(name) : 'offline';
    return ['connecting', 'reconnecting', 'installing', 'upgrading'].includes(st) ? 'connecting' : 'offline';
  }
  // P453: atrium child --machine을 띄우기 전에 꺼짐·모르는 기계·끊김을 판 언어 오류로(고칠 곳, 모르는 기계면 등록된 이름)
  machineGate(machine, lang) {
    const mg = this.b.machines;
    if (!mg || !mg.on_) throw apiError('unavailable', tb(lang, 'machineOff'));
    if (!mg.get(machine)) {
      const names = (this.remoteMachinesView() || []).map((x) => x.name);
      throw apiError('bad_request', names.length ? tb(lang, 'machineUnknown', { name: machine, list: names.join(', ') }) : tb(lang, 'machineNone', { name: machine }));
    }
    const st = this.machineStateWord(machine);
    if (st !== 'connected') throw apiError('unreachable', tb(lang, 'machineOffline', { name: machine, state: tb(lang, 'machineState.' + st) }));
  }
  // k11: 사람 명령 atrium spawn --machine(부모 없는 독립 세션). child --machine과 같은 검사와 글(꺼짐·모르는 기계·끊김·원격 경로)
  humanMachineGate(machine, cwd, lang) {
    this.machineGate(machine, lang);
    const mg = this.b.machines;
    if (!remotePath(cwd || '~', mg && mg.homeOf ? mg.homeOf(machine) : null)) throw apiError('bad_request', tb(lang, 'machineCwd', { name: machine, cwd: cwd || '~' }));
  }
  me(s) {
    const b = this.b;
    const mlang = noticeLang(b, s); // P420: 역할 낱말은 부르는 세션의 언어
    const info = this.info.get(s.sessionId) || null;
    const links = b.store.links().filter((l) => !l.removedAt);
    // P434: 마지막 지시의 앞 80자(text)에 그 연결로 간 마지막 에이전트 글의 전달(전달 ID·상태·까닭)과 전문(full)을 싣는다.
    //   실제 판 12-02: OmO 워커가 아직 대기열인 글(또는 OmO가 쥔 글)의 80자 앞부분 "…"만 보고 "글이 잘려 들어왔다"며 재전송을 부탁했다.
    //   cut: 앞부분만 보인다(첫 줄이 80자를 넘거나 줄이 더 있다). 화면 글은 상태와 함께 "앞부분·전문은 대화에·아직 안 들어감"을 적는다(texts meLastNote)
    const lastOf = (l) => {
      if (!l) return null;
      const st = b.store.linkPromptStats ? b.store.linkPromptStats(l.linkId) : { n: 0, at: null };
      if (!st.at && !l.lastText) return null;
      const raw = String(l.lastText || '');
      const first = raw.split('\n').find((x) => x.trim()) || '';
      let dv = null;
      try { dv = b.store.st ? b.store.st("SELECT delivery_id, text, status, reason FROM deliveries WHERE session_id = ? AND from_session = ? AND origin = 'agent' ORDER BY created_at DESC LIMIT 1").get(l.to, l.from) || null : null; } catch { dv = null; }
      const full = dv ? dv.text : raw || null;
      return { at: st.at || l.lastAt || null, text: clip(first, 80), cut: first.length > 80 || raw.trim() !== first.trim(), full, deliveryId: dv ? dv.delivery_id : null, status: dv ? dv.status : null, reason: dv ? dv.reason ?? null : null };
    };
    const stateOf = (x) => (b.sessions.has(x.sessionId) ? b.summary(x).state : 'closed');
    const wsName = (k) => { if (!k) return null; try { return workspaceNames(b.store.workspaces()).get(k) || k; } catch { return k; } };
    const g = s.git || null;
    const me = { name: shownName(s), agentName: s.agentName, paneId: s.paneId || null, kind: s.kind || 'claude', workspace: wsName(s.workspaceKey), cwd: String((s.rt && s.rt.cwd) || s.cwd || '').split(path.sep).join('/'),
      worktree: (info && info.worktree) || (g && g.isWorktree && g.root ? path.basename(g.root) : null), branch: g && g.branch ? g.branch : null, state: stateOf(s), ...modelEffortOf(s) }; // P299: 모델·노력 수준
    { const pf = this.parentFolderOf(s, info, this.callerLang(s)); if (pf) me.parentFolder = pf; } // P454: 원격 세션의 부모 폴더(이 PC)와 그 원격 대응
    // P156: 상위(일 부모)·동료·하위(일 자식)·독립으로 나눈다. 계보(누가 띄웠나)는 lineage에 남긴다
    const idx = this.relIndex();
    const pairLink = (x, y) => links.find((l) => l.from === x && l.to === y) || links.find((l) => l.from === y && l.to === x) || null;
    const srcOf = (x, y) => { const r = idx.explicitOf(x, y); return r ? r.source || 'agent' : 'auto'; };
    let parent = null;
    const wp = idx.workParentOf(s.sessionId);
    if (wp) {
      const p = b.sessions.get(wp) || null;
      const row = this.rowOf(wp) || {};
      const l = links.find((x) => x.from === wp && x.to === s.sessionId);
      const lineage = wp === s.parentSessionId;
      parent = { name: p ? shownName(p) : row.name || '?', agentName: p ? p.agentName : null, kind: p ? p.kind || 'claude' : row.kind || null, paneId: p ? p.paneId || null : null, role: roleWord((lineage && info && info.role) || (l && l.role) || null, mlang), order: lineage && info ? this.orderOf(s.sessionId) : null, state: p ? stateOf(p) : 'closed', closed: !p, head: !!(info && info.head), last: lastOf(l), source: srcOf(wp, s.sessionId) };
    }
    const kids = this.workChildren(s.sessionId, idx).sort((x, y) => (this.orderOf(x.sessionId) || 0) - (this.orderOf(y.sessionId) || 0) || x.createdAt - y.createdAt);
    const kidIds = new Set(kids.map((x) => x.sessionId));
    const children = kids.map((x) => { const i = this.info.get(x.sessionId) || {}; const own = x.parentSessionId === s.sessionId; return { name: shownName(x), agentName: x.agentName, kind: x.kind || 'claude', paneId: x.paneId || null, role: roleWord((own && i.role) || ((links.find((l) => l.from === s.sessionId && l.to === x.sessionId) || {}).role) || null, mlang), order: own ? this.orderOf(x.sessionId) : null, state: stateOf(x), worktree: i.worktree || null, last: lastOf(links.find((l) => l.from === s.sessionId && l.to === x.sessionId)), source: srcOf(s.sessionId, x.sessionId), ...modelEffortOf(x) }; });
    // 동료·독립(명시한 관계). spawnedBy: 이 세션을 띄운 쪽이 상대인지(계보 부모), spawned: 내가 띄운 세션인지
    const sideOf = (list) => list.map((r) => b.sessions.get(r.id)).filter(Boolean).map((x) => ({ name: shownName(x), agentName: x.agentName, kind: x.kind || 'claude', paneId: x.paneId || null, state: stateOf(x), source: srcOf(s.sessionId, x.sessionId), spawnedBy: s.parentSessionId === x.sessionId, spawned: x.parentSessionId === s.sessionId, last: lastOf(pairLink(s.sessionId, x.sessionId)) }));
    const peers = sideOf(idx.peersOf(s.sessionId));
    const independent = sideOf(idx.independentOf(s.sessionId));
    const sideIds = new Set([...idx.peersOf(s.sessionId), ...idx.independentOf(s.sessionId)].map((r) => r.id));
    const lp = s.parentSessionId ? (b.sessions.get(s.parentSessionId) || this.rowOf(s.parentSessionId)) : null;
    const lineage = lp && s.parentSessionId !== wp ? { name: shownName(lp) || lp.name || '?', relation: (idx.between(s.parentSessionId, s.sessionId) || {}).relation || 'none' } : null;
    // 역할 연결 양쪽(상위 → 나, 나 → 하위, 동료·독립은 위에 있다)
    const roles = [];
    for (const l of links) {
      if (!l.role) continue;
      const out = l.from === s.sessionId, inn = l.to === s.sessionId;
      if (!out && !inn) continue;
      if (inn && l.from === wp) continue;
      if (out && kidIds.has(l.to)) continue;
      if (sideIds.has(out ? l.to : l.from)) continue;
      const o = b.sessions.get(out ? l.to : l.from);
      if (!o) continue;
      roles.push({ dir: out ? 'out' : 'in', role: roleWord(l.role, mlang), name: shownName(o), agentName: o.agentName, kind: o.kind || 'claude', paneId: o.paneId || null, state: stateOf(o), last: lastOf(l) });
    }
    const news = this.news.meLine(s); // P204: 읽지 않은 동료 소식(없으면 칸이 없다)
    let plans = []; try { plans = this.plans.meLines(s); } catch {} // P304: 내가 관리하는 레인(없으면 칸이 없다)
    const pv = this.permView(s); // P296: 오케스트레이션 세션이면 허용 동사(하위면 줄어든다)
    // P453: 원격 기계(스위치가 켜져 있고 이 세션이 atrium child를 쓸 때만. 원격 기계 세션·child 없는 오케스트레이션 세션은 없다)
    const canChild = pv.scope !== 'remote' && (!pv.orchestrates || (Array.isArray(pv.allowed) && pv.allowed.includes('child')));
    const machines = canChild ? this.remoteMachinesView() : null;
    const docLine = this.docs && this.docs.hooklessNotice ? this.docs.hooklessNotice(s, { via: 'me' }) : null; // hook 없는 AGY 지휘 세션 첫 알림 보완
    return { at: Date.now(), me, parent, peers, children, independent, lineage, roles, ...(news ? { news } : {}), ...(plans.length ? { plans } : {}), ...(machines ? { machines } : {}), ...(docLine ? { docLine } : {}), ...(pv.orchestrates || pv.scope === 'remote' ? { permissions: pv } : {}), // P449: 원격 기계 세션도
      commands: { prompt: tb(this.callerLang(s), 'cmdPrompt'), wait: tb(this.callerLang(s), 'cmdWait'), read: tb(this.callerLang(s), 'cmdRead') } }; // P116. P419: 자리표시는 부른 세션의 언어
  }
}
installRelations(Branch); // P156
