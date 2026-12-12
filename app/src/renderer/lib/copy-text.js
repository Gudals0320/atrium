// 글을 클립보드에(보안 출처가 아닌 휴대폰 웹 화면은 textarea로). PC 할 일 카드(Decisions.jsx)와 휴대폰 할 일 카드(MobileApp.jsx)가 같이 쓴다
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}
