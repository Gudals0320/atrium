// keys-ux 개발용 판 그림·실측: 설정 › 키(빈 보관함 안내, 줄 안 새 값 칸)와 런처 편집의 넣을 키 접힘을 가짜 키(DEMO_…)로 찍는다.
// 판: atrium-dev-keysux, 48176, backend/.dev/keysux-*. 키 값은 모두 가짜이고 화면·기록에 찍지 않는다.
// 실행(워크트리 뿌리): node app/test/e2e/keys-ux.mjs <shot|stop> [round]   결과는 experiments/keys-ux/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'shot';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'keys-ux', TAG);
const CONVOS = labDir('mtask-keysux-projects');
const A = labDir('mtask-keysux-a');
const BOARD = 'atrium-dev-keysux', PORT = '48176', DEBUG = 9657;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'keysux-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'keysux-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_CODEX_HOME: path.join(DEV, 'keysux-codex'), ATRIUM_TEST_PREFIX: 'keysux-none-', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
process.env.MT_E2E_OUT = path.join('keys-ux', TAG);
for (const d of [OUT, CONVOS, A, ENV.ATRIUM_CODEX_HOME]) fs.mkdirSync(d, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 800) : '')); };
const demo = (tag, ch, n) => ['DEMO', tag, ch.repeat(n)].join('_');
const FAKE = { DEMO_SEARCH_KEY: demo('search', 'y', 16), ANTHROPIC_API_KEY: demo('anthropic', 'z', 24) };
const FAKE_NEW = demo('search2', 'q', 18);
const allV = () => [...Object.values(FAKE), FAKE_NEW];
const lid = (n) => { const x = call('launcher.list'); return (x.items || x.launchers || x).find((l) => l.name === n); };

async function shot() {
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  call('workspace.open', { path: A, select: true });
  for (const n of Object.keys(FAKE)) try { call('keys.remove', { name: n }); } catch {}
  for (const [name, keys] of [['kux-plain', []], ['kux-keyed', ['DEMO_SEARCH_KEY']]]) { const have = lid(name); if (have) call('launcher.update', { id: have.id, patch: { keys } }); else call('launcher.create', { name, harness: 'claude', model: 'haiku', keys }); }
  const { launch, closeApp } = await import('./harness.mjs');
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  const shotTo = (name, sel) => page.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; }).then((clip) => page.screenshot({ path: path.join(OUT, name + '.png'), clip }));
  const openTab = async (tab) => { if (!(await page.$('[data-role="settings"]'))) await page.click('[data-action="settings-open"]'); await page.waitForSelector('[data-role="settings-tabs"]', { timeout: 10000 }); await page.click('[data-role="settings-tabs"] [data-tab="' + tab + '"]'); await sleep(600); };
  const editLauncher = async (n) => { await openTab('launchers'); await page.click('[data-role="launcher-row"][data-name="' + n + '"] [data-action="launcher-edit"]'); await page.waitForSelector('[data-field="launcher-model"]', { timeout: 8000 }); await sleep(700); };
  const cancelEdit = async () => { await page.click('[data-action="launcher-cancel"]').catch(() => {}); await sleep(300); };
  try {
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    await sleep(2000);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(800);
      for (const n of Object.keys(FAKE)) try { call('keys.remove', { name: n }); } catch {}
      await sleep(400);
      // 1 빈 보관함: 표 없이 안내와 넣는 칸
      await openTab('keys');
      await page.waitForSelector('[data-role="keys-tab"]', { timeout: 8000 }); await sleep(400);
      const e1 = await page.evaluate(() => ({ empty: !!document.querySelector('[data-role=keys-empty]'), table: !!document.querySelector('[data-role=keys-list]'), add: !!document.querySelector('[data-role=keys-add]'), head: document.querySelector('.mt-set-pagehead p')?.textContent || '' }));
      check('[' + lang + '] 빈 보관함: 안내와 넣는 칸만, 표 없음, 머리에 왜 있는지', e1.empty && !e1.table && e1.add && /SDK/.test(e1.head), e1);
      await shotTo('1-keys-empty-' + lang, '[data-role="settings"]');
      // 2 키가 없으면 런처 편집에 넣을 키 칸이 없다(고른 키도 없는 런처)
      await editLauncher('kux-plain');
      const h = await page.evaluate(() => ({ fold: !!document.querySelector('[data-role=launcher-keys-fold]'), none: !!document.querySelector('[data-role=launcher-keys-none]') }));
      check('[' + lang + '] 보관함이 비고 고른 키가 없는 런처: 넣을 키 칸 자체가 없다', !h.fold && !h.none, h);
      await cancelEdit();
      // 3 키를 넣고 표, 줄 안 새 값 칸
      for (const [name, value] of Object.entries(FAKE)) call('keys.set', { name, value });
      await openTab('keys'); await page.waitForSelector('[data-role="keys-list"]', { timeout: 8000 }); await sleep(400);
      const r1 = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-role=keys-list] tbody tr[data-key]')].map((r) => [r.dataset.key, r.dataset.state]), rename: !!document.querySelector('[data-role=keys-rename-note]'), uses: document.querySelector('[data-role=keys-list] tr[data-key=ANTHROPIC_API_KEY] .mt-keys-uses')?.textContent || '' }));
      check('[' + lang + '] 키가 있으면 표와 이름 못 바꿈 안내, ANTHROPIC_API_KEY 쓰는 곳에 중계기·음성 다듬기', r1.rows.length >= 3 && r1.rename && /,/.test(r1.uses), r1);
      await shotTo('2-keys-list-' + lang, '[data-role="settings"]');
      await page.click('[data-role=keys-list] tr[data-key=DEMO_SEARCH_KEY] [data-action=key-put]'); await sleep(400);
      const r2 = await page.evaluate(() => { const row = document.querySelector('[data-role=key-edit][data-key=DEMO_SEARCH_KEY]'); const inp = row && row.querySelector('input'); return { row: !!row, type: inp && inp.type, focus: document.activeElement === inp, tip: document.querySelector('[data-role=keys-list] tr[data-key=DEMO_SEARCH_KEY] [data-action=key-put]').title, bottomName: document.querySelector('[data-field=key-name]').value }; });
      check('[' + lang + '] 바꾸기: 그 줄 아래 비밀번호 칸이 열리고 초점, 툴팁은 덮어쓰기, 아래 넣기 칸 이름은 그대로 비어 있다', r2.row && r2.type === 'password' && r2.focus && !!r2.tip && r2.bottomName === '', r2);
      await page.keyboard.type(FAKE_NEW);
      await shotTo('3-keys-replace-' + lang, '[data-role="settings"]');
      await page.keyboard.press('Enter'); await sleep(1200);
      const r3 = await page.evaluate(() => ({ row: !!document.querySelector('[data-role=key-edit]'), html: document.querySelector('[data-role=keys-tab]').innerHTML }));
      check('[' + lang + '] 덮어쓰기 뒤 칸이 닫히고 창에 값이 없다', !r3.row && !allV().some((v) => r3.html.includes(v)), { row: r3.row });
      FAKE.DEMO_SEARCH_KEY = FAKE_NEW;
      // Esc로 닫기
      await page.click('[data-role=keys-list] tr[data-key=ANTHROPIC_API_KEY] [data-action=key-put]'); await sleep(300);
      await page.keyboard.press('Escape'); await sleep(300);
      check('[' + lang + '] Esc는 줄 안 칸만 닫고 설정은 그대로', !(await page.$('[data-role=key-edit]')) && !!(await page.$('[data-role=settings]')));
      // 4 런처 편집: 고른 키 없는 런처는 접힘, 고른 런처는 펼침
      await editLauncher('kux-plain');
      const f1 = await page.evaluate(() => { const d = document.querySelector('[data-role=launcher-keys-fold]'); return d && { open: d.open, sum: d.querySelector('summary').textContent }; });
      check('[' + lang + '] 키가 있고 고른 키가 없는 런처: 고급 아래 접힌 넣을 키', f1 && !f1.open, f1);
      await page.$eval('[data-role=launcher-keys-fold]', (e) => e.scrollIntoView({ block: 'center' })); await sleep(200);
      await shotTo('4-launcher-closed-' + lang, '[data-role="settings"]');
      await page.click('[data-action=launcher-keys-toggle]'); await sleep(300);
      const note = await page.$eval('[data-role=launcher-keys-note]', (e) => e.textContent).catch(() => '');
      check('[' + lang + '] 펼치면 칸 설명 한 줄', !!note, note);
      await shotTo('5-launcher-opened-' + lang, '[data-role="settings"]');
      await cancelEdit();
      await editLauncher('kux-keyed');
      const f2 = await page.evaluate(() => { const d = document.querySelector('[data-role=launcher-keys-fold]'); return d && { open: d.open, checked: [...d.querySelectorAll('[data-field=launcher-key]:checked')].map((c) => c.closest('label').dataset.key) }; });
      check('[' + lang + '] 고른 키가 있는 런처: 펼친 채, 고른 키 체크', f2 && f2.open && f2.checked.includes('DEMO_SEARCH_KEY'), f2);
      await page.click('[data-role=launcher-keys] label[data-key=ANTHROPIC_API_KEY] input'); await sleep(300);
      check('[' + lang + '] ANTHROPIC_API_KEY 과금 안내는 그대로', !!(await page.$('[data-role=launcher-key-hint][data-key=ANTHROPIC_API_KEY]')));
      await page.$eval('[data-role=launcher-keys-fold]', (e) => e.scrollIntoView({ block: 'center' })); await sleep(200);
      await shotTo('6-launcher-keyed-' + lang, '[data-role="settings"]');
      await cancelEdit();
      await page.click('[data-action="settings-close"]').catch(() => {}); await sleep(400);
    }
  } finally { await closeApp(app).catch(() => {}); }
}

if (WHAT === 'shot') await shot();
else if (WHAT === 'stop') log(atrium('backend', 'stop').trim().slice(0, 200));
const fails = results.filter((r) => !r.ok);
log('RESULT', results.length - fails.length + '/' + results.length);
process.exit(fails.length ? 1 : 0);
