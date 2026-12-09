// k22 시험(이슈 #22 M8b): canon-reads 도구. 합성 픽스처(fixtures/k22-reads: 단위 배열, usage.jsonl, Claude 기록과 하위 에이전트 기록, 메시지뿐인 Codex rollout)로
// (a) Read 도구·셸 cat·하위 에이전트 기록의 Read는 read (b) git diff·Glob·Grep 경로는 read가 아니고 pathOnly (c) --for만 부른 단위는 route_only
// (d) canon 빈 단위·기록 없는 단위는 unmeasurable (e) 단위 기간 밖 줄과 메시지뿐인 Codex 기록은 0 (f) 같은 메시지 id 두 줄은 한 번
// (g) know 왕복 몫이 정의대로 (h) 같은 입력의 출력이 바이트 동일 (i) 출력에 픽스처의 세션 id·경로·대화 글이 없다.
// CLI는 임시 board.db(work_units·unit_tries만, store-units.mjs UNITS_SCHEMA)와 임시 데이터·projects 폴더로 돌린다. 고정 시각, git 없음
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { UNITS_SCHEMA, UNITS_COLUMNS } from '../src/store-units.mjs';
import { usageRecordsOf } from '../src/know.mjs';
import { canonReadsOf, shellHits, formatJson, formatText } from '../tools/canon-reads.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FX = path.join(HERE, 'fixtures', 'k22-reads');
const TOOL = path.join(HERE, '..', 'tools', 'canon-reads.mjs');
const NOW = Date.parse('2026-01-02T00:00:00Z');
const units = JSON.parse(fs.readFileSync(path.join(FX, 'units.json'), 'utf8'));
const kinds = JSON.parse(fs.readFileSync(path.join(FX, 'kinds.json'), 'utf8'));
const usageText = fs.readFileSync(path.join(FX, 'usage.jsonl'), 'utf8');
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n');
const sessionIds = [...new Set(units.flatMap((u) => u.tries.map((t) => t.sessionId)))];

// 픽스처 → transcripts(시도 세션 id → { kind, files }). 기록 파일이 없는 세션은 넣지 않는다
function fixtureTranscripts() {
  const out = {};
  for (const sid of sessionIds) {
    if (kinds[sid] === 'codex') { const f = fs.readdirSync(path.join(FX, 'codex')).find((n) => n.endsWith(`${sid}.jsonl`)); if (f) out[sid] = { kind: 'codex', files: [lines(path.join(FX, 'codex', f))] }; continue; }
    const main = path.join(FX, 'claude', `${sid}.jsonl`);
    if (!fs.existsSync(main)) continue;
    const sub = path.join(FX, 'claude', sid, 'subagents');
    const subs = fs.existsSync(sub) ? fs.readdirSync(sub).sort().map((n) => lines(path.join(sub, n))) : [];
    out[sid] = { kind: 'claude', files: [lines(main), ...subs] };
  }
  return out;
}
const run = () => canonReadsOf({ units, usage: usageRecordsOf(usageText), transcripts: fixtureTranscripts(), now: NOW });
const byId = (r) => Object.fromEntries(r.perUnit.map((p) => [p.id, p]));

test('k22 M8b: Read 도구, 셸 cat, 하위 에이전트 기록의 Read는 read이고 git diff·Glob·Grep 경로는 pathOnly다', () => {
  const p = byId(run());
  assert.equal(p['u-k22-01'].class, 'read'); // Read 도구(절대 경로, 역빗금)
  assert.equal(p['u-k22-02'].class, 'read'); // cat | head
  assert.equal(p['u-k22-03'].class, 'read'); // 하위 에이전트 기록의 Read
  assert.equal(p['u-k22-04'].class, 'unread');
  assert.equal(p['u-k22-04'].pathOnly, true);
  assert.equal(p['u-k22-01'].pathOnly, false);
});

test('k22 M8b: --for만 부른 단위는 route_only, canon 빈 단위와 기록 없는 단위는 unmeasurable', () => {
  const p = byId(run());
  assert.equal(p['u-k22-05'].class, 'route_only');
  assert.deepEqual([p['u-k22-06'].class, p['u-k22-06'].why], ['unmeasurable', 'noCanon']);
  assert.deepEqual([p['u-k22-07'].class, p['u-k22-07'].why, p['u-k22-07'].cost], ['unmeasurable', 'noTranscript', null]);
});

test('k22 M8b: 단위 기간 밖 줄과 메시지뿐인 Codex 기록은 0이고, 같은 메시지 id 두 줄은 한 번 센다', () => {
  const p = byId(run());
  assert.equal(p['u-k22-09'].class, 'unread'); // 기간 앞의 Read, 뒤의 cat은 세지 않는다
  assert.deepEqual(p['u-k22-09'].cost, { responses: 1, knowTrips: 0, input: 6, cacheRead: 60, cacheWrite: 0, output: 6, paid: 12, knowPaid: 0, knowShare: 0 });
  assert.equal(p['u-k22-08'].kind, 'codex');
  assert.equal(p['u-k22-08'].class, 'unread'); // 사용자 메시지 안의 경로는 읽음이 아니다
  assert.equal(p['u-k22-08'].pathOnly, false);
  assert.deepEqual(p['u-k22-08'].cost, { responses: 0, knowTrips: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, paid: 0, knowPaid: 0, knowShare: null });
  assert.deepEqual(p['u-k22-01'].cost, { responses: 2, knowTrips: 0, input: 15, cacheRead: 900, cacheWrite: 20, output: 45, paid: 80, knowPaid: 0, knowShare: 0 });
});

test('k22 M8b: know 왕복 몫 = know 결과를 받은 바로 다음 응답들의 (입력+캐시 쓰기+출력) / 단위 전체의 같은 합, 캐시 읽기는 따로', () => {
  const p = byId(run());
  // 응답 b1(know를 부른 응답: 100+200+150 = 450) → know 결과 → b2(know 왕복: 10+300+40 = 350) → b3(5+0+100 = 105).
  //   합 450+350+105 = 905, 몫 350 / 905. b1과 b2의 합이 달라, 부른 응답을 왕복으로 세면(450 / 905) 떨어진다
  assert.deepEqual(p['u-k22-02'].cost, { responses: 3, knowTrips: 1, input: 115, cacheRead: 6000, cacheWrite: 500, output: 290, paid: 905, knowPaid: 350, knowShare: 350 / 905 });
  assert.equal(p['u-k22-05'].cost.knowTrips, 1);
});

test('k22 M8b: 요약은 분모·정본 줄 유무·--for 부른 수·종류별 수를 낸다', () => {
  const s = run().summary;
  assert.deepEqual(s.counts, { read: 3, route_only: 1, unread: 3, unmeasurable: 2 });
  assert.equal(s.denominator, 7);
  assert.deepEqual(s.unmeasurableWhy, { noCanon: 1, otherKind: 0, noTranscript: 1 });
  assert.deepEqual(s.pathOnly, { units: 1, notRead: 1 });
  assert.deepEqual(s.canonLine.received, { units: 3, read: 2, route_only: 1, unread: 0, unmeasurable: 0, forCalled: 2 });
  assert.equal(s.canonLine.notReceived.units, 6);
  assert.deepEqual(s.byKind.codex, { read: 0, route_only: 0, unread: 1, unmeasurable: 0 });
  assert.equal(s.cost.units, 8);
  assert.equal(s.cost.median.knowShare, 0);
});

test('k22 M8b: 셸 명령 판정 - 내용을 내는 명령의 인자만 read, 따옴표 안 스크립트도 본다', () => {
  const canon = ['.atrium/topics/alpha.md'];
  assert.deepEqual(shellHits('powershell -Command "Get-Content .atrium\\topics\\alpha.md -TotalCount 40"', canon), { read: true, pathOnly: false });
  assert.deepEqual(shellHits("sed -n '1,40p' .atrium/topics/alpha.md", canon), { read: true, pathOnly: false });
  assert.deepEqual(shellHits("sed -i 's/a/b/' .atrium/topics/alpha.md", canon), { read: false, pathOnly: true });
  assert.deepEqual(shellHits('type .atrium\\topics\\alpha.md', canon), { read: true, pathOnly: false });
  assert.deepEqual(shellHits('atrium know open .atrium/topics/alpha.md:3-9', canon), { read: true, pathOnly: false });
  assert.deepEqual(shellHits('rg synthetic .atrium/topics/alpha.md', canon), { read: false, pathOnly: true });
  assert.deepEqual(shellHits('cat .atrium/topics/beta.md', canon), { read: false, pathOnly: false });
});

// 출력에 픽스처의 세션 id·단위 id·경로·대화 글이 없다(I9)
function assertClean(out, extra = []) {
  for (const s of [...sessionIds, ...units.map((u) => u.id), 'synthetic', 'alpha.md', 'beta.md', '.atrium', 'X:\\', FX, ...extra]) assert.equal(out.includes(s), false, `output leaks ${s}`);
}

test('k22 M8b: 같은 입력의 출력이 바이트 동일하고 건수·비율·중앙값만 담는다', () => {
  const a = formatJson(run().summary); const b = formatJson(run().summary);
  assert.equal(a, b);
  assert.equal(formatText(run().summary), formatText(run().summary));
  assertClean(a); assertClean(formatText(run().summary));
});

// 임시 판: board.db(work_units·unit_tries만) + data/know/usage.jsonl + projects/<폴더>/<세션>.jsonl(하위 에이전트 포함)
function tempBoard() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22r-'));
  const db = new DatabaseSync(path.join(root, 'board.db'));
  db.exec(UNITS_SCHEMA);
  for (const [col, type] of Object.entries(UNITS_COLUMNS.work_units)) db.exec(`ALTER TABLE work_units ADD COLUMN ${col} ${type}`);
  const iu = db.prepare("INSERT INTO work_units (id, from_session, to_session, origin, spec, status, created_at, closed_at, meta) VALUES (?, 'lead', ?, 'child', 'synthetic spec', 'done', ?, ?, ?)");
  const it = db.prepare('INSERT INTO unit_tries (id, unit_id, session_id, header, started_at, ended_at, result) VALUES (?, ?, ?, 1, ?, ?, ?)');
  units.forEach((u, i) => { iu.run(u.id, u.tries[0].sessionId, u.createdAt, u.closedAt, JSON.stringify(u.meta)); u.tries.forEach((t, j) => it.run(`t${i}-${j}`, u.id, t.sessionId, t.startedAt, t.endedAt, 'ok')); });
  db.close();
  fs.mkdirSync(path.join(root, 'data', 'know'), { recursive: true });
  fs.copyFileSync(path.join(FX, 'usage.jsonl'), path.join(root, 'data', 'know', 'usage.jsonl'));
  const proj = path.join(root, 'projects', 'X--synthetic-repo');
  fs.cpSync(path.join(FX, 'claude'), proj, { recursive: true });
  return root;
}
const listAll = (d) => fs.readdirSync(d, { recursive: true }).map(String).sort();
const cli = (args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });

test('k22 M8b: CLI는 임시 board.db를 읽기만 하고 네 분류 수를 낸다(Codex 세션은 판 기록이 없어 Claude로 찾다가 unmeasurable)', () => {
  const root = tempBoard();
  const before = listAll(root);
  const args = ['--db', path.join(root, 'board.db'), '--data', path.join(root, 'data'), '--claude-projects', path.join(root, 'projects'), '--codex-home', path.join(root, 'codex'), '--since', '2026-01-01T00:00:00Z', '--until', '2026-01-02T00:00:00Z', '--json'];
  const r1 = cli(args); const r2 = cli(args);
  assert.equal(r1.status, 0, r1.stderr);
  assert.equal(r1.stdout, r2.stdout);
  const s = JSON.parse(r1.stdout);
  assert.deepEqual(s.counts, { read: 3, route_only: 1, unread: 2, unmeasurable: 3 });
  assert.deepEqual(s.unmeasurableWhy, { noCanon: 1, otherKind: 0, noTranscript: 2 });
  assertClean(r1.stdout, [root]);
  assertClean(cli(args.slice(0, -1)).stdout, [root]);
  assert.deepEqual(listAll(root), before); // 새 파일 없음(-journal·-wal 없음)
  fs.rmSync(root, { recursive: true, force: true });
});

test('k22 M8b: --db가 없는 경로면 0이 아닌 종료 코드와 오류 한 줄, 아무 파일도 만들지 않는다', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22r-'));
  const r = cli(['--db', path.join(root, 'missing', 'board.db'), '--data', path.join(root, 'data'), '--since', '2026-01-01T00:00:00Z', '--until', '2026-01-02T00:00:00Z', '--json']);
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr.trimEnd().split('\n').length, 1);
  assert.deepEqual(listAll(root), []);
  const bad = cli(['--db', path.join(root, 'board.db'), '--since', 'yesterday']);
  assert.notEqual(bad.status, 0);
  assert.equal(bad.stderr.trimEnd().split('\n').length, 1);
  assert.deepEqual(listAll(root), []);
  fs.rmSync(root, { recursive: true, force: true });
});
