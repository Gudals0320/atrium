// P363: SDK 세션(claude -p, 터미널 없음)의 가까이 얼굴. 대화 보기 아래 입력칸·멈추기·프로세스 상태 줄.
// 보내기는 판의 session.send(대기열, 스티어링을 고르면 지금 턴에)라 명령줄·휴대폰 보내기와 같은 길이다
// P367: 사람은 SDK 세션에 거의 쓰지 않고 워커가 무엇을 하는지 본다. 대화와 지금 하는 일은 읽기 화면(ReadView.jsx)과 같은 조각으로 그린다.
//   거절된 도구 호출·오류·과금 오류는 눈에 띄게, 토큰·금액(추정)은 입력 칸 아래 흐린 한 줄. 축소 단계는 지금 하는 일 한 줄(SdkNow)만
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { sdkDraft } from './lib/auth-relay.js';
import { sendKey, newDraftGate, noteEdit, enterSend, sendMark, leaveSend } from './lib/draft-send.js'; // 감사 창 03
import { ReadView } from './ReadView.jsx';
import { groupLine, inputHead, resultHead, nowOf, elapsed, tok, money, usageParts } from './lib/sdk-face.js';

export function SdkInput({ s, compact = false }) {
  const t = useT();
  const [val, setVal] = useState('');
  const [steer, setSteer] = useState(false);
  const [busy, setBusy] = useState(false);
  const gate = useRef(null); if (!gate.current) gate.current = newDraftGate();
  // 감사(창 03): 응답을 기다리는 사이 고친 글은 성공 처리가 지우지 않는다(lib/draft-send.js)
  const send = async () => {
    const text = sdkDraft(val);
    if (!text || !enterSend(gate.current)) return;
    const mark = sendMark(gate.current);
    let ok = false;
    setBusy(true);
    try { await api.call('session.send', { target: [s.address || s.name], text, ...(steer && s.state === 'working' && !s.rest ? { steer: true } : {}), source: 'bar' }); ok = true; }
    catch (e) { toast(t('sdkSession.sendFailed', { error: errText(e) }), 'error'); }
    finally { setBusy(false); if (leaveSend(gate.current, mark, ok)) setVal(''); }
  };
  const stop = async () => { try { await api.call('session.sdkStop', { session: s.sessionId }); } catch (e) { toast(errText(e), 'error'); } };
  const alive = !!(s.sdk && s.sdk.alive);
  return (
    <div className={`mt-sdk-input nodrag${compact ? ' compact' : ''}`} data-role="sdk-input" onMouseDown={(e) => e.stopPropagation()}>
      <textarea className="mt-sdk-text" data-role="sdk-text" rows={compact ? 1 : 2} value={val} placeholder={t('sdkSession.placeholder')} spellCheck={false}
        onChange={(e) => { noteEdit(gate.current); setVal(e.target.value); }} onKeyDown={(e) => { const k = sendKey(e.nativeEvent); if (k) { e.preventDefault(); if (k === 'send') send(); } }} />
      <div className="mt-sdk-bar">
        <span className={`mt-sdk-proc dim${alive ? ' on' : ''}`} data-role="sdk-proc" data-alive={alive ? '1' : '0'}>{alive ? t('sdkSession.alive') : t('sdkSession.idle')}</span>
        {s.state === 'working' && !s.rest && <label className="mt-check" title={t('sdkSession.steerTitle')}><input type="checkbox" data-role="sdk-steer" checked={steer} onChange={(e) => setSteer(e.target.checked)} />{t('sdkSession.steer')}</label>}
        {alive && <button className="mt-btn small" data-action="sdk-stop" title={t('sdkSession.stopTitle')} onClick={stop}>{t('sdkSession.stop')}</button>}
        <button className="mt-btn small primary" data-action="sdk-send" disabled={busy || !sdkDraft(val)} onClick={send}>{t('sdkSession.send')}</button>
      </div>
    </div>
  );
}

// 일하는 중에만 1초마다 다시 그린다(경과 시간)
function useTick(on) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return undefined; const h = setInterval(() => set((x) => x + 1), 1000); return () => clearInterval(h); }, [on]);
  return Date.now();
}

// 지금 하는 일 한 줄(축소 단계도 이것만). 쉬는데 백그라운드 일도 없으면 그리지 않는다
export function SdkNow({ s, className = '' }) {
  const t = useT();
  const x = nowOf(s, t);
  const now = useTick(!!(x && x.since));
  if (!x) return null;
  return (
    <div className={`mt-sdk-now k-${x.kind} ${className}`} data-role="sdk-now" data-kind={x.kind} title={x.text}>
      <span className="mt-sdk-now-dot" aria-hidden="true" /><span className="mt-sdk-now-text">{x.text}</span>{x.since ? <span className="mt-sdk-now-age">{elapsed(now - x.since)}</span> : null}
    </div>
  );
}

// 이번 턴 토큰·금액과 세션 누계(입력 칸 아래 흐린 한 줄). 이번 턴의 갈래별 수는 마우스를 올리면
function SdkUsage({ s }) {
  const t = useT();
  const u = s.sdkFace && s.sdkFace.usage;
  if (!u) return null;
  const last = u.last;
  return (
    <div className="mt-sdk-usage dim" data-role="sdk-usage" title={t('sdkFace.usageTitle')}>
      {last ? <span className="mt-sdk-u-turn">{t('sdkFace.lastTurn')} {usageParts(last).map(([k, v]) => <span key={k} className="mt-sdk-u" data-k={k}>{t(`sdkFace.u.${k}`)} <b>{tok(v)}</b></span>)}<b className="mt-sdk-u-cost" data-role="sdk-turn-cost">{money(last.cost)}</b></span> : null}
      <span className="mt-sdk-u-total" data-role="sdk-total">{t('sdkFace.total', { cost: money(u.total && u.total.cost), n: u.turns || 0 })}</span>
    </div>
  );
}

// 도구 호출 하나(접힘: 이름과 요점, 펼침: 입력·결과 앞부분)
function ToolCall({ c }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const err = c.result && c.result.isError;
  return (
    <div className={`mt-sdk-call${open ? ' open' : ''}${err ? ' err' : ''}`} data-role="sdk-tool" data-tool={c.tool}>
      <button type="button" className="mt-sdk-call-line nodrag" data-action="sdk-tool-toggle" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} title={c.gist}>
        <span className="mt-sdk-caret" aria-hidden="true">{open ? '▾' : '▸'}</span><b>{c.tool}</b>{c.gist ? <span className="mt-sdk-gist">{c.gist}</span> : null}{err ? <span className="mt-sdk-call-err">{t('sdkFace.toolError')}</span> : c.result ? null : <span className="dim">…</span>}
      </button>
      {open ? (
        <div className="mt-sdk-call-detail nodrag nowheel" data-role="sdk-tool-detail" onMouseDown={(e) => e.stopPropagation()}>
          <div className="mt-sdk-k">{t('sdkFace.input')}</div><pre className="mono">{inputHead(c.input)}</pre>
          <div className="mt-sdk-k">{t('sdkFace.result')}</div><pre className={`mono${err ? ' err' : ''}`}>{c.result ? resultHead(c.result) || t('sdkFace.emptyResult') : t('sdkFace.noResult')}</pre>
        </div>
      ) : null}
    </div>
  );
}

// 연속 도구 호출 묶음(하나면 그 호출 줄 그대로)
export function ToolGroup({ g }) { // u480f98: 대화에서 보기(ConvoJump.jsx)도 같은 도구 묶음을 쓴다
  const t = useT();
  const [open, setOpen] = useState(false);
  if (g.calls.length === 1) return <div className="mt-sdk-tools single" data-role="sdk-tools"><ToolCall c={g.calls[0]} /></div>;
  const line = groupLine(g.calls);
  const errs = g.calls.filter((c) => c.result && c.result.isError).length;
  return (
    <div className={`mt-sdk-tools${open ? ' open' : ''}`} data-role="sdk-tools" data-n={g.calls.length}>
      <button type="button" className="mt-sdk-call-line group nodrag" data-action="sdk-tools-toggle" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}>
        <span className="mt-sdk-caret" aria-hidden="true">{open ? '▾' : '▸'}</span><b>{t('sdkFace.tools', { n: g.calls.length })}</b><span className="mt-sdk-gist">{line.head}{line.gists ? ` — ${line.gists}` : ''}</span>{errs ? <span className="mt-sdk-call-err">{t('sdkFace.toolErrors', { n: errs })}</span> : null}
      </button>
      {open ? <div className="mt-sdk-tools-list">{g.calls.map((c) => <ToolCall key={c.id} c={c} />)}</div> : null}
    </div>
  );
}

// 거절된 도구 호출(승인 화면이 없어 -p가 거절하고 일을 이어 간다)·오류·과금 오류
function SdkAlerts({ s }) {
  const t = useT();
  const d = s.sdkFace && s.sdkFace.denied;
  const err = s.state === 'error' && s.error && s.error.message ? s.error : null;
  const billing = err && err.type === 'billing_error';
  return (
    <>
      {d && d.items && d.items.length ? <div className="mt-sdk-denied" data-role="sdk-denied" title={t('sdkFace.deniedTitle')}><b>{t('sdkFace.denied')}</b> {d.items.map((x) => `${x.tool}${x.gist ? `: ${x.gist}` : ''}`).join(' · ')}</div> : null}
      {err ? <div className={`mt-sdk-err${billing ? ' billing' : ''}`} data-role="sdk-error" data-type={err.type || ''}><b>{t(billing ? 'sdkFace.billingError' : 'sdkFace.error')}</b> {String(err.message).slice(0, 300)}</div> : null}
    </>
  );
}

// live: 카드가 가까이 보이는가(Canvas.jsx setReaders). 아니면 대화를 그리지 않는다(입력 칸의 쓰던 글은 남는다)
export function SdkFace({ s, live = true }) {
  const t = useT(); // 오류 글 전체는 아래 SdkAlerts가 보이므로 아래 줄에는 짧게
  return (
    <div className="mt-sdk-face" data-role="sdk-face">
      {live ? <ReadView s={s} className="sdk" error={t('read.error')} /> : <div className="mt-sdk-chat" />}
      <SdkAlerts s={s} />
      <SdkInput s={s} />
      <SdkUsage s={s} />
    </div>
  );
}

// 중간 얼굴: 입력칸 없이
export function SdkMiddle({ s }) {
  return (
    <div className="mt-sdk-face middle" data-role="sdk-face-middle">
      <ReadView s={s} className="sdk" />
      <SdkAlerts s={s} />
    </div>
  );
}
