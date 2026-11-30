// P409: 끌며 굴러가 고른 긴 글의 가운데가 빠지지 않는다(lib/term-select.js WheelPacer·TermDoc lost·shellFrameAction).
// 가짜 앱은 Claude Code의 휠 가속을 흉내 낸다(P409 잰 값: 휠 사이 100ms 이상이면 휠당 3줄, 70ms면 16줄까지, 40ms면 27줄까지).
// 프레임은 16ms마다 다시 그린 화면(터미널 서버 프레임처럼 그 사이 화면은 없다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TermDoc, rangeText, WheelPacer, PACE_MARGIN, lostFrame, shellFrameAction } from '../src/renderer/lib/term-select.js';

const N = 600, COLS = 60;
const content = Array.from({ length: N }, (_, i) => 'L' + String(i + 1).padStart(3, '0') + ' spec ' + (i % 10 === 9 ? '한글 줄' : 'line') + ' ' + (i * 7919 % 1000));
// 머리줄 1 + 스크롤 영역 R줄 + 구분선·입력칸·구분선·상태 4줄
function screenAt(off, R) {
  const r = ['HEADER app'];
  for (let k = 0; k < R; k++) r.push(content[off + k] ?? '');
  r.push('─'.repeat(30), '> input', '─'.repeat(30), 'status line');
  return r.map((s) => s.padEnd(COLS));
}
// 가짜 가속 앱: 휠 하나에 움직이는 줄 수
function accelApp(R) {
  return { off: 0, lastT: -1e9, lastLines: 0, max: N - R,
    wheel(t, dir) {
      const gap = t - this.lastT;
      const plateau = gap >= 100 ? 3 : gap >= 85 ? 8 : gap >= 70 ? 16 : gap >= 55 ? 22 : 28; // 같은 사이로 굴리면 이 줄 수에 머문다
      const lines = gap >= 100 ? 3 : Math.min(plateau, this.lastLines + 4);
      this.lastT = t; this.lastLines = lines;
      this.off = Math.max(0, Math.min(this.max, this.off + dir * lines));
    } };
}
// 가장자리 밖에 붙들고(speed 줄/초) 문서 끝까지 굴린다. paced: 새 보내기(WheelPacer), 아니면 예전(40ms마다 휠 n개를 바로)
function dragToEnd({ R, speed = 90, paced = true, flick = false }) {
  const app = accelApp(R), doc = new TermDoc(screenAt(0, R)), pacer = new WheelPacer();
  let acc = 0, lost = 0, t = 0, shown = 0, endAt = null;
  for (t = 0; t < 120000; t += 5) {
    if (t % 40 === 0) {
      const want = flick ? (t % 200 === 0 ? 10 : 0) : acc + (speed / 3) * 0.04;
      const n = flick ? want : Math.trunc(want); if (!flick) acc = want - n;
      if (n) { if (paced) pacer.add(n); else { for (let k = 0; k < Math.min(n, 5); k++) app.wheel(t, 1); pacer.sent(1, t); } }
    }
    if (paced) { const dir = pacer.next(t, R - PACE_MARGIN); if (dir) app.wheel(t, dir); }
    if (t % 16 === 0 && app.off !== shown) {
      shown = app.off;
      const s = doc.update(screenAt(app.off, R), { dir: pacer.pending(t) });
      if (s.d) pacer.moved(s.d);
      if (s.lost) { lost++; pacer.moved(R); }
    }
    if (app.off === app.max && shown === app.max) { endAt = t; break; }
  }
  const text = rangeText((i) => doc.line(i), { line: 1, col: 0 }, { line: doc.top + R, col: COLS }, COLS);
  const nums = [...text.matchAll(/^L(\d{3})/gm)].map((m) => +m[1]);
  const missing = nums.reduce((a, v, i) => a + (i && v > nums[i - 1] + 1 ? v - nums[i - 1] - 1 : 0), 0);
  return { nums, missing, back: nums.filter((v, i) => i && v <= nums[i - 1]).length, lost, ms: endAt, linesPerSec: endAt ? Math.round((N - R) / (endAt / 1000)) : 0 };
}

test('예전 보내기는 가속으로 한 프레임에 영역보다 넘어가 가운데가 빠지고, lost로 알아본다(재현)', () => {
  for (const R of [10, 27]) {
    const r = dragToEnd({ R, paced: false });
    assert.ok(r.missing > 0, 'R=' + R + ' 예전 보내기는 빠져야 한다(재현): ' + JSON.stringify({ missing: r.missing }));
    assert.ok(r.lost > 0, 'R=' + R + ' 빠진 프레임을 lost로 센다');
    assert.equal(r.back, 0, 'lost 뒤 본 줄을 덮지 않는다(번호가 뒤로 가지 않는다)');
  }
});

test('불변식: 조절해 보내면 노드 크기·빠르기와 상관없이 줄 번호가 처음부터 끝까지 이어진다', () => {
  for (const R of [6, 10, 15, 27, 45]) for (const speed of [6, 42, 90]) for (const flick of [false, true]) {
    const r = dragToEnd({ R, speed, flick });
    const tag = JSON.stringify({ R, speed, flick });
    assert.equal(r.nums[0], 1, tag); assert.equal(r.nums.at(-1), N, tag);
    assert.equal(r.missing, 0, tag + ' 빠진 줄'); assert.equal(r.back, 0, tag + ' 겹친 줄');
    assert.equal(r.lost, 0, tag + ' 빠진 것이 없으면 lost도 없다(알림을 띄우지 않는다)');
  }
});

test('큰 노드에서는 겹침이 허락하는 만큼 가속을 써 가장자리 빠르기(예전 설계 90줄/초)보다 빠르다', () => {
  // 예전 실제 빠르기는 가속 덕에 설계보다 빨랐다(창 시험에서 잰 값은 기록에). 여기서는 겹침 안에서 가속을 쓰는지만 본다
  for (const R of [27, 45]) { const now = dragToEnd({ R }); assert.ok(now.linesPerSec >= 120, JSON.stringify({ R, now: now.linesPerSec })); }
  // 작은 노드는 가속이 풀리게 쉬어도 휠당 3줄은 굴러간다
  assert.ok(dragToEnd({ R: 6 }).linesPerSec >= 20);
});

test('WheelPacer: 하나씩, 움직임을 본 뒤에만, 예상이 safe를 넘으면 가속을 머물게 하거나 쉰 뒤에 보낸다', () => {
  const p = new WheelPacer();
  p.add(3);
  assert.equal(p.next(0, 24), 1);
  assert.equal(p.next(50, 24), 0, '앞 휠이 아직 화면에 안 보였다');
  assert.equal(p.pending(50), 1, '보낸 방향(겹침 없는 프레임 알아보기)');
  p.moved(3);
  assert.equal(p.pending(60), 0);
  assert.equal(p.next(60, 24), 1, '3 + 5 <= 24');
  p.moved(23);
  assert.equal(p.next(110, 24), 0, '23 + 2 > 24: 앞 휠이 safe 가까이 움직였다. 가속이 풀리기를 기다린다');
  assert.equal(p.next(190, 24), 1, '120ms 쉬면 보낸다(휠당 3줄로 돌아감)');
  // 가속이 붙는 중 safe 가까이면 사이를 늘려 머물게 한다(holdMaxMs까지)
  const q = new WheelPacer(); q.add(10);
  let t = 0; const moves = [3, 8, 12, 15, 19];
  for (const m of moves) { assert.equal(q.next(t, 24), 1, 't=' + t); q.moved(m); t += 45; }
  assert.equal(q.next(t, 24), 0, '19 + 4 > 24 - 4: 앞 사이보다 길게 둔다');
  assert.equal(q.next(t + 30, 24), 1);
  assert.ok(q.gap > 40 && q.gap <= 66, 'gap ' + q.gap);
  // 문서 끝: 움직이지 않으면 남은 몫을 버린다
  p.moved(3); p.add(5); assert.equal(p.next(260, 24), 1); assert.equal(p.next(520, 24), 0); assert.equal(p.owed, 0);
  // 방향이 바뀌면 앞의 몫을 버린다
  p.add(4); p.add(-2); assert.equal(p.owed, -2);
  // 사람 휠이 쌓여도 maxOwed까지
  p.reset(); p.add(100); assert.equal(p.owed, 10);
  // 다음에 볼 때: 사이가 차는 때
  const r = new WheelPacer(); r.add(2); r.next(0, 24); assert.equal(r.delay(10), 240, '앞 휠이 안 보였으면 waitMs까지'); r.moved(3); assert.equal(r.delay(10), 30);
});

test('lostFrame: 겹친 줄 없이 영역이 바뀌었을 때만', () => {
  const a = screenAt(0, 20).map((s) => s.trimEnd()), b = screenAt(40, 20).map((s) => s.trimEnd()), c = screenAt(5, 20).map((s) => s.trimEnd());
  assert.equal(lostFrame(a, b, 1, 20), true);
  assert.equal(lostFrame(a, a, 1, 20), false);
  const spin = a.slice(); spin[21] = 'spinner ✻ working'; // 한 줄만 바뀜(스피너)
  assert.equal(lostFrame(a, spin, 1, 20), false);
  // 겹친 줄이 있으면 findShift가 맞춘다(문서는 lost 없이 이어 간다)
  const d = new TermDoc(a); const s = d.update(c);
  assert.equal(s.d, 5); assert.ok(!s.lost);
});

test('TermDoc: 휠 때문에 겹침 없이 넘어가면 본 줄을 덮지 않고 빈 줄 하나 건너 잇는다. 휠이 아니면 예전처럼 그 자리', () => {
  const R = 20;
  const d1 = new TermDoc(screenAt(0, R));
  d1.update(screenAt(2, R)); // 한 번 움직여 스크롤 영역(머리줄·입력칸 뺀 줄)을 안다
  const s1 = d1.update(screenAt(104, R), { dir: 1 });
  assert.ok(s1.lost);
  const t1 = rangeText((i) => d1.line(i), { line: 1, col: 0 }, { line: d1.top + R, col: COLS }, COLS);
  assert.match(t1, /^L001/); assert.match(t1, /L022[^\n]*\r\n\r\nL105/); assert.match(t1, /L124 [^\n]*$/); assert.doesNotMatch(t1, /input/);
  const d2 = new TermDoc(screenAt(0, R));
  const s2 = d2.update(screenAt(100, R));
  assert.ok(s2.lost); assert.equal(d2.top, 0, '휠이 아니면 자리를 옮기지 않는다(예전과 같음)');
});

test('shellFrameAction: 스스로 굴러간 셸 프레임은 영역을 또 올리지 않는다(같은 줄이 두 번 들어가던 것)', () => {
  assert.equal(shellFrameAction({ selfScroll: 28, shift: 28 }), 'write');
  assert.equal(shellFrameAction({ selfScroll: 90, shift: 0, big: true }), 'write');
  assert.equal(shellFrameAction({ selfScroll: 0, shift: 3 }), 'scroll');
  assert.equal(shellFrameAction({ selfScroll: 0, shift: 0, big: true }), 'stale');
  assert.equal(shellFrameAction({}), 'write');
});
