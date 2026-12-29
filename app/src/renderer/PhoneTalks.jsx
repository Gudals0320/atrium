// 옛 휴대폰 화면(Phone.jsx)의 첫 화면. 내 대화(★ 세션)를 카드로, 그 아래에 다른 열린 세션을 줄로 보인다. 누르면 그 세션 화면이 열린다.
// 휴대폰은 보통 mobile 묶음(MobileApp.jsx)으로 열린다. 이 화면은 판 묶음을 읽은 태블릿 창이 휴대폰 폭으로 좁아졌을 때 보인다.
// 차례, 상태의 말, 한 줄은 PC·휴대폰의 내 대화와 같은 함수(lib/my-talks.js, lib/talk-text.js)를 쓴다. 작업 완료인 줄은 내 대화의 카드처럼 라일락으로 칠한다(mobile-talks.css)
import { useEffect, useMemo, useState } from 'react';
import { useStore, wsName } from './store.js';
import { useT } from './lib/i18n.js';
import { shellStateText } from './lib/labels.js';
import { phoneList, toneOf } from './lib/phone.js';
import { talksOf, talkCard, talkState, crewCounts } from './lib/my-talks.js';
import { stateWords, nowLine } from './lib/talk-text.js';
import { PhoneDecisionPill } from './Decisions.jsx';
import './talk-common.css';
import './mobile-talks.css';

function Row({ s, cards, crew, now, t, star = false, onOpen }) {
  const card = talkCard(cards, s.sessionId), st = talkState(s, card, crew.get(s.sessionId)), { word, time } = stateWords(st, now, t);
  const line = nowLine(s, st, card, t), tone = toneOf(s);
  return (
    <button type="button" className={`mt-ph-row${st.k === 'turn' ? ' need' : st.k === 'done' ? ' done' : ''}`} data-role={star ? 'phone-talk' : 'phone-row'} data-session={s.sessionId} data-state={st.k} onClick={() => onOpen(s.sessionId)}>
      {['done', 'crew', 'bg', 'limit', 'sched'].includes(st.k) ? <i className={`mt-tk-dot ${st.k}`} /> : <i className="mt-ph-dot" data-tone={tone === 'review' ? 'ready' : tone} />}
      <span className="mt-ph-row-main">
        <span className="mt-ph-row-top"><span className="mt-ph-name">{s.name}</span>{s.workspaceKey ? <span className="mt-ph-repo">{wsName(s.workspaceKey)}</span> : null}<span className="mt-ph-when">{s.kind === 'shell' ? shellStateText(s) : [word, time].filter(Boolean).join(' ')}</span></span>
        {star && s.told ? <span className="mt-ph-line"><span className="mt-ph-lead">{t('talks.told')}</span><span className="mt-ph-text">{s.told.text}</span></span> : null}
        {line ? <span className="mt-ph-line" data-kind={st.k === 'turn' ? (st.why === 'error' ? 'error' : 'ask') : undefined}><span className="mt-ph-text">{line}</span></span> : null}
      </span>
    </button>
  );
}

export function PhoneTalks({ onOpen, head, tip }) {
  const t = useT();
  const sessions = useStore((st) => st.sessions), cards = useStore((st) => st.decisions), workspaces = useStore((st) => st.workspaces), groups = useStore((st) => st.groups);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(h); }, []);
  const talks = useMemo(() => talksOf(sessions.values(), { workspaces, groups }), [sessions, workspaces, groups]);
  const rest = useMemo(() => { const v = phoneList([...sessions.values()].filter((s) => !s.channel), workspaces); return [...v.needs, ...v.working, ...v.groups.flatMap((g) => g.sessions)]; }, [sessions, workspaces]);
  const crew = useMemo(() => crewCounts(sessions.values()), [sessions]);
  const row = (s, star) => <Row key={s.sessionId} s={s} cards={cards} crew={crew} now={now} t={t} star={star} onOpen={onOpen} />;
  return (
    <div className="mt-ph-list" data-role="phone-talks">
      <div className="mt-ph-head">{head}</div>
      {tip}
      <div className="mt-ph-scroll">
        <PhoneDecisionPill onOpen={onOpen} />
        <section className="mt-ph-sec"><h4>{t('talks.title')}</h4>{talks.length ? talks.map((s) => row(s, true)) : <div className="mt-ph-empty">{t('talks.emptyHead')}</div>}</section>
        {rest.length ? <section className="mt-ph-sec"><h4>{t('phone.others')}</h4>{rest.map((s) => row(s, false))}</section> : null}
      </div>
    </div>
  );
}
