// 설정 › 음성의 순수 함수(단위 시험 test/p165-lib.test.mjs). 화면은 VoiceSettings.jsx
export const fmtGB = (bytes) => (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '') + ' GB';

// 상태 한 줄 열쇠: 설치 안 됨 / 설치 중 / 실패 / 쉼 / 불러오는 중 / 준비됨 / 불러오기 실패
export function voiceStateKey(st) {
  if (!st) return 'voiceSet.st_loading';
  if (st.job && st.job.state === 'running') return 'voiceSet.st_installing';
  if (!st.installed) return st.job && st.job.state === 'failed' ? 'voiceSet.st_failed' : 'voiceSet.st_none';
  if (st.server === 'shared') return 'voiceSet.st_unused'; // 공용 음성 서버를 쓰는 동안 판 전용 엔진은 띄우지 않는다
  const ph = st.engine && st.engine.phase;
  if (ph === 'loading' || ph === 'starting') return 'voiceSet.st_warming';
  if (ph === 'ready') return 'voiceSet.st_ready';
  if (ph === 'error') return 'voiceSet.st_error';
  return 'voiceSet.st_idle';
}

// 받아쓰는 곳을 고르는 줄을 보일까: 공용 음성 서버가 이 PC에 있거나 이미 골라 둔 때만
export const showServerRow = (st, settings) => !!(st && st.shared && st.shared.installed) || !!(settings && settings.voiceServer === 'shared');
// 공용 음성 서버의 상태 한 줄 열쇠
export function hubStateKey(h) {
  if (!h) return 'voiceSet.st_loading';
  if (!h.installed) return 'voiceSet.hub_none';
  if (!h.running) return 'voiceSet.hub_down';
  return { loading: 'voiceSet.hub_loading', ready: 'voiceSet.hub_ready', error: 'voiceSet.hub_error' }[h.phase] || 'voiceSet.hub_off';
}
// 바라던 모델(GPU의 2B)이 아닌 까닭. 모르는 까닭은 보이지 않는다
const HUB_REASONS = ['low_vram', 'out_of_memory', 'no_cuda', '2b_not_installed'];
export const hubReasonKey = (h) => (h && h.phase === 'ready' && HUB_REASONS.includes(h.reason) ? 'voiceSet.hubWhy_' + h.reason : null);
