// P400 진단: 주 스레드가 막힌 시간(event loop 지연)과 뜰 때 단계별 시간을 판 로그에 남긴다.
// 2026-11-29 실제 판의 업데이트에서 새 백엔드가 41초 걸려 떴고(그 사이 로그 공백 21초·20초) 그동안 hook에 답하지 못했다. 다음에 어느 단계가 막는지 로그로 본다.
import { performance } from 'node:perf_hooks';

// 마지막으로 시작한 작업의 이름(타이머, 판 API 동사, hook 등 이름 붙이기 쉬운 것만). 막힘은 이 표시들 사이의 가장 긴 틈에 들어 있으므로, 틈 바로 앞의 이름을 남긴다
// (긴 막힘이 풀리면 밀린 타이머들이 watchLoop보다 먼저 돌 수 있어, 그냥 마지막 이름을 쓰면 엉뚱한 것이 남는다)
const job = { name: null, startedAt: 0, returned: false, at: 0, gap: -1, before: null };
function closeGap(n) { if (n - job.at > job.gap) { job.gap = n - job.at; job.before = { name: job.name, returned: job.returned, ago: job.at - job.startedAt }; } job.at = n; }
export function beginJob(name) { const n = performance.now(); closeGap(n); job.name = name; job.startedAt = n; job.returned = false; }
// fn을 부르고 그 값을 돌려준다. returned: 곧바로 도는 부분은 끝났다(그 뒤의 막힘은 이 작업의 이어지는 부분이거나 이름 없는 일)
export function runJob(name, fn) { beginJob(name); try { return fn(); } finally { closeGap(performance.now()); job.returned = true; } }
function takeJob() { closeGap(performance.now()); const b = job.before; job.gap = -1; job.before = null; return b; }
const jobText = (j) => (j && j.name ? `, last job ${j.name}${j.returned ? ' (returned)' : ''}${j.ago >= 1 ? ` ${Math.round(j.ago)}ms earlier` : ''}` : '');

// everyMs마다 깨어 늦은 만큼을 잰다. warnMs 넘게 막혔으면 한 줄(minGapMs에 한 번까지, 그 사이 것은 다음 줄에 수와 가장 긴 값으로).
// cpu: 막힌 동안 이 프로세스(모든 스레드)가 쓴 CPU 시간. 막힌 시간과 비슷하면 판의 코드가, 훨씬 적으면 디스크나 다른 프로그램을 기다린 것이 원인이다
export function watchLoop({ log, everyMs = 250, warnMs = 1500, minGapMs = 10000, now = () => performance.now(), cpu = () => process.cpuUsage() }) {
  let last = now(), count = 0, worst = null, lastLog = -Infinity, used = cpu();
  const text = (s) => `${Math.round(s.lag)}ms, cpu ${Math.round(s.cpu)}ms${jobText(s.job)}`;
  const t = setInterval(() => {
    const n = now(); const lag = n - last - everyMs; last = n;
    const u = cpu(); const ms = (u.user + u.system - used.user - used.system) / 1000; used = u;
    const j = takeJob();
    if (lag < warnMs) return;
    const s = { lag, cpu: ms, job: j };
    count++; if (!worst || lag > worst.lag) worst = s;
    if (n - lastLog < minGapMs) return;
    log(`event loop blocked ${text(s)}${count > 1 ? ` (${count} times since the last line, worst ${worst === s ? `${Math.round(lag)}ms` : text(worst)})` : ''}`);
    lastLog = n; count = 0; worst = null;
  }, everyMs);
  if (t.unref) t.unref();
  return () => clearInterval(t);
}

// 뜰 때 단계 시계: mark(이름)는 앞 mark부터의 시간을 그 이름에 쌓는다. line()은 minMs 넘는 단계만 한 줄로
export function phaseClock(now = () => performance.now()) {
  const t0 = now(); let last = t0; const phases = [];
  return {
    mark(name) { const n = now(); phases.push([name, n - last]); last = n; },
    total: () => now() - t0,
    phases: () => phases.map(([n, ms]) => [n, Math.round(ms)]),
    line(minMs = 300) { const slow = phases.filter(([, ms]) => ms >= minMs).map(([n, ms]) => `${n} ${Math.round(ms)}`); return `start phases (ms, total ${Math.round(now() - t0)}): ${slow.length ? slow.join(', ') : 'none slow'}`; },
  };
}
