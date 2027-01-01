// u480f98: 할 일 카드 → "대화에서 보기". 카드 머리의 작은 단추(JumpBtn)를 누르면 그 카드가 나온 답 자리로 대화를 다시 짜서 보인다.
// - PC: 할 일 목록 옆 큰 패널(ConvoJumpHost). 목록은 열린 채로 둔다. 자리는 lib/convo-jump.js panelBox(오른쪽 → 왼쪽 → 목록 위에 겹침, 화면 밖으로 안 나감).
//   Esc(가장 먼저 잡아 목록은 닫지 않는다)나 패널·목록 바깥 누르기로 닫는다.
// - 휴대폰: 화면 가득 시트(뒤로 가기로 닫는다, history 한 칸). 아래 카드 몸통은 휴대폰 홈 카드(MobileApp.jsx TodoCard)를 그대로.
// - 몸통: 사람 글은 오른쪽 말풍선, AI 답은 왼쪽 마크다운, 잇단 도구는 "도구 n개" 한 줄(펼치기, SdkView.jsx ToolGroup), 생각·판 알림은 접힘, 중단·명령 줄은 흐린 한 줄.
//   닻 답에 왼쪽 띠, 카드 질문과 가장 닮은 문장을 잠깐 밝히고(1.8초) 옅게 남긴다(CSS Highlight API, 글을 고치지 않는다), 화면 가운데로.
//   닻 뒤에 "이 카드 뒤에 메시지 n개" 줄, 떠 있는 "카드 자리로"·"맨 아래(지금)", 위로 올리면 앞 턴을 더 싣고, 열려 있는 동안 새 메시지를 이어 붙인다.
// - 아래: 카드 몸통(PC Decisions.jsx DecisionRow). 답하면 패널은 그대로 두고 "답함" 줄. 카드는 목록에서도 빠진다.
// - 판 API session.convo(backend/src/convo-jump.mjs). 순수 함수와 시험은 lib/convo-jump.js, app/test/convo-jump-lib.test.mjs
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import './convo-jump.css';
import { api } from './api.js';
import { useStore, getState, goSession } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { Markdown } from './Markdown.jsx';
import { ToolGroup } from './SdkView.jsx';
import { KindIcon } from './SessionNode.jsx';
import { stateColor } from './lib/kinds.js';
import { STATE_LABEL } from './lib/labels.js';
import { jumpOf, convoItems, bestSpan, mergeTail, mergeHead, panelBox } from './lib/convo-jump.js';

// ---------- 연 카드 하나(모듈 상태) ----------
let cur = null;
const subs = new Set();
const emit = () => { for (const f of subs) f(); };
const sub = (f) => { subs.add(f); return () => subs.delete(f); };
export function openConvoJump(d, { host = null } = {}) {
  cur = { id: Number(d.id), sessionId: d.sessionId, name: d.name || '', question: d.question || '', host, rect: host ? host.getBoundingClientRect() : null, n: Date.now() };
  emit();
}
export function closeConvoJump() { if (cur) { cur = null; emit(); } }
export const useConvoJump = () => useSyncExternalStore(sub, () => cur, () => null);
export const InJumpCtx = createContext(false); // 패널 아래 카드 몸통에는 단추를 다시 달지 않는다
export const TODO_CLOSE = 'mt-todo-close'; // "판에서 열기"가 할 일 목록도 닫는다(Decisions.jsx DecisionPill이 듣는다)

const Bubble = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.5V11.5H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="M4.5 6.5h7M4.5 8.6h4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
);

// 카드 머리 오른쪽 위 단추. 셸·판 카드는 없음, 원격·다른 종류·기록 없음은 흐리게 + 까닭
export function JumpBtn({ d }) {
  const t = useT();
  const inside = useContext(InJumpCtx);
  const j = jumpOf(d);
  if (!j || inside) return null;
  const title = j.ok ? t('convoJump.btnTitle') : t('convoJump.btnOff', { why: t(`convoJump.why.${j.why}`) });
  return (
    <button type="button" className={`mt-cj-btn${j.ok ? '' : ' off'}`} data-action="convo-jump" data-why={j.ok ? undefined : j.why} aria-disabled={j.ok ? undefined : 'true'} title={title} aria-label={title}
      onClick={(e) => { e.stopPropagation(); if (!j.ok) return; openConvoJump(d, { host: e.currentTarget.closest('[data-cj-host]') }); }}>
      <Bubble />
    </button>
  );
}

// ---------- 자료 ----------
const POLL_MS = 2500;
function useConvo(id) {
  const [st, setSt] = useState({ phase: 'load' });
  const ref = useRef(st); ref.current = st;
  const busy = useRef({ older: false, tail: false });
  useEffect(() => {
    let live = true;
    api.call('session.convo', { card: id }).then((r) => {
      if (!live) return;
      if (!r || !r.ok) setSt({ phase: 'fail', why: (r && r.why) || 'unreadable', card: r && r.card });
      else setSt({ phase: 'ok', kind: r.kind, messages: r.messages || [], firstSeq: r.firstSeq, lastSeq: r.lastSeq, more: !!r.more, anchor: r.anchor, card: r.card, rev: 0 });
    }).catch((e) => { if (live) setSt({ phase: 'fail', why: 'unreadable', error: errText(e) }); });
    return () => { live = false; };
  }, [id]);
  // 열려 있는 동안 새 메시지(afterSeq부터 포함)
  useEffect(() => {
    if (st.phase !== 'ok') return undefined;
    const tick = async () => {
      const s = ref.current;
      if (busy.current.tail || document.hidden || s.phase !== 'ok' || s.lastSeq == null) return;
      busy.current.tail = true;
      try {
        const r = await api.call('session.convo', { card: id, afterSeq: s.lastSeq });
        const c = ref.current;
        if (r && r.ok && c.phase === 'ok') {
          const msgs = mergeTail(c.messages, r.messages || [], c.lastSeq);
          const same = msgs.length === c.messages.length && JSON.stringify(msgs.slice(-3)) === JSON.stringify(c.messages.slice(-3)) && JSON.stringify(r.anchor) === JSON.stringify(c.anchor) && JSON.stringify(r.card) === JSON.stringify(c.card);
          if (!same) setSt({ ...c, messages: msgs, lastSeq: r.lastSeq ?? c.lastSeq, anchor: r.anchor || c.anchor, card: r.card || c.card, rev: c.rev + 1 });
        }
      } catch { /* 다음 번에 */ } finally { busy.current.tail = false; }
    };
    const tm = setInterval(tick, POLL_MS);
    return () => clearInterval(tm);
  }, [id, st.phase]);
  const older = async () => {
    const s = ref.current;
    if (busy.current.older) return 'busy';
    if (s.phase !== 'ok' || !s.more || s.firstSeq == null) return false;
    busy.current.older = true;
    try {
      const r = await api.call('session.convo', { card: id, beforeSeq: s.firstSeq });
      const c = ref.current;
      if (r && r.ok && c.phase === 'ok') { setSt({ ...c, messages: mergeHead(r.messages || [], c.messages), firstSeq: r.firstSeq ?? c.firstSeq, more: !!r.more && (r.messages || []).length > 0 }); return true; }
    } catch { /* 그대로 */ } finally { busy.current.older = false; }
    return false;
  };
  return [st, older];
}

// ---------- 밝히기(CSS Custom Highlight API) ----------
const HL_FLASH = 'mt-cj-flash', HL_MARK = 'mt-cj-mark';
const canHL = () => typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined';
const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,pre,td,th,blockquote,div';
// 닻 답 안에서 질문과 가장 닮은 문장의 Range | null. 덩어리(문단·목록 줄)가 다르면 사이에 줄바꿈을 둔다(문장이 덩어리를 넘지 않게)
export function questionRange(el, question) {
  if (!el || !question) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const parts = [];
  let text = '';
  let lastBlock = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const blk = n.parentElement ? n.parentElement.closest(BLOCK) : null;
    if (parts.length && blk !== lastBlock) text += '\n';
    lastBlock = blk;
    parts.push({ n, start: text.length });
    text += n.nodeValue;
  }
  const sp = bestSpan(text, question);
  if (!sp) return null;
  const at = (i, end) => { for (let k = parts.length - 1; k >= 0; k--) { const p = parts[k]; if (end ? i > p.start : i >= p.start) return { node: p.n, off: Math.min(i - p.start, p.n.nodeValue.length) }; } return null; };
  const a = at(sp.start, false), b = at(sp.end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.off); r.setEnd(b.node, b.off);
  return { range: r, text: text.slice(sp.start, sp.end), score: sp.score };
}

const STICK = 80; // 맨 아래로 여기는 거리(px)

// ---------- 패널 ----------
function ConvoBody({ cur: c, phone, useCard, Card, onOpenSession, onClose, sess }) {
  const t = useT();
  const [st, older] = useConvo(c.id);
  const box = useRef(null);
  const hl = useRef({ timer: null, text: null, state: null });
  const [hlInfo, setHlInfo] = useState(null);
  const [view, setView] = useState({ bottom: true, anchorOut: false });
  const keep = useRef(null); // 앞 페이지를 실은 뒤 보던 자리
  const stuck = useRef(true);
  const items = useMemo(() => (st.phase === 'ok' ? convoItems(st.messages, { anchorSeq: st.anchor ? st.anchor.seq : null, after: st.anchor ? st.anchor.after : 0 }) : []), [st]);
  const anchorEl = () => (box.current ? box.current.querySelector('[data-cj-anchor="1"] .mt-cj-md') : null);
  const flash = (center = true) => {
    const el = anchorEl();
    if (!el || !box.current) return;
    const q = questionRange(el, c.question);
    if (center) {
      const target = q ? q.range.getBoundingClientRect() : el.getBoundingClientRect();
      const b = box.current.getBoundingClientRect();
      const h = Math.min(target.height, box.current.clientHeight);
      box.current.scrollTop += target.top - b.top - (box.current.clientHeight - h) / 2;
    }
    clearTimeout(hl.current.timer);
    if (!q) { setHlInfo({ state: 'none' }); return; }
    if (canHL()) {
      CSS.highlights.delete(HL_MARK);
      CSS.highlights.set(HL_FLASH, new Highlight(q.range));
      hl.current.timer = setTimeout(() => { CSS.highlights.delete(HL_FLASH); CSS.highlights.set(HL_MARK, new Highlight(q.range)); setHlInfo((v) => (v ? { ...v, state: 'mark' } : v)); }, 1800);
    }
    setHlInfo({ state: canHL() ? 'flash' : 'none', text: q.text });
  };
  useEffect(() => () => { clearTimeout(hl.current.timer); if (canHL()) { CSS.highlights.delete(HL_FLASH); CSS.highlights.delete(HL_MARK); } }, []);
  // 처음 실었을 때: 닻 자리로(없으면 맨 아래)
  const first = useRef(true);
  useLayoutEffect(() => {
    if (st.phase !== 'ok' || !box.current) return;
    if (first.current) {
      first.current = false;
      if (st.anchor && anchorEl()) { flash(true); stuck.current = false; }
      else { box.current.scrollTop = box.current.scrollHeight; stuck.current = true; }
      measure();
      return;
    }
    if (keep.current) { const k = keep.current; keep.current = null; box.current.scrollTop = k.top + (box.current.scrollHeight - k.h); }
    else if (stuck.current) box.current.scrollTop = box.current.scrollHeight;
    measure();
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  const measure = () => {
    const b = box.current;
    if (!b) return;
    const bottom = b.scrollHeight - b.scrollTop - b.clientHeight < STICK;
    const el = b.querySelector('[data-cj-anchor="1"]');
    let anchorOut = false;
    if (el) { const r = el.getBoundingClientRect(), bb = b.getBoundingClientRect(); anchorOut = r.bottom < bb.top + 20 || r.top > bb.bottom - 20; }
    setView((v) => (v.bottom === bottom && v.anchorOut === anchorOut ? v : { bottom, anchorOut }));
  };
  const onScroll = () => {
    const b = box.current;
    if (!b) return;
    stuck.current = b.scrollHeight - b.scrollTop - b.clientHeight < STICK;
    measure();
    if (b.scrollTop < 60 && st.phase === 'ok' && st.more && !keep.current) { keep.current = { top: b.scrollTop, h: b.scrollHeight }; older().then((ok) => { if (ok === false) keep.current = null; }); }
  };
  const toBottom = () => { const b = box.current; if (b) { b.scrollTop = b.scrollHeight; stuck.current = true; measure(); } };
  const s = sess;
  const kind = (st.phase === 'ok' && st.kind) || (s && (s.flavor || s.kind)) || 'claude';
  const name = (s && s.name) || c.name;
  const state = s && s.state;
  const openBoard = () => onOpenSession(c.sessionId);
  const failLine = st.phase === 'fail' ? t(`convoJump.why.${st.why}`, {}) : null;
  return (
    <>
      <div className="mt-cj-head">
        <span className="mt-cj-logo"><KindIcon kind={kind} state={state} /></span>
        <b className="mt-cj-name" title={name}>@{name}</b>
        {state ? <span className="mt-cj-dot" data-role="cj-state" data-state={state} title={STATE_LABEL[state] || state} style={{ background: stateColor(state) }} /> : null}
        <span className="mt-cj-sp" />
        <button type="button" className="mt-btn small" data-action="cj-open-board" disabled={!s} title={t('convoJump.openBoardTitle')} onClick={openBoard}>{t('convoJump.openBoard')}</button>
        <button type="button" className="mt-cj-x" data-action="cj-close" aria-label={t('common.close')} title={t('convoJump.closeTitle')} onClick={onClose}>×</button>
      </div>
      {st.phase === 'ok' && st.anchor && st.anchor.approx ? <div className="mt-cj-approx" data-role="cj-approx">{t('convoJump.approx')}</div> : null}
      {st.phase === 'ok' && !st.anchor && c.question ? <div className="mt-cj-approx" data-role="cj-noanchor">{t('convoJump.noAnchor')}</div> : null}
      <div className="mt-cj-body-wrap">
        <div className="mt-cj-body" ref={box} onScroll={onScroll} data-role="cj-body" data-hl={hlInfo ? hlInfo.state : undefined} data-hl-text={hlInfo && hlInfo.text ? hlInfo.text.slice(0, 200) : undefined} data-count={items.length}>
          {st.phase === 'load' ? <div className="mt-cj-empty" data-role="cj-loading">{t('convoJump.loading')}</div> : null}
          {st.phase === 'fail' ? (
            <div className="mt-cj-empty" data-role="cj-fail" data-why={st.why}>
              <span>{failLine}</span>
              {s ? <button type="button" className="mt-btn small" data-action="cj-fail-open" onClick={openBoard}>{t('convoJump.openBoard')}</button> : null}
            </div>
          ) : null}
          {st.phase === 'ok' && !items.length ? <div className="mt-cj-empty" data-role="cj-empty"><span>{t('convoJump.empty')}</span><button type="button" className="mt-btn small" onClick={openBoard} disabled={!s}>{t('convoJump.openBoard')}</button></div> : null}
          {st.phase === 'ok' && st.more ? <div className="mt-cj-older" data-role="cj-older">{t('convoJump.older')}</div> : null}
          {items.map((it) => <Item key={it.key} it={it} t={t} />)}
        </div>
        {st.phase === 'ok' && st.anchor && view.anchorOut ? <button type="button" className="mt-cj-float a" data-action="cj-to-anchor" onClick={() => { stuck.current = false; flash(true); measure(); }}>{t('convoJump.toAnchor')}</button> : null}
        {st.phase === 'ok' && !view.bottom ? <button type="button" className="mt-cj-float b" data-action="cj-to-bottom" onClick={toBottom}>{t('convoJump.toBottom')} ↓</button> : null}
      </div>
      <div className="mt-cj-card" data-role="cj-card">
        <CardFoot c={c} st={st} t={t} useCard={useCard} Card={Card} />
      </div>
    </>
  );
}

function Item({ it, t }) {
  switch (it.type) {
    case 'user': return <div className="mt-cj-msg user" data-role="cj-user">{it.text}</div>;
    case 'assistant': return (
      <div className={`mt-cj-msg assistant${it.anchor ? ' anchor' : ''}`} data-role="cj-answer" data-cj-anchor={it.anchor ? '1' : undefined} data-seq={it.seq}>
        {it.anchor ? <span className="mt-cj-anchor-tag" data-role="cj-anchor-tag">{t('convoJump.anchorTag')}</span> : null}
        <Markdown text={it.text} className="mt-cj-md" />
      </div>
    );
    case 'tools': return (
      <div className="mt-cj-tools" data-role="cj-tools" data-n={it.calls.length}>
        <ToolGroup g={it} />
        {it.thinks.length ? <details className="mt-cj-think in"><summary>{t('convoJump.thinkingN', { n: it.thinks.length })}</summary><div className="mt-cj-think-text">{it.thinks.join('\n\n')}</div></details> : null}
      </div>
    );
    case 'thinking': return <details className="mt-cj-think" data-role="cj-think"><summary>{t('convoJump.thinking')}</summary><div className="mt-cj-think-text">{it.text}</div></details>;
    case 'note': return <div className="mt-cj-note" data-role="cj-note">{it.text}</div>;
    case 'notice': return <details className="mt-cj-notice" data-role="cj-notice"><summary><b>{t('convoJump.notice')}</b> {it.head}</summary><div className="mt-cj-think-text">{it.text}</div></details>;
    case 'bgdone': return <div className="mt-cj-note bg" data-role="cj-bgdone">{t('convoJump.bgDone')}{it.summary ? ` · ${it.summary}` : ''}</div>;
    case 'gap': return <div className="mt-cj-gap" data-role="cj-gap">{t('convoJump.gap', { n: it.n })}</div>;
    case 'after': return <div className="mt-cj-after" data-role="cj-after" data-n={it.n}><span>{t('convoJump.after', { n: it.n })}</span></div>;
    default: return null;
  }
}

// 아래 카드 몸통. 카드가 아직 열려 있으면 그 몸통, 끝났으면 "답함" 줄(패널은 그대로)
function CardFoot({ c, st, t, useCard, Card }) {
  const live = useCard(c.id);
  if (live && !live.deferred) return <InJumpCtx.Provider value={true}><Card d={live} /></InJumpCtx.Provider>;
  if (live && live.deferred) return <div className="mt-cj-done" data-role="cj-deferred"><b>{t('convoJump.deferred')}</b><span className="mt-cj-done-q" title={c.question}>{c.question}</span></div>;
  const card = st && st.card;
  const answer = card && card.answer;
  const word = card && card.state === 'ignored' ? t('convoJump.ignored') : card && card.state === 'open' ? t('convoJump.cardAway') : t('convoJump.answered');
  return (
    <div className="mt-cj-done" data-role="cj-answered" data-state={card ? card.state : undefined}>
      <span className="mt-cj-done-mark">✓</span><b>{word}</b>{answer ? <span className="mt-cj-done-text">{answer}</span> : null}
      <span className="mt-cj-done-q" title={c.question}>{c.question}</span>
    </div>
  );
}

// PC 패널(Chrome.jsx가 한 번 단다). useCard: 카드 id → 열린 카드 | null(훅), Card: 그 카드 몸통
export const usePcSession = (id) => useStore((st) => st.sessions.get(id));
export function ConvoJumpHost({ useCard, Card }) {
  const c = useConvoJump();
  if (!c) return null;
  return <PcPanel key={`${c.id}:${c.n}`} c={c} useCard={useCard} Card={Card} />;
}
function PcPanel({ c, useCard, Card }) {
  const sess = usePcSession(c.sessionId);
  const ref = useRef(null);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => { const on = () => setVp({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  // 목록이 움직이거나 닫혀도 처음 자리를 쓰되, 열려 있으면 지금 자리로
  const listBox = () => (c.host && c.host.isConnected ? c.host.getBoundingClientRect() : c.rect);
  const [list, setList] = useState(() => listBox());
  useLayoutEffect(() => { setList(listBox()); }, [vp.w, vp.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = panelBox({ list, vw: vp.w, vh: vp.h });
  useEffect(() => {
    const onKey = (e) => { if (e.key !== 'Escape' || getState().dialog || document.querySelector('[data-role="md-wide-modal"]')) return; e.preventDefault(); e.stopImmediatePropagation(); closeConvoJump(); };
    const onDown = (e) => { const el = e.target; if (!(el instanceof Element)) return; if (ref.current && ref.current.contains(el)) return; if (el.closest('[data-cj-host]') || el.closest('.mt-cj-btn') || el.closest('[data-role="md-wide-modal"]')) return; closeConvoJump(); };
    window.addEventListener('keydown', onKey, true); window.addEventListener('mousedown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('mousedown', onDown, true); };
  }, []);
  const onOpenSession = (id) => { closeConvoJump(); document.dispatchEvent(new CustomEvent(TODO_CLOSE)); goSession(id); };
  return createPortal( // 위 알약 무리 밖(무리 폭 재기·글 바뀜 감시에 들지 않게)
    <div className="mt-cj-panel" ref={ref} data-role="convo-jump" data-card={c.id} data-mode={b.mode} role="dialog" aria-label={c.question}
      style={{ left: b.left, top: b.top, width: b.width, height: b.height }}>
      <ConvoBody cur={c} phone={false} useCard={useCard} Card={Card} onOpenSession={onOpenSession} onClose={closeConvoJump} sess={sess} />
    </div>,
    document.body,
  );
}

// 휴대폰 시트(MobileApp.jsx가 단다). useSess: 세션 id → 줄(이름·상태). onOpenSession: 그 세션 화면
export function ConvoJumpSheet({ useCard, Card, useSess, onOpenSession }) {
  const c = useConvoJump();
  if (!c) return null;
  return <PhoneSheet key={`${c.id}:${c.n}`} c={c} useCard={useCard} Card={Card} useSess={useSess} onOpenSession={onOpenSession} />;
}
function PhoneSheet({ c, useCard, Card, useSess, onOpenSession }) {
  const sess = useSess(c.sessionId);
  const pushed = useRef(false);
  useEffect(() => {
    try { history.pushState({ ...(history.state || {}), mtCj: c.id }, ''); pushed.current = true; } catch { pushed.current = false; }
    const onPop = (e) => { if (!(e.state && e.state.mtCj)) { pushed.current = false; closeConvoJump(); } };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (pushed.current && history.state && history.state.mtCj) history.back(); else closeConvoJump(); };
  const open = (id) => { close(); setTimeout(() => onOpenSession(id), 80); }; // 시트의 history 칸을 먼저 걷는다
  return createPortal(
    <div className="mt-cj-sheet" data-role="convo-jump" data-card={c.id} data-mode="sheet" role="dialog" aria-label={c.question}>
      <ConvoBody cur={c} phone useCard={useCard} Card={Card} onOpenSession={open} onClose={close} sess={sess} />
    </div>,
    document.body,
  );
}
