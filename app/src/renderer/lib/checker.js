// P508: 검증 봇의 창 쪽 자료(판 쪽 P506, 이름 약속은 experiments/lane-rework/p508-checker-panel.md). React 없는 순수 함수만(단위 시험 app/test/p508-lib.test.mjs).
// - 판 API checker.status { workspace? } → { bots: [{ workspace, name, sessionId, jobs: [{ unitId, child, round, state: 'checking' | 'queued' }], closed, problem }] }
//   봇은 세션이 열려 있는 동안만 실린다(closed는 그 봇 세션이 닫은 첫 확인 수, 병합 봇의 일 수와 같은 셈). 옛 판(API 없음)이면 창의 상태는 null: 카드·꼬리표가 없다.
// - checker.configs → [{ workspace, name, root, config: { on, rounds, guide }, source, problems }], checker.config.set { workspace, patch }, 알림 checker.updated { workspace }.
// - 설정 키 checkerLauncher·checkerKind·checkerModel·checkerEffort·checkerPermission(병합 봇의 merger* 키와 같은 풀이). 전역 켬/끔은 없다(저장소 파일의 on이 전부).
export const CHECK_FILE = '.atrium/check.json';
export const CHECK_DEFAULT = { on: false, rounds: 2, guide: null }; // 판 P506과 같은 기본값
export const CHECK_ROUNDS = [1, 2, 3];

// checker.status 답 → 창의 상태 { bots } | null(답이 꼴이 아니면: 옛 판)
export function checkerViewOf(r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.bots)) return null;
  const bots = r.bots.filter((b) => b && b.sessionId).map((b) => ({
    workspace: b.workspace || null, name: String(b.name || '?'), sessionId: b.sessionId,
    jobs: Array.isArray(b.jobs) ? b.jobs.filter((j) => j && j.unitId).map((j) => ({ unitId: j.unitId, child: j.child || null, round: Number(j.round) || 1, state: j.state === 'checking' ? 'checking' : 'queued' })) : [],
    closed: Number(b.closed) || 0, problem: b.problem && typeof b.problem === 'object' ? b.problem : null,
  }));
  return { bots };
}
// 꼬리표를 붙일 세션 → 봇(실린 봇은 모두 열린 세션이다)
export function checkerSessionIds(view) {
  const out = new Map();
  for (const b of (view && view.bots) || []) out.set(b.sessionId, b);
  return out;
}
// 설정 › 봇 카드의 상태 줄 → { state: off | idle | waiting | working, parts: [{ key, vars, bad? }], go }
//   켠 저장소가 없으면 꺼짐(configs를 모르면 쉼으로). 확인 중인 일이 있으면 일하는 중, 줄 선 것만 있으면 기다림
export function checkerStatusOf(view, configs = null) {
  const bots = (view && view.bots) || [];
  const jobs = bots.flatMap((b) => b.jobs);
  const checking = jobs.filter((j) => j.state === 'checking').length, queued = jobs.length - checking;
  const onRepos = Array.isArray(configs) ? configs.filter((c) => c && c.config && c.config.on === true).length : null;
  const state = checking ? 'working' : queued ? 'waiting' : bots.length ? 'idle' : onRepos === 0 ? 'off' : 'idle';
  const parts = [];
  if (onRepos != null) parts.push({ key: 'checker.st.repos', vars: { n: onRepos } });
  if (checking) parts.push({ key: 'checker.st.checking', vars: { n: checking } });
  if (queued) parts.push({ key: 'checker.st.queued', vars: { n: queued } });
  const closed = bots.reduce((s, b) => s + b.closed, 0);
  if (closed) parts.push({ key: 'checker.st.closed', vars: { n: closed } });
  if (bots.length) parts.push({ key: 'bots.today.sessions', vars: { names: bots.map((b) => '@' + b.name).join(', ') } });
  const prob = bots.find((b) => b.problem);
  if (prob) parts.push({ key: 'checker.st.problem', vars: { why: String(prob.problem.why || prob.problem.message || '?') }, bad: true });
  return { state, parts, go: bots.length ? bots[0].sessionId : null };
}
// checker.configs + 워크스페이스 이름 → 표 줄(이름 차례). 빈 값은 기본값
export function checkRows(configs, workspaces = []) {
  const list = Array.isArray(configs) ? configs : [];
  const nameOf = (c) => { const w = (workspaces || []).find((x) => x.key === c.workspace); return w ? w.name : c.name || c.workspace; };
  return list.filter((c) => c && c.workspace).map((c) => {
    const cf = c.config && typeof c.config === 'object' ? c.config : {};
    return { workspace: c.workspace, name: nameOf(c), root: c.root || '', source: c.source || '', problems: Array.isArray(c.problems) ? c.problems : [],
      on: cf.on === true, rounds: CHECK_ROUNDS.includes(cf.rounds) ? cf.rounds : CHECK_DEFAULT.rounds, guide: typeof cf.guide === 'string' && cf.guide ? cf.guide : null };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
// 칸에 친 값 → { value } | { error }(사전 checker.bad.<error>). 안내 파일은 저장소 안 상대 경로(병합 봇의 안내 파일과 같은 규칙), 빈 칸은 null
export function checkFieldOf(field, raw) {
  if (field === 'on') return typeof raw === 'boolean' ? { value: raw } : { error: 'on' };
  if (field === 'rounds') { const n = Number(raw); return CHECK_ROUNDS.includes(n) ? { value: n } : { error: 'rounds' }; }
  if (field === 'guide') { const v = String(raw == null ? '' : raw).trim().split('\\').join('/'); return !v ? { value: null } : !/^([A-Za-z]:|\/)/.test(v) && !v.split('/').includes('..') ? { value: v } : { error: 'guide' }; }
  return { error: 'key' };
}
