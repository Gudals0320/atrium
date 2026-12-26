// 휴대폰 세션 화면 입력 줄의 사진 단추와 고른 사진 줄(규칙 lib/phone-photos.js, 목록과 올리기 photo-store.js)
import { useEffect, useRef, useState } from 'react';
import { toast } from './store.js';
import { useT } from './lib/i18n.js';
import { photoBlock, photosReady, wantsCameraChoice, PHOTO_MAX } from './lib/phone-photos.js';
import { pickPhotos, retryPhoto, removePhotos } from './photo-store.js';

const D = { cam: 'M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4', x: 'M7 7l10 10M17 7 7 17', retry: 'M19 12a7 7 0 1 1-2.1-5M19 4v4h-4' };
const Ic = ({ d }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const keepFocus = (e) => e.preventDefault(); // 누를 때 입력칸 초점(키보드)을 빼앗지 않는다
export const photoOffText = (t, why) => t(`phonePhoto.off_${why}`);
const FAIL = new Set(['format', 'too_big', 'network', 'empty', 'login_required', 'remote_blocked']);
export const photoFailText = (t, p) => (FAIL.has(p.code) ? t(`phonePhoto.fail_${p.code}`) : t('phonePhoto.fail_other', { error: p.error || '' }));

// 못 보내는 세션이면 스티어링 단추처럼 흐리게 두고, 누르면 까닭을 짧게 보인다
export function PhotoButton({ s }) {
  const t = useT();
  const why = photoBlock(s);
  const [ask, setAsk] = useState(false); // 갤러리·카메라 고르기(Android)
  const box = useRef(null);
  useEffect(() => {
    if (!ask) return undefined;
    const off = (e) => { if (!box.current || !box.current.contains(e.target)) setAsk(false); };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  }, [ask]);
  const pick = (camera) => { setAsk(false); pickPhotos(s.sessionId, { camera, onOver: () => toast(t('phonePhoto.max', { n: PHOTO_MAX })) }); };
  const tap = () => { if (why) toast(photoOffText(t, why)); else if (wantsCameraChoice(navigator.userAgent)) setAsk((v) => !v); else pick(false); };
  return (
    <span className="mt-mp-photo-box" ref={box}>
      <button type="button" className="mt-mp-round mt-mp-photo" data-action="mp-photo" aria-disabled={why ? true : undefined} data-off={why || undefined} aria-label={t('phonePhoto.label')} title={why ? photoOffText(t, why) : t('phonePhoto.label')} onPointerDown={keepFocus} onClick={tap}><Ic d={D.cam} /></button>
      {ask && !why && (
        <span className="mt-mp-photo-ask" data-role="mp-photo-ask">
          <button type="button" className="mt-mp-btn" data-action="mp-photo-gallery" onPointerDown={keepFocus} onClick={() => pick(false)}>{t('phonePhoto.gallery')}</button>
          <button type="button" className="mt-mp-btn" data-action="mp-photo-camera" onPointerDown={keepFocus} onClick={() => pick(true)}>{t('phonePhoto.camera')}</button>
        </span>
      )}
    </span>
  );
}

// 고른 사진 줄: 작은 그림, 상태(올리는 중은 흐리게, 실패는 빨간 테두리와 다시 올리기), 빼기 ✕
export function PhotoTray({ sid, photos, locked = false }) {
  const t = useT();
  if (!photos.length) return null;
  const r = photosReady(photos);
  const bad = photos.find((p) => p.state === 'fail');
  const line = r.failed ? t('phonePhoto.failed', { n: r.failed }) + ' ' + photoFailText(t, bad) : r.busy ? t('phonePhoto.busy', { n: r.busy }) : t('phonePhoto.ready', { n: r.n });
  return (
    <div className="mt-mp-tray" data-role="mp-photos" data-count={r.n} data-ready={r.ok ? '1' : '0'}>
      <div className="mt-mp-thumbs">
        {photos.map((p, i) => (
          <span key={p.id} className="mt-mp-thumb" data-role="mp-photo" data-state={p.state} data-code={p.code || undefined}>
            {p.thumb ? <img src={p.thumb} alt={t('phonePhoto.nth', { n: i + 1 })} /> : <Ic d={D.cam} />}
            {p.state === 'fail' && <button type="button" className="again" data-action="mp-photo-retry" aria-label={t('phonePhoto.retry')} onPointerDown={keepFocus} onClick={() => retryPhoto(sid, p.id)}><Ic d={D.retry} /></button>}
            <button type="button" className="rm" data-action="mp-photo-remove" disabled={locked} aria-label={t('phonePhoto.remove', { n: i + 1 })} onPointerDown={keepFocus} onClick={() => removePhotos(sid, [p.id])}><Ic d={D.x} /></button>
          </span>
        ))}
      </div>
      <span className="mt-mp-tray-line" data-role="mp-photo-line" data-tone={r.failed ? 'bad' : undefined} role="status">{line}</span>
    </div>
  );
}
