// P452 창 시험: 원격 기계 AGY가 90%를 넘으면 판 창에 기계 이름이 든 알림이 한 번(usage.alert machine), 같은 리셋엔 다시 없음,
//   usageAlerts·개발자 스위치를 끄면 없음, 판을 다시 켜도 같은 리셋엔 없음. 펼침 꼬리 글(원격 포함, 설정 › 알림·사용량), 새 세션 창 오류 글("원격에서는").
// 판: 터미널 세션 atrium-dev-p452, 포트 48163, 이 워크트리의 backend/.dev(data, app). 창은 미리 CDP 9633으로 띄워 둔다(이 시험이 붙는다).
// 미리 할 것(손으로, 기록 참고): 스위치 remoteMachines 켜기, 닿는 ssh 기계를 box-1로 등록, box-1에 AGY 세션 rm-agy(시험 폴더, 신뢰 대기 그대로 둬도 된다).
// 값은 AGY 턴 없이 넣는다: 원격 셸에서 원격 판 폴더의 node로 atrium-statusline.mjs agy에 가짜 quota JSON을 표준 입력으로(P449 꼴).
// 실행(워크트리 루트): P452_SSH=<ssh 대상> node app/test/e2e/p452-remote-alert.mjs. 결과는 experiments/p452/(git 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p452');
const BOARD = 'atrium-dev-p452', PORT = '48163', CDP = 9633, MACHINE = 'box-1', SESSION = 'rm-agy';
const SSH = process.env.P452_SSH;
if (!SSH) { console.error('P452_SSH가 없다'); process.exit(2); }
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-p452-projects'), ATRIUM_CLAUDE_DESKTOP: 'none',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
const { alertText } = await import(toUrl(path.join(REPO, 'app', 'src', 'renderer', 'lib', 'usage.js')));
const KO = (await import(toUrl(path.join(REPO, 'app', 'src', 'renderer', 'locales', 'ko.js')))).default;
const EN = (await import(toUrl(path.join(REPO, 'app', 'src', 'renderer', 'locales', 'en.js')))).default;
const say = (L, x) => x.key.split('.').reduce((o, k) => o && o[k], L).replace(/\{(\w+)\}/g, (_, k) => String(x.vars[k]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logFile = path.join(OUT, 'p452-pc.txt');
const log = (...a) => { const s = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); fs.appendFileSync(logFile, s + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 1200) : '')); };
const sid = () => { const l = call('session.list'); return (l.sessions || l).find((s) => s.name === SESSION).sessionId; };
// 리셋은 고정 시각(reset_time)으로 준다(시험이 길어도 같은 리셋 열쇠)
// P452_RUN=n이면 리셋을 n×30분 미룬다(같은 판에서 다시 돌릴 때 앞 회차의 알린 열쇠와 겹치지 않게)
const SHIFT = (Number(process.env.P452_RUN) || 0) * 30 * 60000;
const R5 = new Date(Date.now() + 2 * 3600000 + SHIFT).toISOString(), RW = new Date(Date.now() + 4 * 86400000 + SHIFT).toISOString();
function fire(u5, uw) {
  const j = JSON.stringify({ plan_tier: 'Google AI Pro', quota: { 'gemini-5h': { remaining_fraction: +(1 - u5 / 100).toFixed(4), reset_time: R5 }, 'gemini-weekly': { remaining_fraction: +(1 - uw / 100).toFixed(4), reset_time: RW }, '3p-5h': { remaining_fraction: 0.01, reset_in_seconds: 3600 } } });
  const cmd = `D=~/.atrium-remote/${BOARD}; cd ~/atrium-exp/p452 && printf '%s' '${j}' | ATRIUM_DATA_DIR=$D ATRIUM_PORT_FILE=$D/port ATRIUM_SESSION_ID=${sid()} $D/node/bin/node $D/lib/bin/atrium-statusline.mjs agy --default none >/dev/null; echo exit=$?`;
  const r = execFileSync('ssh', ['-o', 'BatchMode=yes', SSH, cmd], { encoding: 'utf8', timeout: 60000 }).trim();
  log(`fire 5h ${u5}% · 주간 ${uw}% → ${r}`);
}
const remoteOf = () => { const v = call('usage.get'); const m = (v.remote || []).find((x) => x.name === MACHINE); return { v, m }; };
const pctOf = (e, id) => { const w = e && e.windows.find((x) => x.id === id); return w ? Math.round(w.usedPct) : null; };
function mainLog() { // 창 main 기록에서 OS 알림을 띄운 열쇠(notification shown … usage|…)
  const files = []; const walk = (d, n = 0) => { if (n > 5) return; let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, n + 1); else if (e.name === 'app-main.log') files.push(p); } };
  walk(DEV);
  return files.flatMap((f) => fs.readFileSync(f, 'utf8').split(/\r?\n/)).filter((l) => /notification shown .*usage\|/.test(l));
}
async function waitReady(ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const m = call('machines.list').find((x) => x.name === MACHINE); if (m && m.connected && m.cli && m.cli.state === 'ready' && m.back && m.back.state === 'up') return true; } catch {}
    await sleep(2000);
  }
  return false;
}

async function main() {
  const pw = await import('playwright');
  const browser = await pw.chromium.connectOverCDP('http://127.0.0.1:' + CDP);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools'));
  try {
    await page.reload(); // 앞 회차가 단 usage.alert 수신기를 떼어 낸다
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
    call('settings.set', { key: 'language', value: 'ko' });
    call('settings.set', { key: 'usageAlerts', value: true });
    // 창이 받은 usage.alert(백엔드가 고른 클라이언트에서 Usage.jsx가 OS 알림을 부른다)
    await page.evaluate(() => { window.__p452 = []; window.__mt.api.on('usage.alert', (a) => window.__p452.push(a)); });
    const got = () => page.evaluate(() => window.__p452.slice());
    const shown0 = mainLog().length;

    // 1) 90%를 넘김 → 알림 한 번(5시간만), 제목에 기계 이름
    fire(92, 50); await sleep(3500);
    let a = await got();
    check('원격 5시간 92% → usage.alert 한 번(machine box-1, Gemini 5시간)', a.length === 1 && a[0].machine === MACHINE && a[0].window === 'gemini-5h' && Math.round(a[0].usedPct) === 92, a);
    const tko = say(KO, alertText(a[0] || { provider: 'agy', usedPct: 0 }).title), ten = say(EN, alertText(a[0] || { provider: 'agy', usedPct: 0 }).title);
    log('알림 제목 ko:', tko, '/ en:', ten);
    check('알림 제목에 기계 이름', tko === '원격 box-1 · AGY 사용량 92%' && ten === 'Remote box-1 · AGY usage 92%', [tko, ten]);
    await sleep(1500);
    const shown = mainLog().slice(shown0);
    log('창 main 알림 기록:', shown);
    check('창이 OS 알림을 띄웠다(main 기록: usage|remote|box-1|agy|gemini-5h|…)', shown.length === 1 && shown[0].includes('usage|remote|box-1|agy|gemini-5h|'), shown);
    let { v, m } = remoteOf();
    check('P451: 이 PC AGY 값(알약)은 원격 값에 영향받지 않는다', !v.providers.agy && pctOf(m.providers.agy, 'gemini-5h') === 92, { local: v.providers.agy, remote: m && m.providers.agy && m.providers.agy.windows.map((w) => [w.id, w.usedPct]) });
    const pillAgy = await page.evaluate(() => !!document.querySelector('[data-role=usage] [data-provider=agy]'));
    check('P451: 알약에 AGY(원격 값)가 나오지 않는다', !pillAgy);

    // 2) 같은 리셋 안에서 다시 넘김 → 없음
    fire(95, 50); await sleep(3500);
    a = await got();
    check('같은 리셋에서 95% → 다시 울리지 않는다', a.length === 1, a.map((x) => x.key));

    // 3) usageAlerts 끔 → 주간 93%도 없음. 다시 켜고 값이 바뀌면 그때 주간이 울린다(끈 동안 알린 것으로 적지 않음)
    call('settings.set', { key: 'usageAlerts', value: false });
    fire(95, 93); await sleep(3500);
    a = await got();
    check('usageAlerts 끔 → 주간 93%에도 알림 없음', a.length === 1, a.map((x) => x.key));
    ({ m } = remoteOf());
    check('끈 동안에도 값은 들어온다(펼침 원격 묶음)', pctOf(m.providers.agy, 'gemini-weekly') === 93);
    call('settings.set', { key: 'usageAlerts', value: true });
    fire(95, 94); await sleep(3500);
    a = await got();
    check('다시 켜고 주간 94% → 주간 알림 한 번', a.length === 2 && a[1].window === 'gemini-weekly' && a[1].machine === MACHINE, a.map((x) => x.key));

    // 4) 개발자 스위치 끔 → 원격 알림 없음(앞문이 닫혀 값도 오지 않는다). 다시 켜면 같은 리셋엔 없음
    call('settings.set', { key: 'remoteMachines', value: false });
    await sleep(3000);
    try { fire(99, 99); } catch (e) { log('스위치 끔 fire 실패(예상 가능):', String(e.message).slice(0, 200)); }
    await sleep(3000);
    a = await got();
    check('스위치 끔 → 원격 알림 없음', a.length === 2, a.map((x) => x.key));
    check('스위치 끔 → usage.get에 remote 칸 없음', !('remote' in call('usage.get')));
    call('settings.set', { key: 'remoteMachines', value: true });
    check('스위치 다시 켬 → box-1 다시 준비', await waitReady());
    fire(96, 95); await sleep(3500);
    a = await got();
    check('스위치 다시 켠 뒤 같은 리셋 96%·95% → 다시 울리지 않는다', a.length === 2, a.map((x) => x.key));

    // 5) 판(백엔드)을 다시 켬 → 같은 리셋엔 두 번 울리지 않는다
    atrium('backend', 'stop');
    await sleep(1500);
    try { atrium('backend', 'start'); } catch (e) { log('backend start:', String(e.message).slice(0, 200)); }
    check('판 다시 켬 → box-1 다시 준비', await waitReady(120000));
    await page.waitForFunction(() => window.__mt.api.conn && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 }).catch(() => log('창 다시 붙기 기다림 시간 넘음'));
    await sleep(2000);
    fire(97, 96); await sleep(4000);
    a = await got();
    check('판을 다시 켠 뒤 같은 리셋 97%·96% → 다시 울리지 않는다', a.length === 2, a.map((x) => x.key));
    log('창 main 알림 기록(끝):', mainLog().slice(shown0));
    check('OS 알림은 모두 두 번(5시간, 주간)', mainLog().slice(shown0).length === 2);

    // 6) 그림: 펼침(원격 묶음, 꼬리 글) ko·en
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      await page.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {});
      await sleep(800);
      await page.click('[data-role=usage]');
      await page.waitForSelector('[data-role=usage-list] [data-role=usage-remote]', { timeout: 20000 });
      await sleep(500);
      const foot = await page.locator('[data-role=usage-alerts]').innerText();
      const want = lang === 'ko' ? KO.p452.alertsOnRemote : EN.p452.alertsOnRemote;
      check(`[${lang}] 펼침 꼬리 글: 원격 포함, 설정 › 알림·사용량`, foot.trim() === want, foot);
      const box = await page.locator('[data-role=usage-list]').boundingBox(); const tr = await page.locator('[data-role=usage]').first().boundingBox();
      const x = Math.min(box.x, tr.x) - 10;
      await page.screenshot({ path: path.join(OUT, `pc-dropdown-${lang}.png`), clip: { x, y: tr.y - 10, width: Math.max(box.x + box.width, tr.x + tr.width) - x + 10, height: box.y + box.height - tr.y + 20 } });
      await page.keyboard.press('Escape'); await page.mouse.click(700, 600); await sleep(300);
    }
    // usageAlerts 끔 꼬리 글(ko)
    call('settings.set', { key: 'language', value: 'ko' });
    call('settings.set', { key: 'usageAlerts', value: false });
    fire(98, 97); // 창의 alertsOn은 다음 usage.updated에 바뀐다(설정을 바꿔도 사용량을 다시 보내지 않는다, P211부터 그대로)
    await sleep(2500);
    await page.click('[data-role=usage]');
    await page.waitForSelector('[data-role=usage-alerts]');
    const offFoot = await page.locator('[data-role=usage-alerts]').innerText();
    check('[ko] 꺼짐 꼬리 글: 설정 › 알림·사용량', offFoot.trim() === KO.usage.alertsOff, offFoot);
    await page.screenshot({ path: path.join(OUT, 'pc-dropdown-off-ko.png'), clip: await page.locator('[data-role=usage-alerts]').boundingBox().then((b) => ({ x: b.x - 12, y: b.y - 40, width: b.width + 24, height: b.height + 52 })) });
    await page.keyboard.press('Escape'); await page.mouse.click(700, 600);
    call('settings.set', { key: 'usageAlerts', value: true });

    // 7) 새 세션 창 오류 글(ko): 원격 기계에 AGY 밖 종류를 띄우면 백엔드가 p447.err.machineAgyOnly를 돌려준다.
    //    새 세션 창은 원격을 고르면 AGY로 고정하므로, 창의 api.call에서 kind만 claude로 바꿔 그 오류가 창 알림에 어떻게 보이는지 본다
    await page.evaluate(() => { const api = window.__mt.api; const orig = api.call.bind(api); window.__p452orig = orig; api.call = (m, p, ...r) => orig(m, m === 'session.spawn' && p && p.machine ? { ...p, kind: 'claude' } : p, ...r); });
    await page.evaluate(() => window.__mt.pinBottom && window.__mt.pinBottom(true)); await sleep(500);
    await page.click('[data-role=chip-spawn], [data-action=chip-spawn]').catch(async () => { await page.evaluate(() => document.querySelector('[data-role=chip-spawn],[data-action=chip-spawn]')?.click()); });
    await page.waitForSelector('[data-role=spawn] [data-field=machine]', { timeout: 15000 });
    await page.selectOption('[data-role=spawn] [data-field=machine]', MACHINE);
    await page.fill('[data-role=spawn] [data-field=rcwd]', '~/atrium-exp/p452/a');
    await page.fill('[data-role=spawn] [data-field=name]', 'rm-x');
    await page.click('[data-action=spawn-submit]');
    await page.waitForSelector('.mt-toasts .mt-toast, .mt-toasts > *', { timeout: 15000 });
    await sleep(500);
    const toastText = await page.evaluate(() => [...document.querySelectorAll('.mt-toasts > *')].map((x) => x.innerText).join(' | '));
    check('[ko] 새 세션 창 오류 글: "원격에서는 Antigravity 세션만 띄웁니다"', toastText.includes('원격에서는 Antigravity 세션만 띄웁니다') && !toastText.includes('원격 기계'), toastText);
    await page.screenshot({ path: path.join(OUT, 'spawn-error-ko.png') });
    await page.evaluate(() => { window.__mt.api.call = window.__p452orig; });
    await page.keyboard.press('Escape');
  } finally { await browser.close().catch(() => {}); }
}

try { await main(); } catch (e) { check('시험이 끝까지 돌았다', false, e.stack || e.message); }
finally {
  fs.writeFileSync(path.join(OUT, 'p452-pc.json'), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
