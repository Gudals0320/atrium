// P397: 판 예약(I8)의 PC 화면. 노드 배지와 그 세션 목록, 노드 ⋯ "예약 보내기…" 대화상자.
// P407: 레일 "반복·예약" 패널(RepeatPanel)을 다시 만들었다. 루프(I5)와 예약을 한 목록에 종류 표시로 합치고(lib/repeat-panel.js), 리포 → 세션 묶음 머리(접지 않음),
//   거르기 칩(전체·반복·한 번·문제), 두 줄짜리 줄(시각·남은 때·제목 / 종류·상태), 누르면 상세(전체 글·건 쪽·만든 때·놓쳤을 때·최근 기록)와 동작
//   (지금 보내기 schedule.fire, 반복 멈춤·이어 가기 schedule.pause|resume·loop.pause|resume, 세션으로 가기, 지우기).
// - 지우기: 줄에 마우스를 올리거나 초점이 있을 때만 작은 × 아이콘. 지운 뒤 "되돌리기" 알림(예약은 schedule.restore로 새 번호에 다시 만듦,
//   끝난 문제 줄은 schedule.dismiss로 치우고 되돌리면 undo, 루프는 루프 API를 바꾸지 않고 6초 미룬 뒤 loop.delete)
// - 아이콘은 이모지 대신 선 아이콘: 한 번 clock, 되풀이·루프 repeat, 멈춤 pause, 끝 stop
// - 자동 시작(설정 › 일반, main login-item.mjs)이 꺼져 있는데 열린 예약이 있으면 아래에 짧은 한 줄 + 설정 링크
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { useStore, toast, getState, hideLoop, openDialog, ACTION_TOAST_MS } from './store.js';
import { useT, errText, fmtTime } from './lib/i18n.js';
import { useDialog } from './dialog.js';
import { Icon } from './lib/icons.jsx';
import { badgeOf, schedInText, byText, byKey, repeatText, missedText, createParams } from './lib/schedules.js';
import { buildItems, groupItems, filterCounts, passes, FILTERS, statusParts, whenOf, whenText, historyRows, schedItem, panelKeep, byWhen, checkResult } from './lib/repeat-panel.js';
import { loopIcon, triggerText, stopText, loopsOfSession } from './lib/items.js';
import { wsName } from './store.js';

function useNow(ms = 1000) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }

// 노드 머리줄 배지. 열린 예약이 있을 때만. 시계(한 번)·순환 화살표(가장 이른 것이 되풀이) 아이콘 + 수
export function ScheduleBadge({ s, onClick }) {
  const t = useT();
  const now = useNow(30000);
  const b = badgeOf(s.sched, now, t);
  if (!b) return null;
  return <button className="mt-badge sched nodrag" data-role="sched-badge" data-n={s.sched.n} data-icon={b.icon} title={b.tip} aria-label={b.tip} onClick={onClick}><Icon name={b.icon} />{b.text}</button>;
}

// 세션으로 가기(사이드바 focusSession과 같은 길: 세션 맵이 열려 있으면 맵 안에서)
export function goSession(sid) { const st = getState(); if (!sid) return; if (st.missionOpen && st.mapFocus && st.mapFocus.session(sid)) return; if (st.navigateTo) st.navigateTo(sid, { focusTerminal: true }); }

// ---------- 동작(PC·휴대폰 같이, call은 api.call 또는 휴대폰 call) ----------
const loopTimers = new Map();
export function schedDelete(v, t, call = (m, p) => api.call(m, p), after = null) {
  const open = v.status === 'active' || v.status === 'paused';
  const done = () => { if (after) after(); };
  if (open) {
    return call('schedule.cancel', { id: v.id }).then(() => { done(); toast(t('rp.deleted'), 'info', { action: { label: t('rp.undo'), run: () => call('schedule.restore', { id: v.id }).then((r) => toast(t('rp.restored', { id: r.id })), (e) => toast(t('sched.fail', { error: errText(e) }), 'error')) } }); }, (e) => toast(t('sched.fail', { error: errText(e) }), 'error'));
  }
  return call('schedule.dismiss', { id: v.id }).then(() => { done(); toast(t('rp.dismissed'), 'info', { action: { label: t('rp.undo'), run: () => call('schedule.dismiss', { id: v.id, undo: true }).catch((e) => toast(t('sched.fail', { error: errText(e) }), 'error')) } }); }, (e) => toast(t('sched.fail', { error: errText(e) }), 'error'));
}
export function loopDelete(l, t) {
  const id = l.loopId;
  hideLoop(id, true);
  clearTimeout(loopTimers.get(id));
  loopTimers.set(id, setTimeout(() => { loopTimers.delete(id); api.call('loop.delete', { loop: id }).catch((e) => toast(t('loops.fail', { error: errText(e) }), 'error')).finally(() => hideLoop(id, false)); }, ACTION_TOAST_MS + 200));
  toast(t('rp.loopDeleted'), 'info', { action: { label: t('rp.undo'), run: () => { clearTimeout(loopTimers.get(id)); loopTimers.delete(id); hideLoop(id, false); } } });
}
const failToast = (t) => (e) => toast(t('sched.fail', { error: errText(e) }), 'error');

// ---------- 한 줄 ----------
function RowIcon({ it }) {
  const name = it.type === 'loop' ? loopIcon(it.l) : it.v.status === 'paused' ? 'pause' : it.watch ? 'eye' : it.repeat ? 'repeat' : 'clock'; // P433: 조건 예약 눈
  return <span className="mt-rp-ic" data-role="rp-icon" data-icon={name}><Icon name={name} /></span>;
}
export function ItemRow({ it, now, call }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const w = whenOf(it, now, t);
  const parts = statusParts(it, now, t, { loopTrigger: it.type === 'loop' ? loopTrig(it.l) : null });
  const del = (e) => { e.stopPropagation(); if (it.type === 'loop') loopDelete(it.l, t); else schedDelete(it.v, t, call); };
  const tone = it.state && it.state.tone;
  return (
    <div className={`mt-rp-row${tone ? ` tone-${tone}` : ''}${open ? ' open' : ''}${it.ended ? ' ended' : ''}`} data-role="rp-row" data-key={it.key} data-type={it.type} data-sched={it.type === 'sched' ? it.id : undefined} data-loop={it.type === 'loop' ? it.id : undefined}
      data-problem={it.problem ? '1' : undefined} data-tone={tone || undefined} data-by={it.type === 'sched' ? byKey(it.v) : undefined} data-open={open ? '1' : undefined}>
      <button type="button" className="mt-rp-main" aria-expanded={open} data-action="rp-toggle" onClick={() => setOpen(!open)}>
        <span className="mt-rp-l1"><RowIcon it={it} />{w.at ? <span className="mt-rp-when" data-role="rp-when">{w.at}</span> : null}{w.in ? <span className="mt-rp-in" data-role="rp-in">{w.in}</span> : null}<span className="mt-rp-title" data-role="rp-title">{it.title}</span></span>
        <span className="mt-rp-l2" data-role="rp-status">{parts.join(' · ')}</span>
      </button>
      <button type="button" className="mt-rp-del" data-action="rp-delete" aria-label={t('rp.act.del')} title={t('rp.act.del')} onClick={del}><Icon name="x" /></button>
      {open && (it.type === 'sched' ? <SchedDetail v={it.v} now={now} call={call} /> : <LoopDetail l={it.l} now={now} />)}
    </div>
  );
}
const loopTrig = (l) => (l.trigger && l.trigger.type === 'interval' ? triggerText({ ...l.trigger, immediate: false }) : triggerText(l.trigger));

function Facts({ rows }) {
  return <dl className="mt-rp-facts">{rows.filter(Boolean).map(([k, v, role]) => <div key={k} data-role={role}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function SchedDetail({ v, now, call = (m, p) => api.call(m, p) }) {
  const t = useT();
  const [full, setFull] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; call('schedule.get', { id: v.id }).then((g) => { if (alive) setFull(g); }, () => {}); return () => { alive = false; }; }, [v.id, v.updatedAt, v.status, v.runs]);
  const x = full || v;
  const open = v.status === 'active' || v.status === 'paused';
  const run = (m, okKey) => { setBusy(true); call(m, { id: v.id }).then(() => { if (okKey) toast(t(okKey)); }, failToast(t)).finally(() => setBusy(false)); };
  const hist = historyRows(x, 5);
  const rep = !!(v.everyMs || v.cron);
  const w = v.watch; // P433 조건 예약: 명령·셸·마지막 확인·끝, 출력 끝, "지금 확인"(조건을 건너뛰고 보내지 않는다)
  const c = v.check || x.check; // 창 목록(schedule.updated)이 더 새것
  return (
    <div className="mt-rp-detail" data-role="rp-detail">
      <div className="mt-rp-text" data-role="rp-fulltext">{x.fullText != null ? x.fullText : v.text}</div>
      <Facts rows={[
        [t('rp.d.to'), `@${v.targetName || '?'}`, 'rp-d-to'],
        [t('rp.d.by'), byText(v, t), 'rp-d-by'],
        [t('rp.d.created'), whenText(v.createdAt, now, t), 'rp-d-created'],
        [t('rp.d.repeat'), repeatText(v, t), 'rp-d-repeat'],
        w ? [t('p433.d.cmd'), <code className="mt-rp-cmd">{w.cmd}</code>, 'rp-d-cmd'] : null,
        w ? [t('p433.d.shell'), t('p433.d.shellVal', { shell: w.shell, s: Math.round(w.timeoutMs / 1000) }), 'rp-d-shell'] : null,
        w ? [t('p433.d.last'), c ? `${whenText(c.at, now, t)} · ${checkResult(c, t)} · ${t('p433.d.checks', { n: c.n })}` : t('p433.never'), 'rp-d-last'] : null,
        w && v.untilAt && (v.status === 'active' || v.status === 'paused') ? [t('p433.d.until'), whenText(v.untilAt, now, t), 'rp-d-until'] : null,
        w ? null : [t('rp.d.missed'), missedText(v, t), 'rp-d-missed'],
        [t('rp.d.id'), `#${v.id}`, 'rp-d-id'],
      ]} />
      {w && c && c.tail ? <div className="mt-rp-hist" data-role="rp-d-out"><div className="mt-rp-sub">{t('p433.d.out')}</div><pre className="mt-rp-out">{c.tail}</pre></div> : null}
      {hist.length > 0 && <div className="mt-rp-hist" data-role="rp-history"><div className="mt-rp-sub">{t('rp.d.history')}</div>{hist.map((h, i) => <div key={i}><span className="mt-rp-ht">{whenText(h.t, now, t)}</span> {t(h.tkey || `rp.hist.${h.key}`, h.vars)}</div>)}</div>}
      <div className="mt-rp-acts">
        {v.status === 'active' && (w ? <button type="button" className="mt-btn small" disabled={busy || v.checking} data-action="rp-check" onClick={() => run('schedule.fire', 'p433.checkedNow')}>{t('p433.act.check')}</button>
          : <button type="button" className="mt-btn small" disabled={busy} data-action="rp-fire" onClick={() => run('schedule.fire', 'rp.sentNow')}>{t('rp.act.now')}</button>)}
        {rep && v.status === 'active' && !v.ask && <button type="button" className="mt-btn small" disabled={busy} data-action="rp-pause" onClick={() => run('schedule.pause')}>{w ? t('p433.act.pause') : t('rp.act.pause')}</button>}
        {v.status === 'paused' && <button type="button" className="mt-btn small" disabled={busy} data-action="rp-resume" onClick={() => run('schedule.resume')}>{t('rp.act.resume')}</button>}
        <button type="button" className="mt-btn small ghost" data-action="rp-go" onClick={() => goSession(v.target)}>{t('rp.act.go')}</button>
        <button type="button" className="mt-btn small ghost" data-action="rp-detail-delete" onClick={() => schedDelete(v, t, call)}>{open ? t('rp.act.del') : t('rp.act.dismiss')}</button>
      </div>
    </div>
  );
}
function LoopDetail({ l, now }) {
  const t = useT();
  const call = (m) => api.call(m, { loop: l.loopId }).catch((e) => toast(t('loops.fail', { error: errText(e) }), 'error'));
  const last = (l.history || []).filter((h) => h.kind === 'run' || h.kind === 'skip').slice(-5).reverse();
  const sid = l.target && l.target.kind === 'session' ? l.target.id : ((l.targets || [])[0] || {}).sessionId;
  return (
    <div className="mt-rp-detail" data-role="rp-detail">
      <div className="mt-rp-text" data-role="rp-fulltext">{l.prompt}</div>
      <Facts rows={[
        [t('rp.d.to'), l.targetName ? `@${l.targetName}` : '?', 'rp-d-to'],
        [t('rp.d.trigger'), triggerText(l.trigger), 'rp-d-trigger'],
        [t('rp.d.stop'), stopText(l.stop), 'rp-d-stop'],
        [t('rp.d.runs'), t('loops.rowSent', { n: l.runs || 0 }) + (l.skips ? ` · ${t('loops.rowSkipped', { n: l.skips })}` : ''), 'rp-d-runs'],
        l.createdAt ? [t('rp.d.created'), whenText(l.createdAt, now, t), 'rp-d-created'] : null,
      ]} />
      {last.length > 0 && <div className="mt-rp-hist" data-role="rp-history"><div className="mt-rp-sub">{t('rp.d.history')}</div>{last.map((h, i) => <div key={i}><span className="mt-rp-ht">{whenText(h.t, now, t)}</span> {h.kind === 'run' ? (h.n ? t('loops.histSentN', { n: h.n }) : t('loops.histSent')) : t('loops.histSkipped', { reason: `${h.reason || ''}${h.name ? ` @${h.name}` : ''}` })}</div>)}</div>}
      <div className="mt-rp-acts">
        {l.status === 'active' && <button type="button" className="mt-btn small" data-action="rp-pause" onClick={() => call('loop.pause')}>{t('rp.act.pause')}</button>}
        {l.status === 'paused' && <button type="button" className="mt-btn small" data-action="rp-resume" onClick={() => call('loop.resume')}>{t('rp.act.resume')}</button>}
        <button type="button" className="mt-btn small ghost" data-action="rp-go" onClick={() => goSession(sid)}>{t('rp.act.go')}</button>
        <button type="button" className="mt-btn small ghost" data-action="rp-detail-delete" onClick={() => loopDelete(l, t)}>{t('rp.act.del')}</button>
      </div>
    </div>
  );
}

// 노드 본문에 펴는 그 세션 예약 목록(배지를 누름). 묶음 머리 없이 같은 줄
export function SessionScheduleList({ s, onClose }) {
  const t = useT();
  const all = useStore((st) => st.schedules);
  const now = useNow(1000);
  const mine = [...all.values()].filter((v) => v.target === s.sessionId && panelKeep(v, now)).map((v) => schedItem(v, now)).sort(byWhen);
  return (
    <div className="mt-loop-list mt-sched-list mt-rp nodrag nowheel" data-role="sched-list" onMouseDown={(e) => e.stopPropagation()}>
      <div className="mt-card-head"><span className="mt-card-title">{t('sched.title')}</span><button className="mt-card-min" onClick={onClose}><Icon name="x" /></button></div>
      {mine.length ? mine.map((it) => <ItemRow key={it.key} it={it} now={now} />) : <div className="dim">{t('sched.none')}</div>}
    </div>
  );
}

// 레일 "반복·예약" 패널 본문(루프 + 예약, 판 전체)
export function RepeatPanel({ onClose }) {
  const t = useT();
  const loops = useStore((st) => st.loops);
  const scheds = useStore((st) => st.schedules);
  const sessions = useStore((st) => st.sessions);
  const workspaces = useStore((st) => st.workspaces);
  const hidden = useStore((st) => st.hiddenLoops);
  const now = useNow(1000);
  const [filter, setFilter] = useState('all');
  const [login, setLogin] = useState(null);
  useEffect(() => { if (window.mt && window.mt.loginItem) window.mt.loginItem().then(setLogin, () => {}); }, []);
  const items = buildItems({ loops: [...loops.values()], schedules: [...scheds.values()], sessions, now, hiddenLoops: hidden });
  const counts = filterCounts(items);
  const shown = items.filter((it) => passes(it, filter));
  const groups = groupItems(shown, workspaces.map((w) => w.key));
  const anyOpenSched = items.some((it) => it.type === 'sched' && !it.ended);
  const off = anyOpenSched && !(login && login.on && !(login.os && login.os.willLaunch === false)); // 작업 관리자에서 꺼 둔 것도 꺼진 것으로
  return (
    <div className="mt-loop-list mt-rp" data-role="rp-panel" data-count={items.length} data-filter={filter}>
      <div className="mt-card-head"><span className="mt-card-title">{t('loops.title')}</span><button className="mt-card-min" aria-label={t('common.close')} onClick={onClose}><Icon name="x" /></button></div>
      {items.length === 0 ? <div className="dim" data-role="rp-empty">{t('rp.empty')}</div> : (
        <>
          <div className="mt-rp-chips" role="tablist" data-role="rp-chips">
            {FILTERS.map((f) => <button key={f} type="button" role="tab" aria-selected={filter === f} className={`mt-rp-chip${filter === f ? ' on' : ''}${counts[f] ? '' : ' zero'}${f === 'problem' && counts[f] ? ' warn' : ''}`} data-action={`rp-filter-${f}`} data-n={counts[f]} onClick={() => setFilter(f)}>{t(`rp.chip.${f}`)} <span className="n">{counts[f]}</span></button>)}
          </div>
          <div className="mt-rp-body nowheel" data-role="rp-body">
            {groups.length === 0 ? <div className="dim" data-role="rp-nomatch">{t('rp.noMatch')}</div> : groups.map((g) => (
              <div key={g.wsKey || '-'} className="mt-rp-ws" data-role="rp-ws" data-ws={g.wsKey || ''}>
                <div className="mt-rp-wshead" data-role="rp-ws-head"><Icon name="folder" />{g.wsKey ? wsName(g.wsKey) : t('rp.noWs')}</div>
                {g.sessions.map((s) => (
                  <div key={s.sessionId || '?'} className="mt-rp-sess" data-role="rp-session" data-session={s.sessionId || ''}>
                    <button type="button" className="mt-rp-shead" data-role="rp-session-head" data-action="rp-session-go" title={t('rp.act.go')} onClick={() => goSession(s.sessionId)}>@{s.name}<span className="n">{s.items.length}</span></button>
                    {s.items.map((it) => <ItemRow key={it.key} it={it} now={now} />)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {off && <div className="mt-sched-boot dim" data-role="sched-boot-note">{t('rp.bootNote')} <button type="button" className="mt-linkbtn" data-action="rp-boot-settings" onClick={() => openDialog({ kind: 'settings', tab: 'general' })}>{t('rp.bootLink')}</button></div>}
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
      toast(t('sched.created', { id: v.id, name: v.targetName || label, at: whenText(v.dueAt, Date.now(), t), in: schedInText(v.dueAt - Date.now(), t) }));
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
