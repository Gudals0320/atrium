// P444: 설정 › 키 쪽과 런처의 넣을 키 줄이 쓰는 순수 함수(React 없음, 단위 시험 app/test/p444-lib.test.mjs).
//   판(keys.list)은 값을 주지 않는다: 이름·있음·바꾼 날·쓰는 곳·넣는 런처·판 환경에 있나, 그리고 막을·경고할 이름 표(policy).
export const KEY_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
export const validKeyName = (n) => KEY_NAME_RE.test(String(n || ''));

// 줄 하나의 상태: saved(보관함에 있음) | env(보관함에 없고 판 환경에 있음) | none
export const keyState = (r) => (r && r.present ? 'saved' : r && r.env ? 'env' : 'none');

// 이름 × 하네스 → { level: 'block' | 'warn', why } | null
export function policyFor(policy, harness, name) {
  const row = (policy || []).find((p) => p.name === name && (p.harness || []).includes(String(harness || '')));
  return row ? { level: row.level, why: row.why } : null;
}

// 런처 틀의 고를 키 목록: 보관함에 있는 이름 + 이미 고른 이름(보관함에서 빠졌어도 줄로 남겨 풀 수 있게).
//   → [{ name, present, chosen, level, why }] 이름 차례
export function keyChoices(keys, chosen, policy, harness) {
  const have = new Map((keys || []).filter((k) => k.present).map((k) => [k.name, k]));
  const pick = new Set((chosen || []).filter(Boolean));
  const names = [...new Set([...have.keys(), ...pick])].sort();
  return names.map((name) => {
    const p = policyFor(policy, harness, name);
    return { name, present: have.has(name), chosen: pick.has(name), level: p ? p.level : null, why: p ? p.why : null };
  });
}

// 체크 하나를 바꾼 뒤의 고른 이름(막힌 이름은 새로 고를 수 없고 풀 수만 있다)
export function toggleKey(chosen, name, on, policy, harness) {
  const cur = (chosen || []).filter((n) => n !== name);
  if (!on) return cur;
  const p = policyFor(policy, harness, name);
  if (p && p.level === 'block') return cur;
  return [...cur, name].sort();
}
