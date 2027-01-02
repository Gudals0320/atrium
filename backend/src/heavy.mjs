// heavy: 무거운 작업 차례(atrium heavy -- <명령>). 판은 이 PC 전체의 표만 쥐고, 명령은 부른 CLI 프로세스가 돌린다(heavy-run.mjs).
//   판이 죽어도 명령이 고아가 되지 않게 명령을 판이 띄우지 않는다. 워커 여럿(다른 저장소 head의 워커 포함)이 backend 전체 시험·app 시험·앱 빌드를
//   겹쳐 돌려 PC가 멈추듯 느려졌고 시간에 민감한 시험이 떨어졌다(2026-12-21 사람 "너 앱 빌드하다가 CPU 폭발하겠다").
// - 표: 줄 선 차례(FIFO). 동시에 도는 수는 판 설정 heavySlots(기본 2). 차례를 쥔 것(granted)이 slots보다 적으면 맨 앞을 올린다.
// - 풀림: CLI가 끝나며 leave, 숨(beat)이 leaseMs(기본 30초, ATRIUM_HEAVY_LEASE_MS) 없으면 lease, 부른 세션이 닫히면 closed,
//   CLI 프로세스(같은 PC의 pid)가 없으면 dead. 판이 다시 뜨면 표는 비고, 도는 CLI는 running으로 다시 들어온다(잠깐 slots를 넘을 수 있다).
// - 사람 터미널(atrium.mjs heavy)은 판 API heavy.op로, 판 세션은 /branch/heavy로 같은 표에 선다.
import crypto from 'node:crypto';

export const HEAVY_DEFAULT_SLOTS = 2;
export const HEAVY_LEASE_MS = 30000;
export const HEAVY_SWEEP_MS = 5000;
export const HEAVY_CMD_MAX = 80;
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const pidAlive = (pid) => { if (!Number.isInteger(pid) || pid <= 0) return true; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const envMs = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

export class HeavyTurns {
  // b: 백엔드(store, features.settings, bus, log). opts: leaseMs, sweepMs, alive(pid → bool), now
  constructor(b, { leaseMs = envMs(process.env.ATRIUM_HEAVY_LEASE_MS, HEAVY_LEASE_MS), sweepMs = HEAVY_SWEEP_MS, alive = pidAlive, now = () => Date.now(), slots = null } = {}) {
    this.b = b; this.leaseMs = leaseMs; this.sweepMs = sweepMs; this.alive = alive; this.now = now; this.fixedSlots = slots;
    this.list = []; // 차례 순서 그대로: { id, sessionId, name, cmd, cwd, pid, joinedAt, grantedAt, beatAt }
    this.timer = null;
    if (b && b.bus && typeof b.bus.on === 'function') b.bus.on('closed', (s) => { try { this.dropSession(s.sessionId); } catch {} });
  }
  start() { if (!this.timer && this.sweepMs > 0) { this.timer = setInterval(() => { try { this.sweep(); } catch {} }, this.sweepMs); if (this.timer.unref) this.timer.unref(); } return this; }
  stop() { clearInterval(this.timer); this.timer = null; }
  slots() {
    if (this.fixedSlots != null) return this.fixedSlots;
    try { const v = this.b.features.settings.get().heavySlots; return Number.isInteger(v) && v >= 1 ? v : HEAVY_DEFAULT_SLOTS; } catch { return HEAVY_DEFAULT_SLOTS; }
  }
  event(t, kind, data = {}) { try { this.b.store.addEvent(t.sessionId || null, kind, { id: t.id, name: t.name, cmd: t.cmd, ...data }); } catch {} }
  find(id) { return this.list.find((t) => t.id === id) || null; }
  // 차례를 올린다(빈자리만큼 맨 앞의 기다리는 것)
  grant() {
    const free = this.slots() - this.list.filter((t) => t.grantedAt).length;
    let n = 0;
    for (const t of this.list) {
      if (n >= free) break;
      if (t.grantedAt) continue;
      t.grantedAt = this.now(); n++;
      this.event(t, 'heavy_grant', { waitedMs: t.grantedAt - t.joinedAt });
    }
  }
  // 이 차례에서 본 표: granted, 기다리는 차례(1부터), 앞의 것들(도는 것 먼저)
  view(t) {
    const now = this.now();
    const waiting = this.list.filter((x) => !x.grantedAt);
    const ahead = t.grantedAt ? [] : [...this.list.filter((x) => x.grantedAt), ...waiting.slice(0, waiting.indexOf(t))];
    return { id: t.id, granted: !!t.grantedAt, position: t.grantedAt ? 0 : waiting.indexOf(t) + 1, slots: this.slots(), waitedMs: (t.grantedAt || now) - t.joinedAt,
      ahead: ahead.map((x) => ({ name: x.name, cmd: x.cmd, running: !!x.grantedAt, ms: now - (x.grantedAt || x.joinedAt) })), leaseMs: this.leaseMs };
  }
  join({ sessionId = null, name = null, cmd = '', cwd = null, pid = null, running = false } = {}) {
    const now = this.now();
    const t = { id: 'h' + crypto.randomBytes(4).toString('hex'), sessionId, name: clip(name || 'human', 40), cmd: clip(cmd, HEAVY_CMD_MAX), cwd: cwd ? String(cwd) : null, pid: Number.isInteger(pid) ? pid : null, joinedAt: now, grantedAt: running ? now : null, beatAt: now };
    this.list.push(t);
    this.event(t, 'heavy_join', { pid: t.pid, running: !!running, cwd: t.cwd });
    this.grant();
    return this.view(t);
  }
  beat(id) {
    const t = this.find(id);
    if (!t) return { id, gone: true };
    t.beatAt = this.now();
    this.grant();
    return this.view(t);
  }
  drop(t, why, data = {}) {
    const i = this.list.indexOf(t);
    if (i < 0) return false;
    this.list.splice(i, 1);
    this.event(t, 'heavy_leave', { why, ran: !!t.grantedAt, ms: t.grantedAt ? this.now() - t.grantedAt : 0, ...data });
    if (why !== 'done' && this.b && this.b.log) this.b.log(`heavy turn ${t.id} @${t.name} dropped (${why}): ${t.cmd}`);
    return true;
  }
  leave(id, { code = null, why = 'done' } = {}) {
    const t = this.find(id);
    if (!t) return { id, gone: true };
    const reason = why === 'timeout' ? 'timeout' : 'done';
    if (reason === 'timeout') this.drop(t, 'timeout');
    else this.drop(t, 'done', { code: Number.isInteger(code) ? code : null });
    this.grant();
    return { id, left: true };
  }
  dropSession(sessionId) {
    let n = 0;
    for (const t of [...this.list]) if (sessionId && t.sessionId === sessionId && this.drop(t, 'closed')) n++;
    if (n) this.grant();
    return n;
  }
  // 숨이 끊긴 것(lease)과 프로세스가 없는 것(dead)을 뺀다
  sweep() {
    const now = this.now();
    let n = 0;
    for (const t of [...this.list]) {
      if (t.pid && !this.alive(t.pid)) { if (this.drop(t, 'dead')) n++; continue; }
      if (now - t.beatAt > this.leaseMs && this.drop(t, 'lease')) n++;
    }
    if (n) this.grant();
    return n;
  }
  // 몸: { action: join|beat|leave, id, name, cmd, cwd, pid, running, code, why }. s: 부른 판 세션(사람 CLI는 null)
  op(s, body = {}) {
    const a = String(body.action || '');
    if (a === 'join') return this.join({ sessionId: s ? s.sessionId : null, name: s ? s.name : body.name || 'human', cmd: body.cmd, cwd: body.cwd, pid: Number(body.pid) || null, running: !!body.running });
    if (a === 'beat') return this.beat(String(body.id || ''));
    if (a === 'leave') return this.leave(String(body.id || ''), { code: body.code, why: body.why });
    if (a === 'list') return { slots: this.slots(), turns: this.list.map((t) => ({ name: t.name, cmd: t.cmd, running: !!t.grantedAt, ms: this.now() - (t.grantedAt || t.joinedAt) })) };
    throw Object.assign(new Error('heavy: action must be join, beat, leave or list'), { code: 'bad_request' });
  }
  verb(s, body) { return this.op(s, body); }
  handlers() { return { 'heavy.op': (p) => this.op(null, p || {}) }; }
}
