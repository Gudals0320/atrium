// P397: 판 예약(I8)의 PC 화면. 노드 배지(⏰n)와 그 세션 목록, 레일 패널 아래 "예약" 절(판 전체), 노드 ⋯ "예약 보내기…" 대화상자.
// - 배지 수·다음 때는 세션 요약 sched(백엔드 features.mjs), 목록 줄은 store schedules(schedule.list + schedule.updated). 세션 종류와 상관없이 같다
// - 지우기는 schedule.cancel(사람). 걸기는 schedule.create(사람, 모든 에이전트 세션). 한 번짜리는 바로, 되풀이는 확인 글 한 번 뒤 만든다
// - 자동 시작(설정 › 일반, main login-item.mjs)이 꺼져 있는데 열린 예약이 있으면 절 아래에 "PC를 다시 켜면 Atrium을 연 때부터" 한 줄
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useStore, toast } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { useDialog } from './dialog.js';
import { badgeOf, schedClock, schedInText, byText, byKey, repeatText, missedText, sortSchedules, ofSession, createParams } from './lib/schedules.js';

function useNow(ms = 1000) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }

// 노드 머리줄 배지. 열린 예약이 있을 때만
export function ScheduleBadge({ s, onClick }) {
  const t = useT();
  const now = useNow(30000);
  const b = badgeOf(s.sched, now, t);
  if (!b) return null;
  return <button className="mt-badge sched nodrag" data-role="sched-badge" data-n={s.sched.n} title={b.tip} onClick={onClick}>{b.text}</button>;
}

// 예약 한 줄: 받는 이(판 전체 목록만), 다음 때(남은 때), 되풀이, 건 쪽, 놓쳤을 때, 글 앞부분, 지우기
export function ScheduleRow({ v, now, showTarget = false }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const cancel = async () => { setBusy(true); try { await api.call('schedule.cancel', { id: v.id }); toast(t('sched.cancelled', { id: v.id })); } catch (e) { toast(t('sched.fail', { error: errText(e) }), 'error'); setBusy(false); } };
  return (
    <div className="mt-sched-row" data-role="sched-row" data-sched={v.id} data-by={byKey(v)} data-target={v.target}>
      <div className="mt-sched-row-head">
        <span className="mt-sched-when" data-role="sched-when">⏰ {schedClock(v.dueAt, now)}</span>
        <span className="dim">{schedInText(v.dueAt - now, t)}</span>
        {showTarget && v.targetName ? <b data-role="sched-target">@{v.targetName}</b> : null}
        <span className="mt-node-sp" />
        <button className="mt-btn small ghost" data-action="sched-cancel" disabled={busy} onClick={cancel}>{t('sched.cancel')}</button>
      </div>
      <div className="mt-sched-row-text">“{String(v.text || '').replace(/\s+/g, ' ').slice(0, 120)}”</div>
      <div className="dim" data-role="sched-meta">#{v.id} · {repeatText(v, t)} · <span data-role="sched-by">{byText(v, t)}</span> · {missedText(v, t)}</div>
    </div>
  );
}

// 노드 본문에 펴는 그 세션 목록(배지를 누름)
export function SessionScheduleList({ s, onClose }) {
  const t = useT();
  const all = useStore((st) => st.schedules);
  const now = useNow(1000);
  const mine = ofSession(all.values(), s.sessionId);
  return (
    <div className="mt-loop-list mt-sched-list nodrag nowheel" data-role="sched-list" onMouseDown={(e) => e.stopPropagation()}>
      <div className="mt-card-head"><span className="mt-card-title">{t('sched.title')}</span><button className="mt-card-min" onClick={onClose}>×</button></div>
      {mine.length ? mine.map((v) => <ScheduleRow key={v.id} v={v} now={now} />) : <div className="dim">{t('sched.none')}</div>}
    </div>
  );
}

// 레일 패널의 "예약" 절(판 전체, 다음 때 순)
export function ScheduleSection() {
  const t = useT();
  const all = useStore((st) => st.schedules);
  const now = useNow(1000);
  const list = sortSchedules(all.values());
  const [login, setLogin] = useState(null);
  useEffect(() => { if (window.mt && window.mt.loginItem) window.mt.loginItem().then(setLogin, () => {}); }, []);
  const off = list.length > 0 && !(login && login.on && !(login.os && login.os.willLaunch === false)); // 작업 관리자에서 꺼 둔 것도 꺼진 것으로
  return (
    <div className="mt-loop-list mt-sched-section" data-role="sched-section" data-count={list.length}>
      <div className="mt-card-head"><span className="mt-card-title">{t('sched.title')}</span><span className="dim">{list.length ? t('sched.count', { n: list.length }) : ''}</span></div>
      {list.length ? list.map((v) => <ScheduleRow key={v.id} v={v} now={now} showTarget />) : <div className="dim" data-role="sched-empty">{t('sched.panelEmpty')}</div>}
      {off && <div className="mt-sched-boot dim" data-role="sched-boot-note">{t('sched.bootNote')}</div>}
    </div>
  );
}

// 사람이 걸기. target: { session }
export function ScheduleDialog({ target, onClose }) {
  const t = useT();
  const s = useStore((st) => (target.session ? st.sessions.get(target.session) : null));
  const [text, setText] = useState('');
  const [mode, setMode] = useState('in');
  const [inText, setIn] = useState('1h');
  const [atText, setAt] = useState('');
  const [repeat, setRepeat] = useState(false);
  const [every, setEvery] = useState('1d');
  const [times, setTimes] = useState('');
  const [missed, setMissed] = useState('send');
  const [ask, setAsk] = useState(false); // 되풀이 확인 단계
  const [busy, setBusy] = useState(false);
  const box = useDialog(onClose);
  const label = s ? `@${s.name}` : '?';
  const change = (f) => (e) => { setAsk(false); f(e.target.type === 'checkbox' ? e.target.checked : e.target.value); };
  async function create() {
    setBusy(true);
    try {
      const v = await api.call('schedule.create', createParams({ session: target.session, text, mode, inText, atText, repeat, every, times, missed }));
      toast(t('sched.created', { id: v.id, name: v.targetName || label, at: schedClock(v.dueAt), in: schedInText(v.dueAt - Date.now(), t) }));
      onClose();
    } catch (e) { toast(t('sched.fail', { error: errText(e) }), 'error'); setBusy(false); }
  }
  const submit = (e) => { e.preventDefault(); if (repeat && !ask) { setAsk(true); return; } create(); };
  return (
    <div className="mt-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={box} className="mt-modal mt-loop-dialog mt-sched-dialog" onSubmit={submit} data-role="sched-dialog">
        <h3>{t('sched.dialogTitle', { label })}</h3>
        <label>{t('sched.text')}<textarea rows={3} value={text} onChange={change(setText)} data-field="sched-text" placeholder={t('sched.textPh')} autoFocus /></label>
        <fieldset className="mt-loop-set">
          <legend>{t('sched.whenLegend')}</legend>
          <label className="mt-loop-opt"><input type="radio" name="sched-when" checked={mode === 'in'} onChange={() => { setAsk(false); setMode('in'); }} data-field="sched-mode-in" /> {t('sched.inLabel')}
            <input className="mt-loop-short" value={inText} onChange={change(setIn)} disabled={mode !== 'in'} data-field="sched-in" title={t('sched.inTitle')} />
            <span className="dim">{t('sched.inPost')}</span>
          </label>
          <label className="mt-loop-opt"><input type="radio" name="sched-when" checked={mode === 'at'} onChange={() => { setAsk(false); setMode('at'); }} data-field="sched-mode-at" /> {t('sched.atLabel')}
            <input className="mt-loop-mid" value={atText} onChange={change(setAt)} disabled={mode !== 'at'} data-field="sched-at" placeholder={t('sched.atPh')} />
          </label>
        </fieldset>
        <fieldset className="mt-loop-set">
          <legend>{t('sched.repeatLegend')}</legend>
          <label className="mt-loop-opt"><input type="checkbox" checked={repeat} onChange={change(setRepeat)} data-field="sched-repeat" /> {t('sched.repeatLabel')}
            <input className="mt-loop-short" value={every} onChange={change(setEvery)} disabled={!repeat} data-field="sched-every" title={t('sched.everyTitle')} />
            <span className="dim">{t('sched.timesLabel')}</span>
            <input className="mt-loop-short" value={times} onChange={change(setTimes)} disabled={!repeat} data-field="sched-times" placeholder={t('sched.timesPh')} />
          </label>
        </fieldset>
        <fieldset className="mt-loop-set">
          <legend>{t('sched.missedLegend')}</legend>
          <div className="mt-row" role="radiogroup">
            {['send', 'skip', 'ask'].map((m) => <label key={m} className="mt-loop-inline"><input type="radio" name="sched-missed" checked={missed === m} onChange={() => { setAsk(false); setMissed(m); }} data-field={`sched-missed-${m}`} /> {t(`sched.missedOpt.${m}`)}</label>)}
          </div>
        </fieldset>
        <div className="mt-card-sub">{t('sched.note')}</div>
        {ask && <div className="mt-warn" data-role="sched-confirm">{t('sched.repeatConfirm', { label, every: every.trim() })}</div>}
        <div className="mt-card-actions">
          <button className="mt-btn primary" disabled={busy || !text.trim()} data-action={ask ? 'sched-create' : repeat ? 'sched-check' : 'sched-create'}>{ask || !repeat ? t('sched.create') : t('sched.check')}</button>
          <button type="button" className="mt-btn ghost" data-action="sched-dialog-cancel" onClick={onClose}>{t('common.cancel')}</button>
        </div>
      </form>
    </div>
  );
}
