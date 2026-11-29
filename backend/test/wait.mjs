// P405: 시험이 사건을 기다리는 길의 한 원본(until 상한, setImmediate 비우기).
// 파일마다 until(fn, 5000)을 따로 두었더니, 전체 시험(파일 여럿이 함께 돈다)에 다른 워커의 시험·빌드가 겹쳐 PC가 바쁠 때
// 진짜 git을 부르는 merger 흐름 시험(P267·P321·P369)이 5초 상한을 넘겨 'until: 시간 초과'로 떨어지고, 그 파일만 다시 돌리면 통과했다
// (P347·P393~P399 기록). 상한은 기다리는 조건이 참이 되는 순간 끝나므로, 넉넉히 잡아도 통과하는 시험은 느려지지 않고 단언도 그대로다.
// 상한을 바꿀 일이 있으면 여기 한 곳만 고친다.
export const UNTIL_MS = 30000;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// fn(동기·비동기)이 참을 돌려줄 때까지 10ms마다 본다 → 그 값. UNTIL_MS를 넘기면 무엇을 기다렸는지 적어 던진다.
export async function until(fn) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > UNTIL_MS) throw new Error('until: 시간 초과(' + UNTIL_MS + 'ms): ' + String(fn).slice(0, 160));
    await tick(10);
  }
}

// 이미 걸어 둔 setImmediate 일을 다 돌린 뒤에 돌아온다(FIFO).
// 'setImmediate로 미룬 알림이 갔다'를 tick(5)로 기다리면, 바쁜 PC에서 5ms 시계가 같은 timers 단계 안에서 먼저 울려
// 알림이 가기 전에 단언했다(P384 '하위 질문 → 부모 알림' 0 !== 1). setImmediate 차례는 시계와 달리 부하에 흔들리지 않는다.
export async function flush(n = 2) { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); }
