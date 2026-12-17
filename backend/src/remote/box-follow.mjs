// 원격 세션의 상자는 위 세션을 따른다(remote-box, 2026-12-17 사람 결정). 판(backend.mjs의 Backend, b)을 받아 판정하고 옮긴다.
// 규칙:
//   원격 세션의 상자 = 위로 올라가며 처음 만나는 이 PC 세션의 워크스페이스. 한 칸 위는 일 부모(명시한 하위 줄 → 계보 부모) 먼저,
//   없으면 이 세션을 하위로 둔 영구 역할 연결(동료·독립으로 정한 쌍은 아니다). 위가 원격이면 한 칸 더. 끝까지 없으면 지금처럼(경로 대응 → `<기계>:/…`, board.mjs remoteBoxOf).
//   띄울 때는 이 PC 부모가 띄운 하위면 --peer여도 부모 상자다(P454 그대로. 띄움 자체가 사람·에이전트가 고른 것).
//   나중에 잇기·관계 바꾸기로 새 위가 생기면 그 위마다 한 번 옮긴다. 동료·일시 연결은 옮기지 않고, 연결을 끊어도 그 자리에 둔다(되돌리지 않는다).
//   같은 상자 안에서 끈 핀(handMoved)은 막지 않는다. 사람이 상자를 고른 기록(markBoxChoice)이 있으면 사람이 이기고 "건너뜀"을 남긴다.
//   원격 판정(잠재우기·git·앞문·사용량·착지)은 키가 아니라 sessionMachine(패널 → 키 → 띄울 때 값 → 판 기록)이라, 옮기기 전에 판 기록의 기계를 채운다(P454·P455 불변식).
// 판 기록: meta remoteBoxFollow { 세션 ID: { up, upName, key, path: [{ name, via, machine? }], at, skipped? } }, meta remoteBoxChoice { 세션 ID: 워크스페이스 키 }
import { sessionMachine } from './machines.mjs';
import { slotFor, reflowLines, overlapKeys, settleOverlaps, settleRegions } from '../canvas-ops.mjs';

export const FOLLOW_META = 'remoteBoxFollow';
export const CHOICE_META = 'remoteBoxChoice';
const MAX_UP = 8;

const relIdx = (b) => (b.branch && b.branch.relIndex ? b.branch.relIndex({ withLinks: true }) : null);
const meta = (b, k) => (b.store && b.store.getMeta ? b.store.getMeta(k) : null) || {};

// 한 칸 위 → { id, via: 'parent'(일 부모) | 'role'(역할 연결) } | null
export function upStep(b, id, idx) {
  if (!idx) return null;
  const wp = idx.workParentOf(id);
  if (wp) return { id: wp, via: 'parent' };
  const ls = (b.store.links ? b.store.links() : []).filter((l) => l.to === id && !l.removedAt && !l.transient && (l.role || l.spawned)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
  for (const l of ls) { const r = idx.between(l.from, id); if (r && r.relation === 'sub' && r.up === l.from) return { id: l.from, via: 'role' }; }
  return null;
}

// 위로 올라가며 처음 만나는 열린 이 PC 세션 → { up, key, path } | null. first: 첫 칸을 준다(띄울 때: 아직 관계가 없다)
export function boxUp(b, s, { idx = null, first = null } = {}) {
  const ix = idx || relIdx(b);
  const seen = new Set(s && s.sessionId ? [s.sessionId] : []);
  const path = [];
  let step = first || (s ? upStep(b, s.sessionId, ix) : null);
  for (let i = 0; step && i < MAX_UP; i++) {
    if (seen.has(step.id)) return null;
    seen.add(step.id);
    const up = b.sessions.get(step.id);
    if (!up || up.closedAt) return null;
    const mach = sessionMachine(up);
    path.push({ sessionId: up.sessionId, name: up.label || up.name, via: step.via, ...(mach ? { machine: mach } : {}) });
    if (!mach) return up.workspaceKey ? { up, key: up.workspaceKey, path } : null;
    step = upStep(b, up.sessionId, ix);
  }
  return null;
}

export const followOf = (b, sid) => meta(b, FOLLOW_META)[sid] || null;
function writeFollow(b, sid, rec) {
  const m = {};
  for (const [k, v] of Object.entries(meta(b, FOLLOW_META))) if (b.sessions.has(k)) m[k] = v; // 닫힌 세션의 줄은 버린다
  if (rec) m[sid] = rec; else delete m[sid];
  b.store.setMeta(FOLLOW_META, Object.keys(m).length ? m : null);
}
const recOf = (hit, extra = {}) => ({ up: hit.up.sessionId, upName: hit.up.label || hit.up.name, key: hit.key, path: hit.path.map(({ name, via, machine }) => ({ name, via, ...(machine ? { machine } : {}) })), at: Date.now(), ...extra });

// 사람이 그 세션의 상자를 골랐다(지금 판에는 세션 노드를 다른 상자로 옮기는 화면이 없다. 생기면 여기에 남긴다). key null이면 지운다
export function markBoxChoice(b, sid, key) {
  const m = { ...meta(b, CHOICE_META) };
  if (key) m[sid] = key; else delete m[sid];
  b.store.setMeta(CHOICE_META, Object.keys(m).length ? m : null);
}
const choiceOf = (b, sid) => meta(b, CHOICE_META)[sid] || null;

// 띄울 때(spawnRemote): 상자를 위 세션에서 얻었으면 그 위를 기록한다(나중 잇기가 같은 위로 다시 옮기지 않고, 노드가 출처 한 줄을 보인다)
export function noteSpawnFollow(b, s, p, ws) {
  if (!p.parentSessionId) return null;
  const hit = boxUp(b, s, { first: { id: p.parentSessionId, via: 'parent' } });
  if (!hit || hit.key !== ws.key) return null;
  writeFollow(b, s.sessionId, recOf(hit, { cause: 'spawn' }));
  return hit;
}

// 열린 원격 세션마다 위를 다시 본다. 새 위가 생겼고 상자가 다르면 한 번 옮긴다. → 옮긴 것들
export function followAll(b, cause = 'relation') {
  const remote = [...b.sessions.values()].filter((s) => !s.closedAt && sessionMachine(s));
  if (!remote.length) return [];
  const idx = relIdx(b);
  if (!idx) return [];
  const out = [];
  for (const s of remote) { const r = followOne(b, s, idx, cause); if (r) out.push(r); }
  return out;
}
function followOne(b, s, idx, cause) {
  const hit = boxUp(b, s, { idx });
  if (!hit) return null; // 위가 없다(끊었어도 그 자리에 둔다)
  const rec = followOf(b, s.sessionId);
  if (rec && rec.up === hit.up.sessionId) return null; // 같은 위: 한 번만
  if (hit.key === s.workspaceKey) { writeFollow(b, s.sessionId, recOf(hit, { cause })); b.broadcastSession && b.broadcastSession(s, { cause: 'box follow' }); return null; }
  const w = b.store.getWorkspace ? b.store.getWorkspace(hit.key) : null;
  if (!w) return null;
  const chosen = choiceOf(b, s.sessionId);
  if (chosen && chosen === s.workspaceKey) { // 사람이 고른 상자가 이긴다
    writeFollow(b, s.sessionId, recOf(hit, { cause, skipped: 'person' }));
    b.store.addEvent(s.sessionId, 'remote_box_follow_skipped', { up: hit.up.name, to: w.key, why: 'person' });
    return null;
  }
  return moveBox(b, s, w, hit, cause);
}

// 세션 하나를 다른 상자로 옮긴다: 판 기록의 기계를 먼저 채우고, 키를 바꾸고, 위 세션 줄(없으면 영역 안 빈자리)에 놓는다
function moveBox(b, s, w, hit, cause) {
  const mach = sessionMachine(s);
  if (s.harnessPlan && mach && s.harnessPlan.machine !== mach) { s.harnessPlan = { ...s.harnessPlan, machine: mach }; b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); }
  if (!s.machine && mach) s.machine = mach;
  const from = s.workspaceKey || null;
  s.workspaceKey = w.key;
  b.store.updateSession(s.sessionId, { workspaceKey: w.key });
  if (choiceOf(b, s.sessionId)) markBoxChoice(b, s.sessionId, null);
  placeFollowed(b, s, hit);
  settleRegions(b, 'remote box follow');
  writeFollow(b, s.sessionId, recOf(hit, { cause }));
  const ev = { from, to: w.key, up: hit.up.name, path: hit.path.map((x) => x.name), cause };
  b.store.addEvent(s.sessionId, 'remote_box_follow', ev);
  if (b.log) b.log(`remote box follow ${s.name}: ${from} → ${w.key} (↑ ${hit.path.map((x) => x.name).join(' → ')}, ${cause})`);
  if (b.broadcastSession) b.broadcastSession(s, { cause: 'box follow' });
  if (b.broadcastWorkspaces) b.broadcastWorkspaces();
  if (b.api) b.api.broadcast('board.changed', { why: 'remote box follow' });
  return { sessionId: s.sessionId, name: s.name, ...ev };
}

// 놓기: 새 상자에 있는 가장 가까운 위 세션의 하위 열(branch.placeChild), 없으면 영역 안 빈자리. 노드 크기는 그대로
function placeFollowed(b, s, hit) {
  const wsKey = s.workspaceKey;
  const n = b.store.nodes().find((x) => x.session_id === s.sessionId);
  const size = n ? { w: n.w, h: n.h } : { w: 640, h: 360 };
  const before = overlapKeys(b, wsKey);
  let place = null;
  for (const st of hit.path) {
    const up = b.sessions.get(st.sessionId);
    if (!up || up.workspaceKey !== wsKey || !b.branch || !b.branch.placeChild) continue;
    place = b.branch.placeChild(up.sessionId, wsKey, {});
    if (place) break;
  }
  const at = place || slotFor(b, { wsKey, size });
  b.store.setNode({ session_id: s.sessionId, x: Math.round(at.x), y: Math.round(at.y), w: size.w, h: size.h, z: n ? n.z || 0 : 0, ...(n && n.size != null ? { size: n.size } : {}), ...(n && n.aspect != null ? { aspect: n.aspect } : {}), area: place ? place.area ?? '' : '' });
  reflowLines(b, s.sessionId, 'remote box follow');
  settleOverlaps(b, wsKey, { fresh: s.sessionId, before, cause: 'remote box follow' });
}

// 관계·역할 연결이 바뀐 뒤 한 번(같은 차례의 여러 바꿈을 묶는다. atrium child --peer는 역할 선 다음에 동료 줄을 쓴다)
export function followSoon(b, cause = 'relation') {
  if (b._boxFollowT) return;
  if (![...b.sessions.values()].some((s) => !s.closedAt && sessionMachine(s))) return;
  b._boxFollowT = setImmediate(() => {
    b._boxFollowT = null;
    try { followAll(b, cause); } catch (e) { if (b.log) b.log('remote box follow error', e.stack || e.message); }
  });
}

// 노드 요약의 소속 출처(지금 그 상자에 있을 때만): { up, folder, path: [{ name, via, machine? }] }
export function followSummary(b, s) {
  const r = followOf(b, s.sessionId);
  if (!r || r.skipped || r.key !== s.workspaceKey) return null;
  const folder = String(s.cwd || '').replace(/\/+$/, '').split('/').pop() || '/';
  return { up: r.upName, folder, path: r.path };
}
