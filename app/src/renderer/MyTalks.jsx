// "내 대화" 화면(PC 창과 넓은 웹). 사람이 고른 세션(★)을 한 줄로 늘어놓고 옆으로 밀며 바로 이야기한다. 캔버스와 Tab·위 오른쪽 스위치로 오간다.
// - 위 줄(타일): 모든 대화가 늘 보인다. 상태(lib/my-talks.js talkState), 시킨 일, 지금 알아야 할 한 줄. 아래 가는 줄은 화면에 나와 있는 몫이고, 끌면 차례가 바뀐다(판이 가진다)
// - 칸: 대화(ReadView)와 입력칸. 넷 이하면 모두 편다(칸마다 340px), 많으면 460px 넘는 칸을 옆으로 민다. 가장 조금 밀어 보이게 한다
// - 살려 두는 칸은 보이는 칸과 양옆 하나씩. 내려간 칸의 쓰던 글과 읽던 자리는 talk-store.js가 쥔다
// - 새 답은 보이기만 해서는 꺼지지 않는다: 누르기, 위아래 스크롤, 글쓰기, 키나 밀기로 와서 1초 머물기
// - 여기서 보낸 글은 터미널에 친 글처럼 그 세션의 결정·확인 카드를 닫는다(session.send from:'pane', backend decisions.mjs)
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, getState, setTalksOpen, setFocus, setCloseIds, markSeen, toast, wsName, answerDecision, checkDecision, ignoreDecision } from './store.js';
import { talk, useTalkVer, useTalkTerm, usePicking, setPicking, setTalkTerm, hasDraft, draftOf, saveDraft, placeOf } from './talk-store.js';
import { talksOf, talkCard, talkState, askPending, longestTurn, talkLayout, slideTo, snapTo, flingTo, glideMs, easeOut, coverOf, moveTo, clamp } from './lib/my-talks.js';
import { stateWords, nowLine, inputHint, workerCounts, firstLine } from './lib/talk-text.js';
import { choicesOf, heldToast } from './lib/decisions.js';
import { canRead, isAsking } from './lib/read-view.js';
import { kindOf, shownKind, logoFor } from './lib/kinds.js';
import { newDraftGate, noteEdit, enterSend, sendMark, leaveSend, sendKey } from './lib/draft-send.js';
import { steerBlock, steerFellBack } from './lib/steer.js';
import { isNewlineKey, insertNewline } from './lib/cmd-input.js';
import { insertAt, pathsText, filesOf, hasFiles } from './lib/upload.js';
import { wantsDesktopPaste, pastePathsText } from './lib/desktop-paste.js';
import { isWeb, uploadFiles } from './web.js';
import { useVoice, VoiceButton, VoiceInterim } from './Voice.jsx';
import { ReadView } from './ReadView.jsx';
import { TerminalView } from './TerminalView.jsx';
import { InterruptedBanner } from './SessionExtras.jsx';
import { NodeBoundary } from './ErrorBoundary.jsx';
import { Icon } from './lib/icons.jsx';
import { enterSession, markInteracted } from './touch.js';
import { wakeSession } from './sleep.js';
import { useT, errText } from './lib/i18n.js';
import './my-talks.css';

const DWELL_MS = 1000, IDLE_MS = 130, BACK_MS = 1500, TA_MAX = 200, READ_PX = 15;
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function useNow(ms = 15000) { const [n, set] = useState(Date.now()); useEffect(() => { const h = setInterval(() => set(Date.now()), ms); return () => clearInterval(h); }, [ms]); return n; }
const star = (id, on) => api.call('session.channel', { session: id, on }).catch((e) => toast(errText(e), 'error'));
const reads = (s) => canRead(s) || s.billing === 'sdk';

// ---------- 위 오른쪽 스위치와 위 왼쪽 더하기(Chrome.jsx) ----------
const turnsOf = (st) => { let n = 0; for (const s of st.sessions.values()) if (s.channel && talkState(s, talkCard(st.decisions, s.sessionId)).k === 'turn') n++; return n; };
export function TalksSwitch() {
  const t = useT();
  const open = useStore((st) => st.talksOpen), n = useStore(turnsOf);
  const cell = (v, label) => <button type="button" className={open === v ? 'on' : ''} data-action={v ? 'talks-open' : 'talks-canvas'} aria-pressed={open === v} onClick={() => setTalksOpen(v)}>{label}</button>;
  return <span className="mt-cp mt-face-all mt-tk-sw" data-role="talks-switch" data-turns={n}><span className="rv-seg" role="group" aria-label={t('talks.switch')} title={t('talks.switchTitle')}>{cell(false, t('talks.canvas'))}{cell(true, <>{t('talks.title')}{n ? <i>{n}</i> : null}</>)}</span></span>;
}
export function AddTalkPill() {
  const t = useT();
  const open = usePicking(), box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !e.target.closest('[data-action="talks-add-first"]')) setPicking(false); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false); } };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [open]);
  useEffect(() => () => setPicking(false), []);
  return (
    <div className="mt-drop" ref={box}>
      <button type="button" className={`mt-cp mt-tk-add${open ? ' on' : ''}`} data-action="talks-add" aria-expanded={open} title={t('talks.addTitle')} onClick={() => setPicking(!open)}><Icon name="plus" /><span className="mt-cp-label">{t('talks.add')}</span></button>
      {open && <Picker />}
    </div>
  );
}
function Picker() {
  const t = useT();
  const sessions = useStore((st) => st.sessions);
  const [q, setQ] = useState('');
  const now = useNow();
  const w = q.trim().toLowerCase();
  const list = [...sessions.values()].filter((s) => !s.channel && s.kind !== 'shell' && (!w || `${s.name} ${wsName(s.workspaceKey)} ${s.lastPrompt || ''}`.toLowerCase().includes(w)))
    .sort((a, b) => !!a.parentSessionId - !!b.parentSessionId || Math.max(b.touchedAt || 0, b.lastActivityAt || 0) - Math.max(a.touchedAt || 0, a.lastActivityAt || 0)); // 사람이 말하는 세션은 대개 맨 위 세션이라 하위는 뒤에
  return (
    <div className="mt-dropdown mt-tk-pick" data-role="talks-picker">
      <div className="mt-dropdown-head"><span>{t('talks.pickHead')}</span></div>
      <input className="mt-dc-input" autoFocus data-field="talks-search" value={q} placeholder={t('talks.search')} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && list[0]) { e.preventDefault(); star(list[0].sessionId, true); setQ(''); } }} />
      <div className="mt-tk-picks">
        {list.map((s) => { const x = stateWords(talkState(s), now, t); return (
          <button key={s.sessionId} type="button" className="mt-chip" data-action="talks-pick" data-session={s.sessionId} data-name={s.name} title={s.lastPrompt || undefined} onClick={() => star(s.sessionId, true)}>
            <span className="mt-chip-line"><Logo s={s} /><b>{wsName(s.workspaceKey)}</b><span className="nm">{s.name}</span><span className="mt-chip-time">{x.word} {x.time}</span></span>
          </button>
        ); })}
        {!list.length && <div className="mt-dropdown-empty">{t(w ? 'talks.pickNone' : 'talks.pickAll')}</div>}
      </div>
    </div>
  );
}
function Logo({ s }) { const k = kindOf(shownKind(s)), src = logoFor(k, 'ready'); return src ? <img className="mt-tk-logo" src={src} alt={k.label} draggable={false} /> : <span className="mt-tk-logo mark" aria-label={k.label}>{k.mark}</span>; }

// ---------- 화면 ----------
export function MyTalks() { const open = useStore((st) => st.talksOpen); return open ? <Talks /> : null; }

function Talks() {
  const t = useT();
  const sessions = useStore((st) => st.sessions), cards = useStore((st) => st.decisions);
  useStore((st) => st.workspaces); useTalkVer();
  const now = useNow();
  const base = useMemo(() => talksOf(sessions.values()), [sessions]);
  const [order, setOrder] = useState(null); // 방금 바꾼 차례. 판의 답이 오면 놓는다
  const list = useMemo(() => (!order ? base : [...base].sort((a, b) => { const i = order.indexOf(a.sessionId), j = order.indexOf(b.sessionId); return (i < 0 ? 1e6 : i) - (j < 0 ? 1e6 : j); })), [base, order]);
  const ids = list.map((s) => s.sessionId), idKey = ids.join();
  useEffect(() => { if (!order) return undefined; if (base.map((s) => s.sessionId).join() === order.join()) { setOrder(null); return undefined; } const h = setTimeout(() => setOrder(null), 4000); return () => clearTimeout(h); }, [base, order]);
  const reorder = (next) => { if (next.join() === idKey) return; setOrder(next); api.call('session.channelOrder', { order: next }).catch((e) => { setOrder(null); toast(errText(e), 'error'); }); };
  const cardOf = list.map((s) => talkCard(cards, s.sessionId));
  const states = list.map((s, i) => talkState(s, cardOf[i])), top1 = longestTurn(states);
  const workers = useMemo(() => workerCounts(sessions.values()), [sessions]);

  const box = useRef(null), [W, setW] = useState(0);
  useLayoutEffect(() => { const el = box.current; if (!el) return undefined; const fit = () => setW(el.clientWidth); fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect(); }, []);
  const n = list.length, lay = talkLayout(n, W || 1440), per = lay.per;

  const [focus, setFocusId] = useState(() => (talk.focus && ids.includes(talk.focus) ? talk.focus : ids[0] || null));
  const tiles = useRef(new Map());
  const cover = (pos) => { const L = live.current; L.ids.forEach((id, i) => { const el = tiles.current.get(id); if (!el) return; const c = coverOf(i, pos, L.per); el.style.setProperty('--l', c.l * 100 + '%'); el.style.setProperty('--r', c.r * 100 + '%'); el.style.setProperty('--v', c.v); }); };
  const live = useRef({}); Object.assign(live.current, { ids, per, n, focus, cover });
  const sl = useSlider(live, { n, per, W, idKey, focusAt: ids.indexOf(focus) });
  useLayoutEffect(() => { cover(sl.pos()); });
  const seen = useMemo(() => ids.slice(sl.at, sl.at + per), [idKey, sl.at, per]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCloseIds([...seen].sort()); }, [seen]); // 저절로 잠재우기는 보고 있는 세션을 건드리지 않는다

  // 초점과 "봄"
  const dwell = useRef(0);
  const touch = useCallback((id) => { markSeen(id); enterSession(id); }, []);
  const settleOn = useCallback((id) => { clearTimeout(dwell.current); dwell.current = setTimeout(() => { if (live.current.focus === id && getState().talksOpen && document.hasFocus()) touch(id); }, DWELL_MS); }, [touch]);
  useEffect(() => () => clearTimeout(dwell.current), []);
  const focusOn = useCallback((id) => { talk.focus = id; live.current.focus = id; setFocusId(id); if (getState().focusId !== id) setFocus(id); }, []);
  const [want, setWant] = useState(null); // 입력칸에 초점을 줄 칸 { id, k }
  useEffect(() => { if (!want) return; const el = box.current && box.current.querySelector(`[data-talk="${CSS.escape(want.id)}"] textarea.mt-tk-text`); if (el) el.focus({ preventScroll: true }); }, [want]);
  const goTo = useCallback((id, { type = false, stay = false } = {}) => {
    const i = live.current.ids.indexOf(id); if (i < 0) return false;
    focusOn(id); sl.show(i);
    if (type) setWant({ id, k: Date.now() });
    if (stay) { if (!type && document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); settleOn(id); }
    return true;
  }, [focusOn, settleOn, sl]);
  // 초점 칸이 사라졌거나(빼기) 밀려나 안 보이면 가장 가까운 보이는 칸으로
  useEffect(() => {
    if (!n) return;
    const i = ids.indexOf(focus);
    if (i < 0) { focusOn(ids[clamp(sl.at, 0, n - 1)]); return; }
    if (sl.moving || (i >= sl.at && i < sl.at + per)) return;
    const id = ids[i < sl.at ? sl.at : Math.min(n - 1, sl.at + per - 1)]; focusOn(id); settleOn(id);
  }, [idKey, sl.at, sl.moving, per]); // eslint-disable-line react-hooks/exhaustive-deps
  // 새로 더한 대화는 끝에 서고 그리로 간다
  const had = useRef(null);
  useEffect(() => { const old = had.current; had.current = ids; if (!old) return; const add = ids.filter((x) => !old.includes(x)); if (add.length) goTo(add[add.length - 1], { stay: true }); }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const st = getState(); st.talkGo = (id) => goTo(id, { type: true }) && (touch(id), true); st.talkType = () => live.current.focus && goTo(live.current.focus, { type: true }); return () => { st.talkGo = null; st.talkType = null; }; }, [goTo, touch]);

  // 키: ←→는 빈 입력칸과 칸 밖에서, Alt+←→는 글이 있어도. 칸 밖에서 친 글자는 초점 칸의 입력칸으로
  useEffect(() => {
    const onKey = (e) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.defaultPrevented || getState().dialog) return;
      const el = e.target, L = live.current, inside = !el || el === document.body || (el.closest && el.closest('.mt-tk'));
      if (!inside || (el.closest && el.closest('.xterm, .mt-menu, .rv-edit'))) return;
      const pane = el.classList && el.classList.contains('mt-tk-text');
      if (!pane && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (e.shiftKey || (pane && el.value && !e.altKey)) return;
        const i = clamp(L.ids.indexOf(L.focus) + (e.key === 'ArrowRight' ? 1 : -1), 0, L.n - 1);
        if (L.n) { e.preventDefault(); e.stopPropagation(); goTo(L.ids[i], { type: pane, stay: true }); }
        return;
      }
      if (pane || e.altKey || !L.focus) return;
      const btn = el.closest && el.closest('button, a, [role="button"]');
      if ((e.key.length === 1 && e.key !== ' ') || (e.key === 'Enter' && !btn)) {
        const ta = box.current && box.current.querySelector(`[data-talk="${CSS.escape(L.focus)}"] textarea.mt-tk-text`);
        if (ta) { ta.focus({ preventScroll: true }); if (e.key === 'Enter') e.preventDefault(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [goTo]);

  const drag = useTileDrag(tiles, ids, reorder);
  const strip = drag.order ? drag.order.map((id) => ids.indexOf(id)).filter((i) => i >= 0) : list.map((_, i) => i);
  const dup = useMemo(() => { const c = new Map(); for (const s of list) c.set(s.workspaceKey, (c.get(s.workspaceKey) || 0) + 1); return c; }, [list]);
  const acts = useMemo(() => ({ goTo, touch, focusOn, move: (id, d) => { const a = live.current.ids; reorder(moveTo(a, id, a.indexOf(id) + d)); } }), [goTo, touch, focusOn, idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n) return (
    <div className="mt-tk none" ref={box} data-role="talks" data-n="0">
      <div className="mt-tk-empty" data-role="talks-empty"><b>{t('talks.emptyHead')}</b><p>{t('talks.empty')}</p><button type="button" className="mt-btn primary" data-action="talks-add-first" onClick={() => setPicking(true)}>{t('talks.add')}</button></div>
    </div>
  );
  return (
    <div className={`mt-tk${lay.all ? ' all' : ''}`} ref={box} data-role="talks" data-n={n} data-per={per} data-at={sl.at} data-moving={sl.moving ? '1' : undefined}>
      <div className={`mt-tk-strip${drag.id ? ' sorting' : ''}`} data-role="talks-strip" data-kind={lay.kind} style={{ gridTemplateColumns: `repeat(${lay.cols}, minmax(0, 1fr))` }}>
        {strip.map((i) => { const s = list[i], st = states[i]; return (
          <Tile key={s.sessionId} s={s} st={st} line={nowLine(s, st, cardOf[i], t)} {...stateWords(st, now, t)} soon={askPending(s, st)} kind={lay.kind} on={focus === s.sessionId} top1={top1 === i} draft={hasDraft(s.sessionId)} dup={(dup.get(s.workspaceKey) || 0) > 1}
            wk={workers.get(s.sessionId) || null} last={n > 1 ? null : true} acts={acts} tiles={tiles.current} grab={drag.grab} lifted={drag.id === s.sessionId} />
        ); })}
      </div>
      <div className="mt-tk-view" ref={sl.view} {...sl.on} data-role="talks-view">
        <div className="mt-tk-row">
          {/* 차례는 CSS order로 준다. DOM 자리를 옮기면 그 칸의 스크롤이 맨 위로 돌아간다 */}
          {W > 0 && list.map((s, i) => [s, i]).sort((a, b) => (a[0].sessionId < b[0].sessionId ? -1 : 1)).map(([s, i]) => (
            <Pane key={s.sessionId} i={i} s={s} st={states[i]} card={cardOf[i]} more={cards.filter((d) => d.sessionId === s.sessionId && !d.deferred && (d.kind === 'decide' || d.kind === 'check')).length - 1} width={100 / per} wk={workers.get(s.sessionId) || null}
              live={(i >= sl.lo && i <= sl.hi) || (i >= sl.to - 1 && i <= sl.to + per)} away={!sl.moving && (i < sl.at || i >= sl.at + per)} on={focus === s.sessionId} head={!lay.all} acts={acts} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------- 옆으로 밀기 ----------
// 밀린 자리는 칸 수로 센다(0이면 첫 칸이 왼쪽 끝). at: 쉬는 자리의 왼쪽 칸, lo~hi: 살려 둘 칸, to: 가고 있는 자리(그 둘레도 살린다. 멀리 갈 때 지나치는 칸은 머리만 보인다: 열두 칸을 한꺼번에 띄우면 미는 동안 끊긴다)
function useSlider(live, { n, per, W, idKey, focusAt }) {
  const view = useRef(null);
  const [st, setSt] = useState(() => { const at = clamp(talk.at, 0, Math.max(0, n - per)); return { at, lo: at - 1, hi: at + per, to: at, moving: false }; });
  const m = useRef({ rested: st.at, tgt: st.at, gliding: false, af: 0, idle: 0, drag: null }).current;
  const f = useMemo(() => {
    const L = live.current, w = () => (view.current ? view.current.clientWidth / L.per : 1) || 1;
    const pos = () => (view.current ? view.current.scrollLeft / w() : m.rested);
    const put = (x) => setSt((o) => (o.at === x.at && o.lo === x.lo && o.hi === x.hi && o.to === x.to && o.moving === x.moving ? o : x));
    const lock = () => { const at = clamp(Math.round(pos()), 0, Math.max(0, L.n - L.per)); m.rested = at; m.tgt = at; talk.at = at; put({ at, lo: at - 1, hi: at + L.per, to: at, moving: false }); };
    const seen = () => { const p = pos(); L.cover(p); if (!m.gliding && (m.drag || Math.abs(p - m.rested) > 0.01)) put({ at: m.rested, lo: Math.floor(p + 0.001) - 1, hi: Math.ceil(p - 0.001) + L.per, to: m.rested, moving: true }); };
    const stopGlide = () => { cancelAnimationFrame(m.af); m.gliding = false; };
    const glide = (to) => {
      stopGlide(); const v = view.current; if (!v) return;
      const from = pos(), d = to - from; m.tgt = to;
      const end = () => { v.scrollLeft = to * w(); m.gliding = false; L.cover(to); lock(); };
      if (calm() || Math.abs(d) < 0.002) { end(); return; }
      const p0 = Math.round(from); put({ at: m.rested, lo: p0 - 1, hi: p0 + L.per, to, moving: true });
      m.gliding = true; const t0 = performance.now(), ms = glideMs(d);
      const step = (x) => { if (!m.gliding) return; const k = clamp((x - t0) / ms, 0, 1), p = from + d * easeOut(k); if (k >= 1) { end(); return; } v.scrollLeft = p * w(); L.cover(p); m.af = requestAnimationFrame(step); };
      m.af = requestAnimationFrame(step);
    };
    const show = (i) => { clearTimeout(m.idle); const from = m.gliding ? m.tgt : m.rested; const to = slideTo(i, from, L.per, L.n); if (to === from && !m.gliding && Math.abs(pos() - to) < 0.002) return; glide(to); };
    const snap = () => { if (m.drag || m.gliding) return; glide(snapTo(pos(), m.rested, L.per, L.n)); };
    const onScroll = () => { seen(); clearTimeout(m.idle); if (!m.drag && !m.gliding) m.idle = setTimeout(snap, IDLE_MS); };
    // 칸 머리를 잡고 끌면 줄이 손을 따라온다. 대화 글은 긁어서 고를 수 있게 둔다. 트랙패드와 Shift+휠은 어디서나 된다(스크롤 칸이 받는다)
    const onPointerDown = (e) => { if (e.button || !e.target.closest('.mt-tk-ph') || e.target.closest('button, .mt-menu')) return; stopGlide(); clearTimeout(m.idle); m.drag = { x: e.clientX, s: view.current.scrollLeft, t: performance.now(), lx: e.clientX, v: 0 }; try { view.current.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); };
    const onPointerMove = (e) => { const g = m.drag; if (!g) return; const x = performance.now(); g.v = 0.6 * g.v + 0.4 * (e.clientX - g.lx) / Math.max(1, x - g.t); g.lx = e.clientX; g.t = x; view.current.scrollLeft = g.s - (e.clientX - g.x); view.current.classList.add('drag'); };
    const drop = () => { const g = m.drag; if (!g) return; m.drag = null; view.current.classList.remove('drag'); glide(flingTo(pos(), performance.now() - g.t > 80 ? 0 : g.v, L.per, L.n)); };
    return { pos, show, lock, stopGlide, on: { onScroll, onPointerDown, onPointerMove, onPointerUp: drop, onPointerCancel: drop, onLostPointerCapture: drop } };
  }, [live, m]);
  // 칸 수·폭·차례가 바뀌면 초점 칸이 보이는 자리로 곧바로
  useLayoutEffect(() => { f.stopGlide(); const v = view.current; if (!v || !W) return; const at = slideTo(Math.max(0, focusAt), clamp(m.rested, 0, Math.max(0, n - per)), per, n); v.scrollLeft = at * v.clientWidth / per; m.rested = at; f.lock(); }, [n, per, W, idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { f.stopGlide(); clearTimeout(m.idle); }, [f, m]);
  return useMemo(() => ({ ...f, ...st, view }), [f, st]);
}

// ---------- 타일 ----------
// 끌어서 차례 바꾸기: 누른 채 6px 넘게 움직이면 그 타일이 지나는 칸으로 들어가고, 놓으면 판에 보낸다. Esc는 되돌린다
function useTileDrag(tiles, ids, done) {
  const [d, setD] = useState({ id: null, order: null });
  const cur = useRef(null); const now = useRef({}); now.current = { ids, done };
  const grab = useCallback((e, id) => {
    if (e.button || e.target.closest('.mt-tk-more, .mt-menu') || now.current.ids.length < 2) return;
    const base = now.current.ids, cells = base.map((x) => { const el = tiles.current.get(x); return el && el.getBoundingClientRect(); });
    const g = cur.current = { x: e.clientX, y: e.clientY, on: false, order: base };
    const move = (ev) => {
      if (!g.on) { if (Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 6) return; g.on = true; }
      let to = 0, best = Infinity; cells.forEach((r, i) => { if (!r) return; const q = Math.hypot(ev.clientX - (r.left + r.right) / 2, (ev.clientY - (r.top + r.bottom) / 2) * 2); if (q < best) { best = q; to = i; } });
      g.order = moveTo(base, id, to); setD({ id, order: g.order });
    };
    const end = (keep) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', no); window.removeEventListener('keydown', key, true); setD({ id: null, order: null }); if (g.on) { const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; window.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', swallow, true), 60); if (keep) now.current.done(g.order); } };
    const up = () => end(true), no = () => end(false), key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', no); window.addEventListener('keydown', key, true);
  }, [tiles]);
  return { ...d, grab };
}
const Workers = ({ w }) => { const t = useT(); return !w ? null : <span className="mt-tk-wk" data-role="talk-workers" title={t('talks.wkTitle', w)}>{t('talks.wk')}{['need', 'work', 'done'].map((k) => (w[k] ? <i key={k} className={k}>{w[k]}</i> : null))}</span>; };
const Tile = memo(function Tile({ s, st, line, word, time, soon, kind, on, top1, draft, dup, wk, acts, tiles, grab, lifted }) {
  const t = useT();
  const id = s.sessionId, big = kind === 'big', ws = wsName(s.workspaceKey), told = s.told ? s.told.text : '';
  const ref = useCallback((el) => { if (el) tiles.set(id, el); else tiles.delete(id); }, [id, tiles]);
  const [menu, setMenu] = useState(false);
  // 좁은 타일의 쉬는 칸은 시간만 적는다(이름이 잘리지 않게)
  const w = soon && kind === 'two' ? <span className="w soon">{t('talks.soon')}</span> : <span className="w">{big || st.k !== 'idle' || !time ? word + ' ' : null}<b>{time}</b></span>;
  const say = soon ? <span className="soon" data-role="talk-soon">{t('talks.soon')}</span> : <span>{st.k === 'sleep' && big ? t('talks.sleepSay') : line}</span>;
  return (
    <div ref={ref} className={`mt-tk-tile ${kind} ${st.k}${dup ? ' dup' : ''}${top1 ? ' top1' : ''}${on ? ' on' : ''}${lifted ? ' lifted' : ''}${draft ? ' draft' : ''}`} data-role="talk-tile" data-session={id} data-name={s.name} data-state={st.k} data-why={st.why} data-soon={soon ? '1' : undefined}
      onPointerDown={(e) => grab(e, id)} onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}>
      <button type="button" className="hit" data-action="talk-go" aria-pressed={on} aria-label={[ws, s.name, word, time, told ? `${t('talks.told')} ${told}` : '', soon ? t('talks.soon') : line].filter(Boolean).join(', ')}
        title={[`${ws} · ${s.name}`, told ? `${t('talks.told')}: ${told}` : null, `${word} ${time}${line ? `: ${line}` : ''}`].filter(Boolean).join('\n')} onClick={() => { acts.goTo(id, { type: true }); acts.touch(id); }} />
      <div className="a">
        {big ? <Logo s={s} /> : <i className={`mt-tk-dot ${st.k}`} />}
        <b className="pj">{ws}</b>{big || dup ? <span className="nm">{s.name}</span> : <span className="nm" />}
        {big ? <Workers w={wk} /> : null}
        {draft ? <span className="dr" data-role="talk-draft" title={t('talks.draft')}><Icon name="pen" /></span> : null}
        {big ? <button type="button" className="mt-tk-more" data-action="talk-menu" aria-label={t('talks.more')} title={t('talks.more')} onClick={() => setMenu((x) => !x)}><Icon name="more" /></button> : w}
      </div>
      <div className="q"><i>{t('talks.told')}</i><span data-role="talk-told">{told || t('talks.toldNone')}</span></div>
      {kind === 'two' ? null : <div className="n">{big ? <><i className={`mt-tk-dot ${st.k}`} />{w}</> : null}{say}</div>}
      <i className="vis" aria-hidden="true"><i /></i>
      {menu ? <TalkMenu s={s} acts={acts} onClose={() => setMenu(false)} /> : null}
    </div>
  );
});

function TalkMenu({ s, acts, onClose }) {
  const t = useT();
  const id = s.sessionId, term = useTalkTerm(id), box = useRef(null);
  useEffect(() => {
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !e.target.closest('[data-action="talk-menu"]')) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose]);
  const item = (action, label, fn, cls = '') => <button type="button" role="menuitem" className={cls} data-action={action} onClick={() => { onClose(); fn(); }}>{label}</button>;
  const awake = s.state !== 'sleeping', toCanvas = () => { setTalksOpen(false); setTimeout(() => { const st = getState(); if (st.navigateTo) st.navigateTo(id, { viewOnly: true }); }, 60); };
  return (
    <div className="mt-menu mt-tk-menu" role="menu" ref={box} data-role="talk-menu" onPointerDown={(e) => e.stopPropagation()}>
      {awake && canRead(s) ? item('talk-face', t(term ? 'talks.menu.read' : 'talks.menu.term'), () => setTalkTerm(id, term ? null : 'keep')) : null}
      {!awake && !s.waking ? item('talk-wake', t('talks.menu.wake'), () => wakeSession(id)) : null}
      {item('talk-canvas', t('talks.menu.canvas'), toCanvas)}
      {item('talk-left', t('talks.menu.left'), () => acts.move(id, -1))}
      {item('talk-right', t('talks.menu.right'), () => acts.move(id, 1))}
      {item('talk-out', t('talks.menu.out'), () => star(id, false), 'out')}
    </div>
  );
}

// ---------- 칸 ----------
const Pane = memo(function Pane({ i, s, st, card, more, width, wk, live, away, on, head, acts }) {
  const t = useT();
  const id = s.sessionId, [menu, setMenu] = useState(false);
  return (
    <section className={`mt-tk-pane ${st.k}${on ? ' on' : ''}`} style={{ width: `${width}%`, order: i }} data-first={i ? undefined : '1'} inert={away} data-talk={id} data-name={s.name} data-state={st.k} data-live={live ? '1' : undefined} aria-label={`${wsName(s.workspaceKey)} ${s.name}`}
      onPointerDown={(e) => { if (e.target.closest('.mt-tk-ph')) return; acts.focusOn(id); acts.touch(id); }} onWheel={(e) => { if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) acts.touch(id); }} onFocusCapture={() => acts.focusOn(id)}>
      {head ? (
        <header className="mt-tk-ph" onClick={() => { acts.focusOn(id); acts.touch(id); }}>
          <Logo s={s} /><b className="pj">{wsName(s.workspaceKey)}</b><span className="nm">{s.name}</span><Workers w={wk} />
          <button type="button" className="mt-tk-more" data-action="talk-menu" aria-label={t('talks.more')} title={t('talks.more')} onClick={(e) => { e.stopPropagation(); setMenu((x) => !x); }}><Icon name="more" /></button>
          {menu ? <TalkMenu s={s} acts={acts} onClose={() => setMenu(false)} /> : null}
        </header>
      ) : null}
      {live ? <NodeBoundary id={id} label="talk" compact><Talk s={s} st={st} card={card} more={more} acts={acts} /></NodeBoundary> : null}
    </section>
  );
});

function Talk({ s, st, card, more, acts }) {
  const t = useT();
  const id = s.sessionId, term = useTalkTerm(id), asking = isAsking(s), asleep = s.state === 'sleeping';
  const [tick, setTick] = useState(0), [down, setDown] = useState(0);
  const showTerm = !asleep && s.billing !== 'sdk' && (!reads(s) || !!term);
  // "터미널에서 답하기"로 연 터미널은 질문이 사라지고 조금 지나면 읽기로 돌아간다(이어지는 다음 질문이면 그대로)
  useEffect(() => { if (term !== 'ask' || asking) return undefined; const h = setTimeout(() => setTalkTerm(id, null), BACK_MS); return () => clearTimeout(h); }, [term, asking, id]);
  const answer = () => { setTalkTerm(id, 'ask'); setTick((x) => x + 1); acts.touch(id); };
  const ask = <AskBox key={card ? card.id : st.why || ''} s={s} st={st} card={card} more={more} onSent={() => setDown((x) => x + 1)} />;
  return (
    <>
      <div className="mt-tk-body" data-face={showTerm ? 'term' : reads(s) ? 'read' : 'sleep'}>
        {showTerm ? <Term s={s} tick={tick} acts={acts} /> : reads(s) ? <ReadView s={s} className="talk" size={READ_PX} slim place={placeOf(id)} down={down} onTerminal={answer} ask={ask} /> : <Asleep s={s} />}
        {s.interruptedTurn ? <InterruptedBanner s={s} /> : null}
      </div>
      {showTerm && term ? <button type="button" className="mt-tk-back" data-action="talk-read" onClick={() => setTalkTerm(id, null)}>{t('talks.backRead')}</button> : null}
      {showTerm || !reads(s) ? ask : null}
      <TalkInput s={s} st={st} onSent={() => setDown((x) => x + 1)} onType={() => acts.touch(id)} />
    </>
  );
}
function Term({ s, tick, acts }) {
  const ref = useRef(null), [z, setZ] = useState(null);
  useLayoutEffect(() => { const el = ref.current; const fit = () => { if (el.clientWidth && el.clientHeight) setZ((o) => (o && o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight })); }; fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect(); }, []);
  return <div className="mt-tk-term" ref={ref} data-role="talk-term">{z ? <TerminalView sessionId={s.sessionId} width={z.w} height={z.h} focusTick={tick} onActivate={() => acts.touch(s.sessionId)} onInput={() => markInteracted(s.sessionId)} /> : null}</div>;
}
// 읽기 화면이 없는 종류의 잠든 세션
function Asleep({ s }) {
  const t = useT();
  return <div className="mt-tk-asleep" data-role="talk-asleep"><Icon name="moon" /><p>{firstLine(s.lastAnswer) || firstLine(s.lastPrompt) || t('talks.sleepSay')}</p><button type="button" className="mt-btn" data-action="talk-wake" disabled={!!s.waking} onClick={() => wakeSession(s.sessionId)}>{t(s.waking ? 'read.waking' : 'talks.menu.wake')}</button></div>;
}

// 묻는 것: 열린 결정·확인 카드(고르면 바로 답이 간다)와 오류. 터미널 질문은 읽기 화면의 노란 줄이 맡는다
function AskBox({ s, st, card, more, onSent }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (st.k !== 'turn' || st.why === 'ask') return null;
  const run = (fn, sends) => async () => {
    if (busy) return; setBusy(true); markInteracted(s.sessionId);
    try { const r = await fn(); if (r && r.held) toast(t(heldToast(r.when), { name: s.name, n: r.waiting || 1 })); if (sends) onSent(); } catch (e) { toast(t('decisions.fail', { error: errText(e) }), 'error'); }
    setBusy(false);
  };
  if (st.why === 'error') return (
    <div className="mt-tk-ask" data-role="talk-ask" data-why="error"><b>{t('talks.errorAsk')}</b>
      <div className="op"><button type="button" data-action="talk-go-on" disabled={busy} onClick={run(() => api.call('session.send', { target: [s.sessionId], text: t('talks.goOnText'), source: 'bar', from: 'pane' }), true)}>{t('talks.goOn')}</button></div></div>
  );
  const word = (c) => c.text || t({ ok: 'userTasks.ok', fail: 'userTasks.fail', did: 'userTasks.did' }[c.act]);
  const pick = (c) => (c.act === 'answer' ? answerDecision(card.id, c.value) : checkDecision(card.id, c.act === 'ok'));
  return (
    <div className="mt-tk-ask" data-role="talk-ask" data-why="card" data-card={card.id}>
      <b data-role="talk-question">{card.question}</b>{card.why ? <span className="y">{card.why}</span> : null}
      <div className="op">{choicesOf(card).map((c) => <button key={c.key} type="button" data-action="talk-option" data-option={c.value || c.act} disabled={busy} onClick={run(() => pick(c), true)}>{word(c)}{c.rec ? <i>{t('userTasks.rec')}</i> : null}</button>)}</div>
      <div className="ft"><span>{t(card.auto ? 'talks.byBoard' : 'talks.bySession')}{more > 0 ? ` · ${t('talks.moreCards', { n: more })}` : ''}</span><button type="button" data-action="talk-ignore" title={t('decisions.ignoreTitle')} disabled={busy} onClick={run(() => ignoreDecision(card.id), false)}>{t('decisions.ignore')}</button></div>
    </div>
  );
}

// ---------- 입력칸 ----------
function TalkInput({ s, st, onSent, onType }) {
  const t = useT();
  const id = s.sessionId, taRef = useRef(null);
  const [text, setText] = useState(() => draftOf(id)), [busy, setBusy] = useState(false);
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate();
  const voice = useVoice({ text, setText, taRef, inline: false, context: () => ({ sessionId: id }) });
  const canSteer = !steerBlock(s), off = st.k === 'off';
  useEffect(() => { saveDraft(id, text); }, [id, text]);
  useLayoutEffect(() => { const el = taRef.current; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, TA_MAX) + 'px'; }, [text]);
  async function send(steer) {
    if (off || !enterSend(gate.current)) return;
    let ok = false, mark = -1;
    try {
      let cur = text;
      if (voice.active) { const fin = await voice.finish(); if (!fin.ok) return; cur = voice.current(); }
      if (!cur.trim()) return;
      mark = sendMark(gate.current); setBusy(true); markInteracted(id);
      const r = await api.call('session.send', { target: [id], text: cur, ...(steer && canSteer && s.state === 'working' ? { steer: true } : {}), source: 'bar', from: 'pane' });
      const fell = steerFellBack(r && r.deliveries); if (fell.length) toast(t('cmdSteer.fell', { names: '@' + s.name, why: t(`cmdSteer.why_${fell[0].why}`) }));
      ok = true; onSent();
    } catch (e) { toast(t('cmd.sendFailed', { error: errText(e) }), 'error'); } finally { setBusy(false); if (leaveSend(gate.current, mark, ok)) { setText(''); saveDraft(id, ''); } }
  }
  const put = (add) => { const el = taRef.current, a = el ? [el.selectionStart, el.selectionEnd] : null; setText((c) => { const r = insertAt(c, a ? a[0] : c.length, a ? a[1] : c.length, add); requestAnimationFrame(() => { if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(r.caret, r.caret); } }); return r.text; }); noteEdit(gate.current); };
  const upload = (files) => { toast(t('upload.uploading', { n: files.length })); uploadFiles(files).then((p) => { put(pathsText(p)); toast(t('upload.done', { n: p.length })); }, (e) => toast(t('upload.failed', { error: e.message }), 'error')); };
  const desktop = !isWeb && typeof window !== 'undefined' && window.mt && typeof window.mt.clipPaste === 'function';
  const pasteDesktop = () => window.mt.clipPaste().then((r) => { // 파일과 캡처한 그림은 경로로 넣는다(터미널에 붙이는 것과 같다)
    if (!r) return;
    if (r.kind === 'error') toast(t('desktopPaste.tooBig'), 'error');
    else if (r.kind === 'files') { if (r.folders) toast(t(r.paths.length ? 'desktopPaste.foldersSkipped' : 'desktopPaste.foldersOnly', { n: r.folders })); if (r.paths.length) put(pastePathsText(r.paths)); } else if (r.kind === 'image') put(pastePathsText([r.path]));
  }, (e) => toast(t('desktopPaste.failed', { error: e.message }), 'error'));
  const key = (e) => {
    const x = e.nativeEvent; if (x.isComposing) return;
    if (isNewlineKey(e)) { if (!e.altKey) return; e.preventDefault(); let ok = false; try { ok = document.execCommand('insertText', false, '\n'); } catch {} if (!ok) { const el = e.target, r = insertNewline(el.value, el.selectionStart, el.selectionEnd); setText(r.text); requestAnimationFrame(() => el.setSelectionRange(r.caret, r.caret)); } return; }
    const k = sendKey(x); if (k) { e.preventDefault(); if (k === 'send') send(e.ctrlKey || e.metaKey); return; }
    if (e.key === 'Escape') e.target.blur();
  };
  return (
    <div className="mt-tk-in" data-role="talk-input" data-has={text.trim() ? '1' : undefined}>
      <VoiceInterim voice={voice} />
      <VoiceButton voice={voice} className="ib" />
      <textarea ref={taRef} className="mt-tk-text" rows={1} value={text} disabled={off} placeholder={inputHint(s, st, canSteer, t)} aria-label={t('talks.in.label', { name: s.name })} spellCheck={false} data-field="talk-text"
        onChange={(e) => { noteEdit(gate.current); setText(e.target.value); onType(); }} onKeyDown={key}
        onPaste={(e) => { if (wantsDesktopPaste(e.clipboardData, { desktop })) { e.preventDefault(); pasteDesktop(); return; } const f = isWeb ? filesOf(e.clipboardData) : []; if (f.length) { e.preventDefault(); upload(f); } }}
        onDragOver={(e) => { if (isWeb && hasFiles(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }} onDrop={(e) => { const f = isWeb ? filesOf(e.dataTransfer) : []; if (f.length) { e.preventDefault(); upload(f); } }} />
      <button type="button" className="ib send" data-action="talk-send" aria-label={t('cmd.send')} title={t('cmd.send')} disabled={busy || off} onClick={() => send(false)}><Icon name="arrowUp" /></button>
    </div>
  );
}
