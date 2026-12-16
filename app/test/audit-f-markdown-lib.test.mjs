// 감사 F 19: 마크다운 링크는 열 수 있는 주소(http·https)만 href로 남긴다. 열 수 없는 대상(#조각, file:, 사용자 스킴)은 브라우저 기본 링크가 되지 않아
// 가운데 누르기·새 탭으로 새지 않고, 일반 누르기·Enter·가운데 누르기 모두 공통 열기(open-link.js)를 거친다.
// Markdown.jsx를 esbuild로 바꿔 react-dom/server로 그려 본다. store.js(알림)는 대역.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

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
const { Markdown } = await import('../src/renderer/Markdown.jsx');
const { markdownHref } = await import('../src/renderer/lib/links.js');

const html = (text) => renderToStaticMarkup(React.createElement(Markdown, { text }));

test('19 열 수 없는 대상은 href를 두지 않는다(가운데 누르기가 새 탭으로 새지 않음)', () => {
  for (const raw of ['#demo', 'file:///C:/x.txt', 'javascript:alert(1)', 'vscode://open', 'relative/page']) {
    const h = html(`[sample](${raw})`);
    assert.doesNotMatch(h, /href=/, raw);
    assert.match(h, /role="link"/, raw);
    assert.match(h, /tabindex="0"/, raw);
    assert.equal(markdownHref(raw), null, raw);
  }
});

test('19 http·https는 정리한 주소로 href(복사·주소 보기는 그대로)', () => {
  assert.match(html('[x](https://example.com/a?b=1)'), /href="https:\/\/example.com\/a\?b=1"/);
  assert.equal(markdownHref('http://example.com'), 'http://example.com/');
});

test('19 가운데 누르기도 공통 열기로 간다', () => {
  const src = fs.readFileSync(new URL('../src/renderer/Markdown.jsx', import.meta.url), 'utf8');
  assert.match(src, /onAuxClick=\{[^}]*button !== 1[^}]*\}/);
  assert.match(src, /openLink\(n\.href\)/);
});
