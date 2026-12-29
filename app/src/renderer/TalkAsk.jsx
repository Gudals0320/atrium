// "내 대화"의 칸에서 묻는 것: 열린 결정·확인 카드(고르면 바로 답이 간다)와 오류. PC(MyTalks.jsx)와 휴대폰(MobileTalks.jsx)이 같이 쓴다.
// 터미널 질문은 여기 없다(PC는 읽기 화면의 노란 줄, 휴대폰은 MobileSession.jsx의 요청 카드). acts: 판에 보내는 길 { answer(id, 글), check(id, 됐나), ignore(id), send(세션, 글) }
import { useState } from 'react';
import { toast } from './store.js';
import { choicesOf, heldToast } from './lib/decisions.js';
import { markInteracted } from './touch.js';
import { useT, errText } from './lib/i18n.js';
import './talk-common.css';

// 오류로 멈춘 세션에 열린 카드도 있으면 둘 다 보인다: 칸에서 친 글은 카드를 닫으므로 카드가 가려져 있으면 안 된다
export function AskBox({ s, st, card, more, acts, onSent }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  if (st.k !== 'turn' || st.why === 'ask') return null;
  const run = (fn, sends) => async () => {
    if (busy) return; setBusy(true); markInteracted(s.sessionId);
    try { const r = await fn(); if (r && r.held) toast(t(heldToast(r.when), { name: s.name, n: r.waiting || 1 })); if (sends) onSent(); } catch (e) { toast(t('decisions.fail', { error: errText(e) }), 'error'); }
    setBusy(false);
  };
  const error = st.why === 'error' ? (
    <div className="mt-tk-ask" data-role="talk-ask" data-why="error"><b>{t('talks.errorAsk')}</b>
      <div className="op"><button type="button" data-action="talk-go-on" disabled={busy} onClick={run(() => acts.send(s.sessionId, t('talks.goOnText')), true)}>{t('talks.goOn')}</button></div></div>
  ) : null;
  if (!card) return error;
  const word = (c) => c.text || t({ ok: 'userTasks.ok', fail: 'userTasks.fail', did: 'userTasks.did' }[c.act]);
  const pick = (c) => (c.act === 'answer' ? acts.answer(card.id, c.value) : acts.check(card.id, c.act === 'ok'));
  return (<>{error}
    <div className="mt-tk-ask" data-role="talk-ask" data-why="card" data-card={card.id}>
      <b data-role="talk-question">{card.question}</b>{card.why ? <span className="y">{card.why}</span> : null}
      <div className="op">{choicesOf(card).map((c) => <button key={c.key} type="button" data-action="talk-option" data-option={c.value || c.act} disabled={busy} onClick={run(() => pick(c), true)}>{word(c)}{c.rec ? <i>{t('userTasks.rec')}</i> : null}</button>)}</div>
      <div className="ft"><span>{t(card.auto ? 'talks.byBoard' : 'talks.bySession')}{more > 0 ? ` · ${t('talks.moreCards', { n: more })}` : ''}</span><button type="button" data-action="talk-ignore" title={t('decisions.ignoreTitle')} disabled={busy} onClick={run(() => acts.ignore(card.id), false)}>{t('decisions.ignore')}</button></div>
    </div>
  </>);
}
