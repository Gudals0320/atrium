// 휴대폰 세션 화면의 사진 보내기: 순수 함수(형식 가리기, 줄일 크기, 보낼 글, 다시 불러오기 저장). 단위 시험 app/test/phone-photos-lib.test.mjs
// 올리기와 화면은 photo-store.js·PhonePhotos.jsx, 판 쪽은 있던 POST /web/upload(backend/src/uploads.mjs) 그대로다
import { pathsText } from './upload.js';

// 고르기 창이 받는 형식. heic을 적지 않는다: iOS는 목록에 없는 HEIC 사진을 JPEG로 바꿔 넘긴다(WebKit 버그 기록 기준, 실기기 확인 전).
//   그래도 HEIC가 오면 브라우저가 풀 수 있을 때 JPEG로 바꾸고, 못 풀면 올리지 않고 알린다
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/gif,image/webp';
export const PHOTO_MAX = 10; // 한 번에 보내는 사진 수
// 긴 변 상한: Claude가 줄이지 않고 받는 가장 큰 긴 변(고해상도 모델 2576px). 더 커도 모델이 줄여 읽으니 올리는 시간만 든다
export const LONG_EDGE = 2576;
export const SHORT_EDGE = 1080; // 길게 이어 붙인 화면(1080×10000)은 짧은 변이 이 아래로 내려가지 않게 한다. 글이 뭉개진다
export const JPEG_QUALITY = 0.86;
export const PNG_KEEP_BYTES = 4 * 1024 * 1024; // 줄인 PNG가 이보다 크면 사진으로 보고 JPEG로
export const PHOTO_MAX_BYTES = 25 * 1024 * 1024; // 판의 상한(uploads.mjs UPLOAD_MAX_BYTES)과 같다

// 파일 머리로 형식을 가린다(이름·type은 믿지 않는다: iOS는 HEIC에 image/jpeg를 달기도 한다)
export function photoKind(b) {
  const at = (i, s) => { for (let k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; };
  if (!b || b.length < 12) return 'other';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && at(1, 'PNG')) return 'png';
  if (at(0, 'GIF8')) return 'gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  if (at(4, 'ftyp') && ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'].some((x) => at(8, x))) return 'heic';
  return 'other';
}
// JPEG의 EXIF 방향(1~8, 없으면 1). 1이 아니면 돌려 그려서 올린다. 에이전트가 여는 쪽은 이 값을 보지 않을 수 있다
export function jpegOrientation(b) {
  if (photoKind(b) !== 'jpeg') return 1;
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const mark = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (mark === 0xda || len < 2) return 1;
    if (mark === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const o = i + 10, le = b[o] === 0x49;
      const u16 = (p) => (p + 1 < b.length ? (le ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]) : 0);
      const u32 = (p) => (le ? u16(p) + u16(p + 2) * 65536 : u16(p) * 65536 + u16(p + 2));
      const dir = o + u32(o + 4), n = Math.min(u16(dir), 64);
      for (let k = 0; k < n; k++) { const e = dir + 2 + k * 12; if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; } }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}
// 줄일 비율(1 = 그대로)
export function photoScale(w, h, { long = LONG_EDGE, short = SHORT_EDGE } = {}) {
  const L = Math.max(w, h), S = Math.min(w, h);
  if (!(S > 0) || L <= long) return 1;
  return Math.min(1, Math.max(long / L, short / S));
}
// 어떻게 올릴까 → { keep: true } 원본 그대로 | { w, h, type }. GIF는 움직임이 사라지므로 손대지 않는다
export function photoPlan({ kind, w, h, orientation = 1 }) {
  if (kind === 'gif') return { keep: true };
  const k = photoScale(w, h);
  if (k === 1 && orientation === 1 && (kind === 'jpeg' || kind === 'png' || kind === 'webp')) return { keep: true };
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), type: kind === 'png' ? 'image/png' : 'image/jpeg' };
}
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };
export const typeOfKind = (kind) => (EXT['image/' + kind] ? 'image/' + kind : null);
// 올릴 이름: 확장자를 실제 형식에 맞춘다(에이전트는 확장자로 그림인지 안다)
export function photoName(name, type) {
  const ext = EXT[type];
  const base = String(name || '').split(/[\\/]/).pop();
  if (!ext) return base || 'photo';
  if ((ext === 'jpg' ? /\.jpe?g$/i : new RegExp('\\.' + ext + '$', 'i')).test(base)) return base;
  return (base.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'photo') + '.' + ext;
}

// 이 세션에 사진을 보낼 수 없는 까닭 | null
// - machine: 원격 기계 세션은 이 PC의 파일을 열지 못한다
// - shell: 휴대폰의 셸 입력은 곧바로 Enter까지 친다. 경로가 명령으로 실행된다
// SDK 세션은 이 PC에서 돌고 판의 읽기 허용 규칙을 받으므로 된다
export const photoBlock = (s) => (!s ? null : s.machine ? 'machine' : s.kind === 'shell' ? 'shell' : null);
// 고르기 창에 카메라가 없을 수 있어(Android 14부터의 Chrome) 갤러리·카메라를 따로 묻는다. iOS는 고르기 창에 "사진 찍기"가 있다
export const wantsCameraChoice = (ua) => /Android/i.test(String(ua || ''));

// 보낼 글: 글 뒤에 PC 경로를 같은 줄로 잇는다(PC 명령 바에 붙여 넣은 꼴과 같다. 줄을 바꾸면 "/명령 인자"가 명령으로 읽히지 않는다)
export function withPaths(text, paths) {
  const add = pathsText(paths).trim(), t = String(text || '').trimEnd();
  return !add ? String(text || '') : t.trim() ? t + ' ' + add : add;
}
// "!명령"에 경로를 붙이면 셸 명령의 인자가 된다
export const isBangText = (text) => /^\s*!\s*\S/.test(String(text || ''));

// 사진들의 상태 → 보내도 되나. state: wait(차례) | work(줄이고 올리는 중) | done | fail
export function photosReady(list) {
  const n = (f) => list.filter(f).length;
  const failed = n((p) => p.state === 'fail'), busy = n((p) => p.state === 'wait' || p.state === 'work');
  return { ok: !failed && !busy, failed, busy, n: list.length };
}

// 다시 불러와도 남길 것: 다 올린 사진의 경로와 작은 그림(보내지 않은 글과 같은 sessionStorage, 다른 열쇠). 올린 파일은 PC에 7일 남는다
export const PHOTOS_KEY = 'mt.photoDraft';
export const PHOTOS_TTL_MS = 6 * 3600 * 1000;
export function packPhotos(map, now = Date.now()) {
  const out = {};
  for (const [id, list] of map) { const done = list.filter((p) => p.state === 'done' && p.path); if (done.length) out[id] = done.map((p) => ({ name: p.name, path: p.path, thumb: p.thumb || null })); }
  return Object.keys(out).length ? JSON.stringify({ at: now, photos: out }) : null;
}
export function unpackPhotos(raw, now = Date.now()) {
  let d = null; try { d = JSON.parse(raw); } catch { return {}; }
  if (!d || !d.photos || typeof d.photos !== 'object' || !(d.at > 0) || now - d.at > PHOTOS_TTL_MS) return {};
  const out = {};
  for (const [id, list] of Object.entries(d.photos)) if (Array.isArray(list)) out[id] = list.filter((p) => p && typeof p.path === 'string' && p.path).slice(0, PHOTO_MAX).map((p) => ({ name: String(p.name || ''), path: p.path, thumb: typeof p.thumb === 'string' && p.thumb.startsWith('data:image/') ? p.thumb : null }));
  return out;
}
