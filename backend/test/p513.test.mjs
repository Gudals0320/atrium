// P513: 레인 영역 글을 판 언어로(레인 항목 M5.1). 일 머리·done 알림·깨우는 글·[목표] 줄·atrium plan 글·오류·레인 안내가
//   받는 세션(또는 부른 세션, CLI는 ATRIUM_LANG)의 언어를 따른다. ko는 고치기 전 글 그대로(판 알림 머리만 [Atrium]).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { snapshot, headSame } from './p513-snapshot.mjs';

const BEFORE = JSON.parse(fs.readFileSync(new URL('./fixtures/p513-ko-before.json', import.meta.url), 'utf8'));

test('P513 C1: ko 출력이 고치기 전 커밋의 묶음과 글자까지 같다(판 알림 머리만 [Atrium])', () => {
  const now = snapshot('ko');
  assert.deepEqual(Object.keys(now).sort(), Object.keys(BEFORE).sort());
  for (const k of Object.keys(BEFORE)) assert.equal(now[k], headSame(BEFORE[k]), k);
});

// ---------- C2·C3: en 세션은 영어로, ko 세션은 지금 글로(한 판에 둘) ----------
import * as WU from '../src/work-units.mjs';
import * as LD from '../src/lane-drive.mjs';
import * as PN from '../src/plan-notify.mjs';
import { readLaneGuide, laneGuideHint } from '../src/lane-guide.mjs';
import { TEXTS as WORK_T } from '../src/texts/work.mjs';
import { TEXTS as LANE_T } from '../src/texts/lane.mjs';
import { TEXTS as CLI_T } from '../src/texts/plan-cli.mjs';
import { textProblems } from '../src/texts/index.mjs';
import { promptTask, isBoardNotice } from '../src/text.mjs';
const HANGUL = /[가-힣ㄱ-ㆎ]/;

test('P513 사전: en에 한글이 없고 ko 열쇠는 en에도 있다', () => {
  for (const [area, T] of [['work', WORK_T], ['lane', LANE_T], ['plan-cli', CLI_T]]) assert.deepEqual(textProblems(T, area), [], area);
});

test('P513 C2 en: 일 머리·done 알림·깨우는 글·재촉·[Goal] 줄·레인 안내가 영어(한글 없음)이고 판 알림으로 읽힌다', () => {
  const en = snapshot('en');
  for (const k of ['unitHeader.plain', 'unitHeader.codex.lane', 'doneNotice', 'checkAgentText.default', 'checkAgentText.what', 'FALLBACK_MARK', 'PS_DONE_TAIL', 'driveLine.empty', 'wakeText.progress', 'wakeText.both', 'wakeText.nudge', 'noteLine.empty', 'LANE_GUIDE_HINT', 'lane-guide']) assert.ok(!HANGUL.test(en[k]), k + ': ' + en[k]);
  const h = en['unitHeader.plain'];
  assert.match(h, /^\[Atrium\] Relationship: you are a sub worker of @lead\. The task below is task u123 from @lead/);
  assert.equal(promptTask(h + '\n\nDo the thing'), 'Do the thing', '관계 줄 + 판 줄 묶음을 떼고 할 일만 지시로');
  assert.ok(isBoardNotice(en['doneNotice']));
  assert.match(en['doneNotice'], /^\[Atrium\] @w1 closed task u123 \("task second line"\): ok\nreport\n\nlast line$/);
  assert.match(en['wakeText.progress'], /^\[Atrium\] Your lanes changed while you were resting\./);
  assert.match(en['wakeText.nudge'], /^\[Atrium\] Some lanes are resting without progress/);
  assert.match(en['driveLine.mixed'], /^\[Goal\] 수집 M1\.1 체크\(user\), M1\.2 @w1 병합됨 · M1 1\/3$/, '저장된 낱말 묶음은 그대로');
  assert.match(en['noteLine'], /^\[Goal\] 수집 .*\(user\) · M1 1\/3$/);
  assert.equal(en['checkAgentText.what'], 'The first request cannot start with a board notice head ("[Atrium]" and the like). Only the board adds that head. Remove it and send again.');
  assert.ok(WU.isFallbackText(WU.FALLBACK_MARKS.en + ' x') && WU.isFallbackText(WU.FALLBACK_MARKS.ko + ' x') && !WU.isFallbackText('x'));
  // 안내가 인용하는 글은 깨우는 글과 글자가 같다(en·ko)
  const g = readLaneGuide('en');
  assert.match(g, /^# Lane guide/);
  for (const q of ['[Atrium] Your lanes changed while you were resting', 'Some lanes are resting without progress', 'question(s) to the person have no answer yet', 'criteria for the person not requested yet']) assert.ok(g.includes(q) && (en['wakeText.both'] + en['wakeText.progress'] + en['wakeText.nudge']).includes(q.replace(/^\[Atrium\] /, '')), q);
  assert.ok(g.includes('"' + LD.driveLine({ name: '<lane>', work: ['M1.2 @w1 merged'], lang: 'en' }) + '"'), '[Goal] 줄 인용');
  const k = readLaneGuide('ko');
  for (const q of ['[Atrium] 네가 쉬는 동안 레인이 바뀌었다', '진행 없이 쉬는 레인이 있다', '사람에게 물은 것 n개는 아직 답이 없다'.split(' n개')[0]]) assert.ok(k.includes(q), q);
  assert.equal(laneGuideHint('en'), 'How to run a lane: atrium guide lane');
});

test('P513 C2: 영어 안내의 명령·플래그도 모두 실제로 풀린다(p504 C5와 같은 길)', async () => {
  const { VERBS, VERB_NAMES } = await import('../src/cli-contract.mjs');
  const { parsePlanArgs } = await import('../src/plan-cli.mjs');
  const text = readLaneGuide('en');
  const cmds = [...text.matchAll(/`(atrium [^`]+)`/g)].map((m) => m[1]);
  assert.ok(cmds.length >= 15, String(cmds.length));
  const argv = (c) => [...c.matchAll(/"[^"]*"|\S+/g)].map((m) => m[0].replace(/^"|"$/g, ''));
  for (const c of cmds) {
    const a = argv(c); assert.equal(a[0], 'atrium', c);
    if (a[1] === 'help') { assert.ok(VERB_NAMES.includes(a[2]), c); continue; }
    assert.ok(VERB_NAMES.includes(a[1]), c);
    if (a[1] === 'plan') assert.doesNotThrow(() => parsePlanArgs(a.slice(2).map((x) => x.replace(/^<([^|>]+)[^>]*>$/, (m, v) => (v === 'no' ? '1' : 'M1')))), c);
    else { const spec = VERBS.find((v) => v.name === a[1]).args.join(' '); for (const f of a.filter((x) => x.startsWith('--'))) assert.ok(spec.includes(f), c + ' ' + f); }
  }
  for (const w of ['crit', 'pass', 'fail', 'block', 'reopen', 'ready']) assert.ok(cmds.some((c) => argv(c)[2] === w), w);
});

test('P513 C2: atrium plan 도움말·md·기준 낱말의 en 글에 한글이 없고, ko 도움말은 고치기 전 글이다', async () => {
  const { PLAN_HELPS } = await import('../src/plan-cli.mjs');
  const PL = await import('../src/plan.mjs');
  assert.ok(!HANGUL.test(PLAN_HELPS.en)); assert.equal(PLAN_HELPS.en.split('\n').length, PLAN_HELPS.ko.split('\n').length, '줄마다 옮겼다');
  assert.match(PLAN_HELPS.en, /ms <code> --done --why/);
  const doc = PL.applyPlanOps(PL.emptyPlan(), [{ op: 'ms', code: 'M1', title: 'one' }, { op: 'crit', code: 'M1', text: 't', check: 'c', who: 'user' }, { op: 'itemAdd', ms: 'M1', text: 'x', who: 'user' }], { lang: 'en', logLang: 'en' });
  assert.ok(doc.log.every((l) => !HANGUL.test(l.summary)), JSON.stringify(doc.log));
  const md = PL.planMarkdown(doc.doc, { name: 'repo · lane', lang: 'en' });
  assert.ok(!HANGUL.test(md), md);
  assert.equal(PL.critLabel({ who: 'user', state: 'open' }, 'en'), 'open·not asked yet');
  assert.throws(() => PL.validatePlanDoc('[]', 'en'), /^Error: The plan is a JSON object/);
  assert.throws(() => PL.applyPlanOps(doc.doc, [{ op: 'nope' }], { lang: 'en' }), /^Error: Unknown plan operation: nope$/);
});
