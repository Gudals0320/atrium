// P256 단위 시험: 옛 휴대폰 화면(Phone.jsx)의 첫 화면과 머리줄,
// 사용량 알약은 대표 구독 하나(기본 Claude, 고르면 바뀌고 기기에 기억, 자료가 없으면 다음 구독)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, REP_KEY, REP_DEFAULT, loadRep, saveRep, repOrder, repPart, pillOf } from '../src/renderer/lib/usage.js';
import { translate } from '../src/renderer/lib/i18n.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const src = (f) => fs.readFileSync(path.join(R, f), 'utf8');
const NOW = Date.parse('2026-11-20T00:00:00Z');
const W = (id, usedPct) => ({ id, usedPct, resetsAt: NOW + 3600000 });
const view = { providers: {
  claude: { provider: 'claude', at: NOW, windows: [W('5h', 30), W('week', 41)] },
  codex: { provider: 'codex', at: NOW, windows: [W('5h', 92)] },
  agy: { provider: 'agy', at: NOW, windows: [W('gemini-5h', 12)] },
} };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('P256 옛 휴대폰 화면의 첫 화면은 내 대화 목록(PhoneTalks.jsx), 세션 화면의 뒤로는 그 목록으로', () => {
  const p = src('Phone.jsx');
  assert.match(p, /data-view=\{s \? 'session' : 'talks'\}/, '세션을 열지 않았으면 내 대화 목록');
  assert.match(p, /: <PhoneTalks onOpen=\{\(id\) => go\(id\)\} head=\{<PhoneHead/, '바탕은 내 대화 목록');
  assert.match(p, /data-action="phone-back"[^\n]*onClick=\{onBack\}[^\n]*\{t\('talks\.title'\)\}/, '뒤로 단추의 글은 가는 곳의 이름');
  const s = src('PhoneTalks.jsx');
  assert.match(s, /data-role="phone-talks"/);
  assert.match(s, /<div className="mt-ph-head">\{head\}<\/div>/, '머리줄은 PhoneHead');
  // ★ 세션이 위, 다른 열린 세션이 아래(★ 세션은 아래에 또 나오지 않는다)
  assert.match(s, /talksOf\(sessions\.values\(\), \{ workspaces, groups \}\)/); assert.match(s, /\.filter\(\(s\) => !s\.channel\)/);
  assert.ok(s.indexOf("t('talks.title')") < s.indexOf("t('phone.others')"));
  assert.match(s, /v\.needs, \.\.\.v\.working, \.\.\.v\.groups/, '다른 세션도 기다리는 것 먼저');
});

test('P256 머리줄(PhoneHead): 로고, 연결, 사용량, 목표 레인, 알림, 새 세션', () => {
  const p = src('Phone.jsx');
  const i = p.indexOf('function PhoneHead('), j = p.indexOf('\n}\n', i);
  const head = p.slice(i, j);
  for (const want of ['mt-ph-brand', '<ConnPill compact />', '<UsagePill compact />', 'data-action="phone-lanes"', '<PushButton', '<PushSheet', 'data-action="phone-new"', 'onClick={onNew}']) assert.ok(head.includes(want), want);
  assert.match(p, /<PhoneHead onNew=\{\(\) => setSpawn\(true\)\} \/>/, '+ 단추가 새 세션 시트를 연다');
  assert.match(p, /tip=\{<InstallTip \/>\}/, '홈 화면 설치 안내도 목록 위에');
  // 할 일로 가기: 목록 위 알약과 세션 화면의 "다음"
  assert.match(src('PhoneTalks.jsx'), /<PhoneDecisionPill onOpen=\{onOpen\} \/>/);
  assert.match(p, /data-action="phone-next-need"/);
});

test('P256 사용량 대표: 기본 Claude, 자료가 없으면 다음 구독(차례 claude → codex → agy → 처음)', () => {
  assert.deepEqual(PROVIDERS, ['claude', 'codex', 'agy']);
  assert.equal(REP_DEFAULT, 'claude');
  assert.deepEqual(repOrder('claude'), ['claude', 'codex', 'agy']);
  assert.deepEqual(repOrder('codex'), ['codex', 'agy', 'claude']);
  assert.deepEqual(repOrder('agy'), ['agy', 'claude', 'codex']);
  assert.deepEqual(repOrder('nope'), ['claude', 'codex', 'agy']);
  // 기본은 Claude(가장 높은 값인 Codex 92가 아니라), wins는 5h·주간 차례대로
  const d = repPart(view, undefined, NOW);
  assert.equal(d.provider, 'claude'); assert.equal(d.pct, 41); assert.equal(d.level, 'ok'); assert.equal(d.picked, true);
  assert.deepEqual(d.wins.map((w) => [w.kind, w.pct]), [['5h', 30], ['week', 41]]);
  assert.equal(pillOf(view, NOW).level, 'high', '점·테두리 색은 전처럼 모든 구독 가운데 가장 높은 값');
  assert.equal(repPart(view, 'codex', NOW).provider, 'codex');
  assert.equal(repPart(view, 'codex', NOW).pct, 92);
  assert.deepEqual(repPart(view, 'codex', NOW).wins.map((w) => [w.kind, w.pct]), [['5h', 92]]);
  assert.equal(repPart(view, 'agy', NOW).pct, 12, 'AGY는 Gemini 창');
  // 5h가 없는 요금제(Ultra state: none)는 있는 창만, 리셋 지난 창은 unknown(null), 1시간 넘은 값은 stale
  const ultra = { providers: { claude: { provider: 'claude', at: NOW, windows: [{ id: '5h', state: 'none', usedPct: null }, W('week', 70)] } } };
  assert.deepEqual(repPart(ultra, 'claude', NOW).wins.map((w) => [w.kind, w.pct]), [['week', 70]]);
  const mixed = { providers: { agy: { provider: 'agy', at: NOW - 2 * 3600000, windows: [
    { id: 'gemini-weekly', usedPct: 3, resetsAt: NOW - 1 },
    { id: 'gemini-5h', usedPct: 6, resetsAt: NOW + 3600000, at: NOW - 2 * 3600000 },
    { id: '3p-5h', usedPct: 99, resetsAt: NOW + 3600000 },
  ] } } };
  const mr = repPart(mixed, 'agy', NOW);
  assert.equal(mr.pct, 6);
  assert.deepEqual(mr.wins.map((w) => [w.kind, w.pct, !!w.unknown, !!w.stale]), [['5h', 6, false, true], ['week', null, true, true]]);
  // 자료 없음 → 다음
  const noClaude = { providers: { ...view.providers, claude: null } };
  assert.equal(repPart(noClaude, 'claude', NOW).provider, 'codex'); assert.equal(repPart(noClaude, 'claude', NOW).picked, false);
  const onlyClaude = { providers: { claude: view.providers.claude, codex: null, agy: { provider: 'agy', at: NOW, windows: [W('3p-5h', 50)] } } };
  assert.equal(repPart(onlyClaude, 'agy', NOW).provider, 'claude', 'AGY에 보일 창이 없으면 다음(끝이면 처음으로)');
  assert.equal(repPart({ providers: {} }, 'claude', NOW), null);
  assert.equal(repPart(null, 'claude', NOW), null);
});

test('P256 사용량 대표 기억: 기기 저장소에, 이상한 값·저장소 없음은 기본 Claude', () => {
  const s = mem();
  assert.equal(loadRep(s), 'claude');
  assert.equal(saveRep(s, 'codex'), true);
  assert.equal(s.m.get(REP_KEY), 'codex');
  assert.equal(loadRep(s), 'codex');
  assert.equal(saveRep(s, 'gpt'), false); assert.equal(loadRep(s), 'codex');
  s.setItem(REP_KEY, 'weird'); assert.equal(loadRep(s), 'claude');
  assert.equal(loadRep(null), 'claude'); assert.equal(saveRep(null, 'agy'), false);
  const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  assert.equal(loadRep(broken), 'claude'); assert.equal(saveRep(broken, 'agy'), false);
});

test('P256 펼침에서 고르기: compact일 때만 구독 칸을 누를 수 있고 대표 표시, 사전 두 벌', () => {
  const u = src('Usage.jsx');
  assert.match(u, /pick=\{compact \? pickRep : null\}/);
  assert.match(u, /const pickRep = \(k\) => \{ setRep\(k\); saveRep\(lsOf\(\), k\); \}/);
  assert.match(u, /repPart\(v, rep, now\)/);
  assert.match(u, /renderWins\(compactPart\.provider, compactPart\.wins\)/, '모바일 compact 알약도 대표 구독의 보이는 창을 모두 차례로 그린다');
  assert.match(u, /for \(const k of repOrder\(rep\)\)[\s\S]*?line\.parts\.find[\s\S]*?picked: k === validRep\(rep\)/, '모두 리셋 지난 창뿐이어도 대표 차례로 폴백한다');
  const mcss = src('mobile.css');
  assert.match(mcss, /@media \(max-width: 370px\)[\s\S]*?\.mt-mp-head \.mt-cp\.usage/, '320~370px 좁은 폭 대응 스타일');
  assert.ok(mcss.includes('.mt-mp .mt-usage-v.stale'), '모바일 알약 낡은 값 흐림 스타일');
  assert.match(mcss, /\.mt-mp \.mt-usage-credit-v \{[^}]*text-overflow: ellipsis/, '모바일 크레딧 표기 넘침 방지');
  const scs = src('styles.css');
  assert.ok(!scs.includes('.mt-usage-part .mono.lv-ok'), 'PC styles.css에서 .mt-usage-part .mono.lv-*가 .mt-usage-v.stale를 덮지 않는다');
  assert.ok(scs.includes('.mt-usage-part .mt-usage-v.stale'), 'PC 알약 낡은 값 흐림 스타일');
  for (const lang of ['ko', 'en']) for (const k of ['phoneHead.empty', 'phoneHead.rep', 'phoneHead.repHint']) assert.notEqual(translate(lang, k), k, `${lang} ${k}`);
  assert.match(translate('ko', 'phoneHead.empty'), /\+/);
});
