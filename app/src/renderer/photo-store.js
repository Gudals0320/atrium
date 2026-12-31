// 휴대폰 세션 화면에서 고른 사진과 파일(세션마다 한 목록). 고르기 → 줄이기 → 한 장씩 올리기 → 보내기 전까지 들고 있기.
// - 화면(React) 밖에 둔다: 고르기 창·카메라가 떠 있는 동안 페이지가 숨거나 다시 붙거나 세션이 잠들어 입력 줄이 내려가도 고른 사진이 남는다
// - 파일 칸(input)도 화면 밖에 만든다. 입력 줄이 내려가면 칸이 사라져 고른 것을 받지 못하기 때문이다
// - 고르기 창이 떠 있거나 아직 올리지 못한 사진이 있으면 새 화면 코드로 다시 불러오기를 미룬다(shell-update.js holdReload). 다 올린 사진은 저장했다가 되살린다
// - 사진(머리 바이트로 안다)만 줄이고 바꾼다. 그 밖의 파일(doc)은 풀거나 이름을 바꾸지 않고 고른 그대로 올린다
// - 미리보기는 작은 data: 그림이다(이 페이지의 CSP는 blob: 그림을 막는다)
import { useSyncExternalStore } from 'react';
import { uploadFiles } from './web.js';
import { holdReload } from './shell-update.js';
import { PHOTO_ACCEPT, PHOTO_MAX, PHOTO_MAX_BYTES, JPEG_QUALITY, PNG_KEEP_BYTES, PHOTOS_KEY, photoKind, guessDoc, jpegOrientation, photoPlan, photoName, typeOfKind, packPhotos, unpackPhotos } from './lib/phone-photos.js';

const THUMB = 112;
const PICK_HOLD_MS = 5 * 60 * 1000; // cancel 사건을 주지 않는 브라우저에서 미루기가 끝없이 이어지지 않게
const UPLOAD_MS = 5 * 60 * 1000;
const EMPTY = [];
const ss = () => { try { return sessionStorage; } catch { return null; } };
const all = new Map(); // 세션 → [{ id, name, doc, state, file, path, thumb, code, error, abort }]
const subs = new Set();
let seq = 0;

try { for (const [id, list] of Object.entries(unpackPhotos(ss() && ss().getItem(PHOTOS_KEY)))) all.set(id, list.map((p) => ({ ...p, id: ++seq, state: 'done' }))); } catch {}

const pending = () => [...all.values()].some((l) => l.some((p) => p.state === 'wait' || p.state === 'work'));
function changed() {
  try { const st = ss(), v = packPhotos(all); if (st) { if (v) st.setItem(PHOTOS_KEY, v); else st.removeItem(PHOTOS_KEY); } } catch {}
  holdReload('photos', pending());
  for (const fn of [...subs]) fn();
}
const put = (sid, list) => { if (list.length) all.set(sid, list); else all.delete(sid); changed(); };
const patch = (sid, id, v) => { const l = all.get(sid); if (l && l.some((p) => p.id === id)) put(sid, l.map((p) => (p.id === id ? { ...p, ...v } : p))); };
const find = (sid, id) => (all.get(sid) || EMPTY).find((p) => p.id === id) || null;

export const photosOf = (sid) => all.get(sid) || EMPTY;
export function usePhotos(sid) { return useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => photosOf(sid)); }
export function removePhotos(sid, ids) {
  const l = photosOf(sid);
  for (const p of l) if (ids.includes(p.id) && p.abort) p.abort.abort();
  put(sid, l.filter((p) => !ids.includes(p.id)));
}
export const forgetPhotos = (sid) => { if (all.has(sid)) removePhotos(sid, photosOf(sid).map((p) => p.id)); };
// 없어진 세션의 사진은 버린다(올리지 못한 채 남아 다시 불러오기를 계속 미루지 않게)
export function prunePhotos(has) { for (const sid of [...all.keys()]) if (!has(sid)) forgetPhotos(sid); }
export const retryPhoto = (sid, id) => { const p = find(sid, id); if (p && p.state === 'fail') { patch(sid, id, { state: 'wait', code: null, error: null }); run(); } };
// 고른 파일을 목록에 → 상한을 넘어 넣지 못한 수
export function addPhotos(sid, files) {
  const cur = photosOf(sid), take = files.slice(0, Math.max(0, PHOTO_MAX - cur.length));
  if (take.length) { put(sid, [...cur, ...take.map((file) => ({ id: ++seq, name: file.name || '', doc: guessDoc(file.name, file.type), state: 'wait', file, path: null, thumb: null }))]); run(); }
  return files.length - take.length;
}

// 고르기 창. 누르는 동안(사용자 동작 안)에 불러야 열린다. mode: any(아무 파일. iOS는 사진 보관함·사진 찍기·파일 선택을 스스로 묻는다) | gallery | camera(Android)
let input = null, holdTm = 0;
function endPick(el) { if (el) el.remove(); if (input === el) { input = null; clearTimeout(holdTm); holdReload('photo-pick', false); } }
export function pickPhotos(sid, { mode = 'any', onOver = null } = {}) {
  endPick(input);
  const el = document.createElement('input');
  el.type = 'file'; if (mode !== 'any') el.accept = PHOTO_ACCEPT; el.dataset.role = 'mp-photo-input'; el.style.display = 'none';
  if (mode === 'camera') el.setAttribute('capture', 'environment'); else el.multiple = true;
  el.addEventListener('change', () => { const files = [...(el.files || [])]; const over = files.length ? addPhotos(sid, files) : 0; endPick(el); if (over && onOver) onOver(over); });
  el.addEventListener('cancel', () => endPick(el));
  document.body.appendChild(el);
  input = el; holdReload('photo-pick', true); clearTimeout(holdTm); holdTm = setTimeout(() => holdReload('photo-pick', false), PICK_HOLD_MS);
  el.click();
}

// ---------- 줄이기 ----------
const fail = (code) => Object.assign(new Error(code), { code });
const dataUrl = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(file); });
// 그림 풀기(EXIF 방향을 적용한 크기). createImageBitmap이 못 하면 <img>로
// type: <img>에 줄 형식. iOS는 HEIC에 빈 형식이나 image/jpeg를 달기도 한다
async function decode(file, type) {
  if (typeof createImageBitmap === 'function') { try { const b = await createImageBitmap(file, { imageOrientation: 'from-image' }); return { src: b, w: b.width, h: b.height, close: () => b.close && b.close() }; } catch {} }
  const im = new Image(); im.src = await dataUrl(type && file.type !== type ? file.slice(0, file.size, type) : file); await im.decode();
  if (!im.naturalWidth) throw fail('decode');
  return { src: im, w: im.naturalWidth, h: im.naturalHeight, close: () => { im.src = ''; } };
}
function draw(d, w, h, { cover = false, white = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); if (!g) throw fail('canvas');
  g.imageSmoothingQuality = 'high';
  if (white) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  if (cover) { const k = Math.max(w / d.w, h / d.h); g.drawImage(d.src, (w - d.w * k) / 2, (h - d.h * k) / 2, d.w * k, d.h * k); } else g.drawImage(d.src, 0, 0, w, h);
  return c;
}
const blobOf = (c, type) => new Promise((ok) => c.toBlob(ok, type, JPEG_QUALITY));
async function shrink(d, plan) {
  let type = plan.type, c = draw(d, plan.w, plan.h, { white: type === 'image/jpeg' }), b = await blobOf(c, type);
  if (b && type === 'image/png' && b.size > PNG_KEEP_BYTES) { c.width = 0; type = 'image/jpeg'; c = draw(d, plan.w, plan.h, { white: true }); b = await blobOf(c, type); }
  c.width = 0; // iOS는 캔버스 메모리를 늦게 돌려준다
  return b && b.size && b.type === type ? b : null;
}
// 고른 파일 → { file: 올릴 파일, thumb }. 풀지 못한 사진은 원본 그대로, HEIC만은 올리지 않는다(에이전트가 열지 못한다). onDoc: 사진인지 파일인지 안 때
export async function preparePhoto(file, onDoc = () => {}) {
  if (!file.size) throw fail('empty');
  let head; try { head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()); } catch { throw fail('unreadable'); } // 폴더, 기기에 내려받지 않은 파일
  const kind = photoKind(head), doc = kind === 'other';
  onDoc(doc);
  if (doc) { if (file.size > PHOTO_MAX_BYTES) throw fail('too_big'); return { file, thumb: null }; }
  let out = null, thumb = null, d = null;
  try { d = await decode(file, kind === 'heic' ? (/^avi[fs]$/.test(String.fromCharCode(...head.slice(8, 12))) ? 'image/avif' : 'image/heic') : null); } catch {}
  if (d) {
    try { const c = draw(d, THUMB, THUMB, { cover: true, white: true }); thumb = c.toDataURL('image/jpeg', 0.7); c.width = 0; } catch {}
    const plan = photoPlan({ kind, w: d.w, h: d.h, orientation: jpegOrientation(head) });
    if (!plan.keep) try { out = await shrink(d, plan); } catch {}
    d.close();
  }
  if (!out && kind === 'heic') throw fail('format');
  const type = out ? out.type : typeOfKind(kind) || file.type || 'application/octet-stream';
  const src = out || file;
  if (src.size > PHOTO_MAX_BYTES) throw fail('too_big');
  return { file: new File([src], photoName(file.name, type), { type }), thumb };
}

// ---------- 올리기: 한 장씩(큰 사진 여럿을 한꺼번에 풀면 휴대폰 메모리가 모자란다) ----------
let running = false;
async function run() {
  if (running) return; running = true;
  try {
    for (;;) {
      let hit = null;
      for (const [sid, l] of all) { const p = l.find((x) => x.state === 'wait'); if (p) { hit = [sid, p]; break; } }
      if (!hit) return;
      await one(hit[0], hit[1]);
    }
  } finally { running = false; }
}
async function one(sid, p) {
  const abort = new AbortController(); const tm = setTimeout(() => abort.abort(), UPLOAD_MS);
  patch(sid, p.id, { state: 'work', abort });
  try {
    const r = p.ready || (await preparePhoto(p.file, (doc) => { if (doc !== p.doc) patch(sid, p.id, { doc }); }));
    if (!find(sid, p.id)) return; // 그 사이 뺐다
    patch(sid, p.id, { ready: r, thumb: r.thumb });
    const [path] = await uploadFiles([r.file], { signal: abort.signal });
    if (!path) throw fail('failed');
    patch(sid, p.id, { state: 'done', path, file: null, ready: null, abort: null });
  } catch (e) {
    patch(sid, p.id, { state: 'fail', abort: null, code: e && (e.name === 'TypeError' || e.name === 'AbortError') ? 'network' : e && typeof e.code === 'string' ? e.code : 'failed', error: String((e && e.message) || e) });
  } finally { clearTimeout(tm); }
}
