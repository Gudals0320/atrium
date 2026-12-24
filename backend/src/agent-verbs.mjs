// P116: 에이전트끼리 일 시키기(atrium prompt | wait | read, ARCH 4절 F1·K). 판이 띄운 세션이 세션 토큰으로 /branch/prompt, /branch/turn, /branch/read를 부른다.
// 터미널 백엔드와 상관없다. 판은 자기 전달 대기열(B1)과 세션 상태, 어댑터의 readScreen만 쓴다.
// - prompt: 판의 전달 규칙(B1 대기열: claude가 도는 패널, 응답 필요·막힘·시작 중이면 기다림, 사람이 3초 안에 친 터미널은 기다림, 제출 확인)으로 넣는다.
//   잠든 세션(D4·P111)은 대기열에 넣으면 판이 깨운 뒤 넣는다. --wait면 그 글로 시작한 턴이 끝날 때까지 기다려 마지막 답을 돌려준다.
// - wait: 받는 세션의 지금 턴(또는 대기열에 든 글로 시작할 턴)이 끝날 때까지. 판의 상태(working → ready·error)로 보고, 끝나면 마지막 답을 준다
//   (Claude Code는 Stop hook의 답, 다른 종류는 턴이 끝날 때 화면에서 고른 답, F5). 사람의 답을 기다리면(waiting) 바로 돌려준다.
// - read: 받는 세션 화면의 최근 줄(recent_unwrapped). 패널이 없으면(잠듦) 마지막 답.
// - 연결과 오간 기록(F1·F2): 판을 거치므로 보낸 세션 → 받는 세션의 연결, 지시(prompt), 받은 답(reply), 기다린 결과(wait_result)를 판이 바로 남긴다.
//   받는 쪽 상태 변화(target_working·target_done)는 backend.onLinkTargetState가 openPromptFrom으로 붙인다.
// - 이름: 같은 판의 세션 이름(@ 없이도, 판의 이름과 주소). 없으면 not_found와 비슷한 이름(candidates), 닫힌 세션이면 closed.
import { deriveState } from './state.mjs';
import { findSession, shownName } from './session-label.mjs';
import { screenAnswerText, tailText } from './links.mjs';
import { clip } from './text.mjs';
import { LATE_CONFIRM_MS, steerBlock } from './delivery.mjs'; // P258. reply-steer: steerBlock
import { checkAgentText } from './work-units.mjs'; // P180
import { sessionLangOf, boardLangOfBackend } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS as BOARD_CLI_TEXTS } from './texts/board-cli.mjs'; // P419: atrium prompt·wait·read 글(en·ko)
import { isKeep, convTokens, COMPACT_HINT_TOKENS } from './keep-worker.mjs'; // lean-workers: prompt --continue
const tb = makeT(BOARD_CLI_TEXTS, 'board-cli');

export const WAIT_DEFAULT_MS = 100000; // 한 번에 기다리는 기본(Claude Code Bash 도구의 기본 시간 제한 2분 안쪽). 더 길면 --timeout
export const WAIT_MAX_MS = 60 * 60 * 1000;
export const PROMPT_SETTLE_MS = 30000; // --wait 없는 prompt가 글이 들어가기(제출 확인)를 기다리는 시간. 잠든 세션을 깨우는 시간을 담는다
export const READ_LINES = 80;
export const READ_MAX_LINES = 2000;
const TEXT_MAX = 100000; // 보낼 글의 길이(판 대기열과 터미널에 한 번에 넣는 글)
const ANSWER_MAX = 16000; // 돌려주는 마지막 답의 길이
const TURN_GRACE_MS = 10000; // 글이 들어간 뒤 그 턴의 시작(UserPromptSubmit·working)이 보이기까지 기다리는 시간
const ANSWER_GRACE_MS = 5000; // 턴이 끝난 뒤 답(Stop hook, 화면 답)이 오기까지 기다리는 시간
// P441: 기다리는 쪽에게 기다린 세션이 보낸 글이 걸린 뒤 그 턴 끝을 더 기다리는 시간(그 안에 턴이 끝나면 턴의 답과 함께, 아니면 글만 들고 돌아간다)
export const WAIT_REPLY_GRACE_MS = 5000;
// 오래 걸릴 수 있는 대기 이유(--wait 없는 prompt는 이 이유면 바로 돌려준다): 받는 쪽이 일하는 중, 사람의 답을 기다림, 사람이 치는 중
const LONG_REASONS = new Set(['working', 'waiting', 'trust_wait', 'user_typing', 'draft', 'dialog_open']); // P442: dialog_open(사람이 창을 닫을 때까지)
const FINAL = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// P440: atrium prompt --ttl <기간>(1분~7일). 이 때까지 판 대기열에서 못 들어가면 cancelled 'ttl', 보낸 세션에 판 알림(senderLost)
export const TTL_MIN_MS = 60000;
export const TTL_MAX_MS = 7 * 86400000;
export function parseTtl(v) {
  const m = /^\s*(\d+)\s*(s|m|h|d)\s*$/i.exec(String(v ?? ''));
  if (!m) return null;
  const ms = Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()];
  return ms >= TTL_MIN_MS && ms <= TTL_MAX_MS ? ms : null;
}
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const clamp = (n, lo, hi, dflt) => { const v = Number(n); return Number.isFinite(v) && v > 0 ? Math.min(Math.max(Math.round(v), lo), hi) : dflt; };
// 부른 명령이 답을 받기 전에 끊겼는가(셸 도구의 시간 제한 등). 끊겼으면 기다리기를 그만둔다
function watchGone(res) {
  if (!res || typeof res.once !== 'function') return () => false;
  let gone = false;
  res.once('close', () => { if (!res.writableFinished) gone = true; });
  return () => gone;
}

// 두 글의 편집 거리(비슷한 이름 찾기)
function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
// 찾지 못한 이름과 비슷한 판의 이름(대소문자 무시: 서로 포함하면 먼저, 다음은 편집 거리가 짧은 것). 최대 max개
export function similarNames(ref, names, max = 3) {
  const q = String(ref || '').toLowerCase();
  if (!q) return [];
  const out = [];
  for (const n of new Set(names.filter(Boolean))) {
    const k = String(n).toLowerCase();
    let score = null;
    if (k.includes(q) || q.includes(k)) score = Math.abs(k.length - q.length) / 100;
    else { const d = lev(q, k); if (d <= Math.max(2, Math.floor(q.length / 3))) score = 1 + d; }
    if (score != null) out.push([score, n]);
  }
  return out.sort((a, b) => a[0] - b[0] || String(a[1]).localeCompare(String(b[1]))).slice(0, max).map((x) => x[1]);
}

// 화면 글: 줄 끝 공백을 떼고, 빈 줄이 이어지면 하나로, 앞뒤 빈 줄을 빼고 끝 n줄
export function compactLines(text, n) {
  const out = [];
  for (const l of String(text ?? '').split(/\r?\n/).map((x) => x.replace(/\s+$/, ''))) {
    if (!l && (!out.length || !out[out.length - 1])) continue;
    out.push(l);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  const tail = out.slice(-n);
  while (tail.length && !tail[0]) tail.shift();
  return tail.join('\n');
}

// 다음에 칠 명령(사람과 모델이 그대로 친다). 이름은 판의 주소(바뀌지 않는다)
// P419: lang은 견본 자리표시의 언어(부른 세션의 언어)
export const verbLines = (name, lang = 'ko') => ({ prompt: tb(lang, 'nextPrompt', { name }), wait: `atrium wait ${name}`, read: `atrium read ${name}` });

// P381: atrium wait가 돌려주는 기다리는 질문. 질문(kind question: Claude AskUserQuestion, omo 기록의 ask_user_question)이면 본문과 보기·추천·마감도
function askOut(a) {
  const out = { kind: a.kind || null, summary: clip(a.summary || a.question || (a.kind === 'question' && a.questions && a.questions[0] ? a.questions[0].question : '') || a.kind || '', 300) };
  if (a.kind === 'question' && Array.isArray(a.questions)) {
    out.questions = a.questions.slice(0, 4).map((q) => ({ question: clip(q.question, 600), header: q.header || null, options: (q.options || []).map((o) => clip(typeof o === 'string' ? o : (o && o.label) || '', 120)), recommended: q.recommended || null }));
    out.deadline = a.deadline || null;
  }
  return out;
}

export class AgentVerbs {
  // b: 백엔드(sessions, store, queue, summary, hooked, ensureLink, linkEvent, adapter, sleeper, log). branch: Branch(잠듦 판정)
  constructor(b, branch, { pollMs = 200, settleMs = PROMPT_SETTLE_MS, turnGraceMs = TURN_GRACE_MS, answerGraceMs = ANSWER_GRACE_MS } = {}) {
    this.b = b; this.branch = branch; this.pollMs = pollMs; this.settleMs = settleMs; this.turnGraceMs = turnGraceMs; this.answerGraceMs = answerGraceMs;
    this.sent = new Map(); // `${보낸 세션}>${받는 세션}` → 마지막으로 보낸 전달 ID(atrium wait가 그 글의 턴을 기다린다)
    this.waitReplyMs = WAIT_REPLY_GRACE_MS; // P441
    this.pendingLinks = new Map(); // 전달 ID → { linkId, to, text }(들어가면 받는 쪽 openPromptFrom으로)
    // P180: 판이 붙잡아 둔 일을 나중에 넣을 때도 atrium prompt처럼 연결과 기다림을 잇는다
    if (branch && branch.units) branch.units.onDispatch = (unit, d) => {
      const from = b.sessions.get(unit.from); const t = b.sessions.get(unit.to);
      if (!from || !t) return;
      const l = this.link(from, t);
      b.linkEvent(l, 'prompt', unit.spec, { via: 'atrium', deliveryId: d.deliveryId, tag: 'assign', unitId: unit.id, later: true });
      this.pendingLinks.set(d.deliveryId, { linkId: l.linkId, to: t.sessionId, text: unit.spec });
      this.noteSent(from, t, d.deliveryId);
    };
  }
  units() { return this.branch && this.branch.units ? this.branch.units : null; }
  // 보낸 세션의 마지막 글(atrium prompt, atrium child --prompt의 첫 요청, atrium wake --prompt). atrium wait가 그 글의 턴을 기다린다
  noteSent(caller, t, deliveryId) {
    this.sent.set(`${caller.sessionId}>${t.sessionId}`, deliveryId);
    if (this.sent.size > 2000) this.sent.delete(this.sent.keys().next().value);
  }
  // 전달이 끝났다(Branch.onDeliveryEnd가 부른다). 들어갔으면 받는 쪽의 지금 지시로 두고(target_working·target_done이 이 연결에 붙는다), 못 들어갔으면 그 사실을 남긴다
  onDeliveryEnd(d) {
    const p = this.pendingLinks.get(d.deliveryId);
    if (!p) return;
    // P258: 미확인은 늦게 들어갈 수 있다(늦은 확인, LATE_CONFIRM_MS). 그때 받는 쪽의 지금 지시로 두도록 그동안 남겨 둔다
    const now = Date.now();
    for (const [id, x] of this.pendingLinks) if (x.lateUntil && x.lateUntil < now) this.pendingLinks.delete(id);
    if (d.status === 'unconfirmed' && !p.lateUntil) p.lateUntil = now + (this.b.cfg.lateConfirmMs ?? LATE_CONFIRM_MS);
    else this.pendingLinks.delete(d.deliveryId);
    const b = this.b;
    const l = b.store.getLink(p.linkId);
    const t = b.sessions.get(p.to);
    if (!l) return;
    if (d.status !== 'confirmed' || !t) { b.linkEvent(l, 'prompt_result', null, { via: 'atrium', deliveryId: d.deliveryId, ok: false, status: d.status, reason: d.reason || null }, { quiet: true }); return; }
    const working = deriveState(t.rt).state === 'working'; // hook 없는 종류는 터미널 상태 working이 곧 제출 확인이다(그 상태 이벤트는 이미 지나갔다)
    // 밀린 글 묶음(delivery.mjs _pack): 한 턴에 함께 들어간 글들의 연결을 모두 이 턴에 잇는다(보낸 쪽마다 target_done)
    const was = d.packOf && t.openPromptFrom && t.openPromptFrom.pack === d.packOf ? t.openPromptFrom : null;
    const also = was ? [...new Set([was.linkId, ...(was.also || [])])].filter((id) => id !== l.linkId) : [];
    t.openPromptFrom = { linkId: l.linkId, at: Date.now(), text: p.text, submitted: true, working, ...(d.packOf ? { pack: d.packOf } : {}), ...(also.length ? { also } : {}) };
    b.linkEvent(l, 'target_submitted', null, { via: 'atrium', deliveryId: d.deliveryId, matches: true, ...(d.reason === 'late' ? { late: true } : {}) }, { quiet: true });
    if (working) b.linkEvent(l, 'target_working', null, { from: 'ready' }, { quiet: true });
  }

  // ---------- 이름 풀기 ----------
  // P419: 부른 세션의 언어(세션 lang, 값이 없으면 lang.mjs sessionLangOf)
  langOf(caller) { return sessionLangOf(caller, boardLangOfBackend(this.b)); }
  target(caller, ref) {
    const b = this.b;
    const lang = this.langOf(caller);
    const r = String(ref ?? '').trim().replace(/^@/, '');
    if (!r) throw apiError('bad_request', tb(lang, 'avNoName'));
    const open = [...b.sessions.values()];
    const t = findSession(open, r) || open.find((x) => x.agentName === r || x.paneId === r) || null;
    if (!t) {
      const closed = b.store.closedSessions ? findSession(b.store.closedSessions(), r) : null;
      if (closed) throw apiError('closed', tb(lang, 'avClosed', { name: shownName(closed) || r }));
      const names = open.filter((x) => x !== caller && (x.kind || 'claude') !== 'shell').flatMap((x) => [shownName(x), x.name]);
      const near = similarNames(r, names);
      throw apiError('not_found', tb(lang, 'avNotFound', { board: b.cfg.terminalSession, ref: r, near: near.length ? near.map((n) => '@' + n).join(', ') : '' }), { candidates: near });
    }
    if (t === caller) throw apiError('self', tb(lang, 'avSelf'));
    if ((t.kind || 'claude') === 'shell') throw apiError('not_agent', tb(lang, 'avShell', { name: shownName(t) }));
    return t;
  }

  asleep(t) { return this.branch.asleep(t); }
  state(t) { return this.b.sessions.has(t.sessionId) ? this.b.summary(t).state : 'closed'; }
  head(t) { return { name: shownName(t), address: t.name, agentName: t.agentName, kind: t.kind || 'claude' }; }
  answerOf(t) {
    const rt = t.rt || {};
    if (!rt.lastAnswer) return null;
    const text = String(rt.lastAnswer);
    return { text: text.length > ANSWER_MAX ? text.slice(0, ANSWER_MAX) : text, clipped: text.length > ANSWER_MAX, source: rt.answerSource || (this.b.hooked(t) ? 'hook' : 'screen'), at: rt.lastAnswerAt || null };
  }
  // P171: 보내기(prompt)의 연결. 일 관계(계보·역할 선·명시한 하위·동료)가 있는 쌍이면 영구, 없거나 독립이면 일시 연결(temp-links.mjs)
  link(caller, t) {
    const rel = this.branch && this.branch.relationBetween ? this.branch.relationBetween(caller.sessionId, t.sessionId) : null;
    const work = !!rel && rel.relation !== 'none';
    return this.b.ensureLink(caller.sessionId, t.sessionId, work ? { observed: true } : { observed: true, transient: true });
  }
  // P171: 읽기·기다리기는 선을 새로 만들지 않는다. 열린 연결(어느 방향이든 보낸 쪽 → 받는 쪽 먼저)이 있을 때만 기록을 붙인다
  openLink(caller, t) {
    const s = this.b.store;
    for (const [x, y] of [[caller.sessionId, t.sessionId], [t.sessionId, caller.sessionId]]) { const l = s.linkByPair(x, y); if (l && !l.removedAt) return l; }
    return null;
  }

  // ---------- atrium prompt <이름> "<글>" [--wait | --now] [--timeout ms] ----------
  // P143: --now면 받는 쪽이 판이 띄운 Claude Code(hook 있음)이고 일하는 중일 때 기다리지 않고 Claude Code의 대기 메시지로 바로 넣는다(P90 typeNow 길).
  //   그 밖(쉬는 중, 다른 종류, 응답 필요, 시작 중, 잠듦)은 B1 그대로다. 턴을 새로 만들지 않아 짝지을 답이 없으므로 --wait와 함께 쓰지 않는다
  // P248: --steer(steer)는 --now의 뜻이 보이는 이름이다(같은 길). 기본은 대기열
  async prompt(caller, o = {}, res = null) {
    const b = this.b;
    if (o.steer) o = { ...o, now: true };
    const lang = this.langOf(caller); // P419
    if (o.now && o.wait) throw apiError('bad_request', tb(lang, 'avNowWait'));
    if (o.replace != null) return this.replacePrompt(caller, o, res, lang); // P440: 대기 중인 내 글 바꾸기(·--steer로 지금 턴에)
    // P440: --ttl. 새 일의 첫 지시(일 머리)·스티어링에는 걸지 않는다(일 머리를 거두면 일이 열린 채 남는다, peer 결정 2026-12-03)
    let ttlMs = null;
    if (o.ttl != null) {
      ttlMs = parseTtl(o.ttl);
      if (ttlMs == null) throw apiError('bad_request', tb(lang, 'avTtlBad', { v: o.ttl }));
      if (o.now || o.wait) throw apiError('bad_request', tb(lang, 'avTtlMode'));
    }
    const t = this.target(caller, o.name);
    const text = o.text == null ? '' : String(o.text);
    if (!text.trim()) throw apiError('bad_request', tb(lang, 'avNoText'));
    if (text.length > TEXT_MAX) throw apiError('bad_request', tb(lang, 'avTooLong', { n: text.length, max: TEXT_MAX }));
    checkAgentText(text, 'message', lang); // P180: 판 알림 머리로 시작할 수 없다. P423: 부른 세션의 언어
    // P180: 일 하위에게 가는 글은 일 단위(머리를 붙인다). 자기에게서 열린 시도를 가진 하위에게는 이어지는 지시(보통 글). --now·동료·독립은 옛 그대로
    const U = this.units();
    const plan = U ? U.plan(caller, t, { now: !!o.now }) : { kind: 'plain' };
    if (ttlMs != null && plan.kind === 'unit') throw apiError('bad_request', tb(lang, 'avTtlUnit', { name: shownName(t) || t.name })); // P440
    let made = null;
    // P500: --item(레인 항목으로 맡김). 일이 만들어지거나 열린 일에 붙는 글에만. 못 고르면 보내지 않고 거절한다
    let lane = null;
    if (o.items != null) {
      if (o.now) throw apiError('bad_request', tb(lang, 'avItemSteer'));
      if (!U || plan.kind === 'plain') throw apiError('not_unit', tb(lang, 'avItemNotSub', { name: shownName(t) || t.name }));
      lane = U.lanes.resolve(caller, { items: o.items, plan: o.plan });
    }
    // P510: --brief(지시서 기록)는 일이 만들어지거나 열린 일에 붙는 글에만. 검사는 넣기 전에(거절이면 보내지 않는다)
    if (o.brief != null && (!U || plan.kind === 'plain')) throw apiError('not_unit', tb(lang, 'avBriefNotSub', { name: shownName(t) || t.name }));
    const brief = U ? U.briefOpt(caller, o) : null;
    const woke = this.asleep(t);
    if (o.continue && plan.kind !== 'unit') throw apiError('bad_request', tb(lang, 'avContinueNotNew', { name: shownName(t) || t.name })); // lean-workers: --continue는 새 일에만(이어지는 지시는 원래 같은 대화)
    const cmeta = o.continue ? { ...(U.reviewMeta(o) || {}), continue: true } : U.reviewMeta(o); // lean-workers: --keep 워커에 /clear 없이 같은 대화로
    if (!made && plan.kind === 'unit') made = U.create(caller, t, text, o.raw ? 'raw' : 'prompt', { lane, meta: cmeta, brief: U.briefFor(caller, brief, text) }); // P380: --raw면 머리 없는 일(일 연결은 그대로). P500: lane. P510: --no-review, 지시서
    if (lane && plan.kind === 'followup') U.lanes.link(plan.unit, lane, caller); // P500: 열린 일에 항목을 더한다
    if (plan.kind === 'followup') { U.markNoReview(plan.unit, o); if (brief) U.saveBrief(plan.unit, brief); } // P510: 같은 일에 다시 준 지시서는 번호를 단 새 사본
    if (made && lane) made.lane = { no: lane.no, name: lane.name, items: lane.items }; // P500
    if (made && made.held) return this.heldPrompt(caller, t, made, o, res, woke);
    const reply = this.replyOf(caller, t, plan, o); // reply-steer: 받는 쪽이 이번 턴에 나에게 물었다 → 답장은 지금 턴에(스티어링)
    if (reply && reply.steer) o = { ...o, now: true };
    const held = !made && plan.kind === 'followup' && o.now && !o.raw ? U.steerHeld(plan.tryRow, text) : null; // P380: --raw는 머리 전달 뒤에 붙이지 않는다(맨 앞이어야 한다) // P369: 스티어링이 대기열의 같은 일 머리 전달을 붙잡는다(일은 한 번만 들어간다)
    const earlier = this.earlierOf(caller, t); // P440: 같은 받는 쪽에 앞서 보내 아직 대기열인 내 글(넣기 전에 센다)
    const d = made ? made.d : held || b.queue.enqueue(t.sessionId, text, { ...(o.now ? { typeNow: true, aside: true } : {}), ...(o.raw ? { raw: true } : {}), ...(ttlMs != null ? { expiresAt: Date.now() + ttlMs } : {}), origin: { kind: 'agent', session: caller.sessionId } }); // B1 규칙(대기열이 줄바꿈을 LF로 맞춘다). 잠든 세션이면 대기열이 판의 깨우기를 부른다
    if (plan.kind === 'followup') U.noteFollowup(plan.tryRow, caller, d.deliveryId, { now: !!o.now, text }); // P510: 지시서 폴더가 있으면 followups.md에
    if (U && U.stops) U.stops.notePrompt(caller.sessionId, t.sessionId); // P281: 받는 쪽 대기열에 들어간 글(부모에게 묻고 쉬면 멈춤을 알리지 않는다)
    const unitOut = made ? { id: made.unit.id, kind: 'new', held: false, ...(lane ? { lane: { no: lane.no, name: lane.name, items: lane.items } } : {}) } : plan.kind === 'followup' ? { id: plan.unit.id, kind: 'followup', ...(held ? { joined: true } : {}), ...(lane ? { lane: { no: lane.no, name: lane.name, items: lane.items } } : {}) } : null; // P500: lane // P369: joined = 대기열의 머리 전달에 붙였다
    const l = this.link(caller, t);
    // P156: 두 세션의 일 관계로 본 꼬리표(assign 위 → 하위 지시, report 하위 → 위 보고, share 동료끼리). 선·Thread가 보고와 공유를 가른다
    const tag = this.branch && this.branch.promptTagOf ? this.branch.promptTagOf(caller.sessionId, t.sessionId) : null;
    const rawRec = o.raw ? { raw: true, ...(made && U.recordHeaderOf ? { header: U.recordHeaderOf(made.unit) } : {}) } : {}; // P380: --raw. 넣지 않은 일 머리는 판 기록에만
    b.linkEvent(l, 'prompt', text, { via: 'atrium', deliveryId: d.deliveryId, wait: !!o.wait, ...(o.now ? { now: true } : {}), ...(reply ? { reply: true } : {}), ...rawRec, ...(tag ? { tag } : {}), ...(unitOut ? { unitId: unitOut.id, unitKind: unitOut.kind } : {}) });
    // 받는 쪽 상태(일하는 중, 끝남)는 이 글이 실제로 들어갈 때 이 지시의 기록에 붙인다(onDeliveryEnd). 대기열에 여럿이 쌓여도 들어간 순서대로 붙는다
    this.pendingLinks.set(d.deliveryId, { linkId: l.linkId, to: t.sessionId, text });
    this.noteSent(caller, t, d.deliveryId);
    const wr = !o.now ? this.attachWaitReply(caller, t, d) : null; // P441: 받는 쪽이 지금 나를 --wait로 기다리면 대기열 대신 그 기다림의 답으로
    b.store.addEvent(caller.sessionId, 'atrium_prompt', { target: t.name, sessionId: t.sessionId, deliveryId: d.deliveryId, chars: text.length, wait: !!o.wait, ...(o.now ? { now: true } : {}), ...(reply ? { reply: reply.steer ? true : reply.why } : {}), ...(o.raw ? { raw: true } : {}), woke });
    if (woke && b.sleeper && b.sleeper.wakeFor) b.sleeper.wakeFor(t, `atrium:${caller.name}`).catch(() => {}); // 대기열도 깨우지만 여기서 먼저 부른다(같은 깨우기로 묶인다)
    b.log(`atrium prompt ${caller.name} → ${t.name} (${d.deliveryId}${o.wait ? ', wait' : ''}${o.now ? ', now' : ''}${o.raw ? ', raw' : ''}${woke ? ', woke' : ''}${reply ? (reply.steer ? ', reply steer' : `, reply queued: ${reply.why}`) : ''})`);
    const keepOut = made && made.keep ? { keep: { cleared: !!made.keep.clear, skip: made.keep.skip || null, ...(made.keep.prev ? { prev: made.keep.prev } : {}) } } : {}; // lean-workers: /clear를 넣었나·건너뛴 까닭
    if (o.continue && made && isKeep(t)) { const tok = convTokens(b, t); if (tok != null && tok > COMPACT_HINT_TOKENS) keepOut.compact = tok; } // 대화가 크면 /compact 한 줄(CLI)
    const docLine = made && b.docs && b.docs.delegateLine ? await b.docs.delegateLine(caller) : null; // lead-canon B1: 새 일을 맡기는 순간 정본 한 줄(명령 결과)
    const out = { ...this.head(t), ...keepOut, deliveryId: d.deliveryId, woke, tag, unit: unitOut, next: verbLines(t.name, this.langOf(caller)), ...(earlier.length ? { earlier } : {}), ...(ttlMs != null ? { expiresAt: d.expiresAt || null } : {}), ...(docLine ? { docLine } : {}), ...(reply ? { reply: { asked: true, steer: reply.steer, ...(reply.why ? { why: reply.why } : {}) } } : {}) }; // P440: earlier, expiresAt. reply-steer: reply
    if (o.wait) {
      const turn = await this.waitTurn(caller, t, { deliveryId: d.deliveryId, timeoutMs: o.timeoutMs, res });
      const row = b.store.getDelivery(d.deliveryId) || {};
      return { ...out, state: turn.state, delivery: { status: row.status || d.status, reason: row.reason ?? null }, turn };
    }
    const row = await this.settle(d.deliveryId, res, { waitReply: !!wr });
    // P143: how — typed(일하는 중이라 Claude Code 대기 메시지로 넣음) | queue(판 대기열: 바로 들어갔거나 차례를 기다림). --now일 때만
    const how = o.now ? (d.typed && row.status !== 'queued' ? 'typed' : 'queue') : undefined;
    const dw = row.status === 'queued' && row.reason === 'draft' && d.draftWhy ? { draftWhy: d.draftWhy } : {}; // P427: 쓰던 글 때문에 기다리는 까닭(inexact: 판이 그 글을 정확히 몰라 비키지 않음)
    const busy = o.now && (t.kind || 'claude') === 'omo' && t.rt && t.rt.turn && t.rt.turn.startedAt && !(t.rt.turn.endedAt >= t.rt.turn.startedAt) ? { busyMs: Date.now() - t.rt.turn.startedAt } : {}; // P440: OmO 스티어링은 도는 도구 호출 뒤에 읽는다. 받는 쪽이 몇 분째 일하는지
    return { ...out, ...busy, state: this.state(t), delivery: { status: row.status, reason: row.reason ?? null, ...(how ? { how } : {}), ...dw, ...(o.now && row.status === 'queued' && d.steerWhy === 'shell_command' ? { steerWhy: d.steerWhy } : {}) }, turn: null }; // P445: "!" 셸 명령은 도는 턴에 끼워 넣지 않고 판 대기열에서 기다린다
  }
  // ---------- reply-steer: 답장 자동 스티어링(사람 결정 2026-12-21 "받는 쪽이 이번 턴에 물어본 상대의 답장은 판이 자동으로 스티어링") ----------
  // caller(S)가 t(R)에게 보내는 보통 글이 답장인가 → null | { asked, steer, why? }.
  //   R의 턴이 아직 돌고(turn.startedAt 뒤 끝나지 않음), 그 턴 안에 R이 S에게 보낸 에이전트 글이 S에게 들어갔으면(sent·confirmed, 아직 S 대기열이면 못 본 물음) 답장이다.
  //   새 일(일 머리)·--steer·--wait·--raw·--ttl·--item·--replace는 아니다. R이 S를 --wait·atrium wait로 기다리면 P441 wait_reply가 먼저다.
  //   열린 일의 이어지는 지시라도 그 일의 머리가 아직 R 대기열이면 아니다(R이 그 일을 시작하지 않았다, P369 머리 붙이기도 피한다).
  //   R이 일하는 중 입력을 받지 못하는 세션이면(steerBlock) 대기열 그대로 두고 까닭을 돌려준다. 오래 기다린 S의 대기 글은 올리지 않는다(P440)
  replyOf(caller, t, plan, o) {
    if (o.now || o.wait || o.raw || o.ttl != null || o.items != null || o.replace != null || plan.kind === 'unit') return null;
    const b = this.b;
    const turn = t.rt && t.rt.turn; const since = turn && turn.startedAt;
    if (!since || turn.endedAt >= since || typeof b.store.agentDeliveredSince !== 'function') return null;
    const asked = b.store.agentDeliveredSince(caller.sessionId, t.sessionId, since);
    if (asked == null) return null;
    const U = this.units();
    const ws = U && U.waiters ? U.waiters.get(`${t.sessionId}>${caller.sessionId}`) : null;
    if (ws && ws.size) return null; // P441
    if (plan.kind === 'followup' && plan.tryRow && plan.tryRow.deliveryId) { const h = b.queue.items && b.queue.items.get(plan.tryRow.deliveryId); if (h && h.status === 'queued') return null; }
    const why = steerBlock(t, b.hooked(t));
    return { asked, steer: !why, ...(why ? { why } : {}) };
  }
  // ---------- P440: 보낸 글 거두기·바꾸기(사람 제안 1, 카드 #1040 뒤 리드 go) ----------
  // 같은 받는 쪽에 앞서 보내 아직 판 대기열인 내 에이전트 글 → [{ deliveryId, ageMs, reason, head, text }]. 저절로 대체하지 않고 보낸 쪽에 알린다(리드 결정)
  earlierOf(caller, t, now = Date.now()) {
    const b = this.b;
    if (!b.queue || typeof b.queue.list !== 'function') return [];
    return b.queue.list(t.sessionId).filter((x) => x.status === 'queued' && x.origin === 'agent' && x.fromSession === caller.sessionId)
      .map((x) => ({ deliveryId: x.deliveryId, ageMs: now - x.createdAt, reason: x.reason ?? null, ...(this.headTry(x.deliveryId) ? { head: true } : {}), text: clip(String(x.text || '').split('\n').find((l) => l.trim() && !l.startsWith('[Atrium')) || '', 60) }));
  }
  // 이 전달이 일의 첫 지시(일 머리)인가: work-units dispatch가 시도를 열며 넣은 전달(unit_tries.delivery_id)
  headTry(id) { try { return this.b.store.tryByDelivery ? this.b.store.tryByDelivery(id) : null; } catch { return null; } }
  // 거두거나 바꿀 수 있는 내 글인가. 판이 만든 글(병합 일·고칠 것·레인 깨우기·done 알림·판 알림, origin board)·사람 글·남의 글·일 머리는 거절한다(peer 결정 2026-12-03)
  ownedDelivery(caller, id, lang, t = null) {
    const b = this.b;
    const key = String(id ?? '').trim();
    if (!key) throw apiError('bad_request', tb(lang, 'avIdNeed'));
    const row = (b.queue.items && b.queue.items.get(key)) || b.store.getDelivery(key);
    if (!row) throw apiError('not_found', tb(lang, 'avIdNone', { id: key }));
    if (row.origin !== 'agent' || row.fromSession !== caller.sessionId) throw apiError('not_yours', tb(lang, 'avIdNotYours', { id: key }));
    if (t && row.sessionId !== t.sessionId) { const o = b.sessions.get(row.sessionId); throw apiError('bad_request', tb(lang, 'avIdOther', { id: key, name: o ? shownName(o) || o.name : String(row.sessionId).slice(0, 8) })); }
    const tr = this.headTry(key);
    if (tr) throw apiError('unit_head', tb(lang, 'avIdHead', { id: key, unit: tr.unitId }));
    return row;
  }
  // atrium prompt <이름> ["<새 글>"] --replace <ID> [--steer]: 대기 중이면 글만 바꾸고 차례는 그대로(queue.update), --steer면 그 글을 지금 턴에(queue.sendNow).
  //   이미 들어간 글은 already_sent와 그 상태. 사람이 창에서 고치는 중이면 editing. --wait·--raw·--item·--brief·--ttl과 함께 쓰지 않는다
  async replacePrompt(caller, o, res, lang) {
    const b = this.b;
    if (o.wait || o.raw || o.items != null || o.brief != null || o.ttl != null) throw apiError('bad_request', tb(lang, 'avReplaceOnly'));
    const t = this.target(caller, o.name);
    const id = String(o.replace ?? '').trim();
    const row = this.ownedDelivery(caller, id, lang, t);
    const text = o.text == null ? '' : String(o.text);
    if (!text.trim() && !o.now) throw apiError('bad_request', tb(lang, 'avReplaceWhat'));
    const live = b.queue.items && b.queue.items.get(id);
    if (!live || live.status !== 'queued') throw apiError('already_sent', tb(lang, 'avIdSent', { id, st: `${row.status}${row.reason ? ': ' + row.reason : ''}` }), { status: row.status });
    if (live.editing) throw apiError('editing', tb(lang, 'avIdEditing', { id }));
    if (text.trim()) {
      if (text.length > TEXT_MAX) throw apiError('bad_request', tb(lang, 'avTooLong', { n: text.length, max: TEXT_MAX }));
      checkAgentText(text, 'message', lang);
      try { b.queue.update(id, text, { by: caller.name }); } catch (e) { throw apiError(e.code === 'already_sent' ? 'already_sent' : 'bad_request', tb(lang, 'avIdSent', { id, st: e.message })); }
    }
    if (o.now) { try { b.queue.sendNow(id); } catch (e) { throw apiError(e.code || 'bad_request', e.code === 'cannot_steer' ? tb(lang, 'avIdNoSteer', { name: shownName(t) || t.name }) : e.message); } }
    const p = this.pendingLinks.get(id); if (p && text.trim()) p.text = text;
    const l = this.link(caller, t);
    b.linkEvent(l, 'prompt', text.trim() ? text : live.text, { via: 'atrium', deliveryId: id, replace: true, ...(o.now ? { now: true } : {}) });
    this.noteSent(caller, t, id);
    b.store.addEvent(caller.sessionId, 'atrium_replace', { target: t.name, sessionId: t.sessionId, deliveryId: id, chars: text.length, ...(o.now ? { now: true } : {}) });
    b.log(`atrium prompt --replace ${caller.name} → ${t.name} (${id}${text.trim() ? ', text' : ''}${o.now ? ', steer' : ''})`);
    const row2 = await this.settle(id, res);
    return { ...this.head(t), deliveryId: id, replaced: true, woke: false, tag: null, unit: null, next: verbLines(t.name, lang), state: this.state(t), delivery: { status: row2.status, reason: row2.reason ?? null, ...(o.now ? { how: live.typed && row2.status !== 'queued' ? 'typed' : 'queue' } : {}) }, turn: null };
  }
  // atrium cancel <ID>: 내가 보낸, 아직 들어가지 않은 에이전트 글을 거둔다(창의 취소와 같은 길: 대기 중이거나 터미널이 받지 않아 물러난 것만).
  //   까닭은 사람의 창 취소와 같은 'user'(보낸 쪽 잃음 알림이 가지 않는다). 덧붙인 지시였으면 followups.md에 한 줄(queue-notice.mjs)
  async cancel(caller, o = {}) {
    const b = this.b;
    const lang = this.langOf(caller);
    const id = String(o.id ?? '').trim();
    const row = this.ownedDelivery(caller, id, lang);
    const live = b.queue.items && b.queue.items.get(id);
    if (live && live.editing) throw apiError('editing', tb(lang, 'avIdEditing', { id }));
    let d;
    try { d = await b.queue.cancelWait(id); } catch (e) { const r2 = b.store.getDelivery(id) || row; throw apiError('already_sent', tb(lang, 'avIdSent', { id, st: `${r2.status}${r2.reason ? ': ' + r2.reason : ''}` }), { status: r2.status }); }
    const t = b.sessions.get(row.sessionId) || b.store.getSession(row.sessionId) || null;
    const name = t ? shownName(t) || t.name : null;
    b.store.addEvent(caller.sessionId, 'atrium_cancel', { deliveryId: id, sessionId: row.sessionId, target: name });
    b.log(`atrium cancel ${caller.name} → ${name || row.sessionId} (${id})`);
    return { deliveryId: id, name, status: d.status, reason: d.reason ?? null };
  }

  // ---------- P440: atrium inbox [--peek](사람 결정 2026-12-03 카드 #1040 "턴 끝 유지 + 15분 알림 + inbox") ----------
  // 받는 세션이 판 대기열의 자기 글을 스스로 꺼내 받는다(confirmed 'inbox', 입력 칸에 넣지 않는다). 받는 쪽이 부른 것이라 "대기열은 턴이 끝난 뒤"(P248)와 부딪치지 않는다.
  //   빼는 글: 고치는 중(사람), --raw(슬래시 명령은 입력 맨 앞이어야 한다), 지금 턴에만 넣는 글(rideOnly), 일의 첫 지시(일 머리: 판이 그 일의 시도를 연다, peer 결정),
  //   이미 넣은 글(sent: OmO가 쥔 글을 꺼내면 두 번 들어간다). peek이면 수와 가장 오래 기다린 나이만(꺼내지 않는다, atrium me가 쓴다)
  inboxItems(caller) {
    const b = this.b;
    if (!b.queue || typeof b.queue.list !== 'function') return [];
    return b.queue.list(caller.sessionId).filter((d) => d.status === 'queued' && !d.editing && !d.raw && !d.rideOnly && !this.headTry(d.deliveryId));
  }
  inbox(caller, o = {}) {
    const b = this.b; const now = Date.now();
    const list = this.inboxItems(caller);
    if (o.peek) return { n: list.length, oldestMs: list.length ? Math.max(...list.map((d) => now - d.createdAt)) : null, items: [] };
    const nameOf = (sid) => { const s = sid ? b.sessions.get(sid) || (b.store.getSession ? b.store.getSession(sid) : null) : null; return s ? shownName(s) || s.name : null; };
    const items = [];
    for (const d of list) {
      const got = b.queue.takeInbox(d.deliveryId);
      if (!got) continue;
      items.push({ deliveryId: d.deliveryId, origin: d.origin || 'board', from: d.origin === 'agent' ? nameOf(d.fromSession) : null, at: d.createdAt, ageMs: now - d.createdAt, text: got.text });
    }
    if (items.length) {
      b.store.addEvent(caller.sessionId, 'atrium_inbox', { n: items.length, deliveryIds: items.map((x) => x.deliveryId) });
      b.log(`atrium inbox ${caller.name}: took ${items.length} (${items.map((x) => x.deliveryId).join(', ')})`);
    }
    return { n: items.length, items };
  }

  // P180: 판이 붙잡아 둔 일(받는 세션에 다른 위 세션의 열린 시도가 있다). 앞 시도가 끝나면 판이 머리를 붙여 넣는다.
  //   --wait면 넣을 때까지 기다린 뒤 그 턴(또는 done)을 기다린다
  async heldPrompt(caller, t, made, o, res, woke) {
    const b = this.b;
    const tag = this.branch && this.branch.promptTagOf ? this.branch.promptTagOf(caller.sessionId, t.sessionId) : null;
    b.store.addEvent(caller.sessionId, 'atrium_prompt', { target: t.name, sessionId: t.sessionId, deliveryId: null, unitId: made.unit.id, held: true, chars: made.unit.spec.length, wait: !!o.wait });
    const unit = { id: made.unit.id, kind: 'new', held: true, ahead: made.ahead, ...(o.items != null && made.lane ? { lane: made.lane } : {}) };
    const out = { ...this.head(t), deliveryId: null, woke, tag, unit, next: verbLines(t.name, this.langOf(caller)) };
    if (!o.wait) return { ...out, state: this.state(t), delivery: { status: 'queued', reason: 'unit_wait' }, turn: null };
    const t0 = Date.now(); const gone = watchGone(res);
    const limit = clamp(o.timeoutMs, 1000, WAIT_MAX_MS, WAIT_DEFAULT_MS);
    let tr = null;
    while (!gone() && Date.now() - t0 < limit && b.sessions.has(t.sessionId)) {
      tr = b.store.lastTryOfUnit(made.unit.id);
      if (tr) break;
      await sleep(this.pollMs);
    }
    if (!tr) return { ...out, state: this.state(t), delivery: { status: 'queued', reason: 'unit_wait' }, turn: { status: b.sessions.has(t.sessionId) ? 'timeout' : 'closed', state: this.state(t), ms: Date.now() - t0, answer: null, ask: null, error: null, delivery: null, unit: null, next: verbLines(t.name, this.langOf(caller)) } };
    const turn = await this.waitTurn(caller, t, { deliveryId: tr.deliveryId, timeoutMs: Math.max(1000, limit - (Date.now() - t0)), res });
    const row = b.store.getDelivery(tr.deliveryId) || {};
    return { ...out, deliveryId: tr.deliveryId, state: turn.state, delivery: { status: row.status || 'queued', reason: row.reason ?? null }, turn };
  }
  // 글이 들어가기(confirmed)나 끝내 못 들어가기를 잠깐 기다린다. 받는 쪽이 일하는 중이거나 사람의 답을 기다리면 바로 돌려준다(대기열이 나중에 넣는다)
  async settle(deliveryId, res, { waitReply = false } = {}) { // P441: waitReply면 기다림이 가져가기(confirmed wait_reply)를 기다린다
    const b = this.b; const t0 = Date.now();
    const gone = watchGone(res);
    let row = b.store.getDelivery(deliveryId) || { status: 'queued', reason: null };
    while (Date.now() - t0 < this.settleMs && !gone()) {
      row = b.store.getDelivery(deliveryId) || row;
      if (FINAL.has(row.status)) break;
      if (!waitReply && row.status === 'queued' && LONG_REASONS.has(row.reason) && Date.now() - t0 > 600) break;
      await sleep(this.pollMs);
    }
    return row;
  }

  // ---------- atrium wait <이름> [--timeout ms] ----------
  async wait(caller, o = {}, res = null) {
    const t = this.target(caller, o.name);
    const deliveryId = this.sent.get(`${caller.sessionId}>${t.sessionId}`) || null;
    const row = deliveryId ? this.b.store.getDelivery(deliveryId) : null;
    // 너의 마지막 글이 아직 대기열에 있거나, 들어간 뒤 그 턴이 마지막 턴이면(끝났어도) 그 글의 턴이다. 그 뒤에 다른 턴이 시작했으면 지금 턴을 본다
    const last = t.rt.turn || {};
    const mine = row && (!FINAL.has(row.status) || (row.status === 'confirmed' && !(last.startedAt && last.startedAt > (row.confirmedAt || 0) + 5000))) ? deliveryId : null;
    // P180: 너에게서 열린 시도가 없으면, 마지막으로 done이 닫은 시도의 값(대기열 것이 아직 안 들어갔으면 기다림이 가져가고 취소, 들어갔으면 "이미 전함")
    const U = this.units();
    const open = U ? this.b.store.openTryOf(t.sessionId) : null;
    const mineOpen = open && (this.b.store.getUnit(open.unitId) || {}).from === caller.sessionId;
    const claimed = U && !mineOpen ? U.claimForWait(caller, t, { after: row ? row.createdAt || 0 : 0 }) : null;
    const turn = await this.waitTurn(caller, t, { deliveryId: mine, timeoutMs: o.timeoutMs, res, prior: claimed });
    return { ...this.head(t), ...turn };
  }
  // 받는 세션의 턴이 끝날 때까지. → { status, state, ms, answer, ask, error, delivery, next }
  // status: done(턴이 끝났다) | idle(기다릴 턴이 없었다) | waiting(사람의 답을 기다린다) | timeout | failed·unconfirmed(글이 들어가지 않았다) | closed | exited | sleeping | error(턴이 오류로 끝났다)
  // P180: unit — 그 하위가 done으로 닫은 일의 값 { id, result, text, alreadyDelivered, … }. 기다리는 동안 done이 오면 기다림이 받고(대기열로 보내지 않는다) 바로 돌아온다(status done)
  async waitTurn(caller, t, { deliveryId = null, timeoutMs = null, res = null, prior = null } = {}) {
    const b = this.b; const t0 = Date.now();
    const limit = clamp(timeoutMs, 1000, WAIT_MAX_MS, WAIT_DEFAULT_MS);
    const gone = watchGone(res);
    const U = this.units();
    const waiter = U ? U.addWaiter(caller.sessionId, t.sessionId) : null;
    try { return await this.waitLoop(caller, t, { deliveryId, limit, gone, t0, waiter, prior }); }
    finally {
      if (waiter) U.removeWaiter(caller.sessionId, t.sessionId, waiter);
      if (waiter && waiter.got && gone()) U.requeue(waiter.got.tryId); // 받은 기다림의 명령이 끊겼다(셸 시간 제한 등) → 대기열로 한 번
      if (waiter && waiter.claimed && waiter.claimed.length && gone()) this.requeueWaitReply(caller, waiter); // P441: 가져간 글도 대기열로 한 번
    }
  }
  async waitLoop(caller, t, { deliveryId, limit, gone, t0, waiter, prior }) {
    const b = this.b;
    // want: 기다리는 턴의 시작 하한. 너의 글이 들어갔으면 그 때, 아니면 처음 본 일하는 턴의 시작. 없으면 기다릴 턴이 없다(idle)
    let want = null, readySince = null, status = null;
    const sum = () => (b.sessions.has(t.sessionId) ? b.summary(t) : null);
    const turnOf = () => t.rt.turn || {};
    let s = sum();
    for (;;) {
      if (waiter && waiter.got) { s = sum(); status = 'done'; break; } // P180: done이 왔다(끊긴 명령보다 먼저 본다)
      if (gone()) { status = 'aborted'; break; }
      s = sum();
      if (!s) { status = 'closed'; break; }
      const st = s.state;
      const d = deliveryId ? b.store.getDelivery(deliveryId) : null;
      if (d && (d.status === 'failed' || d.status === 'cancelled')) { status = 'failed'; break; }
      if (st === 'exited') { status = 'exited'; break; }
      const pend = b.queue.list(t.sessionId).filter((x) => !FINAL.has(x.status));
      if (st === 'waiting' || st === 'trust_wait' || pend.some((x) => x.status === 'queued' && (x.reason === 'waiting' || x.reason === 'trust_wait'))) { status = 'waiting'; break; }
      if (Date.now() - t0 >= limit) { status = 'timeout'; break; }
      if (waiter && waiter.also && waiter.also.length && Date.now() - waiter.also[0].at >= this.waitReplyMs) { status = 'message'; break; } // P441: 기다린 세션이 글을 보냈다
      if (d && d.status === 'confirmed' && !want) want = (d.confirmedAt || d.updatedAt || Date.now()) - 3000;
      if (st === 'working' || st === 'starting') { want ||= (turnOf().startedAt || Date.now()) - 1; readySince = null; await sleep(this.pollMs); continue; }
      if (pend.length) { readySince = null; await sleep(this.pollMs); continue; } // 대기열에 든 글(잠든 세션이면 판이 깨운 뒤 넣는다)
      if (st === 'sleeping') { status = 'sleeping'; break; }
      // 여기서부터 ready·error(또는 셸로 돌아감): 기다린 턴이 끝났는지
      readySince ||= Date.now();
      if (d && d.status === 'unconfirmed') { status = 'unconfirmed'; break; }
      if (!want) { status = 'idle'; break; }
      const turn = turnOf();
      const started = !!turn.startedAt && turn.startedAt >= want;
      // 들어간 글의 턴 시작(UserPromptSubmit·working)이 아직 보이지 않는다
      if (!started && Date.now() - readySince < this.turnGraceMs) { await sleep(this.pollMs); continue; }
      // 일이 멈췄는데 턴 끝(Stop hook)이 아직이다. hook을 잃었으면 30초 뒤 있는 것으로 돌려준다
      if (started && !(turn.endedAt >= turn.startedAt) && Date.now() - readySince < 30000) { await sleep(this.pollMs); continue; }
      // 답이 턴 끝보다 늦게 온다(화면 답은 턴이 끝난 뒤 판이 화면에서 읽는다)
      if (started && turn.endedAt && (t.rt.lastAnswerAt || 0) < turn.endedAt && Date.now() - readySince < this.answerGraceMs) { await sleep(this.pollMs); continue; }
      status = st === 'error' ? 'error' : 'done';
      break;
    }
    const ms = Date.now() - t0;
    const row = deliveryId ? b.store.getDelivery(deliveryId) : null;
    const st = s ? s.state : 'closed';
    // P180: 기다리는 동안 받은 done 값(이 기다림이 가져갔다), 없으면 앞서 가져온 값
    const got = waiter && waiter.got ? waiter.got : null;
    const unit = got ? { ...this.units().view(b.store.getTry(got.tryId)), claimedBy: 'wait', alreadyDelivered: false } : prior || null;
    const also = status !== 'aborted' ? this.takeWaitReply(caller, waiter) : []; // P441
    const answer = got ? { text: clip(got.text, ANSWER_MAX), clipped: got.text.length > ANSWER_MAX, source: 'done', at: Date.now() } : ['done', 'idle', 'error', 'sleeping', 'unconfirmed'].includes(status) ? this.answerOf(t) : null;
    const out = { status, state: st, ms, answer, unit, ask: status === 'waiting' && s && s.ask ? { ...askOut(s.ask), ...(s.askRoute && s.askRoute.parentId === caller.sessionId ? { answer: tb(this.langOf(caller), 'avAnswerCmd', { name: t.name }) } : {}) } : null, // P384: 질문 창은 부모가 답한다
      error: status === 'error' && s && s.error ? { type: s.error.type || null, message: clip(s.error.message, 300) } : null,
      delivery: row ? { deliveryId, status: row.status, reason: row.reason ?? null } : null, next: verbLines(t.name, this.langOf(caller)), ...(also.length ? { also } : {}) };
    if (status !== 'aborted' && b.sessions.has(caller.sessionId)) {
      const l = this.openLink(caller, t);
      if (l) {
        b.linkEvent(l, 'wait_result', null, { via: 'atrium', status, state: st, ms, deliveryId, ...(unit ? { unitId: unit.id, alreadyDelivered: unit.alreadyDelivered } : {}) }, { quiet: true });
        if (answer && !got && (status === 'done' || status === 'error')) b.linkEvent(l, 'reply', answer.text, { via: 'atrium', source: answer.source, verb: 'wait' }); // done 값은 done이 이미 답으로 적었다
      }
      b.store.addEvent(caller.sessionId, 'atrium_wait', { target: t.name, sessionId: t.sessionId, status, ms, deliveryId });
    }
    return out;
  }

  // ---------- atrium read <이름> [--lines n] ----------
  async read(caller, o = {}) {
    const b = this.b;
    const t = this.target(caller, o.name);
    const lines = clamp(o.lines, 1, READ_MAX_LINES, READ_LINES);
    const st = this.state(t);
    let text = null, why = null;
    if (!t.paneId || st === 'sleeping') why = 'sleeping';
    else {
      // 화면의 빈 줄(입력 칸 위의 빈 화면 등)은 줄 수에 넣지 않는다: 더 넉넉히 읽고 빈 줄을 줄인 뒤 끝 lines줄
      try { text = compactLines(await b.adapter.readScreen(t.paneId, { source: 'recent_unwrapped', lines: Math.min(lines + 200, READ_MAX_LINES) }), lines); }
      catch (e) { why = e.code || 'read_failed'; }
    }
    const answer = this.answerOf(t);
    const record = b.omoRecordOf ? b.omoRecordOf(t) : undefined; // P381: omo는 기록 요약(열린 질문, 할 일 단계, 하위 작업, goal). 마지막 답은 answer
    const out = { ...this.head(t), state: st, lines, source: text != null ? 'screen' : 'answer', text, why, answer, ...(record !== undefined ? { record } : {}), next: verbLines(t.name, this.langOf(caller)) };
    const l = this.openLink(caller, t);
    if (l) b.linkEvent(l, 'reply', text != null ? screenAnswerText(text, 40, { kind: t.kind }) : answer ? answer.text : null, { via: 'atrium', verb: 'read', source: out.source, ...(text != null ? { screenTail: tailText(text, 60) } : {}) });
    b.store.addEvent(caller.sessionId, 'atrium_read', { target: t.name, sessionId: t.sessionId, lines, source: out.source, why });
    return out;
  }

  // ---------- P441: 기다리는 세션에게 간 글을 그 기다림의 답에 싣는다(wait_reply) ----------
  // caller가 t에게 보낸 글 d. t가 지금 caller를 atrium wait·prompt --wait로 기다리면(work-units waiters, 읽기만) 그 기다림 하나에 건다.
  //   글은 대기열에 그대로 두고, 기다림이 돌아갈 때 아직 대기 중이면 꺼내 그 답에 싣는다(takeWaitReply). 기다림이 먼저 끊기면 대기열 길 그대로
  attachWaitReply(caller, t, d) {
    const U = this.units(); const b = this.b;
    const ws = U && U.waiters ? U.waiters.get(`${t.sessionId}>${caller.sessionId}`) : null;
    if (!ws || !ws.size || !d || typeof b.queue.takeQueued !== 'function') return null;
    const row = b.store.getDelivery(d.deliveryId);
    if (!row || row.status !== 'queued') return null;
    const w = [...ws][ws.size - 1]; // 가장 늦게 건 기다림 하나에만(한 글은 한 번만 들어간다)
    (w.also ||= []).push({ deliveryId: d.deliveryId, fromId: caller.sessionId, at: Date.now() });
    b.store.addEvent(t.sessionId, 'wait_reply_attached', { deliveryId: d.deliveryId, from: caller.name });
    return w;
  }
  // 기다림이 돌아갈 때: 건 글 가운데 아직 대기 중인 것을 들어간 것(confirmed, 까닭 wait_reply)으로 꺼낸다 → [{ deliveryId, from, text, at }]
  takeWaitReply(caller, waiter) {
    if (!waiter || !waiter.also || !waiter.also.length) return [];
    const b = this.b; const out = [];
    for (const x of waiter.also.splice(0)) {
      const d = b.queue.takeQueued(x.deliveryId, 'wait_reply');
      if (!d) continue; // 그새 들어갔거나 취소·고치는 중이다(대기열 길 그대로)
      const s = b.sessions.get(x.fromId);
      const from = s ? shownName(s) || s.name : null;
      out.push({ deliveryId: x.deliveryId, from, fromId: x.fromId, text: d.text, at: x.at });
      b.store.addEvent(caller.sessionId, 'wait_reply', { deliveryId: x.deliveryId, from, chars: d.text.length });
      b.log(`atrium wait reply ${from} → ${caller.name} (${x.deliveryId})`);
    }
    waiter.claimed = out;
    return out.map(({ fromId, ...x }) => x);
  }
  // 가져간 글을 받은 명령이 답을 받기 전에 끊겼다: 같은 글을 대기열로 한 번 다시(잃지 않게)
  requeueWaitReply(caller, waiter) {
    const b = this.b;
    for (const x of waiter.claimed || []) {
      const d = b.queue.enqueue(caller.sessionId, x.text, { origin: { kind: 'agent', ...(x.fromId ? { session: x.fromId } : {}) } });
      b.store.addEvent(caller.sessionId, 'wait_reply_requeued', { deliveryId: x.deliveryId, again: d.deliveryId });
    }
    waiter.claimed = [];
  }
}
