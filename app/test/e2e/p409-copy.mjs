// P409 창 시험: 판 터미널에서 긴 글을 끌어 고르며(끌기를 유지한 채 가장자리 자동 스크롤·휠로 굴러가며) 복사해도 가운데가 빠지지 않는다.
//   - Claude Code(haiku)가 답으로 찍은 번호 붙은 긴 글(L001~L400, 한글·감기는 긴 줄 섞임), 셸이 찍은 같은 글
//   - 첫 줄에서 끌기 시작 → 아래 가장자리 밖에 붙들고 굴러가기(edge) / 끄는 채 휠 굴리기(wheel) → 끝 줄에서 놓기
//   - 클립보드의 줄 번호가 처음부터 끝까지 이어지는가(빠진 번호, 거꾸로 간 번호)
// 판: 따로 띄운 개발용 판(atrium-dev-p409, 48105, 이 워크트리 backend/.dev), 창 원격 디버깅 9586.
// 단계: node app/test/e2e/p409-copy.mjs setup|run|stop [run 이름 앞부분들, 예: c1-edge,sh1] [빠르기 파일 꼬리]. 결과와 그림은 experiments/p409/(git 밖). 시스템 클립보드는 끝에서 되돌린다.
//   run의 -old는 조절을 끈 예전 보내기(term._mtSel.pace = false): 빠르기 견줌과 "일부 줄이 빠졌을 수" 알림이 빠졌을 때만 뜨는지. P409_SKIP_OLD=1이면 뺀다.
//   진단 단계: accel(Claude Code 휠 가속 재기), dump(셸 판 안 기록 적기), frames(셸 프레임을 잡아 페이지 안에서 예전·새 쓰기로 다시 돌려 겹친 줄 찾기).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p409');
const DIR = labDir('mtask-p409-a');
const B0 = { session: 'atrium-dev-p409', port: 48105, cdp: 9586 };
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: B0.session, ATRIUM_HERDR_SESSION: B0.session, ATRIUM_PORT: String(B0.port),
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-p409-projects'), ATRIUM_CLAUDE_DESKTOP: 'none', MT_E2E_OUT: 'p409',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const STAGE = process.argv[2] || 'run';
const log = logger('p409-' + STAGE);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const sessions = () => call('session.list');
const byName = (n) => sessions().find((s) => s.name === n);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1200)) : '')); };

// 번호 붙은 긴 글: 10줄마다 한글, 25줄마다 노드 폭보다 긴 줄(감긴다)
export const N = 400;
export function lineOf(i) {
  const n = 'L' + String(i).padStart(3, '0');
  if (i % 25 === 0) return n + ' long line ' + 'wrap-me '.repeat(22).trim() + ' end-' + n;
  if (i % 10 === 0) return n + ' 한글 줄 가나다라마바사 스펙 문장 ' + i;
  return n + ' spec line ' + ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'][i % 7] + ' ' + (i * 7919 % 1000);
}
const TEXT = Array.from({ length: N }, (_, k) => lineOf(k + 1)).join('\n') + '\n';
const PROMPT = 'Read the file lines.txt in this folder and print its entire contents in your reply, verbatim, as plain text lines (no code block, no list, no extra words before or after). Print all ' + N + ' lines.';

async function setup() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'lines.txt'), TEXT);
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
  log(atrium('backend', 'start').trim().slice(0, 200));
  if (!byName('sh1')) log(atrium('spawn', DIR, '--kind', 'shell', '--name', 'sh1').trim().split('\n')[0]);
  if (!byName('c1')) log(atrium('spawn', DIR, '--name', 'c1', '--model', 'haiku', '--prompt', PROMPT).trim().split('\n')[0]);
  for (const n of ['sh1', 'c1']) check('세션 ' + n + '이 있다', !!byName(n), byName(n) && byName(n).state);
}
async function stop() {
  for (const n of ['sh1', 'c1']) { const s = byName(n); if (s) { try { atrium('kill', s.sessionId, '--yes', '--delete'); log('kill', n); } catch (e) { log('kill ' + n + ': ' + e.message.slice(0, 200)); } } }
  try { log(atrium('terminal', 'stop', '--yes').trim()); } catch (e) { log('terminal stop: ' + e.message); }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('backend stop: ' + e.message); }
}

// 클립보드 글의 줄 번호가 이어지는가
export function numbering(text, { from = 1, to = N } = {}) {
  const nums = [];
  for (const l of String(text).split(/\r?\n/)) { const m = /^\s*(?:[●⏺]\s*)?L(\d{3})\b/.exec(l); if (m) nums.push(+m[1]); }
  const missing = [], back = [];
  for (let i = 1; i < nums.length; i++) { if (nums[i] > nums[i - 1] + 1) for (let k = nums[i - 1] + 1; k < nums[i]; k++) missing.push(k); if (nums[i] <= nums[i - 1]) back.push([nums[i - 1], nums[i]]); }
  return { count: nums.length, first: nums[0], last: nums.at(-1), missing, back, complete: nums[0] === from && nums.at(-1) === to && !missing.length && !back.length };
}
const ranges = (xs) => { const out = []; for (const x of xs) { const r = out.at(-1); if (r && r[1] === x - 1) r[1] = x; else out.push([x, x]); } return out.map(([a, b]) => (a === b ? String(a) : a + '-' + b)).join(','); };

const screen = (page, id) => page.evaluate((i) => {
  const t = window.__mt.terms.get(i);
  const el = document.querySelector('.mt-term[data-session="' + i + '"] .xterm-screen');
  if (!t || !el) return null;
  const r = el.getBoundingClientRect(), b = t.buffer.active;
  const lines = [];
  for (let k = 0; k < t.rows; k++) { const l = b.getLine(b.viewportY + k); lines.push(l ? l.translateToString(true).replace(/\s+$/, '') : ''); }
  return { cols: t.cols, rows: t.rows, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, lines, has: t.hasSelection(), viewportY: b.viewportY, baseY: b.baseY, length: b.length };
}, id);
const rowOf = (ti, re) => ti.lines.findIndex((l) => re.test(l));
const pt = (ti, c, r, fx = 0.1) => ({ x: ti.rect.x + (c + fx) * (ti.rect.w / ti.cols), y: ti.rect.y + (r + 0.5) * (ti.rect.h / ti.rows) });

// 셸 버퍼 전체(판 안 기록 포함)와 원래 글 견줌: 원인 (1) 가르기
const bufferNums = (page, id) => page.evaluate((i) => { const t = window.__mt.terms.get(i), b = t.buffer.active, out = []; for (let y = 0; y < b.length; y++) { const l = b.getLine(y); out.push(l ? l.translateToString(true) : ''); } return out.join('\n'); }, id);

async function run() {
  const only = process.argv[3] ? process.argv[3].split(',') : null;
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + B0.cdp] });
  const clip0 = await app.evaluate(({ clipboard }) => clipboard.readText());
  const clipRead = () => app.evaluate(({ clipboard }) => clipboard.readText());
  const clipWrite = (s) => app.evaluate(({ clipboard }, t) => clipboard.writeText(t), s);
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
    await sleep(800);
    const ids = { c1: byName('c1').sessionId, sh1: byName('sh1').sessionId };
    await page.evaluate(() => window.__mt.pinBottom && window.__mt.pinBottom(false)); // 아래 바가 노드 아래 끝의 복사 알림을 가리지 않게
    // 보통 크기(판이 띄운 크기)를 적어 둔다
    const n0 = { w: 1440, h: 810 }; // 판이 띄운 claude 노드 크기(첫 실행에서 읽은 값)
    log('보통 노드 크기', n0);
    const SIZES = { normal: { w: n0 ? n0.w : 640, h: n0 ? n0.h : 480 }, small: { w: 760, h: 460 }, wide: { w: 1500, h: 840 }, tall: { w: 1440, h: 1300 } };
    const RUNS = [];
    // old: 조절을 끈 예전 보내기(term._mtSel.pace = false). 빠르기 견줌과, 겹침 없이 넘어갔을 때 알림이 뜨는지(gap) 본다
    for (const who of ['c1', 'sh1']) for (const size of ['normal', 'small', 'wide']) for (const how of ['edge', 'edgefast', 'wheel', 'flick']) RUNS.push({ who, size, how, zoom: 1 });
    for (const size of ['normal', 'small', 'wide', 'tall']) for (const how of ['edge', 'edgefast', 'flick']) RUNS.push({ who: 'c1', size, how, zoom: size === 'tall' ? 0.7 : 1, old: true }); // tall(57줄)은 창에 들게 0.7배
    for (const how of ['edge', 'edgefast', 'flick']) RUNS.push({ who: 'c1', size: 'tall', how, zoom: 0.7 });
    for (const zoom of [0.8, 1.25]) for (const how of ['edgefast', 'flick']) RUNS.push({ who: 'c1', size: 'small', how, zoom });
    let shellPrinted = false, lastKey = null; const speeds = [];
    for (const R of RUNS) {
      const name = R.who + '-' + R.how + '-' + R.size + (R.zoom !== 1 ? '-z' + R.zoom : '') + (R.old ? '-old' : '');
      if (only && !only.some((o) => name.startsWith(o))) continue;
      if (process.env.P409_SKIP_OLD && R.old) continue;
      const id = ids[R.who];
      const key = R.who + ':' + R.size;
      if (key !== lastKey) {
        // 노드 크기를 바꾸고 다시 불러 패널 칸·줄 수를 맞춘다(p406과 같은 길)
        lastKey = key;
        await page.evaluate(([i, s]) => window.__mt.api.call('board.setNode', { session: i, x: 0, y: 0, w: s.w, h: s.h, z: 0, cause: 'p409-test' }), [id, SIZES[R.size]]);
        await page.evaluate(([o]) => window.__mt.api.call('board.setNode', { session: o, x: 3000, y: 0, w: 640, h: 480, z: 0, cause: 'p409-test' }), [ids[R.who === 'c1' ? 'sh1' : 'c1']]);
        await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
        await sleep(1500);
      }
      await page.evaluate(([i, z]) => { const st = window.__mt.getState(); const r = st.nodes.get(i); const el = document.querySelector('.mt-canvas'); st.setViewport({ x: el.clientWidth / 2 - (r.x + r.w / 2) * z, y: el.clientHeight / 2 - (r.y + r.h / 2) * z, zoom: z }); }, [id, R.zoom]);
      await sleep(2000);
      if (R.who === 'sh1' && shellPrinted !== R.size) { atrium('input', 'sh1', 'cls\r'); await sleep(1500); atrium('input', 'sh1', 'Get-Content lines.txt\r'); await sleep(4000); shellPrinted = R.size; }
      let ti = await screen(page, id);
      const tbox = { x: ti.rect.x + ti.rect.w / 2, y: ti.rect.y + ti.rect.h / 2 };
      // 첫 줄(L001)이 보일 때까지 위로 굴린다
      await page.mouse.move(tbox.x, tbox.y);
      for (let k = 0; k < 400; k++) {
        ti = await screen(page, id);
        if (rowOf(ti, /^\s*(?:[●⏺]\s*)?L001\b/) >= 0 && rowOf(ti, /^\s*(?:[●⏺]\s*)?L001\b/) < ti.rows - 6) break;
        await page.mouse.wheel(0, -300); await sleep(120);
      }
      await sleep(800);
      ti = await screen(page, id);
      const r0 = rowOf(ti, /^\s*(?:[●⏺]\s*)?L001\b/);
      if (r0 < 0) { check('[' + name + '] L001이 화면에 보인다', false, ti.lines); continue; }
      if (R.who === 'sh1') { const buf = await bufferNums(page, id); fs.writeFileSync(path.join(OUT, name + '-buffer.txt'), buf.split('\n').map((l, y) => String(y).padStart(5) + ' ' + l).join('\n')); const nb = numbering(buf.slice(buf.lastIndexOf('L001'))); check('[' + name + '] 셸 판 안 기록(xterm 버퍼)에 모든 줄이 있다', nb.complete, { ...nb, missing: ranges(nb.missing) }); }
      log('[' + name + '] cols=' + ti.cols + ' rows=' + ti.rows + ' L001 줄 ' + r0);
      await clipWrite('-');
      await page.evaluate(([i, old]) => { const s = window.__mt.terms.get(i)._mtSel; s.trace = []; s.pace = !old; }, [id, !!R.old]);
      await page.evaluate(() => { for (const el of document.querySelectorAll('[data-role="term-hint"]')) el.remove(); });
      const c0 = ti.lines[r0].search(/L001/);
      const a = pt(ti, c0, r0, 0.1);
      await page.mouse.move(a.x, a.y); await page.mouse.down();
      await page.mouse.move(a.x + 40, a.y + 30, { steps: 4 });
      const rowH = ti.rect.h / ti.rows;
      const t0 = Date.now();
      const lastRe = new RegExp('^\\s*(?:[●⏺]\\s*)?L' + N + '\\b');
      let midShot = false;
      if (R.how === 'flick') {
        // 손으로 휠을 휙 돌리는 꼴: 120px 휠 10번을 8ms 사이로, 그다음 150ms 쉼
        await page.mouse.move(a.x + 80, ti.rect.y + ti.rect.h * 0.6, { steps: 4 });
        for (let k = 0; k < 200; k++) {
          for (let j = 0; j < 10; j++) { await page.mouse.wheel(0, 120); await sleep(8); }
          await sleep(150);
          ti = await screen(page, id); if (rowOf(ti, lastRe) >= 0) break;
          if (!midShot && Date.now() - t0 > 800) { midShot = true; await page.screenshot({ path: path.join(OUT, name + '-0-dragging.png') }); }
          if (Date.now() - t0 > 90000) break;
        }
      } else if (R.how === 'wheel') {
        // 끄는 채 휠: 손으로 빠르게 굴리는 꼴(한 번에 300px, 사이 60ms)
        await page.mouse.move(a.x + 80, ti.rect.y + ti.rect.h * 0.6, { steps: 4 });
        for (let k = 0; k < 600; k++) {
          await page.mouse.wheel(0, 300); await sleep(60);
          if (k % 5 === 0) { ti = await screen(page, id); if (rowOf(ti, lastRe) >= 0) break; if (!midShot && Date.now() - t0 > 1500) { midShot = true; await page.screenshot({ path: path.join(OUT, name + '-0-dragging.png') }); } }
          if (Date.now() - t0 > 90000) break;
        }
      } else {
        // 가장자리 밖에 붙들기: edge = 3줄 밖(약 42줄/초), edgefast = 8줄 밖(90줄/초, 최대)
        const out = R.how === 'edgefast' ? 8 : 3;
        await page.mouse.move(a.x + 80, ti.rect.y + ti.rect.h + out * rowH, { steps: 6 });
        for (;;) {
          await sleep(250);
          ti = await screen(page, id);
          if (rowOf(ti, lastRe) >= 0) break;
          if (!midShot && Date.now() - t0 > 1500) { midShot = true; await page.screenshot({ path: path.join(OUT, name + '-0-dragging.png') }); }
          if (Date.now() - t0 > 120000) break;
        }
      }
      await sleep(600);
      ti = await screen(page, id);
      const rl = rowOf(ti, lastRe);
      // 끝 줄 끝에서 놓는다(끝 줄이 화면에 없으면 지금 자리에서)
      const end = rl >= 0 ? { x: ti.rect.x + ti.rect.w - 2, y: pt(ti, 0, rl).y } : { x: a.x + 80, y: ti.rect.y + ti.rect.h - rowH };
      await page.mouse.move(end.x, end.y, { steps: 5 }); await sleep(300);
      await page.screenshot({ path: path.join(OUT, name + '-1-selected.png') });
      const tEnd = Date.now();
      await page.mouse.up(); await sleep(500);
      const hint = await page.evaluate((i) => { const el = document.querySelector('.mt-term[data-session="' + i + '"]')?.parentElement?.querySelector('[data-role="term-hint"]'); return el ? el.textContent : ''; }, id);
      const lostN = await page.evaluate((i) => window.__mt.terms.get(i)._mtSel.lost, id);
      await page.screenshot({ path: path.join(OUT, name + '-2-copied.png') });
      await sleep(300);
      const got = await clipRead();
      fs.writeFileSync(path.join(OUT, name + '-clip.txt'), got);
      const trace = await page.evaluate((i) => (window.__mt.terms.get(i)._mtSel.trace || []).slice(-200), id);
      fs.writeFileSync(path.join(OUT, name + '-trace.json'), JSON.stringify(trace));
      const nb = numbering(got);
      const ms = tEnd - t0, rowsAll = await page.evaluate((i) => window.__mt.terms.get(i).rows, id);
      const speed = Math.round((N / (ms / 1000)));
      speeds.push({ name, rows: rowsAll, ms, linesPerSec: speed, complete: nb.complete, lost: lostN });
      const GAP = /some lines may be missing|일부 줄이 빠졌을 수/;
      if (R.old) {
        // 예전 보내기: 빠지면 알림이 뜨고, 안 빠지면 뜨지 않는다(알림은 정말 겹침 없이 넘어갔을 때만)
        check('[' + name + '] (예전 보내기) 빠진 줄이 있으면 lost와 알림, 없으면 둘 다 없음', nb.complete ? (!lostN && !GAP.test(hint)) : (lostN > 0 && GAP.test(hint)), { complete: nb.complete, missing: ranges(nb.missing), lost: lostN, hint });
      } else {
        check('[' + name + '] 클립보드 줄 번호가 L001~L' + N + ' 이어진다', nb.complete, { count: nb.count, first: nb.first, last: nb.last, missing: ranges(nb.missing), back: nb.back.slice(0, 10), endSeen: rl >= 0, ms, linesPerSec: speed, rows: rowsAll });
        check('[' + name + '] 빠진 것이 없으면 "일부 줄이 빠졌을 수" 알림이 없다', !lostN && !GAP.test(hint), { lost: lostN, hint });
      }
      // 고르기 끝내기
      await page.locator('.mt-term[data-session="' + id + '"] textarea').focus(); await page.keyboard.press('Escape'); await sleep(300);
    }
    fs.writeFileSync(path.join(OUT, 'speeds-' + (process.argv[4] || 'run') + '.json'), JSON.stringify(speeds, null, 1));
    log('빠르기', speeds.map((s) => s.name + ' ' + s.rows + '줄 ' + s.linesPerSec + '줄/초' + (s.complete ? '' : ' 빠짐') + (s.lost ? ' lost' + s.lost : '')).join(' | '));
  } finally {
    await clipWrite(clip0).catch(() => {});
    await closeApp(app);
  }
}

// Claude Code 휠 가속 재기: 휠 한 번(SGR 한 개)을 gap ms 사이로 보내고, 화면 첫 L 번호가 몇 줄 움직였는지
async function accel() {
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + B0.cdp] });
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
    const id = byName('c1').sessionId;
    await page.evaluate(([i]) => window.__mt.api.call('board.setNode', { session: i, x: 0, y: 0, w: 1440, h: 810, z: 0, cause: 'p409-test' }), [id]);
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    await sleep(1500);
    await page.evaluate(([i]) => { const st = window.__mt.getState(); const r = st.nodes.get(i); const el = document.querySelector('.mt-canvas'); st.setViewport({ x: el.clientWidth / 2 - (r.x + r.w / 2), y: el.clientHeight / 2 - (r.y + r.h / 2), zoom: 1 }); }, [id]);
    await sleep(2500);
    const topL = () => page.evaluate((i) => { const t = window.__mt.terms.get(i); if (!t) return null; const b = t.buffer.active; for (let k = 0; k < t.rows; k++) { const s = b.getLine(b.viewportY + k)?.translateToString(true) || ''; const m = /^\s*(?:[●⏺]\s*)?L(\d{3})/.exec(s); if (m) return +m[1] - k; } return null; }, id);
    const wheel = (n) => page.evaluate(([i, n]) => window.__mt.api.call('terminal.input', { session: i, data: ('[<' + (n < 0 ? 64 : 65) + ';10;10M').repeat(Math.abs(n)) }), [id, n]);
    const out = {};
    for (const gap of [400, 250, 150, 100, 70, 40]) {
      for (let k = 0; k < 100; k++) { const v = await topL(); if (v !== null && v <= 2) break; await wheel(v !== null && v > 60 ? -5 : -1); await sleep(v !== null && v > 60 ? 80 : 400); }
      await sleep(1500);
      let prev = await topL(); const seq = [];
      for (let k = 0; k < 12; k++) { await wheel(1); await sleep(gap); const cur = await topL(); seq.push(cur !== null && prev !== null ? cur - prev : '?'); prev = cur; }
      await sleep(800); const fin = await topL();
      out[gap] = seq.join(' ') + ' | settle +' + (fin - prev);
      log('gap ' + gap + 'ms: ' + out[gap]);
    }
    fs.writeFileSync(path.join(OUT, 'accel.json'), JSON.stringify(out, null, 1));
  } finally { await closeApp(app); }
}

// 셸 판 안 기록 그대로 적기: 찍은 뒤 1초, 6초(다시 맞추기 뒤)
async function dump() {
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + B0.cdp] });
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
    const id = byName('sh1').sessionId;
    const size = process.argv[3] === 'wide' ? { w: 1500, h: 840 } : process.argv[3] === 'small' ? { w: 760, h: 460 } : { w: 1440, h: 810 };
    await page.evaluate(([i, s]) => window.__mt.api.call('board.setNode', { session: i, x: 0, y: 0, w: s.w, h: s.h, z: 0, cause: 'p409-test' }), [id, size]);
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    await sleep(1500);
    await page.evaluate(([i]) => { const st = window.__mt.getState(); const r = st.nodes.get(i); const el = document.querySelector('.mt-canvas'); st.setViewport({ x: el.clientWidth / 2 - (r.x + r.w / 2), y: el.clientHeight / 2 - (r.y + r.h / 2), zoom: 1 }); }, [id]);
    await sleep(2500);
    atrium('input', 'sh1', 'cls\r'); await sleep(1500); atrium('input', 'sh1', 'Get-Content lines.txt\r');
    for (const [k, w] of [['a', 1000], ['b', 5000], ['c', 4000]]) {
      await sleep(w);
      const buf = await bufferNums(page, id);
      const tail = buf.slice(buf.lastIndexOf('Get-Content'));
      fs.writeFileSync(path.join(OUT, 'sh1-buffer-' + (process.argv[3] || 'normal') + '-' + k + '.txt'), buf.split('\n').map((l, y) => String(y).padStart(5) + ' ' + l).join('\n'));
      const nb = numbering(tail);
      log(k + ' buffer', { count: nb.count, missing: ranges(nb.missing), back: nb.back });
    }
    {
      const ti = await screen(page, id);
      await page.mouse.move(ti.rect.x + ti.rect.w / 2, ti.rect.y + ti.rect.h / 2);
      for (let k = 0; k < 60; k++) { await page.mouse.wheel(0, -300); await sleep(120); }
      for (const [k, w] of [['d', 500], ['e', 4000]]) {
        await sleep(w);
        const buf = await bufferNums(page, id);
        const tail = buf.slice(buf.lastIndexOf('Get-Content'));
        fs.writeFileSync(path.join(OUT, 'sh1-buffer-' + (process.argv[3] || 'normal') + '-' + k + '.txt'), buf.split('\n').map((l, y) => String(y).padStart(5) + ' ' + l).join('\n'));
        const nb = numbering(tail);
        log(k + ' buffer (위로 굴린 뒤)', { count: nb.count, missing: ranges(nb.missing), back: nb.back });
      }
    }
    const pl = await page.evaluate(() => (window.__mt.perf && window.__mt.perf.entries ? window.__mt.perf.entries() : null));
    if (pl) fs.writeFileSync(path.join(OUT, 'sh1-perf.json'), JSON.stringify(pl).slice(0, 200000));
  } finally { await closeApp(app); }
}

// 셸 프레임을 잡아(hc → 창) 페이지 안에서 그림자·거울 터미널로 다시 돌려, 거울 버퍼에 같은 줄이 두 번 들어가는 프레임을 찾는다
async function frames() {
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + B0.cdp] });
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
    const id = byName('sh1').sessionId;
    await page.evaluate(([i, s]) => window.__mt.api.call('board.setNode', { session: i, x: 0, y: 0, w: s.w, h: s.h, z: 0, cause: 'p409-test' }), [id, { w: 1440, h: 810 }]);
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    await sleep(1500);
    await page.evaluate(([i]) => { const st = window.__mt.getState(); const r = st.nodes.get(i); const el = document.querySelector('.mt-canvas'); st.setViewport({ x: el.clientWidth / 2 - (r.x + r.w / 2), y: el.clientHeight / 2 - (r.y + r.h / 2), zoom: 1 }); }, [id]);
    await sleep(2500);
    atrium('input', 'sh1', 'cls\r'); await sleep(2000);
    await page.evaluate((i) => { window.__frames = []; window.__mt.api.on('terminal.frame', (f) => { if (f.sessionId === i) window.__frames.push({ b: f.bytes, w: f.width, h: f.height, full: !!f.full }); }); }, id);
    atrium('input', 'sh1', 'Get-Content lines.txt\r');
    await sleep(6000);
    const fr = await page.evaluate(() => window.__frames);
    fs.writeFileSync(path.join(OUT, 'sh1-frames.json'), JSON.stringify(fr));
    log('frames', fr.length);
    const lib = fs.readFileSync(path.join(REPO, 'app', 'src', 'renderer', 'lib', 'term-select.js'), 'utf8').replace(/^export /gm, '');
    const reps = {};
    for (const NEW of [false, true]) {
    await page.evaluate((v) => { window.__p409new = v; }, NEW);
    const rep = await page.evaluate(([i, fr, lib]) => {
      const T = window.__mt.terms.get(i).constructor;
      const L = new Function(lib + '; return { findShift, scrollUpSeq, serializeScreen, bigChange };')();
      const w0 = fr[0].w, h0 = fr[0].h;
      const NEW = window.__p409new;
      const shadow = new T({ allowProposedApi: true, scrollback: NEW ? 1000 : 0, cols: w0, rows: h0 });
      const mirror = new T({ allowProposedApi: true, scrollback: 5000, cols: w0, rows: h0 });
      const bytes = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k); return u; };
      const rowsOf = (tm) => { const b = tm.buffer.active, out = []; for (let r = 0; r < tm.rows; r++) { const l = b.getLine(b.viewportY + r); out.push(l ? l.translateToString(true) : ''); } return out; };
      const all = (tm) => { const b = tm.buffer.active, out = []; for (let y = 0; y < b.length; y++) out.push(b.getLine(y).translateToString(true)); return out; };
      const W = (tm, d) => new Promise((r) => tm.write(d, r));
      const dupOf = (lines) => { const seen = new Map(); for (let y = 0; y < lines.length; y++) { const m = /^L(\d{3})/.exec(lines[y]); if (!m) continue; if (seen.has(m[1])) return { n: m[1], first: seen.get(m[1]), again: y }; seen.set(m[1], y); } return null; };
      return (async () => {
        const log = [];
        for (let k = 0; k < fr.length; k++) {
          const f = fr[k], by = bytes(f.b);
          const before = rowsOf(shadow);
          const base0 = shadow.buffer.active.baseY;
          await W(shadow, by);
          const selfScroll = shadow.buffer.active.baseY - base0;
          if (NEW && shadow.buffer.active.baseY > 500) await W(shadow, '\x1b[3J');
          const after = rowsOf(shadow);
          const s = L.findShift(before, after);
          const big = !s.d && L.bigChange(before, after);
          if (NEW && selfScroll > 0) { /* 스스로 굴러가는 프레임: 그대로 쓴다 */ }
          else if (s.d > 0) { const sb = shadow.buffer.active; await W(mirror, L.scrollUpSeq(s.d, s.hi, mirror.rows) + L.serializeScreen(sb, { base: sb.baseY, rows: shadow.rows, cols: shadow.cols, cursorX: sb.cursorX, cursorY: sb.cursorY, cell: sb.getNullCell() })); }
          await W(mirror, by);
          const top = (rows) => rows.map((x) => (/^L(\d{3})/.exec(x) || [])[1]).filter(Boolean);
          const tb = top(before), ta = top(after);
          log.push({ k, len: by.length, full: f.full, selfScroll, d: s.d || 0, lo: s.lo, hi: s.hi, big, beforeTop: tb[0], beforeBot: tb.at(-1), afterTop: ta[0], afterBot: ta.at(-1) });
          const dup = dupOf(all(mirror));
          if (dup) { log.push({ dup, k, before, after }); break; }
        }
        const nums = all(mirror).map((x) => (/^L(\d{3})/.exec(x) || [])[1]).filter(Boolean).map(Number);
        log.push({ end: true, count: nums.length, first: nums[0], last: nums.at(-1), gaps: nums.filter((v, j) => j && v !== nums[j - 1] + 1).length });
        return log;
      })();
    }, [id, fr, lib]);
    reps[NEW ? 'new' : 'old'] = rep;
    log('replay ' + (NEW ? 'new' : 'old'), rep.length, JSON.stringify(rep.map((x) => x.dup ? { dup: x.dup, k: x.k } : x)).slice(0, 2500));
    }
    fs.writeFileSync(path.join(OUT, 'sh1-replay.json'), JSON.stringify(reps, null, 1));
  } finally { await closeApp(app); }
}

try {
  if (STAGE === 'frames') await frames();
  else if (STAGE === 'dump') await dump();
  else if (STAGE === 'accel') await accel();
  else if (STAGE === 'setup') await setup();
  else if (STAGE === 'stop') await stop();
  else await run();
} catch (e) { log('ERROR ' + (e.stack || e.message)); results.push({ name: 'error', ok: false, detail: e.message }); }
const fails = results.filter((r) => !r.ok);
log('결과 ' + (results.length - fails.length) + '/' + results.length);
fs.writeFileSync(path.join(OUT, 'p409-' + STAGE + '-results.json'), JSON.stringify(results, null, 1));
process.exit(fails.length ? 1 : 0);
