// 읽기 화면의 고쳐 다시 보내기: 고치는 글과 어디까지 갔는지. 화면을 바꿔도(읽기 ↔ 터미널, 카드를 줄임), 창을 다시 불러와도 글을 잃지 않게 세션마다 여기와 이 기기의 localStorage에 쥔다. 판 쪽은 backend/src/take-back.mjs
// 앞 메시지(older)는 보내기를 누르면 판에 무엇이 빠지는지 묻고(check) 한 줄로 보인 뒤(ask) 한 번 더 눌러야 보낸다
// 값: { rec, seq, text, older?, k: 'edit' | 'check' | 'ask' | 'busy' | 'fail' | 'done', ask?: { n, sessions, boards, last, files, t }, files?(파일도 되돌리기를 켰다), wrote?(파일을 어떻게 했는가), at?: 'none' | 'stopped' | 'unsure' | 'taken' | 'maybe' | 'lost', reason?, draft? }. maybe: 거뒀고, 새 글이 들어갔는지 모른다 | 없음
const KEY = 'atrium.readEdit.', KEEP_MS = 7 * 864e5;
const disk = () => { try { return globalThis.localStorage || null; } catch { return null; } };
// 저장한 값 읽기. 보내던 중에 창이 사라졌으면 어디까지 갔는지 모른다
export function loadEdits(st = disk(), now = Date.now()) {
  try {
    const one = (k) => { try { return JSON.parse(st.getItem(k)); } catch { return null; } };
    return new Map(Array.from({ length: st.length }, (_, i) => st.key(i)).filter((k) => k && k.startsWith(KEY)).map((k) => [k.slice(KEY.length), one(k)]).filter(([, v]) => v && typeof v.text === 'string' && v.k !== 'done' && now - (v.t || 0) < KEEP_MS)
      .map(([id, v]) => [id, v.k === 'busy' ? { ...v, k: 'fail', at: v.at === 'taken' || v.at === 'maybe' ? 'maybe' : 'lost', reason: v.at === 'taken' || v.at === 'maybe' ? 'unconfirmed' : null } : v.k === 'check' || v.k === 'ask' ? { ...v, k: v.at ? 'fail' : 'edit', ask: undefined, files: undefined } : v]));
  } catch { return new Map(); }
}
const save = (id) => { try { const st = disk(), v = edits.get(id); if (v && v.k !== 'done') st.setItem(KEY + id, JSON.stringify(v)); else st.removeItem(KEY + id); } catch {} }; // 세션마다 따로: 다른 창이 쥔 글을 덮지 않는다
const edits = loadEdits(), subs = new Set();
export const editOf = (id) => edits.get(id) || null;
export const onEdit = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export function setEdit(id, v) { if (v) edits.set(id, { ...v, t: Date.now() }); else edits.delete(id); save(id); for (const f of [...subs]) f(); }

// 다시 보낸 뒤 파일을 어떻게 했는지: 글 칸이 닫힌 뒤에도 한 줄로 남는다 → 'restored' | 'none' | 'failed' | null
const wrote = new Map();
// 앞서 시도한 결과를 '이번에는 손대지 않았다'로 덮지 않는다
const wroteNow = (cur, r) => (r.files && !(r.files === 'skipped' && cur.wrote) ? r.files : cur.wrote);
export const wroteOf = (id) => wrote.get(id) || null;
export function setWrote(id, v) { if (v) wrote.set(id, v); else if (!wrote.delete(id)) return; for (const f of [...subs]) f(); }
// 확인 한 줄에 적을 것 → [글 열쇠, 값]들. 다른 세션의 글과 판 알림이 섞였으면 같은 줄에 적는다
export function dropParts(a) {
  const mixed = a.sessions && a.boards ? 'both' : a.sessions ? 'sessions' : a.boards ? 'boards' : null;
  return [[a.n ? (a.n === 1 ? 'read.edit.drop.one' : 'read.edit.drop.n') : 'read.edit.drop.none', { n: a.n }], ...(mixed ? [[`read.edit.drop.${mixed}`, { s: a.sessions, b: a.boards }]] : [])];
}
// 까닭 → 글 열쇠(read.edit.why.*). 화면이 예상과 달랐던 것은 한 가지로 말한다
const WHY = { asking: 'asking', compacting: 'compacting', busy: 'busy', typing: 'typing', vim: 'vim', queued: 'queued', draft: 'draft', changed: 'changed', new_turn: 'changed', delivering: 'delivering', not_ready: 'gone', gone: 'gone', still_running: 'running', unconfirmed: 'unconfirmed', unsupported: 'unsupported', timeout: 'timeout', small: 'small', compacted: 'compacted', far: 'far',
  screen: 'screen', no_list: 'screen', other_row: 'screen', no_actions: 'screen', other_quote: 'screen', not_seen: 'screen', box: 'screen' };
export const whyKey = (reason) => `read.edit.why.${WHY[reason] || 'failed'}`;
export const atKey = (at) => `read.edit.at.${['none', 'stopped', 'unsure', 'taken', 'maybe', 'lost'].includes(at) ? at : 'lost'}`;
// 판의 답 → 다음 값. 답을 못 받았으면(연결 끊김) 어디까지 갔는지 모른다
export function afterEdit(cur, r) {
  if (r && r.ok) return { ...cur, k: 'done', at: undefined, reason: undefined, wrote: wroteNow(cur, r) };
  if (!r) return { ...cur, k: 'fail', at: 'lost', reason: null };
  // 다시 눌러 이번에는 아무것도 하지 않았어도 앞에서 간 자리는 그대로다
  const at = (!r.at || r.at === 'none') && cur.at && cur.at !== 'none' ? cur.at : r.at === 'taken' && r.reason === 'unconfirmed' ? 'maybe' : r.at || 'none';
  return { ...cur, k: 'fail', at, reason: r.reason || 'failed', draft: r.draft || undefined, wrote: wroteNow(cur, r) };
}
// 보내기. 이미 거뒀으면 보통 보내기 한 번이면 된다. 들어갔는지 모르면(maybe) 판이 기록과 화면을 보고 정하게 다시 맡긴다: 두 번 들어가지 않게. 끝나면 값만 바꾼다(그새 화면이 없어졌어도)
// yes: 확인 한 줄의 단추를 눌렀다. Enter나 겹쳐 누른 것으로는 넘어가지 않는다
const GONE = ['taken', 'maybe', 'unsure', 'lost']; // 이미 거뒀을 수 있다: 확인은 앞에서 했다
export async function sendEdit(api, s, { yes = false, now: t = Date.now() } = {}) {
  const id = s.sessionId, cur = editOf(id);
  if (!cur || ['busy', 'done', 'check'].includes(cur.k) || !cur.text.trim()) return;
  if (cur.k === 'ask' && (!yes || t - cur.ask.t < TWICE_MS)) return;
  if (cur.older && cur.k !== 'ask' && !(cur.ask && GONE.includes(cur.at))) return ask(api, s, cur);
  const plain = cur.at === 'taken' && cur.reason !== 'box' && !cur.draft; // 옛 글이나 치워 둔 글이 터미널에 남아 있으면 판이 치우고 보낸다
  setEdit(id, { ...cur, k: 'busy' }); const now = editOf(id);
  let next;
  try {
    if (plain) { await api.call('session.send', { target: [s.address || id], text: cur.text }); next = afterEdit(cur, { ok: true }); }
    else next = afterEdit(cur, (await api.call('session.editResend', { session: id, rec: cur.rec, seq: cur.seq, text: cur.text, ...(cur.older ? { older: true, last: cur.ask.last, files: !!(cur.files && cur.ask.files) } : {}) })) || null);
  } catch (e) {
    const known = e && e.code && !['disconnected', 'timeout', 'closed'].includes(e.code); // 판이 거절했다
    next = plain ? { ...cur, k: 'fail', ...(known ? { reason: 'failed' } : { at: 'maybe', reason: 'unconfirmed' }) } : afterEdit(cur, known ? { ok: false, at: 'none', reason: e.code === 'busy' ? 'busy' : 'failed' } : null);
  }
  if (next.k === 'done' && next.wrote) setWrote(id, next.wrote);
  if (editOf(id) === now) setEdit(id, next);
}
const TWICE_MS = 500;
// 앞 메시지: 무엇이 빠지는지 판에 묻는다. 아무것도 바꾸지 않는다
async function ask(api, s, cur) {
  const id = s.sessionId; setWrote(id, null); setEdit(id, { ...cur, k: 'check' }); const now = editOf(id); let r;
  try { r = await api.call('session.editCheck', { session: id, rec: cur.rec, seq: cur.seq }); } catch (e) { r = { ok: false, reason: e && e.code === 'busy' ? 'busy' : 'failed' }; }
  if (editOf(id) !== now) return;
  setEdit(id, r && r.ok ? { ...cur, k: 'ask', files: false, ask: { n: r.n, sessions: r.sessions, boards: r.boards, last: r.last, files: !!r.files, t: Date.now() } } : { ...cur, k: 'fail', at: cur.at || 'none', reason: (r && r.reason) || 'failed' });
}
// 완료된 고치기 칸을 닫아도 되는가: 기록에서 옛 자리가 빠졌거나(Claude Code) 같은 자리에 고친 글이 들어왔다(AGY steps.idx 재사용)
export function editOver(ed, v, items) {
  if (!ed || ed.k !== 'done' || !v || !v.loaded) return false;
  const hit = v.rec === ed.rec ? (items || []).find((x) => x.type === 'user' && x.seq === ed.seq) : null;
  return !hit || hit.text === ed.text || String(hit.text || '').trim() === String(ed.text || '').trim();
}
// 글 칸의 키. 한글을 조합하는 중의 Enter·Esc는 조합의 것이다. 휴대폰은 단추로만 보낸다. hold: 옛 글이 이미 거둬졌을 수 있다(이 글이 하나뿐이다). Esc로 버리지 않고 취소 단추로만
export function editKey(e, phone = false, hold = false) {
  if (e.isComposing || e.keyCode === 229) return null;
  if (e.key === 'Escape') return hold ? null : 'cancel';
  return e.key === 'Enter' && !e.shiftKey && !phone ? 'send' : null;
}
