// 화면 요약(ARCH 5절): pane.read 글자에서 마지막 줄, 권한 요청 선택지, 신뢰 대화상자를 읽는다.
// 상태는 화면 글자로 정하지 않는다(2.2). 여기 결과는 상세와 확인에만 쓴다.

import { rewindOpen, agyRewindOpen } from './rewind-screen.mjs';
export function tailLines(text, n = 12) {
  return String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-n);
}

// 신뢰 대화상자(E10 2.2). Claude Code 2.1.358은 글과 차례가 바뀌었다: 제목 "Trust this folder?"·"Trust this repository?"(워크트리에서 열었거나 설정을 커밋한 저장소, 집 폴더면 "… and your home folder?"),
//   고르는 줄은 "No, exit"(처음 골라져 있다)와 "Yes, I trust this folder|repository…". 대화에 인용된 글과 헷갈리지 않게 화면 끝의 고르는 줄로 알아본다
const TRUST_YES = /^\s*(?:❯\s*)?(?:\d+[.)]\s*)?Yes, I trust this (?:folder|repository)\b/, TRUST_NO = /^\s*(?:❯\s*)?(?:\d+[.)]\s*)?No, /;
export function isTrustDialog(text) {
  if (/Quick safety check/i.test(text) && /trust this folder/i.test(text)) return true;
  if (!/^\s*Trust this (?:folder|repository)\b/m.test(String(text || ''))) return false;
  const end = tailLines(text, 8);
  return end.some((l) => TRUST_YES.test(l)) && end.some((l) => TRUST_NO.test(l));
}
// P192: AGY(1.5.9)의 작업 공간 신뢰 질문("Do you trust the contents of this project?" 아래 "Yes, I trust this folder" / "No, exit"). 7501은 blocked(kind permission, "Trust this folder?")
export function isAgyTrustDialog(text) { return /Do you trust the contents of this project\?/i.test(text) && /Yes, I trust this folder/i.test(text); }
// P208: Codex(0.167)가 처음 쓰는 폴더(git 저장소)에서 묻는 신뢰 질문. "Folder access" 아래 "Trust this folder? Codex can read, edit, and run files here…",
//   선택지 "1. Trust and continue" / "2. Back to …". Codex는 이때 터미널 상태를 말하지 않는다(hc status 없음)
export function isCodexTrustDialog(text) { const t = String(text || ''); return /Trust this folder\?/i.test(t) && /Trust and continue/i.test(t); }
export const trustDialogOf = (kind, text) => (kind === 'agy' ? isAgyTrustDialog(text) : kind === 'codex' ? isCodexTrustDialog(text) : (kind || 'claude') === 'claude' ? isTrustDialog(text) : false);
// P208: 판이 화면으로 신뢰 질문을 보는 종류(hc 어댑터의 지켜보기, backend checkBlocked, state.mjs trust_wait)
export const TRUST_SCREEN_KINDS = new Set(['claude', 'agy', 'codex']);
// P270: dsh-TUI가 입력을 잡는 창. 첫 실행 안내(완료해야 ~/.dsh-tui/onboarding.json에 남아 그 전에는 띄울 때마다 뜬다)와 사용 이정표의 별 요청 창.
// 판이 글·Enter를 넣으면 그 창이 받는다(구독 로그인 창 열기, GitHub 별 달기). 판은 이 동안 막힘으로 두고(답은 터미널에서) 글을 넣지 않는다 → 'guide' | 'star' | null
export function dshGateOf(text) {
  const t = String(text || '');
  if (/(Welcome to dsh-TUI|欢迎使用 dsh-TUI)/.test(t) && /(Step \d+ of \d+|第 \d+ \/ \d+ 步)/.test(t)) return 'guide';
  if (/(Feed a Star|投喂一颗 Star)/.test(t) && /(hours together|launches together|已经陪你)/.test(t)) return 'star';
  return null;
}

// P298: Hermes TUI(hermes --tui, Ink) 화면. Hermes는 OSC 7501을 내지 않아 판이 화면 맨 아래 상태 줄로 상태를 안다(P297 실측, 문구는 영어 고정).
//   쉼: " ─ ready │ <모델> │ …", 일함: " ─ <얼굴> <동사>… · <N>s │ <모델> │ …"(예: "(¬_¬) reasoning…  · 1s", 시간은 "1m 5s"꼴도).
//   막힘(사람이 답할 창): 승인 창("⚠ approval required", Allow once / Allow this session / Always allow / Deny), 질문(clarify) 힌트
//   "↑/↓ select … Esc/Ctrl+C cancel", 확인 창 "Y/N quick". 상태 줄 아래가 입력 칸("❯ 글", 꺾인 줄은 들여 쓴 다음 줄, 빈 칸은 흐린 안내 "Try …")
const HERMES_STATUS_LINE = /^\s*─\s+(.*?)\s+│/;
const HERMES_WORKING = /…\s*·\s*(?:\d+h\s*)?(?:\d+m\s*)?\d+s$/;
const HERMES_BLOCKED = [/⚠\s*approval required/i, /Allow once[\s\S]*Deny|Deny[\s\S]*Allow once/, /↑\/↓ select[\s\S]*Esc\/Ctrl\+C cancel/, /\bY\/N quick\b/];
const hermesLines = (text) => String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
// 화면 아래쪽 빈 뷰포트 줄을 건너뛴 마지막 비어 있지 않은 줄 번호(없으면 -1)
function lastNonEmpty(lines) {
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  return end;
}
// 맨 아래 상태 줄의 자리(없으면 -1). 아래쪽 빈 줄을 떼고 40줄 안에서만 찾는다
function hermesStatusAt(lines) {
  const end = lastNonEmpty(lines);
  if (end < 0) return -1;
  for (let i = end; i >= Math.max(0, end - 39); i--) if (HERMES_STATUS_LINE.test(lines[i])) return i;
  return -1;
}
// 화면 → 'blocked' | 'working' | 'idle' | null(Hermes 화면이 아니거나 아직 그려지지 않음).
// P309: Hermes TUI(Ink) 모양이 아니면 OMH Native(omh) 모양으로 읽는다(omhStateOf)
export function hermesStateOf(text) {
  const ink = hermesInkStateOf(text);
  return ink != null ? ink : omhStateOf(text);
}
function hermesInkStateOf(text) {
  const lines = hermesLines(text);
  const at = hermesStatusAt(lines);
  const end = at < 0 ? lastNonEmpty(lines) + 1 : at;
  const tail = lines.slice(Math.max(0, end - 18), at < 0 ? end : at + 4).join('\n'); // 창은 상태 줄 바로 위·아래에 뜬다(상태 줄이 없어도 아래 빈 줄에 가리지 않게)
  if (HERMES_BLOCKED.some((re) => re.test(tail))) return 'blocked';
  if (at < 0) return null;
  const head = HERMES_STATUS_LINE.exec(lines[at])[1].trim();
  if (/^ready$/i.test(head)) return 'idle';
  if (HERMES_WORKING.test(head)) return 'working';
  return null;
}
const HERMES_HINT = /^(?:Try "[^"]*"(?: for commands)?|Ask me anything(?:…|\.\.\.)?)$/; // P299: 안내 글(ui-tui i18n composer.placeholders, 실행마다 하나)에 "Ask me anything…"도 있다
// 입력 칸 → { found, text, above, rows }. 상태 줄 아래의 "❯ " 줄(대화의 사용자 줄도 "❯ "라 상태 줄 아래만 본다)
export function hermesInputBox(text) {
  const lines = hermesLines(text);
  const at = hermesStatusAt(lines);
  if (at < 0) return omhInputBox(text); // P309: OMH Native 입력 칸
  let start = -1;
  for (let i = at + 1; i < lines.length; i++) if (/^\s*❯(\s|$)/.test(lines[i])) { start = i; break; }
  if (start < 0) return { found: false, text: '', above: lines };
  const body = [lines[start].replace(/^\s*❯\s?/, '')];
  for (let i = start + 1; i < lines.length && lines[i].trim(); i++) body.push(lines[i].trim());
  const t = body.join(' ').replace(/\s+/g, ' ').trim();
  return { found: true, text: HERMES_HINT.test(t) ? '' : t, above: lines.slice(0, at), rows: body.length };
}
// P299: /reasoning <값>을 넣은 뒤 Hermes가 보인 확인 줄(" ·  reasoning: high")이 있는가
export function hermesReasoningShown(text, level) {
  const want = String(level || '').trim().toLowerCase();
  if (!want) return false;
  if (hermesLines(text).some((l) => { const m = /^\s*[·•]?\s*reasoning:\s*([a-z]+)\s*$/i.exec(l); return !!m && m[1].toLowerCase() === want; })) return true;
  // P309: OMH Native는 /reasoning <값>을 그 세션의 노력 수준으로 받고(/effort와 같다) 맨 아래 정보 줄 끝에 "· effort <값>"으로 보인다
  const o = omhLayout(text);
  if (!o) return false;
  const m = /·\s*effort\s+([a-z]+)\s*$/i.exec(o.lines[o.info]);
  return !!m && m[1].toLowerCase() === want;
}

// P309: OMH Native(omh: Hermes + OMH 플러그인을 감싼 OMH 자기 TUI, v5.0.0에서 본 모양. 소스 omh/tui의 문구는 영어 고정).
//   맨 아래 정보 줄 "  [⚚ OMH Native v5.0.0]  …  <모델> · effort <값>"(좁으면 "[⚚ OMH Native]", "[⚚ OMH]", "⚚"), 그 위가 입력 칸
//   (가로줄 ─ 둘 사이 "❯ 글", 빈 칸은 흐린 안내 "Ask Hermes anything"), 그 위 꼬리 줄이 일하는 줄 "<빛> <동사>… (12s · ↓1.2k tokens · esc to interrupt)"
//   (끊는 중이면 "interrupting…"). 턴 사이의 기다림 줄 "Waiting… (…)"·"Running <실행>…"·"Watching for …"(하위 에이전트·배경 명령)은 쉼이다(안 일은 바쁨 읽개가 본다).
//   사람이 답할 창: 승인(정보 줄 "↑↓ pick · enter confirms · esc denies and stops"), 질문(… esc cancels, "Enter to select · … · Esc to cancel"),
//   값(esc declines), 꼬리 줄 "? waiting for your approval|answer"·"? waiting on you"
const OMH_INFO = /^\s*(?:\[⚚ OMH(?: Native)?(?: v[\w.+-]+)?\]|⚚)(?:\s|$)/;
const OMH_RULE = /^\s*─{8,}\s*$/;
const OMH_WORK_ROW = /^\s*[✻✽✶✳✢·]\ufe0e?\s+(\S.*?)…/;
const OMH_INTERRUPT = /esc (?:esc )?to interrupt|interrupting…/;
const OMH_WAIT_VERB = /^(?:Waiting\b|Watching for\b|Running\s)/;
const OMH_BLOCKED = [/\besc denies\b/i, /\besc (?:cancels|declines)\b/i, /\bEnter to (?:select|send|tick|skip)\b.*\bEsc to cancel\b/, /^\s*\?\s+waiting (?:for your (?:approval|answer)|on you)\b/];
const OMH_HINT = /^Ask Hermes anything$/;
// 화면의 OMH 뼈대 → { lines, info(정보 줄), top(입력 칸 위 가로줄, 없으면 -1), bottom(아래 가로줄, 없으면 -1) } | null(OMH 화면이 아님)
function omhLayout(text) {
  const lines = hermesLines(text);
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  let info = -1;
  for (let i = end; i >= Math.max(0, end - 2); i--) if (OMH_INFO.test(lines[i])) { info = i; break; } // 정보 줄은 맨 아래(질문 창의 키 줄이 그 아래 한 줄 더 있을 수 있다)
  if (info < 0) return null;
  let bottom = -1, top = -1;
  for (let i = info - 1; i >= Math.max(0, info - 3); i--) if (OMH_RULE.test(lines[i])) { bottom = i; break; }
  if (bottom < 0) return null; // 정보 줄 바로 위는 입력 칸의 가로줄이다(끝난 뒤 남은 머리글 "⚚ OH-MY-HERMES …"는 아니다)
  if (bottom > 0) for (let i = bottom - 1; i >= Math.max(0, bottom - 30); i--) if (OMH_RULE.test(lines[i])) { top = i; break; }
  return { lines, info, top, bottom };
}
// OMH Native 화면인가(맨 아래 정보 줄)
export const isOmhScreen = (text) => !!omhLayout(text);
// 화면 → 'blocked' | 'working' | 'idle' | null(OMH 화면이 아님)
export function omhStateOf(text) {
  const o = omhLayout(text);
  if (!o) return null;
  const tail = o.lines.slice(Math.max(0, o.info - 30), o.info + 1);
  if (tail.some((l) => OMH_BLOCKED.some((re) => re.test(l)))) return 'blocked';
  const from = o.top >= 0 ? o.top : o.bottom >= 0 ? o.bottom : o.info;
  for (let i = from - 1; i >= Math.max(0, from - 4); i--) {
    const l = o.lines[i];
    if (!l.trim()) continue;
    const m = OMH_WORK_ROW.exec(l);
    if (!m) continue;
    if (OMH_INTERRUPT.test(l)) return 'working';
    return OMH_WAIT_VERB.test(m[1]) ? 'idle' : 'working';
  }
  return 'idle';
}
// 입력 칸 → { found, text, above, rows }(hermesInputBox와 같은 모양). 두 가로줄 사이의 "❯ " 줄부터
export function omhInputBox(text) {
  const o = omhLayout(text);
  if (!o || o.top < 0 || o.bottom < 0) return { found: false, text: '', above: hermesLines(text) };
  const rows = o.lines.slice(o.top + 1, o.bottom);
  const start = rows.findIndex((l) => /^\s*❯(\s|$)/.test(l));
  if (start < 0) return { found: false, text: '', above: o.lines.slice(0, o.top) };
  const body = [rows[start].replace(/^\s*❯\s?/, ''), ...rows.slice(start + 1).map((l) => l.trim())].filter((l, i) => i === 0 || l);
  const t = body.join(' ').replace(/\s+/g, ' ').trim();
  return { found: true, text: OMH_HINT.test(t) ? '' : t, above: o.lines.slice(0, o.top), rows: body.length };
}
// 붙여 넣은 글이 입력 칸에 다 들어갔는가(adapter.pastePrompt의 state) → { box, done }. 글 끝(빈칸 빼고 24자)이 입력 칸 끝과 같으면 다 들어갔다
export function hermesPasteState(screenText, text) {
  const box = hermesInputBox(screenText);
  if (!box.found || !box.text) return { box: '', done: false };
  const bare = (s) => String(s).replace(/\s+/g, '');
  const tail = bare(String(text || '').replace(/\r\n?/g, '\n')).slice(-24);
  return { box: box.text, done: !!tail && bare(box.text).endsWith(tail) };
}

// P71: 워크트리 나가기 질문. `claude -w`로 띄운 세션이 끝날 때 Claude Code가 묻는다(제목 "Exiting worktree session").
// "You have 13 commits on worktree-x. The branch will be deleted if you remove the worktree." 아래에 "1. Keep worktree", "2. Remove worktree"
// (tmux가 있으면 "Keep worktree and tmux session" 등)가 있다. 선택지 설명(Stays at <경로>)은 같은 줄 뒤나 다음 줄이라 번호 줄의 이름만 읽는다.
// 패널이 낮으면 Claude Code는 고른 선택지 하나만 보인다(P71에서 본 2.1.319: "❯ 1. Keep worktree    Stays at …"만 있고 2번은 화면 밖).
// 그때 보이지 않는 쪽은 Claude Code의 선택지 순서로 정한다: 남기기는 1번, 지우기는 2번(tmux가 있으면 3번). 그렇게 정한 것은 hidden: true다.
// → null | { commits(모르면 null), files(커밋 안 한 파일 수, 없으면 0), branch, keep: { n, label, hidden? }, remove: { n, label, hidden? }, choices }
export function parseWorktreeExit(text) {
  const s = String(text || '');
  if (!/Exiting worktree session/i.test(s)) return null;
  const choices = [];
  for (const raw of s.split('\n')) {
    const m = raw.match(/^[\s│|]*(❯\s*)?(\d)\.\s+((?:Keep|Remove) worktree[^│|]*?)\s*[│|]?\s*$/);
    if (m) choices.push({ n: Number(m[2]), label: m[3].trim().split(/\s{2,}/)[0] }); // 같은 줄에 설명(Stays at …)이 붙으면 떼어 낸다
  }
  if (!choices.length) return null;
  const tmux = choices.some((c) => /tmux/i.test(c.label));
  const keep = choices.find((c) => /^Keep worktree( and tmux session)?$/i.test(c.label)) || { n: 1, label: tmux ? 'Keep worktree and tmux session' : 'Keep worktree', hidden: true };
  const remove = choices.find((c) => /^Remove worktree/i.test(c.label)) || { n: tmux ? 3 : 2, label: tmux ? 'Remove worktree and tmux session' : 'Remove worktree', hidden: true };
  if (keep.n === remove.n) return null;
  const flat = s.replace(/[│|]/g, ' ').replace(/\s+/g, ' '); // 화면 폭에서 꺾인 문장을 잇는다
  const c = flat.match(/\b(\d+) commits?\b/i);
  const f = flat.match(/\b(\d+) uncommitted files?\b/i);
  const b = flat.match(/\bcommits? on (\S+?)\.?\s/i) || flat.match(/\bbranch (\S+?) (?:will be deleted|may hold)/i);
  return { commits: c ? Number(c[1]) : null, files: f ? Number(f[1]) : 0, branch: b ? b[1] : null, keep, remove, choices };
}

// 권한 요청 선택지(E9 2.1): "❯ 1. Yes", "  2. Yes, and …", "  3. No". 화면 아래쪽 마지막 번호 목록을 읽는다.
export function parseChoices(text) {
  const lines = String(text || '').split('\n');
  let block = [];
  let cur = [];
  for (const raw of lines) {
    const m = raw.match(/^\s*(❯\s*)?(\d+)\.\s+(.*\S)\s*$/);
    if (m) cur.push({ n: Number(m[2]), label: m[3], selected: !!m[1] });
    else if (cur.length && /^\s{3,}\S/.test(raw)) cur[cur.length - 1].label += ' ' + raw.trim(); // 화면 폭에서 줄바꿈된 선택지를 이어 붙인다(P2)
    else if (cur.length && raw.trim()) { block = cur; cur = []; }
  }
  if (cur.length) block = cur;
  // 1부터 이어지는 번호만 선택지로 본다
  return block.length && block[0].n === 1 && block.every((c, i) => c.n === i + 1) ? block : [];
}

// P232(H18): Claude Code 권한 대화상자를 화면에서 읽는다. 권한 질문을 여럿 차례로 물으면("1 of 2", "2 of 2") 둘째 질문에는 hook(PermissionRequest)이
//   다시 오지 않아 판이 그 질문을 "알 수 없는 대화상자"로 보았다. 화면에 Yes로 시작하는 1번 선택지와 No 선택지가 있고, 질문 줄("Do you want …?")이나
//   "n of m" 표시가 있으면 권한 질문이다. → null | { question, choices, step: { n, m } | null, tool, detail }
//   tool·detail: 질문 위의 머리 줄(예: "Bash command")과 그 아래 내용 줄(명령). 모르면 null
const PERM_HEADS = [/^(Bash|PowerShell) command$/i, /^(Edit|Create|Write|Read) file$/i, /^Fetch$/i, /^Web ?Search$/i, /^Tool use$/i, /^Notebook edit$/i];
export function parsePermissionDialog(text) {
  const s = String(text || '');
  const choices = parseChoices(s);
  if (choices.length < 2 || !/^Yes\b/i.test(choices[0].label) || !choices.some((c) => /^No\b/i.test(c.label))) return null;
  const question = parsePromptLine(s);
  const sm = s.match(/(?:^|[\s│|(])(\d{1,2}) of (\d{1,2})(?=$|[\s│|)])/m);
  const step = sm && Number(sm[1]) >= 1 && Number(sm[1]) <= Number(sm[2]) ? { n: Number(sm[1]), m: Number(sm[2]) } : null;
  if (!question && !step) return null;
  // 질문 줄(없으면 선택지) 위로 올라가며 머리 줄(2.1.328: " Bash command      2 of 3")을 찾는다. 실선(───)에서 멈춘다.
  //   머리와 질문 사이: 안내(Tip: …), 설명 한 줄, 점선(╌╌╌) 상자 안의 명령. 내용은 점선 상자 안(없으면 Tip 아닌 줄)
  const lines = s.split('\n').map((l) => l.replace(/[│|]/g, ' ').trim());
  let end = question ? lines.lastIndexOf(question) : -1;
  if (end < 0) end = lines.findIndex((l) => /^(❯\s*)?1\.\s+Yes\b/i.test(l));
  let tool = null; let head = -1;
  for (let i = end - 1; i >= 0 && i >= end - 30; i--) {
    const l = lines[i].replace(/\s+\d{1,2} of \d{1,2}$/, '').trim();
    if (/^[─━]{6,}$/.test(l)) break;
    if (PERM_HEADS.some((re) => re.test(l))) { tool = l; head = i; break; }
  }
  let detail = null;
  if (tool) {
    const mid = lines.slice(head + 1, end);
    const dash = mid.map((l, i) => (/^[╌┄-]{6,}$/.test(l) ? i : -1)).filter((i) => i >= 0);
    const box = dash.length >= 2 ? mid.slice(dash[0] + 1, dash[1]) : mid.filter((l) => !/^Tip:/i.test(l));
    detail = box.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
  }
  return { question, choices, step, tool, detail };
}

// 대화상자의 질문 줄("Do you want to create e9-a.txt?")
export function parsePromptLine(text) {
  const m = String(text || '').match(/^\s*(Do you want[^\n]*\?)\s*$/m);
  return m ? m[1].trim() : null;
}


// G2(P5): 일반 셸이 프롬프트에서 쉬는가, 명령을 돌리는가. Windows에서 터미널의 process_info는 셸 프로세스만 주고
// 셸 아래에서 도는 명령은 주지 않는다(P5에서 확인). 그래서 화면 마지막 줄이 프롬프트인지 보고, 마지막 프롬프트 줄의 명령 글을 읽는다.
// 프로세스 이름은 따로 프로세스 표(셸 PID의 자식)에서 얻는다. 이 결과는 셸의 표시에만 쓴다.
const PROMPTS = [/^PS [^>]*>\s?(.*)$/, /^[A-Za-z]:\\[^>]*>(.*)$/]; // PowerShell, cmd
export function shellPromptState(text) {
  const lines = String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return { atPrompt: false, command: null };
  const cmdOf = (l) => { for (const re of PROMPTS) { const m = l.match(re); if (m) return m[1].trim(); } return null; };
  const last = lines[lines.length - 1];
  const atPrompt = cmdOf(last) === '' || /[$#]$/.test(last); // 끝 줄이 빈 프롬프트(bash류는 $, #로 끝남)
  let command = null;
  for (let i = lines.length - (atPrompt ? 2 : 1); i >= 0; i--) { const c = cmdOf(lines[i]); if (c) { command = c; break; } }
  return { atPrompt, command };
}

// P79: Claude Code 입력 칸 읽기. 화면 아래쪽 가로줄(───) 둘 사이가 입력 칸이고 첫 줄은 "❯ "(옛 판은 "> ")로 시작한다.
// → { found, text(입력 칸 글, 앞 기호를 뗀 것), above(입력 칸 위의 줄들) }. 그런 가로줄 쌍이 없으면 found: false
// P289: 이름 붙은 세션(/rename)은 위 가로줄 오른쪽 끝에 이름을 끼워 그린다("────── 이름 ─"). 왼쪽·가운데에 붙는 꼴도 받는다:
//   가로줄 글자로 시작하고 끝나며(앞뒤 빈칸 무시) 가로줄 글자가 12개 이상이고 줄의 절반 이상인 줄. 끼운 글은 이름일 뿐 입력 칸 글이 아니다
const RULE_CH = /[─━]/g;
export function isRuleLine(line) {
  const s = String(line || '').trim();
  if (!/^[─━]/.test(s) || !/[─━]$/.test(s)) return false;
  const n = (s.match(RULE_CH) || []).length;
  return n >= 12 && n * 2 >= [...s].length;
}
const RULE = { test: isRuleLine };
// P90: 대기 메시지가 있을 때 빈 입력 칸의 안내 글(흐린 글이라 글자로는 구별되지 않는다). 빈 칸으로 본다
// P106: 빈 입력 칸의 흐린 추천 글(예: Try "fix lint errors")도 빈 칸으로 본다
const BOX_HINTS = [/^Press up to edit queued messages$/i, /^Try "[^"]*"$/];
export function claudeInputBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const rules = [];
  for (let i = 0; i < lines.length; i++) if (RULE.test(lines[i])) rules.push(i);
  for (let k = rules.length - 1; k > 0; k--) {
    const top = rules[k - 1], bottom = rules[k];
    const body = lines.slice(top + 1, bottom);
    if (!body.length || !/^\s*[❯>](\s|$)/.test(body[0])) continue;
    const t = body.map((l, i) => (i === 0 ? l.replace(/^\s*[❯>]\s?/, '') : l.trim())).join(' ').replace(/\s+/g, ' ').trim();
    return { found: true, text: BOX_HINTS.some((re) => re.test(t)) ? '' : t, above: lines.slice(0, top), rows: body.length }; // P128: rows(입력 칸 줄 수)
  }
  return { found: false, text: '', above: lines };
}
// P445: Claude Code 셸 모드 입력 칸("!" 뒤 글). 셸 모드에서는 입력 칸 첫 줄이 "❯" 대신 "!"로 시작해 claudeInputBox가 찾지 못한다(실측: "! sleep 15 && echo done").
//   → { found, text("!" 뒤 글, 꺾인 줄은 빈칸으로 이음) }. 순수 함수. 보낸 "!" 명령이 Enter 없이 입력 칸에 남았는지 볼 때만 쓴다(P445 Enter 한 번)
export function claudeBashBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const rules = [];
  for (let i = 0; i < lines.length; i++) if (RULE.test(lines[i])) rules.push(i);
  for (let k = rules.length - 1; k > 0; k--) {
    const body = lines.slice(rules[k - 1] + 1, rules[k]);
    if (!body.length || !/^\s*!(\s|$)/.test(body[0])) continue;
    return { found: true, text: body.map((l, i) => (i === 0 ? l.replace(/^\s*!\s?/, '') : l.trim())).join(' ').replace(/\s+/g, ' ').trim() };
  }
  return { found: false, text: '' };
}
// P442: Claude Code 화면에 고르기·설정 창이 떠 있는가 → 표지 이름 | null. 순수 함수. 입력 칸이 보이면 창이 아니다(null).
//   잰 표지(2.1.335)만 본다: 창 맨 아래 줄의 "Enter to save"·"Esc to cancel"(인자 없는 /model 고르기: "s to use this session only · Enter to save · Esc to cancel"),
//   "Esc to close"(/cost·/usage: "←/→ to switch · … · Esc to close"), 설정 창 탭 줄("Settings  Status   Config   Usage   Stats").
//   표지 없이 입력 칸만 못 읽은 화면은 창으로 보지 않는다(화면 읽기를 한 번 놓쳐 모든 전달이 묶이지 않게)
const DIALOG_FOOT = [['enter_to_save', /\bEnter to save\b/i], ['esc_to_cancel', /\bEsc to cancel\b/i], ['esc_to_close', /\bEsc to close\b/i]];
const SETTINGS_TABS = /^\s*Settings\s+Status\s+Config\s+Usage\b/;
export function claudeDialog(text) {
  if (rewindOpen(text)) return 'rewind'; // 되돌아가기 화면. 여기에 글과 Enter가 들어가면 고른 동작(파일까지 되돌리기)이 실행된다. 위 대화에 옮겨 적힌 입력 칸 그림이 있어도 창이다
  if (claudeInputBox(text).found) return null;
  const lines = tailLines(text, 60);
  const foot = lines.slice(-4);
  for (const [name, re] of DIALOG_FOOT) if (foot.some((l) => re.test(l))) return name;
  return lines.some((l) => SETTINGS_TABS.test(l)) ? 'settings_tabs' : null;
}
// Claude Code가 자세히 보기(Ctrl+O)로 바뀌어 있는가. 순수 함수. 입력 칸이 없고 맨 아래가 가로줄과 "Showing detailed transcript · ctrl+o to toggle …"다(2.1.358 실측, 일하는 중이면 앞에 "working · ", 좁으면 뒤가 잘린다).
//   이때 넣은 글은 조용히 사라진다(실측: 보냄으로 남고 들어가지 않았다). 대화 속 같은 글과 섞이지 않게 맨 아래 줄만 본다
export function claudeDetailView(text) {
  const lines = String(text || '').split('\n').filter((l) => l.trim());
  const at = lines.findLastIndex((l) => /^\s*─{10,}/.test(l));
  return at >= 0 && at >= lines.length - 3 && lines.slice(at + 1).some((l) => /(^|·)\s*Showing detailed tr/.test(l));
}
// P106: Codex 입력 칸 읽기. 화면 아래쪽의 마지막 "› " 줄이 입력 칸이고, 꺾인 글은 그 아래 들여 쓴 줄로 이어지며 빈 줄에서 끝난다(그 아래는 모델·폴더 줄).
// 빈 입력 칸은 흐린 안내 글(예: "Ask Codex to do anything")을 보인다. 글자로는 구별되지 않아 알려진 안내 글은 빈 칸으로 본다(Codex에는 다시 보내지 않으므로 틀려도 손대지 않을 뿐이다)
const CODEX_HINTS = [/^Ask Codex to do anything$/i, /^Find and fix a bug in @filename$/i, /^Explain this codebase$/i, /^Summarize recent commits$/i, /^Implement \{feature\}$/i, /^Write tests for @filename$/i, /^Improve documentation in @filename$/i, /^Run \/review on my current changes$/i, /^Use \/skills to list available skills$/i];
export function codexInputBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const end = lastNonEmpty(lines);
  let at = -1;
  for (let i = end; i >= Math.max(0, end - 29); i--) if (/^\s*›(\s|$)/.test(lines[i])) { at = i; break; }
  if (at < 0) return { found: false, text: '', above: lines };
  const body = [lines[at].replace(/^\s*›\s?/, '')];
  for (let i = at + 1; i < lines.length && lines[i].trim() && /^\s{2}/.test(lines[i]); i++) body.push(lines[i].trim());
  const t = body.join(' ').replace(/\s+/g, ' ').trim();
  return { found: true, text: CODEX_HINTS.some((re) => re.test(t)) ? '' : t, above: lines.slice(0, at), rows: body.length }; // P128: rows(입력 칸 줄 수)
}
// P192: AGY(1.5.9) 입력 칸 읽기. Claude Code처럼 가로줄(─) 둘 사이이고 첫 줄은 "> "다. 빈 칸은 ">" 한 글자이거나,
// 시작 직후 흐린 모드 안내("Auto mode: edits & safe commands auto-approved (shift+tab to cycle)")를 보인다. 글자로는 구별되지 않아 그 꼴은 빈 칸으로 본다
const AGY_HINT = /\(shift\+tab to cycle\)$/i;
export function agyInputBox(text) {
  const b = claudeInputBox(text);
  return b.found && AGY_HINT.test(b.text) ? { ...b, text: '' } : b;
}
// K12: AGY가 터미널 상태 blocked를 냈을 때 화면에 사람이 답할 창이 떠 있는가 → 표지 이름 | null. 순수 함수.
//   AGY(1.5.x)는 질문 없이 턴을 끝내도 blocked를 낸다(예: 아래 줄 "1 artifact · /artifact to review"가 있는 끝). 판은 화면에 창이 없으면 끝남으로 본다.
//   표지는 AGY 1.5.25 실행 파일의 화면 글과 실측 화면(신뢰 질문)에서 골랐다: 창 아래 안내 줄("↑/↓ Navigate · enter Confirm",
//   "↑/↓ navigate · 1-3 select · enter confirm · esc dismiss", "y/enter confirm · n/esc cancel"), 권한 창 머리("Requesting permission for:"),
//   질문 줄("Run this command?", "Allow access to this file?", "Do you want to proceed?", "Do you trust the contents of this project?"),
//   선택지("> Yes, allow tool call", "No, deny access", "Approve plan" …), "[y/N]". 대화 글이 이 꼴을 인용하면 창으로 본다(응답 필요가 남는 쪽으로 틀린다)
const AGY_DIALOG = [
  ['confirm_hint', /\benter\s+confirm\b/i],
  ['dismiss_hint', /\besc\s+dismiss\b/i],
  ['select_hint', /↑\/↓\s*navigate/i],
  ['permission', /^\s*Requesting permission for\b/im],
  ['question', /^\s*(?:Run this command|Allow access to this file|Do you want to proceed|Do you trust the contents of this project)\?/im],
  ['choice', /^\s*(?:[>❯›]\s+(?:\d+[.)]\s*)?|\d+[.)]\s+)(?:Yes|No),\s+\S/m],
  ['choice', /^\s*(?:[>❯›]\s*)?(?:\d+[.)]\s*)?(?:No, deny|No, exit|Approve plan)\b/m],
  ['yes_no', /\[y\/N\]/i],
];
export function agyDialogOf(text) {
  if (agyRewindOpen(text)) return 'rewind';
  const tail = tailLines(text, 40).join('\n');
  for (const [name, re] of AGY_DIALOG) if (re.test(tail)) return name;
  return null;
}
// K12: 쉬는 꼴을 처음 본 뒤 다시 읽기까지(그리는 중인 화면을 쉼으로 잘못 보지 않게. AGY 창은 blocked 알림과 거의 함께 그려진다)
export const AGY_REST_CONFIRM_MS = 800;
// K12: blocked인 AGY 화면이 쉬는 꼴인가: 창 표지가 없고 입력 칸이 보인다. 입력 칸을 못 읽은 화면(그리는 중, 대체 화면 전환)은 쉼으로 보지 않는다
export function agyRestingBlocked(text) {
  return !agyDialogOf(text) && agyInputBox(text).found;
}
// AGY 워커의 일반 선택지 질문 창 파싱('↑/↓ Navigate · enter Confirm' 꼴) → { question, options, selected } | null.
// 안전 불변식: 폴더 신뢰 질문(trust_wait)과 명령·파일 접근·계획 승인 창은 절대 부모에게 라우팅하지 않고 사람에게 남긴다(null 반환).
const AGY_NO_ROUTE = [
  /Do you trust the contents of this project\?/i,
  /Yes,\s*I trust this folder/i,
  /^\s*Requesting permission for\b/im,
  /^\s*(?:Run this command|Allow access to this file|Do you want to proceed)\?/im,
  /^\s*(?:[>❯›]\s*)?(?:\d+[.)]\s*)?Yes,\s*(?:allow|I trust|and always allow)\b/im,
  /^\s*(?:[>❯›]\s*)?(?:\d+[.)]\s*)?No,\s*(?:deny|exit)\b/im,
  /^\s*(?:[>❯›]\s*)?(?:\d+[.)]\s*)?Approve plan\b/im,
  /\[y\/N\]/i,
  /\by\/enter\s+confirm\b/i,
];
const AGY_NO_ROUTE_OPT = /^(?:Yes,\s*(?:allow|I trust|and always allow)|No,\s*(?:deny|exit)|Approve plan|Allow once|Always allow|Allow for this session|Deny|Reject|Trust this)\b/i;
const AGY_NAV_CONFIRM = /↑\/↓\s*navigate\b/i;
const AGY_ENTER_CONFIRM = /\benter\s+confirm\b/i;
const AGY_BOX_RULE = /^\s*[─━═╭╮╰╯│┌┐└┘├┤┬┴┼]+\s*$/;
export function parseAgyQuestionDialog(text) {
  if (!text || isAgyTrustDialog(text) || agyRewindOpen(text)) return null;
  const lines = tailLines(text, 40);
  if (lines.length < 4) return null;
  const tail = lines.join('\n');
  for (const re of AGY_NO_ROUTE) if (re.test(tail)) return null;
  // 맨 아래쪽에서 '↑/↓ Navigate · enter Confirm' 계열 안내 줄을 찾는다
  let foot = -1;
  for (let i = lines.length - 1; i >= 3; i--) {
    if (AGY_NAV_CONFIRM.test(lines[i]) && AGY_ENTER_CONFIRM.test(lines[i])) { foot = i; break; }
  }
  if (foot < 3) return null;
  const isBorder = (l) => isRuleLine(l) || AGY_BOX_RULE.test(l);
  let end = foot - 1;
  while (end >= 0 && isBorder(lines[end])) end--;
  if (end < 2) return null;

  // 1) 번호 붙은 보기(예: "> 1. red" / "  2. blue")
  const numRe = /^\s*(?:([>❯›])\s*)?(\d+)[.)]\s+(.+\S)\s*$/;
  let options = null, selected = 0, firstOpt = -1;
  const numRows = [];
  for (let i = end; i >= 0; i--) {
    if (isBorder(lines[i])) break;
    const m = lines[i].match(numRe);
    if (!m) break;
    numRows.unshift({ idx: i, cur: !!m[1], n: Number(m[2]), label: m[3].trim() });
  }
  if (numRows.length >= 2 && numRows.length <= 12 && numRows.every((r, k) => r.n === k + 1)) {
    options = numRows.map((r) => r.label);
    const sel = numRows.findIndex((r) => r.cur);
    selected = sel >= 0 ? sel : 0;
    firstOpt = numRows[0].idx;
  } else {
    // 2) 번호 없는 보기(선택 줄 "> Option A", 비선택 줄 "  Option B", 질문 줄은 같은 열의 일반 글)
    const curRe = /^(\s*)([>❯›])\s+(.+\S)\s*$/;
    let curIdx = -1, curIndent = 0;
    for (let i = end; i >= Math.max(0, end - 14); i--) {
      if (isBorder(lines[i])) break;
      const m = lines[i].match(curRe);
      if (m) { curIdx = i; curIndent = m[1].length; break; }
    }
    if (curIdx >= 1) {
      const optIndent = curIndent + 2;
      const isPlainOpt = (l) => {
        if (isBorder(l) || curRe.test(l)) return false;
        const m = l.match(/^(\s*)(.+\S)\s*$/);
        return !!m && m[1].length >= optIndent;
      };
      const rows = [];
      let top = curIdx;
      while (top > 0 && isPlainOpt(lines[top - 1])) top--;
      let bot = curIdx;
      while (bot < end && isPlainOpt(lines[bot + 1])) bot++;
      // 커서 아래에 다른 비선택 줄이 남아 있으면 보기 블록이 끝까지 맞지 않은 것
      if (bot === end) {
        for (let i = top; i <= bot; i++) {
          const m = lines[i].match(curRe);
          rows.push({ cur: !!m, label: (m ? m[3] : lines[i]).trim() });
        }
        if (rows.length >= 2 && rows.length <= 12 && rows.filter((r) => r.cur).length === 1) {
          options = rows.map((r) => r.label);
          selected = rows.findIndex((r) => r.cur);
          firstOpt = top;
        }
      }
    }
  }
  if (!options || options.length < 2 || firstOpt < 1) return null;
  if (options.some((o) => AGY_NO_ROUTE_OPT.test(o))) return null;
  // 보기 블록 바로 위에서 질문 줄을 찾는다
  let qIdx = firstOpt - 1;
  while (qIdx >= 0 && isBorder(lines[qIdx])) qIdx--;
  if (qIdx < 0) return null;
  const question = lines[qIdx].replace(/^\s*[?•●◆▶▸]\s*/, '').trim();
  if (!question) return null;
  return { question, options, selected };
}
// P270: dsh-TUI 입력 칸 읽기(0.20.2). 화면 아래쪽 둥근 상자(╭…╮ 줄과 ╰…╯ 줄) 안이고 첫 줄은 "⌸ ❯ "로 시작해 오른쪽 끝에 "⛶"(전체 화면 편집 단추)가 있다.
// 여러 줄 글은 상자 안 다음 줄들로 이어진다. 빈 칸은 "⌸ ❯" 뒤가 비어 있다. 상자 위가 대화(사용자 글은 "❯ 글", 답은 "● 글")
export function dshInputBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const last = lastNonEmpty(lines);
  let end = -1;
  for (let i = last; i >= Math.max(0, last - 39); i--) if (/^\s*╰─/.test(lines[i])) { end = i; break; }
  let start = -1;
  for (let i = end - 1; i >= 0 && i >= end - 30; i--) if (/^\s*╭─/.test(lines[i])) { start = i; break; }
  if (end < 0 || start < 0 || !lines.slice(start + 1, end).some((l) => /^\s*(⌸\s*)?❯/.test(l))) return { found: false, text: '', above: lines };
  const body = lines.slice(start + 1, end).map((l) => l.replace(/^\s*│?\s*(⌸\s*)?(❯\s?)?/, '').replace(/\s*⛶?\s*│?$/, ''));
  const t = body.join(' ').replace(/\s+/g, ' ').trim();
  return { found: true, text: t, above: lines.slice(0, start), rows: body.length };
}
// 보낸 글(prompt)과 화면을 견준다 → { box: 'ours' | 'empty' | 'other' | 'unknown', seen(입력 칸 위에 보낸 글 첫머리가 보인다 = 이미 들어갔을 수 있다) }
// 긴 글은 입력 칸에서 접히거나([Pasted text #1 +N lines], Codex는 [Pasted Content N chars]) 잘릴 수 있어 첫머리(40자)로 본다. kind: 'claude' | 'codex'
const flatText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// AGY 일하는 중 스티어링 확인: 위쪽 기존 대화 줄의 우연한 부분 일치로 거짓 확인이 나지 않도록 AGY 큐잉 표식('▸ ') 줄의 시작 일치만 인정한다.
function agySteerLineMatches(line, head30, first) {
  const m = /^\s*▸\s+(.*)$/.exec(String(line || ''));
  if (!m) return false;
  const f = flatText(m[1]);
  if (!f || !head30) return false;
  if (f.startsWith(head30)) return true;
  if (first && (f === first || (first.length >= 8 && first.length < 30 && f.startsWith(first)))) return true;
  const cut = f.replace(/(?:…|\.\.\.)$/, '').trim();
  return cut.length >= 8 && head30.startsWith(cut);
}
export function promptOnScreen(screenText, prompt, kind = 'claude', { steer = false } = {}) {
  const box = kind === 'codex' ? codexInputBox(screenText) : kind === 'dsh' ? dshInputBox(screenText) : kind === 'hermes' ? hermesInputBox(screenText) : kind === 'omo' ? omoInputBox(screenText) : kind === 'agy' ? agyInputBox(screenText) : claudeInputBox(screenText); // P270: dsh. P298: hermes. P383: omo
  const want = flatText(prompt);
  const head = want.slice(0, 40);
  const head30 = head.slice(0, 30);
  // P184: 여러 줄 글은 화면에서 첫 줄 뒤가 다음 줄로 넘어간다. 첫 줄이 짧으면(30자 미만) 그 첫 줄(8자 이상)로도 본다
  const first = flatText(String(prompt || '').split('\n').find((l) => l.trim()) || '').slice(0, 30);
  const steerSeen = kind === 'agy' && !!head30 && box.above.some((l) => agySteerLineMatches(l, head30, first));
  const rawSeen = !!head && box.above.some((l) => { const f = flatText(l); return f.includes(head30) || (first.length >= 8 && first.length < 30 && f.includes(first)); });
  const seen = kind === 'agy' ? (steer ? steerSeen : rawSeen || steerSeen) : rawSeen;
  const extra = kind === 'agy' && seen ? { steerSeen } : {};
  if (!box.found) return { box: 'unknown', seen, ...extra };
  if (!box.text) return { box: 'empty', seen, ...extra };
  // P126: 입력 칸 앞뒤의 마우스 보고·잘린 DECRPM 응답 찌꺼기는 사람의 글이 아니다. 떼고 견준다(noise에 남긴다)
  const { text, noise } = stripInputNoise(box.text);
  if (!text) return { box: 'empty', seen, ...extra, ...(noise ? { noise } : {}) };
  const pasted = /^\[Past(ed text #\d+|ed Content)/.test(text) && (/\n/.test(String(prompt)) || want.length > 200);
  const bare = (s) => s.replace(/\s+/g, ''); // 화면 폭에서 꺾인 줄을 이을 때 낱말 가운데 빈칸이 생긴다
  const bx = bare(text), wn = bare(want);
  if (bx.startsWith(bare(head)) || (bx.length >= 12 && wn.startsWith(bx)) || pasted) return { box: 'ours', seen, ...extra, ...(noise ? { noise } : {}) };
  return { box: 'other', seen, ...extra, ...(noise ? { noise } : {}) };
}
// P264: Codex에 붙여 넣은 글이 입력 칸에 다 들어갔는가. Windows Codex는 큰 붙여 넣기를 글자 수에 비례해 천천히 받고(4,300자에 약 3초, 1만 자는 5초 넘게)
//   다 받기 전에 들어온 Enter를 붙여 넣은 글의 줄바꿈으로 받는다. 1,000자가 넘으면 입력 칸이 "[Pasted Content N chars]"로 접히므로 N이 보낸 글자 수에 닿았는지,
//   아니면 입력 칸 글이 보낸 글의 끝으로 끝나는지 본다 → { box: 입력 칸 글(못 찾거나 비었으면 ''), done }
export function codexPasteState(screenText, text) {
  const box = codexInputBox(screenText);
  if (!box.found || !box.text) return { box: '', done: false };
  const want = String(text || '').replace(/\r\n?/g, '\n');
  const m = box.text.match(/\[Pasted Content (\d+) chars\]$/);
  if (m) return { box: box.text, done: Number(m[1]) >= [...want].length };
  const bare = (s) => s.replace(/\s+/g, '');
  const tail = bare(want).slice(-24);
  return { box: box.text, done: !!tail && bare(box.text).endsWith(tail) };
}
// P264: 판이 붙여 넣고 화면을 본 뒤 Enter를 치는 Codex 글. P271(이슈 #19): 짧은 한 줄도 이 길로 보낸다. hc terminal.send(붙여 넣기와 Enter를 함께)는
//   Enter가 글과 한꺼번에 Codex에 닿으면 Codex가 붙여 넣기의 줄바꿈으로 받아 글이 입력 칸에 남았다(글과 Enter를 한 번에 쓰면 늘 재현된다)
export const codexPasteWanted = (text) => String(text || '').length > 0;
// P126: ESC가 떨어져 글로 남은 SGR 마우스 보고(휠 64·65, 누르기·움직임). 숫자 셋과 M·m으로 끝나는 꼴이라 사람의 글과 헷갈리지 않는다
const MOUSE_NOISE_G = /\[<\d{1,3};\d{1,4};\d{1,4}[Mm]/g;
export const mouseNoise = (s) => (String(s || '').match(MOUSE_NOISE_G) || []).join('');
// 잘린 DECRPM 터미널 응답 찌꺼기(ESC[?가 떨어져 입력 칸에 남은 26;2$y, 7;1$y, 2026;2$y, ?2026;2$y, [?2026;2$y 등). 일반 문장과 오탐되지 않게 1~4자리;1자리$y 꼴만 본다
const TERM_REPLY_NOISE_G = /(?<!\d)\[?\??\d{1,4};\d\$y/g;
export const termReplyNoise = (s) => (String(s || '').match(TERM_REPLY_NOISE_G) || []).join('');
// 입력 칸 글에서 마우스 보고·잘린 DECRPM 응답 찌꺼기를 떼어 내고 남은 글과 찌꺼기 여부를 돌려준다
export function stripInputNoise(s) {
  const raw = String(s || '');
  const noise = mouseNoise(raw) + termReplyNoise(raw);
  if (!noise) return { text: raw.trim(), noise: '', debris: false };
  // DECRPM을 먼저 떼야 앞 숫자와 마우스 보고 뒤 숫자가 붙어 오인되지 않는다
  const text = raw.replace(TERM_REPLY_NOISE_G, '').replace(MOUSE_NOISE_G, '').trim();
  return { text, noise, debris: true };
}
export const isInputNoiseOnly = (s) => {
  const r = stripInputNoise(s);
  return r.debris && !r.text;
};

// P131: 터미널 칸 너비(한글·한자·전각·그림 글자는 두 칸, 결합 문자는 0칸). 화면 글자 줄을 칸 단위로 자를 때 쓴다
export function cellWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x20 || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x200b && cp <= 0x200f) || cp === 0xfe0f) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf && cp !== 0x303f) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x1f900 && cp <= 0x1f9ff)
    || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
// 줄의 앞 n칸
export function cellSlice(line, n) {
  let w = 0, out = '';
  for (const ch of String(line || '')) { const c = cellWidth(ch); if (w + c > n) break; w += c; out += ch; }
  return out;
}
const cellsOf = (s) => { let w = 0; for (const ch of String(s || '')) w += cellWidth(ch); return w; };

// P131: opencode 입력 칸 읽기(2.2.7에서 본 모양). 입력 칸은 왼쪽 굵은 세로줄(┃) 줄들이고 그 아래 "╹▀▀▀…" 줄이 끝이다.
//   ┃                       ← 위 여백
//   ┃  글 첫 줄(꺾인 줄은 다음 ┃ 줄로 이어진다)
//   ┃                       ← 아래 여백
//   ┃  Build · <모델> …     ← 에이전트·모델 줄(입력 칸 글이 아니다)
//   ╹▀▀▀▀▀▀▀▀
// 대화 화면에서는 입력 칸 오른쪽에 사이드바가 같은 줄에 그려지므로 아래 "╹▀…" 줄의 칸 너비까지만 읽는다.
// 빈 입력 칸은 흐린 안내 글("Ask anything… "<예시>"", 셸 모드는 "Run a command… "<예시>"")을 보인다. 글자로는 구별되지 않아 그 꼴은 빈 칸으로 본다.
// → { found, text, rows(글 줄 수), above, folded?(접힌 붙여넣기·첨부 표시가 있다) }. 모양이 다르면 found: false(모른다)
const OPENCODE_HINT = /^(Ask anything|Run a command)…( ".*"?)?$/;
export function opencodeInputBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  let bottom = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/^\s*╹▀{8,}/.test(lines[i])) { bottom = i; break; } // 첫 화면에서는 입력 칸이 화면 가운데에 있다
  if (bottom < 0) return { found: false, text: '', above: lines };
  const m = lines[bottom].match(/^(\s*)(╹▀+)/);
  const left = cellsOf(m[1]), width = cellsOf(m[2]);
  let top = bottom;
  while (top - 1 >= 0 && /^\s*┃/.test(lines[top - 1]) && cellsOf(lines[top - 1].match(/^\s*/)[0]) === left) top--;
  // 각 줄: 입력 칸 너비까지 자르고 "┃" 뒤 여백(두 칸)을 뗀다
  const rows = lines.slice(top, bottom).map((l) => cellSlice(l, left + width).replace(/^\s*┃ {0,2}/, '').replace(/\s+$/, ''));
  if (rows.length < 3) return { found: false, text: '', above: lines };
  const body = rows.slice(0, -1); // 끝 줄은 에이전트·모델 줄
  if (body.length && !body[0]) body.shift(); // 위 여백
  if (body.length && !body[body.length - 1]) body.pop(); // 아래 여백
  const t = body.map((l) => l.trim()).join(' ').replace(/\s+/g, ' ').trim();
  const hint = body.length === 1 && OPENCODE_HINT.test(t);
  return { found: true, text: hint ? '' : t, rows: hint || !t ? 0 : body.length, above: lines.slice(0, top), ...(/\[(Pasted ~\d+ lines|SVG:|Image \d)/.test(t) ? { folded: true } : {}) };
}

// P131: pi 입력 칸 읽기(1.5.0에서 본 모양). 입력 칸은 화면 아래쪽 마지막 가로줄(─) 둘 사이이고 앞 기호가 없다.
// 글이 입력 칸 높이(화면의 30%)보다 길면 가로줄에 "↑ N more"·"↓ N more"가 붙는다: 글이 다 보이지 않으므로 clipped(모른다)다.
// 큰 붙여넣기(10줄이나 1000자 넘음)는 "[paste #1 +N lines]"·"[paste #2 N chars]"로 접혀 보인다(folded).
// 가로줄 아래는 폴더·모델 줄(또는 자동 완성 목록)이다. → { found, text, rows, above, clipped?, folded? }
const PI_RULE = /^─{12,}$/;
const PI_SCROLL_RULE = /^─{2,}.*[↑↓]\s*\d+\s+more.*$/;
export function piInputBox(text) {
  const lines = String(text || '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const isRule = (l) => PI_RULE.test(l.trim()) || PI_SCROLL_RULE.test(l.trim());
  const end = lastNonEmpty(lines);
  let bottom = -1;
  for (let i = end; i >= Math.max(0, end - 29); i--) if (isRule(lines[i])) { bottom = i; break; }
  if (bottom < 1) return { found: false, text: '', above: lines };
  let top = -1;
  for (let i = bottom - 1; i >= Math.max(0, bottom - 60); i--) if (isRule(lines[i])) { top = i; break; }
  if (top < 0) return { found: false, text: '', above: lines };
  const body = lines.slice(top + 1, bottom);
  const t = body.map((l) => l.trim()).join(' ').replace(/\s+/g, ' ').trim();
  const clipped = PI_SCROLL_RULE.test(lines[top].trim()) || PI_SCROLL_RULE.test(lines[bottom].trim());
  return { found: true, text: t, rows: t ? body.length : 0, above: lines.slice(0, top), ...(clipped ? { clipped: true } : {}), ...(/\[paste #\d+( \+\d+ lines| \d+ chars)?\]/.test(t) ? { folded: true } : {}) };
}

// P329: omo(OmO 5.1.x, 엔진 senpi) 입력 칸. pi와 같은 두 가로줄 사이지만 첫 줄 앞에 "❯ "가 붙는다(빈 칸은 "❯" 하나). 그 기호만 떼고 pi 읽개와 같다
// P383: omo가 일하는 동안 입력 칸 윗줄은 글이 박힌 가로줄이다("── • Running eval (10s • esc to interrupt) ───…"). 그 줄을 가로줄로 읽는다(스티어링 전에 칸이 비었는지 본다)
const OMO_LABEL_RULE = /^─{2,} [^─].*\S ─{6,}$/;
export function omoInputBox(text) {
  const box = piInputBox(String(text || '').split('\n').map((l) => (OMO_LABEL_RULE.test(l.trim()) ? '─'.repeat(20) : l)).join('\n'));
  if (!box.found) return box;
  const t = box.text.replace(/^❯\s?/, '').trim();
  return { ...box, text: t, rows: t ? box.rows : 0 };
}

// P383: omo 화면(마지막 답을 기록에서 못 읽어 화면에서 고른 글)의 실패한 턴 표시 → { type, message } | null.
//   omo 상태 줄은 실패한 턴 뒤 "(OmO Native …) failed · provider_error"를 보이고, 그 위에 "Error: <오류 글>" 줄이 있다(P382 실시험).
//   상태 줄 꼴(failed · <낱말>)만 실패로 본다. 답 글에 든 "Error:"만으로는 실패로 보지 않는다(오류를 설명하는 답일 수 있다)
const FAIL_STATUS_RE = /\bfailed\s*·\s*([a-z][a-z0-9_]*)/i;
export function screenTurnFailure(text) {
  const t = String(text || '');
  const m = t.match(FAIL_STATUS_RE);
  if (!m) return null;
  const e = t.split('\n').map((l) => l.trim()).filter((l) => /^Error:\s*\S/.test(l)).pop();
  return { type: m[1], message: e ? e.replace(/^Error:\s*/, '').slice(0, 300) : null };
}

// P139: ANSI 화면(hc 관찰 붙기로 받은 지금 화면, adapter._paint)을 줄마다 글자와 그 글자의 흐림(SGR 2)·뒤집힘(SGR 7)으로 푼다.
// 커서 옮기기 같은 다른 이스케이프는 버린다(hc는 지금 화면을 줄 단위로 그려 준다). → [{ text, cells: [{ ch, dim, inv }] }]
export function ansiRows(ansi) {
  const rows = [];
  let dim = false, inv = false, cur = [];
  const s = String(ansi || '');
  const sgr = (params) => {
    const p = params === '' ? [0] : params.split(/[;:]/).map((x) => (x === '' ? 0 : Number(x)));
    for (let i = 0; i < p.length; i++) {
      const v = p[i];
      if (v === 0) { dim = false; inv = false; } else if (v === 2) dim = true; else if (v === 22) dim = false; else if (v === 7) inv = true; else if (v === 27) inv = false;
      else if (v === 38 || v === 48 || v === 58) { if (p[i + 1] === 5) i += 2; else if (p[i + 1] === 2) i += 4; } // 색 값 안의 2·7을 흐림·뒤집힘으로 읽지 않는다
    }
  };
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === '\x1b') {
      const m = s.slice(i, i + 64).match(/^\x1b\[([0-?]*)([ -/]*)([@-~])/);
      if (m) { if (m[3] === 'm' && !m[2] && !/[<=>?]/.test(m[1])) sgr(m[1]); i += m[0].length; continue; }
      const o = s.slice(i).match(/^\x1b[\]P_^X][\s\S]*?(\x07|\x1b\\)/);
      if (o) { i += o[0].length; continue; }
      const g = s.slice(i, i + 8).match(/^\x1b[ -/]+[0-~]/); // 글자 집합 고르기(ESC ( B). 끝 글자를 남기면 맨 아랫줄에 붙는다
      i += g ? g[0].length : 2; continue;
    }
    if (c === '\n') { rows.push(cur); cur = []; i++; continue; }
    const cp = s.codePointAt(i), ch = String.fromCodePoint(cp);
    if (cp >= 0x20 && cp !== 0x7f) cur.push({ ch, dim, inv });
    i += ch.length;
  }
  rows.push(cur);
  return rows.map((cells) => ({ text: cells.map((x) => x.ch).join(''), cells }));
}

// P139: Claude Code의 다음 메시지 제안(턴이 끝난 뒤 입력 칸에 흐리게 보이는 글, Tab·→로 받는다)인가.
// 2.1.323에서 본 모양: 빈 입력 칸의 자리 글(placeholder)로 그려 글 전체가 흐림(ESC[2m)이고, 창에 초점이 있으면 첫 글자만 커서(뒤집힘)다.
// 사람이 친 글은 흐리지 않다. 입력 칸 글자 가운데 흐린 글자가 있고, 흐리지 않은 글자가 첫 글자(커서)뿐이면 제안이다. → 제안 글 | null
export function claudeSuggestion(ansi) {
  const rows = ansiRows(ansi);
  const box = claudeInputBox(rows.map((r) => r.text).join('\n'));
  if (!box.found || !box.text) return null;
  const top = box.above.length + 1;
  let dims = 0, plain = 0, first = true;
  for (let k = 0; k < box.rows; k++) {
    const cells = (rows[top + k] || { cells: [] }).cells;
    let j = 0;
    if (k === 0) { while (j < cells.length && /\s/.test(cells[j].ch)) j++; if (j < cells.length && /[❯>]/.test(cells[j].ch)) j++; } // 앞 기호
    for (; j < cells.length; j++) {
      const x = cells[j];
      if (/\s/.test(x.ch)) continue;
      if (x.dim) dims++;
      else if (!(first && x.inv)) plain++; // 첫 글자의 뒤집힘은 커서다
      first = false;
    }
  }
  return dims > 0 && plain === 0 ? box.text : null;
}
