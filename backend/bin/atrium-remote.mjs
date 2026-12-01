// P49(원격 R3): atrium remote status|guide|enable|disable. 노트북에서 Tailscale로 이 PC의 판을 브라우저로 쓴다.
// - status: 진단(Tailscale 설치·실행·로그인, MagicDNS, HTTPS 인증서, serve가 판 포트로 가는지, funnel, Host 허용 목록, 짝 맺은 기기, 노트북에서 열 주소).
//   백엔드가 떠 있으면 백엔드의 remote.status를, 아니면 이 자리에서 tailscale을 읽는다(읽기 명령만).
// - guide: 따라 할 단계.
// - block / allow(P58): 원격 받기 끄기·켜기(판 설정 remoteAccess). 끄면 짝 맺은 기기와 Tailscale로 온 요청을 모두 거부하고 붙은 원격 연결을 닫는다. serve는 그대로다.
// - enable / disable: `tailscale serve --bg --https=<포트> http://127.0.0.1:<판 포트>`와 그 끄기. --yes가 있을 때만 실행하고, 없으면 할 명령만 보인다.
//   funnel(인터넷 공개)은 쓰지 않는다. 그 https 포트를 다른 서비스가 쓰고 있으면 덮어쓰지 않고 멈춘다(--https-port로 다른 포트).
import { execFile } from 'node:child_process';
import { readTailscale, diagnose, tailscaleBin, tailscaleHosts, serveCommand, serveOffCommand, portConflict, freeHttpsPort, DEFAULT_HTTPS_PORT } from '../src/tailscale.mjs';
import { allowedHosts } from '../src/web.mjs';
import { wsLabel } from '../src/remote-ws.mjs'; // P82
import { crashLabel, stepsLabel } from '../src/web-crash.mjs'; // P84. P86: stepsLabel
import { formatErrors, sinceMs } from '../src/phone-errors.mjs'; // P352: 휴대폰 이상 동작 요약
import { makeT } from '../src/texts/index.mjs';
import { TEXTS, hasText } from '../src/texts/remote.mjs'; // P422: 글 사전(en 기본, ko)
import { cliLang } from '../src/cli-lang.mjs';

const t = makeT(TEXTS, 'remote');

const mark = (lang, level) => (hasText(`mark.${level}`) ? t(lang, `mark.${level}`) : '');

// 진단 한 줄의 글(CLI용, P422: lang en 기본·ko). 창은 locales의 remote.check.* 열쇠를 쓴다
export function checkText(c, port, lang = 'en') {
  const key = `check.${c.id}.${c.level}`;
  return `${mark(lang, c.level)} ${hasText(key) ? t(lang, key, { ...(c.vars || {}), port }) : `${c.id} ${c.level}`}`;
}

export function formatStatus(d, lang = 'en') {
  const lines = d.checks.map((c) => checkText(c, d.port, lang));
  // P58: 원격 받기 스위치(판 설정 remoteAccess)와 지금 붙은 기기 수. 백엔드 없이 읽으면 모른다
  if (d.accepting === false) lines.unshift(t(lang, 'status.blocked'));
  else if (d.accepting === true) lines.unshift(t(lang, 'status.allowed', { connected: Number.isInteger(d.connected) ? d.connected : null }));
  lines.push('');
  if (d.url) lines.push(t(lang, 'status.url', { url: d.url, ready: d.ready }));
  if (d.enable) lines.push(t(lang, 'status.enable', { cmd: d.enable }));
  return lines.join('\n');
}

// P58: 연결 기록 한 줄(CLI). 창은 locales의 remoteLog.* 열쇠를 쓴다. P84: boot. P88: push.*. P422: lang(en 기본·ko)
export function formatLogEntry(e, lang = 'en') {
  const p2 = (n) => String(n).padStart(2, '0');
  const d = new Date(e.at);
  const when = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
  const T = (key, vars) => t(lang, key, vars);
  const parts = [when, (hasText(`log.${e.event}`) ? T(`log.${e.event}`) : e.event).padEnd(8)];
  if (e.reason) parts.push(T('log.reason', { reason: e.reason }));
  if (e.via) parts.push(T('log.via', { code: e.via === 'code' }));
  if (e.passkey === false) parts.push(T('log.noPasskey')); // P62
  if (e.host) parts.push(T('log.pushHost', { host: e.host })); // P88
  if (e.deviceName || e.deviceId) parts.push(T('log.device', { name: e.deviceName || '', id: e.deviceId ? e.deviceId.slice(0, 8) : null }));
  if (e.node) parts.push(T('log.node', { node: e.node })); // P59
  if (e.remote != null) parts.push(T(e.remote ? 'log.remote' : 'log.local'));
  if (e.login) parts.push(T('log.login2', { login: e.login }));
  if (e.addr) parts.push(T('log.addr', { addr: e.addr }));
  if (e.browser) parts.push(e.browser);
  if (Number.isInteger(e.n)) parts.push(T('log.closed', { n: e.n }));
  if (e.ws) parts.push(T('log.ws', { label: wsLabel(e.ws), out: e.ws.out, outB: e.ws.outB, in: e.ws.in, inB: e.ws.inB, last: e.ws.last ? e.ws.last.join(',') : null })); // P82
  if (e.prev) parts.push(T('log.prev', { code: e.prev.code, clean: e.prev.clean, secs: (e.prev.ms / 1000).toFixed(1) })); // P82: 창이 본 것
  if (e.light) parts.push(T('log.light')); // P84
  if (e.crash) parts.push(T('log.crash', { label: crashLabel(e.crash), ago: e.crash.ago != null ? (e.crash.ago / 1000).toFixed(1) : null, inB: e.crash.inB, boots: e.crash.boots, retry: e.crash.retry }));
  if (e.level != null && (e.event === 'level' || e.level > 0)) parts.push(T('log.level2', { level: e.level })); // P86
  if (e.crash && e.crash.steps) parts.push(T('log.steps', { steps: stepsLabel(e.crash.steps) })); // P86: 죽기 직전의 보드 시작 단계
  if (e.count > 1) parts.push(`×${e.count}`);
  return parts.join('  ');
}

export function guideText(port, httpsPort = DEFAULT_HTTPS_PORT, lang = 'en') {
  return t(lang, 'guide', { portFlag: httpsPort !== 443 ? ` --https-port ${httpsPort}` : '', serve: serveCommand(port, httpsPort).join(' '), off: serveOffCommand(port, httpsPort).join(' ') });
}

// 이 자리에서 읽기(백엔드가 없을 때)
export async function localStatus(cfg, { run } = {}) {
  const ts = await readTailscale({ port: cfg.port, ...(run ? { run } : {}) });
  const hosts = [...allowedHosts(cfg.port), ...tailscaleHosts(ts)];
  return { ...diagnose(ts, { port: cfg.port, hosts, devices: null, built: undefined, sameUser: true, allowed: [] }), port: cfg.port, offline: true, ts };
}

// 바꾸기 명령을 실제로 부른다(--yes일 때만, enable·disable만)
function runChange(bin, args) {
  return new Promise((res, rej) => execFile(bin, args, { timeout: 30_000, windowsHide: true }, (e, out, err) => (e ? rej(Object.assign(e, { stderr: String(err || '') })) : res(String(out || '') + String(err || '')))));
}

// enable·disable 계획. 순수 함수(시험): 실행할지, 무엇을, 왜 멈추는지
export function planChange(op, ts, { port, httpsPort, yes }) {
  if (!ts || !ts.installed) return { run: false, stop: 'not_installed' };
  if (!ts.status || !ts.status.running) return { run: false, stop: 'not_running' };
  const hp = Number(httpsPort) || (op === 'disable' && ts.serve && ts.serve.board ? ts.serve.board.port : DEFAULT_HTTPS_PORT);
  if (op === 'enable') {
    if (!ts.status.https) return { run: false, stop: 'no_https' };
    if (ts.serve && ts.serve.board && ts.serve.board.port === hp) return { run: false, stop: 'already', httpsPort: hp };
    const c = portConflict(ts, port, hp);
    if (c) return { run: false, stop: 'port_in_use', httpsPort: hp, free: freeHttpsPort(ts) };
    return { run: !!yes, args: serveCommand(port, hp), httpsPort: hp };
  }
  if (op === 'disable') {
    if (!ts.serve || !ts.serve.entries.some((e) => e.toBoard && e.port === hp)) return { run: false, stop: 'not_serving', httpsPort: hp };
    return { run: !!yes, args: serveOffCommand(port, hp), httpsPort: hp };
  }
  return { run: false, stop: 'unknown_op' };
}
// P88: 시험 알림 결과 한 줄
export function pushTestLine(x, lang = 'en') {
  const who = `${x.name || ''} (${String(x.id || '').slice(0, 8)})`;
  if (x.ok) return t(lang, 'push.ok', { who });
  const why = String(x.reason || '');
  if (why.startsWith('gone_')) return t(lang, 'push.gone', { who, code: why.slice(5) });
  return t(lang, 'push.fail', { who, why: why || 'error' });
}

export async function remoteCommand(cfg, rest, flags, connect) {
  const op = rest[0] || 'status';
  const lang = cliLang(cfg); // P422: 판 언어(env ATRIUM_LANG → 데이터 폴더 board-lang → en)
  const T = (key, vars) => t(lang, key, vars);
  const errText = (e) => (e && e.message) || e;
  if (op === 'guide') return console.log(guideText(cfg.port, Number(flags['https-port']) || DEFAULT_HTTPS_PORT, lang));
  if (op === 'status') {
    let d = null;
    try { const c = await connect(); try { d = await c.call('remote.status', { fresh: true }); } finally { c.close?.(); } } catch { d = null; }
    if (!d) { d = await localStatus(cfg); console.log(T('cmd.offline')); }
    if (flags.json) { const { ts, ...rest2 } = d; return console.log(JSON.stringify(rest2, null, 2)); }
    return console.log(formatStatus(d, lang));
  }
  if (op === 'log') { // P58: 연결 기록(최근 것부터)
    const c = await connect();
    try {
      const r = await c.call('remote.log', { limit: Number.parseInt(flags.limit, 10) || 50 });
      if (flags.json) return console.log(JSON.stringify(r, null, 2));
      if (!r.entries.length) return console.log(T('cmd.noLog'));
      for (const e of r.entries) console.log(formatLogEntry(e, lang));
    } finally { c.close?.(); }
    return;
  }
  // P352: 휴대폰 이상 동작 요약(종류별 묶음, 횟수, 가장 가까운 상황 기록, 다시 열림 까닭, 받은 크기). --since 1d|6h|30m, --limit, --json
  if (op === 'errors' || op === 'reports') {
    let c;
    try { c = await connect(); } catch (e) { console.log(T('cmd.noBackend', { err: errText(e) })); process.exitCode = 1; return; }
    try {
      const ms = sinceMs(flags.since);
      const r = await c.call('remote.errors', { sinceMs: ms, limit: Number.parseInt(flags.limit, 10) || 20 });
      if (flags.json) return console.log(JSON.stringify(r, null, 2));
      console.log(formatErrors(r, { sinceText: T('cmd.since', { since: flags.since || '1d' }), lang }));
    } finally { c.close?.(); }
    return;
  }
  // P88: 알림을 켠 기기에 시험 알림을 보낸다. 기기를 주면(ID 앞부분, 이름, Tailscale 기기 이름) 그 기기에만
  if (op === 'push-test') {
    let c;
    try { c = await connect(); } catch (e) { console.log(T('cmd.noBackend', { err: errText(e) })); process.exitCode = 1; return; }
    try {
      const r = await c.call('push.test', rest[1] ? { device: rest[1] } : {});
      if (flags.json) return console.log(JSON.stringify(r, null, 2));
      if (!r.results.length) { console.log(rest[1] ? T('cmd.noPushDevice', { device: rest[1] }) : T('cmd.noPush')); process.exitCode = 1; return; }
      for (const x of r.results) console.log(pushTestLine(x, lang));
      if (r.results.some((x) => !x.ok)) process.exitCode = 1;
    } finally { c.close?.(); }
    return;
  }
  // P58: 원격 받기 끄기·켜기(판 설정 remoteAccess). Tailscale serve 설정은 건드리지 않는다. 백엔드가 떠 있어야 한다
  if (op === 'block' || op === 'allow') {
    let c;
    try { c = await connect(); } catch (e) { console.log(T('cmd.noBackendAccess', { err: errText(e) })); process.exitCode = 1; return; }
    try {
      const r = await c.call('settings.set', { remoteAccess: op === 'allow' });
      if (flags.json) return console.log(JSON.stringify({ remoteAccess: r.settings.remoteAccess, closed: (r.remote && r.remote.closed) || 0 }, null, 2));
      console.log(op === 'block' ? T('cmd.blocked', { n: (r.remote && r.remote.closed) || 0 }) : T('cmd.allowed'));
    } finally { c.close?.(); }
    return;
  }
  if (op === 'enable' || op === 'disable') {
    const bin = tailscaleBin();
    const ts = await readTailscale({ port: cfg.port, bin });
    const p = planChange(op, ts, { port: cfg.port, httpsPort: flags['https-port'], yes: !!flags.yes });
    if (p.stop) {
      console.log(`${T(`stop.${p.stop}`)}${p.stop === 'port_in_use' ? T('stop.portHint', { httpsPort: p.httpsPort, free: p.free }) : ''}`);
      if (p.stop !== 'already') process.exitCode = 1;
      return;
    }
    if ((ts.serve && ts.serve.funnel && ts.serve.funnel.length)) console.log(T('cmd.funnelWarn', { ports: ts.serve.funnel.join(', ') }));
    if (!p.run) { console.log(T('cmd.plan', { cmd: p.args.join(' ') })); return; }
    console.log(T('cmd.run', { cmd: p.args.join(' ') }));
    const out = await runChange(bin, p.args).catch((e) => { process.exitCode = 1; return T('cmd.failed', { err: (e.stderr || e.message || '').trim() }); });
    if (out.trim()) console.log(out.trim());
    return;
  }
  console.log(T('cmd.usage'));
  process.exitCode = 1;
}
