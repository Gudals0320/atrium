// P447: 판(backend.mjs)과 원격 기계를 잇는 곳. 판은 여기 넷만 부른다:
//   attachMachines(b)        판이 뜰 때 어댑터를 기계 라우터로 감싸고 원격 기계 관리를 만든다(기계가 없으면 이 PC 동작은 그대로)
//   startMachines(b)         이벤트 구독을 연 뒤 등록된 기계를 잇는다
//   machineHandlers(b)       설정 › 원격 기계의 API(machines.*). 바꾸기는 이 PC 창에서만
//   spawnRemote(b, p, ctx)   새 세션 창·atrium child의 --machine. 원격은 AGY만, cwd는 posix 그대로, env는 원격 로그인 env(판 env·키를 넘기지 않는다)
// P449: 원격 atrium이 준비된 기계면 원격 세션에 원격 판 명령 env(포트·원격 판 폴더·세션 ID·언어, 토큰 없음), PATH 앞 원격 bin, 안내 폴더(--add-dir),
//   상태 줄 명령(원격 node)을 준다. 원격 세션 토큰은 띄우기 전에 ssh로 원격 판 폴더 sessions/에 쓴다. 판 요청은 기계마다의 앞문(front.mjs)으로만 온다
// 원격 세션은 패널 ID(`<기계>/t…`)나 워크스페이스 키(`<기계>:/…`)로 알아본다(판 기록에 칸을 더하지 않는다)
import crypto from 'node:crypto';
import { MachineRouter } from './router.mjs';
import { RemoteMachines } from './manager.mjs';
import { remotePath, remoteWorkspace, remoteKindError, remoteDisplay, sessionMachine, mapToLocal } from './machines.mjs';
import { keyed } from '../msg.mjs';
import { harnessLaunch, AGY_APPROVAL, AGY_APPROVAL_FLAGS, harnessPrompt } from '../harness.mjs';
import { defaultPermission } from '../launchers.mjs';
import { RemoteFront } from './front.mjs'; // P449
import { machineBack, createRemotePane, machineReachable } from './remote-wake.mjs'; // P455
import { RemoteWorktrees } from './remote-wt-board.mjs'; // P450: 원격 워크트리 하위
import { boxUp, noteSpawnFollow, followSummary } from './box-follow.mjs'; // remote-box: 원격 세션의 상자는 위 세션을 따른다
import { remoteBoardEnv, remoteStatusLine } from './cli-remote.mjs'; // P449
import { childBundle } from '../branch.mjs'; // P449: 원격에 올릴 atrium 코드
import { BACKEND_ROOT } from '../config.mjs';
import { workspaceOf } from '../git.mjs'; // P454: 경로 대응 안 원격 폴더의 이 PC 워크스페이스
import { langOf } from '../lang.mjs';
import { agyResumeLaunch } from '../agy-model.mjs'; // k14
import { makeT } from '../texts/index.mjs';
import { TEXTS as REMOTE_TEXTS } from '../texts/remote-machine.mjs'; // P449: 원격 안내 줄
import { TEXTS as PLACE_TEXTS } from '../texts/remote-place.mjs'; // P454: 부모 폴더 안내 한 줄
import fs from 'node:fs';
import path from 'node:path';

const tr = makeT(REMOTE_TEXTS, 'remote');
const tplace = makeT(PLACE_TEXTS, 'remote-place');
// P449: 원격 AGENTS.md = 판 AGY 안내문(그 언어) + 원격 안내 줄(한국어 판이면 한국어로 답하라는 문장 포함)
export const remoteGuideText = (lang, machine) => `${harnessPrompt(lang)}\n\n${tr(lang, 'remoteGuide', { machine })} ${tplace(lang, 'guideParent')}`; // P454: 부모 폴더는 atrium me로
// P449: 원격에 올릴 코드 묶음(atrium 명령과 그것이 부르는 src, 상태 줄 명령)
export function remoteCliBundle(root = BACKEND_ROOT) {
  return { ...childBundle(root), 'bin/atrium-statusline.mjs': fs.readFileSync(path.join(root, 'bin', 'atrium-statusline.mjs'), 'utf8') };
}

const apiError = (code, message) => Object.assign(new Error(message), { code });
// 세션이 원격 기계의 것인가 → 기계 이름 | null
export const machineOf = sessionMachine; // P455: remote/machines.mjs 한 곳(판 기록의 기계까지 본다)

export function attachMachines(b, adapter) {
  const router = new MachineRouter(adapter);
  b.machines = new RemoteMachines({
    store: b.store, router, session: b.cfg.terminalSession, dataDir: b.cfg.dataDir, logDir: b.cfg.logDir,
    sessionsOn: (name) => [...b.sessions.values()].filter((s) => !s.closedAt && machineOf(s) === name),
    enabled: () => !!(b.features && b.features.settings && b.features.settings.get().remoteMachines), // P447: 개발자 스위치(기본 끔)
    log: (m) => b.log('[machines]', m),
    // P449: 원격 atrium·앞문. 앞문은 주 포트의 onHttp를 거치지 않고 Branch.handleHttp(…, { machine })로만 간다
    cli: {
      bundle: () => remoteCliBundle(),
      guides: (machine) => ({ en: remoteGuideText('en', machine), ko: remoteGuideText('ko', machine) }),
      makeFront: (machine) => new RemoteFront({ machine, log: (m) => b.log('[machines]', m), handle: (req, res) => (b.branch ? b.branch.handleHttp(req, res, { machine }) : false) }),
    },
  });
  b.remoteWt = new RemoteWorktrees(b); // P450
  return router;
}
export function startMachines(b) {
  const r = b.adapter;
  if (!b.machines || !r.on) return;
  // 기계가 다시 붙으면 그 기계의 세션만 다시 맞춘다(원격에서 돌던 세션을 다시 받는다. 이 PC 세션은 건드리지 않는다). 끊기면 그 기계의 세션만 다시 알린다(끊긴 턴으로 두지 않는다)
  r.on('machine', (e) => {
    b.log(`machine ${e.name} ${e.connected ? 'connected' : 'disconnected'}`);
    b.store.addEvent(null, e.connected ? 'machine_connected' : 'machine_disconnected', { machine: e.name });
    try { b.api.broadcast('machines.status', b.machines.view()); } catch {} // P450: 행의 연결 상태가 다음 바뀜까지 "다시 연결 중"으로 남았다(라우터 연결은 change를 내지 않는다)
    for (const s of b.sessions.values()) if (machineOf(s) === e.name) b.broadcastSession(s, { cause: `machine:${e.connected ? 'up' : 'down'}` });
    if (e.connected) { const n = machineBack(b, e.name); if (n) b.log(`machine ${e.name} back: ${n} sleeping session(s) can be woken again`); } // P455: 닿지 않아 깨우지 못한 세션(보낼 글이 남았으면 다음 tick이 깨운다)
    if (e.connected && b.adapter.connected) b.resync(`machine ${e.name} connected`, { machine: e.name }).catch((err) => b.log('machine resync error', err.stack));
  });
  b.machines.on('change', (v) => { try { b.api.broadcast('machines.status', v); } catch {} for (const s of b.sessions.values()) if (machineOf(s)) b.broadcastSession(s, { cause: 'machine:state' }); });
  b.machines.start();
}
// P455: 원격 hc가 다시 떠 패널을 잃은 판 하네스 세션(기계는 닿음). 이 PC 세션이 터미널 서버를 잃었을 때(recall.restoreInNewPane)와 같은 규칙:
//   같은 기계·같은 원격 폴더에 새 작업 공간을 만들고 같은 대화(--conversation <ID>, 모르면 ssh로 한 번 찾는다)로 잇는다. 못 하면 recover_failed와 함께 닫는다(기계가 끊겼으면 닫지 않고 다음 연결을 기다린다)
export async function restoreRemote(b, list) {
  for (const s of list) {
    if (!b.sessions.has(s.sessionId) || s._remoteRestoring) continue;
    s._remoteRestoring = true;
    const mach = machineOf(s);
    try {
      if (b.sleeper && typeof b.sleeper.learnRemote === 'function' && !(s.harnessPlan || {}).harnessSessionId) await b.sleeper.learnRemote(s, { force: true });
      if (typeof b.refreshRemoteModel === 'function') await b.refreshRemoteModel(s).catch(() => false); // k14: 같은 대화의 마지막 모델로 잇는다
      if (s.harnessPlan && s.harnessPlan.machine !== mach) { s.harnessPlan = { ...s.harnessPlan, machine: mach }; b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); }
      await b.withNewPane(() => createRemotePane(b, mach, s.cwd, s.name), (x) => b.setPane(s, x.paneId, x.workspaceId, 'reopened after remote terminal restart'));
      const st = await b.startHarness(s, { resume: true, why: 'resume_new_pane' });
      s.recovered = { plan: 'resume_new_pane', at: Date.now() };
      b.log(`recovered ${s.name} on ${mach}: resume_new_pane (${st.resumed ? 'same conversation' : 'fresh'})`);
      b.broadcastSession(s, { cause: 'recover:resume_new_pane' });
    } catch (e) {
      b.store.addEvent(s.sessionId, 'recover_failed', { plan: 'remote_new_pane', machine: mach, error: e.code || e.message });
      // 기계 연결 끊김으로 복구에 실패했으면 세션을 닫지 않고 다음 연결을 기다린다
      const disconnected = e.code === 'machine_offline' || e.code === 'unreachable' || !machineReachable(b, mach);
      if (!disconnected && b.sessions.has(s.sessionId)) b.closeSession(s, 'pane gone');
    } finally { s._remoteRestoring = false; }
  }
}
// 세션 요약에 붙이는 원격 칸(이 PC 세션은 null)
export function machineSummary(b, s) {
  const name = machineOf(s);
  if (!name || !b.machines) return { machine: null };
  const home = b.machines.homeOf(name);
  const rw = b.remoteWt ? b.remoteWt.recOf(s) : null; // P450: 원격 워크트리 하위면 브랜치와 착지
  const follow = followSummary(b, s); // remote-box: 위를 따라 옮겨 온 노드의 소속 출처 { up, folder, path }
  return { machine: { name, state: b.machines.stateOf(name), cwd: remoteDisplay(name, s.cwd, home), ...(follow ? { follow } : {}), ...(rw ? { branch: rw.places.branch, base: rw.base ? rw.base.slice(0, 8) : null, landed: rw.landing ? rw.landing.tip.slice(0, 8) : null } : {}) } };
}

export function machineHandlers(b) {
  const pcOnly = (fn) => (p, c) => { if (c && c.auth && c.auth.kind !== 'local') throw apiError('forbidden', 'only the board on this PC can do this'); return fn(p || {}, c); };
  const mg = () => { if (!b.machines) throw apiError('unavailable', 'remote machines are not ready'); return b.machines; };
  const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.key) throw keyed(apiError(e.code || 'bad_request', e.message), `p447.err.${e.key}`, { live: e.live ?? null }); throw e; } };
  return {
    'machines.list': () => mg().view(),
    'machines.test': pcOnly(wrap(async (p) => { const r = await mg().test(String(p.target || '')); return { ok: r.ok, failure: r.failure || null, detail: r.detail || null, ...(r.hint ? { hint: r.hint } : {}) /* P453: ssh 설정 Host 대소문자 안내 */, info: r.info ? { os: r.info.os, arch: r.info.arch, cpus: r.info.cpus, cpu: r.info.cpu, agy: r.info.agy, home: r.info.home, hcVersion: r.info.hcVersion } : null }; })),
    'machines.add': pcOnly(wrap((p) => mg().add({ name: String(p.name || ''), target: String(p.target || '') }))),
    'machines.remove': pcOnly(wrap((p) => mg().remove(String(p.name || ''), { stopHc: !!p.stopHc }))),
    'machines.upgrade': pcOnly(wrap((p) => mg().upgrade(String(p.name || ''), { confirm: !!p.confirm }))),
    'machines.reconnect': pcOnly(wrap((p) => mg().reconnect(String(p.name || '')))),
    'machines.repos': pcOnly(wrap((p) => { mg()._needOn(); return mg().setRepos(String(p.name || ''), Array.isArray(p.repos) ? p.repos : []); })), // P450: 저장소 대응
    'machines.paths': pcOnly(wrap((p) => { mg()._needOn(); return mg().setPaths(String(p.name || ''), Array.isArray(p.paths) ? p.paths : []); })), // P454: 경로 대응
    'machines.findPaths': pcOnly(wrap((p) => mg().findPaths(String(p.name || '')))), // P454: 찾은 대응(더하지 않는다)
  };
}

// P454: 원격 세션의 상자(워크스페이스). 이 PC 부모가 띄운 하위면 부모의 워크스페이스(--cwd·--worktree·--peer를 줘도),
//   remote-box: 부모가 원격이면 위로 올라가며 처음 만나는 이 PC 세션의 워크스페이스(box-follow.mjs boxUp). 위에 이 PC 세션이 없으면 아래처럼
//   부모 없이 띄운 세션은 원격 폴더가 경로 대응에 걸리고 그 이 PC 폴더(없으면 대응 행 안에서 있는 가장 가까운 위 폴더)가 있으면 그 폴더의 워크스페이스, 아니면 지금처럼 원격 상자(`<기계>:/…`).
//   키가 이 PC 것이어도 원격 세션은 패널 ID(`<기계>/t…`)로 알아본다(machines.mjs sessionMachine)
export async function remoteBoxOf(b, p, { machine, cwd }) {
  const up = p.parentSessionId ? boxUp(b, null, { first: { id: p.parentSessionId, via: 'parent' } }) : null;
  if (up && b.store.getWorkspace) {
    const w = b.store.getWorkspace(up.key);
    if (w) return { key: w.key, kind: w.kind, root: w.root };
  }
  const hit = mapToLocal(b.machines && b.machines.pathsOf ? b.machines.pathsOf(machine) : [], cwd);
  const at = hit ? nearestLocal(hit.local, hit.row.local) : null;
  if (at) { const w = await workspaceOf(at); return { key: w.key, kind: w.kind, root: w.root }; }
  return remoteWorkspace(machine, cwd);
}

// 대응된 이 PC 자리가 없으면(원격에만 만든 하위 폴더 등) 대응 행의 이 PC 폴더까지 올라가며 있는 폴더를 찾는다. 행의 폴더도 없으면 null
function nearestLocal(local, top) {
  const lim = String(top).replace(/\/+$/, '').toLowerCase();
  let at = String(local).replace(/\/+$/, '');
  for (;;) {
    if (fs.existsSync(at)) return at;
    if (at.toLowerCase() === lim) return null;
    const up = at.replace(/\/[^/]*$/, '');
    if (!up || up === at || up.length < lim.length) return null;
    at = up;
  }
}

// 원격 세션 띄우기. plan: spawnPlanOf 결과, name: 정한 이름(판이 예약해 두었다)
export async function spawnRemote(b, p, { plan, name, kind, placeSpawn, settleRegions, newRuntime }) {
  // 승인 방식: 준 값(새 세션 창·CLI) → 판 AGY 기본(auto, launchers.mjs defaultPermission). 런처 칸의 승인 인자가 있으면 그것이 이긴다(아래)
  const permissionMode = p.permissionMode || defaultPermission('agy');
  const machine = String(p.machine);
  const mg = b.machines;
  if (!mg || !mg.on_) throw keyed(apiError('unavailable', 'remote machines are off: turn them on in Settings > Developer'), 'p447.err.machinesOff', {});
  if (!mg.get(machine)) throw keyed(apiError('bad_request', `unknown machine: ${machine}`), 'p447.err.machineUnknown', { name: machine });
  const why = remoteKindError(kind, { command: plan.command, shell: kind === 'shell' });
  if (why) throw keyed(apiError('bad_request', `${machine}: only AGY sessions run on remote machines (${kind})`), `p447.err.${why}`, { machine, kind });
  if (!b.adapter.machineConnected || !b.adapter.machineConnected(machine)) throw keyed(apiError('unreachable', `${machine} is not connected`), 'p447.err.machineOffline', { name: machine });
  const home = mg.homeOf(machine);
  const cwd = remotePath(p.cwd || '~', home);
  if (!cwd) throw keyed(apiError('bad_request', `not an absolute posix path: ${p.cwd}`), 'p447.err.machineCwdBad', { path: String(p.cwd || '') });
  if (p.prompt && plan.command) throw apiError('not_agent', 'command sessions take no first prompt');
  const ws = await remoteBoxOf(b, p, { machine, cwd }); // P454: 이 PC 부모의 하위면 부모 상자, 경로 대응 안이면 그 이 PC 폴더의 상자
  const firstPrompt = p.prompt ? await b.humanFirstPrompt(p, { ws, name, kind, model: plan.model || null, cwd }) : null;
  const sessionId = crypto.randomUUID();
  // 승인: 런처 칸(추가 인자)에 승인 인자가 없으면 판 AGY 기본(auto, launchers.mjs defaultPermission)이나 준 승인 방식
  const args = (plan.args || []).map(String);
  if (!args.some((a) => AGY_APPROVAL_FLAGS.has(a.split('=')[0]))) args.push(...(AGY_APPROVAL[permissionMode] || []));
  const harnessPlan = { model: plan.model || null, args, launcher: plan.launcher || null, launcherId: plan.launcherId || null, harnessSessionId: null, machine }; // P455: 기계를 판 기록에(잠들어 패널이 없어도 같은 기계에서 깨운다)
  b.ensureWorkspace(ws, `spawn ${name}`);
  const rt = newRuntime({ trustPredicted: false, kind, hooked: false });
  let s;
  const make = () => b.adapter.createWorkspace({ machine, cwd, label: name }).catch((e) => { // 원격에 없는 폴더면 hc가 셸을 못 띄운다(ENOENT) → 알아볼 말로
    if (/No such file or directory|os error 2/.test(String(e && e.message))) throw keyed(apiError('bad_request', `${machine}: no folder ${cwd}`), 'p447.err.machineNoFolder', { name: machine, path: remoteDisplay(machine, cwd, home) });
    throw e;
  });
  const hw = await b.withNewPane(make, (r) => {
    s = { sessionId, name, cwd, paneId: r.paneId, termWorkspaceId: r.workspaceId, agentName: name, model: plan.model || null, effort: null, permissionMode, settingsPath: '', hookToken: '', resumeArgv: null, resumeVerified: false, createdAt: Date.now(), closedAt: null, seenAt: null, touchedAt: Date.now(), rt, lastState: null, kind, origin: 'board', parentSessionId: p.parentSessionId || null, workspaceKey: ws.key, flavor: plan.flavor || null, extraArgs: [], startCommand: '', harnessPlan, orch: null, lang: b.boardLang(), injectKeys: null, machine };
    b.store.insertSession({ ...s, runtime: rt });
    b.sessions.set(sessionId, s);
    if (p.branch) b.branch.noteChild(sessionId, p.branch);
    noteSpawnFollow(b, s, p, ws); // remote-box: 위 세션에서 얻은 상자면 그 위를 기록(나중 잇기가 다시 옮기지 않고 노드가 출처 한 줄을 보인다)
  });
  const place = placeSpawn(b, s, { branch: p.branch ? { ...p.branch, worktree: null } : null, worktree: null, area: '' }); // P454: 원격 워크트리 하위도 이 PC에 기다릴 상자가 없어 워크트리 없는 하위처럼(부모 상자 안 줄)
  settleRegions(b, 'spawn');
  b.store.addEvent(sessionId, 'spawn', { name, kind, cwd, machine, workspace: ws.key, harness: harnessPlan, ...(plan.launcher ? { launcher: plan.launcher } : {}), ...(p.branch ? { parent: p.parentSessionId, place: place ? 'tree' : 'slot' } : {}) });
  b.api.broadcast('session.created', { sessionId, name, workspaceKey: ws.key });
  b.broadcastSession(s, { cause: 'spawn' });
  const shellReady = await b.adapter.waitShellReady(hw.paneId);
  // P449: 원격 atrium이 준비됐으면 원격 세션 토큰을 원격 판 폴더에 쓴다(env에는 넣지 않는다). 못 쓰면 판 명령 없이 띄운다(로그)
  if (mg.launchCtx(machine) && b.branch && b.branch.remoteToken) {
    try { await mg.writeToken(machine, sessionId, b.branch.remoteToken(sessionId)); s.remoteCli = true; } catch (e) { b.log(`remote token for ${name} on ${machine} failed: ${e.message}`); }
  }
  const st = await b.startHarness(s, { name });
  rt.term.launchPending = st.agent ? st.agent.launchPending : true;
  if (firstPrompt) b.queue.enqueue(sessionId, firstPrompt, { origin: { kind: 'human' } });
  b.log(`spawned ${name} ${kind} on ${machine} ${sessionId} pane=${hw.paneId} ws=${ws.key} shellReady=${shellReady}`);
  return { sessionId, name, kind, flavor: plan.flavor || null, machine, paneId: hw.paneId, termWorkspaceId: hw.workspaceId, workspaceKey: ws.key, workspaceRoot: ws.root, settingsPath: '', trust: { needsTrust: null, reason: 'remote' }, resumeArgv: null, argv: st.argv };
}

// 원격 세션의 띄울 값: 이 PC 판의 env·PATH 앞 bin·안내 폴더(판 데이터 폴더)·키를 넣지 않는다. 대체 화면 --settings와 모델·승인 인자는 그대로.
// P449: b를 주고 그 기계의 원격 atrium이 준비됐으면 원격 판 명령 env(토큰 없음), PATH 앞 원격 bin, 원격 안내 폴더(--add-dir), 원격 node 상태 줄 명령을 더한다
// P455: resume이면 판 기록의 대화 ID(원격에서 ssh로 찾은 것, sleep.mjs learnRemote)로 --conversation <ID>를 준다
export function remoteHarnessLaunch(s, b = null, { resume = false } = {}) {
  const plan = s.harnessPlan || {};
  const machine = machineOf(s);
  const ctx = b && b.machines && machine && b.machines.launchCtx ? b.machines.launchCtx(machine) : null;
  const hsid = resume ? plan.harnessSessionId || null : null;
  // k14: 이어 갈 때는 그 대화의 마지막 모델·단계(원격 대화 기록을 ssh로 읽어 둔 s.rt.modelNow, refreshRemoteModel). 처음 띄울 때는 띄운 값
  const ar = hsid && s.kind === 'agy' ? agyResumeLaunch({ model: plan.model || null, args: plan.args || [] }, (s.rt && s.rt.modelNow) || null) : null;
  const hl = harnessLaunch({ kind: s.kind, startWords: [], sessionId: s.sessionId, resume: !!hsid, harnessSessionId: hsid, model: ar ? ar.model : plan.model || null, launcherArgs: ar ? ar.args : plan.args || [], instructions: null, boardEnv: {}, binDir: null, filesDir: null, wrapper: null, forkFrom: null, statusLine: ctx ? (u) => remoteStatusLine(ctx.layout, { home: ctx.home || null, userLine: u, settingsLine: ctx.agyStatusLine || null }) : null }); // k11: 원격 사용자 설정(--user-settings)
  if (!ctx) return hl;
  const lang = langOf(s.lang || (b.boardLang ? b.boardLang() : 'en'));
  const args = [...hl.args];
  const at = args.indexOf('--settings');
  args.splice(at < 0 ? args.length : at, 0, '--add-dir', ctx.layout.guideDir(lang));
  return { ...hl, args, env: { ...hl.env, ...remoteBoardEnv({ layout: ctx.layout, port: ctx.port, sessionId: s.sessionId, lang, terminalSession: b.cfg.terminalSession }) }, pathFirst: [ctx.layout.bin], files: [] }; // k13: 하네스 env(AGY FORCE_HYPERLINK)도 넘긴다
}
