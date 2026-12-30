// lean-workers 2·3단계: 오래 쓰는 워커(--keep). 판이 done 뒤(착지 뒤에도) 닫지 않고, 새 일 앞에 /clear를 넣어 새 대화로 시작하게 한다.
// Claude Code와 AGY(--keep)에서 동작한다.
// /clear 뒤 Claude Code 대화 ID가 바뀐다: hook의 새 session_id를 판이 따라간다(backend onConvChanged, 잠듦·깨우기·이어 가기 인자).
// AGY /clear 새 대화 ID 추적:
//   - AGY는 hook이 없어(b.hooked(t)가 false) kind === 'agy'는 hook 검사를 건너뛴다.
//   - 전달 확인은 delivery.mjs _markSlash가 AGY 슬래시 명령도 화면 확인 길(d.slash)로 처리한다.
//   - /clear 뒤 새 대화 ID는 상태 줄 보고(usage-report conversation_id), 상태 줄 파일(tmp/statusline/<sid>.json meter.conv),
//     또는 agySessionOf(since: _agyClearAt, exclude: 옛 ID·다른 세션 ID)로 감지해 syncAgyConvId가 harnessPlan.harnessSessionId를 갱신한다.
//   - 함정: /clear 직후에는 새 .db나 상태 줄이 아직 안 쓰였을 수 있으므로 기존 harnessSessionId를 미리 null로 지우지 않는다(그사이 잠들면 no_convo로 거부됨).
//     대신 _agyClearAt만 남기고, 새 UUID가 확인되는 시점에 교체하며 _modelFind/_readPick/_agyNow 캐시를 함께 비운다.
// /clear를 넣지 않는 때(부모 결정): 열린 시도·답을 기다리는 질문·줄 선 --continue 일이 있을 때, 앞 일이 실패했거나 done 없이 끝났을 때(부모에게 알린다),
// prompt --continue(같은 대화로 잇기, 대화가 크면 /compact 한 줄), 띄울 때의 첫 일, Claude Code·AGY가 아닌 종류·SDK 세션.
import fs from 'node:fs';
import path from 'node:path';
import { convoSize, transcriptOf } from './revive.mjs';
import { isSdk } from './sdk-session.mjs';
import { agySessionOf } from './harness.mjs';

const UUID_RE = /^[0-9a-f-]{36}$/i;
const sameDir = (a, b) => !!a && !!b && path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();

export const isKeep = (s) => !!(s && s.worker && s.worker.keep);
export const COMPACT_HINT_TOKENS = 150000; // --continue에 /compact 한 줄을 붙이는 대화 크기(부모 승인 150k)

// 이 일을 넣기 전에 /clear를 넣는가 → null(--keep 아님·첫 일) | { clear: true } | { clear: false, skip, prev? }
//   skip: continue | open_try | ask | continue_queued | prev_failed | prev_no_done | not_claude | sdk
export function keepClearPlan(b, st, unit, t) {
  if (!t || !isKeep(t) || unit.origin === 'child') return null;
  if (unit.meta && unit.meta.continue) return { clear: false, skip: 'continue' };
  const kind = t.kind || 'claude';
  if (kind !== 'claude' && kind !== 'agy') return { clear: false, skip: 'not_claude' };
  // AGY는 hook이 없어(b.hooked(t)가 false) kind === 'agy'는 hook 검사를 건너뛴다.
  if (kind === 'claude' && b.hooked && !b.hooked(t)) return { clear: false, skip: 'not_claude' };
  if (isSdk(t)) return { clear: false, skip: 'sdk' };
  if (st.openTryOf(t.sessionId)) return { clear: false, skip: 'open_try' };
  const sum = b.summary ? b.summary(t) : null;
  if ((sum && (sum.ask || sum.state === 'waiting')) || (t.rt && t.rt.ask)) return { clear: false, skip: 'ask' };
  const queued = st.queuedUnitsOf ? st.queuedUnitsOf(t.sessionId) : [];
  if (queued.some((u) => u.id !== unit.id && u.meta && u.meta.continue)) return { clear: false, skip: 'continue_queued' };
  // 앞 시도 = 이 세션의 마지막 시도(이 일의 시도를 열기 전). 판이 쉼으로 끝낸 시도는 일이 열린 채라 일 상태가 아니라 시도의 결과를 본다
  //   (delivery-fu 2: 그 뒤에 온 done은 앞 일의 늦은 보고가 되므로 대화를 비우면 안 된다)
  const last = st.lastTryOfSession ? st.lastTryOfSession(t.sessionId) : null;
  if (last && last.unitId !== unit.id) {
    if (last.result === 'failed') return { clear: false, skip: 'prev_failed', prev: last.unitId };
    if (last.result == null) return { clear: false, skip: 'prev_no_done', prev: last.unitId };
    return { clear: true };
  }
  // 시도 기록이 없는 저장소(가짜 판): 마지막으로 닫힌 일
  const prev = (st.unitsTo ? st.unitsTo(t.sessionId, 10) : []).filter((u) => u.id !== unit.id && u.status !== 'open').sort((a, c) => (c.closedAt || 0) - (a.closedAt || 0) || c.createdAt - a.createdAt)[0];
  if (prev && prev.status === 'failed') return { clear: false, skip: 'prev_failed', prev: prev.id };
  if (prev && prev.status !== 'done') return { clear: false, skip: 'prev_no_done', prev: prev.id };
  return { clear: true };
}

// AGY 상태 줄 파일(tmp/statusline/<sid>.json)에서 최신 conversation_id(meter.conv)를 읽는다 → lowercase UUID | null
export function statuslineConvOf(b, s) {
  if (!(b && b.cfg && b.cfg.dataDir && s && s.sessionId)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(b.cfg.dataDir, 'tmp', 'statusline', `${s.sessionId}.json`), 'utf8'));
    const conv = j && j.meter && typeof j.meter === 'object' ? j.meter.conv : null;
    return typeof conv === 'string' && UUID_RE.test(conv) ? conv.toLowerCase() : null;
  } catch { return null; }
}

// AGY 세션의 새 대화 ID를 감지해 harnessPlan.harnessSessionId(메모리 + 판 DB)를 갱신한다 → 갱신된 새 ID | null.
// 출처 우선순위: (1) 명시적 candidate(usage-report conversation_id, 원격 포함) → (2) 로컬 상태 줄 파일(meter.conv)
//   → (3) /clear 직후(_agyClearAt) 로컬 agySessionOf 폴백(상태 줄이 없거나 아직 갱신 전일 때).
export function syncAgyConvId(b, s, { by = 'statusline', candidate = null, agySessionOfFn = agySessionOf } = {}) {
  if (!b || !s || s.kind !== 'agy' || !s.harnessPlan) return null;
  const from = s.harnessPlan.harnessSessionId ? String(s.harnessPlan.harnessSessionId).toLowerCase() : null;
  const remote = !!(s.machine || (s.harnessPlan && s.harnessPlan.machine));
  let to = typeof candidate === 'string' && UUID_RE.test(candidate) ? candidate.toLowerCase() : null;
  let source = by;
  if (!to && !remote) {
    const sl = statuslineConvOf(b, s);
    if (sl && sl !== from) { to = sl; source = by === 'sleep' ? 'statusline' : by; }
  }
  if (!to && !remote && s._agyClearAt) {
    const all = b.sessions && b.sessions.values ? [...b.sessions.values()] : [];
    // 같은 폴더의 다른 활성 AGY 세션이 아직 대화 ID를 모르거나 /clear 직후 새 ID를 기다리면 남의 대화를 훔칠 수 있으므로 폴백을 건너뛴다
    const siblingUnknown = all.some((o) => o !== s && o.kind === 'agy' && !o.closedAt && sameDir(o.cwd, s.cwd) && (!(o.harnessPlan && o.harnessPlan.harnessSessionId) || !!o._agyClearAt));
    if (!siblingUnknown) {
      const taken = all.filter((o) => o !== s && o.kind === 'agy' && !o.closedAt).map((o) => (o.harnessPlan || {}).harnessSessionId).filter(Boolean);
      if (from) taken.push(from);
      try {
        const found = agySessionOfFn({ cwd: s.cwd, since: Math.max(0, s._agyClearAt - 2000), exclude: taken, newest: true, ...(b.cfg && b.cfg.agyHome ? { home: b.cfg.agyHome } : {}) });
        if (found && UUID_RE.test(found)) { to = String(found).toLowerCase(); source = 'agy_session_of'; }
      } catch {}
    }
  }
  if (!to || to === from) return null;
  // 다른 활성 AGY 세션이 이미 보유한 대화 ID는 덮어쓰지 않는다
  const liveSessions = b.sessions && b.sessions.values ? [...b.sessions.values()] : [];
  if (liveSessions.some((o) => o !== s && o.kind === 'agy' && !o.closedAt && String(((o.harnessPlan || {}).harnessSessionId) || '').toLowerCase() === to)) return null;

  s.harnessPlan = { ...s.harnessPlan, harnessSessionId: to };
  try { if (b.store && b.store.updateSession) b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); } catch {}
  // 옛 대화 .db를 가리키는 캐시를 모두 비워 modelFileOf·read-view·agy-tasks가 새 대화를 읽게 한다
  s._modelFind = null;
  s._modelSt = null;
  s._readPick = null;
  s._readFind = null;
  s._agyNow = null;
  if (s.rt && s.rt.taskRest) s.rt.taskRest = null;
  if (b.decisions && b.decisions.agyJudgedIdx) b.decisions.agyJudgedIdx.delete(s.sessionId);
  s._agyClearAt = null;
  try {
    if (b.store && b.store.addEvent) {
      if (from) b.store.addEvent(s.sessionId, 'conv_changed', { from, to, by: source });
      else b.store.addEvent(s.sessionId, 'harness_session_learned', { harnessSessionId: to, by: source });
    }
  } catch {}
  return to;
}

// --continue로 잇는 대화의 크기(마지막 모델 답 usage) → 토큰 수 | null
// AGY는 Claude JSONL 대화 기록이 없어 --continue 대화 크기를 상태 줄 계기 파일(tmp/statusline/<sid>.json)의 meter.used 값으로 읽는다.
export function convTokens(b, t) {
  if ((t && t.kind) === 'agy') {
    if (!(b && b.cfg && b.cfg.dataDir && t.sessionId)) return null;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(b.cfg.dataDir, 'tmp', 'statusline', `${t.sessionId}.json`), 'utf8'));
      const used = j && j.meter && typeof j.meter === 'object' ? j.meter.used : undefined;
      return Number.isFinite(used) && used >= 0 ? used : null;
    } catch { return null; }
  }
  try { const tr = transcriptOf(b, t); const z = tr && tr.file ? convoSize(tr.file) : null; return z ? z.tokens : null; } catch { return null; }
}
