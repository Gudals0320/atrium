// 화면에 보이는 글: 상태 필, 전달 상태, 기다린 시간(ARCH 3절, 4절 B1). 글은 사전(locales/)에 있다(P16)

import { t } from './i18n.js';

// 열쇠 → 글. 언어가 바뀌면 다시 찾으므로 객체처럼 읽되 그때의 언어로 돌려준다(STATE_LABEL[s.state])
const labelMap = (ns, keys) => new Proxy({}, {
  get: (_, k) => (typeof k === 'string' && keys.includes(k) ? t(`${ns}.${k}`) : undefined),
  has: (_, k) => keys.includes(k),
  ownKeys: () => keys,
  getOwnPropertyDescriptor: (_, k) => (keys.includes(k) ? { enumerable: true, configurable: true, value: t(`${ns}.${k}`) } : undefined),
});

export const STATE_LABEL = labelMap('state', ['starting', 'trust_wait', 'ready', 'working', 'waiting', 'error', 'exited', 'shell_idle', 'shell_running', 'sleeping']);
// P309: 셸 상태 글. 화면을 차지한 채 조용한 프로그램(shell.program: 셸에서 연 TUI 등)은 "셸에서 실행 중인 프로그램"이고 일하는 중으로 세지 않는다
export const shellProgram = (s) => !!(s && s.shell && s.shell.atPrompt === false && s.shell.program);
export const shellRunning = (s) => !!(s && s.shell && s.shell.atPrompt === false && !s.shell.program);
export const shellStateText = (s) => (shellProgram(s) ? t('shellProgram.label') : shellRunning(s) ? STATE_LABEL.shell_running : STATE_LABEL.shell_idle);
export const EXIT_LABEL = labelMap('exit', ['normal', 'user', 'terminal_stopped', 'trust_declined', 'other']);
// sched-wake: 끝남 글. 짐작한 신뢰 거부(신뢰 질문을 보지 못하고 hook 없이 곧 끝남, exit.guessed)는 "폴더 신뢰 거부"가 아니라 시작 직후 종료(종료 코드)
export const exitLabel = (x) => (!x ? undefined : x.kind === 'trust_declined' && x.guessed ? (x.code != null ? t('exit.earlyCode', { code: x.code }) : t('exit.early')) : EXIT_LABEL[x.kind]);
// sched-wake: 깨우는 중 글. 시작 직후 끝나 다시 깨우기를 기다리면(waking.retry) "다시 시도 n/of"
export const wakingText = (w) => (w && w.retry ? t('sleep.wakeRetry', { n: w.retry.n, of: w.retry.of }) : t('sleep.waking'));
export const DELIVERY_LABEL = labelMap('delivery', ['queued', 'sending', 'sent', 'confirmed', 'unconfirmed', 'failed', 'cancelled']);
export const WAIT_REASON_LABEL = labelMap('waitReason', ['waiting', 'starting', 'trust_wait', 'working', 'user_typing', 'no_agent', 'terminal_down', 'sleeping', 'editing', 'taking_back']); // P158: editing(판 칩에서 고치는 중)

// P289: 스티어링을 지금 턴에 넣지 못한 까닭(백엔드 delivery.mjs STEER_WHYS)
export const STEER_WHYS = ['term_disconnected', 'no_agent', 'waiting', 'not_working', 'orchestrates', 'kind', 'no_hook', 'user_typing', 'box_unknown', 'no_box', 'draft_in_box', 'shell_command'];
export const steerWhyText = (why) => (STEER_WHYS.includes(why) ? t(`steerWhy.${why}`) : why); // P445: shell_command("!" 셸 명령은 턴이 끝난 뒤 보낸다)
// P417: 턴이 끝난 뒤 OmO 대기열에 갇힌 스티어링을 꺼내지 못한 까닭(백엔드 delivery.mjs HELD_WHYS, 전달은 unconfirmed 'steer_held')
export const HELD_WHYS = ['held_box', 'held_mismatch', 'pull_unseen', 'pull_error', 'user_typing'];
export const heldWhyText = (why) => (HELD_WHYS.includes(why) ? t(`p417.why.${why}`) : null);

export function deliveryText(d) {
  const base = DELIVERY_LABEL[d.status] || d.status;
  if (d.status === 'queued' && d.steerWhy && d.reason !== 'editing') return t('delivery.withReason', { base, reason: steerWhyText(d.steerWhy) }); // P289: 대기 글 줄·명령 바 칩에 못 넣은 까닭
  if (!d.reason) return base;
  const omo = d.kind === 'omo'; // P417: OmO는 받은 스티어링을 도는 도구 호출이 끝난 뒤 읽는다(백엔드가 전달에 받는 세션 종류를 싣는다)
  if (d.reason === 'typed') return t('delivery.withReason', { base, reason: t(omo ? 'p417.typedOmo' : 'typeNow.typed') }); // P90: 일하는 중에 Claude Code 대기 메시지로 넣었다
  if (d.reason === 'now' || d.reason === 'now_typed') return t('delivery.withReason', { base, reason: t(d.reason === 'now' ? 'deliveryQueue.sentNow' : omo ? 'p417.sentNowTypedOmo' : 'deliveryQueue.sentNowTyped') }); // P172: 대기열에서 바로 보냄
  if (omo && d.typed && d.status === 'confirmed' && (d.reason === 'record' || d.reason === 'term working')) return t('delivery.withReason', { base, reason: t('p417.typedOmo') }); // P417: 기록·터미널로 확인된 OmO 스티어링
  if (d.reason === 'packed') return t('delivery.withReason', { base, reason: t('deliveryQueue.packed') }); // 밀린 글을 한 번에 넣음(백엔드 delivery.mjs _pack)
  if (d.reason === 'record_missing' || d.reason === 'omo_held') return t('delivery.withReason', { base, reason: t('p434.' + d.reason) }); // P434: OmO 기록에 끝내 들어가지 않은 글(보낸 세션에 알림)
  if (d.reason === 'steer_held') { const w = heldWhyText(d.steerWhy); return t('delivery.withReason', { base, reason: w ? t('p417.held', { why: w }) : t('p417.heldPlain') }); } // P417
  if (d.reason === 'draft') return t('delivery.withReason', { base, reason: t(d.draftWhy === 'inexact' ? 'p427.draftInexact' : 'typeNow.draft') }); // P427: 판이 정확히 모르는 글이라 비키지 않고 기다림 // P141(#17): 보내는 중(sending)에도 원문 까닭 대신 사전 글
  if (d.reason === 'ttl') return t('delivery.withReason', { base, reason: t('p440.ttl') }); // P440: 보낸 세션이 건 --ttl이 지나 판이 거둠(보낸 세션에 알림)
  if (d.reason === 'loop_dropped') return t('delivery.withReason', { base, reason: t('cmdHead.oldHoldDropped') }); // P249: 옛 흐름에 붙잡혔던 전달(다시 뜰 때 취소). P274: 글을 보통 말로
  if (d.reason === 'dialog_open') return t('delivery.withReason', { base, reason: t('p442.dialogOpen') }); // P442: 터미널에 고르기·설정 창이 떠 있어 기다림(Esc로 닫으면 보낸다)
  if (d.reason === 'shell') return t('delivery.withReason', { base, reason: t('p445.shell') }); // P445: "!" 셸 명령을 세션 기록으로 확인
  if (d.reason === 'command' || d.reason === 'command_dialog' || d.reason === 'command_unseen') return t('delivery.withReason', { base, reason: t(`p442.${d.reason === 'command' ? 'command' : d.reason === 'command_dialog' ? 'commandDialog' : 'commandUnseen'}`) }); // P442: 슬래시 명령을 화면으로 확인
  if (d.status === 'queued') return t('delivery.withReason', { base, reason: WAIT_REASON_LABEL[d.reason] || d.reason });
  if (d.status === 'cancelled' && d.reason === 'user') return base;
  if (/^draft_(moved|restored|partial|stashed|held)$/.test(d.reason)) return t('delivery.withReason', { base, reason: t(`draftAside.${d.reason.slice(6)}`) }); // P128
  if (d.reason === 'late') return t('delivery.withReason', { base, reason: t('deliveryLate.reason') }); // P258: 미확인 뒤 늦게 제출됨
  if (d.reason === 'input_box_other') return t('delivery.withReason', { base, reason: t('deliveryBox.otherText') }); // P126
  return t('delivery.withReason', { base, reason: d.reason });
}

// 지난 시간(12초, 3분 4초, 1시간 2분 / 12s, 3m 4s, 1h 2m)
export function ago(at, now = Date.now()) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t('time.s', { s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('time.ms', { m, s: s % 60 });
  return t('time.hm', { h: Math.floor(m / 60), m: m % 60 });
}
// "3분 전" / "3m ago"
export const agoText = (at, now) => (at ? t('time.ago', { d: ago(at, now) }) : '');

// 내 차례 칩과 요약 얼굴에 쓰는 한 줄
export function askLine(s) {
  if (s.state === 'trust_wait') return t('ask.trust');
  const a = s.ask;
  if (!a) return '';
  if (a.kind === 'question') return t('ask.question', { q: (a.questions || []).map((q) => q.question).join(' / ') });
  if (a.kind === 'plan') return t('ask.plan');
  if (a.kind === 'unknown_dialog') return t('ask.unknownDialog');
  if (a.kind === 'worktree_exit') return t('wtExit.title');
  if (a.kind === 'screen') return t('ask.screen', { kind: s.kind || t('ask.agent') });
  return t('ask.permission', { what: a.summary || a.tool });
}

// P6a(P4 6절 9번): 선 위 글이 옆 노드를 가리지 않게, 두 노드 사이 틈에 맞춰 글 폭을 줄인다. 틈이 좁으면 짧은 표시(역할 앞부분과 받는 쪽 상태)만 두고,
// 글 위에 마우스를 올리면 다 보인다. 틈은 Canvas가 data.gap(판 좌표)과 data.horizontal로 준다
export function labelFit(data) {
  const gap = data && Number.isFinite(data.gap) ? data.gap : 1e9;
  if (data && data.horizontal === false) return gap >= 34 ? { maxWidth: 460, compact: false } : { maxWidth: 160, compact: true };
  const room = gap - 12;
  return room >= 160 ? { maxWidth: Math.min(460, room), compact: false } : { maxWidth: Math.max(26, room), compact: true };
}
