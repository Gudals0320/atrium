// k17 시험(이슈 #22 M3a~M3e): 이 PC에서 판정되는 워크트리 하위의 done ok는 받는 길과 상관없이 관할 정본 줄을 갖는다.
//   fix_open(M3a), fallback(M3b, git을 다시 읽지 않는다), 주제 정본이 없는 저장소의 git 0번(M3c), 정본을 고친 하위의 표시(M3d),
//   atrium wait로 받는 done 값과 단위 meta(M3e). 시험이 없던 셋: 묻는 중 경로, 실패 done에는 없음, 가지에서만 생긴 topic.
// 진짜 저장소(Store)·WorkUnits·Merger와 임시 git 저장소(고정 커밋 시각). 전달 대기열은 넣은 글만 모으는 가짜이고 에이전트·터미널은 없다.
// 글 문구는 고정하지 않는다: 기대 줄은 판이 쓰는 같은 함수(canonDoneLines)로 만들고, 정본 경로(기계 값)를 단언한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import * as git from '../src/git.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { Merger, canonOfChange, canonDoneLines, canonEditedLine, mergeSummaryText } from '../src/merger.mjs';
import { TEXTS } from '../src/texts/merger.mjs';
import { Lander } from '../src/land.mjs';

const tmp = (p = 'mtask-k17-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const AT = '2026-01-01T00:00:00Z';
const ENV = { ...process.env, GIT_AUTHOR_DATE: AT, GIT_COMMITTER_DATE: AT };
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, env: ENV }).trim();
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const topic = (title, own) => `# ${title}\n관할: \`${own}\`\n\n## 지금 기준\n- x\n\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n`;
const BE = '.atrium/topics/be.md';
const TOOLS = '.atrium/topics/tools.md';
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;

// 합칠 브랜치 dev. topics면 backend/src/**를 맡은 주제 정본 하나를 커밋해 둔다
function repo({ topics = true } = {}) {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  put(dir, 'backend/src/a.mjs', 'export const a = 1;\n');
  if (topics) put(dir, BE, topic('백엔드', 'backend/src/**'));
  G(dir, 'add', '-A'); G(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
// 하위 워크트리(가지 worktree-<name>)에서 files를 고쳐 커밋한다
function worktree(dir, name, files = { 'backend/src/a.mjs': 'export const a = 2;\n' }) {
  const wt = path.join(tmp('mtask-k17wt-'), name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  for (const [rel, text] of Object.entries(files)) put(wt, rel, text);
  G(wt, 'add', '-A'); G(wt, 'commit', '-q', '-m', 'work ' + name);
  return wt;
}

async function board(dir, { mergerMode = 'off', lander = false } = {}) {
  const store = new Store(path.join(tmp('mtask-k17db-'), 'board.db'));
  const ws = await git.workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const settings = () => ({ mergerMode, language: 'ko' });
  const sent = [];
  const b = {
    store, sessions: new Map(), log: () => {}, api: { broadcast: () => {} }, features: { settings: { get: settings } },
    queue: { n: 0, enqueue(sid, text) { const d = { deliveryId: 'd' + ++this.n }; sent.push({ sid, text, ...d }); return d; }, cancel() {} },
  };
  const U = new WorkUnits(b, null);
  const M = new Merger(b, U, { settings });
  b.merger = M;
  if (lander) b.lander = new Lander(b, U); // k17: 워커 착지(merge.json land self, 기본) 길
  let n = 0;
  const add = (name, cwd, extra = {}) => { const s = { sessionId: 's' + ++n + '-' + name, name, cwd, kind: 'claude', origin: 'board', workspaceKey: ws.key, rt: newRuntime({ kind: 'claude' }), createdAt: n, ...extra }; b.sessions.set(s.sessionId, s); return s; };
  const child = (name, wt, lead) => add(name, wt, { parentSessionId: lead.sessionId, git: { isWorktree: true, cwd: wt } });
  // lead가 child에게 맡긴 열린 일(시도 하나)
  const give = (lead, c) => { const id = 'u' + ++n; store.insertUnit({ id, from: lead.sessionId, to: c.sessionId, origin: 'child', spec: '일', status: 'open', createdAt: n }); store.insertTry({ id: 't' + n, unitId: id, sessionId: c.sessionId, startedAt: n }); return id; };
  const to = (s) => sent.filter((d) => d.sid === s.sessionId).map((d) => d.text);
  const stop = () => { U.stops.stop(); store.close(); };
  return { b, U, M, store, add, child, give, to, stop };
}
// 정본을 고쳤다는 줄의 머리(판이 쓰는 같은 함수에서 뗀다)
const editedHead = (lang) => canonEditedLine([{ status: 'done', meta: { canon: { edited: ['@@'] } } }], lang).split('@@')[0];
const has = (text, lines) => lines.every((l) => text.includes(l));

test('k17 M3e: atrium wait가 받는 done 값·단위 meta·뒤늦은 wait·다시 대기열 모두 관할 정본 줄(코드만 고친 일은 edited 없음)', async () => {
  const dir = repo();
  const { U, store, add, child, give, to, stop } = await board(dir);
  try {
    const lead = add('lead', dir);
    const c1 = child('c1', worktree(dir, 'c1'), lead);
    const uid = give(lead, c1);
    const w = U.addWaiter(lead.sessionId, c1.sessionId);
    const r = await U.doneVerb(c1, { result: 'ok', text: '끝' });
    assert.equal(r.claimedBy, 'wait');
    const canon = store.getUnit(uid).meta.canon;
    assert.deepEqual(canon.topics, [BE]);
    assert.ok(!('edited' in canon), '코드만 고친 일에는 edited가 없다');
    const want = canonDoneLines(canon, U.langOf(lead));
    assert.equal(want.length, 1);
    assert.ok(want[0].includes(BE));
    assert.deepEqual(w.got.canon, want, '기다림이 받은 done 값');
    assert.deepEqual(U.view(store.getTry(w.got.tryId)).canon, want, 'atrium wait·prompt --wait가 돌려주는 일 값');
    assert.equal(to(lead).length, 0, '기다림이 가져갔다');
    // 기다림 명령이 끊겼다 → 다시 대기열로 가는 알림에도
    U.requeue(w.got.tryId);
    assert.equal(to(lead).length, 1);
    assert.ok(has(to(lead)[0], want));
    assert.ok(!to(lead)[0].includes(editedHead(U.langOf(lead))));
    // 대기열로 간 뒤에 atrium wait가 가져가도(뒤늦은 wait) 일 값에 줄이 있다
    U.removeWaiter(lead.sessionId, c1.sessionId, w);
    const c2 = child('c2', worktree(dir, 'c2'), lead);
    give(lead, c2);
    assert.equal((await U.doneVerb(c2, { result: 'ok', text: '끝' })).claimedBy, 'queue');
    assert.ok(has(to(lead)[1], want));
    assert.deepEqual(U.claimForWait(lead, c2).canon, want);
  } finally { stop(); }
});

test('k17 M3a: 같은 가지에 고칠 것 일이 열려 있어 병합을 맡기지 않는 done(fix_open)에도 관할 정본 줄', async () => {
  const dir = repo();
  const { U, store, add, child, give, to, stop } = await board(dir, { mergerMode: 'on' });
  try {
    const lead = add('lead', dir);
    const c1 = child('c1', worktree(dir, 'c1'), lead);
    store.insertUnit({ id: 'ufix', from: lead.sessionId, to: c1.sessionId, origin: 'merge_fix', spec: '고칠 것', status: 'open', createdAt: 1, meta: { mergeFix: { childId: c1.sessionId, branch: 'worktree-c1' } } });
    const uid = give(lead, c1);
    const r = await U.doneVerb(c1, { result: 'ok', text: '끝' });
    assert.equal(r.claimedBy, 'queue', '병합 일이 아니라 부모에게');
    assert.equal(store.db.prepare("SELECT COUNT(*) AS n FROM work_units WHERE origin = 'merge'").get().n, 0);
    const canon = store.getUnit(uid).meta.canon;
    assert.deepEqual(canon.topics, [BE]);
    assert.ok(has(to(lead)[0], canonDoneLines(canon, U.langOf(lead))));
  } finally { stop(); }
});

test('k17 M3b: merger를 띄우지 못해 부모에게 그대로 보내는 done(fallback)에 병합 일의 meta.canon 줄, 추가 git 0번', async () => {
  const dir = repo();
  const { U, M, store, add, child, give, to, stop } = await board(dir, { mergerMode: 'on' });
  try {
    let open; const gate = new Promise((r) => { open = r; });
    M.spawnFor = async () => { await gate; throw Object.assign(new Error('no terminal'), { code: 'spawn_failed' }); };
    const lead = add('lead', dir);
    const c1 = child('c1', worktree(dir, 'c1'), lead);
    give(lead, c1);
    assert.equal((await U.doneVerb(c1, { result: 'ok', text: '끝' })).claimedBy, 'merger');
    const mu = store.mergeUnitsOfChild(c1.sessionId)[0];
    assert.deepEqual(mu.meta.canon.topics, [BE], 'take가 실어 둔 값');
    const job = M.spawning.get(mu.meta.key);
    assert.ok(job);
    const n0 = git.gitRuns;
    open(); await job;
    assert.equal(git.gitRuns - n0, 0, 'fallback은 git을 다시 읽지 않는다');
    assert.equal(store.getUnit(mu.id).status, 'cancelled');
    assert.equal(to(lead).length, 1);
    assert.ok(has(to(lead)[0], canonDoneLines(mu.meta.canon, U.langOf(lead))));
  } finally { stop(); }
});

test('k17 M3c: .atrium/topics가 없는 저장소는 done 정본 판정에서 git을 부르지 않는다(봇 꺼짐 길, canonOfChange)', async () => {
  const bare = repo({ topics: false });
  const { M, store, add, child, give, stop } = await board(bare);
  try {
    const lead = add('lead', bare);
    const wt = worktree(bare, 'c1');
    const c1 = child('c1', wt, lead);
    const uid = give(lead, c1);
    const n0 = git.gitRuns;
    const plan = await M.planFor(c1, store.getUnit(uid));
    assert.equal(plan.canon, null);
    assert.equal(await canonOfChange(bare, wt, 'dev', 'HEAD'), null);
    assert.equal(git.gitRuns - n0, 0);
  } finally { stop(); }
  // 대조: 주제 정본이 있는 저장소에서는 같은 길이 git을 읽는다(세는 값이 살아 있다)
  const dir = repo();
  const o = await board(dir);
  try {
    const lead = o.add('lead', dir);
    const c1 = o.child('c1', worktree(dir, 'c1'), lead);
    const uid = o.give(lead, c1);
    const n0 = git.gitRuns;
    const plan = await o.M.planFor(c1, o.store.getUnit(uid));
    assert.deepEqual(plan.canon.topics, [BE]);
    assert.ok(git.gitRuns - n0 > 0);
  } finally { o.stop(); }
});

test('k17 묻는 중: 병합 봇 모드 ask(답 없음)의 done ok는 부모에게 바로 가며 관할 정본 줄을 싣는다', async () => {
  const dir = repo();
  const { U, M, store, add, child, give, to, stop } = await board(dir, { mergerMode: 'ask' });
  try {
    const lead = add('lead', dir);
    const c1 = child('c1', worktree(dir, 'c1'), lead);
    const uid = give(lead, c1);
    const r = await U.doneVerb(c1, { result: 'ok', text: '끝' });
    assert.equal(r.claimedBy, 'queue');
    assert.equal(r.mergeAsk, true);
    assert.equal(M.asks().length, 1);
    const canon = store.getUnit(uid).meta.canon;
    assert.deepEqual(canon.topics, [BE]);
    assert.ok(has(to(lead)[0], canonDoneLines(canon, U.langOf(lead))));
  } finally { stop(); }
});

test('k17 실패 done: 워크트리 하위의 done failed에는 관할 정본 줄도 단위 meta의 canon도 없다', async () => {
  const dir = repo();
  const { U, store, add, child, give, to, stop } = await board(dir);
  try {
    const lead = add('lead', dir);
    const c1 = child('c1', worktree(dir, 'c1'), lead);
    const uid = give(lead, c1);
    const w = U.addWaiter(lead.sessionId, c1.sessionId);
    await U.doneVerb(c1, { result: 'failed', text: '막힘' });
    const u = store.getUnit(uid);
    assert.ok(!(u.meta && u.meta.canon));
    assert.ok(!('canon' in w.got));
    U.requeue(w.got.tryId);
    assert.ok(!to(lead)[0].includes(BE));
  } finally { stop(); }
});

test('k17 가지에서만 생긴 topic과 M3d: 하위가 정본 파일을 고치면 edited와 한 줄(부모에게 바로 가는 done, 정리 알림)', async () => {
  const dir = repo();
  const { U, store, add, child, give, to, stop } = await board(dir);
  try {
    const lead = add('lead', dir);
    const wt = worktree(dir, 'c1', {
      'backend/src/a.mjs': 'export const a = 3;\n', 'tools/x.py': 'x = 1\n', [TOOLS]: topic('도구', 'tools/**'),
      '.atrium/PLAN.md': '# 계획\n', '.atrium/know.json': '{}\n', '.atrium/records/r.md': '기록\n',
    });
    const c1 = child('c1', wt, lead);
    const uid = give(lead, c1);
    await U.doneVerb(c1, { result: 'ok', text: '끝' });
    const canon = store.getUnit(uid).meta.canon;
    assert.deepEqual([...canon.topics].sort(), [BE, TOOLS].sort(), '가지에서만 생긴 topic도 관할로 잡는다');
    assert.deepEqual([...canon.edited].sort(), ['.atrium/PLAN.md', '.atrium/know.json', TOOLS].sort(), '기록 폴더는 정본이 아니다');
    const lang = U.langOf(lead);
    const want = canonDoneLines(canon, lang);
    assert.equal(want.length, 2);
    assert.ok(want[1].startsWith(editedHead(lang)));
    assert.ok(has(to(lead)[0], want));
    // 병합 정리 알림도 같은 줄(합친 일들의 합집합, 실패한 일은 빼고)
    const u = (c, status = 'done') => ({ status, meta: { child: 'w', merged: { hash: 'abcdef1234' }, target: 'dev', canon: c } });
    const sum = mergeSummaryText({ merger: 'm', units: [u(canon), u({ topics: [], none: [], edited: ['.atrium/ARCH.md'] }, 'failed')], lang });
    assert.ok(sum.includes(want[1]));
    assert.ok(!sum.includes('.atrium/ARCH.md'));
  } finally { stop(); }
});

// k17(M3 뒤따름): 워커 착지 저장소(land self, 기본)의 done ok. 착지 범위(착지 전 대상..착지한 끝)로 land 때 센 값을 done이 그대로 쓴다
// 착지: 주 체크아웃의 dev를 가지로 ff-only로 올리고 atrium land done(from = 착지 전 dev)을 판에 알린다(CLI land-git.mjs가 하는 일과 같은 결과)
async function landSelf(x, c, wt, branch) {
  const from = G(x.dir, 'rev-parse', 'dev'); const tip = G(wt, 'rev-parse', 'HEAD');
  G(x.dir, 'merge', '-q', '--ff-only', branch);
  return x.b.lander.verb(c, { action: 'done', tip, from });
}
// 착지한 워커의 done 횟수만큼 git 수(정본 판정이 git을 더 부르는지 비교한다)
async function selfLandRuns(topics) {
  const dir = repo({ topics });
  const o = await board(dir, { lander: true });
  try {
    const lead = o.add('lead', dir);
    const wt = worktree(dir, 'c1');
    const c1 = o.child('c1', wt, lead);
    const uid = o.give(lead, c1);
    await landSelf({ ...o, dir }, c1, wt, 'worktree-c1');
    const n0 = git.gitRuns;
    await o.U.doneVerb(c1, { result: 'ok', text: '끝' });
    return { runs: git.gitRuns - n0, canon: (o.store.getUnit(uid).meta || {}).canon || null };
  } finally { o.stop(); }
}

test('k17 워커 착지: 착지한 워커의 done ok도 관할 정본 줄·정본을 고친 줄·기다림 값·단위 meta canon을 갖는다', async () => {
  const dir = repo();
  const x = await board(dir, { lander: true });
  try {
    const lead = x.add('lead', dir);
    const lang = x.U.langOf(lead);
    // 기다림으로 받는 done(M3e): 코드와 정본 파일을 고친 워커
    const wt1 = worktree(dir, 'c1', { 'backend/src/a.mjs': 'export const a = 3;\n', '.atrium/PLAN.md': '# 계획\n' });
    const c1 = x.child('c1', wt1, lead);
    const u1 = x.give(lead, c1);
    await assert.rejects(x.U.doneVerb(c1, { result: 'ok', text: '끝' }), (e) => e.code === 'not_landed', '착지 전 done ok는 거절(k16 그대로)');
    await landSelf({ ...x, dir }, c1, wt1, 'worktree-c1');
    const w = x.U.addWaiter(lead.sessionId, c1.sessionId);
    const r = await x.U.doneVerb(c1, { result: 'ok', text: '끝' });
    assert.equal(r.claimedBy, 'wait');
    const meta = x.store.getUnit(u1).meta;
    assert.deepEqual(meta.canon, meta.landed.canon, '단위 meta canon = 착지 때 센 값');
    assert.deepEqual(meta.canon.topics, [BE]);
    assert.deepEqual(meta.canon.edited, ['.atrium/PLAN.md']);
    const want = canonDoneLines(meta.canon, lang);
    assert.equal(want.length, 2);
    assert.ok(want[1].startsWith(editedHead(lang)));
    assert.deepEqual(w.got.canon, want, '기다림이 받은 done 값');
    assert.deepEqual(x.U.view(x.store.getTry(w.got.tryId)).canon, want, 'atrium wait·prompt --wait가 돌려주는 일 값');
    assert.equal(w.got.extra.length, 1, '착지 줄만(정본 줄은 canon 칸에 한 번)');
    x.U.removeWaiter(lead.sessionId, c1.sessionId, w);
    // 대기열로 가는 done 알림: 착지 줄 바로 뒤에 정본 줄들, 한 번씩. 코드만 고친 워커는 edited가 없다
    const wt2 = worktree(dir, 'c2', { 'backend/src/b.mjs': 'export const b = 1;\n' });
    const c2 = x.child('c2', wt2, lead);
    const u2 = x.give(lead, c2);
    await landSelf({ ...x, dir }, c2, wt2, 'worktree-c2');
    assert.equal((await x.U.doneVerb(c2, { result: 'ok', text: '끝' })).claimedBy, 'queue');
    const c2canon = x.store.getUnit(u2).meta.canon;
    assert.deepEqual(c2canon.topics, [BE]);
    assert.ok(!('edited' in c2canon));
    const want2 = canonDoneLines(c2canon, lang);
    assert.equal(want2.length, 1);
    const lines = x.to(lead)[0].split('\n');
    const at = lines.indexOf(want2[0]);
    assert.ok(at > 0, '정본 줄이 있다');
    assert.equal(lines.filter((l) => l === want2[0]).length, 1, '한 번만');
    assert.ok(lines[at - 1].includes('worktree-c2'), '착지 줄 바로 뒤(k16 자리)');
    assert.ok(!x.to(lead)[0].includes(editedHead(lang)));
  } finally { x.stop(); }
});

test('k17 워커 착지: --review로 착지 대기인 done ok도 관할 정본 줄과 단위 meta canon(가지 대 병합 기준)', async () => {
  const dir = repo();
  const x = await board(dir, { lander: true });
  try {
    const lead = x.add('lead', dir);
    const wt = worktree(dir, 'c1', { 'backend/src/a.mjs': 'export const a = 4;\n', [TOOLS]: topic('도구', 'tools/**'), 'tools/x.py': 'x = 1\n' });
    const c1 = x.child('c1', wt, lead);
    const uid = x.give(lead, c1);
    x.store.updateUnit(uid, { meta: { landReview: true } });
    const r = await x.U.doneVerb(c1, { result: 'ok', text: '끝' });
    assert.equal(r.claimedBy, 'queue');
    const meta = x.store.getUnit(uid).meta;
    assert.equal(meta.landWait.why, 'review', 'k16 착지 대기 그대로');
    assert.deepEqual([...meta.canon.topics].sort(), [BE, TOOLS].sort(), '가지에서만 생긴 topic도');
    assert.deepEqual(meta.canon.edited, [TOOLS]);
    assert.ok(has(x.to(lead)[0], canonDoneLines(meta.canon, x.U.langOf(lead))));
  } finally { x.stop(); }
});

test('k17 워커 착지: 착지한 done은 정본을 세려고 git을 더 부르지 않는다(주제 정본 있음 = 없음), topics가 없으면 canon도 없다', async () => {
  const withTopics = await selfLandRuns(true);
  const bare = await selfLandRuns(false);
  assert.deepEqual(withTopics.canon.topics, [BE]);
  assert.equal(bare.canon, null);
  assert.ok(withTopics.runs > 0);
  assert.equal(withTopics.runs, bare.runs, 'done은 착지 때 센 값을 다시 쓴다');
});

test('k17 M3d 글: sum.canonEdited는 en·ko 둘 다 있고 en에는 한글이 없다', () => {
  const v = { files: ['.atrium/topics/a.md'], more: 2 };
  assert.equal(typeof TEXTS.en['sum.canonEdited'], 'function');
  assert.equal(typeof TEXTS.ko['sum.canonEdited'], 'function');
  assert.ok(!HANGUL.test(TEXTS.en['sum.canonEdited'](v)));
  assert.ok(TEXTS.ko['sum.canonEdited'](v).includes('.atrium/topics/a.md'));
});
