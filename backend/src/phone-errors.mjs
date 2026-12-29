// P352: 휴대폰 화면의 이상 동작 기록(창 app/src/renderer/lib/phone-telemetry.js가 web.telemetry로 보낸다). 연결 기록(remote-log.jsonl)의 tele 줄.
// - teleInfo: 받는 필드만 고른다(종류, 메서드·이벤트 이름, 오류 코드, 걸린 ms, 횟수, 다듬은 오류 글, 스크립트 자리, 상황 기록의 화면·세션 이름·단계·받은 크기·연결·버전·부팅 판단).
//   대화 글·경로·토큰이 들어갈 자리가 없다. 줄 하나 TELE_LINE_MAX 바이트를 넘으면 큰 것부터 버린다
// - errorSummary: `atrium remote errors`(remote.errors)가 보이는 요약. 오류를 종류·메서드·코드·글로 묶어 횟수·기기·처음·마지막과 가장 가까운 상황 기록(snap)을 붙인다.
//   부팅 줄(boot)의 판단 까닭(why)과 가볍게 열린 수, 메서드별 받은 크기(기기의 마지막 bytes 줄)도 함께
// - formatErrors: CLI의 짧은 표(P422: lang en 기본·ko, 글은 texts/remote.mjs)
import { crashInfo, stepsInfo, stepsLabel, crashLabel } from './web-crash.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS, hasText } from './texts/remote.mjs';

const t = makeT(TEXTS, 'remote');

export const TELE_KINDS = ['err', 'rej', 'api', 'send', 'ws', 'bytes', 'snap', 'cap', 'lay']; // P355: lay(휴대폰 페이지의 배치 값, 부팅마다 한 번)
export const ERROR_KINDS = ['err', 'rej', 'api', 'send', 'ws'];
export const TELE_LINE_MAX = 2048;
export const TELE_BATCH_MAX = 50; // 한 번에 받는 줄
export const TELE_BOOT_MAX = 200; // 부팅마다 받는 줄
export const SNAP_NEAR_MS = 3 * 60_000;
const STEPS_SHOWN = 4; // CLI 표에 보이는 마지막 단계 수(--json은 다) // 오류 묶음에 붙일 상황 기록을 찾는 범위
const CODE = /^[A-Za-z0-9_.:$-]{1,48}$/;
const code = (v) => (v == null || v === '' ? null : CODE.test(String(v)) ? String(v) : 'other');
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const int = (v, max) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : null);
const ver = (v) => (typeof v === 'string' && /^[0-9A-Za-z.+-]{1,32}$/.test(v) ? v : null);

// P355: 배치 값(창 phone-telemetry.js layoutLine). CSS px 숫자(소수 한 자리)와 참·거짓 둘, 맨 아래 줄 이름만
// P358: 뿌리·html·body 높이(ph·hh·bh), 화면 높이로 늘렸나(tl), 화면 이름(sc)
const LAY_FIELDS = ['iw', 'ih', 'ch', 'vh', 'vt', 'sw', 'sh', 'st', 'sr', 'sb', 'sl', 'rb', 'tb', 'ph', 'hh', 'bh'];
export const LAY_SCREENS = ['home', 'sessions', 'talks', 'session', 'kb'];
export function layOf(l) {
  if (!l || typeof l !== 'object') return null;
  const o = {};
  for (const f of LAY_FIELDS) { const v = l[f]; if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e5) o[f] = Math.round(v * 10) / 10; }
  for (const f of ['sd', 'kb', 'tl']) if (typeof l[f] === 'boolean') o[f] = l[f];
  if (LAY_SCREENS.includes(l.sc)) o.sc = l.sc;
  if (['tabs', 'input', 'keys'].includes(l.on)) o.on = l.on;
  return Object.keys(o).length ? o : null;
}
function bytesOf(b) {
  if (!b || typeof b !== 'object') return null;
  const o = {};
  for (const [k, v] of Object.entries(b).slice(0, 16)) { const c = code(k); const n = int(v, 1e13); if (c && n != null) o[c] = n; }
  return Object.keys(o).length ? o : null;
}
export function teleInfo(x) {
  if (!x || typeof x !== 'object' || !TELE_KINDS.includes(x.k)) return null;
  const o = { k: x.k };
  for (const f of ['m', 'code', 'why', 'view']) { const c = code(x[f]); if (c) o[f] = c; }
  for (const [f, max] of [['n', 1e9], ['ms', 864e5 * 30], ['at', 1e14], ['last', 1e14], ['dn', 864e5 * 30]]) { const v = int(x[f], max); if (v != null) o[f] = v; }
  if (x.msg) o.msg = clip(x.msg, 200);
  if (typeof x.src === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(x.src)) o.src = x.src;
  if (x.steer === true) o.steer = true;
  if (x.sess) o.sess = clip(x.sess, 40);
  const steps = stepsInfo(x.steps); if (steps) o.steps = steps.slice(-8);
  const bytes = bytesOf(x.bytes); if (bytes) o.bytes = bytes;
  if (x.conn && typeof x.conn === 'object') {
    const c = { ph: code(x.conn.ph) || 'none' };
    if (typeof x.conn.rtt === 'string' && /^[0-9A-Za-z .~<>=-]{1,16}$/.test(x.conn.rtt)) c.rtt = x.conn.rtt;
    const cl = int(x.conn.cl, 1e6); if (cl != null) c.cl = cl;
    const lc = code(x.conn.lc); if (lc) c.lc = lc;
    o.conn = c;
  }
  const app = ver(x.app); if (app) o.app = app;
  const board = ver(x.board); if (board) o.board = board;
  if (x.boot && typeof x.boot === 'object') { const b = {}; const w = code(x.boot.why); if (w) b.why = w; if (x.boot.lite === true) b.lite = true; if (x.boot.light === true) b.light = true; if (Object.keys(b).length) o.boot = b; }
  if (x.scr && typeof x.scr === 'object') { const s = {}; for (const f of ['w', 'h']) { const v = int(x.scr[f], 1e5); if (v != null) s[f] = v; } if (Number.isFinite(x.scr.dpr) && x.scr.dpr > 0 && x.scr.dpr <= 10) s.dpr = Math.round(x.scr.dpr * 100) / 100; if (Object.keys(s).length) o.scr = s; }
  if (Array.isArray(x.errs)) { const e = x.errs.slice(0, 5).map((v) => clip(v, 100)).filter(Boolean); if (e.length) o.errs = e; }
  const prev = crashInfo(x.prev); if (prev) o.prev = prev;
  const lay = x.k === 'lay' ? layOf(x.lay) : null; if (lay) o.lay = lay;
  // 상한: 큰 것부터 버린다
  for (const f of ['errs', 'prev', 'steps', 'bytes']) { if (JSON.stringify(o).length <= TELE_LINE_MAX) break; delete o[f]; }
  if (JSON.stringify(o).length > TELE_LINE_MAX) return null;
  return o;
}
// 오류 묶음 열쇠와 사람이 읽는 이름
export const teleKey = (t) => [t.k, t.m || '', t.code || '', t.msg || '', t.src || ''].join('|');
export const kindText = (k, lang = 'en') => (hasText(`kind.${k}`) ? t(lang, `kind.${k}`) : k);
export const snapText = (w, lang = 'en') => (w && hasText(`snap.${w}`) ? t(lang, `snap.${w}`) : w || '');

// entries: 연결 기록(오래된 것부터, RemoteLog.entries). since: 이 시각 뒤만
export function errorSummary(entries, { since = 0, limit = 20 } = {}) {
  const list = (entries || []).filter((e) => (e.lastAt || e.at) >= since);
  const tele = list.filter((e) => e.event === 'tele' && e.tele);
  const snaps = tele.filter((e) => e.tele.k === 'snap');
  const groups = new Map();
  for (const e of tele) {
    const t = e.tele;
    if (!ERROR_KINDS.includes(t.k)) continue;
    const key = teleKey(t);
    let g = groups.get(key);
    if (!g) { g = { k: t.k, m: t.m || null, code: t.code || null, msg: t.msg || null, src: t.src || null, count: 0, devices: new Set(), first: e.at, last: e.at, lastDevice: e.deviceId || null }; groups.set(key, g); }
    g.count += t.n || 1;
    g.devices.add(e.deviceName || e.deviceId || '?');
    g.first = Math.min(g.first, t.at || e.at);
    const last = t.last || t.at || e.at;
    if (last >= g.last) { g.last = last; g.lastDevice = e.deviceId || null; }
  }
  const near = (g) => {
    let best = null, bd = Infinity;
    for (const s of snaps) {
      if (g.lastDevice && s.deviceId && s.deviceId !== g.lastDevice) continue;
      const d = Math.abs((s.tele.at || s.at) - g.last);
      if (d <= SNAP_NEAR_MS && d < bd) { best = s; bd = d; }
    }
    return best ? { at: best.tele.at || best.at, ...best.tele } : null;
  };
  const out = [...groups.values()].sort((a, b) => b.last - a.last).slice(0, limit).map((g) => ({ ...g, devices: [...g.devices], ctx: near(g) }));
  const boots = list.filter((e) => e.event === 'boot');
  const why = {};
  for (const b of boots) { const w = b.why || 'old'; why[w] = (why[w] || 0) + 1; }
  const bytes = {};
  for (const e of tele) if (e.tele.k === 'bytes' && e.tele.bytes) bytes[e.deviceName || e.deviceId || '?'] = { at: e.at, bytes: e.tele.bytes };
  const layout = {}; // P355: 기기마다 마지막 배치 값
  const layoutBy = {}; // P358: 기기·화면마다 마지막 배치 값
  for (const e of tele) {
    if (e.tele.k !== 'lay' || !e.tele.lay) continue;
    const dev = e.deviceName || e.deviceId || '?';
    const x = { at: e.tele.at || e.at, lay: e.tele.lay };
    layout[dev] = x;
    if (e.tele.lay.sc) (layoutBy[dev] = layoutBy[dev] || {})[e.tele.lay.sc] = x;
  }
  return {
    since, groups: out, layout, layoutBy,
    snaps: snaps.slice(-limit).reverse().map((s) => ({ at: s.tele.at || s.at, device: s.deviceName || null, ...s.tele })),
    boots: { n: boots.length, lite: boots.filter((b) => b.lite === true).length, why },
    bytes,
  };
}

const p2 = (n) => String(n).padStart(2, '0');
const when = (t) => { const d = new Date(t); return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const kb = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)}M` : b >= 1000 ? `${Math.round(b / 1000)}K` : `${b}B`);
export const bytesLabel = (b) => Object.entries(b || {}).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${k} ${kb(v)}`).join(', ');
export function ctxLabel(c, lang = 'en') {
  if (!c) return '';
  const p = [];
  const T = (key, vars) => t(lang, key, vars);
  if (c.why) p.push(snapText(c.why, lang));
  if (c.view) p.push(T('ctx.view', { view: c.view }));
  if (c.sess) p.push(T('ctx.sess', { sess: c.sess }));
  if (c.conn) p.push(T('ctx.conn', { ph: c.conn.ph, rtt: c.conn.rtt ? (/^\d+$/.test(c.conn.rtt) ? `${c.conn.rtt}ms` : c.conn.rtt) : '', cl: c.conn.cl, lc: c.conn.lc }));
  if (c.dn != null) p.push(T('ctx.down', { secs: Math.round(c.dn / 1000) }));
  if (c.boot && c.boot.why) p.push(T('ctx.boot', { why: c.boot.why, lite: c.boot.lite }));
  if (c.app || c.board) p.push(T('ctx.ver', { app: c.app || '?', board: c.board || '?' }));
  if (c.scr) p.push(`${c.scr.w}x${c.scr.h}@${c.scr.dpr}`);
  return p.join(' · ');
}
// P355: 배치 값 한 줄. 잘림 = 뿌리 아래 끝 - (보이는 위치 + 보이는 높이)
export function layLabel(l, lang = 'en') {
  if (!l) return '';
  const p = [];
  const T = (key, vars) => t(lang, key, vars);
  if (l.iw != null || l.ih != null) p.push(T('lay.window', { w: l.iw ?? '?', h: l.ih ?? '?' }));
  if (l.vh != null) p.push(T('lay.visible', { vh: l.vh, vt: l.vt }));
  if (l.ch != null) p.push(T('lay.doc', { ch: l.ch }));
  if (l.sw != null || l.sh != null) p.push(T('lay.screen', { w: l.sw ?? '?', h: l.sh ?? '?' }));
  if (['st', 'sr', 'sb', 'sl'].some((f) => l[f] != null)) p.push(T('lay.safe', { t: l.st ?? 0, r: l.sr ?? 0, b: l.sb ?? 0, l: l.sl ?? 0 }));
  if (l.rb != null) p.push(T('lay.root', { rb: l.rb }));
  if (l.tb != null) p.push(T('lay.bar', { on: l.on, tb: l.tb }));
  if (l.rb != null && l.vh != null) { const cut = Math.round((l.rb - ((l.vt || 0) + l.vh)) * 10) / 10; p.push(cut > 0 ? T('lay.cut', { cut }) : T('lay.noCut')); }
  p.push(T(l.sd ? 'lay.app' : 'lay.tab'));
  if (l.kb) p.push(T('lay.kb'));
  // P358: 뿌리가 문서 높이를 넘는지(홈 화면 앱은 문서를 상태 표시줄만큼 짧게 준다), 뿌리·html·body 높이
  if (l.ph != null || l.hh != null || l.bh != null) p.push(T('lay.heights', { ph: l.ph ?? '?', hh: l.hh ?? '?', bh: l.bh ?? '?', tl: l.tl }));
  return p.join(' · ');
}
// CLI 표(P422: lang en 기본·ko)
export function formatErrors(s, { sinceText = '', lang = 'en' } = {}) {
  const L = [];
  const T = (key, vars) => t(lang, key, vars);
  L.push(T('err.head', { since: sinceText, groups: s.groups.length, snaps: s.snaps.length, boots: s.boots.n, lite: s.boots.lite }));
  const why = Object.entries(s.boots.why).map(([k, v]) => `${k} ${v}`).join(', ');
  if (why) L.push(T('err.why', { why }));
  if (!s.groups.length) L.push(T('err.none'));
  const shown = new Set(); // 이미 자세히 보인 상황 기록(같은 것은 한 줄로)
  for (const g of s.groups) {
    const head = [kindText(g.k, lang), g.m, g.code, g.msg ? `"${g.msg}"` : null, g.src].filter(Boolean).join(' ');
    L.push(`- ${head}  ×${g.count}  ${when(g.first)}~${when(g.last)}  ${g.devices.join(', ')}`);
    if (g.ctx && shown.has(g.ctx.at)) { L.push(T('err.ctxSame', { when: when(g.ctx.at), snap: snapText(g.ctx.why, lang) })); continue; }
    if (g.ctx) {
      shown.add(g.ctx.at);
      L.push(T('err.ctx', { ctx: ctxLabel(g.ctx, lang) }));
      if (g.ctx.steps) L.push(T('err.steps', { steps: stepsLabel(g.ctx.steps.slice(-STEPS_SHOWN)) }));
      if (g.ctx.bytes) L.push(T('err.bytes', { bytes: bytesLabel(g.ctx.bytes) }));
      if (g.ctx.prev) L.push(T('err.prev', { prev: crashLabel(g.ctx.prev), steps: '' }));
    }
  }
  const snapOnly = s.snaps.filter((x) => !s.groups.some((g) => g.ctx && g.ctx.at === x.at));
  if (snapOnly.length) {
    L.push(T('err.snapHead'));
    for (const x of snapOnly.slice(0, 8)) {
      L.push(`- ${when(x.at)} ${x.device || ''} ${ctxLabel(x, lang)}`);
      if (x.prev) L.push(T('err.prev', { prev: crashLabel(x.prev), steps: x.prev.steps ? stepsLabel(x.prev.steps) : '' }));
      if (x.bytes) L.push(T('err.bytes', { bytes: bytesLabel(x.bytes) }));
    }
  }
  for (const [dev, b] of Object.entries(s.bytes)) L.push(T('err.devBytes', { dev, when: when(b.at), bytes: bytesLabel(b.bytes) }));
  for (const [dev, x] of Object.entries(s.layout || {})) {
    const by = (s.layoutBy || {})[dev];
    if (!by) { L.push(T('err.lay', { dev, when: when(x.at), lay: layLabel(x.lay, lang) })); continue; }
    for (const sc of LAY_SCREENS) if (by[sc]) L.push(T('err.layScreen', { dev, screen: T(`screen.${sc}`), when: when(by[sc].at), lay: layLabel(by[sc].lay, lang) }));
  }
  return L.join('\n');
}
// --since 1d, 6h, 30m → ms
export function sinceMs(v, dflt = 864e5) {
  const m = /^(\d+(?:\.\d+)?)\s*([smhdw]?)$/i.exec(String(v == null ? '' : v).trim());
  if (!m) return dflt;
  const u = { s: 1e3, m: 6e4, h: 36e5, d: 864e5, w: 6048e5, '': 864e5 }[m[2].toLowerCase()];
  return Math.round(Number(m[1]) * u);
}
