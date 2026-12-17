// 일 관계(P156, ARCH 4절 K): Branch에 붙는 메서드. 계산 규칙은 relations.mjs(순수 함수), 저장은 store-branch.mjs(표 relations)다.
// - 정하는 길: 띄울 때 atrium child --peer(출처 agent), 나중에 atrium relate(에이전트, 자기와 이어진 세션만), 판 API relation.set(사람, 출처 user).
// - 바뀌면: 저장, 연결 기록(link_events kind 'relation'), 판 이벤트, 'relation.updated'와 두 세션(과 그 일 자손) 요약 방송, 받는 쪽에 짧은 알림(link-notice 묶음).
// - 계보(parent_session_id)는 건드리지 않는다. P159부터 잠재우기 묶음·닫힘 알림·작업 완료 세기도 일 부모를 따르고, 사람의 "떼기"는 독립(none)으로 두기다.
import { relationIndex, RELATIONS, RELATION_SET, promptTag, workDescendantsOf, roleCode, ROLE_CODES } from './relations.mjs';
import { shownName } from './session-label.mjs';
import { briefText } from './texts/brief.mjs'; // P204·P418: 동료에게 보낼 때와 동료 소식(언어별 한 원본)
import { BOARD_PREFIX } from './text.mjs';
import { langOf } from './lang.mjs';
import { langFor, boardLang } from './notice-lang.mjs'; // P420: 알림·에이전트 오류는 받는(부르는) 세션의, 사람의 관계 바꾸기 오류는 판 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const t = makeT(TEXTS, 'notices');

// 관계 이름(한국어 낱말. 창은 지금 언어로 바꿔 보인다). P420: 글에 넣을 때는 relationWord(받는 쪽 언어)
export const RELATION_WORD = { sub: t('ko', 'rel.word.sub'), peer: t('ko', 'rel.word.peer'), none: t('ko', 'rel.word.none'), auto: t('ko', 'rel.word.auto') };
export const relationWord = (relation, lang = 'ko') => (RELATION_SET.includes(relation) ? t(lang, `rel.word.${relation}`) : relation);
// P420: 역할을 글에 넣을 때(판이 정한 역할 코드와 옛 한국어 값 → 받는 쪽 언어의 낱말. 사람이 지은 역할은 그대로). ko는 워커·헤드·동료(P420 전 글 그대로)
export const roleWord = (role, lang = 'ko') => { const c = roleCode(role); return ROLE_CODES.includes(c) ? t(lang, `role.${c}`) : role; };
// P420: 동료 규칙. 한 원본(P204)은 texts/brief.mjs peerRule(P418, 언어별)
export const peerRule = (lang = 'ko') => briefText(langOf(lang), 'peerRule');

// 알림 줄: 세션 me에게 상대 other와의 새 관계를 말한다. rel = { relation, up } | null(자동으로 되돌림). P420 lang: me의 언어(주지 않으면 ko)
export function relationLine(me, other, rel, by, lang = 'ko') {
  const who = by === 'user' ? t(lang, 'rel.by.user') : t(lang, 'rel.by.agent', { by });
  if (!rel) return t(lang, 'rel.auto', { other, who });
  if (rel.relation === 'sub') return t(lang, rel.up === me ? 'rel.subUp' : 'rel.subDown', { other, who });
  if (rel.relation === 'peer') return t(lang, 'rel.peer', { other, who, rule: peerRule(lang) }); // P204
  return t(lang, 'rel.none', { other, who });
}

// 띄울 때 첫 요청 앞에 붙이는 한 줄(관계에 맞는 보고 방식). 하위는 atrium done으로 닫고(P180부터 하위의 첫 요청은 일 머리 unitHeader),
// 동료는 다섯 경우에만 보내고 결과는 보드의 동료 소식에 남는다(P204)
// P420 lang: 받는(띄운) 세션의 언어(주지 않으면 ko). 영어 첫 줄은 "[Atrium] Relationship:"(text.mjs RELATION_LINE이 알아본다)
export function relationHeader({ relation, parent, lang = 'ko' }) {
  if (relation === 'peer') return `${BOARD_PREFIX} ${t(lang, 'rel.headerPeer', { parent, rule: peerRule(lang) })}`;
  return `${BOARD_PREFIX} ${t(lang, 'rel.headerSub', { parent })}`;
}

export function installRelations(Branch) {
  Object.assign(Branch.prototype, {
    relRows() { if (!this._relRows) this._relRows = this.b.store.relationRows ? this.b.store.relationRows() : []; return this._relRows; },
    lineageOf(id) { const r = this.rowOf(id); return r ? r.parentSessionId || null : null; },
    // withLinks: 자동 규칙의 역할 선까지(선 하나의 관계). 일 부모·동료만 볼 때는 필요 없다
    relIndex({ withLinks = false, rows = null } = {}) {
      return relationIndex({ rows: rows || this.relRows(), lineageOf: (id) => this.lineageOf(id), links: withLinks ? this.b.store.links().filter((l) => !l.removedAt) : [] });
    },
    // 두 세션 사이 지금 관계(역할 선 포함)
    relationBetween(x, y) { return this.relIndex({ withLinks: true }).between(x, y); },
    // atrium prompt의 꼬리표(assign·report·share)
    promptTagOf(fromId, toId) { return promptTag(this.relationBetween(fromId, toId), fromId); },
    // 요약에 붙일 관계(summaryExtra의 branch에 더한다)
    relationSummary(s, idx = this.relIndex()) {
      const wp = idx.workParentOf(s.sessionId);
      const lp = s.parentSessionId || null;
      const pr = lp ? idx.between(lp, s.sessionId) : null;
      return { workParentSessionId: wp, workParentName: wp ? shownName(this.rowOf(wp)) : null, lineageParentSessionId: lp,
        parentRelation: pr ? { relation: pr.relation, source: pr.source } : null, peers: idx.peersOf(s.sessionId).map((p) => p.id).filter((id) => this.b.sessions.has(id)) };
    },
    // P159: 화면에 보이는 위아래(머리줄·사이드바·atrium tree·children)는 일 관계를 따른다. 계보는 사실(lineageParentSessionId)과 옅은 띄움 선으로만 남는다
    // 일 자식인가: 일 부모가 있고, 하위 세션 기록이 있거나(atrium child) 명시한 하위 줄이 있다(판에 올린 에이전트 F3는 옛 판처럼 아니다)
    isWorkChild(id, wp, idx = this.relIndex()) { return !!wp && (this.info.has(id) || !!idx.explicitOf(wp, id)); },
    // 일 단계: 일 부모를 따라 올라간 수 + 1(닫힌 세션도 따라간다). 고리는 끊는다
    workDepth(id, idx = this.relIndex()) {
      let d = 1; const seen = new Set([id]);
      for (let cur = idx.workParentOf(id); cur && !seen.has(cur); cur = idx.workParentOf(cur)) { seen.add(cur); d++; }
      return d;
    },
    // 일 역할: 띄운 부모 아래 하위면 띄울 때 역할(워커 등), 사람·에이전트가 다른 세션 아래로 둔 하위면 그 선의 역할 이름(없으면 null = 창은 "하위"),
    // 동료·독립·맨 위면 null(독립으로 둔 세션에 "워커"가 남지 않는다)
    workRole(s, wp, idx = this.relIndex()) {
      if (!wp) return null;
      const info = this.info.get(s.sessionId);
      if (wp === (s.parentSessionId || null) && info) return info.role || null;
      const l = this.b.store.linkByPair ? this.b.store.linkByPair(wp, s.sessionId) : null;
      return l && !l.removedAt && l.role ? l.role : null;
    },
    // 일 자식(열린 세션). 계보로만 이어지고 하위 세션 기록이 없는 세션(판에 올린 에이전트 F3)은 옛 판처럼 빼고, 명시한 하위 줄은 넣는다
    workChildren(parentId, idx = this.relIndex()) {
      return [...this.b.sessions.values()].filter((x) => idx.workParentOf(x.sessionId) === parentId && (this.info.has(x.sessionId) || idx.explicitOf(parentId, x.sessionId)));
    },

    // 관계 바꾸기. a, b: 세션. relation: sub|peer|none|auto("b는 a의 …"). source: agent|user. by: 바꾼 쪽(에이전트 이름 또는 'user')
    // notify: 알림을 받을 세션들(바꾼 에이전트 자신은 빼고 부른다)
    setRelation(a, b, relation, { source = 'user', by = 'user', notify = null, quiet = false } = {}) {
      const B = this.b;
      const el = source === 'user' || !a ? boardLang(B) : langFor(B, a); // P420: 사람(창)은 판 언어, 에이전트는 그 세션의 언어
      if (!a || !b) throw apiError('not_found', t(el, 'rel.err.notFound'));
      if (a.sessionId === b.sessionId) throw apiError('bad_request', t(el, 'rel.err.self'));
      if (!RELATION_SET.includes(relation)) throw apiError('bad_request', t(el, 'rel.err.bad', { list: RELATION_SET.join(', '), relation }));
      const before = this.relIndex({ withLinks: true }).between(a.sessionId, b.sessionId);
      const pairOut = this.relRows().filter((r) => !((r.a === a.sessionId && r.b === b.sessionId) || (r.a === b.sessionId && r.b === a.sessionId)));
      const at = Date.now();
      const rows = relation === 'auto' ? pairOut : [...pairOut, { a: a.sessionId, b: b.sessionId, relation, source, at }];
      // 하위면 고리를 막는다(a가 b의 일 자손이 되면 안 된다)
      if (relation === 'sub' && this.relIndex({ rows }).isWorkDescendant(a.sessionId, b.sessionId)) throw apiError('cycle', t(el, 'rel.err.cycle', { a: shownName(a), b: shownName(b) }));
      B.store.setRelation(a.sessionId, b.sessionId, relation === 'auto' ? null : relation, source, at);
      this._relRows = null;
      if (this.recomputePerms) this.recomputePerms(); // P296: 오케스트레이션 세션의 권한(하위 ↔ 독립)
      if (B.followRemoteBoxes) B.followRemoteBoxes('relation'); // remote-box: 새 위가 생긴 원격 세션은 그 위의 상자로 한 번(동료·독립은 위가 아니다)
      const after = this.relIndex({ withLinks: true }).between(a.sessionId, b.sessionId);
      // 연결 기록: 명시한 관계면 a → b 연결을 연다(세션 맵에 선이 생긴다). 자동으로 되돌리면 있는 연결에만 남긴다
      // P159: 한쪽이 닫혀 있으면(사람이 닫힌 일 부모에서 독립으로 둘 때) 선을 새로 열지 않는다
      const open = B.sessions.has(a.sessionId) && B.sessions.has(b.sessionId);
      // P171: 하위·동료를 얻으면 두 방향의 일시 선이 영구가 된다. 독립(none)은 일 관계가 아니라 있는 연결(일시 선 포함)에 기록만 남기고, 없을 때만 새로 연다
      const anyLink = () => B.store.linkByPair(a.sessionId, b.sessionId) || B.store.linkByPair(b.sessionId, a.sessionId);
      let l;
      if (relation === 'auto' || !open) l = anyLink();
      else if (relation === 'none') l = anyLink() || B.ensureLink(a.sessionId, b.sessionId, {});
      else {
        l = B.ensureLink(a.sessionId, b.sessionId, {});
        const back = B.store.linkByPair(b.sessionId, a.sessionId);
        if (back && back.transient && !back.removedAt) B.ensureLink(b.sessionId, a.sessionId, {});
      }
      const data = { relation, source, by, before: before ? { relation: before.relation, source: before.source, up: before.up } : null, after: after ? { relation: after.relation, source: after.source, up: after.up } : null };
      if (l) B.linkEvent(l, 'relation', relation, data, { quiet: true });
      B.store.addEvent(a.sessionId, 'relation_set', { other: b.name, otherSessionId: b.sessionId, ...data });
      B.log(`relation ${shownName(a)} → ${shownName(b)}: ${relation} (${source}${by !== 'user' ? `, ${by}` : ''})`);
      B.api.broadcast('relation.updated', { a: a.sessionId, b: b.sessionId, relation, source: relation === 'auto' ? 'auto' : source, effective: after ? { relation: after.relation, source: after.source, up: after.up } : null, at });
      // 요약(일 부모·동료)이 바뀐 세션: 두 세션과 그 계보 자식들
      if (B.broadcastSession) {
        const touched = new Set([a.sessionId, b.sessionId]);
        for (const x of B.sessions.values()) if (touched.has(x.parentSessionId || '')) touched.add(x.sessionId);
        const idx2 = this.relIndex(), ids = [...B.sessions.keys()]; // P159: 일 단계·일 부모가 바뀌는 일 자손과 옛 일 부모(하위 수)
        for (const id of [a.sessionId, b.sessionId]) { for (const d of workDescendantsOf(id, ids, idx2)) touched.add(d.sessionId); }
        if (before && before.up) touched.add(before.up);
        for (const id of touched) { const x = B.sessions.get(id); if (x) B.broadcastSession(x, { cause: 'relation' }); }
      }
      if (!quiet) for (const s of notify || [a, b]) {
        const other = s === a ? b : a;
        if (this.notices) this.notices.add(s.sessionId, relationLine(s.sessionId, shownName(other), relation === 'auto' ? null : after, by, langFor(B, s)));
      }
      return { a: shownName(a), b: shownName(b), aSessionId: a.sessionId, bSessionId: b.sessionId, relation, source: relation === 'auto' ? 'auto' : source,
        effective: after ? { relation: after.relation, source: after.source, up: after.up ? shownName(B.sessions.get(after.up) || this.rowOf(after.up)) : null } : { relation: 'none', source: 'auto', up: null },
        before: before ? { relation: before.relation, source: before.source } : null };
    },

    // 판 API relation.set(사람, 출처 user). a, b: 세션 ID 또는 이름
    relationSetUser(p = {}) {
      const a = this.b.resolve(p.a), b = this.b.resolve(p.b);
      return this.setRelation(a, b, String(p.relation || ''), { source: 'user', by: 'user' });
    },
    relationList() {
      const B = this.b;
      return { relations: this.relRows().filter((r) => B.sessions.has(r.a) && B.sessions.has(r.b)).map((r) => ({ ...r, aName: shownName(B.sessions.get(r.a)), bName: shownName(B.sessions.get(r.b)) })) };
    },

    // atrium relate <이름> sub|peer|none|auto: 나와 그 세션의 관계("그 세션은 나의 …"). 에이전트는 자기와 이어진 세션만, 사람이 정한 관계는 바꾸지 않는다
    relateVerb(caller, o = {}) {
      const B = this.b;
      const lang = langFor(B, caller); // P420: 부르는 세션의 언어
      const ref = String(o.name || '').replace(/^@/, '').trim();
      const relation = String(o.relation || '').trim();
      if (!ref || !relation) throw apiError('bad_request', t(lang, 'rel.err.usage'));
      if (!RELATION_SET.includes(relation)) throw apiError('bad_request', t(lang, 'rel.err.badVerb', { relation }));
      const x0 = [...B.sessions.values()].find((x) => x.name === ref || x.label === ref || x.agentName === ref || x.sessionId === ref);
      if (!x0) throw apiError('not_found', t(lang, 'rel.err.noSession', { ref }));
      if (x0 === caller) throw apiError('self', t(lang, 'rel.err.selfVerb'));
      const T = x0;
      const idx = this.relIndex({ withLinks: true });
      // P171: 일시 선이 판에서 빠진 뒤에도(지시가 오간 기록이 남은 쌍) 관계를 정할 수 있다
      const pairOf = (l) => (l.from === caller.sessionId && l.to === T.sessionId) || (l.from === T.sessionId && l.to === caller.sessionId);
      const linked = !!idx.between(caller.sessionId, T.sessionId) || B.store.links().some((l) => !l.removedAt && pairOf(l)) || B.store.links({ all: true }).some((l) => l.transient && pairOf(l));
      if (!linked) throw apiError('not_linked', t(lang, 'rel.err.notLinked', { name: shownName(T) }));
      const ex = idx.explicitOf(caller.sessionId, T.sessionId);
      if (ex && ex.source === 'user') throw apiError('user_set', t(lang, 'rel.err.userSet', { name: shownName(T), word: relationWord(ex.relation, lang) }));
      return this.setRelation(caller, T, relation, { source: 'agent', by: caller.name, notify: [T] });
    },
  });
}

export { RELATIONS };
