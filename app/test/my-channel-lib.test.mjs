// 내 채널 시험(창): 사람이 손으로 고른 세션의 ★가 판 카드 머리줄(이름 바로 옆)·멀리 얼굴(줄 왼쪽)에 붙는다.
// 불변식: CSS 클래스 이름이 겹치면 휴대폰 목록이 깨졌다(P97·P101) → ★ 클래스는 이 기능 블록에서만 정의한다.
//         ★ 자체에는 테두리·빛·떠 있는 이름표가 없다(사람 결정: 인라인).
//         L5(사람 결정, 목업 5 중): 터미널이 아닌 얼굴(최대 줌아웃 틀·요약·middle·잠듦)에만 박스 왼쪽 금색 띠 + 왼쪽에서 번지는 은은한 금빛.
//           터미널 얼굴(face-close)에는 없다. 노드의 box-shadow·outline·가상 요소(선택·작업·기다림 둘레)는 건드리지 않고 배경 그림으로만 그린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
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

test('★ 그림(SessionMarks.jsx ChannelStar): 그림 하나, 자리 클래스를 더하고, 풍선은 준 때만', async () => {
  const { mod, done } = await bundle("import { createElement } from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { ChannelStar } from './SessionMarks.jsx'; export { createElement, renderToStaticMarkup, ChannelStar };");
  try {
    const draw = (p) => mod.renderToStaticMarkup(mod.createElement(mod.ChannelStar, p));
    const on = draw({ className: 'mt-node-ch', title: '내 채널' });
    assert.match(on, /^<span class="mt-ch-star mt-node-ch" data-role="channel-star" role="img" aria-label="내 채널" title="내 채널"><svg /);
    assert.equal((on.match(/<svg/g) || []).length, 1);
    assert.ok(!/channel-(border|glow|pin|label)/.test(on), '테두리·빛·이름표 없음');
    assert.ok(!/title=|aria-label=/.test(draw({})), '이름이 없으면 풍선도 없다');
  } finally { done(); }
});

test('CSS: ★는 은은한 노랑 토큰, 클래스는 이 블록에서만 정의한다', () => {
  assert.match(read('tokens.css'), /--channel-star: #f3d36b;/);
  const css = read('styles.css');
  assert.match(css, /\.mt-ch-star \{[^}]*color: var\(--channel-star/, '★ 색');
  assert.match(css, /\.mt-ch-star svg \{[^}]*fill: currentColor/, '★ 그림 채우기');
  for (const f of ['styles.css', 'phone.css', 'mobile.css', 'mobile-talks.css', 'my-talks.css', 'sidebar.css']) {
    const rules = read(f).split('}').filter((r) => /\.mt-(ch-star|node-ch|far-ch|frame-ch|sleep-ch|menu-ch)\b/.test(r));
    if (f !== 'styles.css') assert.equal(rules.length, 0, f + '에는 ★ 규칙이 없다(이름 겹침 없음)');
    for (const r of rules) assert.ok(!/(border|box-shadow|outline|filter)\s*:/.test(r.split('{')[1] || ''), '★에 테두리·빛 없음: ' + r.trim().slice(0, 60));
  }
  assert.match(css, /\.mt-far-name > \.mt-ch-star, \.mt-sleep-head > \.mt-ch-star \{ flex: none;/, '요약·잠듦 얼굴의 ★는 줄어 잘리지 않는다(이름이 먼저 잘림)');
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

test('L5 CSS: 띠(--channel-star, 화면 3px 이상)·금빛(.14 → 70%)은 배경 그림으로만, 터미널 얼굴 제외, 판 CSS에만', () => {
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
  for (const f of ['phone.css', 'mobile.css', 'sidebar.css']) assert.ok(!/mt-chan-fx|\.mt-node\.chan\b/.test(read(f)), f + '에는 L5 규칙이 없다');
});
