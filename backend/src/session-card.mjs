// clear-card: /clear·압축 뒤 신원 카드. 판 세션 설정의 SessionStart(matcher clear|compact) command hook이 판 플러그인 폴더의 session-card.mjs를 부르고,
// 그 스크립트가 세션 env(ATRIUM_PORT·ATRIUM_SESSION_ID·ATRIUM_SESSION_TOKEN)로 POST /branch/card를 불러 받은 글을 stdout에 찍는다(SessionStart stdout은 대화에 들어간다, P443 측정).
// 사람이 직접 /clear 친 세션(리드 등)은 판 안내문·스킬만 남아 자기 이름·상위·하위·열린 일을 잃었다(2026-12-20 사용자 물음). 카드가 그 자리를 짧게 채운다.
// resume(깨우기·되살리기)과 startup에는 넣지 않는다(같은 대화가 이어지고, 첫 요청에는 머리가 있다. 2026-12-20 부모 승인).
// 글은 세션 언어(texts/card.mjs). 상한 CARD_MAX자: 넘으면 목록을 줄이고, 그래도 넘으면 가운데를 자르고 끝줄(자세히)은 남긴다.
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/card.mjs';

const t = makeT(TEXTS, 'card');
export const CARD_MAX = 1200;
export const CARD_LIST = 6;
const DEFAULT_ROLES = new Set(['worker', 'peer']); // 상위 줄이 이미 말하는 관계(역할 줄에 다시 쓰지 않는다). 영어 역할 낱말로 견준다(저장된 한국어 낱말은 en roleName이 바꾼다)
const isDefaultRole = (role) => DEFAULT_ROLES.has(t('en', 'roleName', { role })); // 하위·동료·역할·맡긴 일 목록의 처음 길이
export const cardFallback = (lang) => t(lang, 'fallback');

const firstLine = (s, n = 80) => { const l = String(s || '').split('\n').map((x) => x.trim()).find(Boolean) || ''; return l.length > n ? l.slice(0, n - 1) + '…' : l; };

// 판 값 → 카드 재료(순수 값). branch는 Branch(me·units·decisions·docs)
export function cardData(branch, s) {
  const me = branch.me(s);
  let item = null, queued = 0;
  try { const r = branch.units.item(s); item = r.item; queued = r.queued || 0; } catch {}
  let given = [];
  try { given = branch.units.items(s, { limit: 100 }).items.filter((r) => r.status === 'open' && r.to); } catch {}
  let decide = 0, todo = 0;
  try { for (const d of branch.decisions.activeOpen(s.sessionId)) { if (d.kind === 'decide') decide++; else if (d.kind !== 'guard') todo++; } } catch {}
  // lead-canon A+: 지휘 판정은 doc-watch isLead 한 곳(위임 전·하위가 다 사라진 맨 위 세션도). leadInfo = { others, docs }(다른 지휘 세션, 정본이 있나)
  let lead = false, leadInfo = null;
  try {
    if (!me.parent && branch.docs && branch.docs.leadInfo) { leadInfo = branch.docs.leadInfo(s); lead = !!leadInfo; }
    else { const root = !me.parent && branch.docs ? branch.docs.onRoot(s) : null; lead = !!(root && branch.docs.isLead(s, root)); }
  } catch {}
  return {
    me: { name: me.me.name, kind: me.me.kind, model: [me.me.model, me.me.effort].filter(Boolean).join(' '), ws: me.me.workspace, wt: me.me.worktree, branch: me.me.branch },
    parent: me.parent ? { name: me.parent.name, state: me.parent.state, closed: !!me.parent.closed, role: me.parent.role || null } : null,
    moderator: branch.lander && branch.lander.bundles && !branch.lander.bundles.goneNow(s.sessionId, s.workspaceKey ? branch.lander.wsRoot(s.workspaceKey) : null) ? branch.lander.bundles.branchOf(s.sessionId) : null, // 모더레이터면 묶음 브랜치(이미 치워졌으면 없음)
    lead,
    leadInfo,
    peers: (me.peers || []).map((x) => ({ name: x.name, state: x.state })),
    children: (me.children || []).map((x) => ({ name: x.name, role: x.role, state: x.state })),
    roles: (me.roles || []).map((r) => ({ dir: r.dir, role: r.role, name: r.name })),
    item: item ? { id: item.id, spec: firstLine(item.spec), from: item.from, memo: item.progress ? item.progress.path : null } : null,
    queued,
    given: given.map((r) => r.to),
    cards: { decide, todo },
  };
}

// 카드 글(순수). source: 'clear' | 'compact'
export function renderCard(d, lang, source = 'clear', max = CARD_MAX) {
  const T = (k, v) => t(lang, k, v);
  const list = (xs, n, f) => xs.slice(0, n).map(f).join(', ') + (xs.length > n ? T('more', { n: xs.length - n }) : '');
  const build = (n) => {
    const L = [T('head', { source }), T('me', d.me)];
    const asRole = !!(d.parent && d.parent.role && !isDefaultRole(d.parent.role)); // 상위가 워커가 아닌 역할로 잡았다
    if (d.parent) L.push(d.parent.closed ? T('parentClosed', d.parent) : T(asRole ? 'parentAs' : 'parent', d.parent));
    else L.push(T('noParent') + (d.lead ? T('lead') : ''));
    if (d.moderator) L.push(T('moderator', { branch: d.moderator }));
    if (!d.parent && d.lead) L.push(T('leadRead', d.leadInfo || { others: [], docs: true })); // lead-canon A+: /clear 뒤 정본이 기억이다
    // 역할: 상위가 기본 워커가 아닌 역할로 너를 잡았으면(예: moderator) 그 역할도 앞에 둔다(사람이 head·moderator로 꾸린 판)
    const roles = [...(asRole ? [{ dir: 'in', role: d.parent.role, name: d.parent.name }] : []), ...d.roles];
    if (roles.length) L.push(T('roles', { list: list(roles, n, (r) => T(r.dir === 'out' ? 'roleOut' : 'roleIn', { role: T('roleName', { role: r.role }), name: r.name })) }));
    if (d.peers.length) L.push(T('peers', { list: list(d.peers, n, (x) => T('side', x)) }));
    if (d.children.length) L.push(T('children', { list: list(d.children, n, (x) => T('kid', { ...x, role: x.role ? T('roleName', { role: x.role }) : null })) }));
    L.push((d.item ? T('item', d.item) : T('noItem')) + (d.queued ? T('queued', { n: d.queued }) : ''));
    if (d.given.length) L.push(T('given', { n: d.given.length, list: list([...new Set(d.given)], n, (x) => '@' + x) }));
    if (d.cards.decide || d.cards.todo) L.push(T('cards', { d: d.cards.decide, t: d.cards.todo }));
    L.push(T('tail'));
    return L.join('\n');
  };
  for (const n of [CARD_LIST, 3, 1]) { const s = build(n); if (s.length <= max) return s; }
  const s = build(1), tail = T('tail');
  return s.slice(0, Math.max(0, max - tail.length - 2)) + '…\n' + tail;
}

// POST /branch/card: { source } → { text, chars, source }
export function cardVerb(branch, s, body = {}, lang = 'en') {
  const source = body && body.source === 'compact' ? 'compact' : 'clear';
  const text = renderCard(cardData(branch, s), lang, source);
  return { text, chars: text.length, source };
}
