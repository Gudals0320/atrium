// P444: 런처에 넣을 키 안내 표(이름 × 하네스 → 까닭). 막지 않는다: 사람이 고른 이름은 그대로 세션에 들어가고,
//   이 표에 있는 이름을 고르면 런처 설정 화면에 한 줄 안내를 보인다(카드 #1070).
//   claudeBilling: 구독으로 도는 Claude Code가 이 이름을 보면 API 키 과금으로 바뀐다.
//   SDK 세션(claude-sdk)은 이미 API 키 과금이고 판 중계기가 인증 머리를 보관함 키로 바꾸므로 안내하지 않는다.
export const KEY_HINTS = [
  { name: 'ANTHROPIC_API_KEY', harness: ['claude'], why: 'claudeBilling' },
  { name: 'ANTHROPIC_AUTH_TOKEN', harness: ['claude'], why: 'claudeBilling' },
];

// 보관함에 넣지 못하는 이름: 판·OS·셸이 정하는 변수(넣으면 판이 띄우는 프로그램의 동작이 바뀌거나 판의 값과 겹친다)
export const RESERVED_KEY_RE = /^(ATRIUM_|MTASK_|CLAUDE_CODE_|HERDR_|HC_)|^(CLAUDECODE|PATH|PATHEXT|COMSPEC|SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|HOME|USERPROFILE|USERNAME|USERDOMAIN|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PSMODULEPATH|NODE_OPTIONS|XDG_CONFIG_HOME)$/;
export const reservedKeyName = (n) => RESERVED_KEY_RE.test(String(n || ''));

// 하네스 하나와 이름 하나의 안내(없으면 null)
export function keyHintFor(harness, name) {
  const row = KEY_HINTS.find((r) => r.name === name && r.harness.includes(String(harness || '')));
  return row ? { why: row.why } : null;
}
