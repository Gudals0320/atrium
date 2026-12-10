// P421 영어 전환 U5 봇: 봇 글·할 일 정리 프롬프트가 받는 쪽 언어를 따른다(영어 판 사용자에게 한국어가 나오지 않게, 2026-12-01 사용자 요청).
// 2026-12-10: 병합 봇(merger)을 걷어 merger 글·안내 시험은 걷었다. merge.json 문제 글(land-plan.mjs)과 할 일 정리만 남는다.
// 불변식: 영어로 지은 글에는 한글이 없다(ASCII 입력일 때).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as LP from '../src/land-plan.mjs';
import { tidyPrompt, parseTidy, TodoTidy } from '../src/todo-tidy.mjs';

const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const noKo = (s, what) => assert.ok(!HANGUL.test(String(s)), what + ': 한글이 있다: ' + String(s).match(/.{0,40}[\uAC00-\uD7A3].{0,40}/s)?.[0]);

test('P421 merge.json 문제 글: 판 언어(기본 en), 걷은 병합 봇 칸은 문제가 아니라 ignored', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p421-'));
  try {
    fs.mkdirSync(path.join(d, '.atrium'));
    fs.writeFileSync(path.join(d, '.atrium', 'merge.json'), JSON.stringify({ target: '-x', where: 'there', push: 'yes', guide: '../x', review: 1, model: '', effort: 'z', land: 'bot', extra: 1 }));
    const en = LP.readMergeConfig(d, { lang: 'en' }); const ko = LP.readMergeConfig(d, { lang: 'ko' });
    assert.equal(en.problems.length, 4); assert.equal(ko.problems.length, 4);
    assert.deepEqual(en.ignored.sort(), ['effort', 'guide', 'model', 'review', 'where']);
    for (const p of en.problems) noKo(p, 'problem');
    assert.ok(ko.problems.includes('모르는 칸: extra'));
    assert.deepEqual(LP.readMergeConfig(d).problems, en.problems, '기본은 en');
    fs.writeFileSync(path.join(d, '.atrium', 'merge.json'), '{ no');
    assert.match(LP.readMergeConfig(d).problems[0], /^could not read \.atrium\/merge\.json \(JSON\)/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('P421 할 일 정리: 카드 말은 부를 때의 판 언어(답의 말이 아니라), 프롬프트에 그 언어 규칙', async () => {
  const en = tidyPrompt('지금 올릴까요?', 'en'); const ko = tidyPrompt('Shall I push?', 'ko');
  assert.match(en, /Write question, options and context in English/); assert.match(en, /options \["Proceed","Hold"\]/); assert.doesNotMatch(en, /"진행"|열린 결정 n개|\(권장\)/);
  assert.match(ko, /Write question, options and context in Korean/); assert.match(ko, /options \["진행","보류"\]/);
  assert.equal(tidyPrompt('x'), en.replace('지금 올릴까요?', 'x'), '기본은 en');
  const card = (q, o = []) => JSON.stringify({ cards: [{ kind: 'decide', question: q, options: o }] });
  assert.deepEqual(parseTidy(card('지금 올리기', ['진행', '보류']), '지금 올릴까요?', 'en'), { error: 'bad_lang' }, '영어 판에 한국어 카드는 버리고 규칙으로');
  assert.deepEqual(parseTidy(card('Push now', ['Proceed', 'Hold']), '지금 올릴까요?', 'en').cards[0].options, ['Proceed', 'Hold']);
  assert.deepEqual(parseTidy(card('Push now', ['진행', '보류']), 'x', 'en'), { error: 'bad_lang' }, '보기만 한글이어도');
  assert.deepEqual(parseTidy(card('지금 올리기', ['Proceed', 'Hold']), 'Shall I push?', 'ko').cards[0].options, ['진행', '보류'], '한국어 판의 진행·보류');
  const calls = [];
  const conf = { todoTidyMode: 'on', language: 'en' };
  const t = new TodoTidy({ settings: () => conf, dir: 'D', call: async (o) => { calls.push(o); return { ok: true, raw: card('지금 올리기'), ms: 1 }; }, minGapMs: 0 });
  assert.equal((await t.ask('s1', '지금 올릴까요?')).fallback, 'bad_lang');
  conf.language = 'ko';
  assert.equal((await t.ask('s2', '지금 올릴까요?')).cards.length, 1);
  assert.deepEqual(calls.map((c) => c.lang), ['en', 'ko'], '부를 때마다 그때의 판 언어');
});
