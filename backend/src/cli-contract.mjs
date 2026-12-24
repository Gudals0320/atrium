// P115: 판이 띄운 세션의 atrium 명령 계약(atrium help --json). 동사, 인자, 출력 모양, 종료 코드, 계약 버전.
// 하네스마다 스킬·hook을 맞추지 않고, 모델은 `atrium help`(목록)와 `atrium help <동사>`로 쓸 수 있어야 한다(이슈 #11 4.1 1층). 동사와 출력은 P8~P81 그대로다.
// 버전: 동사·인자·출력 모양을 바꾸거나 빼면 올린다. 더하기만 하면 그대로 둔다.
// 2(P116): 에이전트끼리 일 시키기 prompt·wait·read를 더하고(전에는 터미널 명령), 하위 세션 응답의 다음 명령(next)이 atrium 명령이 되었다. 종료 코드 3(기다리는 시간이 끝남)
// 3(P156): 일 관계(하위·동료·독립). child --peer와 응답 relation, relate 동사, children은 하위 관계만(동료는 peers), child-kill은 하위 관계로만 내려가고 남긴 세션(kept),
//   me는 상위(parent)·동료(peers)·하위(children)·독립(independent)으로 나눈다(parent·children이 계보가 아니라 일 관계를 따른다)
// P180: done·item·items 동사와 prompt·wait 응답의 unit 칸을 더했다(더하기만이라 3 그대로)
// P182: guide 동사(판의 자세한 사용법 + 켜진 rig의 안내)와 rig 거절(rig_rejected, 종료 코드 1)을 더했다(더하기만이라 3 그대로)
// P183: tool 동사(rig 도구 실행, --wait, --runs)와 items의 toolRuns 칸을 더했다(더하기만이라 3 그대로)
// 4(P185): rig 자리(seat) 세션의 보내기와 끝내기가 정의를 따른다. 자리 세션의 prompt는 흐름의 assign 줄이면 받는 자리에 일, may면 글만, 그 밖은 거절(rig_refused, 종료 코드 1).
//   prompt <자리 이름>은 그 자리로 보낸다(keep은 앉은 세션, fresh는 새 세션, 상한이면 줄). done은 정의의 results 낱말을 받고 값에 따라 보드가 다음 자리로 넘긴다.
//   me·item·items·prompt·done 응답에 rig·case 칸을 더했다. 자리 없는 세션과 rig가 꺼진 워크스페이스는 3과 같다
// P188: rig 동사(check·log·rollback·cleanup, 관리자 자리만)와 me의 rig.version·rig.manager 칸을 더했다. 자리 세션의 일 머리가 세 줄로 줄었다(값과 자리 목록은 me). 더하기만이라 4 그대로
// P217: rig log --events(장부 읽기)를 더했다(더하기만이라 4 그대로)
// P190: guide rig(보드 내장 rig 만들기 안내, 응답 builtin 칸)와 rig check를 rig가 꺼진 워크스페이스의 어느 세션이든 쓰게 넓혔다(더하기만이라 4 그대로)
// P194: prompt --case <건>(rig 자리 세션이 이을 건을 고름), me의 rig.owned 칸, 건 상태 waiting_owner를 더했다. 건 주인 세션에게 돌아오는 흐름 줄은 일이 아니라 보고다(더하기만이라 4 그대로)
// P204: log 동사(동료 소식에 한 줄)와 news 동사(동료 소식 읽기), me의 news 칸을 더했다(더하기만이라 4 그대로)
// P211: usage 동사(구독 사용량 읽기)를 더했다(더하기만이라 4 그대로)
// P221: rig status·pause·resume·name(고리와 회), prompt 응답의 loop 칸, me의 rig.case.name·loop·paused와 rig.owner를 더했다. request 고리의 입구 자리 세션에 rig 밖 세션이 보낸 글은 새 회를 연다(더하기만이라 4 그대로)
// P216: rig retry <건> [<일>](종료된 자리 세션의 일을 같은 자리의 새 세션에 다시 맡김)와 멈춤 까닭 exited를 더했다(더하기만이라 4 그대로)
// P222: done --artifact(산출물 등록, done 응답의 artifacts 칸), item 응답의 produces 칸, rig artifacts를 더했다(더하기만이라 4 그대로)
// P224: rig propose|proposals|approve|reject(제안과 승인)를 더했다(더하기만이라 4 그대로)
// P230: rig run <고리>(관리자 자리가 every 고리를 지금 한 번 돌림)를 더했다(더하기만이라 4 그대로)
// P242: rig put|accept|return|pass|drop|inbox(rig 역할 세션의 항목 명령)를 더했다(더하기만이라 4 그대로)
// P244: rig tool(rig 역할의 도구)과 rig beat(사람만, 역할 세션은 거절)를 더했다(더하기만이라 4 그대로)
// P245: rig tune|raise|heard(rig 역할의 조정)와 rig role(정의서와 조정 기록 보기)을 더했다(더하기만이라 4 그대로)
// P252: rig answer <올림> "<까닭>"(빌더가 올림에 고치지 않고 답해 닫음)과 raise 응답의 id 칸을 더했다(더하기만이라 5 그대로)
// P248: prompt --steer(스티어링, --now와 같은 길)를 더했다(더하기만이라 4 그대로)
// P237: prompt --talk(rig 자리에 회 없이 글만)와 prompt 응답의 talk 칸, 거절 까닭 rig_run_open을 더했다(더하기만이라 4 그대로)
// P257: docs 동사(이 워크스페이스의 문서 점검 결과, 읽기만)를 더했다(더하기만이라 5 그대로)
// 5(P249): 옛 rig(1·2)를 걷어냈다. tool 동사, prompt --case·--talk, done --artifact와 rig 값, guide rig, rig의 rollback·cleanup·retry·status·pause·resume·name·artifacts·propose·proposals·approve·reject·run, 응답의 rig·case·flow·talk 칸이 없어졌다
// P263: me의 상위·동료·하위·독립·역할 연결마다 kind·paneId 칸을 더했다(판의 연결 알림을 없앤 대신. 더하기만이라 5 그대로)
// P267: guide merger(merger 안내), done 응답의 merge·mergeAsk·retire 칸과 claimedBy merger, items의 merge 칸, news의 kind merge를 더했다(더하기만이라 5 그대로)
// 6(P269): rig를 통째로 걷어냈다. rig 동사, guide 응답의 rig 칸이 없어졌다(옛 rig 역할 세션의 명령은 모르는 동사 오류)
// 7(P284): ask 동사(결정 카드: 사람이 정할 질문을 판에 남김, --done·--list)를 더하고, 하위 워커의 ask는 거절(sub_worker, 종료 코드 1)이다. 사람에게 글로 묻는 세션이 판의 결정 카드를 함께 남기는 새 약속이라 올렸다
// 8(P292): todo 동사(사용자 몫: 사람이 할 일·칠 명령·확인·나중에 할 일을 판에 남김, --cmd·--check·--later·--tell, --done·--list)를 더하고, 결정 카드가 종류(kind) 넷을 가진 "사용자 몫"이 되었다(ask --list 응답 카드에 kind 칸). 사람에게 넘기는 일을 판에 남기는 새 약속이라 올렸다
// 9(P296): 자체 오케스트레이션 세션(런처 칸 orchestrates)은 허용 동사만 가진다. 허용되지 않은 동사는 보드가 not_permitted(종료 코드 1, error.allowed·error.reason)로
//   거절하고, help(사람 글·--json)는 그 세션의 허용 동사만 보인다(--json의 allowed·orchestrates·scope 칸). 세션마다 쓸 수 있는 동사가 달라지는 새 약속이라 올렸다
// P295: ask·todo의 --no-wait·--wait(보내는 때)와 카드의 timing 칸을 더했다(더하기만이라 올리지 않는다)
// card-replies: --no-wait·확인·--tell의 답이 다음 글까지 기다리지 않고 세션이 쉬면 곧 온다(뜻만 바뀌고 동사·인자·출력 모양은 그대로라 올리지 않는다)
// P334: done --record(일 기록 파일, 응답의 records 칸 { dir, files }, items의 records 칸)를 더했다(더하기만이라 9 그대로)
// P304: plan 동사(리포별 목표·마일스톤 레인: 레인마다 관리자, 관리자 아닌 쓰기는 막지 않고 표시)와 me의 plans 칸을 더했다(더하기만이라 9 그대로)
// 10(P346): docs 동사에 init·on·off 낱말(문서 시작, 점검 켜기·끄기, 지휘 세션만 = 워커는 not_lead로 거절)과 응답의 action·created·skipped·next 칸을 더했다.
//   에이전트가 저장소에 파일과 설정을 쓰는 새 약속이라 올렸다
// 11(P360): revive 동사(닫힘·보관·사람이 끝냄·잠듦·판 밖 대화를 같은 세션 ID로 되살림, 관계 되찾기)와 fork 동사(Claude Code 대화를 이어받는 새 세션,
//   --launcher claude-sdk면 API 크레딧)를 더했다. 에이전트가 사람의 말로 세션을 되살리고 과금이 다른 세션을 띄우는 새 약속이라 올렸다
// 12(P364): know 동사(작업 지식 찾기: 이 리포의 지우지 않은 원문을 전문 검색해 위치와 짧은 발췌, open·unit·build, --usage)를 더했다.
//   막혔을 때 판이 아니라 에이전트가 스스로 묻는 새 약속(안내문 한 줄)이라 올렸다. 자체 오케스트레이션 하위 세션도 쓴다(읽기만)
// P371: know의 --self(부른 세션 자기 단위의 것도 넣기)와 결과의 line·copies·also 칸, 응답의 self 칸을 더했다. 순위·포인터·발췌가 절 단위다(더하기만이라 12 그대로)
// k2: know --for(route: targets·results[topic·matched·now]·unmatched), 결과의 topics(정본 반영)·folded(같은 대체로 접음) 칸, --kind canon을 더했다(더하기만이라 12 그대로)
// P388: know 결과의 caution 칸(맞은 줄 가까이의 제약 줄 { text, line })을 더했다(더하기만이라 12 그대로)
// 13(P380): prompt --raw(보드 머리 줄과 앞에 붙는 사람의 답 없이 글을 그대로 맨 앞에. 하위에게 새 일이면 일은 만들고 머리는 판 기록에만)를 더했다.
//   부른 세션이 OmO(omo)면 사람 글 출력에서 홀로 선 위험 낱말(risky-words.mjs)을 다른 표기로 바꾸고(--json·경로·플래그 값은 그대로), child --kind는 대소문자를 가리지 않는다. 보내는 글의 모양을 바꾸는 새 약속이라 올렸다
// 14(P384): answer 동사(하위의 질문 창에 부모가 번호·글로 답한다, 일 부모만 = 그 밖은 not_parent)를 더하고, 하위 세션의 질문 창은 사람 대신 부모에게 판 알림으로 간다.
//   부모가 사람 대신 하위의 질문에 답하는 새 약속이라 올렸다. wait의 ask에 answer 칸(답하는 명령)
// 15(P396): schedule 동사(판 예약: 정한 때에 판이 자기·일 하위 세션을 깨워 글을 넣는다, 동료·독립·상위는 not_yours, --list·--cancel)를 더했다.
//   판이 나중에 깨워 넣는 새 약속이라 올렸다
// P500: child·prompt의 --item <ID>…·--plan <이름|번호>(레인 항목으로 맡김), 응답 unit·firstPrompt의 lane 칸, item 응답의 lane 칸,
//   plan 응답의 work·reopened 칸을 더했다(더하기만이라 15 그대로)
// P503: plan의 bound·stop·crit·pass·fail·block·reopen·propose, ms --done --why, item --from, status --why, plan 응답의 weakened·staleAgree 칸을 더했다(더하기만이라 15 그대로)
// P507: plan ready <기준 ID> [--note] [--evidence]… | --undo(사람 몫 기준의 확인 요청), item --from이 기준 ID도 받는다(더하기만이라 그대로)
// P510: merge 동사(go: merger가 붙잡은 병합을 맡긴 세션·레인 관리자가 보지 않고 합치게), child·prompt --brief·--no-review, done --to worker(보고 합치기 병합 일에서만),
//   done 응답의 review 칸, item·items의 brief 칸, items 병합 칸의 state fixing·held와 check·held·skip 칸을 더했다(더하기만이라 그대로)
// 16(P509·P510): P509가 plan의 bound·stop·propose 낱말, status --why, plan 응답의 weakened·staleAgree 칸을 걷었다(레인 계약 덩이). P510의 검증 봇 걷기와 한 번에 올린다(둘 다 dev에만 있던 것)
import { briefText } from './texts/brief.mjs'; // P418: 안내문에 드는 규칙 한 줄(KNOW_RULE 등)은 언어별 사전에. 아래 상수 이름은 한국어 판
// 17(P440): cancel 동사(내가 보낸 대기 글 거두기), inbox 동사(나에게 온 대기 글 꺼내 받기), prompt --replace <ID>·--ttl <기간>·--file -(stdin), prompt 응답의 earlier·replaced·expiresAt 칸.
//   거둔 글은 사람의 창 취소와 같은 cancelled(user), --ttl이 지나면 cancelled(ttl)과 보낸 쪽 알림, 10분 넘게 묵은 에이전트 글은 넣을 때 "늦게 들어간 글" 머리 한 줄
// 18(k16): land 동사(워커 착지: 브랜치를 대상 브랜치에 ff-only로 올리고 판에 남긴다, 부모는 land <워커>), child·prompt --review(착지 전 맡긴 세션 검토),
//   워커 착지 저장소(merge.json land self, 기본)의 브랜치 워커 done ok가 착지 전이면 거절(not_landed, 종료 코드 1), done 응답의 land 칸
// 19(2026-12-10): 병합 봇(merger)을 걷었다. merge 동사, guide merger, child·prompt --no-review, done --to worker, done 응답의 merge·mergeAsk·retire·review 칸과
//   claimedBy merger, items의 merge 칸을 걷었다(옛 CLI가 치면 merger_removed). 착지는 land 하나다(빼기라 올렸다)
// 20(2026-12-22): child --model은 한 종류 안의 정확한 이름·별칭만 받는다(--kind가 없으면 Claude Code). 말로 한 이름의 느슨한 맞춤과 오류 model_ambiguous를 걷고 model_other_kind를 더했다.
//   models 응답의 gateways와 줄의 label·connection·host·variants 칸을 걷었다(빈 칸이었다).
//   atrium help는 동사 목록만, 동사 하나는 help <동사>(<동사> --help), 전의 전문은 help --all이다
//   done-autoclose(더하기만): 끝난 하위를 판이 닫고(done 글의 한 줄), 부모는 제 끝난 워커를 스스로 revive해도 된다. done --record가 임시 폴더의 파일도 받는다
export const CONTRACT_VERSION = 20;
// P419: 사람 글은 언어별 사전에서(판 언어 en 기본, 한국어 판은 P419 전 글 그대로)
import { makeT } from './texts/index.mjs';
import { langOf } from './lang.mjs';
import { TEXTS as CONTRACT_TEXTS } from './texts/contract.mjs';
// P284: 결정 카드의 상한(질문·보기·맥락 글자 수, 보기 수, 세션당 열린 카드, 사람의 답 글자 수)
export const ASK_QUESTION_MAX = 300;
export const ASK_OPTION_MAX = 80;
export const ASK_OPTIONS_MAX = 6;
export const ASK_WHY_MAX = 300;
export const ASK_OPEN_MAX = 10;
export const ASK_ANSWER_MAX = 2000;
// P292: 사용자 몫(atrium todo)의 상한. 할 일 글·맥락은 ASK_QUESTION_MAX·ASK_WHY_MAX. 열린 카드는 종류 합쳐 ASK_OPEN_MAX(나중에 종류는 따로 TODO_LATER_MAX)
export const TODO_CMDS_MAX = 6;
export const TODO_CMD_MAX = 500;
export const TODO_LATER_MAX = 30;
export const TODO_LATER_TEXT_MAX = 200; // 조건 글
export const TODO_NOTE_MAX = 300; // 사람의 확인 메모
// P204: 동료 소식. atrium log 한 줄의 상한, atrium news가 한 번에 보이는 줄
export const NEWS_LOG_MAX = 300;
export const NEWS_LINES = 20;
// P204: 동료에게 보낼 때와 안 보낼 때(한 원본. 스킬·help·관계 알림·띄움 답이 이 글을 쓴다. 판 안내문은 짧은 PEER_RULE_SHORT)
export const PEER_RULE = briefText('ko', 'peerRule'); // P418: 글은 texts/brief.mjs(언어별 briefText(lang, 'peerRule')). 이 이름은 한국어 판
export const PEER_RULE_SHORT = briefText('ko', 'peerRuleShort');

// out: --json일 때 result의 주요 칸. 사람이 읽는 출력(--json 없음)은 같은 내용의 글이다
// P419: 동사의 인자 꼴(args)과 설명(does)은 글 사전(texts/contract.mjs)에 언어별로 둔다. 여기는 동사 이름과 --json 출력 칸만
const VERB_SHAPE = [
  { name: 'help', out: ['contract', 'verbs', 'exit'] },
  { name: 'prompt', out: ['name', 'agentName', 'kind', 'state', 'woke', 'deliveryId', 'delivery', 'turn', 'next', 'unit', 'earlier', 'replaced', 'expiresAt', 'docLine'] }, // P440: earlier·replaced·expiresAt. lead-canon: docLine(위임 순간 정본 한 줄)
  { name: 'wait', out: ['name', 'agentName', 'kind', 'status', 'state', 'ms', 'answer', 'ask', 'error', 'delivery', 'next', 'unit'] },
  { name: 'read', out: ['name', 'agentName', 'kind', 'state', 'lines', 'source', 'text', 'answer', 'record', 'next'] },
  { name: 'me', out: ['me', 'parent', 'peers', 'children', 'independent', 'lineage', 'roles', 'news', 'plans'] },
  { name: 'child', out: ['name', 'agentName', 'paneId', 'kind', 'relation', 'role', 'depth', 'state', 'status', 'next', 'docLine'] }, // lead-canon: docLine
  { name: 'relate', out: ['a', 'b', 'relation', 'source', 'effective', 'before'] },
  // P204: 동료 소식(보드가 남기는 기록. 동료끼리 결과를 보고하지 않고 필요할 때 읽는다)
  { name: 'log', out: ['id', 'at', 'chars'] },
  { name: 'news', out: ['rows', 'more', 'unread', 'peers', 'name'] },
  { name: 'children', out: ['children', 'peers'] },
  { name: 'child-kill', out: ['killed', 'kept'] },
  // lean-workers: 가볍게 띄운 하위에게 플러그인·MCP를 켜고 같은 대화로 다시 연다
  { name: 'child-tools', out: ['name', 'full', 'lean', 'reopen'] },
  { name: 'child-wait', out: ['name', 'state', 'timeout', 'next'] },
  { name: 'wake', out: ['name', 'woke', 'state', 'next', 'docLine'] }, // lead-canon: docLine
  { name: 'models', out: ['entries', 'freeModels', 'contracts', 'parent'] },
  // P180: 일 단위. 첫 요청 앞에 "[Atrium] … 맡긴 일 u…" 머리가 붙은 일을 받은 세션이 끝을 알린다
  { name: 'done', out: ['unit', 'result', 'parent', 'claimedBy', 'next', 'queued', 'records', 'land', 'late'] }, // k16: land. delivery-fu 2: late(앞 일에 붙은 늦은 보고 { next })
  { name: 'item', out: ['item', 'queued'] },
  { name: 'items', out: ['items', 'open'] },
  // P182: 자세한 사용법. P504: lane(레인 관리자 안내)
  { name: 'guide', out: ['lane'] },
  // P257: 문서 점검(보드가 지휘 세션의 턴 끝과 done 알림에 한 줄로 알리는 것의 자세한 결과)
  // P346: init·on·off(지휘 세션만)
  // lead-canon: ack(지휘 세션이 BRIEF 밀림을 봤고 BRIEF감 없음, --note)
  { name: 'docs', out: ['on', 'dir', 'rows', 'total', 'problems', 'lead', 'action', 'created', 'skipped', 'next', 'off', 'acked', 'turns', 'note'] },
  // P211: 구독 사용량(보드가 로컬 출처에서 모은 마지막 값. 읽기만)
  { name: 'usage', out: ['providers', 'alertsOn', 'at'] },
  // P284: 결정 카드(사람에게 글로 묻는 질문을 판에 따로 남긴다. 대화를 갈음하지 않는다)
  { name: 'ask', out: ['id', 'open', 'max', 'card', 'cards', 'closed', 'state'] },
  // P292: 사용자 몫(사람에게 넘기는 일·명령·확인·미룬 일. 결정 카드와 같은 목록)
  { name: 'todo', out: ['id', 'kind', 'open', 'max', 'card', 'cards', 'closed', 'state'] },
  // P304: 리포별 목표·마일스톤 레인(워크스페이스 안에 여럿, 레인마다 관리자 세션)
  { name: 'plan', out: ['ok', 'rev', 'changed', 'manager', 'plan', 'lanes', 'doc', 'summary', 'otherChanges', 'counts', 'rows'] },
  // P360: 되살리기·갈라 열기(사람이 세션 이름이나 ID를 말하며 시킬 때만)
  { name: 'revive', out: ['name', 'sessionId', 'from', 'state', 'billing', 'relations', 'lines'] },
  { name: 'fork', out: ['name', 'sessionId', 'from', 'billing', 'sdk', 'model', 'effort', 'relation', 'size', 'lines'] },
  // P364: 작업 지식 찾기(읽기만)
  { name: 'know', out: ['total_chars', 'mode', 'results', 'pointer', 'kind', 'date', 'unit', 'flags', 'status', 'excerpt', 'line', 'caution', 'copies', 'also', 'topics', 'folded', 'self', 'text', 'usage', 'targets', 'topic', 'matched', 'now', 'unmatched'] },
  // P384: 하위의 질문 창에 답하기(일 부모만)
  { name: 'answer', out: ['name', 'answered', 'label', 'state', 'next'] },
  // P396: 판 예약(자기 자신·일 하위, 판이 그때 깨워 넣는다)
  { name: 'schedule', out: ['id', 'target', 'targetName', 'dueAt', 'dueText', 'every', 'times', 'until', 'missed', 'by', 'status', 'self', 'lines', 'schedules', 'next'] },
  // k16: 워커 착지(브랜치를 대상 브랜치에 ff-only로 올린다. git은 명령을 친 셸에서 돈다)
  { name: 'land', out: ['landed', 'unit', 'tip', 'from', 'target', 'branch', 'moved', 'pushed', 'pushError', 'name'] },
  // heavy: 무거운 작업 차례(전체 시험·빌드·창 시험·실제 에이전트 확인을 판이 주는 이 PC 전체의 차례에 돌린다. 명령은 CLI가 돌리고 종료 코드를 그대로 돌려준다)
  { name: 'heavy', out: ['id', 'granted', 'position', 'slots', 'waitedMs', 'ahead', 'turns'] },
  // P440: 내가 보낸 아직 들어가지 않은 글 거두기
  { name: 'cancel', out: ['deliveryId', 'name', 'status', 'reason'] },
  // P440: 나에게 온 대기 글을 스스로 꺼내 받기(받는 쪽이 고른다)
  { name: 'inbox', out: ['n', 'items', 'oldestMs'] },
];
// 사전의 설명에 끼우는 상한 수
const LIMITS = { NEWS_LOG_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX, ASK_OPTION_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX };
const tc = makeT(CONTRACT_TEXTS, 'contract');
// P419: 그 언어의 동사 목록(이름, 인자, 설명, 출력 칸). VERBS는 한국어 꼴(안내문 해시·알림이 쓰는 P419 전 값 그대로)
export const verbsOf = (lang = 'ko') => VERB_SHAPE.map((v) => ({ name: v.name, args: [...tc(lang, `args.${v.name}`)], does: tc(lang, `does.${v.name}`, LIMITS), out: v.out }));
export const VERBS = verbsOf('ko');
// 종료 코드: 0 성공, 1 보드가 거절하거나 실패(이유는 stderr와 --json의 error), 2 명령을 잘못 씀, 3 기다리는 시간이 끝남(일은 계속된다. 다시 atrium wait)
export const EXIT = { ok: 0, refused: 1, usage: 2, timeout: 3 };
export const VERB_NAMES = VERBS.map((v) => v.name).filter((n) => n !== 'help');
// P116: atrium wait의 결과(status)
export const WAIT_STATUS = ['done', 'idle', 'waiting', 'timeout', 'failed', 'unconfirmed', 'closed', 'exited', 'sleeping', 'error'];

// P156: 띄울 때 관계를 고르는 안내(짧은 help, --long, 스킬, 판의 짧은 안내가 같은 뜻을 말한다)
// P360: 되살리기·갈라 열기는 사람이 시킬 때만(스킬·판 안내문·help가 같은 뜻)
export const REVIVE_RULE = tc('ko', 'reviveRule'); // P423: 글은 texts/contract.mjs 한 곳(ko 꼴, 옛 이름)
// P364: 막혔을 때 스스로 찾기(판 안내문·help·스킬이 같은 뜻. 하네스 안내문은 큰따옴표 없는 꼴)
// P368: 시작할 때 한 번 찾고 막히면 다시(사용자 결정 2026-11-26: 시작 전에 찾은 쪽이 같은 품질에 시간·토큰을 약 15% 덜 썼다)
export const KNOW_RULE = briefText('ko', 'knowRule');
export const KNOW_RULE_PLAIN = briefText('ko', 'knowRulePlain');
// P368: 맡기는 쪽(판·하네스 안내문, help, 스킬). 자체 오케스트레이션 하네스에는 주지 않는다(판이 하위를 주지 않는다). 줄바꿈·큰따옴표 없음
export const KNOW_HINT_RULE = briefText('ko', 'knowHintRule');
// P396(p390 5.6): 나중에 다시 볼 일은 세션 안 예약 대신 판 예약으로(판 안내문은 큰따옴표 꼴, 하네스 안내문은 큰따옴표 없는 꼴)
export const SCHEDULE_RULE = briefText('ko', 'scheduleRule');
export const SCHEDULE_RULE_PLAIN = briefText('ko', 'scheduleRulePlain');
export const REVIVE_RULE_SHORT = briefText('ko', 'reviveRuleShort'); // 판·하네스 안내문의 짧은 꼴
// P419: 관계 고르기 안내 한 덩이(짧은 help, --long, --json). 한국어는 P419 전 글과 PEER_RULE 그대로, 동료 규칙은 U2 사전(texts/brief.mjs)의 그 언어 꼴
export const relationHelpOf = (lang = 'ko') => (langOf(lang) === 'ko' ? [tc('ko', 'relationHelp'), PEER_RULE] : [tc(lang, 'relationHelp'), briefText(lang, 'peerRule')]);
export const RELATION_HELP = relationHelpOf('ko');
// P419: 동료에게 보낼 때의 짧은 꼴(atrium child·me 출력), 그 언어로
export const peerRuleShortOf = (lang = 'ko') => briefText(langOf(lang), 'peerRuleShort');
// 한국어는 상수 그대로, 영어는 사전의 영어 꼴(KNOW_RULE·KNOW_HINT_RULE은 U2 사전, REVIVE_RULE은 이 단위 사전)
const ruleOf = (lang, ko, key) => (key === 'reviveRule' ? tc(lang, key) : langOf(lang) === 'ko' ? ko : briefText(lang, key)); // P423: reviveRule은 두 언어 모두 사전

// P296: 그 세션이 쓸 수 있는 동사만(allowed null = 모두). perm: { orchestrates, scope, allowed } | null. P419: lang은 글의 언어
export const verbsFor = (allowed = null, lang = 'ko') => { const all = langOf(lang) === 'ko' ? VERBS : verbsOf(lang); return allowed ? all.filter((v) => allowed.includes(v.name)) : all; };
export function permHelpLine(perm, lang = 'ko') {
  if (!perm || !perm.allowed) return null;
  return tc(lang, perm.scope === 'sub' ? 'permSub' : perm.scope === 'remote' ? 'permRemote' : 'permFree'); // P449: 원격 기계 세션
}
// 동사 하나의 사용법(인자와 설명)
const usageOf = (v) => `  atrium ${v.name}${v.args.length ? ' ' + v.args.join(' ') : ''}\n      ${v.does}`;
export function verbHelp(name, perm = null, lang = 'ko') {
  const v = verbsFor(perm && perm.allowed, lang).find((x) => x.name === name);
  return v ? usageOf(v) : null;
}
// atrium help: 이 세션이 쓸 수 있는 동사 목록(한 줄 설명은 새 동사 알림과 같은 글)과 하나·모두 보는 법. unknown은 없는 동사를 물었을 때 그 이름
export function helpList(perm = null, lang = 'ko', { unknown = null } = {}) {
  const line = permHelpLine(perm, lang);
  const names = verbsFor(perm && perm.allowed, lang).map((v) => v.name).filter((n) => n !== 'help');
  const w = Math.max(...names.map((n) => n.length));
  return [
    ...(unknown ? [tc(lang, 'helpUnknown', { verb: unknown })] : []),
    tc(lang, 'shortHead', { v: CONTRACT_VERSION }),
    ...(line ? [line] : []),
    tc(lang, 'helpList'),
    ...names.map((n) => `  atrium ${n.padEnd(w)}  ${briefText(langOf(lang), 'verb.' + n)}`),
    tc(lang, 'helpFoot'),
  ].join('\n');
}
// 모든 동사의 사용법(atrium help --all, 동사마다 한 덩이). P296: perm을 주면 그 세션의 허용 동사만. P419: lang(부른 세션의 언어)
export function shortHelp(perm = null, lang = 'ko') {
  const line = permHelpLine(perm, lang);
  const orch = !!(perm && perm.allowed);
  return [
    tc(lang, 'shortHead', { v: CONTRACT_VERSION }),
    ...(line ? [line] : []),
    ...verbsFor(perm && perm.allowed, lang).map(usageOf),
    tc(lang, orch ? 'namesOrch' : 'names'), // P296·P297: 하네스 안 위임을 막지 않게
    ...(orch ? [] : relationHelpOf(lang)),
    ...(orch ? [] : [ruleOf(lang, REVIVE_RULE, 'reviveRule')]), // P360
    ruleOf(lang, KNOW_RULE, 'knowRule'), // P364
    briefText(langOf(lang), 'memoryRule'), // K20: memory boundary (orchestrating sessions too)
    ...(orch ? [] : [ruleOf(lang, KNOW_HINT_RULE, 'knowHintRule')]), // P368: 맡기는 쪽(자체 오케스트레이션 하네스는 빼기)
    tc(lang, 'exits'),
  ].join('\n');
}
export const contractJson = (perm = null, lang = 'ko') => ({ contract: CONTRACT_VERSION, verbs: verbsFor(perm && perm.allowed, lang), exit: EXIT, waitStatus: WAIT_STATUS, relations: ['sub', 'peer', 'none', 'auto'], relationHelp: relationHelpOf(lang).join('\n'), // P156
  ...(perm && perm.allowed ? { orchestrates: true, scope: perm.scope, allowed: [...perm.allowed] } : {}) }); // P296: 오케스트레이션 세션의 허용 동사
