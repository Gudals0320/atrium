// P400 진단: 주 스레드가 막힌 시간(event loop 지연)과 뜰 때 단계별 시간을 판 로그에 남긴다.
// 2026-11-29 실제 판의 업데이트에서 새 백엔드가 41초 걸려 떴고(그 사이 로그 공백 21초·20초) 그동안 hook에 답하지 못했다. 다음에 어느 단계가 막는지 로그로 본다.
import { performance } from 'node:perf_hooks';

// everyMs마다 깨어 늦은 만큼을 잰다. warnMs 넘게 막혔으면 한 줄(minGapMs에 한 번까지, 그 사이 것은 다음 줄에 수와 가장 긴 값으로)
export function watchLoop({ log, everyMs = 250, warnMs = 1500, minGapMs = 10000, now = () => performance.now() }) {
  let last = now(), count = 0, worst = 0, lastLog = -Infinity;
  const t = setInterval(() => {
    const n = now(); const lag = n - last - everyMs; last = n;
    if (lag < warnMs) return;
    count++; worst = Math.max(worst, lag);
    if (n - lastLog < minGapMs) return;
    log(`event loop blocked ${Math.round(lag)}ms${count > 1 ? ` (${count} times since the last line, worst ${Math.round(worst)}ms)` : ''}`);
    lastLog = n; count = 0; worst = 0;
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
