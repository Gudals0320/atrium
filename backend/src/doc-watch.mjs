// P257: 문서 점검을 판의 길목에 잇는다(doc-check.mjs가 점검 본체). 하네스를 가리지 않는다(hook이 아니라 판의 상태 변화와 전달로).
// - 언제: 지휘 세션의 턴 끝(일하는 중 → 쉼)과 하위의 done 보고가 올 때. 어기면 그 세션의 다음 지시(전달) 끝에 한 줄 경고를 붙인다. 막지 않는다.
//   턴 끝 경고는 문제 묶음이 바뀔 때만(같은 문제를 턴마다 되풀이하지 않는다). done 알림은 문제가 있으면 늘 붙는다.
//   done 알림을 넣는 동안 점검이 돌고 있으면 그 전달을 잠깐(waitMs) 붙잡아 경고가 그 알림에 실리게 한다.
// - 지휘 세션: .atrium/docs.json의 leads(사람이 정한 이름)가 있으면 그 세션만. 없으면 일을 맡긴 세션(맡긴 일이 있거나 일 하위가 있다) 가운데
//   자기는 일 상위가 없는 세션(하위의 하위를 둔 중간 세션은 위로 보고만 한다).
// - 짧은 규칙: 지휘 세션이 받는 done 알림 끝에 붙는다(백엔드가 뜬 뒤 처음 받는 done에는 규칙 묶음 docRules, 그 뒤는 한 줄 DOC_DONE_LINE).
//   일을 받는 쪽은 일 머리 셋째 줄 끝에 workerTail(K3: 관할 정본부터 읽기, 워크트리의 정본·런타임 자리, 문서는 고치지 않고 바꿀 사실과 근거만 보고,
//   화면·기능 제거 일의 대조표·불변식 시험). 문서가 없는 워크스페이스에는 아무것도 싣지 않는다.
// - .atrium/: 첫 위임 때(git 워크스페이스) 또는 사람이 켤 때(docs.enable) 만든다. 정본 문서·설정은 git으로 추적하고 런타임 폴더만
//   .atrium/.gitignore로 뺀다(K1, 판이 예전에 .git/info/exclude에 넣은 /.atrium/ 줄은 이때 걷는다).
// - P346 문서 시작 알림: git 워크스페이스에서 지휘 세션이 처음 일을 맡길 때 살아 있는 문서가 없으면(BRIEF·ARCH·PLAN, docs.json 모두 없음)
//   그 세션의 다음 전달 앞에 한 줄(DOC_START_LINE)을 한 번 붙인다(decisions.mjs attachFront, 판 명령 알림 다음). 워크스페이스마다 한 번(판 기록 meta docsStart:<키>).
//   실은 전달이 실패·취소되면 다음 전달에 다시 싣는다. 그새 문서가 생겼으면 싣지 않는다.
// - canon-drift BRIEF 밀림(doc-drift.mjs): 지휘 세션의 턴 끝·done 받기에 점검과 함께 센다. 문턱을 넘으면 워크스페이스마다 한 번(판 meta docsDrift:<키>,
//   그 뒤 3개 더 쌓일 때마다 다시) 다음 전달 끝에 한 줄을 붙인다. 지휘 세션이 여럿이면 docs.json leads가 있을 때 그 세션만(isLead), 없으면 먼저 턴을 끝낸 세션.
//   atrium docs(와 판 API docs.status)는 결정이 하나라도 있으면 늘 줄로 보인다(어긴 것 아님, 문제 서명 밖).
// - P346 atrium docs init|on|off(에이전트): 지휘 세션만(일 상위가 있는 워커는 거절). init은 doc-check.mjs initDocs(없는 파일만, 덮지 않음).
// - lead-canon(일 ud67246) 정본 놓침: echo-head(사람이 연 맨 위 세션)가 계획 스킬과 대화로 스펙·설계·계획·워커 투입까지 했는데 .atrium/ 정본이 하나도 없었다.
//   P346 문서 시작 알림은 첫 위임 뒤 다음 판 전달에 실렸고, 사람이 터미널에 직접 친 글은 판 전달이 아니라 워커 done 전까지 아무것도 보이지 않았다.
//   · 지휘 판정(isLead): leads가 없으면 맡긴 세션에 더해, 위임 전이라도 일 상위가 없고 다른 세션이 띄우지 않았고(parentSessionId 없음 = 사람이 연 세션)
//     워크트리에서 일하지 않고(사람이 판에서 띄운 워크트리 세션은 정본 주인이 아니다. 합친 뒤 주 체크아웃이 정본을 고친다) 받은 열린 일이 없는 세션.
//   · 스스로 알게(introLine): 첫 사람 턴에 한 번(판 meta leadTold:<세션>) "너는 지휘 세션이다" 한 줄. 같은 워크스페이스의 다른 지휘 세션 이름을 붙인다.
//   · 사람 턴에 싣기: 다음 사람 턴에 붙일 글(지휘 한 줄, 문서 시작, 점검 경고, 밀림)을 hook 앞문에 미리 쥐어 두고(pushCtx → Backend.setHookContext)
//     UserPromptSubmit에 additionalContext로 곧바로 답한다(주 스레드를 기다리지 않는다). 판 전달이 먼저 오면 지금처럼 그 끝에 붙고(지휘 한 줄은 사람 글에만)
//     앞문의 몫도 거둔다. hook 없는 종류(codex 등)는 판 전달에만 실린다(터미널 직접 입력에는 길이 없다).
//   · 사람 턴 셈(onHuman): decisions.onHuman이 부르는 자리(전달과 맞지 않는 터미널 지시, 판 입력창·휴대폰 글)를 판 이벤트 human_turn으로 남겨 밀림에 더한다.
//   · 위임 순간(delegateLine): atrium child와 새 일이 되는 atrium prompt·wake --prompt의 명령 결과에 정본 한 줄(문서 없음이면 문서 시작 줄을 여기로 당기고
//     다음 전달 앞의 P346 줄은 두지 않는다. 밀림이 문턱 위면 밀림 줄, 알림 기록도 옮긴다). 지휘 세션의 한 턴에 한 번.
//   · 확인(atrium docs ack [--note]): 지휘 세션이 "봤고 BRIEF감 없음"을 말하면 기준점을 그때로(판 meta docsAck:<키>, doc-drift.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { shownName } from './session-label.mjs';
import { sendsBare } from './delivery.mjs';
import { LEAD_ONLY_SUBS } from './orchestration.mjs'; // P346: 지휘 세션만 쓰는 docs 낱말
import { ATRIUM_DIR, checkDocs, docsOn, loadDocConfig, docPlace, problemSig, warnLine, docDoneLine, docRules, workerTail, ensureAtriumDir, excludeFileOf, reportLines, localizeDocs, DOCS_CONFIG, initDocs, setDocsOff, needsDocStart, docStartLine, otherDocDir } from './doc-check.mjs';
import { langFor, boardLang } from './notice-lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/docs.mjs';
import { localRootOf, sessionCheckoutOf, sessionTreeOf, hasTopicDocs } from './know-root.mjs'; // k15: 원격 워크스페이스·워크트리 워커의 뿌리. lead-canon: 워크트리 세션 가르기
import { route, topicTable } from './know-core.mjs'; // k21(#22 M22): 일 머리의 관할 정본 줄(headerOf가 동기라 정적으로 읽는다)
import { TOPIC_PATH } from './know-text.mjs';
import { hintsOfTask } from './know.mjs';
import { CANON_SHOWN } from './land-plan.mjs';
import { driftOf, shouldNotify, driftVars, overThreshold, driftMark } from './doc-drift.mjs'; // canon-drift: BRIEF 밀림. lead-canon: 문턱·알림 기록

// P420: 세션에게 가는 글(경고·규칙·문서 시작 알림·atrium docs 응답)은 그 세션의 언어, 창·사람에게 가는 글(판 API)과 문서 틀은 판 언어
const t = makeT(TEXTS, 'docs');

export const DOC_WAIT_MS = 3000;
export const CANON_HEAD_TARGETS = 12; // k21: 일 머리의 관할 정본을 고를 때 route에 태우는 지시 경로 수(힌트 줄 먼저)
// 일 머리 관할 정본 줄에 쓸 지시 경로 나누기 → { named, routed }. 순수 함수(소문자·/ 구분 경로, hintPathsOf 꼴)
//   지시가 "먼저 읽어라"로 적은 .atrium/ 경로는 고칠 곳이 아니라 읽을 곳이다(워커는 정본을 고치지 않는다). 그대로 route에 태우면
//   knowledge.md의 관할 `.atrium/**`에 걸려 고칠 코드와 상관없이 knowledge.md 하나만 나왔다(know 코호트 routing_error 4건:
//   land-only·land-fixes·sidebar-tag·multi-select). 그래서 .atrium/ 경로는 route에서 빼고, topic 파일 경로(TOPIC_PATH)는 지시가 이름으로
//   짚은 정본이라 그대로 named에 둔다(있는 topic만 쓴다, canonOf). 끝 이름만 적은 topic(feature-recall.md)은 짐작하지 않는다
export function headTargetsOf(paths) {
  const named = []; const routed = [];
  for (const p of paths || []) {
    if (p.startsWith('/')) continue; // 절대 경로 꼴은 태우지 않는다(git을 부르지 않게)
    if (p.startsWith(ATRIUM_DIR + '/')) { if (TOPIC_PATH.test(p) && !named.includes(p)) named.push(p); continue; }
    routed.push(p);
  }
  return { named, routed: routed.slice(0, CANON_HEAD_TARGETS) };
}
function apiError(code, message) { return Object.assign(new Error(message), { code }); }

export class DocWatch {
  // b: 백엔드(store, sessions, log). branch: Branch(일 관계)
  constructor(b, branch, { waitMs = DOC_WAIT_MS, checker = checkDocs, now = Date.now } = {}) {
    this.b = b; this.branch = branch; this.waitMs = waitMs; this.checker = checker; this.now = now;
    this.driftPending = new Map(); // canon-drift: 세션 ID → 다음 전달 끝에 붙일 BRIEF 밀림 한 줄
    this.prev = new Map(); // 세션 ID → 마지막으로 본 상태(턴 끝 판정)
    this.pending = new Map(); // 세션 ID → 다음 전달에 붙일 경고 한 줄
    this.warned = new Map(); // 세션 ID → 마지막으로 알린 문제 서명
    this.rulesSent = new Set(); // 규칙 묶음을 받은 지휘 세션
    this.inflight = new Map(); // 워크스페이스 뿌리 → 도는 점검
    this.waiting = new Map(); // 세션 ID → 그 세션을 위해 도는 점검 수
    this.ensured = new Set(); // .atrium/을 본 뿌리
    this.startPending = new Map(); // P346: 세션 ID → { root, line } 다음 전달 앞에 붙일 문서 시작 알림
    this.startRides = new Map(); // P346: 전달 ID → { sessionId, root, line }
    this.delegateSaid = new Map(); // lead-canon: 세션 ID → 위임 줄을 실은 턴(한 턴에 한 번)
    this.ctxParts = new Map(); // lead-canon: 세션 ID → hook 앞문에 쥐어 둔 몫 { intro, start, warn, drift }(사람 턴에 실리면 그 몫만 거둔다)
    this.seen = new Set(); // lead-canon: 처음 본 세션(지휘 한 줄을 앞문에 쥐어 둘 때)
    // delivery-fu 1: 판 DB(deliveries.ride_notes.doc)에도 둔다. 다시 뜬 판이 끝나지 않은 전달의 몫을 읽는다
    try { for (const r of b.store && b.store.activeRideNotes ? b.store.activeRideNotes('doc') : []) this.startRides.set(r.deliveryId, r.value); } catch (e) { b.log && b.log('doc start rides load error', e && e.stack); }
    this.wireQueue(b.queue); // 대기열이 먼저 있는 판(시험). 판은 Branch를 대기열보다 먼저 만들어 여기서는 b.queue가 없다(P411: 처음 실을 때 잇는다)
  }
  wireQueue(q) {
    if (!q || typeof q.on !== 'function' || this.wiredQueue === q) return;
    this.wiredQueue = q;
    q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.b.log && this.b.log('doc start ride error', err && err.stack); } });
  }
  lang() { return boardLang(this.b); } // 판 언어(문서 틀)
  langOf(s) { return langFor(this.b, s); } // 그 세션의 언어(받는 쪽)
  // P346: 문서를 시작·켜기·끄기 할 수 있는 세션(지휘 세션). leads가 있으면 그 세션만, 없으면 일 상위가 없는 세션
  mayWrite(s, root) {
    const { config } = loadDocConfig(root);
    if (config.leads.length) return config.leads.includes(s.name) || config.leads.includes(shownName(s));
    const idx = this.branch && this.branch.relIndex ? this.branch.relIndex() : null;
    return !(idx && idx.workParentOf(s.sessionId));
  }
  store() { return this.b.store; }
  rootOf(s) { const r = this.rootInfo(s); return r ? r.root : null; }
  // k15: 원격 기계 뿌리(`<기계>:/경로`)는 경로 대응으로 찾은 이 PC 폴더(없으면 root null, remote에 까닭). 이 PC 폴더로 풀지 못한 원격 뿌리를 로컬 경로로 넘기지 않는다
  rootInfo(s) {
    const w = s && s.workspaceKey && this.store().getWorkspace ? this.store().getWorkspace(s.workspaceKey) : null;
    if (!w || !w.root) return null;
    const m = this.b.machines;
    return { ws: w.root, ...localRootOf(w.root, m && m.pathsOf ? (name) => m.pathsOf(name) : null) };
  }
  // 점검하는 워크스페이스면 뿌리, 아니면 null
  onRoot(s) { const r = this.rootOf(s); try { return r && docsOn(r) ? r : null; } catch { return null; } }
  // 지휘 세션인가. leads가 있으면 그 이름만. 없으면 일 상위가 없고 (맡긴 적이 있거나, lead-canon A1: 사람이 연 맨 위 세션)
  isLead(s, root) {
    if (!s || (s.kind || 'claude') === 'shell') return false;
    const { config } = loadDocConfig(root);
    if (config.leads.length) return config.leads.includes(s.name) || config.leads.includes(shownName(s));
    const br = this.branch;
    const idx = br && br.relIndex ? br.relIndex() : null;
    if (idx && idx.workParentOf(s.sessionId)) return false;
    const st = this.store();
    if (st.unitsFrom && st.unitsFrom(s.sessionId, 1).length) return true;
    if (br && br.workChildren && br.workChildren(s.sessionId, idx || undefined).length) return true;
    // lead-canon A1: 위임 전. 다른 세션이 띄운 세션(동료·헤드 등), 워크트리 세션, 받은 열린 일이 있는 세션(착지 맡기기 등)은 아니다
    if (s.parentSessionId || inWorktree(s, root)) return false;
    return !(st.openTryOf && st.openTryOf(s.sessionId));
  }
  // lead-canon: 같은 워크스페이스의 다른 지휘 세션 이름들
  otherLeads(s, root) {
    const out = [];
    for (const x of this.b.sessions && this.b.sessions.values ? this.b.sessions.values() : []) {
      if (!x || x.sessionId === s.sessionId || x.workspaceKey !== s.workspaceKey) continue;
      try { if (this.isLead(x, root)) out.push(shownName(x) || x.name); } catch {}
    }
    return out;
  }
  // lead-canon: 지휘 한 줄·신원 카드를 줄 뿌리(git 워크스페이스, 문서 점검을 끄지 않음. 문서가 아직 없어도 된다) | null
  leadRoot(s) {
    const root = this.rootOf(s);
    if (!root || !excludeFileOf(root)) return null;
    try { const { config } = loadDocConfig(root); return config.off ? null : root; } catch { return null; }
  }
  // lead-canon: 신원 카드의 지휘 값 → { others, docs } | null(지휘 세션이 아니다)
  leadInfo(s) {
    const root = this.leadRoot(s);
    if (!root || !this.isLead(s, root)) return null;
    const { config } = loadDocConfig(root);
    return { others: this.otherLeads(s, root), docs: !!docPlace(root, config).present };
  }
  // lead-canon A2: 첫 사람 턴에 한 번 실을 "너는 지휘 세션이다" 한 줄 | null
  introLine(s) {
    if (!s || !s.workspaceKey) return null;
    const st = this.store();
    if (st.getMeta && st.getMeta('leadTold:' + s.sessionId)) return null;
    const info = this.leadInfo(s);
    if (!info) return null;
    const w = st.getWorkspace ? st.getWorkspace(s.workspaceKey) : null;
    const ws = (w && w.name) || path.basename(this.rootOf(s) || '') || s.workspaceKey;
    return t(this.langOf(s), 'lead.intro', { ws, ...info });
  }
  // lead-canon: 다음 사람 턴에 실을 몫을 hook 앞문에 쥐어 둔다(바뀌었을 때만 보낸다)
  pushCtx(sid) {
    try {
      const s = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sid) : null;
      const parts = {};
      if (s) {
        const intro = this.introLine(s); if (intro) parts.intro = intro;
        const sp = this.startPending.get(sid); if (sp && needsDocStart(sp.root)) parts.start = sp.line;
        const warn = this.pending.get(sid); if (warn) parts.warn = warn;
        const drift = this.driftPending.get(sid); if (drift) parts.drift = drift;
      }
      const text = [parts.intro, parts.start, parts.warn, parts.drift].filter(Boolean).join('\n');
      const was = this.ctxParts.get(sid);
      const wasText = was ? [was.intro, was.start, was.warn, was.drift].filter(Boolean).join('\n') : '';
      if (text) this.ctxParts.set(sid, parts); else this.ctxParts.delete(sid);
      if (text !== wasText && typeof this.b.setHookContext === 'function') this.b.setHookContext(sid, text || null);
      return text || null;
    } catch (e) { if (this.b.log) this.b.log('doc ctx error', e && e.stack); return null; }
  }
  // lead-canon: 앞문(또는 옛 길)이 사람 턴의 UserPromptSubmit에 쥐어 둔 몫을 실었다. 실은 몫만 거둔다(그새 바뀐 몫은 남는다)
  ctxGiven(sid) {
    const p = this.ctxParts.get(sid); // pushCtx가 끝에서 이것과 견주어 앞문에 거둠(null)을 보낸다
    if (!p) return;
    const st = this.store();
    if (p.intro) try { st.setMeta('leadTold:' + sid, { at: this.now(), via: 'hook' }); } catch {}
    if (p.start && this.startPending.has(sid) && this.startPending.get(sid).line === p.start) this.startPending.delete(sid);
    if (p.warn && this.pending.get(sid) === p.warn) { this.pending.delete(sid); try { st.addEvent(sid, 'doc_warn', { via: 'hook', line: p.warn }); } catch {} }
    if (p.drift && this.driftPending.get(sid) === p.drift) { this.driftPending.delete(sid); try { st.addEvent(sid, 'doc_drift_sent', { via: 'hook' }); } catch {} }
    try { st.addEvent(sid, 'doc_ctx', { intro: !!p.intro, start: !!p.start, warn: !!p.warn, drift: !!p.drift }); } catch {}
    this.pushCtx(sid);
  }
  // lead-canon B2: 사람이 그 세션에 직접 보낸 글(decisions.onHuman: terminal·bar). 판 전달·알림·입구·에이전트 글은 이 길을 지나지 않는다
  onHuman(sessionId, via = 'session') {
    const s = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sessionId) : null;
    if (!s || (s.kind || 'claude') === 'shell' || !s.workspaceKey) return;
    try { this.store().addEvent(sessionId, 'human_turn', { ws: s.workspaceKey, via }, this.now()); } catch {}
  }
  // hook이 있는 세션인가(가짜 판 시험처럼 b.hooked가 없으면 기존대로 hooked로 본다)
  hooked(s) { return typeof this.b.hooked === 'function' ? !!this.b.hooked(s) : true; }
  // hook 없는 지휘 세션(AGY 등)은 UserPromptSubmit 앞문이 동작하지 않으므로, 밀린 지휘 알림(intro·start·warn·drift)을 CLI 응답에서 꺼내 실어 준다.
  // includeStart/includeDrift: delegateLine이 별도로 처리할 때는 중복을 피하기 위해 끌 수 있다.
  hooklessNotice(s, { via = 'cli', includeStart = true, includeDrift = true } = {}) {
    try {
      if (!s || !s.workspaceKey || this.hooked(s)) return null;
      const root = this.rootOf(s);
      if (!root || !this.isLead(s, root)) return null;
      const sid = s.sessionId;
      const st = this.store();
      const lines = [];
      let dirty = false;
      const intro = this.introLine(s);
      if (intro) {
        lines.push(intro); dirty = true;
        try { st.setMeta('leadTold:' + sid, { at: this.now(), via }); } catch {}
      }
      if (includeStart) {
        const sp = this.startPending.get(sid);
        if (sp) {
          this.startPending.delete(sid); dirty = true;
          if (needsDocStart(sp.root)) {
            lines.push(sp.line);
            try { st.addEvent(sid, 'doc_start_sent', { via }); } catch {}
          }
        }
      }
      const warn = this.pending.get(sid);
      if (warn) {
        this.pending.delete(sid); dirty = true;
        lines.push(warn);
        try { st.addEvent(sid, 'doc_warn', { via, line: warn }); } catch {}
      }
      if (includeDrift) {
        const drift = this.driftPending.get(sid);
        if (drift) {
          this.driftPending.delete(sid); dirty = true;
          lines.push(drift);
          try { st.addEvent(sid, 'doc_drift_sent', { via }); } catch {}
        }
      }
      if (dirty) this.pushCtx(sid);
      return lines.length ? lines.join('\n') : null;
    } catch (e) { if (this.b.log) this.b.log('doc hookless notice error', e && e.stack); return null; }
  }
  // lead-canon B1: 위임 순간 명령 결과에 실을 정본 한 줄 | null. 지휘 세션의 한 턴에 한 번
  // hook 없는 지휘 세션(AGY 등)은 UserPromptSubmit 앞문이 없어 밀린 introLine·문서 경고·BRIEF 밀림도 함께 실어 누락을 막는다.
  async delegateLine(caller) {
    try {
      if (!caller || !caller.workspaceKey) return null;
      const root = this.rootOf(caller);
      if (!root || !this.isLead(caller, root)) return null;
      const sid = caller.sessionId;
      const now = this.now();
      const hookless = !this.hooked(caller);
      const turn = (caller.rt && caller.rt.turn && caller.rt.turn.startedAt) || 'w' + Math.floor(now / 600000);
      let base = null;
      if (this.delegateSaid.get(sid) !== turn) {
        const L = this.langOf(caller);
        const st = this.store();
        const sp = this.startPending.get(sid);
        if (sp) { // 문서 없음: P346 줄을 다음 전달 대신 여기에(중복 없이)
          this.startPending.delete(sid); this.pushCtx(sid);
          if (needsDocStart(sp.root)) {
            this.delegateSaid.set(sid, turn);
            try { st.addEvent(sid, 'doc_start_sent', { via: 'delegate' }); } catch {}
            base = t(L, 'delegate.start');
          }
        } else if (docsOn(root)) {
          const d = await this.driftOf(caller.workspaceKey, root);
          if (overThreshold(d, now)) {
            this.delegateSaid.set(sid, turn);
            st.setMeta('docsDrift:' + caller.workspaceKey, driftMark(d, now, caller.name)); // 턴 끝 알림이 같은 밀림을 되풀이하지 않게
            if (this.driftPending.delete(sid)) this.pushCtx(sid);
            try { st.addEvent(sid, 'doc_drift_sent', { via: 'delegate', brief: d.sha, n: d.n, turns: d.turns }); } catch {}
            base = t(L, 'delegate.drift', driftVars(d, now));
          }
        }
      }
      if (!hookless) return base;
      const extra = this.hooklessNotice(caller, { via: 'delegate', includeStart: false, includeDrift: !base });
      return [extra, base].filter(Boolean).join('\n') || null;
    } catch (e) { if (this.b.log) this.b.log('doc delegate line error', e && e.stack); return null; }
  }
  check(root) {
    let p = this.inflight.get(root);
    if (!p) {
      p = Promise.resolve().then(() => this.checker(root)).catch((e) => { if (this.b.log) this.b.log('doc check error', e && e.stack); return null; }).finally(() => this.inflight.delete(root));
      this.inflight.set(root, p);
    }
    return p;
  }
  // 그 세션을 위해 점검하고 문제가 있으면 다음 전달에 붙일 줄을 둔다. force: 같은 문제여도 다시(done 알림)
  runFor(s, root, { force = false, why = 'turn' } = {}) {
    const sid = s.sessionId;
    this.waiting.set(sid, (this.waiting.get(sid) || 0) + 1);
    return this.check(root).then(async (res) => {
      await this.driftFor(s, root); // canon-drift: 점검과 같은 기다림 안에서 센다(done 알림에 실리게)
      if (!res) return null;
      const sig = problemSig(res);
      if (!sig) { this.warned.delete(sid); this.pending.delete(sid); return res; }
      if (!force && this.warned.get(sid) === sig) return res;
      this.warned.set(sid, sig);
      this.pending.set(sid, warnLine(res, this.langOf(s)));
      this.pushCtx(sid); // lead-canon: 다음 사람 턴에도
      try { this.store().addEvent(sid, 'doc_check', { why, problems: res.problems.map((p) => p.code + (p.file ? ':' + p.file : '')) }); } catch {}
      return res;
    }).finally(() => { const n = (this.waiting.get(sid) || 1) - 1; if (n > 0) this.waiting.set(sid, n); else this.waiting.delete(sid); });
  }

  // canon-drift: 이 워크스페이스의 BRIEF 밀림 → doc-drift driftOf 값 | null
  //   lead-canon: 확인(docsAck)과 사람 턴(human_turn 이벤트)도 넘긴다
  driftOf(wsKey, root) {
    const st = this.store();
    const ack = st.getMeta ? st.getMeta('docsAck:' + wsKey) : null;
    const turnsSince = st.countHumanTurns ? (since) => st.countHumanTurns(wsKey, since) : null;
    return driftOf({ root, store: st, sessions: this.b.sessions, wsKey, sources: loadDocConfig(root).config.decisionSources, ack, turnsSince });
  }
  // canon-drift: 지휘 세션 s를 위해 밀림을 세고, 알릴 때면 다음 전달에 붙일 한 줄을 둔다. 알림 기록은 워크스페이스마다(같은 밀림을 다른 지휘 세션에게 되풀이하지 않는다)
  async driftFor(s, root) {
    try {
      const st = this.store();
      if (!s || !s.workspaceKey || !st.getMeta || !st.setMeta) return null;
      const d = await this.driftOf(s.workspaceKey, root);
      const now = this.now();
      const key = 'docsDrift:' + s.workspaceKey;
      if (!shouldNotify(d, st.getMeta(key), now)) return d; // 알림 판정과 기록 사이에 await가 없다(두 지휘 세션이 같은 밀림을 받지 않는다)
      st.setMeta(key, driftMark(d, now, s.name));
      this.driftPending.set(s.sessionId, t(this.langOf(s), 'drift.line', driftVars(d, now)));
      this.pushCtx(s.sessionId); // lead-canon: 다음 사람 턴에도(판 전달이 먼저면 거기에)
      try { st.addEvent(s.sessionId, 'doc_drift', { brief: d.sha, n: d.n, turns: d.turns, cards: d.cards.length, commits: d.commits.length }); } catch {}
      return d;
    } catch (e) { if (this.b.log) this.b.log('doc drift error', e && e.stack); return null; }
  }
  // canon-drift: atrium docs·docs.status 결과 끝의 밀림 줄(결정이 하나라도 있으면) → [줄]
  async driftLines(wsKey, root, lang) {
    try { const d = wsKey ? await this.driftOf(wsKey, root) : null; return d && (d.n || d.turns) ? [t(lang, 'r.drift', driftVars(d, this.now()))] : []; } catch (e) { if (this.b.log) this.b.log('doc drift lines error', e && e.stack); return []; }
  }

  // 판의 상태 변화(bus session). 지휘 세션의 턴 끝이면 점검한다
  onSession(s, sum) {
    if ((s.kind || 'claude') === 'shell') return null;
    const sid = s.sessionId;
    const prev = this.prev.get(sid);
    this.prev.set(sid, sum.state);
    if (!this.seen.has(sid)) { this.seen.add(sid); this.pushCtx(sid); } // lead-canon A2: 처음 본 지휘 세션의 지휘 한 줄을 앞문에
    if (prev !== 'working' || (sum.state !== 'ready' && sum.state !== 'error')) return null;
    const root = this.onRoot(s);
    if (!root || !this.isLead(s, root)) return null;
    return this.runFor(s, root, { why: 'turn' });
  }
  // 전달 직전(delivery.mjs pump). 'wait'면 이번에는 보내지 않는다. 붙일 경고가 있으면 글 끝에 한 줄을 더한다
  beforeDeliver(d) {
    if (!d || d.typeNow || d.attempts || sendsBare(d)) return undefined; // send-when 1: 명령·--raw 글에는 붙이지 않는다(줄은 다음 보통 글에)
    const sid = d.sessionId;
    if (this.waiting.has(sid)) {
      if (d.docWaitAt == null) d.docWaitAt = Date.now();
      if (Date.now() - d.docWaitAt < this.waitMs) return 'wait';
    }
    const line = this.pending.get(sid);
    const drift = this.driftPending.get(sid); // canon-drift
    const sess = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sid) : null;
    // lead-canon: Claude(hooked)는 사람 글(origin human)에만, hook 없는 지휘 세션(AGY 등)은 앞문이 없으므로 첫 보통 판 전달(워커 done·알림 포함)에도 지휘 한 줄을 싣는다
    const intro = sess && (d.origin === 'human' || !this.hooked(sess)) ? this.introLine(sess) : null;
    if (!line && !drift && !intro) return undefined;
    this.pending.delete(sid); this.driftPending.delete(sid);
    d.text = d.text + '\n\n' + [intro, line, drift].filter(Boolean).join('\n');
    const st = this.store();
    if (intro) try { st.setMeta('leadTold:' + sid, { at: this.now(), via: 'delivery', deliveryId: d.deliveryId }); } catch {}
    this.pushCtx(sid); // 앞문의 몫도 거둔다
    if (st.updateDeliveryText) try { st.updateDeliveryText(d.deliveryId, d.text); } catch {}
    if (line) try { st.addEvent(sid, 'doc_warn', { deliveryId: d.deliveryId, line }); } catch {}
    if (drift) try { st.addEvent(sid, 'doc_drift_sent', { deliveryId: d.deliveryId }); } catch {}
    return undefined;
  }
  // done 알림 끝에 붙일 줄(지휘 세션이 받을 때만). 점검을 다시 돌려 경고가 그 알림에 실리게 한다
  doneLines(parent) {
    const root = this.onRoot(parent);
    if (!root || !this.isLead(parent, root)) return [];
    this.runFor(parent, root, { force: true, why: 'done' });
    const first = !this.rulesSent.has(parent.sessionId);
    this.rulesSent.add(parent.sessionId);
    const L = this.langOf(parent);
    return [first ? docRules(loadDocConfig(root).config.dir, L) : docDoneLine(L)];
  }
  // 일 머리 셋째 줄 끝(일을 받는 세션). k21(#22 M22): spec = 단위의 지시. 관할 정본이 있으면 라우팅 문장 자리에 그 경로를 댄다
  //   info: 줄을 만든 시간(canonMs)을 돌려받는 그릇(work-units dispatch의 unit_try 이벤트)
  headerTail(to, spec = null, info = null) {
    const root = to ? this.onRoot(to) : null;
    if (!root) return null;
    const tree = sessionCheckoutOf(to, root) || root;
    const hasTopics = hasTopicDocs(tree) || hasTopicDocs(root);
    return workerTail(loadDocConfig(root).config.dir, this.langOf(to), spec ? this.canonOf(to, root, spec, info) : null, { hasTopics });
  }
  // k21(#22 M22, 좁힌 I2): 지시와 작업 파일에 적힌 경로(hintsOfTask, 힌트 줄 먼저)를 관할 표(route, 글로브만)에 태워 나온 topic 경로 → [경로] | null.
  //   본문·발췌는 붙이지 않는다. 읽는 트리는 받는 세션의 체크아웃(없으면 워크스페이스 뿌리), .atrium/topics가 없으면 route를 부르지 않는다.
  //   갓 띄운 -w 워커(rt.home이 아직 없다)와 부모 워크스페이스에 선 원격 하위는 주 체크아웃으로 판정한다. 절대 경로 꼴(/로 시작)은 태우지 않는다(git을 부르지 않게)
  canonOf(to, root, spec, info) {
    const tree = sessionCheckoutOf(to, root) || root;
    if (!fs.existsSync(path.join(tree, '.atrium', 'topics'))) return null;
    const t0 = performance.now();
    try {
      const h = hintsOfTask(spec, root);
      const { named, routed } = headTargetsOf(h ? [...h.hints.hint, ...h.hints.task] : []);
      if (!named.length && !routed.length) return null;
      const out = [];
      // 지시가 이름으로 짚은 topic이 먼저(그 체크아웃에 있는 것만, 실제 파일 이름 그대로)
      if (named.length) {
        const have = new Map(topicTable(tree).filter((t) => t.exists).map((t) => [t.file.toLowerCase(), t.file]));
        for (const p of named) { const f = have.get(p.toLowerCase()); if (f && !out.includes(f)) out.push(f); }
      }
      if (routed.length) for (const x of route({ root: tree }, { targets: routed, globOnly: true }).results) if (!x.missing && !out.includes(x.pointer)) out.push(x.pointer);
      return out.slice(0, CANON_SHOWN);
    } catch (e) { if (this.b.log) this.b.log('canon head error', e && e.stack); return null; } finally { if (info) info.canonMs = Math.round((performance.now() - t0) * 10) / 10; }
  }
  // 첫 위임: 맡긴 세션의 워크스페이스에 .atrium/(git 워크스페이스만)
  onDelegate(caller) {
    const root = this.rootOf(caller);
    try { this.maybeStart(caller, root); } catch (e) { if (this.b.log) this.b.log('doc start error', e && e.stack); } // P346
    if (!root || this.ensured.has(root)) return null;
    this.ensured.add(root);
    if (!excludeFileOf(root)) return null;
    try {
      const r = ensureAtriumDir(root);
      if (r.created || r.ignoreAdded.length || r.unexcluded || r.excludeAdded.length || r.healed) try { this.store().addEvent(null, 'atrium_dir', { workspace: caller.workspaceKey, created: r.created, ignoreAdded: r.ignoreAdded, unexcluded: r.unexcluded, excludeAdded: r.excludeAdded, healed: r.healed, by: 'delegate' }); } catch {}
      return r;
    } catch (e) { if (this.b.log) this.b.log('atrium dir error', e && e.stack); return null; }
  }

  // P346: 문서 시작 알림을 둘 때인가(지휘 세션의 위임, git, 문서 없음, 이 워크스페이스에 처음)
  maybeStart(caller, root) {
    if (!root || !caller || !caller.workspaceKey) return false;
    const st = this.store();
    const key = 'docsStart:' + caller.workspaceKey;
    if (!st.getMeta || st.getMeta(key)) return false;
    if (!needsDocStart(root) || !this.isLead(caller, root)) return false;
    st.setMeta(key, { at: Date.now(), session: caller.name });
    this.startPending.set(caller.sessionId, { root, line: docStartLine(this.langOf(caller)) });
    this.pushCtx(caller.sessionId); // lead-canon: 위임 명령 결과(delegateLine)가 먼저 가져가지 않으면 다음 사람 턴에도
    try { st.addEvent(caller.sessionId, 'doc_start', { workspace: caller.workspaceKey }); } catch {}
    return true;
  }
  // P346: 전달 대기열이 그 세션에 글을 처음 보내기 직전(decisions.mjs attachFront) → 앞에 붙일 한 줄 | null
  attachFront(sessionId, deliveryId = null) {
    this.wireQueue(this.b.queue); // P411: 실은 전달의 실패·취소를 받으려면 대기열을 이어 둔다(한 번만)
    const p = this.startPending.get(sessionId);
    if (!p) return null;
    this.startPending.delete(sessionId);
    this.pushCtx(sessionId);
    if (!needsDocStart(p.root)) return null; // 그새 문서가 생겼거나 꺼졌다
    if (deliveryId) { const r = { sessionId, ...p }; this.startRides.set(deliveryId, r); try { if (this.store().setDeliveryRideNote) this.store().setDeliveryRideNote(deliveryId, 'doc', r); } catch (e) { this.b.log && this.b.log('doc start rides save error', e && e.stack); } }
    try { this.store().addEvent(sessionId, 'doc_start_sent', { deliveryId }); } catch {}
    return p.line;
  }
  onDelivery(e) {
    if (!e || !this.startRides.has(e.deliveryId)) return;
    if (e.status === 'confirmed' || e.status === 'unconfirmed') { this.startRides.delete(e.deliveryId); return; }
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    const r = this.startRides.get(e.deliveryId); this.startRides.delete(e.deliveryId);
    if (this.b.sessions && this.b.sessions.has(r.sessionId) && !this.startPending.has(r.sessionId)) this.startPending.set(r.sessionId, { root: r.root, line: r.line });
  }

  // atrium docs(에이전트): 부르는 세션 워크스페이스의 점검 결과. P346: init | on | off(지휘 세션만)
  async verb(s, body = {}) {
    const L = this.langOf(s); // P420: 부른 세션의 언어
    const info = this.rootInfo(s);
    if (!info) throw apiError('no_workspace', t(L, 'w.noWorkspace'));
    if (!info.root) throw apiError('remote_unmapped', t(L, 'w.remoteUnmapped', { ws: info.ws, local: info.remote && info.remote.local })); // k15
    const root = info.root;
    const action = body && body.action ? String(body.action) : 'status';
    if (action !== 'status') return this.write(s, root, action, body);
    // k15: 점검(읽기)은 부른 세션의 작업 트리에 .atrium/이 있으면 그 체크아웃을 본다(워크트리 워커). 쓰기(init|on|off)와 지휘 판정은 워크스페이스 뿌리
    const res = localizeDocs(await this.checker(sessionCheckoutOf(s, root) || root), L);
    const lead = res.on ? this.isLead(s, root) : false;
    const lines = reportLines(res, L);
    if (res.on) lines.push(...await this.driftLines(s.workspaceKey, root, L)); // canon-drift: 밀림은 워크스페이스 뿌리(주 체크아웃 HEAD)로 센다
    if (res.on && res.problems.length) lines.push(t(L, lead ? 'w.lead' : 'w.notLead'));
    return { ...res, lead, lines };
  }
  // lead-canon B3: atrium docs ack [--note]. 지휘 세션이 "봤고 BRIEF감 없음": 밀림 기준점을 지금으로(판 meta docsAck:<키>)
  async ack(s, root, body = {}) {
    const L = this.langOf(s);
    if (!this.isLead(s, root)) throw apiError('not_lead', t(L, 'w.ackLeadOnly'));
    const d = await this.driftOf(s.workspaceKey, root);
    if (!d) return { action: 'ack', acked: false, lines: [t(L, 'w.ackNone')] };
    const note = body && typeof body.note === 'string' && body.note.trim() ? body.note.trim().replace(/\s+/g, ' ').slice(0, 300) : null;
    const st = this.store();
    const at = Math.max(this.now(), d.since + 1);
    st.setMeta('docsAck:' + s.workspaceKey, { at, brief: d.sha, note, session: s.name, n: d.n, turns: d.turns });
    try { st.addEvent(s.sessionId, 'docs_ack', { workspace: s.workspaceKey, brief: d.sha, n: d.n, turns: d.turns, note }); } catch {}
    for (const sid of [...this.driftPending.keys()]) { const x = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sid) : null; if (!x || x.workspaceKey === s.workspaceKey) { this.driftPending.delete(sid); this.pushCtx(sid); } }
    return { action: 'ack', acked: true, n: d.n, turns: d.turns, note, lines: [t(L, 'w.ack', { n: d.n, turns: d.turns, note })] };
  }
  // P346: atrium docs init | on | off
  write(s, root, action, body = {}) {
    const L = this.langOf(s);
    if (!LEAD_ONLY_SUBS.docs.includes(action)) throw apiError('bad_request', t(L, 'w.badWord', { action }));
    if (action === 'ack') return this.ack(s, root, body); // lead-canon B3
    if (!this.mayWrite(s, root)) throw apiError('not_lead', t(L, 'w.leadOnly'));
    const dir = body && typeof body.dir === 'string' && body.dir.trim() ? body.dir.trim() : null;
    const by = { by: 'agent', session: s.name };
    for (const [sid, p] of this.startPending) if (p.root === root) { this.startPending.delete(sid); this.pushCtx(sid); } // 이제 알릴 까닭이 없다
    if (action === 'init') {
      const r = initDocs(root, { dir, only: body.only, lang: this.lang(), msgLang: L }); // 틀은 판 언어, 줄은 부른 세션의 언어
      try { this.store().addEvent(s.sessionId, 'docs_init', { workspace: s.workspaceKey, created: r.created, skipped: r.skipped, dir: r.dir, ...by }); } catch {}
      return { action, ...r };
    }
    const off = action === 'off';
    const r = ensureAtriumDir(root);
    setDocsOff(root, off);
    try { this.store().addEvent(s.sessionId, off ? 'docs_off' : 'docs_on', { workspace: s.workspaceKey, ...by }); } catch {}
    const { config } = loadDocConfig(root);
    const present = docPlace(root, config).present;
    const lines = off ? [t(L, 'w.off', { file: DOCS_CONFIG })] : [t(L, 'w.on', { file: DOCS_CONFIG, dir: config.dir, present })];
    if (otherDocDir(dir)) lines.push(t(L, 'w.dirIgnored', { dir: otherDocDir(dir) })); // K1: 문서 자리는 .atrium/ 하나
    return { action, off, dir: config.dir, present, ...r, lines };
  }
}

// lead-canon: 주 체크아웃이 아닌 곳에서 일하는 세션인가(claude -w 이름, 지금 폴더가 git 워크트리, 또는 세션의 작업 트리가 워크스페이스 뿌리와 다르다:
//   know-root sessionTreeOf. 이 PC 워크스페이스에 선 원격 세션도 가지가 다를 수 있어 여기에 든다)
export function inWorktree(s, root = null) {
  if (!s) return false;
  if (s.worktree || (s.git && s.git.isWorktree)) return true;
  try { const t = sessionTreeOf(s, root); return !!(t.root || t.mayDiffer); } catch { return false; }
}

// 판 API(사람·창). 켜기·끄기는 이 PC의 판 API 토큰으로 붙은 연결만
export function docHandlers(b) {
  const langOf = () => boardLang(b); // P420: 창·사람에게 가는 글은 판 언어
  const local = (c) => { if (!c || !c.auth || c.auth.kind !== 'local') throw apiError('forbidden', t(langOf(), 'w.localOnly')); };
  const rootOf = async (p) => {
    const ws = await b.resolveWorkspace(p && p.workspace); const w = ws && b.store.getWorkspace(ws.key); if (!w || !w.root) throw apiError('not_found', t(langOf(), 'w.unknownWorkspace'));
    const r = localRootOf(w.root, b.machines && b.machines.pathsOf ? (name) => b.machines.pathsOf(name) : null); // k15
    if (!r.root) throw apiError('remote_unmapped', t(langOf(), 'w.remoteUnmapped', { ws: w.root, local: r.remote && r.remote.local }));
    return { key: ws.key, root: r.root };
  };
  const setOff = (root, off) => setDocsOff(root, off); // P346: doc-check.mjs로 옮겼다(atrium docs on|off와 같이 쓴다). K1: dir은 받지 않는다
  return {
    'docs.status': async (p) => { const { key, root } = await rootOf(p); const L = langOf(); const res = await checkDocs(root, { lang: L }); return { ...res, lines: [...reportLines(res, L), ...(res.on && b.docs ? await b.docs.driftLines(key, root, L) : [])] }; }, // canon-drift: 밀림 줄
    // 켜기: .atrium/(런타임 폴더만 git 밖)을 만든 뒤 docs.json(off 지움). 문서가 아직 없으면 점검은 문서가 생길 때 돈다
    'docs.enable': async (p, c) => {
      local(c);
      const { key, root } = await rootOf(p);
      const r = ensureAtriumDir(root);
      setOff(root, false);
      b.store.addEvent(null, 'atrium_dir', { workspace: key, created: r.created, ignoreAdded: r.ignoreAdded, unexcluded: r.unexcluded, excludeAdded: r.excludeAdded, healed: r.healed, by: 'human' });
      const { config } = loadDocConfig(root);
      return { workspace: key, ...r, dir: config.dir, present: docPlace(root, config).present };
    },
    // P346: 문서 시작(사람). 없는 파일만 만들고 있는 파일은 덮지 않는다
    'docs.init': async (p, c) => {
      local(c);
      const { key, root } = await rootOf(p);
      const r = initDocs(root, { dir: p && typeof p.dir === 'string' && p.dir.trim() ? p.dir.trim() : null, only: p && p.only, lang: p && (p.lang === 'ko' || p.lang === 'en') ? p.lang : langOf(), msgLang: langOf() });
      b.store.addEvent(null, 'docs_init', { workspace: key, created: r.created, skipped: r.skipped, dir: r.dir, by: 'human' });
      if (b.docs) for (const [sid, x] of b.docs.startPending) if (x.root === root) b.docs.startPending.delete(sid);
      return { workspace: key, ...r };
    },
    'docs.disable': async (p, c) => {
      local(c);
      const { key, root } = await rootOf(p);
      ensureAtriumDir(root);
      setOff(root, true);
      return { workspace: key, off: true };
    },
  };
}
