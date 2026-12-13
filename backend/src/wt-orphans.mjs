// 주인 없이 남은 워크트리 치우기(2026-12-13 사람 "가끔 워크트리 같은거 찌꺼기남는데 뭐냐", 일 uc3d492).
// 경위: 판의 워크트리 치우기는 착지 길(atrium land → done ok, land.mjs clean)에서만 돌았다. 그래서
//   - 걷은 병합 봇(2026-12-10)이 만든 리포마다의 .atrium/merge/<대상> 체크아웃(분리된 HEAD)이 그대로 남아 판이 노란 상자로 계속 그렸다.
//   - 사람이 닫았거나 다른 길(그 리포의 자체 병합)로 합친 워커의 워크트리는 영원히 남고 아무도 알리지 않았다.
// 이 모듈(worktrees.mjs가 워크트리 목록을 읽을 때마다 리포마다 scan을 부른다):
//   - .atrium/merge/* 워크트리는 상자로 그리지 않는다(worktrees.mjs가 뺀다). 주인 없음 유예 없이 아래 판정을 탄다.
//   - 워커 워크트리(브랜치 worktree-<이름>, 또는 판 세션 기록이 그 안에서 돈 적이 있는 것)만 본다. 사람이 따로 만든 워크트리는 건드리지 않는다.
//   - 주인: 닫히지 않은 세션(잠든 것 포함, 어느 워크스페이스든) 가운데 지금 폴더·제 워크트리(rt.home)가 그 안이거나 판이 그 워크트리에 있다고 보는 것(placeOf).
//     원격 기계 세션은 이 PC 폴더로 재지 않는다. 주인 없는 상태가 유예(기본 30분, 판이 뜬 뒤부터 센다) 넘게 이어지면 판정한다.
//   - 깨끗하고 끝 커밋이 착지 대상(merge.json target, 없으면 주 체크아웃의 브랜치)에 들었으면 판이 지운다(Lander.clean keepBranch: 링크만 먼저,
//     잠긴 파일 다시 하기, 반쯤 지워진 자리 마치기 finishRemove). 브랜치는 남긴다. 옛 주인의 일 부모(열린 것), 없으면 리포 지휘 세션에게 판 알림 한 줄.
//   - 아니면(더러움·안 합쳐짐·지우기 실패) 지우지 않고 상자에 "주인 없음"(view orphan), 리포마다 사람 할 일 카드 하나(세션 ID WT_SID, 보기 지우기·두기).
//     카드는 워크트리마다 잃을 것(커밋 안 한 파일 수, 대상에 없는 커밋 수)과 브랜치는 남는다는 것을 적는다.
//     지우기(사람이 고를 때만): 그때도 주인이 없는 것만 git worktree remove --force(Lander.clean force). 두기·무시: 그 자리는 다시 묻지 않는다(meta wtOrphansKept).
//   - 판은 직접 띄우지 않은 프로세스를 끄지 않는다(잠긴 파일은 land.mjs의 남은 자리 다시 치우기가 맡는다).
import { execFile } from 'node:child_process';
import { pathKey } from './workspaces.mjs';
import { isRemoteKey, sessionMachine } from './remote/machines.mjs';
import { dirtyLines } from './land-git.mjs';
import { readMergeConfig } from './land-plan.mjs';
import { branchOf } from './git.mjs';
import { shownName } from './session-label.mjs';
import { boardLang, langFor } from './notice-lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/wt-orphans.mjs';
const t = makeT(TEXTS, 'wt-orphans');

export const ORPHAN_GRACE_MS = 30 * 60_000; // 주인 없는 상태가 이만큼 이어져야 판정한다
export const RECHECK_MS = 30 * 60_000; // 지우지 못한 자리를 다시 재는 간격(같은 HEAD면)
export const WT_SID = '@worktrees'; // 사람 할 일 카드의 세션 ID(판 세션이 아니다. decisions.mjs openAll이 따로 받는다)
export const isWtCard = (d) => !!d && d.sessionId === WT_SID;
const CARDS = 'wtOrphanCards', KEPT = 'wtOrphansKept';

const inside = (k, root) => !!k && !!root && (k === root || k.startsWith(root + '/'));
// 걷은 병합 봇의 체크아웃(<저장소>/.atrium/merge/<대상>)인가
export const isMergeBotWt = (p, root) => !!p && !!root && pathKey(p).startsWith(pathKey(root) + '/.atrium/merge/');
const folderOf = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');

// 세션이 그 워크트리 안에서 도는가(지금 폴더, 시작 폴더, 제 워크트리)
export function sessionIn(s, wtKey) {
  const rt = (s && s.rt) || {};
  const cands = [rt.cwd, s && s.cwd, rt.home && rt.home.path].filter(Boolean).map(pathKey);
  return cands.some((k) => inside(k, wtKey));
}
// 그 워크트리의 주인(닫히지 않은 이 PC 세션) 수. placeOf(s, wtKey) → bool(판이 그 워크트리에 있다고 보는가, 없어도 된다)
export function ownersOf(wtKey, sessions, placeOf = null) {
  let n = 0;
  for (const s of sessions || []) {
    if (!s || s.closedAt || sessionMachine(s)) continue;
    if (sessionIn(s, wtKey) || (placeOf && placeOf(s, wtKey))) n++;
  }
  return n;
}
// 잃을 것 한 줄(카드). dirty: 커밋 안 한 파일 수, ahead: 대상에 없는 커밋 수(모르면 null)
export const itemText = (lang, x) => t(lang, 'item', { name: x.branch || folderOf(x.path), dirty: x.dirty || 0, ahead: x.ahead, merge: !!x.merge });

function gitOut(cwd, args, timeout = 30_000) {
  return new Promise((res) => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout }, (err, out) => res(err ? null : String(out || ''))));
}
// 잃을 것 재기 → { dirty, ahead }
export async function measureLoss(dir, target) {
  const st = await gitOut(dir, ['status', '--porcelain']);
  const dirty = st == null ? null : dirtyLines(st).length;
  const n = target ? await gitOut(dir, ['rev-list', '--count', 'refs/heads/' + target + '..HEAD']) : null;
  const ahead = n == null ? null : Number(n.trim()) || 0;
  return { dirty, ahead };
}

// b: 백엔드(store, sessions, lander, decisions, queue, docs, log, broadcastWorkspaces). opts: now, graceMs, recheckMs, onChange
export function attachWtOrphans(b, { now = () => Date.now(), graceMs = ORPHAN_GRACE_MS, recheckMs = RECHECK_MS, onChange = null } = {}) {
  const since = new Map(); // 워크트리 키 → { at: 주인이 없다고 처음 본 때, wsKey }
  const status = new Map(); // 워크트리 키 → { key, wsKey, root, path, branch, head, merge, why, dirty, ahead, checkedAt }(판이 못 지운 주인 없는 자리)
  const busy = new Set();
  const ownedFns = new Map(); // 워크스페이스 키 → (wtKey) → 주인 수(마지막 scan이 준 것)
  const log = (m) => { if (b.log) b.log(m); };
  const st = () => b.store;
  const meta = (k, d) => { try { const v = st().getMeta(k); return v == null ? d : v; } catch { return d; } };
  const setMeta = (k, v) => { try { st().setMeta(k, v); } catch {} };
  const D = () => b.decisions || (b.branch && b.branch.decisions) || null;
  const changed = () => { try { if (onChange) onChange(); } catch (e) { log('wt orphans change ' + e.message); } };
  const event = (type, data) => { try { st().addEvent(null, type, data); } catch {} };
  const kept = () => new Set(meta(KEPT, []));

  // 닫힌 판 세션 기록(한 번 scan에 한 번 읽는다)
  let closedCache = null;
  const closed = () => {
    if (closedCache) return closedCache;
    let rows = [];
    try { rows = st().closedSessions ? st().closedSessions() : []; } catch {}
    closedCache = rows;
    return rows;
  };
  const closedIn = (wtKey) => closed().filter((r) => sessionIn({ cwd: r.cwd, rt: r.runtime || {} }, wtKey));
  // 워커 워크트리: claude -w·판이 만든 브랜치(worktree-<이름>)이거나 판 세션 기록이 그 안에서 돈 적이 있다
  const isWorker = (x) => /^worktree-/i.test(x.branch || '') || closedIn(x.key).length > 0;

  // 리포 하나의 목록. w: 워크스페이스 { key, root }, all: liveWorktrees 결과(병합 봇 체크아웃 포함), owned(wtKey) → 주인 수
  let started = false;
  function scan(w, all, owned) {
    if (!w || !w.root || isRemoteKey(w.key)) return;
    if (!started && D()) { started = true; start(); }
    closedCache = null;
    ownedFns.set(w.key, owned);
    const here = new Set((all || []).map((x) => x.key));
    let lost = false;
    for (const [k, s] of status) if (s.wsKey === w.key && !here.has(k)) { status.delete(k); lost = true; }
    for (const [k, s] of since) if (s.wsKey === w.key && !here.has(k)) since.delete(k);
    if (lost) { pruneKept(); syncCard(w.key); changed(); }
    if (!b.lander || typeof b.lander.clean !== 'function') return;
    for (const x of all || []) {
      const merge = isMergeBotWt(x.path, w.root);
      if (owned(x.key) > 0) { since.delete(x.key); if (status.delete(x.key)) { syncCard(w.key); changed(); } continue; }
      if (!merge && !isWorker(x)) continue;
      if (!since.has(x.key)) since.set(x.key, { at: now(), wsKey: w.key });
      if (now() - since.get(x.key).at < (merge ? 0 : graceMs)) continue;
      const s = status.get(x.key);
      if (s && s.head === x.head && now() - s.checkedAt < recheckMs) continue;
      if (busy.has(x.key)) continue;
      busy.add(x.key);
      judge(w, x, merge).catch((e) => log('wt orphan judge ' + x.path + ' ' + (e.stack || e.message))).finally(() => busy.delete(x.key));
    }
  }

  async function targetOf(root) {
    let cfg = null;
    try { cfg = readMergeConfig(root).config; } catch {}
    return (cfg && cfg.target) || (await branchOf(root).catch(() => null));
  }
  // 판정: 지울 수 있으면 지우고 알린다, 아니면 주인 없음으로 두고 카드
  async function judge(w, x, merge) {
    const target = await targetOf(w.root);
    if (!target) return;
    const owned = ownedFns.get(w.key);
    if (owned && owned(x.key) > 0) return; // 그새 세션이 들었다
    const former = formerOf(x.key);
    const r = await b.lander.clean({ root: w.root, worktree: x.path, branch: x.branch || null, target, keepBranch: true, parent: former.parent, name: former.name });
    if (r.ok) {
      status.delete(x.key); since.delete(x.key);
      event('worktree_orphan_removed', { key: w.key, path: x.path, branch: x.branch || null, target, merge, leftover: r.leftover || null });
      log('removed orphan worktree ' + x.path + (x.branch ? ' (' + x.branch + ')' : '') + ' -> in ' + target + (r.leftover ? ' leftover ' + JSON.stringify(r.leftover) : ''));
      if (!merge) tell(w, x, target, merge, former); // 걷은 병합 봇 체크아웃은 이벤트·로그만(알릴 주인이 없다)
      syncCard(w.key);
      changed();
      return;
    }
    const loss = await measureLoss(x.path, target);
    const first = !status.has(x.key);
    status.set(x.key, { key: x.key, wsKey: w.key, root: w.root, path: x.path, branch: x.branch || null, head: x.head || null, merge, why: r.why || 'kept', dirty: loss.dirty, ahead: loss.ahead, checkedAt: now() });
    if (first) { event('worktree_orphan', { key: w.key, path: x.path, branch: x.branch || null, why: r.why || null, dirty: loss.dirty, ahead: loss.ahead, merge }); log('orphan worktree kept ' + x.path + ' (' + (r.why || '?') + ', dirty ' + loss.dirty + ', ahead ' + loss.ahead + ')'); }
    syncCard(w.key);
    if (first) changed();
  }
  // 옛 주인(그 안에서 돈 닫힌 세션 가운데 가장 늦게 닫힌 것)과 그 일 부모
  function formerOf(wtKey) {
    const rows = closedIn(wtKey).sort((a, c) => (c.closedAt || 0) - (a.closedAt || 0));
    const r = rows[0];
    if (!r) return { sid: null, parent: null, name: null };
    let parent = null;
    try { const u = st().unitsTo ? st().unitsTo(r.sessionId, 1)[0] : null; if (u && u.from && u.from !== r.sessionId) parent = u.from; } catch {}
    return { sid: r.sessionId, parent, name: r.label || r.name || null };
  }
  // 알릴 곳: 옛 주인의 일 부모(열린 것), 없으면 그 리포의 지휘 세션(가장 최근에 손댄 것)
  function notifyTarget(w, former) {
    const p = former.parent ? b.sessions.get(former.parent) : null;
    if (p && !p.closedAt) return p;
    const leads = [...b.sessions.values()].filter((s) => s && !s.closedAt && s.workspaceKey === w.key && !sessionMachine(s) && b.docs && typeof b.docs.isLead === 'function' && (() => { try { return b.docs.isLead(s, w.root); } catch { return false; } })());
    leads.sort((a, c) => (c.touchedAt || c.createdAt || 0) - (a.touchedAt || a.createdAt || 0));
    return leads[0] || null;
  }
  function tell(w, x, target, merge, former) {
    const to = notifyTarget(w, former);
    if (!to || !b.queue || typeof b.queue.enqueue !== 'function') return;
    try { b.queue.enqueue(to.sessionId, t(langFor(b, to), 'removed', { path: x.path, branch: x.branch || null, target, merge }), { origin: { kind: 'board' } }); } catch (e) { log('wt orphan tell ' + e.message); }
  }

  // ---------- 사람 할 일 카드(리포마다 하나) ----------
  const cards = () => meta(CARDS, []).filter((c) => c && c.id != null);
  const saveCards = (list) => setMeta(CARDS, list);
  function pruneKept() {
    const live = new Set([...status.keys(), ...since.keys()]);
    const k = meta(KEPT, []);
    const next = k.filter((p) => live.has(p));
    if (next.length !== k.length) setMeta(KEPT, next);
  }
  function closeCard(c, via) {
    const d = D();
    if (d) { try { d.unclaim(c.id); } catch {} try { const x = d.store().getDecision(c.id); if (x && x.state === 'open') { d.store().endDecision(c.id, { state: 'closed', via }); st().addEvent(WT_SID, 'decision_end', { id: c.id, state: 'closed', via }); } } catch {} try { d.changed(); } catch {} }
    saveCards(cards().filter((x) => x.id !== c.id));
  }
  function syncCard(wsKey) {
    const d = D();
    if (!d) return;
    const keep = kept();
    const items = [...status.values()].filter((s) => s.wsKey === wsKey && !keep.has(s.key)).sort((a, c) => a.path.localeCompare(c.path));
    const old = cards().find((c) => c.wsKey === wsKey) || null;
    if (!items.length) { if (old) closeCard(old, 'wt_gone'); return; }
    const lang = boardLang(b);
    const question = t(lang, 'cardQ', { n: items.length, items: items.map((x) => itemText(lang, x)).join('; ') });
    if (old) {
      const x = d.store().getDecision(old.id);
      if (x && x.state === 'open' && x.question === question) return; // 같은 카드
      closeCard(old, 'replaced');
    }
    const w = st().getWorkspace ? st().getWorkspace(wsKey) : null;
    const repo = folderOf(w && w.root ? w.root : (items[0].root || wsKey));
    const name = t(lang, 'cardName', { repo });
    const card = d.store().addDecision({ sessionId: WT_SID, name, question, options: [t(lang, 'del'), t(lang, 'keep')], why: t(lang, 'cardWhy', { mins: Math.round(graceMs / 60_000) }), createdAt: now() });
    st().addEvent(WT_SID, 'decision_todo', { id: card.id, by: 'board', scope: 'worktrees', key: wsKey, paths: items.map((x) => x.path) });
    const entry = { id: card.id, wsKey, items: items.map((x) => ({ key: x.key, path: x.path, root: x.root, branch: x.branch })) };
    saveCards([...cards().filter((c) => c.wsKey !== wsKey), entry]);
    d.claim(card.id, (answer, via) => onAnswer(entry, answer, via));
    try { d.push({ sessionId: WT_SID, name, workspaceKey: wsKey }, card); } catch {}
    d.changed();
  }
  // 사람의 답. 지우기 보기만 지운다(그때도 주인이 없는 것만). 두기·자유 답·무시는 그 자리를 다시 묻지 않는다
  async function onAnswer(entry, answer, via) {
    saveCards(cards().filter((c) => c.id !== entry.id));
    const del = answer != null && [t('en', 'del'), t('ko', 'del')].some((w) => w.toLowerCase() === String(answer).trim().toLowerCase());
    if (!del) {
      setMeta(KEPT, [...new Set([...meta(KEPT, []), ...entry.items.map((x) => x.key)])]);
      event('worktree_orphan_kept', { key: entry.wsKey, paths: entry.items.map((x) => x.path), via: via || null, answer: answer == null ? null : String(answer).slice(0, 80) });
      changed();
      return;
    }
    const owned = ownedFns.get(entry.wsKey) || ((k) => ownersOf(k, [...b.sessions.values()]));
    for (const x of entry.items) {
      if (owned(x.key) > 0) { event('worktree_orphan_skip', { path: x.path, why: 'owned' }); continue; }
      const r = await b.lander.clean({ root: x.root, worktree: x.path, branch: x.branch || null, force: true }).catch((e) => ({ ok: false, why: 'error', error: e.message }));
      event('worktree_orphan_removed', { key: entry.wsKey, path: x.path, branch: x.branch || null, by: 'human', via: via || null, ok: !!r.ok, why: r.why || null, leftover: r.leftover || null });
      log('orphan worktree ' + (r.ok ? 'removed' : 'not removed') + ' by human ' + x.path + ' ' + JSON.stringify(r));
      if (r.ok) { status.delete(x.key); since.delete(x.key); }
    }
    changed();
  }
  // 판이 다시 뜬 뒤: 열린 카드의 답을 다시 받는다(닫힌 카드는 기록에서 지운다)
  function start() {
    const d = D();
    if (!d) return;
    const live = [];
    for (const c of cards()) {
      let x = null; try { x = d.store().getDecision(c.id); } catch {}
      if (!x || x.state !== 'open') continue;
      live.push(c);
      d.claim(c.id, (answer, via) => onAnswer(c, answer, via));
    }
    saveCards(live);
  }

  return { scan, start, status, since, isOrphan: (wtKey) => status.has(wtKey), onAnswer, syncCard };
}
