// 마크다운 보기(P6c: 출력 보기 I1, 메모 노드 I3). lib/markdown.js가 만든 나무를 React 요소로 그린다(HTML을 끼워 넣지 않는다).
// 링크는 판 창 안에서 열지 않는다. P283: 누르면 open-link.js 규칙으로 연다(PC 창: 기본 브라우저, 원격 웹: 새 탭, http·https만). 감사 F 19: 가운데 누르기도 같은 길, 열 수 없는 대상은 href가 없다. 할 일 상자는 onToggle(차례, 참/거짓)을 주면 누를 수 있다(메모 노드, lib/markdown.js toggleTask).
import { createContext, createElement, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { parseMarkdown, boldHead, plainText } from './lib/markdown.js';
import { parseLatex } from './lib/math.js';
import { copyText } from './lib/copy-text.js';
import { hasHorizontalOverflow } from './lib/md-wide.js';
import { useT } from './lib/i18n.js';
import { openLink } from './open-link.js';
import { markdownHref } from './lib/links.js'; // 감사 F 19

// 링크 하나. 열 수 있는 주소만 href로 두고(복사·주소 보기), 열 수 없는 대상은 href 없이 role=link로 그린다.
// 일반 누르기·Enter·가운데 누르기 모두 openLink(공통 판단: 열 수 없으면 알림)로 간다
function Link({ n, children }) {
  const t = useT();
  const href = markdownHref(n.href);
  const open = (e) => { e.preventDefault(); e.stopPropagation(); openLink(n.href); };
  return <a href={href || undefined} role={href ? undefined : 'link'} tabIndex={href ? undefined : 0} className="nodrag" data-link="" title={`${n.href}\n${t('markdown.openLink')}`}
    onClick={open} onAuxClick={(e) => { if (e.button !== 1) return; open(e); }} onKeyDown={(e) => { if (!href && e.key === 'Enter') open(e); }}>{children}</a>;
}

// 글 조각을 그리는 것({ text }). 읽기 화면은 여기에 경로·주소 링크(PathText.jsx)를 넣는다. 없으면 글 그대로. 링크의 글 안에서는 쓰지 않는다
export const TextPiece = createContext(null);
// http 주소가 아닌 링크를 그리는 것({ href, children }). 에이전트는 만든 파일을 [이름](경로)로 적는다. 없으면 보통 링크(누르면 열 수 없다고 알린다)
export const HrefPiece = createContext(null);
// 넓은 코드 블록·표 확장 컨텍스트({ expanded, activeKey, toggle(blockKey, anchorEl) }).
// PC 내 대화(MyTalks.jsx)가 제공하면 칸 자체를 일시 확장하고, 없으면(휴대폰·캔버스 카드 등) 전체 화면 확장 모달로 연다.
export const MarkdownExpandContext = createContext(null);

// LaTeX 수식을 React MathML 요소로 그린다(HTML 문자열을 끼워 넣지 않는다. TextPiece 경로 링크 대상에서 뺀다)
function renderMath(node, key) {
  if (!node) return null;
  const props = key != null ? { key, ...(node.attrs || {}) } : (node.attrs || {});
  if (node.text != null) return createElement(node.tag, props, node.text);
  return createElement(node.tag, props, ...(node.children || []).map((c, i) => renderMath(c, i)));
}
function MathView({ text, display = false }) {
  const tree = useMemo(() => parseLatex(text, display), [text, display]);
  return <span className={display ? 'mt-md-math-block' : 'mt-md-math'} data-math={text}>{renderMath(tree)}</span>;
}

// 요소의 가로 오버플로우(scrollWidth > clientWidth + 2)를 ResizeObserver로 감지한다
function useOverflow(ref, dep) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const check = () => {
      const next = hasHorizontalOverflow(el.scrollWidth, el.clientWidth);
      setOver((prev) => (prev === next ? prev : next));
    };
    check();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [ref, dep]);
  return over;
}

// 휴대폰·캔버스 카드 등 칸 확장 컨텍스트 밖에서 여는 넓게 보기 모달(Lightbox)
function WideModal({ title, extra, onClose, children }) {
  const t = useT();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const bgDown = useRef(false);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  if (typeof document === 'undefined') return null;
  const stop = (e) => e.stopPropagation();
  return createPortal(
    <div className="mt-md-wide-bg nodrag" data-role="md-wide-modal"
      onPointerDown={(e) => { bgDown.current = e.target === e.currentTarget; e.stopPropagation(); }}
      onPointerMove={stop} onPointerUp={stop} onPointerCancel={stop} onMouseDown={stop} onDoubleClick={stop} onWheel={stop}
      onClick={(e) => { e.stopPropagation(); if (bgDown.current && e.target === e.currentTarget) closeRef.current(); bgDown.current = false; }}>
      <div className="mt-md-wide-dlg rv-ans" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mt-md-wide-head">
          <span className="mt-md-wide-title">{title}</span>
          <div className="mt-md-acts">
            {extra}
            <button type="button" className="mt-md-act mt-md-wide-close nodrag" data-action="md-wide-close" onClick={onClose} title={t('common.close')} aria-label={t('common.close')}>{t('common.close')}</button>
          </div>
        </div>
        <div className="mt-md-wide-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// 코드 블록: 상단 얇은 액션 바(.mt-md-code-head)로 언어·넓게 보기·복사 버튼을 분리해 코드 글자와 겹치지 않게 한다
function CodeBlock({ lang, text, blockKey }) {
  const P = useContext(TextPiece);
  const expandCtx = useContext(MarkdownExpandContext);
  const t = useT();
  const wrapRef = useRef(null);
  const preRef = useRef(null);
  const over = useOverflow(preRef, text);
  const [copied, setCopied] = useState(false);
  const [modal, setModal] = useState(false);
  const [wrap, setWrap] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const onCopy = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!(await copyText(text))) return;
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setCopied(false); timer.current = null; }, 1500);
  };
  const isExpanded = !!(expandCtx && expandCtx.expanded);
  const showExpand = over || (isExpanded && expandCtx.activeKey === blockKey);
  const expandLabel = isExpanded ? t('markdown.collapse') : t('markdown.expand');
  const copyLabel = copied ? t('markdown.copied') : t('markdown.copy');
  const onExpand = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (expandCtx) expandCtx.toggle(blockKey, wrapRef.current);
    else setModal(true);
  };
  const codeBody = P ? <P text={text} /> : text;
  return (
    <div ref={wrapRef} className="mt-md-code-wrap" data-wide={over ? '1' : undefined} data-wide-block={blockKey}>
      <div className="mt-md-code-head">
        <span className="mt-md-lang">{lang || ''}</span>
        <div className="mt-md-acts">
          {showExpand ? <button type="button" className={`mt-md-act nodrag${isExpanded ? ' on' : ''}`} data-action="md-expand" onClick={onExpand} title={expandLabel} aria-label={expandLabel}>{expandLabel}</button> : null}
          <button type="button" className={`mt-md-copy nodrag${copied ? ' copied' : ''}`} onClick={onCopy} title={copyLabel} aria-label={copyLabel}>{copyLabel}</button>
        </div>
      </div>
      <pre ref={preRef} className="mt-md-code" data-lang={lang || undefined}><code>{codeBody}</code></pre>
      {modal ? (
        <WideModal title={lang || t('markdown.code')} onClose={() => setModal(false)} extra={(
          <>
            <button type="button" className={`mt-md-act nodrag${wrap ? ' on' : ''}`} data-action="md-wide-wrap" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>{t(wrap ? 'markdown.nowrap' : 'markdown.wrap')}</button>
            <button type="button" className={`mt-md-copy nodrag${copied ? ' copied' : ''}`} data-action="md-wide-copy" onClick={onCopy} title={copyLabel} aria-label={copyLabel}>{copyLabel}</button>
          </>
        )}>
          <pre className={`mt-md-code${wrap ? ' wrap' : ''}`} data-lang={lang || undefined}><code>{codeBody}</code></pre>
        </WideModal>
      ) : null}
    </div>
  );
}

function TableEl({ b }) {
  return (
    <table>
      <thead><tr>{b.head.map((c, j) => <th key={j} style={{ textAlign: b.align[j] || undefined }}><Inline c={c} /></th>)}</tr></thead>
      <tbody>{b.rows.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} style={{ textAlign: b.align[j] || undefined }}><Inline c={c} /></td>)}</tr>)}</tbody>
    </table>
  );
}

// 표: 래퍼로 감싸 가로로 넘칠 때만 우측 상단에 넓게 보기 버튼을 표시한다
function TableBlock({ b, blockKey }) {
  const expandCtx = useContext(MarkdownExpandContext);
  const t = useT();
  const wrapRef = useRef(null);
  const scrollRef = useRef(null);
  const over = useOverflow(scrollRef, b);
  const [modal, setModal] = useState(false);
  const isExpanded = !!(expandCtx && expandCtx.expanded);
  const showExpand = over || (isExpanded && expandCtx.activeKey === blockKey);
  const expandLabel = isExpanded ? t('markdown.collapse') : t('markdown.expand');
  const onExpand = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (expandCtx) expandCtx.toggle(blockKey, wrapRef.current);
    else setModal(true);
  };
  return (
    <div ref={wrapRef} className="mt-md-table-wrap" data-wide={over ? '1' : undefined} data-wide-block={blockKey}>
      {showExpand ? (
        <div className="mt-md-table-head">
          <button type="button" className={`mt-md-act nodrag${isExpanded ? ' on' : ''}`} data-action="md-expand" onClick={onExpand} title={expandLabel} aria-label={expandLabel}>{expandLabel}</button>
        </div>
      ) : null}
      <div ref={scrollRef} className="mt-md-table-scroll"><TableEl b={b} /></div>
      {modal ? (
        <WideModal title={t('markdown.table')} onClose={() => setModal(false)}>
          <div className="mt-md-table-scroll"><TableEl b={b} /></div>
        </WideModal>
      ) : null}
    </div>
  );
}

// 문단·목록 항목 맨 앞의 이름표("**남은 것:** 글", "**남은 것**: 글")인가. 문장 속의 굵은 글과 모양을 가른다(읽기 화면)
const isLabel = (c) => c.length > 1 && !!c[0] && c[0].t === 'b' && (/[:：]\s*$/.test(plainText(c[0].c)) || (typeof c[1] === 'string' && /^\s*[:：]/.test(c[1])));
function Inline({ c, lead = false }) {
  const P = useContext(TextPiece), H = useContext(HrefPiece);
  return c.map((n, i) => {
    if (typeof n === 'string') return <span key={i}>{P ? <P text={n} /> : n}</span>;
    if (n.t === 'code') return <code key={i}>{P ? <P text={n.text} /> : n.text}</code>;
    if (n.t === 'math') return <MathView key={i} text={n.text} display={!!n.display} />;
    if (n.t === 'b') return <strong key={i} className={lead && i === 0 && isLabel(c) ? 'rv-lb' : undefined}><Inline c={n.c} /></strong>;
    if (n.t === 'i') return <em key={i}><Inline c={n.c} /></em>;
    if (n.t === 's') return <del key={i}><Inline c={n.c} /></del>;
    if (n.t === 'a' && H && !/^https?:/i.test(n.href)) return <H key={i} href={n.href}><TextPiece.Provider value={null}><Inline c={n.c} /></TextPiece.Provider></H>;
    if (n.t === 'a') return <Link key={i} n={n}><TextPiece.Provider value={null}><Inline c={n.c} /></TextPiece.Provider></Link>;
    return null;
  });
}

function Blocks({ blocks, onToggle, ctr, path = '', boldHeads = false, scope = '' }) {
  return blocks.map((b, i) => {
    const k = `${path}${i}`;
    if (b.t === 'h') { const H = `h${Math.min(6, b.level)}`; return <H key={k}><Inline c={b.c} /></H>; }
    const bh = boldHeads && b.t === 'p' ? boldHead(b, i < blocks.length - 1, blocks[i + 1]) : null; // 모양만 바꾼다: 같은 문단 안에 두어 복사한 글은 그대로다
    if (bh) return <p key={k} className="rv-bhp"><span className="rv-bh" role="heading" aria-level={3}><Inline c={bh.head} /></span><Inline c={bh.rest} /></p>;
    if (b.t === 'p') return <p key={k}><Inline c={b.c} lead /></p>;
    if (b.t === 'code') return <CodeBlock key={k} lang={b.lang} text={b.text} blockKey={`${scope}c:${k}`} />;
    if (b.t === 'math') return <MathView key={k} text={b.text} display />;
    if (b.t === 'hr') return <hr key={k} />;
    if (b.t === 'quote') return <blockquote key={k}><Blocks blocks={b.c} onToggle={onToggle} ctr={ctr} path={`${k}.`} scope={scope} /></blockquote>;
    if (b.t === 'ul' || b.t === 'ol') {
      const L = b.t;
      return (
        <L key={k} start={b.t === 'ol' && b.start !== 1 ? b.start : undefined}>
          {b.items.map((it, j) => {
            const n = it.checked != null ? ctr.n++ : -1; // 할 일 상자의 문서 안 차례(글에서 바꿀 줄을 찾는다)
            return (
              <li key={j} className={it.checked != null ? 'task' : undefined}>
                {it.checked != null && <input type="checkbox" className="nodrag" data-task={n} checked={it.checked} readOnly={!onToggle} onChange={() => onToggle && onToggle(n, !it.checked)} />}
                <Inline c={it.c} lead />
                {it.sub.length > 0 && <Blocks blocks={it.sub} onToggle={onToggle} ctr={ctr} path={`${k}.${j}.`} scope={scope} />}
              </li>
            );
          })}
        </L>
      );
    }
    if (b.t === 'table') return <TableBlock key={k} b={b} blockKey={`${scope}t:${k}`} />;
    return null;
  });
}

// boldHeads: 제목 대신 쓴 굵은 줄을 제목 모양으로(읽기 화면만, lib/markdown.js boldHead)
export function Markdown({ text, className = '', onToggle, boldHeads = false, scopeKey }) {
  const uid = useId();
  const scope = `${scopeKey != null ? scopeKey : uid}:`;
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className={`mt-md ${className}`}><Blocks blocks={blocks} onToggle={onToggle} ctr={{ n: 0 }} boldHeads={boldHeads} scope={scope} /></div>;
}
