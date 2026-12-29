// 읽기 화면의 고쳐 다시 보내기(session.editResend): 사람이 보낸 마지막 메시지를 거두고 고친 글을 그 자리에 보낸다. Claude Code만.
// 차례: 붙잡기 → 입력 칸의 쓰다 만 글 비키기 → 도는 턴 멈추기(Esc) → 되돌아가기 화면(Esc Esc)에서 그 메시지 앞으로, 대화만 → 돌아온 옛 글 지우기 → 보내기 → 놓기
// - 보낸 지 얼마 안 돼 답이 없으면 Claude Code가 멈추며 글을 입력 칸에 스스로 돌려준다. 그때는 되돌아가기 화면이 필요 없다
// - 키마다 화면을 먼저 읽고(rewind-screen.mjs) 아는 화면일 때만 누른다. 되돌릴 수 없는 키(동작 번호) 앞에서는 기록의 마지막 메시지가 그대로인지, 고른 줄과 인용한 글이
//   맞는지, "Restore conversation"이 꼭 하나인지 본다. 하나라도 어긋나면 Esc로 나온다. 요약하는 동작은 고르지 않는다
// - 붙잡은 동안(holds): 판 대기열은 이 세션에 넣지 않고(blockReason 'taking_back', 다시 보내는 글만 지나간다), 터미널·휴대폰의 글과 키는 까닭과 함께 거절하고(refuse),
//   잠재우지 않는다. 끝나면(오류·시간 넘김 포함) 놓는다. 닫지 못한 화면이나 도중에 꺼진 판이 남긴 자리는 rt.takeBack에 남고, recover가 닫을 때까지 대기열도 기다린다
// - 기록에는 되돌리기만 한 것이 남지 않는다. 그 글이 아직 대화에 있는지는 되돌아가기 목록과 기록을 줄마다 맞춰 정한다(rewindFind): 이미 빠졌으면 화면만 닫고 보낸다
// - 실패하면 어디까지 갔는지 돌려준다: at 'none'(바뀐 것 없음) | 'stopped'(멈췄지만 거두지 못함) | 'unsure'(되돌리는 키를 눌렀지만 결과를 못 봄) | 'taken'(거뒀지만 보내지 못함). 새 글은 창이 쥐고 있다
// - 쓰다 만 글은 치워 두기(Ctrl+S)로만 비킨다. 치워 둘 수 없으면 하지 않는다. 돌려놓지 못했으면 답의 draft와 판 기록(delivery_draft)에 남긴다
// - 에이전트용 명령은 없다
import fs from 'node:fs';
import { deriveState } from './state.mjs';
import { claudeInputBox, claudeDetailView, claudeSuggestion } from './screen.mjs';
import { compactBlocks } from './delivery.mjs';
import { boxShown } from './stop-turn.mjs';
import { keysBy } from './keys.mjs';
import { textError } from './text-error.mjs';
import { machineOf } from './remote/board.mjs';
import { rewindList, rewindActions, rewindPage, rewindSmall, rewindQuote, rewindFind, nearText, quoteIs, vimShown, RESTORE, BOTH } from './rewind-screen.mjs';

export const LIMITS = { all: 75000, quiet: 4000, flight: 6000, stop: 12000, page: 2500, box: 4000, send: 25000, poll: 120, again: 2000 };
const AGAIN = 10; // 닫지 못한 화면을 다시 보는 수. 그 뒤에는 대기열의 창 검사(claudeDialog)가 막는다
const bare = (s) => String(s ?? '').replace(/\s+/g, '');
const FOLDED = /\[(?:Pasted text|\.{3}Truncated text) #\d+[^\]]*\]/g;
const ENDED = ['confirmed', 'failed', 'cancelled', 'unconfirmed'];
const RUNNING = /\besc to interrupt\b/;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const halt = (why) => Object.assign(new Error(why), { why });

// 이 세션에서 할 수 있는가(종류만). 창의 연필은 read-view.mjs mine까지 본다
export const canTake = (s) => !!s && (s.kind || 'claude') === 'claude' && s.billing !== 'sdk' && !!s.paneId && s.hooked !== false && !machineOf(s);
// 입력 칸의 글이 그 메시지인가. 긴 글은 끝부분만 보이거나 한 덩이로 접힌다(folded를 허락할 때만)
export function boxIs(box, text, { folded = false } = {}) {
  const a = bare(box), b = bare(text);
  if (!a) return false;
  if (a === b) return true;
  if (!folded) return false;
  const parts = String(box).split(FOLDED); // 접힌 표시 둘레의 글이 차례대로 그 메시지에 있어야 한다
  if (parts.length === 1) return a.length >= 40 && b.includes(a);
  let at = 0; return parts.map(bare).every((p) => { const i = b.indexOf(p, at); at = i + p.length; return i >= 0; });
}
// 기록의 queue-operation 줄: Claude Code 대기열에 아직 남은 사람·판의 글. 하네스가 스스로 넣는 것("<…")은 세지 않는다
export function pendingInputs(lines) {
  let q = [];
  for (const l of lines) {
    if (!l.includes('"queue-operation"')) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (!o || o.type !== 'queue-operation') continue;
    if (o.operation === 'enqueue') q.push(String(o.content ?? ''));
    else if (o.operation === 'dequeue') q.shift();
    else if (o.operation === 'remove') { const i = o.content == null ? 0 : q.indexOf(String(o.content)); if (i >= 0) q.splice(i, 1); }
    else q = []; // popAll 등: 모두 꺼냄
  }
  return q.filter((x) => !/^\s*</.test(x)).length;
}
async function linesFrom(file, from) {
  const h = await fs.promises.open(file, 'r');
  try { const { size } = await h.stat(), n = Math.min(size - from, 32 << 20), buf = Buffer.alloc(Math.max(0, n)); const { bytesRead } = await h.read(buf, 0, buf.length, size - buf.length); return buf.subarray(0, bytesRead).toString('utf8').split('\n'); } finally { await h.close(); }
}

export class TakeBack {
  constructor(b, view, { limits = {}, sleep = pause } = {}) {
    this.b = b; this.view = view; this.L = { ...LIMITS, ...limits }; this.sleep = sleep;
    this.held = new Map(); // 세션 → { id, at, dead, … }
    this.n = 0;
  }
  handlers() { return { 'session.editResend': (p, c) => this.run(p || {}, c) }; }
  // 붙잡혀 있는가. d: 다시 보내는 그 전달이면 지나간다
  holds(sid, d = null) { const h = this.held.get(sid); if (h) return !(d && d.pass === h.id); const s = this.b.sessions.get(sid); return !!(s && s.rt && s.rt.takeBack); }
  // 터미널·휴대폰의 글과 키. 붙잡은 동안에는 넣지 않고 까닭을 알린다
  refuse(s) { if (this.held.has(s.sessionId)) throw textError('busy', 'canvas.takingBack', { name: s.name }, 'takingBack'); }

  // 시작하기 전에 판이 아는 상태로 본 까닭 | null
  whyNot(s) {
    const b = this.b, sid = s.sessionId;
    if (!canTake(s)) return 'unsupported';
    if (this.holds(sid) || s.answering || s.waking || (b.killing && b.killing.has(sid)) || (b.sleeper && (b.sleeper.going.has(sid) || b.sleeper.wakes.has(sid)))) return 'busy';
    return this.state(s).why;
  }
  // → { why } | { why: null, working }
  state(s) {
    const d = deriveState(s.rt), st = d.state;
    if (st === 'waiting' || st === 'trust_wait' || s.rt.pendingAsk || s.rt.recordAsk) return { why: 'asking' };
    if (d.estimate === 'compacting' || compactBlocks(s.rt)) return { why: 'compacting' };
    if (st !== 'ready' && st !== 'working') return { why: 'not_ready' };
    const v = this.b.deliveryView(s.sessionId);
    return { why: null, working: st === 'working' && !v.bgOnly };
  }

  // { session, rec, seq, text } → { ok: true, deliveryId, confirmed } | { ok: false, at, reason }
  async run(p, c) {
    const b = this.b, s = b.resolve(p.session), sid = s.sessionId, text = String(p.text ?? '').replace(/\r\n?/g, '\n');
    const no = (reason) => ({ ok: false, at: 'none', reason });
    if (!text.trim()) return no('empty');
    const why = this.whyNot(s); if (why) return no(why);
    b.requireTerminal();
    const h = { id: `tb${++this.n}`, s, sid, rec: String(p.rec ?? ''), seq: Number(p.seq), text, at: 'none', dead: false, draft: null, t0: Date.now() };
    this.held.set(sid, h);
    let r, timer;
    try {
      this.mark(h, {});
      const work = this.go(h); work.catch(() => {});
      r = await Promise.race([work, new Promise((_, no2) => { timer = setTimeout(() => no2(halt('timeout')), this.L.all); })]);
    } catch (e) {
      if (!e.why && b.log) b.log('take back error', e && (e.stack || e.message));
      r = { ok: false, at: h.at, reason: e.why || 'error' };
    } finally {
      clearTimeout(timer);
      h.dead = true; // 시간이 넘어 버려진 일이 뒤늦게 키를 누르지 않는다
      const late = {}; let left = late;
      try { left = await Promise.race([this.leave(h, r), this.sleep(this.L.page * 5).then(() => late)]); } catch (e) { if (b.log) b.log('take back leave error', e && e.message); }
      h.over = true; this.held.delete(sid);
      if (left === late || left === false) this.later(); else s.rt.takeBack = null; // 닫지 못했으면 자리를 남기고 곧 다시 본다
      this.save(s);
      try { b.store.addEvent(sid, 'take_back', { ...r, ms: Date.now() - h.t0, ...keysBy(c) }); } catch {}
      this.freed(s);
    }
    return r;
  }
  // 놓은 뒤: 기다리던 전달과 세션 알림을 기다리던 일(도구 다시 열기)을 잇는다
  freed(s) { const b = this.b; if (b.queue) { b.queue.poke(s.sessionId); setImmediate(() => b.queue.pump()); } try { b.broadcastSession(s, { cause: 'take back' }); } catch {} }
  // 판이 도중에 꺼져도 알 수 있게 남긴다: 비켜 둔 글
  mark(h, x) { h.s.rt.takeBack = { at: h.t0, ...h.s.rt.takeBack, ...x }; this.save(h.s); }
  save(s) { try { this.b.store.saveRuntime(s.sessionId, s.rt); } catch {} }

  // ---- 손: 모두 붙잡기가 살아 있을 때만
  live(h) { if (h.dead) throw halt('timeout'); if (!h.s.paneId || !h.s.rt.term.present || (this.b.killing && this.b.killing.has(h.sid))) throw halt('gone'); }
  async look(h) { this.live(h); const t = await this.b.adapter.readScreen(h.s.paneId, { source: 'visible' }).catch(() => ''); this.live(h); return String(t || ''); }
  async key(h, k) { this.live(h); await this.b.adapter.paneKeys(h.s.paneId, [k]); }
  // ok(화면)이 참인 값을 줄 때까지 본다 | null
  async until(h, ms, ok) { const t = Date.now(); for (;;) { const r = await ok(await this.look(h)); if (r) return r; if (Date.now() - t >= ms) return null; await this.sleep(this.L.poll); } }
  async wait(h, ms, ok) { const t = Date.now(); while (!ok()) { if (Date.now() - t >= ms) return false; await this.sleep(this.L.poll); this.live(h); } return true; }
  // 입력 칸 { found, text }. 흐린 제안 글은 빈 칸이다
  async box(h, screen = null) {
    const t = screen ?? (await this.look(h)), x = boxShown('claude', t) && !vimShown(t) && !rewindPage(t) ? claudeInputBox(t) : { found: false, text: '' };
    if (!x.found || !x.text) return x;
    let sug = null; try { sug = claudeSuggestion(await this.b.adapter.readScreen(h.s.paneId, { source: 'visible', format: 'ansi' })); } catch {}
    this.live(h);
    return sug && bare(sug) === bare(x.text) ? { ...x, text: '' } : x;
  }
  // 기록의 끝이 아직 그 메시지인가
  async target(h) {
    const x = await this.view.tail(h.s); this.live(h); // 기록의 마지막 줄까지 다시 읽는다
    if (!x || x.rec !== h.rec || !x.mine || x.mine.seq !== h.seq || (h.uuid && x.mine.uuid !== h.uuid)) throw halt('changed');
    h.uuid = x.mine.uuid; h.old = x.mine.text;
    return x;
  }
  calm(h, { idle = false } = {}) { const x = this.state(h.s); if (x.why) throw halt(x.why); if (idle && x.working) throw halt('new_turn'); return x; }

  async go(h) {
    const b = this.b, s = h.s, L = this.L;
    await b.keyChain(h.sid, async () => {}); // 붙잡기 전에 받은 키를 먼저 보낸다
    if (!(await this.wait(h, L.flight, () => !b.queue._ofSession(h.sid).some((d) => d.status === 'sending' || d.status === 'sent')))) throw halt('delivering');
    if (!(await this.wait(h, L.quiet, () => !(s.lastUserInputAt && Date.now() - s.lastUserInputAt < b.cfg.inputQuietMs)))) throw halt('typing');
    let rec = await this.target(h);
    let now = this.calm(h);
    let scr = await this.look(h);
    if (vimShown(scr)) throw halt('vim');
    if (claudeDetailView(scr) || rewindPage(scr) || !boxShown('claude', scr)) throw halt('screen');
    if (now.working && (await this.queued(rec))) throw halt('queued');
    // 사람이 이미 터미널에서 멈춰 글이 입력 칸에 돌아와 있다
    let box = await this.box(h, scr), own = !now.working && boxIs(box.text, h.old) && !this.answered(rec, h);
    if (!own && !now.working && boxIs(box.text, h.old)) { await this.clear(h); box = await this.box(h); } // 앞에서 거두다 만 옛 글이 입력 칸에 남아 있다. 기록에 있는 글이라 비켜 둘 것이 아니다
    if (!own && box.text) {
      this.mark(h, { draft: { kind: 'claude', how: 'stash', text: box.text, rows: 1 } });
      h.moving = b.queue.drafts.aside(h.sid, { stashOnly: true }).then((d) => { h.draft = d.held || d.tried || null; return d; });
      const d = await h.moving; this.live(h);
      if (d.state === 'keep') throw halt('draft');
      if ((await this.box(h)).text) throw halt('draft');
    }
    now = this.calm(h);
    if (now.working) {
      await this.target(h);
      if (await this.queued(await this.view.tail(s))) throw halt('queued');
      scr = await this.look(h); if (!boxShown('claude', scr)) throw halt('screen');
      if (this.calm(h).working) await this.key(h, 'esc');
      const ended = await this.until(h, L.stop, async (t) => { const x = this.state(s); if (x.why === 'asking') throw halt('asking'); return !x.why && !x.working && !RUNNING.test(t) && boxShown('claude', t); });
      if (!ended) throw halt('still_running');
      h.at = 'stopped';
      await this.sleep(L.poll * 3); // 돌려준 글이 그려질 때까지
      box = await this.box(h); own = boxIs(box.text, h.old, { folded: true });
      if (!own && box.text) throw halt('box');
    }
    rec = await this.target(h); this.calm(h, { idle: true });
    if (own && this.answered(rec, h)) throw halt('box');
    const back = own || (await this.rewind(h)); // 거짓: 이미 대화에서 빠져 있어 돌아온 글이 없다
    h.at = 'taken';
    if (back) await this.clear(h); else if ((await this.box(h)).text) throw halt('box');
    return this.send(h);
  }
  // 그 메시지 뒤에 답이 있는가(있으면 스스로 돌려준 것이 아니다)
  answered(rec, h) { return rec.br.nodes.some((n) => n.s > h.seq && n.as); }
  async queued(rec) {
    if (!rec || !rec.mine) throw halt('changed');
    const pr = rec.br.nodes.filter((n) => n.pr && n.s <= rec.mine.seq), from = (pr[pr.length - 3] || pr[0]).s; // 앞 턴에 함께 쌓인 글까지
    return pendingInputs(await linesFrom(rec.file, from)) > 0;
  }

  async rewind(h) {
    const L = this.L;
    // Esc 두 번. 첫 번으로 열렸으면(그 앞의 Esc와 이어졌다) 더 누르지 않는다
    let list = null;
    for (let i = 0; i < 2 && !list; i++) {
      this.calm(h, { idle: true });
      const x = await this.look(h); list = rewindList(x); if (list || (h.opened && rewindPage(x))) break;
      const box = await this.box(h, x); if (!box.found || box.text) throw halt('screen');
      h.opened = true; await this.key(h, 'esc'); if (!i) await this.sleep(L.poll);
    }
    list = list || (await this.until(h, L.page, (t) => rewindList(t)));
    if (!list) { const small = rewindSmall(await this.look(h)); if (small) h.listed = true; throw halt(small ? 'small' : 'no_list'); }
    h.listed = true;
    const rec = await this.target(h), past = rec.back(h.seq, (t) => nearText(t, h.old));
    if (!list.rows[list.rows.length - 1].current || !list.rows[list.rows.length - 1].on) throw halt('other_row');
    const v = { rows: [], on: 0, all: null, list: null }; this.see(v, list, 0);
    // 기록과 맞는지 알 때까지 위로 읽고, 그 줄로 간다
    let hit; while ((hit = rewindFind(v.rows.slice(1), v.all === v.rows.length, past)) === 'more') await this.step(h, v, 1);
    if (hit === 'gone' && v.list.below == null) { try { while (v.on > 0) await this.step(h, v, -1); } catch (e) { throw e.why === 'other_row' ? halt('small') : e; } } // 줄 하나만 보이는 화면: 센 만큼 내려가 현재 줄에 닿아야 제대로 센 것이다
    if (hit === 'gone') { if ((await this.closePages(h.s, () => h.dead)) !== true) throw halt('screen'); h.opened = false; this.live(h); return false; }
    if (!hit) throw halt('other_row');
    while (v.on !== hit.i + 1) await this.step(h, v, v.on < hit.i + 1 ? 1 : -1);
    await this.key(h, 'enter');
    const no = await this.choose(h, RESTORE);
    await this.target(h); this.calm(h, { idle: true });
    const act = rewindActions(await this.look(h)); // 되돌릴 수 없는 키 바로 앞에서 다시 읽는다
    if (!act || act.actions[RESTORE] !== no || (act.quote != null && !quoteIs(act.quote, h.old))) throw halt('other_quote');
    this.live(h); h.at = 'unsure'; // 이 키 뒤로는 결과를 보기 전까지 바뀐 것이 없다고 말하지 않는다
    await this.key(h, String(no));
    // 되돌리면 옛 글이 입력 칸으로 온다. 이것을 봐야 거둔 것으로 친다
    if (!(await this.until(h, L.box, async (t) => { if (rewindPage(t)) return false; const x = await this.box(h, t); return x.found && boxIs(x.text, h.old, { folded: true }); }))) throw halt('not_seen');
    return true;
  }
  // 읽은 목록을 v에 더한다. v.rows[k]: 아래에서 k번째 줄(0은 현재), v.on: 고른 줄, v.all: 온 길이(모르면 null)
  // on: 고른 줄의 자리(눌러서 센 것). 줄 하나만 보이는 낮은 화면은 이것으로만 안다
  see(v, l, on) {
    const n = l.rows.length, low = l.below ?? on, all = l.above == null || l.below == null ? null : l.above + n + low;
    const bad = l.rows.some((r, i) => { const k = low + n - 1 - i, was = v.rows[k]; if (r.current !== (k === 0) || (was && (was.text !== r.text || was.cut !== r.cut))) return true; v.rows[k] = r; return false; });
    if (bad || low + n - 1 - l.rows.findIndex((r) => r.on) !== on || (all != null && v.all != null && all !== v.all)) throw halt('other_row');
    v.on = on; v.list = l; if (all != null) v.all = all;
  }
  // 목록에서 한 줄 위(1)·아래(-1)로. 화면이 바뀐 것을 본 뒤에만 센다: 낮은 화면에서 같은 글이 이어지면 바뀐 줄을 알 수 없어 그만둔다
  async step(h, v, d) {
    const was = v.list, same = (a, b) => a.above === b.above && a.below === b.below && a.rows.length === b.rows.length && a.rows.every((r, i) => r.text === b.rows[i].text && r.on === b.rows[i].on);
    await this.key(h, d > 0 ? 'up' : 'down');
    let l = await this.until(h, this.L.page, (t) => { const x = rewindList(t); return x && !same(x, was) ? x : null; });
    if (l && l.below == null) { await this.sleep(this.L.poll); const x = rewindList(await this.look(h)); l = x && same(x, l) ? l : null; } // 그리는 도중이 아니다
    if (!l) { const t = await this.look(h), x = rewindList(t); throw halt(rewindPage(t) === 'list' && (!x || x.below == null) ? 'small' : 'other_row'); }
    this.see(v, l, v.on + d);
  }
  // 동작 화면에서 그 메시지가 맞는지 보고 이 이름의 번호를 읽는다. 낮아서 잘렸으면 PageUp으로 인용을, 되돌리기 줄들 안에서 위아래로 움직여 번호를 읽는다(요약 줄로는 가지 않는다)
  async choose(h, want) {
    const L = this.L, small = async () => halt(rewindSmall(await this.look(h)) ? 'small' : 'no_actions');
    let a = await this.until(h, L.page, (t) => rewindActions(t));
    if (!a) throw await small();
    let quote = a.quote;
    const page = async (k, ok) => { for (let i = 0; i < 4; i++) { const was = await this.look(h); await this.key(h, k); const t = await this.until(h, L.page, (x) => x !== was && rewindPage(x) === 'act' && x); if (!t) break; const r = ok(t); if (r) return r; } throw await small(); };
    if (quote == null) { quote = await page('pageup', rewindQuote); a = await page('pagedown', (t) => rewindActions(t)); }
    if (!quoteIs(quote, h.old)) throw halt('other_quote');
    while (!a.actions[want]) {
      if (a.all) throw halt('no_actions');
      if (a.on !== BOTH) throw await small(); // 대화만 되돌리기는 첫 줄이거나, 파일까지 되돌리기의 바로 아래다
      const was = a.on; await this.key(h, 'down'); a = await this.until(h, L.page, (t) => { const x = rewindActions(t); return x && x.on !== was ? x : null; });
      if (!a) throw await small();
    }
    return a.actions[want];
  }
  // 입력 칸에 돌아온 옛 글 지우기. 빈 칸의 Ctrl+C는 끝내기 쪽이라 글이 보일 때 한 번만 누른다
  async clear(h) {
    this.calm(h, { idle: true });
    if (!boxIs((await this.box(h)).text, h.old, { folded: true })) throw halt('box');
    await this.key(h, 'ctrl+c');
    if (!(await this.until(h, this.L.page, async (t) => { const x = await this.box(h, t); return x.found && !x.text; }))) throw halt('box');
  }
  async send(h) {
    const b = this.b; this.live(h);
    const r = await b.send({ target: [h.s.name], text: h.text }, { front: true, pass: h.id });
    h.delivery = r.deliveries[0].deliveryId;
    if (h.dead) { await this.settleSend(h); throw halt('timeout'); } // 끝맺은 뒤에야 만들어졌다
    await this.wait(h, this.L.send, () => ENDED.includes(this.sent(h).status));
    return this.settleSend(h);
  }
  sent(h) { return this.b.queue.items.get(h.delivery) || this.b.store.getDelivery(h.delivery) || {}; }
  // 다시 보내는 글의 끝을 정한다. 아직 들어가지 않은 글은 취소한다: 보내지 못했다고 말한 뒤에 혼자 들어가지 않게
  async settleSend(h, why = null) {
    if (!ENDED.includes(this.sent(h).status)) { try { await this.b.queue.cancelWait(h.delivery); } catch {} }
    const st = this.sent(h).status, id = h.delivery;
    if (st === 'confirmed') return { ok: true, deliveryId: id, confirmed: true };
    return { ok: false, at: 'taken', reason: ['cancelled', 'failed'].includes(st) ? why || 'not_sent' : 'unconfirmed', deliveryId: id };
  }

  // 끝맺기: 들어가지 않은 새 글을 취소하고, 우리가 연 되돌아가기 화면을 닫고, 비켜 둔 글을 입력 칸에 돌려놓는다. 붙잡기는 아직 살아 있다. r에 끝난 모습을 적는다 → false면 화면을 닫지 못했다
  async leave(h, r) {
    const b = this.b, s = h.s, gone = () => h.over || !s.paneId || !s.rt.term.present, killing = () => !!(b.killing && b.killing.has(h.sid));
    if (!r.ok && h.delivery) { const x = await this.settleSend(h, r.reason === 'unconfirmed' ? null : r.reason); if (x.ok) delete r.at; if (x.ok) delete r.reason; Object.assign(r, x); }
    let closed = true, kept = false;
    if (r.ok) s.rt.boardStash = null; // 새 글이 들어가며 치워 둔 글이 돌아왔다
    if (!r.ok && h.opened) { // 사람이 연 화면은 닫지 않는다
      if (!h.listed) for (const t = Date.now(); Date.now() - t < this.L.page && !gone() && !rewindPage(await this.read(s)); ) await this.sleep(this.L.poll); // 늦게 열리는 화면
      closed = (await this.closePages(s, gone)) === true;
    }
    if (h.moving) await h.moving.catch(() => {});
    if (h.draft && !h.over) {
      const x = closed && !gone() && !killing() ? await b.queue.drafts.back(h.sid, h.draft, { status: r.ok ? 'confirmed' : 'failed' }).catch((e) => ({ result: 'stashed', why: e.code || e.message })) : { result: 'stashed', why: 'no_screen' };
      if (x.result !== 'restored') r.draft = x.result;
      kept = x.why === 'no_screen' && !this.ended(s); // 터미널 연결만 끊겼다: 다시 붙으면 recover가 돌려놓는다
      if (x.result !== 'restored' && !kept) this.lost(s, h.draft, x);
      if (!h.over && !kept) this.mark(h, { draft: null });
    }
    return (closed && !kept) || this.ended(s);
  }
  // 하네스가 끝났다. 터미널 연결이 끊기면 모든 세션이 terminal_stopped로 끝난 것처럼 보이지만 패널은 살아 있을 수 있다: 그것은 끝난 것으로 치지 않는다
  ended(s) { const x = s.rt.exit; return !s.paneId || !this.b.sessions.has(s.sessionId) || (x ? x.kind !== 'terminal_stopped' : this.b.adapter.connected !== false && !s.rt.term.present); }
  // 돌려놓지 못한 글은 판 기록에 남긴다
  lost(s, draft, x) { s.rt.boardStash = Date.now(); this.save(s); /* Claude Code가 아직 쥐고 있다: 다음 글이 들어갈 때까지(state.mjs) 대기열도 그 위에 치워 두지 않는다 */ try { this.b.store.addEvent(s.sessionId, 'delivery_draft', { sessionId: s.sessionId, phase: 'back', how: draft.how, ...x, text: draft.text, by: 'take_back' }); } catch {} }
  // 화면 글 | ''(못 읽음)
  async read(s) { return String((await this.b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => '')) || ''); }
  // 되돌아가기 화면을 Esc로 닫는다 → true(닫혀 있다) | false(닫히지 않는다) | null(읽지 못했다). 화면이 바뀌는 것을 본 뒤에만 다시 누른다: 빈 입력 칸의 Esc 두 번은 되돌아가기를 연다
  async closePages(s, gone = () => false) {
    // 되돌아가기가 아니라고 치는 것은 입력 칸이 보이거나, 같은 화면이 이어질 때다: 그리는 도중의 한 장면을 닫힌 것으로 읽지 않는다
    const look = async () => {
      let last = null;
      for (let i = 0; i < 8 && !gone(); i++) {
        const t = await this.read(s), page = t.trim() ? rewindPage(t) : null;
        if (page || (t.trim() && (boxShown('claude', t) || t === last))) return { page };
        if (t.trim()) last = t; else if (i >= 2 && last == null) return null;
        await this.sleep(this.L.poll * (t.trim() ? 1 : 3));
      }
      return last == null || gone() ? null : { page: null };
    };
    let now = await look();
    for (let i = 0; i < 4 && now && now.page; i++) {
      if (gone()) return null;
      const was = now.page;
      await this.b.adapter.paneKeys(s.paneId, ['esc']);
      for (const t = Date.now(); ; ) { await this.sleep(this.L.poll); now = await look(); if (!now || now.page !== was) break; if (Date.now() - t >= this.L.page) return false; }
    }
    return now ? !now.page : null;
  }
  // 세션을 닫기(/exit) 앞: 거두던 일을 멈추고(killing을 보고 스스로 멈춘다) 열린 화면을 닫는다 → 키를 넣어도 되는가
  async settle(s) {
    const sid = s.sessionId, had = this.holds(sid);
    for (const t = Date.now(); this.held.has(sid) && Date.now() - t < this.L.page * 6; ) await this.sleep(this.L.poll);
    const c = await this.closePages(s).catch(() => null);
    return c === true || (c === null && !had);
  }
  later(n = 0) { const t = setTimeout(() => this.recover(n).catch((e) => this.b.log && this.b.log('take back recover error', e && e.message)), this.L.again); if (t.unref) t.unref(); }
  // 닫지 못한 자리(rt.takeBack): 도중에 판이 꺼졌거나 화면을 못 읽었다. 되돌아가기 화면을 닫고 치워 둔 글을 돌려놓는다. 그 밖의 키는 누르지 않는다. 터미널이 붙은 뒤에도 부른다
  async recover(n = 0) {
    const b = this.b; let again = false;
    if (b.adapter.connected === false) return; // 다시 붙으면 부른다
    for (const s of [...b.sessions.values()]) {
      const sid = s.sessionId, was = s.rt && s.rt.takeBack;
      if (!was || this.held.has(sid)) continue;
      const alive = () => !this.ended(s) && s.rt.term.present && !(b.killing && b.killing.has(sid));
      let ok = true;
      this.held.set(sid, { id: `tbr${++this.n}`, s, sid });
      try {
        if (alive()) ok = (await this.closePages(s, () => !alive())) === true || this.ended(s); else ok = this.ended(s) || !!(b.killing && b.killing.has(sid));
        if (ok && was.draft) { const x = alive() ? await b.queue.drafts.back(sid, was.draft, { status: 'failed' }) : { result: 'stashed', why: 'gone' }; if (x.result !== 'restored') this.lost(s, was.draft, x); }
      } catch { ok = false; } finally { this.held.delete(sid); }
      if (b.adapter.connected === false) continue;
      if (!ok && n < AGAIN) { again = true; continue; }
      if (!ok && was.draft) this.lost(s, was.draft, { result: 'stashed', why: 'no_screen' });
      s.rt.takeBack = null; this.save(s);
      try { b.store.addEvent(sid, 'take_back', { ok: false, at: 'unknown', reason: ok ? 'recovered' : 'left_open' }); } catch {}
      this.freed(s);
    }
    if (again) this.later(n + 1);
  }
}
