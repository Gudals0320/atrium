// P447: 판(backend.mjs)과 원격 기계를 잇는 곳. 판은 여기 넷만 부른다:
//   attachMachines(b)        판이 뜰 때 어댑터를 기계 라우터로 감싸고 원격 기계 관리를 만든다(기계가 없으면 이 PC 동작은 그대로)
//   startMachines(b)         이벤트 구독을 연 뒤 등록된 기계를 잇는다
//   machineHandlers(b)       설정 › 원격 기계의 API(machines.*). 바꾸기는 이 PC 창에서만
//   spawnRemote(b, p, ctx)   새 세션 창·atrium child의 --machine. 원격은 AGY만, cwd는 posix 그대로, env는 원격 로그인 env(판 env·키·안내 폴더를 넘기지 않는다)
// 원격 세션은 패널 ID(`<기계>/t…`)나 워크스페이스 키(`<기계>:/…`)로 알아본다(판 기록에 칸을 더하지 않는다)
import crypto from 'node:crypto';
import { MachineRouter } from './router.mjs';
import { RemoteMachines } from './manager.mjs';
import { machineOfPane, machineOfKey, remotePath, remoteWorkspace, remoteKindError, remoteDisplay } from './machines.mjs';
import { keyed } from '../msg.mjs';
import { harnessLaunch, AGY_APPROVAL, AGY_APPROVAL_FLAGS } from '../harness.mjs';

const apiError = (code, message) => Object.assign(new Error(message), { code });
// 세션이 원격 기계의 것인가 → 기계 이름 | null
export const machineOf = (s) => (s ? machineOfPane(s.paneId) || machineOfKey(s.workspaceKey) || s.machine || null : null);

export function attachMachines(b, adapter) {
  const router = new MachineRouter(adapter);
  b.machines = new RemoteMachines({
    store: b.store, router, session: b.cfg.terminalSession, dataDir: b.cfg.dataDir, logDir: b.cfg.logDir,
    sessionsOn: (name) => [...b.sessions.values()].filter((s) => !s.closedAt && machineOf(s) === name),
    enabled: () => !!(b.features && b.features.settings && b.features.settings.get().remoteMachines), // P447: 개발자 스위치(기본 끔)
    log: (m) => b.log('[machines]', m),
  });
  return router;
}
export function startMachines(b) {
  const r = b.adapter;
  if (!b.machines || !r.on) return;
  // 기계가 다시 붙으면 판을 다시 맞춘다(원격에서 돌던 세션을 다시 받는다). 끊기면 그 기계의 세션만 다시 알린다(끊긴 턴으로 두지 않는다)
  r.on('machine', (e) => {
    b.log(`machine ${e.name} ${e.connected ? 'connected' : 'disconnected'}`);
    b.store.addEvent(null, e.connected ? 'machine_connected' : 'machine_disconnected', { machine: e.name });
    for (const s of b.sessions.values()) if (machineOf(s) === e.name) b.broadcastSession(s, { cause: `machine:${e.connected ? 'up' : 'down'}` });
    if (e.connected && b.adapter.connected) b.resync(`machine ${e.name} connected`).catch((err) => b.log('machine resync error', err.stack));
  });
  b.machines.on('change', (v) => { try { b.api.broadcast('machines.status', v); } catch {} for (const s of b.sessions.values()) if (machineOf(s)) b.broadcastSession(s, { cause: 'machine:state' }); });
  b.machines.start();
}
// 세션 요약에 붙이는 원격 칸(이 PC 세션은 null)
export function machineSummary(b, s) {
  const name = machineOf(s);
  if (!name || !b.machines) return { machine: null };
  const home = b.machines.homeOf(name);
  return { machine: { name, state: b.machines.stateOf(name), cwd: remoteDisplay(name, s.cwd, home) } };
}

export function machineHandlers(b) {
  const pcOnly = (fn) => (p, c) => { if (c && c.auth && c.auth.kind !== 'local') throw apiError('forbidden', 'only the board on this PC can do this'); return fn(p || {}, c); };
  const mg = () => { if (!b.machines) throw apiError('unavailable', 'remote machines are not ready'); return b.machines; };
  const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.key) throw keyed(apiError(e.code || 'bad_request', e.message), `p447.err.${e.key}`, { live: e.live ?? null }); throw e; } };
  return {
    'machines.list': () => mg().view(),
    'machines.test': pcOnly(wrap(async (p) => { const r = await mg().test(String(p.target || '')); return { ok: r.ok, failure: r.failure || null, detail: r.detail || null, info: r.info ? { os: r.info.os, arch: r.info.arch, cpus: r.info.cpus, cpu: r.info.cpu, agy: r.info.agy, home: r.info.home, hcVersion: r.info.hcVersion } : null }; })),
    'machines.add': pcOnly(wrap((p) => mg().add({ name: String(p.name || ''), target: String(p.target || '') }))),
    'machines.remove': pcOnly(wrap((p) => mg().remove(String(p.name || ''), { stopHc: !!p.stopHc }))),
    'machines.upgrade': pcOnly(wrap((p) => mg().upgrade(String(p.name || ''), { confirm: !!p.confirm }))),
    'machines.reconnect': pcOnly(wrap((p) => mg().reconnect(String(p.name || '')))),
  };
}

// 원격 세션 띄우기. plan: spawnPlanOf 결과, name: 정한 이름(판이 예약해 두었다)
export async function spawnRemote(b, p, { plan, name, kind, placeSpawn, settleRegions, newRuntime }) {
  // 승인 방식: 준 값(새 세션 창·CLI) → 판 AGY 기본(권한 생략, launchers.mjs defaultPermission). 런처 칸의 승인 인자가 있으면 그것이 이긴다(아래)
  const permissionMode = p.permissionMode || 'bypassPermissions';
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
  const ws = remoteWorkspace(machine, cwd);
  const firstPrompt = p.prompt ? await b.humanFirstPrompt(p, { ws, name, kind, model: plan.model || null, cwd }) : null;
  const sessionId = crypto.randomUUID();
  // 승인: 런처 칸(추가 인자)에 승인 인자가 없으면 판 AGY 기본(권한 생략, launchers.mjs defaultPermission)이나 준 승인 방식
  const args = (plan.args || []).map(String);
  if (!args.some((a) => AGY_APPROVAL_FLAGS.has(a.split('=')[0]))) args.push(...(AGY_APPROVAL[permissionMode] || []));
  const harnessPlan = { model: plan.model || null, args, launcher: plan.launcher || null, launcherId: plan.launcherId || null, harnessSessionId: null };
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
  });
  const place = placeSpawn(b, s, { branch: p.branch || null, worktree: null, area: '' });
  settleRegions(b, 'spawn');
  b.store.addEvent(sessionId, 'spawn', { name, kind, cwd, machine, workspace: ws.key, harness: harnessPlan, ...(plan.launcher ? { launcher: plan.launcher } : {}), ...(p.branch ? { parent: p.parentSessionId, place: place ? 'tree' : 'slot' } : {}) });
  b.api.broadcast('session.created', { sessionId, name, workspaceKey: ws.key });
  b.broadcastSession(s, { cause: 'spawn' });
  const shellReady = await b.adapter.waitShellReady(hw.paneId);
  const st = await b.startHarness(s, { name });
  rt.term.launchPending = st.agent ? st.agent.launchPending : true;
  if (firstPrompt) b.queue.enqueue(sessionId, firstPrompt, { origin: { kind: 'human' } });
  b.log(`spawned ${name} ${kind} on ${machine} ${sessionId} pane=${hw.paneId} ws=${ws.key} shellReady=${shellReady}`);
  return { sessionId, name, kind, flavor: plan.flavor || null, machine, paneId: hw.paneId, termWorkspaceId: hw.workspaceId, workspaceKey: ws.key, workspaceRoot: ws.root, settingsPath: '', trust: { needsTrust: null, reason: 'remote' }, resumeArgv: null, argv: st.argv };
}

// 원격 세션의 띄울 값: 판의 env·PATH 앞 bin·안내 폴더(--add-dir 판 데이터 폴더)·상태 줄 명령·키를 넣지 않는다. 대체 화면 --settings와 모델·승인 인자는 그대로.
// 이어 가기(--conversation)는 다음 단위(원격 대화 기록을 읽지 않는다)
export function remoteHarnessLaunch(s) {
  const plan = s.harnessPlan || {};
  return harnessLaunch({ kind: s.kind, startWords: [], sessionId: s.sessionId, resume: false, harnessSessionId: null, model: plan.model || null, launcherArgs: plan.args || [], instructions: null, boardEnv: {}, binDir: null, filesDir: null, wrapper: null, forkFrom: null, statusLine: null });
}
