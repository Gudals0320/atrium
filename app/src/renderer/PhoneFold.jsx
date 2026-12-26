// 휴대폰에서 한 줄로 줄인 글을 눌러 다 읽기. 휴대폰에는 마우스를 올려 보는 title이 없다.
// - 접힌 꼴은 부르는 쪽 CSS 그대로, 펼치면 .mt-mp-fold[data-open="1"]이 줄바꿈으로 바꾼다(mobile.css)
// - 옆의 단추(보내기·취소·보기 고르기)와 따로 눌리도록 글만 감싼다. 누르면 펼치고 접기만 한다
// - load: 판이 줄여 보낸 글이면 처음 펼칠 때 온 글을 받는다. 못 받으면 가진 글을 펼치고 까닭을 알린다. rev가 바뀌면 다음에 펼칠 때 다시 받는다
import { useEffect, useRef, useState } from 'react';
import { toast } from './store.js';
import { useT, errText } from './lib/i18n.js';

export function Fold({ as: Tag = 'span', className = '', role = null, children, load = null, full = null, rev = null, onToggle = null }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [got, setGot] = useState(null);
  const ask = useRef(0);
  const get = () => { if (!load) return; const n = ++ask.current; load().then((v) => { if (ask.current === n) setGot(v); }, (e) => { if (ask.current === n) toast(t('phoneFold.failed', { error: errText(e) }), 'error'); }); };
  useEffect(() => { setGot(null); if (open) get(); return () => { ask.current++; }; }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const flip = () => {
    const sel = typeof getSelection === 'function' ? String(getSelection()) : '';
    if (open && sel) return; // 글을 골라 복사하는 중에는 접지 않는다
    const next = !open; setOpen(next); if (next && got == null) get(); if (onToggle) onToggle(next);
  };
  return (
    <Tag className={('mt-mp-fold ' + className).trim()} data-role={role || undefined} data-open={open ? '1' : '0'} data-full={got != null || !load ? '1' : undefined} role="button" tabIndex={0} aria-expanded={open}
      onClick={flip} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(); } }}>
      {open && full ? full(got) : children}
    </Tag>
  );
}
