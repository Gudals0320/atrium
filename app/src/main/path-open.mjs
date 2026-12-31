// P393: 터미널 글 속 경로를 PC에서 연다(창 main에서만). 창(renderer)은 IPC mt:pathStat·mt:pathOpen으로 부른다(preload.cjs).
// - stat: 드라이브 절대 경로만 본다(상대·UNC·이상한 값은 null). 한 번에 64개까지
// - open: 폴더는 탐색기(shell.openPath), 파일은 기본 앱(shell.openPath), 가운데 누르기는 고른 채 탐색기(shell.showItemInFolder).
//   실행 꼴은 늘 보이기만, 스크립트 꼴은 지금 연결된 프로그램이 스크립트 실행기이거나 모르면 보이기만(lib/paths.js openPlan). 연결은 확장자마다 한 번 찾는다.
// - 연결 찾기(Windows): HKCU …\FileExts\.<ext>\UserChoiceLatest·UserChoice의 ProgId, 없으면 HKCR\.<ext>의 기본값 → HKCR\<ProgId>\shell\open\command.
//   reg.exe 출력은 시스템 코드 페이지라 ASCII 밖 글자는 깨질 수 있지만 프로그램 이름(마지막 \ 뒤)만 쓴다.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { openPlan, commandExe, extOf, SCRIPT_EXTS } from '../renderer/lib/paths.js';

const MAX_LIST = 64;
const MAX_PATH = 1024;
const absOk = (p) => typeof p === 'string' && p.length <= MAX_PATH && /^[A-Za-z]:[\\/]/.test(p) && !/[\0\r\n]/.test(p)
  && !p.slice(2).includes(':') && !/[^.\\/ ][. ]+$/.test(p); // x.exe::$DATA, 'x.exe.'처럼 확장자를 숨기는 이름은 받지 않는다

// reg query 출력 한 덩이 → 값(형식 REG_… 뒤). 언어마다 "(기본값)" 이름이 달라 형식으로 찾는다
export function parseRegValue(out) {
  for (const line of String(out || '').split(/\r?\n/)) {
    const m = /\sREG_(?:SZ|EXPAND_SZ)\s+(.*)$/.exec(line);
    if (m) return m[1].trim() || null;
  }
  return null;
}

function regQuery(key, name) {
  return new Promise((resolve) => {
    execFile('reg.exe', ['query', key, ...(name ? ['/v', name] : ['/ve'])], { windowsHide: true, timeout: 3000 }, (err, stdout) => resolve(err ? null : parseRegValue(stdout)));
  });
}

// 확장자(점 없이) → 기본 앱 프로그램 이름(소문자, .exe 뺌) 또는 null(모름)
export async function regAssoc(ext) {
  if (process.platform !== 'win32' || !/^[a-z0-9-]{1,16}$/i.test(ext)) return null;
  const fe = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.' + ext;
  const progId = (await regQuery(fe + '\\UserChoiceLatest\\ProgId', 'ProgId')) || (await regQuery(fe + '\\UserChoiceLatest', 'ProgId')) || (await regQuery(fe + '\\UserChoice', 'ProgId')) || (await regQuery('HKCR\\.' + ext, null));
  if (!progId || /[\0\r\n]/.test(progId)) return null;
  const cmd = await regQuery('HKCR\\' + progId + '\\shell\\open\\command', null);
  return commandExe(cmd);
}

// shell: { openPath, showItemInFolder }(Electron shell), lookupAssoc: 확장자 → 프로그램 이름(시험은 가짜를 넣는다)
export function makePathOpener({ shell, lookupAssoc = regAssoc, log = () => {} }) {
  const assocCache = new Map(); // 확장자 → Promise<이름|null>(세션 동안)
  const assocOf = (ext) => {
    if (!assocCache.has(ext)) assocCache.set(ext, Promise.resolve().then(() => lookupAssoc(ext)).catch(() => null));
    return assocCache.get(ext);
  };
  const kindOf = async (p) => {
    if (!absOk(p)) return null;
    try { const st = await fs.promises.stat(p); return st.isDirectory() ? 'dir' : st.isFile() ? 'file' : null; } catch { return null; }
  };
  return {
    stat: async (list) => Promise.all((Array.isArray(list) ? list.slice(0, MAX_LIST) : []).map(kindOf)),
    open: async (req) => {
      const p = req && req.path, how = req && req.how;
      if (how !== 'open' && how !== 'reveal') return { ok: false, error: 'bad_how' };
      const kind = await kindOf(p);
      if (!kind) return { ok: false, error: 'not_found' };
      let plan = openPlan({ kind, how, path: p, assocExe: null });
      const ext = extOf(p);
      if (plan.blocked && SCRIPT_EXTS.has(ext)) plan = openPlan({ kind, how, path: p, assocExe: await assocOf(ext) }); // 스크립트 꼴만 연결을 본다
      if (plan.act === 'showItem') shell.showItemInFolder(p);
      else {
        const err = await shell.openPath(p);
        if (err) { log('pathOpen failed', err); return { ok: false, error: 'open_failed', did: plan.act, blocked: plan.blocked }; }
      }
      return { ok: true, did: plan.act, blocked: plan.blocked };
    },
  };
}
