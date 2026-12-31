// P355: 휴대폰 전용 페이지의 세션 화면(MobileApp.jsx에서 떼어 냈다. 홈·세션 목록은 MobileApp.jsx).
// P358: 세션 화면은 살아 있는 터미널만 보인다(답 보기·"답 | 터미널" 전환 줄 없음). 어디서 열든 같다
// - 위: 머리줄(뒤로, 이름·상태, 다음 응답 필요, 바로 치기, 알림 끄기, ★)
// - 가운데: 그 세션의 살아 있는 터미널(xterm). mterm.js·mterm.css를 세션 화면을 열 때 읽고(첫 열기 묶음에는 없다), 한 번에 하나만 붙인다.
//   화면을 떠나면 떼고 버린다. 잠들었으면 깨우기, 끝났으면 안내
// - 읽기 화면(머리줄 "읽기 | 터미널", 이 기기에 기억): 터미널 대신 대화 기록(ReadView.jsx). 터미널을 붙이지 않고 키 줄·바로 치기도 없다. 묻는 중이면 아래 노란 줄이 겹친 카드를 연다
// - 이름을 누르면 이름 패널: ★(내 대화에 두기)·알림, 이 세션의 예약 목록, 마지막 답. 예약이 있으면 이름 옆에 작은 시계(늦음·실패는 색)
// - 오른쪽 아래 작은 단추(읽기 화면에서는 상태 칸 위): 기다리는 요청(권한·질문)이 있으면 노란 "응답 필요", 할 일 카드만 있으면 "할 일 n". 기본은 접혀 있고
//   누르면 겹친 카드(작은 글, 터미널 칸의 절반까지, 넘으면 카드 안 스크롤, 여러 장이면 ‹ 1/2 ›)
// - 바로 치기(머리줄 키보드 단추): 화면 키보드를 터미널(xterm 입력 칸)에 연다. 붙기 전에 친 글은 TerminalView가 모았다가 붙은 뒤 보낸다
// - 키 줄: 늘 보이는 한 줄(펼침, Esc ⏎ ↑ ↓ 1 2 3)과 펼치면 두 줄(Ctrl C, Tab, ⇧Tab, ← →, 4, ⌫, y, n, /, Space, 글자 크기). 펼침은 이 기기에 기억.
//   키는 session.keys 이름으로 보낸다(차례로, keyQueue). 응답 필요면 숫자가 노랗다
// - 확인(DoneOk, 내 대화와 같이 쓴다): ★ 세션이 작업 완료인 동안만. 읽기 화면에서는 늘 있는 상태 칸의 오른쪽에 떠서 대화가 움직이지 않고, 터미널·잠든 화면에서는 그 오른쪽 아래에 떠서 터미널 크기가 바뀌지 않는다
// - 입력 줄: 에이전트는 대기열(고르면 스티어링), 셸은 한 줄 치기(phone.type)
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { toast, setTermOnce } from './store.js';
import { useMobile, call, putSessionDeliveries, deliveryMark, noteSent, noteFail } from './mobile-store.js';
import { canCancel, detailFetcher } from './lib/mobile-deliveries.js'; // 감사 창 09·10, 원격 R2·R6
import { useT, errText } from './lib/i18n.js';
import { shownRole } from './lib/roles.js';
import { STATE_LABEL, deliveryText, shellStateText } from './lib/labels.js';
import { toneOf, needsYou, isDone, choiceButtons, detailStale, askNow, KEY_MAIN, KEY_MORE, KEY_GLYPH, KEY_WIDE, keyId, isNumKey, KEYS_OPEN_KEY, readFlag, isLive, overlayButton, overlayPages, clampPage, taRoom, trayMode, TA_MAX } from './lib/mobile.js';
import { keyQueue, sendPlan, nextNeed } from './lib/phone.js';
import { steerBlock, steerOffText } from './lib/steer.js';
import { useSessionMute, MuteIconButton, BellIcon } from './PhonePush.jsx';
import { ReadView, FaceSwitch, useReadAgain } from './ReadView.jsx'; // 읽기 화면
import { canRead, readPhoneFace, savePhoneFace } from './lib/read-view.js';
import { useStop } from './use-stop.js';
import { useVoice, VoiceButton, VoiceInterim } from './Voice.jsx';
import { markInteracted, enterSession } from './touch.js';
import { setDraftSource, takeSavedDraft } from './shell-update.js';
import { sendKey, newDraftGate, noteEdit, enterSend, sendMark, leaveSend } from './lib/draft-send.js'; // 감사 창 03·16
import { activeCards } from './lib/decisions.js';
import { talkCard, talkState, sendFace } from './lib/my-talks.js';
import { TodoCard } from './MobileApp.jsx'; // P357: 할 일 카드(홈과 같은 카드)
import { byKey } from './lib/schedules.js'; // P397: 판 예약 목록
import { schedItem, panelKeep, byWhen, whenOf, statusParts, headMark } from './lib/repeat-panel.js'; // P407: PC 패널과 같은 규칙
import { schedDelete } from './Schedules.jsx'; // P407: 지우기 + 되돌리기
import { IconMark } from './SchedMark.jsx'; // P407
import { MachineChip } from './MachineChip.jsx'; // P447
import { Fold } from './PhoneFold.jsx';
import { AskText, ChoiceButtons } from './PhoneAsk.jsx';
import { PhotoButton, PhotoTray, photoOffText, photoText } from './PhonePhotos.jsx';
import { usePhotos, photosOf, removePhotos } from './photo-store.js';
import { photoBlock, photosReady, withPaths, isBangText } from './lib/phone-photos.js';

const store = () => { try { return localStorage; } catch { return null; } };
const DONE = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']);
const STOP_GUARD_MS = 600;
const I = {
  chev: 'm6 9 6 6 6-6', chevUp: 'm6 15 6-6 6 6', back: 'm15 18-6-6 6-6', right: 'm9 18 6-6-6-6', left: 'm15 18-6-6 6-6', bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', up: 'M12 19V5M5 12l7-7 7 7',
  star: 'm12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z',
  kb: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM7 9.5h.01M10.5 9.5h.01M14 9.5h.01M17.5 9.5h.01M7 13h.01M17 13h.01M8 16h8',
};
const Ic = ({ d, s }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true" style={s ? { width: s, height: s } : undefined}><path d={d} /></svg>;
const noFocus = (e) => e.preventDefault();
// 좁은 화면(세로로 든 휴대폰)에서는 머리줄의 알림·★ 단추를 이름 패널로 옮긴다
const NARROW = '(max-width: 560px)';
function useNarrow() { const [n, set] = useState(() => matchMedia(NARROW).matches); useEffect(() => { const q = matchMedia(NARROW), on = () => set(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []); return n; }
function useNow(ms) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
const wsNameOf = (ws, key) => { const w = ws.find((x) => x.key === key); return w ? w.name : key ? String(key).split('/').filter(Boolean).slice(-1)[0] : ''; };
function stateText(t, s) { if (s.kind === 'shell' && s.state !== 'sleeping' && s.state !== 'exited') return shellStateText(s); if (isDone(s)) return t('mobile.done'); return STATE_LABEL[s.state] || s.state; }
export const askTitle = (t, s, a) => (s.state === 'trust_wait' ? t('phone.ask_trust') : a && a.kind === 'permission' ? t('phone.ask_permission', { tool: a.tool || '' }) : t(`phone.ask_${(s.line && s.line.key) || 'screen'}`));

// ---------- 터미널 묶음(늦게 읽기) ----------
let termMod = null;
let TermComp = null; // 한 번 읽은 뒤에는 바로 그린다
export function loadTerm() {
  if (termMod) return termMod;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'mterm.css'; document.head.appendChild(css);
  const url = new URL('mterm.js', import.meta.url).href; // 글로 만든 주소: esbuild가 이 묶음에 넣지 않는다
  termMod = import(url).then((m) => { TermComp = m.MobileTerm; return m; }).catch((e) => { termMod = null; css.remove(); noteFail('load', 'mterm', e); throw e; });
  return termMod;
}
export function TermPane({ s, scale, direct, onDirectEnd }) {
  const t = useT();
  const [Comp, setComp] = useState(() => TermComp);
  const [err, setErr] = useState(null);
  useEffect(() => { let alive = true; if (!Comp) loadTerm().then((m) => { if (alive) setComp(() => m.MobileTerm); }).catch((e) => { if (alive) setErr(errText(e)); }); return () => { alive = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const info = useMemo(() => ({ kind: s.kind, state: s.state }), [s.kind, s.state]);
  if (!Comp) return <div className="mt-mp-empty" data-role="mp-term-loading">{err ? t('mobile.termFailed', { error: err }) : t('mobile.termLoading')}</div>;
  return <Comp sessionId={s.sessionId} info={info} scale={scale} direct={direct} onDirectEnd={onDirectEnd} onInput={() => markInteracted(s.sessionId)} />;
}

// ---------- 기다리는 요청(겹친 카드 한 장) ----------
// 묻는 것과 보기 단추(홈 응답 필요 카드와 같은 PhoneAsk.jsx, 줄이지 않는다), Esc. 넘치면 카드 안에서 스크롤한다
// bare: 테두리와 제목 없이("내 대화"의 접는 상자가 그린다. MobileTalks.jsx TermAsk), text: 묻는 글도 그릴까, disabled: 답을 보내는 중
export function AskCompact({ s, a, t, press, bare = false, text = true, disabled = false }) {
  const btns = s.state === 'trust_wait' ? [] : choiceButtons(a);
  const line = (s.line && s.line.text) || '';
  return (
    <div className={bare ? 'mid' : 'mt-mp-card need mt-ms-askcard'} data-role="mp-term-ask">
      {bare ? null : <div className="mt-mp-q">{askTitle(t, s, a)}</div>}
      {text ? <AskText a={a} fallback={line} /> : null}
      <div className="mt-mp-acts">
        <ChoiceButtons btns={btns} press={press} disabled={disabled} keepFocus={noFocus} />
        {s.state !== 'trust_wait' && <button type="button" className="mt-mp-btn ghost" data-mp-choice="esc" disabled={disabled} onPointerDown={noFocus} onClick={() => press('esc')}>Esc</button>}
      </div>
    </div>
  );
}

// ---------- 키 줄 ----------
// 8칸 격자: 늘 [펼침 Esc ⏎ ↑ ↓ 1 2 3], 펼치면 [Ctrl C, Tab, ⇧Tab, ←, →, 4, ⌫⌫]과 [y, n, /, Ctrl O, Space×2, A−, A+]
export function KeyBar({ need, open, setOpen, onKey, bump }) {
  const t = useT();
  const cell = (k) => {
    const g = KEY_GLYPH[k] || k;
    return <button key={k} type="button" className={'mt-mp-key' + (isNumKey(k) ? ' num' : '') + (g.length > 3 ? ' small' : '')} data-mp-key={k} style={KEY_WIDE[k] ? { gridColumn: 'span ' + KEY_WIDE[k] } : undefined} aria-label={t(`mobile.key_${keyId(k)}`)} onPointerDown={noFocus} onClick={() => onKey(k)}>{g}</button>;
  };
  return (
    <div className={'mt-mp-keys' + (need ? ' need' : '')} data-role="mp-keys" data-open={open ? '1' : '0'} role="group" aria-label={t('phoneKeys.group')}>
      <button type="button" className="mt-mp-key more" data-action="mp-keys-more" aria-expanded={open} aria-label={t(open ? 'mobile.keysLess' : 'mobile.keysMore')} title={t(open ? 'mobile.keysLess' : 'mobile.keysMore')} onPointerDown={noFocus} onClick={() => setOpen(!open)}><Ic d={open ? I.chev : I.chevUp} s={18} /></button>
      {KEY_MAIN.map(cell)}
      {open && KEY_MORE.map(cell)}
      {open && <button type="button" className="mt-mp-key small" data-action="mp-keys-font-down" aria-label={t('mobile.fontDown')} onPointerDown={noFocus} onClick={() => bump(-0.05)}>A−</button>}
      {open && <button type="button" className="mt-mp-key small" data-action="mp-keys-font-up" aria-label={t('mobile.fontUp')} onPointerDown={noFocus} onClick={() => bump(0.05)}>A+</button>}
    </div>
  );
}

// ★ 켜고 끄기("내 대화"에 두기). 판에 두는 값이라 PC와 같다
export const setStar = (s, on) => call('session.channel', { session: s.sessionId, on }).catch((e) => toast(errText(e), 'error'));

// ---------- 확인: 작업 완료를 처리한 것으로(모든 기기에서 꺼진다) ----------
// row: 읽기 화면의 상태 칸이 없는 곳(터미널, 잠든 화면). 모양은 mobile-talks.css
export function DoneOk({ id, row = false }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const press = () => { setBusy(true); call('session.dealt', { session: id }).catch((e) => toast(errText(e), 'error')).finally(() => setBusy(false)); };
  return <div className={'mt-tp-ok' + (row ? ' row' : '')} data-role="mp-done-ok"><button type="button" data-action="talk-ok" disabled={busy} title={t('talks.okTitle')} onPointerDown={noFocus} onClick={press}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.500 4.500L19 7.500" /></svg>{t('talks.ok')}</button></div>;
}

// ---------- 이 세션의 대기 글 ----------
export function QueueList({ id }) {
  const t = useT();
  const deliveries = useMobile((m) => m.deliveries);
  const [allQueue, setAllQueue] = useState(false);
  const queue = [...deliveries.values()].filter((d) => d.sessionId === id && !DONE.has(d.status)).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  return (
    <>
      {queue.length > 0 && (
        <div className="mt-mp-queue" data-role="mp-queue" data-count={queue.length} data-all={allQueue ? '1' : undefined}>{(allQueue ? queue : queue.slice(0, 3)).map((d) => (
          <div key={d.deliveryId} className="q"><Fold role="mp-queue-text" rev={d.textAt || 0} load={() => call('phone.delivery', { deliveryId: d.deliveryId }).then((r) => r.text)} full={(v) => deliveryText(d) + '\n' + (v ?? d.text ?? '')}>{deliveryText(d)}{d.text ? ' · “' + d.text + '”' : ''}</Fold>
            {d.status === 'queued' && <button type="button" onClick={() => call('delivery.now', { deliveryId: d.deliveryId }).catch((e) => toast(errText(e), 'error'))}>{t('mobile.sendNow')}</button>}
            {canCancel(d) && <button type="button" onClick={() => call('delivery.cancel', { deliveryId: d.deliveryId }).catch((e) => toast(errText(e), 'error'))}>{t('common.cancel')}</button>}</div>
        ))}{queue.length > 3 && <button type="button" className="mt-mp-morelink" data-action="mp-queue-all" aria-expanded={allQueue} onClick={() => setAllQueue((v) => !v)}>{allQueue ? t('phoneFold.less') : t('phoneFold.moreQueue', { n: queue.length - 3 })}</button>}</div>
      )}
    </>
  );
}

// ---------- 세션 화면 ----------
export function SessionScreen({ s, onBack, onGo, needIds, bump, scale }) {
  const t = useT();
  const id = s.sessionId;
  const ws = useMobile((m) => m.workspaces);
  const allCards = useMobile((m) => m.cards);
  const mine = activeCards(allCards).filter((d) => d.sessionId === id); // P357: 이 세션의 열린 할 일 카드
  const done = !!s.channel && talkState(s, talkCard(allCards, id)).k === 'done';
  const cardNow = useNow(30000);
  const scheds = useScheds(id, s.kind !== 'shell'), schedMk = headMark(scheds.items);
  const [detail, setDetail] = useState(null);
  const [keysOpen, setKeysOpenRaw] = useState(() => readFlag(store(), KEYS_OPEN_KEY));
  const [direct, setDirect] = useState(false);
  // 감사(창 04): 보내지 않은 글은 세션 화면이 쥔다. 바로 치기를 켜면 입력 줄이 내려가도(!direct) 글과 보내기 상태가 남고,
  // 그동안 판이 업데이트돼 다시 불러와도(P282) 이 글을 저장한다
  const [draft, setDraft] = useState(() => takeSavedDraft(id) || '');
  const draftRef = useRef(draft); draftRef.current = draft;
  useEffect(() => setDraftSource(() => ({ sessionId: id, text: draftRef.current })), [id]);
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate();
  const [overOpen, setOverOpen] = useState(false); // P358: 겹친 카드는 기본으로 접는다
  const [pageKey, setPageKey] = useState(null);
  const sdk = s.billing === 'sdk'; // P363: SDK 세션은 터미널이 없다(마지막 답과 입력칸)
  const alive = isLive(s);
  // 읽기 화면(기기마다 하나, 기본 터미널). 터미널을 붙이지 않는다. SDK 세션은 늘 읽기 화면이다
  const [face, setFace] = useState(() => readPhoneFace(store()));
  const readable = canRead(s);
  const once = useReadAgain(s); // "터미널에서 답하기"로 잠깐 터미널로 연 동안
  const reading = sdk || (readable && face === 'read' && !once && s.state !== 'sleeping'); // 잠든 세션은 늘 잠든 화면
  const pickFace = (read) => { const v = read ? 'read' : 'term'; setTermOnce(id, false); setFace(v); savePhoneFace(store(), v); setDirect(false); setOverOpen(false); };
  const narrow = useNarrow();
  const mute = useSessionMute(id);
  const live = alive && !reading; // 터미널을 붙이는가
  const need = needsYou(s);
  const aliveRef = useRef(alive); aliveRef.current = alive;
  const [info, setInfo] = useState(false); // 이름을 누르면: 전체 이름·모델·폴더와 마지막 글 전체
  const setKeysOpen = (v) => { setKeysOpenRaw(v); try { store().setItem(KEYS_OPEN_KEY, v ? '1' : '0'); } catch {} };
  const prev = useRef(null);
  // 기다리는 요청·대기 글만 받는다(brief: 마지막 답·끝 줄 없이, 화면을 읽지 않는다).
  // 감사 창 10·원격 R2: 답의 대기 글은 이 세션의 활성 목록 전부라 그것으로 바꾼다(요청 뒤에 온 이벤트는 남긴다).
  // 감사 창 09: 지연 조회(키 뒤 700ms 포함)는 한 fetcher가 쥐고, 화면을 떠나면 모두 취소한다(옛 세션이 phone.session으로 구독을 되가져가지 않게)
  const fetcher = useMemo(() => detailFetcher((fresh) => {
    const since = deliveryMark();
    call('phone.session', { session: id, ...(sdk || !aliveRef.current ? {} : { brief: true }) }) /* P363: SDK 세션과 잠든·끝난 세션(터미널이 없다)은 마지막 답까지 */.then((d) => { if (!fresh()) return; setDetail(d); putSessionDeliveries(id, d.deliveries, since); }).catch(() => {});
  }), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const fetchDetail = () => fetcher.now();
  // 보는 중: 이 세션은 저절로 잠재우지 않는다(판 sleep.mjs board.viewing). 30초마다, 떠나면 비운다
  useEffect(() => { const say = (on) => api.call('board.viewing', on ? { focus: id, close: [id], inputAgoMs: 0 } : { focus: null, close: [] }).catch(() => {}); say(true); const iv = setInterval(() => say(true), 30000); return () => { clearInterval(iv); say(false); }; }, [id]);
  // 열 때, 줄이 바뀔 때(상태·답·활동·요청), 다시 붙을 때. P358: 세션 화면이 열고 닫힐 때 페이지 높이를 다시 잰다
  useEffect(() => { enterSession(id); if (s.unseen) call('session.markSeen', { session: id }).catch(() => {}); fetcher.start(); fetchDetail(); const off = api.on('$open', () => { fetcher.start(); fetchDetail(); }); if (window.__mtMobileFit) window.__mtMobileFit(); return () => { off(); fetcher.stop(); api.call('phone.close', { session: id }).catch(() => {}); if (window.__mtMobileFit) window.__mtMobileFit(); }; }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (prev.current && detailStale(prev.current, s)) fetchDetail(); prev.current = s; if (s.unseen && prev.current) call('session.markSeen', { session: id }).catch(() => {}); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => keyQueue((list) => call('session.keys', { session: id, keys: list }, { kind: 'keys' }), (e) => { if (e.code !== 'disconnected') toast(t('phoneKeys.failed', { error: errText(e) }), 'error'); }), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const press = (k) => { markInteracted(id); keys.push(k); if (needsYou(s)) fetcher.after(700); };
  // 바로 치기: 화면 키보드를 터미널(xterm 입력 칸)에 연다. 누르는 동안(사용자 동작 안)에 초점을 줘야 iOS가 키보드를 띄운다
  const typeDirect = () => {
    const ta = document.querySelector('[data-role=mp-termbox] .xterm-helper-textarea');
    if (direct) { setDirect(false); if (ta) ta.blur(); return; }
    if (!ta) { toast(t('mobile.termLoading')); return; }
    ta.setAttribute('inputmode', 'text'); ta.removeAttribute('aria-hidden');
    ta.focus();
    setDirect(true);
  };
  const next = nextNeed(needIds, id);
  const a = askNow(s, detail);
  // P358: 오른쪽 아래 작은 단추와 겹친 카드(요청 먼저, 그 뒤 할 일)
  const btn = overlayButton({ need: need && !reading, todos: mine.length }); // 읽기 화면은 아래 노란 줄이 응답 필요를 보인다
  const pages = overlayPages({ need, todos: mine });
  const found = pages.findIndex((p) => p.key === pageKey);
  const page = clampPage(found < 0 ? 0 : found, pages.length);
  const cur = pages[page] || null;
  const go = (d) => { const p = pages[clampPage(page + d, pages.length)]; if (p) setPageKey(p.key); };
  useEffect(() => { if (!pages.length) setOverOpen(false); }, [pages.length]);
  const sub = [stateText(t, s), shownRole(s.role), detail && detail.model ? String(detail.model).replace(/^claude-/, '') : s.model, wsNameOf(ws, s.workspaceKey)].filter(Boolean).join(' · ');
  const over = btn && !overOpen ? (
    <button type="button" className={'mt-ms-overbtn ' + btn.kind} data-action="mp-over-show" data-kind={btn.kind} data-count={btn.n} onClick={() => setOverOpen(true)}>
      {btn.kind === 'need' ? <><span className="mt-mp-dot" data-tone="waiting" />{t('mobileOver.need')}{btn.n > 1 ? ' ' + btn.n : ''}</> : t('termTodos.pill', { n: btn.n })}<Ic d={I.chevUp} s={14} />
    </button>
  ) : null;
  return (
    <div className="mt-mp-session" data-role="mp-session" data-session={id} data-state={s.state}>
      <header className="mt-mp-shead">
        <button type="button" className="mt-mp-back" data-action="mp-back" aria-label={t('phone.list')} onClick={onBack}><Ic d={I.back} /><span>{t('phone.list')}</span></button>
        <div className="mt-mp-title" role="button" tabIndex={0} data-action="mp-info" aria-expanded={info} onClick={() => setInfo((v) => !v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setInfo((v) => !v); } }}><b><span className="mt-mp-dot" data-tone={toneOf(s)} /><span className="nm">{s.name}</span>{sdk ? <span className="mt-api-tag mt-sdk-tag">SDK</span> : null}{s.channel ? <span className="mt-ms-mk" data-role="mp-mark-star" title={t('talks.title')}><Ic d={I.star} s={13} /></span> : null}{mute && mute.muted ? <span className="mt-ms-mk" data-role="mp-mark-mute" title={t('pushSub.muted')}><BellIcon off /></span> : null}{schedMk ? <span className="mt-ms-mk sched" data-role="mp-mark-sched" data-tone={schedMk.tone || undefined} role="img" aria-label={t(`phoneSched.${schedMk.tone || 'has'}`, { n: schedMk.n })} title={t(`phoneSched.${schedMk.tone || 'has'}`, { n: schedMk.n })}><IconMark icon="clock" /></span> : null}{s.machine ? <MachineChip s={s} t={t} where="phone" /> : null}</b><span>{sub}</span></div>
        {next && <button type="button" className="mt-mp-next" data-action="mp-next" onClick={() => onGo(next)}>{t('phone.nextShort', { n: needIds.filter((x) => x !== id).length })}<Ic d={I.right} s={16} /></button>}
        {readable && <FaceSwitch className="phone" on={face === 'read' && !once} onPick={pickFace} />}
        {live && <button type="button" className={'mt-mp-ib mt-ms-kbbtn' + (direct ? ' on' : '')} data-action="mp-type-direct" aria-pressed={direct} aria-label={t(direct ? 'mobile.typeDirectOff' : 'mobile.typeDirect')} title={t('mobile.typeDirectTitle')} onPointerDown={noFocus} onClick={typeDirect}><Ic d={I.kb} /></button>}
        {!narrow && s.kind !== 'shell' && mute && <MuteIconButton m={mute} />}
        {!narrow && s.kind !== 'shell' && <button type="button" className={'mt-mp-ib' + (s.channel ? ' on' : '')} data-action="mp-star-session" aria-pressed={!!s.channel} aria-label={t(s.channel ? 'mobile.unstar' : 'mobile.star')} onClick={() => setStar(s, !s.channel)}><Ic d={I.star} /></button>}
      </header>
      <div className={'mt-ms-termarea' + (reading ? ' reading' : '')} data-role="mp-termview" data-face={reading ? 'read' : 'term'}>
        {info && <SessionInfo s={s} sub={sub} t={t} onClose={() => setInfo(false)} mute={s.kind !== 'shell' ? mute : null} scheds={scheds} />}
        {live && <TermPane s={s} scale={scale} direct={direct} onDirectEnd={() => setDirect(false)} />}
        {reading && <ReadView s={s} className="phone" stopHere={false} float={over} error={detail && detail.error} onTerminal={() => { setTermOnce(id, true); setDirect(false); setOverOpen(false); }} onText={() => { setPageKey('ask'); setOverOpen(true); }} />}
        {!reading && s.state === 'sleeping' && <div className="mt-mp-cover mt-ms-cover" data-role="mp-asleep"><p>{t('phone.asleep')}</p><button type="button" className="mt-mp-btn pri" data-action="mp-wake" onClick={() => call('session.wake', { session: id }).catch((e) => toast(errText(e), 'error'))}>{s.waking ? t('phone.waking') : t('phone.wake')}</button><LastText detail={detail} t={t} /></div>}
        {!reading && s.state === 'exited' && <div className="mt-mp-cover mt-ms-cover"><p>{t('phone.exited')}</p><LastText detail={detail} t={t} /></div>}
        {!reading && over}
        {overOpen && cur && (
          <div className={'mt-ms-over' + (cur.kind === 'ask' ? ' need' : '')} data-role="mp-over" data-kind={cur.kind} data-page={page + 1} data-pages={pages.length}>
            <div className="mt-ms-overhead">
              <b>{cur.kind === 'ask' ? t('mobileOver.need') : t('mobileOver.todo')}</b>
              <span className="mt-mp-sp" />
              {pages.length > 1 && (
                <span className="mt-ms-pager" data-role="mp-over-pager">
                  <button type="button" data-action="mp-over-prev" disabled={page === 0} aria-label={t('mobileOver.prev')} onClick={() => go(-1)}><Ic d={I.left} s={16} /></button>
                  <span>{page + 1}/{pages.length}</span>
                  <button type="button" data-action="mp-over-next" disabled={page >= pages.length - 1} aria-label={t('mobileOver.next')} onClick={() => go(1)}><Ic d={I.right} s={16} /></button>
                </span>
              )}
              <button type="button" className="mt-ms-overhide" data-action="mp-over-hide" onClick={() => setOverOpen(false)}>{t('mobile.askHide')}<Ic d={I.chev} s={14} /></button>
            </div>
            <div className="mt-ms-overbody" data-role="mp-over-body">
              {cur.kind === 'ask' ? <AskCompact s={s} a={a} t={t} press={press} /> : <TodoCard key={cur.d.id} d={cur.d} now={cardNow} cards={allCards} />}
            </div>
          </div>
        )}
      </div>
      {done && !(reading && overOpen) && <DoneOk id={id} row={!reading} />}
      <QueueList id={id} />
      {live && <KeyBar need={need} open={keysOpen} setOpen={setKeysOpen} onKey={press} bump={bump} />}
      {alive && !direct && <InputRow s={s} text={draft} setText={setDraft} gate={gate.current} />}
    </div>
  );
}

// P397: 이 세션에 걸린 판 예약(다음 때 순)과 지우기(✕). 걸기는 PC에서. schedule.updated는 이 세션을 연 휴대폰에만 온다(phone.mjs phoneRoute)
// P407: PC 패널과 같은 규칙(선 아이콘, 제목, 둘째 줄 종류·상태, 시각 표기 lib/repeat-panel.js). 휴대폰은 마우스 올리기가 없어 ✕는 늘 보이고, 지운 뒤 되돌리기 알림
// 목록은 이름 패널에 있고(PhoneScheds), 머리줄에는 표시만 남는다(headMark). 표시 때문에 세션 화면이 늘 받아 둔다
export function useScheds(id, on) {
  const [list, setList] = useState([]);
  const now = useNow(30000);
  useEffect(() => {
    setList([]);
    if (!on || !id) return undefined;
    let alive = true, seq = 0;
    const load = () => {
      const gen = ++seq;
      call('schedule.list', { session: id, panel: true }).then((r) => { if (alive && gen === seq) setList(((r && r.schedules) || []).filter((v) => v.target === id)); }).catch(() => {});
    };
    load();
    const off = api.on('schedule.updated', (v) => { if (v && v.target === id) load(); });
    const off2 = api.on('$open', load);
    return () => { alive = false; off(); off2(); };
  }, [id, on]);
  const items = list.filter((v) => panelKeep(v, now)).map((v) => schedItem(v, now)).sort(byWhen);
  return { items, now, drop: (gone) => setList((l) => l.filter((x) => x.id !== gone)) };
}
function PhoneScheds({ scheds: { items, now, drop } }) {
  const t = useT();
  const [allRows, setAllRows] = useState(false);
  if (!items.length) return null;
  const del = (v) => schedDelete(v, t, call, () => drop(v.id));
  return (
    <div className="mt-mp-queue mt-mp-scheds" data-role="mp-scheds" data-count={items.length} data-all={allRows ? '1' : undefined}>{(allRows ? items : items.slice(0, 5)).map((it) => {
      const w = whenOf(it, now, t);
      // 펼치면 제목 자리에 예약 글 전체(제목은 첫 문장 60자까지만 뽑은 것이다)
      const schedBody = (ttl, open = false) => <>
        <span className="l1"><IconMark icon={icon} role="mp-sched-icon" />{w.at ? <b data-role="mp-sched-when">{w.at}</b> : null}{w.in ? <span className="dim">{w.in}</span> : null}{open ? null : <span className="ttl" data-role="mp-sched-title">{ttl}</span>}</span>
        {open ? <span className="full" data-role="mp-sched-full">{ttl}</span> : null}
        <span className="l2 dim" data-role="mp-sched-status">{statusParts(it, now, t).join(' · ')}</span>
      </>;
      const icon = it.v.status === 'paused' ? 'pause' : it.watch ? 'eye' : it.repeat ? 'repeat' : 'clock'; // P433 조건 예약
      return (
        <div key={it.key} className={'q mt-mp-sched-row' + (it.state.tone ? ' tone-' + it.state.tone : '')} data-role="mp-sched-row" data-sched={it.id} data-by={byKey(it.v)} data-tone={it.state.tone || undefined}>
          <Fold className="mt-mp-sched-main" role="mp-sched-main" rev={it.v.text} load={() => call('schedule.get', { id: it.id }).then((r) => r.fullText)} full={(v) => schedBody(v ?? it.v.text, true)}>{schedBody(it.title)}</Fold>
          <button type="button" data-action="mp-sched-cancel" aria-label={t('rp.act.del')} title={t('rp.act.del')} onClick={() => del(it.v)}>✕</button>
        </div>
      );
    })}{items.length > 5 ? <button type="button" className="mt-mp-morelink" data-action="mp-sched-all" aria-expanded={allRows} onClick={() => setAllRows((v) => !v)}>{allRows ? t('phoneFold.less') : t('sched.more', { n: items.length - 5 })}</button> : null}</div>
  );
}

// 이름을 누르면 터미널 위에 겹쳐 뜨는 정보(터미널 크기를 바꾸지 않는다): 머리줄에서 잘린 이름·모델·폴더, 마지막 답이나 오류의 온 글
// 고정·알림 단추는 글 이름표가 있는 단추로 여기 있다(좁은 머리줄에는 표시만)
export function SessionInfo({ s, sub, t, onClose, mute, scheds }) {
  const [d, setD] = useState(null);
  const id = s.sessionId;
  useEffect(() => { let alive = true; call('phone.session', { session: id, peek: true }).then((r) => { if (alive) setD(r); }).catch((e) => { if (alive) toast(t('phoneFold.failed', { error: errText(e) }), 'error'); }); return () => { alive = false; }; }, [id, s.lastAnswerAt, s.state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-ms-info" data-role="mp-info">
      <div className="nm">{s.name}</div>
      <div className="dim">{sub}{s.branch ? ' · ' + s.branch : ''}</div>
      <div className="mt-ms-infoacts">
        {s.kind !== 'shell' && <button type="button" className={'mt-mp-btn' + (s.channel ? ' on' : '')} data-action="mp-info-star" aria-pressed={!!s.channel} onClick={() => setStar(s, !s.channel)}><Ic d={I.star} s={16} />{t(s.channel ? 'mobile.unstar' : 'mobile.star')}</button>}
        {mute && <button type="button" className={'mt-mp-btn' + (mute.muted ? ' on' : '')} data-action="mp-info-mute" aria-pressed={mute.muted} onClick={mute.flip}><BellIcon off={mute.muted} />{mute.label}</button>}
      </div>
      <PhoneScheds scheds={scheds} />
      <LastText detail={d} t={t} />
      <button type="button" className="mt-mp-morelink" data-action="mp-info-close" onClick={onClose}>{t('phoneFold.less')}</button>
    </div>
  );
}
function LastText({ detail, t }) {
  if (!detail || !(detail.error || detail.lastAnswer)) return null;
  return (
    <div className="mt-ms-last" data-role="mp-last">
      {detail.error && <div className="err">{detail.error}</div>}
      {detail.lastAnswer && <><b>{t('sdkSession.lastAnswer')}</b><div>{detail.lastAnswer}</div></>}
    </div>
  );
}

// P402: 입력칸 최대 높이를 세션 칸에 남은 높이로 맞춘다(lib/mobile.js taRoom). 세션 칸·그 안의 칸(머리줄·터미널·대기 글·키 줄·입력 줄)의
// 크기가 바뀔 때(돌리기, 키보드, 키 줄 펼침, 녹음 중 미확정 글 줄이 생기고 없어질 때, 글이 자랄 때)와 칸이 들고 날 때 다시 잰다
const TRAY_GAP = 7; // .mt-mp-input의 줄 사이(gap)
function useTaRoom(taRef) {
  useLayoutEffect(() => {
    const ta = taRef.current;
    const form = ta && ta.closest('[data-role=mp-input]');
    const sess = form && form.closest('[data-role=mp-session], [data-role=mp-talk]'); // mp-talk: "내 대화"의 쪽(MobileTalks.jsx)
    if (!sess) return undefined;
    let raf = 0;
    const outer = (el) => { const cs = getComputedStyle(el); return el.getBoundingClientRect().height + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0); };
    const fit = () => {
      raf = 0;
      const term = sess.querySelector(':scope > [data-role=mp-termview]');
      const sum = () => { let h = 0; for (const c of sess.children) if (c !== term) h += outer(c); return h; };
      const floor = term ? parseFloat(getComputedStyle(term).minHeight) || 0 : 0;
      // 고른 사진 줄: 한 줄을 더 차지할 높이가 없으면(가로 + 키보드) 입력 줄 안에 넣는다. 터미널 칸이 최소 높이 아래로 밀리지 않게
      const tray = form.querySelector(':scope > [data-role=mp-photos]');
      if (tray) { const row = form.dataset.tray !== 'inline'; const m = trayMode({ page: sess.clientHeight, base: sum() - (row ? outer(tray) + TRAY_GAP : 0), floor, ta: ta.getBoundingClientRect().height }); if (form.dataset.tray !== m) form.dataset.tray = m; } else delete form.dataset.tray;
      const others = sum();
      const px = taRoom({ page: sess.clientHeight, others, floor, ta: ta.getBoundingClientRect().height }) + 'px';
      if (ta.style.maxHeight !== px) ta.style.maxHeight = px;
    };
    const later = () => { if (!raf) raf = requestAnimationFrame(fit); };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null;
    const watch = () => { if (!ro) return; ro.disconnect(); ro.observe(sess); for (const c of sess.children) ro.observe(c); for (const c of form.children) ro.observe(c); };
    watch();
    const mo = new MutationObserver(() => { watch(); later(); });
    mo.observe(sess, { childList: true }); mo.observe(form, { childList: true }); // 미확정 글 줄(VoiceInterim)은 입력 줄 안에 들고 난다
    window.addEventListener('resize', later);
    fit();
    return () => { if (ro) ro.disconnect(); mo.disconnect(); window.removeEventListener('resize', later); if (raf) cancelAnimationFrame(raf); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

// 입력 줄: 에이전트는 대기열(session.send, 고르면 스티어링), 셸은 한 줄 치기(phone.type)
// 글(text)과 보내기 상태(gate)는 세션 화면(SessionScreen)이 쥔다(감사 창 04: 바로 치기를 켰다 끄면 글이 사라졌다)
export function InputRow({ s, text, setText, gate, from, hint, onSent, off = null, onRec }) { // from: 'pane'이면 묻는 카드 바로 아래 칸에서 보낸 글(그 카드를 닫는다). hint: 빈 칸 글, onSent: 보낸 뒤, off: 세션이 끝난 까닭(녹음이 끝날 때까지만 남은 칸, 보내지 않는다), onRec: 녹음을 시작하고 끝낼 때
  const t = useT();
  const id = s.sessionId;
  const taRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [steer, setSteer] = useState(false);
  const [note, setNote] = useState(null);
  const deliveries = useMobile((m) => m.deliveries);
  const voice = useVoice({ text, setText, taRef, inline: false, context: () => ({ sessionId: id }) });
  useEffect(() => { if (onRec) onRec(voice.active); }, [voice.active]); // eslint-disable-line react-hooks/exhaustive-deps
  const grow = (el) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, TA_MAX) + 'px'; };
  useEffect(() => { if (taRef.current && text) grow(taRef.current); }, [text]);
  useTaRoom(taRef);
  const why = steerBlock(s);
  const photos = usePhotos(id);
  const noPhoto = photoBlock(s);
  // 감사(창 03): 보내는 중에는 다시 들어가지 않고(음성 확정 대기 포함), 응답을 기다리는 사이 고친 글은 지우지 않는다(lib/draft-send.js)
  async function send() {
    if (off) { voice.stop(); toast(off); return; } // 녹음하는 사이 세션이 끝났다: 닫고 까닭을 말한다(글은 초안에 남는다)
    if (!enterSend(gate)) return;
    let ok = false, mark = -1;
    try { [ok, mark] = await sendOnce(); } finally {
      setBusy(false);
      if (leaveSend(gate, mark, ok)) { setText(''); takeSavedDraft(id); /* 보내는 사이 숨으며 저장한 글이 다음에 되살아나지 않게 */ setSteer(false); if (onSent) onSent(); requestAnimationFrame(() => { if (taRef.current) taRef.current.style.height = ''; }); }
    }
  }
  async function sendOnce() {
    let cur = text;
    if (voice.active) { const fin = await voice.finish(); if (!fin.ok) return [false, -1]; cur = voice.current(); } // 마지막 확정을 못 받으면 보내지 않고 초안을 둔다
    // 사진·파일: 다 올린 것만 보낸다. 까닭을 알리고 글과 사진은 그대로 둔다
    const pics = photosOf(id); // 음성 확정을 기다리는 사이 바뀌었을 수 있다
    if (pics.length) {
      const r = photosReady(pics);
      const stop = noPhoto ? photoOffText(t, noPhoto) : isBangText(cur) ? photoText(t, pics, 'bang') : r.failed ? photoText(t, pics, 'sendFailed', { n: r.failed }) : r.busy ? photoText(t, pics, 'sendBusy') : null;
      if (stop) { toast(stop); return [false, -1]; }
    }
    const plan = sendPlan(s, pics.length ? withPaths(cur, pics.map((p) => p.path)) : cur, { steer });
    if (!plan) return [false, -1];
    const mark = sendMark(gate);
    setBusy(true); markInteracted(id);
    try {
      if (plan.method === 'session.send') {
        const r = await call('session.send', { target: [id], text: plan.text, ...(plan.steer ? { steer: true } : {}), ...(from ? { from } : {}) }, { kind: 'send' });
        const d = r && r.deliveries && r.deliveries[0];
        if (d) noteSent({ ...d, sessionId: id });
        setNote(d ? { deliveryId: d.deliveryId, at: Date.now() } : { text: t('phone.sent'), at: Date.now() });
      } else {
        await call('phone.type', { session: id, text: cur }, { kind: 'send' });
        setNote({ text: t('phone.sent'), at: Date.now() });
      }
      if (pics.length) removePhotos(id, pics.map((p) => p.id)); // 보낸 것만. 그 사이 더 고른 사진은 남는다
      return [true, mark];
    } catch (e) { if (e.code !== 'disconnected') toast(t('phone.sendFailed', { error: errText(e) }), 'error'); return [false, mark]; }
  }
  const now = useNow(5000);
  const d = note && note.deliveryId ? deliveries.get(note.deliveryId) : null;
  const halt = useStop(s);
  const face = sendFace({ canStop: halt.on && !off && s.kind !== 'shell', text, voice: voice.active || photos.length > 0, busy });
  const turned = useRef({ at: 0, down: false }), turnAt = s.turnAt || (s.turn && s.turn.startedAt) || 0;
  useLayoutEffect(() => { turned.current = { at: Date.now(), down: false }; }, [face, turnAt]);
  const settled = () => Date.now() - turned.current.at > STOP_GUARD_MS;
  const pressStop = (e) => { if (e.detail ? turned.current.down : settled()) halt.go(); };
  const haltNote = halt.note || (halt.k === 'busy' && face === 'send') ? t(`read.stop.${halt.note || 'busy'}`) : null;
  const noteText = haltNote || (note && now - note.at < 20000 ? (d ? deliveryText(d) : note.text || null) : null);
  return (
    <>
      {noteText && !voice.active && <div className="mt-mp-note" data-role="mp-note">{noteText}</div>}
      <form className="mt-mp-input" data-role="mp-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <VoiceInterim voice={voice} />
        <PhotoTray sid={id} photos={photos} locked={busy} />
        <VoiceButton voice={voice} className="mt-mp-round mt-ph-voice" />
        <PhotoButton s={s} />
        <textarea ref={taRef} rows={1} value={text} data-field="mp-text" enterKeyHint="enter" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder={halt.k === 'busy' ? t('read.stop.busy') : s.kind === 'shell' ? t('phone.inputShell') : steer && !why ? t('cmdHead.phoneSteerOn') : hint || t('phone.inputAgent')}
          onChange={(e) => { noteEdit(gate); setText(e.target.value); grow(e.target); }}
          onKeyDown={(e) => { const k = sendKey(e.nativeEvent, { mode: 'ctrl' }); if (k) { e.preventDefault(); if (k === 'send') send(); } }} /* 감사 창 16: 한글 조합 중 Ctrl+Enter는 보내지 않는다 */ />
        {/* P379: 스티어링을 받지 않는 세션(자체 오케스트레이션 등)이면 단추를 흐리게 두고, 누르면 켜지 않고 "일이 끝난 뒤 들어간다"를 짧게 보인다. 보내기는 대기열 그대로 */}
        {s.kind !== 'shell' && <button type="button" className={'mt-mp-round mt-mp-steer' + (steer && !why ? ' on' : '')} data-action="mp-steer" aria-pressed={steer && !why} aria-disabled={why ? true : undefined} data-off={why || undefined} aria-label={t('cmdSteer.label')} title={why ? steerOffText(t, why) : t('cmdSteer.phoneTitle')} onPointerDown={(e) => e.preventDefault()} onClick={() => { if (why) toast(steerOffText(t, why)); else setSteer((v) => !v); }}><Ic d={I.bolt} /></button>}
        {face === 'stop'
          ? <button type="button" className="mt-mp-round send stop" data-action="mp-stop" data-k={halt.k} aria-disabled={halt.k === 'busy' ? true : undefined} aria-label={t(halt.k === 'busy' ? 'read.stop.busy' : 'read.stop.do')} onPointerDown={() => { turned.current.down = settled(); }} onClick={pressStop}><i className="sq" aria-hidden="true" /></button>
          : <button type="submit" className="mt-mp-round send" data-action="mp-send" disabled={busy || (!text.trim() && !voice.active && !photos.length)} aria-label={t('phone.send')}><Ic d={I.up} /></button>}
      </form>
    </>
  );
}

