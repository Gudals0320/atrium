# 기능 B: 대기열·스티어링·전달 막힘
관할: 대기열, 묶어 넣기, 스티어링, 답장 스티어링, 전달 막힘, `backend/src/queue-notice.mjs`, `app/src/renderer/lib/steer.js`

## 지금 기준
- **B1 `@이름`으로 말 걸기**의 전달 규칙 가운데 막힘과 대기열·스티어링(넣기·제출 확인은 `.atrium/topics/feature-send.md`).
  - 막힘: 터미널이 거부하면 물러났다 다시 하고, `deliveryStuckMs`(기본 20초)를 넘으면 "전달 막힘" 알림과 취소를 준다. 기다림 상한 `deliveryMaxWaitMs`(15분, 받는 쪽이 턴을 도는 시간 등은 빼고 셈)를 넘으면 실패로 끝난다. 실패한 에이전트 글은 보낸 세션에 판 알림으로 알린다(`senderLost`). 닫힌 세션의 대기 글은 한 번에 끝난다.
  - 대기열과 스티어링: 글은 기본이 대기열이다. 스티어링(Ctrl+Enter, 휴대폰 단추, `session.send`의 `steer`, `atrium prompt --steer` = `atrium prompt --now`, `delivery.now`)은 대기 글 맨 앞에 서고, 일하는 Claude Code에는 대기 메시지로(입력 칸 `❯` 줄, `isRuleLine`), 일하는 Codex에는 지금 턴으로, 일하는 AGY에는 입력 칸이 비었을 때 글+Enter로 넣어 화면(`▸ <글>` 줄·빈 칸, `_screenConfirms`)으로 확인하며 쓰다 만 글이 있으면 `Ctrl+C`가 턴을 중단하므로 비키지 않고 `draft_in_box`로 기다리고(1.6.7 실측), 일하는 OmO에는 입력 칸(`omoInputBox`)이 비었을 때 글+Enter로 지금 턴의 도구 호출 뒤에 들어간다(받음은 생명 주기 humanInputRevision으로 확인하고, 끊긴 턴 뒤 OmO 대기열에 갇힌 글은 한 번 Alt+Q로 되돌려 같은 글일 때만 Enter, 못 하면 `steer_held`, P417). Claude Code에 보내는 `!` 셸 명령은 스티어링이어도 지금 턴에 넣지 않고 `shell_command`로 기다린다(대기 메시지는 hook이 없어 두 번 돌 수 있다, P445). 못 넣으면 까닭(`steerWhy`)을 보이고 턴 끝에 보낸다. 일하는 중 입력을 못 받는 세션(opencode·pi·dsh·OmO를 뺀 자체 오케스트레이션(`STEER_ORCH_KINDS`), hook 없는 Claude Code)과 done 보고·판 알림은 늘 대기열이다(일하는 워커에게 주는 워크트리 node_modules 한 줄만 스티어링, `depsFor`). 대기 중 전달은 순서·편집·취소가 된다(전달 이벤트는 취소 가능 여부 `cancellable`을 싣고, 고친 글은 다음 `delivery` 이벤트에 한 번 실린다. 보낸 에이전트는 자기 글만 `atrium cancel`·`prompt --replace`, 일의 첫 지시·판이 만든 글은 거절). 에이전트 글은 `--ttl`을 걸 수 있고, 10분(`staleHeaderMs`) 넘게 기다린 글은 늦게 들어간 글 머리 한 줄을 달고 들어가며, 15분(`stallNoticeMs`) 넘게 묶이면 보낸 세션에 한 번 알린다(`queue-notice.mjs`). 받는 쪽은 `atrium inbox`로 자기 대기 글을 꺼내 받는다. 대기열을 스티어링으로 바꾸지는 않는다(2026-12-03 사용자, P440). 단 답장은 스티어링이다: 받는 쪽 R이 지금 도는 턴 안에 보낸 쪽 S에게 보낸 에이전트 글이 S에게 들어갔으면, S의 보통 `atrium prompt`는 `--steer` 길로 넣는다(`agent-verbs.mjs` `replyOf`, 새 일·R 대기열에 남은 일 머리·`--wait`·`--raw`·`--ttl`·`--item`·`--replace`·P441 기다림은 아니고, 스티어링 못 받는 R은 대기열과 `reply.why`, S가 앞서 보낸 대기 글은 그대로, 2026-12-21 사용자) [`backend/test/reply-steer.test.mjs`]. 단 OmO가 한 턴(생명 주기 `running`, `omoRunningOf`)을 도느라 사람·에이전트 대기열 글이 15분(`stallNoticeMs`) 넘게 묶이면 맨 앞부터 하나씩 스티어링 길로 한 번 올린다(`lateSteerDue`, 늦은 글 머리 그대로, 질문 중·사람이 치는 중·판이 정확히 모르는 쓰던 글·판 글·`--raw`는 아니다). 올린 글은 보낸 쪽 15분 알림에서 빠지고 못 넣으면 알린다(2026-12-12 사용자) [`backend/test/omo-steer-late.test.mjs`].
  - 밀린 글 묶어 넣기: 받는 쪽이 풀렸을 때 판·에이전트 글이 둘 이상 이어서 기다리면 한 글로 묶어 한 턴에 넣는다(머리 한 줄 뒤 `--- 1/N ---`, 20개·24,000자까지이고 넘친 몫은 다음 턴, 2026-12-24 사용자). 한 관리자에게 done 보고 10개가 쌓여 하나마다 턴을 돌았다. 차례는 건너뛰지 않아서 묶지 않는 글을 만나면 거기서 끊는다: 사람 글, 바깥 입구 글, 명령(`/`·`!`·`--raw`), 스티어링, 고치는 중인 글, 일 머리와 하위의 첫 요청(일마다 턴과 보고가 따로다), 보낸 쪽이 `--wait`로 기다리는 글(답이 섞인다). 기록에는 글마다 따로 남고 결과는 함께 정해진다(들어감은 까닭 `packed`, 거절이면 저마다 대기열로) [`backend/test/queue-pack.test.mjs`].

## 불변식과 함정
- 묶음은 맨 앞 전달이 나르고 실제로 넣은 글은 `wireOf(d)`다. 제출·화면·기록 확인과 다시 보내기는 `d.text`가 아니라 이것을 봐야 한다. 다시 뜬 판은 `packed` 표시로 같은 묶음을 되살려 맞춘다(`_regroup`).
- 답장 스티어링 시험: 같은 밀리초에 질문과 턴 시작이 겹치면 `created_at >= startedAt` 비교가 흔들린다(시험은 몇 ms 띄운다). 가짜 판에서 하위의 onText 안에서 부모에게 prompt를 부르면 돌아오지 않는다 [`backend/test/reply-steer.test.mjs`].

## 원문 입구
- 답장 스티어링: `.atrium/records/reply-steer-u27d91a/reply-steer-record.md`
- 단위: P248, P417, P440, P441, P445
