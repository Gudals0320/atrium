// P443 압축·다시 시작 뒤 이어 가기(사람 결정 카드 #1067 "둘 다 추천안으로 go"): 판 안내문(모든 하네스) + Claude Code 압축 뒤 hook.
// 불변식: ① 이어 가기 규칙(resumeRule)은 판·하네스 안내문과 자체 오케스트레이션 하위 안내문에 있고 독립(free)에는 없다.
//   ② 그 규칙은 하네스마다 안내문이 들어가는 길(Claude Code 판 플러그인 안내문 파일, 그 밖은 하네스 안내문, OmO 하위는 orch 줄)에 실린다.
//   ③ 세션 설정 파일의 SessionStart hook은 matcher compact인 command 하나이고, 판의 node로 판 플러그인 폴더의 compact-notice.mjs를 불러 알림 파일을 바이트 그대로 찍는다(http hook은 그대로).
//   ④ 그 hook은 판이 세션마다 만드는 설정 파일에만 쓰인다(사용자 ~/.claude/settings.json은 건드리지 않는다).
//   ⑤ 진행 메모 자리는 작업 폴더의 git 뿌리/.atrium/progress/<워커>-<일>.md이고 .atrium/은 git 밖이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { boardSystemPrompt, writeBoardPlugin, writeSessionSettings, compactHook, HOOK_EVENTS, COMPACT_NOTICE_SCRIPT } from '../src/launch.mjs';
import { harnessPrompt } from '../src/harness.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { Branch } from '../src/branch.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { BRIEF_NEWS, NEWS_IDS, newsFits, boardPromptOf } from '../src/verbs-notice.mjs';
import { briefText } from '../src/texts/brief.mjs';
import { TEXTS as CHILD } from '../src/texts/child.mjs';

const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), 'p443-' + p + '-'));
const LANGS = ['ko', 'en'];
// Claude Code가 Windows에서 hook 명령을 돌리는 sh(Git Bash). 없으면(그 밖 OS는 /bin/sh) 그 셸 확인은 건너뛴다
const shOf = () => ['C:/Program Files/Git/bin/bash.exe', '/bin/sh'].find((p) => fs.existsSync(p)) || null;

test('P443 ① 이어 가기 규칙은 판·하네스·OmO 하위 안내문에만(독립에는 없다)', () => {
  for (const lang of LANGS) {
    const rule = briefText(lang, 'resumeRule');
    assert.ok(rule.length > 40 && !rule.includes('\n') && !rule.includes('"'), lang + ': 한 줄, 따옴표 없음(Codex -c 값)');
    assert.ok(rule.includes('atrium item') && rule.includes('git log') && rule.includes('git diff'), lang);
    assert.ok(boardSystemPrompt(lang).split('\n').includes(rule), lang + ': 판 안내문에 한 줄로');
    assert.ok(harnessPrompt(lang).includes(rule), lang + ': 하네스 안내문');
    assert.ok(orchPromptLines('sub', lang).includes(rule), lang + ': 자체 오케스트레이션 하위');
    assert.ok(!orchPromptLines('free', lang).join(' ').includes(rule), lang + ': 자체 오케스트레이션 독립에는 없다(맡은 일이 없다)');
  }
  assert.ok(!HANGUL.test(briefText('en', 'resumeRule')) && !HANGUL.test(briefText('en', 'compactNotice')) && !HANGUL.test(briefText('en', 'news.resume')));
});

test('P443 ② 하네스마다 안내문이 들어가는 길에 실린다', () => {
  for (const lang of LANGS) {
    const rule = briefText(lang, 'resumeRule');
    for (const kind of ['claude', 'codex', 'opencode', 'pi', 'hermes']) assert.ok(boardPromptOf({ kind, lang }, null, lang).includes(rule), kind + ' ' + lang);
    const orch = { kind: 'opencode', lang, orch: { on: true } };
    assert.ok(boardPromptOf(orch, 'sub', lang).includes(rule), 'OmO 하위 ' + lang);
    assert.ok(!boardPromptOf(orch, 'free', lang).includes(rule), 'OmO 독립 ' + lang);
  }
  // Claude Code: 판 플러그인 안내문 파일(--append-system-prompt-file)과 압축 뒤 알림 파일
  const dir = tmp('plugin');
  try {
    for (const lang of LANGS) {
      const d = path.join(dir, lang);
      const r = writeBoardPlugin({ dir: d, lang });
      assert.ok(fs.readFileSync(r.systemPromptFile, 'utf8').includes(briefText(lang, 'resumeRule')));
      assert.equal(fs.readFileSync(r.compactNoticeFile, 'utf8'), briefText(lang, 'compactNotice') + '\n');
      assert.ok(r.compactNoticeFile.endsWith('/compact-notice.md'));
      assert.ok(r.compactNoticeScript.endsWith('/compact-notice.mjs'));
      assert.equal(fs.readFileSync(r.compactNoticeScript, 'utf8'), COMPACT_NOTICE_SCRIPT);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P443 ③ 세션 설정 파일의 압축 뒤 hook 꼴, 명령이 알림 글을 그대로 찍는다', () => {
  const dir = tmp('settings');
  try {
    const plug = writeBoardPlugin({ dir: path.join(dir, '판 데이터 dir', 'plugin'), lang: 'ko' }); // 빈칸과 한글이 든 자리
    const base = { hookUrl: 'http://127.0.0.1:1/hook', token: 't0k', sessionId: 's1' };
    const f1 = path.join(dir, 's1.json');
    writeSessionSettings({ ...base, file: f1, compactNotice: { node: process.execPath, script: plug.compactNoticeScript } });
    const s1 = JSON.parse(fs.readFileSync(f1, 'utf8'));
    assert.equal(s1.hooks.SessionStart.length, 1);
    const ss = s1.hooks.SessionStart[0];
    assert.equal(ss.matcher, 'compact');
    assert.equal(ss.hooks.length, 1);
    assert.equal(ss.hooks[0].type, 'command');
    assert.equal(ss.hooks[0].timeout, 5);
    assert.ok(!ss.hooks[0].command.includes('\\'), '경로는 / 꼴');
    assert.equal(ss.hooks[0].command, `"${process.execPath.replace(/\\/g, '/')}" "${plug.compactNoticeScript}"`, 'node와 스크립트, 늘 큰따옴표');
    for (const e of HOOK_EVENTS) if (e !== 'SessionStart') assert.equal(s1.hooks[e][0].hooks[0].type, 'http', e + ' http hook 그대로');
    // 명령을 셸로 돌리면 알림 글이 바이트 그대로(창 없이, stdout으로). 기본 셸(Windows cmd)과 sh(Git Bash 등, 있으면) 둘 다
    const want = briefText('ko', 'compactNotice') + '\n';
    assert.equal(execSync(ss.hooks[0].command, { windowsHide: true }).toString('utf8'), want);
    const sh = shOf();
    if (sh) assert.equal(execFileSync(sh, ['-c', ss.hooks[0].command], { windowsHide: true }).toString('utf8'), want);
    // 알림이 없으면 SessionStart hook도 없다(옛 꼴 그대로)
    const f2 = path.join(dir, 's2.json');
    writeSessionSettings({ ...base, file: f2 });
    const s2 = JSON.parse(fs.readFileSync(f2, 'utf8'));
    assert.ok(!HOOK_EVENTS.includes('SessionStart') ? !('SessionStart' in s2.hooks) : s2.hooks.SessionStart[0].hooks[0].type === 'http');
    assert.equal(compactHook(null), null);
    assert.equal(compactHook({ node: process.execPath }), null);
    assert.equal(compactHook({ script: plug.compactNoticeScript }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P443 ④ 사용자 설정은 건드리지 않는다: hook은 판이 세션마다 만드는 설정 파일에만', () => {
  const home = tmp('home');
  const dir = tmp('sessions');
  const keep = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  try {
    const user = path.join(home, '.claude', 'settings.json');
    fs.mkdirSync(path.dirname(user), { recursive: true });
    const before = JSON.stringify({ hooks: {}, model: 'x' });
    fs.writeFileSync(user, before);
    process.env.HOME = home; process.env.USERPROFILE = home;
    const f = path.join(dir, 's.json');
    writeSessionSettings({ file: f, hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: 's', compactNotice: { node: process.execPath, script: path.join(dir, 'n.mjs') } });
    assert.equal(fs.readFileSync(user, 'utf8'), before);
    assert.deepEqual(fs.readdirSync(dir), ['s.json']);
    assert.deepEqual(fs.readdirSync(path.join(home, '.claude')), ['settings.json']);
  } finally {
    for (const [k, v] of Object.entries(keep)) { if (v == null) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P443 settingsExtra: 세션 언어의 알림 파일과 판의 node를 넘긴다(플러그인이 없으면 넘기지 않는다)', () => {
  const b = { store: { branchRows: () => [] }, bus: new EventEmitter(), plugins: { ko: { compactNoticeScript: 'D:/x/plugin/compact-notice.mjs' }, en: { compactNoticeScript: 'D:/x/plugin/en/compact-notice.mjs' } } };
  const br = new Branch(b);
  br.allowRules = () => [];
  for (const lang of LANGS) {
    br.envFor = () => ({ ATRIUM_LANG: lang });
    assert.deepEqual(br.settingsExtra('s').compactNotice, { node: process.execPath, script: b.plugins[lang].compactNoticeScript });
  }
  b.plugins = null;
  assert.ok(!('compactNotice' in br.settingsExtra('s')));
});

test('P443 ⑤ 진행 메모 자리: git 뿌리/.atrium/progress/<워커>-<일>.md, .atrium/은 git 밖, 보기만이면 폴더를 만들지 않는다', () => {
  const repo = tmp('repo');
  const plain = tmp('plain');
  try {
    execFileSync('git', ['init', '-q', repo], { windowsHide: true });
    const sub = path.join(repo, 'backend'); fs.mkdirSync(sub);
    const s = { sessionId: 's1', name: 'w1', rt: { cwd: sub } };
    const wu = Object.create(WorkUnits.prototype);
    wu.b = { sessions: new Map([['s1', s]]), log: () => {} };
    wu.branch = null;
    const top = execFileSync('git', ['-C', sub, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true }).trim();
    const look = wu.progressOf(s, { id: 'u00001' }, { make: false });
    assert.equal(look.path, top + '/.atrium/progress/w1-u00001.md');
    assert.equal(look.exists, false);
    assert.ok(!fs.existsSync(path.join(repo, '.atrium')), '보기만(items)이면 만들지 않는다');
    const p = wu.progressOf(s, { id: 'u00001' });
    assert.ok(fs.existsSync(path.join(repo, '.atrium', 'progress')));
    // K1: 진행 메모(progress/)만 git 밖(.atrium/.gitignore). .atrium/ 통째로는 빼지 않는다
    assert.match(fs.readFileSync(path.join(repo, '.atrium', '.gitignore'), 'utf8'), /^\/progress\/$/m);
    assert.doesNotMatch(fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8'), /^\/\.atrium\/$/m);
    fs.writeFileSync(p.path, 'x');
    assert.equal(wu.progressOf(s, { id: 'u00001' }).exists, true);
    assert.equal(execFileSync('git', ['-C', repo, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8', windowsHide: true }).trim(), '?? .atrium/.gitignore', '메모는 git 밖(추적할 것은 .gitignore뿐)');
    // 고칠 것 일은 처음 일의 메모를 잇는다
    assert.equal(wu.progressOf(s, { id: 'u00009', origin: 'merge_fix', meta: { mergeFix: { first: 'u00001' } } }).path, p.path);
    // git 밖 폴더는 작업 폴더 아래
    const t = { sessionId: 's2', name: 'w2', cwd: plain };
    wu.b.sessions.set('s2', t);
    assert.ok(wu.progressOf(t, { id: 'u00002' }).path.endsWith('/.atrium/progress/w2-u00002.md'));
    assert.equal(wu.progressOf({ sessionId: 's3' }, { id: 'u3' }), null, '작업 폴더가 없으면 없다');
  } finally { fs.rmSync(repo, { recursive: true, force: true }); fs.rmSync(plain, { recursive: true, force: true }); }
});

test('P443 새 안내 한 줄(resume)과 atrium item 글', () => {
  const n = BRIEF_NEWS.find((x) => x.id === 'resume');
  assert.ok(n && NEWS_IDS.includes('resume')); // K3: 뒤에 canon-first가 붙었다
  const orch = { kind: 'opencode', orch: { on: true } };
  assert.equal(newsFits('resume', { kind: 'claude' }, null), true);
  assert.equal(newsFits('resume', orch, { scope: 'sub', allowed: ['help', 'prompt', 'done', 'item'] }), true);
  assert.equal(newsFits('resume', orch, { scope: 'free', allowed: ['help', 'prompt', 'done', 'item'] }), false, '독립 안내문에는 규칙이 없다');
  assert.equal(newsFits('resume', orch, { scope: 'sub', allowed: ['help', 'prompt', 'done'] }), false, 'item을 못 쓰면 메모 자리를 볼 수 없다');
  for (const lang of LANGS) {
    const line = CHILD[lang].itemProgress({ path: 'X/.atrium/progress/w-u1.md', exists: false });
    assert.ok(line.includes('X/.atrium/progress/w-u1.md') && line.includes('git log') && line.includes('git diff'), lang);
    assert.ok(CHILD[lang].itemsProgress({ path: 'P' }).includes('P'));
  }
  assert.ok(!HANGUL.test(CHILD.en.itemProgress({ path: 'p', exists: true })));
});
