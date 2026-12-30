// 휴대폰에서 사진·파일 보내기와 줄인 글 펼치기: 순수 함수와 소스 불변식. 창 시험은 app/test/e2e/photo-phone.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { photoKind, jpegOrientation, photoScale, photoPlan, photoName, guessDoc, docLabel, photoBlock, wantsCameraChoice, withPaths, isBangText, photosReady, packPhotos, unpackPhotos, PHOTO_ACCEPT, PHOTO_MAX, PHOTO_MAX_BYTES, LONG_EDGE, SHORT_EDGE, PHOTOS_TTL_MS } from '../src/renderer/lib/phone-photos.js';
import { trayMode, askClipped, askNow, TRAY_ROW } from '../src/renderer/lib/mobile.js';
import { UPLOAD_MAX_BYTES } from '../../backend/src/uploads.mjs';

const src = (f) => fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8');
const bytes = (...parts) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
// EXIF 방향이 든 JPEG 머리(le: 리틀 엔디언)
const exif = (v, le) => { const u16 = (n) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]), u32 = (n) => (le ? [...u16(n & 65535), ...u16(n >>> 16)] : [...u16(n >>> 16), ...u16(n & 65535)]);
  const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(2), ...u16(0x010f), ...u16(2), ...u32(1), ...u32(0), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(v), 0, 0, ...u32(0)];
  return bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, ...[(tiff.length + 8) >> 8, (tiff.length + 8) & 255]], 'Exif\0\0', tiff, [0xff, 0xda, 0, 2]); };

test('형식은 머리 바이트로 가린다: 이름이 .jpg인 HEIC도 HEIC다', () => {
  assert.equal(photoKind(exif(1, true)), 'jpeg');
  assert.equal(photoKind(bytes([0x89], 'PNG', [13, 10, 26, 10, 0, 0, 0, 0])), 'png');
  assert.equal(photoKind(bytes('GIF89a', [0, 0, 0, 0, 0, 0])), 'gif');
  assert.equal(photoKind(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')), 'webp');
  for (const b of ['heic', 'mif1', 'avif']) assert.equal(photoKind(bytes([0, 0, 0, 24], 'ftyp', b, [0, 0, 0, 0])), 'heic', b);
  assert.equal(photoKind(bytes([0, 0, 0, 24], 'ftyp', 'isom', [0, 0])), 'other');
  assert.equal(photoKind(new Uint8Array(3)), 'other');
  assert.doesNotMatch(PHOTO_ACCEPT, /hei[cf]|\*/i, '갤러리·카메라는 에이전트가 여는 형식만');
});

test('EXIF 방향: 두 바이트 차례 모두, 없거나 깨졌으면 1', () => {
  for (const le of [true, false]) for (const v of [1, 3, 6, 8]) assert.equal(jpegOrientation(exif(v, le)), v, v + ' ' + le);
  assert.equal(jpegOrientation(bytes([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0, 0, 0, 0, 0])), 1);
  assert.equal(jpegOrientation(exif(99, true)), 1);
  const cut = exif(6, true).slice(0, 40); assert.equal(jpegOrientation(cut), 1, '잘린 머리');
});

test('줄일 크기: 긴 변 2576, 길게 이은 화면은 짧은 변 1080을 지킨다, 작은 사진은 그대로', () => {
  const at = (w, h) => { const p = photoPlan({ kind: 'jpeg', w, h }); return p.keep ? 'keep' : [p.w, p.h]; };
  assert.deepEqual(at(4032, 3024), [LONG_EDGE, 1932]);
  assert.deepEqual(at(3024, 4032), [1932, LONG_EDGE]);
  assert.equal(at(1920, 1080), 'keep');
  assert.equal(at(1080, 10000), 'keep', '이어 붙인 화면은 줄이면 글을 읽지 못한다');
  assert.equal(Math.min(...at(12000, 3000)), SHORT_EDGE);
  assert.equal(photoScale(0, 0), 1);
});

test('올리는 꼴: GIF는 손대지 않고, 돌려 찍은 작은 JPEG는 다시 그리고, HEIC는 JPEG, PNG는 PNG', () => {
  assert.deepEqual(photoPlan({ kind: 'gif', w: 9000, h: 9000 }), { keep: true });
  assert.deepEqual(photoPlan({ kind: 'jpeg', w: 800, h: 600, orientation: 6 }), { w: 800, h: 600, type: 'image/jpeg' });
  assert.deepEqual(photoPlan({ kind: 'heic', w: 800, h: 600 }), { w: 800, h: 600, type: 'image/jpeg' });
  assert.equal(photoPlan({ kind: 'png', w: 5000, h: 4000 }).type, 'image/png');
  assert.equal(photoName('IMG_1.HEIC', 'image/jpeg'), 'IMG_1.jpg');
  assert.equal(photoName('a.jpeg', 'image/jpeg'), 'a.jpeg');
  assert.equal(photoName('C:\\x\\화면.png', 'image/png'), '화면.png');
  assert.equal(photoName('', 'image/png'), 'photo.png');
  assert.equal(PHOTO_MAX_BYTES, UPLOAD_MAX_BYTES, '판의 상한과 같다');
});

test('파일: 머리로 사진이 아니면 파일(svg·bmp·tiff도), 읽기 전에는 형식과 확장자로 어림한다', () => {
  for (const b of [bytes('%PDF-1.7 aaaa'), bytes('PK', [3, 4], 'aaaaaaaaaa'), bytes('<svg xmlns="x">'), bytes('BM', new Array(12).fill(0)), bytes('II*', new Array(12).fill(0)), bytes('hi')]) assert.equal(photoKind(b), 'other');
  for (const [n, t] of [['a.pdf', 'application/pdf'], ['a.svg', 'image/svg+xml'], ['a.bmp', 'image/bmp'], ['a.tiff', 'image/tiff'], ['메모', ''], ['a.jpg.zip', '']]) assert.equal(guessDoc(n, t), true, n);
  for (const [n, t] of [['a', 'image/jpeg'], ['IMG_1.HEIC', ''], ['b.png', 'image/png'], ['c', 'image/heic']]) assert.equal(guessDoc(n, t), false, n);
});

test('파일 칸의 이름: 확장자를 따로, 긴 이름은 가운데를 줄이고, 풀린 자모는 모은다', () => {
  assert.deepEqual(docLabel('보고서.pdf'), { ext: 'PDF', name: '보고서' });
  assert.deepEqual(docLabel('README'), { ext: '', name: 'README' });
  assert.deepEqual(docLabel('.env'), { ext: '', name: '.env' });
  assert.deepEqual(docLabel('a.tar.gz'), { ext: 'GZ', name: 'a.tar' });
  assert.deepEqual(docLabel('보고서.pdf'.normalize('NFD')), { ext: 'PDF', name: '보고서' });
  const long = docLabel('2026년 하반기 휴대폰 화면 점검 결과 정리 최종_v2.docx');
  assert.equal(long.ext, 'DOCX'); assert.match(long.name, /^2026년.*….*_v2$/);
  assert.ok([...long.name].reduce((n, c) => n + (c.codePointAt(0) >= 0x1100 && c !== '…' ? 2 : 1), 0) <= 17, long.name);
  assert.deepEqual(docLabel(''), { ext: '', name: '' });
});

test('파일 경로: 빈칸, 한글, 괄호, &, 작은따옴표가 든 이름도 따옴표로 묶인 경로 하나다', () => {
  for (const n of ['회의 메모 (1).txt', "a & b's.csv", '[초안] 표.xlsx']) assert.equal(withPaths('봐줘', ['C:\\u\\' + n]), '봐줘 "C:\\u\\' + n + '"');
});

test('보내지 못하는 세션: 원격 기계와 셸. SDK·다른 하네스는 된다', () => {
  assert.equal(photoBlock({ kind: 'agy', machine: { name: 'box' } }), 'machine');
  assert.equal(photoBlock({ kind: 'shell' }), 'shell');
  assert.equal(photoBlock({ kind: 'claude', billing: 'sdk' }), null);
  assert.equal(photoBlock({ kind: 'codex' }), null);
  assert.equal(wantsCameraChoice('Mozilla/5.0 (Linux; Android 15; Pixel 9)'), true);
  assert.equal(wantsCameraChoice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), false);
});

test('보낼 글: 경로는 글 뒤 같은 줄, 빈칸이 든 경로는 따옴표, 글이 없으면 경로만', () => {
  assert.equal(withPaths('이거 봐줘\n', ['C:\\d\\a.jpg', 'C:\\d d\\b.png']), '이거 봐줘 C:\\d\\a.jpg "C:\\d d\\b.png"');
  assert.equal(withPaths('/review 이 화면', ['C:\\a.jpg']), '/review 이 화면 C:\\a.jpg', '명령은 한 줄로 남아야 명령이다');
  assert.equal(withPaths('  ', ['C:\\a.jpg']), 'C:\\a.jpg');
  assert.equal(withPaths('글', []), '글');
  assert.equal(isBangText('!dir'), true); assert.equal(isBangText('  ! dir')  , true); assert.equal(isBangText('정말!'), false); assert.equal(isBangText('!'), false);
});

test('다 올린 뒤에만 보낸다. 다시 불러오기에는 올린 것만 남기고, 오래됐거나 깨진 저장은 버린다', () => {
  assert.deepEqual(photosReady([{ state: 'done' }, { state: 'work' }]), { ok: false, failed: 0, busy: 1, n: 2 });
  assert.equal(photosReady([{ state: 'done' }, { state: 'fail' }]).ok, false);
  assert.equal(photosReady([{ state: 'done' }]).ok, true);
  const raw = packPhotos(new Map([['s1', [{ state: 'done', path: 'C:\\a.jpg', name: 'a', thumb: 'data:image/jpeg;base64,xx' }, { state: 'fail', name: 'b' }]], ['s2', [{ state: 'work' }]]]), 1000);
  assert.deepEqual(unpackPhotos(raw, 2000), { s1: [{ name: 'a', path: 'C:\\a.jpg', thumb: 'data:image/jpeg;base64,xx' }] });
  const mixed = packPhotos(new Map([['s1', [{ state: 'done', path: 'C:\\a.pdf', name: 'a.pdf', doc: true, thumb: null }, { state: 'done', path: 'C:\\b.jpg', name: 'b.jpg', doc: false, thumb: null }]]]), 1000);
  assert.deepEqual(unpackPhotos(mixed, 2000), { s1: [{ name: 'a.pdf', path: 'C:\\a.pdf', thumb: null, doc: true }, { name: 'b.jpg', path: 'C:\\b.jpg', thumb: null }] });
  assert.deepEqual(unpackPhotos('{"at":1000,"photos":{"s1":[{"name":"a","path":"C:\\\\a.jpg","thumb":null}]}}', 2000), { s1: [{ name: 'a', path: 'C:\\a.jpg', thumb: null }] }, '파일을 모르던 때의 저장');
  assert.deepEqual(unpackPhotos(raw, 1000 + PHOTOS_TTL_MS + 1), {});
  for (const bad of [null, '', '{', '[]', '{"at":1}']) assert.deepEqual(unpackPhotos(bad, 2), {});
  assert.equal(packPhotos(new Map()), null);
  assert.ok(PHOTO_MAX >= 5);
});

test('사진 줄 자리: 높이가 모자라면 입력 줄 안. 어느 꼴에 있든 같은 답(오가지 않는다)', () => {
  assert.equal(trayMode({ page: 852, base: 250, floor: 80, ta: 42 }), 'row');
  assert.equal(trayMode({ page: 200, base: 164, floor: 80, ta: 42 }), 'inline');
  const edge = { base: 200, floor: 80, ta: 42 };
  assert.equal(trayMode({ ...edge, page: 280 + TRAY_ROW }), 'row'); assert.equal(trayMode({ ...edge, page: 279 + TRAY_ROW }), 'inline');
  assert.equal(trayMode({ page: 280 + TRAY_ROW, base: 290, floor: 80, ta: 132 }), 'row', '입력칸이 줄어 자리를 낸다');
});

test('홈 응답 필요 카드의 전체 보기: 줄여진 글이 있거나 질문·계획일 때만', () => {
  assert.equal(askClipped({ ask: { kind: 'permission', choices: [{ n: 1, label: 'Yes' }] }, line: { text: 'mkdir x' } }), false);
  assert.equal(askClipped({ ask: { kind: 'permission', choices: [{ n: 1, label: 'Yes, and always…' }] } }), true);
  assert.equal(askClipped({ ask: { kind: 'question' } }), true);
  assert.equal(askClipped({}), false);
});

test('세션 화면의 요청: 받아 둔 온 글은 지금 줄의 요청과 같을 때만 쓴다(앞 질문 밑에서 다음 질문에 답하지 않게)', () => {
  const q1 = { kind: 'permission', toolUseId: 't1', since: 1, question: 'q1', choices: [{ n: 1, label: 'Yes' }] }, q2 = { ...q1, toolUseId: 't2', question: 'q2' };
  const d1 = { row: { ask: q1 }, ask: { ...q1, summary: 'full' } };
  assert.equal(askNow({ ask: q1 }, d1).summary, 'full');
  assert.equal(askNow({ ask: q2 }, d1), q2, '다음 요청이 왔고 아직 못 받았다');
  assert.equal(askNow({ ask: { ...q1, choices: [] } }, d1).summary, undefined);
  assert.equal(askNow({ ask: q1 }, null), q1);
  assert.equal(askNow({}, null), null);
});

test('불변식: 고르기 창과 못 올린 사진이 있는 동안 다시 불러오기를 미루고, 미리보기는 blob:이 아니다(CSP), 큰 사진은 한 장씩', () => {
  const st = src('photo-store.js'), up = src('shell-update.js');
  assert.match(up, /if \(!st\.pending \|\| st\.reloading \|\| holds\.size\) return;/);
  assert.match(up, /await swUpdate\(2500\);\s*if \(holds\.size\)/);
  assert.match(st, /holdReload\('photo-pick', true\)/); assert.match(st, /holdReload\('photos', pending\(\)\)/);
  assert.doesNotMatch(st + src('PhonePhotos.jsx'), /createObjectURL/);
  assert.match(st, /if \(running\) return;/);
  assert.match(st, /if \(mode !== 'any'\) el\.accept = PHOTO_ACCEPT;/, 'iOS는 accept에 없는 파일을 흐리게 막는다');
  assert.ok(st.indexOf('if (doc) {') > 0 && st.indexOf('if (doc) {') < st.indexOf('d = await decode(file'), '사진이 아닌 파일은 풀지 않고 그대로 올린다');
  assert.match(src('MobileSession.jsx'), /if \(pics\.length\) removePhotos\(id, pics\.map/, '보낸 것만 지운다');
  assert.match(src('MobileSession.jsx'), /setText\(''\); takeSavedDraft\(id\);/, '보낸 글은 저장된 초안에서도 지운다');
  assert.match(src('MobileSession.jsx'), /role="mp-queue-text" rev=\{d\.textAt \|\| 0\}/, '고친 대기 글을 다시 받는다');
});

test('불변식: 줄인 글을 title에만 두지 않는다(휴대폰에는 마우스를 올려 보는 것이 없다)', () => {
  const ms = src('MobileSession.jsx'), ma = src('MobileApp.jsx');
  assert.doesNotMatch(ms + ma + src('PhoneAsk.jsx'), /title=\{b\.label\}/);
  assert.match(ms, /call\('phone\.delivery', \{ deliveryId: d\.deliveryId \}\)/);
  assert.match(ms, /call\('schedule\.get', \{ id: it\.id \}\)/);
  assert.match(src('PhoneAsk.jsx'), /\[a && a\.summary, fallback\]/, '온 글을 받기 전에도 명령이 보인다');
  assert.doesNotMatch(ms, /err\.slice\(|String\(ans\)\.slice\(/);
});
