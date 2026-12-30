// 가벼운 내장 LaTeX → MathML 나무 변환기(외부 라이브러리·네트워크·폰트 의존 없음).
// Markdown.jsx가 React MathML 요소(<math>, <mrow>, <mi>, <mn>, <mo>, <msup>, <msub>, <msubsup>, <mfrac>, <msqrt>, <mroot>, <mover>, <munder>, <munderover>, <mtable> 등)로 그린다.
// 순수 함수(단위 시험 app/test/math-lib.test.mjs). 알 수 없는 명령이나 닫히지 않은 괄호에서도 예외를 던지지 않는다.

const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  omicron: 'ο', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ',
  upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ',
  Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};

const OPS = {
  pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗', star: '⋆', circ: '∘', bullet: '•',
  oplus: '⊕', otimes: '⊗', odot: '⊙',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡',
  sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', prec: '≺', succ: '≻',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦', implies: '⟹', iff: '⟺',
  uparrow: '↑', downarrow: '↓',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  cup: '∪', cap: '∩', setminus: '∖',
  forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬', land: '∧', lor: '∨',
  top: '⊤', bot: '⊥', vdash: '⊢', models: '⊨',
  perp: '⊥', parallel: '∥', angle: '∠', triangle: '△', square: '□', diamond: '⋄',
  dagger: '†', ddagger: '‡', mid: '∣', lvert: '|', rvert: '|', lVert: '‖', rVert: '‖',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  colon: ':',
};

const SYMS = {
  infty: '∞', partial: '∂', nabla: '∇', emptyset: '∅', varnothing: '∅',
  prime: '′', degree: '°', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', wp: '℘',
};

const BIG_OPS = {
  sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
  bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂',
};
const BIG_UNDER = new Set(['sum', 'prod', 'coprod', 'bigcup', 'bigcap', 'bigoplus', 'bigotimes', 'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'arg', 'det', 'gcd']);

const FUNCS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'lg', 'exp', 'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf',
  'arg', 'det', 'dim', 'ker', 'deg', 'gcd', 'Pr', 'hom', 'mod', 'bmod', 'pmod',
]);

const ACCENTS = {
  hat: '^', widehat: '^', bar: '¯', overline: '¯', vec: '→', tilde: '~', widetilde: '~', dot: '˙', ddot: '¨',
};

const SPACES = { ',': '0.17em', ':': '0.22em', ';': '0.28em', '!': '-0.17em', ' ': '0.25em', quad: '1em', qquad: '2em' };
const ESCAPED = { '{': '{', '}': '}', '%': '%', '$': '$', _: '_', '&': '&', '#': '#', '|': '‖' };

const CALLIGRAPHIC = {
  A: '𝒜', B: 'ℬ', C: '𝒞', D: '𝒟', E: 'ℰ', F: 'ℱ', G: '𝒢', H: 'ℋ', I: 'ℐ', J: '𝒥', K: '𝒦', L: 'ℒ', M: 'ℳ',
  N: '𝒩', O: '𝒪', P: '𝒫', Q: '𝒬', R: 'ℛ', S: '𝒮', T: '𝒯', U: '𝒰', V: '𝒱', W: '𝒲', X: '𝒳', Y: '𝒴', Z: '𝒵',
};
const BLACKBOARD = {
  A: '𝔸', B: '𝔹', C: 'ℂ', D: '𝔻', E: '𝔼', F: '𝔽', G: '𝔾', H: 'ℍ', I: '𝕀', J: '𝕁', K: '𝕂', L: '𝕃', M: '𝕄',
  N: 'ℕ', O: '𝕆', P: 'ℙ', Q: 'ℚ', R: 'ℝ', S: '𝕊', T: '𝕋', U: '𝕌', V: '𝕍', W: '𝕎', X: '𝕏', Y: '𝕐', Z: 'ℤ',
};

const ENV_FENCE = {
  matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'],
  vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''],
  aligned: ['', ''], align: ['', ''], 'align*': ['', ''], gather: ['', ''], 'gather*': ['', ''],
};

const el = (tag, children, attrs) => ({ tag, ...(attrs ? { attrs } : {}), ...(typeof children === 'string' ? { text: children } : { children }) });
const wrapRow = (nodes) => (nodes.length === 1 ? nodes[0] : el('mrow', nodes));

function mapChars(node, map) {
  if (!node) return node;
  if (node.text != null) return { ...node, text: [...node.text].map((c) => map[c] || c).join('') };
  return node.children ? { ...node, children: node.children.map((c) => mapChars(c, map)) } : node;
}

function applyVariant(node, variant) {
  if (!node) return node;
  if (node.tag === 'mi' || node.tag === 'mn' || node.tag === 'mtext') {
    return { ...node, attrs: { ...(node.attrs || {}), mathvariant: variant } };
  }
  return node.children ? { ...node, children: node.children.map((c) => applyVariant(c, variant)) } : node;
}

function tokenize(src) {
  const s = String(src ?? ''), out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '\\') {
      if (i + 1 >= s.length) { i++; continue; }
      const next = s[i + 1];
      if (next === '\\') { out.push({ t: 'cmd', v: '\\' }); i += 2; continue; }
      if (/[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
        out.push({ t: 'cmd', v: s.slice(i + 1, j), rawEnd: j });
        i = j;
        continue;
      }
      out.push({ t: 'cmd', v: next, rawEnd: i + 2 });
      i += 2;
      continue;
    }
    if (ch === '{' || ch === '}' || ch === '^' || ch === '_' || ch === '&' || ch === '[' || ch === ']' || ch === "'") {
      out.push({ t: ch, v: ch, pos: i });
      i++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && /[0-9.]/.test(s[j])) j++;
      out.push({ t: 'num', v: s.slice(i, j) });
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      out.push({ t: 'id', v: ch });
      i++;
      continue;
    }
    out.push({ t: 'op', v: ch });
    i++;
  }
  return out;
}

// \text{...} 같은 원본 글자 인자 읽기(빈칸 보존)
function readRawGroup(src, startIdx) {
  let i = startIdx;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '{') return null;
  let depth = 0, out = '';
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '\\' && j + 1 < src.length) {
      const n = src[j + 1];
      if (n === '\\' || n === '{' || n === '}' || n === '$' || n === '%' || n === '_' || n === '&' || n === '#') { out += n; j++; continue; }
    }
    if (c === '{') { if (depth > 0) out += c; depth++; }
    else if (c === '}') { depth--; if (depth === 0) return { text: out, end: j + 1 }; out += c; }
    else out += c;
  }
  return { text: out, end: src.length };
}

const MAX_DEPTH = 64;

export function parseLatex(src, display = false) {
  const raw = String(src ?? '').trim();
  const toks = tokenize(raw);
  let pos = 0;
  let depth = 0;

  const peek = () => toks[pos] || null;
  const take = () => toks[pos++] || null;

  function parseList(stop = null) {
    if (depth >= MAX_DEPTH) {
      const rest = [];
      while (pos < toks.length && !(stop && stop(peek()))) { const tk = take(); if (tk) rest.push(el('mtext', tk.v)); }
      return rest;
    }
    depth++;
    const nodes = [];
    try {
      while (pos < toks.length) {
        const tk = peek();
        if (stop && stop(tk)) break;
        const n = parseScript();
        if (n) nodes.push(n);
      }
    } finally { depth--; }
    return nodes;
  }

  function parseArg() {
    const tk = peek();
    if (!tk) return el('mrow', []);
    if (tk.t === '{') {
      take();
      const inner = parseList((x) => x.t === '}');
      if (peek() && peek().t === '}') take();
      return wrapRow(inner);
    }
    return parseAtom() || el('mrow', []);
  }

  function parseOptionalBracket() {
    if (!peek() || peek().t !== '[') return null;
    take();
    const inner = parseList((x) => x.t === ']');
    if (peek() && peek().t === ']') take();
    return wrapRow(inner);
  }

  function parseScript() {
    let base = parseAtom();
    if (!base) return null;
    let sub = null, sup = null, limitMode = null;
    while (peek()) {
      const p = peek();
      if (p.t === 'cmd' && (p.v === 'limits' || p.v === 'nolimits')) { take(); limitMode = p.v === 'limits'; continue; }
      if (p.t !== '_' && p.t !== '^' && p.t !== "'") break;
      const tk = take();
      if (tk.t === "'") {
        let primes = '′';
        while (peek() && peek().t === "'") { take(); primes += '′'; }
        const pNode = el('mo', primes);
        sup = sup ? el('mrow', [sup, pNode]) : pNode;
      } else if (tk.t === '_') {
        sub = parseArg();
      } else {
        const nextSup = parseArg();
        sup = sup ? el('mrow', [sup, nextSup]) : nextSup;
      }
    }
    if (!sub && !sup) return base;
    const under = limitMode != null ? limitMode : (display && base._bigUnder);
    const cleanBase = base._bigUnder ? { tag: base.tag, ...(base.attrs ? { attrs: base.attrs } : {}), ...(base.text != null ? { text: base.text } : { children: base.children }) } : base;
    if (sub && sup) return el(under ? 'munderover' : 'msubsup', [cleanBase, sub, sup]);
    if (sub) return el(under ? 'munder' : 'msub', [cleanBase, sub]);
    return el(under ? 'mover' : 'msup', [cleanBase, sup]);
  }

  function readDelim() {
    const tk = take();
    if (!tk) return '';
    if (tk.t === 'cmd') return ESCAPED[tk.v] || OPS[tk.v] || '';
    if (tk.v === '.') return '';
    return tk.v;
  }

  function parseEnv(name) {
    const rows = [];
    let cells = [], cur = [];
    while (pos < toks.length) {
      const tk = peek();
      if (tk.t === 'cmd' && tk.v === 'end') {
        take();
        if (peek() && peek().t === '{') {
          take();
          while (peek() && peek().t !== '}') take();
          if (peek() && peek().t === '}') take();
        }
        break;
      }
      if (tk.t === '&') { take(); cells.push(wrapRow(cur)); cur = []; continue; }
      if (tk.t === 'cmd' && tk.v === '\\') { take(); cells.push(wrapRow(cur)); rows.push(cells); cells = []; cur = []; continue; }
      const n = parseScript();
      if (n) cur.push(n);
    }
    if (cur.length || cells.length) { cells.push(wrapRow(cur)); rows.push(cells); }
    const table = el('mtable', rows.map((r) => el('mtr', r.map((c) => el('mtd', [c])))));
    const [l, r] = ENV_FENCE[name] || ['', ''];
    if (!l && !r) return table;
    const out = [];
    if (l) out.push(el('mo', l, { stretchy: 'true' }));
    out.push(table);
    if (r) out.push(el('mo', r, { stretchy: 'true' }));
    return el('mrow', out);
  }

  function parseAtom() {
    const tk = take();
    if (!tk) return null;
    if (depth >= MAX_DEPTH) return el('mtext', tk.v);
    depth++;
    try {
      return parseAtomBody(tk);
    } finally { depth--; }
  }
  function parseAtomBody(tk) {
    if (tk.t === '{') {
      const inner = parseList((x) => x.t === '}');
      if (peek() && peek().t === '}') take();
      return wrapRow(inner);
    }
    if (tk.t === '}' || tk.t === '&') return null;
    if (tk.t === 'num') return el('mn', tk.v);
    if (tk.t === 'id') return el('mi', tk.v);
    if (tk.t === 'op' || tk.t === '[' || tk.t === ']') return el('mo', tk.v === '-' ? '−' : tk.v);
    if (tk.t === "'") return el('mo', '′');
    if (tk.t === '^' || tk.t === '_') return el('mo', tk.v);
    if (tk.t !== 'cmd') return null;

    const c = tk.v;
    if (c === 'frac' || c === 'dfrac' || c === 'tfrac') {
      const num = parseArg(), den = parseArg();
      return el('mfrac', [num, den]);
    }
    if (c === 'binom') {
      const n = parseArg(), k = parseArg();
      return el('mrow', [el('mo', '('), el('mfrac', [n, k], { linethickness: '0' }), el('mo', ')')]);
    }
    if (c === 'sqrt') {
      const idx = parseOptionalBracket(), body = parseArg();
      return idx ? el('mroot', [body, idx]) : el('msqrt', [body]);
    }
    if (c === 'text' || c === 'textrm' || c === 'mbox' || c === 'operatorname') {
      const g = tk.rawEnd != null ? readRawGroup(raw, tk.rawEnd) : null;
      if (g && peek() && peek().t === '{') {
        // 토큰 위치도 닫는 '}' 뒤까지 건너뛴다
        let depth = 0;
        while (pos < toks.length) {
          const x = take();
          if (x.t === '{') depth++;
          else if (x.t === '}') { depth--; if (depth === 0) break; }
        }
        return el('mtext', g.text);
      }
      const arg = parseArg();
      return el('mtext', arg.text != null ? arg.text : '');
    }
    if (c === 'mathrm') return applyVariant(parseArg(), 'normal');
    if (c === 'mathbf' || c === 'boldsymbol') return applyVariant(parseArg(), 'bold');
    if (c === 'mathit') return applyVariant(parseArg(), 'italic');
    if (c === 'mathsf') return applyVariant(parseArg(), 'sans-serif');
    if (c === 'mathtt') return applyVariant(parseArg(), 'monospace');
    if (c === 'mathfrak') return applyVariant(parseArg(), 'fraktur');
    if (c === 'mathcal') return mapChars(applyVariant(parseArg(), 'normal'), CALLIGRAPHIC);
    if (c === 'mathbb') return mapChars(applyVariant(parseArg(), 'normal'), BLACKBOARD);
    if (c === 'underline') return el('munder', [parseArg(), el('mo', '_', { stretchy: 'true' })]);
    if (ACCENTS[c]) return el('mover', [parseArg(), el('mo', ACCENTS[c], { stretchy: c === 'overline' || c === 'widehat' || c === 'widetilde' ? 'true' : 'false' })], { accent: 'true' });
    if (c === 'left') {
      const l = readDelim();
      const body = parseList((x) => (x.t === 'cmd' && x.v === 'right') || x.t === '}');
      let r = '';
      if (peek() && peek().t === 'cmd' && peek().v === 'right') { take(); r = readDelim(); }
      const out = [];
      if (l) out.push(el('mo', l, { stretchy: 'true' }));
      out.push(...body);
      if (r) out.push(el('mo', r, { stretchy: 'true' }));
      return el('mrow', out);
    }
    if (c === 'right') { readDelim(); return null; }
    if (c === 'begin') {
      let name = '';
      if (peek() && peek().t === '{') {
        take();
        while (peek() && peek().t !== '}') name += take().v;
        if (peek() && peek().t === '}') take();
      }
      return parseEnv(name);
    }
    if (c === 'limits' || c === 'nolimits' || c === 'displaystyle' || c === 'textstyle') return null;
    if (BIG_OPS[c]) return { ...el('mo', BIG_OPS[c], { largeop: 'true', movablelimits: BIG_UNDER.has(c) ? 'true' : 'false' }), _bigUnder: BIG_UNDER.has(c) };
    if (FUNCS.has(c)) return { ...el('mi', c, { mathvariant: 'normal' }), _bigUnder: BIG_UNDER.has(c) };
    if (GREEK[c]) return el('mi', GREEK[c], /^[A-Z]/.test(c) ? { mathvariant: 'normal' } : undefined);
    if (OPS[c]) return el('mo', OPS[c]);
    if (SYMS[c]) return el('mi', SYMS[c]);
    if (SPACES[c]) return el('mspace', [], { width: SPACES[c] });
    if (ESCAPED[c]) return el('mo', ESCAPED[c]);
    if (c === '\\') return el('mspace', [], { width: '0.5em' });
    return el('mtext', `\\${c}`);
  }

  const body = parseList();
  return el('math', body, { display: display ? 'block' : 'inline' });
}
