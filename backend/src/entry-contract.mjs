// 바깥 입구(/entry) 계약. 이 PC에서 도는 바깥 프로그램이 판 세션을 읽고, 글을 넣고, 질문 창에 답하는 좁은 길이다.
// 판 API(/api, 판 전체 권한)·세션 명령(/branch/*, 세션 토큰)과 따로 선다. 사람이 설정 › 연결 › 바깥 입구에서 입구를 만들어야 열린다(기본: 입구 없음 = 꺼짐).
// 버전: 동사·인자·응답·이벤트 모양을 바꾸거나 빼면 올린다. 더하기만 하면 그대로 둔다(cli-contract.mjs와 같은 규칙).
// 1: 첫 판. 동사 sessions.list·session.get·session.messages·events.subscribe(read), session.send·delivery.get·delivery.cancel(send),
//    session.answer(answer, 질문 창만), session.wake(wake). 이벤트 entry.session·entry.turn·entry.delivery·entry.message
// 바깥 개발자용 설명은 backend/ENTRY.md에 있다(동사·이벤트·오류·켜는 법). 이 파일을 바꾸면 그 글도 맞춘다.

export const ENTRY_VERSION = 1;
export const ENTRY_PATH = '/entry';

// 동사 묶음: 입구마다 사람이 고른다. hello는 늘 된다
export const VERB_GROUPS = Object.freeze({
  read: ['sessions.list', 'session.get', 'session.messages', 'events.subscribe'],
  send: ['session.send', 'delivery.get', 'delivery.cancel'],
  answer: ['session.answer'],
  wake: ['session.wake'],
});
export const GROUPS = Object.keys(VERB_GROUPS);
export const VERBS = ['entry.hello', ...GROUPS.flatMap((g) => VERB_GROUPS[g])];
export const EVENTS = ['entry.session', 'entry.turn', 'entry.delivery', 'entry.message'];
// 오류 낱말(고정). 판 안 오류는 internal로 줄여 내보낸다
export const ERRORS = ['bad_request', 'hello_required', 'version_mismatch', 'unknown_verb', 'verb_not_allowed', 'not_found', 'out_of_scope', 'not_agent', 'not_question', 'answer_in_terminal', 'busy', 'not_cancellable', 'disabled', 'rate_limited', 'internal'];
// 세션 상태(고정 낱말). 판 상태 trust_wait는 waiting(waitingFor.kind trust), 셸의 shell_idle·shell_running은 ready·working
export const STATES = ['starting', 'ready', 'working', 'waiting', 'error', 'exited', 'sleeping'];
export const DELIVERY_STATUSES = ['queued', 'sending', 'sent', 'confirmed', 'unconfirmed', 'failed', 'cancelled'];

export const LIMITS = Object.freeze({
  sendPerMin: 30, // 입구마다 1분에 보낼 수 있는 글 수(넘으면 rate_limited)
  textMax: 100_000, // 보내는 글 길이 상한(글자)
  refMax: 200, // ref 길이 상한
  messagesMax: 500, // session.messages 한 번에 주는 줄 상한
  toolTextMax: 2000, // 기록의 도구 입력·결과 글 길이 상한
  ring: 1000, // since로 다시 받을 수 있는 최근 이벤트 수(메모리, 백엔드를 다시 켜면 없어진다)
});

export const isGroup = (g) => GROUPS.includes(g);
export const groupOf = (verb) => GROUPS.find((g) => VERB_GROUPS[g].includes(verb)) || null;
// 입구가 고른 묶음에서 쓸 수 있는 동사
export const verbsOf = (groups) => ['entry.hello', ...GROUPS.filter((g) => (groups || []).includes(g)).flatMap((g) => VERB_GROUPS[g])];

export const entryError = (code, message, extra = {}) => Object.assign(new Error(message || code), { code, entry: true, ...extra });

// 판 상태 → 입구 상태
export function entryState(state) {
  if (state === 'trust_wait') return 'waiting';
  if (state === 'shell_idle') return 'ready';
  if (state === 'shell_running') return 'working';
  return STATES.includes(state) ? state : 'ready';
}

// 기다리는 것(질문·권한·계획·신뢰). 판 ask에서 고정 꼴만 뽑는다
export function waitingFor(sum) {
  if (!sum) return null;
  if (sum.state === 'trust_wait') return { kind: 'trust' };
  const a = sum.ask;
  if (!a || sum.state !== 'waiting') return null;
  const kind = a.kind === 'question' || a.kind === 'plan' ? a.kind : 'permission';
  const out = { kind, toolUseId: a.toolUseId || null, since: a.since || null };
  if (kind === 'question') {
    const qs = Array.isArray(a.questions) ? a.questions : null;
    out.question = a.question || (qs && qs[0] && qs[0].question) || null;
    out.choices = choicesOf(a);
    if (qs && qs.length > 1) out.questions = qs.map((q) => ({ question: q.question || null, multiSelect: !!q.multiSelect, choices: (q.options || []).map((o, i) => ({ n: i + 1, label: String(o.label ?? o) })) }));
    if (qs && qs[0] && qs[0].multiSelect) out.multiSelect = true;
    else if (!qs || qs.length <= 1) out.typeChoice = out.choices.length + 1; // 이 번호와 text로 글을 적어 답한다
  } else out.summary = a.summary ? String(a.summary).slice(0, 300) : null;
  return out;
}
function choicesOf(a) {
  const c = Array.isArray(a.choices) ? a.choices : Array.isArray(a.questions) && a.questions[0] && Array.isArray(a.questions[0].options) ? a.questions[0].options : [];
  return c.map((x, i) => ({ n: i + 1, label: String(typeof x === 'string' ? x : x && (x.label ?? x.text ?? '')) }));
}

// 세션 한 줄의 고정 꼴(판 요약을 그대로 흘리지 않는다). ctx: { workspaceName(key), parentOf(sum) → { sessionId, name } | null, children(sum) → [{ sessionId, name }] }
export function sessionRow(sum, ctx = {}) {
  const wsKey = sum.workspaceKey || null;
  return {
    sessionId: sum.sessionId, name: sum.name, address: sum.address || null,
    workspace: wsKey ? { key: wsKey, name: ctx.workspaceName ? ctx.workspaceName(wsKey) : null } : null,
    kind: sum.kind || 'claude', agent: (sum.kind || 'claude') !== 'shell',
    state: entryState(sum.state), waitingFor: waitingFor(sum),
    parent: ctx.parentOf ? ctx.parentOf(sum) : null, children: ctx.children ? ctx.children(sum) : [],
    lastAnswerAt: sum.lastAnswerAt || null, turn: sum.turn ? { startedAt: sum.turn.startedAt || null, endedAt: sum.turn.endedAt || null } : null,
    queued: sum.delivering || 0, asleep: sum.state === 'sleeping',
  };
}

// hello가 돌려주는 것
export function helloOf(entry, { boot, seq }) {
  return {
    version: ENTRY_VERSION, verbs: verbsOf(entry.scope.verbs), events: EVENTS,
    scope: { workspaces: entry.scope.workspaces === 'all' ? 'all' : [...entry.scope.workspaces], verbs: [...entry.scope.verbs], subSessions: true },
    entry: { name: entry.name, header: !!entry.header },
    limits: { sendPerMin: LIMITS.sendPerMin, textMax: LIMITS.textMax, messagesMax: LIMITS.messagesMax, ring: LIMITS.ring, ringSurvivesRestart: false },
    boot, seq,
  };
}
