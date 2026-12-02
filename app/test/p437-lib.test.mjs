// P437: README 데모 영상 도구(app/test/e2e/readme-video.mjs, p273-readme-shots.mjs video)와 계정 한도 안내 덮기(readme-mask.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { accountSpans } from './e2e/readme-mask.mjs';
import { guardSource, frameDurations, concatList, encodeArgs, sampleTimes, ocrLeaks, domLeaks } from './e2e/readme-video.mjs';

const cut = (lines) => {
  const out = lines.map((l) => l.split(''));
  for (const s of accountSpans(lines)) for (let x = s.start; x < s.end; x++) out[s.row][x] = ' ';
  return out.map((l) => l.join(''));
};

test('P437 한도 안내: Claude Code가 찍는 주간 한도 사용률·리셋 시각·시간대 줄을 지우고, 접혀 넘어간 시간대도 지운다', () => {
  const L = [
    '  \u2219 Brewed for 6s \u00b7 done 2:26 AM',
    "  You\u2019ve used 49% of your weekly limit \u00b7 resets Wed 12am (Asia/Seoul) \u00b7 /usage-credits to keep",
    '  going (Asia/Seoul)',
    "  You've used 12% of your session limit",
    '  Haiku 5.5 | Cost $0.005',
    '  Context 40k/1M 4%',
  ];
  const a = cut(L).join('\n');
  for (const bad of ['49%', 'weekly limit', 'Asia/Seoul', '12%', 'session limit', 'resets Wed']) assert.ok(!a.includes(bad), bad);
  assert.ok(a.includes('Haiku 5.5 | Cost $0.005') && a.includes('Context 40k/1M 4%') && a.includes('done 2:26 AM'), '모델·비용·문맥·시각은 남는다');
  assert.deepEqual(accountSpans(['Added verifyState(expected, got) to src/auth.js', 'cd C:/Workspace/atrium-demo/web-app && node --test test 2>&1']), []);
});

test('P437 페이지 막기 도구: 같은 규칙으로 만든 코드가 돌고, 덮고 다시 읽는 mask와 남은 것을 보는 check를 둔다', () => {
  const src = guardSource();
  const win = {};
  new Function('window', 'document', src)(win, { body: { innerText: '' } });
  assert.equal(typeof win.__readmeGuard.mask, 'function');
  assert.equal(typeof win.__readmeGuard.check, 'function');
  for (const name of ['accountSpans', 'readTerms', 'eraseSpans', 'LIMIT', 'TZ', 'WELCOME']) assert.ok(src.includes(name), name);
});

test('P437 창 글(DOM) 점검: 요금제 이름·메일·사용자 홈 경로를 잡고 지어낸 example.com 메일은 둔다', () => {
  assert.deepEqual(domLeaks('Sessions 7 \u00b7 5h 32 \u00b7 1W 54 \u00b7 Credits 4,280 \u00b7 me@example.com'), []);
  assert.deepEqual(domLeaks('Plan: Claude Max').map((x) => x.why), ['plan']);
  assert.deepEqual(domLeaks('someone@mail.test.org').map((x) => x.why), ['mail']);
  assert.deepEqual(domLeaks('C:\\Users\\<user>\\repo').map((x) => x.why), ['home']);
});

test('P437 영상 시간: 프레임마다 찍은 때의 나갈 시간으로 길이를 정하고, 마지막 프레임은 한 번 더 적는다', () => {
  const frames = [{ file: 'f00000.jpg', o: 0 }, { file: 'f00001.jpg', o: 80 }, { file: 'f00002.jpg', o: 280 }];
  assert.deepEqual(frameDurations(frames, 0.5), [0.08, 0.2, 0.5]);
  const list = concatList(frames, 0.5).trim().split('\n');
  assert.equal(list[0], 'ffconcat version 1.0');
  assert.equal(list.filter((l) => l.startsWith('file')).length, 4);
  assert.equal(list[list.length - 1], "file 'f00002.jpg'");
  const args = encodeArgs({ list: 'l.ffconcat', out: 'demo.webp', width: 1280, fps: 12, quality: 70 });
  for (const want of ['libwebp_anim', '-an']) assert.ok(args.includes(want), want);
  assert.equal(args[args.indexOf('-loop') + 1], '0', '끝없이 반복');
  assert.match(args[args.indexOf('-vf') + 1], /^fps=12,scale=1280:-2/);
});

test('P437 완성 영상 점검: 골고루 뽑고, 흐린 글자 인식에서도 계정 글을 잡는다', () => {
  const t = sampleTimes(26.4, 24);
  assert.equal(t.length, 24);
  assert.equal(t[0], 0);
  assert.ok(t[23] <= 26.4 - 0.3 + 1e-9 && t.every((x, i) => !i || x > t[i - 1]));
  assert.deepEqual(ocrLeaks("You've used 49% of your weekIy Iimit \u00b7 resets Wed 12am (Asia/Seoul)").sort(), ['limit', 'tz']);
  assert.deepEqual(ocrLeaks('Haiku 5.5 \u00b7 C1aude U1tra'), ['plan']);
  assert.deepEqual(ocrLeaks('x@gmai1.com'), ['mail']);
  assert.deepEqual(ocrLeaks('Sessions 7 Working 2 Done 2 Needs you 1 * 5h 32 ? IW 54 Credits 4,280 HaikO 5.5 | Cost $0.035 me@example.com'), []);
});

test('P437 녹화 고리: 모든 프레임을 찍기 직전에 덮고 확인하며, 찍은 뒤 다시 보아 새로 뜬 계정 글이 있으면 그 프레임을 버린다', () => {
  const s = fs.readFileSync(new URL('./e2e/readme-video.mjs', import.meta.url), 'utf8');
  const body = s.slice(s.indexOf('export async function captureLoop'), s.indexOf('export const OCR_RULES'));
  const shots = [...body.matchAll(/page\.screenshot\(/g)];
  assert.equal(shots.length, 1, '찍는 곳은 한 곳');
  const before = body.slice(0, shots[0].index), after = body.slice(shots[0].index);
  assert.match(before, /__readmeGuard\.mask\(\)/);
  assert.match(before, /g\.left\.length \|\| g\.dom\.length[\s\S]*continue;/, '덮지 못하면 찍지 않는다');
  assert.match(after, /__readmeGuard\.check\(\)[\s\S]*fs\.rmSync\(/, '찍은 뒤 남으면 버린다');
  const shots2 = fs.readFileSync(new URL('./e2e/p273-readme-shots.mjs', import.meta.url), 'utf8');
  assert.match(shots2, /info\.check = checkSamples\(/, '완성 영상도 점검');
  assert.match(shots2, /if \(!info\.ok\) throw new Error\('점검을 지나지 않은 영상이다/, '점검 못 지난 영상은 옮기지 않는다');
  assert.match(shots2, /size >= 1024 \* 1024\) throw/, '공개 검사 상한 1MiB');
  assert.match(shots2, /a\.emit = \(ev, d\) => orig\(ev, ev === 'usage\.updated' \? u : d\)/, '진짜 사용량 대신 지어낸 사용량');
});
