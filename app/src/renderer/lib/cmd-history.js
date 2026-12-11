// 명령줄(CommandBar.jsx)의 ↑/↓ 보낸 글 기록 넘기기. 쉘 기록처럼 움직인다(단위 시험 test/cmd-history-lib.test.mjs).
// - 기록 밖(i=-1)에서 ↓는 아무것도 하지 않는다(쓰던 글을 지우지 않는다)
// - ↑로 처음 기록에 들어갈 때 쓰던 글(빈칸 포함)과 커서 자리를 따로 둔다
// - 기록 안에서 ↓로 맨 아래를 지나면 둔 글과 커서 자리로 돌아간다
// - 불러온 글을 고친 뒤 ↑/↓하면 그 고침은 사라지지만 둔 글은 남는다. 보내거나 글을 직접 비우면 둔 글을 버린다

const MAX = 50;

// list: 보낸 글(새것이 앞), i: 지금 보는 기록 자리(-1 = 기록 밖), draft·caret: ↑로 들어가기 전 쓰던 글과 커서
export const newHistory = () => ({ list: [], i: -1, draft: null, caret: 0 });

// 보낸 글을 기록 맨 앞에 넣고(같은 글은 하나만) 기록 밖으로 나간다
export function historyPush(h, sent) {
  h.list = [sent, ...h.list.filter((x) => x !== sent)].slice(0, MAX);
  h.i = -1;
  h.draft = null;
  h.caret = 0;
}

// 글이 사람 손으로 바뀌었을 때. 기록 안에서 글을 다 비우면 둔 글을 버리고 기록 밖으로 나간다
export function historyCleared(h, text) {
  if (text === '' && h.i >= 0) { h.i = -1; h.draft = null; h.caret = 0; }
}

// dir 'up' | 'down'. 할 일이 없으면 null(키 기본 동작 그대로), 있으면 { text, caret }. caret null = 끝
export function historyStep(h, dir, text, caret) {
  if (!h.list.length) return null;
  if (dir === 'down') {
    if (h.i < 0) return null;
    h.i -= 1;
    if (h.i >= 0) return { text: h.list[h.i], caret: null };
    const back = { text: h.draft ?? '', caret: h.draft == null ? null : Math.min(h.caret, h.draft.length) };
    h.draft = null;
    h.caret = 0;
    return back;
  }
  if (h.i < 0) { h.draft = text; h.caret = Number.isInteger(caret) ? caret : text.length; }
  h.i = Math.min(h.list.length - 1, h.i + 1);
  return { text: h.list[h.i], caret: null };
}
