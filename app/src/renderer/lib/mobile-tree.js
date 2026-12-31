// 모바일 세션 탭의 '트리(전체)' 보기 순수 로직(단위 시험: app/test/mobile-tree-lib.test.mjs).
// - 전체 요약 카운트 띠(응답 필요 / 일하는 중 / 대기 / 잠듦)
// - 워크스페이스별 parentSessionId 계층 트리(부모가 다른 워크스페이스이거나 닫혀 있으면 루트, 고리 방지)
// - 검색어/필터 시 매칭 노드 + 맥락용 조상 노드만 남기고 보이는 자식 기준으로 연결선(guides)을 다시 계산
// - 잠든 세션만 있는 루트 서브트리는 기본 접힘 묶음(sleeping)으로 분리하고, 활성 서브트리 안의 잠든 노드는 asleep 표시로 흐리게
import { needsYou, isBusy, isDone, matches, FILTERS } from './mobile.js';
import { needsHuman } from './attention.js';
import { doneRunning } from './finished.js';

export const SESSIONS_VIEW_KEY = 'mt.mobileSessionsView';
export const MAX_TREE_DEPTH = 4;

export function readSessionsView(storage) {
  try {
    return storage && storage.getItem(SESSIONS_VIEW_KEY) === 'tree' ? 'tree' : 'list';
  } catch {
    return 'list';
  }
}

const isAsleepState = (s) => !!s && (s.state === 'sleeping' || s.state === 'exited');
// 작업 완료(★ 완료 포함)가 아닌 잠든/종료 세션
export const isFoldedSleep = (s) => isAsleepState(s) && !isDone(s);

// 전체 요약 카운트 띠의 4가지 버킷(need / work / idle / sleep). 모든 세션은 정확히 한 버킷에 속한다
export function treeBucketOf(s) {
  if (!s) return 'idle';
  if (needsHuman(s)) return 'need';
  if (!needsYou(s) && isBusy(s) && !doneRunning(s)) return 'work';
  if (isFoldedSleep(s)) return 'sleep';
  return 'idle';
}

export function treeCounts(rows) {
  const c = { need: 0, work: 0, idle: 0, sleep: 0, total: 0 };
  const list = rows instanceof Map ? rows.values() : rows || [];
  for (const s of list) {
    if (!s) continue;
    c.total++;
    c[treeBucketOf(s)]++;
  }
  return c;
}

export const TREE_FILTERS = {
  ...FILTERS,
  need: (s) => treeBucketOf(s) === 'need',
  work: (s) => treeBucketOf(s) === 'work',
  idle: (s) => treeBucketOf(s) === 'idle',
  sleep: (s) => treeBucketOf(s) === 'sleep',
};

const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
const byStart = (a, b) => (a.createdAt || 0) - (b.createdAt || 0) || byName(a, b) || String(a.sessionId || '').localeCompare(String(b.sessionId || ''));
const byRecent = (a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0) || byName(a, b) || String(a.sessionId || '').localeCompare(String(b.sessionId || ''));

function clampGuides(trail) {
  if (trail.length <= MAX_TREE_DEPTH) return trail;
  return [...trail.slice(0, MAX_TREE_DEPTH - 1), trail[trail.length - 1]];
}

// rows: Map<sessionId, row> 또는 row[]
// workspaces: [{ key, name }]
// → { groups: [{ key, name, items, sleeping, total, matchedTotal, need, work, sleepingCount }], counts, total, matchedTotal, filtering }
export function buildMobileTree(rows, workspaces = [], { query = '', filter = null } = {}) {
  const all = (rows instanceof Map ? [...rows.values()] : [...(rows || [])]).filter(Boolean);
  const counts = treeCounts(all);
  const names = new Map((workspaces || []).map((w) => [w.key, w.name]));
  const order = new Map((workspaces || []).map((w, i) => [w.key, i]));
  const wsName = (k) => names.get(k) || (k ? String(k).split('/').filter(Boolean).slice(-1)[0] : '');

  const f = filter && TREE_FILTERS[filter];
  const hasQuery = !!String(query || '').trim();
  const filtering = hasQuery || !!f;
  const directMatch = (s) => matches(s, query, wsName) && (!f || f(s));

  const byWs = new Map();
  for (const s of all) {
    const k = s.workspaceKey || null;
    if (!byWs.has(k)) byWs.set(k, []);
    byWs.get(k).push(s);
  }

  const groups = [];
  let totalVisible = 0;
  let totalMatched = 0;

  for (const [key, list] of byWs) {
    const byId = new Map(list.map((s) => [s.sessionId, s]));
    const kids = new Map();
    const roots = [];

    for (const s of list) {
      const p = s.parentSessionId && s.parentSessionId !== s.sessionId && byId.has(s.parentSessionId)
        ? s.parentSessionId
        : null;
      if (p) {
        if (!kids.has(p)) kids.set(p, []);
        kids.get(p).push(s);
      } else {
        roots.push(s);
      }
    }

    // 자식 목록은 생성 순으로 고정
    for (const ch of kids.values()) ch.sort(byStart);

    // 고리(서로 부모)가 있으면 연결 요소를 한 번씩만 루트로 편입해 누락과 무한 재귀를 막는다
    const reachable = new Set();
    const markReach = (id) => {
      if (reachable.has(id)) return;
      reachable.add(id);
      for (const c of kids.get(id) || []) markReach(c.sessionId);
    };
    roots.sort(byStart);
    for (const r of roots) markReach(r.sessionId);
    const extraRoots = [];
    for (const s of [...list].sort(byStart)) {
      if (!reachable.has(s.sessionId)) {
        extraRoots.push(s);
        markReach(s.sessionId);
      }
    }
    const allRoots = [...roots, ...extraRoots];

    // 필터 적용: 매칭 노드와 그 조상만 남긴다
    const matchedIds = new Set();
    const keepIds = new Set();
    if (filtering) {
      for (const s of list) if (directMatch(s)) matchedIds.add(s.sessionId);
      const visiting = new Set();
      const checkKeep = (id) => {
        if (keepIds.has(id)) return true;
        if (visiting.has(id)) return false;
        visiting.add(id);
        let ok = matchedIds.has(id);
        for (const c of kids.get(id) || []) {
          if (checkKeep(c.sessionId)) ok = true;
        }
        visiting.delete(id);
        if (ok) keepIds.add(id);
        return ok;
      };
      for (const r of allRoots) checkKeep(r.sessionId);
    } else {
      for (const s of list) {
        matchedIds.add(s.sessionId);
        keepIds.add(s.sessionId);
      }
    }

    const keptRoots = allRoots.filter((r) => keepIds.has(r.sessionId));
    if (!keptRoots.length) continue;

    // 서브트리 전체가 잠든(접을) 세션뿐인지 판별
    const subtreeAllFolded = (rootId) => {
      const seen = new Set();
      const stack = [rootId];
      while (stack.length) {
        const id = stack.pop();
        if (seen.has(id) || !keepIds.has(id)) continue;
        seen.add(id);
        const s = byId.get(id);
        if (!s || !isFoldedSleep(s)) return false;
        for (const c of kids.get(id) || []) {
          if (keepIds.has(c.sessionId) && !seen.has(c.sessionId)) stack.push(c.sessionId);
        }
      }
      return true;
    };

    const activeRoots = [];
    const sleepingRoots = [];
    for (const r of keptRoots) {
      if (!filtering && subtreeAllFolded(r.sessionId)) sleepingRoots.push(r);
      else activeRoots.push(r);
    }
    activeRoots.sort(byStart);
    sleepingRoots.sort(byRecent);

    const flatten = (rootList) => {
      const out = [];
      const seen = new Set();
      const walk = (s, depth, trail) => {
        if (seen.has(s.sessionId)) return;
        seen.add(s.sessionId);
        const visibleKids = (kids.get(s.sessionId) || []).filter((c) => keepIds.has(c.sessionId) && !seen.has(c.sessionId));
        const matched = matchedIds.has(s.sessionId);
        out.push({
          s,
          depth,
          guides: clampGuides(trail),
          matched,
          context: filtering && !matched,
          asleep: isFoldedSleep(s),
          childCount: visibleKids.length,
        });
        visibleKids.forEach((c, i) => {
          const last = i === visibleKids.length - 1;
          const nextTrail = [
            ...trail.map((g) => (g === 'elbow' ? 'line' : g === 'elbow-end' ? 'blank' : g)),
            last ? 'elbow-end' : 'elbow',
          ];
          walk(c, depth + 1, nextTrail);
        });
      };
      for (const r of rootList) walk(r, 0, []);
      return out;
    };

    const items = flatten(activeRoots);
    const sleeping = flatten(sleepingRoots);
    const allItems = [...items, ...sleeping];
    const matchedInGroup = allItems.filter((x) => x.matched).length;
    const need = allItems.filter((x) => x.matched && needsHuman(x.s)).length;
    const work = allItems.filter((x) => x.matched && treeBucketOf(x.s) === 'work').length;

    totalVisible += allItems.length;
    totalMatched += matchedInGroup;
    groups.push({
      key,
      name: key ? wsName(key) : null,
      items,
      sleeping,
      total: allItems.length,
      matchedTotal: matchedInGroup,
      need,
      work,
      sleepingCount: sleeping.length,
    });
  }

  groups.sort((a, b) => (a.key == null) - (b.key == null)
    || (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9)
    || String(a.name || '').localeCompare(String(b.name || '')));

  return { groups, counts, total: totalVisible, matchedTotal: totalMatched, filtering };
}
