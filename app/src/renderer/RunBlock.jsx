// 읽기 화면 아래의 "도는 일" 덩어리(읽기 전용): 서브에이전트, 백그라운드 셸·감시, 모더레이터, 워커. 상태 칸(과 묻는 상자) 바로 위에 붙박이다. 셈과 접는 차례는 lib/run-block.js, 모양은 run-block.css
// - PC: 여섯 줄 안이면 모두 보이고, 넘치면 줄이 많은 종류부터 머리줄(수)로 접힌다. 머리줄을 누르면 그 자리에서 펴고 접는다. 답을 기다리거나 오류로 멈춘 줄은 접어도 남는다
// - 휴대폰과 낮거나 좁은 칸(bar): 수만 적은 한 줄이고 누르면 목록이 열린다. 도는 것이 없으면 아무것도 그리지 않는다. 편 것은 기억하지 않는다
// - 서브에이전트와 셸은 읽기 화면이 있는 모든 곳, 모더레이터와 워커(crew, onOpen, sel: 옆에 열려 있는 하위)는 "내 대화"에서만 준다
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Ic } from './read-icons.jsx';
import { useT } from './lib/i18n.js';
import { kindOf, shownKind, logoFor } from './lib/kinds.js';
import { durText } from './lib/read-view.js';
import { shellRows, runKinds, layRuns, runLine, LOW_EM, LOW_CREW_EM, NARROW_EM } from './lib/run-block.js';
import './run-block.css';

const NONE = [], stop = (e) => e.stopPropagation();
const nums = (text) => text.split(/(\d+)/).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));
const ICON = { subs: 'agent', shell: 'run', mod: 'board', worker: 'board' }, ROLE = { subs: 'read-subs', shell: 'read-shells', mod: 'read-crew', worker: 'read-crew' };
function Logo({ s }) { const k = kindOf(shownKind(s)), src = logoFor(k, 'ready'); return src ? <img className="lg" src={src} alt="" draggable={false} /> : <span className="lg" aria-hidden="true">{k.mark}</span>; }

export function RunBlock({ s, v, phone = false, crew = NONE, sel = null, onOpen }) {
  const t = useT(), box = useRef(null);
  const [pick, setPick] = useState({}), [full, setFull] = useState(null), [line, setLine] = useState(false), [low, setLow] = useState(false), [, tick] = useState(0);
  const now = Date.now(), kinds = runKinds({ subs: v.subs, shells: shellRows(s, v.bgEnded, t), crew }, t, now), on = kinds.length > 0, names = kinds.map((x) => x.k).join();
  const timed = kinds.some((x) => x.rows.some((r) => r.at || r.state === 'running'));
  useEffect(() => { if (!timed) return undefined; const h = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(h); }, [timed]);
  useEffect(() => { setPick((p) => { const l = Object.keys(p), keep = l.filter((k) => names.split(',').includes(k)); return keep.length === l.length ? p : Object.fromEntries(keep.map((k) => [k, p[k]])); }); if (!names) { setLine(false); setFull(null); } }, [names]); // 사라진 종류는 다음에 처음 모양으로
  useEffect(() => { setPick({}); }, [low]); // 한 줄 모양의 목록은 다 편 채 열린다(넓을 때 접은 것이 따라오지 않게)
  // 오른쪽 끝을 대화 글에 맞추고(대화 칸의 스크롤 막대만큼, 제 막대가 있으면 뺀다) 낮은 칸인지 본다
  const fit = () => {
    const el = box.current, rv = el && el.closest('.rv'), log = rv && rv.querySelector('.rv-log'); if (!log) return null;
    const ls = el.querySelector('.ls'), sb = log.offsetWidth - log.clientWidth; el.style.setProperty('--sb', sb + 'px'); if (ls) ls.style.setProperty('--sb', Math.max(0, sb - (ls.offsetWidth - ls.clientWidth)) + 'px');
    const em = parseFloat(getComputedStyle(rv).fontSize); setLow(rv.clientHeight <= (onOpen ? LOW_CREW_EM : LOW_EM) * em || rv.clientWidth <= NARROW_EM * em); return [rv, log];
  };
  const at0 = document.activeElement, held = !!(box.current && box.current.contains(at0) && at0.matches(':focus-visible')); // 누르던 단추가 다른 단추로 바뀌어도(하나에서 여럿으로) 키보드 포커스를 잇는다
  useLayoutEffect(() => { fit(); const el = box.current; if (held && el && !el.contains(document.activeElement)) { const b = el.querySelector('button'); if (b) b.focus({ preventScroll: true }); } });
  useEffect(() => { const l = fit(); if (!l || typeof ResizeObserver === 'undefined') return undefined; const ro = new ResizeObserver(() => fit()); l.forEach((x) => ro.observe(x)); return () => ro.disconnect(); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!on) return null;
  const bar = phone || low, sum = bar ? runLine(kinds, t) : null, list = !bar || line ? layRuns(kinds, pick, bar ? Infinity : undefined) : null;
  const dur = (ms) => (ms != null ? <span className="t">{durText(Math.max(0, ms), t)}</span> : null), Dot = <span className="rv-dot" aria-hidden="true" />;
  const row = (x, r) => {
    if (x.k === 'mod' || x.k === 'worker') return (
      <button key={r.key} type="button" className={`ro ${r.k}${r.held ? ' held' : ''}${r.id === sel ? ' sel' : ''}`} aria-pressed={r.id === sel} data-role="read-crew-row" data-session={r.id} data-name={r.name} data-state={r.k} title={[`@${r.name} · ${r.role}`, r.text].filter(Boolean).join('\n')} aria-label={[`@${r.name}`, r.role, r.text, r.at ? durText(Math.max(0, now - r.at), t) : ''].filter(Boolean).join(', ')} onClick={(e) => { stop(e); onOpen(r.id); }}>
        {Dot}<Logo s={r.s} /><b>@{r.name}</b><small>{r.role}</small><span className="w">{r.text}</span>{r.at ? dur(now - r.at) : null}
      </button>
    );
    const sub = x.k === 'subs', run = !sub || r.state === 'running', key = `${x.k}|${r.key}`, open = full === key, ms = sub ? r.ms : r.at ? now - r.at : null, text = sub ? r.text : '';
    return ( // 누르면 잘린 글이 다 보인다
      <button key={r.key} type="button" className={`ro ${sub ? r.state : 'running sh'}${open ? ' full' : ''}`} data-role={sub ? 'read-sub' : 'read-shell'} data-state={sub ? r.state : 'running'} data-action="read-run-text" aria-expanded={open} title={[r.tag, r.name, text].filter(Boolean).join('\n')} aria-label={`${t(`read.run.title.${x.k}`)}: ${[r.tag, r.name, text, ms != null ? durText(Math.max(0, ms), t) : ''].filter(Boolean).join(', ')}`} onClick={(e) => { stop(e); if (!String(getSelection() || '')) setFull(open ? null : key); }}>
        {run ? Dot : <Ic k={r.state === 'done' ? 'check' : 'cross'} />}{!sub ? <Ic k="run" /> : x.one ? <Ic k="agent" /> : null}
        {r.tag ? <small>{r.tag}</small> : null}<b>{r.name}</b>{sub ? <span className="w">{text}</span> : null}{dur(ms)}
      </button>
    );
  };
  return (
    <div ref={box} className={`rv-runs nodrag${bar ? ' bar' : ''}`} data-role="read-runs" data-open={bar ? (line ? '1' : '0') : undefined} data-kinds={names} onMouseDown={stop}>
      {sum ? <button type="button" className="hd sum" data-action="read-runs" aria-expanded={line} aria-label={[...sum.parts.map((p) => `${p.text} ${p.n}`), sum.wait ? t('read.crew.wait', { n: sum.wait }) : '', sum.error ? t('read.crew.error', { n: sum.error }) : ''].filter(Boolean).join(', ')} onClick={(e) => { stop(e); setLine((o) => !o); }}>
        <span className="n">{sum.parts.map((p, i) => <Fragment key={p.k}>{i ? ' · ' : ''}<span data-k={p.k}>{p.text} <b>{p.n}</b></span></Fragment>)}</span>
        {sum.wait ? <span className="at wait" data-role="read-runs-wait"><i />{sum.wait}</span> : null}{sum.error ? <span className="at error" data-role="read-runs-error"><i />{sum.error}</span> : null}
        <span className="up"><Ic k="chev" /></span>
      </button> : null}
      {list ? <div className="ls" data-role="read-runs-list">{list.map((x) => (
        <div key={x.k} className={`kd ${x.k}${x.open ? ' open' : ''}${x.one ? ' one' : ''}`} data-role={ROLE[x.k]} data-kind={x.k} data-open={x.open ? '1' : '0'} data-running={x.n} data-total={x.rows.length}>
          {x.one ? null : <button type="button" className="hd" data-action={ROLE[x.k]} aria-expanded={x.open} onClick={(e) => { stop(e); setPick((p) => ({ ...p, [x.k]: !x.open })); }}>
            <Ic k={ICON[x.k]} /><span className="ti">{t(`read.run.title.${x.k}`)}</span><span className="n">{nums(x.head.join(' · '))}</span>{x.bad ? <em>{x.head.length ? '· ' : ''}{x.bad}</em> : null}{x.cut ? <span className="cut">{x.head.length || x.bad ? '· ' : ''}{nums(x.cut)}</span> : null}<span className="up"><Ic k="chev" /></span>
          </button>}
          {x.shown.map((r) => row(x, r))}
        </div>
      ))}</div> : null}
    </div>
  );
}
