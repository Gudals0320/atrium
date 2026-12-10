// P447: 원격 기계의 판 전용 hc(herdr-core). 판마다 따로인 폴더 ~/.atrium-remote/<판 터미널 세션>/ 안에만 둔다:
//   bin/herdr-core(고정 버전 linux 빌드, SHA-256 확인), hc-env.sh(HC_SESSION·XDG_*를 이 폴더로), cfg·state·data·cache·run(소켓 run/herdr-core/<세션>.sock)
// - 원격의 다른 파일·PATH·dotfile·~/.local/bin은 건드리지 않는다(hc 내장 `machine add --install`은 ~/.local/bin에 깔아서 쓰지 않는다)
// - 받기: 이 PC에서 고정 주소의 tar.gz를 받아 SHA-256을 맞춘 뒤(판 데이터 폴더 hc/remote/에 둔다) ssh stdin으로 올리고, 원격에서도 sha256sum으로 한 번 더 맞춘다
// - 원격 hc는 판보다 오래 산다(이 PC hc와 같다). 판이 꺼져도, 통로가 끊겨도 그 안의 agy는 산다. 끄기는 사람이 설정 › 원격 기계에서만 고른다
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sshRun } from './ssh.mjs';
import { remoteDirOf } from './machines.mjs';
import { BOARD_HC_CONFIG, boardConfigText } from '../hc/core.mjs';
import { HC_PIN, sha256File } from '../hc/pin.mjs';

// P446에서 받은 것과 같은 빌드(herdr-core 0.1.20 linux-x86_64). 이 PC의 고정 버전(HC_PIN)과 같은 버전이어야 한다(시험이 본다)
export const HC_LINUX_PIN = Object.freeze({
  version: '0.1.20',
  generation: 1,
  target: 'linux-x86_64',
  url: 'https://releases.herdr.dev/core/0.1.20/herdr-core-linux-x86_64.tar.gz',
  sha256: 'ac6b86890c451a37584620aaa438b71bc0d0bd430a2e7c1d7e095f052c414e74',
});
export const remoteHcPin = (arch) => (/^(x86_64|amd64)$/.test(String(arch || '')) ? HC_LINUX_PIN : null);

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`; // sh 작은따옴표
// 원격 폴더의 절대 경로와 소켓
export function remoteLayout(home, session) {
  const dir = `${String(home).replace(/\/+$/, '')}/${remoteDirOf(session)}`;
  return { dir, exe: `${dir}/bin/herdr-core`, env: `${dir}/hc-env.sh`, socket: `${dir}/run/herdr-core/${session}.sock` };
}
// 판 전용 hc를 부르는 감싸개(원격 sh). 이 폴더 밖의 env는 바꾸지 않는다
export function hcEnvScript(session) {
  return [
    '#!/bin/sh',
    '# Atrium: board-only herdr-core (writes nothing outside this folder). The board rewrites this file',
    'D=$(cd "$(dirname "$0")" && pwd)',
    `export HC_SESSION=${session} XDG_CONFIG_HOME="$D/cfg" XDG_STATE_HOME="$D/state" XDG_DATA_HOME="$D/data" XDG_CACHE_HOME="$D/cache" XDG_RUNTIME_DIR="$D/run"`,
    'mkdir -p "$XDG_CONFIG_HOME/herdr-core" "$XDG_STATE_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" && chmod 700 "$D" "$XDG_RUNTIME_DIR"',
    'exec "$D/bin/herdr-core" "$@"',
    '',
  ].join('\n');
}

// 이 PC에 고정 빌드를 받아 둔다(있고 SHA-256이 맞으면 그대로) → 파일 경로
export async function fetchLinuxHc({ dataDir, pin = HC_LINUX_PIN, fetchImpl = globalThis.fetch, log = () => {} }) {
  const dir = path.join(dataDir, 'hc', 'remote');
  const file = path.join(dir, pin.file || `herdr-core-${pin.version}-${pin.target}.tar.gz`); // P449: 원격 node도 같은 길로 받는다(pin.file)
  if (fs.existsSync(file) && (await sha256File(file)) === pin.sha256) return file;
  fs.mkdirSync(dir, { recursive: true });
  log(`remote hc ${pin.version}: downloading ${pin.url}`);
  let r;
  try { r = await fetchImpl(pin.url, { redirect: 'follow' }); } catch (e) { throw Object.assign(new Error(`download failed: ${e.message}`), { code: 'download_failed' }); }
  if (!r.ok) throw Object.assign(new Error(`download failed: HTTP ${r.status}`), { code: 'download_failed' });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.part`;
  fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  const got = await sha256File(tmp);
  if (got !== pin.sha256) { fs.rmSync(tmp, { force: true }); throw Object.assign(new Error(`remote hc: SHA-256 mismatch (got ${got})`), { code: 'checksum_mismatch' }); }
  fs.renameSync(tmp, file);
  return file;
}

// 원격 폴더에 고정 빌드를 놓는다(코어가 돌고 있지 않을 때만 부른다). 원격에서도 SHA-256을 맞춘다
export async function installRemoteHc({ target, home, session, tarball, pin = HC_LINUX_PIN, run = sshRun }) {
  const L = remoteLayout(home, session);
  const line = [
    'set -e', `D=${q(L.dir)}`, 'mkdir -p "$D/bin" "$D/cfg/herdr-core"', 'chmod 700 "$D"',
    'cat > "$D/hc.tgz.part"',
    `echo ${q(pin.sha256 + '  ' + L.dir + '/hc.tgz.part')} | sha256sum -c --status`,
    'rm -rf "$D/x" && mkdir "$D/x" && tar -xzf "$D/hc.tgz.part" -C "$D/x"',
    'f=$(find "$D/x" -type f -name herdr-core | head -1); [ -n "$f" ]',
    'mv -f "$f" "$D/bin/herdr-core.new" && chmod 755 "$D/bin/herdr-core.new" && mv -f "$D/bin/herdr-core.new" "$D/bin/herdr-core"',
    'rm -rf "$D/x" "$D/hc.tgz.part"',
    `printf %s ${q(hcEnvScript(session))} > "$D/hc-env.sh" && chmod 755 "$D/hc-env.sh"`,
    `printf %s ${q(boardConfigText(BOARD_HC_CONFIG))} > "$D/cfg/herdr-core/config.toml"`,
    `printf '%s\\n' ${q(pin.version)} > "$D/VERSION"`,
    '"$D/bin/herdr-core" --version',
  ].join('\n');
  const r = await run(target, `sh -c ${q(line)}`, { input: fs.readFileSync(tarball), timeoutMs: 120000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote hc install failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure === 'failed' ? 'install_failed' : r.failure || 'install_failed' });
  return { dir: L.dir, out: r.out.trim() };
}

// 판 전용 hc 코어를 띄운다(이미 떠 있으면 그대로). hc-env.sh와 설정 파일은 늘 다시 쓴다
export async function startRemoteHc({ target, home, session, run = sshRun }) {
  const L = remoteLayout(home, session);
  const line = [
    'set -e', `D=${q(L.dir)}`,
    `printf %s ${q(hcEnvScript(session))} > "$D/hc-env.sh" && chmod 755 "$D/hc-env.sh"`,
    'mkdir -p "$D/cfg/herdr-core"', `printf %s ${q(boardConfigText(BOARD_HC_CONFIG))} > "$D/cfg/herdr-core/config.toml"`,
    'cd "$D"', '"$D/hc-env.sh" server start --json </dev/null',
  ].join('\n');
  const r = await run(target, `sh -c ${q(line)}`, { timeoutMs: 30000 });
  if (r.code !== 0) throw Object.assign(new Error(`remote hc start failed: ${(r.err || r.out).trim().slice(-300)}`), { code: r.failure === 'failed' ? 'start_failed' : r.failure || 'start_failed' });
  let st = null; try { st = JSON.parse(r.out.trim().split('\n').pop()); } catch {}
  return { socket: L.socket, status: st };
}
// 사람이 고른 끄기(원격 기계 지우기·올리기). 그 안의 프로그램도 끝난다
export async function stopRemoteHc({ target, home, session, run = sshRun }) {
  const L = remoteLayout(home, session);
  const r = await run(target, `sh -c ${q(`D=${q(L.dir)}; [ -x "$D/hc-env.sh" ] || exit 0; "$D/hc-env.sh" server stop --json </dev/null`)}`, { timeoutMs: 30000 });
  return { stopped: r.code === 0, out: (r.out || r.err).trim().slice(-300) };
}
export { HC_PIN };
