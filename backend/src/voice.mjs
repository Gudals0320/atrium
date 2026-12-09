// P165 음성 입력 중계 → 로컬 엔진(Cohere Transcribe 2). 창·휴대폰 브라우저가 마이크 소리(16kHz 16비트 PCM 한 채널)를 판 API 웹소켓의 바이너리 프레임으로 보내면
// 백엔드가 이 PC의 로컬 전사 엔진(voice-engine.mjs가 띄운 sidecar)에 넘기고, 돌아온 글을 그 클라이언트에게 voice.text 이벤트로 돌려준다.
// - 바깥 전사 서비스·키가 없다. 엔진이 설치되지 않았으면 voice_no_engine으로 거절한다(설정 › 음성에서 설치). 유료 클라우드로 넘기지 않는다
// - 인증은 판 API 웹소켓 그대로다(이 PC의 판 API 토큰, 원격은 짝 맺은 기기의 세션 쿠키). 따로 끝점·포트를 열지 않는다
// - 한 클라이언트에 녹음 하나, 판 전체 동시 상한(maxStreams), 한 번 길이 상한(maxMs). 연결이 끊기면 그 녹음을 버린다
// - 소리와 전사 글은 판에 저장하지 않는다. 로그에는 시작·끝·까닭·길이만 남긴다
// - 엔진은 스트리밍이 없어 말 구간을 나눠 전사한다: 진행 중 구간 미리보기(partial)는 interim, 확정 구간(final)은 final로 넘긴다(voice.text 계약 그대로)
// - 모델을 불러오는 동안에도 소리는 받는다(엔진이 구간을 나눠 두고 준비되면 전사한다). voice.state {id, phase}로 준비 중·준비됨을 알린다
// - P176: 말(엔진의 speech·글)이 말 없음 상한(idleMs) 동안 없으면 저절로 멈춘다. 모델을 불러오는 동안은 재지 않는다.
//   창이 멈출 때는 까닭(user·send·hidden·unmount)을 voice.stop에 실어 보내고, 끝 줄(voice vN end <까닭>)에 남는다
// - 멈추면 엔진이 남은 소리를 확정해 done을 줄 때까지 기다린다(finishWaitMs, 모델을 불러오는 중이면 준비된 뒤부터 잰다). 못 받으면 error(timeout)로 끝나고
//   창은 그 초안을 보내지 않는다
export const VOICE_SAMPLE_RATE = 16000;
export const VOICE_MAX_MS = 10 * 60 * 1000;
export const VOICE_MAX_STREAMS = 3;
export const VOICE_MAX_FRAME = 64 * 1024; // 16kHz 16비트 한 채널 2초 = 64KB. 창은 0.1~0.3초씩 보낸다
const FINISH_WAIT_MS = 30 * 1000; // 멈춘 뒤 엔진의 마지막 확정을 기다리는 시간(준비된 뒤부터)
const FINISH_LOAD_CAP_MS = 5 * 60 * 1000; // 불러오는 중에 멈췄을 때 전체 상한
export const VOICE_IDLE_MS = 30 * 1000; // P176
export const VOICE_STOP_REASONS = ['user', 'send', 'hidden', 'unmount'];
export function voiceEndReason(cause) {
  if (VOICE_STOP_REASONS.includes(cause) || cause === 'replaced') return 'done';
  return cause;
}
export const NO_ENGINE_MESSAGE = 'Voice input needs the local speech engine. Install it in Settings › Voice.';

// 확정 글 잇기: 앞 확정 글이 있으면 빈칸 하나로 띄운다
export function joinFinal(prevFinal, text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return prevFinal ? ' ' + t : t;
}

const err = (code, message) => Object.assign(new Error(message), { code });

export class VoiceRelay {
  // engine: VoiceEngine(시험은 가짜 sidecar로). language: () => 'auto'|'ko'|… (설정)
  constructor({ engine, language = () => null, log = () => {}, maxMs = VOICE_MAX_MS, maxStreams = VOICE_MAX_STREAMS, maxFrame = VOICE_MAX_FRAME, finishWaitMs = FINISH_WAIT_MS, finishLoadCapMs = FINISH_LOAD_CAP_MS, idleMs = VOICE_IDLE_MS } = {}) {
    Object.assign(this, { engine, language, log, maxMs, maxStreams, maxFrame, finishWaitMs, finishLoadCapMs, idleMs });
    this.streams = new Map(); // client → stream
    this.byN = new Map(); // 엔진 녹음 번호 → stream
    this.n = 0;
    engine.on('msg', (m) => this.onEngine(m));
    engine.on('phase', (ph) => this.onPhase(ph));
    engine.on('exit', () => { for (const s of [...this.byN.values()]) { s.upError = 'engine_exit'; this.end(s, 'error'); } });
  }
  get handlers() {
    return {
      'voice.start': (p, c) => this.start(p, c),
      'voice.stop': (p, c) => this.stop(p, c),
      'voice.warm': () => this.warm(),
    };
  }
  status() { return { streams: this.streams.size, max: this.maxStreams, engine: this.engine.status() }; }
  // 입력칸이 보이면 창이 부른다: 설치돼 있으면 모델을 미리 불러온다(없으면 아무것도 안 함)
  async warm() { const ok = await this.engine.warm(); return { ok, phase: this.engine.phase }; }

  async start(_p, client) {
    if (!client) throw err('bad_request', 'no client');
    const old = this.streams.get(client);
    if (old) this.close(old, 'replaced');
    if (!(await this.engine.available())) throw err('voice_no_engine', NO_ENGINE_MESSAGE);
    if (this.streams.size >= this.maxStreams) throw err('voice_busy', 'too many voice streams (max ' + this.maxStreams + ')');
    const n = ++this.n;
    const id = 'v' + n;
    const s = { id, n, client, at: Date.now(), bytes: 0, finishing: false, ended: false, timers: [], finalSoFar: '', lastInterim: '', lastText: Date.now() };
    this.streams.set(client, s); this.byN.set(n, s);
    let lang = null; try { lang = this.language(); } catch {}
    const ok = await this.engine.openStream(n, lang && lang !== 'auto' ? { language: lang } : {});
    if (!ok || s.ended) {
      this.streams.delete(client); this.byN.delete(n); s.ended = true;
      throw err(ok ? 'voice_failed' : 'voice_no_engine', ok ? 'voice stream ended' : NO_ENGINE_MESSAGE);
    }
    s.timers.push(setTimeout(() => this.finish(s, 'limit'), this.maxMs));
    if (this.idleMs > 0) s.timers.push(setInterval(() => {
      if (s.finishing || s.ended) return;
      if (this.engine.phase !== 'ready') { s.lastText = Date.now(); return; } // 불러오는 동안은 재지 않는다
      if (Date.now() - s.lastText >= this.idleMs) this.finish(s, 'silence');
    }, Math.max(50, Math.min(1000, Math.floor(this.idleMs / 10)))));
    const phase = this.engine.phase === 'ready' ? 'ready' : 'loading';
    this.log('voice ' + id + ' start (' + (client.kind || 'client') + (client.remote ? ', remote' : '') + ', ' + this.streams.size + '/' + this.maxStreams + ', engine ' + this.engine.phase + ')');
    return { id, sampleRate: VOICE_SAMPLE_RATE, maxMs: this.maxMs, phase };
  }

  stop(p, client) {
    const s = this.streams.get(client);
    if (!s || (p && p.id && p.id !== s.id)) return { ok: false };
    const why = p && VOICE_STOP_REASONS.includes(p.reason) ? p.reason : 'user';
    if (why === 'unmount') { this.close(s, 'unmount'); return { ok: true }; } // 입력칸이 없어졌다: 마저 전사할 곳이 없다
    this.finish(s, why);
    return { ok: true };
  }
  // 멈춤: 엔진에 소리 끝을 알리고 done(남은 확정 글)을 기다린다
  finish(s, reason) {
    if (s.ended || s.finishing) return;
    s.finishing = true; s.reason = reason; s.finishAt = Date.now();
    this.engine.close(s.n);
    this.armFinishTimer(s);
  }
  armFinishTimer(s) {
    if (s.finishTimer) clearTimeout(s.finishTimer);
    const ready = this.engine.phase === 'ready';
    const left = ready ? this.finishWaitMs : Math.max(0, this.finishLoadCapMs - (Date.now() - s.finishAt));
    s.finishTimer = setTimeout(() => { s.upError = 'timeout'; this.end(s, 'error'); }, left);
    s.timers.push(s.finishTimer);
  }
  onPhase(ph) {
    for (const s of this.byN.values()) {
      if (s.ended) continue;
      if (ph === 'ready' || ph === 'loading') s.client.sendEvent('voice.state', { id: s.id, phase: ph });
      if (ph === 'ready' && s.finishing) this.armFinishTimer(s); // 준비된 뒤부터 다시 잰다
      if (ph === 'ready') s.lastText = Date.now();
    }
  }

  onBinary(client, data) {
    const s = this.streams.get(client);
    if (!s || s.finishing || s.ended) return false;
    const len = data ? (data.byteLength ?? data.length ?? 0) : 0;
    if (!len || len > this.maxFrame) return false;
    s.bytes += len;
    return this.engine.audio(s.n, data) !== false;
  }

  onEngine(m) {
    const s = this.byN.get(m.s);
    if (!s || s.ended) return;
    if (m.ev === 'speech') { s.lastText = Date.now(); return; }
    if (m.ev === 'partial') {
      const t = String(m.text || '').trim();
      const interim = t ? joinFinal(s.finalSoFar, t) : '';
      s.lastText = Date.now();
      if (interim !== s.lastInterim) { s.lastInterim = interim; s.client.sendEvent('voice.text', { id: s.id, final: '', interim }); }
      return;
    }
    if (m.ev === 'final') {
      const f = joinFinal(s.finalSoFar, m.text);
      s.lastText = Date.now();
      s.finalSoFar += f;
      if (f || s.lastInterim) { s.lastInterim = ''; s.client.sendEvent('voice.text', { id: s.id, final: f, interim: '' }); }
      return;
    }
    if (m.ev === 'done') { this.end(s, s.reason || 'user'); return; }
    if (m.ev === 'error') { s.upError = String(m.type || 'error'); this.end(s, 'error'); }
  }

  // 끝: 클라이언트에 알리고(끊긴 클라이언트는 빼고) 엔진의 녹음을 정리한다
  end(s, reason, { notify = true } = {}) {
    if (s.ended) return;
    s.ended = true;
    for (const t of s.timers) { clearTimeout(t); clearInterval(t); }
    if (this.streams.get(s.client) === s) this.streams.delete(s.client);
    this.byN.delete(s.n);
    this.engine.abort(s.n); // done 뒤면 이미 빠져 있어 아무것도 안 한다
    const error = reason === 'error' ? (s.upError || 'error') : null;
    if (notify) s.client.sendEvent('voice.end', { id: s.id, reason: voiceEndReason(reason), ...(error ? { error } : {}) });
    const sec = ((Date.now() - s.at) / 1000).toFixed(1);
    this.log('voice ' + s.id + ' end ' + reason + (error ? ' (' + error + ')' : '') + ' ' + sec + 's ' + Math.round(s.bytes / 1024) + 'KB');
  }
  close(s, reason) { this.end(s, reason, { notify: reason !== 'client_closed' && reason !== 'unmount' }); }
  dropClient(client) { const s = this.streams.get(client); if (s) this.close(s, 'client_closed'); }
  closeAll() { for (const s of [...this.streams.values()]) this.close(s, 'client_closed'); this.engine.stop('board'); }
}
