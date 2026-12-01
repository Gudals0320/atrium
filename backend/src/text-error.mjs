// P422 판 API 오류 글을 사전에서 짓는다. 오류를 던지는 자리는 판 언어를 모르므로 message는 한국어(옮기기 전 글 그대로)로 두고
// 글 열쇠(textKey '영역.열쇠')와 값(textVars)을 오류에 단다. 판 API(api.mjs → board-msg.mjs)가 보낼 때 판 언어 글로 다시 짓는다.
// 창 열쇠(key, vars: msg.mjs keyed)는 따로 줄 수 있다(창은 그 열쇠로 자기 사전을 쓴다).
// 이 모듈은 창 사전을 읽지 않는다(atrium-child 묶음 등 판 밖에서도 불러도 되게).
import { makeT } from './texts/index.mjs';
import { TEXTS as CANVAS } from './texts/canvas.mjs';
import { TEXTS as LAUNCHERS } from './texts/launchers.mjs';
import { TEXTS as SETTINGS } from './texts/settings.mjs';
import { TEXTS as ITEMS } from './texts/items.mjs'; // P423: 메모·칸반·출력 저장
import { TEXTS as BOARD } from './texts/board-cli.mjs'; // P423: 판이 atrium 명령에 돌려주는 글(하위 워크트리·이름 규칙 오류)

const AREAS = { canvas: makeT(CANVAS, 'canvas'), launchers: makeT(LAUNCHERS, 'launchers'), settings: makeT(SETTINGS, 'settings'), items: makeT(ITEMS, 'items'), board: makeT(BOARD, 'board-cli') };
// 글 하나: ref는 '영역.열쇠'
export function textOf(lang, ref, vars = {}) {
  const i = String(ref).indexOf('.');
  const area = AREAS[String(ref).slice(0, i)];
  if (!area) throw new Error(`text-error: unknown area ${ref}`);
  return area(lang, String(ref).slice(i + 1), vars);
}
export const hasText = (ref) => { try { textOf('en', ref, new Proxy({}, { get: () => 'x' })); return true; } catch { return false; } };
// 오류: code, 글 열쇠와 값, (있으면) 창 열쇠와 값
export function textError(code, ref, vars = {}, key = null, keyVars = vars) {
  const e = Object.assign(new Error(textOf('ko', ref, vars)), { code, textKey: ref, textVars: vars });
  if (key) { e.key = key; e.vars = keyVars; }
  return e;
}
