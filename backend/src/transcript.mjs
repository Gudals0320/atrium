// 대화 기록 읽기(ARCH 5절): ~/.claude/projects/.../<세션 ID>.jsonl을 사용자 지시, AI 답, 도구 사용 목록으로 바꾼다.
// 줄 번호를 seq로 쓴다. afterSeq 뒤의 줄만 돌려줘 이어서 읽을 수 있다. 파일은 읽기만 한다.
import fs from 'node:fs';
import { unwrapPasted, clip } from './text.mjs';

function readLines(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n'); } catch { return null; }
}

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

export function readMessages(file, { afterSeq = -1, limit = 500 } = {}) {
  const lines = readLines(file);
  if (!lines) return { exists: false, messages: [], lastSeq: -1 };
  const out = [];
  let lastSeq = -1;
  const tail = lines.length - 1; // 줄바꿈으로 끝나지 않은 마지막 조각(파일이 줄바꿈으로 끝나면 빈 문자열)
  lines.forEach((line, seq) => {
    if (!line.trim()) return;
    if (seq <= afterSeq) { lastSeq = seq; return; } // 이미 본 줄은 다시 파싱하지 않는다
    let o; try { o = JSON.parse(line); } catch {
      // 아직 쓰는 중인 마지막 조각은 lastSeq에 넣지 않는다. 다 쓰인 뒤 다음 읽기에서 읽는다(이슈 #1-4)
      if (seq !== tail) lastSeq = seq;
      return;
    }
    lastSeq = seq;
    for (const m of claudeLineMessages(o, seq)) out.push(m);
  });
  return { exists: true, messages: out.slice(-limit), lastSeq };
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
