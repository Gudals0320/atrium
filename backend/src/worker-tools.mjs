// 하위 워커 가볍게 띄우기(lean-workers): atrium child로 띄우는 Claude Code 하위의 시작 맥락을 줄인다.
// - 사용자 플러그인은 세션 설정 파일의 enabledPlugins로 끈다(판 atrium 플러그인은 --plugin-dir라 그대로). 사용자 ~/.claude/settings.json은 읽기만 한다.
// - MCP는 --strict-mcp-config로 끄고, 켤 것만 세션 전용 --mcp-config 파일로 넘긴다. Workflow 도구는 --disallowed-tools로 뺀다.
// - 사용자 hook(WorktreeCreate 등)은 사용자 설정 그대로라 산다(--setting-sources를 쓰지 않는다). 2026-12-19 측정(빈 폴더, claude -p):
//   기본 42.3k, 플러그인 끔 -6.8k, --strict-mcp-config -3.8k, 둘 다 -8.6k, + Workflow 뺌 31.6k. 스킬 전부 끔(--disable-slash-commands)은 atrium 스킬이 사라져 하지 않는다.
// 세션 행 worker 칸(JSON): { keep?: bool, lean?: { mcp: [이름], plugins: [이름] } | null }. lean이 null·없음이면 원래대로(--full, 맨 위 세션).
import fs from 'node:fs';
import path from 'node:path';

export const LEAN_DENY_TOOLS = ['Workflow'];const LIST_RE = /^[A-Za-z0-9._@:\/-]{1,120}$/;

// "a,b c" 또는 배열 → 이름 목록(겹침 없음, 빈 것 뺌)
export function nameList(v) {
  const raw = Array.isArray(v) ? v.flatMap((x) => String(x ?? '').split(/[\s,]+/)) : String(v ?? '').split(/[\s,]+/);
  return [...new Set(raw.map((x) => x.trim()).filter(Boolean))];
}
export function badNames(list) { return list.filter((x) => !LIST_RE.test(x)); }

const readJson = (f) => { try { return f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; } catch { return null; } };

// 켜진 사용자 플러그인 키(이름@마켓): 사용자 설정과 그 폴더의 프로젝트 설정(.claude/settings.json, settings.local.json)에서 true인 것
export function userPluginKeys({ userSettings, cwd = null }) {
  const files = [userSettings, ...(cwd ? [path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json')] : [])];
  const on = new Map();
  for (const f of files) {
    const j = readJson(f);
    const ep = j && j.enabledPlugins && typeof j.enabledPlugins === 'object' && !Array.isArray(j.enabledPlugins) ? j.enabledPlugins : null;
    if (ep) for (const [k, v] of Object.entries(ep)) on.set(k, !!v);
  }
  return [...on].filter(([, v]) => v).map(([k]) => k);
}
// 고른 이름(이름 또는 이름@마켓)에 맞는 플러그인 키
const pluginMatch = (key, want) => key === want || key.split('@')[0] === want;

// 켤 수 있는 MCP 정의: 사용자(~/.claude.json mcpServers), 그 폴더의 로컬(~/.claude.json projects[폴더].mcpServers), 프로젝트(.mcp.json). 뒤가 이긴다
export function mcpDefs({ claudeJson, cwd = null }) {
  const out = {};
  const cj = readJson(claudeJson) || {};
  Object.assign(out, cj.mcpServers || {});
  if (cwd && cj.projects) {
    const key = path.resolve(cwd).split(path.sep).join('/').toLowerCase();
    for (const [k, v] of Object.entries(cj.projects)) if (String(k).split('\\').join('/').toLowerCase() === key && v && v.mcpServers) Object.assign(out, v.mcpServers);
  }
  const pj = cwd ? readJson(path.join(cwd, '.mcp.json')) : null;
  if (pj && pj.mcpServers) Object.assign(out, pj.mcpServers);
  return out;
}

// 띄울 때의 worker 값: o = { mcp, plugin, full, keep }, settings = 판 설정 { workerLean, workerPlugins, workerMcp }
//   full이거나 가볍게 띄우기 스위치가 꺼졌으면 lean null(원래대로). 설정의 "늘 켤 것"은 고른 것에 더한다
export function workerSpec(o = {}, settings = {}) {
  const keep = !!o.keep;
  const leanOn = settings.workerLean !== false && !o.full;
  if (!leanOn) return { ...(keep ? { keep } : {}), lean: null };
  const mcp = nameList([...(nameList(settings.workerMcp)), ...nameList(o.mcp)]);
  const plugins = nameList([...(nameList(settings.workerPlugins)), ...nameList(o.plugin)]);
  return { ...(keep ? { keep } : {}), lean: { mcp, plugins } };
}

// lean → 세션 설정에 더할 칸과 claude 인자. mcpFile은 켤 MCP가 있을 때 쓸 파일 자리
//   → { enabledPlugins: { 키: false }, args, mcpConfig: { mcpServers } | null, unknown: { mcp: [], plugins: [] }, on: { mcp: [], plugins: [] } }
export function leanPlan(lean, { pluginKeys = [], defs = {} } = {}) {
  if (!lean) return null;
  const wantP = lean.plugins || [];
  const keepOn = pluginKeys.filter((k) => wantP.some((w) => pluginMatch(k, w)));
  const enabledPlugins = Object.fromEntries(pluginKeys.filter((k) => !keepOn.includes(k)).map((k) => [k, false]));
  const unknownP = wantP.filter((w) => !pluginKeys.some((k) => pluginMatch(k, w)));
  const wantM = lean.mcp || [];
  const servers = Object.fromEntries(wantM.filter((m) => defs[m]).map((m) => [m, defs[m]]));
  const unknownM = wantM.filter((m) => !defs[m]);
  const mcpConfig = Object.keys(servers).length ? { mcpServers: servers } : null;
  return { enabledPlugins, mcpConfig, unknown: { mcp: unknownM, plugins: unknownP }, on: { mcp: Object.keys(servers), plugins: keepOn } };
}
// 응답·이벤트에 보일 값
export const leanView = (plan) => (plan ? { pluginsOff: Object.keys(plan.enabledPlugins).length, on: plan.on, unknown: plan.unknown } : null);
// claude 인자(처음·이어 가기 모두 같은 것). mcpFile은 mcpConfig를 쓴 파일(없으면 null)
export function leanArgs(lean, mcpFile = null) {
  if (!lean) return [];
  return ['--strict-mcp-config', ...(mcpFile ? ['--mcp-config', mcpFile] : []), '--disallowed-tools', ...LEAN_DENY_TOOLS];
}
export const mcpFileOf = (sessionsDir, sessionId) => path.join(sessionsDir, `${sessionId}.mcp.json`).split(path.sep).join('/');

// 세션 설정 파일과 MCP 파일을 lean 값대로 맞춘다(띄우기 전·child-tools). 사용자 설정은 읽기만.
//   설정 파일의 enabledPlugins만 바꾸고 다른 칸(판 hook·env·승인 규칙)은 그대로 → { plan, mcpFile }
export function applyLean({ lean, settingsPath, sessionsDir, sessionId, userSettings, claudeJson, cwd }) {
  const plan = leanPlan(lean, { pluginKeys: lean ? userPluginKeys({ userSettings, cwd }) : [], defs: lean && lean.mcp && lean.mcp.length ? mcpDefs({ claudeJson, cwd }) : {} });
  const j = readJson(settingsPath);
  if (j) {
    if (plan && Object.keys(plan.enabledPlugins).length) j.enabledPlugins = plan.enabledPlugins; else delete j.enabledPlugins;
    fs.writeFileSync(settingsPath, JSON.stringify(j, null, 2));
  }
  const file = mcpFileOf(sessionsDir, sessionId);
  let mcpFile = null;
  if (plan && plan.mcpConfig) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(plan.mcpConfig, null, 2)); mcpFile = file; }
  else { try { fs.rmSync(file, { force: true }); } catch {} }
  return { plan, mcpFile };
}
// 세션 → 이어 갈 때의 lean 인자(설정 파일은 띄울 때 이미 맞췄다). MCP 파일이 남아 있을 때만 --mcp-config
export function leanArgsOf(s, sessionsDir) {
  const lean = s && s.worker ? s.worker.lean : null;
  if (!lean) return [];
  const f = mcpFileOf(sessionsDir, s.sessionId);
  return leanArgs(lean, lean.mcp && lean.mcp.length && fs.existsSync(f) ? f : null);
}
