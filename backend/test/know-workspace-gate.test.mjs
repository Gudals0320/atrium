// 워크스페이스에 .atrium/topics/*.md 정본이 없을 때 안내문·일 머리에서 atrium know 규칙을 빼는 게이트 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hasTopicDocs, sessionHasTopics } from '../src/know-root.mjs';
import { briefText, buildBoardPrompt, buildHarnessPrompt } from '../src/texts/brief.mjs';
import { boardSystemPrompt, writeBoardPlugin, writeHarnessFiles } from '../src/launch.mjs';
import { harnessPrompt, harnessLaunch } from '../src/harness.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { workerTail } from '../src/doc-check.mjs';
import { DocWatch } from '../src/doc-watch.mjs';

function mkTmp(prefix = 'atrium-know-gate-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('hasTopicDocs: .atrium 없음·빈 topics·비마크다운 파일·topics/*.md 판정', () => {
  const dir = mkTmp();
  try {
    assert.equal(hasTopicDocs(null), false);
    assert.equal(hasTopicDocs(''), false);
    assert.equal(hasTopicDocs(dir), false);

    const topicsDir = path.join(dir, '.atrium', 'topics');
    fs.mkdirSync(topicsDir, { recursive: true });
    assert.equal(hasTopicDocs(dir), false);

    // 마크다운이 아닌 파일만 있으면 false
    fs.writeFileSync(path.join(topicsDir, '.gitkeep'), '');
    assert.equal(hasTopicDocs(dir), false);

    // .md 파일이 하나라도 있으면 true
    fs.writeFileSync(path.join(topicsDir, 'a.md'), '# A\n');
    assert.equal(hasTopicDocs(dir), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sessionHasTopics: 기본값·미대응 원격·wsRoot·cwd 분기', () => {
  const emptyRepo = mkTmp('atrium-empty-');
  const topicRepo = mkTmp('atrium-topics-');
  try {
    fs.mkdirSync(path.join(topicRepo, '.atrium', 'topics'), { recursive: true });
    fs.writeFileSync(path.join(topicRepo, '.atrium', 'topics', 'core.md'), '# Core\n');

    assert.equal(sessionHasTopics(null), true);
    assert.equal(sessionHasTopics({ cwd: '/remote/repo' }, { wsRoot: null, remote: { machine: 'box', path: '/remote/repo', local: null } }), true);
    assert.equal(sessionHasTopics({ cwd: emptyRepo }, { wsRoot: emptyRepo }), false);
    assert.equal(sessionHasTopics({ cwd: topicRepo }, { wsRoot: topicRepo }), true);
    assert.equal(sessionHasTopics({ cwd: emptyRepo }), false);
    assert.equal(sessionHasTopics({ cwd: topicRepo }), true);
    assert.equal(sessionHasTopics({}), true);
  } finally {
    fs.rmSync(emptyRepo, { recursive: true, force: true });
    fs.rmSync(topicRepo, { recursive: true, force: true });
  }
});

test('buildBoardPrompt·buildHarnessPrompt·orchPromptLines: hasTopics true/false (ko·en)', () => {
  for (const lang of ['ko', 'en']) {
    // hasTopics: true면 기존 안내문과 바이트 단위로 같다
    assert.equal(buildBoardPrompt(lang, { hasTopics: true }), briefText(lang, 'boardPrompt'));
    assert.equal(boardSystemPrompt(lang), briefText(lang, 'boardPrompt'));
    assert.equal(buildHarnessPrompt(lang, { hasTopics: true }), briefText(lang, 'harnessPrompt'));
    assert.equal(harnessPrompt(lang), briefText(lang, 'harnessPrompt'));

    // hasTopics: false면 atrium know 규칙이 빠지고 10줄·한 줄/무따옴표 제약을 지킨다
    const bpOff = buildBoardPrompt(lang, { hasTopics: false });
    assert.equal(boardSystemPrompt(lang, { hasTopics: false }), bpOff);
    assert.equal(bpOff.split('\n').length, 10, `${lang} boardPrompt는 10줄이어야 한다`);
    assert.equal(bpOff.includes('atrium know'), false, `${lang} boardPrompt(no-know)에 atrium know가 없어야 한다`);
    assert.equal(bpOff.includes('  '), false, `${lang} boardPrompt(no-know)에 이중 공백이 없어야 한다`);

    const hpOff = buildHarnessPrompt(lang, { hasTopics: false });
    assert.equal(harnessPrompt(lang, { hasTopics: false }), hpOff);
    assert.equal(hpOff.includes('atrium know'), false, `${lang} harnessPrompt(no-know)에 atrium know가 없어야 한다`);
    assert.equal(/[\r\n"']/.test(hpOff), false, `${lang} harnessPrompt(no-know)에 줄바꿈·따옴표가 없어야 한다`);

    for (const scope of ['sub', 'free']) {
      const orchOn = orchPromptLines(scope, lang, { hasTopics: true }).join(' ');
      const orchOff = orchPromptLines(scope, lang, { hasTopics: false }).join(' ');
      assert.equal(orchOn.includes('atrium know'), true);
      assert.equal(orchOff.includes('atrium know'), false);
      assert.equal(/[\r\n"']/.test(orchOff), false);
    }
  }
});

test('workerTail: hasTopics false는 atrium know 문구를 빼고 true는 유지한다 (ko·en)', () => {
  for (const lang of ['ko', 'en']) {
    const on = workerTail('.atrium', lang, null, { hasTopics: true });
    const off = workerTail('.atrium', lang, null, { hasTopics: false });
    assert.equal(on.includes('atrium know --for'), true);
    assert.equal(on.includes('atrium know'), true);
    assert.equal(off.includes('atrium know --for'), false);
    assert.equal(off.includes('atrium know'), false);
    // 기본값(옵션 생략)은 hasTopics: true와 바이트 단위로 같다
    assert.equal(workerTail('.atrium', lang), on);
  }
});

test('writeBoardPlugin·writeHarnessFiles·agy harnessLaunch: no-know 파일과 세션별 AGENTS.md', () => {
  const dir = mkTmp('atrium-plugin-');
  try {
    const plug = writeBoardPlugin({ dir: path.join(dir, 'plugin'), lang: 'ko' });
    assert.ok(plug.systemPromptNoKnowFile);
    const plugNoKnow = fs.readFileSync(plug.systemPromptNoKnowFile, 'utf8');
    assert.equal(plugNoKnow.includes('atrium know'), false);

    const hf = writeHarnessFiles({
      dir: path.join(dir, 'plugin'),
      binDir: path.join(dir, 'bin'),
      prompt: harnessPrompt('ko'),
      promptNoKnow: harnessPrompt('ko', { hasTopics: false }),
    });
    assert.ok(hf.promptNoKnowFile);
    assert.equal(fs.readFileSync(hf.promptNoKnowFile, 'utf8').includes('atrium know'), false);

    const filesDir = path.join(dir, 'harness');
    const launchOff = harnessLaunch({
      kind: 'agy',
      sessionId: 'sess-off',
      filesDir,
      instructions: { file: hf.promptNoKnowFile, text: harnessPrompt('ko', { hasTopics: false }) },
    });
    const agentsOff = launchOff.files.find((f) => f.file.endsWith('/AGENTS.md'));
    assert.ok(agentsOff);
    assert.equal(agentsOff.text.includes('atrium know'), false);

    const launchOn = harnessLaunch({
      kind: 'agy',
      sessionId: 'sess-on',
      filesDir,
      instructions: { file: hf.promptFile, text: harnessPrompt('ko', { hasTopics: true }) },
    });
    const agentsOn = launchOn.files.find((f) => f.file.endsWith('/AGENTS.md'));
    assert.ok(agentsOn);
    assert.equal(agentsOn.text.includes('atrium know --for'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DocWatch.headerTail: BRIEF만 있는 리포는 atrium know 생략, topics/*.md 추가 후 포함', () => {
  const repo = mkTmp('atrium-docwatch-');
  try {
    fs.mkdirSync(path.join(repo, '.atrium'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.atrium', 'BRIEF.md'), '# Brief\n');

    const wsKey = 'ws-test';
    const b = {
      store: { getWorkspace: (k) => (k === wsKey ? { key: wsKey, root: repo } : null) },
      sessions: new Map(),
      log: () => {},
    };
    const dw = new DocWatch(b, {});
    const sess = { sessionId: 's1', workspaceKey: wsKey, cwd: repo, lang: 'ko' };

    // .atrium/BRIEF.md는 있어 docsOn은 true지만 topics/*.md가 없으므로 atrium know 생략
    const tailWithout = dw.headerTail(sess);
    assert.ok(tailWithout);
    assert.equal(tailWithout.includes('atrium know'), false);

    // .atrium/topics/x.md를 추가하면 atrium know --for 포함
    fs.mkdirSync(path.join(repo, '.atrium', 'topics'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.atrium', 'topics', 'x.md'), '# X\n관할: `src/**`\n');
    const tailWith = dw.headerTail(sess);
    assert.ok(tailWith);
    assert.equal(tailWith.includes('atrium know --for'), true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});
