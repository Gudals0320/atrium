// k20 시험(이슈 #22 M6): 메모리 경계 한 문장(texts/brief.mjs memoryRule). 다른 세션이 뒤에 쓸 프로젝트 사실은 하네스 메모리에만 두지 않고 done 보고나 --record에 적는다.
// 판 안내문(boardPrompt), 하네스 안내문(harnessPrompt), 자체 오케스트레이션 안내문(orchPromptLines sub·free), 짧은 help(shortHelp)에 같은 키가 든다.
// 문구는 고정하지 않는다: 키가 있고, 조립한 글이 그 키의 글을 품고, en에 한글이 없고, 한 줄 꼴(줄바꿈·따옴표 없음)인지만 본다. 글자 상한은 text-limits.mjs 그대로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, briefText } from '../src/texts/brief.mjs';
import { boardSystemPrompt } from '../src/launch.mjs';
import { harnessPrompt } from '../src/harness.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { shortHelp } from '../src/cli-contract.mjs';
import { briefVariants } from '../src/verbs-notice.mjs';
import { LIMITS, limitOf, measureAll, sizeOf } from './text-limits.mjs';

const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const LANGS = ['en', 'ko'];
const ORCH = { orchestrates: true, scope: 'sub', allowed: ['done', 'item', 'prompt', 'me'] };

test('k20 memoryRule: 두 언어에 키가 있고, en에 한글이 없고, 하네스 안내문에 드는 한 줄 꼴이다', () => {
  for (const l of LANGS) {
    const m = TEXTS[l].memoryRule;
    assert.equal(typeof m, 'string', l);
    assert.ok(m.trim().length > 0, l);
    assert.equal(briefText(l, 'memoryRule'), m, l);
    assert.doesNotMatch(m, /["'\n\r]/, l + ': Codex -c 값 한 줄(줄바꿈·따옴표 없음)');
    assert.match(m, /--record/, l + ': 남길 자리(done 보고, --record)를 가리킨다');
  }
  assert.doesNotMatch(TEXTS.en.memoryRule, HANGUL);
});

test('k20 조립: 판·하네스·자체 오케스트레이션(sub·free) 안내문과 짧은 help에 memoryRule이 든다', () => {
  for (const l of LANGS) {
    const m = briefText(l, 'memoryRule');
    assert.ok(TEXTS[l].boardPrompt.includes(m), l + ' boardPrompt');
    assert.ok(TEXTS[l].harnessPrompt.includes(m), l + ' harnessPrompt');
    assert.ok(boardSystemPrompt(l).includes(m), l + ' 판 시스템 글');
    assert.ok(harnessPrompt(l).includes(m), l + ' 하네스 안내문');
    for (const scope of ['sub', 'free']) assert.ok(orchPromptLines(scope, l).join(' ').includes(m), `${l} orchPromptLines(${scope})`);
    assert.ok(shortHelp(null, l).includes(m), l + ' shortHelp');
    assert.ok(shortHelp(ORCH, l).includes(m), l + ' shortHelp(자체 오케스트레이션)');
    // 판이 세션에 넣는 모든 꼴(장부 해시의 이름)
    for (const [k, v] of Object.entries(briefVariants(l))) assert.ok(v.includes(m), `${l} ${k}`);
  }
});

test('k20 글자 상한: 판·하네스 안내문이 기존 상한 안이다(상한을 올리지 않고 기존 문장을 줄였다)', () => {
  for (const l of LANGS) {
    const now = measureAll(l);
    for (const x of LIMITS.filter((y) => y.subject === 'board' || y.subject === 'harness')) {
      const v = sizeOf(x.subject, now[x.subject]); const lim = limitOf(x.id, l);
      assert.ok(x.op === '<' ? v < lim : v <= lim, `${l} ${x.id}: ${v} ${x.op} ${lim}`);
    }
  }
});
