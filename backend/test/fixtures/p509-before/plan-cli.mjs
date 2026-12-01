// P304: atrium plan의 인자 풀기와 사람이 읽는 출력(설계 experiments/p301/p301-design.md 3절). 순수 함수라 단위 시험이 쉽다.
// CLI(bin/atrium-child.mjs)는 parsePlanArgs로 /branch/plan 요청 몸을 만들고, 응답을 planLines로 글로 바꾼다.
// P504: 관리자가 보는 레인 안내 한 줄(lane-guide.mjs LANE_GUIDE_HINT와 같은 글. 하네스 bin의 lib 묶음(P184)에 lane-guide를 끌어들이지 않으려고 따로 둔다. p504 시험이 둘을 견준다)
export const LANE_GUIDE_HINT = '굴리는 법: atrium guide lane';
export const PLAN_HELP = [
  'atrium plan: 이 리포(워크스페이스)의 목표·마일스톤 레인. 한 리포에 레인이 여럿 있을 수 있고, 레인마다 이름·목표·측정값·마일스톤(M1…)·focus·상태와 관리자 세션이 있다. 사람도 판에서 체크한다.',
  '  atrium plan list [--all]                     레인들: 번호·이름·관리자·상태·지금 마일스톤·진행(--all은 보관한 것도)',
  '  atrium plan new "<이름>"                      레인 만들기(만든 세션이 관리자)',
  '  아래는 모두 --plan <이름|번호>로 레인을 고른다. 빼면 네가 관리하는 레인이 하나일 때 그것.',
  '  atrium plan [show] [--all] [--json]          목표·측정값·focus 마일스톤(--all은 모든 마일스톤과 항목)',
  '  atrium plan goal "<문장>" | --rm',
  '  atrium plan metric "<이름>" [--target <값>] [--now <값>] [--unit <단위>] | --rm',
  '  atrium plan ms <코드> ["<이름>"] [--purpose "<글>"] [--done-when "<글>"] [--before <코드>|--after <코드>] [--code <새 코드>]',
  '                                               없으면 만들고 있으면 고친다(첫 마일스톤이 focus가 된다)',
  '  atrium plan ms <코드> --done | --reopen | --rm',
  '  atrium plan focus <코드>',
  '  atrium plan item <코드> "<글>" [--who user|head] [--note "<글>"]     항목 더하기(기본 who=head) → M2.6',
  '  atrium plan item <ID> [--text "<글>"] [--who …] [--note …] [--move <코드>[:<자리>]] | --rm',
  '  atrium plan check <ID>… | --undo <ID>…',
  '  계약(P503): atrium plan bound "<글>" --kind out|must|assumed [--why "<까닭>"]   하지 않는 것·지킬 것·가정 줄(b1…) · bound <ID> --text "<글>" | --rm [--why]',
  '  atrium plan stop "<글>" | --rm [--why]       끝내는 때(레인이 끝나 더 하지 않는 상태: "…이면 끝낸다")',
  '  atrium plan crit <코드> "<무엇이 참인가>" --check "<어떻게 확인하나>" [--who user]   마일스톤 기준(M1.c1…) · crit <ID> [--text …] [--check …] [--who …] | --rm [--why]',
  '  atrium plan pass|fail <ID> [--evidence <파일|일 ID>]… [--note "<글>"] · block <ID> --note "<무엇이 막나>" · reopen <ID>',
  '                                               pass는 근거가 있어야 한다(워크스페이스·작업 폴더 안 파일, 이 레인에 이어진 done 일).',
  '                                               who user 기준의 pass·fail은 사람이 할 일 목록에서 찍는다',
  '                                               만든 쪽은 레인 단위다: 이 레인의 항목에 이어진 일을 한 번이라도 맡았던 세션은 이 레인의 어떤 기준에도 pass를 못 찍는다',
  '                                               (이 레인에서 일하지 않은 세션: 새 확인 워커나 관리자가 찍는다. 관리자가 워커 없이 한 일은 스스로 확인)',
  '                                               기준의 글·확인 방법·누가를 고치면 판정이 처음(열림)으로 돌아간다(사람의 마지막 판정은 남는다)',
  '  atrium plan ready <ID> [--note "<무엇을 어디서 보면 되나>"] [--evidence <파일>]… | --undo   사람 몫 기준(--who user)의 확인 요청(P507)',
  '                                               사람에게는 요청한 기준만 묻는다(할 일 목록 카드·목표 판의 됐다/안 됐다). 만들 때가 아니라 볼 것이 준비됐을 때 요청한다.',
  '                                               근거는 pass와 같은 규칙. 기준을 고치거나 다시 열면 요청이 풀린다(사람이 안 됐다고 하면 고친 뒤 reopen → ready)',
  '  atrium plan propose                           목표·하지 않는 것·가정·focus 기준을 관리자 카드 한 장으로 사람에게(합의 | 고칠 것이 있다)',
  '  atrium plan ms <코드> --done --why "<까닭>"     통과 안 된 기준이 있으면 까닭이 있어야 닫힌다(기록에 남는다)',
  '  atrium plan item <코드> "<글>" --from <항목|기준|일 ID>   새 항목이 어디서 나왔나',
  '- 합의한 레인에서 계약을 약하게 하는 변경(기준 지움·고침, 하지 않는 것·지킬 것·끝내는 때 지움·고침, 통과 안 된 기준이 있는 마일스톤 지움·닫음, 목표 고침, 남은 것이 있는 채 레인 done·archived)은 --why가 있어야 하고 사람에게 카드 한 장이 간다(막지 않는다).',
  '  atrium child <이름> --item <ID>… --prompt "<할 일>" · atrium prompt <이름> "<할 일>" --item <ID>…   항목을 하위 워커에게 맡긴다(--plan으로 레인)',
  '  atrium plan owner <레인> <세션 이름|me|none>   관리자 넘기기',
  '  atrium plan status <레인> active|paused|done|archived [--why "<까닭>"]',
  '  atrium plan drive on|off                      보드의 깨우기(새 레인은 켬): 네가 쉬는 동안 사람의 바뀜·확인된 병합이 생기면 조건이 풀린 뒤 한 글로 깨우고,',
  '                                               열린 항목이 남았는데 진행 없이 쉬면 한 번 재촉한다. 그래도 그대로면(또는 사람 입력 없이 연속 상한) 사람에게 알리고 멈춤으로 둔다.',
  '                                               네가 일하는 중, 사람을 기다림, 맡긴 일이 돎, 줄 선 글이 있으면 깨우지 않는다. 받은 글이 할 수 있는 것을 싣는다.',
  '  atrium plan import <파일|-> [--replace] [--if-rev <n>] [--dry] [--new "<새 레인 이름>"]   export --json과 같은 꼴의 JSON',
  '                                               계약(기준·계약 줄·끝내는 때·합의·사람 표시)이나 맡긴 일이 있는 레인 위에는 에이전트가 가져오지 못한다(plan 명령으로 고치거나 사람이 창에서)',
  '  atrium plan export [--json | --md]',
  '  atrium plan log [--lines n]                   바뀜 기록(누가, 어디서, 무엇, 관리자 아님)',
  '- 관리자는 자기 레인을 지금 상태로 유지하고 그에 맞춰 워커에게 일을 시킨다. 고치라는 지시가 없으면 남의 레인은 읽기만 한다(보드는 막지 않고 관리자 아님으로 남긴다). 항목은 --item으로 하위 워커에게 맡긴다: 보드가 그 일의 진행(맡김·보고됨·병합 중·병합됨·실패·끊김)을 항목 옆과 바뀜 기록에 저절로 남긴다(체크는 관리자가 확인하고 한다). 체크된 항목에 새 일을 맡기면 다시 엶으로 센다.',
  '- 항목 ID는 "<마일스톤 코드>.<번호>"(M2.4, 레인마다 따로). 지운 번호는 다시 쓰지 않는다. 코드를 바꾸면(--code) 그 항목 ID도 바뀐다.',
  '- who: user(사람 몫. focus 마일스톤의 것은 사람의 할 일 목록에 뜬다) | head(관리자와 워커의 몫). 일회성으로 사람에게 넘기는 것은 atrium todo. 같은 일을 둘로 만들지 않는다.',
  '- 마일스톤은 항목이 다 체크돼도 저절로 닫히지 않는다. 끝 기준을 확인하고 ms <코드> --done.',
  '- 관리자가 보면 지난번 본 뒤 남(사람·다른 세션)이 바꾼 것을 한 줄로 보인다. 자세히는 atrium plan log.',
  '- 옮겨 오기: 다른 곳의 계획은 위 꼴의 JSON 파일로 쓰고 import --dry로 미리 본 뒤 사람이 맞다고 하면 --dry 없이. 새 레인으로는 --new "<이름>", 있는 레인을 덮어쓰려면 --replace(먼저 export로 받아 둔다).',
].join('\n');

export const PLAN_WORDS = ['show', 'list', 'new', 'goal', 'metric', 'ms', 'focus', 'item', 'check', 'owner', 'status', 'import', 'export', 'log', 'drive', 'bound', 'stop', 'crit', 'pass', 'fail', 'block', 'reopen', 'propose', 'ready']; // P501: drive. P503: 계약. P507: ready
const VALUE = new Set(['target', 'now', 'unit', 'purpose', 'done-when', 'before', 'after', 'code', 'who', 'note', 'text', 'move', 'if-rev', 'lines', 'file', 'plan', 'new', 'kind', 'why', 'check', 'evidence', 'from']);
const MULTI = new Set(['evidence']); // P503: 되풀이해 여럿
const BOOLS = new Set(['rm', 'done', 'reopen', 'undo', 'all', 'json', 'replace', 'dry', 'md', 'help', 'long']);
const usage = (m) => Object.assign(new Error(m), { usage: true });

// args: "plan" 뒤 낱말들 → { action, ops?, all, json, file?, replace, ifRev, dry, format, lines, help }
export function parsePlanArgs(args) {
  const f = {}; const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a.startsWith('--') && a.length > 2) {
      const k = a.slice(2);
      if (BOOLS.has(k)) f[k] = true;
      else if (VALUE.has(k)) { if (i + 1 >= args.length) throw usage('--' + k + '에 값을 준다.'); const v = String(args[++i]); if (MULTI.has(k)) (f[k] ||= []).push(v); else f[k] = v; }
      else throw usage('atrium plan이 모르는 인자다: ' + a + '. 사용법: atrium help plan');
    } else pos.push(a);
  }
  const base = { json: !!f.json, help: !!(f.help || f.long), ...(f.plan !== undefined ? { plan: f.plan } : {}) };
  const word = pos[0] || 'show';
  if (base.help) return { ...base, action: 'help' };
  if (!PLAN_WORDS.includes(word)) throw usage('atrium plan의 하위 낱말은 ' + PLAN_WORDS.join(', ') + '이다: ' + word + '. 사용법: atrium help plan');
  const has = (k) => f[k] !== undefined;
  const opt = (k) => (has(k) ? f[k] : undefined);
  const op = (o) => ({ ...base, action: 'op', ops: [Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))] });
  switch (word) {
    case 'show': return { ...base, action: 'show', all: !!f.all };
    case 'list': return { ...base, action: 'list', all: !!f.all };
    case 'new':
      if (!pos[1]) throw usage('레인 이름을 준다: atrium plan new "<이름>"');
      return { ...base, action: 'new', name: pos.slice(1).join(' ') };
    case 'owner':
      if (!pos[1] || !pos[2]) throw usage('atrium plan owner <레인> <세션 이름|me|none>');
      return { ...base, action: 'owner', plan: pos[1], owner: pos[2] };
    case 'status':
      if (!pos[1] || !pos[2]) throw usage('atrium plan status <레인> active|paused|done|archived');
      if (!['active', 'paused', 'done', 'archived'].includes(pos[2])) throw usage('레인 상태는 active, paused, done, archived 가운데 하나다: ' + pos[2]);
      return { ...base, action: 'status', plan: pos[1], status: pos[2], ...(has('why') ? { why: f.why } : {}) }; // P503: 합의한 레인을 남은 것이 있는 채 끝내면 --why
    case 'drive': // P501
      if (!['on', 'off'].includes(pos[1])) throw usage('atrium plan drive on|off [--plan <이름|번호>]');
      return { ...base, action: 'drive', on: pos[1] === 'on' };
    case 'goal':
      if (f.rm) return op({ op: 'goal', text: null, why: opt('why') });
      if (!pos[1]) throw usage('목표 문장을 준다: atrium plan goal "<문장>"');
      return op({ op: 'goal', text: pos.slice(1).join(' '), why: opt('why') });
    // ---------- P503: 계약 ----------
    case 'bound':
      if (!pos[1]) throw usage('atrium plan bound "<글>" --kind out|must|assumed [--why "<까닭>"] | bound <ID> --text "<글>" | --rm [--why]');
      if (f.rm) return op({ op: 'boundRm', id: pos[1], why: opt('why') });
      if (has('text')) return op({ op: 'boundEdit', id: pos[1], text: f.text, why: opt('why') });
      if (!has('kind')) throw usage('계약 줄의 종류를 준다: --kind out(하지 않는 것) | must(지킬 것) | assumed(가정). 있는 줄을 고치려면 bound <ID> --text "<글>"');
      return op({ op: 'bound', text: pos.slice(1).join(' '), kind: f.kind, why: opt('why') });
    case 'stop':
      if (f.rm) return op({ op: 'stop', text: null, why: opt('why') });
      if (!pos[1]) throw usage('끝내는 때를 준다: atrium plan stop "<…이면 끝낸다>" | --rm [--why]');
      return op({ op: 'stop', text: pos.slice(1).join(' '), why: opt('why') });
    case 'crit':
      if (!pos[1]) throw usage('atrium plan crit <코드> "<무엇이 참인가>" --check "<어떻게 확인하나>" [--who user] | crit <ID> [--text …] [--check …] [--who …] | --rm [--why]');
      if (f.rm) return op({ op: 'critRm', id: pos[1], why: opt('why') });
      if (pos[2] !== undefined) {
        if (!has('check')) throw usage('기준은 확인 방법도 준다: --check "<어떻게 확인하나>"');
        return op({ op: 'crit', code: pos[1], text: pos.slice(2).join(' '), check: f.check, who: opt('who') });
      }
      return op({ op: 'critEdit', id: pos[1], text: opt('text'), check: opt('check'), who: opt('who'), why: opt('why') });
    case 'pass': case 'fail': case 'block':
      if (!pos[1]) throw usage('기준 ID를 준다: atrium plan ' + word + ' M1.c1' + (word === 'block' ? ' --note "<무엇이 막나>"' : ' [--evidence <파일|일 ID>]… [--note "<글>"]'));
      return op({ op: word, id: pos[1], evidence: f.evidence, note: opt('note') });
    case 'reopen':
      if (!pos[1]) throw usage('기준 ID를 준다: atrium plan reopen M1.c1');
      return op({ op: 'critReopen', id: pos[1] });
    case 'ready': // P507
      if (!pos[1]) throw usage('기준 ID를 준다: atrium plan ready M1.c1 [--note "<무엇을 어디서 보면 되나>"] [--evidence <파일>]… | --undo');
      if (f.undo) return op({ op: 'ready', id: pos[1], undo: true });
      return op({ op: 'ready', id: pos[1], note: opt('note'), evidence: f.evidence });
    case 'propose': return { ...base, action: 'propose' };
    case 'metric': {
      if (!pos[1]) throw usage('측정값 이름을 준다: atrium plan metric "<이름>" [--target <값>] [--now <값>] [--unit <단위>] | --rm');
      if (f.rm) return op({ op: 'metricRm', metric: pos[1] });
      return op({ op: 'metric', name: pos[1], target: opt('target'), now: opt('now'), unit: opt('unit') });
    }
    case 'ms': {
      const code = pos[1];
      if (!code) throw usage('마일스톤 코드를 준다: atrium plan ms <코드> ["<이름>"] …');
      const acts = ['done', 'reopen', 'rm'].filter((k) => f[k]);
      if (acts.length > 1) throw usage('--done, --reopen, --rm은 하나만 준다.');
      if (acts[0] === 'done') return op({ op: 'msDone', code, why: opt('why') });
      if (acts[0] === 'reopen') return op({ op: 'msReopen', code });
      if (acts[0] === 'rm') return op({ op: 'msRm', code, why: opt('why') });
      return op({ op: 'ms', code, title: pos[2] !== undefined ? pos.slice(2).join(' ') : undefined, purpose: opt('purpose'), doneWhen: opt('done-when'), before: opt('before'), after: opt('after'), newCode: opt('code') });
    }
    case 'focus':
      if (!pos[1]) throw usage('마일스톤 코드를 준다: atrium plan focus <코드>');
      return op({ op: 'focus', code: pos[1] });
    case 'item': {
      if (!pos[1]) throw usage('atrium plan item <코드> "<글>" [--who user|head] [--note "<글>"] | item <ID> [--text …] [--who …] [--note …] [--move <코드>[:<자리>]] | --rm');
      if (f.rm) return op({ op: 'itemRm', id: pos[1] });
      if (pos[2] !== undefined) return op({ op: 'itemAdd', ms: pos[1], text: pos.slice(2).join(' '), who: opt('who'), note: opt('note'), from: opt('from') });
      return op({ op: 'itemEdit', id: pos[1], text: opt('text'), who: opt('who'), note: opt('note'), move: opt('move') });
    }
    case 'check': {
      const ids = pos.slice(1).flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
      if (!ids.length) throw usage('항목 ID를 준다: atrium plan check M2.4 [M2.5 …] | --undo M2.4');
      return op({ op: f.undo ? 'uncheck' : 'check', ids });
    }
    case 'import':
      if (!pos[1] && !has('file')) throw usage('가져올 JSON 파일을 준다(- 는 표준 입력): atrium plan import <파일|-> [--replace] [--if-rev <n>] [--dry]');
      return { ...base, action: 'import', file: pos[1] || f.file, replace: !!f.replace, ifRev: has('if-rev') ? Number(f['if-rev']) : undefined, dry: !!f.dry, ...(has('new') ? { new: f.new } : {}) };
    case 'export': return { ...base, action: 'export', format: f.md ? 'md' : 'json' };
    case 'log': return { ...base, action: 'log', lines: has('lines') ? Math.max(1, Math.min(500, Number(f.lines) || 20)) : 20 };
  }
  throw usage('사용법: atrium help plan');
}

// ---------- 출력 ----------
const VIA = { pc: 'PC', remote: '휴대폰', foryou: '할 일 목록', agent: '에이전트', import: '가져오기' };
export function ago(at, now = Date.now()) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? s + '초 전' : s < 3600 ? Math.round(s / 60) + '분 전' : s < 86400 ? Math.round(s / 3600) + '시간 전' : Math.round(s / 86400) + '일 전';
}
const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); };
const cnt = (c) => c.done + '/' + c.total;
// P500: w = 그 항목의 일 상태(plan-board view의 work 칸, lane-work.mjs). 없으면 옛 줄 그대로
const WORK = { assigned: '맡김', reported: '보고됨', merging: '병합 중', merged: '병합됨', failed: '실패', cancelled: '끊김' }; // P501: 창 사전과 같은 말
export const workText = (w) => (w ? '@' + (w.to || '?') + ' ' + (WORK[w.state] || w.state) + (w.units && w.units.length > 1 ? '(일 ' + w.units.length + '개)' : '') + (w.reopened ? ' · 다시 엶 ' + w.reopened : '') : '');
function itemLine(it, w = null) { return '  [' + (it.done ? 'x' : ' ') + '] ' + pad(it.id, 6) + ' ' + pad(it.who, 5) + ' ' + it.text + (w ? '  · ' + workText(w) : '') + (it.note ? '   메모: ' + it.note.replace(/\n/g, ' ') : '') + (it.from ? '   ← ' + it.from : ''); }
// P503: 기준 한 줄. 새 칸이 없는 마일스톤에는 나오지 않는다
const CRIT = { open: '열림', pass: '통과', fail: '실패', blocked: '막힘' };
function critLine(c) {
  const ev = (c.evidence || []).map((e) => (e.kind === 'unit' ? '일 ' : '') + e.ref);
  return '  기준 ' + pad(c.id, 7) + ' [' + critLabel(c) + '] ' + (c.who === 'user' ? '(사람) ' : '') + c.text + (c.check ? '  — 확인: ' + c.check : '') + (ev.length ? '  · 근거 ' + ev.join(', ') : '') + (c.self ? '  · 스스로 확인' : '') + (c.state !== 'open' && c.by ? '  · ' + (c.by === 'user' ? '사람' : '@' + c.by) : '') + (c.note ? '  · 메모: ' + c.note : '') + (c.last ? '  · 사람의 마지막 판정: ' + CRIT[c.last.state] + (c.last.note ? '(' + c.last.note + ')' : '') : '') + (c.ready && c.ready.note && c.state === 'open' && c.who === 'user' ? '  · 요청: ' + c.ready.note : '');
}
// P507: 사람 몫 열린 기준은 요청 전 / 확인 요청(plan.mjs critLabel과 같은 말. 하네스 bin의 lib 묶음에 plan.mjs를 끌어들이지 않으려고 따로 둔다)
const critLabel = (c) => (c.who === 'user' && c.state === 'open' ? CRIT.open + '·' + (c.ready ? '확인 요청' : '요청 전') : CRIT[c.state]);
function msBlock(m, c, { focus = false, work = null } = {}) {
  const L = [];
  const cs = m.criteria || [];
  const cp = cs.filter((x) => x.state === 'pass').length;
  L.push((focus ? '지금  ' : '') + m.code + ' ' + m.title + '  ' + cnt(c) + (c.userLeft ? ' (사용자 ' + c.userLeft + ' 남음)' : '') + (cs.length ? ' · 기준 ' + cp + '/' + cs.length : '') + (m.state === 'done' ? '  ✓ 끝' : cs.length && cp === cs.length ? '  · 기준 모두 통과, 끝내기? atrium plan ms ' + m.code + ' --done' : c.allChecked ? '  · 모두 체크됨, 끝내기? atrium plan ms ' + m.code + ' --done' : ''));
  if (m.purpose) L.push('  목적: ' + m.purpose.replace(/\n/g, ' '));
  if (m.doneWhen) L.push('  끝 기준: ' + m.doneWhen.replace(/\n/g, ' '));
  for (const x of cs) L.push(critLine(x)); // P503
  if (m.closedWhy) L.push('  닫은 까닭: ' + (m.closedWhy.why || '(사람이 확인하고 닫음)') + '(통과 안 된 기준 ' + (m.closedWhy.open || []).join(', ') + ')');
  for (const it of m.items) L.push(itemLine(it, work ? work[it.id] : null));
  if (!m.items.length) L.push('  (항목 없음: atrium plan item ' + m.code + ' "<글>" --who user|head)');
  return L;
}
const metricText = (m) => m.name + ' ' + (m.now ?? '-') + ' → ' + (m.target ?? '-') + (m.unit || '');
const STATUS = { active: '진행', paused: '멈춤', done: '끝', archived: '보관' };
const ownerText = (o) => (o && o.name ? '@' + o.name + (o.open === false ? '(닫힘)' : '') : '관리자 없음');
export const laneHead = (x) => '#' + x.no + ' ' + x.name + ' · ' + ownerText(x.owner) + ' · ' + (STATUS[x.status] || x.status);
// 레인 목록 한 줄
export function laneLine(l) {
  const f = l.summary && l.summary.focus;
  return '  ' + laneHead(l) + (l.mine ? ' (너)' : '') + ' · ' + (f ? '지금 ' + f.code + ' ' + f.title + ' ' + f.done + '/' + f.total + (f.userLeft ? ' (사용자 ' + f.userLeft + ')' : '') : l.summary && l.summary.milestones.length ? 'focus 없음' : '마일스톤 없음') + (l.summary && l.summary.goal ? ' · 목표 ' + l.summary.goal : '');
}
export function listLines(x) {
  if (!x.lanes.length) return ['이 리포(' + (x.workspace || '-') + ')에는 아직 레인이 없다. 만들기: atrium plan new "<이름>"(만든 세션이 관리자)'];
  return ['레인 ' + x.lanes.length + '개(' + (x.workspace || '-') + '):', ...x.lanes.map(laneLine), '보기: atrium plan --plan <이름|번호>'];
}
export function otherLine(changes, now) {
  if (!changes || !changes.length) return null;
  const parts = changes.slice(-6).map((l) => l.summary + '(' + (l.by === 'user' ? (VIA[l.via] || l.via || '?') : '@' + l.by + (l.manager === false ? ', 관리자 아님' : '')) + ', ' + ago(l.at, now) + ')');
  return '남이 바꾼 것(지난 확인 뒤): ' + parts.join(', ') + (changes.length > 6 ? ' 외 ' + (changes.length - 6) + '개(atrium plan log)' : '');
}
// atrium plan [show] 응답 → 줄들
export function showLines(x) {
  if (x.pick) return [x.why, ...(x.lanes || []).map(laneLine)];
  const d = x.doc;
  const now = x.at || Date.now();
  const L = ['레인  ' + laneHead(x) + (x.manager ? ' (너)' : '') + (x.drive === false ? ' · 깨우기 끔' : '') + (x.stalled ? ' · 멈춤(' + (x.stalled.why === 'cap' ? '연속 상한' : '진행 없음') + ', 보드가 사람에게 알림)' : '')]; // P501
  if (!d.goal && !d.metrics.length && !d.milestones.length) { L.push('아직 비었다: atrium plan goal "<문장>" · atrium plan ms M1 "<이름>" --done-when "<끝 기준>" · atrium plan item M1 "<글>" --who user|head (atrium help plan)'); if (x.manager) L.push(LANE_GUIDE_HINT); return L; } // P504
  L.push('목표  ' + (d.goal || '(없음: atrium plan goal "<문장>")'));
  L.push(...contractLines(d, now)); // P503
  if (d.metrics.length) L.push('측정  ' + d.metrics.map(metricText).join(' · '));
  const sum = x.summary;
  const byCode = new Map(sum.milestones.map((m) => [m.code, m]));
  if (x.all) {
    for (const m of d.milestones) { L.push(''); L.push(...msBlock(m, byCode.get(m.code), { focus: m.code === d.focus, work: x.work }).map((l, i) => (i === 0 && m.code !== d.focus ? '      ' + l : l))); }
    L.push('');
    L.push('rev ' + x.rev + (x.updatedAt ? ' · ' + ago(x.updatedAt, now) + (x.updatedBy ? ' ' + (x.updatedBy === 'user' ? '사람' : '@' + x.updatedBy) : '') : ''));
  } else {
    const f = d.focus ? d.milestones.find((m) => m.code === d.focus) : null;
    if (f) { const b = msBlock(f, byCode.get(f.code), { focus: true, work: x.work }); b[0] += '  rev ' + x.rev; L.push(...b); }
    else L.push('지금  (focus 마일스톤 없음: atrium plan focus <코드>)  rev ' + x.rev);
    const others = d.milestones.filter((m) => m.code !== d.focus);
    if (others.length) L.push('다른 마일스톤  ' + others.map((m) => { const c = byCode.get(m.code); return m.code + (m.state === 'done' ? ' ✓' : ' ' + cnt(c)); }).join(' · ') + '   (atrium plan --all)');
  }
  if (x.reopened) L.push('다시 연 항목: ' + x.reopened + '번(체크된 항목에 새 일을 맡김)'); // P500
  const h = otherLine(x.otherChanges, now);
  if (h) L.push(h);
  if (!x.manager) L.push('(너는 이 레인의 관리자가 아니다. 고치라는 지시가 없으면 읽기만 한다)');
  else L.push(LANE_GUIDE_HINT); // P504
  return L;
}
// P503: 계약 덩이(하지 않는 것·지킬 것·가정·멈춤·합의). 계약도 기준도 없으면 빈 목록(옛 글 그대로)
const BOUND = { out: '하지 않는 것', must: '지킬 것', assumed: '가정' };
export function contractLines(d, now = Date.now()) {
  const bs = d.bounds || [];
  const crit = (d.milestones || []).some((m) => m.criteria && m.criteria.length);
  if (!bs.length && !d.stop && !d.agreed && !crit) return [];
  const L = [];
  for (const k of ['out', 'must', 'assumed']) {
    const xs = bs.filter((b) => b.kind === k);
    if (xs.length) L.push(BOUND[k] + '  ' + xs.map((b) => b.id + ' ' + b.text + (b.why ? '(까닭: ' + b.why + ')' : '') + (b.vetoed ? ' [사람이 거부' + (b.vetoed.note ? ': ' + b.vetoed.note : '') + ']' : '')).join(' · '));
  }
  if (d.stop) L.push('끝내는 때  ' + d.stop);
  L.push('합의  ' + (d.agreed ? '함 ' + ago(d.agreed.at, now) + (d.agreed.rev ? '(rev ' + d.agreed.rev + ')' : '') : '전(atrium plan propose로 사람에게 묻는다)'));
  return L;
}
const notManager = (x) => (x.manager === false ? ['(관리자 아님: 이 레인의 관리자는 ' + (x.lane && x.lane.owner ? '@' + x.lane.owner : '없음') + '. 바뀜 기록에 관리자 아님으로 남았다)'] : []);
// 쓰기 응답 → 줄들. req: 보낸 요청
export function writeLines(x, req) {
  if (req.action === 'new') return ['레인 #' + x.plan.no + ' ' + x.plan.name + ' 만듦 · 관리자 ' + ownerText(x.plan.owner) + '. 다음: atrium plan goal "<문장>" --plan ' + x.plan.name + ' · atrium plan ms M1 "<이름>" --plan ' + x.plan.name, LANE_GUIDE_HINT]; // P504
  if (req.action === 'owner') return ['#' + x.plan.no + ' ' + x.plan.name + ' ' + x.log[0] + ' · rev ' + x.rev, ...(x.staleAgree && x.staleAgree.length ? ['관리자가 바뀌어 열린 합의 카드 #' + x.staleAgree.join(', #') + '을 닫았다. 새 관리자가 atrium plan propose로 사람에게 다시 묻는다'] : []), ...notManager(x), ...(x.mine ? [LANE_GUIDE_HINT] : [])]; // P504: 넘겨받았으면
  if (req.action === 'status') return ['#' + x.plan.no + ' ' + x.plan.name + ' ' + x.log[0] + ' · rev ' + x.rev, ...weakLines(x), ...notManager(x)];
  if (req.action === 'drive') return ['#' + x.plan.no + ' ' + x.plan.name + ' 깨우기 ' + (x.drive ? '켬' : '끔') + (x.changed ? '' : '(그대로)') + (x.plan.stalled ? ' · 멈춤(' + (x.plan.stalled.why === 'cap' ? '연속 상한' : '진행 없음') + ')' : ''), ...notManager(x)]; // P501
  const op = (req.ops && req.ops[0]) || {};
  const ch = (x.changed && x.changed[0]) || {};
  const rev = ' · rev ' + x.rev;
  const L = [];
  const msC = (c) => c.code + ' ' + c.done + '/' + c.total;
  if (op.op === 'check' || op.op === 'uncheck') {
    const on = op.op === 'check';
    const did = ch.items.filter((i) => i.changed).map((i) => i.id), same = ch.items.filter((i) => !i.changed).map((i) => i.id);
    L.push((did.length ? did.join(', ') + (on ? ' 체크함' : ' 체크 풂') : '바뀐 것 없음') + ' · ' + ch.milestones.map(msC).join(' · ') + rev);
    if (same.length) L.push(same.join(', ') + (on ? '은 이미 체크돼 있었다' : '은 체크돼 있지 않았다'));
    for (const m of ch.milestones) if (on && m.allChecked) L.push(m.code + ' 항목이 모두 체크됐다. 끝 기준을 확인하고 닫으려면: atrium plan ms ' + m.code + ' --done');
    return [...L, ...notManager(x)];
  }
  if (op.op === 'itemAdd') return [ch.id + ' 더함(' + ch.who + ') · ' + ch.ms + ' ' + ch.done + '/' + ch.total + rev, ...notManager(x)];
  if (op.op === 'msDone' || op.op === 'msReopen') return [ch.code + (op.op === 'msDone' ? ' 끝냄' : ' 다시 엶') + ' · ' + ch.done + '/' + ch.total + rev, ...(ch.forced ? ['통과 안 된 기준 ' + ch.forced.open.join(', ') + '을 두고 닫았다(까닭이 기록에 남았다)'] : []), ...weakLines(x), ...notManager(x)];
  L.push((x.log && x.log.length ? x.log.join(' · ') : '바뀐 것 없음') + rev);
  if (ch.renamed && Object.keys(ch.renamed).length) L.push('바뀐 항목 ID: ' + Object.entries(ch.renamed).map(([a, b]) => a + ' → ' + b).join(', '));
  if (op.op === 'ms' && ch.created && x.plan && x.plan.doc.focus === ch.code) L.push(ch.code + '가 지금(focus) 마일스톤이다. 항목: atrium plan item ' + ch.code + ' "<글>" --who user|head');
  if (op.op === 'crit' && ch.who === 'user') L.push(ch.id + '은 사람이 확인한다. 볼 것이 준비되면 atrium plan ready ' + ch.id + ' --note "<무엇을 어디서 보면 되나>"로 요청한다(그때 사람에게 묻는다).'); // P507
  if (op.op === 'ready' && !op.undo && ch.changed) L.push(ch.id + ' 확인을 사람에게 요청했다' + (ch.focus ? '(사람의 할 일 목록과 목표 판에 뜬다)' : '(' + ch.ms + '가 focus 마일스톤이 되면 사람에게 뜬다)') + '. 사람의 답은 레인 관리자에게 바뀜으로 간다.');
  if (op.op === 'ready' && op.undo && !ch.changed) L.push(ch.id + '에는 확인 요청이 없었다.');
  return [...L, ...weakLines(x), ...notManager(x)];
}
// P503: 약해진 계약 카드
const weakLines = (x) => [...(x.weakened ? ['계약을 약하게 하는 변경이라 사람에게 카드를 남겼다(카드 #' + x.weakened.card + (x.weakened.merged ? ', 이번 턴의 카드에 더함' : '') + ')'] : []),
  ...(x.staleAgree && x.staleAgree.length ? ['계약이 바뀌어 열린 합의 카드 #' + x.staleAgree.join(', #') + '을 닫았다. 사람에게 다시 묻으려면 atrium plan propose'] : [])];
// P503: atrium plan propose
export function proposeLines(x) {
  return ['#' + x.plan.no + ' ' + x.plan.name + ' 합의 카드를 사람에게 남겼다(카드 #' + x.card + ', rev ' + x.rev + (x.clipped ? ', 글이 길어 줄였다: 사람은 레인을 열어 본다' : '') + (x.replaced && x.replaced.length ? ', 앞 카드 #' + x.replaced.join(', #') + ' 닫음' : '') + '). 답(합의 | 고칠 것이 있다)은 너에게 온다. 합의 전에도 막는 것은 없다.', ...notManager(x)];
}
export function importLines(x) {
  const c = x.counts;
  const what = '목표 ' + c.goal + ' · 측정값 ' + c.metrics + ' · 마일스톤 ' + c.milestones + '(항목 ' + c.items + ', 사용자 ' + c.user + ', 체크됨 ' + c.checked + ')' + (c.focus ? ' · focus ' + c.focus : '');
  if (x.dry) return ['가져오기 미리보기(바꾸지 않음): ' + what,
    x.newLane ? '새 레인 "' + x.newLane + '"으로 만든다. 쓰려면 --dry 없이 다시 친다'
      : x.current ? '레인에 이미 계획이 있다(rev ' + x.current.rev + ', 마일스톤 ' + x.current.milestones + ', 항목 ' + x.current.items + '). 덮어쓰려면 --replace로 다시 친다(먼저 atrium plan export로 받아 둔다)' : '레인이 비어 있다. 쓰려면 --dry 없이 다시 친다'];
  return ['가져왔다' + (x.created ? '(새 레인 #' + x.plan.no + ' ' + x.plan.name + ')' : x.replaced ? '(덮어씀)' : '') + ': ' + what + ' · rev ' + x.rev, ...weakLines(x), ...notManager(x)];
}
export function logLines(x, now = Date.now()) {
  if (!x.rows.length) return ['바뀜 기록이 없다.'];
  return [...x.rows].reverse().map((l) => pad(ago(l.at, now), 7) + ' ' + (l.by === 'user' ? '사람' : '@' + l.by) + '(' + (VIA[l.via] || l.via || '?') + (l.manager === false ? ', 관리자 아님' : '') + ') ' + l.summary + '  rev ' + l.rev);
}
// atrium me: 내가 관리하는 레인 줄들
export function meLines(list) {
  if (!list || !list.length) return [];
  return list.map((p) => 'plan: #' + p.no + ' ' + p.name + (p.status !== 'active' ? '(' + (STATUS[p.status] || p.status) + ')' : '') + ' · ' + (p.focus ? p.focus + ' ' + (p.title || '') + ' ' + p.done + '/' + p.total + (p.userLeft ? ' (사용자 ' + p.userLeft + ')' : '') : 'focus 없음') + ' · 너는 관리자 → atrium plan --plan ' + p.name);
}
