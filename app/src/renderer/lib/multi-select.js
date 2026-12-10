// 여러 개 고르기(Canvas.jsx)의 순수 함수(단위 시험 test/multi-select-lib.test.mjs).

// Ctrl+끌기가 고르기 상자가 되는 곳: 빈 판과 영역 바탕(리포 영역·워크트리 상자·묶음 테두리)뿐이다.
// React Flow는 고르기 키를 누른 채 노드 위에서 눌러도 상자를 시작하고 누르기를 삼킨다(노드 끌기·터미널 Ctrl+누르기 링크가 막힌다).
// 그래서 Ctrl만 누르고(Shift 없이) 이런 노드 위에서 누르면 그 노드에 nokey를 잠깐 달아 상자를 막는다. Shift+끌기는 예전처럼 어디서나 상자다
export const BOX_NODE_TYPES = new Set(['region', 'wtarea', 'wsgroup', 'wtbox']);
export const ctrlNoBox = ({ ctrl, shift, nodeType }) => !!ctrl && !shift && !!nodeType && !BOX_NODE_TYPES.has(nodeType);

