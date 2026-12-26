// 시험용 가짜 공용 음성 서버: asr-hub 계약 v1의 필요한 만큼을 말한다(파이썬·모델 없이). 48710은 쓰지 않는다.
// 글은 fake-voice-engine.mjs와 같다: 소리 64000바이트마다 확정 "seg<n>", 그 사이 16000바이트마다 미리보기, stop이면 남은 것을 확정하고 done
// 시험 안에서: const hub = await startFakeHub({ dir, loadMs… }). opt는 도는 동안 바꿔도 된다. 따로 띄우기(창 시험): node fake-voice-hub.mjs <폴더> <포트>
//   opt: loadMs(모델 불러오기), acceptMs(연결 받기 지연), model·device·reason, startError(start에 오류 코드), noDone, cutOnAudio(소리를 받으면 연결을 끊음), talkFile(그 파일이 있을 때만 말로 본다)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

export const FAKE_TOKEN = ['fake', 'hub', 'dev', 'board'].join('-'); // 가짜 허브만 받는 시험 값
export function installFakeHub(dir, { token = true } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'install.json'), '{}');
  if (token) fs.writeFileSync(path.join(dir, 'token'), FAKE_TOKEN + '\n');
}

export async function startFakeHub({ dir, port = 0, ...rest } = {}) {
  const opt = { loadMs: 0, acceptMs: 0, model: 'nano', device: 'cuda', reason: 'low_vram', startError: null, noDone: false, cutOnAudio: false, talkFile: null, ...rest };
  const hub = { opt, requests: [], starts: [], ends: [], audioBytes: 0, phase: 'off', sockets: new Set() };
  let waiting = [];
  const load = () => {
    if (hub.phase === 'ready' || hub.phase === 'loading') return;
    hub.phase = 'loading';
    setTimeout(() => { hub.phase = 'ready'; const w = waiting; waiting = []; for (const f of w) f(); }, opt.loadMs);
  };
  const whenReady = (f) => (hub.phase === 'ready' ? f() : waiting.push(f));
  hub.unload = () => { hub.phase = 'off'; };
  const status = () => ({ version: '1.0.0', contract: 1, phase: hub.phase, model: hub.phase === 'ready' ? opt.model : null, device: hub.phase === 'ready' ? opt.device : null, reason: hub.phase === 'ready' ? opt.reason : null, error: null,
    recordings: [...hub.sockets].map(() => ({ client: 'private-client', seconds: 1, stopping: false })), unload_in_s: null });
  const refuse = (req) => (req.headers.origin ? 403 : req.headers.host !== '127.0.0.1:' + hub.port ? 403 : req.headers.authorization !== 'Bearer ' + FAKE_TOKEN ? 401 : 0);
  const server = http.createServer((req, res) => {
    hub.requests.push(req.method + ' ' + req.url);
    const no = refuse(req);
    if (no) { res.writeHead(no); return res.end('{"error":"refused"}'); }
    if (req.url === '/v1/load') load();
    if (req.url === '/v1/unload') hub.unload();
    res.writeHead(req.url === '/v1/load' ? 202 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status()));
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, sock, head) => {
    hub.requests.push('WS ' + req.url);
    const no = refuse(req);
    if (no) { sock.end('HTTP/1.1 ' + no + ' No\r\nConnection: close\r\n\r\n'); return; }
    setTimeout(() => wss.handleUpgrade(req, sock, head, (ws) => record(ws)), opt.acceptMs);
  });
  function record(ws) {
    hub.sockets.add(ws);
    let st = null;
    const say = (m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
    ws.on('close', () => { hub.sockets.delete(ws); if (st && !st.over) hub.ends.push('disconnected'); });
    ws.on('message', (data, binary) => {
      if (binary) {
        if (!st || st.over) return;
        hub.audioBytes += data.length;
        if (opt.cutOnAudio) return ws.terminate();
        if (opt.talkFile && !fs.existsSync(opt.talkFile)) return;
        say({ type: 'speech' });
        const cur = st, before = cur.segBytes; cur.segBytes += data.length;
        const tag = cur.language ? ':' + cur.language : '';
        if (Math.floor(cur.segBytes / 16000) > Math.floor(before / 16000) && cur.segBytes < 64000) { const k = cur.seg; whenReady(() => say({ type: 'partial', text: 'seg' + k + tag + '…', start_ms: 0 })); }
        if (cur.segBytes >= 64000) { const k = cur.seg++; cur.segBytes = 0; whenReady(() => say({ type: 'final', text: 'seg' + k + tag, start_ms: 0, end_ms: 1 })); }
        return;
      }
      const m = JSON.parse(String(data));
      if (m.type === 'start') {
        hub.starts.push(m);
        if (opt.startError) return say({ type: 'error', code: opt.startError });
        st = { seg: 0, segBytes: 0, over: false, language: m.language };
        load();
        if (hub.phase !== 'ready') say({ type: 'state', phase: 'loading', model: null, device: null });
        whenReady(() => say({ type: 'state', phase: 'ready', model: opt.model, device: opt.device }));
        say({ type: 'something_new', x: 1 }); // 모르는 type은 무시한다(계약)
      } else if (m.type === 'stop' && st && !st.over) {
        const cur = st;
        whenReady(() => { if (cur.over) return; if (cur.segBytes) say({ type: 'final', text: 'seg' + cur.seg + 'end', start_ms: 0, end_ms: 1 }); if (opt.noDone) return; cur.over = true; hub.ends.push('done'); say({ type: 'done' }); say({ type: 'done' }); });
      } else if (m.type === 'abort') { if (st) st.over = true; hub.ends.push('aborted'); say({ type: 'aborted' }); }
    });
    hub.say = say; hub.cut = () => ws.terminate();
  }
  await new Promise((r, j) => { server.on('error', j); server.listen(port, '127.0.0.1', r); });
  hub.port = server.address().port;
  if (dir) installFakeHub(dir);
  hub.close = async () => { for (const ws of wss.clients) ws.terminate(); server.closeAllConnections(); await new Promise((r) => server.close(r)); };
  return hub;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hub = await startFakeHub({ dir: process.argv[2], port: Number(process.argv[3]), loadMs: Number(process.env.FAKE_LOAD_MS || 0), talkFile: process.env.FAKE_TALK_FILE || null });
  console.log('fake hub ' + hub.port);
}
