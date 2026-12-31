// P211: 구독 사용량 화면. 위 막대 알약(메모리 알약 옆, 휴대폰은 위쪽 줄)과 펼침, 호출자 옆 남은 양, 90% 알림.
// 값은 백엔드 usage.get·usage.updated(store.usage). 움직임 없이 그린다(막대는 너비만, 전환 없음)
import { Fragment, useEffect, useRef, useState } from 'react';
import { useStore, getState } from './store.js';
import { api } from './api.js';
import { useT, t as tt } from './lib/i18n.js';
import { notifyAllowed } from './lib/multiclient.js';
import { extraRows, balanceOf, sourceKey, probingOf } from './lib/usage.js'; // P314: 펼침 아래쪽 줄, 묻는 중
import { remoteRows, remainingOn } from './lib/usage.js'; // P451: 원격 기계 묶음, 기계별 남은 양
import { MachineChip } from './MachineChip.jsx'; // P451
import { PROVIDERS, PROVIDER_NAME, pillOf, pillLine, repPart, repOrder, validRep, loadRep, saveRep, shownWindows, livePct, levelOf, spanOf, windowKey, creditOf, windowLabel, remainingOf, providerOfLauncher, alertText } from './lib/usage.js';
import { resetPassed, staleWin, shownAt, whyKey } from './lib/usage.js'; // usage-rework: 리셋 지남·낡음·못 읽은 까닭
import { KINDS } from './lib/kinds.js';
import { creditMode, creditPillText } from './lib/p255.js'; // P255: Codex 한도를 다 써서 크레딧을 쓰는 중이면 퍼센트 대신 남은 크레딧

function useNow(ms = 30000) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
const span = (t, ms) => { const s = spanOf(ms); return t(s.key, s.vars); };
const winName = (t, id) => windowLabel(id, t);
// P214: 보이는 창 이름. AGY의 gemini-5h·gemini-weekly도 5시간·주간(구독 이름 AGY 아래라 Gemini를 붙이지 않는다)
const kindName = (t, w) => (windowKey(w.kind) ? t(windowKey(w.kind)) : winName(t, w.id));

// 펼침: 바깥을 누르거나 Esc면 닫는다
function useDrop() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return [open, setOpen, ref];
}

// P256: pick(휴대폰 compact 펼침)이 있으면 구독 칸을 누를 수 있고 누르면 대표가 된다. rep = 지금 고른 대표
// P314: probing = 지금 하네스에 묻는 중
const srcText = (t, s) => (sourceKey(s) ? t(sourceKey(s)) : '');
// usage-rework: 창 한 줄. 값을 알면 막대와 %, 리셋이 지났으면 "—"와 "리셋됨 · 새 값 모름"(0%가 아니다), 없는 창은 "없음",
//   한 시간 넘은 값은 흐리게. 풍선에 창 이름·받은 때·출처
function WinRow({ w, e, now }) {
  const t = useT();
  const p = livePct(w, now);
  const none = w.state === 'none';
  const passed = resetPassed(w, now);
  const stale = !none && staleWin(w, e, now);
  const at = typeof w.at === 'number' ? w.at : e && typeof e.at === 'number' ? e.at : null;
  const tip = [w.id, at != null ? t('usage.staleTitle', { span: span(t, now - at) }) : null, srcText(t, w.source)].filter(Boolean).join(' · ');
  const reset = none ? t('usage.noneInPlan') : passed ? t('usage.resetUnknown') : w.resetsAt ? t('usage.resetIn', { span: span(t, w.resetsAt - now) }) : '';
  return (
    <div className={`mt-usage-win lv-${levelOf(p)}${stale ? ' stale' : ''}${none ? ' none' : ''}`} data-role="usage-window" data-window={w.id} data-pct={p == null ? '' : Math.round(p)} data-state={none ? 'none' : passed ? 'reset' : 'known'} data-stale={stale ? '1' : '0'} data-source={w.source || ''} title={tip}>
      <span className="mt-usage-wname" title={w.id}>{kindName(t, w)}</span>
      <span className="mt-usage-bar" aria-hidden="true"><span style={{ width: `${p == null ? 0 : Math.max(0, Math.min(100, p))}%` }} /></span>
      <span className="mt-usage-pct mono">{p == null ? t('usage.unknownPct') : `${Math.round(p)}%`}</span>
      <span className="mt-usage-reset dim"><span>{reset}</span>{stale && !none && at != null ? <span>{t('usage.ago', { span: span(t, now - at) })}</span> : null}</span>
    </div>
  );
}
const Why = ({ why }) => { const t = useT(); const k = whyKey(why); return k ? <div className="mt-usage-why dim" data-role="usage-why" data-why={why}>{t(k)}</div> : null; };
const Probing = ({ on }) => { const t = useT(); return on ? <span className="mt-usage-probing dim" data-role="usage-probing">{t('usageProbe.probing')}</span> : null; };
function ProviderBlock({ k, e, now, pick = null, rep = null, probing = false, why = null }) {
  const t = useT();
  const wins = shownWindows(k, e, { all: true }); // P214: AGY는 Gemini 5시간·주간만. 보일 창이 없으면 모름과 같다. P314: Claude 모델별 주간도
  const on = !!pick && rep === k;
  const tap = pick ? { role: 'button', tabIndex: 0, 'aria-pressed': on, 'data-rep': on ? '1' : undefined, title: t('phoneHead.repHint'), onClick: () => pick(k), onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(k); } } } : {};
  const mark = on ? <span className="mt-usage-rep" data-role="usage-rep">{t('phoneHead.rep')}</span> : null;
  if (!e || !wins.length) return (
    <div className={`mt-usage-prov unknown${pick ? ' pickable' : ''}${on ? ' rep' : ''}`} data-role="usage-provider" data-provider={k} {...tap}>
      <div className="mt-usage-head"><b>{PROVIDER_NAME[k]}</b>{mark}<span className="dim">{t('usage.unknown')}</span><Probing on={probing} /></div>
      <div className="mt-usage-src dim">{t(`usage.unknownWhy.${k}`)}</div>
      <Why why={why} />
    </div>
  );
  const c = creditOf(e.credits);
  const at = shownAt(wins, e); // 보이지 않는 창(AGY의 3p)이 새로 와도 보이는 값의 받은 때를 적는다
  return (
    <div className={`mt-usage-prov${pick ? ' pickable' : ''}${on ? ' rep' : ''}`} data-role="usage-provider" data-provider={k} {...tap}>
      <div className="mt-usage-head"><b>{PROVIDER_NAME[k]}</b>{mark}{e.plan && <span className="mt-usage-plan">{e.plan}</span>}<span className="dim mt-usage-ago" title={new Date(at).toLocaleString()}>{t('usage.ago', { span: span(t, now - at) })}</span><Probing on={probing} /></div>
      {k === 'agy' && <div className="mt-usage-what dim" data-role="usage-what">{t('usage.agyWhat')}</div>}
      {wins.map((w) => <WinRow key={w.id} w={w} e={e} now={now} />)}
      {c && <div className="mt-usage-credit" data-role="usage-credit">{t(c.key, c.vars)}</div>}
      <div className="mt-usage-src dim">{srcText(t, e.source)}{e.model ? ` · ${e.model}` : ''}</div>
      <Why why={why} />
    </div>
  );
}

// P314: 펼침 아래쪽(알약 밖) 줄. 키로 읽는 잔액(DeepSeek·OpenRouter)
function ExtraBlock({ row, now, probing = false }) {
  const t = useT();
  const e = row.entry;
  const b = row.type === 'balance' ? balanceOf(e.balance) : null;
  return (
    <div className="mt-usage-prov mt-usage-extra" data-role="usage-extra" data-provider={row.provider} data-type={row.type}>
      <div className="mt-usage-head"><b>{row.type === 'balance' ? t('usageProbe.balanceName', { name: row.name }) : row.name}</b><span className="dim mt-usage-ago" title={new Date(e.at).toLocaleString()}>{t('usage.ago', { span: span(t, now - e.at) })}</span><Probing on={probing} /></div>
      {b ? <div className="mt-usage-credit" data-role="usage-balance">{t(b.key, b.vars)}</div> : shownWindows(row.provider, e, { all: true }).map((w) => <WinRow key={w.id} w={w} e={e} now={now} />)}
      <div className="mt-usage-src dim">{srcText(t, e.source)}</div>
    </div>
  );
}

// P451: 펼침의 원격 묶음. 기계마다 한 칸(기계 칩, AGY 로고, 이 PC AGY와 같은 창, 받은 때). 값이 없으면 흐린 한 줄, 끊겼으면 칩에 끊김 표시와 마지막 값
function RemoteBlock({ rows, now }) {
  const t = useT();
  const logo = KINDS.agy && KINDS.agy.logo;
  return (
    <div className="mt-usage-extras mt-usage-remote" data-role="usage-remote">
      <div className="mt-usage-extras-head dim">{t('p451.remoteHead')}</div>
      {rows.map((r) => {
        const e = r.entry;
        const has = !!(e && r.wins.length);
        return (
          <div key={r.name} className={`mt-usage-prov mt-usage-remote-row${has ? '' : ' unknown'}`} data-role="usage-remote-machine" data-machine={r.name} data-down={r.down ? '1' : '0'} data-empty={has ? '0' : '1'}>
            <div className="mt-usage-head">
              <MachineChip m={{ name: r.name, down: r.down, state: r.state, cwd: null }} t={t} where="usage" />
              {logo ? <img className="mt-usage-logo" src={logo} alt="AGY" draggable={false} /> : null}<b>{PROVIDER_NAME.agy}</b>
              {has && e.plan && <span className="mt-usage-plan">{e.plan}</span>}
              {has ? <span className="dim mt-usage-ago" title={new Date(e.at).toLocaleString()}>{t('usage.ago', { span: span(t, now - e.at) })}</span> : <span className="dim" data-role="usage-remote-none">{t('p451.noValue')}</span>}
            </div>
            {has && r.wins.map((w) => <WinRow key={w.id} w={w} e={e} now={now} />)}
          </div>
        );
      })}
    </div>
  );
}

// 위 막대 알약(P214 한 줄 꼴): 구독마다 로고 하나 + 보이는 창 수치만 차례로(예 [로고] 6% 3%), 값마다 색, 테두리는 가장 높은 값의 색. 누르면 펼침
// compact(휴대폰 위쪽 줄): 대표 구독 하나의 로고와 보이는 창 수치들(예 [로고] 6% 3%). 구독별 값은 누르면 펼침에.
// P256: 대표는 기본 Claude, 펼침에서 구독을 누르면 바뀌고 기기에 기억한다(lib/usage.js repPart). 대표 자료가 없으면 다음 구독. 점·테두리 색은 전처럼 모든 구독 가운데 가장 높은 값
const lsOf = () => { try { return localStorage; } catch { return null; } };
// P414: view를 주면 그 값을 그린다(휴대폰 간소 페이지는 판 store 대신 mobile-store의 usage를 준다)
export function UsagePill({ compact = false, view = undefined }) {
  const t = useT();
  const boardV = useStore((st) => st.usage);
  const v = view !== undefined ? view : boardV;
  const now = useNow();
  const [open, setOpen, ref] = useDrop();
  const [rep, setRep] = useState(() => loadRep(lsOf()));
  const pickRep = (k) => { setRep(k); saveRep(lsOf(), k); };
  // P314: 펼칠 때 낡은 값을 하네스에 묻는다(Claude는 이때만). 답은 usage.updated로 온다. 옛 백엔드면 없다
  useEffect(() => { if (open) api.call('usage.refresh').catch(() => {}); }, [open]);
  if (!v) return null;
  const pill = pillOf(v, now);
  const line = pillLine(v, now);
  const credit = (k) => creditPillText(creditMode(v.providers && v.providers[k], now)); // P255
  const title = line.parts.map((x) => { const c = credit(x.provider); return `${x.name} ${x.wins.map((w) => `${kindName(t, w)} ${w.pct == null ? t('usage.unknownPct') : `${w.pct}%`}`).join(' · ')}${c ? ` · ${t(c.key, c.vars)}` : ''}`; }).join('\n') || t('usage.none'); // 풍선·aria-label에는 창 이름과 값을 남긴다
  const renderWins = (provider, wins) => {
    const c = credit(provider);
    if (c) return <span className="mt-usage-credit-v" data-role="usage-credit-pill">{t(c.key, c.vars)}</span>;
    return wins.map((w) => (
      <span key={w.id} className={`mono mt-usage-v lv-${w.level}${w.stale ? ' stale' : ''}`} data-window={w.id} data-pct={w.pct == null ? '' : w.pct} data-state={w.unknown ? 'reset' : 'known'}>{w.pct == null ? t('usage.unknownPct') : `${w.pct}%`}</span>
    ));
  };
  const compactPart = compact ? (repPart(v, rep, now) || (() => {
    for (const k of repOrder(rep)) { const x = line.parts.find((p) => p.provider === k); if (x) return { ...x, pct: '', picked: k === validRep(rep) }; }
    return null;
  })()) : null;
  return (
    <div className="mt-drop" ref={ref}>
      <button className={`mt-cp usage lv-${pill.level}${open ? ' on' : ''}${compact ? ' compact' : ' line'}`} title={title} aria-label={title} data-role="usage" data-level={pill.level} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {compact && <span className={`mt-usage-dot lv-${pill.level}`} aria-hidden="true" />}
        {compact && compactPart ? (
          <span className="mt-usage-part" data-role="usage-rep-part" data-provider={compactPart.provider} data-pct={compactPart.pct} data-picked={compactPart.picked ? '1' : '0'}>
            {KINDS[compactPart.provider] && KINDS[compactPart.provider].logo ? <img className="mt-usage-logo" src={KINDS[compactPart.provider].logo} alt={compactPart.name} draggable={false} /> : <span className="mt-usage-repname dim">{compactPart.name}</span>}
            {renderWins(compactPart.provider, compactPart.wins)}
          </span>
        ) : !compact && line.parts.length ? line.parts.map((x, i) => (
          <Fragment key={x.provider}>
            {i > 0 && <span className="mt-usage-sep" aria-hidden="true" />}
            <span className="mt-usage-part line" data-provider={x.provider} data-pct={x.wins.some((w) => w.pct != null) ? Math.max(...x.wins.filter((w) => w.pct != null).map((w) => w.pct)) : ''}>
              {KINDS[x.provider] && KINDS[x.provider].logo ? <img className="mt-usage-logo" src={KINDS[x.provider].logo} alt={x.name} draggable={false} /> : <span className="dim">{x.name}</span>}
              {renderWins(x.provider, x.wins)}
            </span>
          </Fragment>
        )) : <span className="dim">{t('usage.label')}</span>}
      </button>
      {open && (
        <div className="mt-dropdown mt-usage-list" data-role="usage-list">
          <div className="mt-dropdown-head"><span>{t('usage.head')}</span></div>
          {compact && <div className="mt-usage-pickhint dim" data-role="usage-pick-hint">{t('phoneHead.repHint')}</div>}
          {PROVIDERS.map((k) => <ProviderBlock key={k} k={k} e={v.providers ? v.providers[k] : null} now={now} pick={compact ? pickRep : null} rep={compact ? rep : null} probing={probingOf(v, k)} why={v.why ? v.why[k] : null} />)}
          {(() => { const rows = remoteRows(v); return rows.length ? <RemoteBlock rows={rows} now={now} /> : null; })()}
          {(() => { const rows = extraRows(v); return rows.length ? <div className="mt-usage-extras" data-role="usage-extras"><div className="mt-usage-extras-head dim">{t('usageProbe.extrasHead')}</div>{rows.map((r) => <ExtraBlock key={r.provider} row={r} now={now} probing={probingOf(v, r.provider)} />)}</div> : null; })()}
          <div className="mt-usage-foot dim" data-role="usage-alerts">{v.alertsOn === false ? t('usage.alertsOff') : remoteRows(v).length ? t('p452.alertsOnRemote') : t('usage.alertsOn')}</div>
        </div>
      )}
    </div>
  );
}

// 호출자 옆 남은 양(작게). 그 호출자가 구독을 쓰지 않거나 모르면 아무것도 그리지 않는다
// P451: machine이면 그 원격 기계의 값(새 세션 창의 기계 칸)
export function useUsageLeft(l, machine = null) {
  const v = useStore((st) => st.usage);
  const p = providerOfLauncher(l);
  return p ? remainingOn(v, p, machine) : null;
}
export function UsageLeft({ l, compact = false, machine = null }) {
  const t = useT();
  const r = useUsageLeft(l, machine);
  if (!r) return null;
  return <span className={`mt-usage-left lv-${r.level}${compact ? ' compact' : ''}`} data-role="usage-left" data-pct={r.pct} title={t('usage.leftTitle', { pct: r.pct, win: winName(t, r.window) })}>{compact ? r.pct : t('usage.left', { pct: r.pct })}</span>;
}
// 글로만(새 세션 창의 드롭다운 줄). 모르면 ''
export function usageLeftText(l, view = getState().usage) {
  const p = providerOfLauncher(l);
  const r = p ? remainingOf(view, p) : null;
  return r ? ` · ${tt('usage.left', { pct: r.pct })}` : '';
}

// 90% 알림: 백엔드가 창마다 리셋될 때까지 한 번 보낸다(usage.alert). 여러 창이 붙었으면 백엔드가 고른 클라이언트만 띄운다(P47)
export const usageAlerts = []; // 시험이 읽는다
export function startUsageAlerts() {
  api.on('usage.alert', (a) => {
    const x = alertText(a);
    const title = tt(x.title.key, x.title.vars);
    const body = [winName(tt, x.window), x.reset ? tt('usage.resetIn', { span: tt(x.reset.key, x.reset.vars) }) : null].filter(Boolean).join(' · ');
    const peer = notifyAllowed(getState().peers);
    const rec = { at: Date.now(), ...a, title, body, notify: peer.allowed };
    usageAlerts.push(rec); if (usageAlerts.length > 20) usageAlerts.shift();
    if (!peer.allowed || !window.mt || !window.mt.notify) return;
    window.mt.notify({ sessionId: null, key: `usage|${a.key}`, title, body }).then((r) => { rec.result = r; }).catch((e) => { rec.result = { shown: false, reason: e.message }; });
  });
}
