// P447: 판 터미널 어댑터 앞의 기계 라우터. 이 PC 어댑터(hc, 옛 판이면 옮기기 라우터)를 그대로 두고 원격 기계 어댑터를 곁에 단다.
// - 원격 패널 ID는 `<기계>/<원격 주소>`(`box/t7`), 작업 공간은 `<기계>/hw-…`. 이 PC 것은 /가 없어 그대로 지나간다(기계가 없으면 이 라우터는 아무것도 바꾸지 않는다)
// - 원격 어댑터가 내는 이벤트·결과의 ID에 기계 이름을 붙이고, 판이 부르는 ID에서 뗀다
// - 원격 기계의 끊김은 판의 터미널 끊김(disconnected, 모든 세션을 끊긴 턴으로)이 아니다. machine 이벤트로 알리고, 다시 붙으면 판이 다시 맞춘다
// - 모르는 속성·메서드는 이 PC 어댑터로 넘긴다(Proxy)
import { EventEmitter } from 'node:events';
import { splitRemote, remotePaneId } from './machines.mjs';

const ID_KEYS = new Set(['paneId', 'workspaceId', 'previousPaneId', 'replacedPane']);
// 원격 결과·이벤트의 ID에 기계 이름을 붙인다(깊이 3까지, 꼴은 그대로)
export function tagIds(machine, v, depth = 0) {
  if (!v || typeof v !== 'object' || depth > 3) return v;
  if (Array.isArray(v)) return v.map((x) => tagIds(machine, x, depth + 1));
  if (Buffer.isBuffer(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'raw') { out[k] = x; continue; }
    out[k] = ID_KEYS.has(k) && typeof x === 'string' && x && !splitRemote(x) ? remotePaneId(machine, x) : tagIds(machine, x, depth + 1);
  }
  return out;
}

const PANE_METHODS = ['getPane', 'processInfo', 'readScreen', 'paneKeys', 'sendText', 'closePane', 'waitShellReady', 'paneLayout', 'watchShellTui', 'runsAgent'];
const TARGET_METHODS = ['prompt', 'pastePrompt', 'sendKeys', 'renameAgent'];

export class MachineRouter extends EventEmitter {
  constructor(local) {
    super();
    this.local = local;
    this.remotes = new Map(); // 기계 이름 → { adapter, wires, connected }
    this._started = null;
    this._resolve = null;
    this._wireLocal();
    return new Proxy(this, {
      get(t, p) { if (p in t) return t[p]; const v = t.local[p]; return typeof v === 'function' ? v.bind(t.local) : v; },
      set(t, p, v) { if (p in t || p === 'resolveTarget') t[p] = v; else t.local[p] = v; return true; },
      has(t, p) { return p in t || p in t.local; },
    });
  }
  _wireLocal() { for (const k of ['event', 'connected', 'disconnected', 'log', 'hc', 'upgraded']) this.local.on(k, (...a) => this.emit(k, ...a)); }
  // 판이 준다(이름·주소 → 패널 ID). 이 PC 라우터(옛 판 옮기기)도 쓰도록 넘긴다
  get resolveTarget() { return this._resolve; }
  set resolveTarget(fn) { this._resolve = fn; try { this.local.resolveTarget = fn; } catch {} }
  get backend() { return this.local.backend; }
  get connected() { return this.local.connected; }

  // ---------- 기계 ----------
  machines() { return [...this.remotes.keys()]; }
  remote(name) { const r = this.remotes.get(name); return r ? r.adapter : null; }
  machineConnected(name) { const r = this.remotes.get(name); return !!(r && r.adapter.connected && (!r.link || r.link())); }
  // link: 통로(ssh -L)가 섰나. hc 연결은 요청마다 다시 열어 통로가 끊겨도 adapter.connected가 한동안 남으므로 통로 상태도 본다
  addMachine(name, adapter, { link = null } = {}) {
    if (this.remotes.has(name)) this.removeMachine(name);
    const r = { adapter, wires: {}, link };
    r.wires.event = (e) => this.emit('event', tagIds(name, e));
    r.wires.hc = (e) => this.emit('hc', tagIds(name, e));
    r.wires.log = (m) => this.emit('log', `[${name}] ${m}`);
    r.wires.connected = () => this.emit('machine', { name, connected: true });
    r.wires.disconnected = () => this.emit('machine', { name, connected: false });
    for (const [k, fn] of Object.entries(r.wires)) adapter.on(k, fn);
    this.remotes.set(name, r);
    if (this._started) adapter.startEvents();
    return adapter;
  }
  removeMachine(name) {
    const r = this.remotes.get(name);
    if (!r) return false;
    for (const [k, fn] of Object.entries(r.wires)) r.adapter.off(k, fn);
    try { r.adapter.stopEvents(); } catch {}
    this.remotes.delete(name);
    return true;
  }
  // 패널이 원격 기계의 것인데 그 기계에 지금 닿지 않는다(판이 다시 맞출 때 "패널 없음"으로 닫지 않는다)
  paneOffline(paneId) { const r = splitRemote(paneId); if (!r) return false; return !this.machineConnected(r.machine) || !!(this._snapFail && this._snapFail.has(r.machine)); } // P455: 마지막 snapshot을 읽지 못한 기계의 패널도(없는 패널로 보고 다시 열지 않게)
  // 통로가 바뀐 때 매니저가 알린다(끊김: 그 기계 세션을 끊김으로, 다시 섬: 판을 다시 맞춘다)
  linkChanged(name, up) { if (this.remotes.has(name)) this.emit('machine', { name, connected: !!up && this.machineConnected(name) }); }
  machineOfPane(paneId) { const r = splitRemote(paneId); return r ? r.machine : null; }
  _by(id) {
    const r = splitRemote(id);
    if (!r) return { a: this.local, id, m: null };
    const m = this.remotes.get(r.machine);
    if (!m) { const e = new Error(`remote machine ${r.machine} is not attached`); e.code = 'unreachable'; throw e; }
    return { a: m.adapter, id: r.id, m: r.machine };
  }
  _out(m, v) { return m ? tagIds(m, v) : v; }

  // ---------- 모두에 가는 것 ----------
  startEvents(getPanes) { this._started = true; this.local.startEvents(getPanes ? () => getPanes().filter((p) => !splitRemote(p)) : undefined); for (const r of this.remotes.values()) r.adapter.startEvents(); }
  stopEvents() { this._started = false; this.local.stopEvents(); for (const r of this.remotes.values()) r.adapter.stopEvents(); }
  async refreshSubscription() { await this.local.refreshSubscription(); }
  async snapshot() {
    const mine = await this.local.snapshot();
    const parts = [], failed = new Set();
    for (const [name, r] of this.remotes) if (this.machineConnected(name)) parts.push(tagIds(name, await r.adapter.snapshot().catch(() => { failed.add(name); return { workspaces: [], panes: [] }; })));
    this._snapFail = failed;
    if (!parts.length) return mine; // 이은 기계가 없으면 이 PC 답 그대로(모양까지)
    const out = { ...mine };
    for (const k of ['workspaces', 'panes']) if (mine[k] || parts.some((p) => p[k] && p[k].length)) out[k] = [...(mine[k] || []), ...parts.flatMap((p) => p[k] || [])];
    return out;
  }
  async listAgents() {
    const out = [...(await this.local.listAgents())];
    for (const [name, r] of this.remotes) if (this.machineConnected(name)) out.push(...tagIds(name, await r.adapter.listAgents().catch(() => [])));
    return out;
  }

  // ---------- 패널·작업 공간으로 가르는 것 ----------
  async createWorkspace(o = {}) {
    const { machine, ...rest } = o;
    if (!machine) return this.local.createWorkspace(rest);
    const m = this.remotes.get(machine);
    if (!m) throw Object.assign(new Error(`remote machine ${machine} is not attached`), { code: 'unreachable' });
    return tagIds(machine, await m.adapter.createWorkspace(rest));
  }
  async startAgent(o) { const { a, id, m } = this._by(o.paneId); return this._out(m, await a.startAgent({ ...o, paneId: id })); }
  async typeAgent(o) { const { a, id, m } = this._by(o.paneId); return this._out(m, await a.typeAgent({ ...o, paneId: id })); }
  async follow(paneId) { const { a, id, m } = this._by(paneId); const r = a.follow ? await a.follow(id) : id; return m ? remotePaneId(m, r) : r; }
  openController(paneId, cols, rows) {
    const { a, id, m } = this._by(paneId);
    const c = a.openController(id, cols, rows);
    if (m) { // 화면 스트림의 paneId·이벤트는 판의 ID로
      c.paneId = paneId;
      const emit = c.emit.bind(c);
      c.emit = (ev, x, ...rest) => emit(ev, x && typeof x === 'object' && !Buffer.isBuffer(x) ? tagIds(m, x) : x, ...rest);
    }
    return c;
  }
  async workspacePanes(ws) { const { a, id, m } = this._by(ws); return this._out(m, await a.workspacePanes(id)); }
  async closeWorkspace(ws) { const { a, id } = this._by(ws); return a.closeWorkspace(id); }
  async getAgent(target) { const { a, id, m } = this._target(target); return this._out(m, await a.getAgent(id)); }
  _target(target) {
    const s = String(target || '');
    if (splitRemote(s)) return this._by(s);
    const pane = this._resolve ? this._resolve(s) : null;
    const r = pane && splitRemote(pane);
    if (r) { const m = this.remotes.get(r.machine); if (m) return { a: m.adapter, id: s, m: r.machine }; }
    return { a: this.local, id: s, m: null };
  }
}
// 비동기 메서드는 기계를 못 찾아도 거절된 약속으로(부르는 쪽의 .catch가 받는다). runsAgent는 false
const SYNC_METHODS = new Set(['watchShellTui', 'runsAgent']);
for (const name of PANE_METHODS) MachineRouter.prototype[name] = function (paneId, ...args) { let by; try { by = this._by(paneId); } catch (e) { if (name === 'runsAgent') return false; if (SYNC_METHODS.has(name)) throw e; return Promise.reject(e); } const { a, id, m } = by; const v = a[name](id, ...args); return v && typeof v.then === 'function' ? v.then((x) => this._out(m, x)) : this._out(m, v); };
for (const name of TARGET_METHODS) MachineRouter.prototype[name] = function (target, ...args) { let by; try { by = this._target(target); } catch (e) { return Promise.reject(e); } const { a, id, m } = by; const v = a[name](id, ...args); return v && typeof v.then === 'function' ? v.then((x) => this._out(m, x)) : v; };
