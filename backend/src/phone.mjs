// P353: 휴대폰 전용 간소 페이지의 백엔드(창 쪽 MobileApp.jsx). 처음 그리기에 필요한 것만 작게 준다.
// - 세션 줄(rowOf): 판의 세션 요약(summary)에서 목록·홈·나무에 쓰는 칸만 골라 짧게(한 줄 120자). 세션 60개에 20KB 안팎
// - 판 버전(rev): 줄이 바뀔 때마다 하나씩 오른다. 다시 붙을 때(phone.subscribe {since, boot}) 그 뒤에 바뀐 줄과 지운 세션만 준다.
//   백엔드가 다시 떴으면(boot가 다름) 또는 지운 기록(GONE_MAX)을 넘겼으면 모두 준다
// - 휴대폰 연결(c.phone)은 판 이벤트를 그대로 받지 않는다(api.mjs broadcast → route). 받는 것: 바뀐 줄(phone.row), 지운 세션(phone.gone),
//   할 일 카드(phone.cards), 연 세션의 전달(delivery), 설정 언어(phone.settings), 업데이트·기기(update.*, device.updated)
// - 세션 화면(phone.session): 마지막 답·지시 전체(상한), 터미널 끝 몇십 줄(글), 기다리는 요청, 그 세션의 대기 글. 기록 더 보기는 phone.history
// - 원격 권한은 다른 판 API와 같다(api.mjs가 짝 맺은 기기 연결만 받는다)
import crypto from 'node:crypto';
import { clip, promptTask } from './text.mjs';
import { TODO_CMDS_MAX, TODO_CMD_MAX } from './cli-contract.mjs'; // 할 일 명령 상한(판이 받을 때와 같은 값)
import { tailLines } from './screen.mjs';
import { readMessages } from './transcript.mjs';
import { transcriptPathFor } from './launch.mjs';
import { cancellable } from './delivery.mjs'; // 감사 원격 R6: 취소 가능 여부
import { isLaneCard } from './lane-drive.mjs';
import { readGroups } from './ws-groups.mjs';
import { dealt } from './session-done.mjs';
const FINAL_STATUS = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']); // 끝난 전달 // P504: 레인 카드는 guard 칸을 싣는다

export const LINE_MAX = 120;
export const GONE_MAX = 500;
export const TAIL_DEFAULT = 40, TAIL_MAX = 200;
export const ANSWER_MAX = 16000, PROMPT_MAX = 4000;
export const ASK_TEXT_MAX = 4000, CHOICE_MAX = 400, DELIVERY_TEXT_MAX = 100000; // 세션 화면이 부를 때만 주는 온 글(줄 목록에는 짧은 것만 싣는다)
export const HISTORY_MAX = 20;

const firstLine = (x) => String(x || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
const one = (x, n = LINE_MAX) => clip(firstLine(x), n);

// 목록 줄 아래의 한 줄: 묻는 것 → 오류 → 셸 명령 → 일하는 중이면 지시 → 마지막 답 → 마지막 지시(창 lib/phone.js lastLineOf와 같은 차례)
export function lineOf(s) {
  const a = s.ask;
  if (s.state === 'trust_wait') return { kind: 'ask', key: 'trust', text: '' };
  if (s.state === 'waiting' && a) {
    if (a.kind === 'permission') { const sum = firstLine(a.summary); const body = a.tool && sum.startsWith(a.tool + ':') ? sum.slice(a.tool.length + 1).trim() : sum; return { kind: 'ask', key: 'permission', tool: a.tool || '', text: clip(body, LINE_MAX) }; }
    if (a.kind === 'question') return { kind: 'ask', key: 'question', text: one((a.questions || []).map((q) => q.question).join(' / ')) };
    if (a.kind === 'plan') return { kind: 'ask', key: 'plan', text: one(a.plan) };
    return { kind: 'ask', key: 'screen', text: one(a.question || a.tail) };
  }
  if (s.state === 'error' && s.error) return { kind: 'error', text: one(typeof s.error === 'string' ? s.error : s.error.message || '') };
  if (s.kind === 'shell') return { kind: 'shell', text: one(s.shell && s.shell.command) };
  if (s.state === 'working' && s.lastPrompt) return { kind: 'prompt', text: one(s.lastPrompt) };
  if (s.lastAnswer) return { kind: 'answer', text: one(s.lastAnswer) };
  if (s.lastPrompt) return { kind: 'prompt', text: one(s.lastPrompt) };
  return { kind: 'none', text: '' };
}

// 기다리는 요청을 짧게(홈 카드의 번호 단추). 보기 글은 60자. full: 세션 화면·홈 카드 펼치기가 부른 답(보기를 다 읽고 고르게)
export function askOf(a, { full = false } = {}) {
  if (!a) return null;
  const choices = Array.isArray(a.choices) ? a.choices.slice(0, 9).map((c) => ({ n: c.n, label: clip(String(c.label || ''), full ? CHOICE_MAX : 60) })) : [];
  return { kind: a.kind || 'screen', tool: a.tool || null, toolUseId: a.toolUseId || null, since: a.since || null, question: clip(String(a.question || ''), full ? ASK_TEXT_MAX : 160) || null, choices };
}

// 마지막 답의 앞부분을 한 문단으로("내 대화" 첫 화면의 큰 카드). 표·코드 울타리와 꾸밈 기호는 뺀다
export const SAID_MAX = 240;
export const saidOf = (x) => clip(String(x).slice(0, 4000).replace(/```[\s\S]*?(```|$)/g, ' ').split('\n').filter((l) => !/^\s*\|/.test(l)).map((l) => l.replace(/^\s*(#{1,6}|[-*>]|\d+\.)\s+/, '').replace(/[*_`]{1,3}/g, '')).join(' ').replace(/\s+/g, ' ').trim(), SAID_MAX);

// 판의 세션 요약 → 휴대폰 줄
// 뒤 일: 셸·감시만 짧게(하위 에이전트는 session.read의 subs가 보인다). 다시 센 때(at)는 싣지 않는다: 바뀐 것이 없는데 줄이 새로 가지 않게
const BG_ITEMS = 12, BG_TEXT = 60;
function bgOfRow(g) {
  const l = ((g && g.items) || []).filter((x) => x.kind !== 'agent' && !x.old && !x.sub);
  return l.length ? { n: l.length, items: l.slice(0, BG_ITEMS).map((x) => ({ kind: x.kind, label: x.label ? clip(x.label, BG_TEXT) : null, ...(x.id ? { id: x.id } : {}), ...(x.startedAt ? { startedAt: x.startedAt } : {}) })) } : null;
}
export function rowOf(s) {
  const r = { sessionId: s.sessionId, name: s.name, workspaceKey: s.workspaceKey || null, kind: s.kind || 'claude', state: s.state, createdAt: s.createdAt || 0, lastActivityAt: s.lastActivityAt || null, line: lineOf(s) };
  if (s.parentSessionId) r.parentSessionId = s.parentSessionId;
  if (s.branch) { const up = s.branch.child ? s.branch.parentSessionId || null : null; if (up !== (s.parentSessionId || null)) r.up = up; if (s.branch.child && s.branch.role) r.role = clip(String(s.branch.role), 40); } // role: 워커·모더레이터 등(창과 같은 역할 이름). 일 부모가 계보 부모와 다를 때만(동료·독립은 null). "워커 작업 중"이 본다
  if (s.unseen) r.unseen = true;
  if (s.waking) r.waking = true;
  if (s.rest) r.rest = true; // 턴은 끝났고 뒤 일만 돈다(상태는 working)
  const bg = bgOfRow(s.background); if (bg) r.background = bg;
  if (s.hooked === false) r.hooked = false; // 스티어링할 수 없다(lib/steer.js steerBlock)
  if (s.orch && s.orch.on) r.orch = { on: true }; // P379: 자체 오케스트레이션 세션은 스티어링 없이 대기열만(steerBlock 'orchestrates')
  if (s.flavor) r.flavor = s.flavor;
  if (s.channel) { // 내 채널 ★과 "내 대화" 탭의 칸: 시킨 일, 작업 완료(끝난 때, session-done.mjs), 지금 하는 일. ★가 아닌 줄에는 싣지 않는다
    r.channel = true;
    if (s.told) r.told = { text: clip(s.told.text, 160), at: s.told.at };
    if (s.lastAnswer) r.said = saidOf(s.lastAnswer);
    if (s.doneAt) r.doneAt = s.doneAt;
    if (s.failedAt) r.failedAt = s.failedAt;
    if (s.hold) r.hold = s.hold; // 스스로 이어 갈 까닭(session-hold.mjs)
    if (s.doing) r.doing = { tool: s.doing.tool, input: Object.fromEntries(Object.entries(s.doing.input || {}).slice(0, 2).map(([k, v]) => [k, clip(v, 90)])) };
  }
  if (s.billing === 'api' || s.billing === 'sdk') r.billing = s.billing; // P359: API 키 과금 세션. P363: SDK 세션(카드의 SDK 표시)
  if (s.model) r.model = String(s.model).replace(/^claude-/, '').slice(0, 40);
  if (s.effort) r.effort = String(s.effort).slice(0, 12); // P356: 카드의 모델·노력 수준
  if (s.waitingSince) r.waitingSince = s.waitingSince;
  if (s.state === 'waiting' && s.ask) r.ask = askOf(s.ask);
  if (s.askRoute && !s.askRoute.escalated) r.held = { parent: s.askRoute.parent || null }; // P384: 하위 질문을 부모가 처리 중(흐리게, 수에서 뺌)
  if (s.kind === 'shell' && s.shell) r.shell = { atPrompt: s.shell.atPrompt, program: !!s.shell.program };
  if (s.lastAnswerAt) r.lastAnswerAt = s.lastAnswerAt;
  if (s.cwdNow && s.git && s.git.isWorktree && s.git.branch) r.branch = String(s.git.branch).slice(0, 60);
  if (s.state === 'working' && s.turn && s.turn.startedAt) r.turnAt = s.turn.startedAt; // P356: 카드의 "일한 시간"
  if (s.machine && s.machine.name) r.machine = { name: s.machine.name, state: s.machine.state || null, cwd: s.machine.cwd || null }; // P447: 원격 기계 세션(칩·끊김 표시)
  if (s.sched && s.sched.n) r.sched = { n: s.sched.n, nextAt: s.sched.nextAt ?? null, repeat: !!s.sched.repeat }; // P397: 판 예약(줄 메타 시각). P407: repeat = 아이콘 순환 화살표
  return r;
}

// 할 일 카드를 짧게
// P504: 레인 카드(P501 멈춤·상한·관리자 없음)는 guard의 레인 칸을 싣는다. 자원·PC 카드와 그 밖의 카드는 고치기 전과 바이트까지 같다(guard를 싣지 않는다)
// P509: 약해진 계약 카드(changes)와 합의 카드(lane)는 걷었다
const LANE_GUARD_KEYS = ['scope', 'planId', 'no', 'name', 'why', 'open', 'at'];
const laneGuardOf = (g) => Object.fromEntries(LANE_GUARD_KEYS.filter((k) => g && g[k] !== undefined).map((k) => [k, g[k]]));
export function cardOf(d) {
  return { id: d.id, kind: d.kind, sessionId: d.sessionId, name: d.name, question: d.question, options: d.options || [], why: d.why ? clip(String(d.why), 300) : null, createdAt: d.createdAt, deferred: !!d.deferred, wakeAt: d.wakeAt || null, ...(d.auto ? { auto: true } : {}), ...(d.cond ? { cond: clip(String(d.cond), 120) } : {}), // P357: auto(자동 표시), cond(나중 묶음의 조건)
    ...(Array.isArray(d.cmds) && d.cmds.length ? { cmds: d.cmds.slice(0, TODO_CMDS_MAX).map((c) => clip(String(c), TODO_CMD_MAX)) } : {}), // 2026-12-13: 실행 카드의 명령(휴대폰도 PC처럼 명령마다 복사). 명령 없는 카드는 꼴 그대로
    ...(d.jump ? { jump: d.jump } : {}), // u480f98: 대화에서 보기('ok' | 까닭). 판 카드(폭주·PC·레인)는 없음(꼴 그대로)
    ...(isLaneCard(d) && d.guard ? { guard: laneGuardOf(d.guard) } : {}) }; // P504
}
export const cardsOf = (list) => (list || []).map(cardOf);

// 줄 모음과 판 버전. now: 시험용 시계
export class PhoneFeed {
  constructor({ boot = crypto.randomBytes(6).toString('hex') } = {}) {
    this.boot = boot; this.rev = 0; this.rows = new Map(); this.gone = new Map(); this.floor = 0;
  }
  // 세션 요약 하나. 바뀌었으면 { rev, row }, 그대로면 null
  touch(sum) {
    if (!sum || !sum.sessionId) return null;
    const row = rowOf(sum);
    const key = JSON.stringify(row);
    const cur = this.rows.get(sum.sessionId);
    if (cur && cur.key === key) return null;
    const rev = ++this.rev;
    this.rows.set(sum.sessionId, { rev, key, row });
    this.gone.delete(sum.sessionId);
    return { rev, row };
  }
  remove(id) {
    if (!this.rows.has(id)) return null;
    this.rows.delete(id);
    const rev = ++this.rev;
    this.gone.set(id, rev);
    if (this.gone.size > GONE_MAX) { const [first, r] = this.gone.entries().next().value; this.gone.delete(first); this.floor = Math.max(this.floor, r); }
    return { rev, sessionId: id };
  }
  // 지금 세션 요약 모두로 맞춘다(없어진 세션은 지운 기록으로)
  refresh(sums) {
    const live = new Set();
    for (const s of sums) { live.add(s.sessionId); this.touch(s); }
    for (const id of [...this.rows.keys()]) if (!live.has(id)) this.remove(id);
  }
  // 다시 붙기: since 뒤에 바뀐 줄과 지운 세션. 모를 때(다른 boot, 지운 기록을 넘김)는 full
  since(since, boot) {
    const n = Number(since);
    const full = boot !== this.boot || !Number.isFinite(n) || n < 0 || n < this.floor || n > this.rev;
    const rows = [...this.rows.values()].filter((x) => full || x.rev > n).map((x) => x.row);
    const gone = full ? [] : [...this.gone.entries()].filter(([, r]) => r > n).map(([id]) => id);
    return { boot: this.boot, rev: this.rev, full, rows, gone };
  }
}

// P414: 휴대폰 페이지가 받는 구독 사용량(usage.get 값에서 알약·펼침이 쓰는 칸만. SDK 세션 금액 sdkCosts는 빼서 작게)
export function phoneUsageOf(v) {
  if (!v || typeof v !== 'object' || !v.providers) return null;
  return { providers: v.providers, alertsOn: v.alertsOn, probeOn: v.probeOn, probing: Array.isArray(v.probing) ? v.probing : [], at: v.at, ...(Array.isArray(v.remote) ? { remote: v.remote } : {}) }; // P451: 펼침의 원격 묶음
}
// 워크스페이스 이름과 그룹("내 대화"를 사이드바 차례로 세운다). 이름표(label)는 저절로 만든 묶음 안에서만 있다
export const placesOf = (workspaces, groups) => ({ workspaces: (workspaces || []).map((w) => ({ key: w.key, name: w.name || w.key, ...(w.label ? { label: w.label } : {}), root: w.root })), groups: (groups || []).map((g) => ({ id: g.id, name: g.name, members: g.members || [] })) });
// 판 이벤트 → 휴대폰 연결이 받을 것. 한 번 셈해 둔 뒤 연결마다 고른다(c.phoneOpen: 연 세션)
export function phoneRoute(feed, b, event, data) {
  switch (event) {
    case 'session.updated': { const x = feed.touch(data); return x ? () => ['phone.row', x] : null; }
    case 'session.created': { const s = data && b.sessions && b.sessions.get(data.sessionId); const x = s ? feed.touch(b.summary(s)) : null; return x ? () => ['phone.row', x] : null; }
    case 'session.removed': { const x = feed.remove(data && data.sessionId); return x ? () => ['phone.gone', x] : null; }
    case 'decision.changed': { const v = { cards: cardsOf(data && data.cards), held: (data && data.held) || {}, heldCards: (data && data.heldCards) || {} }; return () => ['phone.cards', v]; } // P438: held(세션별 붙잡힌 답 수). P439: heldCards(목록 위 붙잡힌 답 줄의 되돌리기)
    case 'delivery': { if (!data) return null; // P417: kind·typed도 싣는다. 감사 원격 R6: cancellable
 const v = { deliveryId: data.deliveryId, sessionId: data.sessionId, status: data.status, reason: data.reason || null, text: data.text != null ? clip(String(data.text), 120) : undefined, seq: data.seq ?? null, steerWhy: data.steerWhy || null, ...(typeof data.cancellable === 'boolean' ? { cancellable: data.cancellable } : {}), ...(data.kind ? { kind: data.kind } : {}), ...(data.typed ? { typed: true } : {}), ...(data.textAt ? { textAt: data.textAt } : {}) };
      // 감사 원격 R3: 새 대기 이벤트에는 글이 없다(session.send 답·발행 값). 그 세션을 연 휴대폰이 있을 때만, 한 번, 판에 저장한 글(붙잡은 답이 앞에 붙은 실제 글)을 싣는다. 끝난 전달은 찾지 않는다
      let looked = v.text !== undefined || FINAL_STATUS.has(v.status);
      const fill = () => { if (looked) return; looked = true; const full = b.store && b.store.getDelivery ? b.store.getDelivery(data.deliveryId) : null; if (full && full.text != null) v.text = clip(String(full.text), 120); };
      return (c) => { if (c.phoneOpen !== data.sessionId) return null; fill(); return ['delivery', v]; }; }
    case 'schedule.updated': { if (!data) return null; return (c) => (c.phoneOpen === data.target ? ['schedule.updated', data] : null); } // P397: 연 세션의 예약 목록
    case 'workspace.updated': { const v = placesOf(data && data.workspaces, data && data.groups), key = JSON.stringify(v); if (feed.places === key) return null; feed.places = key; return () => ['phone.workspaces', v]; } // 세션 수만 바뀐 알림은 보내지 않는다
    case 'settings.updated': { const v = { language: data && data.language }; return () => ['phone.settings', v]; }
    case 'update.state': case 'update.restart': case 'device.updated': case 'terminal': return () => [event, data];
    case 'usage.updated': { const v = phoneUsageOf(data); return v ? () => ['usage.updated', v] : null; } // P414: 위쪽 줄 사용량 알약
    default: return null;
  }
}

// 세션 화면의 터미널 끝 줄(글, 색 없음)
async function tailOf(b, s, lines) {
  if (!s.paneId || !b.adapter) return null;
  try { return tailLines(await b.adapter.readScreen(s.paneId, { source: 'recent', format: 'text', lines: Math.min(lines * 3, 600) }), lines).join('\n'); } catch { try { return tailLines(await b.adapter.readScreen(s.paneId, { source: 'visible' }), lines).join('\n'); } catch { return null; } }
}

export function phoneHandlers(b) {
  const feed = b.phoneFeed;
  // 새로 붙는 휴대폰이 받은 것과 마지막에 보낸 것이 다를 수 있으니, 다음 변화는 같아 보여도 한 번 보낸다
  const view = () => { feed.places = null; return { cards: b.decisions ? cardsOf(b.decisions.openAll()) : [], held: b.decisions ? b.decisions.heldCounts() : {}, heldCards: b.decisions ? b.decisions.heldCards() : {}, ...placesOf(b.workspaceList(), readGroups(b).groups) }; };
  return {
    // 휴대폰 연결: 판 이벤트 대신 휴대폰 이벤트만 받는다. since·boot를 주면 그 뒤의 차이만
    'phone.subscribe': (p, c) => {
      if (c) { c.subscribed = true; c.phone = true; c.phoneRows = true; }
      feed.refresh([...b.sessions.values()].map((s) => b.summary(s)));
      const d = feed.since(p.since, p.boot);
      const st = b.features && b.features.settings ? b.features.settings.get() : {};
      return { phone: true, ...d, ...view(), settings: { language: st.language || null }, me: (c && c.clientId) || null, current: b.currentWorkspace(), usage: b.usage ? phoneUsageOf(b.usage.get()) : null }; // P414: 구독 사용량
    },
    // 세션 화면. 연 세션의 전달 이벤트만 받는다(c.phoneOpen). peek: 열지 않고 온 글만 읽는다(홈 카드·세션 정보 펼치기. 구독을 옮기지 않고 터미널 화면도 읽지 않는다)
    'phone.session': async (p, c) => {
      const s = b.resolve(p.session);
      const peek = p.peek === true;
      if (c && !peek) c.phoneOpen = s.sessionId;
      const rt = s.rt || {};
      const sum = b.summary(s);
      const lines = Math.min(Math.max(Number(p.lines) || TAIL_DEFAULT, 1), TAIL_MAX);
      const brief = p.brief === true; // P355: 터미널 보기(xterm이 화면을 보인다)는 기다리는 요청·대기 글만. 마지막 답·지시·터미널 끝 줄은 빼고 화면도 읽지 않는다
      const q = b.queue && b.queue.list ? b.queue.list(s.sessionId) : [];
      // P417: kind·typed(휴대폰 알림 줄이 OmO 스티어링을 "도는 도구 호출 뒤에 읽음"으로 적는다)
      const deliveries = q.map((d) => { const full = (b.store.getDelivery && b.store.getDelivery(d.deliveryId)) || {}; return { deliveryId: d.deliveryId, sessionId: s.sessionId, status: d.status, reason: d.reason || null, text: clip(String(full.text || ''), 120), seq: d.seq ?? d.createdAt ?? null, steerWhy: d.steerWhy || null, cancellable: cancellable(d), ...(s.kind ? { kind: s.kind } : {}), ...(d.typed ? { typed: true } : {}), ...(d.textAt ? { textAt: d.textAt } : {}) }; }); // textAt: 고친 때(앞 120자가 그대로여도 펼친 온 글을 다시 받게). 감사 원격 R6: cancellable
      const a = sum.ask;
      return {
        sessionId: s.sessionId, row: rowOf(sum), cwd: sum.cwdNow || s.cwd, model: sum.model || null, effort: sum.effort || null,
        lastAnswer: !brief && rt.lastAnswer ? clip(String(rt.lastAnswer), ANSWER_MAX) : null, lastAnswerAt: rt.lastAnswerAt || null,
        lastPrompt: !brief && rt.lastPrompt ? clip(promptTask(rt.lastPrompt), PROMPT_MAX) : null, promptAt: (rt.turn && rt.turn.startedAt) || null,
        error: sum.error ? clip(String(typeof sum.error === 'string' ? sum.error : sum.error.message || ''), ASK_TEXT_MAX) || null : null,
        ask: a ? { ...askOf(a, { full: true }), summary: a.summary ? clip(String(a.summary), ASK_TEXT_MAX) : null, plan: a.plan ? clip(String(a.plan), PROMPT_MAX) : null, questions: Array.isArray(a.questions) ? a.questions.slice(0, 4).map((x) => ({ question: clip(String(x.question || ''), ASK_TEXT_MAX), options: (x.options || []).slice(0, 9).map((o) => clip(String(o.label || o), CHOICE_MAX)), ...(x.multiSelect ? { multiSelect: true } : {}) /* 여러 개 고르는 질문에는 "내 대화"가 직접 쓰는 칸을 두지 않는다 */ })) : null } : null,
        tail: brief || peek || s.billing === 'sdk' ? null : await tailOf(b, s, lines), /* P363: SDK 세션은 터미널 화면이 없다 */ deliveries, ...(brief ? { brief: true } : {}),
      };
    },
    // 대기 글 하나의 온 글(줄과 이벤트에는 앞 120자만 싣는다. 휴대폰에서 눌러 펼칠 때)
    'phone.delivery': (p) => {
      const d = b.store.getDelivery(String(p.deliveryId || ''));
      if (!d) throw Object.assign(new Error('delivery not found'), { code: 'not_found' });
      return { deliveryId: d.deliveryId, text: clip(String(d.text ?? ''), DELIVERY_TEXT_MAX) };
    },
    // 세션 화면을 떠났다. session을 넘기면 지금 연 세션과 같을 때만 비운다(세션 전환 중 이전 화면 언마운트가 새 phoneOpen을 지우는 경합 방지)
    'phone.close': (p, c) => { if (c && (!p || !p.session || c.phoneOpen === String(p.session))) c.phoneOpen = null; return { ok: true }; },
    // 기록 더 보기: before(seq)보다 앞의 사람·에이전트 글 limit개(최근 것부터 차례로)
    'phone.history': (p) => {
      const s = b.resolve(p.session);
      const file = (s.rt && s.rt.transcriptPath) || transcriptPathFor(b.cfg.claudeProjects, s.cwd, s.sessionId);
      const r = readMessages(file, { afterSeq: -1, limit: 100000 });
      const before = p.before != null ? Number(p.before) : Infinity;
      const all = (r.messages || []).filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text && String(m.text).trim() && m.seq < before);
      const limit = Math.min(Math.max(Number(p.limit) || 6, 1), HISTORY_MAX);
      const items = all.slice(-limit).map((m) => ({ seq: m.seq, at: m.at || null, role: m.role, text: clip(m.role === 'user' ? promptTask(String(m.text)) : String(m.text), 4000) }));
      return { items, more: all.length > items.length, before: items.length ? items[0].seq : null };
    },
    // 셸에 한 줄 치기(휴대폰은 터미널을 붙이지 않는다). 여러 줄은 bracketed paste, 끝에 Enter
    'phone.type': async (p, c) => {
      const s = b.resolve(p.session);
      const text = String(p.text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      if (!text) throw Object.assign(new Error('empty text'), { code: 'bad_request' });
      if (!s.paneId) throw Object.assign(new Error('sleeping'), { code: 'sleeping' });
      b.requireTerminal();
      if (b.takeBack) b.takeBack.refuse(s);
      const put = async () => { await b.adapter.sendText(s.paneId, text); await b.adapter.paneKeys(s.paneId, ['enter']); };
      await (b.keyChain ? b.keyChain(s.sessionId, put) : put());
      if (c && b.relay && b.relay.noteInput) b.relay.noteInput(s.sessionId, c); // 감사 원격 R5: 터미널을 붙인 기기면 크기를 가져간다(마지막 입력 클라이언트)
      s.lastUserInputAt = Date.now();
      b.touch(s);
      dealt(b, s, 'phone');
      if (c && b.peers) b.peers.touch(c);
      return { ok: true };
    },
    // 새 세션 시트(호출자와 워크스페이스, 연 때만 받는다)
    'phone.spawnInfo': async () => {
      const L = b.features && b.features.launchers ? b.features.launchers.list() : { launchers: [], favorites: [] };
      return { launchers: (L.launchers || []).map((l) => ({ id: l.id, name: l.name, harness: l.harness, favorite: !!l.favorite, icon: l.icon || null, model: l.model || null })), favorites: L.favorites || [], workspaces: view().workspaces, current: b.currentWorkspace() };
    },
  };
}
