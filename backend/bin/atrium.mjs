#!/usr/bin/env node
// atrium(옛 이름 mtask): 판 API를 그대로 부르는 얇은 시험용 CLI(ARCH 5절). 터미널 서버를 직접 부르지 않는다.
// 사용: node bin/atrium.mjs [--dev] [--json] <명령> ...   (도움말: atrium help)
import path from 'node:path';
import fs from 'node:fs';
// 이슈 #18: 지원하지 않는 Node면 다른 모듈(ws 등)을 불러오기 전에 알리고 끝난다(설치 명령 atrium install도 여기를 지난다)
import { nodeProblem } from '../src/node-check.mjs';
const badNode = nodeProblem();
if (badNode) { console.error(`atrium: ${badNode}`); process.exit(1); }
const { loadConfig } = await import('../src/config.mjs');
const { connect: connectTo, startBackend: startBackendFor, stopBackend: stopBackendFor } = await import('../src/client.mjs');
const { fmtAsk, fmtSession, ago } = await import('./atrium-fmt.mjs'); // P205: 응답 필요 줄. P422: 세션 줄
const { remoteCommand } = await import('./atrium-remote.mjs'); // P49(R3): 원격 접속(Tailscale)
const { updateCommand } = await import('./atrium-update.mjs'); // P69: 설치와 업데이트
const { featuresHelp, FEATURE_BOOL_FLAGS, featureCommand, featureEvent } = await import('./atrium-features.mjs'); // P6b
const { usageLines } = await import('../src/usage-text.mjs'); // P211
const { forTargets } = await import('../src/for-targets.mjs'); // k7: know --for 인자(git 뿌리 기준 상대 경로)
const { cliLang } = await import('../src/cli-lang.mjs'); // P422: 글 언어(env ATRIUM_LANG → 판 언어 파일 → en)
const { makeT } = await import('../src/texts/index.mjs');
const { TEXTS } = await import('../src/texts/human-cli.mjs');
const t = makeT(TEXTS, 'human-cli');

// 도움말은 사전(texts/human-cli.mjs help)에 있다. 글 언어는 cfg를 읽은 뒤 정한다(아래 LANG)
const argv = process.argv.slice(2);
const cfg = loadConfig({ argv });
const LANG = cliLang(cfg);
const T = (key, vars) => t(LANG, key, vars);
// P423: 다른 곳에 묶인 대화 표시. 한국어 판은 백엔드 label 그대로, 영어 판은 where·pid로 다시 짓는다(창 lib/sidebar.js bindingText와 같은 판단)
const bindLabel = (b) => {
  if (!b) return '';
  if (LANG === 'ko') return b.label || '';
  if (b.where === 'terminal' && b.pid) return T('bindTerminal', { pid: b.pid });
  if (b.harness === 'codex' && b.where === 'codex') return T('bindCodexOpen');
  if (b.harness === 'codex' && b.where === 'desktop') return b.open ? T('bindCodexAppOpen') : T('bindCodexApp');
  if (b.where === 'desktop') return b.open ? T('bindDesktopOpen') : b.archived ? T('bindDesktopArchived') : T('bindDesktop');
  const tail = String(b.label || '').split(' · ').slice(1).join(' · ');
  const why = tail === t('ko', 'bindSrcUnknown') ? T('bindSrcUnknown') : tail === t('ko', 'bindJustWritten') ? T('bindJustWritten') : tail;
  return why ? T('bindMaybe', { why }) : b.label || '';
};
const HELP = T('help', { features: featuresHelp(LANG) });
// 시각 글: 한국어 판은 예전 그대로(OS 로캘), 영어 판은 영어 꼴(한국어 OS에서도 '오후'가 섞이지 않게)
const clock = (t0) => new Date(t0).toLocaleTimeString(LANG === 'ko' ? undefined : 'en-US');
// 확인이 필요한 답(needsConfirm): message는 백엔드가 판 언어로 옮겨 보낸다
const confirmText = (message) => `${T('confirmHead', { message })}\n${T('confirmYes')}`;
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--dev') continue;
  if (a.startsWith('--')) { const k = a.slice(2); const nx = argv[i + 1]; if (nx !== undefined && (!nx.startsWith('--') || k === 'args') && !['json', 'wait', 'yes', 'raw', 'text', 'apply', 'undo', 'old', 'all', 'clear', 'check', 'no-shortcut', 'fork', ...FEATURE_BOOL_FLAGS].includes(k)) { flags[k] = nx; i++; } else flags[k] = true; }
  else pos.push(a);
}
const JSONOUT = !!flags.json;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = (t = Date.now()) => new Date(t).toISOString().slice(11, 23);
const out = (o) => console.log(JSONOUT ? JSON.stringify(o, null, 2) : o);

const connect = () => connectTo(cfg, { lang: LANG });

function unescape(s) {
  return String(s).replace(/\\(e|r|n|t|x[0-9a-fA-F]{2}|\\)/g, (_, k) => (k === 'e' ? '\x1b' : k === 'r' ? '\r' : k === 'n' ? '\n' : k === 't' ? '\t' : k === '\\' ? '\\' : String.fromCharCode(parseInt(k.slice(1), 16))));
}
// 제어기 프레임을 글자 격자로 대충 그린다: 커서 위치(CUP), 오른쪽 이동(CUF), 줄 지우기만 다룬다(E1 3.3, E4 2.3).
// 확인용이다. 넓은 글자 폭과 색은 다루지 않는다. 실제 화면은 창의 xterm.js가 그린다.
function roughText(buf, cols, rows) {
  const g = Array.from({ length: rows }, () => Array(cols).fill(' '));
  let r = 0, c = 0;
  const re = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b[=>78]|([\s\S])/g;
  let m;
  while ((m = re.exec(buf))) {
    if (m[3] !== undefined) {
      const ch = m[3];
      if (ch === '\r') c = 0; else if (ch === '\n') r = Math.min(rows - 1, r + 1); else if (ch >= ' ') { if (r < rows && c < cols) g[r][c] = ch; c++; }
    } else if (m[2]) {
      const p = m[1].split(';').map((x) => parseInt(x, 10));
      if (m[2] === 'H') { r = (p[0] || 1) - 1; c = (p[1] || 1) - 1; }
      else if (m[2] === 'C') c += p[0] || 1;
      else if (m[2] === 'K' && r < rows) for (let i = c; i < cols; i++) g[r][i] = ' ';
      else if (m[2] === 'J' && m[1] === '2') for (const row of g) row.fill(' ');
    }
  }
  return g.map((row) => row.join('').trimEnd()).filter((l) => l.trim()).join('\n');
}

const startBackend = () => startBackendFor(cfg, { lang: LANG });
const stopBackend = () => stopBackendFor(cfg);

function waitDeliveries(c, ids, timeoutMs = 120000) {
  const left = new Set(ids);
  return new Promise((res) => {
    const timer = setTimeout(() => res({ timeout: [...left] }), timeoutMs);
    c.on((ev, d) => {
      if (ev !== 'delivery' || !left.has(d.deliveryId)) return;
      console.log(T('deliveryLine', { ts: ts(), name: d.name, id: d.deliveryId, status: d.status, reason: d.reason }));
      if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) { left.delete(d.deliveryId); if (!left.size) { clearTimeout(timer); res({ done: true }); } }
    });
  });
}

async function main() {
  const [cmd, ...rest] = pos;
  if (!cmd || cmd === 'help') return console.log(HELP);
  if (cmd === 'backend') {
    const op = rest[0] || 'status';
    if (op === 'start') return out(await startBackend());
    if (op === 'stop') return out(await stopBackend());
  }
  if (cmd === 'install' || cmd === 'update') return updateCommand(cfg, cmd, flags, { out, json: JSONOUT }); // P69: 백엔드가 없어도 된다
  if (cmd === 'remote') return remoteCommand(cfg, rest, flags, connect); // P49: 백엔드가 없어도 된다
  if (cmd === 'heavy') { // heavy: 사람 터미널의 무거운 작업 차례(판 API heavy.op, 판 세션과 같은 표). 판이 없으면 차례 없이 바로 돌린다
    const { heavyCli } = await import('../src/heavy-run.mjs');
    let hcl = null, tried = false; // 판을 부를 때 잇는다: 사용법만 보일 때 뜨는 중인 판을 기다리지 않는다
    const ask = async (body) => { if (!tried) { tried = true; try { hcl = await connect(); } catch {} } if (!hcl) throw new Error('no board'); return hcl.call('heavy.op', body); };
    const code = await heavyCli({ call: ask, argv: argv.slice(argv.indexOf('heavy') + 1), name: 'human', lang: LANG });
    try { if (hcl) hcl.close(); } catch {}
    process.exit(code);
  }
  const c = await connect();
  try {
    switch (cmd) {
      case 'backend': case 'status': {
        const st = await c.call('backend.status');
        if (JSONOUT) return out(st);
        const h = st.terminal || {};
        console.log(T('stBackend', { pid: st.pid, port: st.port, profile: st.profile, dataDir: st.dataDir, sessions: st.sessions }));
        if (st.previousRun) console.log(T('stPrevRun', { clean: st.previousRun.cleanShutdown, secs: (st.previousRun.downMs / 1000).toFixed(1) }));
        if (st.web) console.log(T('stWeb', { url: st.web.url, built: st.web.built, devices: st.web.devices })); // P48
        console.log(T('stTerminal', { hc: h.hcVersion || '?', session: h.session, running: h.running, connected: h.connected, serverPid: h.serverPid, cli: h.cliVersion }));
        if (h.compat) console.log(T('stCompat', { protocol: h.compat.protocol, ok: h.compat.ok, has: h.compat.problems.length > 0, problems: h.compat.problems.join('; ') }));
        console.log(T('stExe', { path: h.path, hasMissing: !!h.missing, missing: h.missing && (h.missing.error || h.missing.reason) }));
        if (h.warning) console.log(T('stWarn', { text: h.warning }));
        if (h.migration) console.log(T('stMigration', { state: h.migration.state, moved: h.migration.moved, total: h.migration.total, waiting: h.migration.waiting, failed: h.migration.failed }));
        if (st.relay.length) console.log(T('stRelay', { json: JSON.stringify(st.relay) }));
        return;
      }
      case 'terminal': {
        const op = rest[0] || 'status';
        const r = op === 'status' ? await c.call('terminal.status') : await c.call(`terminal.${op}`, { confirm: !!flags.yes });
        if (r && r.needsConfirm) { console.log(confirmText(r.message)); process.exitCode = 2; return; }
        return out(r);
      }
      case 'spawn': {
        // k11: --machine이면 원격 기계(AGY만). 폴더는 원격 posix 경로 그대로(--cwd, 없으면 위치 인자, 없으면 원격 홈 ~). 판이 child --machine과 같은 검사를 한다(via 'cli')
        if (flags.machine === true || flags.machine === '') throw new Error(T('errSpawnMachine'));
        const machine = flags.machine ? String(flags.machine) : null;
        if (!machine && !rest[0]) throw new Error(T('errSpawnFolder'));
        const cwd = machine ? (typeof flags.cwd === 'string' ? flags.cwd : rest[0] || '~') : path.resolve(rest[0]);
        const r = await c.call('session.spawn', { cwd, ...(machine ? { machine, via: 'cli' } : {}), launcher: flags.launcher, name: flags.name, prompt: flags.prompt, model: flags.model, effort: flags.effort, permissionMode: flags.mode, kind: flags.kind, args: flags.args });
        if (JSONOUT) return out(r);
        console.log(T('spawned', { name: r.name, kind: r.kind, flavor: r.flavor, sessionId: r.sessionId, paneId: r.paneId, command: r.command, needsTrust: r.trust.needsTrust, trustedBy: r.trust.trustedBy, argv: (r.argv || []).join(' '), resume: r.resumeArgv ? r.resumeArgv.join(' ') : null, machine: r.machine || null }));
        return;
      }
      case 'resources': { // P341: 폭주 감시 기록 모음(기준 다듬기용)
        const r = await c.call('guard.report', { days: Number(flags.days) || 7 });
        if (JSONOUT) return out(r);
        const kv = (o) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
        console.log(T('resHead', { days: r.days, alerts: r.alerts, byKind: kv(r.byKind), byType: kv(r.byType), ends: r.ends, medianSec: r.medianEndMs != null ? Math.round(r.medianEndMs / 1000) : null }));
        console.log(T('resRule', { memGB: r.cfg.memMB / 1024, growMin: r.cfg.growMs / 60000, pc: !!r.pc, pcPct: r.pc && r.pc.pct, pcSec: r.pc && r.pc.holdMs / 1000, detect: r.cfg.detect })); // P392: 세션 CPU 기준은 걷었다
        console.log(T('resTop', { list: kv(r.top) }));
        console.log(T('resActions', { list: kv(r.actions) }));
        for (const x of r.rows.slice(-30)) console.log(`  ${new Date(x.t).toISOString().slice(5, 16).replace('T', ' ')} @${x.session} ${x.kind} ${(x.types || []).join('+')} cpu=${x.cpuPct ?? '-'}% mem=${x.memMB ?? '-'}MB${x.growMB ? ` +${x.growMB}MB` : ''} ${x.top || ''} (${x.state || '?'})`);
        return;
      }
      case 'launchers': {
        const r = await c.call('launcher.list');
        if (JSONOUT) return out(r);
        const fav = r.favorites;
        const rows = [...r.launchers].sort((a, b) => (fav.includes(a.id) ? fav.indexOf(a.id) : 1e3) - (fav.includes(b.id) ? fav.indexOf(b.id) : 1e3));
        for (const l of rows) {
          const pv = l.preview || {};
          console.log(`${l.favorite ? `★${fav.indexOf(l.id) + 1}` : '  '} ${l.name.padEnd(16)} ${l.id.padEnd(10)} ${l.harness.padEnd(8)} ${pv.shell ? T('shellParen') : pv.line}${pv.env && pv.env.length ? `  [env ${pv.env.join(', ')}]` : ''}`);
        }
        return;
      }
      case 'ls': {
        const l = await c.call('session.list');
        if (JSONOUT) return out(l);
        if (!l.length) console.log(T('noSessions'));
        const { workspaces, current } = await c.call('workspace.list');
        const pick = flags.ws ? workspaces.find((w) => w.key === flags.ws || w.name.toLowerCase() === String(flags.ws).toLowerCase()) : null;
        if (flags.ws && !pick) throw new Error(T('errNoProject', { ws: flags.ws }));
        for (const w of [...workspaces, { key: null, name: T('noProjectGroup') }]) {
          const mine = l.filter((s) => (s.workspaceKey || null) === w.key);
          if ((pick && pick.key !== w.key) || (!mine.length && !w.key)) continue;
          console.log(`[${w.name}]${w.key === current ? ' *' : ''} ${w.root || ''}`);
          for (const s of mine) console.log('  ' + fmtSession(s, LANG).replace(/\n/g, '\n  '));
        }
        return;
      }
      // P5: 리포지토리 워크스페이스
      case 'ws': {
        const op = rest[0];
        if (op === 'open') return out(await c.call('workspace.open', { path: path.resolve(rest[1] || '.') }));
        if (op === 'select') return out(await c.call('workspace.select', { workspace: rest[1] }));
        if (op === 'close') { const r = await c.call('workspace.close', { workspace: rest[1], confirm: !!flags.yes, ...(flags.after ? { after: flags.after } : {}) }); if (r.needsConfirm) { console.log(confirmText(r.message)); process.exitCode = 2; return; } return out(r); }
        const r = await c.call('workspace.list');
        if (JSONOUT) return out(r);
        if (!r.workspaces.length) console.log(T('noProjects'));
        for (const w of r.workspaces) console.log(T('wsRow', { mark: w.key === r.current ? '*' : ' ', name: w.name.padEnd(16), sessions: w.counts.sessions, shells: w.counts.shells, working: w.counts.working, needsYou: w.counts.needsYou, review: w.counts.review, repo: w.kind === 'repo', root: w.root }));
        return;
      }
      case 'get': return out(await c.call('session.get', { session: rest[0] }));
      case 'inbox': {
        const r = await c.call('inbox.list');
        if (JSONOUT) return out(r);
        console.log(T('inboxNeedsYou', { n: r.needsYou.length })); for (const s of r.needsYou) console.log('  ' + fmtSession(s, LANG).replace(/\n/g, '\n  '));
        console.log(T('inboxDone', { n: r.review.length })); for (const s of r.review) console.log('  ' + fmtSession(s, LANG).replace(/\n/g, '\n  '));
        console.log(T('inboxProblems', { n: r.problems.length })); for (const s of r.problems) console.log('  ' + fmtSession(s, LANG).replace(/\n/g, '\n  '));
        return;
      }
      case 'last': { const s = await c.call('session.get', { session: rest[0], screen: false }); console.log(JSONOUT ? JSON.stringify({ lastAnswer: s.lastAnswer, at: s.lastAnswerAt }) : T('lastAnswer', { name: s.name, at: s.lastAnswerAt ? clock(s.lastAnswerAt) : '-', answer: s.lastAnswer })); return; }
      case 'messages': { const r = await c.call('session.messages', { session: rest[0], afterSeq: flags.after !== undefined ? Number(flags.after) : -1 }); if (JSONOUT) return out(r); for (const m of r.messages) console.log(`#${m.seq} ${m.role.padEnd(11)} ${(m.text ?? `${m.tool} ${JSON.stringify(m.input)}`).replace(/\s+/g, ' ').slice(0, 160)}`); console.log(`(lastSeq ${r.lastSeq})`); return; }
      case 'events': { const r = await c.call('session.events', { session: rest[0], limit: Number(flags.limit || 40) }); if (JSONOUT) return out(r); for (const e of r) console.log(`${ts(e.t)} ${e.kind.padEnd(20)} ${JSON.stringify(e.data).slice(0, 220)}`); return; }
      case 'screen': { const r = await c.call('terminal.snapshot', { session: rest[0], format: flags.text ? 'text' : 'ansi' }); process.stdout.write(r.text + '\n'); return; }
      case 'send': {
        const targets = []; const words = [];
        for (const w of rest) (words.length === 0 && w.startsWith('@') ? targets : words).push(w);
        const r = await c.call('session.send', { target: targets, text: words.join(' '), workspace: flags.ws });
        if (!flags.wait) return out(r);
        await c.call('events.subscribe');
        for (const d of r.deliveries) console.log(T('deliveryLine', { ts: ts(), name: d.name, id: d.deliveryId, status: d.status }));
        const w = await waitDeliveries(c, r.deliveries.map((d) => d.deliveryId), Number(flags.timeout || 120) * 1000);
        if (w.timeout) console.log(T('timedOut', { ids: w.timeout.join(' ') }));
        return;
      }
      case 'cancel': return out(await c.call('delivery.cancel', { deliveryId: rest[0] }));
      case 'deliveries': { const r = await c.call('delivery.list', { session: rest[0] }); if (JSONOUT) return out(r); for (const d of r) console.log(T('deliveryRow', { ts: ts(d.createdAt), id: d.deliveryId, name: String(d.name).padEnd(8), status: d.status.padEnd(11), reason: d.reason || '', attempts: d.attempts, confirmedMs: d.confirmedAt ? d.confirmedAt - d.createdAt : null, text: d.text.replace(/\s+/g, ' ').slice(0, 50) })); return; }
      case 'answer': {
        const ch = rest[1];
        const p = { session: rest[0], choice: /^\d+$/.test(ch || '') ? Number(ch) : ch, text: flags.text, picks: flags.picks ? String(flags.picks).split(',').map(Number) : undefined };
        return out(await c.call('session.answer', p));
      }
      case 'seen': return out(await c.call('session.markSeen', { session: rest[0] }));
      case 'kill': {
        const r = await c.call('session.kill', { session: rest[0], confirm: !!flags.yes, after: flags.archive ? 'archive' : flags.delete ? 'delete' : undefined, ...(flags.worktree ? { worktree: flags.worktree } : {}) });
        if (r.needsConfirm) { console.log(confirmText(r.message)); process.exitCode = 2; return; }
        return out(r);
      }
      case 'rename': {
        if (!rest[0] || (!flags.clear && !rest[1])) throw new Error(T('errRenameUsage'));
        const r = await c.call('session.rename', { session: rest[0], name: flags.clear ? null : rest[1], clear: !!flags.clear, by: 'cli' });
        if (JSONOUT) return out(r);
        console.log(r.changed ? T('renamed', { from: r.from, name: r.name, label: r.label, address: r.address }) : T('renameNoChange', { name: r.name }));
        return;
      }
      case 'trust': return out(await c.call('trust.predict', { cwd: path.resolve(rest[0] || '.') }));
      case 'board': return out(await c.call('board.get', { workspace: flags.ws }));
      // P3: 복귀 요약, 메모, 브리핑, 그룹, 묶음, 자원, 다른 곳의 세션
      case 'changes': {
        const r = await c.call('changes.since', { since: flags.minutes ? Date.now() - Number(flags.minutes) * 60000 : undefined });
        if (JSONOUT) return out(r);
        console.log(T('changesHead', { since: clock(r.since), n: r.events }));
        for (const l of r.lines) console.log(`  ${l.kind.padEnd(11)} ${l.name ? `@${l.name}` : ''}${l.count > 1 ? ` ×${l.count}` : ''} ${l.text}${l.stillOpen ? T('stillOpen') : ''}`);
        return;
      }
      case 'brief': return out(await c.call('session.briefing', { session: rest[0] }));
      case 'res': return out(await c.call('resources.get', { fresh: true }));
      case 'know': { // P364: 작업 지식 찾기(사람). --usage는 세션·날짜별 집계
        if (flags.usage) { const r = await c.call('know.usage', { ...(typeof flags.since === 'string' ? { since: flags.since } : {}), json: JSONOUT }); return void process.stdout.write(r.out); }
        const words = []; let k = null;
        for (let i = 0; i < rest.length; i++) { if (rest[i] === '-k') { k = Number(rest[i + 1]); i++; } else words.push(rest[i]); }
        const base = { workspace: flags.ws, json: JSONOUT, ...(typeof flags.before === 'string' ? { before: flags.before } : {}) };
        let r;
        if (words[0] === 'open' && words[1]) r = await c.call('know.open', { ...base, pointer: words.slice(1).join(' '), ...(flags.context ? { context: Number(flags.context) } : {}) });
        else if (words[0] === 'unit' && words[1]) r = await c.call('know.unit', { ...base, unit: words[1] });
        else if (words[0] === 'build' && words.length === 1) r = await c.call('know.build', { ...base, full: !!flags.full });
        else if (flags.for) { // k6: 정본 라우터(사람 CLI도 에이전트 CLI처럼). k7: --for 여럿을 모두 받고(flags는 마지막 값만 쥔다), 있는 경로는 git 뿌리 기준 상대 경로로 넘긴다
          const fors = argv.flatMap((x, i) => (x === '--for' && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? [argv[i + 1]] : []));
          const targets = forTargets([fors.length ? fors : flags.for, words]);
          r = await c.call('know.route', { ...base, targets });
        }
        else r = await c.call('know.query', { ...base, q: words.join(' '), ...(k ? { k } : {}), ...(typeof flags.kind === 'string' ? { kind: flags.kind } : {}) });
        return void process.stdout.write(r.out);
      }
      case 'docs': { // P257: 문서 점검
        if (rest[0] === 'on') return out(await c.call('docs.enable', { workspace: flags.ws, dir: flags.dir }));
        if (rest[0] === 'off') return out(await c.call('docs.disable', { workspace: flags.ws }));
        if (rest[0] === 'init') { // P346: 문서 시작
          const only = typeof flags.only === 'string' ? flags.only : flags.only ? rest[1] : undefined;
          const r = await c.call('docs.init', { workspace: flags.ws, dir: flags.dir, ...(only ? { only } : {}) });
          if (JSONOUT) return out(r);
          for (const line of r.lines || []) console.log(line);
          return;
        }
        const r = await c.call('docs.status', { workspace: flags.ws });
        if (JSONOUT) return out(r);
        for (const line of r.lines || []) console.log(line);
        return;
      }
      case 'usage': { const r = await c.call('usage.get'); if (JSONOUT) return out(r); for (const line of usageLines(r, r.at || Date.now(), LANG)) console.log(line); return; } // P211: 구독 사용량. P423: 판 언어(LANG, 빠져서 한국어였다)
      // P24(D4): 리포 단위 잠재우기·깨우기
      case 'sleep': return out(rest[0] ? await c.call('workspace.sleep', { workspace: rest[0] }) : await c.call('workspace.sleepIdle'));
      case 'wake': {
        if (!rest[0]) throw new Error(T('errWakeUsage'));
        const ws = await c.call('workspace.list');
        const isWs = ws.workspaces.some((w) => w.name.toLowerCase() === String(rest[0]).toLowerCase() || w.key === rest[0]);
        return out(isWs ? await c.call('workspace.wake', { workspace: rest[0] }) : await c.call('session.wake', { session: rest[0] }));
      }
      case 'sleep-status': return out(await c.call('sleep.status'));
      case 'devices': { // P48: 웹 화면에 짝 맺은 기기
        if (rest[0] === 'code') { const r = await c.call('device.code'); if (JSONOUT) return out(r); console.log(T('deviceCode', { code: r.code, until: clock(r.expiresAt) })); return; }
        if (rest[0] === 'rm') return out(await c.call('device.revoke', { id: rest[1] }));
        if (rest[0] === 'kick') return out(await c.call('device.disconnect', { id: rest[1] })); // P58: 지금 연결만 끊는다
        const r = await c.call('device.list'); if (JSONOUT) return out(r);
        for (const d of r.devices) console.log(T('deviceRow', { id: d.id, name: d.name.padEnd(20), created: ts(d.createdAt), last: d.lastSeenAt ? ts(d.lastSeenAt) : '-', needsRepair: d.needsRepair, sessions: d.sessions ?? 0, needsPasskey: d.needsPasskey, passkey: d.passkey })); // P62
        for (const q of r.requests) console.log(T('deviceRequest', { id: q.id, name: q.name, check: q.check }));
        if (!r.devices.length && !r.requests.length) console.log(T('noDevices'));
        return;
      }
      // P4: 세션끼리 연결, 에이전트 종류
      case 'links': {
        const ls = await c.call('link.list');
        if (JSONOUT) return out(ls);
        if (!ls.length) console.log(T('noLinks'));
        for (const l of ls) console.log(T('linkRow', { id: l.linkId, from: l.fromName, to: l.toName, role: l.role, spawned: l.spawned, observed: l.observed, count: l.count, lastText: l.lastText ? l.lastText.replace(/\s+/g, ' ').slice(0, 60) : '', lastKind: l.lastKind, ago: ago(l.lastAt) }));
        return;
      }
      case 'link': return out(await c.call('link.create', { from: rest[0], to: rest[1], role: flags.role }));
      case 'unlink': { const r = await c.call('link.delete', { link: rest[0], confirm: !!flags.yes }); if (r.needsConfirm) { console.log(confirmText(r.message)); process.exitCode = 2; return; } return out(r); }
      case 'linklog': {
        const r = await c.call('link.log', { link: rest[0] });
        if (JSONOUT) return out(r);
        console.log(`@${r.link.fromName} → @${r.link.toName}${r.link.role ? ` (${r.link.role})` : ''}`);
        for (const e of r.events) console.log(`${ts(e.t)} ${e.kind.padEnd(16)} ${(e.text || '').replace(/\s+/g, ' ').slice(0, 140)}${e.data ? `  ${JSON.stringify(e.data).slice(0, 120)}` : ''}`);
        return;
      }
      case 'kinds': { const ks = await c.call('agent.kinds'); if (JSONOUT) return out(ks); for (const k of ks) console.log(T('kindRow', { kind: k.kind.padEnd(12), installed: k.installed, path: k.path })); return; }
      case 'call': return out(await c.call(rest[0], rest[1] ? JSON.parse(rest[1]) : {}));
      // P7: 세션 되찾기(닫힌 세션, 판 밖 대화)
      case 'closed': {
        const r = await c.call('recall.closed', { workspace: flags.ws });
        if (JSONOUT) return out(r);
        if (!r.length) console.log(T('noClosed'));
        for (const x of r) console.log(`${x.name.padEnd(10)} ${String(x.kind).padEnd(7)} ${ts(x.closedAt)} ${String(x.reasonLabel || '').padEnd(14)} ${x.binding && x.binding.bound ? `[${bindLabel(x.binding)}]` : T('canOpen')}  ${x.sessionId}`);
        return;
      }
      case 'reopen': return out(await c.call('recall.reopen', { session: rest[0], model: flags.model }));
      case 'dismiss': return out(await c.call('recall.dismiss', { session: rest[0] }));
      // P10: 보관. 대화 ID(UUID)면 판 밖 대화, 아니면 닫힌 세션의 이름이나 ID
      case 'archive': {
        if (flags.old) return out(await c.call('archive.old', { workspace: flags.ws, days: flags.days != null ? Number(flags.days) : undefined, confirm: !!flags.yes }));
        return out(await c.call('archive.add', /^[0-9a-f-]{36}$/i.test(rest[0] || '') ? { convo: rest[0] } : { session: rest[0] }));
      }
      case 'unarchive': return out(await c.call('archive.restore', /^[0-9a-f-]{36}$/i.test(rest[0] || '') ? { convo: rest[0] } : { session: rest[0] }));
      case 'archived': {
        const r = await c.call('archive.list', { workspace: flags.ws });
        if (JSONOUT) return out(r);
        for (const w of r.workspaces) {
          console.log(T('archivedHead', { name: w.name, n: w.archived }));
          for (const x of w.closed) console.log(T('archivedSession', { name: x.name.padEnd(10), ts: ts(x.closedAt), auto: x.archive.why === 'auto', id: x.sessionId }));
          for (const x of w.convos) console.log(T('archivedConvo', { id: x.convId, ts: ts(x.lastAt), auto: x.archive.why === 'auto', title: String(x.title || '').replace(/\s+/g, ' ').slice(0, 60) }));
        }
        return;
      }
      case 'convos': {
        const r = await c.call('convo.list', { workspace: flags.ws, refresh: true });
        if (JSONOUT) return out(r);
        if (!r.length) console.log(T('noConvos'));
        for (const x of r) console.log(`${x.convId}  ${ts(x.lastAt)} ${x.harness === 'codex' ? 'codex  ' : ''}${(x.binding.bound ? `[${bindLabel(x.binding)}]` : T('canOpen')).padEnd(20)} ${x.branch ? `⎇ ${x.branch} ` : ''}${String(x.title || '').replace(/\s+/g, ' ').slice(0, 70)}`);
        return;
      }
      case 'open-convo': return out(await c.call('convo.open', { convo: rest[0], model: flags.model, ...(flags.fork ? { fork: true } : {}) })); // P133: --fork(Codex 앱 대화)
      // P13: 캔버스의 판 밖 대화 노드와 띄움 선, 분류별 수, missed(지울 대화) 보기와 지우기(휴지통)
      case 'convo-nodes': {
        const r = await c.call('convo.nodes');
        if (JSONOUT) return out(r);
        for (const n of r.nodes) console.log(T('nodeRow', { id: n.convId, ws: String(n.wsName || n.workspaceKey).padEnd(16), block: n.block ? `⎇ ${n.block} `.padEnd(12) : ''.padEnd(12), x: n.x, y: n.y, subs: n.subagents, bind: n.binding && n.binding.open ? `[${bindLabel(n.binding)}] ` : '', spawned: !!n.spawnedBy, onCanvas: n.spawnedBy && n.spawnedBy.onCanvas, spawnLabel: n.spawnedBy && n.spawnedBy.label, title: String(n.title || '').replace(/\s+/g, ' ').slice(0, 50) }));
        for (const e of r.edges) console.log(T('nodeEdge', { from: e.from, to: e.to, via: e.via, name: e.name, by: e.by }));
        return;
      }
      case 'classify': return out(await c.call('convo.classify'));
      case 'missed': {
        const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((n || 0) / 1024))}KB`);
        if (rest[0] === 'rm') {
          const scope = flags.all ? { all: true } : flags.folder ? { folder: path.resolve(String(flags.folder)) } : { convos: rest.slice(1) };
          const r = await c.call('missed.delete', { ...scope, confirm: !!flags.yes });
          if (r.needsConfirm) { console.log(T('confirmHead', { message: r.message })); for (const f of r.folders || []) console.log(T('missedFolder', { folder: f.folder, count: f.count, size: mb(f.bytes) })); console.log(T('confirmYes')); process.exitCode = 2; return; }
          return out(r);
        }
        const r = await c.call('missed.list', { titles: !flags.json ? true : undefined });
        if (JSONOUT) return out(r);
        console.log(T('missedHead', { count: r.count, size: mb(r.bytes) }));
        for (const g of r.folders) {
          console.log(T('missedGroup', { folder: g.folder, why: g.why, count: g.count, size: mb(g.bytes), ts: ts(g.lastAt) }));
          for (const x of g.items) console.log(`  ${x.convId}  ${ts(x.lastAt)} ${(x.size / 1024).toFixed(0)}KB  ${String(x.title || '').replace(/\s+/g, ' ').slice(0, 50)}`);
        }
        return;
      }
      // P34: 데스크톱 앱 세션 가져오기
      case 'import-desktop': {
        const LABEL = { new: T('impNew'), imported: T('impImported'), more: T('impMore'), onBoard: T('impOnBoard'), noTranscript: T('impNoTranscript'), noFolder: T('impNoFolder') };
        const one = (t) => String(t || '').replace(/\s+/g, ' ').slice(0, 50);
        if (flags.all || rest.length) {
          const r = await c.call('desktop.import', flags.all ? { all: true } : { ids: rest });
          if (JSONOUT) return out(r);
          console.log(T('impResult', { imported: r.imported.length, skipped: r.skipped.length, total: r.total }));
          for (const x of r.imported) console.log(T('impRow', { name: x.name, gen: x.gen, repoFolder: x.folder === 'repo', cwd: x.cwd, title: one(x.title), running: x.running, hasReplaced: x.replaced.length > 0, replaced: x.replaced.join(', ') }));
          for (const x of r.skipped) console.log(`  - ${x.appSessionId}  ${x.reason}${x.message ? ` (${x.message})` : ''}  ${one(x.title)}`);
          return;
        }
        const r = await c.call('desktop.list');
        if (JSONOUT) return out(r);
        console.log(T('impHead', { total: r.total, picked: r.picked, running: r.running }));
        for (const g of r.repos) {
          console.log(`${g.name || T('impUnknownFolder')}  ${g.root || ''}`);
          for (const x of g.items) console.log(T('impItem', { pick: x.pick, id: x.appSessionId, label: (LABEL[x.status] || x.status).padEnd(LANG === 'ko' ? 8 : 18), running: x.running, ts: ts(x.lastActivityAt), title: one(x.title), repoFolder: x.folder === 'repo', hasMore: !!x.more, prompts: x.more && x.more.prompts, answers: x.more && x.more.answers }));
        }
        return;
      }
      // P8: 가지 펼치기의 나무
      case 'tree': {
        const r = await c.call('branch.tree');
        if (JSONOUT) return out(r);
        console.log(T('treeHead', { total: r.total }));
        const kids = (id) => r.rows.filter((x) => x.parentSessionId === id);
        // P159: 일 관계 나무. 역할이 없는 하위는 "하위", 판에 올린 에이전트는 "(보드에 올림)", 동료는 이름을 붙인다
        const walk = (x, ind) => { console.log(T('treeRow', { indent: '  '.repeat(ind), name: x.name, label: x.label, depth: x.depth, state: x.state, role: x.role, adopted: x.adopted, sub: !!x.parentSessionId, peers: x.peers && x.peers.length ? x.peers.map((p) => '@' + p).join(' ') : '' })); for (const k of kids(x.sessionId)) walk(k, ind + 1); };
        for (const x of r.rows.filter((y) => !y.parentSessionId || !r.rows.some((z) => z.sessionId === y.parentSessionId))) walk(x, 0);
        return;
      }
      // P6a: 단일 캔버스
      case 'search': {
        const r = await c.call('search.query', { q: rest.join(' '), limit: Number(flags.limit || 20) });
        if (JSONOUT) return out(r);
        if (!r.results.length) console.log(T('searchNone'));
        // 칸 이름은 field로 사전에서(백엔드 label은 한국어 고정 글)
        const fieldName = (x) => (Object.prototype.hasOwnProperty.call(TEXTS.en, `field_${x.field}`) ? T(`field_${x.field}`) : x.label || x.field || '');
        for (const x of r.results) console.log(`${x.kind === 'workspace' ? T('searchProject') : '@' + x.name.padEnd(12)} ${fieldName(x).padEnd(LANG === 'ko' ? 6 : 15)} ${x.snippet}${x.hits > 1 ? `  (+${x.hits - 1})` : ''}`);
        return;
      }
      case 'dock': {
        if (rest[0] === 'rm') return out(await c.call('dock.remove', { session: rest[1] }));
        if (rest[0] === 'layout') return out(await c.call('dock.layout', { preset: rest[1], members: rest.slice(2) })); // P17 배치 틀
    if (rest[0] === 'workers') return out(await c.call('dock.workers', { lead: rest[1], ...(flags.preset ? { preset: flags.preset } : {}) })); // P68 워커 붙여 묶기
        return out(await c.call('dock.attach', { session: rest[0], to: rest[1], side: flags.side || 'right', ...(flags.at ? { at: flags.at } : {}) }));
      }
      case 'size': return out(await c.call('board.setSize', { session: rest[0], ...(rest[1] ? { size: rest[1] } : {}), ...(flags.dir ? { dir: flags.dir } : {}), ...(flags.aspect ? { aspect: flags.aspect } : {}), ...(flags.level ? { level: flags.level } : {}), scope: flags.dock ? 'dock' : undefined })); // P73
      case 'arrange': {
        if (flags.all) { // P31: 판 전체(영역도 다시 놓는다)
          const r = await c.call('board.arrange', { all: true, apply: !!flags.apply, undo: !!flags.undo });
          if (JSONOUT || r.undone) return out(r);
          for (const g of r.regions) console.log(T('arrangeRegion', { key: g.key.padEnd(40), fx: g.from.x, fy: g.from.y, tx: g.to.x, ty: g.to.y, tw: g.to.w, th: g.to.h }));
          console.log(r.applied ? T('arrangeAppliedAll') : T('arrangePreview'));
          return;
        }
        const ws = (await c.call('workspace.list')).workspaces.find((w) => w.key === rest[0] || w.name.toLowerCase() === String(rest[0] || '').toLowerCase());
        if (!ws) throw new Error(T('errNoProject', { ws: rest[0] }));
        const r = await c.call('board.arrange', { workspace: ws.key, apply: !!flags.apply, undo: !!flags.undo });
        if (JSONOUT || r.undone) return out(r);
        for (const b of r.plan) console.log(`${b.kind.padEnd(5)} ${b.names.map((n) => '@' + n).join(' ').padEnd(24)} (${Math.round(b.from.x)},${Math.round(b.from.y)} ${b.from.w}x${b.from.h}) → (${Math.round(b.to.x)},${Math.round(b.to.y)} ${b.to.w}x${b.to.h})${b.to.size ? ' ' + b.to.size : ''}`);
        console.log(r.applied ? T('arrangeApplied') : T('arrangePreview'));
        return;
      }
      case 'watch': {
        const r = await c.call('events.subscribe');
        console.log(T('watchSubscribed', { ts: ts(), n: r.sessions.length }));
        for (const s of r.sessions) console.log(fmtSession(s, LANG));
        c.on((ev, d) => {
          if (JSONOUT) return console.log(JSON.stringify({ t: Date.now(), ev, d }));
          if (ev === 'session.state') console.log(`${ts()} ${d.name.padEnd(8)} ${String(d.from)} → ${d.to}  (${d.cause || ''})${d.to === 'waiting' ? `  ${fmtAsk(d.summary.ask, LANG)}` : ''}${d.to === 'exited' ? `  ${JSON.stringify(d.summary.exit)}` : ''}`);
          else if (ev === 'session.hook') console.log(`${ts()} ${d.name.padEnd(8)}   hook ${d.ev}${d.tool ? `(${d.tool})` : ''} auth=${d.authOk}${d.prompt ? ` prompt="${d.prompt.slice(0, 60)}"` : ''}${d.lastAnswer ? T('hookAnswer', { text: d.lastAnswer.replace(/\s+/g, ' ').slice(0, 60) }) : ''}${d.reason ? ` reason=${d.reason}` : ''}${d.ask ? `  ${fmtAsk(d.ask, LANG)}` : ''}`);
          else if (ev === 'delivery') console.log(T('watchDelivery', { ts: ts(), name: String(d.name).padEnd(8), id: d.deliveryId, status: d.status, reason: d.reason }));
          else if (ev === 'terminal') console.log(T('watchTerminal', { ts: ts(), connected: d.connected, expected: d.expected }));
          else if (ev === 'terminal.migrate' && d) console.log(T('watchMigrate', { ts: ts(), state: d.state, moved: d.moved, total: d.total, waiting: d.waiting }));
          else if (ev === 'session.created' || ev === 'session.removed') console.log(`${ts()} ${ev} ${d.name}${d.reason ? ` (${d.reason})` : ''}${d.adopted ? T('adoptedParen') : ''}`);
          else if (featureEvent(ev, d, ts, LANG)) return;
          else if (ev === 'link.event') console.log(T('watchLink', { ts: ts(), id: d.linkId, kind: d.kind, text: d.text ? d.text.replace(/\s+/g, ' ').slice(0, 80) : '' }));
        });
        if (flags.seconds) { await sleep(Number(flags.seconds) * 1000); return; }
        await new Promise(() => {});
        return;
      }
      case 'attach': case 'input': {
        const cols = Number(flags.cols || 120), rows = Number(flags.rows || 40);
        const frames = [];
        let screen = ''; let fw = cols, fh = rows;
        c.on((ev, d) => {
          if (ev === 'terminal.frame') {
            const bytes = Buffer.from(d.bytes, 'base64').toString('utf8');
            frames.push({ seq: d.seq, full: d.full, w: d.width, h: d.height, bytes: bytes.length });
            if (d.full) { screen = bytes; fw = d.width; fh = d.height; } else screen += bytes;
            if (flags.raw) process.stdout.write(bytes);
            else if (cmd === 'attach') console.log(`${ts()} frame seq=${d.seq} full=${d.full} ${d.width}x${d.height} ${bytes.length}B`);
          } else if (ev === 'terminal.detached') console.log(T('attachDetached', { ts: ts(), reason: d.reason }));
        });
        const a = await c.call('terminal.attach', { session: rest[0], cols, rows });
        if (!flags.raw) console.log(T('attachAttached', { ts: ts(), pid: a.controllerPid, pane: a.paneId, cols, rows }));
        await sleep(600);
        const text = cmd === 'input' ? rest.slice(1).join(' ') : flags.input;
        if (text) { await c.call('terminal.input', { session: rest[0], data: unescape(text) }); console.log(T('attachInput', { ts: ts(), json: JSON.stringify(unescape(text)) })); }
        await sleep(Number(flags.seconds || (cmd === 'input' ? 1.5 : 3)) * 1000);
        await c.call('terminal.detach', { session: rest[0] }).catch(() => {});
        if (!flags.raw) {
          console.log(T('attachFrames', { n: frames.length, full: frames.filter((f) => f.full).length, bytes: frames.reduce((x, f) => x + f.bytes, 0) }));
          if (cmd === 'attach') console.log(T('attachRough', { text: roughText(screen, fw, fh).split('\n').slice(-Number(flags.lines || 14)).join('\n') }));
        }
        await sleep(300);
        return;
      }
      default: if (await featureCommand(cmd, rest, { c, flags, out, ts, json: JSONOUT, lang: LANG })) return; throw new Error(T('errUnknownCommand', { cmd, help: HELP }));
    }
  } finally { c.close(); }
}

main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error(`atrium: ${e.message}`); process.exit(1); });
