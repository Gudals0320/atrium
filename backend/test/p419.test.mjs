// P419 영어 전환 U3(에이전트 CLI): 판이 띄운 세션의 atrium 명령 글(출력·도움말·오류)이 그 세션의 언어를 따른다.
// 판에 묻기 전 글은 세션 env ATRIUM_LANG(판 세션인데 값이 없으면 P416 전 세션이라 ko, 판 세션이 아니면 en), 판 응답 뒤에는 /branch 응답 봉투의 lang.
// 불변식: 영어 세션의 atrium 출력에는 한글이 없다(저장된 옛 역할 낱말 워커도 영어로 보인다). 한국어 세션은 P419 전 글 그대로(옛 시험이 lang ko로 돈다).
// herdr·hc와 claude 없이 돈다(p156 시험의 가짜 판 틀).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Branch, trustSentence, childName } from '../src/branch.mjs';
import { shortHelp, contractJson, relationHelpOf, VERBS, verbsOf, RELATION_HELP } from '../src/cli-contract.mjs';
import { verbLines } from '../src/agent-verbs.mjs';
import { reviveLines, forkLines } from '../src/revive.mjs';
import { contractLines } from '../src/harness-contract.mjs';
import { TEXTS as CHILD } from '../src/texts/child.mjs';
import { TEXTS as HELP } from '../src/texts/child-help.mjs';
import { TEXTS as CONTRACT } from '../src/texts/contract.mjs';
import { TEXTS as BOARD_CLI } from '../src/texts/board-cli.mjs';
import { workspaceOf } from '../src/git.mjs';
import { KnowService } from '../src/know.mjs';
import { effortIgnoredLine } from '../src/launchers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p419-'));
const HANGUL = /[가-힣ㄱ-ㆎ]/;
const hangulLines = (s) => String(s).split('\n').filter((l) => HANGUL.test(l));

// ---------- 가짜 판(p81과 같은 틀 + resolve) ----------
async function fakeBoard({ lang = 'en' } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const b = {
    cfg: { profile: 'dev', terminalSession: 'atrium-dev-p419test', port: 0, dataDir: dir }, features: { settings: { get: () => ({ language: lang }) } }, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(),
    broadcasts: [], spawned: [], killed: [], queued: [], killing: new Set(),
    api: { broadcast: (e, d) => b.broadcasts.push([e, d]) }, log: () => {}, requireTerminal: () => {},
    hooked: (s) => s.kind === 'claude' && s.origin === 'board',
    summary: (s) => ({ state: s.rt.sleep ? 'sleeping' : s.rt.fakeState || 'ready', ask: null }),
    broadcastSession: (s) => b.broadcasts.push(['session', s.sessionId]),
    resolve(ref) { const s = [...b.sessions.values()].find((x) => x.sessionId === ref || x.name === ref); if (!s) throw Object.assign(new Error('없음'), { code: 'not_found' }); return s; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      else { const f = {}; if (l.removedAt) f.removedAt = null; if (patch.role !== undefined && patch.role !== l.role) f.role = patch.role; if (patch.observed && !l.observed) f.observed = true; if (Object.keys(f).length) store.updateLink(l.linkId, f); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    queue: { enqueue: (sid, text) => { b.queued.push({ sid, text }); const d = { deliveryId: 'd' + b.queued.length, sessionId: sid, text, status: 'queued' }; b.deliveries.set(d.deliveryId, d); return { ...d }; } },
    deliveries: new Map(),
    async spawn(p) {
      const id = crypto.randomUUID();
      const s = { sessionId: id, name: p.name, cwd: p.cwd, paneId: `w${b.spawned.length + 2}:p1`, agentName: p.name, model: p.model, effort: p.effort, permissionMode: p.permissionMode, kind: p.kind || 'claude', origin: 'board', lang, parentSessionId: p.parentSessionId || null, workspaceKey: (await workspaceOf(p.cwd)).key, rt: newRuntime({ kind: p.kind || 'claude' }), createdAt: Date.now() + b.spawned.length };
      store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
      b.sessions.set(id, s);
      if (p.branch) b.branch.noteChild(id, p.branch);
      store.setNode({ session_id: id, x: 0, y: 5000 + b.spawned.length * 600, w: 720, h: 460 });
      b.spawned.push(p);
      return { sessionId: id, trust: { needsTrust: false } };
    },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
    async kill({ session }) { const s = b.sessions.get(session); b.closeSession(s, 'killed'); b.killed.push(s.name); return { closed: true }; },
  };
  b.store.getDelivery = (id) => b.deliveries.get(id) || null;
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20 });
  const lead = mk(b, { name: 'lead', cwd: dir, workspaceKey: ws.key, lang });
  store.setNode({ session_id: lead.sessionId, x: 0, y: 0, w: 720, h: 460 });
  return { b, dir, lead, ws };
}
function mk(b, o) {
  const s = { sessionId: crypto.randomUUID(), paneId: 'w1:p1', agentName: o.name, model: 'haiku', effort: 'low', permissionMode: 'acceptEdits', kind: 'claude', origin: 'board', parentSessionId: null, rt: newRuntime({ kind: 'claude' }), createdAt: 1, ...o };
  b.store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
  b.sessions.set(s.sessionId, s);
  return s;
}
const byName = (b, n) => [...b.sessions.values()].find((x) => x.name === n);
function serve(b) {
  const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); }));
}
function runChild(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MTASK_') && !k.startsWith('ATRIUM_') && !k.startsWith('HC_')));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}
function postBranch(port, op, env, body = {}) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port, path: '/branch/' + op, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: 'Bearer ' + env.ATRIUM_SESSION_TOKEN, 'x-mt-session': env.ATRIUM_SESSION_ID } }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(b) }));
    });
    req.on('error', reject); req.end(data);
  });
}

test('P419 영어 세션: atrium 명령의 출력·도움말·오류(판에 묻기 전과 판이 지은 글)에 한글이 없다', async () => {
  const { b, lead } = await fakeBoard({ lang: 'en' });
  const srv = await serve(b);
  try {
    const env = b.branch.envFor(lead.sessionId);
    assert.equal(env.ATRIUM_LANG, 'en');
    const runs = {
      help: await runChild(['help'], env), helpAll: await runChild(['help', '--all'], env), helpOne: await runChild(['help', 'child'], env),
      long: await runChild(['help', '--long'], env),
      json: await runChild(['help', '--json'], env),
      guide: await runChild(['guide'], env),
      child: await runChild(['child', 'w1', '--no-wait', '--prompt', 'x'], env),
      peer: await runChild(['child', 'p1', '--peer', '--no-wait', '--prompt', 'y'], env),
      children: await runChild(['children'], env),
      me: await runChild(['me'], env),
      meP: await runChild(['me'], b.branch.envFor([...b.sessions.values()].find((x) => x.name === 'p1').sessionId)),
      relate: await runChild(['relate', 'w1', 'peer'], env),
      relateBad: await runChild(['relate', 'w1', 'boss'], env),
      kill: await runChild(['child-kill', 'w1'], env),
      unknown: await runChild(['nope'], env),
      noName: await runChild(['prompt'], env),
      steerWait: await runChild(['prompt', 'w1', 'x', '--steer', '--wait'], env),
      notFound: await runChild(['prompt', 'nosuch', 'hello'], env),
      badName: await runChild(['child', 'W1', '--no-wait'], env),
      know: await runChild(['know', 'anything'], env),
      schedule: await runChild(['schedule', 'ping', '--in', '1h'], env),
      askUsage: await runChild(['ask', '--list', 'x'], env),
      todoUsage: await runChild(['todo'], env),
      doneUsage: await runChild(['done'], env),
      notBoard: await runChild(['me'], { ATRIUM_LANG: 'en' }),
    };
    assert.equal(runs.child.code, 0, runs.child.stderr);
    assert.match(runs.child.stdout.split('\n')[0], /^Relationship: sub-worker\. @w1 is your worker/);
    assert.match(runs.child.stdout, /Created a sub-session: @w1 \(kind claude, role "worker", depth 2\)/, '저장된 역할 낱말(워커)도 영어로');
    assert.match(runs.peer.stdout.split('\n')[0], /^Relationship: peer\. @p1 is not your sub-worker/);
    assert.match(runs.me.stdout, /^Me: @lead/m); assert.match(runs.me.stdout, /This is the board's current record/);
    assert.match(runs.relate.stdout, /Changed the relationship: sub \(auto\) → peer\. Now: you and @w1 are peers/);
    assert.equal(runs.relateBad.code, 2); assert.match(runs.relateBad.stderr, /The relationship is one of sub, peer, none/);
    assert.match(runs.unknown.stderr, /^atrium: Unknown command: nope\./);
    assert.match(runs.steerWait.stderr, /--steer\/--now and --wait can't be used together/);
    assert.match(runs.notFound.stderr, /No session on the board \(atrium-dev-p419test\): nosuch/, '판이 지은 오류도 영어');
    assert.match(runs.badName.stderr, /A sub-session name must start with a lowercase letter/);
    assert.match(runs.know.stderr, /This board has no atrium know/);
    assert.match(runs.notBoard.stderr, /Not a session started by the board/);
    assert.match(runs.long.stdout, /^atrium \(the command for sessions the board launched/);
    assert.match(runs.help.stdout, /^atrium \(contract \d+\)/);
    for (const [k, r] of Object.entries(runs)) assert.deepEqual(hangulLines(r.stdout + r.stderr), [], k + ': 영어 세션의 atrium 출력에 한글이 있다');
  } finally { srv.close(); b.branch.notices.stop(); }
});

test('P419 한국어 세션: 같은 길이 P419 전 글 그대로(머리 줄·오류·도움말)', async () => {
  const { b, lead } = await fakeBoard({ lang: 'ko' });
  const srv = await serve(b);
  try {
    const env = b.branch.envFor(lead.sessionId);
    assert.equal(env.ATRIUM_LANG, 'ko');
    const c = await runChild(['child', 'w1', '--no-wait', '--prompt', 'x'], env);
    assert.match(c.stdout.split('\n')[0], /^관계: 하위 워커\. @w1는 너의 워커다/);
    assert.match(c.stdout, /하위 세션을 생성했습니다: @w1 \(종류 claude, 역할 "워커", 2단계\)/);
    const nf = await runChild(['prompt', 'nosuch', 'hello'], env);
    assert.match(nf.stderr, /^atrium: 보내지 않았다\(not_found\): 보드\(atrium-dev-p419test\)에서 세션을 찾을 수 없다: nosuch/);
    const long = await runChild(['help', '--long'], env);
    assert.match(long.stdout, /^atrium\(보드가 띄운 세션의 명령\. 옛 이름 mtask도 같다\)/);
    assert.equal((await runChild(['help', '--all'], env)).stdout, shortHelp(null, 'ko') + '\n');
    assert.equal(shortHelp(), shortHelp(null, 'ko'), '기본(lang 없음)은 한국어 꼴: 안내문 해시·다른 단위의 부름이 그대로');
  } finally { srv.close(); b.branch.notices.stop(); }
});

test('P419 판에 묻기 전 글의 언어: env ATRIUM_LANG, 판 세션인데 값이 없으면 ko(P416 전 세션), 판 세션이 아니면 en', async () => {
  assert.match((await runChild(['me'], {})).stderr, /Not a session started by the board/);
  assert.match((await runChild(['me'], { ATRIUM_LANG: 'ko' })).stderr, /보드에서 시작한 세션이 아닙니다/);
  assert.match((await runChild(['relate', 'x'], { ATRIUM_SESSION_ID: 's1', ATRIUM_PORT: '1', ATRIUM_SESSION_TOKEN: 't' })).stderr, /^atrium: 사용법: atrium relate/, 'ATRIUM_LANG이 없는 판 세션(P416 전)은 한국어');
  assert.match((await runChild(['relate', 'x'], { ATRIUM_SESSION_ID: 's1', ATRIUM_PORT: '1', ATRIUM_SESSION_TOKEN: 't', ATRIUM_LANG: 'en' })).stderr, /^atrium: Usage: atrium relate/);
  assert.match((await runChild(['help', '--long'], { ATRIUM_LANG: 'en' })).stdout, /^atrium \(the command/);
});

test('P419 응답 봉투: /branch 응답에 부른 세션의 언어(lang), 값이 없는 판 세션은 ko', async () => {
  const { b, lead } = await fakeBoard({ lang: 'en' });
  const srv = await serve(b);
  try {
    const env = b.branch.envFor(lead.sessionId);
    const r = await postBranch(b.cfg.port, 'me', env);
    assert.equal(r.status, 200); assert.equal(r.json.lang, 'en');
    assert.equal(r.json.result.commands.prompt, 'atrium prompt <name> "<task>" --wait');
    const e = await postBranch(b.cfg.port, 'nope', env);
    assert.equal(e.json.lang, 'en'); assert.match(e.json.error.message, /^Unknown command: nope/);
    delete lead.lang; // P416 전에 띄운 판 세션
    const k = await postBranch(b.cfg.port, 'me', env);
    assert.equal(k.json.lang, 'ko'); assert.equal(k.json.result.commands.prompt, 'atrium prompt <이름> "<할 일>" --wait');
    const t = await postBranch(b.cfg.port, 'me', { ...env, ATRIUM_SESSION_TOKEN: 'bad' });
    assert.equal(t.status, 401); assert.equal(t.json.lang, 'ko');
  } finally { srv.close(); b.branch.notices.stop(); }
});

test('P419 판이 짓는 글: 언어를 주면 그 언어, 주지 않으면 P419 전 한국어(다른 단위가 아직 부르는 꼴)', () => {
  assert.equal(trustSentence('w3'), '보드에서 @w3 카드의 신뢰 질문에 답해 주세요.');
  assert.equal(trustSentence('w3', 'en'), "Please answer the trust question on @w3's card on the board.");
  assert.throws(() => childName({ want: 'W1', taken: new Set() }), /소문자/);
  assert.throws(() => childName({ want: 'W1', taken: new Set(), lang: 'en' }), /lowercase/);
  assert.equal(verbLines('w1').prompt, 'atrium prompt w1 "<할 일>" --wait');
  assert.equal(verbLines('w1', 'en').prompt, 'atrium prompt w1 "<task>" --wait');
  const rv = { name: 'w1', from: 'closed', state: 'ready', billing: 'sub', relations: { parent: 'lead', children: [], peers: ['p1'], roles: [], missing: [{ name: 'x', why: 'other_closed' }] } };
  assert.deepEqual(reviveLines(rv, 'ko').map((l) => HANGUL.test(l)), [true, true, true, true]); // 줄 글은 P420(U4)이 texts로 옮겼다
  assert.deepEqual(hangulLines(reviveLines(rv, 'en').join('\n') + forkLines({ name: 'f', from: { name: 'w1' }, sdk: true, size: { tokens: 1200, how: 'bytes' }, relation: 'peer' }, 'en').join('\n')), []);
  assert.deepEqual(hangulLines(contractLines('en').map((c) => c.text).join('\n')), []);
  assert.deepEqual(hangulLines(shortHelp(null, 'en') + shortHelp({ allowed: ['prompt', 'me'], scope: 'sub' }, 'en') + JSON.stringify(contractJson(null, 'en')) + relationHelpOf('en').join('\n')), []);
  // 동사 이름·출력 칸·인자 수는 언어와 상관없이 같다(--json 계약의 모양)
  const en = verbsOf('en');
  assert.deepEqual(en.map((v) => [v.name, v.out, v.args.length]), VERBS.map((v) => [v.name, v.out, v.args.length]));
  assert.deepEqual(RELATION_HELP, relationHelpOf('ko'));
  // atrium know --usage(에이전트가 부른다)와 child 응답의 노력 무시 줄
  const u = { since: '2026-11-20T00:00:00.000Z', total: { calls: 3, chars: 1200, errors: 1 }, places: { pointers: 4, hint: 1, task: 1, fresh: 2, none: 1 }, bySession: [{ key: 'w1', calls: 3, chars: 1200, hint: 1, task: 1, fresh: 2 }], byDay: [{ key: '2026-11-20', calls: 3, chars: 1200 }], byCmd: [{ key: 'search', calls: 3 }], flow: { routes: 0, routesEmpty: 0, routesMain: 0, routeThenOpen: 0, routeThenSearch: 0, byUnit: [] } };
  const fakeKnow = { usage: () => u };
  assert.deepEqual(hangulLines(KnowService.prototype.usageVerb.call(fakeKnow, {}, 'en').out), []);
  assert.match(KnowService.prototype.usageVerb.call(fakeKnow, {}).out, /^know 사용\(2026-11-20 00:00 뒤\): 호출 3번, 돌려준 글 1,200자, 실패 1번/);
  assert.deepEqual(hangulLines(effortIgnoredLine('pi', 'high', null, 'en')), []);
});

test('P419 사전: ko 열쇠는 en에도 있고, en에만 있는 열쇠는 한국어가 다른 단위의 상수를 그대로 쓰는 것뿐', () => {
  const enOnly = { child: [], contract: [] /* P423: reviveRule은 ko도 사전에(REVIVE_RULE 원본) */, board: ['relWord.peer', 'relWord.none', 'relWord.sub', 'relWord.auto'] };
  for (const [name, T, extra] of [['child', CHILD, enOnly.child], ['child-help', HELP, []], ['contract', CONTRACT, enOnly.contract], ['board-cli', BOARD_CLI, enOnly.board]]) {
    const ko = Object.keys(T.ko), en = Object.keys(T.en);
    assert.deepEqual(ko.filter((k) => !en.includes(k)), [], name + ': ko에만 있는 열쇠');
    assert.deepEqual(en.filter((k) => !ko.includes(k)).sort(), [...extra].sort(), name + ': en에만 있는 열쇠');
  }
  // 긴 사용법: 두 벌이 같은 동사 줄을 갖는다(한쪽에만 동사를 더하지 않게)
  const vars = { NEWS_LOG_MAX: 1, ASK_QUESTION_MAX: 2, ASK_OPTIONS_MAX: 3, ASK_OPTION_MAX: 4, ASK_WHY_MAX: 5, ASK_OPEN_MAX: 6, TODO_CMDS_MAX: 7, TODO_CMD_MAX: 8, TODO_LATER_MAX: 9, relationHelp: 'R' };
  const verbsIn = (s) => [...s.matchAll(/^  atrium ([a-z-]+)/gm)].map((m) => m[1]);
  assert.deepEqual(verbsIn(HELP.en.help(vars)), verbsIn(HELP.ko.help(vars)));
});
