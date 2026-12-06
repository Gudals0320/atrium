// P447: 원격 기계 세션 칩(판 노드 머리·세션 맵 카드·휴대폰 줄·세션 화면). 기계 이름, 끊겼으면 끊김 표시. 풍선에 원격 폴더(box:~/…)
// t는 부르는 쪽이 준다(맵 카드는 훅 없이 그린다)
import { machineBadge } from './lib/machines.js';

export function MachineChip({ s, m = null, t, where = 'node' }) {
  const b = m || machineBadge(s);
  if (!b) return null;
  const tip = [t(b.down ? 'p447.chipDownTip' : 'p447.chipTip', { name: b.name }), b.cwd, b.branch ? t('p450.chipBranch', { branch: b.branch }) : null].filter(Boolean).join('\n'); // P450: 원격 워크트리 하위의 브랜치
  return <span className={`mt-machine-chip ${where}${b.down ? ' down' : ''}`} data-role="machine-chip" data-machine={b.name} data-state={b.state} title={tip} aria-label={tip}>{b.name}{b.branch ? <i className="mt-machine-branch mono" data-role="machine-branch">{b.branch}</i> : null}{b.down ? <em>{t('p447.chipDown')}</em> : null}</span>;
}
