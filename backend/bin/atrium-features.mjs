// atrium CLI의 P6b 명령(ARCH 4절 I): 출력 보기, Thread, 메모, 칸반, 루프, 미션 맵, 설정. 판 API를 그대로 부르는 얇은 층이다(P6c가 볼 예시).
// atrium.mjs가 모르는 명령을 여기로 넘긴다(featureCommand). watch의 새 이벤트 줄도 여기서 찍는다(featureEvent).

import { makeT } from '../src/texts/index.mjs';
import { TEXTS } from '../src/texts/human-cli.mjs';

const t = makeT(TEXTS, 'human-cli');
// P422: 도움말 조각과 출력 글은 사전(texts/human-cli.mjs)에서 언어별로(atrium.mjs가 cliLang으로 정한 lang)
export const featuresHelp = (lang = 'en') => t(lang, 'featuresHelp');
// 값을 받지 않는 플래그
export const FEATURE_BOOL_FLAGS = ['idle', 'save', 'list', 'no-immediate'];

const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);
const nl = (t) => String(t).replace(/\\n/g, '\n');
function needsConfirm(r, lang) {
  if (!r || !r.needsConfirm) return false;
  console.log(`${t(lang, 'confirmHead', { message: r.message })}\n${t(lang, 'confirmYes')}`);
  process.exitCode = 2;
  return true;
}

// 처리했으면 true. ctx: { c(판 API 클라이언트), flags, out(결과 찍기), ts(시각 글), json(--json), lang(글 언어) }
export async function featureCommand(cmd, rest, { c, flags, out, ts, json, lang = 'en' }) {
  const op = rest[0];
  const T = (key, vars) => t(lang, key, vars);
  switch (cmd) {
    case 'output': {
      const turn = flags.turn != null ? Number(flags.turn) : undefined;
      if (flags.save) { out(await c.call('output.save', { session: rest[0], turn })); return true; }
      const r = await c.call('output.get', { session: rest[0], turn });
      if (json) { out(r); return true; }
      console.log(T('outHead', { name: r.name, count: r.turnCount, source: r.source || '-', ws: r.workspace || '-' }));
      if (flags.list) { for (const x of r.turns) console.log(T('outRow', { turn: x.turn, long: x.long, chars: x.chars, prompt: x.prompt || '', head: x.answerHead })); return true; }
      if (!r.turn) { console.log(T('noAnswer')); return true; }
      console.log(T('outTurn', { turn: r.turn.turn, long: r.turn.long, time: r.turn.answerAt ? new Date(r.turn.answerAt).toLocaleTimeString(lang === 'ko' ? undefined : 'en-US') : '', prompt: r.turn.prompt || '-', markdown: r.turn.markdown }));
      return true;
    }
    case 'thread': {
      const r = await c.call('thread.list', { limit: Number(flags.limit || 20), before: flags.before != null ? Number(flags.before) : undefined });
      if (json) { out(r); return true; }
      if (!r.items.length) console.log(T('noThread'));
      for (const it of r.items) {
        console.log(`#${it.seq} ${ts(it.t)} [${it.source}${it.loopId ? ` ${it.loopId}` : ''}] ${it.phase.padEnd(8)} ${it.targets.join(' ')} "${one(it.text, 70)}"`);
        for (const x of it.results) console.log(`    @${x.name} ${x.phase}${x.status !== x.phase ? `(${x.status}${x.reason ? `: ${x.reason}` : ''})` : ''}${x.report ? T('threadReport', { state: x.report.state, clipped: x.report.clipped, text: one(x.report.text, 100) }) : ''}`);
      }
      if (r.more) console.log(T('threadMore', { before: r.before }));
      return true;
    }
    case 'memo': {
      const geo = Object.fromEntries(['x', 'y', 'w', 'h'].filter((k) => flags[k] != null).map((k) => [k, Number(flags[k])]));
      const ws = flags.ws === '-' ? null : flags.ws;
      if (op === 'add') { out(await c.call('memo.create', { text: nl(rest.slice(1).join(' ')), workspace: ws, ...geo })); return true; }
      if (op === 'set') { out(await c.call('memo.update', { memo: rest[1], text: flags.body !== undefined ? nl(flags.body) : undefined, workspace: ws, ...geo })); return true; }
      if (op === 'rm') { const r = await c.call('memo.delete', { memo: rest[1], confirm: !!flags.yes }); if (!needsConfirm(r, lang)) out(r); return true; }
      const r = await c.call('memo.list', { workspace: ws, q: flags.q });
      if (json) { out(r); return true; }
      if (!r.length) console.log(T('noMemos'));
      for (const m of r) console.log(`${m.memoId} (${m.x},${m.y} ${m.w}x${m.h}) ws=${m.workspaceKey || '-'}  ${one(m.text, 80)}`);
      return true;
    }
    case 'kanban': {
      const id = rest[1];
      let r;
      if (op === 'add') r = await c.call('kanban.create', { title: rest.slice(1).join(' ') || undefined, columns: flags.columns ? String(flags.columns).split(',') : undefined, workspace: flags.ws });
      else if (op === 'rm') r = await c.call('kanban.delete', { kanban: id, confirm: !!flags.yes });
      else if (op === 'card') r = await c.call('kanban.update', { kanban: id, op: { op: 'addCard', text: rest.slice(2).join(' '), column: flags.column, session: flags.session } });
      else if (op === 'move') r = await c.call('kanban.update', { kanban: id, op: { op: 'moveCard', card: rest[2], column: rest[3] } });
      else if (op === 'link') r = await c.call('kanban.update', { kanban: id, op: { op: 'linkCard', card: rest[2], session: rest[3] === '-' ? null : rest[3] } });
      else if (op === 'op') { const o = JSON.parse(rest[2]); r = await c.call('kanban.update', { kanban: id, ...(Array.isArray(o) ? { ops: o } : { op: o }), confirm: !!flags.yes }); }
      if (r) { if (!needsConfirm(r, lang)) out(r); return true; }
      const list = await c.call('kanban.list', { workspace: flags.ws });
      if (json) { out(list); return true; }
      if (!list.length) console.log(T('noKanban'));
      for (const k of list) {
        console.log(`${k.kanbanId} "${k.title}" (${k.x},${k.y}) ws=${k.workspaceKey || '-'}`);
        for (const col of k.columns) {
          console.log(`  [${col.name}] ${col.columnId}`);
          for (const x of col.cards) console.log(`    ${x.cardId} ${one(x.text, 60)}${x.session ? T('kanbanCardSession', { name: x.session.name, open: x.session.open, state: x.session.state, unseen: x.session.unseen, ask: x.session.ask }) : ''}`);
        }
      }
      return true;
    }
    case 'loop': {
      if (op === 'pause' || op === 'resume' || op === 'rm') { out(await c.call(op === 'rm' ? 'loop.delete' : `loop.${op}`, { loop: rest[1] })); return true; }
      if (op === 'add') {
        const target = String(rest[1] || '').replace(/^@/, '');
        if (!target) throw new Error(T('errLoopTarget'));
        const trigger = flags.every ? { type: 'interval', every: flags.every, immediate: !flags['no-immediate'] } : flags.idle ? { type: 'idle' } : flags.match ? { type: 'text', text: flags.match, source: flags.source } : null;
        if (!trigger) throw new Error(T('errLoopTrigger'));
        const stop = { maxRuns: flags.runs != null ? Number(flags.runs) : undefined, maxMs: flags.for, untilText: flags.until };
        const r = await c.call('loop.create', { session: target, prompt: rest.slice(2).join(' '), trigger, stop, confirm: !!flags.yes });
        if (!needsConfirm(r, lang)) out(r);
        return true;
      }
      const r = await c.call('loop.list', {});
      if (json) { out(r); return true; }
      if (!r.length) console.log(T('noLoops'));
      for (const l of r) {
        const tr = l.trigger.type === 'interval' ? T('loopEvery', { secs: l.trigger.everyMs / 1000 }) : l.trigger.type === 'idle' ? T('loopIdle') : T('loopText', { text: l.trigger.text, source: l.trigger.source });
        const st = [l.stop.maxRuns && T('loopRuns', { n: l.stop.maxRuns }), l.stop.maxMs && T('loopSecs', { secs: l.stop.maxMs / 1000 }), l.stop.untilText && `"${l.stop.untilText}"`].filter(Boolean).join(', ') || T('loopManual');
        console.log(T('loopRow', { id: l.loopId, status: l.status.padEnd(7), target: l.targetName || l.targets.map((x) => x.name).join(','), trigger: tr, stop: st, runs: l.runs, skips: l.skips, secs: (l.elapsedMs / 1000).toFixed(0), nextSec: l.nextInMs != null ? (l.nextInMs / 1000).toFixed(0) : null, reason: l.stopReason, prompt: one(l.prompt, 40) }));
        for (const h of l.history.slice(-5)) console.log(`    ${ts(h.t)} ${h.kind}${h.reason ? ` ${h.reason}` : ''}${h.sessions ? ` → ${h.sessions.join(',')}` : ''}${h.n ? ` #${h.n}` : ''}${h.downMs != null ? T('loopDown', { secs: (h.downMs / 1000).toFixed(0) }) : ''}`);
      }
      return true;
    }
    case 'mission': {
      const r = await c.call('mission.graph');
      if (json) { out(r); return true; }
      const name = (id) => { const n = r.nodes.find((x) => x.id === id); return n ? (n.kind === 'human' ? T('missionHuman') : `@${n.name}`) : id; };
      console.log(T('missionHead', { all: r.counts.all, working: r.counts.working, needsYou: r.counts.needs_you, idle: r.counts.idle, done: r.counts.done, exited: r.counts.exited }));
      for (const col of [0, 1]) console.log(T('missionColumn', { col, list: r.nodes.filter((n) => n.column === col).map((n) => `${name(n.id)}${n.state ? `(${n.state})` : ''}`).join(', ') || '-' }));
      for (const e of r.edges) console.log(`  ${e.kind.padEnd(6)} ${name(e.from)} → ${name(e.to)}${e.label ? `  "${e.label}"` : ''}${e.count ? ` ×${e.count}` : ''}${e.active ? T('missionRunning') : ''}`);
      return true;
    }
    case 'settings': {
      out(op === 'set' ? await c.call('settings.set', { key: rest[1], value: rest[2] }) : await c.call('settings.get'));
      return true;
    }
    default: return false;
  }
}

// watch: P6b 이벤트 한 줄. 찍었으면 true
export function featureEvent(ev, d, ts, lang = 'en') {
  if (ev === 'thread.item') console.log(`${ts()} thread #${d.seq} [${d.source}] ${d.phase} ${d.results.map((x) => `@${x.name}:${x.phase}`).join(' ')}`);
  else if (ev === 'loop.updated') console.log(t(lang, 'evLoop', { ts: ts(), id: d.loopId, status: d.status, runs: d.runs, skips: d.skips, reason: d.stopReason }));
  else if (ev === 'loop.removed') console.log(t(lang, 'evLoopRemoved', { ts: ts(), id: d.loopId }));
  else if (ev === 'settings.updated') console.log(t(lang, 'evSettings', { ts: ts(), json: JSON.stringify(d) }));
  else if (ev === 'memo.updated' || ev === 'kanban.updated') console.log(`${ts()} ${ev} ${d.memoId || d.kanbanId}`);
  else return false;
  return true;
}
