// Claude Code의 되돌아가기 화면 읽기(2.1.358 실측). 순수 함수. 고쳐 다시 보내기(take-back.mjs)가 키를 누르기 전마다 본다.
// - 목록: "Restore the code and/or conversation to the point before…" 아래 메시지마다 첫 줄(길면 "…")과 바뀐 파일 줄, 끝은 "(current)", 맨 아래 "… esc to cancel". 고른 줄 앞에 "❯ "
// - 동작: "Restore to the point before you sent this message:" 아래 "│ 글"과 "(4s ago)", 번호 붙은 동작, 맨 아래 "enter to confirm · esc to go back"
// - 동작의 번호는 바뀐 파일이 있느냐에 따라 달라진다(대화만 되돌리기가 1번이거나 2번). 번호는 늘 온 이름으로 찾고, 모르는 이름이 하나라도 있으면 읽지 못한 것으로 본다(null)
// - 좁은 터미널에서는 머리와 안내가 꺾인다: 빈칸을 뺀 글로 찾는다
// - 낮은 터미널에서는 목록이 몇 줄만 보이고 위아래에 "↑ 8 more"·"↓ 1 more"가 붙는다. 더 낮으면(45칸에서 13줄 아래) 고른 줄 하나만 보이고 그 표시도 없다: 몇 번째 줄인지 화면으로는 모른다
// - 동작 화면이 넘치면 제목·머리·인용이 위로, 동작과 안내가 아래로 잘리고 첫 줄·끝 줄의 오른쪽 끝에 ↑·↓가 붙는다. 고른 동작은 늘 보인다
const bare = (s) => String(s ?? '').replace(/\s+/g, '');
const RULE = /^\s*▔{10,}\s*$/;
export const RESTORE = 'Restore conversation', BOTH = 'Restore code and conversation';
const ACTIONS = [BOTH, RESTORE, 'Restore code', 'Summarize from here', 'Summarize up to here', 'Never mind'];

const LIST_HEAD = 'Restore the code and/or conversation to the point before…', ACT_HEAD = 'Restore to the point before you sent this message:';
const NOTE = '⚠ Restored files go back whole, losing later changes by anyone. Bash changes to other files are not undone.';
const SAID = bare(`${ACT_HEAD}|The conversation goes back to before this message.|The conversation will be unchanged.|The code will be unchanged.|The code will be restored|Messages after this point will be summarized.|Earlier messages will be summarized. This message and later ones stay as they are.|${NOTE}`); // 동작 화면에 나오는 글. 굴러가 일부만 보일 때 알아본다
const LIST_FOOT = /^(?:↑\/↓tonavigate·)?entertocontinue·esctocancel$/, ACT_FOOT = /^entertoconfirm·esctogoback$/;
// 맨 아래 되돌아가기 판(윗줄 ▔ 아래, 입력 칸 없음) → { lines(제목 뒤), title, up, down(오른쪽 끝에 붙은 잘림 표시) } | null
function panel(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const top = lines.findLastIndex((l) => RULE.test(l)); if (top < 0) return null;
  const body = lines.slice(top + 1); if (!body.length || body.some((l) => /^─{10,}/.test(l))) return null; // 입력 칸의 줄은 첫 칸에서 시작한다(목록의 글은 들여 쓴다)
  const n = body.length - 1, up = /(?:^|\s)↑$/.test(body[0]), down = /\s↓$/.test(body[n]);
  if (up) body[0] = body[0].replace(/\s*↑$/, ''); if (down) body[n] = body[n].replace(/\s+↓$/, '');
  const i = body.findIndex((l) => l.trim()), title = i >= 0 && body[i].trim() === 'Rewind';
  return { lines: title ? body.slice(i + 1) : body, title, up, down };
}
// 안내 줄(셋까지 꺾인다)이 시작하는 자리 | -1
function footAt(lines, re) {
  let got = '';
  for (let i = lines.length - 1, n = 0; i >= 0 && n < 3; i--) { if (!lines[i].trim()) continue; n++; got = bare(lines[i]) + got; if (re.test(got)) return i; }
  return -1;
}
// 머리 글(꺾일 수 있다)이 끝나는 줄 다음 자리 | -1. part: 판이 낮아 앞부분만 보여도 된다
function afterHead(lines, head, part = false) {
  let got = ''; const want = bare(head);
  for (let i = 0; i < lines.length; i++) { got += bare(lines[i]); if (got === want) return i + 1; if (got && !want.startsWith(got)) return -1; }
  return part && got ? lines.length : -1;
}
// → { rows: [{ text(첫 줄, "…" 있으면 뗀 것), cut, on, current }], above, below(가려진 줄의 수. 모르면 null) } | null
export function rewindList(text) {
  const p = panel(text); if (!p || !p.title) return null;
  const at = afterHead(p.lines, LIST_HEAD); if (at < 0) return null;
  const foot = footAt(p.lines, LIST_FOOT), body = p.lines.slice(at, foot < 0 ? undefined : foot);
  while (body.length && !body[0].trim()) body.shift(); while (body.length && !body[body.length - 1].trim()) body.pop();
  const more = (l, c) => { const m = new RegExp(`^ {4}${c} (\\d+) more$`).exec(l || ''); return m ? Number(m[1]) : null; };
  const up = more(body[0], '↑'), down = body.length > 1 ? more(body[body.length - 1], '↓') : null;
  if (up != null) body.shift(); if (down != null) body.pop();
  // 줄 하나 = 글 한 줄 + 바뀐 파일 줄(좁으면 둘로 꺾인다). 아주 좁으면 사이의 빈 줄이 없어 어디서 갈리는지 모른다 → 읽지 못한 것
  const packs = []; let open = null;
  for (const l of body) { if (!l.trim()) { open = null; continue; } if (!open || l.startsWith('  ❯ ')) packs.push((open = [])); open.push(l); }
  const rows = [];
  for (const [i, k] of packs.entries()) {
    const m = /^ {2}(❯ | {2})(\S.*)$/.exec(k[0]); if (!m || k.length > 3) return null;
    const t = m[2], cut = /…$/.test(t), current = t === '(current)' && k.length === 1 && i === packs.length - 1 && down == null;
    rows.push({ text: cut ? t.slice(0, -1) : t, cut, on: m[1] === '❯ ', current });
  }
  if (rows.filter((r) => r.on).length !== 1) return null;
  const n = rows.length, last = rows[n - 1].current;
  if (n > 1 && (foot < 0 || (down == null && !last))) return null; // 아래가 잘렸는데 몇 줄인지 모른다
  return { rows, above: up ?? (n > 1 || down != null ? 0 : null), below: down ?? (last ? 0 : null) };
}
// 동작 화면의 인용. 머리부터 보낸 때 "(4s ago)"까지 다 보일 때만 → 글 | null. 낮은 화면에서는 PageUp으로 위를 보면 읽힌다
function quoteOf(p) {
  const at = p.lines.findIndex((l) => /^\s*│/.test(l)), q = p.lines.slice(Math.max(0, at)).filter((l) => /^\s*│/.test(l)).map((l) => l.replace(/^\s*│\s?/, ''));
  return at > 0 && q.length > 1 && /message:$/.test(p.lines.slice(0, at).filter((l) => l.trim()).pop() || '') && /^\(.+\)$/.test(q.pop()) ? q.join('\n') : null;
}
export const rewindQuote = (text) => { const p = panel(text); return p && rewindPage(text) === 'act' && (!p.title || afterHead(p.lines, ACT_HEAD) >= 0) ? quoteOf(p) : null; };
// → { quote(다 보일 때만, 아니면 null), actions: { 이름: 번호 }(보이는 것), on(고른 이름 | null), all(동작이 다 보인다) } | null
export function rewindActions(text) {
  const p = panel(text); if (!p || (!p.title && !p.up)) return null;
  if (p.title && afterHead(p.lines, ACT_HEAD) < 0) return null;
  const foot = footAt(p.lines, ACT_FOOT), OPT = /^\s*(?:([❯↑↓])\s*)?(\d+)\.\s+(\S.*)$/;
  const q1 = p.lines.findLastIndex((l) => /^\s*│/.test(l)), opts = []; let tail = '', open = null;
  for (const l of p.lines.slice(q1 + 1, foot < 0 ? undefined : foot)) {
    const m = OPT.exec(l);
    if (m) opts.push((open = { mark: m[1], no: Number(m[2]), name: m[3] })); else if (!l.trim()) open = null; else if (open) open.name += ' ' + l.trim(); else tail = opts.length ? tail + bare(l) : ''; // 좁으면 이름이 꺾인다
  }
  if (foot < 0 && !bare(NOTE).startsWith(tail)) return null; // 안내가 잘렸으면 동작 줄이나 경고에서 끝난다
  const actions = {}; let n = null, on = null; const first = opts.length ? opts[0].no : 0;
  for (const o of opts) {
    if (n != null && o.no !== n + 1) return null; n = o.no;
    const sum = /^Summarize (?:from|up to)\s{2,}/.test(o.name), name = sum ? 'Summarize' : ACTIONS.find((x) => bare(x) === bare(o.name)); // 요약을 고르면 글 칸이 붙어 이름이 잘린다
    if (!name || actions[name]) return null;
    if (!sum) actions[name] = o.no; if (o.mark === '❯') on = name;
  }
  if (n == null || !on || (first !== 1 && !p.up && foot >= 0 && !p.lines.some((l) => /^\s*↑\s*\d+\./.test(l)))) return null;
  return { quote: quoteOf(p), actions, on, all: first === 1 && !!actions['Never mind'] };
}
// 되돌아가기 화면(어느 쪽이든)이 떠 있는가. Esc로 나갈 때 쓴다: 읽지 못한 꼴과 낮아서 잘린 꼴도 안다
export const rewindPage = (text) => {
  const p = panel(text); if (!p) return null;
  if (p.title && !p.lines.some((l) => l.trim())) return 'list'; // 제목만 그려졌다
  if (p.title && (footAt(p.lines, LIST_FOOT) >= 0 || afterHead(p.lines, LIST_HEAD, true) >= 0)) return 'list';
  if (p.title && (footAt(p.lines, ACT_FOOT) >= 0 || afterHead(p.lines, ACT_HEAD, true) >= 0)) return 'act';
  if (p.title) return null;
  // 제목이 위로 잘렸다: 동작 줄이 보이거나, 굴러가 중간만 보인다(잘림 표시와 아는 글)
  const known = (l) => /^\s*│/.test(l) || (bare(l).length >= 6 && SAID.includes(bare(l)));
  return p.lines.some((l) => /^\s*(?:[❯↑↓]\s*)?\d+\.\s+(?:Restore c|Summarize |Never mind)/.test(l)) || ((p.up || p.down) && p.lines.some(known)) ? 'act' : null;
};
export const rewindOpen = (text) => !!rewindPage(text);
// 화면이 낮거나 좁아서 못 읽는가(다른 화면이라서가 아니라)
export const rewindSmall = (text) => { const p = panel(text); return !!p && !!rewindPage(text) && (p.up || p.down || (footAt(p.lines, LIST_FOOT) < 0 && footAt(p.lines, ACT_FOOT) < 0) || p.lines.some((l) => /^ {4}[↑↓] \d+ more$/.test(l))); };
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
// 목록과 기록을 아래에서부터 맞춰 본다: 거두려는 글(texts[at])이 목록의 몇째 줄인가 → { i } | 'gone'(이미 대화에서 빠졌다) | 'cut'(목록이 압축 경계에서 끝나 그 글이 없다) | 'more'(목록의 위를 더 읽어야 안다) | null(모른다)
// 기록에는 되돌리기만 한 것이 남지 않아, 이미 빠진 글이 기록에서는 끝 글로 보인다. 그래서 끝 글 몇 개가 빠졌을지(k)를 모두 견줘, 읽은 줄 전부와 맞는 답이 하나만 남을 때까지 위로 더 읽는다
// 답이 하나여도 넉넉히 맞아야 한다(sure): 목록 끝까지 맞았거나, 빠진 글이 없고 거두려는 글과 그 앞의 다른 글까지 맞았거나, 빠진 글이 있다고 볼 때와 기록을 처음까지 읽지 못했을 때는 다섯 줄·세 가지 글이 맞았다
//   달리 보이는 줄이 하나라도 있으면 바른 짝이 먼저 사라진다. 그때 같은 글이 되풀이되는 대화에서 엉뚱한 짝이 남는 것을 이것으로 막는다
// rows: 아래에서부터(현재 줄은 빼고) 읽은 줄들, top: 목록의 맨 위까지 읽었다
// texts: 끝 글부터 거꾸로, 읽은 데까지 모두. null은 목록에 있는지 없는지 모르는 줄(명령, 하네스가 넣은 줄), CUT은 압축 경계(목록이 여기서 끝날 수 있다)
// end: 'start'(대화의 처음까지 읽었다) | 'open'(더 앞은 모른다)
export const CUT = Symbol('compact');
export const nearText = (a, b) => { const h = (t) => bare(String(t ?? '').trim().split('\n')[0]).slice(0, 12); return h(a) === h(b); };
// total: 목록의 온 줄 수(현재 줄은 빼고, 모르면 null). 빠진 글이 없다고 봤을 때 그 수가 맞으면, 수가 안 맞는 짝은 보지 않는다: 같은 글이 되풀이되는 대화에서 끝까지 올라가지 않아도 된다
export function rewindFind(rows, top, past, total = null) {
  const { texts, end, at = 0 } = past;
  if (at < 0 || typeof texts[at] !== 'string') return null;
  if (!rows.length) return top ? null : 'more';
  const flat = past.flat || (past.flat = texts.map((t) => (typeof t === 'string' ? bare(t) : t))), lines = rows.map((r) => bare(r.text)), n = rows.length;
  const fits = (i, j) => !rows[i].current && !!lines[i] && (rows[i].cut ? flat[j].startsWith(lines[i]) : flat[j] === lines[i]);
  const free = rows.map((r, i) => /^[/!]/.test(r.text) && !flat.some((t, j) => typeof t === 'string' && fits(i, j))); // 모르는 줄로 넘어가도 되는 것은 명령뿐이다: 달리 보이는 메시지를 건너뛰면 이미 빠진 것으로 잘못 본다
  const many = (i) => { const l = lines.slice(0, i).filter((_, k) => !free[k]); return l.length >= 5 && new Set(l).size >= 3; };
  const ans = new Map(); // 답 → 모두 넉넉히 맞았는가
  const sure = (k, i, a, far) => a != null && (k > at || far) && ((!k && end === 'start') || many(i));
  const say = (a, sure) => ans.set(a, sure && ans.get(a) !== false);
  // 끝의 k개가 빠졌을 때 목록이 그 줄 수일 수 있는가
  const count = (k) => {
    let s = 0, z = 0;
    for (let j = k; j < texts.length; j++) { if (typeof texts[j] === 'string') s++; else if (texts[j] === CUT && s <= total && total <= s + z) return true; else z++; if (s > total) return false; }
    return end === 'start' ? total <= s + z : true;
  };
  // 끝의 k개가 빠졌다면. hit: 거두려는 글이 놓인 줄, far: 그 앞의 다른 글까지 맞았다
  const fit = (k) => {
    const seen = new Set();
    const go = (i, j, hit, far) => {
      const been = () => { const key = `${i},${j},${hit},${far}`; return seen.has(key) || !seen.add(key); };
      if (been()) return;
      const out = i === n, a = k > at ? 'gone' : hit >= 0 ? hit : null; // null: 아직 그 글까지 못 갔다
      if (!out || top) for (; j < texts.length && typeof texts[j] !== 'string'; ) { if (texts[j] === CUT && out) say(a ?? 'cut', true); if (!out && free[i]) go(i + 1, j + 1, hit, far); j++; if (been()) return; }
      if (j === texts.length && end === 'start') { if (out && top) say(a ?? 'cut', true); else if (out) say(a ?? 'more', sure(k, i, a, far)); return; }
      if (out ? !top : j === texts.length) return say(a ?? 'more', sure(k, i, a, far));
      if (j === texts.length) return say(null, false); // 목록은 끝났는데 기록의 앞을 모른다
      const t = texts[j];
      if (!out && fits(i, j)) go(i + 1, j + 1, j === at ? i : hit, far || (hit >= 0 && !nearText(t, texts[at])));
    };
    go(0, k, -1, false);
  };
  const sized = total != null && count(0);
  for (let k = 0; k < texts.length; k++) if (!k || (typeof texts[k - 1] === 'string' && (!sized || count(k)))) fit(k);
  if (!ans.size) return null;
  const [[a, ok]] = ans;
  if (ans.size > 1 || !ok) return top ? null : 'more';
  return typeof a === 'number' ? { i: a } : a;
}
// 파일까지 되돌린 바로 뒤, 입력 칸 위에 실패 알림이 있는가. 그때도 대화는 되돌아가 있다(2.1.358 실측: "∷ Failed to restore the code:" 아래 "No files were restored: 1 file failed (…)")
export const restoreFailed = (text) => {
  const l = String(text || '').split('\n').filter((x) => x.trim()), foot = l.findLastIndex((x) => /^─{10,}/.test(x)), top = l.findLastIndex((x, i) => i < foot && /^─{10,}/.test(x));
  return top > 0 && l.slice(Math.max(0, top - 6), top).some((x) => /^\s*\S?\s*Failed to restore the code\b/.test(x));
};
// 입력 칸 아래 줄에 vim 표시가 있는가
export const vimShown = (text) => String(text || '').split('\n').slice(-6).some((l) => /^\s*-- (?:INSERT|NORMAL|VISUAL|VISUAL LINE|REPLACE) --/.test(l));

// AGY(1.6.7 실측)의 /rewind 화면 읽기. 순수 함수.
// - 입력 칸 아래에 열리고, 맨 아래에는 상태 줄("Gemini ... | Context ..."·"? for shortcuts" 등)이 함께 남는다
// - 제목: "Rewind Conversation"
// - 항목: 비선택은 "  <첫 줄>", 선택은 "> <첫 줄>"(또는 "❯ "), 아래에 들여 쓴 때 줄("    (just now)"), 맨 끝 항목은 "(current)"
// - 안내: "Keyboard: ↑/↓ navigate  enter select  esc cancel"
const AGY_TITLE = /^\s*Rewind Conversation\s*$/;
const AGY_LIST_FOOT = /^Keyboard:↑\/↓Navigate(?:·)?enterSelect(?:·)?escCancel$/i;
const AGY_META = /^\s{3,}\([^)]+\)\s*$/;
const AGY_OTHER_UI = /^─{10,}|[╭╮╰╯│┌┐└┘]|Requesting permission for\b|Do you trust the contents of this project\?|\benter\s+confirm\b|\besc\s+dismiss\b|\[y\/N\]/i;
const AGY_ROW_LIKE = /^\s*(?:[>❯]\s+\S| {2,}\S|[↑↓]\s*\d+\s+more\s*$)/i;
// AGY는 /rewind 안내 줄 아래에 상태 줄·단축키 줄이 1~3줄 더 붙는다: 끝에서 비어 있지 않은 6줄 안에서 안내 줄(최대 3줄 꺾임)을 찾는다.
// 아래에 입력 칸 가로줄·다른 대화 상자 표지(AGY_OTHER_UI)가 먼저 나오면 위쪽 대화에 인용된 /rewind 글이므로 멈춘다.
function agyFootAt(lines) {
  let skipped = 0;
  for (let end = lines.length - 1; end >= 0 && skipped < 6; end--) {
    if (!lines[end].trim()) continue;
    if (AGY_OTHER_UI.test(lines[end])) return -1;
    let got = '';
    for (let i = end, n = 0; i >= 0 && n < 3; i--) {
      if (!lines[i].trim()) continue;
      if (i < end && AGY_OTHER_UI.test(lines[i])) break;
      n++;
      got = bare(lines[i]) + got;
      if (AGY_LIST_FOOT.test(got)) return i;
    }
    skipped++;
  }
  return -1;
}
export function agyRewindList(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const foot = agyFootAt(lines);
  if (foot < 0) return null;
  let top = -1;
  for (let i = foot - 1; i >= 0; i--) { if (AGY_TITLE.test(lines[i])) { top = i; break; } }
  if (top < 0) return null;
  const body = lines.slice(top + 1, foot);
  while (body.length && !body[0].trim()) body.shift();
  while (body.length && !body[body.length - 1].trim()) body.pop();
  const more = (l, c) => { const m = new RegExp(`^\\s*${c}\\s*(\\d+)\\s+more$`, 'i').exec(l || ''); return m ? Number(m[1]) : null; };
  const up = more(body[0], '↑'), down = body.length > 1 ? more(body[body.length - 1], '↓') : null;
  if (up != null) body.shift(); if (down != null) body.pop();
  const packs = []; let open = null;
  for (const l of body) {
    if (!l.trim()) { open = null; continue; }
    if (open && AGY_META.test(l)) { open.push(l); open = null; continue; }
    if (!open || /^\s*[>❯]\s+\S/.test(l)) packs.push((open = []));
    open.push(l);
  }
  const rows = [];
  for (const [i, k] of packs.entries()) {
    const m = /^\s*(?:([>❯])\s+| {2,})(\S.*)$/.exec(k[0]);
    if (!m || k.length > 3) return null;
    const raw = m[2];
    const cutEll = /…$/.test(raw), cutDots = !cutEll && /\.{3}$/.test(raw), cut = cutEll || cutDots;
    const t = cutEll ? raw.slice(0, -1) : cutDots ? raw.slice(0, -3) : raw;
    const current = raw === '(current)' && k.length === 1 && i === packs.length - 1 && down == null;
    rows.push({ text: t, cut, on: !!m[1], current });
  }
  if (rows.filter((r) => r.on).length !== 1) return null;
  const n = rows.length, last = rows[n - 1].current;
  if (n > 1 && down == null && !last) return null;
  return { rows, above: up ?? (n > 1 || down != null ? 0 : null), below: down ?? (last ? 0 : null) };
}
export const agyRewindPage = (text) => {
  if (agyRewindList(text)) return 'list';
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const tail = lines.slice(-40);
  const top = tail.findLastIndex((l) => AGY_TITLE.test(l));
  if (top < 0) return null;
  const below = tail.slice(top + 1);
  // 다른 창·입력 칸 표지가 제목 아래에 나오면 대화 속 인용이므로 되돌아가기 화면이 아니다
  if (below.some((l) => AGY_OTHER_UI.test(l))) return null;
  if (agyFootAt(below) >= 0) return 'list';
  // 안내 줄이 아직 안 그려졌거나 잘린 경우: 제목 아래가 항목/메타 줄뿐일 때만 되돌아가기 화면으로 본다
  const nonEmpty = below.filter((l) => l.trim());
  return nonEmpty.every((l) => AGY_ROW_LIKE.test(l)) ? 'list' : null;
};
export const agyRewindOpen = (text) => !!agyRewindPage(text);
