// 읽기 화면: 터미널 대신 대화 기록으로 그리는 얼굴. PC 카드(SessionNode.jsx), 휴대폰 세션 화면(MobileSession.jsx), SDK 얼굴(SdkView.jsx)이 같은 조각을 쓴다.
// - 사람이 보낸 글은 오른쪽 말풍선, 세션끼리 주고받은 글과 판 알림은 이름과 함께 왼쪽, 답은 마크다운, 이어진 도구 호출은 한 줄(누르면 목록), 맨 아래는 지금 하는 일.
// - 코드 변경 내용은 보이지 않는다(판이 보내지도 않는다). 실패는 펼치지 않아도 보인다. 권한 질문·선택 창의 답은 터미널에서 한다.
// - 터미널을 붙이지 않는다. 최근 것만 그리고 위쪽 단추로 더 받는다. 일하는 동안만 2초마다 새로 쓰인 것을 묻는다(판은 파일이 자란 만큼만 읽는다).
// - 움직임(read.css): 들어올 때 한 번, 도는 것은 steps()로 띄엄띄엄(부드러운 되풀이는 GPU 프로세스를 5~40% 썼다). 판 설정 workLight를 따른다.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useT } from './lib/i18n.js';
import { Markdown } from './Markdown.jsx';
import { buildItems, inputHead, resultHead } from './lib/sdk-face.js';
import { toolLine, itemKey, itemSig, visibleItems, isLong, mergeRead, emptyRead, nowRow, durText, stepMarks } from './lib/read-view.js';
import './read.css';

const POLL_MS = 2000, DRAW = 30, DRAW_MORE = 30;
const PATHS = {
  read: 'M14 3H6v18h12V7zM14 3v4h4', edit: 'M4 20h4L19 9l-4-4L4 16z', run: 'M5 7l5 5-5 5M13 17h6', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  web: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', agent: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-4 3-6 7-6s7 2 7 6', other: 'M12 5v14M5 12h14', chev: 'M9 6l6 6-6 6',
};
const Ic = ({ k }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[k]} /></svg>;
const stop = (e) => e.stopPropagation();
const scaleOf = (el) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1; // 판 배율(화면 px ↔ 판 단위)

// 기록을 받아 쥔다. 세션이 바뀌면 부르는 쪽이 key로 새로 만든다
function useRead(s) {
  const id = s.sessionId;
  const [v, setV] = useState(emptyRead);
  const cur = useRef(v);
  const follow = useRef(true);
  const st = useRef({ busy: false, again: false, older: false });
  const put = useCallback((n) => { cur.current = n; setV(n); }, []);
  const pull = useCallback(() => {
    const me = st.current;
    if (me.busy) { me.again = true; return; }
    me.busy = true;
    const c = cur.current;
    api.call('session.read', { session: id, ...(c.rec ? { rec: c.rec, afterSeq: c.lastSeq } : {}) })
      .then((r) => { const n = mergeRead(cur.current, r, { follow: follow.current }); if (n.msgs !== cur.current.msgs || n.why !== cur.current.why || !cur.current.loaded || JSON.stringify([n.steps, n.turn, n.now]) !== JSON.stringify([cur.current.steps, cur.current.turn, cur.current.now])) put(n); else cur.current = n; })
      .catch(() => { if (!cur.current.loaded) put({ ...emptyRead(), loaded: true, why: 'failed' }); }) // 이미 받은 것은 그대로 둔다
      .finally(() => { me.busy = false; if (me.again) { me.again = false; pull(); } });
  }, [id, put]);
  const older = useCallback(() => {
    const me = st.current, c = cur.current;
    if (me.older || !c.more || !c.rec) return Promise.resolve();
    me.older = true;
    return api.call('session.read', { session: id, rec: c.rec, beforeSeq: c.firstSeq }).then((r) => put(mergeRead(cur.current, r, { how: 'older' }))).catch(() => {}).finally(() => { me.older = false; });
  }, [id, put]);
  useEffect(() => { pull(); return api.on('$open', pull); }, [pull]);
  const now = s.sdkFace && s.sdkFace.now; // SDK 세션은 지금 하는 일이 바뀔 때도
  const key = `${s.state}|${s.lastActivityAt || ''}|${s.lastAnswerAt || ''}|${now ? now.since || now.kind : ''}`;
  useEffect(() => { const h = setTimeout(pull, 250); return () => clearTimeout(h); }, [key, pull]);
  const busy = s.state === 'working';
  useEffect(() => { if (!busy) return undefined; const h = setInterval(() => { if (!document.hidden) pull(); }, POLL_MS); return () => clearInterval(h); }, [busy, pull]);
  return { v, follow, older };
}

// ---------- 항목 ----------
// 긴 글은 몇 줄로 접고 누르면 편다
function Bubble({ cls, head, text, lines, role, k }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = isLong(text, lines, lines * 65);
  const flip = () => { if (String(getSelection() || '')) return; setOpen((x) => !x); }; // 글을 골라 복사하는 중에는 접지 않는다
  return (
    <div className={`${cls} nodrag${long && !open ? ' cut' : ''}`} style={{ '--lines': lines }} data-role={role} data-who={k} onMouseDown={stop}>
      {head ? <b>{head}</b> : null}
      <span className="rv-text">{text}</span>
      {long ? <button type="button" className="rv-more" data-action="read-fold" aria-expanded={open} onClick={(e) => { stop(e); flip(); }}>{t(open ? 'read.less' : 'read.moreText')}</button> : null}
    </div>
  );
}
// 바뀔 때만 한 번 튀는 수
function Num({ n }) { const first = useRef(n); return <b key={n} className={first.current === n ? undefined : 'tick'}>{n}</b>; }
function CountText({ k, n }) {
  const t = useT();
  const text = t(`read.count.${k}`, { n }), at = text.indexOf(String(n)), a = text.slice(0, at), b = text.slice(at + String(n).length);
  return <span data-kind={k} data-n={n}><Ic k={k} /><u>{a}<Num n={n} />{b}</u></span>;
}
function Row({ r, c, detail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const heads = detail && c && (r.bad || (r.kind !== 'edit' && r.kind !== 'read')); // SDK 세션은 터미널이 없어 입력·결과 앞부분을 볼 수 있게 둔다
  return (
    <div className={`rv-row${open ? ' open' : ''}`} data-role="read-row" data-kind={r.kind} data-bad={r.bad ? '1' : undefined}>
      <button type="button" title={r.full} aria-expanded={open} onClick={(e) => { stop(e); setOpen((x) => !x); }}><span>{t(`read.verb.${r.kind}`)}</span><em>{open ? r.full : r.name}</em><span className={r.bad ? 'bad' : ''}>{r.bad ? t('read.failed') : r.wait ? '…' : ''}</span></button>
      {open && heads ? <div className="rv-io" data-role="sdk-tool-detail"><i>{t('sdkFace.input')}</i><pre>{inputHead(c.input)}</pre><i>{t('sdkFace.result')}</i><pre className={r.bad ? 'bad' : ''}>{c.result ? resultHead(c.result) || t('sdkFace.emptyResult') : t('sdkFace.noResult')}</pre></div> : null}
    </div>
  );
}
function Tools({ calls, detail }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const x = toolLine(calls);
  const byId = open && detail ? new Map(calls.map((c) => [c.id, c])) : null;
  return (
    <div className="rv-tools nodrag" data-role="read-tools" onMouseDown={stop}>
      <button type="button" className={`rv-work${open ? ' open' : ''}`} data-action="read-tools" aria-expanded={open} onClick={(e) => { stop(e); setOpen((v) => !v); }}>
        {x.counts.map(([k, n]) => <CountText key={k} k={k} n={n} />)}
        {x.bad ? <span className="bad" data-role="read-bad">{t('read.bad', { n: x.bad })}</span> : null}
        <span className="chev"><Ic k="chev" /></span>
      </button>
      {open ? <div className="rv-list in">{x.rows.map((r) => <Row key={r.id} r={r} c={byId && byId.get(r.id)} detail={detail} />)}</div> : null}
    </div>
  );
}
const Item = memo(function Item({ it, fresh, detail }) {
  const t = useT();
  const cls = fresh ? ' in' : '';
  if (it.type === 'tools') return <div className={`rv-it${cls}`}><Tools calls={it.calls} detail={detail} /></div>;
  if (it.type === 'assistant') return <div className={`rv-ans nodrag${cls}`} data-role="read-answer" onMouseDown={stop}><Markdown text={it.text} /></div>;
  if (it.type === 'bgdone') return <div className={`rv-note${cls}`} data-role="read-bgdone" title={it.summary}>{t('sdkFace.bgDone')}{it.summary ? `: ${it.summary}` : ''}</div>;
  if (it.type === 'sent') return <Bubble cls={`rv-peer sent${cls}`} role="read-sent" k="sent" head={t('read.to', { name: it.to || '?' })} text={it.text} lines={4} />;
  const w = it.who || { k: 'human' };
  if (w.k === 'human' || w.k === 'entry') return <Bubble cls={`rv-me${cls}`} role="read-me" k={w.k} head={w.k === 'entry' && w.name ? `⇄ ${w.name}` : null} text={it.text} lines={12} />;
  return <Bubble cls={`rv-peer${cls}`} role="read-peer" k={w.k} head={w.k === 'board' ? 'Atrium' : w.name ? `@${w.name}` : t('read.someone')} text={w.k === 'board' ? it.text.replace(/^\[Atrium[^\]\n]*\]\s*/, '') : it.text} lines={4} />;
}, (a, b) => a.fresh === b.fresh && a.detail === b.detail && itemKey(a.it) === itemKey(b.it) && itemSig(a.it) === itemSig(b.it));

// 대화 목록
function ReadLog({ s, read, items, detail = false }) {
  const t = useT();
  const { v, follow, older } = read;
  const box = useRef(null);
  const [draw, setDraw] = useState(DRAW);
  const seen = useRef(null); // 이미 그린 항목. 첫 받기·위로 더 받기로 온 것은 들어오는 움직임이 없다
  const anchor = useRef(null); // 위로 더 받는 동안 붙잡아 둘 항목 { el, top, last }
  const all = items;
  // 위를 읽는 동안은 맨 위에 그린 항목을 붙잡아 둔다(새 항목이 와도 읽던 것이 밀려 사라지지 않게)
  const first = useRef(null);
  const held = !follow.current && first.current ? all.findIndex((x) => itemKey(x) === first.current) : -1;
  const n = held >= 0 ? Math.max(draw, all.length - held) : draw;
  const list = all.length > n ? all.slice(all.length - n) : all;
  first.current = list.length ? itemKey(list[0]) : null;
  const quiet = !seen.current || anchor.current != null;
  if (v.loaded) { const m = seen.current || new Map(); for (const it of list) { const k = itemKey(it); if (!m.has(k)) m.set(k, !quiet); } seen.current = m; }
  const bottom = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; };
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const a = anchor.current;
    if (a) { if (a.el && a.el.isConnected) el.scrollTop += a.el.getBoundingClientRect().top / scaleOf(el) - a.top; if (a.last) anchor.current = null; } else if (follow.current) bottom();
  }, [items, draw]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // 칸 크기가 바뀌어도(카드 크기, 휴대폰 키보드) 끝을 보고 있었으면 끝에 머문다
    const el = box.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (follow.current) bottom(); }); ro.observe(el);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => { const el = box.current; if (!el) return; hold(); follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; if (follow.current && draw > DRAW && all.length <= DRAW) setDraw(DRAW); };
  // 붙잡은 항목이 지금 있는 자리(받는 동안 사람이 스크롤하면 그 자리로 바뀐다)
  function hold() { const a = anchor.current, el = box.current; if (a && a.el && a.el.isConnected && el) a.top = a.el.getBoundingClientRect().top / scaleOf(el); }
  const more = (e) => {
    stop(e);
    const fetch = all.length <= n + DRAW_MORE && v.more;
    anchor.current = { el: e.currentTarget.nextElementSibling, top: 0, last: !fetch }; hold();
    follow.current = false; setDraw(n + DRAW_MORE);
    if (fetch) older().finally(() => { requestAnimationFrame(() => { anchor.current = null; }); });
  };
  const hidden = all.length > list.length || v.more;
  const why = v.loaded && !all.length ? (v.why && v.why !== 'no_record' ? 'read.unreadable' : 'read.empty') : null;
  return (
    <div className="rv-log nowheel" ref={box} onScroll={onScroll} data-role="read-log" data-n={list.length} data-loaded={v.loaded ? '1' : '0'}>
      {!v.loaded && <div className="rv-note mid">{t('common.loading')}</div>}
      {why && <div className="rv-note mid" data-role="read-empty">{t(why)}</div>}
      {hidden && all.length > 0 && <button type="button" className="rv-older nodrag" data-action="read-older" onMouseDown={stop} onClick={more}>{t('read.older')}</button>}
      {list.map((it) => <Item key={itemKey(it)} it={it} fresh={!!seen.current.get(itemKey(it))} detail={detail} />)}
    </div>
  );
}

// 맨 아래 줄. onText: 글을 누르면(휴대폰: 질문 카드 열기), 없으면 온 글로 편다
function NowRow({ s, read, items, error = null, onTerminal, onWake, onText }) {
  const t = useT();
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const work = s.state === 'working';
  useEffect(() => { if (!work) return undefined; const h = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(h); }, [work]);
  const x = nowRow(s, { items, steps: read.v.steps, turn: read.v.turn, running: read.v.now, error }, t);
  const st = x.steps ? stepMarks(x.steps) : null;
  useEffect(() => { setOpen(false); }, [x.text]);
  const tap = x.k === 'ask' && onText;
  const press = (e) => { stop(e); if (tap) onText(); else setOpen((v) => !v); };
  return (
    <div className={`rv-now ${x.k}${open ? ' open' : ''}`} data-role="read-now" data-k={x.k}>
      <span className="rv-dot" aria-hidden="true" />
      <button type="button" className={`txt nodrag${tap ? ' tap' : ''}`} data-action={tap ? 'read-ask' : 'read-now-text'} title={x.text} onMouseDown={stop} onClick={press}><span>{x.text}</span>{tap ? <Ic k="chev" /> : null}</button>
      {st ? <span className="steps" data-role="read-steps" title={t('read.steps', { n: st.label })} aria-label={t('read.steps', { n: st.label })}>{st.marks.map((m, i) => <i key={i} className={m} />)}{st.many ? <small>{st.label}</small> : null}</span> : null}
      {x.ms != null ? <span className="t" data-role="read-time">{durText(x.ms, t)}</span> : null}
      {x.act === 'terminal' && onTerminal ? <button type="button" className="go nodrag" data-action="read-terminal" onMouseDown={stop} onClick={(e) => { stop(e); onTerminal(); }}>{t('read.answerInTerminal')}</button> : null}
      {x.act === 'wake' && onWake ? <button type="button" className="go quiet nodrag" data-action="read-wake" onMouseDown={stop} onClick={(e) => { stop(e); onWake(); }}>{t('read.wake')}</button> : null}
    </div>
  );
}

function useReadItems(s) {
  const read = useRead(s);
  const items = useMemo(() => visibleItems(buildItems(read.v.msgs, { max: Infinity })), [read.v.msgs]);
  return { read, items };
}
export function ReadView(props) { return <Read key={props.s.sessionId} {...props} />; }
function Read({ s, className = '', error = null, onTerminal, onWake, onText }) {
  const { read, items } = useReadItems(s);
  return (
    <div className={`rv ${className}`} data-role="read-view">
      <ReadLog key={read.v.rec || ''} s={s} read={read} items={items} detail={s.billing === 'sdk'} />
      <NowRow s={s} read={read} items={items} error={error} onTerminal={onTerminal} onWake={onWake} onText={onText} />
    </div>
  );
}

// "읽기 | 터미널" 스위치
export function FaceSwitch({ on, onPick, className = '' }) {
  const t = useT();
  const cell = (v, label) => <button type="button" className={on === v ? 'on' : ''} data-action={v ? 'face-read' : 'face-term'} aria-pressed={on === v} onMouseDown={stop} onDoubleClick={stop} onClick={(e) => { stop(e); if (on !== v) onPick(v); }}>{label}</button>;
  return <span className={`rv-seg nodrag ${className}`} role="group" aria-label={t('read.switch')} data-role="face-switch" data-on={on ? 'read' : 'term'}>{cell(true, t('read.read'))}{cell(false, t('read.terminal'))}</span>;
}
