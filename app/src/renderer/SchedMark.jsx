// P407: 예약·루프 표시 한 조각(선 아이콘 + 글). 세션 맵 카드(MapCard.jsx)·미션 맵 메타(Mission.jsx)·휴대폰 줄(MobileApp.jsx)이 쓴다.
// ⏰·⟳ 같은 이모지·글자 대신 앱의 선 아이콘(lib/icons.jsx): 한 번짜리 예약 clock, 되풀이 예약·루프 repeat, 멈춤 pause, 끝 stop. store에 기대지 않는다(휴대폰 묶음에도 든다)
import { Icon } from './lib/icons.jsx';

export function IconMark({ icon, text, role, title }) {
  return <span className="mt-imark" data-role={role} data-icon={icon} title={title}><Icon name={icon} />{text != null && text !== '' ? <span className="mt-imark-t">{text}</span> : null}</span>;
}
