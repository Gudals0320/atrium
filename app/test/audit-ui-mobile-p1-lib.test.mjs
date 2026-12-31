// 정적검토 3/3 P1 14건 회귀 단위 시험 및 내 대화 대기열(PaneQueue) 수정 기능 시험.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { detailFetcher } from '../src/renderer/lib/mobile-deliveries.js';
import { extOf, commandExe, openPlan } from '../src/renderer/lib/paths.js';
import { makePathOpener } from '../src/main/path-open.mjs';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(APP, f), 'utf8');

test('P1-1 Canvas.jsx: window resize 리스너 해제 및 언마운트 타이머 정리', () => {
  const src = read('src/renderer/Canvas.jsx');
  assert.match(src, /const onResize = \(\) => schedule\(\);\s*window\.addEventListener\('resize', onResize\);\s*return \(\) => \{ clearInterval\(t\); window\.removeEventListener\('resize', onResize\); \};/);
  assert.match(src, /clearTimeout\(timer\.current\);\s*clearTimeout\(releaseTimer\.current\);\s*clearTimeout\(saveVp\.current\);/);
});

test('P1-2 TerminalView.jsx: retry 의존성 포함, refit 매 호출 ref.current·st.alive 확인, filterTermReply·파서 훅 유지', () => {
  const src = read('src/renderer/TerminalView.jsx');
  assert.match(src, /const refit = \(\) => \{\s*const st = ref\.current;\s*if \(!st \|\| !st\.alive \|\| !st\.fit\) return;/);
  assert.match(src, /\}, \[sessionId, width, height, termScale, retry\]\);/);
  assert.match(src, /filterTermReply/);
  assert.match(src, /registerCsiHandler\(\{ prefix: '\?', intermediates: '\$', final: 'p' \}/);
});

test('P1-3 TerminalView.jsx: onContextLoss !st.alive 가드 및 acquired 추적 후 budget.release', () => {
  const src = read('src/renderer/TerminalView.jsx');
  assert.match(src, /let acquired = renderer === 'webgl';/);
  assert.match(src, /gl\.onContextLoss\(\(\) => \{[\s\S]*?if \(!st\.alive\) return;\s*if \(acquired\) \{ acquired = false; budget\.release\(sessionId, \{ contextLost: true \}\); \}/);
  assert.match(src, /if \(acquired\) \{ acquired = false; budget\.release\(sessionId\); \}\s*terms\.delete\(sessionId\);/);
});

test('P1-4 TerminalView.jsx: copySel 빈 선택 가드 및 writeClipboard 폴백 사용', () => {
  const src = read('src/renderer/TerminalView.jsx');
  assert.match(src, /function copySel\(how, \{ shiftKey = false \} = \{\}\) \{\s*if \(!sel\.has\(\) \|\| !copyText\(sel\.text\(\)\)\.trim\(\)\) return;[\s\S]*?writeClipboard\(text\)\.then/);
  assert.doesNotMatch(src, /navigator\.clipboard\.writeText/);
});

test('P1-5 TerminalView.jsx: resync/shellFrame !st.alive 가드 및 scroll 분기 shadowScreen 재사용', () => {
  const src = read('src/renderer/TerminalView.jsx');
  assert.match(src, /const resync = async \(\) => \{\s*if \(!st\.alive\) return;/);
  assert.match(src, /const shellFrame = async \(f, bytes, t0\) => \{\s*if \(!st\.alive\) return;/);
  assert.match(src, /await writeP\(shadow, '\\x1b\[3J'\); if \(!st\.alive\) return; shadow\.resize/);
  assert.match(src, /if \(shadow\.buffer\.active\.baseY > SHADOW_TRIM\) \{ await writeP\(shadow, '\\x1b\[3J'\); if \(!st\.alive\) return; \}/);
  assert.match(src, /if \(how === 'scroll'\) term\.write\(scrollUpSeq\(s\.d, s\.hi, term\.rows\) \+ shadowScreen\(\)\);/);
});

test('P1-6 Phone.jsx: draft-send sendKey 섀도잉 제거(sendTermKey 사용)', () => {
  const src = read('src/renderer/Phone.jsx');
  assert.doesNotMatch(src, /const sendKey\s*=/);
  assert.match(src, /const sendTermKey = \(k\) => \{/);
  assert.match(src, /onClick=\{\(\) => sendTermKey\(k\)\}/);
  assert.match(src, /const k = sendKey\(e\.nativeEvent, \{ mode: 'ctrl' \}\)/);
});

test('P1-7 ConvoJump.jsx: older 진행 중 keep.current 덮어쓰기/지우기 방지', () => {
  const src = read('src/renderer/ConvoJump.jsx');
  assert.match(src, /if \(busy\.current\.older\) return 'busy';/);
  assert.match(src, /if \(b\.scrollTop < 60 && st\.phase === 'ok' && st\.more && !keep\.current\) \{ keep\.current = \{ top: b\.scrollTop, h: b\.scrollHeight \}; older\(\)\.then\(\(ok\) => \{ if \(ok === false\) keep\.current = null; \}\); \}/);
});

test('P1-8 MobileSession.jsx: useScheds 세션 전환 시 목록 초기화 및 seq 응답 역전 방지', () => {
  const src = read('src/renderer/MobileSession.jsx');
  assert.match(src, /export function useScheds\(id, on\) \{[\s\S]*?setList\(\[\]\);\s*if \(!on \|\| !id\) return undefined;\s*let alive = true, seq = 0;/);
  assert.match(src, /const gen = \+\+seq;[\s\S]*?if \(alive && gen === seq\) setList/);
});

test('P1-9 mobile-deliveries detailFetcher: start() 쿨다운 초기화 및 fresh() 세대·중단 검사', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 });
  const checks = [];
  const f = detailFetcher((fresh) => { checks.push(fresh); }, { gap: 1200 });
  f.now();
  assert.equal(checks.length, 1);
  assert.equal(checks[0](), true);

  // stop → start 직후 1.2초 이내라도 즉시 실행된다(c.phoneOpen 공백 방지)
  t.mock.timers.tick(200);
  f.stop();
  assert.equal(checks[0](), false);
  f.start();
  f.now();
  assert.equal(checks.length, 2);
  assert.equal(checks[1](), true);

  // 다음 요청이 나가면 이전 요청의 fresh()는 false가 된다(응답 역전 방지)
  t.mock.timers.tick(1200);
  f.now();
  assert.equal(checks.length, 3);
  assert.equal(checks[1](), false);
  assert.equal(checks[2](), true);

  f.stop();
  assert.equal(checks[2](), false);

  const talks = read('src/renderer/MobileTalks.jsx');
  const sess = read('src/renderer/MobileSession.jsx');
  assert.match(talks, /detailFetcher\(\(fresh\) => \{[\s\S]*?if \(!fresh\(\)\) return;/);
  assert.match(talks, /api\.call\('phone\.close', \{ session: id \}\)/);
  assert.match(sess, /detailFetcher\(\(fresh\) => \{[\s\S]*?if \(!fresh\(\)\) return;/);
  assert.match(sess, /api\.call\('phone\.close', \{ session: id \}\)/);
});

test('P1-10 paths.js & path-open.mjs: 점으로 시작하는 실행·스크립트 파일(.bat, .cmd, .exe, .vbs) 차단', async () => {
  assert.equal(extOf('C:\\repo\\sub\\.bat'), 'bat');
  assert.equal(extOf('C:\\repo\\sub\\.CMD'), 'cmd');
  assert.equal(extOf('.exe'), 'exe');
  assert.equal(extOf('.vbs'), 'vbs');
  assert.equal(extOf('.'), '');
  assert.equal(extOf('..'), '');
  assert.equal(extOf('C:\\repo\\README'), '');

  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\sub\\.bat' }), { act: 'showItem', blocked: true });
  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\sub\\.cmd' }), { act: 'showItem', blocked: true });
  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\sub\\.exe' }), { act: 'showItem', blocked: true });
  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\sub\\.vbs', assocExe: 'wscript' }), { act: 'showItem', blocked: true });
  assert.deepEqual(openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\.gitignore' }), { act: 'openPath', blocked: false });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-10-'));
  try {
    const bat = path.join(dir, '.bat');
    fs.writeFileSync(bat, '@echo off\r\n');
    const calls = [];
    const opener = makePathOpener({
      shell: {
        openPath: async (p) => { calls.push(['open', p]); return ''; },
        showItemInFolder: (p) => calls.push(['reveal', p]),
      },
      lookupAssoc: async () => 'code',
    });
    const r = await opener.open({ path: bat, how: 'open' });
    assert.deepEqual(r, { ok: true, did: 'showItem', blocked: true });
    assert.deepEqual(calls, [['reveal', bat]]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-11 paths.js & path-open.mjs: 공백 포함 미인용 명령줄 파싱 및 Win11 24H2 UserChoiceLatest\\ProgId 조회', () => {
  assert.equal(commandExe('C:\\Program Files\\Python312\\python.exe "%1"'), 'python');
  assert.equal(commandExe('C:\\Program Files\\Node JS\\node.exe %1'), 'node');
  assert.equal(commandExe('C:\\Program Files\\NoExe\\tool "%1"'), null);
  assert.equal(commandExe('"%SystemRoot%\\System32\\WScript.exe" "%1" %*'), 'wscript');
  assert.deepEqual(
    openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\a.py', assocExe: commandExe('C:\\Program Files\\Python312\\python.exe "%1"') }),
    { act: 'showItem', blocked: true },
  );
  assert.deepEqual(
    openPlan({ kind: 'file', how: 'open', path: 'C:\\repo\\a.py', assocExe: commandExe('C:\\Program Files\\Unknown\\launcher "%1"') }),
    { act: 'showItem', blocked: true },
  );

  const src = read('src/main/path-open.mjs');
  assert.match(src, /regQuery\(fe \+ '\\\\UserChoiceLatest\\\\ProgId', 'ProgId'\)/);
});

test('P1-12 & P1-13 Voice.jsx: openMic 실패 시 스트림·AudioContext 정리 및 start() 세대 레이스 방지', () => {
  const src = read('src/renderer/Voice.jsx');
  assert.match(src, /let ctx = null;\s*try \{[\s\S]*?catch \(e\) \{\s*for \(const tr of stream\.getTracks\(\)\) try \{ tr\.stop\(\); \} catch \{\}\s*if \(ctx\) try \{ ctx\.close\(\); \} catch \{\}\s*throw e;\s*\}/);
  assert.match(src, /const mic = await openMic\(onPcm\);\s*if \(gen !== v\.gen\) \{ mic\.close\(\); return; \}\s*v\.mic = mic;/);
  assert.match(src, /const res = await api\.call\('voice\.start',[\s\S]*?if \(gen !== v\.gen\) \{ api\.call\('voice\.stop', \{ id: res\.id \}\)\.catch\(\(\) => \{\}\); return; \}\s*setLoading\(res && res\.phase === 'loading'\);/);
});

test('P1-14 photo-store.js: 실패(fail) 항목은 holdReload를 잠그지 않는다', () => {
  const src = read('src/renderer/photo-store.js');
  assert.match(src, /const pending = \(\) => \[\.\.\.all\.values\(\)\]\.some\(\(l\) => l\.some\(\(p\) => p\.state === 'wait' \|\| p\.state === 'work'\)\);/);
  assert.doesNotMatch(src, /p\.state !== 'done'/);
});

test('PaneQueue: 내 대화 대기열 수정 버튼(useDeliveryEditing + DeliveryEdit) 및 좁은 칸 CSS', () => {
  const dq = read('src/renderer/DeliveryQueue.jsx');
  const paneIdx = dq.indexOf('export function PaneQueue');
  assert.ok(paneIdx > 0);
  const paneSrc = dq.slice(paneIdx, dq.indexOf('export function QueuePill'));
  assert.match(paneSrc, /const edit = useDeliveryEditing\(\);/);
  assert.match(paneSrc, /<DeliveryEdit key=\{d\.deliveryId\} d=\{\{ \.\.\.d, name: d\.name \|\| s\.name \}\} text=\{edit\.editing\.text\} onDone=\{\(\) => edit\.stopEdit\(\)\} \/>/);
  assert.match(paneSrc, /data-action="delivery-edit"/);
  assert.match(paneSrc, /disabled=\{!!d\.editing\}/);
  assert.match(paneSrc, /edit\.startEdit\(d, 'pane'\)/);
  assert.match(paneSrc, /if \(editGone\) edit\.stopEdit\(\);/);

  const css = read('src/renderer/my-talks.css');
  assert.match(css, /\.mt-tk-q > \.mt-delivery\.mt-delivery-edit \{[^}]*width: 100%;[^}]*box-sizing: border-box;/);
  const styles = read('src/renderer/styles.css');
  assert.match(styles, /\.mt-delivery\.mt-delivery-edit \{[^}]*box-sizing: border-box;/);
});
