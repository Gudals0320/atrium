// k7 시험(검수 결함 1·2·3, P2 일부): --for 라우터가 경로 꼴 주제어(`know.query`, `session.*`, `v2.4`, `Eq.7`, `13.56MHz`)와 끝 파일 이름(`merger.mjs`)을
// 놓치지 않음, CLI가 --for 경로를 그 기계의 git 뿌리 기준 상대 경로로 보냄(원격 리눅스 워커 흉내), topic 인용의 축약 포인터를 실제 경로로 풀어 topiclink에 넣음.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refresh, search, route, closeAll } from '../src/know-core.mjs';
import { pointerResolver, topicPointers } from '../src/know-text.mjs';
import { forTargets } from '../src/for-targets.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k7-'));
const write = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const ctxOf = (root) => ({ root, key: root, dbFile: null, indexFile: path.join(tmp(), 'know', 'i.sqlite'), freshMs: 0 });
const TOPIC = (title, jur, now, extra = '') => `# ${title}\n관할: ${jur}\n\n## 지금 기준\n- ${now}\n${extra}\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n`;
const ptrs = (r) => r.results.map((x) => x.pointer);

function repo() {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, 'backend/src/merger.mjs', '// 병합\n');
  write(root, 'backend/src/hc/core.mjs', '// 터미널 코어\n');
  write(root, 'backend/src/api.mjs', '// api\n');
  write(root, '.atrium/topics/api.md', TOPIC('API', '`backend/src/api.mjs`, know.query, session.*, session.spawn', 'API 표'));
  write(root, '.atrium/topics/merger.md', TOPIC('병합', '`backend/src/merger.mjs`', 'merger가 합친다'));
  write(root, '.atrium/topics/terminal.md', TOPIC('터미널', '`backend/src/hc/**`', 'hc가 쥔다'));
  write(root, '.atrium/topics/research.md', TOPIC('플라즈마 모형', 'v2.4, Eq.7, 13.56MHz', '식 7을 쓴다'));
  return root;
}

test('k7 결함 1: 경로 꼴이라도 글로브에 안 맞으면 주제어·제목과 끝 파일 이름으로 넘어간다', () => {
  const o = { root: repo() };
  const one = (t) => route(o, { targets: [t] });
  for (const t of ['know.query', 'session.*', 'session.spawn', 'session.list']) assert.deepEqual(ptrs(one(t)), ['.atrium/topics/api.md'], t); // session.list는 관할 `session.*`의 *로
  assert.deepEqual(ptrs(one('sessionXlist')), [], '* 앞뒤 글자(점)는 그대로 맞춘다');
  for (const t of ['v2.4', 'Eq.7', '13.56MHz', 'eq.7']) assert.deepEqual(ptrs(one(t)), ['.atrium/topics/research.md'], t);
  const m = one('merger.mjs');
  assert.deepEqual(ptrs(m), ['.atrium/topics/merger.md'], '끝 파일 이름 → backend/src/merger.mjs를 관할하는 topic');
  assert.deepEqual(m.results[0].matched, [{ target: 'merger.mjs', item: '`backend/src/merger.mjs`' }]);
  assert.deepEqual(ptrs(one('hc/core.mjs')), ['.atrium/topics/terminal.md'], '꼬리 경로도');
  // 이미 맞던 것은 그대로: 글로브에 맞는 경로는 주제어로 넓히지 않는다
  assert.deepEqual(ptrs(one('backend/src/merger.mjs')), ['.atrium/topics/merger.md']);
  assert.deepEqual(ptrs(one('backend/src/hc/')), ['.atrium/topics/terminal.md'], '폴더');
  // 어디에도 없으면 unmatched
  const none = route(o, { targets: ['nothing.xyz', 'know.query'] });
  assert.deepEqual(none.unmatched, ['nothing.xyz']);
  assert.deepEqual(ptrs(none), ['.atrium/topics/api.md']);
});

test('k7 결함 2: --for 경로는 그 기계의 git 뿌리 기준 상대 경로(슬래시)로 간다 — 원격 리눅스 워커 흉내', () => {
  const have = new Set(['/home/u/wt/backend/src/state.mjs', '/home/u/wt/README.md', '/home/u/wt/backend/src', '/etc/hosts.conf']);
  const linux = { pathMod: path.posix, cwd: '/home/u/wt/backend', exists: (p) => have.has(p), gitTop: () => '/home/u/wt' };
  assert.deepEqual(forTargets([['src/state.mjs', '../README.md'], 'src/', 'know.query', '/etc/hosts.conf', 'no/such.mjs'], linux),
    ['backend/src/state.mjs', 'README.md', 'backend/src/', 'know.query', '/etc/hosts.conf', 'no/such.mjs']);
  assert.deepEqual(forTargets(['src/state.mjs'], { ...linux, gitTop: () => null }), ['src/state.mjs'], 'git이 아니면 원문 그대로');
  assert.deepEqual(forTargets([['a', 'b'], 'c', [], null, true, ' ']), ['a', 'b', 'c'], '여러 --for를 하나의 배열로');
  // 판 쪽: 이미 상대 경로면 relTarget이 건드리지 않는다(같은 결과)
  const o = { root: repo() };
  assert.deepEqual(ptrs(route(o, { targets: forTargets(['src/merger.mjs'], { ...linux, exists: () => true, cwd: '/home/u/wt/backend' }) })), ['.atrium/topics/merger.md']);
});

test('k7 결함 2: 실제 git 저장소의 하위 폴더에서 부른 CLI는 뿌리 기준 상대 경로를 보낸다(--for 여럿)', async () => {
  const bodies = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d));
    req.on('end', () => { bodies.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ result: { out: 'ok\n' } })); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const env = { ATRIUM_PORT: String(srv.address().port), ATRIUM_SESSION_ID: 's1', ATRIUM_SESSION_TOKEN: 'tok' };
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MTASK_') && !k.startsWith('ATRIUM_') && !k.startsWith('GIT_')));
  const root = repo();
  const cwd = path.join(root, 'backend');
  const run = (args) => new Promise((resolve) => execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), 'know', ...args], { cwd, env: { ...clean, ...env }, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));
  try {
    const r = await run(['--for', 'src/merger.mjs', '--for', 'src/hc/', 'know.query']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(bodies[0], { action: 'route', targets: ['backend/src/merger.mjs', 'backend/src/hc/', 'know.query'] });
  } finally { srv.close(); }
});

test('k7 사람 CLI: atrium.mjs도 --for 여럿을 모두 모아 같은 변환(forTargets)을 쓴다', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'bin', 'atrium.mjs'), 'utf8');
  assert.match(src, /x === '--for'/);
  assert.match(src, /forTargets\(\[fors\.length \? fors : flags\.for, words\]\)/);
  assert.ok(!/path\.resolve\(s\) \+/.test(src), '절대 경로로 부풀리지 않는다');
});

test('k7 결함 3: 축약 포인터를 원천 파일 목록으로 하나로 풀고, 모호하거나 없는 것·API 이름은 버린다', () => {
  const res = pointerResolver(['backend/src/state.mjs', 'backend/src/hc/core.mjs', 'backend/src/merger.mjs', 'backend/src/texts/merger.mjs', 'app/src/App.jsx', 'README.md']);
  assert.equal(res('backend/src/state.mjs'), 'backend/src/state.mjs');
  assert.equal(res('state.mjs'), 'backend/src/state.mjs');
  assert.equal(res('hc/core.mjs'), 'backend/src/hc/core.mjs');
  assert.equal(res('core.mjs'), 'backend/src/hc/core.mjs', '꼬리가 하나면');
  assert.equal(res('app.jsx'), 'app/src/App.jsx', '대소문자는 목록 쪽');
  assert.equal(res('merger.mjs'), null, '모호하면 버린다');
  assert.equal(res('memo.update'), null, 'API 이름');
  assert.equal(res('backend/src/remote'), 'backend/src/remote', '뿌리 폴더로 시작하는 폴더·git 밖 경로는 그대로');
  assert.equal(res('README.md'), 'README.md');
  const text = '# T\n관할: `backend/src/**`\n\n- `state.mjs:3` `memo.update` [hc/core.mjs:L2] `merger.mjs` `P12`\n';
  assert.deepEqual(topicPointers(text, res).map((p) => [p.target, p.a]), [['backend/src/state.mjs', 3], ['unit:P12', null], ['backend/src/hc/core.mjs', 2]]); // 백틱 다음 대괄호 차례
  assert.deepEqual(topicPointers(text).map((p) => p.target), ['state.mjs', 'memo.update', 'merger.mjs', 'unit:P12', 'hc/core.mjs'], '풀이 없이 부르면 예전 그대로');
});

test('k7 결함 3: topiclink가 축약 포인터로도 걸리고, 새 파일이 생기면 바뀌지 않은 topic의 인용도 다시 잇는다', () => {
  const root = tmp();
  write(root, 'backend/src/hc/core.mjs', '// wombatcore 터미널 코어 붙이기\nexport const x = 1;\n');
  write(root, '.atrium/topics/terminal.md', TOPIC('터미널', '`backend/src/hc/**`', 'hc가 쥔다 `hc/core.mjs:1` `fresh.mjs:1`'));
  const ctx = ctxOf(root);
  try {
    const r = search(ctx, { q: 'wombatcore', k: 5 });
    const hit = r.results.find((x) => x.pointer.startsWith('backend/src/hc/core.mjs'));
    assert.deepEqual(hit && hit.topics, ['.atrium/topics/terminal.md:L5'], '축약 `hc/core.mjs` → 정본 반영');
    // topic 글은 그대로, 인용된 파일이 새로 생긴다 → 다시 이어 꼬리표가 붙는다
    write(root, 'backend/src/fresh.mjs', '// koalafresh 새 모듈\nexport const y = 2;\n');
    const r2 = search(ctx, { q: 'koalafresh', k: 5 });
    const hit2 = r2.results.find((x) => x.pointer.startsWith('backend/src/fresh.mjs'));
    assert.deepEqual(hit2 && hit2.topics, ['.atrium/topics/terminal.md:L5']);
    // 같은 이름 파일이 하나 더 생기면 모호해져 빠진다
    write(root, 'app/fresh.mjs', '// 다른 것\n');
    const r3 = search(ctx, { q: 'koalafresh', k: 5 });
    assert.equal(r3.results.find((x) => x.pointer.startsWith('backend/src/fresh.mjs')).topics, undefined);
  } finally { closeAll(); }
});

// merge(k7+k8): 경로 꼴의 주제어 대조는 "경로가 아닌 입력"을 살리려는 것이다. 이 저장소에 실제로 있는 파일이 관할 글로브에 안 맞는다고 짧은 주제어(`pi`)의 부분 일치로
//   엉뚱한 topic에 걸리면 안 된다(doc-check uncovered_paths가 route의 unmatched를 빈틈으로 쓰므로 `pick.cjs`·`api-x.mjs`가 가려진다)
test('merge(k7+k8): 저장소에 있는 실제 파일은 글로브에 안 맞으면 주제어 부분 일치로 가지 않고 unmatched로 남는다', () => {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, 'app/launcher/pick.cjs', '// 고르기\n');
  write(root, 'backend/src/kinds.mjs', '// 종류\n');
  write(root, '.atrium/topics/kinds.md', TOPIC('다른 종류', 'pi, omo, `backend/src/kinds.mjs`', 'pi를 쓴다'));
  const o = { root };
  const r = route(o, { targets: ['app/launcher/pick.cjs', 'backend/src/kinds.mjs', 'pi'] });
  assert.deepEqual(r.unmatched, ['app/launcher/pick.cjs'], 'pick.cjs는 `pi`를 품었어도 파일이라 주제어로 안 간다');
  assert.deepEqual(ptrs(r), ['.atrium/topics/kinds.md']);
  assert.deepEqual(r.results[0].matched.map((m) => m.target).sort(), ['backend/src/kinds.mjs', 'pi'], '글로브·주제어로 맞은 것은 그대로');
  assert.deepEqual(route(o, { targets: ['pick.cjs'] }).unmatched, ['pick.cjs'], '끝 파일 이름으로 찾은 실제 파일이 관할 밖이어도 주제어로 가지 않는다');
});

test('정본 파일 이름과 그 낱말로도 찾고, 짧은 영문 주제어는 낱말 경계에서만 맞는다', () => {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, 'phone.md', '저장소의 다른 파일\n');
  write(root, '.atrium/topics/api-sessions.md', TOPIC('판 창구', 'session.*', '표'));
  write(root, '.atrium/topics/feature-session-map.md', TOPIC('맵', '연결 표지', '맵'));
  write(root, '.atrium/topics/process-phone.md', TOPIC('손전화', '손전화', '페이지'));
  write(root, '.atrium/topics/kinds.md', TOPIC('다른 종류', 'pi, omo', 'pi를 쓴다'));
  const one = (t, a = {}) => ptrs(route({ root }, { targets: [t], ...a }));
  assert.deepEqual(one('api-sessions'), ['.atrium/topics/api-sessions.md'], '`pi`가 api 안에서 맞지 않는다');
  assert.deepEqual(one('api-sessions.md'), ['.atrium/topics/api-sessions.md']);
  assert.deepEqual(one('session map'), ['.atrium/topics/feature-session-map.md']);
  assert.deepEqual(one('phone'), ['.atrium/topics/process-phone.md']);
  assert.deepEqual(one('phon'), [], '낱말의 일부는 아니다');
  assert.deepEqual(one('phone.md'), [], '저장소에 있는 파일은 경로다');
  assert.deepEqual(one('pi agent'), ['.atrium/topics/kinds.md']);
  assert.deepEqual(one('api-sessions', { globOnly: true }), [], '일 머리(globOnly)는 이름으로 짐작하지 않는다');
});

test('merge(k7+k8): 주제 정본이 없으면 route는 파일 목록·.ignore·know.json을 읽지 않는다(done 길의 꺼진 저장소 불변)', () => {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, 'backend/src/a.mjs', '// a\n');
  write(root, '.ignore', 'x\n');
  write(root, '.atrium/know.json', '{}');
  const seen = []; const orig = fs.readFileSync;
  fs.readFileSync = function (p, ...a) { seen.push(String(p)); return orig.call(this, p, ...a); };
  let r;
  try { r = route({ root }, { targets: ['backend/src/a.mjs', 'a.mjs', 'know.query'] }); } finally { fs.readFileSync = orig; }
  assert.equal(r.topics, 0);
  assert.deepEqual(r.unmatched, ['backend/src/a.mjs', 'a.mjs', 'know.query']);
  assert.deepEqual(seen.filter((p) => /(^|[\\/])(\.ignore|know\.json)$/.test(p)), []);
});
