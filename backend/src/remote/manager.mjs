// P447: 원격 기계 관리. 판 설정의 기계 목록(판 기록 meta remoteMachines)을 쥐고, 기계마다 연결 시험 → 원격 hc 준비 → 통로 → 원격 어댑터를 단다.
// - 판이 뜨면 등록된 기계마다 다시 이어, 원격에서 돌던 세션을 다시 받는다(판이 다시 맞춘다: machine 이벤트 → resync)
// - 원격 hc 버전은 이 PC의 고정 버전과 같아야 한다. 다르면 돌던 세션을 끄지 않고 기계 행에 보이고, 올리기는 원격에 산 터미널이 없을 때만(또는 사람이 확인한 뒤)
// - 원격 hc는 판보다 오래 산다. 기계를 지울 때 끌지 묻고(세션이 없을 때만), 원격 폴더는 지우지 않는다
// - 판이 띄운 ssh(통로·명령)는 PID로 쥐고 판이 꺼질 때 끈다
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sshRun, probeLine, parseProbe, stopAllSsh } from './ssh.mjs';
import { Tunnel } from './tunnel.mjs';
import { RemoteHcAdapter } from './adapter.mjs';
import { fetchLinuxHc, installRemoteHc, startRemoteHc, stopRemoteHc, remoteLayout, remoteHcPin, HC_LINUX_PIN } from './hc-remote.mjs';
import { machineNameError, sshTargetError, normMachines, remoteDirOf, remoteDisplay, sshCaseHint, normPaths, parseMounts, matchShares } from './machines.mjs';
import { listShares, localHosts } from './shares.mjs'; // P454: 찾은 대응
// P453: 사용자 ssh 설정(읽기만). 없거나 못 읽으면 빈 글
export const readUserSshConfig = () => { try { return fs.readFileSync(path.join(os.homedir(), '.ssh', 'config'), 'utf8'); } catch { return ''; } };
import { normRepos } from './remote-wt.mjs'; // P450: 저장소 대응
import { HC_PIN } from '../hc/pin.mjs';
import { RevTunnel, pickRemotePort } from './front.mjs'; // P449: 원격 세션의 앞문과 원격 → 이 PC 통로
import { agyLookupLine, parseAgyLookup, pickAgyConversation, PS_LINE, parsePs, agyModelLine, AGY_ID_RE } from './remote-agy.mjs'; // P455: 원격 AGY 대화 ID·프로세스 표(읽기만). k14: 원격 대화 기록의 모델
import { remoteAgyModelScript, parseRemoteAgyModel } from '../agy-model.mjs'; // k14
import { NODE_LINUX_PIN, remoteNodePin, cliLayout, cliFiles, filesStamp, remoteCliState, installRemoteNode, writeRemoteFiles, writeRemotePort, writeRemoteToken, removeRemoteToken, agyStatusLineOf } from './cli-remote.mjs'; // P449: 원격 node·atrium

const META = 'remoteMachines';
const REPOS_META = 'remoteMachineRepos'; // P450: 기계마다 저장소 대응 { 기계: [{ local, clone, links }] }
const PATHS_META = 'remoteMachinePaths'; // P454: 기계마다 경로 대응 { 기계: [{ local, remote, ro }] }
const PORTS_META = 'remoteMachinePorts'; // P449: 기계마다 원격 → 이 PC 통로의 원격 포트(돌던 원격 세션이 아는 포트를 판이 다시 켜도 같게)
const WATCH_MS = 15000;
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`; // P455: sh 작은따옴표

export class RemoteMachines extends EventEmitter {
  // P449: cli = { bundle() → 올릴 코드 묶음, guides(기계) → { en, ko } 안내문, makeFront(기계) → RemoteFront }. 없으면 원격 atrium·앞문·-R 없이(P447 그대로)
  constructor({ store, router, session, dataDir, logDir = null, sessionsOn = () => [], enabled = () => true, log = () => {}, run = sshRun, fetchImpl, makeTunnel = (o) => new Tunnel(o), makeAdapter = (o) => new RemoteHcAdapter(o), cli = null, makeBackTunnel = (o) => new RevTunnel(o), nodePin = NODE_LINUX_PIN, readSshConfig = readUserSshConfig, shares = listShares, hosts = localHosts }) {
    super();
    this.readSshConfig = readSshConfig; // P453
    this.isOn = enabled; this.on_ = false; // P447: 개발자 스위치(설정 remoteMachines, 기본 끔). 꺼져 있으면 ssh를 하나도 띄우지 않는다
    this.store = store; this.router = router; this.session = session; this.dataDir = dataDir; this.logDir = logDir;
    this.sessionsOn = sessionsOn; this.log = log; this.run = run; this.fetchImpl = fetchImpl; this.makeTunnel = makeTunnel; this.makeAdapter = makeAdapter;
    this.cli = cli; this.makeBackTunnel = makeBackTunnel; this.nodePin = nodePin;
    this.shares = shares; this.hosts = hosts; // P454
    this.live = new Map(); // 이름 → { state, error, info, hcVersion, tunnel, adapter, busy, cli, front, back }
    this._gen = new Map(); // 기계 이름 → 세대 번호(지우기·스위치 끄기 뒤 묵은 connect를 걸러낸다)
    this._watch = null;
  }
  _bump(name) { const n = (this._gen.get(name) || 0) + 1; this._gen.set(name, n); return n; }
  list() { return normMachines(this.store.getMeta(META) || []); }
  _save(list) { this.store.setMeta(META, normMachines(list)); }
  get(name) { return this.list().find((m) => m.name === name) || null; }
  // P450: 저장소 대응(이 PC 저장소 ↔ 원격 클론 ↔ git 밖 데이터 링크). 판 기록 meta에 기계마다
  reposOf(name) { return normRepos((this.store.getMeta(REPOS_META) || {})[name] || []); }
  setRepos(name, repos) {
    if (!this.get(name)) throw Object.assign(new Error('machineUnknown'), { code: 'not_found', key: 'machineUnknown' });
    const all = { ...(this.store.getMeta(REPOS_META) || {}) };
    const next = normRepos(repos);
    if (next.length) all[name] = next; else delete all[name];
    this.store.setMeta(REPOS_META, all);
    this.emit('change', this.view());
    return next;
  }
  // P454: 경로 대응(이 PC 폴더 ↔ 원격 폴더, 읽기 전용 여부). 원격 하위의 기본 자리·새 세션 창 원격 세션의 상자·원격 atrium me의 부모 폴더가 본다
  pathsOf(name) { return normPaths((this.store.getMeta(PATHS_META) || {})[name] || []); }
  setPaths(name, paths) {
    if (!this.get(name)) throw Object.assign(new Error('machineUnknown'), { code: 'not_found', key: 'machineUnknown' });
    const all = { ...(this.store.getMeta(PATHS_META) || {}) };
    const next = normPaths(paths);
    if (next.length) all[name] = next; else delete all[name];
    this.store.setMeta(PATHS_META, all);
    this.emit('change', this.view());
    return next;
  }
  // 찾은 대응: 원격 /proc/mounts의 SMB 마운트(서버가 이 PC)와 이 PC 공유를 맞춘다. 더하지는 않는다(사람이 행마다 더한다)
  async findPaths(name) {
    this._needOn();
    const m = this.get(name);
    if (!m) throw Object.assign(new Error('machineUnknown'), { code: 'not_found', key: 'machineUnknown' });
    if (!this.router.machineConnected(name)) throw Object.assign(new Error('machineOffline'), { code: 'unreachable', key: 'machineOffline' });
    const [r, shares] = await Promise.all([this.run(m.target, 'cat /proc/mounts', { timeoutMs: 15000 }), this.shares()]);
    if (r.code !== 0) throw Object.assign(new Error(`read mounts failed: ${String(r.err || '').trim().slice(0, 200)}`), { code: 'unreachable', key: 'machineOffline' });
    const mounts = parseMounts(r.out);
    const have = this.pathsOf(name);
    const found = matchShares({ mounts, shares, hosts: this.hosts() }).map((f) => ({ ...f, added: have.some((p) => p.local.toLowerCase() === f.local.toLowerCase() && p.remote === f.remote) }));
    this.log(`machine ${name}: path find mounts=${mounts.length} shares=${shares.length} found=${found.length}`);
    return { found, mounts: mounts.length, shares: shares.length };
  }
  // 창·휴대폰이 보는 행. 대상(ssh 별칭)은 보이되 원격 env는 내보내지 않는다
  view() {
    if (!this.on_) return [];
    return this.list().map((m) => {
      const x = this.live.get(m.name) || {};
      const info = x.info || null;
      return {
        name: m.name, target: m.target, addedAt: m.addedAt, state: x.state || 'idle', error: x.error || null, hint: x.error ? x.hint || null : null, // P453: ssh 설정 Host 대소문자 안내
        info: info ? { os: info.os, arch: info.arch, cpus: info.cpus, cpu: info.cpu, agy: info.agy, home: info.home } : null,
        hcVersion: x.hcVersion || null, pinVersion: HC_PIN.version, versionMismatch: !!(x.hcVersion && x.hcVersion !== HC_PIN.version),
        tunnel: x.tunnel ? x.tunnel.view() : null, connected: this.router.machineConnected(m.name), sessions: this.sessionsOn(m.name).length,
        remoteDir: info && info.home ? remoteDisplay(m.name, remoteLayout(info.home, this.session).dir, info.home) : `${m.name}:~/${remoteDirOf(this.session)}`,
        // P449: 원격 atrium(node 버전·원격 포트), 앞문(이 PC 리스너), 원격 → 이 PC 통로(-R)
        cli: x.cli ? { state: x.cli.state, node: x.cli.node || null, port: x.cli.port || null, error: x.cli.error || null } : null,
        front: x.front ? x.front.view() : null, back: x.back ? x.back.view() : null,
        git: info ? !!info.git : null, repos: this.reposOf(m.name), // P450: 원격 git 있음, 저장소 대응
        paths: this.pathsOf(m.name), // P454: 경로 대응
      };
    });
  }
  stateOf(name) { if (!this.on_) return 'off'; const x = this.live.get(name); if (!x) return 'offline'; if (this.router.machineConnected(name)) return 'connected'; return x.state === 'connected' ? 'reconnecting' : x.state || 'offline'; }
  homeOf(name) { const x = this.live.get(name); return x && x.info ? x.info.home : null; }
  _set(name, patch) { const x = { ...(this.live.get(name) || {}), ...patch }; this.live.set(name, x); this.emit('change', this.view()); return x; }

  // 연결 시험(등록 전에도). 호스트 키·비밀번호를 물으면 ssh가 실패하고(BatchMode) failure로 돌려준다
  _needOn() { if (!this.on_) throw Object.assign(new Error('remote machines are off (Settings > Developer)'), { code: 'unavailable', key: 'machinesOff' }); }
  async test(target) { this._needOn(); return this._probe(target); }
  async _probe(target) {
    const te = sshTargetError(target);
    if (te) return { ok: false, failure: te };
    const r = await this.run(target, probeLine(remoteDirOf(this.session)), { timeoutMs: 20000 });
    if (r.code !== 0) {
      const failure = r.failure || 'failed';
      // P453: 로그인 실패·이름 못 찾음이면 ssh 설정의 Host가 대소문자만 다른지 본다(안내 한 줄, 대상은 바꾸지 않는다)
      const hint = failure === 'auth' || failure === 'resolve' ? sshCaseHint(target, this.readSshConfig()) : null;
      return { ok: false, failure, detail: (r.err || '').trim().split('\n').slice(-2).join(' ').slice(0, 300), ...(hint ? { hint } : {}) };
    }
    const p = parseProbe(r.out);
    const linux = p.os === 'Linux';
    return { ok: linux && !!remoteHcPin(p.arch), failure: !linux ? 'notLinux' : !remoteHcPin(p.arch) ? 'archUnsupported' : null, info: p };
  }
  async add({ name, target }) {
    this._needOn();
    const list = this.list();
    const ne = machineNameError(name, list.map((m) => m.name));
    if (ne) throw Object.assign(new Error(ne), { code: 'bad_request', key: ne });
    const te = sshTargetError(target);
    if (te) throw Object.assign(new Error(te), { code: 'bad_request', key: te });
    this._save([...list, { name, target, addedAt: Date.now() }]);
    this.connect(name).catch((e) => this.log(`machine ${name}: connect failed: ${e.code || ''} ${e.message}`));
    return this.view().find((m) => m.name === name);
  }
  // 기계를 판에서 뗀다. 판 세션이 있으면 거절한다. stopHc면 원격 hc도 끈다(원격에 산 터미널이 없을 때만). 원격 폴더는 지우지 않는다
  async remove(name, { stopHc = false } = {}) {
    if (!this.get(name)) throw Object.assign(new Error('machineUnknown'), { code: 'not_found', key: 'machineUnknown' });
    if (this.sessionsOn(name).length) throw Object.assign(new Error('machineHasSessions'), { code: 'conflict', key: 'machineHasSessions' });
    let stopped = null;
    if (stopHc) {
      const live = await this._liveTerminals(name);
      if (live > 0) throw Object.assign(new Error('machineBusy'), { code: 'conflict', key: 'machineBusy', live });
      const x = this.live.get(name);
      if (x && x.info) stopped = await stopRemoteHc({ target: this.get(name).target, home: x.info.home, session: this.session, run: this.run });
    }
    this._bump(name);
    this._detach(name);
    this._save(this.list().filter((m) => m.name !== name));
    { const all = { ...(this.store.getMeta(REPOS_META) || {}) }; if (all[name]) { delete all[name]; this.store.setMeta(REPOS_META, all); } } // P450
    { const all = { ...(this.store.getMeta(PATHS_META) || {}) }; if (all[name]) { delete all[name]; this.store.setMeta(PATHS_META, all); } } // P454
    this.live.delete(name);
    this.emit('change', this.view());
    return { removed: true, stopped, keptDir: true };
  }
  async _liveTerminals(name) {
    const a = this.router.remote(name);
    if (!a || !a.connected) return 0;
    try { return (await a.call('terminal.list', {}, 5000)).terminals.filter((t) => t.state === 'live').length; } catch { return 0; }
  }
  // 원격 hc를 고정 버전으로 올린다. 산 터미널이 있으면 confirm 없이는 거절(올리면 그 프로그램이 끝난다)
  async upgrade(name, { confirm = false } = {}) {
    this._needOn();
    const m = this.get(name);
    if (!m) throw Object.assign(new Error('machineUnknown'), { code: 'not_found', key: 'machineUnknown' });
    const live = await this._liveTerminals(name);
    if (live > 0 && !confirm) throw Object.assign(new Error('machineBusy'), { code: 'conflict', key: 'machineBusy', live });
    const x = this.live.get(name);
    if (!x || !x.info) throw Object.assign(new Error('machineOffline'), { code: 'unreachable', key: 'machineOffline' });
    this._bump(name);
    this._detach(name);
    this._set(name, { state: 'upgrading', error: null });
    await stopRemoteHc({ target: m.target, home: x.info.home, session: this.session, run: this.run });
    await this._install(m, x.info, { force: true });
    return this.connect(name);
  }
  async _install(m, info, { force = false, alive = () => this.on_ && !!this.get(m.name) } = {}) {
    const pin = remoteHcPin(info.arch);
    if (!pin) throw Object.assign(new Error('archUnsupported'), { code: 'bad_request', key: 'archUnsupported' });
    if (!force && info.hcVersion) return info.hcVersion;
    if (!alive()) return null;
    this._set(m.name, { state: 'installing' });
    const tarball = await fetchLinuxHc({ dataDir: this.dataDir, pin, fetchImpl: this.fetchImpl, log: this.log });
    if (!alive()) return null;
    await installRemoteHc({ target: m.target, home: info.home, session: this.session, tarball, pin, run: this.run });
    return pin.version;
  }
  // 하나 잇기: 시험 → (없으면) hc 올리기 → 코어 띄우기(떠 있으면 그대로) → 통로 → 어댑터
  async connect(name) {
    const m = this.get(name);
    if (!m || !this.on_) return null;
    const cur = this.live.get(name);
    if (cur && cur.busy) return cur.busy;
    const gen = this._gen.get(name) || 0;
    const alive = () => this.on_ && !!this.get(name) && (this._gen.get(name) || 0) === gen;
    const job = (async () => {
      this._set(name, { state: 'connecting', error: null, hint: null });
      const t = await this._probe(m.target);
      if (!alive()) return null;
      if (!t.info || t.failure) { this._set(name, { state: 'error', error: t.failure || 'failed', detail: t.detail || null, info: t.info || null, hint: t.hint || null }); return null; } // P453: hint
      const info = t.info;
      this._set(name, { info });
      try {
        const version = await this._install(m, info, { alive });
        if (!alive()) return null;
        this._set(name, { hcVersion: version });
        if (version !== HC_PIN.version) this.log(`machine ${name}: remote hc ${version} differs from pinned ${HC_PIN.version}; keeping it (upgrade from Settings)`);
        const st = await startRemoteHc({ target: m.target, home: info.home, session: this.session, run: this.run });
        if (!alive()) return null;
        if (this.cli && alive()) await this._ensureCli(m, info, alive).catch((e) => { if (!alive()) return; this._set(name, { cli: { state: 'error', error: e.key || e.code || 'failed', detail: String(e.message).slice(0, 300) } }); this.log(`machine ${name}: remote atrium not ready: ${e.message}`); }); // P449: 실패해도 hc 연결은 그대로
        if (!alive()) return null;
        this._attach(m, info, st.socket);
        if (!alive()) return null;
        this._set(name, { state: 'connected', error: null });
        return this.view().find((v) => v.name === name);
      } catch (e) { if (!alive()) return null; this._set(name, { state: 'error', error: e.key || e.code || 'failed', detail: String(e.message).slice(0, 300) }); return null; }
    })().finally(() => { const x = this.live.get(name); if (x && x.busy === job) x.busy = null; });
    this._set(name, { busy: job });
    return job;
  }
  _attach(m, info, socket) {
    if (!this.on_ || !this.get(m.name)) return; // 잇는 사이에 스위치를 껐거나 기계를 뗐다
    const x = this.live.get(m.name) || {};
    if (x.tunnel && x.adapter && x.tunnel.socket === socket) { x.tunnel.start(); this._openBack(m).catch((e) => this.log(`machine ${m.name}: front failed: ${e.message}`)); return; }
    this._detach(m.name);
    const endpoint = { host: '127.0.0.1', port: 0 };
    const tunnel = this.makeTunnel({ target: m.target, socket, endpoint, log: (s) => this.log(s) });
    const adapter = this.makeAdapter({ machine: m.name, session: this.session, endpoint, loginEnv: info.env || {}, agyPath: info.agy || null, logDir: this.logDir });
    let wasUp = false;
    tunnel.on('state', (v) => {
      const up = !!(v && v.state === 'up');
      this.emit('change', this.view());
      if (up !== wasUp) { wasUp = up; this.router.linkChanged(m.name, up); } // 끊기면 그 기계 세션을 끊김으로, 다시 서면 판을 다시 맞춘다(원격 세션을 다시 받는다)
    });
    this._set(m.name, { tunnel, adapter });
    this.router.addMachine(m.name, adapter, { link: () => tunnel.state === 'up' });
    tunnel.start();
    this._openBack(m).catch((e) => this.log(`machine ${m.name}: front failed: ${e.message}`)); // P449
  }
  _detach(name) {
    const x = this.live.get(name);
    if (!x) return;
    if (x.tunnel) x.tunnel.stop();
    if (x.back) x.back.stop(); // P449: 원격 → 이 PC 통로와 앞문도 닫는다
    if (x.front) x.front.close();
    this.router.removeMachine(name);
    this._set(name, { tunnel: null, adapter: null, front: null, back: null });
  }
  reconnect(name) { this._needOn(); const x = this.live.get(name); if (x && x.tunnel && x.tunnel.state !== 'stopped') { x.tunnel.kick(); return { kicked: true }; } this.connect(name); return { connecting: true }; }
  // 판이 뜰 때: 등록된 기계를 모두 잇는다(기다리지 않는다). 통로는 섰는데 원격 hc에 닿지 않으면(원격 재부팅 등) 코어를 다시 띄운다
  start() {
    if (!this.isOn()) return;
    this.on_ = true;
    for (const m of this.list()) this.connect(m.name).catch(() => {});
    this._watch = setInterval(() => this._check().catch(() => {}), WATCH_MS);
    if (this._watch.unref) this._watch.unref();
  }
  async _check() {
    for (const m of this.list()) {
      const x = this.live.get(m.name);
      if (!x || x.busy) continue;
      if (!x.tunnel) { if (x.state === 'error' && Date.now() - (x.retryAt || 0) > 60000) { this._set(m.name, { retryAt: Date.now() }); this.connect(m.name).catch(() => {}); } continue; }
      if (x.tunnel.state === 'up' && !this.router.machineConnected(m.name) && x.info && Date.now() - (x.startTry || 0) > 30000) {
        this._set(m.name, { startTry: Date.now() });
        startRemoteHc({ target: m.target, home: x.info.home, session: this.session, run: this.run }).then(() => this.log(`machine ${m.name}: remote hc started again`)).catch((e) => this.log(`machine ${m.name}: remote hc start failed ${e.message}`));
      }
    }
  }
  // 스위치: 켜면 등록된 기계를 다시 잇고(원격에서 돌던 세션을 다시 받는다), 끄면 통로와 판이 띄운 ssh만 닫는다(원격 hc·agy는 끄지 않는다. 그 노드는 끊김으로 보인다)
  setEnabled(on) {
    if (on && !this.on_) { this.start(); this.emit('change', this.view()); }
    else if (!on && this.on_) {
      this.on_ = false;
      for (const n of new Set([...this.live.keys(), ...this._gen.keys(), ...this.list().map((m) => m.name)])) this._bump(n);
      this.stop();
      for (const n of [...this.live.keys()]) { this._detach(n); this.live.delete(n); }
      this.emit('change', this.view());
    }
    return this.on_;
  }
  // 판이 꺼질 때: 통로와 판이 띄운 ssh만 끈다(원격 hc와 그 안의 agy는 산다)
  stop() {
    clearInterval(this._watch); this._watch = null;
    for (const [, x] of this.live) { if (x.tunnel) x.tunnel.stop(); if (x.back) x.back.stop(); if (x.front) x.front.close(); } // P449: 앞문·-R도
    return stopAllSsh();
  }

  // ---------- P449: 원격 atrium(node·코드·안내문·포트 파일), 앞문, 원격 → 이 PC 통로 ----------
  // 기계의 원격 포트(판 기록에 남겨 다시 켜도 같다). 없으면 고른다
  _remotePort(name) {
    const all = this.store.getMeta(PORTS_META) || {};
    const p = Number(all[name]);
    if (Number.isInteger(p) && p > 0) return p;
    const np = pickRemotePort();
    this.store.setMeta(PORTS_META, { ...all, [name]: np });
    return np;
  }
  // 원격 포트를 두 번 넘게 묶지 못했다: 새 포트를 정해 판 기록과 원격 port 파일을 고친다(돌던 원격 세션은 port 파일을 먼저 읽는다)
  async _newRemotePort(name, old) {
    const m = this.get(name); const x = this.live.get(name);
    if (!m || !x || !x.info) return null;
    let np = pickRemotePort(); while (np === old) np = pickRemotePort();
    await writeRemotePort({ target: m.target, home: x.info.home, session: this.session, port: np, run: this.run });
    this.store.setMeta(PORTS_META, { ...(this.store.getMeta(PORTS_META) || {}), [name]: np });
    this._set(name, { cli: { ...(x.cli || {}), port: np } });
    this.log(`machine ${name}: remote port ${old} busy, now ${np}`);
    return np;
  }
  // 원격에 node(고정 버전)·atrium 코드·안내문·포트 파일을 둔다. 같으면 다시 올리지 않는다
  async _ensureCli(m, info, alive = () => this.on_ && !!this.get(m.name)) {
    const pin = remoteNodePin(info.arch) ? this.nodePin : null;
    if (!pin) throw Object.assign(new Error('archUnsupported'), { code: 'bad_request', key: 'archUnsupported' });
    const base = { target: m.target, home: info.home, session: this.session, run: this.run };
    if (!alive()) return null;
    this._set(m.name, { cli: { state: 'installing', node: null, port: null, error: null } });
    const st = await remoteCliState(base);
    if (!alive()) return null;
    if (st.node !== pin.version) {
      const tarball = await fetchLinuxHc({ dataDir: this.dataDir, pin, fetchImpl: this.fetchImpl, log: this.log });
      if (!alive()) return null;
      await installRemoteNode({ ...base, tarball, pin });
      if (!alive()) return null;
    }
    const files = cliFiles({ bundle: this.cli.bundle(), guides: this.cli.guides(m.name) });
    const stamp = filesStamp(files);
    if (st.stamp !== stamp) {
      await writeRemoteFiles({ ...base, files, stamp });
      if (!alive()) return null;
    }
    const port = this._remotePort(m.name);
    await writeRemotePort({ ...base, port });
    if (!alive()) return null;
    this._set(m.name, { cli: { state: 'ready', node: pin.version, stamp, port, error: null } });
    return port;
  }
  // 앞문(이 PC 리스너)과 원격 → 이 PC 통로(-R)를 연다. 원격 atrium이 준비됐고 스위치가 켜져 있을 때만
  async _openBack(m) {
    const x = this.live.get(m.name);
    if (!this.cli || !this.on_ || !this.get(m.name) || !x || !x.cli || x.cli.state !== 'ready') return;
    if (x.front && x.back) { x.back.start(); return; }
    if (x.back) x.back.stop();
    if (x.front) x.front.close();
    const front = this.cli.makeFront(m.name);
    const port = await front.listen();
    const now = this.live.get(m.name);
    if (!this.on_ || !this.get(m.name) || !now || !now.tunnel || !now.cli || now.cli.state !== 'ready') { front.close(); return; } // 여는 사이에 스위치를 껐거나 기계를 뗐다
    const back = this.makeBackTunnel({ target: m.target, remotePort: now.cli.port, localPort: port, pickPort: (old) => this._newRemotePort(m.name, old), log: (s) => this.log(s) });
    back.on('state', () => this.emit('change', this.view()));
    this._set(m.name, { front, back });
    back.start();
  }
  // 원격 세션을 띄울 때 쓸 자리 | null(원격 atrium이 준비되지 않았다: 그 세션은 P447처럼 판 명령 없이 뜬다)
  launchCtx(name) {
    const x = this.live.get(name);
    if (!this.on_ || !this.cli || !x || !x.info || !x.cli || x.cli.state !== 'ready') return null;
    return { layout: cliLayout(x.info.home, this.session), port: x.cli.port, home: x.info.home, agyStatusLine: agyStatusLineOf(x.info.agySettings) }; // k11: 원격 사용자 상태 줄(연결 때 읽은 것)
  }
  async writeToken(name, sessionId, token) {
    const m = this.get(name); const x = this.live.get(name);
    if (!m || !x || !x.info) throw Object.assign(new Error('machineOffline'), { code: 'unreachable', key: 'machineOffline' });
    return writeRemoteToken({ target: m.target, home: x.info.home, session: this.session, sessionId, token, run: this.run });
  }
  // ---------- P455: 원격 세션 잠재우기·깨우기 ----------
  // 그 기계에 지금 닿는가(스위치 켜짐 + 통로·원격 hc). 끊김·꺼짐이면 원격 세션은 잠재우지도 깨우지도 않는다
  reachable(name) { return !!(this.on_ && this.get(name) && this.router.machineConnected(name)); }
  // 원격 AGY 대화 ID(P192 규칙, ssh 한 번). 못 찾으면 null, 닿지 않거나 실패하면 throw
  async agyConversation(name, { cwd, since = 0, exclude = [] } = {}) {
    const m = this.get(name);
    if (!this.on_ || !m) throw Object.assign(new Error('machineOffline'), { code: 'unreachable', key: 'machineOffline' });
    const r = await this.run(m.target, `sh -c ${shq(agyLookupLine({ cwd, since }))}`, { timeoutMs: 20000 });
    if (r.code !== 0) throw Object.assign(new Error(`agy lookup failed: ${(r.err || '').trim().slice(-200)}`), { code: r.failure || 'failed' });
    return pickAgyConversation(parseAgyLookup(r.out), { cwd, since, exclude });
  }
  // k14: 원격 AGY 대화 기록(conversations/<ID>.db)의 마지막 모델. 원격 판 폴더의 node(24, node:sqlite)로 읽기 전용 스크립트를 stdin에서 돌린다(ssh 한 번)
  //   → { model, effort, at } | null(모델 없음). 닿지 않거나 원격 node가 없거나 실패하면 throw
  async agyModel(name, id) {
    const m = this.get(name); const ctx = this.launchCtx(name);
    if (!this.on_ || !m) throw Object.assign(new Error('machineOffline'), { code: 'unreachable', key: 'machineOffline' });
    if (!ctx) throw Object.assign(new Error('remote atrium not ready'), { code: 'not_ready' });
    if (!AGY_ID_RE.test(String(id || ''))) throw Object.assign(new Error('bad conversation id'), { code: 'bad_id' });
    const r = await this.run(m.target, agyModelLine(ctx.layout.node, id), { timeoutMs: 20000, input: remoteAgyModelScript() });
    if (r.code !== 0) throw Object.assign(new Error(`agy model read failed: ${(r.err || '').trim().slice(-200)}`), { code: r.failure || 'failed' });
    return parseRemoteAgyModel(r.out);
  }
  // 원격 프로세스 표(ssh 한 번) → { procs: Map } | null(읽지 못함)
  async processTable(name) {
    const m = this.get(name);
    if (!this.on_ || !m) return null;
    const r = await this.run(m.target, PS_LINE, { timeoutMs: 15000 });
    if (r.code !== 0) return null;
    const procs = parsePs(r.out);
    return procs ? { procs } : null;
  }
  async removeToken(name, sessionId) {
    const m = this.get(name); const x = this.live.get(name);
    if (!this.on_ || !m || !x || !x.info) return false;
    return removeRemoteToken({ target: m.target, home: x.info.home, session: this.session, sessionId, run: this.run }).catch(() => false);
  }
}
export { HC_LINUX_PIN };
