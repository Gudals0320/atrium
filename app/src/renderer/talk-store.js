// "내 대화"가 창에 쥐는 것: 쓰던 글(localStorage, 다시 읽어도 남는다), 읽던 자리·보던 칸·터미널로 연 칸(창을 닫으면 사라진다). PC(MyTalks.jsx)와 휴대폰(MobileTalks.jsx)이 같이 쓴다
import { useSyncExternalStore } from 'react';
import { DRAFTS_KEY, readDrafts, putDraft } from './lib/my-talks.js';
import { FOLD_KEY, readFolds, putFold } from './lib/ask-box.js';

const store = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const read = () => { try { return readDrafts(store() && store().getItem(DRAFTS_KEY)); } catch { return {}; } };
let drafts = read();
const dirty = new Set();
let timer = null, ver = 0;
const subs = new Set();
const tell = () => { ver++; for (const f of [...subs]) f(); };
// 다른 창이 그 사이 쓴 글을 덮지 않게 바뀐 세션 것만 다시 읽어 고친다
export function flushDrafts() {
  clearTimeout(timer); timer = null;
  if (!dirty.size) return;
  let all = read();
  for (const id of dirty) all = putDraft(all, id, drafts[id] ? drafts[id].text : '');
  dirty.clear();
  try { store().setItem(DRAFTS_KEY, JSON.stringify(all)); } catch { /* 저장하지 못해도 이 창에서는 남는다 */ }
}
if (typeof window !== 'undefined') { window.addEventListener('pagehide', flushDrafts); document.addEventListener('visibilitychange', () => { if (document.hidden) flushDrafts(); }); }
export const draftOf = (id) => (drafts[id] ? drafts[id].text : '');
export function saveDraft(id, text) {
  const had = !!drafts[id];
  if (draftOf(id) === text) return;
  drafts = putDraft(drafts, id, text, Date.now(), Infinity); dirty.add(id); // 창에서는 온전히 쥐고, 저장할 때만 길이를 자른다
  if (!timer) timer = setTimeout(flushDrafts, 300);
  if (had !== !!drafts[id]) tell(); // 연필 표시는 있고 없음만 본다
}

// 접은 질문(TalkAsk.jsx). 이 기기에 남는다. 질문에 직접 쓰던 답은 위의 쓰던 글에 질문의 열쇠로 둔다(세션의 쓰던 글과 섞이지 않는다)
const readFold = () => { try { return readFolds(store() && store().getItem(FOLD_KEY)); } catch { return {}; } };
let folds = readFold();
export function setFold(key, on) { folds = putFold(store() ? readFold() : folds, key, on); /* 저장된 것이 먼저: 다른 창에서 펼친 질문을 되살리지 않는다 */ try { store().setItem(FOLD_KEY, JSON.stringify(folds)); } catch { /* 저장하지 못해도 이 창에서는 남는다 */ } tell(); }
export const useFold = (key) => useSyncExternalStore(sub, () => !!folds[key]);

// 읽던 자리(ReadView.jsx place), 칸마다 고른 화면('ask': 터미널, 질문이 끝나면 되돌린다. 'keep': 터미널, 사람이 되돌릴 때까지. 'read': 위 스위치가 터미널이어도 읽기)
const places = new Map(), terms = new Map(), keepers = new Map();
export function placeOf(id) { let k = keepers.get(id); if (!k) { k = { get: () => (places.has(id) ? { ...places.get(id) } : null), set: (v) => { if (v) places.set(id, v); else places.delete(id); } }; keepers.set(id, k); } return k; }
export const talk = { at: 0, focus: null, picking: false, guests: new Map() }; // guests: PC의 손님 칸(lib/talk-guests.js)
export function setTalkTerm(id, how) { if ((terms.get(id) || null) === (how || null)) return; if (how) terms.set(id, how); else terms.delete(id); tell(); }
// 위 오른쪽 "읽기 | 터미널"(PC). 캔버스의 것과 따로 기억하고, 처음은 읽기다. 바꾸면 칸마다 고른 것도 지운다. 휴대폰은 보지 않는다
const FACE_KEY = 'mt.talkFace';
let face = (() => { try { return store().getItem(FACE_KEY) === 'term' ? 'term' : 'read'; } catch { return 'read'; } })();
export function setTalkFace(v) { face = v === 'term' ? 'term' : 'read'; terms.clear(); try { store().setItem(FACE_KEY, face); } catch { /* 저장하지 못해도 이 창에서는 남는다 */ } tell(); }
export const useTalkFace = () => useSyncExternalStore(sub, () => face);
// 이 칸을 터미널로 보이나 → null(읽기) | 'ask' | 'keep' | 'all'(위 스위치)
const paneTerm = (id) => { const v = terms.get(id); return v === 'read' ? null : v || (face === 'term' ? 'all' : null); };
export const usePaneTerm = (id) => useSyncExternalStore(sub, () => paneTerm(id));
// 읽기로 되돌린다("터미널에서 답하기" 뒤와 되돌리기 단추). 위 스위치가 터미널이어도 이 칸은 읽기다
export const readPane = (id) => setTalkTerm(id, face === 'term' ? 'read' : null);
export const flipPane = (id) => setTalkTerm(id, paneTerm(id) ? (face === 'term' ? 'read' : null) : face === 'term' ? null : 'keep');
export function setPicking(v) { if (talk.picking === !!v) return; talk.picking = !!v; tell(); }
const sub = (f) => { subs.add(f); return () => subs.delete(f); };
export const useTalkVer = () => useSyncExternalStore(sub, () => ver);
export const useTalkTerm = (id) => useSyncExternalStore(sub, () => terms.get(id) || null);
export const usePicking = () => useSyncExternalStore(sub, () => talk.picking);
// 지금 화면에 있는 입력칸: 올리기·보내기가 끝났을 때 그 칸이 사라졌거나 새로 떴을 수 있다. { add(글), sent(보낸 글) }
const inputs = new Map();
export const inputOf = (id) => inputs.get(id) || null;
export function holdInput(id, v) { inputs.set(id, v); return () => { if (inputs.get(id) === v) inputs.delete(id); }; }
export const hasDraft = (id) => !!drafts[id];
