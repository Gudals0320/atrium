// 감사 F 15: 원격 기계 세션의 터미널 글 속 경로는 이 PC의 같은 이름 파일로 잇지 않는다(OSC 8 file: 링크와 같은 규칙, ui.md 7.2).
// term-links.js를 가짜 터미널·창(window.mt 대역)에 붙여 본다. store.js(알림)는 대역으로 바꾼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const toasts = [];
globalThis.__storeStub = { toast: (m) => toasts.push(m) };
const STORE = 'data:text/javascript,' + encodeURIComponent('export const toast = (...a) => globalThis.__storeStub.toast(...a); export const getState = () => ({}); export const subscribe = () => () => {};');
registerHooks({ resolve: (spec, ctx, next) => (spec === './store.js' && /renderer\/(term-links|open-link)\.js$/.test(ctx.parentURL || '') ? { url: STORE, shortCircuit: true } : next(spec, ctx)) });

const calls = { stat: 0, open: [] };
globalThis.window = {
  mt: { pathStat: async (list) => { calls.stat++; return list.map(() => 'file'); }, pathOpen: async (req) => { calls.open.push(req); return { ok: true }; }, pathHome: async () => 'C:\\Users\\u' },
  addEventListener() {}, removeEventListener() {},
};
const { attachTermLinks } = await import('../src/renderer/term-links.js');

// 한 줄짜리 가짜 xterm
function fakeTerm(text) {
  const cell = (ch) => ({ getChars: () => ch, getWidth: () => 1 });
  const line = { isWrapped: false, getCell: (x) => cell(text[x] || ' ') };
  let provider = null;
  const term = { cols: Math.max(80, text.length), options: {}, buffer: { active: { getNullCell: () => ({}), getLine: (i) => (i === 0 ? line : undefined) } }, registerLinkProvider: (p) => { provider = p; return { dispose() {} }; }, _core: {} };
  return { term, links: () => new Promise((res) => provider.provideLinks(1, (l) => res(l || []))) };
}
const host = { addEventListener() {}, removeEventListener() {} };
const ctrl = { ctrlKey: true, button: 0 };

test('15 원격 기계 세션: 글 속 경로에 밑줄을 치지 않고 PC 경로를 묻지도 열지도 않는다', async () => {
  calls.stat = 0; calls.open.length = 0;
  const t = fakeTerm('open C:\\work\\notes.txt or https://example.com/x');
  attachTermLinks(t.term, host, { pathBases: () => ['C:\\work'], isRemote: () => true });
  const links = await t.links();
  assert.deepEqual(links.filter((l) => l.mtPath), [], '경로 링크 없음');
  assert.equal(calls.stat, 0, '이 PC 경로를 묻지 않는다');
  assert.deepEqual(links.map((l) => l.text), ['https://example.com/x'], 'http 주소 링크는 그대로');
});

test('15 이 PC 세션은 예전처럼 경로 링크를 열고, 그사이 원격으로 바뀐 노드의 링크는 알림만 낸다', async () => {
  calls.stat = 0; calls.open.length = 0; toasts.length = 0;
  let remote = false;
  const t = fakeTerm('open C:\\work\\notes.txt');
  attachTermLinks(t.term, host, { pathBases: () => ['C:\\work'], isRemote: () => remote });
  const links = (await t.links()).filter((l) => l.mtPath);
  assert.equal(links.length, 1);
  assert.equal(links[0].text, 'C:\\work\\notes.txt');
  links[0].activate(ctrl);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.open.length, 1);
  remote = true;
  links[0].activate({ ...ctrl, button: 1 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.open.length, 1, '원격이면 열지 않는다');
  assert.equal(toasts.length, 1);
});

test('OSC 8 링크: 하네스가 주소에 넣은 ")에"는 떼고 연다. 이름 붙인 링크의 주소는 그대로', () => {
  const opened = [];
  globalThis.window.open = (u) => { opened.push(u); };
  const text = 'see (https://localhost:8754/)에 or 여기';
  const t = fakeTerm(text);
  attachTermLinks(t.term, host, {});
  const range = (s) => ({ start: { x: text.indexOf(s) + 1, y: 1 }, end: { x: text.indexOf(s) + s.length, y: 1 } });
  t.term.options.linkHandler.activate(ctrl, 'https://localhost:8754/)에', range('https://localhost:8754/)에'));
  t.term.options.linkHandler.activate(ctrl, 'https://example.com/wiki/나는', range('여기'));
  assert.deepEqual(opened, ['https://localhost:8754/', 'https://example.com/wiki/' + encodeURIComponent('나는')]);
});
