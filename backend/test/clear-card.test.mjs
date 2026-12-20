// clear-card(일 uccb6e8): /clear·압축 뒤 신원 카드(2026-12-20 사용자 "clear를 자주 쓰는데 아트리움 정체성을 새 세션이 잘 파악하나?", 부모 승인).
// 불변식: ① 판 세션 설정의 SessionStart hook은 matcher clear|compact인 command 하나(resume·startup 없음), 판 node로 판 플러그인 폴더의 session-card.mjs를 부른다.
//   ② 카드 글은 세션 언어(en에 한글 없음), 나·상위(없으면 "없음", 알려진 지휘 세션이면 한 마디)·역할·동료·하위·열린 일·맡긴 일·대기 카드·끝줄, 빈 칸은 줄째 뺀다, 상한 1200자.
//   ③ 스크립트는 판이 답하지 않거나 토큰이 없으면 정적 한 줄만 찍고 exit 0(세션 시작을 막지 않는다). 압축이면 카드 뒤에 압축 알림(compact-notice.md)을 그대로 붙인다.
//   ④ 옛 세션 설정의 압축만 hook(P443)은 깨우기·되살리기(fillSessionHooks)·설정 새로 고침(refreshSettings) 때 카드 hook으로 바뀐다. 사용자 SessionStart hook과 판이 쓰지 않은 파일은 그대로. SDK 세션은 그대로.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { writeBoardPlugin, writeSessionSettings, cardHook, compactHook, upgradeCardHook, fillSessionHooks, CARD_MATCHER, SESSION_CARD_SCRIPT } from '../src/launch.mjs';
import { renderCard, cardData, cardVerb, CARD_MAX, cardFallback } from '../src/session-card.mjs';
import { briefText } from '../src/texts/brief.mjs';
import { Branch } from '../src/branch.mjs';

const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), 'clear-card-' + p + '-'));
const LANGS = ['ko', 'en'];

const worker = () => ({
  me: { name: 'clear-card', kind: 'claude', model: 'claude-opus-5-5 high', ws: 'atrium', wt: 'clear-card', branch: 'worktree-clear-card' },
  parent: { name: 'atrium-head-2', state: 'working', closed: false }, lead: false, peers: [], children: [], roles: [],
  item: { id: 'uccb6e8', spec: '지시서대로 신원 카드를 만든다', from: 'atrium-head-2', memo: 'E:/w/.atrium/progress/clear-card-uccb6e8.md' }, queued: 0, given: [], cards: { decide: 0, todo: 0 },
});
const lead = (n = 4) => ({
  me: { name: 'head', kind: 'claude', model: 'claude-opus-5-5 high', ws: 'atrium', wt: null, branch: 'dev' },
  parent: null, lead: true, peers: [{ name: 'p1', state: 'idle' }], roles: [{ dir: 'in', role: 'moderator', name: 'mod' }],
  children: Array.from({ length: n }, (_, i) => ({ name: 'w' + i, role: '워커', state: i % 2 ? 'sleeping' : 'working' })),
  item: null, queued: 0, given: Array.from({ length: n }, (_, i) => 'w' + i), cards: { decide: 1, todo: 2 },
});

test('clear-card ② 카드 글: 하위 워커·리드, 빈 칸은 뺀다, en에 한글 없음', () => {
  const ko = renderCard(worker(), 'ko', 'clear');
  assert.ok(ko.startsWith('[Atrium] '), '판 알림 머리');
  for (const s of ['@clear-card', 'claude-opus-5-5 high', '워크스페이스 atrium', '워크트리 clear-card', '브랜치 worktree-clear-card', '상위: @atrium-head-2(working)', 'atrium done', 'uccb6e8', '진행 메모 E:/w/.atrium/progress/clear-card-uccb6e8.md']) assert.ok(ko.includes(s), s);
  assert.ok(ko.trim().endsWith('atrium me / atrium item / atrium items'), '끝줄');
  for (const s of ['동료:', '하위:', '역할:', '맡겨 둔', '대기 중인', '지휘 세션']) assert.ok(!ko.includes(s), '빈 칸은 줄째 뺀다: ' + s);
  const kl = renderCard(lead(), 'ko', 'clear');
  for (const s of ['상위: 없음', '지휘 세션', '역할: @mod의 moderator', '동료: @p1(idle)', '하위: @w0 워커(working)', '@w1 워커(sleeping)', '열린 일: 없음', '맡겨 둔 열린 하위 일: 4개', '결정 1', '할 일 2']) assert.ok(kl.includes(s), s);
  const el = renderCard(lead(), 'en', 'clear');
  assert.ok(!HANGUL.test(el), 'en 카드에 한글이 없다(역할 낱말 워커 → worker)');
  for (const s of ['Parent: none', 'lead session', 'Roles: moderator of @mod', '@w0 worker (working)', 'Open task: none', 'Open tasks you delegated: 4', '1 decision', '2 to-dos']) assert.ok(el.includes(s), s);
  assert.ok(!renderCard({ ...lead(), lead: false }, 'ko').includes('지휘 세션'), '판이 모르면 지휘 한 마디 없음');
  assert.ok(renderCard({ ...worker(), roles: [{ dir: 'out', role: 'moderator', name: 'm' }] }, 'en').includes('your moderator is @m'));
  const modded = renderCard({ ...worker(), parent: { name: 'mod', state: 'idle', closed: false, role: 'moderator' } }, 'ko');
  assert.ok(modded.includes('역할: @mod의 moderator'), '상위가 잡은 역할(워커 아님)은 역할 줄에');
  assert.ok(modded.includes('상위: @mod(idle) — 끝나면 @mod에게 보고한다') && !modded.includes('하위 워커'), '그때 상위 줄은 하위 워커라 하지 않는다');
  assert.ok(!renderCard({ ...worker(), parent: { name: 'p', state: 'idle', closed: false, role: '워커' } }, 'ko').includes('역할:'), '기본 워커 역할은 다시 쓰지 않는다');
  assert.ok(renderCard(worker(), 'ko', 'compact').includes('압축 뒤') && renderCard(worker(), 'en', 'compact').includes('after compaction'));
});

test('clear-card ② 상한 1200자: 목록을 줄이고, 그래도 넘으면 자르되 끝줄은 남긴다', () => {
  for (const lang of LANGS) {
    const big = lead(40);
    const s = renderCard(big, lang);
    assert.ok(s.length <= CARD_MAX, lang + ' ' + s.length);
    assert.ok(s.includes(lang === 'ko' ? '외 ' : ' more'), '줄인 목록의 나머지 수');
    const huge = { ...big, item: { id: 'u1', spec: 'x'.repeat(80), from: 'h', memo: 'C:/' + 'd/'.repeat(800) + 'm.md' } };
    const h = renderCard(huge, lang);
    assert.ok(h.length <= CARD_MAX, lang + ' 자른 길이 ' + h.length);
    assert.ok(h.trim().endsWith('atrium me / atrium item / atrium items'));
  }
  assert.equal(CARD_MAX, 1200);
});

test('clear-card ② cardData: 판 값(me·item·items·결정 카드·문서 지휘)에서 재료를 모은다', () => {
  const s = { sessionId: 's1' };
  const fake = (parent) => ({
    me: () => ({ me: { name: 'n', kind: 'claude', model: 'm', effort: 'high', workspace: 'ws', worktree: null, branch: 'dev' }, parent, peers: [], children: [{ name: 'k', role: '워커', state: 'idle' }], roles: [] }),
    units: { item: () => ({ item: { id: 'u1', spec: '\n첫 줄\n둘째', from: 'p', progress: { path: 'P.md' } }, queued: 2 }), items: () => ({ items: [{ status: 'open', to: 'k' }, { status: 'done', to: 'z' }, { status: 'open', to: null }] }) },
    decisions: { activeOpen: () => [{ kind: 'decide' }, { kind: 'do' }, { kind: 'check' }, { kind: 'guard' }] },
    docs: { onRoot: () => 'R', isLead: () => true },
  });
  const d = cardData(fake(null), s);
  assert.equal(d.me.model, 'm high');
  assert.deepEqual(d.item, { id: 'u1', spec: '첫 줄', from: 'p', memo: 'P.md' });
  assert.equal(d.queued, 2);
  assert.deepEqual(d.given, ['k'], '열린 맡긴 일만');
  assert.deepEqual(d.cards, { decide: 1, todo: 2 }, '판 폭주 카드(guard)는 세지 않는다');
  assert.equal(d.lead, true);
  assert.equal(cardData(fake({ name: 'p', state: 'idle' }), s).lead, false, '상위가 있으면 지휘 한 마디 없음');
  const v = cardVerb(fake(null), s, { source: 'compact' }, 'en');
  assert.equal(v.source, 'compact'); assert.equal(v.chars, v.text.length); assert.ok(!HANGUL.test(v.text.replace('첫 줄', '')));
  assert.equal(cardVerb(fake(null), s, { source: 'resume' }, 'ko').source, 'clear', '모르는 source는 clear');
});

test('clear-card ① 세션 설정의 SessionStart hook: matcher clear|compact command 하나(resume·startup 없음)', () => {
  const dir = tmp('settings');
  try {
    const plug = writeBoardPlugin({ dir: path.join(dir, '판 데이터 dir', 'plugin'), lang: 'ko' });
    assert.ok(plug.sessionCardScript.endsWith('/session-card.mjs'));
    assert.equal(fs.readFileSync(plug.sessionCardScript, 'utf8'), SESSION_CARD_SCRIPT);
    for (const lang of LANGS) { const p = writeBoardPlugin({ dir: path.join(dir, lang), lang }); assert.equal(fs.readFileSync(path.join(dir, lang, 'session-card-fallback.md'), 'utf8'), cardFallback(lang) + '\n'); assert.ok(p.sessionCardScript); }
    assert.ok(!HANGUL.test(cardFallback('en')));
    const f = path.join(dir, 's1.json');
    const card = { node: process.execPath, script: plug.sessionCardScript };
    writeSessionSettings({ hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: 's1', file: f, compactNotice: { node: process.execPath, script: plug.compactNoticeScript }, sessionCard: card });
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(j.hooks.SessionStart.length, 1);
    const ss = j.hooks.SessionStart[0];
    assert.equal(ss.matcher, 'clear|compact'); assert.equal(CARD_MATCHER, 'clear|compact');
    const re = new RegExp('^(?:' + ss.matcher + ')$');
    assert.ok(re.test('clear') && re.test('compact') && !re.test('resume') && !re.test('startup'), 'resume·startup에는 넣지 않는다');
    assert.deepEqual(ss.hooks, [{ type: 'command', command: `"${process.execPath.replace(/\\/g, '/')}" "${plug.sessionCardScript}"`, timeout: 5 }]);
    assert.ok(j.hooks.UserPromptSubmit[0].hooks[0].type === 'http', 'http hook은 그대로');
    // 카드 값이 없으면(판 플러그인 전) P443 압축 알림 그대로
    writeSessionSettings({ hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: 's1', file: f, compactNotice: { node: process.execPath, script: plug.compactNoticeScript } });
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).hooks.SessionStart[0].matcher, 'compact');
    assert.equal(cardHook(null), null); assert.equal(cardHook({ node: 'n' }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// 스크립트를 판 node로 돌린다(Claude Code가 hook 명령을 돌리듯 stdin에 hook 입력 JSON)
function runScript(script, input, env) {
  return new Promise((resolve) => {
    const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ATRIUM_') && !k.startsWith('MTASK_')));
    const t0 = Date.now();
    const c = spawn(process.execPath, [script], { env: { ...base, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    c.stdout.setEncoding('utf8'); c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
    c.on('close', (code) => resolve({ code, out, err, ms: Date.now() - t0 }));
    c.stdin.end(JSON.stringify(input));
  });
}
function fakeBoard(handler) {
  return new Promise((resolve) => { const srv = http.createServer(handler); srv.listen(0, '127.0.0.1', () => resolve(srv)); });
}

test('clear-card ③ 스크립트: 판 카드를 찍고, 압축이면 알림을 붙이고, 판이 없거나 늦으면 정적 한 줄로 exit 0', async () => {
  const dir = tmp('script');
  const seen = [];
  const ok = await fakeBoard((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { seen.push({ url: req.url, auth: req.headers.authorization, sid: req.headers['x-mt-session'], body: JSON.parse(b) }); res.end(JSON.stringify({ result: { text: '[Atrium] 카드 글' } })); }); });
  const slow = await fakeBoard(() => {}); // 답하지 않는다
  try {
    for (const lang of LANGS) {
      const plug = writeBoardPlugin({ dir: path.join(dir, lang), lang });
      const fb = cardFallback(lang) + '\n';
      const env = { ATRIUM_PORT: String(ok.address().port), ATRIUM_SESSION_ID: 'sid-1', ATRIUM_SESSION_TOKEN: 'tok-1' };
      const r1 = await runScript(plug.sessionCardScript, { hook_event_name: 'SessionStart', source: 'clear' }, env);
      assert.equal(r1.code, 0); assert.equal(r1.out, '[Atrium] 카드 글\n');
      const r2 = await runScript(plug.sessionCardScript, { hook_event_name: 'SessionStart', source: 'compact' }, env);
      assert.equal(r2.out, '[Atrium] 카드 글\n' + briefText(lang, 'compactNotice') + '\n', '압축: 카드 + 압축 알림 그대로');
      const r3 = await runScript(plug.sessionCardScript, { source: 'clear' }, {});
      assert.equal(r3.code, 0); assert.equal(r3.out, fb, 'env 없음 → 정적 한 줄');
      const r4 = await runScript(plug.sessionCardScript, { source: 'compact' }, { ...env, ATRIUM_PORT: '1' });
      assert.equal(r4.code, 0); assert.equal(r4.out, fb + briefText(lang, 'compactNotice') + '\n', '판이 꺼짐 → 정적 한 줄(+압축 알림)');
      const r5 = await runScript(plug.sessionCardScript, { source: 'clear' }, { ...env, ATRIUM_PORT: String(slow.address().port) });
      assert.equal(r5.code, 0); assert.equal(r5.out, fb, '판이 답하지 않음 → 정적 한 줄');
      assert.ok(r5.ms < 4500, 'hook 시간 제한(5초) 안에 끝난다: ' + r5.ms);
    }
    assert.deepEqual(seen[0], { url: '/branch/card', auth: 'Bearer tok-1', sid: 'sid-1', body: { source: 'clear' } });
    assert.equal(seen[1].body.source, 'compact');
  } finally { ok.close(); slow.closeAllConnections && slow.closeAllConnections(); slow.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('clear-card ④ 옛 압축 hook → 카드 hook(깨우기·되살리기 fillSessionHooks), 사용자 hook·판 밖 파일은 그대로', () => {
  const dir = tmp('upgrade');
  try {
    const plug = writeBoardPlugin({ dir: path.join(dir, 'plugin'), lang: 'ko' });
    const card = { node: process.execPath, script: plug.sessionCardScript };
    const f = path.join(dir, 'old.json');
    writeSessionSettings({ hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: 's1', file: f, compactNotice: { node: process.execPath, script: plug.compactNoticeScript } });
    const j0 = JSON.parse(fs.readFileSync(f, 'utf8'));
    const user = { matcher: 'startup', hooks: [{ type: 'command', command: 'echo mine' }] };
    j0.hooks.SessionStart.unshift(user);
    fs.writeFileSync(f, JSON.stringify(j0, null, 2));
    assert.deepEqual(fillSessionHooks(f), [], '카드 값이 없으면 그대로');
    assert.deepEqual(fillSessionHooks(f, card), ['SessionStart']);
    const j1 = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(j1.hooks.SessionStart, [user, cardHook(card)], '사용자 hook은 남고 판 압축 hook만 카드 hook으로');
    assert.deepEqual(fillSessionHooks(f, card), [], '두 번째는 바꿀 것이 없다');
    // node가 바뀌었으면(판 갱신) 지금 값으로
    const card2 = { node: 'C:/new node/node.exe', script: plug.sessionCardScript };
    assert.equal(upgradeCardHook(j1, card2), true); assert.deepEqual(j1.hooks.SessionStart, [user, cardHook(card2)]);
    // P443 전 파일(SessionStart 없음)에는 더한다
    const j2 = JSON.parse(fs.readFileSync(f, 'utf8')); delete j2.hooks.SessionStart;
    assert.equal(upgradeCardHook(j2, card), true); assert.deepEqual(j2.hooks.SessionStart, [cardHook(card)]);
    // 판이 쓰지 않은 설정(판 http hook 없음)은 손대지 않는다
    const mine = { hooks: { SessionStart: [user] } };
    assert.equal(upgradeCardHook(mine, card), false); assert.deepEqual(mine, { hooks: { SessionStart: [user] } });
    assert.equal(upgradeCardHook({}, card), false);
    assert.ok(compactHook({ node: 'n', script: 's' }).matcher === 'compact', 'P443 hook 꼴은 그대로(카드 값 없을 때)');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('clear-card ④ 설정 새로 고침(refreshSettings): Claude Code 세션은 카드 hook으로, SDK 세션은 그대로', () => {
  const dir = tmp('refresh');
  try {
    const plug = writeBoardPlugin({ dir: path.join(dir, 'plugin'), lang: 'ko' });
    const mk = (id) => { const f = path.join(dir, id + '.json'); writeSessionSettings({ hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: id, file: f, compactNotice: { node: process.execPath, script: plug.compactNoticeScript } }); return f; };
    const sessions = new Map([
      ['a', { sessionId: 'a', name: 'a', kind: 'claude', lang: 'ko', settingsPath: mk('a') }],
      ['b', { sessionId: 'b', name: 'b', kind: 'claude', lang: 'ko', billing: 'sdk', settingsPath: mk('b') }],
    ]);
    const b = { store: { branchRows: () => [] }, bus: new EventEmitter(), sessions, hooked: () => true, cfg: { profile: 'p', port: 1, dataDir: dir, terminalSession: 'ts' }, apiToken: 'k', plugins: { ko: plug }, log() {} };
    const br = new Branch(b);
    br.refreshSettings();
    const ss = (id) => JSON.parse(fs.readFileSync(sessions.get(id).settingsPath, 'utf8')).hooks.SessionStart;
    assert.deepEqual(ss('a'), [cardHook({ node: process.execPath, script: plug.sessionCardScript })]);
    assert.equal(ss('b')[0].matcher, 'compact', 'SDK 세션(billing sdk)은 그대로');
    assert.deepEqual(br.settingsExtra('a').sessionCard, { node: process.execPath, script: plug.sessionCardScript }, '새로 띄울 때도 카드 hook');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
