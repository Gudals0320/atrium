// 휴대폰의 "내 대화"(PC MyTalks.jsx와 같은 세션·차례·상태). 첫 화면은 고른 세션(★) 모두의 카드, 누르면 그 대화가 화면 가득 열린다.
// - 대화 화면: 위에 뒤로(모두)와 이름, 전환 단추(모두 보인다), 아래가 옆으로 넘어가는 대화 줄. 한 번 밀면 하나씩
// - 밀기: 세로로 먼저 움직이면 글 스크롤, 옆으로 넘치는 표·코드 위에서는 대화 대신 그것이 움직인다(쪽 전체가 touch-action: pan-y라 여기서 직접 민다). 화면 왼쪽 끝 24px에서 시작하면 받지 않는다(iOS의 뒤로 가기)
// - 살려 두는 대화는 지금 것과 양옆 하나씩. 판에 "연 세션"으로 알리는 것(전달 이벤트, 저절로 잠재우지 않기)은 지금 것 하나다. 터미널도 지금 것에만 붙인다
// - 여기서 보낸 글은 터미널에 친 글처럼 그 세션의 결정·확인 카드를 닫는다(session.send from:'pane')
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useMobile, call, cardActed, putSessionDeliveries, deliveryMark } from './mobile-store.js';
import { talksOf, crewCounts, CHANNEL_MAX, channelCount, talkCard, talkState, askPending, longestTurn, stripCols, coverOf, flingTo, clamp, glideMs, easeOut, rubber, EDGE_PX, SWIPE_V } from './lib/my-talks.js';
import { stateWords, nowLine, inputHint } from './lib/talk-text.js';
import { useTalkVer, useTalkTerm, setTalkTerm, hasDraft, draftOf, saveDraft, placeOf } from './talk-store.js';
import { TermPane, AskCompact, KeyBar, InputRow, QueueList, SessionInfo, useScheds, setStar } from './MobileSession.jsx';
import { detailFetcher } from './lib/mobile-deliveries.js';
import { detailStale, askNow, needsYou, isLive as awake, readFlag, KEYS_OPEN_KEY } from './lib/mobile.js';
import { keyQueue } from './lib/phone.js';
import { canRead, isAsking } from './lib/read-view.js';
import { newDraftGate } from './lib/draft-send.js';
import { ReadView, FaceSwitch } from './ReadView.jsx';
import { AskBox } from './TalkAsk.jsx';
import { useSessionMute } from './PhonePush.jsx';
import { markInteracted, enterSession } from './touch.js';
import { Icon } from './lib/icons.jsx';
import { useT, errText } from './lib/i18n.js';
import './mobile-talks.css';

const HINT = { 'talks.in.sleep': 'talks.in.sleepP', 'talks.in.ask': 'talks.in.askP', 'talks.in.work': 'talks.in.workP' }; // 휴대폰 입력칸은 좁아 짧은 글로
// 보기를 아는 질문인가(모르면 숫자 단추를 어림으로 세우지 않는다)
const asksHere = (a) => (Array.isArray(a.choices) && a.choices.length > 0) || (Array.isArray(a.questions) && a.questions.length === 1 && (a.questions[0].options || []).length > 0);
const DWELL_MS = 1000, BACK_MS = 1500, SLOP = 8;
const store = () => { try { return localStorage; } catch { return null; } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wsNameOf = (ws, key) => { const w = ws.find((x) => x.key === key); return w ? w.name : key ? String(key).split('/').filter(Boolean).slice(-1)[0] : ''; };
const D = { back: 'm15 18-6-6 6-6', star: 'm12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z', x: 'M6 6l12 12M18 6 6 18' };
const Ic = ({ d }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={D[d]} /></svg>;
const reads = (s) => canRead(s) || s.billing === 'sdk';
function useNow(ms) { const [n, set] = useState(Date.now()); useEffect(() => { const h = setInterval(() => set(Date.now()), ms); return () => clearInterval(h); }, [ms]); return n; }

// 칸마다의 상태(첫 화면, 전환 단추, 아래 탭의 수가 같은 값을 본다)
export const talkTurns = (rows, cards) => [...rows.values()].filter((s) => s.channel && talkState(s, talkCard(cards, s.sessionId)).k === 'turn').length;
function useTalks() {
  const rows = useMobile((m) => m.rows), cards = useMobile((m) => m.cards), ws = useMobile((m) => m.workspaces), groups = useMobile((m) => m.groups);
  useTalkVer();
  return useMemo(() => {
    const list = talksOf(rows.values(), { workspaces: ws, groups }), card = list.map((s) => talkCard(cards, s.sessionId)), crew = crewCounts(rows.values()), states = list.map((s, i) => talkState(s, card[i], crew.get(s.sessionId))), many = new Map();
    for (const s of list) many.set(s.workspaceKey, (many.get(s.workspaceKey) || 0) + 1);
    return { list, card, cards, states, top1: longestTurn(states), name: (s) => wsNameOf(ws, s.workspaceKey), dup: (s) => many.get(s.workspaceKey) > 1 };
  }, [rows, cards, ws, groups]);
}
const size = (n) => (n <= 4 ? 'n4' : n <= 6 ? 'n6' : n <= 8 ? 'n8' : 'n12');
const cls = (v, i, s) => v.states[i].k + (v.top1 === i ? ' top1' : '') + (v.dup(s) ? ' dup' : '');
const Pen = () => { const t = useT(); return <span className="dr" data-role="talk-draft" aria-label={t('talks.draft')}><Icon name="pen" /></span>; };

// ---------- 첫 화면: 고른 세션 모두 ----------
export function TalkCards({ onOpen, onAdd }) {
  const t = useT();
  const v = useTalks(), now = useNow(15000), n = v.list.length;
  if (!n) return <div className="mt-tp-none" data-role="talks-empty"><b>{t('talks.emptyHead')}</b><p>{t('talks.emptyPhone')}</p><button type="button" className="mt-mp-btn pri" data-action="talks-add-first" onClick={onAdd}>{t('talks.add')}</button></div>;
  return (
    <div className={`mt-tp-all ${size(n)}${n > 12 ? ' more' : ''}`} data-role="talks-all" data-n={n}>
      {v.list.map((s, i) => { const st = v.states[i], w = stateWords(st, now, t), soon = askPending(s, st), line = nowLine(s, st, v.card[i], t), said = st.k !== 'turn' && !soon && (n <= 6 || st.k !== 'work') && s.said; return (
        <button key={s.sessionId} type="button" className={`mt-tp-card ${cls(v, i, s)}`} data-role="talk-card" data-session={s.sessionId} data-name={s.name} data-state={st.k} onClick={() => onOpen(s.sessionId)}>
          <span className="a"><i className={`mt-tk-dot ${st.k}`} /><b className="pj">{v.name(s)}</b><span className="nm"><span>{s.name}</span></span>{hasDraft(s.sessionId) ? <Pen /> : null}<span className={`w${soon && n > 8 ? ' soon' : ''}`}>{soon && n > 8 ? t('talks.soon') : <>{w.word} <b>{w.time}</b></>}</span></span>
          <span className="q"><i>{t('talks.told')}</i><span>{s.told ? s.told.text : t('talks.toldNone')}</span></span>
          {n <= 10 ? <span className="n"><span>{soon ? t('talks.soon') : said || line}</span></span> : null}
          {said && st.k === 'work' ? <span className="q now"><i>{t('talks.now')}</i><span>{line}</span></span> : null}
        </button>
      ); })}
    </div>
  );
}

// ---------- 대화 더하기 ----------
export function TalkPicker({ onClose }) {
  const t = useT();
  const rows = useMobile((m) => m.rows), ws = useMobile((m) => m.workspaces), now = useNow(15000);
  const [q, setQ] = useState(''), w = q.trim().toLowerCase(), crew = crewCounts(rows.values());
  const list = [...rows.values()].filter((s) => s.kind !== 'shell' && (!w || `${s.name} ${wsNameOf(ws, s.workspaceKey)}`.toLowerCase().includes(w))).sort((a, b) => !!a.parentSessionId - !!b.parentSessionId || (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
  return (
    <div className="mt-mp-sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mt-mp-sheet mt-tp-pick" data-role="talks-picker" role="dialog" aria-label={t('talks.pickHead')}>
        <div className="mt-mp-sheet-h"><h3>{t('talks.pickHead')} <small data-role="talks-count">{channelCount(rows.values())}/{CHANNEL_MAX}</small></h3><button type="button" className="mt-mp-ib" data-action="talks-pick-close" aria-label={t('common.close')} onClick={onClose}><Ic d="x" /></button></div>
        <input type="search" className="mt-mp-field" data-field="talks-search" value={q} placeholder={t('talks.search')} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} />
        {list.map((s) => { const x = stateWords(talkState(s, null, crew.get(s.sessionId)), now, t); return <button key={s.sessionId} type="button" className={s.channel ? 'on' : ''} data-action="talks-pick" data-name={s.name} aria-pressed={!!s.channel} onClick={() => setStar(s, !s.channel)}><Ic d="star" /><b>{wsNameOf(ws, s.workspaceKey)}</b><span className="nm">{s.name}</span><span className="w">{x.word}</span></button>; })}
        {!list.length ? <div className="mt-mp-empty small">{t('talks.pickNone')}</div> : null}
      </div>
    </div>
  );
}

// ---------- 대화 화면 ----------
// id: 열린 세션, onGo(id): 넘어갔다(주소를 바꾼다), out: 닫히는 중(움직임이 끝날 때까지만 남는다)
export function TalkConv({ id, out, onGo, onBack, scale, bump }) {
  const t = useT();
  const v = useTalks(), n = v.list.length, now = useNow(15000);
  const at = Math.max(0, v.list.findIndex((s) => s.sessionId === id)), s = v.list[at];
  const ids = v.list.map((x) => x.sessionId), idKey = ids.join();
  const [info, setInfo] = useState(false);
  const strip = useRef(new Map()), nav = useRef(null);
  // 단추 묶음은 네 줄 높이까지다(열여섯). 그보다 많으면 묶음이 구르고 지금 대화의 단추를 늘 보이게 둔다
  const seenIn = useRef(false);
  useLayoutEffect(() => { const el = nav.current, b = strip.current.get(id); if (!el || !b || el.scrollHeight <= el.clientHeight + 1) return; const top = b.offsetTop - (el.clientHeight - b.offsetHeight) / 2; el.scrollTo({ top, behavior: seenIn.current && !calm() ? 'smooth' : 'auto' }); seenIn.current = true; }, [id, idKey]);
  const dwell = useRef(0), L = useRef({}); Object.assign(L.current, { ids, n, at, onGo, out });
  const touch = useCallback((x) => { const m = L.current.rows && L.current.rows.get(x); if (m && (m.unseen || m.unseenSub)) call('session.markSeen', { session: x }).catch(() => {}); enterSession(x); }, []);
  L.current.rows = useMobile((m) => m.rows);
  // 밀어서 온 칸은 1초 머물러야 새 답이 꺼진다. 카드나 단추를 눌러 온 것은 누른 것이다
  const stay = useCallback((x) => { clearTimeout(dwell.current); dwell.current = setTimeout(() => { if (!L.current.out && L.current.ids[L.current.at] === x && !document.hidden) touch(x); }, DWELL_MS); }, [touch]);
  useEffect(() => { touch(id); return () => clearTimeout(dwell.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = !!s && !!(s.unseen || s.unseenSub); // 보고 있는 동안 온 답, 페이지로 돌아왔을 때도 1초
  useEffect(() => { if (!fresh || out) return undefined; stay(id); const on = () => { if (!document.hidden) stay(id); }; document.addEventListener('visibilitychange', on); return () => document.removeEventListener('visibilitychange', on); }, [fresh, id, out, stay]);
  const cover = (pos) => L.current.ids.forEach((x, i) => { const el = strip.current.get(x); if (!el) return; const c = coverOf(i, clamp(pos, 0, L.current.n - 1), 1); el.style.setProperty('--l', c.l * 100 + '%'); el.style.setProperty('--r', c.r * 100 + '%'); });
  const sw = useSwipe(L, { at, n, idKey, cover, settled: (i, how) => { const x = L.current.ids[i]; if (!x) return; if (i !== L.current.at) L.current.onGo(x); if (how === 'swipe') stay(x); } });
  useLayoutEffect(() => { cover(sw.pos()); });
  const pick = (i) => { touch(ids[i]); if (document.activeElement) document.activeElement.blur(); sw.go(i); if (i !== at) onGo(ids[i]); };
  const mute = useSessionMute(s ? s.sessionId : null), scheds = useScheds(s ? s.sessionId : null, !!s && s.kind !== 'shell' && !out);
  const term = useTalkTerm(s ? s.sessionId : ''), face = s && canRead(s) && awake(s);
  useEffect(() => { setInfo(false); }, [id]);
  if (!s) return null;
  return (
    <div className={`mt-tp${out ? ' out' : ''}`} data-role="talks-conv" data-session={s.sessionId} data-at={at} data-n={n} inert={out}>
      <header className="mt-mp-shead">
        <button type="button" className="mt-mp-back" data-action="mp-back" aria-label={t('talks.all')} onClick={onBack}><Ic d="back" /><span>{t('talks.all')}</span></button>
        <div className="mt-mp-title" role="button" tabIndex={0} data-action="mp-info" aria-expanded={info} onClick={() => setInfo((x) => !x)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setInfo((x) => !x); } }}><b><span className="nm" data-role="talk-title">{v.name(s)}</span></b><span>{s.name}</span></div>
        {face ? <FaceSwitch className="phone" on={!term} onPick={(r) => setTalkTerm(s.sessionId, r ? null : 'keep')} /> : null}
      </header>
      <nav ref={nav} className={`mt-tp-strip ${size(n)}${n > 16 ? ' roll' : ''}`} style={{ gridTemplateColumns: `repeat(${stripCols(n)}, minmax(0, 1fr))` }} data-role="talks-strip" hidden={n < 2}>
        {v.list.map((x, i) => { const st = v.states[i], w = stateWords(st, now, t), soon = askPending(x, st); return (
          <button key={x.sessionId} type="button" ref={(el) => { if (el) strip.current.set(x.sessionId, el); else strip.current.delete(x.sessionId); }} className={`${cls(v, i, x)}${i === at ? ' on' : ''}`} data-role="talk-cell" data-name={x.name} data-state={st.k} aria-pressed={i === at}
            aria-label={[v.name(x), x.name, soon ? t('talks.soon') : w.word, soon ? '' : w.time, hasDraft(x.sessionId) ? t('talks.draft') : ''].filter(Boolean).join(', ')} onClick={() => pick(i)}>
            <span className="a"><b className="pj">{v.dup(x) ? x.name : v.name(x)}</b><span className="nm"><span>{v.dup(x) ? v.name(x) : x.name}</span></span></span>
            <span className="b"><i className={`mt-tk-dot ${st.k}`} />{soon ? '…' : st.k === 'crew' ? t('talks.st1.crew') : w.time || w.word}{hasDraft(x.sessionId) ? <Pen /> : null}</span>
            <i className="vis" aria-hidden="true"><i /></i>
          </button>
        ); })}
      </nav>
      <div className="mt-tp-slide" ref={sw.box} {...sw.on} data-role="talks-slide">
        {info ? <SessionInfo s={s} sub={[v.name(s), s.model].filter(Boolean).join(' · ')} t={t} onClose={() => setInfo(false)} mute={s.kind !== 'shell' ? mute : null} scheds={scheds} /> : null}
        <div className="mt-tp-track" ref={sw.track}>
          {/* 차례는 CSS order로: DOM 자리를 옮기면 스크롤이 맨 위로 돌아간다(MyTalks.jsx와 같다) */}
          {v.list.map((x, i) => [x, i]).sort((a, b) => (a[0].sessionId < b[0].sessionId ? -1 : 1)).map(([x, i]) => (
            <section key={x.sessionId} className="mt-tp-page" style={{ order: i }} data-role="mp-talk" data-talk={x.sessionId} data-name={x.name} data-live={sw.live(i) ? '1' : undefined} inert={i !== at}>
              {sw.live(i) ? <TalkPage s={x} st={v.states[i]} card={v.card[i]} more={v.cards.filter((d) => d.sessionId === x.sessionId && !d.deferred && (d.kind === 'decide' || d.kind === 'check')).length - 1} cur={i === at && !out} touch={touch} scale={scale} bump={bump} /> : null}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// 옆으로 넘쳐 스스로 움직이는 칸(표, 코드)
function sideways(el, root) { for (let x = el; x && x !== root; x = x.parentElement) if (x.scrollWidth > x.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(x).overflowX)) return x; return null; }
// 손가락을 따라 옆으로. 자리는 쪽 수로 센다
function useSwipe(L, { at, n, idKey, cover, settled }) {
  const box = useRef(null), track = useRef(null);
  const m = useRef({ pos: at, tgt: at, af: 0, g: null, moved: false }).current;
  const [near, setNear] = useState([at, at]); // 살려 둘 쪽의 가운데 [지금, 가는 곳]
  const live = useRef(null); live.current = { cover, settled };
  const f = useMemo(() => {
    const put = (p) => { m.pos = p; if (track.current) track.current.style.transform = `translate3d(${-p * 100}%, 0, 0)`; live.current.cover(p); };
    const see = (a, b) => setNear((o) => (o[0] === a && o[1] === b ? o : [a, b]));
    const stop = () => cancelAnimationFrame(m.af);
    const glide = (to, how) => {
      stop(); m.tgt = to; const from = m.pos, d = to - from; see(clamp(Math.round(from), 0, L.current.n - 1), to);
      const end = () => { put(to); see(to, to); live.current.settled(to, how); };
      if (calm() || Math.abs(d) < 0.002) { end(); return; }
      const t0 = performance.now(), ms = glideMs(d);
      const step = (x) => { const k = clamp((x - t0) / ms, 0, 1); if (k >= 1) { end(); return; } put(from + d * easeOut(k)); m.af = requestAnimationFrame(step); };
      m.af = requestAnimationFrame(step);
    };
    const onPointerDown = (e) => {
      m.moved = false;
      if (e.button || L.current.n < 2 || m.g || !e.isPrimary || (e.pointerType !== 'mouse' && e.clientX < EDGE_PX)) return;
            if (e.target.closest('textarea, input, .xterm, .mt-ms-info, [data-role=mp-termbox], [data-role=mp-keys], [data-role=mp-photos]')) return;
      if (e.pointerType === 'mouse') return; // 마우스는 글을 긁는다. 넘기기는 위 단추로
      m.g = { id: e.pointerId, x: e.clientX, y: e.clientY, p: m.pos, on: false, wide: sideways(e.target, box.current), lx: e.clientX, t: performance.now(), v: 0 };
    };
    const onPointerMove = (e) => {
      const g = m.g; if (!g || e.pointerId !== g.id) return;
      if (!g.on) {
        const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.hypot(dx, dy) < SLOP) return;
        if (Math.abs(dx) <= Math.abs(dy)) { m.g = null; return; }
        if (g.wide) { g.on = 'wide'; g.p = g.wide.scrollLeft; g.x = e.clientX; m.moved = true; try { box.current.setPointerCapture(g.id); } catch {} return; }
        g.on = true; stop(); g.p = m.pos; g.x = e.clientX; m.moved = true; try { box.current.setPointerCapture(g.id); } catch {}
      }
      if (g.on === 'wide') { g.wide.scrollLeft = g.p - (e.clientX - g.x); return; }
      const x = performance.now(); g.v = 0.6 * g.v + 0.4 * (e.clientX - g.lx) / Math.max(1, x - g.t); g.lx = e.clientX; g.t = x;
      put(rubber(g.p - (e.clientX - g.x) / box.current.clientWidth, L.current.n));
    };
    const drop = (e) => {
      const g = m.g; if (!g || (e && e.pointerId !== g.id)) return; m.g = null; if (g.on !== true) return;
      const from = Math.round(g.p), v = performance.now() - g.t > 80 ? 0 : g.v; // 멈췄다 놓으면 자리로만
      glide(clamp(flingTo(m.pos, v, 1, L.current.n, SWIPE_V), Math.max(0, from - 1), Math.min(L.current.n - 1, from + 1)), 'swipe');
    };
    const onClickCapture = (e) => { if (m.moved) { m.moved = false; e.preventDefault(); e.stopPropagation(); } };
    return { put, go: (i) => glide(i, 'tap'), pos: () => m.pos, stop, on: { onPointerDown, onPointerMove, onPointerUp: drop, onPointerCancel: drop, onClickCapture } };
  }, [L, m]);
  // 열 때, 밖에서 바뀔 때(알림), 차례나 수가 바뀔 때는 곧바로 그 자리로
  const key = useRef(null);
  useLayoutEffect(() => { const same = key.current === idKey; key.current = idKey; if (same && (m.tgt === at || m.g)) return; f.stop(); m.tgt = at; f.put(at); setNear([at, at]); }, [at, idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => f.stop(), [f]);
  return { ...f, box, track, live: (i) => near.some((c) => Math.abs(i - c) <= 1) };
}

const ASK = {
  answer: (id, answer) => call('decision.answer', { id, answer }, { kind: 'todo' }).then((r) => { cardActed(id, 'decision.answer'); return r; }),
  check: (id, ok) => call('decision.check', { id, ok }, { kind: 'todo' }).then((r) => { cardActed(id, 'decision.check'); return r; }),
  ignore: (id) => call('decision.ignore', { id }, { kind: 'todo' }).then((r) => { cardActed(id, 'decision.ignore'); return r; }),
  send: (id, text) => call('session.send', { target: [id], text }, { kind: 'send' }),
};
// cur: 지금 보는 쪽(판에 연 세션으로 알리고, 터미널을 붙인다)
function TalkPage({ s, st, card, more, cur, touch, scale, bump }) {
  const t = useT();
  const id = s.sessionId, term = useTalkTerm(id), asking = isAsking(s), alive = awake(s), sdk = s.billing === 'sdk';
  const [detail, setDetail] = useState(null), [down, setDown] = useState(0), [keysOpen, setKeysRaw] = useState(() => readFlag(store(), KEYS_OPEN_KEY));
  const setKeysOpen = (v) => { setKeysRaw(v); try { store().setItem(KEYS_OPEN_KEY, v ? '1' : '0'); } catch {} };
  const [draft, setDraft] = useState(() => draftOf(id)); useEffect(() => { saveDraft(id, draft); }, [id, draft]);
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate();
  const fetcher = useMemo(() => detailFetcher(() => { const since = deliveryMark(); call('phone.session', { session: id, brief: true }).then((d) => { setDetail(d); putSessionDeliveries(id, d.deliveries, since); }).catch(() => {}); }), [id]);
  useEffect(() => { // 판에 연 세션으로 알린다(SessionScreen과 같다: 전달 이벤트, 보는 중, 떠나면 닫기)
    if (!cur) return undefined;
    const say = (on) => api.call('board.viewing', on ? { focus: id, close: [id], inputAgoMs: 0 } : { focus: null, close: [] }).catch(() => {});
    say(true); fetcher.now(); const iv = setInterval(() => say(true), 30000), off = api.on('$open', () => fetcher.now());
    return () => { clearInterval(iv); off(); fetcher.stop(); say(false); api.call('phone.close').catch(() => {}); };
  }, [cur, id, fetcher]);
  const prev = useRef(s); useEffect(() => { if (cur && detailStale(prev.current, s)) fetcher.now(); prev.current = s; }, [s, cur, fetcher]);
  useEffect(() => { if (term !== 'ask' || asking) return undefined; const h = setTimeout(() => setTalkTerm(id, null), BACK_MS); return () => clearTimeout(h); }, [term, asking, id]);
  const keys = useMemo(() => keyQueue((list) => call('session.keys', { session: id, keys: list }, { kind: 'keys' }), (e) => { if (e.code !== 'disconnected') toast(t('phoneKeys.failed', { error: errText(e) }), 'error'); }), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const press = (k) => { markInteracted(id); touch(id); keys.push(k); if (needsYou(s)) fetcher.after(700); };
  const showTerm = alive && !sdk && (!canRead(s) || !!term), need = needsYou(s);
  const a = askNow(s, detail), here = cur && need && !showTerm && a && s.state !== 'trust_wait' && asksHere(a); // 보기를 아는 질문은 여기서 답한다. 아니면 노란 줄의 "터미널에서 답하기"
  const sent = () => setDown((x) => x + 1);
  const ask = here ? <div className="mt-tp-ask" data-role="talk-ask" data-why="ask"><AskCompact s={s} a={a} t={t} press={press} /></div> : <AskBox key={card ? card.id : st.why || ''} s={s} st={st} card={card} more={more} acts={ASK} onSent={sent} />;
  return (
    <>
      <div className="mt-ms-termarea reading" data-role="mp-termview" data-face={showTerm ? 'term' : 'read'} onPointerDown={() => { if (s.unseen) touch(id); }} onWheel={() => { if (s.unseen) touch(id); }}>
        {showTerm ? (cur ? <TermPane s={s} scale={scale} direct={false} onDirectEnd={() => {}} /> : null)
          : reads(s) ? <ReadView s={s} className="phone" error={detail && detail.error} place={placeOf(id)} down={down} ask={ask} answered={!!here} onTerminal={sdk ? undefined : () => { setTalkTerm(id, 'ask'); touch(id); }} />
          : <div className="mt-mp-cover mt-ms-cover" data-role="mp-asleep"><p>{t(s.state === 'exited' ? 'phone.exited' : 'phone.asleep')}</p>{s.state === 'sleeping' ? <button type="button" className="mt-mp-btn pri" data-action="mp-wake" onClick={() => call('session.wake', { session: id }).catch((e) => toast(errText(e), 'error'))}>{s.waking ? t('phone.waking') : t('phone.wake')}</button> : null}</div>}
      </div>
      {showTerm || !reads(s) ? ask : null}
      {cur ? <QueueList id={id} /> : null}
      {showTerm && cur ? <KeyBar need={need} open={keysOpen} setOpen={setKeysOpen} onKey={press} bump={bump} /> : null}
      {st.k !== 'off' ? <InputRow s={s} text={draft} setText={(x) => { setDraft(x); if (s.unseen) touch(id); }} gate={gate.current} from="pane" onSent={() => { saveDraft(id, ''); sent(); }} hint={t(HINT[inputHint(s, st, false, (k) => k)] || 'talks.in.say')} /> : null}
    </>
  );
}
