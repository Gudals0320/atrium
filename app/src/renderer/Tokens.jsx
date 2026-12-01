// P415: 설정 › 토큰 사용량. 이 PC의 하네스 기록에서 하네스 → 모델마다 쓴 토큰(입력·출력·캐시 읽기·캐시 쓰기)·응답·세션과 합계, 캐시 히트율.
// 쪽을 열 때 tokens.get(낡았으면 백엔드 worker가 고치기 시작), 열려 있는 동안 60초마다 다시, 닫을 때 tokens.close(고치던 것을 멈춘다).
// 고치는 동안 tokens.progress(n/m 파일)와 중간 합(tokens.updated partial: 최근 파일부터 읽은 데까지)을 보인다. 움직임 없이 그린다(막대는 너비만)
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useT, getLanguage } from './lib/i18n.js';
import { TOKEN_PERIODS, DEFAULT_PERIOD, REFRESH_MS, kindLabel, kindColor, fmtTok, fmtExact, hitRate, fmtRate, perResponse, progressOf, periodOf, missingKinds, idleKinds, dailyBars, shortDay, shareOf, minutesAgo } from './lib/tokens-view.js';

const COLS = ['n', 'in', 'out', 'cr', 'cw', 'sum'];

function Num({ v, k }) {
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  return <span className="mt-tok-num" data-col={k} title={fmtExact(v, loc)}>{k === 'n' ? fmtExact(v, loc) : fmtTok(v)}</span>;
}
function Rate({ r }) {
  const t = useT();
  const x = hitRate(r);
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const title = x == null ? t('p415.hitNone') : t('p415.hitTitle', { cr: fmtExact(r.cr, loc), in: fmtExact(r.in, loc), cw: fmtExact(r.cw, loc), pct: (x * 100).toFixed(1) });
  return <span className={'mt-tok-rate' + (x == null ? ' none' : '')} data-col="hit" data-value={x == null ? '' : x.toFixed(4)} title={title}>{fmtRate(x)}</span>;
}
// 표 한 줄(모델·하네스 합·전체 합)
function Row({ name, r, share, cls = '', color }) {
  const t = useT();
  const avg = perResponse(r);
  return (
    <tr className={'mt-tok-row ' + cls} data-model={cls === 'model' ? name : undefined}>
      <th scope="row" className="mt-tok-name" title={name}>{color && <i className="mt-tok-dot" style={{ background: color }} />}<span>{name}</span></th>
      {COLS.map((k) => <td key={k} title={k === 'n' && avg != null ? t('p415.avgTitle', { n: fmtTok(avg) }) : undefined}><Num v={r[k]} k={k} /></td>)}
      <td><Rate r={r} /></td>
      <td><Num v={r.s} k="n" /></td>
      <td className="mt-tok-share">{share != null && <span className="mt-tok-bar" title={share + '%'}><b style={{ width: share + '%' }} /></span>}</td>
    </tr>
  );
}
function Head() {
  const t = useT();
  return <thead><tr><th scope="col">{t('p415.col.model')}</th>{COLS.map((k) => <th key={k} scope="col">{t('p415.col.' + k)}</th>)}<th scope="col" title={t('p415.hitHead')}>{t('p415.col.hit')}</th><th scope="col">{t('p415.col.s')}</th><th scope="col" className="mt-tok-share">{t('p415.col.share')}</th></tr></thead>;
}

function Daily({ st, period }) {
  const t = useT();
  const bars = dailyBars(st, period);
  if (!bars || !bars.max) return null;
  return (
    <div className="mt-tok-daily" data-role="tokens-daily" aria-label={t('p415.daily')}>
      {bars.days.map((d) => (
        <div key={d.day} className="mt-tok-day" title={shortDay(d.day) + ' · ' + fmtTok(d.total) + (d.parts.length ? '\n' + d.parts.map((x) => kindLabel(x.kind) + ' ' + fmtTok(x.v)).join('\n') : '')}>
          <div className="mt-tok-col" style={{ height: Math.max(d.total ? 2 : 0, Math.round((d.total / bars.max) * 100)) + '%' }}>
            {d.parts.map((x) => <i key={x.kind} style={{ flexGrow: x.v, background: kindColor(x.kind) }} />)}
          </div>
          <span className="mt-tok-dlabel">{shortDay(d.day)}</span>
        </div>
      ))}
    </div>
  );
}

export function TokensTab() {
  const t = useT();
  const [st, setSt] = useState(null);
  const [err, setErr] = useState(null);
  const [period, setPeriod] = useState(DEFAULT_PERIOD);
  const [, setTick] = useState(0);
  const askRef = useRef(null);
  useEffect(() => {
    let live = true;
    const ask = (refresh = false) => api.call('tokens.get', refresh ? { refresh: true } : {}).then((v) => { if (live) { setSt(v); setErr(null); } }, (e) => { if (live) setErr(e && e.message ? e.message : String(e)); });
    ask();
    const iv = setInterval(() => { ask(); setTick((x) => x + 1); }, REFRESH_MS);
    const off1 = api.on('tokens.updated', (v) => { if (live) setSt(v); });
    const off2 = api.on('tokens.progress', (p) => { if (live) setSt((s) => (s ? { ...s, scanning: true, progress: p } : s)); });
    askRef.current = ask;
    return () => { live = false; clearInterval(iv); off1(); off2(); api.call('tokens.close').catch(() => {}); };
  }, []);
  const prog = progressOf(st);
  const view = periodOf(st, period);
  const missing = missingKinds(st, period);
  const idle = idleKinds(st, period);
  const ago = minutesAgo(st && st.at);
  return (
    <div className="mt-tok" data-role="tokens-settings" data-period={period} data-scanning={st && st.scanning ? '1' : '0'} data-partial={st && st.partial ? '1' : '0'}>
      <div className="mt-tok-bar-top">
        <span className="mt-seg-lang" role="radiogroup" aria-label={t('p415.period')} data-field="tokens-period" data-value={period}>
          {TOKEN_PERIODS.map((p) => <button key={p} type="button" role="radio" aria-checked={period === p} className={'mt-btn small' + (period === p ? ' primary' : ' ghost')} data-period={p} onClick={() => setPeriod(p)}>{t('p415.periods.' + p)}</button>)}
        </span>
        <span className="mt-tok-when dim" data-role="tokens-when">
          {st && st.scanning ? (prog ? t('p415.scanning', { done: fmtExact(prog.done), total: fmtExact(prog.total) }) : t('p415.scanStart')) : ago == null ? '' : ago === 0 ? t('p415.justNow') : t('p415.ago', { n: ago })}
        </span>
        <button type="button" className="mt-btn small ghost" data-action="tokens-refresh" disabled={!st || !st.on || !!st.scanning} title={t('p415.refreshTitle')} onClick={() => askRef.current && askRef.current(true)}>{t('p415.refresh')}</button>
      </div>
      {prog && <div className="mt-tok-progress" data-role="tokens-progress" title={prog.pct + '%'}><b style={{ width: prog.pct + '%' }} /></div>}
      {st && st.scanning && st.partial && <p className="mt-tok-note" data-role="tokens-partial">{t('p415.partial')}</p>}
      {err && <p className="mt-tok-note bad">{t('p415.failed', { error: err })}</p>}
      {st && st.error && !st.scanning && <p className="mt-tok-note bad">{t('p415.failed', { error: st.error })}</p>}
      {st && !st.on && <p className="mt-tok-note" data-role="tokens-off">{t('p415.off')}</p>}
      {!st && !err && <div className="dim">{t('settings.loading')}</div>}
      {view && <>
        <div className="mt-tok-tiles" data-role="tokens-total">
          {[['sum', view.total.sum], ['in', view.total.in], ['out', view.total.out], ['cr', view.total.cr], ['cw', view.total.cw]].map(([k, v]) => <div key={k} className={'mt-tok-tile' + (k === 'sum' ? ' main' : '')} data-col={k}><span>{t('p415.col.' + k)}</span><b title={fmtExact(v)}>{fmtTok(v)}</b></div>)}
          <div className="mt-tok-tile" data-col="hit"><span>{t('p415.col.hit')}</span><b><Rate r={view.total} /></b></div>
          <div className="mt-tok-tile" data-col="n"><span>{t('p415.col.n')}</span><b>{fmtExact(view.total.n)}</b></div>
          <div className="mt-tok-tile" data-col="s"><span>{t('p415.col.s')}</span><b>{fmtExact(view.total.s)}</b></div>
        </div>
        <Daily st={st} period={period} />
        {!view.kinds.length && <p className="mt-tok-note" data-role="tokens-empty">{t('p415.empty')}</p>}
        {view.kinds.map((k) => (
          <section key={k.kind} className="mt-tok-kind" data-kind={k.kind}>
            <h5><i className="mt-tok-dot" style={{ background: kindColor(k.kind) }} />{kindLabel(k.kind)}<span className="dim">{t('p415.kindSum', { sum: fmtTok(k.total.sum), n: fmtExact(k.total.n), s: fmtExact(k.total.s) })}</span></h5>
            <table className="mt-tok-table">
              <Head />
              <tbody>
                {k.models.map((m) => <Row key={m.model} name={m.model} r={m} share={shareOf(m, k.total)} cls="model" />)}
                {k.models.length > 1 && <Row name={t('p415.kindTotal')} r={k.total} cls="sum" />}
              </tbody>
            </table>
          </section>
        ))}
        {view.kinds.length > 1 && (
          <table className="mt-tok-table grand" data-role="tokens-grand"><Head /><tbody><Row name={t('p415.grand')} r={view.total} cls="sum grand" /></tbody></table>
        )}
      </>}
      {st && st.view && (missing.length > 0 || idle.length > 0) && (
        <p className="mt-tok-note dim" data-role="tokens-missing">
          {missing.length > 0 && <span>{t('p415.none')} {missing.map((m, i) => <span key={m.kind} title={m.error || m.where || ''} data-kind={m.kind} data-status={m.status}>{i ? ', ' : ''}{kindLabel(m.kind)}{m.status === 'error' ? ' (' + t('p415.readFail') + ')' : ''}</span>)}</span>}
          {missing.length > 0 && idle.length > 0 && ' · '}
          {idle.length > 0 && <span data-role="tokens-idle">{t('p415.idle', { kinds: idle.map(kindLabel).join(', ') })}</span>}
        </p>
      )}
      {st && st.view && <p className="mt-tok-foot dim">{t('p415.foot')}</p>}
    </div>
  );
}
