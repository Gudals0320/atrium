// P418 세션 시작 글 언어(영어 전환 U2): 판 안내문·하네스 안내문·자체 오케스트레이션 안내문·atrium 스킬·플러그인 설명·새 안내/새 명령 알림이
//   세션 언어(띄울 때의 판 언어, sessions.lang)를 따른다. 플러그인은 언어마다 한 벌(ko는 옛 자리 <데이터>/plugin, en은 <데이터>/plugin/en).
// 불변식: ① 한국어 판 글은 P418 전과 한 글자도 같다(안내문 해시가 P416 장부 줄과 같고, 스킬은 옮기기 전 해시와 같다). ② 영어 판 글에 한글이 없다.
//   ③ 하네스·오케스트레이션 안내문은 줄바꿈·따옴표 없음(Codex -c 값). ④ 영어 글 상한(text-limits.mjs stepsEn). ⑤ 세션은 띄울 때의 언어로 플러그인·안내문을 받는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { BOARD_SYSTEM_PROMPT, boardSystemPrompt, RECORD_RULES, writeBoardPlugin, buildResumeArgv } from '../src/launch.mjs';
import { HARNESS_PROMPT, harnessPrompt } from '../src/harness.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { boardSkill, Branch, childShims } from '../src/branch.mjs';
import { BRIEF_LEDGER, BRIEF_NEWS, NEWS_IDS, VERB_BRIEFS, briefHashes, briefVariants, boardPromptOf, newsLine, noticeLine, ledgerProblems, BriefNotices, stampOf, EN_SUFFIX } from '../src/verbs-notice.mjs';
import { VERB_NAMES, VERBS, KNOW_RULE, PEER_RULE } from '../src/cli-contract.mjs';
import { TEXTS as BRIEF } from '../src/texts/brief.mjs';
import { TEXTS as SKILL } from '../src/texts/skill.mjs';
import { textProblems } from '../src/texts/index.mjs';
import { Backend } from '../src/backend.mjs';
import { LIMITS, limitOf, measureAll, sizeOf } from './text-limits.mjs';

const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 12);

test('P418 한국어 판: 안내문·스킬·알림은 P418 전과 같은 글', () => {
  const p416 = BRIEF_LEDGER.find((e) => e.by === 'P416');
  const p441 = BRIEF_LEDGER.find((e) => e.by === 'P441'); // P441: OmO 하위 안내문(orch-sub)에 한 길로 묻기 한 문장을 더했다(그 밖의 꼴은 P416 그대로)
  const p443 = BRIEF_LEDGER.find((e) => e.by === 'P443'); // P443: 판·하네스·OmO 하위 안내문에 이어 가기 규칙을 더했다(orch-free는 그대로)
  const p453 = BRIEF_LEDGER.find((e) => e.by === 'P453'); // P453: 하네스 안내문에 원격 리눅스 워커 한 줄(그 밖의 꼴은 P443 그대로)
  assert.equal(p443.hashes['orch-free'], p416.hashes['orch-free']);
  for (const k of Object.keys(p443.hashes)) if (k !== 'harness' && k !== 'harness-en') assert.equal(p453.hashes[k], p443.hashes[k], k + ': P453은 하네스 안내문만');
  void p441;
  const k7 = BRIEF_LEDGER.find((e) => e.by === 'K7'); // K7: 맡기기 전 찾기에 관할 정본(--for). K3: know 안내를 관할 정본부터로 바꾸고 겹친 말을 덜었다(모든 꼴)
  const k20 = BRIEF_LEDGER.find((e) => e.by === 'K20'); // K20: 메모리 경계 한 문장(모든 꼴), 겹친 말을 덜어 상한 안에
  assert.ok(k7);
  const dc = BRIEF_LEDGER.find((e) => e.by === 'done-autoclose'); // done-autoclose: 판·하네스 안내문의 되살리기 한 줄(제 끝난 워커는 스스로). 그 밖의 꼴은 K20 그대로
  const lu = BRIEF_LEDGER.find((e) => e.by === 'large-units'); // large-units: 판 안내문의 워커 한 줄(큰 일 하나에 워커 하나, 일 안의 분할은 서브에이전트). 그 밖의 꼴은 done-autoclose 그대로
  assert.equal(BRIEF_LEDGER.at(-1), lu);
  for (const k of Object.keys(dc.hashes)) if (!/^board(-en)?$/.test(k)) assert.equal(lu.hashes[k], dc.hashes[k], k + ': large-units는 판 안내문만');
  for (const k of Object.keys(k20.hashes)) if (!/^(board|harness)(-en)?$/.test(k)) assert.equal(dc.hashes[k], k20.hashes[k], k + ': done-autoclose는 판·하네스 안내문만');
  const now = briefHashes();
  for (const k of Object.keys(p416.hashes)) assert.equal(now[k], lu.hashes[k], k + ': ko 안내문 해시가 장부 끝 줄과 같다(글이 그대로)');
  assert.equal(BOARD_SYSTEM_PROMPT, boardSystemPrompt('ko'));
  assert.equal(HARNESS_PROMPT, harnessPrompt('ko'));
  // 스킬과 새 안내 한 줄(P418 전 boardSkill()·boardSkill('delegate')·newsLine(NEWS_IDS)의 sha256 앞 12자)
  assert.equal(sha(boardSkill()), '902df688b0b4'); // moderator: 모더레이터 한 줄(그 전 fa0f0b7aa3e3). qa-rules: 지시에 돌릴·뺄 확인, --review로 맡길 위험한 일의 뜻(그 전 99f8b8402f94). large-units: 큰 일 하나에 워커 하나, 같은 파일은 한 워크트리에, 일 안은 서브에이전트로(그 전 b49c419e20eb). done-autoclose: 끝난 워커는 보드가 닫는다, 제 끝난 워커는 스스로 되살린다(그 전 5e49a8743a71). card-replies: --no-wait·확인 답은 쉬면 온다(그 전 ccb52847cd39). 모델 이름은 정확히(그 전 612578d9c460). lean-workers: 가볍게 띄우기·--keep 한 줄, 다른 줄을 덜어 p504 상한 안에(그 전 9f3e8460dcb4). 병합 봇을 걷어 merge.json land merger 한 문장을 뺐다(그 전 c1d3e0a66e62). k16: 모아 보고·착지 줄과 브랜치 워커 착지 줄(그 전 5fa1b4c2b6a4). K3: 지시 쓰는 법에 관할 정본(atrium know --for)(그 전 e32d3db49dfe). P453: 원격 리눅스 한 줄(그 전 efcc4faa088c). P441: 질문 창 줄에 한 길로만 답하기·--wait 중 prompt는 기다림의 답(그 전 4e00851329b9). P433: 조건 예약(그 전 c2cca9feb164)
  assert.equal(sha(boardSkill('delegate')), '8b3903084b28'); // moderator: 같은 줄(그 전 8c1c37b5368d). qa-rules: 같은 줄(그 전 fdbb97407a9a). large-units: 같은 줄(그 전 ae544b88f57e). done-autoclose: 같은 줄(그 전 15ce1702de6d). card-replies: 같은 줄(그 전 374ba153dd66). 모델 이름은 정확히(그 전 6229d129e22f). lean-workers: 같은 줄(그 전 95fba9550a39). 병합 봇: 같은 문장(그 전 7a60e3212d75). k16: 같은 줄(그 전 30cf194e4081). K3: 같은 줄(그 전 3c026e6b9128). P453: 같은 줄(그 전 7e9251fb1235). P441: 같은 줄(그 전 e30c19155565). P433: 같은 줄(그 전 6e578ecf4447)
  assert.equal(sha(newsLine(NEWS_IDS)), '0517c341feb7'); // K3: canon-first 한 줄, 다른 줄의 군말을 덜었다(그 전 68175c1839a4). P443: resume 한 줄(그 전 caba765ae732)
  assert.equal(noticeLine(['ask', 'todo']), "[Atrium] 판 명령이 늘었다: atrium ask(사람이 정할 질문을 결정 카드로 남기기), atrium todo(사람에게 넘기는 일·명령·확인·미룬 일을 할 일 카드로 남기기)(자세히는 atrium help)");
  assert.ok(KNOW_RULE.startsWith('시작할 때') && PEER_RULE.startsWith('동료에게'), 'cli-contract 옛 이름은 한국어 판');
  // 세션 값이 없는 판 세션(P416 전)은 한국어 안내문
  assert.equal(boardPromptOf({ kind: 'claude' }), BOARD_SYSTEM_PROMPT);
  assert.equal(boardPromptOf({ kind: 'claude', lang: 'ko' }), BOARD_SYSTEM_PROMPT);
});

test('P418 영어 판: 세션 시작 글에 한글이 없다', () => {
  const texts = {
    board: boardSystemPrompt('en'), harness: harnessPrompt('en'), record: RECORD_RULES.en,
    'orch-sub': orchPromptLines('sub', 'en').join('\n'), 'orch-free': orchPromptLines('free', 'en').join('\n'),
    skill: boardSkill('atrium', 'en'), legacy: boardSkill('delegate', 'en'),
    news: newsLine(NEWS_IDS, 'en'), notice: noticeLine(VERB_NAMES.filter((v) => v !== 'help'), VERBS, 'en'),
    ...briefVariants('en'),
  };
  for (const [k, t] of Object.entries(texts)) assert.ok(!HANGUL.test(t), k + ': ' + (t.match(new RegExp('.{0,30}' + HANGUL.source + '.{0,30}')) || [''])[0]);
  assert.equal(boardPromptOf({ kind: 'claude', lang: 'en' }), texts.board);
  assert.equal(boardPromptOf({ kind: 'codex', lang: 'en' }), texts.harness);
  assert.ok(texts.board.includes('[Atrium]') && texts.harness.includes('[Atrium]'), '알림 머리');
  assert.ok(texts.board.includes('[Atrium] Relationship:'), '관계 줄(영어 판 머리)');
  // 영어 판에 없는 동사 뜻이 없다(새 동사는 texts/brief.mjs verb.<동사>를 en·ko 둘 다)
  for (const vb of VERB_NAMES.filter((x) => x !== 'help')) assert.ok(VERB_BRIEFS.en[vb], 'en verb.' + vb);
  for (const n of BRIEF_NEWS) assert.ok(BRIEF.en['news.' + n.id], 'en news.' + n.id);
  assert.deepEqual([...textProblems(BRIEF, 'brief'), ...textProblems(SKILL, 'skill')], []);
});

test('P418 하네스·오케스트레이션 안내문: 영어도 줄바꿈·따옴표 없이(Codex -c 값, 한 줄)', () => {
  for (const t of [harnessPrompt('en'), ...orchPromptLines('sub', 'en'), ...orchPromptLines('free', 'en')]) assert.ok(!/["'\n]/.test(t), t.slice(0, 80));
  assert.equal(orchPromptLines('sub', 'en').length, orchPromptLines('sub').length);
  assert.equal(orchPromptLines('free', 'en').length, orchPromptLines('free').length);
});

test('P418 영어 글 상한(text-limits.mjs stepsEn, cd backend && npm run check:skill)', () => {
  const t = measureAll('en');
  const ok = (id) => { const l = LIMITS.find((x) => x.id === id); const n = sizeOf(l.subject, t[l.subject]); return l.op === '<' ? n < limitOf(id, 'en') : n <= limitOf(id, 'en'); };
  assert.ok(ok('p8'), 'p8 en ' + limitOf('p8', 'en'));
  assert.ok(ok('p41'), 'p41 en ' + limitOf('p41', 'en'));
  assert.ok(ok('p46'), 'p46 en ' + limitOf('p46', 'en'));
  assert.ok(ok('p143-board'), 'p143-board en ' + limitOf('p143-board', 'en'));
  assert.ok(ok('p204-board'), 'p204-board en ' + limitOf('p204-board', 'en'));
  assert.ok(ok('p181-board'), 'p181-board en ' + limitOf('p181-board', 'en'));
  assert.ok(ok('p181-harness'), 'p181-harness en ' + limitOf('p181-harness', 'en'));
  assert.ok(ok('p334-record'), 'p334-record en ' + limitOf('p334-record', 'en'));
  assert.ok(ok('p375-news-all'), 'p375-news-all en ' + limitOf('p375-news-all', 'en'));
  assert.ok(ok('p375-news-line'), 'p375-news-line en ' + limitOf('p375-news-line', 'en'));
  for (const l of LIMITS) assert.ok(Number.isFinite(limitOf(l.id, 'en')), l.id + ': stepsEn');
});

test('P418 장부: en 꼴은 -en 이름으로 P418 줄부터, ko 해시는 그대로', () => {
  const p418 = BRIEF_LEDGER.find((e) => e.by === 'P418');
  assert.ok(p418 && p418.quiet);
  for (const k of Object.keys(briefVariants('en'))) assert.ok(p418.hashes[k + EN_SUFFIX], k);
  assert.deepEqual(ledgerProblems(), []);
  // en 꼴은 그 전 줄에 없어도 된다, 처음 적은 줄 뒤에서 빠지면 떨어진다
  const cur = { board: 'a', 'board-en': 'b' };
  assert.deepEqual(ledgerProblems(cur, [{ by: 'X', hashes: { board: 'z' }, quiet: 'q' }, { by: 'Y', hashes: { board: 'a', 'board-en': 'b' }, quiet: 'q' }], { news: [] }), []);
  assert.equal(ledgerProblems(cur, [{ by: 'X', hashes: { board: 'z', 'board-en': 'c' }, quiet: 'q' }, { by: 'Y', hashes: { board: 'a' }, quiet: 'q' }], { news: [] }).length, 2);
});

test('P418 플러그인: 언어마다 한 벌(스킬·판 안내문·설명), 세션은 띄울 때의 언어 것을 받는다', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p418-'));
  try {
    const br = new Branch({ store: { branchRows: () => [] }, bus: new EventEmitter() });
    const bin = childShims({ node: 'C:\\node\\node.exe', script: 'C:\\m\\bin\\atrium-child.mjs' });
    const plugins = { ko: writeBoardPlugin({ dir: path.join(d, 'plugin'), ...br.pluginExtra('ko'), bin }), en: writeBoardPlugin({ dir: path.join(d, 'plugin', 'en'), ...br.pluginExtra('en'), bin }) };
    assert.ok(plugins.ko.pluginDir.endsWith('/plugin/atrium'), 'ko는 옛 자리(P418 전 세션의 이어 가기 명령)');
    assert.ok(plugins.en.pluginDir.endsWith('/plugin/en/atrium') && plugins.en.systemPromptFile.endsWith('/plugin/en/board-system-prompt.md'));
    const read = (p, ...r) => fs.readFileSync(path.join(p, ...r), 'utf8');
    assert.equal(read(plugins.en.pluginDir, 'skills', 'atrium', 'SKILL.md'), boardSkill('atrium', 'en'));
    assert.equal(read(plugins.ko.pluginDir, 'skills', 'atrium', 'SKILL.md'), boardSkill('atrium', 'ko'));
    assert.equal(read(plugins.en.systemPromptFile), boardSystemPrompt('en') + '\n');
    assert.equal(read(plugins.ko.systemPromptFile), BOARD_SYSTEM_PROMPT + '\n');
    assert.ok(!HANGUL.test(read(plugins.en.pluginDir, '.claude-plugin', 'plugin.json')));
    assert.ok(HANGUL.test(read(plugins.ko.pluginDir, '.claude-plugin', 'plugin.json')));
    // 고르기: 세션 값(띄울 때의 판 언어) → 판 언어가 바뀌어도 그대로. 값 없는 옛 판 세션은 ko, 세션 없이(띄우기 전) 부르면 판 언어
    let lang = 'en';
    const fake = { plugins, plugin: plugins.ko, boardLang: () => lang, sessionLang: Backend.prototype.sessionLang, orchPrompt: () => null };
    fake.pluginFor = (s, sc) => Backend.prototype.pluginFor.call(fake, s, sc);
    const pf = (s) => fake.pluginFor(s);
    assert.equal(pf({ lang: 'en' }), plugins.en);
    assert.equal(pf({ lang: 'ko' }), plugins.ko);
    assert.equal(pf({ origin: 'board' }), plugins.ko, 'P416 전 세션');
    assert.equal(pf(null), plugins.en);
    lang = 'ko';
    assert.equal(pf({ lang: 'en' }), plugins.en, '판 언어를 바꿔도 띄운 세션은 그 언어');
    assert.equal(pf(null), plugins.ko);
    // 깨우기·되살리기의 실행 값(launchOf → 이어 가기 명령)도 그 언어의 --plugin-dir·--append-system-prompt-file
    const s = { sessionId: 's1', settingsPath: 'S.json', permissionMode: 'default', lang: 'en', resumeArgv: ['claude', '--plugin-dir', 'old'], rt: {} };
    const argv = buildResumeArgv({ claudeCommand: 'claude', ...Backend.prototype.launchOf.call({ ...fake, briefNotices: null }, s, { launch: false }) });
    assert.equal(argv[argv.indexOf('--plugin-dir') + 1], plugins.en.pluginDir);
    assert.equal(argv[argv.indexOf('--append-system-prompt-file') + 1], plugins.en.systemPromptFile);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('P418 하네스 세션: 세션 언어의 안내문 파일·글', () => {
  const hf = { binDir: null, promptFile: 'K/harness-system-prompt.md', promptFiles: { ko: 'K/harness-system-prompt.md', en: 'K/en/harness-system-prompt.md' } };
  const fake = { harnessFiles: hf, branch: null, cfg: { dataDir: os.tmpdir() }, usage: null, boardLang: () => 'ko', sessionLang: Backend.prototype.sessionLang, orchPrompt: () => null };
  const hl = (lang) => Backend.prototype.harnessLaunchOf.call(fake, { sessionId: 'h1', kind: 'codex', startCommand: '', harnessPlan: {}, rt: { term: {} }, lang });
  const en = JSON.stringify(hl('en')), ko = JSON.stringify(hl('ko'));
  assert.ok(en.includes('You run inside a session launched by the Atrium board'), en.slice(0, 300));
  assert.ok(!en.includes('너는 Atrium 보드가'), '영어 세션에 한국어 안내문이 없다');
  assert.ok(ko.includes('너는 Atrium 보드가 띄운 세션 안에서 돈다'), ko.slice(0, 300));
});

test('P418 새 안내·새 명령 알림: 받는 세션의 언어로', () => {
  const mk = (lang) => {
    const s = { sessionId: 'n-' + (lang || 'old'), name: 'w', kind: 'claude', origin: 'board', ...(lang ? { lang } : {}), briefStamp: { contract: 1, verbs: VERB_NAMES.filter((v) => v !== 'ask'), hash: 'x', at: 0, why: 'launch', news: [] } };
    const b = { sessions: new Map([[s.sessionId, s]]), store: { updateSession() {}, addEvent() {} }, features: { settings: { get: () => ({ language: 'en' }) } }, log() {} };
    return new BriefNotices(b, { promptOf: (x) => boardPromptOf(x) }).attach(s.sessionId);
  };
  const en = mk('en'), ko = mk('ko'), old = mk(null);
  assert.ok(en.startsWith('[Atrium] New board commands: atrium ask (') && en.includes('[Atrium] New board guidance:'), en);
  assert.ok(!HANGUL.test(en), en);
  assert.ok(ko.startsWith('[Atrium] 판 명령이 늘었다: atrium ask(') && ko.includes('[Atrium] 판 안내가 늘었다:'), ko);
  assert.equal(old, ko, '값 없는 판 세션(P416 전)은 한국어');
  assert.ok(stampOf({ text: boardPromptOf({ kind: 'claude', lang: 'en' }) }).hash);
});
