// P364: atrium know의 본체(동기). know-worker.mjs가 worker thread 안에서 부르고, 시험은 바로 부른다.
// - refresh: 색인을 짓거나(처음·--full) 바뀐 것만 고친다(경로·크기·고친 시각 → 해시). git 이력, 파일, 판 DB 행
// - search: FTS5 trigram BM25 상위 k개의 위치·날짜·단위·종류·짧은 발췌. 두 글자 낱말은 부분 문자열
//   P371: 순위·포인터·발췌의 단위는 절(제목 경계)이다. 한 파일은 맞은 낱말이 가장 몰린 절 하나가 대표하고(다른 맞은 절은 꼬리표),
//   발췌는 그 절 안에서 맞은 줄(줄 번호)과 그 둘레다. 같은 글의 복사본은 한 자리로 접고(같은 글 꼬리표), 부른 세션의 단위(selfUnit)에 딸린
//   자기 파일(작업 파일·기록·판 일·done, 코드는 빼고)은 --self가 아니면 뺀다(지휘 세션·사람은 단위가 없어 그대로)
//   P388: 그 절에서 맞은 줄 가까이 제약을 적은 줄(know-text.mjs CAUTION_WORDS)이 있으면 결과의 caution { text, line }과 "제약 L<줄>" 한 줄로 함께 보인다
// - open: 포인터의 원문(색인에 든 원천만), unit: 그 단위의 파일·기록·판 일·커밋을 순위와 상관없이
// - format: 사람·에이전트가 읽는 글(첫 줄에 돌려준 글자 수) 또는 JSON(total_chars)
// - k2: canon(.atrium 정본)은 따로 찾은 후보를 섞고 우대한다(CANON_*), 대체·걷어냄 결과는 같은 지금 자리끼리 접어 뒤로 미룬다(STALE_SLOTS),
//   topic이 인용한 원천에는 "→ 정본 반영" 꼬리표(topiclink), route(--for)는 BM25 없이 관할 줄·ARCH 라우팅 표로 읽을 정본을 고른다
// 결정 상태: 쓰는 쪽이 .atrium/know.json superseded에 선언한 것만 "대체됨 → 지금: …"으로 붙인다(LLM 판정 없음). 결과의 status 칸
import fs from 'node:fs';
import path from 'node:path';
import { KnowIndex, boardRowsOf, boardRowText } from './store-know.mjs';
import { listFiles, scanGitLog, readText, tokenOf, bornOf, ownerOf, sha1, boardSources, decisionText, dbLabels, gitOut, knowJsonOf } from './know-sources.mjs';
import { mdChunks, commentChunks, unitsIn, lex, ftsExpr, shortTerms, sectionExcerpt, maskLine, parsePointer, parseWhen, normalizeRetired, retiredFlags, normalizeSuperseded, supersededOf, supersededLine, redact,
  normLines, copyReason, NO_CUT, OPEN_LINES_MAX, KNOW_K_DEFAULT, KNOW_K_MAX, KNOW_KINDS, ALSO_MAX, dayOf, minuteOf, parseUnit,
  TOPIC_PATH, topicPointers, pointerResolver, parseTopic, parseRouteTable, globMatch, EXCERPT_MAX } from './know-text.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/know.mjs'; // P419: 오류·꼬리표·출력 글(en·ko)

const kerr = (code, message) => Object.assign(new Error(message), { code });
const T = makeT(TEXTS, 'know');
// P419: 글 언어. 주지 않으면 ko(P419 전 호출자가 받던 글 그대로), 주면 langOf(ko만 ko, 그 밖은 en)
const langArg = (v) => (v == null || v === '' ? 'ko' : v);
const indexes = new Map(); // 색인 파일 → KnowIndex(worker 안에서 열어 둔다)
const lastRefresh = new Map(); // 색인 파일 → 마지막 고침 시각
export const FRESH_MS = 3000; // 이보다 가까이 고쳤으면 묻기 전 고침을 건너뛴다
export const COMMIT_EVERY_MS = 1000; // P408: 짓기·고치기의 커밋 묶음(시간)
// k2: 정본 우대. 정책 'weight'(점수 곱), 'slot'(상위 k에 정본이 없으면 한 자리 보장), 'both', 'none'. 값과 고른 까닭은 측정(done 보고)에 있다
export const CANON_POLICY = 'both';
export const CANON_BOOST = 1.5; // BM25 점수(음수, 작을수록 좋음)에 곱한다
export const CANON_SUB_BONUS = 500; // 부분 문자열 순위(맞은 낱말 하나 = 1000)에서 빼는 값
export const CANON_SLOT_AT = 2; // 보장 자리(0부터). 앞 두 자리는 순위 그대로 둔다
export const CANON_SLOT_COV = 0.5; // 보장할 정본은 맞은 낱말 수가 가장 많이 맞은 결과의 이 비율 이상일 때만(엉뚱한 정본을 끼우지 않게)
export const CANON_EXTRA = 40; // 정본만 따로 찾는 덩어리 수
export const STALE_SLOTS = 1; // 대체·걷어냄 결과 묶음이 상위 k에서 차지할 수 있는 자리(신선한 결과가 모자라면 더)
export const TOPIC_REFS_MAX = 2; // 결과 하나에 붙이는 "→ 정본 반영" 수
export const CODE_LINK_NEAR = 15; // 코드 원천은 주석 덩어리라 topic이 가리킨 코드 줄이 그 덩어리 끝에서 이 줄 수 안이면 맞는다

export function indexOf(file) {
  let idx = indexes.get(file);
  if (!idx) { idx = new KnowIndex(file); indexes.set(file, idx); }
  return idx;
}
export function closeAll() { for (const i of indexes.values()) i.close(); indexes.clear(); lastRefresh.clear(); }

// 원천 하나의 덩어리와 단위 연결
function chunksOf(rel, kind, text) {
  const raw = kind === 'code' ? commentChunks(text, path.posix.extname(rel)) : mdChunks(text);
  const chunks = []; const links = [];
  for (const c of raw) {
    const body = redact(c.body);
    let unit = null;
    if (kind === 'code') {
      const seen = new Set();
      c.body.split('\n').forEach((l, i) => { const n = c.a + i; for (const u of unitsIn(l)) { seen.add(u); links.push([u, n, n]); } }); // P371: body의 i번째 줄 = 원문 a+i줄
      if (seen.size === 1) unit = [...seen][0];
    } else for (const u of unitsIn(`${c.heading}\n${c.body}`)) links.push([u, c.a, c.b]);
    chunks.push({ heading: c.heading, a: c.a, b: c.b, sa: c.sa, sb: c.sb, body, unit }); // P371: 절 범위
  }
  return { chunks, links };
}
// 색인 짓기·고치기. o: { root, key, dbFile, indexFile, full, deadlineAt? }
// P408: deadlineAt(밀리초 시각)을 넘기면 그때까지 지은 것만 커밋하고 { partial: true, progress: { done, total } }로 돌아온다. 지운 원천 빼기와
// builtAt은 끝까지 지었을 때만 한다(다음 고침이 고친 시각·크기로 이미 넣은 것을 건너뛰고 이어 짓는다)
export function refresh(o) {
  const t0 = performance.now();
  const idx = indexOf(o.indexFile);
  if (o.full) idx.reset();
  const stats = { indexed: 0, removed: 0, unchanged: 0, skipped: 0 };
  let partial = false; let done = 0; let total = 0;
  // P408: 커밋을 COMMIT_EVERY_MS마다 나눈다. 큰 리포의 처음 짓기를 한 트랜잭션으로 하면 끝의 COMMIT(WAL 체크포인트, 2만 파일에 214MB)이
  // 상한 검사 뒤에 몰려 첫 물음이 상한을 크게 넘겼다(바쁜 PC에서 52.9초). 묶음마다 커밋하면 상한 검사가 그 시간을 센다
  let open = false; let since = 0;
  const begin = () => { if (!open) { idx.db.exec('BEGIN IMMEDIATE'); open = true; since = Date.now(); } };
  const commit = () => { if (open) { idx.db.exec('COMMIT'); open = false; } };
  const step = () => { if (Date.now() - since >= COMMIT_EVERY_MS) { commit(); begin(); } };
  try {
    begin();
    const repo = fs.existsSync(path.join(o.root, '.git')) || null;
    const git = repo ? scanGitLog(idx, o.root, !!o.full) : { head: null, commits: 0 };
    stats.commits = git.commits;
    const gf = idx.gitFiles();
    const seen = new Set();
    const { files } = fs.existsSync(o.root) ? listFiles(o.root) : { files: [] };
    total = files.length;
    // k7: topic 인용의 축약 포인터를 이 파일 목록으로 푼다(topiclink 적중). 목록이 바뀌면 풀이도 바뀌므로 아래에서 topic 인용을 다시 잇는다
    const resolvePtr = pointerResolver(files.map((f) => f.rel));
    const tlinkSig = sha1(`k7\n${files.map((f) => f.rel).sort().join('\n')}`);
    for (const f of files) {
      // 한 번 부를 때마다 새 파일 하나는 짓는다(상한이 짧거나 git 이력 읽기가 길어도 이어 짓기가 앞으로 간다)
      if (o.deadlineAt && stats.indexed + stats.skipped > 0 && Date.now() >= o.deadlineAt) { partial = true; break; }
      step();
      done++;
      const abs = path.join(o.root, f.rel);
      let st; try { st = fs.statSync(abs); } catch { continue; }
      const g = f.tracked ? gf.get(f.rel) : null;
      const old = idx.source(f.rel);
      // 생긴 때: 추적 파일은 처음 커밋, git 밖 파일은 처음 본 때(만든 시각·고친 시각 가운데 앞선 것)를 지킨다(고쳐도 뒤로 밀리지 않는다)
      const born = g ? g.born : old && old.origin === 'file' ? Math.min(old.born, bornOf(st)) : bornOf(st);
      const changed = g ? Math.max(g.changed, 0) : st.mtimeMs;
      const token = tokenOf(st);
      if (old && old.token === token && old.kind === f.kind) { seen.add(f.rel); stats.unchanged++; if (old.born !== born || old.changed !== changed) idx.setDates(f.rel, born, changed); continue; }
      const r = readText(abs);
      if (!r || r.skip) { stats.skipped++; continue; }
      const hash = sha1(r.text);
      seen.add(f.rel);
      if (old && old.hash === hash && old.kind === f.kind) { idx.setToken(f.rel, token); if (old.born !== born || old.changed !== changed) idx.setDates(f.rel, born, changed); stats.unchanged++; continue; }
      const { chunks, links } = chunksOf(f.rel, f.kind, r.text);
      const unit = ownerOf(f.rel);
      const tlinks = TOPIC_PATH.test(f.rel) ? topicPointers(r.text, resolvePtr) : []; // k2: topic이 인용한 근거(k7: 실제 경로로 푼 것)
      idx.putSource({ path: f.rel, origin: 'file', kind: f.kind, token, hash, born, changed, unit, size: r.text.length }, chunks, links, tlinks);
      stats.indexed++;
    }
    // 판 DB(그 워크스페이스 세션들의 일·done 보고·카드)
    const rows = o.key ? boardRowsOf(o.dbFile, o.key) : null;
    for (const s of rows ? boardSources(rows) : []) {
      const hash = sha1(`${s.heading}\n${s.text}\n${s.changed}`);
      seen.add(s.path);
      const old = idx.source(s.path);
      if (old && old.hash === hash) { stats.unchanged++; continue; }
      const body = redact(s.text);
      const links = [...unitsIn(body)].map((u) => [u, 0, 0]);
      if (s.unit && !links.some((l) => l[0] === s.unit)) links.push([s.unit, 0, 0]);
      const lines = body.split('\n').length;
      idx.putSource({ path: s.path, origin: 'db', kind: 'db', token: null, hash, born: s.born, changed: s.changed, unit: s.unit, size: body.length }, mdChunks(body).map((c) => ({ ...c, heading: c.heading || s.heading })), links.map(([u]) => [u, 1, lines]));
      stats.indexed++;
    }
    if (!partial) {
      for (const s of idx.sources()) if (!seen.has(s.path)) { idx.removeSource(s.path); stats.removed++; }
      // k7: 파일 목록이 바뀌었거나(축약 포인터의 풀이가 달라질 수 있다) 풀기 전에 지은 색인이면, 바뀌지 않은 topic 파일의 인용도 다시 잇는다
      if (idx.meta('tlinkSig') !== tlinkSig) {
        for (const s of idx.sources('file')) {
          if (!TOPIC_PATH.test(s.path)) continue;
          const r = readText(path.join(o.root, s.path));
          if (r && !r.skip) idx.setTopicLinks(s.path, topicPointers(r.text, resolvePtr));
        }
        idx.setMeta('tlinkSig', tlinkSig);
      }
      idx.setMeta('builtAt', Date.now());
    }
    commit();
  } catch (e) { if (open) { try { idx.db.exec('ROLLBACK'); } catch {} } throw e; }
  if (!partial) lastRefresh.set(o.indexFile, Date.now());
  const st = idx.stats();
  let bytes = 0; for (const sfx of ['', '-wal']) try { bytes += fs.statSync(o.indexFile + sfx).size; } catch {}
  return { ...stats, ...st, bytes, seconds: Math.round(performance.now() - t0) / 1000, ...(partial ? { partial: true, progress: { done, total } } : {}) };
}
// 색인을 끝까지 지었나(P408: 미리 짓기가 이미 끝났으면 다시 부르지 않는다)
export const isBuilt = (o) => !!indexOf(o.indexFile).meta('builtAt');
// P408: 처음 짓기(색인 없음·덜 지음)는 o.deadlineAt까지만 짓는다. 다 지은 색인은 바뀐 것만 고친다(상한 없음, 늘 짧다)
function ensureFresh(o) {
  const idx = indexOf(o.indexFile);
  const built = idx.meta('builtAt');
  if (!built) return refresh(o); // 처음 물을 때 짓는다(덜 지었으면 이어 짓는다)
  const last = lastRefresh.get(o.indexFile) || 0;
  if (o.noRefresh || Date.now() - last < (o.freshMs ?? FRESH_MS)) return null;
  return refresh({ ...o, deadlineAt: null });
}

// --before: 시각(YYYY-MM-DD[THH:MM], ISO) 또는 커밋(해시·ref) → 밀리초
export function cutoffOf(before, root, lang = 'ko') {
  if (before == null || before === '') return NO_CUT;
  const t = parseWhen(before);
  if (t != null) return t;
  if (/^[A-Za-z0-9_./~^-]{2,80}$/.test(String(before))) {
    const out = gitOut(root, ['show', '-s', '--format=%ct', `${before}^{commit}`, '--']);
    if (out && /^\d+$/.test(out.trim())) return Number(out.trim()) * 1000;
  }
  throw kerr('bad_request', T(lang, 'errBefore', { before }));
}
// 저장소의 선언(.atrium/know.json, git으로 추적하는 정본): retired(걷어낸 기능), superseded(대체된 결정). 없거나 깨졌으면 둘 다 빈 목록.
// k19(#22 M4): 깨졌으면 bad에 오류 위치(runOp가 출력 끝에 경고 한 줄, atrium docs는 bad_know_json)
export function configOf(root) {
  const { json: j, bad } = knowJsonOf(root);
  return { retired: normalizeRetired(j && j.retired), superseded: normalizeSuperseded(j && j.superseded), bad };
}
// 결과의 상태 칸: 대체 선언에 맞으면 { state: 'superseded', now, pointer, id, since, scope, more }, 아니면 null
const statusOf = (list) => (list.length ? { state: 'superseded', ...list[0], ...(list.length > 1 ? { more: list.slice(1) } : {}) } : null);

// 찾기. a: { q, k, kind, before, self, selfUnit, lang }
export function search(o, a = {}) {
  const lang = langArg(a.lang);
  const q = String(a.q || '').trim();
  if (!q) throw kerr('bad_request', T(lang, 'errNoQuery'));
  const k = Math.max(1, Math.min(KNOW_K_MAX, Number(a.k) || KNOW_K_DEFAULT));
  const kind = a.kind ? String(a.kind) : null;
  if (kind && !KNOW_KINDS.includes(kind)) throw kerr('bad_request', T(lang, 'errKind', { kinds: KNOW_KINDS.join('|') }));
  const cut = cutoffOf(a.before, o.root, lang);
  const policy = a.canonPolicy || CANON_POLICY; // k2: 측정용으로만 바꾼다(CLI·API는 넘기지 않는다)
  const boost = Number(a.canonBoost) || CANON_BOOST;
  const built = ensureFresh(o);
  const idx = indexOf(o.indexFile);
  const terms = lex(q); const expr = ftsExpr(terms);
  // 두 글자 이하 낱말은 부분 문자열로(한 글자뿐인 물음도)
  const shorts = terms.length ? shortTerms(terms) : [...new Set(q.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);
  let rows; let mode;
  // k2: 정본 후보는 따로 찾아 섞는다(상위 240 덩어리가 기록·db로 차도 정본 후보가 남게)
  const merge = (main, extra) => { const ids = new Set(main.map((r) => r.id)); return [...main, ...extra.filter((r) => !ids.has(r.id))]; };
  const withCanon = !kind && policy !== 'none';
  if (expr) {
    rows = idx.match(expr, { kind, cut, limit: 240 });
    if (withCanon) rows = merge(rows, idx.match(expr, { kind: 'canon', cut, limit: CANON_EXTRA })).sort((x, y) => x.score - y.score);
    mode = 'fts5';
    if (shorts.length && rows.length) {
      mode = 'fts5+substring';
      const hits = (r) => { const t = `${r.path} ${r.heading} ${r.body}`.toLowerCase(); return shorts.filter((s) => t.includes(s)).length; };
      rows = rows.map((r) => ({ ...r, score: r.score * (1 + 0.5 * hits(r)) })).sort((x, y) => x.score - y.score);
    }
  } else if (shorts.length) {
    rows = idx.substring(shorts, { kind, cut, limit: 240 }); mode = 'substring';
    if (withCanon) rows = merge(rows, idx.substring(shorts, { kind: 'canon', cut, limit: CANON_EXTRA })).sort((x, y) => y.n - x.n || y.changed - x.changed || x.id - y.id);
  }
  else throw kerr('bad_request', T(lang, 'errNoWords'));
  const conf = configOf(o.root);
  const searchTerms = terms.length ? [...terms] : shorts;
  const files = rankSections(rows, searchTerms, mode);
  if (policy === 'weight' || policy === 'both') { // k2: 정본 점수 우대
    for (const f of files) if (f.rep.row.kind === 'canon') f.rep.score = mode === 'substring' ? f.rep.score - CANON_SUB_BONUS : f.rep.score * boost;
    files.sort((x, y) => x.rep.score - y.rep.score);
  }
  const selfUnit = a.self ? null : parseUnit(a.selfUnit);
  const fresh = []; const kept = []; const stale = new Map(); let hidden = 0;
  const build = (f) => {
    const r = f.rep.row;
    const ex = sectionExcerpt(f.rep.parts, searchTerms, undefined, idx.sectionChunks(r.path, f.rep.sa)); // P388: 제약 줄은 절 전체에서
    if (!ex.text) return null;
    const pointer = r.origin === 'db' ? r.path : `${r.path}:${f.rep.sa}-${f.rep.sb}`;
    const me = { path: r.path, origin: r.origin, hash: r.hash, unit: r.sunit || null, lines: normLines(f.rep.parts.map((p) => p.body).join('\n')) };
    const body = f.rep.parts.map((p) => p.body).join('\n');
    const hit = { path: r.path, a: f.rep.sa, b: f.rep.sb, unit: r.unit, heading: f.rep.heading, body };
    const src = { path: r.path, changed: r.changed };
    const flags = retiredFlags(conf.retired, src, hit, cut, lang);
    const retiredKey = flags.length ? `ret:${flags[0]}` : null;
    const sup = supersededOf(conf.superseded, hit, cut);
    if (sup.length) flags.unshift(T(lang, 'flagSuperseded'));
    if (cut < NO_CUT && r.changed >= cut) flags.push(T(lang, 'flagChangedAfter', { day: dayOf(r.changed) }));
    const also = r.origin === 'db' ? [] : f.others.slice(0, ALSO_MAX).map((s) => `${s.sa}-${s.sb}`);
    const topics = r.kind === 'canon' ? [] : topicRefs(idx, r, f.rep.sa, f.rep.sb);
    const res = { pointer, kind: r.kind, date: dayOf(r.changed), at: Math.round(r.changed), unit: r.unit || r.sunit || null,
      ...(f.rep.heading && r.origin !== 'db' ? { heading: f.rep.heading.slice(0, 80) } : {}), flags, status: statusOf(sup), excerpt: r.origin === 'db' ? dbLabels(ex.text, lang) : ex.text, // P423: 카드 글 칸 이름
      ...(ex.line != null && r.origin !== 'db' ? { line: ex.line } : {}), ...(ex.caution ? { caution: r.origin === 'db' ? { text: dbLabels(ex.caution.text, lang) } : ex.caution } : {}), ...(also.length ? { also } : {}),
      ...(topics.length ? { topics } : {}), ...(sup.length ? { notes: sup.map((s) => supersededLine(s, lang)) } : {}) };
    // k2: 대체(같은 지금 자리)·걷어냄(같은 선언)끼리 한 묶음
    const staleKey = sup.length ? `sup:${sup[0].pointer || sup[0].now}` : retiredKey;
    return { res, me, staleKey };
  };
  const used = new Set();
  for (const f of files) {
    const r = f.rep.row;
    // 자기 단위의 것(코드 주석은 남긴다): 부른 세션이 이미 가진 글이라 자리만 차지한다
    if (selfUnit && r.kind !== 'code' && (r.sunit === selfUnit || (r.origin === 'db' && r.unit === selfUnit))) { hidden++; continue; }
    const b = build(f);
    if (!b) continue;
    used.add(f);
    const twin = kept.find((x) => copyReason(x.me, b.me));
    if (twin) { (twin.res.copies ||= []).push(b.res.pointer); continue; }
    if (b.staleKey) {
      const g = stale.get(b.staleKey);
      if (g) { (g.res.folded ||= []).push(b.res.pointer); continue; }
      stale.set(b.staleKey, b);
    } else fresh.push(b.res);
    kept.push(b);
    if (fresh.length >= k) break;
  }
  // k2: 대체·걷어냄 묶음은 신선한 결과 뒤로(STALE_SLOTS 자리까지는 상위 k에 남겨 "지금" 자리를 보인다)
  const groups = [...stale.values()].map((g) => g.res);
  const freshTake = Math.min(fresh.length, groups.length ? Math.max(k - Math.min(groups.length, a.staleSlots ?? STALE_SLOTS), 0) : k);
  let results = [...fresh.slice(0, freshTake), ...groups].slice(0, k);
  if (results.length < k) results = [...results, ...fresh.slice(freshTake, freshTake + k - results.length)];
  // k2: 상위 k에 정본이 없고 쓸 만한 정본 후보가 있으면 CANON_SLOT_AT 자리에 끼운다(마지막 결과가 밀려난다)
  if ((policy === 'slot' || policy === 'both') && !kind && !results.some((x) => x.kind === 'canon')) {
    const top = Math.max(0, ...files.map((f) => f.rep.cov || 0));
    const cand = files.find((f) => f.rep.row.kind === 'canon' && !used.has(f) && (f.rep.cov || 0) >= Math.max(1, Math.ceil(top * CANON_SLOT_COV)));
    const b = cand ? build(cand) : null;
    if (b) { results.splice(Math.min(CANON_SLOT_AT, results.length), 0, b.res); if (results.length > k) results.pop(); }
  }
  // P408: 덜 지은 색인(처음 짓기가 상한에 닿음)이면 building { done, total, eta }, 결과가 없으면 색인에 든 원천 수(sources)
  const building = built && built.partial ? { ...built.progress, eta: etaOf(built) } : null;
  return { command: 'search', mode, q, k, kind, before: a.before || null, results, ...(parseUnit(a.selfUnit) ? { self: { unit: parseUnit(a.selfUnit), included: !!a.self, hidden } } : {}), ...(built ? { built: brief(built) } : {}),
    ...(building ? { building } : {}), ...(results.length ? {} : { sources: idx.stats().sources }) };
}
// P371: 덩어리 행 → 파일 순위. 행은 이미 점수 순(작을수록 좋음)이다. 같은 절(경로·sa)의 덩어리를 묶고, 절마다 맞은 낱말 수(cov)를 센다.
// 절 점수 = 가장 좋은 덩어리 점수 × (1 + 0.25 × (cov − 1)). 파일 대표 = cov가 가장 큰 절(같으면 점수), 파일 순위 = 대표 절의 점수.
// → [{ rep: { row, sa, sb, heading, parts, score, cov }, others: [다른 맞은 절, 점수 순] }]
export function rankSections(rows, terms, mode = 'fts5') {
  const covers = (text, t) => text.includes(t) || (t.length >= 4 && /^[가-힣]+$/.test(t) && text.includes(t.slice(0, 3)));
  const secs = new Map();
  rows.forEach((r, i) => {
    const s0 = mode === 'substring' ? i : r.score; // 부분 문자열은 이미 맞은 수 순이라 차례가 점수
    const key = `${r.path}\n${r.sa ?? r.a}`;
    let g = secs.get(key);
    if (!g) { g = { row: r, sa: r.sa ?? r.a, sb: r.sb ?? r.b, heading: r.heading || '', parts: [], best: s0, hit: new Set() }; secs.set(key, g); }
    if (s0 < g.best) { g.best = s0; g.row = r; }
    g.parts.push({ a: r.a, body: r.body });
    const text = `${r.heading || ''}\n${r.body || ''}`.toLowerCase();
    for (const t of terms) if (covers(text, t)) g.hit.add(t);
  });
  const byFile = new Map();
  for (const g of secs.values()) {
    g.cov = g.hit.size;
    g.score = mode === 'substring' ? g.best - 1000 * g.cov : g.best * (1 + 0.25 * Math.max(0, g.cov - 1));
    g.parts.sort((x, y) => x.a - y.a);
    const list = byFile.get(g.row.path) || [];
    list.push(g); byFile.set(g.row.path, list);
  }
  const files = [];
  for (const list of byFile.values()) {
    list.sort((x, y) => y.cov - x.cov || x.score - y.score);
    const [rep, ...rest] = list;
    files.push({ rep, others: rest.filter((s) => s.cov > 0).sort((x, y) => x.score - y.score) }); // 경로만 맞은 절은 꼬리표에 넣지 않는다
  }
  return files.sort((x, y) => x.rep.score - y.rep.score);
}
// k2: 원천 하나를 인용한 topic 자리들 → ['.atrium/topics/x.md:L12', …](TOPIC_REFS_MAX까지). 경로·db 포인터는 줄 범위가 겹칠 때(줄 없는 포인터는 파일 전체), 단위는 같은 단위
function topicRefs(idx, r, sa, sb) {
  const out = [];
  const add = (l) => { const s = `${l.topic}:L${l.line}`; if (!out.includes(s)) out.push(s); };
  const end = r.kind === 'code' ? sb + CODE_LINK_NEAR : sb;
  for (const l of idx.topicLinks(r.path)) if (l.a == null || r.origin === 'db' || (l.a <= end && sa <= (l.b ?? l.a))) add(l);
  const u = r.unit || r.sunit;
  if (u) for (const l of idx.topicLinks(`unit:${u}`)) add(l);
  return out.slice(0, TOPIC_REFS_MAX);
}

// ---------- 정본 라우터(k2: atrium know --for) ----------
// 대상(경로 | 주제어) 여럿 → 읽을 정본 파일 목록. 색인을 쓰지 않고 .atrium/topics/**의 관할 줄과 .atrium/ARCH.md "## 주제 라우팅" 표를 그대로 읽는다(결정적).
// 경로 대상은 관할의 백틱 글로브에 맞추고(폴더면 그 아래를 가리키는 글로브도), 주제어 대상은 관할 주제어·주제 이름과 대소문자 무시 부분 일치(양쪽 방향).
// 절대 경로는 워크스페이스 뿌리 아래면 상대로, 아니면(워크트리) 그 경로가 든 git 체크아웃 뿌리 기준 상대로 바꾼다
const isPathTarget = (t) => /[\\/]/.test(t) || /\.[A-Za-z0-9]{1,8}$/.test(t) || /[*?]/.test(t);
function relTarget(root, t) {
  let s = String(t).trim().replace(/^["']|["']$/g, '');
  if (path.isAbsolute(s)) {
    const r = path.relative(root, s);
    if (r && !r.startsWith('..') && !path.isAbsolute(r)) s = r;
    else {
      let dir = s; try { if (!fs.statSync(s).isDirectory()) dir = path.dirname(s); } catch { dir = path.dirname(s); }
      const top = (gitOut(dir, ['rev-parse', '--show-toplevel']) || '').trim();
      if (top) { const r2 = path.relative(top, s); if (!r2.startsWith('..')) s = r2; }
    }
  }
  return s.replace(/\\/g, '/').replace(/^\.\//, '');
}
// 정본 파일 이름 대조용 꼴: `.atrium/topics/feature-branch-lanes.md` → `feature-branch-lanes`, `branch lanes` → `branch-lanes`
const nameKey = (s) => String(s).trim().toLowerCase().replace(/[\s_]+/g, '-');
const topicName = (f) => nameKey(path.posix.basename(f).replace(/\.(?:md|markdown)$/i, ''));
// 대상 w가 관할 주제어 v를 품는가. 짧은 영문 주제어(3자까지: `pi`, `hc`)는 낱말 경계에서만(`api-sessions`가 `pi`에 걸렸다)
const holds = (w, v) => (/^[a-z0-9]{1,3}$/.test(v) ? new RegExp(`(?:^|[^a-z0-9])${v}(?:$|[^a-z0-9])`).test(w) : w.includes(v));
export function topicTable(root) {
  const dir = path.join(root, '.atrium');
  const map = new Map();
  const get = (rel) => { let t = map.get(rel.toLowerCase()); if (!t) { t = { file: rel, title: '', topic: '', jurisdiction: [], now: '', nowLine: null, exists: false, routed: false }; map.set(rel.toLowerCase(), t); } return t; };
  const walk = (abs, rel) => {
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(path.join(abs, e.name), r);
      else if (e.isFile() && TOPIC_PATH.test(r)) {
        const x = readText(path.join(abs, e.name));
        if (!x || x.skip) continue;
        const p = parseTopic(x.text); const t = get(r);
        Object.assign(t, { exists: true, title: p.title, now: p.now, nowLine: p.nowLine }); t.jurisdiction.push(...p.jurisdiction);
      }
    }
  };
  walk(path.join(dir, 'topics'), '.atrium/topics');
  const arch = readText(path.join(dir, 'ARCH.md'));
  for (const row of arch && !arch.skip ? parseRouteTable(arch.text) : []) {
    const rel = path.posix.normalize(`.atrium/${row.file}`);
    const t = get(rel);
    t.routed = true; t.topic = t.topic || row.topic;
    for (const j of row.jurisdiction) if (!t.jurisdiction.some((x) => x.type === j.type && x.value.toLowerCase() === j.value.toLowerCase())) t.jurisdiction.push(j);
  }
  return [...map.values()];
}
export function route(o, a = {}) {
  const lang = langArg(a.lang);
  const raw = (Array.isArray(a.targets) ? a.targets : [a.targets]).map((x) => String(x ?? '').trim()).filter(Boolean);
  if (!raw.length) throw kerr('bad_request', T(lang, 'errNoFor'));
  const targets = raw.map((t) => {
    const rel = relTarget(o.root, t);
    const isPath = isPathTarget(t);
    let isDir = /[\\/]$/.test(t);
    if (isPath && !isDir) { try { isDir = fs.statSync(path.join(o.root, rel)).isDirectory(); } catch {} }
    return { raw: t, rel, isPath, isDir };
  });
  const table = topicTable(o.root);
  // 한 대상을 한 topic에 맞춘다(how: 'glob' 관할 글로브 | 'word' 주제어·제목 부분 일치 | 'tail' 끝 파일 이름으로 찾은 실제 파일의 글로브)
  const matchOne = (t, g, how) => {
    const out = [];
    if (how === 'glob' || how === 'tail') {
      const rels = how === 'glob' ? [g.rel] : g.files;
      for (const j of t.jurisdiction) if (j.type === 'glob' && rels.some((r) => globMatch(j.value, r, how === 'glob' && g.isDir))) out.push({ target: g.raw, item: `\`${j.value}\`` });
      return out;
    }
    const w = g.rel.toLowerCase();
    // k7: 주제어 안의 *는 아무 글자(관할 `session.*`이 `session.spawn`에 맞는다)
    const star = (v) => v.includes('*') && new RegExp(`^${v.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i').test(w);
    for (const j of t.jurisdiction) if (j.type === 'word' && (j.value.toLowerCase().includes(w) || holds(w, j.value.toLowerCase()) || star(j.value))) out.push({ target: g.raw, item: j.value });
    if (!out.length && w.length >= 2 && (`${t.title} ${t.topic}`.toLowerCase().includes(w) || `-${topicName(t.file)}-`.includes(`-${nameKey(w)}-`))) out.push({ target: g.raw, item: T(lang, 'routeByName') });
    return out;
  };
  const byTopic = new Map(table.map((t) => [t, []]));
  const pass = (list, how) => { for (const g of list) for (const t of table) byTopic.get(t).push(...matchOne(t, g, how)); };
  const hit = (g) => [...byTopic.values()].some((ms) => ms.some((m) => m.target === g.raw));
  pass(targets.filter((g) => g.isPath), 'glob');
  // k21(#22 M22): a.globOnly = 관할 글로브에 바로 맞는 경로만 본다(배정 때 일 머리: 주 스레드라 git·파일 목록을 읽는 끝 이름 대조와 주제어 부분 일치는 하지 않는다)
  if (a.globOnly) targets.length = 0;
  // 정본 파일 이름을 그대로 대면(`feature-notice`, `feature-notice.md`) 그 topic만 돌려준다. 그 이름의 파일이 저장소에 있으면 경로로 본다
  for (const g of targets) {
    if (hit(g) || g.isDir) continue;
    const own = table.find((t) => topicName(t.file) === nameKey(g.rel.replace(/\.(?:md|markdown)$/i, '')));
    if (own && !(g.isPath && fs.existsSync(path.join(o.root, g.rel)))) byTopic.get(own).push({ target: g.raw, item: T(lang, 'routeByName') });
  }
  pass(targets.filter((g) => !g.isPath && !hit(g)), 'word');
  // k7: 경로 꼴(점 뒤 1~8자, *, /)이라도 글로브에 하나도 안 맞으면 경로가 아닐 수 있다(`know.query`, `session.*`, `v2.4`, `Eq.7`, `13.56MHz`)
  //   → 끝 파일 이름 대조(`merger.mjs`·`hc/core.mjs` → 그 꼬리로 끝나는 실제 파일들을 관할하는 topic)와 주제어·제목 부분 일치로 넘어간다
  const missed = targets.filter((g) => g.isPath && !hit(g));
  if (missed.length && table.length) { // merge(k7+k8): 주제 정본이 없으면 파일 목록을 읽지 않는다(done 길의 꺼진 저장소는 파일을 더 읽지 않는다, p510 C8)
    let rels = null;
    for (const g of missed) {
      const w = g.rel.toLowerCase();
      if (!/[*?]/.test(w) && !g.isDir) {
        if (!rels) rels = fs.existsSync(o.root) ? listFiles(o.root).files.map((f) => f.rel) : [];
        g.files = rels.filter((r) => r.toLowerCase().endsWith('/' + w));
        if (g.files.length) pass([g], 'tail');
      }
      // merge(k7+k8): 이 저장소에 실제로 있는 파일(그대로 또는 끝 파일 이름으로 찾은 것)은 관할 밖이어도 주제어 부분 일치로 가지 않는다(짧은 주제어 `pi`가 `pick.cjs`를 잡는다.
      //   doc-check uncovered_paths가 이 unmatched를 관할 빈틈으로 쓴다)
      if (!hit(g) && !(rels && rels.includes(g.rel)) && !(g.files && g.files.length)) pass([g], 'word');
    }
  }
  const results = []; const hitTargets = new Set();
  for (const t of table) {
    const matched = byTopic.get(t);
    if (!matched.length) continue;
    for (const m of matched) hitTargets.add(m.target);
    const now = t.now ? (t.now.length > EXCERPT_MAX ? t.now.slice(0, EXCERPT_MAX - 1) + '…' : t.now) : '';
    results.push({ pointer: t.file, topic: t.title || t.topic || path.posix.basename(t.file, '.md'), matched, nTargets: new Set(matched.map((m) => m.target)).size,
      ...(now ? { now, line: t.nowLine } : {}), ...(t.exists ? {} : { missing: true }), ...(t.routed ? {} : { unrouted: true }) });
  }
  results.sort((x, y) => y.nTargets - x.nTargets || y.matched.length - x.matched.length || (x.pointer < y.pointer ? -1 : 1));
  // k18(#22 M2b): a.note(주 체크아웃이 답했다는 한 줄)는 출력 끝 줄(format의 lines)
  return { command: 'route', targets: raw, results: results.map(({ nTargets, ...x }) => x), unmatched: raw.filter((t) => !hitTargets.has(t)), topics: table.length, ...(a.note ? { lines: [String(a.note)] } : {}) };
}
const brief = (b) => ({ seconds: b.seconds, indexed: b.indexed, removed: b.removed, sources: b.sources, ...(b.partial ? { partial: true } : {}) });
// P408: 덜 지은 색인을 마저 짓는 데 걸릴 초(이번에 지은 빠르기로, 5초 아래는 5초)
function etaOf(b) {
  const { done = 0, total = 0 } = b.progress || {};
  const left = Math.max(0, total - done);
  return Math.max(5, Math.ceil(done ? (b.seconds / done) * left : b.seconds || 5));
}

// 원문 열기. a: { pointer, context, before, lang }
export function open(o, a = {}) {
  const lang = langArg(a.lang);
  const p = parsePointer(a.pointer);
  if (!p) throw kerr('bad_request', T(lang, 'errNoPointer'));
  const cut = cutoffOf(a.before, o.root, lang);
  ensureFresh(o);
  const idx = indexOf(o.indexFile);
  const ctx = Math.max(0, Math.min(50, Number(a.context) || 0));
  if (p.type === 'git') {
    const c = idx.commit(p.sha);
    if (c.length !== 1) throw kerr('not_found', c.length ? T(lang, 'errCommitAmbiguous') : T(lang, 'errCommitUnknown'));
    if (c[0].t >= cut) throw kerr('not_found', T(lang, 'errCommitAfter'));
    return { command: 'open', pointer: `git:${c[0].sha.slice(0, 12)}`, text: `${c[0].sha.slice(0, 12)} ${minuteOf(c[0].t)} ${maskLine(c[0].subject, lang)}` };
  }
  const src = idx.source(p.path);
  if (!src) throw kerr('not_found', T(lang, 'errSourceUnknown', { path: p.path }));
  if (src.born >= cut) throw kerr('not_found', T(lang, 'errSourceAfter'));
  let lines;
  if (src.origin === 'db') {
    const v = boardRowText(o.dbFile, p.table, p.row);
    if (v == null) throw kerr('not_found', T(lang, 'errRowMissing'));
    lines = (typeof v === 'string' ? v : decisionText(v, lang)).replace(/\r\n/g, '\n').split('\n');
  } else {
    const r = readText(path.join(o.root, src.path));
    if (!r || r.skip) throw kerr('not_found', T(lang, 'errFileMissing'));
    lines = r.text.split('\n');
  }
  const a0 = p.a || 1; const b0 = p.b || lines.length;
  if (a0 > lines.length) throw kerr('bad_request', T(lang, 'errRange', { lines: lines.length }));
  const from = Math.max(1, a0 - ctx); const to = Math.min(lines.length, b0 + ctx, from + OPEN_LINES_MAX - 1);
  const body = [];
  for (let n = from; n <= to; n++) body.push(`${String(n).padStart(5)}  ${maskLine(lines[n - 1], lang)}`);
  const more = Math.min(lines.length, b0 + ctx) > to ? T(lang, 'openMore', { n: Math.min(lines.length, b0 + ctx) - to }) : '';
  const sup = supersededOf(configOf(o.root).superseded, { path: src.path, a: from, b: to, unit: src.unit, heading: '', body: lines.slice(from - 1, to).join('\n') }, cut);
  return { command: 'open', pointer: p.type === 'db' ? src.path : `${src.path}:${from}-${to}`, kind: src.kind, date: dayOf(src.changed), status: statusOf(sup), text: body.join('\n') + more + (sup.length ? `\n${sup.map((s) => supersededLine(s, lang)).join('\n')}` : '') };
}

// 단위 나열. a: { unit, before, lang }
// P419: 차례는 own(단위의 것인가) 칸으로 정하고 how는 보일 글만 담는다(how 값은 lang 말, ko면 P419 전과 같다). own은 결과에서 뗀다
const KIND_ORDER = ['canon', 'doc', 'log', 'record', 'review', 'db', 'code', 'commit']; // k7: 정본(canon)을 맨 앞에 적는다(빠지면 indexOf -1로 우연히 앞이었다)
export function unit(o, a = {}) {
  const lang = langArg(a.lang);
  const u = parseUnit(a.unit);
  if (!u) throw kerr('bad_request', T(lang, 'errNoUnit'));
  const cut = cutoffOf(a.before, o.root, lang);
  ensureFresh(o);
  const idx = indexOf(o.indexFile);
  const items = []; const owned = new Set();
  for (const s of idx.ownedSources(u)) {
    if (s.born >= cut) continue;
    owned.add(s.path);
    const span = idx.chunkSpan(s.path);
    items.push({ pointer: s.origin === 'db' ? s.path : `${s.path}:${span && span.a ? span.a : 1}-${span && span.b ? span.b : 1}`, kind: s.kind, date: dayOf(s.changed), at: s.changed, unit: u, own: true, how: T(lang, 'howOwn') });
  }
  const byPath = new Map();
  for (const l of idx.unitLinks(u)) {
    if (owned.has(l.path) || l.born >= cut) continue;
    const g = byPath.get(l.path);
    if (g) g.n++; else byPath.set(l.path, { ...l, n: 1 });
  }
  const LINK_MAX = 60;
  const linked = [...byPath.values()].sort((x, y) => KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind) || x.changed - y.changed);
  for (const l of linked.slice(0, LINK_MAX)) items.push({ pointer: l.origin === 'db' ? l.path : `${l.path}:${l.a}-${l.b}`, kind: l.kind, date: dayOf(l.changed), at: l.changed, unit: u, how: l.n > 1 ? T(lang, 'howMentions', { n: l.n }) : T(lang, 'howMention') });
  const commits = idx.unitCommits(u).filter((c) => c.t < cut);
  const COMMIT_MAX = 40;
  for (const c of commits.slice(-COMMIT_MAX)) items.push({ pointer: `git:${c.sha.slice(0, 12)}`, kind: 'commit', date: dayOf(c.t), at: c.t, unit: u, how: maskLine(c.subject, lang).slice(0, 100) });
  items.sort((x, y) => (x.own ? 0 : 1) - (y.own ? 0 : 1) || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind) || x.at - y.at);
  return { command: 'unit', unit: u, before: a.before || null, results: items.map(({ at, own, ...x }) => x), more: { links: Math.max(0, linked.length - LINK_MAX), commits: Math.max(0, commits.length - COMMIT_MAX) } };
}

// ---------- 출력 ----------
function block(cmd, x, lang = 'ko') {
  if (cmd === 'open') return x.text;
  if (cmd === 'unit') return `${x.pointer}  [${x.kind} · ${x.date}] ${x.how}`;
  if (cmd === 'route') { // k2
    const flags = [...(x.missing ? [T(lang, 'routeMissing')] : []), ...(x.unrouted ? [T(lang, 'routeUnrouted')] : [])];
    const items = x.matched.map((m) => T(lang, 'routeItem', { item: m.item, target: m.target })).join(', ');
    return `${x.pointer}  § ${x.topic}${flags.length ? ` [${flags.join(' · ')}]` : ''}\n  ${T(lang, 'routeMatched', { items })}${x.now ? `\n  ${T(lang, 'routeNow', { line: x.line, text: x.now })}` : ''}`;
  }
  const meta = [x.kind, x.date, x.unit || T(lang, 'noUnit'), ...(x.flags || [])].join(' · ');
  // P371: 발췌 앞의 L<줄>은 맞은 줄의 원문 줄 번호. 같은 글(접은 복사본 자리)과 같은 파일의 다른 맞은 절은 꼬리표 한 줄씩
  const copies = x.copies && x.copies.length ? T(lang, 'copies', { list: x.copies.slice(0, 3).map((p) => p.replace(/:\d+-\d+$/, '')).join(', '), more: x.copies.length > 3 ? x.copies.length - 3 : 0 }) : '';
  const also = x.also && x.also.length ? T(lang, 'also', { list: x.also.join(', ') }) : '';
  // P388: 맞은 줄 가까이의 제약 줄(주의·상한·하지 않는다 …)은 발췌 바로 아래 "제약 L<줄>" 한 줄
  const caution = x.caution ? T(lang, 'caution', { line: x.caution.line, text: x.caution.text }) : '';
  const topics = x.topics && x.topics.length ? T(lang, 'topicRef', { list: x.topics.join(', ') }) : ''; // k2
  const folded = x.folded && x.folded.length ? T(lang, 'folded', { n: x.folded.length, list: x.folded.slice(0, 2).map((p) => p.replace(/:\d+-\d+$/, '')).join(', ') }) : ''; // k2
  return `${x.pointer}  [${meta}]${x.heading ? ` § ${x.heading}` : ''}\n  ${x.line ? `L${x.line} ` : ''}${x.excerpt}${caution}${copies}${also}${topics}${(x.notes || []).map((n) => `\n  ${n}`).join('')}${folded}`;
}
// 결과 → { out(그대로 찍을 글), pointers: [{ pointer, chars }], total }. 첫 줄의 글자 수는 마지막 줄바꿈까지 센 out 전체의 글자 수다
// P419: lang(en|ko, 주지 않으면 ko)은 글의 말. JSON은 결과 값 그대로(how·flags는 결과를 만들 때의 lang 말)
export function format(res, json = false, lang = 'ko') {
  const cmd = res.command;
  const items = cmd === 'open' ? [res] : res.results || [];
  const blocks = items.map((x) => block(cmd, x, lang));
  const sizes = json ? items.map((x) => JSON.stringify(x).length) : blocks.map((b) => b.length + 1);
  let n = 0; let out = '';
  for (let i = 0; i < 4; i++) {
    if (json) out = JSON.stringify({ total_chars: n, ...res }) + '\n';
    else {
      const head = cmd === 'search' ? T(lang, 'headSearch', { n, mode: res.mode, count: items.length, before: res.before, built: !!res.built, secs: res.built && res.built.seconds })
        : cmd === 'unit' ? T(lang, 'headUnit', { n, unit: res.unit, count: items.length, more: !!(res.more && (res.more.links || res.more.commits)), links: res.more && res.more.links, commits: res.more && res.more.commits })
        : cmd === 'open' ? T(lang, 'headOpen', { n, pointer: res.pointer, kind: res.kind, date: res.date })
        : cmd === 'route' ? T(lang, 'headRoute', { n, count: items.length, targets: res.targets.length }) // k2
        : T(lang, 'headOther', { n, cmd });
      // P408: 결과가 없으면 색인에 든 원천 수를 함께 보인다(0곳이면 무엇을 넣는지)
      const none = res.sources === 0 ? T(lang, 'noneEmpty') : T(lang, 'none', { sources: res.sources ?? '?' });
      const tail = cmd === 'search' && items.length ? T(lang, 'tail') : cmd === 'search' ? none
        : cmd === 'route' ? [...(res.unmatched.length ? [T(lang, 'routeUnmatched', { list: res.unmatched.join(', '), topics: res.topics })] : []), T(lang, items.length ? 'routeTail' : 'routeTailNone')].join('\n') : null; // k2
      // P408: 처음 짓기가 상한에 닿았으면 둘째 줄에 진행과 다시 물을 때
      const building = cmd === 'search' && res.building ? T(lang, 'building', { done: res.building.done, total: res.building.total, eta: res.building.eta }) : null;
      const self = cmd === 'search' && res.self && res.self.hidden ? T(lang, 'self', { unit: res.self.unit, hidden: res.self.hidden }) : null; // P371
      out = [head, ...(building ? [building] : []), ...blocks, ...(self ? [self] : []), ...(tail ? [tail] : []), ...(res.lines || [])].join('\n') + '\n';
    }
    if (out.length === n) break;
    n = out.length;
  }
  return { out, pointers: items.map((x, i) => ({ pointer: x.pointer, chars: sizes[i] })), total: out.length };
}

// worker 진입: op → 결과(format까지)
// P408: args.deadlineAt(찾기의 처음 짓기 상한, 밀리초 시각), args.sliceMs(refresh 한 번에 지을 시간: 미리 짓기가 나눠 짓는다)
// P419: args.lang(en|ko, 주지 않으면 ko)은 오류·결과·출력 글의 말
export function runOp(op, args = {}) {
  const lang = langArg(args.lang);
  const o = { ...args.ctx, ...(args.deadlineAt ? { deadlineAt: args.deadlineAt } : {}) };
  if (op === 'prebuild') return isBuilt(o) ? { built: true } : refresh({ ...o, deadlineAt: Date.now() + (Number(args.sliceMs) || 2000) });
  if (op === 'build') { const r = refresh({ ...o, full: !!args.full, deadlineAt: null }); return { command: 'build', stats: r, ...format({ command: 'build', lines: [JSON.stringify(r)] }, false, lang), ...(args.json ? { out: JSON.stringify({ command: 'build', stats: r }) + '\n' } : {}) }; }
  if (op === 'refresh') return refresh(o);
  const res = op === 'search' ? search(o, args) : op === 'open' ? open(o, args) : op === 'unit' ? unit(o, args) : op === 'route' ? route(o, args) : null; // k2: route
  if (!res) throw kerr('bad_request', T(lang, 'errOp', { op }));
  // k19(#22 M4): know.json이 깨지면 대체·걷어냄 선언이 모두 꺼진다. 조용히 넘어가지 않게 출력 끝에 한 줄
  const bad = configOf(o.root).bad;
  if (bad) res.lines = [...(res.lines || []), T(lang, 'knowJsonBad', { err: bad })];
  return { ...format(res, !!args.json, lang), result: res };
}
