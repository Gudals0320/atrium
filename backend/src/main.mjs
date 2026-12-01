// 백엔드 실행: node src/main.mjs [--dev]
// 환경 변수 ATRIUM_PROFILE, ATRIUM_TERMINAL_SESSION, ATRIUM_PORT, ATRIUM_DATA_DIR(옛 이름 MTASK_*와 터미널 세션의 옛 이름도 받는다, config.mjs)로 프로필 기본값을 바꿀 수 있다.
// 이슈 #18: 지원하지 않는 Node면 다른 모듈(ws 등)을 불러오기 전에 까닭을 남기고 끝난다(client.mjs startBackend가 이 줄을 알린다)
import { nodeProblem } from './node-check.mjs';
const badNode = nodeProblem();
// P422: 시작 실패 줄은 판 언어로(client.mjs START_FAILED_LINE이 두 언어 머리를 다 알아본다). 다른 모듈은 이 줄에서만 늦게 부른다
async function failLine(message, cfg) {
  try {
    const [{ cliLang }, { makeT }, { TEXTS }] = await Promise.all([import('./cli-lang.mjs'), import('./texts/index.mjs'), import('./texts/human-cli.mjs')]);
    if (cfg === undefined) { try { cfg = (await import('./config.mjs')).loadConfig(); } catch { cfg = null; } }
    return makeT(TEXTS, 'human-cli')(cliLang(cfg), 'backendStartFailedLog', { message });
  } catch { return `Backend failed to start: ${message}`; }
}
if (badNode) { console.error(await failLine(badNode)); process.exit(1); }
const { loadConfig } = await import('./config.mjs');
const { Backend } = await import('./backend.mjs');

const cfg = loadConfig();
const backend = new Backend(cfg);
let stopping = false;
async function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  try { await backend.stop(sig); } catch (e) { console.error(e); }
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => shutdown(sig));
process.on('uncaughtException', (e) => { backend.log('uncaught', e.stack); });
process.on('unhandledRejection', (e) => { backend.log('unhandled', e && e.stack ? e.stack : String(e)); });

backend.start().catch(async (e) => {
  console.error(await failLine(e.message, cfg));
  try { backend.log('start failed', e.stack); } catch {}
  process.exit(1);
});
