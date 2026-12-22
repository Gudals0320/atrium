// 도구 실행 기록 지우기: 판 사건 표(events)에서 TOOL_EVENT_DAYS보다 오래된 도구 실행 hook과 터미널 상태 기록만 지운다(무엇을 지우는지는 store.mjs trimToolEvents 한 곳).
// 지시·답·전달·보고·상태 바뀜·결정·자원·git 기록은 그대로 둔다. 오래된 것을 읽는 기능은 그쪽만 읽는다(검색, 자리를 비운 사이 바뀐 것, 자원 보고, 사람 턴).
// - 주 스레드에서 id 차례로 조금씩 지운다. 한 번에 TARGET_MS쯤 걸리게 묶음 크기를 맞추고, 오래 걸렸으면(디스크가 바쁨) 한참 쉰다. 판이 바쁠 때는 건너뛴다
// - 어디까지 봤는지는 지우기와 같은 트랜잭션으로 meta eventsTrim에 적어, 백엔드가 다시 떠도 이어서 한다
// - 빈 쪽은 SQLite가 새 기록에 다시 쓴다. 파일은 줄이지 않는다: VACUUM은 표 전체를 다시 쓰는 동안 판 DB를 잠그는데, 업데이트는 몇 초 안에 새 백엔드가 떠야 해서 안전한 때가 없다
import { performance } from 'node:perf_hooks';
import { runJob } from './loop-watch.mjs';

export const TOOL_EVENT_DAYS = 14;
const DAY = 86400_000;
const TARGET_MS = 8, SLOW_MS = 30; // 묶음 하나에 바라는 시간, 이보다 걸리면 쉰다
const SIZE = { first: 100, min: 50, max: 2000 }; // 한 묶음이 보는 id 수
const START_MS = 5 * 60_000, STEP_MS = 500, BUSY_MS = 5000, SLOW_WAIT_MS = 60_000, IDLE_MS = 6 * 3600_000;
const QUIET_ELU = 0.4; // 앞 확인 뒤로 주 스레드가 일한 비율이 이보다 크면 바쁜 것

export class EventTrim {
  constructor({ store, log = () => {}, now = () => Date.now(), clock = () => performance.now(), quiet = null }) {
    this.store = store; this.log = log; this.now = now; this.clock = clock;
    this.size = SIZE.first; this.timer = null; this.stopped = false; this.deleted = 0; this.worst = 0;
    this.quiet = quiet || (() => { const u = performance.eventLoopUtilization(); const d = this.elu ? performance.eventLoopUtilization(u, this.elu) : null; this.elu = u; return !!d && d.utilization < QUIET_ELU; });
  }
  start(ms = START_MS) { this.later(ms); return this; }
  stop() { this.stopped = true; clearTimeout(this.timer); }
  later(ms) {
    if (this.stopped) return;
    this.timer = setTimeout(() => { let next = IDLE_MS; try { next = runJob('timer event trim', () => this.step()); } catch (e) { this.log(`event trim error ${e.stack}`); } this.later(next); }, ms);
    if (this.timer.unref) this.timer.unref();
  }
  // 한 묶음. 다음 묶음까지 기다릴 시간(ms)을 돌려준다
  step() {
    if (!this.quiet()) return BUSY_MS;
    const t = this.clock();
    const r = this.store.trimToolEvents(this.now() - TOOL_EVENT_DAYS * DAY, this.size);
    const ms = this.clock() - t;
    this.deleted += r.deleted; this.worst = Math.max(this.worst, ms);
    if (ms > TARGET_MS * 1.5) this.size = Math.max(SIZE.min, this.size >> 1); else if (ms < TARGET_MS / 2) this.size = Math.min(SIZE.max, this.size * 2);
    if (r.done) {
      if (this.deleted) this.log(`event trim: deleted ${this.deleted} tool and terminal status records older than ${TOOL_EVENT_DAYS} days (longest step ${Math.round(this.worst)}ms)`);
      this.deleted = 0; this.worst = 0;
      return IDLE_MS;
    }
    return ms > SLOW_MS ? SLOW_WAIT_MS : STEP_MS;
  }
}
