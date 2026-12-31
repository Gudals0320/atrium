// P165: 음성 입력(마이크 단추와 녹음 훅). 명령줄(CommandBar.jsx)과 휴대폰 입력칸(Phone.jsx, PhoneFull.jsx)이 같이 쓴다.
// - 누르면 녹음 시작, 다시 누르면 끝. 마이크 소리를 16kHz 16비트 PCM으로 바꿔 판 API 웹소켓의 바이너리 프레임으로 보내고(api.sendBinary),
//   백엔드(backend/src/voice.mjs)가 이 PC의 로컬 전사 엔진(Cohere Transcribe 2)에 넘겨 받은 글 토막(voice.text)을 녹음을 시작한 커서 자리에 넣는다(lib/voice-text.js)
// - 엔진은 처음 쓸 때 모델을 불러온다(냉시작). 단추가 보이면 voice.warm으로 미리 불러오게 하고, 불러오는 동안에도 녹음은 바로 시작한다(소리는 백엔드가 받아 둔다)
// - 멈추면 마지막 확정 글이 올 때까지 기다린다(stopping, 단추·알약을 다시 누르면 기다림을 그만둔다). 녹음 중 보내기는 그 확정을 받은 뒤 보내고,
//   엔진 오류·시간 넘김·연결 끊김·기다림 취소면 보내지 않고 초안을 입력칸에 둔다(finish → { ok })
// - 미확정 글은 inline이면 입력칸 안에 흐리게(명령줄의 겹), 아니면 입력칸 위 한 줄에 흐리게(휴대폰) 보이고 확정 글만 입력칸에 들어간다
// - 창이 숨거나 판 연결이 끊기면 멈춘다. 엔진이 설치되지 않았으면 백엔드가 voice_no_engine으로 거절한다(설정 › 음성)
// - 움직임은 넣지 않는다(듣는 중은 빨간 점 고정 표시, reduced motion에서도 같다)
// - P176: 녹음이 사람 모르게 이어지지 않게. 마이크 단추가 안 보이면(바가 숨음, 덮개에 가림, 화면 밖) 화면 위에 녹음 알약(VoicePill:
//   빨간 점·지난 시간·누르면 멈춤)을 띄운다. 창이 숨으면(최소화·트레이) 멈추고 알린다. 말 없음 자동 멈춤은 백엔드가 한다(voice.mjs idleMs).
//   멈출 때 까닭(user·send·hidden·unmount)을 voice.stop에 실어 보내 판 기록의 끝 줄에 남긴다
// - 다듬기(설정 voiceFix, backend voice-fix.mjs): 확정 토막(voice.text의 seq)마다 입력칸 속 자리를 따라가다가(lib/voice-fix.js) voice.fix가 오면
//   그 토막이 넣은 그대로일 때만 다듬은 글로 바꾸고(보낸 녹음의 늦은 다듬기는 버린다), 바뀐 낱말을 알림으로 보이며 되돌리기 단추 하나로 그 녹음의 다듬기를 되돌린다. 사람이 고친 토막은 덮지 않는다.
//   마이크 단추로 멈춘 뒤 늦게 온 다듬기도 그 녹음 id로 받는다(SEG_KEEP_MS). 받는 세션(context())을 voice.start에 실어 문맥으로 쓰게 한다
// - 녹음 중 바로 보내기(PC의 내 대화 칸과 명령줄, onSend를 준 입력칸): 마이크를 누르면 그 입력칸에 초점을 준다(키보드로 켰으면 단추에 남고, 손가락 화면은 키보드가 뜨지 않게 그대로).
//   그 뒤 초점이 글 칸·터미널·대화상자·메뉴가 아닌 곳으로 가도 Enter·Ctrl+Enter는 녹음 중인 칸을 보낸다(lib/voice-text.js enterFree). 보낼 때는 마지막 확정 글만 기다리고 다듬기는 기다리지 않는다.
//   마이크가 아직 열리지 않았으면 녹음을 그만두고 이미 친 글을 보낸다. 열려서 소리를 받기 시작했으면(앞 녹음의 끝이나 시작 응답을 기다리는 중) 받은 말까지 받아 적은 뒤 보낸다(endSoon). 앞 녹음이 마지막 글을 받는 중이면 새 녹음은 그 끝을 기다렸다 시작한다(한 창에 녹음 하나: 앞 글이 잘리지 않게)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.js';
import { toast, dismissToast, getState, pendingFor } from './store.js';
import { useT, t as tNow } from './lib/i18n.js';
import { Icon } from './lib/icons.jsx';
import { voiceStart, voiceApply, voiceEdit, liveRange, shiftPos, toPcm16, voiceErrorKey, pillWanted, voiceElapsed, stopOnHide, enterFree } from './lib/voice-text.js';
import { sendKey } from './lib/draft-send.js';
import { shiftSpans, editSpans, addSeg, applyFix, undoFixes, pruneSpans, regAfterFix, fixPairs, fixSummary, SEG_KEEP_MS } from './lib/voice-fix.js';

const ERROR_SHOW_MS = 4000;
const PRE_BUFFER_MAX = 80; // 시작 응답 전 소리 토막(약 7초: ENDING_WAIT_MS와 시작 응답까지)
const PILL_CHECK_MS = 500; // P176: 마이크 단추가 보이는지 다시 보는 간격(알약의 지난 시간도 이때 바뀐다)
const INFO_ENDS = new Set(['limit', 'silence']); // P176: 저절로 멈춘 것은 오류가 아니라 알림
const OK_ENDS = new Set(['done', 'limit', 'silence']); // 마지막 확정 글까지 받은 끝
export const VOICE_FINISH_MS = 90 * 1000; // 멈춘 뒤 마지막 확정을 기다리는 안전 상한(백엔드가 먼저 끝낸다: 준비된 엔진 30초, 불러오는 중 5분)
const WARM_EVERY_MS = 60 * 1000;
const ENDING_WAIT_MS = 3000; // 앞 녹음의 끝을 기다리는 상한(그동안의 소리는 PRE_BUFFER_MAX만큼 쥔다)
let ending = null; // 마지막 확정 글을 받는 중인 녹음의 끝(Promise)
const markEnding = (done) => { ending = done; done.then(() => { if (ending === done) ending = null; }); };
const isCoarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

// 녹음 중인 입력칸 { send(steer), mic, field }. 창의 키 듣기는 여기 하나이고, 화면(MyTalks.jsx 등)의 키 듣기보다 먼저 걸려 먼저 본다
// 여럿이면 마지막에 켠 것(새 녹음이 시작하다 말면 앞 녹음이 다시 받는다)
const recs = [];
let byKey = false; // 지금 초점을 키보드(Tab, 방향키)로 옮겼는가(그렇게 고른 단추·목록 줄의 Enter는 그것 것)
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { byKey = false; }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' || /^(Arrow|Page|Home$|End$)/.test(e.key)) byKey = true;
    const rec = recs[recs.length - 1], st = getState();
    const k = rec && !e.defaultPrevented ? sendKey(e) : null;
    if (!k || !enterFree(e.target, { mic: rec.mic.current, field: rec.field.current, byKey, modal: !!st.dialog || !!document.querySelector('.mt-modal-bg') || !!(st.pendingInput && pendingFor(st.pendingInput.id)) })) return; // pendingInput: 붙는 중인 터미널에 넣을 키
   
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'send') rec.send(e.ctrlKey || e.metaKey);
  }, true);
}
let lastWarm = 0;
// 단추가 보이면 엔진 모델을 미리 불러오게 한다(설치 안 됐으면 백엔드가 아무것도 안 한다). 1분에 한 번까지
export function warmVoice(now = Date.now()) {
  if (now - lastWarm < WARM_EVERY_MS) return false;
  lastWarm = now;
  api.call('voice.warm', {}).catch(() => { lastWarm = 0; }); // 연결 전이면 다음 기회(연결됨·다시 보임)에 다시
  return true;
}

// 마이크 열기 → { close(), rate }. onPcm(Int16Array)
async function openMic(onPcm) {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
  if (!md || !md.getUserMedia) throw Object.assign(new Error('insecure'), { code: typeof window !== 'undefined' && window.isSecureContext === false ? 'insecure' : 'nomic' });
  let stream;
  try { stream = await md.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { throw Object.assign(new Error(e && e.message || 'mic'), { code: (e && e.name) || 'denied' }); }
  let ctx = null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch {}
    const src = ctx.createMediaStreamSource(stream);
    // ScriptProcessor: 따로 모듈 파일이 없어도 되고 iOS Safari에서도 돈다. 4096 표본(48kHz면 85ms)마다 보낸다
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = (e) => { try { onPcm(toPcm16(e.inputBuffer.getChannelData(0), ctx.sampleRate)); } catch {} };
    src.connect(proc);
    proc.connect(ctx.destination); // Chromium은 출력에 이어야 처리가 돈다(출력은 비어 있어 소리는 나지 않는다)
    let closed = false;
    return {
      rate: ctx.sampleRate,
      close() {
        if (closed) return;
        closed = true;
        try { proc.onaudioprocess = null; proc.disconnect(); src.disconnect(); } catch {}
        for (const tr of stream.getTracks()) try { tr.stop(); } catch {}
        try { ctx.close(); } catch {}
      },
    };
  } catch (e) {
    for (const tr of stream.getTracks()) try { tr.stop(); } catch {}
    if (ctx) try { ctx.close(); } catch {}
    throw e;
  }
}

// 녹음 훅. text·setText: 입력칸 글 상태, taRef: 입력칸. inline: 미확정 글을 입력칸 안에 넣는가
// → { state, live(흐린 범위, inline), interim(흐린 글, inline 아님), active, since(녹음 시작 때), toggle, stop(ms, 까닭), finish(ms), current()(들은 글을 넣은 지금 글) }
// context: () => { sessionId } | { names } | null(받는 세션: 다듬기 문맥)
// onSend: (steer) => 이 입력칸을 보낸다. 주면(PC) 마이크를 누를 때 초점을 주고, 초점이 빠져도 Enter를 받는다
export function useVoice({ text, setText: setNow, taRef, inline = true, context = null, onSend = null }) {
  const [state, setState] = useState('idle'); // idle | connecting | listening | stopping | error
  const [errKey, setErrKey] = useState(null);
  const [live, setLive] = useState(null);
  const [interim, setInterim] = useState('');
  const [since, setSince] = useState(0); // P176
  const [loading, setLoading] = useState(false); // 엔진이 모델을 불러오는 중(녹음은 이미 받는다)
  const r = useRef({ reg: null, known: text, id: null, mic: null, pre: [], waiters: [], caret: null, gen: 0, endTimer: null, interim: '', sending: false, endSoon: false, spans: [], spanKnown: text, endedAt: {}, pairs: {}, toastId: null });
  const ctxRef = useRef(context);
  ctxRef.current = context;
  const sendRef = useRef(onSend), micRef = useRef(null);
  sendRef.current = onSend;
  const setRef = useRef(setNow), setText = useCallback((x) => setRef.current(x), []); // 부르는 쪽이 그릴 때마다 새 함수를 줘도 녹음이 끊기지 않게(아래 듣기 effect가 다시 걸리면 녹음을 멈춘다)
  setRef.current = setNow;
  const textRef = useRef(text);
  textRef.current = text;
  const stateRef = useRef(state);
  stateRef.current = state;

  // 손으로 고친 글: 자리를 옮긴다. 들은 글을 넣은 뒤에는 커서를 되돌린다
  useLayoutEffect(() => {
    const v = r.current;
    if (v.spanKnown !== text) { v.spans = editSpans(v.spans, v.spanKnown, text); v.spanKnown = text; } // 다듬기 자리도 따라간다
    if (v.reg && v.known !== text) {
      v.reg = voiceEdit(v.known, text, v.reg);
      if (inline) setLive(liveRange(v.reg));
    }
    v.known = text;
    if (v.caret) {
      const el = taRef.current, c = v.caret;
      v.caret = null;
      if (el && document.activeElement === el) try { el.setSelectionRange(c[0], c[1]); } catch {}
    }
  }, [text, inline, taRef]);

  const apply = useCallback((msg) => {
    const v = r.current;
    if (!v.reg) return;
    let base = textRef.current;
    if (v.known !== base) { v.reg = voiceEdit(v.known, base, v.reg); v.known = base; }
    const m = inline ? msg : { final: msg.final, interim: '' };
    if (!inline) { v.interim = msg.interim || ''; setInterim(v.interim); }
    if (!m.final && !inline) return;
    if (v.spanKnown !== base) { v.spans = editSpans(v.spans, v.spanKnown, base); v.spanKnown = base; }
    const prevFin = v.reg.fin;
    const out = voiceApply(base, v.reg, m);
    v.reg = out.reg;
    if (out.text === base) { if (inline) setLive(liveRange(v.reg)); return; }
    v.spans = shiftSpans(v.spans, out.at, out.removed, out.added, out.text.slice(out.at, out.at + out.added));
    if (m.final && msg.seq && v.id) v.spans = addSeg(v.spans, { id: v.id, seq: msg.seq, a: out.at, text: out.text.slice(out.at, out.at + out.reg.fin - prevFin) });
    v.spanKnown = out.text;
    const el = taRef.current;
    if (el && document.activeElement === el) v.caret = [shiftPos(el.selectionStart, out.at, out.removed, out.added), shiftPos(el.selectionEnd, out.at, out.removed, out.added)];
    v.known = out.text; textRef.current = out.text;
    setText(out.text);
    if (inline) setLive(liveRange(v.reg));
  }, [inline, setText, taRef]);

  // 끝(멈춤 완료, 오류, 끊김). 남은 미확정 글은 보통 글로 둔다
  const finalize = useCallback((reason, error) => {
    const v = r.current;
    if (v.mic) { v.mic.close(); v.mic = null; }
    clearTimeout(v.endTimer); v.endTimer = null;
    if (!inline && v.reg && v.interim) {
      // 휴대폰: 확정 안 된 채 끝난 글도 입력칸에 넣는다(지우지 않는다)
      const base = textRef.current;
      const reg = v.known !== base ? voiceEdit(v.known, base, v.reg) : v.reg;
      const out = voiceApply(base, reg, { final: v.interim });
      if (out.text !== base) { v.spans = editSpans(v.spans, base, out.text); v.spanKnown = out.text; textRef.current = out.text; v.known = out.text; setText(out.text); }
    }
    v.interim = ''; setInterim('');
    v.reg = null; // 명령줄은 미확정 글이 이미 입력칸에 있다(voiceDone: 보통 글로 남는다)
    const ok = OK_ENDS.has(reason);
    const sending = v.sending; v.sending = false; v.endSoon = false;
    if (v.id && !(sending && ok)) v.endedAt[v.id] = Date.now(); // 늦게 오는 다듬기를 이 녹음 id로 받는다(SEG_KEEP_MS). 보내는 글은 받지 않는다
    v.id = null; v.pre = []; v.gen++;
    setLive(null);
    setLoading(false);
    const waiters = v.waiters; v.waiters = [];
    for (const w of waiters) w({ ok, reason, ...(error ? { error } : {}), ...(reason === 'cancel' ? { cancelled: true } : {}) });
    const bad = reason && !['done', 'cancel'].includes(reason);
    if (bad) {
      const key = voiceErrorKey(reason === 'error' ? error || 'error' : reason);
      setErrKey(key); setState('error');
      // 보내려던 글: 마지막 글을 못 받았으면 보내지 않고 입력칸에 둔다고 알린다
      toast(sending && !ok ? tNow('voice.notSent', { why: tNow(key) }) : tNow(key), INFO_ENDS.has(reason) ? 'info' : 'error');
      setTimeout(() => setState((s) => (s === 'error' ? 'idle' : s)), ERROR_SHOW_MS);
    } else {
      if (sending && reason === 'cancel') toast(tNow('voice.waitCancelled'), 'info');
      setState('idle');
    }
  }, [inline, setText]);

  const start = useCallback(async () => {
    const v = r.current;
    if (stateRef.current === 'connecting' || stateRef.current === 'listening' || stateRef.current === 'stopping') return;
    const gen = ++v.gen;
    const el = taRef.current, had = !!el && document.activeElement === el;
    if (el && !had && sendRef.current && !isCoarse() && document.activeElement !== micRef.current) { el.focus({ preventScroll: true }); try { el.setSelectionRange(el.value.length, el.value.length); } catch {} }
    const base = textRef.current; // 초점을 받으며 붙은 명령줄 시선 태그는 다음 그리기에 온다: 아래 voiceEdit이 자리를 맞춘다
    const caret = had ? el.selectionEnd : base.length; // 초점이 없었으면 글 끝
    setErrKey(null); setState('connecting'); setSince(Date.now());
    v.pre = []; v.endSoon = false;
    const onPcm = (pcm) => {
      if (gen !== r.current.gen) return;
      if (r.current.id) api.sendBinary(pcm.buffer);
      else if (r.current.pre.length < PRE_BUFFER_MAX) r.current.pre.push(pcm);
    };
    try {
      const mic = await openMic(onPcm);
      if (gen !== v.gen) { mic.close(); return; }
      v.mic = mic;
      if (ending) { await Promise.race([ending, new Promise((res) => setTimeout(res, ENDING_WAIT_MS))]); if (gen !== v.gen) return; }
      let ctx = null; try { ctx = ctxRef.current ? ctxRef.current() : null; } catch {}
      const res = await api.call('voice.start', ctx ? { context: ctx } : {});
      if (gen !== v.gen) { api.call('voice.stop', { id: res.id }).catch(() => {}); return; }
      setLoading(res && res.phase === 'loading');
      v.reg = voiceEdit(base, textRef.current, voiceStart(base, caret)); // 기다리는 사이 친 글이 있으면 자리를 맞춘다
      v.known = textRef.current;
      v.id = res.id;
      for (const pcm of v.pre) api.sendBinary(pcm.buffer);
      v.pre = [];
      if (v.endSoon) { v.endSoon = false; markEnding(new Promise((done) => v.waiters.push(done))); api.call('voice.stop', { id: v.id, reason: 'send' }).catch(() => {}); return; } // 여는 사이 보내기를 눌렀다: 받아 둔 말까지만 받아 적는다
      setState('listening');
    } catch (e) {
      if (gen !== v.gen) return;
      finalize(e && e.code === 'disconnected' ? 'disconnected' : 'error', e && e.code);
    }
  }, [taRef, finalize]);

  // 멈춤: 소리를 끊고 남은 확정 글을 기다린다(voice.end) → { ok, reason, cancelled? }. 안전 상한(waitMs)이 지나면 timeout(실패)으로 끝.
  // why: 멈춘 까닭(P176, 판 기록에 남는다)
  const stop = useCallback((waitMs = VOICE_FINISH_MS, why = 'user') => {
    const v = r.current;
    const st = stateRef.current === 'connecting' && v.id ? 'listening' : stateRef.current; // 막 시작돼 화면이 아직 안 바뀐 틈
    if (why === 'send') { if (st === 'stopping' && !v.sending) api.call('voice.stop', { id: v.id, reason: why }).catch(() => {}); v.sending = true; } // 이미 멈추던 녹음이면 보내기로 바꿨다고 알린다
    if (st === 'connecting' && why === 'send' && v.pre.length) { v.endSoon = true; setState('stopping'); if (v.mic) { v.mic.close(); v.mic = null; } } // 이미 받은 말이 있다: start가 시작 응답을 받으면 곧 멈추고 보낸다
    else if (st === 'connecting') { v.gen++; v.sending = false; finalize('cancel'); return Promise.resolve(why === 'send' ? { ok: true, reason: 'idle' } : { ok: false, reason: 'cancel', cancelled: true }); } // 보내기면 이미 친 글을 보낸다
    if (!v.endSoon && st !== 'listening' && st !== 'stopping') return Promise.resolve({ ok: true, reason: 'idle' });
    const done = new Promise((res) => v.waiters.push(res));
    if (st === 'listening') {
      markEnding(done);
      setState('stopping');
      if (v.mic) { v.mic.close(); v.mic = null; }
      const id = v.id;
      api.call('voice.stop', { id, reason: why }).catch(() => {});
    }
    clearTimeout(v.endTimer);
    v.endTimer = setTimeout(() => { r.current.gen++; finalize('error', 'timeout'); }, waitMs);
    return done;
  }, [finalize]);

  // 마지막 확정 기다림을 그만둔다(받은 글은 입력칸에 그대로, 보내려던 것은 보내지 않는다)
  const cancelWait = useCallback(() => {
    if (stateRef.current !== 'stopping') return;
    r.current.gen++;
    finalize('cancel');
  }, [finalize]);

  // 보내기 전: 녹음을 끝내고 마지막 확정 글을 받는다 → { ok }. ok가 아니면 부르는 쪽은 보내지 않는다(초안은 입력칸에 남는다)
  const finish = useCallback((ms = VOICE_FINISH_MS) => stop(ms, 'send'), [stop]);

  const toggle = useCallback(() => {
    const st = stateRef.current;
    if (st === 'listening' || st === 'connecting') stop(VOICE_FINISH_MS, 'user');
    else if (st === 'stopping') cancelWait();
    else start();
  }, [start, stop, cancelWait]);

  // 되돌리기: 그 녹음의 다듬은 낱말 중 아직 그대로인 것을 원문으로
  const undoFix = useCallback((id) => {
    const v = r.current;
    const base = textRef.current;
    if (v.spanKnown !== base) { v.spans = editSpans(v.spans, v.spanKnown, base); v.spanKnown = base; }
    const u = undoFixes(base, v.spans, (x) => x.id === id);
    v.spans = u.spans;
    if (!u.undone) { toast(tNow('voice.fixUndoGone'), 'info'); return; }
    if (v.id === id && v.reg) for (const e of u.edits) v.reg = regAfterFix(v.reg, e.at, e.removed, e.added);
    delete v.pairs[id];
    v.spanKnown = u.text; v.known = u.text; textRef.current = u.text;
    setText(u.text);
    if (inline) setLive(liveRange(v.reg));
  }, [inline, setText]);

  // 다듬기 받기: 이 녹음(또는 막 끝난 녹음)의 그대로인 토막만 바꾼다
  const onFix = useCallback((d) => {
    const v = r.current;
    if (!d || !d.id) return;
    const now = Date.now();
    const live = d.id === v.id;
    if (!live && !(v.endedAt[d.id] && now - v.endedAt[d.id] < SEG_KEEP_MS)) return;
    v.spans = pruneSpans(v.spans, { now, liveId: v.id, endedAt: v.endedAt });
    const base = textRef.current;
    if (v.spanKnown !== base) { v.spans = editSpans(v.spans, v.spanKnown, base); v.spanKnown = base; }
    if (live && v.reg && v.known !== base) { v.reg = voiceEdit(v.known, base, v.reg); v.known = base; }
    const out = applyFix(base, v.spans, d, now);
    if (!out) return; // 사람이 고친 토막·모르는 토막
    v.spans = out.spans;
    if (live && v.reg) v.reg = regAfterFix(v.reg, out.at, out.removed, out.added);
    const el = taRef.current;
    if (el && document.activeElement === el) v.caret = [shiftPos(el.selectionStart, out.at, out.removed, out.added), shiftPos(el.selectionEnd, out.at, out.removed, out.added)];
    v.spanKnown = out.text; v.known = out.text; textRef.current = out.text;
    setText(out.text);
    if (inline && live) setLive(liveRange(v.reg));
    // 알림: 이 녹음에서 바뀐 낱말을 모아 한 줄, 되돌리기 하나(앞 알림은 바꿔 낀다)
    v.pairs[d.id] = [...(v.pairs[d.id] || []), ...fixPairs(d.from, d.to)];
    if (v.toastId) dismissToast(v.toastId);
    const id = d.id;
    v.toastId = toast(tNow('voice.fixed', { list: fixSummary(v.pairs[id]) }), 'info', { action: { label: tNow('voice.fixUndo'), run: () => undoFix(id) } });
  }, [inline, setText, taRef, undoFix]);

  useEffect(() => {
    const offFix = api.on('voice.fix', onFix);
    return () => { offFix(); };
  }, [onFix]);

  useEffect(() => {
    const offText = api.on('voice.text', (d) => { if (d && d.id && d.id === r.current.id) apply(d); });
    const offEnd = api.on('voice.end', (d) => { if (d && d.id && d.id === r.current.id) finalize(d.reason, d.error); });
    const offState = api.on('voice.state', (d) => { if (d && d.id && d.id === r.current.id) setLoading(d.phase === 'loading'); });
    const offClose = api.on('$close', () => { const st = stateRef.current; if (st === 'listening' || st === 'stopping' || st === 'connecting') { r.current.gen++; finalize('disconnected'); } });
    // 창이 숨으면(최소화·트레이·다른 화면) 멈추고 알린다(P176: 알림은 돌아왔을 때도 잠시 남는다)
    const onHide = (vis) => {
      if (!stopOnHide(vis, stateRef.current)) return;
      stop(VOICE_FINISH_MS, 'hidden');
      toast(tNow('voice.hidden'), 'info');
    };
    const onVis = () => onHide(document.visibilityState);
    document.addEventListener('visibilitychange', onVis);
    const offWin = typeof window !== 'undefined' && window.mt && window.mt.onWindowHidden ? window.mt.onWindowHidden(() => onHide('hidden')) : () => {}; // 창(Electron) 최소화·트레이
    return () => {
      offText(); offEnd(); offState(); offClose(); offWin();
      document.removeEventListener('visibilitychange', onVis);
      const v = r.current;
      if (v.id) api.call('voice.stop', { id: v.id, reason: 'unmount' }).catch(() => {}); // 입력칸이 화면에서 사라짐(휴대폰 화면 바꿈 등)
      if (v.mic) v.mic.close();
      v.mic = null; v.id = null; v.gen++;
      clearTimeout(v.endTimer);
      if (v.sending) { v.sending = false; toast(tNow('voice.notSent', { why: tNow('voice.failed') }), 'error'); } // 마지막 글을 받기 전에 입력칸이 사라졌다
      for (const w of v.waiters.splice(0)) w({ ok: false, reason: 'unmount' });
    };
  }, [apply, finalize, stop]);

  const active = state === 'connecting' || state === 'listening' || state === 'stopping';
  useLayoutEffect(() => {
    if (!active || !sendRef.current) return undefined;
    const me = { send: (steer) => sendRef.current && sendRef.current(steer), mic: micRef, field: taRef };
    recs.push(me);
    return () => { const i = recs.indexOf(me); if (i >= 0) recs.splice(i, 1); };
  }, [active, taRef]);
  return { state, errKey, live, interim, active, since, loading, micRef, toggle, stop, finish, cancelWait, current: () => textRef.current };
}

// P176: 마이크 단추가 지금 사람에게 보이는가(숨은 바·가린 덮개·화면 밖이면 아니다)
function buttonVisible(el) {
  if (!el || !el.isConnected || typeof document === 'undefined') return false;
  const rect = el.getBoundingClientRect();
  const view = { w: window.innerWidth, h: window.innerHeight };
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  let hit = false;
  try { const at = document.elementFromPoint(cx, cy); hit = !!(at && (at === el || el.contains(at))); } catch {}
  const hidden = !!el.closest('[data-hidden="1"]') || document.visibilityState === 'hidden';
  return !pillWanted({ active: true, rect, view, hit, hidden });
}

// P176: 녹음 중 단추가 안 보이는가(PILL_CHECK_MS마다 다시 본다) → { away, now }
function useAway(ref, active) {
  const [s, set] = useState({ away: false, now: Date.now() });
  useEffect(() => {
    if (!active) { set((x) => (x.away ? { away: false, now: Date.now() } : x)); return undefined; }
    const check = () => set({ away: !buttonVisible(ref.current), now: Date.now() });
    const first = requestAnimationFrame(check);
    const id = setInterval(check, PILL_CHECK_MS);
    return () => { cancelAnimationFrame(first); clearInterval(id); };
  }, [ref, active]);
  return s;
}

// P176: 화면 위 녹음 알약. 빨간 점·지난 시간, 누르면 멈춘다. 어떤 덮개보다 위에 그린다(body에 붙인다)
export function VoicePill({ voice, now }) {
  const t = useT();
  const st = voice.state;
  const label = voiceLabel(t, voice);
  const time = voiceElapsed((now || Date.now()) - (voice.since || Date.now()));
  return createPortal(
    <button type="button" className="mt-voice-pill" data-role="voice-pill" data-state={st} title={st === 'stopping' ? t('voice.cancelWait') : t('voice.pillStop')} aria-label={`${label} ${time}. ${st === 'stopping' ? t('voice.cancelWait') : t('voice.pillStop')}`}
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (st === 'stopping') voice.cancelWait(); else voice.stop(VOICE_FINISH_MS, 'user'); }}>
      <span className="mt-voice-pill-dot" aria-hidden="true" />
      <span className="mt-voice-pill-label">{label}</span>
      <span className="mt-voice-pill-time">{time}</span>
      <span className="mt-voice-pill-stop">{st === 'stopping' ? t('voice.cancelWaitShort') : t('voice.pillStopShort')}</span>
    </button>,
    document.body,
  );
}

// 마이크 단추. 듣는 중은 빨간 점(움직임 없음), 오류는 짧게 표시한다. P176: 녹음 중 단추가 안 보이면 위에 알약
export function VoiceButton({ voice, className = '' }) {
  const t = useT();
  const st = voice.state;
  const btnRef = voice.micRef;
  const away = useAway(btnRef, voice.active);
  useEffect(() => { // 단추가 보이면 엔진을 미리 불러오게 한다(냉시작 줄이기). 창이 다시 보일 때도
    warmVoice();
    const onVis = () => { if (document.visibilityState === 'visible') warmVoice(); };
    document.addEventListener('visibilitychange', onVis);
    const offConn = api.on('$conn', (c) => { if (c && c.phase === 'open') warmVoice(); }); // 연결이 열리거나 다시 붙으면
    return () => { document.removeEventListener('visibilitychange', onVis); if (typeof offConn === 'function') offConn(); };
  }, []);
  const title = st === 'listening' ? (voice.loading ? t('voice.loading') : t('voice.stop')) : st === 'connecting' ? t('voice.connecting') : st === 'stopping' ? t('voice.stoppingCancel') : st === 'error' && voice.errKey ? t(voice.errKey) : t('voice.start');
  return (
    <>
    <button ref={btnRef} type="button" className={`mt-voice-btn ${className}`} data-action="voice" data-state={st} data-loading={voice.loading ? '1' : undefined} aria-pressed={voice.active} aria-label={title} title={title}
      onPointerDown={(e) => e.preventDefault() /* 입력칸 초점과 커서를 그대로 둔다 */} onMouseDown={(e) => e.preventDefault()} onClick={voice.toggle}>
      <Icon name="mic" />
      {(st === 'listening' || st === 'stopping') && <span className="mt-voice-dot" aria-hidden="true" />}
    </button>
    {voice.active && away.away && <VoicePill voice={voice} now={away.now} />}
    </>
  );
}

// 휴대폰과 내 대화: 입력칸 위의 흐린 미확정 글 한 줄. sending: 녹음 중에 누른 보내기가 아직 나가는 중(내 대화)
export function VoiceInterim({ voice, sending = false }) {
  const t = useT();
  if (sending) return <div className="mt-voice-live sending" data-role="voice-live" data-state="sending" role="status"><b>{t('read.pend.go')}</b>{voice.interim ? ` ${voice.interim}` : ''}</div>;
  if (!voice.active) return null;
  return <div className="mt-voice-live" data-role="voice-live" data-state={voice.state} data-loading={voice.loading ? '1' : undefined}>{voice.interim || voiceLabel(t, voice)}</div>;
}

// 지금 상태 글: 마이크 여는 중 / 모델 준비 중(녹음은 받는 중) / 듣는 중 / 마지막 글 받는 중
export function voiceLabel(t, voice) {
  const st = voice.state;
  if (st === 'connecting') return t('voice.connecting');
  if (st === 'stopping') return voice.loading ? t('voice.stoppingLoading') : t('voice.stopping');
  return voice.loading ? t('voice.loading') : t('voice.listening');
}
