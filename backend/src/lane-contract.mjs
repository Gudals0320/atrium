// P503: 레인 기준의 판 쪽(레인 개편 M2.2). 문서 칸과 순수 연산은 plan.mjs, 여기는 저장소가 필요한 것만.
// P509: 계약 덩이(약해진 계약 카드·합의 카드)를 걷어 근거 고르기, 쓰기 때의 레인 정보, 쓴 뒤 이벤트·관리자 소식만 남았다(파일 이름은 그대로).
// - 근거(pass·fail·block·ready의 --evidence): 판에 있는 일 ID면 일, 아니면 파일. 일은 이 레인에 이어진(P500 unit_lanes) 끝난 일(done·failed)이어야 한다.
//   파일은 done --record와 같은 검사(records.mjs checkRecordFiles: 그 세션의 작업 폴더·제 워크트리·워크스페이스 뿌리·주 체크아웃과 OS 임시 폴더 안의 보통 파일, .git·.ssh 밖, 비밀 꼴 이름 거절, 크기)를 거친다.
//   주 체크아웃 안(.atrium/records 포함)의 파일은 주 체크아웃 기준 상대 경로로 남긴다. 그 밖(워커 워크트리 등)의 파일은 찍을 때 주 체크아웃의
//   .atrium/records/lane-<번호>/<기준 ID>/로 복사하고 그 복사본을 남긴다(착지 뒤 판이 워크트리를 치워도 남게). 복사가 실패하면 찍지 않는다.
//   연산을 먼저 한 번 돌려 규칙(만든 쪽·근거 수 등)에 걸리지 않을 때만 복사한다(거절된 pass가 파일을 남기지 않게).
// - 레인 정보(ctx.lane): 관리자, 이 레인의 일을 맡았던 세션 ID(makers, 레인 단위: 리드 결정 — 마일스톤 단위는 지우기·옮기기·코드 바꾸기·가져오기로 두 번 뚫렸다),
//   마일스톤에 이어진 일이 있나(linked, 스스로 확인 판정), 이 레인에 이어진 일인가(unitLinked). 쓰기 때만 읽는다(보기 길은 읽지 않는다).
// - 쓴 뒤(after): 이벤트 lane_crit·lane_ms_forced·lane_ready, 켠 레인의 관리자에게 남이 한 fail·blocked와 남이 마지막을 찍은 "모두 통과"(lane-drive gatherWork).
import fs from 'node:fs';
import path from 'node:path';
import { findMs } from './plan.mjs';
import { checkRecordFiles, copyRecords, inside, mainCheckoutOf, tempRoot } from './records.mjs';
import { sessionLangOf } from './lang.mjs';
import { t as tl } from './texts/lane.mjs'; // P513: 근거 오류는 부른 세션의 언어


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
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const slash = (p) => String(p).split(path.sep).join('/');
const EV_OPS = new Set(['pass', 'fail', 'block', 'ready']); // P507: 확인 요청의 근거(사람이 볼 그림)도 pass와 같은 길

export class LaneContract {
  // b: 백엔드(store, sessions, branch, laneDrive, features, log). plans: Plans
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
    return { roots: [s.cwd, s.rt && s.rt.cwd, s.rt && s.rt.home && s.rt.home.path].filter(Boolean), temp: tempRoot(this.b), main: root ? mainCheckoutOf(root) : null };
  }
  // 에이전트의 연산들 → { ops(근거를 고른 꼴로), copies: [{ op: 번호, k: 근거 번호, file, crit }] }. 받은 kind는 믿지 않고 늘 다시 가린다
  prepare(r, ops, actor) {
    const s = actor.sessionId ? this.b.sessions.get(actor.sessionId) : null;
    const lang = s ? sessionLangOf(s, this.lang()) : this.lang(); // P513
    const copies = [];
    let where = null;
    const out = ops.map((op, i) => {
      if (!op || !EV_OPS.has(op.op) || op.evidence == null) return op;
      const raw = (Array.isArray(op.evidence) ? op.evidence : [op.evidence]).filter((e) => e != null && e !== '');
      const evidence = raw.map((e, k) => {
        const ref = oneLine(typeof e === 'object' ? e.ref : e);
        const note = typeof e === 'object' && e.note ? e.note : null;
        if (!ref) throw err('bad_request', tl(lang, 'evEmpty'));
        const u = this.store().getUnit ? this.store().getUnit(ref) : null;
        if (u) {
          const linked = (this.store().unitLanes(u.id) || []).some((l) => l.planId === r.planId);
          if (!linked) throw err('evidence_unit', tl(lang, 'evNotLinked', { ref }));
          if (u.status === 'open') throw err('evidence_unit', tl(lang, 'evOpen', { ref }));
          if ((op.op === 'pass' || op.op === 'ready') && u.status !== 'done') throw err('evidence_unit', tl(lang, 'evEnded', { ref, status: u.status, ready: op.op === 'ready' }));
          return { kind: 'unit', ref: u.id, note };
        }
        if (!s) throw err('bad_request', tl(lang, 'evNoCwd'));
        if (!where) where = this.places(s);
        if (!where.main) throw err('bad_request', tl(lang, 'evNoWs'));
        let abs = typeof e === 'object' && e.abs ? String(e.abs) : ref;
        if (!path.isAbsolute(abs)) abs = path.resolve((s.rt && s.rt.cwd) || s.cwd || where.main, abs);
        let f;
        try { [f] = checkRecordFiles([abs], where.roots, { lang, temp: where.temp || null }); } catch (x) { throw err(x.code || 'bad_request', tl(lang, 'evBadFile', { msg: String(x.message) })); } // 검사는 done --record와 같다. P513: records 글 그대로, ko만 낱말 바꿔치기(사전)
        if (!f.bytes || blankFile(f.src)) throw err('bad_request', tl(lang, 'evBlank', { path: abs }));
        if (inside(f.src, where.main) && !underOtherTree(f.src, where.main)) return { kind: 'file', ref: slash(path.relative(where.main, f.src)), note }; // 주 체크아웃 안(.atrium/records 포함, 다른 작업 트리 밖): 상대 경로
        copies.push({ op: i, k, file: f, crit: String(op.id) });
        return { kind: 'file', ref: 'copy:' + copies.length, note }; // 자리표: 연산이 통과하면 복사본 경로로 바꾼다
      });
      return { ...op, evidence };
    });
    return { ops: out, copies, main: where && where.main, lang };
  }
  // 복사하고 자리표를 실제 경로로 → 새 연산들. 실패하면 던진다(찍지 않는다)
  copy(r, prepared, copies, main, lang = 'ko') {
    const ops = prepared.map((op) => (op && op.evidence ? { ...op, evidence: op.evidence.map((e) => ({ ...e })) } : op));
    for (const c of copies) {
      const folder = 'lane-' + r.no + '/' + c.crit.replace(/[^\w.-]+/g, '-');
      const same = this.sameCopy(path.join(main, '.atrium', 'records', folder), c.file); // 같은 파일이 이미 있으면 다시 복사하지 않는다
      if (same) { ops[c.op].evidence[c.k].ref = slash(path.relative(main, same)); continue; }
      let rec;
      try { rec = copyRecords([c.file], main, folder, { now: this.now() }); } catch (e) { throw err('record_failed', tl(lang, 'evCopy', { error: e.message })); }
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
  // ---------- 쓴 뒤: 이벤트·소식 ----------
  after(nr, log, results, actor) {
    const agent = !!actor.sessionId;
    for (const x of results || []) {
      if (x && ['pass', 'fail', 'block', 'critCheck'].includes(x.op)) this.event(actor.sessionId, 'lane_crit', { planId: nr.planId, id: x.id, state: x.state, self: !!x.self, evidence: x.evidence || 0 });
      if (x && x.op === 'msDone' && x.forced) this.event(actor.sessionId, 'lane_ms_forced', { planId: nr.planId, code: x.code });
      if (x && x.op === 'ready' && x.changed) this.event(actor.sessionId, 'lane_ready', { planId: nr.planId, id: x.id, evidence: x.evidence || 0, undo: !!x.undo }); // P507
    }
    // 관리자에게 가는 소식(켠 레인, 1단계 모으기): 남이 한 fail·blocked와, 관리자가 아닌 쪽이 마지막을 찍은 "모두 통과". 사람이 한 것은 commit이 사람 바뀜으로 넘긴다
    if (agent && actor.sessionId !== nr.owner && nr.drive && this.b.laneDrive) {
      const bits = log.filter((l) => (l.op === 'fail' || l.op === 'block' || l.op === 'critAll')).map((l) => ['crit:' + l.op + ':' + l.ref, l.summary]);
      if (bits.length) try { this.b.laneDrive.gatherWork(nr, bits); } catch (e) { this.b.log && this.b.log('lane contract gather error', e && e.stack); }
    }
  }
}
