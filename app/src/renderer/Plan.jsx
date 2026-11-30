// P306: 목표·마일스톤 레인의 PC 창(판 쪽 backend/src/plan-board.mjs, 셈은 lib/plans.js, 설계 experiments/p301/p301-design.md 4·5절과 v2 6·7절).
// - LaneChips: 워크스페이스 영역 머리(세는 값 뒤)의 레인 칩. 레인마다 "수집 M2 3/7", 사용자 항목이 남으면 청록 점, focus 마일스톤이 모두 체크면 녹색 테두리.
//   멈춤·끝 레인은 흐리게, 보관 레인은 칩에 없다(판의 탭에만). 많으면 "레인 n" 하나로 접고 누르면 레인 목록.
// - ManagerChip: 관리자 세션 카드 머리와 세션 맵 카드의 자기 레인 칩(여럿이면 "레인 n").
// - PlanPanelHost: 칩을 누르면 그 아래 화면 기준으로 뜨는 520px 목표 판. 레인 탭, 목표 문장, 측정값(지금 값 고치기), 마일스톤 계단, 펼친 마일스톤의 목적·끝 기준·항목
//   (체크, 더하기·고치기·지우기), 바뀜 n(기록), 관리자 표시와 넘기기, 상태 바꾸기. 사람이 고치는 범위는 HUMAN_OPS(목표 문장·마일스톤 구조는 관리자 명령).
// - PlanCards: 할 일 목록의 가상 "실행" 카드(레인마다 focus 사용자 항목 2장 + "n개 더"). 했음 = 그 항목 체크, 미루기 = 그 항목 미루기, 목표 판 = 판 열기(P307: 휴대폰이면 PhonePlan.jsx 시트의 그 레인).
// 사람이 바꾸면 판이 그 레인의 관리자에게 알린다(plan-notify.mjs, 설정 planNotify).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, getState, toast, openPlanPanel, openPlanBoard, closePlanPanel, pickPlanTab, loadPlanDoc, planOp, planOwner, planStatus, planDrive, wsName, setRecordView, answerDecision } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { ago, agoText } from './lib/labels.js';
import { regionChips, chipText, managerLanes, wsLanes, planCards, checkOp, snoozeOp, metricPct, openMs, LANE_STATUSES, workChip, sessionFor, stallOf, ownerGone, hasDrive, contractOf, critsOf, critCount, critsLeft, critAsksUser, vetoOp, unvetoOp, critCheckOp, msDoneOp, isCritsOpen, evidenceTarget, evidenceLabel, evidencePaths, logWho, critBeforeAsk, critReady, agreeCardFor, agreeAnswerOf, agreeSummary, confirmArmed, critAskKey, agreeAskKey, askedAt } from './lib/plans.js';
import { snoozeTimes, whenText } from './lib/decisions.js';

const stop = (e) => e.stopPropagation();
const lanesOf = (st) => st.plans;
function useLanes() { const m = useStore(lanesOf); return useMemo(() => [...m.values()], [m]); }
function useNow(ms = 30000) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
const fail = (t, e) => toast(t('plan.fail', { error: errText(e) }), 'error');

// ---------- 칩 ----------
function Chip({ c, t, onOpen, small = false, marks = false }) {
  const st = marks && c.stall, gone = marks && c.gone; // P502: 영역 머리 칩만 멈춤·관리자 없음 표(관리자 칩은 그대로)
  return (
    <button type="button" className={`mt-plan-chip nodrag${c.dim ? ' dim' : ''}${c.allChecked && !c.dim ? ' all' : ''}${small ? ' small' : ''}`} data-role="plan-chip" data-plan={c.planId} data-status={c.status} data-user-left={c.userLeft || undefined} data-all={c.allChecked ? '1' : undefined} data-stall={st ? st.why : undefined} data-gone={gone ? '1' : undefined} data-plan-anchor="1"
      title={t('plan.chipTitle', { name: c.name, status: t(`plan.status.${c.status}`), progress: c.code ? `${c.code} ${c.done}/${c.total}` : t('plan.noMsShort') }) + (c.userLeft ? ' · ' + t('plan.userLeftTitle', { n: c.userLeft }) : '') + (c.allChecked ? ' · ' + t('plan.allChecked') : '') + (st ? ' · ' + t('planWork.stall') + ' · ' + t(`planWork.stallWhy.${st.why}`) : '') + (gone ? ' · ' + t('planWork.goneTitle') : '')}
      onMouseDown={stop} onClick={(e) => { e.stopPropagation(); onOpen(c.planId, e.currentTarget); }}>
      <span className="mt-plan-ring" aria-hidden="true" />{c.code ? <><span className="mt-plan-cn">{c.name} </span>{`${c.code} ${c.done}/${c.total}`}</> : chipText(c)}{c.userLeft > 0 && !c.dim ? <i className="mt-plan-udot" aria-hidden="true" /> : null}
      {st ? <span className="mt-plan-mark" data-role="plan-stall-mark">{t('planWork.stall')}</span> : null}{gone ? <span className="mt-plan-mark" data-role="plan-gone-mark">{t('planWork.gone')}</span> : null}
    </button>
  );
}
// 접은 칩("레인 n") → 누르면 레인 목록
function FoldedChips({ chips, n, userLeft, allChecked, t, small = false, label = null, stalled = 0, gone = 0 }) {
  const [menu, setMenu] = useState(null);
  return (
    <>
      <button type="button" className={`mt-plan-chip nodrag fold${allChecked ? ' all' : ''}${small ? ' small' : ''}`} data-role="plan-chip-fold" data-count={n} data-plan-anchor="1" title={t('plan.foldedTitle', { n })}
        onMouseDown={stop} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu(menu ? null : { x: r.left, y: r.bottom + 4 }); }}>
        <span className="mt-plan-ring" aria-hidden="true" />{label || t('plan.folded', { n })}{userLeft > 0 ? <i className="mt-plan-udot" aria-hidden="true" /> : null}
        {stalled ? <span className="mt-plan-mark" data-role="plan-stall-mark" data-count={stalled}>{t('planWork.stallN', { n: stalled })}</span> : null}{gone ? <span className="mt-plan-mark" data-role="plan-gone-mark" data-count={gone}>{t('planWork.goneN', { n: gone })}</span> : null}
      </button>
      {menu && <LaneMenu at={menu} chips={chips} t={t} close={() => setMenu(null)} />}
    </>
  );
}
function LaneMenu({ at, chips, t, close }) {
  const box = useRef(null);
  useEffect(() => {
    const down = (e) => { if (box.current && !box.current.contains(e.target)) close(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [close]);
  return createPortal(
    <div ref={box} className="mt-plan-menu" data-role="plan-lane-menu" style={{ left: Math.max(4, Math.min(window.innerWidth - 300, at.x)), top: at.y }} onMouseDown={stop}>
      {chips.map((c) => (
        <button key={c.planId} type="button" className={`mt-plan-mi${c.dim ? ' dim' : ''}${c.allChecked && !c.dim ? ' all' : ''}`} data-action="plan-lane-open" data-plan={c.planId} onClick={() => { const a = box.current; close(); openPlanPanel(c.planId, a); }}>
          <b>{c.name}</b><span className="mono">{c.code ? `${c.code} ${c.done}/${c.total}` : '—'}</span>{c.userLeft > 0 && !c.dim ? <span className="mt-plan-mi-user">{t('plan.userN', { n: c.userLeft })}</span> : null}{c.dim ? <span className="mt-plan-mi-st">{t(`plan.status.${c.status}`)}</span> : null}
          {c.stall ? <span className="mt-plan-mark" data-role="plan-stall-mark">{t('planWork.stall')}</span> : null}{c.gone ? <span className="mt-plan-mark" data-role="plan-gone-mark">{t('planWork.gone')}</span> : null}
        </button>
      ))}
    </div>,
    document.body,
  );
}
export function LaneChips({ wsKey }) {
  const t = useT();
  const lanes = useLanes();
  const r = useMemo(() => regionChips(lanes, wsKey), [lanes, wsKey]);
  if (!r.n) return null;
  const open = (id, el) => openPlanPanel(id, el, wsKey);
  return (
    <span className="mt-plan-chips" data-role="plan-chips" data-ws={wsKey} data-count={r.n} data-folded={r.folded ? '1' : undefined}>
      {r.folded ? <FoldedChips chips={r.chips} n={r.n} userLeft={r.userLeft} allChecked={r.allChecked} t={t} stalled={r.stalled || 0} gone={r.gone || 0} /> : r.chips.map((c) => <Chip key={c.planId} c={c} t={t} onOpen={open} marks />)}
    </span>
  );
}
// 관리자 세션 카드 머리·세션 맵 카드
export function ManagerChip({ sessionId, map = false }) {
  const t = useT();
  const lanes = useLanes();
  const mine = useMemo(() => managerLanes(lanes, sessionId), [lanes, sessionId]);
  if (!mine.length) return null;
  const r = regionChips(mine, mine[0].wsKey, 1);
  const chips = mine.map((l) => r.chips.find((c) => c.planId === l.planId)).filter(Boolean);
  const userLeft = chips.filter((c) => !c.dim).reduce((s, c) => s + c.userLeft, 0);
  return (
    <span className={`mt-plan-mgr${map ? ' map' : ''}`} data-role={map ? 'plan-manager-map' : 'plan-manager'} data-count={chips.length} title={t('plan.managerChipTitle', { names: chips.map((c) => c.name).join(', ') })}>
      {chips.length > 1 ? <FoldedChips chips={chips} n={chips.length} userLeft={userLeft} allChecked={chips.some((c) => c.allChecked && !c.dim)} t={t} small /> : <Chip c={chips[0]} t={t} small onOpen={(id, el) => openPlanPanel(id, el)} />}
    </span>
  );
}

// ---------- 목표 판 ----------
export function PlanPanelHost() {
  const p = useStore((st) => st.planPanel);
  const lane = useStore((st) => (st.planPanel ? st.plans.get(st.planPanel.planId) : null));
  useEffect(() => { if (p && !lane) closePlanPanel(); }, [p, lane]);
  if (!p || !lane) return null;
  return <PlanPanel p={p} lane={lane} />;
}
function PlanPanel({ p, lane }) {
  const t = useT();
  const box = useRef(null);
  const now = useNow();
  const lanes = useLanes();
  const tabs = useMemo(() => wsLanes(lanes, lane.wsKey, { all: true }).sort((a, b) => (a.status === 'archived' ? 1 : 0) - (b.status === 'archived' ? 1 : 0) || a.no - b.no), [lanes, lane.wsKey]);
  const [log, setLog] = useState(null);
  const [logOpen, setLogOpen] = useState(false);
  const [picked, setPicked] = useState(null);
  const [pos, setPos] = useState({ left: p.x, top: p.y });
  useEffect(() => { setPicked(null); setLogOpen(false); }, [lane.planId]);
  // 문서와 기록: 열 때와 레인이 바뀔 때(rev). P505: rev를 올리지 않는 줄(P500 일 줄, P504 보드가 깨운 줄)은 plan.changed가 changes를 실어 오므로
  //   그 이벤트마다 한 번(logSeq, store.js putLane). 다시 읽은 답(plan.get)은 logSeq를 올리지 않아 되풀이되지 않는다(P502의 일 상태 서명 짐작을 바꿈)
  useEffect(() => { let off = false; loadPlanDoc(lane.planId).then((v) => { if (!off) setLog(v.log || []); }).catch((e) => { if (!off) fail(t, e); }); return () => { off = true; }; }, [lane.planId, lane.rev, lane.logSeq || 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const w = el.offsetWidth || 520;
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, p.x)), top: Math.max(8, Math.min(p.y, window.innerHeight - 160)) });
  }, [p.x, p.y]);
  useEffect(() => {
    const down = (e) => { if (box.current && !box.current.contains(e.target) && !(e.target.closest && e.target.closest('[data-plan-anchor], .mt-plan-menu, .mt-dc-list, .mt-toasts, .mt-toast'))) closePlanPanel(); };
    const key = (e) => { if (e.key === 'Escape' && !(e.target && e.target.closest && e.target.closest('.mt-plan-panel input'))) closePlanPanel(); };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key); };
  }, []);
  const doc = lane.doc;
  const ms = openMs(doc, picked);
  const op = (ops, okText) => planOp(lane.planId, ops).then((r) => { if (okText) toast(okText); return r; }).catch((e) => { fail(t, e); return null; });
  const by = !lane.updatedBy ? '' : lane.updatedBy === 'user' ? t('plan.who.user') : '@' + lane.updatedBy; // 사람이 바꿨으면 "사용자"
  return createPortal(
    <div ref={box} className="mt-plan-panel" data-role="plan-panel" data-plan={lane.planId} data-ws={lane.wsKey} data-rev={lane.rev} style={{ left: pos.left, top: pos.top, maxHeight: `min(78vh, ${Math.max(240, window.innerHeight - pos.top - 12)}px)` }} onMouseDown={stop} onWheel={stop}>
      <div className={`mt-plan-head${stallOf(lane) || hasDrive(lane) ? ' wrap' : ''}`}>
        <b className="mt-plan-ws">{lane.workspace || wsName(lane.wsKey)}</b><span className="mt-plan-hsub">· {t('plan.head')}</span>
        <StallMark lane={lane} t={t} now={now} />
        <span className="mt-plan-rev mono" data-role="plan-rev">{t('plan.rev', { rev: lane.rev, ago: lane.updatedAt ? agoText(lane.updatedAt, now) : '-', by })}</span>
        <DriveSwitch lane={lane} t={t} />
        <button type="button" className="mt-dc-x" data-action="plan-close" aria-label={t('common.close')} onClick={closePlanPanel}>×</button>
      </div>
      {tabs.length > 1 && (
        <div className="mt-plan-tabs" role="tablist" data-role="plan-tabs">
          {tabs.map((l) => { const f = l.summary && l.summary.focus; return (
            <button key={l.planId} type="button" role="tab" aria-selected={l.planId === lane.planId} className={`mt-plan-tab${l.planId === lane.planId ? ' on' : ''}${l.status !== 'active' ? ' dim' : ''}`} data-action="plan-tab" data-plan={l.planId} title={t(`plan.status.${l.status}`)} onClick={() => pickPlanTab(l.planId)}>
              {l.name}{f ? <span className="mono">{f.code} {f.done}/{f.total}</span> : null}{l.status !== 'active' ? <span className="mt-plan-tab-st">{t(`plan.status.${l.status}`)}</span> : null}
            </button>
          ); })}
        </div>
      )}
      <LaneBar lane={lane} t={t} />
      {!doc ? <div className="mt-dropdown-empty">{t('plan.loading')}</div> : <>
        <div className={`mt-plan-goal${doc.goal ? '' : ' none'}`} data-role="plan-goal">{doc.goal || t('plan.noGoal')}</div>
        <Contract doc={doc} t={t} op={op} now={now} lane={lane} />
        {doc.metrics.length > 0 && <div className="mt-plan-metrics" data-role="plan-metrics">{doc.metrics.map((m) => <Metric key={m.id} m={m} t={t} onSave={(v) => op({ op: 'metricNow', metric: m.id, now: v }, t('plan.metricSaved', { name: m.name }))} />)}</div>}
        {doc.milestones.length ? <>
          <div className="mt-plan-steps" data-role="plan-steps">
            {doc.milestones.map((m, i) => { const done = m.items.filter((x) => x.done).length; return (
              <span key={m.code} className="mt-plan-stepw">{i > 0 ? <i className="mt-plan-step-line" aria-hidden="true" /> : null}
                <button type="button" className={`mt-plan-step${m.code === doc.focus ? ' focus' : ''}${m.state === 'done' ? ' done' : ''}${ms && m.code === ms.code ? ' open' : ''}`} data-action="plan-step" data-ms={m.code} title={m.title} onClick={() => setPicked(m.code)}>
                  {m.code === doc.focus && m.state !== 'done' ? <i className="mt-plan-sdot" aria-hidden="true" /> : null}{m.code}{m.state === 'done' ? ' ✓' : <span className="mono"> {done}/{m.items.length}</span>}
                </button>
              </span>
            ); })}
          </div>
          {ms && <Milestone key={ms.code} m={ms} doc={doc} t={t} op={op} now={now} lane={lane} />}
        </> : <div className="mt-plan-none" data-role="plan-no-ms">{t('plan.noMs')}</div>}
        <div className="mt-plan-foot">
          {ms ? <AddItem ms={ms} t={t} op={op} /> : <span />}
          <button type="button" className="mt-plan-log-btn" data-action="plan-log" aria-expanded={logOpen} onClick={() => setLogOpen((v) => !v)}>{t('plan.changes', { n: log ? log.length : '…' })} {logOpen ? '▴' : '▾'}</button>
        </div>
        {logOpen && log && <div className="mt-plan-log" data-role="plan-log">{log.length ? log.map((r) => { const who = logWho(r); return <div key={r.id} className={`mt-plan-log-row${who === 'board' ? ' board' : ''}`} data-role="plan-log-row" data-op={r.op || undefined} data-who={who}><span className="mono dim">{ago(r.at, now)}</span><span>{r.summary}</span><span className="dim">{who === 'board' ? t('planContract.byBoard') : who === 'agent' ? '@' + r.by : t('plan.byUser', { via: r.via })}{who !== 'board' && (r.manager === 0 || r.manager === false) ? ' · ' + t('plan.notManager') : ''}</span></div>; }) : <div className="dim">{t('plan.noChanges')}</div>}</div>}
      </>}
    </div>,
    document.body,
  );
}
// 관리자 표시와 넘기기, 상태
function LaneBar({ lane, t }) {
  const sessions = useStore((st) => st.sessions);
  const cands = useMemo(() => [...sessions.values()].filter((s) => s.workspaceKey === lane.wsKey && (s.kind || 'claude') !== 'shell'), [sessions, lane.wsKey]);
  const o = lane.owner;
  const open = o && sessions.has(o.sessionId);
  const go = () => { if (o && open) { closePlanPanel(); const nav = getState().navigateTo; if (nav) nav(o.sessionId); } };
  const need = lane.drive === true; // P502: 깨우기를 켠 레인의 관리자 없음·닫힘은 사람이 볼 것(내 차례 색)
  return (
    <div className="mt-plan-bar" data-role="plan-bar">
      <span className="dim">{t('plan.manager')}</span>
      {o ? <button type="button" className={`mt-plan-owner${open ? '' : ' closed'}${!open && need ? ' need' : ''}`} data-role="plan-owner" data-session={o.sessionId} data-need={!open && need ? '1' : undefined} title={!open && need ? t('planWork.goneTitle') : undefined} disabled={!open} onClick={go}>@{o.name || '?'}{open ? '' : ' ' + t('plan.managerClosed')}</button> : <span className={`mt-plan-owner none${need ? ' need' : ''}`} data-role="plan-owner" data-need={need ? '1' : undefined} title={need ? t('planWork.goneTitle') : undefined}>{t('plan.noManager')}</span>}
      <select className="mt-plan-sel" data-field="plan-owner" value="" title={t('plan.handOverTitle')} onChange={(e) => { const v = e.target.value; if (!v) return; planOwner(lane.planId, v === '-' ? null : v).then(() => toast(t('plan.handedOver', { name: lane.name }))).catch((er) => fail(t, er)); }}>
        <option value="">{t('plan.handOver')}</option>
        {cands.filter((s) => !o || s.sessionId !== o.sessionId).map((s) => <option key={s.sessionId} value={s.name}>@{s.name}</option>)}
        {o ? <option value="-">{t('plan.noManager')}</option> : null}
      </select>
      <span className="mt-node-sp" />
      <select className={`mt-plan-sel st-${lane.status}`} data-field="plan-status" value={lane.status} title={t('plan.statusTitle')} onChange={(e) => planStatus(lane.planId, e.target.value).then(() => toast(t('plan.statusSet', { name: lane.name, status: t(`plan.status.${e.target.value}`) }))).catch((er) => fail(t, er))}>
        {LANE_STATUSES.map((s) => <option key={s} value={s}>{t(`plan.status.${s}`)}</option>)}
      </select>
    </div>
  );
}
function Metric({ m, t, onSave }) {
  const [edit, setEdit] = useState(null);
  const pct = metricPct(m);
  const save = () => { const v = edit; setEdit(null); if (v != null && v.trim() !== String(m.now ?? '')) onSave(v.trim()); };
  return (
    <div className="mt-plan-metric" data-role="plan-metric" data-metric={m.id}>
      <span className="mt-plan-mname">{m.name}</span>
      <span className="mt-plan-mval">
        {edit == null
          ? <button type="button" className="mt-plan-mnow" data-action="metric-now" title={t('plan.metricNowTitle')} onClick={() => setEdit(String(m.now ?? ''))}>{m.now ?? '-'}</button>
          : <input autoFocus className="mt-plan-input small" data-field="metric-now" value={edit} maxLength={40} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(null); }} onBlur={save} />}
        <span className="dim"> → {m.target ?? '-'}{m.unit ? m.unit : ''}</span>
      </span>
      {pct != null ? <span className="mt-plan-mbar"><i style={{ width: `${Math.round(pct * 100)}%` }} /></span> : null}
    </div>
  );
}
function Milestone({ m, doc, t, op, now, lane }) {
  const [more, setMore] = useState(false);
  const done = m.items.filter((x) => x.done).length;
  const user = m.items.filter((x) => x.who === 'user');
  const uDone = user.filter((x) => x.done).length;
  const hDone = done - uDone;
  const total = m.items.length || 1;
  const focus = m.code === doc.focus;
  const crits = critsOf(m), cc = critCount(m); // P505: 기준(없으면 지금 화면 그대로)
  const kinds = useEvidenceKinds(crits, lane); // P505: 근거 파일이 있는지(마일스톤을 펼칠 때 한 번)
  const [confirm, setConfirm] = useState(null); // P505: 통과 안 된 기준이 남은 끝내기 확인(남은 기준 목록)
  const finish = async () => {
    if (m.state === 'done') { op({ op: 'msReopen', code: m.code }); return; }
    const left = critsLeft(m);
    if (left.length) { setConfirm(left); return; }
    try { await planOp(lane.planId, msDoneOp(m.code)); }
    catch (e) { // 다른 창·관리자가 기준을 바꿨으면 판이 거절한다(criteria_open): 문서를 다시 읽고 같은 확인을 연다
      if (!isCritsOpen(e)) { fail(t, e); return; }
      const v = await loadPlanDoc(lane.planId).catch(() => null);
      const nm = v && v.doc && Array.isArray(v.doc.milestones) ? v.doc.milestones.find((x) => x.code === m.code) : null;
      setConfirm(critsLeft(nm || m));
    }
  };
  const finishAnyway = async () => { const r = await op(msDoneOp(m.code, true)); if (r) setConfirm(null); };
  return (
    <div className={`mt-plan-ms${focus ? ' focus' : ''}${m.state === 'done' ? ' done' : ''}`} data-role="plan-ms" data-ms={m.code}>
      <div className="mt-plan-ms-head">
        <b className="mono">{m.code}</b><b>{m.title}</b>
        {focus ? <span className="mt-plan-now" data-role="plan-focus-tag">{t('plan.now')}</span> : <button type="button" className="mt-btn small ghost" data-action="plan-focus" onClick={() => op({ op: 'focus', code: m.code }, t('plan.focusSet', { code: m.code }))}>{t('plan.makeFocus')}</button>}
        <span className="mt-node-sp" />
        <span className="mono dim" data-role="plan-ms-count">{t('plan.progress', { done, total: m.items.length, n: user.length - uDone })}</span>
        {cc ? <span className={`mono mt-plan-ms-crit${cc.fail ? ' bad' : ''}`} data-role="plan-ms-crit" data-pass={cc.pass} data-total={cc.total} title={t('planContract.critCountTitle', cc)}>{t('planContract.critCount', cc)}</span> : null}
        <button type="button" className="mt-btn small ghost" data-action={m.state === 'done' ? 'plan-ms-reopen' : 'plan-ms-done'} title={m.state === 'done' ? '' : t('plan.msDoneTitle')} onClick={finish}>{m.state === 'done' ? t('plan.msReopen') : t('plan.msDone')}</button>
      </div>
      {confirm && m.state !== 'done' ? <FinishConfirm left={confirm} m={m} t={t} onYes={finishAnyway} onNo={() => setConfirm(null)} /> : null}
      {m.state === 'done' && m.closedWhy && typeof m.closedWhy === 'object' ? <ClosedWhy cw={m.closedWhy} crits={crits} t={t} now={now} /> : null}
      <div className="mt-plan-bar2" aria-hidden="true"><i className="h" style={{ width: `${(hDone / total) * 100}%` }} /><i className="u" style={{ width: `${(uDone / total) * 100}%` }} /></div>
      {(m.purpose || m.doneWhen) && (
        <div className={`mt-plan-why${more ? ' open' : ''}`} data-role="plan-why" onClick={() => setMore((v) => !v)} title={t('plan.whyTitle')}>
          {m.purpose ? <div><span className="dim">{t('plan.purpose')}</span><span>{m.purpose}</span></div> : null}
          {m.doneWhen ? <div><span className="dim">{t('plan.doneWhen')}</span><span>{m.doneWhen}</span></div> : null}
        </div>
      )}
      {crits.length ? <div className="mt-plan-crits" data-role="plan-crits">{crits.map((c) => <Crit key={c.id} c={c} t={t} op={op} now={now} lane={lane} kinds={kinds} />)}</div> : null}
      <div className="mt-plan-items" data-role="plan-items">
        {m.items.map((x) => <Item key={x.id} x={x} t={t} op={op} now={now} lane={lane} />)}
        {!m.items.length && <div className="dim mt-plan-none">{t('plan.noItems')}</div>}
      </div>
    </div>
  );
}
function Item({ x, t, op, now, lane }) {
  const [edit, setEdit] = useState(null);
  const save = () => { const e = edit; setEdit(null); const o = { op: 'itemEdit', id: x.id }; if (e.text.trim() !== x.text) o.text = e.text.trim(); if ((e.note || '').trim() !== (x.note || '')) o.note = e.note.trim(); if (o.text != null || o.note != null) op(o); };
  const done = !!x.done;
  const wc = workChip(lane, x); // P502
  if (edit) return (
    <div className="mt-plan-item editing" data-role="plan-item" data-item={x.id}>
      <span className="mono dim mt-plan-iid">{x.id}</span>
      <div className="mt-plan-iedit">
        <input autoFocus className="mt-plan-input" data-field="item-text" value={edit.text} maxLength={300} onChange={(e) => setEdit({ ...edit, text: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(null); }} />
        <input className="mt-plan-input small" data-field="item-note" value={edit.note} maxLength={600} placeholder={t('plan.notePh')} onChange={(e) => setEdit({ ...edit, note: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(null); }} />
      </div>
      <button type="button" className="mt-btn small primary" data-action="item-save" disabled={!edit.text.trim()} onClick={save}>{t('plan.save')}</button>
    </div>
  );
  return (
    <div className={`mt-plan-item${done ? ' done' : ''}`} data-role="plan-item" data-item={x.id} data-who={x.who} data-done={done ? '1' : undefined}>
      <input type="checkbox" className="mt-plan-check" data-action="plan-check" checked={done} title={done ? t('plan.uncheckTitle') : t('plan.checkTitle')} onChange={() => op(checkOp(x.id, !done), done ? t('plan.unchecked', { id: x.id }) : t('plan.checked', { id: x.id }))} />
      <span className="mono dim mt-plan-iid">{x.id}</span>
      <span className="mt-plan-itext">
        {wc ? <span className="mt-plan-iline"><span className="mt-plan-it">{x.text}</span><WorkChip wc={wc} x={x} t={t} now={now} /></span> : <span className="mt-plan-it">{x.text}</span>}{/* P502: 일이 있으면 글 뒤에 칩(글이 길면 칩이 다음 줄로) */}
        {x.note ? <span className="mt-plan-inote">{x.note}</span> : null}
        {done ? <span className="mt-plan-inote" data-role="plan-item-done">{t('plan.checkedBy', { by: x.done.by === 'user' ? t('plan.who.user') : '@' + x.done.by, ago: agoText(x.done.at, now) })}</span> : x.snoozeUntil && x.snoozeUntil > now ? <span className="mt-plan-inote">{t('plan.snoozedUntil', { when: whenText(x.snoozeUntil, now) })}</span> : null}
      </span>
      <span className="mt-plan-iacts">
        <button type="button" className="mt-plan-ib" data-action="item-edit" title={t('plan.edit')} onClick={() => setEdit({ text: x.text, note: x.note || '' })}>✎</button>
        <button type="button" className="mt-plan-ib" data-action="item-rm" title={t('plan.remove')} onClick={() => op({ op: 'itemRm', id: x.id }, t('plan.removed', { id: x.id }))}>×</button>
      </span>
      <span className={`mt-plan-who ${x.who}`} data-role="plan-who">{t(`plan.who.${x.who}`)}</span>
    </div>
  );
}
function AddItem({ ms, t, op }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [who, setWho] = useState('user');
  const add = async () => { if (!text.trim()) return; const r = await op({ op: 'itemAdd', ms: ms.code, text: text.trim(), who }); if (r) { setText(''); setOpen(false); toast(t('plan.added', { id: (r.changed && r.changed[0] && r.changed[0].id) || ms.code })); } };
  if (!open) return <button type="button" className="mt-btn small" data-action="plan-add-open" onClick={() => setOpen(true)}>{t('plan.addItem')}</button>;
  return (
    <span className="mt-plan-add" data-role="plan-add">
      <input autoFocus className="mt-plan-input" data-field="plan-add-text" value={text} maxLength={300} placeholder={t('plan.addPh', { code: ms.code })} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') add(); if (e.key === 'Escape') setOpen(false); }} />
      <select className="mt-plan-sel" data-field="plan-add-who" value={who} onChange={(e) => setWho(e.target.value)}><option value="user">{t('plan.who.user')}</option><option value="head">{t('plan.who.head')}</option></select>
      <button type="button" className="mt-btn small primary" data-action="plan-add" disabled={!text.trim()} onClick={add}>{t('plan.add')}</button>
      <button type="button" className="mt-btn small ghost" data-action="plan-add-cancel" onClick={() => setOpen(false)}>×</button>
    </span>
  );
}

// ---------- P502: 항목의 일 칩, 멈춤 표, 깨우기 스위치 ----------
// 일 칩 "@w1 · 보고됨 +2". 누르면 그 세션으로(판에 없거나 같은 이름이 둘 이상이면 아무 일도 하지 않는다). title은 모든 일(최근 것부터)
function WorkChip({ wc, x, t, now }) {
  const sessions = useStore((st) => st.sessions);
  const target = useMemo(() => sessionFor(sessions.values(), wc), [sessions, wc]);
  const many = !target && wc.to && [...sessions.values()].filter((s) => (s.label || s.name) === wc.to || s.name === wc.to).length > 1;
  const lines = [t('planWork.chipTitle', { id: x.id }), ...wc.units.map((u) => t('planWork.unit', { to: u.to || '?', state: t(`planWork.state.${u.state}`), ago: u.at ? agoText(u.at, now) : '-' }) + (u.reopen ? t('planWork.reopenUnit') : ''))];
  if (wc.check) lines.splice(1, 0, t('planWork.roundTitle', wc.check)); // P508: 확인 횟수
  if (wc.state === 'held') lines.splice(1, 0, t('planWork.heldTitle')); // P508: 결정 기다림은 레인 관리자가 움직인다(사람 차례 아님)
  lines.push(target ? t('planWork.go', { to: wc.to }) : many ? t('planWork.ambiguous', { to: wc.to }) : t('planWork.closed', { to: wc.to }));
  const go = (e) => { e.stopPropagation(); if (!target) return; closePlanPanel(); const nav = getState().navigateTo; if (nav) nav(target); };
  return (
    <>
      {wc.reopened ? <span className="mt-plan-reopen" data-role="plan-reopen" data-count={wc.reopened} title={t('planWork.reopened', { n: wc.reopened })}>↺</span> : null}
      <button type="button" className={`mt-plan-work t-${wc.tone}${target ? '' : ' off'}`} data-role="plan-work" data-state={wc.state} data-tone={wc.tone} data-to={wc.to} data-more={wc.more || undefined} data-round={wc.check ? `${wc.check.round}/${wc.check.rounds}` : undefined} data-go={target ? '1' : '0'} aria-disabled={target ? undefined : 'true'} title={lines.join('\n')} onClick={go}>
        @{wc.to} · {t(`planWork.state.${wc.state}`)}{wc.check ? <span className="mt-plan-work-round" data-role="plan-work-round"> {wc.check.round}/{wc.check.rounds}</span> : null}{wc.more ? <span className="mt-plan-work-more">+{wc.more}</span> : null}
      </button>
    </>
  );
}
// 목표 판 머리의 멈춤 표(판이 stalled를 줄 때만)
function StallMark({ lane, t, now }) {
  const s = stallOf(lane);
  if (!s) return null;
  return <span className="mt-plan-mark head" data-role="plan-head-stall" data-why={s.why} title={t('planWork.stallTitle', { when: s.since ? agoText(s.since, now) : '-', why: t(`planWork.stallWhy.${s.why}`) })}>{t('planWork.stall')} · {t(`planWork.stallWhy.${s.why}`)}</span>;
}
// 깨우기 스위치(판이 drive 칸을 줄 때만). plan.drive { planId, on }
function DriveSwitch({ lane, t }) {
  const [busy, setBusy] = useState(false);
  if (!hasDrive(lane)) return null;
  const flip = async (on) => { setBusy(true); try { await planDrive(lane.planId, on); toast(t(on ? 'planWork.driveOn' : 'planWork.driveOff', { name: lane.name })); } catch (e) { fail(t, e); } setBusy(false); };
  return (
    <label className="mt-plan-drive" data-role="plan-drive" data-on={lane.drive ? '1' : '0'} title={t('planWork.driveTitle')}>
      <input type="checkbox" className="mt-switch" role="switch" data-field="plan-drive" checked={lane.drive} disabled={busy} onChange={(e) => flip(e.target.checked)} />
      <span>{t('planWork.drive')}</span>
    </label>
  );
}

// ---------- P505: 레인 계약 덩이, 마일스톤 기준 줄, 끝내기 확인 ----------
// 계약 덩이(목표 문장 아래): 줄이 있는 갈래만(하지 않는 것·제약·가정), 끝내는 때, 합의 표. 칸이 하나도 없으면 그리지 않는다(옛 레인은 지금 화면 그대로)
function Contract({ doc, t, op, now, lane = null }) {
  const c = contractOf(doc);
  const card = useStore((st) => agreeCardFor(st.decisions, lane ? lane.planId : null)); // P508: 관리자가 plan propose로 물은 열린 합의 카드(없으면 단추 없음)
  const [askSt, setAskSt] = useState(null); // P508: 합의를 한 번 더 묻는 상태 { key: 레인|카드, at }(다시 붙어도 같은 카드면 남는다)
  const askKey = agreeAskKey(lane ? lane.planId : null, card);
  const ask = askedAt(askSt, askKey); // 다른 레인·다시 물은 카드면 묻지 않은 것
  useEffect(() => { if (askSt && askSt.key !== askKey) setAskSt(null); }, [askSt, askKey]); // 단추가 사라지거나 대상이 바뀌면 버린다
  const setAsk = (at) => setAskSt(at == null ? null : { key: askKey, at });
  if (!c) return null;
  const a = c.agreed;
  return (
    <div className="mt-plan-contract" data-role="plan-contract">
      <div className="mt-plan-ct-top">
        <span className="dim">{t('planContract.head')}</span>
        {a ? <span className="mt-plan-agree ok" data-role="plan-agreed" data-state="agreed" title={t('planContract.agreedTitle', { when: a.at ? agoText(a.at, now) : '-', rev: a.rev ?? '-' })}>{t('planContract.agreed', { when: a.at ? agoText(a.at, now) : '-' })}</span>
          : <span className="mt-plan-agree need" data-role="plan-agreed" data-state="not" title={t('planContract.notAgreedTitle')}>{t('planContract.notAgreed')}</span>}
        {!a ? (card
          ? (ask == null ? <button type="button" className="mt-btn small" data-action="plan-agree" data-card={card.id} title={t('planContract.agreeTitle')} onClick={() => setAsk(Date.now())}>{t('planContract.agree')}</button> : null)
          : <span className="dim mt-plan-agree-wait" data-role="plan-agree-wait">{t('planContract.agreeWait')}</span>) : null}
      </div>
      {!a && card && ask != null ? <AgreeConfirm doc={doc} card={card} lane={lane} shownAt={ask} t={t} onNo={() => setAsk(null)} /> : null}
      {c.groups.map((g) => (
        <div key={g.kind} className="mt-plan-ct-group" data-role="plan-bounds" data-kind={g.kind}>
          <span className="mt-plan-ct-label">{t(`planContract.kind.${g.kind}`)}</span>
          <div className="mt-plan-ct-rows">{g.rows.map((b) => <Bound key={b.id} b={b} t={t} op={op} now={now} />)}</div>
        </div>
      ))}
      {c.stop ? (
        <div className="mt-plan-ct-group" data-role="plan-stop">
          <span className="mt-plan-ct-label">{t('planContract.stop')}</span>
          <div className="mt-plan-ct-rows"><div className="mt-plan-bound"><span className="mt-plan-bt">{c.stop}</span></div></div>
        </div>
      ) : null}
    </div>
  );
}
// 계약 줄 하나. 가정은 "거부"(한 줄 메모) → boundVeto, 거부된 줄은 줄 긋고 메모와 "되돌리기" → boundUnveto
function Bound({ b, t, op, now }) {
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false); // Enter를 거듭 눌러도 한 번만 보낸다(busy 상태는 다음 그리기까지 늦다)
  const run = async (o, ok) => { if (inflight.current) return; inflight.current = true; setBusy(true); const r = await op(o, ok); inflight.current = false; setBusy(false); if (r) setNote(null); };
  const v = b.vetoed && typeof b.vetoed === 'object' ? b.vetoed : null;
  return (
    <div className={`mt-plan-bound${v ? ' vetoed' : ''}`} data-role="plan-bound" data-bound={b.id} data-kind={b.kind} data-vetoed={v ? '1' : undefined}>
      <span className="mt-plan-bt">{b.text}</span>
      {b.why ? <span className="mt-plan-bwhy" data-role="plan-bound-why">{t('planContract.why', { why: b.why })}</span> : null}
      {v ? <span className="mt-plan-bveto" data-role="plan-bound-veto">{t('planContract.vetoed', { when: v.at ? agoText(v.at, now) : '-' })}{v.note ? ': ' + v.note : ''}</span> : null}
      {b.kind === 'assumed' ? (v
        ? <button type="button" className="mt-btn small ghost" data-action="bound-unveto" disabled={busy} onClick={() => run(unvetoOp(b.id), t('planContract.unvetoed', { id: b.id }))}>{t('planContract.undo')}</button>
        : note == null ? <button type="button" className="mt-btn small ghost mt-plan-veto" data-action="bound-veto" title={t('planContract.vetoTitle')} onClick={() => setNote('')}>{t('planContract.veto')}</button>
          : <span className="mt-plan-memo" data-role="bound-veto-memo">
            <input autoFocus className="mt-plan-input small" data-field="bound-veto-note" value={note} maxLength={200} placeholder={t('planContract.vetoPh')} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') run(vetoOp(b.id, note), t('planContract.vetoedToast', { id: b.id })); if (e.key === 'Escape') setNote(null); }} />
            <button type="button" className="mt-btn small" data-action="bound-veto-send" disabled={busy} onClick={() => run(vetoOp(b.id, note), t('planContract.vetoedToast', { id: b.id }))}>{t('planContract.veto')}</button>
            <button type="button" className="mt-btn small ghost" data-action="bound-veto-cancel" onClick={() => setNote(null)}>×</button>
          </span>) : null}
    </div>
  );
}
// P508: 목표 판에서 합의: 무엇에 합의하는지 한 줄로 보이고 한 번 더 묻는다 → 그 합의 카드에 "합의"로 답(할 일 카드의 보기 단추와 같은 decision.answer, 카드도 닫힘)
//   확인 단추는 첫 단추("합의", 머리 줄) 아래 줄의 글 뒤에 놓이고, 나타난 뒤 CONFIRM_GUARD_MS 동안은 누름을 받지 않는다(두 번 누름이 확인이 되지 않게)
function agreeParts(s, t) {
  const p = [t('planContract.agreeParts.out', { n: s.out }), t('planContract.agreeParts.must', { n: s.must }), t('planContract.agreeParts.assumed', { n: s.assumed }) + (s.vetoed ? ' (' + t('planContract.agreeParts.vetoed', { n: s.vetoed }) + ')' : '')];
  if (s.stop) p.push(t('planContract.agreeParts.stop'));
  if (s.ms) p.push(t('planContract.agreeParts.crits', { ms: s.ms, n: s.crits }));
  return p.join(' · ');
}
function AgreeConfirm({ doc, card, lane, shownAt, t, onNo }) {
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const go = async () => {
    if (inflight.current || !confirmArmed(shownAt)) return;
    const answer = agreeAnswerOf(card);
    if (!answer) return;
    inflight.current = true; setBusy(true);
    try { await answerDecision(card.id, answer); toast(t('planContract.agreeSent', { no: lane ? lane.no : '?', name: lane ? lane.name : '?' })); onNo(); }
    catch (e) { fail(t, e); }
    inflight.current = false; setBusy(false);
  };
  return (
    <div className="mt-plan-confirm mt-plan-okq" data-role="plan-agree-confirm" data-card={card.id} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onNo(); } }}>
      <span className="mt-plan-okq-t" data-role="plan-agree-what">{t('planContract.agreeQ', { parts: agreeParts(agreeSummary(doc), t) })}</span>
      <button type="button" className="mt-btn small primary" data-action="plan-agree-confirm" disabled={busy} title={t('planContract.agreeConfirmTitle')} onClick={go}>{t('planContract.agreeConfirm')}</button>
      <button type="button" className="mt-btn small ghost" data-action="plan-agree-cancel" aria-label={t('common.cancel')} onClick={onNo}>×</button>
    </div>
  );
}
// P508: "됐다"를 한 번 더 묻는 줄: 기준 글 한 줄 + [됐다로 확인] [×]. 글이 줄을 채워 확인 단추는 첫 단추와 다른 자리에 놓이고, 나타난 뒤 잠깐은 누름을 받지 않는다
function OkConfirm({ text, shownAt, busy, onYes, onNo, t, role, action }) {
  return (
    <span className="mt-plan-memo mt-plan-okq" data-role={role}>
      <span className="mt-plan-okq-t" title={text}>{text}</span>
      <button type="button" className="mt-btn small primary" data-action={action} disabled={busy} title={t('planContract.okConfirmTitle')} onClick={() => { if (confirmArmed(shownAt)) onYes(); }}>{t('planContract.okConfirm')}</button>
      <button type="button" className="mt-btn small ghost" data-action={action + '-cancel'} aria-label={t('common.cancel')} onClick={onNo}>×</button>
    </span>
  );
}
const CRIT_MARK = { open: '○', pass: '✓', fail: '✕', blocked: '‖' };
// 기준 줄: 상태 표, 글, 확인 방법, 근거, 스스로 확인, 누가·언제. 사람 몫 열린 기준은 됐다 / 안 됐다(메모) → critCheck
export function Crit({ c, t, op, now, lane, readOnly = false, phone = false, kinds }) {
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false); // Enter·누름을 거듭해도 한 번만
  const [okSt, setOkSt] = useState(null); // P508: "됐다"를 한 번 더 묻는 상태 { key: 레인|기준|요청 시각, at }
  const okKey = critAskKey(lane ? lane.planId : null, c);
  const okAt = askedAt(okSt, okKey); // 다른 레인의 같은 기준 ID·다시 온 요청이면 묻지 않은 것
  useEffect(() => { if (okSt && okSt.key !== okKey) setOkSt(null); }, [okSt, okKey]); // 줄이 숨거나 대상이 바뀌면 버린다
  const setOkAt = (at) => setOkSt(at == null || okKey == null ? null : { key: okKey, at });
  const ask = critAsksUser(c) && !readOnly;
  const before = critBeforeAsk(c); // P508: 사람 몫 열린 기준인데 확인 요청 전(단추·사람 차례 색 없음)
  const rd = critReady(c) && (c.state || 'open') === 'open' ? c.ready : null;
  const check = async (ok, n) => { if (inflight.current) return; inflight.current = true; setBusy(true); const r = await op(critCheckOp(c.id, ok, n), t(ok ? 'planContract.okToast' : 'planContract.failToast', { id: c.id })); inflight.current = false; setBusy(false); if (r) { setNote(null); setOkAt(null); } };
  const by = c.by ? (c.by === 'user' ? t('plan.who.user') : '@' + c.by) : null;
  return (
    <div className={`mt-plan-crit s-${c.state}${critAsksUser(c) ? ' ask' : ''}${before ? ' before' : ''}${phone ? ' phone' : ''}`} data-role="plan-crit" data-crit={c.id} data-state={c.state} data-who={c.who || 'head'} data-self={c.self ? '1' : undefined} data-ask={c.who === 'user' && c.state === 'open' ? (rd ? 'ready' : 'before') : undefined}>
      <span className="mt-plan-cmark" data-role="plan-crit-state" title={t(`planContract.state.${c.state}`)}><i aria-hidden="true">{CRIT_MARK[c.state]}</i>{t(`planContract.state.${c.state}`)}</span>
      <span className="mono dim mt-plan-iid">{c.id}</span>
      <span className="mt-plan-ctext">
        <span className="mt-plan-ct">{c.text}</span>
        {c.check ? <span className="mt-plan-ccheck" data-role="plan-crit-check">{t('planContract.check', { check: c.check })}</span> : null}
        {c.note ? <span className="mt-plan-ccheck" data-role="plan-crit-note">{c.note}</span> : null}
        {rd && rd.note ? <span className="mt-plan-ccheck mt-plan-ready" data-role="plan-crit-ready">{t('planContract.readyNote', { note: rd.note })}</span> : null}
        {(Array.isArray(c.evidence) && c.evidence.length) || c.self || by ? (
          <span className="mt-plan-cmeta">
            {(c.evidence || []).map((ev, i) => <Evidence key={i} ev={ev} lane={lane} t={t} phone={phone} kinds={kinds} />)}
            {c.self ? <span className="mt-plan-self" data-role="plan-crit-self" title={t('planContract.selfTitle')}>{t('planContract.self')}</span> : null}
            {by ? <span className="dim" data-role="plan-crit-by">{by}{c.at ? ' · ' + agoText(c.at, now) : ''}</span> : null}
          </span>
        ) : null}
        {rd ? <span className="mt-plan-cmeta dim" data-role="plan-crit-ready-by">{t('planContract.ready', { by: rd.by ? (rd.by === 'user' ? t('plan.who.user') : '@' + rd.by) : '-', when: rd.at ? agoText(rd.at, now) : '-' })}</span> : null}
        {ask && note == null && okAt != null ? <OkConfirm text={c.text} shownAt={okAt} busy={busy} onYes={() => check(true)} onNo={() => setOkAt(null)} t={t} role="crit-ok-confirm" action="crit-ok-confirm" /> : null}
        {ask && note != null ? (
          <span className="mt-plan-memo" data-role="crit-fail-memo">
            <input autoFocus className="mt-plan-input small" data-field="crit-fail-note" value={note} maxLength={200} placeholder={t('userTasks.notePh')} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') check(false, note); if (e.key === 'Escape') setNote(null); }} />
            <button type="button" className="mt-btn small" data-action="crit-fail-send" disabled={busy} onClick={() => check(false, note)}>{t('userTasks.fail')}</button>
            <button type="button" className="mt-btn small ghost" data-action="crit-fail-cancel" onClick={() => setNote(null)}>×</button>
          </span>
        ) : null}
      </span>
      {ask && note == null && okAt == null ? (
        <span className="mt-plan-cacts">
          <button type="button" className="mt-btn small primary" data-action="crit-ok" disabled={busy} onClick={() => setOkAt(Date.now())}>{t('userTasks.ok')}</button>
          <button type="button" className="mt-btn small" data-action="crit-fail" disabled={busy} onClick={() => setNote('')}>{t('userTasks.fail')}</button>
        </span>
      ) : null}
      {before ? <span className="mt-plan-before" data-role="plan-crit-before" title={t('planContract.beforeAskTitle')}>{t('planContract.beforeAsk')}</span> : null}
      <span className={`mt-plan-who ${c.who === 'user' ? 'user' : 'head'}`} data-role="plan-who">{t(`plan.who.${c.who === 'user' ? 'user' : 'head'}`)}</span>
    </div>
  );
}
// 근거 파일이 있는지 창 main(P393 pathStat)에 묻는다: 마일스톤을 펼칠 때·경로가 바뀔 때 한 번(그릴 때마다 묻지 않는다). → undefined(물을 것 없음·PC 아님) | null(묻는 중) | { 경로: kind }
function useEvidenceKinds(crits, lane) {
  const root = useStore((st) => { const w = (st.workspaces || []).find((x) => x && x.key === (lane && lane.wsKey)); return w ? w.root || w.path || null : null; });
  const canOpen = typeof window !== 'undefined' && !!(window.mt && window.mt.pathOpen && window.mt.pathStat);
  const paths = evidencePaths(crits, { root, canOpen });
  const key = paths.join('\n');
  const [kinds, setKinds] = useState(null);
  useEffect(() => {
    if (!key) return undefined;
    let off = false; setKinds(null);
    const list = key.split('\n');
    window.mt.pathStat(list).then((ks) => { if (!off) setKinds(Object.fromEntries(list.map((p, i) => [p, (ks && ks[i]) || null]))); }).catch(() => { if (!off) setKinds({}); });
    return () => { off = true; };
  }, [key]);
  return key ? kinds : undefined;
}
// 근거 칩: 누르면 그 세션 / 기록 보기 / PC에서 열기. 갈 곳이 없으면 흐린 단추와 title(오류를 내지 않는다). 휴대폰은 글만
function Evidence({ ev, lane, t, phone, kinds }) {
  const sessions = useStore((st) => st.sessions);
  const root = useStore((st) => { const w = (st.workspaces || []).find ? (st.workspaces || []).find((x) => x && x.key === (lane && lane.wsKey)) : null; return w ? w.root || w.path || null : null; });
  const canOpen = !phone && typeof window !== 'undefined' && !!(window.mt && window.mt.pathOpen);
  const to = useMemo(() => evidenceTarget(ev, { lane, sessions: sessions.values(), root, canOpen, kinds }), [ev, lane, sessions, root, canOpen, kinds]);
  const label = evidenceLabel(ev);
  if (phone) return <span className="mt-plan-ev text" data-role="plan-evidence" data-kind={ev.kind} data-act="none">{ev.kind === 'unit' ? '⚑ ' : '▤ '}{label}</span>; // 휴대폰은 글만
  const title = [ev.kind === 'unit' ? t('planContract.evUnit', { ref: ev.ref }) : t('planContract.evFile', { ref: ev.ref }), ev.note || null, to.act ? t(`planContract.evGo.${to.act}`) : to.missing ? t('planContract.evMissing') : t('planContract.evNone')].filter(Boolean).join('\n');
  const go = async (e) => {
    e.stopPropagation();
    if (to.act === 'session') { closePlanPanel(); const nav = getState().navigateTo; if (nav) nav(to.sessionId); }
    else if (to.act === 'record') setRecordView({ sessionId: null, unitId: to.unitId, file: to.file });
    else if (to.act === 'path') { try { const r = await window.mt.pathOpen({ path: to.path, how: 'open' }); if (r && r.ok === false) toast(t('planContract.evBlocked', { ref: label }), 'error'); } catch { toast(t('planContract.evBlocked', { ref: label }), 'error'); } }
  };
  return <button type="button" className={`mt-plan-ev${to.act ? '' : ' off'}`} data-role="plan-evidence" data-kind={ev.kind} data-act={to.act || 'none'} data-missing={to.missing ? '1' : undefined} aria-disabled={to.act ? undefined : 'true'} title={title} onClick={go}>{ev.kind === 'unit' ? '⚑ ' : '▤ '}{label}</button>;
}
// 통과 안 된 기준이 남은 끝내기: 남은 것을 보이고 한 번 더 묻는다 → msDone { code, confirm: true }
function FinishConfirm({ left, m, t, onYes, onNo }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-plan-confirm" data-role="plan-finish-confirm" data-ms={m.code} data-count={left.length}>
      <div>{t('planContract.finishQ', { code: m.code, n: left.length })}</div>
      {left.length ? <ul className="mt-plan-left">{left.map((c) => <li key={c.id} data-crit={c.id}><span className={`mt-plan-cmark s-${c.state}`}><i aria-hidden="true">{CRIT_MARK[c.state]}</i>{t(`planContract.state.${c.state}`)}</span> <span className="mono dim">{c.id}</span> {c.text}</li>)}</ul> : null}
      <div className="mt-plan-confirm-acts">
        <button type="button" className="mt-btn small" data-action="plan-ms-done-confirm" disabled={busy} onClick={async () => { setBusy(true); await onYes(); setBusy(false); }}>{t('planContract.finishAnyway')}</button>
        <button type="button" className="mt-btn small ghost" data-action="plan-ms-done-cancel" onClick={onNo}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}
// 통과 안 된 기준을 남기고 닫은 마일스톤: ms.closedWhy { why, open: [기준 ID], by, at }(다시 열면 판이 지운다). 사람이 확인하고 닫으면 why가 비어 있다(까닭 줄 없이)
function ClosedWhy({ cw, crits, t, now }) {
  const ids = Array.isArray(cw.open) ? cw.open : [];
  return (
    <div className="mt-plan-closedwhy" data-role="plan-closed-why" data-count={ids.length}>
      <div>{cw.why ? t('planContract.closedWhy', { why: cw.why }) : t('planContract.closedOpen')}<span className="dim">{cw.by ? ' · ' + (cw.by === 'user' ? t('plan.who.user') : '@' + cw.by) : ''}{cw.at ? ' · ' + agoText(cw.at, now) : ''}</span></div>
      {ids.length ? <ul className="mt-plan-left">{ids.map((id) => { const c = crits.find((x) => x.id === id); return <li key={id} data-crit={id}><span className="mono dim">{id}</span> {c ? c.text : ''}</li>; })}</ul> : null}
    </div>
  );
}

// ---------- 할 일 목록의 가상 "실행" 카드 ----------
export function usePlanCards(now) {
  const lanes = useLanes();
  return useMemo(() => planCards(lanes, now), [lanes, now]);
}
// P505: 사람 몫 기준 카드(source 'crit')는 CritCardRow, 항목 카드는 지금 그대로
export function PlanCardRow(props) { return props.c.source === 'crit' ? <CritCardRow {...props} /> : <ItemCardRow {...props} />; }
function ItemCardRow({ c, onGo, t, say = null }) {
  const [busy, setBusy] = useState(false);
  const [snz, setSnz] = useState(false);
  const tell = (long, short, level) => (say ? say(long, short, level) : toast(long, level));
  const did = async (e) => {
    setBusy(true);
    try { await planOp(c.planId, checkOp(c.itemId, true), 'foryou'); tell(t('plan.card.didToast', { lane: c.lane, id: c.itemId }), t('plan.card.didShort')); }
    catch (er) { tell(t('plan.fail', { error: errText(er) }), t('plan.fail', { error: errText(er) }), 'error'); setBusy(false); }
  };
  const snooze = async (until) => {
    setBusy(true);
    try { await planOp(c.planId, snoozeOp(c.itemId, until), 'foryou'); tell(t('plan.card.snoozed', { id: c.itemId, when: whenText(until) }), t('userTasks.s.snoozed', { when: whenText(until) })); }
    catch (er) { tell(t('plan.fail', { error: errText(er) }), t('plan.fail', { error: errText(er) }), 'error'); setBusy(false); }
  };
  const tm = snoozeTimes();
  return (
    <div className="mt-dc-row k-plan" data-role="plan-card" data-plan={c.planId} data-item={c.itemId} data-session={c.ownerId || undefined}>
      <div className="mt-dc-line">
        {c.ownerId ? <button type="button" className="mt-dc-name" data-action="decision-go" onClick={() => onGo(c.ownerId)}>@{c.ownerName || '?'}</button> : <span className="mt-dc-name dim">{t('plan.noManager')}</span>}
        {c.wsKey ? <span className="mt-chip-ws">{c.workspace || wsName(c.wsKey)}</span> : null}
        <span className="mt-ut-kind k-plan" data-role="decision-kind" data-kind="plan">{t('plan.card.kind')}</span>
        <span className="mt-plan-mstag" data-role="plan-card-ms">{c.lane} · {c.ms}</span>
      </div>
      <div className="mt-dc-q" data-role="decision-question"><span className="mono dim">{c.itemId}</span> {c.text}</div>
      <div className="mt-dc-why">{c.ms}{c.msTitle ? ' · ' + c.msTitle : ''}{c.note ? ' · ' + c.note : ''}</div>
      <div className="mt-ut-acts">
        <button type="button" className="mt-btn small primary" data-action="plan-card-done" disabled={busy} title={t('plan.card.didTitle')} onClick={did}>{t('plan.card.did')}</button>
        <button type="button" className="mt-btn small" data-action="plan-card-board" data-plan-anchor="1" onClick={(e) => openPlanBoard(c.planId, e.currentTarget)}>{t('plan.card.board')}</button>
        {snz ? <span className="mt-ut-snooze" data-role="snooze-menu">
          <button type="button" className="mt-btn small" data-action="snooze-hour" disabled={busy} onClick={() => snooze(tm.hour)}>{t('userTasks.snoozeHour')}</button>
          <button type="button" className="mt-btn small" data-action="snooze-morning" disabled={busy} onClick={() => snooze(tm.morning)}>{t('userTasks.snoozeMorning')}</button>
          <button type="button" className="mt-btn small ghost" data-action="snooze-cancel" onClick={() => setSnz(false)}>×</button>
        </span> : <button type="button" className="mt-btn small ghost" data-action="plan-card-snooze" disabled={busy} onClick={() => setSnz(true)}>{t('userTasks.snooze')}</button>}
      </div>
    </div>
  );
}
export function PlanMoreLine({ m, t }) {
  return (
    <div className="mt-plan-more" data-role="plan-card-more" data-plan={m.planId} data-count={m.n}>
      <span><b>{m.workspace} {m.lane} {m.ms}</b> {t(m.crits ? 'planContract.more' : 'plan.card.more', { n: m.n })}</span>
      <button type="button" className="mt-btn small" data-action="plan-card-board" data-plan-anchor="1" onClick={(e) => openPlanBoard(m.planId, e.currentTarget)}>{t('plan.card.board')}</button>
    </div>
  );
}

// P505: 사람 몫 기준 카드: 기준 글, 확인 방법, 됐다 / 안 됐다(메모) → plan.op critCheck, 목표 판, 미루기 → plan.op snooze(기준 ID). 항목 카드와 같은 자리
function CritCardRow({ c, onGo, t, say = null }) {
  const [busy, setBusy] = useState(false);
  const [snz, setSnz] = useState(false);
  const [note, setNote] = useState(null);
  const [okAt, setOkAt] = useState(null); // P508: "됐다"를 한 번 더 묻는 줄이 나타난 때
  const lane = useStore((st) => st.plans.get(c.planId)) || null; // P508: 근거 칩(일 근거는 그 레인의 일 칸으로 세션을 찾는다)
  const evs = Array.isArray(c.evidence) ? c.evidence : [];
  const kinds = useEvidenceKinds(evs.length ? [{ evidence: evs }] : [], lane);
  const inflight = useRef(false); // Enter를 거듭 눌러도 한 번만(답하면 카드가 사라진다)
  const tell = (long, short, level) => (say ? say(long, short, level) : toast(long, level));
  const run = async (o, long, short) => {
    if (inflight.current) return; inflight.current = true;
    setBusy(true);
    try { await planOp(c.planId, o, 'foryou'); tell(long, short); }
    catch (er) { tell(t('plan.fail', { error: errText(er) }), t('plan.fail', { error: errText(er) }), 'error'); setBusy(false); inflight.current = false; }
  };
  const tm = snoozeTimes();
  return (
    <div className="mt-dc-row k-plan k-crit" data-role="plan-card" data-source="crit" data-plan={c.planId} data-crit={c.critId} data-session={c.ownerId || undefined}>
      <div className="mt-dc-line">
        {c.ownerId ? <button type="button" className="mt-dc-name" data-action="decision-go" onClick={() => onGo(c.ownerId)}>@{c.ownerName || '?'}</button> : <span className="mt-dc-name dim">{t('plan.noManager')}</span>}
        {c.wsKey ? <span className="mt-chip-ws">{c.workspace || wsName(c.wsKey)}</span> : null}
        <span className="mt-ut-kind k-check" data-role="decision-kind" data-kind="crit">{t('userTasks.kind.check')}</span>
        <span className="mt-plan-mstag" data-role="plan-card-ms">{c.lane} · {c.ms}</span>
      </div>
      <div className="mt-dc-q" data-role="decision-question"><span className="mono dim">{c.critId}</span> {c.text}</div>
      {c.check ? <div className="mt-dc-why" data-role="plan-card-check">{t('planContract.check', { check: c.check })}</div> : null}
      {c.note ? <div className="mt-dc-why mt-plan-ready" data-role="plan-card-ready">{t('planContract.readyNote', { note: c.note })}</div> : null}
      {evs.length ? <div className="mt-plan-cmeta" data-role="plan-card-evidence">{evs.map((ev, i) => <Evidence key={i} ev={ev} lane={lane} t={t} phone={false} kinds={kinds} />)}</div> : null}
      <div className="mt-dc-why">{c.ms}{c.msTitle ? ' · ' + c.msTitle : ''}</div>
      {okAt != null && note == null ? (
        <div className="mt-ut-acts" data-role="crit-card-ok-row">
          <OkConfirm text={c.text} shownAt={okAt} busy={busy} onYes={() => run(critCheckOp(c.critId, true), t('planContract.okCardToast', { lane: c.lane, id: c.critId }), t('userTasks.s.checkSent'))} onNo={() => setOkAt(null)} t={t} role="crit-card-ok-confirm" action="crit-card-ok-confirm" />
        </div>
      ) : note != null ? (
        <div className="mt-ut-acts" data-role="crit-card-memo">
          <input autoFocus className="mt-dc-input" data-field="crit-card-note" value={note} maxLength={200} placeholder={t('userTasks.notePh')} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') run(critCheckOp(c.critId, false, note), t('planContract.failCardToast', { lane: c.lane, id: c.critId }), t('userTasks.s.checkSent')); if (e.key === 'Escape') setNote(null); }} />
          <button type="button" className="mt-btn small" data-action="crit-card-fail-send" disabled={busy} onClick={() => run(critCheckOp(c.critId, false, note), t('planContract.failCardToast', { lane: c.lane, id: c.critId }), t('userTasks.s.checkSent'))}>{t('userTasks.fail')}</button>
          <button type="button" className="mt-btn small ghost" data-action="crit-card-fail-cancel" onClick={() => setNote(null)}>×</button>
        </div>
      ) : (
        <div className="mt-ut-acts">
          <button type="button" className="mt-btn small primary" data-action="crit-card-ok" disabled={busy} title={t('planContract.okTitle')} onClick={() => setOkAt(Date.now())}>{t('userTasks.ok')}</button>
          <button type="button" className="mt-btn small" data-action="crit-card-fail" disabled={busy} onClick={() => setNote('')}>{t('userTasks.fail')}</button>
          <button type="button" className="mt-btn small" data-action="plan-card-board" data-plan-anchor="1" onClick={(e) => openPlanBoard(c.planId, e.currentTarget)}>{t('plan.card.board')}</button>
          {snz ? <span className="mt-ut-snooze" data-role="snooze-menu">
            <button type="button" className="mt-btn small" data-action="snooze-hour" disabled={busy} onClick={() => run(snoozeOp(c.critId, tm.hour), t('plan.card.snoozed', { id: c.critId, when: whenText(tm.hour) }), t('userTasks.s.snoozed', { when: whenText(tm.hour) }))}>{t('userTasks.snoozeHour')}</button>
            <button type="button" className="mt-btn small" data-action="snooze-morning" disabled={busy} onClick={() => run(snoozeOp(c.critId, tm.morning), t('plan.card.snoozed', { id: c.critId, when: whenText(tm.morning) }), t('userTasks.s.snoozed', { when: whenText(tm.morning) }))}>{t('userTasks.snoozeMorning')}</button>
            <button type="button" className="mt-btn small ghost" data-action="snooze-cancel" onClick={() => setSnz(false)}>×</button>
          </span> : <button type="button" className="mt-btn small ghost" data-action="plan-card-snooze" disabled={busy} onClick={() => setSnz(true)}>{t('userTasks.snooze')}</button>}
        </div>
      )}
    </div>
  );
}
