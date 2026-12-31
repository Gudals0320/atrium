// P33 호출자(백엔드 launchers.mjs)를 창에서 보여주는 순수 함수. 왼쪽 레일 즐겨찾기, 설정의 호출자 탭, 새 세션 창이 쓴다.
// 단위 시험 app/test/p33-lib.test.mjs
import { KINDS } from './kinds.js';

// 고를 수 있는 아이콘(lib/kinds.js의 로고와 기호). 빈 값은 하네스를 따른다
export const ICONS = ['claude', 'codex', 'deepseek', 'pi', 'agy', 'hermes', 'omh', 'omo', 'grok', 'shell']; // P192: agy. P298: hermes. P309: omh. P329: omo. P380: omo 로고
// P196: 하네스가 판에 기본으로 드는 에이전트 종류(백엔드 HARNESSES와 같은 순서). 하네스 표를 아직 못 받았을 때도 드롭다운에 이것을 다 보인다
export { PERMISSION_MODES } from './permission-modes.js'; // P287: 호출자 창과 설정 › 합치기가 함께 쓰는 승인 방식 목록
export const AGENT_HARNESSES = ['claude', 'codex', 'opencode', 'pi', 'agy', 'dsh', 'hermes', 'omo']; // P270: dsh. P298: hermes. P329: omo

// P196: 드롭다운·목록에 보일 하네스 이름. 백엔드 하네스 표의 이름(Antigravity 등) → 종류 이름표(lib/kinds.js) → ID 그대로.
// command·shell은 사전 글(t)
export function harnessName(harnesses, id, t = (k) => k) {
  if (id === 'command') return t('launchers.harness.command');
  if (id === 'shell') return t('launchers.harness.shell');
  const h = (harnesses || []).find((x) => x.id === id);
  if (h && h.label) return h.label;
  const k = KINDS[String(id || '').toLowerCase()];
  return k ? k.label : String(id || '');
}
// P196: 하네스 드롭다운의 ID 순서. 백엔드 표(shell·command 밖) 뒤에 표가 빠뜨린 기본 종류, 그 뒤 터미널이 아는 그 밖의 종류, 지금 값(모르는 것)
export function harnessOptions(harnesses, kinds = [], current = '') {
  const named = (harnesses || []).map((h) => h.id).filter((id) => id !== 'shell' && id !== 'command');
  const out = [...named];
  for (const id of [...AGENT_HARNESSES, ...kinds]) if (!out.includes(id)) out.push(id);
  if (current && current !== 'shell' && current !== 'command' && !out.includes(current)) out.push(current);
  return out;
}
// P196: 아이콘 드롭다운의 보이는 이름(종류 이름표, 셸은 사전 글)
export const iconName = (id, t = (k) => k) => (id === 'shell' ? t('kinds.shell') : KINDS[id] ? KINDS[id].label : id);

// P309: 명령 한 줄 런처의 하네스 계열(백엔드 launchers.mjs COMMAND_FAMILIES·familyOf와 같다). 빈 값은 자동: 감싼 호출자(omh) → hermes, 아니면 셸 명령
export const COMMAND_FAMILIES = ['shell', 'hermes', 'agent'];
export const WRAPPERS = { omh: { family: 'hermes', icon: 'omh' } }; // 백엔드 harness.mjs HARNESS_WRAPPERS
const exeBase = (w) => String(w || '').replace(/^.*[\\/]/, '').replace(/\.(exe|cmd|ps1|bat)$/i, '').toLowerCase();
export const wrapperOf = (cmd) => WRAPPERS[exeBase(String(cmd || '').trim().split(/\s+/)[0])] || null;
export const autoFamily = (command) => { const w = wrapperOf(command); return w ? w.family : 'shell'; };
export function commandFamily(l) {
  if (!l || l.harness !== 'command') return null;
  return COMMAND_FAMILIES.includes(l.family) ? l.family : autoFamily(l.command);
}

// 그릴 종류 아이콘. 아이콘을 골랐으면 그것, 셸은 shell, 직접 명령은 null(터미널 그림 위에 첫 글자), 그 밖은 하네스 종류
// P309: 감싼 호출자(실행 명령·명령이 omh이고 그 계열)면 그 아이콘(omh)
export function launcherIcon(l) {
  if (!l) return null;
  if (l.icon) return l.icon;
  const w = wrapperOf(l.harness === 'command' ? l.command : l.startCommand);
  if (w && (l.harness === w.family || (l.harness === 'command' && commandFamily(l) === w.family))) return w.icon;
  if (l.harness === 'command') return null;
  return l.harness || 'claude';
}
// 직접 명령 호출자의 머리글자(이름의 첫 글자)
export const launcherMark = (l) => { const c = String((l && l.name) || '?').trim().charAt(0); return c ? c.toUpperCase() : '?'; };

// 즐겨찾기 순서대로의 호출자들
export function favoriteLaunchers(data) {
  if (!data || !Array.isArray(data.launchers)) return [];
  const by = new Map(data.launchers.map((l) => [l.id, l]));
  return (data.favorites || []).map((id) => by.get(id)).filter(Boolean);
}
// 설정 탭의 목록 순서: 즐겨찾기(레일 순서) 먼저, 그 다음 나머지(만든 순서)
export function orderedLaunchers(data) {
  if (!data || !Array.isArray(data.launchers)) return [];
  const fav = favoriteLaunchers(data);
  const ids = new Set(fav.map((l) => l.id));
  return [...fav, ...data.launchers.filter((l) => !ids.has(l.id))];
}
// 즐겨찾기에서 한 칸 옮긴 새 순서(옮길 수 없으면 null)
export function moveFavorite(favorites, id, delta) {
  const i = favorites.indexOf(id), j = i + delta;
  if (i < 0 || j < 0 || j >= favorites.length) return null;
  const a = [...favorites];
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}

// 명령 미리보기 한 줄. shellText는 셸 호출자일 때의 글(언어별)
export function previewLine(preview, shellText = 'shell') {
  if (!preview) return '';
  if (preview.shell) return shellText;
  return preview.line || '';
}
// 레일에 마우스를 올렸을 때 보일 글: 이름, 명령, 환경 변수 이름(값은 보이지 않는다)
export function launcherTooltip(l, { shellText = 'shell', envText = 'env' } = {}) {
  if (!l) return '';
  const p = l.preview || {};
  const lines = [l.name, previewLine(p, shellText)];
  if (p.env && p.env.length) lines.push(`${envText}: ${p.env.join(', ')}`);
  return lines.filter(Boolean).join('\n');
}

// 환경 변수 { 이름: 값 } ↔ "이름=값" 줄 글(설정 탭의 입력칸)
export const envToText = (env) => Object.entries(env || {}).map(([k, v]) => `${k}=${v}`).join('\n');
// 비밀값처럼 보이는 이름(API 키, 토큰, 비밀번호). 설정 탭이 경고한다
export const SECRET_RE = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)/i;
export function secretNames(envText) {
  return String(envText || '').split(/\r?\n/).map((l) => l.split('=')[0].trim()).filter((k) => k && SECRET_RE.test(k));
}

// 하네스가 보일 칸(백엔드 HARNESSES의 fields). 모르는 종류(터미널 백엔드가 아는 그 밖)는 추가 인자만
export function harnessFields(harnesses, id) {
  const h = (harnesses || []).find((x) => x.id === id);
  return h ? h.fields : ['args'];
}
// P201: pi 목록은 pi 자기 설정의 모델(제공자/ID)이다
export function harnessModels(harnesses, id) {
  const h = (harnesses || []).find((x) => x.id === id);
  return h ? h.models || [] : [];
}
// P299: 노력 수준 칸의 값(하네스 표의 efforts, 없으면 Claude Code 값). 빈 값 = 하네스 기본
export const DEFAULT_EFFORTS = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
export function harnessEfforts(harnesses, id) {
  const h = (harnesses || []).find((x) => x.id === id);
  return h && Array.isArray(h.efforts) && h.efforts.length ? h.efforts : DEFAULT_EFFORTS;
}
// P72: 모델 입력칸 아래 목록에 보일 모델. 비었거나 목록의 이름 그대로면 전부, 아니면 이름·보이는 이름에 든 글자로 거른다(대소문자 무시)
export function modelChoices(models, labels = {}, value = '') {
  const list = models || [];
  const v = String(value || '').trim().toLowerCase();
  if (!v || list.includes(String(value).trim())) return list;
  return list.filter((m) => m.toLowerCase().includes(v) || String(labels[m] || '').toLowerCase().includes(v));
}
// P72: 모델의 보이는 이름(Codex 목록의 display_name). 없으면 빈 묶음
export function harnessModelLabels(harnesses, id) {
  const h = (harnesses || []).find((x) => x.id === id);
  return (h && h.modelLabels) || {};
}

// 새 호출자의 빈 틀. P97: startCommand(실행 명령, 비면 그 하네스의 명령)
export const blankLauncher = (harness = 'claude') => ({ id: null, name: '', harness, icon: '', model: '', effort: '', permissionMode: 'manual', args: '', env: {}, command: '', startCommand: '' });

// P97: 붙여 넣은 명령줄을 무엇으로 알아봤는지(백엔드 launcher.parse의 recognized) → 칩 목록 [{ tone: ok|dim|warn, key, vars }]. 사전 launchers.parse.*
export function recognizedChips(rec) {
  if (!rec || rec.as === 'empty') return [];
  const out = [];
  if (rec.board) out.push({ tone: 'ok', key: 'launcherPaste.board', vars: {} });
  else if (rec.as === 'command') out.push({ tone: 'warn', key: `launcherPaste.command_${rec.why || 'unknown'}`, vars: {} });
  else out.push({ tone: 'ok', key: 'launcherPaste.agent', vars: { harness: rec.harness } });
  if (rec.startCommand) out.push({ tone: 'dim', key: 'launcherPaste.start', vars: { cmd: rec.startCommand } });
  for (const m of rec.mapped || []) out.push({ tone: 'dim', key: 'launcherPaste.mapped', vars: { arg: m.arg, field: m.field } });
  if (rec.env && rec.env.length) out.push({ tone: 'dim', key: 'launcherPaste.env', vars: { names: rec.env.join(', ') } });
  if (rec.agentPath) out.push({ tone: 'warn', key: 'launcherPaste.path', vars: { path: rec.agentPath } });
  if (rec.dropped && rec.dropped.length) out.push({ tone: 'warn', key: 'launcherPaste.dropped', vars: { args: rec.dropped.join(' ') } });
  if (rec.skipped && rec.skipped.length) out.push({ tone: 'warn', key: 'launcherPaste.skipped', vars: { lines: rec.skipped.join(' · ') } });
  return out;
}
// 붙여 넣기로 채울 틀 값: 지금 틀(이름을 사람이 이미 썼으면 그대로)에 해석 값을 덮는다. 고치는 중인 호출자는 ID를 지킨다
export function fillFromParse(cur, parsed) {
  const l = parsed || {};
  return { ...cur, ...l, id: cur.id || null, name: cur.name && cur.name.trim() ? cur.name : l.name || '', env: l.env || {}, icon: cur.icon || '' };
}

// P97: 레일 이름 칸의 자리(화면 좌표). 단추 오른쪽 10px, 단추 가운데 높이. 창 밖으로 나가지 않게 줄이고, 화살표는 단추를 가리킨다
export function popoverAt(rect, { w = 300, h = 96, vw = 1280, vh = 800 } = {}) {
  const left = Math.min(Math.max(8, rect.right + 10), Math.max(8, vw - w - 8));
  const top = Math.min(Math.max(8, rect.top + rect.height / 2 - 26), Math.max(8, vh - h - 8));
  return { left, top, arrow: Math.max(10, Math.min(h - 16, rect.top + rect.height / 2 - top - 5)) };
}

// P203: AGY 승인 방식 안내. auto(판 --settings permissions.allow로 atrium 통과)나 권한 생략(dontAsk·bypassPermissions)이 아니면
// atrium 명령이 매번 사람에게 묻는다. manual은 AGY 기본 모드로 돈다
const AGY_SANDBOX_MODES = new Set(['manual', 'acceptEdits', 'plan']);
export function agySandboxNote(harnesses, id, mode) {
  const h = (harnesses || []).find((x) => x.id === id);
  const kind = (h && h.kind) || id;
  return kind === 'agy' && AGY_SANDBOX_MODES.has(mode || 'manual');
}

// P205: 승인 방식 기본값. AGY는 권한 생략(YOLO, auto를 직접 고른 런처는 --settings permissions.allow 자동 승인), 나머지는 manual(백엔드 launchers.mjs defaultPermission과 같다)
export function defaultPermission(harnesses, id) {
  const h = (harnesses || []).find((x) => x.id === id);
  return ((h && h.kind) || id) === 'agy' ? 'bypassPermissions' : 'manual';
}
// P205: 틀에서 하네스를 바꿀 때. 새 호출자이고 승인 방식이 앞 하네스의 기본값 그대로면 새 하네스의 기본값으로 바꾼다(사람이 고른 값은 둔다)
export function withHarness(d, harness, harnesses) {
  const n = { ...d, harness };
  if (!d.id && (d.permissionMode || 'manual') === defaultPermission(harnesses, d.harness)) n.permissionMode = defaultPermission(harnesses, harness);
  if (n.effort && !harnessEfforts(harnesses, harness).includes(n.effort)) n.effort = ''; // P299: 새 하네스가 받지 않는 노력 수준은 비운다(하네스 기본)
  return n;
}

// P330: 하네스 계약 안내(백엔드 미리보기의 contract, launchers.mjs launcherContract) → 칸 아래 줄들. 사전 launcherContract.*
//   → { hint: [{ key, vars }], overlaps: [{ key, vars, tone }], movable, convert, flag }. flag: 목록 줄에 ⚠를 보일지(옮길 인자·바꾸기 권함·받지 않는 인자)
export function contractView(c) {
  const out = { hint: [], overlaps: [], movable: false, convert: null, flag: false };
  if (!c) return out;
  if (c.convert) { out.convert = c.convert; out.flag = true; return out; }
  const h = c.hint;
  if (h) {
    out.hint.push({ key: 'launcherContract.model', vars: { how: h.modelHow, sourceKey: 'launcherContract.source_' + h.source } });
    if (h.efforts && h.efforts.length) out.hint.push({ key: h.effortVia === 'slash' ? 'launcherContract.effortSlash' : 'launcherContract.effort', vars: { how: h.effortHow, values: h.efforts.join(', ') } });
    else out.hint.push({ key: h.effortVia === 'slash' ? 'launcherContract.effortInside' : 'launcherContract.effortNone', vars: { how: h.effortHow } });
    if (h.approvalVia === 'none') out.hint.push({ key: 'launcherContract.approvalNone', vars: {} });
    else out.hint.push({ key: h.approval && h.approval.length ? 'launcherContract.approval' : 'launcherContract.approvalEmpty', vars: { args: (h.approval || []).join(' ') } });
  }
  for (const o of c.overlaps || []) {
    out.overlaps.push({ key: o.movable ? 'launcherContract.overlap' : o.ok ? 'launcherContract.overlapNoField' : 'launcherContract.overlapBad', vars: { arg: o.arg, field: o.field, value: o.value }, tone: o.ok ? 'warn' : 'bad' });
    if (o.movable) out.movable = true;
  }
  if (c.tier) out.overlaps.push({ key: 'launcherContract.agyTier', vars: { model: c.tier.model, base: c.tier.base, effort: c.tier.effort }, tone: 'warn' }); // P330: AGY 단계 붙은 모델 ID + 노력
  for (const r of c.rejected || []) out.overlaps.push({ key: 'launcherContract.rejected_' + r.why, vars: { arg: r.arg }, tone: 'bad' });
  if (c.unknown && c.unknown.length) out.overlaps.push({ key: 'launcherContract.unknown', vars: { args: c.unknown.join(' ') }, tone: 'warn' });
  out.flag = out.movable || (c.rejected || []).length > 0;
  return out;
}
// P330: 점검 결과(launcher.check) → 줄들 [{ key, vars, tone }]
export function checkRows(r) {
  if (!r) return [];
  if (r.error) return [{ key: 'launcherCheck.err_' + r.error, vars: { cmd: r.command || '' }, tone: 'bad' }];
  const rows = [{ key: r.version ? 'launcherCheck.version' : 'launcherCheck.noVersion', vars: { cmd: r.command, version: r.version || '' }, tone: 'ok' }];
  for (const f of r.flags || []) rows.push({ key: f.ok ? 'launcherCheck.flagOk' : 'launcherCheck.flagMissing', vars: { flag: f.flag }, tone: f.ok ? 'ok' : 'bad' });
  return rows;
}
