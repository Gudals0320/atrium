// P141(#17): 판이 정한 기본 역할 이름. 백엔드(branch.mjs DEFAULT_ROLE·HEAD_ROLE)는 한국어 낱말로 저장하고
// 에이전트에게도 그 말로 알린다. 화면에 보일 때만 지금 언어로 바꾼다(사람이 --role로 준 이름은 그대로)
import { t } from './i18n.js';

// P422: 역할 코드(worker·head·peer, 판이 코드로 저장할 때)와 옛 한국어 낱말을 둘 다 받는다
export const BOARD_ROLES = { '워커': 'roles.worker', '헤드': 'roles.head', '동료': 'relations.peerRole', worker: 'roles.worker', head: 'roles.head', peer: 'relations.peerRole', moderator: 'roles.moderator' }; // P156: atrium child --peer의 기본 역할
export const shownRole = (role) => (role && BOARD_ROLES[role] ? t(BOARD_ROLES[role]) : role);
