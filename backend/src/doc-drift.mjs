// canon-drift: BRIEF 밀림(정본 BRIEF.md가 쌓인 결정을 따라가지 못함)을 센다. doc-watch.mjs가 지휘 세션에게 한 줄로 알리고 atrium docs가 줄로 보인다.
// 배경: logos에서 결정이 grill-board 파일과 결정 카드로 쌓이는 동안 BRIEF는 한 번도 바뀌지 않았고, 판은 그것을 알리는 길이 없었다.
// - 기준점: 워크스페이스 뿌리 HEAD에서 .atrium/BRIEF.md를 바꾼 마지막 커밋. 없거나 git이 아니면 셈하지 않는다.
// - 결정 (1): 이 워크스페이스 세션들의 결정 카드 가운데 사람이 답한 것(state answered, kind decide, 레인·폭주 카드 빼고, 답한 때가 기준점 뒤).
//   사람이 답한 길은 via로 가른다: pc·remote(카드), terminal·pane·bar(사람의 직접 글이 손 카드의 답이었다), session(사람의 직접 글이 자동 카드의 답이었다). 에이전트가
//   atrium ask --done으로 닫은 카드는 state closed(via agent)라 세지 않는다. 판이 만든 카드(예약 놓침 boardCard)는 표에 표시가 없어 가르지 못한다.
// - 결정 (2): 기준점..HEAD에서 .atrium/docs.json decisionSources 파일을 바꾼 커밋(병합 커밋은 git log --name-only가 파일을 보이지 않아 빠진다).
// - 문턱: 결정 DRIFT_MIN개 이상, 또는 1개 이상이고 가장 오래된 것이 DRIFT_AGE_MS를 넘음. 알림은 워크스페이스마다 판 meta docsDrift:<키>
//   { brief, n, at, session }에 남긴다: 그 BRIEF 커밋에서 처음 문턱을 넘을 때 한 번, 그 뒤로는 마지막 알림보다 DRIFT_STEP개 더 쌓일 때마다 다시
//   (한 번만 알리면 헛알림 하나가 BRIEF가 바뀔 때까지 진짜 밀림을 가린다). BRIEF 커밋이 바뀌면 처음부터 다시 센다.
// - lead-canon 사람 턴: 사람이 이 워크스페이스 세션에 직접 보낸 글(판 이벤트 human_turn: 전달과 맞지 않는 터미널 지시, 판 입력창·휴대폰 글.
//   판 전달·알림·입구·에이전트 글은 세지 않는다, doc-watch onHuman)도 기준점 뒤로 센다. TURN_MIN 이상이면 결정이 없어도 문턱을 넘고, 알린 뒤에는 TURN_STEP 더.
//   echo-head에서 사람과 대화로 스펙·설계·계획을 정하는 동안 결정 카드는 셋뿐이었고 정본은 하나도 없었다.
// - lead-canon 확인(atrium docs ack): 지휘 세션이 "봤고 BRIEF감 없음"을 말하면 판 meta docsAck:<키> { at, brief, note }가 기준점을 그때로 옮긴다
//   (기준점 = BRIEF 커밋 시각과 ack 시각 가운데 늦은 것, 원천 커밋도 그 뒤만). 운영 확인 카드(브랜치 정리, dev 빌드 등)를 결정에서 뺄 결정적 기준은 두지 않는다:
//   이 일을 낳은 "워커에게 맡길까? → 진행"도 보기가 하나인 진짜 결정이었다.
import { execFile } from 'node:child_process';
import { globMatch } from './know-text.mjs';

export const BRIEF_REL = '.atrium/BRIEF.md';
export const DRIFT_MIN = 3;
export const DRIFT_AGE_MS = 6 * 3600 * 1000;
export const DRIFT_STEP = 3;
export const DRIFT_ITEMS = 3; // 글에 이름을 적는 결정 수
export const DRIFT_ITEM_CHARS = 40; // 이름 하나의 글자 수(카드 질문, 커밋 제목)
export const DRIFT_LOG_MAX = 500; // 원천 커밋을 찾을 때 읽는 커밋 수
export const HUMAN_VIA = ['pc', 'remote', 'terminal', 'pane', 'bar', 'session'];
export const TURN_MIN = 15; // lead-canon: 사람 턴 문턱
export const TURN_STEP = 15; // lead-canon: 알린 뒤 다시 알리는 사람 턴 수

function git(cwd, args, timeout = 8000) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  return new Promise((res) => execFile('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env }, (err, out) => res(err ? null : String(out))));
}
const clip = (s) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return [...x].length > DRIFT_ITEM_CHARS ? [...x].slice(0, DRIFT_ITEM_CHARS - 1).join('') + '…' : x; };

// BRIEF를 바꾼 마지막 커밋 → { sha, at(ms) } | null
export async function briefAnchor(root) {
  const out = await git(root, ['log', '-1', '--format=%H%x09%ct', '--', BRIEF_REL]);
  const m = out && /^([0-9a-f]{7,64})\t(\d+)/.exec(out.trim());
  return m ? { sha: m[1], at: Number(m[2]) * 1000 } : null;
}
// base..HEAD에서 sources(globMatch 글로브)에 맞는 파일을 바꾼 커밋 → [{ sha, at, subject, files }] (오래된 것 먼저)
export async function sourceCommits(root, base, sources) {
  if (!base || !sources || !sources.length) return [];
  const out = await git(root, ['log', '-n', String(DRIFT_LOG_MAX), '--no-renames', '--format=%x00%H%x09%ct%x09%s', '--name-only', base + '..HEAD']);
  if (!out) return [];
  const commits = [];
  for (const block of out.split('\0').filter((b) => b.trim())) {
    const [head, ...rest] = block.split('\n');
    const [sha, ct, ...subj] = head.split('\t');
    const files = rest.map((l) => l.trim()).filter((f) => f && sources.some((g) => globMatch(g, f)));
    if (files.length) commits.push({ sha, at: Number(ct) * 1000, subject: subj.join('\t'), files });
  }
  return commits.reverse();
}
// 사람이 답한 결정 카드(이 워크스페이스, since 뒤) → [카드]. 세션의 워크스페이스는 판 세션 → 판 기록 순으로 찾는다
export function humanCards(store, sessions, wsKey, since) {
  if (!store || typeof store.answeredSince !== 'function') return [];
  const wsOf = (sid) => { const s = sessions && sessions.get ? sessions.get(sid) : null; if (s) return s.workspaceKey; const r = store.getSession ? store.getSession(sid) : null; return r ? r.workspaceKey : null; };
  return store.answeredSince(since).filter((d) => d.kind === 'decide' && !d.lane && !d.guard && HUMAN_VIA.includes(d.via) && wsOf(d.sessionId) === wsKey);
}
// 밀림 → null(기준점 없음) | { sha, briefAt, since, acked, anchor, cards, commits, n, turns, oldest, items: [이름], more }
//   ack: 판 meta docsAck:<키>(atrium docs ack) | null. turnsSince(since) → 그 뒤 사람 턴 수(없으면 0)
export async function driftOf({ root, store, sessions, wsKey, sources = [], ack = null, turnsSince = null }) {
  const a = root ? await briefAnchor(root) : null;
  if (!a) return null;
  const acked = !!(ack && Number(ack.at) > a.at);
  const since = acked ? Number(ack.at) : a.at;
  const cards = humanCards(store, sessions, wsKey, since);
  const commits = (await sourceCommits(root, a.sha, sources)).filter((c) => !acked || c.at > since);
  const all = [...cards.map((d) => ({ at: d.answeredAt, name: clip(d.question) })), ...commits.map((c) => ({ at: c.at, name: clip(c.subject) }))].sort((x, y) => x.at - y.at);
  let turns = 0;
  try { turns = turnsSince ? Number(turnsSince(since)) || 0 : 0; } catch {}
  return { sha: a.sha, briefAt: a.at, since, acked, anchor: acked ? a.sha + '@' + since : a.sha, cards, commits, n: all.length, turns, oldest: all.length ? all[0].at : null, items: all.slice(0, DRIFT_ITEMS).map((x) => x.name), more: Math.max(0, all.length - DRIFT_ITEMS) };
}
// 처음 문턱을 넘었나(순수): 결정 DRIFT_MIN개, 1개+DRIFT_AGE_MS, 또는 사람 턴 TURN_MIN
export function overThreshold(drift, now) {
  if (!drift) return false;
  const turns = Number(drift.turns) || 0;
  if (!drift.n && turns < TURN_MIN) return false;
  return drift.n >= DRIFT_MIN || (drift.n > 0 && now - drift.oldest >= DRIFT_AGE_MS) || turns >= TURN_MIN;
}
// 알릴 때인가(순수). prev = 판 meta docsDrift:<키>(마지막 알림 { brief, anchor, n, turns }). 같은 기준점에서 알린 뒤에는 결정 DRIFT_STEP개 또는 사람 턴 TURN_STEP 더
export function shouldNotify(drift, prev, now) {
  if (!drift || (!drift.n && !(Number(drift.turns) > 0))) return false;
  const same = !!prev && (prev.anchor != null ? prev.anchor === (drift.anchor || drift.sha) : prev.brief === drift.sha && !drift.acked);
  if (same && (Number(prev.n) > 0 || Number(prev.turns) > 0)) return drift.n >= (Number(prev.n) || 0) + DRIFT_STEP || (Number(drift.turns) || 0) >= (Number(prev.turns) || 0) + TURN_STEP;
  return overThreshold(drift, now);
}
// 알린 기록(판 meta docsDrift:<키>)의 값
export const driftMark = (d, now, session) => ({ brief: d.sha, anchor: d.anchor || d.sha, n: d.n, turns: Number(d.turns) || 0, at: now, session });
// 글(texts/docs.mjs drift.line·r.drift·delegate.drift)의 값. ms = 기준점(BRIEF 커밋 또는 확인) 뒤 지난 시간
export const driftVars = (d, now) => ({ sha: d.sha.slice(0, 7), ms: Math.max(0, now - (d.since || d.briefAt)), acked: !!d.acked, n: d.n, turns: Number(d.turns) || 0, cards: d.cards.length, commits: d.commits.length, items: d.items, more: d.more });
