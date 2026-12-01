// P412: 세션의 "제 워크트리"(rt.home). 워크트리에서 일하던 세션은 잠재웠다 깨우거나 판이 다시 뜬 뒤 이어 가도 그 워크트리에서 잇는다.
// 왜: claude -w 하위는 띄운 폴더(s.cwd)가 주 체크아웃이고, 잠재우는 /exit("Keep worktree") 뒤 hook·git 기록(rt.cwd, s.git.cwd)도 주 체크아웃으로 바뀐다.
//   그래서 깨우기·J1 복구·다시 열기가 주 체크아웃에 패널을 만들어 claude --resume으로 이어 갔고(Claude Code는 다른 프로젝트 폴더의 대화를 찾아 지금 폴더로 옮겨 잇는다),
//   그 뒤의 done ok는 워크트리가 아니라서 merger 대신 부모에게 조용히 갔다(재현: experiments/p412). 워크트리 폴더에서 바로 --resume하면 신뢰 질문 없이 잇는다(주 체크아웃이 신뢰됨).
// 기록: 띄운(이어 간) 뒤 첫 hook의 cwd가 git 링크 워크트리이고 띄운 폴더가 그 안이 아닐 때(claude -w, 빠른 워크트리 세션, --peer 워크트리, SDK --worktree).
//   SessionStart는 판의 http hook을 부르지 않아 첫 hook(보통 UserPromptSubmit)으로 본다. 띄운 뒤 cd로 남의 워크트리에 들어간 세션은 첫 hook이 아니라 기록되지 않는다. 띄운 폴더 자체가 워크트리인 세션(다른 하네스의 --worktree)은 s.cwd가 이미 그 폴더다.
// 워크트리가 지워졌으면: 판이 저절로 깨울 때는 이어 가지 않고(깨우기 실패, 보낼 글 취소) 부모에게 알린다. 사람이 깨우기·다시 열기·되살리기를 누르면
//   주 체크아웃에서 이어 가되 세션의 첫 글로 분명히 알린다(합쳐진 뒤 닫힌 워커를 다시 열어 읽는 길은 남긴다).
import fs from 'node:fs';
import path from 'node:path';
import { BOARD_PREFIX } from './text.mjs';
import { langFor } from './notice-lang.mjs'; // P420: 받는 세션의 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';

const t = makeT(TEXTS, 'notices');

export const HOME_EARLY_MS = 120000; // 옛 세션 채우기: 띄운 뒤 이 안의 첫 워크트리 git 이벤트를 제 워크트리로 본다
const slash = (p) => (p ? path.resolve(String(p)).split(path.sep).join('/') : p);
const key = (p) => slash(p).toLowerCase().replace(/\/+$/, '');
export const samePath = (a, b) => !!a && !!b && key(a) === key(b);
export const inside = (p, root) => !!p && !!root && (key(p) === key(root) || key(p).startsWith(key(root) + '/'));

// gitProbe 결과(띄운 뒤 첫 hook의 cwd) → 기록할 제 워크트리 | null
export function homeFrom(s, g) {
  if (!s || !g || !g.isRepo || !g.isWorktree || !g.root) return null;
  if (s.cwd && inside(s.cwd, g.root)) return null; // 띄운 폴더가 그 워크트리다(이어 가기는 이미 그 폴더)
  return { path: slash(g.root), branch: g.branch || null, commonDir: g.commonDir || null };
}
// 옛 세션 채우기: 세션의 git 이벤트(오래된 순) → 띄운 뒤 HOME_EARLY_MS 안의 첫 워크트리 | null
export function homeFromEvents(s, events) {
  const t0 = (s && s.createdAt) || 0;
  for (const e of events || []) {
    if (e.kind !== 'git' || !e.data || !e.data.isWorktree || !e.data.root) continue;
    if (t0 && e.t - t0 > HOME_EARLY_MS) return null;
    return homeFrom(s, { isRepo: true, isWorktree: true, root: e.data.root, branch: e.data.branch, commonDir: e.data.commonDir });
  }
  return null;
}
// 이어 갈 폴더 → { cwd, home, gone }. home이 없거나 띄운 폴더가 그 안이면 띄운 폴더. 워크트리가 지워졌으면 gone(cwd는 띄운 폴더)
export function resumeCwdOf(s, { exists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } } } = {}) {
  const h = s && s.rt && s.rt.home;
  if (!h || !h.path || (s.cwd && inside(s.cwd, h.path))) return { cwd: s ? s.cwd : null, home: null, gone: false };
  if (exists(h.path)) return { cwd: h.path, home: h, gone: false };
  return { cwd: s.cwd, home: h, gone: true };
}
// 사람이 고른 깨우기(노드 누르기 'hand', 사람이 되살리기 'revive:user'). 그 밖(전달·예약·atrium·리포 함께 깨우기·J1 복구)은 저절로
export const humanWake = (why) => why === 'hand' || why === 'revive:user';

// 워크트리가 지워진 세션의 부모에게 한 번 알린다(같은 세션을 여러 번 깨워도 한 번). 부모가 없거나 닫혔으면 이벤트만 → 보냈는가
// P420: text는 글 또는 (lang) → 글(부모의 언어로 짓는다). 부르는 쪽이 goneParentText({ …, lang })을 함수로 넘기면 부모 언어를 따른다
export function tellParent(b, s, text) {
  const h = s.rt && s.rt.home;
  if (h && h.goneTold) return false;
  if (h) { h.goneTold = Date.now(); try { b.store.saveRuntime(s.sessionId, s.rt); } catch {} }
  const p = s.parentSessionId && b.sessions ? b.sessions.get(s.parentSessionId) : null;
  const body = typeof text === 'function' ? (p ? text(langFor(b, p)) : null) : text;
  const d = p && !p.closedAt && b.queue && typeof b.queue.enqueue === 'function' ? b.queue.enqueue(p.sessionId, body) : null;
  try { b.store.addEvent(s.sessionId, 'worktree_gone_told', { parent: p ? p.name : null, deliveryId: d ? d.deliveryId : null, path: h ? h.path : null, branch: h ? h.branch : null }); } catch {}
  return !!d;
}
// 사람이 주 체크아웃에서 이어 가게 한 세션에 첫 글을 넣는다(전달 대기열, 이벤트)
export function tellSession(b, s, home, main, why) {
  const d = b.queue && typeof b.queue.enqueue === 'function' ? b.queue.enqueue(s.sessionId, goneSessionText({ home, main, lang: langFor(b, s) })) : null;
  try { b.store.addEvent(s.sessionId, 'resumed_main_checkout', { why, path: home.path, branch: home.branch || null, main: slash(main), deliveryId: d ? d.deliveryId : null }); } catch {}
  if (b.log) b.log(`resumed ${s.name} in main checkout ${slash(main)}: worktree ${home.path} gone (${why})`);
  return d;
}
// 판 글(부모·세션). 브랜치와 두 경로를 함께 적는다. P420 lang: 받는 세션의 언어(주지 않으면 ko)
export function goneParentText({ name, home, main, why, lang = 'ko' }) {
  return `${BOARD_PREFIX} ${t(lang, 'wt.goneParent', { name, path: home.path, branch: home.branch || null, main: slash(main), why })}`;
}
export function goneSessionText({ home, main, lang = 'ko' }) {
  return `${BOARD_PREFIX} ${t(lang, 'wt.goneSession', { path: home.path, branch: home.branch || null, main: slash(main) })}`;
}
