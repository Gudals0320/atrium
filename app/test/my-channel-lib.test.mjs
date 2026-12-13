// 내 채널 시험(창): 사람이 손으로 고른 세션의 ★가 판 카드 머리줄(이름 바로 옆)·멀리 얼굴(줄 왼쪽)·세션 맵 카드(이름 줄 오른쪽 끝·멀리 타일)에 붙고,
// 휴대폰 맵(줄 → liveFromRow → cardFacts)에도 같은 값이 가며, 휴대폰 맵 CSS(css-pick)가 ★ 모양을 골라 간다.
// 불변식: 휴대폰 묶음은 styles.css를 읽지 않는다(P391·P356) → ★ 규칙은 .mt-sm-ch로도 적혀 mobilemap.css에 들어간다.
//         CSS 클래스 이름이 겹치면 휴대폰 목록이 깨졌다(P97·P101) → ★ 클래스는 이 기능 블록에서만 정의한다.
//         테두리·빛·떠 있는 이름표는 만들지 않는다(사람 결정: 최소 표기, 인라인만).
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
