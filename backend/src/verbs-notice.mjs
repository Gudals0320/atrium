// P317: 판 명령이 늘었다는 한 줄 알림. 판 안내문은 띄울 때 한 번만 넣으므로, 그 뒤 계약에 새 동사(예: ask·todo·plan)가 생기면
//   오래 도는 세션은 그것을 모른다. 그래서 세션마다 띄울 때 받은 안내문 판(계약 번호, 동사 목록, 안내문 해시)을 판 저장소(sessions.brief)에 남기고,
//   판이 그 세션에 넣는 다음 전달(사람 글·다른 세션 글·판 알림·스티어링 무엇이든, 처음 보낼 때 = delivery.mjs attachFront)의 앞에
//   "[Atrium] 판 명령이 늘었다: …(자세히는 atrium help)" 한 줄을 한 번 붙인다. 안내문 전체는 다시 넣지 않는다(토큰).
// - 새 동사 = 지금 계약의 동사 − 그 세션이 받은 판의 동사. 그 세션이 쓸 수 있는 동사(P296 permOf: 자체 오케스트레이션 하위·독립)만 알린다.
//   관계가 바뀌어 쓸 수 있게 된 옛 동사는 알리지 않는다(판 명령이 는 것이 아니다. atrium help가 보인다).
// - 붙였으면(또는 알릴 새 동사가 없이 판만 달랐으면) 그 세션의 판을 지금 것으로 올린다. 실은 전달이 실패·취소되면 되돌린다(다음 전달에 다시).
// - 이어 가기·깨우기·다시 띄우기로 안내문을 다시 넣을 때(Claude Code launchOf, 하네스 startHarness)는 알리지 않고 올린다.
// - 판 기록이 없는 옛 세션(P317 전에 띄움)은 마지막으로 띄운 때로 받은 동사를 어림한다(VERB_SINCE: 그 동사가 dev에 합쳐진 때. 그보다 먼저 뜬 세션은 모른다).
// - 대상: 판이 띄운(origin board) 에이전트 세션(Claude Code, Codex, dsh, Hermes 등). 셸과 판이 띄우지 않은 세션(가져온 세션)은 안내문을 받지 않았으니 알리지 않는다.
import crypto from 'node:crypto';
import { CONTRACT_VERSION, VERB_NAMES, VERBS } from './cli-contract.mjs';
import { boardSystemPrompt } from './launch.mjs';
import { harnessPrompt } from './harness.mjs';
import { sessionLangOf, langOf, boardLangOfBackend } from './lang.mjs';
import { briefText, TEXTS as BRIEF_TEXTS } from './texts/brief.mjs'; // P418: 알림 머리·새 안내 줄·동사 한 줄 뜻은 언어별 사전(세션 언어로)
import { orchPromptLines } from './orchestration.mjs';

// P334: 동사가 아닌 새 안내(안내문에 더한 약속). 판 기록(stamp.news)에 없으면 다음 전달 앞에 한 줄로 한 번 알린다.
//   news 칸이 없는 판(P334 전의 판이 남긴 기록)은 아무것도 모른다고 본다. 판 기록이 없는 옛 세션(P317 전)은 띄운 때로 어림한다(since)
export const NEWS_HEAD = briefText('ko', 'newsHead'); // P418: 한국어 판 이름(세션에는 briefText(세션 언어, 'newsHead'))
// P375: 받는 쪽 거르기(P296 permOf와 같은 뜻). orch: false면 자체 오케스트레이션 세션(그 안내문에 이 약속이 없다)에는 알리지 않는다.
//   needs: 그 세션이 쓸 수 있어야 하는 동사(permOf allowed. null이면 모두). since: 그 안내가 dev에 합쳐진 때(판 기록이 없는 옛 세션의 어림)
//   한 줄은 짧게 쓴다(여럿이 한꺼번에 가면 " / "로 한 줄에 묶인다). 안내문을 바꾸면 BRIEF_LEDGER에도 한 줄(p375 시험이 지킨다)
export const BRIEF_NEWS = [
  { id: 'records', orch: false, since: Date.parse('2026-11-22T00:00:00+09:00') /* 판 기록이 없는 세션은 P317 전에 떴다: 그 전이면 모른다 */, line: briefText('ko', 'news.records') }, // P375: 짧게
  // P368(사용자 결정 2026-11-26): 시작할 때 한 번 찾고 막히면 다시. 자체 오케스트레이션 안내문에도 있다(KNOW_RULE_PLAIN)
  { id: 'know-start', needs: ['know'], since: Date.parse('2026-11-26T01:49:16+09:00') /* Merge p368 */, line: briefText('ko', 'news.know-start') },
  // P368: 맡기기 전 1~3번 찾아 힌트로. 하위를 띄울 수 있는 세션만(자체 오케스트레이션 하네스에는 판이 하위를 주지 않는다)
  { id: 'know-hint', orch: false, needs: ['child'], since: Date.parse('2026-11-26T01:49:16+09:00') /* Merge p368 */, line: briefText('ko', 'news.know-hint') },
  // P384(사용자 결정 2026-11-27): 하위의 질문은 부모가 받는다. 하위는 질문 창 대신 부모에게 묻는다(자체 오케스트레이션 하위 안내문에도 있다)
  { id: 'ask-parent', needs: ['prompt'], since: Date.parse('2026-11-27T09:00:00+09:00') /* P384을 시작한 때 */, line: briefText('ko', 'news.ask-parent') },
  // P396(사용자 결정 2026-11-29, p390 권장안): 나중에 다시 볼 일은 판 예약으로. 자체 오케스트레이션 안내문에는 없다(동사 알림이 뜻을 싣는다)
  { id: 'schedule', orch: false, needs: ['schedule'], since: Date.parse('2026-11-29T12:00:00+09:00') /* P396을 시작한 때 */, line: briefText('ko', 'news.schedule') },
  // P416(사용자 결정 2026-12-01): 판 알림 머리는 언어와 상관없이 [Atrium]. 그 전에 띄운 세션의 안내문은 [Atrium 보드]만 말하므로 한 번 알린다(모든 안내문 꼴에 있다)
  { id: 'atrium-prefix', since: Date.parse('2026-12-01T12:00:00+09:00') /* P416을 시작한 때 */, line: briefText('ko', 'news.atrium-prefix') },
  // P443(사용자 결정 2026-12-03, 결정 카드 #1067): 하위 워커는 단계마다 커밋하고 진행 메모에 덧붙이며 압축·다시 시작 뒤 메모·git log·git diff부터. 모든 안내문 꼴(판·하네스·자체 오케스트레이션 하위)에 있다. 진행 메모 자리를 `atrium item`이 말하므로 item을 쓸 수 있는 세션에만, 자체 오케스트레이션은 하위(scope sub)에만(독립 안내문에는 없다)
  { id: 'resume', needs: ['item'], scope: 'sub', since: Date.parse('2026-12-03T12:00:00+09:00') /* P443을 시작한 때 */, line: briefText('ko', 'news.resume') },
  // K3(명세 .atrium/ 일원화 3단계): 시작할 때 관할 정본(.atrium/topics, atrium know --for)부터 읽고 없는 세부만 atrium know. know를 쓰는 안내문 꼴 모두(판·하네스·자체 오케스트레이션)에 있다
  { id: 'canon-first', needs: ['know'], since: Date.parse('2026-12-06T12:00:00+09:00') /* K3을 시작한 때 */, line: briefText('ko', 'news.canon-first') },
];
export const NEWS_IDS = BRIEF_NEWS.map((n) => n.id);
// 그 판이 모르는 새 안내(id 목록)
//   P375: 판 기록의 news 칸과 함께, 그 판의 안내문 해시가 장부(BRIEF_LEDGER)에 있으면 그 줄까지 등록된 안내도 안다고 본다
//   (안내가 등록되기 전에 그 안내가 든 안내문으로 뜬 세션: 그 뒤 안내문이 또 바뀌어도 다시 알리지 않는다)
export const newNews = (stamp, ids = NEWS_IDS) => { const had = new Set([...((stamp && stamp.news) || []), ...ledgerNews(stamp && stamp.hash)]); return ids.filter((id) => !had.has(id)); };
// P375: 그 세션이 쓸 수 있는 안내만(s: 세션, perm: permOf 결과 | null)
export function newsFits(id, s, perm = null) {
  const n = BRIEF_NEWS.find((x) => x.id === id);
  if (!n) return false;
  if (n.orch === false && s && s.orch && (s.orch.on ?? true)) return false;
  if (n.scope && s && s.orch && (s.orch.on ?? true) && perm && perm.scope && perm.scope !== n.scope) return false; // P443: 자체 오케스트레이션은 그 관계의 안내문에 있는 안내만
  const allowed = perm && perm.allowed;
  return !(n.needs && allowed && !n.needs.every((v) => allowed.includes(v)));
}
// P418: lang은 받는 세션의 언어(빼면 한국어 판). line은 한국어 판, 그 밖의 언어는 사전의 news.<id>
export const newsText = (n, lang = 'ko') => briefText(lang, `news.${n.id}`);
export function newsLine(ids, lang = 'ko') {
  const list = BRIEF_NEWS.filter((n) => (ids || []).includes(n.id));
  return list.length ? `${briefText(lang, 'newsHead')} ${list.map((n) => newsText(n, lang)).join(' / ')}${briefText(lang, 'moreHelp')}` : null;
}

// P375: 판 안내문 해시 장부. 판·하네스·자체 오케스트레이션 안내문(briefVariants)의 글이 바뀌면 p375 시험이 끝에 새 줄을 요구한다:
//   { by, hashes: 지금 해시들, news: [BRIEF_NEWS에 더한 id] | verbs: [새 동사] | quiet: '알릴 것 없음 까닭 한 줄' }.
//   그 해시로 띄운 세션은 그 줄까지 등록된 안내를 안다고 본다(ledgerNews). 해시는 그 단위를 합친 dev의 글로 셌다
export const BRIEF_LEDGER = [
  { by: 'P334', hashes: { board: '94d7de42891f', harness: 'e5eed74ad557', 'orch-sub': 'ae502ba767a0', 'orch-sub-plain': '127950d5cff3', 'orch-free': 'c1f387cae658', 'orch-free-plain': '5bac1b96e522' }, news: ['records'] }, // Merge p334 2026-11-23 16:57
  { by: 'P360', hashes: { board: 'db7919dc871a', harness: '6c29dfb1c977', 'orch-sub': 'ae502ba767a0', 'orch-sub-plain': '127950d5cff3', 'orch-free': 'c1f387cae658', 'orch-free-plain': '5bac1b96e522' }, verbs: ['revive', 'fork'] }, // REVIVE_RULE_SHORT(동사 알림이 뜻을 함께 싣는다)
  { by: 'P364', hashes: { board: 'e1683b74c263', harness: '6d5dbb6491fc', 'orch-sub': 'ca7bf130ab11', 'orch-sub-plain': '44c77e5be734', 'orch-free': 'b251b8f6ea19', 'orch-free-plain': '9357f1b0d2a4' }, verbs: ['know'] }, // KNOW_RULE(막히면 먼저 찾기. P368이 바꿨다)
  { by: 'P368', hashes: { board: '063492902ffc', harness: '6360c236dfc6', 'orch-sub': '146181d817c1', 'orch-sub-plain': '28d35f3580d9', 'orch-free': '30dc13fa5f8f', 'orch-free-plain': '3dd2642fa9f3' }, news: ['know-start', 'know-hint'] }, // KNOW_RULE 바꿈, KNOW_HINT_RULE
  { by: 'P384', hashes: { board: 'aa193f11aacb', harness: '8edd88cf90c9', 'orch-sub': '5d6d6e5927d8', 'orch-sub-plain': 'e4ea0a52d2fa', 'orch-free': '30dc13fa5f8f', 'orch-free-plain': '3dd2642fa9f3' }, news: ['ask-parent'], verbs: ['answer'] }, // 하위는 질문 창 대신 부모에게, 부모는 atrium answer
  { by: 'P396', hashes: { board: 'bd53a77fba44', harness: 'b194884b5540', 'orch-sub': '5d6d6e5927d8', 'orch-sub-plain': 'e4ea0a52d2fa', 'orch-free': '30dc13fa5f8f', 'orch-free-plain': '3dd2642fa9f3' }, news: ['schedule'], verbs: ['schedule'] }, // SCHEDULE_RULE(판·하네스 안내문 한 줄), 스킬의 잠든 워커 줄
  { by: 'P416', hashes: { board: '4b6719db1dbe', harness: '0bc1f3577150', 'orch-sub': '47463a94cd88', 'orch-sub-plain': 'eb2de36858dc', 'orch-free': 'cfc20450449c', 'orch-free-plain': '25eb3f96f417' }, news: ['atrium-prefix'] }, // 판 알림 머리 [Atrium](옛 머리도 같다)
  { by: 'P418', hashes: { board: '4b6719db1dbe', harness: '0bc1f3577150', 'orch-sub': '47463a94cd88', 'orch-sub-plain': 'eb2de36858dc', 'orch-free': 'cfc20450449c', 'orch-free-plain': '25eb3f96f417', 'board-en': '602e6cabebd6', 'harness-en': 'e3f23a0cf7c9', 'orch-sub-en': '991ef4afa9e0', 'orch-sub-plain-en': '06666ea6bd42', 'orch-free-en': '352662543d1a', 'orch-free-plain-en': '0fa8fb1cf7d2' }, quiet: 'en 안내문 꼴을 더했다(ko 글은 그대로, en 세션은 띄울 때 그 판의 안내를 다 안다)' }, // 판 언어 en 세션의 안내문·스킬
  { by: 'P441', hashes: { board: '4b6719db1dbe', harness: '0bc1f3577150', 'orch-sub': '489cb6844f9e', 'orch-sub-plain': '0daabcbf4a3f', 'orch-free': 'cfc20450449c', 'orch-free-plain': '25eb3f96f417', 'board-en': '602e6cabebd6', 'harness-en': 'e3f23a0cf7c9', 'orch-sub-en': '3e9d2909db33', 'orch-sub-plain-en': '7045029bf900', 'orch-free-en': '352662543d1a', 'orch-free-plain-en': '0fa8fb1cf7d2' }, quiet: 'P441: one sentence in the OmO sub prompt to ask the parent one way only (the ask-parent news already tells running sessions to ask the parent)' }, // 질문 창과 atrium prompt 두 길로 같은 물음을 보내지 않기
  { by: 'P443', hashes: { board: 'ec49f24e87ff', harness: 'b69e94ae011d', 'orch-sub': '19851761dc99', 'orch-sub-plain': 'ab8a42e17990', 'orch-free': 'cfc20450449c', 'orch-free-plain': '25eb3f96f417', 'board-en': '6a642d515bd4', 'harness-en': '0b1d6b0e5370', 'orch-sub-en': 'cb3d1257a910', 'orch-sub-plain-en': '447094764400', 'orch-free-en': '352662543d1a', 'orch-free-plain-en': '0fa8fb1cf7d2' }, news: ['resume'] }, // 하위 워커 이어 가기 한 줄(resumeRule: 판·하네스·자체 오케스트레이션 하위)
  { by: 'P453', hashes: { board: 'ec49f24e87ff', harness: '1ea271095f09', 'orch-sub': '19851761dc99', 'orch-sub-plain': 'ab8a42e17990', 'orch-free': 'cfc20450449c', 'orch-free-plain': '25eb3f96f417', 'board-en': '6a642d515bd4', 'harness-en': '60ac52d8c31f', 'orch-sub-en': 'cb3d1257a910', 'orch-sub-plain-en': '447094764400', 'orch-free-en': '352662543d1a', 'orch-free-plain-en': '0fa8fb1cf7d2' }, quiet: 'P453: remote Linux worker line in the harness prompt; only boards with remote machines on can use it, and atrium me/help/models show it there (no news to every board)' }, // 원격 리눅스 워커 한 줄(atrium child --machine)
  { by: 'K3', hashes: { board: 'cf7a3c1aadd0', harness: 'caa5df277862', 'orch-sub': '4c8a85d142a3', 'orch-sub-plain': 'af4d7ff7d99a', 'orch-free': '3782c48a59d8', 'orch-free-plain': '634cef39eca5', 'board-en': 'fbf294a07515', 'harness-en': '77db4fa81c5b', 'orch-sub-en': '88ce9053e228', 'orch-sub-plain-en': '5aa1a771a857', 'orch-free-en': 'a8903b77d0ae', 'orch-free-plain-en': 'e0061b053386' }, news: ['canon-first'] }, // 시작할 때 관할 정본(.atrium/topics)부터, 없는 세부만 atrium know. mtask·기계용 계약·(sleeping)·터미널 직접 보내기 등 겹친 말을 덜어 상한 안에
  { by: 'K7', hashes: {"board":"babe1f4c8512","harness":"1ad0eddb4ac2","orch-sub":"dfce78ede8f6","orch-sub-plain":"7be43d722727","orch-free":"68cbbe16c262","orch-free-plain":"ebb176530838","board-en":"4c21b5deed6c","harness-en":"bf8e834154fc","orch-sub-en":"88ce9053e228","orch-sub-plain-en":"5aa1a771a857","orch-free-en":"a8903b77d0ae","orch-free-plain-en":"e0061b053386"}, quiet: 'K7: the hand-off hint rule also names the canon (atrium know --for); the canon-first news already tells running sessions about --for' }, // 맡기기 전 찾기에 관할 정본 확인, 정본 줄은 "부터 읽고"로 줄여 상한 안에
  { by: 'K20', hashes: {"board":"d4c484564c97","harness":"0a4a46c1b96e","orch-sub":"b514b50e9496","orch-sub-plain":"e18f3a323fda","orch-free":"df66dc9655fb","orch-free-plain":"f0d9e9437300","board-en":"212666dac4cc","harness-en":"df3e55b58d38","orch-sub-en":"857bc07a125a","orch-sub-plain-en":"2acc7ea28a39","orch-free-en":"b74c1799cf27","orch-free-plain-en":"ae2b79ff794c"}, quiet: 'K20 (#22 M6): memory boundary sentence (project facts other sessions need go in done or --record, not only harness memory); the prompt is re-sent on every resume, so no news line' }, // trimmed repeated words (link records me, wake, question example) to stay within limits
  { by: 'done-autoclose', hashes: {"board":"6bcd508ca402","harness":"65766b3a3d27","orch-sub":"b514b50e9496","orch-sub-plain":"e18f3a323fda","orch-free":"df66dc9655fb","orch-free-plain":"f0d9e9437300","board-en":"64a62651be78","harness-en":"c6afadce3127","orch-sub-en":"857bc07a125a","orch-sub-plain-en":"2acc7ea28a39","orch-free-en":"b74c1799cf27","orch-free-plain-en":"ae2b79ff794c"}, quiet: 'done-autoclose: a parent may revive its own finished worker that the board closed; the done notice itself tells running parents when the board closes the worker and how to revive it' },
  { by: 'large-units', hashes: {"board":"3543c895d199","harness":"65766b3a3d27","orch-sub":"b514b50e9496","orch-sub-plain":"e18f3a323fda","orch-free":"df66dc9655fb","orch-free-plain":"f0d9e9437300","board-en":"1f54eeb32438","harness-en":"c6afadce3127","orch-sub-en":"857bc07a125a","orch-sub-plain-en":"2acc7ea28a39","orch-free-en":"b74c1799cf27","orch-free-plain-en":"ae2b79ff794c"}, quiet: 'large-units: one worker per large unit, splits inside a task go to subagents; guidance only, no new command, and branch workers get it in the task header' },
];
// P375: 장부 지킴(p375 시험). 지금 안내문 해시가 끝 줄과 다르거나 줄이 어긋나면 고칠 것을 말하는 글 목록([]면 됨)
export function ledgerProblems(current = briefHashes(), ledger = BRIEF_LEDGER, { news = BRIEF_NEWS, verbs = VERB_NAMES } = {}) {
  const out = [];
  const last = ledger[ledger.length - 1] || { hashes: {} };
  const changed = Object.keys(current).filter((k) => !last.hashes || last.hashes[k] !== current[k]);
  if (changed.length) out.push(`판 안내문이 바뀌었다(${changed.map((k) => `${k} ${(last.hashes && last.hashes[k]) || '없음'}→${current[k]}`).join(', ')}). `
    + 'backend/src/verbs-notice.mjs: 오래 도는 세션이 알아야 할 새 약속이면 BRIEF_NEWS에 { id, since: dev에 합친 때, line: 짧은 한 줄, 거르기 orch·needs }를 더하고, '
    + `BRIEF_LEDGER 끝에 { by: '<단위>', hashes: ${JSON.stringify(current)}, news: ['<그 id>'] }를 더한다. 새 동사 때문이면 news 대신 verbs: ['<동사>'], `
    + "알릴 것이 없으면(글 다듬기 등) quiet: '<알릴 것 없음 까닭 한 줄>'");
  const seen = new Set();
  const firstEn = ledger.findIndex((e) => e.hashes && Object.keys(e.hashes).some((k) => k.endsWith(EN_SUFFIX)));
  ledger.forEach((e, i) => {
    const at = `BRIEF_LEDGER[${i}](${e.by || '?'})`;
    if (!e.by) out.push(`${at}: by(단위 번호)가 없다`);
    const need = Object.keys(current).filter((k) => !k.endsWith(EN_SUFFIX) || (firstEn >= 0 && i >= firstEn)); // P418: en 꼴은 그것을 처음 적은 줄부터
    if (!e.hashes || need.some((k) => !e.hashes[k])) out.push(`${at}: hashes에 안내문 꼴 ${need.join('·')}의 해시가 모두 있어야 한다`);
    const n = (e.news || []).length, v = (e.verbs || []).length, q = String(e.quiet || '').trim().length;
    if (!n && !v && !q) out.push(`${at}: news(BRIEF_NEWS id)·verbs(새 동사)·quiet(알릴 것 없음 까닭 한 줄) 가운데 하나가 있어야 한다`);
    for (const id of e.news || []) {
      if (!news.some((x) => x.id === id)) out.push(`${at}: news '${id}'가 BRIEF_NEWS에 없다`);
      if (seen.has(id)) out.push(`${at}: news '${id}'는 앞 줄에 이미 있다(새 안내는 새 id로)`);
      seen.add(id);
    }
    for (const vb of e.verbs || []) if (!verbs.includes(vb)) out.push(`${at}: verbs '${vb}'가 계약(VERB_NAMES)에 없다`);
  });
  for (const x of news) if (!seen.has(x.id)) out.push(`BRIEF_NEWS '${x.id}'가 장부(BRIEF_LEDGER)의 어느 줄에도 없다(안내문을 바꾼 줄의 news에 적는다)`);
  return out;
}
// 그 해시가 든 마지막 장부 줄까지 등록된 안내(id 목록). 모르는 해시면 []
export function ledgerNews(hash, ledger = BRIEF_LEDGER) {
  if (!hash) return [];
  let at = -1;
  ledger.forEach((e, i) => { if (e.hashes && Object.values(e.hashes).includes(hash)) at = i; });
  return at < 0 ? [] : ledger.slice(0, at + 1).flatMap((e) => e.news || []);
}

export const NOTICE_HEAD = briefText('ko', 'noticeHead'); // P418: 한국어 판 이름(child-asks.mjs도 머리 꼴로 가져다 쓴다)
// 알림에 쓰는 동사의 한 줄 뜻(계약의 does는 길다). 없는 동사는 does의 첫 마디
// P418: 글은 texts/brief.mjs의 verb.<동사>(언어별). VERB_BRIEF는 한국어 판(옛 이름). 까닭: P360 revive·fork, P384 answer, P396 schedule, P364·P375 know(언제 찾는지는 새 안내 know-start가 함께 간다)
export const VERB_BRIEFS = Object.fromEntries(Object.entries(BRIEF_TEXTS).map(([l, d]) => [l, Object.fromEntries(Object.keys(d).filter((k) => k.startsWith('verb.')).map((k) => [k.slice(5), d[k]]))]));
export const VERB_BRIEF = VERB_BRIEFS.ko;
// 동사가 dev에 합쳐진 때(판 기록이 없는 옛 세션의 어림. 여기 없는 동사는 그보다 오래되어 안다고 본다)
export const VERB_SINCE = {
  relate: Date.parse('2026-11-15T15:22:58+09:00'), // P156
  done: Date.parse('2026-11-17T03:38:20+09:00'), item: Date.parse('2026-11-17T03:38:20+09:00'), items: Date.parse('2026-11-17T03:38:20+09:00'), // P180
  guide: Date.parse('2026-11-17T05:00:08+09:00'), // P182
  log: Date.parse('2026-11-18T00:39:11+09:00'), news: Date.parse('2026-11-18T00:39:11+09:00'), // P204
  usage: Date.parse('2026-11-18T11:20:34+09:00'), // P211
  docs: Date.parse('2026-11-20T10:28:11+09:00'), // P257
  ask: Date.parse('2026-11-21T00:53:27+09:00'), // P284
  todo: Date.parse('2026-11-21T11:55:07+09:00'), // P292
  plan: Date.parse('2026-11-21T21:58:40+09:00'), // P304
  revive: Date.parse('2026-11-25T12:00:00+09:00'), fork: Date.parse('2026-11-25T12:00:00+09:00'), // P360
  schedule: Date.parse('2026-11-29T12:00:00+09:00'), // P396(일을 시작한 때)
  answer: Date.parse('2026-11-27T09:00:00+09:00'), // P384(일을 시작한 때. 판 기록이 있는 세션은 이 값을 쓰지 않는다)
  know: Date.parse('2026-11-26T00:00:00+09:00'), // P364(일을 시작한 때. 띄울 때 판 기록이 있는 세션은 이 값을 쓰지 않는다)
  cancel: Date.parse('2026-12-03T11:00:00+09:00'), inbox: Date.parse('2026-12-03T11:00:00+09:00'), // P440(일을 시작한 때)
};

// 그 세션 종류가 띄울 때 받는 판 안내문(backend.mjs pluginFor·harnessLaunchOf·orchPrompt와 같은 글). scope: 오케스트레이션 세션의 권한 범위(sub | free)
// P418: lang은 그 세션의 언어(빼면 세션 값: 띄울 때 적은 sessions.lang, 값 없는 판 세션은 ko)
export function boardPromptOf(s, scope = null, lang = sessionLangOf(s)) {
  const claude = ((s && s.kind) || 'claude') === 'claude';
  if (s && s.orch) { const l = orchPromptLines(scope || 'free', lang); return claude ? l.join('\n') : l.join(' '); }
  return claude ? boardSystemPrompt(lang) : harnessPrompt(lang);
}
// P375: 판이 세션에 넣는 안내문의 모든 꼴(장부 해시의 이름). claude 오케스트레이션은 줄바꿈, 그 밖은 띄어쓰기로 잇는다
// P418: 언어마다 여섯 꼴. 장부 이름은 ko가 옛 이름 그대로, en은 끝에 -en(세션 언어는 바뀌지 않으니 en 세션의 해시는 en 꼴하고만 견준다)
export function briefVariants(lang = 'ko') {
  const l = langOf(lang);
  return {
    board: boardPromptOf({ kind: 'claude' }, null, l), harness: boardPromptOf({ kind: 'codex' }, null, l),
    'orch-sub': boardPromptOf({ kind: 'claude', orch: { on: true } }, 'sub', l), 'orch-sub-plain': boardPromptOf({ kind: 'hermes', orch: { on: true } }, 'sub', l),
    'orch-free': boardPromptOf({ kind: 'claude', orch: { on: true } }, 'free', l), 'orch-free-plain': boardPromptOf({ kind: 'hermes', orch: { on: true } }, 'free', l),
  };
}
export const EN_SUFFIX = '-en';
export const briefHashes = () => ({
  ...Object.fromEntries(Object.entries(briefVariants('ko')).map(([k, t]) => [k, promptHash(t)])),
  ...Object.fromEntries(Object.entries(briefVariants('en')).map(([k, t]) => [k + EN_SUFFIX, promptHash(t)])),
});
export const promptHash = (text) => crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 12);
// 지금 판(띄울 때 남기는 값) → { contract, verbs, hash, at, why }
export function stampOf({ text = '', verbs = VERB_NAMES, at = Date.now(), why = 'launch' } = {}) {
  return { contract: CONTRACT_VERSION, verbs: [...verbs], hash: promptHash(text), at, why, news: [...NEWS_IDS] }; // P334: news
}
// 판 기록이 없는 옛 세션: 마지막으로 띄운 때(at)까지 합쳐진 동사만 안다고 본다
export function assumedStamp(at, verbs = VERB_NAMES) {
  const t = Number(at) || 0;
  return { contract: null, verbs: verbs.filter((v) => !VERB_SINCE[v] || VERB_SINCE[v] <= t), hash: null, at: t, why: 'assumed', news: BRIEF_NEWS.filter((n) => n.since <= t).map((n) => n.id) }; // P334
}
// 같은 판인가(계약 번호·동사·안내문 해시)
export function sameStamp(a, b) {
  if (!a || !b) return false;
  return a.contract === b.contract && a.hash === b.hash && [...(a.verbs || [])].sort().join(',') === [...(b.verbs || [])].sort().join(',');
}
// 그 세션이 모르는 새 동사(지금 계약 순서). allowed: 그 세션이 쓸 수 있는 동사(null = 모두)
export function newVerbs(stamp, { verbs = VERB_NAMES, allowed = null } = {}) {
  const had = new Set((stamp && stamp.verbs) || []);
  return verbs.filter((v) => v !== 'help' && !had.has(v) && (!allowed || allowed.includes(v)));
}
export function verbBrief(v, all = null, lang = 'ko') {
  const book = VERB_BRIEFS[langOf(lang)];
  if (book[v]) return book[v];
  const d = all && all.find((x) => x.name === v);
  return d ? String(d.does).split(/[.(]/)[0].trim().slice(0, 60) : '';
}
// 알림 한 줄
// P418: lang은 받는 세션의 언어(빼면 한국어 판)
export function noticeLine(list, all = null, lang = 'ko') {
  if (!list || !list.length) return null;
  const open = langOf(lang) === 'ko' ? '(' : ' (';
  return `${briefText(lang, 'noticeHead')} ${list.map((v) => { const b = verbBrief(v, all, lang); return b ? `atrium ${v}${open}${b})` : `atrium ${v}`; }).join(', ')}${briefText(lang, 'moreHelp')}`;
}

const sameValue = (a, b) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export class BriefNotices {
  // b: 백엔드(sessions, store, log, queue?). promptOf(s) → 그 세션 종류의 판 안내문 글. permOf(s) → { allowed } | null
  constructor(b, { promptOf = () => '', permOf = () => null, now = null } = {}) {
    this.b = b; this.promptOf = promptOf; this.permOf = permOf; this.now = now || (() => Date.now());
    this.rides = new Map(); // 전달 ID → { sessionId, prev(올리기 전 판 | null), cur }
    // delivery-fu 1: 판 DB(deliveries.ride_notes.notice)에도 둔다. 다시 뜬 판이 끝나지 않은 전달의 몫을 읽는다
    try { for (const r of b.store && b.store.activeRideNotes ? b.store.activeRideNotes('notice') : []) this.rides.set(r.deliveryId, r.value); } catch (e) { b.log && b.log('verbs notice rides load error', e && e.stack); }
    this.wireQueue(b.queue); // 대기열이 먼저 있는 판(시험). 판은 Branch를 대기열보다 먼저 만들어 여기서는 b.queue가 없다(P411: 처음 실을 때 잇는다)
  }
  wireQueue(q) {
    if (!q || typeof q.on !== 'function' || this.wiredQueue === q) return;
    this.wiredQueue = q;
    q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.b.log && this.b.log('verbs notice ride error', err && err.stack); } });
  }
  // 안내문을 받는 세션인가(판이 띄운 에이전트 세션)
  eligible(s) { return !!s && (s.kind || 'claude') !== 'shell' && (s.origin || 'board') === 'board' && !s.closedAt; }
  current(s) { let text = ''; try { text = this.promptOf(s) || ''; } catch {} return stampOf({ text, at: this.now() }); }
  // 그 세션이 받았다고 보는 판(기록, 없으면 마지막으로 띄운 때로 어림)
  known(s) {
    if (s.briefStamp) return s.briefStamp;
    const plan = s.harnessPlan || {};
    return assumedStamp(Math.max(Number(s.createdAt) || 0, Number(plan.launchedAt) || 0, Number(s.rt && s.rt.launchedAt) || 0));
  }
  save(s, stamp) {
    s.briefStamp = stamp;
    try { this.b.store.updateSession(s.sessionId, { briefStamp: stamp }); } catch (e) { this.b.log && this.b.log(`brief stamp save failed ${s.name}: ${e.message}`); }
  }
  // 안내문을 (다시) 넣어 띄울 때: 알리지 않고 지금 판으로 올린다. why: start | resume | wake 등
  stamp(s, why = 'launch') {
    if (!this.eligible(s)) return null;
    const cur = { ...this.current(s), why };
    const before = s.briefStamp || null;
    this.save(s, cur);
    if (!sameStamp(before, cur)) try { this.b.store.addEvent(s.sessionId, 'brief_stamp', { why, contract: cur.contract, hash: cur.hash, ...(before ? { from: { contract: before.contract, hash: before.hash } } : {}) }); } catch {}
    return cur;
  }
  // 전달 대기열이 그 세션에 글을 처음 보내기 직전(decisions.mjs attachFront가 부른다) → 앞에 붙일 한 줄 | null
  attach(sessionId, deliveryId = null) {
    this.wireQueue(this.b.queue); // P411: 실은 전달의 실패·취소를 받으려면 대기열을 이어 둔다(한 번만)
    const s = this.b.sessions && this.b.sessions.get(sessionId);
    if (!this.eligible(s)) return null;
    const old = this.known(s);
    const cur = { ...this.current(s), why: 'notice' };
    if (sameStamp(old, cur)) return null;
    let perm = null; try { perm = this.permOf(s); } catch {}
    const list = newVerbs(old, { verbs: cur.verbs, allowed: perm && perm.allowed ? perm.allowed : null });
    const news = newNews(old).filter((id) => newsFits(id, s, perm)); // P334: 동사가 아닌 새 안내. P375: 쓸 수 있는 것만
    const prev = s.briefStamp || null;
    this.save(s, list.length || news.length ? cur : { ...cur, why: 'quiet' });
    if (!list.length && !news.length) { try { this.b.store.addEvent(s.sessionId, 'brief_stamp', { why: 'quiet', contract: cur.contract, hash: cur.hash }); } catch {} return null; }
    if (deliveryId) { const r = { sessionId, prev, cur: s.briefStamp }; this.rides.set(deliveryId, r); try { if (this.b.store.setDeliveryRideNote) this.b.store.setDeliveryRideNote(deliveryId, 'notice', r); } catch (e) { this.b.log && this.b.log('verbs notice rides save error', e && e.stack); } }
    try { this.b.store.addEvent(s.sessionId, 'verbs_notice', { deliveryId, verbs: list, ...(news.length ? { news } : {}), contract: cur.contract, from: old.contract ?? null, assumed: old.why === 'assumed' }); } catch {}
    this.b.log && this.b.log(`verbs notice ${s.name} ${deliveryId || ''}: ${[...list, ...news].join(', ')}`);
    const lang = sessionLangOf(s, boardLangOfBackend(this.b)); // P418: 그 세션이 띄울 때 받은 언어
    return [noticeLine(list, VERBS, lang), newsLine(news, lang)].filter(Boolean).join('\n');
  }
  // 알림을 실은 전달이 실패·취소되면 판을 되돌린다(그새 다시 올리지 않았을 때만)
  onDelivery(e) {
    if (!e || !this.rides.has(e.deliveryId)) return;
    if (e.status === 'confirmed' || e.status === 'unconfirmed') { this.rides.delete(e.deliveryId); return; }
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    const r = this.rides.get(e.deliveryId); this.rides.delete(e.deliveryId);
    const s = this.b.sessions && this.b.sessions.get(r.sessionId);
    if (!s || !sameValue(s.briefStamp, r.cur)) return; // delivery-fu 1: 다시 뜬 판은 같은 판을 다른 객체로 읽는다(값으로 견준다)
    s.briefStamp = r.prev;
    try { this.b.store.updateSession(s.sessionId, { briefStamp: r.prev }); this.b.store.addEvent(s.sessionId, 'verbs_notice_back', { deliveryId: e.deliveryId, status: e.status }); } catch {}
  }
}
