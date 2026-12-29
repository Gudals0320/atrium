// 사람 글이 할 일 카드의 답인지 규칙으로 가릴 때 쓰는 낱말(card-answer.mjs). 판 언어와 상관없이 두 말을 모두 본다.
// 값은 빈칸으로 나눈 목록이고, 견줄 때는 빈칸·문장부호를 뺀 소문자다("go ahead" → goahead). 뜻이 갈리는 말(확인, 됐어, 고마워)은 넣지 않는다: 봇이 본다.
export const TEXTS = {
  en: {
    yes: 'yes y yep yeah yup ok okay sure go goahead goforit proceed doit dothat lgtm approved approve agreed yesplease pleasedo soundsgood continue goon please',
    no: 'no n nope dont donot stop hold holdoff cancel notnow nothanks dontdoit',
    ok: 'works itworks done checked confirmed verified looksgood itlooksgood allgood passed',
    fail: 'fails failed itfails itfailed broken doesntwork itdoesntwork doesnotwork itdoesnotwork notworking',
    did: 'done didit finished completed idid ididit alldone',
    open: '\\b(?:which|what|who|whom|whose|when|where|why|how|or|either|tell|give|choose|pick|name|enter|provide)\\b', // 네·아니오로 답할 수 없는 물음(정규식)
    yesNo: '(?:^|[.!:,;]\\s*)(?:ok(?:ay)? to|(?:shall|should|can|may|could|do|does|is|are|will|would) (?:we|i|you|it|this|that|the))\\b', // 네·아니오로 묻는 꼴(정규식)
    num: '(?:option|no\\.?|number)\\s*', // 번호 앞말(정규식)
    numTail: '',
    askBack: 'but what is this?', // 봇에 주는 예시(되물음, 짧은 네·아니오)
    shortYes: 'yes',
    shortNo: 'no',
  },
  ko: {
    yes: '네 넵 넹 예 응 그래 그래요 좋아 좋아요 좋습니다 오케이 ㅇㅇ ㅇㅋ ㄱㄱ 고고 진행 진행해 진행해줘 진행해라 진행하자 진행하세요 진행해주세요 진행시켜 그렇게해 그렇게해줘 그렇게하자 그렇게하세요 그렇게해주세요 그렇게진행해 그렇게진행해줘 그대로해 그대로해줘 그대로진행 그대로진행해 그대로진행해줘 이대로진행해 이대로진행해줘 해 해줘 해주세요 하자 승인 승인해 승인할게 계속해 계속해줘 계속진행해 계속진행해줘 맞아 맞아요 맞습니다',
    no: '아니 아니오 아니요 아뇨 ㄴㄴ 하지마 하지마세요 하지말자 하지말아줘 보류 보류해 보류해줘 보류하자 멈춰 취소 취소해 취소해줘',
    ok: '됐다 됐습니다 된다 됩니다 잘돼 잘돼요 잘된다 잘됩니다',
    fail: '안돼 안돼요 안됨 안된다 안됩니다 안됐다 안됐어 안됐어요 안됐습니다 실패 실패했어 실패했습니다',
    did: '했어 했어요 했습니다 했음 다했어 다했습니다 완료 완료했어 완료했습니다 끝냈어 끝냈습니다',
    open: '어떤|어느|어떻게|어디|무엇|무슨|뭐|뭘|몇|언제|누구|누가|왜|얼마|아니면|또는|혹은|말까|둘 중|셋 중|가운데|알려|정해|골라|고르|선택|적어|말해|말씀',
    yesNo: '[가-힣](?:까요|까|나요|가요)(?=\\s*(?:[?？.,!]|$))',
    num: '',
    numTail: '번(?:으로|이요|요|이야|이에요|안)?',
    askBack: '근데 이게 뭔데?',
    shortYes: '네',
    shortNo: '아니',
  },
};
