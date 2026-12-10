// P354: 시선 태그. 판 화면이 멈추면(이동·확대·관성이 끝나고 GAZE_REST_MS 그대로) 화면 가운데 세션을 골라(lib/gaze-pick.js gazePick)
//   명령줄에 'gaze' 이벤트로 알린다(넣을지는 CommandBar.jsx가 lib/gaze-pick.js gazeTag로 정한다). 판(Canvas)에 하나만 둔다.
//   - 누른 세션(P176 'autotag')이 먼저다. 그 노드가 화면 밖으로 완전히 나가면 고름이 풀리고(release) 시선 세션으로 돌아간다
//   - 빈 판을 누르면(P176, null) 판이 다시 움직일 때까지 고르지 않는다
//   - 명령줄이 초점을 받으면('gazeask') 바로 한 번 다시 고른다(열면 이미 태그되어 있게)
//   - 데스크톱만(손가락 화면은 하지 않는다), 세션 맵이 열린 동안과 설정이 꺼지면 고르지 않는다
// P436: 받는 이 없이 보낼 때 명령줄이 'sendpick'(detail = 빈 객체)을 보내면 그 자리에서 판 변환을 읽어 detail.pick에 고른 세션을 채운다
//   (lib/gaze-pick.js sendPick: 누른 세션이 보이면 그것, 아니면 가운데에 가장 가까운 세션). 시선 태그 설정·손가락 화면과 상관없이 늘 답한다
import { useEffect, useRef } from 'react';
import { useStoreApi } from '@xyflow/react';
import { getState, setGazeId } from './store.js';
import { commandDraft } from './Thread.jsx';
import { gazePick, onScreen, canReceive, sendPick } from './lib/gaze-pick.js';

export const GAZE_REST_MS = 450;
const isCoarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

// 판의 받을 수 있는 세션 노드(월드 상자)
function receivers(st) {
  const nodes = [];
  for (const [id, r] of st.nodes) { const s = st.sessions.get(id); if (canReceive(s)) nodes.push({ id, name: s.name, x: r.x, y: r.y, w: r.w, h: r.h }); }
  return nodes;
}

export function useGazeTag() {
  const flow = useStoreApi();
  const clickRef = useRef(null); // 누른 세션(고름). 시선 고르기와 보낼 때 고르기(P436)가 함께 본다
  useEffect(() => {
    const onPick = (e) => {
      const d = e.detail;
      if (!d || typeof d !== 'object') return;
      const fs = flow.getState(), tf = fs.transform;
      d.pick = sendPick({ nodes: receivers(getState()), view: { x: tf[0], y: tf[1], zoom: tf[2] }, screen: { width: fs.width, height: fs.height }, clicked: clickRef.current });
    };
    commandDraft.addEventListener('sendpick', onPick);
    return () => commandDraft.removeEventListener('sendpick', onPick);
  }, [flow]);
  useEffect(() => {
    if (isCoarse()) return undefined;
    let timer = 0;
    let blockAt = null; // 빈 판을 누른 때의 화면 변환(그대로인 동안 고르지 않는다)
    let gazeName = null; // 지금 시선으로 태그된 세션 이름(CommandBar가 'auto'로 알린다)
    const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
    const run = () => {
      timer = 0;
      const st = getState();
      if (!st.gazeOn || st.missionOpen) return;
      const fs = flow.getState();
      const tf = fs.transform;
      if (blockAt) { if (same(blockAt, tf)) return; blockAt = null; }
      const view = { x: tf[0], y: tf[1], zoom: tf[2] }, screen = { width: fs.width, height: fs.height };
      let release = false;
      if (clickRef.current) {
        if (onScreen(st.nodes.get(clickRef.current), view, screen)) return;
        clickRef.current = null; release = true;
      }
      const nodes = receivers(st);
      const curS = gazeName ? [...st.sessions.values()].find((s) => s.name === gazeName) : null;
      const p = gazePick({ nodes, view, screen, current: curS ? curS.sessionId ?? null : null });
      commandDraft.dispatchEvent(new CustomEvent('gaze', { detail: { name: p ? p.name : null, release } }));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(run, GAZE_REST_MS); };
    let last = flow.getState().transform;
    const off = flow.subscribe((fs) => { if (fs.transform !== last && !same(fs.transform, last)) { last = fs.transform; later(); } });
    const onClick = (e) => {
      const name = e.detail || null;
      if (!name) { clickRef.current = null; blockAt = flow.getState().transform; return; }
      const s = [...getState().sessions.values()].find((x) => x.name === name);
      clickRef.current = s ? s.sessionId : null; blockAt = null;
    };
    const onAsk = () => { if (!timer) run(); }; // 움직이는 중이면 멈춘 뒤에 고른다
    const onAuto = (e) => {
      const d = e.detail || {};
      gazeName = d.by === 'gaze' ? d.name : null;
      const s = gazeName ? [...getState().sessions.values()].find((x) => x.name === gazeName) : null;
      setGazeId(s ? s.sessionId : null);
    };
    commandDraft.addEventListener('autotag', onClick);
    commandDraft.addEventListener('sidetag', onClick); // 사이드바로 옮긴 세션도 누른 세션처럼 먼저다
    commandDraft.addEventListener('gazeask', onAsk);
    commandDraft.addEventListener('auto', onAuto);
    timer = setTimeout(run, GAZE_REST_MS + 300); // 판을 처음 그린 뒤
    return () => { off(); clearTimeout(timer); commandDraft.removeEventListener('autotag', onClick); commandDraft.removeEventListener('sidetag', onClick); commandDraft.removeEventListener('gazeask', onAsk); commandDraft.removeEventListener('auto', onAuto); setGazeId(null); };
  }, [flow]);
}
