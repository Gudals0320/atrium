// 하위 줄: "내 대화"의 읽기 화면에서 서브에이전트 줄 바로 아래, 묻는 상자와 상태 칸 위에 붙어 있다(ReadView.jsx의 ask 자리로 넣는다). 셈은 lib/crew-strip.js
// 모양은 서브에이전트 줄과 같고(.rv-subs), 판의 세션이라는 것은 하네스 로고와 @이름, 역할로 말한다. 셋까지 보이고 머리줄이나 "외 n개"를 누르면 그 자리에서 모두 보인다
// 낮은 칸과 좁은 칸, 휴대폰은 머리줄만 있고 누르면 열린다(crew-strip.css). 줄은 단추다: onOpen(세션 ID)
import { useEffect, useMemo, useRef, useState } from 'react';
import { StripIcon, stripNums, useStripFit } from './ReadView.jsx';
import { crewRows, crewStrip } from './lib/crew-strip.js';
import { durText } from './lib/read-view.js';
import { kindOf, shownKind, logoFor } from './lib/kinds.js';
import { useT } from './lib/i18n.js';
import './crew-strip.css';

const stop = (e) => e.stopPropagation();
function Logo({ s }) { const k = kindOf(shownKind(s)), src = logoFor(k, 'ready'); return src ? <img className="lg" src={src} alt="" draggable={false} /> : <span className="lg" aria-hidden="true">{k.mark}</span>; }

// sessions: 세션 Map(PC는 store, 휴대폰은 mobile-store의 줄), id: 이 칸의 세션, sel: 옆에 열려 있는 하위(PC)
export function CrewStrip({ sessions, id, onOpen, sel = null }) {
  const t = useT();
  const [open, setOpen] = useState(false), [, tick] = useState(0), box = useRef(null);
  const list = useMemo(() => crewRows(sessions.values(), id, t), [sessions, id, t]);
  const x = crewStrip(list, { open }), timed = list.some((r) => r.at);
  useEffect(() => { if (!timed) return undefined; const h = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(h); }, [timed]);
  useEffect(() => { setOpen(false); }, [!x, !!(x && x.one)]); // eslint-disable-line react-hooks/exhaustive-deps
  useStripFit(box, !!x);
  if (!x) return null;
  const now = Date.now(), flip = (e) => { stop(e); setOpen((o) => !o); };
  const head = [x.work ? t('read.crew.running', { n: x.work }) : null, x.wait ? t('read.crew.wait', { n: x.wait }) : null].filter(Boolean).join(' · ');
  return (
    <div ref={box} className={`rv-subs rv-crew nodrag${open ? ' open' : ''}${x.one ? ' one' : ''}`} data-role="read-crew" data-open={open ? '1' : '0'} data-total={list.length} onMouseDown={stop}>
      {x.one ? null : <button type="button" className="hd" data-action="read-crew" aria-expanded={open} onClick={flip}>
        <StripIcon k="board" /><span className="ti">{t('read.crew.title')}</span><span className="n">{stripNums(head)}</span>{x.error ? <em>{head ? '· ' : ''}{t('read.crew.error', { n: x.error })}</em> : null}<span className="up"><StripIcon k="chev" /></span>
      </button>}
      <div className="ls" data-role="read-crew-list">
        {x.rows.map((r) => { const ms = r.at ? Math.max(0, now - r.at) : null, time = ms != null ? durText(ms, t) : ''; return (
          <button key={r.id} type="button" className={`ro ${r.k}${r.held ? ' held' : ''}${r.id === sel ? ' sel' : ''}`} aria-pressed={r.id === sel} data-role="read-crew-row" data-session={r.id} data-name={r.name} data-state={r.k} title={[`@${r.name} · ${r.role}`, r.text].filter(Boolean).join('\n')} aria-label={[`@${r.name}`, r.role, r.text, time].filter(Boolean).join(', ')} onClick={(e) => { stop(e); onOpen(r.id); }}>
            <span className="rv-dot" aria-hidden="true" /><Logo s={r.s} /><b>@{r.name}</b><small>{r.role}</small><span className="w">{r.text}</span>{time ? <span className="t">{time}</span> : null}
          </button>
        ); })}
        {x.more > 0 ? <button type="button" className="mo" data-action="read-crew-more" onClick={flip}>{t('read.crew.more', { n: x.more })}</button> : null}
      </div>
    </div>
  );
}
