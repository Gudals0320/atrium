// 저장소(ARCH 5절): 판 배치, 노드와 세션 ID 연결, 이벤트, 전달, 봤음 기록(P3), 세션끼리 연결과 오간 일(P4),
// 리포지토리 워크스페이스(P5), 단일 캔버스의 영역 자리·붙여 묶기·크기 단계·검색(P6a). sessions.workspace_id는 터미널 작업 공간 ID다(코드에서는 termWorkspaceId). 판의 워크스페이스는 workspace_key다.
// E8 결과로 Node 내장 node:sqlite를 쓴다(Node 22.13 이상, 22.5~22.12는 플래그가 필요해 받지 않는다. 지원 범위는 package.json engines, 이슈 #18). node:sqlite 호출과 SQL은 이 파일 안에만 둔다.
import fs from 'node:fs';
import path from 'node:path';
import { RECORDS_SCHEMA, installRecords } from './store-records.mjs'; // P6b: Thread, 메모, 칸반 표
import { RECALL_SCHEMA, RECALL_COLUMNS, RECALL_SESSION_FIELDS, installRecall } from './store-recall.mjs'; // P7: 대화 기록 색인, 닫힌 세션
import { BRANCH_COLUMNS, BRANCH_SCHEMA, installBranch } from './store-branch.mjs'; // P8: 하위 세션 기록
import { WORKTREE_SCHEMA, WORKTREE_COLUMNS, installWorktrees } from './store-worktrees.mjs'; // P27: 워크트리 영역
import { IMPORTS_SCHEMA, installImports } from './store-imports.mjs'; // P34: 데스크톱 앱 가져오기 장부
import { installMerge } from './store-merge.mjs'; // P37: 워크스페이스 키 옮기기(폴더가 저장소가 되면 합치기)
import { UNITS_SCHEMA, UNITS_COLUMNS, UNITS_INDEXES, installUnits } from './store-units.mjs'; // P180: 일 단위와 시도
import { NEWS_SCHEMA, installNews } from './store-news.mjs'; // P204: 동료 소식
import { DECISIONS_SCHEMA, DECISIONS_COLUMNS, installDecisions } from './store-decisions.mjs'; // P284: 결정 카드. P286: auto 열
import { PLAN_SCHEMA, PLAN_COLUMNS, installPlans } from './store-plan.mjs'; // P304: 리포별 목표·마일스톤
import { SCHEDULES_SCHEMA, installSchedules } from './store-schedules.mjs'; // P396: 판 예약
import { normalize, fromLine, leaves, isLeaf } from './dock-tree.mjs';
import { upgradeRuntime } from './state.mjs'; // P129: 옛 runtime 이름 // P17: 덩어리 분할 나무

let DatabaseSync;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch (e) { throw new Error(`node:sqlite를 불러오지 못했습니다 (Node 22.15 이상 필요, package.json engines): ${e.message}`); }

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 2000;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT) STRICT;
CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY, name TEXT NOT NULL, cwd TEXT NOT NULL,
  pane_id TEXT, workspace_id TEXT, agent_name TEXT,
  model TEXT, effort TEXT, permission_mode TEXT NOT NULL, settings_path TEXT NOT NULL, hook_token TEXT NOT NULL,
  resume_argv TEXT, resume_verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, closed_at INTEGER, seen_at INTEGER, runtime TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_open ON sessions(closed_at);
CREATE TABLE IF NOT EXISTS nodes (session_id TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, z INTEGER NOT NULL DEFAULT 0) STRICT;
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, t INTEGER NOT NULL, session_id TEXT, kind TEXT NOT NULL, data TEXT) STRICT;
CREATE INDEX IF NOT EXISTS events_session ON events(session_id, id);
CREATE INDEX IF NOT EXISTS events_t ON events(t);
CREATE INDEX IF NOT EXISTS events_human_turn ON events(t) WHERE kind = 'human_turn';
CREATE TABLE IF NOT EXISTS deliveries (
  delivery_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL, reason TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, sent_at INTEGER, confirmed_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS deliveries_session ON deliveries(session_id, created_at);
CREATE TABLE IF NOT EXISTS links (
  link_id TEXT PRIMARY KEY, from_session TEXT NOT NULL, to_session TEXT NOT NULL, role TEXT,
  spawned INTEGER NOT NULL DEFAULT 0, observed INTEGER NOT NULL DEFAULT 0, count INTEGER NOT NULL DEFAULT 0,
  last_text TEXT, last_kind TEXT, last_at INTEGER, notify_delivery TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, removed_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS links_pair ON links(from_session, to_session);
CREATE TABLE IF NOT EXISTS link_events (id INTEGER PRIMARY KEY, link_id TEXT NOT NULL, t INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT, data TEXT) STRICT;
CREATE INDEX IF NOT EXISTS link_events_link ON link_events(link_id, id);
CREATE TABLE IF NOT EXISTS workspaces (workspace_key TEXT PRIMARY KEY, kind TEXT NOT NULL, root TEXT NOT NULL, viewport TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS docks (dock_id TEXT PRIMARY KEY, workspace_key TEXT, dir TEXT NOT NULL, members TEXT NOT NULL, origin TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL) STRICT;
`;

// P3에서 더한 열. P1·P2에서 만든 board.db에는 ALTER TABLE로 더한다.
// P22: 그룹·묶음 실행·한 줄 메모를 뺐다. 옛 판의 sessions.group_id, deliveries.group_id, thread_results.group_id 열과 notes 표는 남지만 읽지도 쓰지도 않는다(dropGroups)
const ADDED_COLUMNS = {
  sessions: { touched_at: 'INTEGER', kind: 'TEXT', origin: 'TEXT', parent_session_id: 'TEXT', workspace_key: 'TEXT', flavor: 'TEXT', extra_args: 'TEXT', label: 'TEXT', start_command: 'TEXT', harness: 'TEXT', orch: 'TEXT', brief: 'TEXT', billing: 'TEXT', lang: 'TEXT', inject_keys: 'TEXT', channel: 'INTEGER', channel_pos: 'REAL', worker: 'TEXT', dealt_at: 'INTEGER' }, // dealt_at: 사람이 그 세션을 마지막으로 처리한 때(session-done.mjs) // worker(lean-workers): 하위 워커 값 JSON { keep, lean: { mcp, plugins } | null }(worker-tools.mjs). 없으면 원래대로 띄운 세션 // channel: 사람이 손으로 고른 '내 채널'(1이면 켬, session-channel.mjs). inject_keys(P444): 런처가 고른 넣을 키 이름(JSON 배열, 값 없음). 다시 띄우기·되살리기도 같은 키를 넣는다. // lang(P416): 띄울 때의 판 언어(en|ko, 없으면 P416 전 세션: lang.mjs sessionLangOf). billing(P359): 'api'면 판 중계기를 거쳐 API 키로 과금. | brief(P317): 띄울 때 받은 판 안내문 판(JSON { contract, verbs, hash, at, why }) | // orch(P296): 자체 오케스트레이션 값(JSON { on, via, reportFallback, busy }) | // harness(P115): Claude Code 밖 하네스를 다시 띄울 값(JSON: 모델, 추가 인자, 호출자, 연결, 하네스 세션 ID) // start_command(호출자의 실행 명령, 예: mywrap claude)는 P97 // label(판의 이름, 사람이 정한 표시 이름)은 P66 // extra_args(호출자의 claude 추가 인자, JSON 배열)는 P33 // kind·origin·parent는 P4, workspace_key는 P5, flavor(띄운 방법: 런처의 아이콘)는 P25
  workspaces: { x: 'REAL', y: 'REAL' }, // P6a: 영역의 자리(빈 워크스페이스, 영역 옮기기)
  nodes: { size: 'TEXT', aspect: 'TEXT' }, // P6a: 크기 단계(large, normal, small). P73: aspect(고른 종횡비 16:9·4:3, 없으면 자유 비율)
  deliveries: { seq: 'REAL', origin: 'TEXT', from_session: 'TEXT', expires_at: 'INTEGER', via: 'TEXT', via_ref: 'TEXT', flags: 'TEXT', rides: 'TEXT', ride_notes: 'TEXT' }, // delivery-fu 1: ride_notes(레인 알림·동사 알림·레인 깨우기·문서 시작 알림이 그 전달에 실은 몫 JSON { plan, notice, lane, doc }, 취소·실패 때 되돌린다). fix-delivery B11·B12: flags(다시 켠 뒤에도 지킬 표시 JSON { raw, frontDone, staleDone, rideOnly }, delivery.mjs FLAG_KEYS). B13: rides(그 전달에 실은 결정 카드 ID JSON 배열, decisions.mjs ride). // 바깥 입구: via(보낸 입구 ID), via_ref(바깥 프로그램이 붙인 ref). origin entry일 때만
  thread_results: { text: 'TEXT' }, // 감사 PC 3: 대기 중에 고친 그 받는 이의 글(delivery.update). 없으면 줄(thread_items)의 원문
  thread_items: { via: 'TEXT' }, // 바깥 입구: 보낸 입구 이름(source entry일 때만) // P440: expires_at(atrium prompt --ttl, 이 때까지 못 들어가면 cancelled ttl) // P172: 세션 안 보낼 차례(순서 바꾸기·바로 보내기). 없으면 created_at. P182: 출처(human | agent | board)와 보낸 세션(agent일 때). 옛 행은 비어 있다(board로 읽는다)
  links: { transient: 'INTEGER', temp_until: 'INTEGER' }, // P171: 일시 연결(관계 없는 쌍의 atrium prompt). temp_until이 지나면 판에서 빠진다(temp-links.mjs)
  docks: { tree: 'TEXT', aspect: 'TEXT' }, // P17: 분할 나무(dock-tree.mjs). 없으면 옛 한 줄 덩어리(dir, members)이고 뜰 때 나무로 바꾼다(canvas-ops migrateDocks). P73: aspect(덩어리 바깥의 종횡비)
};

const plain = (r) => (r ? { ...r } : null); // node:sqlite 행은 프로토타입이 없다(E8 2.2)

const parseJson = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
function sessionRow(r) {
  if (!r) return null;
  const rt = parseJson(r.runtime);
  const extra = parseJson(r.extra_args);
  return {
    sessionId: r.session_id, name: r.name, cwd: r.cwd, paneId: r.pane_id, termWorkspaceId: r.workspace_id, agentName: r.agent_name,
    model: r.model, effort: r.effort, permissionMode: r.permission_mode, settingsPath: r.settings_path, hookToken: r.hook_token,
    resumeArgv: parseJson(r.resume_argv), resumeVerified: !!r.resume_verified,
    createdAt: r.created_at, closedAt: r.closed_at, seenAt: r.seen_at, touchedAt: r.touched_at ?? null, dealtAt: r.dealt_at ?? null, runtime: rt ? upgradeRuntime(rt) : null,
    kind: r.kind || 'claude', origin: r.origin || 'board', parentSessionId: r.parent_session_id ?? null, workspaceKey: r.workspace_key ?? null, flavor: r.flavor ?? null, extraArgs: Array.isArray(extra) ? extra : [],
    label: r.label ?? null, // P66: 판의 이름. 없으면 name(에이전트 주소)이 보인다
    channel: !!r.channel, // 내 채널(사람이 손으로 켬). channel_pos는 이제 쓰지 않는다(session-channel.mjs)
    startCommand: r.start_command || '', // P97: 실행 명령(빈 값은 claude)
    lang: r.lang ?? null, // P416: 띄울 때의 판 언어
    harnessPlan: parseJson(r.harness), // P115
    orch: parseJson(r.orch), // P296: 자체 오케스트레이션
    briefStamp: parseJson(r.brief), // P317: 띄울 때 받은 판 안내문 판
    billing: r.billing || null, // P359
    injectKeys: parseJson(r.inject_keys), // P444: 넣을 키 이름
    worker: parseJson(r.worker), // lean-workers: 가볍게 띄우기·오래 쓰는 워커
  };
}
function linkRow(r) {
  if (!r) return null;
  return { linkId: r.link_id, from: r.from_session, to: r.to_session, role: r.role ?? null, spawned: !!r.spawned, observed: !!r.observed, count: r.count, lastText: r.last_text ?? null, lastKind: r.last_kind ?? null, lastAt: r.last_at ?? null, notifyDelivery: r.notify_delivery ?? null, createdAt: r.created_at, updatedAt: r.updated_at, removedAt: r.removed_at ?? null, transient: !!r.transient, tempUntil: r.temp_until ?? null };
}
function deliveryRow(r) {
  if (!r) return null;
  const fl = parseJson(r.flags), rides = parseJson(r.rides);
  return { ...(fl && typeof fl === 'object' && !Array.isArray(fl) ? fl : {}), ...(Array.isArray(rides) && rides.length ? { rides } : {}), deliveryId: r.delivery_id, sessionId: r.session_id, text: r.text, status: r.status, reason: r.reason, createdAt: r.created_at, updatedAt: r.updated_at, sentAt: r.sent_at, confirmedAt: r.confirmed_at, attempts: r.attempts, seq: r.seq ?? r.created_at, origin: r.origin || 'board', fromSession: r.from_session ?? null, expiresAt: r.expires_at ?? null, ...(r.via ? { via: r.via, viaRef: r.via_ref ?? null } : {}) }; // P182: 출처(옛 행은 board). P440: --ttl
}
function workspaceRow(r) {
  if (!r) return null;
  return { key: r.workspace_key, kind: r.kind, root: r.root, viewport: parseJson(r.viewport), createdAt: r.created_at, updatedAt: r.updated_at, x: r.x ?? null, y: r.y ?? null, auto: !!r.auto_opened };
}
// P17: tree가 있으면 그것이 덩어리다. members(잎 차례)와 dir(뿌리 마디 방향)은 나무에서 다시 만든다. 옛 행(tree 없음)은 고른 비율의 한 줄 나무로 읽는다
function dockRow(r) {
  if (!r) return null;
  let tree = null;
  try { tree = r.tree ? normalize(JSON.parse(r.tree)) : null; } catch { tree = null; }
  const legacy = !tree;
  if (legacy) { const m = parseJson(r.members); tree = fromLine(r.dir, Array.isArray(m) ? m : []); }
  return { dockId: r.dock_id, workspaceKey: r.workspace_key ?? null, tree, dir: tree && !isLeaf(tree) ? tree.dir : r.dir, members: leaves(tree), legacy, origin: r.origin ?? null, aspect: r.aspect ?? null, createdAt: r.created_at, updatedAt: r.updated_at };
}
const dockCols = (d) => { const tree = d.tree ? normalize(d.tree) : fromLine(d.dir, d.members || []); return { tree: JSON.stringify(tree), dir: tree && !isLeaf(tree) ? tree.dir : d.dir || 'row', members: JSON.stringify(leaves(tree)) }; };
const eventRow = (r) => ({ id: r.id, t: r.t, sessionId: r.session_id, kind: r.kind, data: parseJson(r.data) });

export class Store {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    this.db.exec(RECORDS_SCHEMA);
    this.db.exec(RECALL_SCHEMA);
    this.db.exec(WORKTREE_SCHEMA);
    this.db.exec(IMPORTS_SCHEMA);
    this.db.exec(BRANCH_SCHEMA); // P156: 일 관계
    this.db.exec(UNITS_SCHEMA); // P180: 일 단위와 시도
    // P269: rig 표(tool_runs, rig_versions, rig_events, rig3_*)와 열(workspaces.rig_enabled·rig_enabled_at, sessions.rig_role)은 옛 판 DB에 그대로 두고 만들지도 쓰지도 않는다(옛 rig 1·2와 같다)
    this.db.exec(NEWS_SCHEMA); // P204: 동료 소식
    this.db.exec(DECISIONS_SCHEMA); // P284: 결정 카드
    this.db.exec(PLAN_SCHEMA); // P304: 리포별 목표·마일스톤
    this.db.exec(SCHEDULES_SCHEMA); // P396: 판 예약
    for (const [table, cols] of [...Object.entries(ADDED_COLUMNS), ...Object.entries(RECALL_COLUMNS), ...Object.entries(BRANCH_COLUMNS), ...Object.entries(WORKTREE_COLUMNS), ...Object.entries(UNITS_COLUMNS), ...Object.entries(DECISIONS_COLUMNS), ...Object.entries(PLAN_COLUMNS)]) { // P501: plans.drive
      const have = new Set(this.db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
      for (const [col, type] of Object.entries(cols)) if (!have.has(col)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
      if (table === 'sessions' && !have.has('dealt_at')) this.db.exec('UPDATE sessions SET dealt_at = COALESCE(seen_at, 0)'); // 열을 더할 때 한 번: 이미 본 답은 처리한 것으로, 안 본 답은 작업 완료로 시작한다
    }
    this.db.exec(UNITS_INDEXES); // P500: 더한 열(source_unit)의 색인은 열을 더한 뒤에
    this.db.exec('CREATE INDEX IF NOT EXISTS deliveries_from ON deliveries(from_session, created_at)'); // 읽기 화면이 보낸 글을 찾는 길(deliveriesFrom). from_session은 뒤에 더한 열이라 열을 더한 다음에 만든다
    this.q = {};
    this.txDepth = 0;
  }
  close() { this.db.close(); }
  // P269: 옛 rig 역할 세션(sessions.rig_role이 있는 줄). 열이 없는 판(rig 전에 만든 DB나 새 DB)은 빈 목록 → [{ sessionId, role }]
  oldRigRoles() {
    const have = this.db.prepare('PRAGMA table_info(sessions)').all().some((c) => c.name === 'rig_role');
    return have ? this.db.prepare("SELECT session_id, rig_role FROM sessions WHERE rig_role IS NOT NULL AND rig_role != ''").all().map((r) => ({ sessionId: r.session_id, role: r.rig_role })) : [];
  }
  clearOldRigRole(sessionId) { this.st('UPDATE sessions SET rig_role = NULL WHERE session_id = ?').run(sessionId); }
  st(sql) { return (this.q[sql] ||= this.db.prepare(sql)); }
  tx(fn) {
    const depth = this.txDepth || 0;
    const nested = depth > 0 || !!this.db.isTransaction;
    const sp = nested ? `sp_${depth + 1}` : null;
    this.db.exec(sp ? `SAVEPOINT ${sp}` : 'BEGIN');
    this.txDepth = depth + 1;
    try {
      const r = fn();
      this.db.exec(sp ? `RELEASE SAVEPOINT ${sp}` : 'COMMIT');
      return r;
    } catch (e) {
      try { this.db.exec(sp ? `ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp}` : 'ROLLBACK'); } catch {}
      throw e;
    } finally {
      this.txDepth = depth;
    }
  }

  getMeta(key) { const r = this.st('SELECT value FROM meta WHERE key = ?').get(key); return r ? parseJson(r.value) : null; }
  setMeta(key, value) { this.st('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)); }
  deleteMeta(key) { this.st('DELETE FROM meta WHERE key = ?').run(key); } // P366

  insertSession(s) {
    this.st(`INSERT INTO sessions (session_id, name, cwd, pane_id, workspace_id, agent_name, model, effort, permission_mode, settings_path, hook_token, resume_argv, created_at, touched_at, runtime, kind, origin, parent_session_id, workspace_key, flavor, extra_args, start_command, harness, orch, billing, lang, inject_keys, worker)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      s.sessionId, s.name, s.cwd, s.paneId ?? null, s.termWorkspaceId ?? null, s.agentName ?? null, s.model ?? null, s.effort ?? null,
      s.permissionMode, s.settingsPath ?? '', s.hookToken ?? '', s.resumeArgv ? JSON.stringify(s.resumeArgv) : null, s.createdAt, s.touchedAt ?? null, JSON.stringify(s.runtime || null),
      s.kind || 'claude', s.origin || 'board', s.parentSessionId ?? null, s.workspaceKey ?? null, s.flavor ?? null, s.extraArgs && s.extraArgs.length ? JSON.stringify(s.extraArgs) : null, s.startCommand || null, s.harnessPlan ? JSON.stringify(s.harnessPlan) : null, s.orch ? JSON.stringify(s.orch) : null, s.billing || null, s.lang || null, s.injectKeys && s.injectKeys.length ? JSON.stringify(s.injectKeys) : null, s.worker ? JSON.stringify(s.worker) : null);
  }
  updateSession(sessionId, fields) {
    const map = { permissionMode: 'permission_mode', paneId: 'pane_id', termWorkspaceId: 'workspace_id', agentName: 'agent_name', resumeVerified: 'resume_verified', closedAt: 'closed_at', seenAt: 'seen_at', touchedAt: 'touched_at', dealtAt: 'dealt_at', resumeArgv: 'resume_argv', runtime: 'runtime', cwd: 'cwd', parentSessionId: 'parent_session_id', workspaceKey: 'workspace_key', kind: 'kind', origin: 'origin', flavor: 'flavor', startCommand: 'start_command', harnessPlan: 'harness', orch: 'orch', briefStamp: 'brief', billing: 'billing', lang: 'lang', injectKeys: 'inject_keys', channel: 'channel', worker: 'worker', ...RECALL_SESSION_FIELDS };
    const sets = []; const vals = [];
    for (const [k, v] of Object.entries(fields)) {
      if (!map[k]) throw new Error('unknown field ' + k);
      sets.push(`${map[k]} = ?`);
      vals.push(k === 'runtime' || k === 'resumeArgv' || k === 'harnessPlan' || k === 'orch' || k === 'briefStamp' || k === 'injectKeys' || k === 'worker' ? (v == null ? null : JSON.stringify(v)) : typeof v === 'boolean' ? Number(v) : v ?? null);
    }
    this.db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE session_id = ?`).run(...vals, sessionId);
  }
  setSessionLabel(sessionId, label) { this.st('UPDATE sessions SET label = ? WHERE session_id = ?').run(label || null, sessionId); } // P66
  renameSession(sessionId, name) { this.st('UPDATE sessions SET name = ? WHERE session_id = ?').run(name, sessionId); }
  saveRuntime(sessionId, runtime) { this.st('UPDATE sessions SET runtime = ? WHERE session_id = ?').run(JSON.stringify(runtime), sessionId); }
  getSession(sessionId) { return sessionRow(this.st('SELECT * FROM sessions WHERE session_id = ?').get(sessionId)); }
  openSessions() { return this.st('SELECT * FROM sessions WHERE closed_at IS NULL ORDER BY created_at').all().map(sessionRow); }
  anySessionRow() { return !!this.st('SELECT 1 AS x FROM sessions LIMIT 1').get(); } // P117: 세션을 띄운 적 있는 판인가(새 판의 터미널 백엔드 정하기)
  // P18(이름 옮기기): 데이터 폴더를 옮긴 뒤 세션 행의 글(settings_path, resume_argv, runtime)을 fix(글) → 글로 고친다. 닫힌 세션도. 고친 행 수
  rewriteSessionText(fix) {
    let n = 0;
    for (const r of this.st('SELECT session_id, settings_path, resume_argv, runtime FROM sessions').all()) {
      const next = { settings_path: fix(r.settings_path), resume_argv: r.resume_argv == null ? null : fix(r.resume_argv), runtime: r.runtime == null ? null : fix(r.runtime) };
      if (next.settings_path === r.settings_path && next.resume_argv === r.resume_argv && next.runtime === r.runtime) continue;
      this.st('UPDATE sessions SET settings_path = ?, resume_argv = ?, runtime = ? WHERE session_id = ?').run(next.settings_path, next.resume_argv, next.runtime, r.session_id); n++;
    }
    return n;
  }
  addEvent(sessionId, kind, data, t = Date.now()) { this.st('INSERT INTO events (t, session_id, kind, data) VALUES (?, ?, ?, ?)').run(t, sessionId ?? null, kind, data === undefined ? null : JSON.stringify(data)); }
  // lead-canon: 워크스페이스의 사람 턴 수(doc-watch onHuman이 남긴 human_turn, since 뒤). BRIEF 밀림의 한 축
  countHumanTurns(wsKey, since = 0) { return Number(this.st("SELECT COUNT(*) AS n FROM events WHERE kind = 'human_turn' AND t > ? AND json_extract(data, '$.ws') = ?").get(Number(since) || 0, String(wsKey)).n); }
  events({ sessionId, since = 0, limit = 200 } = {}) {
    const rows = sessionId
      ? this.st('SELECT * FROM events WHERE session_id = ? AND t >= ? ORDER BY id DESC LIMIT ?').all(sessionId, since, limit)
      : this.st('SELECT * FROM events WHERE t >= ? ORDER BY id DESC LIMIT ?').all(since, limit);
    return rows.reverse().map(eventRow);
  }
  // P412: 세션의 그 종류 이벤트를 오래된 순서로 앞에서 limit개(제 워크트리 채우기)
  firstEvents(sessionId, kind, limit = 5) { return this.st('SELECT * FROM events WHERE session_id = ? AND kind = ? ORDER BY id LIMIT ?').all(sessionId, kind, limit).map(eventRow); }
  // A3 복귀 요약: 시각 뒤의 이벤트를 오래된 순서로. 종류를 고를 수 있다. 차례는 시각, 같은 시각이면 id(id만으로 세우면 색인 events_t를 두고 표를 처음부터 훑는다)
  eventsAfter(t, kinds = null, limit = 20000) {
    const rows = kinds
      ? this.db.prepare(`SELECT * FROM events WHERE t > ? AND kind IN (${kinds.map(() => '?').join(', ')}) ORDER BY t, id LIMIT ?`).all(t, ...kinds, limit)
      : this.st('SELECT * FROM events WHERE t > ? ORDER BY t, id LIMIT ?').all(t, limit);
    return rows.map(eventRow);
  }

  // 도구 기록 지우기 한 묶음(event-trim.mjs가 때를 정한다). before보다 오래된 도구 실행 hook과 터미널 상태(herdr_status는 옛 이름)만 지운다.
  //   앞 묶음이 본 id(meta eventsTrim) 뒤로 size개만 본다 → { deleted, done }
  trimToolEvents(before, size = 500) {
    const edge = this.st('SELECT id FROM events WHERE t >= ? ORDER BY t, id LIMIT 1').get(before);
    const last = edge ? edge.id - 1 : Number(this.st('SELECT MAX(id) AS id FROM events').get().id || 0);
    const at = Number(this.getMeta('eventsTrim') || 0);
    if (at >= last) return { deleted: 0, done: true };
    const to = Math.min(last, at + size);
    return this.tx(() => {
      const r = this.st(`DELETE FROM events WHERE id > ? AND id <= ? AND t < ? AND (kind IN ('terminal_status', 'herdr_status')
        OR (kind = 'hook' AND json_extract(data, '$.ev') IN ('PreToolUse', 'PostToolUse', 'PostToolUseFailure')))`).run(at, to, before);
      this.setMeta('eventsTrim', to);
      return { deleted: Number(r.changes), done: to >= last };
    });
  }

  insertDelivery(d) {
    this.st('INSERT INTO deliveries (delivery_id, session_id, text, status, reason, created_at, updated_at, seq, origin, from_session, expires_at, via, via_ref, flags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(d.deliveryId, d.sessionId, d.text, d.status, d.reason ?? null, d.createdAt, d.createdAt, d.seq ?? d.createdAt, d.origin ?? null, d.fromSession ?? null, d.expiresAt ?? null, d.via ?? null, d.viaRef ?? null, d.flags ? JSON.stringify(d.flags) : null); // P182: 출처. P440: --ttl. fix-delivery B11: flags
  }
  updateDelivery(id, f) {
    this.st('UPDATE deliveries SET status = ?, reason = ?, updated_at = ?, sent_at = COALESCE(?, sent_at), confirmed_at = COALESCE(?, confirmed_at), attempts = attempts + ? WHERE delivery_id = ?')
      .run(f.status, f.reason ?? null, Date.now(), f.sentAt ?? null, f.confirmedAt ?? null, f.attempt ? 1 : 0, id);
  }
  updateDeliveryText(id, text) { this.st('UPDATE deliveries SET text = ?, updated_at = ? WHERE delivery_id = ?').run(text, Date.now(), id); } // P158: 대기 중 수정
  updateDeliveryExpires(id, at) { this.st('UPDATE deliveries SET expires_at = ?, updated_at = ? WHERE delivery_id = ?').run(at ?? null, Date.now(), id); } // P440: --ttl(만든 뒤에 거는 일 머리 전달)
  updateDeliveryFlags(id, flags) { this.st('UPDATE deliveries SET flags = ? WHERE delivery_id = ?').run(flags ? JSON.stringify(flags) : null, id); } // fix-delivery B11·B12
  setDeliveryRides(id, ids) { this.st('UPDATE deliveries SET rides = ? WHERE delivery_id = ?').run(ids && ids.length ? JSON.stringify(ids) : null, id); } // fix-delivery B13: 실은 결정 카드(취소·실패 때 다시 붙잡는다)
  // fix-delivery B13: 끝나지 않은 전달에 실린 결정 카드들(다시 뜬 Decisions가 읽는다) → [{ deliveryId, ids }]
  // delivery-fu 1: 그 전달에 실은 다른 몫(열쇠 plan | notice | lane | doc → 값, null이면 지운다). 다시 뜬 판이 끝나지 않은 전달의 몫을 읽는다
  setDeliveryRideNote(id, key, val) {
    const r = this.st('SELECT ride_notes FROM deliveries WHERE delivery_id = ?').get(id);
    if (!r) return;
    const o = parseJson(r.ride_notes); const m = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    if (val == null) delete m[key]; else m[key] = val;
    this.st('UPDATE deliveries SET ride_notes = ? WHERE delivery_id = ?').run(Object.keys(m).length ? JSON.stringify(m) : null, id);
  }
  activeRideNotes(key) { return this.st("SELECT delivery_id, ride_notes FROM deliveries WHERE status IN ('queued', 'sending', 'sent') AND ride_notes IS NOT NULL").all().map((r) => { const o = parseJson(r.ride_notes); return { deliveryId: r.delivery_id, value: o && typeof o === 'object' ? o[key] ?? null : null }; }).filter((r) => r.value != null); }
  activeRides() { return this.st("SELECT delivery_id, rides FROM deliveries WHERE status IN ('queued', 'sending', 'sent') AND rides IS NOT NULL").all().map((r) => ({ deliveryId: r.delivery_id, ids: parseJson(r.rides) })).filter((r) => Array.isArray(r.ids) && r.ids.length); }
  updateDeliverySeq(id, seq) { this.st('UPDATE deliveries SET seq = ?, updated_at = ? WHERE delivery_id = ?').run(seq, Date.now(), id); } // P172: 순서 바꾸기·바로 보내기
  // P281: 보낸 세션(from)이 받는 세션에 마지막으로 넣은 글의 시각 | null(unit-stops 되풀이 줄이기)
  lastDeliveryFrom(sessionId, fromSession) { const r = this.st('SELECT MAX(created_at) AS t FROM deliveries WHERE session_id = ? AND from_session = ?').get(sessionId, fromSession); return r && r.t != null ? Number(r.t) : null; }
  // reply-steer: 보낸 세션(from)이 받는 세션에 since 뒤 넣은 에이전트 글(받는 쪽에 들어간 것: sent·confirmed)의 마지막 시각 | null.
  //   받는 쪽이 아직 대기열에 둔 글(못 본 물음)은 세지 않는다
  agentDeliveredSince(sessionId, fromSession, since) { const r = this.st("SELECT MAX(created_at) AS t FROM deliveries WHERE session_id = ? AND from_session = ? AND origin = 'agent' AND created_at >= ? AND status IN ('sent', 'confirmed')").get(sessionId, fromSession, since); return r && r.t != null ? Number(r.t) : null; }
  // done-autoclose: 그 세션에 t 뒤에 온 글(취소·실패 빼고) → { at: 마지막으로 들어간(없으면 온) 때, human: 사람(바깥 입구 포함)의 글이 있는가 }
  deliveriesAfter(sessionId, t) { const r = this.st("SELECT MAX(COALESCE(confirmed_at, sent_at, created_at)) AS at, SUM(origin IN ('human', 'entry')) AS h FROM deliveries WHERE session_id = ? AND created_at >= ? AND status NOT IN ('cancelled', 'failed')").get(sessionId, t); return { at: r && r.at != null ? Number(r.at) : 0, human: !!(r && r.h) }; }
  getDelivery(id) { return deliveryRow(this.st('SELECT * FROM deliveries WHERE delivery_id = ?').get(id)); }
  // 읽기 화면: 그 세션에 t까지 온 글(새것부터), 그 세션이 a~b에 남에게 보낸 글
  deliveriesBefore(sessionId, t, limit = 60) { return this.st("SELECT * FROM deliveries WHERE session_id = ? AND created_at <= ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT ?").all(sessionId, t, limit).map(deliveryRow); }
  // 읽기 화면의 pend: 판 알림이 아닌 글 가운데 아직 가는 중인 것 모두와 since 뒤의 것(새것부터)
  deliveriesOpen(sessionId, since, limit = 60) { return this.st("SELECT * FROM deliveries WHERE session_id = ? AND origin IN ('human', 'entry', 'agent') AND (created_at >= ? OR status IN ('queued', 'sending', 'sent')) ORDER BY status IN ('queued', 'sending', 'sent') DESC, created_at DESC LIMIT ?").all(sessionId, since, limit).map(deliveryRow).sort((a, b) => b.createdAt - a.createdAt); }
  deliveriesFrom(fromSession, a, b) { return this.st("SELECT * FROM deliveries WHERE from_session = ? AND origin = 'agent' AND created_at BETWEEN ? AND ? ORDER BY created_at").all(fromSession, a, b).map(deliveryRow); }
  activeDeliveries() { return this.st("SELECT * FROM deliveries WHERE status IN ('queued', 'sending', 'sent') ORDER BY COALESCE(seq, created_at)").all().map(deliveryRow); }
  deliveries({ sessionId, limit = 50 } = {}) {
    const rows = sessionId ? this.st('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at DESC LIMIT ?').all(sessionId, limit) : this.st('SELECT * FROM deliveries ORDER BY created_at DESC LIMIT ?').all(limit);
    return rows.map(deliveryRow);
  }

  // 판 배치(9.4). P5: 노드마다 세션의 워크스페이스를 붙인다(판은 워크스페이스마다 하나)
  nodes() { return this.st('SELECT n.*, s.workspace_key FROM nodes n JOIN sessions s ON s.session_id = n.session_id WHERE s.closed_at IS NULL').all().map(plain); }
  // P27: area(놓인 워크트리 영역, 본 저장소는 '')는 주지 않으면 그대로 둔다
  setNode(n) { this.st('INSERT INTO nodes (session_id, x, y, w, h, z, size, area, aspect) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h, z = excluded.z, size = COALESCE(excluded.size, nodes.size), area = COALESCE(excluded.area, nodes.area), aspect = COALESCE(excluded.aspect, nodes.aspect)').run(n.session_id, n.x, n.y, n.w, n.h, n.z ?? 0, n.size ?? null, n.area ?? null, n.aspect ?? null); }
  // P73: 고른 종횡비(16:9·4:3)와 크기 단계 열쇠. null이면 지운다(자유 비율). setNode는 빈 값으로 지우지 않으므로 따로 둔다
  setNodeAspect(sid, aspect, size = undefined) { if (size === undefined) this.st('UPDATE nodes SET aspect = ? WHERE session_id = ?').run(aspect ?? null, sid); else this.st('UPDATE nodes SET aspect = ?, size = ? WHERE session_id = ?').run(aspect ?? null, size ?? null, sid); }
  // 세션끼리 연결(P4, ARCH 4절 F). 순서 있는 쌍(A → B)마다 한 줄. 판에서 정한 역할(F2), 오간 지시를 알아챔(F1), A가 띄움(F3)을 같은 줄에 모은다.
  // 지운 연결은 removed_at만 남긴다. 같은 쌍에 새 일이 오가면 다시 연다.
  linkByPair(from, to) { return linkRow(this.st('SELECT * FROM links WHERE from_session = ? AND to_session = ? ORDER BY created_at DESC LIMIT 1').get(from, to)); }
  getLink(id) { return linkRow(this.st('SELECT * FROM links WHERE link_id = ?').get(id)); }
  links({ all = false } = {}) { return (all ? this.st('SELECT * FROM links ORDER BY created_at') : this.st('SELECT * FROM links WHERE removed_at IS NULL ORDER BY created_at')).all().map(linkRow); }
  insertLink(l) {
    this.st('INSERT INTO links (link_id, from_session, to_session, role, spawned, observed, count, created_at, updated_at, transient, temp_until) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)')
      .run(l.linkId, l.from, l.to, l.role ?? null, l.spawned ? 1 : 0, l.observed ? 1 : 0, l.createdAt, l.createdAt, l.transient ? 1 : 0, l.tempUntil ?? null);
  }
  updateLink(id, f) {
    const map = { role: 'role', spawned: 'spawned', observed: 'observed', count: 'count', lastText: 'last_text', lastKind: 'last_kind', lastAt: 'last_at', notifyDelivery: 'notify_delivery', removedAt: 'removed_at', transient: 'transient', tempUntil: 'temp_until' };
    const sets = ['updated_at = ?']; const vals = [Date.now()];
    for (const [k, v] of Object.entries(f)) { if (!map[k]) throw new Error('unknown field ' + k); sets.push(`${map[k]} = ?`); vals.push(typeof v === 'boolean' ? Number(v) : v ?? null); }
    this.db.prepare(`UPDATE links SET ${sets.join(', ')} WHERE link_id = ?`).run(...vals, id);
  }
  addLinkEvent(linkId, kind, text = null, data = null, t = Date.now()) {
    const r = this.st('INSERT INTO link_events (link_id, t, kind, text, data) VALUES (?, ?, ?, ?, ?)').run(linkId, t, kind, text, data == null ? null : JSON.stringify(data));
    return { id: Number(r.lastInsertRowid), linkId, t, kind, text, data };
  }
  // P67: 선 이름표의 지시 수(+n)와 마지막 지시 시각(물러나기). lastAt은 답 읽기(reply)·키 보내기에도 바뀌므로 지시만 따로 센다
  linkPromptStats(linkId) { const r = this.st("SELECT COUNT(*) AS n, MAX(t) AS at FROM link_events WHERE link_id = ? AND kind = 'prompt'").get(linkId); return { n: r ? Number(r.n) : 0, at: r && r.at != null ? Number(r.at) : null }; }
  linkEvents(linkId, limit = 200) { return this.st('SELECT * FROM link_events WHERE link_id = ? ORDER BY id DESC LIMIT ?').all(linkId, limit).reverse().map((r) => ({ id: r.id, linkId: r.link_id, t: r.t, kind: r.kind, text: r.text, data: parseJson(r.data) })); }

  // 리포지토리 워크스페이스(P5, ARCH 4절 G). 줄의 순서는 처음 생긴 순서(created_at)로 고정한다. 닫으면 줄을 지운다
  workspaces() { return this.st('SELECT * FROM workspaces ORDER BY created_at, workspace_key').all().map(workspaceRow); }
  getWorkspace(key) { return workspaceRow(this.st('SELECT * FROM workspaces WHERE workspace_key = ?').get(key)); }
  insertWorkspace(w) { this.st('INSERT INTO workspaces (workspace_key, kind, root, created_at, updated_at, auto_opened) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(workspace_key) DO NOTHING').run(w.key, w.kind, w.root, w.createdAt, w.createdAt, w.auto ? 1 : null); } // auto: P10 리포 스스로 찾기
  setWorkspaceViewport(key, vp) { this.st('UPDATE workspaces SET viewport = ?, updated_at = ? WHERE workspace_key = ?').run(JSON.stringify(vp), Date.now(), key); }
  deleteWorkspace(key) { this.st('DELETE FROM workspaces WHERE workspace_key = ?').run(key); }
  // 키가 없는 열린 세션(P4까지의 board.db). 옮기기에 쓴다
  sessionsWithoutWorkspace() { return this.st('SELECT * FROM sessions WHERE closed_at IS NULL AND workspace_key IS NULL ORDER BY created_at').all().map(sessionRow); }

  // P22: 그룹과 묶음 실행을 뺐다. 옛 판이면 처음 뜰 때 한 번 그룹 표(groups)와 묶음 항목 표(batch_items)를 지우고, 세션의 그룹 소속을 풀고,
  // 그룹 대상 루프를 지운다. 노드 자리는 그대로다. 지운 것을 돌려준다(부르는 쪽이 판 이벤트로 남긴다). 옮길 것이 없으면 null
  dropGroups() {
    const has = (t) => !!this.st("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (!has('groups') && !has('batch_items')) return null;
    const cols = (t) => new Set(this.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
    const groups = has('groups') ? this.db.prepare('SELECT group_id, name FROM groups ORDER BY created_at').all().map((r) => ({ groupId: r.group_id, name: r.name })) : [];
    const items = has('batch_items') ? this.db.prepare("SELECT status, COUNT(*) AS n FROM batch_items GROUP BY status").all().reduce((o, r) => ({ ...o, [r.status]: Number(r.n) }), {}) : {};
    const sessionCol = cols('sessions').has('group_id');
    const members = sessionCol ? this.db.prepare('SELECT session_id, name, group_id FROM sessions WHERE group_id IS NOT NULL AND closed_at IS NULL').all().map((r) => ({ sessionId: r.session_id, name: r.name, groupId: r.group_id })) : [];
    const loops = this.db.prepare("SELECT loop_id, target_id, status FROM loops WHERE target_kind = 'group'").all().map((r) => ({ loopId: r.loop_id, groupId: r.target_id, status: r.status }));
    this.tx(() => {
      if (sessionCol) this.db.exec('UPDATE sessions SET group_id = NULL WHERE group_id IS NOT NULL');
      this.db.exec("DELETE FROM loops WHERE target_kind = 'group'");
      this.db.exec('DROP TABLE IF EXISTS batch_items');
      this.db.exec('DROP TABLE IF EXISTS groups');
    });
    return { groups, members, loops, batchItems: items };
  }

  // ---------- P6a: 단일 캔버스(ARCH 4절 H) ----------
  setWorkspaceAnchor(key, x, y) { this.st('UPDATE workspaces SET x = ?, y = ?, updated_at = ? WHERE workspace_key = ?').run(x, y, Date.now(), key); }
  // 붙여 묶기 덩어리(H5): 구성 노드(순서대로)와 방향. 자리와 크기는 nodes 표에 있다
  docks() { return this.st('SELECT * FROM docks ORDER BY created_at').all().map(dockRow); }
  getDock(id) { return dockRow(this.st('SELECT * FROM docks WHERE dock_id = ?').get(id)); }
  // P17: tree를 주면 그것을, 없으면 dir·members로 한 줄 나무를 만들어 둔다. dir·members 열도 나무에 맞춰 함께 쓴다(옛 백엔드가 읽어도 순서는 맞다)
  insertDock(d) { const c = dockCols(d); this.st('INSERT INTO docks (dock_id, workspace_key, dir, members, tree, origin, created_at, updated_at, aspect) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(d.dockId, d.workspaceKey ?? null, c.dir, c.members, c.tree, d.origin ?? null, d.createdAt, d.createdAt, d.aspect ?? null); }
  updateDock(id, f) { const c = dockCols(f); this.st('UPDATE docks SET dir = ?, members = ?, tree = ?, updated_at = ? WHERE dock_id = ?').run(c.dir, c.members, c.tree, Date.now(), id); }
  deleteDock(id) { this.st('DELETE FROM docks WHERE dock_id = ?').run(id); }
  setDockAspect(id, aspect) { this.st('UPDATE docks SET aspect = ? WHERE dock_id = ?').run(aspect ?? null, id); } // P73: 덩어리 바깥의 종횡비(null이면 자유 비율)
  // 검색(H2): 판 기록에서 q가 든 글. 판이 보낸 글(전달), hook 이벤트의 지시와 답(canvas-ops.mjs fieldOfHook이 읽는 칸), 연결로 오간 지시. LIKE는 영문만 대소문자를 가리지 않는다.
  //   hook 기록의 대부분은 도구 실행이라, 지시·답만 고른 뒤에 자른다(먼저 자르면 bash 같은 낱말은 도구 기록이 자리를 다 채운다)
  searchText(q, limit = 200) {
    const like = `%${String(q).replace(/[!%_]/g, (c) => '!' + c)}%`;
    const rows = [
      ...this.st("SELECT 'delivery' AS src, session_id, text, created_at AS t FROM deliveries WHERE text LIKE ? ESCAPE '!' ORDER BY created_at DESC LIMIT ?").all(like, limit),
      ...this.st(`SELECT 'hook' AS src, session_id, data AS text, t FROM events WHERE kind = 'hook' AND CASE json_extract(data, '$.ev') WHEN 'UserPromptSubmit' THEN json_extract(data, '$.prompt') WHEN 'Stop' THEN json_extract(data, '$.lastAnswer') END LIKE ? ESCAPE '!' ORDER BY id DESC LIMIT ?`).all(like, limit),
      ...this.st("SELECT 'link' AS src, l.to_session AS session_id, e.text, e.t FROM link_events e JOIN links l ON l.link_id = e.link_id WHERE e.kind = 'prompt' AND e.text LIKE ? ESCAPE '!' ORDER BY e.id DESC LIMIT ?").all(like, limit),
    ];
    return rows.map(plain);
  }
  // P6c: 출력(hook이 없는 세션의 턴 끝 화면 답, 판 이벤트 answer_screen)에서 찾는다
  searchOutputs(q, limit = 100) {
    const like = `%${String(q).replace(/[!%_]/g, (c) => '!' + c)}%`;
    return this.st("SELECT session_id, data AS text, t FROM events WHERE kind = 'answer_screen' AND data LIKE ? ESCAPE '!' ORDER BY id DESC LIMIT ?").all(like, limit).map(plain);
  }
}
installRecords(Store);
installRecall(Store); // P7
installBranch(Store); // P8
installWorktrees(Store); // P27
installImports(Store); // P34
installMerge(Store); // P37
installUnits(Store); // P180
installNews(Store); // P204
installDecisions(Store); // P284
installPlans(Store); // P304
installSchedules(Store); // P396
