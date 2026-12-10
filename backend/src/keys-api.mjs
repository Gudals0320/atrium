// P444: 판의 키 보관함 API(설정 › 키). 값은 받기만 하고 돌려주지 않는다(답·방송·판 기록에는 이름·있음·바꾼 날·쓰는 곳만).
//   keys.list는 휴대폰도 읽을 수 있다(값이 없다). keys.set·keys.remove는 이 PC의 창만(pcOnly).
//   판 기능(음성·잔액·중계기)은 boardKeyValue로 보관함 먼저, 없으면 판 백엔드의 환경 변수를 읽는다.
import { BOARD_KEYS, BOARD_KEY_USES, validKeyName } from './key-vault.mjs';
import { KEY_HINTS, reservedKeyName } from './key-policy.mjs';
const apiError = (code, message) => Object.assign(new Error(message), { code });

// 판 기능이 쓸 값: 보관함 → 이 프로세스의 환경. 값은 돌려주기만 하고 적지 않는다
export async function boardKeyValue(vault, name, env = process.env) {
  const v = vault ? await vault.get(name).catch(() => null) : null;
  if (v) return v;
  const e = env[name];
  return e && String(e).trim() ? String(e).trim() : null;
}
// 화면에 보일 목록: 보관함 이름 + 판 기능 이름(비어 있어도 줄로). uses = 판 기능, launchers = 이 키를 넣는 런처 이름, env = 보관함에 없고 판 환경에 있음
export function keysView(vault, launchers = [], env = process.env) {
  const rows = new Map(vault.list().map((r) => [r.name, { ...r }]));
  for (const b of BOARD_KEYS) if (!rows.has(b.name)) rows.set(b.name, { name: b.name, present: false, changedAt: null });
  const out = [...rows.values()].map((r) => ({
    ...r,
    uses: BOARD_KEY_USES.filter((b) => b.name === r.name).map((b) => b.use),
    launchers: launchers.filter((l) => Array.isArray(l.keys) && l.keys.includes(r.name)).map((l) => ({ id: l.id, name: l.name })),
    env: !r.present && !!(env[r.name] && String(env[r.name]).trim()),
  }));
  const order = (r) => { const i = BOARD_KEYS.findIndex((b) => b.name === r.name); return i < 0 ? BOARD_KEYS.length : i; };
  out.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  return { keys: out, hints: KEY_HINTS.map((p) => ({ ...p, harness: [...p.harness] })) }; // P444: 고르면 한 줄 안내할 이름(막지 않는다)
}

export function keysHandlers(b, pcOnly) {
  const launchers = () => { try { return b.features && b.features.launchers ? b.features.launchers.data().items : []; } catch { return []; } };
  const checkName = (name) => {
    if (!validKeyName(name)) throw Object.assign(apiError('bad_key_name', 'key name must look like an environment variable (A-Z, 0-9, _)'), { key: 'p444.err.badName' });
    if (reservedKeyName(name)) throw Object.assign(apiError('bad_key_name', 'the board or the OS sets this variable'), { key: 'p444.err.keyReserved', vars: { name } });
  };
  return {
    'keys.list': () => keysView(b.keys, launchers()),
    'keys.set': pcOnly(async (p) => {
      const name = String(p.name || '').trim();
      checkName(name);
      const r = await b.keys.set(name, p.value);
      b.store.addEvent(null, 'key_set', { name });
      return { name: r.name, present: true, changedAt: r.changedAt };
    }),
    'keys.remove': pcOnly((p) => {
      const name = String(p.name || '').trim();
      if (!validKeyName(name)) throw Object.assign(apiError('bad_key_name', 'key name must look like an environment variable (A-Z, 0-9, _)'), { key: 'p444.err.badName' });
      const r = b.keys.remove(name);
      if (r.removed) b.store.addEvent(null, 'key_removed', { name });
      return { name, present: false };
    }),
  };
}
