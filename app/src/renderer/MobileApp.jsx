// P353: 휴대폰 전용 간소 페이지. 옛 휴대폰 화면(Phone.jsx)을 바꾼다. 무거운 모듈(캔버스, xterm)은 들이지 않는다.
// - 아래 탭: 홈(수, 응답 필요 카드와 번호 단추, 할 일 카드, 작업 완료. "모두 읽기"는 ★ 세션이면 "확인"과 같다), 세션(찾기, ★, 워크스페이스 묶음, 잠든 세션 접기), 내 대화(★ 세션, MobileTalks.jsx)
// - 세션 화면: MobileSession.jsx(P355: 답 | 터미널 보기, 키 줄, 입력)
// - 자료는 mobile-store.js(phone.subscribe의 작은 줄과 이벤트). 세션 화면은 phone.session을 열 때와 그 줄이 바뀔 때 다시 받는다
// - 글자 크기는 옛 휴대폰 화면의 값(mt.phoneTermScale)을 페이지 전체에 쓴다. 키보드가 열리면 보이는 높이(visualViewport)에 맞춘다
// - 알림을 누르면 그 세션 화면을 바로 연다(push.js setOpenHandler, ?open=)
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, toast } from './store.js';
import { useMobile, getMobile, call, cardActed, noteFail } from './mobile-store.js';
import { useT, errText } from './lib/i18n.js';
import { shownRole } from './lib/roles.js'; // 하위의 역할(워커·모더레이터)
import { isPcCard, isLaneCard, laneCardView } from './lib/guard.js'; // P392: PC 전체 CPU 100% 판 카드, P502: 목표 레인 카드(물음은 판이 쓴 글, 단추는 미루기·무시)
import { bootState } from './crash-watch.js'; // 감사 창 01: 가벼운 부팅이면 세션 화면을 저절로 되살리지 않는다
import { homeOf, listOf, needsYou, heldByParent, tierNow, startTab, restoreOpen, PINS_KEY, TAB_KEY, OPEN_GROUPS_KEY, readList, choiceButtons, askClipped, askSig, uiFactor, pageBox, layScreen } from './lib/mobile.js';
import { SESSIONS_VIEW_KEY, readSessionsView, buildMobileTree } from './lib/mobile-tree.js';
import { kbOpenOf } from './lib/phone.js';
import { ToastBox } from './Toast.jsx'; // P407
import { IconMark } from './SchedMark.jsx'; // P407
import { SessionScreen, setStar } from './MobileSession.jsx'; // P355: 세션 화면
import { TalkCards, TalkConv, TalkPicker, talkTurns } from './MobileTalks.jsx'; // 내 대화(★ 세션)
import { pinsToStar } from './lib/my-talks.js';
import { AskText, ChoiceButtons } from './PhoneAsk.jsx';
import { Fold } from './PhoneFold.jsx';
import { prunePhotos } from './photo-store.js';
import { noteLayout } from './lib/phone-telemetry.js'; // P355: 배치 값 한 번(아래 잘림을 숫자로)
import { activeCards, laterCards, snoozeTimes, cardActs, pickDefault, pickedTime, kindWord, choicesOf, kindClass, cardPlace, whenText, heldGroups, heldWhat, heldLine, shapeKey } from './lib/decisions.js';
import { copyText } from './lib/copy-text.js'; // 실행 카드의 명령 복사(PC와 같은 함수)
import { useShapeGuard } from './lib/use-shape-guard.js'; // P439: 목록 모양이 바뀐 직후의 누름 보호
import { clampPhoneScale, PHONE_SCALE_DEFAULT } from './lib/scale.js';
import { isStandalone } from './lib/pwa.js';
import { useConnSteady } from './steady.js';
import { PushButton, PushSheet } from './PhonePush.jsx';
import { UsagePill } from './Usage.jsx'; // P414: 위쪽 줄 구독 사용량 알약(P353 간소 페이지에서 빠졌던 것)
import { setOpenHandler, launchOpen, launchCard, clearLaunchOpen } from './push.js';
import { markInteracted } from './touch.js';
import { DoneMark } from './SessionMarks.jsx';
import { faceFacts, faceTier, ST } from './lib/session-face.js'; // P356: 줄·카드 얼굴
import { liveFromRow, todoCounts } from './lib/phone-row.js';
import './phone.css';
import './mobile.css';
import { MachineChip } from './MachineChip.jsx'; // P447
import { JumpBtn, ConvoJumpSheet } from './ConvoJump.jsx'; // u480f98: 할 일 카드 → 대화에서 보기(화면 가득 시트)
import { DocViewer } from './DocViewer.jsx'; // 원격 웹·휴대폰 전달 문서 바로 보기

const store = () => { try { return localStorage; } catch { return null; } };
const SCALE_KEY = 'mt.phoneTermScale'; // 옛 휴대폰 화면과 같은 값
const readScaleNow = () => { try { return clampPhoneScale(store().getItem(SCALE_KEY)); } catch { return PHONE_SCALE_DEFAULT; } };
const I = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  plus: 'M12 5v14M5 12h14', star: 'm12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z',
  chev: 'm6 9 6 6 6-6', back: 'm15 18-6-6 6-6', right: 'm9 18 6-6-6-6', bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', up: 'M12 19V5M5 12l7-7 7 7',
  talk: 'M4 5h16v11H9l-5 4z',
  x: 'M6 6l12 12M18 6 6 18',
};
const Ic = ({ d, s }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true" style={s ? { width: s, height: s } : undefined}><path d={d} /></svg>;
function useNow(ms) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
function ago(t, at, now) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t('mobile.now');
  if (s < 3600) return t('mobile.min', { n: Math.round(s / 60) });
  if (s < 86400) return t('mobile.hour', { n: Math.round(s / 3600) });
  return t('mobile.day', { n: Math.round(s / 86400) });
}
const wsNameOf = (ws, key) => { const w = ws.find((x) => x.key === key); return w ? w.name : key ? String(key).split('/').filter(Boolean).slice(-1)[0] : ''; };
function lineText(t, s) {
  const l = s.line || {};
  if (l.kind === 'ask') return l.key === 'trust' ? t('phone.ask_trust') : l.key === 'permission' ? `${t('phone.ask_permission', { tool: l.tool || '' })}: ${l.text}` : l.text || t(`phone.ask_${l.key || 'screen'}`);
  if (l.kind === 'shell') return l.text ? '$ ' + l.text : '$';
  return l.text || '';
}

// P356: 세션 얼굴(홈·세션 목록의 줄과 카드). 등급·사실·하네스 표시는 lib/session-face.js, 상태 색은 st-*
const IDLE_TIERS = new Set(['rest', 'sleep', 'done']);
function faceOf(t, s, now) {
  const live = liveFromRow(s);
  const tier = tierNow(faceTier(live), s);
  return { tier, st: ST[tier] || 'ready', f: faceFacts(live, tier, t, now), idle: IDLE_TIERS.has(tier) };
}
const TodoIcon = () => <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 3h.6M4.4 3H10M2 6h.6M4.4 6H10M2 9h.6M4.4 9H10" /></svg>;
// 첫 줄: 이름 · 상태(점과 글, 상태 색) · 지난 시간
function FaceTop({ s, face, extra = null }) {
  const t = useT(); // P447: 기계 칩 글
  const { f, tier } = face;
  const done = tier === 'review';
  return <span className="c1"><span className="cname" data-role="mp-name">{s.name}</span>{s.role ? <span className="mt-mp-role" data-role="mp-role">{shownRole(s.role)}</span> : null}{s.machine ? <MachineChip s={s} t={t} where="phone" /> : null}{extra}<span className="cst" data-role="mp-state">{done ? (f.age ? <span className="cago">{f.age}</span> : null) : <><i />{f.stateText}{f.age ? <span className="cago"> · {f.age}</span> : null}</>}</span></span>;
}
// 둘째 줄: 하네스 표 · 하네스 · 모델
const FaceMeta = ({ face, children = null }) => <span className="c2" data-role="mp-meta"><span className="hb">{face.f.k.mark}</span><span>{face.f.harness}</span>{face.f.api ? <span className="mt-api-tag" data-role="mp-api">API</span> : null}{face.f.sdk ? <span className="mt-api-tag mt-sdk-tag" data-role="mp-sdk">SDK</span> : null}{face.f.model ? <><span className="dotsep">/</span><span>{face.f.model}</span></> : null}{face.f.schedAt ? <span className="mt-mp-sched" data-role="mp-sched"><IconMark icon={face.f.schedRep ? 'repeat' : 'clock'} text={face.f.schedAt} /></span> : null}{children}</span>; // P397: 판 예약 다음 때. P407: ⏰ 대신 선 아이콘
// 오른쪽 위 꼬리표 무리: 할 일 배지 위, 작업 완료 꼬리표
function FaceTags({ t, face, todo = 0 }) {
  const done = face.tier === 'review';
  if (!todo && !done) return null;
  return <span className="mt-mp-tags" data-role="mp-tags">{todo ? <span className="mt-mp-todotag" data-role="mp-todo-badge" data-count={todo}><TodoIcon />{t('mobile.todo')}{todo > 1 ? <b>{todo}</b> : null}</span> : null}{done ? <span className="mt-mp-donetag" data-role="mp-done"><DoneMark />{t('doneMark.tag')}</span> : null}</span>;
}
const faceCls = (face) => ` st-${face.st}${face.f.shell ? ' shell' : ''}${face.idle ? ' idle' : ''}`;

// 연결 알약(짧은 끊김에는 바꾸지 않는다)
function Conn() {
  const t = useT();
  const { conn: raw, grace } = useConnSteady();
  const [rtt, setRtt] = useState(api.rtt);
  useEffect(() => api.on('$rtt', (r) => setRtt(r.rtt)), []);
  const phase = grace || raw.phase === 'open' ? 'open' : raw.phase === 'blocked' ? 'blocked' : 'reconnecting';
  const text = phase === 'open' ? (rtt != null ? t('phone.connRtt', { ms: rtt }) : t('phone.connOpen')) : phase === 'blocked' ? t('phone.connBlocked') : t('phone.connRetry');
  return <button type="button" className="mt-mp-conn" data-role="mp-conn" data-phase={phase} onClick={() => { if (phase !== 'open') api.wake(); }}><i />{text}</button>;
}

// ---------- 뿌리 ----------
const NO_SUBS = [], subDepth = () => { const s = history.state; return s && Array.isArray(s.mtSub) ? s.mtSub.length : 0; };
export function MobileApp() {
  const t = useT();
  const loaded = useMobile((m) => m.loaded);
  const rows = useMobile((m) => m.rows);
  const toasts = useStore((st) => st.toasts);
  const usage = useMobile((m) => m.usage); // P414
  const phase = useMobile((m) => m.phase); // 감사 원격 R4: 연결 단계를 구독해 막힘 덮개를 어느 화면에서든 바로 그린다
  const rootRef = useRef(null);
  const [tab, setTabRaw] = useState(() => { try { return startTab(store().getItem(TAB_KEY)); } catch { return 'home'; } });
  const setTab = (v) => { setTabRaw(v); try { store().setItem(TAB_KEY, v); } catch {} };
  const tabRef = useRef(tab); tabRef.current = tab;
  const [filter, setFilter] = useState(null);
  const deep0 = useRef(null); if (deep0.current == null) deep0.current = subDepth(); // 다시 읽기 전에 들어가 있던 하위의 단계
  const [open, setOpen] = useState(() => { const id = restoreOpen(history.state, bootState()); if (!id && history.state && history.state.mtMobile) try { history.replaceState(null, ''); } catch {} return id; }); // 되살리지 않은 세션 화면 기록은 지운다(뒤로 가기가 페이지 밖으로 나가지 않게)
  const [talk, setTalk] = useState(() => !!(open && history.state && history.state.mtTalk)); // 연 세션을 "내 대화"의 대화 화면으로 보는가(MobileTalks.jsx)
  const [subs, setSubs] = useState([]); // 대화 화면에서 하위 줄로 들어간 길(MobileTalks.jsx TalkSub). 한 단계가 history 한 칸이라 뒤로 가기가 한 단계 위로 간다. 다시 읽으면 부모의 대화부터
  useEffect(() => { const k = deep0.current; if (k) history.go(-(open ? k : k + 1)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toSub = (id) => { const next = [...subs, id]; history.pushState({ mtMobile: open, mtTalk: true, mtSub: next }, ''); setSubs(next); };
  const [spawn, setSpawn] = useState(false);
  const [push, setPush] = useState(false);
  const [focus, setFocus] = useState(null); // P357: 결정 카드 알림을 눌러 갈 카드 { id, n }
  const [scale, setScale] = useState(readScaleNow);
  const fs = uiFactor(scale);

  // 글자 크기(페이지 전체)
  useEffect(() => { document.documentElement.style.setProperty('--mp-fs', String(fs)); document.documentElement.style.setProperty('--mp-scale', String(scale / PHONE_SCALE_DEFAULT)); }, [fs, scale]);
  const bump = (d) => setScale((v) => { const n = clampPhoneScale(Math.round((v + d) * 100) / 100); try { store().setItem(SCALE_KEY, String(n)); } catch {} return n; });
  // 가상 키보드: 보이는 높이에 맞춘다(입력 줄과 빠른 키가 키보드 위에 남는다)
  // P358: 홈 화면 앱은 키보드가 닫혀 있으면 늘 화면 높이(pageBox). html·body·#root도 같은 높이로 맞춘다(문서 높이 793에 걸려 아래가 잘리지 않게).
  //   초점이 들고 날 때(키보드 열고 닫음)와 세션 화면이 열고 닫힐 때도 다시 잰다(iOS가 resize를 늦게 주거나 주지 않는다)
  useEffect(() => {
    const vv = window.visualViewport; const el = rootRef.current; const tall = { w: 0, h: 0 };
    const de = document.documentElement;
    const fit = () => {
      const vh = vv && vv.height > 0 ? vv.height : window.innerHeight;
      if (tall.w !== window.innerWidth) { tall.w = window.innerWidth; tall.h = 0; }
      tall.h = Math.max(tall.h, vh, window.innerHeight);
      const b = pageBox({ vv, innerHeight: window.innerHeight, innerWidth: window.innerWidth, screenW: window.screen && window.screen.width, screenH: window.screen && window.screen.height, standalone: isStandalone(), tallest: tall.h });
      if (el) { el.style.height = b.height + 'px'; el.style.transform = b.top ? 'translateY(' + b.top + 'px)' : ''; }
      de.style.setProperty('--mt-page-h', (b.height + (b.top || 0)) + 'px');
      // P355: 홈 화면 앱이 창 높이를 짧게 주면 html·body도 화면 높이까지(옛 휴대폰 화면 useScreenFix, phone.css html.mt-tall)
      if (b.tall || b.full) { de.style.setProperty('--mt-screen-h', b.height + 'px'); de.classList.add('mt-tall'); } else de.classList.remove('mt-tall');
      // P358: 홈 화면 앱에서 키보드를 닫은 뒤 iOS가 남긴 스크롤(보이는 위치)을 0으로 되돌린다(되돌아오면 scroll 이벤트로 다시 잰다)
      if (b.full && b.top > 0) { try { window.scrollTo(0, 0); } catch {} }
      de.classList.toggle('mt-kb-open', b.kb === true || kbOpenOf({ vvHeight: vh, innerHeight: window.innerHeight, tallest: tall.h }));
    };
    fit();
    const timers = [];
    const later = () => { for (const ms of [60, 350, 900]) timers.push(setTimeout(fit, ms)); if (timers.length > 30) timers.splice(0, timers.length - 30).forEach(clearTimeout); };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    window.addEventListener('resize', fit);
    document.addEventListener('focusin', later); document.addEventListener('focusout', later);
    window.__mtMobileFit = later; // 세션 화면이 열고 닫힐 때 부른다
    de.classList.add('mt-mp-on');
    return () => { timers.forEach(clearTimeout); if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } window.removeEventListener('resize', fit); document.removeEventListener('focusin', later); document.removeEventListener('focusout', later); delete window.__mtMobileFit; de.classList.remove('mt-mp-on', 'mt-kb-open', 'mt-tall'); };
  }, []);
  // 세션 화면은 history에 둔다(뒤로 가기 = 목록)
  useEffect(() => { const onPop = (e) => { setOpen((e.state && e.state.mtMobile) || null); setTalk(!!(e.state && e.state.mtTalk)); setSubs((e.state && e.state.mtSub) || []); }; window.addEventListener('popstate', onPop); return () => window.removeEventListener('popstate', onPop); }, []);
  const go = (id, { replace = false, talk: as = false } = {}) => {
    const k = subDepth(); // 하위의 쪽에 있으면 그 단계들을 먼저 걷는다: 목록과 부모 사이에 남아 뒤로 가기를 막지 않게
    if (!id) { if (history.state && history.state.mtMobile) history.go(-(k + 1)); else setOpen(null); return; }
    if (k) { window.addEventListener('popstate', () => goRef.current(id, { replace, talk: as }), { once: true }); history.go(-k); return; }
    const next = { mtMobile: id, ...(as ? { mtTalk: true } : {}) };
    if (replace || (history.state && history.state.mtMobile)) history.replaceState(next, ''); else history.pushState(next, '');
    setOpen(id); setTalk(as); setSubs([]);
  };
  const goRef = useRef(go); goRef.current = go;
  // 알림을 누르면 그 세션으로(열린 창: 서비스 워커 메시지, 새로 연 창: ?open=)
  // P357: 결정 카드 알림(카드 번호가 있으면)은 홈의 할 일에서 그 카드로 간다(세션 화면이 아니다)
  const talkOpt = (id) => ({ talk: tabRef.current === 'talks' && !!(getMobile().rows.get(id) || {}).channel }); // "내 대화"를 쓰는 중이면 알림의 ★ 세션도 거기서
  const toCard = (card) => { goRef.current(null); setTabRaw('home'); setFocus({ id: card, n: Date.now() }); };
  useEffect(() => setOpenHandler((id, o) => { if (o && o.card) toCard(o.card); else if (getMobile().rows.has(id)) goRef.current(id, talkOpt(id)); }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const launch = useRef(launchOpen());
  const launchC = useRef(launchCard());
  useEffect(() => { const id = launch.current; const card = launchC.current; if ((!id && !card) || !loaded) return; launch.current = null; launchC.current = null; clearLaunchOpen(); if (card) toCard(card); else if (rows.has(id)) goRef.current(id, talkOpt(id)); }, [loaded, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (loaded) prunePhotos((id) => rows.has(id)); }, [loaded, rows]);
  // 옛 "위에 고정"(이 기기)을 ★로 한 번 옮긴다. ★를 끄지는 않는다. 다 옮긴 뒤에만 지운다
  useEffect(() => {
    if (!loaded) return;
    let raw = null; try { raw = store().getItem(PINS_KEY); } catch {}
    if (raw == null) return;
    (async () => { for (const id of pinsToStar(readList(store(), PINS_KEY), getMobile().rows)) await call('session.channel', { session: id, on: true }); try { store().removeItem(PINS_KEY); } catch {} })().catch(() => {}); // 끊기면 다음에 열 때 다시
  }, [loaded]);
  // 연 세션이 사라지면 목록으로
  useEffect(() => { if (open && loaded && !rows.has(open)) { const k = subDepth(); setOpen(null); setSubs([]); try { if (k) history.go(-(k + 1)); else history.replaceState(null, ''); } catch {} } }, [open, loaded, rows]);
  window.__mtMobile = { open: (id, o) => go(id, o), tab: setTab, state: getMobile, toCard: (card) => toCard(card) }; // P357: 시험이 알림 누르기를 흉내 낸다

  const home = useMemo(() => homeOf(rows), [rows]);
  const s = open ? rows.get(open) : null;
  const cards = useMobile((m) => m.cards), turns = useMemo(() => talkTurns(rows, cards), [rows, cards]);
  const conv = talk && s && s.channel ? s.sessionId : null; // ★를 뺐으면 보통 세션 화면으로
  const [gone, setGone] = useState(null); // 뒤로 단추로 닫는 대화 화면: 옆으로 나가는 동안만 남긴다
  useEffect(() => { if (!gone) return undefined; const h = setTimeout(() => setGone(null), 280); return () => clearTimeout(h); }, [gone]);
  const [pick, setPick] = useState(false); // 대화 더하기
  // P355·P358: 자리가 잡힌 뒤 배치 값을 화면마다 한 번 남긴다(홈·세션 목록·맵·세션 화면, 키보드 열림). 창·보이는 높이, 화면, 안전 영역, 뿌리·아래 줄의 아래 끝, html·body 높이
  const layView = loaded ? (s ? 'session' : tab) : null;
  useEffect(() => { if (!layView) return undefined; if (window.__mtMobileFit) window.__mtMobileFit(); const tm = setTimeout(() => noteLayout(layScreen({ view: layView })), 2500); return () => clearTimeout(tm); }, [layView]);
  useEffect(() => {
    const de = document.documentElement; let tm = 0;
    const mo = new MutationObserver(() => { clearTimeout(tm); if (de.classList.contains('mt-kb-open')) tm = setTimeout(() => { if (de.classList.contains('mt-kb-open')) noteLayout('kb'); }, 800); });
    mo.observe(de, { attributes: true, attributeFilter: ['class'] });
    return () => { clearTimeout(tm); mo.disconnect(); };
  }, []);
  const toastsView = <div className="mt-mp-toasts">{toasts.map((x) => <ToastBox key={x.id} t={x} cls="mt-mp-toast" />)}</div>; // P407: 되돌리기 버튼
  return (
    <div className="mt-mp" ref={rootRef} data-role="mp" data-tab={tab} data-view={s ? 'session' : tab}>
      <ConvoJumpSheet useCard={useMpCard} Card={MpJumpCard} useSess={useMpRow} onOpenSession={(id) => go(id)} />
      <DocViewer />
      {s && !conv ? <SessionScreen key={s.sessionId} s={s} onBack={() => go(null)} onGo={(id) => go(id, { replace: true })} needIds={home.needs.map((x) => x.sessionId)} bump={bump} scale={scale} />
        : (
          <>
            <header className="mt-mp-head">
              <h1>{tab === 'home' ? 'Atrium' : t(`mobile.tab_${tab}`)}</h1>
              <span className="mt-mp-sp" />
              <UsagePill compact view={usage} />
              <Conn />
              <PushButton onClick={() => setPush(true)} />
              {tab === 'talks' ? <button type="button" className="mt-mp-ib" data-action="talks-add" aria-label={t('talks.add')} onClick={() => setPick(true)}><Ic d={I.plus} /></button> : <button type="button" className="mt-mp-ib" data-action="mp-new" aria-label={t('phone.newSession')} title={t('phone.newSession')} onClick={() => setSpawn(true)}><Ic d={I.plus} /></button>}
            </header>
            <div className="mt-mp-body" data-role={'mp-' + tab}>
              {!loaded ? <div className="mt-mp-empty">{t('app.connecting')}</div>
                : tab === 'home' ? <Home home={home} onOpen={go} onTab={(k, f) => { setFilter(f || null); setTab(k); }} focus={focus} />
                : tab === 'sessions' ? <Sessions filter={filter} setFilter={setFilter} onOpen={go} />
                : <TalkCards onOpen={(id) => go(id, { talk: true })} onAdd={() => setPick(true)} />}
              {loaded && <span data-role="mp-ready" hidden />}
            </div>
            <nav className="mt-mp-tabs" role="tablist">
              {[['home', I.home], ['sessions', I.list], ['talks', I.talk]].map(([k, d]) => (
                <button key={k} type="button" role="tab" className="mt-mp-tab" data-action={'mp-tab-' + k} aria-selected={tab === k} onClick={() => { if (k === 'sessions') setFilter(null); setTab(k); }}>
                  <Ic d={d} /><span>{t(`mobile.tab_${k}`)}</span>{k === 'home' && home.counts.need > 0 && <span className="badge" data-role="mp-need-badge">{home.counts.need}</span>}{k === 'talks' && turns > 0 && <span className="badge" data-role="mp-talks-badge">{turns}</span>}
                </button>
              ))}
            </nav>
          </>
        )}
      {conv || gone ? <TalkConv id={conv || gone} subs={conv ? subs : NO_SUBS} out={!conv} onSub={toSub} onUp={() => history.back()} onGo={(id) => go(id, { replace: true, talk: true })} onBack={() => { setGone(conv); go(null); }} scale={scale} bump={bump} /> : null}
      {pick && <TalkPicker onClose={() => setPick(false)} />}
      {spawn && <SpawnSheet onClose={() => setSpawn(false)} onStarted={(id) => { setSpawn(false); go(id); }} />}
      {push && <PushSheet onClose={() => setPush(false)} />}
      {phase === 'blocked' && <div className="mt-mp-cover-all" data-role="mp-blocked"><p>{t('phone.connBlocked')}</p></div>}
      {toastsView}
    </div>
  );
}

// ---------- 홈 ----------
function Home({ home, onOpen, onTab, focus = null }) {
  const t = useT();
  const cards = useMobile((m) => m.cards);
  const ws = useMobile((m) => m.workspaces);
  const now = useNow(30000);
  const active = activeCards(cards);
  const later = laterCards(cards);
  const [allRead, setAllRead] = useState(false);
  const [laterOpen, setLaterOpen] = useState(false);
  // P357: 알림을 눌러 온 카드. 지금 목록이면 그 카드를, 나중이면 나중 묶음을 펼쳐 보이고 잠깐 강조한다. 없으면 한 줄
  const [hot, setHot] = useState(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!focus) return undefined;
    const where = cardPlace(cards, focus.id);
    if (where === 'gone') { setGone(true); setHot(null); const tm = setTimeout(() => setGone(false), 6000); return () => clearTimeout(tm); }
    setGone(false); if (where === 'later') setLaterOpen(true); setHot(focus.id);
    const raf = requestAnimationFrame(() => { const el = document.querySelector(`[data-role="mp-todo"][data-id="${focus.id}"]`); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); });
    const tm = setTimeout(() => setHot(null), 2600);
    return () => { cancelAnimationFrame(raf); clearTimeout(tm); };
  }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const todo = useMemo(() => todoCounts(cards), [cards]);
  // P439: 끝낸 카드는 칸째 바로 빠지고(P429 자리표 걷음), 아직 세션에 가지 않은 답은 할 일 맨 위 세션별 붙잡힌 답 줄(MpHeld)에. 모양이 바뀐 직후의 누름은 막는다(#964)
  const held = useMobile((m) => m.held); // P438: 판의 세션별 붙잡힌 답 수
  const heldCards = useMobile((m) => m.heldCards);
  const groups = heldGroups(held, heldCards);
  const guard = useShapeGuard(shapeKey([...groups.map((x) => `h:${x.sessionId}:${x.cards.map((c) => c.id).join(',')}`), ...active.map((d) => `d:${d.id}`)]));
  return (
    <div data-role="mp-home">
      <div className="mt-mp-tiles">
        {[['need', home.counts.need, 'sessions', 'need'], ['work', home.counts.work, 'sessions', 'work'], ['done', home.counts.done, 'sessions', 'done']].map(([k, n, tab, f]) => (
          <button key={k} type="button" className="mt-mp-tile" data-k={k} data-role="mp-tile" onClick={() => onTab(tab, f)}><b>{n}</b><span>{t(`mobile.count_${k}`)}</span></button>
        ))}
      </div>
      {home.needs.length > 0 && <div className="mt-mp-sec need"><h2>{t('mobile.count_need')}</h2><b>{home.counts.need}</b></div>} {/* P384: 부모가 처리 중인 하위 질문은 세지 않는다 */}
      {home.needs.map((s) => <NeedCard key={s.sessionId} s={s} ws={ws} now={now} onOpen={onOpen} todo={todo.get(s.sessionId) || 0} />)}
      <div className="mt-mp-sec"><h2>{t('mobile.todo')}</h2><b>{active.length}</b></div>
      {gone && <div className="mt-mp-gone" data-role="mp-card-gone" role="status">{t('mobile.cardGone')}</div>}
      <div className="mt-mp-todo-flow" data-role="mp-todo-flow" data-settling={guard.settling ? '1' : undefined} onPointerDownCapture={guard.onPointerDownCapture} onClickCapture={guard.onClickCapture}>
        {groups.map((x) => <MpHeld key={x.sessionId} g={x} t={t} />)}
        {!active.length && !groups.length && <div className="mt-mp-empty small">{t('mobile.noTodo')}</div>}
        {active.map((d) => <TodoCard key={d.id} d={d} now={now} cards={cards} hot={hot === d.id} />)}
      </div>
      {later.length > 0 && (
        <div className={'mt-mp-later' + (laterOpen ? ' open' : '')} data-role="mp-later" data-count={later.length}>
          <button type="button" className="mt-mp-later-head" data-action="mp-later-toggle" aria-expanded={laterOpen} onClick={() => setLaterOpen((v) => !v)}><span>{laterOpen ? '▾' : '▸'}</span>{t('mobile.later', { n: later.length })}</button>
          {laterOpen && later.map((d) => <TodoCard key={d.id} d={d} now={now} cards={cards} hot={hot === d.id} later />)}
        </div>
      )}
      {home.done.length > 0 && (
        <>
          <div className="mt-mp-sec"><h2>{t('mobile.done')}</h2><b>{home.done.length}</b><span className="mt-mp-sp" /><button type="button" data-action="mp-read-all" disabled={allRead} onClick={() => { setAllRead(true); Promise.all(home.done.map((s) => call(s.doneAt ? 'session.dealt' : 'session.markSeen', { session: s.sessionId }).catch(() => 0))).finally(() => setAllRead(false)); }}>{t('mobile.readAll')}</button></div>
          {home.done.slice(0, 8).map((s) => <Row key={s.sessionId} s={s} ws={ws} now={now} onOpen={onOpen} showWs todo={todo.get(s.sessionId) || 0} />)}
        </>
      )}
    </div>
  );
}

// 응답 필요 카드: 요청 보기의 번호 단추, Esc, 열기. 누른 키는 session.keys로 그 패널에(어느 하네스든 같다)
function NeedCard({ s, ws, now, onOpen, todo = 0 }) {
  const t = useT();
  const face = faceOf(t, s, now);
  const [busy, setBusy] = useState(false);
  // 전체 보기: 줄 목록에는 짧은 글만 있어 누를 때 온 글을 받는다(세션을 열지 않는다). 요청이 바뀌면 접는다
  const [full, setFull] = useState(null);
  const askKey = s.state + '|' + askSig(s.ask);
  const keyRef = useRef(askKey); keyRef.current = askKey;
  useEffect(() => { setFull(null); }, [askKey]);
  const more = () => { if (full) { setFull(null); return; } const at = askKey; call('phone.session', { session: s.sessionId, peek: true, brief: true }).then((d) => { if (keyRef.current === at && d && d.ask) setFull(d.ask); }).catch((e) => toast(t('phoneFold.failed', { error: errText(e) }), 'error')); };
  const press = (k) => { if (busy) return; setBusy(true); markInteracted(s.sessionId); call('session.keys', { session: s.sessionId, keys: [k] }, { kind: 'keys' }).catch((e) => { if (e.code !== 'disconnected') toast(t('phoneKeys.failed', { error: errText(e) }), 'error'); }).finally(() => setTimeout(() => setBusy(false), 400)); };
  const a = s.ask;
  const btns = s.state === 'trust_wait' ? [] : choiceButtons(full || a);
  const title = s.state === 'trust_wait' ? t('phone.ask_trust') : a && a.kind === 'permission' ? t('phone.ask_permission', { tool: a.tool || '' }) : a && a.question ? a.question : t(`phone.ask_${(s.line && s.line.key) || 'screen'}`);
  const sub = s.line && s.line.text;
  const held = heldByParent(s); // P384: 부모가 처리 중(흐리게만, 수에서 뺌). 사람도 답할 수는 있다
  return (
    <div className={'mt-mp-card need mt-mp-face' + faceCls(face) + (held ? ' held' : '')} data-role="mp-need" data-name={s.name} data-tier={face.tier} data-held={held ? 'parent' : undefined}>
      <FaceTags t={t} face={face} todo={todo} />
      <div className="mt-mp-face-in"><FaceTop s={s} face={face} /><FaceMeta face={face}><span className="dotsep">/</span><span>{wsNameOf(ws, s.workspaceKey)}</span></FaceMeta></div>
      {held && <div className="mt-mp-held" data-role="mp-held">{t('p384.held', { parent: (s.held && s.held.parent) || '?' })}</div>} {/* P384 */}
      {full ? <>{a && a.kind !== 'permission' && a.question ? null : <div className="mt-mp-q">{title}</div>}<AskText a={full} /></> : <><div className="mt-mp-q">{title}</div>{sub && <div className="mt-mp-sub">{sub}</div>}</>}
      {(full || askClipped(s)) && <button type="button" className="mt-mp-morelink" data-action="mp-need-full" aria-expanded={!!full} onClick={more}>{t(full ? 'phoneFold.less' : 'phoneFold.all')}</button>}
      <div className="mt-mp-acts">
        <ChoiceButtons btns={btns} press={press} disabled={busy} />
        {s.state !== 'trust_wait' && <button type="button" className="mt-mp-btn ghost" data-mp-choice="esc" disabled={busy} onClick={() => press('esc')}>Esc</button>}
        <span className="mt-mp-sp" />
        <button type="button" className="mt-mp-btn ghost" data-action="mp-need-open" onClick={() => onOpen(s.sessionId)}>{t('common.open')} ›</button>
      </div>
    </div>
  );
}

// 할 일 카드: 결정(보기·답 쓰기), 실행(명령 복사·했음), 확인(됐다·안 됐다), 미루기(1시간·내일 아침·날짜 고르기)·무시
// P357: 종류 꼬리표는 PC와 같은 말(userTasks.kind), 자동 카드는 작은 "자동". hot = 알림을 눌러 온 카드(잠깐 강조). later = 나중 묶음(꺼내기만)
// P439: 붙잡힌 답 줄(휴대폰 홈 할 일 맨 위, 세션마다 하나). PC Decisions.jsx HeldBlock과 같다: 답 하나면 한 줄에 [되돌리기][지금 보내기], 여럿이면 머리에 지금 보내기·답마다 되돌리기
function MpHeld({ g, t }) {
  const [sending, setSending] = useState(false);
  const [undoing, setUndoing] = useState(() => new Set());
  const rowName = (g.cards[0] && g.cards[0].name) || '?';
  const send = () => {
    if (sending) return; setSending(true);
    call('decision.flush', { sessionId: g.sessionId }, { kind: 'todo' })
      .then(() => toast(t('autoDecisions.flushed', { name: rowName, n: g.n })))
      .catch((e) => { setSending(false); toast(t('decisions.fail', { error: errText(e) }), 'error'); });
  };
  const undo = (x) => {
    if (sending || undoing.has(x.id)) return;
    setUndoing((s) => new Set([...s, x.id]));
    call('decision.undo', { id: x.id }, { kind: 'todo' }).catch((e) => { setUndoing((s) => { const n = new Set(s); n.delete(x.id); return n; }); toast(t('p429.undoFail', { error: errText(e) }), 'error'); });
  };
  const one = g.cards.length === 1 && g.n === 1;
  const state = sending ? t('p438.sending') : t(heldLine(g.when)[0], { n: g.n }); // card-replies: PC와 같은 말
  const sendBtn = <button type="button" className="mt-mp-btn attn" data-action="mp-todo-send" disabled={sending} onClick={send}>{t('autoDecisions.sendNow')}</button>;
  return (
    <div className="mt-mp-card mt-mp-held-card" data-role="mp-held-answers" data-when={g.when || undefined} data-session={g.sessionId} data-count={g.n} data-state={sending ? 'sending' : undefined}>
      <div className="mt-mp-todo-line"><span className="nm">@{rowName}</span><span className="held-state" data-role="mp-held-state">{state}</span>{one ? null : <span className="held-btns">{sendBtn}</span>}</div>
      {g.cards.map((x) => (
        <div key={x.id} className="mt-mp-held-row" data-role="mp-held-card" data-id={x.id} data-act={x.act}>
          <div className="held-text"><Fold className="held-what" role="mp-held-what">{heldWhat(x, t)}</Fold><Fold className="held-q" role="mp-held-q">{x.question}</Fold></div>
          <span className="held-btns"><button type="button" className="mt-mp-btn" data-action="mp-todo-undo" disabled={sending || undoing.has(x.id)} onClick={() => undo(x)}>{undoing.has(x.id) ? t('p429.undoing') : t('p429.undo')}</button>{one ? sendBtn : null}</span>
        </div>
      ))}
    </div>
  );
}

// u480f98: 대화에서 보기 시트 아래의 카드 몸통(같은 TodoCard)
const useMpCard = (id) => useMobile((m) => m.cards.find((d) => Number(d.id) === Number(id)) || null);
const useMpRow = (id) => useMobile((m) => m.rows.get(id));
function MpJumpCard({ d }) { const cards = useMobile((m) => m.cards); return <TodoCard d={d} now={Date.now()} cards={cards} />; }
const MP_ACT = { answer: 'mp-todo-answer', did: 'mp-todo-done', ok: 'mp-todo-ok', fail: 'mp-todo-fail' };
const MP_LABEL = { did: 'userTasks.did', ok: 'userTasks.ok', fail: 'userTasks.fail' }; // 단추 말은 PC(Decisions.jsx AnswerBody)와 같은 사전 키
// 명령(PC Decisions.jsx Cmds와 같다: 고정폭, 명령마다 복사). 판이 실행 카드의 명령을 phone.cards에 싣는다(backend/src/phone.mjs cardOf)
function MpCmds({ d, t }) {
  const [done, setDone] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!Array.isArray(d.cmds) || !d.cmds.length) return null;
  const copy = async (c, i) => {
    const ok = await copyText(c);
    setDone(ok ? i : null); clearTimeout(timer.current); timer.current = setTimeout(() => setDone(null), 1500);
    toast(ok ? t('userTasks.copied') : t('userTasks.copyFail'), ok ? undefined : 'error');
  };
  return (
    <div className="mt-mp-cmds" data-role="mp-todo-cmds">
      {d.cmds.map((c, i) => <div key={i} className="mt-mp-cmd" data-role="mp-todo-cmd"><code>{c}</code><button type="button" className={'mt-mp-btn' + (done === i ? ' ok' : '')} data-action="mp-todo-copy" onClick={() => copy(c, i)}>{done === i ? t('userTasks.copiedShort') : t('userTasks.copy')}</button></div>)}
    </div>
  );
}
// 2026-12-13: 끝 동작은 PC와 같은 짝(lib/decisions.js cardActs). 지금 카드는 미루기(1시간·내일 아침·날짜 고르기)·무시, 나중 카드는 꺼내기·무시. 어느 종류든 무시가 있다
export function TodoCard({ d, now, cards, hot = false, later = false }) { // P357: 세션 화면(MobileSession.jsx)의 겹친 카드도 쓴다(보기 글은 홈과 같이 줄이지 않는다)
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [snz, setSnz] = useState(false);
  const [pick, setPick] = useState(null); // 날짜 고르기 칸(datetime-local 값) | null
  const run = (method, params, okText = null) => {
    if (busy) return; setBusy(true);
    call(method, { id: d.id, ...params }, { kind: 'todo' }).then(() => {
      cardActed(d.id, method, params); // 감사 창 08: 지금 목록에서 그 카드만(미루기는 나중 목록에 남는다)
      if (okText) toast(okText);
    }).catch((e) => toast(t('mobile.todoFailed', { error: errText(e) }), 'error')).finally(() => setBusy(false)); };
  const st = snoozeTimes(now);
  const acts = cardActs(d, { later }); // PC와 같은 끝 동작 짝(무시는 늘)
  const snooze = (until) => { if (until) run('decision.snooze', { until }, t('userTasks.s.snoozed', { when: whenText(until, now) })); };
  const ignoreBtn = <button type="button" className="mt-mp-btn ghost" data-action="mp-todo-ignore" title={t('decisions.ignoreTitle')} disabled={busy} onClick={() => run('decision.ignore', {}, t('userTasks.s.ignored'))}>{t('decisions.ignore')}</button>;
  // 할 일 카드 합치기(2026-12-10): 결정·실행·확인은 한 몸통(PC Decisions.jsx AnswerBody와 같다). 보기 단추(앞세우지 않음, 추천은 작은 표식) + 늘 보이는 자유 답 칸. 판 카드(폭주·PC·레인)는 답하지 않는다
  const answerable = d.kind !== 'guard';
  const top = <div className="mt-mp-todo-line"><span className="nm">{isLaneCard(d) ? t('planWork.laneName', laneCardView(d)) : isPcCard(d) ? t('p392.pc') : String(d.sessionId || '').startsWith('@') ? d.name /* 판 세션이 아닌 카드('@worktrees'·'@loops')는 이름만 */ : `@${d.name}`}</span><span className={`kind k-${kindClass(d.kind)}${isLaneCard(d) ? ' lane' : ''}`} data-k={d.kind} data-role="mp-todo-kind">{t(isLaneCard(d) ? 'planWork.laneKind' : isPcCard(d) ? 'p392.kind' : kindWord(d.kind))}</span>{d.auto && <span className="auto" data-role="mp-todo-auto">{t('autoDecisions.tag')}</span>}<span className="when">{ago(t, d.createdAt, now)}</span><JumpBtn d={d} /></div>; // u480f98: 대화에서 보기
  const q = isLaneCard(d) ? (d.question && String(d.question).trim() ? d.question : t(laneCardView(d).why ? `planWork.laneQ.${laneCardView(d).why}` : 'planWork.laneName', laneCardView(d))) : isPcCard(d) ? t('p392.cardQ') : d.kind === 'guard' ? t('guard.cardQ') : d.question;
  if (later) return (
    <div className={`mt-mp-card mt-mp-todo k-${d.kind} later` + (isLaneCard(d) ? ' lane' : '') + (hot ? ' hot' : '')} data-role="mp-todo" data-id={d.id} data-kind={d.kind} data-scope={isLaneCard(d) ? 'lane' : undefined} data-later="1" data-hot={hot ? '1' : undefined}>
      {top}
      <div className="mt-mp-q">{q}</div>
      <div className="mt-mp-why">{d.cond ? t('userTasks.cond', { text: d.cond }) : d.wakeAt ? t('userTasks.at', { when: whenText(d.wakeAt, now) }) : null}</div>
      <div className="mt-mp-acts"><button type="button" className="mt-mp-btn" disabled={busy} data-action="mp-later-raise" title={t('userTasks.raiseTitle')} onClick={() => { if (busy) return; setBusy(true); call('decision.raise', { id: d.id }, { kind: 'todo' }).then(() => toast(t('userTasks.s.raised'))).catch((e) => toast(t('mobile.todoFailed', { error: errText(e) }), 'error')).finally(() => setBusy(false)); }}>{t('userTasks.raise')}</button><span className="mt-mp-end">{acts.includes('ignore') ? ignoreBtn : null}</span></div>
    </div>
  );
  return (
    <div className={`mt-mp-card mt-mp-todo k-${kindClass(d.kind)}` + (isLaneCard(d) ? ' lane' : '') + (hot ? ' hot' : '')} data-role="mp-todo" data-id={d.id} data-kind={d.kind} data-scope={isLaneCard(d) ? 'lane' : undefined} data-why={isLaneCard(d) ? laneCardView(d).why || undefined : undefined} data-hot={hot ? '1' : undefined}>
      {top}
      <div className="mt-mp-q">{q}</div>
      {d.why && <div className="mt-mp-why">{d.why}</div>}
      <MpCmds d={d} t={t} />
      <div className="mt-mp-acts">
        {answerable && choicesOf(d).map((c) => <button key={c.key} type="button" className={'mt-mp-btn mt-mp-opt' + (c.act === 'fail' ? ' fail' : '') + (c.rec ? ' rec' : '')} disabled={busy} data-action={MP_ACT[c.act]} data-rec={c.rec ? '1' : undefined} onClick={() => (c.act === 'answer' ? run('decision.answer', { answer: c.value }) : c.act === 'did' ? run('decision.done', {}) : run('decision.check', { ok: c.act === 'ok' }))}>{c.text != null ? c.text : t(MP_LABEL[c.act])}{c.rec ? <span className="mt-mp-rec" data-role="mp-todo-rec">{t('userTasks.rec')}</span> : null}</button>)}
        <span className="mt-mp-end">{/* 미루기·무시는 한 묶음: 좁은 폭에서 접혀도 함께 오른쪽에 */}
        <button type="button" className="mt-mp-btn ghost" data-action="mp-todo-snooze" aria-expanded={snz} title={t('userTasks.snoozeTitle')} onClick={() => { setSnz((v) => !v); setPick(null); }}>{t('userTasks.snooze')}</button>
        {acts.includes('ignore') ? ignoreBtn : null}{/* P505: 레인 카드는 묻는 것이 아니라 알림이라 PC처럼 무시로 치운다. 2026-12-13: 모든 카드에 무시(PC IgnoreBtn과 같은 decision.ignore) */}
        </span>
      </div>
      {snz && (
        <div className="mt-mp-acts sub mt-mp-snooze" data-role="mp-snooze-menu">
          <button type="button" className="mt-mp-btn" data-action="mp-snooze-hour" disabled={busy} onClick={() => snooze(st.hour)}>{t('userTasks.snoozeHour')}</button>
          <button type="button" className="mt-mp-btn" data-action="mp-snooze-morning" disabled={busy} onClick={() => snooze(st.morning)}>{t('userTasks.snoozeMorning')}</button>
          {pick == null
            ? <button type="button" className="mt-mp-btn" data-action="mp-snooze-pick" disabled={busy} onClick={() => setPick(pickDefault(now))}>{t('userTasks.snoozePick')}</button>
            : <span className="mt-mp-snooze-pick"><input type="datetime-local" data-field="mp-snooze-when" value={pick} onChange={(e) => setPick(e.target.value)} /><button type="button" className="mt-mp-btn pri" data-action="mp-snooze-set" disabled={busy || !pickedTime(pick)} onClick={() => snooze(pickedTime(pick))}>{t('userTasks.snoozeSet')}</button></span>}
          <button type="button" className="mt-mp-btn ghost" data-action="mp-snooze-cancel" aria-label={t('common.close')} onClick={() => { setSnz(false); setPick(null); }}>×</button>
        </div>
      )}
      {answerable && (
        <form className="mt-mp-reply" data-role="mp-todo-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run('decision.answer', { answer: text.trim() }); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('decisions.placeholder')} enterKeyHint="send" autoCapitalize="off" data-field="mp-todo-text" />
          <button type="submit" className="mt-mp-btn pri" disabled={busy || !text.trim()}>{t('phone.send')}</button>
        </form>
      )}
    </div>
  );
}

// 세션 줄 하나. P356: 얼굴(이름·상태 색·지난 시간 / 하네스·모델 / 지금 일·마지막 한 줄, 작업 완료·할 일 꼬리표)
function Row({ s, ws, now, onOpen, showWs = false, star = false, todo = 0 }) {
  const t = useT();
  const need = needsYou(s);
  const face = faceOf(t, s, now);
  const l = s.line || {};
  const line = lineText(t, s);
  return (
    <div className={'mt-mp-row mt-mp-face' + (need ? ' need' : '') + faceCls(face)} data-role="mp-row" data-name={s.name} data-state={s.state} data-tier={face.tier}>
      <FaceTags t={t} face={face} todo={todo} />
      <button type="button" className="mt-mp-row-hit" onClick={() => onOpen(s.sessionId)}>
        <span className="mt-mp-row-main mt-mp-face-in">
          <FaceTop s={s} face={face} />
          <FaceMeta face={face}>{showWs ? <><span className="dotsep">/</span><span>{wsNameOf(ws, s.workspaceKey)}</span></> : null}</FaceMeta>
          {line ? <span className="c3" data-role="mp-line" data-kind={l.kind}><b>{t(`mobile.kind.${face.f.lineKind}`)}</b>{line}</span> : null}
        </span>
      </button>
      {star && s.kind !== 'shell' && <button type="button" className={'mt-mp-pin' + (s.channel ? ' on' : '')} data-action="mp-star" aria-pressed={!!s.channel} aria-label={t(s.channel ? 'mobile.unstar' : 'mobile.star')} onClick={() => setStar(s, !s.channel)}><Ic d={I.star} /></button>}
    </div>
  );
}

// ---------- 세션 목록 · 트리(전체) ----------
const TREE_SUMMARY_KEYS = ['need', 'work', 'idle', 'sleep'];
const TREE_ONLY_FILTERS = new Set(['idle', 'sleep']);

function TreeNode({ item, now, onOpen, todo = 0 }) {
  const t = useT();
  const { s, depth, guides, context, asleep } = item;
  const need = needsYou(s);
  const face = faceOf(t, s, now);
  const l = s.line || {};
  const line = lineText(t, s);
  const done = face.tier === 'review';
  return (
    <div
      className={'mt-mt-node' + (context ? ' ctx' : '') + (asleep ? ' asleep' : '')}
      data-role="mp-tree-node"
      data-depth={depth}
      data-session={s.sessionId}
      data-context={context ? '1' : undefined}
    >
      {guides.length > 0 && (
        <span className="mt-mt-guides" aria-hidden="true">
          {guides.map((g, i) => <span key={i} className={'mt-mt-g ' + g} />)}
        </span>
      )}
      <button
        type="button"
        className={'mt-mt-card mt-mp-face' + (need ? ' need' : '') + faceCls(face) + (context ? ' ctx' : '') + (asleep ? ' asleep' : '')}
        data-role="mp-tree-card"
        data-name={s.name}
        data-state={s.state}
        data-tier={face.tier}
        onClick={() => onOpen(s.sessionId)}
      >
        <FaceTags t={t} face={face} todo={todo} />
        <span className="mt-mt-in">
          <span className="mt-mt-top">
            <i className="mt-mt-dot" aria-hidden="true" />
            <span className="cname" data-role="mp-name">{s.name}</span>
            {s.role ? <span className="mt-mp-role" data-role="mp-role">{shownRole(s.role)}</span> : null}
            {s.machine ? <MachineChip s={s} t={t} where="phone" /> : null}
            <span className="mt-mt-st" data-role="mp-state">{done ? (face.f.age || '') : face.f.stateText}</span>
          </span>
          <span className="mt-mt-meta" data-role="mp-meta">
            <span className="hb">{face.f.k.mark}</span>
            <span className="mt-mt-hm">{face.f.harness}{face.f.model ? ` / ${face.f.model}` : ''}</span>
            {face.f.api ? <span className="mt-api-tag" data-role="mp-api">API</span> : null}
            {face.f.sdk ? <span className="mt-api-tag mt-sdk-tag" data-role="mp-sdk">SDK</span> : null}
            {!done && face.f.age ? <span className="mt-mt-age">{face.f.age}</span> : null}
          </span>
          {line ? <span className="mt-mt-line" data-role="mp-line" data-kind={l.kind}><b>{t(`mobile.kind.${face.f.lineKind}`)}</b>{line}</span> : null}
        </span>
      </button>
    </div>
  );
}

function Sessions({ filter, setFilter, onOpen }) {
  const t = useT();
  const rows = useMobile((m) => m.rows);
  const ws = useMobile((m) => m.workspaces);
  const now = useNow(30000);
  const [q, setQ] = useState('');
  const [view, setViewRaw] = useState(() => readSessionsView(store()));
  const setView = (next) => {
    if (next === 'list' && TREE_ONLY_FILTERS.has(filter)) setFilter(null);
    setViewRaw(next);
    try { store().setItem(SESSIONS_VIEW_KEY, next); } catch {}
  };
  const [shut, setShut] = useState(() => new Set(readList(store(), OPEN_GROUPS_KEY)));
  const [sleepOpen, setSleepOpen] = useState(() => new Set());
  const listView = useMemo(() => (view === 'list' ? listOf(rows, ws, { query: q, filter }) : null), [view, rows, ws, q, filter]);
  const treeView = useMemo(() => (view === 'tree' ? buildMobileTree(rows, ws, { query: q, filter }) : null), [view, rows, ws, q, filter]);
  const cards = useMobile((m) => m.cards);
  const todo = useMemo(() => todoCounts(cards), [cards]);
  const flip = (k) => { const n = new Set(shut); const key = String(k); if (n.has(key)) n.delete(key); else n.add(key); setShut(n); try { store().setItem(OPEN_GROUPS_KEY, JSON.stringify([...n])); } catch {} };
  const searching = !!q.trim() || !!filter;
  return (
    <div data-role="mp-list" data-view={view}>
      <div className="mt-mp-search">
        <input type="search" data-field="mp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('mobile.search')} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
        <div className="mt-mp-seg" role="tablist" aria-label={t('mobile.viewSwitch')} data-role="mp-view-seg">
          <button type="button" role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'on' : ''} data-action="mp-view-list" onClick={() => setView('list')}>{t('mobile.viewList')}</button>
          <button type="button" role="tab" aria-selected={view === 'tree'} className={view === 'tree' ? 'on' : ''} data-action="mp-view-tree" onClick={() => setView('tree')}>{t('mobile.viewTree')}</button>
        </div>
      </div>
      {filter && <div className="mt-mp-filter"><button type="button" className="mt-mp-chip" data-action="mp-filter-clear" onClick={() => setFilter(null)}>{t(view === 'tree' && TREE_SUMMARY_KEYS.includes(filter) ? `mobile.tree_${filter}` : `mobile.count_${filter}`)}<Ic d={I.x} s={14} /></button></div>}
      {view === 'tree' && treeView ? (
        <div className="mt-mt-wrap" data-role="mp-tree">
          <div className="mt-mt-summary" role="group" aria-label={t('mobile.treeSummary')} data-role="mp-tree-summary">
            {TREE_SUMMARY_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                className="mt-mt-pill"
                data-k={k}
                data-action={'mp-tree-filter-' + k}
                aria-pressed={filter === k}
                onClick={() => setFilter(filter === k ? null : k)}
              >
                <span className="mt-mt-pill-n"><i aria-hidden="true" /><b>{treeView.counts[k]}</b></span>
                <span className="mt-mt-pill-l">{t(`mobile.tree_${k}`)}</span>
              </button>
            ))}
          </div>
          {treeView.groups.map((g) => {
            const key = String(g.key);
            const closed = !searching && shut.has(key);
            const showSleep = searching || sleepOpen.has(key) || !g.items.length;
            return (
              <section key={key} data-role="mp-tree-group" data-ws={g.name || ''}>
                <button type="button" className="mt-mp-group" aria-expanded={!closed} onClick={() => flip(key)}>
                  <Ic d={I.chev} />
                  <span>{g.name || t('phone.noRepo')}</span>
                  {g.need > 0 && <span className="mt-mp-dot" data-tone="waiting" />}
                  {g.work > 0 && <span className="mt-mp-dot" data-tone="working" />}
                  <span className="n">{searching ? g.matchedTotal : g.total}</span>
                </button>
                {!closed && g.items.map((item) => <TreeNode key={item.s.sessionId} item={item} now={now} onOpen={onOpen} todo={todo.get(item.s.sessionId) || 0} />)}
                {!closed && g.sleeping.length > 0 && (showSleep
                  ? g.sleeping.map((item) => <TreeNode key={item.s.sessionId} item={item} now={now} onOpen={onOpen} todo={todo.get(item.s.sessionId) || 0} />)
                  : <button type="button" className="mt-mp-more" data-action="mp-show-sleeping" onClick={() => setSleepOpen((x) => new Set([...x, key]))}>{t('mobile.showSleeping', { n: g.sleeping.length })}</button>)}
              </section>
            );
          })}
          {!treeView.total && <div className="mt-mp-empty">{searching ? t('mobile.noMatch') : t('phone.empty')}</div>}
        </div>
      ) : listView ? (
        <>
          {listView.groups.map((g) => {
            const key = String(g.key);
            const closed = !searching && shut.has(key);
            const showSleep = searching || sleepOpen.has(key) || !g.live.length;
            return (
              <section key={key} data-role="mp-group" data-ws={g.name || ''}>
                <button type="button" className="mt-mp-group" aria-expanded={!closed} onClick={() => flip(key)}><Ic d={I.chev} /><span>{g.name || t('phone.noRepo')}</span>{g.need > 0 && <span className="mt-mp-dot" data-tone="waiting" />}<span className="n">{g.total}</span></button>
                {!closed && g.live.map((s) => <Row key={s.sessionId} s={s} ws={ws} now={now} onOpen={onOpen} star todo={todo.get(s.sessionId) || 0} />)}
                {!closed && g.sleeping.length > 0 && (showSleep ? g.sleeping.map((s) => <Row key={s.sessionId} s={s} ws={ws} now={now} onOpen={onOpen} star todo={todo.get(s.sessionId) || 0} />)
                  : <button type="button" className="mt-mp-more" data-action="mp-show-sleeping" onClick={() => setSleepOpen((x) => new Set([...x, key]))}>{t('mobile.showSleeping', { n: g.sleeping.length })}</button>)}
              </section>
            );
          })}
          {!listView.total && <div className="mt-mp-empty">{searching ? t('mobile.noMatch') : t('phone.empty')}</div>}
        </>
      ) : null}
    </div>
  );
}

// ---------- 세션 화면: MobileSession.jsx(P355) ----------

// ---------- 새 세션 ----------
function SpawnSheet({ onClose, onStarted }) {
  const t = useT();
  const [info, setInfo] = useState(null);
  const [lid, setLid] = useState(null);
  const [ws, setWs] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { call('phone.spawnInfo').then((r) => { setInfo(r); const favs = r.launchers.filter((l) => r.favorites.includes(l.id)); const list = favs.length ? favs : r.launchers; setLid(list[0] ? list[0].id : null); setWs(r.current || (r.workspaces[0] && r.workspaces[0].key) || null); }).catch((e) => toast(errText(e), 'error')); }, []);
  const favs = info ? info.launchers.filter((l) => info.favorites.includes(l.id)).sort((a, b) => info.favorites.indexOf(a.id) - info.favorites.indexOf(b.id)) : [];
  const list = info ? (favs.length ? favs : info.launchers) : [];
  const W = info && info.workspaces.find((w) => w.key === ws);
  const L = list.find((l) => l.id === lid);
  const clean = name.trim();
  async function start() {
    if (!L || !W || busy) return;
    setBusy(true);
    try {
      const r = await call('session.spawn', { cwd: W.root, launcher: L.id, ...(clean ? { name: clean } : {}) }, { kind: 'spawn' });
      const t0 = Date.now();
      const wait = () => { if (getMobile().rows.has(r.sessionId)) return onStarted(r.sessionId); if (Date.now() - t0 < 15000) setTimeout(wait, 250); else onClose(); };
      wait();
    } catch (e) { toast(t('spawn.failed', { error: errText(e) }), 'error'); setBusy(false); }
  }
  return (
    <div className="mt-mp-sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mt-mp-sheet" data-role="mp-spawn" role="dialog" aria-label={t('phone.newSession')}>
        <div className="mt-mp-sheet-h"><h3>{t('phone.newSession')}</h3><button type="button" className="mt-mp-ib" aria-label={t('common.close')} onClick={onClose}><Ic d={I.x} /></button></div>
        {!info ? <div className="mt-mp-empty">{t('common.loading')}</div> : (
          <>
            <div className="mt-mp-label">{favs.length ? t('phone.launchersRail') : t('phone.launchers')}</div>
            <div className="mt-mp-choices">{list.map((l) => <button key={l.id} type="button" className="mt-mp-choice" aria-pressed={l.id === lid} data-launcher={l.id} onClick={() => setLid(l.id)}>{l.name}</button>)}{!list.length && <div className="mt-mp-empty">{t('phone.noLaunchers')}</div>}</div>
            <div className="mt-mp-label">{t('phone.repo')}</div>
            <div className="mt-mp-choices">{info.workspaces.map((w) => <button key={w.key} type="button" className="mt-mp-choice" aria-pressed={w.key === ws} data-ws={w.key} onClick={() => setWs(w.key)}>{w.name}</button>)}{!info.workspaces.length && <div className="mt-mp-empty">{t('phone.noRepos')}</div>}</div>
            <label className="mt-mp-label" htmlFor="mt-mp-spawn-name">{t('quickName.label')}</label>
            <input id="mt-mp-spawn-name" className="mt-mp-field" value={name} maxLength={40} autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={t('quickName.ph')} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="mt-mp-btn pri wide" data-action="mp-spawn-go" disabled={!L || !W || busy} onClick={start}>{busy ? t('phone.starting') : t('phone.start', { name: L ? L.name : '' })}</button>
          </>
        )}
      </div>
    </div>
  );
}
