// P415: 설정 › 토큰 사용량. 이 PC의 하네스 기록에서 하네스 → 모델마다 쓴 토큰(입력·출력·캐시 읽기·캐시 쓰기)·응답·세션과 합계, 캐시 히트율.
// 쪽을 열 때 tokens.get(낡았으면 백엔드 worker가 고치기 시작), 열려 있는 동안 60초마다 다시, 닫을 때 tokens.close(고치던 것을 멈춘다).
// 고치는 동안 tokens.progress(n/m 파일)와 중간 합(tokens.updated partial: 최근 파일부터 읽은 데까지)을 보인다. 움직임 없이 그린다(막대는 너비·높이만). 기본 기간은 전체(P426)
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useT, getLanguage } from './lib/i18n.js';
import { TOKEN_PERIODS, DEFAULT_PERIOD, REFRESH_MS, kindLabel, kindLabelKey, kindColor, accountOf, sourceNotes, fmtTok, fmtExact, hitRate, fmtRate, perResponse, progressOf, periodOf, missingKinds, idleKinds, chartOf, labelEvery, monthLabel, weekdayOf, shortDay, shareOf, minutesAgo, claudeStatsNote } from './lib/tokens-view.js';

const COLS = ['n', 'in', 'out', 'cr', 'cw', 'sum'];
// P435: 일별 막대·범례의 이름(지워진 Codex 대화 몫은 사전 이름)
const useKindName = () => { const t = useT(); return (k) => (kindLabelKey(k) ? t(kindLabelKey(k)) : kindLabel(k)); };
// P435: 지워진 Codex 대화(Codex 자체 합계)의 줄: 합계와 몫 막대만, 나머지 칸은 "—"
function DeletedRow({ r, share }) {
  const t = useT();
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const dash = (k) => <span className="mt-tok-num none" data-col={k} title={t('p435.deletedCell')}>—</span>;
  return (
    <tr className="mt-tok-row model deleted" data-model=":deleted" title={t('p435.deletedTitle')}>
      <th scope="row" className="mt-tok-name"><i className="mt-tok-dot" style={{ background: kindColor('codex:deleted') }} /><span>{t('p435.deletedRow')}</span></th>
      {COLS.map((k) => <td key={k}>{k === 'sum' ? <span className="mt-tok-num" data-col="sum" title={fmtExact(r.sum, loc)}>{fmtTok(r.sum)}</span> : dash(k)}</td>)}
      <td>{dash('hit')}</td>
      <td>{dash('s')}</td>
      <td className="mt-tok-share">{share != null && <span className="mt-tok-bar" title={share + '%'}><b style={{ width: share + '%' }} /></span>}</td>
    </tr>
  );
}
// P435: ChatGPT 계정(모든 기기) 한 줄. 하네스 합계와 따로, 더하지 않는다. 값이 없으면(묻지 못함) 숨긴다
function AccountLine({ st, period }) {
  const t = useT();
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const a = accountOf(st, period);
  if (!a) return null;
  const ago = minutesAgo(a.at);
  return (
    <div className="mt-tok-account" data-role="tokens-account" data-sum={a.sum} data-lifetime={a.lifetime}>
      <b className="mt-tok-account-name">{t('p435.account.title')}</b>
      <span className="mt-tok-account-v" title={fmtExact(a.sum, loc)}>{t('p435.account.period.' + period, { v: fmtTok(a.sum) })}</span>
      {period !== 'all' && <span className="mt-tok-account-v dim" title={fmtExact(a.lifetime, loc)}>{t('p435.account.lifetime', { v: fmtTok(a.lifetime) })}</span>}
      <span className="mt-tok-account-note dim">{t('p435.account.note')}{ago != null ? ' · ' + (ago === 0 ? t('p415.justNow') : t('p415.ago', { n: ago })) : ''}</span>
    </div>
  );
}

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

// P432: Claude Code /stats 합계와 이 쪽의 합이 왜 다른지 한 줄(stats-cache.json이 없으면 보이지 않는다)
function ClaudeStatsNote({ st }) {
  const t = useT();
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const n = claudeStatsNote(st);
  if (!n) return null;
  const v = { stats: fmtTok(n.stats), board: n.board == null ? '' : fmtTok(n.board), ratio: n.ratio == null ? '' : n.ratio.toFixed(1) };
  const key = n.board == null ? 'p432.statsOnly' : n.ratio == null ? 'p432.statsBoth' : 'p432.statsRatio';
  return <p className="mt-tok-note dim" data-role="tokens-claude-stats" data-stats={n.stats} data-ratio={n.ratio == null ? '' : n.ratio} title={t('p432.statsTitle', { stats: fmtExact(n.stats, loc), board: n.board == null ? '—' : fmtExact(n.board, loc) })}>{t(key, v)}</p>;
}

// P426: 기간 그래프(7일·30일은 날, 전체는 날·주·달). 사람이 고른 N2: 칸을 거의 다 채운 붙은 기둥(각진 끝, 1px 틈, 8칸 이하는 10px 틈)에
// 하네스 색을 1px 어두운 선으로 나눠 쌓고, 눈금은 오른쪽, 평균은 가로선과 오른쪽 이름. 마우스·←→로 칸 값 상자. 움직임 없음(막대는 높이만)
function Chart({ st, period }) {
  const t = useT();
  const kname = useKindName();
  const loc = getLanguage() === 'ko' ? 'ko-KR' : 'en-US';
  const [hi, setHi] = useState(null);
  const c = chartOf(st, period);
  useEffect(() => { setHi(null); }, [period]);
  if (!c) return null;
  const n = c.bars.length;
  const few = n <= 8;
  const every = labelEvery(n, c.unit);
  const today = st && st.view && st.view.daily && st.view.daily.days[st.view.daily.days.length - 1];
  const when = (b, long = false) => c.unit === 'month' ? monthLabel(b.key, loc, long || b.key.endsWith('-01') || b === c.bars[0])
    : c.unit === 'week' ? (long ? t('p426.range', { from: shortDay(b.from), to: shortDay(b.to) }) : shortDay(b.from))
    : long ? shortDay(b.key) + ' (' + weekdayOf(b.key, loc) + ')' : b.key === today ? t('p426.today') : shortDay(b.key);
  const key = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setHi((h) => Math.max(0, Math.min(n - 1, h == null ? n - 1 : h + (e.key === 'ArrowLeft' ? -1 : 1)))); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setHi(e.key === 'Home' ? 0 : n - 1); }
    else if (e.key === 'Escape') setHi(null);
  };
  const at = (x) => (x / c.top) * 100 + '%';
  const tip = hi != null && c.bars[hi];
  return (
    <figure className={'mt-tok-chart' + (few ? ' few' : '')} data-role="tokens-daily" data-unit={c.unit} data-bars={n}>
      <figcaption className="mt-tok-chart-head">
        <b>{t('p426.title.' + c.unit)}</b>
        {c.kinds.length > 1 && <span className="mt-tok-legend" data-role="tokens-legend">{c.kinds.map((k) => <span key={k} data-kind={k}><i style={{ background: kindColor(k) }} />{kname(k)}</span>)}</span>}
        <span className="mt-tok-chart-sum dim">{t('p426.avg.' + c.unit, { v: fmtTok(c.avg) })} · {t('p426.peak', { when: when(c.peak, true), v: fmtTok(c.peak.total) })}</span>
      </figcaption>
      <div className="mt-tok-plot" tabIndex={0} role="group" aria-label={t('p426.plotLabel')} onKeyDown={key} onMouseLeave={() => setHi(null)} onBlur={() => setHi(null)}>
        <div className="mt-tok-area">
          {c.ticks.map((x) => <i key={x} className="mt-tok-grid" style={{ bottom: at(x) }} />)}
          <div className="mt-tok-bars">
            {c.bars.map((b, i) => (
              <div key={b.key} className={'mt-tok-slot' + (hi === i ? ' on' : '')} data-key={b.key} data-total={b.total} onMouseEnter={() => setHi(i)}>
                <div className={'mt-tok-col' + (b.total ? '' : ' zero')} style={{ height: b.total ? 'max(2px, ' + at(b.total) + ')' : undefined }}>
                  <div className="mt-tok-stack">{b.parts.map((x) => <i key={x.kind} data-kind={x.kind} style={{ flexGrow: x.v, background: kindColor(x.kind) }} />)}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-tok-avg" data-role="tokens-avg" style={{ bottom: at(c.avg) }} />
          {tip && (
            <div className={'mt-tok-tip' + (hi < n / 2 ? ' after' : ' before')} data-role="tokens-tip" style={{ left: ((hi < n / 2 ? hi + 1 : hi) / n) * 100 + '%' }}>
              <div className="mt-tok-tip-when">{when(tip, true)}</div>
              <div className="mt-tok-tip-total"><b>{fmtTok(tip.total)}</b><span className="dim">{t('p426.total')}</span></div>
              {tip.parts.map((x) => <div key={x.kind} className="mt-tok-tip-row"><i style={{ background: kindColor(x.kind) }} /><b>{fmtTok(x.v)}</b><span>{kname(x.kind)}</span></div>)}
            </div>
          )}
        </div>
        <div className="mt-tok-yaxis" aria-hidden="true">
          {c.ticks.filter((x) => Math.abs(x - c.avg) / c.top >= 0.07).map((x) => <span key={x} style={{ bottom: at(x) }}>{fmtTok(x)}</span>)}
          <span className="avg" style={{ bottom: at(c.avg) }}>{t('p426.avgLine', { v: fmtTok(c.avg) })}</span>
        </div>
      </div>
      <div className="mt-tok-xaxis" aria-hidden="true">
        {c.bars.map((b, i) => <span key={b.key} className={(n - 1 - i) % every === 0 ? '' : 'hide'}>{when(b)}{c.unit === 'day' && few && <small>{weekdayOf(b.key, loc)}</small>}</span>)}
      </div>
    </figure>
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
        <Chart st={st} period={period} />
        {!view.kinds.length && <p className="mt-tok-note" data-role="tokens-empty">{t('p415.empty')}</p>}
        {view.kinds.map((k) => (
          <section key={k.kind} className="mt-tok-kind" data-kind={k.kind}>
            <h5><i className="mt-tok-dot" style={{ background: kindColor(k.kind) }} />{kindLabel(k.kind)}<span className="dim">{t('p415.kindSum', { sum: fmtTok(k.total.sum), n: fmtExact(k.total.n), s: fmtExact(k.total.s) })}</span></h5>
            {sourceNotes(st, k.kind).length > 0 && <p className="mt-tok-src dim" data-role="tokens-src">{sourceNotes(st, k.kind).map((x) => t('p435.src.' + x.key, { n: fmtExact(x.n) })).join(' · ')}</p>}
            <table className="mt-tok-table">
              <Head />
              <tbody>
                {k.models.map((m) => (m.deleted ? <DeletedRow key={m.model} r={m} share={shareOf(m, k.total)} /> : <Row key={m.model} name={m.model} r={m} share={shareOf(m, k.total)} cls="model" />))}
                {k.models.length > 1 && <Row name={t('p415.kindTotal')} r={k.total} cls="sum" />}
              </tbody>
            </table>
            {k.kind === 'claude' && <ClaudeStatsNote st={st} />}
          </section>
        ))}
        {view.kinds.length > 1 && (
          <table className="mt-tok-table grand" data-role="tokens-grand"><Head /><tbody><Row name={t('p415.grand')} r={view.total} cls="sum grand" /></tbody></table>
        )}
        <AccountLine st={st} period={period} />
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
