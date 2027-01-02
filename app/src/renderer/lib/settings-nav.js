// P338: 설정 창의 왼쪽 목록(주제 묶음 → 쪽), 설정 찾기, 딸린 칸 흐려짐(React 없는 순수 함수, 단위 시험 app/test/p338-lib.test.mjs).
// 쪽 이름(key)은 옛 가로 탭의 data-tab과 같게 두어(general, launchers, sleep, recall, devices, terminal) 옛 창 시험과 "설정 › …" 안내가 그대로 맞는다.
// 새 쪽: alerts(알림·사용량, 옛 일반 탭에서 옮김), bots(봇, 옛 에이전트 탭), dev(개발: 성능 기록).
// P338(검토 뒤): 모든 쪽을 묶음 머리 아래에 둔다(맨 쪽과 머리 섞지 않음). 쪽마다 작은 아이콘(lib/icons.jsx 이름)
export const NAV = [
  { group: 'basics', pages: ['general', 'alerts', 'voice', 'tokens'] }, // P415: 토큰 사용량(쓴 양). 음성: 로컬 전사 엔진
  { group: 'session', pages: ['launchers', 'sleep', 'resources', 'recall'] }, // P341: 자원(우선순위 낮추기·폭주 감지)
  { group: 'automation', pages: ['bots'] },
  { group: 'connect', pages: ['keys', 'entries', 'devices', 'terminal', 'machines'] }, // 바깥 입구(entries): 키 다음 // P447: 원격 기계(개발자 스위치를 켰을 때만) // P444: 키(판 키 보관함)가 연결 묶음 첫째
  { group: 'advanced', pages: ['dev'] },
];
export const PAGE_ICON = { voice: 'mic', tokens: 'barChart', general: 'gear', alerts: 'bell', launchers: 'play', sleep: 'moon', resources: 'gauge', recall: 'archive', bots: 'bot', devices: 'device', terminal: 'terminal', dev: 'code', keys: 'key', machines: 'link', entries: 'plug' };
// P415: 토큰 사용량 쪽의 글은 사전 끝(p415)에 있다
// P444: 키 쪽의 글은 사전 끝(p444)에 있다
export const pageDesc = (p) => (p === 'voice' ? 'voiceSet.desc' : p === 'tokens' ? 'p415.desc' : p === 'keys' ? 'p444.desc' : p === 'entries' ? 'entry.desc' : p === 'machines' ? 'p447.desc' : 'setNav.desc.' + p);
// 쪽이 보일 때(옛 판이면 그 키가 없어 빠진다). s = 설정 값, l = 런처 자료, bots = 보일 봇이 있나, x = settings.get의 더한 칸(P415 tokens: 판이 토큰 사용량을 안다)
const PAGE_HAS = {
  general: () => true,
  launchers: (s, l) => !!l,
  sleep: (s) => !!s && s.sleepAfterMin != null,
  recall: (s) => !!s && s.archiveDays != null,
  resources: (s) => !!s && ('guardDetect' in s || 'heavySlots' in s), // P341, heavySlots
  alerts: (s) => !!s && ('cardNotify' in s || 'usageAlerts' in s || 'usageProbe' in s || 'planNotify' in s || 'childAskEscalateMin' in s), // P384
  bots: (s, l, bots) => !!bots,
  devices: () => true,
  terminal: (s) => !!s,
  dev: (s) => !!s && 'perfTrace' in s,
  tokens: (s, l, b, x) => !!s && !!(x && x.tokens), // P415
  voice: (s) => !!s && 'voiceModel' in s, // 판이 로컬 음성 엔진을 안다
  keys: (s, l, b, x) => !!(x && x.keys), // P444: 판이 키 보관함을 안다(settings.get keys)
  entries: (s, l, b, x) => !!(x && x.entries), // 바깥 입구: 판이 /entry를 안다(settings.get entries)
  machines: (s, l, b, x) => !!s && !!s.remoteMachines && !!(x && x.machines), // P447: 개발 › 원격 기계 스위치를 켰을 때만
};
// 보일 목록: [{ group, pages }]. 빈 묶음은 뺀다
export function navOf(settings, launchers, bots, extra = null) {
  return NAV.map((g) => ({ group: g.group, pages: g.pages.filter((p) => PAGE_HAS[p](settings, launchers, bots, extra)) })).filter((g) => g.pages.length);
}
export const pagesOf = (nav) => nav.flatMap((g) => g.pages);
// 옛 이름으로 연 곳(P268 병합 탭, P313 에이전트 탭)도 봇 쪽으로(병합 봇은 걷었다)
export const pageOf = (tab) => (tab === 'merger' || tab === 'agents' ? 'bots' : tab || null);
// 쪽 이름표·묶음 이름표 사전 열쇠
export const pageLabel = (p) => (p === 'voice' ? 'voiceSet.page' : p === 'tokens' ? 'p415.page' : p === 'keys' ? 'p444.page' : p === 'entries' ? 'entry.page' : p === 'machines' ? 'p447.page' : 'setNav.page.' + p);
export const groupLabel = (g) => 'setNav.group.' + g;

// 찾을 수 있는 칸. name·hint·note는 사전 열쇠(note는 ⓘ 안 긴 글). parent가 있으면 딸린 칸(들여쓰고, 부모가 꺼지면 흐리다)
export const ITEMS = [
  { id: 'language', page: 'general', name: 'settings.language', hint: 'settings.languageHint' },
  { id: 'uiScale', page: 'general', name: 'scale.uiName', hint: 'scale.uiHint' },
  { id: 'termScale', page: 'general', name: 'scale.termName', hint: 'scale.termHint' },
  { id: 'cardFace', page: 'general', name: 'read.setName', hint: 'read.setHint' },
  { id: 'workLight', page: 'general', name: 'workLight.name', hint: 'workLight.hint', note: 'workLight.note' },
  { id: 'gazeTag', page: 'general', name: 'gaze.name', hint: 'gaze.hint', note: 'gaze.note' }, // P354
  { id: 'tray', page: 'general', name: 'settings.trayName', hint: 'settings.tray', note: 'settings.trayNote' },
  { id: 'loginStart', page: 'general', name: 'loginStart.name', hint: 'loginStart.hint', note: 'loginStart.note' }, // P397: PC 창만 그린다(웹에는 칸이 없다)
  { id: 'updateCheck', page: 'general', name: 'update.checkName', hint: 'update.checkHint', note: 'update.note' },
  { id: 'updateChannel', page: 'general', name: 'update.channelName', hint: 'update.channelDevHint', parent: 'updateCheck' },
  { id: 'launchers', page: 'launchers', name: 'launchers.tab', hint: 'launchers.note' },
  { id: 'sleepAfterMin', page: 'sleep', name: 'sleep.afterLabel', hint: 'sleep.afterHint', note: 'sleep.afterNote' },
  { id: 'sessionSleepAfterMin', page: 'sleep', name: 'sessionSleep.afterLabel', hint: 'sessionSleep.afterHint', note: 'sessionSleep.afterNote' },
  { id: 'doneCloseAfterMin', page: 'sleep', name: 'doneClose.afterLabel', hint: 'doneClose.afterHint', note: 'doneClose.afterNote' },
  { id: 'guardLowerPriority', page: 'resources', name: 'guard.set.lowerName', hint: 'guard.set.lowerHint', note: 'guard.set.lowerNote' }, // P341
  { id: 'guardDetect', page: 'resources', name: 'guard.set.detectName', hint: 'guard.set.detectHint', note: 'guard.set.detectNote' },
  { id: 'guardMemGB', page: 'resources', name: 'guard.set.memGB', hint: 'guard.set.memGBHint', parent: 'guardDetect' },
  { id: 'guardGrowMin', page: 'resources', name: 'guard.set.growMin', hint: 'guard.set.growMinHint', parent: 'guardDetect' },
  { id: 'guardInstantX', page: 'resources', name: 'p348.instantX', hint: 'p348.instantXHint', parent: 'guardDetect' }, // P348
  { id: 'heavySlots', page: 'resources', name: 'guard.set.heavySlotsName', hint: 'guard.set.heavySlotsHint', note: 'guard.set.heavySlotsNote' },
  { id: 'archiveDays', page: 'recall', name: 'settings.archiveDays', hint: 'settings.archiveDaysHint', note: 'settings.archiveDaysNote' },
  { id: 'autoOpenRepos', page: 'recall', name: 'settings.autoOpenName', hint: 'settings.autoOpen', note: 'settings.autoOpenNote' },
  { id: 'worktreeRoot', page: 'recall', name: 'p386.wtRootName', hint: 'p386.wtRootHint', note: 'p386.wtRootNote' }, // P386
  { id: 'cardNotify', page: 'alerts', name: 'cardNotice.name', hint: 'cardNotice.hint' }, // card-replies
  { id: 'usageAlerts', page: 'alerts', name: 'usage.alertsName', hint: 'usage.alertsHint' },
  { id: 'usageProbe', page: 'alerts', name: 'usageProbe.name', hint: 'usageProbe.hint' },
  { id: 'usageProbeMin', page: 'alerts', name: 'usageProbe.minName', hint: 'usageProbe.minHint', parent: 'usageProbe' },
  { id: 'planNotify', page: 'alerts', name: 'plan.notifyName', hint: 'plan.notifyHint' },
  { id: 'childAskEscalateMin', page: 'alerts', name: 'p384.escName', hint: 'p384.escHint', note: 'p384.escNote' }, // P384
  { id: 'bot-todoTidy', page: 'bots', name: 'bots.name.todoTidy', hint: 'todoTidy.desc', note: 'todoTidy.modeNote' },
  { id: 'autoDecisions', page: 'bots', name: 'bots.autoCards', hint: 'autoDecisions.settingHint' },
  { id: 'todoTidyPerHour', page: 'bots', name: 'todoTidy.perHour', hint: 'todoTidy.perHourHint', parent: 'bot-todoTidy' },
  { id: 'voiceEngine', page: 'voice', name: 'voiceSet.engine', hint: 'voiceSet.searchHint' },
  { id: 'voiceModel', page: 'voice', name: 'voiceSet.modelName', hint: 'voiceSet.modelHint' },
  { id: 'voiceLanguage', page: 'voice', name: 'voiceSet.langName', hint: 'voiceSet.langHint' },
  { id: 'voiceFix', page: 'voice', name: 'voiceSet.fixName', hint: 'voiceSet.fixHint' },
  { id: 'voiceTerms', page: 'voice', name: 'voiceSet.namesName', hint: 'voiceSet.namesNote' },
  { id: 'voiceFixUsage', page: 'voice', name: 'voiceSet.usageName', hint: 'voiceSet.usageHint' },
  { id: 'keys', page: 'keys', name: 'p444.page', hint: 'p444.searchHint' }, // P444
  { id: 'entries', page: 'entries', name: 'entry.page', hint: 'entry.searchHint' }, // 바깥 입구
  { id: 'devices', page: 'devices', name: 'webDevices.tab', hint: 'setNav.hint.devices' },
  { id: 'terminal', page: 'terminal', name: 'terminalMove.tab', hint: 'setNav.hint.terminal' },
  { id: 'tokens', page: 'tokens', name: 'p415.page', hint: 'p415.searchHint' }, // P415
  { id: 'perfTrace', page: 'dev', name: 'perfTrace.name', hint: 'perfTrace.hint', note: 'perfTrace.note' },
  { id: 'remoteMachines', page: 'dev', name: 'p447.switchName', hint: 'p447.switchHint', note: 'p447.switchNote' }, // P447
  { id: 'machines', page: 'machines', name: 'p447.page', hint: 'p447.searchHint' }, // P447
];
export const itemOf = (id) => ITEMS.find((x) => x.id === id) || null;

// 부모 칸이 켜졌나(딸린 칸의 흐려짐). 모르는 부모·설정 없음은 켜진 것으로 본다
const PARENT_ON = {
  usageProbe: (s) => s.usageProbe !== false,
  updateCheck: (s) => s.updateCheck !== false,
  'bot-todoTidy': (s) => s.todoTidyMode !== 'off',
  guardDetect: (s) => s.guardDetect !== false, // P341
};
export function parentOn(parent, settings) {
  if (!parent || !settings || !PARENT_ON[parent]) return true;
  return !!PARENT_ON[parent](settings);
}
// 칸 하나: { child, dim }
export function rowState(id, settings) {
  const it = itemOf(id);
  if (!it || !it.parent) return { child: false, dim: false };
  return { child: true, dim: !parentOn(it.parent, settings) };
}

// 찾기: 낱말마다(공백으로 나눔, 대소문자 무시) 이름·풀이·긴 글·쪽 이름에 모두 들어 있는 칸. 이름에 든 것이 먼저, 그다음 목록 차례.
//   pages: 지금 보이는 쪽(없는 쪽의 칸은 빼다). t: 사전(열쇠 → 글). → [{ id, page, name, hint, at: 'name' | 'text' }]
export function searchItems(query, t, pages = null, items = ITEMS, max = 12) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const tr = (k, v) => { if (!k) return ''; try { const s = t(k, v || {}); return s === k ? '' : String(s); } catch { return ''; } };
  const out = [];
  items.forEach((it, i) => {
    if (pages && !pages.includes(it.page)) return;
    const name = tr(it.name, { n: '', min: '', max: '' });
    const hint = tr(it.hint, { n: '', min: '', max: '' });
    const hay = [name, hint, tr(it.note), tr(pageLabel(it.page))].join('\n').toLowerCase();
    if (!words.every((w) => hay.includes(w))) return;
    const nm = name.toLowerCase();
    out.push({ id: it.id, page: it.page, name, hint, at: words.every((w) => nm.includes(w)) ? 'name' : 'text', i });
  });
  out.sort((a, b) => (a.at === b.at ? a.i - b.i : a.at === 'name' ? -1 : 1));
  return out.slice(0, max).map(({ i, ...x }) => x);
}

// 감사 F 17: 이 PC의 창·CLI만 바꿀 수 있는 판 설정. 서버(backend settings.mjs touchesRemoteRules·touchesVoiceFix)가 비로컬 요청을 forbidden으로 거절하는 키와 같다.
// 웹 화면은 이 칸의 스위치를 잠그고 PC에서 바꾸라고 풀이한다(누를 수 있는데 서버가 거절하던 것)
export const pcOnlySetting = (key) => String(key || '').startsWith('remote') || key === 'voiceFix';
