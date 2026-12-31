// 원격 웹(노트북)·휴대폰 전달 문서 바로 보기 상태·판별(순수 로직 + 작은 스토어).
// - .md/.markdown → 앱 안 마크다운(LaTeX 포함) 모달 뷰어
// - .txt/.json/.yaml/.csv/.log/.tex/.xml → 앱 안 텍스트 모달 뷰어
// - .png/.jpg/.jpeg/.webp/.gif/.svg → 앱 안 이미지 모달 뷰어
// - .pdf/.html/.htm → 브라우저 새 탭(/web/file, HTML은 백엔드 sandbox CSP 격리)

const MD_EXTS = new Set(['.md', '.markdown']);
const TEXT_EXTS = new Set(['.txt', '.log', '.tex', '.json', '.yaml', '.yml', '.csv', '.xml']);
const IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const TAB_EXTS = new Set(['.pdf', '.html', '.htm']);

export function docExtOf(p) {
  const s = String(p || '');
  const base = s.split(/[\\/]/).pop() || '';
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i).toLowerCase() : '';
}

export function docBaseName(p) {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');
}

export function docKindOf(p) {
  const ext = docExtOf(p);
  if (MD_EXTS.has(ext)) return 'markdown';
  if (TEXT_EXTS.has(ext)) return 'text';
  if (IMG_EXTS.has(ext)) return 'image';
  if (TAB_EXTS.has(ext)) return 'tab';
  return null;
}

export function webFileUrl(p, { download = false } = {}) {
  return `/web/file?path=${encodeURIComponent(String(p || ''))}${download ? '&download=1' : ''}`;
}

let currentPath = null;
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };

export function openDocViewer(p) {
  currentPath = p ? String(p) : null;
  emit();
}

export function closeDocViewer() {
  if (currentPath == null) return;
  currentPath = null;
  emit();
}

export function getDocViewer() { return currentPath; }

export function subscribeDocViewer(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
