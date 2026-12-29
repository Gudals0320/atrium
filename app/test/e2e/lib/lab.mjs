// 시험 폴더 자리: 창 시험·실제 에이전트 시험이 만드는 폴더(mtask-*)는 모두 신뢰된 시험 루트 아래 atrium-lab 하나에 둔다.
// 자리는 이 파일만 정한다. 다른 곳에 두려면 MT_E2E_LAB=<절대 경로, 마지막 이름은 atrium-lab으로 시작>(ATRIUM_*는 시험 머리와 clean-env.sh가 지우므로 쓰지 않는다).
// 쓰기:
//   import { labDir, labRe, labSlug } from './lib/lab.mjs';
//   const DIR = labDir('mtask-p999-a');            // 자리를 돌려주고 이 실행을 주인으로 적는다(폴더는 시험이 만든다)
//   if (!labRe(/^mtask-p999-/).test(DIR)) throw …  // 이 시험의 폴더인지(시험 폴더 자리 바로 아래의 이름부터 본다)
//   labSlug('mtask-p999-a')                        // ~/.claude/projects 아래의 폴더 이름
// 손으로: node app/test/e2e/lib/lab.mjs list | new <이름> | rm <이름> | sweep
// 치우기(지우는 코드는 여기뿐이다):
//   · 주인 표식은 atrium-lab/.lab/owners/<이름>.json(실행 ID, PID, 프로세스가 시작한 때, 워크트리, 판의 데이터 폴더). 폴더 안에 두면 시험이 지우거나 시험 저장소의 git에 보인다.
//   · 끝내는 단계(stop·clean 등)나 단계가 없는 시험이 끝날 때 판이 꺼져 있으면 자기 폴더를 지운다. 판이 살아 있으면 두고, 판을 끄는 단계가 지운다.
//   · 다음 실행이 처음 자리를 물을 때, 주인이 모두 죽었고 12시간 넘게 쓰지 않은 폴더를 지운다.
//   · 지우지 않는 것: 주인(프로세스나 그 판)이 살아 있는 폴더, 표식이 없는 폴더, 표식보다 먼저 있던 폴더, 누가 쓰는 폴더, atrium-lab 밖.
//   · 누가 쓰는지는 이름을 바꿔 본다: 프로세스의 작업 폴더이거나 열린 파일이 있으면 Windows가 거절한다. 바뀌면 .lab/trash 안에서 지운다.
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
export const OLD_TRUSTED = ['mtask-p211-a', 'mtask-p229-a', 'mtask-p71-repo', 'mtask-p75-repo'];
export const SAFE_MS = 12 * 3600 * 1000;
const NAME_RE = /^(mtask-[^\\/:*?"<>|]*[^\\/:*?"<>|. ]|atrium-demo)$/i; // 자리 바로 아래에 둘 수 있는 이름
const END_RE = /^-{0,2}(stop|clean|cleanup|end|teardown|dirs)$/i;
const RENAME_BUSY = ['EPERM', 'EBUSY', 'EACCES'];

const fold = (p) => path.resolve(p).toLowerCase();
const inside = (p, root) => { const r = path.relative(fold(root), fold(p)); return !!r && r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r); };
const lstat = (p) => { try { return fs.lstatSync(p); } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw e; } };
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // 끝낼 때(exit)도 쓰므로 동기로 기다린다

// 환경 변수 → 자리. 틀린 값이면 던진다(지우는 코드가 엉뚱한 폴더를 보지 않게)
export function labPlace(value) {
  if (!value) return TRUST_ROOT + '\\' + LAB_NAME;
  if (!path.isAbsolute(value) || !path.basename(path.resolve(value)).toLowerCase().startsWith(LAB_NAME)) throw new Error('MT_E2E_LAB=' + value + ': 절대 경로이고 마지막 이름이 ' + LAB_NAME + '으로 시작해야 한다');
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
  try { const t = Number(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '([DateTimeOffset](Get-Process -Id ' + Number(pid) + ' -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()'], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()); return Number.isFinite(t) && t > 0 ? t : null; } catch { return null; }
}

// 자리 하나를 다루는 것 한 벌. 시험(app/test/lab.test.mjs)은 임시 폴더와 가짜 시계·프로세스로 만든다
export function makeLab({ dir = LAB, root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'), pid = process.pid, started = Date.now() - process.uptime() * 1000, script = path.basename(process.argv[1] || ''),
  now = Date.now, uptime = os.uptime, alive = pidAlive, startOf = pidStart, safeMs = SAFE_MS, waitMs = 6000, say = (s) => console.error('[lab] ' + s) } = {}) {
  labPlace(dir);
  const META = path.join(dir, '.lab'), OWNERS = path.join(META, 'owners'), TRASH = path.join(META, 'trash'), LOCK = path.join(META, 'lock');
  const me = { run: Math.round(started).toString(36) + '-' + pid, pid, started: Math.round(started), root, script, board: null };
  const mine = new Set();
  let swept = false, seenUp = false;
  const fileOf = (name) => path.join(OWNERS, name.toLowerCase() + '.json');
  const nameOf = (rel) => { const n = String(rel).split(/[\\/]/)[0]; if (!NAME_RE.test(n) || String(rel).split(/[\\/]/).includes('..')) throw new Error('시험 폴더 이름: ' + rel + ' (mtask-<작업>…으로 시작한다)'); return n; };
  // atrium-lab과 그 관리 폴더가 진짜 폴더인가. 링크면 다른 곳을 지울 수 있어 아무것도 지우지 않는다
  const real = () => [dir, META, OWNERS, TRASH].every((d) => { const s = lstat(d); return !s || (s.isDirectory() && !s.isSymbolicLink()); });
  const read = (name) => { try { const x = JSON.parse(fs.readFileSync(fileOf(name), 'utf8')); return x && x.name && Array.isArray(x.runs) ? x : null; } catch { return null; } };
  const save = (x) => { const f = fileOf(x.name), t = f + '.' + me.run + '.tmp'; fs.writeFileSync(t, JSON.stringify(x)); fs.renameSync(t, f); };
  const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };

  // 한 번에 한 실행만 표식을 고치고 폴더 이름을 바꾼다. 쥔 채 죽은 실행의 잠금은 이름을 바꿔 걷는다
  function locked(fn) {
    const t0 = Date.now();
    for (;;) {
      try { fs.mkdirSync(OWNERS, { recursive: true }); fs.writeFileSync(LOCK, String(pid), { flag: 'wx' }); break; } catch (e) {
        if (!['EEXIST', 'ENOENT', ...RENAME_BUSY].includes(e.code)) throw e;
        let held = null; try { held = Number(fs.readFileSync(LOCK, 'utf8')) || null; } catch {}
        let old = 0; try { old = Date.now() - fs.statSync(LOCK).mtimeMs; } catch {}
        if (held ? !alive(held) : old > 10000) { const t = LOCK + '.' + me.run; try { fs.renameSync(LOCK, t); if ((Number(fs.readFileSync(t, 'utf8')) || null) === held) fs.unlinkSync(t); else fs.renameSync(t, LOCK); } catch {} }
        if (Date.now() - t0 > 15000) throw new Error('시험 폴더 잠금을 얻지 못했다: ' + LOCK);
        nap(25);
      }
    }
    // 기다리는 사이 다른 실행이 빈 자리를 걷었을 수 있어 다시 만든다
    try { fs.mkdirSync(OWNERS, { recursive: true }); return fn(); } finally { try { fs.unlinkSync(LOCK); } catch {} }
  }

  // PID가 살아 있고, 적어 둔 때에 시작한 그 프로세스인가. deep이면 PID가 다시 쓰였는지도 본다(느려서 오래된 것만)
  const same = (p, at, deep) => { if (!p || !alive(p)) return false; if (at && at < now() - uptime() * 1000 - 60000) return false; if (!deep || !at) return true; const s = startOf(p); return s == null || s <= at + 5000; };
  function boardUp(b, deep = false) { if (!b || !b.dataDir) return false; let i = null; try { i = JSON.parse(fs.readFileSync(path.join(b.dataDir, 'backend.json'), 'utf8')); } catch { return false; } return same(i.pid, Number(i.startedAt) || 0, deep); }
  const living = (r, deep = false) => same(r.pid, r.started, deep) || boardUp(r.board, deep);

  // 이름 하나에 이 실행을 주인으로 적는다. 표식 없이 이미 있던 폴더는 남의 것으로 적어 지우지 않는다
  function claim(rel) {
    const name = nameOf(rel);
    if (mine.has(name.toLowerCase())) return;
    if (!swept) { swept = true; try { sweep(); } catch (e) { say('치우기 실패: ' + e.message); } }
    locked(() => {
      const x = read(name) || { name, foreign: !!lstat(path.join(dir, name)), runs: [] };
      x.runs = x.runs.filter((r) => r.run !== me.run && (r.root !== root || living(r)));
      x.runs.push({ ...me, at: now() }); save(x);
    });
    mine.add(name.toLowerCase());
  }
  const labDirOf = (rel) => { const name = nameOf(rel); if (dir === LAB && OLD_TRUSTED.includes(name.toLowerCase())) return TRUST_ROOT + '\\' + rel; claim(rel); return dir + (dir.includes('\\') ? '\\' : path.sep) + rel; };

  // 이 실행이 쓰는 판. 판 값을 보는 곳(dev-board.mjs isolationProblems)이 부른다: 폴더는 이 판이 살아 있는 동안 주인이 있다
  function board(env) {
    const d = env.ATRIUM_DATA_DIR || env.MTASK_DATA_DIR; if (!d) return;
    const b = { session: env.ATRIUM_TERMINAL_SESSION || env.ATRIUM_HERDR_SESSION || null, port: env.ATRIUM_PORT || null, dataDir: path.resolve(d) };
    if (boardUp(b)) seenUp = true;
    if (!me.board || me.board.dataDir !== b.dataDir) { me.board = b; if (mine.size) locked(() => { for (const n of mine) { const x = read(n); const r = x && x.runs.find((y) => y.run === me.run); if (r) { r.board = b; save(x); } } }); }
  }

  // 지우기: .lab/trash로 옮긴 것만 지운다. 링크는 끊고, 폴더는 진짜 자리가 trash 안일 때만 들어간다
  function wipe(p) {
    const s = lstat(p); if (!s) return;
    if (s.isSymbolicLink() || !s.isDirectory()) { try { fs.unlinkSync(p); } catch (e) { if (!RENAME_BUSY.includes(e.code) || s.isSymbolicLink()) throw e; fs.chmodSync(p, 0o666); fs.unlinkSync(p); } return; }
    if (!inside(fs.realpathSync.native(p), fs.realpathSync.native(TRASH))) throw new Error('trash 밖을 가리킨다: ' + p);
    for (const n of fs.readdirSync(p)) wipe(path.join(p, n));
    fs.rmdirSync(p);
  }
  const emptyTrash = () => { if (!real()) return; for (const n of ls(TRASH)) { try { wipe(path.join(TRASH, n)); } catch (e) { say('덜 지움(다음에 다시): ' + path.join(TRASH, n) + ' ' + e.message); } } };

  // 폴더 하나를 치운다. may(표식)가 까닭을 돌려주면 두고 그 까닭을, 치웠으면 null
  function take(name, may) {
    if (!real()) return 'atrium-lab이나 관리 폴더가 링크다';
    return locked(() => {
      const x = read(name); if (!x) return '표식이 없다';
      const p = path.join(dir, nameOf(x.name)); if (path.dirname(p) !== path.resolve(dir) || x.name.toLowerCase() !== name.toLowerCase()) return '표식이 다른 폴더를 가리킨다';
      if (!lstat(p)) { const why = may(x); if (!why) fs.rmSync(fileOf(name), { force: true }); return why; }
      if (x.foreign) return '표식보다 먼저 있던 폴더다';
      const why = may(x); if (why) return why;
      fs.mkdirSync(TRASH, { recursive: true });
      try { fs.renameSync(p, path.join(TRASH, name + '-' + me.run + '-' + Math.random().toString(36).slice(2, 8))); } catch (e) { if (RENAME_BUSY.includes(e.code)) return 'busy'; throw e; }
      fs.rmSync(fileOf(name), { force: true });
      return null;
    });
  }
  // 비었으면 atrium-lab도 지운다. rmdir은 빈 폴더만 지우므로 그 사이 생긴 것은 남는다
  function tidy() {
    if (!lstat(dir) || !real()) return;
    const empty = locked(() => {
      if (ls(dir).some((n) => n !== '.lab') || ls(OWNERS).length || ls(TRASH).length) return false;
      for (const d of [TRASH, OWNERS]) { try { fs.rmdirSync(d); } catch {} }
      return true;
    });
    if (empty) { try { fs.rmdirSync(META); fs.rmdirSync(dir); } catch {} } // 그 사이 다른 실행이 잠금을 쥐었으면 비어 있지 않아 남는다
  }

  // 주인 없는 오래된 폴더를 치운다 → [{ name, gone, why }]
  function sweep() {
    if (!lstat(dir)) return [];
    if (!real()) { say(dir + ' 또는 그 관리 폴더가 링크다: 치우지 않는다'); return []; }
    const out = [];
    for (const f of ls(OWNERS).filter((n) => n.endsWith('.json'))) {
      const name = f.slice(0, -5);
      const why = take(name, (x) => { const last = Math.max(0, ...x.runs.map((r) => r.at || 0)); if (x.runs.some((r) => living(r, now() - last > safeMs))) return '주인이 살아 있다'; return now() - last > safeMs ? null : '아직 오래되지 않았다'; });
      out.push({ name, gone: !why, why: why === 'busy' ? '누가 쓰고 있다' : why });
    }
    emptyTrash(); tidy();
    return out;
  }

  // 이 워크트리의 폴더를 치운다(끝내는 단계). 끈 프로세스가 손을 놓을 때까지 잠깐 기다린다. 다른 워크트리의 산 주인이나 최근 주인이 있으면 둔다
  function release(names = [...mine]) {
    const out = [], t0 = Date.now();
    for (const name of names) {
      for (;;) {
        const why = take(name, (x) => { const other = x.runs.filter((r) => r.run !== me.run); if (other.some((r) => living(r))) return '다른 주인이 살아 있다'; return other.some((r) => r.root !== root && now() - (r.at || 0) <= safeMs) ? '다른 워크트리가 최근에 썼다' : null; });
        if (why === 'busy' && Date.now() - t0 < waitMs) { nap(300); continue; }
        if (why && why !== '표식이 없다') say('남김 ' + path.join(dir, name) + ': ' + (why === 'busy' ? '누가 쓰고 있다' : why));
        out.push({ name, gone: !why, why }); break;
      }
      mine.delete(name.toLowerCase());
    }
    emptyTrash(); tidy();
    return out;
  }
  // 폴더를 만들지 않은 이름의 표식을 걷는다(자리만 물은 실행이 atrium-lab을 남기지 않게)
  function forget() { for (const n of [...mine]) { if (lstat(path.join(dir, n))) continue; take(n, (x) => (x.runs.some((r) => r.run !== me.run) ? '다른 주인이 있다' : null)); mine.delete(n); } tidy(); }

  // 프로세스가 끝날 때: 판이 꺼졌고 끝내는 단계거나 단계 없는 시험이면 지우고, 아니면 다음 단계를 위해 둔다
  function atExit({ argv = process.argv.slice(2), env = process.env } = {}) {
    if (!mine.size) return;
    const step = Object.entries(env).filter(([k]) => /(^|_)(STAGE|STEP|PHASE)$/.test(k)).map(([, v]) => v);
    const end = [...argv, ...step].some((a) => END_RE.test(a)) || /-clean\.mjs$/.test(script);
    const up = boardUp(me.board);
    if (!up && (end || (!argv.length && !step.length && seenUp))) return release();
    if (up && end) say('판이 아직 살아 있어 시험 폴더를 두었다(' + me.board.dataDir + ')');
    forget();
  }
  function list() { return ls(dir).filter((n) => n !== '.lab').map((n) => { const x = read(n); return { name: n, owner: !x ? '표식 없음' : x.foreign ? '표식보다 먼저 있던 폴더' : x.runs.some((r) => living(r)) ? '살아 있음' : '없음', runs: x ? x.runs : [] }; }); }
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
  if (what === 'list') { const l = L.list(); console.log(l.length ? l.map((x) => x.name + '  주인: ' + x.owner + (x.runs.length ? '  ' + x.runs.map((r) => r.script + ' pid ' + r.pid + ' ' + new Date(r.at).toLocaleString()).join(', ') : '')).join('\n') : LAB + ': 없음'); }
  else if (what === 'sweep') console.log(L.sweep().map((x) => (x.gone ? '지움 ' : '둠 ') + x.name + (x.why ? ': ' + x.why : '')).join('\n') || '치울 것 없음');
  else if (what === 'new' && name) { const d = L.labDir(name); L.board(process.env); fs.mkdirSync(d, { recursive: true }); console.log(d); }
  else if (what === 'rm' && name) { const r = L.release([name]); console.log(r[0].gone ? '지움 ' + name : '못 지움 ' + name + ': ' + r[0].why); process.exitCode = r[0].gone ? 0 : 1; }
  else { console.error('사용: node app/test/e2e/lib/lab.mjs list | new <이름> | rm <이름> | sweep'); process.exitCode = 2; }
}
