// 실행 계획(ARCH 4절 B3, 5절): 세션 설정 파일, claude 실행 인자, 이어 가기 명령(resume_argv), 신뢰 예상.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseRevParse } from './git.mjs'; // P413: 링크 워크트리의 주 저장소
import { briefText, buildBoardPrompt } from './texts/brief.mjs'; // P418: 판 안내문·일 기록 한 줄·플러그인 설명은 언어별 사전(texts/brief.mjs). 안에 드는 규칙(P204 동료, P360 되살리기, P364·P368 know, P396 예약)도 거기서 잇는다
import { langOf } from './lang.mjs';
import { cardFallback } from './session-card.mjs'; // clear-card: 판이 답하지 않을 때 찍을 한 줄

// http hook으로 받을 이벤트. SessionStart는 http hook을 부르지 않으므로 넣지 않는다(E2 2.5).
export const HOOK_EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest', 'PermissionDenied', 'Notification', 'Stop', 'StopFailure', 'SubagentStop', 'SessionEnd', 'PreCompact', 'PostCompact']; // P173: 압축 시작·끝(턴이 아니다)

export const slash = (p) => path.resolve(p).split(path.sep).join('/');

// B3 1번: http hook(시간 제한 2초), hook 토큰, 세션 표시를 값으로 직접 쓴다. 작업 공간 env는 터미널 재시작 뒤 되살아나지 않는다(E7).
// P8(K1·K2): env(하위 세션 명령이 판과 자기를 찾는 값)와 allow(하위 세션 명령, 일 시키기·기다리기·읽기 승인 규칙. P116: atrium prompt|wait|read)를 더 받는다. 값은 branch.mjs가 만든다
// P115: settings는 설정 파일에 더할 값(연결의 apiKeyHelper 등). 판의 hook·env·승인 규칙이 이긴다
// P189·P241: amp는 세션 설정에 더할 칸: { deny: [규칙], hooks: { <이벤트>: { timeout, onFailure? } }, permissions }(옛 rig 역할이 썼다. P269에 rig를 걷어 판은 넘기지 않는다).
//   deny는 permissions.deny로, hooks는 그 이벤트의 hook 시간 제한으로 들어간다. 없으면 지금과 같다
// P211: statusLine은 판의 상태 줄 명령(usage.mjs claudeStatusLine: 사용량을 판에 알리고 사용자 상태 줄을 이어 부른다). 없으면 넣지 않는다
// P443: compactNotice { node, script }면 압축 뒤 SessionStart(matcher compact) command hook이 그 파일 글을 한 번 대화에 넣는다(compactHook). 없으면 넣지 않는다
// clear-card: sessionCard { node, script }면 /clear·압축 뒤 SessionStart(matcher clear|compact) hook이 신원 카드를 넣는다(cardHook, compactNotice보다 먼저)
export function writeSessionSettings({ file, hookUrl, token, sessionId, timeoutSec = 2, env = null, allow = [], settings: more = null, amp = null, statusLine = null, compactNotice = null, sessionCard = null }) {
  const hook = { type: 'http', url: hookUrl, timeout: timeoutSec, headers: { Authorization: `Bearer ${token}`, 'X-MT-Session': sessionId } };
  const hookOf = (e) => { const a = amp && amp.hooks && amp.hooks[e]; return a ? { ...hook, timeout: a.timeout, ...(a.onFailure ? { onFailure: a.onFailure } : {}) } : hook; };
  const settings = { ...(more || {}), hooks: Object.fromEntries(HOOK_EVENTS.map((e) => [e, [{ hooks: [hookOf(e)] }]])) };
  const rules = [...new Set([...allow, ...((amp && amp.allow) || [])])];
  if (rules.length) settings.permissions = { allow: rules };
  if (amp && amp.deny && amp.deny.length) settings.permissions = { ...(settings.permissions || {}), deny: [...amp.deny] };
  if (amp && amp.permissions && Object.keys(amp.permissions).length) settings.permissions = { ...(settings.permissions || {}), ...amp.permissions };  if (env && Object.keys(env).length) settings.env = env;
  if (statusLine) settings.statusLine = statusLine;
  const ch = cardHook(sessionCard) || compactHook(compactNotice);
  if (ch) settings.hooks.SessionStart = [ch];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2));
  return slash(file);
}

// P443: 압축 뒤 알림 hook(SessionStart, matcher compact). http hook은 SessionStart에서 부르지 않으므로 command다(E2 2.5).
//   PostCompact command hook의 stdout은 대화 문맥에 들어가지 않고 SessionStart의 stdout은 들어간다(p443 측정, Claude Code 2.1.335).
//   명령은 판의 node(백엔드를 돌리는 그 Node, process.execPath)로 판 플러그인 폴더의 compact-notice.mjs를 부른다. 그 스크립트가 옆 compact-notice.md를
//   바이트 그대로 찍는다(node -e의 셸별 따옴표 차이를 피한다). 두 경로는 늘 큰따옴표로 감싼다(공백·한글 경로). node나 script가 없으면 null
export function compactHook(o) {
  if (!o || !o.node || !o.script) return null;
  const command = `"${slash(o.node)}" "${slash(o.script)}"`;
  return { matcher: 'compact', hooks: [{ type: 'command', command, timeout: 5 }] };
}

// clear-card: 신원 카드 hook(SessionStart, matcher clear|compact). 판 node로 판 플러그인 폴더의 session-card.mjs를 부른다. 그 스크립트가 판에 카드를 묻고
//   압축이면 옆 compact-notice.md를 뒤에 붙인다. 판이 답하지 않으면 옆 session-card-fallback.md 한 줄(실패로 막지 않는다). resume·startup은 matcher에 없다
export const CARD_MATCHER = 'clear|compact';
export function cardHook(o) {
  if (!o || !o.node || !o.script) return null;
  return { matcher: CARD_MATCHER, hooks: [{ type: 'command', command: `"${slash(o.node)}" "${slash(o.script)}"`, timeout: 5 }] };
}
// clear-card: 판의 SessionStart hook인가(판 플러그인 폴더의 compact-notice.mjs 또는 session-card.mjs를 부르는 command)
const BOARD_START_SCRIPT = /[\\/](compact-notice|session-card)\.mjs"?\s*$/;
const isBoardStart = (m) => !!m && Array.isArray(m.hooks) && m.hooks.some((h) => h && h.type === 'command' && BOARD_START_SCRIPT.test(String(h.command || '')));
// clear-card: 옛 설정 파일의 판 SessionStart hook(P443 compact만, 또는 다른 node·폴더를 가리키는 카드 hook)을 지금 카드 hook으로 바꾼다. 없으면 더한다.
//   순수 함수(j를 그대로 고친다) → 바꿨는가. 사용자가 넣은 SessionStart hook은 그대로 둔다. card가 없거나 판 hook 파일이 아니면 손대지 않는다
export function upgradeCardHook(j, card) {
  const want = cardHook(card);
  if (!want || !j || typeof j !== 'object' || !j.hooks || typeof j.hooks !== 'object' || Array.isArray(j.hooks)) return false;
  const httpBoard = Object.values(j.hooks).some((gs) => Array.isArray(gs) && gs.some((m) => m && Array.isArray(m.hooks) && m.hooks.some((h) => h && h.type === 'http' && h.headers && h.headers['X-MT-Session'])));
  if (!httpBoard) return false; // 판이 쓴 세션 설정 파일만
  const groups = Array.isArray(j.hooks.SessionStart) ? j.hooks.SessionStart : [];
  const board = groups.filter(isBoardStart);
  if (board.length === 1 && JSON.stringify(board[0]) === JSON.stringify(want)) return false;
  j.hooks.SessionStart = [...groups.filter((m) => !isBoardStart(m)), want];
  return true;
}

// P258: 옛 세션 설정 파일(HOOK_EVENTS가 늘기 전에 쓴 것, 예: P173 전에 띄운 세션에는 PreCompact·PostCompact가 없다)에 빠진 판 hook을 채운다.
//   순수 함수(j를 그대로 고친다) → 더한 이벤트 목록. 판 hook = type http + X-MT-Session 머리글(writeSessionSettings가 쓰는 꼴).
//   빠진 이벤트에는 그 파일에 이미 있는 판 hook의 값(url, headers, 가장 많이 쓰인 timeout)을 넣는다. 그 파일의 토큰을 그대로 써서 도는 세션과 맞는다.
//   있는 이벤트(그 값과 옛 시간 제한)와 판 hook이 아닌 것(사용자가 넣은 것)은 그대로 둔다. 판 hook을 하나도 못 찾으면 손대지 않는다
export function fillBoardHooks(j) {
  if (!j || typeof j !== 'object' || !j.hooks || typeof j.hooks !== 'object' || Array.isArray(j.hooks)) return [];
  const isBoard = (h) => !!h && h.type === 'http' && !!h.url && !!h.headers && !!h.headers['X-MT-Session'];
  const groups = (ev) => (Array.isArray(j.hooks[ev]) ? j.hooks[ev] : []);
  const boardIn = (ev) => groups(ev).some((m) => m && Array.isArray(m.hooks) && m.hooks.some(isBoard));
  const found = [];
  for (const ev of Object.keys(j.hooks)) for (const m of groups(ev)) for (const h of (m && Array.isArray(m.hooks) ? m.hooks : [])) if (isBoard(h)) found.push(h);
  if (!found.length) return [];
  const count = new Map();
  for (const h of found) count.set(h.timeout, (count.get(h.timeout) || 0) + 1);
  const timeout = [...count].reduce((a, c) => (c[1] > a[1] ? c : a))[0]; // 같은 수면 먼저 본 값
  const base = found[0];
  const added = [];
  for (const ev of HOOK_EVENTS) {
    if (boardIn(ev)) continue;
    const hook = { type: 'http', url: base.url, ...(timeout != null ? { timeout } : {}), headers: { ...base.headers } };
    j.hooks[ev] = [...groups(ev), { hooks: [hook] }];
    added.push(ev);
  }
  return added;
}
// P258: 세션 설정 파일 하나에 빠진 판 hook을 채운다(바뀐 것이 있을 때만 쓴다) → 더한 이벤트 목록. 파일이 없거나 읽지 못하면 []
// clear-card: card { node, script }면 판 SessionStart hook을 지금 카드 hook으로 바꾼다(바꿨으면 목록에 'SessionStart')
export function fillSessionHooks(file, card = null) {
  if (!file || !fs.existsSync(file)) return [];
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const added = fillBoardHooks(j);
  if (upgradeCardHook(j, card)) added.push('SessionStart');
  if (added.length) fs.writeFileSync(file, JSON.stringify(j, null, 2));
  return added;
}

// 지금 대화 ID(Claude Code): /clear 뒤에는 hook이 알려 준 새 ID(rt.claudeSessionId, 2.1.353 실측: /clear 다음 UserPromptSubmit부터 새 ID·새 기록 파일), 그 전에는 띄울 때의 세션 ID
export const convIdOf = (s) => (s && s.rt && s.rt.claudeSessionId) || (s ? s.sessionId : null);

// 처음 띄울 때와 이어 갈 때가 같은 설정을 쓰도록 공통 인자를 한곳에서 만든다
// P4: 판 플러그인(스킬과 atrium 명령)을 쥐여 준다. Claude Code는 ~/.agents/skills를 읽지 않으므로 실행마다 --plugin-dir로 넘긴다(사용자 설정은 고치지 않는다).
//     짧은 안내(--append-system-prompt-file)는 판의 연결 알림을 알아듣게 한다.
// P33: extraArgs는 호출자의 추가 인자(판이 정하는 인자는 호출자 검사가 막는다). 끝에 붙인다
// lean-workers: leanArgs는 가볍게 띄운 하위 워커의 인자(--strict-mcp-config, --mcp-config, --disallowed-tools Workflow, worker-tools.mjs leanArgs). 호출자 인자 앞에 둔다
function commonArgs({ settingsPath, permissionMode, model, effort, pluginDir, systemPromptFile, leanArgs = [], extraArgs = [] }) {
  const a = ['--no-chrome', '--permission-mode', permissionMode, '--settings', settingsPath];
  if (model) a.push('--model', model);
  if (effort) a.push('--effort', effort);
  if (pluginDir) a.push('--plugin-dir', pluginDir);
  if (systemPromptFile) a.push('--append-system-prompt-file', systemPromptFile);
  if (leanArgs && leanArgs.length) a.push(...leanArgs);
  if (extraArgs && extraArgs.length) a.push(...extraArgs);
  return a;
}

// P4: 판 플러그인 폴더(atrium 스킬, 옛 이름 delegate 스킬, bin/atrium).
// P132: 플러그인 이름은 atrium(스킬 atrium:atrium)이다. 판이 다시 띄우는 길(launchOf → 깨우기·되살리기·다시 시작)은 늘 이 폴더를 넘긴다.
//   옛 이름 atrium-herdr(P18~P131) 폴더는 남아 있으면 같은 글로 계속 쓴다: 그 전에 띄워 아직 도는 Claude Code는 시작할 때 받은
//   --plugin-dir(옛 폴더)의 bin/atrium과 스킬(atrium-herdr:atrium)을 쓰기 때문이다. 새로 만들지는 않는다
export const PLUGIN_NAME = 'atrium';
export const OLD_PLUGIN_NAMES = ['atrium-herdr'];
export const LEGACY_PLUGIN_NAME = 'multitask-herdr'; // P18 전의 플러그인 폴더 이름(옮기기가 이어 가기 인자를 고칠 때 찾는다)
// P116: 일 시키기·기다리기·읽기는 판의 atrium 명령이다(터미널 백엔드와 상관없다). 터미널 명령을 직접 쓰라고 하지 않는다
// P334: 일 결과는 저장소 문서가 아니라 판의 기록으로(한 줄. 하네스 안내문·일 머리·스킬·새 안내 알림이 같은 뜻)
// P418: 글은 texts/brief.mjs(en·ko). 아래 이름(RECORD_RULE·BOARD_SYSTEM_PROMPT)은 한국어 판(P418 전과 같은 글, 시험과 옛 호출). 세션에는 boardSystemPrompt(세션 언어)
//   판 안내문 줄의 까닭: P364 작업 지식 찾기, P368 맡기기 전 know 힌트, P143·P181 맡기고 턴을 끝낸다, P182 사람이 물어도 폴링하지 않는다, P248 대기열·스티어링,
//   P263 연결 알림을 넣지 않는다, P8(K2)·P36·P41·P318 세션·서브에이전트 나눔, P21·P24·P111·P116 잠재우기, P360 되살리기, P396 판 예약, P156 관계, P204 동료,
//   P81 atrium me, P284·P286·P292·P295·P384 결정 카드·사용자 몫·하위 질문은 부모가
export const RECORD_RULES = { en: briefText('en', 'recordRule'), ko: briefText('ko', 'recordRule') };
export const RECORD_RULE = RECORD_RULES.ko;
export const BOARD_SYSTEM_PROMPTS = { en: briefText('en', 'boardPrompt'), ko: briefText('ko', 'boardPrompt') };
export const BOARD_SYSTEM_PROMPT = BOARD_SYSTEM_PROMPTS.ko;
export const boardSystemPrompt = (lang, opts) => (opts && opts.hasTopics === false ? buildBoardPrompt(lang, opts) : BOARD_SYSTEM_PROMPTS[langOf(lang)]);
// P8(K2): skills는 더할 스킬 { 이름: SKILL.md 글 }, bin은 Bash 도구 PATH에 오르는 명령 { 파일 이름: 글 }(플러그인 bin/)
// P129: 옛 터미널 스킬(P4~P116에 둔 것)은 지운다
const OLD_TERMINAL_SKILL = 'herdr';
function writePluginAt(root, name, { skills, bin, lang = 'ko' }) {
  fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ name, version: '0.1.0', description: briefText(lang, 'pluginDescription') }, null, 2));
  fs.rmSync(path.join(root, 'skills', OLD_TERMINAL_SKILL), { recursive: true, force: true });
  for (const [n, text] of Object.entries(skills)) { fs.mkdirSync(path.join(root, 'skills', n), { recursive: true }); fs.writeFileSync(path.join(root, 'skills', n, 'SKILL.md'), text); }
  if (Object.keys(bin).length) fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
  for (const [n, text] of Object.entries(bin)) { const f = path.join(root, 'bin', n); fs.writeFileSync(f, text); try { fs.chmodSync(f, 0o755); } catch {} }
}
// P418: lang은 그 플러그인의 언어(스킬 글은 skills가 이미 그 언어). 판은 언어마다 한 벌씩 쓴다(backend.mjs: ko는 <데이터>/plugin, en은 <데이터>/plugin/en)
export function writeBoardPlugin({ dir, skills = {}, bin = {}, lang = 'ko' }) {
  const root = path.join(dir, PLUGIN_NAME);
  writePluginAt(root, PLUGIN_NAME, { skills, bin, lang });
  // P132: 옛 이름 폴더가 있으면(그 이름으로 띄운 세션이 아직 돌 수 있다) 같은 스킬과 명령으로 다시 쓴다
  for (const old of OLD_PLUGIN_NAMES) { const r = path.join(dir, old); if (fs.existsSync(r)) writePluginAt(r, old, { skills, bin, lang }); }
  const promptFile = path.join(dir, 'board-system-prompt.md');
  fs.writeFileSync(promptFile, boardSystemPrompt(lang) + '\n');
  const promptNoKnowFile = path.join(dir, 'board-system-prompt-no-know.md'); // .atrium/topics/*.md 없는 워크스페이스용 안내문
  fs.writeFileSync(promptNoKnowFile, buildBoardPrompt(lang, { hasTopics: false }) + '\n');
  const compactNoticeFile = path.join(dir, 'compact-notice.md'); // P443: 압축 뒤 알림(compactHook이 읽는다)
  fs.writeFileSync(compactNoticeFile, briefText(lang, 'compactNotice') + '\n');
  const compactNoticeScript = path.join(dir, 'compact-notice.mjs'); // P443: compactHook이 부르는 스크립트(옆 알림 파일을 바이트 그대로 찍는다)
  fs.writeFileSync(compactNoticeScript, COMPACT_NOTICE_SCRIPT);
  const sessionCardScript = path.join(dir, 'session-card.mjs'); // clear-card: 신원 카드 hook 스크립트(판에 카드를 묻는다)
  fs.writeFileSync(sessionCardScript, SESSION_CARD_SCRIPT);
  fs.writeFileSync(path.join(dir, 'session-card-fallback.md'), cardFallback(lang) + '\n'); // 판이 답하지 않을 때 한 줄(플러그인 언어)
  return { pluginDir: slash(root), systemPromptFile: slash(promptFile), systemPromptNoKnowFile: slash(promptNoKnowFile), compactNoticeFile: slash(compactNoticeFile), compactNoticeScript: slash(compactNoticeScript), sessionCardScript: slash(sessionCardScript) };
}
// P443: 압축 뒤 알림 스크립트 글. 자기 자리(import.meta.url)의 옆 파일을 읽어 문자 변환 없이 stdout에 쓴다(UTF-8 그대로)
export const COMPACT_NOTICE_SCRIPT = "import fs from 'node:fs';\nprocess.stdout.write(fs.readFileSync(new URL('./compact-notice.md', import.meta.url)));\n";
// clear-card: 신원 카드 스크립트 글. stdin(hook 입력)의 source를 읽고 세션 env로 판의 POST /branch/card를 2초 안에 부른다.
//   받은 카드(없으면 옆 session-card-fallback.md)를 찍고, 압축이면 옆 compact-notice.md를 붙인다. 늘 exit 0(세션 시작을 막지 않는다)
export const SESSION_CARD_SCRIPT = "import fs from 'node:fs';\nimport http from 'node:http';\nconst here = (f) => new URL('./' + f, import.meta.url);\nconst read = (f) => { try { return fs.readFileSync(here(f), 'utf8'); } catch { return ''; } };\nlet source = '';\ntry { source = String(JSON.parse(fs.readFileSync(0, 'utf8') || '{}').source || ''); } catch {}\nlet done = false;\nconst out = (card) => {\n  if (done) return; done = true;\n  const c = String(card || '').trim() || read('session-card-fallback.md').trim();\n  process.stdout.write(c + '\\n');\n  if (source === 'compact') process.stdout.write(read('compact-notice.md'));\n  process.exitCode = 0;\n};\nconst e = process.env;\nconst port = Number(e.ATRIUM_PORT), sid = e.ATRIUM_SESSION_ID, tok = e.ATRIUM_SESSION_TOKEN;\nif (!port || !sid || !tok) out('');\nelse {\n  setTimeout(() => { out(''); process.exit(0); }, 2500).unref();\n  const data = JSON.stringify({ source });\n  const req = http.request({ host: '127.0.0.1', port, path: '/branch/card', method: 'POST', timeout: 2000, agent: false,\n    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), authorization: 'Bearer ' + tok, 'x-mt-session': sid } }, (res) => {\n    let b = ''; res.setEncoding('utf8'); res.on('data', (d) => (b += d));\n    res.on('end', () => { let t = ''; try { const j = JSON.parse(b); t = j && j.result && j.result.text; } catch {} out(t); });\n  });\n  req.on('timeout', () => req.destroy());\n  req.on('error', () => out(''));\n  req.end(data);\n}\n";
// P115: Claude Code 밖 하네스에 주는 파일. binDir에 플러그인 bin/과 같은 명령(atrium, mtask)을 두고(그 세션의 PATH 앞에 둔다),
// dir에 하네스와 상관없는 안내문 파일(harness-system-prompt.md)을 쓴다 → { binDir, promptFile }
// P184: lib = { '<상대 경로>': 글 }이면 binDir/lib/ 아래에 쓴다(atrium 명령의 코드. 샌드박스 Codex가 판 코드 폴더를 읽지 못해도 되게)
export function writeHarnessFiles({ dir, binDir, bin = {}, prompt, promptNoKnow = null, lib = null }) {
  fs.mkdirSync(binDir, { recursive: true });
  if (lib) for (const [rel, text] of Object.entries(lib)) { const f = path.join(binDir, 'lib', ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
  for (const [name, text] of Object.entries(bin)) { const f = path.join(binDir, name); fs.writeFileSync(f, text); try { fs.chmodSync(f, 0o755); } catch {} }
  fs.mkdirSync(dir, { recursive: true });
  const promptFile = path.join(dir, 'harness-system-prompt.md');
  fs.writeFileSync(promptFile, prompt + '\n');
  let promptNoKnowFile = null;
  if (promptNoKnow) {
    promptNoKnowFile = path.join(dir, 'harness-system-prompt-no-know.md');
    fs.writeFileSync(promptNoKnowFile, promptNoKnow + '\n');
  }
  return { binDir: path.resolve(binDir), promptFile: slash(promptFile), ...(promptNoKnowFile ? { promptNoKnowFile: slash(promptNoKnowFile) } : {}) };
}
// P115: 세션 토큰 파일(Claude Code 밖 하네스의 atrium이 읽는다). 친 줄과 셸 기록에 토큰이 남지 않게 env 대신 판 데이터 폴더의 세션별 파일에 둔다
export const tokenFileOf = (sessionsDir, sessionId) => path.join(sessionsDir, `${sessionId}.token`);
export function writeTokenFile(sessionsDir, sessionId, token) { fs.mkdirSync(sessionsDir, { recursive: true }); const f = tokenFileOf(sessionsDir, sessionId); fs.writeFileSync(f, token); return f; }
// P8(K1): worktree면 Claude Code가 자기 규칙으로 워크트리를 만든다(claude -w <이름>). 판은 워크트리를 만들지 않는다. 처음 띄울 때만 넣는다
// P360: forkFrom(대화 ID)면 그 대화를 이어받아 갈라 연다(--resume <원래> --fork-session --session-id <새 ID>, 원래 대화는 그대로).
//   Claude Code 2.1.332: --session-id를 --resume과 함께 주려면 --fork-session이 있어야 한다(없으면 인자 오류)
export function buildStartArgs({ sessionId, worktree = null, forkFrom = null, ...o }) { return [...(forkFrom ? ['--resume', forkFrom, '--fork-session'] : []), '--session-id', sessionId, ...(worktree && !forkFrom ? ['--worktree', worktree] : []), ...commonArgs(o)]; }
// B3 4번: 첫 요소는 명령 이름, 경로는 슬래시(E7 2.3)
// P97: startCommand(호출자의 실행 명령, 예: 래퍼 명령 `mywrap claude`)가 있으면 그 낱말들로 시작한다. 판이 이어 갈 때 이 명령으로 시작한다
export function buildResumeArgv({ claudeCommand = 'claude', startCommand = '', sessionId, forkFrom: _f = null, ...o }) {
  const head = String(startCommand || '').trim().split(/\s+/).filter(Boolean);
  return [...(head.length ? head : [claudeCommand]), '--resume', sessionId, ...commonArgs(o)];
}
// P97: PowerShell 패널에 칠 낱말(안전한 글자가 아니면 작은따옴표로 묶고 '는 두 번). 실행 명령 호출자는 판이 이 줄을 패널에 친다
const PS_SAFE = /^[A-Za-z0-9_\-.:/\\=]+$/;
export const psQuote = (w) => (PS_SAFE.test(String(w)) ? String(w) : `'${String(w).replace(/'/g, "''")}'`);
export const psLine = (words) => words.map(psQuote).join(' ');
// PowerShell: 친 줄 앞에 env를 붙인다($env:이름='값'; 작은따옴표는 두 번). P115: PATH는 바꾸지 않고 앞에 더한다
export const psEnvPrefix = (env) => Object.entries(env || {}).map(([k, v]) => `$env:${k}='${String(v).replace(/'/g, "''")}'; `).join('');
export const psPathPrefix = (dirs = []) => (dirs.length ? `$env:PATH='${dirs.map((d) => String(d).replace(/'/g, "''")).join(';')};' + $env:PATH; ` : '');
// C3 대책(P3): 판이 직접 이어 갈 때 agent.start에 넘기는 인자(명령 이름 없이)
export function buildResumeArgs({ sessionId, forkFrom: _f = null, ...o }) { return ['--resume', sessionId, ...commonArgs(o)]; }

// 돌고 있는 claude의 명령줄에 판의 설정 파일이 있는가(pane.process_info의 argv)
export function argvHasSettings(argv, settingsPath) {
  if (!Array.isArray(argv)) return false;
  const i = argv.indexOf('--settings');
  return i >= 0 && slash(argv[i + 1] || '').toLowerCase() === slash(settingsPath).toLowerCase();
}

// C3 대책(P3): 터미널 서버가 다시 뜬 뒤 판 세션 하나를 어떻게 되살릴지.
// - 패널이 없다(hc: 코어가 꺼지면 터미널도 끝난다): 작업 공간을 다시 만들고, 대화 기록이 있으면 판의 인자로 이어 가고 없으면 같은 세션 ID로 새로 띄운다.
// - claude가 판의 설정 파일 없이 돈다(`claude --resume <ID>`): hook을 잃었으므로 /exit 뒤 판의 인자로 다시 이어 간다.
// - 기다려도 claude가 뜨지 않았다: 대화 기록이 있으면 판의 인자로 이어 가고, 없으면 새로 띄운다.
// - 이어 가기를 시도했다가 실패한 경우(해제 이벤트)는 P1 규칙(relaunchIfEmpty)을 따른다.
export function recoveryPlan({ paneExists, agentPresent, argv = null, settingsPath, transcriptExists, waitedMs = 0, graceMs = 15000, releasedSinceRestart = false }) {
  if (!paneExists) return transcriptExists ? 'recreate_resume' : 'recreate_fresh';
  if (agentPresent) {
    if (!argv) return 'wait';
    return argvHasSettings(argv, settingsPath) ? 'ok' : 'restart_with_settings';
  }
  if (releasedSinceRestart) return 'leave'; // relaunchIfEmpty가 다룬다
  if (waitedMs < graceMs) return 'wait';
  return transcriptExists ? 'start_resume' : 'start_fresh';
}

// 3절 trust_wait 예상: ~/.claude.json의 projects에서 폴더와 모든 상위 폴더의 hasTrustDialogAccepted(E10). 읽기만 한다.
// P1에서 더한 규칙: 폴더가 git 저장소 안이면 그 저장소 루트까지만 올라간다. 루트보다 위의 신뢰는 물려받지 않았다
// (저장소 폴더를 신뢰했는데 그 아래 따로 git init한 폴더에서 대화상자가 떴다. P1 작업 기록).
// P36(Claude Code 2.1.318 실험): 커밋이 하나도 없는 저장소는 git이 아닌 폴더처럼 상위 폴더의 신뢰를 물려받아 대화상자가 뜨지 않았다. 첫 커밋 뒤에는 떴다.
//   그래서 루트에서 멈추는 것은 커밋이 있는 저장소만이다. claude -w는 둘 다 "Workspace trust not yet accepted"로 거부했다(대화상자를 띄우지 않고 바로 끝난다)
// P413(Claude Code 2.1.333 실측, experiments/p413): 링크 워크트리(와 그 하위 폴더)는 주 저장소가 신뢰돼 있으면 묻지 않았다(신뢰 기록은 주 저장소에만 있고
//   워크트리 경로의 기록은 생기지 않는다). 주 저장소가 신뢰되지 않았으면 워크트리가 신뢰된 상위 폴더 아래에 있어도 물었다.
//   그래서 워크트리 자신의 기록으로 신뢰를 못 찾으면 주 저장소(공통 git 폴더 <주>/.git의 부모)의 기록을 그 루트에서만 본다(P1 규칙: 루트 위는 물려받지 않음).
//   주 저장소를 모르면(맨 저장소 등) 지금처럼 needsTrust. 예측이 틀려 신뢰 질문이 떠도 판은 그 화면에 글·키를 넣지 않는다(trust_wait, hc 어댑터 _watchTrust)
export function predictTrust(cwd, claudeJsonPath) {
  let projects = {};
  try { projects = JSON.parse(fs.readFileSync(claudeJsonPath, 'utf8')).projects || {}; } catch { return { needsTrust: null, reason: 'claude.json unreadable' }; }
  const rp = parseRevParse(gitOut(cwd, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir']));
  const gitRoot = rp ? rp.root : null;
  return predictTrustFrom(cwd, projects, gitRoot && repoHasCommit(cwd) ? gitRoot : null, rp && rp.isWorktree ? rp.mainRoot : null);
}
const gitOut = (cwd, args) => { try { return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim(); } catch { return null; } };
export function gitTop(cwd) { return gitOut(cwd, ['rev-parse', '--show-toplevel']) || null; }
// P36: 저장소에 커밋이 하나라도 있는가(HEAD가 가리키는 커밋). 없으면 claude -w가 워크트리를 만들 곳이 없다
export function repoHasCommit(cwd) { return !!gitOut(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD']); }
// mainRoot(P413): cwd가 링크 워크트리면 그 주 저장소 루트. 워크트리 쪽에서 못 찾으면 주 저장소 루트 하나만 본다(trustedBy는 그 키, via 'main')
export function predictTrustFrom(cwd, projects, gitRoot = null, mainRoot = null) {
  const own = trustWalk(cwd, projects, gitRoot);
  if (!own.needsTrust || !mainRoot || !gitRoot) return own;
  const main = trustWalk(mainRoot, projects, mainRoot);
  return main.needsTrust ? own : { ...main, via: 'main' };
}
function trustWalk(cwd, projects, gitRoot) {
  const parts = slash(cwd).split('/').filter(Boolean); // ['C:', 'Workspace', ...]
  const stop = gitRoot ? slash(gitRoot).split('/').filter(Boolean).length : 1;
  for (let i = parts.length; i >= stop; i--) {
    const key = parts.slice(0, i).join('/');
    for (const k of i === 1 ? [key, key + '/'] : [key]) {
      const e = projects[k] || findCaseInsensitive(projects, k);
      if (e && e.hasTrustDialogAccepted) return { needsTrust: false, trustedBy: k };
    }
  }
  return { needsTrust: true, trustedBy: null };
}
function findCaseInsensitive(projects, key) {
  const k = key.toLowerCase();
  for (const [name, v] of Object.entries(projects)) if (name.toLowerCase() === k) return v;
  return null;
}

// 대화 기록 경로: ~/.claude/projects/<cwd의 영숫자 밖 글자를 '-'로>/<세션 ID>.jsonl(E1 2절). hook의 transcript_path가 있으면 그것을 쓴다.
export function transcriptPathFor(projectsDir, cwd, sessionId) {
  return path.join(projectsDir, path.resolve(cwd).replace(/[^A-Za-z0-9]/g, '-'), `${sessionId}.jsonl`);
}
