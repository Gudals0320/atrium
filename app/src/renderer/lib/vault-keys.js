// P444: 설정 › 키 쪽과 런처의 넣을 키 줄이 쓰는 순수 함수(React 없음, 단위 시험 app/test/p444-lib.test.mjs).
//   판(keys.list)은 값을 주지 않는다: 이름·있음·바꾼 날·쓰는 곳·넣는 런처·판 환경에 있나, 그리고 고르면 한 줄 안내할 이름 표(hints). 막는 이름은 없다(#1070)
export const KEY_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
export const validKeyName = (n) => KEY_NAME_RE.test(String(n || ''));

// 줄 하나의 상태: saved(보관함에 있음) | env(보관함에 없고 판 환경에 있음) | none
export const keyState = (r) => (r && r.present ? 'saved' : r && r.env ? 'env' : 'none');

// 이름 × 하네스 → 안내 까닭(why) | null
export function hintFor(hints, harness, name) {
  const row = (hints || []).find((p) => p.name === name && (p.harness || []).includes(String(harness || '')));
  return row ? row.why : null;
}

// 런처 틀의 고를 키 목록: 보관함에 있는 이름 + 이미 고른 이름(보관함에서 빠졌어도 줄로 남겨 풀 수 있게).
//   → [{ name, present, chosen, why }] 이름 차례
export function keyChoices(keys, chosen, hints, harness) {
  const have = new Map((keys || []).filter((k) => k.present).map((k) => [k.name, k]));
  const pick = new Set((chosen || []).filter(Boolean));
  const names = [...new Set([...have.keys(), ...pick])].sort();
  return names.map((name) => ({ name, present: have.has(name), chosen: pick.has(name), why: hintFor(hints, harness, name) }));
}

// 설정 › 키가 빈 보관함인가: 보관함에도 판 환경에도 값이 있는 줄이 없다(판 기능 이름 줄만 비어 있다) → 표 대신 안내와 넣는 칸만
export const vaultEmpty = (keys) => !(keys || []).some((k) => k && (k.present || k.env));

// 런처 틀의 넣을 키 칸 모양: hidden(고를 키도 고른 키도 없다) | open(이미 고른 키가 있다) | closed(고급 접힘 아래 닫힌 채)
export function injectFold(keys, chosen) {
  const rows = keyChoices(keys, chosen, [], '');
  if (!rows.length) return 'hidden';
  return rows.some((r) => r.chosen) ? 'open' : 'closed';
}

// 체크 하나를 바꾼 뒤의 고른 이름(이름 차례)
export function toggleKey(chosen, name, on) {
  const cur = (chosen || []).filter((n) => n !== name);
  return on ? [...cur, name].sort() : cur;
}
