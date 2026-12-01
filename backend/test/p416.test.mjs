// P416 판 언어 길과 판 알림 머리(1단계 U1): 머리는 언어와 상관없이 [Atrium], 옛 머리도 판 알림으로 알아본다.
// 세션은 띄울 때의 판 언어를 sessions.lang에 두고 env ATRIUM_LANG으로 CLI에 넘긴다. 백엔드 글 사전 틀(texts/), 한글 줄 장부(check:hangul), 언어별 글 상한 틀.
// 불변식: 판이 새로 짓는 알림은 [Atrium]으로 시작하고, 옛 머리 다섯 꼴(관계 줄은 관계:·Relationship:)도 지금처럼 판 알림·관계 줄로 뗀다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BOARD_PREFIX, isBoardNotice, promptTask, startsAsBoardNotice, dropBoardHead, dropBoardLines } from '../src/text.mjs';
import { langOf, boardLangOf, boardLangOfBackend, sessionLangOf, envLang } from '../src/lang.mjs';
import { makeT, textProblems } from '../src/texts/index.mjs';
import { Store } from '../src/store.mjs';
import { Branch } from '../src/branch.mjs';
import { relationHeader } from '../src/branch-relations.mjs';
import { noticeText } from '../src/link-notice.mjs';
import { BOARD_SYSTEM_PROMPT } from '../src/launch.mjs';
import { HARNESS_PROMPT } from '../src/harness.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { NEWS_HEAD, NOTICE_HEAD, BRIEF_NEWS } from '../src/verbs-notice.mjs';
import { NOTICE_HEAD as CHILD_ASK_HEAD } from '../src/child-asks.mjs';
import { limitOf } from './text-limits.mjs';
import { countAll, grown, readLedger, codeOnly } from '../tools/check-hangul.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OLD_HEADS = ['[Atrium 보드]', '[Atrium 판]', '[atrium 보드]', '[multitask 판]', '[mtask 보드]'];

test('P416 머리: 새 머리 [Atrium]과 옛 머리 다섯 꼴 모두 판 알림, 관계 줄(관계:·Relationship:)은 떼고 지시만', () => {
  assert.equal(BOARD_PREFIX, '[Atrium]');
  for (const h of [BOARD_PREFIX, ...OLD_HEADS, '[Atrium Board]']) {
    assert.ok(isBoardNotice(`${h} @w1가 일 u1을 닫았다: ok`), h);
    assert.ok(startsAsBoardNotice(`${h} x`), h + ': 에이전트가 이 머리로 보낼 수 없다');
    assert.equal(promptTask(`${h} 관계: 너는 @ld의 하위 워커다.\n${h} 끝나면 done\n\n할 일`), '할 일', h);
    assert.equal(promptTask(`${h} Relationship: you are a worker of @ld.\n${BOARD_PREFIX} Close with done.\n\nTask`), 'Task', h);
    assert.equal(dropBoardHead(`${h} 맡긴 일이 멈췄다`), '맡긴 일이 멈췄다', h);
  }
  // 섞인 묶음(peer 쪽 일 머리는 아직 옛 머리일 수 있다): 줄마다 뗀다
  assert.equal(promptTask('[Atrium 보드] 관계: 하위\n[Atrium] 끝나면\n[Atrium 보드] 사람이\n\n일'), '일');
  assert.equal(dropBoardLines('[Atrium 보드] a\n[Atrium] b\n\n본문 [Atrium] 그대로'), '본문 [Atrium] 그대로');
  // 머리가 아닌 것
  for (const s of ['[Atriumx] a', 'Atrium 보드', '사람 글 [Atrium] 가운데', '[결정] 질문 → 예']) assert.ok(!isBoardNotice(s), s);
  assert.equal(promptTask('[Atrium] 맡긴 일이 멈췄다: @w1'), null, '관계 줄 없는 알림은 일이 아니다');
});

test('P416 판이 짓는 알림과 안내문: [Atrium]으로 시작, 안내문은 옛 머리도 같다고 말한다', () => {
  assert.ok(relationHeader({ relation: 'sub', parent: 'ld' }).startsWith('[Atrium] 관계:'));
  assert.ok(relationHeader({ relation: 'peer', parent: 'ld' }).startsWith('[Atrium] 관계:'));
  assert.ok(noticeText(['@a와 @b를 이었다']).startsWith('[Atrium] '));
  for (const h of [NEWS_HEAD, NOTICE_HEAD, CHILD_ASK_HEAD]) assert.ok(h.startsWith('[Atrium] '), h);
  for (const [name, text] of [['board', BOARD_SYSTEM_PROMPT], ['harness', HARNESS_PROMPT], ['orch-sub', orchPromptLines('sub').join('\n')], ['orch-free', orchPromptLines('free').join('\n')]]) {
    assert.ok(text.includes('[Atrium]'), name + ': 새 머리');
    assert.ok(text.includes('[Atrium 보드]'), name + ': 옛 머리도 판 알림이라고 말한다(P416 전 세션과 같은 뜻)');
  }
  // P416 전에 띄운 세션: 다음 전달 앞에 한 번 "판 알림 머리는 이제 [Atrium]" 안내(verbs-notice BRIEF_NEWS, 장부 P416)
  const n = BRIEF_NEWS.find((x) => x.id === 'atrium-prefix');
  assert.ok(n && n.line.includes('[Atrium]') && n.line.includes('[Atrium 보드]') && !n.orch && !n.needs);
  // 판이 짓는 글에 옛 머리를 새로 쓰지 않는다(peer 영역 work-units·lane·plan은 그쪽 단위가 바꾼다)
  const src = path.join(HERE, '..', 'src');
  const PEER = /^(work-units|lane-[a-z]+|plan[a-z-]*)\.(mjs|md)$/;
  const bad = [];
  for (const f of fs.readdirSync(src).filter((f) => /\.(mjs|md)$/.test(f) && !PEER.test(f))) {
    const body = f.endsWith('.mjs') ? codeOnly(fs.readFileSync(path.join(src, f), 'utf8')) : fs.readFileSync(path.join(src, f), 'utf8');
    body.split('\n').forEach((l, i) => { if (/\[(?:atrium|multitask|mtask)\s*(?:보드|판)\]/i.test(l) && !/(예전|옛) `?"?\[Atrium 보드\]/.test(l)) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`); });
  }
  assert.deepEqual(bad, [], '옛 머리로 짓는 글이 남았다:\n' + bad.join('\n'));
});

test('P416 언어 값: 판 언어(en 기본), 세션 언어(띄울 때 값, P416 전 판 세션은 ko, 가져온 세션은 판 언어), CLI env', () => {
  assert.equal(langOf('ko'), 'ko'); assert.equal(langOf('KO '), 'ko'); assert.equal(langOf('en'), 'en'); assert.equal(langOf(null), 'en'); assert.equal(langOf('fr'), 'en');
  assert.equal(boardLangOf({ get: () => ({ language: 'ko' }) }), 'ko');
  assert.equal(boardLangOf({ language: 'en' }), 'en');
  assert.equal(boardLangOf({ get: () => { throw new Error('x'); } }), 'en');
  assert.equal(boardLangOfBackend({}), 'en');
  assert.equal(boardLangOfBackend({ features: { settings: { get: () => ({ language: 'ko' }) } } }), 'ko');
  assert.equal(sessionLangOf({ lang: 'en', origin: 'board' }, 'ko'), 'en', '띄울 때 값이 판 언어보다 앞선다');
  assert.equal(sessionLangOf({ lang: 'ko' }, 'en'), 'ko');
  assert.equal(sessionLangOf({ origin: 'board' }, 'en'), 'ko', 'P416 전에 띄운 판 세션은 한국어 안내문을 받았다');
  assert.equal(sessionLangOf({}, 'en'), 'ko', 'origin 없음 = board');
  assert.equal(sessionLangOf({ origin: 'imported' }, 'en'), 'en', '판이 띄우지 않은 세션은 판 언어');
  assert.equal(sessionLangOf(null, 'ko'), 'ko');
  assert.equal(envLang({ ATRIUM_LANG: 'ko' }), 'ko'); assert.equal(envLang({ MTASK_LANG: 'ko' }), 'ko'); assert.equal(envLang({}), 'en'); assert.equal(envLang({}, 'ko'), 'ko');
});

test('P416 세션 표 lang: 띄울 때 적고, 판을 다시 열어도 읽는다(값 없는 옛 행은 null)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p416-'));
  try {
    const file = path.join(d, 'b.db');
    let st = new Store(file);
    const base = { name: 'w', cwd: d, permissionMode: 'default', createdAt: Date.now(), runtime: null };
    st.insertSession({ ...base, sessionId: 's-en', lang: 'en' });
    st.insertSession({ ...base, sessionId: 's-old' });
    assert.equal(st.getSession('s-en').lang, 'en');
    assert.equal(st.getSession('s-old').lang, null);
    st.updateSession('s-old', { lang: 'ko' });
    assert.equal(st.getSession('s-old').lang, 'ko');
    st.close && st.close();
    st = new Store(file);
    assert.deepEqual(st.openSessions().map((s) => [s.sessionId, s.lang]).sort(), [['s-en', 'en'], ['s-old', 'ko']]);
    st.close && st.close();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('P416 세션 env ATRIUM_LANG: 세션 값, 띄우기 전(세션 없음)은 판 언어', () => {
  const sessions = new Map([['a', { sessionId: 'a', lang: 'en', origin: 'board' }], ['b', { sessionId: 'b', origin: 'board' }]]);
  const fake = { b: { cfg: { profile: 'dev', terminalSession: 'atrium-dev-x', port: 1, dataDir: 'D' }, sessions, features: { settings: { get: () => ({ language: 'ko' }) } } }, token: () => 'tok' };
  const envFor = (id, o) => Branch.prototype.envFor.call(fake, id, o);
  assert.equal(envFor('a').ATRIUM_LANG, 'en');
  assert.equal(envFor('b').ATRIUM_LANG, 'ko', 'P416 전 세션');
  assert.equal(envFor('new').ATRIUM_LANG, 'ko', '띄우기 전에는 판 언어');
  fake.b.features.settings.get = () => ({ language: 'en' });
  assert.equal(envFor('new', { token: false }).ATRIUM_LANG, 'en');
  assert.equal(envFor('new', { token: false }).ATRIUM_SESSION_TOKEN, undefined);
});

test('P416 글 사전 틀: 없는 열쇠는 en, en에도 없으면 던짐, 영역 파일마다 en에 한글 없음·ko 열쇠는 en에도', async () => {
  const T = { en: { hi: 'Hello', who: ({ name }) => `Hi @${name}` }, ko: { hi: '안녕', who: ({ name }) => `@${name} 안녕` } };
  const t = makeT(T, 'demo');
  assert.equal(t('ko', 'hi'), '안녕'); assert.equal(t('en', 'hi'), 'Hello'); assert.equal(t(null, 'hi'), 'Hello');
  assert.equal(t('ko', 'who', { name: 'w1' }), '@w1 안녕');
  assert.equal(makeT({ en: { only: 'E' }, ko: {} })('ko', 'only'), 'E', 'ko에 없으면 en');
  assert.throws(() => t('en', 'nope'), /없는 열쇠 nope/);
  assert.deepEqual(textProblems({ en: { a: '가' }, ko: { a: '가', b: '나' } }, 'x').length, 2);
  const dir = path.join(HERE, '..', 'src', 'texts');
  const probs = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'index.mjs')) {
    const m = await import(pathToFileURL(path.join(dir, f)).href);
    assert.ok(m.TEXTS && m.TEXTS.en, f + ': export const TEXTS = { en, ko }');
    probs.push(...textProblems(m.TEXTS, f));
  }
  assert.deepEqual(probs, [], probs.join('\n'));
});

test('P416 한글 줄 장부: 장부보다 는 파일이 없다(cd backend && npm run check:hangul)', () => {
  const up = grown(countAll(), readLedger());
  assert.deepEqual(up, [], '한국어 고정 글이 늘었다. 글은 backend/src/texts/ 사전으로(npm run check:hangul이 줄을 보인다): ' + JSON.stringify(up));
  // 주석 떼기: 정규식·템플릿 안 따옴표와 // 주석
  assert.equal(codeOnly("const a = /[\"']/; // 주석\nconst b = `${x.replace(/[\"\\\\]/g, '')}` // 주석").includes('주석'), false);
  assert.ok(codeOnly("const s = '한글'; // 주석").includes('한글'));
  assert.ok(codeOnly('const t = `a ${b ? \'가\' : "나"} c`;').includes('가'));
});

test('P416 언어별 글 상한 틀: ko는 지금 상한 그대로, 영어 상한이 없으면 까닭을 말하며 던짐', () => {
  assert.equal(limitOf('p181-board'), limitOf('p181-board', 'ko'));
  assert.ok(limitOf('p181-board', 'en') > limitOf('p181-board'), 'P418: 영어 상한(stepsEn)은 따로'); // P418 전에는 영어 상한이 없어 던졌다
  assert.throws(() => limitOf('nope', 'en'), /없는 상한/);
});
