// P507 시험용: 고치기 전(dev 5d456c4f) backend/src/lane-drive.mjs의 progressSig·wakeText만 그대로 옮겼다(다른 모듈을 끌어들이지 않게 상수 둘을 같은 값으로 둔다).
import crypto from 'node:crypto';
const WAKE_HEAD = '[Atrium 보드]';
const LANE_GUIDE_CMD = "atrium guide lane";
export function progressSig(r, work = {}) {
  const doc = (r && r.doc) || { milestones: [] };
  const v = [r ? r.status : null, (doc.milestones || []).map((m) => [m.code, m.state, (m.items || []).map((it) => { const w = work[it.id]; return [it.id, !!it.done, w ? w.state : null, w && w.units ? w.units.length : 0]; })])];
  // P503: 기준 상태도 진행이다(기준이 통과하면 진행). 기준이 하나도 없는 레인은 서명 값이 고치기 전과 같다(판을 올린 뒤 가짜 진행이 없게)
  if ((doc.milestones || []).some((m) => m.criteria && m.criteria.length)) v.push(doc.milestones.map((m) => [m.code, (m.criteria || []).map((c) => [c.id, c.state])]));
  return crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
}
export function wakeText(lanes, o = {}) {
  const L = [];
  const progress = lanes.filter((l) => l.why === 'progress'), nudge = lanes.filter((l) => l.why === 'nudge');
  const tail = (l) => ' · 열린 항목 ' + l.open + (l.focus ? ' · focus ' + l.focus.code + ' ' + l.focus.done + '/' + l.focus.total : '');
  const lane = (l) => '레인 #' + l.no + ' ' + l.name;
  if (progress.length) {
    L.push(WAKE_HEAD + ' 네가 쉬는 동안 레인이 바뀌었다' + (progress.length > 1 ? '(레인 ' + progress.length + '개)' : '') + '.');
    for (const l of progress) L.push('- ' + lane(l) + ': ' + l.bits.join(', ') + tail(l));
  }
  if (nudge.length) {
    L.push((progress.length ? '' : WAKE_HEAD + ' ') + '진행 없이 쉬는 레인이 있다(이 재촉은 서명마다 한 번이고, 그대로면 보드가 사람에게 알린다).');
    for (const l of nudge) L.push('- ' + lane(l) + ': ' + (l.focusDone ? 'focus ' + l.focus.code + ' 항목이 모두 체크됐는데 닫히지 않았다' : '남은 항목 ' + l.items.slice(0, 6).join(', ') + (l.items.length > 6 ? ' 외 ' + (l.items.length - 6) + '개' : '')) + tail(l));
  }
  const pl = lanes.some((l) => l.pick) ? ' --plan <번호>' : '';
  const n = Number(o.unanswered) || 0;
  if (n > 0) L.push('사람에게 물은 것 ' + n + '개는 아직 답이 없다(그 답이 필요한 일은 기다린다).'); // P504
  L.push('할 수 있는 것: 이어 맡기기 `atrium child|prompt … --item <ID>' + pl + '`, 확인한 항목 `atrium plan check <ID>' + pl + '`. 그 밖(기준 통과·바꾸기·닫기·할 것이 없을 때)은 `' + LANE_GUIDE_CMD + '`.'); // P504: 가장 흔한 둘만
  return L.join('\n');
}
