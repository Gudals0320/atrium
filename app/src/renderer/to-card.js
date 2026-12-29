// "내 대화"에서 캔버스의 그 세션 카드로. 사이드바에서 누른 것과 같이 고르되(초점, 명령줄의 받는 이) 화면은 미끄러지지 않고 처음부터 그 카드를 보인다
import { flushSync } from 'react-dom';
import { getState, setTalksOpen, goSession } from './store.js';
import { commandDraft } from './Thread.jsx';

export function toCard(id) {
  const s = getState().sessions.get(id); if (!s) return;
  flushSync(() => setTalksOpen(false)); // 캔버스의 단추들이 다시 선 뒤에 남은 자리를 잰다(Canvas.jsx insetNow)
  goSession(id, { focusTerminal: s.state !== 'sleeping', instant: true }); // 잠든 세션을 보기만 해서 깨우지 않는다
  if (s.name) commandDraft.dispatchEvent(new CustomEvent('sidetag', { detail: s.name }));
}
