// 여러 개 고르기와 일괄 보관·삭제 창 시험. 판: 터미널 세션 atrium-dev-msel, 포트 48231, 이 워크트리의 backend/.dev/msel(데이터·창 프로필).
// 시험 폴더는 새로 만든 atrium-lab\mtask-msel-ws\demo 하나, 세션은 셸 넷(m1~m4). m1~m3은 페이지 안 흉내(session.updated)로 claude 종류로 보이게 하고 m2는 작업 중으로 둔다.
// 사용: MT_E2E_OUT=msel node app/test/e2e/multi-select.mjs   (판 값은 이 파일이 넣는다. 결과는 experiments/msel/)
// 차례: 1 Ctrl+머리줄 누르기 두 번 = 둘 고르기, 화면 그대로, 명령줄 @m1 @m2, 위 막대 하나에 보관·삭제 → 2 Ctrl+본문(터미널) 누르기도 화면 그대로
//   → 3 본문을 친 뒤 Ctrl로 더하기·빼기 = 앞머리만 바뀜 → 4 빈 판 누르기 = 고름·태그 풀림 → 5 Ctrl+빈 판 끌기 상자 = 넷 고르기(셸 m4는 태그에서 빠짐)
//   → 6 Shift+끌기 상자 그대로 → 7 Delete = 세 단추 닫기 확인(P22), Delete 한 번 더 = 삭제 고름(P28), Esc → 8 막대 보관 = 보관만 묻는 확인, 작업 중 표시
//   → 9 m3·m4 보관 → 10 m1·m2 삭제 → 11 Ctrl+머리줄 끌기는 고르기 상자가 아니라 노드 끌기(H5) → 12 일부 실패 알림 한 줄
//   5b: 여럿 고른 태그 뒤 사이드바로 옮기면 그 세션 하나(P456), 빈 판 누르기로 지움. 보관·삭제는 위쪽 고른 노드 막대(Search.jsx SelectionBar)에 있다
import fs from 'node:fs';
import path from 'node:path';
import { launch, closeApp, OUT, REPO, sleep, logger } from './harness.mjs';
import { labDir } from './lib/lab.mjs';

const DEV = path.join(REPO, 'backend', '.dev', 'msel');
const WS = labDir('mtask-msel-ws\\demo');
const PROJECTS = labDir('mtask-msel-projects');
for (const d of [DEV, WS, PROJECTS]) fs.mkdirSync(d, { recursive: true });
const env = { ATRIUM_TERMINAL_SESSION: 'atrium-dev-msel', ATRIUM_HERDR_SESSION: 'atrium-dev-msel', ATRIUM_PORT: '48231', ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'), ATRIUM_CLAUDE_PROJECTS: PROJECTS, ATRIUM_CLAUDE_DESKTOP: 'none', MT_HERDR_SESSION: 'atrium-dev-msel' };
const log = logger('multi-select');
const results = [];
const step = (name, ok, detail) => { results.push({ name, ok: !!ok }); log(`${ok ? '통과' : '실패'} ${name}`, detail ?? ''); };
const until = async (fn, ms = 20000, every = 200) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } };

const { app, page } = await launch({ env, log });
const call = (m, p = {}) => page.evaluate(([mm, pp]) => window.__mt.api.call(mm, pp), [m, p]);
const shot = async (n) => { await page.screenshot({ path: path.join(OUT, `${n}.png`) }); };
const selected = () => page.evaluate(() => { const st = window.__mt.getState(); return st.selected.map((id) => st.sessions.get(id).name).sort(); });
const cmdText = () => page.locator('.mt-cmd-input').inputValue();
const vp = () => page.evaluate(() => window.__mtFlow.getViewport());
const sameVp = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 1e-4;
const names = ['m1', 'm2', 'm3', 'm4'];
const sid = (n) => page.evaluate((nn) => { const s = [...window.__mt.getState().sessions.values()].find((x) => x.name === nn); return s ? s.sessionId : null; }, n);
const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
const ctrlHead = async (n) => { await page.locator(`.mt-node[data-name="${n}"] .mt-node-head`).first().click({ modifiers: ['Control'], position: { x: 60, y: 10 } }); await sleep(350); };
const fakeWorking = () => page.evaluate(() => { const st = window.__mt.getState(); const s = [...st.sessions.values()].find((x) => x.name === 'm2'); if (s) window.__mt.api.emit('session.updated', { ...s, state: 'working' }); }); // 닫기 확인의 작업 중 표시만 흉내
const rectOf = (n) => page.locator(`.react-flow__node[data-id="${n}"]`).first().boundingBox();

try {
  await call('settings.set', { key: 'language', value: 'ko' });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 921));
  for (const n of [...names, 'x1', 'x2']) { const id = await sid(n); if (id) await call('session.kill', { session: id, confirm: true, after: 'delete' }).catch(() => {}); } // 지난 실행이 남긴 것
  await until(async () => !(await Promise.all([...names, 'x1', 'x2'].map(sid))).some(Boolean), 60000);
  for (const n of names) if (!(await sid(n))) await call('session.spawn', n === 'm4' ? { cwd: WS, kind: 'shell', name: n } : { cwd: WS, kind: 'claude', model: 'haiku', name: n }); // 첫 지시 없음(턴이 돌지 않는다)
  await until(async () => (await Promise.all(names.map((n) => page.locator(`.mt-node[data-name="${n}"]`).count()))).every((c) => c > 0), 60000);
  await page.evaluate(() => window.__mtFlow.fitView({ padding: 0.25 })); await sleep(900);
  await blur();
  await page.evaluate(() => window.__mt.getState().clearSelection()); await sleep(300);

  // 1 Ctrl+머리줄 두 번
  let v0 = await vp();
  await ctrlHead('m1'); await ctrlHead('m2');
  let v1 = await vp();
  step('1 Ctrl+머리줄 누르기 = 둘 고르기', JSON.stringify(await selected()) === '["m1","m2"]', await selected());
  step('1 화면(시점) 그대로', sameVp(v0, v1), { v0, v1 });
  step('1 명령줄 = @m1 @m2', (await cmdText()) === '@m1 @m2 ', await cmdText());
  const bar = page.locator('[data-role="selection"]'); // 위쪽 고른 노드 막대(Search.jsx SelectionBar)에 보관·삭제가 있다
  step('1 위 막대 하나에 2개 선택·보관·삭제', (await bar.count()) === 1 && (await bar.locator('[data-action="selection-archive"]').count()) === 1 && (await bar.locator('[data-action="selection-delete"].danger').count()) === 1 && (await page.locator('[data-role="group-actions"]').count()) === 0 && (await bar.textContent()).includes('2개'), await bar.textContent().catch(() => null));
  await shot('1-two');

  // 2 Ctrl+본문(터미널) 누르기
  v0 = await vp();
  const body = page.locator('.mt-node[data-name="m3"] .mt-term-wrap, .mt-node[data-name="m3"] .mt-node-body').first();
  await body.click({ modifiers: ['Control'], position: { x: 80, y: 60 } }); await sleep(700);
  v1 = await vp();
  step('2 Ctrl+본문 누르기 = 더하기', JSON.stringify(await selected()) === '["m1","m2","m3"]', await selected());
  step('2 화면(시점) 그대로', sameVp(v0, v1), { v0, v1 });
  step('2 명령줄 = @m1 @m2 @m3', (await cmdText()) === '@m1 @m2 @m3 ', await cmdText());

  // 3 본문을 친 뒤 더하기·빼기
  await page.locator('.mt-cmd-input').click(); await page.keyboard.type('안녕 hello');
  await blur();
  await ctrlHead('m1');
  step('3 Ctrl로 빼기 = 앞머리만 바뀜', (await cmdText()) === '@m2 @m3 안녕 hello', await cmdText());
  await ctrlHead('m1');
  step('3 Ctrl로 더하기 = 앞머리만 바뀜', (await cmdText()) === '@m2 @m3 @m1 안녕 hello' || (await cmdText()) === '@m1 @m2 @m3 안녕 hello', await cmdText());

  // 4 빈 판 누르기
  const vpBox = await page.locator('.react-flow__pane').boundingBox();
  const empty = { x: vpBox.x + 40, y: vpBox.y + vpBox.height - 140 };
  await page.mouse.click(empty.x, empty.y); await sleep(500);
  step('4 빈 판 누르기 = 고름 풀림', (await selected()).length === 0, await selected());
  step('4 고름 태그만 빠지고 본문은 남음', (await cmdText()) === '안녕 hello', await cmdText());
  await page.locator('.mt-cmd-input').fill(''); await blur();

  // 5 Ctrl+빈 판 끌기
  const rs = await Promise.all(names.map(async (n) => rectOf(await sid(n))));
  const x0 = Math.min(...rs.map((r) => r.x)) - 30, y0 = Math.min(...rs.map((r) => r.y)) - 30;
  const x1 = Math.max(...rs.map((r) => r.x + r.width)) + 30, y1 = Math.max(...rs.map((r) => r.y + r.height)) + 30;
  log('상자', { x0, y0, x1, y1 });
  await page.keyboard.down('Control');
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 8 }); await page.mouse.move(x1, y1, { steps: 8 });
  await shot('5-box');
  await page.mouse.up(); await page.keyboard.up('Control'); await sleep(600);
  step('5 Ctrl+끌기 상자 = 넷 고르기', JSON.stringify(await selected()) === '["m1","m2","m3","m4"]', await selected());
  step('5 명령줄 = 셸 뺀 셋', (await cmdText()) === '@m1 @m2 @m3 ', await cmdText());
  step('5 막대 4개 선택', (await bar.textContent()).includes('4개'));
  await shot('5-four');
  // 5b 여럿 고른 태그 뒤 사이드바로 옮기기 = 앞머리가 그 세션 하나(P456 sideTag)
  if (!(await page.$('[data-sb=session]'))) { await page.click('[data-action=sidebar]'); await sleep(900); }
  await page.click('[data-sb=session][data-name="m2"]'); await sleep(700);
  step('5b 사이드바 m2 = 명령줄 @m2 하나', (await cmdText()) === '@m2 ', await cmdText());
  await page.click('[data-action=sidebar]').catch(() => {}); await sleep(600);
  await page.evaluate(() => window.__mtFlow.fitView({ padding: 0.25 })); await sleep(900);
  await page.mouse.click(empty.x, empty.y); await sleep(400);
  step('5b 빈 판 누르기 = 저절로 넣은 @m2 지움', (await cmdText()) === '', await cmdText());
  await page.keyboard.down('Control');
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 10 }); await page.mouse.up();
  await page.keyboard.up('Control'); await sleep(600);
  step('5b 다시 Ctrl 상자 = 넷, @m1 @m2 @m3', (await selected()).length === 4 && (await cmdText()) === '@m1 @m2 @m3 ', await cmdText());

  // 6 Shift+끌기 그대로
  await page.mouse.click(empty.x, empty.y); await sleep(400);
  await page.keyboard.down('Shift');
  await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 10 }); await page.mouse.up();
  await page.keyboard.up('Shift'); await sleep(600);
  step('6 Shift+끌기 상자 그대로', (await selected()).length === 4, await selected());

  // 7 Delete = 세 단추 확인
  await blur();
  await page.keyboard.press('Delete'); await sleep(500);
  const dlg = page.locator('[data-role="close-dialog"]');
  step('7 Delete = 닫기 확인(보관·삭제·취소)', (await dlg.getAttribute('data-count')) === '4' && (await dlg.locator('[data-action="close-archive"]').count()) === 1 && (await dlg.locator('[data-action="close-delete"]').count()) === 1);
  await page.keyboard.press('Delete'); await sleep(200);
  step('7 Delete 한 번 더 = 삭제 고름(P28)', (await dlg.locator('[data-action="close-delete"].armed').count()) === 1);
  await page.keyboard.press('Escape'); await sleep(300);
  step('7 Esc = 취소', (await dlg.count()) === 0 && (await selected()).length === 4);

  // 8 막대 보관 = 보관만 묻는 확인
  await fakeWorking(); await bar.locator('[data-action="selection-archive"]').click(); await sleep(150);
  step('8 보관 확인: 보관·취소만', (await dlg.locator('[data-action="close-archive"]').count()) === 1 && (await dlg.locator('[data-action="close-delete"]').count()) === 0);
  step('8 작업 중 세션 표시', (await dlg.locator('[data-name="m2"][data-busy="working"]').count()) === 1 && (await dlg.locator('[data-role="close-busy"]').count()) === 1);
  await shot('8-archive-confirm');
  await dlg.locator('[data-action="close-cancel"]').click(); await sleep(300);

  // 9 m3·m4 보관
  await page.mouse.click(empty.x, empty.y); await sleep(300);
  await ctrlHead('m3'); await ctrlHead('m4');
  await bar.locator('[data-action="selection-archive"]').click(); await sleep(300);
  await dlg.locator('[data-action="close-archive"]').click();
  const gone34 = await until(async () => !(await sid('m3')) && !(await sid('m4')), 60000, 500);
  step('9 m3·m4 보관 = 판에서 닫힘', !!gone34);
  await shot('9-archived');

  // 11 (삭제 전에) Ctrl+머리줄 끌기 = 노드 끌기(상자 아님)
  const m1 = await sid('m1');
  const before = await page.evaluate((id) => ({ ...window.__mt.getState().nodes.get(id) }), m1);
  const hb = await page.locator('.mt-node[data-name="m1"] .mt-node-head').first().boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.move(hb.x + 60, hb.y + 10); await page.mouse.down(); await page.mouse.move(hb.x + 60, hb.y - 40, { steps: 10 }); // 위쪽 빈자리로(다른 노드에 겹치지 않게)
  const boxShown = await page.locator('.react-flow__selection').count();
  await page.mouse.up(); await page.keyboard.up('Control'); await sleep(900);
  const after = await page.evaluate((id) => ({ ...window.__mt.getState().nodes.get(id) }), m1);
  step('11 Ctrl+머리줄 끌기 = 노드 끌기(상자 없음)', boxShown === 0 && (after.y !== before.y || after.x !== before.x), { boxShown, before: [before.x, before.y], after: [after.x, after.y] });

  // 10 m1·m2 삭제
  await page.mouse.click(empty.x, empty.y); await sleep(300);
  await ctrlHead('m1'); await ctrlHead('m2');
  await bar.locator('[data-action="selection-delete"]').click(); await sleep(300);
  step('10 삭제 확인: 삭제·취소만', (await dlg.locator('[data-action="close-delete"]').count()) === 1 && (await dlg.locator('[data-action="close-archive"]').count()) === 0);
  await dlg.locator('[data-action="close-delete"]').click();
  const gone12 = await until(async () => !(await sid('m1')) && !(await sid('m2')), 60000, 500);
  step('10 m1·m2 삭제 = 판에서 닫힘', !!gone12);
  await sleep(800);
  const toasts = await page.locator('.mt-toast, [data-role="toast"]').allTextContents().catch(() => []);
  log('알림', toasts);
  await shot('10-deleted');

  // 12 일부 실패: x1의 닫기만 실패하게 흉내 내면 x2는 보관되고, 실패한 이름과 까닭이 알림 한 줄로 뜬다
  for (const n of ['x1', 'x2']) await call('session.spawn', { cwd: WS, kind: 'shell', name: n });
  await until(async () => (await page.locator('.mt-node[data-name="x1"]').count()) && (await page.locator('.mt-node[data-name="x2"]').count()), 60000);
  await page.evaluate(() => window.__mtFlow.fitView({ padding: 0.25 })); await sleep(900);
  const xid = await sid('x1');
  await page.evaluate((id) => { const a = window.__mt.api; const orig = a.call.bind(a); a.call = (m, p) => (m === 'session.kill' && p && p.confirm && p.session === id ? Promise.reject(Object.assign(new Error('시험 실패'), { code: 'test_fail' })) : orig(m, p)); }, xid);
  await page.mouse.click(empty.x, empty.y); await sleep(300);
  await ctrlHead('x1'); await ctrlHead('x2');
  await bar.locator('[data-action="selection-archive"]').click(); await sleep(300);
  await dlg.locator('[data-action="close-archive"]').click();
  const gone2 = await until(async () => !(await sid('x2')), 60000, 500);
  await sleep(500);
  const t12 = await page.locator('.mt-toast, [data-role="toast"]').allTextContents().catch(() => []);
  log('알림', t12);
  step('12 x2는 보관, x1은 남음', !!gone2 && !!(await sid('x1')));
  step('12 실패 알림 한 줄(이름과 까닭)', t12.some((s) => s.includes('@x1(') && s.includes('1개')), t12);
  await shot('12-partial');
  await page.evaluate(() => location.reload()); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
  await call('session.kill', { session: xid, confirm: true, after: 'delete' }).catch(() => {});
} catch (e) { log('오류', e.stack || String(e)); results.push({ name: 'error', ok: false }); }
finally {
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length}`, bad.map((r) => r.name));
  await closeApp(app);
  process.exit(bad.length ? 1 : 0);
}
