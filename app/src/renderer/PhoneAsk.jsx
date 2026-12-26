// 휴대폰의 기다리는 요청(권한·질문·계획) 글과 보기 단추. 홈 카드(MobileApp.jsx NeedCard)와 세션 화면의 겹친 카드(MobileSession.jsx AskCompact)가 같이 쓴다
// 보기는 누르면 바로 답이 되므로 줄이지 않고 다 보인다. 긴 명령·계획은 세 줄로 접고 눌러서 펼친다(단추까지 멀어지지 않게)
import { Fold } from './PhoneFold.jsx';

// a: phone.session의 ask(온 글). fallback: 아직 못 받았을 때 줄에 있던 짧은 글
export function AskText({ a, fallback = '' }) {
  const qs = (a && a.questions) || [];
  const head = (a && a.question) || '';
  const sum = a && a.summary && a.summary !== head ? String(a.summary) : '';
  if (!head && !sum && !qs.length && !(a && a.plan)) return fallback ? <div className="mt-mp-sub mt-mp-asktext" data-role="mp-ask-text">{String(fallback)}</div> : null;
  return (
    <div className="mt-mp-asktext" data-role="mp-ask-text">
      {head && <div className="q1">{head}</div>}
      {sum && !qs.length && !(a && a.plan) && <Fold as="div" className="mt-mp-sub lines" role="mp-ask-summary">{sum}</Fold>}
      {qs.map((x, i) => (
        <div key={i} className="q1" data-role="mp-ask-question">{x.question}
          {qs.length > 1 && (x.options || []).length > 0 && <ol>{x.options.map((o, k) => <li key={k}>{o}</li>)}</ol>}
        </div>
      ))}
      {a && a.plan && <Fold as="div" className="mt-mp-sub lines" role="mp-ask-plan">{a.plan}</Fold>}
    </div>
  );
}
export function ChoiceButtons({ btns, press, disabled = false, keepFocus = null }) {
  return btns.map((b, i) => <button key={b.key} type="button" className={'mt-mp-btn mt-mp-pick' + (i === 0 ? ' attn' : '')} data-mp-choice={b.key} disabled={disabled} onPointerDown={keepFocus || undefined} onClick={() => press(b.key)}><b>{b.key}</b>{b.label ? ' ' + b.label : ''}</button>);
}
