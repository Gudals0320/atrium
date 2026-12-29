// Claude Code 대화 기록에서 되돌려 버려진 갈래 찾기(읽기 화면만 쓴다: read-view.mjs ReadReader).
// 기록은 뒤에 덧붙기만 한다. 사람이 앞 메시지로 되돌아가 새 글을 보내면(또는 보낸 직후 Esc로 거두면) 옛 줄은 남고, 새 줄이 옛 글과 같은 부모(parentUuid)에 붙는다.
// - 규칙: 줄 X의 부모가 앞선 사용자 글 D의 부모와 같으면 D부터 X 앞까지는 지금 대화에 없다. X는 사용자 글이거나, 되돌린 뒤 글보다 먼저 적히는 줄(system: 압축 경계·자리 비움 요약, isMeta)이다
// - 도구 결과·답·attachment는 X로 보지 않는다: 나란히 부른 도구의 결과들은 되돌리지 않아도 갈라져 붙는다
// - 압축 경계는 parentUuid가 비고 logicalParentUuid에 앞 줄이 있다(없는 줄을 가리킬 때도 있다). 부모를 모르면 아무것도 빼지 않는다
//   그래서 logicalParentUuid만 있는 줄은 앞을 더 읽게 하지 않는다(wait)
// - 하위 에이전트 줄(isSidechain)과 uuid 없는 줄은 보지 않는다. 되돌리기만 하고 새 글을 아직 안 보냈으면 기록에 표시가 없다
// - 기록은 꼬리부터 읽으므로 X의 부모가 아직 읽은 곳 앞이면 버린 자리를 모른다: settled()가 거짓인 동안 더 읽는다. 부모 바로 뒤가 D라 부모까지 읽으면 안다
import { isSyntheticUserText } from './transcript.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const INTERRUPTED = /^\s*\[Request interrupted/;
// 기록 줄 → { s: 자리, u, p, pr: 되돌아갈 수 있는 사용자 글, x: 갈래를 여는 줄, wait: 부모가 나올 때까지 앞을 읽는다, pic: 글 아닌 것(그림)이 든 글, cut: 압축 경계, as: 답 } | null
export function lineNode(o, s) {
  if (!isObj(o) || typeof o.uuid !== 'string' || o.isSidechain) return null;
  const n = { s, u: o.uuid, p: o.parentUuid || o.logicalParentUuid || null, pr: false, x: false, wait: !!o.parentUuid };
  if (o.type === 'assistant') n.as = true;
  else if (o.type === 'system') { n.x = true; if (o.subtype === 'compact_boundary') n.cut = true; }
  else if (o.type === 'user' && isObj(o.message)) {
    if (o.isMeta) n.x = true;
    else {
      const c = o.message.content;
      const text = typeof c === 'string' ? c : Array.isArray(c) && !c.some((b) => isObj(b) && b.type === 'tool_result') ? c.map((b) => (isObj(b) && typeof b.text === 'string' ? b.text : '')).join('') : null;
      if (text != null && !(isSyntheticUserText(text) && INTERRUPTED.test(text))) n.pr = n.x = true;
      if (Array.isArray(c) && c.some((b) => isObj(b) && b.type !== 'text' && b.type !== 'tool_result')) n.pic = true;
    }
  }
  return n;
}

export class Branches {
  constructor() { this.reset(); }
  reset() { this.nodes = []; this.clear(); }
  clear() { this.pos = new Set(); this.kids = new Map(); this.open = []; this.gone = []; } // kids: 부모 → 산 첫 사용자 글, gone: [[처음, 끝)]
  // 앞에서부터 차례로 하나씩
  step(n) {
    if (this.pos.has(n.u)) return; // 같은 줄이 다시 적힌 것
    this.pos.add(n.u);
    if (!n.p) return;
    if (n.x) {
      const d = this.kids.get(n.p);
      if (d) {
        this.gone.push([d.s, n.s]);
        for (const [p, k] of this.kids) if (k.s >= d.s) this.kids.delete(p);
      } else if (n.wait && !this.pos.has(n.p)) this.open.push(n.p);
    }
    if (n.pr && !this.kids.has(n.p)) this.kids.set(n.p, n);
  }
  // 뒤에 덧붙은 줄들
  push(list) { for (const n of list) { if (this.pos.has(n.u)) continue; this.nodes.push(n); this.step(n); } } // 같은 줄이 다시 적힌 것은 한 번만
  // 앞을 더 읽었다: 처음부터 다시 센다
  unshift(list) { const all = list.concat(this.nodes); this.clear(); this.nodes = []; this.push(all); }
  // 앞을 버렸다(from부터 남긴다). 이미 정한 것과 되돌아갈 자리는 그대로 두어 다시 읽지 않는다
  cut(from) {
    const i = this.nodes.findIndex((n) => n.s >= from), old = i < 0 ? this.nodes : this.nodes.slice(0, i);
    for (const n of old) this.pos.delete(n.u);
    this.nodes = i < 0 ? [] : this.nodes.slice(i);
  }
  settled() { return !this.open.length; }
  has(s) { return this.gone.some(([a, b]) => s >= a && s < b); }
}
