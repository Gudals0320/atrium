// 보낸 글과 hook `prompt`를 맞춰 보는 규칙(ARCH 4절 B1 규칙 6, E3).

const WRAP = /\n*<pasted_content id="([0-9a-f]+)">\n([\s\S]*?)\n<\/pasted_content id="\1">\n?/g;

// Claude Code가 4줄 이상이거나 800자를 넘는 붙여넣기를 감싼 `<pasted_content>`를 벗긴다. 대화 보기에도 쓴다.
export function unwrapPasted(s) {
  if (typeof s !== 'string') return s;
  return s.replace(WRAP, (_, _id, inner) => inner);
}

// P416: 판 알림 머리. 판 언어와 상관없이 하나다(2026-12-01 사용자 요청). 옛 머리 "[Atrium 보드]"·"[Atrium 판]"·"[multitask 판]"·"[mtask 보드]"도 판 알림으로 알아본다
export const BOARD_PREFIX = '[Atrium]';
// 머리 한 덩이(새 머리와 옛 머리 모두). 새 글은 BOARD_PREFIX만 쓴다
const HEAD = String.raw`\[(?:atrium|multitask|mtask)(?:\s*(?:보드|판|board))?\]`;
// P153 r13: 판이 세션에 보낸 알림(연결·관계·하위 세션 알림. "[Atrium] …", 옛 머리도)인가.
// 알림은 그 세션의 일이 아니라서 마지막 지시(lastPrompt: 카드의 지금·마지막 일, 미리 보기, 휴대폰 대기 카드, 사이드바 일 줄)가 되지 않는다(그 앞 지시가 남는다).
// 대화 보기·전달 기록에는 그대로 남는다
const BOARD_NOTICE = new RegExp(`^\\s*${HEAD}`, 'i');
// P159: 하위·동료의 첫 요청은 판의 관계 줄("[Atrium] 관계: …", P416 영어 "Relationship:") 한 줄 뒤에 진짜 지시가 온다. 그 줄만 떼면 일이고 알림이 아니다
const RELATION_LINE = new RegExp(`^\\s*${HEAD}\\s*(?:관계|relationship):[^\\n]*(?:\\n|$)`, 'i');
// P180: 머리 묶음의 다음 줄(관계 줄 뒤에 이어지는 판 알림 줄)
const BOARD_LINE = new RegExp(`^[ \\t]*${HEAD}[^\\n]*(?:\\n|$)`, 'i');
// P416: 줄 맨 앞의 판 알림 머리와 뒤 띄어쓰기(새·옛 머리). 머리 떼기는 이것 하나로 한다
export const BOARD_HEAD_AT = new RegExp(`^[ \\t]*${HEAD}[ \\t]?`, 'i');
// 판 알림 줄(머리로 시작하는 줄)과 뒤 빈 줄을 모두 뗀다(전달 본문 앞부분 보기)
export const dropBoardLines = (s) => String(s ?? '').replace(new RegExp(`^[ \\t]*${HEAD}[^\\n]*\\n+`, 'gim'), '');
// 글 맨 앞의 머리 하나를 뗀다
export const dropBoardHead = (s) => String(s ?? '').replace(BOARD_HEAD_AT, '');
// P180: 에이전트가 보낸 글이 판 알림 꼴로 시작하는가(atrium prompt·child --prompt는 이 머리로 시작할 수 없다)
export function startsAsBoardNotice(s) { return typeof s === 'string' && BOARD_NOTICE.test(unwrapPasted(s)); }
// P164 뒤: 뒤 일(뒤 셸·뒤 하위 에이전트)이 끝나면 Claude Code가 `<task-notification>` 글로 새 턴을 연다. 사람·에이전트의 지시가 아니라 알림이다
const HARNESS_NOTICE = /^\s*<task-notification>/;
// 밀린 글을 한 번에 넣은 묶음(delivery.mjs _pack): 머리 한 줄 뒤에 "--- 1/N ---"로 가른 글들. 묶음이 아니면 null
export const packText = (head, texts) => toLF([head, ...texts.map((x, i) => `--- ${i + 1}/${texts.length} ---\n${x}`)].join('\n\n'));
export function packPieces(u) {
  const m = /^\s*\[Atrium\][^\n]*\n\n--- 1\/(\d+) ---\n/.exec(u);
  if (!m) return null;
  const out = []; let rest = u.slice(m[0].length);
  for (let i = 2; i <= Number(m[1]); i++) { const sep = `\n\n--- ${i}/${m[1]} ---\n`; const at = rest.indexOf(sep); if (at < 0) return null; out.push(rest.slice(0, at)); rest = rest.slice(at + sep.length); }
  return [...out, rest];
}
// 지시로 보일 글(묶음이면 그 안의 지시들): 알림이 아니면 그대로(붙여넣기 벗김), 관계 줄 + 지시면 관계 줄만 뗀 나머지, 알림뿐이면 null
export function promptTask(s) {
  if (typeof s !== 'string') return null;
  const u = unwrapPasted(s);
  if (HARNESS_NOTICE.test(u)) return null;
  if (!BOARD_NOTICE.test(u)) return u;
  const pieces = packPieces(u);
  if (pieces) return pieces.map(promptTask).filter(Boolean).join('\n\n') || null;
  const m = u.match(RELATION_LINE);
  if (!m) return null;
  // P180: 일의 첫 요청 머리는 관계 줄 뒤에 판 알림 줄이 더 붙은 묶음이다(일, 약속). 묶음째 떼고 빈 줄 뒤의 할 일만 지시로
  let rest = u.slice(m[0].length);
  for (let n; (n = rest.match(BOARD_LINE)); ) rest = rest.slice(n[0].length);
  rest = rest.replace(/^\s+/, '');
  return rest && !BOARD_NOTICE.test(rest) ? rest : null;
}
export function isBoardNotice(s) { return typeof s === 'string' && promptTask(s) === null; }

// 판이 보내기 전에 글을 맞춘다: 줄바꿈을 LF로(B1 규칙 5)
export function toLF(s) { return String(s).replace(/\r\n?/g, '\n'); }

function norm(s) { return toLF(s).replace(/\t/g, '    ').trim(); }

// 보낸 글(sent)이 hook의 prompt로 제출된 것인가
export function promptMatches(sent, hookPrompt) {
  if (typeof hookPrompt !== 'string') return false;
  return norm(sent) === norm(unwrapPasted(hookPrompt));
}

// "@a @b 내용" → { targets: ['a','b'], text: '내용' }
export function parseTargets(line) {
  const m = String(line).match(/^\s*((?:@[^\s@]+\s*)+)([\s\S]*)$/);
  if (!m) return { targets: [], text: String(line) };
  return { targets: m[1].trim().split(/\s+/).map((t) => t.slice(1)), text: m[2].replace(/^\s/, '') };
}

export function clip(s, n = 200) { if (typeof s !== 'string') return s; return s.length > n ? s.slice(0, n) + '…' : s; }
