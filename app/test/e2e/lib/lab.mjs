// 시험 폴더 자리: 창 시험·실제 에이전트 시험이 만드는 폴더(mtask-*)는 모두 신뢰된 시험 루트 아래 atrium-lab 하나에 둔다.
// 자리는 이 파일만 정한다. 다른 곳에 두려면 MT_E2E_LAB=<절대 경로, 마지막 이름은 atrium-lab으로 시작>(ATRIUM_*는 시험 머리와 clean-env.sh가 지우므로 쓰지 않는다).
// 쓰기:
//   import { labDir, labRe, labSlug } from './lib/lab.mjs';
//   const DIR = labDir('mtask-p999-a');            // 자리를 돌려주고 이 실행을 주인으로 적는다(폴더는 시험이 만든다)
//   if (!labRe(/^mtask-p999-/).test(DIR)) throw …  // 이 시험의 폴더인지(시험 폴더 자리 바로 아래의 이름부터 본다)
//   labSlug('mtask-p999-a')                        // ~/.claude/projects 아래의 폴더 이름
// 손으로: node app/test/e2e/lib/lab.mjs list | new <이름> | rm <이름> | sweep
// 치우기(지우는 코드는 여기뿐이다):
//   · 주인 표식은 atrium-lab/.lab/lab.db에 이름마다 적는다(실행 ID, PID, 프로세스가 시작한 때, 워크트리, 판들의 데이터 폴더). 폴더 안에 두면 시험이 지우거나 시험 저장소의 git에 보인다.
//     SQLite의 배타 잠금 안에서만 고치고 옮긴다. 쥔 프로세스가 죽으면 Windows가 풀고, 쓰다 만 것은 되돌아간다.
//   · 끝내는 단계(stop·clean 등)나 단계가 없는 시험이 끝날 때 판이 꺼져 있으면 자기 폴더를 지운다. 판이 살아 있으면 두고, 판을 끄는 단계가 지운다.
//   · 다음 실행이 처음 자리를 물을 때 주인을 본다. 주인이 모두 죽은 것을 처음 본 때를 적고, 그 뒤 12시간 넘게 그대로면 지운다(판이 다시 켜지는 틈이나 시계에 속지 않게). 처음에는 자기 워크트리의 폴더를 건너뛰고(앞 단계의 것일 수 있다) 끝날 때 본다.
//   · 지우지 않는 것: 주인(프로세스나 그 판)이 살아 있는 폴더, 표식이 없는 폴더, 표식보다 먼저 있던 폴더, 누가 쓰는 폴더, atrium-lab 밖.
//   · 누가 쓰는지는 이름을 바꿔 본다: 프로세스의 작업 폴더이거나 열린 파일이 있으면 Windows가 거절한다. 도는 실행 파일은 거절하지 않으므로 따로 열어 본다. 바뀌면 .lab/trash 안에서 지운다.
//   · 링크(정션·심볼릭 링크)는 따라가지 않고 링크만 끊는다. atrium-lab이 비면 그것도 지운다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TRUST_ROOT = 'C:\\Workspace'; // 신뢰된 시험 루트. git이 아닌 새 폴더는 이 폴더의 신뢰를 이어받는다
export const LAB_NAME = 'atrium-lab';
// 예외 하나: 신뢰를 이어받지 않아(git 저장소, AGY) 사람이 새 자리에서 한 번 답해야 하는 경로. 답을 받은 이름은 여기서 지우면 atrium-lab으로 간다.
// 이 폴더들은 atrium-lab 밖이라 이 파일이 지우지 않는다(시험의 stop이 지운다)
export const OLD_TRUSTED = ['mtask-p211-a', 'mtask-p229-a', 'mtask-p75-repo'];
export const SAFE_MS = 12 * 3600 * 1000;
const NAME_RE = /^(mtask-[^\\/:*?"<>|]*[^\\/:*?"<>|. ]|atrium-demo)$/i; // 자리 바로 아래에 둘 수 있는 이름
const END_RE = /^-{0,2}(stop|clean|cleanup|end|teardown|dirs)$/i;
const RENAME_BUSY = ['EPERM', 'EBUSY', 'EACCES'];
const LOCK_MS = 15000;
const REAL_DATA = ['atrium', 'multitask'].map((x) => path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), x)); // 실제 판은 시험 폴더의 주인이 아니다

const fold = (p) => path.resolve(p).toLowerCase();
const inside = (p, root) => { const r = path.relative(fold(root), fold(p)); return !!r && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
const lstat = (p) => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; } };
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // 끝낼 때(exit)도 쓰므로 동기로 기다린다

// 환경 변수 → 자리. 틀린 값이면 던진다(지우는 코드가 엉뚱한 폴더를 보지 않게)
export function labPlace(value) {
  if (!value) return TRUST_ROOT + '\\' + LAB_NAME;
  if (!path.isAbsolute(value) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(value)) || !/^atrium-lab(-[\w-]+)?$/i.test(path.basename(path.resolve(value)))) throw new Error('MT_E2E_LAB=' + value + ': 드라이브부터 적은 절대 경로이고 마지막 이름이 ' + LAB_NAME + '이나 ' + LAB_NAME + '-<이름>이어야 한다');
  return path.resolve(value);
}
export const LAB = labPlace(process.env.MT_E2E_LAB);

// 시험 폴더 자리 안의 경로면 그 자리부터의 상대 경로(mtask-…), 아니면 null. 예외 경로는 옛 자리에서도 받는다
export function relOf(dir, lab = LAB) {
  if (!dir) return null;
  if (inside(dir, lab)) return path.resolve(dir).slice(path.resolve(lab).length + 1);
  if (inside(dir, TRUST_ROOT)) { const rel = path.resolve(dir).slice(path.resolve(TRUST_ROOT).length + 1); if (OLD_TRUSTED.includes(rel.split(/[\\/]/)[0].toLowerCase())) return rel; }
  return null;
}
export const labRe = (re) => ({ test: (dir) => { const r = relOf(dir), ok = r != null && new RegExp(re.source, re.flags.replace(/[gy]/g, '')).test(r); if (ok && inside(dir, LAB)) the().claim(r); return ok; } }); // 맞으면 이 실행의 폴더로 적는다
// 옛 자리(신뢰된 시험 루트 바로 아래)의 시험 폴더인가: 판 막기(dev-board.mjs, board-agent.mjs)가 거절한다
export function oldPlace(dir) { return !!dir && inside(dir, TRUST_ROOT) && relOf(dir) == null && NAME_RE.test(path.relative(path.resolve(TRUST_ROOT), path.resolve(dir)).split(/[\\/]/)[0]); }

// 살아 있는가(신호 0). PID는 다시 쓰이므로 적어 둔 때보다 늦게 시작한 프로세스면 죽은 것으로 본다. 모르면 살아 있다고 본다
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
function pidStart(pid) { // 프로세스가 시작한 때(ms). 모르면 null
  if (process.platform !== 'win32') return null;
  try { const t = Number(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '([DateTimeOffset](Get-Process -Id ' + Number(pid) + ' -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()'], { encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()); return Number.isFinite(t) && t > 0 ? t : null; } catch { return null; }
}

// 자리 하나를 다루는 것 한 벌. 시험(app/test/lab.test.mjs)은 임시 폴더와 가짜 시계·프로세스로 만든다
export function makeLab({ dir = LAB, root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'), pid = process.pid, started = Date.now() - process.uptime() * 1000, script = path.basename(process.argv[1] || ''),
  now = Date.now, alive = pidAlive, startOf = pidStart, safeMs = SAFE_MS, waitMs = 6000, lockMs = LOCK_MS, say = (s) => console.error('[lab] ' + s) } = {}) {
  labPlace(dir);
  const META = path.join(dir, '.lab'), TRASH = path.join(META, 'trash'), DB = path.join(META, 'lab.db');
  const rand = () => Math.random().toString(36).slice(2, 10);
  const me = { run: Math.round(started).toString(36) + '-' + pid, pid, started: Math.round(started), root, script, boards: [] };
  const mine = new Set();
  const pending = new Set(); // 자리는 주었지만 주인을 적지 못한 이름. 다음에 표식을 적을 때 함께 적는다
  let swept = false, seenUp = false, failed = false;
  const nameOf = (rel) => { const n = String(rel).split(/[\\/]/)[0]; if (!NAME_RE.test(n) || String(rel).split(/[\\/]/).includes('..')) throw new Error('시험 폴더 이름: ' + rel + ' (mtask-<작업>…으로 시작한다)'); return n; };
  const at = (name) => path.join(dir, name);
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  // atrium-lab과 그 관리 폴더가 진짜 폴더인가. 링크면 다른 곳을 지울 수 있어 아무것도 지우지 않는다
  const real = () => [dir, META, TRASH].every((d) => { const s = lstat(d); return !s || (s.isDirectory() && !s.isSymbolicLink()); });

  // 표식 파일 하나를 배타로 쥔다. 다른 실행이 쥐었거나 빈 자리를 걷는 중이면 기다린다. 한 번 실패한 뒤에는 짧게만, 망가진 파일이면 기다리지 않는다
  function openDb(file) {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite'), t0 = Date.now(), max = failed ? Math.min(lockMs, 500) : lockMs;
    for (;;) {
      let db = null;
      try { fs.mkdirSync(META, { recursive: true }); db = new DatabaseSync(file); db.exec('PRAGMA busy_timeout = ' + Math.min(max, 2000) + '; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owners (name TEXT PRIMARY KEY, data TEXT NOT NULL)'); return db; } catch (e) {
        try { if (db) db.close(); } catch {}
        const bad = [11, 26].includes(e.errcode); // SQLITE_CORRUPT, SQLITE_NOTADB
        if (bad || Date.now() - t0 > max) { failed = true; throw Object.assign(new Error('시험 폴더 표식을 열지 못했다(' + file + '): ' + e.message), { lab: true, bad }); }
        nap(50);
      }
    }
  }
  const ops = (db) => {
    const parse = (r) => { try { const x = JSON.parse(r.data); return x && typeof x.name === 'string' && x.name.toLowerCase() === r.name && Array.isArray(x.runs) && x.runs.every((y) => y && typeof y === 'object') ? x : null; } catch { return null; } };
    return {
      get: (n) => { const r = db.prepare('SELECT name, data FROM owners WHERE name = ?').get(n.toLowerCase()); return r ? parse(r) : null; },
      put: (x) => { db.prepare('INSERT OR REPLACE INTO owners VALUES (?, ?)').run(x.name.toLowerCase(), JSON.stringify(x)); },
      del: (n) => { db.prepare('DELETE FROM owners WHERE name = ?').run(n.toLowerCase()); },
      names: () => db.prepare('SELECT name FROM owners ORDER BY name').all().map((r) => r.name),
    };
  };
  const olds = () => ls(META).filter((f) => /^old-\w+\.db$/.test(f)).map((f) => path.join(META, f));
  // 걷으려고 이름을 바꾼 표식 파일(tidy)에 남은 주인을 새 파일로 옮긴다. 새 파일을 쥔 채 무엇보다 먼저 하므로 그 틈의 주인을 못 보는 실행이 없다.
  // 옛 줄부터 지운다: 여기서 죽으면 표식을 잃어 그 폴더를 아무도 지우지 않을 뿐이다(거꾸로면 끝난 표식이 되살아난다)
  function absorb(q) {
    for (const f of olds()) {
      let db; try { db = openDb(f); } catch (e) { if (e.bad) continue; throw e; }
      try {
        const o = ops(db);
        for (const x of o.names().map(o.get).filter(Boolean)) { const y = q.get(x.name); if (y) { x.foreign = x.foreign || y.foreign; x.runs = [...x.runs.filter((r) => !y.runs.some((s) => s.run === r.run)), ...y.runs]; } q.put(x); }
        db.exec('DELETE FROM owners; COMMIT');
      } finally { db.close(); }
      try { fs.unlinkSync(f); } catch {}
    }
  }
  // 표식 파일을 배타로 쥐고 fn(q)를 한다. fn이 던지면 표식은 그대로다
  function locked(fn) {
    const db = openDb(DB), q = ops(db);
    try {
      if (olds().length) { absorb(q); db.exec('COMMIT; BEGIN EXCLUSIVE'); }
      const r = fn(q); db.exec('COMMIT'); failed = false; return r;
    } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; } finally { db.close(); }
  }

  // PID가 살아 있고, 적어 둔 때에 시작한 그 프로세스인가. 한 시간 넘은 것은 PID가 다시 쓰였는지도 본다(느려서 PID마다 한 번). 모르면 살아 있다고 본다
  const starts = new Map();
  const same = (p, since) => { if (!p || !alive(p)) return false; if (!since || now() - since < 3600000) return true; if (!starts.has(p)) starts.set(p, startOf(p)); const s = starts.get(p); return s == null || s <= since + 5000; };
  const boardUp = (d) => { let i = null; try { i = JSON.parse(fs.readFileSync(path.join(d, 'backend.json'), 'utf8')); } catch { return false; } return !!i && same(i.pid, Number(i.startedAt) || 0); };
  const living = (r) => r.run === me.run || same(r.pid, r.started) || (r.boards || []).some(boardUp);
  // 주인이 죽은 것을 처음 본 때(gone)를 적는다. 살아 있으면 지우고, 그 뒤에 판이 다시 켜졌던 자취(판 기록 파일이 바뀐 때)가 있으면 그때로 미룬다 → 죽은 지 오래됐나
  const boardLast = (r) => Math.min(now(), Math.max(0, ...(r.boards || []).map((d) => { try { return fs.statSync(path.join(d, 'logs', 'backend.log')).mtimeMs; } catch { return 0; } })));
  const expired = (r) => { if (living(r)) { delete r.gone; return false; } r.gone = Math.max(r.gone ?? now(), boardLast(r)); return now() - r.gone > safeMs; };

  // 이름들에 이 실행을 주인으로 적는다. 표식 없이 이미 있던 폴더는 남의 것으로 적어 지우지 않는다. 적지 못한 이름은 다음에 함께 적는다
  function mark(names) {
    try {
      locked((q) => {
        for (const name of names) {
          const there = !!lstat(at(name)), x = q.get(name) || { name, foreign: there, runs: [] };
          if (!there) x.foreign = false;
          x.runs = x.runs.filter((r) => r.run !== me.run && (r.root !== root || living(r))); x.runs.push({ ...me }); q.put(x);
        }
      });
      for (const n of names) { pending.delete(n); mine.add(n); }
    } catch (e) { if (!told) say('주인을 적지 못했다(남은 폴더는 손으로 지운다): ' + e.message); told = true; }
  }
  let told = false;
  function claim(rel) {
    const name = nameOf(rel).toLowerCase();
    if (mine.has(name)) return;
    if (!swept) { swept = true; try { sweep({ auto: true }); } catch (e) { say('치우기 실패: ' + e.message); } }
    pending.add(name); mark([...pending]);
  }
  const labDirOf = (rel) => { const name = nameOf(rel); if (dir === LAB && OLD_TRUSTED.includes(name.toLowerCase())) return TRUST_ROOT + '\\' + rel; claim(rel); return dir + (dir.includes('\\') ? '\\' : path.sep) + rel; };

  // 이 실행이 쓰는 판(여럿일 수 있다). 판 값을 보는 곳(dev-board.mjs assertIsolated, p9-guard.mjs)이 부른다: 폴더는 이 판이 살아 있는 동안 주인이 있다
  function board(env) {
    const v = env.ATRIUM_DATA_DIR || env.MTASK_DATA_DIR; if (!v || REAL_DATA.some((x) => fold(x) === fold(v))) return;
    const d = path.resolve(v); if (boardUp(d)) seenUp = true;
    if (me.boards.includes(d)) return;
    me.boards.push(d);
    if (mine.size || pending.size) mark([...mine, ...pending]);
  }

  // 지우기: .lab/trash로 옮긴 것만 지운다. 링크는 끊고, 폴더는 진짜 자리가 trash 안일 때만 들어간다
  function wipe(p) {
    const s = lstat(p); if (!s) return;
    if (s.isSymbolicLink() || !s.isDirectory()) { try { fs.unlinkSync(p); } catch (e) { if (!RENAME_BUSY.includes(e.code) || s.isSymbolicLink()) throw e; fs.chmodSync(p, 0o666); fs.unlinkSync(p); } return; }
    if (!inside(fs.realpathSync.native(p), fs.realpathSync.native(TRASH))) throw new Error('trash 밖을 가리킨다: ' + p);
    for (const n of fs.readdirSync(p)) wipe(path.join(p, n));
    fs.rmdirSync(p);
  }
  const emptyTrash = () => { if (!real()) return; for (const n of ls(TRASH)) { try { wipe(path.join(TRASH, n)); } catch (e) { if (e.code !== 'ENOENT') say('덜 지움(다음에 다시): ' + path.join(TRASH, n) + ' ' + e.message); } } };
  // 폴더 안의 실행 파일이 돌고 있는가. 도는 것은 쓰기로 열리지 않는다(EBUSY). 링크는 따라가지 않는다
  function running(p) {
    const s = lstat(p); if (!s || s.isSymbolicLink()) return false;
    if (s.isDirectory()) return fs.readdirSync(p).some((n) => running(path.join(p, n)));
    if (!/\.(exe|dll|node)$/i.test(p)) return false;
    try { fs.closeSync(fs.openSync(p, 'r+')); return false; } catch (e) { return e.code === 'EBUSY'; }
  }

  // 폴더 하나를 치운다. may(표식)가 까닭을 돌려주면 두고 그 까닭을, 치웠으면 null. may가 고친 표식은 남긴다
  function take(name, may) {
    if (!real()) return 'atrium-lab이나 관리 폴더가 링크다';
    return locked((q) => {
      const x = q.get(name); if (!x) return '표식이 없다';
      const p = at(nameOf(x.name)); if (path.dirname(p) !== path.resolve(dir)) return '표식이 다른 폴더를 가리킨다';
      const why = may(x); if (why) { q.put(x); return why; }
      if (lstat(p)) {
        if (x.foreign) { q.put(x); return '표식보다 먼저 있던 폴더다'; }
        if (running(p)) { q.put(x); return 'busy'; }
        fs.mkdirSync(TRASH, { recursive: true });
        try { fs.renameSync(p, path.join(TRASH, name + '-' + rand())); } catch (e) { if (RENAME_BUSY.includes(e.code)) { q.put(x); return 'busy'; } throw e; }
      }
      q.del(name);
      return null;
    });
  }
  const tryTake = (name, may) => { try { return take(name, may); } catch (e) { if (e.lab) throw e; return '실패: ' + e.message; } }; // 표식을 열지 못하면 이름마다 기다리지 않고 멈춘다
  const WHY = (why) => (why === 'busy' ? '누가 쓰고 있다' : why);

  // 표식이 없으면 관리 폴더를 걷고, 비었으면 atrium-lab도 지운다. rmdir은 빈 폴더만 지우므로 그 사이 생긴 것은 남는다.
  // 표식 파일은 이름을 바꾼 뒤(누가 열었으면 거절된다) 지운다. 그 사이 적힌 주인이 있으면 새 파일로 옮긴다(absorb)
  function tidy() {
    if (!lstat(dir) || !real() || ls(TRASH).length) return;
    if (lstat(DB)) { if (locked((q) => q.names().length)) return; try { fs.renameSync(DB, path.join(META, 'old-' + rand() + '.db')); } catch { return; } }
    if (olds().length) {
      let late = false;
      for (const f of olds()) { let db; try { db = openDb(f); } catch (e) { if (e.bad) continue; throw e; } const n = ops(db).names().length; db.close(); if (n) late = true; else { try { fs.unlinkSync(f); } catch {} } }
      if (late) return void locked(() => {});
    }
    for (const d of [TRASH, META, dir]) { try { fs.rmdirSync(d); } catch {} }
  }

  // 주인 없는 오래된 폴더를 치운다 → [{ name, gone, why }]. auto(실행의 처음): 이 워크트리의 것은 건너뛴다(앞 단계가 만든 것을 곧 이어 쓸 수 있다). 그것은 끝날 때 본다
  function sweep({ auto = false } = {}) {
    if (!lstat(dir)) return [];
    if (!real()) { say(dir + ' 또는 그 관리 폴더가 링크다: 치우지 않는다'); return []; }
    const out = [];
    for (const name of lstat(DB) ? locked((q) => q.names()) : []) {
      const why = tryTake(name, (x) => { if (auto && x.runs.some((r) => r.root === root)) return '이 워크트리가 썼다'; const done = x.runs.map(expired); return done.every(Boolean) ? null : x.runs.some((r) => !r.gone) ? '주인이 살아 있다' : '주인이 없어진 지 오래되지 않았다'; });
      out.push({ name, gone: !why, why: WHY(why) });
    }
    emptyTrash(); tidy();
    return out;
  }

  // 이 워크트리의 폴더를 치운다(끝내는 단계). 끈 프로세스가 손을 놓을 때까지 잠깐 기다린다. 이 워크트리의 산 실행이나 다른 워크트리의 주인이 있으면 둔다
  function release(names = [...mine]) {
    const out = [], t0 = Date.now();
    for (const name of names) {
      for (;;) {
        const why = tryTake(name, (x) => { const other = x.runs.filter((r) => r.run !== me.run), done = other.map(expired); return other.some((r) => !r.gone) ? '다른 주인이 살아 있다' : other.some((r, i) => r.root !== root && !done[i]) ? '다른 워크트리가 최근에 썼다' : null; });
        if (why === 'busy' && Date.now() - t0 < waitMs) { nap(300); continue; }
        if (why && why !== '표식이 없다') say('남김 ' + at(name) + ': ' + WHY(why));
        out.push({ name, gone: !why, why: WHY(why) }); break;
      }
      mine.delete(name.toLowerCase());
    }
    emptyTrash(); tidy();
    return out;
  }
  // 폴더를 만들지 않은 이름의 표식을 걷는다(자리만 물은 실행이 atrium-lab을 남기지 않게)
  function forget() { for (const n of [...mine]) { if (lstat(at(n))) continue; tryTake(n, (x) => (lstat(at(n)) ? '그 사이 생겼다' : x.runs.some((r) => r.run !== me.run) ? '다른 주인이 있다' : null)); mine.delete(n); } tidy(); }

  // 프로세스가 끝날 때: 판이 꺼졌고 끝내는 단계거나 단계 없는 시험이면 지우고, 아니면 다음 단계를 위해 둔다
  function atExit({ argv = process.argv.slice(2), env = process.env } = {}) {
    if (!mine.size) return;
    const step = Object.entries(env).filter(([k]) => /(^|_)(STAGE|STEP|PHASE)$/.test(k)).map(([, v]) => v);
    const end = [...argv, ...step].some((a) => END_RE.test(a)) || /-clean\.mjs$/.test(script);
    const up = me.boards.filter(boardUp);
    if (up.length && end) say('판이 아직 살아 있어 시험 폴더를 두었다(' + up.join(', ') + ')');
    if (!up.length && (end || (!argv.length && !step.length && seenUp))) release(); else forget();
    sweep(); // 이 실행이 쓰는 이름은 주인이 살아 있어 남는다
  }
  function list() { const l = ls(dir).filter((n) => n !== '.lab'); return !l.length ? [] : lstat(DB) ? locked((q) => l.map((n) => row(n, q.get(n)))) : l.map((n) => row(n, null)); }
  const row = (n, x) => ({ name: n, owner: !x ? '표식 없음' : x.foreign ? '표식보다 먼저 있던 폴더' : x.runs.some(living) ? '살아 있음' : '없음', runs: x ? x.runs : [] });
  return { dir, labDir: labDirOf, claim, board, up: () => { seenUp = true; }, sweep, release, forget, atExit, list, mine, me };
}

let one = null;
const the = () => { if (!one) { one = makeLab(); process.on('exit', () => { try { one.atExit(); } catch (e) { console.error('[lab] 치우기 실패: ' + e.message); } }); } return one; };
export const labDir = (rel) => the().labDir(rel);
export const labSlug = (rel) => labDir(rel).replace(/[^A-Za-z0-9]/g, '-');
// 판 값을 볼 때 부른다. 환경 변수로만 받은 대화 기록 폴더도 atrium-lab 안이면 주인을 적는다. 자리를 하나도 묻지 않은 프로세스에서는 아무것도 하지 않는다
export function noteBoard(env) { if (!one) return; for (const d of String(env.ATRIUM_CLAUDE_PROJECTS || '').split(';')) { if (d && inside(d, LAB)) { try { one.claim(relOf(d)); } catch {} } } one.board(env); }
export const noteUp = () => { if (one) one.up(); };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what = 'list', name] = process.argv.slice(2), L = makeLab();
  if (what === 'list') { const l = L.list(); console.log(l.length ? l.map((x) => x.name + '  주인: ' + x.owner + (x.runs.length ? '  ' + x.runs.map((r) => r.script + ' pid ' + r.pid + ' ' + new Date(r.started).toLocaleString()).join(', ') : '')).join('\n') : LAB + ': 없음'); }
  else if (what === 'sweep') console.log(L.sweep().map((x) => (x.gone ? '지움 ' : '둠 ') + x.name + (x.why ? ': ' + x.why : '')).join('\n') || '치울 것 없음');
  else if (what === 'new' && name) { const d = L.labDir(name); L.board(process.env); fs.mkdirSync(d, { recursive: true }); console.log(d); }
  else if (what === 'rm' && name) { const r = L.release([name]); console.log(r[0].gone ? '지움 ' + name : '못 지움 ' + name + ': ' + r[0].why); process.exitCode = r[0].gone ? 0 : 1; }
  else { console.error('사용: node app/test/e2e/lib/lab.mjs list | new <이름> | rm <이름> | sweep'); process.exitCode = 2; }
}
