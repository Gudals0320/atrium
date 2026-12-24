// 아래쪽 명령 바(ARCH 4절 B1, BRIEF 5절): `@이름 글`을 보내고 전달 상태를 보여준다. 대기 중인 전달은 취소할 수 있다.
// 일반 입력칸이라 한글 IME와 Windows 음성 입력(Win+H)을 그대로 쓴다(BRIEF 위험 1의 우회로). Ctrl+K로 들어온다.
// P5: 셸에는 보내지 않는다(대상 메뉴에서 뺀다. 보내면 백엔드가 not_agent로 거부).
// P6a(H8): @all은 캔버스 전체의 에이전트 세션이 받는다(셸 빼고).
// P6c(I2): 명령 바 위에 Thread(보낸 글, 전달 상태, 완료 보고)를 펼친다. 단추는 입력칸 옆
// P11: 아래 가운데에 떠 있는 넓은 입력(564×60, 반경 17). 왼쪽에 주황 2×2 마크, 오른쪽에 Thread와 보내기 둥근 단추. 전달 칩은 입력 위에
// P28: 입력을 판 너비의 56%(564~960px, 줌 알약·레일 자리는 비운다)로 넓혔다(styles.css .mt-bottom)
// P45: 스레드의 "고쳐 보내기"는 입력칸에 그 줄(@대상 글)을 넣고 초점을 준다. 스레드를 펼친 동안에는 전달 칩을 숨긴다(같은 것이 스레드에 있다)
// P43: 평소에는 숨고 아래 띠에 마우스가 오거나 초점이 들어오면(Ctrl+K, 판에서 아래 키) 나타난다(useAutoHide)
// P61: 아래쪽 넓은 범위로 들어오면 나타나고 더 넓은 범위를 벗어나야 숨는다. 나타날 때 아래에서 올라온다(styles.css 끝)
// P83: 손가락 포인터(pointer: coarse)에는 마우스가 없어 아래 띠로 열 수 없다. 숨은 동안 아래 가운데에 손잡이 단추를 두고, 탭하면 입력칸에 초점을 줘
//      바가 열리고 키보드가 올라온다(초점이 붙잡는다). 키보드가 올라오면 바를 키보드 바로 위로 올린다. 바 밖을 탭하면 초점을 풀어 닫는다.
//      손가락의 pointermove는 아래 띠 판단에 쓰지 않는다. 마우스가 있는 PC·노트북은 그대로
// P142: 입력칸 다듬기(lib/cmd-input.js). textarea 밑에 같은 글을 그린 겹(mirror)을 두고 앞머리 @태그 자리에 알약 바탕을 그린다
//      (글자는 textarea가 그대로 그려 커서·고르기·IME·되돌리기가 바뀌지 않는다). 받는 세션은 단추 옆 칩으로 보인다.
//      높이는 그려진 글 높이(꺾인 줄 포함)로 정하고, 상한(18줄, 창 높이의 42%)에 닿으면 글칸 안쪽만 스크롤된다(위아래 여백은 그대로).
//      Alt+Enter도 줄바꿈. 바는 아래 기준으로 위로 자라고 단추는 아래 줄에 붙어 있다. 칩 줄은 자란 만큼 위로 비킨다(--mt-cmd-grow)
// P162: 데스크톱 창에서 탐색기로 복사한 파일을 붙이면 그 경로가, 캡처한 그림을 붙이면 [Image 1] 칩이 들어간다(lib/desktop-paste.js, main.mjs mt:clipPaste).
//      칩은 보낼 때 그림 파일 경로로 바뀌고, 마우스를 올리면 작은 미리보기, 칩 뒤 Backspace로 통째로 지운다. 웹 화면(P48 업로드)은 그대로
// P176: 녹음 중에는 아래 바가 숨지 않는다(lib/bottom.js holdReason voice). 바가 가려지면 위에 녹음 알약(Voice.jsx VoicePill)
// P165: 왼쪽 마이크 단추로 음성 입력(Voice.jsx). 들은 글은 녹음을 시작한 커서 자리에 들어가고, 녹음 중에는 겹이 글을 그려 미확정 글을 흐리게 보인다
//      (textarea 글자는 투명, 커서는 그대로). 녹음 중 Enter는 녹음을 끝내고 남은 확정 글을 1초까지 받은 뒤 보낸다
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, getState, toast, setBottomShown, setQueueOpen, fillDeliveryTexts } from './store.js';
import { DeliveryEdit, DeliveryLine, QueuePill, QueuePop, useDeliveryEditing, useTick } from './DeliveryQueue.jsx'; // P158 고치기, P172 같은 세션 대기 묶음(대기 단추로 펼치는 목록)
import { queueBar, textOf, pruneSentTexts } from './lib/delivery-queue.js'; // P172. 감사 PC 2: textOf(판이 알린 글을 앞세운다). 감사 F P2: pruneSentTexts
import { ThreadPanel, ThreadToggle, commandDraft } from './Thread.jsx';
import { Icon, Mark } from './lib/icons.jsx';
import { useT, errText } from './lib/i18n.js';
import { bandZone, bottomNext } from './lib/bottom.js'; // P43. P61: 들어가는·나가는 범위(bandZone)
import { isWeb, uploadFiles } from './web.js'; // P48: 웹 화면의 파일 붙여넣기·끌어 놓기
import { setCmdDraftSource, takeSavedCmdDraft } from './shell-update.js'; // 감사 창 14·원격 R1: 판 업데이트로 다시 불러와도 명령 바 글을 지킨다
import { pathsText, filesOf, hasFiles, insertAt } from './lib/upload.js';
import { imageTokens, mergeTokens, nextImageNo, expandImages, imageLabel, pastePathsText, wantsDesktopPaste } from './lib/desktop-paste.js'; // P162
import { kbLift } from './lib/touch-board.js'; // P83
import { useVoice, VoiceButton } from './Voice.jsx'; // P165
import { splitLive } from './lib/voice-text.js'; // P165
import { steerTargets, steerParam, steerFellBack } from './lib/steer.js'; // P248: 스티어링 선택
import { cmdHead } from './lib/cmd-head.js'; // P274: 바 위 테두리 띠(받는 세션 칩, 스티어링 상태·Ctrl+Enter 안내)
import { mentionTokens, recipients, mirrorParts, isNewlineKey, insertNewline, maxFieldHeight, fieldHeight, toggleTag, switchText, tagDeleteRange, autoTag, autoTagText, selectTag, sendLine, sideTag, caretOf, caretWordAt, completeAt } from './lib/cmd-input.js'; // P142. P153: toggleTag. P155: tagDeleteRange. P436: sendLine
import { newHistory, historyStep, historyPush, historyCleared } from './lib/cmd-history.js'; // 보낸 글 기록 넘기기(쓰던 글을 지키는 ↑/↓)
import { gazeTag } from './lib/gaze-pick.js'; // P354: 시선 태그
import { sendKey, newDraftGate, noteEdit, enterSend, sendMark, leaveSend } from './lib/draft-send.js'; // 감사 창 02·03: 키 반복·보내는 중 잠금, 늦은 응답이 새 초안을 지우지 않게

const isCoarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

// P43: 아래 바 자동 숨김(판단은 lib/bottom.js). 마우스가 아래 띠나 보이는 바·칩 위에 있는지, 명령 바·칩 줄에 초점이 있는지를 지켜보고
// 보일지를 정한다. 칩 줄(Chrome.jsx ChipRow)은 store.bottomShown을 따른다. 숨은 동안 바와 칩은 마우스를 받지 않아 그 밑의 터미널이 눌린다
const BAR_SEL = '.mt-bottom .mt-cmd, .mt-bottom .mt-mention, .mt-bottom-above, .mt-chips';
function useAutoHide(rootRef, { draft, popup, voice }) {
  const pinned = useStore((st) => st.bottomPin);
  const [shown, setShown] = useState(false);
  const [zone, setZone] = useState('out');
  const [focus, setFocusIn] = useState({ focused: false, menu: false });
  const shownRef = useRef(false);
  shownRef.current = shown;
  useEffect(() => {
    const zoneOf = (e) => {
      const tg = e.target;
      // 보이는 바 위(숨은 동안에는 전달 칩만 마우스를 받는다. 그것으로는 띄우지 않는다)
      if (shownRef.current && tg && tg.closest && tg.closest(BAR_SEL)) return 'bar';
      const root = rootRef.current;
      const stage = root && root.closest('.mt-stage');
      if (!stage) return 'out';
      const r = root.getBoundingClientRect(), s = stage.getBoundingClientRect();
      return bandZone({ x: e.clientX, y: e.clientY, buttons: e.buttons }, { left: r.left, right: r.right, bottom: s.bottom }, shownRef.current);
    };
    const onMove = (e) => setZone(e.pointerType === 'touch' ? 'out' : zoneOf(e)); // P83: 손가락은 아래 띠로 열지 않는다(손잡이 단추)
    const onLeave = () => setZone('out');
    const readFocus = () => {
      const a = document.activeElement;
      const at = (sel) => !!(a && a.closest && a.closest(sel));
      const next = { focused: at('.mt-bottom'), menu: at('.mt-chips') };
      setFocusIn((f) => (f.focused === next.focused && f.menu === next.menu ? f : next));
    };
    const onFocusOut = () => setTimeout(readFocus, 0); // 초점이 옮겨 간 뒤에 본다
    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    document.documentElement.addEventListener('mouseleave', onLeave);
    window.addEventListener('blur', onLeave);
    document.addEventListener('focusin', readFocus);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('pointermove', onMove, { capture: true });
      document.documentElement.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('blur', onLeave);
      document.removeEventListener('focusin', readFocus);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [rootRef]);
  useEffect(() => {
    const next = bottomNext({ shown, zone, focused: focus.focused, menu: focus.menu, draft, popup, pinned, voice });
    if (next.shown === shown) return undefined;
    if (!next.delay) { setShown(next.shown); return undefined; }
    const id = setTimeout(() => setShown(next.shown), next.delay);
    return () => clearTimeout(id);
  }, [shown, zone, focus, draft, popup, pinned, voice]);
  useEffect(() => { setBottomShown(shown); }, [shown]);
  return shown;
}

// 사이드바 이동으로 받는 이 태그를 바꾼 뒤 그 칩을 강조하는 시간(styles.css .mt-cmd-tag.flash와 맞춘다)
const TAG_FLASH_MS = 900;

export const CommandBar = forwardRef(function CommandBar(_props, ref) {
  const t = useT();
  const sessions = useStore((st) => st.sessions);
  const deliveries = useStore((st) => st.deliveries);
  const allCount = [...sessions.values()].filter((s) => s.kind !== 'shell').length;
  const [text, setText] = useState(() => (isWeb ? takeSavedCmdDraft() : null) || ''); // 감사 창 14·원격 R1: 다시 불러오기 전에 둔 글(사람 글이라 시선 태그가 덮지 않는다)
  const [steer, setSteer] = useState(false); // P248: 스티어링(일하는 Claude Code의 지금 턴에 넣기). 기본은 대기열
  const steerRef = useRef({ on: false, to: { can: [], cannot: [] } });
  const [pick, setPick] = useState(0);
  const [sel, setSel] = useState(null); // 감사 PC 1: 마지막으로 본 { text, pos }(커서를 입력값과 함께 기억한다. lib/cmd-input.js caretOf)
  const [sentTexts, setSentTexts] = useState({}); // deliveryId → 글(이벤트에는 글이 없다)
  // 감사 F P2: 판 전달 목록에서 빠진 전달의 글은 버린다(오래 켜 둔 창에서 사전이 끝없이 자랐다)
  const sentSeen = useRef(new Set());
  useEffect(() => { setSentTexts((x) => { const r = pruneSentTexts(x, new Set(deliveries.keys()), sentSeen.current); sentSeen.current = r.seen; return r.texts; }); }, [deliveries]);
  const taRef = useRef(null);
  const rootRef = useRef(null);
  const gate = useRef(newDraftGate()); // 감사 창 02·03: 보내는 중 잠금과 편집 번호(lib/draft-send.js)
  const hist = useRef(newHistory()); // 보낸 글 기록과 ↑로 들어가기 전 쓰던 글(lib/cmd-history.js)
  const [images, setImages] = useState({}); // P162: 그림 칩 번호 → { path, thumb }
  const [preview, setPreview] = useState(null); // P162: 마우스를 올린 그림 칩 { n, x, y }
  const voiceCtx = useRef(null); // 다듬기 문맥: 지금 글의 @받는 이(자동 태그 포함). sessList가 정해진 뒤 채운다
  const voice = useVoice({ text, setText, taRef, inline: true, context: () => (voiceCtx.current ? voiceCtx.current() : null) }); // P165
  const textRef = useRef(text); // P176: 저절로 넣는 태그가 지금 글을 본다
  textRef.current = text;
  const autoRef = useRef(null); // P176: 저절로 넣은 태그의 세션 이름(사람이 고치면 null)
  // P354: 저절로 넣은 태그가 어디서 왔나('click' 누른 세션 | 'gaze' 시선 | null). 칩 모양과 아래 바 숨기기, 판 노드 표시(GazeTag.jsx 'auto')가 본다
  const [autoBy, setAutoBy] = useState(null);
  const autoByRef = useRef(null);
  const setAuto = (name, by) => {
    const b = name ? by : null;
    if (autoRef.current === name && autoByRef.current === b) return;
    autoRef.current = name; autoByRef.current = b; setAutoBy(b);
    commandDraft.dispatchEvent(new CustomEvent('auto', { detail: { name, by: b } }));
  };
  const setAutoRef = useRef(setAuto); setAutoRef.current = setAuto;
  const [flash, setFlash] = useState(0); // 사이드바 이동으로 태그를 바꾼 횟수(바뀔 때마다 태그 칩을 잠깐 강조)
  useEffect(() => { if (!flash) return undefined; const id = setTimeout(() => setFlash(0), TAG_FLASH_MS); return () => clearTimeout(id); }, [flash]);
  useImperativeHandle(ref, () => ({ focus: () => taRef.current && taRef.current.focus() }));
  useEffect(() => setCmdDraftSource(() => ({ text: textRef.current, autoOnly: !!autoRef.current && textRef.current === autoTagText(autoRef.current) })), []); // 감사 창 14·원격 R1
  useEffect(() => {
    const onDraft = (e) => {
      const v = String(e.detail || '');
      noteEdit(gate.current); setText(v); setPick(0);
      requestAnimationFrame(() => { const el = taRef.current; if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } });
    };
    // P153: 세션 맵의 카드 누르기 = 받는 세션 태그 넣기·빼기(초점은 옮기지 않는다), 맵에서 친 글자 = 입력칸에 초점(그 글자는 입력칸이 받는다)
    const onTag = (e) => { noteEdit(gate.current); setText((cur) => toggleTag(cur, String(e.detail || ''))); };
    // P176: 판에서 세션을 한 번 누름(이름) · 빈 판을 누름(null). 명령줄이 비었거나 저절로 넣은 태그만 있을 때만 바꾼다. 데스크톱만
    const onAutoTag = (e) => {
      if (isCoarse()) return;
      if (!e.detail && autoByRef.current === 'select') return; // 여럿 고른 태그는 고름이 풀릴 때 selecttag가 뺀다(본문이 있어도 앞머리만)
      const r = autoTag({ text: textRef.current, auto: autoRef.current }, e.detail || null);
      setAutoRef.current(r.auto, 'click');
      if (r.text !== textRef.current) { textRef.current = r.text; setText(r.text); setPick(0); }
    };
    // 여러 개 고르기(Canvas.jsx onSelectionChange): 앞머리 태그 묶음을 고른 세션 전부로(본문은 그대로, lib/cmd-input.js selectTag). 데스크톱만
    const onSelectTag = (e) => {
      if (isCoarse()) return;
      const r = selectTag({ text: textRef.current, auto: autoRef.current }, Array.isArray(e.detail) ? e.detail : []);
      setAutoRef.current(r.auto, r.auto ? 'select' : null);
      if (r.text !== textRef.current) { textRef.current = r.text; setText(r.text); setPick(0); }
    };
    // P354: 시선 태그(GazeTag.jsx). 누른 세션의 태그는 고름이 풀릴 때(release)만 바꾼다. 세션 맵이 열린 동안·설정을 끈 동안은 넣지 않는다
    const onGaze = (e) => {
      if (isCoarse()) return;
      const st = getState();
      if (!st.gazeOn || st.missionOpen) return;
      const d = e.detail || {};
      const r = gazeTag({ text: textRef.current, auto: autoRef.current, by: autoByRef.current }, d.name || null, { release: !!d.release }, autoTag);
      setAutoRef.current(r.auto, r.by);
      if (r.text !== textRef.current) { textRef.current = r.text; setText(r.text); setPick(0); }
    };
    // 사이드바로 세션을 옮김: 확정된 태그여도 앞머리 받는 이를 그 세션 하나로 바꾸고(본문은 그대로) 잠깐 강조한다. 데스크톱만
    const onSideTag = (e) => {
      if (isCoarse()) return;
      const r = sideTag(textRef.current, e.detail || null);
      if (!r.auto) return;
      setAutoRef.current(r.auto, 'click');
      if (r.text !== textRef.current) { textRef.current = r.text; setText(r.text); setPick(0); }
      setFlash((n) => n + 1);
    };
    const onFocusBar = () => { const el = taRef.current; if (el && document.activeElement !== el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); } };
    commandDraft.addEventListener('draft', onDraft);
    commandDraft.addEventListener('tag', onTag);
    commandDraft.addEventListener('focus', onFocusBar);
    commandDraft.addEventListener('autotag', onAutoTag);
    commandDraft.addEventListener('selecttag', onSelectTag);
    commandDraft.addEventListener('gaze', onGaze);
    commandDraft.addEventListener('sidetag', onSideTag);
    return () => { commandDraft.removeEventListener('draft', onDraft); commandDraft.removeEventListener('tag', onTag); commandDraft.removeEventListener('focus', onFocusBar); commandDraft.removeEventListener('autotag', onAutoTag); commandDraft.removeEventListener('selecttag', onSelectTag); commandDraft.removeEventListener('gaze', onGaze); commandDraft.removeEventListener('sidetag', onSideTag); };
  }, []);
  // P153: 세션 맵이 지금 글(태그된 카드 표시)을 듣는다
  useEffect(() => { commandDraft.dispatchEvent(new CustomEvent('text', { detail: text })); }, [text]);
  const missionOpen = useStore((st) => st.missionOpen);
  // P153 r6: 판 ↔ 세션 맵을 오갈 때(열기·닫기·더블클릭 이동·M·Esc·닫기 단추 모두) 태그만 남은 명령줄은 비운다(switchText)
  const wasOpen = useRef(missionOpen);
  useEffect(() => {
    if (wasOpen.current === missionOpen) return; wasOpen.current = missionOpen;
    if (!switchText(textRef.current)) setAuto(null); // P354: 비운 태그는 저절로 넣은 것도 아니다
    setText((cur) => switchText(cur));
    if (!missionOpen) setTimeout(() => commandDraft.dispatchEvent(new Event('gazeask')), 0); // P354: 판으로 돌아오면 다시 고른다
  }, [missionOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // P354: 설정을 끄면 시선으로 넣은 태그(사람이 고치지 않은 것)는 뺀다. 켜면 바로 다시 고른다
  const gazeOn = useStore((st) => st.gazeOn);
  useEffect(() => {
    if (gazeOn) { commandDraft.dispatchEvent(new Event('gazeask')); return; }
    if (autoByRef.current === 'gaze' && autoRef.current && textRef.current === autoTagText(autoRef.current)) { textRef.current = ''; setText(''); }
    if (autoByRef.current === 'gaze') setAuto(null);
  }, [gazeOn]); // eslint-disable-line react-hooks/exhaustive-deps
  // P354: 시선으로 넣은 태그만 있는 글(사람 것 아님)은 아래 바를 붙잡지 않는다
  const gazeOnly = autoBy === 'gaze' && !!autoRef.current && text === autoTagText(autoRef.current);

  // 커서 앞 낱말이 @로 시작하면 대상 메뉴(전체, 각 세션)
  const caretWord = caretWordAt(text, caretOf(sel, text)); // 감사 PC 1: 그리는 순간의 selectionStart가 아니라 입력값과 함께 기억한 커서
  const options = useMemo(() => {
    if (!caretWord) return [];
    const list = [...sessions.values()].filter((s) => s.kind !== 'shell');
    const names = ['all', ...list.map((s) => s.name)];
    const q = caretWord.q.toLowerCase();
    // P66: 판의 이름을 바꾼 세션은 옛 주소로 쳐도 찾고, 새 이름으로 채운다
    const byAddress = new Set(list.filter((s) => s.address && s.address !== s.name && s.address.toLowerCase().startsWith(q)).map((s) => s.name));
    return names.filter((n) => n.toLowerCase().startsWith(q) || byAddress.has(n)).sort((a, b) => (a.toLowerCase() === q ? -1 : b.toLowerCase() === q ? 1 : 0)).slice(0, 20);
  }, [caretWord && caretWord.q, sessions]); // eslint-disable-line react-hooks/exhaustive-deps

  const addrOf = useMemo(() => new Map([...sessions.values()].filter((s) => s.address && s.address !== s.name).map((s) => [s.name, s.address])), [sessions]); // P66: 목록에 옛 주소를 작게
  // 감사 PC 1: 확정 직전의 글과 선택 범위로 낱말을 다시 찾고, 맞지 않는 낡은 후보면 넣지 않고 후보만 다시 고른다
  function complete(name) {
    const el = taRef.current;
    if (!el) return;
    const r = completeAt(el.value, el.selectionStart, name, { end: el.selectionEnd, addr: addrOf.get(name) });
    setPick(0);
    if (!r) { setSel({ text: el.value, pos: el.selectionStart }); return; }
    noteEdit(gate.current);
    setText(r.text); setSel({ text: r.text, pos: r.caret });
    requestAnimationFrame(() => el.setSelectionRange(r.caret, r.caret));
  }

  // P248: opts.steer = 이번 한 번 스티어링(Ctrl+Enter). 단추로 켠 스티어링도 같다
  // 감사(창 02·03): 보내는 중(음성 확정 대기 포함)에는 다시 들어가지 않고, 응답을 기다리는 사이 사람이 고친 글은 성공 처리가 지우지 않는다(lib/draft-send.js)
  async function send(opts = {}) {
    const g = gate.current;
    if (!enterSend(g)) return;
    let done = null;
    try { done = await sendOnce(opts); } finally { if (leaveSend(g, done ? done.mark : -1, !!done) && done) done.clear(); }
  }
  // 한 번 보낸다. 보냈으면 { mark: 보낼 글을 정한 때의 편집 번호, clear: 입력칸 비우기 }, 아니면 null
  async function sendOnce(opts) {
    // P165: 녹음 중이면 끝내고 마지막 확정 글을 받은 뒤 그 글로 보낸다. 못 받으면(엔진 오류·끊김·기다림 취소) 보내지 않고 초안을 둔다
    let cur = text;
    if (voice.active) { const fin = await voice.finish(); if (!fin.ok) return null; cur = voice.current(); }
    const mark = sendMark(gate.current);
    // P436: 앞머리 @태그가 없으면 거절하지 않고 지금 판에서 고른 세션(누른 세션이 보이면 그것, 아니면 가운데에 가장 가까운 세션)에 보낸다
    const pickNow = () => { const ask = {}; commandDraft.dispatchEvent(new CustomEvent('sendpick', { detail: ask })); return ask.pick || null; };
    const sl = sendLine(cur, { missionOpen: getState().missionOpen, pick: pickNow });
    if (sl.error === 'empty') return null;
    if (sl.error) { toast(t(sl.error === 'map' ? 'cmd.needTarget' : 'cmdPick.noneInView'), 'error'); return null; }
    const line = sl.line, picked = sl.picked;
    const out = expandImages(line, images); // P162: 그림 칩 → 파일 경로
    // P248: 스티어링 받는 세션. 고른 세션을 붙였으면 그 글로 다시 센다(입력칸의 글에는 태그가 없었다)
    const to = picked ? steerTargets(recipients(line, sessList), sessList) : steerRef.current.to;
    try {
      const r = await api.call('session.send', { text: out, ...steerParam(steerRef.current.on || !!opts.steer, to) }); // P248: steer
      if (picked) toast(t(picked.by === 'click' ? 'cmdPick.sentClicked' : 'cmdPick.sentCentre', { name: picked.name })); // P436: 어디로 갔는지 이름을 밝힌다(판이 움직였으면 틀린 곳을 알아채게)
      const fell = steerFellBack(r.deliveries); // P248: 스티어링할 수 없는 세션은 대기열로 갔다
      if (fell.length) toast(t('cmdSteer.fell', { names: fell.map((x) => '@' + x.name).join(' '), why: t(`cmdSteer.why_${fell[0].why}`) }));
      const add = {};
      const body = out.replace(/^(@\S+\s*)+/, '');
      for (const d of r.deliveries) add[d.deliveryId] = body;
      setSentTexts((x) => ({ ...x, ...add }));
      historyPush(hist.current, out);
      return {
        mark,
        clear: () => {
          setText(''); textRef.current = ''; setAuto(null);
          setTimeout(() => commandDraft.dispatchEvent(new Event('gazeask')), 0); // P354: 보낸 뒤 빈 명령줄에 다시 시선 태그
          setPreview(null);
          setSteer(false); // P248: 한 번 보낸 뒤 끈다(다음 글은 다시 대기열)
        },
      };
    } catch (e) { toast(t('cmd.sendFailed', { error: errText(e) }), 'error'); return null; }
  }

  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return; // 한글 조합 중 Enter는 조합 확정이다
    if (options.length && (e.key === 'Tab' || (e.key === 'Enter' && !isNewlineKey(e) && caretWord && caretWord.q !== options[pick]))) { e.preventDefault(); complete(options[pick] || options[0]); return; }
    if (options.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length); return; }
    // P142: Alt+Enter도 줄바꿈. 되돌리기(Ctrl+Z)에 남도록 insertText로 넣고, 안 되면 직접 넣는다. Shift+Enter는 textarea 기본 동작
    if (isNewlineKey(e)) {
      if (!e.altKey) return;
      e.preventDefault();
      const el = taRef.current;
      let ok = false;
      try { ok = document.execCommand('insertText', false, '\n'); } catch { ok = false; }
      if (!ok && el) {
        const r = insertNewline(el.value, el.selectionStart, el.selectionEnd);
        setText(r.text);
        requestAnimationFrame(() => el.setSelectionRange(r.caret, r.caret));
      }
      return;
    }
    const sk = sendKey(e.nativeEvent); // 감사 창 02: 누르고 있어 생긴 반복 Enter는 보내지 않는다('hold')
    if (sk) { e.preventDefault(); if (sk === 'send') send({ steer: e.ctrlKey || e.metaKey }); return; } // P248: Ctrl+Enter = 스티어링으로 보내기
    if (e.key === 'Escape') { taRef.current.blur(); return; }
    // P155: 칩 바로 뒤 Backspace·바로 앞 Delete는 칩을 통째로 지운다(tagDeleteRange). 한글 조합 중(위의 isComposing, keyCode 229)과
    // Ctrl·Alt·Meta 조합은 기본 동작. 되돌리기(Ctrl+Z)에 남도록 그 범위를 골라 execCommand('delete')로 지우고, 안 되면 직접 지운다
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.metaKey && e.keyCode !== 229) {
      const el = taRef.current;
      const r = el && tagDeleteRange(el.value, el.selectionStart, el.selectionEnd, e.key, tokens);
      if (r) {
        e.preventDefault();
        el.setSelectionRange(r.start, r.end);
        let ok = false;
        try { ok = document.execCommand('delete'); } catch { ok = false; }
        if (!ok) {
          const v = el.value.slice(0, r.start) + el.value.slice(r.end);
          setText(v);
          requestAnimationFrame(() => el.setSelectionRange(r.start, r.start));
        }
        return;
      }
    }
    // 보낸 글 기록 넘기기(쉘 기록처럼). 빈 기록과 기록 밖의 ↓는 아무것도 하지 않고(쓰던 글 그대로), ↓로 맨 아래를 지나면 ↑ 전에 쓰던 글과 커서 자리로 돌아간다
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !text.includes('\n')) {
      const el = taRef.current;
      const r = historyStep(hist.current, e.key === 'ArrowUp' ? 'up' : 'down', text, el ? el.selectionStart : text.length);
      if (!r) return;
      e.preventDefault();
      const at = r.caret == null ? r.text.length : r.caret;
      setText(r.text); setSel({ text: r.text, pos: at }); setPick(0); // 감사 PC 1: 불러온 글과 커서를 한 번에 맞춘다(옛 커서로 후보를 만들지 않는다)
      requestAnimationFrame(() => { if (el) el.setSelectionRange(at, at); });
    }
  }

  // P48: 웹 화면은 붙여 넣거나 끌어 놓은 파일을 백엔드로 올리고 그 PC 경로를 커서 자리에 넣는다
  function uploadInto(files) {
    const el = taRef.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    toast(t('upload.uploading', { n: files.length }));
    uploadFiles(files).then((paths) => {
      setText((cur) => {
        const r = insertAt(cur, at[0], at[1], pathsText(paths));
        requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(r.caret, r.caret); } });
        return r.text;
      });
      toast(t('upload.done', { n: paths.length }));
    }, (err) => toast(t('upload.failed', { error: err.message }), 'error'));
  }

  // P162: 데스크톱 창의 붙여 넣기. 탐색기에서 복사한 파일은 경로(폴더는 뺀다), 캡처한 그림은 [Image n] 칩을 커서 자리에 넣는다
  const desktopPaste = !isWeb && typeof window !== 'undefined' && window.mt && typeof window.mt.clipPaste === 'function';
  function pasteDesktop() {
    const el = taRef.current;
    const at = el ? [el.selectionStart, el.selectionEnd] : [text.length, text.length];
    const put = (add) => setText((cur) => {
      const r = insertAt(cur, at[0], at[1], add);
      requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(r.caret, r.caret); } });
      return r.text;
    });
    window.mt.clipPaste().then((r) => {
      if (!r) return;
      if (r.kind === 'error') { toast(t('desktopPaste.tooBig'), 'error'); return; }
      if (r.kind === 'files') {
        if (r.folders && !r.paths.length) { toast(t('desktopPaste.foldersOnly', { n: r.folders })); return; }
        if (r.folders) toast(t('desktopPaste.foldersSkipped', { n: r.folders }));
        put(pastePathsText(r.paths));
        return;
      }
      if (r.kind === 'image') {
        const n = nextImageNo(el ? el.value : text, images);
        setImages((m) => ({ ...m, [n]: { path: r.path, thumb: r.thumb } }));
        put(`${imageLabel(n)} `);
      }
    }, (e) => toast(t('desktopPaste.failed', { error: e.message }), 'error'));
  }
  // P162: 그림 칩 위에 마우스가 오면 미리보기. 칩은 textarea 밑 겹에 그려지므로 겹의 칩 자리로 찾는다
  function hoverChip(e) {
    const m = mirInRef.current, f = fieldRef.current;
    if (!m || !f) return;
    const fr = f.getBoundingClientRect(); // 미리보기는 글칸(.mt-cmd-field) 안에 둔다(바가 움직이는 동안에도 칩에 붙어 있게)
    let hit = null;
    for (const sp of m.querySelectorAll('[data-img]')) {
      for (const rc of sp.getClientRects()) if (e.clientX >= rc.left && e.clientX <= rc.right && e.clientY >= rc.top && e.clientY <= rc.bottom) { hit = { n: Number(sp.dataset.img), x: rc.left - fr.left, y: rc.top - fr.top }; break; }
      if (hit) break;
    }
    setPreview((o) => (!hit ? null : o && o.n === hit.n && o.x === hit.x && o.y === hit.y ? o : hit));
  }

  const threadOpen = useStore((st) => st.threadOpen);
  // P158: 대기 중 글의 수정. 백엔드가 그 전달을 붙잡고(보내지 않음) 전체 글을 돌려주면 그 줄이 글 칸으로 바뀐다
  const edit = useDeliveryEditing(sentTexts);
  const { editing, startEdit, stopEdit } = edit;
  const editingAt = editing ? editing.at : null;
  // 사람이 보낸 글만 줄로 보이고(끝난 글은 잠깐만, 지난 기록은 Thread에 있다) 나머지 대기 글은 대기 단추로 펼치는 목록에 둔다
  const q = queueBar(deliveries.values(), { now: useTick(2000), sessions, texts: sentTexts, editingId: editingAt === 'line' ? editing.id : null });
  // Thread에 같은 글이 있으니 펼친 동안 줄은 숨긴다. 고치는 중인 줄은 남긴다(사라지면 쓰던 글을 잃는다)
  const lines = threadOpen ? q.lines.filter((d) => editingAt === 'line' && editing.id === d.deliveryId) : q.lines;
  // 목록에서 고치는 동안에는 무엇으로도 접히지 않는다(접으면 쓰던 글을 잃는다)
  const queueOpen = useStore((st) => st.queueOpen);
  const listEdit = editingAt === 'list';
  const popOpen = listEdit || (queueOpen && !!q.pill);
  useEffect(() => { if (listEdit) setQueueOpen(true); else if (queueOpen && !q.pill) setQueueOpen(false); }, [listEdit, queueOpen, q.pill]); // 목록이 비면 접어 다음 대기 글에 저절로 펼쳐지지 않게
  useEffect(() => { if (threadOpen && !listEdit) setQueueOpen(false); }, [threadOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // 고치던 글이 다른 곳에서 끝나 줄째 사라지면 글 칸이 스스로 닫지 못한다
  const editGone = !!editing && (deliveries.get(editing.id) || {}).status !== 'queued';
  useEffect(() => { if (editGone) stopEdit(); }, [editGone]); // eslint-disable-line react-hooks/exhaustive-deps
  // 이벤트에는 글이 없다. 목록을 펼치기 전에 끝난 글도 무엇이 실패했는지 보이게 미리 받는다
  const noText = [...deliveries.values()].filter((d) => d.status === 'queued' && textOf(d, sentTexts) == null).length;
  useEffect(() => { if (noText) fillDeliveryTexts(); }, [noText]);
  const saveText = (id, saved) => setSentTexts((x) => ({ ...x, [id]: saved }));
  const shown = useAutoHide(rootRef, { draft: text.trim().length > 0 && !gazeOnly, popup: options.length > 0 || threadOpen || missionOpen || popOpen, voice: voice.active }); // P153: 세션 맵이 열린 동안 늘 보인다. P176: 녹음 중에도
  // P83: 손가락 화면. 손잡이 단추, 키보드 위로 올리기, 바 밖을 탭하면 닫기
  const [coarse] = useState(isCoarse);
  const [lift, setLift] = useState(0);
  useEffect(() => {
    if (!coarse) return undefined;
    const vv = window.visualViewport;
    const fit = () => {
      const root = rootRef.current, stage = root && root.closest('.mt-stage');
      const a = document.activeElement;
      const typing = !!(a && a.closest && a.closest('.mt-bottom'));
      const v = typing && vv && stage ? kbLift({ stageBottom: stage.getBoundingClientRect().bottom, vvTop: vv.offsetTop, vvHeight: vv.height, innerHeight: window.innerHeight }) : 0;
      setLift((o) => (Math.abs(o - v) < 1 ? o : v));
    };
    const outside = (e) => {
      const a = document.activeElement;
      if (!a || !a.closest || !a.closest('.mt-bottom')) return;
      const tg = e.target;
      if (tg && tg.closest && tg.closest('.mt-bottom, .mt-chips, .mt-bottom-handle')) return;
      a.blur(); // 바 밖(판)을 탭하면 키보드를 내리고 바를 닫는다(판은 손가락을 그대로 받는다)
    };
    if (vv) { vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }
    window.addEventListener('resize', fit);
    document.addEventListener('focusin', fit); document.addEventListener('focusout', fit);
    document.addEventListener('touchstart', outside, { capture: true, passive: true });
    return () => { if (vv) { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); } window.removeEventListener('resize', fit); document.removeEventListener('focusin', fit); document.removeEventListener('focusout', fit); document.removeEventListener('touchstart', outside, { capture: true }); };
  }, [coarse]);
  const openByTouch = () => { const el = taRef.current; if (el) el.focus(); };

  // P142: @태그 조각과 받는 세션
  const sessList = useMemo(() => [...sessions.values()], [sessions]);
  const tagTokens = useMemo(() => mentionTokens(text, sessList), [text, sessList]);
  const tokens = useMemo(() => mergeTokens(tagTokens, imageTokens(text, images)), [tagTokens, text, images]); // P162: 그림 칩도 겹에 그리고 통째로 지운다
  const toList = useMemo(() => recipients(text, sessList), [text, sessList]);
  voiceCtx.current = () => { const names = recipients(textRef.current, sessList).filter((x) => x.state !== 'all' && x.state !== 'unknown').map((x) => x.name); return names.length ? { names } : null; };
  const steerTo = useMemo(() => steerTargets(toList, sessList), [toList, sessList]); // P248
  steerRef.current = { on: steer, to: steerTo };
  const steerShown = steerTo.can.length + steerTo.cannot.length > 0, steerOff = steerShown && !steerTo.can.length;
  const steerTitle = steerOff ? t('cmdSteer.off', { why: t(`cmdSteer.why_${steerTo.cannot[0].why}`) })
    : t('cmdSteer.title') + (steerTo.cannot.length ? ' ' + t('cmdSteer.some', { names: steerTo.cannot.map((x) => '@' + x.name).join(' ') }) : '');
  // P142: 높이. 겹의 안쪽(글과 같은 폭으로 그려진 글)의 높이를 재어 글칸 높이를 정한다. 그리기 전에 정해 깜빡이지 않는다
  const mirRef = useRef(null), mirInRef = useRef(null), fieldRef = useRef(null);
  const [fh, setFh] = useState({ height: 0, scroll: false });
  const measure = useCallback(() => {
    const ta = taRef.current, inner = mirInRef.current;
    if (!ta || !inner) return;
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    const next = fieldHeight({ contentHeight: inner.getBoundingClientRect().height, lineHeight: Math.ceil(lh), maxHeight: maxFieldHeight({ lineHeight: lh, viewportHeight: window.innerHeight }) });
    setFh((o) => (o.height === next.height && o.scroll === next.scroll ? o : next));
  }, []);
  useLayoutEffect(measure, [text, measure]);
  useEffect(() => {
    const f = fieldRef.current;
    if (!f || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(f);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [measure]);
  const syncScroll = () => { const ta = taRef.current, m = mirRef.current; if (ta && m) m.scrollTop = ta.scrollTop; };
  useLayoutEffect(() => {
    syncScroll();
    // 칩 줄(판의 .mt-chips)은 바가 자란 만큼 위로 비킨다
    const root = rootRef.current, stage = root && root.closest('.mt-stage'), bar = root && root.querySelector('.mt-cmd');
    if (stage && bar) stage.style.setProperty('--mt-cmd-grow', `${Math.max(0, Math.round(bar.offsetHeight - 60))}px`);
  });
  const parts = splitLive(mirrorParts(text, tokens), voice.live); // P165: 미확정 들은 글은 흐리게
  const head = cmdHead({ recipients: toList, steerTo, steer, hasText: !!text.trim() }); // P274
  const toShown = head.chips, toMore = head.more;
  const toTitle = (r) => (r.state === 'all' ? t('cmdTo.all', { n: r.count }) : r.state === 'unknown' ? t('cmdTo.unknown', { name: r.ref }) : r.state === 'shell' ? t('cmdTo.shell', { name: r.name }) : t('cmdTo.ok', { name: r.name }));
  return (
    <>
    {/* P43: 숨은 동안 아래에 바가 있다는 얇은 표시. 마우스를 받지 않는다 */}
    <div className="mt-bottom-hint" data-role="bottom-hint" data-on={shown || coarse ? undefined : '1'} aria-hidden="true" />
    {coarse && !shown && <button type="button" className="mt-bottom-handle" data-action="bottom-open" aria-label={t('phoneExit.cmdOpen')} onClick={openByTouch}><Mark /><span>{t('phoneExit.cmdShort')}</span></button>}
    <div className="mt-bottom" ref={rootRef} data-role="bottom" data-hidden={shown ? undefined : '1'} data-mission={missionOpen ? '1' : undefined} data-kb={lift > 0 ? '1' : undefined} style={lift > 0 ? { '--mt-kb-lift': `${lift}px` } : undefined}>
      {/* P11: Thread와 전달 칩은 칩 줄 위로 띄운다 */}
      <div className="mt-bottom-above">
      <ThreadPanel />
      {popOpen && <QueuePop q={q} texts={sentTexts} edit={{ editing: listEdit ? editing : null, startEdit: (d) => startEdit(d, 'list'), stopEdit }} onSaved={saveText} editingAt={editingAt} />}
      {(lines.length > 0 || (missionOpen && q.pill)) && (
        <div className="mt-deliveries">
          {lines.map((d) => (editingAt === 'line' && editing.id === d.deliveryId ? (
            <DeliveryEdit key={d.deliveryId} d={d} text={editing.text} onDone={(saved) => { stopEdit(); if (saved != null) saveText(d.deliveryId, saved); }} />
          ) : <DeliveryLine key={d.deliveryId} d={d} texts={sentTexts} onEdit={(x) => startEdit(x, 'line')} />))}
          {missionOpen && <QueuePill />}
        </div>
      )}
      </div>
      <div className="mt-cmd">
        {options.length > 0 && (
          <div className="mt-mention">
            {options.map((n, i) => <div key={n} className={`mt-mention-item${i === pick ? ' on' : ''}`} onMouseDown={(e) => { e.preventDefault(); complete(n); }}>@{n}{n === 'all' ? t('cmd.mentionAll', { n: allCount }) : ''}{addrOf.get(n) ? <span className="mt-mention-addr"> {addrOf.get(n)}</span> : null}</div>)}
          </div>
        )}
        <Mark />
        <VoiceButton voice={voice} className="mt-cmd-voice" />
        {/* P142: 글칸. 위아래 여백은 이 틀이 쥐고, 상한에 닿으면 textarea 안쪽만 스크롤된다. 여백을 눌러도 입력칸에 초점 */}
        <div className="mt-cmd-field" ref={fieldRef} data-scroll={fh.scroll ? '1' : undefined} data-voice={voice.active ? '1' : undefined} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); taRef.current && taRef.current.focus(); } }}>
          <div className="mt-cmd-mirror" ref={mirRef} aria-hidden="true">
            <div className="mt-cmd-mirror-in" ref={mirInRef}>{parts.map((p, i) => (p.tag && p.tag.img ? <span key={i} className={`mt-cmd-img${p.live ? ' mt-cmd-live' : ''}`} data-img={p.tag.n}>{p.text}</span> : p.tag ? <span className={`mt-cmd-tag ${p.tag.lead ? 'to-' + p.tag.state : 'inline'}${p.live ? ' mt-cmd-live' : ''}${gazeOnly && p.tag.lead ? ' gaze' : ''}${flash && p.tag.lead ? ' flash' : ''}`} data-tag={p.tag.ref} key={flash && p.tag.lead ? 'f' + flash + ':' + i : i}>{p.text}</span> : <span key={i} className={p.live ? 'mt-cmd-live' : undefined} data-live={p.live ? '1' : undefined}>{p.text}</span>))}{'\u200b'}</div>
          </div>
          <textarea ref={taRef} className="mt-cmd-input" rows={1} style={fh.height ? { height: `${fh.height}px` } : undefined} value={text} placeholder={missionOpen ? t('mmTerr.barHint') : t('cmd.placeholder')} title={t('boardKeys.command')}
            onChange={(e) => { noteEdit(gate.current); setAuto(null); setText(e.target.value); setSel({ text: e.target.value, pos: e.target.selectionStart }); setPick(0); historyCleared(hist.current, e.target.value); }}
            onFocus={() => commandDraft.dispatchEvent(new Event('gazeask'))} onKeyDown={onKeyDown} onScroll={syncScroll} onSelect={(e) => { const v = e.target.value, pos = e.target.selectionStart; setSel((o) => (o && o.text === v && o.pos === pos ? o : { text: v, pos })); }} spellCheck={false} data-role="command"
            onPaste={(e) => {
              if (wantsDesktopPaste(e.clipboardData, { desktop: desktopPaste })) { e.preventDefault(); pasteDesktop(); return; } // P162
              const f = isWeb ? filesOf(e.clipboardData) : []; if (f.length) { e.preventDefault(); uploadInto(f); }
            }}
            onMouseMove={hoverChip} onMouseLeave={() => setPreview(null)}
            onDragOver={(e) => { if (isWeb && hasFiles(e.dataTransfer)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
            onDrop={(e) => { const f = isWeb ? filesOf(e.dataTransfer) : []; if (f.length) { e.preventDefault(); uploadInto(f); } }} />
          {preview && images[preview.n] && (
            <div className="mt-cmd-img-preview" data-role="img-preview" style={{ left: `${Math.round(preview.x)}px`, top: `${Math.round(preview.y)}px` }}>
              {images[preview.n].thumb ? <img src={images[preview.n].thumb} alt={imageLabel(preview.n)} /> : null}
              <span>{imageLabel(preview.n)}</span>
            </div>
          )}
        </div>
        {/* P274: 바 위 테두리에 걸친 띠. 이 글이 가는 세션(P142, 없는 이름·셸은 다른 모양)과 스티어링 상태·Ctrl+Enter 안내. 글 칸 폭을 먹지 않는다 */}
        {head.show && (
          <div className="mt-cmd-head" data-role="cmd-head">
            {toShown.length > 0 && (
              <div className="mt-cmd-to" data-role="cmd-to" aria-label={t('cmdTo.label')}>
                <span className="mt-cmd-to-arrow" aria-hidden="true">→</span>
                {toShown.map((r) => <span key={r.state + r.name} className={`mt-cmd-to-chip st-${r.state}${gazeOnly ? ' gaze' : ''}`} data-to={r.name} data-state={r.state} data-gaze={gazeOnly ? '1' : undefined} title={gazeOnly ? t('gaze.chipTitle', { name: r.name }) : toTitle(r)}>@{r.name}{r.state === 'all' ? <span className="n">{r.count}</span> : null}</span>)}
                {toMore > 0 && <span className="mt-cmd-to-chip more" title={toList.slice(3).map((r) => '@' + r.name).join(' ')}>+{toMore}</span>}
              </div>
            )}
            {head.steer === 'on' && <span className="mt-cmd-steer-state" data-role="cmd-steer-state" title={steerTitle}><Icon name="steer" />{t('cmdHead.steerOn')}</span>}
            {head.steer === 'key' && <span className="mt-cmd-steer-key" data-role="cmd-steer-key" title={steerTitle}><kbd>Ctrl+Enter</kbd><span className="t">{t('cmdHead.steerKey')}</span></span>}
          </div>
        )}
        {/* P274: 스티어링은 둥근 아이콘 토글(P248의 글자 단추가 글 칸을 좁혔다). 켜짐은 채운 단추와 위 띠의 글로 보인다 */}
        {steerShown && (
          <button type="button" className={`mt-cmd-steer${steer && !steerOff ? ' on' : ''}`} data-action="cmd-steer" aria-pressed={steer && !steerOff} aria-disabled={steerOff || undefined} data-off={steerOff ? '1' : undefined} title={steerTitle} aria-label={`${t('cmdSteer.label')}: ${steerTitle}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!steerOff) setSteer((v) => !v); }}><Icon name="steer" /></button>
        )}
        <ThreadToggle />
        <button className={`mt-cmd-send${text.trim() ? ' on' : ''}`} onPointerDown={(e) => { if (e.pointerType === 'touch') e.preventDefault(); }} onClick={() => send()} title={t('cmd.send')} data-action="send"><Icon name="arrowUp" /></button>
      </div>
    </div>
    </>
  );
});
