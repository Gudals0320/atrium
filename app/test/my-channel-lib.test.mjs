// 내 채널 시험(창): 사람이 손으로 고른 세션의 ★가 판 카드 머리줄(이름 바로 옆)·멀리 얼굴(줄 왼쪽)·세션 맵 카드(이름 줄 오른쪽 끝·멀리 타일)에 붙고,
// 휴대폰 맵(줄 → liveFromRow → cardFacts)에도 같은 값이 가며, 휴대폰 맵 CSS(css-pick)가 ★ 모양을 골라 간다.
// 불변식: 휴대폰 묶음은 styles.css를 읽지 않는다(P391·P356) → ★ 규칙은 .mt-sm-ch로도 적혀 mobilemap.css에 들어간다.
//         CSS 클래스 이름이 겹치면 휴대폰 목록이 깨졌다(P97·P101) → ★ 클래스는 이 기능 블록에서만 정의한다.
//         ★ 자체에는 테두리·빛·떠 있는 이름표가 없다(사람 결정: 인라인).
//         L5(사람 결정, 목업 5 중): 터미널이 아닌 얼굴(최대 줌아웃 틀·요약·middle·잠듦)에만 박스 왼쪽 금색 띠 + 왼쪽에서 번지는 은은한 금빛.
//           터미널 얼굴(face-close)에는 없다. 노드의 box-shadow·outline·가상 요소(선택·작업·기다림 둘레)는 건드리지 않고 배경 그림으로만 그린다.
//           휴대폰 맵 CSS(css-pick MAP_KEEP)에는 들어가지 않는다(세션 맵은 그대로).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { liveFromRow } from '../src/renderer/lib/mobile-map.js';
import { pickCss, MAP_KEEP } from '../scripts/css-pick.mjs';
import { rowOf } from '../../backend/src/phone.mjs';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = path.join(ROOT, 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');

async function bundle(entry) {
  // 묶음 밖(react·react-dom)은 app/node_modules에서 읽도록 결과를 app 아래 임시 폴더에 둔다
  const base = path.join(ROOT, 'node_modules', '.cache'); fs.mkdirSync(base, { recursive: true });
  const out = fs.mkdtempSync(path.join(base, 'mych-'));
  const file = path.join(out, 'm.mjs');
  await esbuild.build({ stdin: { contents: entry, resolveDir: R, loader: 'jsx' }, outfile: file, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.js': 'jsx' }, logLevel: 'silent', external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/server'], define: { 'process.env.NODE_ENV': '"production"' } });
  return { mod: await import(pathToFileURL(file).href), done: () => fs.rmSync(out, { recursive: true, force: true }) };
}

test('사전: 내 채널 단추 말은 ko·en 둘 다', () => {
  for (const L of [ko, en]) for (const k of ['menu', 'menuHint', 'star']) assert.ok(L.channel && typeof L.channel[k] === 'string' && L.channel[k].length > 0, k);
});

test('휴대폰 줄 → liveFromRow → 카드 사실: 켜진 세션만 channel', async () => {
  const { mod, done } = await bundle("export { cardFacts } from './MapCard.jsx';");
  try {
    const t = (k) => k;
    const base = { sessionId: 's1', name: 'head', state: 'ready', kind: 'claude', workspaceKey: 'w', createdAt: 1, lastActivityAt: 1 };
    const on = liveFromRow(rowOf({ ...base, channel: true })), off = liveFromRow(rowOf(base));
    assert.equal(on.channel, true); assert.equal(off.channel, undefined);
    const n = { id: 'n1', sessionId: 's1', name: 'head', agentKind: 'claude', state: 'ready' };
    assert.equal(mod.cardFacts(n, on, null, 'rest', t, 2).channel, true);
    assert.equal(mod.cardFacts(n, off, null, 'rest', t, 2).channel, false);
    assert.equal(mod.cardFacts(n, null, null, 'rest', t, 2).channel, false, '살아 있는 값이 없으면 꺼짐');
  } finally { done(); }
});

test('세션 맵 카드: ★는 이름 줄(c1) 오른쪽 끝과 멀리 타일 이름 뒤에만, 꺼지면 없음', async () => {
  const { mod, done } = await bundle("import { createElement } from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { Card, cardFacts } from './MapCard.jsx'; export { createElement, renderToStaticMarkup, Card, cardFacts };");
  try {
    const { createElement, renderToStaticMarkup, Card, cardFacts } = mod;
    const t = (k) => k;
    const n = { id: 'n1', sessionId: 's1', name: 'head', agentKind: 'claude', state: 'ready' };
    const html = (channel) => renderToStaticMarkup(createElement(Card, { id: 'n1', b: { x: 0, y: 0, w: 200, h: 90, node: n, ws: 'w' }, f: cardFacts(n, { sessionId: 's1', state: 'ready', channel }, null, 'rest', t, 2), tier: 'rest', lead: false, tagged: false, onTag() {}, onOpen() {}, onHover() {}, t }));
    const on = html(true), off = html(false);
    assert.equal((on.match(/data-role="channel-star"/g) || []).length, 2, '보통 사실 줄 하나 + 멀리 타일 하나');
    assert.ok(!/channel-star/.test(off), '꺼지면 ★ 없음');
    const c1 = on.slice(on.indexOf('class="c1"'), on.indexOf('class="c2"'));
    assert.ok(/mt-sm-ch/.test(c1) && c1.lastIndexOf('channel-star') > c1.indexOf('data-role="ta-state"'), '이름 줄 끝(상태 뒤, 오른쪽)');
    const tn = on.slice(on.indexOf('class="tn"'), on.indexOf('class="ts"'));
    assert.ok(tn.indexOf('head') < tn.indexOf('channel-star'), '멀리 타일은 이름 뒤(오른쪽)');
    assert.ok(!/channel-(border|glow|pin|label)/.test(on), '테두리·빛·이름표 없음');
  } finally { done(); }
});

test('판 카드: 머리줄은 이름 바로 옆, 틀(최대 줌아웃)·요약·잠듦 얼굴은 줄 왼쪽, 메뉴는 체크 항목', () => {
  const src = read('SessionNode.jsx');
  const at = (a, b) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)); };
  const head = at('function Header(', '// P296: 자체 오케스트레이션');
  assert.ok(head.indexOf('data-role="node-name"') < head.indexOf('mt-node-ch') && head.indexOf('mt-node-ch') < head.indexOf('<MachineChip'), '이름(·주소) 바로 뒤, 다른 칩보다 앞');
  const frame = at('function FrameFace(', 'function AskCallout(');
  assert.ok(frame.indexOf('mt-frame-ch') > 0 && frame.indexOf('mt-frame-ch') < frame.indexOf('<KindIcon'), '틀 얼굴 줄 맨 왼쪽(하네스 아이콘 앞)');
  const far = at('function FarFace(', '// P10: 아주 멀리서');
  assert.ok(far.indexOf('mt-far-ch') > 0 && far.indexOf('mt-far-ch') < far.indexOf('mt-far-nm'), '요약 얼굴 이름 줄 왼쪽');
  const sleep = at('function SleepFace(', 'const IDLE_DIM_MS');
  assert.ok(sleep.indexOf('mt-sleep-ch') > 0 && sleep.indexOf('mt-sleep-ch') < sleep.indexOf('mt-sleep-moon'), '잠든 얼굴 머리 왼쪽');
  const menu = at('function NodeMenu(', '// P21(D4): 잠든 노드의 요약 얼굴');
  assert.ok(/type="checkbox" data-action="channel-toggle" checked=\{!!s\.channel\}/.test(menu) && /'session\.channel', \{ session: s\.sessionId, on: e\.target\.checked \}/.test(menu), '⋯ 메뉴 체크 항목이 session.channel을 부른다');
  assert.ok(/menu-channel/.test(read('Sidebar.jsx')) && /'session\.channel'/.test(read('Sidebar.jsx')), '사이드바 세션 메뉴도');
});

test('CSS: ★는 은은한 노랑 토큰, 휴대폰 맵 CSS가 ★ 모양을 골라 가고, 클래스는 이 블록에서만 정의한다', () => {
  assert.match(read('tokens.css'), /--channel-star: #f3d36b;/);
  const css = read('styles.css');
  const picked = pickCss(css, MAP_KEEP);
  assert.match(picked, /\.mt-sm-ch \{[^}]*color: var\(--channel-star/, '휴대폰 맵: ★ 색');
  assert.match(picked, /\.mt-sm-ch svg \{[^}]*fill: currentColor/, '휴대폰 맵: ★ 그림 채우기');
  assert.match(picked, /\.mt-ta-full \.c1 \.mt-sm-ch \{[^}]*margin-left: auto/, '휴대폰 맵: 이름 줄 오른쪽 끝');
  for (const f of ['styles.css', 'phone.css', 'mobile.css', 'sidebar.css']) {
    const rules = read(f).split('}').filter((r) => /\.mt-(ch-star|sm-ch|node-ch|far-ch|frame-ch|sleep-ch|menu-ch)\b/.test(r));
    if (f !== 'styles.css') assert.equal(rules.length, 0, f + '에는 ★ 규칙이 없다(이름 겹침 없음)');
    for (const r of rules) assert.ok(!/(border|box-shadow|outline|filter)\s*:/.test(r.split('{')[1] || ''), '★에 테두리·빛 없음: ' + r.trim().slice(0, 60));
  }
  assert.match(css, /\.mt-far-name > \.mt-ch-star, \.mt-sleep-head > \.mt-ch-star \{ flex: none;/, '요약·잠듦 얼굴의 ★는 줄어 잘리지 않는다(이름이 먼저 잘림)');
});

test('L5 마크업: 내 채널이면 노드 뿌리에 chan, 띠·금빛 칸은 터미널이 아닌 얼굴의 몸통 맨 앞에만', () => {
  const src = read('SessionNode.jsx');
  const i = src.indexOf('function SessionNodeInner(');
  const inner = src.slice(i, src.indexOf('function IconRename(', i));
  assert.match(inner, /\$\{s\.channel \? ' chan' : ''\}/, '뿌리 클래스 chan');
  assert.match(inner, /data-channel=\{s\.channel \? '1' : undefined\}/);
  const fx = inner.match(/\{([^{}]*)&& <span className="mt-chan-fx" data-role="channel-fx" aria-hidden="true" \/>\}/);
  assert.ok(fx, '전용 칸 하나');
  assert.equal(fx[1].trim(), "s.channel && face !== 'close'", '켜진 세션의 터미널 아닌 얼굴에만');
  const body = inner.indexOf('className={`mt-node-body');
  assert.ok(body > 0 && inner.indexOf('mt-chan-fx') > body && inner.indexOf('mt-chan-fx') < inner.indexOf('<NodeBoundary'), '몸통 안 얼굴 내용보다 앞(내용 아래에 깔린다)');
  assert.equal((src.match(/mt-chan-fx/g) || []).length, 1, '다른 곳에서는 그리지 않는다');
});

test('L5 CSS: 띠(--channel-star, 화면 3px 이상)·금빛(.14 → 70%)은 배경 그림으로만, 터미널 얼굴 제외, 휴대폰 맵 CSS 밖', () => {
  const css = read('styles.css');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((r) => r.trim()).filter((r) => /mt-chan-fx|\.mt-node\.chan\b|--chan-(band|fx)/.test(r.split('{')[0] || ''));
  assert.equal(rules.length, 3, rules.join(' | '));
  const sel = (r) => r.split('{')[0].trim(), body = (r) => r.split('{')[1] || '';
  const def = rules.find((r) => sel(r) === '.mt-node.chan');
  assert.ok(def, '변수 정의');
  assert.match(body(def), /--chan-band: max\(calc\(4\.25px \* var\(--inv, 1\)\), 14px\)/, '화면 3px 아래로 줄지 않는다(--inv 띠 값은 1/배율의 0.71배까지 작다: 4.25 × 0.71 ≥ 3)');
  assert.match(body(def), /linear-gradient\(90deg, var\(--channel-star, #f3d36b\) 0 var\(--chan-band\), transparent var\(--chan-band\)\)/, '왼쪽 금색 띠');
  assert.match(body(def), /linear-gradient\(90deg, rgba\(243, 211, 107, \.14\), rgba\(243, 211, 107, 0\) 70%\)/, '왼쪽에서 번지는 금빛(목업 값)');
  const fx = rules.find((r) => sel(r) === '.mt-chan-fx');
  assert.ok(fx && /position: absolute; inset: 0; pointer-events: none; background-image: var\(--chan-fx\)/.test(body(fx)), '몸통 칸: 누르기를 가로채지 않는다');
  const head = rules.find((r) => /mt-node-head/.test(sel(r)));
  assert.equal(sel(head), '.mt-node.chan:not(.face-close) .mt-node-head', '머리줄 금빛은 터미널 얼굴 제외');
  assert.match(body(head), /^\s*background-image: var\(--chan-fx\);\s*$/, '머리줄은 background-image만(바탕색·상태색은 그대로)');
  for (const r of rules) {
    assert.ok(!/::?(before|after)/.test(sel(r)), '가상 요소를 쓰지 않는다: ' + sel(r));
    assert.ok(!/(^|;)\s*(border[a-z-]*|box-shadow|outline[a-z-]*|filter|background)\s*:/.test(body(r)), '선택·작업 둘레(box-shadow·outline·테두리)와 바탕색 손대지 않음: ' + sel(r));
  }
  const picked = pickCss(css, MAP_KEEP);
  assert.ok(!/mt-chan-fx|\.chan\b|--chan-/.test(picked), '휴대폰 맵 CSS에는 L5가 없다(세션 맵은 노드 오른쪽 ★ 그대로)');
  for (const f of ['phone.css', 'mobile.css', 'sidebar.css']) assert.ok(!/mt-chan-fx|\.mt-node\.chan\b/.test(read(f)), f + '에는 L5 규칙이 없다');
});
