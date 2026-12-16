// 대화 기록 읽기(ARCH 5절): ~/.claude/projects/.../<세션 ID>.jsonl을 사용자 지시, AI 답, 도구 사용 목록으로 바꾼다.
// 줄 번호를 seq로 쓴다. afterSeq 뒤의 줄만 돌려줘 이어서 읽을 수 있다. 파일은 읽기만 한다.
import fs from 'node:fs';
import { unwrapPasted, clip } from './text.mjs';


const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((c) => isObj(c) && c.type === 'text').map((c) => c.text).join('\n');
}

// Claude Code 대화 기록 한 줄(JSON 객체) → 메시지들. readMessages와 대화에서 보기(convo-read.mjs)가 함께 쓴다.
// o: { thinking: 생각 블록(role thinking)도, notes: Claude Code가 남긴 표시 줄(거부·중단, 슬래시 명령, 압축 요약)을 user가 아니라 note로 }
export function claudeLineMessages(o, seq, { thinking = false, notes = false } = {}) {
  const out = [];
  if (!isObj(o) || o.isSidechain || o.isMeta) return out; // null이나 객체가 아닌 줄은 건너뛴다(이슈 #1-5)
  const at = o.timestamp ? Date.parse(o.timestamp) : null;
  if (o.type === 'user' && isObj(o.message)) {
    const c = o.message.content;
    const userText = (t) => {
      const text = unwrapPasted(t);
      if (notes && (o.isCompactSummary || isSyntheticUserText(text))) out.push({ seq, at, role: 'note', text: clip(text, 400), ...(o.isCompactSummary ? { compact: true } : {}) });
      else out.push({ seq, at, role: 'user', text });
    };
    if (typeof c === 'string') userText(c);
    else if (Array.isArray(c)) {
      for (const part of c) {
        if (!isObj(part)) continue;
        if (part.type === 'tool_result') out.push({ seq, at, role: 'tool_result', toolUseId: part.tool_use_id, isError: !!part.is_error, text: clip(typeof part.content === 'string' ? part.content : textOf(part.content), 2000) });
        else if (part.type === 'text') userText(part.text);
      }
    }
  } else if (o.type === 'assistant' && isObj(o.message) && Array.isArray(o.message.content)) {
    for (const part of o.message.content) {
      if (!isObj(part)) continue;
      if (part.type === 'text' && part.text) out.push({ seq, at, role: 'assistant', text: part.text });
      else if (part.type === 'tool_use') out.push({ seq, at, role: 'tool_use', tool: part.name, toolUseId: part.id, input: part.input });
      else if (thinking && part.type === 'thinking' && typeof part.thinking === 'string' && part.thinking.trim()) out.push({ seq, at, role: 'thinking', text: part.thinking });
    }
  }
  return out;
}

// 감사 B18: 이어 읽기(afterSeq)가 파일 전체를 다시 읽지 않게, 파일마다 줄 번호 → 바이트 자리 표지(INDEX_EVERY줄마다, 다 쓰인 줄의 시작)를 기억한다.
//   afterSeq 앞의 가장 가까운 표지부터 끝까지만 읽는다. 표지는 읽으면서 늘린다(첫 읽기는 전체).
//   파일 머리(HEAD_BYTES)가 바뀌었거나 파일이 표지보다 짧아졌거나 표지 앞 바이트가 줄바꿈이 아니면(교체·축소) 표지를 버리고 처음부터 읽는다.
//   표지는 다 쓰인 줄(줄바꿈 뒤)에만 두므로 아직 쓰는 중인 마지막 조각은 다음 읽기가 다시 본다
const INDEX_EVERY = 256, INDEX_FILES = 64, HEAD_BYTES = 256;
const indexes = new Map(); // file → { head: Buffer, marks: [{ line, off, lastSeq }] } (marks[0]은 줄 0, 자리 0)
const readAt = (fd, n, pos) => { const buf = Buffer.alloc(n); let got = 0; while (got < n) { const k = fs.readSync(fd, buf, got, n - got, pos + got); if (!k) break; got += k; } return got < n ? buf.subarray(0, got) : buf; };
function indexFor(file, fd, size) {
  let idx = indexes.get(file);
  if (idx) {
    indexes.delete(file);
    const last = idx.marks[idx.marks.length - 1];
    if (size < idx.head.length || size < last.off || !readAt(fd, idx.head.length, 0).equals(idx.head)) idx = null;
  }
  if (!idx) idx = { head: null, marks: [{ line: 0, off: 0, lastSeq: -1 }] };
  if (!idx.head || (idx.head.length < HEAD_BYTES && size > idx.head.length)) idx.head = readAt(fd, Math.min(HEAD_BYTES, size), 0);
  indexes.set(file, idx);
  if (indexes.size > INDEX_FILES) indexes.delete(indexes.keys().next().value);
  return idx;
}
// 시험용: 기억한 표지를 비운다
export function _resetTranscriptIndex() { indexes.clear(); }

export function readMessages(file, { afterSeq = -1, limit = 500 } = {}) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { exists: false, messages: [], lastSeq: -1 }; }
  try {
    const size = fs.fstatSync(fd).size;
    const idx = indexFor(file, fd, size);
    let mark = idx.marks[0];
    if (afterSeq >= 0) for (const mk of idx.marks) { if (mk.line <= afterSeq + 1) mark = mk; else break; }
    if (mark.off > 0 && readAt(fd, 1, mark.off - 1)[0] !== 10) { idx.marks = [idx.marks[0]]; mark = idx.marks[0]; } // 같은 머리로 바뀐 파일
    const buf = readAt(fd, size - mark.off, mark.off);
    const out = [];
    let lastSeq = mark.lastSeq, seq = mark.line, pos = 0;
    for (;;) {
      const nl = buf.indexOf(10, pos);
      const tail = nl < 0; // 줄바꿈으로 끝나지 않은 마지막 조각(파일이 줄바꿈으로 끝나면 빈 조각)
      const line = buf.toString('utf8', pos, tail ? buf.length : nl);
      if (line.trim()) {
        if (seq <= afterSeq) lastSeq = seq; // 이미 본 줄은 다시 파싱하지 않는다
        else {
          let o, ok = true;
          try { o = JSON.parse(line); } catch { ok = false; }
          // 아직 쓰는 중인 마지막 조각은 lastSeq에 넣지 않는다. 다 쓰인 뒤 다음 읽기에서 읽는다(이슈 #1-4)
          if (ok) { lastSeq = seq; for (const m of claudeLineMessages(o, seq)) out.push(m); }
          else if (!tail) lastSeq = seq;
        }
      }
      if (tail) break;
      seq++; pos = nl + 1;
      if (seq % INDEX_EVERY === 0 && seq > idx.marks[idx.marks.length - 1].line) idx.marks.push({ line: seq, off: mark.off + pos, lastSeq });
    }
    return { exists: true, messages: out.slice(-limit), lastSeq };
  } catch { return { exists: false, messages: [], lastSeq: -1 }; } finally { try { fs.closeSync(fd); } catch {} }
}

// 사람이 쓴 지시가 아니라 Claude Code가 대화 기록에 남기는 표시(거부·중단, 슬래시 명령 출력 등). 마지막 지시로 보지 않는다(P3 브리핑)
export const isSyntheticUserText = (t) => /^\s*(\[Request interrupted|\[Tool call interrupted|<(local-command|command-name|command-message|command-args|system-reminder)\b)/.test(String(t || ''));

// C2(백엔드 재시작)에서 놓친 hook을 메운다: 마지막 지시, 마지막 답, 마지막 턴이 끝났는지. E2 브리핑도 쓴다
// 복구·확인용이라 개수 제한 없이 본다(이슈 #1-6). 화면용 제한(session.messages 등)은 그대로다
export function lastExchange(file) {
  const { exists, messages } = readMessages(file, { limit: Infinity });
  if (!exists) return { exists: false };
  let lastUser = null, lastAnswer = null;
  for (const m of messages) {
    if (m.role === 'user' && isSyntheticUserText(m.text)) continue;
    if (m.role === 'user') { lastUser = m; lastAnswer = null; }
    else if (m.role === 'assistant') lastAnswer = m;
  }
  return { exists: true, lastPrompt: lastUser && lastUser.text, lastPromptAt: lastUser && lastUser.at, lastAnswer: lastAnswer && lastAnswer.text, lastAnswerAt: lastAnswer && lastAnswer.at };
}

// 보낸 시각 뒤에 제출된 사용자 지시들(전달 확인 보정용)
export function userPromptsSince(file, sinceMs) {
  const { messages } = readMessages(file, { limit: Infinity });
  return messages.filter((m) => m.role === 'user' && m.at && m.at >= sinceMs - 2000).map((m) => m.text);
}

// P445: Claude Code 셸 명령("!")의 기록 줄. 셸 모드로 돈 명령은 user 줄 "<bash-input>명령</bash-input>"으로 남고(출력은 뒤 줄 <bash-stdout>·<bash-stderr>),
//   UserPromptSubmit hook은 오지 않는다(개발용 판 실측 2026-12-03, 보낸 뒤 0.2~0.5초). 그 줄의 명령(LF, 앞뒤 빈칸 뗌) | null. 순수 함수
export const bashInputOf = (t) => { const m = /^\s*<bash-input>([\s\S]*)<\/bash-input>\s*$/.exec(String(t ?? '')); return m ? m[1].replace(/\r\n?/g, '\n').trim() : null; };
// P445: 기록 파일 끝(tailBytes)에서 sinceMs 뒤에 쓰인 user 줄 가운데 같은 셸 명령(cmd)의 <bash-input>이 있는가. 앞서 같은 명령을 돌린 줄(sinceMs 앞)은 치지 않는다
export function bashInputSeen(file, cmd, sinceMs, { tailBytes = 262144 } = {}) {
  if (!file || cmd == null) return false;
  const want = String(cmd).replace(/\r\n?/g, '\n').trim();
  let text = '';
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, tailBytes);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    text = buf.toString('utf8');
  } catch { return false; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
  for (const line of text.split('\n').reverse()) {
    if (!line.includes('<bash-input>')) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    if (!j || j.type !== 'user' || !j.message) continue;
    const at = Date.parse(j.timestamp || '');
    if (!(at >= sinceMs)) continue;
    const c = j.message.content;
    const t = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && x.type === 'text' ? x.text : '')).join('') : '';
    if (bashInputOf(t) === want) return true;
  }
  return false;
}
