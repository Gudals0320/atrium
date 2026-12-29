// 세션 표식 조각(판 노드, 내 대화, 휴대폰 줄이 같이 쓴다). 판 store에 기대지 않는다
import { bgShow, bgText, bgKindsText } from './lib/bg-work.js';

// 내 대화 ★(사람이 손으로 고른 세션, backend session-channel.mjs). 크기는 둘레 글자(em)를 따른다
export const ChannelStar = ({ className = '', title = null }) => <span className={`mt-ch-star ${className}`.trim()} data-role="channel-star" role="img" aria-label={title || undefined} title={title || undefined}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.4l1.95 4.1 4.5.55-3.3 3.1.85 4.45L8 11.4l-4 2.2.85-4.45-3.3-3.1 4.5-.55z" /></svg></span>;
// 작업 완료 꼬리표의 체크. 색만으로 가르지 않게 모양과 글을 함께 둔다
export const DoneMark = () => <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3 5 8.7 9.6 3.6" /></svg>;
// 쉬는 세션에 도는 뒤 일 "백그라운드 n". 읽기 화면은 대화 끝에 스스로 적으므로 터미널로 보는 곳에만 단다
export function BgBadge({ s, t }) {
  const g = bgShow(s);
  return g ? <span className="mt-bg-badge" data-role="bg-badge" data-bg-n={g.n} title={bgKindsText(g, t)}><svg className="mt-bg-ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="2.5" width="8" height="8" rx="1.5" /><path d="M10.5 13.5h-6a2 2 0 0 1-2-2v-6" /></svg>{bgText(g, t)}</span> : null;
}
