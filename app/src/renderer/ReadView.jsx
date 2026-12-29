// 읽기 화면: 터미널 대신 대화 기록으로 그리는 얼굴. PC 카드(SessionNode.jsx), 휴대폰 세션 화면(MobileSession.jsx), SDK 얼굴(SdkView.jsx)이 같은 조각을 쓴다.
// - 사람이 보낸 글은 오른쪽 말풍선, 세션끼리 주고받은 글과 판 알림은 이름과 함께 왼쪽, 답은 마크다운, 이어진 도구 호출은 한 줄(누르면 목록).
// - 대화 맨 위 가운데는 로고와 세션 정보(하네스와 버전, 모델과 요금제, 폴더)로 대화와 함께 올라간다. 맨 아래에 늘 남는 칸은 권한 방식, 폴더, 브랜치·워크트리와 맥락·사용량·비용이다.
// - 지금 하는 일은 대화 끝에 한 줄로 붙고 끝나면 사라진다. 답이 필요할 때만 아래에 노란 줄이 뜬다.
// - 글 속 주소와 있는 파일·폴더는 눌러 연다(PathText.jsx). 글자 크기는 터미널 글자 배율을 따른다.
// - 코드 변경 내용은 보이지 않는다(판이 보내지도 않는다). 실패는 펼치지 않아도 보인다. 권한 질문·선택 창의 답은 터미널에서 한다.
// - 터미널을 붙이지 않는다. 최근 것만 그리고 위쪽 단추로 더 받는다. 일하는 동안만 2초마다 새로 쓰인 것을 묻는다(판은 파일이 자란 만큼만 읽는다).
// - 움직임(read.css): 들어올 때 한 번, 도는 것은 steps()로 띄엄띄엄(부드러운 되풀이는 GPU 프로세스를 5~40% 썼다). 판 설정 workLight를 따른다.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api.js';
import { useT } from './lib/i18n.js';
import { useStore, setTermOnce } from './store.js';
import { Markdown, TextPiece, HrefPiece } from './Markdown.jsx';
import { PathBases, PathText, PathLink, PathHref, FileRef } from './PathText.jsx';
import { kindOf, logoFor, shownKind } from './lib/kinds.js';
import { statusOf, modelLine, sentKey } from './lib/read-status.js';
import { buildItems, inputHead, resultHead } from './lib/sdk-face.js';
import { toolLine, itemKey, itemSig, visibleItems, isLong, mergeRead, emptyRead, nowRow, durText, stepMarks, dropAsked, isAsking, rowPlace, baseName, atEnd, subStrip, canStop, stopView, stopPress, STOP_SLOW_MS, pendItems, joinPend } from './lib/read-view.js';
import { editOf, onEdit, setEdit, sendEdit, editKey, whyKey, atKey, dropParts, wroteOf, setWrote } from './lib/read-edit.js';
import './read.css';

const STOP_WHY = ['asking', 'screen', 'unsupported', 'background']; // 말해 줄 까닭. 이미 끝난 턴과 겹쳐 누른 것은 말하지 않는다
const POLL_MS = 2000, AFTER_MS = 3000, OUT_MS = 5000, HOLD_MS = 800, BACK_MS = 1500, FONT = 16, DRAW = 30, DRAW_MORE = 30;
const PATHS = {
  read: 'M14 3H6v18h12V7zM14 3v4h4', edit: 'M4 20h4L19 9l-4-4L4 16z', run: 'M5 7l5 5-5 5M13 17h6', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  web: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', agent: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 20c0-4 3-6 7-6s7 2 7 6', other: 'M12 5v14M5 12h14', chev: 'M9 6l6 6-6 6',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', folder: 'M3 6h6l2 3h10v10H3z', branch: 'M6 9v6M18 9c0 5-12 2-12 6M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM18 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  check: 'M5 12.5l4.500 4.500L19 7.500', cross: 'M7 7l10 10M17 7L7 17',
  ask: 'M12 3l8 3v6c0 5-3.500 7.500-8 9-4.500-1.500-8-4-8-9V6zM9 12l2 2 4-4', edits: 'M4 20h4L19 9l-4-4L4 16z', auto: 'M13 3L5 14h6l-1 7 8-11h-6z', plan: 'M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5', limited: 'M6 11h12v9H6zM8.5 11V8a3.500 3.500 0 0 1 7 0v3', all: 'M12 4l9.500 16h-19zM12 10v4M12 17v.5',
};
const Ic = ({ k }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[k]} /></svg>;
const stop = (e) => e.stopPropagation();
const scaleOf = (el) => (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1; // 판 배율(화면 px ↔ 판 단위)

const sideOf = (v) => JSON.stringify([v.steps, v.turn, v.now, v.fail, v.info, v.line, v.out, v.subs, v.edit, v.pend]);
// 기록을 받아 쥔다. 세션이 바뀌면 부르는 쪽이 key로 새로 만든다
function useRead(s) {
  const id = s.sessionId;
  const [v, setV] = useState(emptyRead);
  const cur = useRef(v);
  const follow = useRef(true);
  const st = useRef({ busy: false, again: false, older: false, next: [] });
  const put = useCallback((n) => { cur.current = n; setV(n); }, []);
  const pull = useCallback(() => {
    const me = st.current;
    if (me.busy) { me.again = true; return; }
    me.busy = true; const next = me.next; me.next = [];
    const c = cur.current;
    api.call('session.read', { session: id, ...(c.rec ? { rec: c.rec, afterSeq: c.lastSeq } : {}) })
      .then((r) => { const n = mergeRead(cur.current, r, { follow: follow.current }); if (n.msgs !== cur.current.msgs || n.why !== cur.current.why || !cur.current.loaded || sideOf(n) !== sideOf(cur.current)) put(n); else cur.current = n; })
      .catch(() => { if (!cur.current.loaded) put({ ...emptyRead(), loaded: true, why: 'failed' }); }) // 이미 받은 것은 그대로 둔다
      .finally(() => { me.busy = false; for (const f of next) f(); if (me.again) { me.again = false; pull(); } });
  }, [id, put]);
  const older = useCallback(() => {
    const me = st.current, c = cur.current;
    if (me.older || !c.more || !c.rec) return Promise.resolve();
    me.older = true;
    return api.call('session.read', { session: id, rec: c.rec, beforeSeq: c.firstSeq }).then((r) => put(mergeRead(cur.current, r, { how: 'older' }))).catch(() => {}).finally(() => { me.older = false; });
  }, [id, put]);
  useEffect(() => { pull(); return api.on('$open', pull); }, [pull]);
  useEffect(() => api.on('delivery', (d) => { if (d && d.sessionId === id) pull(); }), [id, pull]); // 보낸 글은 기록을 기다리지 않고 바로 보인다(pend)
  const now = s.sdkFace && s.sdkFace.now; // SDK 세션은 지금 하는 일이 바뀔 때도
  const key = `${s.state}|${s.lastActivityAt || ''}|${s.lastAnswerAt || ''}|${now ? now.since || now.kind : ''}`;
  useEffect(() => { const h = setTimeout(pull, 250); return () => clearTimeout(h); }, [key, pull]);
  // 턴이 막 시작했으면 바로 묻고, 그 답이 올 때까지 "생각하는 중"을 미룬다: 터미널에 친 글도 그 줄보다 먼저 보인다
  const work = s.state === 'working', [shown, setShown] = useState(work);
  useEffect(() => { if (!work) { setShown(false); return undefined; } let on = true; const show = () => { if (on) setShown(true); }; st.current.next.push(show); pull(); const h = setTimeout(show, HOLD_MS); return () => { on = false; clearTimeout(h); }; }, [work, pull]);
  const busy = work || !!v.subs; // 턴이 끝난 뒤에도 서브에이전트 줄이 있으면 사라질 때까지 이어 묻는다
  // 일하는 동안은 이어 묻는다. 턴이 끝난 뒤 한 번 더(상태 줄은 턴 끝 조금 뒤에 바뀐다), 보낸 글이 아직 들어가지 않았으면 들어갈 때까지
  const out = !busy && ((!!v.out && Object.values(v.out).some((x) => x === 'queued' || x === 'sending')) || v.pend.some((x) => ['queued', 'sending', 'sent', 'confirmed'].includes(x.st) && !(x.cmd && x.st === 'confirmed')));
  useEffect(() => { if (!busy && !out) return undefined; const h = setInterval(() => { if (!document.hidden) pull(); }, busy ? POLL_MS : OUT_MS); return () => clearInterval(h); }, [busy, out, pull]);
  useEffect(() => { if (busy) return undefined; const h = setTimeout(pull, AFTER_MS); return () => clearTimeout(h); }, [busy, pull]);
  return { v, follow, older, hold: work && !shown };
}

// ---------- 항목 ----------
// 긴 글은 몇 줄로 접고 누르면 편다
function Bubble({ cls, head, text, lines, role, k, st }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = isLong(text, lines, lines * 65);
  const flip = () => { if (String(getSelection() || '')) return; setOpen((x) => !x); }; // 글을 골라 복사하는 중에는 접지 않는다
  return (
    <div className={`${cls} nodrag${long && !open ? ' cut' : ''}`} style={{ '--lines': lines }} data-role={role} data-who={k} data-st={st} onMouseDown={stop}>
      {head ? <b>{head}</b> : null}
      <span className="rv-text"><PathText text={text} /></span>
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
  const flip = () => setOpen((x) => !x);
  const heads = detail && c && (r.bad || (r.kind !== 'edit' && r.kind !== 'read')); // SDK 세션은 터미널이 없어 입력·결과 앞부분을 볼 수 있게 둔다
  return (
    <div className={`rv-row${open ? ' open' : ''}`} data-role="read-row" data-kind={r.kind} data-bad={r.bad ? '1' : undefined}>
      <div role="button" tabIndex={0} className="rv-rowb" title={r.full} aria-expanded={open} onClick={(e) => { stop(e); if (!String(getSelection() || '')) flip(); }} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(); } }}><span>{t(`read.verb.${r.kind}`)}</span><em>{r.kind === 'read' || r.kind === 'edit' ? <FileRef full={r.full}>{open ? r.full : r.name}</FileRef> : open ? <PathText text={r.full} /> : r.name}</em><span className={r.bad ? 'bad' : ''}>{r.bad ? t('read.failed') : r.wait ? '…' : ''}</span></div>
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
// 말풍선의 자리. 보낸 글(st)은 옆에 어디까지 갔는지 적는다: 자리를 차지하지 않아 기록에 적혀 사라져도 대화가 움직이지 않는다.
// 내 마지막 글(pen)에는 밑에 연필이 있다. PC는 마우스를 올리면, 휴대폰은 말풍선을 누르면 보인다. 자리는 늘 있고(room: 곧 연필이 붙을 글), 앞 글(older)이거나 그 뒤에 보낸 글이 있으면(old) 다음 항목과의 사이에 겹쳐 떠서 대화가 움직이지 않는다
function Spot({ sid, rec, it, side = 'mine', room = false, older = false, old = false, children }) {
  const t = useT();
  const [on, setOn] = useState(false);
  return (
    <div className={`rv-${side}${rec || room ? ' has' : ''}${rec && old ? ' old' : ''}${rec && on ? ' on' : ''}`} data-role={rec ? 'read-mine' : undefined} data-pend={it.st} onClick={rec ? () => { if (!String(getSelection() || '')) setOn((x) => !x); } : undefined}>
      {children}
      {it.st ? <i className="rv-st" role="status" data-role="read-pend" title={t(`read.pend.${it.st}Hint`)}>{t(`read.pend.${it.st}`)}</i> : null}
      {!rec ? null : <button type="button" className="rv-pen nodrag" data-action="read-edit" title={t('read.edit.pen')} aria-label={t('read.edit.pen')} onMouseDown={stop} onDoubleClick={stop} onClick={(e) => { stop(e); setWrote(sid, null); setEdit(sid, { rec, seq: it.seq, text: it.text, k: 'edit', ...(older ? { older: true } : {}) }); }}><Ic k="edit" /></button>}
    </div>
  );
}
// 말풍선 자리의 글 칸(lib/read-edit.js). 실패하면 글을 쥔 채 어디까지 됐는지 적는다
function EditBox({ s, ed, subs, phone }) {
  const t = useT(), id = s.sessionId, box = useRef(null), busy = ['busy', 'done', 'check'].includes(ed.k), asks = ed.k === 'ask';
  const grow = () => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } };
  useLayoutEffect(grow, [ed.text]);
  useEffect(() => { const el = box.current; if (!el) return; el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); el.parentElement.scrollIntoView({ block: 'nearest' }); }, []);
  const send = () => sendEdit(api, s), cancel = () => { if (!busy) setEdit(id, asks ? { ...ed, k: ed.at ? 'fail' : 'edit', ask: undefined, files: undefined } : null); }; // 확인에서 취소하면 고치던 글로 돌아간다
  const key = (e) => { e.stopPropagation(); const k = editKey({ key: e.key, shiftKey: e.shiftKey, keyCode: e.keyCode, isComposing: e.nativeEvent.isComposing }, phone, ed.k === 'fail' && ed.at !== 'none'); if (!k) return; e.preventDefault(); if (k === 'send') send(); else cancel(); };
  return (
    <div className="rv-edit nodrag" data-role="read-editbox" data-k={ed.k} data-at={ed.at} onMouseDown={stop} onDoubleClick={stop}>
      <textarea ref={box} rows={1} value={ed.text} readOnly={busy} aria-label={t('read.edit.label')} data-field="read-edit" onChange={(e) => setEdit(id, { ...ed, text: e.target.value })} onKeyDown={key} />
      {ed.k === 'fail' ? <div className="no" role="alert" data-role="read-edit-why">{t(atKey(ed.at))}{ed.reason ? ` ${t(whyKey(ed.reason))}` : ''}{ed.draft ? ` ${t('read.edit.draft')}` : ''}{ed.wrote ? ` ${t(`read.edit.wrote.${ed.wrote}`)}` : ''}</div> : null}
      {asks ? <div className="drop" role="status" data-role="read-edit-drop">{dropParts(ed.ask).map(([k, x]) => t(k, x)).join(' ')}</div> : null}
      {asks && ed.ask.files ? <label className="files"><input type="checkbox" data-field="read-edit-files" checked={!!ed.files} onChange={(e) => setEdit(id, { ...ed, files: e.target.checked })} /><span><b>{t('read.edit.files')}</b><small>{t('read.edit.filesNote')}</small></span></label> : null}
      <div className="go">
        <span data-role="read-edit-note">{ed.k === 'check' ? t('read.edit.check') : busy ? t('read.edit.busy') : subs && subs.running && ed.at !== 'taken' && ed.at !== 'maybe' ? t('read.edit.subs') : phone || asks ? '' : t('read.edit.keys')}</span>
        <button type="button" data-action="read-edit-cancel" disabled={busy} onClick={(e) => { stop(e); cancel(); }}>{t('read.edit.cancel')}</button>
        <button type="button" className="send" data-action="read-edit-send" disabled={busy || !ed.text.trim()} onClick={(e) => { stop(e); sendEdit(api, s, { yes: asks }); }}>{t(asks ? 'read.edit.sendDrop' : 'read.edit.send')}</button>
      </div>
    </div>
  );
}
const Item = memo(function Item({ it, fresh, detail, st, pen, older, old, room, sid }) {
  const t = useT();
  const cls = fresh ? ' in' : '';
  if (it.type === 'tools') return <div className={`rv-it${cls}`}><Tools calls={it.calls} detail={detail} /></div>;
  if (it.type === 'assistant') return <div className={`rv-ans nodrag${cls}`} data-role="read-answer" onMouseDown={stop}><Markdown text={it.text} boldHeads /></div>;
  if (it.type === 'bgdone') return <div className={`rv-note${cls}`} data-role="read-bgdone" title={it.summary}>{t('sdkFace.bgDone')}{it.summary ? `: ${it.summary}` : ''}</div>;
  // 이 세션이 남에게 보낸 글: 받은 말풍선과 헷갈리지 않게 채우지 않은 칸에 보내기 표시와 들어갔는지를 적는다
  if (it.type === 'sent') { const k = sentKey(st); return <Bubble cls={`rv-sent${cls}`} role="read-sent" k="sent" st={st} head={<><Ic k="send" /><span>{t('read.sentTo', { name: it.to || '?' })}</span>{k ? <i data-role="read-sent-state">{t(k)}</i> : null}</>} text={it.text} lines={4} />; }
  const w = it.who || { k: 'human' };
  if (w.k === 'human' || w.k === 'entry') return <Spot sid={sid} rec={pen} it={it} older={older} old={older || old} room={room}><Bubble cls={`rv-me${cls}`} role="read-me" k={w.k} head={w.k === 'entry' && w.name ? `⇄ ${w.name}` : null} text={it.text} lines={12} /></Spot>;
  return <Spot it={it} side="yours"><Bubble cls={`rv-peer${cls}`} role="read-peer" k={w.k} head={w.k === 'board' ? 'Atrium' : w.name ? `@${w.name}` : t('read.someone')} text={w.k === 'board' ? it.text.replace(/^\[Atrium[^\]\n]*\]\s*/, '') : it.text} lines={4} /></Spot>;
}, (a, b) => a.fresh === b.fresh && a.detail === b.detail && a.st === b.st && a.pen === b.pen && a.older === b.older && a.old === b.old && a.room === b.room && itemKey(a.it) === itemKey(b.it) && itemSig(a.it) === itemSig(b.it));

// 대화가 시작되는 자리: CLI의 시작 화면처럼 하네스와 버전, 모델과 요금제, 폴더
function Intro({ s, info }) {
  const k = kindOf(shownKind(s)), logo = logoFor(k, 'ready'), i = info || {};
  const model = [modelLine(s), i.plan].filter(Boolean).join(' · ');
  return (
    <div className="rv-intro nodrag" data-role="read-intro" onMouseDown={stop}>
      {logo ? <img src={logo} alt="" draggable={false} /> : <span className="mark" aria-hidden="true">{k.mark}</span>}
      <div><b>{k.label}{i.version ? <small>v{String(i.version).replace(/^v/, '')}</small> : null}</b>{model ? <span>{model}</span> : null}<span className="dir"><PathLink path={s.cwd || i.cwd}>{s.cwd || i.cwd}</PathLink></span></div>
    </div>
  );
}
// 맨 아래에 늘 남는 칸. 왼쪽은 어떻게·어디서(권한 방식, 폴더, 브랜치와 워크트리), 오른쪽은 얼마나(모델, 맥락, 사용량, 비용). 좁으면 두 줄로 접힌다
function Meter({ m }) {
  const t = useT(), label = m.k === 'ctx' ? t('read.context') : m.k, pct = m.pct == null ? null : Math.round(m.pct);
  return (
    <span className="mt" data-k={m.k} data-level={m.level || undefined} title={[label, m.text, pct == null ? null : `${pct}%`].filter(Boolean).join(' ')}>
      <i>{label}</i>{pct == null ? null : <span className="gauge" aria-hidden="true"><span style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} /></span>}
      <b>{pct == null ? m.text : `${pct}%`}</b>{pct != null && m.text ? <small>{m.text}</small> : null}
    </span>
  );
}
function StatusBar({ s, v, phone = false }) {
  const t = useT();
  const [open, setOpen] = useState(false); // 휴대폰: 나머지를 펼쳤는가(기억하지 않는다)
  const usage = useStore((st) => st.usage);
  const x = useMemo(() => statusOf(s, v.info, v.line, usage), [s.model, s.effort, s.kind, s.billing, v.info, v.line, usage]); // eslint-disable-line react-hooks/exhaustive-deps
  const i = v.info || {}, p = i.perm, g = i.git, dir = s.cwdNow || i.cwd || s.cwd || '';
  const parent = dir.replace(/[\\/]+$/, '').split(/[\\/]/).slice(-2, -1)[0];
  const perm = p ? <span className="perm" data-role="read-perm" data-perm={p.id} title={`${t('settings.permissionMode')}: ${p.raw}\n${t(`read.permHint.${p.id}`)}`}><Ic k={PATHS[p.id] ? p.id : 'ask'} /><b>{t(`read.perm.${p.id}`)}</b><small>{p.raw}</small></span> : null;
  const branch = g && g.branch ? <span className="git" data-role="read-git" title={g.branch}><Ic k="branch" /><b>{g.branch}</b>{g.worktree ? <i className="wt">{t('read.worktree')}</i> : null}<i className={g.changed ? 'chg' : 'cln'}>{g.changed ? t('read.changed', { n: g.changed }) : t('read.clean')}</i></span> : null;
  const cost = x.cost ? <span className="cost" data-role="read-cost" data-billed={x.billed ? '1' : '0'} title={t(x.billed ? 'read.cost' : 'read.costEquivHint')}>{x.billed ? x.cost : <><i className="eq">{t('read.costEquiv')}</i> {x.cost}</>}</span> : null;
  // 휴대폰: 늘 한 줄(권한 방식, 맥락, 모르면 폴더). 줄을 누르면 나머지가 그 위로 펼쳐진다
  if (phone) {
    const ctx = x.meters.find((m) => m.k === 'ctx' && m.pct != null), rest = x.meters.filter((m) => m !== ctx);
    return (
      <div className="rv-bar one" data-role="read-status" data-open={open ? '1' : '0'}>
        {open ? <div className="more" data-role="read-bar-more">
          {dir ? <div className="g"><span className="dir" data-role="read-dir"><Ic k="folder" /><span className="nm">{parent && !/^[A-Za-z]:$/.test(parent) ? <em>{parent} / </em> : null}{baseName(dir)}</span></span></div> : null}
          {branch ? <div className="g">{branch}</div> : null}
          {rest.length || x.cost || x.extra.length ? <div className="g">{rest.map((m) => <Meter key={m.k} m={m} />)}{cost}{x.extra.map((c, n) => <span key={n} className="ex">{c}</span>)}</div> : null}
        </div> : null}
        <button type="button" className="line" data-action="read-bar" aria-expanded={open} aria-label={[p ? t(`read.perm.${p.id}`) : null, ctx ? `${t('read.context')} ${Math.round(ctx.pct)}%` : baseName(dir), t(open ? 'read.barLess' : 'read.barMore')].filter(Boolean).join(', ')} onClick={() => setOpen((o) => !o)}>
          {perm}{ctx ? <Meter m={ctx} /> : dir ? <span className="dir"><Ic k="folder" /><span className="nm">{baseName(dir)}</span></span> : null}
          <span className="up"><Ic k="chev" /></span>
        </button>
      </div>
    );
  }
  return (
    <div className="rv-bar nodrag" data-role="read-status" onMouseDown={stop}><div className="in2">
      <div className="g">
        {perm}
        {dir ? <span className="dir" data-role="read-dir" title={dir}><Ic k="folder" /><PathLink path={dir}>{parent && !/^[A-Za-z]:$/.test(parent) ? <em>{parent} / </em> : null}{baseName(dir)}</PathLink></span> : null}
        {branch}
      </div>
      <div className="g">
        {x.model ? <span className="mdl"><b>{x.model}</b>{x.effort ? <small>{x.effort}</small> : null}</span> : null}
        {x.meters.map((m) => <Meter key={m.k} m={m} />)}
        {cost}
        {x.extra.map((c, n) => <span key={n} className="ex">{c}</span>)}
      </div>
    </div></div>
  );
}

// 대화 목록. room: 대화 끝 아래에 빈 자리를 둔다(크기는 read.css의 .rv-room)
// place: 읽던 자리를 밖에 맡긴다({ get, set }, "내 대화"의 칸은 화면에서 멀어지면 내려갔다가 돌아온다). 끝을 보고 있었으면 null, 아니면 맨 위에 보이던 항목과 그 자리
// down: 바뀌면 끝으로 내린다(보낸 뒤)
function ReadLog({ s, read, items, detail = false, tail = null, tailKey = '', room = false, phone = false, place = null, down = 0 }) {
  const t = useT();
  const { v, follow, older } = read;
  // 고치는 중이면 그 말풍선 자리에 글 칸. 그 메시지가 이미 대화에서 빠졌으면(거뒀지만 보내지 못함) 대화 끝에 둔다
  const sid = s.sessionId, ed = useSyncExternalStore(onEdit, () => editOf(sid));
  const edAt = ed && v.loaded ? items.some((x) => x.type === 'user' && x.seq === ed.seq) && v.rec === ed.rec : false;
  const over = !!ed && ed.k === 'done' && v.loaded && !edAt;
  useEffect(() => { if (!ed || ed.k !== 'done') return undefined; if (over) { setEdit(sid, null); return undefined; } const h = setTimeout(() => setEdit(sid, null), 8000); return () => clearTimeout(h); }, [ed, over, sid]);
  const editBox = ed && !over ? <EditBox key="edit" s={s} ed={ed} subs={v.subs} phone={phone} /> : null;
  const wrote = useSyncExternalStore(onEdit, () => wroteOf(sid));
  useEffect(() => { if (!wrote || wrote === 'failed') return undefined; const h = setTimeout(() => setWrote(sid, null), 30000); return () => clearTimeout(h); }, [wrote, sid]); // 못 되돌렸다는 말은 누를 때까지 둔다
  const penOn = !ed && !isAsking(s) && (s.state === 'ready' || s.state === 'working');
  // 보냈지만 아직 기록에 없는 글: 대화 끝, 지금 하는 일 위에. 고치는 칸에 든 글은 그 칸이 보인다
  const wait = useMemo(() => pendItems(v.pend, v.msgs, ed && !over ? ed.text : null), [v.pend, v.msgs, ed, over]);
  const mine = wait.findLast((x) => x.who && x.who.k === 'human' && !x.cmd), pens = kindOf(s.kind).id === 'claude' && s.billing !== 'sdk';
  const box = useRef(null), body = useRef(null), gap = useRef(null), size = useRef('');
  const back = useRef(null); if (back.current === null) back.current = (place && place.get()) || false; // 돌아갈 자리. 찾으면 false
  const [up, setUp] = useState(false);
  const [draw, setDraw] = useState(DRAW);
  const seen = useRef(null); // 이미 그린 항목. 첫 받기·위로 더 받기로 온 것은 들어오는 움직임이 없다
  const anchor = useRef(null); // 위로 더 받는 동안 붙잡아 둘 항목 { el, top, last }
  const all = useMemo(() => joinPend(items, wait, v.msgs), [items, wait]); // eslint-disable-line react-hooks/exhaustive-deps
  // 위를 읽는 동안은 맨 위에 그린 항목을 붙잡아 둔다(새 항목이 와도 읽던 것이 밀려 사라지지 않게)
  const first = useRef(null);
  const held = !follow.current && first.current ? all.findIndex((x) => itemKey(x) === first.current) : -1;
  const n = held >= 0 ? Math.max(draw, all.length - held) : draw;
  const list = all.length > n ? all.slice(all.length - n) : all;
  first.current = list.length ? itemKey(list[0]) : null;
  const quiet = !seen.current || anchor.current != null;
  if (v.loaded) { const m = seen.current || new Map(); for (const it of list) { const k = itemKey(it); if (!m.has(k)) m.set(k, !quiet); } seen.current = m; }
  // 대화가 칸에 다 들어가면 빈 자리는 남은 만큼만 차지해 스크롤이 생기지 않는다. 넘치면 제 크기(10은 .rv-room의 min-height)
  const fit = () => { const el = box.current, g = gap.current; if (el && g) el.toggleAttribute('data-over', el.scrollHeight - g.offsetHeight + 10 > el.clientHeight); };
  const bottom = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; };
  const kidOf = (i) => { const b = body.current; if (!b) return null; const pre = [...b.children].findIndex((x) => !x.matches('.rv-intro, .rv-older, .rv-note.mid')); return pre < 0 ? null : b.children[pre + i] || null; };
  // 맡겨 둔 자리로 돌아간다. 그 항목이 아직 그려지지 않았으면 더 그리고, 받은 것에 없으면 위로 몇 번 더 받는다
  const goBack = () => {
    const p = back.current, el = box.current; if (!p || !v.loaded || !el) return false;
    const i = all.findIndex((x) => itemKey(x) === p.key);
    if (i < 0) { if (all.length && v.more && (p.tries = (p.tries || 0) + 1) <= 8) { follow.current = false; older(); return true; } back.current = false; follow.current = true; return false; }
    follow.current = false;
    if (all.length - i > list.length) { setDraw(all.length - i + 6); return true; }
    const kid = kidOf(i - (all.length - list.length)); back.current = false; if (!kid) return false;
    el.scrollTop += (kid.getBoundingClientRect().top - el.getBoundingClientRect().top) / scaleOf(el) - p.top; setUp(true);
    return true;
  };
  const keep = () => { // 지금 자리를 맡긴다
    const el = box.current; if (!place || back.current || !v.loaded || !el || !el.clientHeight) return;
    setUp(!follow.current);
    if (follow.current) { place.set(null); return; }
    const top = el.getBoundingClientRect().top, k = scaleOf(el);
    for (let i = 0; i < list.length; i++) { const r = kidOf(i); if (!r) return; const q = r.getBoundingClientRect(); if (q.bottom > top + 1) { place.set({ key: itemKey(list[i]), top: (q.top - top) / k }); return; } }
  };
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    fit();
    if (back.current && goBack()) return;
    const a = anchor.current;
    if (a) { if (a.el && a.el.isConnected) el.scrollTop += a.el.getBoundingClientRect().top / scaleOf(el) - a.top; if (a.last) anchor.current = null; } else if (follow.current) bottom();
  }, [all, draw, tailKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // 칸 크기가 바뀌어도(카드 크기, 휴대폰 키보드) 끝을 보고 있었으면 끝에 머문다
    const el = box.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
    // 카드 크기가 그대로면(도구 줄을 펼쳐 스크롤 막대가 생겼을 때) 끝으로 옮기지 않는다: 누른 줄이 달아난다
    const ro = new ResizeObserver(() => { fit(); const now = `${el.offsetWidth}x${el.offsetHeight}`; if (now !== size.current && follow.current) bottom(); size.current = now; }); ro.observe(el);
    const grow = new ResizeObserver(fit); if (body.current) grow.observe(body.current); // 도구 줄을 펼치고 접을 때(스크롤 자리는 그대로)
    return () => { ro.disconnect(); grow.disconnect(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 크기가 막 바뀌었으면(위의 ResizeObserver가 아직 안 봤다) 끝과의 거리가 달라졌을 뿐 사람이 올린 것이 아니다
  const onScroll = () => { const el = box.current; if (!el) return; hold(); if (size.current && size.current !== `${el.offsetWidth}x${el.offsetHeight}`) return; follow.current = atEnd(el.scrollHeight - el.scrollTop - el.clientHeight, gap.current ? gap.current.offsetHeight : 0); if (follow.current && draw > DRAW && all.length <= DRAW) setDraw(DRAW); keep(); };
  // 붙잡은 항목이 지금 있는 자리(받는 동안 사람이 스크롤하면 그 자리로 바뀐다)
  function hold() { const a = anchor.current, el = box.current; if (a && a.el && a.el.isConnected && el) a.top = a.el.getBoundingClientRect().top / scaleOf(el); }
  useEffect(() => { if (!down) return; back.current = false; follow.current = true; setUp(false); if (place) place.set(null); bottom(); }, [down]); // eslint-disable-line react-hooks/exhaustive-deps
  const more = (e) => {
    stop(e);
    const fetch = all.length <= n + DRAW_MORE && v.more;
    const a = anchor.current = { el: e.currentTarget.nextElementSibling, top: 0, last: !fetch }; hold();
    follow.current = false; setDraw(n + DRAW_MORE);
    if (fetch) older().finally(() => { a.last = true; setTimeout(() => { if (anchor.current === a) anchor.current = null; }, 500); }); // 받은 것을 그린 뒤에 놓는다(다음 프레임이 그리기보다 먼저 올 수 있다)
  };
  const hidden = all.length > list.length || v.more;
  const why = !v.loaded ? null : v.why && v.why !== 'no_record' ? 'read.unreadable' : !all.length ? 'read.empty' : null; // 읽지 못하는 기록이면 보낸 글이 있어도 말한다
  const bare = !v.loaded || (!!why && !all.length);
  return (
    <div className={`rv-log nowheel${room ? ' roomy' : ''}`} ref={box} onScroll={onScroll} data-role="read-log" data-n={list.length} data-loaded={v.loaded ? '1' : '0'}>
      <div className={`rv-body${bare ? ' bare' : ''}`} ref={body}>
      {v.loaded && !hidden && <Intro s={s} info={v.info} />}
      {!v.loaded && <div className="rv-note mid">{t('common.loading')}</div>}
      {why && <div className="rv-note mid" data-role="read-empty">{t(why)}</div>}
      {hidden && all.length > 0 && <button type="button" className="rv-older nodrag" data-action="read-older" onMouseDown={stop} onClick={more}>{t('read.older')}</button>}
      {list.map((it) => edAt && it.type === 'user' && it.seq === ed.seq ? editBox : <Item key={itemKey(it)} sid={sid} pen={penOn && it.type === 'user' && (it.seq === v.edit || it.ed) ? v.rec : undefined} older={!!it.ed && it.seq !== v.edit} old={!!mine} room={pens && it === mine} it={it} fresh={!!seen.current.get(itemKey(it))} detail={detail} st={it.type === 'sent' && v.out ? v.out[it.did] : undefined} />)}
      {edAt ? null : editBox}
      {wrote ? <button type="button" className={`rv-note rv-wrote nodrag${wrote === 'failed' ? ' bad' : ''}`} data-role="read-edit-wrote" data-k={wrote} title={t('read.edit.hide')} onMouseDown={stop} onClick={(e) => { stop(e); setWrote(sid, null); }}>{t(`read.edit.wrote.${wrote}`)}</button> : null}
      {tail}
      </div>
      {room && !bare ? <div className="rv-room" ref={gap} aria-hidden="true" /> : null}
      {place && up && !bare ? <div className="rv-down"><button type="button" data-action="read-down" onClick={(e) => { stop(e); back.current = false; follow.current = true; setUp(false); place.set(null); bottom(); }}><Ic k="chev" />{t('read.down')}</button></div> : null}
    </div>
  );
}

// answered: 바로 아래 칸에서 그 질문에 답할 수 있으면 노란 줄을 그리지 않는다(같은 질문이 두 번 보인다)
// 지금 하는 일(대화 끝) 또는 답이 필요하다는 노란 줄(맨 아래). 자리는 place, 그 자리가 아니면 그리지 않는다. onText: 글을 누르면(휴대폰: 질문 카드 열기), 없으면 온 글로 편다
function NowRow({ s, read, items, error = null, onTerminal, onText, place, answered = false }) {
  const t = useT();
  const [, tick] = useState(0);
  const [open, setOpen] = useState(false);
  const work = s.state === 'working';
  useEffect(() => { if (!work) return undefined; const h = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(h); }, [work]);
  const x = nowRow(s, { items, steps: read.v.steps, turn: read.v.turn, running: read.v.now, fail: read.v.fail, error }, t);
  const st = x.steps ? stepMarks(x.steps) : null;
  useEffect(() => { setOpen(false); }, [x.text]);
  if (rowPlace(x) !== place || (read.hold && x.k === 'work') || (answered && x.k === 'ask')) return null;
  const tap = x.k === 'ask' && onText;
  const press = (e) => { stop(e); if (tap) onText(); else setOpen((v) => !v); };
  return (
    <div className={`rv-now ${place} ${x.k}${open ? ' open' : ''}`} data-role="read-now" data-k={x.k}>
      <span className="rv-dot" aria-hidden="true" />
      <button type="button" className={`txt nodrag${tap ? ' tap' : ''}`} data-action={tap ? 'read-ask' : 'read-now-text'} title={x.text} onMouseDown={stop} onClick={press}><span>{x.text}</span>{tap ? <Ic k="chev" /> : null}</button>
      {st ? <span className="steps" data-role="read-steps" title={t('read.steps', { n: st.label })} aria-label={t('read.steps', { n: st.label })}>{st.marks.map((m, i) => <i key={i} className={m} />)}{st.many ? <small>{st.label}</small> : null}</span> : null}
      {x.ms != null ? <span className="t" data-role="read-time">{durText(x.ms, t)}</span> : null}
      {x.act === 'terminal' && onTerminal ? <button type="button" className="go nodrag" data-action="read-terminal" onMouseDown={stop} onClick={(e) => { stop(e); onTerminal(); }}>{t('read.answerInTerminal')}</button> : null}
    </div>
  );
}

// 멈추기: 대화 칸 오른쪽 아래에 떠 있어 위로 올려 보는 동안에도 보인다. 누르면 "멈추는 중", 그대로면 까닭을 옆에 적는다(lib/read-view.js stopView)
function StopButton({ s, turn }) {
  const t = useT();
  const [press, setPress] = useState(null);
  const [, tick] = useState(0);
  const on = canStop(s, turn), x = stopView(press, s);
  useEffect(() => { if (x.k !== 'busy') return undefined; const h = setTimeout(() => tick((n) => n + 1), STOP_SLOW_MS + 50); return () => clearTimeout(h); }, [x.k, press]);
  useEffect(() => { if (!on) setPress(null); }, [on]);
  if (!on) return null;
  const go = (e) => {
    stop(e); if (x.k === 'busy') return;
    const p = stopPress(s), no = (why) => setPress((c) => (c && c.at === p.at ? { ...c, no: why } : c));
    setPress(p);
    api.call('session.stopTurn', { session: s.sessionId }).then((r) => { if (r && !r.sent && STOP_WHY.includes(r.reason)) no(r.reason); }).catch(() => no('failed'));
  };
  const note = x.k === 'slow' ? 'slow' : x.k === 'no' ? x.why : null;
  return (
    <span className="rv-stop nodrag" data-role="read-stop" data-k={x.k} onMouseDown={stop}>
      {note ? <span className="why" role="status" data-role="read-stop-why">{t(`read.stop.${note}`)}</span> : null}
      <button type="button" data-action="read-stop" aria-disabled={x.k === 'busy'} title={t('read.stop.hint')} onMouseDown={stop} onDoubleClick={stop} onClick={go}><i aria-hidden="true" />{t(x.k === 'busy' ? 'read.stop.busy' : 'read.stop.do')}</button>
    </span>
  );
}

// 서브에이전트(읽기 전용): 상태 칸 위에 붙박이이고 모양은 대화의 도구 줄·"생각하는 중" 줄과 같다. 머리줄을 누르면 모두 보인다(기억하지 않는다). 하나뿐이면 머리줄 없이 그 줄만 있고 누르면 글이 다 보인다
// 낮은 카드와 휴대폰은 머리줄만 있고 누르면 목록이 열린다(read.css)
const nums = (text) => text.split(/(\d+)/).map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x));
function SubStrip({ v }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const box = useRef(null), run = !!(v && v.running);
  useEffect(() => { if (!run) return undefined; const h = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(h); }, [run]);
  const x = subStrip(v, t, { open });
  useEffect(() => { setOpen(false); }, [!x, !!(x && x.one)]); // eslint-disable-line react-hooks/exhaustive-deps
  // 오른쪽 끝을 대화 글에 맞춘다: 대화 칸의 스크롤 막대만큼 안쪽(목록에 제 막대가 있으면 그만큼 뺀다)
  const fit = () => {
    const el = box.current, rv = el && el.closest('.rv'), log = rv && rv.querySelector('.rv-log'), ls = el && el.querySelector('.ls'); if (!log) return null;
    const sb = log.offsetWidth - log.clientWidth; el.style.setProperty('--sb', sb + 'px'); ls.style.setProperty('--sb', Math.max(0, sb - (ls.offsetWidth - ls.clientWidth)) + 'px'); return log;
  };
  const at0 = document.activeElement, held = !!(box.current && box.current.contains(at0) && at0.matches(':focus-visible')); // 하나에서 여럿으로 바뀌면 누르던 단추가 다른 단추가 된다: 키보드 포커스를 잇는다
  useLayoutEffect(() => {
    fit(); const el = box.current; if (held && el && !el.contains(document.activeElement)) { const b = el.querySelector('[data-action=read-subs]'); if (b) b.focus({ preventScroll: true }); }
  });
  useEffect(() => { const log = fit(); if (!log || typeof ResizeObserver === 'undefined') return undefined; const ro = new ResizeObserver(() => fit()); ro.observe(log); return () => ro.disconnect(); }, [!x]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!x) return null;
  const flip = (e) => { stop(e); setOpen((o) => !o); };
  const row = (r) => <>
    {r.state === 'running' ? <span className="rv-dot" aria-hidden="true" /> : <Ic k={r.state === 'done' ? 'check' : 'cross'} />}
    <b>{r.name}</b><span className="w">{r.text}</span>{r.ms != null ? <span className="t">{durText(r.ms, t)}</span> : null}
  </>;
  const at = (r) => ({ className: `ro ${r.state}`, 'data-role': 'read-sub', 'data-state': r.state, title: r.text ? `${r.name}\n${r.text}` : r.name });
  return (
    <div ref={box} className={`rv-subs nodrag${open ? ' open' : ''}${x.one ? ' one' : ''}`} data-role="read-subs" data-open={open ? '1' : '0'} data-running={v.running} data-total={v.total} onMouseDown={stop}>
      {x.one ? null : <button type="button" className="hd" data-action="read-subs" aria-expanded={open} onClick={flip}>
        <Ic k="agent" /><span className="ti">{t('read.sub.title')}</span><span className="n">{nums(x.head.join(' · '))}</span>{x.bad ? <em>{x.head.length ? '· ' : ''}{x.bad}</em> : null}{x.cut ? <span className="cut">{x.head.length || x.bad ? '· ' : ''}{nums(x.cut)}</span> : null}<span className="up"><Ic k="chev" /></span>
      </button>}
      <div className="ls" data-role="read-subs-list">
        {x.rows.map((r) => (x.one ? <button key="one" type="button" {...at(r)} data-action="read-subs" aria-expanded={open} aria-label={`${t('read.sub.title')}: ${[r.name, r.text, r.ms != null ? durText(r.ms, t) : ''].filter(Boolean).join(', ')}`} onClick={flip}>{row(r)}</button> : <div key={r.key} {...at(r)}>{row(r)}</div>))}
        {x.more > 0 ? <div className="mo" data-role="read-subs-more">{t('read.sub.more', { n: x.more })}</div> : null}
      </div>
    </div>
  );
}

function useReadItems(s) {
  const read = useRead(s);
  const items = useMemo(() => visibleItems(dropAsked(buildItems(read.v.msgs, { max: Infinity }), s)), [read.v.msgs, s.state, s.ask]); // eslint-disable-line react-hooks/exhaustive-deps
  return { read, items };
}
export function ReadView(props) { return <Read key={props.s.sessionId} {...props} />; }
// room: 대화 끝 아래의 빈 자리(PC). 캔버스 카드와 "내 대화"의 칸에 준다. 캔버스의 SDK 카드와 휴대폰에는 없다
// float: 아래 칸 바로 위 오른쪽에 뜨는 단추(휴대폰의 할 일). 대화 끝에는 그만큼 자리를 둔다
// ask: 상태 칸 바로 위의 물음("내 대화"의 질문 상자). place·down은 ReadLog. slim: 상태 칸을 휴대폰처럼 한 줄로(좁은 칸)
function Read({ s, className = '', error = null, onTerminal, onText, float = null, room = false, ask = null, answered = false, place = null, down = 0, slim = false, size = FONT }) {
  const { read, items } = useReadItems(s);
  const t = useT();
  const scale = useStore((st) => st.termScale);
  const now = nowRow(s, { items, steps: read.v.steps, turn: read.v.turn, running: read.v.now, fail: read.v.fail, error }, t);
  const dirs = [s.cwdNow, s.git && s.git.cwd, s.cwd, s.git && s.git.root].filter(Boolean).join('|');
  const bases = useMemo(() => [...new Set(dirs.split('|'))], [dirs]);
  return (
    <PathBases.Provider value={bases}><TextPiece.Provider value={PathText}><HrefPiece.Provider value={PathHref}>
    <div className={`rv ${className}${float ? ' floats' : ''}${canStop(s, read.v.turn) ? ' stops' : ''}`} data-role="read-view" style={className === 'phone' ? undefined : { fontSize: `${Math.round(size * scale * 10) / 10}px` }}>
      <ReadLog key={read.v.rec || ''} s={s} read={read} items={items} detail={s.billing === 'sdk'} room={room} phone={className === 'phone'} place={place} down={down} tailKey={`${rowPlace(now) === 'tail' && !read.hold ? now.k : ''}${float ? '+' : ''}`} tail={<NowRow place="tail" s={s} read={read} items={items} error={error} />} />
      <div className="rv-foot" data-role="read-foot">
        <div className="rv-float"><StopButton s={s} turn={read.v.turn} />{float}</div>
        <NowRow place="foot" s={s} read={read} items={items} error={error} onTerminal={onTerminal} onText={onText} answered={answered} />
        <SubStrip v={read.v.subs} />
        {ask}
        <StatusBar s={s} v={read.v} phone={slim || className === 'phone'} />
      </div>
    </div>
    </HrefPiece.Provider></TextPiece.Provider></PathBases.Provider>
  );
}

// "터미널에서 답하기"로 터미널로 연 카드인가. 질문이 사라지고 조금 지나면 읽기로 돌려놓는다(이어지는 다음 질문이면 그대로)
export function useReadAgain(s) {
  const id = s.sessionId, once = useStore((st) => st.termOnce.has(id)), ask = isAsking(s);
  useEffect(() => { if (!once || ask) return undefined; const h = setTimeout(() => setTermOnce(id, false), BACK_MS); return () => clearTimeout(h); }, [id, once, ask]);
  return once;
}

// "읽기 | 터미널" 스위치. PC에서는 어느 카드에서 눌러도 모든 카드가 함께 바뀐다
export function FaceSwitch({ on, onPick, className = '', title }) {
  const t = useT();
  const cell = (v, label) => <button type="button" className={on === v ? 'on' : ''} data-action={v ? 'face-read' : 'face-term'} aria-pressed={on === v} onMouseDown={stop} onDoubleClick={stop} onClick={(e) => { stop(e); if (on !== v) onPick(v); }}>{label}</button>;
  return <span className={`rv-seg nodrag ${className}`} role="group" title={title} aria-label={t('read.switch')} data-role="face-switch" data-on={on ? 'read' : 'term'}>{cell(true, t('read.read'))}{cell(false, t('read.terminal'))}</span>;
}
