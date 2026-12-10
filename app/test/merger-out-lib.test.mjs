// 병합 봇(merger)을 판에서 걷은 뒤의 창 불변식. 병합은 워커가 atrium land로 스스로 착지하고, 카드 메뉴의 "착지 맡기기"는 판 API land.request를 부른다.
// 거절 시험마다 허용 짝을 둔다(남는 기능은 그대로).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ITEMS, navOf, pagesOf } from '../src/renderer/lib/settings-nav.js';
import { agentsOf, FALLBACK_AGENTS } from '../src/renderer/lib/agents.js';
import { botsOf } from '../src/renderer/lib/bots.js';
import { canAskMerge, canDiscard, discardChoices, discardBlock, headCandidates, landNote } from '../src/renderer/lib/quick-worktree.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const SRC = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(m?jsx?|css)$/.test(e.name) ? [path.join(dir, e.name)] : []));
const FILES = walk(SRC);
const read = (f) => fs.readFileSync(f, 'utf8');
const rel = (f) => path.relative(SRC, f).split(path.sep).join('/');

test('창 어디에도 판 API merger.*·merger 이벤트·merger 상태가 없다', () => {
  for (const f of FILES) {
    const s = read(f);
    assert.ok(!/['"`]merger\.[a-z]/i.test(s), rel(f) + ': merger.* API·이벤트·사전 열쇠');
    assert.ok(!/st\.merger|state\.merger|loadMerger|mergerIdsOf|mapMergers|mergerLines/.test(s), rel(f) + ': merger 상태');
    assert.ok(!/['"`]merge\.request['"`]/.test(s), rel(f) + ': 옛 이름 merge.request 대신 land.request');
  }
  assert.ok(!fs.existsSync(path.join(SRC, 'renderer', 'Merger.jsx')) && !fs.existsSync(path.join(SRC, 'renderer', 'lib', 'merger.js')));
  // 허용 짝: 착지 맡기기는 land.request를 부른다(실제·미리 보기)
  const q = read(path.join(SRC, 'renderer', 'QuickWorktree.jsx'));
  assert.match(q, /api\.call\('land\.request', \{ session: s\.sessionId \}\)/);
  assert.match(q, /api\.call\('land\.request', \{ session: s\.sessionId, dryRun: true \}\)/);
  assert.ok(!/merger_ask|merger_off|viaMerger|via === 'merger'/.test(q), '옛 오류 코드·merger 갈래 없음');
});

test('설정: 봇 표·찾기 목록에 병합 봇이 없고, 할 일 정리 봇은 그대로', () => {
  assert.deepEqual(FALLBACK_AGENTS.map((a) => a.id), ['todoTidy']);
  assert.ok(!ITEMS.some((x) => /merge/i.test(x.id) || /merger/.test([x.name, x.hint, x.note].join(' '))));
  assert.ok(ITEMS.some((x) => x.id === 'bot-todoTidy'), '허용 짝: 할 일 정리 봇 칸');
  const set = { todoTidyMode: 'on', todoTidyKind: 'claude', todoTidyModel: 'haiku', todoTidyEffort: 'low', mergerMode: 'on', mergerKind: 'claude' };
  assert.deepEqual(botsOf(null, set).map((b) => b.id), ['todoTidy']);
  assert.deepEqual(agentsOf([{ id: 'merge', dict: 'merger', ready: true, fields: [{ field: 'mode', key: 'mergerMode', default: 'ask' }] }], set), [], '옛 판의 병합 줄도 그리지 않는다');
  assert.ok(pagesOf(navOf(set, null, true)).includes('bots'));
  for (const d of [ko, en]) { assert.equal('merger' in d, false); assert.equal('merge' in d.bots.name, false); assert.ok(d.bots.name.todoTidy); }
});

test('착지 맡기기: merger ID 없이 보일 세션을 고른다, 알림 글 두 갈래', () => {
  const wt = { sessionId: 'w', kind: 'claude', git: { isWorktree: true, branch: 'worktree-w' } };
  assert.equal(canAskMerge.length, 1, 'merger ID 칸이 없다');
  assert.equal(canAskMerge(wt), true);
  assert.equal(canAskMerge({ ...wt, kind: 'shell' }), false);
  assert.equal(canAskMerge({ ...wt, git: { isWorktree: false, branch: 'dev' } }), false);
  assert.equal(canDiscard, canAskMerge);
  // 이름이 merger로 시작해도 보통 세션이다(옛 merger 세션도 보통 세션으로)
  assert.equal(canAskMerge({ ...wt, sessionId: 'merger-r-dev', name: 'merger-r-dev' }), true);
  const root = (name, o = {}) => ({ sessionId: name, name, workspaceKey: 'r', kind: 'claude', state: 'ready', parentSessionId: null, git: { isWorktree: false, branch: 'dev' }, ...o });
  assert.deepEqual(headCandidates([root('lead'), root('merger-r-dev')], 'r').map((s) => s.name).sort(), ['lead', 'merger-r-dev']);
  assert.equal(landNote({ via: 'session', name: 'w', branch: 'b', target: 'dev' })[0], 'quickWt.landAsked');
  assert.equal(landNote({ via: 'head', name: 'w', head: 'lead', branch: 'b', target: 'dev' })[0], 'quickWt.landCard');
  for (const d of [ko, en]) for (const k of ['landAsk', 'landHint', 'landHintShort', 'landAsked', 'landCard', 'landFailed', 'mergeBusy', 'mergeNothing']) assert.ok(d.quickWt[k], k);
  for (const d of [ko, en]) for (const k of ['mergeAsk', 'mergeAsked', 'mergerAsk', 'mergerOff', 'mergeHint', 'toHuman']) assert.equal(k in d.quickWt, false, k);
  assert.equal(en.quickWt.landAsk, 'Hand off landing'); assert.equal(ko.quickWt.landAsk, '착지 맡기기');
});

test('워크트리 치우기: 값·막기는 그대로, 판이 늘 직접 지운다(merger 갈래 없음)', () => {
  assert.deepEqual(discardChoices({ branch: 'worktree-a', ahead: 0, dirty: 0 }), { risky: false, keepBranch: false, hasBranch: true, needForce: false });
  assert.deepEqual(discardChoices({ branch: 'worktree-a', ahead: 2, dirty: 3 }), { risky: true, keepBranch: true, hasBranch: true, needForce: true });
  const v = { worktree: true, path: '/r/.claude/worktrees/a', branch: 'worktree-a', target: 'dev', ahead: 1, dirty: 0, via: 'board' };
  assert.equal(discardBlock(null), 'loading');
  assert.equal(discardBlock({ ...v, branch: 'dev' }), 'same_branch');
  assert.equal(discardBlock({ ...v, dirty: 2 }), 'force');
  assert.equal(discardBlock(v), null);
  for (const d of [ko, en]) { for (const k of ['viaMerger', 'viaBoard', 'handed', 'byBoard']) assert.equal(k in d.wtDiscard, false, k); assert.ok(d.wtDiscard.how); assert.ok(!/\{by\}/.test(d.wtDiscard.done)); }
});

test('사전 두 벌이 같은 열쇠(바뀐 묶음: quickWt·wtDiscard·bots)', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, x]) => (x && typeof x === 'object' ? keys(x, p + k + '.') : [p + k])).sort();
  for (const b of ['quickWt', 'wtDiscard', 'bots']) assert.deepEqual(keys(ko[b]), keys(en[b]), b);
});
