// lean-workers 2·3단계: 오래 쓰는 워커(--keep). 판이 done 뒤(착지 뒤에도) 닫지 않고, 새 일 앞에 /clear를 넣어 새 대화로 시작하게 한다.
// Claude Code와 AGY(--keep)에서 동작한다.
// /clear 뒤 Claude Code 대화 ID가 바뀐다: hook의 새 session_id를 판이 따라간다(backend onConvChanged, 잠듦·깨우기·이어 가기 인자).
// AGY /clear 주의점(두 가지 함정):
//   - AGY는 hook이 없어(b.hooked(t)가 false) kind === 'agy'는 hook 검사를 건너뛴다.
//   - 함정 1 (전달 확인): delivery.mjs _markSlash는 현재 Claude Code만 슬래시 화면 확인 길(d.slash)로 보내므로, AGY /clear가 working 상태를 내지 않고 끝나면 전달 확인·재전송 경로와 맞물릴 수 있다.
//   - 함정 2 (새 대화 ID 추적): AGY는 Claude Code의 SessionEnd/UserPromptSubmit hook이 없어 /clear 뒤 새 대화 ID로 harnessPlan.harnessSessionId가 자동 갱신되지 않는다(상태 줄 tmp/statusline/<sid>.json의 meter.conv만 최신). 잠듦·깨우기·이어 가기 때 옛 대화 ID를 붙잡지 않도록 주의해야 한다.
// /clear를 넣지 않는 때(부모 결정): 열린 시도·답을 기다리는 질문·줄 선 --continue 일이 있을 때, 앞 일이 실패했거나 done 없이 끝났을 때(부모에게 알린다),
// prompt --continue(같은 대화로 잇기, 대화가 크면 /compact 한 줄), 띄울 때의 첫 일, Claude Code·AGY가 아닌 종류·SDK 세션.
import fs from 'node:fs';
import path from 'node:path';
import { convoSize, transcriptOf } from './revive.mjs';
import { isSdk } from './sdk-session.mjs';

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
  // 단, delivery.mjs _markSlash의 전달 확인(함정 1)과 /clear 뒤 새 대화 ID 추적(함정 2)에 주의한다.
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
