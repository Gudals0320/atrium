// 마크다운 → 그리기 쉬운 나무(P6c: 출력 보기 I1, 메모 노드 I3). 라이브러리 없이 자주 쓰는 것만 읽는다.
// 블록: 제목(#), 문단, 코드 블록(```), 인용(>), 목록(-, *, +, 1.)과 할 일 상자([ ], [x]), 표(| a | b |), 가로줄(---).
// 줄 안: `코드`, **굵게**, *기울임*, ~~지움~~, [글](주소). HTML은 글자 그대로 둔다(그리는 쪽이 React라 끼워 넣지 않는다).
// 결과: 블록 배열. 줄 안 값은 글(string) 또는 { t: 'code' | 'b' | 'i' | 's' | 'a', c?, text?, href? } 배열이다.

const FENCE = /^\s{0,3}(```+|~~~+)\s*([\w+-]*)\s*$/;
const MATH_OPEN = /^\s{0,3}\$\$\s*$/;
const MATH_ONE = /^\s{0,3}\$\$((?:(?!\$\$).)+)\$\$\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const BULLET = /^(\s*)([-*+])\s+(.*)$/;
const ORDERED = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

// 표의 둘째 줄인가: 줄표는 하나여도 된다(|:-:|-|). 줄표가 하나씩뿐이면 칸 수가 머리줄과 같아야 한다(글 다음의 '-' 한 줄을 표로 읽지 않게)
const isTable = (head, sep) => head.includes('|') && sep !== undefined && TABLE_SEP.test(sep) && (/--/.test(sep) || (sep.includes('|') && splitRow(head).length === splitRow(sep).length));
const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

export function parseMarkdown(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const isBlockStart = (l) => FENCE.test(l) || MATH_OPEN.test(l) || MATH_ONE.test(l) || HEADING.test(l) || HR.test(l) || QUOTE.test(l) || BULLET.test(l) || ORDERED.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = line.match(FENCE))) {
      const close = m[1][0] === '`' ? /^\s{0,3}```+\s*$/ : /^\s{0,3}~~~+\s*$/;
      const body = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) body.push(lines[i++]);
      i++; // 닫는 줄(없으면 끝까지)
      out.push({ t: 'code', lang: m[2] || '', text: body.join('\n') });
      continue;
    }
    if ((m = line.match(MATH_ONE)) && m[1].trim()) { out.push({ t: 'math', text: m[1].trim(), display: true }); i++; continue; }
    if (MATH_OPEN.test(line)) {
      let j = i + 1;
      while (j < lines.length && !MATH_OPEN.test(lines[j])) j++;
      if (j < lines.length) {
        const body = lines.slice(i + 1, j).join('\n').trim();
        i = j + 1;
        if (body) out.push({ t: 'math', text: body, display: true });
        continue;
      }
    }
    if ((m = line.match(HEADING))) { out.push({ t: 'h', level: m[1].length, c: inline(m[2]) }); i++; continue; }
    if (HR.test(line)) { out.push({ t: 'hr' }); i++; continue; }
    if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && lines[i].trim() && (m = lines[i].match(QUOTE))) { body.push(m[1]); i++; }
      out.push({ t: 'quote', c: parseMarkdown(body.join('\n')) });
      continue;
    }
    if (BULLET.test(line) || ORDERED.test(line)) {
      const ordered = !BULLET.test(line);
      const re = ordered ? ORDERED : BULLET;
      const first = line.match(re);
      const base = first[1].length;
      const items = [];
      while (i < lines.length) {
        const l = lines[i];
        const im = l.match(re);
        if (im && im[1].length <= base + 1) {
          let text = im[3], checked = null;
          const task = text.match(/^\[([ xX])\]\s+(.*)$/);
          if (task) { checked = task[1] !== ' '; text = task[2]; }
          items.push({ c: inline(text), checked, sub: [] });
          i++;
          continue;
        }
        // 들여 쓴 줄: 앞 항목의 하위 목록이나 이어지는 글
        if (l.trim() && /^\s+/.test(l) && items.length && (l.match(/^\s*/)[0].length > base)) {
          const sub = [];
          while (i < lines.length && lines[i].trim() && lines[i].match(/^\s*/)[0].length > base) sub.push(lines[i++].slice(base + 2));
          items[items.length - 1].sub.push(...parseMarkdown(sub.join('\n')));
          continue;
        }
        break;
      }
      out.push({ t: ordered ? 'ol' : 'ul', start: ordered ? Number(first[2]) : 1, items });
      continue;
    }
    if (isTable(line, lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : null));
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitRow(lines[i++]));
      out.push({ t: 'table', head: head.map(inline), align, rows: rows.map((r) => head.map((_, k) => inline(r[k] || ''))) });
      continue;
    }
    // 문단: 빈 줄이나 다른 블록이 나올 때까지
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i]) && !isTable(lines[i], lines[i + 1])) para.push(lines[i++].trim());
    out.push({ t: 'p', c: inline(para.join('\n')) });
  }
  return out;
}

// 줄 안 꾸밈. 코드 안은 그대로 둔다
export function inline(text) {
  const s = String(text ?? '');
  const out = [];
  let buf = '';
  const flush = () => { if (buf) { out.push(buf); buf = ''; } };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && /[\\`*_~[\]()#|>$-]/.test(s[i + 1])) { buf += s[i + 1]; i += 2; continue; }
    if (ch === '`') {
      const n = s.slice(i).match(/^`+/)[0].length;
      const end = s.indexOf('`'.repeat(n), i + n);
      if (end > 0) { flush(); out.push({ t: 'code', text: s.slice(i + n, end).replace(/^ (.*) $/, '$1') }); i = end + n; continue; }
    }
    // 줄 안 수식: $$...$$와 $...$. 금액($5, $10~20, $100 and $200)을 수식으로 오인하지 않도록 앞뒤 공백·숫자 경계를 지킨다
    if (ch === '$' && s[i + 1] === '$') {
      let end = i + 2;
      while (end < s.length - 1) {
        if (s[end] === '\\') { end += 2; continue; }
        if (s[end] === '$' && s[end + 1] === '$') break;
        end++;
      }
      if (end < s.length - 1 && s[end] === '$' && s[end + 1] === '$') {
        const body = s.slice(i + 2, end).trim();
        if (body) { flush(); out.push({ t: 'math', text: body, display: true }); i = end + 2; continue; }
      }
    }
    if (ch === '$' && s[i + 1] && s[i + 1] !== '$' && !/\s/.test(s[i + 1]) && !/\d/.test(s[i - 1] || '')) {
      let end = i + 1, found = -1;
      while (end < s.length) {
        if (s[end] === '\n') break;
        if (s[end] === '\\' && end + 1 < s.length) { end += 2; continue; }
        if (s[end] === '$') { found = end; break; }
        end++;
      }
      if (found > i + 1 && !/\s/.test(s[found - 1]) && !/\d/.test(s[found + 1] || '')) {
        flush(); out.push({ t: 'math', text: s.slice(i + 1, found), display: false }); i = found + 1; continue;
      }
    }
    if ((ch === '*' || ch === '_') && s[i + 1] === ch) {
      const end = s.indexOf(ch + ch, i + 2);
      if (end > i + 2) { flush(); out.push({ t: 'b', c: inline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    }
    if (ch === '~' && s[i + 1] === '~') {
      const end = s.indexOf('~~', i + 2);
      if (end > i + 2) { flush(); out.push({ t: 's', c: inline(s.slice(i + 2, end)) }); i = end + 2; continue; }
    }
    if ((ch === '*' || ch === '_') && s[i + 1] && s[i + 1] !== ' ' && !(ch === '_' && /\w/.test(s[i - 1] || ''))) {
      const end = s.indexOf(ch, i + 1);
      if (end > i + 1 && s[end - 1] !== ' ' && !(ch === '_' && /\w/.test(s[end + 1] || ''))) { flush(); out.push({ t: 'i', c: inline(s.slice(i + 1, end)) }); i = end + 1; continue; }
    }
    if (ch === '[') {
      const m = s.slice(i).match(/^\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/);
      if (m) { flush(); out.push({ t: 'a', c: inline(m[1]), href: m[2] }); i += m[0].length; continue; }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

// 할 일 상자 n번째(문서 안 차례, 0부터)의 표시를 바꾼 글. 코드 블록 안은 세지 않는다
export function toggleTask(src, n, checked) {
  const lines = String(src ?? '').split('\n');
  let k = 0, fence = null, math = false;
  for (let i = 0; i < lines.length; i++) {
    const f = lines[i].match(/^\s{0,3}(```|~~~)/);
    if (f && !math) { fence = fence ? (fence === f[1] ? null : fence) : f[1]; continue; }
    if (fence) continue;
    if (MATH_OPEN.test(lines[i])) {
      if (math) { math = false; continue; }
      if (lines.slice(i + 1).some((l) => MATH_OPEN.test(l))) { math = true; continue; }
    }
    if (math) continue;
    const m = lines[i].match(/^((?:\s*>)*\s*(?:[-*+]|\d{1,9}[.)])\s+\[)[ xX](\]\s)/);
    if (!m) continue;
    if (k++ === n) { lines[i] = m[1] + (checked ? 'x' : ' ') + lines[i].slice(m[1].length + 1); return lines.join('\n'); }
  }
  return lines.join('\n');
}

// 제목 대신 쓴 굵은 줄인가(읽기 화면). b: 맨 바깥 문단, more: 같은 답에서 뒤에 블록이 더 있는가 → { head, rest } | null
// 문단 전체나 첫 줄이 통째로 굵고 뒤에 글이 이어질 때만. 뒤가 없으면(쓰는 중인 끝줄 포함) 아직 정하지 않는다.
// 같은 줄에 글이 붙은 것("**남은 것:** …"), 60자를 넘는 것, 문장으로 끝나는 것은 강조다. 굵은 글 뒤의 쌍점은 제목에 넣는다
export const BOLD_HEAD_MAX = 60, BOLD_SENTENCE_MAX = 40;
const HEADED = new Set(['ul', 'ol', 'table', 'code', 'math']);
const SENTENCE_END = /(?:[.!?。！？…]|니다|[어아여해에예세네]요)$/;
export function boldHead(b, more, next = null) {
  if (!b || b.t !== 'p' || !b.c.length || b.c[0].t !== 'b') return null;
  const tail = b.c.slice(1), first = typeof tail[0] === 'string' ? tail[0].match(/^([:：]?)[ \t]*(?:\n|$)/) : null;
  if (tail.length && (!first || (!first[0].endsWith('\n') && tail.length > 1))) return null;
  const after = first ? tail[0].slice(first[0].length) : '', rest = [...(after ? [after] : []), ...tail.slice(1)];
  const text = plainText([b.c[0]]);
  if (/\n/.test(text) || text.trim().length > BOLD_HEAD_MAX || !/[\p{L}\p{N}]/u.test(text)) return null;
  // 문장("이렇게 고치겠습니다")은 홀로 한 문단이고 바로 뒤가 목록·표·코드일 때만 제목이다. 보통 문단이 이어지면 강조다
  if (SENTENCE_END.test(text.trim().replace(/[\s:："'”’)\]]+$/, '')) && (rest.length || text.trim().length > BOLD_SENTENCE_MAX || !HEADED.has(next && next.t))) return null;
  if (!rest.length && !more) return null;
  return { head: first && first[1] ? [b.c[0], first[1]] : [b.c[0]], rest };
}

// 나무에서 글만(시험, 미리 보기 한 줄)
export function plainText(nodes) {
  const one = (n) => (typeof n === 'string' ? n : n.text != null ? n.text : n.c ? (Array.isArray(n.c) ? n.c.map(one).join('') : '') : n.items ? n.items.map((it) => it.c.map(one).join('')).join('\n') : '');
  return [].concat(nodes).map(one).join('\n');
}
