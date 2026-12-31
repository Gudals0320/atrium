// 원격 웹(노트북)·휴대폰 전달 문서 바로 보기(md·pdf·html·텍스트·이미지).
// - 허용 범위: 판에 열려 있는 워크스페이스 폴더들 + 업로드 폴더(uploadDir) 안의 실제 파일만(심볼릭 링크 탈출 차단).
// - 민감 파일(.env, 키·토큰·인증서, .git/config 등)은 확장자와 상관없이 차단한다.
// - HTML은 allow-same-origin 없는 sandbox CSP로, SVG·XML은 sandbox 단독으로, 그 외 인라인 파일도 default-src 'none'; sandbox CSP로 격리해 판 쿠키·API 접근을 막는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_FILE_STAT_MAX = 64;
const MAX_PATH_LEN = 1024;
const MB = 1024 * 1024;
export const HTML_INLINE_MAX_PER_IMAGE = 10 * MB;
export const HTML_INLINE_MAX_TOTAL = 30 * MB;

export const WEB_FILE_TYPES = Object.freeze({
  '.md':       { mime: 'text/markdown; charset=utf-8', maxBytes: 5 * MB, view: 'markdown', sandbox: false },
  '.markdown': { mime: 'text/markdown; charset=utf-8', maxBytes: 5 * MB, view: 'markdown', sandbox: false },
  '.txt':      { mime: 'text/plain; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.log':      { mime: 'text/plain; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.tex':      { mime: 'text/plain; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.json':     { mime: 'application/json; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.yaml':     { mime: 'text/yaml; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.yml':      { mime: 'text/yaml; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.csv':      { mime: 'text/csv; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: false },
  '.xml':      { mime: 'application/xml; charset=utf-8', maxBytes: 5 * MB, view: 'text', sandbox: true },
  '.pdf':      { mime: 'application/pdf', maxBytes: 50 * MB, view: 'tab', sandbox: false },
  '.html':     { mime: 'text/html; charset=utf-8', maxBytes: 20 * MB, view: 'tab', sandbox: true },
  '.htm':      { mime: 'text/html; charset=utf-8', maxBytes: 20 * MB, view: 'tab', sandbox: true },
  '.png':      { mime: 'image/png', maxBytes: 20 * MB, view: 'image', sandbox: false },
  '.jpg':      { mime: 'image/jpeg', maxBytes: 20 * MB, view: 'image', sandbox: false },
  '.jpeg':     { mime: 'image/jpeg', maxBytes: 20 * MB, view: 'image', sandbox: false },
  '.webp':     { mime: 'image/webp', maxBytes: 20 * MB, view: 'image', sandbox: false },
  '.gif':      { mime: 'image/gif', maxBytes: 20 * MB, view: 'image', sandbox: false },
  '.svg':      { mime: 'image/svg+xml', maxBytes: 10 * MB, view: 'image', sandbox: true },
});

const BLOCKED_NAMES = new Set([
  'backend.json', 'vapid.json', 'credentials.json', 'credentials.yaml', 'credentials.yml',
  'secrets.json', 'secrets.yaml', 'secrets.yml', 'auth.json',
  '.npmrc', '.netrc', '.pypirc', 'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa',
]);
const BLOCKED_EXTS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.kdbx', '.token', '.bin']);
const BLOCKED_SEGMENTS = new Set(['.ssh', '.aws', '.gnupg', '.docker', '.kube', '.git']);

const normCmp = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

export function validFilePath(p) {
  if (typeof p !== 'string' || !p || p.length > MAX_PATH_LEN) return false;
  if (/[\0\r\n]/.test(p)) return false;
  if (process.platform === 'win32') {
    // Windows에서는 드라이브 절대 경로만 허용해 UNC(\\host\share), 디바이스(\\?\), ADS(x.md::$DATA)를 원천 차단한다
    if (!/^[A-Za-z]:[\\/]/.test(p)) return false;
    if (p.slice(2).includes(':')) return false;
  } else if (!path.isAbsolute(p)) {
    return false;
  }
  if (/[^.\\/ ][. ]+$/.test(p)) return false;
  return true;
}

export function isBlockedFile(absPath) {
  const base = path.basename(absPath).toLowerCase();
  if (base === '.env' || base.startsWith('.env.')) return true;
  if (BLOCKED_NAMES.has(base)) return true;
  const ext = path.extname(base);
  if (BLOCKED_EXTS.has(ext)) return true;
  const parts = absPath.replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    if (BLOCKED_SEGMENTS.has(parts[i])) return true;
  }
  return false;
}

const realpathNative = (p) => (typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(p) : fs.realpathSync(p));

function normalizedHomeCmp() {
  const h = os.homedir();
  if (!h) return '';
  try { return normCmp(realpathNative(h)); } catch { return normCmp(path.resolve(h)); }
}

export function normalizeRoots(roots) {
  const out = [];
  const seen = new Set();
  const homeCmp = normalizedHomeCmp();
  for (const r of roots || []) {
    if (typeof r !== 'string' || !r) continue;
    let real;
    try { real = realpathNative(r); } catch { continue; }
    // 드라이브 루트(C:\, /)와 사용자 홈 폴더 자체는 허용 루트에서 제외한다
    if (path.dirname(real) === real) continue;
    const cmp = normCmp(real);
    if (homeCmp && cmp === homeCmp) continue;
    if (seen.has(cmp)) continue;
    seen.add(cmp);
    out.push({ real, cmp, prefix: cmp.endsWith(path.sep) ? cmp : cmp + path.sep });
  }
  return out;
}

export function insideRoots(realPath, normRoots) {
  const cmp = normCmp(realPath);
  return normRoots.some((r) => cmp === r.cmp || cmp.startsWith(r.prefix));
}

// 파일 하나를 검사한다. 허용되면 { ok: true, file, spec, size }, 막히면 { ok: false, code, status }
export function inspectWebFile(rawPath, roots) {
  if (!validFilePath(rawPath)) return { ok: false, code: 'bad_path', status: 400 };
  const ext = path.extname(rawPath).toLowerCase();
  const spec = WEB_FILE_TYPES[ext];
  if (!spec) return { ok: false, code: 'unsupported_type', status: 403 };
  if (isBlockedFile(rawPath)) return { ok: false, code: 'blocked_file', status: 403 };
  const normRoots = Array.isArray(roots) && roots.length && roots[0] && roots[0].prefix ? roots : normalizeRoots(roots);
  // 논리 경로가 허용 루트 밖이면 realpathSync 전에 먼저 차단해 루트 밖 파일 존재 오라클을 막는다
  if (!insideRoots(path.resolve(rawPath), normRoots)) return { ok: false, code: 'outside_workspace', status: 403 };
  let real;
  try { real = realpathNative(rawPath); } catch { return { ok: false, code: 'not_found', status: 404 }; }
  if (isBlockedFile(real)) return { ok: false, code: 'blocked_file', status: 403 };
  const realExt = path.extname(real).toLowerCase();
  const realSpec = WEB_FILE_TYPES[realExt];
  if (!realSpec) return { ok: false, code: 'unsupported_type', status: 403 };
  if (!insideRoots(real, normRoots)) return { ok: false, code: 'outside_workspace', status: 403 };
  let st;
  try { st = fs.statSync(real); } catch { return { ok: false, code: 'not_found', status: 404 }; }
  if (!st.isFile()) return { ok: false, code: 'not_file', status: 404 };
  if (st.size > realSpec.maxBytes) return { ok: false, code: 'too_big', status: 413 };
  return { ok: true, file: real, spec: realSpec, size: st.size };
}

// 경로 목록에 대해 원격 웹에서 열 수 있는 파일만 'file'로 돌려준다(허용 밖·차단·비지원은 null)
export function statWebFiles(paths, roots) {
  const list = Array.isArray(paths) ? paths.slice(0, WEB_FILE_STAT_MAX) : [];
  const normRoots = normalizeRoots(roots);
  return list.map((p) => (inspectWebFile(p, normRoots).ok ? 'file' : null));
}

function contentDisposition(filename, download) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const SKIP_URL_RE = /^(?:data:|https?:|blob:|javascript:|mailto:|#|\/\/)/i;
const OTHER_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const CSS_URL_RE = /\/\*[\s\S]*?\*\/|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi;
const HTML_TOKEN_RE = /<!--[\s\S]*?-->|<script(?=\s|>)(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?(?:<\/script\s*>|$)|(<style(?=\s|>)(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(<\/style\s*>|$)|<([A-Za-z][A-Za-z0-9:-]*)(?=\s|\/?>)((?:"[^"]*"|'[^']*'|[^'">])*)(\/?)>/gi;
const ATTR_RE = /([A-Za-z_:][A-Za-z0-9_.:-]*)(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

function resolveLocalImagePath(rawUrl, htmlFile) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || SKIP_URL_RE.test(trimmed)) return null;
  const qIdx = trimmed.search(/[?#]/);
  const clean = qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed;
  if (!clean) return null;
  if (/^file:\/\//i.test(clean)) {
    try {
      return fileURLToPath(clean);
    } catch {
      let dec;
      try { dec = decodeURIComponent(clean); } catch { dec = clean; }
      const mWin = /^file:\/\/\/([A-Za-z]:[\\/].*)$/i.exec(dec);
      if (mWin) return path.normalize(mWin[1]);
      const mPosix = /^file:\/\/(\/.*)$/i.exec(dec);
      if (mPosix) return mPosix[1];
      return null;
    }
  }
  if (OTHER_SCHEME_RE.test(clean)) return null;
  let decoded;
  try { decoded = decodeURIComponent(clean); } catch { decoded = clean; }
  if (!decoded) return null;
  if (/^[A-Za-z]:[\\/]/.test(decoded) || decoded.startsWith('/')) return decoded;
  return path.resolve(path.dirname(htmlFile), decoded);
}

const ENTITY_QUOTE_RE = /^(&quot;|&#34;|&#39;|&#x27;)(.*)\1$/i;

function rewriteCssUrls(css, inlineUrl) {
  return css.replace(CSS_URL_RE, (full, dq, sq, uq) => {
    if (full.startsWith('/*')) return full;
    if (dq !== undefined) {
      const next = inlineUrl(dq);
      return next ? `url("${next}")` : full;
    }
    if (sq !== undefined) {
      const next = inlineUrl(sq);
      return next ? `url('${next}')` : full;
    }
    const trimmed = uq.trim();
    const em = ENTITY_QUOTE_RE.exec(trimmed);
    if (em) {
      const next = inlineUrl(em[2]);
      return next ? `url(${em[1]}${next}${em[1]})` : full;
    }
    const next = inlineUrl(trimmed);
    return next ? `url(${next})` : full;
  });
}

function rewriteSrcset(value, inlineUrl) {
  let out = '';
  let i = 0;
  const n = value.length;
  while (i < n) {
    // 앞 공백·여분 쉼표 유지
    while (i < n && (/\s/.test(value[i]) || value[i] === ',')) { out += value[i++]; }
    if (i >= n) break;
    // URL 토큰(공백 전까지)
    const urlStart = i;
    while (i < n && !/\s/.test(value[i])) i++;
    let urlPart = value.slice(urlStart, i);
    // 디스크립터 없이 쉼표로 끝나는 후보
    let trailingCommas = '';
    while (urlPart.endsWith(',')) {
      trailingCommas = ',' + trailingCommas;
      urlPart = urlPart.slice(0, -1);
    }
    const next = inlineUrl(urlPart);
    out += (next || urlPart) + trailingCommas;
    if (trailingCommas) continue;
    // 디스크립터(다음 쉼표 또는 끝까지, 괄호 안 쉼표는 무시)
    const descStart = i;
    let depth = 0;
    while (i < n) {
      const ch = value[i];
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (ch === ',' && depth === 0) break;
      i++;
    }
    out += value.slice(descStart, i);
    if (i < n && value[i] === ',') { out += value[i++]; }
  }
  return out;
}

// HTML 미리보기용 로컬 이미지 인라인 치환(allow-same-origin 없는 sandbox 격리 유지).
// - 허용 루트(roots) 안의 실제 이미지(spec.view === 'image')만 data URI로 치환한다.
// - <script> 블록·HTML 주석·외부/인라인 스킴 URL은 건드리지 않는다.
export function inlineHtmlImages(
  html,
  { htmlFile, roots, maxTotalBytes = HTML_INLINE_MAX_TOTAL, maxPerImageBytes = HTML_INLINE_MAX_PER_IMAGE } = {},
) {
  if (typeof html !== 'string' || !html || !htmlFile || !roots) return html;
  const normRoots = Array.isArray(roots) && roots.length && roots[0] && roots[0].prefix ? roots : normalizeRoots(roots);
  if (!normRoots.length) return html;

  const perImageLimit = Math.max(0, Number(maxPerImageBytes) || 0);
  const totalLimit = Math.max(0, Number(maxTotalBytes) || 0);
  let totalBytes = 0;
  // realPath -> { dataUri, bytes } | null
  const cache = new Map();

  const inlineUrl = (rawUrl) => {
    const resolved = resolveLocalImagePath(rawUrl, htmlFile);
    if (!resolved) return null;
    const r = inspectWebFile(resolved, normRoots);
    if (!r.ok || r.spec.view !== 'image') return null;

    if (cache.has(r.file)) {
      const entry = cache.get(r.file);
      if (!entry) return null;
      if (totalBytes + entry.bytes > totalLimit) return null;
      totalBytes += entry.bytes;
      return entry.dataUri;
    }

    const limit = Math.min(perImageLimit, r.spec.maxBytes);
    if (r.size > limit) {
      cache.set(r.file, null);
      return null;
    }
    if (totalBytes + r.size > totalLimit) return null;

    let buf;
    try { buf = fs.readFileSync(r.file); } catch { cache.set(r.file, null); return null; }
    if (buf.length > limit) {
      cache.set(r.file, null);
      return null;
    }
    if (totalBytes + buf.length > totalLimit) return null;

    const dataUri = `data:${r.spec.mime};base64,${buf.toString('base64')}`;
    cache.set(r.file, { dataUri, bytes: buf.length });
    totalBytes += buf.length;
    return dataUri;
  };

  return html.replace(HTML_TOKEN_RE, (full, styleOpen, styleBody, styleClose, tagName, attrs, selfClose) => {
    if (styleOpen !== undefined) {
      return `${styleOpen}${rewriteCssUrls(styleBody, inlineUrl)}${styleClose}`;
    }
    if (!tagName) return full; // 주석 또는 <script>...</script>
    const tag = tagName.toLowerCase();
    const newAttrs = attrs.replace(ATTR_RE, (attrFull, attrName, eq, dq, sq, uq) => {
      const name = attrName.toLowerCase();
      const quote = dq !== undefined ? '"' : sq !== undefined ? "'" : '';
      const val = dq !== undefined ? dq : sq !== undefined ? sq : uq;

      if (name === 'style') {
        const next = rewriteCssUrls(val, inlineUrl);
        if (next === val) return attrFull;
        const q = quote || '"';
        return `${attrName}${eq}${q}${next}${q}`;
      }
      if ((tag === 'img' && name === 'src')
        || (tag === 'image' && (name === 'href' || name === 'xlink:href'))
        || (tag === 'video' && name === 'poster')) {
        const next = inlineUrl(val);
        if (!next) return attrFull;
        const q = quote || '"';
        return `${attrName}${eq}${q}${next}${q}`;
      }
      if ((tag === 'img' || tag === 'source') && name === 'srcset') {
        const next = rewriteSrcset(val, inlineUrl);
        if (next === val) return attrFull;
        const q = quote || '"';
        return `${attrName}${eq}${q}${next}${q}`;
      }
      return attrFull;
    });
    if (newAttrs === attrs) return full;
    return `<${tagName}${newAttrs}${selfClose}>`;
  });
}

// 파일 HTTP 응답. 모든 인라인 파일에 Content-Security-Policy를 강제한다(HTML: sandbox allow-scripts allow-forms allow-popups, SVG·XML: sandbox, PDF: default-src 'none'; object-src 'self', 그 외: default-src 'none'; sandbox)
export function serveWebFile(req, res, { file, spec, size, download = false, roots = null }) {
  const isHtml = spec.mime.startsWith('text/html');
  const isPdf = spec.mime === 'application/pdf';
  const csp = spec.sandbox
    ? (isHtml ? 'sandbox allow-scripts allow-forms allow-popups' : 'sandbox')
    : (isPdf ? "default-src 'none'; object-src 'self'" : "default-src 'none'; sandbox");
  const headers = {
    'content-type': spec.mime,
    'content-length': String(size),
    'content-disposition': contentDisposition(path.basename(file), download),
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'SAMEORIGIN',
    'content-security-policy': csp,
  };
  if (isHtml && !download && roots) {
    let body;
    try {
      const rawHtml = fs.readFileSync(file, 'utf8');
      const inlined = inlineHtmlImages(rawHtml, { htmlFile: file, roots });
      body = Buffer.from(inlined, 'utf8');
    } catch {
      res.writeHead(500);
      res.end();
      return;
    }
    headers['content-length'] = String(body.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = fs.createReadStream(file);
  res.on('close', () => stream.destroy());
  stream.on('error', () => { if (!res.headersSent) res.writeHead(500); res.end(); });
  stream.pipe(res);
}
