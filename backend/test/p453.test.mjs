// P453: 원격 워커 찾기(atrium child --machine 안내). help 계약·긴 사용법에 --machine, 스위치가 꺼지면 atrium me·models에 원격 칸이 없다,
//   child --machine 오류는 부른 세션(판) 언어로 고칠 곳을 알린다, 스킬·하네스 안내문 한 줄(check:skill 상한은 text-limits.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch, boardSkill } from '../src/branch.mjs';
import { contractJson, shortHelp, CONTRACT_VERSION } from '../src/cli-contract.mjs';
import { TEXTS as HELP_TEXTS } from '../src/texts/child-help.mjs';
import { TEXTS as CHILD_TEXTS } from '../src/texts/child.mjs';
import { harnessPrompt } from '../src/harness.mjs';
import { boardSystemPrompt } from '../src/launch.mjs';
import { sshHostAliases, sshCaseHint } from '../src/remote/machines.mjs';
import { RemoteMachines } from '../src/remote/manager.mjs';
import { machineHandlers } from '../src/remote/board.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const posix = (p) => p.split(path.sep).join('/');

function repo() {
  const dir = tmp('mtask-p453repo-');
  const G = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
  G('init', '-q'); G('config', 'user.name', 'Repo Person'); G('config', 'user.email', 'repo@example.invalid');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n'); G('add', '.'); G('commit', '-q', '-m', 'init');
  return dir;
}

// machines: null(원격 기능 없음) | { on, list: [{ name, connected, state }] }
async function board({ on = true, list = [{ name: 'box', connected: true }] } = {}) {
  const dir = repo();
  const store = new Store(path.join(tmp('mtask-p453db-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const home = '/home/u'; // 원격 홈(posix)
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p453test', port: 0, dataDir: tmp('mtask-p453data-'), sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const byName = (n) => list.find((m) => m.name === n) || null;
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '', machineConnected: (n) => !!(byName(n) && byName(n).connected) },
    machines: { on_: on, session: cfg.terminalSession, list: () => list.map((m) => ({ name: m.name, target: m.name, addedAt: 1 })), get: (n) => (byName(n) ? { name: n, target: n } : null), stateOf: (n) => (!on ? 'off' : byName(n) && byName(n).connected ? 'connected' : (byName(n) && byName(n).state) || 'offline'), homeOf: () => home, reposOf: () => [] },
    hooked: () => true,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: null, error: null }; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: false, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession() {},
    async spawn(p) {
      b.spawned.push(p);
      const s = add(p.name, { kind: p.kind || 'agy', parentSessionId: p.parentSessionId || null, cwd: p.cwd, machine: p.machine || null, workspaceKey: p.machine ? `${p.machine}:${p.cwd}` : ws.key });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    closeSession(s) { b.sessions.delete(s.sessionId); },
  };
  b.queue = new DeliveryQueue({ store, cfg, view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: true }; }, send: async () => {} });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20 });
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, kind, workspaceKey: ws.key, rt: { hooked: true, term: { status: 'idle' }, agent: {} }, createdAt: Date.now(), closedAt: null, permissionMode: 'manual', ...extra };
    b.sessions.set(s.sessionId, s);
    store.insertSession({ ...s, paneId: 'p-' + name, agentName: name, settingsPath: '', hookToken: '', runtime: s.rt, origin: 'board' });
    return s;
  };
  return { b, dir, add };
}

test('P453 불변식: help 계약(--json·짧은 help·긴 사용법)의 child 인자에 --machine이 두 언어 모두 있다(계약 버전은 더하기만이라 17)', () => {
  assert.equal(CONTRACT_VERSION, 20); // 모델 이름을 정확히 받아 20. 병합 봇을 걷어 19.
  for (const lang of ['ko', 'en']) {
    const child = contractJson(null, lang).verbs.find((v) => v.name === 'child');
    assert.ok(child.args.some((a) => a.startsWith('[--machine ')), lang + ' args');
    assert.match(child.does, /--machine/, lang + ' does');
    assert.match(child.does, /agy/i, lang + ' does: AGY만');
    assert.match(shortHelp(null, lang), /--machine/, lang + ' short help');
    const long = String(HELP_TEXTS[lang].help(new Proxy({}, { get: () => 1 })));
    assert.match(long, /atrium child [^\n]*\[--machine /, lang + ' 긴 사용법 한 줄');
    assert.match(long, /^\s+--machine <[^>]+>/m, lang + ' 긴 사용법 설명 줄');
  }
});

test('P453 불변식: 스위치가 꺼져 있으면 atrium me·models 응답에 원격 칸이 없다(기계가 등록되어 있어도)', async () => {
  const { b, add } = await board({ on: false });
  const lead = add('lead');
  const me = b.branch.me(lead);
  assert.equal('machines' in me, false);
  const models = await b.branch.listModels(lead);
  assert.equal('machines' in models, false);
});

test('P453: 스위치가 켜지면 atrium me에 등록 기계와 상태(연결됨·잇는 중·끊김), 원격 기계 세션에는 없다', async () => {
  const { b, add } = await board({ list: [{ name: 'box', connected: true }, { name: 'nas', connected: false, state: 'reconnecting' }, { name: 'old', connected: false, state: 'error' }] });
  const lead = add('lead');
  assert.deepEqual(b.branch.me(lead).machines, [{ name: 'box', state: 'connected' }, { name: 'nas', state: 'connecting' }, { name: 'old', state: 'offline' }]);
  assert.deepEqual((await b.branch.listModels(lead)).machines.map((m) => m.name), ['box', 'nas', 'old']);
  const remote = add('rw', { kind: 'agy', paneId: 'box/t1', workspaceKey: 'box:/home/u/x', machine: 'box' });
  assert.equal('machines' in b.branch.me(remote), false, '원격 기계 세션은 child가 없다');
  const none = await board({ list: [] });
  assert.deepEqual(none.b.branch.me(none.add('lead')).machines, [], '켜졌지만 등록된 기계가 없으면 빈 목록(글은 "등록된 것 없음")');
});

test('P453: me·models 글(두 언어). 원격 기계 줄은 띄우는 명령과 AGY만을 적는다', () => {
  for (const lang of ['ko', 'en']) {
    const T = CHILD_TEXTS[lang];
    const line = T.meMachines({ list: 'box(x)' });
    assert.match(line, /atrium child <[^>]+> --machine <[^>]+>/, lang);
    assert.match(line, /AGY/, lang);
    assert.ok(T.meMachinesNone && T.mMachines({ list: 'box' }).includes('--machine box') === false, lang);
    for (const k of ['connected', 'connecting', 'offline']) assert.ok(T['machineState.' + k], lang + ' ' + k);
  }
  const src = fs.readFileSync(path.join(HERE, '..', 'bin', 'atrium-child.mjs'), 'utf8');
  assert.match(src, /if \(x\.machines\) say\(/, 'me: machines 칸이 있을 때만 원격 줄');
  assert.match(src, /if \(x\.machines && x\.machines\.length\)/, 'models: 기계가 있을 때만 한 줄');
});

const reject = async (b, parent, body) => { try { await b.branch.spawnChild(parent, { name: 'rw', wait: false, ...body }); } catch (e) { return e; } assert.fail('거절해야 한다'); };

test('P453 불변식: child --machine 오류는 부른 세션 언어로 고칠 곳을 알린다(꺼짐·모르는 기계·끊김·--head·--cwd)', async () => {
  for (const lang of ['ko', 'en']) {
    const off = await board({ on: false });
    let e = await reject(off.b, off.add('lead', { lang }), { machine: 'box' });
    assert.equal(e.code, 'unavailable');
    if (lang === 'ko') assert.equal(e.message, '원격이 꺼져 있어 --machine을 쓸 수 없습니다. 사람에게 설정 › 개발자 › 원격을 켜고 설정 › 원격에 기계를 등록해 달라고 하세요.');
    else assert.match(e.message, /^Remote machines are off.*Settings › Developer › Remote machines.*Settings › Remote machines/);
    const on = await board({ list: [{ name: 'box', connected: true }, { name: 'nas', connected: false, state: 'reconnecting' }] });
    const lead = on.add('lead', { lang });
    e = await reject(on.b, lead, { machine: 'zzz' });
    assert.equal(e.code, 'bad_request');
    assert.match(e.message, lang === 'ko' ? /모르는 원격 기계입니다: zzz\. 등록된 기계: box, nas\(설정 › 원격\)/ : /Unknown remote machine: zzz\. Registered machines: box, nas \(Settings › Remote machines\)/);
    e = await reject(on.b, lead, { machine: 'nas' });
    assert.equal(e.code, 'unreachable');
    assert.match(e.message, lang === 'ko' ? /원격 기계 nas에 연결되어 있지 않습니다\(지금: 잇는 중\)\. 설정 › 원격/ : /Remote machine nas is not connected \(now: connecting\)\. .*Settings › Remote machines/);
    e = await reject(on.b, lead, { machine: 'box', head: true });
    assert.match(e.message, lang === 'ko' ? /--machine과 --head는 함께 쓰지 않습니다/ : /--machine and --head do not go together/);
    e = await reject(on.b, lead, { machine: 'box', cwd: 'rel/x' });
    assert.match(e.message, lang === 'ko' ? /--cwd는 그 기계의 경로여야 합니다/ : /--cwd must be a path on that machine/);
    const empty = await board({ list: [] });
    e = await reject(empty.b, empty.add('lead', { lang }), { machine: 'box' });
    assert.match(e.message, lang === 'ko' ? /등록된 기계가 없습니다\(설정 › 원격에서/ : /No machine is registered \(add one in Settings › Remote machines\)/);
    if (lang === 'ko') assert.doesNotMatch(e.message, /[A-Za-z]{6,} [a-z]{3,} [a-z]{3,}/, '한국어 판에 영어 문장이 없다');
  }
});

test('P453: 연결된 등록 기계면 그대로 원격에 띄운다(종류 agy, 폴더는 원격 홈)', async () => {
  const { b, add } = await board();
  const lead = add('lead', { lang: 'ko' });
  await b.branch.spawnChild(lead, { name: 'rw', machine: 'box', cwd: '~', wait: false }).catch(() => {});
  const p = b.spawned.find((x) => x.machine === 'box');
  assert.ok(p, '원격으로 띄웠다');
  assert.equal(p.kind, 'agy');
  assert.equal(p.cwd, '/home/u', '--cwd ~면 원격 홈(P454: --cwd를 빼면 부모 폴더에 따라 대응 폴더·원격 워크트리·원격 홈 차례로 정한다, p454.test.mjs)');
});

test('P453 불변식: 스킬·하네스 안내문의 원격 한 줄(두 언어, 켜져 있을 때만이라고 적는다). 판 안내문(Claude Code)은 그대로', () => {
  for (const lang of ['ko', 'en']) {
    const skill = boardSkill(undefined, lang);
    assert.match(skill, /atrium child <[^>]+> --machine <[^>]+>/, lang + ' skill');
    assert.match(skill, lang === 'ko' ? /원격이 켜진 판에서만/ : /only on a board with remote machines on/, lang + ' skill: 켜져 있을 때만');
    const h = harnessPrompt(lang);
    assert.match(h, /atrium child <[^>]+> --machine <[^>]+>/, lang + ' harness');
    assert.match(h, /atrium me/, lang + ' harness: atrium me를 보고');
    assert.doesNotMatch(boardSystemPrompt(lang), /--machine/, lang + ' 판 안내문은 바꾸지 않았다(스킬·help·me로)');
  }
});

// P453 덧붙임: ssh 대상이 ~/.ssh/config의 Host와 대소문자만 다르면 안내 한 줄(Windows OpenSSH는 Host를 대소문자 구분으로 맞춘다)
const FAKE_CONFIG = ['# 시험용 가짜 ssh 설정', 'Host box', '  HostName 192.0.2.10', '  User someone', 'Host *.lan other-*', 'Host=Nas2 "quoted"', 'host lower', ''].join('\n');

test('P453: ssh 설정의 Host 별칭 읽기(와일드카드·부정 패턴은 빼고, Host= 꼴·따옴표·대소문자 낱말)', () => {
  assert.deepEqual(sshHostAliases(FAKE_CONFIG), ['box', 'Nas2', 'quoted', 'lower']);
  assert.deepEqual(sshHostAliases(''), []);
});

test('P453 불변식: 대상이 Host와 대소문자만 다를 때만 안내하고, 대상은 바꾸지 않는다(같으면·없으면 안내 없음)', () => {
  assert.deepEqual(sshCaseHint('BOX', FAKE_CONFIG), { alias: 'box', target: 'box' });
  assert.deepEqual(sshCaseHint('me@Box:2222', FAKE_CONFIG), { alias: 'box', target: 'me@box:2222' }, '사용자·포트는 그대로');
  assert.deepEqual(sshCaseHint('nas2', FAKE_CONFIG), { alias: 'Nas2', target: 'Nas2' });
  assert.equal(sshCaseHint('box', FAKE_CONFIG), null, '정확히 같으면 안내 없음');
  assert.equal(sshCaseHint('elsewhere', FAKE_CONFIG), null, '설정에 없는 대상');
  assert.equal(sshCaseHint('X.LAN', FAKE_CONFIG), null, '와일드카드 패턴과는 맞추지 않는다');
  assert.equal(sshCaseHint('BOX', ''), null, '설정 파일이 없으면 안내 없음');
});

function machinesWith({ failure, err }) {
  const store = { meta: {}, getMeta(k) { return this.meta[k]; }, setMeta(k, v) { this.meta[k] = v; } };
  const run = async () => ({ code: 255, out: '', err, failure });
  return new RemoteMachines({ store, router: { machineConnected: () => false, addMachine() {}, removeMachine() {} }, session: 'atrium-dev-p453test', dataDir: tmp('mtask-p453m-'), run, readSshConfig: () => FAKE_CONFIG });
}

test('P453: 연결 시험이 로그인 실패(auth)·이름 못 찾음(resolve)이면 hint를 싣고, 다른 실패에는 싣지 않는다', async () => {
  const auth = await machinesWith({ failure: 'auth', err: 'someone@BOX: Permission denied (publickey,password).' })._probe('BOX');
  assert.equal(auth.failure, 'auth');
  assert.deepEqual(auth.hint, { alias: 'box', target: 'box' });
  const resolve = await machinesWith({ failure: 'resolve', err: 'ssh: Could not resolve hostname BOX: No such host is known.' })._probe('BOX');
  assert.deepEqual(resolve.hint, { alias: 'box', target: 'box' });
  const other = await machinesWith({ failure: 'failed', err: 'Connection timed out' })._probe('BOX');
  assert.equal('hint' in other, false);
  const exact = await machinesWith({ failure: 'auth', err: 'Permission denied' })._probe('box');
  assert.equal('hint' in exact, false, '정확히 같은 별칭이면 대소문자 탓이 아니다');
});

test('P453: 설정 창 글(두 언어)과 행·시험 결과의 안내 줄 자리', () => {
  const ko = fs.readFileSync(path.join(HERE, '..', '..', 'app', 'src', 'renderer', 'locales', 'ko.js'), 'utf8');
  const en = fs.readFileSync(path.join(HERE, '..', '..', 'app', 'src', 'renderer', 'locales', 'en.js'), 'utf8');
  assert.match(ko, /caseHint: 'ssh 설정에는 Host \{alias\}가 있습니다\. ssh는 대소문자를 구분하니 ssh 대상을 \{target\}로 쓰세요\.'/);
  assert.match(en, /caseHint: 'Your ssh config has Host \{alias\}\./);
  const jsx = fs.readFileSync(path.join(HERE, '..', '..', 'app', 'src', 'renderer', 'Machines.jsx'), 'utf8');
  assert.equal((jsx.match(/data-role="machine-case-hint"/g) || []).length, 2, '등록 행과 시험 결과 두 곳');
  const mgr = fs.readFileSync(path.join(HERE, '..', 'src', 'remote', 'manager.mjs'), 'utf8');
  assert.doesNotMatch(mgr, /writeFileSync\([^)]*\.ssh/, 'ssh 설정은 읽기만');
});

test('P453: 창의 기계 시험(machines.test 핸들러)이 hint를 창까지 넘긴다(실측에서 찾음: 칸을 골라 넘기며 빠졌다)', async () => {
  const m = machinesWith({ failure: 'auth', err: 'Permission denied (publickey).' });
  m.on_ = true;
  const h = machineHandlers({ machines: m });
  const r = await h['machines.test']({ target: 'BOX' }, { auth: { kind: 'local' } });
  assert.equal(r.failure, 'auth');
  assert.deepEqual(r.hint, { alias: 'box', target: 'box' });
});
