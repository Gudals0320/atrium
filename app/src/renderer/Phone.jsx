// P74: 휴대폰 세로 화면(폭 430px 이하, 세로, 터치)의 원격 웹 화면. 무한 캔버스 대신 한 손으로 쓰는 세 화면을 보인다.
// - 목록: 응답 필요(오래 기다린 순) → 작업 중 → 나머지(프로젝트별로 접기). 줄마다 상태 점과 마지막 한 줄. 아래쪽에 "다음 응답 필요"와 "새 세션"
// - 세션: 화면 전체 터미널(손가락으로 끌어 스크롤, 누르면 키보드가 뜨지 않는다),
//   자주 쓰는 키 줄(Enter, Esc, Ctrl+C, ↑↓, Tab, ⇧Tab, /, 글자 크기), 아래쪽 입력 줄(여러 줄, 에이전트는 전달 대기열, 셸은 터미널 입력)
//   P104: 승인·질문 카드와 "카드 보기"를 뺐다. 응답이 필요하면 키 줄 자리에 키 패드(Esc 1~4 ↑ Tab / 닫기 Space Enter ← ↓ →)를 펼치고,
//   누른 키를 session.keys로 그 패널에 그대로 보낸다(어느 하네스에서나 같다). 답은 터미널을 보며 사람이 고른다
// - 새 세션: 왼쪽 레일의 런처(즐겨찾기, 없으면 모두)와 프로젝트를 골라 띄운다
// - 위쪽에 연결 상태(연결됨·왕복 지연, 다시 연결 중 → 누르면 지금 다시). 원격 막음 화면과 업데이트 띠는 RemoteBar가 그대로 보인다
// - 가상 키보드가 올라오면 보이는 높이(visualViewport)에 화면을 맞춰 입력 줄이 가려지지 않게 한다. 노치는 env(safe-area-inset-*)
// 가로로 돌리거나 폭이 넓으면 main.jsx가 보드 화면을 그대로 보인다. 휴대폰에서도 "보드 화면"을 고를 수 있다(LAYOUT_KEY)
// P76: 휴대폰의 기본은 보드 화면(캔버스, 탭하면 전체 보기 PhoneFull.jsx)이다. 이 목록은 보드 화면의 목록 단추로 고를 때(LAYOUT_KEY 'list')만 보이고, 머리줄의 보드 단추로 돌아간다
// P87: 휴대폰은 늘 이 화면으로 연다(lib/phone.js isPhoneDevice, 보드는 iPhone Safari에서 죽는다).
//   가벼운 화면 안내와 "보드로 다시 열기"는 휴대폰에 보이지 않는다(죽음 기록은 그대로 남긴다). 보드 화면·전체 보기 코드는 태블릿을 위해 그대로 둔다
// 첫 화면은 내 대화 목록(PhoneTalks.jsx)이다. 머리줄(PhoneHead)에 로고·연결·사용량·알림·목표 레인·새 세션이 있다. 세션 화면의 뒤로는 이 목록으로
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, getState, toast, markSeen, setFocus, setCloseIds, askKey, openPhonePlan } from './store.js';
import { TerminalView, terms } from './TerminalView.jsx';
import { LauncherIcon } from './Launchers.jsx';
import { startedText, devModel } from './SpawnDialog.jsx';
import { enterSession, markInteracted } from './touch.js';
import { wakeSession } from './sleep.js';
import { useT, errText } from './lib/i18n.js';
import { STATE_LABEL, deliveryText, shellStateText } from './lib/labels.js'; // P309: shellStateText
import { QueueGroup, useDeliveryEditing } from './DeliveryQueue.jsx'; // P172: 이 세션의 대기 글 묶음(바로 보내기, 순서 바꾸기, 수정, 취소)
import { queueView } from './lib/delivery-queue.js';
import { favoriteLaunchers, orderedLaunchers } from './lib/launchers.js';
import { checkLabel } from './lib/session-name.js'; // P97: 새 세션 이름 칸
import { BRAND_WORDMARK } from './lib/icons.jsx';
import { setDraftSource, takeSavedDraft } from './shell-update.js'; // P282: 판 업데이트로 다시 불러올 때 보내지 않은 글
import { sendKey, newDraftGate, noteEdit, enterSend, sendMark, leaveSend } from './lib/draft-send.js'; // 감사 창 03·16
import { phoneList, toneOf, KEY_ROW, keyBytes, touchWheelDelta, screenBox, kbOpenOf, sendPlan, nextNeed, isPhoneDevice, LAYOUT_KEY, needsYou, PAD_KEYS, keyQueue, padKeyOf, padOpen } from './lib/phone.js';
import { steerBlock, steerOffText } from './lib/steer.js'; // P248: 스티어링 선택. P379: 못 받는 세션의 짧은 까닭
import { pwaState, onPwa, isStandalone, isIOS, promptInstall } from './lib/pwa.js';
import { clampPhoneScale, PHONE_SCALE_DEFAULT } from './lib/scale.js'; // P83: 휴대폰 글자는 40%까지
import { LIST_PREF } from './lib/touch-board.js'; // P76: 목록 단추(태블릿 보드에는 보이지 않는다)
import { PhoneTalks } from './PhoneTalks.jsx'; // 첫 화면: 내 대화 목록
import { useConnSteady } from './steady.js'; // P82: 짧은 끊김에는 연결 알약을 바꾸지 않는다
import { PushButton, PushSheet, SessionMuteButton } from './PhonePush.jsx'; // P88: 알림(웹 푸시), P92: 세션 하나 끄기
import { setOpenHandler, launchOpen, clearLaunchOpen } from './push.js'; // P88: 알림을 누르면 그 세션으로
import { teleSendFail } from './lib/phone-telemetry.js'; // P352: 보내기 실패를 이상 동작 기록에
import { reopenBoard, boardLevel, boardHeavier, boardReset, bootState } from './crash-watch.js'; // P84: 반복해서 죽으면 가벼운 화면(목록). P86: 보드 단계
import { useVoice, VoiceButton, VoiceInterim } from './Voice.jsx'; // P165: 음성 입력
import './phone.css';
import { UsagePill } from './Usage.jsx'; // P211: 위쪽 줄의 구독 사용량 알약
import { PhonePlanSheet } from './PhonePlan.jsx'; // P307: 목표 레인 시트

// ---------- 화면 고르기(main.jsx) ----------
const store = () => { try { return localStorage; } catch { return null; } };
let pref = (() => { try { return store() && store().getItem(LAYOUT_KEY); } catch { return null; } })();
const prefSubs = new Set();
export function setLayoutPref(v) {
  pref = v || null;
  try { if (v) store().setItem(LAYOUT_KEY, v); else store().removeItem(LAYOUT_KEY); } catch {}
  for (const fn of [...prefSubs]) fn();
}
const coarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };
export const phoneScreen = () => isPhoneDevice({ width: window.innerWidth, height: window.innerHeight, coarse: coarse() });
// P76: [세션 목록을 보일까, 휴대폰 세로 화면인가(보드 화면에 목록 단추와 전체 보기를 둔다)]
// P87: 휴대폰이면 늘 목록이다(목록 단추로 고른 것과 상관없이). 휴대폰에서는 보드를 그리지 않으므로 둘째 값도 같다
export function usePhoneLayout(enabled = true) {
  const get = () => (enabled ? [phoneScreen(), phoneScreen()] : [false, false]);
  const [v, setV] = useState(get);
  useEffect(() => {
    if (!enabled) return undefined;
    let raf = 0;
    const up = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setV((old) => { const n = get(); return n[0] === old[0] && n[1] === old[1] ? old : n; })); };
    window.addEventListener('resize', up);
    window.addEventListener('orientationchange', up);
    prefSubs.add(up);
    up();
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', up); window.removeEventListener('orientationchange', up); prefSubs.delete(up); };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}
// P83: 화면 높이(lib/phone.js screenBox). iOS 홈 화면 앱이 창 높이를 상태 표시줄만큼 짧게 주면 html.mt-tall과 --mt-screen-h로
// html·body·#root를 화면 높이까지 늘린다(phone.css). 키보드가 열려도 그대로 둔다(보이는 높이는 visualViewport로 따로 맞춘다)
export const screenNow = () => screenBox({ vv: window.visualViewport, innerHeight: window.innerHeight, innerWidth: window.innerWidth, screenW: window.screen && window.screen.width, screenH: window.screen && window.screen.height, standalone: isStandalone() });
export function useScreenFix(enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    const root = document.documentElement;
    const fit = () => {
      const b = screenNow();
      if (b.tall) { root.style.setProperty('--mt-screen-h', `${b.height}px`); root.classList.add('mt-tall'); } else if (!isStandalone()) root.classList.remove('mt-tall');
    };
    fit();
    const vv = window.visualViewport;
    if (vv) vv.addEventListener('resize', fit);
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => { if (vv) vv.removeEventListener('resize', fit); window.removeEventListener('resize', fit); window.removeEventListener('orientationchange', fit); root.classList.remove('mt-tall'); };
  }, [enabled]);
}

// P76: 휴대폰 보드 화면(기본)의 작은 세션 목록 단추(오른쪽 위, 늘 보인다)
export function PhoneListButton() {
  const t = useT();
  return (
    <button type="button" className="mt-ph-listbtn" data-action="phone-list-open" title={t('phoneBoard.toList')} aria-label={t('phoneBoard.toList')} onClick={() => setLayoutPref(LIST_PREF)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>
    </button>
  );
}

// ---------- 작은 도우미 ----------
function useNow(ms) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
const Chev = ({ dir = 'right' }) => <svg className="mt-ph-chev" viewBox="0 0 24 24" aria-hidden="true"><path d={dir === 'left' ? 'm15 18-6-6 6-6' : dir === 'down' ? 'm6 9 6 6 6-6' : 'm9 18 6-6-6-6'} /></svg>;
const PHONE_SCALE_KEY = 'mt.phoneTermScale';
// 기본 14px × 0.8 ≈ 11px: 390px 폭에 50칸쯤. P83: 가장 작게 40%(5.6px)면 110칸 안팎
export const readPhoneScale = () => { try { return clampPhoneScale(store().getItem(PHONE_SCALE_KEY)); } catch { return PHONE_SCALE_DEFAULT; } };
export const writePhoneScale = (n) => { try { store().setItem(PHONE_SCALE_KEY, String(n)); } catch {} }; // P76: 전체 보기도 같은 글자 크기

// 연결 상태(api.js $conn, $rtt)
// P82: 끊긴 지 2초가 안 됐으면 열린 것처럼(지연도 그대로) 보인다
function useConn() {
  const { conn: raw, grace } = useConnSteady();
  const [rtt, setRtt] = useState(api.rtt);
  useEffect(() => api.on('$rtt', (r) => setRtt(r.rtt)), []);
  const conn = grace ? { ...raw, phase: 'open' } : raw;
  return { conn, rtt: conn.phase === 'open' ? rtt : null };
}
// compact: 세션 화면의 머리줄(연결되어 있으면 점만, 끊기면 글도)
function ConnPill({ compact = false }) {
  const t = useT();
  const { conn, rtt } = useConn();
  const phase = conn.phase === 'open' ? 'open' : conn.phase === 'blocked' ? 'blocked' : 'reconnecting';
  const text = phase === 'open' ? (rtt != null ? t('phone.connRtt', { ms: rtt }) : t('phone.connOpen')) : phase === 'blocked' ? t('phone.connBlocked') : t('phone.connRetry');
  const dotOnly = compact && phase === 'open';
  return (
    <button type="button" className={`mt-ph-conn ${phase}${compact ? ' compact' : ''}`} data-role="phone-conn" data-phase={phase} aria-label={text} onClick={() => { if (phase !== 'open') api.wake(); }} title={phase === 'open' ? text : t('remote.retryNow')}>
      <span className="mt-ph-conn-dot" />{!dotOnly && <span>{text}</span>}
    </button>
  );
}

// ---------- 뿌리 ----------
export function PhoneApp() {
  const sessions = useStore((st) => st.sessions);
  // P87: 화면은 history.state에 둔다. mtPhone: 연 세션. 없으면 첫 화면(내 대화 목록)
  const navOf = (st) => ({ open: (st && st.mtPhone) || null });
  const [nav, setNav] = useState(() => navOf(history.state));
  const open = nav.open;
  const [spawn, setSpawn] = useState(false);
  const rootRef = useRef(null);

  // 가상 키보드: 보이는 높이에 맞춘다
  useEffect(() => {
    const vv = window.visualViewport;
    const el = rootRef.current;
    const tall = { w: 0, h: 0 }; // P282: 이 폭(방향)에서 본 가장 큰 보이는 높이
    const fit = () => {
      const b = screenNow(); // P83: 홈 화면 앱의 짧은 창 높이를 바로잡은 값
      if (el) { el.style.height = `${b.height}px`; el.style.transform = b.top ? `translateY(${b.top}px)` : ''; }
      const vh = vv && vv.height > 0 ? vv.height : window.innerHeight;
      if (tall.w !== window.innerWidth) { tall.w = window.innerWidth; tall.h = 0; }
      tall.h = Math.max(tall.h, vh, window.innerHeight);
      // 키보드가 올라왔으면 아래 안전 영역(홈 막대 여백)을 비우지 않는다. P282: iOS 홈 화면 앱은 창 높이도 함께 줄어 가장 큰 높이와도 견준다
      document.documentElement.classList.toggle('mt-kb-open', kbOpenOf({ vvHeight: vh, innerHeight: window.innerHeight, tallest: tall.h }));
    };
    fit();
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    window.addEventListener('resize', fit);
    document.documentElement.classList.add('mt-phone-on');
    return () => { if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } window.removeEventListener('resize', fit); document.documentElement.classList.remove('mt-phone-on', 'mt-kb-open'); };
  }, []);

  // 뒤로 가기(Android 뒤로 단추, 가장자리 밀기)는 첫 화면으로
  useEffect(() => {
    const onPop = (e) => setNav(navOf(e.state));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (id, { replace = false } = {}) => {
    if (!id) { if (history.state && history.state.mtPhone) history.back(); else setNav((n) => ({ ...n, open: null })); return; }
    const next = { mtPhone: id };
    if (replace || (history.state && history.state.mtPhone)) history.replaceState(next, ''); else history.pushState(next, '');
    setNav({ open: id });
  };
  // 연 세션: 보는 중(잠재우기에서 뺀다), 들어간 시각, 확인함
  useEffect(() => {
    if (!open) { setCloseIds([]); return; }
    setFocus(open); setCloseIds([open]); enterSession(open); markSeen(open);
  }, [open]);
  // 연 세션이 사라지면 첫 화면으로
  useEffect(() => { if (open && getState().boardLoaded && !sessions.has(open)) { setNav({ open: null }); try { history.replaceState(null, ''); } catch {} } }, [open, sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  window.__mtPhone = { open: (id) => go(id), list: () => go(null) }; // 시험이 부른다
  // P88: 알림을 누르면 그 세션을 연다. 열린 창이면 서비스 워커의 메시지로, 새로 열었으면 주소의 ?open=으로(세션이 들어온 뒤 한 번)
  const goRef = useRef(go); goRef.current = go;
  useEffect(() => setOpenHandler((id) => { if (getState().sessions.has(id)) goRef.current(id); }), []);
  const launch = useRef(launchOpen());
  useEffect(() => {
    const id = launch.current;
    if (!id) return;
    if (sessions.has(id)) { launch.current = null; clearLaunchOpen(); goRef.current(id); } else if (getState().boardLoaded) { launch.current = null; clearLaunchOpen(); }
  }, [sessions]);

  const s = open ? sessions.get(open) : null;
  return (
    <div className="mt-phone" ref={rootRef} data-role="phone" data-view={s ? 'session' : 'talks'}>
      <div className="mt-ph-topfill" aria-hidden="true" />{/* P282: 상태 줄 자리를 머리줄과 같은 불투명 색으로(phone.css) */}
      {s ? <PhoneSession key={s.sessionId} s={s} onBack={() => go(null)} onGo={(id) => go(id, { replace: true })} />
        : <PhoneTalks onOpen={(id) => go(id)} head={<PhoneHead onNew={() => setSpawn(true)} />} tip={<InstallTip />} />}
      {!s && <PhonePlanSheet />}{/* P307: 목표 레인 시트(머리줄 단추, 할 일 시트의 목표 판) */}
      {spawn && <SpawnSheet onClose={() => setSpawn(false)} onStarted={(id) => { setSpawn(false); go(id); }} />}
    </div>
  );
}

// ---------- 첫 화면 머리 ----------
function InstallTip() {
  const t = useT();
  const [, tick] = useState(0);
  const [hidden, setHidden] = useState(() => { try { return store().getItem('mt.phoneInstallTip') === '0'; } catch { return false; } });
  useEffect(() => onPwa(() => tick((x) => x + 1)), []);
  if (hidden || isStandalone()) return null;
  const hide = () => { setHidden(true); try { store().setItem('mt.phoneInstallTip', '0'); } catch {} };
  if (pwaState.installEvent) {
    return <div className="mt-ph-tip" data-role="phone-install"><span>{t('phone.installHint')}</span><button type="button" className="mt-ph-tip-btn" data-action="phone-install" onClick={() => promptInstall()}>{t('pwa.install')}</button><button type="button" className="mt-ph-tip-x" aria-label={t('common.close')} onClick={hide}>×</button></div>;
  }
  if (isIOS()) return <div className="mt-ph-tip" data-role="phone-install-ios"><span>{t('phone.installIos')}</span><button type="button" className="mt-ph-tip-x" aria-label={t('common.close')} onClick={hide}>×</button></div>;
  return null;
}

// P84: 가벼운 화면의 안내(페이지가 1분 안에 두 번 죽은 뒤). 보드로 다시 열면 페이지를 다시 읽는다. floating: 보드 화면 위(휴대폰 밖)
export function LightBanner({ floating = false }) {
  const t = useT();
  return (
    <div className={`mt-ph-light${floating ? ' floating' : ''}`} data-role="light-banner" role="status">
      <div className="mt-ph-light-text"><b>{t('lightView.title')}</b><span>{t('lightView.body')}</span></div>
      <button type="button" className="mt-ph-tip-btn" data-action="light-board" onClick={() => { setLayoutPref(null); reopenBoard(); }}>{t('lightView.reopen')}</button>
    </div>
  );
}

// P86: 가벼운 보드 단계(웹 화면이 죽을 때마다 한 단계씩). 작은 알약을 누르면 무엇을 껐는지와 "한 단계 무겁게", "처음으로"
export function LevelBadge() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const n = boardLevel();
  if (!n) return null;
  return (
    <div className={`mt-level${open ? ' open' : ''}`} data-role="board-level" data-level={n} role="status">
      <button type="button" className="mt-level-pill" data-action="board-level" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{t('boardLevel.title', { n })}</button>
      {open && (
        <div className="mt-level-body">
          <span>{t(`boardLevel.l${n}`)}</span>
          {bootState().ok && <span className="mt-level-kept">{t('boardLevel.kept')}</span>}
          <div className="mt-level-actions">
            <button type="button" className="mt-ph-tip-btn" data-action="board-heavier" onClick={() => boardHeavier()}>{t('boardLevel.heavier')}</button>
            <button type="button" className="mt-ph-tip-btn ghost" data-action="board-reset" onClick={() => boardReset()}>{t('boardLevel.reset')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// 첫 화면 머리줄: 로고, 연결 알약, 사용량 알약(대표 하나), 목표 레인(있을 때), 알림, 새 세션(+)
function PhoneHead({ onNew }) {
  const t = useT();
  const [pushOpen, setPushOpen] = useState(false); // P88
  const lanes = useStore((st) => [...st.plans.values()].filter((l) => l.status !== 'archived').length);
  return (
    <>
      <img className="mt-ph-brand" src={BRAND_WORDMARK} alt="Atrium" draggable={false} />
      <ConnPill compact />
      <UsagePill compact />
      {lanes > 0 && (
        <button type="button" className="mt-ph-icon" data-action="phone-lanes" data-count={lanes} title={t('phonePlan.lanes', { n: lanes })} aria-label={t('phonePlan.lanes', { n: lanes })} onClick={() => openPhonePlan(null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 5h13l-3 4 3 4H5" /></svg>
        </button>
      )}
      <PushButton onClick={() => setPushOpen(true)} />
      <button type="button" className="mt-ph-icon" data-action="phone-new" title={t('phone.newSession')} aria-label={t('phone.newSession')} onClick={onNew}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
      {pushOpen && <PushSheet onClose={() => setPushOpen(false)} />}
    </>
  );
}

// ---------- 세션 하나 ----------
const KEY_LABEL = { enter: '⏎', esc: 'Esc', ctrlc: 'Ctrl+C', up: '↑', down: '↓', tab: 'Tab', shifttab: '⇧Tab', slash: '/' };
// P104: 키 패드. 키 줄 자리에 두 줄로 펼친다(phone.css .mt-ph-pad의 칸 배치). 누르면 화면 키보드와 입력 줄의 초점은 그대로 둔다
const PAD_GLYPH = { esc: 'Esc', tab: 'Tab', space: 'Space', backspace: '⌫', enter: '⏎ Enter', up: '↑', down: '↓', left: '←', right: '→' };
const noFocus = (e) => e.preventDefault();
function PadIcon() {
  return <svg className="mt-ph-padicon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M7 9.5h.01M10.5 9.5h.01M14 9.5h.01M17.5 9.5h.01M8 14.5h8" /></svg>;
}
function PhoneKeyPad({ onKey, onClose, need }) {
  const t = useT();
  const label = (k) => (/^\d$/.test(k) ? t('phoneKeys.digit', { n: k }) : k === 'enter' || k === 'esc' || k === 'tab' ? t(`phone.key_${k}`) : t(`phoneKeys.${k}`));
  return (
    <div className={`mt-ph-pad${need ? ' need' : ''}`} role="group" aria-label={t('phoneKeys.group')} data-role="phone-pad">
      <button type="button" className="mt-ph-pk close" data-action="phone-pad-close" aria-label={t('phoneKeys.close')} title={t('phoneKeys.close')} onPointerDown={noFocus} onClick={onClose}><Chev dir="down" /></button>
      {PAD_KEYS.map((k) => (
        <button key={k} type="button" className={`mt-ph-pk${k === 'enter' ? ' enter' : ''}`} data-pad-key={k} aria-label={label(k)} onPointerDown={noFocus} onClick={() => onKey(k)}>{PAD_GLYPH[k] || k}</button>
      ))}
    </div>
  );
}
function PhoneSession({ s, onBack, onGo }) {
  const t = useT();
  const id = s.sessionId;
  const sessions = useStore((st) => st.sessions);
  const deliveries = useStore((st) => st.deliveries);
  const boxRef = useRef(null);
  const taRef = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [text, setText] = useState(() => takeSavedDraft(id) || ''); // P282: 판 업데이트로 다시 불러왔으면 보내지 않은 글을 되살린다
  const [busy, setBusy] = useState(false);
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate(); // 감사 창 03: 보내는 중 잠금과 편집 번호
  const textRef = useRef(text); textRef.current = text;
  useEffect(() => setDraftSource(() => ({ sessionId: id, text: textRef.current })), [id]);
  const [note, setNote] = useState(null);
  const [steer, setSteer] = useState(false); // P248: 기본은 대기열. 켜면 일하는 Claude Code의 지금 턴에 넣는다(보내기 칸과 같은 뜻)
  const [scale, setScale] = useState(readPhoneScale);
  const [padPref, setPadPref] = useState(null); // P104: 사람이 키 패드를 열었거나(true) 닫았으면(false). 기다리는 요청이 바뀌면 비운다
  const now = useNow(5000);
  const needIds = useMemo(() => phoneList([...sessions.values()]).needs.map((x) => x.sessionId), [sessions]);
  const next = nextNeed(needIds, id);
  const live = s.state !== 'sleeping' && s.state !== 'exited';
  const ask = needsYou(s);
  const padKey = padKeyOf(s, askKey);
  useEffect(() => { setPadPref(null); }, [padKey]);
  const pad = live && padOpen(s, padPref);
  // P104: 키 패드의 키는 차례로(앞 요청이 돌아오기 전에 누른 키는 모아 다음 요청 하나로). 실패하면 모아 둔 키를 버린다
  const tRef = useRef(t); tRef.current = t;
  const keys = useMemo(() => keyQueue((list) => api.call('session.keys', { session: id, keys: list }), (e) => { teleSendFail('session.keys', e); if (e.code !== 'disconnected') toast(tRef.current('phoneKeys.failed', { error: errText(e) }), 'error'); }), [id]);
  const padPress = (k) => { markInteracted(id); keys.push(k); };

  // 터미널 칸의 크기(TerminalView가 패널 크기를 맞춘다)
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [live]);
  // 이 휴대폰이 패널 크기를 가져간다(P47: 초점을 준 클라이언트). 붙을 때까지 몇 번 해 본다
  useEffect(() => {
    if (!live) return undefined;
    let n = 0, stop = false, timer = 0;
    const tryFocus = () => { if (stop) return; api.call('terminal.focus', { session: id }).catch(() => { if (++n < 20 && !stop) timer = setTimeout(tryFocus, 300); }); };
    timer = setTimeout(tryFocus, 250);
    // 다시 붙으면(새 연결, 터미널도 다시 붙는다) 크기를 다시 가져간다
    const off = api.on('$open', () => { n = 0; clearTimeout(timer); timer = setTimeout(tryFocus, 600); });
    return () => { stop = true; clearTimeout(timer); off(); };
  }, [id, live]);
  // 터미널을 눌러도 화면 키보드가 뜨지 않게(입력은 아래 줄로). 손가락으로 끌면 휠로 바꿔 스크롤한다
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !live) return undefined;
    const quiet = setInterval(() => { const ta = el.querySelector('.xterm-helper-textarea'); if (ta && ta.getAttribute('inputmode') !== 'none') { ta.setAttribute('inputmode', 'none'); ta.setAttribute('aria-hidden', 'true'); } }, 300);
    let y0 = null, last = null, dragging = false;
    const onStart = (e) => { if (e.touches.length !== 1) { y0 = null; return; } y0 = last = e.touches[0].clientY; dragging = false; };
    const onMove = (e) => {
      if (y0 == null || e.touches.length !== 1) return;
      const tch = e.touches[0];
      if (!dragging && Math.abs(tch.clientY - y0) < 8) return;
      dragging = true;
      e.preventDefault();
      const dy = tch.clientY - last; last = tch.clientY;
      const screen = el.querySelector('.xterm-screen');
      if (screen && dy) screen.dispatchEvent(new WheelEvent('wheel', { deltaY: touchWheelDelta(dy), deltaMode: 0, clientX: tch.clientX, clientY: tch.clientY, bubbles: true, cancelable: true }));
    };
    const onEnd = () => { y0 = null; };
    el.addEventListener('touchstart', onStart, { passive: true, capture: true });
    el.addEventListener('touchmove', onMove, { passive: false, capture: true });
    el.addEventListener('touchend', onEnd, { capture: true });
    el.addEventListener('touchcancel', onEnd, { capture: true });
    return () => { clearInterval(quiet); el.removeEventListener('touchstart', onStart, { capture: true }); el.removeEventListener('touchmove', onMove, { capture: true }); el.removeEventListener('touchend', onEnd, { capture: true }); el.removeEventListener('touchcancel', onEnd, { capture: true }); };
  }, [id, live]);

  const sendTermKey = (k) => {
    const term = terms.get(id);
    const data = keyBytes(k, { appCursor: !!(term && term.modes && term.modes.applicationCursorKeysMode) });
    if (!data) return;
    markInteracted(id);
    api.call('terminal.input', { session: id, data }).catch((e) => { teleSendFail('terminal.input', e); if (e.code !== 'disconnected') toast(errText(e), 'error'); }); // P82: 끊긴 동안은 띠가 알린다
  };
  const bump = (d) => setScale((v) => { const n = clampPhoneScale(Math.round((v + d) * 100) / 100); try { store().setItem(PHONE_SCALE_KEY, String(n)); } catch {} return n; });
  const voice = useVoice({ text, setText, taRef, inline: false, context: () => ({ sessionId: id }) }); // P165: 확정 글만 입력칸에, 미확정 글은 위 한 줄에 흐리게
  useEffect(() => { if (taRef.current && text) grow(taRef.current); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  // 감사(창 03): 보내는 중에는 다시 들어가지 않고, 응답을 기다리는 사이 고친 글은 지우지 않는다(lib/draft-send.js)
  async function send() {
    const g = gate.current;
    if (!enterSend(g)) return;
    let ok = false, mark = -1;
    try { [ok, mark] = await sendOnce(); } finally {
      setBusy(false);
      if (leaveSend(g, mark, ok)) { setText(''); setSteer(false); requestAnimationFrame(() => { if (taRef.current) taRef.current.style.height = ''; }); }
    }
  }
  async function sendOnce() {
    let cur = text;
    if (voice.active) { const fin = await voice.finish(); if (!fin.ok) return [false, -1]; cur = voice.current(); } // P165: 녹음 중이면 끝내고 마지막 확정 글을 받은 뒤(못 받으면 보내지 않고 초안을 둔다)
    const plan = sendPlan(s, cur, { steer });
    if (!plan) return [false, -1];
    const mark = sendMark(gate.current);
    setBusy(true);
    markInteracted(id);
    try {
      if (plan.method === 'session.send') {
        const r = await api.call('session.send', { target: [id], text: plan.text, ...(plan.steer ? { steer: true } : {}) }); // P248: 기본 대기열, 고르면 steer
        const d = r && r.deliveries && r.deliveries[0];
        setNote(d ? { deliveryId: d.deliveryId, at: Date.now() } : { text: t('phone.sent'), at: Date.now() }); // P248: 스티어링은 비울 때 함께 끈다(send)
      } else {
        await api.call('terminal.input', { session: id, data: plan.data });
        setNote({ text: t('phone.sent'), at: Date.now() });
      }
      return [true, mark];
    } catch (e) { teleSendFail(plan.method, e, { steer: !!plan.steer }); if (e.code !== 'disconnected') toast(t('phone.sendFailed', { error: errText(e) }), 'error'); return [false, mark]; } // P82: 끊긴 동안은 글을 두고 띠가 알린다
  }
  // 보낸 것의 전달 상태(대기열, 보냄, 확인 …)를 잠깐 보인다
  const d = note && note.deliveryId ? deliveries.get(note.deliveryId) : null;
  const qGroup = queueView([...deliveries.values()].filter((x) => x.sessionId === id)).groups[0] || null; // P172
  const qEdit = useDeliveryEditing();
  const noteText = note && now - note.at < 20000 ? (d ? deliveryText(d) : note.text || null) : null;
  const grow = (el) => { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 132)}px`; };
  const stateText = s.kind === 'shell' && live ? shellStateText(s) : STATE_LABEL[s.state] || s.state;

  return (
    <div className="mt-ph-session" data-role="phone-session" data-session={id} data-state={s.state}>
      <header className="mt-ph-shead">
        <button type="button" className="mt-ph-back" data-action="phone-back" aria-label={t('phone.back')} onClick={onBack}><Chev dir="left" /><span>{t('talks.title')}</span></button>
        <div className="mt-ph-title">
          <b><span className="mt-ph-dot" data-tone={toneOf(s)} aria-hidden="true" />{s.name}</b>
          <span className="mt-ph-sub">{stateText}</span>
        </div>
        {s.kind !== 'shell' && <SessionMuteButton sessionId={id} />}
        <ConnPill compact />
        <button type="button" className={`mt-ph-nextbtn${next ? ' on' : ''}`} data-action="phone-next-need" disabled={!next} onClick={() => next && onGo(next)} title={t('phone.nextNeedTitle')}>
          <span>{next ? t('phone.nextShort', { n: needIds.filter((x) => x !== id).length }) : t('phone.noNext')}</span><Chev />
        </button>
      </header>
      <div className="mt-ph-term" ref={boxRef} data-role="phone-term">
        {live && box.w > 0 && <TerminalView sessionId={id} width={box.w} height={box.h} fontScale={scale} webgl={false} touchSelect onInput={() => markInteracted(id)} />}
        {s.state === 'sleeping' && (
          <div className="mt-ph-cover" data-role="phone-asleep"><p>{t('phone.asleep')}</p><button type="button" className="mt-ph-primary" data-action="phone-wake" onClick={() => wakeSession(id)}>{s.waking ? t('phone.waking') : t('phone.wake')}</button></div>
        )}
        {s.state === 'exited' && <div className="mt-ph-cover" data-role="phone-exited"><p>{t('phone.exited')}</p></div>}
      </div>
      {pad && <PhoneKeyPad need={ask} onKey={padPress} onClose={() => setPadPref(false)} />}
      {live && !pad && (
        <div className="mt-ph-keys" data-role="phone-keys">
          <button type="button" className={`mt-ph-key mt-ph-padopen${ask ? ' need' : ''}`} data-action="phone-pad-open" aria-expanded="false" aria-label={t('phoneKeys.open')} title={t('phoneKeys.open')} onPointerDown={noFocus} onClick={() => setPadPref(true)}><PadIcon /></button>
          {KEY_ROW.map((k) => (
            <button key={k} type="button" className="mt-ph-key" data-key={k} aria-label={t(`phone.key_${k}`)} onPointerDown={(e) => e.preventDefault()} onClick={() => sendTermKey(k)}>{KEY_LABEL[k]}</button>
          ))}
          <span className="mt-ph-keysep" />
          <button type="button" className="mt-ph-key small" data-action="phone-font-down" aria-label={t('phone.fontDown')} onPointerDown={(e) => e.preventDefault()} onClick={() => bump(-0.05)}>A−</button>
          <button type="button" className="mt-ph-key small" data-action="phone-font-up" aria-label={t('phone.fontUp')} onPointerDown={(e) => e.preventDefault()} onClick={() => bump(0.05)}>A+</button>
        </div>
      )}
      {qGroup && <div className="mt-ph-queue" data-role="phone-queue"><QueueGroup g={qGroup} edit={qEdit} phone /></div>}
      {live && (
        <form className="mt-ph-input" data-role="phone-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          {noteText && !voice.active && <div className="mt-ph-note" data-role="phone-note">{noteText}</div>}
          <VoiceInterim voice={voice} />
          <VoiceButton voice={voice} className="mt-ph-voice" />
          <textarea ref={taRef} rows={1} value={text} data-field="phone-text" enterKeyHint="enter" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            placeholder={s.kind === 'shell' ? t('phone.inputShell') : steer && !steerBlock(s) ? t('cmdHead.phoneSteerOn') : t('phone.inputAgent')}
            onChange={(e) => { noteEdit(gate.current); setText(e.target.value); grow(e.target); }}
            onKeyDown={(e) => { const k = sendKey(e.nativeEvent, { mode: 'ctrl' }); if (k) { e.preventDefault(); if (k === 'send') send(); } }} /* 감사 창 16: 한글 조합 중 Ctrl+Enter는 보내지 않는다 */ />
          {/* P274: 스티어링은 글자 단추 대신 둥근 아이콘 토글(글 칸 폭) */}
          {s.kind !== 'shell' && (() => { const why = steerBlock(s); return (
            <button type="button" className={`mt-ph-steer${steer && !why ? ' on' : ''}`} data-action="phone-steer" aria-pressed={steer && !why} aria-disabled={why ? true : undefined} data-off={why ? '1' : undefined}
              title={why ? steerOffText(t, why) : t('cmdSteer.phoneTitle')} onPointerDown={(e) => e.preventDefault()}
              onClick={() => { if (why) toast(steerOffText(t, why)); else setSteer((v) => !v); }} aria-label={t('cmdSteer.label')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg></button>
          ); })()}
          <button type="submit" className="mt-ph-send" data-action="phone-send" disabled={busy || (!text.trim() && !voice.active)} aria-label={t('phone.send')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </form>
      )}
    </div>
  );
}

// ---------- 새 세션 ----------
function SpawnSheet({ onClose, onStarted }) {
  const t = useT();
  const data = useStore((st) => st.launchers);
  const workspaces = useStore((st) => st.workspaces);
  const currentWs = useStore((st) => st.currentWs);
  const favs = favoriteLaunchers(data);
  const list = favs.length ? favs : orderedLaunchers(data);
  const [lid, setLid] = useState(() => (list[0] ? list[0].id : null));
  const [ws, setWs] = useState(() => currentWs || (workspaces[0] && workspaces[0].key) || null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(''); // P97: 세션 이름(비우면 판이 짓는다). 레일 이름 칸과 같은 규칙
  const sessions = useStore((st) => st.sessions);
  const chk = checkLabel(name, [...sessions.values()], null);
  const W = workspaces.find((w) => w.key === ws) || null;
  const L = list.find((l) => l.id === lid) || null;
  async function start() {
    if (!L || !W || busy || !chk.ok) return;
    setBusy(true);
    try {
      const p = { cwd: W.root, launcher: L.id, ...(chk.label ? { name: chk.label } : {}) };
      const dm = devModel(L); if (dm) p.model = dm;
      const r = await api.call('session.spawn', p);
      toast(startedText(r));
      const t0 = Date.now();
      const wait = () => { if (getState().sessions.has(r.sessionId)) return onStarted(r.sessionId); if (Date.now() - t0 < 15000) setTimeout(wait, 200); else onClose(); };
      wait();
    } catch (e) { toast(t('spawn.failed', { error: errText(e) }), 'error'); setBusy(false); }
  }
  return (
    <div className="mt-ph-sheet-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mt-ph-sheet" data-role="phone-spawn" role="dialog" aria-label={t('phone.newSession')}>
        <div className="mt-ph-sheet-head"><h3>{t('phone.newSession')}</h3><button type="button" className="mt-ph-tip-x" data-action="phone-spawn-close" aria-label={t('common.close')} onClick={onClose}>×</button></div>
        <div className="mt-ph-label">{favs.length ? t('phone.launchersRail') : t('phone.launchers')}</div>
        <div className="mt-ph-choices" data-role="phone-launchers">
          {list.map((l) => (
            <button key={l.id} type="button" className={`mt-ph-choice${l.id === lid ? ' on' : ''}`} data-launcher={l.id} aria-pressed={l.id === lid} onClick={() => setLid(l.id)}>
              <LauncherIcon l={l} /><span className="mt-ph-choice-name">{l.name}</span>
            </button>
          ))}
          {!list.length && <div className="mt-ph-empty">{t('phone.noLaunchers')}</div>}
        </div>
        <div className="mt-ph-label">{t('phone.repo')}</div>
        <div className="mt-ph-choices repos" data-role="phone-repos">
          {workspaces.map((w) => (
            <button key={w.key} type="button" className={`mt-ph-choice${w.key === ws ? ' on' : ''}`} data-ws={w.key} aria-pressed={w.key === ws} onClick={() => setWs(w.key)}>
              <span className="mt-ph-choice-name">{w.name}</span><span className="mt-ph-choice-sub">{w.root}</span>
            </button>
          ))}
          {!workspaces.length && <div className="mt-ph-empty">{t('phone.noRepos')}</div>}
        </div>
        <label className="mt-ph-label" htmlFor="mt-ph-spawn-name">{t('quickName.label')}</label>
        <input id="mt-ph-spawn-name" className={`mt-ph-spawn-name${chk.ok ? '' : ' bad'}`} data-field="phone-spawn-name" value={name} maxLength={40} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          placeholder={t('quickName.ph')} aria-invalid={!chk.ok} aria-describedby="mt-ph-spawn-note" onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); start(); } }} />
        <div id="mt-ph-spawn-note" className={`mt-ph-spawn-note${chk.ok ? '' : ' bad'}`} data-role="phone-spawn-note" role={chk.ok ? undefined : 'alert'}>{chk.ok ? t('quickName.hintPhone') : t(`backend.${chk.key}`, chk.vars)}</div>
        <button type="button" className="mt-ph-primary" data-action="phone-spawn-go" disabled={!L || !W || busy || !chk.ok} onClick={start}>{busy ? t('phone.starting') : t('phone.start', { name: L ? L.name : '' })}</button>
      </div>
    </div>
  );
}
