// P69 새 버전 미리 보기: 업데이트가 이 폴더로 바꾸기 전에 부른다(update.mjs verifyRoot). 판을 열지 않고 모듈만 불러와 본다.
// 출력: 마지막 줄에 JSON { version, node, engines, protocols, herdrProtocols(옛 업데이터용), hcGenerations, problems }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
// P422: 문제 글의 언어. 업데이트(update.mjs verifyRoot)가 ATRIUM_LANG으로 판 언어를 넘긴다. 없으면 en
const { envLang } = await import('./lang.mjs');
const { makeT } = await import('./texts/index.mjs');
const { TEXTS } = await import('./texts/update.mjs');
const LANG = envLang(process.env);
const tx = (key, vars) => makeT(TEXTS, 'update')(LANG, key, vars);
const out = { version: null, node: process.versions.node, engines: null, protocols: null, problems: [] };
// 이슈 #18: Node가 맞지 않으면 다른 모듈을 불러오지 않고 바로 낸다(Node 22.13은 한글 경로에서 ws를 불러오다 0xC0000005로 끝나 결과를 못 낸다)
{
  const { nodeSatisfies, engineRange } = await import('./node-check.mjs');
  const engines = engineRange(path.join(HERE, '..', 'package.json'));
  if (!nodeSatisfies(out.node, engines)) {
    out.engines = engines;
    out.problems.push(tx('nodeMismatch', { node: out.node, engines }));
    console.log(JSON.stringify(out));
    process.exit(0);
  }
}
try {
  const { nodeSatisfies, versionOfRoot } = await import('./update.mjs');
  out.version = versionOfRoot(ROOT);
  out.engines = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).engines?.node || null;
  if (!nodeSatisfies(out.node, out.engines)) out.problems.push(tx('nodeMismatch', { node: out.node, engines: out.engines }));
  const { HC_PIN } = await import('./hc/pin.mjs');
  out.hcGenerations = [HC_PIN.generation];
  // P123·P129: 옛 업데이터(0.1.7까지)는 지금 도는 터미널 서버의 프로토콜 하나를 protocols(또는 herdrProtocols)에서 찾는다.
  // 옛 판(옛 터미널 백엔드)의 업데이터도 이 버전으로 올라오게 옛 프로토콜을 함께 낸다. 이 버전은 뜰 때 그 판을 hc로 옮긴다(P132: 옛 판 옮기기와 함께 계속 둔다)
  const { HERDR_PROTOCOLS } = await import('./herdr-migrate/index.mjs');
  out.herdrProtocols = HERDR_PROTOCOLS;
  out.protocols = [...new Set([...HERDR_PROTOCOLS, ...out.hcGenerations])];
  await import('./client.mjs');
  await import('./backend.mjs');
} catch (e) { out.problems.push(tx('loadFailed', { error: String((e && e.message) || e).slice(0, 300) })); }
console.log(JSON.stringify(out));
process.exit(0);
