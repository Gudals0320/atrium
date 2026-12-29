// 시킨 일: 사람이 그 세션에 마지막으로 직접 시킨 말(에이전트 글·판 알림은 아니다). "내 대화" 화면의 칸이 보인다. ★ 세션만 센다(session-channel.mjs).
// 셋 가운데 가장 나중 것: 보낸 글(Thread 줄과 그 세션 몫의 고친 글, 취소·실패는 뺌), 띄우며 준 첫 요청(deliveries origin human), 터미널에 직접 친 글(rt.typed)
// 짧은 동의("네", "진행해", "ok")와 인자 없는 명령(/compact)은 건너뛰고 그 앞의 말을 보인다. 모두 그런 말뿐이면 가장 나중 것
// 값은 세션 객체(_told)에 두고 전달이 바뀌거나 글을 보내면 지운다(forgetTold). summary가 자주 부르므로 매번 DB를 읽지 않는다
import { clip, promptTask, unwrapPasted } from './text.mjs';
import { humanPrompt } from './decisions.mjs';

export const TOLD_MAX = 300;
const LOOK = 12; // 이만큼의 최근 글에서 고른다

// 동의만 한 말인가. 낱말 전체가 아래 목록일 때만(더 붙은 말이 있으면 시킨 일로 본다). 한글 고정 글 장부(check:hangul)에 늘지 않게 \u로 적는다:
// 네 넵 넹 예 응 어 그래(요) 좋아(요) 좋습니다 좋네 맞아(요) 맞습니다 알겠어(요) 알겠습니다 알았어 오케이 ㅇㅇ ㅇㅋ ㄱㄱ 고(고) 굿 확인 승인 · 진행/계속/그대로/그렇게/이대로 + 해·해줘·하자·하세요 · 해 해줘 해주세요 하자 부탁해(요) 부탁합니다 고마워(요) 감사합니다
const AGREE = new Set(('\uB124 \uB135 \uB139 \uC608 \uC751 \uC5B4 \uADF8\uB798 \uADF8\uB798\uC694 \uC88B\uC544 \uC88B\uC544\uC694 \uC88B\uC2B5\uB2C8\uB2E4 \uC88B\uB124 \uB9DE\uC544 \uB9DE\uC544\uC694 \uB9DE\uC2B5\uB2C8\uB2E4 \uC54C\uACA0\uC5B4 \uC54C\uACA0\uC5B4\uC694 \uC54C\uACA0\uC2B5\uB2C8\uB2E4 \uC54C\uC558\uC5B4 \uC624\uCF00\uC774 \u3147\u3147 \u3147\u314B \u3131\u3131 \uACE0 \uACE0\uACE0 \uAD7F \uD655\uC778 \uC2B9\uC778 \uC9C4\uD589 \uC9C4\uD589\uD574 \uC9C4\uD589\uD574\uC918 \uC9C4\uD589\uD574\uB77C \uC9C4\uD589\uD558\uC790 \uC9C4\uD589\uD558\uC138\uC694 \uC9C4\uD589\uD574\uC8FC\uC138\uC694 \uC9C4\uD589\uC2DC\uCF1C \uACC4\uC18D \uACC4\uC18D\uD574 \uACC4\uC18D\uD574\uC918 \uACC4\uC18D\uD558\uC138\uC694 \uACC4\uC18D\uD574\uC8FC\uC138\uC694 \uACC4\uC18D\uC9C4\uD589 \uACC4\uC18D\uC9C4\uD589\uD574 \uACC4\uC18D\uC9C4\uD589\uD574\uC918 \uADF8\uB300\uB85C \uADF8\uB300\uB85C\uD574 \uADF8\uB300\uB85C\uD574\uC918 \uADF8\uB300\uB85C\uC9C4\uD589 \uADF8\uB300\uB85C\uC9C4\uD589\uD574 \uADF8\uB300\uB85C\uC9C4\uD589\uD574\uC918 \uADF8\uB807\uAC8C\uD574 \uADF8\uB807\uAC8C\uD574\uC918 \uADF8\uB807\uAC8C\uD558\uC790 \uADF8\uB807\uAC8C\uC9C4\uD589\uD574 \uADF8\uB807\uAC8C\uC9C4\uD589\uD574\uC918 \uC774\uB300\uB85C\uC9C4\uD589\uD574 \uC774\uB300\uB85C\uC9C4\uD589\uD574\uC918 \uD574 \uD574\uC918 \uD574\uC8FC\uC138\uC694 \uD558\uC790 \uBD80\uD0C1\uD574 \uBD80\uD0C1\uD574\uC694 \uBD80\uD0C1\uD569\uB2C8\uB2E4 \uACE0\uB9C8\uC6CC \uACE0\uB9C8\uC6CC\uC694 \uAC10\uC0AC\uD569\uB2C8\uB2E4 '
  + 'ok okay k yes y yep yeah sure go goahead proceed continue goon doit dothat right correct good great nice fine perfect thanks thankyou approved approve lgtm').split(' '));
// 그럼 자 이제 바로
const SOFT = new Set(['please', '\uADF8\uB7FC', '\uC790', '\uC774\uC81C', '\uBC14\uB85C']);
export function bareAgree(text) {
  const t = String(text ?? '').trim();
  if (!t) return true;
  if (/^\/[\w:.-]+$/.test(t)) return true; // 인자 없는 명령
  if (t.length > 30) return false;
  const parts = t.toLowerCase().split(/[.,!~…\n;]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return !/[?？]/.test(t); // "!!" 같은 부호뿐인 글
  if (/[?？\d]/.test(t)) return false; // 물음과 번호 답은 뜻이 있는 말로 둔다
  return parts.every((p) => { const w = p.split(/\s+/).filter((x) => !SOFT.has(x)); return !w.length || AGREE.has(w.join('')) || w.every((x) => AGREE.has(x)); });
}

const lineOf = (text) => clip(promptTask(String(text ?? '')).replace(/\s+/g, ' ').trim(), TOLD_MAX);
// 후보들 [{ text, at }] → { text, at } | null
export function pickTold(list) {
  const xs = (list || []).filter((x) => x && x.text && String(x.text).trim()).sort((a, b) => b.at - a.at);
  const hit = xs.find((x) => !bareAgree(x.text)) || xs[0];
  return hit ? { text: lineOf(hit.text), at: hit.at } : null;
}
export function toldOf(b, s) {
  if (s._told !== undefined) return s._told;
  let rows = [];
  try { rows = b.store.humanTexts(s.sessionId, LOOK); } catch (e) { if (b.log) b.log('told read error', e && e.stack); }
  const typed = s.rt && s.rt.typed ? [s.rt.typed] : [];
  return (s._told = pickTold([...rows.filter((r) => r.thread || humanPrompt(r.text)), ...typed]));
}
export const forgetTold = (s) => { if (s) s._told = undefined; };
// 터미널에 직접 친 글. 동의뿐이면 앞의 말을 지우지 않는다(하나만 둔다)
export function noteTyped(s, prompt, now = Date.now()) {
  const text = unwrapPasted(String(prompt ?? '')).trim();
  if (!text || bareAgree(text)) return false;
  s.rt.typed = { text: clip(text, TOLD_MAX), at: now }; forgetTold(s);
  return true;
}
// 지금 하는 일: 이번 턴에 마지막으로 부른 도구와 그 대상(글은 창이 lib/read-view.js callNow로 만든다). 판이 도구 hook을 모르는 종류는 null
const DOING = ['task_id', 'bash_id', 'file_path', 'notebook_path', 'description', 'command', 'code', 'pattern', 'query', 'url'];
export function doingOf(rt) {
  const p = rt && rt.lastPre, tn = rt && rt.turn;
  if (!p || !p.at || !p.tool || !tn || !tn.startedAt || p.at < tn.startedAt || (tn.endedAt && tn.endedAt >= tn.startedAt)) return null;
  const input = {};
  for (const k of DOING) if (p.input && typeof p.input[k] === 'string') input[k] = clip(p.input[k], 160);
  return { tool: p.tool, input };
}
