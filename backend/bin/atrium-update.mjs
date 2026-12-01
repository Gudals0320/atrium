// P69: atrium install, atrium update [--check] [--yes]. P71: --rollback(손으로 앞 버전 되돌리기)은 뺐다
// - install: 최신 릴리즈를 설치 폴더(ATRIUM_INSTALL_DIR, 기본 %LOCALAPPDATA%\atrium\versions)에 깔고 실행기(Atrium.cmd)와 바탕화면 바로가기를 만든다.
//   바로가기는 실행기를 부르고 실행기는 current.json의 버전을 띄우므로, 업데이트 뒤에도 바로가기를 다시 만들 필요가 없다. 도는 백엔드와 터미널 서버는 건드리지 않는다.
// - update: 백엔드가 돌면 판 API(update.*)로 창의 "업데이트" 단추와 같은 일을 한다(백엔드만 바꾸고 터미널의 세션은 그대로). 돌지 않으면 받아서 current.json만 바꾼다.
// - P70 --channel stable|dev: 그 한 번만 채널을 바꾼다. 없으면 백엔드가 돌 때는 판 설정 updateChannel을, 돌지 않을 때와 install은 stable을 따른다.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connect, backendInfo, health } from '../src/client.mjs';
import * as U from '../src/update.mjs';
import { cliLang } from '../src/cli-lang.mjs';
import { makeT } from '../src/texts/index.mjs';
import { TEXTS } from '../src/texts/update.mjs';

// P422: 글은 판 언어(cliLang: env ATRIUM_LANG → 데이터 폴더의 board-lang → en)로 고른다
const t = makeT(TEXTS, 'update');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STEPS = ['download', 'extract', 'install', 'build', 'verify'];
const stepText = (lang, s) => (STEPS.includes(s) ? t(lang, `step.${s}`) : s);
// P422 전 버전의 make-shortcut.ps1은 -Description을 받지 않는다(모르는 인자면 PowerShell이 멈춘다). 그 버전을 설치할 때는 넘기지 않는다
const takesDescription = (ps) => { try { return fs.readFileSync(ps, 'utf8').includes('$Description'); } catch { return false; } };

function fileLog(cfg) {
  const f = path.join(cfg.logDir, 'update.log');
  return (l) => { try { fs.mkdirSync(cfg.logDir, { recursive: true }); fs.appendFileSync(f, `${new Date().toISOString()} [cli] ${l}\n`); } catch {} };
}
async function latestRelease(apiUrl, channel = 'stable', lang = 'en') {
  const rel = await U.fetchLatest(U.httpGetJson, apiUrl, channel, lang);
  if (!rel) throw new Error(t(lang, channel === 'dev' ? 'noRelease' : 'noStableRelease'));
  return rel;
}
// --channel 값. 없으면 null, 맞지 않으면 던진다
export function channelFlag(flags, lang = 'en') {
  const v = flags.channel;
  if (v === undefined || v === false) return null;
  if (!U.CHANNELS.includes(String(v))) throw new Error(t(lang, 'channelBad', { channels: U.CHANNELS }));
  return String(v);
}
// 받고 준비해서 current.json을 바꾼다(백엔드가 없을 때와 install)
async function installRelease(cfg, dir, apiUrl, rel, lang = 'en') {
  const log = fileLog(cfg);
  const cur = U.readCurrent(dir);
  if (cur && cur.current === rel.tag && fs.existsSync(path.join(dir, rel.tag))) { console.log(t(lang, 'alreadyInstalled', { tag: rel.tag })); return { already: true }; }
  let last = '';
  const r = await U.prepareRelease({ dir, release: rel, apiUrl, log, lang, step: (s, d) => { const line = `${stepText(lang, s)}${d && d.part ? ` (${d.part})` : ''}`; if (line !== last) { console.log(`  ${line}`); last = line; } } });
  U.switchCurrent(dir, rel.tag);
  U.writeLauncher(dir, r.root); // P404: 실행기와 창 실행기 연결을 새 버전으로 옮긴 뒤에 옛 버전을 지운다(끊긴 연결을 남기지 않는다)
  const pruned = U.pruneVersions(dir).removed;
  return { root: r.root, pruned };
}

export async function updateCommand(cfg, cmd, flags, { out, json }) {
  const lang = cliLang(cfg);
  const dir = U.installDirOf();
  const apiUrl = U.updateApiOf();
  const allowed = U.installAllowed(cfg, dir, lang);
  const here = U.runningVersion(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), dir);
  const channel = channelFlag(flags, lang);
  if (flags.rollback) throw new Error(t(lang, 'rollbackGone'));

  if (cmd === 'install') {
    if (!allowed.ok) throw new Error(allowed.message);
    console.log(t(lang, 'installDir', { dir }));
    const rel = await latestRelease(apiUrl, channel || 'stable', lang);
    console.log(t(lang, 'latestOf', { channel: channel || 'stable', tag: rel.tag }));
    const r = await installRelease(cfg, dir, apiUrl, rel, lang);
    const { launcher, icon, gui } = U.writeLauncher(dir, path.join(dir, rel.tag));
    let shortcut = null;
    if (!flags['no-shortcut']) {
      const ps = path.join(dir, rel.tag, 'app', 'scripts', 'make-shortcut.ps1');
      // P404: 창 실행기가 있으면 바로 가기도 그것을 부른다(콘솔 창 없음). 없으면 Atrium.cmd(최소화한 콘솔)
      const target = gui ? ['-Target', gui.exe, '-Arguments', `"${gui.app}"`, '-WorkDir', dir, '-Style', '1'] : ['-Target', launcher];
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, ...target, ...(icon ? ['-Icon', icon] : []), ...(takesDescription(ps) ? ['-Description', t(lang, 'shortcutDesc')] : []), ...(typeof flags.shortcut === 'string' ? ['-Dest', path.resolve(flags.shortcut)] : [])];
      const p = spawnSync('powershell.exe', args, { encoding: 'utf8', windowsHide: true });
      if (p.status !== 0) console.error(t(lang, 'shortcutFailed', { error: (p.stderr || p.stdout || '').trim().split(/\r?\n/).pop() }));
      else shortcut = String(p.stdout).trim().split(/\r?\n/).pop();
    }
    if (json) return out({ installDir: dir, tag: rel.tag, ...r, launcher, shortcut });
    console.log(t(lang, 'installed', { tag: rel.tag, already: r.already, launcher, shortcut }));
    if (r.pruned && r.pruned.length) console.log(t(lang, 'pruned', { list: r.pruned.join(', ') }));
    if (channel === 'dev') console.log(t(lang, 'devChannelHint'));
    console.log(t(lang, 'afterInstall'));
    return;
  }

  // update
  const info = backendInfo(cfg);
  const up = !!(info && (await health(info.port)));
  if (flags.check) {
    if (up) {
      const c = await connect(cfg);
      try { const v = await c.call('update.check', channel ? { channel } : {}); return print(v, out, json, lang); } finally { c.close(); }
    }
    const v = { current: { version: here.version, tag: here.tag, installed: here.installed }, channel: channel || 'stable', latest: null, available: false, error: null, installDir: dir };
    try { v.latest = await latestRelease(apiUrl, v.channel, lang); v.available = U.compareVersions(v.latest.version, here.version) > 0; } catch (e) { v.error = e.message; }
    return print(v, out, json, lang);
  }
  if (!up) {
    if (!allowed.ok) throw new Error(allowed.message);
    const rel = await latestRelease(apiUrl, channel || 'stable', lang);
    const cur = U.readCurrent(dir);
    if (cur && cur.current && U.compareVersions(rel.version, cur.current) <= 0) return console.log(t(lang, 'noNewVersion', { installed: cur.current, tag: rel.tag }));
    console.log(t(lang, 'backendDown', { tag: rel.tag }));
    const r = await installRelease(cfg, dir, apiUrl, rel, lang);
    return out({ installed: rel.tag, ...r });
  }
  // 백엔드가 돈다: 판 API로
  const c = await connect(cfg);
  const startedAt = Date.now();
  let job = null, closed = false;
  c.on((ev, d) => {
    if (ev !== 'update.state' || !d.job) return;
    const j = d.job;
    const line = j.phase === 'failed' ? t(lang, 'jobFailed', { error: j.error }) : j.phase === 'restarting' ? t(lang, 'jobRestarting') : `${stepText(lang, j.step)}${j.part ? ` (${j.part})` : ''}`;
    if (!job || line !== job.line) console.log(`  ${line}`);
    job = { ...j, line };
  });
  c.ws.on('close', () => { closed = true; });
  await c.call('events.subscribe');
  const r = await c.call('update.apply', { confirm: !!flags.yes, ...(channel ? { channel } : {}) });
  if (r.needsConfirm) { console.log(t(lang, 'needsConfirm', { message: r.message })); process.exitCode = 2; c.close(); return; }
  console.log(t(lang, 'started', { to: r.to }));
  while (!closed && !(job && job.phase === 'failed')) await sleep(300);
  if (!closed) { c.close(); process.exitCode = 1; return; }
  // 새 백엔드와 바꾸기 결과를 기다린다
  const end = Date.now() + 5 * 60 * 1000;
  while (Date.now() < end) {
    const res = U.readResult(dir);
    if (res && res.at >= startedAt) {
      if (json) return out(res);
      console.log(res.ok ? t(lang, 'doneOk', { tag: res.to && res.to.tag, sec: (res.ms / 1000).toFixed(1) }) : t(lang, 'doneFail', { from: res.from && (res.from.tag || res.from.version), error: res.error, rollbackError: res.rollbackError }));
      if (!res.ok) process.exitCode = 1;
      return;
    }
    await sleep(500);
  }
  console.log(t(lang, 'waitTimeout'));
  process.exitCode = 1;
}

// --check 결과 글. P422: lang으로 고른다(사람 CLI)
export function printLines(v, lang = 'en') {
  const lines = [t(lang, 'currentLine', { version: v.current.version, installed: v.current.installed, tag: v.current.tag })];
  if (v.channel) lines.push(t(lang, 'channelLine', { channel: v.channel, once: v.once }));
  if (v.latest) lines.push(t(lang, 'latestLine', { tag: v.latest.tag, available: v.available, url: v.latest.url }));
  if (v.error) lines.push(t(lang, 'checkError', { error: v.error === 'no_release' ? t(lang, v.channel === 'dev' ? 'noRelease' : 'noStableRelease') : v.error }));
  if (v.checkedAt) lines.push(t(lang, 'lastChecked', { at: new Date(v.checkedAt).toLocaleString() }));
  return lines;
}
function print(v, out, json, lang = 'en') {
  if (json) return out(v);
  for (const l of printLines(v, lang)) console.log(l);
}
