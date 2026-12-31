// 지휘(헤드) 세션 대화 리포 자동 보존(2026-12-31 사용자 결정).
// 맨 위(부모 없는, !s.parentSessionId, 일반 셸·원격 기계 제외) 세션의 대화 기록을 기존 ReadReader(convo-read.mjs / read-kinds.mjs)로 읽어
// 주 체크아웃 .atrium/transcripts/<세션명>-<세션ID앞8자>.md에 마크다운으로 원자적 쓰기(임시 파일 후 rename)한다.
// - 도구는 이름과 요점 한 줄 요약만 싣고 파일 원문·코드 diff·긴 도구 결과는 싣지 않는다.
// - 변경이 없거나 대화(user/assistant)가 비었으면 쓰지 않는다(디바운스·stat/본문 해시 캐시).
// - 호출은 세션별 직렬화 + 비동기 fire-and-forget이며 오류가 나도 백엔드 이벤트 루프를 막거나 깨지 않는다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ATRIUM_DIR, ensureAtriumDir } from './doc-check.mjs';
import { mainCheckoutOf } from './records.mjs';
import { ReadReader, currentOf } from './read-view.mjs';
import { READ_KINDS, normTool } from './read-kinds.mjs';
import { machineOf } from './remote/board.mjs';
import { isSdk } from './sdk-session.mjs';
import { shownName } from './session-label.mjs';
import { clip } from './text.mjs';

export const TRANSCRIPTS_DIR = ATRIUM_DIR + '/transcripts';
const MAX_READ_BYTES = 20 * 1024 * 1024; // 대용량 기록 무한 읽기 방지 상한(20 MiB)
const DEFAULT_DEBOUNCE_MS = 2000;
const TOOL_SUMMARY_MAX = 160;

const slash = (p) => String(p).split(path.sep).join('/');
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const statOf = (f) => { try { return fs.statSync(f); } catch { return null; } };

// 맨 위 지휘(헤드) 세션인가: 부모가 없고(!parentSessionId), 일반 셸·원격 기계가 아니며, 읽기 지원하는 에이전트 종류
export function isHeadSession(s) {
  if (!s || s.parentSessionId) return false;
  const k = s.kind || 'claude';
  if (k === 'shell' || !READ_KINDS.includes(k)) return false;
  if (machineOf(s)) return false;
  return true;
}

// 저장 파일명: <세션명>-<세션ID앞8자>.md
export function transcriptFileName(s) {
  const rawName = (s && (shownName(s) || s.name)) || 'session';
  const n = String(rawName).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'session';
  const id8 = String((s && s.sessionId) || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'session';
  return `${n}-${id8}.md`;
}

// 도구 호출을 이름·요점 한 줄 요약으로 줄인다(파일 원문·코드 diff·긴 도구 결과 없음)
export function toolSummaryLine(m) {
  if (!m || m.role !== 'tool_use') return null;
  const norm = normTool(m.tool, m.input);
  const name = norm.tool || String(m.tool || 'tool');
  const i = norm.input && typeof norm.input === 'object' ? norm.input : {};
  let detail = '';
  if (name === 'Read' || name === 'Write' || name === 'Edit') {
    if (Array.isArray(i.files) && i.files.length > 1) detail = `${i.files[0]} (+${i.files.length - 1})`;
    else detail = i.file_path || '';
  } else if (name === 'Bash') {
    detail = i.description || i.command || '';
  } else if (name === 'Grep') {
    detail = i.pattern || '';
  } else if (name === 'WebSearch') {
    detail = i.query || '';
  } else if (name === 'WebFetch') {
    detail = i.url || '';
  } else if (name === 'Agent') {
    detail = i.description || '';
  } else if (name === 'TodoWrite' && Array.isArray(i.todos)) {
    const done = i.todos.filter((x) => x && x.status === 'completed').length;
    detail = `${done}/${i.todos.length} done`;
  }
  const clean = clip(oneLine(detail), TOOL_SUMMARY_MAX);
  return clean ? `- \`${name}\` ${clean}` : `- \`${name}\``;
}

const fmtTime = (at) => {
  if (typeof at !== 'number' || !Number.isFinite(at)) return '';
  try { return new Date(at).toISOString().slice(0, 19).replace('T', ' ') + 'Z'; } catch { return ''; }
};

// 대화 메시지 목록을 마크다운 본문과 헤더로 렌더링한다. user/assistant가 하나도 없으면 null 반환.
// bodyHash 비교 시 갱신 시각(Updated)만 달라져 불필요하게 다시 쓰지 않도록 { markdown, bodyHash }를 돌려준다.
export function renderHeadTranscript(meta, msgs, { now = Date.now() } = {}) {
  const list = Array.isArray(msgs) ? msgs : [];
  const sections = [];
  let hasDialogue = false;
  let pendingTools = [];

  const flushTools = () => {
    if (!pendingTools.length) return;
    sections.push(`### Tools\n\n${pendingTools.join('\n')}`);
    pendingTools = [];
  };

  for (const m of list) {
    if (!m) continue;
    if (m.role === 'user') {
      const txt = String(m.text ?? '').trim();
      if (!txt) continue;
      flushTools();
      hasDialogue = true;
      const ts = fmtTime(m.at);
      sections.push(`## User${ts ? ` (${ts})` : ''}\n\n${txt}`);
    } else if (m.role === 'assistant') {
      const txt = String(m.text ?? '').trim();
      if (!txt) continue;
      flushTools();
      hasDialogue = true;
      const ts = fmtTime(m.at);
      sections.push(`## Assistant${ts ? ` (${ts})` : ''}\n\n${txt}`);
    } else if (m.role === 'tool_use') {
      const line = toolSummaryLine(m);
      if (line) pendingTools.push(line);
    }
    // tool_result, thinking, note, gap은 싣지 않는다
  }
  flushTools();

  if (!hasDialogue) return null;

  const title = (meta && meta.name) || 'session';
  const staticMeta = [
    `# ${title}`,
    '',
    `- Session ID: \`${(meta && meta.sessionId) || ''}\``,
    `- Kind: \`${(meta && meta.kind) || 'claude'}\``,
  ];
  if (meta && meta.model) staticMeta.push(`- Model: \`${meta.model}\``);
  if (meta && meta.cwd) staticMeta.push(`- Directory: \`${slash(meta.cwd)}\``);

  const body = sections.join('\n\n');
  const bodyHash = crypto.createHash('sha1').update(staticMeta.join('\n') + '\n---\n' + body).digest('hex');
  const header = [...staticMeta, `- Updated: \`${new Date(now).toISOString()}\``].join('\n');
  const markdown = `${header}\n\n---\n\n${body}\n`;
  return { markdown, bodyHash };
}

// 파일 원자적 쓰기(같은 폴더에 임시 파일 생성 후 rename)
export function writeFileAtomic(dest, content) {
  const dir = path.dirname(dest);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.basename(dest);
  const tmp = path.join(dir, `.${base}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, dest);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw e;
  }
}

// 세션의 대화 기록 파일 위치 찾기(read-view.mjs sourceOf와 같은 규칙)
function findSource(b, s) {
  const k = s.kind || 'claude';
  if (!READ_KINDS.includes(k) || machineOf(s)) return null;
  let f = null;
  try {
    if (typeof b.modelFileOf === 'function') f = b.modelFileOf(s);
    const id = f && ['codex', 'agy', 'dsh'].includes(k) && typeof b.harnessSessionIdOf === 'function' ? b.harnessSessionIdOf(s) : null;
    if (id && !f.includes(id)) { s._modelFind = null; f = b.modelFileOf(s); }
    if (['codex', 'agy', 'dsh'].includes(k)) {
      const c = currentOf(b, s, k, f);
      if (c && c.why) return null;
      if (c && c.f) f = c.f;
    }
  } catch { f = null; }
  return f && fs.existsSync(f) ? { k: isSdk(s) ? 'claude-sdk' : k, f } : null;
}

// 파일 stat 서명(변경 없을 때 디스크 읽기·렌더링 생략용)
function fileSigOf(src) {
  const st = statOf(src.f);
  if (!st) return null;
  const wal = src.k === 'agy' ? statOf(src.f + '-wal') : null;
  return `${src.k}:${src.f}:${st.size}:${st.mtimeMs}:${wal ? `${wal.size}:${wal.mtimeMs}` : ''}`;
}

export class HeadTranscriptSaver {
  constructor(b, { debounceMs = DEFAULT_DEBOUNCE_MS, maxReadBytes = MAX_READ_BYTES, findSource: customFind = null, writeAtomic = writeFileAtomic, now = () => Date.now() } = {}) {
    this.b = b;
    this.debounceMs = debounceMs;
    this.maxReadBytes = maxReadBytes;
    this.findSource = customFind || ((s) => findSource(b, s));
    this.writeAtomic = writeAtomic;
    this.now = now;
    this.reader = new ReadReader({ max: 8 });
    this.state = new Map(); // sessionId → { fileSig, bodyHash, lastAt, timer, imm, inFlight, pending }
    this.stopped = false;
  }

  log(msg, err) {
    if (this.b && typeof this.b.log === 'function') this.b.log(msg, err);
  }

  stateOf(sid) {
    let st = this.state.get(sid);
    if (!st) {
      st = { fileSig: null, bodyHash: null, lastAt: 0, timer: null, imm: null, inFlight: false, pending: null };
      this.state.set(sid, st);
    }
    return st;
  }

  clearScheduled(st) {
    if (st.timer) { clearTimeout(st.timer); st.timer = null; }
    if (st.imm) { clearImmediate(st.imm); st.imm = null; }
  }

  // 주 체크아웃 폴더 찾기(없거나 디스크에 존재하지 않으면 null)
  mainRootOf(s) {
    const st = this.b && this.b.store;
    const w = s.workspaceKey && st && typeof st.getWorkspace === 'function' ? st.getWorkspace(s.workspaceKey) : null;
    const cwd = (s.rt && s.rt.cwd) || s.cwd || null;
    const root = (w && w.root) || cwd;
    const main = root ? mainCheckoutOf(root) : null;
    return main && fs.existsSync(main) ? main : null;
  }

  // 비동기 fire-and-forget 호출 입구. 세션별 직렬화하며 이벤트 루프를 막지 않고 예외는 모두 로그로 격리한다.
  trigger(s, reason = 'turn_end', { immediate = false } = {}) {
    if (this.stopped || !isHeadSession(s)) return;
    const sid = s.sessionId;
    const st = this.stateOf(sid);
    // 이미 저장이 진행 중이면 겹쳐 실행하지 않고 뒤따르는 1회 실행만 예약한다.
    if (st.inFlight) {
      st.pending = { s, reason };
      return;
    }
    this.clearScheduled(st);
    const run = () => {
      st.timer = null;
      st.imm = null;
      if (this.stopped) return;
      Promise.resolve()
        .then(() => this.save(s, { reason }))
        .catch((e) => this.log(`head transcript save failed (${sid}, ${reason}): ${e && e.message}`));
    };
    const elapsed = this.now() - (st.lastAt || 0);
    if (immediate || this.debounceMs <= 0 || elapsed >= this.debounceMs) {
      st.imm = setImmediate(run);
    } else {
      st.timer = setTimeout(run, Math.max(10, this.debounceMs - elapsed));
      if (st.timer.unref) st.timer.unref();
    }
  }

  // 실제 읽기·렌더링·원자적 쓰기(세션별 직렬화). → { saved: boolean, path?, why? }
  async save(s, { reason = 'manual' } = {}) {
    if (this.stopped) return { saved: false, why: 'stopped' };
    if (!isHeadSession(s)) return { saved: false, why: 'not_head' };
    const sid = s.sessionId;
    const st = this.stateOf(sid);
    if (st.inFlight) {
      st.pending = { s, reason };
      return { saved: false, why: 'coalesced' };
    }
    st.inFlight = true;
    try {
      const main = this.mainRootOf(s);
      if (!main) return { saved: false, why: 'no_root' };
      const src = this.findSource(s);
      if (!src) return { saved: false, why: 'no_source' };

      const fileSig = fileSigOf(src);
      if (!fileSig) return { saved: false, why: 'no_file' };
      if (st.fileSig === fileSig) return { saved: false, why: 'unchanged_file' };

      const e = this.reader.entry(src);
      const synced = await this.reader.sync(e);
      if (this.stopped) return { saved: false, why: 'stopped' };
      if (!synced || !synced.exists) return { saved: false, why: 'missing' };

      // 앞부분까지 읽기(상한 maxReadBytes 이내)
      while (!e.complete && (e.end - e.from) < this.maxReadBytes) {
        if (!this.reader.back(e)) break;
      }

      const model = (s.rt && s.rt.modelNow) || s.model || null;
      const cwd = (s.rt && s.rt.cwd) || s.cwd || null;
      const rendered = renderHeadTranscript(
        { name: shownName(s) || s.name, sessionId: sid, kind: s.kind || 'claude', model, cwd },
        e.msgs,
        { now: this.now() },
      );
      if (!rendered) {
        st.fileSig = fileSig;
        return { saved: false, why: 'empty' };
      }
      if (st.bodyHash === rendered.bodyHash) {
        st.fileSig = fileSig;
        return { saved: false, why: 'unchanged_body' };
      }

      ensureAtriumDir(main);
      const dest = path.join(main, TRANSCRIPTS_DIR, transcriptFileName(s));
      this.writeAtomic(dest, rendered.markdown);
      // 쓰기가 성공한 뒤에만 fileSig·bodyHash를 갱신해 일시적 쓰기 실패 시 다음 트리거에서 재시도되게 한다.
      st.fileSig = fileSig;
      st.bodyHash = rendered.bodyHash;
      st.lastAt = this.now();
      this.log(`head transcript saved (${reason}): ${slash(dest)}`);
      return { saved: true, path: slash(dest) };
    } finally {
      st.inFlight = false;
      const next = st.pending;
      st.pending = null;
      if (next && !this.stopped) {
        this.trigger(next.s, next.reason, { immediate: true });
      } else if (reason === 'close') {
        this.clearScheduled(st);
        this.state.delete(sid);
      }
    }
  }

  stop() {
    this.stopped = true;
    for (const st of this.state.values()) {
      this.clearScheduled(st);
      st.pending = null;
    }
    this.state.clear();
  }
}
