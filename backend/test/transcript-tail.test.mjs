// 감사(정적 백엔드, 84d52439) B18: 대화 기록 이어 읽기(afterSeq)가 파일 전체를 다시 읽지 않는다.
// 불변식:
//   1. 결과는 전체를 읽던 옛 readMessages와 같다(빈 줄, 깨진 줄, 쓰는 중인 마지막 조각, 여러 바이트 글자, 덧붙이기, 줄이기, 다른 파일로 바뀜)
//   2. 한 번 읽은 파일을 afterSeq로 다시 읽으면 끝 가까이만 읽는다(읽는 바이트가 파일 크기보다 훨씬 작다)
//   3. 바깥 입구의 session.messages도 afterSeq를 읽기에 넘긴다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readMessages, claudeLineMessages, _resetTranscriptIndex } from '../src/transcript.mjs';

// 옛 readMessages(파일 전체를 읽고 줄로 나눔): 결과가 같아야 한다
function oldRead(file, { afterSeq = -1, limit = 500 } = {}) {
  let lines; try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return { exists: false, messages: [], lastSeq: -1 }; }
  const out = []; let lastSeq = -1; const tail = lines.length - 1;
  lines.forEach((line, seq) => {
    if (!line.trim()) return;
    if (seq <= afterSeq) { lastSeq = seq; return; }
    let o; try { o = JSON.parse(line); } catch { if (seq !== tail) lastSeq = seq; return; }
    lastSeq = seq;
    for (const m of claudeLineMessages(o, seq)) out.push(m);
  });
  return { exists: true, messages: out.slice(-limit), lastSeq };
}
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-b18-')), 'c.jsonl');
const userLine = (i) => JSON.stringify({ type: 'user', timestamp: '2026-12-01T00:00:00.000Z', message: { role: 'user', content: '말 ' + i + ' héllo 🎤' } });
const asstLine = (i) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '답 ' + i }] } });
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function randomLines(n, from = 0) {
  const out = [];
  for (let i = from; i < from + n; i++) { const r = rnd(); out.push(r < 0.05 ? '' : r < 0.08 ? '{not json' : r < 0.1 ? '   ' : r < 0.55 ? userLine(i) : asstLine(i)); }
  return out;
}
function same(file, afterSeq, limit = 500) {
  assert.deepEqual(readMessages(file, { afterSeq, limit }), oldRead(file, { afterSeq, limit }), 'afterSeq ' + afterSeq + ' limit ' + limit);
}

test('B18 결과는 옛 전체 읽기와 같다: 덧붙이기·쓰는 중 조각·줄이기·다른 파일로 바뀜', () => {
  _resetTranscriptIndex();
  const f = tmpFile();
  let lines = randomLines(1500);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  for (const a of [-1, 0, 1, 255, 256, 257, 700, 1023, 1024, 1497, 1498, 1499, 1500, 1501, 4000]) same(f, a);
  same(f, -1, 3); same(f, 1200, 2);
  // 덧붙이기(쓰는 중인 마지막 조각 포함)
  const more = randomLines(600, 1500);
  fs.appendFileSync(f, more.join('\n') + '\n' + userLine(9999).slice(0, 20));
  for (const a of [1499, 1600, 2050, 2098, 2099, 2100, 2101]) same(f, a);
  fs.appendFileSync(f, userLine(9999).slice(20) + '\n');
  for (const a of [2099, 2100, 2101]) same(f, a);
  // 줄이기(표지보다 짧아짐)
  lines = randomLines(300, 5000);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  for (const a of [-1, 100, 280, 299, 1800]) same(f, a);
  // 머리가 같은 다른 파일(교체): 표지 자리가 줄 시작이 아니게 된다
  const head = randomLines(20, 0).map(() => userLine(1));
  fs.writeFileSync(f, [...head, ...randomLines(800, 0)].join('\n') + '\n');
  readMessages(f, { afterSeq: -1 });
  fs.writeFileSync(f, [...head, ...randomLines(900, 0).map((l) => l + '  ')].join('\n') + '\n');
  for (const a of [-1, 300, 515, 600, 900]) same(f, a);
  // 없는 파일
  assert.deepEqual(readMessages(f + '.none', { afterSeq: 3 }), { exists: false, messages: [], lastSeq: -1 });
});

test('B18 한 번 읽은 큰 파일의 이어 읽기는 끝 가까이만 읽는다', () => {
  _resetTranscriptIndex();
  const f = tmpFile();
  const n = 20000;
  fs.writeFileSync(f, Array.from({ length: n }, (_, i) => userLine(i)).join('\n') + '\n');
  const size = fs.statSync(f).size;
  let bytes = 0;
  const rs = fs.readSync, rf = fs.readFileSync;
  fs.readSync = function (...a) { const k = rs.apply(this, a); bytes += k; return k; };
  fs.readFileSync = function (...a) { const r = rf.apply(this, a); bytes += r.length; return r; };
  try {
    const first = readMessages(f, { afterSeq: n - 3, limit: 1 });
    assert.equal(first.lastSeq, n - 1);
    fs.appendFileSync(f, userLine(n) + '\n');
    bytes = 0;
    const r = readMessages(f, { afterSeq: n - 1, limit: 1 });
    assert.equal(r.messages.length, 1); assert.equal(r.messages[0].seq, n); assert.equal(r.lastSeq, n);
    assert.ok(bytes < size / 20, `이어 읽기가 ${bytes}바이트를 읽었다(파일 ${size})`);
    bytes = 0;
    const none = readMessages(f, { afterSeq: n, limit: 1 });
    assert.deepEqual(none, { exists: true, messages: [], lastSeq: n });
    assert.ok(bytes < size / 20);
  } finally { fs.readSync = rs; fs.readFileSync = rf; }
});

test('B18 바깥 입구 session.messages는 afterSeq를 읽기에 넘긴다', () => {
  const src = fs.readFileSync(new URL('../src/entry-server.mjs', import.meta.url), 'utf8');
  assert.match(src, /pageMessages\(H\.messages\(s, \{ afterSeq \}\)/);
  const host = fs.readFileSync(new URL('../src/entry-host.mjs', import.meta.url), 'utf8');
  assert.match(host, /messages: \(s, \{ afterSeq = -1 \} = \{\}\) => readMessages\(transcriptOf\(s\), \{ afterSeq,/);
});
