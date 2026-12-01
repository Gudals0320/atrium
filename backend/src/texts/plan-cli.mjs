// P513: atrium plan CLI 글 사전(plan-cli.mjs, 하네스 bin의 lib 묶음에 들어간다: index.mjs·lang.mjs 밖의 판 모듈을 부르지 않는다).
//   CLI가 스스로 짓는 글은 세션 env ATRIUM_LANG(envLang). 레인 안내 한 줄은 판(lane-guide.mjs)도 여기서 읽는다(두 사본이 하나).
import { makeT } from './index.mjs';

export const TEXTS = {
  en: {
    guideHint: ({ cmd }) => 'How to run a lane: ' + cmd,
  },
  ko: {
    guideHint: ({ cmd }) => '굴리는 법: ' + cmd,
  },
};
export const t = makeT(TEXTS, 'plan-cli');
