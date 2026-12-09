// k22 시험(이슈 #22 M8): atrium know --usage의 흐름 지표(know.mjs usageFlow).
// 지어 만든 usage 기록(세션 둘, 단위 둘)으로 route 뒤 열람·찾기, 30분 경계, 다른 세션, 옛 기록, 깨진 줄, en 출력과 --json을 본다. 시각은 기록에 박아 둔다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KnowService, usageFlow, usageRecordsOf, routeTopicsOf, FLOW_FOLLOW_MS } from '../src/know.mjs';
import { TEXTS as KNOW } from '../src/texts/know.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const T0 = Date.parse('2026-12-01T00:00:00Z');
const MIN = 60000;
const at = (ms) => new Date(T0 + ms).toISOString();
const S1 = { name: 'w-one', id: 's1' };
const S2 = { name: 'w-two', id: 's2' };
const API = '.atrium/topics/api.md'; const KN = '.atrium/topics/know.md'; const UI = '.atrium/topics/ui.md';
const rec = (o) => ({ workspace: 'ws', opts: {}, total: 10, ms: 1, ...o });

// 세션 s1(단위 U1)과 s2(단위 U2), 지휘 세션 기록 하나(단위 없음)
const FIXTURE = [
  rec({ t: at(0), session: S1, unit: 'U1', cmd: 'route', q: 'backend/src/api.mjs', tree: 'worktree', pointers: [{ p: API, chars: 5, hinted: 'task' }, { p: KN, chars: 5, hinted: false }] }),
  rec({ t: at(1 * MIN), session: S2, unit: 'U2', cmd: 'route', q: 'app/x.js', tree: 'main', pointers: [] }),
  rec({ t: at(5 * MIN), session: S1, unit: 'U1', cmd: 'open', q: API + ':1-40', pointers: [{ p: API + ':1-40', chars: 50, hinted: false }] }), // 센다(open)
  rec({ t: at(6 * MIN), session: S2, unit: 'U2', cmd: 'open', q: API + ':1-40', pointers: [{ p: API + ':1-40', chars: 50, hinted: false }] }), // 안 센다: s2의 route는 비었다(s1의 route는 다른 세션)
  rec({ t: at(7 * MIN), session: S1, unit: 'U1', cmd: 'open', q: API, error: 'bad_request', pointers: [], total: 0 }), // 안 센다: 실패
  rec({ t: at(10 * MIN), session: S1, unit: 'U1', cmd: 'search', q: 'canon slot', pointers: [{ p: KN + ':5-9', chars: 40, hinted: 'hint' }, { p: 'backend/src/know.mjs:1-3', chars: 30, hinted: false }] }), // 센다(search)
  rec({ t: at(12 * MIN), session: S1, unit: 'U1', cmd: 'search', q: 'other', pointers: [{ p: 'docs/x.md:1-2', chars: 20, hinted: 'task' }] }), // 안 센다: route의 topic이 아니다
  rec({ t: at(20 * MIN), session: S2, unit: 'U2', cmd: 'route', q: 'app/ui.js', tree: 'main', pointers: [{ p: UI, chars: 5, hinted: 'hint' }] }),
  rec({ t: at(20 * MIN + 29 * MIN + 59000), session: S2, unit: 'U2', cmd: 'open', q: UI, pointers: [{ p: UI, chars: 60, hinted: 'hint' }] }), // 센다: 29분 59초
  rec({ t: at(20 * MIN + 30 * MIN + 1000), session: S2, unit: 'U2', cmd: 'open', q: UI, pointers: [{ p: UI, chars: 60, hinted: 'hint' }] }), // 안 센다: 30분 1초
  rec({ t: at(21 * MIN), session: { name: 'lead', id: 'L' }, unit: null, cmd: 'search', q: 'ui', pointers: [{ p: UI + ':1-2', chars: 9 }] }), // 지휘: 다른 세션, 단위 없음
];
const EXPECTED = {
  routes: 3, routesEmpty: 1, routesMain: 2, routeThenOpen: 2, routeThenSearch: 1,
  byUnit: [{ unit: 'U1', calls: 5, hint: 1, task: 2, fresh: 3 }, { unit: 'U2', calls: 5, hint: 3, task: 0, fresh: 1 }],
};
// unit·pointers·tree가 없는 옛 기록 셋(P388·k18 전)
const OLD = [
  { t: at(-60 * MIN), session: { name: 'old' }, workspace: 'ws', cmd: 'search', q: 'x', total: 3 },
  { t: at(-50 * MIN), session: { name: 'old' }, workspace: 'ws', cmd: 'route', q: 'y', total: 3 },
  { t: at(-40 * MIN), session: { name: 'old' }, workspace: 'ws', cmd: 'open', q: API, total: 3 },
];

test('k22 M8: 세션 둘·단위 둘 기록에서 usageFlow가 고정된 수를 낸다(기록 순서와 무관)', () => {
  assert.deepEqual(usageFlow(FIXTURE), EXPECTED);
  assert.deepEqual(usageFlow([...FIXTURE].reverse()), EXPECTED, '시각순으로 본다');
  assert.deepEqual(routeTopicsOf(FIXTURE[0]), [API, KN]);
  assert.deepEqual(routeTopicsOf(FIXTURE[2]), [], 'route가 아닌 기록');
});

test('k22 M8: followMs 경계 - route 뒤 29분 59초의 open은 세고 30분 1초의 open은 세지 않는다', () => {
  const route = rec({ t: at(0), session: S1, cmd: 'route', pointers: [{ p: API }] });
  const openAt = (ms) => rec({ t: at(ms), session: S1, cmd: 'open', q: API, pointers: [{ p: API }] });
  const searchAt = (ms) => rec({ t: at(ms), session: S1, cmd: 'search', q: 'x', pointers: [{ p: API + ':3-4' }] });
  assert.equal(FLOW_FOLLOW_MS, 30 * MIN);
  assert.equal(usageFlow([route, openAt(29 * MIN + 59000)]).routeThenOpen, 1);
  assert.equal(usageFlow([route, openAt(30 * MIN + 1000)]).routeThenOpen, 0);
  assert.equal(usageFlow([route, searchAt(29 * MIN + 59000)]).routeThenSearch, 1);
  assert.equal(usageFlow([route, searchAt(30 * MIN + 1000)]).routeThenSearch, 0);
  assert.equal(usageFlow([route, openAt(-1000)]).routeThenOpen, 0, 'route 앞의 open은 세지 않는다');
  assert.equal(usageFlow([route, openAt(5 * MIN)], { followMs: 4 * MIN }).routeThenOpen, 0, 'followMs를 주입할 수 있다');
});

test('k22 M8: 다른 세션의 open·search는 세지 않는다', () => {
  const route = rec({ t: at(0), session: S1, cmd: 'route', pointers: [{ p: API }] });
  const f = usageFlow([route, rec({ t: at(MIN), session: S2, cmd: 'open', q: API, pointers: [{ p: API }] }), rec({ t: at(MIN), session: S2, cmd: 'search', pointers: [{ p: API }] })]);
  assert.equal(f.routeThenOpen, 0); assert.equal(f.routeThenSearch, 0);
  assert.equal(usageFlow([route, rec({ t: at(MIN), session: null, cmd: 'open', q: API })]).routeThenOpen, 0, '세션 없는 기록(사람)도 세지 않는다');
});

test('k22 M8: unit·pointers·tree 없는 옛 기록 셋을 섞어도 던지지 않는다', () => {
  const f = usageFlow([...OLD, ...FIXTURE]);
  assert.deepEqual(f, { ...EXPECTED, routes: 4, routesEmpty: 2 });
  assert.doesNotThrow(() => usageFlow([null, 7, 'x', {}, { cmd: 'route' }, { cmd: 'open', session: S1 }]));
  assert.deepEqual(usageFlow(undefined), { routes: 0, routesEmpty: 0, routesMain: 0, routeThenOpen: 0, routeThenSearch: 0, byUnit: [] });
});

test('k22 M8: usage 집계가 깨진 줄만 건너뛰고 흐름을 낸다. en 출력에 한글이 없고 --json은 flow를 그대로 낸다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k22-flow-'));
  const k = new KnowService({}, { dataDir: dir, worker: false });
  try {
    fs.mkdirSync(path.dirname(k.usageFile), { recursive: true });
    const lines = FIXTURE.map((r) => JSON.stringify(r));
    lines.splice(3, 0, '{"t":"2026-12-01T00:02:00Z","cmd":"route",'); // 깨진 JSON 줄
    fs.writeFileSync(k.usageFile, lines.join('\n') + '\n');
    assert.equal(usageRecordsOf(fs.readFileSync(k.usageFile, 'utf8')).length, FIXTURE.length);
    const en = k.usageVerb({}, 'en');
    assert.deepEqual(en.usage.flow, EXPECTED);
    const flowLine = KNOW.en.usageFlow({ routes: 3, empty: 1, main: 2, open: 2, search: 1, mins: 30 });
    assert.ok(en.out.split('\n').includes(flowLine), 'en 흐름 줄');
    assert.ok(en.out.split('\n').includes(KNOW.en.usageUnitRow(EXPECTED.byUnit[0])), 'en 단위 줄');
    assert.equal(HANGUL.test(en.out), false, 'en 출력에 한글이 없다');
    const ko = k.usageVerb({}, 'ko');
    assert.ok(ko.out.split('\n').includes(KNOW.ko.usageFlow({ routes: 3, empty: 1, main: 2, open: 2, search: 1, mins: 30 })));
    assert.deepEqual(JSON.parse(k.usageVerb({ json: true }, 'en').out).flow, EXPECTED);
    assert.equal(k.usage({ since: '2999-01-01' }).flow.routes, 0, '--since 밖 기록은 흐름에도 없다');
  } finally { await k.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
