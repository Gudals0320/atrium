// P347 창 시험: 화면 정리 두 가지의 전·후 그림과 판정.
// 1) 설정 › 알림·사용량과 사용량 알약 펼침에 Hermes 줄이 없다(흉내 값에 hermes가 있어도), 2) 명령 줄 위 알약과 위 오른쪽에 "변경 내역"이 없다(복귀 요약 창도), 좁은 창에서 위 두 무리가 겹치지 않는다.
// 판: 따로 띄운 개발용 판(atrium-dev-p347, 48093, backend/.dev)만. 창의 원격 디버깅 포트 9574. 한 번에 한 창.
// 세션: 셸 하나(p347-a). 사용량은 흉내(usage.updated).
// 실행: node app/test/e2e/p347-ui.mjs <setup|shots|stop> [round]   (round: before|after, 판정은 after만). 결과는 experiments/p347/<round>/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'shots';
const ROUND = process.argv[3] || 'after';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p347', ROUND);
const BOARD = 'atrium-dev-p347', PORT = '48093', DEBUG = '9574';
const DIR = labDir('mtask-p347-a');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p347', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p347-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger(`p347-${WHAT}-${ROUND}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const judge = ROUND.startsWith('after');
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...opts }).then(() => log(`그림 ${name}.png`)).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }

// 사용량 흉내: Claude·Codex와 Hermes(Codex와 같은 계정·다른 계정 둘), DeepSeek 잔액
const FAKE_USAGE = (sep) => {
  const now = Date.now(), w = (id, p) => ({ id, usedPct: p, resetsAt: now + 3600000 * (id === '5h' ? 2 : 50) });
  return { providers: {
    claude: { provider: 'claude', source: 'statusline', at: now - 60000, windows: [w('5h', 32), w('week', 58)] },
    codex: { provider: 'codex', source: 'rollout', at: now - 90000, plan: 'pro', windows: [w('5h', 12), w('week', 40)] },
    hermes: { provider: 'hermes', source: 'probe:hermes', at: now - 30000, hermesProvider: sep ? 'anthropic' : 'openai-codex', plan: sep ? 'Max' : 'pro', sameAs: sep ? null : 'codex', windows: [w('5h', 41)] },
    deepseek: { provider: 'deepseek', source: 'probe:balance', at: now - 30000, windows: [], balance: { total: 7.25, currency: 'USD' } },
  }, probing: [] };
};
const topClip = (W) => ({ x: Math.max(0, W - 760), y: 0, width: Math.min(760, W), height: 64 });

async function setup() {
  fs.mkdirSync(DIR, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  call('settings.set', { key: 'usageProbe', value: false }); // 시험 판이 실제 하네스에 사용량을 묻지 않게
  const have = new Set(call('session.list').map((s) => s.name));
  if (!have.has('p347-a')) log(atrium('--json', 'spawn', DIR, '--kind', 'shell', '--name', 'p347-a').slice(0, 160));
  await sleep(2000);
  check('셸 하나가 떴다', call('session.list').some((s) => s.name === 'p347-a'));
}

async function shots() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, ...AWAKE] });
  try {
    await awayWin(app);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(2500);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      await page.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {}); await sleep(800);
      await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {}); await sleep(600);
      // 위 오른쪽
      await shot(page, `top-${lang}`, { clip: topClip(1600) });
      const top = await page.evaluate(() => ({ changes: !!document.querySelector('[data-action=changes]'), order: [...document.querySelectorAll('[data-role=top-right] > *')].map((e) => e.dataset.role || e.dataset.action || e.className) }));
      log(`[${lang}] 위 오른쪽 ${JSON.stringify(top)}`);
      if (judge) check(`[${lang}] 위 오른쪽에 변경 내역 단추가 없다`, !top.changes, top.order);
      // 좁은 창(접기 단계)
      await page.setViewportSize({ width: 900, height: 1000 }).catch(() => {}); await sleep(1500);
      await shot(page, `top-narrow-${lang}`, { clip: { x: 0, y: 0, width: 900, height: 110 } });
      const narrow = await page.evaluate(() => { const tr = document.querySelector('[data-role=top-right]'), tl = document.querySelector('[data-role=top-left]'); const r = (e) => e && e.getBoundingClientRect(); const a = r(tl), b = r(tr); return { fit: tl && tl.dataset.fit, trCompact: tr && tr.classList.contains('compact'), overlap: !!(a && b && a.right > b.left && a.bottom > b.top && a.top < b.bottom) }; });
      log(`[${lang}] 좁은 창 ${JSON.stringify(narrow)}`);
      if (judge) check(`[${lang}] 좁은 창(900): 두 무리가 겹치지 않는다`, !narrow.overlap, narrow);
      await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {}); await sleep(1200);
      // 명령 줄 위 알약
      await page.mouse.move(800, 985); await sleep(900);
      await page.evaluate(() => { const st = window.__mt.getState(); if (st.bottomShow) st.bottomShow(); });
      await sleep(500);
      await shot(page, `chips-${lang}`, { clip: { x: 0, y: 820, width: 1600, height: 180 } });
      const chips = await page.evaluate(() => [...document.querySelectorAll('[data-role=chips] [data-action]')].map((b) => b.dataset.action));
      log(`[${lang}] 알약 ${JSON.stringify(chips)}`);
      if (judge) check(`[${lang}] 명령 줄 위 알약에 변경 내역이 없다`, chips.length && !chips.includes('chip-changes'), chips);
      // 복귀 요약(변경 내역 창)
      const hasShow = await page.evaluate(() => typeof window.__mt.getState().showChanges === 'function');
      if (hasShow) { await page.evaluate(() => window.__mt.getState().showChanges(600)); await sleep(1200); await shot(page, `return-${lang}`); await page.click('[data-action=return-close]').catch(() => {}); await sleep(300); }
      if (judge) check(`[${lang}] 복귀 요약 창 코드가 없다(showChanges, return-summary)`, !hasShow && !(await page.$('[data-role=return-summary]')), { hasShow });
      // 사용량 알약 펼침(흉내: Hermes 같은 계정 → 다른 계정)
      for (const sep of [false, true]) {
        await page.evaluate((x) => window.__mt.api.emit('usage.updated', x), FAKE_USAGE(sep)); await sleep(300);
        await page.click('[data-role=usage]').catch((e) => log('usage 누르기 ' + e.message.slice(0, 80)));
        await page.waitForSelector('[data-role=usage-list]', { timeout: 8000 }).catch(() => {});
        // 펼치면 판이 실제 값(usage.refresh)을 다시 보낸다: 그 뒤에 흉내를 한 번 더 넣는다
        await sleep(900); await page.evaluate((x) => window.__mt.api.emit('usage.updated', x), FAKE_USAGE(sep)); await sleep(500);
        const box = await page.locator('[data-role=usage-list]').boundingBox().catch(() => null);
        const tr = await page.locator('[data-role=top-right]').boundingBox().catch(() => null);
        if (box && tr) await shot(page, `usage-${sep ? 'sep' : 'same'}-${lang}`, { clip: { x: Math.min(box.x, tr.x) - 10, y: 0, width: Math.max(box.x + box.width, tr.x + tr.width) - Math.min(box.x, tr.x) + 20, height: box.y + box.height + 20 } });
        const u = await page.evaluate(() => ({ text: (document.querySelector('[data-role=usage-list]') || {}).innerText || '', extras: [...document.querySelectorAll('[data-role=usage-extra]')].map((e) => e.dataset.provider), merged: !!document.querySelector('[data-role=usage-merged]') }));
        log(`[${lang}] 사용량(${sep ? '다른 계정' : '같은 계정'}) ${JSON.stringify(u).slice(0, 600)}`);
        if (judge) check(`[${lang}] 사용량 펼침에 Hermes 줄이 없다(${sep ? '다른 계정' : '같은 계정'} 흉내)`, !/Hermes/.test(u.text) && !u.extras.includes('hermes') && !u.merged && u.extras.includes('deepseek'), u);
        await page.keyboard.press('Escape'); await sleep(400);
      }
      // 설정 › 알림·사용량
      await page.click('[data-action=settings-open]');
      await page.click('[data-role=settings-tabs] [data-tab=alerts]').catch((e) => log('알림 탭 ' + e.message.slice(0, 80)));
      await page.waitForSelector('[data-role=usage-probe-setting]', { timeout: 10000 }).catch(() => {}); await sleep(600);
      await shot(page, `settings-alerts-${lang}`);
      const s = await page.evaluate(() => ({ hermesRow: !!document.querySelector('[data-role=usage-hermes-setting]'), text: (document.querySelector('[data-role=settings]') || document.body).innerText.includes('Hermes') }));
      log(`[${lang}] 설정 ${JSON.stringify(s)}`);
      if (judge) check(`[${lang}] 설정 › 알림·사용량에 Hermes 사용량 줄이 없다`, !s.hermesRow && !s.text, s);
      await page.keyboard.press('Escape'); await sleep(500);
      if (await page.$('[data-role=settings]')) { await page.keyboard.press('Escape'); await sleep(400); }
    }
  } finally { await closeApp(app); }
}

async function stopAll() {
  try { if (call('session.list').some((s) => s.name === 'p347-a')) log(atrium('kill', 'p347-a', '--yes')); } catch (e) { log('kill ' + e.message); }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log('terminal stop ' + e.message); }
  try { log(atrium('backend', 'stop')); } catch (e) { log('backend stop ' + e.message); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'shots') await shots();
  else if (WHAT === 'stop') await stopAll();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `p347-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
