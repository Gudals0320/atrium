// P407: 알림 한 장(PC main.jsx·휴대폰 MobileApp.jsx). 동작 버튼(되돌리기)이 있으면 글 뒤에 하나 단다(store.js toast(text, kind, { action }))
import { toastAction } from './store.js';

export function ToastBox({ t, cls = 'mt-toast' }) {
  return (
    <div className={`${cls} ${t.kind}${t.action ? ' has-action' : ''}`} data-role="toast">
      <span>{t.text}</span>
      {t.action && <button type="button" className="mt-toast-act" data-action="toast-action" onClick={() => toastAction(t.id)}>{t.action.label}</button>}
    </div>
  );
}
