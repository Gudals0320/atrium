// P338: 설정 › 봇 탭이 보는 읽기 전용 요약.
// - bots.status: 봇마다 지금 상태와 오늘 한 것. 할 일 정리 봇은 TodoTidy의 지난 한 시간 부른 수·상한과 오늘의 decision_tidy 이벤트(카드 수, 버린 수, 규칙으로 물러섬)를 센다.
//   판에 새로 쌓는 것은 없다(있는 표와 이벤트만 읽는다).
// 2026-12-10: 병합 봇(merger)을 걷었다. 병합 봇 요약(merge 칸)과 저장소별 병합 설정 읽기·쓰기(merger.configs, merger.config.set)도 걷었다.
//   착지 설정(.atrium/merge.json target·push)은 파일로 고친다(land-plan.mjs readMergeConfig).

// 그 날(이 PC 시간)의 0시
export function dayStart(now = Date.now()) { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }

// 오늘의 decision_tidy 이벤트 → { calls, cards, dropped, fallback }
export function tidyToday(events = []) {
  const out = { calls: 0, cards: 0, dropped: 0, fallback: 0 };
  for (const e of events) {
    const d = (e && e.data) || {};
    out.calls++;
    if (Number.isInteger(d.cards)) out.cards += d.cards;
    if (Number.isInteger(d.dropped)) out.dropped += d.dropped;
    if (d.fallback) out.fallback++;
  }
  return out;
}

export function botsHandlers(b) {
  const settings = () => (b.features && b.features.settings ? b.features.settings.get() : {});
  const status = () => {
    const set = settings(); const now = Date.now(); const since = dayStart(now);
    // 할 일 정리
    let todoTidy = null;
    const tt = b.todoTidy;
    if (tt) {
      const c = tt.conf();
      const hour = (tt.calls || []).filter((x) => now - x < 3600_000).length;
      const evs = b.store.eventsAfter(since - 1, ['decision_tidy']);
      todoTidy = { mode: c.on ? 'on' : 'off', state: !c.on ? 'off' : tt.busy > 0 ? 'working' : 'idle', hour, perHour: c.perHour, today: tidyToday(evs), autoDecisions: set.autoDecisions !== false };
    }
    return { at: now, since, todoTidy };
  };
  return {
    'bots.status': () => status(),
  };
}
