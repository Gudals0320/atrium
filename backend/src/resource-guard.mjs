// P341: 세션 폭주 감시(A)와 판이 띄운 세션의 우선순위 낮추기(B). 자원 측정(resources.mjs ResourceMonitor)이 끝날 때마다 step()이 돈다.
// 사용자(2026-11-23): "세션 하나에서 CPU·RAM 폭주가 종종 생긴다. 모니터링하고 폭발하면 멈추는 기능". 자동으로 하는 것은 되돌릴 수 있는 것
//   (우선순위 낮추기)뿐이고, 프로세스 끄기·일시정지·재우기는 사람이 카드에서 누른다.
// A. 판정(judge, 순수): 세션 나무(패널 셸 아래 모든 프로세스)의 표본 기록으로
//   - (P392에서 걷음) cpu: 코어 하나 대비 사용률이 기준(기본 90%) 이상인 측정이 기준(기본 3분) 이상 이어짐
//   - mem: 나무 메모리가 기준(기본 3GB) 이상
//   - grow: 기준 시간(기본 10분, 0이면 끔) 내내 측정마다 줄지 않고 그동안 GROW_MIN_MB 이상 늘었다
//   종류(classify): 셸 패널은 늘 무거움(heavy, 표시만), 에이전트가 일하는 중(working·starting)이면 무거움, 쉼·기다림·잠듦·끝남이면 폭주 의심(suspect).
//   턴은 끝났고 뒤 일(뒤 셸·뒤 하위 에이전트)만 도는 세션(P240 bgOnly, 판 상태는 working)은 먼저 무거움이고, CPU가 더 긴 시간(guardBgCpuMin, 기본 15분)
//   기준을 넘으면 의심이 된다(kindOf): 에이전트가 뒤에 띄워 두고 잊은 프로세스의 폭주는 잡되, 일부러 띄운 긴 빌드·시험마다 카드를 내지 않는다.
//   후보(어느 기준이든 80%를 넘음)가 있으면 다음 측정을 FAST_MS로 당긴다(보통 때는 그대로 30초).
// 표시: 측정 줄(snap.sessions[i])에 guard { kind, reasons, since, top, paused?, card? }를 싣는다(창의 배지·메모리 알약 강조·카드 실시간 값).
// 할 일 카드(kind guard): 폭주 의심이 되면 세션마다 한 장(한 번의 폭주 동안 다시 만들지 않는다. 사람이 무시해도 같은 폭주 동안은 다시 띄우지 않는다).
//   카드의 guard 칸(JSON): { kind, reasons, top, state, at, paused? }. 보기: 그 프로세스 끄기(가장 무거운 것이 에이전트 본체·패널 뿌리면 숨기고 재우기를 권함),
//   세션 일시정지(도우미가 있을 때만, 그동안 카드와 배지에 다시 돌리기), 재우기(대화 보존, sleep.mjs), 30분 묻지 않기. 폭주가 풀리면 카드는 판이 닫는다(closed, via resolved).
//   카드를 만든 뒤 에이전트가 잠깐 일해도(실시험: 앞서 띄운 뒤 셸의 완료 알림이 새 턴을 연다) 폭주가 이어지는 동안은 카드를 그대로 둔다.
// 동작 전 확인(P168): 누르는 순간 프로세스 표를 다시 읽어 그 세션의 지금 나무를 만들고, 그 PID·생성 시각이 나무 안일 때만 도우미(proc-control.mjs)에 넘긴다.
//   도우미는 핸들을 쥔 채 생성 시각을 한 번 더 맞춘다. 패널 뿌리·에이전트 본체는 끄지 않는다(재우기). 판이 띄운 세션 나무 밖은 넘기지 않는다.
// 기록: 이벤트 resource_alert { kind, type, cpuPct, memMB, growMB, top, state }(폭주가 시작되거나 무거움 → 의심이 될 때), resource_alert_end { kind, ms, by },
//   resource_action { action, pid, name, ok, why }. report()가 며칠치를 모은다(판 API guard.report, bin/atrium-resource-report.mjs).
// P348(사용자 2026-11-24 "절전 모드에서 전환할 때 튀는 것을 순간 과부하로 잡는다", "빠릿빠릿하게, 문제 세션은 바로"):
//   - 전환 구분: 세션이 뜨는 중·깨우는 중·잠드는 중·압축 중(측정 줄의 transit, backend.mjs가 판의 상태·runtime에서 채운다)이거나 전환이 끝난 뒤
//     TRANSIT_GRACE_MS 안(transitAt, 또는 판이 마지막으로 전환을 본 때)이면 표본을 쌓지도 판정하지도 않고 그 세션의 기록을 비운다(끝난 뒤부터 다시 센다).
//     PC가 잠들었다 깨어난 것(측정 사이가 SYSTEM_GAP_MS 넘게 벌어짐)도 판 전체의 전환으로 본다. 경보가 이미 있으면 그대로 둔다(새로 만들지 않을 뿐).
//   - 바로 잡기: 지속 기준은 그대로 두고, 뚜렷하면(코어 하나 대비 CPU ≥ 기준 × guardInstantX, 메모리 ≥ 기준 × guardInstantX) 다음 측정에서 곧바로 배지(reason.instant).
//     카드는 지금 규칙(지속 기준이 걸려야)이다. 표본이 5초 간격이 되어 메모리 기준은 두 번 이어져야(MEM_CONFIRM) 걸리고, CPU는 DIP_MS 이하의 짧은 내려감은 끊지 않는다.
// B. 우선순위: 설정 guardLowerPriority(기본 켬)면 측정마다 세션 나무에서 우선순위가 보통(8)인 프로세스를 보통 이하로 낮춘다(이상한 나무는 건드리지 않는다).
//   hc는 에이전트를 셸 없이 터미널의 첫 프로세스로 띄워(terminal.run argv) "명령을 치기 전에 셸을 낮추는" 자리가 없다. 대신 패널이 생기거나 바뀌면(pane_created·pane_moved)
//   곧바로 그 뿌리 프로세스를 낮춘다(onPane): 그 뒤에 뜨는 자식은 Windows가 보통 이하 등급을 물려준다. 그 전에 뜬 자식은 다음 측정이 낮춘다.
//   끄면 세션 나무의 보통 이하(6) 프로세스를 보통으로 되돌린다(판이 낮췄던 것과 그 등급을 물려받은 자식). 터미널 서버·백엔드·창·판 밖 프로세스는 나무에 없어 건드리지 않는다.
// P392(사용자 2026-11-29 "CPU 알림도 그냥 없애. CPU 부하 걸린다고 작업 안할거 아니잖아. 대신, PC 전체 CPU가 100% 도달하면 … 그건 보고해야지. 100% 일때만 보고"):
//   - 세션 나무의 CPU 기준(옛 guardCpuPct·guardCpuMin·guardBgCpuMin, P348의 곧바로 CPU 배지)을 걷었다. 배지·카드는 메모리(mem·grow)로만 단다. 위 A의 cpu 줄과
//     뒤 일만 도는 세션의 CPU 시간 규칙은 더 쓰지 않는다(뒤 일만 도는 세션은 메모리만 걸려도 무거움 그대로). 메모리 알약의 CPU 숫자·추이(P255·P370)는 보기라 그대로다.
//   - PC 전체 CPU(측정의 cpu.systemPct, os.cpus() 차이)가 PC_RULE.pct 이상으로 PC_RULE.holdMs 넘게(표본 PC_RULE.minSamples 이상) 이어지면 할 일 목록에 판 카드 한 장
//     (kind guard, guard.scope 'pc', 세션 ID PC_SID). PC_RULE.easeMs 동안 아래로 내려가면 판이 닫고(closed, via guard_resolved), 닫힌 뒤(사람이 닫아도)
//     PC_RULE.quietMs 동안은 다시 만들지 않는다(pcStep). 카드에는 PC 전체에서 CPU를 가장 많이 쓴 프로세스(이름·PID·CPU·우선순위·판 세션 | 판 밖)와 까닭을 적는다.
//     카드 보기는 그 세션으로 가기와 30분 묻지 않기뿐이다(우선순위 낮추기 단추는 두지 않는다: 리드 2026-11-29).
import { descendants, suspectTree } from './resources.mjs';
import { compactOpen } from './state.mjs';
import { PRIO, setPrio, getPrio } from './proc-control.mjs';
import { LANE_SID, isLaneCard } from './lane-drive.mjs'; // P501: 레인 판 카드(같은 kind guard)는 이 모듈의 것이 아니다

export const GUARD_DEFAULTS = { memGB: 3, growMin: 10, instantX: 2 }; // P348: instantX = 곧바로 배지를 다는 배수(0이면 끔). P392: CPU 기준(cpuPct·cpuMin·bgCpuMin)은 걷었다
// P392: PC 전체 CPU 100% 보고의 기준(한 곳). pct 이상 = 100%(0.1% 단위 값의 흔들림), holdMs·minSamples = 이만큼 이어져야(한 번 튄 것은 뺀다),
//   easeMs = 이만큼 아래로 머물면 닫는다, quietMs = 닫힌 뒤 다시 만들지 않는 시간, top = 카드에 적을 프로세스 수
export const PC_RULE = { pct: 99, holdMs: 60_000, minSamples: 3, easeMs: 30_000, quietMs: 30 * 60_000, top: 3 };
// P392: 시험 판(ATRIUM_TEST_PREFIX가 있는 판)에서만 ATRIUM_TEST_PC_PCT로 "100%" 기준을 낮춘다(창 시험용: 워커 셸에서 띄운 부하로는 PC 전체가 100%에 닿지 않는다). 순수 함수
export function testPcRule(env = {}) {
  const v = Number(env.ATRIUM_TEST_PC_PCT);
  return env.ATRIUM_TEST_PREFIX && Number.isFinite(v) && v > 0 && v < PC_RULE.pct ? { ...PC_RULE, pct: v } : PC_RULE;
}
export const PC_SID = '@pc'; // P392: PC 카드의 세션 ID(판 세션이 아니다. decisions.mjs openAll이 따로 받는다)
export const GROW_MIN_MB = 200; // grow: 그 시간 동안 적어도 이만큼은 늘어야
export const FAST_MS = 10_000; // 후보가 있을 때 측정 간격
export const NEAR = 0.8; // 후보: 기준의 이만큼
export const MUTE_MS = 30 * 60_000; // 30분 묻지 않기
export const HIST_MAX = 5000; // 세션마다 남기는 표본 수의 상한(P348: 기준 시간만큼만 남긴다, trimHist)
export const TRANSIT_GRACE_MS = 45_000; // P348: 전환(뜨기·깨우기·잠들기·압축)이 끝난 뒤 판정하지 않는 시간(실시험으로 정함, 기록)
export const SYSTEM_GAP_MS = 120_000; // P348: 측정 사이가 이보다 길면 PC가 잠들었다 깨어난 것으로 본다
export const MEM_CONFIRM = 2; // P348: 메모리 기준은 이만큼 이어진 표본에서(뚜렷하면 한 번에)
export const ACTIONS = ['kill', 'pause', 'resume', 'sleep', 'mute'];
const BUSY = new Set(['working', 'starting']);
const SHELL = 'shell';

// 판 설정 → 기준. 순수 함수
export function guardConfig(st = {}) {
  const n = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
  return {
    detect: st.guardDetect !== false,
    lower: st.guardLowerPriority !== false,
    memMB: n(st.guardMemGB, GUARD_DEFAULTS.memGB) * 1024,
    growMs: n(st.guardGrowMin, GUARD_DEFAULTS.growMin) * 60_000,
    instantX: n(st.guardInstantX, GUARD_DEFAULTS.instantX),
  };
}

// 측정 줄 → 표본 { at, spanMs, memMB }. 순수 함수(P392: CPU는 판정에 쓰지 않는다)
export function sampleOf(row, snap) {
  return { at: snap.at, spanMs: (snap.cpu && snap.cpu.spanMs) || 0, memMB: row.memMB ?? null };
}

// 표본 기록(오래된 것 먼저) → 걸린 기준들 [{ type: mem, memMB } | { type: grow, fromMB, toMB, ms }]. 순수 함수(P392: cpu 기준은 없다)
export function judge(hist, cfg, now = hist.length ? hist[hist.length - 1].at : Date.now()) {
  const out = [];
  if (!hist || !hist.length) return out;
  const last = hist[hist.length - 1];
  const x = cfg.instantX > 0 ? cfg.instantX : null; // P348: 뚜렷함 배수(메모리)
  if (last.memMB != null && last.memMB >= cfg.memMB) {
    const tail = hist.slice(-MEM_CONFIRM);
    if (tail.length >= MEM_CONFIRM && tail.every((h) => h.memMB != null && h.memMB >= cfg.memMB)) out.push({ type: 'mem', memMB: last.memMB });
    else if (x && last.memMB >= cfg.memMB * x) out.push({ type: 'mem', memMB: last.memMB, instant: true });
  }
  if (cfg.growMs > 0 && last.memMB != null) {
    // 기준 시간 앞의 마지막 표본(밑)부터 끝까지 줄지 않고 늘었나
    let base = -1;
    for (let i = hist.length - 1; i >= 0; i--) if (hist[i].at <= now - cfg.growMs) { base = i; break; }
    if (base >= 0) {
      let ok = true;
      for (let i = base + 1; i < hist.length && ok; i++) if (hist[i].memMB == null || hist[i - 1].memMB == null || hist[i].memMB < hist[i - 1].memMB) ok = false;
      const from = hist[base].memMB;
      if (ok && from != null && last.memMB - from >= GROW_MIN_MB) out.push({ type: 'grow', fromMB: from, toMB: last.memMB, ms: now - hist[base].at });
    }
  }
  return out;
}
// P348: 측정 줄(transit, transitAt)과 판이 마지막으로 전환을 본 때(seenAt) → 판정을 쉴까 { what, until } | null. 순수 함수
export function transitHold(row, now, seenAt = null, grace = TRANSIT_GRACE_MS) {
  if (row && row.transit) return { what: row.transit, until: null };
  const ends = [row && row.transitAt, seenAt].filter((v) => Number.isFinite(v) && v <= now);
  const end = ends.length ? Math.max(...ends) : null;
  return end != null && now - end < grace ? { what: 'after', until: end + grace } : null;
}
// P348: 판의 세션 → 전환 { transit: starting | moving | waking | sleeping | compacting | null, transitAt: 마지막 전환 경계(ms) | null }.
//   d: deriveState(rt) 결과, s: 판의 세션(waking, wokeAt, rt). 순수 함수
export function transitOf(d, s) {
  const rt = (s && s.rt) || {};
  const transit = s && s.waking ? 'waking' : rt.sleep && rt.sleep.going ? 'sleeping' : d && d.state === 'starting' ? (d.moving ? 'moving' : 'starting') : d && (d.estimate === 'compacting' || (d.state === 'working' && compactOpen(rt))) ? 'compacting' : null; // 뒤에서 도는 압축도 메모리를 쓴다
  const at = Math.max((s && s.wokeAt) || 0, (rt.compact && rt.compact.endedAt) || 0, rt.launchedAt || 0, (rt.sleep && !rt.sleep.going && rt.sleep.at) || 0);
  return { transit, transitAt: at > 0 ? at : null };
}
// P348: 기준 시간(가장 긴 것)과 여유만큼만 남긴다. 순수 함수(제자리에서 자른다)
export function trimHist(h, cfg, now) {
  const keep = (cfg.growMs || 0) + 2 * 60_000;
  let cut = 0;
  while (cut < h.length && h[cut].at < now - keep) cut++;
  if (h.length - cut > HIST_MAX) cut = h.length - HIST_MAX;
  if (cut > 0) h.splice(0, cut);
  return h;
}
// 후보인가(다음 측정을 당길까): 지금 기준의 NEAR를 넘었나. 순수 함수
export function nearAlert(hist, cfg) {
  const last = hist && hist.length ? hist[hist.length - 1] : null;
  if (!last) return false;
  return last.memMB != null && last.memMB >= cfg.memMB * NEAR; // P392: 메모리만
}
// 폭주 의심(suspect) | 무거움(heavy). shell: 셸 패널인가, state: 판의 세션 상태. 순수 함수
export function classify(shell, state, bgOnly = false) {
  if (shell || state === 'shell_running' || state === 'shell_idle') return 'heavy';
  if (bgOnly) return 'suspect';
  return BUSY.has(state) ? 'heavy' : 'suspect';
}
// 검토 뒤(지휘 세션 2026-11-23): 뒤 일만 도는 세션은 무거움(노란 배지). 메모리 기준만 걸리면 무거움 그대로(카드 없음).
//   P392: 뒤 일만 도는 세션을 의심으로 올리던 CPU 시간(guardBgCpuMin) 규칙은 걷었다. 순수 함수
export function kindOf(shell, state, bgOnly) {
  const k = classify(shell, state, bgOnly);
  return k === 'suspect' && bgOnly ? 'heavy' : k;
}
// 카드에 보일 가장 무거운 프로세스: CPU가 걸렸으면 CPU 맨 위, 아니면 메모리 맨 위. agent: 패널 뿌리이거나 에이전트 본체(끄기 대신 재우기). 순수 함수
export function topOf(row, reasons) {
  const cpu = reasons.some((r) => r.type === 'cpu');
  const t = (cpu ? row.topCpu : row.topMem) || row.topMem || row.topCpu || null;
  if (!t) return null;
  const agent = Number(t.pid) === Number(row.shellPid) || (row.claudePid != null && Number(t.pid) === Number(row.claudePid));
  return { ...t, agent };
}
// 같은 폭주 동안 카드를 다시 만들지 않는다: 만들 수 있나. 순수 함수
export function mayCard(alert, { detect = true, mutedUntil = 0, now = Date.now(), open = false } = {}) {
  const instantOnly = !!(alert && alert.reasons && alert.reasons.length && alert.reasons.every((r) => r.instant)); // P348: 곧바로 단 배지만으로는 카드를 내지 않는다
  return !!alert && detect && alert.kind === 'suspect' && !instantOnly && !alert.carded && !open && !(mutedUntil > now);
}
// P392: PC 전체 CPU 100% 판정 한 걸음. st: { since(이어짐의 앞끝 | null), n(이어진 표본 수), below(아래로 내려간 앞끝 | null), open(카드가 열렸나), quietUntil },
//   s: { at, pct(systemPct | null), spanMs }. → { st(새 상태), act: 'open' | 'close' | null }. 모르는 값(null)은 이어짐을 끊고 열린 카드는 그대로 둔다. 순수 함수
export const PC_IDLE = Object.freeze({ since: null, n: 0, below: null, open: false, quietUntil: 0 });
export function pcStep(st = PC_IDLE, s = {}, rule = PC_RULE) {
  const out = { ...PC_IDLE, ...st };
  const span = Number(s.spanMs) || 0;
  let act = null;
  if (s.pct == null || !Number.isFinite(Number(s.pct))) { out.since = null; out.n = 0; return { st: out, act }; }
  if (Number(s.pct) >= rule.pct) {
    if (out.since == null) { out.since = s.at - span; out.n = 0; }
    out.n++; out.below = null;
    if (!out.open && out.n >= rule.minSamples && s.at - out.since >= rule.holdMs && !(out.quietUntil > s.at)) { act = 'open'; out.open = true; }
  } else {
    out.since = null; out.n = 0;
    if (out.open) {
      if (out.below == null) out.below = s.at - span;
      if (s.at - out.below >= rule.easeMs) { act = 'close'; out.open = false; out.below = null; out.quietUntil = s.at + rule.quietMs; }
    }
  }
  return { st: out, act };
}
// P392: 카드 머리 글(판 언어). 휴대폰 옛 창·atrium todo --list용(창은 guard 칸으로 다시 그린다)
const PRIO_WORD = { 4: ['low', '낮음'], 6: ['below normal', '보통 이하'], 8: ['normal', '보통'], 10: ['above normal', '보통 이상'], 13: ['high', '높음'], 24: ['realtime', '실시간'] };
export const prioWord = (p, ko = false) => { const w = PRIO_WORD[Number(p)]; return w ? w[ko ? 1 : 0] : p == null ? '?' : String(p); };
export function pcCardText(g, lang = 'en') {
  const ko = lang === 'ko';
  const min = Math.max(1, Math.round((g.ms || 0) / 60000));
  const top = (g.top || []).map((t) => `${t.name} (PID ${t.pid}, ${t.cpuPct ?? '?'}%, ${prioWord(t.prio, ko)}, ${t.session ? `@${t.session}` : ko ? '판 밖' : 'outside the board'})`).join(', ');
  return ko ? `PC 전체 CPU 100% · ${min}분째${top ? ` · 가장 많이 쓰는 프로세스 ${top}` : ''}. 한 단위가 여러 스레드로 높은 우선순위로 과하게 돌면 처리량이 오히려 줄 수 있다.`
    : `Whole-PC CPU at 100% for ${min} min${top ? ` · top processes ${top}` : ''}. One unit running many threads at a high priority can lower total throughput.`;
}
// P392: PC 전체 상위 프로세스(측정의 cpu.top) → 판 세션 이름을 붙인 줄. trees: Map(세션 → 나무), name: 세션 ID → 이름. 순수 함수
export function pcTopOf(top, trees = new Map(), name = () => null) {
  return (top || []).map((t) => {
    let sid = null;
    for (const [id, tree] of trees) if ((tree || []).some((p) => Number(p.pid) === Number(t.pid))) { sid = id; break; }
    return { pid: t.pid, created: t.created ?? null, name: t.name, cpuPct: t.cpuPct, prio: t.prio ?? null, sessionId: sid, session: sid ? name(sid) || sid : null };
  });
}

// 동작 전 확인: tree(지금 읽은 세션 나무)에 pid가 있고 생성 시각이 맞으면 그 프로세스, 아니면 까닭. 순수 함수
export function verifyTarget(tree, pid, created = null) {
  if (!tree || !tree.length) return { why: 'no_tree' };
  const p = tree.find((x) => Number(x.pid) === Number(pid));
  if (!p) return { why: 'not_in_session' };
  if (created != null && Number.isFinite(Number(created)) && Number.isFinite(p.created) && Math.abs(p.created - Number(created)) > 5) return { why: 'pid_reused' };
  if (!Number.isFinite(p.created)) return { why: 'no_created' };
  return { proc: p };
}
// 우선순위를 바꿀 프로세스: mode lower → 보통(8)인 것, restore → 보통 이하(6)인 것. trees: Map(세션 → 나무). 순수 함수
export function priorityTargets(trees, mode) {
  const want = mode === 'restore' ? 6 : 8;
  const out = [];
  for (const tree of trees.values()) for (const p of tree || []) if (p && p.prio === want && Number(p.pid) > 4) out.push(p);
  return out;
}
// 며칠치 기록 → 보고(기준 다듬기용). events: [{ t, session_id, kind, data }]. 순수 함수
export function reportOf(events, names = () => null) {
  const r = { alerts: 0, byKind: {}, byType: {}, top: {}, ends: 0, endMs: [], actions: {}, rows: [] };
  for (const e of events || []) {
    const d = (typeof e.data === 'string' ? safeJson(e.data) : e.data) || {};
    if (e.kind === 'resource_alert') {
      r.alerts++; r.byKind[d.kind] = (r.byKind[d.kind] || 0) + 1;
      for (const t of d.types || [d.type]) if (t) r.byType[t] = (r.byType[t] || 0) + 1;
      if (d.top && d.top.name) r.top[d.top.name] = (r.top[d.top.name] || 0) + 1;
      const sid = e.sessionId ?? e.session_id;
      r.rows.push({ t: e.t, session: names(sid) || sid, kind: d.kind, types: d.types || [d.type], cpuPct: d.cpuPct ?? null, memMB: d.memMB ?? null, growMB: d.growMB ?? null, top: d.top ? `${d.top.name}${d.top.pid ? ` (${d.top.pid})` : ''}` : null, state: d.state || null });
    } else if (e.kind === 'resource_alert_end') { r.ends++; if (Number.isFinite(d.ms)) r.endMs.push(d.ms); }
    else if (e.kind === 'resource_action') { const k = `${d.action}:${d.ok ? 'ok' : d.why || 'fail'}`; r.actions[k] = (r.actions[k] || 0) + 1; }
  }
  r.endMs.sort((a, b) => a - b);
  r.medianEndMs = r.endMs.length ? r.endMs[Math.floor(r.endMs.length / 2)] : null;
  delete r.endMs;
  r.rows.sort((a, b) => a.t - b.t);
  return r;
}
function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }
const apiErr = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

// 카드 글(판 언어). 창은 guard 칸으로 다시 그린다. 이 글은 휴대폰 옛 창·atrium todo --list용
const fmtMB = (m) => (m >= 1024 ? `${(m / 1024).toFixed(1)}GB` : `${Math.round(m)}MB`);
export function cardText(name, g, lang = 'en') {
  const ko = lang === 'ko';
  const bits = g.reasons.filter((r) => r.type !== 'cpu').map((r) => r.type === 'mem' ? (ko ? `메모리 ${fmtMB(r.memMB)}` : `memory ${fmtMB(r.memMB)}`)
    : (ko ? `메모리 ${fmtMB(r.fromMB)} → ${fmtMB(r.toMB)} 계속 늘어남` : `memory growing ${fmtMB(r.fromMB)} → ${fmtMB(r.toMB)}`));
  const top = g.top ? (ko ? ` · 가장 무거운 프로세스 ${g.top.name} (PID ${g.top.pid})` : ` · heaviest process ${g.top.name} (PID ${g.top.pid})`) : '';
  return ko ? `@${name} 폭주 의심: 쉬는 중인데 ${bits.join(', ')}${top}` : `@${name} may be running away: idle but ${bits.join(', ')}${top}`;
}

export class ResourceGuard {
  // b: 백엔드(sessions, store, decisions, sleeper, adapter, log), monitor: ResourceMonitor, proc: ProcControl, settings: () => 판 설정
  constructor(b, { monitor, proc, settings = () => ({}), now = () => Date.now(), setPriority = setPrio, getPriority = getPrio, pcRule = PC_RULE } = {}) {
    Object.assign(this, { b, monitor, proc, settings, now, setPriority, getPriority, pcRule });
    this.hist = new Map(); // 세션 → 표본[]
    this.alerts = new Map(); // 세션 → { kind, reasons, since, top, carded, cardId, state }
    this.mute = new Map(); // 세션 → 이때까지 카드를 만들지 않는다
    this.paused = new Map(); // 세션 → { at, procs: [{ pid, created, name }] } (판 기록 meta guardPaused에도)
    this.resumedAt = new Map(); // 세션 → 다시 돌린 때(그 전에 시작한 측정 구간은 버린다)
    this.lowered = 0; // 이번 실행에서 낮춘 수
    this.transitSeen = new Map(); // P348: 세션 → 전환을 마지막으로 본 때
    this.lastStepAt = null; // P348: 앞 측정 때(사이가 길면 PC가 잠들었다 깨어남)
    this.systemHoldUntil = 0; // P348: 이때까지 판 전체 판정을 쉰다
    this.held = 0; // P348: 전환이라 판정을 쉰 줄 수(이번 실행)
    this.pc = { ...PC_IDLE }; // P392: PC 전체 CPU 100% 판정 상태(pcStep)
    this.pcCard = null; // P392: 열린 PC 카드 ID
    this.pcView = null; // P392: 창에 보낼 지금 값 { since, ms, pct, top, card }
    try { const p = b.store.getMeta('guardPaused') || {}; for (const [sid, v] of Object.entries(p)) if (v && Array.isArray(v.procs)) this.paused.set(sid, v); } catch {}
    this.lowerWas = (() => { try { return !!b.store.getMeta('guardLowered'); } catch { return false; } })(); // 앞 실행이 낮춰 둔 채인가(끔이면 되돌린다)
  }
  cfg() { let st = {}; try { st = this.settings() || {}; } catch {} return guardConfig(st); }
  canPause() { return !!(this.proc && this.proc.available()); }
  // 다음 측정 간격: 후보·경보가 있으면 FAST_MS
  nextDelay() {
    const cfg = this.cfg();
    if (!cfg.detect) return null;
    for (const [sid, h] of this.hist) if (!this.paused.has(sid) && (this.alerts.has(sid) || nearAlert(h, cfg))) return FAST_MS;
    if (this.pc.since != null || this.pc.open) return FAST_MS; // P392: PC 100%가 이어지는 중이거나 카드가 열렸다
    return null;
  }
  savePaused() { try { this.b.store.setMeta('guardPaused', Object.fromEntries(this.paused)); } catch {} }
  dec() { return this.b.decisions || null; }
  openCard(sid) { const d = this.dec(); if (!d) return null; return d.store().openDecisions(sid).find((x) => x.kind === 'guard') || null; }

  // ---------- 측정마다 ----------
  async step(snap, mon = this.monitor) {
    const cfg = this.cfg();
    const now = snap.at || this.now();
    const live = new Set();
    // P348: PC가 잠들었다 깨어났다(측정 사이가 길다) → 판 전체를 잠깐 판정하지 않는다
    if (this.lastStepAt != null && now - this.lastStepAt > SYSTEM_GAP_MS) { this.systemHoldUntil = now + TRANSIT_GRACE_MS; this.pc = { ...this.pc, since: null, n: 0 }; try { this.b.log(`resources: ${Math.round((now - this.lastStepAt) / 1000)}s since the last sample (PC sleep?), not judging for ${TRANSIT_GRACE_MS / 1000}s`); } catch {} }
    this.lastStepAt = now;
    for (const row of snap.sessions || []) {
      const sid = row.sessionId; live.add(sid);
      const s = this.b.sessions.get(sid);
      const h = this.hist.get(sid) || [];
      this.hist.set(sid, h);
      const p = this.paused.get(sid);
      if (p) { const a = this.alerts.get(sid); row.guard = { ...(a ? this.view(a) : { kind: 'suspect', reasons: [], since: p.at, top: null }), paused: { at: p.at } }; continue; } // 멈춘 동안의 표본은 넣지 않는다
      // 다시 돌린 직후: 측정 구간이 다시 돌리기 전에 시작했으면(멈춘 시간이 섞인 CPU) 넣지도 판정하지도 않고 경보를 그대로 둔다
      const back = this.resumedAt.get(sid);
      if (back && now - ((snap.cpu && snap.cpu.spanMs) || 0) < back) { const a = this.alerts.get(sid); if (a) row.guard = this.view(a); continue; }
      if (back) this.resumedAt.delete(sid);
      // P348: 전환 중·뒤에는 표본을 쌓지 않고 기록을 비운다(끝난 뒤부터 센다). 이미 있던 경보는 그대로 보인다
      if (row.transit) this.transitSeen.set(sid, now);
      const hold = now < this.systemHoldUntil ? { what: 'system', until: this.systemHoldUntil } : transitHold(row, now, this.transitSeen.get(sid));
      if (hold) { h.length = 0; this.held++; row.hold = hold; const a = this.alerts.get(sid); if (a) row.guard = this.view(a); continue; }
      h.push(sampleOf(row, snap)); trimHist(h, cfg, now);
      if (!cfg.detect || row.suspect) { this.endAlert(sid, row.suspect ? 'suspect_tree' : 'off'); continue; }
      const reasons = judge(h, cfg, now);
      if (!reasons.length) { this.endAlert(sid, 'resolved'); continue; }
      const kind = kindOf(row.kind === SHELL || (s && s.kind === SHELL), row.state, !!row.bgOnly, reasons, cfg);
      let a = this.alerts.get(sid);
      const fresh = !a;
      const was = a ? a.kind : null;
      if (!a) { a = { since: now, carded: false, cardId: null }; this.alerts.set(sid, a); }
      Object.assign(a, { kind, reasons, top: topOf(row, reasons), state: row.state, bgOnly: !!row.bgOnly, memMB: row.memMB, cpuPct: row.cpuPct });
      const instantOnly = reasons.every((r) => r.instant);
      if (fresh || (was === 'heavy' && kind === 'suspect') || (a.instantOnly && !instantOnly)) this.logAlert(sid, a, row); // P348: 곧바로 단 배지가 지속 기준이 되면 한 번 더
      a.instantOnly = instantOnly;
      // 카드: 의심이면 한 장(같은 폭주 동안 한 번). 그 뒤 잠깐 일하는 중(무거움)이 되어도 폭주가 이어지는 동안은 닫지 않는다(풀리면 endAlert가 닫는다)
      const open = this.openCard(sid);
      if (open && !a.cardId) a.cardId = open.id; // 판이 다시 떴을 때 열린 카드를 이어 받는다
      if (kind === 'suspect' && mayCard(a, { detect: cfg.detect, mutedUntil: this.mute.get(sid) || 0, now, open: !!open })) this.makeCard(s, a);
      row.guard = this.view(a);
    }
    for (const sid of [...this.hist.keys()]) if (!live.has(sid)) { this.hist.delete(sid); this.transitSeen.delete(sid); this.endAlert(sid, 'gone'); }
    for (const sid of [...this.paused.keys()]) if (!this.b.sessions.has(sid)) { this.paused.delete(sid); this.savePaused(); }
    this.closeOrphans();
    this.stepPc(snap, cfg, mon, now); // P392
    this.sweepPriority(cfg, mon && mon.trees ? mon.trees : new Map(), snap);
  }
  // P392: PC 전체 CPU 100% 판 카드
  openPcCard() { const d = this.dec(); if (!d) return null; return d.store().openDecisions(PC_SID).find((x) => x.kind === 'guard') || null; }
  stepPc(snap, cfg, mon, now) {
    const open = this.openPcCard();
    if (!this.pc.open && open) { this.pc = { ...this.pc, open: true }; this.pcCard = open.id; } // 판이 다시 떴을 때 열린 카드를 이어 받는다(풀리면 닫는다)
    if (this.pc.open && !open) { this.pc = { ...this.pc, open: false, below: null, quietUntil: Math.max(this.pc.quietUntil || 0, now + PC_RULE.quietMs) }; this.pcCard = null; } // 사람이 닫았다(무시·묻지 않기)
    if (!cfg.detect) { if (open) this.closePc(open, 'off', now, false); this.pc = { ...PC_IDLE, quietUntil: this.pc.quietUntil }; this.pcView = null; snap.pcCpu = undefined; return; }
    const cpu = snap.cpu || {};
    const hold = now < this.systemHoldUntil;
    const { st, act } = hold ? { st: { ...this.pc, since: null, n: 0 }, act: null } : pcStep(this.pc, { at: now, pct: cpu.systemPct, spanMs: cpu.spanMs }, this.pcRule);
    this.pc = st;
    const top = () => pcTopOf(cpu.top, (mon && mon.trees) || new Map(), (sid) => { const s = this.b.sessions.get(sid); return s ? s.name : null; }).slice(0, PC_RULE.top);
    if (act === 'open') this.makePcCard({ pct: cpu.systemPct, since: st.since, ms: now - st.since, top: top() }, now);
    else if (act === 'close' && open) this.closePc(open, 'resolved', now, true);
    if (st.since != null || st.open) { this.pcView = { since: st.since, ms: st.since != null ? now - st.since : null, pct: cpu.systemPct ?? null, top: top(), ...(this.pcCard ? { card: this.pcCard } : {}) }; snap.pcCpu = this.pcView; }
    else { this.pcView = null; }
  }
  makePcCard(g0, now) {
    const d = this.dec();
    if (!d) return null;
    let lang = 'en'; try { lang = (this.settings() || {}).language || 'en'; } catch {}
    const g = { scope: 'pc', pct: g0.pct, since: g0.since, ms: g0.ms, top: g0.top, at: now };
    const card = d.store().addDecision({ sessionId: PC_SID, name: 'PC', question: pcCardText(g, lang), options: [], createdAt: now, kind: 'guard', guard: g });
    this.pcCard = card.id;
    this.b.store.addEvent(PC_SID, 'resource_alert', { kind: 'pc', type: 'system_cpu', types: ['system_cpu'], cpuPct: g.pct, memMB: null, growMB: null, ms: g.ms, top: g.top[0] ? { name: g.top[0].name, pid: g.top[0].pid, cpuPct: g.top[0].cpuPct, prio: g.top[0].prio, session: g.top[0].session } : null, tops: g.top.map((t) => ({ name: t.name, cpuPct: t.cpuPct, prio: t.prio, board: !!t.sessionId })), state: null });
    this.b.store.addEvent(PC_SID, 'decision_todo', { id: card.id, kind: 'guard', by: 'board', scope: 'pc' });
    this.b.log(`resource alert PC cpu=${g.pct}% for ${Math.round(g.ms / 1000)}s top=${g.top.map((t) => `${t.name}(${t.pid},${t.cpuPct}%,prio ${t.prio},${t.session || 'outside'})`).join(' ')}`);
    d.changed();
    try { d.push({ sessionId: PC_SID, name: 'PC' }, card); } catch {}
    return card;
  }
  closePc(card, via, now, quiet) {
    const since = this.pc.since;
    this.closeCard(card, via);
    this.b.store.addEvent(PC_SID, 'resource_alert_end', { kind: 'pc', ms: card.guard && card.guard.since ? now - card.guard.since : since != null ? now - since : null, by: via });
    this.pcCard = null;
    if (quiet) this.pc = { ...this.pc, open: false, below: null, quietUntil: Math.max(this.pc.quietUntil || 0, now + PC_RULE.quietMs) };
  }
  view(a) { return { kind: a.kind, reasons: a.reasons, since: a.since, top: a.top, ...(a.bgOnly ? { bgOnly: true } : {}), ...(a.cardId ? { card: a.cardId } : {}) }; }
  logAlert(sid, a, row) {
    const g = (t) => a.reasons.find((r) => r.type === t);
    const data = { kind: a.kind, ...(a.reasons.every((r) => r.instant) ? { instant: true } : {}), type: a.reasons[0].type, types: a.reasons.map((r) => r.type), cpuPct: g('cpu') ? g('cpu').pct : null, memMB: row.memMB ?? null, growMB: g('grow') ? Math.round(g('grow').toMB - g('grow').fromMB) : null, top: a.top ? { name: a.top.name, pid: a.top.pid, cpuPct: a.top.cpuPct, memMB: a.top.memMB, agent: a.top.agent } : null, state: row.state, ...(row.bgOnly ? { bgOnly: true } : {}) };
    this.b.store.addEvent(sid, 'resource_alert', data);
    this.b.log(`resource alert ${row.name} ${a.kind} ${data.types.join('+')} cpu=${data.cpuPct ?? '-'}% mem=${data.memMB ?? '-'}MB top=${a.top ? `${a.top.name}(${a.top.pid})` : '-'} state=${row.state}`);
  }
  endAlert(sid, by) {
    const a = this.alerts.get(sid);
    if (!a) return;
    this.alerts.delete(sid);
    this.b.store.addEvent(sid, 'resource_alert_end', { kind: a.kind, ms: this.now() - a.since, by });
    const open = this.openCard(sid);
    if (open) this.closeCard(open, by);
  }
  makeCard(s, a) {
    const d = this.dec();
    if (!d || !s) return null;
    let lang = 'en'; try { lang = (this.settings() || {}).language || 'en'; } catch {}
    const g = { kind: a.kind, reasons: a.reasons, top: a.top, state: a.state, ...(a.bgOnly ? { bgOnly: true } : {}), at: this.now() };
    const name = s.name;
    const card = d.store().addDecision({ sessionId: s.sessionId, name, question: cardText(name, g, lang), options: [], createdAt: this.now(), kind: 'guard', guard: g });
    a.carded = true; a.cardId = card.id;
    this.b.store.addEvent(s.sessionId, 'decision_todo', { id: card.id, kind: 'guard', by: 'board' });
    d.changed();
    try { d.push(s, card); } catch {}
    return card;
  }
  closeCard(card, via, state = 'closed') {
    const d = this.dec();
    if (!d || !card) return;
    const r = d.store().endDecision(card.id, { state, via: `guard_${via}` });
    if (!r) return;
    this.b.store.addEvent(card.sessionId, 'decision_end', { id: card.id, state, via: `guard_${via}`, kind: 'guard' });
    d.changed();
  }
  // 경보도 일시정지도 없는 세션의 열린 폭주 카드(판이 다시 떴을 때 남은 것)
  closeOrphans() {
    const d = this.dec();
    if (!d) return;
    for (const c of d.store().openDecisions()) if (c.kind === 'guard' && c.sessionId !== PC_SID && c.sessionId !== LANE_SID && !isLaneCard(c) && !this.alerts.has(c.sessionId) && !this.paused.has(c.sessionId)) this.closeCard(c, 'resolved');
  }

  // ---------- B. 우선순위 ----------
  sweepPriority(cfg, trees, snap) {
    const ok = new Map([...trees].filter(([sid]) => { const r = (snap.sessions || []).find((x) => x.sessionId === sid); return r && !r.suspect; }));
    if (cfg.lower) {
      let n = 0;
      for (const p of priorityTargets(ok, 'lower')) if (this.setPriority(p.pid, 'below')) n++;
      if (n) { this.lowered += n; if (!this.lowerWas) { this.lowerWas = true; try { this.b.store.setMeta('guardLowered', true); } catch {} } this.b.log(`priority: lowered ${n} board session process(es) to below normal`); }
    } else if (this.lowerWas) {
      let n = 0;
      for (const p of priorityTargets(ok, 'restore')) if (this.setPriority(p.pid, 'normal')) n++;
      this.lowerWas = false; try { this.b.store.setMeta('guardLowered', false); } catch {}
      this.b.log(`priority: restored ${n} board session process(es) to normal`);
    }
  }
  // 패널이 생기거나 바뀌었다(에이전트 띄우기·되살리기·셸 남기기): 뿌리 프로세스를 곧바로 낮춘다(그 뒤 자식은 등급을 물려받는다)
  async onPane(paneId) {
    if (!paneId || !this.cfg().lower || !this.b.adapter || !this.b.adapter.processInfo) return false;
    const info = await this.b.adapter.processInfo(paneId).catch(() => null);
    const pid = info && info.shell_pid;
    if (!pid || this.getPriority(pid) !== 0) return false; // 0 = 보통. 이미 다른 등급이면 두지 않는다
    const ok = this.setPriority(pid, 'below');
    if (ok && !this.lowerWas) { this.lowerWas = true; try { this.b.store.setMeta('guardLowered', true); } catch {} }
    return ok;
  }
  // 설정이 바뀌었다: 우선순위 끔이면 곧바로 한 번 잰다(되돌리기)
  onSettings() { if (!this.cfg().lower && this.lowerWas && this.monitor) this.monitor.sample().catch(() => {}); }

  // ---------- 사람의 동작 ----------
  // 그 세션의 지금 나무(표를 새로 읽는다). → { tree, shell, claude } | 까닭으로 던짐
  async freshTree(s) {
    if (!s || !s.paneId) throw apiErr('no_pane', 'That session has no terminal.');
    const [table, info] = await Promise.all([this.monitor.readTable(), this.b.adapter.processInfo(s.paneId).catch(() => null)]);
    if (!table) throw apiErr('no_table', 'Could not read the process table.');
    const shell = info && info.shell_pid;
    if (!shell) throw apiErr('no_pane', 'Could not find the terminal process of that session.');
    const tree = descendants(table.procs, shell);
    const others = [];
    for (const [sid, t] of (this.monitor.trees || new Map())) if (sid !== s.sessionId && t && t[0]) others.push(t[0].pid);
    const bad = suspectTree(tree, others);
    if (bad) throw apiErr('suspect_tree', `The process tree of that session looks wrong (${bad}); nothing was touched.`);
    const claude = info && (info.foreground_processes || []).find((p) => /claude/i.test(p.name || ''));
    return { tree, shell, claude: claude ? claude.pid : null, table };
  }
  record(sid, action, data) {
    this.b.store.addEvent(sid, 'resource_action', { action, ...data });
    this.b.log(`resource action ${action} ${this.b.sessions.get(sid) ? this.b.sessions.get(sid).name : sid} ok=${!!data.ok}${data.why ? ` why=${data.why}` : ''}${data.name ? ` ${data.name}(${data.pid})` : ''}`);
  }
  // p: { id(카드) | session, action, pid?, created? }
  async act(p = {}) {
    const action = String(p.action || '');
    if (!ACTIONS.includes(action)) throw apiErr('bad_request', `action is one of ${ACTIONS.join(', ')}`);
    const d = this.dec();
    const card = p.id != null && d ? d.store().getDecision(p.id) : null;
    if (card && isLaneCard(card)) throw apiErr('bad_request', 'A lane card has no resource actions; open the lane or dismiss the card.'); // P501
    if (card && card.sessionId === PC_SID) return this.actPc(card, action); // P392
    const sid = card ? card.sessionId : p.session ? (this.b.resolve ? this.b.resolve(p.session).sessionId : String(p.session)) : null;
    const s = sid ? this.b.sessions.get(sid) : null;
    if (!s) throw apiErr('not_found', 'That session is not on the board.');
    const out = await this['_' + action](s, p, card);
    this.refresh();
    return out;
  }
  // P392: PC 카드는 30분 묻지 않기만 받는다(가기는 창이 한다)
  actPc(card, action) {
    if (action !== 'mute') throw apiErr('bad_request', 'The PC card only takes mute.');
    const now = this.now();
    if (card.state === 'open') this.closeCard(card, 'mute', 'ignored');
    this.pc = { ...this.pc, open: false, below: null, quietUntil: Math.max(this.pc.quietUntil || 0, now + MUTE_MS) };
    this.pcCard = null;
    this.b.store.addEvent(PC_SID, 'resource_action', { action: 'mute', ok: true, until: now + MUTE_MS, scope: 'pc' });
    this.refresh();
    return { ok: true, action: 'mute', until: now + MUTE_MS };
  }
  async _kill(s, p, card) {
    const g = card && card.guard ? card.guard : {};
    const a = this.alerts.get(s.sessionId);
    const pid = Number(p.pid ?? (g.top && g.top.pid) ?? (a && a.top && a.top.pid));
    const created = p.created ?? (g.top && Number(g.top.pid) === pid ? g.top.created : null) ?? (a && a.top && Number(a.top.pid) === pid ? a.top.created : null);
    if (!Number.isInteger(pid) || pid <= 0) throw apiErr('bad_request', 'Which process? (pid)');
    const t = await this.freshTree(s);
    const v = verifyTarget(t.tree, pid, created);
    if (!v.proc) { this.record(s.sessionId, 'kill', { pid, ok: false, why: v.why }); throw apiErr(v.why, v.why === 'pid_reused' ? 'That process already ended (its PID now belongs to another process). Nothing was touched.' : 'That process is no longer in this session. Nothing was touched.'); }
    if (pid === Number(t.shell) || (t.claude && pid === Number(t.claude))) { this.record(s.sessionId, 'kill', { pid, name: v.proc.name, ok: false, why: 'agent_process' }); throw apiErr('agent_process', 'That is the agent itself. Put the session to sleep instead (the conversation is kept).'); }
    // 그 프로세스와 그 아래(모두 세션 나무 안). 자식 먼저
    const sub = descendants(t.table.procs, pid).filter((x) => t.tree.some((y) => y.pid === x.pid)).reverse();
    let res = await this.proc.call('kill', sub).catch(() => null);
    if (!res) { res = new Map(); for (const x of sub) { try { process.kill(x.pid); res.set(x.pid, 'ok'); } catch { res.set(x.pid, 'failed'); } } } // 도우미가 없으면 방금 확인한 나무로
    const ok = res.get(pid) === 'ok';
    this.record(s.sessionId, 'kill', { pid, name: v.proc.name, ok, n: sub.length, why: ok ? null : res.get(pid) || 'failed' });
    if (!ok) throw apiErr('kill_failed', `Could not end ${v.proc.name} (${res.get(pid) || 'failed'}).`);
    return { ok: true, action: 'kill', pid, name: v.proc.name, ended: [...res.values()].filter((x) => x === 'ok').length };
  }
  async _pause(s) {
    if (this.paused.has(s.sessionId)) return { ok: true, action: 'pause', already: true };
    if ((await this.proc.ensure()) !== 'ready') throw apiErr('no_helper', 'Pausing is not available on this PC (no csc.exe to build the helper).');
    const t = await this.freshTree(s);
    const procs = t.tree.filter((x) => Number.isFinite(x.created)).map((x) => ({ pid: x.pid, created: x.created, name: x.name }));
    const res = await this.proc.call('suspend', procs);
    const done = procs.filter((x) => res && res.get(x.pid) === 'ok');
    if (!done.length) { this.record(s.sessionId, 'pause', { ok: false, why: 'suspend_failed', n: procs.length }); throw apiErr('pause_failed', 'Could not pause that session.'); }
    const at = this.now();
    this.paused.set(s.sessionId, { at, procs: done }); this.savePaused();
    const card = this.openCard(s.sessionId);
    if (card) this.setCardGuard(card, { ...(card.guard || {}), paused: { at } });
    this.record(s.sessionId, 'pause', { ok: true, n: done.length, of: procs.length, name: (this.alerts.get(s.sessionId) || {}).top ? this.alerts.get(s.sessionId).top.name : null });
    return { ok: true, action: 'pause', n: done.length };
  }
  async resumeSession(s, why = 'resume') {
    const p = this.paused.get(s.sessionId);
    if (!p) return { ok: true, action: 'resume', already: true };
    const res = await this.proc.call('resume', p.procs).catch(() => null);
    const n = p.procs.filter((x) => res && res.get(x.pid) === 'ok').length;
    this.paused.delete(s.sessionId); this.savePaused();
    this.resumedAt.set(s.sessionId, this.now()); // 멈추기 전 표본에 이어 잰다(같은 폭주면 카드와 경보가 그대로 간다)
    const card = this.openCard(s.sessionId);
    if (card) { const g = { ...(card.guard || {}) }; delete g.paused; this.setCardGuard(card, g); }
    this.record(s.sessionId, 'resume', { ok: !!res, n, of: p.procs.length, why: why === 'resume' ? null : why });
    return { ok: true, action: 'resume', n };
  }
  async _resume(s) { return this.resumeSession(s, 'resume'); }
  async _sleep(s, p, card) {
    if (!this.b.sleeper) throw apiErr('no_sleep', 'Sleep is not available.');
    if (this.paused.has(s.sessionId)) await this.resumeSession(s, 'before_sleep');
    try { await this.b.sleeper.sleep(s, { by: 'hand', mode: 'hand', scope: 'session' }); }
    catch (e) {
      this.record(s.sessionId, 'sleep', { ok: false, why: e.code || 'failed' });
      // 뒤 일만 도는 세션(판 상태 working·뒤 셸)은 절전 규칙이 막는다: 끄기를 권한다
      if (/^sleep_(not_ready|background|working)$/.test(String(e.code || ''))) throw apiErr(e.code, 'This session still has background work running, so it cannot sleep now. End that process first (or pause the session).');
      throw e;
    }
    this.record(s.sessionId, 'sleep', { ok: true });
    const c = card && card.state === 'open' ? card : this.openCard(s.sessionId);
    if (c) this.closeCard(c, 'sleep', 'answered');
    this.endAlert(s.sessionId, 'sleep');
    return { ok: true, action: 'sleep' };
  }
  async _mute(s, p, card) {
    const until = this.now() + MUTE_MS;
    this.mute.set(s.sessionId, until);
    const c = card && card.state === 'open' ? card : this.openCard(s.sessionId);
    if (c) this.closeCard(c, 'mute', 'ignored');
    this.record(s.sessionId, 'mute', { ok: true, until });
    return { ok: true, action: 'mute', until };
  }
  // 잠재우기 전(sleep.mjs): 멈춘 세션은 먼저 다시 돌린다(멈춘 claude는 /exit를 받지 못한다)
  async beforeSleep(s) { if (this.paused.has(s.sessionId)) await this.resumeSession(s, 'before_sleep').catch(() => {}); }
  setCardGuard(card, g) { const d = this.dec(); if (!d) return; d.store().setGuard(card.id, g); d.changed(); }
  // 지금 값을 창에 다시 보낸다(동작 뒤 배지가 곧바로 바뀌게)
  refresh() {
    const last = this.monitor && this.monitor.last;
    if (!last) return;
    for (const row of last.sessions || []) {
      const a = this.alerts.get(row.sessionId); const p = this.paused.get(row.sessionId);
      if (p) row.guard = { ...(a ? this.view(a) : { kind: 'suspect', reasons: [], since: p.at, top: null }), paused: { at: p.at } };
      else if (a) row.guard = this.view(a); else delete row.guard;
    }
    last.guard = this.status();
    if (this.pcView) last.pcCpu = { ...this.pcView, ...(this.pcCard ? { card: this.pcCard } : { card: undefined }) }; else delete last.pcCpu; // P392
    try { this.b.api.broadcast('resources', last); } catch {}
  }
  status() { const cfg = this.cfg(); return { detect: cfg.detect, lower: cfg.lower, canPause: this.canPause(), lowered: this.lowered }; }
  // 며칠치 보고
  report(p = {}) {
    const days = Math.max(1, Math.min(90, Number(p.days) || 7));
    const since = this.now() - days * 86400_000;
    const ev = this.b.store.eventsAfter(since, ['resource_alert', 'resource_alert_end', 'resource_action'], 100000);
    const names = (id) => { const s = this.b.sessions.get(id) || (this.b.store.getSession ? this.b.store.getSession(id) : null); return s ? s.name : null; };
    return { days, since, cfg: this.cfg(), pc: PC_RULE, ...reportOf(ev, names) }; // P392: pc = PC 전체 CPU 100% 기준
  }
  handlers() {
    return {
      'guard.act': (p) => this.act(p),
      'guard.report': (p) => this.report(p),
      'guard.status': () => this.status(),
    };
  }
}
