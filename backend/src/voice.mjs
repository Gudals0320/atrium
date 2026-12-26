// P165 음성 입력 중계 → 로컬 엔진(Cohere Transcribe 2: 판 전용 voice-engine.mjs, 또는 설정 voiceServer가 shared면 이 PC의 공용 음성 서버 voice-hub.mjs). 창·휴대폰 브라우저가 마이크 소리(16kHz 16비트 PCM 한 채널)를 판 API 웹소켓의 바이너리 프레임으로 보내면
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
// - 다듬기(voice-fix.mjs, 설정 voiceFix·키가 있을 때만): 확정 글을 먼저 voice.text로 보내고 Haiku 다듬기를 비동기로 부른다. 바뀌면 그 클라이언트에 voice.fix {id, seq, from, to}.
//   창은 그 토막이 손대지 않은 그대로일 때만 바꾼다. 보내기로 멈췄으면(reason send) 엔진의 마지막 확정(done) 뒤 진행 중 다듬기를 fixWaitMs까지 기다렸다
//   voice.end를 보낸다(녹음 중 보내기가 그때의 글로 보낸다. 못 받으면 원문 그대로, 실패가 아니다). 마이크 단추·숨김 등으로 멈추면 지금처럼 곧바로 끝내고,
//   끝난 뒤 FIX_LATE_MS 안에 온 다듬기도 그 녹음 id로 보낸다(창이 그 녹음의 토막을 그만큼 기억한다). 연결이 끊겼으면 보내지 않는다.
//   문맥: voice.start의 context {sessionId | names}로 받는 세션을 알면 contextOf가 그 세션 이름·워크스페이스·최근 대화의 용어를 준다. 같은 녹음의 앞 확정 글도 준다
//   로그 끝 줄에는 다듬기 횟수·결과별 수·걸린 시간만 남기고 글은 남기지 않는다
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
export const FIX_LATE_MS = 10 * 1000; // 녹음이 끝난 뒤에도 다듬기를 보내는 시간(창도 그 녹음의 토막을 이만큼 기억한다)
export const VOICE_FIX_WAIT_MS = 2500; // 마지막 확정 뒤 진행 중 다듬기를 기다리는 상한(voice-fix.mjs와 같은 값)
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
  // fixer: VoiceFixer(없으면 다듬기 없음). contextOf: async (context) => 다듬기 문맥 | null
  constructor({ engine, language = () => null, log = () => {}, maxMs = VOICE_MAX_MS, maxStreams = VOICE_MAX_STREAMS, maxFrame = VOICE_MAX_FRAME, finishWaitMs = FINISH_WAIT_MS, finishLoadCapMs = FINISH_LOAD_CAP_MS, idleMs = VOICE_IDLE_MS, fixer = null, contextOf = async () => null, fixWaitMs = VOICE_FIX_WAIT_MS } = {}) {
    Object.assign(this, { engine, language, log, maxMs, maxStreams, maxFrame, finishWaitMs, finishLoadCapMs, idleMs, fixer, contextOf, fixWaitMs });
    this.streams = new Map(); // client → stream
    this.byN = new Map(); // 엔진 녹음 번호 → stream
    this.n = 0;
    this.starting = new Map(); // 감사 B17: client → 진행 중인 시작(한 클라이언트의 시작은 차례로)
    this.dropped = new WeakSet(); // 연결이 끊긴 클라이언트(시작이 기다리는 사이 끊겼으면 녹음을 남기지 않는다)
    engine.on('msg', (m) => this.onEngine(m));
    // only: 그 사건이 걸린 녹음 번호들(voice-hub.mjs VoiceRouter: 엔진이 둘이거나 상태가 녹음마다 다를 때). 없으면 모두
    engine.on('phase', (ph, only) => this.onPhase(ph, only));
    engine.on('exit', (only) => { for (const s of [...this.byN.values()]) { if (Array.isArray(only) && !only.includes(s.n)) continue; s.upError = 'engine_exit'; this.end(s, 'error'); } });
  }
  // 이 녹음의 모델 상태(공용 음성 서버는 녹음마다 다르다)
  phaseOf(s) { return this.engine.phaseOf ? this.engine.phaseOf(s.n) : this.engine.phase; }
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

  // 감사 B17: 같은 클라이언트의 시작은 차례로 한다. 앞 시작의 await 사이에 뒤 시작이 끼어 둘 다 "녹음 없음"으로 보고 둘 다 등록하던 것을 막는다
  //   (뒤 시작이 앞 녹음을 replaced로 끝낸다. 끊긴 연결의 녹음은 남지 않는다)
  start(p, client) {
    if (!client) return Promise.reject(err('bad_request', 'no client'));
    const prev = this.starting.get(client) || Promise.resolve();
    const job = prev.catch(() => {}).then(() => this.startOne(p, client));
    const mark = job.catch(() => {});
    this.starting.set(client, mark);
    mark.then(() => { if (this.starting.get(client) === mark) this.starting.delete(client); });
    return job;
  }
  async startOne(p, client) {
    if (this.dropped.has(client)) throw err('voice_failed', 'client closed');
    const old = this.streams.get(client);
    if (old) this.close(old, 'replaced');
    if (!(await this.engine.available())) { const m = this.engine.missing; throw m ? err(m.code, m.message) : err('voice_no_engine', NO_ENGINE_MESSAGE); }
    if (this.streams.size >= this.maxStreams) throw err('voice_busy', 'too many voice streams (max ' + this.maxStreams + ')');
    const n = ++this.n;
    const id = 'v' + n;
    const s = { id, n, client, at: Date.now(), bytes: 0, finishing: false, ended: false, timers: [], finalSoFar: '', lastInterim: '', lastText: Date.now(), seq: 0, fix: null };
    if (this.fixer && this.fixer.on() && (await this.fixer.hasKey())) {
      // 다듬기 켬: 문맥은 기다리지 않고 따로 모은다(첫 다듬기가 기다린다)
      const hint = fixContextHint(p && p.context);
      s.fix = { pending: new Set(), ctx: Promise.resolve().then(() => this.contextOf(hint)).catch(() => null), n: 0, counts: {}, ms: 0 };
    }
    if (this.dropped.has(client)) throw err('voice_failed', 'client closed'); // 기다리는 사이 연결이 끊겼다
    this.streams.set(client, s); this.byN.set(n, s);
    let lang = null; try { lang = this.language(); } catch {}
    let ok;
    try { ok = await this.engine.openStream(n, lang && lang !== 'auto' ? { language: lang } : {}); } catch (e) {
      // 감사 B16: 엔진을 띄우지 못했다(실행 파일 없음 등). 등록을 거두고 엔진 실패로 알린다
      this.streams.delete(client); this.byN.delete(n); s.ended = true;
      throw err(e.code || 'voice_failed', e.message);
    }
    if (!ok || s.ended || this.dropped.has(client)) {
      this.streams.delete(client); this.byN.delete(n); s.ended = true;
      if (ok) this.engine.abort(n); // 엔진에 열린 녹음도 거둔다(열리지 않았으면 아무것도 안 한다)
      throw err(ok ? 'voice_failed' : 'voice_no_engine', ok ? 'voice stream ended' : NO_ENGINE_MESSAGE);
    }
    s.timers.push(setTimeout(() => this.finish(s, 'limit'), this.maxMs));
    if (this.idleMs > 0) s.timers.push(setInterval(() => {
      if (s.finishing || s.ended) return;
      if (this.phaseOf(s) !== 'ready') { s.lastText = Date.now(); return; } // 불러오는 동안은 재지 않는다
      if (Date.now() - s.lastText >= this.idleMs) this.finish(s, 'silence');
    }, Math.max(50, Math.min(1000, Math.floor(this.idleMs / 10)))));
    const phase = this.phaseOf(s) === 'ready' ? 'ready' : 'loading';
    this.log('voice ' + id + ' start (' + (client.kind || 'client') + (client.remote ? ', remote' : '') + ', ' + this.streams.size + '/' + this.maxStreams + ', engine ' + this.phaseOf(s) + ')');
    return { id, sampleRate: VOICE_SAMPLE_RATE, maxMs: this.maxMs, phase, fix: !!s.fix };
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
    const ready = this.phaseOf(s) === 'ready';
    const left = ready ? this.finishWaitMs : Math.max(0, this.finishLoadCapMs - (Date.now() - s.finishAt));
    s.finishTimer = setTimeout(() => { s.upError = 'timeout'; this.end(s, 'error'); }, left);
    s.timers.push(s.finishTimer);
  }
  onPhase(ph, only) {
    for (const s of this.byN.values()) {
      if (s.ended || (Array.isArray(only) && !only.includes(s.n))) continue;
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
      const before = s.finalSoFar;
      const f = joinFinal(s.finalSoFar, m.text);
      s.lastText = Date.now();
      s.finalSoFar += f;
      const seq = f ? ++s.seq : 0;
      if (f || s.lastInterim) { s.lastInterim = ''; s.client.sendEvent('voice.text', { id: s.id, final: f, interim: '', ...(seq ? { seq } : {}) }); }
      if (seq && s.fix) this.fixFinal(s, seq, f.trim(), before);
      return;
    }
    if (m.ev === 'done') { this.afterFixes(s, () => this.end(s, s.reason || 'user')); return; }
    if (m.ev === 'error') { s.upError = String(m.type || 'error'); this.end(s, 'error'); }
  }

  // 확정 토막 하나를 다듬는다(비동기). 바뀌면 voice.fix. 녹음이 끝났으면 버린다
  fixFinal(s, seq, text, before) {
    const fx = s.fix;
    const job = (async () => {
      const context = await fx.ctx;
      if (!this.fixLive(s)) return;
      const r = await this.fixer.fix(text, { before, context });
      fx.n++; fx.ms += r.ms || 0;
      const k = r.status === 'changed' && r.partial ? 'partial' : r.status;
      fx.counts[k] = (fx.counts[k] || 0) + 1;
      if (!this.fixLive(s) || r.status !== 'changed' || !r.text || r.text === text) { if (!this.fixLive(s) && r.status === 'changed') fx.late = (fx.late || 0) + 1; return; }
      if (s.ended) fx.after = (fx.after || 0) + 1;
      s.client.sendEvent('voice.fix', { id: s.id, seq, from: text, to: r.text });
    })().catch(() => { fx.counts.error = (fx.counts.error || 0) + 1; });
    fx.pending.add(job);
    job.finally(() => fx.pending.delete(job));
  }
  // 다듬기 결과를 아직 보낼 수 있는가: 녹음 중이거나, 끝난 지 FIX_LATE_MS 안이고 연결이 살아 있다(보내기 기다림을 넘긴 것은 버린다)
  fixLive(s) {
    if (!s.ended) return true;
    if (s.endReason === 'client_closed' || s.endReason === 'error' || s.fixCut) return false;
    return Date.now() - s.endAt < FIX_LATE_MS;
  }
  // 엔진의 마지막 확정 뒤: 보내기로 멈췄으면 진행 중 다듬기를 fixWaitMs까지 기다렸다 끝낸다(그 사이 시간 상한은 끈다). 다른 멈춤은 곧바로
  afterFixes(s, then) {
    if (!s.fix || !s.fix.pending.size || s.reason !== 'send') { then(); return; }
    if (s.finishTimer) clearTimeout(s.finishTimer);
    let fired = false;
    const go = () => { if (fired) return; fired = true; clearTimeout(t); then(); };
    const t = setTimeout(() => { s.fixCut = true; go(); }, this.fixWaitMs); // 보낸 글은 이미 원문: 늦은 결과는 버린다
    s.timers.push(t);
    Promise.allSettled([...s.fix.pending]).then(go);
  }
  // 끝: 클라이언트에 알리고(끊긴 클라이언트는 빼고) 엔진의 녹음을 정리한다
  end(s, reason, { notify = true } = {}) {
    if (s.ended) return;
    s.ended = true; s.endAt = Date.now(); s.endReason = reason;
    for (const t of s.timers) { clearTimeout(t); clearInterval(t); }
    if (this.streams.get(s.client) === s) this.streams.delete(s.client);
    this.byN.delete(s.n);
    this.engine.abort(s.n); // done 뒤면 이미 빠져 있어 아무것도 안 한다
    const error = reason === 'error' ? (s.upError || 'error') : null;
    if (notify) s.client.sendEvent('voice.end', { id: s.id, reason: voiceEndReason(reason), ...(error ? { error } : {}) });
    const sec = ((Date.now() - s.at) / 1000).toFixed(1);
    const fxPending = !!(s.fix && s.fix.pending.size); // 아직 도는 다듬기가 있으면 그 결과까지 센 줄을 뒤에 따로 남긴다
    this.log('voice ' + s.id + ' end ' + reason + (error ? ' (' + error + ')' : '') + ' ' + sec + 's ' + Math.round(s.bytes / 1024) + 'KB' + (fxPending ? '' : fixLogPart(s.fix)));
    if (fxPending) Promise.allSettled([...s.fix.pending]).then(() => this.log('voice ' + s.id + fixLogPart(s.fix))); // 끝난 뒤 온 다듬기까지 센 줄
  }
  close(s, reason) { this.end(s, reason, { notify: reason !== 'client_closed' && reason !== 'unmount' }); }
  dropClient(client) { if (client && typeof client === 'object') this.dropped.add(client); const s = this.streams.get(client); if (s) this.close(s, 'client_closed'); }
  closeAll() { this.closeSome(() => true); this.engine.stop('board'); }
  closeSome(pick) { for (const s of [...this.streams.values()]) if (pick(s)) this.close(s, 'client_closed'); }
}

// voice.start의 context → { sessionId?, names[] } (창이 아는 받는 세션: 휴대폰 세션 화면, 명령줄의 @태그·자동 태그)
export function fixContextHint(c) {
  if (!c || typeof c !== 'object') return null;
  const sessionId = typeof c.sessionId === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(c.sessionId) ? c.sessionId : null;
  const names = Array.isArray(c.names) ? c.names.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 80).slice(0, 4) : [];
  return sessionId || names.length ? { sessionId, names } : null;
}
// 로그 끝 줄의 다듬기 몫: 횟수, 결과별 수, 평균 시간(글은 없다)
export function fixLogPart(fx) {
  if (!fx) return '';
  const parts = Object.entries(fx.counts).map(([k, n]) => k + ' ' + n).join(', ');
  return ' fix ' + fx.n + (parts ? ' (' + parts + ')' : '') + (fx.n ? ' avg ' + Math.round(fx.ms / fx.n) + 'ms' : '') + (fx.after ? ' after-end ' + fx.after : '') + (fx.late ? ' late ' + fx.late : '');
}
