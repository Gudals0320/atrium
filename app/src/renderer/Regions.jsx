// 워크스페이스 영역(ARCH 4절 H1·H7, P6a). P24: 이름표에 잠듦 표시와 아낀 메모리, 메뉴에 이 리포 잠재우기·깨우기. P11: 아래쪽 워크스페이스 단추는 위 왼쪽의 워크스페이스 탭(Chrome.jsx)으로 옮겼다
// - 영역: 한 워크스페이스의 노드와 그룹 뒤에 깔리는 배경과 이름표(이름, ⎇ 저장소 / ▢ 폴더, 세는 값). 이름표를 끌면 안의 것이 모두 함께 움직인다.
//   이름표 글자는 화면 기준 크기라 줄여 보아도 읽힌다. 이름표의 단추: 정리(연결을 따라 나무 배치, 사람이 누를 때만), 되돌리기(한 번), + 세션, 모두 보기.
//   다른 영역과 겹치면 빨갛게 보인다(놓으면 되돌린다).
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from './api.js';
import { useStore, getState, openDialog, selectWorkspace, noteWorkspace, toast, markArranged } from './store.js';
import { Icon } from './lib/icons.jsx';
import { useT, t, errText } from './lib/i18n.js';
import { workspaceCounts } from '../../../backend/src/workspaces.mjs';
import { REGION_HEAD, GROUP_HEAD } from '../../../backend/src/canvas.mjs'; // P91: 묶음 테두리
import { repoSleep, sleepRepo, wakeRepo, fmtMB } from './sleep.js'; // P24: 리포 단위 잠재우기
import { LaneChips } from './Plan.jsx'; // P306: 목표 레인 칩
import { worktreeLabel } from '../../../backend/src/worktree-areas.mjs';
import { openQuickWorktree } from './QuickWorktree.jsx'; // P321 // P27: 워크트리 영역(P35: 리포 영역 안의 노란 상자)

export async function arrangeWorkspace(key, undo = false) {
  try {
    if (undo) { await api.call('board.arrange', { workspace: key, undo: true }); markArranged(key, false); toast(t('regions.undone')); return; }
    const r = await api.call('board.arrange', { workspace: key, apply: true });
    markArranged(key, true);
    markArranged(BOARD_ARRANGED, false); // 판 전체 정리의 되돌리기는 지워졌다
    toast(r.edges ? t('regions.arranged', { n: r.edges }) : t('regions.arrangedNoLinks'));
  } catch (e) { toast(t('regions.arrangeFail', { error: errText(e) }), 'error'); }
}
// P31: 판 전체 정리(아래 칩 "정리"). 모든 워크스페이스 안을 정리하고 영역(리포 영역과 워크트리 위성 영역 묶음)도 줄 맞춰 다시 놓는다.
// 되돌리기는 칩 줄의 "정리 되돌리기"(한 번). 영역 이름표의 "정리"는 그 영역 안만 그대로다
export const BOARD_ARRANGED = '*';
// P91: 지금 캔버스(React Flow 바탕)의 너비 / 높이. 재지 못하면 창 크기, 그것도 없으면 16:9
export function canvasAspect() {
  try {
    const el = document.querySelector('.react-flow');
    const r = el ? el.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
    const a = r.width / r.height;
    return Number.isFinite(a) && a > 0 ? +a.toFixed(3) : 16 / 9;
  } catch { return 16 / 9; }
}
export async function arrangeBoard(undo = false) {
  try {
    if (undo) { await api.call('board.arrange', { all: true, undo: true }); markArranged(BOARD_ARRANGED, false); toast(t('arrangeAll.undone')); return; }
    const r = await api.call('board.arrange', { all: true, apply: true, aspect: canvasAspect() }); // P91: 결과 전체를 캔버스 비율에(휴대폰·태블릿은 그 화면 비율)
    for (const k of [...getState().arranged]) markArranged(k, false); // 워크스페이스 하나의 되돌리기는 지워졌다
    markArranged(BOARD_ARRANGED, true);
    toast(t('arrangeAll.done', { n: (r.regions || []).length }));
    setTimeout(() => { const st = getState(); if (st.fitAll) st.fitAll(250); }, 400); // 다시 놓은 판 전체가 보이게
  } catch (e) { toast(t('regions.arrangeFail', { error: errText(e) }), 'error'); }
}

// P11: 영역은 1.5px 얇은 테두리(안에 일하는 세션이 있으면 청록 회색)로 그리고, 이름표를 테두리 위에 단다(목업의 그룹 이름표: 점, 이름 대문자 굵게, 고정폭 회색 "6 · 3 일하는 중", ⌄).
//   테두리는 영역 맨 위(REGION_HEAD 자리)가 아니라 안의 것 32px 위에 긋는다. 이름표의 단추(정리, 되돌리기, + 세션, 이 영역으로)는 ⌄를 누르거나 이름표에 마우스를 올리면 보인다
export const BORDER_TOP = REGION_HEAD + 8; // 영역 위에서 테두리까지(안의 것보다 REGION_PAD - 8 위)
// 이름표는 작을 때 테두리 한가운데에, 커지면 아래 끝이 테두리 조금 아래에 오게(안의 노드를 덜 덮게)
// P324: 이름표 글자는 판 단위 고정 크기(예전 P112·P127은 화면 기준 크기라 배율 계단마다 다시 셌다). 화면에서 읽히지 않을 만큼 멀면 판(.mt-canvas[data-text=far])이
//   글을 숨기고 점만 남긴다(styles.css 끝)
// P339: 글자 크기는 판의 되키움 배수(--lbl, Canvas.jsx·lib/view-settle.js labelScale)를 곱한다. 높이·자리는 em이라 함께 커지고,
//   아래 끝은 테두리 아래 0.9em(16px까지)에 머물러 커져도 안의 노드를 덮지 않고 위(영역 사이 틈)로 자란다. 배수 1이면 예전 값과 같다
const headAt = (fs) => ({ fontSize: `calc(${fs}px * var(--lbl, 1))`, height: '2.1em', top: `calc(${BORDER_TOP}px + min(0.9em, 16px) - 2.1em)` });
const REGION_HEAD_STYLE = headAt(13);
// P324: 멀리서(판 .mt-canvas[data-text=far]) 작은 이름표 대신 보이는 큰 이름 한 줄. 판 단위 고정 크기(영역 사이 틈에 들어가는 크기)이고 아래 끝이 테두리에 닿는다.
//   그것도 화면에서 8px 아래인 배율 띠(판 data-band, Canvas.jsx)에서는 이름을 숨기고 점만 남긴다(data-fit: 이름이 읽히는 가장 큰 띠, styles.css 끝)
const bigFit = (fs) => Math.floor(Math.log2(fs / 8));
function BigLabel({ fs, top, kind, children }) {
  return <div className={`mt-big-label ${kind}`} data-role="big-label" data-fit={bigFit(fs)} style={{ fontSize: fs, top }} aria-hidden="true"><span className="mt-region-dot" /><span className="mt-big-name">{children}</span></div>;
}
const REGION_BIG = 100, WT_BIG = 80, GROUP_BIG = 90;
function RegionNodeInner({ data }) {
  const t = useT();
  const key = data.wsKey;
  const w = useStore((st) => st.workspaces.find((x) => x.key === key));
  const sessions = useStore((st) => st.sessions);
  const arranged = useStore((st) => st.arranged.has(key));
  const current = useStore((st) => (st.viewWs || st.currentWs) === key); // P121: 위 바의 켜진 칩과 같이 고른 워크스페이스(터미널이 붙는 곳)
  const convos = useStore((st) => { let n = 0; for (const c of st.convoNodes.values()) if (c.workspaceKey === key) n++; return n; }); // P13: 판 밖 대화 노드 수
  const actsRef = useRef(null);
  const [acts, setActs] = useState(false);
  const [menu, setMenu] = useState(null); // P120: 이름표 메뉴 { x, y }(⌄를 눌렀는데 단추가 다 들어가지 않을 때, 오른쪽 클릭)
  const c = useMemo(() => workspaceCounts([...sessions.values()], key), [sessions, key]);
  const z = useMemo(() => repoSleep(sessions.values(), key), [sessions, key]); // P24: 잠든 수, 아낀 메모리
  if (!w) return null;
  // P120: ⌄. 이름표에 단추가 다 들어가면 지금처럼 단추 줄을 펴고 접는다. 영역이 좁거나 이름이 길어 단추가 잘리면 메뉴로 모아 연다
  const chev = (e) => {
    const a = actsRef.current;
    const clipped = a && getComputedStyle(a).display !== 'none' && a.scrollWidth > a.clientWidth + 1;
    if (clipped) { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); return; }
    setActs((v) => !v);
  };
  const ctx = (e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); };
  return (
    <div className={`mt-region${data.warn ? ' warn' : ''}${c.needsYou ? ' hot' : ''}${c.working ? ' run' : ''}${current ? ' current' : ''}${z.all ? ' asleep' : ''}`} data-ws={key} data-name={w.name} data-asleep={z.asleep || undefined}>
      <div className="mt-region-box" style={{ top: BORDER_TOP }} />
      <div className={`mt-region-head mt-rdrag${acts ? ' acts' : ''}`} style={REGION_HEAD_STYLE} onContextMenu={ctx} title={t('regions.headTitle', { kind: w.kind === 'repo' ? t('top.wsRepo') : t('top.wsFolder'), root: w.root })}>
        <span className="mt-region-dot" />
        <b className="mt-region-name" data-label={w.label ? 'rel' : undefined}>{w.label || w.name}</b>{/* P91: 저절로 만든 묶음 안에서는 뿌리에서의 상대 경로(전체 경로는 title) */}
        <span className="mt-region-meta"><span data-count="sessions">{c.sessions}</span>{c.working > 0 && <> · <span data-count="working">{t('regions.working', { n: c.working })}</span></>}{convos > 0 && <> · <span data-count="convos">{t('regions.convos', { n: convos })}</span></>}{w.kind !== 'repo' && <> · {t('regions.folder')}</>}</span>
        <LaneChips wsKey={key} />{/* P306: 레인마다 "수집 M2 3/7" */}
        {c.needsYou > 0 && <span className="mt-ws-c need" data-count="needsYou">{t('top.turnN', { n: c.needsYou })}</span>}
        {c.review > 0 && <span className="mt-ws-c review" data-count="review">{t('regions.review', { n: c.review })}</span>}
        {z.asleep > 0 && <span className={`mt-ws-c asleep${z.all ? ' all' : ''}`} data-count="asleep" title={t('regions.asleepTitle', { n: z.asleep, mb: fmtMB(z.mb) })}><Icon name="moon" />{z.waking ? t('sleep.waking') : z.all ? t('regions.asleepAll', { mb: fmtMB(z.mb) }) : t('regions.asleepN', { n: z.asleep, mb: fmtMB(z.mb) })}</span>}
        <span className="mt-region-acts" ref={actsRef}>
          <button className="mt-btn small nodrag" data-action="arrange" title={t('regions.arrangeTitle')} onClick={() => arrangeWorkspace(key)}>{t('chips.arrange')}</button>
          {arranged && <button className="mt-btn small ghost nodrag" data-action="arrange-undo" onClick={() => arrangeWorkspace(key, true)}>{t('regions.undo')}</button>}
          {z.awake > 0 && <button className="mt-btn small nodrag" data-action="region-sleep" title={t('regions.sleepTitle')} onClick={() => sleepRepo(key)}><Icon name="moon" />{t('regions.sleep')}</button>}
          {z.asleep > 0 && <button className="mt-btn small nodrag" data-action="region-wake" title={t('regions.wakeTitle')} disabled={z.waking > 0} onClick={() => wakeRepo(key)}><Icon name="moon" />{t('regions.wake')}</button>}
          <button className="mt-btn small nodrag" data-action="region-spawn" onClick={() => { noteWorkspace(key); openDialog({ kind: 'spawn', cwd: w.root }); }}>{t('regions.addSession')}</button>
          <button className="mt-btn small ghost nodrag" title={t('regions.fit')} data-action="region-fit" onClick={() => selectWorkspace(key)}>⤢</button>
          <button className="mt-btn small ghost nodrag" title={t('sbRemove.regionTitle')} data-action="region-remove" onClick={() => openDialog({ kind: 'wsclose', ws: [w] })}>{t('sbRemove.region')}</button>{/* P44: 판에서 지우기(세션이 있으면 모두 보관·삭제를 고른다) */}
        </span>
        <button className="mt-region-chev nodrag" title={t('regions.acts')} data-action="region-acts" onClick={chev}><Icon name="chevDown" /></button>
      </div>
      <BigLabel fs={REGION_BIG} top={BORDER_TOP - REGION_BIG * 1.15} kind="region">{w.label || w.name}</BigLabel>
      {menu && <RegionMenu at={menu} close={() => setMenu(null)} w={w} arranged={arranged} z={z} />}
    </div>
  );
}
// P120: 영역 이름표 메뉴. 이름표의 단추를 모두 담는다(영역이 좁거나 이름이 길어 단추가 잘려도 지우기에 닿게). 사이드바 메뉴와 같은 생김새
function RegionMenu({ at, close, w, arranged, z }) {
  const t = useT();
  const box = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    const r = box.current.getBoundingClientRect();
    setPos({ left: Math.max(4, Math.min(window.innerWidth - r.width - 4, at.x)), top: Math.max(4, Math.min(window.innerHeight - r.height - 4, at.y)) });
  }, [at]);
  useEffect(() => {
    const down = (e) => { if (box.current && !box.current.contains(e.target)) close(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); };
  }, [close]);
  const key = w.key;
  const item = (action, label, fn, extra = {}) => <button key={action} className={`mt-sb2-mi${extra.danger ? ' danger' : ''}`} data-action={action} disabled={extra.disabled} title={extra.title} onClick={() => { close(); fn(); }}>{label}</button>;
  return createPortal(
    <div ref={box} className="mt-sb2-menu" data-role="region-menu" data-ws={key} style={pos || { left: -9999, top: -9999 }} onContextMenu={(e) => e.preventDefault()}>
      <div className="mt-sb2-mh" title={w.root}>{w.label || w.name}</div>
      {item('arrange', t('chips.arrange'), () => arrangeWorkspace(key))}
      {arranged && item('arrange-undo', t('regions.undo'), () => arrangeWorkspace(key, true))}
      {z.awake > 0 && item('region-sleep', t('regions.sleep'), () => sleepRepo(key))}
      {z.asleep > 0 && item('region-wake', t('regions.wake'), () => wakeRepo(key), { disabled: z.waking > 0 })}
      {item('region-spawn', t('regions.addSession'), () => { noteWorkspace(key); openDialog({ kind: 'spawn', cwd: w.root }); })}
      {w.kind === 'repo' && item('region-worktree', t('quickWt.menu.worktree'), () => openQuickWorktree(at.x, at.y, key))}{/* P321: 빠른 워크트리 세션 */}
      {item('region-fit', t('regions.fit'), () => selectWorkspace(key))}
      <div className="mt-sb2-msep" />
      {item('region-remove', t('sbRemove.menu'), () => openDialog({ kind: 'wsclose', ws: [w] }), { danger: true })}
    </div>,
    document.body,
  );
}
export const RegionNode = memo(RegionNodeInner);

// P27: 워크트리 영역. P35: 리포 영역 안의 노란 상자(테두리, 옅은 바탕, 이름표 글자 모두 노란 계열, tokens.css --wt-box-*).
//   이름표는 ⎇ 브랜치(폴더 이름이 다르면 함께)와 세는 값. 이름표를 끌면 이 상자와 안의 노드·대화 노드가 함께 움직이고 자리를 저장한다(worktree.move). 누르면 그 리포로 간다.
//   uc3d492: 세션 없이 남은 워크트리(판이 못 지운 것)는 이름표에 "주인 없음"(data.orphan, backend wt-orphans.mjs)과 점선 테두리.
//   줌 아웃하면 이름표는 리포 영역 이름표처럼 화면 기준 크기로 커지되, 리포 영역 이름표보다 조금 작게 둔다
const WT_HEAD_STYLE = headAt(12); // P324: 판 단위 고정
function WorktreeAreaNodeInner({ data }) {
  const t = useT();
  const { branch, folder } = worktreeLabel({ path: data.path, branch: data.branch });
  return (
    <div className={`mt-region mt-wtarea${data.warn ? ' warn' : ''}${data.working || data.live ? ' run' : ' rest'}${data.orphan ? ' orphan' : ''}`} data-ws={data.wsKey} data-area={data.area} data-worktree={data.path} data-branch={branch} data-orphan={data.orphan || undefined}>
      <div className="mt-region-box" style={{ top: BORDER_TOP }} />
      <div className="mt-region-head mt-wadrag" style={WT_HEAD_STYLE} title={t('regions.wtTitle', { path: data.path || '', branch })}>
        <b className="mt-wtarea-name">⎇ {branch}</b>
        {folder && <span className="mt-wtarea-meta" data-role="wt-folder">({folder})</span>}
        {data.orphan && <span className="mt-wtarea-orphan" data-role="wt-orphan" title={t('regions.wtOrphanTitle')}>{t('regions.wtOrphan')}</span>}
        <span className="mt-wtarea-meta"><span data-count="sessions">{t('regions.wtSessions', { n: data.n || 0 })}</span>{data.working > 0 && <> · <span data-count="working">{t('regions.working', { n: data.working })}</span></>}{data.convos > 0 && <> · <span data-count="convos">{t('regions.convos', { n: data.convos })}</span></>}</span>
      </div>
      <BigLabel fs={WT_BIG} top={BORDER_TOP - WT_BIG * 1.15} kind="wt">⎇ {branch}</BigLabel>
    </div>
  );
}
export const WorktreeAreaNode = memo(WorktreeAreaNodeInner);

// P91: 묶음(가상 그룹) 테두리. 구성 영역 둘레의 바깥 띠(점선 없는 옅은 선과 아주 옅은 바탕)와 위 왼쪽 이름표(대문자, 자간, 저절로 만든 묶음이면 ⌂ 표시).
//   이름표를 끌면 구성 영역이 함께 움직인다(group.shift). 이름표는 판 단위 고정 크기다(P324).
//   가볍게: filter·그림자·끝없는 움직임 없음
// 화면에서 12px. 멀리서는 커지되 영역 사이 틈의 반(테두리 위 빈 곳)을 넘지 않게. 작을 때는 테두리 위 띠 안, 커지면 대부분 테두리 위로
// P339: 글자는 판의 되키움 배수(--lbl)를 곱하고, 높이·자리는 em이라 함께 커진다(배수 1이면 예전 값과 같다)
const groupHeadAt = (fs) => ({ fontSize: `calc(${fs}px * var(--lbl, 1))`, height: '2em', top: `min(max(4px, ${GROUP_HEAD / 2}px - 1em), ${GROUP_HEAD}px - 1.7em)` });
const GROUP_HEAD_STYLE = groupHeadAt(12); // P324: 판 단위 고정
function GroupFrameNodeInner({ data }) {
  const t = useT();
  const groups = useStore((st) => st.groups);
  const wss = useStore((st) => st.workspaces);
  const g = (groups || []).find((x) => x.id === data.groupId);
  const title = g && g.auto ? t('groupFrame.autoTitle', { root: autoRootPath(g, wss) || '' }) : t('groupFrame.title');
  return (
    <div className={`mt-wsgroup${data.auto ? ' auto' : ''}`} data-group={data.groupId} data-auto={data.auto ? '1' : undefined}>
      <div className="mt-wsgroup-box" />
      <div className="mt-wsgroup-head mt-gdrag" style={GROUP_HEAD_STYLE} title={title}>
        {data.auto && <span className="mt-wsgroup-auto" aria-hidden="true">⌂</span>}
        <b className="mt-wsgroup-name">{g ? g.name : data.name}</b>
        <span className="mt-wsgroup-meta">{t('groupFrame.count', { n: (data.keys || []).length })}</span>
      </div>
      <BigLabel fs={GROUP_BIG} top={GROUP_HEAD - GROUP_BIG * 1.2} kind="group">{g ? g.name : data.name}</BigLabel>
    </div>
  );
}
export const GroupFrameNode = memo(GroupFrameNodeInner);
// 저절로 만든 묶음의 뿌리 폴더(원래 글자): 구성 폴더 하나의 앞부분
function autoRootPath(g, wss) {
  const depth = String(g.root || '').split('/').filter(Boolean).length;
  const w = wss.find((x) => g.members.includes(x.key) && x.root);
  if (!w || !depth) return null;
  const parts = String(w.root).split('/').filter(Boolean).slice(0, depth);
  return parts.length === 1 ? `${parts[0]}/` : parts.join('/');
}
