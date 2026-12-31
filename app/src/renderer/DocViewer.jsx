// 원격 웹(노트북)·휴대폰 전달 문서 모달 뷰어(md·텍스트·이미지).
// 데스크톱 웹(styles.css)과 휴대폰(mobile.css) 양쪽에서 CSS 누락 없이 동작하도록 테마 변수 + 인라인 배치를 사용한다.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Markdown } from './Markdown.jsx';
import { useT } from './lib/i18n.js';
import { closeDocViewer, docBaseName, docExtOf, docKindOf, getDocViewer, subscribeDocViewer, webFileUrl } from './lib/doc-viewer.js';
import { isIOS, isStandalone } from './lib/pwa.js';
import './read.css';

const overlayStyle = {
  position: 'fixed', inset: 0, zIndex: 9500,
  background: 'rgba(0, 0, 0, 0.62)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  padding: '12px',
};
const panelStyle = {
  width: 'min(920px, 100%)', maxHeight: 'min(92vh, 100%)',
  display: 'flex', flexDirection: 'column',
  background: 'var(--panel, #16181d)', color: 'var(--text, #e6e8ec)',
  border: '1px solid var(--panel-line, #2a2f3a)', borderRadius: '12px',
  overflow: 'hidden', boxShadow: '0 16px 48px rgba(0, 0, 0, 0.45)',
};
const headStyle = {
  display: 'flex', alignItems: 'center', gap: '8px',
  padding: '10px 14px', borderBottom: '1px solid var(--panel-line, #2a2f3a)',
  flexShrink: 0,
};
const titleStyle = {
  flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  fontSize: '14px', fontWeight: 600,
};
const btnStyle = {
  background: 'transparent', color: 'var(--text, #e6e8ec)',
  border: '1px solid var(--panel-line, #2a2f3a)', borderRadius: '6px',
  padding: '4px 10px', fontSize: '12px', cursor: 'pointer',
  textDecoration: 'none', lineHeight: 1.4, flexShrink: 0,
};
const bodyStyle = {
  flex: '1 1 auto', overflow: 'auto', padding: '16px 20px',
  WebkitOverflowScrolling: 'touch',
};
const preStyle = {
  margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
  fontFamily: 'var(--font-mono, monospace)', fontSize: '13px', lineHeight: 1.55,
};
const imgWrapStyle = {
  display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '200px',
};
const imgStyle = {
  maxWidth: '100%', maxHeight: '78vh', objectFit: 'contain', borderRadius: '6px',
};
const frameStyle = {
  width: '100%', height: '78vh', border: 0, borderRadius: '6px', background: '#fff', display: 'block',
};

export function DocViewer() {
  const t = useT();
  const filePath = useSyncExternalStore(subscribeDocViewer, getDocViewer, getDocViewer);
  const [state, setState] = useState({ loading: false, text: '', error: null });
  const kind = filePath ? docKindOf(filePath) : null;

  useEffect(() => {
    if (!filePath) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeDocViewer(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filePath]);

  useEffect(() => {
    if (!filePath || (kind !== 'markdown' && kind !== 'text')) {
      setState({ loading: false, text: '', error: null });
      return undefined;
    }
    const ac = new AbortController();
    setState({ loading: true, text: '', error: null });
    fetch(webFileUrl(filePath), { credentials: 'same-origin', cache: 'no-store', signal: ac.signal })
      .then(async (r) => {
        if (!r.ok) {
          let code = `HTTP ${r.status}`;
          try { const j = await r.json(); if (j && j.error && j.error.code) code = j.error.code; } catch {}
          throw new Error(code);
        }
        return r.text();
      })
      .then((text) => { if (!ac.signal.aborted) setState({ loading: false, text, error: null }); })
      .catch((e) => { if (!ac.signal.aborted) setState({ loading: false, text: '', error: e.message || 'failed' }); });
    return () => ac.abort();
  }, [filePath, kind]);

  if (!filePath) return null;
  const name = docBaseName(filePath);
  const rawUrl = webFileUrl(filePath);
  const dlUrl = webFileUrl(filePath, { download: true });
  const iosPwa = isIOS() && isStandalone();

  return (
    <div style={overlayStyle} data-role="doc-viewer" onClick={(e) => { if (e.target === e.currentTarget) closeDocViewer(); }}>
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label={name}>
        <div style={headStyle}>
          <span style={titleStyle} title={filePath}>{name}</span>
          {!iosPwa && <a href={rawUrl} target="_blank" rel="noopener noreferrer" style={btnStyle}>{t('docViewer.newTab')}</a>}
          <a href={dlUrl} download={name} style={btnStyle}>{t('docViewer.download')}</a>
          <button type="button" style={btnStyle} onClick={closeDocViewer} aria-label={t('docViewer.close')}>✕</button>
        </div>
        <div className="rv-ans mt-doc-body" style={bodyStyle}>
          {kind === 'tab' ? (
            <iframe
              src={rawUrl}
              title={name}
              style={frameStyle}
              sandbox={docExtOf(filePath) === '.pdf' ? undefined : 'allow-scripts allow-forms allow-popups'}
            />
          ) : kind === 'image' ? (
            state.error
              ? <div style={{ color: 'var(--bad, #f26d6d)', fontSize: '13px' }}>{t('docViewer.failed', { error: state.error })}</div>
              : <div style={imgWrapStyle}><img src={rawUrl} alt={name} style={imgStyle} onError={() => setState({ loading: false, text: '', error: 'load_failed' })} /></div>
          ) : state.loading ? (
            <div style={{ color: 'var(--dim, #9aa0aa)', fontSize: '13px' }}>{t('docViewer.loading')}</div>
          ) : state.error ? (
            <div style={{ color: 'var(--bad, #f26d6d)', fontSize: '13px' }}>{t('docViewer.failed', { error: state.error })}</div>
          ) : kind === 'markdown' ? (
            <Markdown text={state.text} />
          ) : (
            <pre style={preStyle}>{state.text}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
