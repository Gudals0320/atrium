// u480f98: 할 일 카드 → "대화에서 보기". Claude Code·Codex·AGY 대화 기록을 같은 메시지 꼴로 읽고, 카드가 나온 답(닻) 둘레의 창을 잘라 준다.
// 기록은 읽기만 한다(AGY db는 readOnly로 연다). 판 API session.convo(convo-jump.mjs)가 쓴다.
// - 메시지: { seq, at, role: user|assistant|thinking|tool_use|tool_result|note, text?, tool?, toolUseId?, input?, isError?, notice? }
//   (session.messages의 꼴에 thinking·note·notice를 더했다. 창의 lib/sdk-face.js buildItems가 그대로 묶는다)
//   seq: 한 출처 안의 자리. .jsonl(Claude·Codex)은 그 줄이 시작하는 바이트 자리, 눌린 Codex(.jsonl.zst)는 줄 번호, AGY는 steps.idx.
//   한 줄·한 단계에서 나온 메시지는 같은 seq다. 다른 출처끼리는 견주지 않는다.
// - 큰 기록도 통째로 파싱하지 않게 .jsonl은 꼬리부터 덩어리(CHUNK)로 읽고 필요할 때만 앞으로 넓힌다. 출처마다 읽은 범위와 메시지를 담아 두고(LRU),
//   파일이 자라면 늘어난 끝만 더 읽는다. 줄바꿈으로 아직 끝나지 않은 마지막 줄(쓰는 중)은 읽지 않고 다음에 읽는다.
// - 닻(anchorIn): 카드에 저장한 seq가 그 답이면 그것. 아니면 카드 만든 때(at)가 든 턴(사람 글 하나로 시작)의 마지막 AI 답.
//   손 카드(atrium ask·todo)는 턴 가운데 만들어져도 그 턴을 끝낸 답이 닻이 되고(턴이 안 끝났으면 지금까지의 마지막 답), 자동 카드는 봇이 읽은 그 턴 끝 답이다.
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { claudeLineMessages } from './transcript.mjs';
import { pbFields, streamZstLines } from './token-usage-read.mjs';
import { unwrapPasted, clip, isBoardNotice } from './text.mjs';

export const CONVO_KINDS = ['claude', 'codex', 'agy'];
const CHUNK = 1 << 20; // 꼬리부터 읽는 한 덩어리(1 MiB)
const INPUT_MAX = 1500; // 도구 입력의 긴 글은 이만큼만 담는다(쓰기 도구의 파일 내용 등)
const RESULT_MAX = 2000; // 도구 결과(transcript.mjs와 같다)
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// 도구 입력의 긴 글을 줄인다(한 겹 아래까지). 화면은 입력 앞부분만 보인다
export function slimInput(input, n = INPUT_MAX) {
  if (typeof input === 'string') return clip(input, n);
  if (!isObj(input)) return input;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === 'string') out[k] = clip(v, n);
    else if (isObj(v)) { const o = {}; for (const [k2, v2] of Object.entries(v)) o[k2] = typeof v2 === 'string' ? clip(v2, n) : v2; out[k] = o; }
    else out[k] = v;
  }
  return out;
}
const userMsg = (seq, at, t) => { const text = unwrapPasted(String(t ?? '')); return text.trim() ? [{ seq, at, role: 'user', text, ...(isBoardNotice(text) ? { notice: true } : {}) }] : []; };

// ---------- Claude Code ----------
export function claudeMessagesOf(o, seq) {
  const out = claudeLineMessages(o, seq, { thinking: true, notes: true });
  for (const m of out) {
    if (m.role === 'tool_use') m.input = slimInput(m.input);
    else if (m.role === 'user' && isBoardNotice(m.text)) m.notice = true;
  }
  return out;
}

// ---------- Codex(rollout) ----------
// 사람 글·답은 event_msg(item_completed UserMessage·AgentMessage, 옛 판 user_message·agent_message)만 본다.
//   response_item의 user 메시지에는 Codex가 넣은 지시문(AGENTS.md, 환경)이 섞이고, assistant 메시지는 같은 답의 두 번째 꼴이다(codex-convos.mjs).
// 도구는 response_item(function_call·custom_tool_call·local_shell_call과 그 _output, call_id로 짝). item_completed CommandExecution·FileChange는 같은 일의 두 번째 꼴이라 뺀다.
const itemsText = (c) => (Array.isArray(c) ? c.map((x) => (x && typeof x.text === 'string' ? x.text : '')).filter(Boolean).join('\n') : typeof c === 'string' ? c : '');
const jsonOr = (s) => { if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return { arguments: s }; } };
export function codexMessagesOf(o, seq) {
  if (!isObj(o)) return [];
  const at = o.timestamp ? Date.parse(o.timestamp) : null;
  const p = isObj(o.payload) ? o.payload : {};
  if (o.type === 'event_msg') {
    if (p.type === 'item_completed' && isObj(p.item)) {
      const it = p.item;
      if (it.type === 'UserMessage') return userMsg(seq, at, itemsText(it.content));
      if (it.type === 'AgentMessage') { const t = itemsText(it.content); return t.trim() ? [{ seq, at, role: 'assistant', text: t }] : []; }
      if (it.type === 'Reasoning') { const t = (Array.isArray(it.summary_text) ? it.summary_text : []).map(String).join('\n'); return t.trim() ? [{ seq, at, role: 'thinking', text: t }] : []; }
      return [];
    }
    if (p.type === 'user_message' && typeof p.message === 'string') return userMsg(seq, at, p.message);
    if (p.type === 'agent_message' && typeof p.message === 'string' && p.message.trim()) return [{ seq, at, role: 'assistant', text: p.message }];
    if (p.type === 'agent_reasoning' && typeof p.text === 'string' && p.text.trim()) return [{ seq, at, role: 'thinking', text: p.text }];
    return [];
  }
  if (o.type !== 'response_item') return [];
  if (p.type === 'function_call') return [{ seq, at, role: 'tool_use', tool: p.name || 'tool', toolUseId: p.call_id || p.id || null, input: slimInput(jsonOr(p.arguments)) }];
  if (p.type === 'custom_tool_call') return [{ seq, at, role: 'tool_use', tool: p.name || 'tool', toolUseId: p.call_id || p.id || null, input: slimInput({ command: String(p.input ?? '') }) }];
  if (p.type === 'local_shell_call') { const cmd = p.action && Array.isArray(p.action.command) ? p.action.command.join(' ') : ''; return [{ seq, at, role: 'tool_use', tool: 'shell', toolUseId: p.call_id || p.id || null, input: slimInput({ command: cmd }) }]; }
  if (p.type === 'web_search_call') return [{ seq, at, role: 'tool_use', tool: 'web_search', toolUseId: p.id || null, input: { query: (p.action && p.action.query) || '' } }];
  if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output' || p.type === 'local_shell_call_output') {
    const out = p.output;
    const text = typeof out === 'string' ? out : Array.isArray(out) ? itemsText(out) : isObj(out) && typeof out.output === 'string' ? out.output : '';
    return [{ seq, at, role: 'tool_result', toolUseId: p.call_id || null, isError: false, text: clip(text, RESULT_MAX) }];
  }
  return [];
}

// ---------- AGY(conversations/<id>.db, steps 표) ----------
// 2026-12 AGY 1.5.x 실측: step_payload(protobuf) 1 = 단계 종류, 4 = 단계 상태(2 도는 중, 3 끝남, 6 취소, 7 오류), 5 = 단계 머리(5.1 = { 1: 초, 2: 나노초 }, 5.4 = 도구 호출 { 1: 호출 ID, 2: 도구 이름, 3: 인자 JSON }), 31 = 오류(31.2·31.3 오류 글).
//   14 사람 글(19.2), 15 모델 응답(20.1 답 글, 20.3 생각 요약, 20.7 도구 호출들 { 1: 호출 ID, 2: 이름, 3: 인자 JSON }),
//   132 도구 실행(머리 5.4가 호출, 140.2.1이 결과 글, 오류면 4=7·31에 오류 글), 101 판·하위 작업 알림(뺀다). 그 밖의 종류도 뺀다
const pbGet = (fs_, no) => { const x = fs_.find((f) => f[0] === no); return x ? x[1] : undefined; };
const pbAll = (fs_, no) => fs_.filter((f) => f[0] === no).map((f) => f[1]);
const pbSub = (b) => { if (!Buffer.isBuffer(b)) return []; try { return pbFields(b); } catch { return []; } };
const pbStr = (b) => (Buffer.isBuffer(b) ? b.toString('utf8') : typeof b === 'string' ? b : '');
const agyCall = (b) => { const f = pbSub(b); return { id: pbStr(pbGet(f, 1)) || null, name: pbStr(pbGet(f, 2)) || 'tool', args: pbStr(pbGet(f, 3)) }; };
export function agyStepMessages(idx, payload, stepStatus = null) {
  const top = pbSub(Buffer.isBuffer(payload) ? payload : Buffer.from(payload || []));
  if (!top.length) return [];
  const type = pbGet(top, 1);
  const head = pbSub(pbGet(top, 5));
  const tf = pbSub(pbGet(head, 1));
  const sec = pbGet(tf, 1);
  const at = typeof sec === 'number' ? sec * 1000 + Math.floor((Number(pbGet(tf, 2)) || 0) / 1e6) : null;
  const seq = Number(idx);
  if (type === 14) return userMsg(seq, at, pbStr(pbGet(pbSub(pbGet(top, 19)), 2)));
  if (type === 15) {
    const r = pbSub(pbGet(top, 20));
    const out = [];
    const think = pbStr(pbGet(r, 3)); if (think.trim()) out.push({ seq, at, role: 'thinking', text: think });
    const text = pbStr(pbGet(r, 1)); if (text.trim()) out.push({ seq, at, role: 'assistant', text });
    for (const c of pbAll(r, 7).map(agyCall)) out.push({ seq, at, role: 'tool_use', tool: c.name, toolUseId: c.id, input: slimInput(jsonOr(c.args)) });
    return out;
  }
  if (type === 132) {
    const c = agyCall(pbGet(head, 4));
    const st = pbGet(top, 4) ?? stepStatus;
    const err = pbSub(pbGet(top, 31));
    const errText = pbStr(pbGet(err, 2)) || pbStr(pbGet(err, 3));
    const isError = st === 7 || st === 6 || !!errText;
    const res = pbSub(pbGet(pbSub(pbGet(top, 140)), 2));
    const text = pbStr(pbGet(res, 1)) || errText;
    return [{ seq, at, role: 'tool_result', toolUseId: c.id, isError, text: clip(text, RESULT_MAX) }];
  }
  return [];
}

// AGY 대화 DB에서 afterIdx보다 뒤에 새로 쓰인 최신 사용자 글(step_type=14, 판 알림 제외)을 읽는다.
// hook 없는 AGY 터미널 직접 입력 직후에는 아직 DB에 안 쓰였을 수 있으므로 afterIdx로 앞 턴 글을 다시 읽지 않게 막는다.
export function agyLatestUserMsg(file, { afterIdx = -1, sinceAt = 0 } = {}) {
  if (!file) return null;
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const rows = db.prepare('SELECT idx, step_payload FROM steps WHERE idx > ? AND step_type = 14 ORDER BY idx DESC LIMIT 5').all(afterIdx);
    for (const r of rows) {
      const msgs = agyStepMessages(r.idx, r.step_payload);
      for (const m of msgs) {
        if (m.role !== 'user' || m.notice || !String(m.text || '').trim()) continue;
        if (afterIdx < 0 && sinceAt > 0 && m.at != null && m.at < sinceAt) continue;
        return { idx: Number(r.idx), at: m.at ?? null, text: m.text };
      }
    }
    return null;
  } catch { return null; } finally { try { db && db.close(); } catch {} }
}

// ---------- 읽기(출처마다 담아 둠) ----------
const statOf = (f) => { try { return fs.statSync(f); } catch { return null; } };
// 파일 머리(앞 HEAD_BYTES 바이트, 같은 파일인지 보는 표식) | ''
const HEAD_BYTES = 256;
function headOf(f) { let fd = null; try { fd = fs.openSync(f, 'r'); const b = Buffer.alloc(HEAD_BYTES); const n = fs.readSync(fd, b, 0, HEAD_BYTES, 0); return b.subarray(0, n).toString('latin1'); } catch { return ''; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} } }
const parseLine = (buf) => { try { return JSON.parse(buf.toString('utf8')); } catch { return undefined; } };

export class ConvoReader {
  constructor({ max = 8, chunk = CHUNK } = {}) { this.cache = new Map(); this.max = max; this.chunk = chunk; }
  // src: { k: claude|codex|agy, f: 파일 } → 담아 둔 항목(없으면 새로)
  entry(src) {
    const key = `${src.k}:${src.f}`;
    let e = this.cache.get(key);
    if (e) { this.cache.delete(key); this.cache.set(key, e); return e; }
    e = { k: src.k, f: src.f, msgs: [], from: 0, end: 0, complete: false, fresh: true, sig: '' };
    this.cache.set(key, e);
    while (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value);
    return e;
  }
  parser(k) { return k === 'codex' ? codexMessagesOf : claudeMessagesOf; }
  // 파일이 바뀐 만큼 맞춘다 → { exists }
  async sync(e) {
    const st = statOf(e.f);
    if (!st) return { exists: false };
    if (e.k === 'agy') return this.syncAgy(e, st);
    if (/\.zst$/i.test(e.f)) return this.syncZst(e, st);
    // 처음이거나, 줄었거나, 머리가 바뀌었다(같은 이름으로 새로 쓴 파일): 꼬리 덩어리부터 다시. 기록은 늘 뒤에만 붙으니 머리는 그대로여야 한다
    const head = headOf(e.f);
    if (e.fresh || st.size < e.end || (e.head != null && head.slice(0, Math.min(head.length, e.head.length)) !== e.head.slice(0, Math.min(head.length, e.head.length)))) {
      Object.assign(e, { msgs: [], from: st.size, end: st.size, complete: st.size === 0, fresh: false, head });
      e.end = e.from = this.lastLineEnd(e.f, st.size);
      this.back(e);
    }
    if (st.size > e.end) this.forward(e, st.size);
    if (e.head == null || e.head.length < HEAD_BYTES) e.head = head;
    return { exists: true };
  }
  // 파일 끝에서 마지막 줄바꿈 바로 뒤 자리(그 뒤는 쓰는 중인 줄)
  lastLineEnd(file, size) {
    let pos = size;
    const fd = fs.openSync(file, 'r');
    try {
      while (pos > 0) {
        const n = Math.min(this.chunk, pos);
        const buf = Buffer.alloc(n);
        fs.readSync(fd, buf, 0, n, pos - n);
        const i = buf.lastIndexOf(10);
        if (i >= 0) return pos - n + i + 1;
        pos -= n;
      }
      return 0;
    } finally { fs.closeSync(fd); }
  }
  // [start, stop) 바이트의 온전한 줄들 → 메시지들(seq = 줄 시작 바이트)
  linesIn(e, buf, start) {
    const parse = this.parser(e.k);
    const out = [];
    let i = 0;
    while (i < buf.length) {
      let j = buf.indexOf(10, i);
      if (j < 0) j = buf.length;
      if (j > i) { const o = parseLine(buf.subarray(i, j)); if (o !== undefined) for (const m of parse(o, start + i)) out.push(m); }
      i = j + 1;
    }
    return out;
  }
  // 앞으로 한 덩어리 더(맨 앞까지 읽었으면 complete) → 더 읽었나
  back(e) {
    if (e.complete || e.from <= 0) { e.complete = true; return false; }
    const fd = fs.openSync(e.f, 'r');
    try {
      let size = this.chunk;
      for (;;) {
        const start = Math.max(0, e.from - size);
        const buf = Buffer.alloc(e.from - start);
        fs.readSync(fd, buf, 0, buf.length, start);
        let cut = 0;
        if (start > 0) { const i = buf.subarray(0, buf.length - 1).indexOf(10); if (i < 0) { size *= 2; continue; } cut = i + 1; } // 덩어리 끝 바이트는 늘 줄바꿈(from은 줄 시작)이라 빼고 찾는다. 없으면 덩어리보다 긴 줄: 더 크게
        const msgs = this.linesIn(e, buf.subarray(cut), start + cut);
        e.msgs = msgs.concat(e.msgs);
        e.from = start + cut;
        if (e.from <= 0) e.complete = true;
        return true;
      }
    } finally { fs.closeSync(fd); }
  }
  forward(e, size) {
    const fd = fs.openSync(e.f, 'r');
    try {
      const buf = Buffer.alloc(size - e.end);
      fs.readSync(fd, buf, 0, buf.length, e.end);
      const last = buf.lastIndexOf(10);
      if (last < 0) return;
      for (const m of this.linesIn(e, buf.subarray(0, last + 1), e.end)) e.msgs.push(m);
      e.end += last + 1;
    } finally { fs.closeSync(fd); }
  }
  async syncZst(e, st) {
    const sig = `${st.size}/${st.mtimeMs}`;
    if (e.sig === sig) return { exists: true };
    const msgs = []; let n = 0;
    await streamZstLines(e.f, (l) => { const seq = n++; let o; try { o = JSON.parse(l); } catch { return; } for (const m of codexMessagesOf(o, seq)) msgs.push(m); });
    Object.assign(e, { msgs, from: 0, end: n, complete: true, fresh: false, sig });
    return { exists: true };
  }
  syncAgy(e, st) {
    const wal = statOf(e.f + '-wal');
    const sig = `${st.size}/${st.mtimeMs}/${wal ? `${wal.size}/${wal.mtimeMs}` : ''}`;
    if (e.sig === sig && !e.fresh) return { exists: true };
    const db = new DatabaseSync(e.f, { readOnly: true });
    try {
      try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
      const maxRow = db.prepare('SELECT MAX(idx) AS m FROM steps').get();
      const maxIdx = maxRow && maxRow.m != null ? Number(maxRow.m) : -1;
      const prevIdx = e.fresh ? -1 : e.lastIdx ?? -1;
      // AGY /rewind는 steps 표에서 되돌린 지점 이후 행을 삭제한다(maxIdx 감소): 캐시를 잘라내고 창에 알린다.
      // shrunk 시 e.done을 비우므로 이미 readOther로 가공된 이전 메시지에 readOther가 재적용되어 tool_result가 증발하지 않게 처음(0)부터 전체 재읽기한다.
      const shrunk = !e.fresh && maxIdx < prevIdx;
      // 끝의 몇 단계는 쓰는 중에 채워질 수 있어 다시 읽는다
      const from = e.fresh || shrunk ? 0 : Math.max(0, prevIdx - 3);
      const keep = e.fresh || shrunk ? [] : e.msgs.filter((m) => m.seq < from);
      let lastIdx = shrunk ? maxIdx : prevIdx;
      for (const r of db.prepare('SELECT idx, status, step_payload FROM steps WHERE idx >= ? ORDER BY idx').iterate(from)) {
        lastIdx = Math.max(lastIdx, Number(r.idx));
        for (const m of agyStepMessages(r.idx, r.step_payload, r.status)) keep.push(m);
      }
      if (shrunk) {
        const now = Date.now();
        const cut = Math.max(0, maxIdx + 1);
        e.rewoundFrom = e.rewoundAt && now - e.rewoundAt < 10000 ? Math.min(e.rewoundFrom ?? Infinity, cut) : cut;
        e.rewoundAt = now;
        if (e.used) e.used = new Map();
        if (e.done) e.done = new WeakSet();
      }
      Object.assign(e, { msgs: keep, lastIdx, from: 0, complete: true, fresh: false, sig });
    } finally { try { db.close(); } catch {} }
    return { exists: true };
  }
  // 조건이 맞을 때까지(또는 맨 앞까지) 앞으로 넓힌다
  until(e, ok) { while (!e.complete && !ok(e.msgs)) if (!this.back(e)) break; }
}

// ---------- 창 자르기(순수 함수) ----------
const isTurn = (m) => m.role === 'user'; // 턴은 사람 글(판 알림·백그라운드 끝남 알림 포함) 하나로 시작한다
const isAnswer = (m) => m.role === 'assistant' && String(m.text || '').trim();

// 닻 → { i, seq, how: seq|turn|near, closed } | null. closed: 그 턴 뒤에 다음 사람 글이 있다(닻이 더 움직이지 않는다)
export function anchorIn(msgs, { seq = null, at = null } = {}) {
  if (seq != null) {
    let i = -1; for (let k = msgs.length - 1; k >= 0; k--) if (msgs[k].seq === seq && isAnswer(msgs[k])) { i = k; break; }
    if (i >= 0) return { i, seq, how: 'seq', closed: true };
  }
  if (at == null || !msgs.length) return null;
  let k = -1; for (let x = msgs.length - 1; x >= 0; x--) if (msgs[x].at != null && msgs[x].at <= at) { k = x; break; } // 카드는 그 답이 기록에 쓰인 뒤 만든다(앞으로 넉넉히 보면 다음 턴을 집는다)
  if (k >= 0) {
    let s = k; while (s > 0 && !isTurn(msgs[s])) s--;
    let e = k + 1; while (e < msgs.length && !isTurn(msgs[e])) e++;
    for (let x = e - 1; x >= s; x--) if (isAnswer(msgs[x])) return { i: x, seq: msgs[x].seq, how: 'turn', closed: e < msgs.length };
    for (let x = s - 1; x >= 0; x--) if (isAnswer(msgs[x])) return { i: x, seq: msgs[x].seq, how: 'near', closed: true };
  }
  for (let x = Math.max(0, k + 1); x < msgs.length; x++) if (isAnswer(msgs[x])) return { i: x, seq: msgs[x].seq, how: 'near', closed: true };
  return null;
}
// i 앞에서 사람 글 n개를 거슬러 간 자리(턴 시작). 모자라면 -1
export function turnsBack(msgs, i, n) {
  let s = Math.min(i, msgs.length - 1);
  while (s > 0 && !isTurn(msgs[s])) s--; // 지금 턴의 시작
  if (s < 0 || !isTurn(msgs[s])) return -1; // 읽은 앞끝이 턴 가운데다(더 읽어야 안다)
  for (let c = 0; c < n; c++) { let x = s - 1; while (x >= 0 && !isTurn(msgs[x])) x--; if (x < 0) return -1; s = x; }
  return s;
}
// 닻 뒤가 너무 길면 가운데를 줄여 { role: 'gap', n } 한 줄로(앞 keepHead개, 끝 keepTail개는 그대로)
export function cutAfter(list, from, { max = 600, keepHead = 200, keepTail = 300 } = {}) {
  const after = list.length - from;
  if (after <= max) return list;
  const n = after - keepHead - keepTail;
  const head = list.slice(0, from + keepHead);
  return [...head, { role: 'gap', n, seq: head[head.length - 1].seq, at: null }, ...list.slice(list.length - keepTail)];
}
// 닻 뒤의 대화 수(사람 글과 AI 답만 센다)
export const afterCount = (msgs, i) => msgs.slice(i + 1).filter((m) => m.role === 'user' || isAnswer(m)).length;
