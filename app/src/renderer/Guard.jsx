// P341: 폭주 감시의 창 쪽. 배지(캔버스 노드 머리·메모리 알약 줄), 폭주 할 일 카드의 몸통(Decisions.jsx DecisionRow가 kind guard면 부른다),
// 설정 › 세션 › 자원 쪽. 값은 자원 표본의 줄 guard(30초, 후보가 있으면 10초마다)와 카드의 guard 칸. 동작은 판 API guard.act { id | session, action }
//   (kill 그 프로세스 끄기 | pause 세션 일시정지 | resume 다시 돌리기 | sleep 재우기 | mute 30분 묻지 않기). 끄기는 한 번 더 눌러 확인한다.
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, toast } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { badgeParts, guardActions, whyParts, liveTop, rowOf, fmtMem, isPcCard, pcView, prioKey } from './lib/guard.js';
import { SetRow, Toggle } from './Settings.jsx';

const act = (p) => api.call('guard.act', p);
const fmtClock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// 배지. where: node | list. 멈춘 세션은 다시 돌리기 단추를 함께
export function GuardBadge({ sessionId, where = 'node' }) {
  const t = useT();
  const g = useStore((st) => { const r = rowOf(st.resources, sessionId); return r && r.guard ? r.guard : null; });
  const [busy, setBusy] = useState(false);
  if (!g) return null;
  const parts = badgeParts(g);
  if (!parts.length) return null;
  const text = parts.map((p) => t(p.key, p.vars)).join(' · ');
  const title = g.paused ? t('guard.pausedTitle', { time: fmtClock(g.paused.at) }) : t(g.kind === 'suspect' ? 'guard.suspectTitle' : g.bgOnly ? 'guard.heavyBgTitle' : 'guard.heavyTitle', { what: text, top: g.top ? `${g.top.name} (PID ${g.top.pid})` : '?' });
  const resume = async (e) => { e.stopPropagation(); e.preventDefault(); setBusy(true); try { await act({ session: sessionId, action: 'resume' }); toast(t('guard.resumed')); } catch (err) { toast(t('guard.fail', { error: errText(err) }), 'error'); } setBusy(false); };
  return (
    <span className={`mt-guard-badge ${where} k-${g.kind}${g.paused ? ' paused' : ''}`} data-role="guard-badge" data-kind={g.kind} data-paused={g.paused ? '1' : undefined} title={title} aria-label={title}>
      <i aria-hidden="true" />{text}
      {g.paused ? <button type="button" className="mt-guard-resume nodrag" data-action="guard-resume" disabled={busy} onClick={resume} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{t('guard.resume')}</button> : null}
    </span>
  );
}

// P392: PC 전체 CPU 100% 판 카드 몸통. 지금 값은 자원 표본의 pcCpu(이어지는 동안)와 cpu.systemPct. 보기는 가장 많이 쓰는 판 세션으로 가기와 30분 묻지 않기뿐
function PcBody({ d, t, onGo }) {
  const live = useStore((st) => (st.resources && st.resources.pcCpu) || null);
  const sys = useStore((st) => (st.resources && st.resources.cpu ? st.resources.cpu.systemPct : null));
  const [busy, setBusy] = useState(false);
  const v = pcView(d, live, sys);
  const mute = async () => { if (busy) return; setBusy(true); try { await act({ id: d.id, action: 'mute' }); toast(t('p392.muted')); } catch (e) { toast(t('guard.fail', { error: errText(e) }), 'error'); } setBusy(false); };
  return (
    <div className="mt-guard-body mt-pc-body" data-role="guard-body" data-scope="pc" data-eased={v.eased ? '1' : undefined}>
      <div className="mt-guard-why" data-role="guard-why">{v.eased ? t('p392.eased', { pct: v.pct }) : t('p392.why', { min: v.min, pct: v.pct })}</div>
      {v.top.length ? (
        <div className="mt-pc-top" data-role="pc-top">
          <div className="mt-pc-top-h dim">{t('p392.top')}</div>
          {v.top.map((x) => (
            <div key={x.pid} className="mt-guard-top mono" data-role="pc-top-row" data-pid={x.pid} data-board={x.sessionId ? '1' : undefined}>
              <b>{x.name}</b> · PID {x.pid} · CPU {x.cpuPct ?? '?'}% · {t(prioKey(x.prio))} · {x.sessionId ? `@${x.session}` : t('p392.outside')}
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-guard-hint" data-role="pc-reason">{t('p392.reason')}</div>
      <div className="mt-ut-acts mt-guard-acts">
        {v.go && onGo ? <button type="button" className="mt-btn small primary" data-action="pc-go" disabled={busy} onClick={() => onGo(v.go.sessionId)}>{t('p392.go', { name: v.go.name })}</button> : null}
        <button type="button" className="mt-btn small ghost" data-action="guard-mute" disabled={busy} title={t('p392.muteTitle')} onClick={mute}>{t('guard.act.mute')}</button>
      </div>
    </div>
  );
}

// 폭주 카드 몸통(머리는 Decisions.jsx CardHead). P392: PC 카드는 PcBody
export function GuardBody({ d, t, onGo = null }) {
  if (isPcCard(d)) return <PcBody d={d} t={t} onGo={onGo} />;
  return <SessionGuardBody d={d} t={t} />;
}
function SessionGuardBody({ d, t }) {
  const row = useStore((st) => rowOf(st.resources, d.sessionId));
  const canPause = useStore((st) => !!(st.resources && st.resources.guard && st.resources.guard.canPause));
  const s = useStore((st) => st.sessions.get(d.sessionId));
  const cores = useStore((st) => (st.resources && st.resources.cpu && st.resources.cpu.cores) || 1); // 줄의 CPU는 PC 전체 대비 → 코어 하나 대비로
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const g = d.guard || {};
  const paused = !!(g.paused || (row && row.guard && row.guard.paused));
  const top = liveTop(d, row);
  const sleepable = !!s && (s.kind || 'claude') !== 'shell' && s.state !== 'sleeping';
  const bgOnly = row && row.guard ? !!row.guard.bgOnly : !!g.bgOnly; // 지금 값 먼저
  const { acts, recommend } = guardActions(d, { canPause, paused, sleepable, top, bgOnly });
  const name = s ? s.name : d.name;
  const run = async (action) => {
    if (busy) return;
    if (action === 'kill' && !sure) { setSure(true); clearTimeout(timer.current); timer.current = setTimeout(() => setSure(false), 4000); return; }
    setBusy(true); setSure(false);
    try {
      const r = await act({ id: d.id, action, ...(action === 'kill' && top ? { pid: top.pid, created: top.created } : {}) });
      toast(t(`guard.done.${action}`, { name, proc: r && r.name ? r.name : top ? top.name : '' }));
    } catch (e) { toast(t('guard.fail', { error: errText(e) }), 'error'); }
    setBusy(false);
  };
  const live = row && row.guard && !row.guard.paused ? row.guard : g;
  return (
    <div className="mt-guard-body" data-role="guard-body" data-paused={paused ? '1' : undefined}>
      <div className="mt-guard-why" data-role="guard-why">{paused ? t('guard.pausedLine', { time: fmtClock(g.paused ? g.paused.at : row.guard.paused.at) }) : whyParts(live).map((p) => t(p.key, p.vars)).join(' · ')}</div>
      {bgOnly && !paused ? <div className="mt-guard-hint dim" data-role="guard-bgonly">{t('guard.bgOnly')}</div> : null}
      {top ? (
        <div className="mt-guard-top mono" data-role="guard-top" data-pid={top.pid}>
          <b>{top.name}</b> · PID {top.pid}{top.cpuPct != null && !paused ? <> · CPU {Math.round(top.cpuPct * cores)}%</> : null} · {fmtMem(top.memMB)}
          {top.agent ? <span className="mt-guard-agent" data-role="guard-agent">{t('guard.isAgent')}</span> : null}
        </div>
      ) : null}
      {recommend === 'sleep' && !paused ? <div className="mt-guard-hint" data-role="guard-hint">{t('guard.sleepHint')}</div> : null}
      <div className="mt-ut-acts mt-guard-acts">
        {acts.map((a) => (
          <button key={a} type="button" data-action={`guard-${a}`} disabled={busy}
            className={`mt-btn small${a === 'kill' ? (sure ? ' danger primary' : ' danger') : a === recommend || a === 'resume' ? ' primary' : a === 'mute' ? ' ghost' : ''}`}
            title={t(`guard.act.${a}Title`)} onClick={() => run(a)}>
            {a === 'kill' && sure ? t('guard.act.killSure', { proc: top ? top.name : '' }) : t(`guard.act.${a}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

// 설정 › 세션 › 자원
function GuardNum({ k, settings, schema, label, hint, child = true, dim = false }) {
  const t = useT();
  const [v, setV] = useState(null);
  const sc = (schema && schema[k]) || {};
  const save = async (value) => { try { await api.call('settings.set', { key: k, value }); setV(null); toast(t('guard.set.saved')); } catch (e) { toast(t('settings.saveFailed', { error: errText(e) }), 'error'); } };
  return (
    <SetRow id={k} name={t(label)} hint={t(hint, { n: sc.default ?? '' })} child={child} dim={dim}>
      <input type="number" className="mt-set-num" min={sc.min} max={sc.max} data-field={`setting-${k}`} value={v ?? settings[k] ?? sc.default ?? ''} onChange={(e) => setV(e.target.value)}
        onBlur={() => v != null && v !== '' && save(Number(v))} onKeyDown={(e) => { if (e.key === 'Enter' && v != null && v !== '') save(Number(v)); }} />
    </SetRow>
  );
}
// heavy: 무거운 작업 동시 실행 수(atrium heavy 슬롯, 1~8, 기본 2). Enter·초점 잃음에 범위 검증 후 저장, Esc는 되돌림
function HeavySlotsSetting({ settings, schema }) {
  const t = useT();
  const [v, setV] = useState(null);
  const saving = useRef(false);
  const sc = (schema && schema.heavySlots) || { min: 1, max: 8, default: 2 };
  const min = sc.min ?? 1, max = sc.max ?? 8, def = sc.default ?? 2;
  const cur = settings.heavySlots ?? def;
  const save = async () => {
    if (v == null || saving.current) return;
    const trimmed = String(v).trim();
    if (!trimmed) { setV(null); return; }
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < min || n > max) {
      toast(t('guard.set.heavySlotsRange', { min, max }), 'error');
      setV(null);
      return;
    }
    if (n === cur) { setV(null); return; }
    saving.current = true;
    try {
      await api.call('settings.set', { key: 'heavySlots', value: n });
      setV(null);
      toast(t('guard.set.heavySlotsSet', { n }));
    } catch (e) {
      toast(t('settings.saveFailed', { error: errText(e) }), 'error');
    } finally {
      saving.current = false;
    }
  };
  return (
    <SetRow id="heavySlots" role="heavy-slots-setting" name={t('guard.set.heavySlotsName')} hint={t('guard.set.heavySlotsHint', { n: def, min, max })} info={t('guard.set.heavySlotsNote')}>
      <input type="number" className="mt-set-num" min={min} max={max} data-field="setting-heavySlots" value={v ?? cur}
        onChange={(e) => setV(e.target.value)} onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          if (e.key === 'Escape' && v != null) { e.preventDefault(); e.stopPropagation(); setV(null); }
        }} />
    </SetRow>
  );
}
export function ResourcesTab({ settings, schema }) {
  const t = useT();
  const [adv, setAdv] = useState(false);
  const status = useStore((st) => (st.resources && st.resources.guard) || null);
  const save = async (key, value) => { try { await api.call('settings.set', { key, value }); toast(t(`guard.set.${key}${value ? 'On' : 'Off'}`)); } catch (e) { toast(t('settings.saveFailed', { error: errText(e) }), 'error'); } };
  const off = settings.guardDetect === false;
  return (
    <div className="mt-set-grid" data-role="resources-settings">
      <SetRow id="guardLowerPriority" name={t('guard.set.lowerName')} hint={t('guard.set.lowerHint')} info={t('guard.set.lowerNote')} role="guard-lower"><Toggle checked={settings.guardLowerPriority !== false} onChange={(v) => save('guardLowerPriority', v)} field="setting-guardLowerPriority" /></SetRow>
      <SetRow id="guardDetect" name={t('guard.set.detectName')} hint={t('guard.set.detectHint')} info={t('guard.set.detectNote')} role="guard-detect"><Toggle checked={!off} onChange={(v) => save('guardDetect', v)} field="setting-guardDetect" /></SetRow>
      {status && !status.canPause ? <div className="mt-guard-foldrow mt-set-note dim" data-role="guard-no-pause">{t('guard.set.noPause')}</div> : null}
      <div className="mt-guard-foldrow"><button type="button" className="mt-bot-fold" data-action="guard-advanced" aria-expanded={adv} onClick={() => setAdv(!adv)}>{adv ? '▾' : '▸'} {t('guard.set.advanced')}</button></div>
      {adv && <>
        <GuardNum k="guardMemGB" settings={settings} schema={schema} label="guard.set.memGB" hint="guard.set.memGBHint" dim={off} />
        <GuardNum k="guardGrowMin" settings={settings} schema={schema} label="guard.set.growMin" hint="guard.set.growMinHint" dim={off} />
        {settings.guardInstantX != null && <GuardNum k="guardInstantX" settings={settings} schema={schema} label="p348.instantX" hint="p348.instantXHint" dim={off} />}
      </>}
      {'heavySlots' in settings && settings.heavySlots != null && <HeavySlotsSetting settings={settings} schema={schema} />}
    </div>
  );
}
