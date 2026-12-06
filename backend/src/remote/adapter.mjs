// P447: 원격 기계의 판 전용 hc에 붙는 어댑터. 이 PC hc 어댑터(hc/adapter.mjs)를 그대로 쓰고 다른 것만 바꾼다:
// - 통로: 이름 있는 파이프 대신 끝점 객체 { host: '127.0.0.1', port }(ssh -L이 당긴 원격 유닉스 소켓, tunnel.mjs). net.connect가 둘 다 받는다
// - env: 원격 로그인 셸의 env(연결 시험 때 읽은 것)만. 판(Windows)의 env·PATH·하네스 env·키 감싸개는 넘기지 않는다(hc terminal.run의 env는 통째로 바뀐다:
//   비우면 bash도 못 찾는다, P446). P449: 원격 판 명령 env(cli-remote.mjs REMOTE_BOARD_ENV_KEYS, 값은 원격 경로·숫자·이름)와 PATH 앞 원격 판 bin만 더한다
// - 셸 준비: posix 프롬프트($ #). 에이전트 종류: AGY만(연결 시험이 찾은 agy 자리)
// - 코어 띄우기·올리기·끄기는 원격 기계 관리(manager.mjs)가 ssh로 한다. 판의 "터미널 모두 끄기"는 이 PC hc만 끈다
import { HcAdapter } from '../hc/adapter.mjs';
import { shellPromptState } from '../screen.mjs';
import { remoteTermEnv } from './machines.mjs';
import { remoteBoardEnvOnly, posixDirs } from './cli-remote.mjs'; // P449: 원격 판 명령 env(허용 열쇠·원격 경로만)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class RemoteHcAdapter extends HcAdapter {
  constructor({ machine, session, endpoint, loginEnv = {}, agyPath = null, logDir = null, graceMs }) {
    super({ session, dataDir: null, logDir, pipe: endpoint, env: {}, keyRun: null, ...(graceMs ? { graceMs } : {}) });
    this.backend = `remote:${machine}`;
    this.machine = machine;
    this.loginEnv = loginEnv; this.agyPath = agyPath;
  }
  // 판(Windows) 값은 받지 않는다: 원격 로그인 env + (P449) 거른 원격 판 명령 env + PATH 앞 원격 판 bin
  async paneEnv(extra = {}, pathFirst = []) {
    const env = { ...remoteTermEnv(this.loginEnv), ...remoteBoardEnvOnly(extra) };
    const first = posixDirs(pathFirst);
    if (first.length) env.PATH = [...first, env.PATH || '/usr/local/bin:/usr/bin:/bin'].join(':');
    return env;
  }
  async waitShellReady(paneId, timeoutMs = 15000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const at = await this._follow(paneId);
      const t = await this.readScreen(at, { source: 'visible' }).catch((e) => (e.code === 'unreachable' ? Promise.reject(e) : ''));
      if (shellPromptState(t).atPrompt) return true;
      await sleep(200);
    }
    return false;
  }
  async agentKinds() { return [{ kind: 'agy', installed: !!this.agyPath, path: this.agyPath }]; }
  // 실행 명령: 연결 시험이 찾은 agy 절대 경로(로그인 셸의 PATH가 ~/.local/bin을 더하기 전에도 뜨게). 키 감싸개는 쓰지 않는다
  async startAgent(o) {
    const command = (!o.command || (o.command.length === 1 && o.command[0] === 'agy')) && o.kind === 'agy' && this.agyPath ? [this.agyPath] : o.command;
    return super.startAgent({ ...o, command, env: remoteBoardEnvOnly(o.env), pathFirst: posixDirs(o.pathFirst), keys: null }); // P449
  }
  async createWorkspace(o) { return super.createWorkspace({ ...o, env: {}, keys: null }); }
  async runAgent(o) { return super.runAgent({ ...o, env: remoteBoardEnvOnly(o.env), pathFirst: posixDirs(o.pathFirst), keys: null }); } // P449
  // 코어 수명은 manager.mjs가 쥔다
  async ensureBinary() { return { exe: null, dir: null, version: null, source: 'remote' }; }
  async startServer() { const p = await this.probe(); if (!p.running) throw Object.assign(new Error('remote hc is not reachable'), { code: 'unreachable' }); return { started: false, pong: p.pong }; }
  async stopServer() { return { stopped: false, out: 'remote hc is stopped from Settings > Remote machines' }; }
  async upgrade() { return { upgraded: false }; }
  async _maybeUpgrade() {}
  async deleteSession() { return { deleted: false, reason: 'remote' }; }
  exists() { return true; }
  async cliVersion() { return null; }
}
