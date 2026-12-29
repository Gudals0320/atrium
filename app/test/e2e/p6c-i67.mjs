// P6c 창 시험 I7: 설정의 트레이 상주 켜고 끄기.
// 실행: cd app && npm run build && MT_E2E_OUT=p6c node test/e2e/p6c-i67.mjs
import { launch, logger, closeApp, shot, until, call, st } from './p6c-lib.mjs';

const log = logger('p6c-i67');
const { app, page } = await launch({ log });
const trayState = () => app.evaluate(() => global.__mtTray && global.__mtTray.state());
try {
  log('트레이(처음)', await trayState(), '창 설정', await st(page, () => window.__mt.getState().settings));
  await page.locator('[data-action="settings-open"]').click();
  const box = page.locator('[data-field="setting-tray"]');
  await box.waitFor();
  await box.check();
  await until(async () => (await trayState())?.hasTray === true, 10000, 300);
  log('켠 뒤', await trayState(), '판 설정', (await call(page, 'settings.get')).settings);
  await shot(page, 'i7-1-settings-tray-on', log);
  await box.uncheck();
  await until(async () => (await trayState())?.hasTray === false, 10000, 300);
  log('끈 뒤', await trayState(), '판 설정', (await call(page, 'settings.get')).settings);
  await page.keyboard.press('Escape');
  log('끝');
} catch (e) { log('실패', e.stack || e.message); await shot(page, 'i67-fail', log).catch(() => {}); process.exitCode = 1; }
finally {
  await call(page, 'settings.set', { tray: false }).catch(() => {});
}
await closeApp(app);
process.exit();
