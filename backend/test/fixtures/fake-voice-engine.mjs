// 시험용 가짜 음성 엔진: voice-engine.py와 같은 stdio 틀을 말한다(파이썬·모델 없이).
// 소리 64000바이트(2초)마다 확정 하나("seg<n>"), 그 사이 소리 16000바이트마다 미리보기. close면 남은 것을 확정하고 done
// 환경: FAKE_TALK_FILE(있으면 그 파일이 있을 때만 말로 본다: 창 시험이 말·말 없음을 바꾼다), FAKE_LOAD_MS(불러오기 시간), FAKE_FAIL_LOAD=1(불러오기 실패), FAKE_FINAL_DELAY_MS(확정 지연), FAKE_CRASH_ON_AUDIO=1(소리 받으면 죽음), FAKE_NO_DONE=1(done 안 줌), FAKE_IGNORE_QUIT=1(quit·stdin 끝을 무시: 강제 종료 시험)
import fs from 'node:fs';
const E = process.env;
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
out({ ev: 'hello', version: 1 });
let ready = false, loading = false;
const streams = new Map(); const pend = [];
function load() {
  if (ready || loading) return;
  loading = true; out({ ev: 'state', phase: 'loading' });
  setTimeout(() => {
    loading = false;
    if (E.FAKE_FAIL_LOAD === '1') { out({ ev: 'state', phase: 'error', error: 'OSError' }); for (const s of streams.keys()) out({ ev: 'error', s, type: 'engine_load' }); streams.clear(); return; }
    ready = true; out({ ev: 'state', phase: 'ready', model: 'fake', device: 'cpu', ms: Number(E.FAKE_LOAD_MS || 0) });
    const p = pend.splice(0); for (const f of p) f();
  }, Number(E.FAKE_LOAD_MS || 0));
}
const whenReady = (f) => (ready ? f() : pend.push(f));
const later = (f) => setTimeout(f, Number(E.FAKE_FINAL_DELAY_MS || 0));
let buf = Buffer.alloc(0);
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= 9) {
    const kind = buf.readUInt8(0), s = buf.readUInt32LE(1), n = buf.readUInt32LE(5);
    if (buf.length < 9 + n) break;
    const body = buf.subarray(9, 9 + n); buf = buf.subarray(9 + n);
    if (kind === 1) { streams.set(s, { bytes: 0, seg: 0, segBytes: 0, opts: body.length ? JSON.parse(String(body)) : {} }); load(); }
    else if (kind === 2) {
      if (E.FAKE_CRASH_ON_AUDIO === '1') process.exit(3);
      const st = streams.get(s); if (!st) continue;
      if (E.FAKE_TALK_FILE && !fs.existsSync(E.FAKE_TALK_FILE)) continue; // 말 없음(조용한 방)
      out({ ev: 'speech', s });
      const before = st.segBytes; st.segBytes += body.length;
      if (Math.floor(st.segBytes / 16000) > Math.floor(before / 16000) && st.segBytes < 64000) { const k = st.seg; whenReady(() => out({ ev: 'partial', s, text: 'seg' + k + (st.opts.language ? ':' + st.opts.language : '') + '…' })); }
      if (st.segBytes >= 64000) { const k = st.seg++; st.segBytes = 0; whenReady(() => later(() => out({ ev: 'final', s, text: 'seg' + k + (st.opts.language ? ':' + st.opts.language : '') }))); }
    }
    else if (kind === 3) {
      const st = streams.get(s); if (!st) continue;
      const k = st.seg, rest = st.segBytes; st.segBytes = 0;
      whenReady(() => later(() => { if (!streams.has(s)) return; if (rest) out({ ev: 'final', s, text: 'seg' + k + 'end' }); if (E.FAKE_NO_DONE !== '1') { out({ ev: 'done', s }); streams.delete(s); } }));
    }
    else if (kind === 4) streams.delete(s);
    else if (kind === 5) load();
    else if (kind === 6) { if (E.FAKE_IGNORE_QUIT !== '1') process.exit(0); }
  }
});
process.stdin.on('end', () => { if (E.FAKE_IGNORE_QUIT !== '1') process.exit(0); });
if (E.FAKE_IGNORE_QUIT === '1') setInterval(() => {}, 1000);
