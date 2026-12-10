// P444: 판의 키 보관함. 사람이 설정 › 키에서 넣은 API 키를 이름(환경 변수 꼴)으로 둔다.
// 값은 한 번 받고 다시 내보내지 않는다(창·휴대폰·API 응답·로그·판 기록·세션 기록). 밖으로 나가는 것은 이름·있음·바꾼 날뿐이다.
// 저장: <data>/keys/<이름>.bin = DPAPI(현재 사용자) 암호문(base64, dpapi.mjs, P359 SDK 키와 같은 엔트로피라 옛 key.bin을 그대로 옮길 수 있다),
//   <data>/keys/index.json = { names: { 이름: { changedAt } }, migrated: { relayKey } }. 푼 값은 이 백엔드 메모리에만 담고, 바꾸거나 지우면 버린다.
// 보안 수준: DPAPI 현재 사용자 범위라 같은 Windows 사용자로 도는 프로그램은 풀 수 있다. 다른 사용자·다른 PC로 옮긴 파일은 풀리지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { protect as dpapiProtect, unprotect as dpapiUnprotect } from './dpapi.mjs';
import { reservedKeyName } from './key-policy.mjs';

export const KEY_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
export const KEY_VALUE_MAX = 8192;
// 판 기능이 쓰는 이름(설정 › 키에 비어 있어도 줄로 보인다)
export const BOARD_KEYS = [
  { name: 'DEEPSEEK_API_KEY', use: 'balance' },
  { name: 'OPENROUTER_API_KEY', use: 'balance' },
  { name: 'ANTHROPIC_API_KEY', use: 'relay' },
];
export const RELAY_KEY = 'ANTHROPIC_API_KEY';
// 쓰는 곳 칸: 판 기능 이름 줄(BOARD_KEYS)에 더해 같은 키를 쓰는 다른 판 기능(음성 다듬기는 voice-fix.mjs VOICE_FIX_KEY)
export const BOARD_KEY_USES = [...BOARD_KEYS, { name: 'ANTHROPIC_API_KEY', use: 'voiceFix' }];
export const keysDirOf = (dataDir) => path.join(String(dataDir), 'keys');
export const keyFileOf = (dir, name) => path.join(dir, `${name}.bin`);
export const validKeyName = (n) => typeof n === 'string' && KEY_NAME_RE.test(n);
// 받은 값: 앞뒤 빈칸을 빼고 한 줄, 1~KEY_VALUE_MAX자
export function cleanValue(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > KEY_VALUE_MAX || /[\r\n\0]/.test(s)) return null;
  return s;
}
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
// 임시 파일에 쓰고 바꿔 단다(쓰다 끊겨도 반쪽 파일이 남지 않는다)
function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

export class KeyVault {
  constructor({ dataDir, protect = dpapiProtect, unprotect = dpapiUnprotect, now = () => Date.now(), log = () => {}, onChange = () => {} }) {
    this.dir = keysDirOf(dataDir);
    this.dataDir = dataDir;
    this.protect = protect; this.unprotect = unprotect; this.now = now; this.log = log; this.onChange = onChange;
    this.cache = new Map(); // 이름 → 푼 값(메모리만)
    this.pending = new Map(); // 이름 → 푸는 중인 약속(같은 값을 두 번 풀지 않게)
  }
  indexFile() { return path.join(this.dir, 'index.json'); }
  readIndex() {
    try { const j = JSON.parse(fs.readFileSync(this.indexFile(), 'utf8')); return { names: j && typeof j.names === 'object' && j.names ? j.names : {}, migrated: j && typeof j.migrated === 'object' && j.migrated ? j.migrated : {} }; }
    catch { return { names: {}, migrated: {} }; }
  }
  writeIndex(ix) { fs.mkdirSync(this.dir, { recursive: true }); writeAtomic(this.indexFile(), JSON.stringify(ix, null, 2) + '\n'); }
  has(name) { return validKeyName(name) && fs.existsSync(keyFileOf(this.dir, name)); }
  // 이름 목록(값 없음): [{ name, present, changedAt }]. 파일은 있는데 목록에 없는 이름(손으로 옮긴 파일)도 보인다
  list() {
    const ix = this.readIndex();
    const names = new Set(Object.keys(ix.names).filter(validKeyName));
    try { for (const f of fs.readdirSync(this.dir)) { const m = /^([A-Z_][A-Z0-9_]*)\.bin$/.exec(f); if (m && validKeyName(m[1])) names.add(m[1]); } } catch {}
    return [...names].sort().map((name) => ({ name, present: this.has(name), changedAt: (ix.names[name] && ix.names[name].changedAt) || null }));
  }
  async set(name, value) {
    if (!validKeyName(name)) throw err('bad_key_name', 'key name must look like an environment variable (A-Z, 0-9, _)', { key: 'p444.err.badName' });
    if (reservedKeyName(name)) throw err('bad_key_name', 'the board or the OS sets this variable', { key: 'p444.err.keyReserved', vars: { name } }); // P444: PATH·ATRIUM_* 따위
    const v = cleanValue(value);
    if (!v) throw err('bad_key_value', 'key value is empty, too long or has line breaks', { key: 'p444.err.badValue' });
    const b64 = await this.protect(v);
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(keyFileOf(this.dir, name), b64);
    const ix = this.readIndex();
    ix.names[name] = { changedAt: this.now() };
    this.writeIndex(ix);
    this.cache.delete(name); this.pending.delete(name);
    this.log(`key vault: ${name} set (${v.length} chars)`);
    this.onChange({ name, present: true });
    return { name, present: true, changedAt: ix.names[name].changedAt };
  }
  remove(name) {
    if (!validKeyName(name)) throw err('bad_key_name', 'key name must look like an environment variable (A-Z, 0-9, _)', { key: 'p444.err.badName' });
    let had = false;
    try { fs.unlinkSync(keyFileOf(this.dir, name)); had = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const ix = this.readIndex();
    if (ix.names[name]) { delete ix.names[name]; this.writeIndex(ix); had = true; }
    this.cache.delete(name); this.pending.delete(name);
    if (had) { this.log(`key vault: ${name} removed`); this.onChange({ name, present: false }); }
    return { name, present: false, removed: had };
  }
  // 판 안에서만 쓴다(음성·잔액·중계기·SDK 세션 env). 없거나 풀지 못하면 null. 값은 로그에 남기지 않는다
  async get(name) {
    if (!validKeyName(name)) return null;
    if (this.cache.has(name)) return this.cache.get(name);
    if (this.pending.has(name)) return this.pending.get(name);
    const file = keyFileOf(this.dir, name);
    let b64;
    try { b64 = fs.readFileSync(file, 'utf8').trim(); } catch { return null; }
    if (!b64) return null;
    const p = (async () => {
      try {
        const v = cleanValue(await this.unprotect(b64));
        if (this.pending.get(name) === p) { if (v) this.cache.set(name, v); this.pending.delete(name); }
        return v;
      } catch (e) {
        if (this.pending.get(name) === p) this.pending.delete(name);
        this.log(`key vault: ${name} could not be decrypted (${e.code || 'error'})`);
        return null;
      }
    })();
    this.pending.set(name, p);
    return p;
  }
  // 이름 여럿 → { 이름: 값 } (없는 이름은 빠진다)
  async values(names) {
    const out = {};
    for (const n of names || []) { const v = await this.get(n); if (v) out[n] = v; }
    return out;
  }
  // P359 SDK 키(<data>/auth-relay/key.bin)를 보관함 ANTHROPIC_API_KEY로 옮긴다. 한 번만(index.migrated.relayKey), 옛 파일은 남긴다(옛 판으로 내려도 돈다).
  //   같은 엔트로피의 DPAPI 암호문이라 풀지 않고 그대로 복사한다. 보관함에 이미 있으면 건드리지 않는다. 두 번 불러도 같다
  migrateRelayKey() {
    const ix = this.readIndex();
    if (ix.migrated.relayKey) return { migrated: false, why: 'done' };
    const old = path.join(String(this.dataDir), 'auth-relay', 'key.bin');
    let b64 = null;
    try { b64 = fs.readFileSync(old, 'utf8').trim(); } catch {}
    let copied = false;
    if (b64 && !this.has(RELAY_KEY)) {
      fs.mkdirSync(this.dir, { recursive: true });
      writeAtomic(keyFileOf(this.dir, RELAY_KEY), b64);
      let at = this.now();
      try { at = Math.round(fs.statSync(old).mtimeMs); } catch {}
      ix.names[RELAY_KEY] = { changedAt: at };
      copied = true;
    }
    ix.migrated.relayKey = this.now();
    this.writeIndex(ix);
    if (copied) this.log('key vault: SDK key moved from auth-relay/key.bin (old file kept)');
    return { migrated: copied, why: copied ? 'copied' : b64 ? 'vault_has_it' : 'no_old_key' };
  }
}
