// "내 대화" 화면(PC 창과 넓은 웹). 사람이 고른 세션(★)을 사이드바의 차례로 늘어놓고 넷씩 보며 바로 이야기한다. 캔버스와 Tab·위 오른쪽 스위치로 오간다.
// - 위 단추(타일): 모든 대화가 늘 보인다. 상태 점, 세션 이름, 상태 한 낱말뿐이고 나머지는 도움말에 있다. 자리가 모자라면 두세 줄. 그룹이 바뀌는 곳에 가는 줄
// - 올가미: 아래에 보이는 칸(넷)을 위 단추에서 두른 틀. k번째 단추가 k번째 칸이다. 잡고 옮기면 칸도 손을 따라 함께 움직이고 칸마다 세션 이름이 크게 뜬다. 놓으면 가까운 자리에 붙는다. 모두 보이면 없다
// - 칸: 머리(세션 이름이 먼저), 대화(ReadView나 터미널)와 입력칸. 위 단추와 같은 줄·칸으로 놓이고, 화면이 그 위를 옆과 위아래로 움직인다
// - 살려 두는 칸은 보이는 칸과 양옆 하나씩, 터미널은 보이는 칸만. 내려간 칸의 쓰던 글과 읽던 자리는 talk-store.js가 쥔다
// - 작업 완료는 보기만 해서는 꺼지지 않는다: 그 세션에 글을 보내거나 칸 머리·단추 메뉴의 "확인"(lib/finished.js)
// - 멈추기: 일하는 중이고 입력칸이 비었으면 보내기 단추가 멈추기다. 쓰던 글이 있으면 ⋯ 메뉴에 있다(use-stop.js)
// - 손님 칸: 하위 줄(RunBlock.jsx)을 누르면 그 하위가 부모의 칸 바로 오른쪽에 끼어든다. ★가 아니고 저장하지 않는다. 닫기는 X, 빈 입력칸의 Esc, 그 줄 다시 누르기(lib/talk-guests.js, pane-slide.js)
// - 여기서 보낸 글은 터미널에 친 글처럼 그 세션의 결정·확인 카드를 닫는다(session.send from:'pane', backend decisions.mjs)
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, getState, setTalksOpen, setFocus, setCloseIds, markSeen, toast, wsName, settleDone, answerDecision, checkDecision, ignoreDecision } from './store.js';
import { useStop, stopTurn } from './use-stop.js';
import { BgBadge } from './SessionMarks.jsx';
import { talk, useTalkVer, usePaneTerm, flipPane, readPane, usePicking, setPicking, setTalkTerm, hasDraft, draftOf, saveDraft, inputOf, holdInput, placeOf } from './talk-store.js';
import { talkRows, CHANNEL_MAX, channelCount, talkCard, talkState, longestTurn, dragMax, rowUnder, STEP_MS, sendFace, talkLayout, spot, rowLen, inSlot, slotAt, slideTo, crewCounts, nearSlot, snapTo, glideMs, easeOut, settleMs, settleEase, NAMES_HOLD_MS, NAMES_MAX_MS, NAMES_MOVE_PX, NAMES_OUT_MS, WHEEL_IDLE_MS, pull, wheelStop, coverOf, clamp } from './lib/my-talks.js';
import { isStill } from './lib/motion.js';
import { stateWords, tileWord, bgTip, nowLine, inputHint, workerCounts, firstLine } from './lib/talk-text.js';
import { AskBox } from './TalkAsk.jsx'; // 묻는 것(휴대폰과 같이)
import { RunBlock } from './RunBlock.jsx'; // 도는 일 덩어리: 여기서는 하위 세션의 줄이 더 선다
import { crewRows } from './lib/crew-strip.js';
import { toCard } from './to-card.js';
import { roleName, roleOf } from './lib/crew-strip.js';
import { withGuests, guestChain, setGuest, hostOf, guestLayout } from './lib/talk-guests.js'; // 손님 칸: 하위 줄을 누르면 부모의 칸 오른쪽에
import { markSlide, playSlide, endSlide } from './pane-slide.js';
import { PaneQueue } from './DeliveryQueue.jsx';
import { canRead, canStop, isAsking, thinking, paneTermActive, sleepPaneSwitch } from './lib/read-view.js';
import { kindOf, shownKind, logoFor } from './lib/kinds.js';
import { newDraftGate, noteEdit, enterSend, sendMark, leaveSend, sendKey } from './lib/draft-send.js';
import { steerBlock, steerFellBack } from './lib/steer.js';
import { isNewlineKey, insertNewline } from './lib/cmd-input.js';
import { insertAt, pathsText, filesOf, hasFiles } from './lib/upload.js';
import { wantsDesktopPaste, pastePathsText } from './lib/desktop-paste.js';
import { isWeb, uploadFiles } from './web.js';
import { useVoice, VoiceButton, VoiceInterim } from './Voice.jsx';
import { ReadView } from './ReadView.jsx';
import { MarkdownExpandContext } from './Markdown.jsx';
import { widePaneGeometry, nextWidePane, computeAnchorScrollTop, isRectVisibleInContainer } from './lib/md-wide.js';
import { TerminalView } from './TerminalView.jsx';
import { InterruptedBanner } from './SessionExtras.jsx';
import { NodeBoundary } from './ErrorBoundary.jsx';
import { Icon } from './lib/icons.jsx';
import { enterSession, markInteracted } from './touch.js';
import { wakeSession } from './sleep.js';
import { useT, errText } from './lib/i18n.js';
import './my-talks.css';

const DWELL_MS = 1000, IDLE_MS = 130, BACK_MS = 1500, TA_MAX = 200, READ_PX = 15, GRAB_PX = 5, FLASH_MS = 1400, SLIM_PX = 330, SLOW_MS = 120, SLOW_PANE = 0.12, STOP_GUARD_MS = 600, HUSH_MS = 1500, WRITING_MS = 3000;
const MODS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']); // 이것만 누른 것은 글쇠로 치지 않는다
function useNow(ms = 15000) { const [n, set] = useState(Date.now()); useEffect(() => { const h = setInterval(() => set(Date.now()), ms); return () => clearInterval(h); }, [ms]); return n; }
const star = (id, on) => api.call('session.channel', { session: id, on }).catch((e) => toast(errText(e), 'error'));
const settle = (id) => { const s = getState().sessions.get(id); if (s && !s.channel) markSeen(id); else settleDone(id).catch((e) => toast(errText(e), 'error')); }; // "확인". 손님 칸(★ 아님)은 본 것으로만
const reads = (s) => canRead(s) || s.billing === 'sdk';

// ---------- 위 오른쪽 스위치와 위 왼쪽 더하기(Chrome.jsx) ----------
// 내 차례와 작업 완료의 수 "2/5"
const countsOf = (st) => { let turn = 0, done = 0; for (const s of st.sessions.values()) if (s.channel) { const k = talkState(s, talkCard(st.decisions, s.sessionId)).k; if (k === 'turn') turn++; else if (k === 'done') done++; } return turn + '/' + done; };
export function TalksSwitch() {
  const t = useT();
  const open = useStore((st) => st.talksOpen), [n, fin] = useStore(countsOf).split('/').map(Number);
  const cell = (v, label) => <button type="button" className={open === v ? 'on' : ''} data-action={v ? 'talks-open' : 'talks-canvas'} aria-pressed={open === v} onClick={() => setTalksOpen(v)}>{label}</button>;
  return <span className="mt-cp mt-face-all mt-tk-sw" data-role="talks-switch" data-turns={n} data-done={fin}><span className="rv-seg" role="group" aria-label={t('talks.switch')} title={t('talks.switchTitle')}>{cell(false, t('talks.canvas'))}{cell(true, <>{t('talks.title')}{n ? <i title={t('talks.turnN', { n })}>{n}</i> : null}{fin ? <i className="fin" title={t('talks.doneN', { n: fin })}>{fin}</i> : null}</>)}</span></span>;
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
  const now = useNow(), crew = crewCounts(sessions.values());
  const w = q.trim().toLowerCase();
  const list = [...sessions.values()].filter((s) => !s.channel && s.kind !== 'shell' && (!w || `${s.name} ${wsName(s.workspaceKey)} ${s.lastPrompt || ''}`.toLowerCase().includes(w)))
    .sort((a, b) => !!a.parentSessionId - !!b.parentSessionId || Math.max(b.touchedAt || 0, b.lastActivityAt || 0) - Math.max(a.touchedAt || 0, a.lastActivityAt || 0)); // 사람이 말하는 세션은 대개 맨 위 세션이라 하위는 뒤에
  return (
    <div className="mt-dropdown mt-tk-pick" data-role="talks-picker">
      <div className="mt-dropdown-head"><span>{t('talks.pickHead')}</span><span className="cnt" data-role="talks-count" title={t('talks.max', { max: CHANNEL_MAX })}>{channelCount(sessions.values())}/{CHANNEL_MAX}</span></div>
      <input className="mt-dc-input" autoFocus data-field="talks-search" value={q} placeholder={t('talks.search')} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && list[0]) { e.preventDefault(); star(list[0].sessionId, true); setQ(''); } }} />
      <div className="mt-tk-picks">
        {list.map((s) => { const x = stateWords(talkState(s, null, crew.get(s.sessionId)), now, t); return (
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
  const workspaces = useStore((st) => st.workspaces), groups = useStore((st) => st.groups); useTalkVer();
  const now = useNow();
  const stars = useMemo(() => talkRows(sessions.values(), { workspaces, groups }), [sessions, workspaces, groups]), starKey = stars.map((x) => x.s.sessionId).join();
  const [guests, putGuests] = useState(talk.guests); talk.guests = guests;
  const rowsOf = useMemo(() => withGuests(stars, guests, sessions), [stars, guests, sessions]);
  const list = useMemo(() => rowsOf.map((x) => x.s), [rowsOf]);
  const ids = list.map((s) => s.sessionId), idKey = ids.join();
  const cardOf = list.map((s) => talkCard(cards, s.sessionId));
  const workers = useMemo(() => workerCounts(sessions.values()), [sessions]);
  const crew = useMemo(() => (guests.size ? crewCounts(sessions.values()) : null), [sessions, guests]);
  const states = list.map((s, i) => talkState(s, cardOf[i], rowsOf[i].host && crew ? crew.get(s.sessionId) : 0)), top1 = longestTurn(states);

  const box = useRef(null), [W, setW] = useState(0);
  useLayoutEffect(() => { const el = box.current; if (!el) return undefined; const fit = () => setW(el.clientWidth); fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect(); }, []);
  const n = list.length, lay = guestLayout(n, W || 1440, rowsOf.flatMap((x, i) => (x.host ? [i] : []))), { per, cols, rows } = lay;

  const [focus, setFocusId] = useState(() => (talk.focus && ids.includes(talk.focus) ? talk.focus : ids[0] || null));
  const [wide, setWide] = useState(null); // 일시 확장 중인 칸 { id, blockKey }
  const strip = useRef(null), tiles = useRef(new Map());
  // 화면이 있는 자리(f)에 올가미를 두고, 그만큼 단추를 밝힌다
  const cover = (f) => { const L = live.current, el = strip.current; if (!el) return; el.style.setProperty('--x', f.x); el.style.setProperty('--y', f.y); L.ids.forEach((id, i) => { const x = tiles.current.get(id); if (!x) return; const a = spot(i, L.cols); x.style.setProperty('--v', L.per === L.n ? 1 : +(coverOf(a.x, f.x, L.per).v * Math.max(0, 1 - Math.abs(a.y - f.y))).toFixed(3)); }); };
  const live = useRef({}); Object.assign(live.current, { ids, per, n, cols, rows, focus, wide, cover });
  const sl = useSlider(live, strip, box, { n, per, cols, W, idKey, starKey, focusAt: ids.indexOf(focus) });
  useLayoutEffect(() => { sl.paint(); });
  const before = useRef(null); // 손님이 끼거나 빠지기 바로 앞의 자리(pane-slide.js)
  useLayoutEffect(() => { const b = before.current; before.current = null; if (b) playSlide(box.current, b, (id) => hostOf(talk.guests, id)); }, [idKey]);
  useEffect(() => () => endSlide(box.current), []);
  const seen = useMemo(() => ids.slice(sl.at, sl.at + per), [idKey, sl.at, per]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCloseIds([...seen].sort()); }, [seen]); // 저절로 잠재우기는 보고 있는 세션을 건드리지 않는다

  // 초점과 "봄"
  const dwell = useRef(0);
  const touch = useCallback((id) => { markSeen(id); enterSession(id); }, []);
  const settleOn = useCallback((id) => { clearTimeout(dwell.current); dwell.current = setTimeout(() => { if (live.current.focus === id && getState().talksOpen && document.hasFocus()) touch(id); }, DWELL_MS); }, [touch]);
  useEffect(() => () => clearTimeout(dwell.current), []);
  // 넓게 보기(확장·복귀) 전환 구간 동안 클릭한 블록 또는 현재 보이던 블록의 뷰포트 상대 위치를 매 프레임 고정한다
  const anchors = useRef(new Map());
  const lockWideAnchor = useCallback((id, explicitEl = null, blockKey = null) => {
    const prev = anchors.current.get(id);
    if (prev) prev(false);
    const paneEl = box.current && box.current.querySelector(`[data-talk="${CSS.escape(id)}"]`);
    const listEl = paneEl && paneEl.querySelector('.rv-log');
    if (!listEl || !listEl.clientHeight) return;
    const scaleOf = () => (listEl.offsetWidth ? listEl.getBoundingClientRect().width / listEl.offsetWidth : 1) || 1;
    const listRect = listEl.getBoundingClientRect();
    let anchorEl = explicitEl && explicitEl.isConnected && listEl.contains(explicitEl) ? explicitEl : null;
    if (!anchorEl && blockKey) {
      const found = listEl.querySelector(`[data-wide-block="${CSS.escape(blockKey)}"]`);
      if (found && isRectVisibleInContainer(found.getBoundingClientRect(), listRect, 8)) anchorEl = found;
    }
    if (!anchorEl) {
      const bodyEl = listEl.querySelector('.rv-body');
      if (bodyEl) {
        for (const c of bodyEl.children) {
          if (c.getBoundingClientRect().bottom > listRect.top + 8) { anchorEl = c; break; }
        }
      }
    }
    if (!anchorEl) return;
    const savedOffset = (anchorEl.getBoundingClientRect().top - listRect.top) / scaleOf();
    listEl.setAttribute('data-wide-anchor', '1');
    let raf = 0, timer = 0, done = false, frames = 0;
    const hasWidthTransition = () => {
      if (typeof getComputedStyle !== 'function') return false;
      const cs = getComputedStyle(paneEl);
      const props = (cs.transitionProperty || '').split(',').map((p) => p.trim());
      const durs = (cs.transitionDuration || '').split(',').map((d) => {
        const v = parseFloat(d) || 0;
        return d.trim().endsWith('ms') ? v : v * 1000;
      });
      for (let i = 0; i < props.length; i++) {
        if ((props[i] === 'width' || props[i] === 'all') && (durs[i % durs.length] || 0) > 0) return true;
      }
      return false;
    };
    const finish = (notify = true, user = false) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      paneEl.removeEventListener('transitionend', onEnd);
      listEl.removeEventListener('wheel', onUser);
      listEl.removeEventListener('touchstart', onUser);
      listEl.removeEventListener('pointerdown', onPointerDown);
      if (anchors.current.get(id) === finish) anchors.current.delete(id);
      listEl.removeAttribute('data-wide-anchor');
      if (notify && listEl.isConnected) listEl.dispatchEvent(new CustomEvent('wide-anchor-end', { detail: { user } }));
    };
    const adjust = () => {
      if (!listEl.isConnected || !anchorEl.isConnected) { finish(); return; }
      const nextTop = computeAnchorScrollTop({
        scrollTop: listEl.scrollTop,
        anchorTop: anchorEl.getBoundingClientRect().top,
        listTop: listEl.getBoundingClientRect().top,
        savedOffset,
        scale: scaleOf(),
      });
      if (Math.abs(nextTop - listEl.scrollTop) >= 0.5) listEl.scrollTop = nextTop;
    };
    const onEnd = (e) => { if (e.target === paneEl && e.propertyName === 'width') { adjust(); finish(); } };
    const onUser = () => finish(true, true);
    const onPointerDown = (e) => {
      if (e.target !== listEl) return;
      const r = listEl.getBoundingClientRect(), s = scaleOf();
      if ((e.clientX - r.left) / s >= listEl.clientWidth || (e.clientY - r.top) / s >= listEl.clientHeight) finish(true, true);
    };
    const step = () => {
      if (done) return;
      adjust();
      if (done) return;
      frames += 1;
      if (!hasWidthTransition() && frames >= 2) { finish(); return; }
      raf = requestAnimationFrame(step);
    };
    anchors.current.set(id, finish);
    paneEl.addEventListener('transitionend', onEnd);
    listEl.addEventListener('wheel', onUser, { passive: true });
    listEl.addEventListener('touchstart', onUser, { passive: true });
    listEl.addEventListener('pointerdown', onPointerDown, { passive: true });
    timer = setTimeout(() => { adjust(); finish(); }, 320);
    raf = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => { for (const fn of [...anchors.current.values()]) fn(false); anchors.current.clear(); }, []);

  const applyWide = useCallback((event, anchorEl = null) => {
    const cur = live.current.wide;
    const next = nextWidePane(cur, event);
    if (cur === next) return;
    if (cur && cur.id && (!next || next.id !== cur.id)) {
      const collapseEl = event.type === 'toggle' && event.id === cur.id ? anchorEl : null;
      lockWideAnchor(cur.id, collapseEl, cur.blockKey);
    }
    if (next && next.id && (!cur || cur.id !== next.id)) {
      lockWideAnchor(next.id, anchorEl, next.blockKey);
    }
    live.current.wide = next;
    setWide(next);
  }, [lockWideAnchor]);

  const focusOn = useCallback((id) => { talk.focus = id; live.current.focus = id; setFocusId(id); applyWide({ type: 'focus', id }); if (getState().focusId !== id) setFocus(id); }, [applyWide]);
  const toggleWide = useCallback((id, blockKey = null, anchorEl = null) => { applyWide({ type: 'toggle', id, blockKey }, anchorEl); }, [applyWide]);
  const closeWide = useCallback(() => { applyWide({ type: 'close' }); }, [applyWide]);
  // 올가미 드래그·슬라이드 시작 시 확장 칸 자동 복귀
  useEffect(() => { if (sl.moving || sl.held) applyWide({ type: 'move' }); }, [sl.moving, sl.held, applyWide]);
  // 칸 목록·자리·per가 바뀌어 확장 칸이 화면 밖이거나 1칸 모드가 되면 자동 복귀
  useEffect(() => { applyWide({ type: 'sync', ids, at: sl.at, per }); }, [idKey, sl.at, per, applyWide]); // eslint-disable-line react-hooks/exhaustive-deps
  const [want, setWant] = useState(null); // 입력칸에 초점을 줄 칸 { id, k }. 눌러서 온 칸의 테두리도 잠깐 굵게 한다
  useEffect(() => {
    if (!want) return undefined;
    const el = box.current && box.current.querySelector(`[data-talk="${CSS.escape(want.id)}"] textarea.mt-tk-text`); if (el) el.focus({ preventScroll: true });
    if (!want.flash) return undefined;
    const h = setTimeout(() => setWant((x) => (x === want ? null : x)), FLASH_MS); return () => clearTimeout(h);
  }, [want]);
  const goTo = useCallback((id, { type = false, stay = false } = {}) => {
    const i = live.current.ids.indexOf(id); if (i < 0) return false;
    focusOn(id); sl.show(i);
    if (type) setWant({ id, k: Date.now(), flash: !stay });
    if (stay) { if (!type && document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); settleOn(id); }
    return true;
  }, [focusOn, settleOn, sl]);
  // 손님 칸: 열고, 바꾸고, 닫는다. 부모마다 하나이고, 닫으면 그 칸이 연 손님도 닫힌다
  const swapGuest = useCallback((host, next) => {
    const gone = guestChain(talk.guests, host), old = talk.guests.get(host), map = setGuest(talk.guests, host, next);
    before.current = markSlide(box.current, { gone, swap: next && old ? old.id : null, hosts: () => host });
    talk.guests = map; putGuests(map); return gone;
  }, []);
  const closeGuest = useCallback((host, { auto = false } = {}) => {
    const el = document.activeElement, pane = el && el.closest && el.closest('[data-talk]'), at = pane && pane.dataset.talk, gone = swapGuest(host, null);
    if (!auto) { focusOn(host); setWant({ id: host, k: Date.now() }); return; }
    const mine = gone.includes(live.current.focus); if (mine) focusOn(host);
    if (mine || gone.includes(at)) live.current.hush = Date.now() + HUSH_MS; // 저절로 닫힌 칸에 치려던 글이 부모에게 들어가지 않게 잠깐 받지 않는다
  }, [swapGuest, focusOn]);
  const openGuest = useCallback((host, id) => {
    const now = talk.guests.get(host); if (now && now.id === id) { closeGuest(host); return; }
    if (!live.current.ids.includes(id)) { const s = getState().sessions.get(id); if (!s) return; swapGuest(host, { id, last: s }); focusOn(id); setWant({ id, k: Date.now() }); } else goTo(id, { type: true }); // ★인 하위는 제 칸으로
    touch(id);
  }, [swapGuest, closeGuest, focusOn, goTo, touch]);
  useEffect(() => {
    if (!guests.size) return;
    for (const x of rowsOf) if (x.host && !x.gone) guests.get(x.host.sessionId).last = x.s;
    // 세션이 스스로 끝났으면 칸도 물러난다. 쓰던 글이 있거나 쓰는 중이면 사람이 닫을 때까지 남긴다
    const x = rowsOf.find((r) => r.gone && !guests.get(r.host.sessionId).kept);
    if (x) { const id = x.s.sessionId; if ([id, ...guestChain(guests, id)].some(writing)) guests.get(x.host.sessionId).kept = true; else closeGuest(x.host.sessionId, { auto: true }); return; }
    const here = new Set(ids), left = [...guests].filter(([host, g]) => sessions.size && !(here.has(host) && here.has(g.id) && hostOf(guests, g.id) === host && !stars.some((r) => r.s.sessionId === g.id)));
    if (left.length && !here.has(live.current.focus)) live.current.hush = Date.now() + HUSH_MS;
    if (left.length) putGuests(new Map([...guests].filter(([host]) => !left.some(([h]) => h === host)))); // 부모가 화면에서 빠졌거나 ★가 된 손님
  }, [rowsOf, guests]); // eslint-disable-line react-hooks/exhaustive-deps
  // Esc: 확장 중인 칸이 있으면 먼저 원래대로 접고, 아니면 손님 칸에서 그 칸의 입력칸이 쓰지 않은 Esc면 닫는다. 메뉴와 창이 먼저 받는다
  useEffect(() => {
    let busy = false;
    const first = (e) => { if (e.key === 'Escape') busy = !!document.querySelector('.mt-menu, .mt-dropdown, .mt-qpop, [data-role="md-wide-modal"]'); };
    const esc = (e) => {
      if (e.key !== 'Escape' || busy || e.defaultPrevented || e.isComposing || getState().dialog) return;
      const el = e.target;
      if (live.current.wide) {
        if (el && el.closest && el.closest('.xterm, .rv-edit')) return;
        e.preventDefault();
        closeWide();
        return;
      }
      const pane = el && el.closest && el.closest('[data-talk]'); if ((!pane && el !== document.body) || (pane && el.closest('.xterm, .rv-edit, input'))) return;
      const host = hostOf(talk.guests, pane ? pane.dataset.talk : live.current.focus); if (host) { e.preventDefault(); closeGuest(host); }
    };
    window.addEventListener('keydown', first, true); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', first, true); window.removeEventListener('keydown', esc); };
  }, [closeGuest, closeWide]);
  // 초점 칸이 사라졌거나(빼기) 밀려나 안 보이면 가장 가까운 보이는 칸으로
  useEffect(() => {
    if (!n) return;
    const i = ids.indexOf(focus);
    if (i < 0) { focusOn(ids[clamp(sl.at, 0, n - 1)]); return; }
    if (sl.moving || inSlot(i, sl.at, per)) return;
    const id = ids[Math.min(n - 1, sl.at + clamp(spot(i, cols).x - spot(sl.at, cols).x, 0, per - 1))]; focusOn(id); settleOn(id);
  }, [idKey, sl.at, sl.moving, per]); // eslint-disable-line react-hooks/exhaustive-deps
  // 새로 더한 대화로 간다. 글을 쓰는 중이면(휴대폰에서 ★를 켰을 때 따위) 초점을 뺏지 않는다
  const had = useRef(null);
  useEffect(() => { const old = had.current, all = stars.map((x) => x.s.sessionId); had.current = all; if (!old) return; const add = all.filter((x) => !old.includes(x)), typing = !talk.picking && /^(TEXTAREA|INPUT)$/.test((document.activeElement || {}).tagName || ''); if (add.length && !typing) goTo(add[add.length - 1], { stay: true }); }, [starKey]); // eslint-disable-line react-hooks/exhaustive-deps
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
      if (L.hush > Date.now()) { if (e.key.length === 1) e.preventDefault(); return; }
      const btn = el.closest && el.closest('button, a, [role="button"]');
      if ((e.key.length === 1 && e.key !== ' ') || (e.key === 'Enter' && !btn)) {
        const ta = box.current && box.current.querySelector(`[data-talk="${CSS.escape(L.focus)}"] textarea.mt-tk-text`);
        if (ta) { ta.focus({ preventScroll: true }); if (e.key === 'Enter') e.preventDefault(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [goTo]);

  const acts = useMemo(() => ({ goTo, touch, focusOn, openGuest, closeGuest, toggleWide, closeWide }), [goTo, touch, focusOn, openGuest, closeGuest, toggleWide, closeWide]);
  if (!n) return (
    <div className="mt-tk none" ref={box} data-role="talks" data-n="0">
      <div className="mt-tk-empty" data-role="talks-empty"><b>{t('talks.emptyHead')}</b><p>{t('talks.empty')}</p><button type="button" className="mt-btn primary" data-action="talks-add-first" onClick={() => setPicking(true)}>{t('talks.add')}</button></div>
    </div>
  );
  const gid = (i) => (rowsOf[i].group ? rowsOf[i].group.id : '');
  return (
    <div className={`mt-tk${lay.all ? ' all' : ''}${W / per < SLIM_PX ? ' slim' : ''}`} ref={box} data-role="talks" data-n={n} data-per={per} data-at={sl.at} data-moving={sl.moving ? '1' : undefined}>
      <div className={`mt-tk-strip${sl.held ? ' held' : ''}`} ref={strip} data-role="talks-strip" data-rows={rows} style={{ '--cols': cols, '--per': per }} onPointerDown={sl.grab} onMouseDown={(e) => { if (!e.target.closest('.mt-menu')) e.preventDefault(); /* 쓰던 칸의 초점을 둔다 */ }}>
        {list.map((s, i) => { const st = states[i]; return (
          <Tile key={s.sessionId} i={i} s={s} st={st} group={rowsOf[i].group ? rowsOf[i].group.name : ''} line={nowLine(s, st, cardOf[i], t)} {...stateWords(st, now, t)} on={focus === s.sessionId} edge={i % cols === 0} top1={top1 === i} draft={hasDraft(s.sessionId)} host={rowsOf[i].host || null} joined={!!(rowsOf[i + 1] && rowsOf[i + 1].host)}
            cut={i % cols > 0 && gid(i) !== gid(i - 1)} held={!lay.all && inSlot(i, sl.at, per)} acts={acts} tiles={tiles.current} />
        ); })}
        {!lay.all && W > 0 ? <i className="mt-tk-lasso" data-role="talks-lasso" aria-hidden="true" /> : null}
      </div>
      <div className="mt-tk-view" ref={sl.view} onScroll={sl.onScroll} data-role="talks-view">
        <div className="mt-tk-row" style={{ gridTemplateColumns: `repeat(${cols}, ${100 / per}%)` }}>
          {/* 자리는 grid-row·grid-column으로 준다. DOM 자리를 옮기면 그 칸의 스크롤이 맨 위로 돌아간다 */}
          {W > 0 && list.map((s, i) => [s, i]).sort((a, b) => (a[0].sessionId < b[0].sessionId ? -1 : 1)).map(([s, i]) => {
            const geo = widePaneGeometry({ index: i, at: sl.at, per, viewWidth: W });
            const isWide = !!(wide && wide.id === s.sessionId && geo.canExpand);
            return (
              <Pane key={s.sessionId} x={i % cols} y={Math.floor(i / cols)} s={s} st={states[i]} card={cardOf[i]} more={cards.filter((d) => d.sessionId === s.sessionId && !d.deferred && (d.kind === 'decide' || d.kind === 'check')).length - 1} wk={workers.get(s.sessionId) || null} host={rowsOf[i].host || null} guest={rowsOf[i + 1] && rowsOf[i + 1].host ? rowsOf[i + 1].s.sessionId : null} gone={!!rowsOf[i].gone}
                live={nearSlot(i, sl.at, per, cols) || nearSlot(i, sl.to, per, cols) || (i >= sl.lo && i <= sl.hi)} shown={inSlot(i, sl.at, per) || (!sl.held && inSlot(i, sl.to, per))} away={!sl.moving && !inSlot(i, sl.at, per)} on={focus === s.sessionId} flash={want && want.flash && want.id === s.sessionId ? want.k : 0}
                wide={isWide} wideBlock={isWide ? wide.blockKey : null} wideCan={geo.canExpand} wideW={isWide ? geo.width : 0} wideDx={isWide ? geo.shiftX : 0} acts={acts} />
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ---------- 밀기와 올가미 ----------
// 눌린 곳에서 바깥 줄까지, 그쪽으로 아직 밀리는 칸(표, 코드)이 있나. 있으면 Shift+휠은 그것의 몫이다
function slidesInside(el, root, d) { for (let x = el; x && x !== root; x = x.parentElement) if (x.scrollWidth > x.clientWidth + 1 && (d > 0 ? x.scrollLeft < x.scrollWidth - x.clientWidth - 1 : x.scrollLeft > 0) && /auto|scroll/.test(getComputedStyle(x).overflowX)) return true; return false; }
// 자리는 왼쪽 칸의 번호로 센다. at: 쉬는 자리, to: 가고 있는 자리(둘 다 둘레까지 살린다. 멀리 갈 때 지나치는 칸은 머리만 보인다), lo~hi: 손으로 미는 동안 걸친 칸, held: 올가미를 잡고 있다(터미널은 놓을 때까지 새로 붙이지 않는다)
function useSlider(live, strip, root, { n, per, cols, W, idKey, starKey, focusAt }) {
  const view = useRef(null), key = `${n}/${per}/${cols}/${idKey}`;
  const [held, setSt] = useState(() => { const a = spot(clamp(talk.at, 0, Math.max(0, n - 1)), cols), at = slotAt(a.x, a.y, per, n, cols); return { key, at, to: at, lo: at, hi: at, moving: false }; });
  // 칸 수나 차례가 바뀐 그 순간부터 초점 칸이 보이는 자리로 셈한다. 한 번이라도 옛 자리로 그리면 쓰던 칸이 안 보이는 칸(inert)이 되어 글 자리를 잃는다
  // 손님 칸이 끼거나 빠졌을 뿐이면(★는 그대로) 맨 왼쪽에 보이던 칸을 지킨다. 손님을 보이려고 한 칸 밀렸던 화면은 그 손님을 닫을 때 되돌린다
  const kept = () => {
    if (!m.ids || m.stars !== starKey || m.ids.join() === idKey) return m.rested;
    const now = idKey.split(','), b = m.back, i = b && m.ids[m.rested] === b.at && !now.includes(b.guest) ? now.indexOf(b.from) : -1; if (i >= 0) return i;
    for (let k = Math.min(m.rested, m.ids.length - 1); k >= 0; k--) { const j = now.indexOf(m.ids[k]); if (j >= 0) return j; }
    return m.rested;
  };
  const home = () => { const a = spot(clamp(kept(), 0, n - 1), cols), at = slotAt(a.x, a.y, per, n, cols); return focusAt < 0 ? at : slideTo(clamp(focusAt, 0, n - 1), at, per, n, cols); }; // 초점이던 대화가 빠졌으면 보던 자리에 머문다
  const m = useRef({ rested: held.at, tgt: held.at, gliding: false, af: 0, idle: 0, held: null }).current;
  const st = held.key === key || !n ? held : { key, at: home(), to: home(), lo: home(), hi: home(), moving: false };
  live.current.key = key;
  const f = useMemo(() => {
    const L = live.current;
    const size = () => ({ w: (view.current && view.current.clientWidth / L.per) || 1, h: (view.current && view.current.clientHeight) || 1 });
    const pos = () => { const v = view.current; if (!v) return spot(m.rested, L.cols); const z = size(); return { x: v.scrollLeft / z.w, y: v.scrollTop / z.h }; };
    const put = (x) => setSt((o) => (o.key === L.key && o.at === x.at && o.to === x.to && o.lo === x.lo && o.hi === x.hi && o.moving === x.moving && !!o.held === !!x.held ? o : { ...x, key: L.key }));
    const paint = () => L.cover(pos());
    // 움직이는 동안 칸마다 세션 이름을 크게(my-talks.css .mt-tk-big). 다시 그리지 않고 표시만 단다
    // 'on' → 자리에 선 뒤 마우스가 움직일 때까지(NAMES_HOLD_MS~NAMES_MAX_MS) → 'out'(떠오르며 옅어진다) → 없음. 칸을 누르거나 글쇠를 치면 머물지 않고 바로 옅어진다(누르기와 글쇠는 그대로 칸이 받는다)
    const named = () => !!root.current && root.current.dataset.names === 'on';
    const watch = (on) => { for (const k of ['pointerdown', 'pointermove', 'keydown']) window[on ? 'addEventListener' : 'removeEventListener'](k, onHand, true); };
    const namesOn = () => { if (!root.current) return; clearTimeout(m.nt); m.nt = 0; m.hasty = false; m.from = null; watch(false); root.current.dataset.names = 'on'; };
    const namesOut = () => {
      if (!named()) return;
      const el = root.current, gone = () => { delete el.dataset.names; };
      clearTimeout(m.nt); watch(false);
      if (isStill()) { gone(); return; }
      el.dataset.names = 'out'; m.nt = setTimeout(gone, NAMES_OUT_MS);
    };
    const hurry = () => { if (!named() || m.held) return; if (m.nt) namesOut(); else m.hasty = true; }; // 아직 미끄러지는 중이면 자리에 서자마자
    const onHand = (e) => {
      if (e.type === 'pointermove') { // 선 때의 자리에서 잰다. 그전의 움직임은 치지 않는다
        m.hand = { x: e.clientX, y: e.clientY }; if (!m.nt) return; m.from ??= m.hand;
        if (!m.moved && Math.hypot(m.hand.x - m.from.x, m.hand.y - m.from.y) >= NAMES_MOVE_PX) { m.moved = true; if (m.ripe) namesOut(); }
        return;
      }
      if (e.type === 'keydown' ? e.repeat || MODS.has(e.key) : strip.current && strip.current.contains(e.target)) return;
      hurry();
    }; // 위 단추를 누른 것은 다시 잡는 것일 수 있다(누르기로 끝나면 show가 부른다)
    const namesRest = () => { if (!named() || m.nt || m.held) return; if (m.hasty) { namesOut(); return; } watch(true); m.from = m.hand; m.moved = m.ripe = false; m.nt = setTimeout(() => { if (m.moved) { namesOut(); return; } m.ripe = true; m.nt = setTimeout(namesOut, NAMES_MAX_MS - NAMES_HOLD_MS); }, NAMES_HOLD_MS); };
    const scroll = (p) => { const v = view.current, z = size(); v.scrollLeft = p.x * z.w; v.scrollTop = p.y * z.h; };
    const stopGlide = () => { cancelAnimationFrame(m.af); m.gliding = false; m.wh = null; m.v = null; };
    // 쉬는 자리에 놓는다
    const rest = (at) => { stopGlide(); if (view.current) scroll(spot(at, L.cols)); m.rested = at; m.tgt = at; talk.at = at; paint(); namesRest(); put({ at, to: at, lo: at, hi: at, moving: false }); };
    // 칸과 올가미가 함께 그 자리로. 줄이 바뀌면 옆과 위아래를 한 번에 움직인다. settle: 손을 놓은 뒤의 미끄러짐
    const glide = (to, settle = false) => {
      stopGlide(); if (!view.current) return; if (named()) watch(true);
      const a = pos(), b = spot(to, L.cols); m.tgt = to;
      const far = Math.hypot(b.x - a.x, (b.y - a.y) * 2);
      if (isStill() || far < 0.002) { rest(to); return; }
      put({ at: m.rested, to, lo: m.rested, hi: m.rested, moving: true });
      m.gliding = true; const t0 = performance.now(), ms = settle ? settleMs(far) : glideMs(far), ease = settle ? settleEase : easeOut, mix = (p, k) => ({ x: p.x + (b.x - p.x) * k, y: p.y + (b.y - p.y) * k });
      let last = a, was = t0; // 빠르기(m.v)는 도중에 Shift+휠이 이어받는다
      const step = (now) => { if (!m.gliding) return; const k = clamp((now - t0) / ms, 0, 1), e = ease(k); if (k >= 1) { rest(to); return; } const p = mix(a, e), dt = (now - was) / 1000; if (dt > 0) m.v = { x: (p.x - last.x) / dt, y: (p.y - last.y) / dt }; last = p; was = now; scroll(p); L.cover(p); m.af = requestAnimationFrame(step); };
      m.af = requestAnimationFrame(step);
    };
    const show = (i) => { clearTimeout(m.idle); hurry(); const to = slideTo(i, m.gliding ? m.tgt : m.rested, L.per, L.n, L.cols); if (to !== (m.gliding ? m.tgt : m.rested) || !m.gliding || (m.wh && !m.wh.end)) glide(to); }; // 휠이 아직 자리를 정하지 않았으면 여기서 정한다
    // 손으로 미는 동안 걸친 칸을 살린다
    const passing = (x, y) => { const len = rowLen(y, L.n, L.cols), row = y * L.cols; put({ at: m.rested, to: m.rested, lo: row + Math.max(0, Math.floor(x + 0.001) - 1), hi: row + Math.min(len - 1, Math.ceil(x - 0.001) + L.per), moving: true }); };
    // Shift+휠: 브라우저에 맡기면 움직임 줄이기인 PC에서 눈금마다 뛴다. 눈금은 갈 곳(x1)만 옮기고 화면은 끌려간다(pull). 휠이 멈추면 갈 곳이 민 쪽의 가까운 자리가 된다
    //   붙는 중이거나 올가미가 미끄러지는 중에 온 눈금은 지금 자리와 빠르기에서 이어 간다: 같은 쪽이면 가던 자리에서 더, 반대쪽이면 지금 자리에서 되돌아
    const wheelStep = (now) => {
      const w = m.wh; if (!w) return;
      const dt = w.t ? (now - w.t) / 1000 : 1 / 120; w.t = now; [w.x, w.vx] = pull(w.x, w.vx, w.x1, dt); [w.y, w.vy] = pull(w.y, w.vy, w.y1, dt);
      if (w.end && Math.abs(w.x - w.x1) < 0.002 && Math.abs(w.y - w.y1) < 0.002) { rest(m.tgt); return; }
      scroll(w); L.cover(w); if (!w.end) passing(w.x, w.y1); m.af = requestAnimationFrame(wheelStep);
    };
    const wheelEnd = () => { const w = m.wh; if (!w) return; if (isStill()) { rest(m.tgt); return; } w.x1 = spot(m.tgt, L.cols).x; w.end = true; put({ at: m.rested, to: m.tgt, lo: m.rested, hi: m.rested, moving: true }); };
    const onWheel = (e) => {
      if (!e.shiftKey || e.ctrlKey || e.defaultPrevented || !L.n || L.per === L.n) return;
      const d = (e.deltaX || e.deltaY) * (e.deltaMode ? 40 : 1); if (!d || (!(m.wh && !m.wh.end) && slidesInside(e.target, view.current, d))) return; // 굴리는 도중에 밑으로 들어온 표에 넘기지 않는다
      e.preventDefault(); if (m.held) return;
      const p = pos(), g = spot(m.gliding ? m.tgt : m.rested, L.cols), dir = Math.sign(d), end = Math.max(0, rowLen(g.y, L.n, L.cols) - L.per), goal = m.wh ? m.wh.x1 : g.x;
      const x1 = clamp(((goal - p.x) * dir >= -0.002 ? goal : p.x) + d / size().w, 0, end); if (!m.gliding && x1 === g.x) return; // 줄의 끝
      clearTimeout(m.idle); namesOn(); watch(true); m.hand = { x: e.clientX, y: e.clientY };
      if (!m.wh) { const v = m.v || { x: 0, y: 0 }; stopGlide(); m.gliding = true; m.wh = { x: p.x, y: p.y, vx: v.x, vy: v.y, t: 0 }; if (!isStill()) m.af = requestAnimationFrame(wheelStep); }
      Object.assign(m.wh, { x1, y1: g.y, end: false }); m.tgt = g.y * L.cols + wheelStop(x1, dir, end);
      if (isStill()) { scroll({ x: x1, y: g.y }); paint(); passing(x1, g.y); }
      m.idle = setTimeout(wheelEnd, WHEEL_IDLE_MS);
    };
    // 트랙패드: 스크롤 칸이 받아 옆으로 밀고, 멈추면 붙는다. 그 줄의 마지막 단추를 넘지 않는다
    const snap = () => { if (m.gliding) return; const a = spot(m.rested, L.cols); glide(a.y * L.cols + snapTo(pos().x, a.x, L.per, rowLen(a.y, L.n, L.cols)), true); };
    const onScroll = () => {
      if (m.gliding || m.held) return;
      const v = view.current, a = spot(m.rested, L.cols), z = size(), len = rowLen(a.y, L.n, L.cols), end = Math.max(0, len - L.per) * z.w;
      if (v.scrollLeft > end + 1) v.scrollLeft = end; if (Math.abs(v.scrollTop - a.y * z.h) > 1) v.scrollTop = a.y * z.h;
      paint(); const x = pos().x; if (Math.abs(x - a.x) < 0.01) return;
      if (!named()) m.hand = null; namesOn(); watch(true);
      passing(x, a.y);
      clearTimeout(m.idle); m.idle = setTimeout(snap, IDLE_MS);
    };
    // 올가미 옮기기: 안쪽 단추를 누른 채 GRAB_PX 넘게 움직이면 틀과 아래 칸이 함께 옆으로 손을 따라온다(단추 하나 = 칸 하나). 줄은 손이 다른 줄의 단추로 들어갈 때 한 번에 옮긴다(STEP_MS, 그동안에도 옆은 손을 따라온다). 놓으면 가까운 자리에 붙고, 덜 움직이면 누르기다. Esc는 되돌린다
    // 지나치는 칸은 머리와 이름만 보이고, 손이 느려지면(SLOW_MS 동안 SLOW_PANE칸 안) 그 자리의 대화를 불러온다
    const grab = (e) => {
      const el = e.target.closest('[data-i]'), at = m.gliding ? m.tgt : m.rested;
      if (e.button || (m.held && !e.isPrimary) || L.per === L.n || !el || e.target.closest('.mt-menu') || !inSlot(+el.dataset.i, at, L.per)) return;
      const r = strip.current.getBoundingClientRect(), cw = r.width / L.cols, rh = r.height / L.rows, s = { x: e.clientX, y: e.clientY }; let a = null, to = at, hand = s, calmAt = null, slow = 0, raf = 0, wx = 0, row = 0, step = null;
      const near = () => {
        if (m.held) put({ at: m.rested, to, lo: m.rested, hi: m.rested, moving: true, held: true });
      };
      const draw = (now) => {
        raf = 0; const p = m.held; if (!p) return;
        if (step) { step.t0 ??= now; const k = clamp((now - step.t0) / STEP_MS, 0, 1); p.y = step.from + (row - step.from) * easeOut(k); if (k >= 1) step = null; }
        p.x = clamp(wx, 0, dragMax(p.y, L.per, L.n, L.cols)); scroll(p); L.cover(p);
        if (step) raf = requestAnimationFrame(draw);
      };
      const move = (ev) => {
        hand = { x: ev.clientX, y: ev.clientY };
        if (!m.held) {
          if (Math.hypot(ev.clientX - s.x, ev.clientY - s.y) < GRAB_PX) return;
          stopGlide(); clearTimeout(m.idle); a = pos(); row = Math.round(a.y); m.held = { x: a.x, y: a.y }; if (a.y !== row) step = { from: a.y, t0: null }; namesOn(); put({ at: m.rested, to: m.rested, lo: m.rested, hi: m.rested, moving: true, held: true });
        }
        wx = a.x + (ev.clientX - s.x) / cw;
        const y = rowUnder((ev.clientY - r.top) / rh, row, L.rows); if (y !== row) { row = y; if (isStill()) { m.held.y = y; step = null; } else step = { from: m.held.y, t0: null }; }
        const x = clamp(wx, 0, dragMax(row, L.per, L.n, L.cols)); to = slotAt(x, row, L.per, L.n, L.cols);
        if (!calmAt || Math.hypot(x - calmAt.x, row - calmAt.y) > SLOW_PANE) { calmAt = { x, y: row }; clearTimeout(slow); slow = setTimeout(near, SLOW_MS); }
        if (!raf) raf = requestAnimationFrame(draw);
      };
      const off = () => { for (const [k, h] of on) window.removeEventListener(k, h, true); clearTimeout(slow); cancelAnimationFrame(raf); m.drop = null; const p = m.held; m.held = null; if (p) m.hand = hand; return p; };
      const end = (keep) => {
        if (!off()) return;
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; window.addEventListener('click', swallow, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', swallow, true), 60);
        glide(keep ? to : at, true);
      };
      const on = [['pointermove', move], ['pointerup', () => end(true)], ['pointercancel', () => end(false)], ['blur', (ev) => { if (ev.target === window) end(false); }], ['keydown', (ev) => { if (ev.key === 'Escape' && m.held) { ev.preventDefault(); ev.stopPropagation(); end(false); } }]];
      if (m.drop) m.drop(); m.drop = off; // 끄는 사이 칸 수나 차례가 바뀌면 손을 놓은 것으로 친다
      for (const [k, h] of on) window.addEventListener(k, h, true);
    };
    return { show, rest, paint, onScroll, stopGlide, grab, watch, onWheel };
  }, [live, strip, m]);
  // 칸 수·폭·차례가 바뀌면 초점 칸이 보이는 자리로 곧바로
  useLayoutEffect(() => { if (!view.current || !W || !n) return; if (m.drop) m.drop(); const to = home(), now = idKey.split(','), was = m.ids, add = was && m.stars === starKey ? now.find((x) => !was.includes(x)) : null;
    if (add) m.back = { guest: add, from: m.back && m.back.at === was[m.rested] && !now.includes(m.back.guest) ? m.back.from : was[m.rested], at: now[to] }; // 바꾼 손님도 처음 밀기 전 자리를 잇는다
    else if (m.stars !== starKey) m.back = null;
    m.ids = now; m.stars = starKey; f.rest(to); }, [n, per, cols, W, idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // 높이가 바뀌면 둘째 줄의 자리도 바뀐다
  useEffect(() => { const v = view.current; if (!v) return undefined; const ro = new ResizeObserver(() => { if (!m.gliding && !m.held) f.rest(m.rested); }); ro.observe(v); return () => ro.disconnect(); }, [f, m, !n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = view.current; if (!v) return undefined; v.addEventListener('wheel', f.onWheel, { passive: false }); return () => v.removeEventListener('wheel', f.onWheel); }, [f, !n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (m.drop) m.drop(); f.stopGlide(); f.watch(false); clearTimeout(m.idle); clearTimeout(m.nt); }, [f, m]);
  return useMemo(() => ({ ...f, ...st, view }), [f, st.key, st.at, st.to, st.lo, st.hi, st.moving, st.held]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- 위 단추 ----------
const Workers = ({ w }) => { const t = useT(); return !w ? null : <span className="mt-tk-wk" data-role="talk-workers" title={t('talks.wkTitle', w)}>{t('talks.wk')}{['need', 'work'].map((k) => (w[k] ? <i key={k} className={k}>{w[k]}</i> : null))}</span>; };
const Tile = memo(function Tile({ i, s, st, group, line, word, time, on, edge, top1, draft, cut, held, host, joined, acts, tiles }) {
  const t = useT();
  const id = s.sessionId, ws = wsName(s.workspaceKey), told = s.told ? s.told.text : '', short = tileWord(st, t);
  const ref = useCallback((el) => { if (el) tiles.set(id, el); else tiles.delete(id); }, [id, tiles]);
  const [menu, setMenu] = useState(false);
  const tip = [host ? `@${host.name} › @${s.name} · ${roleName(s)}` : `${s.name} · ${group ? `${group} / ` : ''}${ws}`, `${st.k === 'crew' ? t('talks.crewN', { n: st.n }) : st.k === 'bg' ? bgTip(st, t) : `${word} ${time}`}${line ? `: ${line}` : ''}`, told ? `${t('talks.told')}: ${told}` : null, draft ? t('talks.draft') : null].filter(Boolean);
  return (
    <div ref={ref} className={`mt-tk-tile ${st.k}${top1 ? ' top1' : ''}${on ? ' on' : ''}${cut ? ' cut' : ''}${held ? ' held' : ''}${edge ? ' edge' : ''}${host ? ' guest' : ''}${joined ? ' joined' : ''}`} data-role="talk-tile" data-guest={host ? '1' : undefined} data-i={i} data-session={id} data-name={s.name} data-state={st.k} data-why={st.why} onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}>
      <button type="button" data-action="talk-go" aria-pressed={on} aria-label={host ? `${t('talks.guest.of', { a: host.name, b: s.name })}, ${short}` : `${s.name}, ${short}, ${ws}`} title={tip.join('\n')} onClick={() => { acts.goTo(id, { type: true }); acts.touch(id); }}><i className={`mt-tk-dot ${st.k}`} />{host ? <RoleIcon s={s} /> : null}<span className="t"><b className="nm">{host ? '@' : ''}{s.name}</b><span className="w">{short}</span></span></button>
      {menu ? <TalkMenu s={s} st={st} host={host} acts={acts} onClose={() => setMenu(false)} /> : null}
    </div>
  );
});
const RoleIcon = ({ s }) => <span className="mt-tk-role" title={roleName(s)}><Icon name={roleOf(s) === 'moderator' ? 'layers' : 'git'} /></span>;

function TalkMenu({ s, st, host = null, acts, onClose }) {
  const t = useT();
  const id = s.sessionId, term = usePaneTerm(id), box = useRef(null);
  useEffect(() => {
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !e.target.closest('[data-action="talk-menu"]')) onClose(); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [onClose]);
  const item = (action, label, fn, cls = '') => <button type="button" role="menuitem" className={cls} data-action={action} onClick={() => { onClose(); fn(); }}>{label}</button>;
  const awake = s.state !== 'sleeping', termOn = paneTermActive(s, term), toCanvas = () => { setTalksOpen(false); setTimeout(() => { const st = getState(); if (st.navigateTo) st.navigateTo(id, { viewOnly: true }); }, 60); };
  const toggleFace = () => {
    const act = sleepPaneSwitch(s, term);
    if (act.mode === 'flip') flipPane(id);
    else if (act.mode === 'read') readPane(id);
    else setTalkTerm(id, 'keep');
    if (act.shouldWake) wakeSession(id).then((r) => { if (!r) readPane(id); });
  };
  return (
    <div className="mt-menu mt-tk-menu" role="menu" ref={box} data-role="talk-menu" onPointerDown={(e) => e.stopPropagation()}>
      {st.k === 'done' || (st.why === 'error' && s.failedAt) ? item('talk-ok-menu', t('talks.menu.ok'), () => settle(id)) : null}
      {canStop(s) ? item('talk-stop-menu', t('talks.menu.stop'), () => stopTurn(s)) : null}
      {canRead(s) ? item('talk-face', t(termOn ? 'talks.menu.read' : 'talks.menu.term'), toggleFace) : null}
      {!awake && !s.waking ? item('talk-wake', t('talks.menu.wake'), () => wakeSession(id)) : null}
      {item('talk-canvas', t('talks.menu.canvas'), toCanvas)}
      {host ? item('talk-guest-close-menu', t('talks.guest.close'), () => acts.closeGuest(host.sessionId)) : item('talk-out', t('talks.menu.out'), () => star(id, false), 'out')}
    </div>
  );
}

// ---------- 칸 ----------
const Pane = memo(function Pane({ x, y, s, st, card, more, wk, live, shown, away, on, flash, host, guest, gone, wide, wideBlock, wideCan, wideW, wideDx, acts }) {
  const t = useT();
  const id = s.sessionId, [menu, setMenu] = useState(false), term = usePaneTerm(id);
  const expandCtx = useMemo(() => (wideCan ? { expanded: wide, activeKey: wideBlock, toggle: (bk, el) => acts.toggleWide(id, bk, el) } : null), [wideCan, wide, wideBlock, acts, id]);
  return (
    <section className={`mt-tk-pane ${st.k}${on ? ' on' : ''}${host ? ' guest' : ''}${wide ? ' wide' : ''}`} data-host={host ? host.name : undefined} data-wide={wide ? '1' : undefined} style={{ gridColumn: x + 1, gridRow: y + 1, ...(wide ? { '--wide-w': `${wideW}px`, '--wide-dx': `${wideDx}px` } : {}) }} data-first={x ? undefined : '1'} inert={away} data-talk={id} data-name={s.name} data-state={st.k} data-live={live ? '1' : undefined} aria-label={host ? t('talks.guest.of', { a: host.name, b: s.name }) : `${s.name} ${wsName(s.workspaceKey)}`}
      onPointerDown={(e) => { if (e.target.closest('.mt-tk-ph button, .mt-menu')) return; acts.focusOn(id); acts.touch(id); }} onWheel={(e) => { if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) acts.touch(id); }} onFocusCapture={() => acts.focusOn(id)} onKeyDownCapture={(e) => { if (!MODS.has(e.key)) lastKey = { id, at: Date.now() }; }}>
      <header className="mt-tk-ph">
        {host ? <><RoleIcon s={s} /><span className="hs">@{host.name} ›</span><b className="nm">@{s.name}</b><span className="pj" data-role="talk-guest-note">{gone ? t('talks.guest.gone') : ''}</span></> : <><Logo s={s} /><b className="nm">{s.name}</b><span className="pj">{wsName(s.workspaceKey)}</span></>}<Workers w={wk} />{st.k === 'bg' ? <span className="mt-tk-bg" data-role="talk-bg" title={bgTip(st, t)}><i className="mt-tk-dot bg" /><span>{t('talks.st.bg')}</span></span> : termShown(s, term) ? <BgBadge s={s} t={t} /> : null}
        {wide ? <button type="button" className="mt-tk-unexpand" data-action="talk-unexpand" title={t('markdown.collapse')} onClick={() => acts.closeWide()}>{t('markdown.collapse')}</button> : null}
        {st.k === 'done' ? <button type="button" className="mt-tk-ok" data-action="talk-ok" title={t('talks.okTitle')} onClick={() => settle(id)}><span className="w">{t('talks.st.done')}</span><b>{t('talks.ok')}</b></button> : null}
        {s.state === 'sleeping' && reads(s) ? <button type="button" className="mt-tk-wake" data-action="talk-wake" disabled={!!s.waking} title={t('talks.wakeTitle')} onClick={() => wakeSession(id)}><Icon name="moon" /><span>{t(s.waking ? 'read.waking' : 'talks.menu.wake')}</span></button> : null}
        {host && !gone ? <button type="button" className="mt-tk-card" data-action="talk-guest-canvas" title={t('talks.menu.canvas')} aria-label={t('talks.menu.canvas')} onClick={() => toCard(id)}><Icon name="spot" /><span>{t('talks.menu.canvas')}</span></button> : null}
        <button type="button" className="mt-tk-more" data-action="talk-menu" aria-label={t('talks.more')} title={t('talks.more')} onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}><Icon name="more" /></button>
        {host ? <button type="button" className="mt-tk-more" data-action="talk-guest-close" aria-label={t('talks.guest.close')} title={t('talks.guest.closeTitle')} onClick={() => acts.closeGuest(host.sessionId)}><Icon name="x" /></button> : null}
        {menu ? <TalkMenu s={s} st={st} host={host} acts={acts} onClose={() => setMenu(false)} /> : null}
      </header>
      {live ? <NodeBoundary id={id} label="talk" compact><MarkdownExpandContext.Provider value={expandCtx}><Talk s={s} st={st} card={card} more={more} shown={shown} guest={guest} mine={!!host} gone={gone} acts={acts} /></MarkdownExpandContext.Provider></NodeBoundary> : null}
      <div className="mt-tk-big" data-role="talk-big" aria-hidden="true"><div><b>{s.name}</b><small><i className={`mt-tk-dot ${st.k}`} />{wsName(s.workspaceKey)}</small></div></div>
      {flash ? <i key={flash} className="mt-tk-flash" data-role="talk-flash" aria-hidden="true" /> : null}
    </section>
  );
});

// 이 칸이 터미널을 보이는가(읽기 화면은 뒤 일을 스스로 적으므로 "백그라운드 n"은 터미널일 때만)
const termShown = (s, term) => s.state !== 'sleeping' && s.billing !== 'sdk' && (!reads(s) || !!term);
const ASK = { answer: answerDecision, check: checkDecision, ignore: ignoreDecision, send: (id, text) => api.call('session.send', { target: [id], text, source: 'bar' }) }; // "계속하기"는 카드의 답이 아니다(from: 'pane'을 달지 않는다)
function Talk({ s, st, card, more, shown, guest, mine, gone, acts }) {
  const t = useT();
  const id = s.sessionId, term = usePaneTerm(id), asking = isAsking(s);
  const [tick, setTick] = useState(0), [down, setDown] = useState(0);
  const showTerm = termShown(s, term);
  // "터미널에서 답하기"로 연 터미널은 질문이 사라지고 조금 지나면 읽기로 돌아간다(이어지는 다음 질문이면 그대로)
  useEffect(() => { if (term !== 'ask' || asking) return undefined; const h = setTimeout(() => readPane(id), BACK_MS); return () => clearTimeout(h); }, [term, asking, id]);
  const answer = () => { setTalkTerm(id, 'ask'); setTick((x) => x + 1); acts.touch(id); };
  const ask = <AskBox key={card ? card.id : st.why || ''} s={s} st={st} card={card} more={more} acts={ASK} onSent={() => setDown((x) => x + 1)} />;
  return (
    <>
      <div className="mt-tk-body" data-face={showTerm ? 'term' : reads(s) ? 'read' : 'sleep'}>
        {showTerm ? (shown ? <Term s={s} tick={tick} acts={acts} /> : <div className="mt-tk-term" />) : reads(s) ? <ReadView s={s} className="talk" size={READ_PX} slim room stopHere={false} place={placeOf(id)} down={down} onTerminal={answer} ask={ask} runs={(p) => <Runs {...p} id={id} sel={guest} acts={acts} />} /> : <Asleep s={s} />}
        {s.interruptedTurn ? <InterruptedBanner s={s} /> : null}
      </div>
      {showTerm && (term === 'ask' || term === 'keep') ? <button type="button" className="mt-tk-back" data-action="talk-read" onClick={() => readPane(id)}>{t('talks.backRead')}</button> : null}
      {showTerm || !reads(s) ? ask : null}
      <PaneQueue s={s} />
      <TalkInput s={s} st={st} mine={mine} gone={gone} to={mine || !!guest} onSent={() => setDown((x) => x + 1)} onType={() => acts.touch(id)} />
    </>
  );
}
function Runs({ id, sel, acts, ...p }) { const t = useT(), l = useStore((st) => st.sessions), crew = useMemo(() => crewRows(l.values(), id, t), [l, id, t]); return <RunBlock {...p} crew={crew} sel={sel} onOpen={(x) => acts.openGuest(id, x)} />; }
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

// ---------- 입력칸 ----------
// 그 칸에 글을 쓰는 중인가: 쓰던 글, 녹음, 칸 안의 글상자에 든 글, 조금 전의 글쇠
let lastKey = { id: null, at: 0 };
function writing(id) {
  const el = document.activeElement, pane = el && el.closest && el.closest('[data-talk]'), me = inputOf(id);
  return hasDraft(id) || !!(me && me.busy()) || !!(pane && pane.dataset.talk === id && /^(TEXTAREA|INPUT)$/.test(el.tagName) && el.value) || (lastKey.id === id && Date.now() - lastKey.at < WRITING_MS);
}
// to: 받는 이를 늘 적는다(손님 칸과 그 부모의 칸. 나란히 있어 헷갈리기 쉽다), mine: 손님 칸, gone: 끝난 손님(쓰던 글을 옮겨 갈 수 있게 읽기만)
function TalkInput({ s, st, onSent, onType, to = false, mine = false, gone = false }) {
  const t = useT();
  const id = s.sessionId, taRef = useRef(null);
  const [text, setText] = useState(() => draftOf(id)), [busy, setBusy] = useState(false), [out, setOut] = useState(false); // out: 녹음 중에 누른 보내기가 나가는 중
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate();
  const voice = useVoice({ text, setText, taRef, inline: false, context: () => ({ sessionId: id }), onSend: (steer) => send(steer) });
  const canSteer = !steerBlock(s), off = st.k === 'off';
  // 보내기 단추가 멈추기로 바뀐 직후(STOP_GUARD_MS)와 새 턴 직후의 누름은 받지 않는다: 보내려던 두 번째 누름이 일을 멈추지 않게. 누르고 있던 것도 마찬가지
  const halt = useStop(s), face = sendFace({ canStop: halt.on, text, voice: voice.active || out, busy }), turned = useRef({ at: 0, down: false }), turnAt = (s.turn && s.turn.startedAt) || 0;
  useLayoutEffect(() => { turned.current = { at: Date.now(), down: false }; }, [face, turnAt]);
  const settled = () => Date.now() - turned.current.at > STOP_GUARD_MS;
  const press = (e) => { if (face !== 'stop') { send(false); return; } if (e.detail ? turned.current.down : settled()) halt.go(); };
  useEffect(() => { saveDraft(id, text); }, [id, text]);
  useLayoutEffect(() => { const el = taRef.current; if (!el) return; el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, TA_MAX) + 'px'; }, [text]);
  async function send(steer) {
    if (off && voice.active) { voice.stop(); toast(inputHint(s, st, canSteer, t)); return; } // 녹음하는 사이 세션이 끝났다: 닫고 까닭을 말한다(글은 초안에 남는다)
    if (off || !enterSend(gate.current)) return;
    let ok = false, mark = -1, cur = text;
    try {
      if (voice.active) { setOut(true); const fin = await voice.finish(); if (!fin.ok) return; cur = voice.current(); }
      if (!cur.trim()) return;
      mark = sendMark(gate.current); setBusy(true); markInteracted(id);
      const r = await api.call('session.send', { target: [id], text: cur, ...(steer && canSteer && thinking(s) ? { steer: true } : {}), source: 'bar', from: 'pane' });
      const fell = steerFellBack(r && r.deliveries); if (fell.length) toast(t('cmdSteer.fell', { names: '@' + s.name, why: t(`cmdSteer.why_${fell[0].why}`) }));
      ok = true; onSent();
    } catch (e) { toast(t('cmd.sendFailed', { error: errText(e) }), 'error'); } finally { setBusy(false); setOut(false); const now = inputOf(id); if (ok && now !== me.current) { if (now) now.sent(cur); else if (draftOf(id) === cur) saveDraft(id, ''); } else if (leaveSend(gate.current, mark, ok)) { setText(''); saveDraft(id, ''); } }
  }
  const place = (add) => { const el = taRef.current, a = el ? [el.selectionStart, el.selectionEnd] : null; setText((c) => { const r = insertAt(c, a ? a[0] : c.length, a ? a[1] : c.length, add); requestAnimationFrame(() => { if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(r.caret, r.caret); } }); return r.text; }); noteEdit(gate.current); };
  const me = useRef(null), live = useRef(false); live.current = voice.active || busy || out;
  useEffect(() => { me.current = { busy: () => live.current, add: (x) => place(x), sent: (x) => setText((c) => (c === x ? '' : c)) }; return holdInput(id, me.current); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (add) => { const now = inputOf(id); if (now) { now.add(add); return; } const c = draftOf(id); saveDraft(id, insertAt(c, c.length, c.length, add).text); }; // 그 사이 칸이 사라졌으면 쓰던 글에 붙인다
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
    if (e.key === 'Escape') { if (mine) { if (!text && !voice.active) return; e.preventDefault(); } e.target.blur(); } // 빈 손님 칸의 Esc는 칸을 닫는다(Talks)
  };
  return (
    <div className="mt-tk-in" data-role="talk-input" data-has={text.trim() ? '1' : undefined}>
      {to ? <div className="mt-tk-to" data-role="talk-to">{t('talks.guest.to', { name: s.name })}</div> : null}
      <VoiceInterim voice={voice} sending={out} />
      {halt.note || (halt.k === 'busy' && face === 'send') ? <div className="mt-tk-halt" role="status" data-role="talk-stop-note" data-k={halt.k}>{t(`read.stop.${halt.note || 'busy'}`)}</div> : null}
      <VoiceButton voice={voice} className="ib" />
      <textarea ref={taRef} className="mt-tk-text" rows={1} value={text} disabled={off && !gone} readOnly={gone} placeholder={halt.k === 'busy' ? t('read.stop.busy') : inputHint(s, st, canSteer, t)} aria-label={t('talks.in.label', { name: s.name })} spellCheck={false} data-field="talk-text"
        onChange={(e) => { noteEdit(gate.current); setText(e.target.value); onType(); }} onKeyDown={key}
        onPaste={(e) => { if (wantsDesktopPaste(e.clipboardData, { desktop })) { e.preventDefault(); pasteDesktop(); return; } const f = isWeb ? filesOf(e.clipboardData) : []; if (f.length) { e.preventDefault(); upload(f); } }}
        onDragOver={(e) => { if (isWeb && hasFiles(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }} onDrop={(e) => { const f = isWeb ? filesOf(e.dataTransfer) : []; if (f.length) { e.preventDefault(); upload(f); } }} />
      {canSteer && thinking(s) && face === 'send' ? <button type="button" className="steer" data-action="talk-steer" title={t('talks.sendNowTitle')} aria-label={t('talks.sendNow')} disabled={busy || (!text.trim() && !voice.active)} onClick={() => send(true)}><Icon name="steer" /><span>{t('talks.sendNow')}</span></button> : null}
      <button type="button" className={`ib send${face === 'stop' ? ' stop' : ''}`} data-action={face === 'stop' ? 'talk-stop' : 'talk-send'} data-k={face === 'stop' ? halt.k : undefined} aria-label={t(face === 'send' ? 'cmd.send' : halt.k === 'busy' ? 'read.stop.busy' : 'read.stop.do')} title={t(face === 'stop' ? 'talks.menu.stop' : 'cmd.send')} aria-disabled={face === 'stop' && halt.k === 'busy' ? true : undefined} disabled={busy || off}
        onPointerDown={() => { turned.current.down = settled(); }} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }} onClick={press}>{face === 'stop' ? <i className="sq" aria-hidden="true" /> : <Icon name="arrowUp" />}</button>
    </div>
  );
}
