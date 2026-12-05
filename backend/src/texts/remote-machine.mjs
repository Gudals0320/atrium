// P449: 원격 기계 세션의 안내 줄(remote/cli-remote.mjs가 판 AGY 안내문 끝에 붙여 원격 판 폴더의 AGENTS.md로 쓴다).
// 한국어 판이면 답·보고를 한국어로 하라는 문장이 여기 있다(원격 AGY 화면 글은 영어뿐이라 답 언어를 안내문으로 정한다)
export const TEXTS = {
  en: {
    remoteGuide: ({ machine }) => `This session runs on remote machine ${machine}, not on the board's PC. The atrium command here reaches the board through the board's own tunnel, and only these work: atrium me, done, item, ask, inbox, cancel, guide, know (answers come from the board PC's index, so paths in them may not exist on this machine), and atrium prompt and read to your parent, peers and role-linked sessions. You cannot launch, wake, revive or stop sessions; the board refuses the other commands.`,
  },
  ko: {
    remoteGuide: ({ machine }) => `이 세션은 판 PC가 아니라 원격 기계 ${machine}에서 돈다. 여기의 atrium 명령은 판이 연 통로로 판에 닿고, 되는 것은 atrium me, done, item, ask, inbox, cancel, guide, know(판 PC의 색인에서 답하므로 답의 경로가 이 기계에 없을 수 있다), 그리고 부모·동료·역할로 이어진 세션에 보내는 atrium prompt·read뿐이다. 세션을 띄우거나 깨우거나 되살리거나 끄지 못하고, 그 밖의 명령은 판이 거절한다. 사람에게 하는 답과 보고는 한국어로 쓴다.`,
  },
};
