// P444: 런처에 넣을 키 표(이름 × 하네스 → block | warn + 까닭). 사람의 결정은 이 표를 고치는 것으로 끝난다.
//   block: 그 하네스 런처에서 고를 수 없다(저장·띄우기 모두 거절). warn: 고를 수 있고 설정 화면에 한 줄 경고를 보인다.
//   claudeBilling: 구독으로 도는 Claude Code가 이 이름을 보면 API 키 과금으로 바뀐다(막는다).
//   apiBilling: 이 하네스가 이 이름을 보면 구독·로그인 대신 API 키 과금으로 돈다(고를 수 있고 경고한다).
//   SDK 세션의 ANTHROPIC_API_KEY는 판 중계기가 따로 쓴다(세션 env에 넣지 않는다).
export const KEY_POLICY = [
  { name: 'ANTHROPIC_API_KEY', harness: ['claude', 'claude-sdk'], level: 'block', why: 'claudeBilling' },
  { name: 'ANTHROPIC_AUTH_TOKEN', harness: ['claude', 'claude-sdk'], level: 'block', why: 'claudeBilling' },
  { name: 'ANTHROPIC_API_KEY', harness: ['pi', 'omo', 'opencode', 'hermes'], level: 'warn', why: 'apiBilling' },
  { name: 'OPENAI_API_KEY', harness: ['codex'], level: 'warn', why: 'apiBilling' },
  { name: 'CODEX_API_KEY', harness: ['codex'], level: 'warn', why: 'apiBilling' },
  { name: 'GEMINI_API_KEY', harness: ['agy'], level: 'warn', why: 'apiBilling' },
  { name: 'GOOGLE_API_KEY', harness: ['agy'], level: 'warn', why: 'apiBilling' },
];

// 보관함에 넣지 못하는 이름: 판·OS·셸이 정하는 변수(넣으면 판이 띄우는 프로그램의 동작이 바뀌거나 판의 값과 겹친다)
export const RESERVED_KEY_RE = /^(ATRIUM_|MTASK_|CLAUDE_CODE_|HERDR_|HC_)|^(CLAUDECODE|PATH|PATHEXT|COMSPEC|SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|HOME|USERPROFILE|USERNAME|USERDOMAIN|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PSMODULEPATH|NODE_OPTIONS|XDG_CONFIG_HOME)$/;
export const reservedKeyName = (n) => RESERVED_KEY_RE.test(String(n || ''));

// 하네스 하나와 이름 하나의 규칙(없으면 null)
export function keyPolicyFor(harness, name) {
  const row = KEY_POLICY.find((r) => r.name === name && r.harness.includes(String(harness || '')));
  return row ? { level: row.level, why: row.why } : null;
}
// 런처의 넣을 키 → 막힌 첫 이름(없으면 null)
export function blockedKeyOf(harness, names) {
  for (const n of names || []) { const p = keyPolicyFor(harness, n); if (p && p.level === 'block') return { name: n, why: p.why }; }
  return null;
}
