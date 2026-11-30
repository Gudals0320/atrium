// P503: 레인 계약의 판 쪽(레인 개편 M2.2, 설계 lane-rework s2-contract 3·4절). 문서 칸과 순수 연산은 plan.mjs, 여기는 저장소·카드가 필요한 것만.
// - 근거(pass·fail·block의 --evidence): 판에 있는 일 ID면 일, 아니면 파일. 일은 이 레인에 이어진(P500 unit_lanes) 끝난 일(done·failed)이어야 한다.
//   파일은 done --record와 같은 검사(records.mjs checkRecordFiles: 그 세션의 작업 폴더·워크스페이스 뿌리·주 체크아웃 안의 보통 파일, .git·.ssh 밖, 비밀 꼴 이름 거절, 크기)를 거친다.
//   주 체크아웃 안(.atrium/records 포함)의 파일은 주 체크아웃 기준 상대 경로로 남긴다. 그 밖(워커 워크트리 등)의 파일은 찍을 때 주 체크아웃의
//   .atrium/records/lane-<번호>/<기준 ID>/로 복사하고 그 복사본을 남긴다(merger가 병합 뒤 워크트리를 치워도 남게). 복사가 실패하면 찍지 않는다.
//   연산을 먼저 한 번 돌려 규칙(만든 쪽·근거 수 등)에 걸리지 않을 때만 복사한다(거절된 pass가 파일을 남기지 않게).
// - 레인 정보(ctx.lane): 관리자, 이 레인의 일을 맡았던 세션 ID(makers, 레인 단위: 리드 결정 — 마일스톤 단위는 지우기·옮기기·코드 바꾸기·가져오기로 두 번 뚫렸다),
//   마일스톤에 이어진 일이 있나(linked, 스스로 확인 판정), 이 레인에 이어진 일인가(unitLinked). 쓰기 때만 읽는다(보기 길은 읽지 않는다).
// - 약해진 계약 카드: 합의한 레인에서 에이전트가 계약을 약하게 하면 레인 카드 한 장(decisions 표, kind guard, '@lane', guard { scope: 'lane', planId, no, name,
//   why: 'weakened', changes: [{ what, text, why }], open, at, by, bySid }). 같은 세션이 한 턴 안에(그 세션의 턴이 끝나기 전, WEAK_BUNDLE_MS 안) 다시 약하게 하면 같은 카드에 더한다.
//   답을 기다리는 카드가 아니다(관리자 세션의 카드가 아니라 깨우기를 막지 않는다). 사람은 무시(닫기)한다.
// - 합의 카드(atrium plan propose): 관리자 세션의 결정 카드(보기 "합의" | "고칠 것이 있다")에 lane { planId, kind: 'agree', rev }. 사람이 "합의"를 고르면
//   decisions.answer가 agreeByCard를 불러 doc.agreed를 쓰고, 답은 지금 길대로 관리자에게 간다. 같은 레인의 열린 합의 카드는 새로 만들 때 닫는다.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { findMs } from './plan.mjs';
import { checkRecordFiles, copyRecords, inside, mainCheckoutOf } from './records.mjs';
import { LANE_SID, openWork } from './lane-drive.mjs';
import { ASK_QUESTION_MAX } from './cli-contract.mjs';

export const AGREE = '합의';
export const AGREE_FIX = '고칠 것이 있다';
export const AGREE_OPTIONS = { ko: [AGREE, AGREE_FIX], en: ['Agree', 'Needs changes'] }; // 판 언어
// 계약 서명(목표·계약 줄·끝내는 때·기준의 글·확인·누가). 합의 카드는 만든 때의 서명을 갖고, 지금 서명과 다르면 그 카드의 "합의"는 적용하지 않는다
export function contractSig(doc) {
  const d = doc || {};
  const v = [d.goal || null, (d.bounds || []).map((b) => [b.id, b.kind, b.text]), d.stop || null, (d.milestones || []).map((m) => [m.code, (m.criteria || []).map((c) => [c.id, c.text, c.check, c.who])])];
  return crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
}
// 빈칸(공백·탭·줄바꿈)뿐인 파일
function blankFile(p) { try { const b = fs.readFileSync(p); for (const x of b) if (x !== 0x20 && x !== 0x09 && x !== 0x0a && x !== 0x0d && x !== 0x0b && x !== 0x0c) return false; return true; } catch { return false; } }
// 주 체크아웃 안이어도 다른 git 작업 트리(.claude/worktrees/<이름> 같은 연결 워크트리, 하위 저장소) 안이면 참: 그 사이 폴더에 .git이 있다
export function underOtherTree(file, main) {
  const rel = path.relative(main, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return true;
  const segs = rel.split(/[\\/]+/).slice(0, -1);
  if (segs.length >= 2 && segs[0].toLowerCase() === '.claude' && segs[1].toLowerCase() === 'worktrees') return true;
  let p = main;
  for (const s of segs) { p = path.join(p, s); if (fs.existsSync(path.join(p, '.git'))) return true; }
  return false;
}
export const WEAK_BUNDLE_MS = 10 * 60_000; // 턴 끝을 모를 때(판을 다시 켬)도 이 안이면 한 장으로
export const WEAK_CHANGES_MAX = 20;
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const slash = (p) => String(p).split(path.sep).join('/');
const clip = (s, n) => { const t = oneLine(s); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const EV_OPS = new Set(['pass', 'fail', 'block', 'ready']); // P507: 확인 요청의 근거(사람이 볼 그림)도 pass와 같은 길
export const isWeakCard = (d) => !!d && d.kind === 'guard' && !!d.guard && d.guard.scope === 'lane' && d.guard.why === 'weakened';

// 약해진 계약 카드 글(판 언어). 레인 이름·세션 이름에 조사를 붙이지 않는다(쌍점 꼴)
// changes[].what: crit | out | must | stop | ms | close | import | goal(창과 같은 값). text는 고침이면 "전 → 후", 지움이면 그 줄
const FIELD = { ko: { check: '확인 방법', who: '누가' }, en: { check: 'check', who: 'who' } };
const WHAT = {
  ko: { crit: '기준', out: '하지 않는 것', must: '지킬 것', stop: '끝내는 때', ms: '마일스톤', close: '통과 안 된 기준을 두고 닫음', import: '가져와 덮어씀', goal: '목표' },
  en: { crit: 'criterion', out: 'out of scope', must: 'constraint', stop: 'ends when', ms: 'milestone', close: 'closed with open criteria', import: 'replaced by import', goal: 'goal' },
};
const VERB = { ko: { edit: '고침', rm: '지움' }, en: { edit: 'changed', rm: 'removed' } };
const ONE = new Set(['close', 'import']); // 동사가 이름에 든 것
export function weakCardText(g, lang = 'en') {
  const L = lang === 'ko' ? 'ko' : 'en';
  const lane = '#' + g.no + ' ' + g.name;
  const parts = (g.changes || []).map((c) => (WHAT[L][c.what] || c.what) + (c.field ? ' ' + FIELD[L][c.field] : '') + (ONE.has(c.what) ? '' : ' ' + VERB[L][String(c.text || '').includes(' → ') ? 'edit' : 'rm']) + ': ' + c.text + (c.why ? (L === 'ko' ? ' (까닭: ' : ' (why: ') + c.why + ')' : ''));
  const head = L === 'ko' ? '레인 ' + lane + ': 계약이 약해졌습니다(@' + (g.by || '?') + ', ' + parts.length + '건). ' : 'Lane ' + lane + ': the contract was weakened (@' + (g.by || '?') + ', ' + parts.length + (parts.length === 1 ? ' change). ' : ' changes). ');
  return clip(head + parts.join('; '), ASK_QUESTION_MAX);
}
// 합의 카드 글(판 언어) → { text, clipped }. 쌍점 꼴(레인 이름에 조사를 붙이지 않는다)이고 수만 싣는다: 내용은 사람이 레인을 열어 본다
export function proposeText(r, lang = 'ko') {
  const d = r.doc;
  const bs = (d.bounds || []).filter((b) => !b.vetoed);
  const n = (k) => bs.filter((b) => b.kind === k).length;
  const f = d.focus ? findMs(d, d.focus) : null;
  const cs = f && f.criteria ? f.criteria.length : 0;
  const first = !!(f && d.milestones[0] === f);
  const lane = '#' + r.no + ' ' + r.name;
  const full = lang === 'ko'
    ? '레인 ' + lane + ': 계약에 합의할까요? 하지 않는 것 ' + n('out') + ', 제약 ' + n('must') + ', 가정 ' + n('assumed') + (f ? ', ' + (first ? '첫 마일스톤' : f.code) + ' 기준 ' + cs : '') + (d.stop ? ', 끝내는 때 있음' : '')
    : 'Lane ' + lane + ': agree to the contract? ' + n('out') + ' out of scope, ' + n('must') + (n('must') === 1 ? ' constraint, ' : ' constraints, ') + n('assumed') + (n('assumed') === 1 ? ' assumption' : ' assumptions') + (f ? ', ' + cs + (cs === 1 ? ' criterion' : ' criteria') + ' for ' + (first ? 'the first milestone' : f.code) : '') + (d.stop ? ', an end condition' : '');
  if (full.length <= ASK_QUESTION_MAX) return { text: full, clipped: false };
  const tail = lang === 'ko' ? ' …(레인 열기)' : ' … (open the lane)';
  return { text: full.slice(0, ASK_QUESTION_MAX - tail.length).trimEnd() + tail, clipped: true };
}

export class LaneContract {
  // b: 백엔드(store, sessions, decisions, branch, laneDrive, features, log). plans: Plans
  constructor(b, plans) { this.b = b; this.plans = plans; this.now = plans.now; }
  store() { return this.b.store; }
  event(sid, kind, data) { try { this.store().addEvent(sid || null, kind, data); } catch {} }
  lang() { try { const f = this.b.features; return f && f.settings && f.settings.get().language === 'ko' ? 'ko' : 'en'; } catch { return 'en'; } }

  // ---------- 쓰기 때만 읽는 레인 정보 ----------
  laneCtx(r) {
    const st = this.store();
    let links = null, units = null, makers = null;
    const load = () => { if (links) return; links = st.planUnitLanes ? st.planUnitLanes(r.planId) : []; units = new Map((links.length && st.planLaneUnits ? st.planLaneUnits(r.planId) : []).map((u) => [u.id, u])); };
    const itemIds = (code) => { const m = findMs(r.doc, code); return new Set(m ? m.items.map((it) => it.id) : []); };
    const msOf = (id) => { const i = String(id).lastIndexOf('.'); return i > 0 ? String(id).slice(0, i).toLowerCase() : ''; };
    // 그 마일스톤의 이음: 지금 항목이거나, 항목 ID가 그 코드로 시작한다(지운 항목의 이음도 남는다)
    const ofMs = (code) => { const ids = itemIds(code); const c = String(code).toLowerCase(); return links.filter((l) => ids.has(l.item) || msOf(l.item) === c); };
    return {
      owner: r.owner || null,
      ownerName: r.owner ? this.plans.nameOf(r.owner) : null,
      // 만든 쪽은 레인 단위: 이 레인의 항목에 한 번이라도 이어진 일을 맡았던 세션(기록 lane_makers ∪ 모든 이음). 마일스톤 코드는 보지 않는다
      makers: () => { if (!makers) makers = new Set(st.laneMakers ? st.laneMakers(r.planId) : []); return makers; },
      linked: (code) => { load(); return ofMs(code).some((l) => units.has(l.unitId)); },
      unitLinked: (id) => { load(); return units.has(String(id)); },
    };
  }

  // ---------- 근거 ----------
  places(s) {
    const u = this.b.branch && this.b.branch.units;
    if (u && u.recordPlaces) return u.recordPlaces(s);
    const root = (s.rt && s.rt.cwd) || s.cwd || null;
    return { roots: [s.cwd, s.rt && s.rt.cwd].filter(Boolean), main: root ? mainCheckoutOf(root) : null };
  }
  // 에이전트의 연산들 → { ops(근거를 고른 꼴로), copies: [{ op: 번호, k: 근거 번호, file, crit }] }. 받은 kind는 믿지 않고 늘 다시 가린다
  prepare(r, ops, actor) {
    const s = actor.sessionId ? this.b.sessions.get(actor.sessionId) : null;
    const copies = [];
    let where = null;
    const out = ops.map((op, i) => {
      if (!op || !EV_OPS.has(op.op) || op.evidence == null) return op;
      const raw = (Array.isArray(op.evidence) ? op.evidence : [op.evidence]).filter((e) => e != null && e !== '');
      const evidence = raw.map((e, k) => {
        const ref = oneLine(typeof e === 'object' ? e.ref : e);
        const note = typeof e === 'object' && e.note ? e.note : null;
        if (!ref) throw err('bad_request', '근거가 비었다.');
        const u = this.store().getUnit ? this.store().getUnit(ref) : null;
        if (u) {
          const linked = (this.store().unitLanes(u.id) || []).some((l) => l.planId === r.planId);
          if (!linked) throw err('evidence_unit', '일 ' + ref + '은 이 레인에 이어진 일이 아니다(atrium child|prompt --item으로 이 레인 항목에 맡긴 일만 근거가 된다). 파일이면 경로로 준다.');
          if (u.status === 'open') throw err('evidence_unit', '일 ' + ref + '은 아직 끝나지 않았다. done으로 닫힌 뒤 근거로 준다.');
          if ((op.op === 'pass' || op.op === 'ready') && u.status !== 'done') throw err('evidence_unit', '일 ' + ref + '은 ' + u.status + '로 끝났다. ' + (op.op === 'ready' ? '확인 요청' : '통과') + '의 근거는 done ok로 닫힌 일이다(실패의 근거로는 된다).');
          return { kind: 'unit', ref: u.id, note };
        }
        if (!s) throw err('bad_request', '근거 파일은 세션의 작업 폴더를 알아야 받는다.');
        if (!where) where = this.places(s);
        if (!where.main) throw err('bad_request', '이 세션의 워크스페이스를 몰라 근거 파일을 받을 수 없다.');
        let abs = typeof e === 'object' && e.abs ? String(e.abs) : ref;
        if (!path.isAbsolute(abs)) abs = path.resolve((s.rt && s.rt.cwd) || s.cwd || where.main, abs);
        let f;
        try { [f] = checkRecordFiles([abs], where.roots); } catch (x) { throw err(x.code || 'bad_request', '근거 파일을 받지 않았다: ' + String(x.message).replaceAll('기록 파일', '파일').replaceAll('기록으로', '근거로').replaceAll('기록은', '근거는')); } // 검사는 done --record와 같다
        if (!f.bytes || blankFile(f.src)) throw err('bad_request', '근거 파일이 비었다(빈칸뿐): ' + abs);
        if (inside(f.src, where.main) && !underOtherTree(f.src, where.main)) return { kind: 'file', ref: slash(path.relative(where.main, f.src)), note }; // 주 체크아웃 안(.atrium/records 포함, 다른 작업 트리 밖): 상대 경로
        copies.push({ op: i, k, file: f, crit: String(op.id) });
        return { kind: 'file', ref: 'copy:' + copies.length, note }; // 자리표: 연산이 통과하면 복사본 경로로 바꾼다
      });
      return { ...op, evidence };
    });
    return { ops: out, copies, main: where && where.main };
  }
  // 복사하고 자리표를 실제 경로로 → 새 연산들. 실패하면 던진다(찍지 않는다)
  copy(r, prepared, copies, main) {
    const ops = prepared.map((op) => (op && op.evidence ? { ...op, evidence: op.evidence.map((e) => ({ ...e })) } : op));
    for (const c of copies) {
      const folder = 'lane-' + r.no + '/' + c.crit.replace(/[^\w.-]+/g, '-');
      const same = this.sameCopy(path.join(main, '.atrium', 'records', folder), c.file); // 같은 파일이 이미 있으면 다시 복사하지 않는다
      if (same) { ops[c.op].evidence[c.k].ref = slash(path.relative(main, same)); continue; }
      let rec;
      try { rec = copyRecords([c.file], main, folder, { now: this.now() }); } catch (e) { throw err('record_failed', '근거 파일을 .atrium/records로 복사하지 못해 찍지 않았다: ' + e.message); }
      ops[c.op].evidence[c.k].ref = slash(path.relative(main, path.join(rec.dir, rec.files[0].name)));
      this.event(null, 'lane_evidence_copy', { planId: r.planId, crit: c.crit, bytes: c.file.bytes });
    }
    return ops;
  }

  sameCopy(dir, f) {
    let names = []; try { names = fs.readdirSync(dir); } catch { return null; }
    let src = null;
    for (const n of names) {
      const p = path.join(dir, n);
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (!st.isFile() || st.size !== f.bytes) continue;
      try { src ||= fs.readFileSync(f.src); if (fs.readFileSync(p).equals(src)) return p; } catch {}
    }
    return null;
  }
  // 계약이 바뀌었으면(서명) 열린 합의 카드를 닫는다 → 닫은 카드 ID들(응답이 관리자에게 다시 propose하라고 말한다)
  staleAgree(r0, nr) {
    if (contractSig(r0.doc) === contractSig(nr.doc)) return [];
    return this.closeAgree(nr, 'stale');
  }
  // ---------- 쓴 뒤: 이벤트·소식·카드 ----------
  after(r0, nr, log, results, actor) {
    const agent = !!actor.sessionId;
    for (const x of results || []) {
      if (x && ['pass', 'fail', 'block', 'critCheck'].includes(x.op)) this.event(actor.sessionId, 'lane_crit', { planId: nr.planId, id: x.id, state: x.state, self: !!x.self, evidence: x.evidence || 0 });
      if (x && x.op === 'msDone' && x.forced) this.event(actor.sessionId, 'lane_ms_forced', { planId: nr.planId, code: x.code });
      if (x && x.op === 'ready' && x.changed) this.event(actor.sessionId, 'lane_ready', { planId: nr.planId, id: x.id, evidence: x.evidence || 0, undo: !!x.undo }); // P507
      if (x && x.op === 'agree') this.event(null, 'lane_agreed', { planId: nr.planId, ms: Math.max(0, (x.agreed && x.agreed.at ? x.agreed.at : this.now()) - (r0.createdAt || 0)) });
    }
    // 관리자에게 가는 소식(켠 레인, 1단계 모으기): 남이 한 fail·blocked와, 관리자가 아닌 쪽이 마지막을 찍은 "모두 통과". 사람이 한 것은 commit이 사람 바뀜으로 넘긴다
    if (agent && actor.sessionId !== nr.owner && nr.drive && this.b.laneDrive) {
      const bits = log.filter((l) => (l.op === 'fail' || l.op === 'block' || l.op === 'critAll')).map((l) => ['crit:' + l.op + ':' + l.ref, l.summary]);
      if (bits.length) try { this.b.laneDrive.gatherWork(nr, bits); } catch (e) { this.b.log && this.b.log('lane contract gather error', e && e.stack); }
    }
    const weak = log.filter((l) => l.weak).map((l) => l.weak);
    if (!agent || !weak.length) return null;
    this.event(actor.sessionId, 'lane_weakened', { planId: nr.planId, ops: weak.map((w) => w.what), agreed: !!r0.doc.agreed });
    if (!r0.doc.agreed) return null; // 합의 전: 초안을 쓰는 중(카드 없음)
    return this.weakCard(nr, actor, weak);
  }
  weakCard(r, actor, changes) {
    const d = this.b.decisions; if (!d) return null;
    const st = d.store(); const now = this.now();
    const sid = actor.sessionId;
    const ld = this.b.laneDrive;
    const turnEnd = ld && ld.turnEnd ? ld.turnEnd.get(sid) || 0 : 0;
    const mine = st.openDecisions(LANE_SID).filter((x) => isWeakCard(x) && x.guard.planId === r.planId && x.guard.bySid === sid);
    const last = mine[mine.length - 1];
    const same = !!(last && now - (last.guard.at || 0) < WEAK_BUNDLE_MS && turnEnd <= (last.guard.at || 0)); // 그 세션의 턴이 카드 뒤에 끝나지 않았다 = 같은 턴
    const g = { scope: 'lane', planId: r.planId, no: r.no, name: r.name, why: 'weakened', changes: [...(same ? last.guard.changes || [] : []), ...changes].slice(-WEAK_CHANGES_MAX), open: openWork(r.doc).open, at: same ? last.guard.at : now, by: actor.by, bySid: sid };
    const question = weakCardText(g, this.lang());
    if (same) {
      st.setDecisionQuestion(last.id, question); st.setGuard(last.id, g);
      try { d.changed(); } catch {}
      return { card: last.id, merged: true };
    }
    const card = st.addDecision({ sessionId: LANE_SID, name: '#' + r.no + ' ' + r.name, question, options: [], createdAt: now, kind: 'guard', guard: g });
    this.event(LANE_SID, 'decision_todo', { id: card.id, kind: 'guard', by: 'board', scope: 'lane', planId: r.planId, why: 'weakened' });
    try { d.push({ sessionId: LANE_SID, name: '#' + r.no + ' ' + r.name, workspaceKey: r.wsKey }, card); } catch {}
    try { d.changed(); } catch {}
    return { card: card.id, merged: false };
  }

  // ---------- 합의 ----------
  // 이 레인의 열린 합의 카드(관리자가 바뀌었어도 레인으로 찾는다)
  agreeCards(r) { const d = this.b.decisions; if (!d) return []; return d.store().openDecisions().filter((x) => x.lane && x.lane.planId === r.planId && x.lane.kind === 'agree'); }
  closeAgree(r, via) {
    const d = this.b.decisions; const out = [];
    for (const x of this.agreeCards(r)) if (d.store().endDecision(x.id, { state: 'closed', via, at: this.now() })) { out.push(x.id); this.event(x.sessionId, 'decision_end', { id: x.id, state: 'closed', via }); }
    if (out.length) try { d.changed(); } catch {}
    return out;
  }
  // 관리자가 바뀌면 열린 합의 카드를 닫고 새 관리자에게 다시 propose하라고 알린다
  onOwner(r, nr) {
    const closed = this.closeAgree(nr, 'owner');
    if (closed.length && nr.owner && this.b.queue && this.b.sessions.has(nr.owner)) try { this.b.queue.enqueue(nr.owner, '[Atrium 보드] 레인 #' + nr.no + ' ' + nr.name + '의 관리자가 되었다. 앞 관리자가 남긴 합의 카드(#' + closed.join(', #') + ')는 닫았다. 계약을 확인하고 사람에게 다시 묻으려면 atrium plan propose' + ' --plan ' + nr.no, { origin: { kind: 'board' } }); } catch {}
    return closed;
  }
  // decisions.answer가 끝내기 전에 부른다: 지난 계약의 합의 카드에 "합의"면 카드를 닫고 거절(사람에게 받아들여진 것처럼 보이지 않게)
  checkAgree(card, text) {
    if (!card || !card.lane || card.lane.kind !== 'agree') return;
    const yes = (card.options && card.options[0]) || AGREE;
    if (oneLine(text) !== yes && oneLine(text) !== AGREE) return;
    let r = null; try { r = this.plans.laneById(card.lane.planId); } catch { return; }
    if (!card.lane.sig || card.lane.sig === contractSig(r.doc)) return;
    const d = this.b.decisions;
    if (d.store().endDecision(card.id, { state: 'closed', via: 'stale', at: this.now() })) { this.event(card.sessionId, 'lane_agree_stale', { planId: r.planId, card: card.id }); try { d.changed(); } catch {} }
    throw err('stale_agree', this.lang() === 'ko' ? '이 합의 카드를 만든 뒤 계약이 바뀌어 합의를 적용하지 않았습니다. 카드를 닫았고, 관리자가 바뀐 계약으로 다시 묻습니다.' : 'The contract changed after this card was made, so the agreement was not applied. The card is closed; the manager will ask again with the current contract.');
  }
  propose(s, r, actor) {
    const d = this.b.decisions;
    if (!d) throw err('unavailable', '이 보드에는 결정 카드가 없다.');
    if (!r.owner || !this.b.sessions.has(r.owner)) throw err('no_owner', '레인 ' + this.plans.laneText(r) + '의 관리자 세션이 없거나 닫혀 합의 카드를 둘 곳이 없다. atrium plan owner로 관리자를 정한 뒤 다시 친다.');
    const replaced = this.closeAgree(r, 'replaced');
    const lang = this.lang();
    const { text, clipped } = proposeText(r, lang);
    const card = d.boardCard(r.owner, { question: text, options: AGREE_OPTIONS[lang], lane: { planId: r.planId, kind: 'agree', rev: r.rev, sig: contractSig(r.doc) } });
    const at = this.now(); const manager = this.plans.managerFlag(r, actor);
    const summary = '합의 카드 남김(rev ' + r.rev + ')';
    this.store().addPlanWorkLog(r.planId, r.wsKey, at, r.rev, { op: 'propose', ref: null, summary, by: actor.by, via: actor.via, manager }); // rev 그대로(문서는 그대로), 창의 바뀜 기록은 plan.changed로
    this.event(actor.sessionId, 'lane_propose', { planId: r.planId, card: card.id, rev: r.rev, clipped });
    const v = this.plans.emit(r, { by: actor.by, via: actor.via, at, manager, changes: [{ op: 'propose', ref: null, summary }] });
    return { ok: true, card: card.id, rev: r.rev, clipped, replaced, manager, plan: v };
  }
  // decisions.answer가 부른다: 합의 카드에 "합의"면 doc.agreed를 쓴다(답은 지금 길대로 관리자에게 간다)
  // 카드를 만든 때의 계약(서명)이 지금과 다르면 적용하지 않는다(그 사이 바뀌면 카드는 닫히지만, 닫기 전에 온 답도 막는다)
  agreeByCard(card, text, via) {
    if (!card || !card.lane || card.lane.kind !== 'agree') return null;
    const yes = (card.options && card.options[0]) || AGREE;
    if (oneLine(text) !== yes && oneLine(text) !== AGREE) return null;
    let r = null; try { r = this.plans.laneById(card.lane.planId); } catch { return null; }
    if (card.lane.sig && card.lane.sig !== contractSig(r.doc)) { this.event(card.sessionId, 'lane_agree_stale', { planId: r.planId, card: card.id }); return null; }
    return this.plans.write(r, [{ op: 'agree', rev: card.lane.rev }], { by: 'user', via: via || 'pc', quiet: true });
  }
}
