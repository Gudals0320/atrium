// k13 단위 시험: AGY가 OSC 8 주소를 0x9C에서 끊은 프레임 되잇기(hc/osc8-repair.mjs)와 판이 띄우는 AGY의 FORCE_HYPERLINK=0(harness.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { repairOsc8, endsTruncated } from '../src/hc/osc8-repair.mjs';
import { harnessLaunch, agyEnv } from '../src/harness.mjs';

const FFFD2 = (k) => Buffer.from('\uFFFD'.repeat(k), 'utf8');
const B = (...xs) => Buffer.concat(xs.map((x) => (Buffer.isBuffer(x) ? x : Buffer.from(x, 'utf8'))));
const URI = 'file:///C:/Workspace/t/프로젝트/2차발표-new/3d-viewer/사용법.txt';
const LABEL = '프로젝트/2차발표-new/3d-viewer/사용법.txt';
// AGY 1.5.25가 실제로 낸 꼴(시험 AGY 원시 바이트): "로"(EB A1 9C)의 9C에서 주소가 끊기고 BEL로 닫힌 뒤 나머지가 글로 샌다
function agyBroken(uri = URI, label = LABEL, { styled = true } = {}) {
  const u = Buffer.from(uri, 'utf8');
  const cut = u.indexOf(0x9c);
  return B('  • \x1b]8;id=jk1;', u.subarray(0, cut), '\x07', u.subarray(cut + 1), styled ? '\x1b[34;4m' : '', label, styled ? '\x1b[m' : '', '\x1b]8;;\x07 — 설명\r\n');
}
// 실제로 온 꼴(개발용 판 시험 AGY, 16진 확인): 남은 바이트가 하나씩 U+FFFD로 바뀌어 온다
function agyReal(uri = URI, label = LABEL) {
  const u = Buffer.from(uri, 'utf8');
  const cut = u.indexOf(0x9c);
  let lead = cut; while ((u[lead] & 0xc0) === 0x80) lead--;
  const fffd = Buffer.from('\uFFFD'.repeat(cut - lead), 'utf8');
  let end = cut + 1; while (end < u.length && (u[end] & 0xc0) === 0x80) end++;
  const restF = Buffer.from('\uFFFD'.repeat(end - cut - 1), 'utf8');
  return B('  • \x1b]8;id=jk1;', u.subarray(0, lead), fffd, '\x07', restF, u.subarray(end), '\x1b[34;4m', label, '\x1b[?7h\x1b[109G\x1b[m\x1b]8;;\x07 — 설명\r\n');
}
const goodReal = (uri = URI, label = LABEL) => B('  • \x1b]8;id=jk1;', uri, '\x07\x1b[34;4m', label, '\x1b[?7h\x1b[109G\x1b[m\x1b]8;;\x07 — 설명\r\n');
const good = (uri = URI, label = LABEL) => B('  • \x1b]8;id=jk1;', uri, '\x07\x1b[34;4m', label, '\x1b[m\x1b]8;;\x07 — 설명\r\n');

test('AGY의 끊긴 OSC 8: 주소를 되잇고 이름표만 한 번 남는다', () => {
  const out = repairOsc8(agyBroken());
  assert.ok(out.equals(good()), out.toString('utf8'));
});

test('실제 꼴(U+FFFD로 바뀐 바이트): 이름표에서 잃은 글자를 찾아 되잇는다', () => {
  const real = agyReal();
  assert.ok(real.includes(Buffer.from('ed9484efbfbdefbfbd07eca09d', 'hex'))); // 개발용 판에서 뜬 바이트와 같은 꼴
  assert.ok(repairOsc8(real).equals(goodReal()), repairOsc8(real).toString('utf8'));
  const u2 = 'file:///C:/t/done✓/a.txt';
  assert.ok(repairOsc8(agyReal(u2, 'done✓/a.txt')).equals(goodReal(u2, 'done✓/a.txt')));
  const two = B(agyReal(), agyReal(URI.replace('사용법', '설명서'), LABEL.replace('사용법', '설명서')));
  assert.ok(repairOsc8(two).equals(B(goodReal(), goodReal(URI.replace('사용법', '설명서'), LABEL.replace('사용법', '설명서')))));
});

test('실제 꼴도 좁게: 이름표가 샌 글로 끝나지 않거나, 잃은 글자가 9C를 품지 않거나, SGR 없이 이름표가 오면 그대로', () => {
  const other = Buffer.from(agyReal().toString('utf8').replace('\x1b[34;4m' + LABEL, '\x1b[34;4m안내 문서'), 'utf8');
  assert.equal(repairOsc8(other), other);
  const not9c = B('\x1b]8;;file:///C:/가', FFFD2(2), '\x07나/a.txt\x1b[4m가다나/a.txt\x1b[m\x1b]8;;\x07'); // "다"(EB 8B A4)는 9C가 없다
  assert.equal(repairOsc8(not9c), not9c);
  const noSgr = B('\x1b]8;;file:///C:/프', FFFD2(2), '\x07젝트/a\x1b]8;;\x07');
  assert.equal(repairOsc8(noSgr), noSgr);
  const ctl = B('\x1b]8;;file:///C:/프', FFFD2(2), '\x07젝\t트\x1b[4m프로젝\t트\x1b[m');
  assert.equal(repairOsc8(ctl), ctl);
});

test('한 프레임에 여럿, 앞뒤 일반 출력은 그대로', () => {
  const u2 = 'file:///C:/Workspace/t/프로젝트/images/01_챔버_대표.png', l2 = '프로젝트/images/01_챔버_대표.png';
  const out = repairOsc8(B('\x1b[2J머리\r\n', agyBroken(), agyBroken(u2, l2), '\x1b[32m꼬리\x1b[m'));
  assert.ok(out.equals(B('\x1b[2J머리\r\n', good(), good(u2, l2), '\x1b[32m꼬리\x1b[m')));
});

test('4바이트·이음 바이트가 더 남는 글자도 되잇는다(✓ = E2 9C 93)', () => {
  const uri = 'file:///C:/t/done✓/a.txt';
  const out = repairOsc8(agyBroken(uri, 'done✓/a.txt'));
  assert.ok(out.equals(good(uri, 'done✓/a.txt')));
});

test('바이트 그대로: 정상 OSC 8, 일반 출력, 다른 종류의 끝맺음', () => {
  const cases = [
    good(),
    B('plain 프로젝트 text \x1b[1mbold\x1b[m\r\n'),
    B('\x1b]8;;https://example.com/guide\x1b\\안내 문서\x1b]8;;\x1b\\'),
    B('\x1b]8;id=a;https://example.com/x\x07link\x1b]8;;\x07'),
    B('\x1b]8;;file:///C:/%ED%94%84/x.txt\x07L\x1b]8;;\x07'),
    B('\x1b]0;title 프로\x07rest'), // 다른 OSC
    B('\x1b]8;;file:///C:/a'), // 끝나지 않은 OSC(다음 덩어리)
    Buffer.alloc(0),
  ];
  for (const c of cases) assert.equal(repairOsc8(c), c, c.toString('utf8')); // 같은 객체
});

test('좁게: 샌 글 바로 뒤가 링크 닫기거나, 제어 글자·깨진 UTF-8이면 고치지 않는다', () => {
  const unstyled = agyBroken(URI, LABEL, { styled: false }); // 이름표까지 삼킬 수 있다
  assert.equal(repairOsc8(unstyled), unstyled);
  const ctl = B('\x1b]8;;file:///C:/프', Buffer.from([0xeb, 0xa1]), '\x07젝\t트\x1b[m');
  assert.equal(repairOsc8(ctl), ctl);
  const bad = B('\x1b]8;;file:///C:/프', Buffer.from([0xeb, 0xa1]), '\x07', Buffer.from([0xff]), 'x\x1b[m');
  assert.equal(repairOsc8(bad), bad);
  const nothingLeaked = B('\x1b]8;;file:///C:/프', Buffer.from([0xeb, 0xa1]), '\x07\x1b[m');
  assert.equal(repairOsc8(nothingLeaked), nothingLeaked);
  const full = B('\x1b]8;;file:///C:/프로\x07x\x1b[m'); // 끝이 온전한 글자
  assert.equal(repairOsc8(full), full);
});

test('endsTruncated', () => {
  const t = (arr) => endsTruncated(Buffer.from(arr), 0, arr.length);
  assert.equal(t([0x41, 0xeb, 0xa1]), true);
  assert.equal(t([0xeb]), true);
  assert.equal(t([0xf0, 0x9f, 0x98]), true);
  assert.equal(t([0xeb, 0xa1, 0x9c]), false);
  assert.equal(t([0x41]), false);
  assert.equal(t([0xa1]), false);
});

test('판이 띄우는 AGY는 FORCE_HYPERLINK=0, 사용자가 판 환경에 둔 값이 이긴다', () => {
  assert.deepEqual(agyEnv({}), { FORCE_HYPERLINK: '0' });
  assert.deepEqual(agyEnv({ FORCE_HYPERLINK: '1' }), {});
  const r = harnessLaunch({ kind: 'agy', sessionId: 's1', boardEnv: { ATRIUM_SESSION_ID: 's1' } });
  assert.equal(r.env.ATRIUM_SESSION_ID, 's1');
  assert.equal(r.env.FORCE_HYPERLINK, process.env.FORCE_HYPERLINK != null ? undefined : '0');
  const c = harnessLaunch({ kind: 'codex', sessionId: 's2', boardEnv: {} });
  assert.equal(c.env.FORCE_HYPERLINK, undefined); // 다른 하네스는 그대로
});
