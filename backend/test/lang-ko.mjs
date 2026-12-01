// P513: 옛 한국어 단언을 지키는 시험은 이 모듈을 맨 먼저 부른다: atrium 명령(plan-cli.mjs 등)이 env ATRIUM_LANG을 읽는 기본 언어를 ko로(세션 env와 같은 길).
//   en 쪽 단언은 p513 시험에 있다. 다른 import보다 먼저 와야 한다(PLAN_HELP처럼 모듈을 읽을 때 정하는 글이 있다)
process.env.ATRIUM_LANG = 'ko';
