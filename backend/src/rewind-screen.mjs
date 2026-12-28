// Claude Code의 되돌아가기 화면 읽기(2.1.358 실측). 순수 함수. 고쳐 다시 보내기(take-back.mjs)가 키를 누르기 전마다 본다.
// - 목록: "Restore the code and/or conversation to the point before…" 아래 메시지마다 첫 줄(길면 "…")과 바뀐 파일 줄, 끝은 "(current)", 맨 아래 "… esc to cancel". 고른 줄 앞에 "❯ "
// - 동작: "Restore to the point before you sent this message:" 아래 "│ 글"과 "(4s ago)", 번호 붙은 동작, 맨 아래 "enter to confirm · esc to go back"
// - 동작의 번호는 바뀐 파일이 있느냐에 따라 달라진다(대화만 되돌리기가 1번이거나 2번). 번호는 늘 온 이름으로 찾고, 모르는 이름이 하나라도 있으면 읽지 못한 것으로 본다(null)
// - 좁은 터미널에서는 머리와 안내가 꺾인다: 머리는 빈칸을 뺀 글로 찾는다
const bare = (s) => String(s ?? '').replace(/\s+/g, '');
const RULE = /^\s*▔{10,}\s*$/;
export const RESTORE = 'Restore conversation';
const ACTIONS = ['Restore code and conversation', RESTORE, 'Restore code', 'Summarize from here', 'Summarize up to here', 'Never mind'];

// 맨 아래 되돌아가기 판(윗줄 ▔ 아래, 제목 Rewind) → 줄들 | null
function panel(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const top = lines.findLastIndex((l) => RULE.test(l));
  if (top < 0) return null;
  const body = lines.slice(top + 1), i = body.findIndex((l) => l.trim());
  return i >= 0 && body[i].trim() === 'Rewind' ? body.slice(i + 1) : null;
}
const footed = (p, re) => re.test(p.filter((l) => l.trim()).slice(-2).join(' '));
// 머리 글(꺾일 수 있다)이 끝나는 줄 다음 자리 | -1
function afterHead(p, head) {
  let got = ''; const want = bare(head);
  for (let i = 0; i < p.length; i++) { got += bare(p[i]); if (got === want) return i + 1; if (got && !want.startsWith(got)) return -1; }
  return -1;
}
// → [{ text(첫 줄, "…" 있으면 뗀 것), cut, on, current }] | null
export function rewindList(text) {
  const p = panel(text); if (!p || !footed(p, /esc to cancel\s*$/)) return null;
  const at = afterHead(p, 'Restore the code and/or conversation to the point before…'); if (at < 0) return null;
  const end = p.findLastIndex((l) => /esc to cancel\s*$/.test(l)), rows = []; let open = false;
  for (const l of p.slice(at, end)) {
    if (!l.trim()) { open = false; continue; }
    if (open) continue; // 바뀐 파일 줄
    const m = /^ {2}(❯ | {2})(\S.*)$/.exec(l); if (!m) continue;
    open = true; const t = m[2], cut = /…$/.test(t);
    rows.push({ text: cut ? t.slice(0, -1) : t, cut, on: m[1] === '❯ ', current: t === '(current)' });
  }
  return rows.length && rows.filter((r) => r.on).length === 1 ? rows : null;
}
// → { quote, actions: { 이름: 번호 } } | null
export function rewindActions(text) {
  const p = panel(text); if (!p || !footed(p, /esc to go back\s*$/)) return null;
  const at = afterHead(p, 'Restore to the point before you sent this message:'); if (at < 0) return null;
  const q = p.slice(at).filter((l) => /^\s*│/.test(l)).map((l) => l.replace(/^\s*│\s?/, ''));
  if (q.length && /^\(.+\)$/.test(q[q.length - 1])) q.pop(); // (4s ago)
  const actions = {}; let n = 0;
  for (const l of p) {
    const m = /^\s*(?:❯\s*)?(\d+)\.\s+(\S.*)$/.exec(l); if (!m || /^\s*│/.test(l)) continue;
    if (Number(m[1]) !== ++n || !ACTIONS.includes(m[2]) || actions[m[2]]) return null;
    actions[m[2]] = n;
  }
  return n && q.length ? { quote: q.join('\n'), actions } : null;
}
// 되돌아가기 화면(어느 쪽이든)이 떠 있는가. Esc로 나갈 때만 쓴다: 읽지 못한 꼴도 제목과 안내로 안다
export const rewindPage = (text) => { const p = panel(text); return !p ? null : footed(p, /esc to cancel\s*$/) ? 'list' : footed(p, /esc to go back\s*$/) ? 'act' : null; };
export const rewindOpen = (text) => !!rewindPage(text);
// 화면에 보인 글이 이 메시지인가. 목록은 첫 줄(잘리면 앞부분), 동작 화면은 앞 몇 줄이다. 화면은 빈칸을 바꾸므로 빼고 견준다
export function rowIs(row, text) {
  if (!row || row.current) return false;
  const a = bare(row.text), b = bare(text);
  return !!a && (row.cut ? b.startsWith(a) : a === b);
}
export function quoteIs(quote, text) {
  const cut = /…\s*$/.test(quote), a = bare(cut ? quote.replace(/…\s*$/, '') : quote), b = bare(text);
  return !!a && (cut ? b.startsWith(a) : a === b);
}
// 목록과 기록을 아래에서부터 맞춰 본다: 거두려는 글(texts[0])이 목록에 있는가 → 'there' | 'gone'(이미 대화에서 빠졌다) | null(모른다)
// 기록에는 되돌리기만 한 것이 남지 않아, 이미 빠진 글이 기록에서는 끝 글로 보인다. 그래서 끝 줄만 보지 않고 그 앞의 다른 글 하나까지 차례로 맞아야 한다
// texts: 그 글부터 거꾸로, 비슷한 글(nearText)이 이어지는 동안과 그 앞의 다른 글 하나. null은 목록에 있는지 없는지 모르는 줄(명령, 하네스가 넣은 줄), CUT은 압축 경계(목록이 여기서 끝날 수 있다)
// end: 'other'(다른 글까지 봤다) | 'start'(대화의 처음까지) | 'open'(더 앞은 모른다)
export const CUT = Symbol('compact');
export const nearText = (a, b) => { const h = (t) => bare(String(t ?? '').trim().split('\n')[0]).slice(0, 12); return h(a) === h(b); };
export function rewindVerdict(list, { texts, end }) {
  if (end === 'open') return null;
  const rows = list.filter((r) => !r.current).reverse(), old = texts[0];
  const fits = (t, i = 0, j = 0) => {
    if (j === t.length) return end !== 'start' || i === rows.length;
    if (t[j] === CUT && i === rows.length) return true;
    if (t[j] == null || t[j] === CUT) return fits(t, i, j + 1) || (i < rows.length && !rowIs(rows[i], old) && fits(t, i + 1, j + 1));
    return i < rows.length && rowIs(rows[i], t[j]) && fits(t, i + 1, j + 1);
  };
  const there = fits(texts), gone = rows.length > 0 && fits(texts.slice(1));
  return there && !gone ? 'there' : gone && !there ? 'gone' : null;
}
// 입력 칸 아래 줄에 vim 표시가 있는가
export const vimShown = (text) => String(text || '').split('\n').slice(-6).some((l) => /^\s*-- (?:INSERT|NORMAL|VISUAL|VISUAL LINE|REPLACE) --/.test(l));
