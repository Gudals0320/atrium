// 세션끼리 연결(ARCH 4절 F, 7.1 연결선, P4)
// - 연결선: 누가 누구에게 일을 시켰는지(F1), 판에서 정한 역할(F2), 누가 띄웠는지(F3). 선 위에 역할, 마지막 지시 앞부분, 받는 쪽 상태가 보인다.
// - 같은 저장소 선(F4): 워크트리 세션과 본 저장소 쪽 세션. 점선이고 누르지 않는다.
// - 선을 누르면 오간 기록, 판에서 노드를 이으면 역할을 묻는다.
// - P11: 띄움·시킴(알아챈 지시)은 얇은 초록 곡선과 끝점(목업의 가지 선), 판에서 정한 역할은 파랑, 같은 저장소는 회색 점선으로 구분한다(styles.css).
//   하위 세션(P8)처럼 띄우면서 역할도 정한 선은 data-kind는 role 그대로 두고 색만 띄움(초록, .spawn)으로 그린다
import { useEffect, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, useStore as useFlowStore } from '@xyflow/react';
import { useStore, getState, toast, openDialog } from './store.js';
import { api } from './api.js';
import { STATE_LABEL, agoText, labelFit } from './lib/labels.js';
import { linkLabelLevel, shifted, linkLabelHidden } from './lib/link-labels.js'; // P67. P98: linkLabelHidden
import { DOCK_LABEL_ZOOM, dockLabelParts } from './lib/dock-links.js';
import { useT, tMsg, errText, fmtTime, translate, LANGUAGES } from './lib/i18n.js';
import { linkLabel } from '../../../backend/src/links.mjs';
import { shownRole } from './lib/roles.js'; // P141(#17)
import { peerView, relValue, roleOnSwitch } from './lib/link-relation.js'; // P175
import { PEER_ROLE } from '../../../backend/src/relations.mjs'; // P175
import { useDialog } from './dialog.js';

const ACTIVE_MS = 30 * 60 * 1000;

// P46: 덩어리 안 연결 글(Docks.jsx DockLinks)도 같은 상태 알약을 쓴다
export function Pill({ s }) {
  useT();
  if (!s) return null;
  return <span className={`mt-pill st-${s.state}`} data-state={s.state}>{STATE_LABEL[s.state] || s.state}</span>;
}

const zoomBand = (s) => { const z = s.transform[2]; return z < DOCK_LABEL_ZOOM.short ? 0.3 : z < DOCK_LABEL_ZOOM.full ? 0.6 : 1; };

// P67: 한 쌍(방향 상관없이)에 이름표 하나(가장 최근 연결, 나머지 지시 수 +n). 일이 돌거나 결과를 아직 안 봤으면 글을 다 보이고, 아니면 칩(역할과 상태 점)으로 줄인다.
// 마우스를 올리거나 선을 고르거나 그 연결 대화상자가 열려 있으면 다 보인다. 배율은 P46과 같은 경계(0.4 아래 점, 0.8 아래 칩)
export function LinkEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }) {
  const t = useT();
  const link = useStore((st) => st.links.get(id));
  const to = useStore((st) => (link ? st.sessions.get(link.to) : null));
  const lab = data && data.label;
  const dialogOn = useStore((st) => !!(lab && st.dialog && st.dialog.kind === 'link' && lab.pair.includes(st.dialog.linkId)));
  const zoom = useFlowStore(zoomBand);
  const [hover, setHover] = useState(false);
  const [path, lx0, ly0] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  if (!link) return null;
  return <LinkEdgeBody {...{ id, path, lx0, ly0, sourceX, sourceY, targetX, targetY, data, selected, t, link: peerView(link), to, lab, dialogOn, zoom, hover, setHover }} />;
}

function LinkEdgeBody({ id, path, lx0, ly0, sourceX, sourceY, targetX, targetY, data, selected, t, link, to, lab, dialogOn, zoom, hover, setHover }) {
  const [lx, ly] = shifted(lx0, ly0, data);
  const active = to && to.state === 'working' && link.lastAt && Date.now() - link.lastAt < ACTIVE_MS && ['prompt', 'target_submitted', 'target_working'].includes(link.lastKind);
  const kind = link.role ? 'role' : link.observed ? 'observed' : 'spawned';
  const temp = link.transient ? ' transient' : ''; // P171: 일시 연결(옅은 점선)
  const label = !link.role && link.spawned && !link.lastText ? t('links.spawned') : linkLabel({ ...link, role: shownRole(link.role) }); // 띄움만 있는 선은 사전의 글
  const fit = labelFit(data);
  const hot = hover || !!selected || dialogOn;
  const level = lab ? linkLabelLevel({ zoom, awake: lab.awake, hot, compact: fit.compact }) : null;
  const chipText = dockLabelParts(link, {}, { spawned: t('links.spawned'), directed: t('docks.directed') }).role;
  const more = lab && lab.more > 0 ? <span className="mt-edge-more" data-role="link-more" title={t('linkLabel.moreTitle', { n: lab.more })}>{t('linkLabel.more', { n: lab.more })}</span> : null;
  const on = { onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) };
  return <>
    <BaseEdge id={id} path={path} className={`mt-edge ${kind}${link.spawned ? ' spawn' : ''}${active ? ' active' : ''}${temp}`} interactionWidth={0} />
    <path d={path} className="mt-edge-hit" fill="none" stroke="transparent" strokeWidth={24} {...on} />
    {/* P11: 선 양 끝의 작은 점(목업의 가지 선). P98: 덩어리 안쪽 칸 사이 경계에 붙은 끝은 그리지 않는다(Canvas innerEnds) */}
    {!(data && data.hideSource) && <circle className={`mt-edge-end ${kind}${link.spawned ? ' spawn' : ''}${temp}`} cx={sourceX} cy={sourceY} r={4.5} />}
    {!(data && data.hideTarget) && <circle className={`mt-edge-end ${kind}${link.spawned ? ' spawn' : ''}${temp}`} cx={targetX} cy={targetY} r={4.5} />}
    {/* P98·P108: 비켜 놓은 최종 글 자리가 세션 위면 줄인 ● 점도 그리지 않는다 */}
    {lab && !linkLabelHidden(data, { hot: !!selected || dialogOn, x: lx, y: ly }) && <EdgeLabelRenderer>
      <div className={`mt-edge-label ${kind}${link.spawned ? ' spawn' : ''}${temp}${level === 'dot' ? ' compact' : ''} lv-${level}${lab.awake ? ' awake' : ' rest'}${hot ? ' hot' : ''} nodrag nopan`} style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, '--fitw': `${hot ? 460 : fit.maxWidth}px` }}
        data-link={id} data-kind={kind} data-relation={link.relation ? link.relation.relation : undefined} data-transient={link.transient ? '1' : undefined} data-level={level} data-awake={lab.awake ? lab.why : 'rest'} data-more={lab.more || 0} data-pair={lab.pair.length}
        onClick={(e) => { e.stopPropagation(); openDialog({ kind: 'link', linkId: id }); }} title={link.transient ? `${t('links.edgeTitle', { label: label || t('links.link') })}\n${t('tempLinks.title')}` : t('links.edgeTitle', { label: label || t('links.link') })} {...on}>
        {level === 'chip' ? <>
          <span className="mt-edge-text">{chipText}</span>
          {more}
          {to && <i className={`mt-edge-dot st-${to.state}`} data-role="link-dot" />}
        </> : <>
          {link.spawned && <span className="mt-edge-tag">{t('links.spawned')}</span>}
          {link.transient && <span className="mt-edge-tag temp" data-role="link-temp">{t('tempLinks.tag')}</span>}
          {link.peer && link.role !== PEER_ROLE && <span className="mt-edge-tag peer" data-role="link-peer">{t('relations.rel.peer')}</span>}
          <span className="mt-edge-text">{label || t('links.link')}</span>
          {more}
          {(link.observed || link.role) && <Pill s={to} />}
        </>}
      </div>
    </EdgeLabelRenderer>}
  </>;
}

export function RepoEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data }) {
  const t = useT();
  const [path, lx0, ly0] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  const [lx, ly] = shifted(lx0, ly0, data);
  const fit = labelFit(data);
  if (fit.compact || linkLabelHidden(data, { x: lx, y: ly })) return <BaseEdge id={id} path={path} className="mt-edge repo" />; // 틈이 좁거나 세션 위면 글 없이 점선만
  return <>
    <BaseEdge id={id} path={path} className="mt-edge repo" />
    <EdgeLabelRenderer>
      <div className="mt-edge-label repo nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, pointerEvents: 'none', '--fitw': `${fit.maxWidth}px` }} data-repo-edge={id}>
        {t('links.sameRepo')}{data && data.branch ? ` ⎇ ${data.branch}` : ''}
      </div>
    </EdgeLabelRenderer>
  </>;
}

// P175: 관계 토글(잇는 상자는 하위 / 동료, 선 기록은 독립까지). value: 'sub'|'peer'|'none'|그 밖(모두 꺼짐)
export function RelToggle({ value, onChange, disabled, kinds = ['sub', 'peer'] }) {
  const t = useT();
  return (
    <div className="mt-reltoggle" role="radiogroup" aria-label={t('linkRel.as')} data-role="rel-toggle" data-value={value || ''}>
      {kinds.map((k) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`mt-reltoggle-opt${value === k ? ' on' : ''}`} data-rel={k} disabled={disabled} onClick={() => value !== k && onChange(k)}>{t(`relations.rel.${k}`)}</button>
      ))}
    </div>
  );
}

// 고른 관계의 기본 역할 이름(화면 글). 동료는 판의 "동료"(저장할 때 PEER_ROLE로 돌린다)
const roleDefault = (t, rel) => (rel === 'peer' ? t('relations.peerRole') : t('links.defaultRole'));

// 판에서 A → B를 이을 때 역할을 묻는다(F2). P175: 같은 자리에서 하위·동료를 고른다(기본 하위)
export function RoleDialog({ from, to, onClose }) {
  const t = useT();
  const a = useStore((st) => st.sessions.get(from));
  const b = useStore((st) => st.sessions.get(to));
  const [rel, setRel] = useState('sub');
  const [role, setRole] = useState(() => t('links.defaultRole'));
  const [edited, setEdited] = useState(false); // 사람이 역할 이름을 고쳤으면 관계를 바꿔도 그대로
  const [busy, setBusy] = useState(false);
  const box = useDialog(() => onClose()); // P52
  if (!a || !b) return null;
  function pickRel(k) { setRel(k); if (!edited) setRole(roleDefault(t, k)); }
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    const typed = role.trim();
    const sent = rel === 'peer' && typed === t('relations.peerRole') ? PEER_ROLE : typed; // 판의 기본 낱말로 저장(창은 지금 언어로 보인다)
    try {
      const r = await api.call('link.create', { from, to, role: sent, relation: rel });
      toast(t(rel === 'peer' ? 'linkRel.createdPeer' : 'links.created', { a: a.name, b: b.name, role: typed }));
      onClose(r);
    } catch (err) { toast(t('links.createFail', { error: errText(err) }), 'error'); setBusy(false); }
  }
  return (
    <div className="mt-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={box} className="mt-modal" onSubmit={submit} data-role="link-role">
        <h3>{t('links.roleTitle', { a: a.name, b: b.name })}</h3>
        <div className="mt-reltoggle-row"><span className="mt-reltoggle-label">{t('linkRel.asLabel', { b: b.name, a: a.name })}</span><RelToggle value={rel} onChange={pickRel} disabled={busy} /></div>
        <div className="mt-card-sub" data-role="rel-help">{t(rel === 'peer' ? 'linkRel.peerHelp' : 'linkRel.subHelp', { a: a.name, b: b.name })}</div>
        <label>{t('links.roleLabel', { b: b.name })}<input autoFocus value={role} onChange={(e) => { setRole(e.target.value); setEdited(true); }} data-field="role" maxLength={40} /></label>
        <div className="mt-card-sub">{t('links.roleHelp1', { a: a.name, b: b.name })}<span className="mono">{b.agentName}</span>{t('links.roleHelp2', { a: a.name, pane: b.paneId, role: role.trim() || t('links.role') })}</div>
        <div className="mt-card-actions">
          <button className="mt-btn primary" disabled={busy || !role.trim()} data-action="link-submit">{busy ? t('links.linking') : t('links.linkBtn')}</button>
          <button type="button" className="mt-btn ghost" onClick={() => onClose()}>{t('common.cancel')}</button>
        </div>
      </form>
    </div>
  );
}

const EVENT_KINDS = ['role', 'notice', 'unlink', 'prompt', 'prompt_result', 'wait_result', 'keys', 'reply', 'spawn', 'target_submitted', 'target_working', 'target_waiting', 'target_done', 'target_exited'];
const eventLabel = (t, kind) => (EVENT_KINDS.includes(kind) ? t(`links.event.${kind}`) : kind === 'relation' ? t('relations.eventRelation') : kind); // P156: 관계 바뀜
const REL_TAGS = ['assign', 'report', 'share']; // P156: 지시 꼬리표(위 → 하위 지시, 하위 → 위 보고, 동료끼리 공유)

// 선을 누르면 뜨는 오간 기록과 끊기
export function LinkPanel({ linkId, onClose }) {
  const t = useT();
  const link = useStore((st) => st.links.get(linkId));
  const a = useStore((st) => (link ? st.sessions.get(link.from) : null));
  const b = useStore((st) => (link ? st.sessions.get(link.to) : null));
  const [events, setEvents] = useState(null);
  const [confirm, setConfirm] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.call('link.log', { link: linkId }).then((r) => alive && setEvents(r.events)).catch(() => alive && setEvents([]));
    load();
    const off = api.on('link.event', (e) => { if (e.linkId === linkId) load(); });
    return () => { alive = false; off(); };
  }, [linkId]);
  const [parentAsk, setParentAsk] = useState(null); // P81: 부모 → 하위 세션 선이면 "선만 끊기"와 "부모에서도 떼기"
  async function unlink(yes, detach = false) {
    try {
      const r = await api.call('link.delete', { link: linkId, confirm: yes, ...(detach ? { detach: true } : {}) });
      if (r.needsConfirm) { setParentAsk(r.parentLink ? tMsg({ msg: r.parentMsg, message: r.parentMessage }) : null); return setConfirm(tMsg(r)); }
      toast(r.detached ? t('detach.done', { name: r.name, parent: r.from }) : r.cut ? t('links.unlinked', { a: a ? a.name : '' }) : t('links.removed'));
      onClose();
    } catch (e) { toast(t('links.unlinkFail', { error: errText(e) }), 'error'); }
  }
  const [relBusy, setRelBusy] = useState(false);
  async function setRelation(k) { // P175: 선 기록에서 하위·동료·독립 바꾸기(사람이 정한 관계). 독립은 선과 역할을 두고 관계만 바꾼다
    setRelBusy(true);
    // 역할이 옛 관계의 기본 이름이면 새 관계의 기본 이름으로 함께 바꾼다(link.create: 관계 + 역할. P263부터 A에게 역할 알림은 없다). 사람이 쓴 이름은 그대로(relation.set)
    const all = (key) => LANGUAGES.map((l) => translate(l, key));
    const next = roleOnSwitch(link.role || link.storedRole, k, { sub: all('links.defaultRole'), subNew: t('links.defaultRole'), peer: [PEER_ROLE, ...all('relations.peerRole')] });
    try { await (next ? api.call('link.create', { from: link.from, to: link.to, role: next, relation: k }) : api.call('relation.set', { a: link.from, b: link.to, relation: k })); toast(t({ peer: 'linkRel.peerDone', sub: 'linkRel.subDone', none: 'linkRel.noneDone' }[k], { name: b ? b.name : '?', up: a ? a.name : '?' })); }
    catch (e) { toast(t('linkRel.setFail', { error: errText(e) }), 'error'); }
    setRelBusy(false);
  }
  async function keep() { // P171: 일시 선을 영구로
    try { await api.call('link.keep', { link: linkId }); toast(t('tempLinks.kept')); }
    catch (e) { toast(t('tempLinks.keepFail', { error: errText(e) }), 'error'); }
  }
  if (!link) return null;
  return (
    <div className="mt-linkpanel nowheel" data-role="link-panel" data-link={linkId}>
      <div className="mt-linkpanel-head">
        <b>@{a ? a.name : '?'} → @{b ? b.name : '?'}</b>
        {link.role && <span className="mt-edge-tag role">{shownRole(link.role)}</span>}
        {link.spawned && <span className="mt-edge-tag">{t('links.spawned')}</span>}
        {link.transient && <span className="mt-edge-tag temp">{t('tempLinks.tag')}</span>}
        {b && <Pill s={b} />}
        <span className="mt-node-sp" />
        <button className="mt-btn small ghost" onClick={() => { onClose(); getState().navigateTo && b && getState().navigateTo(b.sessionId); }} data-action="link-go">{t('links.goTo', { name: b ? b.name : '' })}</button>
        <button className="mt-x" onClick={onClose} title={t('common.close')}>×</button>
      </div>
      <div className="mt-linkpanel-sub mt-reltoggle-row" data-role="link-relation">
        <span className="mt-reltoggle-label">{t(relValue(link) === 'none' ? 'linkRel.noneLabel' : 'linkRel.asLabel', { b: b ? b.name : '?', a: a ? a.name : '?' })}</span>
        <RelToggle value={relValue(link)} onChange={setRelation} disabled={relBusy || !a || !b} kinds={['sub', 'peer', 'none']} />
      </div>
      <div className="mt-linkpanel-sub">{t('links.agentName')} <span className="mono">{link.toAgentName}</span> · {t('links.panelInfo', { pane: link.toPaneId, n: link.count })}</div>
      {link.transient && <div className="mt-linkpanel-sub" data-role="link-temp-note">{t('tempLinks.note')}</div>}
      <div className="mt-linkpanel-body">
        {events === null && <div className="mt-chat-empty">{t('common.loading')}</div>}
        {events && events.map((e) => (
          <div key={e.id} className={`mt-linkev k-${e.kind}`} data-kind={e.kind}>
            <div className="mt-linkev-head"><span className="mt-linkev-t">{fmtTime(e.t)}</span> <b>{eventLabel(t, e.kind)}</b>{e.data && REL_TAGS.includes(e.data.tag) ? <span className={`mt-edge-tag tag-${e.data.tag}`} data-tag={e.data.tag}>{t(`relations.tag.${e.data.tag}`)}</span> : null}{e.kind === 'relation' && e.data && e.data.after ? <span className="mt-card-sub"> · {t(`relations.rel.${e.data.after.relation}`)}{e.data.relation === 'auto' ? ` (${t('relations.rel.auto')})` : ''}</span> : null}{e.data && e.data.status ? <span className="mt-card-sub"> · {e.data.status}</span> : null}{e.data && e.data.ok === false ? <span className="mt-card-sub bad"> · {t('delivery.failed')}</span> : null}</div>
            {e.text && <pre className="mt-linkev-text">{e.text}</pre>}
          </div>
        ))}
      </div>
      <div className="mt-card-actions">
        {confirm ? <>
          <span className="mt-card-sub">{confirm}{parentAsk ? <span className="mt-link-parent-ask" data-role="link-parent-ask"> {parentAsk}</span> : null}</span>
          <button className="mt-btn danger" onClick={() => unlink(true)} data-action="unlink-confirm">{parentAsk ? t('detach.cutOnly') : t('links.unlinkConfirm')}</button>
          {parentAsk && <button className="mt-btn danger" onClick={() => unlink(true, true)} data-action="unlink-detach">{t('detach.cutDetach')}</button>}
          <button className="mt-btn ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
        </> : <>{link.transient && <button className="mt-btn primary" onClick={keep} data-action="link-keep">{t('tempLinks.keep')}</button>}<button className="mt-btn danger" onClick={() => unlink(false)} data-action="unlink">{link.role ? t('links.unlink') : t('links.removeLine')}</button></>}
        <span className="mt-card-sub">{link.lastAt ? t('links.last', { ago: agoText(link.lastAt) }) : ''}</span>
      </div>
    </div>
  );
}
