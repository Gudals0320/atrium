// atrium ls·watch의 "응답 필요" 줄(P205: atrium.mjs에서 떼어 시험한다). P422: 세션 줄(fmtSession)도 여기로 옮기고 글은 사전(texts/human-cli.mjs)에서 언어별로
// ask: 판의 질문 요약(state.mjs deriveState의 ask). hook이 없는 하네스(AGY 등)는 kind 'screen'(화면에서 읽은 꼬리)이고 도구 이름이 없다
import { makeT } from '../src/texts/index.mjs';
import { TEXTS } from '../src/texts/human-cli.mjs';

const t = makeT(TEXTS, 'human-cli');

export function fmtAsk(a, lang = 'en') {
  if (!a) return '';
  if (a.kind === 'question') return t(lang, 'askQuestion', { qs: (a.questions || []).map((q) => `${q.question} [${q.options.join(' / ')}]${q.multiSelect ? t(lang, 'askMulti') : ''}`).join(' | ') });
  if (a.kind === 'plan') return t(lang, 'askPlan', { plan: String(a.plan || '').slice(0, 120) });
  if (a.kind === 'unknown_dialog') return t(lang, 'askUnknownDialog');
  // 화면 꼬리의 어느 줄이 질문인지는 하네스마다 달라 고르지 않는다
  if (a.kind === 'screen') return t(lang, 'askScreen');
  const ch = a.choices ? t(lang, 'askChoices', { list: a.choices.map((c) => `${c.n}.${c.label}`).join(' | ') }) : '';
  const what = a.summary || a.tool || '';
  if (!what && !a.question && !ch) return t(lang, 'askPermissionBare');
  return t(lang, 'askPermission', { what, question: a.question, ch });
}

export const ago = (t0) => (t0 ? `${((Date.now() - t0) / 1000).toFixed(1)}s` : '-');

// P66: 판의 이름을 바꾼 세션은 에이전트 주소를 함께 보인다
const nameCol = (s, lang) => (s.label && s.address && s.address !== s.name ? t(lang, 'nameAddr', { name: s.name, address: s.address }) : s.name).padEnd(8);
// atrium ls·inbox·watch의 세션 한 줄(+ 까닭 줄)
export function fmtSession(s, lang = 'en') {
  const st = s.state + (s.estimate ? '?' : '');
  if (s.kind === 'shell') {
    const sh = s.shell || {};
    const run = sh.atPrompt === false ? t(lang, 'shRunning', { cmd: sh.command || '?', procs: sh.procs && sh.procs.length ? sh.procs.join(', ') : null }) : t(lang, 'shPrompt');
    return `${nameCol(s, lang)} ${st.padEnd(13)} ${s.paneId || ''} ${t(lang, 'shellTag', { adopted: s.origin === 'adopted' })} ${run}${s.elsewhere ? t(lang, 'elsewhereShort', { root: s.elsewhere.root }) : ''}`;
  }
  const marks = [s.unseen && t(lang, 'markDone'), s.quiet && t(lang, 'markQuiet'), s.delivering && t(lang, 'markDelivering', { n: s.delivering }), s.interruptedTurn && t(lang, 'markInterrupted')].filter(Boolean).join(',');
  const who = [s.kind && s.kind !== 'claude' && s.kind, s.origin === 'adopted' && t(lang, 'whoAdopted'), s.git && s.git.isWorktree && t(lang, 'whoWorktree', { branch: s.git.branch })].filter(Boolean).join(',');
  let line = `${nameCol(s, lang)} ${st.padEnd(11)} term=${String(s.termStatus).padEnd(8)} ${s.paneId || ''} ${who ? `(${who}) ` : ''}${marks ? `[${marks}]` : ''}`;
  if (s.state === 'waiting') line += t(lang, 'lineWaiting', { ask: fmtAsk(s.ask, lang), ago: ago(s.ask && s.ask.since) });
  if (s.state === 'trust_wait') line += t(lang, 'lineTrust', { predicted: s.trust.predictedDialog, seen: s.trust.seenOnScreen });
  if (s.state === 'error') line += t(lang, 'lineError', { error: JSON.stringify(s.error) });
  if (s.state === 'exited') line += t(lang, 'lineExited', { kind: s.exit && s.exit.kind, reason: s.exit && s.exit.reason, declined: s.exit && s.exit.kind === 'trust_declined' });
  if (s.lastAnswer && (s.state === 'ready' || s.state === 'error')) line += t(lang, 'lineLastAnswer', { text: s.lastAnswer.replace(/\s+/g, ' ').slice(0, 100) });
  if (s.elsewhere) line += t(lang, 'lineElsewhere', { repo: s.elsewhere.repo, root: s.elsewhere.root });
  return line;
}
