// 하위 워커 도구 켜기(lean-workers): atrium child-tools <이름> --mcp … --plugin … --full.
// 가볍게 띄운 Claude Code 하위가 일하다 플러그인·MCP가 필요해지면 부모가 그 워커의 worker 값을 바꾸고 같은 대화로 다시 연다.
// Claude Code는 플러그인·MCP를 시작할 때만 읽으므로 다시 열어야 한다: 쉬면 바로(/exit 뒤 --resume 지금 대화 ID), 일하는 중이면 턴이 끝나면,
// 잠들었으면 깨울 때(launchOf가 새 인자를 싣는다), SDK면 다음 프로세스부터(쉬는 프로세스는 끝낸다).
import { findSession } from './session-label.mjs';
import { buildResumeArgs, buildResumeArgv, convIdOf } from './launch.mjs';
import { nameList, badNames, leanView } from './worker-tools.mjs';
import { waitClaudeExit, beginBoardExit, endBoardExit } from './worktree-exit.mjs';
import { startOpt } from './launchers.mjs';
import { resumeCwdOf } from './home-wt.mjs';
import { isSdk } from './sdk-session.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const apiError = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const BUSY = new Set(['working', 'waiting', 'starting', 'trust_wait']);

export class WorkerTools {
  constructor(branch) { this.br = branch; this.b = branch.b; this.pending = new Map(); /* 세션 ID → 턴 끝에 다시 열 까닭 */ }
  async verb(parent, o = {}) {
    const b = this.b; const lang = this.br.callerLang(parent); const T = (k, v) => this.br.tbOf(lang, k, v);
    const ref = String(o.name || '').trim().replace(/^@/, '');
    if (!ref) throw apiError('bad_request', T('toolsName'));
    const s = findSession([...b.sessions.values()], ref);
    if (!s || s.closedAt) throw apiError('not_found', T('notFound', { ref }));
    if (s === parent || !this.br.relIndex().isWorkDescendant(s.sessionId, parent.sessionId)) throw apiError('not_child', T('toolsNotChild', { name: s.name }));
    if ((s.kind || 'claude') !== 'claude' || !b.hooked(s)) throw apiError('bad_request', T('toolsNotClaude', { name: s.name, kind: s.kind || 'claude' }));
    const mcp = nameList(o.mcp), plugins = nameList(o.plugin);
    if (badNames([...mcp, ...plugins]).length) throw apiError('bad_request', T('toolNameBad', { names: badNames([...mcp, ...plugins]).join(', ') }));
    if (!o.full && !mcp.length && !plugins.length) throw apiError('bad_request', T('toolsNothing'));
    const old = s.worker || {};
    if (!old.lean) return { name: s.name, full: true, reopen: 'none', lean: null }; // 이미 원래대로(전부 켬)
    const lean = o.full ? null : { mcp: nameList([...(old.lean.mcp || []), ...mcp]), plugins: nameList([...(old.lean.plugins || []), ...plugins]) };
    const ap = b.leanFor(lean, { settingsPath: s.settingsPath, sessionId: s.sessionId, cwd: s.cwd });
    s.worker = { ...old, lean };
    b.store.updateSession(s.sessionId, { worker: s.worker });
    if (s.resumeArgv) { s.resumeArgv = buildResumeArgv({ claudeCommand: b.cfg.claudeCommand, ...b.launchOf(s, { launch: false }), sessionId: convIdOf(s) }); b.store.updateSession(s.sessionId, { resumeArgv: s.resumeArgv }); }
    const reopen = await this.reopenSoon(s, 'tools');
    b.store.addEvent(s.sessionId, 'worker_tools', { by: parent.name, full: !lean, lean, reopen });
    b.log(`worker tools @${s.name} by ${parent.name}: ${lean ? JSON.stringify(lean) : 'full'} (reopen ${reopen})`);
    return { name: s.name, full: !lean, lean: ap.plan ? leanView(ap.plan) : null, reopen };
  }

  // → 'now'(다시 열었다) | 'turn_end'(턴이 끝나면) | 'asleep'(깨울 때) | 'sdk'(다음 프로세스) | 'failed'
  async reopenSoon(s, why) {
    const b = this.b;
    if (isSdk(s)) { if (b.sdk && b.sdk.alive(s.sessionId) && !BUSY.has(b.summary(s).state)) await b.sdk.stop(s, 'worker tools').catch(() => {}); return 'sdk'; }
    if (s.rt.sleep || !s.paneId) return 'asleep';
    if (BUSY.has(b.summary(s).state) || this.taking(s)) { this.pending.set(s.sessionId, why); return 'turn_end'; }
    return (await this.reopen(s)) ? 'now' : 'failed';
  }
  taking(s) { return !!(this.b.takeBack && this.b.takeBack.holds(s.sessionId)); } // 메시지를 거두는 중(take-back.mjs)에는 /exit를 넣지 않는다. 놓으면 세션 알림이 온다
  onSession(s, sum) {
    if (this.pending.has(s.sessionId) && this.taking(s)) return;
    if (!this.pending.has(s.sessionId) || BUSY.has(sum.state) || sum.state === 'exited' || sum.state === 'sleeping') { if (this.pending.has(s.sessionId) && (sum.state === 'exited' || sum.state === 'sleeping')) this.pending.delete(s.sessionId); return; }
    this.pending.delete(s.sessionId);
    this.reopen(s).catch((e) => this.b.log('worker reopen ' + (e.stack || e.message)));
  }
  // 같은 패널에서 /exit 뒤 지금 대화를 판의 인자(새 lean 값)로 잇는다
  async reopen(s) {
    const b = this.b;
    try {
      if (b.takeBack && !(await b.takeBack.settle(s))) throw new Error('rewind page open'); // 되돌아가기 화면에 /exit와 Enter를 넣지 않는다
      const own = beginBoardExit(b, s, 'restart');
      try { await b.adapter.sendText(s.paneId, '/exit'); await sleep(150); await b.adapter.paneKeys(s.paneId, ['enter']); await waitClaudeExit(b, s, b.cfg.killWaitMs, { by: 'restart', steps: [] }); }
      finally { if (own) endBoardExit(b, s); }
      await b.adapter.waitShellReady(s.paneId, 8000);
      const rc = resumeCwdOf(s);
      const args = buildResumeArgs(b.resumeLaunchOf(s));
      await b.adapter.startAgent({ name: s.agentName, paneId: s.paneId, args, cwd: rc.cwd, ...startOpt(s) });
      s.rt.exit = null; s.rt.phase = 'starting'; s.rt.launchedAt = Date.now(); s.rt.hooksSinceLaunch = 0; s.rt.sessionEnd = null; s.rt.term.launchPending = true;
      b.store.addEvent(s.sessionId, 'worker_reopened', { args });
      b.broadcastSession(s, { cause: 'worker:reopen' });
      return true;
    } catch (e) { b.store.addEvent(s.sessionId, 'worker_reopen_failed', { error: e.code || e.message }); b.log(`worker reopen @${s.name} failed: ${e.code || e.message}`); return false; }
  }
}
