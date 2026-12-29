// 시킨 일: 사람이 그 세션에 마지막으로 직접 시킨 말(에이전트 글·판 알림은 아니다). "내 대화" 화면의 칸이 보인다. ★ 세션만 센다(session-channel.mjs).
// 셋 가운데 가장 나중 것: 보낸 글(Thread 줄과 그 세션 몫의 고친 글, 취소·실패는 뺌), 띄우며 준 첫 요청(deliveries origin human), 터미널에 직접 친 글(rt.typed)
// 짧은 동의("네", "진행해", "ok")와 인자 없는 명령(/compact)은 건너뛰고 그 앞의 말을 보인다. 모두 그런 말뿐이면 가장 나중 것
// 값은 세션 객체(_told)에 두고 전달이 바뀌거나 글을 보내면 지운다(forgetTold). summary가 자주 부르므로 매번 DB를 읽지 않는다
import { clip, promptTask, unwrapPasted } from './text.mjs';
import { humanPrompt } from './decisions.mjs';

export const TOLD_MAX = 300;
const LOOK = 12; // 이만큼의 최근 글에서 고른다

// 동의만 한 말인가. 낱말 전체가 아래 목록일 때만(더 붙은 말이 있으면 시킨 일로 본다)
const AGREE = new Set(('네 넵 넹 예 응 어 그래 그래요 좋아 좋아요 좋습니다 좋네 맞아 맞아요 맞습니다 알겠어 알겠어요 알겠습니다 알았어 오케이 ㅇㅇ ㅇㅋ ㄱㄱ 고 고고 굿 확인 승인 진행 진행해 진행해줘 진행해라 진행하자 진행하세요 진행해주세요 진행시켜 계속 계속해 계속해줘 계속하세요 계속해주세요 계속진행 계속진행해 계속진행해줘 그대로 그대로해 그대로해줘 그대로진행 그대로진행해 그대로진행해줘 그렇게해 그렇게해줘 그렇게하자 그렇게진행해 그렇게진행해줘 이대로진행해 이대로진행해줘 해 해줘 해주세요 하자 부탁해 부탁해요 부탁합니다 고마워 고마워요 감사합니다 '
  + 'ok okay k yes y yep yeah sure go goahead proceed continue goon doit dothat right correct good great nice fine perfect thanks thankyou approved approve lgtm').split(' '));
const SOFT = new Set(['please', '그럼', '자', '이제', '바로']);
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
