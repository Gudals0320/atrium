// 넓은 코드 블록·표 확장(넓게 보기) 및 인라인 코드 정렬·헤더 분리 단위 시험 및 회귀 불변식
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { hasHorizontalOverflow, widePaneGeometry, nextWidePane, WIDE_MAX_PX } from '../src/renderer/lib/md-wide.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = 'data:text/javascript,' + encodeURIComponent('export const toast = () => {};');
registerHooks({
  resolve: (spec, ctx, next) => (spec === './store.js' && /renderer\/open-link\.js$/.test(ctx.parentURL || '') ? { url: STORE, shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) => {
    if (!url.endsWith('.jsx')) return next(url, ctx);
    const src = fs.readFileSync(fileURLToPath(url), 'utf8');
    return { format: 'module', source: esbuild.transformSync(src, { loader: 'jsx', format: 'esm', jsx: 'automatic' }).code, shortCircuit: true };
  },
});

const React = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { Markdown, MarkdownExpandContext } = await import('../src/renderer/Markdown.jsx');

test('hasHorizontalOverflow: 2px 여유(서브픽셀 오차)를 넘어야 오버플로우로 판정한다', () => {
  assert.equal(hasHorizontalOverflow(300, 300), false);
  assert.equal(hasHorizontalOverflow(302, 300), false);
  assert.equal(hasHorizontalOverflow(303, 300), true);
  assert.equal(hasHorizontalOverflow(0, 0), false);
});

test('widePaneGeometry: 4칸 뷰포트(1440px)에서 각 슬롯의 확장 폭과 왼쪽 보정 좌표를 셈한다', () => {
  // 1440 / 4 = 360, targetW = min(1392, min(round(1440*0.82)=1181, 1080)) = 1080, margin = 24
  const s0 = widePaneGeometry({ index: 0, at: 0, per: 4, viewWidth: 1440 });
  assert.deepEqual(s0, { canExpand: true, width: WIDE_MAX_PX, shiftX: 0 });

  const s1 = widePaneGeometry({ index: 1, at: 0, per: 4, viewWidth: 1440 });
  assert.deepEqual(s1, { canExpand: true, width: 1080, shiftX: -24 });
  assert.ok(360 + s1.shiftX + s1.width <= 1440 - 24);

  const s2 = widePaneGeometry({ index: 2, at: 0, per: 4, viewWidth: 1440 });
  assert.deepEqual(s2, { canExpand: true, width: 1080, shiftX: -384 });
  assert.ok(720 + s2.shiftX + s2.width <= 1440 - 24);

  // 맨 오른쪽 칸(slot 3)은 오른쪽으로 넘치지 않도록 왼쪽으로 맞춰 확장
  const s3 = widePaneGeometry({ index: 3, at: 0, per: 4, viewWidth: 1440 });
  assert.deepEqual(s3, { canExpand: true, width: 1080, shiftX: -744 });
  assert.ok(1080 + s3.shiftX >= 0, '왼쪽 경계 밖으로 나가지 않는다');
  assert.equal(1080 + s3.shiftX + s3.width, 1440 - 24);
});

test('widePaneGeometry: 중간 폭(1200px·600px), 1칸 모드, 화면 밖 슬롯 처리', () => {
  const w1200 = widePaneGeometry({ index: 3, at: 0, per: 4, viewWidth: 1200 });
  assert.equal(w1200.canExpand, true);
  assert.equal(w1200.width, 984);
  assert.equal(900 + w1200.shiftX + w1200.width, 1200 - 24);

  const w600 = widePaneGeometry({ index: 1, at: 0, per: 2, viewWidth: 600 });
  assert.equal(w600.canExpand, true);
  assert.equal(w600.width, 492);
  assert.equal(300 + w600.shiftX + w600.width, 600 - 24);

  // 1칸 모드(per=1)는 칸 확장 불가(모달로 폴백)
  assert.equal(widePaneGeometry({ index: 0, at: 0, per: 1, viewWidth: 400 }).canExpand, false);
  // 화면 밖 슬롯은 확장 불가
  assert.equal(widePaneGeometry({ index: 4, at: 0, per: 4, viewWidth: 1440 }).canExpand, false);
  assert.equal(widePaneGeometry({ index: 0, at: 2, per: 4, viewWidth: 1440 }).canExpand, false);
});

test('nextWidePane: 열기·토글·닫기·다른 세션 포커스·이동·동기화 상태 전이', () => {
  let st = null;
  // 토글로 열기
  st = nextWidePane(st, { type: 'toggle', id: 's1', blockKey: 'c:0' });
  assert.deepEqual(st, { id: 's1', blockKey: 'c:0' });
  // 같은 세션 포커스는 유지
  st = nextWidePane(st, { type: 'focus', id: 's1' });
  assert.deepEqual(st, { id: 's1', blockKey: 'c:0' });
  // 다른 세션 포커스 시 자동 복귀
  st = nextWidePane(st, { type: 'focus', id: 's2' });
  assert.equal(st, null);

  // 열기 → 같은 칸 토글 시 닫힘
  st = nextWidePane(null, { type: 'open', id: 's2', blockKey: 't:1' });
  assert.deepEqual(st, { id: 's2', blockKey: 't:1' });
  assert.equal(nextWidePane(st, { type: 'toggle', id: 's2', blockKey: 't:1' }), null);

  // 다른 칸 토글 시 해당 칸으로 전환
  assert.deepEqual(nextWidePane(st, { type: 'toggle', id: 's3', blockKey: 'c:2' }), { id: 's3', blockKey: 'c:2' });

  // 올가미 드래그/슬라이드(move) 또는 close 시 자동 복귀
  assert.equal(nextWidePane(st, { type: 'move' }), null);
  assert.equal(nextWidePane(st, { type: 'close' }), null);

  // sync: 보이는 범위([at, at+per)) 안이고 per > 1이면 유지, 아니면 복귀
  assert.deepEqual(nextWidePane(st, { type: 'sync', ids: ['s1', 's2', 's3'], at: 0, per: 3 }), st);
  assert.equal(nextWidePane(st, { type: 'sync', ids: ['s1', 's2', 's3'], at: 0, per: 1 }), null);
  assert.equal(nextWidePane(st, { type: 'sync', ids: ['s1', 's3'], at: 0, per: 2 }), null);
  assert.equal(nextWidePane(st, { type: 'sync', ids: ['s1', 's2', 's3', 's4'], at: 2, per: 2 }), null);
});

test('Markdown.jsx: 코드 블록 헤더 바 분리, 표 래퍼, 확장 컨텍스트 렌더링', () => {
  const md = '인라인 `code` 정렬\n\n```js\nconst x = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |';
  const h = renderToStaticMarkup(React.createElement(Markdown, { text: md }));
  assert.match(h, /<code>code<\/code>/);
  assert.match(h, /class="mt-md-code-wrap"[\s\S]*class="mt-md-code-head"[\s\S]*class="mt-md-lang">js<\/span>[\s\S]*class="mt-md-copy/);
  assert.match(h, /class="mt-md-table-wrap"[\s\S]*class="mt-md-table-scroll"[\s\S]*<table>/);

  // 확장 중인 블록(activeKey 일치)은 원래대로 버튼(data-action="md-expand")을 표시하고, 다른 메시지(scopeKey 다름)에는 충돌하지 않는다
  const hWide = renderToStaticMarkup(
    React.createElement(
      MarkdownExpandContext.Provider,
      { value: { expanded: true, activeKey: 'm1:c:1', toggle: () => {} } },
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Markdown, { text: md, scopeKey: 'm1' }),
        React.createElement(Markdown, { text: md, scopeKey: 'm2' }),
      ),
    ),
  );
  assert.equal((hWide.match(/data-action="md-expand"/g) || []).length, 1, '같은 칸의 다른 메시지 블록과 activeKey가 충돌하지 않는다');
});

test('불변식: ko·en 사전 키, read.css 공용 스타일(모바일 포함), my-talks.css 움직임 줄이기', () => {
  for (const dict of [ko, en]) {
    for (const k of ['copy', 'copied', 'expand', 'collapse', 'wrap', 'nowrap', 'code', 'table']) {
      assert.ok(dict.markdown && typeof dict.markdown[k] === 'string' && dict.markdown[k].length > 0, `markdown.${k}`);
    }
  }
  const readCss = fs.readFileSync(path.join(ROOT, 'src/renderer/read.css'), 'utf8');
  assert.match(readCss, /\.rv-ans\s+code\s*\{[^}]*vertical-align:/);
  assert.match(readCss, /\.rv-ans\s+code\s*\{[^}]*box-decoration-break:\s*clone/);
  assert.match(readCss, /\.rv-ans\s+pre\s+code\s*\{[^}]*vertical-align:\s*baseline/);
  assert.match(readCss, /\.rv-ans\s+\.mt-md-code-head\b/);
  assert.match(readCss, /\.rv-ans\s+\.mt-md-table-scroll\b/);
  assert.match(readCss, /\.mt-md-wide-bg\b/);
  assert.match(readCss, /\.mt-md-wide-body\s*>\s*pre\.mt-md-code\.wrap\b/);

  const talksCss = fs.readFileSync(path.join(ROOT, 'src/renderer/my-talks.css'), 'utf8');
  assert.match(talksCss, /\.mt-tk-pane\.wide\b/);
  assert.match(talksCss, /\.mt-tk-unexpand\b/);
  assert.match(talksCss, /html\[data-work-light="off"\]\s+\.mt-tk-pane/);
  assert.match(talksCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.mt-tk-pane\s*\{\s*transition:\s*none;/);

  // QA 1라운드 회귀 불변식(F1·F2·F3): DocViewer(9500) 위 z-index, Records·ConvoJump 모달 가드, MemoNode onDoubleClick 차단
  const zMatch = readCss.match(/\.mt-md-wide-bg\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(zMatch && Number(zMatch[1]) > 9500, 'WideModal z-index는 DocViewer(9500)보다 높아야 한다');
  const recordsJsx = fs.readFileSync(path.join(ROOT, 'src/renderer/Records.jsx'), 'utf8');
  assert.match(recordsJsx, /querySelector\('\[data-role="md-wide-modal"\]'\)/);
  const convoJumpJsx = fs.readFileSync(path.join(ROOT, 'src/renderer/ConvoJump.jsx'), 'utf8');
  assert.match(convoJumpJsx, /querySelector\('\[data-role="md-wide-modal"\]'\)/);
  assert.match(convoJumpJsx, /closest\('\[data-role="md-wide-modal"\]'\)/);
  const markdownJsx = fs.readFileSync(path.join(ROOT, 'src/renderer/Markdown.jsx'), 'utf8');
  assert.match(markdownJsx, /data-role="md-wide-modal"[\s\S]*onDoubleClick=\{stop\}/);
});
