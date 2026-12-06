// P449: 원격 기계의 판 명령(atrium) 자리. 모두 원격 판 폴더 ~/.atrium-remote/<판 터미널 세션>/ 안에만 둔다(hc와 같은 폴더):
//   node/bin/node              고정 버전 node linux-x64 공식 빌드(SHASUMS256.txt의 SHA-256을 코드에 고정, 이 PC와 원격에서 두 번 맞춘다)
//   lib/                       atrium 명령의 코드(bin/atrium-child.mjs와 그것이 부르는 src 파일, branch.mjs childBundle)와 상태 줄 명령(bin/atrium-statusline.mjs)
//   atrium-bin/atrium, mtask   sh 감싸개(그 node로 lib/bin/atrium-child.mjs). 원격 세션 env의 PATH 앞에만 둔다(hc가 든 bin/과 따로: 세션 PATH에 herdr-core를 올리지 않는다)
//   harness/agy/<en|ko>/AGENTS.md  판 AGY 안내문 + 원격 안내 줄(--add-dir로 준다)
//   sessions/<세션 ID>.token   원격 세션 토큰(700 폴더, 600 파일). env에는 토큰을 넣지 않는다
//   port                       원격 → 이 PC 통로의 원격 포트(원격 atrium이 ATRIUM_PORT_FILE로 먼저 읽는다)
//   cli.stamp                  올린 파일 묶음의 해시(같으면 다시 올리지 않는다)
// - 시스템·PATH·dotfile·~/.local/bin은 건드리지 않는다. 판 API 토큰·키 보관함 키는 보내지 않는다
import crypto from 'node:crypto';
import fs from 'node:fs';
import { sshRun } from './ssh.mjs';
import { remoteLayout } from './hc-remote.mjs';

// 이 판의 node와 같은 큰 버전(24)의 공식 linux-x64 빌드. sha256은 https://nodejs.org/dist/v24.19.0/SHASUMS256.txt
export const NODE_LINUX_PIN = Object.freeze({
  version: '24.19.0',
  target: 'linux-x64',
  file: 'node-v24.19.0-linux-x64.tar.gz',
  url: 'https://nodejs.org/dist/v24.19.0/node-v24.19.0-linux-x64.tar.gz',
  sha256: 'f625d97cd707df4ff96254916fbc5ff014f09c09effe5a1e0ca8f6d41a8789d4',
});
export const remoteNodePin = (arch) => (/^(x86_64|amd64)$/.test(String(arch || '')) ? NODE_LINUX_PIN : null);

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`; // sh 작은따옴표
const SID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const GUIDE_LANGS = Object.freeze(['en', 'ko']);

// 원격 판 폴더 안 자리(모두 posix 절대 경로)
export function cliLayout(home, session) {
  const { dir } = remoteLayout(home, session);
  return { dir, node: `${dir}/node/bin/node`, bin: `${dir}/atrium-bin`, lib: `${dir}/lib`, child: `${dir}/lib/bin/atrium-child.mjs`, statusline: `${dir}/lib/bin/atrium-statusline.mjs`,
    portFile: `${dir}/port`, sessions: `${dir}/sessions`, guideDir: (lang) => `${dir}/harness/agy/${GUIDE_LANGS.includes(lang) ? lang : 'en'}` };
}
// 원격 sh 감싸개: 자기 폴더의 node와 lib를 부른다(원격 PATH의 node를 쓰지 않는다)
export const cliShim = (name) => `#!/bin/sh\n# Atrium board (P449): the board command on a remote machine. Usage: ${name} help\nD=$(cd "$(dirname "$0")/.." && pwd)\nexec "$D/node/bin/node" "$D/lib/bin/atrium-child.mjs" "$@"\n`;
// 올릴 파일 묶음(원격 판 폴더 기준 상대 경로 → 글). bundle: { '<backend 안 상대 경로>': 글 }(childBundle + 상태 줄 명령), guides: { en, ko }
export function cliFiles({ bundle, guides }) {
  const out = {};
  for (const [rel, text] of Object.entries(bundle || {})) out[`lib/${rel}`] = text;
  out['lib/package.json'] = '{"type":"module"}\n'; // .mjs라 없어도 되지만 lib 아래 다른 파일이 생겨도 ESM으로
  out['atrium-bin/atrium'] = cliShim('atrium');
  out['atrium-bin/mtask'] = cliShim('mtask');
  for (const l of GUIDE_LANGS) if (guides && guides[l]) out[`harness/agy/${l}/AGENTS.md`] = `${guides[l]}\n`;
  return out;
}
export function filesStamp(files) {
  const h = crypto.createHash('sha256');
  for (const k of Object.keys(files).sort()) h.update(k).update('\0').update(String(files[k])).update('\0');
  return h.digest('hex').slice(0, 16);
}
// 상대 경로가 판 폴더 안에 머무는가(올리기 전에 이 PC에서 본다. 원격 스크립트도 다시 본다)
export const safeRel = (rel) => typeof rel === 'string' && /^[A-Za-z0-9._\/-]+$/.test(rel) && !rel.startsWith('/') && !rel.split('/').some((p) => p === '..' || p === '');

// 지금 원격의 node 버전과 올린 묶음 해시 → { node, stamp }
export async function remoteCliState({ target, home, session, run = sshRun }) {
  const L = cliLayout(home, session);
  const line = `D=${q(L.dir)}; [ -x "$D/node/bin/node" ] && printf 'node=%s\\n' "$("$D/node/bin/node" --version 2>/dev/null)"; [ -f "$D/cli.stamp" ] && printf 'stamp=%s\\n' "$(cat "$D/cli.stamp")"; true`;
  const r = await run(target, `sh -c ${q(line)}`, { timeoutMs: 20000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote cli check failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure || 'failed' });
  const node = /node=v?(\d+\.\d+\.\d+)/.exec(r.out), stamp = /stamp=([0-9a-f]+)/.exec(r.out);
  return { node: node ? node[1] : null, stamp: stamp ? stamp[1] : null };
}
// node를 원격 판 폴더에 놓는다(bin/node만 남긴다). 원격에서도 SHA-256을 맞춘다
export async function installRemoteNode({ target, home, session, tarball, pin = NODE_LINUX_PIN, run = sshRun }) {
  const L = cliLayout(home, session);
  const line = [
    'set -e', `D=${q(L.dir)}`, 'mkdir -p "$D/node/bin"', 'chmod 700 "$D"',
    'cat > "$D/node.tgz.part"',
    `echo ${q(pin.sha256 + '  ' + L.dir + '/node.tgz.part')} | sha256sum -c --status`,
    'rm -rf "$D/nx" && mkdir "$D/nx" && tar -xzf "$D/node.tgz.part" -C "$D/nx"',
    'f=$(find "$D/nx" -type f -path "*/bin/node" | head -1); [ -n "$f" ]',
    'mv -f "$f" "$D/node/bin/node.new" && chmod 755 "$D/node/bin/node.new" && mv -f "$D/node/bin/node.new" "$D/node/bin/node"',
    'rm -rf "$D/nx" "$D/node.tgz.part"',
    `printf '%s\\n' ${q(pin.version)} > "$D/node/VERSION"`,
    '"$D/node/bin/node" --version',
  ].join('\n');
  const r = await run(target, `sh -c ${q(line)}`, { input: fs.readFileSync(tarball), timeoutMs: 300000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote node install failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure === 'failed' ? 'node_install_failed' : r.failure || 'node_install_failed' });
  return { version: pin.version, out: r.out.trim() };
}
// 원격 node가 파일을 쓴다(표준 입력의 JSON { files, stamp }). 경로는 판 폴더 안만, atrium-bin/은 755
export const WRITE_JS = [
  "const fs=require('fs'),path=require('path');const D=process.argv[1];let s='';process.stdin.setEncoding('utf8');",
  "process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);for(const[rel,text]of Object.entries(j.files)){",
  "if(!/^[A-Za-z0-9._\\/-]+$/.test(rel)||rel.startsWith('/')||rel.split('/').some(p=>p==='..'||p===''))throw new Error('bad path '+rel);",
  "const f=path.join(D,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f+'.part',text);fs.renameSync(f+'.part',f);if(rel.startsWith('atrium-bin/'))fs.chmodSync(f,0o755);}",
  "fs.writeFileSync(path.join(D,'cli.stamp'),j.stamp+'\\n');console.log('wrote '+Object.keys(j.files).length);});",
].join('');
export async function writeRemoteFiles({ target, home, session, files, stamp, run = sshRun }) {
  for (const rel of Object.keys(files)) if (!safeRel(rel)) throw Object.assign(new Error(`bad remote path: ${rel}`), { code: 'bad_request' });
  const L = cliLayout(home, session);
  const line = `set -e; D=${q(L.dir)}; "$D/node/bin/node" -e ${q(WRITE_JS)} "$D"`;
  const r = await run(target, `sh -c ${q(line)}`, { input: Buffer.from(JSON.stringify({ files, stamp }), 'utf8'), timeoutMs: 60000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote cli upload failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure === 'failed' ? 'cli_upload_failed' : r.failure || 'cli_upload_failed' });
  return { out: r.out.trim() };
}
// 원격 포트 파일(원격 atrium·상태 줄 명령이 부를 때마다 읽는다)
export async function writeRemotePort({ target, home, session, port, run = sshRun }) {
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1024 || p > 65535) throw Object.assign(new Error(`bad port ${port}`), { code: 'bad_request' });
  const L = cliLayout(home, session);
  const r = await run(target, `sh -c ${q(`set -e; D=${q(L.dir)}; printf '%s\\n' ${p} > "$D/port.part" && mv -f "$D/port.part" "$D/port"`)}`, { timeoutMs: 20000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote port write failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure || 'failed' });
  return p;
}
// 원격 세션 토큰 파일. 토큰은 표준 입력으로 보낸다(명령 줄·원격 ps에 남지 않게)
export async function writeRemoteToken({ target, home, session, sessionId, token, run = sshRun }) {
  if (!SID_RE.test(String(sessionId))) throw Object.assign(new Error(`bad session id ${sessionId}`), { code: 'bad_request' });
  const L = cliLayout(home, session);
  const line = `set -e; umask 077; D=${q(L.dir)}; mkdir -p "$D/sessions"; chmod 700 "$D/sessions"; cat > "$D/sessions/${sessionId}.token.part"; mv -f "$D/sessions/${sessionId}.token.part" "$D/sessions/${sessionId}.token"`;
  const r = await run(target, `sh -c ${q(line)}`, { input: Buffer.from(String(token), 'utf8'), timeoutMs: 20000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote token write failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure || 'failed' });
  return true;
}
// 원격 세션이 닫힐 때 그 토큰 파일을 지운다(남아도 판에 그 세션이 없으면 앞문이 받지 않는다)
export async function removeRemoteToken({ target, home, session, sessionId, run = sshRun }) {
  if (!SID_RE.test(String(sessionId))) return false;
  const L = cliLayout(home, session);
  const r = await run(target, `sh -c ${q(`rm -f ${q(L.sessions + '/' + sessionId + '.token')}`)}`, { timeoutMs: 20000 });
  return r.code === 0;
}

// 원격 세션 env에 더하는 판 값. 판 API 토큰·세션 토큰·키·이 PC 경로는 없다(값은 모두 원격 posix 경로·숫자·이름)
export const REMOTE_BOARD_ENV_KEYS = Object.freeze(['ATRIUM_PORT', 'ATRIUM_PORT_FILE', 'ATRIUM_DATA_DIR', 'ATRIUM_SESSION_ID', 'ATRIUM_LANG', 'ATRIUM_TERMINAL_SESSION', 'ATRIUM_HERDR_SESSION']);
export function remoteBoardEnv({ layout, port, sessionId, lang, terminalSession }) {
  return { ATRIUM_PORT: String(port), ATRIUM_PORT_FILE: layout.portFile, ATRIUM_DATA_DIR: layout.dir, ATRIUM_SESSION_ID: sessionId, ATRIUM_LANG: lang, ATRIUM_TERMINAL_SESSION: terminalSession, ATRIUM_HERDR_SESSION: terminalSession };
}
// 원격 어댑터가 받는 env 거르개: 원격용으로 지은 env(ATRIUM_DATA_DIR이 원격 posix 판 폴더)만 받고, 그 안에서도 허용 열쇠만, 값에 Windows 경로 모양(\\, C:)이 있으면 버린다.
//   이 PC 판의 env(ATRIUM_DATA_DIR이 C:\…)가 잘못 오면 통째로 버린다(P447 불변식: 이 PC env는 원격으로 가지 않는다)
export function remoteBoardEnvOnly(env = {}) {
  const out = {};
  if (!env || typeof env.ATRIUM_DATA_DIR !== 'string' || !env.ATRIUM_DATA_DIR.startsWith('/')) return out;
  for (const k of REMOTE_BOARD_ENV_KEYS) {
    const v = env && env[k];
    if (typeof v !== 'string' || !v || /\\|^[A-Za-z]:|[\r\n\0]/.test(v)) continue;
    out[k] = v;
  }
  return out;
}
export const posixDirs = (list = []) => (Array.isArray(list) ? list : []).filter((p) => typeof p === 'string' && p.startsWith('/') && !/[\\:\r\n\0]/.test(p));
// 원격 AGY 사용자 설정 파일(원격 홈 기준, 이 PC의 agyHomeOf와 같은 자리)
export const remoteAgySettings = (home) => (typeof home === 'string' && home.startsWith('/') ? `${home.replace(/\/+$/, '')}/.gemini/antigravity-cli/settings.json` : null);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// 원격 AGY 상태 줄 명령(--settings statusLine). 원격 node로 판의 상태 줄 명령을 돌린다. 이 PC의 usage.mjs agyStatusLine과 같은 규칙:
//   userLine = 호출자 --settings의 statusLine(있으면, 명령은 --user-cmd-b64로), 없으면 원격 사용자 설정(settingsLine = 연결 때 읽은 그 파일의 statusLine)
//   k11: 원격 사용자 설정 파일을 --user-settings로 늘 넘긴다(상태 줄 명령이 부를 때마다 읽는다. 파일이 없거나 명령이 없으면 전처럼 아무것도 쓰지 않는다)
//   사용자 명령이 있으면 그 줄만, 없으면(또는 모르면) AGY 기본 줄 위에 쌓는다(stack_with_default). 경로는 원격 sh가 읽으므로 작은따옴표로
export function remoteStatusLine(layout, { home = null, userLine = null, settingsLine = null } = {}) {
  const sh = (p) => (/^[A-Za-z0-9._\/-]+$/.test(p) ? p : q(p));
  let line = isObj(userLine) ? userLine : null;
  if (line && line.enabled === false) return null; // 사용자가 상태 줄을 껐다
  let cmd = line && typeof line.command === 'string' && line.command.trim() ? line.command.trim() : null;
  if (cmd && cmd.includes('atrium-statusline')) cmd = null;
  let fromFile = false;
  if (!cmd && !line && isObj(settingsLine)) {
    if (settingsLine.enabled === false) return null;
    const c = typeof settingsLine.command === 'string' ? settingsLine.command.trim() : '';
    if (c && !c.includes('atrium-statusline')) { fromFile = true; line = settingsLine; }
  }
  const file = remoteAgySettings(home);
  const words = [sh(layout.node), sh(layout.statusline), 'agy'];
  if (cmd) words.push('--user-cmd-b64', Buffer.from(cmd, 'utf8').toString('base64'));
  else if (file) words.push('--user-settings', sh(file));
  if (!cmd && !fromFile) words.push('--default', 'none');
  const base = { ...(line || {}), type: 'command', enabled: true, command: words.join(' ') };
  return cmd || fromFile ? base : { ...base, stack_with_default: true };
}
// 연결 시험(ssh.mjs probeLine)이 읽은 원격 AGY 사용자 설정(base64) → 그 statusLine | null(파일 없음·읽지 못함)
export function agyStatusLineOf(b64) {
  if (!b64) return null;
  try { const j = JSON.parse(Buffer.from(String(b64), 'base64').toString('utf8')); return isObj(j) && isObj(j.statusLine) ? j.statusLine : null; } catch { return null; }
}
