// P415: 토큰 사용량 고치기 한 번(worker thread). 캐시 파일을 읽고(깨졌거나 옛 꼴이면 처음부터), 하네스 기록을 최근 것부터 늘어난 만큼 읽고
//   (token-usage-read.mjs scanAll: 조각마다 쉬어 디스크·CPU를 다 쓰지 않는다), 중간 합(partial)을 2초마다, 캐시를 15초마다(임시 파일 → 이름 바꾸기) 남기고,
//   끝나면 기간별 보기(viewOf)를 판에 돌려준다. 판이 'stop'을 보내면 다음 파일 사이에서 멈추고 캐시를 쓴 뒤 끝난다(읽은 데까지는 다음에 이어 읽는다).
//   판 주 스레드는 메시지만 받는다
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { parentPort, workerData } from 'node:worker_threads';
import { scanAll, viewOf } from './token-usage-read.mjs';

const { homes, cacheFile, now, sliceMs, pauseMs } = workerData;
let stop = false;
parentPort.on('message', (m) => { if (m && m.type === 'stop') stop = true; });
let heapPeak = 0, rssPeak = 0;
// worker의 V8 힙(+ 버퍼 같은 바깥 메모리) 정점과 판 프로세스 전체 RSS 정점(판 몫 포함)
const heapNow = () => { const h = v8.getHeapStatistics(); heapPeak = Math.max(heapPeak, h.used_heap_size + (h.external_memory || 0)); rssPeak = Math.max(rssPeak, process.memoryUsage.rss()); };
const cpu0 = typeof process.threadCpuUsage === 'function' ? process.threadCpuUsage() : null;
const save = (cache) => {
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  const tmp = cacheFile + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache));
  fs.renameSync(tmp, cacheFile);
};
try {
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch {}
  const t = now || Date.now();
  const r = await scanAll(cache, homes, {
    now: t, ...(sliceMs != null ? { sliceMs } : {}), ...(pauseMs != null ? { pauseMs } : {}),
    shouldStop: () => stop,
    onProgress: (p) => { heapNow(); parentPort.postMessage({ type: 'progress', ...p }); },
    onPartial: (c, p) => parentPort.postMessage({ type: 'partial', view: viewOf(c, t), ...p }),
    onSave: (c) => { try { save(c); } catch {} },
  });
  heapNow();
  if (r.changed || !cache) save(r.cache);
  const cpu = cpu0 ? process.threadCpuUsage(cpu0) : null;
  parentPort.postMessage({ type: 'done', view: viewOf(r.cache, t), files: r.files, done: r.done, ms: r.ms, stopped: r.stopped, cpuMs: cpu ? Math.round((cpu.user + cpu.system) / 1000) : null, heapPeakMB: Math.round(heapPeak / 1e6), rssPeakMB: Math.round(rssPeak / 1e6) });
} catch (e) {
  parentPort.postMessage({ type: 'error', error: String((e && e.message) || e).slice(0, 300) });
}
