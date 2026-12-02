// P431: README 데모 그림에 실제 계정 정보가 찍히지 않게 하는 도구(p273-readme-shots.mjs가 쓴다)
// 1) 데모 판 Claude 세션의 사용자 상태 줄: 판이 부르는 "사용자 상태 줄 명령"을 이 데모 명령으로 바꾼다(ATRIUM_CLAUDE_USER_SETTINGS).
//    모델 이름과 그 세션의 비용만 찍고 계정 사용률(rate_limits)은 찍지 않는다.
// 2) Claude Code 시작 배너처럼 Claude Code가 직접 찍는 계정 글(요금제 이름 등)은 찍기 직전 창 안 xterm 칸을 지운다(바탕색으로 덮기).
//    판·터미널 서버의 화면은 바꾸지 않고, 찍는 브라우저의 xterm만 바꾼다.

// 상태 줄 입력(JSON) → 한 줄. 계정 사용률·메일·조직은 넣지 않는다
export function demoStatusLine(j) {
  const o = j && typeof j === 'object' ? j : {};
  const m = o.model && typeof o.model === 'object' ? (o.model.display_name || o.model.id) : (typeof o.model === 'string' ? o.model : null);
  const parts = [String(m || 'Claude')];
  const c = o.cost && typeof o.cost.total_cost_usd === 'number' && Number.isFinite(o.cost.total_cost_usd) ? o.cost.total_cost_usd : null;
  if (c != null) parts.push('Cost $' + c.toFixed(3));
  return parts.join(' | ');
}

// 데모 상태 줄 명령 파일(.cjs, node 내장만): 표준 입력 JSON → demoStatusLine
export function demoStatusLineSource() {
  return [
    '// README 데모 판의 사용자 상태 줄(P431, p273-readme-shots.mjs가 만든다): 모델 이름과 비용만, 계정 사용률은 찍지 않는다',
    'const demoStatusLine = ' + demoStatusLine.toString() + ';',
    "let s = '';",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', (d) => { s += d; });",
    "process.stdin.on('end', () => { let j = null; try { j = JSON.parse(s); } catch {} process.stdout.write(demoStatusLine(j)); });",
    '',
  ].join('\n');
}

// 판이 읽을 데모 사용자 설정(statusLine만)
export function demoUserSettings(node, script) {
  const fwd = (p) => String(p).replace(/\\/g, '/');
  return { statusLine: { type: 'command', command: '"' + fwd(node) + '" "' + fwd(script) + '"' } };
}

// 터미널에 보이면 안 되는 계정 글
export const PLAN = /\bClaude (?:Pro|Max|Ultra|Team|Enterprise)\b(?:\s*\([^)]*\))?|\bAPI Usage Billing\b/g;
export const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
export const RATE = /\b(?:Usage\s+)?(?:5h|1W|7d|Week(?:ly)?)\s*[:=]?\s*\d+(?:\.\d+)?\s*%/gi; // 실제 사용률(판의 위 알약은 지어낸 값이라 DOM이고 여기 없다)
export const WELCOME = /Welcome back[ ,]+([^!\n]+)!/g; // 배너의 사람 이름
// P437: Claude Code가 터미널에 찍는 계정 한도 안내("You've used 49% of your weekly limit · resets Wed 12am (Asia/Seoul) …")는 줄 끝까지,
//   줄이 접혀 다음 줄로 넘어간 시간대 "(Area/City)"도 지운다
export const LIMIT = /You[\u2019']ve used \d+(?:\.\d+)?% of your[^\n]*|\b\d+(?:\.\d+)?% of your (?:weekly|daily|session|5-hour|monthly|Opus|Sonnet|usage)[^\n]*|\bresets? [^\n]*\([A-Z][A-Za-z_]+\/[A-Z][A-Za-z_\/+-]+\)[^\n]*/g;
export const TZ = /\([A-Z][a-z]+\/[A-Z][A-Za-z_]+(?:\/[A-Z][A-Za-z_]+)?\)/g;

// 보이는 줄들(한 글자 = 한 칸) → 지울 자리 [{ row, start, end, why }] (end는 칸 끝, 안 포함)
export function accountSpans(lines) {
  const out = [];
  const add = (row, start, end, why) => {
    while (end > start && lines[row][end - 1] === ' ') end--;
    if (end > start && !out.some((x) => x.row === row && x.start <= start && x.end >= end)) out.push({ row, start, end, why });
  };
  lines.forEach((ln, row) => {
    // 배너: "Claude Code vX" 아래 세 줄 안의 "모델 · 요금제(· 조직)" 줄은 첫 " · "부터 끝까지 지운다
    if (/Claude Code v\d/.test(ln)) {
      for (let k = row + 1; k <= row + 3 && k < lines.length; k++) {
        const at = lines[k].indexOf(' · ');
        if (at >= 0 && !/[\\/]/.test(lines[k].slice(at))) { add(k, at, lines[k].length, 'banner-plan'); break; }
      }
    }
    for (const [re, why] of [[PLAN, 'plan'], [MAIL, 'mail'], [RATE, 'rate'], [LIMIT, 'limit'], [TZ, 'tz']]) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(ln)); ) add(row, m.index, m.index + m[0].length, why);
    }
    WELCOME.lastIndex = 0;
    for (let m; (m = WELCOME.exec(ln)); ) { const s = m.index + m[0].indexOf(m[1]); add(row, s, s + m[1].length, 'name'); }
  });
  return out.sort((a, b) => a.row - b.row || a.start - b.start);
}

// 페이지 안: 붙은 xterm마다 보이는 줄을 칸 단위 글로 → [{ id, rows, cols, lines, canMask }]
export function readTerms() {
  const terms = (window.__mt && window.__mt.terms) || (window.__mtMobileTerm && window.__mtMobileTerm.terms) || new Map();
  const res = [];
  for (const [id, term] of terms) {
    const b = term.buffer && term.buffer.active;
    if (!b) continue;
    const lines = [];
    for (let i = 0; i < term.rows; i++) {
      const line = b.getLine(b.viewportY + i);
      let s = '';
      for (let x = 0; x < term.cols; x++) {
        const c = line && line.getCell(x);
        if (!c || c.getWidth() === 0) { s += ' '; continue; }
        const ch = c.getChars();
        s += !ch ? ' ' : ch.length === 1 ? ch : '\u25a1';
      }
      lines.push(s);
    }
    res.push({ id, rows: term.rows, cols: term.cols, lines, canMask: b.viewportY === b.baseY });
  }
  return res;
}

// 페이지 안: [{ id, spans }] → 그 칸을 기본 바탕의 빈칸으로 덮는다(커서·글자 속성은 되돌린다)
export async function eraseSpans(list) {
  const terms = (window.__mt && window.__mt.terms) || (window.__mtMobileTerm && window.__mtMobileTerm.terms) || new Map();
  let n = 0;
  for (const { id, spans } of list) {
    const term = terms.get(id);
    if (!term) continue;
    let d = '';
    for (const s of spans) d += '\x1b7\x1b[0m\x1b[' + (s.row + 1) + ';' + (s.start + 1) + 'H' + ' '.repeat(s.end - s.start) + '\x1b8';
    if (d) { await new Promise((r) => term.write(d, r)); n += spans.length; }
  }
  return n;
}

// 찍기 직전에 부른다: 지우고 다시 읽어 남은 것이 없음을 확인한다 → 지운 자리 목록(기록용). 남으면 던진다
export async function maskAccount(page, scene, { names = {} } = {}) {
  const before = await page.evaluate(readTerms);
  const plan = before.map((t) => ({ id: t.id, canMask: t.canMask, spans: accountSpans(t.lines) })).filter((t) => t.spans.length);
  const blocked = plan.filter((t) => !t.canMask);
  if (blocked.length) throw new Error(scene + ': 스크롤된 터미널의 계정 글은 덮을 수 없다 ' + blocked.map((t) => names[t.id] || t.id).join(','));
  if (plan.length) await page.evaluate(eraseSpans, plan.map(({ id, spans }) => ({ id, spans })));
  await new Promise((r) => setTimeout(r, 250));
  const after = await page.evaluate(readTerms);
  const left = after.flatMap((t) => accountSpans(t.lines).map((s) => ({ id: t.id, ...s })));
  if (left.length) throw new Error(scene + ': 덮은 뒤에도 계정 글이 남았다 ' + JSON.stringify(left));
  return { scene, terms: after.length, masked: plan.flatMap((t) => t.spans.map((s) => ({ session: names[t.id] || t.id, row: s.row, col: s.start, len: s.end - s.start, why: s.why }))) };
}
