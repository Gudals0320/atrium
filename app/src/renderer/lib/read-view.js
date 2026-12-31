// 읽기 화면의 순수 함수(PC 카드·휴대폰·SDK 얼굴이 같이 쓴다, 화면은 ReadView.jsx).
// 대화 기록은 판 API session.read(backend/src/read-view.mjs)가 주고, 항목으로 묶기는 lib/sdk-face.js buildItems가 한다.
import { toolGist } from './sdk-face.js';

// 읽기 화면으로 볼 수 있는 세션: 이 PC에서 도는, 판이 대화 기록을 읽을 줄 아는 종류(backend/src/read-kinds.mjs READ_KINDS와 같다). SDK 세션은 늘 이 모양이라 스위치가 없다
export const READ_KINDS = ['claude', 'codex', 'agy', 'omo', 'pi', 'dsh'];
export const canRead = (s) => !!s && READ_KINDS.includes(s.kind || 'claude') && !s.machine && s.billing !== 'sdk' && ((s.kind || 'claude') !== 'claude' || s.hooked !== false);
// 카드의 얼굴은 판 설정 하나(cardFace)로 모두 함께 바뀐다. 잠든 카드는 늘 잠든 얼굴이다.
// once: "터미널에서 답하기"로 답하는 동안만 터미널로 연 카드들(store.termOnce). 질문이 사라지면 읽기로 돌아온다(ReadView.jsx useReadAgain)
export const faceOf = (settings) => (settings && settings.cardFace === 'read' ? 'read' : 'term');
export const isReading = (s, settings, once = null) => faceOf(settings) === 'read' && canRead(s) && s.state !== 'sleeping' && !(once && once.has(s.sessionId));
// 내 대화(PC)에서 잠든 세션은 전역 터미널 스위치('all')로 자동 깨우지 않고, 개별 칸에서 터미널 전환('keep'|'ask')을 눌렀을 때만 터미널 대상으로 본다
export const paneTermActive = (s, term) => (s && s.state === 'sleeping' ? term === 'keep' || term === 'ask' : !!term);
export function sleepPaneSwitch(s, term) {
  const asleep = !!s && s.state === 'sleeping';
  if (!asleep) return { toTerm: !term, mode: 'flip', shouldWake: false };
  const active = paneTermActive(s, term);
  return active ? { toTerm: false, mode: 'read', shouldWake: false } : { toTerm: true, mode: 'keep', shouldWake: !s.waking };
}
// 휴대폰 내 대화: 잠든 세션도 읽기 가능하면 스위치(읽기|터미널)를 보인다(끝난 세션만 제외)
export const canSwitchMobileTalk = (s) => !!s && canRead(s) && s.state !== 'exited';
// 캔버스 잠든 카드의 개별 스위치: 읽기는 그 카드만 깨우지 않고 읽기 화면으로, 터미널은 그 카드만 깨운다(전역 스위치는 잠든 카드를 깨우지 않는다)
export function sleepCardFaceAction(s, toRead, globalRead) {
  if (!s || s.state !== 'sleeping') return null;
  if (toRead) return { sleepRead: true, switchGlobalTerm: false, shouldWake: false };
  return { sleepRead: false, switchGlobalTerm: !!globalRead, shouldWake: !s.waking };
}
// 어디에 그리나: 답이 필요하면 맨 아래 노란 줄('foot'), 일하는 중·오류·끝난 세션·백그라운드 일은 대화 끝('tail'), 그냥 끝났거나 쉬면 그리지 않는다(null)
export const rowPlace = (x) => (x.k === 'ask' ? 'foot' : x.k === 'work' || x.k === 'err' || x.k === 'end' || x.bg ? 'tail' : null);
// 멈추기 단추(session.stopTurn). 일하는 동안만 보인다. 종류는 판의 STOP_KINDS(backend/src/stop-turn.mjs)와 같다: 일하는 동안 Esc 한 번이 턴을 멈추는 것. SDK 세션은 제 단추가 있다
export const STOP_KINDS = ['claude', 'codex', 'agy', 'omo', 'pi'];
export const STOP_WHY = ['asking', 'screen', 'unsupported', 'background']; // 말해 줄 까닭. 이미 끝난 턴과 겹쳐 누른 것은 말하지 않는다
export const STOP_SLOW_MS = 5000; // 이만큼 지나도 그대로면 말한다
// 턴은 끝났고 뒤 일만 돌면(판 상태는 working) 없다. read: session.read의 turn. 휴대폰 줄에는 턴 끝이 없어 같은 턴일 때 그것을 본다
// 턴은 끝났고 뒤 일만 도는가. 판이 정해(backend session-hold.mjs atRest) 요약과 휴대폰 줄의 rest로 싣는다. 상태는 working 그대로다
export const resting = (s) => !!s && s.state === 'working' && !!s.rest;
export const thinking = (s) => !!s && s.state === 'working' && !s.rest;
const turnKey = (s) => (s.turn && s.turn.startedAt) || s.turnAt || 0;
const turnOver = (s, read) => { const x = s.turn || (read && read.startedAt === s.turnAt ? read : null); return !!(x && x.endedAt && x.endedAt >= (x.startedAt || 0)); };
export const canStop = (s, read = null) => canRead(s) && thinking(s) && STOP_KINDS.includes(s.kind || 'claude') && !turnOver(s, read);
export const stopPress = (s, now = Date.now()) => ({ at: now, turn: turnKey(s), no: null });
// 누른 것과 세션 → 단추 모양 { k: ready | busy | slow | no, why }. 누른 뒤 새 턴이 시작됐으면 누르지 않은 것과 같다
export function stopView(press, s, now = Date.now()) {
  if (!press || press.turn !== turnKey(s)) return { k: 'ready' };
  if (press.no) return { k: 'no', why: press.no };
  return { k: now - press.at < STOP_SLOW_MS ? 'busy' : 'slow' };
}
export const isAsking = (s) => !!s && (s.state === 'waiting' || s.state === 'trust_wait');

// 휴대폰은 기기마다 하나(기본 터미널)
export const PHONE_FACE_KEY = 'mt.mobileFace';
export const readPhoneFace = (st) => { try { return st && st.getItem(PHONE_FACE_KEY) === 'read' ? 'read' : 'term'; } catch { return 'term'; } };
export const savePhoneFace = (st, v) => { try { st.setItem(PHONE_FACE_KEY, v === 'read' ? 'read' : 'term'); } catch { /* 저장 못 해도 이번에는 바뀐다 */ } };

// ---------- 도구 줄 ----------
const KIND = { Read: 'read', NotebookRead: 'read', Edit: 'edit', MultiEdit: 'edit', Write: 'edit', NotebookEdit: 'edit', Bash: 'run', PowerShell: 'run', REPL: 'run', Grep: 'search', Glob: 'search', LS: 'search', ToolSearch: 'search', WebFetch: 'web', WebSearch: 'web', Agent: 'agent', Task: 'agent' };
// 도구 줄에 세지 않는 것: 할 일 목록(아래 줄의 단계 표시), 기다리기, 묻는 창(아래 줄)
const HIDDEN = /^(TaskCreate|TaskUpdate|TaskList|TaskGet|TodoWrite|Poll|AskUserQuestion|ExitPlanMode|EnterPlanMode|searchTools|describeTool)$/;
export const TOOL_KINDS = ['read', 'edit', 'run', 'search', 'web', 'agent', 'other'];
export const toolKind = (name) => KIND[name] || (HIDDEN.test(name || '') ? null : 'other');
export const baseName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
const fileOf = (c) => { const i = c.input || {}; return i.file_path || i.notebook_path || ''; };
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// 호출 하나 → 펼친 목록의 줄 { kind, name, full, bad, wait }
export function callRow(c) {
  const kind = toolKind(c.tool);
  const i = c.input || {};
  let full = '', name = '';
  if (kind === 'read' || kind === 'edit') { full = fileOf(c); name = baseName(full); }
  else if (kind === 'run') { full = i.command || i.code || i.description || ''; name = oneLine(full); }
  else if (kind === 'other') { const g = toolGist(c.tool, i); full = g ? `${c.tool}: ${g}` : c.tool; name = full; }
  else { full = c.gist || toolGist(c.tool, i); name = oneLine(full); }
  return { id: c.id, kind, name: name || c.tool, full: full || c.tool, bad: !!(c.result && c.result.isError), wait: !c.result };
}
// 도구 묶음 → { counts: [[종류, 수]], bad, rows } | null(셀 것이 없다). 파일은 같은 것을 한 번만 센다
export function toolLine(calls) {
  // REPL 안에서 돈 도구가 뒤에 따로 적혔으면 REPL 자체는 세지 않는다(실패했으면 남긴다)
  const list = (calls || []).filter((c) => toolKind(c.tool));
  const rows = list.filter((c, i) => c.tool !== 'REPL' || (c.result && c.result.isError) || !list[i + 1] || list[i + 1].tool === 'REPL').map(callRow);
  if (!rows.length) return null;
  const n = new Map(); const files = new Set();
  for (const r of rows) {
    if (r.kind === 'read' || r.kind === 'edit') { const k = r.kind + '|' + r.full; if (files.has(k)) continue; files.add(k); }
    n.set(r.kind, (n.get(r.kind) || 0) + 1);
  }
  return { counts: TOOL_KINDS.filter((k) => n.has(k)).map((k) => [k, n.get(k)]), bad: rows.filter((r) => r.bad).length, rows };
}

// ---------- 항목 ----------
// did(그 글을 보낸 전달)가 있으면 그것이 열쇠다: 보낸 때 그린 말풍선이 기록에 적힌 뒤에도 같은 것으로 이어진다
export const itemKey = (it) => it.type === 'user' && it.did ? `user:${it.did}` : `${it.type}:${it.seq}:${it.i || 0}${it.type === 'sent' ? ':' + it.id : it.type === 'tools' ? ':' + it.calls[0].id : ''}`;
// 다시 그릴 일이 있는가(메시지를 받을 때마다 항목 객체는 새로 만들어진다)
export function itemSig(it) {
  if (it.type === 'tools') return it.calls.map((c) => `${c.id}${c.result ? (c.result.isError ? '!' : '.') : '?'}`).join('');
  const w = it.who || {};
  return `${w.k || ''}|${w.name || ''}|${it.to || ''}|${String(it.text || it.summary || '').length}${it.st ? `|${it.st}|${it.text}` : ''}`;
}
// 허락을 기다리는 호출은 아직 돌지 않았다: 도구 줄에서 뺀다(아래 줄이 묻고 있다고 알린다)
export function dropAsked(items, s) {
  const last = items[items.length - 1];
  const k = s && s.state === 'waiting' && s.ask ? s.ask.kind : null; // screen: hook이 없는 하네스(Codex·AGY…)의 화면에서 읽은 막힘
  if ((k !== 'permission' && k !== 'screen') || !last || last.type !== 'tools') return items;
  const open = last.calls.filter((c) => !c.result), c = k === 'screen' ? open[open.length - 1] : [...open].reverse().find((x) => x.tool === s.ask.tool) || open.find((x) => x.tool === 'REPL');
  return c ? [...items.slice(0, -1), { ...last, calls: last.calls.filter((x) => x !== c) }] : items;
}
// 보이는 항목만: 셀 것이 없는 도구 묶음은 뺀다
export const visibleItems = (items) => items.filter((it) => it.type !== 'tools' || toolLine(it.calls));
// 보냈지만 아직 기록에 없는 글(session.read의 pend) → 대화 끝에 붙일 항목. 이미 적힌 것(did)과 지금 고치는 칸(editing)에 든 글은 뺀다
const SENT = { queued: 'wait', sending: 'go', sent: 'go', confirmed: 'in', unconfirmed: 'maybe', failed: 'no', cancelled: 'off' };
export function pendItems(pend, msgs, editing = null) {
  if (!pend || !pend.length) return [];
  const have = new Set(); for (const m of msgs || []) if (m.did) have.add(m.did);
  return pend.filter((p) => !have.has(p.id) && SENT[p.st] && (editing == null || oneLine(p.text) !== oneLine(editing))).map((p) => ({ type: 'user', seq: `p${p.id}`, i: 0, text: p.text, who: p.who, did: p.id, st: SENT[p.st], at: p.at, ...(p.cmd ? { cmd: true } : {}) }));
}
// 들어간 명령은 기록에 글로 남지 않는다: 그 뒤에 온 답보다 앞에 둔다. 나머지는 끝에
export function joinPend(items, list, msgs) {
  if (!list.length) return items;
  const out = items.slice();
  for (const p of list) {
    const next = p.cmd && p.st === 'in' ? (msgs || []).find((m) => m.at && m.at > p.at) : null;
    const i = next ? out.findIndex((it) => typeof it.seq === 'number' && it.seq >= next.seq) : -1;
    if (i < 0) out.push(p); else out.splice(i, 0, p);
  }
  return out;
}
// 접을 만큼 긴 글인가
export const isLong = (text, lines = 4, chars = 260) => { const s = String(text || ''); return s.length > chars || s.split('\n').length > lines; };

// ---------- 이어 받기 ----------
export const KEEP_MAX = 1200, KEEP_TO = 800; // 창이 쥐는 메시지 수. 끝을 따라가는 동안만 앞을 버린다(위로 올리면 다시 받는다)
export const emptyRead = () => ({ loaded: false, why: null, rec: null, msgs: [], firstSeq: null, lastSeq: -1, more: false, steps: null, turn: null, now: null, fail: null, info: null, line: null, out: null, subs: null, bgEnded: [], edit: null, pend: [] });
// how: 'tail'(처음·이어 읽기) | 'older'(위로 더). follow: 끝을 보고 있다
export function mergeRead(cur, r, { how = 'tail', follow = true } = {}) {
  if (r && !r.ok && r.why === 'unreadable' && cur && cur.msgs.length) return cur; // 쓰는 중이라 잠깐 못 읽은 것: 받은 것을 그대로 둔다
  if (!r || !r.ok) return { ...emptyRead(), loaded: true, pend: (r && r.pend) || [], why: (r && r.why) || 'unreadable', turn: (r && r.turn) || null, info: (r && r.info) || null };
  if (how === 'older') return r.rec === cur.rec && r.firstSeq < cur.firstSeq ? { ...cur, msgs: r.messages.concat(cur.msgs), firstSeq: r.firstSeq, more: !!r.more } : r.rec === cur.rec ? { ...cur, more: !!r.more } : cur;
  const base = { loaded: true, why: null, rec: r.rec, lastSeq: r.lastSeq, steps: r.steps || null, turn: r.turn || null, now: r.now || null, fail: r.fail || null, info: r.info || null, line: r.line || null, out: r.out || null, subs: r.subs || null, bgEnded: r.bgEnded || [], edit: r.edit ?? null, pend: r.pend || [] };
  if (r.reset || r.rec !== cur.rec || r.firstSeq !== undefined) return { ...base, msgs: r.messages, firstSeq: r.firstSeq ?? null, more: !!r.more };
  const fresh = r.messages.filter((m) => m.seq > cur.lastSeq); // 겹쳐 온 답
  let msgs = fresh.length ? cur.msgs.concat(fresh) : cur.msgs;
  const out = (m) => r.gone.some(([a, b]) => m.seq >= a && m.seq < b); // 앞 메시지로 되돌려 버려진 대화
  if (r.gone && msgs.some(out)) msgs = msgs.filter((m) => !out(m));
  if (r.from != null) { // AGY: 끝 몇 단계는 다시 온 것으로 갈아 끼운다(달라졌을 때만)
    const i = cur.msgs.findIndex((m) => m.seq >= r.from), old = i < 0 ? [] : cur.msgs.slice(i);
    msgs = JSON.stringify(old) === JSON.stringify(r.messages) ? cur.msgs : (i < 0 ? cur.msgs : cur.msgs.slice(0, i)).concat(r.messages);
  }
  let firstSeq = cur.firstSeq ?? (msgs.length ? msgs[0].seq : null), more = cur.more;
  if (follow && msgs.length > KEEP_MAX) {
    let i = msgs.length - KEEP_TO;
    while (i < msgs.length && msgs[i].role !== 'user' && msgs[i].role !== 'assistant') i++;
    while (i > 0 && i < msgs.length && msgs[i - 1].seq === msgs[i].seq) i--;
    if (i > 0 && i < msgs.length) { msgs = msgs.slice(i); firstSeq = msgs[0].seq; more = true; }
  }
  return { ...base, msgs, firstSeq, more };
}

// ---------- 아래 줄 ----------
export function durText(ms, t) {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  if (s < 60) return t('read.sec', { s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('read.min', { m, s: s % 60 });
  return t('read.hour', { h: Math.floor(m / 60), m: m % 60 });
}
// 기다리기만 하는 호출인가: 뒤 일의 끝을 기다리는 도구, 잠자는 명령(sleep, 되풀이하며 보는 것), REPL이 끝나기를 기다리는 Poll(wait: read-view.mjs runningOf)
const WAITS = /^(TaskOutput|BashOutput|AgentOutput|Poll)$/, SLEEPS = /^\s*(?:sleep\b|start-sleep\b|(?:until|while|for)\b[\s\S]*\b(?:start-)?sleep\b)/i;
export const callWaits = (c) => !!c && (!!c.wait || WAITS.test(c.tool || '') || (/^(Bash|PowerShell)$/.test(c.tool || '') && SLEEPS.test((c.input || {}).command || '')));
// 지금 도는 도구 호출의 글. 설명(description)이 있으면 그것, 없으면 도구와 대상. bg: 요약의 background(기다리는 뒤 일의 이름을 찾는다)
export function callNow(c, t, bg = null) {
  const i = c.input || {}, kind = toolKind(c.tool);
  if (callWaits(c)) {
    const id = i.task_id || i.bash_id || i.shell_id, x = id && bg && (bg.items || []).find((y) => y.id === id), f = oneLine((x && x.label) || i.description || (kind === 'run' && i.command) || '');
    return f ? t('read.nowWait', { f }) : t('read.nowWaitBg');
  }
  if (kind === 'read') return t('read.nowRead', { f: baseName(fileOf(c)) || c.tool });
  if (kind === 'edit') return t('read.nowEdit', { f: baseName(fileOf(c)) || c.tool });
  if (kind === 'agent' && i.description) return oneLine(i.description);
  if (kind === 'run') return t('read.nowRun', { f: oneLine(i.description || i.command || i.code) || c.tool });
  if (kind === 'agent') return t('read.nowAgent');
  if (kind === 'search') return t('read.nowSearch', { f: i.pattern || i.query || c.gist || c.tool });
  if (kind === 'web') return t('read.nowWeb', { f: i.query || i.url || c.gist || c.tool });
  return kind ? t('read.nowTool', { f: c.tool }) : t('read.thinking');
}
export function askText(s, t) {
  if (s.state === 'trust_wait') return t('read.askTrust');
  const a = s.ask || {};
  if (a.kind === 'permission') {
    const k = toolKind(a.tool);
    return k === 'run' ? t('read.askRun') : k === 'edit' ? t('read.askEdit') : t('read.askTool', { tool: a.tool || '' });
  }
  const q = oneLine((Array.isArray(a.questions) && a.questions[0] && a.questions[0].question) || (a.kind === 'question' ? a.question || (s.line && s.line.text) : ''));
  if (q) return q;
  return a.kind === 'plan' ? t('read.askPlan') : t('read.askOther');
}
const errorText = (s, extra) => oneLine(extra || (s.error && (typeof s.error === 'string' ? s.error : s.error.message)) || (s.line && s.line.kind === 'error' && s.line.text) || '');
// 세션과 항목 → { k, text, ms(보일 시간), steps, act: 'terminal' | null }
//   k: work | done | idle | ask | err | sleep | end. 끝난 턴의 시간은 걸린 시간, 도는 턴은 지금까지
export function nowRow(s, { items = [], steps = null, turn = null, running = null, error = null, fail = null, now = Date.now() } = {}, t) {
  const tn = s.turn || turn || {};
  const start = tn.startedAt || s.turnAt || null;
  if (s.state === 'sleeping') return s.waking ? { k: 'work', text: t('read.waking') } : { k: 'sleep', text: t('read.sleeping') };
  if (s.state === 'waiting' || s.state === 'trust_wait') return { k: 'ask', text: askText(s, t), act: s.billing === 'sdk' ? null : 'terminal' };
  if (s.state === 'error') return { k: 'err', text: errorText(s, error) || t('read.error') };
  if (s.state === 'exited') return { k: 'end', text: t('read.exited') };
  if (s.state === 'starting') return { k: 'work', text: t('read.starting') };
  if (thinking(s)) {
    const last = items[items.length - 1];
    const open = running || !last || last.type !== 'tools' ? running : [...last.calls].reverse().find((c) => !c.result); // running: hook이 알려 준 지금 도는 도구
    const packing = s.estimate === 'compacting'; // 정말 압축을 기다릴 때만 온다(state.mjs trackTools)
    const text = packing ? t('read.compacting') : open ? callNow(open, t, s.background) : t('read.thinking');
    const own = !packing && open && open.at && (callWaits(open) || toolKind(open.tool) === 'run') ? open.at : null; // 명령과 기다리기는 그것이 시작한 때부터
    return { k: 'work', text, ms: own ? Math.max(0, now - own) : start && !(tn.endedAt && tn.endedAt >= start) ? now - start : null, steps }; // 새 턴의 시작을 아직 못 받았으면 앞 턴의 시간을 보이지 않는다
  }
  if (fail) return { k: 'err', text: oneLine(fail) }; // 판은 끝난 턴으로 알지만 기록에는 오류로 끝났다(Codex)
  const has = (x) => !!(x && x.n), bg = resting(s) || has(s.sdkFace && s.sdkFace.bg) || has(s.background);
  const ms = start && tn.endedAt && tn.endedAt >= start ? tn.endedAt - start : null;
  if (bg) return { k: 'done', text: t('read.done'), ms, bg: true }; // 도는 뒤 일은 아래 덩어리가 보인다
  return tn.endedAt || (items.length && s.lastAnswerAt) ? { k: 'done', text: t('read.done'), ms } : { k: 'idle', text: t('read.idle') };
}
// 단계 표시 칸들('d' 끝남, 'n' 지금, '' 남음). 열을 넘으면 열 칸으로 줄이고 수를 함께 보인다
export function stepMarks(steps, max = 10) {
  if (!steps || !steps.total) return null;
  const n = Math.min(steps.total, max), k = steps.total / n;
  const done = Math.min(n - 1, Math.floor(steps.done / k));
  return { marks: Array.from({ length: n }, (_, i) => (i < done ? 'd' : i === done ? 'n' : '')), label: `${steps.done}/${steps.total}`, many: steps.total > max };
}

// 끝을 보고 있는가: left는 끝까지 남은 스크롤, room은 대화 끝 아래 빈 자리의 높이. 빈 자리 안에서만 올렸으면(마지막 글이 다 보이면) 끝으로 친다
export const atEnd = (left, room = 0) => left < Math.max(40, room + 1);

// ---------- 서브에이전트 줄(상태 칸 위) ----------
export const SUB_ROWS = 3; // 접었을 때 보이는 줄 수
// 지금 하는 일의 글. 도구 이름과 대상은 대화의 도구 줄(callRow)과 같다. 모르면 ''
export function subNow(now, t) {
  if (!now) return '';
  if (now.k === 'write') return t('read.sub.now.write');
  const r = now.k === 'tool' ? callRow({ tool: now.tool, input: now.input }) : null;
  if (!r || !r.kind) return t('read.sub.now.think'); // 할 일 목록·기다리기는 도구 줄에도 없다
  return r.kind === 'agent' ? t('read.sub.now.agent') : t(`read.sub.now.${r.kind}`, { f: r.name });
}
// session.read의 subs → { head: [글], bad, cut, rows: [{ key, name, state, text, ms }], more, all } | null. 도는 것(시작한 차례)이 먼저, 그다음 늦게 끝난 것부터
export function subStrip(v, t, { now = Date.now(), open = false, max = SUB_ROWS } = {}) {
  if (!v || !v.total || !Array.isArray(v.items) || !v.items.length) return null;
  const live = v.items.filter((x) => x.state === 'running').sort((a, b) => a.startedAt - b.startedAt);
  const rest = v.items.filter((x) => x.state !== 'running').sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
  const list = [...live, ...rest], shown = open ? list : list.slice(0, max);
  const ok = v.total - v.running - (v.failed || 0) - (v.cancelled || 0), head = [v.running ? t('read.sub.running', { n: v.running }) : null, ok > 0 ? t('read.sub.done', { n: ok }) : null].filter(Boolean);
  const bad = v.failed ? t('read.sub.failed', { n: v.failed }) : null, cut = v.cancelled ? t('read.sub.cancelled', { n: v.cancelled }) : null; // 취소는 사람이 한 일이라 붉게 보이지 않는다
  const rows = shown.map((x, i) => { const run = x.state === 'running', end = run ? now : x.endedAt; return { key: `${x.startedAt}|${x.name}|${shown.slice(0, i).filter((y) => y.startedAt === x.startedAt && y.name === x.name).length}`, name: x.name, state: x.state, text: run ? subNow(x.now, t) : t(`read.sub.state.${x.state}`), ms: x.startedAt && end ? Math.max(0, end - x.startedAt) : null }; });
  return { head, bad, cut, rows, more: v.total - rows.length, all: v.total, one: v.total === 1 };
}
