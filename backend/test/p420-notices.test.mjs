// P420 판 알림·카드 글의 언어(영어 전환 U4): 연결·멈춤·하위 질문·워크트리 사라짐·관계·띄움·잃은 전달 알림, 워크트리 세션 머리·카드·소식·오류.
// 불변식: 한국어(ko)는 P420 전 글과 바이트까지 같고, 영어(en)는 한글이 없으며 명령·자리 표시는 같다. 역할은 코드로 저장하고 옛 한국어 값도 읽는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { textProblems } from '../src/texts/index.mjs';
import { TEXTS as NOTICES } from '../src/texts/notices.mjs';
import { TEXTS as WT } from '../src/texts/worktree.mjs';
import { NoticeBatcher, noticeText, closeWhy, detachedParentLine, detachedChildLine, childClosedLine, ME_LINE, meLine } from '../src/link-notice.mjs';
import { stopLine, stopNoticeText, badArgsText } from '../src/unit-stops.mjs';
import { askNoticeText, parseAnswers, claudeAnswerInput, NOTICE_HEAD, noticeHead } from '../src/child-asks.mjs';
import { goneParentText, goneSessionText, tellParent } from '../src/home-wt.mjs';
import { relationLine, relationHeader, RELATION_WORD, relationWord, roleWord, peerRule } from '../src/branch-relations.mjs';
import { childNotice, headNotice, peerNotice, DEFAULT_ROLE, HEAD_ROLE } from '../src/branch.mjs';
import { PEER_ROLE, roleCode } from '../src/relations.mjs';
import { PEER_RULE } from '../src/cli-contract.mjs';
import { PS_DONE_TAIL } from '../src/work-units.mjs';
import { quickHeader, mergeRequestHeader, mergeRequestSpec, whyText, humanCardQuestion, discardResultText } from '../src/worktree-session.mjs';
import { promptTask } from '../src/text.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const noHangul = (s, what) => assert.ok(!HANGUL.test(s), `${what}: 한글이 있다: ${s}`);

test('P420 사전: en에 한글 없음, ko 열쇠는 모두 en에도', () => {
  assert.deepEqual(textProblems(NOTICES, 'notices'), []);
  assert.deepEqual(textProblems(WT, 'worktree'), []);
});

test('P420 ko는 P420 전 글 그대로(연결·멈춤·워크트리 사라짐)', () => {
  assert.equal(ME_LINE, '지금 연결은 `atrium me`.');
  assert.equal(noticeText(['@w1가 닫혔다(사람이 닫음).']), '[Atrium] @w1가 닫혔다(사람이 닫음).\n지금 연결은 `atrium me`.');
  assert.equal(noticeText(['a', 'b']), '[Atrium] 연결이 바뀌었다.\n- a\n- b\n지금 연결은 `atrium me`.');
  assert.deepEqual(['killed', 'pane exited', 'pane gone'].map((r) => closeWhy(r)), ['사람이 닫음', '스스로 끝남', '패널 사라짐']);
  assert.equal(detachedParentLine('k1'), '@k1는 이제 너의 하위 세션이 아니다(사람이 독립으로 둠). 일을 시키지 마라.');
  assert.equal(detachedChildLine('ld'), '너는 이제 @ld의 하위 세션이 아니다(사람이 독립으로 둠). 보고하지 않는다.');
  assert.equal(childClosedLine('w1', '스스로 끝남'), '@w1가 닫혔다(스스로 끝남).');
  const l = stopLine({ child: 'w1', unitId: 'u1', spec: '로그인 버그', why: 'closed', detail: '사람이 닫음' });
  assert.equal(l, '@w1의 일 u1("로그인 버그"): 세션이 닫혔다(사람이 닫음).');
  assert.equal(stopNoticeText([{ line: l, why: 'exited' }]), '[Atrium] 맡긴 일이 멈췄다: ' + l + '\n할 수 있는 것: 화면 보기 `atrium read <이름>`, 다시 시키기 `atrium prompt <이름> "<할 일>"`, 사람이 답해야 하면 사람에게 알린다. 이 일을 기다리며 폴링하지 않는다. 셸만 남은(종료) 세션에는 다시 시키지 않는다: 새 하위(`atrium child`)로 맡긴다.');
  assert.equal(stopNoticeText([{ line: 'a' }, { line: 'b' }]).split('\n').slice(0, 3).join('|'), '[Atrium] 맡긴 일이 멈췄다.|- a|- b');
  assert.equal(stopLine({ child: 'w', unitId: 'u', spec: 'x', why: 'weird' }), '@w의 일 u("x"): weird.', '모르는 까닭은 그대로');
  assert.equal(badArgsText({ ms: 800, code: 2, line: 'codex --x' }), '띄우기 인자가 잘못됐을 수 있다(launch arguments may be invalid): 띄운 지 0.8초 만에 종료 코드 2. 명령 줄: codex --x');
  const home = { path: 'C:/r/.claude/worktrees/w1', branch: 'worktree-w1' };
  assert.equal(goneSessionText({ home, main: 'C:/r' }), '[Atrium] 너의 워크트리 C:/r/.claude/worktrees/w1(브랜치 worktree-w1)가 없어져, 사람이 깨운 이 세션은 주 체크아웃 C:/r에서 이어 간다. 이 폴더는 worktree-w1가 아니다: 파일을 고치거나 커밋하기 전에 git branch --show-current로 확인하고, 상대 경로로 고치면 주 체크아웃을 고친다.');
  assert.ok(goneParentText({ name: 'w1', home: { path: 'p' }, main: 'C:/r', why: 'relaunch' }).startsWith('[Atrium] @w1의 워크트리 p(브랜치 ?)가 없어 판이 @w1을 이어 가지 않았다(relaunch). 주 체크아웃 C:/r에서 조용히 이어 가면 그 브랜치가 아니라'));
});

test('P420 ko는 P420 전 글 그대로(하위 질문·관계·띄움 알림·워크트리 세션)', () => {
  assert.equal(NOTICE_HEAD, '[Atrium] 하위가 질문했다');
  const ask = { questions: [{ question: 'Color?', options: ['Red', 'Blue (Recommended)'], multiSelect: true }, { question: 'Size?', options: ['S'] }] };
  assert.equal(askNoticeText({ child: 'w1', unitId: 'u1', spec: '일', ask, minutes: 10 }), [
    '[Atrium] 하위가 질문했다: @w1(일 u1 "일")이 질문 창을 띄웠다. 사람 대신 네가 답한다.',
    '질문 1/2: Color?', '  1. Red', '  2. Blue (Recommended)', '  추천: 2', '  여러 개 고르기: 번호를 쉼표로 잇는다(예: 1,3)', '질문 2/2: Size?', '  1. S',
    '답하기: `atrium answer w1 <번호>` 또는 보기 밖의 답은 `atrium answer w1 "<글>"`(질문이 2개면 차례로: atrium answer w1 2 1).',
    '일상적인 구현·설계 질문이면 네가 정해 답한다. 기능을 없앰, 입력이나 기본값을 바꿈, 범위나 비용이 바뀜, 되돌리기 어려움, BRIEF 결정과 다름이면 `atrium ask`로 사람에게 묻고 그 답으로 atrium answer 한다. 10분 안에 답하지 않으면 보드가 이 질문을 사람에게 올린다.',
  ].join('\n'));
  assert.throws(() => parseAnswers(ask, ['1']), (e) => e.message === '질문이 2개다. 답을 2개 차례로 준다(지금 1개).');
  assert.equal(RELATION_WORD.peer, '동료');
  assert.equal(relationLine('a', 'b', { relation: 'peer' }, 'user'), `@b와 너는 이제 동료다(하위가 아니다, 사람이 판에서 정함). ${PEER_RULE}`);
  assert.equal(relationLine('a', 'b', { relation: 'none' }, 'lead'), '@b와 너는 이제 독립이다(@lead가 정함). 서로 보고하거나 일을 맡기지 않는다.');
  assert.equal(relationHeader({ relation: 'sub', parent: 'ld' }), '[Atrium] 관계: 너는 @ld의 하위 워커다. 맡은 일은 끝나면 `atrium done ok|failed "<보고>"`로 닫는다(일 머리 없이 받은 일은 지시에 적힌 방법으로 보고한다).');
  assert.equal(childNotice({ role: DEFAULT_ROLE, name: 'w1', depth: 2 }), [
    '[Atrium] 하위 세션: `@w1`(종류 claude, 2단계)가 너의 "워커"이다.',
    '일 맡기기: atrium prompt w1 "<할 일>"(맡기고 턴을 끝내면 보드가 done 보고를 가져다준다) · 화면 읽기: atrium read w1',
    '지금 답이 꼭 필요할 때만: atrium prompt w1 "<할 일>" --wait · atrium wait w1',
    'done ok로 보고하면 잠시 뒤 보드가 닫는다. 그 전에 끄기(사람이 끄라고 할 때만): atrium child-kill w1', // done-autoclose
  ].join('\n'));
  assert.equal(headNotice({ name: 'h1' }), '[Atrium] 헤드: `@h1`(종류 claude)를 헤드로 띄웠다. 너의 워커가 아니다. 첫 요청 뒤 판이 부모 관계를 뗀다.\n그 세션에는 첫 요청 뒤로 일을 시키거나 기다리지 않는다. 지금 연결은 `atrium me`.');
  assert.ok(peerNotice({ name: 'p1' }).startsWith('[Atrium] 동료: `@p1`(종류 claude)를 너의 "동료"(동료)로 띄웠다. 하위 워커가 아니다.\n'));
  assert.ok(peerNotice({ name: 'p1' }).endsWith('\n' + PEER_RULE));
  assert.equal(quickHeader({ name: 'a1' }), '[Atrium] 관계: 너는 사람이 판에서 띄운 워크트리 세션이다(일 상위 없음). 사람과 직접 일한다.\n[Atrium] 이 세션은 브랜치 worktree-a1의 워크트리에서 일한다. 일은 이 브랜치에 커밋해 둔다. 사람이 판에서 "착지 맡기기"를 누르면 보드가 착지 순서(커밋, 대상 합치기, 시험, atrium land)를 넣는다.'); // 병합 봇을 걷어 병합 맡기기 → 착지 맡기기
  // 병합 봇을 걷어 착지 맡기기 머리: 그 세션이 스스로 착지한다(merger 줄 대신 착지 뒤 정리 줄)
  assert.equal(mergeRequestHeader({ unitId: 'u1', head: 'ld', kind: 'codex', target: 'dev' }), [
    '[Atrium] 관계: 사람이 판에서 이 세션의 착지를 맡겼다(일 u1, 보고는 @ld. 지금 일 보기: `atrium item`).',
    '[Atrium] 이 브랜치를 스스로 착지한다: 할 일을 모두 커밋하고 `git merge dev`, 저장소 시험, `atrium land`, 그다음 `atrium done ok "<보고>"`로 닫는다: 브랜치, 착지한 커밋, 돌린 시험과 결과, 사용자가 얻는 것 한 줄. 지금 착지할 수 없으면 `atrium done failed "<까닭>"`. ' + PS_DONE_TAIL,
    '[Atrium] 착지하고 done ok로 닫으면 보드가 이 세션을 닫고 보관하며 워크트리를 지운다.',
  ].join('\n'));
  assert.equal(mergeRequestSpec({ branch: 'worktree-a1', tip: 'abcdef1234', ahead: 2, dirty: 0, target: 'dev' }), '착지 맡기기: worktree-a1 → dev\n\n- 끝 커밋 abcdef123, dev보다 앞선 커밋 2개, 커밋 안 한 변경 0개\n- 커밋하고 dev를 브랜치에 합친 뒤 시험하고 atrium land, 그다음 done 글을 쓴다.');
  assert.equal(whyText('off'), 'off', 'merger 꺼짐 까닭은 걷어 모르는 까닭처럼 그대로'); assert.equal(whyText(null), '까닭 모름'); assert.equal(whyText('x'), 'x');
  assert.equal(humanCardQuestion({ name: 'a1', kind: 'unrouted', line: 'x' }), '@a1 착지하지 않음: x');
  assert.equal(discardResultText({ path: 'p', branch: 'b', keepBranch: false }, { via: 'board', removed: true, branchDeleted: false, error: 'e' }), '워크트리 치움(보드): p, 브랜치 b 못 지움 (e)');
});

test('P420 en: 한글 없는 영어, 명령·자리 표시는 같다', () => {
  const en = 'en';
  const all = [
    noticeText(['x'], en), noticeText(['a', 'b'], en), closeWhy('killed', en), detachedParentLine('k', en), detachedChildLine('p', en), childClosedLine('w', closeWhy('pane exited', en), en),
    stopNoticeText([{ line: stopLine({ child: 'w1', unitId: 'u1', spec: 's', why: 'exited', detail: 'd', lang: en }), why: 'exited' }], en),
    ...['idle_no_done', 'turn_error', 'needs_human', 'closed', 'tree_quiet'].map((why) => stopLine({ child: 'w', unitId: 'u', spec: 's', why, lang: en })),
    badArgsText({ ms: 800, code: 2, line: 'c' }, en),
    askNoticeText({ child: 'w1', unitId: 'u1', spec: 's', ask: { questions: [{ question: 'Q', options: ['A', 'B'], multiSelect: true, recommended: 'B' }, { question: 'R', options: ['C'] }] }, lang: en }),
    goneParentText({ name: 'w1', home: { path: 'p' }, main: 'm', why: 'relaunch', lang: en }), goneSessionText({ home: { path: 'p', branch: 'b' }, main: 'm', lang: en }),
    relationLine('a', 'b', null, 'user', en), relationLine('a', 'b', { relation: 'sub', up: 'a' }, 'lead', en), relationLine('a', 'b', { relation: 'sub', up: 'b' }, 'user', en), relationLine('a', 'b', { relation: 'peer' }, 'user', en), relationLine('a', 'b', { relation: 'none' }, 'user', en),
    relationHeader({ relation: 'sub', parent: 'ld', lang: en }), relationHeader({ relation: 'peer', parent: 'ld', lang: en }),
    childNotice({ role: DEFAULT_ROLE, name: 'w1', depth: 2, lang: en }), childNotice({ role: '워커', name: 'w1', depth: 2, lang: en }), headNotice({ name: 'h', lang: en }), peerNotice({ name: 'p', lang: en }), peerNotice({ role: '동료', name: 'p', lang: en }),
    quickHeader({ name: 'a1', lang: en }), quickHeader({ name: 'a1', head: 'ld', lang: en }), mergeRequestHeader({ unitId: 'u1', kind: 'codex', lang: en }), mergeRequestHeader({ unitId: 'u1', head: 'ld', merger: false, lang: en }),
    mergeRequestSpec({ branch: 'b', tip: 'abcdef1234', ahead: 1, dirty: 2, target: 'dev', lang: en }), whyText('no_commits', en), whyText(null, en),
    humanCardQuestion({ name: 'a', kind: 'merge_failed', line: 'conflict', lang: en }), discardResultText({ path: 'p', branch: 'b', keepBranch: true }, { via: 'merger', removed: true }, en), discardResultText({ path: 'p' }, { removed: false }, en),
    relationWord('none', en), roleWord('헤드', en), meLine(en), noticeHead(en), peerRule(en),
  ];
  all.forEach((s, i) => noHangul(String(s), `en #${i}`));
  assert.ok(noticeText(['x'], en).endsWith('Current links: `atrium me`.'));
  assert.match(childNotice({ role: '워커', name: 'w1', depth: 2, lang: en }), /is your "worker"\.\n.*atrium prompt w1 "<task>"/);
  assert.match(peerNotice({ name: 'p', lang: en }), /as your peer\. It is not a worker/);
  assert.match(askNoticeText({ child: 'w1', ask: { questions: [{ question: 'Q', options: ['A'] }] }, lang: en }), /^\[Atrium\] A sub-session asked a question: @w1 opened/);
  assert.throws(() => parseAnswers({ questions: [{ question: 'Q', options: ['A'] }] }, ['3'], en), (e) => e.code === 'bad_request' && !HANGUL.test(e.message) && /1-1/.test(e.message));
  assert.deepEqual(parseAnswers({ questions: [{ question: 'Q', options: ['A'] }] }, ['free'], en), [{ text: 'free', label: 'text: free' }]);
  const two = { questions: [{ question: 'Q', options: ['A'] }, { question: 'R', options: ['B'] }] };
  assert.throws(() => claudeAnswerInput(two, parseAnswers(two, ['1', 'x'], en), en), (e) => e.code === 'answer_in_terminal' && !HANGUL.test(e.message));
  assert.equal(humanCardQuestion({ name: 'a', kind: 'merge_failed', line: 'x'.repeat(400), lang: en }).length, humanCardQuestion({ name: 'a', kind: 'merge_failed', line: 'x'.repeat(400) }).length, '카드 질문 상한(ko와 같은 자르기)');
});

test('P420 영어 관계 줄도 판의 관계 줄로 뗀다(카드에는 사람·부모의 지시만)', () => {
  assert.equal(promptTask(relationHeader({ relation: 'sub', parent: 'ld', lang: 'en' }) + '\n\ndo it'), 'do it');
  assert.equal(promptTask(relationHeader({ relation: 'peer', parent: 'ld', lang: 'en' }) + '\n\ncrawl'), 'crawl');
  assert.equal(promptTask(quickHeader({ name: 'a1', lang: 'en' }) + '\n\nfix it'), 'fix it');
  const spec = mergeRequestSpec({ branch: 'worktree-a1', tip: 'abc', ahead: 1, dirty: 0, target: 'dev', lang: 'en' });
  assert.equal(promptTask(mergeRequestHeader({ unitId: 'u1', lang: 'en' }) + '\n\n' + spec).split('\n')[0], 'Landing: worktree-a1 → dev'); // 병합 봇을 걷어 Merge handoff → Landing
});

test('P420 역할: 코드로 저장하고 옛 한국어 값(워커·헤드·동료)도 같은 역할로 읽는다. 글에는 받는 쪽 언어의 낱말', () => {
  assert.deepEqual([DEFAULT_ROLE, HEAD_ROLE, PEER_ROLE], ['worker', 'head', 'peer']);
  assert.deepEqual(['워커', '헤드', '동료', 'worker', '리뷰어', null].map(roleCode), ['worker', 'head', 'peer', 'worker', '리뷰어', null]);
  assert.deepEqual(['worker', '워커', 'head', '헤드', 'peer', '동료'].map((r) => roleWord(r, 'ko')), ['워커', '워커', '헤드', '헤드', '동료', '동료']);
  assert.deepEqual(['worker', '워커', 'head', '헤드', 'peer', '동료'].map((r) => roleWord(r, 'en')), ['worker', 'worker', 'head', 'head', 'peer', 'peer']);
  assert.equal(roleWord('리뷰어', 'en'), '리뷰어', '사람이 지은 역할은 그대로');
  assert.equal(roleWord(null, 'en'), null);
  // 옛 값으로 저장된 하위의 알림(한국어 판)은 P420 전과 같다
  assert.equal(childNotice({ role: '워커', name: 'w1', depth: 2 }), childNotice({ role: 'worker', name: 'w1', depth: 2 }));
});

test('P420 언어 고르기: 묶음 글은 보낼 때 그 세션의 언어(format(lines, sessionId)), 워크트리 사라짐은 부모의 언어', async () => {
  const sent = [];
  const nb = new NoticeBatcher({ batchMs: 5, canSend: () => true, format: (lines, sid) => noticeText(lines, sid === 'E' ? 'en' : 'ko'), send: (sid, text) => sent.push([sid, text]) });
  nb.add('E', 'x'); nb.add('K', 'y'); nb.flushAll();
  assert.ok(sent.find(([s]) => s === 'E')[1].endsWith('Current links: `atrium me`.'));
  assert.ok(sent.find(([s]) => s === 'K')[1].endsWith(ME_LINE));
  const queued = [];
  const mk = (lang) => {
    const parent = { sessionId: 'P', name: 'ld', ...(lang ? { lang } : {}), origin: 'board' };
    return { sessions: new Map([['P', parent]]), queue: { enqueue: (sid, text) => { queued.push(text); return { deliveryId: 'd' + queued.length }; } }, store: { saveRuntime() {}, addEvent() {} } };
  };
  const s = () => ({ sessionId: 'S', name: 'w1', parentSessionId: 'P', rt: { home: { path: 'p', branch: 'b' } } });
  assert.ok(tellParent(mk('en'), s(), (lang) => goneParentText({ name: 'w1', home: { path: 'p', branch: 'b' }, main: 'm', why: 'relaunch', lang })));
  assert.ok(tellParent(mk(null), s(), (lang) => goneParentText({ name: 'w1', home: { path: 'p', branch: 'b' }, main: 'm', why: 'relaunch', lang })));
  assert.ok(tellParent(mk('en'), s(), '옛 꼴(글)도 받는다'));
  noHangul(queued[0], '영어 부모');
  assert.ok(queued[1].startsWith('[Atrium] @w1의 워크트리'), 'lang 없는 옛 판 세션은 ko');
  assert.equal(queued[2], '옛 꼴(글)도 받는다');
});
