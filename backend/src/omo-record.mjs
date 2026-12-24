// P381: omo(OmO) 세션 기록(JSONL) 읽기. 판은 omo 상태를 터미널(OSC 7501)로 보고, 이 기록으로 그 위를 채운다:
//   열린 질문(ask_user_question: 본문·선택지·추천·마감, 답하면 닫힘), 할 일 단계(senpi.todo-state), goal(create_goal·update_goal),
//   생명 주기(session-lifecycle: running·waiting_human·waiting_children·done, 하위 작업 수).
// 기록 파일은 ~/.omo/agent/sessions/<폴더>/<시각>_<세션 ID>.jsonl(pi와 같은 꼴, model-now findPiSession)이고 마지막 답·모델도 같은 파일에서 읽는다.
// 읽기 상태(st)를 세션마다 두고 덧붙은 줄만 접는다(refreshModel과 같은 방식). 기록 꼴은 omo 버전마다 바뀔 수 있어,
// 머리 줄(type session)이 없거나 줄 대부분이 JSON이 아니면 ok=false로 두고 판은 지금처럼 화면으로 물러난다.
// 이 모듈은 파일을 읽기만 한다(omo 기록을 고치지 않는다).
import fs from 'node:fs';
import { textOf as boardText } from './text-error.mjs'; // P423: 멈춤 알림 질문 꼬리의 칸 이름(texts/board-cli.mjs)

const QUESTION_TOOLS = new Set(['ask_user_question']);
const GOAL_TOOLS = new Set(['create_goal', 'update_goal']);
const CHUNK = 4 * 1024 * 1024;
const MAX_LINE_CHECK = 50; // 꼴 판정에 쓰는 첫 줄 수
// 선택지 꼬리표의 추천 표시: "(추천)", "(권장)", "(Recommended)"
export const RECOMMENDED_RE = /[(（[]\s*(추천|권장|recommended)\s*[)）\]]/i;

const USERS_KEEP = 20;
const INPUTS_KEEP = 20; // P417
const USER_TEXT_MAX = 4000;
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x && x.type === 'text' && typeof x.text === 'string').map((x) => x.text).join('\n') : '').trim();
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const tsOf = (o) => { const t = Date.parse(o && o.timestamp); return Number.isFinite(t) ? t : null; };

// omo-slash: OmO는 "/이름 인자"를 스킬 본문(<skill-instruction name="이름">…)으로 펼쳐 적고 인자는 맨 끝 <user-request>에 둔다(본문이 수만 자라 USER_TEXT_MAX로 자르면 인자가 없다).
//   user 메시지 전문 → { names, args(빈칸은 하나로) } | null(스킬 글이 아니다). 스킬을 여럿 부르면 덩이가 이어지고 <user-request>는 끝에 하나다.
//   본문에 <user-request>를 적어 둔 스킬이 있어 마지막 </skill-instruction> 뒤만 본다. 인자가 없으면 그 뒤가 비고(''), 모르는 꼴이면 args null(어느 명령과도 맞지 않는다)
const SKILL_OPEN = '(?:The user explicitly invoked[^\\n]*\\s*)?<skill-instruction\\s+name="([^"]+)"';
const SKILL_HEAD_RE = new RegExp('^' + SKILL_OPEN);
const SKILL_NEXT_RE = new RegExp('</skill-instruction>\\s*' + SKILL_OPEN, 'g');
const SKILL_CLOSE = '</skill-instruction>';
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
export function omoSkillOf(text) {
  const s = String(text || '').trim();
  const head = SKILL_HEAD_RE.exec(s);
  if (!head) return null;
  const names = [head[1], ...[...s.matchAll(SKILL_NEXT_RE)].map((m) => m[1])];
  const end = s.lastIndexOf(SKILL_CLOSE);
  const tail = end < 0 ? null : s.slice(end + SKILL_CLOSE.length).trim();
  const req = tail ? /^<user-request>([\s\S]*)<\/user-request>$/.exec(tail) : null;
  return { names, args: tail === '' ? '' : req ? flat(req[1]) : null };
}
// 보낸 글 → { names, args } | null(명령이 아니다). OmO는 "/이름"과 "/skill:이름"을 같은 스킬로 받고, 맨 앞에 이어진 /skill:이름은 함께 부른 스킬이다.
//   경로(/c/x)는 명령이 아니다. 인자가 여러 줄일 수 있어(--raw) delivery.mjs isSlashCommand(한 줄만)를 쓰지 않는다
export function slashSkillOf(text) {
  let s = String(text || '').trim();
  const names = [];
  for (;;) {
    const m = (names.length ? /^\/skill:([A-Za-z][\w:.-]*)(?=\s|$)/ : /^\/(?:skill:)?([A-Za-z][\w:.-]*)(?=\s|$)/).exec(s);
    if (!m) break;
    names.push(m[1]); s = s.slice(m[0].length).trim();
  }
  return names.length ? { names, args: flat(s) } : null;
}
// 같은 명령인가: 이름과 인자가 모두 같다. OmO의 입력 hook이 인자 뒤에 붙이는 제 꼬리(<omo-…>, <ultrawork-…>)만 봐준다("/x foo"는 인자 "foo bar"와 다르다)
function sameSkill(cmd, skill) {
  if (skill.args == null || cmd.names.length !== skill.names.length || cmd.names.some((n, i) => n !== skill.names[i])) return false;
  return skill.args.startsWith(cmd.args) && /^(?:$|<omo-|<ultrawork-)/.test(skill.args.slice(cmd.args.length).trim());
}

export function newOmoRecord(file = null) {
  return { file, pos: 0, size: 0, ok: null, header: false, sessionId: null, lines: 0, bad: 0, calls: {}, asks: {}, resolved: null, lifecycle: null, todo: null, goal: null, children: null, at: null, users: [], failure: null, okAt: null, inputRev: null, inputs: [] }; // P383: users(최근 user 메시지), failure(실패한 턴), okAt(마지막 성공 답). P417: inputRev·inputs(입력을 받은 시각들)
}

// 질문 도구 인자 → 보일 질문들. 선택지는 꼬리표 글(창이 이미 그렇게 그린다), 설명은 notes, 추천은 꼬리표에 추천 표시가 든 첫 선택지
export function questionsOf(args) {
  const qs = Array.isArray(args && args.questions) ? args.questions : [];
  return qs.slice(0, 8).map((q) => {
    const opts = Array.isArray(q && q.options) ? q.options.slice(0, 12) : [];
    const labels = opts.map((o) => clip(typeof o === 'string' ? o : (o && o.label) || '', 200));
    const notes = opts.map((o) => (o && typeof o === 'object' && o.description ? clip(o.description, 300) : null));
    return { question: clip((q && q.question) || '', 2000), header: (q && q.header) || null, multiSelect: !!(q && q.multiSelect), options: labels, notes, recommended: labels.find((l) => RECOMMENDED_RE.test(l)) || null };
  });
}

// 마감(ms 시각). 이 omo 판(5.1.8x)의 기록에는 없다(TUI의 남은 시간만). 인자나 생명 주기에 생기면 읽는다
export function deadlineOf(args = {}, human = null, at = null) {
  const abs = (v) => { if (v == null) return null; if (typeof v === 'number') return v > 1e12 ? v : v > 1e9 ? v * 1000 : null; const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
  for (const src of [human, args]) {
    if (!src || typeof src !== 'object') continue;
    for (const k of ['deadline', 'deadlineAt', 'expiresAt', 'dueAt']) { const t = abs(src[k]); if (t) return t; }
    if (at != null) {
      if (Number.isFinite(Number(src.timeoutMs)) && Number(src.timeoutMs) > 0) return at + Number(src.timeoutMs);
      if (Number.isFinite(Number(src.timeoutSeconds)) && Number(src.timeoutSeconds) > 0) return at + Number(src.timeoutSeconds) * 1000;
    }
  }
  return null;
}

// 한 줄 접기
export function foldOmoLine(st, o) {
  if (!o || typeof o !== 'object') return;
  const at = tsOf(o);
  if (at) st.at = at;
  if (o.type === 'session') { st.header = true; if (o.id) st.sessionId = String(o.id); return; }
  if (o.type === 'message' && o.message && typeof o.message === 'object') {
    const m = o.message;
    const mat = (typeof m.timestamp === 'number' ? m.timestamp : null) || at;
    // P383: user 메시지(사람·판이 넣은 글, 스티어링 포함)는 최근 USERS_KEEP개만 남긴다(판의 제출 확인이 본다)
    if (m.role === 'user') { const text = textOf(m.content); const skill = omoSkillOf(text); if (text) st.users = [...(st.users || []), { text: text.slice(0, USER_TEXT_MAX), at: mat, ...(skill ? { skill } : {}) }].slice(-USERS_KEEP); }
    // P383: assistant 끝 까닭. error면 그 턴이 실패했다(errorMessage), stop·length·toolUse면 성공한 답이다
    if (m.role === 'assistant' && m.stopReason) {
      if (m.stopReason === 'error') st.failure = { type: 'error', message: m.errorMessage ? clip(m.errorMessage, 300) : null, at: mat, via: 'message' };
      else if (m.stopReason !== 'aborted' && m.stopReason !== 'pending') st.okAt = mat;
    }
    if (m.role === 'assistant' && Array.isArray(m.content)) {
      for (const c of m.content) {
        if (!c || c.type !== 'toolCall') continue;
        if (QUESTION_TOOLS.has(c.name) && c.id) {
          const args = c.arguments || {};
          st.calls[c.id] = { id: String(c.id), at, questions: questionsOf(args), waitForAnswer: args.waitForAnswer !== false, deadline: deadlineOf(args, null, at) };
        } else if (GOAL_TOOLS.has(c.name)) {
          const args = c.arguments || {};
          if (c.name === 'create_goal') st.goal = { status: 'active', objective: clip(args.objective, 300), at };
          else if (args.status) st.goal = { ...(st.goal || {}), status: String(args.status), at };
        }
      }
    } else if (m.role === 'toolResult' && QUESTION_TOOLS.has(m.toolName) && m.toolCallId) {
      const id = String(m.toolCallId);
      const d = m.details || {};
      // P385: 기다리지 않는 질문(waitForAnswer:false)은 곧바로 "받았다" 결과(details { accepted, status: 'pending' })가 오고 답은 나중에 사람 글로 온다.
      //   그 결과로 닫으면 질문 창이 떠 있는데도 판이 질문을 모른다(자동 할 일 카드가 같은 질문을 또 만들던 것). 생명 주기 waitingOn.human에 있는 동안 연다(openQuestionIds)
      if (d.status === 'pending' && !m.isError && (st.calls[id] || st.asks[id])) { if (st.calls[id]) st.calls[id] = { ...st.calls[id], accepted: at || true }; if (st.asks[id]) st.asks[id] = { ...st.asks[id], accepted: at || true }; return; }
      delete st.calls[id]; delete st.asks[id];
      st.resolved = { id, status: d.status || (m.isError ? 'error' : 'answered'), by: d.resolvedBy || null, at };
    }
    return;
  }
  if (o.type !== 'custom') return;
  const data = o.data || {};
  if (o.customType === 'ask-user:question' && data.requestId) {
    st.asks[String(data.requestId)] = { id: String(data.requestId), headers: Array.isArray(data.headers) ? data.headers.map((h) => clip(h, 80)) : [], at };
  } else if (o.customType === 'session-lifecycle' && data.state) {
    if (st.sessionId && data.sessionId && String(data.sessionId) !== st.sessionId) return; // 다른 세션(하위)의 생명 주기
    const w = data.waitingOn || {};
    const human = (Array.isArray(w.human) ? w.human : []).filter((h) => h && h.requestId).map((h) => ({ id: String(h.requestId), kind: h.kind || null, since: Date.parse(h.since) || null, raw: h }));
    st.lifecycle = { state: String(data.state), at, human };
    // P417: 생명 주기의 humanInputRevision은 OmO가 입력(사람·판이 친 글, 일하는 중이면 스티어링 대기열)을 받을 때마다 오른다.
    //   오른 시각을 최근 INPUTS_KEEP개 남긴다(판이 넣은 스티어링을 OmO가 받았는지 본다. 그 글이 user 메시지가 되는 것은 지금 도는 도구 호출이 끝난 뒤다)
    const rev = Number(data.humanInputRevision);
    if (Number.isFinite(rev)) { if (st.inputRev != null && rev > st.inputRev && at) st.inputs = [...(st.inputs || []), { rev, at }].slice(-INPUTS_KEEP); st.inputRev = rev; }
    if (data.state === 'failed') st.failure = { type: (data.error && (data.error.code || data.error.type)) || 'failed', message: data.error ? clip(data.error.message || data.error, 300) : (st.failure && st.failure.at >= (at || 0) - 5000 ? st.failure.message : null), at: at || Date.now(), via: 'lifecycle' }; // P383: 제공자 오류로 끝난 생명 주기(P381 실측)
    const sources = Array.isArray(w.childSources) ? w.childSources : [];
    st.children = { count: Number(w.children) || 0, sources: sources.slice(0, 6).map((x) => ({ source: (x && x.source) || null, active: Number(x && x.activeCount) || 0, items: (Array.isArray(x && x.items) ? x.items : []).slice(0, 6).map((i) => clip(i.label || i.description || i.id || '', 120)) })) };
  } else if (o.customType === 'senpi.todo-state' && Array.isArray(data.phases)) {
    st.todo = { at, phases: data.phases.slice(0, 20).map((p) => ({ name: clip(p && p.name, 80), tasks: (Array.isArray(p && p.tasks) ? p.tasks : []).slice(0, 40).map((t) => ({ content: clip(t && t.content, 200), status: (t && t.status) || null })) })) };
  }
}

function readRange(file, from, to) {
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(to - from); fs.readSync(fd, buf, 0, buf.length, from); return buf; } finally { fs.closeSync(fd); }
}

// 꼴 판정: 머리 줄이 있고 줄 대부분이 JSON이다. 아직 줄이 없으면 null(모른다)
function judge(st) {
  if (!st.lines) return null;
  if (!st.header) return false;
  return st.bad * 2 <= st.lines;
}

// 기록 파일 → 새 읽기 상태(st가 같은 파일이면 덧붙은 줄만 접는다). 파일이 없으면 st 그대로(같은 파일일 때)나 null
export function readOmoRecord(file, st = null) {
  let stat; try { stat = fs.statSync(file); } catch { return st && st.file === file ? st : null; }
  let cur = st && st.file === file && stat.size >= st.pos ? { ...st, calls: { ...st.calls }, asks: { ...st.asks }, users: [...(st.users || [])], inputs: [...(st.inputs || [])] } : newOmoRecord(file);
  if (stat.size === cur.size && cur.pos === cur.size) return cur;
  let pos = cur.pos;
  while (pos < stat.size) {
    const end = Math.min(stat.size, pos + CHUNK);
    const buf = readRange(file, pos, end);
    let nl = buf.lastIndexOf(10);
    if (nl < 0) { if (end < stat.size) { pos = end; continue; } break; } // 아주 긴 줄(덩어리보다 긴): 건너뛴다
    for (const line of buf.subarray(0, nl).toString('utf8').split('\n')) {
      const l = line.trim();
      if (!l) continue;
      cur.lines++;
      let o; try { o = JSON.parse(l); } catch { if (cur.lines <= MAX_LINE_CHECK || !cur.header) cur.bad++; continue; }
      foldOmoLine(cur, o);
    }
    pos += nl + 1;
  }
  cur.pos = pos; cur.size = stat.size;
  cur.ok = judge(cur);
  return cur;
}

// 열린 질문 ID들(새것 끝). 질문 도구를 불렀고 결과가 아직 없다. 생명 주기가 그 질문 뒤에 적혔으면 그 목록(waitingOn.human)에 있는 것만 연다
export function openQuestionIds(st) {
  if (!st) return [];
  const ids = [...new Set([...Object.keys(st.calls), ...Object.keys(st.asks)])];
  const lc = st.lifecycle;
  const atOf = (id) => Math.max((st.calls[id] && st.calls[id].at) || 0, (st.asks[id] && st.asks[id].at) || 0);
  const open = ids.filter((id) => {
    if ((st.calls[id] && st.calls[id].accepted) || (st.asks[id] && st.asks[id].accepted)) return !!lc && lc.human.some((h) => h.id === id); // P385: 받아 둔(기다리지 않는) 질문은 생명 주기가 사람을 기다리는 동안만
    if (!lc || lc.at == null) return true;
    if (lc.at < atOf(id)) return true; // 생명 주기가 아직 이 질문을 모른다
    return lc.human.some((h) => h.id === id);
  });
  return open.sort((a, b) => atOf(a) - atOf(b));
}

// 판의 응답 필요 ask(state.mjs deriveState가 쓴다) | null. waitingHuman: 생명 주기가 사람을 기다린다(턴이 쉬어도 응답 필요로 볼 근거)
export function omoAskOf(st) {
  if (!st || st.ok === false) return null;
  const ids = openQuestionIds(st);
  if (!ids.length) return null;
  const id = ids[ids.length - 1];
  const call = st.calls[id] || null, ask = st.asks[id] || null;
  const human = st.lifecycle ? st.lifecycle.human.find((h) => h.id === id) : null;
  const since = (human && human.since) || (ask && ask.at) || (call && call.at) || null;
  const questions = call ? call.questions : (ask ? ask.headers : []).map((h) => ({ question: h, header: h, multiSelect: false, options: [], notes: [], recommended: null }));
  const deadline = (call && call.deadline) || deadlineOf({}, human && human.raw, since);
  const waitingHuman = !!(st.lifecycle && st.lifecycle.state === 'waiting_human' && human);
  return { kind: 'question', tool: 'ask_user_question', toolUseId: id, since, notifiedAt: null, questions, deadline: deadline || null, async: call ? !call.waitForAnswer : false, more: ids.length - 1, source: 'record', waitingHuman };
}

// atrium read --json에 싣는 기록 요약
export function omoRecordView(st) {
  if (!st) return { ok: null };
  if (st.ok === false) return { ok: false };
  const ask = omoAskOf(st);
  const phases = st.todo ? st.todo.phases.map((p) => {
    const done = p.tasks.filter((t) => t.status === 'completed').length;
    const now = p.tasks.find((t) => t.status === 'in_progress');
    return { name: p.name, done, total: p.tasks.length, now: now ? now.content : null };
  }) : null;
  const cur = phases ? phases.find((p) => p.done < p.total) || null : null;
  return {
    ok: st.ok, state: st.lifecycle ? st.lifecycle.state : null, at: st.at,
    question: ask ? { id: ask.toolUseId, since: ask.since, deadline: ask.deadline, async: ask.async, more: ask.more, questions: ask.questions } : null,
    lastQuestion: st.resolved ? { id: st.resolved.id, status: st.resolved.status, at: st.resolved.at } : null,
    todo: phases ? { phases, current: cur ? cur.name : null, now: cur ? cur.now : null } : null,
    subtasks: st.children || null,
    goal: st.goal ? { status: st.goal.status || null, objective: st.goal.objective || null } : null,
  };
}

// 멈춤 알림 한 줄에 붙일 질문 글(에이전트가 읽는다): 질문 본문, 보기(추천 표시), 마감
// P423: lang = 받는 부모의 언어(주지 않으면 ko: 옛 글 그대로). 칸 이름은 texts/board-cli.mjs ad*
export function askDetailText(ask, { max = 440, maxOptions = 6, lang = 'ko' } = {}) {
  const A = (k, v) => boardText(lang, 'board.' + k, v);
  if (!ask || ask.kind !== 'question' || !Array.isArray(ask.questions) || !ask.questions.length) return null;
  const q = ask.questions[0];
  const opts = (q.options || []).map((o) => (typeof o === 'string' ? o : (o && o.label) || '')).filter(Boolean);
  // 알림은 한 줄로 짧게: 질문 160자, 보기는 6개까지 하나에 30자(더 있으면 "외 n개"), 전체 max자
  const parts = [`${A('adQuestion')}: ${clip(String(q.question || q.header || '').replace(/\s+/g, ' '), 160)}`];
  const one = (o) => clip(String(o).replace(/\s+/g, ' '), 30);
  if (opts.length) parts.push(`${A('adOptions')}: ${opts.slice(0, maxOptions).map(one).join(' / ')}${opts.length > maxOptions ? A('adMore', { n: opts.length - maxOptions }) : ''}`);
  const rec = q.recommended || opts.find((o) => RECOMMENDED_RE.test(o));
  if (rec) parts.push(`${A('adRecommended')}: ${one(rec)}`);
  if (ask.deadline) parts.push(`${A('adDeadline')}: ${new Date(ask.deadline).toISOString()}`);
  if (ask.questions.length > 1) parts.push(A('adFirstOf', { n: ask.questions.length }));
  return clip(parts.join('; '), max);
}

// P383: 판이 넣은 글이 기록에 user 메시지로 들어갔나. since(보낸 시각) - 2초 뒤에 적힌 것 가운데 같은 글이 있으면 true
// P434: 보낸 글 전문이 들어가야 같은 글이다(빈칸은 하나로 본다, OmO가 뒤에 붙이는 꼬리는 괜찮다). 앞부분만 같은 글(잘려 들어간 글)은 아니다.
//   기록 읽개가 user 메시지를 USER_TEXT_MAX자까지만 남기므로 그보다 긴 글은 남긴 길이만큼 견준다
// omo-slash: 스킬로 펼쳐진 글은 본문을 견주지 않는다(본문에 적힌 다른 명령이나 짧은 글이 확인으로 읽힌다). 명령은 이름과 인자로, 보통 글은 인자 안에서만 찾는다
export function promptInRecord(st, text, since = 0, match = null) {
  if (!st || st.ok === false || !Array.isArray(st.users)) return false;
  const want = flat(text);
  if (!want) return false;
  const cmd = slashSkillOf(text);
  const same = (u) => {
    if (match) return match(text, u.text);
    if (u.skill) return cmd ? sameSkill(cmd, u.skill) : (u.skill.args || '').includes(want);
    return flat(u.text).includes(want.slice(0, USER_TEXT_MAX - 200));
  };
  return st.users.some((u) => (u.at == null || u.at >= (since || 0) - 2000) && same(u));
}

// P417: 판이 넣은 글을 OmO가 입력으로 받았나(user 메시지가 되기 전, 스티어링 대기열). since(보낸 시각) - 1초 뒤에 humanInputRevision이 올랐으면 true.
//   일하는 OmO는 받은 스티어링을 지금 도는 도구 호출이 끝난 뒤 다음 모델 호출 전에 읽는다(OmO usage.md "Message Queue")
export function inputAcceptedSince(st, since = 0) {
  if (!st || st.ok === false || !Array.isArray(st.inputs)) return false;
  return st.inputs.some((x) => x.at != null && x.at >= (since || 0) - 1000);
}

// P427: OmO가 사람의 끊기(Esc)로 멈췄나 → { at } | null. 생명 주기의 마지막 상태가 paused면 멈춤이다(턴은 aborted, "paused · type to continue").
//   OmO는 멈춘 뒤에도 턴을 열 백그라운드 일(떼어 낸 eval 셀·하위 에이전트·DAG)이 남으면 그 일이 끝날 때까지 터미널 상태(7501)를 working으로 낸다
//   (OmO docs extensions.md herdr 보고기). 판은 이것으로 그동안을 쉼으로 본다. 다시 이어 가면(입력·/resume) 생명 주기가 running이 된다
export function omoPausedOf(st) {
  if (!st || st.ok === false || !st.lifecycle || st.lifecycle.state !== 'paused') return null;
  return { at: st.lifecycle.at ?? null };
}

// omo-queue: OmO의 턴이 끝나고 뒤 일만 남았나(전달은 쉬는 세션처럼 넣는다, backend.deliveryView bgOnly). 순수 함수.
//   생명 주기 waiting_children(하위 작업·DAG)·waiting_background(뒤 터미널·모니터)는 모델이 돌지 않고 뒤 일을 기다리는 동안이다.
//   OmO는 그동안 터미널 상태(7501)를 working으로 낸다. 실제 판 11-27~12-04: 이 상태에서 받은 입력 19건이 모두 0.4초 안에 user 메시지(새 턴)가 됐다(스티어링 대기열이 아니다).
//   한 턴 안의 긴 도구 호출(DAG를 기다리는 eval)과 goal·ulw 이어 가기 턴은 생명 주기가 running 그대로라 여기 들지 않는다(지금처럼 턴 끝까지 기다린다).
//   since: 지금 터미널 턴이 시작된 때(rt.turn.startedAt). 그보다 먼저 적힌 상태는 옛것이다(새 턴은 터미널이 먼저 working을 알리고 기록의 running이 조금 늦게 적힐 수 있다)
export const OMO_BG_STATES = new Set(['waiting_children', 'waiting_background']);
export function omoBgOnlyOf(st, since = 0) {
  if (!st || st.ok !== true || !st.lifecycle) return false;
  const lc = st.lifecycle;
  if (!OMO_BG_STATES.has(lc.state) || (Array.isArray(lc.human) && lc.human.length)) return false;
  if (omoAskOf(st)) return false; // 열린 질문(질문 창)에는 넣지 않는다
  return lc.at != null && (!since || lc.at >= since);
}

// omo-steer-late: OmO가 지금 한 턴을 돌고 있나(생명 주기 running, 사람 기다림·열린 질문 없음). 순수 함수.
//   한 턴 안의 긴 도구 호출(eval이 DAG를 25~53분씩 기다림)과 goal·ulw 이어 가기 턴(몇 시간 한 턴)이 여기 든다. 이 턴 때문에 대기열 글이
//   15분(stallNoticeMs) 넘게 묶이면 판은 그 글을 OmO 스티어링(도는 도구 호출 뒤에 읽힘)으로 한 번 넣는다(delivery.mjs lateSteerDue).
//   waiting_human·waiting_children·waiting_background·paused·done·꼴 모름은 아니다
export function omoRunningOf(st) {
  if (!st || st.ok !== true || !st.lifecycle) return false;
  const lc = st.lifecycle;
  if (lc.state !== 'running' || (Array.isArray(lc.human) && lc.human.length)) return false;
  return !omoAskOf(st);
}

// P383: 그 턴(since 뒤)이 실패로 끝났나 → { type, message, via } | null. 실패 뒤에 성공한 답이 있으면(다시 시도가 됐다) 실패가 아니다
export function omoTurnFailure(st, since = 0) {
  if (!st || st.ok === false || !st.failure) return null;
  const f = st.failure;
  if ((f.at || 0) < (since || 0) - 1000) return null;
  if (st.okAt && st.okAt > f.at) return null;
  return { type: f.type || 'error', message: f.message || null, via: f.via || 'record' };
}
