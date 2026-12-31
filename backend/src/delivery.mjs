// 전달 대기열(ARCH 4절 B1). 세션마다 먼저 넣은 것부터 하나씩 보낸다. 한 세션이 응답을 기다리는 동안 다른 세션은 막지 않는다(E3 2.4).
// 상태: queued(이유) → sending → sent → confirmed | unconfirmed. 그 밖에 failed(이유), cancelled.
import crypto from 'node:crypto';
import { compactOpen } from './state.mjs';
import { EventEmitter } from 'node:events';
import { toLF, promptMatches, packText } from './text.mjs';
import { bashInputOf } from './transcript.mjs'; // P445
import { riskyKind, dropRiskyWords } from './risky-words.mjs'; // P380: OmO 세션에 넣는 글에서 위험 낱말을 뺀다
import { STALL_NOTICE_MS } from './queue-notice.mjs'; // omo-steer-late: 늦은 글 기준(15분 알림과 같은 값)
import { runJob } from './loop-watch.mjs';

const FINAL = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']);
// P249: 옛 rig(1·2) 고리가 붙잡아 둔 전달의 까닭. 고리가 없어졌으므로 다시 뜰 때 보내지 않고 취소로 닫는다
const OLD_PARKED = 'loop_paused';
// P106: 터미널이 agent.prompt를 받지 않은 까닭(오류 코드) → 기다리는 이유. 같은 전달을 곧바로 다시 보내지 않고 물러난다
const REFUSED = { agent_not_found: 'no_agent', agent_not_ready: 'no_agent', agent_blocked: 'waiting', unreachable: 'terminal_down' };
// P215: 이 까닭으로 맨 앞에서 기다리는 시간은 짧은 상한(deliveryMaxWaitMs, 15분)에 넣지 않는다. 받는 세션이 턴을 도는 중(working)이거나
//   그 턴 안에서 사람의 답(권한·질문, waiting)을 기다린다: 턴이 끝나면 넣는다. 아주 긴 턴은 큰 상한(deliveryLongWaitMs, 12시간)이 끊는다
export const LONG_WAIT = new Set(['working', 'waiting']);
// P258: 미확인(unconfirmed)으로 끝난 전달을 늦은 확인을 위해 기억해 두는 시간(cfg.lateConfirmMs). 압축 중 넣은 글은 Claude Code가 쥐고 있다가
//   압축이 끝난 뒤 제출한다(1~2분). 그 안에 그 세션의 UserPromptSubmit이 그 글과 맞으면 confirmed(이유 late)로 바꾼다. 메모리에만 둔다(판이 다시 뜨면 잊는다)
export const LATE_CONFIRM_MS = 10 * 60000;
// P440: 판 대기열에서 이만큼(cfg.staleHeaderMs) 넘게 기다린 에이전트 글은 넣을 때 "N분 전에 보낸 글" 한 줄을 앞에 붙인다(staleFront, 사람 결정 2026-12-03 카드 #1040).
//   실제 판 12-03: OmO goal 워커에게 간 head 승인이 몇 시간 대기열에 있었고, 그사이 같은 내용이 --wait 답으로 먼저 갔다. 늦게 들어간 글이 새 지시처럼 읽히지 않게 한다.
//   잰 때는 글을 넣은(또는 --replace로 고친) 때부터. --raw 글(슬래시 명령은 맨 앞이어야 한다)과 판·사람 글에는 붙이지 않는다
export const STALE_HEADER_MS = 10 * 60000;
// P442: Claude Code의 로컬 슬래시 명령인가(/autocompact 400k, /effort xhigh, /model, /cost, /compact 같은 한 줄). 순수 함수.
//   이 명령은 대화 턴을 열지 않아 UserPromptSubmit hook이 오지 않는다(실측 2.1.335: 명령은 1초 안에 돌고 입력 칸이 빈다).
//   그래서 제출 확인을 기다리던 전달이 30초 넘게 sent로 남아 그 세션의 뒤 글을 판 대기열에 묶었다(사람 보고 2026-12-03, 휴대폰 명령 바).
//   한 줄이고 "/" 뒤가 영문자로 시작하는 이름(플러그인 이름:명령 포함)이며, 이름 뒤에는 빈칸과 인자만 온다. 경로(/c/Users…)는 아니다
export function isSlashCommand(text) {
  const s = String(text || '').trim();
  return !/\n/.test(s) && /^\/[A-Za-z][\w:.-]*(?:[ \t][^\n]*)?$/.test(s);
}
// P445: Claude Code 셸 명령("!" 맨 앞)인가. 순수 함수. 붙여 넣은 글의 첫 글자가 "!"면 Claude Code는 셸 모드로 그 글 전체(여러 줄도)를 셸에서 돌린다
//   (개발용 판 실측 2026-12-03: 기록에 user 줄 <bash-input>…</bash-input>이 보낸 뒤 0.2~0.5초에 생기고 UserPromptSubmit hook은 오지 않는다).
//   고치기 전에는 P79 손쓰기가 빈 입력 칸을 보고 다시 보내 모든 "!" 명령이 두 번 돌았고, 뒤 글이 13~44초 묶였다. 앞에 빈칸이 있으면 셸 모드가 아니다
export function isBangCommand(text) {
  const s = String(text || '');
  return s[0] === '!' && s.slice(1).trim().length > 0;
}
// send-when 1: 판이 앞에도 뒤에도 아무것도 붙이지 않는 전달인가. 순수 함수. --raw 글과 사람이 보낸 명령("/이름", "!명령")이다. 하네스(Claude Code·Codex·OmO 등)는 명령이
//   입력 맨 앞일 때만 명령으로 받고 뒤에 붙은 글은 인자나 셸 줄이 된다. 붙었을 답·알림은 꺼내지 않고 남겨 다음 보통 글에 싣는다(attachFront·doc-watch beforeDeliver·backend send).
//   보낼 때마다 지금 글로 본다: 대기 중에 고친 글과 다시 뜬 판이 되살린 글도 맞다
export const sendsBare = (d) => !!d && (!!d.raw || (d.origin === 'human' && (isSlashCommand(d.text) || isBangCommand(d.text))));
// P445: "!" 글의 셸 명령 부분(기록의 <bash-input> 안과 견준다). 줄바꿈은 LF, 앞뒤 빈칸은 뗀다
export const bangBody = (text) => toLF(String(text || '').slice(1)).trim();
// P445: 셸 모드 입력 칸의 글(screen.mjs claudeBashBox, "!" 뒤)이 보낸 "!" 명령인가. 화면 폭에서 꺾인 줄을 이을 때 생기는 빈칸은 보지 않는다. 순수 함수
export function bashBoxIsOurs(boxText, text) {
  if (boxText == null) return false;
  const bare = (s) => String(s || '').replace(/\s+/g, '');
  const got = bare(boxText), want = bare(bangBody(text));
  if (!got || !want) return false;
  return got.startsWith(want.slice(0, 30)) || (got.length >= 8 && want.startsWith(got));
}
// P106: n번째 거부 뒤 다시 보내기까지 기다릴 시간(0.5초에서 두 배씩, 30초까지)
export function retryDelay(n, cfg = {}) {
  const base = cfg.deliveryBackoffMs ?? 500, max = cfg.deliveryBackoffMaxMs ?? 30000;
  return Math.min(max, base * 2 ** Math.max(0, n - 1));
}

// 세션 상태로 지금 보낼 수 있는지 판단한다. 보낼 수 없으면 기다리는 이유를 돌려준다.
export function blockReason(view, now, cfg) {
  if (!view || view.closed) return 'closed';
  if (view.held) return 'taking_back'; // 사람이 보낸 메시지를 거두는 중(take-back.mjs). 다시 보내는 그 전달만 지나간다
  if (!view.termConnected) return 'terminal_down';
  if (view.state === 'sleeping') return 'sleeping'; // P21(D4): 판이 깨운 뒤(ready) 보낸다. 이 이유로 기다리면 백엔드가 깨운다
  if (view.state === 'starting') return 'starting'; // 규칙 3(패널이 claude를 찾기 전도 시작 중으로 본다)
  if (!view.agentPresent) return 'no_agent'; // 규칙 1: claude가 돌고 있는 패널에만
  switch (view.state) {
    case 'waiting': return 'waiting'; // 규칙 2
    case 'starting': return 'starting'; // 규칙 3
    case 'trust_wait': return 'trust_wait'; // 규칙 3
    case 'working': if (view.bgOnly) break; return 'working'; // P240: 턴은 끝났고 뒤 일만 돌면 쉬는 것처럼 보낸다. 턴 중에는 보내지 않는다(Claude Code 자체 대기열과 섞지 않기 위해)
    case 'exited': return 'no_agent';
    default:
  }
  if (view.lastUserInputAt && now - view.lastUserInputAt < cfg.inputQuietMs) return 'user_typing'; // 규칙 4
  return null;
}

// P240: 턴은 끝났는데 판(hc)이 working으로 보는 Claude Code 세션인가(뒤 셸·뒤 하위 에이전트·MCP 등). 순수 함수. 전달이 쓰는 view의 bgOnly(backend.deliveryView)가 Claude Code는 이것 하나로 정한다
//   (AGY는 화면과 대화 기록 sleeper.agyIdleNow, OmO는 기록의 생명 주기 omo-record.mjs omoBgOnlyOf).
//   판(hc)은 뒤 일이 돌면 턴이 끝나도 working으로 본다(P92·P164). 카드 표시는 그대로 working이고, 전달만 기다리지 않고 보통 보내기로 넣는다.
//   rt: 세션 runtime, state: deriveState 결과, bg: 도는 뒤 일(backgroundOf·backgroundList, 없으면 null)
//   - 판이 띄운 Claude Code(hook)만. 다른 종류는 턴 끝 신호가 없다
//   - 마지막 Stop이 마지막 UserPromptSubmit 뒤에 왔다(turn.endedAt ≥ startedAt) + 그 뒤 주 에이전트의 도구 hook이 없다(rt.toolAt)
//   - bg-queue(사용자 2026-12-12 "추론을 멈추면 그냥 들어가게"): 뒤 일 수(bg)는 보지 않는다. 판이 모르는 뒤 일(MCP 서버, 목록에 없는 뒤 셸,
//     압축 하위 에이전트의 SubagentStop이 목록을 비운 경우)로 working이어도 턴 끝이면 넣는다. needBg(SDK 세션)만 전처럼 뒤 일이 보여야 한다
//   - 압축: 턴 안에서 시작한 압축(PreCompact가 그 턴의 Stop보다 먼저)은 Claude Code가 뒤에서 돌리고 PostCompact는 다음 턴이 열릴 때에야 온다
//     (실제 판: 뒤 하위 에이전트가 터미널을 working으로 붙든 채 estimate compacting이 3시간 남아 전달이 막혔다). 그래서 막지 않는다.
//     턴이 끝난 뒤 시작한 압축(쉬는 동안의 압축, 사람의 /compact)은 PostCompact까지 기다린다(compactBlocks)
//   뒤 일이 끝나 Claude Code가 스스로 새 턴(<task-notification>)을 열면 UserPromptSubmit이 오지 않을 수 있다. 그 턴의 첫 도구 hook 전에 넣은 글은
//   Claude Code 대기 메시지가 된다(턴 중 입력, canTypeNow·_typeNow 길과 같다). 그 턴이 끝나면 UserPromptSubmit이 와서 확인된다
export function bgOnlyOf(rt, state, bg, { kind = 'claude', hooked = true, needBg = false } = {}) {
  if (!rt || (kind || 'claude') !== 'claude' || !hooked) return false;
  if (!state || state.state !== 'working') return false;
  const t = rt.turn || {};
  if (!t.startedAt || !t.endedAt || t.endedAt < t.startedAt) return false;
  if (rt.toolAt && rt.toolAt > t.endedAt) return false;
  if ((state.estimate === 'compacting' || compactOpen(rt)) && compactBlocks(rt)) return false; // 화면이 뒤 압축을 보이지 않아도(estimate 없음) 전달의 판정은 그대로
  return needBg ? !!bg && Number(bg.n) > 0 : true;
}
// bg-queue: 지금 도는 압축이 턴 끝(Stop) 뒤에 시작했는가 = 전달을 막는 압축. 턴 안에서 시작한 뒤 압축은 막지 않는다(bgOnlyOf)
export function compactBlocks(rt) {
  const c = rt && rt.compact, end = rt && rt.turn && rt.turn.endedAt;
  if (!c || c.endedAt) return false;
  return !end || c.at >= end;
}

// P90: 휴대폰 입력 줄은 "일하는 중이면 바로 넣기"(typeNow)로 보낸다. PC 터미널에서 Enter를 친 것처럼 Claude Code가 자기 대기 메시지로 받아 둔다.
// 판이 띄운 Claude Code(hook 있음)가 working일 때만이다. waiting·trust_wait(권한·질문·신뢰 화면), starting, ready, 셸, 다른 종류, hook 없는 세션은 B1 그대로.
// 입력 칸에 쓰던 글이 있거나 입력 칸을 못 읽으면 넣지 않는다(_typeNow). 막힌 패널은 터미널의 prompt가 글을 넣기 전에 거부한다(agent_blocked)
// P271(이슈 #19): 일하는 중인 Codex도 받는다. Codex는 일하는 중 입력 칸의 글에 Enter를 치면 지금 턴에 끼워 넣는다(Tab은 턴 뒤로 미룬다).
//   판은 붙여 넣고 화면에서 다 들어간 것을 본 뒤 Enter를 친다(adapter.pastePrompt). 제출 확인은 화면(입력 칸이 비고 대화에 보임, P184)
// P383: OmO(omo)는 일하는 중 Enter가 스티어링 대기열이다(지금 턴의 도구 호출을 마친 뒤 다음 모델 호출 전에 들어간다). 자체 오케스트레이션이어도 스티어링을 받는다
export const STEER_ORCH_KINDS = new Set(['omo']);
// P427: 일하는 중 스티어링(typeAside)에 입력 칸의 쓰다 만 글을 비키고 넣는 종류. Claude Code(P143, 치워 두기)와 OmO(지우기, 정확히 아는 글만).
//   Codex는 비우기 키 Ctrl+C가 지금 턴을 멈추므로 기다린다(P271).
//   AGY도 일하는 중 Ctrl+C가 입력 칸을 비우지 않고 진행 중인 턴을 중단한다(1.6.7 실측). 그래서 Codex처럼 쓰다 만 글이 있으면 비키지 않고 기다린다(draft_in_box).
export const ASIDE_NOW_KINDS = new Set(['claude', 'omo']);
const orchBlocks = (o, kind) => !!(o && o.on !== false) && !STEER_ORCH_KINDS.has(kind || 'claude');
export function canTypeNow(view) {
  if (view && orchBlocks(view.orch, view.kind)) return false; // P296: 대기열만(P383: OmO는 뺀다)
  if (!view || view.closed || view.held || !view.termConnected || !view.agentPresent || view.state !== 'working') return false;
  const kind = view.kind || 'claude';
  return kind === 'codex' || kind === 'omo' || kind === 'agy' || (kind === 'claude' && !!view.hooked); // P383: OmO. AGY(1.6.7 실측): 일하는 중 글+Enter는 AGY 대기/즉시 전달(▸ 줄), 쓰던 글 있으면 기다림
}
// P248: 스티어링(일하는 중에 입력 칸에 넣기)을 받을 수 없는 세션의 까닭 | null. 상태와 상관없이 종류로 정한다(쉬는 동안 고른 스티어링도 같다)
//   kind: Claude Code·Codex·OmO·AGY가 아니다(opencode 등), no_hook: hook이 없는 Claude Code(받아들인 세션). canTypeNow의 종류 조건과 같다(P271: Codex, P383: OmO, AGY 실측)
// P296: orchestrates — 자체 오케스트레이션 세션은 입력을 대기열로만 받는다(안의 오케스트레이션이 일의 중심이다)
// P383: OmO(omo)는 자체 오케스트레이션이어도 스티어링을 받는다(사용자 결정 2026-11-27). Hermes 등 다른 자체 오케스트레이션은 그대로 막는다
export function steerBlock(s, hooked = s ? s.hooked !== false : false) {
  if (!s) return 'kind';
  const kind = s.kind || 'claude';
  if (s.orch && s.orch.on && !STEER_ORCH_KINDS.has(kind)) return 'orchestrates';
  if (kind === 'codex' || kind === 'omo' || kind === 'agy') return null;
  if (kind !== 'claude') return 'kind';
  return hooked ? null : 'no_hook';
}
// P289: 스티어링(typeNow)을 지금 입력 칸에 넣지 못하는 까닭 | null. 순수 함수. look: 화면 검사 결과(undefined면 아직 보지 않음, null이면 읽기 실패)
//   term_disconnected·no_agent: 터미널이 없다, waiting: 권한·질문·신뢰 화면, not_working: 쉬는 중이거나 턴이 끝나고 뒤 일만 돈다(그냥 보낸다),
//   kind·no_hook: 일하는 중 입력을 받지 않는 세션(steerBlock), user_typing: 사람이 그 터미널에 치는 중, box_unknown: 화면을 읽지 못함,
//   no_box: 화면에서 입력 칸을 찾지 못함, draft_in_box: 입력 칸에 다른 글(쓰다 만 글)이 있고 비킬 수 없다(aside 거짓).
//   못 넣으면 대기열은 지금처럼 기다렸다가 턴이 끝나면 보통 보내기로 넣는다(글이 사라지거나 두 번 들어가지 않는다)
//   P417(턴이 끝난 뒤 OmO 대기열에 갇힌 스티어링을 꺼내지 못한 까닭, 전달은 unconfirmed 'steer_held'): held_box(꺼내기 전 입력 칸이 비지 않았거나 못 읽음),
//   held_mismatch(꺼낸 뒤 입력 칸이 보낸 글과 꼭 같지 않아 Enter를 치지 않음), pull_unseen(Enter를 쳤지만 기록에 들어가지 않음), pull_error, user_typing(턴이 끝난 뒤 사람이 그 터미널에 쳤음) = HELD_WHYS
//   P445 shell_command: Claude Code에 보내는 "!" 셸 명령은 도는 턴에 끼워 넣지 않는다(Claude Code 대기 메시지가 되면 hook이 없어 두 번 돌 수 있다). 턴이 끝나면 판 대기열에서 보낸다
export const STEER_WHYS = ['term_disconnected', 'no_agent', 'waiting', 'not_working', 'orchestrates', 'kind', 'no_hook', 'user_typing', 'box_unknown', 'no_box', 'draft_in_box', 'shell_command'];
export const HELD_WHYS = ['held_box', 'held_mismatch', 'pull_unseen', 'pull_error', 'user_typing']; // P417(창 lib/labels.js HELD_WHYS와 같다)
// P434: 기록으로만 확인하는 OmO(recordOnly)에 넣은 글이 기록에 끝내 들어가지 않아 확인 못 함으로 끝난 까닭. 보낸 세션에 알린다(branch.mjs senderLost, 창 lib/labels.js)
//   record_missing: OmO가 받았다는 기록(입력 번호)도 user 메시지도 없이 확인 기한(submitConfirmMs)이 지났다(실제 판 12-02: OmO 자체 턴 시작과 겹친 Enter의 글이 사라졌다)
//   omo_held: OmO가 받아 쥐었지만 user 메시지로 내지 않았고, 쉼에서 한 번 꺼내기(P417)도 못 했거나(뒤 일만 도는 동안은 꺼내지 않는다) 큰 상한(deliveryLongWaitMs)이 지났다
export const RECORD_LOST = new Set(['record_missing', 'omo_held']);
export function steerWhy({ view, look, aside = false, now = Date.now(), quietMs = 3000 } = {}) {
  const v = view || {};
  if (v.closed || !v.termConnected) return 'term_disconnected';
  if (!v.agentPresent) return 'no_agent';
  if (v.state === 'waiting' || v.state === 'trust_wait') return 'waiting';
  if (v.state !== 'working' || v.bgOnly) return 'not_working';
  const k = steerBlock({ kind: v.kind, orch: v.orch || null }, !!v.hooked);
  if (k) return k;
  if (v.lastUserInputAt && now - v.lastUserInputAt < quietMs) return 'user_typing';
  if (look === undefined) return null;
  if (!look) return 'box_unknown';
  if (look.box === 'unknown') return 'no_box';
  if (look.box === 'ours' || (look.box === 'other' && !aside)) return 'draft_in_box';
  return null;
}
// omo-steer-late(사람 결정 2026-12-12 "1 shell 혹은 1 mcp running 같을 때 무한 대기 … 추론을 멈추면 그냥 들어가게", P440의 "대기열을 스티어링으로 바꾸지 않는다"를 OmO만 바꾼다):
//   OmO가 한 턴(생명 주기 running: eval이 DAG를 수십 분 기다림, goal·ulw 이어 가기로 몇 시간 한 턴)을 도는 동안 대기열 글은 턴 끝까지(실제 판 2~3.5시간) 들어가지 않았다.
//   사람·에이전트 글이 그 턴 때문에 늦은 글 기준(cfg.stallNoticeMs, 15분 알림과 같은 값) 넘게 묶이면 그 글을 한 번 스티어링(typeNow + aside, P383·P427)으로 올린다.
//   OmO는 받은 스티어링을 도는 도구 호출 뒤에 읽는다. 받음은 P417(입력 번호·held·한 번 꺼내기)·P434(기록의 user 메시지)가 확인한다(다시 치지 않는다).
//   15분 전에는 처음 고른 대기열 의미(턴 끝 뒤) 그대로다. 판 글·바깥 입구 글·--raw·지금 턴에만 넣는 글(rideOnly)은 늘 대기열이다. 다른 종류는 바꾸지 않는다
export const LATE_STEER_KINDS = new Set(['omo']);
// 바로 넣을 글: 줄바꿈은 LF(B1 5), 끝 줄바꿈은 뗀다(입력 칸에 빈 줄이 남지 않게). Enter는 agent.prompt가 마지막에 한 번 누른다
export const typedText = (text) => toLF(text).replace(/\n+$/, '');
// P182: 전달의 출처 → 행의 칸
const ORIGINS = new Set(['human', 'agent', 'board', 'entry']); // entry: 바깥 입구(entry-server.mjs). 사람 글이 아니다
function originOf(o) { const kind = o && ORIGINS.has(o.kind) ? o.kind : 'board'; return { origin: kind, fromSession: (kind === 'agent' || kind === 'board') && o && o.session ? String(o.session) : null, ...(kind === 'entry' && o.via ? { via: String(o.via), viaRef: o.ref == null ? null : String(o.ref) } : {}) }; } // P396: 판 예약은 board + 건 세션
// P172: 세션 안 차례(작을수록 먼저). 차례 값이 없으면 넣은 시각
const order = (d) => d.seq ?? d.createdAt;
// fix-delivery B11·B12: 판을 다시 켠 뒤에도 지켜야 하는 전달 표시(deliveries.flags). 메모리에만 두면 다시 뜬 판이
//   --raw 슬래시 명령 앞에 모은 답을 붙이고(raw·frontDone), 앞글·늦은 글 머리를 두 번 붙이고(frontDone·staleDone), 지금 턴에만 넣을 답을 새 턴으로 보냈다(rideOnly).
//   typeNow(바로 넣기)는 일부러 남기지 않는다(다시 뜨면 B1 그대로)
export const FLAG_KEYS = ['raw', 'frontDone', 'staleDone', 'rideOnly', 'packed']; // packed: 묶어 넣는 중(다시 뜬 판이 같은 묶음으로 확인한다, _regroup)
export function flagsOf(d) { const f = {}; for (const k of FLAG_KEYS) if (d && d[k]) f[k] = true; return Object.keys(f).length ? f : null; }

// 밀린 글 묶어 넣기(2026-12-24 사용자): 받는 쪽이 풀렸을 때 판·에이전트 글이 둘 이상 기다리면 맨 앞 글이 뒤의 글들을 한 글로 싣고 간다(턴 하나).
//   실제 판 12-24: 한 관리자에게 done 보고가 10개까지 쌓여 하나마다 턴을 따로 돌았다(마지막 글은 10분 기다림).
// - 차례를 건너뛰지 않는다: 묶을 수 없는 글을 만나면 거기서 끊는다. 묶지 않는 것은 사람 글, --raw, 명령(/·!), 스티어링, 고치는 중인 글,
//   일 머리(일마다 턴과 보고가 따로다)와 보낸 쪽이 --wait로 기다리는 글(답이 섞인다)(pack.solo)
// - 맨 앞 글(mates를 가진 전달)만 보내고 확인한다. 실린 글은 그 결과를 따른다: 들어감·확인 못 함은 함께(이유 packed), 거절·실패·취소면 다시 저마다 줄 선 글이 된다
// - 기록의 글(text)은 저마다 그대로고, 실제로 넣은 글은 wire다(제출 확인·화면 확인·다시 보내기가 이것을 본다)
export const PACK_MAX = 20;
export const PACK_CHARS = 24000;
export const wireOf = (d) => d.wire ?? d.text;

// 감사 원격 R6: 사람이 취소할 수 있는 전달. 대기 중이거나, 막혀 물러난 뒤 다시 보내는 중(sending + 거부 이력)일 때만(P106). 이벤트·휴대폰 답이 함께 싣는다
export const cancellable = (d) => !!d && (d.status === 'queued' || (d.status === 'sending' && !!d.refusals && !d.carried)); // carried: 묶음에 실려 가는 중인 글은 맨 앞 글의 시도가 끝나야 안다
export class DeliveryQueue extends EventEmitter {
  // view(sessionId, delivery) → { state, agentPresent, termConnected, lastUserInputAt, closed }
  // send(sessionId, text) → Promise. 터미널 오류는 code를 가진 Error로 던진다.
  // P79: inspect(sessionId, text) → { box: 'ours'|'empty'|'other'|'unknown', seen }(화면의 입력 칸), pressEnter(sessionId) → Promise.
  //   보낸 뒤 cfg.submitRetryMs 동안 제출 확인이 없으면 화면을 본다: 입력 칸에 보낸 글이 그대로면 Enter, 비었고 들어간 흔적도 없으면 한 번 다시 보낸다.
  //   다른 글이 있거나(사람이 쓰는 중) 알 수 없으면 손대지 않는다. 사람이 3초 안에 친 터미널은 기다린다(B1 규칙 4). 둘 다 없으면 전처럼 기다리기만 한다
  //   P106: hook이 없는 종류(Codex 등)도 inspect가 그 종류의 입력 칸을 읽는다(noResend면 다시 보내지 않고 Enter만). 화면을 못 읽거나(unknown) 아직 뜨는 중이면
  //   손쓰기로 세지 않고 다시 본다(submitLooks번까지). 입력 칸에 보낸 글이 남았으면 submitEnterMs 뒤에 Enter, 다시 보내기는 submitRetryMs 뒤에만
  // P128: drafts = { aside(sid, d) → { state: 'clear'|'moved'|'keep', held?, why? }, back(sid, held, d) → { result, why? } }(draft-aside.mjs draftMover).
  //   보내기 직전에 입력 칸에 쓰다 만 글이 있으면 비키고(moved), 지시가 끝나면(확인·확인 못 함·실패·취소) 되돌린다. 비우지 못하면(keep, P139) 'draft'로 기다리며 draftLookMs마다 다시 본다
  constructor({ store, cfg, view, send, inspect = null, pressEnter = null, drafts = null, recordSeen = null, pullHeld = null, recordOnly = null, dialogOpen = null, bashSeen = null, leaveView = null }) {
    super();
    this.leaveView = leaveView; // (sessionId) → 바로 넣기 전에 Claude Code의 자세히 보기(Ctrl+O)를 닫는다. 보통 보내기는 dialogOpen이 닫는다
    // P445: (sessionId, 글, 이 시각 뒤) → Claude Code 세션 기록에 그 "!" 명령의 <bash-input> 줄이 이 시각 뒤에 쓰였나(transcript.mjs bashInputSeen). 없으면 null(화면으로만 본다)
    this.bashSeen = bashSeen;
    // P442: (sessionId) → Claude Code 화면에 고르기·설정 창이 떠 있는가(잰 표지가 있을 때만 참. screen.mjs claudeDialog). 떠 있으면 보통 보내기를 'dialog_open'으로 기다린다.
    //   창에 글을 넣으면 글이 사라지거나(/cost 실측: 뒤 글을 잃음) 고르기 창의 Enter가 설정을 저장할 수 있다. 없으면 null(지금 길)
    this.dialogOpen = dialogOpen;
    this.cmdSeen = new Map(); // P442: sessionId → { d, until } 화면으로 확인한 슬래시 명령(같은 글의 UserPromptSubmit이 늦게 오면 hook 확인으로 올린다)
    this.store = store; this.cfg = cfg; this.view = view; this.send = send; this.inspect = inspect; this.pressEnter = pressEnter; this.drafts = drafts;
    this.recordSeen = recordSeen; // P383: (sessionId, 글, 보낸 시각) → 하네스 기록에 그 글이 user 메시지로 들어갔나(OmO). 없으면 null. P417: true(user 메시지) | 'accepted'(OmO가 입력을 받음) | false | null(OmO 아님)
    this.items = new Map();
    this.late = new Map(); // P258: sessionId → 미확인으로 끝난 전달들(늦은 확인을 기다린다, lateUntil까지)
    this.pullHeld = pullHeld; // P417: (sessionId, 글) → { sent } | { why, pulled? }. 턴이 끝난 OmO 대기열에 갇힌 스티어링을 입력 칸으로 꺼내 제출한다(backend.omoPullSteer)
    this.held = new Map(); // P417: deliveryId → { d, at, idleAt } 확인됐지만 OmO 기록에 아직 user 메시지가 없는 스티어링
    // P434: (sessionId) → 이 세션에 넣은 글은 세션 기록의 user 메시지로만 확인한다(기록을 읽는 OmO). 터미널 working은 확인이 아니다:
    //   OmO는 쉼 뒤 0.1~1초 안에 스스로 턴을 연다(ulw-execute 이어가기·goal). 실제 판 12-02에 판의 Enter가 그 턴 시작 순간에 닿은 글 셋이
    //   'term working'으로 확인됐지만 하나는 OmO가 3.5시간 쥐었다 냈고 둘은 기록에 끝내 없었다. 없으면 null(지금 길)
    this.recordOnly = recordOnly;
    for (const d of store.activeDeliveries()) {
      // 백엔드가 보내는 중에 꺼졌다면 들어갔는지 모른다 → sent로 보고 확인을 기다린다(C2에서 대화 기록으로 맞춘다)
      // sentAt이 없으면 확인 기한을 셀 수 없어 영영 sent로 남는다 → 복구 시각을 넣는다(이슈 #1-1)
      if (d.status === 'sending') d.status = 'sent';
      if (d.status === 'sent' && !d.sentAt) { d.sentAt = Date.now(); store.updateDelivery(d.deliveryId, { status: 'sent', reason: d.reason ?? null, sentAt: d.sentAt }); }
      if (d.seq == null) d.seq = d.createdAt; // P172: 옛 판의 전달(차례 열이 없다)은 넣은 순서
      d.acctFree = true; // P215: 꺼진 동안 무엇을 기다렸는지 모른다. 짧은 상한은 다시 뜬 때부터 센다(큰 상한은 넣은 때부터)
      if (d.status === 'queued' && d.reason === OLD_PARKED) { store.updateDelivery(d.deliveryId, { status: 'cancelled', reason: 'loop_dropped' }); continue; }
      // fix-delivery B12: 지금 턴에만 넣는 글이 아직 대기 중이다. 꺼진 동안 그 턴이 끝났는지 같은 턴인지 모르므로 보내지 않고 첫 pump에서 취소한다
      //   (취소는 결정 카드가 듣는 delivery 이벤트로 답을 다시 붙잡게 한다. 여기서 바로 취소하면 아직 아무도 듣지 않는다)
      if (d.rideOnly && d.status === 'queued') d.rideRestored = true;
      delete d.rides; // 결정 카드 몫(decisions.mjs가 따로 읽는다)
      { const fl = flagsOf(d); d.flagsSaved = fl ? JSON.stringify(fl) : ''; }
      this.items.set(d.deliveryId, d);
    }
  }
  // 묶기의 손 { solo(d) → 혼자 가야 하는 글인가, head(sessionId, n) → 묶음 머리 한 줄 }(queue-notice.mjs). 없으면 묶지 않는다
  usePack(pack) { this.pack = pack; this._regroup(); }
  // 다시 뜬 판: 묶어 보내고 확인을 기다리던 글들을 다시 한 묶음으로(한 세션에 한 묶음뿐이다). 넣은 글이 같아야 대화 기록과 맞는다
  _regroup() {
    const by = new Map();
    for (const d of this.items.values()) if (d.packed && d.status === 'sent' && !d.mates && !d.carried) by.set(d.sessionId, [...(by.get(d.sessionId) || []), d]);
    for (const l of by.values()) if (l.length > 1) { l.sort((a, b) => order(a) - order(b)); this._join(l[0], l.slice(1)); }
  }
  start() { this.timer = setInterval(() => runJob('timer delivery queue', () => this.pump()), 500); }
  stop() { clearInterval(this.timer); }

  // opts.typeNow(P90): 세션이 일하는 중이면 기다리지 않고 바로 넣는다(canTypeNow). 저장하지 않으므로 백엔드가 다시 뜨면 B1 그대로 보낸다
  // P182: opts.origin = { kind: human | agent | board, session?: 보낸 세션 ID }. 주지 않으면 board(판 알림 등). deliveries.origin·from_session에 남는다
  enqueue(sessionId, text, opts = {}) {
    const d = { deliveryId: 'd' + crypto.randomBytes(5).toString('hex'), sessionId, text: opts.typeNow ? typedText(text) : toLF(text), status: 'queued', reason: null, createdAt: Date.now(), attempts: 0, ...originOf(opts.origin) };
    // P172: 세션 안 차례. 순서 바꾸기·바로 보내기가 고친다(작을수록 먼저). fix-delivery B14: 같은 밀리초에 들어온 글도 갈리게 그 세션의 마지막 차례 뒤에 선다
    const top = this._ofSession(sessionId).reduce((m, x) => Math.max(m, order(x)), -Infinity);
    d.seq = top >= d.createdAt ? top + 1 : d.createdAt;
    if (opts.typeNow) d.typeNow = true;
    if (this._ofSession(sessionId).length) d.acctFree = true; // P215: 앞 전달 뒤에서 기다리는 시간은 짧은 상한에 넣지 않는다(맨 앞이 된 뒤 그 까닭으로 센다)
    if (opts.raw) { d.raw = true; d.frontDone = true; } // P380: atrium prompt --raw. 판의 손이 앞에 붙이는 글(attachFront)도 붙이지 않는다(글이 맨 앞)
    if (opts.noFront) d.frontDone = true; // P295: 이 글이 곧 모은 답이다(decisions.mjs rideSteer). 앞에 다시 붙이지 않는다
    if (opts.pass) d.pass = opts.pass; // 고쳐 다시 보내는 글: 붙잡힌 세션을 지나간다(take-back.mjs holds). 저장하지 않는다
    if (opts.expiresAt) d.expiresAt = Number(opts.expiresAt); // P440: atrium prompt --ttl(이 때까지 못 들어가면 cancelled 'ttl', 보낸 세션에 알림)
    if (opts.rideOnly) d.rideOnly = true; // P295: 지금 턴에만 넣는 글(사람이 터미널에 친 글로 시작한 턴에 실어 보내는 답). 못 넣고 턴이 끝나면 보내지 않고 취소한다(턴을 새로 만들지 않는다)
    if (opts.typeNow && opts.aside) d.typeAside = true; // P143(atrium prompt --now): 입력 칸에 쓰다 만 글이 있으면 비키고(P128·P139) 바로 넣는다. 휴대폰 입력 줄(P90)은 그대로 기다린다
    // P248: 스티어링(typeNow + aside: atrium prompt --steer·--now, 보내기 칸·휴대폰의 스티어링)은 그 세션의 대기 중 글 맨 앞에 선다(바로 보내기 P172와 같다).
    //   앞에 대기열 글이 있어도 그 뒤에 막히지 않고 지금 턴에 들어간다. 대기열 글의 차례는 그대로
    if (d.typeAside || opts.front) { d.seq = this._frontSeq(d); d.acctFree = false; } // front: 고쳐 다시 보내는 글도 맨 앞
    const fl = flagsOf(d); d.flagsSaved = fl ? JSON.stringify(fl) : '';
    this.store.insertDelivery({ ...d, flags: fl });
    this.items.set(d.deliveryId, d);
    this._emit(d);
    this.poke(sessionId); // P106: 사람이 다시 보내면 물러나 있던 앞 전달도 바로 다시 본다
    setImmediate(() => this.pump());
    return d;
  }
  // P106: 막혀 물러난 전달(앞 시도를 터미널이 받지 않음)은 시도 중(sending)이어도 취소한다. 처음 보내는 짧은 순간(sending, 거부 없음)은 취소하지 않는다
  cancel(id) {
    const d = this.items.get(id) || this.store.getDelivery(id);
    if (!d) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
    if (!cancellable(d)) throw Object.assign(new Error(`cannot cancel: ${d.status}`), { code: 'not_cancellable' });
    this._set(d, 'cancelled', 'user');
    return d;
  }
  // P106: 사람의 취소(atrium cancel, 판 UI). 보내는 중이면 그 시도가 끝나기를 잠깐(cancelWaitMs) 기다린다. 터미널이 받지 않았으면 대기열로 돌아와 취소된다
  async cancelWait(id) {
    const d = this.items.get(id);
    if (d && d.status === 'sending' && d.inflight) await Promise.race([d.inflight, new Promise((r) => { const t = setTimeout(r, this.cfg.cancelWaitMs ?? 3000); if (t.unref) t.unref(); })]);
    return this.cancel(id);
  }
  // P158: 판 칩의 "수정". 대기 중(queued)인 전달을 붙잡아 고치는 동안 보내지 않는다(그 세션의 뒤 전달도 차례를 지켜 기다린다).
  //   붙잡기는 메모리에만 둔다(백엔드가 다시 뜨면 놓인 채로 B1 그대로 보낸다). 창이 닫혀 놓지 못해도 editHoldMs(10분) 뒤 저절로 놓는다.
  //   보내는 중이면 cancelWait처럼 그 시도를 잠깐 기다린다. 이미 들어갔으면 already_sent를 던진다
  async holdWait(id) {
    const d = this.items.get(id);
    if (d && d.status === 'sending' && d.inflight) await Promise.race([d.inflight, new Promise((r) => { const t = setTimeout(r, this.cfg.cancelWaitMs ?? 3000); if (t.unref) t.unref(); })]);
    return this.hold(id);
  }
  hold(id) {
    const d = this._editable(id);
    d.editing = true; d.editingAt = Date.now();
    if (d.reason !== 'editing') { d.reasonBeforeEdit = d.reason; this._set(d, 'queued', 'editing'); }
    return { deliveryId: d.deliveryId, sessionId: d.sessionId, status: d.status, reason: d.reason, text: d.text };
  }
  // 고친 글로 바꾸고 놓는다. 차례(createdAt)는 그대로다. 붙잡지 않은 대기 중 전달도 바꿀 수 있다
  update(id, text, { by = null } = {}) {
    const d = this._editable(id);
    const t = d.typeNow ? typedText(String(text ?? '')) : toLF(String(text ?? ''));
    if (!t.trim()) throw Object.assign(new Error('empty text'), { code: 'empty' });
    d.text = t; d.textAt = Date.now(); // P440: 묵은 글 머리는 고친 때부터 잰다
    if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t);
    d.mismatchSeen = false; d.checkedAt = 0;
    d.textOut = true; // 감사 PC 2: 다음 전달 이벤트(놓기, 아니면 아래 한 번)에 고친 글을 실어 모든 클라이언트의 옛 글을 바꾼다
    this.emit('text_changed', { deliveryId: d.deliveryId, sessionId: d.sessionId, chars: t.length, by }); // P440: 덧붙인 지시면 followups.md에 "바뀜"(queue-notice.mjs)
    this._release(d);
    if (d.textOut) this._emit(d); // 붙잡지 않은 대기 글을 고쳤다(놓기가 이벤트를 내지 않았다)
    return { deliveryId: d.deliveryId, sessionId: d.sessionId, status: d.status, reason: d.reason, text: d.text };
  }
  // 고치지 않고 놓는다(Esc). 이미 끝났거나 놓였으면 조용히 지금 상태를 돌려준다
  release(id) {
    const d = this.items.get(id) || this.store.getDelivery(id);
    if (!d) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
    if (d.editing) this._release(d);
    return { deliveryId: d.deliveryId, sessionId: d.sessionId, status: d.status, reason: d.reason };
  }
  _editable(id) {
    const d = this.items.get(id) || this.store.getDelivery(id);
    if (!d) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
    if (d.status === 'queued' && this.items.has(d.deliveryId)) return d;
    if (['sending', 'sent', 'confirmed', 'unconfirmed'].includes(d.status)) throw Object.assign(new Error(`already sent: ${d.status}`), { code: 'already_sent' });
    throw Object.assign(new Error(`cannot edit: ${d.status}`), { code: 'not_editable' });
  }
  _release(d) {
    if (!d.editing) return;
    d.pausedMs = (d.pausedMs || 0) + (Date.now() - d.editingAt); // 고치는 동안은 기다린 시간(deliveryMaxWaitMs)에 넣지 않는다
    d.editing = false; d.editingAt = 0; d.retryAt = 0;
    const back = d.reasonBeforeEdit ?? null; d.reasonBeforeEdit = undefined;
    if (d.status === 'queued' && d.reason === 'editing') this._set(d, 'queued', back);
    setImmediate(() => this.pump());
  }
  // P440: atrium inbox. 받는 세션이 판 대기열의 자기 글을 스스로 꺼내 받았다 → confirmed 'inbox'(넣지 않는다). 대기 중이고 고치는 중이 아닐 때만
  takeInbox(id) {
    const d = this.items.get(id);
    if (!d || d.status !== 'queued' || d.editing) return null;
    this._set(d, 'confirmed', 'inbox', { confirmedAt: Date.now() });
    setImmediate(() => this.pump());
    return d;
  }
  // P440: 만든 뒤에 거는 --ttl(일 머리 전달은 work-units가 넣으므로 agent-verbs가 뒤에 건다). 대기 중인 것만
  setExpiry(id, at) {
    const d = this.items.get(id);
    if (!d || d.status !== 'queued') return false;
    d.expiresAt = at ? Number(at) : null;
    if (this.store.updateDeliveryExpires) this.store.updateDeliveryExpires(d.deliveryId, d.expiresAt);
    return true;
  }
  // P440: --ttl이 지난 대기 글을 끝낸다(맨 앞이 아니어도. 고치는 중인 글은 사람이 놓을 때까지 둔다). 보낸 세션 알림은 senderLost(cancelled ttl)
  _expire(now) {
    for (const d of [...this.items.values()]) if (d.status === 'queued' && !d.editing && d.expiresAt && now >= d.expiresAt) this._set(d, 'cancelled', 'ttl');
  }
  // P106: 에이전트 상태가 바뀌었다(터미널 이벤트) → 물러나 있던 전달을 바로 다시 본다
  poke(sessionId) {
    const d = this._head(sessionId);
    if (d && d.status === 'queued' && d.retryAt) { d.retryAt = 0; setImmediate(() => this.pump()); }
  }
  // P106: 오래(deliveryStuckMs) 터미널이 받지 않는 맨 앞 전달. 세션 노드와 atrium children이 그 까닭을 보인다
  stuckOf(sessionId, now = Date.now()) {
    const d = this._head(sessionId);
    if (!d || !d.refusedSince || (d.status !== 'queued' && d.status !== 'sending')) return null;
    if (now - d.refusedSince < this._stuckMs()) return null;
    return { deliveryId: d.deliveryId, reason: d.reason, code: d.refusedCode || null, attempts: d.attempts || 0, since: d.refusedSince, retryAt: d.retryAt || null };
  }
  cancelSession(sessionId, reason) { this.cmdSeen.delete(sessionId); this.late.delete(sessionId); for (const d of this.items.values()) if (d.sessionId === sessionId && d.status === 'queued') this._set(d, 'cancelled', reason); } // fix-delivery B19: 닫힌 세션의 늦은 hook 기다림도 지운다. delivery-fu 3: 늦은 확인 목록도
  pending(sessionId) { let n = 0; for (const d of this.items.values()) if (d.sessionId === sessionId) n++; return n; }
  list(sessionId) { return [...this.items.values()].filter((d) => !sessionId || d.sessionId === sessionId).sort((a, b) => order(a) - order(b)); }
  // P441: 받는 세션이 그 글을 보낸 세션을 atrium wait·prompt --wait로 기다리는 중이라 기다림의 답으로 가져간다(agent-verbs takeWaitReply).
  //   대기 중(queued)이고 고치는 중이 아닐 때만 들어간 것(confirmed, 까닭 wait_reply)으로 끝낸다. 보내기 시작했거나 끝났으면 null(대기열 길 그대로, 한 번만 들어간다)
  takeQueued(id, reason = 'wait_reply') {
    const d = this.items.get(id);
    if (!d || d.status !== 'queued' || d.editing) return null;
    this._set(d, 'confirmed', reason, { confirmedAt: Date.now() });
    return d;
  }

  // B1 규칙 6: hook UserPromptSubmit이 오면 맞춰 보고 "제출 확인"
  // P258: 맨 앞 전달(보내는 중·보냄)과 맞지 않으면 미확인으로 끝난 전달(늦은 확인, LATE_CONFIRM_MS 안)과 맞춰 본다. 맞는 글이 우선이고,
  //   같은 글이면 맨 앞 전달이 먼저다. 한 hook은 전달 하나만 확인한다. 늦게 확인한 hook은 맨 앞 전달의 "다른 글이 들어감"(mismatchSeen)으로 치지 않는다
  onUserPromptSubmit(sessionId, prompt) {
    const d = this._head(sessionId);
    const open = !!d && (d.status === 'sending' || d.status === 'sent');
    if (open && promptMatches(wireOf(d), prompt)) { this._set(d, 'confirmed', d.typed ? 'typed' : null, { confirmedAt: Date.now() }); setImmediate(() => this.pump()); return d; }
    const late = this._lateMatch(sessionId, prompt);
    if (late) {
      const now = Date.now();
      const from = late.unconfirmedAt || now;
      this._set(late, 'confirmed', 'late', { confirmedAt: now });
      this.emit('late_confirm', { deliveryId: late.deliveryId, sessionId, afterMs: now - from, why: late.unconfirmedWhy || null });
      return late;
    }
    // P442: 화면으로 확인한('command') 슬래시 명령이 스킬·프롬프트로 펼쳐져 hook이 늦게 왔다. hook 확인으로 올리고, 뒤 전달의 "다른 글이 들어감"으로 치지 않는다
    const cmd = this.cmdSeen.get(sessionId);
    if (cmd && cmd.until > Date.now() && promptMatches(cmd.d.text, prompt)) {
      this.cmdSeen.delete(sessionId);
      this._set(cmd.d, 'confirmed', null, { confirmedAt: cmd.d.confirmedAt || Date.now() });
      return cmd.d;
    }
    if (open) d.mismatchSeen = true;
    return null;
  }
  // P258: 미확인으로 끝난 전달 가운데 이 글과 맞는 가장 먼저 보낸 것(꺼내서 돌려준다). 기한이 지난 것은 버린다
  _lateMatch(sessionId, prompt, now = Date.now()) {
    const list = this.late.get(sessionId);
    if (!list) return null;
    const live = list.filter((x) => x.lateUntil > now && x.status === 'unconfirmed');
    const hit = live.find((x) => promptMatches(wireOf(x), prompt)) || null;
    const rest = hit ? live.filter((x) => x !== hit) : live;
    if (rest.length) this.late.set(sessionId, rest); else this.late.delete(sessionId);
    return hit;
  }
  // P258: 늦은 확인을 기다리는 전달 수(시험·진단)
  lateCount(sessionId) { const now = Date.now(); return (this.late.get(sessionId) || []).filter((x) => x.lateUntil > now).length; }
  // hook이 없는 세션(판에 올린 에이전트, Claude Code가 아닌 종류)은 보낸 뒤 터미널 상태가 working이 되면 제출 확인으로 친다(P4)
  onAgentWorking(sessionId) {
    const d = this._head(sessionId);
    if (d && d.status === 'sending') { d.workingSeen = true; return null; } // agent.prompt 응답보다 working이 먼저 왔다
    if (!d || d.status !== 'sent') return null;
    if (this._isRecordOnly(d)) { d.workingSeen = true; return null; } // P434: 그 working은 OmO 자체 턴일 수 있다. 기록(pump)이 확인한다
    if (this._screenConfirms(d)) { d.workingSeen = true; this._checkScreen(d); return null; } // P184: Codex는 화면으로 본 뒤에만
    this._set(d, 'confirmed', 'term working', { confirmedAt: Date.now() });
    setImmediate(() => this.pump());
    return d;
  }
  // P184: Codex(hook 없음)는 터미널 working만으로 제출 확인하지 않는다. 시작 화면 동안 넣은 첫 요청이 입력 칸에만 남았는데
  //   Codex의 MCP 서버 시작 표시가 working으로 읽혀 확인으로 적혔다(P181). 입력 칸에 보낸 글이 없고(빈 칸 또는 다른 글) 그 위 대화에
  //   보낸 글이 보일 때만 확인한다(이유 'screen'). 입력 칸에 남아 있으면 확인하지 않고, 쉬게 되면 P79·P106 손쓰기가 Enter를 누른다.
  //   Claude Code(hook)·opencode·pi·그 밖의 종류는 그대로다
  _screenConfirms(d) {
    if (!this.inspect) return false;
    const v = this.view(d.sessionId, d) || {};
    return (v.kind === 'codex' && !v.hooked) || (v.kind === 'agy' && (!!d.bgOnly || !!d.typed)); // P398: 작업만 도는 AGY와 일하는 중 스티어링(typed)은 이미 working이라 working 신호가 새로 오지 않고 SQLite step_type 14도 소비 뒤 기록된다. 화면('▸ <글>'·빈 칸)으로 확인한다
  }
  _screenMs() { return this.cfg.screenCheckMs ?? 1500; }
  // P184: 그 세션의 맨 앞 전달이 Codex 입력 칸에 남아 아직 제출되지 않았다(마지막으로 본 화면). 그동안 끝난 "턴"(MCP 시작)은 답이 아니다
  unsubmitted(sessionId) {
    const d = this._head(sessionId);
    return !!d && d.status === 'sent' && d.screenWhy === 'in_box';
  }
  _screenConfirmed(d, look) {
    const box = look ? look.box : 'unknown';
    return !!look && (box === 'empty' || box === 'other') && !!look.seen && !(d.typed && look.steerSeen === false);
  }
  async _checkScreen(d) {
    if (d.screenChecking) return;
    d.screenChecking = true; d.screenAt = Date.now();
    try {
      const look = await this.inspect(d.sessionId, wireOf(d)).catch(() => null);
      if (d.status !== 'sent' || !this.items.has(d.deliveryId)) return;
      const box = look ? look.box : 'unknown';
      if (this._screenConfirmed(d, look)) {
        this._set(d, 'confirmed', 'screen', { confirmedAt: Date.now() });
        setImmediate(() => this.pump());
        return;
      }
      // 확인하지 못한 까닭(입력 칸에 남음 ours, 못 읽음 unknown, 대화에 보이지 않음)이 바뀔 때만 알린다(판 기록)
      const why = box === 'ours' ? 'in_box' : box === 'unknown' ? 'unknown' : 'not_seen';
      if (d.screenWhy !== why) { d.screenWhy = why; this.emit('screen_check', { deliveryId: d.deliveryId, sessionId: d.sessionId, box, why, working: !!d.workingSeen }); }
    } finally { d.screenChecking = false; }
  }
  // 백엔드가 꺼진 동안 제출된 지시(대화 기록)로 확인한다(C2)
  reconcile(sessionId, submittedPrompts) {
    const d = this._head(sessionId);
    if (!d || d.status !== 'sent') return;
    // P445: "!" 셸 명령은 기록에 <bash-input>명령</bash-input>으로 남는다(백엔드가 꺼진 동안 들어갔으면 이것으로 맞춘다. 다시 보내지 않는다)
    const bang = isBangCommand(d.text) ? bangBody(d.text) : null;
    if (submittedPrompts.some((p) => promptMatches(wireOf(d), p) || (bang != null && bashInputOf(p) === bang))) this._set(d, 'confirmed', 'transcript', { confirmedAt: Date.now() });
  }

  _head(sessionId) {
    let head = null;
    for (const d of this.items.values()) if (d.sessionId === sessionId && (!head || order(d) < order(head))) head = d;
    return head;
  }
  // P172: 한 세션의 아직 끝나지 않은 전달(차례대로). P223: 붙잡은 요청은 빼고
  _ofSession(sessionId) { return [...this.items.values()].filter((d) => d.sessionId === sessionId).sort((a, b) => order(a) - order(b)); }

  // P172: 순서 바꾸기. ids = 그 세션의 대기 중(queued) 전달을 바랄 차례대로. 보내는 중·보낸 전달은 맨 앞 그대로 두고,
  //   대기 중 전달끼리 차례 값을 맞바꾼다(뒤에 들어온 전달은 여전히 맨 뒤). ids에 빠진 대기 중 전달은 원래 자리 순서대로 뒤에 붙인다.
  //   붙잡은(고치는 중) 전달도 자리만 옮긴다(보내지 않는 규칙은 그대로). 바뀐 전달마다 delivery 이벤트(다른 창도 그 차례를 받는다)
  reorder(ids) {
    const list = (Array.isArray(ids) ? ids : []).map(String);
    if (!list.length) throw Object.assign(new Error('no deliveries'), { code: 'bad_request' });
    const first = this.items.get(list[0]) || this.store.getDelivery(list[0]);
    if (!first) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
    const sid = first.sessionId;
    for (const id of list) {
      const d = this.items.get(id) || this.store.getDelivery(id);
      if (!d) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
      if (d.sessionId !== sid) throw Object.assign(new Error('deliveries of different sessions'), { code: 'bad_request' });
    }
    const queued = this._ofSession(sid).filter((d) => d.status === 'queued');
    const byId = new Map(queued.map((d) => [d.deliveryId, d]));
    const wanted = [...new Set(list)].filter((id) => byId.has(id)).map((id) => byId.get(id)); // 그새 보내진 전달은 빼고 남은 것끼리
    const next = [...wanted, ...queued.filter((d) => !wanted.includes(d))];
    const slots = queued.map(order); // 있던 차례 값들을 새 순서로 나눠 준다
    // fix-delivery B14: 같은 차례 값(옛 판에서 같은 밀리초에 넣은 글, 반으로 나누다 같아진 값)이 있으면 바꿔도 순서가 그대로였다. 겹치는 자리는 바로 앞 값 + 1로 다시 매긴다(대기 중 글 전부가 slots에 있다)
    for (let i = 1; i < slots.length; i++) if (!(slots[i] > slots[i - 1])) slots[i] = slots[i - 1] + 1;
    next.forEach((d, i) => {
      if (d.seq === slots[i]) return;
      d.seq = slots[i];
      if (this.store.updateDeliverySeq) this.store.updateDeliverySeq(d.deliveryId, d.seq);
      d.retryAt = 0; // 새 맨 앞은 물러남 없이 곧바로 본다
      this._emit(d);
    });
    setImmediate(() => this.pump());
    return { sessionId: sid, order: this._ofSession(sid).map((d) => ({ deliveryId: d.deliveryId, status: d.status, seq: d.seq })) };
  }

  // P172: 바로 보내기(스티어링). 대기 중 전달을 그 세션의 대기 중 맨 앞으로 옮기고 --now(P143)와 같은 길로 보낸다:
  //   받는 쪽이 일하는 중인 판의 Claude Code면 입력 칸에 넣어 Claude Code의 대기 메시지가 되고(typeNow + aside), 쉬면 곧바로, 잠들었으면 깨운 뒤 보낸다.
  //   일하는 중 입력을 받지 못하는 종류(hook 없는 세션, opencode 등)가 일하는 중이면 cannot_steer로 거절한다(창은 단추를 끄고 까닭을 보인다).
  //   P271: 일하는 Codex는 입력 칸에 붙여 넣고 Enter를 쳐 지금 턴에 끼워 넣는다(canTypeNow)
  //   보내는 중·보낸 전달(확인을 기다림)은 앞에 둔다(확인이 섞이지 않게). 붙잡은(고치는 중) 전달은 바로 보내지 않는다(editing)
  sendNow(id) {
    const d = this.items.get(id) || this.store.getDelivery(id);
    if (!d) throw Object.assign(new Error('no such delivery'), { code: 'not_found' });
    if (d.editing) throw Object.assign(new Error('being edited'), { code: 'editing' });
    this._editable(id);
    const v = this.view(d.sessionId, d);
    if (v && v.state === 'working' && !canTypeNow(v)) throw Object.assign(new Error('this session cannot take input while working'), { code: 'cannot_steer' });
    const bangHold = this._bangHold(d, v); // P445: "!" 셸 명령은 도는 턴에 끼워 넣지 않는다(턴이 끝나면 맨 앞에서 보낸다)
    const seq = this._frontSeq(d);
    if (seq !== d.seq) { d.seq = seq; if (this.store.updateDeliverySeq) this.store.updateDeliverySeq(d.deliveryId, seq); }
    if (!d.typeNow) {
      d.typeNow = true;
      const t = typedText(d.text);
      if (t !== d.text && t.trim()) { d.text = t; if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t); }
    }
    d.typeAside = true; d.sentNow = true; d.retryAt = 0; d.checkedAt = 0; d.draftLookAt = 0;
    d.nowPresses = (d.nowPresses || 0) + 1; // P289: 거듭 누른 수(판 기록에 남는다)
    this.emit('now', { deliveryId: d.deliveryId, sessionId: d.sessionId, state: v ? v.state : null, why: d.steerWhy || null, n: d.nowPresses });
    this._emit(d);
    setImmediate(() => this.pump());
    return { deliveryId: d.deliveryId, sessionId: d.sessionId, status: d.status, reason: d.reason, seq: d.seq, how: v && v.state === 'working' && !v.bgOnly && !bangHold ? 'type' : 'send', steerWhy: d.steerWhy || null }; // P240: 뒤 일만 돌면 보통 보내기. P289: 앞서 못 넣은 까닭
  }

  // omo-steer-late: 이 대기열 글을 지금 스티어링으로 올릴 때인가(맨 앞인지는 보지 않는다: pump가 맨 앞만 올린다). view를 주지 않으면 지금 본다
  lateSteerDue(d, now = Date.now(), view = undefined) {
    if (!d || d.status !== 'queued' || d.typeNow || d.editing || d.raw || d.rideOnly) return false;
    if (d.origin !== 'human' && d.origin !== 'agent') return false;
    if (now - d.createdAt < (this.cfg.stallNoticeMs ?? STALL_NOTICE_MS)) return false;
    const v = view === undefined ? this.view(d.sessionId, d) : view;
    return !!(v && LATE_STEER_KINDS.has(v.kind) && v.omoRunning && !v.bgOnly && canTypeNow(v));
  }
  // omo-steer-late: 보낸 쪽 15분 알림을 빼도 되는가 = 이 글이 곧 스티어링으로 들어가거나(앞 글도 그 길) 이미 올라가 막히지 않았다.
  //   올렸지만 못 넣는 까닭(steerWhy: 쓰던 글·질문 중 등)이 있으면 알린다(queue-notice.mjs stalls)
  lateSteerPending(d, now = Date.now()) {
    if (!d || d.status !== 'queued') return false;
    if (d.lateSteer) return !d.steerWhy;
    if (!this.lateSteerDue(d, now)) return false;
    const h = this._head(d.sessionId);
    if (!h || h === d) return true;
    if (h.status === 'queued') return h.lateSteer ? !h.steerWhy : this.lateSteerDue(h, now);
    return !!(h.typed && (h.status === 'sending' || h.status === 'sent')); // 앞 글이 스티어링으로 들어가는 중(받으면 곧 확인된다)
  }
  _lateSteer(d, now) {
    d.typeNow = true; d.typeAside = true; d.lateSteer = now; d.checkedAt = 0; d.draftLookAt = 0;
    const t = typedText(d.text);
    if (t !== d.text && t.trim()) { d.text = t; if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t); }
    this.emit('late_steer', { deliveryId: d.deliveryId, sessionId: d.sessionId, origin: d.origin, waitedMs: now - d.createdAt });
  }

  // P172: 그 세션의 대기 중 맨 앞 차례(보내는 중·보낸 전달 뒤). P248: 스티어링으로 넣은 새 전달도 이 차례로 선다
  _frontSeq(d) {
    const all = this._ofSession(d.sessionId).filter((x) => x !== d);
    const busy = all.filter((x) => x.status !== 'queued'), queued = all.filter((x) => x.status === 'queued');
    const lo = busy.length ? Math.max(...busy.map(order)) : null, hi = queued.length ? Math.min(...queued.map(order)) : null;
    if (hi == null) return lo == null ? order(d) : Math.max(order(d), lo + 1);
    if (lo == null) return Math.min(order(d), hi - 1);
    const mid = (lo + hi) / 2;
    if (mid > lo && mid < hi) return mid;
    // fix-delivery B14: 반으로 나눌 틈이 없다(같은 값이거나 소수 자리가 다했다). 대기 중 글을 lo + 2부터 다시 매기고 이 글은 lo + 1
    queued.forEach((x, i) => { const s = lo + 2 + i; if (x.seq === s) return; x.seq = s; if (this.store.updateDeliverySeq) this.store.updateDeliverySeq(x.deliveryId, s); this._emit(x); });
    return lo + 1;
  }
  // P215: 기다린 시간 나누기. 지난 pump부터 지금까지를 지난번에 본 까닭으로 센다: 앞 전달 뒤에 줄 섰거나 LONG_WAIT면 freeMs(짧은 상한에서 뺀다).
  //   고치는 중(붙잡음)은 pausedMs가 따로 센다. sent 뒤(확인 기다림)는 세지 않는다
  _account(now) {
    for (const d of this.items.values()) {
      const last = d.acctAt ?? d.createdAt;
      d.acctAt = now;
      if (d.status !== 'queued' || d.editing) continue;
      if (d.acctFree) d.freeMs = (d.freeMs || 0) + Math.max(0, now - last);
      d.acctFree = this._head(d.sessionId) !== d || LONG_WAIT.has(d.reason);
    }
  }
  // P215: 기다림 상한. 짧은 상한(15분)은 LONG_WAIT·줄 선 시간을 빼고, 큰 상한(12시간)은 붙잡은 시간만 빼고 센다
  _overdue(d, now) {
    const waited = now - d.createdAt - (d.pausedMs || 0);
    if (waited > (this.cfg.deliveryLongWaitMs ?? 12 * 3600000)) return true;
    return waited - (d.freeMs || 0) > this.cfg.deliveryMaxWaitMs;
  }

  pump() {
    const now = Date.now();
    this._account(now);
    this._expire(now); // P440
    if (this.recordSeen) this._recordTick(now); // P417
    for (const [sid, c] of this.cmdSeen) if (!(c.until > now)) this.cmdSeen.delete(sid); // fix-delivery B19: 기한이 지난 늦은 hook 기다림(맞춰 보지도 않는다)을 지운다
    for (const [sid, list] of this.late) { const live = list.filter((x) => x.lateUntil > now && x.status === 'unconfirmed'); if (live.length !== list.length) { if (live.length) this.late.set(sid, live); else this.late.delete(sid); } } // delivery-fu 3: 그 세션을 다시 맞춰 보지 않아도 기한 지난 늦은 확인을 지운다
    const sessions = new Set([...this.items.values()].map((d) => d.sessionId));
    for (const sid of sessions) {
      const d = this._head(sid);
      if (!d || d.status === 'sending') continue;
      if (d.status === 'sent') {
        if (!d.sentAt) d.sentAt = now; // 다른 길로 sentAt 없는 sent가 생겨도 여기서부터 기한을 센다
        if (d.recovering || d.screenChecking) continue;
        // P383: OmO에 넣은 글은 세션 기록의 user 메시지(넣은 뒤 생긴 것)로 확인한다. 일하는 중에 넣은 스티어링은 working 신호가 새로 오지 않는다
        if (this.recordSeen && now - (d.recordAt || 0) >= (this.cfg.recordCheckMs ?? 1000)) {
          d.recordAt = now;
          let seen = false; try { seen = this.recordSeen(sid, wireOf(d), d.sentAt); } catch { seen = false; }
          // P417: 'accepted' = OmO가 그 입력을 받았다(일하는 중이면 OmO 스티어링 대기열. user 메시지는 지금 도는 도구 호출이 끝난 뒤 생긴다).
          //   일하는 중에 넣은 글(typed)만 그것으로 확인한다: 받은 글을 확인 못 함으로 붙잡아 두면 그 세션의 뒤 글(다음 스티어링)이 그 도구 호출이 끝날 때까지 막힌다
          if (seen === 'accepted' && !d.typed) { if (!d.acceptedAt && this._isRecordOnly(d)) { d.acceptedAt = now; this.emit('record_held', { deliveryId: d.deliveryId, sessionId: sid, afterMs: now - d.sentAt }); } seen = false; } // P434: OmO가 받아 쥐었다(아직 user 메시지가 아니다)
          if (seen) { this._set(d, 'confirmed', 'record', { confirmedAt: now }); setImmediate(() => this.pump()); continue; }
        }
        if (this._isRecordOnly(d)) { this._recordWait(d, sid, now); continue; } // P434: 기록으로만 확인한다. 그동안 이 세션의 뒤 글은 판 대기열에서 기다린다
        if (!d.slashKnown) this._markSlash(d); // P445: 백엔드가 다시 떠 되살린 보낸 전달(메모리의 표시가 없다)과 일하는 중 AGY 슬래시 명령도 그 길로(다시 보내지 않는다)
        if (d.slash) { this._slashTick(d, sid, now); continue; } // P442: 로컬 슬래시 명령은 화면으로 빨리 한 번 확인한다. 다시 보내지 않는다(bgOnly·일하는 중 AGY에서도 _screenConfirms보다 먼저 탄다)
        const last = d.triedAt || d.sentAt;
        const recoverDue = this.inspect && (d.recoveries || 0) < this._retries(d) && now - last > (d.recoveries ? this._retryMs() : this._enterMs());
        if (!recoverDue && now - last > this.cfg.submitConfirmMs) { this._set(d, 'unconfirmed', d.recoveries ? `no UserPromptSubmit hook (${d.recoverNote || 'tried'})` : 'no UserPromptSubmit hook'); continue; }
        const v = recoverDue ? (this.view(sid, d) || {}) : null;
        if (v && v.closed) { this._set(d, 'failed', 'session closed'); continue; }
        // P240: 뒤 일만 도는 세션과 일하는 중 화면 확인 스티어링(AGY·Codex)은 손쓰기를 탄다. 이미 돌기 시작했거나 질문·입력·시작 중이면 손쓰기를 건너뛴다
        const canRecover = recoverDue
          && !(v.lastUserInputAt && now - v.lastUserInputAt < this.cfg.inputQuietMs)
          && !((v.state === 'working' && !v.bgOnly && !(d.typed && this._screenConfirms(d))) || v.state === 'waiting')
          && !(['starting', 'trust_wait', 'sleeping'].includes(v.state) && now - d.sentAt < this.cfg.deliveryMaxWaitMs);
        // P184: Codex·AGY(bgOnly·일하는 중 스티어링)는 보낸 뒤 screenCheckMs마다 화면을 보고 제출을 확인한다(working이 오면 곧바로도 본다). 실제로 손쓰기를 실행할 수 있을 때만 화면 확인을 양보한다
        if (this._screenConfirms(d) && (!canRecover || !d.screenAt) && now - (d.screenAt || d.sentAt) >= this._screenMs()) { this._checkScreen(d); continue; }
        // P79: 제출 확인이 늦으면 화면을 보고 Enter나 다시 보내기(최대 submitRetries번). P106: 첫 번 보기는 submitEnterMs 뒤(입력 칸에 남은 글에 Enter)
        if (canRecover) { this._recover(d); continue; }
        continue;
      }
      // P158: 고치는 중이면 보내지 않는다(이 세션의 뒤 전달도 기다린다). 오래 놓지 않으면 저절로 놓는다
      if (d.editing) { if (now - d.editingAt > (this.cfg.editHoldMs ?? 600000)) this._release(d); continue; }
      if (this._overdue(d, now)) { this._set(d, 'failed', `timeout (${d.reason || 'queued'})`); continue; }
      // P369: 판의 손 stale(d) → 까닭 | null. 끝난 일의 머리 전달(work-units staleDelivery)은 보내지 않고 그 까닭으로 취소한다(보낸 쪽 잃음 알림 없음)
      if (this.stale) { let why = null; try { why = this.stale(d); } catch { why = null; } if (why) { this._set(d, 'cancelled', why); continue; } }
      const view = this.view(sid, d);
      const reason = blockReason(view, now, this.cfg);
      d.acctFree = LONG_WAIT.has(reason); // P215: 이번에 본 까닭으로 다음 pump까지를 센다
      if (reason === 'closed') { for (const x of this._ofSession(sid)) if (x.status === 'queued' && !x.editing) this._set(x, 'failed', 'session closed'); continue; } // P369: 닫힌 세션의 대기 중 글을 한 번에 끝낸다(보낸 쪽 잃음 알림이 한 묶음이 된다)
      // P295: 지금 턴에만 넣는 글. 턴이 도는 동안(working·질문 중)만 기다리고, 턴이 끝났거나(쉼·뒤 일만) 턴을 못 본 채 rideGraceMs가 지나면 취소한다(rideMissed: 판이 답을 다시 붙잡는다)
      if (d.rideOnly) {
        if (d.rideRestored) { this._set(d, 'cancelled', 'ride_missed'); continue; } // fix-delivery B12: 판이 다시 떴다. 같은 턴인지 모른다
        const live = (reason === 'working' && !(view && view.bgOnly)) || reason === 'waiting' || reason === 'trust_wait';
        if (live) d.rideLive = true;
        else { if (d.rideLive || now - d.createdAt > (this.cfg.rideGraceMs ?? 5000)) this._set(d, 'cancelled', 'ride_missed'); continue; }
      }
      // P445: Claude Code에 보내는 "!" 셸 명령은 일하는 중에 입력 칸에 넣지 않는다(바로 넣기·스티어링이어도). 까닭(shell_command)을 남기고 턴이 끝나면 보통 보내기로 보낸다
      if (reason === 'working' && this.lateSteerDue(d, now, view)) this._lateSteer(d, now); // omo-steer-late: OmO 긴 턴에 15분 넘게 묶인 글은 한 번 스티어링으로
      const bangHold = reason === 'working' && d.typeNow && this._bangHold(d, view);
      if (bangHold) this._steerBlocked(d, 'shell_command');
      else if (reason === 'working' && d.typeNow && this.inspect) { const v = this.view(sid, d); if (canTypeNow(v)) { this._typeNow(d, v, now); continue; } }
      // P289: 스티어링으로 넣은 글(typeAside)이 지금 턴에 들어갈 수 없는 상태(질문 중, 받지 않는 종류, 터미널 없음). 까닭만 남기고 지금처럼 기다린다
      if (d.typeAside && !bangHold && reason && reason !== 'user_typing' && reason !== 'sleeping' && reason !== 'starting') { const w = steerWhy({ view, quietMs: this.cfg.inputQuietMs }); if (w && w !== 'not_working') this._steerBlocked(d, w); }
      if (reason) { if (d.reason !== reason) this._set(d, 'queued', reason); continue; }
      if (d.retryAt && now < d.retryAt) { this._noteStuck(d, now); continue; } // P106: 터미널이 앞 시도를 받지 않았다. 물러난 시간이 지날 때까지(또는 poke) 기다린다
      if (d.dialogLookAt && now < d.dialogLookAt) continue; // P442: 고르기·설정 창이 떠 있었다. 잠시 뒤 다시 본다
      if (d.draftLookAt && now < d.draftLookAt) continue; // P128: 쓰다 만 글을 비키지 못했다. 잠시 뒤 다시 본다(사람이 보내거나 지우면 그때 보낸다)
      d.bgOnly = !!(view && view.bgOnly && view.state === 'working'); // P240: 뒤 일만 도는 세션에 보통 보내기로 넣는다(다시 보내기는 하지 않는다)
      if (d.bgOnly) this.emit('bg_only', { deliveryId: d.deliveryId, sessionId: sid });
      // P257: 전달 직전 판의 손(문서 점검 경고 한 줄을 붙이거나, 점검이 도는 동안 잠깐 붙잡는다). 'wait'면 다음 pump에
      if (this.beforeDeliver) { let w; try { w = this.beforeDeliver(d); } catch { w = undefined; } if (w === 'wait') continue; }
      this._deliver(d);
    }
  }

  // P90: 일하는 중에 바로 넣기. 입력 칸을 읽어 비었을 때만(사람이 쓰던 글을 덮지 않는다) 넣는다. 화면 읽기는 typeCheckMs마다 한 번
  async _typeNow(d, v, now) {
    if (d.checking || now - (d.checkedAt || 0) < (this.cfg.typeCheckMs ?? 1500)) return;
    if (v.lastUserInputAt && now - v.lastUserInputAt < this.cfg.inputQuietMs) { this._steerBlocked(d, 'user_typing'); if (d.reason !== 'user_typing') this._set(d, 'queued', 'user_typing'); return; } // 규칙 4
    d.checking = true; d.checkedAt = now;
    try {
      if (this.leaveView) await this.leaveView(d.sessionId).catch(() => {});
      const look = await this.inspect(d.sessionId, d.text).catch(() => null);
      if (d.status !== 'queued' || d.editing || !this.items.has(d.deliveryId) || this._head(d.sessionId) !== d) return; // P158: 그새 붙잡혔다
      const box = look ? look.box : 'unknown';
      const v2 = this.view(d.sessionId, d) || {};
      // P143: --now의 전달은 쓰다 만 글(other)을 비키고 넣는다. 비키지 못하면(keep) _aside가 'draft'로 대기열에 돌려 둔다
      // P271: 일하는 Codex는 비키지 않는다(비우는 키 Ctrl+C가 빈 칸에 닿으면 지금 턴을 멈춘다). 쓰다 만 글이 있으면 기다린다
      const aside = box === 'other' && d.typeAside && !!this.drafts && ASIDE_NOW_KINDS.has(v2.kind || 'claude'); // P427: OmO도
      const clearNoise = box === 'empty' && !!(look && look.noise) && !!this.drafts; // 일하는 중 입력 칸에 DECRPM·마우스 찌꺼기만 남아 있으면 전송 직전 비운다
      if ((box !== 'empty' && !aside) || !canTypeNow(v2) || (v2.lastUserInputAt && Date.now() - v2.lastUserInputAt < this.cfg.inputQuietMs)) {
        const why = box === 'other' || box === 'ours' ? 'draft' : 'working'; // 입력 칸에 글이 있다 / 못 읽었거나 상태가 바뀌었다
        // P289: 못 넣은 까닭을 남긴다(이벤트·판 로그·창). 같은 까닭이면 한 번만
        const sw = steerWhy({ view: v2, look, aside, quietMs: this.cfg.inputQuietMs }) || (box === 'unknown' ? 'no_box' : null);
        if (sw && sw !== 'not_working') this._steerBlocked(d, sw, look); // 그새 턴이 끝났으면(not_working) 곧 보통 보내기로 들어간다: 남기지 않는다
        if (d.reason !== why) this._set(d, 'queued', why);
        return;
      }
      await this._deliver(d, true, aside || clearNoise, clearNoise && !aside);
    } finally { d.checking = false; }
  }

  async _deliver(d, typed = false, aside = !typed, debrisOnly = false) {
    // P295: 처음 보낼 때 판의 손이 앞에 붙일 글(붙잡아 둔 사용자 몫 답, decisions.mjs attachFront). 다시 보내기·되돌아온 시도에는 붙이지 않는다
    if (this.attachFront && !d.frontDone && !sendsBare(d)) {
      d.frontDone = true;
      let pre = null;
      try { pre = this.attachFront(d); } catch { pre = null; }
      if (pre) { const t = d.typeNow ? typedText(`${pre}\n\n${d.text}`) : toLF(`${pre}\n\n${d.text}`); d.text = t; if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t); }
    }
    this._dress(d);
    if (!typed) this._pack(d);
    this._saveFlags(d); // fix-delivery B11: 앞글·늦은 글 머리를 붙였다(다시 뜬 판이 또 붙이지 않게)
    d.workingSeen = false; // 앞 시도(실패) 중의 working 신호를 이 시도의 확인으로 쓰지 않는다(이슈 #1-3)
    d.recordOnly = undefined; this._isRecordOnly(d); // P434: 보낼 때 정한다(그 세션 기록을 읽을 수 있는가)
    d.typed = typed; // P90: Claude Code 대기 메시지로 넣었다(전달 기록의 이유 'typed')
    if (typed) d.steerWhy = null; // P289: 지금 턴에 넣었다. 못 넣던 까닭은 지운다(턴 끝에 보통 보내기로 들어가면 남겨 둔다: 기록에서 왜 늦었는지 보인다)
    // P106: 앞 시도를 터미널이 받지 않았으면(물러남 중) 다시 보내기는 조용히 한다. 시도 수만 세고 이벤트는 쓰지 않는다(처음 한 번과 까닭이 바뀔 때만)
    const quiet = !!d.refusals || d.reason === 'draft' || d.reason === 'dialog_open'; // P128: 쓰다 만 글 때문에 기다리며 다시 보는 시도도 조용히 한다. P442: 창 때문에 기다리는 시도도
    if (quiet) { d.status = 'sending'; d.attempts = (d.attempts || 0) + 1; d.updatedAt = Date.now(); this.store.updateDelivery(d.deliveryId, { status: 'sending', reason: d.reason, attempt: true }); }
    else this._set(d, 'sending', typed ? 'typed' : null, { attempt: true });
    let done;
    d.inflight = new Promise((r) => { done = r; });
    if (d.mates) for (const x of d.mates) x.inflight = d.inflight; // 취소·수정은 이 시도가 끝나기를 기다린다
    let went = false;
    try {
      if (!typed && this.dialogOpen && (await this._dialogHold(d))) return; // P442: 고르기·설정 창이 떠 있다(대기열로 돌아갔다)
      if (this.drafts && aside && !(await this._aside(d, debrisOnly))) return; // P128: 쓰다 만 글을 비키지 못했거나 그새 사람이 쳤다(대기열로 돌아갔다)
      if (!d.slashKnown) this._markSlash(d); // P442. P445: "!" 셸 명령도. AGY는 일하는 중 슬래시 명령도 _slashTick으로 확인한다
      d.pasteAt = Date.now(); // P445: 이 시도를 넣기 시작한 때. 기록의 <bash-input> 줄은 send가 끝나기 전에 쓰일 수 있다(실측 약 80ms 앞)
      await this.send(d.sessionId, wireOf(d)); went = true;
      if (d.status === 'sending') { this._clearRefusal(d); this._set(d, 'sent', typed ? 'typed' : null, { sentAt: Date.now() }); }
      else if (d.status === 'cancelled') this.emit('late', { deliveryId: d.deliveryId, sessionId: d.sessionId }); // P106: 취소한 뒤에 이 시도가 들어갔다(cancelWaitMs보다 오래 걸린 시도)
      if (d.workingSeen && d.status === 'sent' && !this._isRecordOnly(d)) { if (this._screenConfirms(d)) this._checkScreen(d); else this._set(d, 'confirmed', 'term working', { confirmedAt: Date.now() }); } // P434: 기록으로만 확인하는 OmO는 working으로 확인하지 않는다
    } catch (e) {
      // 그사이 hook 등으로 confirmed가 되었거나 상태가 바뀌었으면 늦은 오류로 되돌리지 않는다(이슈 #1-2)
      if (d.status !== 'sending' || !this.items.has(d.deliveryId)) return;
      const why = REFUSED[e.code]; // 막힌 패널은 터미널이 거부한다(agent_blocked, E0 3.2)
      if (why && d.held) await this._putBack(d); // P128: 받지 않았으면 비켜 둔 글부터 되돌린다(물러나 있는 동안 사람이 볼 수 있게)
      if (why) this._refused(d, why, e.code, quiet);
      else this._set(d, 'failed', `${e.code || 'error'}: ${e.detail || e.message}`);
    } finally {
      d.inflight = null;
      if (d.mates) for (const x of d.mates) x.inflight = null;
      if (d.mates && d.status === 'cancelled') { if (went) for (const x of d.mates.splice(0)) { x.carried = false; x.inflight = null; if (!FINAL.has(x.status)) this._set(x, 'confirmed', 'packed', { confirmedAt: Date.now() }); } else this._unpack(d); } // 맨 앞 글만 거뒀다: 이미 들어갔으면 실린 글도 들어갔고, 아니면 줄로 돌아간다
      done();
    }
  }
  // 넣기 직전 글마다 한 번: 늦은 글 머리(P440), OmO 위험 낱말(P380). 묶음에 실리는 글도 저마다 거친다
  _dress(d) {
    // P440: 판 대기열에서 오래(cfg.staleHeaderMs) 기다린 에이전트 글은 "N분 전에 보낸 글" 한 줄을 앞에(처음 보낼 때 한 번, --raw 제외)
    if (this.staleFront && !d.staleDone && !d.raw && d.origin === 'agent') {
      d.staleDone = true;
      const waited = Date.now() - (d.textAt || d.createdAt);
      if (waited >= (this.cfg.staleHeaderMs ?? STALE_HEADER_MS)) {
        let pre = null;
        try { pre = this.staleFront(d, waited); } catch { pre = null; }
        if (pre) { const t = d.typeNow ? typedText(`${pre}\n${d.text}`) : toLF(`${pre}\n${d.text}`); d.text = t; if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t); this.emit('stale_front', { deliveryId: d.deliveryId, sessionId: d.sessionId, waitedMs: waited }); }
      }
    }
    // P380: OmO(omo) 세션에 판·에이전트가 넣는 글은 위험 낱말을 뺀다(risky-words.mjs). 사람이 친 글(origin human)은 그대로. 바꾼 글을 기록에도 남긴다(화면 확인이 그 글을 본다)
    if (!d.riskyDone) {
      d.riskyDone = true;
      const v = d.origin !== 'human' && this.view ? this.view(d.sessionId, d) : null;
      if (v && riskyKind(v.kind)) { const t = dropRiskyWords(d.text); if (t !== d.text) { d.text = t; if (this.store.updateDeliveryText) this.store.updateDeliveryText(d.deliveryId, t); } }
    }
  }
  // ---------- 밀린 글 묶어 넣기 ----------
  _packable(d) {
    if (d.status !== 'queued' || (d.origin !== 'board' && d.origin !== 'agent') || d.editing || d.raw || d.typeNow || d.rideOnly || isSlashCommand(d.text) || isBangCommand(d.text)) return false;
    try { return !this.pack.solo(d); } catch { return false; }
  }
  // 보내기 직전: 바로 뒤에 이어 기다리는 글들을 싣는다(상한 cfg.packMax개·cfg.packChars자. 맨 앞 글이 혼자 넘으면 혼자 간다)
  _pack(d) {
    if (!this.pack || !this._packable(d)) return;
    const max = this.cfg.packMax ?? PACK_MAX, room = this.cfg.packChars ?? PACK_CHARS;
    const mates = []; let chars = d.text.length;
    for (const x of this._ofSession(d.sessionId)) {
      if (x === d) continue;
      if (mates.length + 1 >= max || chars + x.text.length > room || !this._packable(x)) break;
      mates.push(x); chars += x.text.length;
    }
    if (!mates.length) return;
    for (const x of mates) this._dress(x);
    this._join(d, mates);
    for (const x of mates) { x.status = 'sending'; x.updatedAt = Date.now(); this.store.updateDelivery(x.deliveryId, { status: 'sending', reason: x.reason }); this._saveFlags(x); } // 보내는 중에 판이 꺼지면 들어갔는지 모른다(맨 앞 글과 같게)
  }
  _join(d, mates) {
    d.mates = mates; d.packed = true; d.packOf = d.deliveryId;
    for (const x of mates) { x.packed = true; x.carried = true; x.packOf = d.deliveryId; }
    const all = [d, ...mates];
    d.wire = packText(this.pack.head(d.sessionId, all.length), all.map((x) => x.text));
  }
  // 묶음이 들어가지 않았다: 실린 글은 저마다 기다리는 글로 돌아간다(차례 그대로). 다음에 보낼 때 다시 묶는다
  _unpack(d) {
    const mates = d.mates;
    if (!mates) return;
    d.mates = null; d.wire = null; d.packed = false; d.packOf = null; this._saveFlags(d);
    for (const x of mates) {
      x.carried = false; x.packed = false; x.packOf = null; x.inflight = null; this._saveFlags(x);
      if (FINAL.has(x.status)) continue;
      if (x.status === 'sent') { x.sentAt = null; this._set(x, 'queued', null); continue; }
      x.status = 'queued'; x.updatedAt = Date.now(); this.store.updateDelivery(x.deliveryId, { status: 'queued', reason: x.reason }); // 창은 'sending'을 본 적이 없다(이벤트 없이)
    }
  }
  // 맨 앞 글의 상태를 실린 글에(_set이 부른다)
  _setMates(d, status, reason, extra) {
    if (status === 'sending') return;
    if (status === 'cancelled' && d.inflight) return; // 보내는 중: 그 시도가 끝나면 _deliver가 정한다
    if (status === 'queued' || status === 'failed' || status === 'cancelled') { this._unpack(d); return; }
    if (status !== 'unconfirmed' && !d.packNoted) { d.packNoted = true; this.emit('packed', { deliveryId: d.deliveryId, sessionId: d.sessionId, n: d.mates.length + 1, with: d.mates.map((x) => x.deliveryId), chars: d.wire.length, waitedMs: Date.now() - Math.min(d.createdAt, ...d.mates.map((x) => x.createdAt)) }); }
    const late = status === 'confirmed' && reason === 'late';
    for (const x of d.mates) {
      if (FINAL.has(x.status) && !(late && x.status === 'unconfirmed')) continue; // 그새 따로 끝난 글
      const from = x.unconfirmedAt;
      this._set(x, status, status === 'unconfirmed' || late ? reason : 'packed', { ...extra });
      if (status === 'unconfirmed') { const l = (this.late.get(x.sessionId) || []).filter((y) => y !== x); if (l.length) this.late.set(x.sessionId, l); else this.late.delete(x.sessionId); } // 늦은 확인은 맨 앞 글이 받는다
      if (late) this.emit('late_confirm', { deliveryId: x.deliveryId, sessionId: x.sessionId, afterMs: Date.now() - (from || Date.now()), why: x.unconfirmedWhy || null });
    }
  }
  // P106: 터미널이 받지 않았다. 대기열로 되돌리고 retryDelay만큼 물러난다. 같은 까닭이 이어지면 이벤트 없이 저장만 한다
  _refused(d, why, code, quiet) {
    this._unpack(d);
    const now = Date.now();
    d.refusals = (d.refusals || 0) + 1;
    if (!d.refusedSince) d.refusedSince = now;
    const changed = !quiet || d.reason !== why || d.refusedCode !== code;
    d.refusedCode = code;
    const wait = retryDelay(d.refusals, this.cfg);
    d.retryAt = now + wait;
    if (!changed) { d.status = 'queued'; d.updatedAt = now; this.store.updateDelivery(d.deliveryId, { status: 'queued', reason: why }); return; }
    this._set(d, 'queued', why);
    this.emit('refused', { deliveryId: d.deliveryId, sessionId: d.sessionId, code, reason: why, n: d.refusals, waitMs: wait });
  }
  // fix-delivery B11: 표시(flagsOf)가 바뀌었을 때만 판 DB에 쓴다
  _saveFlags(d) {
    const f = flagsOf(d), key = f ? JSON.stringify(f) : '';
    if ((d.flagsSaved ?? '') === key || !this.store.updateDeliveryFlags) return; // flagsSaved: 넣을 때(또는 다시 뜰 때) 판 DB에 있던 값
    d.flagsSaved = key; this.store.updateDeliveryFlags(d.deliveryId, f);
  }
  _clearRefusal(d) { d.refusals = 0; d.retryAt = 0; d.refusedSince = null; d.refusedCode = null; d.stuckNoted = false; }
  // P106: 오래 받지 않으면 한 번 알린다(백엔드가 판 이벤트 delivery_stuck을 남기고 세션 노드를 다시 그린다)
  _noteStuck(d, now) {
    if (d.stuckNoted || !d.refusedSince || now - d.refusedSince < this._stuckMs()) return;
    d.stuckNoted = true;
    this.emit('stuck', { deliveryId: d.deliveryId, sessionId: d.sessionId, reason: d.reason, code: d.refusedCode, attempts: d.attempts || 0, since: d.refusedSince });
  }

  // P184: Codex 입력 칸에 보낸 글이 남아 있으면 Enter를 더 여러 번 누른다(codexEnterRetries). 부하가 크면 Codex가 시작 직후 한동안
  //   Enter를 줄바꿈으로 받았다(입력 칸 아래 빈 줄만 늘고 30초쯤 뒤에야 제출됨). Enter는 글을 두 번 넣지 않는다
  _retries(d) {
    const n = this.cfg.submitRetries ?? 2;
    return d && d.lastBox === 'ours' && this._screenConfirms(d) ? Math.max(n, this.cfg.codexEnterRetries ?? 8) : n;
  }
  // P442: 보낸 슬래시 명령의 확인. slashLookMs(1초) 뒤 처음 보고 그 뒤 slashEveryMs(1초)마다 본다. 입력 칸이 비었으면 명령이 돌았다('command'),
  //   입력 칸 대신 잰 창 표지가 보이면 명령이 창을 열었다('command_dialog'), 입력 칸에 명령이 남았으면 Enter 한 번. 다시 보내지는 않는다(설정 명령이 두 번 돈다).
  //   slashConfirmMs(8초) 안에 못 보면 'command_unseen'(입력 칸에 다른 글이면 'input_box_other')으로 끝내 뒤 글을 묶지 않는다.
  //   UserPromptSubmit(스킬·프롬프트로 펼쳐지는 명령)은 지금 길로 먼저 확인하고, 화면 확인 뒤 늦게 와도 onUserPromptSubmit이 hook 확인으로 올린다
  _slashTick(d, sid, now) {
    // P445: "!" 셸 명령은 세션 기록의 <bash-input> 줄로 먼저 확인한다(보낸 뒤 0.2~0.5초). 이 전달을 넣기 시작한 뒤에 쓰인 같은 명령만 친다(앞서 같은 명령을 돌린 줄은 아니다).
    //   되살린 전달(pasteAt 없음)은 보낸 시각 1초 앞부터 본다. 확인 기한이 지나기 직전에도 한 번 더 본다
    if (d.bang && this.bashSeen && now - (d.bashAt || 0) >= (this.cfg.bashCheckMs ?? 500)) {
      d.bashAt = now;
      let seen = false; try { seen = !!this.bashSeen(sid, d.text, d.pasteAt || (d.sentAt - 1000)); } catch { seen = false; }
      if (seen) { this._set(d, 'confirmed', 'shell', { confirmedAt: now }); this.emit('recover', { deliveryId: d.deliveryId, sessionId: sid, action: 'confirm', box: 'record', n: d.slashLooks || 0, slash: true, bang: true }); setImmediate(() => this.pump()); return; }
    }
    if (now - d.sentAt > (this.cfg.slashConfirmMs ?? 8000)) {
      const other = d.lastBox === 'other';
      d.recoverNote = `command · ${d.lastBox || 'unseen'}`;
      this._set(d, 'unconfirmed', other ? 'input_box_other' : 'command_unseen');
      if (other) this.emit('not_submitted', { deliveryId: d.deliveryId, sessionId: sid, box: 'other', ...(d.lastPeek ? { peek: d.lastPeek } : {}) });
      return;
    }
    if (!this.inspect || now - (d.triedAt || d.sentAt) < (d.slashLooks ? (this.cfg.slashEveryMs ?? 1000) : (this.cfg.slashLookMs ?? 1000))) return;
    const v = this.view(sid, d) || {};
    if (v.closed) { this._set(d, 'failed', 'session closed'); return; }
    if (v.state === 'waiting') return; // 질문 중: 손대지 않는다(기한이 끝낸다)
    if (v.lastUserInputAt && now - v.lastUserInputAt < this.cfg.inputQuietMs) return; // 사람이 치는 중(규칙 4)
    this._slashLook(d);
  }
  async _slashLook(d) {
    d.recovering = true;
    let action = 'wait', box = null, dialog = null;
    try {
      const look = await this.inspect(d.sessionId, d.text).catch(() => null);
      if (d.status !== 'sent') { action = 'gone'; return; } // 그새 hook이 확인했다
      box = look ? look.box : 'unknown'; dialog = look && look.dialog ? look.dialog : null;
      d.slashLooks = (d.slashLooks || 0) + 1; d.lastBox = box; d.lastPeek = look && look.peek != null ? look.peek : null;
      if (box === 'empty' || (box === 'unknown' && dialog)) {
        action = 'confirm';
        const at = Date.now();
        this._set(d, 'confirmed', box === 'empty' ? 'command' : 'command_dialog', { confirmedAt: at });
        if (!d.bang) this.cmdSeen.set(d.sessionId, { d, until: at + (this.cfg.slashHookMs ?? 10000) }); // P445: 셸 명령에는 hook이 오지 않는다
        setImmediate(() => this.pump());
        return;
      }
      // P445: 셸 모드 입력 칸("! 명령", screen.mjs claudeBashBox)에 우리 명령이 남았으면 그것도 Enter 한 번(다시 넣지 않는다)
      const bashOurs = d.bang && box === 'unknown' && !!look && bashBoxIsOurs(look.bash, d.text);
      if ((box === 'ours' || bashOurs) && !d.slashEnter && this.pressEnter) { d.slashEnter = true; await this.pressEnter(d.sessionId); action = 'enter'; }
    } catch (e) {
      action = 'error';
    } finally {
      d.triedAt = Date.now();
      d.recovering = false;
      if (action !== 'gone' && (action !== 'wait' || d.slashLooks === 1)) this.emit('recover', { deliveryId: d.deliveryId, sessionId: d.sessionId, action, box, n: d.slashLooks || 0, slash: true, ...(dialog ? { dialog } : {}) });
    }
  }
  // P442: 슬래시 명령이면 화면 확인 길(d.slash)로 보낸다. P445: Claude Code의 "!" 셸 명령도(d.bang: 기록 확인을 먼저 한다).
  // AGY도 로컬 슬래시 명령(/clear·/model·/tasks·/compact 등)은 hook·기록 줄이 생기지 않으므로 빠른 화면 확인(_slashTick)을 탄다("!" 셸 명령은 Claude Code 전용)
  _markSlash(d) {
    d.slashKnown = true;
    const slash = isSlashCommand(d.text), bang = isBangCommand(d.text);
    const v = slash || bang ? this.view(d.sessionId, d) : null;
    const kind = v ? (v.kind || 'claude') : null;
    d.slash = !!v && ((!d.typed && kind === 'claude') || (kind === 'agy' && slash));
    d.bang = d.slash && kind === 'claude' && bang;
  }
  // P445: 일하는 중인 Claude Code에 바로 넣지 않고 판 대기열에서 기다릴 "!" 셸 명령인가(Codex·OmO의 "!"는 이번 범위 밖: 지금 길)
  _bangHold(d, view) { return isBangCommand(d.text) && (!view || (view.kind || 'claude') === 'claude'); }
  // P442: 보내기 직전에 Claude Code 화면에 고르기·설정 창(잰 표지)이 떠 있으면 보내지 않고 'dialog_open'으로 대기열에 돌린다 → true(돌려놓음) | false(보낸다).
  //   표지 없이 입력 칸만 못 읽은 화면은 지금처럼 보낸다(화면 읽기를 한 번 놓쳐 모든 전달이 묶이지 않게). 사람이 Esc로 닫으면 dialogLookMs(1초) 안에 보낸다. 상한은 deliveryMaxWaitMs
  async _dialogHold(d) {
    let mark = null;
    try { mark = await this.dialogOpen(d.sessionId); } catch { mark = null; }
    const now = Date.now();
    if (!mark) {
      if (d.dialogSince) { this.emit('dialog', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'closed', waitedMs: now - d.dialogSince }); d.dialogSince = null; }
      d.dialogLookAt = 0;
      return false;
    }
    if (d.status !== 'sending') return true; // 그새 취소됐다
    if (!d.dialogSince) { d.dialogSince = now; this.emit('dialog', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'open', mark: String(mark) }); }
    d.dialogLookAt = now + (this.cfg.dialogLookMs ?? 1000);
    this._backToQueue(d, 'dialog_open');
    return true;
  }
  _retryMs() { return this.cfg.submitRetryMs ?? 6000; }
  _enterMs() { return Math.min(this.cfg.submitEnterMs ?? 3000, this._retryMs()); }
  _looks() { return this.cfg.submitLooks ?? 8; }
  _stuckMs() { return this.cfg.deliveryStuckMs ?? 20000; }
  // P79: 보낸 글이 제출되지 않았을 때 한 번 손쓰기. 같은 글이 두 번 들어가지 않게 다시 보내기는 한 번뿐이고,
  //   입력 칸이 비었어도 화면에 보낸 글이 보이거나(이미 들어감) 다른 hook·working을 봤으면 다시 보내지 않는다
  async _recover(d) {
    d.recovering = true;
    let action = 'none', box = null, peek = null, noise = null;
    try {
      const look = await this.inspect(d.sessionId, wireOf(d)).catch(() => null);
      if (d.status !== 'sent') return; // 그사이 확인됐다
      if (this._screenConfirms(d) && this._screenConfirmed(d, look)) {
        this._set(d, 'confirmed', 'screen', { confirmedAt: Date.now() });
        setImmediate(() => this.pump());
        action = 'confirm';
        return;
      }
      box = look ? look.box : 'unknown';
      peek = look && look.peek != null ? look.peek : null;
      // P106: 입력 칸을 아직 못 읽거나(뜨는 중, 다른 화면) 보낸 글이 아닌 것이 보인다(갓 뜬 화면은 붙여 넣은 글을 늦게 그린다). 손쓰기로 세지 않고 다시 본다(submitLooks번까지).
      //   다른 글에는 끝내 손대지 않는다(사람이 쓰는 글일 수 있다)
      // P126: 다른 글이 같은 모양으로 세 번 이어 보이면 늦게 그려지는 화면이 아니다. 더 기다리지 않는다(보낸 쪽이 오래 기다리지 않게)
      d.sameOther = box === 'other' && peek != null && peek === d.lastPeek ? (d.sameOther || 0) + 1 : 0;
      d.lastPeek = box === 'other' ? peek : null;
      const settled = box === 'other' && d.sameOther >= 2;
      if ((box === 'unknown' || box === 'other') && look && (d.looks || 0) < this._looks() && !settled) { d.looks = (d.looks || 0) + 1; d.lastBox = box; action = 'wait'; return; }
      // P445: "!"로 시작하는 글은 어느 길로 왔든 다시 넣지 않는다(셸 명령이 두 번 돈다. 고치기 전 실측: 모든 "!" 명령이 이 다시 보내기로 두 번 돌았다). Enter만
      const canResend = !!look && !look.noResend && !look.seen && !d.resent && !d.mismatchSeen && !d.workingSeen && !d.bgOnly && !isBangCommand(d.text); // P240: 뒤 일만 돌 때 넣은 글은 Claude Code 대기 메시지가 됐을 수 있어 다시 보내지 않는다(Enter만)
      // Enter만 이르게(submitEnterMs). 비었으면 다시 보내기는 submitRetryMs가 지난 뒤, 그리고 앞 번에도 비어 있었을 때만(hook이나 그리기가 늦을 수 있다)
      if (box === 'empty' && canResend && (Date.now() - d.sentAt < this._retryMs() || d.lastBox !== 'empty') && (d.looks || 0) < this._looks()) { d.looks = (d.looks || 0) + 1; d.lastBox = box; action = 'wait'; return; }
      d.lastBox = box;
      d.recoveries = (d.recoveries || 0) + 1;
      if (look && look.noise) noise = look.noise;
      // P126: 입력 칸 앞에 마우스 보고 글(noise)이 붙어 있어도 나머지가 보낸 글이면 Enter를 누른다. 그 글은 판의 휠이 남긴 것이라 보낸 글과 함께 제출된다
      //   (사람의 글이 아니고, 지우려면 하네스마다 다른 커서 키가 필요해 사람의 글까지 지울 수 있다. 지시가 제출되지 않는 것보다 낫다)
      if (box === 'ours' && this.pressEnter) { await this.pressEnter(d.sessionId); action = 'enter'; }
      else if (box === 'empty' && canResend) { d.resent = true; await this.send(d.sessionId, wireOf(d)); action = 'resend'; }
      else if (box === 'other') {
        // P126: 입력 칸에 보낸 글이 아닌 글이 끝까지 남았다(사람이 쓰던 글, 하네스가 보낸 글 앞에 붙인 글 등). 판은 지우지 않는다(사람의 글일 수 있다).
        //   조용히 확인 기한을 기다리지 않고 곧바로 "제출 안 됨"으로 끝내 보낸 쪽(atrium prompt, 판 칩)에 까닭을 보인다
        d.recoveries = this._retries(d); action = 'give_up';
        d.recoverNote = `${action} · ${box}`;
        this._set(d, 'unconfirmed', 'input_box_other');
        this.emit('not_submitted', { deliveryId: d.deliveryId, sessionId: d.sessionId, box, ...(peek ? { peek } : {}) });
        return;
      } else d.recoveries = this._retries(d); // 알 수 없음, 이미 들어갔을 수 있음, 다시 보내지 않는 종류: 더 손대지 않는다
      d.recoverNote = `${action}${box ? ' · ' + box : ''}${noise ? ' · noise' : ''}`;
    } catch (e) {
      action = 'error'; d.recoverNote = `error · ${e.code || e.message}`;
    } finally {
      d.triedAt = Date.now();
      d.recovering = false;
      this.emit('recover', { deliveryId: d.deliveryId, sessionId: d.sessionId, action, box, n: d.recoveries || 0, ...(peek && box !== 'ours' ? { peek } : {}), ...(noise ? { noise } : {}) }); // P106: peek(보낸 글이 아닐 때 입력 칸의 앞 60자, 판 기록에만)
    }
  }

  // P417: OmO에 일하는 중 넣은 글(typed)은 확인된 뒤에도 하네스 기록에 user 메시지가 생길 때까지 지켜본다(held).
  //   OmO는 받은 스티어링을 지금 도는 도구 호출이 끝난 뒤에 읽고, 턴이 중단(마감·제공자 오류)되면 그 글을 자기 대기열에 쥔 채 쉴 수 있다(실제 판 11-29: 다음 입력이 올 때까지).
  //   턴이 끝나 쉰 지 heldGraceMs 동안 기록에 없으면, OmO가 받았다는 기록(accepted)이 있을 때만 한 번 꺼낸다(pullHeld: 입력 칸이 비었는지 보고 Alt+Q,
  //   입력 칸이 보낸 글과 꼭 같을 때만 Enter). 못 꺼내면 아무 키도 더 치지 않고 까닭(steerWhy)과 함께 unconfirmed('steer_held'). 턴이 끝난 뒤 사람이 쳤으면 손대지 않는다.
  //   받았다는 기록이 없으면(옛 OmO·기록 없음) 지금처럼 steer_held 이벤트만 남긴다. 다시 보내지는 않는다(OmO 대기열에 있으면 두 번 들어간다).
  //   미확인으로 끝난 OmO 전달(late)도 같은 기록으로 늦게 확인한다(P258의 늦은 확인을 기록으로)
  _recordTick(now) {
    if (now - (this._recordTickAt || 0) < (this.cfg.recordCheckMs ?? 1000)) return;
    this._recordTickAt = now;
    const seenOf = (x) => { try { return this.recordSeen(x.sessionId, wireOf(x), x.sentAt); } catch { return false; } };
    for (const [id, h] of this.held) {
      const d = h.d;
      const r = seenOf(d);
      if (r === null || r === true || now - h.at > (this.cfg.deliveryLongWaitMs ?? 12 * 3600000)) { this.held.delete(id); if (r === true && h.pulled) this.emit('steer_pulled', { deliveryId: id, sessionId: d.sessionId, afterMs: now - h.pulled }); continue; }
      if (h.pulling) continue;
      const v = this.view(d.sessionId, d) || {};
      if (v.closed) { this.held.delete(id); continue; }
      // 쉼(ready·error, 실패한 턴)일 때만 센다. 일하는 중이면 처음부터, 질문·잠듦 등은 그대로 기다린다
      if (v.state !== 'ready' && v.state !== 'error') { h.idleAt = 0; continue; }
      if (!h.idleAt) h.idleAt = now;
      if (h.pulled) { if (now - h.pulled >= this._heldMs()) this._heldFail(d, 'pull_unseen', r); continue; } // Enter를 쳤는데 기록에 들어가지 않았다
      if (now - h.idleAt < this._heldMs()) continue;
      // OmO가 받았다는 기록이 없으면(옛 OmO·기록 없음) 지금처럼 둔다: 기록만 남긴다(P417 리드 결정 2)
      if (r !== 'accepted' || !this.pullHeld) { this.held.delete(id); this.emit('steer_held', { deliveryId: id, sessionId: d.sessionId, accepted: r === 'accepted', afterMs: now - (d.sentAt || h.at), state: v.state || null }); continue; }
      // 턴이 끝난 뒤 사람이 그 터미널에 쳤으면 손대지 않는다
      if (v.lastUserInputAt && v.lastUserInputAt >= h.idleAt) { this._heldFail(d, 'user_typing', r); continue; }
      h.pulling = true; // 전달마다 한 번
      Promise.resolve().then(() => this.pullHeld(d.sessionId, d.text)).then((res) => {
        h.pulling = false;
        if (res && res.sent) { h.pulled = Date.now(); this.emit('steer_pull', { deliveryId: id, sessionId: d.sessionId, result: 'sent' }); }
        else this._heldFail(d, (res && res.why) || 'pull_error', 'accepted', res && res.pulled);
      }, (e) => { h.pulling = false; this._heldFail(d, 'pull_error', 'accepted', false, e && (e.code || e.message)); });
    }
    for (const [sid, list] of [...this.late]) {
      const live = list.filter((x) => x.lateUntil > now && x.status === 'unconfirmed');
      const hit = live.find((x) => seenOf(x) === true) || null;
      const rest = hit ? live.filter((x) => x !== hit) : live;
      if (rest.length) this.late.set(sid, rest); else this.late.delete(sid);
      if (!hit) continue;
      const from = hit.unconfirmedAt || now;
      this._set(hit, 'confirmed', 'late', { confirmedAt: now });
      this.emit('late_confirm', { deliveryId: hit.deliveryId, sessionId: sid, afterMs: now - from, why: hit.unconfirmedWhy || null, via: 'record' });
    }
  }

  _heldMs() { return this.cfg.heldGraceMs ?? 15000; }
  // P434: 이 전달을 기록으로만 확인하는가(보낼 때 한 번 정해 둔다. 백엔드가 다시 떠 되살린 전달은 처음 볼 때)
  _isRecordOnly(d) {
    if (d.recordOnly === undefined) { let r = false; try { r = !!(this.recordOnly && this.recordOnly(d.sessionId)); } catch { r = false; } d.recordOnly = r; }
    return d.recordOnly;
  }
  // P434: 기록으로만 확인하는 OmO에 넣은 글(sent)이 아직 user 메시지가 아니다. 다시 치지 않는다(OmO가 쥐고 있으면 두 번 들어간다).
  //   - OmO가 받아 쥐었다(acceptedAt, 입력 번호 오름): 일하는 동안은 기다린다(뒤 글도 판 대기열에서 기다린다). 쉼(ready·error)이 heldGraceMs 이어지면
  //     한 번 꺼낸다(P417 pullHeld: 빈 입력 칸에서 Alt+Q, 칸이 보낸 글과 꼭 같을 때만 Enter). 못 꺼내거나 꺼낸 뒤에도 없거나 큰 상한이 지나면 unconfirmed('omo_held')
  //     omo-slash: 턴은 끝났고 뒤 일만 돌면(bgOnly) 쉼으로 센다. 하위 작업이 몇 시간 돌면 그동안 working이라 뒤 글이 모두 막혔다.
  //     이때는 꺼내지 않고 끝낸다(하위 작업이 도는 동안 Alt+Q가 안전한지 재지 않았다)
  //   - 받았다는 기록이 없다: 입력 칸에 보낸 글이 그대로 남았으면 Enter만(다시 치기 아님, OmO는 일하는 중 Enter가 스티어링 대기열). 그 밖에는 확인 기한
  //     (submitConfirmMs) 뒤 unconfirmed('record_missing')로 끝내 대기열을 푼다. 늦게 기록에 들어가면 늦은 확인(late)이 된다
  _recordWait(d, sid, now) {
    const v = this.view(sid, d) || {};
    if (v.closed) { this._set(d, 'failed', 'session closed'); return; }
    if (d.acceptedAt) {
      if (now - (d.sentAt || now) > (this.cfg.deliveryLongWaitMs ?? 12 * 3600000)) { this._recordLost(d, 'omo_held', null); return; }
      if (d.pulling) return;
      const bgIdle = v.state === 'working' && !!v.bgOnly;
      if (v.state !== 'ready' && v.state !== 'error' && !bgIdle) { d.idleAt = 0; return; } // 일하는 중·질문 중·잠듦: 기다린다
      if (!d.idleAt) d.idleAt = now;
      if (d.pulledAt) { if (now - d.pulledAt >= this._heldMs()) this._recordLost(d, 'omo_held', 'pull_unseen'); return; }
      if (now - d.idleAt < this._heldMs()) return;
      if (bgIdle || !this.pullHeld) { this._recordLost(d, 'omo_held', null); return; }
      if (v.lastUserInputAt && v.lastUserInputAt >= d.idleAt) { this._recordLost(d, 'omo_held', 'user_typing'); return; }
      d.pulling = true; // 전달마다 한 번
      Promise.resolve().then(() => this.pullHeld(d.sessionId, wireOf(d))).then((res) => {
        d.pulling = false;
        if (d.status !== 'sent') return;
        if (res && res.sent) { d.pulledAt = Date.now(); this.emit('steer_pull', { deliveryId: d.deliveryId, sessionId: d.sessionId, result: 'sent' }); }
        else this._recordLost(d, 'omo_held', (res && res.why) || 'pull_error');
      }, () => { d.pulling = false; if (d.status === 'sent') this._recordLost(d, 'omo_held', 'pull_error'); });
      return;
    }
    const last = d.triedAt || d.sentAt;
    if (this.inspect && this.pressEnter && !d.recovering && (d.recoveries || 0) < this._retries(d) && now - last > (d.recoveries ? this._retryMs() : this._enterMs())) { this._recordEnter(d); return; }
    if (now - last > this.cfg.submitConfirmMs) this._recordLost(d, 'record_missing', null);
  }
  // P434: 입력 칸에 보낸 글이 그대로면 Enter만 누른다(사람이 치는 중이면 누르지 않는다). 손쓰기 수만 센다
  async _recordEnter(d) {
    d.recovering = true;
    let action = 'none', box = null;
    try {
      const look = await this.inspect(d.sessionId, wireOf(d)).catch(() => null);
      if (d.status !== 'sent') return;
      box = look ? look.box : 'unknown';
      const v = this.view(d.sessionId, d) || {};
      if (box === 'ours' && !(v.lastUserInputAt && Date.now() - v.lastUserInputAt < this.cfg.inputQuietMs)) { await this.pressEnter(d.sessionId); action = 'enter'; }
    } catch { action = 'error'; } finally {
      d.recoveries = (d.recoveries || 0) + 1; d.triedAt = Date.now(); d.recovering = false;
      this.emit('recover', { deliveryId: d.deliveryId, sessionId: d.sessionId, action, box, n: d.recoveries, via: 'record' });
    }
  }
  _recordLost(d, reason, why) {
    d.steerWhy = why || null;
    this.emit('record_lost', { deliveryId: d.deliveryId, sessionId: d.sessionId, reason, why: why || null, accepted: !!d.acceptedAt, afterMs: Date.now() - (d.sentAt || d.createdAt) });
    this._set(d, 'unconfirmed', reason);
  }
  // P417: 갇힌 OmO 스티어링을 꺼내지 못했다(또는 꺼내지 않았다). 다시 넣지 않고 까닭(steerWhy)을 남겨 확인 못 함으로 보인다(늦게 기록에 들어가면 늦은 확인)
  _heldFail(d, why, r = 'accepted', pulled = false, err = null) {
    this.held.delete(d.deliveryId); d.heldDone = true;
    d.steerWhy = why;
    this.emit('steer_held', { deliveryId: d.deliveryId, sessionId: d.sessionId, accepted: r === 'accepted', why, ...(pulled ? { pulled: true } : {}), ...(err ? { error: String(err).slice(0, 120) } : {}), afterMs: Date.now() - (d.sentAt || d.createdAt) });
    this._set(d, 'unconfirmed', 'steer_held');
  }

  _set(d, status, reason, extra = {}) {
    if (d.mates) this._setMates(d, status, reason, extra); // 묶어 넣은 글
    if (status === 'confirmed' && d.held) reason = 'draft_moved';
    else if (d.sentNow && (status === 'sent' || status === 'confirmed') && (reason == null || reason === 'typed' || reason === 'term working' || reason === 'screen' || reason === 'transcript' || reason === 'record')) reason = d.typed ? 'now_typed' : 'now'; // P172: 바로 보낸 글(전달 기록의 "바로 보냄") // P128: 쓰다 만 글을 잠시 비키고 보냈다(되돌린 뒤 draft_restored 등으로 바꾼다)
    d.status = status; d.reason = reason ?? null;
    if (extra.sentAt) d.sentAt = extra.sentAt;
    if (extra.confirmedAt) d.confirmedAt = extra.confirmedAt;
    if (extra.attempt) d.attempts = (d.attempts || 0) + 1;
    d.updatedAt = Date.now();
    this.store.updateDelivery(d.deliveryId, { status, reason, ...extra });
    if (FINAL.has(status)) this.items.delete(d.deliveryId);
    if (status === 'confirmed' && d.typed && this.recordSeen && reason !== 'late' && !d.heldDone && !this.held.has(d.deliveryId)) this.held.set(d.deliveryId, { d, at: Date.now(), idleAt: 0 }); // P417: OmO 스티어링이 기록에 들어갈 때까지 지켜본다(OmO가 아니면 첫 확인에서 빠진다)
    if (status === 'unconfirmed') { // P258: 늦게 제출될 수 있다(압축 중 쥐고 있던 글 등). 잠시 기억해 둔다
      const now = Date.now();
      d.unconfirmedAt = now; d.unconfirmedWhy = reason ?? null; d.lateUntil = now + (this.cfg.lateConfirmMs ?? LATE_CONFIRM_MS);
      this.late.set(d.sessionId, [...(this.late.get(d.sessionId) || []).filter((x) => x.lateUntil > now && x !== d), d]);
    }
    this._emit(d);
    if (FINAL.has(status) && d.held) this._putBack(d).catch(() => {}); // P128: 지시가 끝났다. 비켜 둔 글을 입력 칸에 되돌린다
  }

  // P128: 보내기 직전에 입력 칸의 쓰다 만 글을 비킨다. → true(보낸다) | false(보내지 않고 대기열로 돌아갔다)
  async _aside(d, debrisOnly = false) {
    const started = Date.now();
    let a;
    try { a = await this.drafts.aside(d.sessionId, debrisOnly ? { debrisOnly: true } : d); } catch (e) { a = { state: 'clear', why: `error ${e.code || e.message}` }; }
    if (!a || a.state === 'clear') {
      d.draftLookAt = 0; d.draftWhy = null;
      // P135: 비키지 않고 보낸 까닭도 남긴다(입력 칸을 못 읽어 그대로 보냈는지 나중에 볼 수 있게). 손대지 않는 종류와 빈 칸으로 읽은 흔한 경우는 남기지 않는다
      //   (전달 기록에 draft 이벤트가 없으면 입력 칸을 빈 칸으로 읽고 보낸 것이다)
      if (a && a.why && a.why !== 'kind' && a.why !== 'empty') this.emit('draft', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'clear', why: a.why, ...(a.error ? { error: a.error } : {}) });
      if (a && (a.why === 'debris_cleared' || a.why === 'debris_clear_failed')) {
        const v = this.view(d.sessionId, d) || {};
        if (v.lastUserInputAt && v.lastUserInputAt >= started) { this._backToQueue(d, 'user_typing'); return false; }
        if (d.status !== 'sending') return false;
      }
      return true;
    }
    if (a.state === 'moved') {
      d.held = a.held; d.draftLookAt = 0; d.draftWhy = null;
      this.emit('draft', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'aside', how: a.held.how, kind: a.held.kind, chars: a.held.text.length, rows: a.held.rows || null, from: a.held.from || null, ...(a.held.key ? { key: a.held.key } : {}), ...(a.held.exact === false ? { exact: false } : {}) });
      // 비키는 동안 사람이 쳤으면 보내지 않는다(그 글과 지시가 섞인다). 비켜 둔 글을 되돌리고 사람이 멈추기를 기다린다(규칙 4)
      const v = this.view(d.sessionId, d) || {};
      if (v.lastUserInputAt && v.lastUserInputAt >= started) { await this._putBack(d); this._backToQueue(d, 'user_typing'); return false; }
      if (d.status !== 'sending') { await this._putBack(d); return false; } // 그새 취소됐다
      return true;
    }
    // keep(P139): 입력 칸을 비우지 못했다(비우기가 먹히지 않았거나 그새 칸이 바뀌었다). 지시가 사람의 글과 함께 제출되지 않게 기다리고 다시 본다
    d.draftLookAt = Date.now() + (this.cfg.draftLookMs ?? 2000);
    if (d.draftWhy !== a.why) { d.draftWhy = a.why; this.emit('draft', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'keep', why: a.why, chars: a.text ? a.text.length : null, ...(a.error ? { error: a.error } : {}) }); }
    this._backToQueue(d, 'draft');
    if (d.typeNow) this._steerBlocked(d, 'draft_in_box'); // P427: 일하는 중 스티어링을 쓰던 글 때문에 못 넣었다(정확히 모르는 글·비우지 못함). 까닭을 창·CLI에 보인다
    return false;
  }
  _backToQueue(d, reason) {
    if (d.status !== 'sending') return;
    this._unpack(d);
    if (d.reason === reason) { d.status = 'queued'; d.updatedAt = Date.now(); this.store.updateDelivery(d.deliveryId, { status: 'queued', reason }); return; }
    this._set(d, 'queued', reason);
  }
  // P128: 비켜 둔 글을 입력 칸에 되돌린다(Enter 없음). 되돌리지 못하면 그 글을 판 기록(draft 이벤트 text)에 남긴다
  async _putBack(d) {
    const held = d.held;
    if (!held) return null;
    d.held = null;
    let r;
    try { r = await this.drafts.back(d.sessionId, held, d); } catch (e) { r = { result: held.how === 'stash' ? 'stashed' : 'held', why: `error ${e.code || e.message}` }; }
    r = r || { result: 'held' };
    this.emit('draft', { deliveryId: d.deliveryId, sessionId: d.sessionId, phase: 'back', result: r.result, by: r.by || null, why: r.why || null, how: held.how, kind: held.kind, status: d.status, chars: held.text.length, ...(r.partial ? { partial: true } : {}), ...(r.result === 'restored' && !r.partial ? {} : { text: held.text }) }); // P139: 화면에 보이던 대로 되돌린 글도 판 기록에 남긴다
    if (d.status === 'confirmed' && d.reason === 'draft_moved') {
      d.reason = r.result === 'restored' ? (r.partial ? 'draft_partial' : 'draft_restored') : r.result === 'stashed' ? 'draft_stashed' : 'draft_held';
      d.updatedAt = Date.now();
      this.store.updateDelivery(d.deliveryId, { status: d.status, reason: d.reason });
      this._emit(d);
    }
    return r;
  }
  // P289: 스티어링을 지금 못 넣는 까닭이 바뀌었을 때만 알린다(steer_blocked 이벤트 → 판 기록·로그, delivery 이벤트의 steerWhy → 창). 같은 까닭으로 거듭 눌러도 하나
  _steerBlocked(d, why, look = undefined) {
    if (!why || d.steerWhy === why) return;
    d.steerWhy = why;
    this.emit('steer_blocked', { deliveryId: d.deliveryId, sessionId: d.sessionId, why, ...(look && look.box ? { box: look.box } : {}) });
    this._emit(d);
  }
  _emit(d) { const text = d.textOut ? d.text : undefined; d.textOut = false; this.emit('delivery', { deliveryId: d.deliveryId, sessionId: d.sessionId, status: d.status, reason: d.reason, cancellable: cancellable(d), ...(d.packOf ? { packOf: d.packOf } : {}), ...(text !== undefined ? { text } : {}), ...(d.textAt ? { textAt: d.textAt } : {}), /* 휴대폰이 펼쳐 둔 온 글을 고친 뒤 다시 받는다 */ /* 감사 원격 R6: 취소 가능 여부. 감사 PC 2: 고친 글 */ createdAt: d.createdAt, sentAt: d.sentAt || null, confirmedAt: d.confirmedAt || null, attempts: d.attempts || 0, chars: d.text.length, seq: d.seq ?? d.createdAt, editing: !!d.editing, steerWhy: d.steerWhy || null, origin: d.origin || 'board', /* 창의 대기열 알약이 사람이 보낸 글을 가린다(delivery.list와 같은 이름) */ ...(d.typed ? { typed: true } : {}), ...(d.reason === 'draft' && d.draftWhy ? { draftWhy: d.draftWhy } : {}) }); } // P427: draftWhy(쓰던 글 때문에 기다리는 까닭, inexact = 판이 그 글을 정확히 몰라 비키지 않음) // P417: typed(일하는 중 지금 턴에 넣음, 창이 OmO 스티어링 글을 고른다)
}
