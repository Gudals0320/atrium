// 설정 › 음성의 순수 함수(단위 시험 test/p165-lib.test.mjs). 화면은 VoiceSettings.jsx
export const fmtGB = (bytes) => (bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '') + ' GB';

// 상태 한 줄 열쇠: 설치 안 됨 / 설치 중 / 실패 / 쉼 / 불러오는 중 / 준비됨 / 불러오기 실패
export function voiceStateKey(st) {
  if (!st) return 'voiceSet.st_loading';
  if (st.job && st.job.state === 'running') return 'voiceSet.st_installing';
  if (!st.installed) return st.job && st.job.state === 'failed' ? 'voiceSet.st_failed' : 'voiceSet.st_none';
  const ph = st.engine && st.engine.phase;
  if (ph === 'loading' || ph === 'starting') return 'voiceSet.st_warming';
  if (ph === 'ready') return 'voiceSet.st_ready';
  if (ph === 'error') return 'voiceSet.st_error';
  return 'voiceSet.st_idle';
}
