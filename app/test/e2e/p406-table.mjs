// P406 창 시험: 터미널에서 표를 끌어 고르면 Markdown 표로 복사된다(lib/term-table.js). 네 종류(Claude Code, Codex, AGY, dsh-tui)와 셸.
//   - 끌어 고르기를 놓으면 클립보드가 Markdown 표, 알림 "표를 Markdown으로 복사했습니다"
//   - Shift를 누른 채 놓아도 Markdown(사람 결정 A), 고른 글이 있을 때 Ctrl+Shift+C는 원래 글(copyText(getSelection)), Ctrl+C는 Markdown
//   - 셸: 터미널 폭보다 넓은 ASCII 표(감긴 줄)
//   - 휴대폰(Chromium iPhone 흉내): 길게 눌러 고르고 복사 막대 → Markdown
// 판: 따로 띄운 개발용 판(atrium-dev-p406, 48105, 이 워크트리 backend/.dev), 창 원격 디버깅 9586, 휴대폰 흉내 ts-sim 48106.
// 세션: c1(claude haiku), x1(codex), a1(agy, C:\Workspace\mtask-p211-a), d1(dsh) 는 손으로 띄워 둔다(setup이 없는 셸 sh1만 띄운다).
// 단계: node app/test/e2e/p406-table.mjs setup|desktop|phone|stop. 결과와 그림은 experiments/p406/(git 밖). 시스템 클립보드는 끝에서 되돌린다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p406');
const DIR = labDir('mtask-p406-a');
const B0 = { session: 'atrium-dev-p406', port: 48105, sim: 48106, cdp: 9586 };
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
const L = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: B0.session, ATRIUM_HERDR_SESSION: B0.session, ATRIUM_PORT: String(B0.port),
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-p406-projects'), ATRIUM_CLAUDE_DESKTOP: 'none', MT_E2E_OUT: 'p406',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: String(B0.port),
  ATRIUM_WEB_HOSTS: `${L.NAME}:${B0.sim},localhost:${B0.sim}`,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const STAGE = process.argv[2] || 'desktop';
const log = logger(`p406-${STAGE}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const sessions = () => call('session.list');
const byName = (n) => sessions().find((s) => s.name === n);
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 900)}` : ''}`); };
const KINDS = [['c1', 'claude'], ['x1', 'codex'], ['a1', 'agy'], ['d1', 'dsh']];
const AGAIN = 'Show the same table again (Worker, Task, Status; long Task cell in row 2; a|b in row 3 Status). Only the table, no tools.';
const BOX = /[│┃║┌┐└┘├┤┬┴┼╭╮╰╯━─]/;

// 셸이 그리는 표: 터미널 폭(노드 칸 수)보다 넓은 ASCII 표라 줄마다 감긴다. BEGIN·END 줄 사이를 고른다
const TABLE_JS = `const w = 80; const pad = (s) => (' ' + s).padEnd(w);
const rule = '+' + '-'.repeat(w) + '+' + '-'.repeat(w) + '+';
const row = (a, b) => '|' + pad(a) + '|' + pad(b) + '|';
console.log('BEGIN');
console.log([rule, row('Name', 'Note'), rule, row('alpha', 'first row'), row('beta', 'has a|b inside'), rule].join('\\n'));
console.log('END');
`;

async function setup() {
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
  log(atrium('backend', 'start').trim().slice(0, 200));
  const st0 = call('settings.get').settings;
  if (st0.remotePasskey !== false) call('settings.set', { remotePasskey: false });
  if (st0.remoteAccess === false) call('settings.set', { remoteAccess: true });
  fs.writeFileSync(path.join(DIR, 'table.js'), TABLE_JS);
  if (!byName('sh1')) log(atrium('spawn', DIR, '--kind', 'shell', '--name', 'sh1').trim().split('\n')[0]);
  for (const [n] of KINDS) check(`세션 ${n}이 있다`, !!byName(n), byName(n) && byName(n).state);
}
async function stop() {
  for (const n of ['sh1', ...KINDS.map((k) => k[0])]) { const s = byName(n); if (s) { try { atrium('kill', s.sessionId, '--yes', '--delete'); log('kill', n); } catch (e) { log(`kill ${n}: ${e.message.slice(0, 200)}`); } } }
  try { log(atrium('terminal', 'stop', '--yes').trim()); } catch (e) { log(`terminal stop: ${e.message}`); }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log(`backend stop: ${e.message}`); }
}

// 화면 줄에서 표 범위를 찾는다(가장 아래 표). 셸은 BEGIN·END 사이
function tableRows(lines, kind) {
  if (kind === 'shell') { const b = lines.lastIndexOf('BEGIN'), e = lines.lastIndexOf('END'); return b >= 0 && e > b ? [b + 1, e - 1] : null; }
  let h = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/Worker\s*(│|┃|║|\s\s)/.test(lines[i]) && /Status/.test(lines[i])) { h = i; break; } // 지시 글("Worker, Task")은 머리가 아니다
  if (h < 0) {
    // Claude Code 좁은 폭: "● Worker: …" 부터 마지막 "Status: a|b" 까지
    let e2 = -1;
    for (let i = lines.length - 1; i >= 0; i--) if (/^\s*Status: a\|b/.test(lines[i])) { e2 = i; break; }
    let s2 = -1;
    for (let i = e2; i >= 0; i--) if (/^\s*●\s*Worker: /.test(lines[i])) { s2 = i; break; }
    return e2 > s2 && s2 >= 0 ? [s2, e2] : null;
  }
  let e = -1;
  for (let i = h + 1; i < lines.length; i++) if (/a\\?\|b/.test(lines[i])) e = i; else if (e >= 0 && !lines[i].trim()) break;
  if (e < 0) return null;
  let s = h;
  if (h > 0 && /^[\s●•⏺]*[┌╭┏╔+]/.test(lines[h - 1])) s = h - 1;
  // 마지막 행의 칸 안 줄바꿈(AGY: 첫 칸이 빈 "   │ …", Codex: 깊이 들여 쓴 줄)까지
  while (e + 1 < lines.length && (/^\s+[│┃║]/.test(lines[e + 1]) || (kind === 'codex' && /^\s{4,}\S/.test(lines[e + 1])))) e++;
  if (e + 1 < lines.length && /^\s*[└╰┗╚+][─━═\-┴┻╩+]{3}/.test(lines[e + 1])) e = e + 1;
  return [s, e];
}
const screen = (page, id) => page.evaluate((i) => {
  const t = window.__mt.terms.get(i);
  const el = document.querySelector(`.mt-term[data-session="${i}"] .xterm-screen`);
  if (!t || !el) return null;
  const r = el.getBoundingClientRect(), b = t.buffer.active;
  const lines = [], wrapped = [];
  for (let k = 0; k < t.rows; k++) { const l = b.getLine(b.viewportY + k); lines.push(l ? l.translateToString(true).replace(/\s+$/, '') : ''); wrapped.push(!!(l && l.isWrapped)); }
  return { cols: t.cols, rows: t.rows, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, lines, wrapped, sel: t.getSelection(), has: t.hasSelection() };
}, id);
const pt = (ti, c, r, fx = 0.1) => ({ x: ti.rect.x + (c + fx) * (ti.rect.w / ti.cols), y: ti.rect.y + (r + 0.5) * (ti.rect.h / ti.rows) });
const copyNow = (s) => String(s ?? '').replace(/[ \t]+(?=\r?\n|$)/g, '');
// Markdown 표 판정: 머리, 가름줄, 행 수, 칸 안 \|, 상자 문자 없음
function mdOk(text, { head, rows, pipe = 'a\\|b' }) {
  const ls = String(text).split(/\r?\n/).filter((l) => l.trim());
  const t = ls.filter((l) => /^\| .* \|$/.test(l) || /^\|( --- \|)+$/.test(l));
  return { ok: t.length === rows + 2 && ls[0] === head && /^\|( --- \|)+$/.test(ls[1]) && text.includes(pipe) && !BOX.test(text), lines: ls.length, tableLines: t.length };
}

async function desktop() {
  const { app, page } = await launch({ log, env: ENV, args: [`--remote-debugging-port=${B0.cdp}`] });
  const clip0 = await app.evaluate(({ clipboard }) => clipboard.readText());
  const clipRead = () => app.evaluate(({ clipboard }) => clipboard.readText());
  const clipWrite = (s) => app.evaluate(({ clipboard }, t) => clipboard.writeText(t), s);
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
    await sleep(800);
    const ids = {};
    for (const [n] of [...KINDS, ['sh1']]) ids[n] = byName(n).sessionId;
    // 노드를 한 화면 크기로(칸 수가 줄어 표가 다시 그려진다) 하고 그 크기로 표를 다시 그리게 한다
    let k = 0;
    for (const [n] of [...KINDS, ['sh1']]) {
      const id = ids[n];
      await page.evaluate(([i, x]) => window.__mt.api.call('board.setNode', { session: i, x, y: 0, w: 1180, h: 760, z: 0, cause: 'p406-test' }), [id, 2000 * k++]);
    }
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    await sleep(1500);
    const only = process.argv[3] ? process.argv[3].split(',') : null; // 예: desktop sh1,c1
    for (const [n, kind] of [...KINDS, ['sh1', 'shell']]) {
      if (only && !only.includes(n)) continue;
      const id = ids[n];
      // 노드로 가서 화면 가운데에 배율 1로
      await page.evaluate(([i]) => { const st = window.__mt.getState(); const r = st.nodes.get(i); const el = document.querySelector('.mt-canvas'); st.setViewport({ x: el.clientWidth / 2 - (r.x + r.w / 2), y: el.clientHeight / 2 - (r.y + r.h / 2), zoom: 1 }); }, [id]);
      await sleep(1500);
      if (kind === 'shell') { atrium('input', n, 'cls\r'); await sleep(1500); atrium('input', n, `node ${DIR.replace(/\\/g, '/')}/table.js\r`); await sleep(3000); }
      else {
        atrium('send', '@' + n, AGAIN);
        await sleep(5000);
        await until(() => { const s = byName(n); return s && /^(ready|idle)$/.test(s.state); }, 180000, 1500).catch(() => null);
        await sleep(2500);
      }
      let ti = await screen(page, id);
      fs.writeFileSync(path.join(OUT, 'forms', `${n}-window-${ti.cols}.txt`), ti.lines.map((l, k) => (ti.wrapped[k] ? '↩' : ' ') + l).join('\n'));
      const span = tableRows(ti.lines, kind);
      if (!span) { check(`[${n}] 표가 화면에 있다`, false, ti.lines.slice(-30)); continue; }
      const [s, e] = span;
      const want = kind === 'shell' ? { head: '| Name | Note |', rows: 2 } : { head: '| Worker | Task | Status |', rows: 3 };
      log(`[${n}] cols=${ti.cols} 표 줄 ${s}..${e}, 감긴 줄 ${ti.wrapped.slice(s, e + 1).filter(Boolean).length}`);
      // 1) 끌어 고르기 → 놓기
      await clipWrite('-');
      const a = pt(ti, 0, s, 0.1), b = { x: ti.rect.x + ti.rect.w + 4, y: pt(ti, 0, e).y };
      await page.mouse.move(a.x, a.y); await page.mouse.down();
      for (let k = 1; k <= 10; k++) { await page.mouse.move(a.x + ((b.x - a.x) * k) / 10, a.y + ((b.y - a.y) * k) / 10); await sleep(20); }
      await page.mouse.up(); await sleep(700);
      const got = await clipRead();
      const toast = await page.evaluate(() => document.body.innerText);
      const m = mdOk(got, want);
      check(`[${n}] 끌어 고르면 Markdown 표로 복사된다`, m.ok, { ...m, got: got.slice(0, 700) });
      check(`[${n}] 알림 "표를 Markdown으로 복사했습니다"`, /표를 Markdown으로 복사했습니다|Copied the table as Markdown/.test(toast));
      fs.writeFileSync(path.join(OUT, `${n}-clip-md.txt`), got);
      await page.screenshot({ path: path.join(OUT, `${n}-1-selected.png`) });
      // 클립보드 결과를 창 위에 잠깐 그려 찍는다
      await page.evaluate((t) => { const d = document.createElement('pre'); d.id = 'p406-clip'; d.textContent = 'clipboard:\n' + t; Object.assign(d.style, { position: 'fixed', left: '20px', bottom: '20px', right: '20px', maxHeight: '45%', overflow: 'auto', background: '#111', color: '#eee', font: '12px monospace', padding: '10px', zIndex: 99999, border: '1px solid #666', whiteSpace: 'pre-wrap' }); document.body.appendChild(d); }, got);
      await page.screenshot({ path: path.join(OUT, `${n}-2-clipboard.png`) });
      await page.evaluate(() => document.getElementById('p406-clip')?.remove());
      // 2) 고른 글이 있을 때 Ctrl+Shift+C → 원래 글, Ctrl+C → Markdown(선택은 남는다)
      ti = await screen(page, id);
      const focus = () => page.locator(`.mt-term[data-session="${id}"] textarea`).focus();
      if (!ti.has) { check(`[${n}] 놓은 뒤 선택이 남아 있다`, false); continue; } // 선택 없이 Ctrl+C를 누르면 ^C가 세션에 간다
      await focus(); await clipWrite('-'); await page.keyboard.press('Control+Shift+C'); await sleep(500);
      const raw = await clipRead();
      check(`[${n}] Ctrl+Shift+C는 원래 글(상자 문자 그대로)`, raw === copyNow(ti.sel) && raw.length > 10, { same: raw === copyNow(ti.sel), raw: raw.slice(0, 300) });
      fs.writeFileSync(path.join(OUT, `${n}-clip-raw.txt`), raw);
      await clipWrite('-'); await page.keyboard.press('Control+C'); await sleep(500);
      const viaC = await clipRead();
      check(`[${n}] Ctrl+C는 Markdown이고 선택이 남는다`, viaC === got && (await screen(page, id)).has, { same: viaC === got });
      // 3) Shift를 누른 채 놓아도 Markdown(사람 결정 A)
      await page.mouse.click(ti.rect.x + ti.rect.w + 300, ti.rect.y - 40).catch(() => {}); await sleep(300);
      await clipWrite('-');
      await page.mouse.move(a.x, a.y); await page.mouse.down();
      for (let k = 1; k <= 10; k++) { await page.mouse.move(a.x + ((b.x - a.x) * k) / 10, a.y + ((b.y - a.y) * k) / 10); await sleep(20); }
      await page.keyboard.down('Shift'); await page.mouse.up(); await page.keyboard.up('Shift'); await sleep(600);
      const sh = await clipRead();
      check(`[${n}] Shift를 누른 채 놓아도 Markdown(A)`, sh === got, { same: sh === got });
      await focus(); await page.keyboard.press('Escape'); await sleep(300);
    }
    // 4) 표가 없는 글은 지금 그대로(셸 한 줄)
    {
      const id = ids.sh1;
      atrium('input', 'sh1', 'echo "plain a | b text"\r'); await sleep(2500);
      const ti = await screen(page, id);
      const r = ti.lines.lastIndexOf('plain a | b text');
      await clipWrite('-');
      const a = pt(ti, 0, r, 0.1), b = { x: ti.rect.x + ti.rect.w + 4, y: pt(ti, 0, r).y };
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, a.y); await page.mouse.move(b.x, b.y); await page.mouse.up(); await sleep(600);
      const got = await clipRead();
      check('[sh1] 표가 없으면 지금 글 그대로', r >= 0 && got === 'plain a | b text', { got });
      const focus = () => page.locator(`.mt-term[data-session="${id}"] textarea`).focus();
      await focus(); await page.keyboard.press('Escape');
    }
  } finally {
    await clipWrite(clip0).catch(() => {});
    await closeApp(app);
  }
}

async function phone() {
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const { chromium } = await import('playwright');
  const sim = startTsSim({ listen: B0.sim, target: B0.port, name: L.NAME, login: L.LOGIN, keepOrigin: true }); sim.cfg.ip = L.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const found = (() => { try { return fs.readdirSync(pwDir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(pwDir, d, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const BASE = L.baseOf(B0.sim);
  const browser = await chromium.launch({ headless: true, ...(found ? { executablePath: found } : { channel: 'chromium' }), args: [`--host-resolver-rules=MAP ${L.NAME} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${BASE}`] });
  const IPHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
  try {
    for (const d of call('device.list').devices) call('device.revoke', { id: d.id });
    const ctx = await browser.newContext(IPHONE);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => log(`[pageerror] ${e.message}`));
    const cdp = await ctx.newCDPSession(pg);
    await pg.goto(`${BASE}/`);
    await pg.waitForSelector('[data-role=pair]', { timeout: 20000 });
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
    await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
    await sleep(1500);
    const tp = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
    const T = { down: (p) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(p) }), move: (p) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(p) }), up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) };
    for (const [n, kind] of KINDS) {
      const id = byName(n).sessionId;
      await pg.evaluate((i) => window.__mtMobile.open(i), id);
      await pg.waitForSelector('[data-role=mp-termbox] .xterm-screen', { timeout: 30000 });
      await sleep(4000);
      const ti = await pg.evaluate((i) => { const t = window.__mtMobileTerm.terms.get(i); const el = t.element.querySelector('.xterm-screen'); const r = el.getBoundingClientRect(), b = t.buffer.active; const lines = []; for (let k = 0; k < t.rows; k++) { const l = b.getLine(b.viewportY + k); lines.push(l ? l.translateToString(true).replace(/\s+$/, '') : ''); } return { cols: t.cols, rows: t.rows, rect: { x: r.x, y: r.y, w: r.width, h: r.height }, lines }; }, id);
      fs.writeFileSync(path.join(OUT, 'forms', `${n}-phone-${ti.cols}.txt`), ti.lines.join('\n'));
      const span = tableRows(ti.lines, kind);
      if (!span) { check(`[phone ${n}] 표가 화면에 있다`, false, { cols: ti.cols, tail: ti.lines.slice(-20) }); continue; }
      const [s, e] = span;
      // 머리 줄 첫 글자에서 길게 눌러 낱말을 고르고, 같은 손가락으로 표 끝 줄 오른쪽까지 끈다. 자리는 누르기 바로 전에 다시 잰다
      const geo = await pg.evaluate(([i, s, e]) => { const t = window.__mtMobileTerm.terms.get(i); const r = t.element.querySelector('.xterm-screen').getBoundingClientRect(); const b = t.buffer.active; const line = (k) => b.getLine(b.viewportY + k).translateToString(true); const ch = r.height / t.rows, cw = r.width / t.cols; const c0 = line(s).search(/[A-Za-z]/); return { a: { x: r.left + (c0 + 1.5) * cw, y: r.top + (s + 0.5) * ch }, b: { x: r.right - 2, y: r.top + (e + 0.5) * ch }, sLine: line(s), eLine: line(e), top: r.top, vy: b.viewportY }; }, [id, s, e]);
      log(`[phone ${n}] 고를 줄 ${s}..${e}`, geo);
      const a = geo.a, b = geo.b;
      await T.down(a); await sleep(750);
      for (let k = 1; k <= 8; k++) { await T.move({ x: a.x + ((b.x - a.x) * k) / 8, y: a.y + ((b.y - a.y) * k) / 8 }); await sleep(40); }
      await T.up(); await sleep(600);
      log(`[phone ${n}] 고른 글`, await pg.evaluate((i) => window.__mtMobileTerm.terms.get(i).getSelection().slice(0, 200), id));
      await pg.evaluate(() => navigator.clipboard.writeText('-'));
      const copy = await pg.evaluate(() => { const el = document.querySelector('[data-action=term-touch-copy]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await pg.screenshot({ path: path.join(OUT, `phone-${n}-1-selected.png`) });
      if (!copy) { check(`[phone ${n}] 복사 막대가 뜬다`, false); continue; }
      await pg.touchscreen.tap(copy.x, copy.y); await sleep(700);
      const got = await pg.evaluate(() => navigator.clipboard.readText());
      fs.writeFileSync(path.join(OUT, `phone-${n}-clip.txt`), got);
      const ls = got.split(/\r?\n/);
      const ok = ls.length >= 4 && /^\| .* \|$/.test(ls[0]) && /^\|( --- \|)+$/.test(ls[1]) && got.includes('a\\|b') && !BOX.test(got);
      check(`[phone ${n}] 복사 막대로 복사하면 Markdown 표`, ok, { cols: ti.cols, got: got.slice(0, 600) });
      await pg.evaluate((t) => { const d = document.createElement('pre'); d.id = 'p406-clip'; d.textContent = 'clipboard:\n' + t; Object.assign(d.style, { position: 'fixed', left: '6px', top: '80px', right: '6px', maxHeight: '60%', overflow: 'auto', background: '#111', color: '#eee', font: '10px monospace', padding: '6px', zIndex: 99999, whiteSpace: 'pre-wrap' }); document.body.appendChild(d); }, got);
      await pg.screenshot({ path: path.join(OUT, `phone-${n}-2-clipboard.png`) });
      await pg.evaluate(() => document.getElementById('p406-clip')?.remove());
      await pg.evaluate(() => window.__mtMobile.open(null)); await sleep(1200);
    }
    await ctx.close();
  } finally { await browser.close().catch(() => {}); sim.close && sim.close(); }
}

try {
  fs.mkdirSync(path.join(OUT, 'forms'), { recursive: true });
  if (STAGE === 'setup') await setup();
  else if (STAGE === 'desktop') await desktop();
  else if (STAGE === 'phone') await phone();
  else if (STAGE === 'stop') await stop();
  else throw new Error(`unknown stage ${STAGE}`);
} catch (e) { check(`단계 ${STAGE} 오류 없이`, false, e.stack || e.message); }
const fail = results.filter((r) => !r.ok);
log(`P406 ${STAGE}: ${results.length - fail.length}/${results.length} 통과`);
fs.writeFileSync(path.join(OUT, `result-${STAGE}.json`), JSON.stringify(results, null, 2));
process.exit(fail.length ? 1 : 0);
