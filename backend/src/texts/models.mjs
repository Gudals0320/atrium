// P419 atrium models 글 사전(models.mjs: 한 줄 설명, 명령의 이름 자리). ko 값은 P41·P97·P296·P363 한국어 글 그대로
export const TEXTS = {
  en: {
    namePh: '<name>',
    launcher: ({ launcher, harness }) => `launcher ${launcher} · ${harness}`,
    orch: ' · orchestrates itself (launched as a child it talks only to you and does not create child sessions)',
    startCmd: ({ cmd }) => ` · start command ${cmd}`,
    model: ({ model }) => ` · model ${model}`,
    harnessDefault: '(harness default)',
    viaGateway: ({ gateway }) => ` · via gateway (${gateway})`,
    sdk: ' · billed to API credits (the board runs it with claude -p through the board relay and uses the plan\'s monthly API credits; a person must put an API key in Settings › Launchers first; works with --model, --effort, --worktree)',
    harnessEntry: ({ label, model }) => `${label} model ${model}`,
    aliases: ({ list }) => ` (alias ${list})`,
    ccAlias: ' (Claude Code alias)',
  },
  ko: {
    namePh: '<이름>',
    launcher: ({ launcher, harness }) => `런처 ${launcher} · ${harness}`,
    orch: ' · 자체 오케스트레이션(하위로 띄우면 너하고만 말하고 하위 세션을 만들지 않는다)',
    startCmd: ({ cmd }) => ` · 실행 명령 ${cmd}`,
    model: ({ model }) => ` · 모델 ${model}`,
    harnessDefault: '(하네스 기본)',
    viaGateway: ({ gateway }) => ` · 게이트웨이 경유(${gateway})`,
    sdk: ' · API 크레딧 과금(판이 claude -p로 돌리고 판 중계기를 거친다. 요금제 월 API 크레딧을 쓴다. 사람이 설정 › 런처에 API 키를 넣어야 뜬다. --model·--effort·--worktree 함께 쓸 수 있다)',
    harnessEntry: ({ label, model }) => `${label} 모델 ${model}`,
    aliases: ({ list }) => `(별칭 ${list})`,
    ccAlias: '(Claude Code 별칭)',
  },
};
