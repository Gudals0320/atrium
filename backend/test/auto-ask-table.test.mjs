// 회귀 시험: auto-ask.mjs 규칙 폴백의 유니코드 박스-드로잉 표·구분선 및 선행 | 없는 GFM 표 필터링.
// 표본은 모두 지어낸 글이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findQuestion, findAsk, findProceed, findAsks, isTableOrRule } from '../src/auto-ask.mjs';

test('isTableOrRule: 빈 줄, 기존 표·ASCII 구분선, 박스-드로잉 표·구분선, 선행 | 없는 GFM 표를 거른다', () => {
  const ruled = [
    '',
    '   ',
    '| 항목 | 설명 |',
    '---',
    '***',
    '___',
    '────────── 구분 │ 무엇인가 │ 실행 파일 │ 용도',
    '──────────────────────────┼──────────────────────┼──────',
    '══════════╪══════════╪══════════',
    '─ ─ ─',
    '── + ──',
    '데모 앱 │ 추가 기능 │ run-demo.bat │ 실행',
    '항목 │ 설명',
    '─ 구분 │ 무엇인가',
    '구분 | 무엇인가 | 실행 파일 | 용도',
    '---|---|---|---',
    ':--- | :---: | ---:',
    '앱 | 도구 | demo.bat | 확인용',
  ];
  for (const l of ruled) assert.equal(isTableOrRule(l), true, `걸러야 함: ${l}`);

  const kept = [
    '지금 당장 실행해 드릴까요?',
    'A | B 중 어떤 걸로 할까요?',
    'A | B | C 중 어떤 걸로 할까요?',
    'A | B | C 중에서 골라 주세요.',
    '파이프 명령 `a | b | c`를 바꿀까요?',
    '명령 `cat a | grep b | wc -l` 결과를 정리했습니다.',
    '구분선 `───`를 빼고 출력할까요?',
    '`─`와 `│` 문자를 필터링하도록 고쳤습니다.',
    '- **방식**: A | B | C',
    'A | B 중 확인해 주시면 진행하겠습니다.',
    '아래 설정으로 바로 띄울 수 있습니다.',
  ];
  for (const l of kept) assert.equal(isTableOrRule(l), false, `남겨야 함: ${l}`);
});

test('유니코드 박스-드로잉 표 바로 뒤에 질문이 올 때 context가 표·구분선으로 오염되지 않는다', () => {
  // 표만 있고 설명 문단이 없을 때 → context는 null
  const tableOnly = [
    '────────── 구분 │ 무엇인가 │ 실행 파일 │ 용도',
    '──────────────────────────┼──────────────────────┼────────────┼──────',
    '데모 앱 │ 워크시트 추가 기능 │ run-demo.bat │ 화면 실행',
    '',
    '지금 당장 이 PC에서 run-demo.bat을 실행해 화면이 뜨는 모습을 바로 띄워 드릴까요?',
  ].join('\n');
  const q1 = findQuestion(tableOnly);
  assert.ok(q1);
  assert.equal(q1.question, '지금 당장 이 PC에서 run-demo.bat을 실행해 화면이 뜨는 모습을 바로 띄워 드릴까요?');
  assert.equal(q1.context, null);

  // 표 위에 실제 설명 문단이 있을 때 → 표를 건너뛰고 위 설명 문단을 context로 잡는다
  const withAbove = [
    '빌드 산출물과 실행 스크립트를 모두 준비해 두었습니다.',
    '',
    '────────── 구분 │ 무엇인가 │ 실행 파일 │ 용도',
    '──────────────────────────┼──────────────────────┼────────────┼──────',
    '데모 앱 │ 워크시트 추가 기능 │ run-demo.bat │ 화면 실행',
    '',
    '지금 당장 이 PC에서 run-demo.bat을 실행해 화면이 뜨는 모습을 바로 띄워 드릴까요?',
  ].join('\n');
  const q2 = findQuestion(withAbove);
  assert.ok(q2);
  assert.equal(q2.context, '빌드 산출물과 실행 스크립트를 모두 준비해 두었습니다.');

  // 표 아래·질문 위에 실제 설명 문단이 있을 때 → 아래 설명 문단을 context로 잡는다
  const withBelow = [
    '────────── 구분 │ 무엇인가 │ 실행 파일 │ 용도',
    '──────────────────────────┼──────────────────────┼────────────┼──────',
    '데모 앱 │ 워크시트 추가 기능 │ run-demo.bat │ 화면 실행',
    '',
    '현재 환경에서는 별도 설치 없이 바로 띄울 수 있습니다.',
    '',
    '지금 당장 실행해 드릴까요?',
  ].join('\n');
  const q3 = findQuestion(withBelow);
  assert.ok(q3);
  assert.equal(q3.context, '현재 환경에서는 별도 설치 없이 바로 띄울 수 있습니다.');

  // 2열 박스 표(세로선 1개)도 건너뛰고 위 설명을 잡는다
  const twoCol = [
    '설정을 아래처럼 바꿨습니다.',
    '',
    '항목 │ 값',
    '─────┼─────',
    '포트 │ 47800',
    '',
    '이대로 적용할까요?',
  ].join('\n');
  const q4 = findQuestion(twoCol);
  assert.ok(q4);
  assert.equal(q4.context, '설정을 아래처럼 바꿨습니다.');
});

test('선행 | 없는 GFM 표 뒤에 질문이 올 때 context가 오염되지 않는다', () => {
  const gfmOnly = [
    '구분 | 무엇인가 | 실행 파일 | 용도',
    '---|---|---|---',
    '데모 앱 | 추가 기능 | run-demo.bat | 화면 실행',
    '',
    '지금 바로 실행해 볼까요?',
  ].join('\n');
  const q1 = findQuestion(gfmOnly);
  assert.ok(q1);
  assert.equal(q1.question, '지금 바로 실행해 볼까요?');
  assert.equal(q1.context, null);

  const gfmWithProse = [
    '실행 파일 구성을 표로 정리해 두었습니다.',
    '',
    '구분 | 무엇인가 | 실행 파일 | 용도',
    '---|---|---|---',
    '데모 앱 | 추가 기능 | run-demo.bat | 화면 실행',
    '',
    '지금 바로 실행해 볼까요?',
  ].join('\n');
  const q2 = findQuestion(gfmWithProse);
  assert.ok(q2);
  assert.equal(q2.context, '실행 파일 구성을 표로 정리해 두었습니다.');

  // findProceed(parasOf 경로)도 표를 건너뛰어 정상 맥락을 잡는다
  const proceedAfterTable = [
    '변경 사항을 정리해 두었습니다.',
    '',
    '구분 | 대상 | 결과',
    '---|---|---',
    '엔진 | auto-ask | 표 필터링',
    '',
    '확인해 주시면 PR을 올리겠습니다.',
  ].join('\n');
  const p = findProceed(proceedAfterTable, 'ko');
  assert.ok(p);
  assert.equal(p.context, '변경 사항을 정리해 두었습니다.');
});

test('파이프 1개 선택 질문이나 인라인 코드 안 파이프 질문은 오탐으로 버리지 않는다', () => {
  const q1 = findAsk('A | B 중 어떤 걸로 할까요?');
  assert.ok(q1);
  assert.equal(q1.kind, 'decide');
  assert.equal(q1.question, 'A | B 중 어떤 걸로 할까요?');

  const q2 = findAsk('A | B | C 중 어떤 걸로 할까요?');
  assert.ok(q2);
  assert.equal(q2.kind, 'decide');
  assert.equal(q2.question, 'A | B | C 중 어떤 걸로 할까요?');

  const q3 = findAsk('파이프라인 `a | b | c`를 그대로 유지할까요?');
  assert.ok(q3);
  assert.equal(q3.kind, 'decide');
  assert.equal(q3.question, '파이프라인 `a | b | c`를 그대로 유지할까요?');

  // 인라인 코드 안 파이프 2개 이상인 설명 문장도 정상 맥락으로 유지된다
  const q4 = findAsks('기존 명령 `a | b | c`의 출력을 캐시하도록 고쳤습니다.\n\n이대로 반영할까요?');
  assert.equal(q4.length, 1);
  assert.equal(q4[0].context, '기존 명령 a | b | c의 출력을 캐시하도록 고쳤습니다.');

  // 인라인 코드 안 박스-드로잉 문자가 든 질문·맥락도 오탐으로 버리지 않는다
  const q5 = findAsk('구분선 `───`를 빼고 출력할까요?');
  assert.ok(q5);
  assert.equal(q5.question, '구분선 `───`를 빼고 출력할까요?');

  const q6 = findQuestion('구분선 `──`와 `│` 처리를 고쳤습니다.\n\n이대로 적용할까요?');
  assert.ok(q6);
  assert.equal(q6.context, '구분선 ──와 │ 처리를 고쳤습니다.');
});

test('contextOf 방어: 같은 줄 앞 문장에 박스-드로잉 조각이 섞여도 why로 내려오지 않는다', () => {
  // 줄 자체에 박스-드로잉 3연속 또는 가로+세로선 표 조각이 있으면 줄 전체가 걸러진다
  const q1 = findQuestion('────────── 요약 │ 항목. 지금 당장 실행할까요?');
  const q2 = findQuestion('── 요약 │ 항목. 지금 당장 실행할까요?');
  assert.equal(q1, null);
  assert.equal(q2, null);

  // 줄 필터는 통과했지만 앞 문장에 2연속 박스 조각이 남은 경우 contextOf가 걸러낸다
  const q3 = findQuestion('── 구분. 지금 당장 실행할까요?');
  assert.ok(q3);
  assert.equal(q3.question, '지금 당장 실행할까요?');
  assert.equal(q3.context, null);
});
