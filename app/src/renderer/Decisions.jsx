// P284: 결정 카드의 창 쪽(판 쪽 backend/src/decisions.mjs). 에이전트가 사람에게 글로 물은 질문(atrium ask)을 "내 차례" 줄과 따로 모아 보인다.
// - PC: 위 왼쪽 알약(DecisionPill, 응답 필요와 따로 센다. P294에서 오른쪽에서 옮김). 누르면 오래 기다린 것부터 목록: 세션 이름(누르면 그 세션으로), 질문, 맥락,
//   기다린 시간, 보기 단추, 한 줄 답 칸, 무시. 보기나 답을 보내면 판이 그 세션에 "[결정] <질문> → <답>"을 대기열로 넣고, 무시는 아무것도 보내지 않는다.
// - 세션 카드(캔버스 노드 머리)와 세션 맵 카드에 작은 표식(DecisionMark).
// - P286: 판이 마지막 답에서 만든 자동 카드는 줄과 표식에 작게 "자동"을 단다. 한 세션의 열린 카드가 여럿이면 답을 모아 두었다가 모두 끝나면 판이 한 글로 보내고,
//   목록은 그 세션의 첫 카드 위에 모은 답 수와 "지금 보내기"를 보인다.
// - 휴대폰: 세션 맵 위 알약 줄(PhoneDecisionPill). 누르면 같은 목록을 아래 시트로. 세션 이름을 누르면 그 세션 화면.
// - P292: 사용자 몫. 카드마다 작은 종류 표를 단다. P305: 알약 이름은 "할 일 n"(en "To do n"), 종류는 결정·실행·확인·나중에(en Decide·Action·Check·Later).
//   할 일: 명령(고정폭, 명령마다 복사 단추) + 했음·미루기·무시. 확인: 됐다/안 됐다 + 한 줄 메모·미루기·무시. 결정: 지금 그대로 + 미루기.
//   할 일 카드 합치기(2026-12-10): 결정·실행·확인은 꼬리표 "결정" 하나와 한 몸통(AnswerBody: 보기 단추 + 늘 자유 답 칸, 확인 메모 칸은 걷음)이다.
//   미루기는 1시간·내일 아침·날짜 고르기. 미룬 카드와 나중에 카드는 목록 끝 "나중 n"(접힘, 때·조건 보임)에 있고 꺼내기·무시.
//   알약·표식의 수는 지금 목록(나중 줄 뺌)만 센다(종류 구별 없이).
// - P295: 보내는 때. 답하면 세션에 무언가 가는 카드(결정·확인·--tell 할 일)의 머리에 작은 표시 "바로 감" | "다음 메시지와"(누르면 바뀜, 답할 때 판에 넘김).
//   아직 가지 않은 답은 "@이름: 곧 보낼 답 n(또는 이번 턴이 끝나면·다음 메시지와) · 지금 보내기" 줄로, 그 세션의 카드가 없어도 목록 맨 위에 보인다.
//   세션 카드·맵 카드 표식 옆에 "실어 보낼 답 n"(RideMark).
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { GuardBody } from './Guard.jsx'; // P341: 폭주 카드
import { isPcCard, isLaneCard, laneCardView } from './lib/guard.js'; // P392: PC 전체 CPU 100% 판 카드, P502: 목표 레인 카드
import { useStore, getState, setMissionOpen, toast, openPlanBoard, answerDecision, ignoreDecision, flushDecisions, doneDecision, checkDecision, snoozeDecision, raiseDecision, reopenDecision, undoDecision, wsName, clearTodoFocus } from './store.js';
import { useT, errText } from './lib/i18n.js';
import { ago } from './lib/labels.js';
import { usePlanCards, PlanCardRow, PlanMoreLine } from './Plan.jsx'; // P306: 목표 레인의 가상 "실행" 카드
import { planCountFor, planCards } from './lib/plans.js';
import { goSession } from './lib/go-session.js'; // P328: 세션 맵에서 누르면 맵을 닫고 한 번에
import { answerReady, allAuto, activeCards, laterCards, choicesOf, kindClass, snoozeTimes, pickedTime, pickDefault, whenText, sendsAnswer, goesOf, flipTiming, heldLine, heldToast, heldTotal, kindWord, heldGroups, heldWhat, shapeKey, cardPlace } from './lib/decisions.js';
import { useShapeGuard } from './lib/use-shape-guard.js'; // P439: 목록 모양이 바뀐 직후의 누름 보호
import { JumpBtn, ConvoJumpSheet, usePcSession, TODO_CLOSE } from './ConvoJump.jsx'; // u480f98: 대화에서 보기
import { copyText } from './lib/copy-text.js'; // P292: 휴대폰 할 일 카드도 같이 쓴다

function useNow(ms = 15000) { const [n, set] = useState(Date.now()); useEffect(() => { const id = setInterval(() => set(Date.now()), ms); return () => clearInterval(id); }, [ms]); return n; }
const nameOf = (d) => { if (isLaneCard(d)) { const v = laneCardView(d); return `#${v.no} ${v.name}`; } const s = getState().sessions.get(d.sessionId); return (s && s.name) || d.name || '?'; }; // P502: 레인 카드는 세션 '@lane'이 아니라 레인 이름
const stop = (e) => e.stopPropagation();
// P292: 알림. PC는 판의 알림 줄(긴 글), 휴대폰 시트는 시트 머리 아래 한 줄(짧은 글, 새 것이 옛 것을 바꾼다. 누르는 카드를 가리지 않게)
const SayCtx = createContext((long, short, level) => toast(long, level));
// P438: 세션 맵 미니 창(MapTodo)이 주는 { touch, end }(카드를 누른 뒤 판의 답을 기다리는 동안 창을 연 채로). P439: 자리표는 걷었다
export const GoneCtx = createContext(null);
const useSay = () => useContext(SayCtx);
function useSheetNote() {
  const [note, setNote] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (long, short, level) => { clearTimeout(timer.current); setNote({ text: short || long, level: level || 'info', id: Date.now() }); timer.current = setTimeout(() => setNote(null), level === 'error' ? 4000 : 2200); };
  return [note, say];
}


// P286: 한 세션의 모은 답 줄. P439: 목록 맨 위에 세션마다 하나(붙잡힌 답 줄). 답한 카드는 칸째 사라지고 아직 세션에 가지 않은 답이 여기 [되돌리기][지금 보내기]로 보인다.
//   g = lib/decisions.js heldGroups의 한 세션 { sessionId, n, riding, cards }. 답 하나면 한 줄에 두 단추, 여럿이면 머리에 지금 보내기·답마다 되돌리기.
//   판이 카드를 알려 주지 않으면(옛 판) 지금 보내기만. 보내는 동안 두 단추를 잠가 한 번만 넣는다(decision.flush). 되돌리기는 decision.undo(카드는 판의 바뀜으로 돌아온다)
export function HeldBlock({ g, t }) {
  const say = useSay();
  const [sending, setSending] = useState(false);
  const [undoing, setUndoing] = useState(() => new Set());
  const name = nameOf({ sessionId: g.sessionId });
  const send = async () => {
    if (sending) return;
    setSending(true);
    try { await flushDecisions(g.sessionId); say(t('autoDecisions.flushed', { name, n: g.n }), t('userTasks.s.flushed', { n: g.n })); }
    catch (e) { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); setSending(false); }
  };
  const undo = async (x) => {
    if (sending || undoing.has(x.id)) return;
    setUndoing((s) => new Set([...s, x.id]));
    try { await undoDecision(x.id); say(t('p429.undone', { name }), t('p429.undoneShort')); }
    catch (e) { setUndoing((s) => { const n = new Set(s); n.delete(x.id); return n; }); say(t('p429.undoFail', { error: errText(e) }), t('p429.undoFail', { error: errText(e) }), 'error'); }
  };
  const lock = sending;
  const [lineKey, titleKey] = heldLine(g.when); // card-replies: 곧 · 이번 턴 뒤 · 다음 메시지와
  const state = sending ? t('p438.sending') : t(lineKey, { n: g.n });
  const sendBtn = <button type="button" className="mt-btn small primary" data-action="decision-flush" title={t('p438.sendTitle')} disabled={lock} onClick={send}>{t('autoDecisions.sendNow')}</button>;
  const undoBtn = (x) => <button type="button" className="mt-btn small" data-action="decision-undo" data-id={x.id} title={t('p429.undoTitle')} disabled={lock || undoing.has(x.id)} onClick={() => undo(x)}>{undoing.has(x.id) ? t('p429.undoing') : t('p429.undo')}</button>;
  const one = g.cards.length === 1 && g.n === 1;
  return (
    <div className={`mt-dc-held${g.riding ? ' riding' : ''}`} data-role="decision-held" data-session={g.sessionId} data-count={g.n} data-riding={g.riding ? '1' : undefined} data-when={g.when || undefined} data-state={sending ? 'sending' : undefined}>
      <div className="mt-dc-held-head" title={t(titleKey)}>
        <b className="mt-dc-held-name">@{name}</b><span className="mt-dc-held-state" data-role="decision-held-state">{state}</span>
        {one ? null : sendBtn}
      </div>
      {g.cards.map((x) => (
        <div key={x.id} className={`mt-dc-held-row k-${x.kind}`} data-role="decision-held-card" data-id={x.id} data-act={x.act}>
          <span className="mt-dc-held-what" data-role="decision-held-what">{heldWhat(x, t)}</span>
          <span className="mt-dc-held-q" title={x.question}>{x.question}</span>
          <span className="mt-dc-held-btns">{undoBtn(x)}{one ? sendBtn : null}</span>
        </div>
      ))}
    </div>
  );
}

// P292: 카드 머리(세션 이름, 워크스페이스, 종류 표, 자동 표, 기다린 시간). uc3d492: 남은 워크트리 카드('@worktrees')와 루프가 없어졌다는 카드('@loops')는 판 세션이 아니라 가기 단추 없이 이름만
function CardHead({ d, onGo, now, t, timing = null, onTiming = null }) {
  const name = nameOf(d);
  return (
    <div className="mt-dc-line">
      {isLaneCard(d) ? <span className="mt-dc-name mt-dc-pc" data-role="decision-lane">{t('planWork.laneName', laneCardView(d))}</span> /* P502: 레인 카드는 세션이 아니라 가기 단추가 없다 */
        : isPcCard(d) ? <span className="mt-dc-name mt-dc-pc" data-role="decision-pc" title={t('p392.pcTitle')}>{t('p392.pc')}</span> /* P392: 판 세션이 아니라 가기 단추가 없다 */
        : d.sessionId === '@worktrees' || d.sessionId === '@loops' ? <span className="mt-dc-name mt-dc-pc" data-role={d.sessionId === '@loops' ? 'decision-loops' : 'decision-wt'}>{d.name}</span>        : <button type="button" className="mt-dc-name" data-action="decision-go" title={t('decisions.goTitle', { name })} onClick={() => onGo(d.sessionId)}>@{name}</button>}
      {d.workspaceKey ? <span className="mt-chip-ws">{wsName(d.workspaceKey)}</span> : null}
      <span className={`mt-ut-kind k-${kindClass(d.kind)}${isLaneCard(d) ? ' lane' : ''}`} data-role="decision-kind" data-kind={d.kind}>{t(isLaneCard(d) ? 'planWork.laneKind' : isPcCard(d) ? 'p392.kind' : kindWord(d.kind))}</span>{/* P392: PC 카드는 폭주가 아니다. P502: 레인 카드도 */}
      {d.auto ? <span className="mt-dc-auto" data-role="decision-auto" title={t('autoDecisions.tagTitle')}>{t('autoDecisions.tag')}</span> : null}
      {d.tell ? <span className="mt-ut-tell" data-role="decision-tell" title={t('userTasks.tellTitle')}>{t('userTasks.tell')}</span> : null}
      {onTiming && sendsAnswer(d) ? <TimingTag d={d} timing={timing} onTiming={onTiming} t={t} /> : null}
      <span className="mt-dc-time" title={t('decisions.waited')}>{ago(d.createdAt, now)}</span>
      <JumpBtn d={d} />
    </div>
  );
}
// u480f98: 대화에서 보기 패널 아래의 카드 몸통(같은 DecisionRow). 열린 카드 | null
export const usePcCard = (id) => useStore((st) => st.decisions.find((d) => Number(d.id) === Number(id)) || null);
export function JumpCardPc({ d }) {
  const t = useT();
  const go = (id) => { document.dispatchEvent(new CustomEvent(TODO_CLOSE)); goSession(id, { st: getState(), closeMap: () => setMissionOpen(false) }); };
  return <DecisionRow d={d} onGo={go} now={Date.now()} t={t} />;
}

// P295·card-replies: 답이 언제 가나(바로 감 | 이번 턴 뒤). 누르면 다음 메시지와로 바꾸고, 다시 누르면 판에 맡긴다. 사람이 바꾼 값은 답할 때 넘긴다
function TimingTag({ d, timing, onTiming, t }) {
  const v = goesOf(d, timing);
  return <button type="button" className={`mt-dc-timing ${v}${timing ? ' picked' : ''}`} data-action="decision-timing" data-timing={v} title={t(`riding.${v}Title`)} onClick={(e) => { e.stopPropagation(); onTiming(flipTiming(d, timing)); }}>{t(`riding.${v}`)}</button>;
}

// P292: 명령(고정폭, 명령마다 복사)
function Cmds({ d, t }) {
  const say = useSay();
  const [done, setDone] = useState(null);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!d.cmds.length) return null;
  const copy = async (c, i) => {
    const ok = await copyText(c);
    setDone(ok ? i : null); clearTimeout(timer.current); timer.current = setTimeout(() => setDone(null), 1500);
    say(ok ? t('userTasks.copied') : t('userTasks.copyFail'), ok ? t('userTasks.s.copied') : t('userTasks.copyFail'), ok ? undefined : 'error');
  };
  return (
    <div className="mt-ut-cmds" data-role="todo-cmds">
      {d.cmds.map((c, i) => (
        <div key={i} className="mt-ut-cmd" data-role="todo-cmd">
          <code className="mono">{c}</code>
          <button type="button" className={`mt-btn small mt-ut-copy${done === i ? ' ok' : ''}`} data-action="todo-copy" data-cmd={c} onClick={() => copy(c, i)}>{done === i ? t('userTasks.copiedShort') : t('userTasks.copy')}</button>
        </div>
      ))}
    </div>
  );
}

// P292: 미루기(1시간·내일 아침·날짜 고르기)
function Snooze({ d, t, busy, setBusy }) {
  const say = useSay();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(null);
  const name = nameOf(d);
  const go = async (until) => {
    if (!until) return;
    setBusy(true);
    try { await snoozeDecision(d.id, until); say(t('userTasks.snoozed', { name, when: whenText(until) }), t('userTasks.s.snoozed', { when: whenText(until) })); }
    catch (e) { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); setBusy(false); }
  };
  if (!open) return <button type="button" className="mt-btn small ghost" data-action="snooze" disabled={busy} title={t('userTasks.snoozeTitle')} onClick={() => setOpen(true)}>{t('userTasks.snooze')}</button>;
  const tm = snoozeTimes();
  return (
    <div className="mt-ut-snooze" data-role="snooze-menu">
      <button type="button" className="mt-btn small" data-action="snooze-hour" disabled={busy} onClick={() => go(tm.hour)}>{t('userTasks.snoozeHour')}</button>
      <button type="button" className="mt-btn small" data-action="snooze-morning" disabled={busy} onClick={() => go(tm.morning)}>{t('userTasks.snoozeMorning')}</button>
      {pick == null
        ? <button type="button" className="mt-btn small" data-action="snooze-pick" disabled={busy} onClick={() => setPick(pickDefault())}>{t('userTasks.snoozePick')}</button>
        : <>
            <input type="datetime-local" className="mt-dc-input mt-ut-when" data-field="snooze-when" value={pick} onChange={(e) => setPick(e.target.value)} onKeyDown={stop} />
            <button type="button" className="mt-btn small primary" data-action="snooze-set" disabled={busy || !pickedTime(pick)} onClick={() => go(pickedTime(pick))}>{t('userTasks.snoozeSet')}</button>
          </>}
      <button type="button" className="mt-btn small ghost" data-action="snooze-cancel" onClick={() => { setOpen(false); setPick(null); }}>×</button>
    </div>
  );
}

function IgnoreBtn({ d, t, busy, setBusy, onEnd = null }) {
  const say = useSay();
  const name = nameOf(d);
  const ignore = async () => {
    setBusy(true);
    try { await ignoreDecision(d.id); if (onEnd) onEnd({ act: 'ignore', undo: false, sends: false }); say(isLaneCard(d) ? t('planWork.laneIgnored', laneCardView(d)) : t('decisions.ignored', { name }), t('userTasks.s.ignored')); } // P502: 레인 카드는 "@" 없이 레인 이름
    catch (e) { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); setBusy(false); }
  };
  return <button type="button" className="mt-btn small ghost" data-action="decision-ignore" title={t('decisions.ignoreTitle')} disabled={busy} onClick={ignore}>{t('decisions.ignore')}</button>;
}

// 할 일 카드 합치기(2026-12-10 사람: "결정·확인·실행 세 종류를 그냥 하나로", "추천안·결정 등 제안처럼 보이는 것은 단추로, 기본으로 사람의 자율 응답을 늘"):
//   결정·실행·확인 카드는 한 몸통이다. 보기 단추들(lib/decisions.js choicesOf: 결정은 카드 보기, 확인은 됐다·안 됐다, 실행은 했음) + 늘 보이는 자유 답 칸 + 미루기·무시.
//   어느 보기도 primary로 앞세우지 않는다(추천 보기는 작은 "추천" 표식만). 자유 답은 종류와 상관없이 decision.answer로 세션에 "[결정] <질문> → <답>"이 된다.
//   보기 단추와 글이 아무리 길어도 목록 폭을 넘지 않는다(줄바꿈, styles.css .mt-dc-opt).
function AnswerBody({ d, t, busy, setBusy, timing = null, onEnd = null }) {
  const say = useSay();
  const [text, setText] = useState('');
  const name = nameOf(d);
  const fail = (e) => { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); setBusy(false); };
  const sentSay = (r, long, short) => say(r && r.held ? t(heldToast(r.when), { name, n: r.waiting || 1 }) : long, r && r.held ? t('userTasks.s.held', { n: r.waiting || 1 }) : short);
  const answer = async (value) => {
    if (busy || !answerReady(value)) return;
    setBusy(true);
    try { const r = await answerDecision(d.id, value.trim(), timing); if (onEnd) onEnd({ act: 'answer', answer: value.trim(), undo: !!(r && r.undo), sends: true }); sentSay(r, t('decisions.sent', { name }), t('userTasks.s.sent')); }
    catch (e) { fail(e); }
  };
  const check = async (ok) => {
    if (busy) return;
    setBusy(true);
    try { const r = await checkDecision(d.id, ok, '', timing); if (onEnd) onEnd({ act: ok ? 'ok' : 'fail', answer: null, undo: !!(r && r.undo), sends: true }); sentSay(r, t('userTasks.checkSent', { name }), t('userTasks.s.checkSent')); }
    catch (e) { fail(e); }
  };
  const did = async () => {
    if (busy) return;
    setBusy(true);
    try { const r = await doneDecision(d.id, d.tell ? timing : null); if (onEnd) onEnd({ act: 'did', undo: !!(r && r.undo), sends: !!(r && r.sent) }); if (r && r.sent) sentSay(r, t('userTasks.didSent', { name }), t('userTasks.s.didSent')); else say(t('userTasks.didToast', { name }), t('userTasks.s.did')); }
    catch (e) { fail(e); }
  };
  const ACT = { answer: 'decision-option', did: 'todo-done', ok: 'check-ok', fail: 'check-fail' };
  const LABEL = { did: 'userTasks.did', ok: 'userTasks.ok', fail: 'userTasks.fail' };
  const press = (c) => (c.act === 'answer' ? answer(c.value) : c.act === 'did' ? did() : check(c.act === 'ok'));
  const choices = choicesOf(d);
  return (
    <>
      {choices.length > 0 && (
        <div className="mt-dc-opts" data-role="decision-options">
          {choices.map((c) => (
            <button key={c.key} type="button" className={`mt-btn small mt-dc-opt${c.act === 'fail' ? ' mt-ut-fail' : ''}${c.rec ? ' rec' : ''}`} data-action={ACT[c.act]} data-option={c.act === 'answer' ? c.value : undefined} data-rec={c.rec ? '1' : undefined}
              title={c.act === 'did' ? t('userTasks.didTitle') : c.text || undefined} disabled={busy} onClick={() => press(c)}>
              <span className="mt-dc-opt-text">{c.text != null ? c.text : t(LABEL[c.act])}</span>
              {c.rec ? <span className="mt-dc-rec" data-role="decision-rec" title={t('userTasks.recTitle')}>{t('userTasks.rec')}</span> : null}
            </button>
          ))}
        </div>
      )}
      {/* P294: 마지막 동작 줄. PC는 두 줄 그대로, 휴대폰 시트는 답 칸 줄에 미루기·무시를 붙인다(styles.css .mt-ut-last) */}
      <div className="mt-ut-last">
      <form className="mt-dc-answer" onSubmit={(e) => { e.preventDefault(); answer(text); }}>
        <input type="text" className="mt-dc-input" data-field="decision-text" value={text} maxLength={2000} placeholder={t('decisions.placeholder')} disabled={busy} onChange={(e) => setText(e.target.value)} onKeyDown={stop} />
        <button type="submit" className="mt-btn small primary" data-action="decision-send" disabled={busy || !answerReady(text)}>{t('decisions.send')}</button>
      </form>
      <div className="mt-ut-acts"><Snooze d={d} t={t} busy={busy} setBusy={setBusy} /><IgnoreBtn d={d} t={t} busy={busy} setBusy={setBusy} onEnd={onEnd} /></div>
      </div>
    </>
  );
}

// P502: 목표 레인 카드. 물음은 판이 판 언어로 쓴 글(없으면 창 사전으로 만든다), 몸통은 레인 열기와 무시뿐(자원 단추·guard.act 없음)
export const laneQ = (d, t) => { const v = laneCardView(d); return d.question && String(d.question).trim() ? d.question : t(v.why ? `planWork.laneQ.${v.why}` : 'planWork.laneName', v); }; // P511: 모르는 why면 레인 이름만
function LaneBody({ d, t, busy, setBusy, onEnd = null }) {
  const v = laneCardView(d);
  return (
    <div className="mt-guard-body mt-lane-body" data-role="guard-body" data-scope="lane" data-why={v.why || undefined}>
      {v.why ? <div className="mt-guard-why" data-role="lane-why">{t(`planWork.laneWhy.${v.why}`)}</div> : null}
      <div className="mt-ut-acts mt-guard-acts">
        <button type="button" className="mt-btn small primary" data-action="lane-open" data-plan-anchor="1" disabled={v.planId == null} title={t('planWork.laneOpenTitle')} onClick={(e) => openPlanBoard(v.planId, e.currentTarget)}>{t('planWork.laneOpen')}</button>
        <IgnoreBtn d={d} t={t} busy={busy} setBusy={setBusy} onEnd={onEnd} />
      </div>
    </div>
  );
}

export function DecisionRow({ d, onGo, now, t }) { // P331: 세션 맵 미니 창(MapTodo.jsx)도 같은 카드를 쓴다
  const [busy, setBusy] = useState(false);
  const [timing, setTiming] = useState(null); // P295: 사람이 바꾼 보내는 때(답할 때 넘긴다)
  // P438: 세션 맵 미니 창은 카드를 누르면(touch) 판의 답이 올 때까지 창을 닫지 않고, 끝나면(end) 곧바로 판단한다. P439: 자리표(높이 재기)는 걷었다
  const gone = useContext(GoneCtx);
  const box = useRef(null);
  const note = () => { if (gone && gone.touch) gone.touch(d.id); };
  const onEnd = gone && gone.end ? (info) => gone.end({ d, ...info }) : null;
  return (
    <div ref={box} onPointerDownCapture={note} onKeyDownCapture={note} className={`mt-dc-row k-${kindClass(d.kind)}${d.auto ? ' auto' : ''}${isLaneCard(d) ? ' lane' : ''}`} data-role="decision" data-id={d.id} data-session={d.sessionId} data-kind={d.kind} data-scope={isLaneCard(d) ? 'lane' : undefined} data-auto={d.auto ? '1' : undefined}>
      <CardHead d={d} onGo={onGo} now={now} t={t} timing={timing} onTiming={setTiming} />
      <div className="mt-dc-q" data-role="decision-question">{isLaneCard(d) ? laneQ(d, t) : isPcCard(d) ? t('p392.cardQ') : d.kind === 'guard' ? t('guard.cardQ') : d.question}</div>{/* P341: 폭주 카드는 창 언어의 머리 + 몸통(지금 값) */}
      {d.why ? <div className="mt-dc-why" data-role="decision-why">{d.why}</div> : null}
      {d.kind === 'later' && d.later ? <div className="mt-ut-when-line" data-role="decision-later">{t('userTasks.laterWas', { text: d.later })}</div> : null}
      <Cmds d={d} t={t} />
      {isLaneCard(d) ? <LaneBody d={d} t={t} busy={busy} setBusy={setBusy} onEnd={onEnd} /> : d.kind === 'guard' ? <GuardBody d={d} t={t} onGo={onGo} /> : <AnswerBody d={d} t={t} busy={busy} setBusy={setBusy} timing={timing} onEnd={onEnd} />}
    </div>
  );
}

// P292: 나중 줄 하나(때·조건, 꺼내기·무시)
function LaterRow({ d, onGo, now, t }) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const name = nameOf(d);
  const raise = async () => {
    setBusy(true);
    try { await raiseDecision(d.id); say(isLaneCard(d) ? t('planWork.laneRaised', laneCardView(d)) : t('userTasks.raised', { name }), t('userTasks.s.raised')); }
    catch (e) { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); setBusy(false); }
  };
  return (
    <div className={`mt-dc-row mt-ut-later-row k-${d.kind}${d.auto ? ' auto' : ''}${isLaneCard(d) ? ' lane' : ''}`} data-role="later-card" data-id={d.id} data-kind={d.kind} data-scope={isLaneCard(d) ? 'lane' : undefined}>{/* P502: 미룬 레인 카드도 레인 카드(노랑 가장자리, 물음 대신 글) */}
      <CardHead d={d} onGo={onGo} now={now} t={t} />
      <div className="mt-dc-q" data-role="decision-question">{isLaneCard(d) ? laneQ(d, t) : d.question}</div>
      <div className="mt-ut-when-line" data-role="later-when">{d.cond ? t('userTasks.cond', { text: d.cond }) : t('userTasks.at', { when: whenText(d.wakeAt, now) })}</div>
      <div className="mt-ut-acts">
        <button type="button" className="mt-btn small" data-action="later-raise" title={t('userTasks.raiseTitle')} disabled={busy} onClick={raise}>{t('userTasks.raise')}</button>
        <IgnoreBtn d={d} t={t} busy={busy} setBusy={setBusy} />
      </div>
    </div>
  );
}

function LaterSection({ cards, onGo, now, t }) {
  const [open, setOpen] = useState(false);
  if (!cards.length) return null;
  return (
    <div className={`mt-ut-later${open ? ' open' : ''}`} data-role="later" data-count={cards.length} data-open={open ? '1' : undefined}>
      <button type="button" className="mt-ut-later-head" data-action="later-toggle" title={t('userTasks.laterTitle')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="mt-ut-caret">{open ? '▾' : '▸'}</span>{t('userTasks.later', { n: cards.length })}
        {!open && <span className="mt-ut-later-peek">{cards.slice(0, 2).map((d) => (d.cond ? d.cond : whenText(d.wakeAt, now))).join(' · ')}{cards.length > 2 ? ' …' : ''}</span>}
      </button>
      {open && cards.map((d) => <LaterRow key={d.id} d={d} onGo={onGo} now={now} t={t} />)}
    </div>
  );
}

// P357: 사람이 터미널에 직접 친 글로 판이 닫은 손 카드(최근 하루). 접힌 한 줄 → 펼치면 카드마다 다시 열기
function TerminalSection({ cards, onGo, now, t }) {
  const say = useSay();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  if (!cards || !cards.length) return null;
  const reopen = async (d) => {
    setBusy(d.id);
    try { await reopenDecision(d.id); say(t('termAnswered.reopened'), t('termAnswered.reopened')); }
    catch (e) { say(t('decisions.fail', { error: errText(e) }), t('decisions.fail', { error: errText(e) }), 'error'); }
    setBusy(null);
  };
  return (
    <div className={`mt-ut-later mt-ut-term${open ? ' open' : ''}`} data-role="term-answered" data-count={cards.length}>
      <button type="button" className="mt-ut-later-head" data-action="term-toggle" title={t('termAnswered.headTitle')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="mt-ut-caret">{open ? '▾' : '▸'}</span>{t('termAnswered.head', { n: cards.length })}
      </button>
      {open && cards.map((d) => (
        <div key={d.id} className={`mt-dc-row mt-ut-later-row k-${d.kind}`} data-role="term-card" data-id={d.id} data-kind={d.kind}>
          <CardHead d={d} onGo={onGo} now={d.answeredAt || now} t={t} />
          <div className="mt-dc-q" data-role="decision-question">{d.question}</div>
          <div className="mt-ut-acts"><span className="mt-ut-termtag" data-role="term-tag" data-via={d.via || undefined}>{t(d.via === 'pane' ? 'termAnswered.tagPane' : 'termAnswered.tag')}</span><button type="button" className="mt-btn small" data-action="term-reopen" title={t('termAnswered.reopenTitle')} disabled={busy === d.id} onClick={() => reopen(d)}>{t('termAnswered.reopen')}</button></div>
        </div>
      ))}
    </div>
  );
}

export function DecisionList({ onGo }) {
  const t = useT();
  const all = useStore((st) => st.decisions);
  const held = useStore((st) => st.decisionHeld);
  const heldCards = useStore((st) => st.decisionHeldCards); // P439
  const riding = useStore((st) => st.decisionRiding);
  const recent = useStore((st) => st.decisionRecent); // P357
  const now = useNow();
  const cards = activeCards(all);
  const later = laterCards(all);
  const pc = usePlanCards(now); // P306: 레인마다 focus 사용자 항목 2장 + n개 더
  const say = useSay();
  const focus = useStore((st) => st.todoFocus); // card-replies: 알림을 눌러 온 카드
  // P439: 끝낸 카드는 칸째 바로 빠진다. 아직 세션에 가지 않은 답은 목록 맨 위 세션별 붙잡힌 답 줄(HeldBlock)에. 모양이 바뀐 직후의 누름은 막는다(#964)
  const groups = heldGroups(held, heldCards, riding);
  const keys = [...groups.map((x) => `h:${x.sessionId}:${x.cards.map((c) => c.id).join(',')}`), ...cards.map((d) => `d:${d.id}`), ...pc.cards.map((c) => `p:${c.key}`)];
  const guard = useShapeGuard(shapeKey(keys));
  if (!cards.length && !later.length && !groups.length && !pc.cards.length && !(recent && recent.length)) return <div className="mt-dropdown-empty">{t('userTasks.empty')}</div>;
  return (
    <div className="mt-dc-flow" data-role="decision-flow" data-settling={guard.settling ? '1' : undefined} onPointerDownCapture={guard.onPointerDownCapture} onClickCapture={guard.onClickCapture}>
      {groups.map((x) => <div key={`held-${x.sessionId}`} className="mt-dc-item mt-dc-held-item"><HeldBlock g={x} t={t} /></div>)}
      {!cards.length && !pc.cards.length && <div className="mt-dropdown-empty">{t('userTasks.emptyNow')}</div>}
      {cards.map((d) => <div key={d.id} className={`mt-dc-item${focus && focus.id === d.id ? ' hot' : ''}`} data-hot={focus && focus.id === d.id ? '1' : undefined}><DecisionRow d={d} onGo={onGo} now={now} t={t} /></div>)}
      {pc.cards.map((c, i) => <div key={c.key} className="mt-dc-item"><PlanCardRow c={c} onGo={onGo} t={t} say={say} />{pc.more.filter((m) => m.planId === c.planId && (i === pc.cards.length - 1 || pc.cards[i + 1].planId !== c.planId)).map((m) => <PlanMoreLine key={`more-${m.planId}`} m={m} t={t} />)}</div>)}
      <LaterSection cards={later} onGo={onGo} now={now} t={t} />
      <TerminalSection cards={recent} onGo={onGo} now={now} t={t} />
    </div>
  );
}

// PC: 위 왼쪽 알약과 펼침 목록(카드가 없으면 숨긴다. 수는 지금 목록만)
export function DecisionPill() {
  const t = useT();
  const pn = useStore((st) => planCards([...st.plans.values()]).total); // P306: 목표 레인의 사용자 항목도 센다
  const n = useStore((st) => activeCards(st.decisions).length) + pn;
  const total = useStore((st) => st.decisions.length + heldTotal(st.decisionHeld) + (st.decisionRecent || []).length) + pn; // P295: 붙잡은 답만 있어도 알약을 둔다(지금 보내기)
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target) && !(e.target instanceof Element && e.target.closest('.mt-cj-panel'))) setOpen(false); }; // u480f98: 대화에서 보기 패널 안 누르기는 목록을 닫지 않는다
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onClose = () => setOpen(false);
    window.addEventListener('mousedown', onDown, true); window.addEventListener('keydown', onKey); document.addEventListener(TODO_CLOSE, onClose);
    return () => { window.removeEventListener('mousedown', onDown, true); window.removeEventListener('keydown', onKey); document.removeEventListener(TODO_CLOSE, onClose); };
  }, [open]);
  useEffect(() => { if (!total) setOpen(false); }, [total]);
  // card-replies: Windows 알림을 누르면 목록을 열고 그 카드로 간다. 이미 답했거나 닫힌 카드면(새 창은 목록을 받을 때까지 잠깐 기다린 뒤) 그렇게 알린다
  const focus = useStore((st) => st.todoFocus);
  const all = useStore((st) => st.decisions);
  const place = focus ? cardPlace(all, focus.id) : null;
  useEffect(() => {
    if (!focus) return undefined;
    if (place === 'gone') { const tm = setTimeout(() => { toast(t('cardNotice.gone')); clearTodoFocus(focus); }, 2500); return () => clearTimeout(tm); }
    setMissionOpen(false); setOpen(true);
    // 새로 연 창은 여는 화면(Splash)이 걷힌 뒤부터 3초 강조한다
    let seen = 0;
    const iv = setInterval(() => {
      if (document.querySelector('[data-role=splash]')) return;
      if (!seen) { seen = Date.now(); const el = ref.current && ref.current.querySelector('.mt-dc-item.hot'); if (el) el.scrollIntoView({ block: 'center' }); }
      else if (Date.now() - seen > 3000) clearTodoFocus(focus);
    }, 80);
    return () => clearInterval(iv);
  }, [focus, place]);
  if (!total) return null;
  const go = (id) => { setOpen(false); goSession(id, { st: getState(), closeMap: () => setMissionOpen(false) }); };
  return (
    <div className="mt-drop" ref={ref}>
      <button className={`mt-cp decision${open ? ' on' : ''}${n ? '' : ' quiet'}`} data-role="decisions" data-count={n} data-total={total} title={t('userTasks.title')} onClick={() => setOpen((o) => !o)}>
        <span className="mt-dc-dot" /><span className="mt-cp-label">{t('userTasks.pill')}</span> <b className="mono">{n}</b>
      </button>
      {open && (
        <div className="mt-dropdown mt-dc-list" data-role="decisions-list" data-cj-host="list">
          <div className="mt-dropdown-head"><span>{t('userTasks.head')}</span></div>
          <DecisionList onGo={go} />
        </div>
      )}
    </div>
  );
}

// 세션 카드·세션 맵 카드의 작은 표식(지금 목록에 카드가 있을 때만, 종류 구별 없이 센다)
export function DecisionMark({ sessionId, className = 'mt-dc-mark', rideOnly = false }) { // P331: rideOnly = 세션 맵 카드(수는 오른쪽 위 배지 MapTodo.jsx TodoBadge가 보인다)
  const t = useT();
  const n = useStore((st) => { let k = 0; for (const d of st.decisions) if (d.sessionId === sessionId && !d.deferred) k++; return k; }) + useStore((st) => planCountFor([...st.plans.values()], sessionId)); // P306: 관리하는 레인의 사용자 항목
  const auto = useStore((st) => allAuto(activeCards(st.decisions), sessionId));
  const ride = useStore((st) => (st.decisionRiding && st.decisionRiding[sessionId]) || 0); // P295
  const rideEl = ride ? <span className={`${className} mt-dc-ride`} data-role="decision-ride" data-count={ride} title={t('riding.markTitle', { n: ride })}>{t('riding.mark', { n: ride })}</span> : null;
  if (!n || rideOnly) return rideEl;
  if (rideEl) return <>{rideEl}<span className={`${className}${auto ? ' auto' : ''}`} data-role="decision-mark" data-count={n} data-auto={auto ? '1' : undefined} title={auto ? t('autoDecisions.markTitle', { n }) : t('userTasks.markTitle', { n })}>{n > 1 ? t('userTasks.markN', { n }) : t('userTasks.mark')}</span></>;
  return <span className={`${className}${auto ? ' auto' : ''}`} data-role="decision-mark" data-count={n} data-auto={auto ? '1' : undefined} title={auto ? t('autoDecisions.markTitle', { n }) : t('userTasks.markTitle', { n })}>{n > 1 ? t('userTasks.markN', { n }) : t('userTasks.mark')}</span>;
}

// 휴대폰: 세션 맵 위 알약과 아래 시트. u480f98: 시트 카드의 "대화에서 보기"는 화면 가득 시트(ConvoJumpSheet)로 연다
export function PhoneDecisionPill({ onOpen }) {
  const t = useT();
  const pn = useStore((st) => planCards([...st.plans.values()]).total); // P306: 목표 레인의 사용자 항목도 센다
  const n = useStore((st) => activeCards(st.decisions).length) + pn;
  const total = useStore((st) => st.decisions.length + heldTotal(st.decisionHeld) + (st.decisionRecent || []).length) + pn; // P295
  const [open, setOpen] = useState(false);
  const [note, say] = useSheetNote();
  useEffect(() => { if (!total) setOpen(false); }, [total]);
  if (!total) return null;
  return (
    <SayCtx.Provider value={say}>
      <button type="button" className={`mt-pl-pill st-decision${n ? '' : ' quiet'}`} data-role="pl-decisions" data-count={n} data-total={total} onClick={() => setOpen(true)}><i /><b>{n}</b><span>{t('userTasks.pill')}</span></button>
      {open && (
        <div className="mt-dc-sheet" data-role="decisions-sheet" role="dialog" aria-label={t('userTasks.head')}>
          <div className="mt-dc-scrim" onClick={() => setOpen(false)} />
          <div className="mt-dc-panel">
            <div className="mt-dc-sheet-head"><b>{t('userTasks.head')}</b><span className="mono">{n}</span>{note ? <span key={note.id} className={`mt-ut-note ${note.level}`} data-role="sheet-note" role="status">{note.text}</span> : null}<button type="button" className="mt-dc-x" data-action="decisions-close" aria-label={t('common.close')} onClick={() => setOpen(false)}>×</button></div>
            <div className="mt-dc-sheet-body"><DecisionList onGo={(id) => { setOpen(false); if (onOpen) onOpen(id); }} /></div>
          </div>
        </div>
      )}
      <ConvoJumpSheet useCard={usePcCard} Card={JumpCardPc} useSess={usePcSession} onOpenSession={(id) => { setOpen(false); if (onOpen) onOpen(id); }} />
    </SayCtx.Provider>
  );
}
