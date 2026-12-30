// "내 대화"의 칸에서 묻는 것: 열린 결정·확인 카드(고르거나 직접 쓰면 바로 답이 간다)와 오류. PC(MyTalks.jsx)와 휴대폰(MobileTalks.jsx)이 같이 쓴다.
// 터미널 질문은 휴대폰만 여기 상자(AskShell)에 담는다(MobileTalks.jsx TermAsk. PC는 읽기 화면의 노란 줄). acts: 판에 보내는 길 { answer(id, 글), check(id, 됐나), ignore(id), send(세션, 글) }
import { useRef, useState } from 'react';
import { toast } from './store.js';
import { choicesOf, heldToast } from './lib/decisions.js';
import { cardKey } from './lib/ask-box.js';
import { sendKey } from './lib/draft-send.js';
import { useShapeGuard } from './lib/use-shape-guard.js';
import { draftOf, saveDraft, useFold, setFold } from './talk-store.js';
import { markInteracted } from './touch.js';
import { useT, errText } from './lib/i18n.js';
import './talk-common.css';

const keep = (e) => e.preventDefault(); // 단추를 눌러도 글 칸의 초점(휴대폰 키보드)이 그대로다: 초점이 빠지면 상자 높이가 바뀌어 누른 것이 달아난다
// 접는 상자. 머리를 누르면 한 줄(line)로 접히고 다시 누르면 열린다. 접어도 질문은 그대로 열려 있다(상태와 내 차례 수는 그대로).
// 상자는 아래에 붙어 있어 열리면 접힌 줄이 있던 자리에 보기나 "무시"가 온다: 막 접고 펼친 뒤의 누름은 받지 않는다(use-shape-guard.js)
export function AskShell({ id, why, card, head, line, children }) {
  const t = useT(), shut = useFold(id), { settling, ...guard } = useShapeGuard(shut);
  const flip = (e) => { const g = getSelection(); if (e.type === 'click' && String(g || '') && e.currentTarget.contains(g.anchorNode)) return; setFold(id, !shut); }; // 질문의 글을 긁는 중이면 접지 않는다
  return (
    <div className={`mt-tk-ask q${shut ? ' shut' : ''}`} data-role="talk-ask" data-why={why} data-card={card} data-fold={shut ? '1' : '0'} data-settling={settling ? '1' : undefined} {...guard}>
      <div className="hd" role="button" tabIndex={0} data-action="talk-fold" aria-expanded={!shut} title={t(shut ? 'talks.askOpen' : 'talks.askFold')} onPointerDown={(e) => { if (e.pointerType !== 'mouse') e.preventDefault(); }} /* 손가락: 초점이 먼저 빠지면 상자가 움직여 누름이 빗나간다(keep과 같다). 마우스는 질문의 글을 긁을 수 있게 둔다 */ onClick={flip} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(e); } }}>
        <b data-role="talk-question">{shut ? line || head : head}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d={shut ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} /></svg>
      </div>
      {shut ? null : children}
    </div>
  );
}
// 직접 쓰는 답: 상자가 열려 있으면 늘 있다. send(글) → 갔는가. 쓰던 글은 질문마다 남고(접기, 옆으로 밀기, 다시 읽기, 실패) 갔을 때만 지운다
export function AskReply({ id, send, busy }) {
  const t = useT(), box = useRef(null), [text, setText] = useState(() => draftOf(id));
  const put = (x) => { setText(x); saveDraft(id, x); };
  const go = async (e) => { e.preventDefault(); const x = box.current.value.trim(); if (x && !busy && await send(x)) put(''); };
  return (
    <form className="re" data-role="talk-reply" onSubmit={go}>
      <input ref={box} value={text} readOnly={busy} placeholder={t('decisions.placeholder')} aria-label={t('decisions.placeholder')} enterKeyHint="send" autoCapitalize="off" autoComplete="off" data-field="talk-reply-text" onChange={(e) => put(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && sendKey(e.nativeEvent) !== 'send') e.preventDefault(); }} /* 한글 조합을 끝내는 Enter와 누르고 있는 Enter는 보내지 않는다 */ />
      <button type="submit" data-action="talk-reply-send" disabled={busy || !text.trim()} onPointerDown={keep}>{t('phone.send')}</button>
    </form>
  );
}

// 오류로 멈춘 세션에 열린 카드도 있으면 둘 다 보인다: 칸에서 친 글은 카드를 닫으므로 카드가 가려져 있으면 안 된다
export function AskBox({ s, st, card, more, acts, onSent }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (st.k !== 'turn' || st.why === 'ask') return null;
  const run = async (fn, sends) => { // → 갔는가
    if (busy) return false; setBusy(true); markInteracted(s.sessionId); let ok = false;
    try { const r = await fn(); ok = true; if (r && r.held) toast(t(heldToast(r.when), { name: s.name, n: r.waiting || 1 })); if (sends) onSent(); } catch (e) { toast(t('decisions.fail', { error: errText(e) }), 'error'); }
    setBusy(false); return ok;
  };
  const error = st.why === 'error' ? (
    <div className="mt-tk-ask" data-role="talk-ask" data-why="error"><b>{t('talks.errorAsk')}</b>
      <div className="op"><button type="button" data-action="talk-go-on" disabled={busy} onClick={() => run(() => acts.send(s.sessionId, t('talks.goOnText')), true)}>{t('talks.goOn')}</button></div></div>
  ) : null;
  if (!card) return error;
  const word = (c) => c.text || t({ ok: 'userTasks.ok', fail: 'userTasks.fail', did: 'userTasks.did' }[c.act]);
  const pick = (c) => (c.act === 'answer' ? acts.answer(card.id, c.value) : acts.check(card.id, c.act === 'ok'));
  const opts = choicesOf(card), key = cardKey(card);
  return (<>{error}
    <AskShell id={key} why="card" card={card.id} head={card.question}>
      {card.why || opts.length ? <div className="mid">{card.why ? <span className="y">{card.why}</span> : null}
        {opts.length ? <div className="op">{opts.map((c) => <button key={c.key} type="button" data-action="talk-option" data-option={c.value || c.act} disabled={busy} onPointerDown={keep} onClick={() => run(() => pick(c), true)}>{word(c)}{c.rec ? <i>{t('userTasks.rec')}</i> : null}</button>)}</div> : null}</div> : null}
      <AskReply id={key} busy={busy} send={(x) => run(() => acts.answer(card.id, x), true)} />
      <div className="ft"><span>{t(card.auto ? 'talks.byBoard' : 'talks.bySession')}{more > 0 ? ` · ${t('talks.moreCards', { n: more })}` : ''}</span><button type="button" data-action="talk-ignore" title={t('decisions.ignoreTitle')} disabled={busy} onPointerDown={keep} onClick={() => run(() => acts.ignore(card.id), false)}>{t('decisions.ignore')}</button></div>
    </AskShell>
  </>);
}
