// 판 설정(P6b, ARCH 4절 I7): 판 기록(meta 표의 `settings`)에 둔다. P16: 화면 언어(language, 기본 영어). 창과 Electron main이 settings.get으로 읽고 settings.updated 이벤트로 따라간다.
// 트레이 상주(tray, P14부터 기본 켜짐), P10의 보관 기간(archiveDays)과 리포 스스로 찾기(autoOpenRepos). 창 쪽 설정 화면은 P6c가 만들었다.
// P36: P8의 가지 펼치기 상한 셋(branchMaxChildren, branchMaxDepth, branchMaxTotal)을 없앴다. 판 기록에 남은 옛 값은 아래 옛 키처럼 읽지도 보이지도 않는다.
// P33: 옛 새 세션 기본값(claude*, codexArgs 등, launcher-migrate.mjs LEGACY_KEYS)은 호출자(launchers.mjs)로 옮겼다. 옛 키는 판 기록에 남지만(옛 코드로 돌아갈 때) 읽지도 보이지도 않는다.

import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/settings.mjs'; // P422: 이름표·도움말·오류 글(en·ko)
import { textError } from './text-error.mjs';
import { langOf } from './lang.mjs';
import { VOICE_MODELS, VOICE_LANGUAGES } from './voice-install.mjs';
import { VOICE_SERVERS } from './voice-hub.mjs';
const tS = makeT(TEXTS, 'settings');
// SETTINGS의 label·hint는 한국어(옮기기 전 글 그대로, 시험이 본다). describe(lang)가 판 언어 글을 고른다
const L = (k) => tS('ko', 'label.' + k);
const H = (k) => tS('ko', 'hint.' + k);

export const EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max']; // claude --effort. 빈 값이면 넘기지 않는다
export const PERMISSION_MODES = ['manual', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'];

export const LANGUAGES = ['en', 'ko']; // P16: 화면 언어. 새 판은 영어
export const WORK_LIGHT = ['on', 'system', 'off']; // P107: 작업 중 테두리 빛(app lib/work-light.js LIGHT_MODES와 같다)

export const SETTINGS = {
  language: { type: 'choice', default: 'en', options: LANGUAGES, label: L('language') },
  tray: { type: 'boolean', default: true, label: L('tray') },
  // P10: 보관과 리포 스스로 찾기(archive.mjs, recall.mjs). 0일이면 저절로 보관을 끈다(손 보관은 그대로)
  archiveDays: { type: 'number', default: 14, min: 0, max: 365, label: L('archiveDays') },
  autoOpenRepos: { type: 'boolean', default: true, label: L('autoOpenRepos') },
  // P386: 워크트리 위치. 판이 git worktree add로 만드는 워크트리(Claude Code가 아닌 하네스의 atrium child --worktree, 빠른 워크트리 세션)의 자리.
  //   비면 <리포>/.claude/worktrees/<이름>(P321·P382), 채우면 <위치>/<리포 ID>/<이름>(worktree-names.mjs boardWtBase, 리포 ID는 사용자 hook과 같은 꼴). claude -w는 Claude Code·hook이 정한다
  worktreeRoot: { type: 'string', default: '', max: 200, pattern: /^([A-Za-z]:[\\/][^<>:"|?*\r\n]*)?$/, hint: H('worktreeRoot'), label: L('worktreeRoot') },
  // heavy: 무거운 작업 차례(heavy.mjs, atrium heavy). 이 PC 전체에서 동시에 도는 무거운 작업(전체 시험·빌드·창 시험·실제 확인) 수
  heavySlots: { type: 'number', default: 1, min: 1, max: 8, label: L('heavySlots') },
  // heavy: 시험 임시 뿌리 자리. 채우면 판이 띄우는 세션 env에 ATRIUM_TEST_TMP로 넣어 npm test(scripts/test-tmp.mjs)가 그 아래에 임시 뿌리를 만든다.
  //   %TEMP%가 Defender 예외 밖이라 시험이 만든 수천 개 파일을 검사했다. 저장소 밖·예외 안 폴더를 준다(git 작업 트리 안이면 test-tmp가 쓰지 않는다). 창의 설정 화면에는 줄이 없다(atrium settings set)
  testTmpDir: { type: 'string', default: '', max: 200, pattern: /^([A-Za-z]:[\\/][^<>:"|?*\r\n]*)?$/, hint: H('testTmpDir'), label: L('testTmpDir') },
  // P49(R3): Tailscale로 온 요청의 로그인 사용자 제한. 켜져 있으면 이 PC에 로그인한 Tailscale 사용자와 허용 목록만 짝 맺고 연결한다. 이 PC의 창에서만 바꾼다
  remoteSameUser: { type: 'boolean', default: true, label: L('remoteSameUser') },
  // P58(S4): 원격 받기. 끄면 이 PC 밖에서 온 요청(바깥 요청, 짝 맺은 기기 연결)을 모두 거부하고 붙은 원격 연결을 닫는다. 이 PC의 창과 CLI는 그대로. Tailscale serve 설정은 건드리지 않는다
  remoteAccess: { type: 'boolean', default: true, label: L('remoteAccess') },
  remoteAllowedLogins: { type: 'string', default: '', max: 1000, pattern: /^[A-Za-z0-9._%+@,\s-]*$/, hint: H('remoteAllowedLogins'), label: L('remoteAllowedLogins') },
  // P56(S3): 웹 화면 로그인 세션의 수명. remote*라서 이 PC의 창·CLI만 바꾼다(backend.mjs settings.set)
  remoteSessionHours: { type: 'number', default: 12, min: 1, max: 168, label: L('remoteSessionHours') },
  remoteIdleMinutes: { type: 'number', default: 30, min: 5, max: 1440, label: L('remoteIdleMinutes') },
  // P62: 패스키로 확인. 끄면(기본) 짝 맺기만으로 세션을 받고 세션은 짝을 풀 때까지 이어진다(Tailscale 기기 묶기, 쿠키, Origin 확인은 그대로). 켜면 P56~P60처럼 패스키와 12시간·30분 세션
  remotePasskey: { type: 'boolean', default: false, label: L('remotePasskey') },
  // P69: 새 릴리즈 확인(GitHub, 몇 시간마다와 창을 켤 때). 알리기만 하고 업데이트는 사람이 누른다
  updateCheck: { type: 'boolean', default: true, label: L('updateCheck') },
  // P70: 업데이트 채널. stable은 정식 릴리즈만, dev는 dev 브랜치의 사전 릴리즈(v<x.y.z>-dev.<n>)도 알린다. 바꾸면 백엔드가 곧바로 다시 확인한다
  updateChannel: { type: 'choice', default: 'stable', options: ['stable', 'dev'], label: L('updateChannel') },
  // P384: 하위의 질문 창은 부모가 받는다(child-asks.mjs). 부모가 이 시간(분) 안에 답하지 않으면 사람에게 올린다(응답 필요·알림). 0이면 올리지 않는다
  childAskEscalateMin: { type: 'number', default: 10, min: 0, max: 1440, label: L('childAskEscalateMin') },
  // P441: 화면에서만 읽은 막힘(hook·기록의 질문이 아님)의 멈춤 알림은 이 시간(초) 이어질 때만(unit-stops.mjs). 0이면 바로. 창의 설정 화면에는 줄이 없다
  screenAskNoticeSec: { type: 'number', default: 30, min: 0, max: 3600, label: L('screenAskNoticeSec') },
  sleepAfterMin: { type: 'number', default: 30, min: 0, max: 1440, label: L('sleepAfterMin') },
  // P111: 세션 하나가 이 시간(분) 동안 쉬면 그 리포가 바빠도 그 세션만 잠재운다(sleep.mjs sessionSleepPlan). 리포 규칙(sleepAfterMin)이 먼저다
  sessionSleepAfterMin: { type: 'number', default: 30, min: 0, max: 1440, label: L('sessionSleepAfterMin') },
  // done-autoclose: 마지막 일을 done ok로 닫은 하위 세션을 보고 뒤 이 시간(분)이 지나면 닫고 보관한다(done-close.mjs, --keep은 둔다)
  doneCloseAfterMin: { type: 'number', default: 10, min: 0, max: 1440, label: L('doneCloseAfterMin') },
  // P107: 작업 중 테두리 빛. 보드의 작업 중 세션 노드 둘레를 따라 도는 빛. Windows "애니메이션 효과"가 꺼진 PC는 창이 늘 움직임 줄이기라
  // 운영체제 설정만 따르면 보이지 않아 기본은 켬. 창·휴대폰이 문서 뿌리 data-work-light로 받아 CSS가 정한다(app lib/work-light.js). 끔이면 멈춘 상태 색 테두리
  workLight: { type: 'choice', default: 'on', options: WORK_LIGHT, label: L('workLight') },
  // 카드의 얼굴(모든 세션에 하나): term은 터미널, read는 읽기 화면(대화 기록으로 그림, read-view.mjs). 잠든 카드·셸·원격 세션은 늘 그대로. 휴대폰은 기기마다 따로 고른다
  cardFace: { type: 'choice', default: 'term', options: ['term', 'read'], label: L('cardFace') },
  // P146: 성능 기록(진단). 켜면 창(데스크톱·웹)이 30초마다 판 움직임 요약(프레임 간격, 긴 작업, 휠 지연, 노드·터미널 수)을 백엔드 로그에 남긴다. 10분 뒤 저절로 꺼진다(perf-trace.mjs)
  perfTrace: { type: 'boolean', default: false, label: L('perfTrace') },
  // P447: 원격 기계(개발자 기능, 사람 결정 기본 끔). 켜면 설정 › 원격 기계와 새 세션 창의 기계 칸이 보이고 판이 등록된 기계에 ssh 통로를 연다(remote/manager.mjs)
  remoteMachines: { type: 'boolean', default: false, label: L('remoteMachines') },
  // card-replies: 에이전트가 남긴 할 일 카드의 Windows 알림과 트레이 표시(창 notify.js, 트레이 tray.mjs)
  cardNotify: { type: 'boolean', default: true, label: L('cardNotify') },
  // P211: 구독 사용량 알림. 한 한도 창이 90%를 넘으면 그 창이 리셋될 때까지 한 번 알린다(usage.mjs)
  usageAlerts: { type: 'boolean', default: true, label: L('usageAlerts') },
  // P314: 사용량 직접 묻기(usage-probe.mjs). 값이 이 간격보다 낡고 그 구독 세션이 일하지 않으면 하네스 명령으로 묻는다(Codex는 주기적으로, Claude·잔액은 알약을 펼칠 때)
  usageProbe: { type: 'boolean', default: true, label: L('usageProbe') },
  usageProbeMin: { type: 'number', default: 10, min: 2, max: 240, label: L('usageProbeMin') },
  // 음성 입력 로컬 엔진(voice-install.mjs). 모델은 받아 둔 것 안에서 고른다(pickModel), 언어 auto는 엔진이 찾는다. 바꾸면 쉬는 엔진을 내린다(backend.mjs)
  // 받아쓰는 곳(voice-hub.mjs): own은 판 전용 엔진, shared는 이 PC의 공용 음성 서버. 주소는 고르지 못한다(서버의 토큰을 다른 곳으로 보내지 않는다)
  voiceServer: { type: 'choice', default: 'own', options: VOICE_SERVERS, label: L('voiceServer') },
  voiceModel: { type: 'choice', default: 'auto', options: VOICE_MODELS, label: L('voiceModel') },
  voiceLanguage: { type: 'choice', default: 'auto', options: VOICE_LANGUAGES, label: L('voiceLanguage') },
  // 음성 받아쓰기 다듬기(voice-fix.mjs): 켜면 확정 글을 Claude Haiku(Anthropic API 키)가 다듬는다. 글이 PC 밖으로 나가므로 기본 끔, 이 PC의 창만 바꾼다(backend.mjs settings.set)
  voiceFix: { type: 'boolean', default: false, label: L('voiceFix') },
  // 다듬기의 맞는 이름(voice-fix.mjs parseNames): 맞는 표기만 한 줄에 하나 또는 쉼표로. 틀린 표기 목록이 아니다. 다듬기 문맥 맨 앞에 든다.
  //   나가는 글의 내용만 바꾸고 글을 밖으로 내보내는 스위치(voiceFix)는 아니라 휴대폰·웹도 바꿀 수 있다. 줄바꿈 말고는 제어 글자와 꺾쇠를 받지 않는다
  voiceTerms: { type: 'string', default: '', max: 600, pattern: /^[^\x00-\x09\x0b-\x1f\x7f<>]*$/, hint: H('voiceTerms'), label: L('voiceTerms') },
  // P347: Hermes 사용량(usageHermes)과 옛 열 지도로 되돌리는 숨은 설정(missionStyle)은 걷었다. 판 기록에 남은 옛 값은 get()이 읽지 않는다(SETTINGS에 없는 키)
  // P286: 자동 결정 카드. 사람과 직접 일하는 세션이 atrium ask 없이 사람에게 묻는 글로 턴을 끝내면 판이 그 질문으로 "자동" 결정 카드를 만든다(decisions.mjs)
  autoDecisions: { type: 'boolean', default: true, label: L('autoDecisions') },
  // P306: 사람이 목표 레인을 바꾸면(체크·focus·측정값 등) 그 레인의 관리자에게 알리는 때(plan-notify.mjs). 마일스톤이 모두 체크되면 next여도 곧바로 한 번
  planNotify: { type: 'choice', default: 'next', options: ['next', 'now', 'off'], label: L('planNotify') },
  // P501: 레인 깨우기(lane-drive.mjs, 깨우기를 켠 레인만). 관리자가 쉬는 동안 바뀐 것을 모아 이 시간 뒤 한 글로, 진행 없이 쉬면 재촉 한 번, 연속 깨움 상한
  laneWakeSec: { type: 'number', default: 60, min: 0, max: 3600, label: L('laneWakeSec') },
  laneNudgeMin: { type: 'number', default: 10, min: 1, max: 1440, label: L('laneNudgeMin') },
  laneWakeCap: { type: 'number', default: 8, min: 1, max: 100, label: L('laneWakeCap') },
  // P316: 할 일 정리(todo-tidy.mjs). 자동 할 일 카드 후보를 작은 모델(하네스의 헤드리스 실행, 구독)로 걸러 낸다. 끄면 규칙만
  todoTidyMode: { type: 'choice', default: 'on', options: ['on', 'off'], label: L('todoTidyMode') },
  todoTidyKind: { type: 'choice', default: 'claude', options: ['claude', 'codex', 'agy'], label: L('todoTidyKind') },
  todoTidyModel: { type: 'string', default: 'haiku', max: 80, pattern: /^([A-Za-z0-9][A-Za-z0-9._:\/\[\]-]{0,79})?$/, hint: H('todoTidyModel'), label: L('todoTidyModel') },
  todoTidyEffort: { type: 'choice', default: 'low', options: EFFORTS, label: L('todoTidyEffort') },
  todoTidyPerHour: { type: 'number', default: 30, min: 0, max: 600, label: L('todoTidyPerHour') },
  // P338: 봇이 쓰는 런처(설정 › 런처의 ID). 비면 옛 키(종류·모델·노력)를 그대로 쓴다. 고르면 하네스·모델·노력이 런처를 따르고, 봇의 모델·노력 키가 비어 있지 않으면 그 값이 덮어쓴다(resolveBotSettings)
  todoTidyLauncher: { type: 'string', default: '', max: 40, pattern: /^[A-Za-z0-9_-]{0,40}$/, hint: H('todoTidyLauncher'), label: L('todoTidyLauncher') },
  // 2026-12-10: 병합 봇(merger) 칸(mergerMode·mergerKind·mergerModel·mergerEffort·mergerLauncher·mergerPermission)은 걷었다. 판 기록에 남은 옛 값은 get()이 보이지 않는다(정의에 있는 키만)
  // P341: 자원 감시(resource-guard.mjs). 판이 띄운 세션의 우선순위 낮추기(자동, 되돌릴 수 있음)와 폭주 감지(배지·할 일 카드)와 그 기준값.
  //   P392: CPU 기준 칸(guardCpuPct·guardCpuMin·guardBgCpuMin)은 걷었다. 판 기록에 남은 옛 값은 get()이 보이지 않는다(정의에 있는 키만)
  // lean-workers: atrium child로 띄우는 Claude Code 하위를 가볍게(worker-tools.mjs). 늘 켤 플러그인·MCP 이름은 쉼표 목록
  workerLean: { type: 'boolean', default: true, label: L('workerLean') },
  workerPlugins: { type: 'string', default: '', max: 600, pattern: /^[A-Za-z0-9._@:\/,\s-]*$/, hint: H('workerPlugins'), label: L('workerPlugins') },
  workerMcp: { type: 'string', default: '', max: 600, pattern: /^[A-Za-z0-9._@:\/,\s-]*$/, hint: H('workerMcp'), label: L('workerMcp') },
  guardLowerPriority: { type: 'boolean', default: true, label: L('guardLowerPriority') },
  guardDetect: { type: 'boolean', default: true, label: L('guardDetect') },
  guardMemGB: { type: 'number', default: 3, min: 1, max: 256, label: L('guardMemGB') },
  guardGrowMin: { type: 'number', default: 10, min: 0, max: 240, label: L('guardGrowMin') },
  guardInstantX: { type: 'number', default: 2, min: 0, max: 20, label: L('guardInstantX') }, // P348. P392: 메모리만
  // P114의 숨은 설정 terminalBackend는 P117에서 없앴다. P129·P132: 터미널 백엔드는 herdr-core(hc) 하나다. 판 기록(meta terminalBackend)은 옛 판 옮기기(herdr-migrate)만 쓴다
};
// P313: 보조 에이전트 표(설정 › 에이전트 탭). 판이 쓰는 보조 에이전트마다 이름(id), 사전 묶음(dict), 칸 → 설정 키 묶음.
//   창은 settings.get의 agents(agentsTable)로 이 표를 받아 에이전트마다 같은 꼴의 칸(켬/물어봄/끔·하네스 종류·모델·노력·승인 방식)을 그린다(app lib/agents.js).
//   기본값과 고를 값은 위 SETTINGS에서 온다. 표에 없는 칸은 그리지 않는다. ready false는 자리만(창은 숨긴다, 기능은 다음 일).
//   새 보조 에이전트: SETTINGS에 키 묶음 + 여기 한 줄 + 창 사전 묶음(name·desc·…Hint) + (있으면) 창의 그만의 칸(Agents.jsx AGENT_EXTRAS).
export const AGENT_FIELDS = ['mode', 'launcher', 'kind', 'model', 'effort', 'permission']; // P338: launcher(봇이 쓰는 런처 ID)
export const HELPER_AGENTS = [
  { id: 'todoTidy', dict: 'todoTidy', keys: { mode: 'todoTidyMode', launcher: 'todoTidyLauncher', kind: 'todoTidyKind', model: 'todoTidyModel', effort: 'todoTidyEffort' }, ready: true }, // P316: 할 일 정리(자동 할 일 카드 후보를 작은 모델로 걸러 냄). 시간당 상한은 창의 그만의 칸
];
export function agentsTable() {
  return HELPER_AGENTS.map((a) => ({
    id: a.id, dict: a.dict, ready: !!a.ready,
    fields: AGENT_FIELDS.filter((f) => a.keys[f] && SETTINGS[a.keys[f]]).map((f) => {
      const d = SETTINGS[a.keys[f]];
      return { field: f, key: a.keys[f], default: d.default, ...(d.type === 'choice' ? { options: d.options } : {}) };
    }),
  }));
}

// P338: 봇 설정 풀기(판이 할 일 정리를 띄울 때). 봇의 런처 ID가 있고 그 런처가 있으며 봇이 받는 하네스면 종류 = 런처의 하네스,
//   모델·노력 = 봇 키 값(덮어쓰기)이 있으면 그것, 없으면 런처의 값. 런처가 없어졌거나 ID가 비면 옛 키 그대로(옮기기 걱정 없음). find(id) → 런처 | null
export const BOT_LAUNCHER_KEYS = [
  { launcher: 'todoTidyLauncher', kind: 'todoTidyKind', model: 'todoTidyModel', effort: 'todoTidyEffort', allowed: ['claude', 'codex', 'agy'] },
];
export function resolveBotSettings(set, find) {
  const out = { ...(set || {}) };
  for (const k of BOT_LAUNCHER_KEYS) {
    const id = out[k.launcher];
    if (!id || typeof find !== 'function') continue;
    let l = null; try { l = find(id); } catch { l = null; }
    if (!l || !l.harness || l.harness === 'shell' || l.harness === 'command' || (k.allowed && !k.allowed.includes(l.harness))) continue;
    out[k.kind] = l.harness;
    out[k.model] = out[k.model] || l.model || '';
    out[k.effort] = out[k.effort] || l.effort || '';
  }
  return out;
}

export const DEFAULTS = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.default]));

// P49: 원격 접속 규칙(remote*: 원격 받기, 사용자 규칙, 세션 수명, P62 패스키로 확인)을 바꾸는 요청인가. 이 PC의 창·CLI만 바꾼다(backend.mjs settings.set)
export const touchesVoiceFix = (p) => !!p && typeof p === 'object' && (Object.prototype.hasOwnProperty.call(p, 'voiceFix') || p.key === 'voiceFix');
export const touchesRemoteRules = (p) => !!p && typeof p === 'object' && (Object.keys(p).some((k) => k.startsWith('remote')) || String(p.key || '').startsWith('remote'));

const BOOL = { true: true, false: false, on: true, off: false, '1': true, '0': false, yes: true, no: false };
// 바꿀 값 확인: 모르는 키와 맞지 않는 값은 거부한다. 'on'/'off' 같은 글도 받는다(atrium CLI)
export function normalizePatch(patch) {
  if (!patch || typeof patch !== 'object') throw textError('bad_request', 'settings.patchEmpty');
  const out = {};
  for (const [k, v] of Object.entries(patch)) {
    const d = SETTINGS[k];
    if (!d) throw textError('bad_request', 'settings.unknown', { k });
    if (d.type === 'boolean') {
      const b = typeof v === 'boolean' ? v : BOOL[String(v).toLowerCase()];
      if (b === undefined) throw textError('bad_request', 'settings.bool', { k });
      out[k] = b;
    } else if (d.type === 'number') {
      const n = typeof v === 'number' ? v : Number(String(v).trim());
      if (!Number.isInteger(n) || n < d.min || n > d.max) throw textError('bad_request', 'settings.number', { k, min: d.min, max: d.max });
      out[k] = n;
    } else if (d.type === 'choice') {
      const c = String(v ?? '').trim();
      if (!d.options.includes(c)) throw textError('bad_request', 'settings.choice', { k, options: d.options });
      out[k] = c;
    } else if (d.type === 'string') {
      const t = String(v ?? '').trim();
      if (t.length > d.max || (d.pattern && !d.pattern.test(t))) throw textError('bad_request', 'settings.string', { k, max: d.max, pattern: !!d.pattern });
      out[k] = t;
    }
  }
  return out;
}

export class Settings {
  constructor({ store, broadcast }) { this.store = store; this.broadcast = broadcast; }
  // 정의에 있는 키만 보인다(옛 키 claude* 등은 판 기록에만 남는다)
  get() { const raw = this.store.getMeta('settings') || {}; return Object.fromEntries(Object.keys(SETTINGS).map((k) => [k, k in raw ? raw[k] : DEFAULTS[k]])); }
  // P422: 이름표는 판 언어(없으면 지금 설정 language)
  describe(lang = null) { const l = langOf(lang || this.get().language); return Object.fromEntries(Object.entries(SETTINGS).filter(([, v]) => !v.hidden).map(([k, v]) => [k, { type: v.type, default: v.default, label: tS(l, 'label.' + k), ...(v.type === 'number' ? { min: v.min, max: v.max } : {}), ...(v.type === 'choice' ? { options: v.options } : {}), ...(v.type === 'string' ? { max: v.max } : {}) }])); }
  // settings.set { tray: true } 또는 { key: 'tray', value: true }
  set(p) {
    const patch = normalizePatch(p && p.key ? { [p.key]: p.value } : p);
    const next = { ...this.get(), ...patch };
    this.store.setMeta('settings', { ...(this.store.getMeta('settings') || {}), ...next }); // 옛 키는 지우지 않는다
    this.broadcast('settings.updated', next);
    return next;
  }
}
