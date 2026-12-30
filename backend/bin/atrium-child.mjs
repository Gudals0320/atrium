#!/usr/bin/env node
// 하위 세션 명령(P8, ARCH 4절 K): 판이 띄운 세션 안에서 부른다. 판 플러그인의 bin/atrium(옛 이름 bin/mtask)이 이 파일을 부른다.
// 판의 API 토큰(backend.json)을 읽지 않는다. 세션 설정 파일의 env(ATRIUM_PORT, ATRIUM_SESSION_ID, ATRIUM_SESSION_TOKEN 등. P18 전에 띄운 세션은 MTASK_*)로 그 판의 POST /branch/*만 부른다.
// 사용: atrium prompt <이름> "<글>" [--wait | --now] [--raw] [--item ID… [--plan 레인]] [--timeout ms] [--file 경로] [--json]   (P116: 다른 에이전트에게 일 시키기. 판의 전달 규칙으로 넣는다. P380: --raw는 판 머리 없이 글을 맨 앞에)
//       atrium wait <이름> [--timeout ms] [--json]   (P116: 그 세션의 지금 턴이 끝날 때까지, 마지막 답)
//       atrium read <이름> [--lines n] [--json]   (P116: 그 세션 화면의 최근 줄)
//       atrium relate <이름> sub|peer|none|auto [--json]   (P156: 나와 그 세션의 일 관계)
//       atrium child [이름] [--peer] [--prompt 글] [--item ID… [--plan 레인]] [--role 역할] [--cwd 폴더] [--machine 기계] [--worktree 이름] [--model 모델] [--launcher 호출자] [--effort 노력] [--kind 종류] [--head] [--no-wait] [--json]
//       atrium me [--json]   (P81: 너의 지금 연결 — 부모, 하위 세션, 역할 연결, 마지막 지시)
//       atrium models [--json]   (P41: 띄울 수 있는 호출자와 모델, 그 명령)
//       atrium child-wait <이름> [--json]   (P36: 신뢰 관문을 지나 지시를 받을 수 있게 될 때까지)
//       atrium children [--all] [--json]
//       atrium child-kill <이름> [--only] [--json]
//       atrium wake <이름> [--json]   (P21: 잠든 세션 깨우기, P24: 그 리포째, P111: 혼자 잠든 세션은 그 세션만)
//       atrium done ok|failed "<보고>" [--file 경로] [--record 파일]… [--to worker] [--json]   (P180: 보드가 맡긴 지금 일을 닫는다. P334: 기록 파일. P510: --to worker는 보고 합치기 병합 일)
//       atrium item [--json] · atrium items [--json]   (P180: 지금 일, 네가 맡긴 일들)
//       atrium log "<한 줄>" [--json] · atrium news [<이름>] [--all] [--json]   (P204: 동료 소식)
//       atrium guide [lane] [--json]   (P182: 자세한 사용법. P504: 레인 관리자 안내. 2026-12-10: guide merger는 걷었다)
//       atrium docs [init [--only brief,arch,plan] | on | off] [--json]   (P257: 이 워크스페이스의 문서 점검 결과. P346: 문서 시작·켜기·끄기, 지휘 세션만. K1: 문서 자리는 .atrium/ 하나, --dir은 따르지 않고 안내만)
//       atrium ask "<질문>" [--option "<보기>"]… [--why "<맥락>"] [--no-wait | --wait] | --done <번호> | --list [--json]   (P284: 결정 카드. P295: 보내는 때)
//       atrium todo "<할 일>" [--cmd "<명령>"]… [--check] [--later "<날짜 또는 조건>"] [--why "<맥락>"] [--tell] [--no-wait | --wait] | --done <번호> | --list [--json]   (P292: 사용자 몫. P295: 보내는 때)
//       atrium revive <이름|ID> [--json] · atrium fork <이름|ID> [--launcher 런처] [--name 새 이름] [--model m] [--effort e] [--peer] [--json]   (P360: 되살리기·갈라 열기, 사람이 시킬 때만)
//       atrium plan [show|list|new|goal|metric|ms|focus|item|check|owner|status|import|export|log] … [--plan <이름|번호>] [--json]   (P304: 리포별 목표·마일스톤 레인. 사용법 atrium help plan)
//       atrium answer <이름> <번호|"글"> [<번호|"글">]… [--json]   (P384: 하위의 질문 창에 답하기, 일 부모만)
//       atrium schedule "<글>" (--in <기간> | --at "<시각>") [--to <이름>] [--every <기간> [--times N] [--until "<시각>"]] [--missed send|skip|ask] [--when "<명령>" [--shell bash|powershell|cmd] [--timeout 30s]] [--file 경로] | --list [--all] | --cancel <번호> [--json]   (P396: 판 예약, P433: 조건 예약 --when)
//       atrium know "<물음>" [-k N] [--kind 종류] [--before 시각|커밋] [--self] [--json] | know --for <경로|주제어> [...] | know open <포인터> [--context n] | know unit <PNNN> | know build [--full] | know --usage [--since 날짜|7d]   (P364: 작업 지식 찾기)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { envVar, terminalSessionVar } from '../src/config.mjs';
import { shortHelp, helpList, verbHelp, contractJson, VERB_NAMES, relationHelpOf, peerRuleShortOf, NEWS_LOG_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX, ASK_OPTION_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX } from '../src/cli-contract.mjs'; // P292: 사용자 몫 상한 // P284: 결정 카드 상한 // P204: 동료 소식 // P115: 계약(atrium help --json). P156: 관계 고르기 안내
import { forTargets } from '../src/for-targets.mjs'; // k7: know --for 인자(git 뿌리 기준 상대 경로)
import { usageLines } from '../src/usage-text.mjs'; // P211: atrium usage
import { dropRiskyWords, riskyKind } from '../src/risky-words.mjs'; // P380: OmO 세션이 부르면 출력에서 위험 낱말을 뺀다
import { PLAN_HELPS, parsePlanArgs, showLines, listLines, writeLines, importLines, logLines, meLines as planMeLines } from '../src/plan-cli.mjs'; // P304: atrium plan
import { langOf, envLang } from '../src/lang.mjs'; // P419: 글의 언어(세션 env ATRIUM_LANG, 판 응답의 lang)
import { makeT } from '../src/texts/index.mjs';
import { TEXTS as CHILD_TEXTS } from '../src/texts/child.mjs'; // P419: 이 명령의 글 사전(en·ko)
import { TEXTS as HELP_TEXTS } from '../src/texts/child-help.mjs'; // P419: 긴 사용법 두 벌
import { TEXTS as LAND_TEXTS } from '../src/texts/land.mjs'; // k16: atrium land 글
import { landGit } from '../src/land-git.mjs'; // k16: 착지의 git 일(이 셸에서)
import { heavyCli } from '../src/heavy-run.mjs'; // heavy: atrium heavy(무거운 작업 차례)

// P181: 하위에게 일을 맡긴 뒤의 안내(폴링하지 않고 턴을 끝낸다)
const handOff = () => T('handOff');
// 긴 사용법(atrium guide, help --long). P419: 언어별 두 벌(texts/child-help.mjs)
const helpText = () => th(LANG, 'help', { NEWS_LOG_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX, ASK_OPTION_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX, relationHelp: relationHelpOf(LANG).join('\n') });

const MULTI = new Set(['option', 'cmd', 'record', 'item', 'for', 'mcp', 'plugin']); // lean-workers: child·child-tools --mcp·--plugin 여럿(쉼표도 된다) // k2: know --for 여럿 // P500: child·prompt --item 여럿 // P284: ask --option 여럿. P292: todo --cmd 여럿. P334: done --record 여럿
const BOOL = new Set(['peek', 'no-wait', 'json', 'all', 'only', 'help', 'head', 'long', 'wait', 'now', 'steer', 'peer', 'list', 'check', 'tell', 'full', 'usage', 'self', 'raw', 'no-review', 'review', 'keep', 'continue', 'moderator']); // child --moderator // lean-workers: child --keep, prompt --continue // k16: child·prompt --review // P510: --no-review(걷은 병합 봇의 깃발, 거절만 한다) // P380: prompt --raw // P371: know --self // P364: know build --full, know --usage // P292: todo --check·--tell // P284: ask --list // P248: prompt --steer(= --now) // P156: child --peer // P116: prompt --wait, P143: prompt --now
// P208: PowerShell 꾸러미(atrium.ps1)는 인자를 JSON으로 env에 실어 준다(cmd를 거치지 않아 여러 줄·따옴표·<>|&%가 그대로 온다). 읽고 지운다
function argvOf() {
  const j = process.env.ATRIUM_ARGV_JSON; const f = process.env.ATRIUM_ARGV_FILE;
  delete process.env.ATRIUM_ARGV_JSON; delete process.env.ATRIUM_ARGV_FILE;
  if (process.argv.length > 2 || (j == null && f == null)) return process.argv.slice(2);
  try { const a = JSON.parse(j != null ? j : fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); return Array.isArray(a) ? a.map(String) : [String(a)]; } catch { return process.argv.slice(2); }
}
const argv = argvOf();
// P449: 원격 기계에서는 판이 쓴 포트 파일(ATRIUM_PORT_FILE, 원격 판 폴더의 port)이 env의 포트보다 먼저다(원격 → 이 PC 통로의 원격 포트가 바뀌어도 따라간다)
if (process.env.ATRIUM_PORT_FILE) { try { const p = fs.readFileSync(process.env.ATRIUM_PORT_FILE, 'utf8').trim(); if (/^\d{2,5}$/.test(p)) process.env.ATRIUM_PORT = p; } catch {} }
// --worktree 뒤에 값이 빠졌거나 바로 다른 --... 옵션이 올 때 다음 옵션을 값으로 먹거나 undefined를 무시해 주 체크아웃에 워커가 뜨는 사고를 막는다
const flags = {}; const pos = []; const missing = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    if (BOOL.has(k)) flags[k] = true;
    else {
      const nx = argv[i + 1];
      if (nx === undefined || /^--[A-Za-z0-9]/.test(nx)) {
        missing.push(k);
        if (MULTI.has(k)) (flags[k] || (flags[k] = [])).push(undefined);
        else flags[k] = undefined;
      } else if (MULTI.has(k)) { (flags[k] || (flags[k] = [])).push(nx); i++; }
      else { flags[k] = nx; i++; }
    }
  } else pos.push(a);
}
const CHILD_OPTS = new Set(['prompt', 'role', 'cwd', 'machine', 'worktree', 'model', 'launcher', 'effort', 'kind', 'plan', 'brief', 'item', 'mcp', 'plugin', 'peer', 'head', 'moderator', 'keep', 'full', 'no-wait', 'review', 'no-review', 'json', 'help']);
const CHILD_VAL_OPTS = ['worktree', 'cwd', 'machine', 'model', 'launcher', 'effort', 'kind', 'plan', 'role', 'prompt', 'brief'];
const [cmd, ...rest] = pos;
const E = (name) => envVar(name);
// P115: 세션 토큰. Claude Code는 세션 설정 파일의 env, 다른 하네스는 판 데이터 폴더의 sessions/<세션 ID>.token(친 줄에 토큰을 싣지 않는다)
function sessionToken() {
  if (E('SESSION_TOKEN')) return E('SESSION_TOKEN');
  if (!E('DATA_DIR') || !E('SESSION_ID')) return null;
  try { return fs.readFileSync(path.join(E('DATA_DIR'), 'sessions', `${E('SESSION_ID')}.token`), 'utf8').trim() || null; } catch { return null; }
}
let TOKEN = null;
// P380: 부른 세션이 OmO(omo)면 보드 응답이 그 종류를 알려 준다(caller). 그 뒤의 사람 글 출력(오류 포함)에서 홀로 선 위험 낱말을 뺀다(risky-words.mjs).
//   --json 출력은 그대로 둔다(종류 값 등을 읽는 쪽이 대소문자를 가린다)
let RISKY = false;
// P419: 글의 언어. 판에 묻기 전에는 세션 env ATRIUM_LANG(판 세션인데 값이 없으면 P416 전에 띄운 세션이라 ko, 판 세션이 아니면 en), 판 응답 뒤에는 응답의 lang(그 세션의 언어)
let LANG = envLang(process.env, E('SESSION_ID') ? 'ko' : 'en');
const tt = makeT(CHILD_TEXTS, 'child'); const th = makeT(HELP_TEXTS, 'child-help');
const T = (key, vars) => tt(LANG, key, vars);
const noteCaller = (j) => { if (j && j.caller && (riskyKind(j.caller.kind) || riskyKind(j.caller.flavor))) RISKY = true; if (j && j.lang) LANG = langOf(j.lang); };
for (const st of [process.stdout, process.stderr]) { const w = st.write.bind(st); st.write = (c, ...a) => w(RISKY && !flags.json && typeof c === 'string' ? dropRiskyWords(c) : c, ...a); }
const say = (s) => process.stdout.write(s + '\n');
// P440: --file <경로> | -(stdin). bash에서 백틱·$()가 든 글은 <<'EOF' heredoc을 --file -로 넘기면 셸이 바꾸지 않는다
function readTextArg(f) { if (f === true || f == null) throw new Error(T('needValue', { k: 'file' })); return String(f) === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(String(f)), 'utf8'); }
const fail = (msg, code = 1) => { process.stderr.write(`atrium: ${msg}\n`); process.exit(code); };
// P419: 판을 잘못 찾아가지 않았는지(설정 파일의 env와 응답한 판이 같은 터미널 세션인가). 동사마다 같던 검사를 하나로
const checkBoard = (r) => { const want = terminalSessionVar(); if (r && r.board && want && r.board.terminalSession !== want) fail(T('wrongBoard', { got: r.board.terminalSession, want })); };
// P419: "…지 않았다(code): message" 꼴의 실패
const failWith = (what, e, code = 1) => fail(T('failWith', { what: T(what), code: e.code, message: e.message }), code);
// P500: child·prompt의 --item <ID>…(되풀이·쉼표)과 --plan <이름|번호>
// lean-workers: --mcp·--plugin(여럿·쉼표)·--full
const toolFlags = () => {
  for (const k of ['mcp', 'plugin']) if (flags[k] && flags[k].some((v) => v == null || !String(v).trim())) fail(T('needValue', { k }), 2);
  return { ...(flags.mcp ? { mcp: flags.mcp.map(String) } : {}), ...(flags.plugin ? { plugin: flags.plugin.map(String) } : {}), ...(flags.full ? { full: true } : {}) };
};
const leanVars = (name, l) => ({ name, off: l.pluginsOff, on: [...(l.on.plugins || []), ...(l.on.mcp || [])].join(', '), unknown: [...(l.unknown.plugins || []), ...(l.unknown.mcp || [])].join(', ') });
const laneFlags = () => ({ ...(flags.item ? { items: flags.item.flatMap((v) => String(v ?? '').split(/[\s,]+/)).filter(Boolean), ...(flags.plan != null ? { plan: String(flags.plan) } : {}) } : {}), ...reviewFlags() });
// P510: child·prompt의 --brief <파일>(절대 경로로 보낸다. 보드가 검사해 주 체크아웃의 .atrium/briefs/로 복사한다)
const reviewFlags = () => {
  if (flags.brief === true || (flags.brief != null && !String(flags.brief).trim())) fail(T('briefMissing'), 2);
  if (flags['no-review']) fail(T('mergerRemoved', { what: '--no-review' }), 2); // 2026-12-10: 걷은 병합 봇의 깃발
  return { ...(flags.review ? { landReview: true } : {}), ...(flags.brief != null ? { brief: path.resolve(String(flags.brief)) } : {}) };
};
const laneSaid = (l) => T('laneSaid', { no: l.no, name: l.name, items: l.items.join(', '), itemsSp: l.items.join(' ') });

function call(op, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body));
    // agent: false — 요청마다 새 연결. 기본 globalAgent는 keep-alive라 쉬던 소켓을 다시 쓰는데, atrium land는 plan과 done 사이에 git(push의 pre-push hook)을
    // 동기로 돌려 이벤트 루프가 막힌다. 그 사이 판이 쉬는 연결을 닫으면(keepAliveTimeout 5초+1초) 닫힌 소켓에 done을 실어 "socket hang up"으로 끝나고
    // done은 판에 닿지 않았다(git 착지·push는 된 채, 2026-12-10 실제 판). CLI는 한 번 돌고 끝나므로 연결을 다시 쓸 까닭이 없다
    const req = http.request({ host: '127.0.0.1', port: Number(E('PORT')), path: `/branch/${op}`, method: 'POST', timeout: timeoutMs, agent: false,
      headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: `Bearer ${TOKEN}`, 'x-mt-session': E('SESSION_ID') } }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (d) => (b += d));
      res.on('end', () => { try { const j = JSON.parse(b); noteCaller(j); resolve(j); } catch { reject(new Error(T('httpParse', { status: res.statusCode }))); } });
    });
    req.on('timeout', () => { req.destroy(new Error(T('httpTimeout'))); });
    req.on('error', (e) => reject(new Error(e.code === 'ECONNREFUSED' ? T('httpRefused', { port: E('PORT') }) : e.message)));
    req.end(data);
  });
}

// P296: 이 세션의 실제 권한 | null(판 세션이 아니거나 보드가 답하지 않음)
async function permNow() {
  TOKEN = sessionToken();
  if (!E('PORT') || !E('SESSION_ID') || !TOKEN) return null;
  try { const r = await call('perm', {}, 3000); return r && r.result ? r.result : null; } catch { return null; }
}
function counts(c) { return c ? T('counts', { children: c.children, peers: c.peers, total: c.total }) : ''; } // P156: 하위는 하위 관계만
// P36: 신뢰 질문에서 멈춘 하위 세션. 사람에게 할 말은 한 문장이다(판 밖 터미널을 열라고 하지 않는다)
function trustLines(x) {
  say(T('trust1'));
  say(T('trust2', { tell: x.tellHuman }));
  if (x.gate || x.gated) say(T('trust3', { name: x.name, first: !!x.firstPrompt }));
  else say(T('trust4', { name: x.name }));
}
const roleName = (role) => T('roleName', { role }); // P419: 저장된 한국어 역할 낱말을 영어 출력에서만 바꾼다

// heavy: atrium heavy [--name <이름>] -- <명령…> | --list. 판 세션이 아니거나 판이 답하지 않아도 명령은 돈다(차례 없이, 한 줄 알림). 명령 안의 --help 등을 이 CLI가 읽지 않게 다른 동사보다 먼저
async function heavyVerb() {
  const at = argv.indexOf('heavy');
  TOKEN = sessionToken();
  const onBoard = !!(E('PORT') && E('SESSION_ID') && TOKEN);
  const ask = async (body) => {
    if (!onBoard) throw new Error(T('notBoard'));
    const r = await call('heavy', body, 15000);
    if (r.error) throw Object.assign(new Error(r.error.message || r.error.code), { code: r.error.code });
    return r.result;
  };
  process.exit(await heavyCli({ call: ask, argv: at >= 0 ? argv.slice(at + 1) : [], lang: LANG }));
}

async function main() {
  if (cmd === 'heavy' && argv[argv.indexOf('heavy') + 1] !== '--help') return heavyVerb(); // heavy
  // P115: help는 동사 목록, help <동사>(<동사> --help)는 그 동사의 사용법, --all은 모든 동사의 사용법, --json은 기계용 계약, --long은 예전의 긴 설명
  // P296: 판이 띄운 세션이면 보드에 이 세션의 허용 동사를 묻는다(자체 오케스트레이션 세션은 허용 동사만 보인다). 묻지 못하면 전체
  if ((cmd === 'help' && rest[0] === 'plan') || (cmd === 'plan' && (flags.help || argv.includes('--help')))) return say(PLAN_HELPS[LANG]); // P304: atrium help plan. P419: 이 명령의 언어(LANG)
  if (!cmd || cmd === 'help' || flags.help) {
    const perm = await permNow();
    const orch = !!(perm && perm.allowed);
    const p = orch ? perm : null;
    if (flags.json) return say(JSON.stringify(contractJson(p, LANG), null, 2));
    if (flags.long && !orch) return say(helpText());
    const one = cmd === 'help' ? rest[0] : cmd;
    if (one) { const text = verbHelp(one, p, LANG); if (!text) process.exitCode = 2; return say(text || helpList(p, LANG, { unknown: one })); }
    return say(flags.all || flags.long ? shortHelp(p, LANG) : helpList(p, LANG));
  }
  if (cmd === 'merge') fail(T('mergerRemoved', { what: 'atrium merge go' }), 2); // 2026-12-10: 걷은 병합 봇의 동사
  if (!VERB_NAMES.includes(cmd)) fail(T('unknownVerb', { cmd, verbs: VERB_NAMES.join(', ') }), 2);
  // child 옵션 검사(모르는 옵션 → 걷은 --no-review → 값 빠짐·빈 값 순)와 일반 동사의 값 빠짐 검사(heavy·plan은 raw argv를 직접 파싱)
  if (cmd === 'child') {
    for (const k of Object.keys(flags)) if (!CHILD_OPTS.has(k)) fail(T('unknownOption', { cmd: 'child', opt: k }), 2);
    if (flags['no-review']) fail(T('mergerRemoved', { what: '--no-review' }), 2);
    if (missing.length) fail(T('needValue', { k: missing[0] }), 2);
    for (const k of CHILD_VAL_OPTS) {
      if (k in flags && (flags[k] == null || (k !== 'prompt' && k !== 'role' && !String(flags[k]).trim()))) {
        fail(T(k === 'brief' ? 'briefMissing' : 'needValue', { k }), 2);
      }
    }
  } else if (cmd !== 'heavy' && cmd !== 'plan' && missing.length) {
    fail(T('needValue', { k: missing[0] }), 2);
  }
  TOKEN = sessionToken();
  if (!E('PORT') || !E('SESSION_ID') || !TOKEN) fail(T('notBoard'));
  let r;
  // P116: 일 시키기·기다리기·읽기
  if (cmd === 'prompt' || cmd === 'wait' || cmd === 'read') return verb(cmd);
  if (cmd === 'done' || cmd === 'item' || cmd === 'items') return unitVerb(cmd); // P180
  if (cmd === 'guide') return guideVerb(); // P182
  if (cmd === 'log' || cmd === 'news') return newsVerb(cmd); // P204
  if (cmd === 'ask') return askVerb(); // P284
  if (cmd === 'todo') return todoVerb(); // P292
  if (cmd === 'plan') return planVerb(); // P304
  if (cmd === 'revive' || cmd === 'fork') return reviveVerb(cmd); // P360
  if (cmd === 'know') return knowVerb(); // P364
  if (cmd === 'answer') return answerVerb(); // P384
  if (cmd === 'cancel') return cancelVerb(); // P440
  if (cmd === 'inbox') return inboxVerb(); // P440
  if (cmd === 'schedule') return scheduleVerb(); // P396
  if (cmd === 'land') return landVerb(); // k16
  if (cmd === 'docs') { // P257: 문서 점검 결과. P346: init | on | off
    const action = rest[0] || 'status';
    if (!['status', 'init', 'on', 'off', 'ack'].includes(action)) fail(T('docsWord', { action }), 2); // lead-canon: ack
    // --only는 child-kill의 켜기 낱말과 이름이 같아 값이 따로 온다(atrium docs init --only brief,plan)
    const only = typeof flags.only === 'string' ? flags.only : flags.only ? rest[1] : undefined;
    if (flags.only && !only) fail(T('docsOnly'), 2);
    const u = await call('docs', { action, ...(flags.dir ? { dir: flags.dir } : {}), ...(only ? { only } : {}), ...(action === 'ack' && typeof flags.note === 'string' ? { note: flags.note } : {}) }, 30000); // lead-canon: ack --note
    if (flags.json) { say(JSON.stringify(u.result ?? { error: u.error }, null, 2)); if (u.error) process.exit(1); return; }
    if (u.error) failWith('no.read', u.error);
    for (const line of u.result.lines || []) say(line);
    return;
  }
  if (cmd === 'child-tools') { // lean-workers: 가볍게 띄운 워커에게 도구를 켜고 같은 대화로 다시 연다
    if (!rest[0]) fail(T('toolsName'), 2);
    const u = await call('tools', { name: rest[0], ...toolFlags() }, 110000);
    checkBoard(u);
    if (flags.json) { say(JSON.stringify(u.result ?? { error: u.error }, null, 2)); if (u.error) process.exit(1); return; }
    if (u.error) failWith('no.other', u.error);
    const x = u.result;
    say(x.full ? T('toolsFull', { name: x.name }) : T('leanLine', leanVars(x.name, x.lean)));
    if (x.reopen && x.reopen !== 'none') say(T('toolsReopen.' + x.reopen, { name: x.name }));
    return;
  }
  if (cmd === 'usage') { // P211: 구독 사용량
    const u = await call('usage', {}, 20000);
    if (flags.json) { say(JSON.stringify(u.result ?? { error: u.error }, null, 2)); if (u.error) process.exit(1); return; }
    if (u.error) failWith('no.read', u.error);
    for (const line of usageLines(u.result, u.result.at || Date.now(), LANG)) say(line); // 보드의 지금 시각으로
    return;
  }
  if (cmd === 'child') {
    // P41: 여러 낱말로 친 모델 이름(--model glm flash)은 뒤 낱말이 이름 자리로 새므로 멈춘다
    if (rest.length > 1) fail(T('nameWords', { words: rest.join(' ') }), 2);
    const body = { name: rest[0] || null, prompt: flags.prompt ?? null, role: flags.role ?? null, cwd: flags.cwd ? (flags.machine ? String(flags.cwd) : path.resolve(flags.cwd)) : null, ...(flags.machine ? { machine: String(flags.machine) } : {}), worktree: flags.worktree || null, model: flags.model || null, launcher: flags.launcher || null, effort: flags.effort || null, kind: flags.kind || null, wait: !flags['no-wait'], ...(flags.head ? { head: true } : {}), ...(flags.peer ? { peer: true } : {}), ...toolFlags(), ...(flags.keep ? { keep: true } : {}), ...(flags.moderator ? { moderator: true } : {}), ...laneFlags() };
    r = await call('child', body, 110000);
  } else if (cmd === 'me') r = await call('me', {}, 20000);
  else if (cmd === 'models') r = await call('models', {}, 20000); else if (cmd === 'children') r = await call('children', { all: !!flags.all }, 20000);
  else if (cmd === 'relate') {
    if (!rest[0] || !rest[1]) fail(T('relateUsage'), 2);
    if (!['sub', 'peer', 'none', 'auto'].includes(rest[1])) fail(T('relateBad', { v: rest[1] }), 2);
    r = await call('relate', { name: rest[0], relation: rest[1] }, 20000);
  }
  else if (cmd === 'child-wait') {
    if (!rest[0]) fail(T('childWaitName'), 2);
    r = await call('wait', { name: rest[0] }, 110000);
  }
  else if (cmd === 'wake') {
    if (!rest[0]) fail(T('wakeName'), 2);
    r = await call('wake', { name: rest[0] }, 110000);
  } else {
    if (!rest[0]) fail(T('killName'), 2);
    r = await call('kill', { name: rest[0], only: !!flags.only }, 110000);
  }
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith(cmd === 'child' ? 'no.child' : cmd === 'child-kill' ? 'no.childKill' : cmd === 'wake' ? 'no.wake' : cmd === 'relate' ? 'no.relate' : 'no.other', r.error);
  const x = r.result;
  if (cmd === 'child-wait') {
    if (x.needsTrust) { say(T('cwTrust', { name: x.name, s: (x.ms / 1000).toFixed(0) })); trustLines(x); return; }
    if (['exited', 'closed', 'error'].includes(x.state)) return say(T('cwDown', { name: x.name, state: x.state, exited: x.state === 'exited' }));
    if (x.timeout) return say(T('cwTimeout', { name: x.name, state: x.state, gated: !!x.gated }));
    say(T('cwState', { name: x.name, state: x.state, worktree: x.worktree }));
    say(T('cwNext', { name: x.name, read: x.next.read })); // P116, P181
    return;
  }
  if (cmd === 'wake' || (cmd === 'child' && x.woke !== undefined)) {
    say(x.woke ? T('woke', { name: x.name, s: ((x.ms || 0) / 1000).toFixed(1), state: x.state }) : T('awake', { name: x.name, state: x.state }));
    if (x.firstPrompt && x.firstPrompt.lane) say(laneSaid(x.firstPrompt.lane)); // P500
    if (x.docLine) say(x.docLine); // lead-canon B1: 위임 순간 정본 한 줄
    if (x.firstPrompt) say(T('sentFirst', { status: x.firstPrompt.status, unit: x.firstPrompt.unit, handOff: handOff(), wait: x.next.wait })); else say(T('handNext', { name: x.name })); // P181
    say(T('readNext', { read: x.next.read }));
    return;
  }
  if (cmd === 'models') return printModels(x);
  if (cmd === 'me') { printMe(x); if (x.docLine) say(x.docLine); return printInboxPeek(); } // P440: 대기 글 수 + hook 없는 지휘 알림
  if (cmd === 'relate') return printRelate(x);
  if (cmd === 'child') {
    if (x.resolved) say(T('resolved', { from: x.resolved.from, to: x.resolved.to, how: ['exact', 'alias', 'as-is'].includes(x.resolved.how) ? T('how.' + x.resolved.how) : x.resolved.how }));
    if (x.resolved && x.resolved.unlisted) say(T('unlistedPassed', { model: x.resolved.model })); // K10
    else if (x.launcher) say(T('launcherRan', { launcher: x.launcher, gateway: x.gateway }));
    else if (x.inheritedGateway) say(T('inheritedGw', { gw: x.inheritedGateway }));
    if (x.head) say(T('head', { name: x.name, kind: x.kind, detached: !!x.head.detached }));
    else if (x.relation === 'peer') { say(T('peerRel', { name: x.name, peerRule: peerRule() })); say(T('peerMade', { name: x.name, kind: x.kind, role: roleName(x.role) })); }
    else { say(T('subRel', { name: x.name })); say(T('subMade', { name: x.name, kind: x.kind, role: roleName(x.role), depth: x.depth })); }
    if (x.harness) {
      // P96: 다른 종류(codex 등). 무엇을 물려받았는지: 바탕 호출자, 띄운 명령, 승인
      const H = x.harness;
      const base = H.base === 'bare' ? T('baseBare') : T('baseLauncher', { launcher: H.launcher, rail: H.base === 'rail' });
      const appr = ['parent', 'launcher', 'harness'].includes(H.approvalFrom) ? T('appr.' + H.approvalFrom, { pm: H.parentPermissionMode, kind: x.kind }) : T('appr.none');
      say(T('hFolder', { cwd: x.cwd, git: x.worktreeVia === 'git', worktree: x.worktree, branch: x.worktreeBranch, reused: !!x.worktreeReused, model: x.model, base })); // P382
      say(T('hCommand', { command: [H.start || x.kind, ...H.argv].join(' '), appr, effort: H.effort, kind: x.kind })); // P208. P299: Hermes
      say(T('hNoHook', { kind: x.kind }));
    } else say(T('cFolder', { cwd: x.cwd, worktree: x.worktree, gate: !!x.gate, model: x.model, effort: x.effort, pm: x.permissionMode }));
    if (x.lean) say(T('leanLine', leanVars(x.name, x.lean))); // lean-workers
    if (x.keep) say(T('keepLine', { name: x.name }));
    if (x.effortNote) say(`  ${x.effortNote}`); // P208: 노력 수준을 받지 않는 종류
    if (x.warning) say(`  ${x.warning}`); // P382: omo가 주 체크아웃에서 뜸
    if (x.branchNote) say(`  ${x.branchNote}`); // P382: OMO가 쓰는 브랜치
    const w = x.waited;
    if (x.needsTrust) { trustLines(x); say(T('readAnswer', { read: x.next.read })); say(counts(x.counts)); return; }
    if (!w) say(T('noWait', { name: x.name }));
    else if (w.state === 'waiting') say(T('approvalWait'));
    else if (['error', 'exited', 'closed'].includes(w.state)) { say(T('badStart', { state: w.state, err: x.error ? `${x.error.type}: ${x.error.message || ''}` : '' })); if (x.exit && x.exit.error) say(T('screenErr', { e: x.exit.error })); } // P337: 끝 화면의 오류 문장을 그대로
    else if (w.timeout) say(T('stillStarting', { state: w.state, name: x.name }));
    else say(T('stateOk', { state: w.state, fp: x.firstPrompt ? w.delivery || x.firstPrompt.status : '', s: (w.ms / 1000).toFixed(1) }));
    // P79: 첫 요청이 들어갔다고 확인하지 못했으면 그 사실과 다음 명령
    const fp = x.firstPrompt ? (w && w.delivery) || x.firstPrompt.status : null;
    if (fp && fp !== 'confirmed') {
      if (['unconfirmed', 'failed', 'cancelled'].includes(fp)) say(T('fpLost', { fp, name: x.name, prompt: x.next.prompt }));
      else say(T('fpPending', { fp, prompt: x.next.prompt }));
    }
    if (x.docLine) say(x.docLine); // lead-canon B1: 위임 순간 정본 한 줄
    if (x.head) { say(T('headScreen', { read: x.next.read })); say(T('nowLinks')); return; }
    if (x.relation === 'peer') say(T('peerAfter', { name: x.name })); // P204
    else if (x.firstPrompt && x.firstPrompt.unit) { if (x.firstPrompt.lane) say(laneSaid(x.firstPrompt.lane)); say(handOff()); } // P181: 맡기고 턴을 끝낸다. P500: 레인 항목
    else if (x.firstPrompt) say(T('waitDone', { wait: x.next.wait })); else say(T('handNext', { name: x.name }));
    say(T('readNext', { read: x.next.read }));
    say(counts(x.counts));
    return;
  }
  if (cmd === 'children') {
    say(T('chHead', { parent: x.parent, depth: x.depth, n: x.children.length, counts: counts(x.counts) }));
    // P156: 하위 관계만 나무로, 동료는 따로 한 줄. 들여쓰기는 부르는 세션에서 몇 단계 아래인지(level)
    for (const c of x.children) c.depth = x.depth + (c.level || Math.max(1, c.depth - x.depth));
    for (const c of x.children) {
      const ind = '  '.repeat(Math.max(1, c.depth - x.depth)), ind2 = '  '.repeat(Math.max(1, c.depth - x.depth) + 1);
      say(T('chRow', { ind, name: c.name, role: c.role ? roleName(c.role) : '-', depth: c.depth, kind: c.kind && c.kind !== 'claude' ? c.kind : '', state: c.state })
        + (c.state === 'sleeping' ? T('chSleep', { name: c.name }) : '')
        + (c.state === 'trust_wait' ? T('chTrust', { name: c.name }) : c.gated ? T('chGated', { name: c.name }) : '')
        + (c.ask ? T('chAsk', { ask: c.ask }) : '')
        + (c.error ? T('chErr', { type: c.error.type, msg: (c.error.message || '').replace(/\s+/g, ' ') }) : '')
        + (c.model ? T('chModel', { model: c.model }) : '')
        + (c.children ? T('chKids', { n: c.children }) : ''));
      if (c.error && /model/i.test(c.error.type || '')) say(T('chModelErr', { ind: ind2 }));
      if (c.firstPromptLost) say(T('chFpLost', { ind: ind2, status: c.firstPromptLost.status, reason: c.firstPromptLost.reason, name: c.name })); // P79
      if (c.deliveryStuck) say(T('chStuck', { ind: ind2, s: Math.round((Date.now() - c.deliveryStuck.since) / 1000), code: c.deliveryStuck.code || c.deliveryStuck.reason, attempts: c.deliveryStuck.attempts, name: c.name, id: c.deliveryStuck.deliveryId })); // P106. P116: 이 atrium에는 cancel이 없다
      if (c.lastAnswer) say(T('chLast', { ind: ind2, text: c.lastAnswer.replace(/\s+/g, ' ').slice(0, 400) }));
    }
    if (x.peers && x.peers.length) say(T('chPeers', { list: x.peers.map((p) => `@${p.name} ${p.state}`).join(', ') }));
    return;
  }
  say(T('killed', { list: x.killed.map((k) => `@${k.name}${k.closed ? '' : T('killFail', { err: k.error || '' })}`).join(', ') }));
  for (const k of x.killed) if (k.note) say(k.note); // 치운 워크트리의 무시 파일(land.mjs ignoredText)
  if (x.kept && x.kept.length) say(T('kept', { list: x.kept.map((k) => `@${k.name}(${relWord(k.relation)})`).join(', ') })); // P156
}
// P419: 관계 낱말, 동료에게 보낼 때(cli-contract peerRuleShortOf: 한국어는 PEER_RULE_SHORT 그대로)
const relWord = (r) => (['sub', 'peer', 'none', 'auto'].includes(r) ? T('rel.' + r) : r);
const peerRule = () => peerRuleShortOf(LANG);
// ---------- P284: atrium ask ----------
// P295: 보내는 때. --no-wait면 답을 기다리지 않는 질문·확인(답은 부른 세션이 쉬면 곧, 그 전에 다른 글이 가면 그 앞에 온다), --wait면 답을 기다린다(곧바로 온다)
const timingFlags = () => (flags['no-wait'] ? { noWait: true } : flags.wait ? { wait: true } : {});
const timingSay = (t) => (t === 'next' || t === 'now' ? T('timing.' + t) : '');
function cardLine(d, now) {
  const opts = d.options && d.options.length ? ` [${d.options.join(' | ')}]` : '';
  return `  #${d.id} · ${ago(d.createdAt, now)}: ${d.question}${opts}${d.why ? T('cardWhy', { why: d.why }) : ''}`;
}
async function askVerb() {
  let body;
  if (flags.list) { if (rest.length || flags.done != null) fail(T('askListUsage'), 2); body = { list: true }; }
  else if (flags.done != null && flags.done !== true) { if (rest.length) fail(T('askDoneUsage'), 2); body = { done: String(flags.done) }; }
  else if (flags.reopen != null) { if (flags.reopen === true || rest.length) fail(T('askReopenUsage'), 2); body = { reopen: String(flags.reopen) }; } // P357
  else {
    if (flags.done != null) fail(T('askDoneNum'), 2);
    const question = rest.join(' ').replace(/\s+/g, ' ').trim();
    if (!question) fail(T('askNoQ'), 2);
    if (question.length > ASK_QUESTION_MAX) fail(T('askLong', { n: question.length, max: ASK_QUESTION_MAX }), 2);
    const options = (flags.option || []).filter((x) => x != null).map(String);
    if (options.length > ASK_OPTIONS_MAX) fail(T('askOpts', { n: options.length, max: ASK_OPTIONS_MAX }), 2);
    if (flags.why === true) fail(T('whyMissing'), 2);
    if (flags.wait && flags['no-wait']) fail(T('waitBoth'), 2);
    body = { question, options, ...(flags.why != null ? { why: String(flags.why) } : {}), ...timingFlags() }; // P295
  }
  const r = await call('ask', body, 20000);
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(r.error.code === 'bad_request' || r.error.code === 'too_long' ? 2 : 1); return; }
  if (r.error) failWith(body.list ? 'no.askRead' : body.done ? 'no.askClose' : body.reopen ? 'no.askReopen' : 'no.askKeep', r.error, r.error.code === 'bad_request' || r.error.code === 'too_long' ? 2 : 1);
  const x = r.result; const now = Date.now();
  if (body.list) {
    if (!x.cards.length) return say(T('askNone'));
    say(T('askListHead', { n: x.cards.length, max: x.max }));
    for (const d of x.cards) say(cardLine(d, now));
    return say(T('askListTail'));
  }
  if (body.done) return say(x.closed ? T('askClosed', { id: x.id }) : T('askAlready', { id: x.id, state: x.state }));
  if (body.reopen) return say(x.reopened ? T('askReopened', { id: x.id }) : T('cardOpenAlready', { id: x.id })); // P357
  say(T('askMade', { id: x.id, open: x.open, max: x.max, tag: T('tag.decide'), timing: (x.card && timingSay(x.card.timing)) || '' }));
  say(T('askEnd', { id: x.id })); // 사람이 대화로 한 답은 판이 가려 카드를 닫는다(card-answer.mjs)
}

// ---------- P292: atrium todo ----------
// P305: do는 "실행"(목록 이름 "할 일"과 겹치지 않게). P419: 종류 이름은 사전(kind.*)
const kindWord = (k) => (['decide', 'do', 'check', 'later'].includes(k) ? T('kind.' + k) : k);
function todoLine(d, now) {
  const cmds = d.cmds && d.cmds.length ? T('todoCmds', { list: d.cmds.map((c) => `\`${c}\``).join(', ') }) : '';
  const when = d.cond ? T('todoCond', { cond: d.cond }) : d.wakeAt && d.wakeAt > now ? T('todoWakeAt', { at: new Date(d.wakeAt).toLocaleString('sv-SE').slice(0, 16) }) : '';
  return `  #${d.id} [${kindWord(d.kind)}${d.auto ? T('todoAuto') : ''}] · ${ago(d.createdAt, now)}: ${d.question}${cmds}${when}${d.tell ? T('todoTell') : ''}`;
}
async function todoVerb() {
  let body;
  if (flags.list) { if (rest.length || flags.done != null) fail(T('todoListUsage'), 2); body = { list: true }; }
  else if (flags.done != null && flags.done !== true) { if (rest.length) fail(T('todoDoneUsage'), 2); body = { done: String(flags.done) }; }
  else if (flags.reopen != null) { if (flags.reopen === true || rest.length) fail(T('todoReopenUsage'), 2); body = { reopen: String(flags.reopen) }; } // P357
  else {
    if (flags.done != null) fail(T('todoDoneNum'), 2);
    const text = rest.join(' ').replace(/\s+/g, ' ').trim();
    if (!text) fail(T('todoNoText'), 2);
    if (text.length > ASK_QUESTION_MAX) fail(T('todoLong', { n: text.length, max: ASK_QUESTION_MAX }), 2);
    const cmds = (flags.cmd || []).filter((x) => x != null && x !== true).map(String);
    if (cmds.length > TODO_CMDS_MAX) fail(T('todoCmdsMany', { n: cmds.length, max: TODO_CMDS_MAX }), 2);
    if (flags.why === true) fail(T('whyMissing'), 2);
    if (flags.later === true) fail(T('laterMissing'), 2);
    if (flags.check && flags.later != null) fail(T('checkLater'), 2);
    if (flags.wait && flags['no-wait']) fail(T('waitBoth'), 2);
    body = { text, cmds, ...timingFlags(), ...(flags.check ? { check: true } : {}), ...(flags.tell ? { tell: true } : {}), ...(flags.later != null ? { later: String(flags.later) } : {}), ...(flags.why != null ? { why: String(flags.why) } : {}) };
  }
  const r = await call('todo', body, 20000);
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(r.error.code === 'bad_request' || r.error.code === 'too_long' ? 2 : 1); return; }
  if (r.error) failWith(body.list ? 'no.todoRead' : body.done ? 'no.todoClose' : body.reopen ? 'no.todoReopen' : 'no.todoKeep', r.error, r.error.code === 'bad_request' || r.error.code === 'too_long' ? 2 : 1);
  const x = r.result; const now = Date.now();
  if (body.list) {
    if (!x.cards.length) return say(T('todoNone'));
    const act = x.cards.filter((d) => !d.deferred); const lat = x.cards.filter((d) => d.deferred);
    if (act.length) { say(T('todoOpenHead', { n: act.length })); for (const d of act) say(todoLine(d, now)); }
    if (lat.length) { say(T('todoLaterHead', { n: lat.length })); for (const d of lat) say(todoLine(d, now)); }
    return say(T('todoListTail'));
  }
  if (body.done) return say(x.closed ? T('todoClosed', { id: x.id }) : T('todoAlready', { id: x.id, state: x.state }));
  if (body.reopen) return say(x.reopened ? T('todoReopened', { id: x.id }) : T('cardOpenAlready', { id: x.id })); // P357
  const c = x.card || {};
  const what = x.kind === 'check' ? T('whatCheck', { tag: T('tag.check') })
    : c.cond ? T('whatCond')
    : c.wakeAt ? T('whatWake', { at: new Date(c.wakeAt).toLocaleString('sv-SE').slice(0, 16) })
    : c.tell ? T('whatTell', { tag: T('tag.do') }) : T('whatPlain');
  say(T('todoMade', { kind: kindWord(x.kind), id: x.id, list: T('todoListName'), later: x.kind === 'later', open: x.open, max: x.max, what, timing: (c.timing && (x.kind === 'check' || c.tell) && timingSay(c.timing)) || '' }));
  say(T('todoEnd', { id: x.id }));
}

// ---------- P204: atrium log | news ----------
// P267: 합침·착지 한 줄(news kind merge: 착지 소식과 걷은 병합 봇의 옛 소식)
const newsKind = (k) => (k === 'turn' || k === 'merge' ? T('news.' + k) : k);
function newsLine(r, now) {
  const head = `  @${r.name} · ${ago(r.at, now)} · ${newsKind(r.kind)}`;
  if (r.kind === 'turn') return `${head}: "${r.task}" → ${r.text}`;
  if (r.kind === 'done') return `${head} ${r.result}${r.task ? ` "${r.task}"` : ''}: ${r.text}`;
  return `${head}: ${r.text}`;
}
// P360: atrium revive <이름|ID> · atrium fork <이름|ID> [--launcher 런처] [--name 새 이름] [--model m] [--effort e] [--peer]
async function reviveVerb(cmd) {
  if (!rest[0]) fail(T(cmd === 'revive' ? 'reviveNoName' : 'forkNoName'), 2);
  if (rest.length > 1) fail(T('nameWordsHelp', { words: rest.join(' '), cmd }), 2);
  if (cmd === 'revive' && (flags.launcher || flags.name || flags.model || flags.effort || flags.peer)) fail(T('reviveOnly'), 2);
  const body = cmd === 'revive' ? { name: rest[0] } : { name: rest[0], launcher: flags.launcher || null, as: flags.name || null, model: flags.model || null, effort: flags.effort || null, ...(flags.peer ? { peer: true } : {}) };
  const r = await call(cmd, body, 180000);
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith(cmd === 'revive' ? 'no.revive' : 'no.fork', r.error);
  for (const line of r.result.lines || []) say(line);
}
async function newsVerb(cmd) {
  let r;
  if (cmd === 'log') {
    const text = rest.join(' ').replace(/\s+/g, ' ').trim();
    if (!text) fail(T('logNoText'), 2);
    if (text.length > NEWS_LOG_MAX) fail(T('logLong', { n: text.length, max: NEWS_LOG_MAX }), 2);
    r = await call('log', { text }, 20000);
  } else {
    if (rest.length > 1) fail(T('newsUsage'), 2);
    r = await call('news', { name: rest[0] || null, all: !!flags.all }, 20000);
  }
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith(cmd === 'log' ? 'no.keep' : 'no.read', r.error, r.error.code === 'too_long' || r.error.code === 'bad_request' ? 2 : 1);
  const x = r.result;
  if (cmd === 'log') return say(T('logged', { n: x.chars }));
  const now = Date.now();
  if (x.name) {
    if (!x.rows.length) return say(T('newsNoneOf', { name: x.name }));
    say(T('newsOfHead', { name: x.name, n: x.rows.length }));
  } else if (!x.peers.length) return say(T('noPeers'));
  else if (!x.rows.length) return say(T('peersNoNew', { list: x.peers.map((p) => '@' + p).join(', '), all: !!flags.all }));
  else say(T('newsHead', { all: !!flags.all, n: x.rows.length }));
  for (const row of x.rows) say(newsLine(row, now));
  if (!x.name && !flags.all && x.more > 0) say(T('newsMore', { n: x.more }));
}

// ---------- k16: atrium land [<워커>] ----------
// 판에 착지 계획(브랜치·대상·대상을 쥔 체크아웃·push)을 묻고, git 일(land-git.mjs)은 이 셸에서 하고, 된 것을 판에 알린다(판이 git으로 확인해 기록)
const tl = makeT(LAND_TEXTS, 'land');
const TL = (key, vars) => tl(LANG, key, vars);
// name·x: 부모가 <워커>를 착지할 때(계획). 끝이 바뀜·대상이 앞서 감의 다음 할 일이 워커 스스로 착지할 때와 다르다
function landFailText(r, name = null, x = {}) {
  const files = (r.files || []).slice(0, 8).join(', ');
  const h = (s) => String(s || '').slice(0, 9);
  if (r.code === 'tip_changed') { const s = r.since || {}; return TL(x.remote ? 'fail.tip_changed_remote' : 'fail.tip_changed', { name, branch: r.branch, worktree: x.worktree, expect: h(r.expect), tip: h(r.tip), n: s.n, commits: (s.commits || []).map((c) => c.hash + ' ' + c.subject), more: Math.max(0, (s.n || 0) - (s.commits || []).length), rewritten: s.rewritten }); }
  if (r.code === 'behind' && name) return TL(x.remote ? 'fail.behind_remote' : 'fail.behind_review', { target: r.target, name, worktree: x.worktree });
  if (['dirty', 'behind', 'holder_dirty', 'holder_moved', 'locked', 'no_target', 'no_branch'].includes(r.code)) return TL('fail.' + r.code, { files, target: r.target, holder: r.holder, branch: r.branch });
  return TL('fail.other', { code: r.code, err: String(r.err || '').split(/\r?\n/).slice(-4).join(' ') });
}
const CANON_ASK_MAX = 6;
async function landVerb() {
  if (rest.length > 1) fail(T('landUsage'), 2);
  const name = rest[0] ? String(rest[0]).replace(/^@/, '') : null;
  const p = await call('land', { action: 'plan', ...(name ? { name } : {}) }, 60000);
  checkBoard(p);
  if (p.error) { if (flags.json) { say(JSON.stringify({ error: p.error }, null, 2)); process.exit(1); } failWith('no.land', p.error); }
  const x = p.result;
  for (const w of x.warn || []) if (flags.json) process.stderr.write(w + '\n'); else say(w); // 모더레이터: 닫힌 워커가 남긴 커밋(착지하기 전에. 막지는 않는다)
  const r = landGit({ cwd: x.worktree, branch: x.branch, target: x.target, holder: x.holder, push: !!x.push, ...(name ? { expect: x.tip || null, ownMerges: !!x.remote } : {}) });
  if (!r.ok) { const why = landFailText(r, name, x); if (flags.json) { say(JSON.stringify({ error: { code: r.code, message: why }, ...r, ...(x.warn ? { warn: x.warn } : {}) }, null, 2)); process.exit(1); } fail(why, 1); }
  const d = await call('land', { action: 'done', ...(name ? { name } : {}), tip: r.tip, from: r.from, pushed: r.pushed || null, pushError: r.pushError || null }, 60000);
  if (flags.json) { say(JSON.stringify(d.result ? { ...d.result, moved: r.moved, pushed: r.pushed, pushError: r.pushError, ...(x.warn ? { warn: x.warn } : {}) } : { error: d.error, git: r }, null, 2)); if (d.error) process.exit(1); return; }
  say(TL('landedCli', { hash: r.tip.slice(0, 9), branch: r.branch, target: r.target, moved: r.moved }));
  if (r.since) say(TL('mergedSince', { target: r.target, n: r.since.merged, expect: String(x.tip).slice(0, 9) }));
  if (r.pushed) say(TL('pushedCli', { remote: r.pushed, target: r.target }));
  if (r.pushError) say(TL('pushFailCli', { err: r.pushError }));
  if (d.error) failWith('no.land', d.error);
  const canon = (d.result && d.result.canon) || []; // 스스로 착지한 워커에게만: 틀려진 정본 문장을 done 글에 적게 한다
  if (canon.length) say(TL('staleAsk', { topics: canon.slice(0, CANON_ASK_MAX), more: Math.max(0, canon.length - CANON_ASK_MAX) }));
  say(name ? TL('nextParent', { name }) : TL('nextSelf'));
}

// ---------- P180: atrium done | item | items ----------
async function unitVerb(cmd) {
  let r;
  if (cmd === 'done') {
    const result = rest[0];
    if (!result || !/^[a-z][a-z0-9_]{0,23}$/.test(result)) fail(T('doneUsage'), 2);
    let text = rest.slice(1).join(' ');
    if (flags.file) { if (text) fail(T('argOrFile'), 2); try { text = readTextArg(flags.file); } catch (e) { fail(T('fileRead', { msg: e.message }), 2); } }
    if (!text.trim()) fail(T('noReport'), 2);
    // P334: --record 파일(여럿)은 절대 경로로 보낸다. 보드가 검사해 주 체크아웃의 .atrium/records/로 복사한다
    const records = (flags.record || []).filter((x) => x != null && x !== true && String(x).trim()).map((x) => path.resolve(String(x)));
    if (flags.record && flags.record.some((x) => x == null)) fail(T('recordPath'), 2);
    if (flags.to != null) fail(T('mergerRemoved', { what: 'done --to worker' }), 2); // 2026-12-10: 걷은 병합 봇의 깃발
    r = await call('done', { result, text, ...(records.length ? { records } : {}) }, 30000);
  } else r = await call(cmd, {}, 20000);
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith(cmd === 'done' ? 'no.close' : 'no.read', r.error, cmd === 'done' && r.error.code === 'bad_request' ? 2 : 1); // 값을 잘못 씀은 2
  const x = r.result;
  if (cmd === 'done') {
    const how = x.claimedBy === 'wait' ? T('how.wait', { p: x.parent }) : x.claimedBy === 'queue' ? T('how.queue', { p: x.parent })
      : x.claimedBy === 'record' ? (x.parentOpen ? T('how.recordSelf') : T('how.recordClosed', { p: x.parent }))
      : x.claimedBy;
    say(T('doneMain', { unit: x.unit, result: x.result, how }));
    if (x.land) say(T(x.land === 'landed' ? 'doneLanded' : 'doneLandWait', { p: x.parent })); // k16
    if (x.records) say(T('doneRecords', { n: x.records.files.length, dir: x.records.dir })); // P334
    if (x.late) say(T('doneLate', { unit: x.late.next, next: x.late.next })); // delivery-fu 2: 앞 일에 붙은 늦은 보고(지금 일은 열린 채)
    else if (x.next) say(T('doneNext', { unit: x.next.unit })); else say(T('doneRest'));
    return;
  }
  if (cmd === 'item') {
    if (!x.item) return say(T('itemNone', { q: x.queued }));
    const it = x.item;
    say(T('itemHead', { id: it.id, from: it.from, origin: it.origin, ago: ago(it.startedAt, Date.now()), q: x.queued }));
    for (const l of it.lane || []) say(T('itemLane', { no: l.no ?? '?', name: l.name ?? T('laneGone'), items: l.items.map((i) => `${i.id}${i.gone ? T('itemGone') : ` "${i.text}"${i.done ? T('itemChecked') : ''}`}`).join(' · ') })); // P500
    if (it.brief) say(T('itemBrief', { path: it.brief.path, n: it.brief.followups, dir: it.brief.dir })); // P510
    if (it.progress) say(T('itemProgress', { path: it.progress.path, exists: it.progress.exists })); // P443: 진행 메모 자리
    say(T('itemTask')); say(it.spec.replace(/\s+$/, '')); say('---');
    say(T('itemEnd'));
    return;
  }
  if (!x.items.length) return say(T('itemsNone'));
  say(T('itemsHead', { n: x.items.length, open: x.open }));
  for (const it of x.items) {
    say(`  ${it.id} → @${it.to || '?'} · ${it.queued ? T('itemsQueued') : it.status}${it.result ? ` · ${it.result}` : ''}${it.stopReason && it.status === 'open' ? T('itemsStop', { r: it.stopReason }) : ''} · ${ago(it.createdAt, Date.now())} · "${it.spec}"`);
    if (it.text) say(T('itemsReport', { text: it.text.replace(/\s+/g, ' ').slice(0, 400) }));
    if (it.brief) say(T('itemsBrief', { path: it.brief.path, n: it.brief.followups })); // P510
    if (it.progress) say(T('itemsProgress', { path: it.progress })); // P443
  }
}
// ---------- P440: atrium cancel <전달 ID> ----------
async function cancelVerb() {
  const [id] = rest;
  if (!id || rest.length > 1) fail(T('cancelUsage'), 2);
  const r = await call('cancel', { id }, 30000);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith('no.cancel', r.error, r.error.code === 'bad_request' ? 2 : 1);
  const x = r.result;
  say(T('cancelledD', { id: x.deliveryId, name: x.name || '?' }));
}
// ---------- P440: atrium inbox [--peek] ----------
async function inboxVerb() {
  if (rest.length) fail(T('inboxUsage'), 2);
  const r = await call('inbox', { peek: !!flags.peek }, 30000);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith('no.read', r.error);
  const x = r.result;
  if (flags.peek) return say(x.n ? T('inboxPeek', { n: x.n, mins: Math.round((x.oldestMs || 0) / 60000) }) : T('inboxNone'));
  if (!x.n) return say(T('inboxNone'));
  say(T('inboxHead', { n: x.n }));
  for (const it of x.items) { say(T('inboxItem', { id: it.deliveryId, from: it.from, origin: it.origin, mins: Math.round((it.ageMs || 0) / 60000) })); say(String(it.text || '').replace(/\s+$/, '')); say('---'); }
}
// P440: atrium me 끝에 나에게 온 대기 글 수(있을 때만). 판이 inbox를 모르면(옛 판) 조용히 넘어간다
async function printInboxPeek() {
  try { const r = await call('inbox', { peek: true }, 5000); const x = r && r.result; if (x && x.n) say(T('meInbox', { n: x.n, mins: Math.round((x.oldestMs || 0) / 60000) })); } catch {}
}
// ---------- P384: atrium answer <이름> <번호|"글">… ----------
async function answerVerb() {
  const [name, ...answers] = rest;
  if (!name || !answers.length) fail(T('answerUsage'), 2);
  const r = await call('answer', { name, answers }, 40000);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith('no.answer', r.error);
  const x = r.result;
  say(x.answered ? T('answered', { name: x.name, label: x.label, state: x.state }) : T('answerTyped', { name: x.name, label: x.label, state: x.state, read: x.next.read }));
}
// ---------- P396: atrium schedule "<글>" (--in | --at) [--to] [--every [--times] [--until]] [--missed] | --list [--all] | --cancel <번호> ----------
function relIn(ms) { if (ms <= 30000) return T('in.soon'); const m = Math.round(ms / 60000); return m < 60 ? T('in.min', { m }) : m < 2880 ? T('in.hour', { h: Math.floor(m / 60), m: m % 60 }) : T('in.day', { d: Math.round(m / 1440) }); }
function schedLine(x) {
  const when = x.status === 'active' ? (x.dueText && !(x.ask && x.ask.approve) ? x.dueText + '(' + (x.inMs != null ? relIn(x.inMs) : '') + ')' : T('schedWaitHuman')) : x.status;
  if (x.watch) { // P433 조건 예약: 다음 확인 때, 간격, 마지막 결과, 명령
    const last = x.check ? T('schedWatchLast', { n: x.check.n, r: x.check.timedOut ? 'timeout' : x.check.error ? 'error' : 'exit ' + x.check.code }) : '';
    const by = x.by && x.by.kind === 'human' ? T('by.human') : x.by && x.by.name ? '@' + x.by.name : T('by.board');
    return '  #' + x.id + ' → @' + (x.targetName || '?') + ' ' + when + T('schedWatch', { every: x.every, cmd: x.watch.cmd }) + last + T('schedBy', { by }) + ': ' + x.text;
  }
  const rep = x.every ? T('schedEvery', { every: x.every }) + (x.times ? T('schedTimes', { n: x.times }) : '') + (x.until ? T('schedUntil', { until: x.until }) : '') : x.cron ? ' · cron ' + x.cron : '';
  const by = x.by && x.by.kind === 'human' ? T('by.human') : x.source === 'carried' ? T('by.carried') : x.by && x.by.name ? '@' + x.by.name : T('by.board');
  return '  #' + x.id + ' → @' + (x.targetName || '?') + ' ' + when + rep + T('schedBy', { by }) + (x.missed !== 'send' ? T('schedMissed', { m: x.missed }) : '') + ': ' + x.text;
}
const SCHED_KEYS = ['in', 'at', 'to', 'every', 'times', 'until', 'missed', 'when', 'shell', 'timeout']; // P433: when·shell·timeout(조건 예약)
async function scheduleVerb() {
  let body;
  if (flags.list) { if (rest.length || flags.cancel != null) fail(T('schedListUsage'), 2); body = { list: true, all: !!flags.all }; }
  else if (flags.cancel != null) { if (flags.cancel === true || rest.length) fail(T('schedCancelUsage'), 2); body = { cancel: String(flags.cancel) }; }
  else {
    let text = rest.join(' '); // atrium prompt와 같다: 큰따옴표가 빠지는 하네스 셸(Codex의 PowerShell 5.1 등)에서도 낱말이 이어진 글로 온다
    if (flags.file) { if (text) fail(T('argOrFile'), 2); try { text = readTextArg(flags.file); } catch (e) { fail(T('fileRead', { msg: e.message }), 2); } }
    if (!text.trim()) fail(T('schedUsage'), 2);
    for (const k of SCHED_KEYS) if (k in flags && (flags[k] == null || flags[k] === true)) fail(T('needValue', { k }), 2);
    if (flags.in == null && flags.at == null && flags.every == null && flags.when == null) fail(T('schedWhen'), 2);
    body = { text, ...Object.fromEntries(SCHED_KEYS.filter((k) => flags[k] != null).map((k) => [k, String(flags[k])])) };
  }
  const r = await call('schedule', body, 20000);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(r.error.code === 'bad_request' ? 2 : 1); return; }
  if (r.error) failWith(body.list ? 'no.read' : body.cancel ? 'no.delete' : 'no.schedule', r.error, r.error.code === 'bad_request' ? 2 : 1);
  const x = r.result;
  if (body.list) {
    if (!x.schedules.length) return say(T(x.all ? 'schedNoneAll' : 'schedNoneMine'));
    say(T('schedHead', { all: !!x.all, n: x.schedules.length }));
    for (const s of x.schedules) say(schedLine(s));
    return say(T('schedTail'));
  }
  if (body.cancel) return say(T('schedCancelled', { id: x.id, target: x.targetName || '?' }));
  if (x.existing) return say(T('schedExists', { id: x.id, due: x.dueText }));
  for (const line of x.lines || []) say(line);
}
// ---------- P364: atrium know ----------
// atrium know "<물음>" [-k N] [--kind 종류] [--before 시각|커밋] [--self] | open <포인터> [--context n] | unit <PNNN> | build [--full] | --usage [--since 날짜|7d]
// 보드가 그대로 찍을 글(out)을 돌려준다(첫 줄에 돌려준 글자 수, --json이면 JSON 한 줄)
async function knowVerb() {
  let k = null; const words = [];
  for (let i = 0; i < rest.length; i++) { if (rest[i] === '-k') { k = rest[i + 1]; i++; } else words.push(rest[i]); }
  if (k == null && /^-k\d+$/.test(argv.find((a) => /^-k\d+$/.test(a)) || '')) k = argv.find((a) => /^-k\d+$/.test(a)).slice(2);
  const filtered = words.filter((w) => !/^-k\d+$/.test(w));
  let body;
  if (flags.usage) body = { action: 'usage', ...(flags.since ? { since: flags.since } : {}) };
  else if (flags.for) { // k2: atrium know --for <경로|주제어> [...]: 정본 라우터. k7: 있는 경로는 이 기계의 git 뿌리 기준 상대 경로로 넘긴다(원격 리눅스 워커도 판이 그대로 쓴다)
    const targets = forTargets([flags.for, filtered]);
    if (!targets.length) fail(T('knowNoQ'), 2);
    body = { action: 'route', targets };
  }
  else if (filtered[0] === 'open' && filtered.length >= 2) body = { action: 'open', pointer: filtered.slice(1).join(' '), ...(flags.context != null ? { context: Number(flags.context) } : {}) };
  else if (filtered[0] === 'unit' && filtered.length === 2) body = { action: 'unit', unit: filtered[1] };
  else if (filtered[0] === 'build' && filtered.length === 1) body = { action: 'build', full: !!flags.full };
  else {
    const q = filtered.join(' ').trim();
    if (!q) fail(T('knowNoQ'), 2);
    if (k != null && !(Number(k) >= 1)) fail(T('knowK'), 2);
    body = { action: 'search', q, ...(k != null ? { k: Number(k) } : {}), ...(flags.kind ? { kind: flags.kind } : {}), ...(flags.self ? { self: true } : {}) };
  }
  if (body.action !== 'usage' && flags.before) body.before = flags.before;
  if (flags.json) body.json = true;
  // P408: 오래 걸리면(처음 묻는 리포의 색인 짓기) 기다리는 까닭을 stderr에 한 줄 보인다(결과 글은 그대로 stdout)
  const slow = setTimeout(() => process.stderr.write(T('knowSlow')), 3000);
  const r = await call('know', body, 200000);
  clearTimeout(slow);
  if (r.error) { if (flags.json) { say(JSON.stringify({ error: r.error })); process.exit(1); } failWith('no.find', r.error); }
  process.stdout.write(r.result.out);
}
async function guideVerb() {
  if (rest[0] === 'merger') fail(T('mergerRemoved', { what: 'atrium guide merger' }), 2); // 2026-12-10: 걷은 병합 봇의 안내
  // P504: atrium guide lane(레인 관리자 안내)
  if (rest[0] === 'lane') {
    const m = await call('guide', { topic: 'lane' }, 20000);
    checkBoard(m);
    if (flags.json) { say(JSON.stringify(m.result ?? { error: m.error }, null, 2)); if (m.error) process.exit(1); return; }
    if (m.error) failWith('no.read', m.error);
    return say(String((m.result && m.result.lane && m.result.lane.text) || '').replace(/\s+$/, ''));
  }
  const r = await call('guide', {}, 20000);
  checkBoard(r);
  if (flags.json) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; }
  if (r.error) failWith('no.read', r.error);
  say(helpText());
}
// ---------- P116: atrium prompt | wait | read ----------
const secs = (ms) => T('secs', { s: ((ms || 0) / 1000).toFixed(1) });
const WAIT_HTTP_EXTRA = 20000;
async function verb(cmd) {
  const name = rest[0];
  if (!name) fail(T('promptNoName', { cmd, prompt: cmd === 'prompt' }), 2);
  const timeoutMs = flags.timeout != null ? Number(flags.timeout) : null;
  if (flags.timeout != null && !(timeoutMs > 0)) fail(T('timeoutNum', { v: flags.timeout }), 2);
  let r;
  if (cmd === 'prompt') {
    let text = rest.slice(1).join(' ');
    if (flags.file) { if (text) fail(T('argOrFile'), 2); try { text = readTextArg(flags.file); } catch (e) { fail(T('fileRead', { msg: e.message }), 2); } }
    if (flags.steer) flags.now = true; // P248: --steer는 --now의 뜻이 보이는 이름이다
    for (const k of ['replace', 'ttl']) if (k in flags && (flags[k] == null || flags[k] === true)) fail(T('needValue', { k }), 2); // P440
    if (!text.trim() && !(flags.replace != null && flags.now)) fail(T('noText'), 2); // P440: --replace <ID> --steer는 글 없이(대기 글을 지금 턴에)
    if (flags.now && flags.wait) fail(T('steerWait'), 2); // P143
    r = await call('prompt', { name, text, wait: !!flags.wait, ...(flags.now ? { now: true } : {}), ...(flags.raw ? { raw: true } : {}), ...(flags.replace != null ? { replace: String(flags.replace) } : {}), ...(flags.ttl != null ? { ttl: String(flags.ttl) } : {}), ...(flags.continue ? { continue: true } : {}), ...laneFlags(), timeoutMs }, flags.wait ? (timeoutMs || 100000) + WAIT_HTTP_EXTRA : 60000);
  } else if (cmd === 'wait') r = await call('turn', { name, timeoutMs }, (timeoutMs || 100000) + WAIT_HTTP_EXTRA);
  else {
    const lines = flags.lines != null ? Number(flags.lines) : null;
    if (flags.lines != null && !(lines > 0)) fail(T('linesNum', { v: flags.lines }), 2);
    r = await call('read', { name, lines }, 30000);
  }
  checkBoard(r);
  const x = r.result;
  const turn = cmd === 'wait' ? x : x && x.turn;
  const code = r.error ? 1 : turn ? turnExit(turn.status) : x && x.delivery && ['failed', 'cancelled'].includes(x.delivery.status) ? 1 : 0;
  process.exitCode = code; // 출력을 다 쓴 뒤 끝나게 exit를 부르지 않는다(파이프 출력)
  if (flags.json) return say(JSON.stringify(x ?? { error: r.error }, null, 2));
  if (r.error) failWith(cmd === 'prompt' ? 'no.send' : cmd === 'wait' ? 'no.wait' : 'no.read', r.error);
  if (cmd === 'read') return printRead(x);
  if (cmd === 'prompt') printDelivery(x);
  if (cmd === 'prompt') printPromptExtra(x); // P440: 바꿈·ttl·앞서 보낸 대기 글
  if (cmd === 'prompt' && x.keep) say(x.keep.cleared ? T('keepCleared', { name: x.name }) : T('keepSkip.' + x.keep.skip, { name: x.name, prev: x.keep.prev || '' })); // lean-workers: /clear
  if (cmd === 'prompt' && x.compact) say(T('keepCompact', { name: x.name, k: Math.round(x.compact / 1000) }));
  if (cmd === 'prompt' && x.unit && x.unit.lane) say(laneSaid(x.unit.lane)); // P500
  if (cmd === 'prompt' && x.unit) say(x.unit.kind === 'followup' ? T('followup', { name: x.name, id: x.unit.id }) : T('unitGiven', { id: x.unit.id, name: x.name })); // P180
  if (cmd === 'prompt' && x.docLine) say(x.docLine); // lead-canon B1: 위임 순간 정본 한 줄
  if (cmd === 'prompt' && x.reply && !x.reply.steer) say(T('replyQueued', { name: x.name, why: x.reply.why || '-' })); // reply-steer: 스티어링을 받지 못하는 세션
  if (turn) printTurn(x, turn);
  else if (cmd === 'prompt' && x.reply && x.reply.steer) say(T(x.delivery && x.delivery.how === 'typed' && ['confirmed', 'sent', 'sending'].includes(x.delivery.status) ? 'replyTyped' : 'replySteer', { name: x.name, read: x.next.read })); // reply-steer: 받는 쪽이 이번 턴에 물었다(답장은 지금 턴에)
  else if (cmd === 'prompt' && flags.now) say(T('nowSent', { flag: flags.steer ? 'steer' : 'now', read: x.next.read })); // P143: 밀어 넣기는 기다리지 않는다(한 길로)
  else if (cmd === 'prompt' && x.unit) say(T('handOffRead', { handOff: handOff(), read: x.next.read })); // P181: 맡기고 턴을 끝낸다
  else if (cmd === 'prompt') say(T('waitRead', { wait: x.next.wait, read: x.next.read }));
}
// 기다린 결과의 종료 코드: 기다리는 시간이 끝남 3, 글이 들어가지 않음·받는 세션이 끝남 1
function turnExit(status) { return status === 'timeout' ? 3 : ['failed', 'closed', 'exited', 'aborted'].includes(status) ? 1 : 0; }
// P215: 아직 넣지 못한 까닭(받는 쪽 상태). P139: draft는 입력 칸을 아직 비우지 못했을 때(또는 일하는 중에 바로 넣기를 못 할 때)뿐이다. P180: unit_wait
const REASONS = ['working', 'waiting', 'trust_wait', 'user_typing', 'draft', 'sleeping', 'unit_wait', 'starting'];
const reasonText = (reason, n, why = null) => (reason === 'draft' && why === 'inexact' ? T('reason.draftInexact', { n }) : REASONS.includes(reason) ? T('reason.' + reason, { n }) : T('reason.other', { reason })); // P427: 판이 정확히 모르는 쓰던 글(OmO)은 비키지 않고 기다린다
// P128: 받는 쪽 입력 칸에 사람이 쓰다 만 글이 있어 잠시 비키고 보냈다(되돌리기 결과는 전달 기록의 까닭)
const DRAFTS = ['draft_moved', 'draft_restored', 'draft_partial', 'draft_stashed', 'draft_held']; // P139: draft_partial
const draftNote = (reason) => (DRAFTS.includes(reason) ? T('draft.' + reason) : '');
// P417: --steer로 일하는 세션에 바로 넣은 곳(종류마다). OmO는 받은 스티어링을 지금 도는 도구 호출이 끝난 뒤 다음 모델 호출 전에 읽는다(긴 동기 도구 호출이면 그만큼 늦다)
const typedInto = (kind) => T('typed.' + (['claude', 'codex', 'omo'].includes(kind) ? kind : 'claude'));
// P126: 받는 쪽 입력 칸에 다른 글이 남아 보낸 글이 제출되지 않았다(판은 사람의 글일 수 있어 지우지 않는다)
const boxOther = (n, next, id) => T('boxOther', { n, id, read: next.read });
// P440: --replace로 바꿨다, --ttl, 같은 받는 쪽에 앞서 보내 아직 대기열인 내 글(저절로 바꾸지 않는다: --replace·atrium cancel)
function printPromptExtra(x) {
  if (x.replaced) say(T('replacedD', { id: x.deliveryId, name: x.name }));
  if (x.busyMs >= 60000) say(T('steerBusy', { name: x.name, mins: Math.round(x.busyMs / 60000) })); // P440: OmO 스티어링
  if (x.expiresAt) say(T('ttlSet', { at: new Date(x.expiresAt).toTimeString().slice(0, 5) }));
  const e = (x.earlier || []).filter((y) => y.deliveryId !== x.deliveryId);
  if (e.length) { say(T('earlierHead', { n: e.length, name: x.name })); for (const y of e.slice(0, 5)) say(T('earlierLine', { id: y.deliveryId, mins: Math.max(0, Math.round((y.ageMs || 0) / 60000)), reason: y.reason || '-', text: y.text || '', head: !!y.head })); say(T('earlierHow', { name: x.name })); }
}
function printDelivery(x) {
  const d = x.delivery || {};
  const id = T('deliveryId', { id: x.deliveryId });
  if (x.woke) say(T('wokeSleep', { name: x.name }));
  if (d.how === 'typed' && ['confirmed', 'sent', 'sending'].includes(d.status)) say(T('typed', { name: x.name, into: typedInto(x.kind), conf: d.status === 'confirmed', id, note: draftNote(d.reason) })); // P143: --now. P417: 받는 쪽 종류로 적는다
  else if (d.status === 'confirmed' && d.reason === 'wait_reply') say(T('waitReplyIn', { name: x.name, id })); // P441: 받는 쪽의 --wait 답으로 들어갔다
  else if (d.status === 'confirmed') say(T('confirmed', { name: x.name, id, note: draftNote(d.reason) }));
  else if (d.status === 'sent' || d.status === 'sending') say(T('sending', { name: x.name, id }));
  else if (d.status === 'queued') say(T('queued', { reason: reasonText(d.reason, x.name, d.draftWhy), id, nowFail: !!flags.now && d.how === 'queue' && d.reason === 'working', shell: d.steerWhy === 'shell_command', flag: flags.steer ? 'steer' : 'now' })); // P445: shell
  else if (d.status === 'unconfirmed' && d.reason === 'input_box_other') fail(boxOther(x.name, x.next, id));
  else if (d.status === 'unconfirmed') say(T('unconfirmedD', { name: x.name, id, read: x.next.read }));
  else if (d.status === 'failed' || d.status === 'cancelled') fail(T('failedD', { name: x.name, st: `${d.status}${d.reason ? `: ${d.reason}` : ''}`, id }));
}
function printAnswer(x, a, label = T('lastAnswer')) {
  if (!a || !a.text) return say(T('noAnswer', { label, read: x.next.read }));
  say(T('answerHead', { name: x.name, label, hook: a.source === 'hook', clipped: !!a.clipped }));
  say(a.text.replace(/\s+$/, ''));
  say('---');
}
function printTurn(x, t) {
  const n = x.name;
  // P441: 기다리는 동안 기다린 세션이 너에게 보낸 글(대기열 대신 이 기다림의 답으로 받았다)
  for (const m of t.also || []) { say(T('alsoHead', { from: m.from || n, id: m.deliveryId })); say(String(m.text || '').replace(/\s+$/, '')); say('---'); }
  if (t.status === 'message') return say(T('tMessage', { n, wait: t.next.wait }));
  // P180: done 값. 기다림이 받았으면 그것이 보고다. 이미 전한 값이면 그렇다고 적는다
  if (t.unit && t.unit.result) {
    if (t.unit.alreadyDelivered) say(T('turnAlready', { n, id: t.unit.id, result: t.unit.result }));
    else { say(T('turnClosed', { n, id: t.unit.id, result: t.unit.result, s: secs(t.ms) })); say(T('turnReport', { n })); say(String(t.unit.text || '').replace(/\s+$/, '')); for (const l of [...(t.unit.records || []), ...(t.unit.canon || [])]) say(l); say('---'); } // P334: 기록 줄
    if (t.status === 'done' && !t.unit.alreadyDelivered) return;
  }
  switch (t.status) {
    case 'done': say(T('tDone', { n, s: secs(t.ms) })); printAnswer(x, t.answer); break;
    case 'error': say(T('tError', { n, err: t.error ? `${t.error.type}: ${t.error.message || ''}` : '' })); printAnswer(x, t.answer); break;
    case 'idle': say(T('tIdle', { n, state: t.state })); printAnswer(x, t.answer); break;
    case 'sleeping': say(T('tSleeping', { n })); printAnswer(x, t.answer); break;
    case 'waiting':
      if (t.ask && t.ask.answer) { // P384: 질문 창은 부모(너)가 답한다
        say(T('tAsk', { n }));
        for (const [i, q] of (t.ask.questions || []).entries()) { say(`${T('tQ', { i: i + 1, multi: t.ask.questions.length > 1 })}${q.question}`); (q.options || []).forEach((o, k) => say(`  ${k + 1}. ${o}`)); }
        say(T('tAnswerHow', { cmd: t.ask.answer })); break;
      }
      say(T('tWaiting', { n, summary: t.ask && t.ask.summary, wait: t.next.wait })); break;
    case 'timeout': say(T('tTimeout', { n, s: secs(t.ms), state: t.state, wait: t.next.wait })); break;
    case 'unconfirmed':
      if (t.delivery && t.delivery.reason === 'input_box_other') fail(boxOther(n, t.next, t.delivery.deliveryId ? T('deliveryId', { id: t.delivery.deliveryId }) : ''));
      say(T('tUnconfirmed', { n, read: t.next.read })); printAnswer(x, t.answer); break;
    case 'failed': fail(T('tFailed', { n, st: t.delivery ? `${t.delivery.status}${t.delivery.reason ? `: ${t.delivery.reason}` : ''}` : '' })); break;
    default: fail(T('tOther', { n, status: t.status, state: t.state }));
  }
}
function printRead(x) {
  if (x.text != null) { say(T('readHead', { name: x.name, kind: x.kind, state: x.state, lines: x.lines })); say(x.text); return; }
  say(T('readNone', { name: x.name, kind: x.kind, state: x.state, why: x.why }));
  printAnswer(x, x.answer);
}
// P304: atrium plan(리포별 목표·마일스톤). 인자는 따로 푼다(--done·--rm 같은 낱말이 다른 동사와 뜻이 다르다)
async function planVerb() {
  let req;
  try { req = parsePlanArgs(argv.slice(argv.indexOf('plan') + 1), LANG); } catch (e) { if (e.usage) fail(e.message, 2); throw e; }
  if (req.action === 'help') return say(PLAN_HELPS[LANG]);
  const body = { action: req.action, ...(req.plan !== undefined ? { plan: req.plan } : {}) };
  if (req.action === 'show' || req.action === 'list') body.all = req.all;
  if (req.action === 'new') body.name = req.name;
  if (req.action === 'owner') body.owner = req.owner;
  if (req.action === 'status') body.status = req.status;
  if (req.action === 'drive') body.on = req.on; // P501
  if (req.action === 'op') body.ops = req.ops.map((o) => (o.evidence ? { ...o, evidence: o.evidence.map((e) => ({ ref: e, abs: path.resolve(e) })) } : o)); // P503: 근거는 글 그대로와 이 폴더 기준 절대 경로(판이 일 ID인지 파일인지 가린다)
  if (req.action === 'export') body.format = req.format;
  if (req.action === 'log') body.lines = req.lines;
  if (req.action === 'import') {
    let text;
    try { text = req.file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(path.resolve(req.file), 'utf8'); } catch (e) { fail(T('importRead', { file: req.file, err: e.code || e.message }), 2); }
    Object.assign(body, { doc: text, replace: req.replace, dry: req.dry, ...(req.new !== undefined ? { new: req.new } : {}), ...(req.ifRev != null && !Number.isNaN(req.ifRev) ? { ifRev: req.ifRev } : {}) });
  }
  const r = await call('plan', body, 30000);
  checkBoard(r);
  if (req.json && !(req.action === 'export' && r.result)) { say(JSON.stringify(r.result ?? { error: r.error }, null, 2)); if (r.error) process.exit(1); return; } // export --json은 문서 그대로(import와 같은 꼴)
  if (r.error) {
    const e = r.error;
    if (e.problems && e.problems.length) { process.stderr.write(`atrium plan: ${e.message}\n`); for (const p of e.problems) process.stderr.write(`  - ${p}\n`); process.exit(1); }
    process.stderr.write(`atrium plan: ${e.message} (${e.code})\n`); process.exit(1);
  }
  const x = r.result;
  if (req.action === 'show') return showLines(x, LANG).forEach((l) => say(l));
  if (req.action === 'list') return listLines(x, LANG).forEach((l) => say(l));
  if (req.action === 'export') return say(x.format === 'md' ? x.text.replace(/\n$/, '') : JSON.stringify(x.doc, null, 2));
  if (req.action === 'log') return logLines(x, Date.now(), LANG).forEach((l) => say(l));
  if (req.action === 'import') return importLines(x, LANG).forEach((l) => say(l));
  return writeLines(x, req, LANG).forEach((l) => say(l));
}

// P81: atrium me. 보통 20줄 안. 하위 세션이 많으면 10개까지 보이고 나머지는 atrium children으로
function ago(at, now) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? T('ago.s', { n: s }) : s < 3600 ? T('ago.m', { n: Math.round(s / 60) }) : s < 86400 ? T('ago.h', { n: Math.round(s / 3600) }) : T('ago.d', { n: Math.round(s / 86400) });
}
const machineList = (list) => list.map((m) => `${m.name}(${T('machineState.' + m.state)})`).join(', '); // P453: 원격 기계와 상태 낱말
const kindOf = (c) => (c && c.kind ? `${c.kind}, ` : ''); // P263: 상대의 종류(옛 연결 알림이 주던 것)
function printMe(x) {
  // P434: 마지막 지시의 상태(대기열·넣음·확인 못 함 등)와 앞부분만 보이는지를 붙인다. 전문은 --json의 full
  const lastNote = (l) => {
    const k = l.status === 'queued' || l.status === 'sending' ? 'queued' : l.status === 'sent' ? 'sent' : l.status === 'unconfirmed' ? 'unconfirmed' : l.status === 'failed' ? 'failed' : l.status === 'cancelled' ? 'cancelled' : l.cut ? 'cut' : null;
    return k ? T('meLastNote.' + k) : '';
  };
  const last = (l) => (l ? T('meLast', { ago: ago(l.at, x.at), text: l.text }) + lastNote(l) : '');
  const m = x.me;
  // P116: 이름은 보드의 세션 이름(atrium prompt|wait|read가 받는다). 에이전트 주소·패널은 보이지 않는다(--json에는 남는다)
  const me2 = (c) => `${c.model ? T('meModel', { v: c.model }) : ''}${c.effort ? T('meEffort', { v: c.effort }) : ''}`; // P299
  say(T('meMe', { name: m.name, kind: m.kind, me2: me2(m), ws: m.workspace || '-', wt: m.worktree, branch: m.branch }));
  if (x.permissions && x.permissions.allowed) { // P296: 자체 오케스트레이션 세션(하위면 허용 동사가 줄어든다)
    const pv = x.permissions;
    if (pv.scope === 'remote') say(T('mePermRemote', { machine: pv.machine || '?', allowed: pv.allowed.filter((v) => v !== 'help').map((v) => `atrium ${v}`).join(', ') })); // P449: 원격 기계 세션
    else say(T('mePerm', { sub: pv.scope === 'sub', parent: pv.parent || '?', allowed: pv.allowed.map((v) => `atrium ${v}`).join(', '), fallback: pv.reportFallback === 'last_answer' }));
  }
  const p = x.parent;
  const src = (s) => (s === 'user' || s === 'agent' ? T('src.' + s) : '');
  const rolePart = (q) => (q.role ? T('meRolePart', { name: q.name, role: roleName(q.role), order: q.order }) : '');
  // P156: 상위(너를 하위로 둔 세션)·동료·하위·독립. 끝나면 상위에게 보고, 동료와는 공유
  if (!p) say(T('meNoParent'));
  else if (p.closed) say(T('meParentClosed', { name: p.name, kind: p.kind, rolePart: rolePart(p) }));
  else say(T('meParent', { name: p.name, kind: kindOf(p), state: p.state, rolePart: rolePart(p), src: src(p.source), head: !!p.head, last: last(p.last) }));
  if (m.parentFolder && m.parentFolder.text) say(m.parentFolder.text); // P454: 원격 세션의 부모 폴더(판이 부른 세션의 언어로 만든 줄)
  const peers = x.peers || [], indep = x.independent || [];
  if (peers.length) { say(T('mePeers', { n: peers.length, rule: peerRule() })); for (const c of peers.slice(0, 10)) say(`  @${c.name} · ${kindOf(c)}${c.state}${c.spawnedBy ? T('spawnedBy') : c.spawned ? T('spawned') : ''}${src(c.source)}${last(c.last)}`); }
  if (!x.children.length) say(T('meNoKids'));
  else {
    say(T('meKidsHead', { n: x.children.length }));
    for (const c of x.children.slice(0, 10)) say(`  @${c.name} ${c.role ? roleName(c.role) : '-'}${c.order ? ` ${c.order}` : ''} · ${kindOf(c)}${c.state}${c.state === 'sleeping' ? T('meKidSleep') : ''}${c.worktree ? T('meWorktree', { wt: c.worktree }) : ''}${last(c.last)}${me2(c)}`);
    if (x.children.length > 10) say(T('meKidsMore', { n: x.children.length - 10 }));
  }
  if (indep.length) say(T('meIndep', { list: indep.slice(0, 10).map((c) => `@${c.name} ${kindOf(c)}${c.state}${c.spawnedBy ? T('indepBy') : c.spawned ? T('indepMine') : ''}`).join(', ') }));
  if (x.roles.length) {
    say(T('meRolesHead')); // P263
    for (const r of x.roles.slice(0, 8)) say(`  ${r.dir === 'out' ? T('meRoleOut', { role: roleName(r.role), name: r.name }) : T('meRoleIn', { role: roleName(r.role), name: r.name })} (${kindOf(r)}${r.state})${last(r.last)}`);
  }
  for (const l of planMeLines(x.plans, LANG)) say(l); // P304: 내가 관리하는 레인
  if (x.news) say(T('meNews', { list: x.news.by.map((c) => T('meNewsItem', { name: c.name, n: c.n })).join(', ') })); // P204: 읽지 않은 것이 있을 때만
  if (x.machines) say(x.machines.length ? T('meMachines', { list: machineList(x.machines) }) : T('meMachinesNone')); // P453: 원격 기계(스위치가 켜졌을 때만)
  say(T('meHand', { read: x.commands.read })); // P181
  say(T('meTrust'));
}
// P156: atrium relate
function printRelate(x) {
  const e = x.effective || {};
  const now = e.relation === 'sub' ? (e.up === x.a ? T('relSubDown', { b: x.b }) : T('relSubUp', { b: x.b })) : e.relation === 'peer' ? T('relPeer', { b: x.b }) : T('relNone', { b: x.b });
  const before = x.before ? T('relBefore', { rel: relWord(x.before.relation), src: T('rsrc.' + (x.before.source === 'auto' ? 'auto' : x.before.source === 'user' ? 'user' : 'agent')) }) : T('relNoneBefore');
  say(T('relChanged', { before, after: relWord(x.relation), now, auto: x.relation === 'auto' }));
  say(T('relTold', { b: x.b }));
}
// P41: atrium models
function printModels(x) {
  const by = (src) => x.entries.filter((e) => e.source === src);
  say(T('mHead', { name: x.parent.name, model: x.parent.model, gw: x.parent.gateway }));
  say('');
  say(T('mLaunchers'));
  for (const e of by('launcher')) say(`  ${e.text}\n    ${e.command}`);
  say('');
  say(T('mHarness'));
  for (const e of by('harness')) say(`  ${e.text}\n    ${e.command}`);
  for (const f of x.freeModels || []) { // P299: 모델 목록을 판이 모르는 하네스(Hermes)
    if (f.kind === 'omo') { say(T('mOmo', { label: f.label, efforts: f.efforts.join(', ') }) + `\n    ${f.command}`); continue; } // P329
    say(T('mFree', { label: f.label, efforts: f.efforts.join(', ') }) + `\n    ${f.command}`);
  }
  if (x.contracts && x.contracts.length) { // P330: 하네스 계약(보드가 --model·--effort를 그 하네스에 넘기는 길. 받지 않는 값은 빼고 응답에 한 줄)
    say('');
    say(T('mContracts'));
    for (const c of x.contracts) say(`  ${c.text}`);
  }
  if (x.machines && x.machines.length) { say(''); say(T('mMachines', { list: machineList(x.machines) })); } // P453
  say('');
  say(T('mTail'));
}
main().catch((e) => fail(e.message));
