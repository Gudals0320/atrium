// k14: AGY(Antigravity CLI)가 지금 쓰는 모델. 대화 기록 ~/.gemini/antigravity-cli/conversations/<대화 ID>.db(SQLite)의 gen_metadata를 읽는다.
// 실제 기록(AGY 1.5.x)에서 본 꼴: 생성(행)마다 protobuf
//   - 응답 행: 필드 1 = { 19: 안쪽 모델 ID(gemini-4-neon, gemini-4-argon-trial, gemini-3.8-flash-n — agy models ID가 아님), 21: 보이는 이름 "Gemini 4 Neon (High)" }
//   - 요청 설정 행(대화의 마지막 요청): 필드 3 = { 28: agy models ID(gemini-4-neon-high, 끝에 추론 단계) }
// 노력 수준은 따로 남지 않고 ID 끝 단계(보이는 이름의 괄호)에 있다. /model로 바꾼 값은 다음 요청부터 기록에 남는다.
// idx가 큰 행부터 거슬러 처음 모델이 있는 행을 쓴다(요청 설정 행 28이 먼저, 없으면 응답 행 21을 ID 꼴로).
// 원격 기계에서도 같은 함수를 돌린다(remoteAgyModelScript): 이 파일의 pbFieldsAgy·agyModelOfData·agyIdFromLabel·agyTierOf는 바깥 이름을 쓰지 않는다.
import fs from 'node:fs';
import { resumeModel } from './model-now.mjs';

let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { DatabaseSync = null; }

// 작은 protobuf 읽개(token-usage-read.mjs pbFields와 같은 꼴, 원격 스크립트에 그대로 싣는다)
export function pbFieldsAgy(buf) {
  const out = []; let i = 0;
  const vint = () => { let r = 0, s = 1; for (;;) { if (i >= buf.length) throw new Error('pb'); const b = buf[i++]; r += (b & 0x7f) * s; s *= 128; if (!(b & 0x80)) break; } return r; };
  while (i < buf.length) {
    const key = vint(); const fno = Math.floor(key / 8), w = key % 8;
    if (w === 0) out.push([fno, vint()]);
    else if (w === 1) { i += 8; out.push([fno, null]); }
    else if (w === 5) { i += 4; out.push([fno, null]); }
    else if (w === 2) { const n = vint(); if (i + n > buf.length) throw new Error('pb'); out.push([fno, buf.subarray(i, i + n)]); i += n; }
    else throw new Error('pb');
  }
  return out;
}
// agy models ID 끝의 추론 단계(harness.mjs AGY_TIER_RE와 같은 값들) → 'high' | null
export function agyTierOf(id) {
  const m = /-(low|medium|high|xhigh|max)$/.exec(String(id || ''));
  return m ? m[1] : null;
}
// 보이는 이름 → agy models ID 꼴: "Gemini 4 Neon (High)" → gemini-4-neon-high, "Gemini 3.8 Flash (Low)" → gemini-3.8-flash-low. 모르는 꼴이면 null
export function agyIdFromLabel(label) {
  const m = /^\s*([A-Za-z0-9][A-Za-z0-9. ]*?)\s*(?:\(([A-Za-z]+)\))?\s*$/.exec(String(label || ''));
  if (!m) return null;
  const base = m[1].trim().toLowerCase().split(/\s+/).join('-');
  if (!base) return null;
  return m[2] ? base + '-' + m[2].toLowerCase() : base;
}
// gen_metadata 한 행(data) → agy models ID | null
export function agyModelOfData(data, pb = pbFieldsAgy, fromLabel = agyIdFromLabel) {
  let top; try { top = pb(data); } catch { return null; }
  const get = (f, n) => { const x = f.find((y) => y[0] === n); return x ? x[1] : undefined; };
  const str = (b) => (b && typeof b !== 'number' && b.length ? Buffer.from(b).toString('utf8').trim() : '');
  const three = get(top, 3);
  if (three && typeof three !== 'number') { try { const id = str(get(pb(three), 28)); if (/^[a-z0-9][a-z0-9.-]*$/i.test(id)) return id; } catch {} }
  const one = get(top, 1);
  if (one && typeof one !== 'number') { try { const id = fromLabel(str(get(pb(one), 21))); if (id) return id; } catch {} }
  return null;
}
// 행들(idx 큰 것부터) → { model, effort } | null
export function agyModelOfRows(rows) {
  for (const data of rows) {
    const id = agyModelOfData(data);
    if (id) return { model: id, effort: agyTierOf(id) };
  }
  return null;
}
// 이 PC: 대화 기록 하나 → { model, effort } | null. 읽기 전용으로 열고 idx 큰 행부터 본다
export function readAgyModel(file) {
  if (!DatabaseSync) throw new Error('node:sqlite unavailable');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const it = db.prepare('SELECT data FROM gen_metadata ORDER BY idx DESC').iterate();
    for (const r of it) { const id = agyModelOfData(Buffer.from(r.data || [])); if (id) return { model: id, effort: agyTierOf(id) }; }
    return null;
  } finally { try { db.close(); } catch {} }
}
// 파일 표지(.db와 -wal의 크기·시각). 같으면 다시 읽지 않는다
function stampOf(file) {
  const one = (f) => { try { const s = fs.statSync(f); return s.size + ':' + Math.floor(s.mtimeMs); } catch { return '-'; } };
  return one(file) + '|' + one(file + '-wal');
}
// 세션 하나의 읽기 상태(model-now.mjs refreshModel과 같은 자리). st: { file, stamp, model, effort, at(기록이 바뀐 때 ms) }
export function refreshAgyModel(file, st = null, read = readAgyModel) {
  if (!file || !fs.existsSync(file)) return st && st.file === file ? st : null;
  const stamp = stampOf(file);
  if (st && st.file === file && st.stamp === stamp) return st;
  const r = read(file);
  let at = Date.now(); try { at = Math.max(fs.statSync(file).mtimeMs, fs.existsSync(file + '-wal') ? fs.statSync(file + '-wal').mtimeMs : 0); } catch {}
  return { file, stamp, model: (r && r.model) || null, effort: (r && r.effort) || null, at };
}

// ---------- 두 출처(대화 기록·상태 줄) 겹치기 ----------
// 상태 줄 입력의 model(AGY 1.5.27: { id: "Gemini 4 Neon (High)", display_name: 같은 글, effort: "high" }) → agy models ID | null.
//   /model로 바꾸면 응답 전에도 상태 줄이 바로 다시 불린다(대화 기록은 다음 요청부터 남는다)
export function agyStatusModelId(m) {
  if (!m || typeof m !== 'object') return null;
  const raw = String(m.id || m.display_name || '').trim();
  if (!raw) return null;
  let id = /[\s()]/.test(raw) ? agyIdFromLabel(raw) : raw.toLowerCase();
  if (id && !agyTierOf(id) && m.effort && /^[a-z]+$/i.test(String(m.effort))) id = `${id}-${String(m.effort).toLowerCase()}`;
  return id || null;
}
// 대화 기록에서 다시 읽은 값(st)을 지금 값으로 둘까. 기록 값이 앞 읽기와 같으면 두지 않는다(상태 줄이 알린 더 새 값을 옛 기록이 덮지 않게).
//   처음 읽기(prev 없음, 판이 다시 떴다)에서 지금 값이 상태 줄 것이고 기록이 그보다 옛것이면(같은 시계일 때만 견준다, at 없음 = 모름 → 상태 줄 값을 둔다) 두지 않는다
export function agyRecordNews(prev, st, now) {
  if (!st || (!st.model && !st.effort)) return false;
  if (prev && prev.model === st.model && (prev.effort || null) === (st.effort || null)) return false;
  if (!prev && now && now.via === 'status' && !(st.at && now.at && st.at > now.at)) return false;
  return true;
}

// ---------- 이어 갈 때(깨우기·되살리기·다시 열기, 이 PC·원격 같음) ----------
// 호출자 추가 인자의 --effort 값(--effort X | --effort=X) | null
export function agyEffortIn(args = []) {
  const a = (args || []).map(String);
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] === '--effort') return a[i + 1] != null ? a[i + 1] : null;
    if (a[i].startsWith('--effort=')) return a[i].slice('--effort='.length) || null;
  }
  return null;
}
// --effort 값을 effort로 바꾼 인자(없으면 그대로: 단계 붙은 ID가 노력 수준을 정한다)
export function withAgyEffort(args = [], effort = null) {
  if (!effort) return [...(args || [])];
  return (args || []).map((x, i, a) => (String(a[i - 1]) === '--effort' ? effort : String(x).startsWith('--effort=') ? `--effort=${effort}` : x));
}
// P227 규칙의 AGY 꼴. launched: { model(띄운 값), args(호출자 추가 인자) }, now: 지금 값({ model: agy models ID, effort: 단계 })
// → { model, args, from }. 모델은 resumeModel(지금 값 → 띄운 값). 노력 수준은 --effort가 있으면 그 값을 지금 단계로 바꿔
//   agyModelArg(P330: --effort가 있으면 단계를 뗀 이름)와 함께 가게 하고, 없으면 단계 붙은 ID 하나로 넘긴다
export function agyResumeLaunch(launched = {}, now = null) {
  const args = launched.args || [];
  const rm = resumeModel('agy', { model: launched.model || null, effort: agyEffortIn(args) }, now);
  const effort = (rm.from.model === 'now' && agyTierOf(rm.model)) || (rm.from.effort === 'now' ? rm.effort : null);
  return { model: rm.model, args: withAgyEffort(args, effort), from: rm.from };
}

// ---------- 원격 기계(P447 원격 AGY) ----------
// 원격 판 폴더의 node(24, node:sqlite 있음)로 stdin에서 돌릴 스크립트(CommonJS). 인자: 대화 기록 경로. 출력: JSON 한 줄 { model, effort, mtime } | { error }
export function remoteAgyModelScript() {
  return [
    "'use strict';",
    'const fs = require("fs");',
    'const pbFieldsAgy = ' + pbFieldsAgy.toString() + ';',
    'const agyTierOf = ' + agyTierOf.toString() + ';',
    'const agyIdFromLabel = ' + agyIdFromLabel.toString() + ';',
    'const agyModelOfData = ' + agyModelOfData.toString() + ';',
    'const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");',
    'try {',
    '  const f = process.argv[2];',
    '  const st = fs.statSync(f); let mt = st.mtimeMs; try { mt = Math.max(mt, fs.statSync(f + "-wal").mtimeMs); } catch {}',
    '  const { DatabaseSync } = require("node:sqlite");',
    '  const db = new DatabaseSync(f, { readOnly: true });',
    '  let id = null;',
    '  try { for (const r of db.prepare("SELECT data FROM gen_metadata ORDER BY idx DESC").iterate()) { id = agyModelOfData(Buffer.from(r.data || []), pbFieldsAgy, agyIdFromLabel); if (id) break; } } finally { db.close(); }',
    '  out({ model: id, effort: id ? agyTierOf(id) : null, mtime: Math.floor(mt) });',
    '} catch (e) { out({ error: String(e && e.code || e && e.message || e).slice(0, 200) }); }',
  ].join('\n');
}
// 원격 스크립트 출력 → { model, effort, at } | null(모델 없음) | throw(오류)
export function parseRemoteAgyModel(text) {
  const line = String(text || '').trim().split('\n').filter(Boolean).pop() || '';
  let j; try { j = JSON.parse(line); } catch { throw new Error('bad output'); }
  if (!j || typeof j !== 'object') throw new Error('bad output');
  if (j.error) throw new Error(j.error);
  return j.model ? { model: String(j.model), effort: j.effort ? String(j.effort) : null, at: Number(j.mtime) || null } : null;
}
