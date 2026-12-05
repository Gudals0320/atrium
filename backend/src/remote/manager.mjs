// P447: 원격 기계 관리. 판 설정의 기계 목록(판 기록 meta remoteMachines)을 쥐고, 기계마다 연결 시험 → 원격 hc 준비 → 통로 → 원격 어댑터를 단다.
// - 판이 뜨면 등록된 기계마다 다시 이어, 원격에서 돌던 세션을 다시 받는다(판이 다시 맞춘다: machine 이벤트 → resync)
// - 원격 hc 버전은 이 PC의 고정 버전과 같아야 한다. 다르면 돌던 세션을 끄지 않고 기계 행에 보이고, 올리기는 원격에 산 터미널이 없을 때만(또는 사람이 확인한 뒤)
// - 원격 hc는 판보다 오래 산다. 기계를 지울 때 끌지 묻고(세션이 없을 때만), 원격 폴더는 지우지 않는다
// - 판이 띄운 ssh(통로·명령)는 PID로 쥐고 판이 꺼질 때 끈다
import { EventEmitter } from 'node:events';
import { sshRun, probeLine, parseProbe, stopAllSsh } from './ssh.mjs';
import { Tunnel } from './tunnel.mjs';
import { RemoteHcAdapter } from './adapter.mjs';
import { fetchLinuxHc, installRemoteHc, startRemoteHc, stopRemoteHc, remoteLayout, remoteHcPin, HC_LINUX_PIN } from './hc-remote.mjs';
import { machineNameError, sshTargetError, normMachines, remoteDirOf, remoteDisplay } from './machines.mjs';
import { HC_PIN } from '../hc/pin.mjs';

const META = 'remoteMachines';
const WATCH_MS = 15000;

export class RemoteMachines extends EventEmitter {
  constructor({ store, router, session, dataDir, logDir = null, sessionsOn = () => [], enabled = () => true, log = () => {}, run = sshRun, fetchImpl, makeTunnel = (o) => new Tunnel(o), makeAdapter = (o) => new RemoteHcAdapter(o) }) {
    super();
    this.isOn = enabled; this.on_ = false; // P447: 개발자 스위치(설정 remoteMachines, 기본 끔). 꺼져 있으면 ssh를 하나도 띄우지 않는다
    this.store = store; this.router = router; this.session = session; this.dataDir = dataDir; this.logDir = logDir;
    this.sessionsOn = sessionsOn; this.log = log; this.run = run; this.fetchImpl = fetchImpl; this.makeTunnel = makeTunnel; this.makeAdapter = makeAdapter;
    this.live = new Map(); // 이름 → { state, error, info, hcVersion, tunnel, adapter, busy }
    this._watch = null;
  }
  list() { return normMachines(this.store.getMeta(META) || []); }
  _save(list) { this.store.setMeta(META, normMachines(list)); }
  get(name) { return this.list().find((m) => m.name === name) || null; }
  // 창·휴대폰이 보는 행. 대상(ssh 별칭)은 보이되 원격 env는 내보내지 않는다
  view() {
    if (!this.on_) return [];
    return this.list().map((m) => {
      const x = this.live.get(m.name) || {};
      const info = x.info || null;
      return {
        name: m.name, target: m.target, addedAt: m.addedAt, state: x.state || 'idle', error: x.error || null,
        info: info ? { os: info.os, arch: info.arch, cpus: info.cpus, cpu: info.cpu, agy: info.agy, home: info.home } : null,
        hcVersion: x.hcVersion || null, pinVersion: HC_PIN.version, versionMismatch: !!(x.hcVersion && x.hcVersion !== HC_PIN.version),
        tunnel: x.tunnel ? x.tunnel.view() : null, connected: this.router.machineConnected(m.name), sessions: this.sessionsOn(m.name).length,
        remoteDir: info && info.home ? remoteDisplay(m.name, remoteLayout(info.home, this.session).dir, info.home) : `${m.name}:~/${remoteDirOf(this.session)}`,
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
    if (r.code !== 0) return { ok: false, failure: r.failure || 'failed', detail: (r.err || '').trim().split('\n').slice(-2).join(' ').slice(0, 300) };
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
    this._detach(name);
    this._save(this.list().filter((m) => m.name !== name));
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
    this._detach(name);
    this._set(name, { state: 'upgrading', error: null });
    await stopRemoteHc({ target: m.target, home: x.info.home, session: this.session, run: this.run });
    await this._install(m, x.info, { force: true });
    return this.connect(name);
  }
  async _install(m, info, { force = false } = {}) {
    const pin = remoteHcPin(info.arch);
    if (!pin) throw Object.assign(new Error('archUnsupported'), { code: 'bad_request', key: 'archUnsupported' });
    if (!force && info.hcVersion) return info.hcVersion;
    this._set(m.name, { state: 'installing' });
    const tarball = await fetchLinuxHc({ dataDir: this.dataDir, pin, fetchImpl: this.fetchImpl, log: this.log });
    await installRemoteHc({ target: m.target, home: info.home, session: this.session, tarball, pin, run: this.run });
    return pin.version;
  }
  // 하나 잇기: 시험 → (없으면) hc 올리기 → 코어 띄우기(떠 있으면 그대로) → 통로 → 어댑터
  async connect(name) {
    const m = this.get(name);
    if (!m) return null;
    const cur = this.live.get(name);
    if (cur && cur.busy) return cur.busy;
    const job = (async () => {
      this._set(name, { state: 'connecting', error: null });
      const t = await this._probe(m.target);
      if (!t.info || t.failure) { this._set(name, { state: 'error', error: t.failure || 'failed', detail: t.detail || null, info: t.info || null }); return null; }
      const info = t.info;
      this._set(name, { info });
      try {
        const version = await this._install(m, info);
        this._set(name, { hcVersion: version });
        if (version !== HC_PIN.version) this.log(`machine ${name}: remote hc ${version} differs from pinned ${HC_PIN.version}; keeping it (upgrade from Settings)`);
        const st = await startRemoteHc({ target: m.target, home: info.home, session: this.session, run: this.run });
        this._attach(m, info, st.socket);
        if (!this.on_) return null;
        this._set(name, { state: 'connected', error: null });
        return this.view().find((v) => v.name === name);
      } catch (e) { this._set(name, { state: 'error', error: e.key || e.code || 'failed', detail: String(e.message).slice(0, 300) }); return null; }
    })().finally(() => { const x = this.live.get(name); if (x) x.busy = null; });
    this._set(name, { busy: job });
    return job;
  }
  _attach(m, info, socket) {
    if (!this.on_) return; // 잇는 사이에 스위치를 껐다
    const x = this.live.get(m.name) || {};
    if (x.tunnel && x.adapter && x.tunnel.socket === socket) { x.tunnel.start(); return; }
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
  }
  _detach(name) {
    const x = this.live.get(name);
    if (!x) return;
    if (x.tunnel) x.tunnel.stop();
    this.router.removeMachine(name);
    this._set(name, { tunnel: null, adapter: null });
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
    else if (!on && this.on_) { this.stop(); for (const n of [...this.live.keys()]) { this._detach(n); this.live.delete(n); } this.on_ = false; this.emit('change', this.view()); }
    return this.on_;
  }
  // 판이 꺼질 때: 통로와 판이 띄운 ssh만 끈다(원격 hc와 그 안의 agy는 산다)
  stop() {
    clearInterval(this._watch); this._watch = null;
    for (const [, x] of this.live) if (x.tunnel) x.tunnel.stop();
    return stopAllSsh();
  }
}
export { HC_LINUX_PIN };
