// 휴대폰의 세션 줄·카드 얼굴(홈, 세션 목록)이 쓰는 사실. 순수 함수(단위 시험 app/test/session-face-lib.test.mjs)
import { tierOf } from './overview.js';
import { kindOf } from './kinds.js';
import { STATE_LABEL, shellProgram, shellStateText } from './labels.js';
import { metaOf as schedMeta } from './schedules.js';

export const ST = { turn: 'needs', alert: 'error', work: 'working', review: 'done', rest: 'ready', sleep: 'sleeping', done: 'exited' };

// 등급(lib/overview.js tierOf). 명령이 도는 셸은 일함
export function faceTier(s) {
  if (s.kind === 'shell' && s.shell && s.shell.atPrompt === false && !s.shell.program && s.state !== 'exited' && s.state !== 'sleeping' && s.state !== 'error') return 'work';
  return tierOf(s);
}
// /model이 보인 이름(Sonnet 5.5)과 다음 답의 ID(claude-sonnet-5-5)가 같은 글로 보이게 소문자로
export function modelText(model, effort) {
  let m = String(model || '').trim().toLowerCase().replace(/^claude-/, '').replace(/\[.*\]$/, '');
  m = m.replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1');
  return [m, effort].filter(Boolean).join('·') || null;
}
export function ageText(ms, t) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.floor(ms / 60000);
  if (m < 1) return t('face.ageNow');
  if (m < 60) return t('face.ageM', { n: m });
  const h = Math.floor(m / 60);
  if (h < 48) return t('face.ageH', { n: h });
  return t('face.ageD', { n: Math.floor(h / 24) });
}
const LINE = { work: 'now', turn: 'ask', alert: 'fail', review: 'did' };
// s: 휴대폰 줄을 판 요약 모양으로 바꾼 것(lib/phone-row.js liveFromRow)
export function faceFacts(s, tier, t, now) {
  const k = kindOf(s.flavor || s.kind || 'claude'), shell = k.id === 'shell';
  const busy = !!(s.shell && s.shell.atPrompt === false && (s.shell.command || (s.shell.procs || []).length));
  const stateText = tier === 'review' ? t('doneMark.tag') : shell && s.state !== 'exited' && s.state !== 'sleeping' ? (shellProgram(s) ? shellStateText(s) : busy ? STATE_LABEL.shell_running : STATE_LABEL.shell_idle) : STATE_LABEL[s.state] || s.state || '';
  const turnAt = s.state === 'working' && s.turn && s.turn.startedAt, activeAt = s.lastActivityAt;
  const age = tier === 'work' && turnAt ? ageText(now - turnAt, t) : activeAt ? ageText(now - activeAt, t) : null;
  return { k, shell, harness: k.label, stateText, age, model: shell || !s.model ? null : modelText(s.model, s.effort), api: s.billing === 'api', sdk: s.billing === 'sdk', schedAt: schedMeta(s.sched, now, t), schedRep: !!(s.sched && s.sched.repeat), lineKind: LINE[tier] || 'last' };
}
